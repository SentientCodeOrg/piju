/**
 * The Today card's whole running-timer story, in one place — the Tier B half
 * of `resources/js/web/runChip.ts`, ported for the React Home
 * (`home-props-contract-rev2.md` §3.7.3(c), §21.3; the user's PORT-not-inject
 * call, 2026-09-07). `RunChip.tsx`/`RunPresence.tsx` (batch 8l, Tier A) draw
 * two states and fire callbacks; this file is the one piece of container
 * state both of them are drawn FROM, and the door for every write either of
 * them can make.
 *
 * ⚠️ ONE RUN PER PAGE, HELD IN ONE PLACE. `web/runChip.ts:14-19`: "a run drawn
 * per chip would be the same fact written a dozen times, free to disagree
 * with itself." `run` below is that one piece of state; every `RunChip`'s
 * `state` is `row.taskId === run?.taskId ? 'running' : 'idle'`, derived by
 * the CALLER (`RunChipSlot`, batch 8h) from the `run`/`face` this file hands
 * out through `children` — never held per-chip, and never re-derived here a
 * second way.
 *
 * ⚠️ THE FACE IS DERIVED, NEVER ACCUMULATED — see `./runClock.ts`'s own
 * docblock for the arithmetic and the SSR reasoning. This file owns none of
 * it directly; it reads `clock`/`face` off `useRunClock` and never calls
 * `runChip()`'s `elapsedSeconds`/`faceOf` itself outside a handler.
 *
 * ⚠️ A SWAP IS SEQUENCED, NEVER PARALLEL. `doStop(null)` THEN, inside its OWN
 * `.then`, `doStart(...)` — because one run per admin is a unique key on
 * `task_time_runs` (`web/runChip.ts:49-53`). Fired together, the start would
 * meet the old run's unique key while it was still open and be refused,
 * leaving the reader with the clock they pressed ▶ to leave.
 *
 * ⚠️ THE STOP CARRIES `started_at` — the run's own identity, said back
 * exactly as the server spelt it, because one run per admin makes the start
 * enough to name it; without it the server would file the figure against
 * whatever is running NOW (a tab left open on Tuesday, or a swap raced from
 * another tab) rather than refusing the mismatch. And `block_id` rides ONLY
 * when the press came out of a cluster (`stop(blockId)` with a non-null
 * `blockId` — a `RunChip` inside a block on this card); the presence line's
 * own `onStop` calls `stop(null)`, because it stands inside no planned hour
 * (`run-presence.blade.php`'s own rule, §16.53).
 *
 * ⚠️ PAST `RUNAWAY_SECONDS` A STOP PROPOSES NO FIGURE AT ALL — read off
 * `runChip()`'s `bankedMinutes()`, never retyped; `null` back means "open the
 * task and say what it was worth," not a capped, plausible number. The SAME
 * refusal gates the swap question before anything is asked, matching
 * `web/runChip.ts`'s own `askAboutSwap()`.
 *
 * ⚠️ THE SWAP QUESTION IS THE ONE SENTENCE THIS FILE COMPOSES, and it stays
 * in the `js` lang group, read through `web/t.ts` — `run_swap_title`,
 * `run_swap_body` (`:title`/`:amount`), `run_swap_confirm`. The server
 * genuinely cannot write it: when it renders a chip it does not know which
 * OTHER task the reader will still have running by the time they press it.
 *
 * ⚠️ `amountSaid()` WAS THE BARE FLOOR AND IS NOT ANY MORE — THE GAP CLOSED
 * ITSELF IN ROUND 3. It used to prefer `window.TasksAgenda.durationLabel()`
 * (a localised "1h30") and fall back to `minutes + t('duration_unit_minute')`
 * whenever `TasksAgenda` was missing; `web/seams.ts` opened no door to that
 * global, so this page took the fallback every time and said "90m" where the
 * rest of the product said "1h 30m". Round 3 deleted `agenda.js` and pointed
 * `web/runChip.ts` at `ui/app/mine/agendaCalc.ts`'s own `durationLabel()`,
 * an import rather than a global — so there is no door to open, no page that
 * can be missing it, and this one now says what every other one says. The
 * fallback is still spelled below for a minutes value the label refuses.
 *
 * ⚠️ `web/runChip.ts` NEVER BINDS ON THIS PAGE, AND THAT IS WHY THIS FILE OWNS
 * THE WRITES ITSELF RATHER THAN CALLING `window.TasksRunChip.stop()` etc.
 * Its DOM guard (`document.querySelector('[data-run-presence]')`) finds
 * nothing here — NOT (only) because there is no Blade template on an
 * Inertia page, but because `RunPresence.tsx` deliberately never draws that
 * exact attribute (`data-run-presence-react` instead — see that file's own
 * docblock, right on the `dataSet` line).
 *
 * ⚠️ THIS WAS WRONG, ONCE, FOR EXACTLY THE REASON THAT PARENTHETICAL MATTERS.
 * `RunPresence.tsx` used to draw the bare vanilla name. `./runClock.ts`'s own
 * `useRunClock` dynamically imports `web/runChip.ts` — for its PURE half only —
 * the moment ANY page (Home, `/plan`, `/mine`'s agenda) has a run, which
 * means the module really is on every page this file mounts on, at exactly
 * the moment a run starts. Its guard then found the React line, bound its
 * LIVE half to it, and `presence.hidden = run === null` — the MODULE's own
 * `run`, always `null` here since every write in this file goes through
 * `write.ts`'s `post()`, never `window.TasksRunChip` — hid the presence line
 * for as long as anything was running. Reported as "it used to appear on top
 * of the page, now it doesn't"; fixed 2026-09-15 by giving Tier A its own
 * marker. This paragraph stays true only for as long as that stays true.
 *
 * So the module ships only its pure half — `runChip()`
 * (`web/seams.ts`) types exactly that pure half and nothing past it
 * (§10.4's own "five members are absent, not four"). There is no `rescan` to
 * call and no live half to reach for; every POST below is `write.ts`'s
 * `post()`, never `window.TasksRunChip`.
 *
 * ⚠️ RESYNC FROM `props.run` IS VALUE-KEYED, NEVER REFERENCE-KEYED — but the
 * guard against re-deriving a stale skew lives in `./runClock.ts`'s own
 * effect (keyed on the `(taskId, startedAt, elapsedSeconds)` triple), not
 * here. This file's own effect below simply re-adopts `props.run` whenever
 * it changes, UNLESS a press of ours is on the wire (`busyRef`) — the same
 * guard `web/runChip.ts`'s `refound()` keeps around its own DOM re-find, for
 * the same reason: markup (here, a prop) that reflects the page as it stood
 * BEFORE the server was told about a press still in flight would take away
 * the run this tab just started or stopped, and that press's own answer
 * puts the right state back a moment later regardless.
 */

