/**
 * The agenda's hour-height zoom for React `/mine` (`cal=day`/`cal=days`) —
 * stage 4b, batch Z.
 *
 * Ports `resources/js/app/zoom-stepper.js` (354 lines) and
 * `resources/js/app/agenda-zoom.js` (356 lines), both read in full. Neither
 * file is edited, imported, or loaded here — see the ⚠️ below on why not.
 * Both left this repository in `b2aced05` (2026-09-15, "/mine answers React
 * everywhere"); `agenda-now.js` followed in round 6 (2026-09-18). Nothing in
 * the tree still runs that vanilla trio against `.tasks-agenda`: `/plan` and
 * a space's calendar are Inertia-served and reuse THIS hook (and
 * `useMineAgendaNow`) against the React markers, and `zoom-stepper.js`'s
 * timeline half lives in `useMineTimelineZoom.ts`. `stage4b-contract.md`
 * §5/§7 asked for the faithful re-implementation; this file remains that
 * re-implementation in TypeScript, against the React markup's own vocabulary
 * — never a wrapper around vanilla globals, and now there is nothing left
 * for it to wrap.
 *
 * ⚠️ WHY NOT IMPORT THE ORIGINALS: both were classic `(function (window) {…})`
 * IIFEs that assigned to `window.TasksZoomStepper`/`window.TasksAgendaZoom` —
 * not ES modules, nothing to `import`. `resources/js/app` is excluded from
 * this program's `tsconfig.json` (`allowJs: false`) for exactly this reason
 * (`runClock.ts`'s own `@ts-expect-error` dynamic `import()` is how THIS
 * tree reaches a vanilla module when it genuinely needs the same instance;
 * zoom does not — the agenda's hour-height is reader state, not a shared
 * singleton, and the originals no longer exist on disk to share with).
 *
 * ⚠️ `localStorage` KEY `'app.agenda.zoom'`, UNCHANGED — `MINE_AGENDA_ZOOM_
 * STORAGE_KEY` below. `/plan` reads the identical key into the identical
 * five-rung ladder through this same hook (`screens/App/Plan.tsx` calls it
 * once and hands the result to head and clock); a different key here would
 * silently reset a reader's chosen hour height the moment they moved between
 * `/mine` and `/plan`.
 *
 * ⚠️ THE `FALLBACK_HOUR` FINDING (contract §5, §8.9) — `agenda-zoom.js:128`
 * reads `declared > 0 ? declared : FALLBACK_HOUR`, and `FALLBACK_HOUR` is
 * never declared anywhere in that file or this repository (confirmed by
 * grep). It is dead code today only because `.tasks-agenda` always also
 * carries `.tasks-calendar.is-day`/`.tasks-agenda-days` in Blade, so
 * `--agenda-hour-base` always resolves; a TypeScript port cannot carry an
 * undeclared free variable forward at all (it is a compile error, not a
 * latent runtime one). `MINE_AGENDA_ZOOM_FALLBACK_HOUR_PX` below is `96` —
 * agenda-zoom.js's own docblock names this as "the stylesheet's" unzoomed,
 * non-phone hour (line 18: "96px an hour... and a phone's is 104"), so `96`
 * is the documented answer, not a guess. It only ever bites if
 * `--agenda-hour-base` is unreadable on whatever root batch T renders (a
 * missing CSS rule, most likely) — same as vanilla, this is a safety net for
 * a build error elsewhere, never the everyday path.
 *
 * ⚠️ NEW MARKERS THIS FILE NEEDS, NONE OF THEM IN CONTRACT §0 — declared
 * here per the contract's own rule ("if you need one, add it HERE and say so
 * in your report"):
 *
 *   - `[data-mine-agenda-scope]` (already in §0, "the agenda root") is where
 *     `--agenda-hour-base` is read and `--agenda-hour` is written — the
 *     direct equivalent of vanilla's `document.querySelector('.tasks-agenda')`.
 *     Batch T's CSS must declare `--agenda-hour-base` on this selector (the
 *     way `app.css:1801-1833` declares it on `.tasks-calendar.is-day,
 *     .tasks-calendar.tasks-agenda-days` today) for anything here to have a
 *     real number to multiply.
 *   - `data-mine-agenda-zooming` (bare, present-only — the `spanDrag.ts`
 *     convention, `data-mine-cal-span-dragging`'s own shape) replaces
 *     vanilla's `agenda.classList.add('is-zooming')`/`.remove(...)`. Tier A
 *     emits no `className`, so this is the CSS hook a fold's own collapse
 *     transition must be suppressed against while a zoom is landing —
 *     `[data-mine-agenda-zooming] { ... transition: none !important ... }`
 *     on whatever carries that transition is batch T's own CSS to write; this
 *     file holds it through the React commit and the layout read that measures
 *     the resized rows.
 *
 * ⚠️ `[data-mine-agenda-canvas]` STANDS IN FOR VANILLA'S SEPARATE `ruler`
 * MEASUREMENT. `agenda-zoom.js`'s own `geometry().clock` reads
 * `ruler.getBoundingClientRect().height` — `.tasks-agenda-ruler`, a container
 * with no twin in contract §0's vocabulary. Rather than inventing one, this
 * file measures ANY ONE canvas instead (`MINE_AGENDA_CANVAS_SELECTOR`,
 * already §0's own marker), on the strength of `agenda-zoom.js`'s own
 * comment at its `canvas` lookup: "the columns of a multi-day clock are laid
 * out side by side against the same ruler... the top edge this anchors on is
 * the same in every one" — a ruler and its canvases share both their top AND
 * their total height by construction (every hour row lines up against every
 * gridline), so the canvas's own `getBoundingClientRect()` answers the
 * identical two numbers (`fixed`'s origin, `clock`'s height) a dedicated
 * ruler measurement would. If batch T's grid ever draws a ruler whose height
 * can genuinely diverge from a canvas's (e.g. one is `overflow: hidden` and
 * the other is not), this substitution needs revisiting — said here and in
 * this batch's own report rather than silently assumed correct forever.
 *
 * ⚠️ NO DOM EQUIVALENT OF `window.TasksAgenda.rebrief()` IS CALLED. Vanilla's
 * `apply()` calls it unconditionally after every zoom because "which blocks
 * have room for their facts is agenda.js's rule... a different answer at
 * every step" (agenda-zoom.js:240-241) and nothing else would re-run that
 * per-pixel decision. In React, `hourHeightPx` below is REACT STATE — batch
 * T's block/chip components read it as a prop and re-render (recomputing
 * their own is-brief/is-snug-equivalent styling) for free the moment it
 * changes. There is no imperative callback to wire; if batch T's chip needs
 * a helper for "is this brief at this height", that helper lives in
 * `agendaCalc.ts` (batch T's own file, ported from `briefMinutes()`), not
 * here.
 *
 * ⚠️ NO DOM EQUIVALENT OF `refresh(out, into, step, ladder)` OR `wire(out,
 * into, nudge)` IS EXPORTED. Both are vanilla's imperative
 * `button.disabled = …` writes and `addEventListener('click', …)` binds.
 * `UseMineAgendaZoomResult.zoomOutDisabled`/`zoomInDisabled` below are the
 * SAME boolean arithmetic (`step <= 0` / `step >= ladder.length - 1`) as
 * plain react state batch T's own `Pressable`s read as a `disabled` prop —
 * the declarative equivalent, not a second mechanism beside it.
 * `zoomIn`/`zoomOut` are the two functions batch T wires to `onPress`; there
 * is no `data-mine-agenda-zoom` click LISTENER bound here, because Tier A
 * owns the press, not the DOM node's identity.
 *
 * ⚠️ NO EQUIVALENT OF THE `tasks:view-redrawn` RE-BINDING IS NEEDED.
 * `agenda-zoom.js:334-343` re-finds `ruler`/`canvas` on that event because
 * Blade's `view-refresh.js` replaces the WHOLE subtree's `innerHTML`, which
 * would otherwise leave it holding two detached references. This file never
 * caches an element reference across a render — `document.querySelector` is
 * called fresh inside `apply()` on every step change — so there is nothing
 * that can go stale for a React re-render (of any kind, partial or full) to
 * invalidate.
 *
 * ⚠️ `hourHeightPx` STARTS AT THE FALLBACK ON EVERY RENDER PASS, SERVER AND
 * CLIENT ALIKE — deliberately, not a bug. Reading `--agenda-hour-base`
 * needs `getComputedStyle`, which does not exist during SSR and must not be
 * read from a render body even on the client (see `runClock.ts`'s own
 * docblock on the identical trap: a value that depends on `window` computed
 * inline during a hydrating first render can disagree with what the server
 * sent and React logs a hydration mismatch). So, like that file, this one's
 * state starts at a fixed, SSR-safe number on every pass and is corrected
 * once a `useEffect` has actually run — here, that means a mobile reader
 * whose real base is 104px sees one corrected paint after mount rather than
 * a value computed during hydration itself. Batch T's own grid, drawing from
 * `hourHeightPx`, inherits that same one-paint correction; nothing about it
 * is specific to zoom.
 *
 * ⚠️ `key`/`ladder` ARE NOT PARAMETERS HERE, UNLIKE `zoom-stepper.js`'s OWN
 * `stored(key, ladder, fallback)`/`clampStep(ladder, step, fallback)`. That
 * file is shared between two different ladders (the timeline's own widths,
 * this one's factors); this file serves exactly one, so
 * `mineAgendaStoredStep`/`mineAgendaRememberStep` below bake in
 * `MINE_AGENDA_ZOOM_STORAGE_KEY`/`MINE_AGENDA_ZOOM_STEPS` rather than asking
 * every caller to repeat them. `mineAgendaClampStep`/`mineAgendaHeightAt`/
 * `mineAgendaKeepAnchored`/`mineAgendaPinchRungs` keep the general,
 * ladder-agnostic signatures `zoom-stepper.js` itself declares, so a test can
 * compare them line for line against the source.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

/** `zoom-stepper.js:118`'s own value — see this file's own top docblock. */
const MINE_AGENDA_ZOOM_PINCH_SPAN = 32;

