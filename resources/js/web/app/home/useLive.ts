/**
 * Asking the server for the front page again when something has moved a row
 * between its cards.
 *
 * `home-live.js`, ported — a listener, the same 120 ms coalescing, and a
 * `router.visit` where that file called `TasksViewRefresh.refresh()`.
 *
 * ⚠️ 120 ms, AND IT IS NOT A GUESS — IT IS `home-live.js:73`'s OWN NUMBER,
 * shipped and measured. `Search.tsx` already carries the same constant with
 * the same reasoning (page 6 took it from this very file); two screens
 * re-asking the server after the same drawer write must not settle at
 * different speeds.
 *
 * ⚠️ AND IT IS FIRST-EVENT-WINS, NOT A TRAILING DEBOUNCE — also
 * `home-live.js`'s shape (`if (pending !== null) return;`), and the
 * difference is visible. A trailing debounce pushes the re-ask back on every
 * further event, so a reader making a second edit inside the window delays the
 * answer to BOTH; a first-wins window bounds the wait at 120 ms no matter how
 * many events one write raises, and nothing is lost by firing early, because
 * what lands is a fresh ask for the whole answer and every write that raised
 * an event was already saved before it did.
 *
 * ⚠️ FOUR EVENTS, AND THE FOURTH IS SOMEBODY ELSE'S WRITE. The first three are
 * `home-live.js`'s own: the drawer used to announce `tasks:task-updated` after
 * every save — `task-drawer.js` is deleted, and `TaskPanelHost.tsx:1208` is
 * what dispatches it now, from the React task panel — the row's date control
 * and the one-press Today/Tomorrow announce `tasks:date-changed`, and quick
 * add announces `tasks:task-created`
 * deliberately repainting nothing itself — this page draws everything of this
 * reader's on every board, so a task they just gave themselves for today
 * belongs in "Needs you now" and its absence reads as a save that failed. The
 * fourth is `tasks:space-changed`, which `live.js:697` raises for a
 * colleague's change; `live.js:418` answered it with
 * `TasksViewRefresh.refresh()`, which on an Inertia Home finds no
 * `.tasks-home` root and is a no-op. This hook is what answers instead.
 *
 * ⚠️ NO `watch()` DOOR IS ADDED TO `live.js` — AND THE REASON IS SIMPLER THAN
 * IT ONCE READ HERE: THE CODE WINS, AND `live.js` HAS NO `watch()` AT ALL. Two
 * docblocks used to describe one as if it existed — `HandleInertiaRequests.php`'s
 * `live` prop comment names "`live.js`'s own `watch()`, which exists for pages
 * whose visible-space set CAN change under a visit and which nothing here
 * calls," and this paragraph used to answer it in kind. Grepping `live.js` for
 * `function watch` turns up nothing, on any branch; `window.TasksLive`'s whole
 * public surface is `channelsFor, whisper, markerText, TYPING,
 * HELD_APPLIED_EVENT, waitFor, SETTLE_MS, RETRY_MS, CEILING_MS`. Whether it was
 * planned and never built, or built once and later removed, is not knowable
 * from here — only that it is not present now, so there is nothing to add a
 * door to. What was always true regardless: `liveSpaceIds` is
 * `visibleSpaceIds($adminId)` — READER-scoped, not page-scoped — so it cannot
 * change under a visit, which would have been the only reason this hook might
 * ever have wanted such a door. `HandleInertiaRequests::share()`'s `live` prop
 * and `inertia.blade.php`'s boot already ship the subscription without one.
 *
 * ⚠️ AND `copyCount()` DOES NOT COME WITH IT. That function existed only
 * because the app bar renders outside `.tasks-home` and an `innerHTML` swap
 * could not reach it. Under Inertia the masthead is a prop and the same visit
 * updates it; deleting it is a simplification, not a loss.
 *
 * ⚠️ AND THIS SCREEN ADOPTS `web/viewRefresh.ts`'s FALLBACK LADDER ON MOUNT
 * (`resources/js/app/view-refresh.js` until it was ported) — see
 * adoptView() below and TasksViewRefresh.adopt()'s own docblock
 * (resources/js/web/viewRefresh.ts). Home draws no element any of that
 * file's ROOTS selectors find (`HomeArrange.tsx` deliberately withholds
 * `.tasks-home` — see its own docblock), so without adopting, `refresh()`
 * on a rootless page with nothing adopted stays exactly the no-op it always
 * was: `live.js`'s OWN `.space.changed` handler already reaches this hook
 * through the four DOM events below, so adopting is not what makes Home
 * live — it already was, once live.js's channel-join gate also recognised a
 * React screen (see that file's `start()`). Adopting instead is what lets
 * OTHER callers of `TasksViewRefresh.refresh()`/`redrawOrReload()` that
 * still run on an Inertia document — `web/menu/row.ts`'s sub-task menu, for
 * one, per `inertia.blade.php`'s own note that the layout still extends it
 * — reask through Inertia instead of falling back to
 * `window.location.reload()` the moment they find no root either.
 *
 * ⚠️ `web/viewRefresh.ts` IS LOADED HERE NOW, AND THIS PARAGRAPH USED TO SAY
 * IT WAS NOT. It shipped in the Inertia entry itself on 2026-09-10
 * (`pages/inertia.tsx:58`, whose own docblock gives the reason it lives
 * there and not on the shared layout), so `window.TasksViewRefresh` is
 * defined on every React screen. The two Blade pages this paragraph once
 * named as still carrying their own copy — `app-my-tasks-1.js` and
 * `app-plan.js` — are themselves gone now (`TaskPanelHost.tsx`'s own top
 * docblock: neither `my-tasks.blade.php` nor `plan.blade.php` exists on disk
 * any more); `app-mine.js` went with the pre-React Home page and
 * `app-space-1.js` with the board flip (work surfaces page 12) before either
 * of them did.
 *
 * `adoptView()` stays written defensively anyway — it is the one call here
 * that a missing global would turn into a silent no-op rather than a throw,
 * and nothing about this file's own correctness should depend on which
 * entry a future page is served by.
 */

