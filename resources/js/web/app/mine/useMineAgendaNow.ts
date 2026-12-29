/**
 * The agenda's now-line ticker, and the scroll-to-now reveal, for React
 * `/mine` (`cal=day`/`cal=days`) — stage 4b, batch Z.
 *
 * Ports `resources/js/app/agenda-now.js` (193 lines, read in full) for the
 * ticker, and `resources/js/app/agenda.js` §3's `reveal()` (agenda.js:
 * 4926-5002, plus its `revealOffset`/`hourHeight` helpers) for the reveal.
 * Neither original is edited, imported, or loaded here — see
 * `useMineAgendaZoom.ts`'s own top docblock for why these are
 * re-implementations, not imports. The vanilla sources are gone
 * (`agenda-now.js` deleted in round 6, 2026-09-18; `agenda.js` earlier);
 * `/plan` and a space's calendar reuse this hook against the React markers
 * rather than running any vanilla now-line script.
 *
 * ⚠️ THE NOW-LINE IS DOM-ONLY, ON PURPOSE — NOT REACT STATE. Vanilla's own
 * docblock states the reason directly: a once-a-minute update must never
 * re-render anything else. `useMineAgendaNow` below returns `void`; it finds
 * `[data-mine-agenda-now]` elements itself, on a minute-aligned timer, and
 * writes `hidden` and the line's own POSITION on them directly, exactly as
 * `agenda-now.js`'s own `tick()` does. Batch T's grid still draws the INITIAL
 * line (from the server's own `nowMinutes`, matching `agenda.blade.php`'s
 * server-rendered `style="--start: {{ $nowMinutes }}"`) — this hook only keeps
 * it live after that first paint, the same division of labour vanilla's own
 * two files (Blade template, `agenda-now.js`) already have.
 *
 * ⚠️ THE POSITION IS AN INLINE `top` IN PIXELS, NOT `--start` — SEAMS REVIEW
 * #1, THE DEFECT THIS FILE SHIPPED WITH. Blade positions its line from the
 * custom property, in the stylesheet: `.tasks-agenda-now { top: calc((var(
 * --start) - var(--window-start)) * var(--agenda-hour) / 60) }`. React's line
 * is a Tier A `View` whose `top` is an INLINE style
 * (`MineAgendaGrid.tsx:300`, `blockTop(props.nowMinutes, …)`) — and an inline
 * declaration beats every stylesheet rule, so writing `--start` moved
 * nothing at all. Measured on the running page: `--start` 649 → 829, computed
 * `top` 1038.4px → 1038.4px, for the whole life of the document. This file
 * therefore writes `line.style.top` itself, through `blockTop()` — batch T's
 * OWN function, imported rather than restated, so the ticker and the first
 * paint can never disagree about the formula.
 *
 * `--start` is still written beside it: it is `agenda-now.js`'s own
 * vocabulary, it is what a probe or a reader inspecting the element expects
 * to find, and it costs one `setProperty`. ⚠️ NOTHING READS IT — no rule in
 * `app.css` selects `[data-mine-agenda-now]` by it (all four `var(--start)`
 * consumers there are Blade CLASS selectors). It is a statement of the
 * minute, never the position; a test that asserts only `--start` is asserting
 * nothing, which is exactly how the defect above stayed green.
 *
 * ⚠️ THE HOUR HEIGHT IS AN ARGUMENT, NOT A `getComputedStyle`. The number
 * that turns a minute into a pixel is `useMineAgendaZoom`'s own
 * `hourHeightPx` — the same value the grid renders from — so the host passes
 * it in and this file holds it in a ref the ticker reads fresh. Reading
 * `--agenda-hour` back off the DOM instead would be a second opinion about a
 * number React already owns, and would disagree with the grid for one frame
 * after every zoom step.
 *
 * ⚠️ NEW MARKERS THIS FILE NEEDS, NONE OF THEM IN CONTRACT §0 — declared
 * here per the contract's own rule, and simplified from vanilla's own shape
 * rather than copied attribute-for-attribute (see below for why):
 *
 *   - Bare `data-window-start` / `data-window-end`, both numeric minutes, on
 *     `[data-mine-agenda-canvas]`. Vanilla reads TWO different kinds of
 *     source for the identical two facts: `data-window-start` (an attribute,
 *     rewritten on every canvas when the early band toggles) and `windowEnd()`
 *     (NOT an attribute at all — `agenda.js:1061-1063` reads a CLASS,
 *     `is-late-open`, off the `agenda` ROOT, "asymmetric on purpose... only
 *     the START offset is arithmetic the stylesheet needs from JavaScript").
 *     Tier A emits no `className`, and reproducing that asymmetry would mean
 *     this file also having to know which fold-strip button's `aria-expanded`
 *     to trust and how batch T represents "late band open" at all — a
 *     structural assumption about a component this batch does not own. Two
 *     SYMMETRIC, already-resolved numbers instead: whoever holds the fold's
 *     open/closed state (batch T's grid) is responsible for writing the
 *     CURRENT effective window on the canvas any time it changes, the same
 *     way it already has to know that number to decide which hour rows to
 *     draw expanded. Missing or unreadable defaults to the whole day
 *     (`0`/`1440`) via `mineAgendaAttributeMinutes` below, same fallback
 *     philosophy as vanilla's own `attributeMinutes`.
 *
 * `[data-mine-agenda-now]` (the line itself) and `[data-mine-agenda-canvas]`
 * (`="YYYY-MM-DD"`, read as the line's own day — see below) are both already
 * in contract §0.
 *
 * ⚠️ ONE ATTRIBUTE ANSWERS WHAT VANILLA NEEDED TWO FOR. Vanilla's `tick()`
 * reads `canvas.getAttribute('data-day')`, which is `null` on a single-day
 * clock (no such attribute at all there) and a real date on a multi-day
 * one — hence its own `here = day === null || day === today` OR. Contract
 * §0's `data-mine-agenda-canvas="YYYY-MM-DD"` always carries a real date, on
 * every window shape, so this file compares it to "today" unconditionally —
 * simpler than vanilla, not a divergent behaviour: a single-day canvas's own
 * date is either today or it is not, exactly as the OR's left arm assumed it
 * always would be trivially true for that shape.
 *
 * ⚠️ THE RELOAD IS NEVER STALE. `agenda-now.js`'s own docblock: the whole
 * point of this file is that a day agenda left open past midnight, or a
 * fold toggled after load, must not need a page reload for the line to
 * answer correctly — `tick()` re-derives EVERYTHING (which day is "today",
 * the window, on/off-grid) fresh, every call, from the DOM, and holds no
 * cached state of its own to go stale. This port keeps that property
 * exactly: no module-level "today" captured at mount, no memoised window.
 *
 * ⚠️ THE REVEAL LIVES HERE, NOT IN A THIRD FILE — this batch owns exactly
 * `useMineAgendaZoom.ts` and `useMineAgendaNow.ts` (contract §5, batch Z), so
 * it has to live in one of the two. It reads far closer to the now-line (it
 * targets `[data-mine-agenda-now]` first) than to zoom, so it is
 * `useMineAgendaReveal` below, in this file — a SEPARATE hook from
 * `useMineAgendaNow`, not folded into its effect, because batch H needs to
 * call it explicitly (its own ordering contract, below, is a HOST-level
 * concern) and because it needs `hourHeightPx` — a value only
 * `useMineAgendaZoom` produces — as an argument. `AgendaHost.tsx` calls
 * BOTH: `useMineAgendaNow()` for the ticker, `useMineAgendaReveal(zoom.
 * hourHeightPx)` for the one-time scroll. Said explicitly here and in this
 * batch's own report, per the contract's own instruction on where this
 * decision had to be recorded.
 *
 * ⚠️ THE STACKED-PLANNER BAIL-OUT IS OMITTED — batch brief, explicit:
 * `reveal()`'s own second bail-out (`canvas.hasAttribute('data-planner') &&
 * matchMedia('(max-width: 959px)')`) exists only for `/plan`'s own narrow
 * layout, which `/mine` never renders. Porting a check that can never fire
 * here would be dead code, not parity.
 *
 * ⚠️ THE ORDERING CONTRACT IS A HOST RESPONSIBILITY NOW, NOT SCRIPT-TAG
 * ORDER. `agenda.js`'s own comment: its `load` listener wins the race against
 * `keep-place.js`'s only because its `<script>` tag sits lower in `<body>`.
 * React has no such guarantee — effects fire in commit order (children
 * before parents), not registration order across unrelated files. This hook
 * still does its own half faithfully (registers before paint if the document
 * has not finished loading, then waits one more frame past `load`), but
 * batch H must mount `useMineAgendaReveal` from somewhere that runs before
 * any OTHER scroll-restoring effect on this page gets a chance to claim the
 * position first — said here rather than silently assumed safe.
 */

