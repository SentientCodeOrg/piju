import { describe, expect, it } from 'vitest';
import type { BatchOutcome } from '../../wire/results';
import type { SyncPage } from '../../wire/types';
import { fixedRandom, recorded } from '../../wire/__tests__/fixtures';
import { readBatch } from '../../wire/results';
import { adopt, isPending, pendingTasks } from '../apply';
import {
  MAX_TRIES, append, backoffFor, buried, claim, collapse, condemn, depth, entries, nextAttemptAt, release, settle, unclaim, waiting,
  type Claim,
} from '../queue';
import { applyPull, task } from '../store';
import { deleteNote, editNote, pinNote } from '../../actions/write';
import type { Db } from '../db';
import { freshDb } from '../node';

const first = recorded.syncFirst.body as SyncPage;

async function seeded() {
  const db = await freshDb();

  await applyPull(db, 1, first);

  return db;
}

const outcome = (over: Partial<BatchOutcome>): BatchOutcome => ({
  verdict: 'applied', results: [], minted: new Map(), replayed: false, ...over,
});

/**
 * The three families whose create mints a `-seq` row of its own, and the
 * follow-up each can have queued behind it.
 *
 * ⚠️ ONE TABLE RATHER THAN THREE COPIES OF ONE TEST, because the four orphan
 * doors are ONE rule: a settlement that gives up on a create owes every
 * command naming that local id a verdict, and `forgetMints` is what hands the
 * ids over. Batch 5 closed the rule for all three families and wrote the door
 * test for notes alone; batch 6 copied the production line for comments and
 * none of the coverage, and the block family had never had one either.
 * Measured before this table existed: deleting `dropped.rows.add(-entry.seq)`
 * from `forgetMints`'s comment branch — or its block branch — left the whole
 * core suite green.
 */
const FAMILIES = [
  { create: 'note.create', follow: 'note.update', table: 'notes' },
  { create: 'comment.create', follow: 'comment.update', table: 'comments' },
  { create: 'block.create', follow: 'block.move', table: 'time_blocks' },
] as const;

const CREATE_ARGS: Record<(typeof FAMILIES)[number]['create'], Record<string, unknown>> = {
  'note.create': { space_id: first.spaces[0].id, title: 'Running order' },
  'comment.create': { task_id: first.tasks[0].id, body: 'First draft.' },
  'block.create': { title: 'Deep work', block_date: '2026-09-22', start_time: '09:00', duration_minutes: 60 },
};

const FOLLOW_ARGS: Record<(typeof FAMILIES)[number]['follow'], (localId: number) => Record<string, unknown>> = {
  'note.update': (id) => ({ note_id: id, body: 'Doors at seven.' }),
  'comment.update': (id) => ({ comment_id: id, body: 'Second draft.' }),
  'block.move': (id) => ({ block_id: id, block_date: '2026-09-23', start_time: '11:00' }),
};

/** The two paths that drop a create's row without any per-command verdict. */
const DOORS = [
  { door: 'a lost reply', finish: (db: Db, claimed: Claim) => settle(db, claimed, outcome({ verdict: 'requery' })) },
  {
    door: 'a condemned batch',
    finish: (db: Db, claimed: Claim) => condemn(db, claimed, 'the envelope was malformed', 422),
  },
] as const;

describe('holding a write', () => {
  it('appends it and draws it in the same breath', async () => {
    const db = await seeded();
    const id = first.tasks[0].id;

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: id } }, 1000);

    expect(await depth(db, 1)).toBe(1);
    expect((await task(db, 1, id))?.completed_at).not.toBeNull();
  });

  it('bumps updated_at on a local rename, so My tasks\' modified sort sees it before the next pull', async () => {
    const db = await seeded();
    const id = first.tasks[0].id;
    const before = (await task(db, 1, id))?.updated_at ?? null;

    await append(db, { tenantId: 1, type: 'task.update', args: { task_id: id, title: 'Renamed' } }, before ? Date.parse(before) + 1000 : 1000);

    const after = await task(db, 1, id);

    expect(after?.title).toBe('Renamed');
    expect(after?.updated_at).not.toBeNull();
    expect(after?.updated_at).not.toBe(before);
  });

  it('marks the task pending, which is the queue and the store disagreeing', async () => {
    const db = await seeded();
    const id = first.tasks[0].id;

    expect(await isPending(db, 1, id)).toBe(false);

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: id } });

    expect(await isPending(db, 1, id)).toBe(true);
    expect(await pendingTasks(db, 1)).toEqual([id]);
  });

  it('gives a created task a negative id and a home link', async () => {
    const db = await seeded();
    const spaceId = first.spaces[0].id;

    const held = await append(db, {
      tenantId: 1, type: 'task.create', args: { space_id: spaceId, title: 'On the train' },
    });

    expect(held.mintedLocalId).toBe(-held.seq);
    expect((await task(db, 1, held.mintedLocalId as number))?.title).toBe('On the train');
    expect(await db.all('select * from links where task_id = ?', [held.mintedLocalId as number])).toHaveLength(1);
  });

  it('writes only the fields the command named', async () => {
    const db = await seeded();
    const id = first.tasks[0].id;
    const was = await task(db, 1, id);

    await append(db, { tenantId: 1, type: 'task.update', args: { task_id: id, title: 'Renamed' } });

    const now = await task(db, 1, id);

    expect(now?.title).toBe('Renamed');
    // An absent key claims nothing; it must not be written as null.
    expect(now?.description).toBe(was?.description ?? null);
  });

  it('clears a field a command explicitly set to null', async () => {
    const db = await seeded();
    const id = first.tasks[0].id;

    await append(db, { tenantId: 1, type: 'task.schedule', args: { task_id: id, due_date: '2026-10-01' } });
    expect((await task(db, 1, id))?.due_date).toBe('2026-10-01');

    await append(db, { tenantId: 1, type: 'task.schedule', args: { task_id: id, due_date: null } });
    expect((await task(db, 1, id))?.due_date).toBeNull();
  });
});

