/**
 * Where the React task panel is drawn — docked beside the view, laid over
 * it, or in the middle of the screen — and the arithmetic for how wide a
 * DOCKED panel may be. The store half of `resources/js/app/task-place.js`
 * and `resources/js/app/drawer-resize.js`, ported for `TaskPanelHost.tsx`.
 * No React import here on purpose: this is read by the host's render body
 * and by plain unit tests alike.
 *
 * ⚠️ THE SAME `localStorage` KEYS AS THE VANILLA FILES, ON PURPOSE — a
 * reader's choice has to carry between the Blade pages this product has not
 * flipped yet and the Inertia ones it has. `app.drawer.place` is
 * `task-place.js:52`'s own key; `app.drawer.split-width` is
 * `drawer-resize.js:38`'s.
 *
 * ⚠️ PER BROWSER, NOT PER ACCOUNT. Both keys are a preference about a
 * SCREEN — the same reader on a laptop and on a large monitor wants
 * different answers, and the server would only ever hold one. The vanilla
 * files carried the fuller argument in their own docblocks; round 6
 * (2026-09-18) deleted both (`task-place.js`, `drawer-resize.js`), and it
 * was never repeated here.
 *
 * ⚠️ `effectivePlace()` NEVER WRITES STORAGE, AND THAT IS THE WHOLE
 * CONTRACT. Below `WIDE_QUERY` a docked panel and a usable pane cannot both
 * fit, so a stored 'split' is DRAWN as 'side' — but the stored preference
 * itself is untouched. A laptop docked to a monitor must get its split back
 * on the way out, not a 'side' its window width chose for it while it was
 * small. Callers keep the stored value and the effective one as two
 * different things; only the second decides what is on screen.
 *
 * ⚠️ EVERY READ AND WRITE SURVIVES A THROWING `localStorage`. Private
 * windows and "block site data" settings both throw on `getItem`/`setItem`;
 * every function here treats that exactly like an absent value, not like an
 * error to propagate.
 */

export type Place = 'split' | 'side' | 'centre';

const PLACE_KEY = 'app.drawer.place';
const WIDTH_KEY = 'app.drawer.split-width';

/**
 * The narrowest window a docked panel and a usable pane both fit in.
 *
 * ⚠️ ONE NUMBER, STATED TWICE — `app-shell.css`'s own `@media (min-width:
 * 1100px)` block is the CSS side of the same line (`task-place.js:68` held
 * a third copy until round 6, 2026-09-18, deleted the file). Nothing here
 * can read that media query back; keeping this the only JS copy is what
 * keeps the two in step.
 */
export const WIDE_QUERY = '(min-width: 1100px)';

/**
 * The width at which there is no choice about where the panel goes: it is the
 * screen.
 *
 * ⚠️ ONE ANSWER ON A PHONE, BY THE USER'S OWN CALL (2026-09-09). Every
 * placement below this width draws the same full-bleed sheet —
 * `task-panel.css`'s own `@media (max-width: 640px)` already gives the box
 * `width: 100%`, and the centred one `max-height: 100%` with no radius — so
 * offering three of them was a menu whose options were indistinguishable, on
 * the screen with the least room to hold a menu. `side` is the one that is
 * also full HEIGHT (`height: 100%`), which is what "fullscreen" means here;
 * `centre` is `height: auto` and would leave a sheet floating in a phone's
 * middle.
 *
 * ⚠️ THE SAME NUMBER `task-panel.css` USES, and the same one `TaskSurface`
 * reads for `narrow`. Nothing in JS can read a media query back out of the
 * stylesheet; keeping this the only copy on this side is what keeps the two
 * in step.
 */
export const PHONE_QUERY = '(max-width: 640px)';

