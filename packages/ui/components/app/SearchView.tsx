/**
 * `/search`'s whole answer, drawn — the Tier A screen five pages' own row
 * vocabulary (`TaskRow`, `NoteRow`, `LabelChip`, `DateChip`) assembles into.
 * See `<SCRATCH>/search-props-contract.md` §3.2 (the props, reproduced here
 * verbatim as the canonical TypeScript — `web/app/SearchToolbar.tsx` and
 * `web/app/SearchFilters.tsx`, 6c's files, independently reproduce the pieces
 * they draw with rather than importing them from here; see this file's own
 * note below on where those two copies disagree).
 *
 * ⚠️ THE FRAME IS THE CONTAINER'S, NOT THIS FILE'S. §4.6: "the container draws
 * `.tasks-shell.tasks-shell--page` → `.tasks-toolbar.tasks-toolbar--search` →
 * `.tasks-toolbar-break` → `.tasks-pane`, and Tier A draws inside
 * `.tasks-pane`." `SearchView` is everything that goes inside that pane: the
 * prompt, the empty state, and the results (the grouped task tables, the note
 * list, the file list). The toolbar — the field, the ✕, the three kind pills
 * and the filter panel — is `SearchToolbar.tsx`/`SearchFilters.tsx` (6c, Tier
 * B); `resources/js/web/screens/App/Search.tsx` (6d, already in the tree as
 * this batch was built) places both as siblings BEFORE this component, each
 * fed `kindPills`/`search`/`filters` directly from the container, never
 * through `SearchView`.
 *
 * ⚠️ THIS WAS THE OPEN QUESTION IN THIS BATCH'S FIRST DRAFT, AND THE ACTUAL
 * CONTAINER SETTLES IT. The contract disagrees with itself about who owns the
 * kind pills: §11's file plan glosses `SearchToolbar.tsx` as "(the field, the
 * ✕, the pills)", while §4.5's own `onVisit` docblock names "a kind pill" as
 * one of that callback's destinations and §12 puts "the 'last pill on'
 * non-link" under `SearchView.test.tsx`. This file's first draft trusted the
 * latter two and drew the pills itself; reading the ALREADY-BUILT
 * `web/screens/App/Search.tsx` and `web/app/SearchToolbar.tsx` (6c/6d, present
 * in this same checkout) showed the pills are `SearchToolbar`'s — the
 * container passes it `kindPills={state === 'prompt' ? null : kindPills}`
 * directly — and the app-bar chip join is the container's own local `Chips`
 * function, not any export of `SearchView`'s. Redrawn to match what is
 * actually wired: no pills, no chips, here. Reported as a found contradiction
 * in this batch's reply rather than left to double-draw the pill row.
 *
 * ⚠️ `SearchFilterPanel`/`SearchFilterLabels`/`SearchFilterControl`/
 * `SearchQuickChip` ARE COPIED FROM `web/app/SearchFilters.tsx` (6c), NOT
 * FROM THE CONTRACT — its own docblock records the same finding this file's
 * first draft made independently: `SearchFilterLabels` is referenced by §8.1
 * and never defined anywhere in `search-props-contract.md`. 6c reconstructed
 * it from existing `lang` keys before this file did, and the two
 * reconstructions did not match (`web/screens/App/Search.tsx`'s `Props`
 * extends this file's `SearchProps`, which is handed to `<SearchFilters
 * filters={screen.filters}>` — a real `npx tsc --noEmit` error against the
 * tree as it already stood). Matched to 6c's shape here, since that is the
 * one an actual panel renders against.
 *
 * ⚠️ `Pressable`'S `href`/`hrefAttrs` ALREADY EXIST — `packages/ui/
 * primitives.tsx` carries them in this checkout (6c's round, contract §9,
 * landed before this file was finished). `NoteRow.tsx`'s own docblock was
 * written assuming they had not; both files use them as declared.
 */