import { useEffect, useLayoutEffect, useRef } from 'react';

import { blockTop, rowTopsFrom } from '../../../ui/app/mine/agendaCalc';

/** `agenda-now.js:30`'s own `DAY_MINUTES`. */
export const MINE_AGENDA_DAY_MINUTES = 1440;

/** The agenda root — contract §0's own `data-mine-agenda-scope`. Duplicated from `useMineAgendaZoom.ts` deliberately — see that file's own top docblock on why these two files do not share a module (mirrors `agenda-zoom.js`/`agenda-now.js`'s own independence). */
export const MINE_AGENDA_SCOPE_SELECTOR = '[data-mine-agenda-scope]';

/** One day column's hour canvas, `="YYYY-MM-DD"` — contract §0's own `data-mine-agenda-canvas`. */
export const MINE_AGENDA_CANVAS_SELECTOR = '[data-mine-agenda-canvas]';

/** The now-line — contract §0's own `data-mine-agenda-now`. */
export const MINE_AGENDA_NOW_SELECTOR = '[data-mine-agenda-now]';

/** A positioned block wrapper — contract §0's own `data-mine-agenda-block`. The reveal's fallback target when there is no now-line to aim at. */
export const MINE_AGENDA_BLOCK_SELECTOR = '[data-mine-agenda-block]';

