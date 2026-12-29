/**
 * Files a comment carried in: `comment_id` off the feed, `attachment_ids` on a
 * queued `comment.create`/`comment.update` drawn by `carry()`'s rules, kept
 * over a pull until the server answers, following adoption — and the drawer's
 * thread drawing each line's own files.
 */

import { describe, expect, it } from 'vitest';

import { adoptCommentWithin, forgetLocalSayWithin } from '../apply';
import { editComment, sayOnTask } from '../../actions/write';
import { drawer } from '../../view/drawer';
import { pull } from '../../wire/pull';
import { recorded } from '../../wire/__tests__/fixtures';
import { readBatch } from '../../wire/results';
import type { LinkRow, SpaceRow, TaskAttachmentRow, TaskRow } from '../../wire/types';
import type { Db } from '../db';
import { freshDb } from '../node';
import { entries } from '../queue';
import { applyPull, rememberMe, type Applicable } from '../store';

const HOME = 1;
const BOARD = 10;
const ME = 7;
const TODAY = '2026-09-23';

const space = (id: number): SpaceRow => ({
  id, name: `B${id}`, color: null, icon: null, icon_emoji: null, icon_url: null,
  visibility: 'private', archived_at: null, updated_at: null,
});
const task = (id: number): TaskRow => ({
  id, space_id: BOARD, parent_task_id: null, title: `T${id}`, description: null, client_token: null,
  type: 'task', assigned_to: null, start_date: null, due_date: null, due_time: null, duration_minutes: null,
  priority: 'medium', completed_at: null, updated_at: null,
});
const link = (taskId: number): LinkRow => ({
  task_id: taskId, space_id: BOARD, section_id: null, rank: 'a', is_home: true, is_listed: true,
});
const file = (id: number, taskId: number, commentId: number | null = null): TaskAttachmentRow => ({
  id, task_id: taskId, comment_id: commentId, filename: `f${id}.pdf`, original_name: `f${id}.pdf`,
  mime_type: 'application/pdf', size_bytes: 1000, created_at: '2026-09-23T09:00:00+00:00', viewer_can_delete: true,
});
const page = (attachments: TaskAttachmentRow[], comments: Applicable['comments'] = []): Applicable => ({
  cursor: 'c', reset: false, spaces: [space(BOARD)], sections: [], tasks: [task(1), task(2)],
  links: [link(1), link(2)], labels: [], tombstones: { space: [], section: [], task: [] },
  attachments, comments,
});

async function world(): Promise<Db> {
  const db = await freshDb();

  await rememberMe(db, { id: ME, name: 'Me', initials: 'ME' });
  // 50, 51 uploaded to task 1; 52 is task 2's; 53 already on comment 800.
  await applyPull(db, HOME, page([file(50, 1), file(51, 1), file(52, 2), file(53, 1, 800)], [
    { id: 800, task_id: 1, user_id: ME, body: 'Earlier', created_at: '2026-09-23T08:00:00+00:00', edited_at: null, reactions: [] },
  ]));

  return db;
}

const carried = async (db: Db): Promise<Record<number, number | null>> => Object.fromEntries(
  (await db.all<{ id: number; comment_id: number | null }>('select id, comment_id from attachments order by id'))
    .map((row) => [row.id, row.comment_id])
);

describe('a comment carrying files', () => {
  it('queues the ids and draws carry()’s rules: this task, not already carried', async () => {
    const db = await world();

    const said = await sayOnTask(db, HOME, 1, 'Receipts', undefined, undefined, [50, 52, 53]);

    expect((await entries(db, HOME))[0].args).toMatchObject({ task_id: 1, body: 'Receipts', attachment_ids: [50, 52, 53] });
    expect(await carried(db)).toEqual({ 50: -said.seq, 51: null, 52: null, 53: 800 });

    const thread = (await drawer(db, HOME, 1, TODAY))!.comments;
    expect(thread.map((line) => [line.id, (line.files ?? []).map((one) => one.id)])).toEqual([[800, [53]], [-said.seq, [50]]]);
  });

  it('sends no attachment_ids when there are none', async () => {
    const db = await world();

    await sayOnTask(db, HOME, 1, 'Plain');

    expect((await entries(db, HOME))[0].args).not.toHaveProperty('attachment_ids');
  });

  it('keeps the tie over a pull that has not heard yet, then follows adoption', async () => {
    const db = await world();
    const said = await sayOnTask(db, HOME, 1, 'Receipts', undefined, undefined, [50]);

    await applyPull(db, HOME, page([file(50, 1), file(51, 1), file(52, 2), file(53, 1, 800)]));
    expect((await carried(db))[50]).toBe(-said.seq);

    await db.tx(() => adoptCommentWithin(db, HOME, -said.seq, 901));
    expect((await carried(db))[50]).toBe(901);
  });

  it('lets the files go back to the task when the line is forgotten', async () => {
    const db = await world();
    const said = await sayOnTask(db, HOME, 1, 'Receipts', undefined, undefined, [50]);

    await db.tx(() => forgetLocalSayWithin(db, HOME, -said.seq));
    expect((await carried(db))[50]).toBeNull();
  });

  it('ties a file added on an edit', async () => {
    const db = await world();

    await editComment(db, HOME, 800, 'Earlier, with more', undefined, [51]);

    expect((await entries(db, HOME))[0].args).toMatchObject({ comment_id: 800, attachment_ids: [51] });
    expect((await carried(db))[51]).toBe(800);
  });

  it('reads the recorded feed and command answer', async () => {
    const db = await freshDb();
    const walked = await pull(async () => recorded.syncWithCommentFiles, { tenantId: 1 });
    const outcome = readBatch(recorded.commandsCommentWithFiles);
    const commentId = Number(outcome.results[0].status === 'ok' ? (outcome.results[0].data as { comment_id: number }).comment_id : NaN);

    await applyPull(db, 1, walked);

    const withFiles = (await drawer(db, 1, walked.attachments[0].task_id!, TODAY))!.comments.find((line) => line.id === commentId);
    expect(withFiles?.files?.map((one) => one.name)).toEqual(['receipt.pdf']);
  });
});
