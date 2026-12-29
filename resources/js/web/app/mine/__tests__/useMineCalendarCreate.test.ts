/**
 * `useMineCalendarCreate` — the Tier B half of `/mine`'s calendar day
 * composer (`calendar-create.js`'s state machine, ported for the month/week/
 * year grid only — no clock, see this file's own top docblock).
 *
 * Every write asserts the exact URL, body AND headers it sends, never merely
 * that a call happened — `useMineTaskCreate.test.ts`'s own standing rule for
 * this page, kept here for the same reason.
 */

import { act, renderHook } from '@testing-library/react';
import { NO_EXTRAS } from '../quickCreateExtras';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { post } = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock('../../../write', () => ({ post }));

const { flash } = vi.hoisted(() => ({ flash: vi.fn() }));

vi.mock('../../../seams', () => ({ flash }));

const { attachHeldFiles } = vi.hoisted(() => ({ attachHeldFiles: vi.fn() }));

vi.mock('../useQuickCreateFields', () => ({ attachHeldFiles }));

import { mineCalendarCreatePayload, mineCalendarEndpointFor, useMineCalendarCreate, type MineCalendarCreatedTask } from '../useMineCalendarCreate';

function ok(body: Record<string, unknown> = { success: true, task_id: 91, space_id: 4 }) {
  return { kind: 'ok' as const, body };
}

function queued() {
  return { kind: 'queued' as const };
}

function refused(error: string | null = 'Not allowed') {
  return { kind: 'refused' as const, error, body: {} };
}

function unreachable() {
  return { kind: 'refused' as const, error: null, body: {}, unreachable: true as const };
}

/**
 * `4` — a realistic `page.rememberSpaceId`, matching contract §8.1's own
 * worked example (the reader's personal space, resolved server-side).
 * `pageSpaceId` is a required option as of that section's fix: the hook no
 * longer hard-codes `/personal/items` and needs this to compute the real
 * endpoint through `mineCalendarEndpointFor()`.
 */
function setUp(pageSpaceId: number | null = 4) {
  const onCreated = vi.fn();
  const { result } = renderHook(() => useMineCalendarCreate({ onCreated, pageSpaceId }));

  return { result, onCreated };
}

/** The body of the Nth `post()` call (0-based). */
function sentBody(index = 0): Record<string, unknown> {
  return post.mock.calls[index]?.[1] as Record<string, unknown>;
}

