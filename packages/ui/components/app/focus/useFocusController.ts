/**
 * The Focus screen's own logic (D1 of
 * `dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md`), lifted
 * out of the phone's `FocusScreen.tsx` so the desktop's host can share it
 * rather than reimplement it. Both hosts read `@piju/core` directly — this
 * file is the one exception to "Tier A takes only props and callbacks",
 * because it is not a view: it draws nothing, it is the screen-shaping half
 * `FocusScreen.tsx`/`Focus.tsx` (web) each used to carry on their own.
 *
 * ⚠️ WHAT MOVED, AND WHAT DID NOT. `asked`/`skipped`, the local-id → real-id
 * remap on a settled create, the settle-before-write order (Done, Stop, Not
 * now, Show me another all end the run before they write anything else), the
 * Start/Stop in-flight guard, and `doneSteps`/`busySteps` are here — the
 * phone's own docblock on why they are screen state and not the store's
 * (D5/D26 in that file) applies unchanged. What did NOT move: the 1 Hz
 * countdown (`useFocusTimer`, mobile only — the drawer's Time section shares
 * it independently of this hook) and every notification/haptic/keep-awake
 * side effect, which stay host-specific through the optional callbacks below.
 *
 * ⚠️ NO REACT NATIVE, NO DOM — only `react`'s hooks and `@piju/core`. This
 * file is imported by a phone screen and a desktop one; neither may leak into
 * the other.
 */

import { useEffect, useRef, useState } from 'react';

import type { Db } from '@piju/core/store/db';
import { FOCUS_CLAMPS, completeTask, editTask, reopenTask, scheduleTask, settleRun } from '@piju/core/actions/write';
import { realIdFor, saveFocusRun, storedFocusPrefs } from '@piju/core/store/store';
import { toggleTaskItem } from '@piju/core/prose';
import { deviceClock, type Clock } from '@piju/core/when/clock';
import { startRun } from '@piju/core/when/focusRun';
import { focusScreen, remapSkipped, skipAfter, type FocusKey, type FocusScreen as FocusScreenData } from '@piju/core/view/focus';
import type { RandomBytes } from '@piju/core/wire/batch';

export interface UseFocusControllerOptions {
  db: Db;
  /** The reader's own today (`Y-m-d`). */
  today: string;
  /** Bumped by the host on every write or sync — the one thing that re-reads `focusScreen()`. */
  revision: number;
  /** Opened on a named task — an entry point, or "Open in focus" (D22). */
  task?: FocusKey | null;
  /** The rail's workspace lens — narrows the automatic pick only, never a named task. Desktop only; the phone passes none. */
  lens?: number | null;
  /** The reader's own clock, for the day a settled run's minutes are dated on. Defaults to the device's. */
  clock?: Clock;
  /** The note a settled run's time entry carries — the host's own `labels.focusTimerNote`/`timerNote`. */
  note: string;
  now?(): number;
  random?: RandomBytes;
  /** After any write lands — the host's own `app.touch()`/revision bump. */
  onTouch(): void;
  /** A write was refused; nothing changed. */
  onFailed?(): void;
  /** The run just started — the host's own permission ask and notification scheduling; its own errors are the host's to swallow. */
  onStarted?(task: { tenantId: number; id: number; title: string }): void | Promise<void>;
  /** Every settle (Done, Stop, Not now, Show me another) — the host cancels its own banners/notifications. */
  onSettled?(): void | Promise<void>;
  /** Done actually completed the shown task. */
  onDone?(task: { tenantId: number; id: number; clientToken: string | null }): void;
}

export interface FocusStepState {
  id: number;
  title: string;
}