import React from 'react';
import { View } from '@piju/ui';
import { SearchPresentation, type SearchPresentationGroup } from '@piju/ui/components/app/search/SearchPresentation';
import { TaskRow, type TaskRowTask } from './TaskRow';
import { NoteRow, type ResultRow } from './NoteRow';

export type SearchKind = 'task' | 'note' | 'file';

export interface SearchChips {
  /** `__('app.search_prompt')` when no term has been typed; `null` otherwise. */
  prompt: string | null;
  /** `trans_choice('app.result_count', n)` — `null` when `'task'` is not in `kinds`. */
  task: string | null;
  /** `trans_choice('app.result_count_notes', n)` — `null` unless notes ran and (found something OR the reader narrowed on purpose). */
  note: string | null;
  /** `trans_choice('app.result_count_files', n)` — same rule as `note`. */
  file: string | null;
  /** `__('app.results_capped', ['limit' => 100])` — `null` unless one of the three caps tripped. */
  capped: string | null;
}

export interface SearchKindPill {
  kind: SearchKind;
  /**
   * The pill's word: `__('app.search_kind_tasks' | '..._notes' | '..._files')`.
   * ⚠️ NOT `app.result_kind_*`, which is the singular word a NOTE OR FILE ROW
   * wears (`ResultRow.kindLabel`).
   */
  label: string;
  on: boolean;
  /** How many this kind found on this page. `null` WHEN THE PILL IS OFF. */
  count: number | null;
  /** Where pressing it goes. `null` ON THE LAST PILL STILL ON. */
  href: string | null;
}

export interface SearchForm {
  /** `'/search'`. */
  action: string;
  /** The server's trimmed term, or `''` — never the raw query. */
  value: string;
  /** Every other filter, so typing a word does not drop them. Already flattened. */
  hidden: Array<{ name: string; value: string }>;
  /** `SpaceFilters::MAX_SEARCH` — 120. */
  maxLength: number;
  /** The ✕. `null` when nothing has been typed. */
  clearHref: string | null;
}

export interface SearchTaskGroup {
  /** Stable key: the space id as a string. */
  key: string;
  /** The board's own name. */
  name: string;
  /** `null` FOR AN ACCOUNT IN ONE WORKSPACE. */
  workspace: string | null;
  /** How many of `tasks` are in this group. */
  count: number;
  /** Ids into `tasks`, in the order they are drawn. */
  taskIds: number[];
}

export interface SearchEmpty {
  /** Already the server's chosen sentence, `:term` and all. */
  title: string;
  /** "…or search the bin". `null` WHEN `'task'` IS NOT IN `kinds`. */
  binHref: string | null;
  binLabel: string | null;
}

export interface SearchLabels {
  search: string;
  prompt: string;
  searchPlaceholder: string;
  searchClear: string;
  clear: string;
  kindsGroup: string;
  unassigned: string;
  notesHeading: string;
  filesHeading: string;
  space: string;
  rowMenu: string;
}

export interface SearchQuickChip {
  key: 'incomplete' | 'completed' | 'mine' | 'overdue' | 'due-week';
  /** A Font Awesome class, e.g. `'far fa-circle'`. */
  glyph: string;
  label: string;
  on: boolean;
  /** Already the answer — built through `SpaceFilters::toQuery()`. Never composed here. */
  href: string;
}

export interface SearchFilterOption {
  value: string;
  label: string;
  /** Flat where `null`; consecutive options sharing a `group` render inside one `<optgroup>`. */
  group: string | null;
}

export interface SearchFilterControl {
  /** The query parameter: 'assignee' | 'creator' | 'priority' | 'label' | 'due' | 'created' | 'modified' | 'completed' | 'workspace' | 'space' | 'done'. */
  name: string;
  label: string;
  /** 'done' is the only 'switch'. */
  kind: 'select' | 'switch';
  /** What the switch itself says where that differs from the caption — `done`'s "Hide completed". */
  switchLabel?: string;
  /** '' for the "any" entry on a select, 'hide' for the switch when on. */
  value: string;
  options: SearchFilterOption[];
}

