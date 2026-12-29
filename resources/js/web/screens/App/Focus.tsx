/**
 * Focus — the container half. Everything between the app bar and the page
 * edge is `FocusView`, imported from the barrel at `../../../ui/app` rather
 * than from its own file (see that barrel's own docblock for why) — a Tier A
 * component that takes props and callbacks and knows nothing below,
 * mirroring `Activity.tsx` and `Stats.tsx` next door. `FocusController::show()`
 * already built every sentence, date, glyph and href this screen draws — see
 * `scratchpad/focus-props-contract.md` — so this file moves no data of its
 * own; it is Inertia, the timer, the confetti and the four writes.
 *
 * ⚠️ THE MASTHEAD STAYS HERE, ON PURPOSE, THE WAY IT STAYS IN `Activity.tsx`.
 * `AppBarPage` portals into anchors the shell's bar draws — `ReactDOM.
 * createPortal` has no native counterpart — and it names `title` and the one
 * chip (`chips.lead`, "One thing at a time."). No actions: the Blade masthead
 * had none either.
 *
 * ⚠️ `icon()` IS THE ONLY TRANSLATION FROM THE WIRE TO THE VIEW, same as
 * every other work-surface screen. Every glyph `FocusProps` carries travels as
 * a full Font Awesome class string, because Tier A cannot draw an `<i>`
 * itself.
 *
 * ⚠️ ONE WRITE HELPER, `../../write`, FOR ALL FIVE ENDPOINTS THIS SCREEN
 * TOUCHES — Done, Not now, a step (either direction), a checkbox in the
 * brief, and the timer's own filed entry. See §3.5 and `write.ts`'s own
 * docblock: the outbox fabricates a queued answer for exactly the two paths
 * Done and a step post to, and a caller that read it as an ordinary Inertia
 * response would blank the page over a write that had actually been taken.
 * Reads still go through Inertia (`router.visit`); nothing here calls the
 * browser's own transport directly.
 *
 * ⚠️ `busy`, `busySteps`, `doneSteps` AND `leaving` ARE PROPS ON THE VIEW,
 * NOT LOCAL TO IT — `TrashView.tsx`'s own rule, repeated here because it is
 * exactly as true: each one reflects the OUTCOME of a write this file made,
 * which is knowledge that belongs to whatever ran the request, never to a
 * child component's own render.
 *
 * ⚠️ `busy` IS NEVER RELEASED ON SUCCESS. Done and "Not now" both end in a
 * full reload of this same page — the next task, or this one wrapped up — so
 * the button staying disabled costs nothing: the document that drew it is
 * about to be replaced. A step is released either way, because its second
 * press is a different act (a reopen), never a repeat of the first.
 *
 * ⚠️ THE TIMER IS SETTLED BEFORE THE WRITE OR THE VISIT, NEVER AFTER — ported
 * from `focus.js`'s own comment at the same spot. Read at press time, not at
 * load, because a run's fate depends on which button was pressed: Done keeps
 * the minutes (finishing early is an outcome), "Not now" and "Show me
 * another" throw them away (neither means the work happened).
 *
 * ⚠️ THE RELOAD IS `router.visit(window.location.href, { replace: true })`,
 * NEVER A FRESH URL THIS FILE BUILDS. The current address already carries
 * `?skip=`, `?task=` and `?workspace=` exactly as `window.location.reload()`
 * carried them on the Blade page — re-asking the SAME url is what lets
 * `askedIsDone` answer "the task you named is done, here is another" rather
 * than silently losing the reader's own choice of task. `replace: true`
 * mirrors a reload leaving no new history entry for a card that is not a new
 * place, only a new answer to the same question.
 *
 * ⚠️ THE CHEER IS LOADED DYNAMICALLY, ON MOUNT, AND ONLY READ THROUGH
 * `../../cheer/load` — the `blade-island-deferred-react` rule. It is a module
 * now rather than the `window.TasksCheer` side-effect script it was, and
 * `load.ts` holds both the one `import()` and the synchronous "has it landed
 * yet" answer; the planner's two drawers call the same `loadCheer()` for the
 * day-close confetti, and a second caller gets a resolved promise, not a
 * second chunk. Every call this file makes is optional-chained: a page that
 * fails to load the chunk still completes a task or a step exactly as it does.
 *
 * ⚠️ TWO DESTINATIONS, PER THE CONTRACT'S OWN SPLIT. "Show me another" and the
 * lens note's clear are `router.visit` — this page under another question.
 * "Open as a page" is `window.location.assign` — a Blade destination,
 * `/t/{id}`.
 *
 * ⚠️ `immersed` IS COMPUTED HERE, NOT RETURNED BY THE TIMER HOOK. The
 * contract's own type for `useFocusTimer` answers `{ running, start, stop,
 * settle }` and nothing else, so this file derives the one boolean `FocusView`
 * needs from `running.phase` against `labels.timerFocusPhase` — the exact
 * string `useFocusTimer` itself paints into `running.phase` for a focus run —
 * rather than growing the hook's own return shape to carry a second copy of
 * the same fact.
 *
 * ⚠️ `file()` FLOORS TO MINUTES AND REFUSES UNDER ONE, HERE, NOT IN THE HOOK
 * — AND CARRIES ITS OWN `timer.logTime` CHECK, belt-and-braces to
 * `useFocusTimer`'s own gate (see that hook's own docblock: it is the one
 * place that decides whether `file` is called at all, for a run's own end
 * and for `settle(true)` alike). `useFocusTimer` hands this callback the raw
 * elapsed SECONDS, capped to the run's own length; this file still floors to
 * minutes and refuses to file under one, because that judgement — a claim of
 * "1 minute" for twenty seconds nobody would have made by hand — belongs
 * beside the endpoint and the note text, both of which are this file's own
 * to know.
 *
 * ⚠️ THE DEFER PANEL'S OPEN STATE LIVES HERE, NOT IN THE VIEW — `FocusView`'s
 * own docblock says why: dismissing it on an outside click or Escape needs a
 * document-level listener, which is the container's job, and a container
 * cannot own the dismissal of state it cannot see. `deferOpen`/
 * `onDeferToggle` are REQUIRED props on `FocusViewProps`. While `deferOpen`
 * is true, one effect closes it on a `pointerdown` that lands outside
 * `[data-testid="focus-defer-panel"]` and `[data-testid="focus-not-now"]`
 * (the toggle button itself), and another closes it on `Escape`; both are
 * registered only while open and removed the moment it closes or this screen
 * unmounts. `busy` (Done or Not now already in flight) closes it outright —
 * a write underway is not a moment to be choosing a different date.
 *
 * ⚠️ `void appShell; void bodyClass;` — READ BY THE LAYOUT, NOT THE SCREEN.
 * Named here only so a future edit spreading `Props` does not silently drop
 * them, exactly as `Activity.tsx` and `Stats.tsx` do.
 *
 * ⚠️ "THE DECK FILES THE CARD" REPLACES THE CONFETTI ON THIS SCREEN'S OWN
 * FINISH, AND "Show me another" GETS A REAL DECK MOVE INSTEAD OF A DIM-AND-
 * SNAP. Decisions 3 and 9 of sub-plan §13 — no travel on `leaving`, and
 * the cheer read through a seam rather than redrawn here — are unchanged in
 * shape; what changes is that `cheer()` now owns four more entry points
 * (`finish`, `leave`, `arrive`, `restore`, all WAAPI on the DOM node,
 * `web/cheer/`'s own docblock) and this file plays them at the moments Blade's
 * `focus.js` played `.is-leaving`/`.is-arriving`. `done()` is untouched:
 * Plan's day-close drawer still calls it.
 *
 * ⚠️ `arriving` IS A MODULE-LEVEL VARIABLE, NOT `useState`, BECAUSE THE THING
 * IT SURVIVES IS A REMOUNT. `router.visit` — Done's reload and "Show me
 * another" alike — remounts this whole screen (§13's own review: "Inertia
 * remounts the page per visit"), which resets every `useState` a component
 * held. A flag that has to say "the PREVIOUS mount was in the middle of a
 * finish or a swap" to the NEXT mount cannot live in the mount it is
 * describing; it has to live in the module, which one Inertia visit does not
 * reload. Read once on mount and reset to `null` immediately after — see the
 * effect below — so a remount within the SAME finish or swap (React Strict
 * Mode's double-invoke) plays the arrival once, not twice.
 *
 * ⚠️ THE CARD AND ITS LIPS ARE FOUND BY `testID` AT THE MOMENT THEY ARE
 * NEEDED, NEVER CACHED IN A `ref`. Done, "Show me another" and the arrival
 * effect each query `[data-testid="focus-card"]` / `focus-lip-1` /
 * `focus-lip-2` fresh; every one of the three tolerates a `null` (no card
 * when `task` is null, no lips when `more` is false or the deck is
 * immersed), exactly as `cheer()`'s own optional-chained calls tolerate a
 * missing module.
 *
 * ⚠️ THE PREFETCH IS CONDITIONAL, AND IT IS FLUSHED THE MOMENT THE VISIT IT
 * WAS MADE FOR IS OVER — BECAUSE A CACHED PAGE THAT OUTLIVES ITS SWAP IS A
 * COMPLETED TASK COMING BACK. Warming Inertia's cache for the next card is
 * the right trade while the leave animation plays: the round trip travels
 * under the hold, exactly as Blade's `swapTo()` ran its `fetch` beside its
 * `held` timer (`Promise.all([asked, held])`). What makes it dangerous is
 * what `@inertiajs/core` does with that entry afterwards. The cache is
 * consulted by ANY visit whose params match, and `paramsAreEqual` ignores
 * `replace`, `preserveState` and every callback — so Done's own
 * `router.visit(window.location.href, { replace: true })` matches a prefetch
 * of that same url. `use()` keeps a non-single-use entry rather than spending
 * it, and `process()` skips its usual `router.flush(page.url)` when the
 * response `wasPrefetched`, so consuming the entry does not clear it either.
 * Nothing else clears it in between: every write on this screen goes out
 * through `write.ts`'s own `fetch`, which Inertia never sees and which
 * therefore invalidates no cache tag. Put together: a reader who pressed
 * "Show me another" and then finished the task that arrived, inside the
 * lifetime of that entry, was handed the PRE-COMPLETION snapshot back — the
 * task they had just closed, drawn again as open, with the server none the
 * wiser. Two lines answer it. The entry is only ever created when there is a
 * hold to hide the request under (`hold > 0`, below), and
 * `router.flush(skipHref, {})` — the same href and the same options object
 * the prefetch was given, which is what `getPrefetchParams` hashes — runs in
 * that visit's own `onFinish`, whether it succeeded or failed. `cacheFor` is
 * five seconds rather than ten for the same reason: it is cover for one
 * animation, not a cache anybody is meant to hit twice.
 *
 * ⚠️ AND `leave()` IS ASKED BEFORE THE PREFETCH, NOT AFTER — WHICH IS ALSO
 * WHAT KILLED THE DOUBLE REQUEST. `router.prefetch` registers its request in
 * a microtask (it waits for the current page to be set), so on the path where
 * there is no hold at all — a reader who asked for less movement, or a
 * browser with no Web Animations — the synchronous `router.visit` that
 * followed went out BEFORE the prefetch had registered, and the page was
 * asked for twice. Asking `leave()` first and prefetching only when it
 * answers a hold means that reader makes exactly one request, and the
 * prefetch exists only where there is an animation for it to travel under.
 *
 * ⚠️ A VISIT THAT NEVER LANDS GETS THE CARD BACK. `finish()` and `leave()`
 * both END at `opacity: 0` under `fill: 'forwards'`, with `pointer-events:
 * none` on the card — which is right while a visit is on its way, and a
 * blank frozen page with a stuck `busy` if that visit is refused, cancelled
 * or never answered. So every visit this file starts carries
 * `onHttpException` and `onNetworkError` — the two hooks that actually exist
 * in this Inertia; `router.on('exception')` does not, and `Activity.tsx`'s
 * own docblock carries the check — and each of them calls
 * `cheer()?.restore(card, lips)`, clears `arriving` and releases both flags.
 *
 * ⚠️ AND IT FLASHES NOTHING, ON EITHER PATH, ON PURPOSE. `labels.failed` says
 * the act could not be done and nothing has changed, which after a Done whose
 * POST already landed is simply untrue: the task IS closed; it is the page
 * asking for the next one that failed. Saying it would be telling somebody
 * their finished work did not happen. What they get instead is the card back
 * and the buttons live — and pressing Done again re-asks the server, which
 * refuses an already-completed task in its own sentence, which is the honest
 * one. The swap's failure needs even less: the card is there, "Show me
 * another" is enabled again, and nothing was written at all.
 *
 * ⚠️ BOTH ACTS CLAIM BOTH FLAGS, AND EVERY HANDLER REFUSES ON EITHER. Done
 * and "Not now" set `leaving` as well as `busy`; "Show me another" sets
 * `busy` as well as `leaving`. Disabled buttons are not enough on their own:
 * `.tasks-focus.is-leaving`'s `pointer-events: none` is a mouse rule, and
 * Return on a focused `Pressable` does not hit-test at all — so without the
 * second flag "Show me another" could start a competing visit in the middle
 * of a finish, and Done could close the task the reader had just asked to be
 * shown past.
 *
 * ⚠️ THE ARRIVAL RUNS FROM A `useLayoutEffect`, SYNCHRONOUSLY WHENEVER
 * `cheer()` IS ALREADY THERE. `arrive()`'s opening keyframe IS the snap to
 * the promoted lip's shape (`web/cheer/`'s own docblock) — nothing draws the
 * card that way beforehand — so it reads as a snap only if `animate()` runs
 * before the browser paints this mount. Every visit after the first has the
 * module already: it is evaluated once per document and one Inertia visit
 * does not reload it. The `import()` fallback is the hard-load case alone,
 * where `arriving` is `null` anyway and there is no arrival to draw.
 *
 * ⚠️ AND THE ARRIVAL'S SHAPE IS DECIDED BY WHAT IS ON SCREEN NOW, NEVER BY
 * WHICH ACT QUEUED IT. A swap lands on the empty plate as easily as a finish
 * does — the last task on the list, skipped past — so the effect asks `empty`
 * rather than `arriving`'s own value, and animates
 * `[data-testid="focus-empty"]` with no lips either way.
 *
 * ⚠️ THE HOLD TIMERS LIVE IN A REF AND ARE CLEARED ON UNMOUNT, AND CLEARING
 * ONE CLEARS `arriving` WITH IT. Pressing Done and then a rail link inside
 * the 440ms hold must not fire a `router.visit` back to Focus over the page
 * the reader actually asked for, and must not leave a finish queued for
 * whenever they next come here. A timer that has already fired takes itself
 * out of the ref first, so the ORDINARY unmount — the one that hold's own
 * visit causes — finds it empty and leaves `arriving` exactly where the press
 * put it.
 */

