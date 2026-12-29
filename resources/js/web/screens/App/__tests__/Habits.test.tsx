/**
 * The bits of the Habits screen the server cannot decide, and the ones the
 * three existing `ui/app` vitest files (`HabitsView`, `Meter`, …) cannot see
 * at all because they never mount the container: every write goes through
 * `post()` from `../../write`, with the exact URL and payload the endpoint
 * expects; the busy-guard that keeps a row from firing a second request while
 * one is in flight, and that it releases the row again whether the request
 * succeeded or was refused; and the optimistic `statusOverrides` entry a
 * check-in/adjust leaves behind — set only once the server has actually
 * answered, never guessed ahead of it, and never left holding a stale number
 * when a later request fails.
 *
 * ⚠️ `HabitsView` IS MOCKED, DELIBERATELY — the same reason
 * `SpaceSettings.test.tsx` mocks `SpaceSettingsView`: `resources/js/ui/app/
 * HabitsView.tsx` has its own test file and is moving under a different batch
 * as this one is written. The stand-in below exposes every callback this file
 * needs as a button reading from `captured.current` at CLICK TIME, so each
 * click always sees the container's latest render — exactly what a real
 * `<button onClick>` re-rendered by React would do — while a couple of tests
 * grab `captured.current.onAdjustToday` once, ahead of time, to call the very
 * same closure twice with no render in between, deliberately reproducing what
 * two near-simultaneous presses (a double-tap, two controls on one row) would
 * do to a container that reads `busyIds` from a stale closure.
 *
 * ⚠️ COMMIT `277b9f08` ("auto-count stepper and collapsed row details") IS
 * WHY `onAdjustToday`/`postStatus` GET THEIR OWN SECTION. Before it, a second
 * tap on an auto-count habit's day cell undid the first instead of adding a
 * second unit, because one handler read "any progress present" as "kept" and
 * toggled it off. The −/+ stepper this file drives is the fix; the tests
 * below pin the ARITHMETIC that fix promised (successive taps land on the
 * right total) as well as the network mechanics no view-level test can see.
 *
 * ⚠️ LABELS ARE OPAQUE. `HabitsLabels` is mid-migration (optional → required)
 * in the very files this batch may not touch, so `LABELS` below carries only
 * the fields the container itself branches on — `saveFailed` (`result.error
 * ?? labels.saveFailed`) and, since the day-aware note save below, `
 * noteDayRefused` (the same fallback for a PAST day) — and nothing else. No
 * test here asserts a label's TEXT beyond that fallback wiring.
 *
 * ⚠️ `onRestore` AND `onReorder` HAVE NO BUSY-GUARD IN `Habits.tsx` — no
 * `busyIds` check, no `setBusyIds` call, unlike every other write in this
 * file. That is read straight off the source, not asserted as a defect here:
 * neither behaviour was on this batch's list, so only their request shape is
 * pinned below.
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { visit } = vi.hoisted(() => ({ visit: vi.fn() }));

// `usePage().props.reader.region` — plan §5. `24h`/Monday, which reproduces
// every existing expectation in this file unchanged.
vi.mock('@inertiajs/react', () => ({
  router: { visit },
  usePage: () => ({ props: { reader: { region: { weekStart: 1, clock: '24h' } } } }),
}));

const { post } = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock('../../../write', () => ({ post }));

const { flash, flashSay, dismissFlash, setFlashActionBusy } = vi.hoisted(() => ({
  flash: vi.fn(),
  // Returns a stable id every test can assert `dismissFlash` was called
  // with — `mockClear()` in `beforeEach` drops call history, not this
  // implementation. Typed to match the real `flashSay`'s own signature so
  // `.mock.calls[0]` gives back a typed `action`, not an untyped `never[]`.
  flashSay: vi.fn(
    (_message: string, _status?: string, _action?: { label: string; onPress: () => void }): number => 1,
  ),
  dismissFlash: vi.fn(),
  // `onDeleteNote`'s Undo action imports this real seam; left
  // unmocked, the import would resolve `undefined` and every Undo press in
  // this file would throw the moment it tried to call it.
  setFlashActionBusy: vi.fn(),
}));

vi.mock('../../../seams', () => ({ flash, flashSay, dismissFlash, setFlashActionBusy }));

/** Only the members this file's stub and assertions actually touch — see the docblock on why this is not `HabitsViewProps`. */
interface CapturedHabitsViewProps {
  habits: HabitRowLike[];
  busyIds?: readonly number[];
  sheetOpen: boolean;
  editingId: number | null;
  noteModalHabitId: number | null;
  noteModalDay?: string | null;
  statusOverrides?: Readonly<
    Record<
      number,
      {
        kept: boolean;
        amount?: number;
        balance: number;
        balanceLabel: string;
        streak: number;
        note?: string | null;
        countProgressLabel?: string | null;
        skipped?: boolean;
      }
    >
  >;
  onToggleToday: (habit: HabitRowLike) => void;
  onAdjustToday: (habit: HabitRowLike, delta: 1 | -1) => void;
  onSetAmount: (habit: HabitRowLike, amount: number) => void;
  onSkip?: (habit: HabitRowLike) => void;
  onPause?: (habit: HabitRowLike, until: string | null) => void;
  onResume?: (habit: HabitRowLike) => void;
  onRestore: (id: number) => void;
  onReorder: (habitIds: number[]) => void;
  onOpenCreate: () => void;
  onDraftPristineChange?: (pristine: boolean) => void;
  onOpenEdit: (habit: HabitRowLike) => void;
  onOpenPause: (habit: HabitRowLike) => void;
  onClosePause: () => void;
  onCloseSheet: () => void;
  onSave: () => void;
  onArchive: () => void;
  onSaveNote: (habit: HabitRowLike, note: string, day?: string) => void;
  onDeleteNote?: (habit: HabitRowLike, day?: string) => void;
  onOpenNote?: (habit: HabitRowLike, day?: string) => void;
}

const { captured } = vi.hoisted(() => ({ captured: { current: null as unknown } }));