import React, { useEffect, useRef, useState } from 'react';

import { RunPresence, type OpenRun, type RunPresenceLabels } from '@piju/ui/components/app/run/RunPresence';
import { confirmThen, flash, runChip as runChipSeam, type RunChip as RunChipSeam } from '../../seams';
import { t } from '../../t';
import { post, type Json } from '../../write';
import { useRunClock, type RunClock } from './runClock';

export interface RunHostParts {
  /** The one run on the page, or `null`. Compare a row's own `taskId` against `run?.taskId` to derive that row's `state` — never held per-chip. */
  run: OpenRun | null;
  /** The one ticked face — feed it to every `RunChip` and it is already inside `presence`. `''` while `run === null`. */
  face: string;
  /** `<RunPresence>`, already wired to `run`/`face` and this host's own stop/discard. Render it exactly where the vanilla partial sat, always — it draws nothing at `run === null` but stays mounted, never conditionally rendered (`RunPresence.tsx`'s own rule). */
  presence: React.ReactNode;
  /** Press ▶. `title` is the row's own words, carried forward until the server's next answer replaces it — `/timer/start` answers no title of its own. Asks the swap question and sequences stop-then-start on its own when another run is already open; does nothing when the pressed chip is already the one running (a press racing a repaint). */
  start(taskId: number, title: string): void;
  /** Press ⏹. `blockId` from a `RunChip`'s own cluster; `null` from the presence line, which stands inside no planned hour. */
  stop(blockId: number | null): void;
  /** Press ✕. */
  discard(): void;
  /**
   * Press ⏸/▶ on the held toggle — pauses a going run, resumes a held one,
   * `run.paused` says which; no argument, like `discard()`, because there is
   * at most one open run and it is always this admin's own. Does nothing
   * while `run === null` or a write of ours is already on the wire. Gated
   * the same way `stop` is (`canStop` — see `RunPresence.tsx`'s own
   * docblock on why pause/resume needs exactly that permission and no
   * eleventh wire key of its own).
   *
   * ⚠️ OPTIONAL ON THE TYPE, NEVER ABSENT IN PRACTICE — this `RunHost`
   * always hands one out (see the `children({ …, togglePause: … })` call
   * below); the `?` exists only so a hand-rolled `RunHostParts` stub built
   * before 2026-09-15 (elsewhere in this tree, mid-edit at the same time)
   * keeps type-checking without this file reaching into it. Call it as
   * `parts.togglePause?.()`.
   */
  togglePause?(): void;
}