import { FocusNavigation } from '@piju/ui/components/app/focus/FocusNavigation';
import { focusHistory } from '../../app/focusHistory';
import { useFocusSwipe } from '../../app/useFocusSwipe';
import { openTaskPanel } from '../../app/task/taskPanelStore';
import { focusLabels } from '@piju/ui/focus-labels';
import { t, locale } from '../../../lang/store.js';
import { router, usePage } from '@inertiajs/react';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { FocusView, LensNote, type FocusProps } from '@piju/ui/components/app/index';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { useFocusTimer } from '../../app/FocusTimer';
import { RenderedProse, type TickAnswer } from '../../app/RenderedProse';
import type { AppScreenProps } from '../../app/types';
import { cheer, loadCheer } from '../../cheer/load';
import { flash as say } from '../../seams';
import { useFlash } from '../../system/useFlash';
import { post } from '../../write';
import { contextFor, toHtml } from '../../prose';
import { taskStates, toggleTaskItem } from '@piju/core/prose';

/** `boxStale` is the web's alone: desktop and phone tick through their local queue. */
interface Props extends AppScreenProps, FocusProps {
  labels: FocusProps['labels'] & { boxStale: string };
}

/**
 * What the PREVIOUS mount was doing when it handed off to this one — see the
 * file's own docblock on why this survives outside every `useState`. `null`
 * means an ordinary mount (a hard load, or a visit this file did not itself
 * start) — the arrival effect below does nothing in that case.
 *
 * ⚠️ WHICH of the two it says is a record, not an instruction. The arrival's
 * shape is read off `empty` — what is actually on screen — because a swap
 * lands on the empty plate as readily as a finish does; the value is kept
 * named rather than reduced to a boolean so the next reader of a stack trace
 * can see which press queued it.
 */
