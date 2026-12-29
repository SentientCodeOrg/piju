/**
 * How much chart: `/mine`'s streamlined timeline, or the full Gantt.
 *
 * Ports `resources/js/app/gantt-detail.js` (240 lines), read in full. That
 * file is not edited or loaded here — `resources/js/pages/app-my-tasks-4.js`
 * still runs it against `.tasks-gantt--full` for the Blade `/mine` timeline.
 * `app-space-8.js` did the same for a space board until the board flipped
 * (work surfaces page 12) and that entry was deleted.
 *
 * ⚠️ THIS IS WHAT WAS A SECOND TAB — `gantt-detail.js:4-20`. The Gantt
 * shipped beside the Timeline in the view switcher and stopped being a view
 * of its own when its columns became foldable: *"a folded Gantt IS the
 * timeline."* What differs is two layers, neither of which needs the server:
 * the board's own columns (every extra track is `var(--gantt-cell-w, 110px)`,
 * so setting it to zero closes all of them at once) and the dependency
 * arrows. ⚠️ AND IT IS TWO CSS CLASSES, NOT TWO TEMPLATES —
 * `.is-columns-off` / `.is-links-off` on the chart root (`gantt.css:574-587`,
 * toggled at `gantt-detail.js:151-152`); the server always emits the full
 * markup unconditionally (`timeline.blade.php:396`). The React twin of those
 * two classes is the two booleans this hook returns, and the Tier A chart
 * draws from them: zero-width field columns, no arrows. Nothing here writes a
 * class or a custom property.
 *
 * ⚠️ WHAT NEITHER STATE CHANGES IS THE POINT — `gantt-detail.js:15-20`:
 * *"Every bar keeps the `grid-column` the server gave it, because the tracks
 * are still there at zero; `TasksTimeline.frozenWidth()` measures the hidden
 * cells as nothing, so the drag and the arrows turn a pointer's x into the
 * same day; and the server is never asked, so nothing is lost and the chart
 * does not blink."* The middle clause is a live requirement on this port, not
 * a historical note: `timelineDrag.ts` measures the frozen run on every
 * gesture precisely so a fold changes the day arithmetic and nothing else.
 *
 * ⚠️ REMEMBERED PER BOARD, AND THE KEY IS BYTE-IDENTICAL TO BLADE'S —
 * `gantt-detail.js:106-108`: `'app.timeline.detail.' + (window.TASKS_SPACE_ID
 * || 'mine')`, the same shape the zoom uses one prefix along. On `/mine` that
 * global IS `MineCommonProps.rememberSpaceId` (`useMineCalendarCreate.ts:44-54`
 * documents the substitution), so `spaceId` is a REQUIRED option and this
 * hook invents no second way to reach it. `stage5-explore-markup-server.md`
 * §2 states the consequence of getting this wrong in either direction: *"A
 * React port needs to read that same storage key on mount to avoid a flash of
 * the wrong detail level"* — and a port that invents its own key silently
 * forgets every reader's setting.
 *
 * ⚠️ THE SCREEN ANSWERS FIRST, THE READER ANSWERS LAST —
 * `gantt-detail.js:27-32`. Somebody who has never pressed the button gets the
 * full chart only where a fortnight of calendar is left after the columns;
 * *"One press and their choice is kept, per board, and the screen stops
 * deciding."* ⚠️ WHICH IS WHY THERE IS NO RESIZE LISTENER, and its absence is
 * stated intent rather than an oversight: a reader who loads the page wide
 * and then narrows it keeps the full chart until they reload or press the
 * button. `stage5-explore-engine.md` §6 names this as the thing a dev board
 * would mis-file as a bug — *"the code and its comment agree it isn't
 * supposed to"* — so nothing here observes a resize, and upgrading it to a
 * live `ResizeObserver` would be a product decision, not a fix.
 *
 * ⚠️ AND THE AUTO-CHOICE IS NEVER WRITTEN TO STORAGE — `gantt-detail.js:218-223`
 * remembers only on a press. A screen-width answer stored on load would
 * become a reader's "choice" the first time they opened the board on a phone.
 *
 * ⚠️ NO `tasks:view-redrawn` TWIN. `gantt-detail.js:237-239` re-applies its
 * own in-memory `showing` after every redraw because `view-refresh.js` does
 * `root.className = fresh.className` and the server always sends the full
 * chart back. A React re-render loses no component state, so that listener
 * has no analogue — `stage5-explore-engine.md` §4 reaches the same
 * conclusion. Note the vanilla's own second warning while it is in view: it
 * re-applies *the file's own answer, not `stored()` re-read*, because
 * re-deriving the screen-width choice against a chart whose columns are
 * currently folded would measure the folded width and flip them back on. The
 * React shape cannot make that mistake either — the width is measured once,
 * on mount, and never again.
 *
 * ⚠️ THE ONE STRING IS A `js` KEY, NOT A CONTROLLER PROP.
 * `gantt-detail.js:156` feeds three sinks from one word — the button's label,
 * its `aria-label` and its tooltip — and the toggle is instant and
 * client-side, so it is not a sentence that "cannot change before the server
 * speaks again". `gantt_view`/`timeline_view` already exist in the `js` group
 * of all three locales (`lang/en/app.php:4699,4698`, and the same pair in
 * `es`/`it`), so nothing is added to `lang/`.
 */