/** `zoom-stepper.js:129`'s own value. */
const MINE_AGENDA_ZOOM_PINCH_SCALE = 100;

/** `agenda-zoom.js:52`'s own ladder — factors on `--agenda-hour-base`, never pixels. See this file's own top docblock. */
export const MINE_AGENDA_ZOOM_STEPS = [0.6, 0.8, 1, 1.35, 1.8] as const;

/** The rung whose factor is `1`: the stylesheet's own unzoomed height, so nothing is written inline there. */
export const MINE_AGENDA_ZOOM_NATURAL_STEP = 2;

/**
 * The rung a reader with no stored choice gets: index 1, 0.8x. At 1.0x the
 * plan timeline showed ~2.5 hours at once; 0.8x shows a working afternoon.
 * A stored choice always wins, and the shared bucket means My tasks agenda follows.
 */
export const MINE_AGENDA_ZOOM_DEFAULT_STEP = 1;

/** `agenda-zoom.js:58`'s own bucket. Shared with `/plan` and a space's calendar — see this file's own top docblock. Do not change. */
export const MINE_AGENDA_ZOOM_STORAGE_KEY = 'app.agenda.zoom';

/** The chosen replacement for `agenda-zoom.js:128`'s undeclared `FALLBACK_HOUR` — see this file's own top docblock. */
export const MINE_AGENDA_ZOOM_FALLBACK_HOUR_PX = 96;