export interface RunHostProps {
  /** `cards.today_plan.run` — `TodayPlanCard.run`, `HomeScreen::openRun()`'s ten keys. The server's answer at this render; this file owns every change from here on (see this file's own docblock on the resync rule). */
  run: OpenRun | null;
  /** `labels.runStop`/`runDiscard`/`runPresence`/`runPause`/`runResume` — the five strings `RunPresence` draws. `runStart` is a `RunChip`'s own and travels with each row instead; this host never draws a ▶ itself. */
  labels: RunPresenceLabels;
  /** A Tier A component knows what an icon is on no platform — the same render prop `RunChip`/`RunPresence` themselves take. */
  icon: (glyph: string) => React.ReactNode;
  /** Device hosts provide their bearer-authenticated timer endpoints. */
  write?: typeof post;
  testID?: string;
  children: (parts: RunHostParts) => React.ReactNode;
}

/**
 * `runPayload()`'s own shape — `/timer/start`, `/timer/pause` and
 * `/timer/resume` all answer `{ timer: runPayload($run) }`, the SAME six/
 * seven keys either way (`TaskTimeService::runPayload()`'s own `@return`),
 * so the one interface reads all three responses.
 */
interface TimerBody {
  task_id?: unknown;
  started_at?: unknown;
  elapsed_seconds?: unknown;
  unattended?: unknown;
  proposed_minutes?: unknown;
  paused?: unknown;
}

/** `web/runChip.ts`'s own floor for `amountSaid()` — see this file's own docblock on why this is never anything but the floor here. */
function amountSaid(minutes: number): string {
  return `${minutes}${t('duration_unit_minute')}`;
}

/**
 * ⚠️ FROZEN WHILE PAUSED — THE SAME RULE `runClock.ts`'s OWN `face` KEEPS,
 * RESTATED HERE FOR THE MINUTES A STOP OR A SWAP BANKS. `clock`'s skew
 * still ticks against `Date.now()` after a pause — `runFrom()` is a plain
 * instant-plus-skew and knows nothing about `paused` — so reading
 * `seam.elapsedSeconds(clock, Date.now())` unconditionally here would let a
 * run paused at lunchtime and stopped (or swapped away) after it bank the
 * whole gap as worked time: exactly the defect
 * `TaskTimeService::runPayload()`'s own docblock states the feature exists
 * to prevent, reached from the client side instead of the server's.
 * `run.elapsedSeconds` is already the server's own frozen reading
 * (`runPayload()`: `accrued_seconds` alone while paused), so this reads
 * that instead of re-deriving anything from `clock` at all.
 */
function frozenElapsedSeconds(run: OpenRun, clock: RunClock, seam: RunChipSeam): number {
  return run.paused ? run.elapsedSeconds : seam.elapsedSeconds(clock, Date.now());
}