describe('coalescing into the back', () => {
  it('folds a title typed twice into one entry', async () => {
    const db = await seeded();
    const id = first.tasks[0].id;

    const one = await append(db, { tenantId: 1, type: 'task.update', args: { task_id: id, title: 'Ver' } });
    const two = await append(db, { tenantId: 1, type: 'task.update', args: { task_id: id, title: 'Verona' } });

    expect(two.collapsedInto).toBe(one.seq);
    expect(await depth(db, 1)).toBe(1);
    expect((await entries(db, 1))[0].args.title).toBe('Verona');
    expect((await task(db, 1, id))?.title).toBe('Verona');
  });

  it('refuses when the field SETS differ, never treating one as a subset of the other', async () => {
    const db = await seeded();
    const id = first.tasks[0].id;

    await append(db, { tenantId: 1, type: 'task.update', args: { task_id: id, title: 'a' } });
    await append(db, { tenantId: 1, type: 'task.update', args: { task_id: id, title: 'b', priority: 'high' } });

    // An endpoint is free to read {title, priority} as a different act from
    // {title}; exact equality is the only comparison that needs no such
    // knowledge.
    expect(await depth(db, 1)).toBe(2);
  });

  it('refuses across two different tasks', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.update', args: { task_id: first.tasks[0].id, title: 'a' } });
    await append(db, { tenantId: 1, type: 'task.update', args: { task_id: first.tasks[1].id, title: 'a' } });

    expect(await depth(db, 1)).toBe(2);
  });

  it('refuses two creates, which are two tasks and not one typed twice', async () => {
    const db = await seeded();
    const args = { space_id: first.spaces[0].id, title: 'Buy milk' };

    await append(db, { tenantId: 1, type: 'task.create', args });
    await append(db, { tenantId: 1, type: 'task.create', args });

    expect(await depth(db, 1)).toBe(2);
    expect(await db.all('select * from tasks where id < 0')).toHaveLength(2);
  });

  it('refuses two moves, whose neighbours name an order the first one changed', async () => {
    const db = await seeded();
    const id = first.tasks[0].id;

    await append(db, { tenantId: 1, type: 'task.move', args: { task_id: id, after_id: 2 } });
    await append(db, { tenantId: 1, type: 'task.move', args: { task_id: id, after_id: 3 } });

    expect(await depth(db, 1)).toBe(2);
  });

  it('keeps the EARLIER base, which is the value the reader actually last saw', async () => {
    const db = await seeded();
    const id = first.tasks[0].id;

    await append(db, {
      tenantId: 1, type: 'task.update', args: { task_id: id, title: 'b', base: { title: 'a' } },
    });
    await append(db, {
      tenantId: 1, type: 'task.update', args: { task_id: id, title: 'c', base: { title: 'b' } },
    });

    const held = (await entries(db, 1))[0];

    expect(held.args.title).toBe('c');
    // 'b' never reached the server. Comparing against it would refuse an edit
    // nobody conflicted with, or accept one that overwrote somebody else's.
    expect(held.args.base).toEqual({ title: 'a' });
  });

  it('merges a base per field rather than replacing the map', async () => {
    const db = await seeded();
    const id = first.tasks[0].id;

    await append(db, {
      tenantId: 1, type: 'task.update',
      args: { task_id: id, title: 'b', base: { title: 'a', priority: null } },
    });
    await append(db, {
      tenantId: 1, type: 'task.update',
      args: { task_id: id, title: 'c', base: { title: 'b', priority: null } },
    });

    expect((await entries(db, 1))[0].args.base).toEqual({ title: 'a', priority: null });
  });

  it('never folds into an entry a request is already describing', async () => {
    const db = await seeded();
    const id = first.tasks[0].id;

    await append(db, { tenantId: 1, type: 'task.update', args: { task_id: id, title: 'a' } });
    await claim(db, { tenantId: 1, random: fixedRandom });

    await append(db, { tenantId: 1, type: 'task.update', args: { task_id: id, title: 'b' } });

    // Replacing it would make the key name a body the server never saw.
    expect(await depth(db, 1)).toBe(2);
  });

  it('folds two body autosaves of one note, the later body winning', async () => {
    const db = await seeded();

    const one = await append(db, { tenantId: 1, type: 'note.update', args: { note_id: 700, body: 'Doors' } });
    const two = await append(db, { tenantId: 1, type: 'note.update', args: { note_id: 700, body: 'Doors at seven.' } });

    expect(two.collapsedInto).toBe(one.seq);
    expect((await entries(db, 1)).map((entry) => entry.args)).toEqual([{ note_id: 700, body: 'Doors at seven.' }]);
  });

  it('refuses body autosaves of two different notes', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'note.update', args: { note_id: 700, body: 'a' } });
    await append(db, { tenantId: 1, type: 'note.update', args: { note_id: 701, body: 'a' } });

    expect(await depth(db, 1)).toBe(2);
  });

  it('folds two body autosaves that carry the same title, the later body winning', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'note.update', args: { note_id: 700, title: 'Plan', body: 'b' } });
    await append(db, { tenantId: 1, type: 'note.update', args: { note_id: 700, title: 'Plan', body: 'c' } });

    expect((await entries(db, 1)).map((entry) => entry.args)).toEqual([{ note_id: 700, title: 'Plan', body: 'c' }]);
  });

  it('refuses a title change, and a title-only or shelf edit', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'note.update', args: { note_id: 700, title: 'Plan', body: 'b' } });
    await append(db, { tenantId: 1, type: 'note.update', args: { note_id: 700, title: 'Plans', body: 'b' } });
    await append(db, { tenantId: 1, type: 'note.update', args: { note_id: 700, title: 'Plan' } });
    await append(db, { tenantId: 1, type: 'note.update', args: { note_id: 700, title: 'Plan' } });
    await append(db, { tenantId: 1, type: 'note.update', args: { note_id: 700, folder_id: 3, body: 'a' } });
    await append(db, { tenantId: 1, type: 'note.update', args: { note_id: 700, folder_id: 3, body: 'a' } });

    // A rename is an act the reader watched land; only the body is autosave.
    expect(await depth(db, 1)).toBe(6);
  });

  it('never folds a body autosave into one a request is already describing', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'note.update', args: { note_id: 700, body: 'a' } });
    await claim(db, { tenantId: 1, random: fixedRandom });

    await append(db, { tenantId: 1, type: 'note.update', args: { note_id: 700, body: 'b' } });

    expect(await depth(db, 1)).toBe(2);
  });

  it('is decided by collapse(), which answers the args to keep or nothing', () => {
    const earlier = {
      seq: 1, tenantId: 1, type: 'task.update' as const, args: { task_id: 1, title: 'a' },
      targetTaskId: 1, collapse: true, mints: false, batchKey: null, sentAt: null,
      tries: 0, nextAt: 0, at: 0,
    };

    expect(collapse(earlier, { tenantId: 1, type: 'task.update', args: { task_id: 1, title: 'b' } }))
      .toEqual({ task_id: 1, title: 'b' });
    expect(collapse(earlier, { tenantId: 2, type: 'task.update', args: { task_id: 1, title: 'b' } }))
      .toBeNull();
    expect(collapse({ ...earlier, collapse: false }, { tenantId: 1, type: 'task.update', args: { task_id: 1, title: 'b' } }))
      .toBeNull();
  });
});

describe('claiming a batch', () => {
  it('stamps the key on the rows before anything is sent', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: first.tasks[0].id } });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    expect(claimed?.key).toMatch(/^[A-Za-z0-9_-]{16,64}$/);

    const row = await db.get<{ batch_key: string }>('select batch_key from queue');

    expect(row?.batch_key).toBe(claimed?.key);
  });

  it('names each command after its own row, and mints a temp name only for a create', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'task.create', args: { space_id: first.spaces[0].id, title: 'x' },
    });
    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: made.mintedLocalId } });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    expect(claimed?.commands[0]).toMatchObject({ id: `c${made.seq}`, temp_id: `t${made.seq}` });
    expect(claimed?.commands[1].temp_id).toBeUndefined();
    // The reference travels as the name, which is what TempIdMap resolves.
    expect(claimed?.commands[1].args?.task_id).toBe(`t${made.seq}`);
  });

  it('rewrites a reference field and never a free-text one', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'task.create', args: { space_id: first.spaces[0].id, title: 'x' },
    });
    // A title that happens to look exactly like the name this batch declared.
    await append(db, {
      tenantId: 1, type: 'task.update',
      args: { task_id: made.mintedLocalId, title: `t${made.seq}` },
    });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    expect(claimed?.commands[1].args?.task_id).toBe(`t${made.seq}`);
    expect(claimed?.commands[1].args?.title).toBe(`t${made.seq}`);
  });

  it('resumes an already-claimed batch instead of starting a second', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: first.tasks[0].id } });
    const one = await claim(db, { tenantId: 1, random: fixedRandom });

    await append(db, { tenantId: 1, type: 'task.reopen', args: { task_id: first.tasks[0].id } });
    const two = await claim(db, { tenantId: 1, random: fixedRandom });

    expect(two?.key).toBe(one?.key);
    expect(two?.resumed).toBe(true);
    // The new write is NOT joined: the key already names a body the server saw.
    expect(two?.commands).toHaveLength(1);
  });

  it('caps a batch at fifty, which is the server’s own limit', async () => {
    const db = await seeded();

    for (let n = 0; n < 60; n += 1) {
      await append(db, { tenantId: 1, type: 'task.move', args: { task_id: first.tasks[0].id, after_id: n } });
    }

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    expect(claimed?.commands).toHaveLength(50);
  });

  it('claims nothing while the head is backing off', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: first.tasks[0].id } });
    await db.run('update queue set next_at = ?', [10_000]);

    expect(await claim(db, { tenantId: 1, now: 5_000, random: fixedRandom })).toBeNull();
    expect(await claim(db, { tenantId: 1, now: 10_000, random: fixedRandom })).not.toBeNull();
  });

  it('answers nothing at all for an empty queue', async () => {
    const db = await seeded();

    expect(await claim(db, { tenantId: 1, random: fixedRandom })).toBeNull();
  });

  it('keeps one workspace’s queue out of another’s batch', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });
    await append(db, { tenantId: 2, type: 'task.complete', args: { task_id: 1 } });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    expect(claimed?.commands).toHaveLength(1);
    expect(await waiting(db)).toEqual([1, 2]);
  });

  it('leaves a workspace off the worklist while ITS head is backing off', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });
    await db.run('update queue set next_at = ? where tenant_id = 1', [10_000]);
    // A fresh write behind the backing-off head: the queue's smallest next_at
    // is now zero, and the workspace still cannot move.
    await append(db, { tenantId: 1, type: 'task.reopen', args: { task_id: 1 } });
    await append(db, { tenantId: 2, type: 'task.complete', args: { task_id: 1 } });

    expect(await waiting(db, 5_000)).toEqual([2]);
    expect(await waiting(db, 10_000)).toEqual([1, 2]);
  });
});

