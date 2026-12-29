/**
 * `SearchOverlay` — the box itself: what it draws, from which prop, and which
 * control it hands each press back through.
 *
 * ⚠️ THE SMOKE HALF CAME FIRST. Round 4b-i landed four cases here — that the
 * box draws at all, that its sentences come from props rather than a
 * translator, and that a result row still carries the two menu modules' own
 * handles — and left the rest of the deleted driver's 57 to this batch. The
 * cases below are that suite's, re-asked of a JSX tree: the empty sentence and
 * the way out beside it (#1), the bin's href (#5), a title carrying markup
 * (#14), the badges and the workspace chip (#15, #16), a row with no id (#13),
 * the stood-down pills and their silent counts (#21, #22), the picker's fixed
 * rows, its filter, its tick and its way back (#25-#28, #32, #36, #37) and the
 * vocabulary all five pills speak (#38).
 *
 * ⚠️ THE OLD SUITE'S VOCABULARY TRICK, IN THE ONE SHAPE LEFT. `searchModal
 * .test.ts` rendered the Blade with every `{{ __('app.foo') }}` replaced by
 * `foo`, so a pill that should say "Anyone" said `any_assignee` on screen and
 * the test could name the KEY rather than an English sentence a locale is free
 * to change. There is no Blade left to render — so {@link keyLabels} hands the
 * component a `labels` prop whose every value IS its own key, which asks the
 * same question of a tree drawn entirely from props: a word on screen that is
 * not one of those keys is a word this file hardcoded.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SearchOverlay, type SearchOverlayProps } from '../../../components/app/search/SearchOverlay';
import type { SearchFacetRow, SearchLabels, SearchResultRow } from '../../../components/app/search/searchSpec';

const LABELS: SearchLabels = {
  search: 'Search',
  searchPlaceholder: 'Search tasks, notes and files…',
  searchFilters: 'Narrow the search',
  searchKindTasks: 'Tasks',
  searchKindNotes: 'Notes',
  searchKindFiles: 'Files',
  searchKindOffPerson: 'A note and a file have no assignee',
  assignee: 'Assignee',
  anyAssignee: 'Anyone',
  searchPickMe: 'Me',
  searchPickUnassigned: 'Nobody',
  searchPickNoPeople: 'No colleagues to choose from.',
  space: 'Space',
  anySpace: 'Any space',
  searchPickNoSpaces: 'No spaces to choose from.',
  searchPickFilter: 'Type to narrow this list…',
  searchPrompt: 'Type something to search.',
  noResults: 'Nothing matches “:term”.',
  noResultsNarrowed: 'Nothing matches “:term” with these filters.',
  noResultsTrash: 'It may have been deleted — look in the bin',
  resultsCapped: 'showing the first :limit',
  searchAdvanced: 'Advanced search',
  searchAdvancedHint: 'Filter by space, assignee and more',
  close: 'Close',
  paletteGoTo: 'Go to',
  paletteDo: 'Do',
  paletteNewTask: 'New task',
  paletteNewNote: 'New note',
  paletteHome: 'Home',
  paletteMine: 'My tasks',
  palettePlan: 'Plan',
  paletteHeld: 'Snoozed & someday',
  paletteSettings: 'Settings',
  paletteTheme: 'Switch theme',
};

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

/**
 * The same twenty-four names, each carrying its own lang key as its word —
 * see this file's own docblock. What reaches the screen is then readable as
 * "which prop drew this", and an English sentence that appears without being
 * handed in stands out as itself.
 */
function keyLabels(): SearchLabels {
  return {
    search: 'search',
    searchPlaceholder: 'search_placeholder',
    searchFilters: 'search_filters',
    searchKindTasks: 'search_kind_tasks',
    searchKindNotes: 'search_kind_notes',
    searchKindFiles: 'search_kind_files',
    searchKindOffPerson: 'search_kind_off_person',
    assignee: 'assignee',
    anyAssignee: 'any_assignee',
    searchPickMe: 'search_pick_me',
    searchPickUnassigned: 'search_pick_unassigned',
    searchPickNoPeople: 'search_pick_no_people',
    space: 'space',
    anySpace: 'any_space',
    searchPickNoSpaces: 'search_pick_no_spaces',
    searchPickFilter: 'search_pick_filter',
    searchPrompt: 'search_prompt',
    noResults: 'no_results',
    noResultsNarrowed: 'no_results_narrowed',
    noResultsTrash: 'no_results_trash',
    resultsCapped: 'results_capped',
    searchAdvanced: 'search_advanced',
    searchAdvancedHint: 'search_advanced_hint',
    close: 'close',
    paletteGoTo: 'palette_go_to',
    paletteDo: 'palette_do',
    paletteNewTask: 'palette_new_task',
    paletteNewNote: 'palette_new_note',
    paletteHome: 'palette_home',
    paletteMine: 'palette_mine',
    palettePlan: 'palette_plan',
    paletteHeld: 'palette_held',
    paletteSettings: 'palette_settings',
    paletteTheme: 'palette_theme',
  };
}

function task(overrides: Partial<SearchResultRow> = {}): SearchResultRow {
  return {
    kind: 'task',
    id: 7,
    title: 'Draft the launch brief',
    space: 'Marketing site',
    workspace: null,
    done: false,
    url: '/items/7/open',
    canEdit: true,
    taskType: 'task',
    ...overrides,
  };
}

/** A note as `SearchController::results()` builds one — no `canEdit`, no `taskType`. */
function note(overrides: Partial<SearchResultRow> = {}): SearchResultRow {
  return {
    kind: 'note',
    id: 9,
    title: 'Venue notes',
    space: 'Marketing site',
    workspace: null,
    done: false,
    url: '/notes/9/open',
    ...overrides,
  };
}

