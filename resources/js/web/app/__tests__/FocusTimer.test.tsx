/**
 * `useFocusTimer` — the port of `focus-timer.js` behind a hook. Fake timers
 * throughout: a run's deadline is `Date.now()`-based, so the clock has to be
 * one this file controls.
 *
 * ⚠️ `../../seams` IS MOCKED FOR `flash` ALONE. The path is written as this
 * test file would import it, which resolves to the very module `FocusTimer.ts`
 * itself imports as `../seams` — the same trick `Activity.test.tsx` relies on
 * for `@inertiajs/react`.
 */

import { act, render, renderHook } from '@testing-library/react';
import React, { useLayoutEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { flash } = vi.hoisted(() => ({ flash: vi.fn() }));

vi.mock('../../seams', () => ({ flash }));

import { useFocusTimer } from '../FocusTimer';
import type { FocusLabels, FocusTimer as FocusTimerShape } from '@piju/ui/components/app/index';

const LABELS: FocusLabels = {
  done: 'Done',
  notNow: 'Not now',
  notNowHint: 'Push it to:',
  another: 'Show me another',
  openInPage: 'Open in page',
  steps: 'Steps',
  descriptionMore: 'Read the rest',
  descriptionLess: 'Show less',
  wrapped: 'Back to the top.',
  askedDone: 'That one is done. Here is another.',
  timerStop: 'Stop',
  timerFocusPhase: 'Focus',
  timerBreakPhase: 'Break',
  timerDone: 'Run finished.',
  timerBreakOver: 'Break over.',
  timerNote: 'Focus timer',
  timerLogFailed: 'That run was not written down.',
  failed: 'That could not be done.',
};

function timerFixture(over: Partial<FocusTimerShape> = {}): FocusTimerShape {
  return {
    minutes: 1,
    breakMinutes: 0,
    logTime: true,
    today: '2026-09-06',
    startLabel: 'Start 1 min',
    ...over,
  };
}

const STORE_KEY = 'app.focus.run';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-06T12:00:00.000Z'));
  window.localStorage.clear();
  document.body.classList.remove('tasks-focus-immersed');
  document.title = 'Focus - PiJu';
  flash.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('start', () => {
  it('draws the clock through countdownLabel, the focus phase, the body class and the title', () => {
    const file = vi.fn();
    const { result } = renderHook(() => useFocusTimer({ taskId: 42, timer: timerFixture(), labels: LABELS, file }));

    act(() => result.current.start());

    expect(result.current.running).toEqual({ clock: '1:00', phase: 'Focus' });
    expect(document.body.classList.contains('tasks-focus-immersed')).toBe(true);
    expect(document.title).toBe('1:00 · Focus - PiJu');
  });

  it('writes the run to localStorage', () => {
    const { result } = renderHook(() =>
      useFocusTimer({ taskId: 42, timer: timerFixture(), labels: LABELS, file: vi.fn() })
    );

    act(() => result.current.start());

    const stored = JSON.parse(window.localStorage.getItem(STORE_KEY) as string);

    expect(stored).toMatchObject({ taskId: 42, minutes: 1, phase: 'focus' });
  });
});

describe('resuming on mount', () => {
  it('picks a stored run back up when it belongs to this task', () => {
    window.localStorage.setItem(
      STORE_KEY,
      JSON.stringify({ taskId: 42, minutes: 1, phase: 'focus', startedAt: Date.now() - 30000, endsAt: Date.now() + 30000 })
    );

    const { result } = renderHook(() =>
      useFocusTimer({ taskId: 42, timer: timerFixture(), labels: LABELS, file: vi.fn() })
    );

    expect(result.current.running).toEqual({ clock: '0:30', phase: 'Focus' });
    expect(document.body.classList.contains('tasks-focus-immersed')).toBe(true);
  });

  it('drops a run left over from another task, rather than resuming it', () => {
    window.localStorage.setItem(
      STORE_KEY,
      JSON.stringify({ taskId: 99, minutes: 1, phase: 'focus', startedAt: Date.now() - 30000, endsAt: Date.now() + 30000 })
    );

    const { result } = renderHook(() =>
      useFocusTimer({ taskId: 42, timer: timerFixture(), labels: LABELS, file: vi.fn() })
    );

    expect(result.current.running).toBeNull();
    expect(window.localStorage.getItem(STORE_KEY)).toBeNull();
    expect(document.body.classList.contains('tasks-focus-immersed')).toBe(false);
  });
});

describe('a run that reaches its end', () => {
  it('files the elapsed seconds when logTime is on, flashes timerDone, and starts the break', () => {
    const file = vi.fn();
    const { result } = renderHook(() =>
      useFocusTimer({
        taskId: 42,
        timer: timerFixture({ minutes: 1, breakMinutes: 5, logTime: true }),
        labels: LABELS,
        file,
      })
    );

    act(() => result.current.start());
    act(() => {
      // ⚠️ EXACTLY THE RUN'S OWN LENGTH — a tick past it would also fire the
      // break's own first interval callback, ticking its clock down to
      // `4:59` before this assertion ever reads it.
      vi.advanceTimersByTime(60 * 1000);
    });

    expect(file).toHaveBeenCalledTimes(1);
    expect(file.mock.calls[0]?.[0]).toBeCloseTo(60, 0);
    expect(flash).toHaveBeenCalledWith('Run finished.', 'success');

    // The break began automatically.
    expect(result.current.running).toEqual({ clock: '5:00', phase: 'Break' });
    expect(document.body.classList.contains('tasks-focus-immersed')).toBe(false);
  });

  it('does not file anything when logTime is off', () => {
    const file = vi.fn();
    const { result } = renderHook(() =>
      useFocusTimer({ taskId: 42, timer: timerFixture({ minutes: 1, logTime: false }), labels: LABELS, file })
    );

    act(() => result.current.start());
    act(() => {
      vi.advanceTimersByTime(61 * 1000);
    });

    // ⚠️ THE HOOK IS THE GATE — see its own docblock. A run reaching its end
    // with logging off must never call `file` at all; `flash` still runs,
    // since the run ending is worth saying regardless of whether it is
    // written down.
    expect(file).not.toHaveBeenCalled();
    expect(flash).toHaveBeenCalledWith('Run finished.', 'success');
  });

  it('flashes timerBreakOver when the break itself ends', () => {
    const { result } = renderHook(() =>
      useFocusTimer({
        taskId: 42,
        timer: timerFixture({ minutes: 1, breakMinutes: 1, logTime: false }),
        labels: LABELS,
        file: vi.fn(),
      })
    );

    act(() => result.current.start());
    act(() => {
      vi.advanceTimersByTime(61 * 1000); // the run ends, the break begins
    });
    act(() => {
      vi.advanceTimersByTime(61 * 1000); // the break ends
    });

    expect(flash).toHaveBeenCalledWith('Break over.');
    expect(result.current.running).toBeNull();
  });
});

describe('settle', () => {
  it('files what was worked when kept', () => {
    const file = vi.fn();
    const { result } = renderHook(() =>
      useFocusTimer({ taskId: 42, timer: timerFixture({ minutes: 25 }), labels: LABELS, file })
    );

    act(() => result.current.start());
    act(() => {
      vi.advanceTimersByTime(10 * 1000);
    });

    act(() => result.current.settle(true));

    expect(file).toHaveBeenCalledTimes(1);
    expect(file.mock.calls[0]?.[0]).toBeCloseTo(10, 0);
    expect(result.current.running).toBeNull();
    expect(window.localStorage.getItem(STORE_KEY)).toBeNull();
    expect(document.body.classList.contains('tasks-focus-immersed')).toBe(false);
  });

  it('files nothing on settle(true) when logTime is off — the mirror of the run-end case above', () => {
    const file = vi.fn();
    const { result } = renderHook(() =>
      useFocusTimer({ taskId: 42, timer: timerFixture({ minutes: 25, logTime: false }), labels: LABELS, file })
    );

    act(() => result.current.start());
    act(() => {
      vi.advanceTimersByTime(10 * 1000);
    });

    act(() => result.current.settle(true));

    expect(file).not.toHaveBeenCalled();
    expect(result.current.running).toBeNull();
  });

  it('files nothing when discarded', () => {
    const file = vi.fn();
    const { result } = renderHook(() =>
      useFocusTimer({ taskId: 42, timer: timerFixture({ minutes: 25 }), labels: LABELS, file })
    );

    act(() => result.current.start());
    act(() => {
      vi.advanceTimersByTime(10 * 1000);
    });

    act(() => result.current.settle(false));

    expect(file).not.toHaveBeenCalled();
    expect(result.current.running).toBeNull();
  });

  it('stop() is settle(false)', () => {
    const file = vi.fn();
    const { result } = renderHook(() =>
      useFocusTimer({ taskId: 42, timer: timerFixture({ minutes: 25 }), labels: LABELS, file })
    );

    act(() => result.current.start());
    act(() => result.current.stop());

    expect(file).not.toHaveBeenCalled();
    expect(result.current.running).toBeNull();
  });
});

describe('unmount', () => {
  it('clears the interval, drops the body class and restores the title — but leaves the store alone', () => {
    const { result, unmount } = renderHook(() =>
      useFocusTimer({ taskId: 42, timer: timerFixture(), labels: LABELS, file: vi.fn() })
    );

    act(() => result.current.start());
    expect(document.title).toBe('1:00 · Focus - PiJu');

    unmount();

    expect(document.body.classList.contains('tasks-focus-immersed')).toBe(false);
    expect(document.title).toBe('Focus - PiJu');
    // ⚠️ THE STORE SURVIVES. A caller that means to end the run calls
    // `settle()` first; an ordinary unmount (the rail, the account menu) must
    // leave a live run resumable on return.
    expect(window.localStorage.getItem(STORE_KEY)).not.toBeNull();
  });
});

describe('leaving mid-run, in the same commit the next screen arrives', () => {
  // ⚠️ THE PROBE FROM THE REVIEW. Inertia remounts the whole page per visit,
  // so leaving `/focus` mid-run unmounts this hook in the SAME commit that
  // mounts the next screen; React runs a leaving tree's layout-effect
  // cleanups in the mutation phase and an arriving tree's layout effects
  // (`useChrome`'s own `document.title` write) in the layout phase right
  // after — mutation before layout, always, within one commit. A
  // `useEffect` cleanup restoring the title would run later still, in the
  // passive phase, clobbering the title the arriving screen just wrote. This
  // conditional swap — one probe standing in for the timer, a sibling
  // standing in for the next screen's own title write — reproduces exactly
  // that ordering without needing a real Inertia visit.
  //
  // Checked both ways by hand before trusting this test: on `useEffect` (the
  // pre-fix code) it fails, asserting 'Next' but finding the timer's own
  // captured title instead; on `useLayoutEffect` (the fix) it passes.
  it('restores the title before the arriving screen writes its own, never after', () => {
    let start: (() => void) | null = null;

    function TimerProbe(): null {
      const timer = useFocusTimer({ taskId: 42, timer: timerFixture(), labels: LABELS, file: vi.fn() });
      start = timer.start;
      return null;
    }

    function NextScreenProbe(): null {
      useLayoutEffect(() => {
        document.title = 'Next';
      }, []);
      return null;
    }

    function Harness({ onNextScreen }: { onNextScreen: boolean }): React.ReactElement {
      return onNextScreen ? <NextScreenProbe /> : <TimerProbe />;
    }

    const { rerender } = render(<Harness onNextScreen={false} />);

    act(() => start?.());
    expect(document.title).toBe('1:00 · Focus - PiJu');

    // The visit: Focus unmounts and the next screen mounts in the SAME
    // commit — a conditional swap at one tree position, exactly as an
    // Inertia visit replaces the whole page under `Shell`.
    rerender(<Harness onNextScreen={true} />);

    expect(document.title).toBe('Next');
  });
});


it('uses the chosen duration for only this run and rejects invalid overrides', () => {
  const timer = timerFixture({ minutes: 25 });
  const { result } = renderHook(() => useFocusTimer({ taskId: 42, timer, labels: LABELS, file: vi.fn() }));
  for (const minutes of [4, 91, 5.5, NaN]) {
    act(() => result.current.start(minutes));
    expect(result.current.running).toBeNull();
  }
  act(() => result.current.start(45));
  expect(result.current.running?.clock).toBe('45:00');
  expect(JSON.parse(localStorage.getItem(STORE_KEY)!)).toMatchObject({ minutes: 45 });
  expect(timer.minutes).toBe(25);
  act(() => result.current.stop());
  act(() => result.current.start());
  expect(result.current.running?.clock).toBe('25:00');
});