import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import { t } from '../../t';
import { MINE_TIMELINE_GRID_SELECTOR, MINE_TIMELINE_SCROLL_SELECTOR, mineTimelineFrozenWidth } from './timelineDrag';
import { mineTimelineStorageBucket } from './useMineTimelineZoom';

/** Where the reader's own answer is kept — `gantt-detail.js:48`. Do not change. */
export const MINE_TIMELINE_DETAIL_KEY_PREFIX = 'app.timeline.detail.';

/**
 * How much calendar is worth having, in pixels — `gantt-detail.js:67`.
 *
 * ⚠️ A FLOOR UNDER THE CHART, NOT A SHARE OF IT, and the share was measured
 * wrong: *"on a 1400px pane with five columns kept, 790px of grid is 56% —
 * over the line — and the 610px left is twenty days, which is a perfectly
 * good chart."* It is a fortnight at the natural day width, `14 × 30px`.
 */
export const MINE_TIMELINE_MIN_CALENDAR = 420;

/** This board's detail key — the zoom's own bucket rule, one prefix along. */
export function mineTimelineDetailKey(spaceId: number | string | null | undefined): string {
  return MINE_TIMELINE_DETAIL_KEY_PREFIX + mineTimelineStorageBucket(spaceId);
}

/**
 * Whether the full chart is worth drawing on a pane this wide —
 * `gantt-detail.js:76-85`, ported verbatim.
 *
 * An unmeasured viewport answers `true`: *"a hidden tab, a pane mid-layout.
 * The chart the server drew is the honest answer until there is something to
 * measure."*
 */
export function mineTimelineWorthIt(viewport: number, frozen: number): boolean {
  if (!viewport || viewport <= 0) {
    return true;
  }

  return viewport - frozen >= MINE_TIMELINE_MIN_CALENDAR;
}

/** What the reader chose, or `null` when they never have — `gantt-detail.js:113-124`. Safari in private mode throws rather than answering, and a chart that will not draw because it could not read a preference is worse than a chart at its natural detail. */
export function mineTimelineStoredDetail(spaceId: number | string | null | undefined): 'full' | 'lean' | null {
  try {
    if (typeof window === 'undefined') {
      return null;
    }

    const raw = window.localStorage.getItem(mineTimelineDetailKey(spaceId));

    return raw === 'full' || raw === 'lean' ? raw : null;
  } catch {
    return null;
  }
}

/** Keep the choice, if the browser will have it — `gantt-detail.js:130-138`. */
export function mineTimelineRememberDetail(spaceId: number | string | null | undefined, value: 'full' | 'lean'): void {
  try {
    if (typeof window === 'undefined') {
      return;
    }

    window.localStorage.setItem(mineTimelineDetailKey(spaceId), value);
  } catch {
    // A browser that will not remember is a browser that will not remember;
    // the chart is still as the reader set it for as long as the page is open.
  }
}

