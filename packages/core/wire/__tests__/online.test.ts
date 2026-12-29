import { describe, expect, it } from 'vitest';

import type { Db, Statement } from '../../store/db';
import { access, act, activity, bin, binAct, detail, extractPlan, habitsDiary, habitsLedger, history, mergeOptions, mergePreview, OnlineError, OnlineRefused, parentOptions, planFacts, post, read, spaceOptions, writeGoals } from '../online';
import { TENANT_HEADER, IDEMPOTENCY_HEADER, type WireResponse } from '../types';
import { recorded, replaying } from './fixtures';
import taskDuplicate from '../fixtures/api/task-duplicate.json';
import spaceOptionsFixture from '../fixtures/api/space-options.json';

const KEY = 'a'.repeat(32);

it('scopes Plan with AI extraction to the chosen workspace', async () => {
  const { transport, asked } = replaying([response(200, { success: true, space_id: 12, tasks: [] })]);
  await extractPlan(transport, 12, 'Meeting notes', KEY, undefined, 2);
  expect(asked[0].headers?.[TENANT_HEADER]).toBe('2');
});

/** A `Db` whose only live method is `get`, backed by a set of pending task ids. */
function fakeDb(pendingTaskIds: Set<number> = new Set()): Db {
  return {
    async run() {},
    async all<T>() {
      return [] as T[];
    },
    async get<T>(_sql: string, params: unknown[] = []) {
      const taskId = params[1] as number;

      return { n: pendingTaskIds.has(taskId) ? 1 : 0 } as unknown as T;
    },
    async exec() {},
    async tx<T>(work: () => Promise<T>): Promise<T> {
      return work();
    },
    async alone(_statements: readonly Statement[]) {},
    async close() {},
  };
}

function response(status: number, body: unknown): WireResponse {
  return { status, headers: {}, body };
}

