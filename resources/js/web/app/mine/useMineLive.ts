/**
 * Asking the server for `/mine` again when something has moved a row —
 * somebody else's write, or the reader's own.
 *
 * `resources/js/web/app/home/useLive.ts`, ported a second time onto a
 * different screen: the same listener shape, the same 120 ms coalescing,
 * the same ref-held callbacks, and a `reask()` the CALLER supplies (this
 * file does not import Inertia's router — the lead's container does, and
 * hands the visit in). Not a shared import: `home/useLive.ts`'s own
 * docblock already carries this reasoning once ("two screens re-asking the
 * server after the same drawer write must not settle at different
 * speeds"), and the house style here is to duplicate a small, load-bearing
 * constant across each screen's own file rather than reach across a
 * feature boundary for it — the same choice `web/viewRefresh.ts` makes for
 * `ROOTS` and `live.js` for its own copy of the same list.
 *
 * ⚠️ 120 ms, THE SAME NUMBER, FOR THE SAME REASON. `REASK_AFTER_MS` here and
 * in `home/useLive.ts` must never drift apart: both are answering the same
 * kind of question (has a save landed yet?) and a reader who has one of each
 * screen open — unlikely, but not impossible with two tabs — should see them
 * settle at the same pace.
 *
 * ⚠️ FIRST-EVENT-WINS, NOT A TRAILING DEBOUNCE — see `home/useLive.ts`'s own
 * docblock for the full argument; it applies here unchanged.
 *
 * ⚠️ THE SAME FOUR EVENTS `home/useLive.ts` LISTENS FOR — `tasks:task-updated`
 * (the panel, after any save), `tasks:date-changed`, `tasks:task-created`,
 * and `tasks:space-changed` (a colleague's write, via `live.js`). `/mine` has
 * no "Needs you now"/"Due soon" split to keep current the way Home does, but
 * a row that changed section, priority, assignee, or was created or deleted
 * by anyone still belongs in a fresh answer from the server — the same "ask
 * again, whole answer" philosophy this product uses everywhere live updates
 * touch a list.
 *
 * ⚠️ AND TWO THINGS `home/useLive.ts` DOES NOT NEED, BECAUSE HOME NEVER
 * SHOWED THEM:
 *
 * 1. THE READER'S "HOLD" PREFERENCE. `live.js` honours `TASKS_LIVE.hold`:
 *    while it is on, an arriving `.space.changed` message is counted and
 *    shown in a quiet `position: fixed` marker (`paintMarker()`) instead of
 *    triggering a swap, and nothing moves until the reader presses that
 *    marker's Apply button (`applyHeld()`). But `announce()` — the function
 *    that turns a socket message into the `tasks:space-changed` DOM event
 *    this hook listens for — fires UNCONDITIONALLY, hold or not (`live.js`'s
 *    own docblock: "HELD GATES THE VIEW SWAP AND NOTHING ELSE"), so a naive
 *    listener re-asks immediately regardless and the preference is silently
 *    lost the moment the screen is React instead of Blade. `live.js` now
 *    puts the reader's `hold` preference on the event itself (`detail.held`)
 *    so this hook can tell a message it must wait on from one it may act on
 *    at once, and dispatches a second event, `HELD_APPLIED_EVENT`, when the
 *    reader presses Apply — see `onSpaceChanged()` and its registration
 *    below.
 * 2. A BUSY CHECK THAT COVERS AN INLINE EDIT AND THE COMPOSER. `live.js`'s
 *    own `busy()` refuses a swap while a drag is in flight OR while
 *    `document.activeElement` is an `input`/`textarea`/`select`/
 *    contenteditable element — and Home's one caller only ever wired
 *    `paused` to a link-drag check (`Home.tsx:358`), because Home has
 *    nothing on the page that holds keyboard focus the way a save does.
 *    `/mine` does: an inline field edit and the task composer both hold
 *    focus in exactly the box `busy()` was written to protect. `mineListIsBusy()`
 *    below mirrors the parts of that rule a LIST page can have (the focused-
 *    element check, and a defensive read of the same `tasks-dragging` body
 *    class `list-dnd.js` — the vanilla list's own drag engine — marks), and
 *    is this hook's DEFAULT for `paused` so a caller gets it for free.
 *    The calendar now consumes this hook too. Its span engine marks the grid
 *    rather than the body, so the default busy check also reads that marker.
 *
 * ⚠️ AND THIS SCREEN ADOPTS `web/viewRefresh.ts`'s FALLBACK LADDER ON MOUNT,
 * same as `home/useLive.ts` does — see that file's own docblock for the long
 * version, `adoptView()` below, and `TasksViewRefresh.adopt()`'s own
 * docblock in `resources/js/web/viewRefresh.ts` (`resources/js/app/
 * view-refresh.js` before it was ported). In short: `/mine` draws none of
 * `web/viewRefresh.ts`'s `ROOTS` selectors (Tier A never touches the DOM), so
 * `TasksViewRefresh.refresh()` finds no root either — adopting gives it this
 * screen's `reask` to call instead, which is what lets OTHER callers of that
 * shared ladder still running on an Inertia document — `web/menu/row.ts`'s
 * sub-task `⋯` menu, notably, since `inertia.blade.php` keeps that script on
 * every Inertia page — reask through Inertia instead of falling back to
 * `window.location.reload()`. ⚠️ AND THIS IS NO LONGER INERT, WHICH THIS
 * PARAGRAPH USED TO SAY IT WAS — `web/viewRefresh.ts` shipped in the Inertia
 * entry itself on 2026-09-10 (see `home/useLive.ts`'s own docblock, which
 * carries the fix note), so the adoption above fires for real on every
 * mount now, not only once a line that was never added landed elsewhere.
 */