describe('settling what the server said', () => {
  it('drops every command it applied', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });
    await append(db, { tenantId: 1, type: 'task.reopen', args: { task_id: 1 } });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });
    const report = await settle(db, claimed!, readBatch(recorded.commandsApplied));

    expect(report.sent).toBe(2);
    expect(await depth(db, 1)).toBe(0);
  });

  it('buries the refusal and puts the SKIPPED ones back unclaimed', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });
    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 2 } });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });
    const report = await settle(db, claimed!, readBatch(recorded.commandsRefused));

    expect(report).toMatchObject({ refused: 1, skipped: 1 });
    expect(await depth(db, 1)).toBe(1);

    const back = (await entries(db, 1))[0];

    // It never ran, so it has not been tried.
    expect(back.batchKey).toBeNull();
    expect(back.tries).toBe(0);

    const dead = await buried(db, 1);

    expect(dead[0]).toMatchObject({ reason: 'refused', code: 'not_found', httpStatus: 404 });
  });

  it('adopts a minted id into the store and into the queue behind it', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'task.create', args: { space_id: first.spaces[0].id, title: 'x' },
    });
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    // A follow-up queued after the batch was claimed, so it is not in it.
    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: made.mintedLocalId } });

    await settle(db, claimed!, outcome({
      results: [{ id: `c${made.seq}`, type: 'task.create', status: 'ok', data: { task_id: 91 }, temp_id: `t${made.seq}` }],
      minted: new Map([[`t${made.seq}`, 91]]),
    }));

    expect(await task(db, 1, 91)).not.toBeNull();
    expect(await task(db, 1, made.mintedLocalId as number)).toBeNull();
    expect(await db.all('select * from links where task_id = 91')).toHaveLength(1);

    const left = (await entries(db, 1))[0];

    // Leaving -1 in args would send task_id: -1, a 404 about a row nobody can find.
    expect(left.args.task_id).toBe(91);
    expect(left.targetTaskId).toBe(91);
  });

  it('ignores a temp name this queue did not mint', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await expect(settle(db, claimed!, readBatch(recorded.commandsCreate))).resolves.toBeTruthy();
  });

  it('takes a refused create’s dependents with it', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'task.create', args: { space_id: first.spaces[0].id, title: 'x' },
    });
    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: made.mintedLocalId } });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await settle(db, claimed!, outcome({
      verdict: 'refused',
      results: [
        { id: `c${made.seq}`, type: 'task.create', status: 'error', error: { code: 'forbidden', message: 'no', http_status: 403 } },
        { id: `c${made.seq + 1}`, type: 'task.complete', status: 'skipped' },
      ],
    }));

    // The dependent names a task that will never exist.
    expect(await depth(db, 1)).toBe(0);
    expect(await task(db, 1, made.mintedLocalId as number)).toBeNull();
    expect((await buried(db, 1)).map((row) => row.reason)).toEqual(['refused', 'orphaned']);
  });

  it('strikes a refused create from a queued drop that names it as a neighbour, keeping the drop', async () => {
    const db = await seeded();
    const other = first.tasks[0].id;

    const made = await append(db, {
      tenantId: 1, type: 'task.create', args: { space_id: first.spaces[0].id, title: 'x' },
    });
    const local = made.mintedLocalId!;
    await append(db, { tenantId: 1, type: 'task.place', args: { task_id: other, section_id: null, before_id: local } });
    await append(db, { tenantId: 1, type: 'task.move', args: { task_id: other, space_id: first.spaces[0].id, after_id: local, before_id: 7 } });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom, limit: 1 });

    await settle(db, claimed!, outcome({
      verdict: 'refused',
      results: [{ id: `c${made.seq}`, type: 'task.create', status: 'error', error: { code: 'forbidden', message: 'no', http_status: 403 } }],
    }));

    expect((await entries(db, 1)).map((entry) => [entry.type, entry.args])).toEqual([
      ['task.place', { task_id: other, section_id: null, at: 'end' }],
      ['task.move', { task_id: other, space_id: first.spaces[0].id, before_id: 7 }],
    ]);
  });

  it('keeps the key and backs off on a retry', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });
    const claimed = await claim(db, { tenantId: 1, now: 1_000, random: fixedRandom });

    const report = await settle(db, claimed!, outcome({ verdict: 'retry', status: 503 }), 1_000);

    expect(report.retrying).toBe(true);

    const held = (await entries(db, 1))[0];

    // A fresh key would be a second execution of anything the first attempt reached.
    expect(held.batchKey).toBe(claimed?.key);
    expect(held.tries).toBe(1);
    expect(held.nextAt).toBe(1_000 + backoffFor(1));
  });

  it('buries the whole batch once it is out of tries, with no per-command detail', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await db.run('update queue set tries = ?', [MAX_TRIES - 1]);

    const report = await settle(db, { ...claimed!, tries: MAX_TRIES - 1 }, outcome({ verdict: 'retry', status: 503 }));

    expect(report.exhausted).toBe(true);
    expect(await depth(db, 1)).toBe(0);

    const dead = await buried(db, 1);

    // The server never decided anything about it, so there is nothing to show.
    expect(dead[0]).toMatchObject({ reason: 'exhausted', detail: null, code: null });
  });

  it('settles a replayed answer exactly as it settles a fresh one', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    const answer = readBatch(recorded.commandsReplayed);

    // Recorded from a real second POST under the same key: the server kept the
    // first attempt's body, so the per-command verdicts are all there. The
    // queue must read it as done — retrying because a header said `replay`
    // would send work the server has already recorded as finished.
    expect(answer.replayed).toBe(true);

    const report = await settle(db, claimed!, answer);

    expect(report.sent).toBe(1);
    expect(await depth(db, 1)).toBe(0);
    expect(await buried(db, 1)).toHaveLength(0);
  });

  it('reads replay_body_unavailable as work already done, never as an error', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    const report = await settle(db, claimed!, readBatch({
      status: 200, headers: { 'X-Idempotent-Replay': '1' },
      body: { success: true, replay_body_unavailable: true },
    }));

    expect(report.requery).toBe(true);
    // Re-sending them under a fresh key would do the work a second time.
    expect(await depth(db, 1)).toBe(0);
    expect(await buried(db, 1)).toHaveLength(0);
  });
});

describe('putting a batch back', () => {
  it('unclaims every row it named, unsent and untried', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await unclaim(db, claimed!);

    const held = (await entries(db, 1))[0];

    expect(held.batchKey).toBeNull();
    expect(held.tries).toBe(0);
  });
});

describe('the backoff', () => {
  it('doubles from a second and stops at thirty', () => {
    expect(backoffFor(0)).toBe(0);
    expect(backoffFor(1)).toBe(1_000);
    expect(backoffFor(2)).toBe(2_000);
    expect(backoffFor(6)).toBe(32_000 > 30_000 ? 30_000 : 32_000);
    expect(backoffFor(12)).toBe(30_000);
  });
});