function file(overrides: Partial<SearchResultRow> = {}): SearchResultRow {
  return {
    kind: 'file',
    id: 4,
    title: 'receipt.pdf',
    space: 'Marketing site',
    workspace: null,
    done: false,
    url: '/attachments/4',
    ...overrides,
  };
}

function person(overrides: Partial<SearchFacetRow> = {}): SearchFacetRow {
  return { id: 5, name: 'Ada Lovelace', initials: 'AL', avatar: null, ...overrides };
}

/**
 * Every prop the box needs, with the one under test replaced — kept separate
 * from {@link draw} so a test that re-renders (an uncontrolled field's own
 * remount, a filter narrowing) can build the second set from the same base.
 */
function drawProps(overrides: Partial<SearchOverlayProps> = {}): SearchOverlayProps {
  return {
    labels: LABELS,
    maxLength: 120,
    term: '',
    answeredTerm: '',
    kinds: ['task', 'note', 'file'],
    assignee: null,
    space: null,
    people: [],
    spaces: [],
    picking: null,
    pickTerm: '',
    state: 'idle',
    results: [],
    counts: null,
    limit: null,
    advancedHref: '/search?q=',
    binHref: '/trash?q=',
    resultKindLabels: { note: 'Note', file: 'File' },
    rowMenuLabels: { task: 'More', note: 'More' },
    icon,
    onTermChange: vi.fn(),
    onSubmit: vi.fn(),
    onToggleKind: vi.fn(),
    onPickerToggle: vi.fn(),
    onPickerClose: vi.fn(),
    onPickTermChange: vi.fn(),
    onPick: vi.fn(),
    onClose: vi.fn(),
    onRowMenu: vi.fn(),
    testID: 'piju-search',
    ...overrides,
  };
}

function draw(overrides: Partial<SearchOverlayProps> = {}) {
  return render(<SearchOverlay {...drawProps(overrides)} />);
}