let arriving: 'finish' | 'another' | 'previous' | null = null;

/** The card and its two lips, by `testID`, at the moment they are needed. */
function deckElements(): { card: Element | null; lips: ReadonlyArray<Element | null> } {
  return {
    card: document.querySelector('[data-testid="focus-card"]'),
    lips: [
      document.querySelector('[data-testid="focus-lip-1"]'),
      document.querySelector('[data-testid="focus-lip-2"]'),
    ],
  };
}

export default function Focus({
  title,
  url,
  flash,
  appShell,
  bodyClass,
  chips,
  task,
  steps,
  description,
  prose,
  descriptionCanTick,
  wrapped,
  more,
  nextTitle,
  nextPreview,
  askedIsDone,
  skipHref,
  deferChoices,
  timer,
  empty,
  lensNote,
  labels,
}: Props): React.ReactElement {
  // See the file's own docblock.
  void appShell;
  void bodyClass;

  useChrome(url, title, 'focus');
  useFlash(flash);

  const words = focusLabels(locale());
  // The chrome URL is path-only; Inertia keeps the query trail across visits.
  const history = focusHistory(usePage().url, skipHref, task?.id);
  const nextHref = history.next;
  const [busy, setBusy] = useState(false);
  const [busySteps, setBusySteps] = useState<readonly number[]>([]);
  const [doneSteps, setDoneSteps] = useState<readonly number[]>([]);
  const [leaving, setLeaving] = useState(false);
  const [deferOpen, setDeferOpen] = useState(false);

  const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;

  /** Every hold still waiting to fire — see the unmount cleanup below. */
  const holds = useRef<number[]>([]);

  /** Wait out an animation, in a way an unmount can take back. */
  const afterHold = (ms: number, run: () => void): void => {
    const id = window.setTimeout(() => {
      holds.current = holds.current.filter((existing) => existing !== id);
      run();
    }, ms);

    holds.current = [...holds.current, id];
  };

  /**
   * The visit never landed: give the card back and say nothing.
   *
   * ⚠️ NO FLASH, ON EITHER PATH — the file's own docblock has the reasoning.
   * `labels.failed`'s "nothing has changed" is false after a Done whose POST
   * already went through, and the swap's failure has nothing to report at
   * all.
   */
  const recover = (): void => {
    const { card, lips } = deckElements();

    cheer()?.restore(card, lips);
    arriving = null;
    setBusy(false);
    setLeaving(false);
  };

  /** This same page, asked again — see the file's own docblock on the url. */
  const reload = (): void => {
    router.visit(window.location.href, {
      replace: true,
      onHttpException: recover,
      onNetworkError: recover,
    });
  };

  // ⚠️ THE CALLER'S OWN FLOOR — see the file's own docblock on why this lives
  // here and not in `useFocusTimer`.
  const file = (seconds: number): void => {
    if (task === null) return;

    // ⚠️ A SEATBELT, NOT THE BELT — `useFocusTimer` is the actual gate (see
    // its own docblock) and never calls `file` when `timer.logTime` is
    // false. Checked again anyway: a future caller sitting between the hook
    // and this file, or a hook whose own gate regresses, should find a time
    // entry refused here rather than filed for a reader who never asked for
    // one.
    if (!timer.logTime) return;

    const minutes = Math.floor(seconds / 60);

    if (minutes < 1) return;

    void post(task.writes.time, { minutes, entry_date: timer.today, note: labels.timerNote }).then((result) => {
      if (result.kind === 'refused') {
        say(labels.timerLogFailed, 'warning');
      }
    });
  };

  const focusTimer = useFocusTimer({
    taskId: task === null ? null : task.id,
    timer,
    labels,
    file,
  });

  // ⚠️ A LAYOUT EFFECT, BEFORE THE PAINT — see the file's own docblock. The
  // snap is `arrive()`'s own first keyframe and nothing else draws it, so a
  // passive effect would show the card at rest for one frame and then drop it
  // back onto the lip to travel up again.
  useLayoutEffect(() => {
    const play = (): void => {
      if (arriving === null) return;

      const direction = arriving === 'previous' ? -1 : 1;
      arriving = null;

      // ⚠️ WHAT IS ON SCREEN NOW, NOT WHICH ACT QUEUED IT. A swap lands on the
      // empty plate as readily as a finish does.
      if (empty !== null) {
        cheer()?.arrive(document.querySelector('[data-testid="focus-empty"]'), []);

        return;
      }

      const { card, lips } = deckElements();

      if (direction === -1) cheer()?.arrive(card, lips, -1);
      else cheer()?.arrive(card, lips);
    };

    // Every visit after the first: the module is evaluated once per document,
    // and one Inertia visit does not reload it.
    if (cheer() !== undefined) {
      play();

      return;
    }

    // ⚠️ AND THE BRANCH ABOVE IS NOT AN OPTIMISATION — IT IS THE SNAP. A
    // dynamic `import()` settles in a microtask even for a module the registry
    // has already evaluated, and `play()` has to run before this mount is
    // painted; awaiting the loader unconditionally would hand the reader the
    // card at rest and then drop it back onto the lip. So the promise is the
    // hard-load path alone.
    //
    // The hard-load case, and the only one that reaches here: `arriving` is
    // `null` before this module has ever run, so `play()` finds nothing queued
    // and this load is purely what puts `cheer()` in place for the FIRST
    // Done or "Show me another" on this document.
    // ⚠️ `.catch(() => {})` IS DELIBERATE — a blocked or 404'd chunk leaves
    // this screen finishing tasks with no animation, never a thrown effect.
    void loadCheer()
      .then(play)
      .catch(() => {});
  }, []);

  // ⚠️ THE HOLDS DIE WITH THE SCREEN, AND TAKE `arriving` WITH THEM — but only
  // when one was still pending. See the file's own docblock: a timer that has
  // already fired takes itself out of the ref first, so the ordinary unmount
  // (the one that hold's own visit causes) leaves the queued arrival alone.
  useEffect(
    () => () => {
      if (holds.current.length === 0) return;

      holds.current.forEach((id) => window.clearTimeout(id));
      holds.current = [];
      arriving = null;
    },
    [],
  );

  // A write in flight is not a moment to be choosing a defer date.
  useEffect(() => {
    if (busy) setDeferOpen(false);
  }, [busy]);

  // Outside pointerdown or Escape closes the "Not now" panel — see the
  // file's own docblock. Registered only while it is open.
  useEffect(() => {
    if (!deferOpen) return undefined;

    const insideDefer = (target: EventTarget | null): boolean =>
      target instanceof Element &&
      (target.closest('[data-testid="focus-defer-panel"]') !== null ||
        target.closest('[data-testid="focus-not-now"]') !== null);

    const onPointerDown = (event: PointerEvent): void => {
      if (!insideDefer(event.target)) setDeferOpen(false);
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setDeferOpen(false);
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [deferOpen]);

  // ⚠️ BOTH FLAGS, AND A GUARD ON BOTH — see the file's own docblock. `busy`
  // is what disables Done and "Not now"; `leaving` is what disables "Show me
  // another", which must not start a competing visit in the middle of a
  // finish.
  const onDone = (): void => {
    if (task === null || busy || leaving) return;

    setBusy(true);
    setLeaving(true);
    focusTimer.settle(true);

    void post(task.writes.complete, {}).then((result) => {
      if (result.kind === 'refused') {
        setBusy(false);
        setLeaving(false);
        say(result.error ?? labels.failed, 'danger');

        return;
      }

      const { card, lips } = deckElements();
      const hold = cheer()?.finish(card, lips, more) ?? 0;

      // ⚠️ SET BEFORE THE REVISIT, NEVER AFTER — the next mount's own effect
      // is what reads this, and a visit this fast can remount before a line
      // written after it would have run.
      arriving = 'finish';

      if (hold <= 0) {
        reload();

        return;
      }

      afterHold(hold, reload);
    });
  };

  const onDefer = (date: string): void => {
    if (task === null || busy || leaving) return;

    setBusy(true);
    setLeaving(true);
    focusTimer.settle(false);

    void post(task.writes.schedule, { due_date: date }).then((result) => {
      if (result.kind === 'refused') {
        setBusy(false);
        setLeaving(false);
        say(result.error ?? labels.failed, 'danger');

        return;
      }

      reload();
    });
  };

  const onAnother = (): void => {
    if (nextHref === null || busy || leaving) return;

    focusTimer.settle(false);
    setBusy(true);
    setLeaving(true);

    // ⚠️ THE ANIMATION IS ASKED FIRST, AND THE PREFETCH ONLY EXISTS IF IT
    // ANSWERED A HOLD — see the file's own docblock for both halves of why:
    // the double request on the reduced-motion path, and the cached
    // pre-completion snapshot a longer-lived entry hands back to a Done.
    const { card, lips } = deckElements();
    const hold = cheer()?.leave(card, lips) ?? 0;

    arriving = 'another';

    // ⚠️ ONE OPTIONS OBJECT FOR THE PREFETCH, THE VISIT AND THE FLUSH. The
    // cache matches a visit to a prefetch with `paramsAreEqual`, which ignores
    // `onFinish`, `onError`, `onSuccess` and the rest of the ORDINARY
    // callbacks — but NOT `onHttpException` and `onNetworkError` (checked in
    // @inertiajs/core 3.7.0's `dist/index.js`, the list under
    // `paramsAreEqual`). A visit carrying those two hooks against a prefetch
    // made with `{}` is a different request to the cache: the browser QA saw
    // the swap send a SECOND GET after the hold, the prefetch wasted. The same
    // object, the same function references, and the two compare equal.
    const options = {
      onFinish: (): void => {
        // ⚠️ THE ENTRY DIES WITH THE VISIT IT WAS MADE FOR, SUCCEEDED OR
        // NOT. `flush` takes the href and the same options object the
        // prefetch was given — that pair is what `getPrefetchParams` hashes
        // — and nothing else in Inertia clears it: `process()` skips its own
        // `router.flush(page.url)` for a prefetched response.
        router.flush(nextHref, options);
        setBusy(false);
        setLeaving(false);
      },
      onHttpException: recover,
      onNetworkError: recover,
    };

    const visit = (): void => {
      router.visit(nextHref, options);
    };

    if (hold <= 0) {
      visit();

      return;
    }

    // Blade's `swapTo()` started its `fetch` and its `held` timer together
    // (`Promise.all([asked, held])`); this is the same race, run on Inertia's
    // own cache instead of a second hand-rolled request.
    router.prefetch(nextHref, options, { cacheFor: 5000 });

    afterHold(hold, visit);
  };

  const onPrevious = (): void => {
    if (!history.previous || busy || leaving) return;
    focusTimer.settle(false);
    setBusy(true);
    setLeaving(true);
    const { card, lips } = deckElements();
    const hold = cheer()?.leave(card, lips, -1) ?? 0;
    arriving = 'previous';
    const visit = () => router.visit(history.previous!, {
      onFinish: () => { setBusy(false); setLeaving(false); },
      onHttpException: recover, onNetworkError: recover,
    });
    if (hold > 0) afterHold(hold, visit);
    else visit();
  };

  const onOpen = (): void => {
    if (task) openTaskPanel(task.id);
  };

  const onStep = (id: number, done: boolean): void => {
    if (busySteps.includes(id)) return;

    const step = steps.find((candidate) => candidate.id === id);

    if (step === undefined) return;

    setBusySteps((was) => [...was, id]);

    void post(done ? step.writes.reopen : step.writes.complete, {}).then((result) => {
      if (result.kind === 'refused') {
        say(result.error ?? labels.failed, 'danger');
      } else {
        // ⚠️ STRUCK, NOT REMOVED — the row stays either way; only how it is
        // drawn changes. `done` is the state ON SCREEN when pressed, so a
        // true here means this press just reopened it.
        setDoneSteps((was) => (done ? was.filter((existing) => existing !== id) : [...was, id]));

        // ⚠️ CLOSING ONE, NEVER REOPENING ONE — `focus.js`'s own rule. A
        // correction does not earn a celebration.
        if (!done) {
          const button = document.querySelector(`[data-testid="focus-step-${id}"]`);

          if (button !== null) cheer()?.step(button);
        }
      }

      // Released either way — a step's second press is a correction, not a
      // repeat, so nothing here stays disabled once the write lands.
      setBusySteps((was) => was.filter((existing) => existing !== id));
    });
  };

  const context = useMemo(() => contextFor(prose, { wiki: true }), [prose]);
  const descriptionHtml = useMemo(() => toHtml(description, context), [description, context]);
  const previewHtml = useMemo(() => (nextPreview ? toHtml(nextPreview.description, contextFor(nextPreview.prose, { wiki: true })) : ''), [nextPreview]);

  /**
   * ⚠️ THE DESCRIPTION AS THE SERVER LAST HELD IT — the `base` of the next
   * tick. Read and written only inside `RenderedProse`'s chained call, so two
   * quick ticks see each other: the second sends the first's stored reply.
   */
  const descriptionRef = useRef(description ?? '');
  const descriptionFor = useRef(task?.id);

  if (descriptionFor.current !== task?.id) {
    descriptionFor.current = task?.id;
    descriptionRef.current = description ?? '';
  }

  /**
   * ⚠️ ONE PARSE DRAWS THE BOX AND PICKS THE LINE (`toggleTaskItem`), and
   * `base` refuses a tick on a description somebody else moved — the index
   * protocol could tick the wrong line once two renderers counted. Plan §3.
   */
  const onTick = async (index: number, checked: boolean): Promise<TickAnswer> => {
    if (task === null) return { ok: true };

    const held = descriptionRef.current;

    if (taskStates(held)[index] === checked) return { ok: true };

    const next = toggleTaskItem(held, index);

    if (next === null) {
      say(labels.boxStale, 'danger');

      return { ok: false, stale: false, html: null };
    }

    const result = await post(task.writes.update, { description: next, base: { description: held } });

    if (result.kind === 'refused') {
      const conflicts = result.body.conflicts;
      const theirs = Array.isArray(conflicts) ? (conflicts[0] as { theirs?: unknown } | undefined)?.theirs : undefined;

      // ⚠️ `boxStale`, NOT THE REPLY'S `edit_conflict` ("everything else
      // was") — false for a write of one box. Redrawn from what is stored.
      if (typeof theirs === 'string' || theirs === null) {
        descriptionRef.current = theirs ?? '';
        say(labels.boxStale, 'danger');

        return { ok: false, stale: true, html: toHtml(theirs, context) };
      }

      say(result.error ?? labels.failed, 'danger');

      return { ok: false, stale: false, html: null };
    }

    descriptionRef.current = result.kind === 'ok' && typeof result.body.description === 'string' ? result.body.description : next;

    return { ok: true };
  };

  const running = focusTimer.running;
  const immersed = running !== null && running.phase === labels.timerFocusPhase;

  const swipe = useFocusSwipe({ enabled: !immersed && !busy && !leaving && !deferOpen,
    onNext: more ? onAnother : undefined, onPrevious: history.previous ? onPrevious : undefined });

  return (
    <>
      <AppBarPage title={title} chips={<span>{chips.lead}</span>}
        actions={task && !immersed ? <FocusNavigation previousLabel={words.focusPrevious} nextLabel={t('focus_next')}
          hasPrevious={history.previous !== null} hasNext={more && nextHref !== null} disabled={busy || leaving}
          icon={icon} onPrevious={onPrevious} onNext={onAnother} /> : null} />

      <div className={'tasks-focus' + (leaving ? ' is-leaving' : '')} data-testid="focus-surface" {...swipe}>
        {lensNote !== null && (
          <LensNote
            text={lensNote.text}
            clearLabel={lensNote.clear.label}
            icon={icon('fas fa-building')}
            clearIcon={icon('fas fa-xmark')}
            onClear={() => router.visit(lensNote.clear.href)}
          />
        )}

        <FocusView
          task={task}
          steps={steps}
          wrapped={wrapped}
          more={more}
          nextTitle={nextTitle}
          nextPreview={nextPreview ? { ...nextPreview, description: previewHtml
            ? <div inert className="tasks-focus-description is-open"><div className="tasks-markdown tasks-focus-description-body" dangerouslySetInnerHTML={{ __html: previewHtml }} /></div> : null } : null}
          askedIsDone={askedIsDone}
          deferChoices={deferChoices}
          timer={timer}
          empty={empty}
          labels={{ ...labels, openInPage: words.focusOpenTask,
            run: { duration: t('focus_run_duration'), hint: t('focus_run_duration_hint'), invalid: words.focusMinutesInvalid, start: words.focusTimerStart } }}
          description={
            descriptionHtml === '' ? null : (
              <RenderedProse expanded
                html={descriptionHtml}
                canTick={descriptionCanTick}
                moreLabel={labels.descriptionMore}
                lessLabel={labels.descriptionLess}
                onTick={onTick}
              />
            )
          }
          immersed={immersed}
          running={running}
          doneSteps={doneSteps}
          busySteps={busySteps}
          busy={busy}
          leaving={leaving}
          deferOpen={deferOpen}
          onDeferToggle={setDeferOpen}
          icon={icon}
          onDone={onDone}
          onDefer={onDefer}
          onAnother={onAnother}
          navigationSlot={null}
          onOpen={onOpen}
          onStep={onStep}
          onStart={focusTimer.start}
          onStop={focusTimer.stop}
        />
      </div>
    </>
  );
}
