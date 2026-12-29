/**
 * `TaskSchedule.ts`'s own `canRepeat` — fixer-round batch F3a, defect 2 — and,
 * since the fixer round that followed it, `commit()`'s two guards and
 * `onCancel`.
 *
 * ⚠️ SCOPE, DELIBERATELY NARROW. `useTaskSchedule` is a heavy hook — its own
 * `useEffect` awaits `loadSchedulePicker()`/`loadDueLabel()`, which behind
 * `web/app/schedule/load.ts` pull in `loadDrawer()` and, eventually, the
 * dozen vanilla modules that made up `task-drawer.js`'s own ecosystem —
 * task-drawer.js itself is deleted (round 5), but the loader still awaits the
 * rest of them wholesale. `Task.test.tsx` mocks this whole module rather than
 * exercising it for exactly that reason, and no suite for
 * this file existed before this round. `../schedule/load` is mocked here too
 * — its own docblock: "UNDEFINED BEFORE THE PROMISE SETTLES, NEVER A THROWN
 * CALL".
 *
 * ⚠️ THE SEAM IS A STAND-IN, AND ONLY FIVE OF ITS METHODS ARE REAL WORK.
 * The first three suites below never flush the load promise, so `kit` is
 * still `null` when they assert and they prove what holds with no picker
 * chunk at all. The last two DO flush it, because a commit cannot be asked
 * anything without one; `SEAM` answers the handful of questions this hook
 * puts to `web/schedule/picker.ts` — the payload it seeds from, `ruleOf`,
 * `chipSummary` (which is what the TRIGGER states) and the two dirty checks.
 * `buildCalc` is mocked away with it: the calculator is `SchedulePicker`'s
 * business and this hook only carries it.
 */

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

/**
 * What `loadSchedulePicker()` hands back — `undefined` until a test that
 * needs a kit flushes the effect, since `vi.mock` is hoisted and one module
 * cannot be mocked two ways in one file.
 */
const SEAM = {
  schedulePayload: (task: Record<string, unknown>) => ({
    start_date: (task.start_date as string | null) ?? null,
    due_date: (task.due_date as string | null) ?? null,
    due_time: (task.due_time as string | null) ?? null,
    duration_minutes: (task.duration_minutes as number | null) ?? null,
    reminder_offset_minutes: (task.reminder_offset_minutes as number | null) ?? null,
  }),
  ruleOf: (rule: Record<string, unknown> | null) => ({
    frequency: null,
    interval: 1,
    weekdays: '',
    mode: 'on_schedule',
    ends_on: null,
    max_occurrences: null,
    ...(rule ?? {}),
  }),
  /** The trigger's own words — `useTaskSchedule` states the DRAFT through this. */
  chipSummary: (draft: { start_date: string | null; due_date: string | null }) =>
    [draft.start_date, draft.due_date].filter((part) => part !== null).join(' → '),
  scheduleDirty: (
    next: Record<string, unknown>,
    was: Record<string, unknown>
  ): boolean =>
    (['start_date', 'due_date', 'due_time', 'duration_minutes', 'reminder_offset_minutes'] as const).some(
      (field) => next[field] !== was[field]
    ),
  recurrenceDirty: () => false,
  clampDuration: (_face: string | null, wanted: number | null) => wanted,
};

const load = vi.hoisted(() => ({ seam: undefined as unknown }));
const saveSchedule = vi.hoisted(() => vi.fn(async () => ({ kind: 'ok' as const })));

vi.mock('../../schedule/load', () => ({
  loadSchedulePicker: vi.fn(async () => load.seam),
  loadDueLabel: vi.fn(async () => (load.seam === undefined ? undefined : {})),
}));

vi.mock('../../schedule/SchedulePickerHost', () => ({ buildCalc: () => ({}) }));

// `usePage().props.reader.region` — plan §5, the same read
// `SchedulePickerHost.test.tsx` mocks for its own `usePage` call. `weekStart:
// 1` (Monday) reproduces every existing expectation in this file unchanged.
vi.mock('@inertiajs/react', () => ({
  usePage: () => ({ props: { reader: { region: { weekStart: 1, clock: '24h' } } } }),
}));

vi.mock('../../schedule/post', () => ({ saveSchedule }));

vi.mock('../../../t', () => ({ t: (key: string) => key, tChoice: (key: string, count: number) => `${key}:${count}` }));

vi.mock('../../../seams', () => ({ flash: vi.fn() }));

import { useTaskSchedule } from '../TaskSchedule';

const CHROME = {
  allDayHour: 9,
  labels: {
    due: 'Due',
    start: 'Start',
    end: 'End',
    dueTime: 'Time',
    zoneNote: 'Times are your own clock, Europe/Rome (UTC+02:00).',
    allDay: 'All day',
    tabDate: 'Date',
    tabDuration: 'Duration',
    quickToday: 'Today',
    quickTomorrow: 'Tomorrow',
    quickNextWeek: 'Next week',
    quickTonight: 'Tonight',
    previousMonth: 'Previous month',
    thisMonth: 'This month',
    nextMonth: 'Next month',
    reminder: 'Reminder',
    clear: 'Clear',
    ok: 'OK',
    repeat: 'Repeat',
    repeatEvery: 'Every',
    repeatOnDays: 'On these days',
    repeatMode: 'Repeats',
    repeatOnSchedule: 'On its date',
    repeatAfterCompletion: 'After I finish it',
    repeatEndsNever: 'Empty is never',
    repeatEndsOn: 'Ends on',
    repeatMaxOccurrences: 'How many times',
  },
};