describe('SearchOverlay', () => {
  it('opens on the prompt, the five pills and the way out', () => {
    draw();

    expect(screen.getByTestId('piju-search-hint-idle').textContent).toContain(LABELS.searchPrompt);
    expect(screen.getByTestId('piju-search-kind-task')).toBeTruthy();
    expect(screen.getByTestId('piju-search-kind-note')).toBeTruthy();
    expect(screen.getByTestId('piju-search-kind-file')).toBeTruthy();
    expect(screen.getByTestId('piju-search-facet-assignee').textContent).toContain(LABELS.anyAssignee);
    expect(screen.getByTestId('piju-search-facet-space').textContent).toContain(LABELS.anySpace);
    expect(screen.getByTestId('piju-search-advanced').textContent).toContain(LABELS.searchAdvanced);
  });

  /**
   * S1. Same href/onPress split as a result row, for the footer link to the
   * advanced-search page a host with no server routes has none of.
   */
  it('links to advancedHref by default, and presses onAdvanced instead when given', () => {
    const { container } = draw();
    expect(container.querySelector('a[href="/search?q="]')).not.toBeNull();

    const onAdvanced = vi.fn();
    const { container: hosted } = draw({ onAdvanced });

    expect(hosted.querySelector('a[href="/search?q="]')).toBeNull();

    fireEvent.click(screen.getAllByTestId('piju-search-advanced')[1] as HTMLElement);
    expect(onAdvanced).toHaveBeenCalledTimes(1);
  });

  it('draws a task row as a menu target, with no kind badge', () => {
    const { container } = draw({ state: 'results', results: [task()] });

    const row = container.querySelector('[data-task-row][data-task-id="7"]');

    expect(row).not.toBeNull();
    expect(row?.getAttribute('data-menu-offers')).toBe('');
    expect(row?.getAttribute('data-can-edit')).toBe('1');
    expect(container.querySelector('[data-row-menu][data-row-menu-for="7"]')).not.toBeNull();
    expect(screen.queryByTestId('piju-search-row-7-kind')).toBeNull();
  });

  it('draws a note row for the note menu, and a file as a plain download', () => {
    const { container } = draw({
      state: 'results',
      results: [
        task({ kind: 'note', id: 9, url: '/notes/9/open' }),
        task({ kind: 'file', id: 4, url: '/attachments/4' }),
      ],
    });

    const note = container.querySelector('[data-note-row="9"]');

    expect(note?.getAttribute('data-note-offers')).toBe('pin postit');
    expect(note?.getAttribute('data-note-open')).toBe('/notes/9/open');
    expect(container.querySelector('[data-note-menu-open]')).not.toBeNull();
    expect(screen.getByTestId('piju-search-row-9-kind').textContent).toBe('Note');

    // A file is fetched, never navigated to — without `download` the browser
    // may render a PDF in place of the board the reader was looking at.
    const file = container.querySelector('a[href="/attachments/4"]');

    expect(file?.hasAttribute('download')).toBe(true);
    expect(container.querySelector('[data-task-id="4"]')).toBeNull();
  });

  it('says nothing matched the term, and offers the bin', () => {
    draw({ state: 'empty', term: 'zzzz', answeredTerm: 'zzzz' });

    expect(screen.getByTestId('piju-search-hint-said').textContent).toBe('Nothing matches “zzzz”.');
    expect(screen.getByTestId('piju-search-bin')).toBeTruthy();
  });

  /**
   * ⚠️ WHOSE FAULT THE EMPTY LIST IS. "Nothing matches a" over a box narrowed
   * to notes and files is a claim about the TERM that may be flatly untrue —
   * and the bin goes with it, because the bin holds deleted TASKS and nothing
   * else, so under a notes-or-files search it answers a question the reader
   * did not ask.
   */
  it('says so when a pill is what emptied the list, and withdraws the bin', () => {
    draw({ state: 'empty', term: 'zzzz', answeredTerm: 'zzzz', kinds: ['note', 'file'] });

    expect(screen.getByTestId('piju-search-hint-said').textContent).toBe(
      'Nothing matches “zzzz” with these filters.'
    );
    expect(screen.queryByTestId('piju-search-bin')).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// The empty hint, and the way out beside it.
// ─────────────────────────────────────────────────────────────────────────

describe('the empty hint', () => {
  /**
   * #1. The vanilla wrote its sentence with `hints[state].textContent = text`,
   * which deletes every child of that `<p>` — and the empty hint is the one
   * carrying anything besides a sentence: a link to the bin, drawn because a
   * task that is on no board is either gone for good or in there. The bug that
   * causes is invisible in every state except the one it happens in, because
   * the link is only ever shown the first time somebody finds nothing.
   *
   * ⚠️ AND THE ORDER IS PART OF IT: the sentence, then the offer. A link above
   * the "nothing matches" line is an answer before the question.
   */
  it('writes its sentence into its own box, and the way out survives beside it', () => {
    draw({ state: 'empty', term: 'zzzz', answeredTerm: 'zzzz' });

    const hint = screen.getByTestId('piju-search-hint-empty');
    const said = screen.getByTestId('piju-search-hint-said');
    const bin = screen.getByTestId('piju-search-bin');

    expect(hint.contains(said)).toBe(true);
    expect(hint.contains(bin)).toBe(true);
    // The sentence is the sentence, and the offer is not part of it.
    expect(said.textContent).toBe('Nothing matches “zzzz”.');
    expect(said.contains(bin)).toBe(false);
    expect(bin.textContent).toContain(LABELS.noResultsTrash);
    expect(said.compareDocumentPosition(bin) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  /**
   * #5's own half of the question. The term's trip to the bin is composed by
   * the host (`/trash?q=…`, encoded there — see `SearchOverlayHost.test.tsx`);
   * what this file owns is that the link carries the prop UNTOUCHED, rather
   * than re-deriving a path from the term it can see.
   */
  it('gives the bin link exactly the href it was handed', () => {
    draw({
      state: 'empty',
      term: 'tea & biscuits',
      answeredTerm: 'tea & biscuits',
      binHref: '/trash?q=tea%20%26%20biscuits',
    });

    expect(screen.getByTestId('piju-search-bin').getAttribute('href')).toBe(
      '/trash?q=tea%20%26%20biscuits'
    );
  });

  /**
   * S1. `binHref: null` hides the bin outright — the desktop has no `/trash`
   * page for it to lead to, unlike the pill-narrowed case above (which still
   * has a bin, just nothing this search asked it about).
   */
  it('hides the bin altogether when binHref is null, even with tasks in the kinds', () => {
    draw({ state: 'empty', term: 'zzzz', answeredTerm: 'zzzz', binHref: null });

    expect(screen.queryByTestId('piju-search-bin')).toBeNull();
  });

  /**
   * ⚠️ THE SENTENCE IS ABOUT THE TERM THE ANSWER IS ABOUT, NOT THE ONE IN THE
   * FIELD. Drawn from `term`, "Nothing matches “zzz”." would rewrite itself to
   * "…“zzzq”." the instant a fourth letter was typed, a quarter of a second
   * before anything had asked the server about it.
   */
  it('names the answered term, not whatever is in the field now', () => {
    draw({ state: 'empty', term: 'zzzq', answeredTerm: 'zzz' });

    expect(screen.getByTestId('piju-search-hint-said').textContent).toBe('Nothing matches “zzz”.');
  });

  /** #4's carrying half: the capped sentence gets the real cap put into it. */
  it('fills the capped sentence with the limit the answer reported', () => {
    draw({ state: 'capped', results: [task()], limit: 100 });

    expect(screen.getByTestId('piju-search-hint-capped').textContent).toBe('showing the first 100');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// A result row.
// ─────────────────────────────────────────────────────────────────────────

describe('a result row', () => {
  /**
   * #14, the XSS guard. A title is the reader's own words coming back out of a
   * database, and `innerHTML` on one is the whole of how a task called
   * `<img src=x onerror=…>` becomes a script running in somebody else's
   * session. JSX writes text; this is the assertion that says so out loud.
   */
  it('draws a title carrying markup as text, never as nodes', () => {
    const title = '<img src=x onerror="alert(1)"> & <b>bold</b>';
    const { container } = draw({ state: 'results', results: [task({ title })] });

    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
    expect(screen.getByText(title)).toBeTruthy();
  });

  /**
   * #15. Only the two kinds that are NOT tasks carry a badge — a search box in
   * a task manager answers with tasks unless it says otherwise, and a chip on
   * every row would be a column of the word "Task".
   *
   * ⚠️ AND THE WORKSPACE IS NAMED WHERE THERE IS ONE. This list spans every
   * workspace the reader belongs to, so "Marketing" on a row names one of
   * several boards and the row is a guess without it; the server sends `null`
   * for a reader who is in one.
   */
  it('badges only a note and a file, and names the workspace where the server sent one', () => {
    draw({
      state: 'results',
      results: [
        task({ id: 7, workspace: 'Acme' }),
        note({ id: 9, workspace: null }),
        file({ id: 4, workspace: 'Globex' }),
      ],
    });

    expect(screen.queryByTestId('piju-search-row-7-kind')).toBeNull();
    expect(screen.getByTestId('piju-search-row-9-kind').textContent).toBe('Note');
    expect(screen.getByTestId('piju-search-row-4-kind').textContent).toBe('File');

    expect(screen.getByTestId('piju-search-row-7').textContent).toContain('Acme');
    expect(screen.getByTestId('piju-search-row-4').textContent).toContain('Globex');
    // The row with no workspace names its board and stops there.
    expect(screen.getByTestId('piju-search-row-9').textContent).toContain('Marketing site');
    expect(screen.getByTestId('piju-search-row-9').textContent).not.toContain('Acme');
  });

  /**
   * #16. A fourth kind the server learns to answer with must still be a
   * working, linked row rather than a hole — `searchModal.ts`'s own
   * `KINDS[result.kind] ? result.kind : 'task'`, which is also why it carries
   * no badge: there is no word for it yet.
   */
  it('draws a kind it has never heard of as a task, linked and unbadged', () => {
    const { container } = draw({
      state: 'results',
      results: [{ ...task(), kind: 'bookmark', id: 11, url: '/bookmarks/11' }],
    });

    expect(container.querySelector('a[href="/bookmarks/11"]')).not.toBeNull();
    expect(screen.queryByTestId('piju-search-row-11-kind')).toBeNull();
    // Drawn as a task: the task menu's own handles, not the note's.
    expect(container.querySelector('[data-task-row][data-task-id="11"]')).not.toBeNull();
    expect(container.querySelector('[data-note-row]')).toBeNull();
    // ⚠️ AND IT IS ACTIONABLE, which is what the fallback actually buys: a
    // kind drawn as itself would get no menu at all, because only a task and
    // a note have one.
    expect(container.querySelector('[data-row-menu][data-row-menu-for="11"]')).not.toBeNull();
  });

  /**
   * #13. It should not happen — the endpoint sends an id for every row — and a
   * ⋯ that opens an empty panel is the shape of it going wrong quietly.
   */
  it('offers no menu for a row the server sent without an id', () => {
    const { container } = draw({ state: 'results', results: [task({ id: 0 })] });

    expect(container.querySelector('[data-row-menu]')).toBeNull();
    // The row itself is still drawn and still opens what it found.
    expect(container.querySelector('a[href="/items/7/open"]')).not.toBeNull();
  });

  /**
   * ⚠️ AND "NO MENU" MEANS THE IDENTITY TOO, NOT JUST THE BUTTON — which is
   * what the ⋯ being absent was quietly failing to say. `data-task-row` +
   * `data-task-id` IS `web/menu/row.ts`'s `MENU_TARGETS` opt-in, and that
   * file answers a RIGHT-CLICK and a long press off it with no button
   * involved at all — so a row stamped with the pair was a menu target for
   * task "0", a panel of acts pointed at nothing. `searchModal.ts`'s `arm()`
   * returned before writing ANYTHING in this case ("a row with no id is
   * nothing the menu could act on"), and `data-menu-through` went with it:
   * that attribute is a link saying "I go where this menu goes", which is
   * meaningless on a row no menu can resolve.
   */
  it('and stamps no menu identity on it either, which is what a right-click resolves', () => {
    const { container } = draw({ state: 'results', results: [task({ id: 0 })] });

    expect(container.querySelector('[data-task-row]')).toBeNull();
    expect(container.querySelector('[data-task-id]')).toBeNull();
    expect(container.querySelector('[data-menu-offers]')).toBeNull();
    expect(container.querySelector('[data-menu-through]')).toBeNull();
  });

  it('nor on a note the server sent without an id', () => {
    const { container } = draw({ state: 'results', results: [note({ id: 0 })] });

    expect(container.querySelector('[data-note-row]')).toBeNull();
    expect(container.querySelector('[data-note-offers]')).toBeNull();
    expect(container.querySelector('[data-note-menu-open]')).toBeNull();
  });

  /**
   * ⚠️ AND THE SAME ON A PAGE CARRYING NEITHER MENU MODULE, which is the
   * other half of what `arm()`'s early return already refused: it asked
   * `window.TasksMenu` in the same `if` as the id. This box opens over
   * screens that load neither module, and a handle nothing can resolve is a
   * right-click that silently does nothing.
   */
  it('stamps no identity at all where no row menu is on the document', () => {
    const { container } = draw({ state: 'results', results: [task()], rowMenuLabels: {} });

    expect(container.querySelector('[data-task-row]')).toBeNull();
    expect(container.querySelector('[data-menu-through]')).toBeNull();
    // The row is still a link to the task it found, which is the whole row.
    expect(container.querySelector('a[href="/items/7/open"]')).not.toBeNull();
  });

  /** And a row that DOES get a menu carries the pair and the opt-out together. */
  it('stamps the identity and the right-click opt-out together on a row that has a menu', () => {
    const { container } = draw({ state: 'results', results: [task()] });

    expect(container.querySelector('[data-task-row][data-task-id="7"]')).not.toBeNull();
    expect(container.querySelector('[data-menu-through]')).not.toBeNull();
  });

  /**
   * ⚠️ AND A FILE NEVER GETS ONE WHATEVER IT IS HANDED. A file is bytes: it is
   * not completed, duplicated or converted, and it has no note menu either —
   * so the label map is given a `file` entry here deliberately, to leave the
   * KIND as the only thing refusing it.
   */
  it('offers no menu on a file, even handed a label for one', () => {
    const { container } = draw({
      state: 'results',
      results: [file()],
      rowMenuLabels: { task: 'More', note: 'More', file: 'More' },
    });

    expect(container.querySelector('[data-row-menu]')).toBeNull();
    expect(container.querySelector('[data-note-menu-open]')).toBeNull();
    // Nor any of the handles the two menu modules resolve a row by.
    expect(container.querySelector('[data-task-row]')).toBeNull();
    expect(container.querySelector('[data-note-row]')).toBeNull();
  });

  /**
   * #10's carrying half. The span-inside-an-anchor workaround retires with the
   * hand-built DOM, but the control it existed for does not: the ⋯ is the one
   * way into a row's menu from here, so it stays a properly-labelled,
   * keyboard-reachable control announcing that it opens something.
   */
  it('labels the ⋯ with the menu’s own word, and leaves it on the tab order', () => {
    draw({ state: 'results', results: [note({ id: 9 })], rowMenuLabels: { task: 'More', note: 'Actions' } });

    const dots = screen.getByTestId('piju-search-row-9-menu');

    expect(dots.getAttribute('aria-label')).toBe('Actions');
    expect(dots.getAttribute('title')).toBe('Actions');
    expect(dots.getAttribute('aria-haspopup')).toBe('true');
    expect(dots.getAttribute('role')).toBe('button');
    expect(dots.getAttribute('tabindex')).toBe('0');
  });

  /** The ⋯ hands the row back whole, which is what the host resolves the menu from. */
  it('hands the row itself back when its ⋯ is pressed', () => {
    const onRowMenu = vi.fn();
    const row = task({ id: 7 });

    draw({ state: 'results', results: [row], onRowMenu });
    fireEvent.click(screen.getByTestId('piju-search-row-7-menu'));

    expect(onRowMenu).toHaveBeenCalledTimes(1);
    expect(onRowMenu).toHaveBeenCalledWith(row);
  });

  /**
   * S1. A host with no server routes (the desktop) has no `row.url` to send a
   * reader to — `onOpenRow`, given, replaces the href outright rather than
   * riding beside it, matching `BoardsStrip`'s `onOpenBoard`/`href` split.
   */
  it('draws no href when onOpenRow is given, and hands the row back on press', () => {
    const onOpenRow = vi.fn();
    const row = task({ id: 7 });
    const { container } = draw({ state: 'results', results: [row], onOpenRow });

    expect(container.querySelector('a[href="/items/7/open"]')).toBeNull();

    // Click the title text: it bubbles up to the row's own Pressable, which
    // is what carries onPress — there is no href left to click a bare anchor.
    fireEvent.click(screen.getByText(row.title));

    expect(onOpenRow).toHaveBeenCalledTimes(1);
    expect(onOpenRow).toHaveBeenCalledWith(row);
  });

  /** And unchanged when it is absent, which is every web render today. */
  it('keeps the href when onOpenRow is absent', () => {
    const { container } = draw({ state: 'results', results: [task({ id: 7 })] });

    expect(container.querySelector('a[href="/items/7/open"]')).not.toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// The pill row.
// ─────────────────────────────────────────────────────────────────────────

describe('the kind pills', () => {
  const pill = (kind: string): HTMLElement => screen.getByTestId(`piju-search-kind-${kind}`);

  /**
   * #21, the drawn half. The rule lives in the store — a note has no assignee
   * and a file has no assignee, so the server answers a person-narrowed search
   * with tasks alone — and what this file owns is saying so on screen: DIMMED,
   * NOT HIDDEN, because a control that vanishes when a person is picked is a
   * control the reader cannot learn, and carrying the `title` that explains it
   * rather than leaving somebody pressing a dead pill.
   *
   * ⚠️ `aria-pressed` FOLLOWS THE KIND BEING ON, NOT THE PILL BEING PRESSABLE:
   * what a screen reader is being told is whether the toggle is held down,
   * which is still true of a control that cannot be pressed just now.
   */
  it('stands the note and file pills down for a person, with the reason on each', () => {
    draw({ assignee: 'me', kinds: ['task', 'note'] });

    expect(pill('note').hasAttribute('disabled')).toBe(true);
    expect(pill('file').hasAttribute('disabled')).toBe(true);
    expect(pill('task').hasAttribute('disabled')).toBe(false);

    expect(pill('note').getAttribute('title')).toBe(LABELS.searchKindOffPerson);
    expect(pill('file').getAttribute('title')).toBe(LABELS.searchKindOffPerson);
    expect(pill('task').hasAttribute('title')).toBe(false);

    // Held down is still held down — and the one the reader had switched off
    // is still switched off, not quietly turned back on.
    expect(pill('note').getAttribute('aria-pressed')).toBe('true');
    expect(pill('file').getAttribute('aria-pressed')).toBe('false');
  });

  it('leaves all three pressable while nobody is picked', () => {
    draw({ assignee: null });

    expect(pill('note').hasAttribute('disabled')).toBe(false);
    expect(pill('file').hasAttribute('disabled')).toBe(false);
    expect(pill('note').hasAttribute('title')).toBe(false);
  });

  /**
   * #22. A pill whose query never ran states NOTHING, and there are two ways
   * for that to be true: the reader turned it off, or a person filter stood it
   * down. Either way its "0" is not a result — it is the absence of a question
   * — and beside a control that is visibly not holding, it reads as "no notes
   * match".
   */
  it('shows a count on a pill that ran, and none on one the reader switched off', () => {
    draw({ kinds: ['task', 'note'], counts: { task: 3, note: 2, file: 9 } });

    expect(screen.getByTestId('piju-search-count-task').textContent).toBe('3');
    expect(screen.getByTestId('piju-search-count-note').textContent).toBe('2');
    expect(screen.queryByTestId('piju-search-count-file')).toBeNull();
  });

  /** ⚠️ AND A PILL STOOD DOWN BY A PERSON IS A DIFFERENT STATE FROM AN OFF ONE. */
  it('shows no count on a pill a person stood down, though the kind is still on', () => {
    draw({ assignee: 'me', kinds: ['task', 'note', 'file'], counts: { task: 3, note: 2, file: 9 } });

    expect(screen.getByTestId('piju-search-count-task').textContent).toBe('3');
    expect(screen.queryByTestId('piju-search-count-note')).toBeNull();
    expect(screen.queryByTestId('piju-search-count-file')).toBeNull();
    // The kind IS still on, which is the whole of why this is not the case above.
    expect(pill('note').getAttribute('aria-pressed')).toBe('true');
  });

  it('shows no counts at all before an answer has carried any', () => {
    draw({ counts: null });

    expect(screen.queryByTestId('piju-search-count-task')).toBeNull();
  });

  it('hands a press back as the kind that was pressed', () => {
    const onToggleKind = vi.fn();

    draw({ onToggleKind });
    fireEvent.click(pill('note'));

    expect(onToggleKind).toHaveBeenCalledWith('note');
  });
});

describe('the pick pills', () => {
  /**
   * #25, the drawn half. `me` resolves against whoever opened the box, so a
   * link carrying it shows the READER's work rather than the sender's, and
   * `none` is the work nobody has picked up. Neither is in the list the server
   * sent, and both are what somebody comes here for — so the pill has to have
   * a word for each.
   */
  it('names Me and Nobody on the pill, neither of which is a person', () => {
    draw({ assignee: 'me' });
    expect(screen.getByTestId('piju-search-facet-assignee-name').textContent).toBe(LABELS.searchPickMe);

    draw({ assignee: 'none' });
    expect(screen.getAllByTestId('piju-search-facet-assignee-name')[1]?.textContent).toBe(
      LABELS.searchPickUnassigned
    );
  });

  /**
   * #26. The pill is the whole of what a narrowed search shows about its own
   * narrowing, and "Marketing" on it is ambiguous for exactly the reader the
   * workspace was added for.
   */
  it('names the workspace beside a chosen board', () => {
    draw({ space: '13', spaces: [{ id: 13, name: 'Marketing', workspace: 'Acme' }] });

    expect(screen.getByTestId('piju-search-facet-space-name').textContent).toBe('Marketing · Acme');
  });

  it('names a board with no workspace by itself', () => {
    draw({ space: '13', spaces: [{ id: 13, name: 'Marketing', workspace: null }] });

    expect(screen.getByTestId('piju-search-facet-space-name').textContent).toBe('Marketing');
  });

  /**
   * ⚠️ AND IT FALLS BACK TO THE VALUE ITSELF. The facets are fetched lazily,
   * so a pill holding an id read back before the list arrived must not say
   * "undefined".
   */
  it('says the id itself while the list it would name has not arrived', () => {
    draw({ space: '13', spaces: [] });

    expect(screen.getByTestId('piju-search-facet-space-name').textContent).toBe('13');
  });

  it('announces which picker is open, and only that one', () => {
    draw({ picking: 'space' });

    expect(screen.getByTestId('piju-search-facet-space').getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('piju-search-facet-assignee').getAttribute('aria-expanded')).toBe('false');
  });

  it('hands a press back as the facet that was pressed', () => {
    const onPickerToggle = vi.fn();

    draw({ onPickerToggle });
    fireEvent.click(screen.getByTestId('piju-search-facet-space'));

    expect(onPickerToggle).toHaveBeenCalledWith('space');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// The pickers.
// ─────────────────────────────────────────────────────────────────────────

/** The rows of the open picker, in the order they are drawn. */
function pickRows(): HTMLElement[] {
  return within(screen.getByTestId('piju-search-pick-list')).getAllByRole('button');
}

function pickWords(): string[] {
  return pickRows().map((row) => row.textContent ?? '');
}

describe('the picker', () => {
  /**
   * #37. `.tasks-search-dialog` is `overflow: hidden` for its rounded corners,
   * so a drop hung off the pill row is clipped by the dialog on any board with
   * more than a handful of people — and at 360px it would be wider than the
   * modal it is in. The React reason is a third: every react-native-web `View`
   * is its own stacking context at `z-index: 0`, so the body would paint over
   * a popover the pill row raised however high it asked to be.
   */
  it('takes the scrolling body over in flow, rather than dropping out of the dialog', () => {
    draw({ picking: 'assignee', state: 'results', results: [task()] });

    const body = screen.getByTestId('piju-search-body');
    const picker = screen.getByTestId('piju-search-picker');

    expect(body.contains(picker)).toBe(true);
    expect(getComputedStyle(picker).position).not.toBe('absolute');
    expect(getComputedStyle(picker).position).not.toBe('fixed');
    // One box for the answer, so the picker has one thing to hide.
    expect(screen.queryByTestId('piju-search-results')).toBeNull();
    expect(screen.queryByTestId('piju-search-hint-idle')).toBeNull();
  });

  /** And the answer comes back when it closes. */
  it('gives the body back to the answer when nothing is being picked', () => {
    draw({ picking: null, state: 'results', results: [task()] });

    expect(screen.queryByTestId('piju-search-picker')).toBeNull();
    expect(screen.getByTestId('piju-search-results')).toBeTruthy();
  });

  /**
   * #25's other half: the two fixed rows are ALWAYS offered, whatever the
   * server sent, because neither of them is a person.
   */
  it('always offers Anyone, Me and Nobody, even with no colleagues at all', () => {
    draw({ picking: 'assignee', people: [], labels: keyLabels() });

    expect(pickWords()).toEqual(['any_assignee', 'search_pick_me', 'search_pick_unassigned']);
  });

  it('offers only the Any row on the space picker, which has no fixed values', () => {
    draw({ picking: 'space', spaces: [], labels: keyLabels() });

    expect(pickWords()).toEqual(['any_space']);
  });

  /**
   * #27. Three boards called "My tasks" cannot be narrowed by typing their
   * name, and the thing the reader knows about the one they want is which
   * workspace it is in — so that is what the field has to accept.
   *
   * ⚠️ AND THE "ANY" ROW IS NEVER FILTERED OUT: it is the way back to an
   * unnarrowed search, and a reader who typed three letters matching nobody
   * would otherwise be left in a picker with no way out but Escape.
   */
  it('matches a board’s workspace as well as its name, and never filters the Any row out', () => {
    const spaces = [
      { id: 1, name: 'My tasks', workspace: 'Acme' },
      { id: 2, name: 'My tasks', workspace: 'Globex' },
    ];

    const { rerender } = draw({ picking: 'space', spaces, pickTerm: 'globex', labels: keyLabels() });

    expect(pickWords()).toEqual(['any_space', 'My tasksGlobex']);

    // Three letters matching nobody still leave the way out.
    rerender(
      <SearchOverlay
        {...({
          ...drawProps(),
          picking: 'space',
          spaces,
          pickTerm: 'zzz',
          labels: keyLabels(),
        } as SearchOverlayProps)}
      />
    );

    expect(pickWords()).toEqual(['any_space']);
  });

  it('matches a person’s name, and leaves the two fixed rows to match on their own words', () => {
    draw({
      picking: 'assignee',
      people: [person({ id: 5, name: 'Ada Lovelace' }), person({ id: 6, name: 'Grace Hopper', initials: 'GH' })],
      pickTerm: 'grace',
      labels: keyLabels(),
    });

    // ⚠️ 'GH' IS THE PERSON'S OWN DISC, drawn from the shared `Avatar` — the
    // old suite read the same doubled string ('AAda') off its own rows.
    expect(pickWords()).toEqual(['any_assignee', 'GHGrace Hopper']);
  });

  /**
   * #28. The assignee picker always draws Anyone, Me and Nobody, so the
   * sentence has to be about COLLEAGUES — "nobody to choose from" over three
   * rows a reader can press said the opposite of what it meant. A list emptied
   * by the reader's own typing explains itself.
   */
  it('shows the barren note for a server that had nothing, and not for a filter that matched nothing', () => {
    draw({ picking: 'assignee', people: [], labels: keyLabels() });

    expect(screen.getByTestId('piju-search-pick-empty').textContent).toBe('search_pick_no_people');
    // And the rows a reader can still press are drawn with it.
    expect(pickRows()).toHaveLength(3);

    draw({ picking: 'assignee', people: [person()], pickTerm: 'zzz', labels: keyLabels() });

    expect(screen.queryAllByTestId('piju-search-pick-empty')).toHaveLength(1);
  });

  it('shows the spaces’ own barren note, not the people’s', () => {
    draw({ picking: 'space', spaces: [], labels: keyLabels() });

    expect(screen.getByTestId('piju-search-pick-empty').textContent).toBe('search_pick_no_spaces');
  });

  /**
   * #36. It is a list a reader opens to change their mind, so what they chose
   * last time has to be findable without reading every row — and the tick is a
   * real glyph rather than a `::after { content: '\f00c' }` naming a Font
   * Awesome major.
   */
  it('draws a tick on the picked row and on no other', () => {
    draw({ picking: 'assignee', assignee: 'me', people: [person()] });

    const ticks = screen.getAllByTestId('icon:fas fa-check');

    expect(ticks).toHaveLength(1);
    expect(screen.getByTestId('piju-search-pick-me').contains(ticks[0] as Node)).toBe(true);
    expect(screen.getByTestId('piju-search-pick-me').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('piju-search-pick-any').getAttribute('aria-selected')).toBe('false');
  });

  it('draws the tick on the Any row while nothing is held', () => {
    draw({ picking: 'space', space: null, spaces: [{ id: 13, name: 'Marketing', workspace: null }] });

    expect(screen.getAllByTestId('icon:fas fa-check')).toHaveLength(1);
    expect(screen.getByTestId('piju-search-pick-any').getAttribute('aria-selected')).toBe('true');
  });

  it('hands a chosen row back as its own URL word, and the Any row as null', () => {
    const onPick = vi.fn();

    draw({ picking: 'space', spaces: [{ id: 13, name: 'Marketing', workspace: null }], onPick });

    fireEvent.click(screen.getByTestId('piju-search-pick-13'));
    expect(onPick).toHaveBeenCalledWith('13');

    fireEvent.click(screen.getByTestId('piju-search-pick-any'));
    expect(onPick).toHaveBeenLastCalledWith(null);
  });

  it('hands Me and Nobody back as the words SpaceFilters reads', () => {
    const onPick = vi.fn();

    draw({ picking: 'assignee', people: [], onPick });

    fireEvent.click(screen.getByTestId('piju-search-pick-me'));
    fireEvent.click(screen.getByTestId('piju-search-pick-none'));

    expect(onPick.mock.calls.map((call) => call[0])).toEqual(['me', 'none']);
  });

  /** #32. The arrow in the picker's head is the way back to the results. */
  it('closes from its own back arrow', () => {
    const onPickerClose = vi.fn();

    draw({ picking: 'assignee', onPickerClose });
    fireEvent.click(screen.getByTestId('piju-search-pick-back'));

    expect(onPickerClose).toHaveBeenCalledTimes(1);
  });

  /**
   * ⚠️ THE FILTER FIELD IS REMOUNTED ON A FACET SWITCH, AND WITHOUT THAT THE
   * LETTERS STAY. The field is UNCONTROLLED, so pressing Assignee and then
   * Space without closing leaves the same node in the same slot and React does
   * not rewrite an uncontrolled box from a changed `defaultValue` — the
   * letters typed to narrow a list of people would still be sitting there
   * narrowing a list of boards, against a `pickTerm` the store has already
   * cleared. `searchModal.ts` wrote `pickFilter.value = ''` in `openPicker()`
   * for exactly this.
   */
  it('empties its filter field when the reader switches from one facet to the other', () => {
    const { rerender } = draw({ picking: 'assignee', people: [person()], pickTerm: '' });

    const field = () => screen.getByTestId('piju-search-pick-filter') as HTMLInputElement;

    fireEvent.change(field(), { target: { value: 'ada' } });
    expect(field().value).toBe('ada');

    rerender(
      <SearchOverlay
        {...({
          ...drawProps(),
          picking: 'space',
          people: [person()],
          pickTerm: '',
        } as SearchOverlayProps)}
      />
    );

    expect(field().value).toBe('');
  });

  /**
   * ⚠️ AND THE FIELD IS NOT DEBOUNCED, UNLIKE THE TERM ABOVE IT — it narrows a
   * list already in the browser, so there is nothing to wait for. Asserted
   * with no timers advanced at all, which is the whole of the claim.
   */
  it('reports every letter of its filter at once, with no pause', () => {
    const onPickTermChange = vi.fn();

    draw({ picking: 'space', spaces: [], onPickTermChange });

    fireEvent.change(screen.getByTestId('piju-search-pick-filter'), { target: { value: 'g' } });
    fireEvent.change(screen.getByTestId('piju-search-pick-filter'), { target: { value: 'gl' } });

    expect(onPickTermChange.mock.calls.map((call) => call[0])).toEqual(['g', 'gl']);
  });

  /**
   * #38 and #24. The two pickers borrow the board filter panel's own words —
   * `assignee`/`any_assignee` and `space`/`any_space`, never a search-specific
   * synonym — and every one of them arrives as a prop rather than through a
   * translator this box may not have. Drawn with {@link keyLabels}, what is on
   * screen IS the lang key, which is the question the deleted suite asked of
   * the Blade.
   */
  it('heads each picker with the filter panel’s own word, from the prop', () => {
    draw({ picking: 'assignee', labels: keyLabels() });
    expect(screen.getByTestId('piju-search-pick-title').textContent).toBe('assignee');

    draw({ picking: 'space', labels: keyLabels() });
    expect(screen.getAllByTestId('piju-search-pick-title')[1]?.textContent).toBe('space');
  });

  /**
   * ⚠️ AND THE WORD "BOARD" APPEARS NOWHERE. On screen a tenant's board is a
   * SPACE — the schema still says tenant and the CSS still says board, and the
   * reader is told neither.
   */
  it('never says "board" in any state it can be drawn in', () => {
    const states: Array<Partial<SearchOverlayProps>> = [
      { state: 'idle' },
      { state: 'empty', answeredTerm: 'zzz' },
      { state: 'results', results: [task(), note(), file()] },
      { state: 'capped', results: [task()], limit: 100 },
      { picking: 'assignee', people: [person()] },
      { picking: 'space', spaces: [{ id: 13, name: 'Marketing', workspace: 'Acme' }] },
    ];

    states.forEach((state) => {
      const { container, unmount } = draw({ ...state, labels: keyLabels() });

      expect(container.textContent ?? '').not.toMatch(/board/i);
      unmount();
    });
  });
});

describe('the palette', () => {
  const commands = [
    { id: 'plan', group: 'go' as const, label: 'Plan', action: 'plan' as const },
    { id: 'space:1:2', group: 'go' as const, label: 'Café', hint: 'Acme' },
    { id: 'new-task', group: 'do' as const, label: 'New task', action: 'new-task' as const },
  ];

  it('draws the rows under their two heads and presses one through onCommand', () => {
    const onCommand = vi.fn();
    draw({ commands, onCommand });

    expect(screen.getByTestId('piju-search-palette-go').textContent).toContain('Go to');
    expect(screen.getByTestId('piju-search-palette-do').textContent).toContain('Do');
    fireEvent.click(screen.getByTestId('piju-search-palette-new-task'));
    expect(onCommand).toHaveBeenCalledWith(commands[2]);
  });

  it('selects the first row, walks with the arrows and runs the selected one on Return', () => {
    const onCommand = vi.fn();
    const onSubmit = vi.fn();
    draw({ commands, onCommand, onSubmit });
    const field = screen.getByTestId('piju-search-term');

    expect(screen.getByTestId('piju-search-palette-plan').getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(screen.getByTestId('piju-search-palette-new-task').getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(screen.getByTestId('piju-search-palette-plan').getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onCommand).toHaveBeenCalledWith(commands[2]);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('walks on into the results when the host opens them by pressing', () => {
    const onOpenRow = vi.fn();
    const onCommand = vi.fn();
    const row = task();
    draw({ commands: commands.slice(0, 1), onCommand, onOpenRow, state: 'results', results: [row] });
    const field = screen.getByTestId('piju-search-term');

    fireEvent.keyDown(field, { key: 'ArrowDown' });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onOpenRow).toHaveBeenCalledWith(row);
    expect(onCommand).not.toHaveBeenCalled();
  });

  it('keeps Return as the advanced page when there are no rows, and draws nothing under a picker', () => {
    const onSubmit = vi.fn();
    draw({ onSubmit });
    fireEvent.keyDown(screen.getByTestId('piju-search-term'), { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('piju-search-palette')).toBeNull();

    draw({ commands, picking: 'space' });
    expect(screen.queryByTestId('piju-search-palette')).toBeNull();
  });
});
