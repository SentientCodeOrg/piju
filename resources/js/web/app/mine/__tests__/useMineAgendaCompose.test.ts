/**
 * `useMineAgendaCompose` — the agenda's per-minute composer, forked from
 * `useMineCalendarCreate`/`useMineTaskCreate`'s generic half and specified in
 * full at `stage4b-agenda-rest.md` §2 (quoting `agenda.js`/`calendar-create.js`
 * verbatim).
 *
 * Every write asserts the exact URL, body AND headers it sends, never merely
 * that a call happened — `useMineTaskCreate.test.ts`'s own standing rule for
 * this page, kept here for the same reason: this project has shipped
 * composers that posted the wrong field past a green suite.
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

import {
  mineAgendaBlockCreatePayload,
  mineAgendaBlockPlacement,
  mineAgendaTaskCreatePayload,
  useMineAgendaCompose,
  type MineAgendaCreatedBlock,
  type MineAgendaCreatedTask,
  type UseMineAgendaComposeOptions,
} from '../useMineAgendaCompose';

function ok(body: Record<string, unknown> = { success: true }) {
  return { kind: 'ok' as const, body };
}

function queued() {
  return { kind: 'queued' as const };
}

function refused(error: string | null = 'Not allowed') {
  return { kind: 'refused' as const, error, body: {} };
}

/** The whole grid, unfolded — the permissive default most tests want. */
const WHOLE_DAY = { windowStart: 0, windowEnd: 1440 };

