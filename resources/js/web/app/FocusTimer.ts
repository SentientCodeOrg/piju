/**
 * A run of the Focus timer — the port of `resources/js/app/focus-timer.js`
 * (481 lines) behind one hook, `useFocusTimer`.
 *
 * ⚠️ A RUN BELONGS TO THE TASK IT WAS STARTED ON — `focus-timer.js`'s own
 * opening line, unchanged. Leaving that task ends it: the container's own
 * Done handler settles a run with `keep: true` before it writes and reloads,
 * "Not now" and "Show me another" settle with `false` before they write or
 * visit. A countdown that carried on past that point would be timing one
 * piece of work and filing it against another.
 *
 * ⚠️ A COMPLETED RUN MAY BE WRITTEN DOWN; AN ABANDONED ONE NEVER IS. Reaching
 * the end is the only thing that files a WHOLE run; finishing the task early
 * files the part actually worked, which `settle(true)` does; Stop — `settle
 * (false)` — and "Not now"/"Show me another" mean "I am not doing this now"
 * and none of the three write anything.
 *
 * ⚠️ NOTHING IS FILED UNLESS `timer.logTime` SAYS SO — `FocusTimerPreferences`'s
 * own answer to whether this reader has ticked the box in Settings › Focus.
 * `task_time_entries` is what a workspace reports hours from, and a timer that
 * filed into it by default would change what that table means for everybody
 * at once. THIS HOOK IS THE GATE: `file` is never called — not when a run
 * reaches its end, not from `settle(true)` — unless `timerRef.current.logTime`
 * is true. A version of this file once left the gate to the caller and said so
 * here; that caller (`Focus.tsx`'s own `file`) never checked it either, and a
 * reader who had never touched Settings › Focus got a time entry the moment a
 * run finished. `Focus.tsx`'s `file` now carries the same check as a seatbelt
 * — belt and braces, not the only belt — and separately floors the seconds to
 * minutes and refuses to file under one; its own docblock says which of the
 * two is which.
 *
 * ⚠️ AND THE CLEANUP THAT RESTORES THE TITLE IS A `useLayoutEffect` CLEANUP,
 * NOT A `useEffect` ONE. Inertia remounts the whole page per visit — a fresh
 * `key` (`@inertiajs/core`'s `router.js`: `key: preserveState ? current.key :
 * Date.now()`) — so leaving `/focus` mid-run unmounts this hook in the SAME
 * COMMIT that mounts whatever screen comes next. Within one commit React runs
 * a LEAVING tree's layout-effect cleanups in the mutation phase and an
 * ARRIVING tree's layout effects (`useChrome`'s own `document.title` write) in
 * the layout phase that follows — mutation before layout, always — so a
 * `useLayoutEffect` cleanup here restores the captured title BEFORE the next
 * screen writes its own. A `useEffect` cleanup runs in the passive phase,
 * scheduled for after that layout phase has already committed, and restoring
 * the title there means overwriting the title the next screen just wrote —
 * "24:57 · Focus - PiJu" left sitting in the tab of whatever the reader
 * actually navigated to. The interval-clearing and body-class cleanup move
 * to the same effect for the same reason they always lived beside the
 * title's own capture and restore: one lifecycle, not two.
 *
 * ⚠️ THE DEADLINE IS AN ABSOLUTE TIME, NOT A COUNT OF TICKS. A tab in the
 * background is throttled to roughly one timer a second at best and stops
 * entirely when the machine sleeps, so a run measured by counting intervals
 * finishes late by however long the reader looked away. What is stored is
 * when the run ENDS; every tick is a subtraction from `Date.now()`.
 *
 * ⚠️ NO `requestFullscreen()`. A body class is the whole of the immersion —
 * `focus-timer.js`'s own words: taking the whole screen hides the reader's
 * clock and their own tabs, cannot be restored after a reload without a fresh
 * gesture, and is refused outright in an iframe and on iOS Safari. `Shell.tsx`
 * and the rest of the chrome read no state from this hook at all; the class
 * this hook toggles is `body.tasks-focus-immersed`, and ONLY that one — never
 * the tokens `Shell.tsx`'s own `syncBodyClass` composes from `bodyClass`/
 * `appShell`/`section`, so the two writers never fight over the same class
 * list.
 *
 * ⚠️ SURVIVES A RELOAD, KEYED TO THE TASK, COMPARED AS A STRING. The store is
 * `localStorage['app.focus.run']`, unchanged in shape from the Blade page's
 * own —`{ taskId, minutes, phase, startedAt, endsAt }` — and every read and
 * write is wrapped in try/catch, because a browser in private mode can throw
 * on the accessor itself. `taskId` is compared with `String(...)` on both
 * sides: the Blade page wrote `run.taskId` from a DOM attribute, which is
 * always a string, so a run IT left running must still resume under this
 * hook, and a stored run belonging to a different task is dropped rather than
 * resumed.
 *
 * ⚠️ THE TITLE IS CAPTURED ONCE PER MOUNT, NOT ONCE PER RUN. `focus-timer.js`
 * captured `document.title` a single time when its module first ran, before
 * ANY run had started, and never again — including the moment a finished
 * focus phase chains straight into its own break, which must not re-capture
 * the countdown-carrying title it is busy overwriting. `titleWasRef` mirrors
 * that: set only if it is still empty, the first time a run starts or
 * resumes, and read from thereafter for as long as this component is mounted.
 * It is captured AFTER `useChrome`'s own layout effect has written the page's
 * title — `Focus.tsx` calls `useChrome` before `useFocusTimer`, and React
 * runs a component's effects in call order, so by the time this hook's own
 * effects can touch `document.title` the suffix is already on it.
 *
 * ⚠️ SSR-SAFE: NOTHING TOUCHES `window`/`document`/`localStorage` OUTSIDE AN
 * EFFECT OR A CALLBACK. Every function below that reads or writes one of them
 * is only ever invoked from `useEffect`, an interval callback it started, or
 * a callback this hook hands back to its caller — never from the render body.
 *
 * ⚠️ NO "REBIND". `focus-timer.js`'s `rebind()` existed because "Show me
 * another" used to fetch the next card and splice it into the SAME document,
 * leaving `root` pointed at a node no longer on screen. An Inertia visit
 * replaces the whole tree with a fresh mount of this hook instead — the
 * library `swapTo()` stood in for — so there is nothing left to repoint: the
 * mount effect below runs exactly once per task, with `taskId` fixed for the
 * life of the component.
 */