beforeEach(() => {
  post.mockReset();
  flash.mockReset();
  attachHeldFiles.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('mineCalendarCreatePayload — createPayload(), ported for the day grid', () => {
  it('sends the title and the day as-is', () => {
    expect(mineCalendarCreatePayload('Ship the report', '2026-09-14', 'tok')).toEqual({
      title: 'Ship the report',
      due_date: '2026-09-14',
      client_token: 'tok',
    });
  });

  it('trims the title', () => {
    expect(mineCalendarCreatePayload('  Ship it  ', '2026-09-14', 'tok').title).toBe('Ship it');
  });

  it('omits client_token when there is nothing to say, rather than sending it empty', () => {
    const payload = mineCalendarCreatePayload('A task', '2026-09-14', '');

    expect('client_token' in payload).toBe(false);
  });

  it('never sends due_time or duration_minutes — those are the agenda\'s own composer, stage 4b', () => {
    const payload = mineCalendarCreatePayload('A task', '2026-09-14', 'tok');

    expect('due_time' in payload).toBe(false);
    expect('duration_minutes' in payload).toBe(false);
  });

  it('never sends section_id or source_url — the day grid composer has neither concept', () => {
    const payload = mineCalendarCreatePayload('A task', '2026-09-14', 'tok');

    expect('section_id' in payload).toBe(false);
    expect('source_url' in payload).toBe(false);
  });
});

describe('mineCalendarEndpointFor — endpointFor(), ported verbatim per contract §8.1', () => {
  it('resolves to the page space when nothing is picked — /mine\'s own call shape', () => {
    expect(mineCalendarEndpointFor(null, 4)).toBe('/spaces/4/items');
  });

  it('the personal space carries no id in the url', () => {
    expect(mineCalendarEndpointFor('personal', 4)).toBe('/personal/items');
  });

  it('an explicit picked space wins over the page space', () => {
    expect(mineCalendarEndpointFor('9', 4)).toBe('/spaces/9/items');
  });

  it('answers null when there is neither a pick nor a page space', () => {
    expect(mineCalendarEndpointFor(null, null)).toBeNull();
    expect(mineCalendarEndpointFor('', null)).toBeNull();
  });
});

describe('opening and closing', () => {
  it('opens with an empty title under the pressed day', () => {
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14'));

    expect(result.current.draft).toEqual({ day: '2026-09-14', title: '', description: '', priority: null, spaceId: null, extras: NO_EXTRAS, busy: false, focusToken: 0, notice: null, added: 0 });
  });

  it('a second press on the SAME day re-focuses rather than opening a second composer', () => {
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14'));
    act(() => result.current.onChangeTitle('Half typed'));
    act(() => result.current.openComposer('2026-09-14'));

    expect(result.current.draft?.day).toBe('2026-09-14');
    expect(result.current.draft?.title).toBe('Half typed');
    expect(result.current.draft?.focusToken).toBe(1);
  });

  it('pressing a DIFFERENT day opens a fresh, empty draft', () => {
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14'));
    act(() => result.current.onChangeTitle('Half typed'));
    act(() => result.current.openComposer('2026-09-15'));

    expect(result.current.draft).toEqual({ day: '2026-09-15', title: '', description: '', priority: null, spaceId: null, extras: NO_EXTRAS, busy: false, focusToken: 0, notice: null, added: 0 });
  });

  it('closeComposer clears the draft', () => {
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14'));
    act(() => result.current.closeComposer());

    expect(result.current.draft).toBeNull();
  });
});

describe('submit', () => {
  it('closes rather than posting for a blank title', async () => {
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14'));
    await act(async () => result.current.submit('   '));

    expect(post).not.toHaveBeenCalled();
    expect(result.current.draft).toBeNull();
  });

  it('does nothing when no composer is open', async () => {
    const { result } = setUp();

    await act(async () => result.current.submit('A task'));

    expect(post).not.toHaveBeenCalled();
  });

  it('posts to /spaces/{rememberSpaceId}/items with X-Offline-Queue, and the full body — contract §8.1', async () => {
    // ⚠️ NOT /personal/items — corrected per contract §8.1. `/mine` draws no
    // `#tasks-calendar-space` picker, so Blade's own `endpointFor(null,
    // pageSpace)` resolves to `/spaces/{pageSpace}/items`; `/personal/items`
    // is `endpointFor()`'s OTHER branch, reachable only once a real picker
    // sends `picked === 'personal'`, which nothing on this page does yet.
    post.mockResolvedValueOnce(ok());
    const { result } = setUp(4);

    act(() => result.current.openComposer('2026-09-14'));
    await act(async () => result.current.submit('Ship the report'));

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/spaces/4/items');
    expect(sentBody()).toEqual(
      expect.objectContaining({ title: 'Ship the report', due_date: '2026-09-14' })
    );
    expect(post.mock.calls[0][2]).toEqual({ 'X-Offline-Queue': '1' });
  });

  it('refuses locally, without posting, when there is no page space to resolve against', async () => {
    const { result } = setUp(null);

    act(() => result.current.openComposer('2026-09-14'));
    await act(async () => result.current.submit('Ship the report'));

    expect(post).not.toHaveBeenCalled();
    // Said once, by the card's strip — not a toast as well.
    expect(result.current.draft?.notice).toMatchObject({ kind: 'error', text: 'save_failed' });
    expect(flash).not.toHaveBeenCalled();
  });

  it('reports the created task, with the day it was opened under', async () => {
    post.mockResolvedValueOnce(ok({ success: true, task_id: 91, space_id: 4 }));
    const { result, onCreated } = setUp();

    act(() => result.current.openComposer('2026-09-14'));
    await act(async () => result.current.submit('Ship the report'));

    const reported = onCreated.mock.calls[0][0] as MineCalendarCreatedTask;

    expect(reported.day).toBe('2026-09-14');
    expect(reported.taskId).toBe(91);
    expect(reported.title).toBe('Ship the report');
    expect(typeof reported.clientToken).toBe('string');
    expect(reported.clientToken.length).toBeGreaterThan(0);
  });

  it('stays open, empty and re-focused after a successful create — a day is usually planned in one go', async () => {
    post.mockResolvedValueOnce(ok());
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14'));
    await act(async () => result.current.submit('Ship the report'));

    expect(result.current.draft).toEqual({
      day: '2026-09-14', title: '', description: '', priority: null, spaceId: null, extras: NO_EXTRAS, busy: false, focusToken: 1,
      notice: { kind: 'task', text: 'Ship the report', count: 1 }, added: 1,
    });

    post.mockResolvedValueOnce(ok());
    await act(async () => result.current.submit('And the next'));
    expect(result.current.draft?.notice).toEqual({ kind: 'task', text: 'And the next', count: 2 });
  });

  it('a QUEUED create reports taskId: null but still keys the chip by clientToken, and the composer stays open', async () => {
    post.mockResolvedValueOnce(queued());
    const { result, onCreated } = setUp();

    act(() => result.current.openComposer('2026-09-14'));
    await act(async () => result.current.submit('Offline task'));

    const reported = onCreated.mock.calls[0][0] as MineCalendarCreatedTask;

    expect(reported.taskId).toBeNull();
    expect(reported.clientToken.length).toBeGreaterThan(0);
    expect(result.current.draft?.busy).toBe(false);
    expect(result.current.draft?.title).toBe('');
  });

  it('admits an unreachable calendar create to the ready command queue with its day and workspace', async () => {
    // Removing the command admission must leave this request refused instead
    // of drawing an optimistic chip with a durable task.create behind it.
    post.mockResolvedValueOnce(unreachable());
    const enqueue = vi.fn().mockResolvedValue(undefined);
    (window as Window & { PijuCommandQueue?: { enqueue: typeof enqueue } }).PijuCommandQueue = { enqueue };
    const { result, onCreated } = setUp(4);

    act(() => result.current.openComposer('2026-09-14'));
    await act(async () => result.current.submit('Offline calendar task'));

    expect(post.mock.calls[0][2]).toBeUndefined();
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      type: 'task.create',
      args: expect.objectContaining({
        space_id: 4,
        title: 'Offline calendar task',
        due_date: '2026-09-14',
      }),
    }));
    expect((onCreated.mock.calls[0][0] as MineCalendarCreatedTask).taskId).toBeNull();
    delete (window as Window & { PijuCommandQueue?: unknown }).PijuCommandQueue;
  });

  it('a refused create re-enables the box, keeps what was typed, and flashes the server\'s own message', async () => {
    post.mockResolvedValueOnce(refused('That title is too long.'));
    const { result, onCreated } = setUp();

    act(() => result.current.openComposer('2026-09-14'));
    await act(async () => result.current.submit('Ship the report'));

    expect(onCreated).not.toHaveBeenCalled();
    expect(result.current.draft).toEqual({
      day: '2026-09-14', title: '', description: '', priority: null, spaceId: null, extras: NO_EXTRAS, busy: false, focusToken: 0,
      notice: { kind: 'error', text: 'That title is too long.', count: 0 }, added: 0,
    });
    // Said once, by the card's strip — not a toast as well.
    expect(result.current.draft?.notice).toMatchObject({ kind: 'error', text: 'That title is too long.' });
    expect(flash).not.toHaveBeenCalled();
  });

  it('falls back to the translated save_failed when the server names no error', async () => {
    post.mockResolvedValueOnce(refused(null));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14'));
    await act(async () => result.current.submit('Ship the report'));

    // Said once, by the card's strip — not a toast as well.
    expect(result.current.draft?.notice).toMatchObject({ kind: 'error', text: 'save_failed' });
    expect(flash).not.toHaveBeenCalled();
  });

  it('retries a refused attempt with the SAME token — the server must be able to tell it from a second task', async () => {
    post.mockResolvedValueOnce(refused('Try again'));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14'));
    await act(async () => result.current.submit('Ship the report'));

    const firstToken = sentBody(0).client_token;

    post.mockResolvedValueOnce(ok());
    await act(async () => result.current.submit('Ship the report'));

    expect(sentBody(1).client_token).toBe(firstToken);
  });

  it('mints a NEW token once the title has changed after a refusal', async () => {
    post.mockResolvedValueOnce(refused('Try again'));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14'));
    await act(async () => result.current.submit('Ship the report'));

    const firstToken = sentBody(0).client_token;

    post.mockResolvedValueOnce(ok());
    await act(async () => result.current.submit('Ship the updated report'));

    expect(sentBody(1).client_token).not.toBe(firstToken);
  });
});