export interface UseMineTimelineDetailOptions {
  /** `MineCommonProps.rememberSpaceId` — the localStorage bucket, REQUIRED. See this file's own top docblock. */
  spaceId: number | string;
}

export interface UseMineTimelineDetailResult {
  /** The full Gantt (columns and arrows), or the streamlined timeline. */
  full: boolean;
  /** `.is-columns-off`'s twin — the field columns draw at zero width. */
  columnsOff: boolean;
  /** `.is-links-off`'s twin — no dependency arrows, and no badges counting the links with no far end on the chart. */
  linksOff: boolean;
  /**
   * The button's own word — `t('gantt_view')` or `t('timeline_view')`, and
   * the SAME string on the label, the `aria-label` and the tooltip, exactly
   * as `gantt-detail.js:156-191` spends it. ⚠️ IT NAMES THE STATE, NOT THE
   * ACTION — *"the same reading the view switcher's own button makes. On a
   * control whose whole job is telling you which of two charts this is,
   * naming the press would be the wrong half."*
   */
  label: string;
  /** `aria-pressed` — `true` while the full chart is drawn, and the `.is-on` half of `gantt-detail.js:153-154`. */
  pressed: boolean;
  /** The Font Awesome class pair `gantt-detail.js:163` writes, unchanged. */
  iconClass: string;
  /** Flip it, and keep the answer. */
  toggle: () => void;
}

/**
 * The timeline's detail switch. Call once per mounted timeline screen, and
 * hand `full` to `useMineTimelineZoom({ detailFull })` as well as to the
 * chart — folding the columns changes what the top zoom rung has to fill.
 */
export function useMineTimelineDetail(options: UseMineTimelineDetailOptions): UseMineTimelineDetailResult {
  const { spaceId } = options;

  /**
   * ⚠️ STARTS FULL ON EVERY RENDER PASS, SERVER AND CLIENT ALIKE, and is
   * corrected before the first paint — the shape `useMineAgendaZoom`'s own
   * `hourHeightPx` takes and for the same reason: `localStorage` and a
   * measured `clientWidth` are values a render body must not read (a value
   * that depends on `window` computed during a hydrating render can disagree
   * with what the server sent). `true` is not an arbitrary seed — it is
   * exactly what `mineTimelineWorthIt(0, 0)` answers, "the chart the server
   * drew is the honest answer until there is something to measure", and the
   * server does draw the full chart unconditionally.
   */
  const [full, setFull] = useState(true);

  /** The latest, for the toggle's own closure — never a value captured at bind time. */
  const fullRef = useRef(full);
  const spaceIdRef = useRef(spaceId);

  fullRef.current = full;
  spaceIdRef.current = spaceId;

  // ⚠️ ONE MEASUREMENT, AT MOUNT, AND NEVER AGAIN — `gantt-detail.js:203-214`.
  // `useLayoutEffect` rather than `useEffect` so the correction lands before
  // the first paint: a passive effect would draw the full chart on a phone
  // and fold it one frame later, which is a flash on exactly the screen the
  // fold exists for.
  useLayoutEffect(() => {
    const choice = mineTimelineStoredDetail(spaceIdRef.current);

    if (choice !== null) {
      setFull(choice === 'full');

      return;
    }

    const scroller = document.querySelector<HTMLElement>(MINE_TIMELINE_SCROLL_SELECTOR);
    const grid = document.querySelector(MINE_TIMELINE_GRID_SELECTOR);
    const frozen = grid === null ? 0 : mineTimelineFrozenWidth(grid) ?? 0;

    setFull(mineTimelineWorthIt(scroller === null ? 0 : scroller.clientWidth, frozen));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = useCallback(() => {
    const next = !fullRef.current;

    fullRef.current = next;
    setFull(next);
    // ⚠️ ONLY A PRESS IS REMEMBERED — see this file's own top docblock.
    mineTimelineRememberDetail(spaceIdRef.current, next ? 'full' : 'lean');
  }, []);

  return {
    full,
    columnsOff: !full,
    linksOff: !full,
    label: t(full ? 'gantt_view' : 'timeline_view'),
    pressed: full,
    iconClass: `fas ${full ? 'fa-diagram-project' : 'fa-chart-gantt'}`,
    toggle,
  };
}