/**
 * `app.css:1844`'s own `--agenda-gutter: 62px`, and the number every Tier A
 * agenda component defaults to when this hook has not spoken yet.
 *
 * ⚠️ IT IS NOT A CONSTANT ON A PHONE — `app.css:3096` redeclares it as `46px`
 * under `(max-width: 640px)` for `[data-mine-agenda-scope]`, the same
 * breakpoint that makes an hour 104px instead of 96. The hour half of that
 * pair has been read back through `getComputedStyle` since batch Z; the
 * gutter half was hardcoded 62 in all four Tier A places, so the narrowest
 * screen in the product drew its ruler 16px wider than the stylesheet asked
 * (parity review #10, measured: canvas x=82 against Blade's x=67). Read here,
 * beside the hour, because this is the one file that already owns a
 * `getComputedStyle` on the scope root — see this file's own top docblock on
 * why Tier A cannot ask for itself.
 */
export const MINE_AGENDA_GUTTER_FALLBACK_PX = 62;

/** The agenda root — contract §0's own `data-mine-agenda-scope`. */
export const MINE_AGENDA_SCOPE_SELECTOR = '[data-mine-agenda-scope]';

/** Any one day column's hour canvas — contract §0's own `data-mine-agenda-canvas`. Stands in for a dedicated ruler measurement; see this file's own top docblock. */
export const MINE_AGENDA_CANVAS_SELECTOR = '[data-mine-agenda-canvas]';

/** The one scrolling element on an app-shell page — `scroller.js`'s own `.tasks-pane`, read directly rather than through a shared port (mirrors `agenda-zoom.js`'s own choice: "guarded independently rather than importing it", and `TaskPanelHost.tsx:374`'s own precedent for a Tier B file reading this class straight). */
export const MINE_AGENDA_PANE_SELECTOR = '.tasks-pane';

/** New marker (see this file's own top docblock) — bare, present only for the duration of one zoom's DOM write, so a fold's own collapse transition does not run against it. */
export const MINE_AGENDA_ZOOMING_ATTR = 'data-mine-agenda-zooming';

/**
 * Which rung a step lands on, whatever it was asked for — `zoom-stepper.js:
 * 44-52`'s own `clampStep`, ported verbatim. Clamped, never wrapped; a
 * `localStorage` string is handled by `Number(step)`, same as the source.
 */
export function mineAgendaClampStep(ladder: readonly number[], step: number | string, fallback: number): number {
  const asked = Math.round(Number(step));

  if (!isFinite(asked)) {
    return fallback;
  }

  return Math.max(0, Math.min(ladder.length - 1, asked));
}

