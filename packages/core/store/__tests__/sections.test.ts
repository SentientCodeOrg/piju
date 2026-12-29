/**
 * A board's sections, queued (3c): each verb drawn the way
 * `TaskSpaceService` writes it, and a section made here followed through its
 * create's settlement — adopted, or struck.
 */
import { describe, expect, it } from 'vitest';
import type { BatchOutcome } from '../../wire/results';
import type { SyncPage } from '../../wire/types';
import { fixedRandom, recorded } from '../../wire/__tests__/fixtures';
import { append, buried, claim, entries, settle } from '../queue';
import { applyPull } from '../store';
import { freshDb } from '../node';

const first = recorded.syncFirst.body as SyncPage;
const SPACE = first.spaces[0].id;

/** Three sections, a card in each of the first two, and a My tasks placement in the first. */
async function board() {
  const db = await freshDb();

  await applyPull(db, 1, {
    ...first,
    sections: [
      { id: 1, space_id: SPACE, name: 'To do', rank: 'i', is_done_section: false, updated_at: null, wip_limit: 4, color: '#3b82f6', description: 'Next' },
      { id: 2, space_id: SPACE, name: 'Doing', rank: 'j', is_done_section: false, updated_at: null },
      { id: 3, space_id: SPACE, name: 'Done', rank: 'k', is_done_section: true, updated_at: null },
    ],
    links: first.links.map((link, at) => ({ ...link, section_id: at === 0 ? 1 : 2 })),
  });

  return db;
}

const names = async (db: Awaited<ReturnType<typeof freshDb>>) =>
  (await db.all<{ name: string }>('select name from sections where space_id = ? order by rank, id', [SPACE])).map((row) => row.name);

const outcome = (over: Partial<BatchOutcome>): BatchOutcome => ({
  verdict: 'applied', results: [], minted: new Map(), replayed: false, ...over,
});

describe('a section verb drawn here', () => {
  it('carries the feed’s limit, colour and description', async () => {
    const db = await board();

    expect(await db.get('select wip_limit, color, description from sections where id = 1'))
      .toEqual({ wip_limit: 4, color: '#3b82f6', description: 'Next' });
  });

  it('reorders the named sections and leaves the rest where they were — `reorderSections()`', async () => {
    const db = await board();

    await append(db, { tenantId: 1, type: 'section.reorder', args: { space_id: SPACE, section_ids: [3, 999, 1] } });

    // 3 and 1 trade places in a fresh sequence; 2, unnamed, keeps its rank.
    expect(await db.all('select id from sections order by rank, id')).toEqual([{ id: 3 }, { id: 2 }, { id: 1 }]);
  });

  it('deletes a section and moves its cards to No section, as `deleteSection()` does', async () => {
    const db = await board();
    const [inIt, elsewhere] = first.links.map((link) => link.task_id);

    await db.run("insert into mine_links (tenant_id, task_id, section_id, rank) values (1, ?, 1, 'a')", [inIt]);
    await append(db, { tenantId: 1, type: 'section.delete', args: { section_id: 1 } });

    expect(await names(db)).toEqual(['Doing', 'Done']);
    expect(await db.all('select task_id, section_id from links order by task_id'))
      .toEqual([{ task_id: inIt, section_id: null }, { task_id: elsewhere, section_id: 2 }]);
    expect(await db.get('select count(*) as n from tasks where id = ?', [inIt])).toEqual({ n: 1 });
    // A My tasks placement is not a board membership: the server leaves it.
    expect(await db.get('select section_id from mine_links where task_id = ?', [inIt])).toEqual({ section_id: 1 });
  });

  it('renames, clamps a limit, keeps the palette and trims a description', async () => {
    const db = await board();

    await append(db, { tenantId: 1, type: 'section.rename', args: { section_id: 2, name: 'In flight' } });
    await append(db, { tenantId: 1, type: 'section.limit', args: { section_id: 2, limit: 80 } });
    await append(db, { tenantId: 1, type: 'section.colour', args: { section_id: 2, color: '#123456' } });
    await append(db, { tenantId: 1, type: 'section.description', args: { section_id: 2, description: '  Now  ' } });
    await append(db, { tenantId: 1, type: 'section.limit', args: { section_id: 1, limit: 0 } });

    expect(await db.get('select name, wip_limit, color, description from sections where id = 2'))
      .toEqual({ name: 'In flight', wip_limit: 50, color: null, description: 'Now' });
    expect(await db.get('select wip_limit from sections where id = 1')).toEqual({ wip_limit: null });
  });
});