describe('adopting an id by hand', () => {
  it('moves the row, its links and its children', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'task.create', args: { space_id: first.spaces[0].id, title: 'parent' },
    });

    await db.run('update tasks set parent_task_id = ? where id = ?', [made.mintedLocalId!, first.tasks[0].id]);

    await adopt(db, 1, made.mintedLocalId!, 500);

    expect((await task(db, 1, first.tasks[0].id))?.parent_task_id).toBe(500);
  });

  it('re-aims every task reference queued against it, not only the rows it is the target of', async () => {
    const db = await seeded();
    const other = first.tasks[0].id;

    const made = await append(db, {
      tenantId: 1, type: 'task.create', args: { space_id: first.spaces[0].id, title: 'neighbour' },
    });
    const local = made.mintedLocalId!;

    await append(db, { tenantId: 1, type: 'task.place', args: { task_id: other, section_id: null, before_id: local } });
    await append(db, { tenantId: 1, type: 'task.move', args: { task_id: other, space_id: first.spaces[0].id, after_id: local } });
    await append(db, { tenantId: 1, type: 'task.create', args: { space_id: first.spaces[0].id, title: 'child', parent_task_id: local } });

    await adopt(db, 1, local, 500);

    const rows = await db.all<{ type: string; args: string; target_task_id: number | null }>('select type, args, target_task_id from queue where seq > ? order by seq', [made.seq]);
    expect(rows.map((row) => [row.type, JSON.parse(row.args).before_id ?? JSON.parse(row.args).after_id ?? JSON.parse(row.args).parent_task_id])).toEqual([
      ['task.place', 500], ['task.move', 500], ['task.create', 500],
    ]);
    // Their own targets are untouched.
    expect(rows.slice(0, 2).map((row) => Number(row.target_task_id))).toEqual([other, other]);
  });
});

describe('a create the server will never mint', () => {
  it('leaves nothing behind when the batch is exhausted', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'task.create', args: { space_id: first.spaces[0].id, title: 'On the train' },
    });
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await db.run('update queue set tries = ?', [MAX_TRIES - 1]);
    await settle(db, { ...claimed!, tries: MAX_TRIES - 1 }, outcome({ verdict: 'retry', status: 503 }));

    // ⚠️ A NEGATIVE-ID ROW WITH NO QUEUE ENTRY BEHIND IT is a card that looks
    // real, syncs never, and cannot be completed. The refused-create cascade
    // always cleaned up; this path used not to.
    expect(await task(db, 1, made.mintedLocalId!)).toBeNull();
    expect(await db.all('select * from links where task_id = ?', [made.mintedLocalId!])).toHaveLength(0);
    expect((await buried(db, 1))[0].reason).toBe('exhausted');
  });

  it('leaves nothing behind when the server could not keep the answer', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'task.create', args: { space_id: first.spaces[0].id, title: 'On the train' },
    });
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await settle(db, claimed!, readBatch({
      status: 200, headers: { 'X-Idempotent-Replay': '1' },
      body: { success: true, replay_body_unavailable: true },
    }));

    // The work happened, so the next pull brings the real task down. The
    // optimistic row is now orphaned from the queue entry that named it, so
    // nothing would ever adopt it — left behind, the reader sees it twice.
    expect(await task(db, 1, made.mintedLocalId!)).toBeNull();
    expect(await depth(db, 1)).toBe(0);
    expect(await buried(db, 1)).toHaveLength(0);
  });
});

