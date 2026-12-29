/**
 * `useRunClock` — the skew-corrected clock every `RunChip` and the one
 * `RunPresence` read from.
 *
 * ⚠️ THE REAL `web/runChip.ts`, NEVER A STUB. Imported once, statically, for
 * this whole file — mirrors `resources/js/web/__tests__/seams.test.ts`'s own
 * reasoning: a stub is an assertion that the pure half looks a certain way,
 * and the one thing worth proving here is that this hook reads the REAL
 * `elapsedSeconds`/`faceOf` rather than a plausible reimplementation of its
 * own. `window.TasksRunChip` is a global the module writes at module scope,
 * once, and keeps for this whole file; the "before it has loaded" test removes
 * it from `window` directly (`seams.test.ts`'s own technique) rather than
 * fighting the module cache to simulate a document where the import has not
 * resolved yet.
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import '../../../runChip';

import { useRunClock } from '../runClock';
import type { OpenRun } from '@piju/ui/components/app/run/RunPresence';

function runFixture(overrides: Partial<OpenRun> = {}): OpenRun {
  return {
    taskId: 7,
    startedAt: '2026-09-07T09:00:00.000Z',
    elapsedSeconds: 0,
    title: 'Draft the quarterly letter',
    elapsedSaid: '0:00',
    canStop: true,
    canDiscard: true,
    unattended: false,
    proposedMinutes: 0,
    // A run is unpaused unless a test says otherwise — `OpenRun.paused`,
    // added 2026-09-15 with the pause verb.
    paused: false,
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('before web/runChip.ts has loaded', () => {
  it('draws the server-said words, never an empty clock', () => {
    const saved = (window as unknown as { TasksRunChip?: unknown }).TasksRunChip;

    delete (window as unknown as { TasksRunChip?: unknown }).TasksRunChip;

    const run = runFixture({ elapsedSeconds: 600, elapsedSaid: '10m' });
    const { result } = renderHook(() => useRunClock(run));

    expect(result.current.clock).toBeNull();
    expect(result.current.face).toBe('10m');

    (window as unknown as { TasksRunChip?: unknown }).TasksRunChip = saved;
  });

  it('answers empty, never `elapsedSaid`, when nothing is running', () => {
    const { result } = renderHook(() => useRunClock(null));

    expect(result.current.clock).toBeNull();
    expect(result.current.face).toBe('');
  });
});

describe('the skew', () => {
  it('draws AND would bank a run right even though the browser clock reads slow', () => {
    const startedAtMs = Date.parse('2026-09-07T09:00:00.000Z');

    vi.useFakeTimers();
    // The browser's own clock reads five minutes after the start — slow by
    // five minutes against what the server measured when it built this
    // payload.
    vi.setSystemTime(startedAtMs + 5 * 60 * 1000);

    // The SERVER's own reading: ten real minutes had genuinely passed when
    // this payload was built (`HomeScreen::openRun()`'s `elapsedSeconds`).
    const run = runFixture({ elapsedSeconds: 600, elapsedSaid: '10m' });

    const { result } = renderHook(() => useRunClock(run));

    // `web/runChip.ts` is already on `window` (the static import above), so the
    // clock-deriving effect takes its synchronous branch — no dynamic
    // import to await, `clock` is already populated by the time
    // `renderHook` returns.
    expect(result.current.clock).not.toBeNull();

    // §16.52b, drawn: despite the browser's own clock reading only five
    // minutes since the start timestamp, the skew closes the gap and the
    // face reads the true ten.
    expect(result.current.face).toBe('10:00');

    // §16.52b, banked: one more real minute passes (the browser's clock,
    // still five minutes slow, now reads six minutes after the start).
    act(() => {
      vi.advanceTimersByTime(60 * 1000);
    });

    expect(result.current.face).toBe('11:00');
  });

  it('never accumulates — the face after a long gap matches a fresh derivation, not a sum of ticks', () => {
    const startedAtMs = Date.parse('2026-09-07T09:00:00.000Z');

    vi.useFakeTimers();
    vi.setSystemTime(startedAtMs);

    const run = runFixture({ elapsedSeconds: 0, elapsedSaid: '0:00' });
    const { result } = renderHook(() => useRunClock(run));

    expect(result.current.face).toBe('0:00');

    // A throttled background tab, or a machine that slept: forty real
    // minutes pass in one jump, no intermediate ticks fired.
    act(() => {
      vi.advanceTimersByTime(40 * 60 * 1000);
    });

    expect(result.current.face).toBe('40:00');
  });

  it('stops ticking once the run ends, and shows nothing for `null`', () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-09-07T09:00:00.000Z'));

    const run = runFixture({ elapsedSeconds: 0, elapsedSaid: '0:00' });
    const { result, rerender } = renderHook(({ run }: { run: OpenRun | null }) => useRunClock(run), {
      initialProps: { run } as { run: OpenRun | null },
    });

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(result.current.face).toBe('0:05');

    rerender({ run: null });

    expect(result.current.clock).toBeNull();
    expect(result.current.face).toBe('');

    // Advancing further must not resurrect a face for a run that is gone —
    // the interval was torn down with the clock.
    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(result.current.face).toBe('');
  });

  it('re-derives the skew fresh for a genuinely new run, never carrying the old one forward', () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-09-07T09:00:00.000Z'));

    const first = runFixture({ taskId: 1, elapsedSeconds: 0, elapsedSaid: '0:00' });
    const { result, rerender } = renderHook(({ run }: { run: OpenRun | null }) => useRunClock(run), {
      initialProps: { run: first as OpenRun | null },
    });

    act(() => {
      vi.advanceTimersByTime(3 * 60 * 1000);
    });

    expect(result.current.face).toBe('3:00');

    // A swap: a different task, a different start, a fresh server reading
    // of nought.
    const second = runFixture({ taskId: 2, startedAt: '2026-09-07T09:03:00.000Z', elapsedSeconds: 0, elapsedSaid: '0:00' });

    rerender({ run: second });

    expect(result.current.face).toBe('0:00');
  });

  /**
   * ⚠️ THE ASSERTION THIS TEST EXISTS FOR — added 2026-09-15 with the pause
   * verb. `elapsedSeconds()`/`runFrom()` know nothing about `paused`; a
   * `face` that kept deriving from `clock`/`Date.now()` regardless would
   * read '7:00' after the two minutes below, drawing a number the server's
   * own `TaskTimeService::runPayload()` does not agree with (it stops
   * advancing the instant a run is paused). A single render at
   * `paused: true` would pass whether or not the clock is actually frozen —
   * this test ADVANCES time before asserting, which a merely-once-rendered
   * assertion cannot catch.
   */
  it('holds the face at the server reading while paused, even as real time passes', () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-09-07T09:00:00.000Z'));

    const run = runFixture({ elapsedSeconds: 300, elapsedSaid: '5:00', paused: true });
    const { result, rerender } = renderHook(({ run }: { run: OpenRun | null }) => useRunClock(run), {
      initialProps: { run: run as OpenRun | null },
    });

    expect(result.current.face).toBe('5:00');

    // Two real minutes pass while the clock is held.
    act(() => {
      vi.advanceTimersByTime(2 * 60 * 1000);
    });

    // ⚠️ THE RERENDER IS LOAD-BEARING, NOT DECORATION. With no interval
    // running while paused (this file's own `setInterval` effect skips it
    // entirely), a hook that merely never RE-RENDERS would report the same
    // stale `face` regardless of whether the underlying formula still knows
    // how to freeze — proving nothing about the fix. Forcing a fresh
    // evaluation with the SAME `(taskId, startedAt, elapsedSeconds)` triple
    // (so the clock-deriving effect does not re-derive anything either) is
    // what actually exercises the `face` expression's own `run.paused`
    // branch against a `Date.now()` that has genuinely moved on.
    rerender({ run: { ...run } });

    expect(result.current.face).toBe('5:00');
  });

  /**
   * ⚠️ A RESUME IS A FRESH READING, NEVER A STALE RESYNC IGNORED BY THE
   * TRIPLE-KEYED EFFECT ABOVE. `resumeRun()` rebases `started_at` to the
   * resume instant while keeping `elapsed_seconds` at the just-paused
   * figure (`TaskTimeService::resumeRun()`'s own docblock) — a genuinely
   * different `(taskId, startedAt, elapsedSeconds)` triple from the paused
   * reading, so it must re-enter the clock-deriving effect and start
   * ticking again from the frozen baseline, not sit inert as though nothing
   * had changed.
   */
  it('resumes ticking from the frozen baseline the moment paused flips back, off the new startedAt', () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-09-07T09:00:00.000Z'));

    const paused = runFixture({
      taskId: 7,
      startedAt: '2026-09-07T08:00:00.000Z',
      elapsedSeconds: 300,
      elapsedSaid: '5:00',
      paused: true,
    });
    const { result, rerender } = renderHook(({ run }: { run: OpenRun | null }) => useRunClock(run), {
      initialProps: { run: paused as OpenRun | null },
    });

    expect(result.current.face).toBe('5:00');

    const resumed = runFixture({
      taskId: 7,
      startedAt: '2026-09-07T09:00:00.000Z',
      elapsedSeconds: 300,
      elapsedSaid: '5:00',
      paused: false,
    });

    rerender({ run: resumed });

    // Still 5:00 the instant it resumes — no jump either way.
    expect(result.current.face).toBe('5:00');

    act(() => {
      vi.advanceTimersByTime(90 * 1000);
    });

    // And now it moves: the frozen 5:00 plus the 1:30 that has genuinely
    // passed since the resume — never stuck, never a sum of the OLD skew.
    expect(result.current.face).toBe('6:30');
  });

  it('a resync with the SAME reading never re-derives the skew from a moved `Date.now()`', () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-09-07T09:00:00.000Z'));

    const run = runFixture({ elapsedSeconds: 0, elapsedSaid: '0:00' });
    const { result, rerender } = renderHook(({ run }: { run: OpenRun | null }) => useRunClock(run), {
      initialProps: { run },
    });

    act(() => {
      vi.advanceTimersByTime(2 * 60 * 1000);
    });

    expect(result.current.face).toBe('2:00');

    // A fresh OBJECT — a resync from a page reload's props — carrying the
    // exact same `(taskId, startedAt, elapsedSeconds)` triple. If this
    // re-entered `runFrom()` with `Date.now()` now two minutes later than
    // the first derivation, the freshly-computed skew would be two minutes
    // smaller and the face would jump backward to `0:00`.
    rerender({ run: { ...run } });

    expect(result.current.face).toBe('2:00');
  });
});