/** `scroller.js`'s own scroll pane — see `useMineAgendaZoom.ts`'s identical constant and its own note on why this is read directly rather than shared. */
export const MINE_AGENDA_PANE_SELECTOR = '.tasks-pane';

/** New markers this file needs — see this file's own top docblock. Bare, numeric minutes, on `[data-mine-agenda-canvas]`. */
export const MINE_AGENDA_WINDOW_START_ATTR = 'data-window-start';
export const MINE_AGENDA_WINDOW_END_ATTR = 'data-window-end';

/** The minute of the day, as the grid counts it — `agenda-now.js:38-40`'s own `minutesOf`. */
export function mineAgendaMinutesOf(at: Date): number {
  return at.getHours() * 60 + at.getMinutes();
}

/**
 * The local date, `Y-m-d` — `agenda-now.js:53-60`'s own `ymd`.
 *
 * ⚠️ BY HAND, NEVER `toISOString()` — that serialises local midnight as UTC,
 * which east of Greenwich is the day before. Same rule, same reason, as
 * every other `ymd()` in this codebase.
 */
export function mineAgendaYmd(at: Date): string {
  const month = String(at.getMonth() + 1);
  const day = String(at.getDate());

  return `${at.getFullYear()}-${month.length === 1 ? `0${month}` : month}-${day.length === 1 ? `0${day}` : day}`;
}

/** Whether a minute falls on the grid as it is currently drawn — `agenda-now.js:73-75`'s own `onGrid`. Half-open: a minute exactly at the end is off-grid. */
export function mineAgendaOnGrid(minutes: number, window: { start: number; end: number }): boolean {
  return minutes >= window.start && minutes < window.end;
}

/** How many minutes the number in an attribute is, or a fallback — `agenda-now.js:85-99`'s own `attributeMinutes`. Clamped to `[0, DAY_MINUTES]`; a corrupt or absent attribute cannot put the grid at a negative or day-spanning offset. */
export function mineAgendaAttributeMinutes(element: Element | null, name: string, fallback: number): number {
  if (element === null) {
    return fallback;
  }

  const raw = element.getAttribute(name);

  if (raw === null || raw === '') {
    return fallback;
  }

  const minutes = Number(raw);

  return isFinite(minutes) && minutes >= 0 && minutes <= MINE_AGENDA_DAY_MINUTES ? minutes : fallback;
}