vi.mock('@piju/ui/components/app/index', () => ({
  HabitsView: (props: Record<string, unknown>) => {
    captured.current = props;

    return (
      <div data-testid="habits-view-stub">
        <button
          type="button"
          data-testid="toggle-today"
          onClick={() => {
            const p = captured.current as CapturedHabitsViewProps;
            p.onToggleToday(p.habits[0]);
          }}
        />
        <button
          type="button"
          data-testid="adjust-up"
          onClick={() => {
            const p = captured.current as CapturedHabitsViewProps;
            p.onAdjustToday(p.habits[0], 1);
          }}
        />
        <button
          type="button"
          data-testid="adjust-down"
          onClick={() => {
            const p = captured.current as CapturedHabitsViewProps;
            p.onAdjustToday(p.habits[0], -1);
          }}
        />
        <button
          type="button"
          data-testid="set-amount-3"
          onClick={() => {
            const p = captured.current as CapturedHabitsViewProps;
            p.onSetAmount(p.habits[0], 3);
          }}
        />
        <button
          type="button"
          data-testid="skip"
          onClick={() => {
            const p = captured.current as CapturedHabitsViewProps;
            p.onSkip?.(p.habits[0]);
          }}
        />
        <button
          type="button"
          data-testid="pause"
          onClick={() => {
            const p = captured.current as CapturedHabitsViewProps;
            p.onPause?.(p.habits[0], '2026-09-20');
          }}
        />
        <button
          type="button"
          data-testid="resume"
          onClick={() => {
            const p = captured.current as CapturedHabitsViewProps;
            p.onResume?.(p.habits[0]);
          }}
        />
        <button
          type="button"
          data-testid="restore"
          onClick={() => {
            const p = captured.current as CapturedHabitsViewProps;
            p.onRestore(p.habits[0].id);
          }}
        />
        <button
          type="button"
          data-testid="reorder"
          onClick={() => {
            const p = captured.current as CapturedHabitsViewProps;
            p.onReorder([3, 1, 2]);
          }}
        />
        <button
          type="button"
          data-testid="open-create"
          onClick={() => {
            const p = captured.current as CapturedHabitsViewProps;
            p.onOpenCreate();
          }}
        />
        <button
          type="button"
          data-testid="dirty-draft"
          onClick={() => {
            const p = captured.current as CapturedHabitsViewProps;
            p.onDraftPristineChange?.(false);
          }}
        />
        <button
          type="button"
          data-testid="pristine-draft"
          onClick={() => {
            const p = captured.current as CapturedHabitsViewProps;
            p.onDraftPristineChange?.(true);
          }}
        />
        <button
          type="button"
          data-testid="close-sheet"
          onClick={() => {
            const p = captured.current as CapturedHabitsViewProps;
            p.onCloseSheet();
          }}
        />
        {/*
         * ⚠️ A STAND-IN FOR `RowMenu.tsx`'S OWN DOM SHAPE — `data-system-row-menu`
         * on the root, a `role="button"` trigger, `role="menuitem"` items — not
         * a re-implementation of its open/close behaviour (this stub never
         * hides the items), just enough structure for `overlayOpener()` in
         * `Habits.tsx` to walk from a focused item up to the durable trigger.
         * Finding 3's own tests focus an item directly (`item.focus()`) before
         * clicking it, reproducing the exact moment `RowMenu.tsx` calls
         * `item.onPress?.()`: AFTER `onClose()` is queued but BEFORE React's
         * batched re-render actually unmounts the item.
         */}
        <div data-testid="fake-row-menu" data-system-row-menu="">
          <button type="button" role="button" data-testid="fake-row-menu-trigger">
            ⋯
          </button>
          <button
            type="button"
            role="menuitem"
            data-testid="fake-row-menu-edit-item"
            onClick={() => {
              const p = captured.current as CapturedHabitsViewProps;
              p.onOpenEdit(p.habits[0]);
            }}
          />
          <button
            type="button"
            role="menuitem"
            data-testid="fake-row-menu-pause-item"
            onClick={() => {
              const p = captured.current as CapturedHabitsViewProps;
              p.onOpenPause(p.habits[0]);
            }}
          />
        </div>
      </div>
    );
  },
}));

import Habits from '../Habits';
import type { HabitRow, HabitsProps, HabitsUrls, HabitWeekDay } from '@piju/ui/components/app/index';

type HabitRowLike = HabitRow;

/** A `WriteResult`-shaped value, spelled locally so this file needs no import from the mocked `write.ts`. */
interface WriteResultLike {
  kind: 'ok' | 'refused' | 'queued';
  error?: string | null;
  body?: Record<string, unknown>;
}

function deferredResult(): { promise: Promise<WriteResultLike>; resolve: (value: WriteResultLike) => void } {
  let resolve!: (value: WriteResultLike) => void;
  const promise = new Promise<WriteResultLike>((res) => {
    resolve = res;
  });

  return { promise, resolve };
}

async function flush(): Promise<void> {
  await waitFor(() => Promise.resolve());
}

function weekDay(overrides: Partial<HabitWeekDay> = {}): HabitWeekDay {
  return {
    day: '2026-09-14',
    expected: true,
    kept: false,
    isToday: true,
    canToggle: true,
    ...overrides,
  };
}

/** An auto-count habit — the shape commit `277b9f08`'s stepper exists for. */
function countHabit(id: number, overrides: Partial<HabitRow> = {}): HabitRow {
  return {
    id,
    title: `Habit ${id}`,
    color: null,
    frequency: 'daily',
    schedule: { days: [1, 2, 3, 4, 5, 6, 7] },
    goalKind: 'count',
    goalTarget: 5,
    goalUnitName: 'reps',
    checkMode: 'auto',
    durationKind: 'forever',
    durationDays: null,
    startsOn: null,
    endsOn: null,
    reminders: [],
    streak: 0,
    streakLongest: 0,
    week: [weekDay()],
    month: [],
    todayAmount: 0,
    todayNote: null,
    todayMet: false,
    todaySkipped: false,
    countProgress: null,
    reward: { enabled: false, unit: 10, aim: null, target: null, balance: 0, balanceLabel: '€0', progress: null },
    quotes: [],
    ...overrides,
  };
}

/** A plain binary habit — for the day-cell "check in" path. */
function binaryHabit(id: number, overrides: Partial<HabitRow> = {}): HabitRow {
  return countHabit(id, {
    goalKind: 'binary',
    goalTarget: null,
    goalUnitName: null,
    checkMode: 'auto',
    ...overrides,
  });
}

const URLS: HabitsUrls = {
  store: '/habits',
  update: '/habits/__ID__',
  archive: '/habits/__ID__/archive',
  checkin: '/habits/__ID__/checkin',
  uncheck: '/habits/__ID__/uncheck',
  note: '/habits/__ID__/note',
  skip: '/habits/__ID__/skip',
  pause: '/habits/__ID__/pause',
  restore: '/habits/__ID__/restore',
  reorder: '/habits/reorder',
};

// ⚠️ OPAQUE ON PURPOSE — see the file's own docblock. `saveFailed` and
// `noteDayRefused` are the only two fields a container decision (a refusal's
// flash message) actually reads.
const LABELS = {
  saveFailed: 'Could not save that change.',
  noteDayRefused: 'That day has no check-in, so its note was not saved.',
  noteDeleted: 'Note deleted',
  noteUndo: 'Undo',
} as unknown as HabitsProps['labels'];

function renderHabits(habits: HabitRow[]) {
  return render(
    <Habits
      title="Habits"
      url="/habits"
      flash={null}
      appShell={true}
      bodyClass=""
      today="2026-09-14"
      habits={habits}
      urls={URLS}
      labels={LABELS}
    />,
  );
}

function capturedProps(): CapturedHabitsViewProps {
  return captured.current as CapturedHabitsViewProps;
}