function setUp(overrides: Partial<UseMineAgendaComposeOptions> = {}) {
  const onTaskCreated = vi.fn();
  const onBlockCreated = vi.fn();
  const getComposeWindow = vi.fn(() => WHOLE_DAY);

  const { result, rerender } = renderHook(
    (props: Partial<UseMineAgendaComposeOptions>) =>
      useMineAgendaCompose({
        pageSpaceId: 4,
        newTaskMinutes: null,
        timeBlocks: true,
        getComposeWindow,
        onTaskCreated,
        onBlockCreated,
        ...props,
      }),
    { initialProps: overrides }
  );

  return { result, rerender, onTaskCreated, onBlockCreated, getComposeWindow };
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

describe('mineAgendaTaskCreatePayload — createPayload(), ported for the clock', () => {
  it('sends title, due_date and due_time', () => {
    expect(mineAgendaTaskCreatePayload('Ship the report', '2026-09-14', 'tok', '14:00', 60)).toEqual({
      title: 'Ship the report',
      due_date: '2026-09-14',
      due_time: '14:00',
      client_token: 'tok',
      duration_minutes: 60,
    });
  });

  it('trims the title', () => {
    expect(mineAgendaTaskCreatePayload('  Ship it  ', '2026-09-14', 'tok', '14:00', 60).title).toBe('Ship it');
  });

  it('omits client_token when there is nothing to say, rather than sending it empty', () => {
    const payload = mineAgendaTaskCreatePayload('A task', '2026-09-14', '', '14:00', 60);

    expect('client_token' in payload).toBe(false);
  });

  it('omits duration_minutes when the reader has chosen no default — 0 is not sent as a literal zero', () => {
    const payload = mineAgendaTaskCreatePayload('A task', '2026-09-14', 'tok', '14:00', 0);

    expect('duration_minutes' in payload).toBe(false);
    expect(payload.due_time).toBe('14:00');
  });

  it('never sends duration_minutes without due_time, even if a length were somehow given', () => {
    const payload = mineAgendaTaskCreatePayload('A task', '2026-09-14', 'tok', '', 60);

    expect('due_time' in payload).toBe(false);
    expect('duration_minutes' in payload).toBe(false);
  });

  it('refuses an out-of-range length the same way TaskRequest would (min:5, max:1440)', () => {
    expect('duration_minutes' in mineAgendaTaskCreatePayload('A task', '2026-09-14', 'tok', '14:00', 4)).toBe(false);
    expect('duration_minutes' in mineAgendaTaskCreatePayload('A task', '2026-09-14', 'tok', '14:00', 1441)).toBe(false);
  });
});

describe('mineAgendaBlockCreatePayload — blockCreate(), ported for the composer\'s bare block', () => {
  it('sends title, block_date, start_time and duration_minutes — never due_time', () => {
    const payload = mineAgendaBlockCreatePayload('Deep work', '2026-09-14', 'tok', '09:00', 90);

    expect(payload).toEqual({
      title: 'Deep work',
      block_date: '2026-09-14',
      start_time: '09:00',
      duration_minutes: 90,
      client_token: 'tok',
    });
    expect('due_time' in payload).toBe(false);
  });

  it('sends duration_minutes even at its smallest — a block with no length is not a block', () => {
    const payload = mineAgendaBlockCreatePayload('Quick call', '2026-09-14', 'tok', '09:00', 5);

    expect(payload.duration_minutes).toBe(5);
  });

  it('omits client_token when empty', () => {
    const payload = mineAgendaBlockCreatePayload('Deep work', '2026-09-14', '', '09:00', 90);

    expect('client_token' in payload).toBe(false);
  });
});

describe('mineAgendaBlockPlacement — blockPlacement(), the replay-safe re-derivation', () => {
  it('draws from what the server actually stored, not what was asked', () => {
    const placed = mineAgendaBlockPlacement({ start_time: '09:05:00', duration_minutes: 45 }, 600, 60);

    expect(placed).toEqual({ start: 9 * 60 + 5, minutes: 45 });
  });

  it('falls back to the asked values for a queued write (no block at all)', () => {
    expect(mineAgendaBlockPlacement(null, 600, 60)).toEqual({ start: 600, minutes: 60 });
  });

  it('falls back to the asked start when the server\'s own field is unusable', () => {
    const placed = mineAgendaBlockPlacement({ start_time: 'garbage', duration_minutes: 45 }, 600, 60);

    expect(placed.start).toBe(600);
    expect(placed.minutes).toBe(45);
  });

  it('falls back to the asked minutes when the server\'s own duration is unusable', () => {
    const placed = mineAgendaBlockPlacement({ start_time: '09:05:00', duration_minutes: 0 }, 600, 60);

    expect(placed.start).toBe(9 * 60 + 5);
    expect(placed.minutes).toBe(60);
  });
});

describe('opening, moving and closing', () => {
  it('opens with an empty title, drawn at sixty minutes with no chosen default', () => {
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));

    expect(result.current.draft).toEqual({ day: '2026-09-14', start: 600, minutes: 60, title: '', description: '', picked: false, priority: null, spaceId: null, extras: NO_EXTRAS, busy: false, focusToken: 0 , notice: null, added: 0 });
  });

  it('draws at the reader\'s own chosen default when there is one', () => {
    const { result } = setUp({ newTaskMinutes: 90 });

    act(() => result.current.openComposer('2026-09-14', 600));

    expect(result.current.draft?.minutes).toBe(90);
  });

  it('clamps the drawn length so it never runs past midnight', () => {
    const { result } = setUp({ newTaskMinutes: 90 });

    act(() => result.current.openComposer('2026-09-14', 1430));

    expect(result.current.draft?.minutes).toBe(10);
  });

  it('a press elsewhere while one is already open MOVES it — never a second composer', () => {
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.onChangeTitle('Half typed'));
    act(() => result.current.openComposer('2026-09-14', 660));

    expect(result.current.draft?.title).toBe('Half typed');
    expect(result.current.draft?.start).toBe(660);
    expect(result.current.draft?.focusToken).toBe(1);
  });

  it('a press on a DIFFERENT day also moves the same composer THERE — the glitch agenda.js has, fixed here (see this file\'s own top docblock)', () => {
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.onChangeTitle('Half typed'));
    act(() => result.current.openComposer('2026-09-15', 120));

    expect(result.current.draft?.day).toBe('2026-09-15');
    expect(result.current.draft?.start).toBe(120);
    expect(result.current.draft?.title).toBe('Half typed');
  });

  it('closeComposer clears the draft', () => {
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.closeComposer());

    expect(result.current.draft).toBeNull();
  });

  it('refuses to open, with no draft, when there is no block toggle and no writable task endpoint', () => {
    const { result } = setUp({ timeBlocks: false, pageSpaceId: null });

    act(() => result.current.openComposer('2026-09-14', 600));

    expect(result.current.draft).toBeNull();
    expect(flash).toHaveBeenCalledWith('no_writable_space', 'danger');
  });

  it('a chip default with no page space is a writable endpoint; none at all is not (the open-time refusal is live)', () => {
    const named = setUp({ timeBlocks: false, pageSpaceId: null, defaultSpaceId: () => '7' });

    act(() => named.result.current.openComposer('2026-09-14', 600));
    expect(named.result.current.draft).not.toBeNull();

    flash.mockReset();
    const nothing = setUp({ timeBlocks: false, pageSpaceId: null, defaultSpaceId: () => null });

    act(() => nothing.result.current.openComposer('2026-09-14', 600));
    expect(nothing.result.current.draft).toBeNull();
    expect(flash).toHaveBeenCalledWith('no_writable_space', 'danger');
  });

  it('opens fine with no writable task endpoint as long as the block path exists', () => {
    const { result } = setUp({ timeBlocks: true, pageSpaceId: null });

    act(() => result.current.openComposer('2026-09-14', 600));

    expect(result.current.draft).not.toBeNull();
  });
});