/**
 * ⚠️ NOT IN THE CONTRACT — `grep -n "SearchFilterLabels"` against
 * `search-props-contract.md` finds only `SearchFilterPanel.labels`'s own use
 * site; the shape is never given. Matched here to `web/app/SearchFilters.tsx`
 * (6c)'s own reconstruction, which that file's docblock says it built from
 * existing `lang` keys, rather than to a second, differently-shaped guess —
 * `SearchProps.filters` is handed straight to `<SearchFilters>` by the
 * container, so the two must agree structurally for the tree to compile.
 */
export interface SearchFilterLabels {
  /** `app.clear_filters` = "Clear" — the ✕ beside the button AND the panel's own "Clear" link. */
  clear: string;
  /** `app.filter` — the panel's own head title. */
  title: string;
  /** `app.quick_filters` — the legend over the five quick chips. */
  quick: string;
  /** `app.add_filter` — the "+ Add filter" button's word. */
  add: string;
  /** `app.no_more_filters` — drawn in the Add-filter menu once every dimension is already on the panel. */
  empty: string;
  /** `app.remove_filter` — each drawn control's own ✕. */
  remove: string;
  /** `app.close_panel` — the ✕ that only shuts the panel (already a JS-group key). */
  closePanel: string;
}

export interface SearchFilterPanel {
  label: string;
  on: boolean;
  clearHref: string | null;
  quick: SearchQuickChip[];
  controls: SearchFilterControl[];
  offer: Array<{ name: string; label: string }>;
  apply: { action: string; hidden: Array<{ name: string; value: string }> };
  labels: SearchFilterLabels;
}

export interface SearchProps {
  /** Which body to draw. ⚠️ SERVER-DECIDED, never re-derived. */
  state: 'prompt' | 'empty' | 'results';
  chips: SearchChips;
  /** The three kind toggles, always all three, in `KINDS` order (task, note, file). */
  kindPills: SearchKindPill[];
  /** Which sections actually ran. Subset of `['task','note','file']`; never empty. */
  kinds: SearchKind[];
  search: SearchForm;
  /** Never `null`: the button is always drawn. */
  filters: SearchFilterPanel;
  /** FLAT and in the server's order, already capped at 100. ⚠️ ONE LIST, NOT TWO. */
  tasks: TaskRowTask[];
  /** The board headings, in `groupBy` order, indexing into `tasks`. `[]` when `tasks` is `[]`. */
  taskGroups: SearchTaskGroup[];
  notes: ResultRow[];
  files: ResultRow[];
  /** ⚠️ KEPT AS THREE BOOLEANS EVEN THOUGH THE READER IS TOLD ONCE. */
  truncated: { tasks: boolean; notes: boolean; files: boolean };
  /** Drawn only when `state === 'empty'`. */
  empty: SearchEmpty | null;
  labels: SearchLabels;
}

export interface SearchViewProps {
  props: SearchProps;
  icon: (glyph: string) => React.ReactNode;
  /** A task row press → the drawer. */
  onOpenTask: (task: TaskRowTask) => void;
  /**
   * ⚠️ OPTIONAL, AND NO LONGER PASSED TO A ROW. A note row and a file row are
   * real `<a href>`s, and pairing that anchor with an `onPress` to the same
   * place ran BOTH — a file downloaded twice and a ⌘-click navigated the page
   * it was leaving. See `NoteRow.tsx`'s own docblock, which carries the
   * measurement. Kept in the shape for a caller whose row is not a link.
   */
  onOpenRow?: (row: ResultRow) => void;
  /**
   * A task row's ⋯ → `openRowMenu()`, with the task's id.
   *
   * ⚠️ THE VANILLA MENU CANNOT HEAR THIS PRESS ON ITS OWN.
   * react-native-web's `PressResponder` stops every click inside a
   * `Pressable` from reaching `document`, so `web/menu/row.ts`'s delegated
   * listener never fired and NO row menu opened anywhere on this page. The
   * container calls the module's own opener instead. See `TaskRow.tsx`.
   */
  onTaskMenu: (id: number) => void;
  /** A note row's ⋯ → `openNoteMenu()`, with the note's id. Same reason. */
  onNoteMenu: (id: number) => void;
  /**
   * A React destination. ⚠️ NOT USED WITHIN THIS FILE — kept because the
   * contract's exact `SearchViewProps` shape names it (§4.5), and because the
   * container hands the SAME callback to `SearchToolbar`/`SearchFilters` for
   * the kind pills, the search submit and the panel's Apply; see this file's
   * own top docblock on why none of those are drawn here.
   */
  onVisit: (href: string) => void;
  /**
   * A Blade destination: the "search the bin" link (`/trash` is Blade).
   *
   * ⚠️ NOT USED WITHIN THIS FILE EITHER, and for `NoteRow`'s reason rather
   * than `onVisit`'s. The bin hint is a plain `<a href>` and an `onPress`
   * beside it ran a second navigation to the same place; `href` alone is also
   * exactly what Blade drew there — a full document load into `/trash`, which
   * is parity and not a regression. Kept because the contract's
   * `SearchViewProps` names it and the container still hands it over.
   */
  onLeave?: (href: string) => void;
  testID?: string;
}