beforeEach(() => {
  visit.mockClear();
  post.mockReset();
  flash.mockClear();
  flashSay.mockClear();
  dismissFlash.mockClear();
  setFlashActionBusy.mockClear();
  captured.current = null;

  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { ...window.location, href: '/habits', assign: vi.fn() },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('write endpoints — exact URL, and payload', () => {
  it('checks in through the day cell: POST to checkin with an empty body', () => {
    const habit = binaryHabit(1);

    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, kept: true, amount: 0, balance: 0, balanceLabel: '€0', streak: 1 },
    });

    renderHabits([habit]);

    fireEvent.click(screen.getByTestId('toggle-today'));

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/habits/1/checkin', {});
  });

  it('skips: POST to the skip endpoint with an empty body', () => {
    const habit = countHabit(2);

    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, skipped: true, kept: false, amount: 0, balance: 0, balanceLabel: '€0', streak: 0 },
    });

    renderHabits([habit]);

    fireEvent.click(screen.getByTestId('skip'));

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/habits/2/skip', {});
  });

  it('pauses: POST to the pause endpoint with paused_until, then reloads this same page', async () => {
    const habit = countHabit(3);

    post.mockResolvedValueOnce({ kind: 'ok', body: { success: true } });

    renderHabits([habit]);

    fireEvent.click(screen.getByTestId('pause'));

    expect(post).toHaveBeenCalledWith('/habits/3/pause', { paused_until: '2026-09-20' });

    await flush();

    expect(visit).toHaveBeenCalledWith('/habits', { replace: true });
  });

  it('resumes: POST to the same pause endpoint with paused_until null, then reloads', async () => {
    const habit = countHabit(4);

    post.mockResolvedValueOnce({ kind: 'ok', body: { success: true } });

    renderHabits([habit]);

    fireEvent.click(screen.getByTestId('resume'));

    expect(post).toHaveBeenCalledWith('/habits/4/pause', { paused_until: null });

    await flush();

    expect(visit).toHaveBeenCalledWith('/habits', { replace: true });
  });

  it('restores an archived habit: POST to the restore endpoint with an empty body, then reloads', async () => {
    const habit = countHabit(5);

    post.mockResolvedValueOnce({ kind: 'ok', body: { success: true } });

    renderHabits([habit]);

    fireEvent.click(screen.getByTestId('restore'));

    expect(post).toHaveBeenCalledWith('/habits/5/restore', {});

    await flush();

    expect(visit).toHaveBeenCalledWith('/habits', { replace: true });
  });

  it('reorders: POST to the reorder endpoint with the full habit_ids array, then reloads', async () => {
    const habit = countHabit(1);

    post.mockResolvedValueOnce({ kind: 'ok', body: { success: true } });

    renderHabits([habit]);

    fireEvent.click(screen.getByTestId('reorder'));

    expect(post).toHaveBeenCalledWith('/habits/reorder', { habit_ids: [3, 1, 2] });

    await flush();

    expect(visit).toHaveBeenCalledWith('/habits', { replace: true });
  });
});

describe('onAdjustToday / postStatus — the auto-count stepper commit 277b9f08 fixed', () => {
  it('serialises rapid ±1 taps: a second tap while the first is in flight fires no second request, and once it lands the total is correct', async () => {
    const habit = countHabit(1);
    const first = deferredResult();
    const second = deferredResult();

    post.mockImplementationOnce(() => first.promise);
    post.mockImplementationOnce(() => second.promise);

    renderHabits([habit]);

    fireEvent.click(screen.getByTestId('adjust-up'));

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenNthCalledWith(1, '/habits/1/checkin', {});
    expect(capturedProps().busyIds).toEqual([1]);

    // A second tap while the first is still unresolved must not reach `post` again.
    fireEvent.click(screen.getByTestId('adjust-up'));
    expect(post).toHaveBeenCalledTimes(1);

    first.resolve({
      kind: 'ok',
      body: { success: true, kept: false, amount: 1, balance: 0, balanceLabel: '€0', streak: 0 },
    });
    await flush();

    expect(capturedProps().busyIds).toEqual([]);
    expect(capturedProps().statusOverrides?.[1]).toMatchObject({ amount: 1, kept: false });

    // The guard is released now — a further tap must fire, and land on 2, not
    // be clobbered back to 1 or repeat the first request's stale numbers.
    fireEvent.click(screen.getByTestId('adjust-up'));
    expect(post).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenNthCalledWith(2, '/habits/1/checkin', {});

    second.resolve({
      kind: 'ok',
      body: { success: true, kept: false, amount: 2, balance: 0, balanceLabel: '€0', streak: 0 },
    });
    await flush();

    expect(capturedProps().statusOverrides?.[1]).toMatchObject({ amount: 2, kept: false });
  });

  it('shows no guessed amount while a tap is pending — the override is only ever the server-confirmed value', async () => {
    const habit = countHabit(1);
    const pending = deferredResult();

    post.mockImplementationOnce(() => pending.promise);

    renderHabits([habit]);

    fireEvent.click(screen.getByTestId('adjust-up'));

    expect(capturedProps().busyIds).toEqual([1]);
    expect(capturedProps().statusOverrides?.[1]).toBeUndefined();

    pending.resolve({
      kind: 'ok',
      body: { success: true, kept: false, amount: 1, balance: 0, balanceLabel: '€0', streak: 0 },
    });
    await flush();

    expect(capturedProps().statusOverrides?.[1]).toMatchObject({ amount: 1 });
  });

  it('rolls back cleanly: a failed tap right after a successful one leaves the prior override untouched, never stranding a wrong number', async () => {
    const habit = countHabit(1);

    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, kept: false, amount: 1, balance: 0, balanceLabel: '€0', streak: 1 },
    });

    renderHabits([habit]);

    fireEvent.click(screen.getByTestId('adjust-up'));
    await flush();

    expect(capturedProps().statusOverrides?.[1]).toMatchObject({ amount: 1 });

    post.mockResolvedValueOnce({ kind: 'refused', error: 'Nope.', body: {} });

    fireEvent.click(screen.getByTestId('adjust-up'));
    await flush();

    expect(flash).toHaveBeenCalledWith('Nope.', 'danger');
    // Unchanged — the failed attempt neither advanced nor corrupted the amount.
    expect(capturedProps().statusOverrides?.[1]).toMatchObject({ amount: 1 });
    expect(capturedProps().busyIds).toEqual([]);
  });

  describe('two same-tick calls to one stale closure — two controls on a row firing before a re-render', () => {
    /**
     * `captured.current.onAdjustToday` is grabbed ONCE, before either call, and
     * both invocations run inside a single `act()` with no render between them
     * — the one way to reproduce two controls (or a double-tap) reading the
     * SAME `busyIds` closure a real `fireEvent.click`-per-press never does
     * (every test above shows the guard holding for that ordinary case).
     */
    it('holds: the second same-tick call fires no request', () => {
      const habit = countHabit(1);
      const first = deferredResult();
      const second = deferredResult();

      post.mockImplementationOnce(() => first.promise);
      post.mockImplementationOnce(() => second.promise);

      renderHabits([habit]);

      const staleOnAdjustToday = capturedProps().onAdjustToday;
      const staleHabit = capturedProps().habits[0];

      act(() => {
        staleOnAdjustToday(staleHabit, 1);
        staleOnAdjustToday(staleHabit, 1);
      });

      // The guard is `inFlightRef` — a ref, claimed synchronously inside
      // `claimHabit()` before the await — so the SECOND call in this same tick
      // sees the first call's claim and fires nothing. Guarding with `busyIds`
      // state instead let both through, because both read the same pre-call
      // render: two writes for one habit, and then whichever answered last won
      // (the test below).
      expect(post).toHaveBeenCalledTimes(1);
    });

    // ⚠️ `'so no second reply exists to arrive out of order and clobber'` USED
    // TO LIVE HERE, DELETED — it was worthless. `post` was called exactly
    // once (the guard blocked the second call above), so the SECOND deferred
    // promise it resolved had nothing subscribed to it: `.then()` was never
    // attached to it in the first place. Its assertions (`statusOverrides`
    // undefined, then matching the first reply) held no matter what the
    // guard does, because nothing about resolving an orphan promise exercises
    // the guard at all. The 'serialises rapid ±1 taps' test above and the
    // 'holds' test right above this comment are what actually pin ordering:
    // one shows a real second send landing correctly once the guard releases,
    // the other shows the guard refusing the second send outright.
  });
});