describe('mode', () => {
  it('defaults to task', () => {
    const { result } = setUp();

    expect(result.current.mode).toBe('task');
  });

  it('switches to block when the wire offers the block path', () => {
    const { result } = setUp({ timeBlocks: true });

    act(() => result.current.onChangeMode('block'));

    expect(result.current.mode).toBe('block');
  });

  it('refuses to switch to block when the wire draws no toggle at all', () => {
    const { result } = setUp({ timeBlocks: false });

    act(() => result.current.onChangeMode('block'));

    expect(result.current.mode).toBe('task');
  });

  it('snaps a stale block mode back to task the moment timeBlocks turns false underneath it', () => {
    const { result, rerender } = setUp({ timeBlocks: true });

    act(() => result.current.onChangeMode('block'));
    expect(result.current.mode).toBe('block');

    rerender({ timeBlocks: false });

    expect(result.current.mode).toBe('task');
  });

  /**
   * ⚠️ FIX-REVIEW D3 — THE CARET, WHICH THE FIRST PORT LEFT ON THE BUTTON.
   * `agenda.js:4444` ends the mode button's own click handler with
   * `input.focus()`. Without it, block mode was selectable and then not
   * typable: measured side by side on the two running pages, Blade's
   * `document.activeElement` after the press is the `INPUT` and typing `K`
   * gives `"K"`, while React's was `BUTTON[data-compose-mode]` and the field
   * stayed empty — so Enter found an empty title and closed the box having
   * made nothing.
   *
   * This hook owns no DOM (see its own top docblock), so the focus is the
   * `focusToken` bump the composer remounts-and-refocuses on — the same
   * handle a press that MOVES an open composer already uses.
   */
  it('a mode press puts the caret back in the field — focusToken bumped, and nothing else about the draft touched', () => {
    const { result } = setUp({ timeBlocks: true });

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.onChangeTitle('Half typed'));
    act(() => result.current.onChangeMode('block'));

    expect(result.current.mode).toBe('block');
    expect(result.current.draft).toEqual({ day: '2026-09-14', start: 600, minutes: 60, title: 'Half typed', description: '', picked: false, priority: null, spaceId: null, extras: NO_EXTRAS, busy: false, focusToken: 1 , notice: null, added: 0 });
  });

  it('a press on the mode ALREADY in force focuses the field too — vanilla focuses on every press, never comparing first', () => {
    const { result } = setUp({ timeBlocks: true });

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.onChangeMode('task'));

    expect(result.current.mode).toBe('task');
    expect(result.current.draft?.focusToken).toBe(1);
  });

  it('a REFUSED block press moves no caret either — the gate returns before the mode and before the focus', () => {
    const { result } = setUp({ timeBlocks: false });

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.onChangeMode('block'));

    expect(result.current.mode).toBe('task');
    expect(result.current.draft?.focusToken).toBe(0);
  });

  it('a mode press with no composer open changes the mode and creates no draft to focus', () => {
    const { result } = setUp({ timeBlocks: true });

    act(() => result.current.onChangeMode('block'));

    expect(result.current.mode).toBe('block');
    expect(result.current.draft).toBeNull();
  });
});

describe('the ghost slot', () => {
  it('shows at the pointer\'s minute, drawn the same way the composer itself would be', () => {
    const { result } = setUp({ newTaskMinutes: 30 });

    act(() => result.current.showGhost({ pointerType: 'mouse', day: '2026-09-14', start: 600 }));

    expect(result.current.ghost).toEqual({ day: '2026-09-14', start: 600, minutes: 30 });
  });

  it('is mouse-only — a touch pointer never shows one', () => {
    const { result } = setUp();

    act(() => result.current.showGhost({ pointerType: 'touch', day: '2026-09-14', start: 600 }));

    expect(result.current.ghost).toBeNull();
  });

  it('is suppressed while a composer is already open', () => {
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.showGhost({ pointerType: 'mouse', day: '2026-09-14', start: 660 }));

    expect(result.current.ghost).toBeNull();
  });

  it('hideGhost clears it', () => {
    const { result } = setUp();

    act(() => result.current.showGhost({ pointerType: 'mouse', day: '2026-09-14', start: 600 }));
    act(() => result.current.hideGhost());

    expect(result.current.ghost).toBeNull();
  });

  it('opening a composer hides any ghost already showing', () => {
    const { result } = setUp();

    act(() => result.current.showGhost({ pointerType: 'mouse', day: '2026-09-14', start: 600 }));
    act(() => result.current.openComposer('2026-09-14', 600));

    expect(result.current.ghost).toBeNull();
  });
});

