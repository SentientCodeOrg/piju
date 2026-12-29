/**
 * `post.ts` — the read that has to come first and the two writes that have to
 * come in order. See `../post.ts`'s own docblock for the contract these pin,
 * all four of which are silent when broken and expensive when shipped:
 *
 *  - `GET /items/{id}` answers the task, and a refusal is a refusal rather than
 *    a rejected promise;
 *  - nothing is posted for a half that did not move;
 *  - `/schedule` goes FIRST and `/recurrence` only after its answer, because
 *    `TaskRecurrenceService` anchors the next occurrence on the task's due
 *    date — a rule sent alongside a new date is anchored on the OLD one;
 *  - the body is `schedulePayload(draft, was)`'s, `was` included, so an offset
 *    this control cannot draw is carried rather than 422'd.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { post } = vi.hoisted(() => ({ post: vi.fn() }));

// ⚠️ `post` ALONE IS MOCKED — `read()` STAYS REAL, so the GET below is still
// proved end to end against `write.ts`'s own `send()` (both the `response.ok`
// and the `payload.success` checks, the non-JSON guard, the throwing `fetch`)
// rather than against a stub of it. The tests stub `fetch` itself instead.
vi.mock('../../../write', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../write')>()),
  post,
}));

import { saveSchedule, taskById } from '../post';
import { fakeSeam } from './seam';

const calc = fakeSeam();

interface Draft {
  start_date: string | null;
  due_date: string | null;
  due_time: string | null;
  duration_minutes: number | null;
  reminder_offset_minutes: number | null;
  repeat: { frequency?: string | null; interval?: number; weekdays?: string | null } | null;
}

function draft(over: Partial<Draft> = {}): Draft {
  return {
    start_date: null,
    due_date: null,
    due_time: null,
    duration_minutes: null,
    reminder_offset_minutes: null,
    repeat: null,
    ...over,
  };
}

function answers(body: Record<string, unknown>): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => body }) as unknown as Response)
  );
}

beforeEach(() => {
  post.mockReset();
  vi.unstubAllGlobals();
});

describe('taskById', () => {
  it('asks the item endpoint for JSON and hands back the task', async () => {
    answers({ success: true, task: { id: 7, due_date: '2026-09-10' } });

    const read = await taskById(7);

    expect(fetch).toHaveBeenCalledWith('/items/7?prose=1', {
      method: 'GET',
      headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    });
    expect(read).toEqual({ kind: 'ok', task: { id: 7, due_date: '2026-09-10' } });
  });

  it('refuses with the server\'s own reason when the body says no', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, json: async () => ({ success: false, error: 'Gone' }) }) as unknown as Response)
    );

    expect(await taskById(7)).toEqual({ kind: 'refused', error: 'Gone' });
  });

  it('refuses rather than rejecting when the fetch itself throws', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));

    expect(await taskById(7)).toEqual({ kind: 'refused', error: null });
  });

  it('refuses rather than throwing on a body that is not JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => { throw new Error('<!doctype html>'); } }) as unknown as Response)
    );

    expect(await taskById(7)).toEqual({ kind: 'refused', error: null });
  });
});

describe('saveSchedule', () => {
  it('posts nothing at all when neither half moved', async () => {
    const state = draft({ due_date: '2026-09-10' });

    expect(await saveSchedule(7, state, state, { schedule: false, recurrence: false }, calc)).toEqual({
      kind: 'ok',
      stored: null,
    });
    expect(post).not.toHaveBeenCalled();
  });

  it('posts the schedule alone, with every key and with `was` consulted', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true, due_date: '2026-09-11' } });

    const was = draft({ due_date: '2026-09-10' });
    const next = draft({ due_date: '2026-09-11' });
    const write = await saveSchedule(7, next, was, { schedule: true, recurrence: false }, calc);

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/items/7/schedule', {
      start_date: null,
      due_date: '2026-09-11',
      due_time: null,
      duration_minutes: null,
    });
    expect(write).toEqual({ kind: 'ok', stored: { success: true, due_date: '2026-09-11' } });
  });

  it('never sends the reminder — the reader\'s own set is written elsewhere (R2)', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true } });

    const was = draft({ due_date: '2026-09-10', reminder_offset_minutes: 15 });
    const next = draft({ due_date: '2026-09-11', reminder_offset_minutes: 15 });

    await saveSchedule(7, next, was, { schedule: true, recurrence: false }, calc);

    expect(Object.keys(post.mock.calls[0][1])).not.toContain('reminder_offset_minutes');
  });

  it('posts the recurrence alone, and answers with no read-back', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true } });

    const was = draft({ due_date: '2026-09-10' });
    const next = draft({ due_date: '2026-09-10', repeat: { frequency: 'weekly', interval: 1, weekdays: '1' } });
    const write = await saveSchedule(7, next, was, { schedule: false, recurrence: true }, calc);

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/items/7/recurrence', {
      frequency: 'weekly',
      interval: 1,
      weekdays: '1',
      mode: 'after_completion',
      ends_on: null,
      max_occurrences: null,
    });
    // ⚠️ `stored` IS NULL WHEN ONLY THE RULE MOVED, and then nothing about the
    // day did either — the row must go on showing what it had.
    expect(write).toEqual({ kind: 'ok', stored: null });
  });

  it('sends the recurrence only AFTER the schedule has answered', async () => {
    let releaseSchedule: (() => void) | null = null;
    const order: string[] = [];

    post.mockImplementation(async (url: string) => {
      order.push(url);

      if (url.endsWith('/schedule')) {
        await new Promise<void>((resolve) => {
          releaseSchedule = resolve;
        });
      }

      return { kind: 'ok', body: { success: true, due_date: '2026-09-11' } };
    });

    const was = draft({ due_date: '2026-09-10' });
    const next = draft({ due_date: '2026-09-11', repeat: { frequency: 'daily' } });
    const running = saveSchedule(7, next, was, { schedule: true, recurrence: true }, calc);

    await Promise.resolve();
    await Promise.resolve();

    // The rule has NOT gone yet: it would be anchored on the old due date.
    expect(order).toEqual(['/items/7/schedule']);

    (releaseSchedule as unknown as () => void)();
    await running;

    expect(order).toEqual(['/items/7/schedule', '/items/7/recurrence']);
  });

  it('never sends the rule at all when the schedule was refused', async () => {
    post.mockResolvedValue({ kind: 'refused', error: 'The end cannot be before the start.' });

    const was = draft({ due_date: '2026-09-10' });
    const next = draft({ due_date: '2026-09-11', repeat: { frequency: 'daily' } });
    const write = await saveSchedule(7, next, was, { schedule: true, recurrence: true }, calc);

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/items/7/schedule');
    expect(write).toEqual({ kind: 'refused', error: 'The end cannot be before the start.' });
  });

  it('falls back to `save_failed` when a refusal says nothing', async () => {
    post.mockResolvedValue({ kind: 'refused', error: null });

    const was = draft({ due_date: '2026-09-10' });
    const next = draft({ due_date: '2026-09-11' });

    expect(await saveSchedule(7, next, was, { schedule: true, recurrence: false }, calc)).toEqual({
      kind: 'refused',
      error: 'save_failed',
    });
  });
});