describe('busy guard — released after both success and failure', () => {
  it('blocks a second tap while pending, and releases the row again after a refusal', async () => {
    const habit = countHabit(1);
    const pending = deferredResult();

    post.mockImplementationOnce(() => pending.promise);

    renderHabits([habit]);

    fireEvent.click(screen.getByTestId('adjust-up'));
    expect(post).toHaveBeenCalledTimes(1);
    expect(capturedProps().busyIds).toEqual([1]);

    fireEvent.click(screen.getByTestId('adjust-up'));
    expect(post).toHaveBeenCalledTimes(1);

    pending.resolve({ kind: 'refused', error: 'Server said no.', body: {} });
    await flush();

    expect(flash).toHaveBeenCalledWith('Server said no.', 'danger');
    expect(capturedProps().busyIds).toEqual([]);

    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, kept: false, amount: 1, balance: 0, balanceLabel: '€0', streak: 0 },
    });

    fireEvent.click(screen.getByTestId('adjust-up'));
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('blocks a second tap on onSetAmount while pending, and releases it on success', async () => {
    const habit = countHabit(1);
    const pending = deferredResult();

    post.mockImplementationOnce(() => pending.promise);

    renderHabits([habit]);

    fireEvent.click(screen.getByTestId('set-amount-3'));
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/habits/1/checkin', { amount: 3 });

    fireEvent.click(screen.getByTestId('set-amount-3'));
    expect(post).toHaveBeenCalledTimes(1);

    pending.resolve({
      kind: 'ok',
      body: { success: true, kept: false, amount: 3, balance: 0, balanceLabel: '€0', streak: 0 },
    });
    await flush();

    expect(capturedProps().busyIds).toEqual([]);

    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, kept: false, amount: 6, balance: 0, balanceLabel: '€0', streak: 0 },
    });

    fireEvent.click(screen.getByTestId('set-amount-3'));
    expect(post).toHaveBeenCalledTimes(2);
  });
});

describe('error paths', () => {
  it('a refused response with its own message flashes that message and releases the busy guard', async () => {
    const habit = countHabit(1);

    post.mockResolvedValueOnce({
      kind: 'refused',
      error: 'That amount is not allowed.',
      body: { success: false, error: 'That amount is not allowed.' },
    });

    renderHabits([habit]);

    fireEvent.click(screen.getByTestId('adjust-up'));
    await flush();

    expect(flash).toHaveBeenCalledWith('That amount is not allowed.', 'danger');
    expect(capturedProps().busyIds).toEqual([]);
    expect(capturedProps().statusOverrides?.[1]).toBeUndefined();

    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, kept: false, amount: 1, balance: 0, balanceLabel: '€0', streak: 0 },
    });

    fireEvent.click(screen.getByTestId('adjust-up'));
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('a network failure (write.ts resolves `refused` with a null error) falls back to labels.saveFailed and releases the guard', async () => {
    const habit = countHabit(1);

    // ⚠️ NOT A REJECTED MOCK. `write.ts`'s own `post()` never rejects a
    // throwing `fetch` — it resolves `{ kind: 'refused', error: null, body: {} }`
    // instead (see that file's own docblock); mocking a rejection here would
    // test a shape the real transport can never produce.
    post.mockResolvedValueOnce({ kind: 'refused', error: null, body: {} });

    renderHabits([habit]);

    fireEvent.click(screen.getByTestId('adjust-up'));
    await flush();

    expect(flash).toHaveBeenCalledWith('Could not save that change.', 'danger');
    expect(capturedProps().busyIds).toEqual([]);
    expect(capturedProps().statusOverrides?.[1]).toBeUndefined();
  });
});

describe('finding 1 — the note modal must not stack under an open sheet', () => {
  it('defers the post-checkin note modal while the create sheet is open, then opens it once the sheet closes', async () => {
    const habit = binaryHabit(1);
    const pending = deferredResult();
    post.mockImplementationOnce(() => pending.promise);

    renderHabits([habit]);

    fireEvent.click(screen.getByTestId('toggle-today')); // fires the checkin, leaves it in flight

    fireEvent.click(screen.getByTestId('open-create')); // press New before the reply lands
    expect(capturedProps().sheetOpen).toBe(true);

    pending.resolve({
      kind: 'ok',
      body: { success: true, kept: true, amount: 0, balance: 0, balanceLabel: '€0', streak: 1 },
    });
    await flush();

    // Reverting finding 1's fix opens the note modal here, UNDER the sheet —
    // both `keydown` listeners then live at once, and one Escape closes both,
    // discarding whatever the sheet's form held.
    expect(capturedProps().noteModalHabitId).toBeNull();
    expect(capturedProps().sheetOpen).toBe(true);

    fireEvent.click(screen.getByTestId('close-sheet'));

    // The deferred note modal opens the moment the sheet is gone.
    expect(capturedProps().sheetOpen).toBe(false);
    expect(capturedProps().noteModalHabitId).toBe(1);
  });

  it('does not defer when the sheet is not open — the ordinary case is unaffected', async () => {
    const habit = binaryHabit(2);
    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, kept: true, amount: 0, balance: 0, balanceLabel: '€0', streak: 1 },
    });

    renderHabits([habit]);

    fireEvent.click(screen.getByTestId('toggle-today'));
    await flush();

    expect(capturedProps().noteModalHabitId).toBe(2);
  });
});

describe('finding 2 — onSave / onArchive now claim the habit they write, like every other per-habit write', () => {
  it('onSave cannot fire while a checkin for the same habit is already in flight', () => {
    const habit = countHabit(7, { goalTarget: 1 });
    const pendingCheckin = deferredResult();
    post.mockImplementationOnce(() => pendingCheckin.promise);

    renderHabits([habit]);

    fireEvent.click(screen.getByTestId('toggle-today')); // auto-count → onAdjustToday(habit, 1) → checkin
    expect(post).toHaveBeenCalledTimes(1);

    act(() => {
      capturedProps().onOpenEdit(habit);
    });
    act(() => {
      capturedProps().onSave();
    });

    // Reverting finding 2's fix lets Save fire its own POST for habit 7 while
    // the checkin above is still in flight: two writes race, the edit's
    // `reload()` brings the new target, and the checkin's stale closure then
    // overwrites it with a progress label computed against the pre-edit habit
    // — see the docblock on `inFlightRef` in Habits.tsx.
    expect(post).toHaveBeenCalledTimes(1);
    expect(flash).toHaveBeenCalledWith('Could not save that change.', 'danger');
  });

  it('onArchive is blocked the same way while a write for that habit is in flight', () => {
    const habit = countHabit(9);
    const pending = deferredResult();
    post.mockImplementationOnce(() => pending.promise);

    renderHabits([habit]);

    fireEvent.click(screen.getByTestId('adjust-up'));
    expect(post).toHaveBeenCalledTimes(1);

    act(() => {
      capturedProps().onOpenEdit(habit);
    });
    act(() => {
      capturedProps().onArchive();
    });

    expect(post).toHaveBeenCalledTimes(1);
  });

  it('Save still saves once nothing else is claiming the habit — the guard only blocks a real collision', async () => {
    const habit = countHabit(11);
    post.mockResolvedValueOnce({ kind: 'ok', body: { success: true } });

    renderHabits([habit]);

    act(() => {
      capturedProps().onOpenEdit(habit);
    });
    act(() => {
      capturedProps().onSave();
    });

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/habits/11', expect.any(Object));

    await flush();

    expect(visit).toHaveBeenCalledWith('/habits', { replace: true });
  });
});