describe('submit — the task path', () => {
  it('does nothing when no composer is open', async () => {
    const { result } = setUp();

    await act(async () => result.current.submit('A task'));

    expect(post).not.toHaveBeenCalled();
  });

  it('closes rather than posting for a blank title', async () => {
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));
    await act(async () => result.current.submit('   '));

    expect(post).not.toHaveBeenCalled();
    expect(result.current.draft).toBeNull();
  });

  it('posts to the resolved endpoint with the full body and the offline header', async () => {
    post.mockResolvedValueOnce(ok({ success: true, task_id: 91 }));
    const { result } = setUp({ pageSpaceId: 4 });

    act(() => result.current.openComposer('2026-09-14', 600));
    await act(async () => result.current.submit('Ship the report'));

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/spaces/4/items');
    // The card shows sixty minutes with no reader default, so sixty is what the task stores.
    expect(sentBody()).toEqual({
      title: 'Ship the report',
      due_date: '2026-09-14',
      due_time: '10:00',
      duration_minutes: 60,
      client_token: expect.any(String),
    });
    expect(post.mock.calls[0][2]).toEqual({ 'X-Offline-Queue': '1' });
  });

  it('includes duration_minutes when the reader has a chosen default', async () => {
    post.mockResolvedValueOnce(ok());
    const { result } = setUp({ newTaskMinutes: 45 });

    act(() => result.current.openComposer('2026-09-14', 600));
    await act(async () => result.current.submit('Ship the report'));

    expect(sentBody().duration_minutes).toBe(45);
  });

  it('refuses locally, without posting, when there is no space to resolve against', async () => {
    const { result } = setUp({ pageSpaceId: null, timeBlocks: true });

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.onChangeTitle('Ship the report'));
    await act(async () => result.current.submit('Ship the report'));

    expect(post).not.toHaveBeenCalled();
    // Said once, by the card's strip — not a toast as well.
    expect(result.current.draft?.notice).toMatchObject({ kind: 'error', text: 'save_failed' });
    expect(flash).not.toHaveBeenCalled();
    // Gives the input back — does not close, and keeps the title.
    expect(result.current.draft).toEqual({ day: '2026-09-14', start: 600, minutes: 60, title: 'Ship the report', description: '', picked: false, priority: null, spaceId: null, extras: NO_EXTRAS, busy: false, focusToken: 0 , notice: { kind: 'error', text: 'save_failed', count: 0 }, added: 0 });
  });

  it('reports the created task with the drawn minutes, not what was actually stored', async () => {
    post.mockResolvedValueOnce(ok({ success: true, task_id: 91 }));
    const { result, onTaskCreated } = setUp({ newTaskMinutes: 45 });

    act(() => result.current.openComposer('2026-09-14', 600));
    await act(async () => result.current.submit('Ship the report'));

    const reported = onTaskCreated.mock.calls[0][0] as MineAgendaCreatedTask;

    expect(reported).toEqual({ day: '2026-09-14', start: 600, minutes: 45, taskId: 91, clientToken: expect.any(String), title: 'Ship the report' });
  });

  it('walks on to the next slot after a successful create', async () => {
    post.mockResolvedValueOnce(ok());
    const { result } = setUp({ newTaskMinutes: 60 });

    act(() => result.current.openComposer('2026-09-14', 600));
    await act(async () => result.current.submit('Ship the report'));

    expect(result.current.draft).toEqual({ day: '2026-09-14', start: 660, minutes: 60, title: '', description: '', picked: false, priority: null, spaceId: null, extras: NO_EXTRAS, busy: false, focusToken: 1 , notice: { kind: 'task', text: 'Ship the report', start: 600, count: 1 }, added: 1 });
  });

  it('closes once the next slot has walked off the drawn grid', async () => {
    post.mockResolvedValueOnce(ok());
    const { result, getComposeWindow } = setUp({ newTaskMinutes: 60 });
    getComposeWindow.mockReturnValue({ windowStart: 0, windowEnd: 700 });

    act(() => result.current.openComposer('2026-09-14', 600));
    await act(async () => result.current.submit('Ship the report'));

    expect(result.current.draft).toBeNull();
  });

  it('a QUEUED create reports taskId: null but still keys the chip by clientToken, and walks on', async () => {
    post.mockResolvedValueOnce(queued());
    const { result, onTaskCreated } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));
    await act(async () => result.current.submit('Offline task'));

    const reported = onTaskCreated.mock.calls[0][0] as MineAgendaCreatedTask;

    expect(reported.taskId).toBeNull();
    expect(reported.clientToken.length).toBeGreaterThan(0);
    expect(result.current.draft?.busy).toBe(false);
    expect(result.current.draft?.title).toBe('');
  });

  it('a refused create re-enables the box, keeps what was typed, and flashes the server\'s own message', async () => {
    post.mockResolvedValueOnce(refused('That title is too long.'));
    const { result, onTaskCreated } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.onChangeTitle('Ship the report'));
    await act(async () => result.current.submit('Ship the report'));

    expect(onTaskCreated).not.toHaveBeenCalled();
    expect(result.current.draft).toEqual({ day: '2026-09-14', start: 600, minutes: 60, title: 'Ship the report', description: '', picked: false, priority: null, spaceId: null, extras: NO_EXTRAS, busy: false, focusToken: 0 , notice: { kind: 'error', text: 'That title is too long.', count: 0 }, added: 0 });
    // Said once, by the card's strip — not a toast as well.
    expect(result.current.draft?.notice).toMatchObject({ kind: 'error', text: 'That title is too long.' });
    expect(flash).not.toHaveBeenCalled();
  });

  it('falls back to the translated save_failed when the server names no error', async () => {
    post.mockResolvedValueOnce(refused(null));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));
    await act(async () => result.current.submit('Ship the report'));

    // Said once, by the card's strip — not a toast as well.
    expect(result.current.draft?.notice).toMatchObject({ kind: 'error', text: 'save_failed' });
    expect(flash).not.toHaveBeenCalled();
  });

  it('retries a refused attempt with the SAME token', async () => {
    post.mockResolvedValueOnce(refused('Try again'));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));
    await act(async () => result.current.submit('Ship the report'));

    const firstToken = sentBody(0).client_token;

    post.mockResolvedValueOnce(ok());
    await act(async () => result.current.submit('Ship the report'));

    expect(sentBody(1).client_token).toBe(firstToken);
  });

  it('mints a NEW token once the title has changed after a refusal', async () => {
    post.mockResolvedValueOnce(refused('Try again'));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));
    await act(async () => result.current.submit('Ship the report'));

    const firstToken = sentBody(0).client_token;

    post.mockResolvedValueOnce(ok());
    await act(async () => result.current.submit('Ship the updated report'));

    expect(sentBody(1).client_token).not.toBe(firstToken);
  });

  it('a composer moved elsewhere while the request is in flight keeps its new position — the request does not overwrite it', async () => {
    let resolvePost: (value: ReturnType<typeof ok>) => void = () => {};
    post.mockReturnValueOnce(
      new Promise((resolve) => {
        resolvePost = resolve;
      })
    );
    const { result, onTaskCreated } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.submit('Ship the report'));
    expect(result.current.draft?.busy).toBe(true);

    // The reader presses a bare hour on a different day while the request for
    // Monday 10:00 is still in flight — `openComposer()`'s own move branch
    // carries `busy` over rather than resetting it (see this file's own top
    // docblock), matching the one shared input vanilla itself has.
    act(() => result.current.openComposer('2026-09-15', 120));
    expect(result.current.draft?.day).toBe('2026-09-15');
    expect(result.current.draft?.start).toBe(120);
    expect(result.current.draft?.busy).toBe(true);

    await act(async () => {
      resolvePost(ok({ success: true, task_id: 91 }));
      // Flush the microtask queue far enough for the mocked post()'s own
      // `.then()` chain to run.
      await Promise.resolve();
      await Promise.resolve();
    });

    // The original request still reports what IT made, against ITS own day —
    // never silently redirected to wherever the box has since moved.
    const reported = onTaskCreated.mock.calls[0][0] as MineAgendaCreatedTask;
    expect(reported.day).toBe('2026-09-14');
    expect(reported.start).toBe(600);

    // And the moved composer's OWN position is left alone — no walk-on
    // applied to a slot this request was never asked about — but it is no
    // longer busy, since nothing else could have been in flight for it.
    expect(result.current.draft?.day).toBe('2026-09-15');
    expect(result.current.draft?.start).toBe(120);
    expect(result.current.draft?.busy).toBe(false);
    // The field remounts empty: a moved box would otherwise keep the old title as its `defaultValue`.
    expect(result.current.draft?.title).toBe('');
    expect(result.current.draft?.focusToken).toBe(2);
  });

  it.each([
    ['the space', (r: ReturnType<typeof setUp>['result']) => r.current.onChangeSpace('9')],
    ['a section', (r: ReturnType<typeof setUp>['result']) => r.current.onChangeExtras({ sectionId: '12' })],
    ['the labels', (r: ReturnType<typeof setUp>['result']) => r.current.onChangeExtras({ labelIds: ['3'] })],
    ['the description', (r: ReturnType<typeof setUp>['result']) => r.current.onChangeDescription('More')],
    ['the repeat rule', (r: ReturnType<typeof setUp>['result']) => r.current.onChangeExtras({ repeat: 'daily' })],
    ['the length', (r: ReturnType<typeof setUp>['result']) => r.current.onChangeMinutes(30)],
  ])('a retry after a refusal with %s changed is another create — a new token', async (_what, change) => {
    post.mockResolvedValueOnce(refused('Try again'));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));
    await act(async () => result.current.submit('Ship the report'));
    act(() => change(result));
    post.mockResolvedValueOnce(ok());
    await act(async () => result.current.submit('Ship the report'));

    expect(sentBody(1).client_token).not.toBe(sentBody(0).client_token);
  });

  it('an untouched space chip files to the chip\'s default — the same value its fields were read from', async () => {
    post.mockResolvedValueOnce(ok());
    const { result } = setUp({ pageSpaceId: 4, defaultSpaceId: () => '9' });

    act(() => result.current.openComposer('2026-09-14', 600));
    await act(async () => result.current.submit('Ship the report'));

    expect(post.mock.calls[0][0]).toBe('/spaces/9/items');
  });

  it('a reader with no personal board: the chip\'s `personal` default files, where the page space would refuse', async () => {
    post.mockResolvedValueOnce(ok());
    const { result } = setUp({ pageSpaceId: null, defaultSpaceId: () => 'personal' });

    act(() => result.current.openComposer('2026-09-14', 600));
    await act(async () => result.current.submit('Ship the report'));

    expect(flash).not.toHaveBeenCalled();
    expect(post.mock.calls[0][0]).toBe('/personal/items');
    // Never queued: the command queue must name a space by id, and there is none yet.
    expect(post.mock.calls[0][2]).toBeUndefined();
  });

  it('a length chosen by hand stays chosen for the next slot', async () => {
    post.mockResolvedValue(ok());
    const { result } = setUp({ newTaskMinutes: 15 });

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.onChangeMinutes(45));
    await act(async () => result.current.submit('One'));

    expect(result.current.draft?.start).toBe(645);
    expect(result.current.draft?.minutes).toBe(45);

    await act(async () => result.current.submit('Two'));
    expect(sentBody(1).duration_minutes).toBe(45);
  });
});

