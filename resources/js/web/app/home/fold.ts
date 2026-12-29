/**
 * Which of the front page's cards this reader has shut, and which they have
 * asked to see in full.
 *
 * `home-collapse.js`'s two kinds of state, ported — and the distinction
 * between them is load-bearing (§7.4 of the props contract):
 *
 * - **`folded`** is a PREFERENCE. It lives in `localStorage` and survives a
 *   reload, because a card somebody shut on Monday is one they meant to keep
 *   shut.
 * - **`revealed`** ("show the other two") is an ACT. It lives in the
 *   container's own `useState` and survives a redraw but never a reload,
 *   because a card that stayed expanded across sessions would be a cap
 *   nobody set. Nothing about it is in this file.
 *
 * ⚠️ THE KEY IS `'app.home.folded'`, CHARACTER FOR CHARACTER —
 * `home-collapse.js:46`'s own. Every reader of this product who has ever
 * folded a card has a value under it; a rename orphans the lot on the day
 * the React page ships, silently, with every test still green.
 *
 * ⚠️ ANYTHING THAT IS NOT A PLAIN OBJECT IS DISCARDED (`:60-63`) — an array,
 * a string, `null` are somebody else's value or a half-written one, and
 * starting from scratch beats reading a card name off it.
 *
 * ⚠️ BOTH THE READ AND THE WRITE ARE IN `try/catch`, ALSO THE MODULE'S OWN
 * RULE. Safari in private browsing throws on `setItem`, and a parked value
 * some other version of this wrote throws on `JSON.parse`. Neither is worth
 * a front page.
 *
 * ⚠️ AND `read()` ANSWERS `{}` WHERE THERE IS NO `window` AT ALL. This is
 * called from a `useState` initialiser, which runs inside the SSR render in
 * Node — `TheSsrBundleNeedsNoBrowserTest` only refuses a browser call at
 * MODULE scope, so the guard that matters at runtime is this one.
 */

/** `home-collapse.js:46`. Do not change it. See this file's docblock. */
export const FOLDED_KEY = 'app.home.folded';

/**
 * The names of the cards this reader has shut.
 *
 * A card missing from the answer is OPEN — the stored object holds shut ones
 * only, which is why `remember()` deletes rather than writing `false`.
 */
export function readFolded(): Record<string, boolean> {
  if (typeof window === 'undefined') {
    return {};
  }

  try {
    const raw = window.localStorage.getItem(FOLDED_KEY);
    const parsed: unknown = raw === null || raw === '' ? null : JSON.parse(raw);

    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }

    const state: Record<string, boolean> = {};

    // ⚠️ ONLY THE TRUE ONES, so a stored `{"notes": false}` — which no version
    // of this product writes, but which a hand-edited value can be — reads as
    // the open card it says it is rather than as a shut one.
    for (const [name, shut] of Object.entries(parsed as Record<string, unknown>)) {
      if (shut === true) {
        state[name] = true;
      }
    }

    return state;
  } catch {
    return {};
  }
}

/**
 * Remember one card's answer, and hand back the state that was written.
 *
 * ⚠️ IT RETURNS THE NEW OBJECT RATHER THAN MUTATING. `home-collapse.js` read
 * `localStorage` again on every toggle because the DOM was its only other
 * account; here the container holds the state and React needs a new object to
 * re-render from, so the write and the state move together and cannot drift.
 *
 * ⚠️ AND THE STATE IS TAKEN FROM THE CALLER, NOT RE-READ. Re-reading would
 * lose a fold made in this tab since the last write if another tab had
 * written in between — which is the direction that loses the reader's own
 * most recent act, the worse of the two.
 */
export function remember(was: Record<string, boolean>, name: string, shut: boolean): Record<string, boolean> {
  const state: Record<string, boolean> = { ...was };

  if (shut) {
    state[name] = true;
  } else {
    delete state[name];
  }

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(FOLDED_KEY, JSON.stringify(state));
    } catch {
      // Private browsing, or the quota. The page still folds; it just
      // forgets, which is the right thing to lose.
    }
  }

  return state;
}