describe('finding 3 — focus returns to the row menu trigger, not the item RowMenu unmounts a commit later', () => {
  it('onCloseSheet restores focus to the trigger after Edit opened via the row menu', () => {
    const habit = countHabit(1);
    renderHabits([habit]);

    const trigger = screen.getByTestId('fake-row-menu-trigger');
    const item = screen.getByTestId('fake-row-menu-edit-item');
    item.focus();
    expect(document.activeElement).toBe(item);

    // Mirrors `RowMenu.tsx`'s own batching: `onOpenEdit` runs here while
    // `item` is still the focused, still-mounted element.
    fireEvent.click(item);
    expect(capturedProps().sheetOpen).toBe(true);

    fireEvent.click(screen.getByTestId('close-sheet'));

    // Reverting to a plain `activeElement()` capture would store `item`
    // itself and try to refocus IT — in the real `RowMenu`, already unmounted
    // by the time this runs, so focus falls to `<body>` instead.
    expect(document.activeElement).toBe(trigger);
  });

  it('onSave restores focus too — it previously never called restoreFocus at all', async () => {
    const habit = countHabit(2);
    post.mockResolvedValueOnce({ kind: 'ok', body: { success: true } });

    renderHabits([habit]);

    const trigger = screen.getByTestId('fake-row-menu-trigger');
    const item = screen.getByTestId('fake-row-menu-edit-item');
    item.focus();
    fireEvent.click(item);

    act(() => {
      capturedProps().onSave();
    });
    await flush();

    expect(document.activeElement).toBe(trigger);
  });

  it('onArchive restores focus too, the same way', async () => {
    const habit = countHabit(3);
    post.mockResolvedValueOnce({ kind: 'ok', body: { success: true } });

    renderHabits([habit]);

    const trigger = screen.getByTestId('fake-row-menu-trigger');
    const item = screen.getByTestId('fake-row-menu-edit-item');
    item.focus();
    fireEvent.click(item);

    act(() => {
      capturedProps().onArchive();
    });
    await flush();

    expect(document.activeElement).toBe(trigger);
  });

  it('onClosePause restores focus to the trigger after Pause opened via the row menu', () => {
    const habit = countHabit(4);
    renderHabits([habit]);

    const trigger = screen.getByTestId('fake-row-menu-trigger');
    const item = screen.getByTestId('fake-row-menu-pause-item');
    item.focus();
    fireEvent.click(item); // onOpenPause(habit)

    act(() => {
      capturedProps().onClosePause();
    });

    expect(document.activeElement).toBe(trigger);
  });
});

describe('finding 5 — onSaveNote no longer guards an unreachable body.success === false branch', () => {
  it('a refused save (the shape a controller success:false actually arrives as) flashes and leaves the note modal open', async () => {
    const habit = binaryHabit(1);

    // `write.ts`'s `send()` classifies an HTTP 200 with `success: false` as
    // `refused`, never `ok` — this IS the shape the deleted dead branch could
    // never see. It is the only path this file's own `refused` handling has
    // to cover, so this test exercises that path directly rather than the
    // unreachable one the old branch guarded.
    post.mockResolvedValueOnce({ kind: 'refused', error: null, body: { success: false } });

    renderHabits([habit]);

    act(() => {
      capturedProps().onSaveNote(habit, 'left early');
    });

    expect(post).toHaveBeenCalledWith('/habits/1/note', { note: 'left early' });
    await flush();

    expect(flash).toHaveBeenCalledWith('Could not save that change.', 'danger');
  });
});

describe('finding 6 — the missing note-modal feedback is a view-side gap, not a container one', () => {
  it('busyIds already carries the note-modal habit id while onSaveNote is in flight', () => {
    const habit = binaryHabit(5);
    const pending = deferredResult();
    post.mockImplementationOnce(() => pending.promise);

    renderHabits([habit]);

    act(() => {
      capturedProps().onSaveNote(habit, 'note text');
    });

    // The container already feeds everything a Save button would need to
    // show a busy state — `HabitsView.tsx` (another agent's file right now)
    // just does not read it on the note modal's Save button yet. There is no
    // container-side fix left to make; see this batch's own report.
    expect(capturedProps().busyIds).toEqual([5]);

    pending.resolve({ kind: 'ok', body: { success: true } });
  });
});