const GLYPHS = {
  quickToday: 'T',
  quickTomorrow: 'M',
  quickNextWeek: 'W',
  quickTonight: 'N',
  previousMonth: '<',
  thisMonth: 'o',
  nextMonth: '>',
  time: 'c',
  reminder: 'b',
  repeat: 'r',
  startDate: 's',
  endDate: 'e',
  allDay: 'd',
  chevron: '›',
  tick: '✓',
};

function baseTask(over: Partial<Parameters<typeof useTaskSchedule>[0]> = {}): Parameters<typeof useTaskSchedule>[0] {
  return {
    id: 1,
    start_date: null,
    due_date: null,
    due_time: null,
    duration_minutes: null,
    reminder_offset_minutes: null,
    recurrence: null,
    parent: null,
    type: 'task',
    viewer_can_edit: true,
    ...over,
  };
}

describe('canRepeat', () => {
  it('is true for a top-level task an editor may edit', () => {
    const { result } = renderHook(() => useTaskSchedule(baseTask(), CHROME, GLYPHS, '2026-09-07', vi.fn()));

    expect(result.current.picker.task.canRepeat).toBe(true);
  });

  /**
   * ⚠️ THE REGRESSION THIS PINS. `!hasParent` alone offered the repeat row
   * to a viewer with no edit right at all — `TaskDetailView` draws the
   * schedule popover unconditionally otherwise (see that file's own §4
   * fix), so this was the ONLY gate the repeat row ever had.
   */
  it('is false for a top-level task a viewer may not edit', () => {
    const { result } = renderHook(() =>
      useTaskSchedule(baseTask({ viewer_can_edit: false }), CHROME, GLYPHS, '2026-09-07', vi.fn())
    );

    expect(result.current.picker.task.canRepeat).toBe(false);
  });

  it('is false for a sub-task, even for its editor — a series of orphans is not something any screen could show', () => {
    const { result } = renderHook(() =>
      useTaskSchedule(baseTask({ parent: { id: 9, title: 'Parent' } }), CHROME, GLYPHS, '2026-09-07', vi.fn())
    );

    expect(result.current.picker.task.canRepeat).toBe(false);
  });
});

/**
 * ⚠️ TWO PROPS `SchedulePickerHost.tsx` HAS ALWAYS PASSED AND THIS HOOK NEVER
 * DID, both found by opening the panel in a browser on 2026-09-08 rather than
 * by reading it. Neither is optional finish: without them the task page's
 * picker is a DIFFERENT control from the one every other screen draws.
 */
describe('the two props the shared host passes', () => {
  /**
   * ⚠️ `SchedulePicker`'s own fallback is a flat 360px. Measured live: the
   * panel came out 458px tall in a 897px window — with Time, Reminder and
   * Repeat below a scroll — against the vanilla's 530px, unscrolled, on the
   * same task. `bodyMaxHeight` is what closes that.
   */
  it('sizes the body to the window rather than to a flat 360px', () => {
    const { result } = renderHook(() => useTaskSchedule(baseTask(), CHROME, GLYPHS, '2026-09-07', vi.fn()));

    expect(result.current.picker.bodyMaxHeight).toBe(Math.round(window.innerHeight * 0.6));
  });

  /**
   * ⚠️ THE SLOT TIER A LEAVES FOR A REAL DATE CONTROL. `@piju/ui` has no date
   * primitive, so `ScheduleRepeat`'s own fallback is a bare `Y-m-d` TEXT
   * field: unfilled, "Until" asked the reader to type a date by hand while
   * the vanilla (`schedule-picker.blade.php:261`) and `SchedulePickerHost`
   * both hand them the platform picker.
   */
  it('fills the ends-on slot with a real date control', () => {
    const { result } = renderHook(() => useTaskSchedule(baseTask(), CHROME, GLYPHS, '2026-09-07', vi.fn()));

    const node = result.current.picker.endsOnPicker as {
      type: string;
      props: { type: string; 'aria-label': string; title: string };
    };

    expect(node.type).toBe('input');
    expect(node.props.type).toBe('date');
    expect(node.props['aria-label']).toBe(CHROME.labels.repeatEndsOn);
    expect(node.props.title).toBe(CHROME.labels.repeatEndsNever);
  });
});

/** A hook with its picker chunk settled — see this file's own top docblock. */
async function withKit(task = baseTask(), onSaved = vi.fn()): Promise<{
  result: { current: ReturnType<typeof useTaskSchedule> };
  onSaved: ReturnType<typeof vi.fn>;
}> {
  load.seam = SEAM;
  saveSchedule.mockClear();

  const rendered = renderHook(() => useTaskSchedule(task, CHROME, GLYPHS, '2026-09-07', onSaved));

  await act(async () => {
    await Promise.resolve();
  });

  return { result: rendered.result, onSaved };
}

