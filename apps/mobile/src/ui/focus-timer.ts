/**
 * The Focus screen's own clock.
 *
 * ⚠️ RECONCILES, NEVER FILES. `reconcileRun` (`@piju/core/actions/write`) owns
 * every filing rule — D15, D16, D25 — and this hook only asks for it: once on
 * mount and on every `app.revision` (a foreground sync, another screen's
 * write), and once a second while this screen is mounted, because a run is
 * timed from stored deadlines, not from ticks (D13). What it hands back is the
 * countdown to draw.
 *
 * ⚠️ `onPhaseChange` IS THE SEAM FOR M2, NOT A NOTIFICATION CALL. `reconcileRun`
 * answers `'settled'` (the run ended, or its task went away or was finished
 * elsewhere — D16) or `'phase'` (focus crossed into break) or `null`. A
 * notification host cancels or reschedules from that answer; this file knows
 * nothing about `expo-notifications`.
 */

import { useEffect, useRef, useState } from 'react';

import { reconcileRun } from '@piju/core/actions/write';
import { readFocusRun, storedFocusRun } from '@piju/core/store/store';
import type { FocusRun } from '@piju/core/when/focusRun';
import { phaseAt } from '@piju/core/when/focusRun';
import { focusLabels } from '@piju/ui/focus-labels';

import { useApp } from './state';

export interface RunningTimer {
  clock: string;
  phase: string;
}

/**
 * E (drawer Time section): the one live run's own task, or null. There is one
 * `focus_run` row database-wide (`schema.ts` V20's `check (id = 1)`), so a
 * caller elsewhere than the run's own task reads this to draw "running on
 * another task" rather than a clock that looks like it is theirs.
 */
export interface RunOwner {
  tenantId: number;
  taskId: number;
}

/** `mm:ss` until `endsAt`, rounded UP to whole seconds (so 0:00 only at the end), never negative. */
function clockUntil(endsAt: number, now: number): string {
  const seconds = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const minutes = Math.floor(seconds / 60);

  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

/**
 * Reconciles the stored run on every revision and every second, and hands
 * back the countdown. `onPhaseChange` fires whenever `reconcileRun` answered
 * something other than null; `early` is true for a `'settled'` that came
 * before the run's end — its task was finished elsewhere or went away (D16).
 */
export function useFocusTimer(
  onPhaseChange?: (event: 'settled' | 'phase', early: boolean) => void
): { running: RunningTimer | null; owner: RunOwner | null } {
  const app = useApp();
  const labels = focusLabels(app.locale);
  const [now, setNow] = useState(() => Date.now());
  const [run, setRun] = useState<FocusRun | null>(null);
  const onPhaseChangeRef = useRef(onPhaseChange);

  onPhaseChangeRef.current = onPhaseChange;

  const reconcile = (at: number): void => {
    void (async () => {
      // `storedFocusRun` answers live runs only, so a run held here that then
      // settles ended before its time: D16's "finished elsewhere, or gone".
      const before = await storedFocusRun(app.db, at);
      const answer = await reconcileRun(app.db, app.clock, at, labels.focusTimerNote);

      if (answer) {
        onPhaseChangeRef.current?.(answer, answer === 'settled' && before !== null);
        app.touch();
      }

      setRun(await readFocusRun(app.db));
    })().catch((error: unknown) => {
      // A refused tx (a pull mid-write) is retried by the next tick.
      if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn('[focus]', error);
    });
  };

  // Launch and every foreground sync or write — `app.revision`'s reason.
  useEffect(() => {
    const at = Date.now();

    setNow(at);
    reconcile(at);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.db, app.revision]);

  // The 1 s tick, while this screen is mounted (D13: no pause).
  useEffect(() => {
    const timer = setInterval(() => {
      const at = Date.now();

      setNow(at);
      reconcile(at);
    }, 1000);

    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.db]);

  if (run === null) {
    return { running: null, owner: null };
  }

  const phase = phaseAt(run, now);

  if (phase === 'over') {
    // ⚠️ FIX ROUND, FINDING 2: STILL NAMES THE OWNER. `reconcileRun` leaves a
    // drawer run past its ceiling running rather than auto-filing it — this
    // read is unfiltered (`readFocusRun`, not `storedFocusRun`) precisely so
    // the host can still offer Stop rather than a Start over a clock nobody
    // has stopped yet. A Focus run reaching `'over'` is auto-settled inside
    // the SAME reconcile pass above, so it is already gone by the time this
    // runs — this branch is reachable for a drawer run only.
    return { running: null, owner: { tenantId: run.tenantId, taskId: run.taskId } };
  }

  return {
    running: {
      clock: clockUntil(phase === 'focus' ? run.focusEndsAt : run.breakEndsAt, now),
      phase: phase === 'focus' ? labels.focusTimerFocusPhase : labels.focusTimerBreakPhase,
    },
    owner: { tenantId: run.tenantId, taskId: run.taskId },
  };
}