/**
 * Move every line on the page to the minute it is now — `agenda-now.js:
 * 121-157`'s own `tick`, ported in behaviour AND in effect (see this file's
 * own top docblock on why writing `--start` alone moved nothing). Re-queries
 * the document fresh (no cached elements), re-derives "is this column still
 * today" and the window fresh, every call — see this file's own top docblock
 * on why that is the whole point, not an inefficiency.
 *
 * @param hourHeightPx `useMineAgendaZoom`'s own live number — the same one
 *        `MineAgendaGrid` drew the line's first `top` from.
 */
export function tickMineAgendaNowLines(hourHeightPx: number): void {
  const at = new Date();
  const minutes = mineAgendaMinutesOf(at);
  const today = mineAgendaYmd(at);

  document.querySelectorAll(MINE_AGENDA_NOW_SELECTOR).forEach((line) => {
    const canvas = line.closest(MINE_AGENDA_CANVAS_SELECTOR);
    const day = canvas?.getAttribute('data-mine-agenda-canvas') ?? null;

    // Simpler than vanilla's `day === null || day === today` — every canvas
    // in this markup carries a real date (contract §0), so there is no
    // "single-day clock, no attribute at all" case to special-case. See this
    // file's own top docblock.
    const here = day === today;

    const windowStart = mineAgendaAttributeMinutes(canvas, MINE_AGENDA_WINDOW_START_ATTR, 0);

    const shown =
      here &&
      mineAgendaOnGrid(minutes, {
        start: windowStart,
        end: mineAgendaAttributeMinutes(canvas, MINE_AGENDA_WINDOW_END_ATTR, MINE_AGENDA_DAY_MINUTES),
      });

    if (line instanceof HTMLElement) {
      line.hidden = !shown;

      if (shown) {
        // The position, and it is the ONLY write here that moves anything —
        // `blockTop` is `MineAgendaGrid`'s own import, so the ticker's pixel
        // and the first paint's pixel come out of one formula.
        line.style.top = `${blockTop(minutes, windowStart, hourHeightPx, rowTopsFrom(canvas?.getAttribute('data-row-tops')))}px`;
        // The minute, said the way `agenda-now.js` says it. Read by nothing
        // — see this file's own top docblock.
        line.style.setProperty('--start', String(minutes));
      }
    }
  });
}

/**
 * The now-line ticker. Call once per mounted agenda screen (`AgendaHost.tsx`,
 * batch H). Ticks immediately, then on a minute-aligned schedule
 * (`agenda-now.js:170-178`'s own `schedule`, never a naive `setInterval` —
 * see this file's own top docblock and that file's own comment on drift),
 * and again on every `visibilitychange` that reveals the tab
 * (`agenda-now.js:188-192`, a backgrounded/suspended tab's timers are
 * throttled or stopped outright by the browser).
 *
 * ⚠️ AND AGAIN AFTER EVERY RENDER OF THE HOST — the corrector below, with no
 * dependency array, `AgendaHost.tsx`'s own seam-3 pattern. The line's inline
 * `top` is React's to write too (`MineAgendaGrid` renders it from the
 * SERVER's `nowMinutes`), so any commit that changes `windowStart` or
 * `hourHeightPx` — a fold press, a zoom step, a phone crossing 640px — puts
 * the server's stale minute back on the element. Re-ticking on the same
 * commit corrects it before the reader sees a frame of it.
 *
 * ⚠️ WHICH IS WHY IT IS A `useLayoutEffect` — fix review R6. A PASSIVE effect
 * runs AFTER the browser has painted, so the sentence above was not true of
 * it: a fold press or a zoom step painted one whole frame at
 * `blockTop(props.nowMinutes, …)`, the minute the SERVER rendered, before the
 * corrector put the real one back. At three hours of drift and a 96px hour
 * that is a ~288px jump on every fold. `useMineAgendaZoom.ts:566` made this
 * exact move for L39/seams #9; this is the same fix on the same screen. Note
 * it costs no layout READ — `blockTop()` is pure arithmetic over numbers this
 * hook already holds, so nothing here forces a synchronous reflow.
 *
 * ⚠️ CALL THIS *AFTER* THE EFFECT THAT WRITES `data-window-start` —
 * `AgendaHost.tsx` says the same thing at its own call site. Effects run in
 * declaration order within a component: called above seam 3, the very first
 * tick would read a canvas with no window attributes yet, fall back to
 * `0`/`1440` and move the line to midnight's offset for a whole minute.
 */
