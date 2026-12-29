/**
 * Which of a two-panel section's strips this reader last chose — the boards
 * strip's "Recent / Pinned", the notes card's "Latest / Pinned" and the
 * assigned card's "Assigned to me / Added by me".
 *
 * `home-boards.js`'s pure half, ported (§15.2 of the props contract).
 *
 * ⚠️ ONE FILE, THREE KEYS, AND GETTING THAT WRONG SWITCHES TWO SECTIONS AT
 * ONCE. `home-boards.js:49`'s own rule: the strip's key is BARE
 * (`app.home.boards`, unchanged since that file was written, so nobody's
 * remembered choice is orphaned) and the two cards' are SUFFIXED
 * (`app.home.boards.notes`, `app.home.boards.assigned`). Share the key and
 * pressing "Pinned" on the strip switches the notes card too.
 *
 * ⚠️ A REMEMBERED PANEL MAY NO LONGER EXIST. Pins are removed from the rail
 * on another page, and this page then draws no pinned strip at all — so every
 * read is checked against the panels actually rendered and falls back to
 * `recent` rather than hiding both and leaving a heading over nothing.
 *
 * ⚠️ NOTHING IN THIS FILE IS WIRED YET, AND THAT IS REPORTED RATHER THAN
 * WORKED AROUND. Tier A holds each section's chosen tab in its own
 * `useState` — `BoardsStrip.tsx:49`, `cards/notes.tsx:61`,
 * `cards/assigned.tsx:65` — and neither `BoardsStripProps` nor
 * `HomeCardComponentProps` carries an initial tab or a change callback, so
 * the container has nothing to read the stored answer INTO and nothing to
 * hear a press FROM. Threading it needs one prop pair on each of those three
 * Tier A files, which belong to batches 8b and 8d. This module is the half
 * that is this batch's, written and tested so that wiring is three props and
 * no new logic. See this batch's report.
 */

/** `home-boards.js:33`. The strip's own key, bare — see this file's docblock. */
export const TABS_KEY = 'app.home.boards';

/** `home-boards.js:34`. */
export const TABS_FALLBACK = 'recent';

/**
 * Where one section's answer is remembered.
 *
 * @param section `''` for the boards strip, `'notes'` or `'assigned'` for the
 *        two cards — the value Blade wrote into `data-boards-filter`.
 */
export function keyFor(section: string): string {
  return section === '' ? TABS_KEY : `${TABS_KEY}.${section}`;
}

/**
 * The strip this reader last chose, as a name and nothing more.
 *
 * ⚠️ NOT TRUSTED AS AN ANSWER. Whatever comes back is compared against the
 * panels actually drawn, by `chosen()`.
 */
export function storedTab(section: string): string | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(keyFor(section));

    return typeof raw === 'string' && raw !== '' ? raw : null;
  } catch {
    // Private browsing, or the quota. The strip still works; it just opens on
    // recency, which is what it did before that file existed.
    return null;
  }
}

/** Remember which strip is open. Forgetting is the right thing to lose here. */
export function rememberTab(section: string, name: string): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.setItem(keyFor(section), name);
  } catch {
    // See storedTab().
  }
}

/**
 * Which strip a section should be showing, given what it actually holds.
 *
 * `home-boards.js:106`, unchanged — three cases: nothing stored, something
 * stored that exists, something stored that does not.
 *
 * @param want The stored answer.
 * @param available The panel names this page rendered.
 * @returns Always one of `available`, or the fallback when it is empty —
 *          never a name nothing answers to.
 */
export function chosen(want: string | null, available: readonly string[]): string {
  if (want !== null && want !== '' && available.includes(want)) {
    return want;
  }

  if (available.includes(TABS_FALLBACK)) {
    return TABS_FALLBACK;
  }

  return available[0] ?? TABS_FALLBACK;
}