describe('adopting an id the store already holds', () => {
  it('drops the local duplicate instead of colliding with it', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'task.create', args: { space_id: first.spaces[0].id, title: 'On the train' },
    });
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    // The reply was lost, the sync pulled anyway, and the server HAD created
    // it — so the real row is already here when the replayed answer arrives.
    await applyPull(db, 1, {
      ...first,
      cursor: 'after',
      tasks: [{ ...first.tasks[0], id: 91, title: 'On the train' }],
      links: [{ task_id: 91, space_id: first.spaces[0].id, section_id: null, rank: 'i', is_home: true }],
    });

    await expect(settle(db, claimed!, outcome({
      results: [{
        id: `c${made.seq}`, type: 'task.create', status: 'ok',
        data: { task_id: 91 }, temp_id: `t${made.seq}`,
      }],
      minted: new Map([[`t${made.seq}`, 91]]),
    }))).resolves.toBeTruthy();

    // A bare rename would have violated the (tenant_id, id) primary key here,
    // thrown out of settle and drain and sync, and repeated on every sync
    // afterwards because the batch stays claimed.
    expect((await task(db, 1, 91))?.title).toBe('On the train');
    expect(await task(db, 1, made.mintedLocalId!)).toBeNull();
    expect(await db.all('select * from links where task_id = ?', [made.mintedLocalId!])).toHaveLength(0);
    expect(await db.all('select * from links where task_id = 91')).toHaveLength(1);
  });

  /**
   * ⚠️ THE ORDERING THE e2e DODGES. `offline-restart.spec.ts` goes online
   * between the create and the move, which is the one sequence where the move
   * is queued against an id the server already minted. Planning a block and
   * then dragging it on the same train is the ordinary one.
   */
  it('follows a minted block id into the moves already queued against it', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'block.create',
      args: { title: 'Deep work', block_date: '2026-09-22', start_time: '09:00', duration_minutes: 60 },
    });
    const moved = await append(db, {
      tenantId: 1, type: 'block.move',
      args: { block_id: -made.seq, block_date: '2026-09-23', start_time: '11:00' },
    });
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await settle(db, claimed!, outcome({
      results: [{ id: `c${made.seq}`, type: 'block.create', status: 'ok', data: { block_id: 900 } }],
    }));

    // Left naming -seq the move goes out about a row nobody can look up, the
    // server answers 404, and the drag is buried as refused and lost.
    expect(moved.seq).toBeGreaterThan(made.seq);
    expect(await db.all('select id from time_blocks')).toEqual([{ id: 900 }]);
    expect((await entries(db, 1)).map((entry) => entry.args.block_id)).toEqual([900]);
  });

  it('answers an ok with no block id by dropping the row and its moves', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'block.create',
      args: { title: 'Deep work', block_date: '2026-09-22', start_time: '09:00', duration_minutes: 60 },
    });

    await append(db, {
      tenantId: 1, type: 'block.move',
      args: { block_id: -made.seq, block_date: '2026-09-23', start_time: '11:00' },
    });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await settle(db, claimed!, outcome({
      results: [{ id: `c${made.seq}`, type: 'block.create', status: 'ok', data: {} }],
    }));

    // `Number(undefined)` is `NaN`: nothing adopts the row, and its queue entry
    // has already gone. Kept, it is a block that syncs never and a move naming
    // an id no lookup can resolve.
    expect(await db.all('select id from time_blocks')).toEqual([]);
    expect(await depth(db, 1)).toBe(0);
    expect((await buried(db, 1)).map((row) => row.reason)).toEqual(['orphaned']);
  });

  it('takes a refused block create’s moves with it', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'block.create',
      args: { title: 'Deep work', block_date: '2026-09-22', start_time: '09:00', duration_minutes: 60 },
    });
    await append(db, {
      tenantId: 1, type: 'block.move',
      args: { block_id: -made.seq, block_date: '2026-09-23', start_time: '11:00' },
    });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await settle(db, claimed!, outcome({
      verdict: 'refused',
      results: [
        { id: `c${made.seq}`, type: 'block.create', status: 'error', error: { code: 'forbidden', message: 'no', http_status: 403 } },
      ],
    }));

    // `mints` means "brings a TASK into being", so the orphan sweep above
    // cannot see this one: without its own pass the move stays queued naming a
    // block that will never exist.
    expect(await depth(db, 1)).toBe(0);
    expect(await db.all('select id from time_blocks')).toEqual([]);
    expect((await buried(db, 1)).map((row) => row.reason)).toEqual(['refused', 'orphaned']);
  });

  it('takes a refused task create’s block AND that block’s moves with it', async () => {
    const db = await seeded();

    const madeTask = await append(db, {
      tenantId: 1, type: 'task.create',
      args: { space_id: first.spaces[0].id, title: 'On the train' },
    });
    const madeBlock = await append(db, {
      tenantId: 1, type: 'block.create',
      args: { task_id: -madeTask.seq, block_date: '2026-09-22', start_time: '09:00', duration_minutes: 60 },
    });

    await append(db, {
      tenantId: 1, type: 'block.move',
      args: { block_id: -madeBlock.seq, block_date: '2026-09-23', start_time: '11:00' },
    });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await settle(db, claimed!, outcome({
      verdict: 'refused',
      results: [
        { id: `c${madeTask.seq}`, type: 'task.create', status: 'error', error: { code: 'forbidden', message: 'no', http_status: 403 } },
        { id: `c${madeBlock.seq}`, type: 'block.create', status: 'skipped' },
      ],
    }));

    // Two links down: the task create was refused, so the block create is
    // buried for naming it — and the drag of that block names an id no server
    // will ever mint. The task loop must hand the block's local id to the block
    // sweep or this move survives both of them.
    expect(await depth(db, 1)).toBe(0);
    expect(await db.all('select id from time_blocks')).toEqual([]);
    expect((await buried(db, 1)).map((row) => `${row.type}:${row.reason}`))
      .toEqual(['task.create:refused', 'block.create:orphaned', 'block.move:orphaned']);
  });

  /**
   * ⚠️ THE SAME CHAIN WITH A COMMENT IN THE MIDDLE, AND IT HAD NO TEST.
   * `orphanDependents`'s task loop buries the `comment.create` that names a
   * refused `task.create`, and the edit queued behind THAT comment is two
   * links down — reachable only if the loop hands the comment's own local id
   * to the second pass, exactly as it does for a block. Measured: deleting
   * `dropped.rows.add(-entry.seq)` from that branch left the core suite green.
   */
  it('takes a refused task create\u2019s comment AND that comment\u2019s edit with it', async () => {
    const db = await seeded();

    const madeTask = await append(db, {
      tenantId: 1, type: 'task.create',
      args: { space_id: first.spaces[0].id, title: 'On the train' },
    });
    const madeComment = await append(db, {
      tenantId: 1, type: 'comment.create', args: { task_id: -madeTask.seq, body: 'First draft.' },
    });

    await append(db, {
      tenantId: 1, type: 'comment.update', args: { comment_id: -madeComment.seq, body: 'Second draft.' },
    });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    // The edit is cut from the batch, because the create that mints the id it
    // names is in the same prefix — so only the sweep can ever retire it.
    expect(claimed?.commands.map((command) => command.type)).toEqual(['task.create', 'comment.create']);

    await settle(db, claimed!, outcome({
      verdict: 'refused',
      results: [
        { id: `c${madeTask.seq}`, type: 'task.create', status: 'error', error: { code: 'forbidden', message: 'no', http_status: 403 } },
        { id: `c${madeComment.seq}`, type: 'comment.create', status: 'skipped' },
      ],
    }));

    expect(await depth(db, 1)).toBe(0);
    expect(await db.all('select id from comments')).toEqual([]);
    expect((await buried(db, 1)).map((row) => `${row.type}:${row.reason}`))
      .toEqual(['task.create:refused', 'comment.create:orphaned', 'comment.update:orphaned']);
  });

  it('follows a minted note id into the edits already queued against it', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'note.create',
      args: { space_id: first.spaces[0].id, title: 'Running order' },
    });
    const edited = await append(db, {
      tenantId: 1, type: 'note.update', args: { note_id: -made.seq, body: 'Doors at seven.' },
    });
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await settle(db, claimed!, outcome({
      results: [{ id: `c${made.seq}`, type: 'note.create', status: 'ok', data: { note_id: 412 } }],
    }));

    // Left naming -seq, the edit goes out about a row nobody can look up, the
    // server answers 404, and the correction is buried as refused and lost
    // while the note on screen still shows it.
    expect(edited.seq).toBeGreaterThan(made.seq);
    expect(await db.all('select id, title, body from notes')).toEqual([
      { id: 412, title: 'Running order', body: 'Doors at seven.' },
    ]);
    expect((await entries(db, 1)).map((entry) => entry.args.note_id)).toEqual([412]);
  });

  // 2026-10-01: a list drawn before the push answered still held -seq; a
  // delete pressed on it 23 s later went out naming it and was refused.
  it('names the adopted id in a note write made after the push answered', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'note.create',
      args: { space_id: first.spaces[0].id, title: 'Running order' },
    });

    await settle(db, (await claim(db, { tenantId: 1, random: fixedRandom }))!, outcome({
      results: [{ id: `c${made.seq}`, type: 'note.create', status: 'ok', data: { note_id: 412 } }],
    }));
    await pinNote(db, 1, -made.seq, true);
    await editNote(db, 1, -made.seq, { folderId: null });
    await deleteNote(db, 1, -made.seq);

    expect((await entries(db, 1)).map((entry) => entry.args.note_id)).toEqual([412, 412, 412]);
    // Another database (a sign-out's fresh one) starts its seq again: the mapping is not its.
    const other = await seeded();
    await deleteNote(other, 1, -made.seq);
    expect((await entries(other, 1)).map((entry) => entry.args.note_id)).toEqual([-made.seq]);
  });

  it('follows the id into the queue even when the pull brought the real note first', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'note.create',
      args: { space_id: first.spaces[0].id, title: 'Running order' },
    });

    await append(db, {
      tenantId: 1, type: 'note.update', args: { note_id: -made.seq, body: 'Doors at seven.' },
    });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    // The create committed and the reply was lost; the pull that followed
    // carried the server's own copy, so by the time the replayed answer lands
    // the real row is already here and the local one is a duplicate to drop.
    await applyPull(db, 1, {
      ...first,
      notes: [{
        id: 412, space_id: first.spaces[0].id, folder_id: null,
        title: 'Running order', body: null, rank: 'a', pinned_at: null, updated_at: null,
      }],
    });

    await settle(db, claimed!, outcome({
      results: [{ id: `c${made.seq}`, type: 'note.create', status: 'ok', data: { note_id: 412 } }],
    }));

    // ⚠️ THE BRANCH THAT DROPS THE DUPLICATE STILL OWES THE QUEUE ITS RENAME.
    // An adoption that rewrote the tail only on the branch it kept would leave
    // this edit naming -seq for ever, which is a 404 and a lost correction —
    // the same defect, reached by the other path.
    expect(await db.all('select id from notes')).toEqual([{ id: 412 }]);
    expect((await entries(db, 1)).map((entry) => entry.args.note_id)).toEqual([412]);
  });

  it('answers an ok with no note id by dropping the row and its edits', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'note.create',
      args: { space_id: first.spaces[0].id, title: 'Running order' },
    });

    await append(db, {
      tenantId: 1, type: 'note.update', args: { note_id: -made.seq, body: 'Doors at seven.' },
    });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await settle(db, claimed!, outcome({
      results: [{ id: `c${made.seq}`, type: 'note.create', status: 'ok', data: {} }],
    }));

    // Nothing adopts the row and its queue entry has already gone. Kept, it is
    // a page that syncs never and an edit naming an id no lookup resolves.
    expect(await db.all('select id from notes')).toEqual([]);
    expect(await depth(db, 1)).toBe(0);
    expect((await buried(db, 1)).map((row) => row.reason)).toEqual(['orphaned']);
  });

  it('takes a refused note create’s edits and deletes with it', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'note.create',
      args: { space_id: first.spaces[0].id, title: 'Running order' },
    });

    await append(db, {
      tenantId: 1, type: 'note.update', args: { note_id: -made.seq, body: 'Doors at seven.' },
    });
    await append(db, { tenantId: 1, type: 'note.delete', args: { note_id: -made.seq } });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await settle(db, claimed!, outcome({
      verdict: 'refused',
      results: [
        { id: `c${made.seq}`, type: 'note.create', status: 'error', error: { code: 'forbidden', message: 'no', http_status: 403 } },
      ],
    }));

    // `mints` means "brings a TASK into being", so the orphan sweep keyed on
    // `target_task_id` cannot see this one. Without the second list both
    // follow-ups stay queued naming a note that will never exist.
    expect(await depth(db, 1)).toBe(0);
    expect(await db.all('select id from notes')).toEqual([]);
    expect((await buried(db, 1)).map((row) => `${row.type}:${row.reason}`))
      .toEqual(['note.create:refused', 'note.update:orphaned', 'note.delete:orphaned']);
  });

  it('drops a condemned batch’s note, which no `mints` flag would have caught', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'note.create',
      args: { space_id: first.spaces[0].id, title: 'Running order' },
    });
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await condemn(db, claimed!, 'the envelope was malformed', 422);

    // Nothing will ever send it, so the page this device drew will never exist
    // anywhere else — and a negative-id note with no queue entry behind it
    // looks exactly like one somebody else can open.
    expect(await db.all('select id from notes')).toEqual([]);
    expect((await buried(db, 1)).map((row) => `${row.type}:${row.reason}`))
      .toEqual(['note.create:undeliverable']);
    // `mints` is "brings a TASK into being", so it is false here — the sweep
    // that found this row went by type instead.
    expect(made.mintedLocalId).toBeNull();
  });

  /**
   * ⚠️ THE THREE DOORS THE ORPHAN SWEEP WAS NOT WATCHING. A refused create ran
   * it; `requery`, an exhausted batch and `condemn` each dropped the
   * optimistic row and deleted their own queue entries, and the follow-up
   * queued BEHIND the batch — which `claim()` deliberately did not send — was
   * left naming `-7` for ever. It goes out, earns a 404, and lands in the tray
   * as a refusal of the EDIT rather than a consequence of the create.
   *
   * True for a task's dependents since the first phase and for a block's since
   * batch 4; the note would have been the third, so it is closed for all of
   * them at once.
   *
   * ⚠️ AND IT IS RUN PER FAMILY, BECAUSE THE FIRST CUT OF IT WAS NOT. Written
   * for notes alone, it held one of the three branches `forgetMints` walks:
   * the comment branch batch 6 added, and the block branch that predated it,
   * were both free to lose their `dropped.rows.add` with the suite still
   * green. {@link FAMILIES} × {@link DOORS} is the whole rule.
   */
  it.each(DOORS.flatMap(({ door, finish }) => FAMILIES.map((family) => ({ door, finish, ...family }))))(
    'takes the $follow queued behind a $create with it after $door',
    async ({ finish, create, follow, table }) => {
      const db = await seeded();

      const made = await append(db, { tenantId: 1, type: create, args: CREATE_ARGS[create] });
      const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

      // Queued AFTER the claim, which is the ordinary shape: `claim()` cuts
      // before a follow-up naming a row the same prefix is still creating, so
      // this row is never in the batch that settles.
      await append(db, { tenantId: 1, type: follow, args: FOLLOW_ARGS[follow](-made.seq) });

      await finish(db, claimed!);

      expect(await depth(db, 1)).toBe(0);
      expect(await db.all(`select id from ${table}`)).toEqual([]);
      expect((await buried(db, 1)).map((row) => `${row.type}:${row.reason}`))
        .toContainEqual(`${follow}:orphaned`);
    }
  );

  it('takes a task’s dependents with it when the batch is exhausted', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'task.create',
      args: { space_id: first.spaces[0].id, title: 'On the train' },
    });
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await append(db, {
      tenantId: 1, type: 'task.complete', args: { task_id: made.mintedLocalId },
    });

    await db.run('update queue set tries = ? where batch_key = ?', [MAX_TRIES - 1, claimed!.key]);

    await settle(db, { ...claimed!, tries: MAX_TRIES - 1 }, outcome({ verdict: 'retry', status: 503 }));

    expect(await depth(db, 1)).toBe(0);
    expect((await buried(db, 1)).map((row) => `${row.type}:${row.reason}`))
      .toEqual(['task.create:exhausted', 'task.complete:orphaned']);
  });

  /**
   * ⚠️ THE FOURTH FAMILY `DEPENDS_ON`'S OWN DOCBLOCK NAMES. `comment.create`
   * used to have no entry in `MINTS_ROW` because nothing ever named a
   * comment; `comment.update`/`comment.delete` are the reason it does now,
   * and `adoptCommentWithin` needs the same repointing tail
   * `adoptBlockWithin`/`adoptNoteWithin` already have or an edit made on the
   * same train as the post it corrects goes out naming `-seq`, earns a 404,
   * and is buried as refused while the line on screen still shows it.
   */
  it('follows a minted comment id into the edit already queued against it', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'comment.create', args: { task_id: first.tasks[0].id, body: 'First draft.' },
    });
    const edited = await append(db, {
      tenantId: 1, type: 'comment.update', args: { comment_id: -made.seq, body: 'Second draft.' },
    });
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await settle(db, claimed!, outcome({
      results: [{ id: `c${made.seq}`, type: 'comment.create', status: 'ok', data: { comment_id: 1100 } }],
    }));

    // Left naming -seq, the edit goes out about a row nobody can look up, the
    // server answers 404, and the correction is buried as refused and lost
    // while the line on screen still shows it.
    expect(edited.seq).toBeGreaterThan(made.seq);
    // Both overlays already drew: `comment.update`'s own applyLocally ran the
    // moment it was queued, over the still-local row.
    expect(await db.all('select id, body from comments')).toEqual([{ id: 1100, body: 'Second draft.' }]);
    expect((await entries(db, 1)).map((entry) => entry.args.comment_id)).toEqual([1100]);
  });

  /**
   * ⚠️ BOTH DEPENDENTS, NOT ONLY THE FIRST — `repointQueue` walks every row of
   * every type `DEPENDS_ON` maps to the field, not merely the nearest one.
   * The local row is gone by the time this settles: `comment.delete`'s own
   * overlay already deleted it, the moment it was queued, which is correct —
   * compose, edit and delete a line before it ever reaches the server and
   * there is nothing left to show. What must still happen is the QUEUE
   * following the id, so a version of this batch that DID keep the row (an
   * edit with no delete behind it) would not find its correction unsendable.
   */
  it('repoints every dependent queued against the same minted comment id', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'comment.create', args: { task_id: first.tasks[0].id, body: 'First draft.' },
    });
    await append(db, {
      tenantId: 1, type: 'comment.update', args: { comment_id: -made.seq, body: 'Second draft.' },
    });
    await append(db, { tenantId: 1, type: 'comment.delete', args: { comment_id: -made.seq } });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    expect(claimed?.commands.map((command) => command.type)).toEqual(['comment.create']);

    await settle(db, claimed!, outcome({
      results: [{ id: `c${made.seq}`, type: 'comment.create', status: 'ok', data: { comment_id: 1100 } }],
    }));

    expect(await db.all('select id from comments')).toEqual([]);
    expect((await entries(db, 1)).map((entry) => entry.args.comment_id)).toEqual([1100, 1100]);
  });

  it('answers an ok with no comment id by dropping the row and its edits', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'comment.create', args: { task_id: first.tasks[0].id, body: 'First draft.' },
    });

    await append(db, {
      tenantId: 1, type: 'comment.update', args: { comment_id: -made.seq, body: 'Second draft.' },
    });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await settle(db, claimed!, outcome({
      results: [{ id: `c${made.seq}`, type: 'comment.create', status: 'ok', data: {} }],
    }));

    // Nothing adopts the row and its queue entry has already gone. Kept, it
    // is a line that syncs never and an edit naming an id no lookup resolves
    // — the block/note precedent this branch used to be the one exception to.
    expect(await db.all('select id from comments')).toEqual([]);
    expect(await depth(db, 1)).toBe(0);
    expect((await buried(db, 1)).map((row) => row.reason)).toEqual(['orphaned']);
  });

  it('takes a refused comment create’s edit and removal with it', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'comment.create', args: { task_id: first.tasks[0].id, body: 'First draft.' },
    });

    await append(db, {
      tenantId: 1, type: 'comment.update', args: { comment_id: -made.seq, body: 'Second draft.' },
    });
    await append(db, { tenantId: 1, type: 'comment.delete', args: { comment_id: -made.seq } });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await settle(db, claimed!, outcome({
      verdict: 'refused',
      results: [
        { id: `c${made.seq}`, type: 'comment.create', status: 'error', error: { code: 'forbidden', message: 'no', http_status: 403 } },
      ],
    }));

    // `mints` means "brings a TASK into being", so the orphan sweep keyed on
    // `target_task_id` cannot see this one — `MINTS_ROW`'s own second list is
    // what finds it.
    expect(await depth(db, 1)).toBe(0);
    expect(await db.all('select id from comments')).toEqual([]);
    expect((await buried(db, 1)).map((row) => `${row.type}:${row.reason}`))
      .toEqual(['comment.create:refused', 'comment.update:orphaned', 'comment.delete:orphaned']);
  });
});