/**
 * How tall an hour is at a step, given the height the stylesheet draws —
 * `agenda-zoom.js:77-79`'s own `heightAt`. Rounded to a whole pixel — see
 * that file's own comment: the ruler's rows and the canvas's gridlines are
 * separate measurements of the same property, and a fractional hour would
 * land them on opposite sides of a subpixel boundary.
 */
export function mineAgendaHeightAt(base: number, step: number): number {
  return Math.round(base * MINE_AGENDA_ZOOM_STEPS[mineAgendaClampStep(MINE_AGENDA_ZOOM_STEPS, step, MINE_AGENDA_ZOOM_DEFAULT_STEP)]);
}

/**
 * Where to scroll so that what was under a point stays under it —
 * `zoom-stepper.js:90-101`'s own `keepAnchored`, ported verbatim (one axis,
 * the agenda's own `top`). See that file's own docblock for the full
 * argument; in short: `fixed` (the all-day band, the masthead) is held out
 * of the scaling, and the fraction of the SCALABLE content under `at` (the
 * viewport's middle unless the caller names a point) is preserved across the
 * resize.
 */
export function mineAgendaKeepAnchored(offset: number, viewport: number, fixed: number, oldContent: number, newContent: number, at?: number): number {
  const oldScaled = Math.max(1, oldContent - fixed);
  const newScaled = Math.max(0, newContent - fixed);
  const hold = typeof at === 'number' && isFinite(at) ? at : viewport / 2;

  const point = offset + hold - fixed;
  const scaled = (point / oldScaled) * newScaled;

  return Math.max(0, Math.round(scaled + fixed - hold));
}

/**
 * How many rungs a run of pinching has earned, and what is left over —
 * `zoom-stepper.js:153-166`'s own `pinchRungs`, ported verbatim including the
 * `rungs === 0 ? 0 : -rungs` guard against a `-0` a reversal-carry-drop would
 * otherwise sometimes produce (`Object.is`/`deepStrictEqual` distinguish it
 * from `0`, which is exactly the kind of thing a test can get wrong instead
 * of the arithmetic).
 */
export function mineAgendaPinchRungs(carried: number, delta: number): { rungs: number; carried: number } {
  const total = carried > 0 === delta > 0 ? carried + delta : delta;
  const rungs = (total / MINE_AGENDA_ZOOM_PINCH_SPAN) | 0;

  return {
    rungs: rungs === 0 ? 0 : -rungs,
    carried: total - rungs * MINE_AGENDA_ZOOM_PINCH_SPAN,
  };
}

/** What was stored, if anything readable — `zoom-stepper.js:271-279`'s own `stored`, baked to this file's own key/ladder/fallback. `null` (not the fallback) means nothing is stored or storage threw; the caller draws the natural step in that case. */
export function mineAgendaStoredStep(): number | null {
  try {
    if (typeof window === 'undefined') {
      return null;
    }

    const raw = window.localStorage.getItem(MINE_AGENDA_ZOOM_STORAGE_KEY);

    return raw === null ? null : mineAgendaClampStep(MINE_AGENDA_ZOOM_STEPS, raw, MINE_AGENDA_ZOOM_DEFAULT_STEP);
  } catch {
    return null;
  }
}

/** Keep the choice, if the browser will have it — `zoom-stepper.js:288-295`'s own `remember`. A browser that will not remember is still zoomed for as long as the page is open. */
export function mineAgendaRememberStep(value: number): void {
  try {
    if (typeof window === 'undefined') {
      return;
    }

    window.localStorage.setItem(MINE_AGENDA_ZOOM_STORAGE_KEY, String(value));
  } catch {
    // A browser that will not remember is a browser that will not remember.
  }
}

/** Safari's own non-standard gesture events carry an absolute `scale`, never a `deltaY` — `zoom-stepper.js:195-256`'s own shape, typed locally since no DOM lib declares these. */
export interface MineAgendaGestureEvent {
  scale?: number;
  clientX: number;
  clientY: number;
  target: EventTarget | null;
  timeStamp: number;
  preventDefault(): void;
}

/**
 * Let a pinch over an element step its ladder — `zoom-stepper.js:195-256`'s
 * own `pinch`, ported verbatim (same two input paths, same `gesturing` flag
 * so Safari's own `ctrl+wheel` echo of a trackpad pinch never double-counts
 * it, same non-passive `wheel` listener so `preventDefault` is legal).
 *
 * Returns an unbind function — `pinch()` itself never tears down (it is
 * called once, at the foot of a page that is never replaced), but a React
 * component mounts and unmounts, so this file's own caller needs one.
 */