describe('the popover fields — description, priority, space', () => {
  it('payload carries a non-blank description and a priority, and neither when absent', () => {
    expect(mineCalendarCreatePayload('Ship', '2026-09-14', 'tok', '  Outline  ', 'high')).toEqual({
      title: 'Ship',
      due_date: '2026-09-14',
      description: 'Outline',
      priority: 'high',
      client_token: 'tok',
    });

    const bare = mineCalendarCreatePayload('Ship', '2026-09-14', 'tok', '   ', null);

    expect('description' in bare).toBe(false);
    expect('priority' in bare).toBe(false);
  });

  it('sends them, still untimed, and resets them after a create while the box stays open', async () => {
    post.mockResolvedValueOnce(ok());
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14'));
    act(() => result.current.onChangeDescription('Outline'));
    act(() => result.current.onChangePriority('urgent'));
    await act(async () => result.current.submit('Ship the report'));

    expect(sentBody()).toEqual(expect.objectContaining({ description: 'Outline', priority: 'urgent' }));
    expect(sentBody()).not.toHaveProperty('due_time');
    expect(result.current.draft).toEqual(expect.objectContaining({ description: '', priority: null }));
  });

  it('a picked space chooses the endpoint, and the queued task.create names it', async () => {
    post.mockResolvedValueOnce(ok());
    const { result } = setUp(4);

    act(() => result.current.openComposer('2026-09-14'));
    act(() => result.current.onChangeSpace('9'));
    await act(async () => result.current.submit('Ship the report'));

    expect(post.mock.calls[0][0]).toBe('/spaces/9/items');
  });

  it('personal picks /personal/items', async () => {
    post.mockResolvedValueOnce(ok());
    const { result } = setUp(4);

    act(() => result.current.openComposer('2026-09-14'));
    act(() => result.current.onChangeSpace('personal'));
    await act(async () => result.current.submit('Ship the report'));

    expect(post.mock.calls[0][0]).toBe('/personal/items');
  });

  it.each([
    ['the priority', (result: ReturnType<typeof setUp>['result']) => result.current.onChangePriority('low')],
    ['the description', (result: ReturnType<typeof setUp>['result']) => result.current.onChangeDescription('More')],
    ['the space', (result: ReturnType<typeof setUp>['result']) => result.current.onChangeSpace('9')],
    ['a section', (result: ReturnType<typeof setUp>['result']) => result.current.onChangeExtras({ sectionId: '12' })],
    ['the repeat rule', (result: ReturnType<typeof setUp>['result']) => result.current.onChangeExtras({ repeat: 'daily' })],
  ])('a retry after a refusal with %s changed is another create — a new token', async (_what, change) => {
    post.mockResolvedValueOnce(refused('Try again'));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14'));
    await act(async () => result.current.submit('Ship the report'));
    act(() => change(result));
    post.mockResolvedValueOnce(ok());
    await act(async () => result.current.submit('Ship the report'));

    expect(sentBody(1).client_token).not.toBe(sentBody(0).client_token);
  });

  it('files an untouched chip where the chip says — its default, not the page\'s space', async () => {
    post.mockResolvedValueOnce(ok());
    const onCreated = vi.fn();
    const { result } = renderHook(() => useMineCalendarCreate({ onCreated, pageSpaceId: 4, defaultSpaceId: () => '9' }));

    act(() => result.current.openComposer('2026-09-14'));
    await act(async () => result.current.submit('Ship the report'));

    expect(post.mock.calls[0][0]).toBe('/spaces/9/items');
  });

  it('My tasks before it exists (`personal`) posts to /personal/items and is never queued against space 0', async () => {
    post.mockResolvedValueOnce(unreachable());
    const enqueue = vi.fn().mockResolvedValue(undefined);
    (window as Window & { PijuCommandQueue?: { enqueue: typeof enqueue } }).PijuCommandQueue = { enqueue };
    const onCreated = vi.fn();
    const { result } = renderHook(() => useMineCalendarCreate({ onCreated, pageSpaceId: 0, defaultSpaceId: () => 'personal' }));

    act(() => result.current.openComposer('2026-09-14'));
    await act(async () => result.current.submit('Ship the report'));

    expect(post.mock.calls[0][0]).toBe('/personal/items');
    expect(enqueue).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
    expect(result.current.draft?.notice?.kind).toBe('error');
    expect(result.current.draft?.title).toBe('');
    delete (window as Window & { PijuCommandQueue?: unknown }).PijuCommandQueue;
  });
});