import { useEffect, useRef } from 'react';

/** Same as `home/useLive.ts:REASK_AFTER_MS`. See this file's own docblock. */
export const REASK_AFTER_MS = 120;

/**
 * The same four events `home/useLive.ts` listens for — see this file's own
 * docblock. Exported for reference and for the test file; `tasks:space-changed`
 * is wired to its own handler below rather than looped over with the other
 * three, because it alone carries the `held` field this hook has to read.
 *
 * ⚠️ `tasks:view-redrawn` IS NOT ONE OF THEM, for the same reason it is not
 * in `home/useLive.ts`'s list: it is `web/viewRefresh.ts`'s own announcement
 * that a BLADE page has just been swapped, and `/mine`'s React list is not
 * one — subscribing to it would be listening for the mechanism this port
 * replaces.
 */
export const LIVE_EVENTS = ['tasks:task-updated', 'tasks:date-changed', 'tasks:task-created', 'tasks:space-changed'] as const;

/**
 * Dispatched by `live.js` when the reader presses the held-updates marker's
 * Apply button. Matches `live.js`'s own `TasksLive.HELD_APPLIED_EVENT` —
 * kept as a literal here rather than read off `window.TasksLive` because
 * every other event name in this file is a literal too, and `live.js` is a
 * plain script with no module export this file could import from anyway.
 */
export const HELD_APPLIED_EVENT = 'tasks:live-applied';

/**
 * How long to wait before trying again when the reader is mid-keystroke —
 * `live.js:87`'s own `RETRY_MS`, and its own reasoning (`:490-517`) about the
 * version of this loop that used 0. See `arm()` below.
 */
export const RETRY_WHILE_BUSY_MS = 1500;

/** What `live.js`'s `announce()` puts on a `tasks:space-changed` event now. */
interface SpaceChangedDetail {
  space_id: number;
  task_id: number | null;
  by: number | null;
  /**
   * This READER's stored "wait for me to apply live updates" preference —
   * see this file's own top docblock. The same value on every message this
   * page ever hears (it is set once, at load, and never changes), but it
   * rides with each event because the DOM event is the only channel this
   * hook has into `live.js` at all.
   */
  held: boolean;
}

/**
 * Whether a `/mine` view is in the middle of something a re-ask would ruin.
 * Calendar span gestures mark their grid, not `body.tasks-dragging`.
 * Keep that marker covered here for local writes and in `live.js` for socket
 * updates: both paths can refresh the same mounted calendar.
 *
 * ⚠️ `tasks-dragging` IS CHECKED TOO, DEFENSIVELY. `list-dnd.js` — the
 * vanilla list's own drag engine, the closest existing analogue to `/mine`'s
 * row drag — marks `document.body` with this class for exactly this reason;
 * `live.js`'s own `busy()` names it as one of two callers that do. This
 * screen's row-drag engine is separate work (`rowDrag.ts`) and had not
 * landed as this file was written, so whether it marks the body the same
 * way is for its own tests to say — this check costs nothing if it never
 * does, and starts working the moment it does. A caller that already knows
 * better can always pass its own `paused` and skip this default entirely.
 *
 * @returns {boolean}
 */
export function mineListIsBusy(): boolean {
  if (document.body.classList.contains('tasks-dragging')) {
    return true;
  }

  if (document.querySelector('[data-mine-cal-span-dragging]') !== null) {
    return true;
  }

  const focused = document.activeElement;

  if (focused && focused !== document.body) {
    const tag = focused.tagName.toLowerCase();

    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      return true;
    }

    if ((focused as HTMLElement).isContentEditable) {
      return true;
    }
  }

  return false;
}