export function mineAgendaBindPinch(
  element: Element | Document,
  onRungs: (rungs: number, event: MineAgendaGestureEvent) => void,
  onPinch?: (event: MineAgendaGestureEvent) => void,
  /** Bound on `document`: only a pinch over this selector is ours, the rest keeps the browser's. */
  within?: string
): () => void {
  const ours = (target: EventTarget | null): boolean =>
    within === undefined || (target instanceof Element && target.closest(within) !== null);

  let carried = 0;
  let gesturing = false;
  let scale = 1;

  function spend(delta: number, event: MineAgendaGestureEvent): void {
    onPinch?.(event);

    const run = mineAgendaPinchRungs(carried, delta);

    carried = run.carried;

    if (run.rungs !== 0) {
      onRungs(run.rungs, event);
    }
  }

  function onWheel(event: WheelEvent): void {
    if (!event.ctrlKey || gesturing || !ours(event.target)) {
      return;
    }

    event.preventDefault();
    spend(event.deltaY, event);
  }

  function onGestureStart(event: Event): void {
    const gestureEvent = event as unknown as MineAgendaGestureEvent;

    if (!ours(gestureEvent.target)) return;

    gestureEvent.preventDefault();
    gesturing = true;
    scale = gestureEvent.scale ?? 1;
    carried = 0;
  }

  function onGestureChange(event: Event): void {
    const gestureEvent = event as unknown as MineAgendaGestureEvent;

    if (!gesturing && !ours(gestureEvent.target)) return;

    gestureEvent.preventDefault();

    // A gesture that began before this binder did (a mode step's remount
    // mid-pinch) has a cumulative `scale` it never saw start — step 9.
    if (!gesturing) return;

    const now = gestureEvent.scale ?? scale;

    spend((scale - now) * MINE_AGENDA_ZOOM_PINCH_SCALE, gestureEvent);
    scale = now;
  }

  function onGestureEnd(event: Event): void {
    if (gesturing || ours(event.target)) (event as unknown as MineAgendaGestureEvent).preventDefault();

    gesturing = false;
    carried = 0;
  }

  // ⚠️ A NON-PASSIVE `wheel` MAKES THE BROWSER WAIT ON IT BEFORE EVERY SCROLL
  // it covers — so on `document` it is bound only while the pointer is over
  // the scope. Bound on `document` still, not on the scope node: a pinch that
  // steps days → day redraws the scope under a pointer that never moved.
  let wheelOn: Element | Document | null = null;

  function wheelTo(node: Element | Document | null): void {
    if (node === wheelOn) return;

    wheelOn?.removeEventListener('wheel', onWheel as EventListener);
    wheelOn = node;
    wheelOn?.addEventListener('wheel', onWheel as EventListener, { passive: false });
  }

  function onOver(event: Event): void {
    wheelTo(ours(event.target) ? element : null);
  }

  if (within === undefined) {
    wheelTo(element);
  } else {
    element.addEventListener('pointerover', onOver);
  }

  element.addEventListener('gesturestart', onGestureStart);
  element.addEventListener('gesturechange', onGestureChange);
  element.addEventListener('gestureend', onGestureEnd);

  return () => {
    wheelTo(null);
    if (within !== undefined) element.removeEventListener('pointerover', onOver);
    element.removeEventListener('gesturestart', onGestureStart);
    element.removeEventListener('gesturechange', onGestureChange);
    element.removeEventListener('gestureend', onGestureEnd);
  };
}

/** What actually scrolls, if anything but the document does — `agenda-zoom.js:136-138`'s own `paneEl`. */
function paneEl(): HTMLElement | null {
  return typeof document === 'undefined' ? null : document.querySelector<HTMLElement>(MINE_AGENDA_PANE_SELECTOR);
}

/** `agenda-zoom.js:174-176`'s own inline read, factored out for reuse between `geometry()` and `scrollPositionOf()`'s own callers. */
function scrollPositionOf(pane: HTMLElement | null): number {
  if (pane !== null) {
    return pane.scrollTop;
  }

  return typeof window === 'undefined' ? 0 : window.scrollY || 0;
}

/** `agenda-zoom.js:152-160`'s own `scrollToY`. */
function scrollPaneTo(pane: HTMLElement | null, y: number): void {
  if (pane !== null) {
    pane.scrollTop = y;

    return;
  }

  if (typeof window !== 'undefined') {
    window.scrollTo(0, y);
  }
}

/** `agenda-zoom.js:123-129`'s own `base`, corrected per this file's own top docblock. `--agenda-hour-base`, never `--agenda-hour` — reading the second back would compound the zoom on itself. */
function readBaseHeight(scope: HTMLElement): number {
  const declared = parseFloat(window.getComputedStyle(scope).getPropertyValue('--agenda-hour-base'));

  return declared > 0 ? declared : MINE_AGENDA_ZOOM_FALLBACK_HOUR_PX;
}