/**
 * FIXER ROUND — DEFECT 1. `commit()` SAYS WHETHER IT COMMITTED, and the two
 * answers are vanilla's own two returns in front of `close()`:
 * `web/schedule/picker.ts:2466-2468` (a save already in flight) and `:2470-2474`
 * (an end before its start, which `refuse()`s and stops). `TaskDetailView`
 * used to shut the panel on every OK, which on a refusal hid the refusal —
 * measured in a browser on task 4: start 2026-09-20, due 2026-09-15, OK; the
 * popover closed, nothing was written, and the DUE row read "20 Sep → 15 Sep".
 */
describe('commit — what OK answers', () => {
  it('refuses an end before its start, keeps the panel\'s own hint, and writes nothing', async () => {
    const { result } = await withKit();

    act(() => {
      result.current.picker.onPickDay('start', '2026-09-20');
    });
    act(() => {
      result.current.picker.onPickDay('due', '2026-09-15');
    });

    let answered: boolean | void = undefined;

    act(() => {
      answered = result.current.picker.onOk();
    });

    expect(answered).toBe(false);
    expect(result.current.picker.hint).toEqual({ text: 'schedule_end_before_start', refusal: true });
    expect(saveSchedule).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ THE ONE GUARD VANILLA DOES NOT HAVE IN FRONT OF `close()`. It computes
   * `moved` and shuts regardless, so an OK over an untouched draft puts the
   * panel away without writing — which is what `true` here buys.
   */
  it('answers true with nothing moved, and still writes nothing', async () => {
    const { result } = await withKit();

    let answered: boolean | void = undefined;

    act(() => {
      answered = result.current.picker.onOk();
    });

    expect(answered).toBe(true);
    expect(saveSchedule).not.toHaveBeenCalled();
  });

  it('answers true and writes once when the draft actually moved', async () => {
    const { result } = await withKit();

    act(() => {
      result.current.picker.onPickDay('due', '2026-09-15');
    });

    let answered: boolean | void = undefined;

    await act(async () => {
      answered = result.current.picker.onOk();
      await Promise.resolve();
    });

    expect(answered).toBe(true);
    expect(saveSchedule).toHaveBeenCalledTimes(1);
  });

  /**
   * ⚠️ `false` BEFORE THE CHUNK LANDS. Nothing was committed — the draft is
   * still `NOTHING` — and a panel that shut on a press it did nothing with
   * would be the same lie as one that shuts on a refusal.
   */
  it('answers false while the picker chunk is still loading', () => {
    load.seam = undefined;

    const { result } = renderHook(() => useTaskSchedule(baseTask(), CHROME, GLYPHS, '2026-09-07', vi.fn()));

    expect(result.current.picker.onOk()).toBe(false);
  });
});

/**
 * FIXER ROUND — DEFECT 2. Vanilla's `cancel()` (`web/schedule/picker.ts:2291-2320`):
 * *"Give up: put the draft back the way the task had it, and say so. ⚠️ NO
 * NETWORK, EVER. Outside-click and Escape both land here, and a dismissal that
 * saved would make 'I did not mean that' impossible to say."*
 */
describe('onCancel — a dismissal puts the draft back', () => {
  it('reverts the draft to the baseline, so the trigger stops stating an abandoned edit', async () => {
    const { result } = await withKit(baseTask({ due_date: '2026-09-15' }));

    expect(result.current.trigger.said).toBe('2026-09-15');

    act(() => {
      result.current.picker.onPickDay('start', '2026-09-20');
    });

    expect(result.current.picker.draft.start_date).toBe('2026-09-20');
    expect(result.current.trigger.said).toBe('2026-09-20 → 2026-09-15');

    act(() => {
      result.current.picker.onCancel?.();
    });

    expect(result.current.picker.draft.start_date).toBeNull();
    expect(result.current.picker.draft.due_date).toBe('2026-09-15');
    expect(result.current.trigger.said).toBe('2026-09-15');
  });

  it('writes nothing — the whole point of the word "cancel"', async () => {
    const { result } = await withKit();

    act(() => {
      result.current.picker.onPickDay('due', '2026-09-15');
    });
    act(() => {
      result.current.picker.onCancel?.();
    });

    expect(saveSchedule).not.toHaveBeenCalled();
  });

  /** `close()`'s own five clears (`web/schedule/picker.ts:2097-2107`), the two this tier holds. */
  it('takes the refusal down with it, so a re-opened panel is not still complaining', async () => {
    const { result } = await withKit();

    act(() => {
      result.current.picker.onPickDay('start', '2026-09-20');
    });
    act(() => {
      result.current.picker.onPickDay('due', '2026-09-15');
    });
    act(() => {
      result.current.picker.onOk();
    });

    expect(result.current.picker.hint).not.toBeNull();

    act(() => {
      result.current.picker.onCancel?.();
    });

    expect(result.current.picker.hint).toBeNull();
  });
});