describe('drawing a note before the server has seen it', () => {
  it('writes the page under a negative id, at the top of its shelf', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'note.create',
      args: { space_id: first.spaces[0].id, title: 'Running order', body: 'Doors at seven.' },
    }, 1000);

    expect(await db.all('select id, space_id, title, body, rank from notes')).toEqual([{
      id: -made.seq, space_id: first.spaces[0].id,
      title: 'Running order', body: 'Doors at seven.', rank: '',
    }]);
  });

  it('gives the create a client token, because the reply can be lost', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'note.create',
      args: { space_id: first.spaces[0].id, title: 'Running order' },
    }, 1000, fixedRandom);

    expect(made.clientToken).toEqual(expect.any(String));
    expect((await entries(db, 1))[0].args.client_token).toBe(made.clientToken);
  });

  it('writes only the fields an edit actually carried', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'note.create',
      args: {
        space_id: first.spaces[0].id, title: 'Running order',
        body: 'Doors at seven.', folder_id: 7,
      },
    });

    await append(db, {
      tenantId: 1, type: 'note.update', args: { note_id: -made.seq, body: 'Doors at half six.' },
    });

    // ⚠️ AN AUTOSAVE OF THE BODY MUST NOT RENAME THE NOTE OR UNFILE IT. That
    // is the defect the web fixed with `writtenFields()`: an overlay that
    // wrote all three would show "Untitled", on no shelf, until the pull.
    expect(await db.all('select title, body, folder_id from notes')).toEqual([
      { title: 'Running order', body: 'Doors at half six.', folder_id: 7 },
    ]);
  });

  it('takes the page off the board when a delete is queued', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'note.create',
      args: { space_id: first.spaces[0].id, title: 'Running order' },
    });

    await append(db, { tenantId: 1, type: 'note.delete', args: { note_id: -made.seq } });

    expect(await db.all('select id from notes')).toEqual([]);
  });

  /**
   * ⚠️ THE PULL PUTS THE SERVER'S OPINION BACK AND THE REPLAY MUST TAKE IT OFF
   * AGAIN. `notes` walks incrementally and is UPSERTED, so a note this device
   * has queued a delete or an edit for comes down again on every pull until
   * the command lands — and without `applyPull`'s replay the reader watches
   * their own work revert while the tray cheerfully reports it queued.
   */
  /** V35: the note's own post-it colour rides the feed, and a queued pick (or clear) replays over a pull. */
  it("pulls a note's colour, and keeps a queued pick over a pull that re-sends the old one", async () => {
    const db = await seeded();
    const server = {
      id: 700, space_id: first.spaces[0].id, folder_id: null, title: 'Running order',
      body: 'Doors at seven.', rank: 'a', pinned_at: null, updated_at: null, postit_colour: 'pink',
    };

    await applyPull(db, 1, { ...first, notes: [server] });
    expect(await db.get('select postit_colour from notes where id = 700')).toEqual({ postit_colour: 'pink' });
    // Recoloured on another device: the next pull brings it.
    await applyPull(db, 1, { ...first, reset: false, notes: [{ ...server, postit_colour: 'blue' }] });
    expect(await db.get('select postit_colour from notes where id = 700')).toEqual({ postit_colour: 'blue' });

    await editNote(db, 1, 700, { postitColour: null });
    await applyPull(db, 1, { ...first, notes: [server] });
    expect(await db.get('select postit_colour from notes where id = 700')).toEqual({ postit_colour: null });
    expect((await entries(db, 1)).at(-1)?.args).toEqual({ note_id: 700, postit_colour: null });
  });

  it('survives a pull that re-sends the note the queue is still changing', async () => {
    const db = await seeded();
    const spaceId = first.spaces[0].id;
    const server = {
      id: 700, space_id: spaceId, folder_id: null, title: 'Running order',
      body: 'Doors at seven.', rank: 'a', pinned_at: null, updated_at: null,
    };

    await applyPull(db, 1, { ...first, notes: [server] });
    await append(db, { tenantId: 1, type: 'note.update', args: { note_id: 700, body: 'Doors at half six.' } });
    await append(db, {
      tenantId: 1, type: 'note.create', args: { space_id: spaceId, title: 'Bar rota' },
    });

    await applyPull(db, 1, { ...first, notes: [server] });

    expect(await db.all('select id, title, body from notes order by id desc')).toEqual([
      { id: 700, title: 'Running order', body: 'Doors at half six.' },
      // ⚠️ AND THE LOCALLY-CREATED PAGE IS STILL HERE. The create is an upsert
      // for exactly this: a `reset` drops the row and the replay is the only
      // thing that ever puts it back.
      { id: expect.any(Number), title: 'Bar rota', body: null },
    ]);

    await append(db, { tenantId: 1, type: 'note.delete', args: { note_id: 700 } });
    await applyPull(db, 1, { ...first, notes: [server] });

    expect(await db.all('select id from notes where id = 700')).toEqual([]);
  });
});