describe('a section made here', () => {
  it('appends after the last section and is named by -seq', async () => {
    const db = await board();

    const made = await append(db, { tenantId: 1, type: 'section.create', args: { space_id: SPACE, name: 'Later' } });

    expect(await names(db)).toEqual(['To do', 'Doing', 'Done', 'Later']);
    expect(await db.get('select id from sections where name = ?', ['Later'])).toEqual({ id: -made.seq });
    expect(typeof (await entries(db, 1))[0].args.client_token).toBe('string');
  });

  it('holds what names it until the create settles, then re-aims all of it at the real id', async () => {
    const db = await board();
    const card = first.links[1].task_id;

    const made = await append(db, { tenantId: 1, type: 'section.create', args: { space_id: SPACE, name: 'Later' } });
    await append(db, { tenantId: 1, type: 'section.rename', args: { section_id: -made.seq, name: 'Someday' } });
    await append(db, { tenantId: 1, type: 'task.move', args: { task_id: card, section_id: -made.seq, at: 'end' } });
    await append(db, { tenantId: 1, type: 'section.reorder', args: { space_id: SPACE, section_ids: [-made.seq, 1, 2, 3] } });

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    // Cut before the rename: sent together, it would name a section the server has not made.
    expect(claimed!.commands.map((command) => command.type)).toEqual(['section.create']);

    await settle(db, claimed!, outcome({
      results: [{ id: `c${made.seq}`, type: 'section.create', status: 'ok', data: { section_id: 77 } }],
    }));

    expect(await db.get('select id, name from sections where id = 77')).toEqual({ id: 77, name: 'Someday' });
    expect(await db.get('select section_id from links where task_id = ?', [card])).toEqual({ section_id: 77 });
    expect((await entries(db, 1)).map((entry) => entry.args.section_id ?? entry.args.section_ids))
      .toEqual([77, 77, [77, 1, 2, 3]]);
  });

  it('refused, takes its verbs with it and sends its cards to No section', async () => {
    const db = await board();
    const card = first.links[1].task_id;

    const made = await append(db, { tenantId: 1, type: 'section.create', args: { space_id: SPACE, name: 'Later' } });
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await append(db, { tenantId: 1, type: 'section.rename', args: { section_id: -made.seq, name: 'Someday' } });
    await append(db, { tenantId: 1, type: 'task.move', args: { task_id: card, section_id: -made.seq, at: 'end' } });

    await settle(db, claimed!, outcome({
      verdict: 'refused',
      results: [{ id: `c${made.seq}`, type: 'section.create', status: 'error', error: { code: 'forbidden', message: 'no', http_status: 403 } }],
    }));

    expect(await names(db)).toEqual(['To do', 'Doing', 'Done']);
    expect(await db.get('select section_id from links where task_id = ?', [card])).toEqual({ section_id: null });
    expect((await entries(db, 1)).map((entry) => [entry.type, entry.args.section_id])).toEqual([['task.move', null]]);
    expect((await buried(db, 1)).map((row) => `${row.type}:${row.reason}`))
      .toEqual(['section.create:refused', 'section.rename:orphaned']);
  });

  it('after a lost reply (requery), buries the card move into it rather than sending it to No section', async () => {
    const db = await board();
    const card = first.links[1].task_id;

    const made = await append(db, { tenantId: 1, type: 'section.create', args: { space_id: SPACE, name: 'Later' } });
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await append(db, { tenantId: 1, type: 'section.rename', args: { section_id: -made.seq, name: 'Someday' } });
    await append(db, { tenantId: 1, type: 'task.move', args: { task_id: card, section_id: -made.seq, at: 'end' } });
    await append(db, { tenantId: 1, type: 'task.create', args: { space_id: SPACE, title: 'Typed here', section_id: -made.seq } });
    await settle(db, claimed!, outcome({ verdict: 'requery' }));

    // The server most likely made the section: a move struck to "No section"
    // would really move the card there. Nothing about the section is sent —
    // but a task typed into it is still made, unsectioned, not lost.
    expect(await names(db)).toEqual(['To do', 'Doing', 'Done']);
    expect((await entries(db, 1)).map((entry) => [entry.type, entry.args.section_id])).toEqual([['task.create', null]]);
    expect((await buried(db, 1)).map((row) => `${row.type}:${row.reason}`))
      .toEqual(['section.rename:orphaned', 'task.move:orphaned']);
  });
});

describe('a section made here, named from another workspace', () => {
  /** Workspace 1 holds the board; workspace 2 a task placed into its new section (a My tasks placement is queued under the task's). */
  async function twoWorkspaces() {
    const db = await board();
    await applyPull(db, 2, first);
    const made = await append(db, { tenantId: 1, type: 'section.create', args: { space_id: SPACE, name: 'Later' } });
    await append(db, { tenantId: 2, type: 'task.place', args: { task_id: first.tasks[0].id, section_id: -made.seq, at: 'end' } });
    return { db, made };
  }

  it('holds the other workspace\'s placement until the create settles, then re-aims it', async () => {
    const { db, made } = await twoWorkspaces();

    expect(await claim(db, { tenantId: 2, random: fixedRandom })).toBeNull();

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });
    await settle(db, claimed!, outcome({
      results: [{ id: `c${made.seq}`, type: 'section.create', status: 'ok', data: { section_id: 77 } }],
    }));

    const next = await claim(db, { tenantId: 2, random: fixedRandom });
    expect(next!.commands.map((command) => [command.type, command.args?.section_id])).toEqual([['task.place', 77]]);
  });

  it('strikes the other workspace\'s placement to No section when the create is refused', async () => {
    const { db, made } = await twoWorkspaces();

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });
    await settle(db, claimed!, outcome({
      verdict: 'refused',
      results: [{ id: `c${made.seq}`, type: 'section.create', status: 'error', error: { code: 'forbidden', message: 'no', http_status: 403 } }],
    }));

    expect((await entries(db, 2)).map((entry) => [entry.type, entry.args.section_id])).toEqual([['task.place', null]]);
  });
});