describe('finding 7 — onReorder claims every id it moves', () => {
  it('a second reorder touching the same habits fires no request until the first settles', () => {
    const habits = [countHabit(1), countHabit(2), countHabit(3), countHabit(4)];
    const first = deferredResult();
    post.mockImplementationOnce(() => first.promise);

    renderHabits(habits);

    act(() => {
      capturedProps().onReorder([2, 1, 3, 4]); // Down on habit 1
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/habits/reorder', { habit_ids: [2, 1, 3, 4] });
    expect(capturedProps().busyIds).toEqual(expect.arrayContaining([1, 2, 3, 4]));

    act(() => {
      capturedProps().onReorder([1, 2, 4, 3]); // Down on habit 3, read off the same stale list
    });

    // Reverting finding 7's fix lets this second reorder through — the two
    // conflicting orders race, and whichever POST's reply lands last silently
    // undoes the other's move.
    expect(post).toHaveBeenCalledTimes(1);

    first.resolve({ kind: 'ok', body: { success: true } });
  });

  it('releases every claimed id once the reorder settles', async () => {
    const habits = [countHabit(1), countHabit(2)];
    post.mockResolvedValueOnce({ kind: 'ok', body: { success: true } });

    renderHabits(habits);

    act(() => {
      capturedProps().onReorder([2, 1]);
    });
    expect(capturedProps().busyIds).toEqual(expect.arrayContaining([1, 2]));

    await flush();

    expect(capturedProps().busyIds).toEqual([]);
    expect(visit).toHaveBeenCalledWith('/habits', { replace: true });
  });
});

describe('the sheet protects a half-filled form (finding 4)', () => {
  it('never dismisses on an outside press, however pristine the draft', () => {
    renderHabits([binaryHabit(1)]);

    fireEvent.click(screen.getByTestId('open-create'));
    fireEvent.click(screen.getByTestId('pristine-draft'));
    expect(capturedProps().sheetOpen).toBe(true);

    fireEvent.pointerDown(document.body);

    // Reverting the fix restores the outside-pointerdown listener and this
    // closes the sheet, resetting the draft with no way back.
    expect(capturedProps().sheetOpen).toBe(true);
  });

  it('Escape closes it while nothing has been typed', () => {
    renderHabits([binaryHabit(1)]);

    fireEvent.click(screen.getByTestId('open-create'));
    fireEvent.click(screen.getByTestId('pristine-draft'));

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(capturedProps().sheetOpen).toBe(false);
  });

  it('Escape does NOT close it once the draft is dirty', () => {
    renderHabits([binaryHabit(1)]);

    fireEvent.click(screen.getByTestId('open-create'));
    fireEvent.click(screen.getByTestId('dirty-draft'));

    fireEvent.keyDown(document, { key: 'Escape' });

    // The seam is what makes this pass: if `onDraftPristineChange` is never
    // wired through to the container, the ref keeps its initial `true` and
    // Escape throws the form away.
    expect(capturedProps().sheetOpen).toBe(true);
  });
});

describe('day-aware note saves — editing an older day\'s note from the diary card', () => {
  it('opens the note modal for the named day, not today', () => {
    const habit = binaryHabit(1);

    renderHabits([habit]);

    act(() => {
      capturedProps().onOpenNote?.(habit, '2026-09-10');
    });

    expect(capturedProps().noteModalHabitId).toBe(1);
    expect(capturedProps().noteModalDay).toBe('2026-09-10');
  });

  it('posts the day alongside the note for a past day — the same URL and body shape "finding 5" pins for the today path', () => {
    const habit = binaryHabit(2);
    post.mockResolvedValue({
      kind: 'ok',
      body: { success: true, day: '2026-09-10', dayNote: 'walked instead', note: null },
    });

    renderHabits([habit]);

    act(() => {
      capturedProps().onSaveNote(habit, 'walked instead', '2026-09-10');
    });

    expect(post).toHaveBeenCalledWith('/habits/2/note', { note: 'walked instead', day: '2026-09-10' });
  });

  it("never touches statusOverrides on a past-day save — that map is only ever today's truth — and patches the diary through a container-held override instead of reloading the page", async () => {
    const habit = binaryHabit(3, {
      diary: [
        {
          day: '2026-09-10',
          dayLabel: 'Thursday 10 September 2026',
          note: 'went for a walk',
          kept: true,
          skipped: false,
          amount: 0,
        },
      ],
    });
    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, day: '2026-09-10', dayNote: 'walked instead', note: null },
    });

    renderHabits([habit]);

    act(() => {
      capturedProps().onOpenNote?.(habit, '2026-09-10');
    });
    act(() => {
      capturedProps().onSaveNote(habit, 'walked instead', '2026-09-10');
    });

    await flush();

    // Reverting this to the today path's own patch would silently stamp
    // `note: null` (the response's TODAY field, untouched by this write)
    // onto `statusOverrides[3]` — wiping a real today's-note override that
    // happened to exist for a different reason.
    expect(capturedProps().statusOverrides?.[3]).toBeUndefined();
    // ⚠️ `reload()` used to remount the whole screen for this.
    // Reverting the fix makes `visit` (the seam `reload()` calls through)
    // fire here; it must not.
    expect(visit).not.toHaveBeenCalled();
    expect(capturedProps().noteModalHabitId).toBeNull();
    // The container patches the diary itself — the habit object `HabitsView`
    // actually receives carries the server's own `dayNote`, not the stale
    // text the row started with, and `HabitsView` needs no change to read it.
    expect(capturedProps().habits[0].diary?.[0].note).toBe('walked instead');
  });

  it("patches TODAY's own diary row on a row-menu save too — the diary has no upper day bound, so today is a row in it and `statusOverrides`, which the diary does not read, is not enough", async () => {
    const habit = binaryHabit(9, {
      todayMet: true,
      todayNote: 'written this morning',
      diary: [
        {
          day: '2026-09-14',
          dayLabel: 'Monday 14 September 2026',
          note: 'written this morning',
          kept: true,
          skipped: false,
          amount: 0,
        },
      ],
    });
    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, day: '2026-09-14', dayNote: 'rewritten tonight', note: 'rewritten tonight' },
    });

    renderHabits([habit]);

    // The today path: no day, exactly as the row menu calls it.
    act(() => {
      capturedProps().onOpenNote?.(habit);
    });
    act(() => {
      capturedProps().onSaveNote(habit, 'rewritten tonight');
    });

    await flush();

    // Today keeps its own `statusOverrides` patch — that half is unchanged…
    expect(capturedProps().statusOverrides?.[9]?.note).toBe('rewritten tonight');
    // …and the diary row for the SAME day now reads the same text. Without
    // this the reader opens the diary straight after saving and is shown the
    // note they have just replaced, then saves THAT back from its pencil.
    expect(capturedProps().habits[0].diary?.[0].note).toBe('rewritten tonight');
  });

  it('flashes the day-refusal label, never the generic save-failed one, when a past day genuinely has no check-in to write the note onto (a 200 with success: false) — and leaves the modal open with the day intact', async () => {
    const habit = binaryHabit(4);
    post.mockResolvedValueOnce({ kind: 'refused', error: null, body: { success: false } });

    renderHabits([habit]);

    act(() => {
      capturedProps().onOpenNote?.(habit, '2026-09-10');
    });
    act(() => {
      capturedProps().onSaveNote(habit, 'walked instead', '2026-09-10');
    });

    await flush();

    expect(flash).toHaveBeenCalledWith('That day has no check-in, so its note was not saved.', 'danger');
    // Same bargain the today path already keeps (finding 5): a refusal never
    // closes the modal, so the reader's typed text is not lost.
    expect(capturedProps().noteModalHabitId).toBe(4);
    expect(capturedProps().noteModalDay).toBe('2026-09-10');
  });

  it('flashes the generic save-failed label, never the day-refusal one, when a past-day save fails for a transport reason — offline, a 419, a lapsed session, a 422 or a 500 all look alike here, with no success: false body', async () => {
    const habit = binaryHabit(6);
    // `write.ts` collapses a thrown `fetch` (offline, DNS failure), a lapsed
    // session's HTML redirect, and an ordinary 419/422/500 into this exact
    // shape — `error: null`, a body carrying no `success` key at all. Nothing
    // here says "that day has no check-in"; reading `isPastDay` alone used to
    // say it anyway.
    post.mockResolvedValueOnce({ kind: 'refused', error: null, body: {} });

    renderHabits([habit]);

    act(() => {
      capturedProps().onOpenNote?.(habit, '2026-09-10');
    });
    act(() => {
      capturedProps().onSaveNote(habit, 'walked instead', '2026-09-10');
    });

    await flush();

    expect(flash).toHaveBeenCalledWith('Could not save that change.', 'danger');
    expect(capturedProps().noteModalHabitId).toBe(6);
    expect(capturedProps().noteModalDay).toBe('2026-09-10');
  });

  it('keeps the today path exactly as it was — a refusal with no day still falls back to labels.saveFailed', async () => {
    const habit = binaryHabit(5);
    post.mockResolvedValueOnce({ kind: 'refused', error: null, body: { success: false } });

    renderHabits([habit]);

    act(() => {
      capturedProps().onSaveNote(habit, 'left early');
    });

    await flush();

    expect(flash).toHaveBeenCalledWith('Could not save that change.', 'danger');
  });

  it('defers a past-day note-modal open (a diary pencil) while the sheet is open, carrying the DAY through closeSheet — not just the habit id', () => {
    const habit = binaryHabit(7);

    renderHabits([habit]);

    fireEvent.click(screen.getByTestId('open-create'));
    expect(capturedProps().sheetOpen).toBe(true);

    act(() => {
      capturedProps().onOpenNote?.(habit, '2026-09-10');
    });

    // Deferred — the sheet still owns the screen, nothing opens yet.
    expect(capturedProps().noteModalHabitId).toBeNull();

    fireEvent.click(screen.getByTestId('close-sheet'));

    // Reverting `pendingNoteDayRef` to a bare habit-id ref (dropping the day)
    // would open the deferred note modal on TODAY here instead of the day
    // the pencil actually named.
    expect(capturedProps().sheetOpen).toBe(false);
    expect(capturedProps().noteModalHabitId).toBe(7);
    expect(capturedProps().noteModalDay).toBe('2026-09-10');
  });
});