export function RunHost(props: RunHostProps): React.ReactElement {
  const [run, setRun] = useState<OpenRun | null>(props.run);
  const send = props.write ?? post;

  // ⚠️ ONE FLAG FOR EVERY WRITE (start, stop, discard, pause, resume) —
  // `web/runChip.ts`'s own `wire()`/`busy`: two presses a moment apart both
  // pass a client-side "nothing is running" read and the second is refused
  // server-side, which reads as the product refusing something the reader
  // plainly may do. A `ref`, not `useState` — gating a press needs no
  // render of its own.
  const busyRef = useRef(false);

  // See this file's own docblock — resync from a fresh server reading,
  // skipped only while a press of ours is on the wire.
  useEffect(() => {
    if (busyRef.current) return;

    setRun(props.run);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.run]);

  const { clock, face } = useRunClock(run);

  function settle(next: OpenRun | null): void {
    setRun(next);
  }

  function doDiscard(): void {
    busyRef.current = true;

    void send('/timer/discard', {}).then((result) => {
      busyRef.current = false;

      if (result.kind === 'refused') {
        flash(result.error ?? t('save_failed'));

        return;
      }

      settle(null);
    });
  }

  function attemptDiscard(): void {
    if (busyRef.current) return;

    doDiscard();
  }

  /**
   * `/timer/pause`'s and `/timer/resume`'s answer, folded onto the run
   * already held — both endpoints send `{ timer: runPayload($run) }`, the
   * same shape `doStart()` reads, so this is that same defensive parsing
   * restated for an UPDATE rather than a fresh run: everything not on the
   * wire (`title`, `elapsedSaid`, `canStop`, `canDiscard`) is carried
   * forward from `current` rather than invented.
   */
  function applyTimerUpdate(current: OpenRun, timer: TimerBody | undefined): OpenRun | null {
    if (timer === undefined || typeof timer.task_id !== 'number' || typeof timer.started_at !== 'string' || typeof timer.paused !== 'boolean') {
      return null;
    }

    return {
      ...current,
      taskId: timer.task_id,
      startedAt: timer.started_at,
      elapsedSeconds: typeof timer.elapsed_seconds === 'number' ? timer.elapsed_seconds : current.elapsedSeconds,
      unattended: typeof timer.unattended === 'boolean' ? timer.unattended : current.unattended,
      proposedMinutes: typeof timer.proposed_minutes === 'number' ? timer.proposed_minutes : current.proposedMinutes,
      paused: timer.paused,
    };
  }

  /**
   * ⚠️ ONE FUNCTION, ONE OF TWO PATHS — never two near-duplicate handlers.
   * `/timer/pause` and `/timer/resume` are the SAME write (fold the
   * server's fresh `runPayload()` reading onto the run this host already
   * holds) with only the direction differing, which is the client-side
   * mirror of `RunPresence.tsx`'s/`RunChip.tsx`'s own "one button that
   * changes face and label, not two controls."
   */
  function writeTogglePause(path: '/timer/pause' | '/timer/resume'): void {
    if (run === null) return;

    const current = run;

    busyRef.current = true;

    void send(path, {}).then((result) => {
      busyRef.current = false;

      if (result.kind === 'refused') {
        flash(result.error ?? t('save_failed'));

        return;
      }

      if (result.kind === 'queued') {
        // See `doStart()`'s own comment — unreachable in practice, handled
        // only so this stays exhaustive.
        return;
      }

      const next = applyTimerUpdate(current, result.body.timer as TimerBody | undefined);

      if (next === null) {
        flash(t('save_failed'));

        return;
      }

      settle(next);
    });
  }

  function attemptTogglePause(): void {
    if (busyRef.current) return;
    if (run === null) return;

    writeTogglePause(run.paused ? '/timer/resume' : '/timer/pause');
  }

  function doStop(blockId: number | null): Promise<boolean> {
    if (run === null) {
      flash(t('run_stop_gone'), 'warning');

      return Promise.resolve(false);
    }

    const seam = runChipSeam();

    // ⚠️ `clock.taskId !== run.taskId` IS ALSO "NOT READY", NOT A DIFFERENT
    // CASE. `useRunClock`'s own clock is derived asynchronously (an effect,
    // for the SSR reasons `runClock.ts` documents) — for one commit after a
    // fresh `settle()` (a swap's own start, most likely) `run` can already
    // name the new task while `clock` still holds the previous run's skew.
    // Trusting `clock` in that window would bank the OLD run's minutes
    // against the NEW run's `started_at`, sent as one body. Refusing and
    // asking the reader to press again is the honest answer; the window is a
    // render, not a duration anybody can reliably hit twice.
    if (seam === undefined || clock === null || clock.taskId !== run.taskId) {
      // The module every clock on this card runs its arithmetic through has
      // not loaded (`./runClock.ts`'s own dynamic import) — nothing below
      // can be computed honestly without it. `RunHost.tsx`'s own docblock:
      // this is the "not yet ticking" window, expected to close within a
      // render or two of mount and long before a press is realistic.
      flash(t('save_failed'));

      return Promise.resolve(false);
    }

    const minutes = seam.bankedMinutes(frozenElapsedSeconds(run, clock, seam));

    if (minutes === null) {
      flash(t('run_stop_unattended'), 'warning');

      return Promise.resolve(false);
    }

    const body: Json = {
      minutes,
      entry_date: seam.dayOf(clock.startedAtMs),
      note: null,
      // ⚠️ SAID BACK EXACTLY AS THE SERVER SPELT IT — see this file's own
      // docblock. Never reformatted, never re-derived from `clock`.
      started_at: run.startedAt,
    };

    // ⚠️ ABSENT, NEVER `block_id: null` — `TimeEntryRequest`'s `nullable`
    // rule accepts either, but this is the sentence "I am not telling you
    // about a block" rather than "there is no block" (`web/runChip.ts:941-948`).
    if (blockId !== null) {
      body.block_id = blockId;
    }

    busyRef.current = true;

    return send('/timer/stop', body).then((result) => {
      busyRef.current = false;

      if (result.kind === 'refused') {
        flash(result.error ?? t('save_failed'));

        return false;
      }

      settle(null);

      return true;
    });
  }

  function attemptStop(blockId: number | null): void {
    if (busyRef.current) return;

    void doStop(blockId);
  }

  function doStart(taskId: number, title: string): void {
    busyRef.current = true;

    void send(`/items/${taskId}/timer/start`, {}).then((result) => {
      busyRef.current = false;

      if (result.kind === 'refused') {
        flash(result.error ?? t('save_failed'));

        return;
      }

      if (result.kind === 'queued') {
        // `/items/{task}/timer/start` is not one of the two paths
        // `write.ts`'s own docblock names as fabricating a queued 202 —
        // unreachable in practice, handled only so this stays exhaustive
        // (`SpaceCreateHost.tsx`'s own precedent).
        return;
      }

      const timer = result.body.timer as TimerBody | undefined;

      if (timer === undefined || typeof timer.task_id !== 'number' || typeof timer.started_at !== 'string') {
        flash(t('save_failed'));

        return;
      }

      // ⚠️ `title` FILLED IN LOCALLY, NEVER LEFT BLANK — the start endpoint
      // answers a run with no words of its own
      // (`TaskTimeService::runPayload()` carries no `title`); the only
      // honest name until the next payload is the one the reader just
      // pressed, exactly `web/runChip.ts`'s `nameFrom()`. `canStop`/
      // `canDiscard` are `true`: the route is gated `module:module_tasks,
      // edit`, so a successful start already proves edit rights, and
      // discarding needs nothing at all.
      //
      // ⚠️ `paused` READ OFF THE RESPONSE, NEVER HARDCODED — `runPayload()`
      // sends it on every timer endpoint including this one (always `false`
      // fresh off a start, but read rather than assumed, the same defensive
      // parsing every other field here already gets).
      settle({
        taskId: timer.task_id,
        startedAt: timer.started_at,
        elapsedSeconds: typeof timer.elapsed_seconds === 'number' ? timer.elapsed_seconds : 0,
        title,
        elapsedSaid: '',
        canStop: true,
        canDiscard: true,
        unattended: typeof timer.unattended === 'boolean' ? timer.unattended : false,
        proposedMinutes: typeof timer.proposed_minutes === 'number' ? timer.proposed_minutes : null,
        paused: typeof timer.paused === 'boolean' ? timer.paused : false,
      });
    });
  }

  function attemptStart(taskId: number, title: string): void {
    if (busyRef.current) return;

    if (run === null) {
      doStart(taskId, title);

      return;
    }

    // Already running here — the ▶ is hidden on that chip, so this is a
    // press that raced a repaint. `web/runChip.ts`'s own `pressedStart()`:
    // doing nothing is the honest answer.
    if (run.taskId === taskId) return;

    const seam = runChipSeam();

    // See `doStop()`'s own comment on why a mismatched `clock.taskId` is
    // "not ready" too, not a different case.
    if (seam === undefined || clock === null || clock.taskId !== run.taskId) {
      flash(t('save_failed'));

      return;
    }

    const minutes = seam.bankedMinutes(frozenElapsedSeconds(run, clock, seam));

    if (minutes === null) {
      flash(t('run_stop_unattended'), 'warning');

      return;
    }

    confirmThen({
      title: t('run_swap_title'),
      body: t('run_swap_body', { title: run.title, amount: amountSaid(minutes) }),
      confirm: t('run_swap_confirm'),
      icon: 'fa-stopwatch',
      onConfirm: () => {
        // ⚠️ SEQUENCED — see this file's own docblock. No block: the reader
        // is pressing ▶ on THIS row, and the clock being stopped was
        // started somewhere else; this cluster's own block says nothing
        // true about it (`web/runChip.ts:1090-1101`).
        void doStop(null).then((stopped) => {
          if (stopped) doStart(taskId, title);
        });
      },
    });
  }

  const presence = (
    <RunPresence
      run={run}
      face={face}
      labels={props.labels}
      icon={props.icon}
      onStop={() => attemptStop(null)}
      onDiscard={attemptDiscard}
      onTogglePause={attemptTogglePause}
      testID={props.testID === undefined ? undefined : `${props.testID}-presence`}
    />
  );

  return (
    <>
      {props.children({
        run,
        face,
        presence,
        start: attemptStart,
        stop: attemptStop,
        discard: attemptDiscard,
        togglePause: attemptTogglePause,
      })}
    </>
  );
}