describe('submit — the block path', () => {
  it('posts to /blocks with the full body and the offline header', async () => {
    post.mockResolvedValueOnce(ok({ success: true, block: { id: 7, start_time: '09:00:00', duration_minutes: 60 } }));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 540));
    act(() => result.current.onChangeMode('block'));
    await act(async () => result.current.submit('Deep work'));

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/blocks');
    expect(sentBody()).toEqual({
      title: 'Deep work',
      block_date: '2026-09-14',
      start_time: '09:00',
      duration_minutes: 60,
      client_token: expect.any(String),
    });
    expect(post.mock.calls[0][2]).toEqual({ 'X-Offline-Queue': '1' });
  });

  it('never sends due_time on the block path', async () => {
    post.mockResolvedValueOnce(ok({ success: true, block: { id: 7 } }));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 540));
    act(() => result.current.onChangeMode('block'));
    await act(async () => result.current.submit('Deep work'));

    expect('due_time' in sentBody()).toBe(false);
  });

  it('never reaches /blocks when the wire offers no block path — the toggle itself refuses first', async () => {
    // submitBlock() carries its own `!timeBlocks` belt-and-braces check (a
    // write this consequential gets one even though nothing today can call
    // it with timeBlocks false — see this file's own comment there), but
    // BOTH onChangeMode()'s guard and the mode-reset effect above already
    // keep `mode` from ever being 'block' while this is false, and
    // React Testing Library's act() flushes that effect to completion before
    // any assertion can run — so the only avenue this test CAN exercise
    // end-to-end is the toggle's own refusal, confirmed here to still route
    // an Enter press to the task endpoint rather than silently doing nothing.
    post.mockResolvedValueOnce(ok());
    const { result } = setUp({ timeBlocks: false });

    act(() => result.current.openComposer('2026-09-14', 540));
    act(() => result.current.onChangeMode('block'));
    expect(result.current.mode).toBe('task');

    await act(async () => result.current.submit('Deep work'));

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).not.toBe('/blocks');
  });

  it('reports the block the server actually stored, via blockPlacement, not what was asked', async () => {
    post.mockResolvedValueOnce(ok({ success: true, block: { id: 7, start_time: '09:05:00', duration_minutes: 45 } }));
    const { result, onBlockCreated } = setUp();

    act(() => result.current.openComposer('2026-09-14', 540));
    act(() => result.current.onChangeMode('block'));
    await act(async () => result.current.submit('Deep work'));

    const reported = onBlockCreated.mock.calls[0][0] as MineAgendaCreatedBlock;

    expect(reported).toEqual({
      day: '2026-09-14',
      start: 9 * 60 + 5,
      minutes: 45,
      blockId: 7,
      clientToken: expect.any(String),
      title: 'Deep work',
    });
  });

  it('walks on to the next slot after a successful block create', async () => {
    post.mockResolvedValueOnce(ok({ success: true, block: { id: 7, start_time: '09:00:00', duration_minutes: 60 } }));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 540));
    act(() => result.current.onChangeMode('block'));
    await act(async () => result.current.submit('Deep work'));

    // ⚠️ `focusToken: 2`, NOT 1 — TWO focuses happened here, and both are
    // vanilla's: `agenda.js:4444` puts the caret back in the field on the
    // mode press (fix-review D3), and the walk-on to the next slot bumps it
    // again. The task path's own twin above still reads 1, having pressed no
    // mode button.
    expect(result.current.draft).toEqual({ day: '2026-09-14', start: 600, minutes: 60, title: '', description: '', picked: false, priority: null, spaceId: null, extras: NO_EXTRAS, busy: false, focusToken: 2 , notice: { kind: 'block', text: 'Deep work', start: 540, count: 1 }, added: 1 });
  });

  it('a QUEUED block create reports blockId: null and falls back to the asked placement', async () => {
    post.mockResolvedValueOnce(queued());
    const { result, onBlockCreated } = setUp();

    act(() => result.current.openComposer('2026-09-14', 540));
    act(() => result.current.onChangeMode('block'));
    await act(async () => result.current.submit('Offline block'));

    const reported = onBlockCreated.mock.calls[0][0] as MineAgendaCreatedBlock;

    expect(reported.blockId).toBeNull();
    expect(reported.start).toBe(540);
    expect(reported.minutes).toBe(60);
    expect(result.current.draft?.busy).toBe(false);
  });

  it('a refused block create re-enables the box, keeps the title, and flashes the service\'s own sentence', async () => {
    post.mockResolvedValueOnce(refused('A time block cannot cross midnight.'));
    const { result, onBlockCreated } = setUp();

    act(() => result.current.openComposer('2026-09-14', 540));
    act(() => result.current.onChangeMode('block'));
    act(() => result.current.onChangeTitle('Deep work'));
    await act(async () => result.current.submit('Deep work'));

    expect(onBlockCreated).not.toHaveBeenCalled();
    expect(result.current.draft?.title).toBe('Deep work');
    expect(result.current.draft?.busy).toBe(false);
    // Said once, by the card's strip — not a toast as well.
    expect(result.current.draft?.notice).toMatchObject({ kind: 'error', text: 'A time block cannot cross midnight.' });
    expect(flash).not.toHaveBeenCalled();
  });

  it('holds a SEPARATE token from the task path — switching mode mid-failure does not spend the wrong one', async () => {
    post.mockResolvedValueOnce(refused('Try again'));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 540));
    act(() => result.current.onChangeMode('block'));
    await act(async () => result.current.submit('Same title'));

    const blockToken = sentBody(0).client_token;

    // Switch to task mode with the identical title and submit — vanilla's own
    // `heldBlock`/`held` split exists exactly so this does not reuse the
    // block attempt's token for an entirely different endpoint.
    act(() => result.current.onChangeMode('task'));
    post.mockResolvedValueOnce(ok());
    await act(async () => result.current.submit('Same title'));

    expect(sentBody(1).client_token).not.toBe(blockToken);
    expect(post.mock.calls[1][0]).not.toBe('/blocks');
  });
});