/** `--agenda-gutter`, the twin of `readBaseHeight` above and read on the identical terms — see `MINE_AGENDA_GUTTER_FALLBACK_PX`. Never zoomed: the gutter is a width the ladder has nothing to say about, so this is the stylesheet's own number passed straight through. */
function readGutter(scope: HTMLElement): number {
  const declared = parseFloat(window.getComputedStyle(scope).getPropertyValue('--agenda-gutter'));

  return declared > 0 ? declared : MINE_AGENDA_GUTTER_FALLBACK_PX;
}

export interface UseMineAgendaZoomResult {
  /**
   * Pixels for one hour at the current step. Feed this straight to batch
   * T's grid as a plain prop — Tier A cannot read `--agenda-hour-base`
   * itself (no DOM), so this hook is the one place that arithmetic happens.
   * Starts at the fallback on every render pass and corrects one paint after
   * mount — see this file's own top docblock.
   */
  hourHeightPx: number;
  /**
   * Pixels the hour gutter draws as — `--agenda-gutter`, read back on exactly
   * the terms `hourHeightPx` reads `--agenda-hour-base`, and handed to
   * `MineAgendaGrid`/`MineAgendaBand`/`MineAgendaFold` as `gutterPx`. Not a
   * zoom factor: the ladder scales HEIGHT, and the gutter is the same width at
   * every rung. Re-read on every `apply()`, so a resize across 640px moves it.
   */
  gutterPx: number;
  /** The ladder index in force, 0-4. Debugging/tests only — nothing renders a numeral, matching `zoom-stepper.js`'s own "the range is the only readout" rule. */
  step: number;
  /** `step <= 0` — wire straight to the zoom-out button's `disabled`. */
  zoomOutDisabled: boolean;
  /** `step >= STEPS.length - 1` — wire straight to the zoom-in button's `disabled`. */
  zoomInDisabled: boolean;
  /** One rung out (toward 0.6×), anchored on the viewport's middle. */
  zoomOut: () => void;
  /** One rung in (toward 1.8×), anchored on the viewport's middle. */
  zoomIn: () => void;
}

/**
 * The agenda's hour-height zoom. Call once per mounted agenda screen
 * (`AgendaHost.tsx`, batch H) — see this file's own top docblock for the
 * full design, and this batch's own report for the exact markers batch T's
 * grid must render for any of this to have something to measure.
 */