export interface UseFocusControllerResult {
  screen: FocusScreenData | null;
  steps: FocusStepState[];
  doneSteps: readonly number[];
  busySteps: readonly number[];
  busy: boolean;
  leaving: boolean;
  deferOpen: boolean;
  setDeferOpen(open: boolean): void;
  /** D16: the run ended early because its task was finished elsewhere or went away — fed by the host's own ticker. */
  endedElsewhere: boolean;
  markEndedElsewhere(early: boolean): void;
  focusMinutes: number;
  breakMinutes: number;
  logTime: boolean;
  onStart(minutes?: number): Promise<void>;
  onStop(): Promise<void>;
  onDone(): Promise<void>;
  onDefer(date: string): Promise<void>;
  onAnother(): Promise<void>;
  /** Whether "Show me another" has anything to take back — the phone's swipe right. */
  hasPrevious: boolean;
  /** The card "Show me another" put away last, back — see `onPrevious` below. */
  onPrevious(): Promise<void>;
  onStep(id: number, done: boolean): Promise<void>;
  /** `true` once the write lands; `false` on a no-op or a refusal — a host
   *  that wants the web's `TickAnswer` shape (`stale`/`html` on refusal, the
   *  desktop's `RenderedProse`) maps this boolean itself, the same way a
   *  plain `(index) => void` caller (the phone's `Prose`) already ignores it. */
  onTick(index: number): Promise<boolean>;
}

const keyOf = (key: FocusKey): string => `${key.tenantId}:${key.id}`;