export function useMineAgendaNow(hourHeightPx: number, onMinute?: (minutes: number) => void): void {
  // Plan §11: a host whose folds and labels follow now hears each tick — the same timer, never a second one.
  const onMinuteRef = useRef(onMinute);

  onMinuteRef.current = onMinute;

  // Read fresh at tick time, never captured at bind time — the identical
  // shape `useMineAgendaReveal` below uses for the same number, kept to the
  // letter (assigned in an effect, never during render) so the two hooks in
  // this file read the same way.
  const hourHeightRef = useRef(hourHeightPx);

  // ⚠️ A LAYOUT EFFECT TOO, AND DECLARED FIRST — fix review R6's own
  // second half. The corrector at the bottom of this hook reads
  // `hourHeightRef.current`; as a layout effect it now runs BEFORE every
  // passive effect on the same commit, so a ref synced passively would have
  // handed it the PREVIOUS zoom step's hour height on the very commit a zoom
  // step changed it — trading a stale minute for a stale pixel-per-minute.
  // Layout effects run in declaration order within a component, so this one
  // lands first and the corrector reads the number this render was drawn
  // with. The TICKER (a passive effect, a timer) is unaffected either way.
  useLayoutEffect(() => {
    hourHeightRef.current = hourHeightPx;
  }, [hourHeightPx]);

  useEffect(() => {
    if (typeof document === 'undefined') {
      return undefined;
    }

    // Mirrors `agenda-now.js:112-114`'s own load-time bail-out. Less load
    // bearing here than in vanilla (that script runs on every document;
    // this hook is only ever mounted by `AgendaHost.tsx`, which exists only
    // on an agenda screen) but kept for the same reason and at no cost: a
    // mount that races ahead of batch T's own first paint ticks nothing
    // rather than looping over an empty `NodeList` on a timer forever.
    if (document.querySelector(MINE_AGENDA_SCOPE_SELECTOR) === null) {
      return undefined;
    }

    let timeoutId: number | null = null;

    function schedule(): void {
      const at = new Date();
      const untilNextMinute = 60000 - (at.getSeconds() * 1000 + at.getMilliseconds());

      timeoutId = window.setTimeout(() => {
        tickMineAgendaNowLines(hourHeightRef.current);
        onMinuteRef.current?.(mineAgendaMinutesOf(new Date()));
        schedule();
      }, Math.max(250, untilNextMinute));
    }

    tickMineAgendaNowLines(hourHeightRef.current);
    schedule();

    function onVisibility(): void {
      if (!document.hidden) {
        tickMineAgendaNowLines(hourHeightRef.current);
        onMinuteRef.current?.(mineAgendaMinutesOf(new Date()));
      }
    }

    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }

      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Every render of the host — see this hook's own docblock. No dependency
  // array on purpose: the values that invalidate the line's inline `top` are
  // props of a component this file cannot see. `useLayoutEffect`, so the
  // correction lands BEFORE the paint that would otherwise show the server's
  // minute — fix review R6.
  useLayoutEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }

    tickMineAgendaNowLines(hourHeightRef.current);
  });
}

/** `agenda.js:717-722`'s own `revealOffset` — pure, margin-aware. `null` means the mark is already fully on screen; nothing scrolls. */
export function mineAgendaRevealOffset(box: { top: number; bottom: number }, viewport: number, margin: number): number | null {
  if (box.top >= margin && box.bottom <= viewport) {
    return null;
  }

  return box.top - margin;
}