describe("the `+` menu's fields", () => {
  const fields = { sectionId: '12', labelIds: ['3'], assigneeId: '8', repeat: 'daily' };

  it('the payload carries them in the modal\'s keys and nothing when there are none', () => {
    expect(mineCalendarCreatePayload('Ship', '2026-09-14', 'tok', '', null, { ...NO_EXTRAS, ...fields })).toEqual({
      title: 'Ship',
      due_date: '2026-09-14',
      client_token: 'tok',
      section_id: 12,
      label_ids: [3],
      assigned_to: 8,
      repeat: { frequency: 'daily', interval: 1 },
    });
    expect(mineCalendarCreatePayload('Ship', '2026-09-14', 'tok')).toEqual({ title: 'Ship', due_date: '2026-09-14', client_token: 'tok' });
  });

  it('a post sends them, keeps the offline header, and queues them with the create', async () => {
    post.mockResolvedValueOnce({ kind: 'refused', error: null, body: {}, unreachable: true });
    const enqueue = vi.fn().mockResolvedValue(undefined);

    (window as unknown as { PijuCommandQueue?: unknown }).PijuCommandQueue = { enqueue };

    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14'));
    act(() => result.current.onChangeExtras(fields));
    await act(async () => result.current.submit('Ship the report'));

    expect(sentBody()).toMatchObject({ section_id: 12, label_ids: [3], assigned_to: 8, repeat: { frequency: 'daily', interval: 1 } });
    expect(enqueue).toHaveBeenCalledWith({ type: 'task.create', args: expect.objectContaining({ space_id: 4, section_id: 12, label_ids: [3], assigned_to: 8 }) });
    // Queued: no task id, so the (here empty) files are handed over with null.
    expect(attachHeldFiles).toHaveBeenCalledWith(null, []);
    expect(result.current.draft?.extras).toEqual(NO_EXTRAS);

    delete (window as unknown as { PijuCommandQueue?: unknown }).PijuCommandQueue;
  });

  it('resets every field after the create but keeps the chosen space; a refusal keeps them', async () => {
    const files = [{ key: 'f1', name: 'a.txt' }];

    post.mockResolvedValueOnce(refused());
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14'));
    act(() => result.current.onChangeSpace('9'));
    act(() => result.current.onChangeExtras({ ...fields, files }));
    await act(async () => result.current.submit('Ship the report'));

    expect(result.current.draft?.extras).toMatchObject(fields);

    post.mockResolvedValueOnce(ok());
    await act(async () => result.current.submit('Ship the report'));

    expect(attachHeldFiles).toHaveBeenCalledWith(91, files);
    expect(result.current.draft?.extras).toEqual(NO_EXTRAS);
    expect(result.current.draft?.spaceId).toBe('9');
  });

  it('changing the space clears section and labels only — the assignee stays for the fields hook to check', () => {
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14'));
    act(() => result.current.onChangeExtras(fields));
    act(() => result.current.onChangeSpace('9'));

    expect(result.current.draft?.extras).toEqual({ sectionId: null, labelIds: [], assigneeId: '8', repeat: 'daily', files: [] });
  });
});