/** The screen's own logic, host-agnostic — see the file's own docblock. */
export function useFocusController(options: UseFocusControllerOptions): UseFocusControllerResult {
  const { db, today, revision, note, onTouch } = options;
  const clock = options.clock ?? deviceClock();
  const now = options.now ?? Date.now;

  const [asked, setAsked] = useState<FocusKey | null>(options.task ? { tenantId: options.task.tenantId, id: options.task.id } : null);
  const [skipped, setSkipped] = useState<readonly FocusKey[]>([]);
  /** Every card "Show me another" put away, newest last — `onPrevious`'s own. */
  const [back, setBack] = useState<readonly FocusKey[]>([]);
  const [doneSteps, setDoneSteps] = useState<readonly number[]>([]);
  const [busySteps, setBusySteps] = useState<readonly number[]>([]);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [deferOpen, setDeferOpen] = useState(false);
  const [endedElsewhere, setEndedElsewhere] = useState(false);
  const [screen, setScreen] = useState<(FocusScreenData & { adopted: { tenantId: number; localId: number; realId: number }[] }) | null>(null);

  // ⚠️ A PHONE-MADE TASK CHANGES ID WHEN ITS CREATE SETTLES (`adoptWithin`), so
  // a local id in `asked` or `skipped` is remembered with its `client_token`
  // and re-aimed through `realIdFor` — `DrawerSheet`'s own rule, ported.
  const tokens = useRef(new Map<string, string>());
  const remember = async (key: FocusKey): Promise<void> => {
    if (key.id >= 0) return;

    const row = await db.get<{ client_token: string | null }>(
      'select client_token from tasks where tenant_id = ? and id = ?', [key.tenantId, key.id]
    );

    if (row?.client_token) tokens.current.set(keyOf(key), row.client_token);
  };

  useEffect(() => {
    if (options.task) void remember(options.task).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let alive = true;

    void (async () => {
      const adopted: { tenantId: number; localId: number; realId: number }[] = [];

      for (const [key, token] of tokens.current) {
        const [tenantId, localId] = key.split(':').map(Number);
        const realId = await realIdFor(db, tenantId, token);

        if (realId !== null) adopted.push({ tenantId, localId, realId });
      }

      const [shownAsked] = asked ? remapSkipped([asked], adopted) : [undefined];
      const read = await focusScreen(db, today, {
        asked: shownAsked, skipped: remapSkipped(skipped, adopted), now: now(), lens: options.lens,
      });

      if (alive) setScreen({ ...read, adopted });
    // A read outlived by its own unmount (the db closing under it, a host
    // screen torn down mid-flight) is not a failure worth surfacing.
    })().catch(() => undefined);

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, revision, today, asked?.tenantId, asked?.id, skipped, options.lens]);

  useEffect(() => {
    const adopted = screen?.adopted ?? [];

    if (adopted.length === 0) return;

    adopted.forEach((one) => tokens.current.delete(keyOf({ tenantId: one.tenantId, id: one.localId })));
    setAsked((was) => (was ? remapSkipped([was], adopted)[0] : was));
    setSkipped((was) => remapSkipped(was, adopted));
    setBack((was) => remapSkipped(was, adopted));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen?.adopted]);

  const [prefs, setPrefs] = useState<{ focusMinutes: number; breakMinutes: number; logTime: boolean } | null>(null);

  useEffect(() => {
    let alive = true;

    void storedFocusPrefs(db).then((read) => {
      if (alive) setPrefs(read);
    });

    return () => {
      alive = false;
    };
  }, [db, revision]);

  const focusMinutes = prefs?.focusMinutes ?? 25;
  const breakMinutes = prefs?.breakMinutes ?? 5;
  const logTime = prefs?.logTime ?? false;

  // ⚠️ SNAPSHOT PER TASK, NOT PER FETCH (D26 in `FocusScreen.tsx`).
  // `focusScreen()` returns only OPEN steps, so re-deriving this from every
  // revision bump would drop a step the instant it was ticked.
  const [steps, setSteps] = useState<FocusStepState[]>([]);
  const stepsTaskRef = useRef<number | null>(null);

  useEffect(() => {
    if (screen?.task && stepsTaskRef.current !== screen.task.id) {
      stepsTaskRef.current = screen.task.id;
      setSteps(screen.steps.map((step) => ({ id: step.id, title: step.title })));
      setDoneSteps([]);
      setBusySteps([]);
    } else if (!screen?.task) {
      stepsTaskRef.current = null;
      setSteps([]);
    }
  }, [screen?.task, screen?.steps]);

  const release = (): void => {
    setBusy(false);
    setLeaving(false);
  };

  // Done's release: the task it completed has left the screen.
  useEffect(release, [screen?.task?.tenantId, screen?.task?.id]);

  // Every settle — Done, Stop, Not now, Show me another — ends the run before
  // anything else writes, never after (the phone's own ⚠️, ported unchanged).
  const settle = async (keep: boolean): Promise<number> => {
    const filed = await settleRun(db, clock, now(), keep, note);

    await options.onSettled?.();

    return filed;
  };

  const fail = (): void => options.onFailed?.();

  // Double-press guard for Start/Stop — one ref, so a second tap mid-write is
  // dropped rather than starting or settling the run twice.
  const timerInFlight = useRef(false);

  const onStart = async (minutes = focusMinutes): Promise<void> => {
    if (!screen?.task || timerInFlight.current) return;

    if (!Number.isInteger(minutes) || minutes < FOCUS_CLAMPS.minMinutes || minutes > FOCUS_CLAMPS.maxMinutes) { fail(); return; }
    timerInFlight.current = true;
    const shown = { tenantId: screen.task.tenantId, id: screen.task.id };

    try {
      const run = startRun({
        tenantId: shown.tenantId, taskId: shown.id, minutes, breakMinutes, now: now(), random: options.random,
      });

      await saveFocusRun(db, run);
      // The run belongs to its task (D5): name it, so `askedIsDone` can say so.
      setAsked(shown);
      setEndedElsewhere(false);
      await remember(shown);
      onTouch();

      try {
        await options.onStarted?.({ tenantId: shown.tenantId, id: shown.id, title: screen.task.title });
      } catch {
        // Nothing to tell the reader: the run started, only its banners did not.
      }
    } catch {
      fail();
    } finally {
      timerInFlight.current = false;
    }
  };

  const onStop = async (): Promise<void> => {
    if (timerInFlight.current) return;

    timerInFlight.current = true;

    try {
      await settle(false);
      onTouch();
    } catch {
      fail();
    } finally {
      timerInFlight.current = false;
    }
  };

  // ⚠️ DONE KEEPS `busy` UNTIL THE SHOWN TASK CHANGES (the effect above), not
  // until its write resolves: the re-read lands after, and a second tap in
  // between would complete the same task twice. A failure releases at once.
  const onDone = async (): Promise<void> => {
    if (!screen?.task || busy) return;

    const shown = screen.task;

    setBusy(true);
    setLeaving(true);

    try {
      await settle(true);

      const row = await db.get<{ client_token: string | null }>(
        'select client_token from tasks where tenant_id = ? and id = ?',
        [shown.tenantId, shown.id]
      );

      await completeTask(db, shown.tenantId, shown.id);
      setEndedElsewhere(false);
      onTouch();
      options.onDone?.({ tenantId: shown.tenantId, id: shown.id, clientToken: row?.client_token ?? null });
    } catch {
      release();
      fail();
    }
  };

  const onDefer = async (date: string): Promise<void> => {
    if (!screen?.task || busy) return;

    setBusy(true);
    setLeaving(true);

    try {
      await settle(false);
      await scheduleTask(db, screen.task.tenantId, screen.task.id, { due_date: date });
      onTouch();
    } catch {
      fail();
    } finally {
      release();
    }
  };

  const onAnother = async (): Promise<void> => {
    if (!screen?.task || leaving) return;

    const shown = { tenantId: screen.task.tenantId, id: screen.task.id };

    setBusy(true);
    setLeaving(true);

    try {
      await settle(false);
      await remember(shown);
      setAsked(null);
      setEndedElsewhere(false);
      setSkipped((was) => skipAfter(screen.wrapped ? [] : was, shown));
      setBack((was) => [...was, shown]);
      onTouch();
    } catch {
      fail();
    } finally {
      release();
    }
  };

  // ⚠️ THE PHONE'S SWIPE RIGHT, AND NO NEW ORDER: it pops the last card
  // `onAnother` put away and names it, so exactly that card comes back — not
  // whatever ranks first once unskipped (a named task rarely does). Its own
  // stack, not `skipped`: once the queue wraps, `skipAfter` keeps a duplicate's
  // FIRST copy, so the skip list's tail is no longer the card shown last.
  const onPrevious = async (): Promise<void> => {
    const shown = back[back.length - 1];

    if (!screen?.task || leaving || shown === undefined) return;

    setBusy(true);
    setLeaving(true);

    try {
      await settle(false);
      setAsked(shown);
      setEndedElsewhere(false);
      setBack((was) => was.slice(0, -1));
      setSkipped((was) => was.filter((key) => keyOf(key) !== keyOf(shown)));
      onTouch();
    } catch {
      fail();
    } finally {
      release();
    }
  };

  const onStep = async (id: number, done: boolean): Promise<void> => {
    if (!screen?.task || busySteps.includes(id)) return;

    setBusySteps((was) => [...was, id]);

    try {
      await (done ? reopenTask(db, screen.task.tenantId, id) : completeTask(db, screen.task.tenantId, id));
      setDoneSteps((was) => (done ? was.filter((existing) => existing !== id) : [...was, id]));
      onTouch();
    } catch {
      fail();
    } finally {
      setBusySteps((was) => was.filter((existing) => existing !== id));
    }
  };

  const onTick = async (index: number): Promise<boolean> => {
    if (!screen?.task || screen.description === null) return false;

    const next = toggleTaskItem(screen.description, index);

    if (next === null) return false;

    try {
      await editTask(db, screen.task.tenantId, screen.task.id, { description: next });
      onTouch();

      return true;
    } catch {
      fail();

      return false;
    }
  };

  return {
    screen, steps, doneSteps, busySteps, busy, leaving, deferOpen, setDeferOpen,
    endedElsewhere, markEndedElsewhere: setEndedElsewhere,
    focusMinutes, breakMinutes, logTime,
    onStart, onStop, onDone, onDefer, onAnother, hasPrevious: back.length > 0, onPrevious, onStep, onTick,
  };
}