describe('act', () => {
  it('sends the verb as a POST with the tenant and idempotency headers', async () => {
    const { transport, asked } = replaying([response(200, { success: true, task_id: 55 })]);

    const result = await act(transport, fakeDb(), 3, 42, 'duplicate', {}, KEY);

    expect(result).toEqual({ success: true, task_id: 55 });
    expect(asked).toEqual([
      {
        method: 'POST',
        path: '/api/v1/tasks/42/duplicate',
        headers: {
          [TENANT_HEADER]: '3',
          [IDEMPOTENCY_HEADER]: KEY,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: {},
      },
    ]);
  });

  it('parses follow-up, parent, to-space, transfer and to-note the way their controllers answer', async () => {
    const cases: [Parameters<typeof act>[4], unknown, unknown][] = [
      ['follow-up', { success: true, task_id: 56 }, { task_id: 56 }],
      ['parent', { success: true, parent_task_id: 9, section_id: 3 }, { parent_task_id: 9, section_id: 3 }],
      ['to-space', { success: true, space_id: 7, url: '/spaces/7-x' }, { space_id: 7, url: '/spaces/7-x' }],
      ['transfer', { success: true }, {}],
      ['to-note', { success: true, note_id: 12, url: '/tasks/notes/1/12' }, { note_id: 12, url: '/tasks/notes/1/12' }],
    ];

    for (const [verb, body, expected] of cases) {
      const { transport } = replaying([response(200, body)]);
      const result = await act(transport, fakeDb(), 1, 5, verb, {}, KEY);

      expect(result).toMatchObject(expected as Record<string, unknown>);
    }
  });

  it('parses the recorded duplicate fixture', async () => {
    const { transport } = replaying([response(taskDuplicate.status, taskDuplicate.body)]);

    const result = await act(transport, fakeDb(), 1, 42, 'duplicate', {}, KEY);

    expect(result).toMatchObject({ task_id: 5 });
  });

  it('throws OnlineError on a non-2xx answer, carrying the status and the body', async () => {
    // The assignee-refused shape `TaskController::assigneeRefused()` answers with.
    const refused = {
      success: false,
      error: 'That admin cannot see this space, so they cannot be assigned to it.',
      assignee_id: 3,
      space_id: 1,
      can_be_added: true,
    };
    const { transport } = replaying([response(422, refused)]);

    await expect(act(transport, fakeDb(), 1, 42, 'duplicate', {}, KEY)).rejects.toMatchObject({
      name: 'OnlineError',
      status: 422,
      message: refused.error,
      body: refused,
    });
  });

  it('refuses up front, with no request sent, when the task id is negative', async () => {
    const { transport, asked } = replaying([]);

    await expect(act(transport, fakeDb(), 1, -7, 'duplicate', {}, KEY)).rejects.toMatchObject({
      name: 'OnlineRefused',
      code: 'unsent',
    });
    expect(asked).toHaveLength(0);
  });

  it('refuses up front, with no request sent, while the task has queued writes', async () => {
    const { transport, asked } = replaying([]);
    const db = fakeDb(new Set([42]));

    await expect(act(transport, db, 1, 42, 'duplicate', {}, KEY)).rejects.toMatchObject({
      name: 'OnlineRefused',
      code: 'pending',
    });
    expect(asked).toHaveLength(0);
  });

  it('is an OnlineRefused instance a caller can instanceof-check', async () => {
    const { transport } = replaying([]);

    try {
      await act(transport, fakeDb(), 1, -1, 'duplicate', {}, KEY);
      throw new Error('expected a throw');
    } catch (error) {
      expect(error).toBeInstanceOf(OnlineRefused);
    }
  });
});

describe('spaceOptions', () => {
  it('GETs space-options with the tenant header and parses the recorded fixture', async () => {
    const { transport, asked } = replaying([response(spaceOptionsFixture.status, spaceOptionsFixture.body)]);

    const result = await spaceOptions(transport, 1, 9);

    expect(asked).toEqual([
      {
        method: 'GET',
        path: '/api/v1/tasks/9/space-options',
        headers: { [TENANT_HEADER]: '1', Accept: 'application/json' },
      },
    ]);
    expect(result).toMatchObject({
      spaces: [{ id: 2, name: 'Board 2', color: null }],
      transfer_spaces: [],
      has_subtasks: false,
      workspace: 'Test Org',
      several_workspaces: true,
      is_personal: false,
      personal_workspace_id: 0,
    });
  });

  it('throws OnlineError on a non-200 answer', async () => {
    const { transport } = replaying([response(403, { success: false, error: 'nope' })]);

    await expect(spaceOptions(transport, 1, 9)).rejects.toMatchObject({ name: 'OnlineError', status: 403 });
  });
});

describe('parentOptions', () => {
  it('GETs parent-options and parses `options`', async () => {
    const { transport, asked } = replaying([
      response(200, { success: true, options: [{ id: 3, title: 'Plan it' }] }),
    ]);

    const result = await parentOptions(transport, 1, 9);

    expect(asked[0]).toMatchObject({ method: 'GET', path: '/api/v1/tasks/9/parent-options' });
    expect(result).toMatchObject({ options: [{ id: 3, title: 'Plan it' }] });
  });
});

describe('the drawer\'s online pieces (desktop 2e)', () => {
  it('sends the drawer\'s own verbs under the task, the web\'s path for each', async () => {
    const { transport, asked } = replaying([
      response(200, { success: true }),
      response(200, { success: true, label: { id: 7, name: 'Urgent', color: '#667eea' } }),
      response(200, { success: true, moved: {} }),
    ]);

    await act(transport, fakeDb(), 3, 42, 'move-to-space', { space_id: 9 }, KEY);
    const made = await act(transport, fakeDb(), 3, 42, 'labels/create', { name: 'Urgent' }, KEY);
    await act(transport, fakeDb(), 3, 42, 'merge', { from_task_id: 8 }, KEY);

    expect(asked.map(one => [one.method, one.path, one.body])).toEqual([
      ['POST', '/api/v1/tasks/42/move-to-space', { space_id: 9 }],
      ['POST', '/api/v1/tasks/42/labels/create', { name: 'Urgent' }],
      ['POST', '/api/v1/tasks/42/merge', { from_task_id: 8 }],
    ]);
    expect(made.label.id).toBe(7);
  });

  it('posts a path that names no task — a comment pin, the timer — with the same headers', async () => {
    const { transport, asked } = replaying([response(200, { success: true, pinned: true })]);

    expect(await post(transport, 3, 'comments/5/pin', { pinned: true }, KEY)).toEqual({ success: true, pinned: true });
    expect(asked[0]).toMatchObject({
      method: 'POST', path: '/api/v1/comments/5/pin', body: { pinned: true },
      headers: { [TENANT_HEADER]: '3', [IDEMPOTENCY_HEADER]: KEY },
    });
  });

  it('refuses a post the server did not answer with success', async () => {
    const { transport } = replaying([response(404, { success: false, error: 'Not found.' })]);

    await expect(post(transport, 3, 'timer/stop', {}, KEY)).rejects.toMatchObject({ name: 'OnlineError', status: 404, message: 'Not found.' });
  });

  it('reads the detail, the access list and the merge pickers off the web\'s paths', async () => {
    const { transport, asked } = replaying([
      response(200, { success: true, task: { move_targets: [] }, timeline: [] }),
      response(200, { success: true, spaces: [], people: {} }),
      response(200, { success: true, options: [{ id: 8, title: 'Dup' }] }),
      response(200, { success: true, moved: { comments: 2 }, survivor: 'A', absorbed: 'B' }),
    ]);

    expect((await detail(transport, 3, 42)).timeline).toEqual([]);
    await access(transport, 3, 42);
    expect((await mergeOptions(transport, 3, 42, 'a b')).options[0].id).toBe(8);
    expect((await mergePreview(transport, 3, 42, 8)).absorbed).toBe('B');

    expect(asked.map(one => [one.method, one.path])).toEqual([
      ['GET', '/api/v1/tasks/42'],
      ['GET', '/api/v1/tasks/42/access'],
      ['GET', '/api/v1/tasks/42/merge-options?q=a%20b'],
      ['GET', '/api/v1/tasks/42/merge-preview?from=8'],
    ]);
  });

  it('reads the drawer\'s own history off the web\'s path (A2, D6)', async () => {
    const { transport, asked } = replaying([
      response(200, { success: true, timeline: [{ icon: 'tick', text: 'Completed', actor: 'Marta', at: '2026-09-01T00:00:00+00:00' }], timeline_limit: 200, timeline_more: false }),
    ]);

    const answer = await history(transport, 3, 42);

    expect(answer.timeline).toHaveLength(1);
    expect(answer.timeline_more).toBe(false);
    expect(asked[0]).toMatchObject({ method: 'GET', path: '/api/v1/tasks/42/history' });
  });

  it('asks for the page older than an event with `before`', async () => {
    const { transport, asked } = replaying([response(200, { success: true, timeline: [], timeline_limit: 50, timeline_more: false })]);

    await history(transport, 3, 42, 900);

    expect(asked[0]).toMatchObject({ method: 'GET', path: '/api/v1/tasks/42/history?before=900' });
  });

  it('sends the cursor row\'s stamp beside `before`, encoded', async () => {
    const { transport, asked } = replaying([response(200, { success: true, timeline: [], timeline_limit: 50, timeline_more: false })]);

    await history(transport, 3, 42, 900, '2026-09-01T10:00:00+00:00');

    expect(asked[0]).toMatchObject({ path: '/api/v1/tasks/42/history?before=900&before_at=2026-09-01T10%3A00%3A00%2B00%3A00' });
  });
});

describe('Stats and Goals (D16)', () => {
  it('reads the web screen props with no tenant header', async () => {
    const { transport, asked } = replaying([response(200, { labels: {} })]);

    expect(await read(transport, 'stats')).toEqual({ labels: {} });
    expect(asked[0]).toMatchObject({ method: 'GET', path: '/api/v1/stats' });
    expect(asked[0].headers?.[TENANT_HEADER]).toBeUndefined();
  });

  it('reads the New space options under another workspace with the tenant_id query', async () => {
    const { transport, asked } = replaying([response(200, { workspaceId: 2 })]);

    expect(await read(transport, 'spaces/create-options?tenant_id=2')).toEqual({ workspaceId: 2 });
    expect(asked[0]).toMatchObject({ method: 'GET', path: '/api/v1/spaces/create-options?tenant_id=2' });
  });

  it('saves, resets, and hands back a refused number instead of throwing', async () => {
    const { transport, asked } = replaying([
      response(200, { ok: true, message: 'Saved' }),
      response(200, { ok: true, message: 'Reset' }),
      response(422, { message: 'Too many', errors: { daily_goal: ['Too many'] } }),
    ]);

    expect(await writeGoals(transport, { daily_goal: '4' }, KEY)).toEqual({ ok: true, message: 'Saved' });
    expect(await writeGoals(transport, null, KEY)).toEqual({ ok: true, message: 'Reset' });
    expect((await writeGoals(transport, { daily_goal: '999' }, KEY)).errors).toEqual({ daily_goal: ['Too many'] });
    expect(asked.map((one) => one.path)).toEqual(['/api/v1/account/goals', '/api/v1/account/goals/reset', '/api/v1/account/goals']);
    expect(asked[0].headers?.[IDEMPOTENCY_HEADER]).toBe(KEY);
  });
});

describe('activity and plan/facts (S2)', () => {
  it('asks for the 90- or 365-day window and hands back the rows, the people map and the page shape', async () => {
    const { transport, asked } = replaying([
      response(200, {
        success: true,
        activity: [{ id: 9, tenant_id: 1, task_id: 3, space_id: 1, actor_id: 2, type: 'commented', at: '2026-09-24T10:00:00+00:00', text: '{p:2} commented' }],
        activity_people: { '2': 'Mate' },
        more: true,
        next: '2026-09-24 10:00:00|9',
      }),
    ]);

    const answer = await activity(transport, 90);

    expect(answer.activity[0]).toMatchObject({ id: 9, type: 'commented', text: '{p:2} commented' });
    expect(answer.activity_people).toEqual({ '2': 'Mate' });
    expect(answer.more).toBe(true);
    expect(answer.next).toBe('2026-09-24 10:00:00|9');
    expect(asked[0]).toMatchObject({ method: 'GET', path: '/api/v1/activity?days=90' });
    expect(asked[0].headers?.[TENANT_HEADER]).toBeUndefined();
  });

  it('builds the 365-day path the same way', async () => {
    const { transport, asked } = replaying([response(200, { success: true, activity: [], activity_people: {}, more: false, next: null })]);

    await activity(transport, 365);

    expect(asked[0].path).toBe('/api/v1/activity?days=365');
  });

  it('keeps the selected space on the first and subsequent history pages', async () => {
    const empty = response(200, { success: true, activity: [], activity_people: {}, more: false, next: null });
    const { transport, asked } = replaying([empty, empty]);
    await activity(transport, 365, undefined, 12);
    await activity(transport, 365, '2026-09-01 00:00:00|5', 12);
    expect(asked.map(request => request.path)).toEqual([
      '/api/v1/activity?days=365&space=12',
      '/api/v1/activity?days=365&cursor=2026-09-01%2000%3A00%3A00%7C5&space=12',
    ]);
  });

  it('carries a cursor onto the next page, encoded, and answers false/null once the record is exhausted', async () => {
    const { transport, asked } = replaying([response(200, { success: true, activity: [], activity_people: {}, more: false, next: null })]);

    const answer = await activity(transport, 90, '2026-09-01 00:00:00|5');

    expect(asked[0].path).toBe('/api/v1/activity?days=90&cursor=2026-09-01%2000%3A00%3A00%7C5');
    expect(answer.more).toBe(false);
    expect(answer.next).toBeNull();
  });

  it('reads the plan head\'s three nudges for a day, and the day said back', async () => {
    const { transport, asked } = replaying([
      response(200, {
        success: true,
        day: '2026-09-24',
        closeNudge: true,
        bookend: { monday: '2026-09-21', isCurrent: true, openOffered: true, openNudge: false, closeOffered: true, closeNudge: false, lastMonday: null, lastOffered: false, lastNudge: false, line: 'Ship it', more: 2 },
        weekLine: { label: 'This week', said: 'Ship it, and 2 more' },
      }),
    ]);

    const answer = await planFacts(transport, '2026-09-24');

    expect(answer.day).toBe('2026-09-24');
    expect(answer.closeNudge).toBe(true);
    expect(answer.bookend.line).toBe('Ship it');
    expect(answer.weekLine).toEqual({ label: 'This week', said: 'Ship it, and 2 more' });
    expect(asked[0]).toMatchObject({ method: 'GET', path: '/api/v1/plan/facts?day=2026-09-24' });
  });

  it('encodes the day onto the path', async () => {
    const { transport, asked } = replaying([
      response(200, {
        success: true,
        day: '2026-09-24',
        closeNudge: false,
        bookend: { monday: '2026-09-21', isCurrent: false, openOffered: false, openNudge: false, closeOffered: false, closeNudge: false, lastMonday: null, lastOffered: false, lastNudge: false, line: null, more: 0 },
        weekLine: null,
      }),
    ]);

    await planFacts(transport, '2026/09/24');

    expect(asked[0].path).toBe('/api/v1/plan/facts?day=2026%2F09%2F24');
  });

  it('passes a null weekLine through unchanged', async () => {
    const { transport } = replaying([
      response(200, {
        success: true,
        day: '2026-09-24',
        closeNudge: false,
        bookend: { monday: '2026-09-21', isCurrent: true, openOffered: false, openNudge: false, closeOffered: false, closeNudge: false, lastMonday: null, lastOffered: false, lastNudge: false, line: null, more: 0 },
        weekLine: null,
      }),
    ]);

    expect((await planFacts(transport, '2026-09-24')).weekLine).toBeNull();
  });
});

describe('the habits a feed row does not carry', () => {
  it('reads a diary window, and pages back by before', async () => {
    const { transport, asked } = replaying([recorded.habitsDiary, recorded.habitsDiary]);

    const answer = await habitsDiary(transport);
    await habitsDiary(transport, '2026-08-25');

    expect(answer.diary['1'][0]).toMatchObject({ note: 'Loose hips', kept: true, skipped: false, amount: 1 });
    expect(answer.diary['1'].map((day) => day.day)).toEqual([...answer.diary['1'].map((day) => day.day)].sort().reverse());
    expect(asked.map((one) => [one.method, one.path])).toEqual([['GET', '/api/v1/habits/diary'], ['GET', '/api/v1/habits/diary?before=2026-08-25']]);
    expect(asked[0].headers?.[TENANT_HEADER]).toBeUndefined();
  });

  it('reads the ledger and the quote catalogue', async () => {
    const { transport, asked } = replaying([recorded.habitsLedger]);

    const answer = await habitsLedger(transport);

    expect(answer.ledger.map((line) => [line.reason, line.signedAmount, line.label])).toEqual([['note', 1, '€1'], ['kept', 10, '€10']]);
    expect(answer.quoteCatalogue[0]).toEqual({ key: expect.any(String), body: expect.any(String) });
    expect(asked[0].path).toBe('/api/v1/habits/ledger');
  });

  it('throws OnlineError on a refusal', async () => {
    const { transport } = replaying([{ status: 422, headers: {}, body: { message: 'The before field must match the format Y-m-d.' } }]);

    await expect(habitsDiary(transport, 'soon')).rejects.toMatchObject({ status: 422 });
    await expect(habitsDiary(replaying([{ status: 422, headers: {}, body: {} }]).transport)).rejects.toBeInstanceOf(OnlineError);
  });
});

/** L6 of the bin review: the desktop board tab's own `space_id` narrowing. */
describe('the bin (T)', () => {
  it('bin() carries q and space_id onto the query string, either, both, or neither', async () => {
    const answer = response(200, { items: [], term: null, retentionDays: 90, maxSearch: 100 });

    const bare = replaying([answer]);
    await bin(bare.transport, null);
    expect(bare.asked[0].path).toBe('/api/v1/trash');

    const termed = replaying([answer]);
    await bin(termed.transport, 'venue');
    expect(termed.asked[0].path).toBe('/api/v1/trash?q=venue');

    const scoped = replaying([answer]);
    await bin(scoped.transport, null, 13);
    expect(scoped.asked[0].path).toBe('/api/v1/trash?space_id=13');

    const both = replaying([answer]);
    await bin(both.transport, 'venue', 13);
    expect(both.asked[0].path).toBe('/api/v1/trash?q=venue&space_id=13');
  });

  it('binAct({empty}) carries spaceId in the body only when the caller gives one — the board tab\'s own scoped empty', async () => {
    const tally = response(200, { success: true, purged: 3, skipped: 0 });

    const unscoped = replaying([tally]);
    await binAct(unscoped.transport, { empty: true }, KEY);
    expect(unscoped.asked[0].path).toBe('/api/v1/trash/empty');
    expect(unscoped.asked[0].body).toEqual({});

    const scoped = replaying([tally]);
    await binAct(scoped.transport, { empty: true, spaceId: 13 }, KEY);
    expect(scoped.asked[0].path).toBe('/api/v1/trash/empty');
    expect(scoped.asked[0].body).toEqual({ space_id: 13 });
  });

  it('restore/purge/bulk still resolve per task, with no space_id anywhere', async () => {
    const ok = response(200, { success: true, task_id: 1 });
    const restore = replaying([ok]);
    await binAct(restore.transport, { restore: 1 }, KEY);
    expect(restore.asked[0].path).toBe('/api/v1/tasks/1/restore');

    const bulk = replaying([response(200, { success: true, restored: 2, skipped: 0 })]);
    await binAct(bulk.transport, { bulk: 'restore', ids: [1, 2] }, KEY);
    expect(bulk.asked[0].path).toBe('/api/v1/trash/bulk');
    expect(bulk.asked[0].body).toEqual({ task_ids: [1, 2], action: 'restore' });
  });
});