export function useMineAgendaZoom(options?: {
  /**
   * Calendar-scroll plan, decision G: a pinch that asks for a rung past the
   * ladder's end (`+1` in, `-1` out) is handed here instead of being dropped,
   * with the event under the pointer. Absent (`/plan`, desktop), a pinch past
   * either end does nothing, as before.
   */
  onPastEnd?: (direction: 1 | -1, event: MineAgendaGestureEvent) => void;
}): UseMineAgendaZoomResult {
  // The remembered rung from the first render: since the default is not the
  // natural rung, starting from the default drew one frame at the wrong height.
  const [step, setStep] = useState<number>(() => mineAgendaStoredStep() ?? MINE_AGENDA_ZOOM_DEFAULT_STEP);
  const [hourHeightPx, setHourHeightPx] = useState<number>(() =>
    mineAgendaHeightAt(MINE_AGENDA_ZOOM_FALLBACK_HOUR_PX, step)
  );
  const [gutterPx, setGutterPx] = useState<number>(MINE_AGENDA_GUTTER_FALLBACK_PX);

  // The latest step, for closures (the resize listener, the pinch callback)
  // that must never read a value captured at bind time — `chosenRef`'s own
  // shape in `useMineCardDetails.ts`.
  const stepRef = useRef(step);
  const pastEnd = useRef(options?.onPastEnd);
  pastEnd.current = options?.onPastEnd;
  // One gesture is a run of pinch events with no 300ms gap. `onPastEnd`
  // fires at most once per gesture, and never in one that changed the hour
  // height — the reader starts a new pinch to switch mode.
  const gesture = useRef({ last: -Infinity, spent: false });
  const finishZoom = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    const finish = finishZoom.current;
    finishZoom.current = null;
    finish?.();
  });

  /**
   * `agenda-zoom.js:202-264`'s own `apply` — every DOM write in one place,
   * adapted to React: snapshot geometry, flag the zoom, write the CSS
   * variable and publish row sizes, then measure and anchor in a layout effect.
   *
   * ⚠️ THE GUARD IS `wanted === stepRef.current && anchor`, NOT JUST
   * EQUALITY — a resize calls this with the CURRENT step and `anchor: false`
   * specifically to redo the write against a base that may have changed
   * across the 640px breakpoint even though the rung itself has not; see
   * `agenda-zoom.js`'s own identical guard.
   */
  function apply(next: number, anchor: boolean, at?: number): void {
    const wanted = mineAgendaClampStep(MINE_AGENDA_ZOOM_STEPS, next, MINE_AGENDA_ZOOM_DEFAULT_STEP);

    if (wanted === stepRef.current && anchor) {
      return;
    }

    const scope = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>(MINE_AGENDA_SCOPE_SELECTOR);
    const base = scope !== null ? readBaseHeight(scope) : MINE_AGENDA_ZOOM_FALLBACK_HOUR_PX;

    stepRef.current = wanted;

    // Tier A has not mounted its scope yet (or this hook is under test with
    // no fixture DOM) — nothing to measure, animate or scroll, but the
    // number a grid renders on ITS first paint still has to be right.
    if (scope === null) {
      setStep(wanted);
      setHourHeightPx(mineAgendaHeightAt(base, wanted));

      return;
    }

    setGutterPx(readGutter(scope));

    const canvas = document.querySelector<HTMLElement>(MINE_AGENDA_CANVAS_SELECTOR);
    const pane = paneEl();
    const top = scrollPositionOf(pane);
    const paneRect = pane !== null ? pane.getBoundingClientRect() : null;
    const canvasRect = canvas !== null ? canvas.getBoundingClientRect() : null;

    const before = {
      top,
      viewport: pane !== null ? pane.clientHeight : typeof window === 'undefined' ? 0 : window.innerHeight || 0,
      fixed: canvasRect !== null ? Math.round(canvasRect.top - (paneRect !== null ? paneRect.top : 0) + top) : 0,
      clock: canvasRect !== null ? Math.round(canvasRect.height) : 0,
    };

    // ⚠️ THE FOLD ANIMATES AND THE ZOOM MUST NOT — see this file's own top
    // docblock on `MINE_AGENDA_ZOOMING_ATTR`. Bracketed synchronously,
    // never through `useState`: a set-then-clear within one synchronous
    // call would batch into a single committed value under React and the
    // attribute would never actually reach the DOM.
    scope.setAttribute(MINE_AGENDA_ZOOMING_ATTR, '');

    if (wanted === MINE_AGENDA_ZOOM_NATURAL_STEP) {
      // Removed, not written — a computed pixel value pinned inline at the
      // natural step would be the same height today and a stale one the day
      // the stylesheet's own media query changes. `agenda-zoom.js:222-227`.
      scope.style.removeProperty('--agenda-hour');
    } else {
      scope.style.setProperty('--agenda-hour', `${mineAgendaHeightAt(base, wanted)}px`);
    }

    if (anchor) {
      // Tier A sizes hour rows with React props, not this CSS variable.
      // Measure after that commit, with transitions still disabled, so the
      // anchor uses the new geometry rather than the previous render's.
      finishZoom.current = () => {
        const newClock = canvas !== null ? Math.round(canvas.getBoundingClientRect().height) : before.clock;
        scope.removeAttribute(MINE_AGENDA_ZOOMING_ATTR);
        const held = typeof at === 'number' ? Math.max(0, Math.min(before.viewport, at)) : undefined;
        scrollPaneTo(pane, mineAgendaKeepAnchored(
          before.top, before.viewport, before.fixed,
          before.fixed + before.clock, before.fixed + newClock, held,
        ));
      };
    } else {
      scope.removeAttribute(MINE_AGENDA_ZOOMING_ATTR);
    }

    setStep(wanted);
    setHourHeightPx(mineAgendaHeightAt(base, wanted));
  }

  /** `agenda-zoom.js:271-280`'s own `nudge`. `by` is a rung COUNT, not a direction flag — a fast pinch can earn more than one at once. */
  function nudge(by: number, at?: number): void {
    const next = mineAgendaClampStep(MINE_AGENDA_ZOOM_STEPS, stepRef.current + by, MINE_AGENDA_ZOOM_DEFAULT_STEP);

    if (next === stepRef.current) {
      return;
    }

    apply(next, true, at);
    mineAgendaRememberStep(next);
  }

  // Mount: apply whatever is remembered, WITHOUT anchoring — `agenda-zoom.js:
  // 345-353`'s own comment: "this runs at the foot of the page, before the
  // reader has scrolled anything... there is no place to keep." Runs
  // unconditionally (not gated on `remembered !== null`) so that even a
  // reader with nothing stored gets `hourHeightPx` corrected from the
  // fallback to whatever `--agenda-hour-base` really measures — a
  // responsibility vanilla never had, since its own default-step page needs
  // no JS-supplied number at all (see this file's own top docblock).
  // ⚠️ `useLayoutEffect`, NOT `useEffect` — L39/seams review #9. A passive
  // effect runs AFTER the browser has painted, so a phone (whose real base is
  // 104px and whose real gutter is 46px) painted the whole grid at 96/62 and
  // then repainted it one frame later: a visible jump on exactly the screen
  // with the least room to spare. A layout effect runs before that first
  // paint. Nothing here reads layout it has not just written, so it costs one
  // synchronous `getComputedStyle` on mount.
  useLayoutEffect(() => {
    const remembered = mineAgendaStoredStep();

    apply(remembered ?? stepRef.current, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ⚠️ A SCOPE THAT MOUNTS AFTER THIS HOOK — the desktop's Plan draws its clock
  // once the day has been read — never had `apply()` write `--agenda-hour` on
  // it, so `agendaDrag.ts` read the natural 1x while the rows drew at the
  // default 0.8x. Once per scope node and rung: the scope's variable (and the
  // hour height drawn from its base) follow the rung in force.
  const synced = useRef<{ scope: HTMLElement | null; step: number }>({ scope: null, step: -1 });
  useLayoutEffect(() => {
    const scope = document.querySelector<HTMLElement>(MINE_AGENDA_SCOPE_SELECTOR);
    // `stepRef`, not `step`: the mount's `apply()` moved it in this same layout pass.
    const rung = stepRef.current;
    if (scope === null || (synced.current.scope === scope && synced.current.step === rung)) return;
    synced.current = { scope, step: rung };
    const height = mineAgendaHeightAt(readBaseHeight(scope), rung);
    const want = rung === MINE_AGENDA_ZOOM_NATURAL_STEP ? '' : `${height}px`;
    if (scope.style.getPropertyValue('--agenda-hour') !== want) {
      if (want === '') scope.style.removeProperty('--agenda-hour');
      else scope.style.setProperty('--agenda-hour', want);
    }
    if (height !== hourHeightPx) setHourHeightPx(height);
  });

  // Resize: re-apply, rAF-gated, only when a step is actually in force —
  // `agenda-zoom.js:303-316`'s own listener.
  useEffect(() => {
    let pending = false;
    let rafId: number | null = null;

    function onResize(): void {
      // ⚠️ NO `stepRef.current === DEFAULT_STEP` BAIL-OUT, AND THAT IS A
      // DELIBERATE DIVERGENCE FROM `agenda-zoom.js:296-301` — seams review
      // #9. Vanilla's reason ("at the natural step there is nothing written
      // to correct") is TRUE IN BLADE, where the stylesheet owns the height
      // and the media query re-resolves `--agenda-hour-base` on its own. In
      // React, Tier A draws from `hourHeightPx`/`gutterPx`, two numbers only
      // this hook supplies — so a reader at the natural step who rotated a
      // phone, or dragged a window across 640px, kept the OLD hour height and
      // the OLD gutter for the life of the page. `apply(step, false)` at the
      // natural step still REMOVES `--agenda-hour` (never pins a pixel), so
      // the DOM write vanilla was avoiding is still not made; what changes is
      // that the base is re-read and republished as state.
      if (pending) {
        return;
      }

      pending = true;
      rafId = window.requestAnimationFrame(() => {
        pending = false;
        apply(stepRef.current, false);
      });
    }

    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);

      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pinch over the scope root (`agenda-zoom.js:291-295` bound to `agenda`).
  // ⚠️ ON `document`, FILTERED TO THE SCOPE — never the scope node found at
  // mount: the desktop's Plan draws its clock only once the day has been read,
  // so the node looked up here was `null` and a pinch did nothing (§11c).
  useEffect(() => {
    return mineAgendaBindPinch(
      document,
      (rungs, event) => {
        if (pastEnd.current !== undefined && mineAgendaClampStep(MINE_AGENDA_ZOOM_STEPS, stepRef.current + rungs, MINE_AGENDA_ZOOM_DEFAULT_STEP) === stepRef.current) {
          if (!gesture.current.spent) pastEnd.current(rungs > 0 ? 1 : -1, event);

          gesture.current.spent = true;

          return;
        }

        gesture.current.spent = true;

        const pane = paneEl();

        nudge(rungs, event.clientY - (pane !== null ? pane.getBoundingClientRect().top : 0));
      },
      (event) => {
        if (event.timeStamp - gesture.current.last > 300) gesture.current.spent = false;

        gesture.current.last = event.timeStamp;
      },
      MINE_AGENDA_SCOPE_SELECTOR
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    hourHeightPx,
    gutterPx,
    step,
    zoomOutDisabled: step <= 0,
    zoomInDisabled: step >= MINE_AGENDA_ZOOM_STEPS.length - 1,
    zoomOut: useCallback(() => nudge(-1), []),
    zoomIn: useCallback(() => nudge(1), []),
  };
}