import { useLayoutEffect, useRef, useState } from 'react';

import { countdownLabel } from '@piju/core/when';

import { flash } from '../seams';
import type { FocusLabels, FocusTimer } from '@piju/ui/components/app/index';

import { FOCUS_CLAMPS } from '@piju/core/view/focus';

const STORE_KEY = 'app.focus.run';

interface StoredRun {
  taskId: number | string;
  minutes: number;
  phase: 'focus' | 'break';
  startedAt: number;
  endsAt: number;
}

/** Every read guarded — a browser in private mode can throw on the accessor itself. */
function readStore(): StoredRun | null {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);

    if (raw === null) {
      return null;
    }

    const run = JSON.parse(raw) as Partial<StoredRun> | null;

    if (run && run.taskId !== undefined && run.taskId !== null && typeof run.endsAt === 'number') {
      return run as StoredRun;
    }

    return null;
  } catch {
    return null;
  }
}

function writeStore(run: StoredRun | null): void {
  try {
    if (run === null) {
      window.localStorage.removeItem(STORE_KEY);

      return;
    }

    window.localStorage.setItem(STORE_KEY, JSON.stringify(run));
  } catch {
    // A run that cannot be remembered still runs for as long as this page
    // stays mounted. Losing it on reload is worse than not starting.
  }
}

export interface UseFocusTimerOptions {
  taskId: number | null;
  timer: FocusTimer;
  labels: FocusLabels;
  /** Seconds actually worked, capped to the run's own length. The caller
   *  floors to minutes and refuses to file under one — see `Focus.tsx`. */
  file: (seconds: number) => void;
}

export interface UseFocusTimerRunning {
  clock: string;
  phase: string;
}

export interface UseFocusTimerResult {
  running: UseFocusTimerRunning | null;
  start(minutes?: number): void;
  stop(): void;
  /** `keep`: file what was worked (Done). `false`: discard (Stop, Not now, Show me another). */
  settle(keep: boolean): void;
}