describe('the popover — description and a chosen length', () => {
  it('a task sends the trimmed description; an empty one sends none', async () => {
    post.mockResolvedValue(ok({ success: true, task_id: 1 }));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.onChangeDescription('  first\nsecond  '));
    await act(async () => result.current.submit('Ship'));

    expect(sentBody().description).toBe('first\nsecond');

    // The walk-on starts a clean draft.
    expect(result.current.draft?.description).toBe('');

    await act(async () => result.current.submit('Again'));
    expect('description' in sentBody(1)).toBe(false);
  });

  it('a block never sends the description, even when one was typed in task mode first', async () => {
    post.mockResolvedValueOnce(ok({ success: true, block: { id: 7 } }));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 540));
    act(() => result.current.onChangeDescription('notes'));
    act(() => result.current.onChangeMode('block'));
    await act(async () => result.current.submit('Deep work'));

    expect('description' in sentBody()).toBe(false);
    // Kept for a press back on Task.
    expect(result.current.draft?.description).toBe('notes');
  });

  it('a chosen length redraws the box and rides on the task even with no reader default', async () => {
    post.mockResolvedValueOnce(ok({ success: true, task_id: 1 }));
    const { result } = setUp({ newTaskMinutes: null });

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.onChangeMinutes(90));

    expect(result.current.draft?.minutes).toBe(90);

    await act(async () => result.current.submit('Ship'));

    expect(sentBody().duration_minutes).toBe(90);
  });

  it('a chosen length is clamped to midnight, and the choice is forgotten when the box moves', () => {
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 1400));
    act(() => result.current.onChangeMinutes(240));
    expect(result.current.draft?.minutes).toBe(40);

    act(() => result.current.openComposer('2026-09-14', 600));
    expect(result.current.draft?.picked).toBe(false);
    expect(result.current.draft?.minutes).toBe(60);
  });

  it('a block sends the chosen length', async () => {
    post.mockResolvedValueOnce(ok({ success: true, block: { id: 7 } }));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 540));
    act(() => result.current.onChangeMode('block'));
    act(() => result.current.onChangeMinutes(30));
    await act(async () => result.current.submit('Deep work'));

    expect(sentBody().duration_minutes).toBe(30);
  });
});