describe('drawing the Home arrangement before the server has seen it', () => {
  const homeCards = {
    stacks: [['today_plan', '-badges'], ['blocked', 'assigned']],
    stock: [['today_plan', 'badges'], ['assigned', 'blocked']],
  };

  it('writes the stacks the moment an arrange is queued', async () => {
    const db = await seeded();

    await applyPull(db, 1, { ...first, homeCards });
    await append(db, { tenantId: 1, type: 'home.arrange', args: { stacks: [['files']] } });

    expect(await db.all('select stacks, stock from home_cards')).toEqual([
      { stacks: JSON.stringify([['files']]), stock: JSON.stringify(homeCards.stock) },
    ]);
  });

  it('copies the stock into the stacks the moment a reset is queued', async () => {
    const db = await seeded();

    await applyPull(db, 1, { ...first, homeCards });
    await append(db, { tenantId: 1, type: 'home.arrange', args: { stacks: [['files']] } });
    await append(db, { tenantId: 1, type: 'home.reset', args: {} });

    expect(await db.all('select stacks from home_cards')).toEqual([{ stacks: JSON.stringify(homeCards.stock) }]);
  });

  /**
   * ⚠️ THE PULL PUTS THE SERVER'S OLD ARRANGEMENT BACK AND THE REPLAY MUST
   * TAKE IT OFF AGAIN. `home_cards` is a whole-set bucket, replaced wholesale
   * on every pull that carries it — so an arrange this device has queued but
   * not sent yet is overwritten by whatever the pull answers, unless
   * `applyPull`'s replay lays it back on top, exactly as it does for a note or
   * a locally created task.
   */
  it('survives a pull that re-sends the arrangement the queue is still changing', async () => {
    const db = await seeded();

    await applyPull(db, 1, { ...first, homeCards });
    await append(db, { tenantId: 1, type: 'home.arrange', args: { stacks: [['files']] } });

    // The pull answers with the OLD arrangement — the server has not seen the
    // queued write yet.
    await applyPull(db, 1, { ...first, homeCards });

    expect(await db.all('select stacks from home_cards')).toEqual([{ stacks: JSON.stringify([['files']]) }]);
  });
});