export function useFocusTimer(options: UseFocusTimerOptions): UseFocusTimerResult {
  const { taskId, timer, labels, file } = options;

  const [running, setRunning] = useState<UseFocusTimerRunning | null>(null);

  // Read fresh inside the interval/effect closures below without re-running
  // them: `taskId` is fixed for a mount, but `timer`/`labels`/`file` are new
  // object/function identities every render of the container.
  const timerRef = useRef(timer);
  timerRef.current = timer;
  const labelsRef = useRef(labels);
  labelsRef.current = labels;
  const fileRef = useRef(file);
  fileRef.current = file;

  const titleWasRef = useRef<string | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopTicking = (): void => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  };

  const present = (on: boolean): void => {
    document.body.classList.toggle('tasks-focus-immersed', on);
  };

  const captureTitle = (): void => {
    if (titleWasRef.current === null) {
      titleWasRef.current = document.title;
    }
  };

  const restoreTitle = (): void => {
    if (titleWasRef.current !== null) {
      document.title = titleWasRef.current;
    }
  };

  function paint(run: StoredRun | null): void {
    if (run === null) {
      setRunning(null);
      restoreTitle();

      return;
    }

    const secondsLeft = (run.endsAt - Date.now()) / 1000;
    const clock = countdownLabel(secondsLeft);
    const phase = run.phase === 'break' ? labelsRef.current.timerBreakPhase : labelsRef.current.timerFocusPhase;

    setRunning({ clock, phase });

    // ⚠️ IN THE TAB TITLE TOO, BOTH PHASES — see the file's own docblock.
    document.title = `${clock} · ${titleWasRef.current ?? document.title}`;
  }

  function runFor(minutes: number, phase: 'focus' | 'break'): void {
    if (taskId === null) {
      return;
    }

    captureTitle();

    const now = Date.now();
    const run: StoredRun = { taskId, minutes, phase, startedAt: now, endsAt: now + minutes * 60 * 1000 };

    writeStore(run);
    present(phase !== 'break');
    stopTicking();
    intervalRef.current = setInterval(tick, 1000);
    tick();
  }

  function tick(): void {
    const run = readStore();

    if (run === null || String(run.taskId) !== String(taskId)) {
      stopTicking();
      present(false);
      paint(null);

      return;
    }

    if (Date.now() < run.endsAt) {
      paint(run);

      return;
    }

    stopTicking();
    writeStore(null);
    present(false);
    paint(null);

    if (run.phase === 'break') {
      flash(labelsRef.current.timerBreakOver);

      return;
    }

    // ⚠️ THE RUN REACHED ITS END — the one thing that files a whole run.
    // `startedAt`, not the nominal length: a machine asleep through the last
    // ten minutes did not work them. GATED ON `timer.logTime` — see the
    // file's own docblock; `flash` still runs either way, since the run
    // ending is worth saying regardless of whether it gets written down.
    if (timerRef.current.logTime) {
      fileRef.current(Math.min(run.minutes * 60, (Date.now() - run.startedAt) / 1000));
    }
    flash(labelsRef.current.timerDone, 'success');

    if (timerRef.current.breakMinutes > 0) {
      runFor(timerRef.current.breakMinutes, 'break');
    }
  }

  const start = (minutes?: number): void => {
    if (minutes !== undefined && (!Number.isInteger(minutes) || minutes < FOCUS_CLAMPS.minMinutes || minutes > FOCUS_CLAMPS.maxMinutes)) return;
    runFor(minutes ?? timerRef.current.minutes, 'focus');
  };

  const settle = (keep: boolean): void => {
    const run = readStore();

    stopTicking();
    writeStore(null);
    present(false);
    paint(null);

    // ⚠️ GATED ON `timer.logTime` TOO — see the file's own docblock.
    if (run !== null && keep && run.phase !== 'break' && timerRef.current.logTime) {
      fileRef.current(Math.min(run.minutes * 60, (Date.now() - run.startedAt) / 1000));
    }
  };

  const stop = (): void => settle(false);

  // Resume a run left for this task; drop one left for another. Runs once —
  // `taskId` is fixed for the life of a mount, an Inertia visit to a
  // different task remounts this hook fresh rather than changing the prop
  // under it.
  //
  // ⚠️ `useLayoutEffect`, NOT `useEffect` — see the file's own docblock. The
  // whole point is the CLEANUP: a `useLayoutEffect` cleanup runs in the
  // mutation phase of the commit that unmounts this hook, which — for an
  // Inertia visit away from a running `/focus` — is the SAME commit that
  // mounts the next screen and runs ITS layout effects (`useChrome`'s title
  // write) in the phase right after. A `useEffect` cleanup would run later
  // still, in the passive phase, and clobber that title back to this run's
  // own. Nothing in the effect body itself needs the layout phase — it is
  // here only so its cleanup is.
  useLayoutEffect(() => {
    const run = readStore();

    if (run !== null && String(run.taskId) !== String(taskId)) {
      writeStore(null);
    } else if (run !== null) {
      captureTitle();
      present(run.phase !== 'break');
      stopTicking();
      intervalRef.current = setInterval(tick, 1000);
      tick();
    }

    return () => {
      // ⚠️ THE STORE IS LEFT ALONE. A caller that means to end the run calls
      // `settle()` itself before this unmounts (Done, Not now, Show me
      // another); an ordinary navigation away — the rail, the account menu —
      // must leave a live run resumable, which is the whole point of keeping
      // it in `localStorage` rather than component state.
      stopTicking();
      present(false);
      restoreTitle();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId]);

  return { running, start, stop, settle };
}