type PresentedItem =
  | { kind: 'task'; task: TaskRowTask }
  | { kind: 'row'; row: ResultRow };

export function SearchView(props: SearchViewProps): React.ReactElement {
  const data = props.props;
  const { labels } = data;
  const { icon, onOpenTask, onNoteMenu, onTaskMenu } = props;

  const taskById = new Map(data.tasks.map((task) => [task.id, task]));
  const empty = data.empty;
  const binHref = empty?.binHref ?? null;
  const groups: SearchPresentationGroup<PresentedItem>[] = [
    ...data.taskGroups.map((group) => ({
      key: group.key,
      label: group.name,
      context: group.workspace,
      count: group.count,
      glyph: 'fas fa-table-columns',
      items: group.taskIds.flatMap((id): PresentedItem[] => {
        const task = taskById.get(id);
        return task === undefined ? [] : [{ kind: 'task', task }];
      }),
    })),
    ...(data.notes.length === 0 ? [] : [{
      key: 'notes',
      marginBottom: 24,
      testID: 'search-notes',
      label: labels.notesHeading,
      count: data.notes.length,
      glyph: 'fas fa-note-sticky',
      items: data.notes.map((row): PresentedItem => ({ kind: 'row', row })),
    }]),
    ...(data.files.length === 0 ? [] : [{
      key: 'files',
      marginBottom: 24,
      testID: 'search-files',
      label: labels.filesHeading,
      count: data.files.length,
      glyph: 'fas fa-paperclip',
      items: data.files.map((row): PresentedItem => ({ kind: 'row', row })),
    }]),
  ];

  return (
    <View testID={props.testID ?? 'search-surface'}>
      <SearchPresentation
        state={data.state}
        prompt={labels.prompt}
        empty={empty?.title ?? ''}
        emptyMessageTestID="search-empty-title"
        groups={groups}
        promptGlyph="fas fa-magnifying-glass"
        emptyGlyph="fas fa-circle-question"
        emptyAction={binHref === null || empty?.binLabel == null ? null : {
          label: empty.binLabel,
          glyph: 'fas fa-trash-can',
          href: binHref,
        }}
        emptyActionTestID="search-empty-bin"
        icon={icon}
        renderItem={(item) => item.kind === 'task' ? (
          <TaskRow
            key={item.task.id}
            task={item.task}
            menuLabel={labels.rowMenu}
            unassignedLabel={labels.unassigned}
            icon={icon}
            onOpen={onOpenTask}
            onRowMenu={onTaskMenu}
            testID="search-task"
          />
        ) : (
          <NoteRow
            key={item.row.id}
            row={item.row}
            // Notes only: file names are not folded by the search (D6).
            query={item.row.kind === 'note' ? data.search.value : null}
            menuLabel={labels.rowMenu}
            icon={icon}
            onRowMenu={onNoteMenu}
            testID="search-row"
          />
        )}
      />
    </View>
  );
}