/**
 * The one property this file reads off `window` that no `resources/js/web/
 * seams.ts` seam covers. See `adoptView()` below.
 */
/**
 * `web/viewRefresh.ts`'s own `READY_EVENT` — the announcement it makes on
 * `document` as it publishes `window.TasksViewRefresh`. Read as a literal
 * because the whole point of listening for it is that the object carrying its
 * name is not there yet. See `adoptView()` below.
 */
const VIEW_REFRESH_READY_EVENT = 'tasks:view-refresh-ready';

interface ViewRefreshSeam {
  adopt?(reask: () => void): () => void;
}

/**
 * Adopt this screen as the answer `web/viewRefresh.ts`'s fallback ladder gives
 * on a page with none of its four roots — now, or the moment that file loads.
 *
 * ⚠️ THE "OR THE MOMENT IT LOADS" HALF IS A FIX FOR A MEASURED DEFECT,
 * 2026-09-10. This used to look once, find `window.TasksViewRefresh`
 * undefined, and hand back a no-op forever. On an Inertia document that is
 * what always happened: the entries load `inertia.tsx` first and the
 * `app-layouts-admin-*` blocks that carry `view-refresh.js` last, so a
 * screen's mount effect runs before the door exists. Measured on a running
 * `/mine`: `TasksViewRefresh.refresh()` answered "no view root" on a page
 * whose list had been mounted for minutes, and — because `live.js` waits for
 * an adoption before it will join a channel on a rootless page — the socket
 * had never subscribed either. Every part was wired and the whole did nothing.
 *
 * `web/viewRefresh.ts` announces itself on `document` as it publishes its door
 * (`READY_EVENT`), so the two orders now meet in the middle: loaded already,
 * adopt at once; not yet, adopt when it says so. Nothing here depends on
 * which entry the bundler put first.
 *
 * @returns A disposer — always safe to call, whether or not anything was
 *          actually adopted, and whether or not the wait is still pending.
 */
function adoptView(reask: () => void): () => void {
  const seam = (): ViewRefreshSeam | undefined =>
    (window as unknown as { TasksViewRefresh?: ViewRefreshSeam }).TasksViewRefresh;

  const now = seam();

  if (now !== undefined && typeof now.adopt === 'function') {
    return now.adopt(reask);
  }

  // ⚠️ THE READY EVENT'S NAME AS A LITERAL, because the object that would
  // carry it is exactly the object that is not there yet. `web/viewRefresh.ts`
  // exports it as `TasksViewRefresh.READY_EVENT` for a caller that HAS the
  // object; this is the other case, and the two must not drift.
  let dispose: (() => void) | null = null;

  const ready = (): void => {
    document.removeEventListener(VIEW_REFRESH_READY_EVENT, ready);

    const late = seam();

    if (late !== undefined && typeof late.adopt === 'function') {
      dispose = late.adopt(reask);
    }
  };

  document.addEventListener(VIEW_REFRESH_READY_EVENT, ready);

  return () => {
    document.removeEventListener(VIEW_REFRESH_READY_EVENT, ready);
    dispose?.();
  };
}

export interface UseMineLiveOptions {
  /** Ask the server again. Called at most once per 120 ms window. */
  reask(): void;
  /**
   * Whether now is a bad moment to redraw. Defaults to `mineListIsBusy()`
   * when not given — see this file's own top docblock for why `/mine`
   * needs a real one where `home/useLive.ts`'s caller could get away with a
   * single narrow drag check.
   *
   * ⚠️ THE WINDOW RE-ARMS RATHER THAN DROPPING THE ASK, exactly as in
   * `home/useLive.ts`: this fires every 120 ms until it answers false, which
   * is the same "ask again shortly" the coalescing already is — never a
   * change silently lost.
   */
  paused?(): boolean;
}

