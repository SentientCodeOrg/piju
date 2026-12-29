/**
 * The shapes the quick-search overlay is drawn from — `SearchOverlay.tsx`'s
 * own vocabulary, in a file with no component in it.
 * `resources/js/ui/app/blockRepeatSpec.ts` is the precedent and its docblock
 * is the argument; this one states only where search's shapes differ.
 *
 * ⚠️ TIER A, AND THE TYPES TRAVEL THE OTHER WAY. `resources/js/web/chrome/
 * types.ts` names `SearchChromeBundle` below inside `ChromeDialogs`, and
 * `searchOverlayStore.ts` names `SearchResultRow`/`SearchFacetRow` as what
 * `/search/results` and `/search/facets` answer with. Tier B importing Tier A
 * is the allowed direction; nothing here imports anything at all.
 *
 * ⚠️ A SHAPE, NEVER A VALUE. `SpaceFilters::MAX_SEARCH` and the two routes
 * are Tier B facts that arrive on the `chrome` prop — this file says they are
 * a number and two strings and stops there, exactly as `blockRepeatSpec.ts`
 * refuses to hold `RecurrenceRule::MAX_INTERVAL` itself.
 */

/**
 * The three halves of a board this box answers with, as the server spells
 * them. Not a closed set at the wire — `SearchResultRow.kind` stays a plain
 * string, because `resources/js/web/searchModal.ts`'s own `KINDS` map fell
 * back to "task" for a kind it had never heard of and the port keeps that.
 */
export type SearchKind = 'task' | 'note' | 'file';

/** The two pills that hold one value each. */
export type SearchFacet = 'assignee' | 'space';

/**
 * What the answer list is currently showing.
 *
 * `idle` is the untyped box and a failed fetch alike — the vanilla's own
 * `hint('idle')` on both paths. `empty`, `capped` and `results` are the three
 * things a real answer can be.
 */
export type SearchAnswerState = 'idle' | 'results' | 'empty' | 'capped';

/**
 * One row of `/search/results`, as `SearchController::results()` builds it.
 *
 * ⚠️ `canEdit` AND `taskType` ARE ON A TASK AND NOWHERE ELSE — the note and
 * file arms of that `concat` write neither, which is why they are the two
 * optional members. Spelt camelCase here and mapped by the store: the wire
 * says `can_edit`/`task_type`, and a Tier A file that carried the wire's own
 * spelling would be a view holding a fact about a transport.
 *
 * ⚠️ AND THERE IS NO `due`. The endpoint used to send one and no reader ever
 * had a member to put it in; the field is gone from the endpoint as of this
 * port rather than left shipping to nobody — see `SearchController::results()`.
 */
export interface SearchResultRow {
  key?: string;
  kind: string;
  id: number;
  title: string;
  space: string;
  workspace: string | null;
  done: boolean;
  url: string;
  /** Tasks only. Presentation, never the gate — every endpoint refuses on its own. */
  canEdit?: boolean;
  /** Tasks only: a plain task, a milestone, an approval. */
  taskType?: string;
}

/**
 * One row of either picker.
 *
 * ⚠️ ONE SHAPE FOR TWO ENDPOINTS' ANSWERS, `searchModal.ts`'s own
 * `FacetRow`: `spaceFacet()` answers `{id, name, workspace}` and
 * `assignableAcross()` answers `{id, name, initials, avatar}`, so the two
 * person members are optional and are read on the person branch alone.
 */
export interface SearchFacetRow {
  id: number;
  name: string;
  workspace?: string | null;
  /** People only. */
  initials?: string;
  /** People only, and `null` for somebody who has not set one. */
  avatar?: string | null;
}

/**
 * Every word the overlay is drawn with — `App\Services\SearchChrome::labels()`,
 * key for key.
 *
 * ⚠️ TWENTY-FOUR LABELS AND NOT ONE `t()` CALL FOR ANY OF THEM. Twenty are
 * ROOT-only keys in `lang/{locale}/app.php` and `PijuT`/`t()` reaches only the
 * `js` group, so a browser lookup would render the literal key on the idle
 * hint in every locale. The three that exist in both groups take the prop
 * anyway rather than being two sources of truth for one panel, and `close`
 * comes through a third channel entirely (`lang/{locale}.json`). That class's
 * docblock is the authority.
 *
 * ⚠️ THE THREE WORDS COMPOSED AFTER AN ANSWER ARE NOT HERE — the note and
 * file badges and the row menu's own name are `t()` calls the host makes per
 * row, once `/search/results` has actually returned rows, and all three are
 * already in the `js` group in every locale. See `SearchOverlayProps
 * .resultKindLabels` and `.rowMenuLabel`.
 */
export interface SearchLabels {
  /** The field's own accessible name. */
  search: string;
  searchPlaceholder: string;
  /** The pill row's own group name. */
  searchFilters: string;
  searchKindTasks: string;
  searchKindNotes: string;
  searchKindFiles: string;
  /** Why the notes and files toggles are out while a person is picked. */
  searchKindOffPerson: string;
  /** The assignee picker's own head — the filter panel's word, never a synonym. */
  assignee: string;
  anyAssignee: string;
  searchPickMe: string;
  searchPickUnassigned: string;
  /** Shown only where the SERVER's list of colleagues was empty. */
  searchPickNoPeople: string;
  space: string;
  anySpace: string;
  searchPickNoSpaces: string;
  searchPickFilter: string;
  searchPrompt: string;
  /** Carries `:term`. */
  noResults: string;
  /** Carries `:term` too — the same empty list, with the clause saying why. */
  noResultsNarrowed: string;
  noResultsTrash: string;
  /** Carries `:limit`. */
  resultsCapped: string;
  searchAdvanced: string;
  searchAdvancedHint: string;
  /** The ✕'s accessible name. */
  close: string;
  /**
   * The palette's ten words — `@piju/core/view/palette`'s `PaletteWords`, read
   * there to name and match the rows and here for the two group heads.
   */
  paletteGoTo: string;
  paletteDo: string;
  paletteNewTask: string;
  paletteNewNote: string;
  paletteHome: string;
  paletteMine: string;
  palettePlan: string;
  paletteHeld: string;
  paletteSettings: string;
  paletteTheme: string;
}

/**
 * The two paths the overlay links out to — `App\Services\SearchChrome::urls()`.
 * Root-relative, so nothing here composes a host.
 */
export interface SearchUrls {
  /** `route('app.trash')` — where the empty state points. */
  trash: string;
  /** `route('app.search')` — the page that filters further. */
  search: string;
  /** The palette's "Go to" destinations on the web; `inertia` is `Chrome::isReact()`. */
  go: Record<'home' | 'mine' | 'plan' | 'held' | 'settings' | 'newNote', { href: string; inertia: boolean }>;
}

/**
 * The whole `chrome.dialogs.search` bundle, as `App\Services\Chrome::dialogs()`
 * nests it.
 *
 * ⚠️ THE CAP AND THE TWO PATHS RIDE BESIDE THE WORDS RATHER THAN AMONG THEM —
 * `SearchChrome`'s own split. `maxLength` is `SpaceFilters::MAX_SEARCH`, the
 * same cap the server applies to a term it is handed, so a paste the box
 * accepts is never silently truncated where the reader cannot see it happen.
 */
export interface SearchChromeBundle {
  labels: SearchLabels;
  maxLength: number;
  urls: SearchUrls;
}