describe('the due prefix', () => {
  it('stops at the first entry that is not due yet', async () => {
    const db = await seeded();

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 1 } });
    await append(db, { tenantId: 1, type: 'task.reopen', args: { task_id: 1 } });
    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: 2 } });

    const held = await entries(db, 1);

    await db.run('update queue set next_at = ? where seq = ?', [50_000, held[1].seq]);

    const claimed = await claim(db, { tenantId: 1, now: 1_000, random: fixedRandom });

    // ⚠️ THIS USED TO CLAIM ALL THREE, checking only the head. Two writes to
    // one task landing out of order leave it in the state of whichever lost.
    expect(claimed?.commands).toHaveLength(1);
    expect(claimed?.entries[0].seq).toBe(held[0].seq);
  });

  it('stops before a move naming a block the same batch is still creating', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'block.create',
      args: { title: 'Deep work', block_date: '2026-09-22', start_time: '09:00', duration_minutes: 60 },
    });

    await append(db, {
      tenantId: 1, type: 'block.move',
      args: { block_id: -made.seq, block_date: '2026-09-23', start_time: '11:00' },
    });

    // ⚠️ NOTHING SUBSTITUTES A TEMP ID INTO `block_id` — `TASK_REFS` leaves it
    // out on purpose, and `TempIdMap` binds a task's id and nothing else. Sent
    // together, the move carries the raw local id and earns a 404.
    const creating = await claim(db, { tenantId: 1, random: fixedRandom });

    expect(creating?.commands.map((command) => command.type)).toEqual(['block.create']);

    await settle(db, creating!, outcome({
      results: [{ id: `c${made.seq}`, type: 'block.create', status: 'ok', data: { block_id: 900 } }],
    }));

    const next = await claim(db, { tenantId: 1, random: fixedRandom });

    expect(next?.commands).toEqual([
      { id: expect.any(String), type: 'block.move', args: { block_id: 900, block_date: '2026-09-23', start_time: '11:00' } },
    ]);
  });

  it('stops before an edit naming a note the same batch is still creating', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'note.create',
      args: { space_id: first.spaces[0].id, title: 'Running order' },
    });

    await append(db, {
      tenantId: 1, type: 'note.update', args: { note_id: -made.seq, body: 'Doors at seven.' },
    });

    // Nothing substitutes a temp id into `note_id` — `TASK_REFS` leaves it out
    // on purpose, and `TempIdMap` binds a task's id and nothing else. Sent
    // together, the edit carries the raw local id and earns a 404.
    const creating = await claim(db, { tenantId: 1, random: fixedRandom });

    expect(creating?.commands.map((command) => command.type)).toEqual(['note.create']);

    await settle(db, creating!, outcome({
      results: [{ id: `c${made.seq}`, type: 'note.create', status: 'ok', data: { note_id: 412 } }],
    }));

    const next = await claim(db, { tenantId: 1, random: fixedRandom });

    expect(next?.commands).toEqual([
      { id: expect.any(String), type: 'note.update', args: { note_id: 412, body: 'Doors at seven.' } },
    ]);
  });

  it('does not stop for a negative id whose create has already left the queue', async () => {
    const db = await seeded();

    // ⚠️ THE WEDGE THE CUT MUST NOT BECOME. Nothing will ever rewrite this id
    // — the create it belonged to is gone — so cutting on any negative id
    // would return `null` for ever and hold every later write in the
    // workspace behind one that can only ever be refused. It goes out, is
    // refused once, and lands in the tray.
    await append(db, { tenantId: 1, type: 'note.update', args: { note_id: -99, body: 'orphan' } });
    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: first.tasks[0].id } });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    expect(claimed?.commands.map((command) => command.type)).toEqual(['note.update', 'task.complete']);
  });

  it('stops before an edit naming a comment the same batch is still creating', async () => {
    const db = await seeded();

    const made = await append(db, {
      tenantId: 1, type: 'comment.create', args: { task_id: first.tasks[0].id, body: 'First draft.' },
    });

    await append(db, {
      tenantId: 1, type: 'comment.update', args: { comment_id: -made.seq, body: 'Second draft.' },
    });

    // Nothing substitutes a temp id into `comment_id` — `TASK_REFS` leaves it
    // out on purpose, and `TempIdMap` binds a task's id and nothing else. Sent
    // together, the edit carries the raw local id and earns a 404.
    const creating = await claim(db, { tenantId: 1, random: fixedRandom });

    expect(creating?.commands.map((command) => command.type)).toEqual(['comment.create']);

    await settle(db, creating!, outcome({
      results: [{ id: `c${made.seq}`, type: 'comment.create', status: 'ok', data: { comment_id: 1100 } }],
    }));

    const next = await claim(db, { tenantId: 1, random: fixedRandom });

    expect(next?.commands).toEqual([
      { id: expect.any(String), type: 'comment.update', args: { comment_id: 1100, body: 'Second draft.' } },
    ]);
  });
});

describe('a held create (⌃⌥N: nothing sent before a keystroke)', () => {
  const holdNote = (db: Db) => append(db, {
    tenantId: 1, type: 'note.create', args: { space_id: first.spaces[0].id, title: 'Untitled note' }, hold: true,
  });
  const types = (claimed: Claim | null) => claimed?.commands.map((command) => command.type) ?? null;

  it('is never claimed, never waiting, never counted — and writes behind it still drain, in order', async () => {
    const db = await seeded();
    const made = await holdNote(db);

    // Drawn on the board like any note.
    expect(await db.get('select title from notes where tenant_id = 1 and id = ?', [-made.seq])).toEqual({ title: 'Untitled note' });
    expect(await claim(db, { tenantId: 1, random: fixedRandom })).toBeNull();
    expect(await waiting(db)).toEqual([]);
    expect(await nextAttemptAt(db)).toBeNull();
    expect(await depth(db)).toBe(0);

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: first.tasks[0].id } });
    await append(db, { tenantId: 1, type: 'task.reopen', args: { task_id: first.tasks[0].id } });

    expect(await waiting(db)).toEqual([1]);
    expect(await nextAttemptAt(db)).toBe(0);
    expect(await depth(db, 1)).toBe(2);
    expect(types(await claim(db, { tenantId: 1, random: fixedRandom }))).toEqual(['task.complete', 'task.reopen']);
  });

  it('takes no place in the limit: a held head never crowds out a due write', async () => {
    const db = await seeded();
    await holdNote(db);
    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: first.tasks[0].id } });

    expect(types(await claim(db, { tenantId: 1, limit: 1, random: fixedRandom }))).toEqual(['task.complete']);
  });

  it('holds a row naming it too, and still sends what comes after', async () => {
    const db = await seeded();
    const made = await holdNote(db);

    // Written straight into the table: `append` would release the create.
    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: first.tasks[0].id } });
    await db.run("insert into queue (tenant_id, type, args, at) values (1, 'note.pin', ?, 0)", [JSON.stringify({ note_id: -made.seq, pinned: true })]);
    await append(db, { tenantId: 1, type: 'task.reopen', args: { task_id: first.tasks[0].id } });

    expect(types(await claim(db, { tenantId: 1, random: fixedRandom }))).toEqual(['task.complete', 'task.reopen']);
  });

  it('is released by the first write naming it, keeps its seq, and goes out before that write', async () => {
    const db = await seeded();
    const made = await holdNote(db);

    await append(db, { tenantId: 1, type: 'task.complete', args: { task_id: first.tasks[0].id } });
    await append(db, { tenantId: 1, type: 'note.update', args: { note_id: -made.seq, body: 'Call the caterer.' } });

    expect(await waiting(db)).toEqual([1]);
    expect(await depth(db, 1)).toBe(3);
    // The create at its own seq, first; the edit waits for its real id, as any note's does.
    const creating = await claim(db, { tenantId: 1, random: fixedRandom });

    expect(creating?.entries.map((entry) => entry.seq)[0]).toBe(made.seq);
    expect(types(creating)).toEqual(['note.create', 'task.complete']);

    await settle(db, creating!, outcome({
      results: [
        { id: `c${made.seq}`, type: 'note.create', status: 'ok', data: { note_id: 412 } },
        { id: creating!.commands[1].id, type: 'task.complete', status: 'ok', data: {} },
      ],
    }));

    expect((await claim(db, { tenantId: 1, random: fixedRandom }))?.commands).toEqual([
      { id: expect.any(String), type: 'note.update', args: { note_id: 412, body: 'Call the caterer.' } },
    ]);
  });

  it('is cancelled by a delete: neither ever leaves, and the note is gone from the board', async () => {
    const db = await seeded();
    const made = await holdNote(db);

    await append(db, { tenantId: 1, type: 'note.delete', args: { note_id: -made.seq } });

    expect(await entries(db, 1)).toEqual([]);
    expect(await db.get('select 1 as n from notes where tenant_id = 1 and id = ?', [-made.seq])).toBeNull();
  });

  it('released by hand (an orphan written in), it is an ordinary due row', async () => {
    const db = await seeded();
    const made = await holdNote(db);

    await release(db, made.seq);

    expect(types(await claim(db, { tenantId: 1, random: fixedRandom }))).toEqual(['note.create']);
  });

  it('an ordinary unsent create and its delete are both still sent', async () => {
    const db = await seeded();
    const made = await append(db, { tenantId: 1, type: 'note.create', args: { space_id: first.spaces[0].id, title: 'Kept' } });

    await append(db, { tenantId: 1, type: 'note.delete', args: { note_id: -made.seq } });

    expect((await entries(db, 1)).map((entry) => entry.type)).toEqual(['note.create', 'note.delete']);
  });
});
