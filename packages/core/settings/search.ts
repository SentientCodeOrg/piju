/**
 * The settings dialog's search: what one entry of the index looks like, and
 * the all-words-anywhere matcher `settings-modal.js:438-452` used to run on
 * its own.
 *
 * ⚠️ NODE-SAFE, NO REACT — this is the whole reason it lives in `@piju/core`
 * rather than beside `SettingsRail` in `resources/js/ui/settings/`. Tier A
 * may import `@piju/core` (`TierAStaysPortableTest`'s allow-list names it),
 * and `piju-mobile` gets the identical search for free by importing this
 * file rather than re-typing the matcher a second time.
 *
 * ⚠️ EVERY ENTRY'S WORDS ARE ALREADY TRANSLATED. `label`, `hint` and `where`
 * arrive from the server as finished sentences — see
 * `dev-docs/2026-09-05-react-settings-dialog.md` §4 and the Blade original's
 * own note that "the browser cannot call `__()`" — so this file does no
 * lookup of its own and knows no locale.
 *
 * ⚠️ A `page` ENTRY CARRIES `href`, NOT `page`. `TasksSettingsIndex::entries()`
 * itself still ships a bare `page` path — the vanilla modal's
 * `settings-modal.blade.php` (deleted by the flip) used to read that
 * directly; the dialog's own index is built fresh by
 * `App\Services\SettingsDialog::props()` and names the same idea `href` —
 * a real, navigable URL, because `SettingsDialog.onOpenPage(entry.href)` is a
 * plain string handed to a Tier B `location.assign`, never a route the
 * component itself resolves.
 */

export interface SearchEntryBase {
  label: string;
  /** Already resolved to `''` server-side when the underlying setting has none — never `null`. */
  hint: string;
  /** Where the hit lives, already translated — a tab's own label, or `"Collaboration › Plan"` for a page. */
  where: string;
}

export interface TabSearchEntry extends SearchEntryBase {
  kind: 'tab';
  tab: string;
  query?: string;
  anchor?: string;
}

export interface PageSearchEntry extends SearchEntryBase {
  kind: 'page';
  href: string;
}

/** One row of the settings index, as `SettingsDialog::props()` ships it. */
export type SearchEntry = TabSearchEntry | PageSearchEntry;

/**
 * Every whitespace-split word of `term`, lower-cased, appears somewhere in
 * `label + ' ' + hint + ' ' + where`, also lower-cased.
 *
 * ⚠️ EVERY WORD, NOT THE WHOLE STRING — lifted straight from
 * `settings-modal.js:438-452`. "quiet email" finds the quiet-hours block,
 * whose hint carries both words with neither adjacent; matching the term as
 * one substring would find nothing there.
 *
 * ⚠️ A BLANK TERM MATCHES NOTHING. `''.split(/\s+/)` is `['']`, not `[]`, so
 * without the explicit `filter(Boolean)` below every entry would match an
 * empty search — the opposite of what {@link search}'s own empty-term rule
 * wants from its caller.
 */
export function matches(entry: SearchEntry, term: string): boolean {
  const words = term
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0) return false;

  const haystack = `${entry.label} ${entry.hint} ${entry.where}`.toLowerCase();

  return words.every((word) => haystack.includes(word));
}

/**
 * The first `limit` entries {@link matches} `term`, index order preserved.
 *
 * ⚠️ A BLANK OR WHITESPACE-ONLY TERM IS `[]`, NOT "everything". `SettingsRail`
 * reads `hits === null` as "not searching" and switches on an empty array
 * the moment a term exists — see its own docblock — so this function must
 * never hand back the whole index for a term of only spaces.
 */
export function search(entries: SearchEntry[], term: string, limit = 8): SearchEntry[] {
  if (term.trim() === '') return [];

  const found: SearchEntry[] = [];

  for (const entry of entries) {
    if (matches(entry, term)) {
      found.push(entry);

      if (found.length >= limit) break;
    }
  }

  return found;
}
