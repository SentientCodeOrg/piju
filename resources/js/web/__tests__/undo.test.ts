/**
 * `offerCompleteChildren` — the "still open" toast's own offer, added beside
 * `offerUndoComplete`/`offerUndoNewSubtask` for
 * dev-docs/2026-09-26-subtask-tick-and-open-children-toast.md, "The toast →
 * Web". `./seams`, `./t` and `./write` are mocked so this file drives the
 * REAL `offer()` this function is built on (the same one those two use) and
 * asserts what it actually sends and shows — the exact `/items/bulk` body, the
 * chunking at `TaskBulkService::MAX`, and the tally sentence — rather than
 * re-asserting a spy was called.
 */

import { beforeEach, expect, it, vi } from 'vitest';

const seams = vi.hoisted(() => ({
  flash: vi.fn(),
  flashSay: vi.fn((_message: string, _status?: string, _action?: { label: string; onPress: () => void }) => 1),
  dismissFlash: vi.fn(),
}));

vi.mock('../seams', () => seams);

const { t, tChoice } = vi.hoisted(() => ({
  t: vi.fn((key: string, _params?: Record<string, unknown>) => key),
  tChoice: vi.fn((key: string, count: number) => `${key}:${count}`),
}));

vi.mock('../t', () => ({ t, tChoice }));

const { post } = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock('../write', () => ({ post }));

import { offerCompleteChildren } from '../undo';

/** The `{ label, onPress }` `flashSay` was last handed. */
function lastAction(): { label: string; onPress: () => void } {
  return seams.flashSay.mock.calls.at(-1)?.[2] as { label: string; onPress: () => void };
}

beforeEach(() => {
  seams.flash.mockClear();
  seams.flashSay.mockClear();
  seams.dismissFlash.mockClear();
  t.mockClear();
  tChoice.mockClear();
  post.mockReset();
  post.mockResolvedValue({ kind: 'ok', body: { done: 1, skipped: 0, refused: 0 } });
});

it('offers the note/press built from the ids, dismisses on press, and POSTs the exact bulk body', async () => {
  const reload = vi.fn();

  offerCompleteChildren([3, 4], reload);

  expect(seams.flashSay).toHaveBeenCalledTimes(1);
  expect(tChoice).toHaveBeenCalledWith('open_subtasks_note', 2);
  expect(t).toHaveBeenCalledWith('complete_open_subtasks');

  const [note, status, action] = seams.flashSay.mock.calls[0];

  expect(note).toBe('open_subtasks_note:2');
  expect(status).toBe('primary');
  expect(action?.label).toBe('complete_open_subtasks');

  action?.onPress();
  expect(seams.dismissFlash).toHaveBeenCalledWith(1);

  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));

  expect(post).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledWith('/items/bulk', { task_ids: [3, 4], action: 'complete' });
});

it('never dispatches tasks:task-completed for a child — offers, POSTs, reloads, nothing else', async () => {
  const receive = vi.fn();

  document.addEventListener('tasks:task-completed', receive);

  offerCompleteChildren([9], vi.fn());
  lastAction().onPress();

  await vi.waitFor(() => expect(post).toHaveBeenCalled());

  document.removeEventListener('tasks:task-completed', receive);
  expect(receive).not.toHaveBeenCalled();
});

it('chunks at 200 — TaskBulkService::MAX — rather than one request for everything', async () => {
  const ids = Array.from({ length: 250 }, (_, i) => i + 1);
  const reload = vi.fn();

  offerCompleteChildren(ids, reload);
  lastAction().onPress();

  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));

  expect(post).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenNthCalledWith(1, '/items/bulk', { task_ids: ids.slice(0, 200), action: 'complete' });
  expect(post).toHaveBeenNthCalledWith(2, '/items/bulk', { task_ids: ids.slice(200), action: 'complete' });
});

it('reports a clean tally as the bulk bar’s own "done" sentence', async () => {
  post.mockResolvedValue({ kind: 'ok', body: { done: 3, skipped: 0, refused: 0 } });

  offerCompleteChildren([1, 2, 3], vi.fn());
  lastAction().onPress();

  await vi.waitFor(() => expect(seams.flash).toHaveBeenCalled());

  expect(t).toHaveBeenCalledWith('bulk_done', { count: 3 });
  expect(seams.flash).toHaveBeenCalledWith('bulk_done', 'success');
});

it('reports a partial tally with the server’s own refusal reason, and still reloads', async () => {
  post.mockResolvedValue({ kind: 'ok', body: { done: 1, skipped: 0, refused: 1, reason: 'Not yours to close' } });
  const reload = vi.fn();

  offerCompleteChildren([1, 2], reload);
  lastAction().onPress();

  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));

  expect(t).toHaveBeenCalledWith('bulk_partial', { done: 1, missed: 1 });
  expect(seams.flash).toHaveBeenCalledWith('bulk_partial Not yours to close', 'warning');
});

it('reports an all-refused tally as danger, and still reloads', async () => {
  post.mockResolvedValue({ kind: 'ok', body: { done: 0, skipped: 0, refused: 2, reason: 'Not yours to close' } });
  const reload = vi.fn();

  offerCompleteChildren([1, 2], reload);
  lastAction().onPress();

  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));

  expect(seams.flash).toHaveBeenCalledWith('Not yours to close', 'danger');
});

it('aggregates across chunks — a refused id in one chunk does not erase a done in another', async () => {
  const ids = Array.from({ length: 250 }, (_, i) => i + 1);

  post
    .mockResolvedValueOnce({ kind: 'ok', body: { done: 200, skipped: 0, refused: 0 } })
    .mockResolvedValueOnce({ kind: 'ok', body: { done: 40, skipped: 0, refused: 10, reason: 'Not yours to close' } });

  const reload = vi.fn();

  offerCompleteChildren(ids, reload);
  lastAction().onPress();

  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));

  expect(t).toHaveBeenCalledWith('bulk_partial', { done: 240, missed: 10 });
});
