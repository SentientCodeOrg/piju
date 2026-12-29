/**
 * One `/mine` URL for a filter/sort/group/search change — the same rule
 * `App\Services\ViewState::query()` (app/Services/ViewState.php:100,123-135)
 * builds one with, so a picker press and a Blade page load can never
 * disagree about what "the whole state" means.
 *
 * ⚠️ WHY THIS EXISTS AT ALL — dev-docs/vanilla-maps/stage6-build-plan.md §5
 * defect 1. Every control on this toolbar has to emit the WHOLE state on
 * every press (the sort links carry the filters, the filter form carries the
 * order, the search box carries both — `ViewState.php`'s own class docblock,
 * "ALL OR NOTHING, not one group at a time"), because a URL naming NONE of
 * `ViewState::PARAMS` is read as "restore what was last on screen", never as
 * "empty". Clearing the reader's only filter therefore has to say the empty
 * state OUT LOUD — `reset=1` — or the very next load quietly puts it back.
 * The defect this closes is exactly that: a bare `/mine?view=list` left in
 * place of the cleared filter re-narrowed the board from storage.
 *
 * ⚠️ `VIEW_STATE_PARAMS` IS NOT A FILTER ON THE OUTPUT — it decides the
 * `reset=1` question and nothing else. `view`/`scope` (and, on the calendar,
 * the window) ride along in `params` like any other value and land in the
 * URL when present; they are simply never counted toward "has the reader
 * said what they want", exactly as `ViewState::isExplicit()` never counts
 * them (its own docblock: "`view` … is the key, not the state"). A press
 * that clears the only filter on the list therefore still yields
 * `/mine?view=list&reset=1` — `view` survives, `reset=1` is added anyway.
 *
 * ⚠️ `MineFilterQueryNamesEveryViewStateParamTest` (tests/Tasks/) greps this
 * file's own {@link VIEW_STATE_PARAMS} and asserts it equals
 * `ViewState::PARAMS` byte for byte, so the two lists cannot go on to
 * disagree about which 17 names are "state" the way `ViewState.php`'s own
 * docblock warns a forgotten one would (silently never remembered).
 */

/** A value this module keeps; everything else is dropped, matching `ViewState::query()`'s own `array_filter()`. */
export type MineFilterQueryValue = string | number | null | undefined;

/**
 * The whole state a `/mine` link carries — the 17 `ViewState::PARAMS` names,
 * plus whatever page-level context (`view`, `scope`, the calendar's window)
 * that page's own href builder also merges in. Not every key is present on
 * every call; an absent key and one holding `null`/`undefined`/`''` are the
 * same thing here.
 */
export type MineFilterQueryParams = Record<string, MineFilterQueryValue>;

/**
 * The 20 names `ViewState::PARAMS` (app/Services/ViewState.php:74-92) owns —
 * SpaceFilters' own 18, plus `sort` and `group`. Order and spelling matter:
 * the PHP guard test reads this array's own source text.
 */
export const VIEW_STATE_PARAMS: readonly string[] = [
  'assignee',
  'creator',
  'priority',
  'kind',
  'label',
  'q',
  'done',
  'due',
  'created',
  'modified',
  'completed',
  'space',
  'workspace',
  'field',
  'fvop',
  'fv',
  'pinned',
  'held',
  'sort',
  'group',
];

/**
 * `ViewState::query()`, ported. Drops empty/non-scalar values, decides
 * `reset=1` off {@link VIEW_STATE_PARAMS} alone, and builds the query string
 * from whatever survives — `view`/`scope`/the calendar's window included.
 *
 * @param base The path, e.g. `'/mine'` — no trailing `?`.
 * @param params The whole state this link carries.
 * @returns `base` with a `?`-prefixed query string appended.
 */
export function mineFilterQuery(base: string, params: MineFilterQueryParams): string {
  const kept: Record<string, string> = {};

  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') {
      continue;
    }

    // ⚠️ SCALARS ONLY — ViewState::canonical()'s own reasoning (`:319-328`),
    // folded in here too: a stray array/object would otherwise serialise
    // into something no PHP reader of this same URL could reproduce.
    if (typeof value !== 'string' && typeof value !== 'number') {
      continue;
    }

    kept[key] = String(value);
  }

  // ViewState::isExplicit() — RESET first (not reachable here; nothing has
  // written it into `params` yet), then the 17 named params.
  const explicit = VIEW_STATE_PARAMS.some((name) => name in kept);

  if (!explicit) {
    kept.reset = '1';
  }

  const query = new URLSearchParams(kept).toString();

  return query === '' ? base : `${base}?${query}`;
}