/** The narrowest the docked panel may be. Mirrors `drawer-resize.js:48`, deleted in round 6 (2026-09-18). */
export const MIN_WIDTH = 360;
/** The widest. Mirrors `drawer-resize.js:51`, deleted in round 6 (2026-09-18). */
export const MAX_WIDTH = 900;
/** What the pane keeps whatever the reader does. Mirrors `drawer-resize.js:59`, deleted in round 6 (2026-09-18). */
export const MIN_PANE = 320;
/** The seed, and where a double-click (or Enter on the grip) puts it back. */
export const DEFAULT_WIDTH = 480;
/** How far one arrow press moves the seam. Mirrors `drawer-resize.js:65`, deleted in round 6 (2026-09-18). */
export const WIDTH_STEP = 16;

function isPlace(value: unknown): value is Place {
  return value === 'split' || value === 'side' || value === 'centre';
}

/**
 * The reader's stored placement, or `'split'` — the commonest of the three,
 * same as `task-place.blade.php`'s own comment on why Blade seeds it — when
 * there is none, it is garbage, or storage throws.
 */
export function readStoredPlace(key = PLACE_KEY): Place {
  try {
    const stored = window.localStorage.getItem(key);

    if (isPlace(stored)) return stored;
  } catch {
    // Private browsing / blocked site data. Falls through to the default.
  }

  return 'split';
}

export function writeStoredPlace(place: Place, key = PLACE_KEY): void {
  try {
    window.localStorage.setItem(key, place);
  } catch {
    // See readStoredPlace().
  }
}

/**
 * Whether this window is wide enough to dock `split` beside the work right
 * now. `true` when `matchMedia` itself is unavailable (SSR, some test
 * runners) — the same "assume docking is possible" fallback
 * `task-place.js:91/155` takes (`wide === null || wide.matches`).
 */
export function isWideNow(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;

  return window.matchMedia(WIDE_QUERY).matches;
}

/**
 * Whether this window is a phone-width one, where the panel is the screen and
 * there is nothing to choose. `false` when `matchMedia` is unavailable — the
 * same direction the `wide` fallback above leans: assume the roomier window,
 * because a test runner or an SSR pass has no screen to be small on.
 */
export function isPhoneNow(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;

  return window.matchMedia(PHONE_QUERY).matches;
}

/**
 * What is actually DRAWN, given the stored preference, whether this window is
 * wide enough to dock it, and whether it is a phone. See this file's own top
 * docblock: never writes storage, a stored 'split' answers 'side' below
 * `WIDE`, and every stored place answers 'side' below `PHONE` — the one that
 * is full width AND full height there. Both folds are of the DRAWING only;
 * a reader who set 'centre' on a laptop still has 'centre' stored when they
 * come back to it.
 */
export function effectivePlace(stored: Place, wide: boolean, phone = false): Place {
  if (phone) return 'side';

  if (stored === 'split' && !wide) return 'side';

  return stored;
}

/** The stored split width, or `DEFAULT_WIDTH` when there is none, it is garbage, or storage throws. */
export function readStoredWidth(): number {
  try {
    const stored = window.localStorage.getItem(WIDTH_KEY);
    const width = stored === null ? NaN : parseInt(stored, 10);

    if (!Number.isNaN(width)) return width;
  } catch {
    // See readStoredPlace().
  }

  return DEFAULT_WIDTH;
}

export function writeStoredWidth(width: number): void {
  try {
    window.localStorage.setItem(WIDTH_KEY, String(width));
  } catch {
    // See readStoredPlace().
  }
}

/**
 * The widest the panel may be right now, given the room (px) it must share
 * with the pane beside it. Mirrors `drawer-resize.js:117`'s own `ceiling()`
 * — MIN wins a contradiction (a window too narrow for both floors still
 * needs a number, and it is the panel's).
 */
export function widthCeiling(room: number): number {
  return Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, room - MIN_PANE));
}

/** The same width, inside every limit that applies now. Mirrors `drawer-resize.js:134`'s own `clamp()`. */
export function clampWidth(width: number, ceiling: number): number {
  return Math.round(Math.max(MIN_WIDTH, Math.min(width, ceiling)));
}