describe("onDeleteNote — the note modal's own destructive control, and the Undo it offers", () => {
  it("posts an empty note for TODAY, patches statusOverrides AND the diary row for the same day, and closes the modal — exactly what a today save patches", async () => {
    const habit = binaryHabit(1, {
      todayNote: 'Felt fine.',
      diary: [
        {
          day: '2026-09-14',
          dayLabel: 'Monday 14 September 2026',
          note: 'Felt fine.',
          kept: true,
          skipped: false,
          amount: 0,
        },
      ],
    });
    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, day: '2026-09-14', dayNote: null, note: null },
    });

    renderHabits([habit]);

    act(() => {
      capturedProps().onOpenNote?.(habit);
    });
    act(() => {
      capturedProps().onDeleteNote?.(habit);
    });

    expect(post).toHaveBeenCalledWith('/habits/1/note', { note: '' });

    await flush();

    expect(capturedProps().statusOverrides?.[1]?.note).toBeNull();
    expect(capturedProps().habits[0].diary?.[0].note).toBe('');
    expect(capturedProps().noteModalHabitId).toBeNull();
  });

  it("posts an empty note WITH the day for a past diary entry, and patches only the diary override — statusOverrides is today's own truth and a past day never touches it, same as a past-day save", async () => {
    const habit = binaryHabit(3, {
      diary: [
        {
          day: '2026-09-10',
          dayLabel: 'Thursday 10 September 2026',
          note: 'went for a walk',
          kept: true,
          skipped: false,
          amount: 0,
        },
      ],
    });
    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, day: '2026-09-10', dayNote: null, note: null },
    });

    renderHabits([habit]);

    act(() => {
      capturedProps().onOpenNote?.(habit, '2026-09-10');
    });
    act(() => {
      capturedProps().onDeleteNote?.(habit, '2026-09-10');
    });

    expect(post).toHaveBeenCalledWith('/habits/3/note', { note: '', day: '2026-09-10' });

    await flush();

    expect(capturedProps().statusOverrides?.[3]).toBeUndefined();
    expect(capturedProps().habits[0].diary?.[0].note).toBe('');
    expect(capturedProps().noteModalHabitId).toBeNull();
  });

  it('flashes noteDeleted, status success, with an Undo action once the delete actually lands', async () => {
    const habit = binaryHabit(1, { todayNote: 'Felt fine.' });
    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, day: '2026-09-14', dayNote: null, note: null },
    });

    renderHabits([habit]);

    act(() => {
      capturedProps().onDeleteNote?.(habit);
    });

    await flush();

    expect(flashSay).toHaveBeenCalledWith(
      'Note deleted',
      'success',
      expect.objectContaining({ label: 'Undo', onPress: expect.any(Function) }),
    );
  });

  it("Undo re-posts the ORIGINAL note text — captured BEFORE the delete, not the empty string the delete just wrote — for the same day, patches it back on success the way a save does, and dismisses the toast by the id flashSay returned", async () => {
    const habit = binaryHabit(1, {
      todayNote: 'Felt fine.',
      diary: [
        {
          day: '2026-09-14',
          dayLabel: 'Monday 14 September 2026',
          note: 'Felt fine.',
          kept: true,
          skipped: false,
          amount: 0,
        },
      ],
    });
    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, day: '2026-09-14', dayNote: null, note: null },
    });

    renderHabits([habit]);

    act(() => {
      capturedProps().onDeleteNote?.(habit);
    });

    await flush();

    const action = flashSay.mock.calls[0][2];

    if (action === undefined) throw new Error('flashSay was not called with an action');

    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, day: '2026-09-14', dayNote: 'Felt fine.', note: 'Felt fine.' },
    });

    act(() => {
      action.onPress();
    });

    expect(post).toHaveBeenLastCalledWith('/habits/1/note', { note: 'Felt fine.' });

    await flush();

    expect(capturedProps().statusOverrides?.[1]?.note).toBe('Felt fine.');
    expect(capturedProps().habits[0].diary?.[0].note).toBe('Felt fine.');
    // ⚠️ THE ID `flashSay` ACTUALLY RETURNED, NOT THE LITERAL `1`.
    // The mock's own implementation happens to always return `1`, so
    // asserting the literal number only ever checks the mock against
    // itself — it would pass exactly as well against a container that
    // called `dismissFlash(1)` unconditionally, wired to nothing. Reading
    // the id back off `flashSay.mock.results[0].value` asserts the actual
    // plumbing: the id THIS toast was given is the id that got dismissed.
    expect(dismissFlash).toHaveBeenCalledWith(flashSay.mock.results[0].value);
  });

  it('an Undo whose repost is refused flashes the failure through the SAME path a refused save uses, and does NOT dismiss the toast — the note is still deleted, and nothing here may claim it is back', async () => {
    const habit = binaryHabit(1, { todayNote: 'Felt fine.' });
    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, day: '2026-09-14', dayNote: null, note: null },
    });

    renderHabits([habit]);

    act(() => {
      capturedProps().onDeleteNote?.(habit);
    });

    await flush();

    const action = flashSay.mock.calls[0][2];

    if (action === undefined) throw new Error('flashSay was not called with an action');

    // Same transport-failure shape "finding 5" pins for a save — offline, a
    // lapsed session, a 419/422/500: no `success` key at all.
    post.mockResolvedValueOnce({ kind: 'refused', error: null, body: {} });

    act(() => {
      action.onPress();
    });

    await flush();

    expect(flash).toHaveBeenCalledWith('Could not save that change.', 'danger');
    // ⚠️ THE BUG THIS TEST NAMES: dismissing here would leave the toast gone
    // while the note is STILL deleted — silence that reads as success.
    expect(dismissFlash).not.toHaveBeenCalled();
    // And the delete's own patch must stand untouched — a failed repost
    // must not half-apply the text it could not actually save.
    expect(capturedProps().statusOverrides?.[1]?.note).toBeNull();
  });

  // ⚠️ `writeNoteAndPatch` CARRIES ITS OWN COPY OF THE
  // `isPastDay && result.body.success === false` DISCRIMINATION, AND UNTIL
  // THIS TEST NOTHING EXERCISED IT: every existing refusal test through this
  // function used TODAY with an empty body (the test right above this one).
  // `const dayRefused = isPastDay && result.body.success === false` could be
  // replaced with a bare `false` in `writeNoteAndPatch` and the rest of this
  // file would stay green — this is the one test that would not.
  it("flashes the day-refusal label for a PAST-day delete refusal too, mirroring what onSaveNote's own test already pins for a save", async () => {
    const habit = binaryHabit(20, {
      diary: [
        {
          day: '2026-09-10',
          dayLabel: 'Thursday 10 September 2026',
          note: 'went for a walk',
          kept: true,
          skipped: false,
          amount: 0,
        },
      ],
    });
    post.mockResolvedValueOnce({ kind: 'refused', error: null, body: { success: false } });

    renderHabits([habit]);

    act(() => {
      capturedProps().onDeleteNote?.(habit, '2026-09-10');
    });

    await flush();

    expect(flash).toHaveBeenCalledWith('That day has no check-in, so its note was not saved.', 'danger');
    expect(flashSay).not.toHaveBeenCalled();
  });

  it("does not close the modal, offers no Undo toast, and changes no state when the delete's own write is refused", async () => {
    const habit = binaryHabit(21, { todayNote: 'Felt fine.' });
    post.mockResolvedValueOnce({ kind: 'refused', error: 'Nope.', body: {} });

    renderHabits([habit]);

    act(() => {
      capturedProps().onOpenNote?.(habit);
    });

    expect(capturedProps().noteModalHabitId).toBe(21);

    act(() => {
      capturedProps().onDeleteNote?.(habit);
    });

    await flush();

    expect(flash).toHaveBeenCalledWith('Nope.', 'danger');
    // No success toast — never an Undo offered for a delete that did not happen.
    expect(flashSay).not.toHaveBeenCalled();
    // The modal the reader was looking at stays exactly as it was.
    expect(capturedProps().noteModalHabitId).toBe(21);
    expect(capturedProps().statusOverrides?.[21]).toBeUndefined();
  });

  it('reposts an Undo for a PAST day exactly like a past-day save — the original note and day, statusOverrides left untouched (this mocked response carries no balance figures), and the diary row restored', async () => {
    const habit = binaryHabit(22, {
      diary: [
        {
          day: '2026-09-10',
          dayLabel: 'Thursday 10 September 2026',
          note: 'went for a walk',
          kept: true,
          skipped: false,
          amount: 0,
        },
      ],
    });
    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, day: '2026-09-10', dayNote: null, note: null },
    });

    renderHabits([habit]);

    act(() => {
      capturedProps().onDeleteNote?.(habit, '2026-09-10');
    });

    await flush();

    expect(capturedProps().habits[0].diary?.[0].note).toBe('');

    const action = flashSay.mock.calls[0][2];

    if (action === undefined) throw new Error('flashSay was not called with an action');

    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, day: '2026-09-10', dayNote: 'went for a walk', note: null },
    });

    act(() => {
      action.onPress();
    });

    expect(post).toHaveBeenLastCalledWith('/habits/22/note', { note: 'went for a walk', day: '2026-09-10' });

    await flush();

    expect(capturedProps().statusOverrides?.[22]).toBeUndefined();
    expect(capturedProps().habits[0].diary?.[0].note).toBe('went for a walk');
    expect(dismissFlash).toHaveBeenCalledWith(flashSay.mock.results[0].value);
  });

  it('a newer save for the same habit+day dismisses the stale Undo offer at the WRITE that supersedes it, and pressing that superseded Undo afterwards does not overwrite the newer text', async () => {
    const habit = binaryHabit(23, {
      todayNote: 'Felt fine.',
      diary: [
        {
          day: '2026-09-14',
          dayLabel: 'Monday 14 September 2026',
          note: 'Felt fine.',
          kept: true,
          skipped: false,
          amount: 0,
        },
      ],
    });
    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, day: '2026-09-14', dayNote: null, note: null },
    });

    renderHabits([habit]);

    act(() => {
      capturedProps().onDeleteNote?.(habit);
    });

    await flush();

    const action = flashSay.mock.calls[0][2];

    if (action === undefined) throw new Error('flashSay was not called with an action');

    const staleToastId = flashSay.mock.results[0].value;

    // The reader reopens the note modal (the row menu, or the diary pencil)
    // and saves fresh text for the SAME habit+day, inside the toast's own
    // ~6s window — before ever pressing Undo.
    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, day: '2026-09-14', dayNote: 'Brand new text.', note: 'Brand new text.' },
    });

    act(() => {
      capturedProps().onSaveNote(habit, 'Brand new text.');
    });

    await flush();

    // ⚠️ THE STALE OFFER IS GONE, DISMISSED BY THE SAVE — not by anything
    // Undo itself does. Reverting the supersede call this fix adds to
    // `onSaveNote` leaves this assertion the only sign the toast was ever
    // meant to go.
    expect(dismissFlash).toHaveBeenCalledWith(staleToastId);

    // The reader (or a race) still manages to press the now-superseded Undo
    // action directly — exactly what a guard living only in the `onPress`
    // closure could never see coming, per this fix's own docblock.
    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, day: '2026-09-14', dayNote: 'Felt fine.', note: 'Felt fine.' },
    });

    act(() => {
      action.onPress();
    });

    expect(post).toHaveBeenLastCalledWith('/habits/23/note', { note: 'Felt fine.' });

    await flush();

    // ⚠️ THIS IS THE GUARD'S OWN ASSERTION. Reverting the write-time guard in
    // `writeNoteAndPatch` (the `ownToastId` check against
    // `pendingNoteUndoRef`) lets this repost apply `previousNote` —
    // "Felt fine." — right back over the text just saved, silently, under a
    // word that promises the opposite.
    expect(capturedProps().statusOverrides?.[23]?.note).toBe('Brand new text.');
    expect(capturedProps().habits[0].diary?.[0].note).toBe('Brand new text.');
  });

  it('pressing Undo marks the toast action busy for the round trip, and un-busies it again once a genuine refusal leaves the same toast up for a retry', async () => {
    const habit = binaryHabit(24, { todayNote: 'Felt fine.' });
    post.mockResolvedValueOnce({
      kind: 'ok',
      body: { success: true, day: '2026-09-14', dayNote: null, note: null },
    });

    renderHabits([habit]);

    act(() => {
      capturedProps().onDeleteNote?.(habit);
    });

    await flush();

    const action = flashSay.mock.calls[0][2];

    if (action === undefined) throw new Error('flashSay was not called with an action');

    const toastId = flashSay.mock.results[0].value;

    post.mockResolvedValueOnce({ kind: 'refused', error: null, body: {} });

    act(() => {
      action.onPress();
    });

    // ⚠️ SYNCHRONOUS, BEFORE THE RESPONSE LANDS — the whole point is that a
    // second press during the round trip reads as taken, not as nothing.
    expect(setFlashActionBusy).toHaveBeenCalledWith(toastId, true);

    await flush();

    // The refusal leaves the SAME toast up (per the existing refusal test
    // above), so the word must go pressable again for a retry rather than
    // staying stuck grey forever.
    expect(setFlashActionBusy).toHaveBeenLastCalledWith(toastId, false);
  });
});