import { useEffect, useRef } from 'react';

/** `home-live.js:73`. See this file's docblock. */
export const REASK_AFTER_MS = 120;

/**
 * The four events that mean a row may have moved between this page's cards.
 *
 * ⚠️ `tasks:view-redrawn` IS NOT ONE OF THEM. It is `web/viewRefresh.ts`'s own
 * announcement that a Blade page has just been swapped, and this page is not
 * one — subscribing to it would be a React screen listening for the very
 * mechanism it replaced.
 */
export const LIVE_EVENTS = ['tasks:task-updated', 'tasks:date-changed', 'tasks:task-created', 'tasks:space-changed'] as const;

export interface UseLiveOptions {
  /** Ask the server again. Called at most once per 120 ms window. */
  reask(): void;
  /**
   * Whether now is a bad moment — a pill is mid-drag and the engine is
   * reparenting real nodes, so a re-render of the bar would fight it.
   *
   * ⚠️ THE WINDOW RE-ARMS RATHER THAN DROPPING THE ASK. A drag lasts seconds
   * and this fires every 120 ms until it ends, which is the same "ask again
   * shortly" the coalescing already is — never a change silently lost.
   */
  paused?(): boolean;
}

/**
 * The one property this file reads off `window` that no `resources/js/web/
 * seams.ts` seam covers — see this file's own top docblock for why adopting
 * is worth doing here at all, and `web/viewRefresh.ts`'s `adopt()` for the
 * other end of this door.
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

export function useLive(options: UseLiveOptions): void {
  /**
   * ⚠️ THE CALLBACKS RIDE IN A REF SO THE LISTENERS ARE BOUND ONCE.
   * Re-binding them whenever a prop changed would be harmless on its own, but
   * the timer lives across exactly those changes — a re-ask lands, the props
   * change, and a second event arriving in that window must find the SAME
   * pending timer rather than a listener that has just been replaced.
   */
  const latest = useRef(options);

  latest.current = options;

  const pending = useRef<number | null>(null);

  useEffect(() => {
    function fire(): void {
      pending.current = null;

      if (latest.current.paused?.() === true) {
        arm();

        return;
      }

      latest.current.reask();
    }

    function arm(): void {
      pending.current = window.setTimeout(fire, REASK_AFTER_MS);
    }

    function changed(): void {
      // Already asked for, inside the window. See `REASK_AFTER_MS`.
      if (pending.current !== null) {
        return;
      }

      arm();
    }

    for (const name of LIVE_EVENTS) {
      document.addEventListener(name, changed);
    }

    // ⚠️ THROUGH THE REF, NOT `options.reask` DIRECTLY — see the ref's own
    // docblock above. `adopt()` is called once, at mount, so the function
    // handed to it must keep reading whatever `reask` is CURRENT when
    // web/viewRefresh.ts eventually calls it, not whichever one happened to
    // close over this render.
    const disposeAdoption = adoptView(() => {
      latest.current.reask();
    });

    return () => {
      for (const name of LIVE_EVENTS) {
        document.removeEventListener(name, changed);
      }

      if (pending.current !== null) {
        window.clearTimeout(pending.current);
        pending.current = null;
      }

      disposeAdoption();
    };
  }, []);
}