describe('the popover — priority and space', () => {
  it('a task sends the chosen priority; none sends no key', async () => {
    post.mockResolvedValue(ok({ success: true, task_id: 1 }));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.onChangePriority('urgent'));
    await act(async () => result.current.submit('Ship'));

    expect(sentBody().priority).toBe('urgent');
    // The walk-on clears the rank for the next task.
    expect(result.current.draft?.priority).toBeNull();

    await act(async () => result.current.submit('Again'));
    expect('priority' in sentBody(1)).toBe(false);
  });

  it('a picked space posts to THAT space, and stays picked for the next task', async () => {
    post.mockResolvedValue(ok({ success: true, task_id: 1 }));
    const { result } = setUp({ pageSpaceId: 4 });

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.onChangeSpace('9'));
    await act(async () => result.current.submit('Ship'));

    expect(post.mock.calls[0][0]).toBe('/spaces/9/items');
    expect(result.current.draft?.spaceId).toBe('9');
  });

  it('a personal space that does not exist yet posts to /personal/items', async () => {
    post.mockResolvedValueOnce(ok({ success: true, task_id: 1 }));
    const { result } = setUp({ pageSpaceId: 4 });

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.onChangeSpace('personal'));
    await act(async () => result.current.submit('Ship'));

    expect(post.mock.calls[0][0]).toBe('/personal/items');
  });

  it('no pick keeps the page default', async () => {
    post.mockResolvedValueOnce(ok({ success: true, task_id: 1 }));
    const { result } = setUp({ pageSpaceId: 4 });

    act(() => result.current.openComposer('2026-09-14', 600));
    await act(async () => result.current.submit('Ship'));

    expect(post.mock.calls[0][0]).toBe('/spaces/4/items');
  });

  it('a block ignores both: no priority key, and it still posts to /blocks', async () => {
    post.mockResolvedValueOnce(ok({ success: true, block: { id: 7 } }));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 540));
    act(() => result.current.onChangePriority('high'));
    act(() => result.current.onChangeSpace('9'));
    act(() => result.current.onChangeMode('block'));
    await act(async () => result.current.submit('Deep work'));

    expect(post.mock.calls[0][0]).toBe('/blocks');
    expect('priority' in sentBody()).toBe(false);
    expect('space_id' in sentBody()).toBe(false);
  });
});