/** `scroller.js`'s own pane, read directly — see `useMineAgendaZoom.ts`'s identical helper. */
function paneEl(): HTMLElement | null {
  return document.querySelector<HTMLElement>(MINE_AGENDA_PANE_SELECTOR);
}

function scrollPositionOf(pane: HTMLElement | null): number {
  return pane !== null ? pane.scrollTop : window.scrollY || 0;
}

/**
 * `agenda.js:4926-5002`'s own `reveal`, minus the `$planner`-only bail-out —
 * see this file's own top docblock. `hourHeightPx` is `useMineAgendaZoom`'s
 * own live number, so the 1.5-hour margin scales with whatever zoom step the
 * reader has chosen, exactly as vanilla's own `hourHeight()` read the LIVE
 * `--agenda-hour`.
 *
 * `root` (calendar-scroll plan, C) is where the mark is looked for — default
 * the agenda scope (`/plan`, desktop). The web's sideways strip passes the pane
 * on screen, so it never scrolls to a now-line in a pane off to the side.
 */
function revealNow(hourHeightPx: number, root?: () => Element | null): void {
  if (window.location.hash !== '' || scrollPositionOf(paneEl()) > 0) {
    return;
  }

  const scope = root === undefined ? document.querySelector(MINE_AGENDA_SCOPE_SELECTOR) : root();

  if (scope === null) {
    return;
  }

  const mark = scope.querySelector(MINE_AGENDA_NOW_SELECTOR) ?? scope.querySelector(MINE_AGENDA_BLOCK_SELECTOR);

  if (mark === null) {
    return;
  }

  const pane = paneEl();
  const rect = mark.getBoundingClientRect();
  const origin = pane !== null ? pane.getBoundingClientRect().top : 0;
  const box = { top: rect.top - origin, bottom: rect.bottom - origin };
  const viewport = pane !== null ? pane.clientHeight : window.innerHeight || document.documentElement.clientHeight;

  const offset = mineAgendaRevealOffset(box, viewport, hourHeightPx * 1.5);

  if (offset === null) {
    return;
  }

  const to = Math.max(0, scrollPositionOf(pane) + offset);

  if (pane !== null) {
    pane.scrollTop = to;

    return;
  }

  window.scrollTo(0, to);
}

/**
 * Scroll-to-now on load — call once per mounted agenda screen, alongside
 * `useMineAgendaNow()`. See this file's own top docblock on why this is a
 * separate hook (not folded into the ticker) and on the ordering contract
 * batch H owns.
 *
 * `hourHeightPx` is read fresh at the moment the reveal actually fires (a
 * `ref`, not a dependency) — it changes across renders (a remembered zoom
 * step landing after mount, most likely) but the reveal itself must still
 * run exactly once, not once per zoom change.
 */
export function useMineAgendaReveal(hourHeightPx: number, root?: () => Element | null): { readonly current: boolean } {
  const hourHeightRef = useRef(hourHeightPx);
  const rootRef = useRef(root);
  // Whether the reveal has had its turn — until then, nobody else scrolls the grid.
  const revealed = useRef(false);

  rootRef.current = root;

  useEffect(() => {
    hourHeightRef.current = hourHeightPx;
  }, [hourHeightPx]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }

    let cancelled = false;
    let rafId: number | null = null;

    function runReveal(): void {
      if (cancelled) {
        return;
      }

      revealNow(hourHeightRef.current, rootRef.current);
      revealed.current = true;
    }

    function onLoad(): void {
      rafId = window.requestAnimationFrame(runReveal);
    }

    // `agenda.js:5049-5055`'s own double-wait: after `load` (or immediately,
    // if the script runs after `load` already fired), then one more frame —
    // see this file's own top docblock on why the ORDER this used to get for
    // free from script-tag position is now batch H's own responsibility.
    if (document.readyState === 'complete') {
      rafId = window.requestAnimationFrame(runReveal);
    } else {
      window.addEventListener('load', onLoad);
    }

    return () => {
      cancelled = true;

      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }

      window.removeEventListener('load', onLoad);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return revealed;
}
