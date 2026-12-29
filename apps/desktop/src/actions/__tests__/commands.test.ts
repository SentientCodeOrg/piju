import { afterEach, describe, expect, it, vi } from 'vitest';
import { world, TODAY } from '@piju/core/view/__tests__/world';
import type { Db } from '@piju/core/store/db';
import { claim, entries, settle, buried } from '@piju/core/store/queue';
import { attachedTo } from '@piju/core/view/notes';
import { storedHomeCards } from '@piju/core/store/store';
import { Refused, createTaskActions, createTaskOffline, taskActionNames } from '../commands';
import { publishRegion } from '../../region';
import '../../../../../resources/js/lang/en.js';

const opened: Db[] = [];
async function setup(locked = () => false) {
  const db = await world(); opened.push(db);
  return { db, actions: createTaskActions({ db, locked, today: TODAY }) };
}
afterEach(async () => { await Promise.all(opened.splice(0).map(db => db.close())); });

describe('durable desktop command admission', () => {
  it('keeps a create visible with a temporary id and settles dependent edits', async () => {
    const { db, actions } = await setup();
    const row = await createTaskOffline(actions, 1, { title: 'Offline task', spaceId: 10 });
    expect(row.id).toBeLessThan(0);
    expect(await db.get('select title from tasks where tenant_id = 1 and id = ?', [row.id])).toEqual({ title: 'Offline task' });
    expect(await entries(db, 1)).toHaveLength(1);
    await actions.execute({ type: 'task.update', tenantId: 1, taskId: row.id, edits: { title: 'Updated offline' } });
    const batch = (await claim(db, { tenantId: 1 }))!;
    expect(batch.commands[1].args!.task_id).toBe(batch.commands[0].temp_id);
    await settle(db, batch, { verdict: 'applied', replayed: false, results: batch.commands.map(command => ({ id: command.id, type: command.type, status: 'ok' as const, data: {} })), minted: new Map([[batch.commands[0].temp_id!, 999]]) });
    expect(await actions.resolveTask(1, row.id, row.clientToken)).toBe(999);
    expect(await db.get('select title from tasks where tenant_id = 1 and id = 999')).toEqual({ title: 'Updated offline' });
  });

  it('maps supported gestures into existing commands and tenant-scoped overlays', async () => {
    const { db, actions } = await setup();
    await actions.execute({ type: 'task.update', tenantId: 1, taskId: 12, edits: { title: 'Edited' } });
    await actions.execute({ type: 'task.complete', tenantId: 1, taskId: 12 });
    await actions.execute({ type: 'task.reopen', tenantId: 1, taskId: 12 });
    await actions.execute({ type: 'task.schedule', tenantId: 1, taskId: 12, schedule: { due_date: '2026-10-01' } });
    await actions.execute({ type: 'task.assign', tenantId: 1, taskId: 12, assigneeId: 502 });
    await actions.execute({ type: 'task.labels', tenantId: 1, taskId: 12, labelIds: [900, 902] });
    await actions.execute({ type: 'task.move', tenantId: 1, taskId: 12, move: { spaceId: 10, sectionId: 101, at: 'end' } });
    await actions.execute({ type: 'comment.create', tenantId: 1, taskId: 12, body: 'Doors at seven.' });
    await actions.execute({ type: 'space.pin', tenantId: 1, spaceId: 10, pinned: false });
    const queue = await entries(db, 1);
    expect(queue.map(command => command.type)).toEqual(['task.update', 'task.complete', 'task.reopen', 'task.schedule', 'task.assign', 'task.labels', 'task.move', 'comment.create', 'space.pin']);
    expect(queue.find(command => command.type === 'comment.create')?.args).toMatchObject({ task_id: 12, body: 'Doors at seven.' });
    expect(await db.get('select body from comments where tenant_id = 1 and task_id = 12 order by id desc')).toMatchObject({ body: 'Doors at seven.' });
    expect(await db.get('select title, due_date, assigned_to, completed_at from tasks where tenant_id = 1 and id = 12')).toEqual({ title: 'Edited', due_date: '2026-10-01', assigned_to: 502, completed_at: null });
    expect(await db.get('select title from tasks where tenant_id = 2 and id = 12')).toEqual({ title: 'Sign off the seating plan' });
    expect(await db.all('select label_id from label_links where tenant_id = 1 and task_id = 12 order by label_id')).toEqual([{ label_id: 900 }, { label_id: 902 }]);
    expect(await db.get('select section_id from links where tenant_id = 1 and task_id = 12')).toEqual({ section_id: 101 });
    expect(await db.get('select * from pins where tenant_id = 1 and space_id = 10')).toBeNull();
    await actions.execute({ type: 'task.delete', tenantId: 1, taskId: 12 });
    expect(await db.get('select * from tasks where tenant_id = 1 and id = 12')).toBeNull();
    expect((await entries(db, 1)).at(-1)?.type).toBe('task.delete');
  });

  it('blocks parked sessions, stale task refs, and foreign board choices before admission', async () => {
    let locked = false;
    const { db, actions } = await setup(() => locked);
    locked = true;
    await expect(actions.execute({ type: 'task.complete', tenantId: 1, taskId: 12 })).rejects.toThrow();
    locked = false;
    await expect(actions.execute({ type: 'task.complete', tenantId: 1, taskId: -999 })).rejects.toThrow();
    await expect(createTaskOffline(actions, 1, { title: 'Wrong board', spaceId: 20 })).rejects.toThrow();
    await expect(actions.execute({ type: 'comment.create', tenantId: 1, taskId: 12, body: '   ' })).rejects.toThrow('Enter a comment.');
    expect(await entries(db, 1)).toHaveLength(0);
  });

  it('queues a personal comment with the flag, and an ordinary one without it', async () => {
    const { db, actions } = await setup();
    await actions.execute({ type: 'comment.create', tenantId: 1, taskId: 12, body: 'For me.', personal: true });
    await actions.execute({ type: 'comment.create', tenantId: 1, taskId: 12, body: 'For all.' });
    const [mine, all] = await entries(db, 1);
    expect(mine.args).toMatchObject({ body: 'For me.', personal: true });
    expect(all.args).not.toHaveProperty('personal');
  });

  // Item 2 of the c4396021 review: a row cell has no client-side gate on an
  // empty or over-long title the way `TaskDetail.tsx`'s Save button does —
  // admission itself refuses one, trimmed, before it ever queues.
  it('refuses an empty, whitespace-only or over-long title on task.update before admission', async () => {
    const { db, actions } = await setup();
    await expect(actions.execute({ type: 'task.update', tenantId: 1, taskId: 12, edits: { title: '' } })).rejects.toThrow('Enter a task title.');
    await expect(actions.execute({ type: 'task.update', tenantId: 1, taskId: 12, edits: { title: '   ' } })).rejects.toThrow('Enter a task title.');
    await expect(actions.execute({ type: 'task.update', tenantId: 1, taskId: 12, edits: { title: 'x'.repeat(256) } })).rejects.toThrow('That title is too long.');
    expect(await entries(db, 1)).toHaveLength(0);
    expect(await db.get('select title from tasks where tenant_id = 1 and id = 12')).toEqual({ title: 'Gala twelve' });

    // Trimmed on the way in, same as `task.create`'s own sentence reader.
    await actions.execute({ type: 'task.update', tenantId: 1, taskId: 12, edits: { title: '  Trimmed  ' } });
    expect(await db.get('select title from tasks where tenant_id = 1 and id = 12')).toEqual({ title: 'Trimmed' });
  });

  it('rolls back admission when drawing the overlay fails', async () => {
    const { db, actions } = await setup();
    await db.run("create trigger reject_draw before update on tasks begin select raise(abort, 'disk failure'); end");
    await expect(actions.execute({ type: 'task.complete', tenantId: 1, taskId: 12 })).rejects.toThrow();
    expect(await entries(db, 1)).toHaveLength(0);
    expect(await db.get('select completed_at from tasks where tenant_id = 1 and id = 12')).toEqual({ completed_at: null });
  });

  it('removes refused creates and retains their dependent gestures in review', async () => {
    const { db, actions } = await setup();
    const row = await createTaskOffline(actions, 1, { title: 'Offline task', spaceId: 10 });
    await actions.execute({ type: 'task.complete', tenantId: 1, taskId: row.id });
    const batch = (await claim(db, { tenantId: 1 }))!;
    await settle(db, batch, { verdict: 'refused', replayed: false, minted: new Map(), results: [
      { id: batch.commands[0].id, type: 'task.create', status: 'error', error: { code: 'invalid', message: 'Refused', http_status: 422 } },
      { id: batch.commands[1].id, type: 'task.complete', status: 'skipped' },
    ] });
    expect(await db.get('select * from tasks where tenant_id = 1 and id = ?', [row.id])).toBeNull();
    expect(await entries(db, 1)).toHaveLength(0);
    expect((await buried(db)).map(command => command.reason)).toEqual(['refused', 'orphaned']);
    expect(taskActionNames()).not.toContain('attach-file');
    // The removal is queued like any other admission; the upload never is —
    // it is multipart and stays outside the batch (`wire/attachments.ts`).
    expect(taskActionNames()).toContain('attachment.delete');
  });

  /**
   * ⚠️ THE NOTE PREFLIGHT, WHICH NOTHING ELSE EXERCISES. `admit()` refuses a
   * `note.update` / `note.delete` naming a row this device no longer holds,
   * for the reason the task and block guards above it exist: without it the
   * command is queued and the overlay's `update` quietly touches nothing, so
   * the reader is told the edit was saved and the server later answers 404.
   * The positive half is here too, or a guard that refused EVERY note would
   * pass this on its own.
   */
  it('refuses a note command naming a row this device no longer holds', async () => {
    const { db, actions } = await setup();
    await expect(actions.execute({ type: 'note.update', tenantId: 1, noteId: -999, edits: { title: 'Gone' } }))
      .rejects.toThrow('This note is no longer available.');
    await expect(actions.execute({ type: 'note.delete', tenantId: 1, noteId: -999 }))
      .rejects.toThrow('This note is no longer available.');
    // Right id, wrong workspace — the pair is checked, not the id alone.
    await expect(actions.execute({ type: 'note.update', tenantId: 2, noteId: 700, edits: { title: 'Gone' } }))
      .rejects.toThrow('This note is no longer available.');
    expect(await entries(db, 1)).toHaveLength(0);

    await actions.execute({ type: 'note.update', tenantId: 1, noteId: 700, edits: { body: 'Doors at half six.' } });
    expect((await entries(db, 1)).map(command => command.type)).toEqual(['note.update']);
  });

  /**
   * ⚠️ THE COMMENT PREFLIGHT, `note.update`/`note.delete`'S OWN TEST ABOVE
   * FOR A THIRD ROW SHAPE. `comment.update`/`comment.delete` carry no
   * `taskId` — a `commentId` guard is the only thing standing between a
   * queued edit and an overlay write that quietly touches nothing.
   */
  it('refuses a comment command naming a row this device no longer holds', async () => {
    const { db, actions } = await setup();
    await db.run(
      'insert into comments (tenant_id, id, task_id, user_id, body, created_at, edited_at) values (?,?,?,?,?,?,?)',
      [1, 750, 12, 501, 'Seeded comment', '2026-09-01T00:00:00.000Z', null],
    );
    await expect(actions.execute({ type: 'comment.update', tenantId: 1, commentId: -999, body: 'Gone' }))
      .rejects.toThrow('This comment is no longer available.');
    await expect(actions.execute({ type: 'comment.delete', tenantId: 1, commentId: -999 }))
      .rejects.toThrow('This comment is no longer available.');
    // Right id, wrong workspace — the pair is checked, not the id alone.
    await expect(actions.execute({ type: 'comment.update', tenantId: 2, commentId: 750, body: 'Gone' }))
      .rejects.toThrow('This comment is no longer available.');
    expect(await entries(db, 1)).toHaveLength(0);

    await actions.execute({ type: 'comment.update', tenantId: 1, commentId: 750, body: 'Doors at half seven.' });
    expect((await entries(db, 1)).map(command => command.type)).toEqual(['comment.update']);
    expect(await db.get('select body from comments where tenant_id = 1 and id = 750'))
      .toEqual({ body: 'Doors at half seven.' });
  });

  /**
   * ⚠️ THE ATTACHMENT PREFLIGHT, THE COMMENT TEST ABOVE'S OWN SHAPE FOR A
   * FOURTH ROW THAT CARRIES NO `taskId`. `removeAttachment` resolves by
   * `attachmentId` alone (`packages/core/actions/write.ts`), so this guard is
   * the only thing standing between a queued removal and a file nobody can
   * name — and unlike a task or a note, `attachments` has no local delete of
   * its own to prove: the row survives, and `attachedTo` hides it by reading
   * the queue (`queuedRemovals`), which is what this test proves instead.
   */
  it('queues an attachment.delete and hides the file from the synced view without touching the row', async () => {
    const { db, actions } = await setup();
    await expect(actions.execute({ type: 'attachment.delete', tenantId: 1, attachmentId: -999 }))
      .rejects.toThrow('This file is no longer available.');
    // Right id, wrong workspace — the pair is checked, not the id alone.
    await expect(actions.execute({ type: 'attachment.delete', tenantId: 2, attachmentId: 900 }))
      .rejects.toThrow('This file is no longer available.');
    expect(await entries(db, 1)).toHaveLength(0);
    expect((await attachedTo(db, 1, 3)).map(file => file.name)).toContain('Floor plan.pdf');

    await actions.execute({ type: 'attachment.delete', tenantId: 1, attachmentId: 900 });

    const queue = await entries(db, 1);
    expect(queue.map(command => command.type)).toEqual(['attachment.delete']);
    expect(queue[0].args).toMatchObject({ attachment_id: 900 });
    expect((await attachedTo(db, 1, 3)).map(file => file.name)).not.toContain('Floor plan.pdf');
    expect(await db.get('select id from attachments where tenant_id = 1 and id = 900')).not.toBeNull();
  });

  it('parses a capture sentence on create and leaves a plain title alone', async () => {
    const { db, actions } = await setup();
    // Quick add's own grammar, through the real admission: Plan's `onCreate` sends an unparsed title.
    const parsedRow = await createTaskOffline(actions, 1, { title: 'Book the hall friday 9am for 90m !2 remind 30 min before', spaceId: 10 });
    const parsed = await db.get<{ title: string; due_date: string | null; due_time: string | null; duration_minutes: number | null; priority: string | null }>(
      'select title, due_date, due_time, duration_minutes, priority from tasks where tenant_id = 1 and id = ?',
      [parsedRow.id],
    );
    expect(parsed).toMatchObject({
      title: 'Book the hall',
      due_time: '09:00',
      duration_minutes: 90,
      priority: 'high',
    });
    expect(parsed?.due_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // The reminder rides the queue on the temporary id, right after the create.
    expect((await entries(db, 1)).at(-1)).toMatchObject({ type: 'task.reminders', args: { reminders: [{ offset: 30 }] } });
    const plain = await createTaskOffline(actions, 1, { title: 'Plain words only', spaceId: 10 });
    expect(await db.get('select title, due_date, due_time from tasks where tenant_id = 1 and id = ?', [plain.id]))
      .toEqual({ title: 'Plain words only', due_date: null, due_time: null });
  });

  it('reads "next week" from the reader\'s own first day', async () => {
    const { db, actions } = await setup();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 9, 14, 10, 0)); // a Wednesday
    try {
      publishRegion({ weekStart: 'sunday', timeFormat: 'auto' });
      const row = await createTaskOffline(actions, 1, { title: 'Review next week', spaceId: 10 });
      expect(await db.get('select due_date from tasks where tenant_id = 1 and id = ?', [row.id])).toEqual({ due_date: '2026-10-18' });
    } finally {
      publishRegion({ weekStart: 'monday', timeFormat: 'auto' });
      vi.useRealTimers();
    }
  });

  it('skips the sentence reader when the title already came out of the quick-add box parsed', async () => {
    const { db, actions } = await setup();
    // Were this re-read, "friday 9am" would be eaten out of the title a
    // second time — the box already resolved it into a due date it chose
    // not to write back onto the title (e.g. a picked, not typed, date).
    const row = await createTaskOffline(actions, 1, {
      title: 'Book the hall friday 9am', spaceId: 10, parsed: true,
    });

    expect(await db.get('select title, due_date, due_time from tasks where tenant_id = 1 and id = ?', [row.id]))
      .toEqual({ title: 'Book the hall friday 9am', due_date: null, due_time: null });
  });

  it('queues the row menu\'s convert, add-to-space and sub-task-aware delete', async () => {
    const { db, actions } = await setup();
    await db.run("update tasks set start_date = '2026-09-01' where tenant_id = 1 and id = 7");

    await actions.execute({ type: 'task.convert', tenantId: 1, taskId: 7, kind: 'milestone' });
    expect((await entries(db, 1)).at(-1)).toMatchObject({ type: 'task.type', args: { task_id: 7, type: 'milestone' } });
    expect(await db.get('select type, start_date from tasks where tenant_id = 1 and id = 7')).toEqual({ type: 'milestone', start_date: null });

    await actions.execute({ type: 'task.link', tenantId: 1, taskId: 3, spaceId: 12, includeSubtasks: false });
    expect((await entries(db, 1)).at(-1)).toMatchObject({ type: 'task.link_space', args: { task_id: 3, space_id: 12, include_subtasks: false } });
    await expect(actions.execute({ type: 'task.link', tenantId: 1, taskId: 3, spaceId: 999 })).rejects.toThrow('This space is unavailable.');

    await actions.execute({ type: 'task.delete', tenantId: 1, taskId: 3, subtasks: 'promote' });
    expect((await entries(db, 1)).at(-1)).toMatchObject({ type: 'task.delete', args: { task_id: 3, subtasks: 'promote' } });
    await actions.execute({ type: 'task.delete', tenantId: 1, taskId: 7 });
    expect((await entries(db, 1)).at(-1)?.args).toEqual({ task_id: 7 });
    expect(taskActionNames()).toEqual(expect.arrayContaining(['task.convert', 'task.link', 'task.delete']));
  });

  it('queues a field answer, drawn as stored, and refuses one the server would', async () => {
    const { db, actions } = await setup();
    await db.run(`insert into field_definitions (tenant_id, id, space_id, name, type, template_key, options, rank) values
      (1, 700, 10, 'Budget', 'number', 'budget', null, 'a'), (1, 701, 10, 'Stage', 'select', null, '["Open"]', 'b')`);
    await actions.execute({ type: 'task.field', tenantId: 1, taskId: 12, fieldId: 700, value: '1,5' });
    expect((await entries(db, 1)).at(-1)).toMatchObject({ type: 'task.field', args: { task_id: 12, field_id: 700, value: '1,5' } });
    expect(await db.get('select value from field_values where tenant_id = 1 and task_id = 12 and field_id = 700')).toEqual({ value: '1.5' });
    await expect(actions.execute({ type: 'task.field', tenantId: 1, taskId: 12, fieldId: 700, value: 'lots' })).rejects.toThrow('"Budget" takes a number.');
    await expect(actions.execute({ type: 'task.field', tenantId: 1, taskId: 12, fieldId: 701, value: 'Shut' })).rejects.toThrow('That is not one of the choices "Stage" offers.');
    expect(await entries(db, 1)).toHaveLength(1);
    expect(taskActionNames()).toContain('task.field');
  });

  it('refuses a field answer as a Refused, in the reader\'s own language', async () => {
    const { db } = await setup();
    const actions = createTaskActions({ db, locked: () => false, today: TODAY, locale: 'it' });
    await db.run(`insert into field_definitions (tenant_id, id, space_id, name, type, template_key, options, rank) values
      (1, 700, 10, 'Budget', 'number', 'budget', null, 'a'), (1, 701, 10, 'Stage', 'select', null, '["Open"]', 'b')`);
    const refusal = actions.execute({ type: 'task.field', tenantId: 1, taskId: 12, fieldId: 700, value: 'lots' });
    await expect(refusal).rejects.toBeInstanceOf(Refused);
    await expect(refusal).rejects.toThrow('"Budget" richiede un valore di tipo numero.');
    await expect(actions.execute({ type: 'task.field', tenantId: 1, taskId: 12, fieldId: 701, value: 'Shut' })).rejects.toThrow('Non è una delle opzioni che "Stage" offre.');
  });

  it('arranges and resets Home through the same durable queue', async () => {
    const { db, actions } = await setup();
    await db.run(
      'insert into home_cards (tenant_id, stacks, stock) values (?,?,?)',
      [1, JSON.stringify([['today_plan', 'badges']]), JSON.stringify([['today_plan', 'badges']])]
    );

    await actions.execute({ type: 'home.arrange', tenantId: 1, stacks: [['-today_plan', 'badges']] });
    expect((await entries(db, 1)).at(-1)).toMatchObject({ type: 'home.arrange', args: { stacks: [['-today_plan', 'badges']] } });
    expect((await storedHomeCards(db))?.stacks).toEqual([['-today_plan', 'badges']]);

    await actions.execute({ type: 'home.reset', tenantId: 1 });
    expect((await entries(db, 1)).at(-1)).toMatchObject({ type: 'home.reset', args: {} });
    // Back to `stock`, which `home.arrange` above never touched.
    expect((await storedHomeCards(db))?.stacks).toEqual([['today_plan', 'badges']]);

    expect(taskActionNames()).toEqual(expect.arrayContaining(['home.arrange', 'home.reset']));
  });
});