describe("the `+` menu's fields", () => {
  const fields = { sectionId: '12', labelIds: ['3', '5'], assigneeId: '8', repeat: 'weekdays' };

  it('the task payload carries section, labels, assignee and repeat exactly as the modal writes them', () => {
    expect(mineAgendaTaskCreatePayload('Ship', '2026-09-14', 'tok', '10:00', 60, '', null, { ...NO_EXTRAS, ...fields })).toEqual({
      title: 'Ship',
      due_date: '2026-09-14',
      due_time: '10:00',
      duration_minutes: 60,
      client_token: 'tok',
      section_id: 12,
      label_ids: [3, 5],
      assigned_to: 8,
      repeat: { frequency: 'weekly', interval: 1, weekdays: '1,2,3,4,5' },
    });
  });

  it('a plain repeat is frequency and interval alone, and no extras adds no keys', () => {
    expect(mineAgendaTaskCreatePayload('Ship', '2026-09-14', 'tok', '', 0, '', null, { ...NO_EXTRAS, repeat: 'monthly' })).toEqual({
      title: 'Ship',
      due_date: '2026-09-14',
      client_token: 'tok',
      repeat: { frequency: 'monthly', interval: 1 },
    });
    expect(mineAgendaTaskCreatePayload('Ship', '2026-09-14', 'tok', '', 0)).toEqual({ title: 'Ship', due_date: '2026-09-14', client_token: 'tok' });
  });

  it('a task post sends them, and every one is reset with the description after the create', async () => {
    post.mockResolvedValueOnce(ok({ success: true, task_id: 91 }));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.onChangeExtras(fields));
    await act(async () => result.current.submit('Ship the report'));

    expect(sentBody()).toMatchObject({ section_id: 12, label_ids: [3, 5], assigned_to: 8, repeat: { frequency: 'weekly', interval: 1, weekdays: '1,2,3,4,5' } });
    expect(result.current.draft?.extras).toEqual(NO_EXTRAS);
  });

  it('a refused create keeps every field so a second press is the same attempt', async () => {
    post.mockResolvedValueOnce(refused('No'));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.onChangeExtras(fields));
    await act(async () => result.current.submit('Ship the report'));

    expect(result.current.draft?.extras).toMatchObject(fields);
  });

  it('a block never sends them, in the body or as files, and keeps them for a task', async () => {
    post.mockResolvedValueOnce(ok({ success: true, block: { id: 5 } }));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.onChangeMode('block'));
    act(() => result.current.onChangeExtras({ ...fields, files: [{ key: 'f1', name: 'a.txt' }] }));
    await act(async () => result.current.submit('Focus'));

    expect(post.mock.calls[0][0]).toBe('/blocks');
    expect(sentBody()).toEqual({ title: 'Focus', block_date: '2026-09-14', start_time: '10:00', duration_minutes: 60, client_token: expect.any(String) });
    expect(attachHeldFiles).not.toHaveBeenCalled();
    expect(result.current.draft?.extras).toEqual({ ...NO_EXTRAS, ...fields, files: [{ key: 'f1', name: 'a.txt' }] });
  });

  it('changing the space clears section and labels, and keeps the assignee (the fields hook checks it), the repeat rule and the files', () => {
    const { result } = setUp();
    const files = [{ key: 'f1', name: 'a.txt' }];

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.onChangeExtras({ ...fields, files }));
    act(() => result.current.onChangeSpace('9'));

    expect(result.current.draft?.extras).toEqual({ sectionId: null, labelIds: [], assigneeId: '8', repeat: 'weekdays', files });
    expect(result.current.draft?.spaceId).toBe('9');
  });

  it('files ride after the create with its id — or with null when it was only queued', async () => {
    const files = [{ key: 'f1', name: 'a.txt' }];

    post.mockResolvedValueOnce(ok({ success: true, task_id: 91 }));
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.onChangeExtras({ files }));
    await act(async () => result.current.submit('Ship the report'));

    expect(attachHeldFiles).toHaveBeenCalledWith(91, files);

    post.mockResolvedValueOnce(queued());
    act(() => result.current.onChangeExtras({ files }));
    await act(async () => result.current.submit('Ship again'));

    expect(attachHeldFiles).toHaveBeenLastCalledWith(null, files);
  });
});

describe('a refusal belongs to the card that asked', () => {
  const later = (): { promise: Promise<ReturnType<typeof refused>>; answer: (error: string) => void } => {
    let answer: (error: string) => void = () => {};
    const promise = new Promise<ReturnType<typeof refused>>((resolve) => { answer = (error) => resolve(refused(error)); });

    return { promise, answer };
  };

  it('says nothing on a card moved to another slot meanwhile; the toast carries it', async () => {
    const { promise, answer } = later();
    post.mockReturnValueOnce(promise);
    const { result } = setUp();

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.submit('Ship the report'));
    act(() => result.current.openComposer('2026-09-15', 720));
    await act(async () => { answer('Too late'); });

    expect(result.current.draft).toMatchObject({ day: '2026-09-15', start: 720, notice: null, busy: false });
    expect(flash).toHaveBeenCalledWith('Too late', 'danger');
  });

  it('a block refusal is scoped the same way, and an unmounted host still says it', async () => {
    const { promise, answer } = later();
    post.mockReturnValueOnce(promise);
    const onTaskCreated = vi.fn();
    const view = renderHook(() => useMineAgendaCompose({ pageSpaceId: 4, newTaskMinutes: null, timeBlocks: true, getComposeWindow: () => WHOLE_DAY, onTaskCreated, onBlockCreated: vi.fn() }));

    act(() => view.result.current.openComposer('2026-09-14', 600));
    act(() => view.result.current.onChangeMode('block'));
    act(() => view.result.current.submit('Focus'));
    view.unmount();
    await act(async () => { answer('Overlaps'); });

    expect(flash).toHaveBeenCalledWith('Overlaps', 'danger');
  });
});

describe('the walk-on brings its slot into view first', () => {
  it('calls revealSlot with the NEXT slot on a create that walks on, and not on one that closes', async () => {
    const revealSlot = vi.fn();
    post.mockResolvedValue(ok());
    const { result, getComposeWindow } = setUp({ newTaskMinutes: 60, revealSlot });

    act(() => result.current.openComposer('2026-09-14', 600));
    await act(async () => result.current.submit('One'));
    expect(revealSlot).toHaveBeenCalledExactlyOnceWith('2026-09-14', 660, 60);

    revealSlot.mockReset();
    getComposeWindow.mockReturnValue({ windowStart: 0, windowEnd: 700 });
    await act(async () => result.current.submit('Two'));
    expect(revealSlot).not.toHaveBeenCalled();
  });

  it('is not asked for a card that was moved while the create was in flight', async () => {
    const revealSlot = vi.fn();
    let done: (value: ReturnType<typeof ok>) => void = () => {};
    post.mockReturnValueOnce(new Promise((resolve) => { done = resolve; }));
    const { result } = setUp({ newTaskMinutes: 60, revealSlot });

    act(() => result.current.openComposer('2026-09-14', 600));
    act(() => result.current.submit('One'));
    act(() => result.current.openComposer('2026-09-14', 900));
    await act(async () => { done(ok()); });

    expect(revealSlot).not.toHaveBeenCalled();
  });
});