export function useMineLive(options: UseMineLiveOptions): void {
  /**
   * ⚠️ THE CALLBACKS RIDE IN A REF SO THE LISTENERS ARE BOUND ONCE — see
   * `home/useLive.ts`'s identical note. The timer lives across the prop
   * changes a re-ask itself causes, so a second event arriving inside the
   * window must find the SAME pending timer rather than a listener that has
   * just been replaced.
   */
  const latest = useRef(options);

  latest.current = options;

  const pending = useRef<number | null>(null);

  useEffect(() => {
    function fire(): void {
      pending.current = null;

      const paused = latest.current.paused ?? mineListIsBusy;

      if (paused() === true) {
        arm(RETRY_WHILE_BUSY_MS);

        return;
      }

      latest.current.reask();
    }

    /**
     * @param after How long to wait. The coalescing window by default; the
     *        RETRY interval when the last attempt found the reader busy.
     *
     * ⚠️ TWO NUMBERS, AND `live.js:87` CHOSE THE SECOND ONE. Re-arming a
     * PAUSED ask at the 120 ms coalescing window spins a timer twelve times a
     * second for as long as focus stays in a field — and `waitFor()`'s own
     * warning is about exactly that shape: "A retry that finds the reader
     * still busy asks for another immediately… for as long as focus stays in
     * a field." 120 ms is not 0, but it is not a retry interval either.
     * Nothing is lost by waiting: the ask still lands the moment the reader
     * blurs. Found by review, 2026-09-10.
     */
    function arm(after: number = REASK_AFTER_MS): void {
      pending.current = window.setTimeout(fire, after);
    }

    function changed(): void {
      // Already asked for, inside the window. See `REASK_AFTER_MS`.
      if (pending.current !== null) {
        return;
      }

      arm();
    }

    /**
     * `tasks:space-changed`'s own handler — the one event of the four that
     * cannot go straight to `changed()`. See this file's top docblock.
     */
    function onSpaceChanged(event: Event): void {
      const detail = (event as CustomEvent<SpaceChangedDetail>).detail;

      // ⚠️ THIS SCREEN DOES NOT ANSWER A COLLEAGUE'S MESSAGE HERE ANY MORE,
      // AND THAT IS ARITHMETIC RATHER THAN TASTE. `announce()` dispatches this
      // event AND `live.js` goes on to schedule its own settle
      // (`:644`/`:697`), which on a rootless page now ends at
      // `TasksViewRefresh.refresh()` → the reask this hook adopted. So one
      // `.space.changed` cost TWO Inertia visits: one at 120 ms from here and
      // one at ~800 ms from there, both a full fetch of the whole list. The
      // adopted ladder is the better of the two — it already carries
      // `live.js`'s own `busy()` guard, its 5 s burst ceiling, and the hold
      // preference — so this listener stands down and the three LOCAL events
      // below (which `live.js` never schedules for) keep the fast window.
      // Found by review, 2026-09-10.
      //
      // ⚠️ THE `held` BRANCH IS KEPT AND IS NOT DEAD. It documents the fact the
      // event carries, and it is what makes the stand-down safe to reverse: a
      // caller that ever wants this event again must still honour it.
      if (detail?.held === true) {
        // ⚠️ IGNORED, NOT QUEUED. Vanilla's own noteHeld() path (live.js):
        // the reader asked to wait, and live.js's own marker is already
        // counting this message and will say so once SETTLE_MS has passed.
        // Feeding it into `changed()` anyway would arm the SAME 120 ms
        // window this hook uses for every other event and re-ask almost at
        // once — silently dropping the preference the instant this screen
        // is React instead of Blade, which is the bug this branch exists
        // not to have. HELD_APPLIED_EVENT below is where this DOES ask.
        return;
      }

      // See the note above: `live.js`'s own settle owns a colleague's message
      // on this page, through the adopted reask.
    }

    document.addEventListener('tasks:task-updated', changed);
    document.addEventListener('tasks:date-changed', changed);
    document.addEventListener('tasks:task-created', changed);
    document.addEventListener('tasks:space-changed', onSpaceChanged);

    // ⚠️ A FIFTH LISTENER, DELIBERATELY OUTSIDE LIVE_EVENTS. The four in
    // that list are `home/useLive.ts`'s own set, ported unchanged; this one
    // has no equivalent there, because Home never showed a held marker to
    // press in the first place. Routed through the SAME `changed()` as an
    // ordinary event — the reader just said "ask now," which this window's
    // usual 120 ms coalescing answers exactly as well as it answers any
    // other trigger, and folds together with one if both land at once.
    document.addEventListener(HELD_APPLIED_EVENT, changed);

    // ⚠️ THROUGH THE REF, NOT `options.reask` DIRECTLY — see the ref's own
    // docblock above. `adopt()` is called once, at mount; the function
    // handed to it must keep reading whatever `reask` is CURRENT when
    // web/viewRefresh.ts eventually calls it, not whichever one happened to
    // close over this render.
    const disposeAdoption = adoptView(() => {
      latest.current.reask();
    });

    return () => {
      document.removeEventListener('tasks:task-updated', changed);
      document.removeEventListener('tasks:date-changed', changed);
      document.removeEventListener('tasks:task-created', changed);
      document.removeEventListener('tasks:space-changed', onSpaceChanged);
      document.removeEventListener(HELD_APPLIED_EVENT, changed);

      if (pending.current !== null) {
        window.clearTimeout(pending.current);
        pending.current = null;
      }

      disposeAdoption();
    };
  }, []);
}