describe('time.delete', () => {
  it('queues one row per entry, however often it is pressed', async () => {
    const { db, actions } = await setup();
    await actions.execute({ type: 'time.delete', tenantId: 1, entryId: 5 });
    await actions.execute({ type: 'time.delete', tenantId: 1, entryId: 5 });
    await actions.execute({ type: 'time.delete', tenantId: 1, entryId: 6 });
    expect((await db.all<{ args: string }>("select args from queue where type = 'time.delete' order by seq")).map(row => JSON.parse(row.args))).toEqual([{ entry_id: 5 }, { entry_id: 6 }]);
  });
});

describe('section names', () => {
  it('counts characters as Laravel does: 120 emoji fit, 121 do not', async () => {
    const { db, actions } = await setup();
    await actions.execute({ type: 'section.create', tenantId: 1, spaceId: 10, name: '🎉'.repeat(120) });
    await expect(actions.execute({ type: 'section.create', tenantId: 1, spaceId: 10, name: '🎉'.repeat(121) })).rejects.toThrow('That name is too long.');
    expect((await db.all("select type from queue where type = 'section.create'"))).toHaveLength(1);
  });
});

describe('section.create — isDone (item 3, the web Sections pane\'s own checkbox)', () => {
  it('queues is_done_section true when isDone is passed, and false when it is left out', async () => {
    const { db, actions } = await setup();
    await actions.execute({ type: 'section.create', tenantId: 1, spaceId: 10, name: 'Done', isDone: true });
    await actions.execute({ type: 'section.create', tenantId: 1, spaceId: 10, name: 'Plain' });
    const rows = (await db.all<{ args: string }>("select args from queue where type = 'section.create' order by seq")).map(row => JSON.parse(row.args));
    expect(rows.map(row => ({ space_id: row.space_id, name: row.name, is_done_section: row.is_done_section }))).toEqual([
      { space_id: 10, name: 'Done', is_done_section: true },
      { space_id: 10, name: 'Plain', is_done_section: false },
    ]);
  });
});