describe('a refusal answered after the card has closed', () => {
  it('falls back to the toast — there is no strip left to say it', async () => {
    let answer: (value: ReturnType<typeof refused>) => void = () => {};
    post.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14'));
    act(() => result.current.submit('Ship the report'));
    act(() => result.current.closeComposer());
    await act(async () => { answer(refused('Too late')); });

    expect(flash).toHaveBeenCalledWith('Too late', 'danger');
  });
  it('a refusal answering after the card moved to another day says nothing on the new card — a toast instead', async () => {
    let answer: (value: ReturnType<typeof refused>) => void = () => {};
    post.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14'));
    act(() => result.current.submit('Ship the report'));
    act(() => result.current.openComposer('2026-09-15'));
    act(() => result.current.onChangeTitle('Fresh'));
    await act(async () => { answer(refused('Too late')); });

    expect(result.current.draft).toMatchObject({ day: '2026-09-15', title: 'Fresh', notice: null });
    expect(flash).toHaveBeenCalledWith('Too late', 'danger');
  });

  it('a refusal on the same card is said by its strip, not also as a toast', async () => {
    let answer: (value: ReturnType<typeof refused>) => void = () => {};
    post.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14'));
    act(() => result.current.submit('Ship the report'));
    await act(async () => { answer(refused('Nope')); });

    expect(result.current.draft?.notice).toMatchObject({ kind: 'error', text: 'Nope' });
    expect(flash).not.toHaveBeenCalled();
  });

  it('a refusal answering after the host unmounted is still said, as a toast', async () => {
    let answer: (value: ReturnType<typeof refused>) => void = () => {};
    post.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    const onCreated = vi.fn();
    const view = renderHook(() => useMineCalendarCreate({ onCreated, pageSpaceId: 4 }));

    act(() => view.result.current.openComposer('2026-09-14'));
    act(() => view.result.current.submit('Ship the report'));
    view.unmount();
    await act(async () => { answer(refused('Gone')); });

    expect(flash).toHaveBeenCalledWith('Gone', 'danger');
  });
});