/**
 * Today's top priority and the week's intentions are the person's: they queue under the default workspace (Gala here)
 * whichever workspace the command names, and `admit()` still refuses a workspace this device does not hold
 * (dev-docs/2026-10-19-home-week-and-day-focus.md).
 */
describe('day.priority and week.intentions', () => {
  it('queue under the default workspace even when the linked task is in another', async () => {
    const { db, actions } = await setup();
    await actions.execute({ type: 'day.priority', tenantId: 2, day: TODAY, title: 'Sign off the seating plan', task: { tenantId: 2, id: 12 } });
    await actions.execute({ type: 'day.priority', tenantId: 1, day: TODAY, title: 'Just words', task: null });
    await actions.execute({ type: 'week.intentions', tenantId: 2, monday: '2026-08-31', titles: ['One', ' ', 'Two'] });

    expect((await entries(db, 1)).map(row => [row.type, JSON.parse(JSON.stringify(row.args))])).toEqual([
      ['day.priority', { day: TODAY, title: 'Sign off the seating plan', task_id: 12 }],
      ['day.priority', { day: TODAY, title: 'Just words', task_id: null }],
      ['week.intentions', { monday: '2026-08-31', titles: ['One', ' ', 'Two'] }],
    ]);
    expect(await entries(db, 2)).toHaveLength(0);
    // Predicted at once: the sentence and the week read back from the local rows.
    expect(await db.get('select title, task_id from day_priorities where day = ?', [TODAY])).toEqual({ title: 'Just words', task_id: null });
    expect(await db.all('select position, title from week_intentions order by position')).toEqual([{ position: 1, title: 'One' }, { position: 2, title: 'Two' }]);
    expect(taskActionNames()).toEqual(expect.arrayContaining(['day.priority', 'week.intentions']));
  });

  it('refuses a workspace this device does not hold, and writes nothing', async () => {
    const { db, actions } = await setup();
    await expect(actions.execute({ type: 'day.priority', tenantId: 0, day: TODAY, title: 'x', task: null })).rejects.toThrow();
    await expect(actions.execute({ type: 'week.intentions', tenantId: 99, monday: '2026-08-31', titles: ['x'] })).rejects.toThrow();
    expect(await db.all('select * from queue where type in (?, ?)', ['day.priority', 'week.intentions'])).toHaveLength(0);
  });
});
