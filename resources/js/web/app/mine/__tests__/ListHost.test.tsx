/**
 * `ListHost` — the container half of `/mine`'s list. These tests prove the
 * data-shaping this file is FOR: resolving `listGroups`' own `ids` against
 * `tasks`/`assignedGroup.tasks` in the wire's own order, the own-board/
 * colleague's-board comparison, and — the fact page 10's own history made
 * this batch write a dedicated test for — that a row's sub-count comes from
 * the FILTERED `subtasksByParent` tree and never from the row's own
 * `subtasksCount`.
 *
 * ⚠️ `window.PijuT` IS STUBBED AS THE IDENTITY FUNCTION, ON PURPOSE — see
 * `ListHost.tsx`'s own docblock. Every lang key this file reads —
 * `unassigned`, `priority_urgent`, `visibility_only_me`, `subtask_of`,
 * `on_boards`, `blocked_flag`, `section_description` and the rest of
 * `MineRowVocabulary` — is, today, a REAL `js`-group word (REVISED: this file
 * used to say most of them were ROOT-group keys `PijuT` never receives; that
 * belief was a mis-scoped grep, corrected in `ListHost.tsx`'s own docblock).
 * The stub stays regardless: every assertion here is about DATA FLOW — which
 * value reached which prop — never about a sentence's exact wording, which
 * `MineSectionHead.test.tsx`/`MineListRow.test.tsx` already cover with their
 * own fixed vocabulary.
 */

import { act, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { captureFlashes, queuedFlash, type SaidFlash } from '../../../chrome/__tests__/flashes';
import { readFlashes } from '../../../chrome/flashStore';
import { readTaskPanel, forgetTaskPanel } from '../../task/taskPanelStore';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { visit } = vi.hoisted(() => ({ visit: vi.fn() }));

// ⚠️ THE ROUTER IS MOCKED, THE SEAMS ARE NOT. `web/seams.ts` reads
// `window.Tasks*` and `document`, both of which jsdom really has — so the
// tests below stub the GLOBALS and exercise the real seam functions, which is
// what proves the wiring rather than a stand-in that always agrees.
vi.mock('@inertiajs/react', () => ({ router: { visit } }));

const { openQuickAddSpy } = vi.hoisted(() => ({ openQuickAddSpy: vi.fn() }));
vi.mock('../../../chrome/quickAddStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../chrome/quickAddStore')>()),
  openQuickAdd: openQuickAddSpy,
}));
vi.mock('../../../rowCursor', () => ({ loadRowCursor: () => Promise.resolve() }));
vi.mock('../../../complete', () => ({ loadComplete: () => Promise.resolve() }));

const { loadDueLabel } = vi.hoisted(() => ({ loadDueLabel: vi.fn() }));

// ⚠️ `loadDueLabel` IS MOCKED, NEVER LET RUN FOR REAL — `TaskSchedule.test.ts`'s
// own docblock: behind `web/app/schedule/load.ts` it pulls in `loadDrawer()`
// and, eventually, the dozen vanilla modules that made up `task-drawer.js`'s
// own ecosystem — task-drawer.js itself is deleted (round 5), but the loader
// still awaits the rest of them wholesale — which this suite has no business
// exercising. See `ListHost.tsx`'s own `dueWords`
// docblock for why this file now awaits it from a mount effect rather than
// reading `window.TasksDueLabel` synchronously — finding 4's own fix.
vi.mock('../../schedule/load', () => ({ loadDueLabel }));

/**
 * Every `onSectionDropped` this container has handed a heading, in order —
 * see the suite at the end of this file on why the identity matters.
 */
const droppers: Array<(drop: { groupKey: string; toIndex: number }) => void> = [];

vi.mock('../MineSectionDrag', () => ({
  MineSectionDrag: (props: {
    onSectionDropped: (drop: { groupKey: string; toIndex: number }) => void;
    children: React.ReactNode;
  }) => {
    droppers.push(props.onSectionDropped);

    return props.children;
  },
}));

import { ListHost, closeOutsideListColumnMenus, type ListHostProps } from '../ListHost';
import { mineColumnGrowthFactor, mineColumnWeight } from '@piju/ui/components/app/mine/MineColumnHead';
import { useMineFetchMore } from '../useMineFetchMore';
import { light } from '../../../../tokens';
import { forgetAssignable } from '../../../assignable';
import { fakeDueLabel } from '../../schedule/__tests__/seam';
import type {
  MineArmSummary,
  MineAssignedSummary,
  MineFieldDefinition,
  MineFilters,
  MineListGroup,
  MineListProps,
  MinePeople,
  MineSort,
  MineTaskRow,
} from '../props';
import type { MineColumn } from '@piju/ui/components/app/index';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const FILTERS: MineFilters = {
  assignee: null,
  creator: null,
  priority: null,
  kind: null,
  label: null,
  search: null,
  hideDone: false,
  pinned: false,
  held: false,
  due: null,
  created: null,
  modified: null,
  completed: null,
  space: null,
  workspace: null,
  field: null,
  fieldOp: null,
  fieldValue: null,
  fieldType: null,
  fieldIds: [],
};

const SORT: MineSort = { key: 'manual', direction: 'asc', sorts: [] };
const SUMMARY: MineArmSummary = { count: 0, total: 0 };
const ASSIGNED_SUMMARY: MineAssignedSummary = { count: 0, total: 0, label: 'Assigned to me' };

const PEOPLE: MinePeople = {
  '5': { name: 'Marta Reyes', initials: 'MR' },
};

function task(overrides: Partial<MineTaskRow> = {}): MineTaskRow {
  return {
    id: 1,
    title: 'A task',
    spaceId: 900,
    ...overrides,
  };
}

/** A single, unsectioned `listGroups` entry naming exactly these ids — for a test that needs SOME group to exist so its rows render, without caring about grouping mechanics itself. `total` defaults to `ids.length`; override it to test the null-total rule. */
function oneGroup(ids: number[], overrides: Partial<MineListGroup> = {}): MineListGroup[] {
  return [{ id: '', name: 'Unsectioned', isReal: false, isDone: false, ids, total: ids.length, ...overrides }];
}

/**
 * `MineWire::fetchMoreOnly('list')`, VERBATIM — G6's fix, and the reason it is
 * a named constant rather than a literal inside one fixture.
 *
 * Every fetch-more fixture in this suite used to hand-write a five-key list
 * (`['tasks', 'listGroups', 'people', 'cursor', 'hasMore']`). The server never
 * sends that: `fetchMoreOnly()` is `PROPS_BY_VIEW['list']` ∪ the `MERGED_KEYS`
 * that ride in `COMMON_KEYS` ∪ `REPLACED_KEYS`, thirty keys — and
 * `foldFetchedPage()` folds a key ONLY if this list named it. So `repeats`,
 * `blocked`, `promotedIds`, `subtasks`, `sectionNames`, `subtreeHeights`,
 * `nestedSubtaskCounts`, `fieldValues` and `spaces` were folded by NO test in
 * this file, and a suite that never asked for them could not see what the fold
 * does to them — which is how a `TypeError` on the reader's first press of
 * "Load more" (`page.repeats.includes is not a function`, a list folded as if
 * it were a map) lived under a green build.
 *
 * Read off the real method (`php -r 'MineWire::fetchMoreOnly("list")'`) rather
 * than assembled by hand from the constants, so a key added to
 * `PROPS_BY_VIEW['list']` later shows up here as a diff rather than as silence.
 */
const LIST_FETCH_MORE_ONLY = [
  'tasks', 'assignedGroup', 'people', 'sections', 'columnOrder',
  'fields', 'fieldValues', 'colourMap', 'assignable', 'pickerSpaceId', 'pinned',
  'subtasks', 'subtasksByParent', 'allSubtasksByParent',
  'promotedParents', 'promotedIds', 'repeats', 'blocked',
  'subtreeHeights', 'nestedSubtaskCounts', 'openSubtaskCounts', 'listGroups', 'sectionNames',
  'spaces',
  'cursor', 'hasMore', 'truncated', 'total', 'ownSummary', 'assignedSummary',
  'ceiling', 'displayCap',
];

/** Every one of the 35 common keys plus `list`'s own 18 — see `props.ts`. */
function basePage(overrides: Partial<MineListProps> = {}): MineListProps {
  return {
    view: 'list',
    scope: 'all',
    sort: SORT,
    filters: FILTERS,
    sortOptions: [],
    grouping: { key: 'section' },
    groupOptions: [],
    sortQuery: [],
    savedViews: [],
    savedViewCurrent: null,
    savedViewState: '',
    bareUrlClaimed: false,
    workspaceColumn: false,
    workspaces: [],
    workspaceLens: null,
    rememberState: null,
    rememberSpaceId: 900,
    liveSpaceIds: [],
    canEdit: true,
    editableSpaceIds: [900],
    bodyClass: 'tasks-page',
    labels: [],
    mineLabels: [],
    spaces: [{ id: 900, name: "Marta's board", tenant_id: 1 }],
    space: { id: 900, name: "Marta's board" },
    readerNow: '2026-09-09T10:00:00.000000Z',
    cursor: null,
    hasMore: false,
    truncated: false,
    ceiling: 258,
    displayCap: 1000,
    total: 0,
    fetchMoreOnly: [],
    ownSummary: SUMMARY,
    assignedSummary: ASSIGNED_SUMMARY,
    tasks: [],
    assignedGroup: { tasks: [] },
    people: PEOPLE,
    pinned: [],
    sections: [],
    columnOrder: [],
    fields: [],
    fieldValues: [],
    colourMap: [],
    assignable: [],
    pickerSpaceId: 900,
    collaboratorsIncludeReader: false,
    subtasks: [],
    subtasksByParent: [],
    allSubtasksByParent: [],
    subtreeHeights: [],
    promotedParents: [],
    promotedIds: [],
    repeats: [],
    blocked: [],
    listGroups: [],
    sectionNames: [],
    ...overrides,
  };
}

// ⚠️ `columns[0]` IS ALWAYS THE LOCKED NAME COLUMN on the real wire — see
// `ListHost.tsx`'s own docblock and `MineColumn`'s. `MineListView` slices it
// off before handing the rest to each row, so leaving it out here would shift
// every other fixture column left by one and misalign every per-cell
// assertion below.
const NAME_COLUMN: MineColumn = {
  key: 'title',
  label: 'Tasks',
  class: 'tasks-col-name',
  cellClass: 'tasks-col-name',
  hidden: false,
  locked: true,
  sortable: true,
  groupable: false,
  sort: null,
};

const COLUMNS: MineColumn[] = [
  NAME_COLUMN,
  { key: 'label', label: 'Labels', class: 'tasks-col-labels', cellClass: 'tasks-col-labels', hidden: false, locked: false, sortable: true, groupable: true, sort: null },
  { key: 'space', label: 'Task visibility', class: 'tasks-col-space', cellClass: 'tasks-col-space', hidden: false, locked: false, sortable: false, groupable: false, sort: null },
];

const ALL_COLUMNS: MineColumn[] = [
  NAME_COLUMN,
  { key: 'label', label: 'Labels', class: 'tasks-col-labels', cellClass: 'tasks-col-labels', hidden: false, locked: false, sortable: true, groupable: true, sort: null },
  { key: 'assignee', label: 'Assignee', class: 'tasks-col-assignee', cellClass: 'tasks-col-assignee', hidden: false, locked: false, sortable: true, groupable: true, sort: null },
  { key: 'due', label: 'Due', class: 'tasks-col-due', cellClass: 'tasks-col-due', hidden: false, locked: false, sortable: true, groupable: false, sort: null },
  { key: 'space', label: 'Task visibility', class: 'tasks-col-space', cellClass: 'tasks-col-space', hidden: false, locked: false, sortable: false, groupable: false, sort: null },
];

/**
 * ⚠️ THE OVERRIDE TYPE IS `ListHostProps['page']`, NOT `MineListProps` —
 * widened at work-surfaces page 12. `MineScreen`'s own chrome keys
 * (`duplicateSpaces`, `columnsChrome`) live on this host's `page` and on no
 * `MineWire` view shape, so a `Partial<MineListProps>` could not name them and
 * every test that does would have had to cast its own fixture.
 */
function defaultProps(pageOverrides: Partial<ListHostProps['page']> = {}, columns: MineColumn[] = COLUMNS): Omit<ListHostProps, 'fetchMore'> {
  return {
    page: { ...basePage(pageOverrides), columns, emptyText: 'no_tasks', truncatedNote: null },
    icon,
  };
}

/**
 * ⚠️ MIRRORS `Mine.tsx`'S OWN INTEGRATION, STAGE 5C. `ListHost` no longer
 * calls `useMineFetchMore` itself — the hook is hoisted to the screen, which
 * now hands the host both the folded `page` and the fetch CONTROLS as two
 * separate props (`ListHostProps.fetchMore`). Every render in this file goes
 * through this harness instead of `ListHost` directly, so the fetch-more
 * assertions below (the cursor sent, `only`, page-2-beneath-page-1, the
 * in-flight guard) still exercise the REAL hook rather than a stand-in that
 * could silently drift from it.
 */
function TestListHost(props: Omit<ListHostProps, 'fetchMore'>): React.ReactElement {
  const fetch = useMineFetchMore(props.page);

  return (
    <ListHost
      page={fetch.page}
      fetchMore={fetch}
      surface={props.surface}
      onOpenSettings={props.onOpenSettings}
      icon={props.icon}
    />
  );
}

function draw(pageOverrides: Partial<ListHostProps['page']> = {}, columns: MineColumn[] = COLUMNS) {
  return render(<TestListHost {...defaultProps(pageOverrides, columns)} />);
}

/** The same list, drawn as `/spaces/{space}` rather than `/mine` — `minePlacement.ts`. */
function drawOnBoard(
  pageOverrides: Partial<ListHostProps['page']> = {},
  columns: MineColumn[] = COLUMNS,
  onOpenSettings?: (href: string) => void
) {
  return render(<TestListHost {...defaultProps(pageOverrides, columns)} surface="board" onOpenSettings={onOpenSettings} />);
}

beforeEach(() => {
  // ⚠️ THE IDENTITY FUNCTION — see this file's own docblock.
  (window as unknown as Record<string, unknown>).PijuT = (key: string) => key;
  visit.mockReset();
  forgetAssignable();
  window.sessionStorage.clear();
  // A sane default so tests that do not care about due labels at all do not
  // have to set one up — overridden per test below where it matters (the
  // "reader clock" and "due label module" blocks).
  loadDueLabel.mockReset();
  loadDueLabel.mockResolvedValue(fakeDueLabel());
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).PijuT;
  // WIP (and other write) tests stub `fetch` via `answeringWrite`. A failing
  // `waitFor` used to leave that stub up and the next suite read as a wall of
  // unrelated failures — clear it here, not only on the happy path.
  vi.unstubAllGlobals();
});

describe('the Pinned band — the reader\'s pins, above the groups and out of them', () => {
  const pinnedTask = task({ id: 2, title: 'Pinned one', dueDate: '2026-09-12', canEdit: true });

  it('draws the pins in a band with a countdown from the reader day, and leaves their ids out of the groups', () => {
    draw({
      pinned: [pinnedTask],
      listGroups: [{ id: '', name: 'No section', isReal: false, isDone: false, ids: [1, 2], total: 2 }],
      tasks: [task({ id: 1, title: 'Plain one' }), pinnedTask],
    });

    const band = document.querySelector('[data-pinned-band]') as HTMLElement;

    expect(band.textContent).toContain('Pinned one');
    expect(band.textContent).toContain('days_left');
    expect(document.querySelectorAll('[data-task-id="2"]').length).toBe(1);
    expect(screen.getByTestId('mine-list-group-unsectioned').textContent).toContain('Plain one');
    expect(screen.getByTestId('mine-list-group-unsectioned').textContent).not.toContain('Pinned one');
  });

  it('draws no band without pins, and a band alone is not an empty list', () => {
    draw({ pinned: [] });
    expect(document.querySelector('[data-pinned-band]')).toBeNull();

    document.body.innerHTML = '';
    draw({ pinned: [pinnedTask], listGroups: [], tasks: [] });
    expect(screen.queryByTestId('mine-list-empty')).toBeNull();
  });

  it('opens the row menu from the band\'s own ⋯', () => {
    const openRowMenu = vi.fn();

    (window as unknown as { TasksMenu: unknown }).TasksMenu = { openMenu: openRowMenu };
    draw({ pinned: [pinnedTask], tasks: [pinnedTask] });
    fireEvent.click(document.querySelector('[data-pinned-band] [data-row-menu]') as HTMLElement);
    expect(openRowMenu).toHaveBeenCalledTimes(1);
  });

  it('draws a held row\'s chip, and its "Back to my lists" clears both flags', async () => {
    const fetching = answeringWrite({ success: true, flags: { pinned_at: null, snoozed_until: null, parked_at: null } });

    draw({
      filters: { ...FILTERS, held: true },
      listGroups: [{ id: '', name: 'No section', isReal: false, isDone: false, ids: [1], total: 1 }],
      tasks: [task({ id: 1, title: 'Parked one', held: { until: null } })],
    });
    expect(screen.getByTestId('mine-row-held-1').textContent).toBe('someday_chip');
    fireEvent.click(screen.getByTestId('mine-row-held-back-1'));

    await waitFor(() => expect(fetching).toHaveBeenCalled());
    const [url, init] = fetching.mock.calls[0] as unknown as [string, { body: string }];
    expect(url).toBe('/mine/items/1/flags');
    expect(JSON.parse(init.body)).toEqual({ snoozed_until: null, parked: false });
  });
});

describe('grouping — page.listGroups is drawn directly, never re-bucketed in the browser', () => {
  it('draws every entry of listGroups in the servers own order, including one that carries no row at all', () => {
    draw({
      listGroups: [
        { id: '', name: 'No section', isReal: false, isDone: false, ids: [1], total: 1 },
        { id: '10', name: 'To do', isReal: true, isDone: false, ids: [], total: 0 },
        { id: '11', name: 'Done', isReal: true, isDone: true, ids: [], total: 0 },
      ],
      tasks: [task({ id: 1, title: 'Only one, in the unsectioned bucket' })],
    });

    expect(screen.getByTestId('mine-list-group-unsectioned')).toBeTruthy();
    expect(screen.getByTestId('mine-list-group-section-10')).toBeTruthy();
    // "Done" carries no row on this response at all — still drawn, never
    // dropped, exactly as the wire states it.
    expect(screen.getByTestId('mine-list-group-section-11')).toBeTruthy();
    expect(screen.getByTestId('mine-list-group-head-section-11-count').textContent).toBe('0');
  });

  it("places a row by the wire's own listGroups ids, never by re-reading the row's own sectionId", () => {
    draw({
      listGroups: [{ id: '10', name: 'To do', isReal: true, isDone: false, ids: [1], total: 1 }],
      // sectionId names a bucket (99) that listGroups never mentions — proving
      // the row is filed by the SERVER's own ids list, not re-derived here.
      tasks: [task({ id: 1, sectionId: 99, title: 'Filed by the server, not by sectionId' })],
    });

    const group = screen.getByTestId('mine-list-group-section-10');

    expect(group.textContent).toContain('Filed by the server, not by sectionId');
  });

  it("honours the wire's own reading order within a group — never re-sorted client-side", () => {
    draw({
      listGroups: [{ id: '10', name: 'To do', isReal: true, isDone: false, ids: [3, 1, 2], total: 3 }],
      tasks: [
        task({ id: 1, title: 'First in the array' }),
        task({ id: 2, title: 'Second in the array' }),
        task({ id: 3, title: 'Third in the array' }),
      ],
    });

    const group = screen.getByTestId('mine-list-group-section-10');
    const titles = Array.from(group.querySelectorAll('[data-testid^="mine-row-title-"]')).map((node) => node.textContent);

    expect(titles).toEqual(['Third in the array', 'First in the array', 'Second in the array']);
  });

  it("resolves a derived group's ids against BOTH tasks and assignedGroup.tasks — the two arms are merged before the wire cuts its buckets", () => {
    draw({
      grouping: { key: 'priority' },
      listGroups: [{ id: 'g:urgent', name: 'Urgent', isReal: false, isDone: false, key: 'urgent', ids: [1, 50], total: 2 }],
      tasks: [task({ id: 1, title: 'Mine' })],
      assignedGroup: { tasks: [task({ id: 50, spaceId: 5, title: "Someone else's, assigned to me" })] },
    });

    const group = screen.getByTestId('mine-list-group-g:urgent');

    expect(group.textContent).toContain('Mine');
    expect(group.textContent).toContain("Someone else's, assigned to me");
  });

  it("prints no count when a group's total is null — a paged response's own rule, never ids.length standing in for a number it does not know", () => {
    draw({
      listGroups: [{ id: '10', name: 'To do', isReal: true, isDone: false, ids: [1], total: null }],
      tasks: [task({ id: 1, title: 'One of who knows how many' })],
    });

    expect(screen.getByTestId('mine-list-group-section-10')).toBeTruthy();
    expect(screen.queryByTestId('mine-list-group-head-section-10-count')).toBeNull();
  });

  it('draws "Assigned to me" only when grouping is section AND that arm is non-empty', () => {
    const { unmount } = draw({ assignedGroup: { tasks: [] } });

    expect(screen.queryByTestId('mine-list-group-assigned')).toBeNull();
    unmount();

    draw({
      assignedGroup: { tasks: [task({ id: 50, spaceId: 5, title: 'Someone else gave me this' })] },
      assignedSummary: { ...ASSIGNED_SUMMARY, label: 'Assigned to me', count: 1, total: 1 },
    });
    expect(screen.getByTestId('mine-list-group-assigned')).toBeTruthy();
    expect(screen.getByTestId('mine-list-group-head-assigned-count').textContent).toBe('1');
  });

  it('does not draw "Assigned to me" under a non-section grouping, even with rows in that arm — those rows are already inside a derived bucket above, not missing', () => {
    draw({
      grouping: { key: 'priority' },
      assignedGroup: { tasks: [task({ id: 50, title: 'Someone else gave me this' })] },
    });

    expect(screen.queryByTestId('mine-list-group-assigned')).toBeNull();
  });
});

describe('the sub-count — computed from the FILTERED children, never from subtasksCount', () => {
  it('reads subtasksByParent (one real child) rather than the rows own subtasksCount (claims five)', () => {
    draw({
      listGroups: oneGroup([1]),
      tasks: [task({ id: 1, title: 'Parent', subtasksCount: 5, completedSubtasksCount: 5 })],
      subtasksByParent: { '1': [2] },
      subtasks: { '2': task({ id: 2, title: 'The only real child', done: true }) },
    });

    // The exact FILTERED shape: one child, done — "1/1", never "5/5".
    expect(screen.getByTestId('mine-row-subcount-1').textContent).toContain('1/1');
  });

  it('is absent when subtasksByParent carries nothing for this row, even if subtasksCount says otherwise', () => {
    draw({
      listGroups: oneGroup([1]),
      tasks: [task({ id: 1, title: 'Parent', subtasksCount: 3 })],
      subtasksByParent: [],
    });

    expect(screen.queryByTestId('mine-row-subcount-1')).toBeNull();
  });
});

describe('the open-sub-tasks tick — the row own UNFILTERED subtasksCount/completedSubtasksCount, never subCount', () => {
  it('keeps the glyph on the parent when a filter has hidden the only child subCount can see', () => {
    draw({
      listGroups: oneGroup([1]),
      // The wire's own raw, filter-blind counts say two are still open;
      // `subtasksByParent` (what `subCount` reads) carries none at all —
      // a filter hid every child from the FILTERED tree while the row's own
      // `subtasksCount`/`completedSubtasksCount` (`withCount`, ignoring
      // `SpaceFilters`) still say the truth about the task itself.
      tasks: [task({ id: 1, title: 'Parent', canEdit: true, subtasksCount: 5, completedSubtasksCount: 3 })],
      subtasksByParent: [],
    });

    expect(screen.queryByTestId('mine-row-subcount-1')).toBeNull();
    expect(screen.getByTestId('mine-row-checkbox-1').querySelector('[data-testid="icon:fas fa-list-check"]')).toBeTruthy();
  });

  it('draws no glyph once every sub-task is done', () => {
    draw({
      listGroups: oneGroup([1]),
      tasks: [task({ id: 1, canEdit: true, subtasksCount: 4, completedSubtasksCount: 4 })],
    });

    expect(screen.getByTestId('mine-row-checkbox-1').querySelector('[data-testid="icon:fas fa-list-check"]')).toBeNull();
  });

  it('appends the tChoice sentence to the checkbox label, through the vocabulary this host builds', () => {
    draw({
      listGroups: oneGroup([1]),
      tasks: [task({ id: 1, canEdit: true, subtasksCount: 2, completedSubtasksCount: 0 })],
    });

    // `window.PijuT` is stubbed as the identity function (see this file's own
    // top docblock), so `tChoice('open_subtasks_tick', 2)` answers the bare
    // key — proving the label was built by `vocabulary.openSubtasks`
    // (`ListHost.tsx`), not left undefined.
    expect(screen.getByTestId('mine-row-checkbox-1').getAttribute('aria-label')).toBe('mark_complete, open_subtasks_tick');
  });
});

describe('the child row open-sub-tasks tick — from page.openSubtaskCounts, since the wire ships no grandchild rows for `allSubtasksByParent[childId]`', () => {
  it('draws the glyph on a child row when openSubtaskCounts carries an entry for it', () => {
    draw({
      listGroups: oneGroup([1]),
      tasks: [task({ id: 1, canEdit: true })],
      subtasksByParent: { '1': [2] },
      subtasks: { '2': task({ id: 2, canEdit: true }) },
      openSubtaskCounts: { '2': 3 },
    });
    fireEvent.click(screen.getByTestId('mine-row-twisty-1'));

    expect(screen.getByTestId('mine-row-child-checkbox-2').querySelector('[data-testid="icon:fas fa-list-check"]')).toBeTruthy();
  });

  it('draws no glyph on a child row absent from openSubtaskCounts', () => {
    draw({
      listGroups: oneGroup([1]),
      tasks: [task({ id: 1, canEdit: true })],
      subtasksByParent: { '1': [2] },
      subtasks: { '2': task({ id: 2, canEdit: true }) },
    });
    fireEvent.click(screen.getByTestId('mine-row-twisty-1'));

    expect(screen.getByTestId('mine-row-child-checkbox-2').querySelector('[data-testid="icon:fas fa-list-check"]')).toBeNull();
  });
});

describe('dictionaries resolved by id, not by position', () => {
  it('resolves labelIds against the labels catalogue', () => {
    draw({
      listGroups: oneGroup([1]),
      labels: [
        { id: 1, name: 'Urgent', space_id: null, color: null, tenant_id: 1, client_token: null, created_at: null, created_by: null },
        { id: 2, name: 'External', space_id: null, color: '#4477aa', tenant_id: 1, client_token: null, created_at: null, created_by: null },
      ],
      tasks: [task({ id: 1, labelIds: [2] })],
    });

    expect(screen.getByText('External')).toBeTruthy();
    expect(screen.queryByText('Urgent')).toBeNull();
  });

  it('resolves assignedTo against people, and disc+name draw together', () => {
    draw({ listGroups: oneGroup([1]), tasks: [task({ id: 1, assignedTo: 5 })] }, ALL_COLUMNS);

    const cell = screen.getByTestId('mine-row-cell-assignee-1');

    expect(cell.textContent).toContain('Marta Reyes');
    expect(cell.textContent).toContain('MR');
  });

  it('draws the unassigned word when assignedTo is absent — never a resolved name for id 0 or similar', () => {
    draw({ listGroups: oneGroup([1]), tasks: [task({ id: 1 })] }, ALL_COLUMNS);

    expect(screen.getByTestId('mine-row-cell-assignee-1').textContent).toBe('unassigned');
  });
});

describe('the Task visibility column — a fact about the SPACE (spaces[].personal), never a comparison against the active workspace', () => {
  it('draws the own-board word for a row on a space the catalogue marks personal', () => {
    draw({
      listGroups: oneGroup([1]),
      space: { id: 900, name: "Marta's own board" },
      spaces: [{ id: 900, name: "Marta's own board", tenant_id: 1, personal: true }],
      tasks: [task({ id: 1, spaceId: 900 })],
    });

    const cell = screen.getByTestId('mine-row-cell-space-1');

    // `visibility_only_me` is the js.visibility_only_me key — REVISED, this
    // used to assert `personal_task`. Stubbed to itself here, exactly as
    // `t('visibility_only_me')` resolves in production (it IS a real
    // js-group key; the stub is uniform for every key in this file — see the
    // docblock). What matters is it is NOT the colleague's board name — see
    // `ListHost.tsx`'s own `resolveVisibility()` docblock for why this word
    // changed from Blade's own `personal_task` docblock claim to what
    // `list-row.blade.php` actually draws.
    expect(cell.textContent).toContain('visibility_only_me');
    expect(cell.textContent).not.toMatch(/Marketing/);
  });

  it('draws the colleagues board name for a row on a different, ordinary (non-personal) space — a fact, not a translation', () => {
    draw({
      listGroups: oneGroup([1]),
      space: { id: 900, name: "Marta's own board" },
      spaces: [
        { id: 900, name: "Marta's own board", tenant_id: 1, personal: true },
        { id: 12, name: 'Marketing', tenant_id: 1 },
      ],
      tasks: [task({ id: 1, spaceId: 12 })],
    });

    const cell = screen.getByTestId('mine-row-cell-space-1');

    expect(cell.textContent).toBe('Marketing');
  });

  it("draws the own-board word for a personal board on a DIFFERENT, INACTIVE workspace — finding 2's own bug: a reader in more than one workspace has one personal board per workspace, and an id comparison against the ACTIVE ones id got every other one wrong", () => {
    draw({
      listGroups: oneGroup([1]),
      // The ACTIVE workspace's own board is 900 — this row is on 77, a
      // personal board on a DIFFERENT workspace the id comparison would have
      // missed entirely.
      space: { id: 900, name: "Marta's own board" },
      spaces: [
        { id: 900, name: "Marta's own board", tenant_id: 1, personal: true },
        { id: 77, name: "Marta's other workspace board", tenant_id: 2, personal: true },
      ],
      tasks: [task({ id: 1, spaceId: 77 })],
    });

    const cell = screen.getByTestId('mine-row-cell-space-1');

    expect(cell.textContent).toContain('visibility_only_me');
    expect(cell.textContent).not.toMatch(/other workspace/);
  });

  it('draws the shared-board word — never "Only me" — for a row whose OWN spaceId happens to equal the active boards, when the catalogue does not mark it personal (belt and braces: the fact comes from the flag, never from the id match alone)', () => {
    draw({
      listGroups: oneGroup([1]),
      space: { id: 900, name: "Marta's own board" },
      spaces: [{ id: 900, name: "Marta's own board", tenant_id: 1 }],
      tasks: [task({ id: 1, spaceId: 900 })],
    });

    const cell = screen.getByTestId('mine-row-cell-space-1');

    expect(cell.textContent).toBe("Marta's own board");
    expect(cell.textContent).not.toContain('visibility_only_me');
  });

  it('draws the shared board — never "Only me" — when homed on personal but visibilitySpaceId names a shared board (multi-home)', () => {
    draw({
      listGroups: oneGroup([1]),
      space: { id: 900, name: "Marta's own board" },
      spaces: [
        { id: 900, name: "Marta's own board", tenant_id: 1, personal: true },
        { id: 12, name: 'Marketing', tenant_id: 1 },
      ],
      tasks: [task({ id: 1, spaceId: 900, visibilitySpaceId: 12 })],
    });

    const cell = screen.getByTestId('mine-row-cell-space-1');

    expect(cell.textContent).toBe('Marketing');
    expect(cell.textContent).not.toContain('visibility_only_me');
  });
});

describe('the reader clock — finding 6: readerNows own Y-m-d, never the instant reduced through this machines zone', () => {
  /** Captures whatever Date `dueWords.label()` was actually handed as `today`. */
  function seamCapturingToday(seen: { today: Date | undefined }) {
    return {
      WEEKDAY_DAYS: 6,
      parse: () => null,
      classify: () => ({ kind: 'none' as const, date: null }),
      label: (_value: string | null, _translate: unknown, today?: Date) => {
        seen.today = today;

        return 'Today';
      },
    };
  }

  it('builds today from readerNows own Y-m-d, not new Date() and not the raw instant', async () => {
    const seen: { today: Date | undefined } = { today: undefined };

    loadDueLabel.mockResolvedValue(seamCapturingToday(seen));

    draw({
      listGroups: oneGroup([1]),
      readerNow: '2026-09-09T10:00:00.000000Z',
      tasks: [task({ id: 1, dueDate: '2026-09-09', overdue: undefined })],
    });

    await waitFor(() => expect(seen.today).toBeInstanceOf(Date));

    expect((seen.today as Date).getFullYear()).toBe(2026);
    expect((seen.today as Date).getMonth()).toBe(8); // September, 0-based
    expect((seen.today as Date).getDate()).toBe(9);
  });

  it("reads the reader's OWN calendar day, not the one the same instant falls on in this machine's zone — the Tokyo/UTC shape the fix's own docblock names", async () => {
    const seen: { today: Date | undefined } = { today: undefined };

    loadDueLabel.mockResolvedValue(seamCapturingToday(seen));

    draw({
      listGroups: oneGroup([1]),
      // 00:30 in Asia/Tokyo (+09:00) is still Sep 9 in UTC and every zone
      // west of it — but the reader's OWN day, per HostClock, is the 10th.
      // `new Date(readerNow).getDate()` (the pre-fix code) would have
      // answered 9 on a UTC test runner; this asserts the reader's day wins
      // regardless of what zone actually runs this suite.
      readerNow: '2026-09-10T00:30:00+09:00',
      tasks: [task({ id: 1, dueDate: '2026-09-10' })],
    });

    await waitFor(() => expect(seen.today).toBeInstanceOf(Date));

    expect((seen.today as Date).getFullYear()).toBe(2026);
    expect((seen.today as Date).getMonth()).toBe(8);
    expect((seen.today as Date).getDate()).toBe(10);
  });

  it('falls back to the raw Y-m-d before the due-label module has settled', () => {
    draw({ listGroups: oneGroup([1]), tasks: [task({ id: 1, dueDate: '2026-08-01', overdue: true })] }, ALL_COLUMNS);

    expect(screen.getByTestId('mine-row-cell-due-1').textContent).toBe('2026-08-01');
  });
});

describe('the due label module — finding 4: loaded from a mount effect, the intermittent race this fix closes', () => {
  it('shows the raw ISO fallback on first paint, then redraws once loadDueLabel() settles — with NO re-render from outside', async () => {
    let resolveLoad: (words: ReturnType<typeof fakeDueLabel> | undefined) => void = () => {};

    loadDueLabel.mockReturnValue(
      new Promise((resolve) => {
        resolveLoad = resolve;
      })
    );

    draw({ listGroups: oneGroup([1]), tasks: [task({ id: 1, dueDate: '2026-09-05' })] }, ALL_COLUMNS);

    // The module has not arrived yet — the exact intermittent state finding
    // 4 names: every date on the page reads as raw ISO, silently.
    expect(screen.getByTestId('mine-row-cell-due-1').textContent).toBe('2026-09-05');

    resolveLoad(fakeDueLabel());

    // The row redraws with NO fresh render from outside — the state flag
    // this fix adds is what makes that happen. `fakeDueLabel()`'s own
    // `label()` answers `said:${value}` — see `schedule/__tests__/seam.ts`.
    await waitFor(() => expect(screen.getByTestId('mine-row-cell-due-1').textContent).toBe('said:2026-09-05'));
  });

  it('falls back to the raw Y-m-d, never throwing, when the module resolves undefined — a blocked or 404d chunk', async () => {
    loadDueLabel.mockResolvedValue(undefined);

    draw({ listGroups: oneGroup([1]), tasks: [task({ id: 1, dueDate: '2026-09-05' })] }, ALL_COLUMNS);

    await waitFor(() => expect(loadDueLabel).toHaveBeenCalled());
    expect(screen.getByTestId('mine-row-cell-due-1').textContent).toBe('2026-09-05');
  });
});

describe('the due cells own title — the raw Y-m-d, not a d/m/Y reformat', () => {
  it("matches date-field.blade.php:87's own read-only title exactly — the SAME string dueDate already is, never toDMY()'d", () => {
    draw({ listGroups: oneGroup([1]), tasks: [task({ id: 1, dueDate: '2026-08-01' })] }, ALL_COLUMNS);

    const cell = screen.getByTestId('mine-row-cell-due-1');

    expect(cell.querySelector('[title="2026-08-01"]')).toBeTruthy();
    expect(cell.querySelector('[title="01/08/2026"]')).toBeNull();
  });
});

function fieldDefinition(overrides: Partial<MineFieldDefinition> = {}): MineFieldDefinition {
  return {
    id: 3,
    tenant_id: 1,
    space_id: 900,
    name: 'Approved?',
    client_token: null,
    type: 'checkbox',
    template_key: null,
    options: null,
    rank: '1',
    created_by: null,
    created_at: null,
    updated_at: null,
    ...overrides,
  };
}

const FIELD_COLUMN: MineColumn = {
  key: 'field.3',
  label: 'Approved?',
  class: 'tasks-field-col',
  cellClass: 'tasks-field-cell',
  hidden: false,
  locked: false,
  sortable: false,
  groupable: false,
  sort: null,
};

describe('a checkbox custom field — finding 3: the raw 0/1 swapped for Yes/No, TaskFieldService::display()s own rule', () => {
  it('formats date answers against the reader day and keeps colour lookup on the raw value', async () => {
    const seen: Date[] = [];
    loadDueLabel.mockResolvedValue({
      ...fakeDueLabel(),
      label: (_value: string, _t: unknown, today: Date) => { seen.push(today); return 'Tomorrow'; },
    });
    draw({
      readerNow: '2026-09-10T23:30:00-10:00',
      listGroups: oneGroup([1]), tasks: [task({ id: 1 })],
      fields: [fieldDefinition({ type: 'date' })],
      fieldValues: { '1': { '3': '2026-09-11' } },
      colourMap: { '3': { name: 'Date', colors: { '2026-09-11': '#ff0000' } } },
    }, [NAME_COLUMN, FIELD_COLUMN]);
    await waitFor(() => expect(screen.getByTestId('mine-row-cell-field.3-1').textContent).toBe('Tomorrow'));
    expect(seen.at(-1)?.getDate()).toBe(10);
    expect(screen.getByTestId('mine-row-cell-field.3-1').innerHTML).toContain('rgb(255, 0, 0)');
  });

  it('prints field_yes for a checked answer, never the raw 1', () => {
    draw(
      {
        listGroups: oneGroup([1]),
        tasks: [task({ id: 1 })],
        fields: [fieldDefinition()],
        fieldValues: { '1': { '3': '1' } },
      },
      [NAME_COLUMN, FIELD_COLUMN]
    );

    expect(screen.getByTestId('mine-row-cell-field.3-1').textContent).toBe('field_yes');
  });

  it('prints field_no for an unchecked (or any other non-empty) answer, never the raw 0', () => {
    draw(
      {
        listGroups: oneGroup([1]),
        tasks: [task({ id: 1 })],
        fields: [fieldDefinition()],
        fieldValues: { '1': { '3': '0' } },
      },
      [NAME_COLUMN, FIELD_COLUMN]
    );

    expect(screen.getByTestId('mine-row-cell-field.3-1').textContent).toBe('field_no');
  });

  it('draws nothing when the field has no answer at all — never field_no standing in for "never answered"', () => {
    draw(
      {
        listGroups: oneGroup([1]),
        tasks: [task({ id: 1 })],
        fields: [fieldDefinition()],
        fieldValues: [],
      },
      [NAME_COLUMN, FIELD_COLUMN]
    );

    expect(screen.getByTestId('mine-row-cell-field.3-1').textContent).toBe('');
  });

  it("leaves a text/number/select field's raw value untouched — the swap is checkbox-only", () => {
    draw(
      {
        listGroups: oneGroup([1]),
        tasks: [task({ id: 1 })],
        fields: [fieldDefinition({ type: 'select' })],
        fieldValues: { '1': { '3': 'In progress' } },
      },
      [NAME_COLUMN, FIELD_COLUMN]
    );

    expect(screen.getByTestId('mine-row-cell-field.3-1').textContent).toBe('In progress');
  });
});

describe("the static section-pick chip — finding 8: sectionNames is a SUPERSET of sections, resolved by id, never read from the reader's own sections catalogue", () => {
  it("resolves a row's own board section from sectionNames even when that board is not the readers own (sections stays empty)", () => {
    draw({
      listGroups: oneGroup([1]),
      tasks: [task({ id: 1, spaceId: 12, sectionId: 55 })],
      sections: [],
      sectionNames: { '55': 'Marketing pipeline > In review' },
    });

    const glyph = screen.getByTestId('mine-row-section-pick-1');

    expect(glyph.getAttribute('title')).toBe('Marketing pipeline > In review');
  });

  it('is absent when the row carries no sectionId at all', () => {
    draw({ listGroups: oneGroup([1]), tasks: [task({ id: 1 })], sectionNames: { '55': 'Somewhere' } });

    expect(screen.queryByTestId('mine-row-section-pick-1')).toBeNull();
  });

  it("is absent when the row's own sectionId is not in sectionNames — should not happen, per that types own docblock, but never crashes over it", () => {
    draw({ listGroups: oneGroup([1]), tasks: [task({ id: 1, sectionId: 999 })], sectionNames: {} });

    expect(screen.queryByTestId('mine-row-section-pick-1')).toBeNull();
  });
});

describe("canEdit — per row, never a page-wide fallback (finding 12's own wiring, the row-drawing rule itself is MineListRow.test.tsx's)", () => {
  it('passes a true canEdit through for a row the reader may write to — a real (inert) checkbox, never the static circle-check', () => {
    draw({ listGroups: oneGroup([1]), tasks: [task({ id: 1, canEdit: true, done: true })] });

    expect(screen.getByTestId('mine-row-checkbox-1')).toBeTruthy();
  });

  it('passes a false (omitted) canEdit through for a colleagues row — the static circle-check when done, never a checkbox', () => {
    draw({ listGroups: oneGroup([1]), tasks: [task({ id: 1, done: true })] });

    expect(screen.queryByTestId('mine-row-checkbox-1')).toBeNull();
    expect(screen.getByTestId('icon:fas fa-circle-check')).toBeTruthy();
  });

  it('threads the SAME per-row fact onto a folded child', () => {
    draw({
      listGroups: oneGroup([1]),
      tasks: [task({ id: 1 })],
      subtasksByParent: { '1': [2] },
      subtasks: { '2': task({ id: 2, canEdit: true, done: true }) },
    });

    fireEvent.click(screen.getByTestId('mine-row-twisty-1'));
    expect(screen.getByTestId('mine-row-child-checkbox-2')).toBeTruthy();
  });
});

/**
 * ⚠️ REWRITTEN — G3, AS SETTLED WITH THE USER, and the note is no longer the
 * server's sentence at all.
 *
 * Three states, one rule, and both views now answer it identically:
 *
 *   hasMore + a cursor   → the "Load more tasks" control, NO note.
 *   hasMore, NO cursor   → the DISPLAY CAP. No control (`canFetchMore`
 *                          requires a cursor), and the NOTE — the one state
 *                          where rows exist that no amount of pressing can
 *                          reach, so "narrow the list" is the reader's only
 *                          route and has to be visible.
 *   hasMore false        → neither. Nothing is truncated, and the sentence
 *                          that used to surface here was page 1's, kept by
 *                          Inertia because `truncatedNote` is `MineScreen`
 *                          chrome outside `MineWire::fetchMoreOnly()`.
 *
 * ⚠️ AND THE SENTENCE IS `app.js.tasks_truncated`, COMPOSED IN THE HOST off
 * the rows actually on screen — never `page.truncatedNote`, whose number is
 * this response's `ownSummary.count + assignedSummary.count` and therefore
 * page 1's for the life of the page. The fixtures below keep sending a
 * `truncatedNote` string precisely so that a host reading it again would be
 * caught: nothing here ever asserts that string.
 *
 * ⚠️ `PijuT` IS STUBBED WITH THE REAL ENGLISH SENTENCE for this block. The
 * suite-wide stub is the identity function, which would make every assertion
 * below read `tasks_truncated` — the key, not the copy — and a test that
 * asserts a key name proves only that a key was passed. Substituting
 * `:count` here is what makes "the number is the rows on screen" assertable
 * at all, and it is the same thing `stubWipLabels()` does further down.
 */
describe('the truncation note — the three paging states, as G3 settles them', () => {
  /** `lang/en/app.php`'s own `js.tasks_truncated`, with `:count` substituted the way `PijuT` does it. */
  function stubTruncationCopy(): void {
    (window as unknown as Record<string, unknown>).PijuT = (key: string, params?: Record<string, string | number>) => {
      if (key === 'tasks_truncated') {
        return `Showing the first ${params?.count ?? ':count'} tasks. Narrow the list with a filter or a search to see the rest.`;
      }

      return key;
    };
  }

  function drawNote(overrides: Partial<MineListProps>, note: string | null = 'Showing the first 999 tasks') {
    stubTruncationCopy();

    return render(
      <TestListHost
        page={{
          ...basePage({ tasks: [task({ id: 1 })], listGroups: oneGroup([1]), ...overrides }),
          columns: COLUMNS,
          emptyText: 'no_tasks',
          truncatedNote: note,
        }}
        icon={icon}
      />
    );
  }

  it('offers the control and draws no note while a cursor can still reach more', () => {
    drawNote({ hasMore: true, cursor: 'xyz', truncated: false });

    // `window.PijuT` is stubbed per-block here, so the control's own label is
    // still the bare key — which is what proves it reads `t('fetch_more')`.
    expect(screen.getByTestId('mine-list-fetch-more').textContent).toContain('fetch_more');

    // If this regresses: the reader is told once that the list is cut and
    // once that they can do something about it, as two unrelated notices.
    expect(screen.queryByTestId('mine-list-truncated')).toBeNull();
  });

  it('draws the note at the display cap, where nothing can be fetched', () => {
    drawNote({ hasMore: true, cursor: null, truncated: true });

    // `truncated` — `hasMore` with no cursor. If this regresses, the reader
    // who is genuinely at the end of what paging can reach is told nothing at
    // all, which is the regression finding 1 was written against.
    expect(screen.getByTestId('mine-list-truncated').textContent).toContain('Narrow the list with a filter or a search');
    expect(screen.queryByTestId('mine-list-fetch-more')).toBeNull();
  });

  it('counts the ROWS ON SCREEN in that sentence, never the server’s own stale number', () => {
    drawNote({
      hasMore: true,
      cursor: null,
      truncated: true,
      tasks: [task({ id: 1 }), task({ id: 2 })],
      assignedGroup: { tasks: [task({ id: 3 })] },
      listGroups: oneGroup([1, 2]),
    }, 'Showing the first 999 tasks. Narrow the list with a filter or a search to see the rest.');

    // Three rows are loaded — two own, one assigned. The wire's own sentence
    // says 999 and is deliberately still on the fixture: if this reads 999,
    // the host has gone back to `page.truncatedNote` and the number will be
    // page 1's for the life of the page the moment anybody appends.
    expect(screen.getByTestId('mine-list-truncated').textContent).toContain('Showing the first 3 tasks');
  });

  it('draws neither when the response holds the whole matching set', () => {
    // `MineScreen::truncatedNote()` returns null the moment `hasMore` is
    // false, so this is the shape a complete response really has.
    drawNote({ hasMore: false, cursor: null, truncated: false }, null);

    expect(screen.queryByTestId('mine-list-truncated')).toBeNull();
    expect(screen.queryByTestId('mine-list-fetch-more')).toBeNull();
  });

  /**
   * ⚠️ THIS REPLACES A TEST THAT PINNED A DEFECT AS CORRECT BEHAVIOUR.
   *
   * What stood here asserted that a `hasMore: false, cursor: null` response
   * carrying a NON-NULL `truncatedNote` still drew the sentence, under the
   * banner "the host does not re-decide whether a reader is owed it". That
   * state is one `MineScreen::truncatedNote()` can never produce — it returns
   * `null` the moment `hasMore` is falsy — so the only way it is ever reached
   * is the staleness above, and the test therefore asserted the stale
   * sentence was right to draw.
   */
  it('draws NOTHING when a complete response still carries a sentence the server sent for page 1', () => {
    drawNote({ hasMore: false, cursor: null, truncated: false }, 'Showing the first 258 tasks. Narrow the list with a filter or a search to see the rest.');

    // If this regresses: "Narrow the list … to see the rest" sits under a
    // list that holds every matching row, advising the reader to filter away
    // rows they have already been given.
    expect(screen.queryByTestId('mine-list-truncated')).toBeNull();
  });
});

describe('stage 5b — the list’s fetch-more', () => {
  function drawPaged(overrides: Partial<MineListProps> = {}) {
    return render(
      <TestListHost
        page={{
          ...basePage({
            tasks: [task({ id: 1, title: 'Page one row' })],
            listGroups: oneGroup([1]),
            hasMore: true,
            cursor: 'after-258',
            fetchMoreOnly: LIST_FETCH_MORE_ONLY,
            ...overrides,
          }),
          columns: COLUMNS,
          emptyText: 'no_tasks',
          truncatedNote: 'Showing the first 258 tasks',
        }}
        icon={icon}
      />
    );
  }

  it('sends the cursor, the response’s own `only`, and this url — the container contract, point 2', () => {
    drawPaged();

    fireEvent.click(screen.getByTestId('mine-list-fetch-more'));

    expect(visit).toHaveBeenCalledTimes(1);

    const [url, sent] = visit.mock.calls[0] as [string, Record<string, unknown>];

    // The whole point of the batch: `redraw()` sends this SAME `only` list
    // with no `data`, and that is the only thing that tells the two apart on
    // the wire. If `data` ever goes missing here, fetch-more silently becomes
    // a redraw and the reader can never leave page 1.
    expect(url).toBe(window.location.href);
    expect(sent.data).toEqual({ cursor: 'after-258' });
    expect(sent.only).toEqual(LIST_FETCH_MORE_ONLY);
    expect(sent.preserveUrl).toBe(true);
    expect(sent.preserveScroll).toBe(true);
    expect(sent.preserveState).toBe(true);
  });

  it('draws page 2’s rows BENEATH page 1’s, not instead of them', () => {
    const { rerender } = drawPaged();

    expect(screen.getByTestId('mine-row-row-1')).toBeTruthy();

    fireEvent.click(screen.getByTestId('mine-list-fetch-more'));

    const second = {
      ...basePage({
        tasks: [task({ id: 2, title: 'Page two row' })],
        listGroups: oneGroup([2]),
        hasMore: false,
        cursor: null,
        fetchMoreOnly: LIST_FETCH_MORE_ONLY,
      }),
      columns: COLUMNS,
      emptyText: 'no_tasks',
      truncatedNote: 'Showing the first 258 tasks',
    };
    const sent = (visit.mock.calls[0] as [string, Record<string, unknown>])[1] as {
      onSuccess: (response: { props: unknown }) => void;
      onFinish: () => void;
    };

    // Inertia's own order: the props swap, then the visit's `onSuccess`.
    act(() => {
      rerender(<TestListHost page={second} icon={icon} />);
      sent.onSuccess({ props: second });
      sent.onFinish();
    });

    // If this regresses: the reader asks for more and the rows they were
    // reading are gone — the single defect this whole path exists to avoid.
    expect(screen.getByTestId('mine-row-row-1')).toBeTruthy();
    expect(screen.getByTestId('mine-row-row-2')).toBeTruthy();

    // ...and the offer is withdrawn the moment the cursor comes back null.
    expect(screen.queryByTestId('mine-list-fetch-more')).toBeNull();
  });

  it('refuses a second fetch while one is in flight', () => {
    drawPaged();

    fireEvent.click(screen.getByTestId('mine-list-fetch-more'));
    fireEvent.click(screen.getByTestId('mine-list-fetch-more'));

    // If this regresses: the same cursor is fetched twice and the same page
    // folded in twice.
    expect(visit).toHaveBeenCalledTimes(1);
  });

  it('is not drawn at all where the response holds everything', () => {
    drawPaged({ hasMore: false, cursor: null });

    expect(screen.queryByTestId('mine-list-fetch-more')).toBeNull();
  });

  /** The completing response, folded onto whatever is on screen. `truncatedNote` rides through unchanged because the fetch never asks for it. */
  function appendLastPage(
    rerender: (ui: React.ReactElement) => void,
    overrides: Partial<MineListProps> = {}
  ): void {
    const second = {
      ...basePage({
        tasks: [task({ id: 2, title: 'Page two row' })],
        listGroups: oneGroup([2]),
        hasMore: false,
        cursor: null,
        fetchMoreOnly: LIST_FETCH_MORE_ONLY,
        ...overrides,
      }),
      columns: COLUMNS,
      emptyText: 'no_tasks',
      truncatedNote: 'Showing the first 258 tasks',
    };
    const sent = (visit.mock.calls[0] as [string, Record<string, unknown>])[1] as {
      onSuccess: (response: { props: unknown }) => void;
      onFinish: () => void;
    };

    act(() => {
      rerender(<TestListHost page={second} icon={icon} />);
      sent.onSuccess({ props: second });
      sent.onFinish();
    });
  }

  /**
   * ⚠️ G1 — ASSERTED AS THE STATE THAT SURVIVES, NOT AS A TOKEN'S IDENTITY.
   * `tasks:task-completed` with `queued: true` is the OFFLINE tick:
   * `ListHost` mirrors it into `completionOverrides`, marks the row pending
   * and deliberately makes NO request (`if (detail?.queued)
   * markRowPending(id); else redraw()`). Nothing is coming back that could
   * settle it, so it must outlive anything that is not a genuine redraw.
   *
   * Before the fix this overlay was keyed on `[page.tasks,
   * page.assignedGroup.tasks, page.subtasks]` — three arrays the fetch-more
   * fold rebuilds — so pressing "Load more" un-ticked the row.
   */
  it('keeps an offline completion ticked across an append — the fold is not a redraw', () => {
    // ⚠️ `canEdit` ON THE ROW, or `MineListRow` draws the static circle-check
    // rather than a checkbox and there is no `aria-checked` to read at all —
    // see this file's own `canEdit` block.
    const { rerender } = drawPaged({ tasks: [task({ id: 1, title: 'Page one row', canEdit: true })] });

    act(() => {
      document.dispatchEvent(new CustomEvent('tasks:task-completed', { cancelable: true, detail: { id: '1', done: true, queued: true } }));
    });

    expect(screen.getByTestId('mine-row-checkbox-1').getAttribute('aria-checked')).toBe('true');
    expect(visit).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('mine-list-fetch-more'));
    appendLastPage(rerender);

    // If this regresses: the row un-ticks itself while its completion sits in
    // the outbox, and the reader is looking at a lie about their own write.
    expect(screen.getByTestId('mine-row-checkbox-1').getAttribute('aria-checked')).toBe('true');
  });

  /**
   * ⚠️ G2 — `wipLimitOverrides` IS THE SAME CLASS OF STATE AS THE ONE ABOVE.
   * `list-sections.js`'s own `paintLimit()` writes the badge from the
   * server's `body.limit` without a redraw, and `page.listGroups` carries the
   * OLD value until something reloads the page — so the map has to survive
   * anything that is not a genuine redraw. It was keyed on `page.listGroups`,
   * which the fold rebuilds lane by lane, so asking for more rows wiped a
   * limit the reader had just set and the badge went bare again.
   */
  it('keeps a just-painted WIP limit across an append — the fold settles nothing this reader wrote', async () => {
    // The suite-wide `PijuT` is identity and collapses every `wip_n` choice
    // onto one label; resolve the count so the menu item is pickable.
    (window as unknown as Record<string, unknown>).PijuT = (key: string, params?: Record<string, string | number>) => {
      if (key === 'wip_n') return `${params?.count ?? ':count'} at once`;
      if (key === 'wip_none') return 'No limit';

      return key;
    };
    answeringWrite({ success: true, limit: 2 });

    const section = (ids: number[]): MineListGroup[] => [
      { id: '10', name: 'To do', isReal: true, isDone: false, ids, total: ids.length },
    ];
    const { rerender } = drawPaged({
      grouping: { key: 'section' },
      tasks: [task({ id: 1, title: 'Page one row', canEdit: true })],
      listGroups: section([1]),
    });

    fireEvent.click(screen.getByTestId('mine-list-group-head-section-10-menu-button'));
    fireEvent.click(screen.getByTestId('mine-list-group-head-section-10-menu-item-wip'));
    fireEvent.click(screen.getByRole('menuitem', { name: '8 at once' }));

    // The SERVER's clamp, painted without a redraw — the state under test.
    await waitFor(() => {
      expect(screen.getByTestId('mine-list-group-head-section-10-count').textContent).toBe('1/2');
    });

    fireEvent.click(screen.getByTestId('mine-list-fetch-more'));
    appendLastPage(rerender, {
      grouping: { key: 'section' },
      tasks: [task({ id: 2, title: 'Page two row' })],
      listGroups: section([1, 2]),
    });

    // If this regresses the badge goes bare — "2" — and the menu looks dead,
    // with no request in flight that would ever put the number back.
    expect(screen.getByTestId('mine-list-group-head-section-10-count').textContent).toBe('2/2');
  });

  /**
   * ⚠️ THE OTHER HALF OF THE SAME RULE, AND `eb68f869`'s OWN CONCERN.
   * `mergeGroups()` takes page 2's fields for a group page 1 already held, so
   * an append really can carry a limit a teammate (or this reader's other
   * tab) changed in between. When it does, the local paint has to step aside
   * — on an append exactly as on a redraw.
   */
  it('drops the override when an append brings a DIFFERENT limit for that group — a teammate’s change still self-heals', async () => {
    (window as unknown as Record<string, unknown>).PijuT = (key: string, params?: Record<string, string | number>) => {
      if (key === 'wip_n') return `${params?.count ?? ':count'} at once`;
      if (key === 'wip_none') return 'No limit';

      return key;
    };
    answeringWrite({ success: true, limit: 2 });

    // ⚠️ `wipLimit?: number`, AND "NO LIMIT" IS AN ABSENT KEY — never `null`.
    // `MineWire` sets it in exactly two places (`:2375`, `:4139`), both
    // `$entry['wipLimit'] = (int) $section->wip_limit;` inside a conditional,
    // so the wire carries an int or carries nothing. `props.ts` declares
    // `wipLimit?: number` for that reason, and a fixture that widened it to
    // `number | null` would be describing a response the server cannot send —
    // the same shape the review has already caught twice in this file.
    const section = (ids: number[], wipLimit?: number): MineListGroup[] => [
      { id: '10', name: 'To do', isReal: true, isDone: false, ids, total: ids.length, ...(wipLimit === undefined ? {} : { wipLimit }) },
    ];
    const { rerender } = drawPaged({
      grouping: { key: 'section' },
      tasks: [task({ id: 1, title: 'Page one row', canEdit: true })],
      listGroups: section([1]),
    });

    fireEvent.click(screen.getByTestId('mine-list-group-head-section-10-menu-button'));
    fireEvent.click(screen.getByTestId('mine-list-group-head-section-10-menu-item-wip'));
    fireEvent.click(screen.getByRole('menuitem', { name: '8 at once' }));

    await waitFor(() => {
      expect(screen.getByTestId('mine-list-group-head-section-10-count').textContent).toBe('1/2');
    });

    fireEvent.click(screen.getByTestId('mine-list-fetch-more'));
    appendLastPage(rerender, {
      grouping: { key: 'section' },
      tasks: [task({ id: 2, title: 'Page two row' })],
      // Somebody else moved the limit to 5 while this reader was paging.
      listGroups: section([1, 2], 5),
    });

    // If this regresses the reader is shown their own 2 over a section the
    // server now limits at 5, for the life of the page — the exact masking
    // `eb68f869`'s reset was written to prevent.
    expect(screen.getByTestId('mine-list-group-head-section-10-count').textContent).toBe('2/5');
  });

  it('keeps the override when an append restates the SAME limit — a non-null one, not just an absent one', async () => {
    (window as unknown as Record<string, unknown>).PijuT = (key: string, params?: Record<string, string | number>) => {
      if (key === 'wip_n') return `${params?.count ?? ':count'} at once`;
      if (key === 'wip_none') return 'No limit';

      return key;
    };
    answeringWrite({ success: true, limit: 2 });

    const section = (ids: number[]): MineListGroup[] => [
      { id: '10', name: 'To do', isReal: true, isDone: false, ids, total: ids.length, wipLimit: 3 },
    ];
    const { rerender } = drawPaged({
      grouping: { key: 'section' },
      tasks: [task({ id: 1, title: 'Page one row', canEdit: true })],
      listGroups: section([1]),
    });

    expect(screen.getByTestId('mine-list-group-head-section-10-count').textContent).toBe('1/3');

    fireEvent.click(screen.getByTestId('mine-list-group-head-section-10-menu-button'));
    fireEvent.click(screen.getByTestId('mine-list-group-head-section-10-menu-item-wip'));
    fireEvent.click(screen.getByRole('menuitem', { name: '8 at once' }));

    await waitFor(() => {
      expect(screen.getByTestId('mine-list-group-head-section-10-count').textContent).toBe('1/2');
    });

    fireEvent.click(screen.getByTestId('mine-list-fetch-more'));
    // The server re-states 3 — the value the override was taken against —
    // because nobody has touched it. Nothing has been settled, so nothing is
    // discarded.
    appendLastPage(rerender, {
      grouping: { key: 'section' },
      tasks: [task({ id: 2, title: 'Page two row' })],
      listGroups: section([1, 2]),
    });

    expect(screen.getByTestId('mine-list-group-head-section-10-count').textContent).toBe('2/2');
  });

  /**
   * ⚠️ G4's OTHER HALF — the "Assigned to me" heading's own count.
   * `assignedSummary.total` is `$whole ? count(...) : null` and
   * `wholeSetInHand()` reads the INCOMING cursor, so it is null on the last
   * page of a sequence just as much as on the middle ones, and
   * `MineSectionHead` draws no badge at all against a null.
   */
  it('states the assigned arm’s exact count once the server says there is no further page', () => {
    const { rerender } = drawPaged({
      grouping: { key: 'section' },
      assignedGroup: { tasks: [task({ id: 7, title: 'Assigned one' })] },
      assignedSummary: { count: 1, total: null, label: 'Assigned to you' },
    });

    // Paged: the response does not know the arm's size, so no badge.
    expect(screen.queryByTestId('mine-list-group-head-assigned-count')).toBeNull();

    fireEvent.click(screen.getByTestId('mine-list-fetch-more'));
    appendLastPage(rerender, {
      grouping: { key: 'section' },
      assignedGroup: { tasks: [task({ id: 8, title: 'Assigned two' })] },
      assignedSummary: { count: 1, total: null, label: 'Assigned to you' },
    });

    // If this regresses: a reader who paged to the end of their own list is
    // shown a heading with no number over an arm that is, by then, complete.
    expect(screen.getByTestId('mine-list-group-head-assigned-count').textContent).toBe('2');
  });

  /**
   * ⚠️ G6 — THE STRUCTURAL GAP, AS ONE TEST. `MineWire::MERGED_KEYS` holds two
   * keys that are LISTS on the wire rather than id-keyed maps: `repeats`
   * (`number[]`) and `spaces` (`MineSpaceListItem[]`). No fixture in this file
   * ever named either in `only`, so no test ever folded them — and the list
   * reads `page.repeats` on every row it draws and `page.spaces` for the Task
   * visibility cell. Folded as dictionaries they become `{}`, and the failure
   * is not a wrong value but a `TypeError` thrown mid-render on the reader's
   * first press of "Load more".
   */
  it('folds the list-shaped merged dictionaries without destroying them — repeats and spaces survive an append', () => {
    const { rerender } = drawPaged({
      tasks: [task({ id: 1, title: 'Page one row', spaceId: 900 })],
      repeats: [1],
      spaces: [{ id: 900, name: "Marta's board", tenant_id: 1 }],
    });

    fireEvent.click(screen.getByTestId('mine-list-fetch-more'));
    appendLastPage(rerender, {
      tasks: [task({ id: 2, title: 'Page two row', spaceId: 901 })],
      listGroups: oneGroup([2]),
      repeats: [2],
      spaces: [{ id: 901, name: 'A board only page two names', tenant_id: 1 }],
    });

    // Page 1's row keeps the repeat page 1 declared and page 2's carries its
    // own; page 1's board still resolves to a name, which is precisely the
    // `completeSpaces()` case a replacement would break.
    expect(screen.getByTestId('mine-row-repeat-1')).toBeTruthy();
    expect(screen.getByTestId('mine-row-repeat-2')).toBeTruthy();
    expect(screen.getByTestId('mine-list').textContent).toContain("Marta's board");
    expect(screen.getByTestId('mine-list').textContent).toContain('A board only page two names');
  });
});

describe('stage 2b — resolveEditing() builds a row’s own write side', () => {
  const FIELD_COLUMNS: MineColumn[] = [
    NAME_COLUMN,
    { key: 'label', label: 'Labels', class: '', cellClass: '', hidden: false, locked: false, sortable: true, groupable: true, sort: null },
    { key: 'assignee', label: 'Assignee', class: '', cellClass: '', hidden: false, locked: false, sortable: true, groupable: true, sort: null },
    { key: 'priority', label: 'Priority', class: '', cellClass: '', hidden: false, locked: false, sortable: true, groupable: false, sort: null },
    { key: 'field.9', label: 'Stage', class: '', cellClass: '', hidden: false, locked: false, sortable: false, groupable: true, sort: null },
  ];

  const FIELD_DEFINITION: MineFieldDefinition = {
    id: 9,
    tenant_id: 1,
    space_id: 900,
    name: 'Stage',
    client_token: null,
    type: 'text',
    template_key: 'stage',
    options: null,
    rank: 'a',
    created_by: null,
    created_at: null,
    updated_at: null,
  };

  it('a row this reader may edit, on their OWN board, gets a live title, an assignee/priority/section picker and an editable field', () => {
    draw(
      {
        listGroups: oneGroup([1]),
        tasks: [task({ id: 1, spaceId: 900, canEdit: true, priority: 'high' })],
        pickerSpaceId: 900,
        sections: [{ id: 10, name: 'Backlog' }],
        assignable: [{ id: 5, name: 'Marta Reyes', initials: 'MR', avatar: null }],
        fields: [FIELD_DEFINITION],
        fieldValues: { '1': { '9': 'In progress' } },
      },
      FIELD_COLUMNS
    );

    expect(screen.getByTestId('mine-row-title-1').tagName).toBe('INPUT');
    expect(screen.getByTestId('mine-row-cell-assignee-1-picker')).toBeTruthy();
    expect(screen.getByTestId('mine-row-section-pick-1')).toBeTruthy();
    // `PijuT` is stubbed to the identity function in this file (see its own
    // header docblock) — the picker shows the KEY, not a translated word.
    expect(screen.getByTestId('mine-row-cell-priority-1-picker-control').textContent).toContain('priority_high');

    const field = screen.getByTestId('mine-row-cell-field.9-1-input') as HTMLInputElement;

    expect(field.value).toBe('In progress');
  });

  it('a row this reader may NOT edit draws every cell read-only, exactly as stage 1', () => {
    draw(
      {
        listGroups: oneGroup([1]),
        // `canEdit` OMITTED, never `false` — `MineTaskRow.canEdit?: true`'s
        // own omitted-on-false convention (`props.ts`).
        tasks: [task({ id: 1, spaceId: 900 })],
        pickerSpaceId: 900,
        assignable: [{ id: 5, name: 'Marta Reyes', initials: 'MR', avatar: null }],
      },
      FIELD_COLUMNS
    );

    expect(screen.getByTestId('mine-row-title-1').tagName).not.toBe('INPUT');
    expect(screen.queryByTestId('mine-row-cell-assignee-1-picker')).toBeNull();
  });

  it('DEFECT GUARD — a field id belongs to ONE board: an editable row from a DIFFERENT board draws its own fields read-only, never a control that would always be refused (list-row.blade.php:789’s own `$canEdit && $ownsPickers` gate)', () => {
    draw(
      {
        listGroups: oneGroup([1]),
        // The row is editable and IS assigned to this field's answer, but its
        // OWN board (5) is not the page's own pickerSpaceId (900) — the
        // board `field.9` belongs to.
        tasks: [task({ id: 1, spaceId: 5, canEdit: true })],
        pickerSpaceId: 900,
        fields: [FIELD_DEFINITION],
        fieldValues: { '1': { '9': 'In progress' } },
      },
      FIELD_COLUMNS
    );

    // Still editable — title/priority/due belong to the TASK, not the board.
    expect(screen.getByTestId('mine-row-title-1').tagName).toBe('INPUT');
    // ⚠️ AND SO DOES THE ASSIGNEE — `list-row.blade.php:580` gates the
    // `<select>` on `$canEdit` alone; `$ownsPickers` decides only whether the
    // options are pre-filled or fetched. This assertion used to say
    // `toBeNull()`, which was the regression, not the rule.
    expect(screen.getByTestId('mine-row-cell-assignee-1-picker')).toBeTruthy();
    // ⚠️ AND THE SECTION PICKER IS DRAWN TOO NOW, which is the change this
    // batch makes: the sections on offer are the READER'S, and a place goes
    // to `mine_links` — `(user_id, task_id)`, no tenant — so a task on
    // somebody else's board can be filed into one of them. It is the one
    // cell that left `$ownsPickers`; the FIELD below stays behind, because a
    // field id really does belong to one board and a write naming this
    // page's would be refused.
    expect(screen.getByTestId('mine-row-section-pick-1-control')).toBeTruthy();
    expect(screen.queryByTestId('mine-row-cell-field.9-1-input')).toBeNull();
    expect(screen.getByTestId('mine-row-cell-field.9-1').textContent).toBe('In progress');
  });

  it('labels stay editable regardless of ownsPickers — label-cell.blade.php’s own rule, unlike assignee/section/fields', () => {
    draw(
      {
        listGroups: oneGroup([1]),
        tasks: [task({ id: 1, spaceId: 5, canEdit: true })],
        pickerSpaceId: 900,
      },
      FIELD_COLUMNS
    );

    expect(screen.getByTestId('mine-row-cell-label-1-menu')).toBeTruthy();
  });

  // ⚠️ THE READER'S OWN VOCABULARY IS NOT FILTERED BY BOARD, UNLIKE THE ONE
  // BELOW. A personal label belongs to the person; putting one on a task that
  // lives in somebody else's workspace is exactly what `mine_label_task` is
  // for — dev-docs/2026-09-13-pijuapp-my-tasks-belongs-to-the-person.md §8.
  it('offers the reader’s own labels on a row from ANOTHER board, and posts the two sets to their own endpoints', async () => {
    const fetching = answeringWrite({ success: true });

    draw(
      {
        listGroups: oneGroup([1]),
        tasks: [task({ id: 1, spaceId: 5, canEdit: true, labelIds: [3], mineLabelIds: [] })],
        pickerSpaceId: 900,
        labels: [
          { id: 3, name: "This row's own board", space_id: 5, color: null, tenant_id: 1, client_token: null, created_at: null, created_by: null },
        ],
        mineLabels: [{ id: 90, name: 'Errands', space_id: 900, color: '#7c5cff', tenant_id: 1, client_token: null, created_at: null, created_by: null }],
      },
      FIELD_COLUMNS
    );

    fireEvent.click(screen.getByTestId('mine-row-cell-label-1-menu-trigger'));
    fireEvent.click(screen.getByTestId('mine-row-cell-label-1-menu-option-90'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(2));

    const sent = new Map(
      (fetching.mock.calls as unknown as [string, RequestInit][]).map(([url, init]) => [url, JSON.parse(String(init.body))])
    );

    expect(sent.get('/items/1/labels')).toEqual({ label_ids: [3] });
    expect(sent.get('/mine/items/1/labels')).toEqual({ mine_label_ids: [90] });

    vi.unstubAllGlobals();
  });

  it('draws a row’s own personal labels as chips, resolved against page.mineLabels rather than page.labels', () => {
    draw(
      {
        listGroups: oneGroup([1]),
        tasks: [task({ id: 1, spaceId: 5, mineLabelIds: [90] })],
        pickerSpaceId: 900,
        mineLabels: [{ id: 90, name: 'Errands', space_id: 900, color: '#7c5cff', tenant_id: 1, client_token: null, created_at: null, created_by: null }],
      },
      FIELD_COLUMNS
    );

    expect(screen.getByTestId('mine-row-cell-label-1').textContent).toContain('Errands');
  });

  it('a row’s label menu is scoped to its OWN board — space_id === null || space_id === row.spaceId, never the page’s filter-panel vocabulary', () => {
    draw(
      {
        listGroups: oneGroup([1]),
        tasks: [task({ id: 1, spaceId: 5, canEdit: true })],
        pickerSpaceId: 900,
        labels: [
          { id: 1, name: 'Org-wide', space_id: null, color: null, tenant_id: 1, client_token: null, created_at: null, created_by: null },
          { id: 2, name: "Reader's own board", space_id: 900, color: null, tenant_id: 1, client_token: null, created_at: null, created_by: null },
          { id: 3, name: "This row's own board", space_id: 5, color: null, tenant_id: 1, client_token: null, created_at: null, created_by: null },
        ],
      },
      FIELD_COLUMNS
    );

    fireEvent.click(screen.getByTestId('mine-row-cell-label-1-menu-trigger'));

    expect(screen.getByTestId('mine-row-cell-label-1-menu-option-1')).toBeTruthy();
    expect(screen.getByTestId('mine-row-cell-label-1-menu-option-3')).toBeTruthy();
    expect(screen.queryByTestId('mine-row-cell-label-1-menu-option-2')).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// THE SEVEN PARITY REGRESSIONS — the container's half. Every request body,
// every `only:` list and every storage key is asserted, never merely that a
// call happened.
// ─────────────────────────────────────────────────────────────────────────

const EDIT_COLUMNS: MineColumn[] = [
  NAME_COLUMN,
  { key: 'assignee', label: 'Assignee', class: '', cellClass: '', hidden: false, locked: false, sortable: true, groupable: true, sort: null },
  { key: 'due', label: 'Due', class: '', cellClass: '', hidden: false, locked: false, sortable: true, groupable: false, sort: null },
  { key: 'priority', label: 'Priority', class: '', cellClass: '', hidden: false, locked: false, sortable: true, groupable: false, sort: null },
];

/** An editable row on the reader's own board — the shape every block below starts from. */
function editablePage(overrides: Partial<MineListProps> = {}): Partial<MineListProps> {
  return {
    listGroups: oneGroup([1]),
    tasks: [task({ id: 1, spaceId: 900, canEdit: true })],
    pickerSpaceId: 900,
    assignable: [{ id: 5, name: 'Marta Reyes', initials: 'MR', avatar: null }],
    fetchMoreOnly: ['tasks', 'listGroups', 'cursor'],
    ...overrides,
  };
}

/** Rename the one row's title box and blur it. */
async function renameRow(next: string): Promise<void> {
  const field = screen.getByTestId('mine-row-title-1');

  fireEvent.change(field, { target: { value: next } });
  fireEvent.blur(field);

  await waitFor(() => expect((field as HTMLInputElement).value).toBe(next));
}

function answeringWrite(body: unknown, status = 200): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(async () =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  );

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

describe('1 — a queued write marks the row, and the queue emptying takes the mark off', () => {
  it('draws `.is-outbox-pending`’s dashed outline the moment a write is held, and asks TasksOffline to mark the twins', async () => {
    const markPendingTask = vi.fn();

    vi.stubGlobal('TasksOffline', { markPendingTask });
    answeringWrite({ success: true, queued: true }, 202);
    draw(editablePage(), EDIT_COLUMNS);

    await renameRow('Held on this laptop');

    await waitFor(() => expect(screen.getByTestId('mine-row-row-1').style.outlineStyle).toBe('dashed'));
    expect(markPendingTask).toHaveBeenCalledWith(1);

    vi.unstubAllGlobals();
  });

  it('clears every marker at once on `sentient:outbox-changed` with an empty queue — web/offline/offline.ts:1898’s own rule', async () => {
    answeringWrite({ success: true, queued: true }, 202);
    draw(editablePage(), EDIT_COLUMNS);

    await renameRow('Held on this laptop');
    await waitFor(() => expect(screen.getByTestId('mine-row-row-1').style.outlineStyle).toBe('dashed'));

    fireEvent(document, new CustomEvent('sentient:outbox-changed', { detail: { pending: 0, parked: false, dead: [] } }));

    await waitFor(() => expect(screen.getByTestId('mine-row-row-1').style.outlineStyle).toBe(''));

    vi.unstubAllGlobals();
  });

  it('keeps the marker while the queue still holds something', async () => {
    answeringWrite({ success: true, queued: true }, 202);
    draw(editablePage(), EDIT_COLUMNS);

    await renameRow('Held on this laptop');
    await waitFor(() => expect(screen.getByTestId('mine-row-row-1').style.outlineStyle).toBe('dashed'));

    fireEvent(document, new CustomEvent('sentient:outbox-changed', { detail: { pending: 2, parked: false, dead: [] } }));
    fireEvent(document, new CustomEvent('sentient:outbox-changed', { detail: { pending: 0, parked: true, dead: [] } }));

    expect(screen.getByTestId('mine-row-row-1').style.outlineStyle).toBe('dashed');

    vi.unstubAllGlobals();
  });
});

describe('2 — a row on another board is still reassignable', () => {
  const OTHER_BOARD = {
    listGroups: oneGroup([1]),
    tasks: [task({ id: 1, spaceId: 5, canEdit: true, assignedTo: 5 })],
    pickerSpaceId: 900,
    assignable: [{ id: 7, name: 'The reader', initials: 'TR', avatar: null }],
  };

  it('offers Unassigned and whoever holds it BEFORE the fetch — "a wrapper whose only option is the empty one would flash Unassigned over a task that is assigned"', () => {
    draw(OTHER_BOARD, EDIT_COLUMNS);

    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-1-picker-control'));

    expect(screen.getByTestId('mine-row-cell-assignee-1-picker-option-')).toBeTruthy();
    expect(screen.getByTestId('mine-row-cell-assignee-1-picker-option-5').textContent).toContain('Marta Reyes');
    // Never the READER's own board's list — that is `page.assignable`, which
    // belongs to board 900 and says nothing about board 5.
    expect(screen.queryByTestId('mine-row-cell-assignee-1-picker-option-7')).toBeNull();
  });

  it('asks GET /spaces/{space}/assignable for THAT row’s board the first time the menu opens, and folds the answer in', async () => {
    const fetching = vi.fn(async () =>
      new Response(JSON.stringify({ success: true, users: [{ id: 11, name: 'Ana Ruiz', initials: 'AR', avatar: null }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    vi.stubGlobal('fetch', fetching);
    draw(OTHER_BOARD, EDIT_COLUMNS);

    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-1-picker-control'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [url, init] = fetching.mock.calls[0] as unknown as [string, RequestInit];

    expect(url).toBe('/spaces/5/assignable?limit=10');
    expect(init.headers).toMatchObject({ Accept: 'application/json' });

    await waitFor(() => expect(screen.getByTestId('mine-row-cell-assignee-1-picker-option-11').textContent).toContain('Ana Ruiz'));
    // ⚠️ AND THE HOLDER SURVIVES A BOARD THAT NO LONGER OFFERS THEM —
    // `assignee-pick.js:406-420`: "somebody removed from a board still holds
    // the tasks they were given".
    expect(screen.getByTestId('mine-row-cell-assignee-1-picker-option-5')).toBeTruthy();

    vi.unstubAllGlobals();
  });

  it('asks ONCE PER BOARD, not once per row — assignee-pick.js:290’s own cache', async () => {
    const fetching = vi.fn(async () =>
      new Response(JSON.stringify({ success: true, users: [{ id: 11, name: 'Ana Ruiz', initials: 'AR', avatar: null }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    vi.stubGlobal('fetch', fetching);
    draw(
      {
        listGroups: oneGroup([1, 2]),
        tasks: [task({ id: 1, spaceId: 5, canEdit: true }), task({ id: 2, spaceId: 5, canEdit: true })],
        pickerSpaceId: 900,
      },
      EDIT_COLUMNS
    );

    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-1-picker-control'));
    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-2-picker-control'));

    await waitFor(() => expect(screen.getAllByTestId(/picker-option-11$/).length).toBeGreaterThan(0));
    expect(fetching).toHaveBeenCalledTimes(1);

    vi.unstubAllGlobals();
  });

  it('never asks for a row on the board the page already carries the people for', () => {
    const fetching = vi.fn();

    vi.stubGlobal('fetch', fetching);
    draw(editablePage(), EDIT_COLUMNS);

    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-1-picker-control'));

    expect(fetching).not.toHaveBeenCalled();
    expect(screen.getByTestId('mine-row-cell-assignee-1-picker-option-5').textContent).toContain('Marta Reyes');

    vi.unstubAllGlobals();
  });
});

describe('3 — a refusal reaches the reader as the server’s own sentence', () => {
  it('raises what the server said, through the flash store (the toast for a screen that does not reload)', async () => {
    const said = captureFlashes();

    answeringWrite({ success: false, error: 'Somebody else changed this.' }, 409);
    draw(editablePage(), EDIT_COLUMNS);

    await renameRow('A rename nobody may make');

    await waitFor(() => expect(said).toContainEqual({ message: 'Somebody else changed this.', status: 'danger' }));
    // ⚠️ NEVER QUEUED — `flashOnNextPage`/`queueFlashForNextLoad` writes the
    // sentence for the NEXT document load, and an inline save loads no
    // document.
    expect(queuedFlash()).toBeNull();
  });

  it('falls back to app.save_failed where the server said nothing at all — list-inline.js:737’s own `|| t(save_failed)`', async () => {
    const said = captureFlashes();

    answeringWrite({ success: false }, 500);
    draw(editablePage(), EDIT_COLUMNS);

    await renameRow('A rename the server drops');

    await waitFor(() => expect(said).toContainEqual({ message: 'save_failed', status: 'danger' }));
  });
});

describe('4 — a pasted address in a title', () => {
  /** `window.TasksLinkTitle`, stubbed to the two members `ListHost` reaches for. */
  function linkTitleStub(found: { url: string; title: string; host: string } | null, held = true) {
    const handlePaste = vi.fn(
      (input: HTMLInputElement, _event: ClipboardEvent, hooks: { pending?: (url: string) => void; settled?: (found: unknown, held: boolean) => void }) => {
        hooks.pending?.('https://example.org/a');

        if (found !== null && held) input.value = found.title;

        hooks.settled?.(found, held);
      }
    );
    const pendingGlyph = vi.fn();

    vi.stubGlobal('TasksLinkTitle', { handlePaste, pendingGlyph });

    return { handlePaste, pendingGlyph };
  }

  it('posts {title, source_url} with NO base and NO X-Offline-Queue, and paints the glyph from the STORED address', async () => {
    linkTitleStub({ url: 'https://example.org/a', title: 'Example — a page', host: 'example.org' });

    const fetching = answeringWrite({ success: true, source_url: 'https://example.org/a?utm=stripped' });

    draw(editablePage({ tasks: [task({ id: 1, spaceId: 900, canEdit: true, title: 'The old name' })] }), EDIT_COLUMNS);

    // Read-only at rest: a paste lands only while renaming.
    fireEvent.keyDown(screen.getByTestId('mine-row-title-1'), { key: 'F2' });
    fireEvent.paste(screen.getByTestId('mine-row-title-1'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/items/1/update');
    expect(JSON.parse(String(init.body))).toEqual({ title: 'Example — a page', source_url: 'https://example.org/a' });
    expect(init.headers).not.toHaveProperty('X-Offline-Queue');

    await waitFor(() =>
      expect(screen.getByTestId('mine-row-source-1').querySelector('a')?.getAttribute('href')).toBe(
        'https://example.org/a?utm=stripped'
      )
    );

    vi.unstubAllGlobals();
  });

  it('writes NOTHING when the reader typed over the address while the lookup was in flight — `held` false', async () => {
    linkTitleStub({ url: 'https://example.org/a', title: 'Example — a page', host: 'example.org' }, false);

    const fetching = answeringWrite({ success: true });

    draw(editablePage(), EDIT_COLUMNS);

    // Read-only at rest: a paste lands only while renaming.
    fireEvent.keyDown(screen.getByTestId('mine-row-title-1'), { key: 'F2' });
    fireEvent.paste(screen.getByTestId('mine-row-title-1'));

    await waitFor(() => expect(screen.getByTestId('mine-row-title-1')).toBeTruthy());
    expect(fetching).not.toHaveBeenCalled();
    expect(screen.queryByTestId('mine-row-source-1')).toBeNull();

    vi.unstubAllGlobals();
  });

  it('still records the ADDRESS when the lookup found no name — `settled`, not `swapped`', async () => {
    linkTitleStub(null);

    const fetching = answeringWrite({ success: true, source_url: 'https://example.org/a' });

    draw(editablePage({ tasks: [task({ id: 1, spaceId: 900, canEdit: true, title: 'The old name' })] }), EDIT_COLUMNS);

    // Read-only at rest: a paste lands only while renaming.
    fireEvent.keyDown(screen.getByTestId('mine-row-title-1'), { key: 'F2' });
    fireEvent.paste(screen.getByTestId('mine-row-title-1'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({ title: 'The old name', source_url: 'https://example.org/a' });

    vi.unstubAllGlobals();
  });

  it('does nothing on a page whose link-title module never loaded — never a thrown call', async () => {
    const fetching = answeringWrite({ success: true });

    draw(editablePage(), EDIT_COLUMNS);

    // Read-only at rest: a paste lands only while renaming.
    fireEvent.keyDown(screen.getByTestId('mine-row-title-1'), { key: 'F2' });
    fireEvent.paste(screen.getByTestId('mine-row-title-1'));

    await waitFor(() => expect(screen.getByTestId('mine-row-title-1')).toBeTruthy());
    expect(fetching).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it('does nothing on a document served by a deploy whose link-title module predates `handlePaste` — the same case, one member down', async () => {
    vi.stubGlobal('TasksLinkTitle', { pendingGlyph: vi.fn() });

    const fetching = answeringWrite({ success: true });

    draw(editablePage(), EDIT_COLUMNS);

    // Read-only at rest: a paste lands only while renaming.
    fireEvent.keyDown(screen.getByTestId('mine-row-title-1'), { key: 'F2' });
    fireEvent.paste(screen.getByTestId('mine-row-title-1'));

    await waitFor(() => expect(screen.getByTestId('mine-row-title-1')).toBeTruthy());
    expect(fetching).not.toHaveBeenCalled();

    // And the box is still an ordinary box: the paste stays a paste and the
    // blur that follows saves the title the ordinary way.
    await renameRow('Typed, not pasted');
    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    vi.unstubAllGlobals();
  });
});

describe('5 and 6 — re-placing a row the server, not the browser, has to order', () => {
  const VISIT_OPTIONS = {
    only: ['tasks', 'listGroups', 'cursor'],
    preserveUrl: true,
    preserveScroll: true,
    preserveState: true,
  };

  it('asks for the list again when the edited field IS the sort — router.visit with only/preserveUrl/preserveScroll/preserveState, and NEVER router.reload', async () => {
    answeringWrite({ success: true });
    draw(editablePage({ sort: { key: 'title', direction: 'asc', sorts: [] } }), EDIT_COLUMNS);

    await renameRow('Aardvark');

    await waitFor(() => expect(visit).toHaveBeenCalledTimes(1));
    expect(visit).toHaveBeenCalledWith(window.location.href, VISIT_OPTIONS);

    vi.unstubAllGlobals();
  });

  it('asks when the field is a TIE-BREAKER, not only the primary order', async () => {
    answeringWrite({ success: true });
    draw(
      editablePage({ sort: { key: 'manual', direction: 'asc', sorts: [{ key: 'manual', direction: 'asc' }, { key: 'title', direction: 'asc' }] } }),
      EDIT_COLUMNS
    );

    await renameRow('Aardvark');

    await waitFor(() => expect(visit).toHaveBeenCalledTimes(1));

    vi.unstubAllGlobals();
  });

  it('asks when the field is the GROUPING', async () => {
    answeringWrite({ success: true });
    draw(editablePage({ sort: SORT, grouping: { key: 'assignee' } }), EDIT_COLUMNS);

    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-1-picker-control'));
    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-1-picker-option-5'));

    await waitFor(() => expect(visit).toHaveBeenCalledTimes(1));

    vi.unstubAllGlobals();
  });

  it('does NOT ask when nobody is sorting or grouping by what changed — an edit must not cost a round trip for nothing', async () => {
    answeringWrite({ success: true });
    draw(editablePage({ sort: { key: 'manual', direction: 'asc', sorts: [] }, grouping: { key: 'section' } }), EDIT_COLUMNS);

    await renameRow('Aardvark');

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(visit).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it('6 — a SECTION move redraws while the headings ARE the sections', async () => {
    answeringWrite({ success: true, completed: false });
    draw(
      editablePage({ grouping: { key: 'section' }, sections: [{ id: 10, name: 'Backlog' }] }),
      EDIT_COLUMNS
    );

    fireEvent.click(screen.getByTestId('mine-row-section-pick-1-control'));
    fireEvent.click(screen.getByTestId('mine-row-section-pick-1-option-10'));

    await waitFor(() => expect(visit).toHaveBeenCalledTimes(1));
    expect(visit).toHaveBeenCalledWith(window.location.href, VISIT_OPTIONS);

    vi.unstubAllGlobals();
  });

  // ⚠️ THE WHOLE POINT OF THE NEW ENDPOINT, ASSERTED END TO END. The row
  // lives on board 5 and the page arranges board 900; `space_links` is
  // composite-FK'd to `(task_id, tenant_id)` and could not hold that place at
  // all, so the picker used to be read-only here. `mine_links` is keyed on
  // `(user_id, task_id)` — dev-docs/2026-09-13-pijuapp-one-my-tasks.md §6.2.
  it('6 — a row on ANOTHER board is placed into one of the reader’s own sections, through the person-scoped endpoint', async () => {
    const fetching = answeringWrite({ success: true, completed: false });

    draw(
      editablePage({
        tasks: [task({ id: 1, spaceId: 5, canEdit: true })],
        grouping: { key: 'section' },
        sections: [{ id: 10, name: 'Backlog' }],
      }),
      EDIT_COLUMNS
    );

    fireEvent.click(screen.getByTestId('mine-row-section-pick-1-control'));
    fireEvent.click(screen.getByTestId('mine-row-section-pick-1-option-10'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [url, init] = fetching.mock.calls[0] as unknown as [string, RequestInit];

    expect(url).toBe('/mine/items/1/place');
    expect(JSON.parse(String(init.body))).toEqual({ section_id: 10, at: 'end' });

    vi.unstubAllGlobals();
  });

  // ⚠️ THE SAME PICKER ON A BOARD IS THE OPPOSITE WRITE, AND ONE OF THE TWO
  // WAYS IT FAILS IS SILENT. `MineVocabulary::place()` validates `section_id`
  // against the reader's PERSONAL board, so a board's own section 422s — and
  // the unsectioned bucket (`section_id: null`) passes, writing a personal row
  // nobody else on the board can see. `space_id` is asserted too: without it
  // the server reorders the task's HOME board and answers 200.
  it('6 — on a BOARD the same picker writes /items/{id}/move, naming the board', async () => {
    const fetching = answeringWrite({ success: true, completed: false });

    drawOnBoard(
      editablePage({
        tasks: [task({ id: 1, spaceId: 900, canEdit: true })],
        grouping: { key: 'section' },
        sections: [{ id: 10, name: 'Backlog' }],
      }),
      EDIT_COLUMNS
    );

    fireEvent.click(screen.getByTestId('mine-row-section-pick-1-control'));
    fireEvent.click(screen.getByTestId('mine-row-section-pick-1-option-10'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [url, init] = fetching.mock.calls[0] as unknown as [string, RequestInit];

    expect(url).toBe('/items/1/move');
    expect(JSON.parse(String(init.body))).toEqual({ section_id: 10, at: 'end', space_id: 900 });

    vi.unstubAllGlobals();
  });

  it('6 — and only FLASHES under any other grouping, exactly as list-inline.js:807 does', async () => {
    answeringWrite({ success: true, completed: false });
    draw(
      editablePage({ grouping: { key: 'assignee' }, sections: [{ id: 10, name: 'Backlog' }] }),
      EDIT_COLUMNS
    );

    fireEvent.click(screen.getByTestId('mine-row-section-pick-1-control'));
    fireEvent.click(screen.getByTestId('mine-row-section-pick-1-option-10'));

    await waitFor(() => expect(screen.getByTestId('mine-row-row-1')).toBeTruthy());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(visit).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it('6 — unless completion moved with it, under ANY grouping: "the counts in the headings … are all downstream of one bit"', async () => {
    answeringWrite({ success: true, completed: true });
    draw(
      editablePage({ grouping: { key: 'assignee' }, sections: [{ id: 10, name: 'Backlog' }] }),
      EDIT_COLUMNS
    );

    fireEvent.click(screen.getByTestId('mine-row-section-pick-1-control'));
    fireEvent.click(screen.getByTestId('mine-row-section-pick-1-option-10'));

    await waitFor(() => expect(visit).toHaveBeenCalledTimes(1));

    vi.unstubAllGlobals();
  });

  it('sends NO cursor — this is a redraw from the top, never the fetch-more append the same prop list is used for', async () => {
    answeringWrite({ success: true });
    draw(editablePage({ sort: { key: 'title', direction: 'asc', sorts: [] }, cursor: 'page-2-cursor' }), EDIT_COLUMNS);

    await renameRow('Aardvark');

    await waitFor(() => expect(visit).toHaveBeenCalledTimes(1));
    expect((visit.mock.calls[0] as [string, Record<string, unknown>])[1]).not.toHaveProperty('data');

    vi.unstubAllGlobals();
  });

  it('asks for the WHOLE page where the wire ships no fetchMoreOnly list — `only: []` would mean nothing at all', async () => {
    answeringWrite({ success: true });
    draw(editablePage({ sort: { key: 'title', direction: 'asc', sorts: [] }, fetchMoreOnly: [] }), EDIT_COLUMNS);

    await renameRow('Aardvark');

    await waitFor(() => expect(visit).toHaveBeenCalledTimes(1));
    expect((visit.mock.calls[0] as [string, Record<string, unknown>])[1]).not.toHaveProperty('only');

    vi.unstubAllGlobals();
  });
});

describe('7 — an expanded branch survives the row being unmounted', () => {
  const CHILD_PAGE = {
    listGroups: oneGroup([1]),
    tasks: [task({ id: 1, spaceId: 900 })],
    subtasksByParent: { '1': [100] },
    subtasks: { '100': task({ id: 100, spaceId: 900, title: 'A sub-task' }) },
    pickerSpaceId: 900,
  };

  it('seeds the open set from sessionStorage under Blade’s own key — `app.open.<pickerSpaceId>`', () => {
    window.sessionStorage.setItem('app.open.900', JSON.stringify(['1']));

    draw(CHILD_PAGE, COLUMNS);

    expect(screen.getByTestId('mine-row-children-1')).toBeTruthy();
  });

  it('writes the same key back on a toggle, as a JSON array of id STRINGS', () => {
    draw(CHILD_PAGE, COLUMNS);

    fireEvent.click(screen.getByTestId('mine-row-twisty-1'));

    expect(window.sessionStorage.getItem('app.open.900')).toBe('["1"]');

    fireEvent.click(screen.getByTestId('mine-row-twisty-1'));

    expect(window.sessionStorage.getItem('app.open.900')).toBe('[]');
  });

  it('REGRESSION — the branch comes back open after the row has been unmounted and drawn again, drawing the SAME rows it did before', () => {
    const first = draw(CHILD_PAGE, COLUMNS);

    fireEvent.click(screen.getByTestId('mine-row-twisty-1'));

    const before = screen.getByTestId('mine-row-children-1').querySelectorAll('[data-testid^="mine-row-child-row-"]').length;

    expect(before).toBe(1);

    // What windowing does to a row scrolled out of the band, and back. The
    // row's own MEASURED HEIGHT is what `WindowedMineList` holds for it, so a
    // branch that came back shut would make the list shorter than the height
    // table says — and `.tasks-pane` sets `overflow-anchor: none`
    // deliberately (`app-shell.css:102`), so the page jumps rather than
    // holding its place. Same subtree in, same subtree out.
    first.unmount();
    draw(CHILD_PAGE, COLUMNS);

    const after = screen.getByTestId('mine-row-children-1').querySelectorAll('[data-testid^="mine-row-child-row-"]').length;

    expect(after).toBe(before);
  });

  it('never grows a second copy of a branch already recorded — withBranch() filters first', () => {
    window.sessionStorage.setItem('app.open.900', JSON.stringify(['1', '1', '2']));

    draw(CHILD_PAGE, COLUMNS);

    fireEvent.click(screen.getByTestId('mine-row-twisty-1'));

    expect(window.sessionStorage.getItem('app.open.900')).toBe('["2"]');
  });

  it('reads a key another tab left in a shape this page cannot use as "nothing open", and still draws', () => {
    window.sessionStorage.setItem('app.open.900', '{"not":"an array"}');

    draw(CHILD_PAGE, COLUMNS);

    expect(screen.queryByTestId('mine-row-children-1')).toBeNull();
    expect(screen.getByTestId('mine-row-twisty-1')).toBeTruthy();
  });

  it('re-seeds when the reader switches workspace and this page starts arranging a different board', () => {
    window.sessionStorage.setItem('app.open.900', JSON.stringify(['1']));
    window.sessionStorage.setItem('app.open.42', JSON.stringify([]));

    const { rerender } = draw(CHILD_PAGE, COLUMNS);

    expect(screen.getByTestId('mine-row-children-1')).toBeTruthy();

    rerender(<TestListHost {...defaultProps({ ...CHILD_PAGE, pickerSpaceId: 42 }, COLUMNS)} />);

    expect(screen.queryByTestId('mine-row-children-1')).toBeNull();
  });

  it('degrades silently where storage is refused outright — private browsing, and nothing breaks', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    draw(CHILD_PAGE, COLUMNS);

    // The list draws, and the branch still opens — it simply will not survive
    // the next reload, which is exactly what `list-inline.js` promises.
    expect(screen.queryByTestId('mine-row-children-1')).toBeNull();

    fireEvent.click(screen.getByTestId('mine-row-twisty-1'));

    expect(screen.getByTestId('mine-row-children-1')).toBeTruthy();

    getItem.mockRestore();
    setItem.mockRestore();
  });

  it('keeps one open set PER BOARD — a different pickerSpaceId is a different key', () => {
    window.sessionStorage.setItem('app.open.900', JSON.stringify(['1']));

    draw({ ...CHILD_PAGE, pickerSpaceId: 42 }, COLUMNS);

    expect(screen.queryByTestId('mine-row-children-1')).toBeNull();
  });
});

describe('8 — the due date opens the product\u2019s own panel', () => {
  // ⚠️ THESE THREE USED TO PIN THE OPPOSITE, AND THE OPPOSITE WAS THE DEFECT.
  // They asserted a native `<input type="date">` behind the words, the words
  // being taken away on a press, and a day chosen in the browser's calendar
  // saving through `/items/{id}/update`. The Blade `/mine` did none of that:
  // `app-my-tasks-6.js:55-68` loaded `web/schedule/picker.ts` and `schedule-cell.js`,
  // and `schedule-cell.js:297` took the click on the DOCUMENT IN THE CAPTURE
  // PHASE and `preventDefault()`'d it, so `date-field.js:239`'s bubble handler
  // never ran and `showPicker()` was never reached. Proven in a browser against
  // the Blade page on 2026-09-10 — that page and both files are gone since
  // round 6, 2026-09-18. The native path is still real and still
  // tested — as `MineRowEditing.renderDateInput`, the PORTABLE fallback a
  // native host would take — but it is not what this container supplies.
  it('draws the words as the control, with no native date input anywhere behind them', () => {
    const { container } = draw(
      editablePage({ tasks: [task({ id: 1, spaceId: 900, canEdit: true, dueDate: '2026-09-15' })] }),
      EDIT_COLUMNS
    );

    const opener = screen.getByTestId('mine-row-cell-due-1-open');

    expect(opener.tagName).toBe('BUTTON');
    expect(opener.getAttribute('title')).toBe('2026-09-15');
    expect(container.querySelector('input[type="date"]')).toBeNull();
    // `MineDateCell`'s own wrapper — the node the panel is measured against.
    expect(container.querySelector('[data-date-host]')).not.toBeNull();
  });

  it('keeps the words in place when they are pressed \u2014 the panel is elsewhere on the page', () => {
    draw(editablePage({ tasks: [task({ id: 1, spaceId: 900, canEdit: true, dueDate: '2026-09-15' })] }), EDIT_COLUMNS);

    fireEvent.click(screen.getByTestId('mine-row-cell-due-1-open'));

    // ⚠️ NO `SchedulePickerHost` IN THIS TREE, WHICH IS ITSELF THE ASSERTION.
    // `useSchedulePicker()` answers `null` outside a provider and the press is
    // a no-op rather than a throw — the bargain every seam getter on these
    // screens already keeps for a chunk that is slow, blocked, or 404'd by a
    // deploy mid-session. The words must survive it either way: the old cell
    // unmounted them to make room for the input, and there is no input now.
    expect(screen.getByTestId('mine-row-cell-due-1-open')).toBeTruthy();
  });

  it('paints a LATE date brick, decided against readerNow’s own day — date-field.js:52-67’s overdue()', async () => {
    draw(
      editablePage({
        readerNow: '2026-09-09T10:00:00.000000Z',
        tasks: [task({ id: 1, spaceId: 900, canEdit: true, dueDate: '2026-08-01' })],
      }),
      EDIT_COLUMNS
    );

    const brick = `rgb(${parseInt(light.brick.slice(1, 3), 16)}, ${parseInt(light.brick.slice(3, 5), 16)}, ${parseInt(light.brick.slice(5, 7), 16)})`;

    // ⚠️ AWAITED, because `TasksDueLabel` arrives from a mount effect — with
    // no module there is no answer, and `isDueOverdue()` says `false` rather
    // than guessing a colour off a bare `new Date()`.
    await waitFor(() =>
      expect((screen.getByTestId('mine-row-cell-due-1-open').firstElementChild as HTMLElement).style.color).toBe(brick)
    );
  });

  it('leaves a FUTURE date alone, and a FINISHED task with a past one — "finished, not owed"', async () => {
    const brick = `rgb(${parseInt(light.brick.slice(1, 3), 16)}, ${parseInt(light.brick.slice(3, 5), 16)}, ${parseInt(light.brick.slice(5, 7), 16)})`;

    const future = draw(
      editablePage({
        readerNow: '2026-09-09T10:00:00.000000Z',
        tasks: [task({ id: 1, spaceId: 900, canEdit: true, dueDate: '2026-12-01' })],
      }),
      EDIT_COLUMNS
    );

    await waitFor(() => expect(screen.getByTestId('mine-row-cell-due-1-open').textContent).toContain('said:'));
    expect((screen.getByTestId('mine-row-cell-due-1-open').firstElementChild as HTMLElement).style.color).not.toBe(brick);

    future.unmount();
    draw(
      editablePage({
        readerNow: '2026-09-09T10:00:00.000000Z',
        tasks: [task({ id: 1, spaceId: 900, canEdit: true, done: true, dueDate: '2026-08-01' })],
      }),
      EDIT_COLUMNS
    );

    await waitFor(() => expect(screen.getByTestId('mine-row-cell-due-1-open').textContent).toContain('said:'));
    expect((screen.getByTestId('mine-row-cell-due-1-open').firstElementChild as HTMLElement).style.color).not.toBe(brick);
  });

  it('clears a day through /items/{id}/update, base and offline header intact', async () => {
    // ⚠️ THE \u2715 IS THIS PAGE'S WRITE AND THE PANEL'S CLEAR IS NOT — the
    // split `date-field.js:216-236` made, back when the file existed (gone
    // since round 6, 2026-09-18): the cross emptied the field and
    // `list-inline.js` saved it, so it earned the optimistic value, the
    // row flash, the held-write marker and the re-sort. Only the panel's own
    // Clear button posts to `/items/{id}/schedule`. Routing the cross through
    // the panel's door would look identical and silently drop all four.
    const fetching = answeringWrite({ success: true });

    draw(editablePage({ tasks: [task({ id: 1, spaceId: 900, canEdit: true, dueDate: '2026-09-15' })] }), EDIT_COLUMNS);

    fireEvent.click(screen.getByTestId('mine-row-cell-due-1-clear'));

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/items/1/update');
    expect(JSON.parse(String(init.body))).toEqual({ due_date: '', base: { due_date: '2026-09-15' } });
    expect(init.headers).toMatchObject({ 'X-Offline-Queue': '1' });

    vi.unstubAllGlobals();
  });
});

describe('a pasted link on a row that already had one', () => {
  /**
   * ⚠️ THE WIRE CALLS IT `sourceLink`; THE ROW CALLS IT `sourceUrl`. Nothing
   * translated between them until 2026-09-10, so a task that already carried
   * a link drew no glyph while one pasted in the same session drew one at
   * once — the sort of split that reads as "pasting is broken on reload".
   * It was reported as a missing wire field. It is not missing:
   * `TaskWireRow::toArray()` has emitted it since stage 0b, omitted only when
   * null, and Blade draws the same glyph from the same value at
   * `list-row.blade.php:300`.
   */
  it('draws the source glyph from the wire, without a paste', () => {
    draw({
      tasks: [{ id: 1, title: 'Filed from a link', spaceId: 1, sourceLink: 'https://example.com/a' }],
      listGroups: [{ id: '', name: 'No section', isReal: false, isDone: false, ids: [1], total: 1 }],
    } as Partial<MineListProps>);

    // A real anchor, opening away from the app — `list-row.blade.php:300`
    // draws `target="_blank" rel="noopener noreferrer"` and so does this.
    const anchor = screen.getByTestId('mine-row-source-1').querySelector('a');

    expect(anchor).toBeTruthy();
    expect(anchor?.getAttribute('href')).toBe('https://example.com/a');
    expect(anchor?.getAttribute('rel')).toContain('noopener');
  });

  it('draws no glyph on a row the wire gave no link for', () => {
    draw({
      tasks: [{ id: 2, title: 'Plain', spaceId: 1 }],
      listGroups: [{ id: '', name: 'No section', isReal: false, isDone: false, ids: [2], total: 1 }],
    } as Partial<MineListProps>);

    expect(screen.queryByTestId('mine-row-source-2')).toBeNull();
  });
});

describe('a real section gets its tools; a derived bucket does not', () => {
  /**
   * ⚠️ THE COMPONENT'S OWN TESTS CANNOT SEE THIS. `MineSectionHead` gates its
   * whole tools cluster — rename, the ⋯, the `+` — on `section.isReal`, and it
   * has tests for both branches. What no component test can catch is the HOST
   * forgetting to thread the flag: `buildGroups()` built the section shape
   * without `isReal`, so every heading looked like a derived bucket and the
   * tools stayed hidden on a board that has sections. `list.blade.php` makes
   * the identical test with `$group['isReal']`.
   */
  it('draws the ⋯ trigger on a section from task_sections', () => {
    draw({
      tasks: [{ id: 1, title: 'One', spaceId: 1 }],
      grouping: { key: 'section' },
      listGroups: [{ id: '10', name: 'To do', isReal: true, isDone: false, ids: [1], total: 1 }],
    } as Partial<MineListProps>);

    expect(screen.getByTestId('mine-list-group-head-section-10-menu-button')).toBeTruthy();
  });

  it('draws no ⋯ on the unsectioned bucket, which is a grouping and not a section', () => {
    draw({
      tasks: [{ id: 2, title: 'Two', spaceId: 1 }],
      grouping: { key: 'section' },
      listGroups: [{ id: '', name: 'No section', isReal: false, isDone: false, ids: [2], total: 1 }],
    } as Partial<MineListProps>);

    expect(screen.queryByTestId('mine-list-group-head-unsectioned-menu-button')).toBeNull();
  });
});

/**
 * "Cards at once" — `list-sections.js` `paintLimit()`, ported. The menu POSTs
 * `/sections/{id}/limit` and the badge must update from `body.limit` without a
 * redraw. These assert the HOST's paint, not `MineSectionHead`'s own badge
 * arithmetic (that file already covers gold / muted / bare).
 */
describe('Cards at once — paint the server clamp on the count badge', () => {
  /** Hex → `rgb(...)` the way inline styles / `getComputedStyle` normalise it. */
  function rgb(hex: string): string {
    const value = hex.replace('#', '');

    return `rgb(${parseInt(value.slice(0, 2), 16)}, ${parseInt(value.slice(2, 4), 16)}, ${parseInt(value.slice(4, 6), 16)})`;
  }

  function stubWipLabels(): void {
    // The suite-wide `PijuT` is identity and collapses every `wip_n` choice to
    // the same label — enough for most of this file, useless for picking "8"
    // rather than "3". Resolve the count into the label so the menuitem name
    // is the value under test, not the array index.
    (window as unknown as Record<string, unknown>).PijuT = (key: string, params?: Record<string, string | number>) => {
      if (key === 'wip_n') return `${params?.count ?? ':count'} at once`;
      if (key === 'wip_none') return 'No limit';

      return key;
    };
  }

  function openWipMenu(): void {
    fireEvent.click(screen.getByTestId('mine-list-group-head-section-10-menu-button'));
    fireEvent.click(screen.getByTestId('mine-list-group-head-section-10-menu-item-wip'));
  }

  it('paints the SERVER clamp, never the ask — and gold when the count is over', async () => {
    stubWipLabels();
    answeringWrite({ success: true, limit: 2 });

    draw({
      tasks: [task({ id: 1 }), task({ id: 2 }), task({ id: 3 }), task({ id: 4 }), task({ id: 5 })],
      grouping: { key: 'section' },
      listGroups: [{ id: '10', name: 'To do', isReal: true, isDone: false, ids: [1, 2, 3, 4, 5], total: 5 }],
    });

    expect(screen.getByTestId('mine-list-group-head-section-10-count').textContent).toBe('5');

    openWipMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: '8 at once' }));

    await waitFor(() => {
      expect(screen.getByTestId('mine-list-group-head-section-10-count').textContent).toBe('5/2');
    });
    expect(getComputedStyle(screen.getByTestId('mine-list-group-head-section-10-count')).color).toBe(rgb(light.gold));
    expect(visit).not.toHaveBeenCalled();
  });

  it('clears the limit when the server answers null — Map.has, not `??`', async () => {
    stubWipLabels();
    answeringWrite({ success: true, limit: null });

    draw({
      tasks: [task({ id: 1 }), task({ id: 2 }), task({ id: 3 }), task({ id: 4 }), task({ id: 5 })],
      grouping: { key: 'section' },
      listGroups: [{ id: '10', name: 'To do', isReal: true, isDone: false, ids: [1, 2, 3, 4, 5], total: 5, wipLimit: 3 }],
    });

    expect(screen.getByTestId('mine-list-group-head-section-10-count').textContent).toBe('5/3');

    openWipMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'No limit' }));

    await waitFor(() => {
      expect(screen.getByTestId('mine-list-group-head-section-10-count').textContent).toBe('5');
    });
    expect(visit).not.toHaveBeenCalled();
  });

  it('leaves the badge alone when the server refuses', async () => {
    stubWipLabels();
    const fetching = answeringWrite({ success: false, error: 'Nope' }, 409);

    draw({
      tasks: [task({ id: 1 }), task({ id: 2 }), task({ id: 3 }), task({ id: 4 }), task({ id: 5 })],
      grouping: { key: 'section' },
      listGroups: [{ id: '10', name: 'To do', isReal: true, isDone: false, ids: [1, 2, 3, 4, 5], total: 5 }],
    });

    openWipMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: '3 at once' }));

    await waitFor(() => expect(fetching).toHaveBeenCalled());
    expect(screen.getByTestId('mine-list-group-head-section-10-count').textContent).toBe('5');
  });
});

describe('9 — the + Add task row, and the same door on the heading', () => {
  // ⚠️ THESE ARE THE INTEGRATION GAP, NOT THE COMPONENT. `MineComposerRow` and
  // `useMineTaskCreate` have their own suites; what neither can see is whether
  // this container ever ASKS for them, and on which groups — the exact shape of
  // the `section.isReal` gap that shipped once already (every section's tools
  // built, wired nowhere, invisible on every board).
  it('draws it under a real section and under the unsectioned bucket — `$isSectionHeading`, not `$isRealSection`', () => {
    draw({
      listGroups: [
        { id: '', name: 'No section', isReal: false, isDone: false, ids: [1], total: 1 },
        { id: '10', name: 'To do', isReal: true, isDone: false, ids: [2], total: 1 },
      ],
      tasks: [task({ id: 1, title: 'Loose' }), task({ id: 2, title: 'Sectioned' })],
    });

    expect(screen.getByTestId('mine-list-add-task-unsectioned')).toBeTruthy();
    expect(screen.getByTestId('mine-list-add-task-section-10')).toBeTruthy();
  });

  it('draws none on the assigned arm — other people\u2019s boards are not a place this page composes into', () => {
    draw({
      listGroups: [{ id: '10', name: 'To do', isReal: true, isDone: false, ids: [1], total: 1 }],
      tasks: [task({ id: 1 })],
      assignedGroup: { tasks: [task({ id: 50, spaceId: 5, title: 'Given to me' })] },
      assignedSummary: { label: 'Assigned to me', count: 1, total: 1 },
    });

    expect(screen.getByTestId('mine-list-group-assigned')).toBeTruthy();
    expect(screen.queryByTestId('mine-list-add-task-assigned')).toBeNull();
  });

  it('draws none under any other grouping — "add a task to Overdue" would have to invent a deadline', () => {
    draw({
      grouping: { key: 'priority' },
      listGroups: [{ id: 'g:urgent', name: 'Urgent', isReal: false, isDone: false, key: 'urgent', ids: [1], total: 1 }],
      tasks: [task({ id: 1 })],
    });

    expect(screen.getByTestId('mine-list-group-g:urgent')).toBeTruthy();
    expect(screen.queryByTestId('mine-list-add-task-g:urgent')).toBeNull();
  });

  it('opens the composer where it was pressed, and hides that row\u2019s button while it stands', () => {
    draw({
      listGroups: [{ id: '10', name: 'To do', isReal: true, isDone: false, ids: [1], total: 1 }],
      tasks: [task({ id: 1 })],
    });

    expect(screen.queryByTestId('mine-list-composer-section-10')).toBeNull();

    fireEvent.click(screen.getByTestId('mine-list-add-task-section-10-button'));

    expect(screen.getByTestId('mine-list-composer-section-10')).toBeTruthy();
    // `openListComposer()`'s own `button.hidden = true` — the row's box and its
    // rule stay, so nothing below it moves.
    expect(screen.queryByTestId('mine-list-add-task-section-10-button')).toBeNull();
  });

  it('the heading\u2019s own + opens the same composer', () => {
    draw({
      listGroups: [{ id: '10', name: 'To do', isReal: true, isDone: false, ids: [1], total: 1 }],
      tasks: [task({ id: 1 })],
    });

    fireEvent.click(screen.getByTestId('mine-list-group-head-section-10-add-button'));

    expect(screen.getByTestId('mine-list-composer-section-10')).toBeTruthy();
  });
});

describe('10 — the drop handler a heading was given', () => {
  // ⚠️ THE LIST IS WINDOWED, WHICH IS THE WHOLE PROBLEM. `sectionDrag.ts` keeps
  // ONE handler per container, written by whichever heading mounted last, and
  // `MineSectionDrag` refreshes its own ref only while it is mounted. A
  // heading scrolled out of the band unmounts; if it was the registrant, the
  // container is left holding that heading's LAST render — a closure over the
  // group order as it stood then. `web/drag/engine.ts` would count `toIndex` off the live
  // DOM while the arithmetic applied it to a stale array: wrong `section_ids`
  // posted, and the reader watching the list rearrange into an order nobody
  // asked for. Found by review, 2026-09-10.
  it('is the same function on every heading and across every render', () => {
    droppers.length = 0;

    const drawn = draw({
      listGroups: [
        { id: '10', name: 'To do', isReal: true, isDone: false, ids: [1], total: 1 },
        { id: '11', name: 'Doing', isReal: true, isDone: false, ids: [2], total: 1 },
      ],
      tasks: [task({ id: 1 }), task({ id: 2 })],
    });

    expect(droppers.length).toBeGreaterThan(1);
    expect(new Set(droppers).size).toBe(1);

    const first = droppers[0];

    drawn.rerender(<TestListHost {...defaultProps({
      listGroups: [
        { id: '11', name: 'Doing', isReal: true, isDone: false, ids: [2], total: 1 },
        { id: '10', name: 'To do', isReal: true, isDone: false, ids: [1], total: 1 },
      ],
      tasks: [task({ id: 1 }), task({ id: 2 })],
    })} />);

    // Still one function, and still the one the very first heading was handed
    // — so a frozen copy in the engine is harmless.
    expect(new Set(droppers).size).toBe(1);
    expect(droppers[droppers.length - 1]).toBe(first);
  });

  it('reads the CURRENT order, not the one that stood when it was handed over', async () => {
    droppers.length = 0;

    const fetching = answeringWrite({ success: true });

    const drawn = draw({
      listGroups: [
        { id: '10', name: 'To do', isReal: true, isDone: false, ids: [1], total: 1 },
        { id: '11', name: 'Doing', isReal: true, isDone: false, ids: [2], total: 1 },
        { id: '12', name: 'Done', isReal: true, isDone: false, ids: [3], total: 1 },
      ],
      tasks: [task({ id: 1 }), task({ id: 2 }), task({ id: 3 })],
    });

    const held = droppers[0];

    // The wire comes back with a different order — a redraw, or another
    // reader's move landing.
    drawn.rerender(<TestListHost {...defaultProps({
      listGroups: [
        { id: '12', name: 'Done', isReal: true, isDone: false, ids: [3], total: 1 },
        { id: '10', name: 'To do', isReal: true, isDone: false, ids: [1], total: 1 },
        { id: '11', name: 'Doing', isReal: true, isDone: false, ids: [2], total: 1 },
      ],
      tasks: [task({ id: 1 }), task({ id: 2 }), task({ id: 3 })],
    })} />);

    // The handler the FIRST render handed over, invoked now: "put Done last".
    await act(async () => {
      held({ groupKey: 'section-12', toIndex: 2 });
    });

    await waitFor(() => expect(fetching).toHaveBeenCalled());

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/spaces/900/sections/reorder');
    // Against the CURRENT order [12, 10, 11]; against the stale [10, 11, 12]
    // it would have posted [10, 11, 12] unchanged and written nothing at all.
    expect(JSON.parse(String(init.body))).toEqual({ section_ids: [10, 11, 12] });

    vi.unstubAllGlobals();
  });
});

describe('ListHost — the bulk toggle portal (stage 6, batch 5)', () => {
  it('portals MineBulkToggle into [data-mine-view-tool-slot], not inline above the list', () => {
    document.body.innerHTML = '<div data-mine-view-tool-slot=""></div>';

    draw();

    const toggle = screen.getByTestId('mine-bulk-toggle');
    const slot = document.querySelector('[data-mine-view-tool-slot]');

    expect(slot?.contains(toggle)).toBe(true);
  });

  it('draws NO bulk toggle when the slot node is absent from the document — same rule BoardHost.tsx follows', () => {
    document.body.innerHTML = ''; // no [data-mine-view-tool-slot] at all

    draw();

    expect(screen.queryByTestId('mine-bulk-toggle')).toBeNull();
    // The list itself still draws — an absent portal target is not a reason
    // to fail the whole render.
    expect(screen.getByTestId('mine-list')).toBeTruthy();
  });

  it('draws no bulk toggle when canEdit is false — bulk-toggle.blade.php\'s own $canEdit gate, defensive: canEdit is a literal `true` on this page by the type itself, so this exercises the runtime check with an unsafe override', () => {
    document.body.innerHTML = '<div data-mine-view-tool-slot=""></div>';

    draw({ canEdit: false } as unknown as Partial<MineListProps>);

    expect(screen.queryByTestId('mine-bulk-toggle')).toBeNull();
  });

  it('pressing it enters selection mode — the bulk bar appears, aria-pressed flips to true, and the label reads "bulk_cancel"', () => {
    document.body.innerHTML = '<div data-mine-view-tool-slot=""></div>';

    draw();

    expect(screen.queryByTestId('mine-bulk-bar')).toBeNull();

    fireEvent.click(screen.getByTestId('mine-bulk-toggle'));

    expect(screen.getByTestId('mine-bulk-bar')).toBeTruthy();
    expect(screen.getByTestId('mine-bulk-toggle').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('mine-bulk-toggle-label').textContent).toBe('bulk_cancel');
  });

  it('pressing it again LEAVES selection mode — the bulk bar disappears, aria-pressed flips back to false', () => {
    document.body.innerHTML = '<div data-mine-view-tool-slot=""></div>';

    draw();

    fireEvent.click(screen.getByTestId('mine-bulk-toggle'));
    expect(screen.getByTestId('mine-bulk-bar')).toBeTruthy();

    fireEvent.click(screen.getByTestId('mine-bulk-toggle'));

    expect(screen.queryByTestId('mine-bulk-bar')).toBeNull();
    expect(screen.getByTestId('mine-bulk-toggle').getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByTestId('mine-bulk-toggle-label').textContent).toBe('bulk_select');
  });
});


describe('list parity follow-up', () => {
  it('selects and clears assigned rows when the own sections are empty', () => {
    document.body.innerHTML = '<div data-mine-view-tool-slot=""></div>';
    draw({ tasks: [], listGroups: [], assignedGroup: { tasks: [task({ id: 71 }), task({ id: 72 })] } });
    fireEvent.click(screen.getByTestId('mine-bulk-toggle'));
    fireEvent.click(screen.getByTestId('mine-bulk-bar-select-all'));
    expect(screen.getByTestId('mine-bulk-bar-count').textContent).toMatch(/^2 /);
    fireEvent.click(screen.getByTestId('mine-bulk-bar-select-all'));
    expect(screen.getByTestId('mine-bulk-bar-count').textContent).toMatch(/^0 /);
  });

  it('offers inline section creation at the bottom of a section-grouped list', () => {
    draw();
    fireEvent.click(screen.getByTestId('mine-list-add-section'));
    expect(screen.getByTestId('mine-list-section-composer')).toBeTruthy();
    fireEvent.keyDown(screen.getByTestId('mine-list-section-composer'), { key: 'Escape' });
    expect(screen.queryByTestId('mine-list-section-composer')).toBeNull();
  });
});


describe('task completion', () => {
  it('shows the nested progress sign even though grandchild rows are pruned from the wire', () => {
    draw({ tasks: [task({ id: 41 })], listGroups: oneGroup([41]),
      subtasksByParent: { '41': [42] }, subtasks: { '42': task({ id: 42 }) },
      nestedSubtaskCounts: { '42': { done: 0, total: 2 } } });
    fireEvent.click(screen.getByTestId('mine-row-twisty-41'));
    const sign = screen.getByTestId('mine-row-child-nested-42');
    expect(sign.textContent).toContain('0/2');
    expect(sign.querySelector('[data-testid="icon:fas fa-list-check"]')).not.toBeNull();
    expect(sign.querySelector('button')).toBeNull();
  });

  it('passes complete and reopen through the shared command and redraws settled work', async () => {
    const toggle = vi.fn();
    (window as unknown as { TasksComplete: unknown }).TasksComplete = { toggle };
    draw({ tasks: [task({ id: 41, canEdit: true })], listGroups: [{ id: '', name: 'No section', ids: [41], isReal: false, isDone: false, total: 1 }] });
    const box = screen.getByRole('checkbox', { name: 'mark_complete' });
    fireEvent.click(box);
    await waitFor(() => expect(toggle).toHaveBeenCalledWith(box, true));
    act(() => { document.dispatchEvent(new CustomEvent('tasks:task-completed', { cancelable: true, detail: { id: '41', done: true } })); });
    expect(screen.getByRole('checkbox', { name: 'mark_incomplete' }).getAttribute('aria-checked')).toBe('true');
    // Named in `kept`, in the address, so the default hide spares it until the reader leaves (owner, 2026-10-12).
    const url = new URL(window.location.href);
    url.searchParams.set('kept', '41');
    expect(visit).toHaveBeenCalledWith(url.toString(), expect.objectContaining({ preserveState: true, preserveScroll: true, replace: true }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'mark_incomplete' }));
    await waitFor(() => expect(toggle).toHaveBeenLastCalledWith(box, false));
    delete (window as unknown as { TasksComplete?: unknown }).TasksComplete;
  });
  it('updates an expanded child and its parent count after completion', () => {
    draw({ tasks: [task({ id: 41, canEdit: true })], listGroups: oneGroup([41]),
      subtasksByParent: { '41': [42] }, subtasks: { '42': task({ id: 42, canEdit: true }) } });
    fireEvent.click(screen.getByTestId('mine-row-twisty-41'));
    const event = new CustomEvent('tasks:task-completed', { cancelable: true, detail: { id: '42', done: true, repeats: true } });
    act(() => { document.dispatchEvent(event); });
    expect(event.defaultPrevented).toBe(true);
    expect(screen.getByTestId('mine-row-child-checkbox-42').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('mine-row-subcount-41').textContent).toContain('1/1');
  });
  it('keeps queued completion visible without fetching stale server state', () => {
    draw({ tasks: [task({ id: 41, canEdit: true })], listGroups: [{ id: '', name: 'No section', ids: [41], isReal: false, isDone: false, total: 1 }] });
    visit.mockClear();
    act(() => { document.dispatchEvent(new CustomEvent('tasks:task-completed', { cancelable: true, detail: { id: '41', done: true, queued: true } })); });
    expect(screen.getByRole('checkbox', { name: 'mark_incomplete' }).getAttribute('aria-checked')).toBe('true');
    expect(visit).not.toHaveBeenCalled();
    // The next redraw (the queue drained, another tick) still names it.
    act(() => { document.dispatchEvent(new CustomEvent('tasks:task-completed', { cancelable: true, detail: { id: '41', done: false } })); });
    expect(new URL((visit.mock.calls[0] as [string])[0]).searchParams.get('kept')).toBe('41');
  });
});


describe('opening from the task name cell', () => {
  it('opens free space and seeds the cursor, but leaves editing and controls alone', () => {
    const putOn = vi.fn();
    (window as unknown as { TasksRowCursor: unknown }).TasksRowCursor = { putOn };
    const view = draw({ tasks: [task({ id: 41, canEdit: true })], listGroups: oneGroup([41]) });
    forgetTaskPanel();
    const cell = view.container.querySelector('[data-mine-task-name-cell]')!;
    fireEvent.click(cell, { ctrlKey: true });
    expect(readTaskPanel().taskId).toBeNull();
    fireEvent.click(cell);
    expect(readTaskPanel().taskId).toBe(41);
    expect(putOn).toHaveBeenCalledWith(cell.closest('[data-task-row]'));
    forgetTaskPanel();
    delete (window as unknown as { TasksRowCursor?: unknown }).TasksRowCursor;
  });

  // Owner, 2026-10-12: a click on the title opens; double-click or F2 renames.
  it('a click on the title opens the task, once a double-click is ruled out', async () => {
    const view = draw({ tasks: [task({ id: 41, canEdit: true })], listGroups: oneGroup([41]) });
    forgetTaskPanel();
    const title = view.container.querySelector<HTMLInputElement>('[data-mine-title]')!;
    expect(title.readOnly).toBe(true);
    fireEvent.click(title, { detail: 1 });
    expect(readTaskPanel().taskId).toBeNull();
    await waitFor(() => expect(readTaskPanel().taskId).toBe(41));
    forgetTaskPanel();
  });

  it('a double-click on the title renames instead of opening', async () => {
    const view = draw({ tasks: [task({ id: 41, canEdit: true })], listGroups: oneGroup([41]) });
    forgetTaskPanel();
    const title = view.container.querySelector<HTMLInputElement>('[data-mine-title]')!;
    fireEvent.click(title, { detail: 1 });
    fireEvent.click(title, { detail: 2 });
    fireEvent.dblClick(title);
    expect(title.readOnly).toBe(false);
    expect(document.activeElement).toBe(title);
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(readTaskPanel().taskId).toBeNull();
  });

  it('a click that ends a drag-selection inside the title selects, and does not open', async () => {
    const view = draw({ tasks: [task({ id: 41, canEdit: true, title: 'Ship the report' })], listGroups: oneGroup([41]) });
    forgetTaskPanel();
    const title = view.container.querySelector<HTMLInputElement>('[data-mine-title]')!;
    title.setSelectionRange(0, 4);
    fireEvent.click(title, { detail: 1 });
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(readTaskPanel().taskId).toBeNull();
  });

  it('F2 on a focused row renames its title; Escape puts it back', () => {
    const view = draw({ tasks: [task({ id: 41, canEdit: true })], listGroups: oneGroup([41]) });
    const row = view.container.querySelector<HTMLElement>('[data-task-row]')!;
    const title = view.container.querySelector<HTMLInputElement>('[data-mine-title]')!;
    row.focus();
    fireEvent.keyDown(row, { key: 'F2' });
    expect(title.readOnly).toBe(false);
    expect(document.activeElement).toBe(title);
    fireEvent.keyDown(title, { key: 'Escape' });
    expect(view.container.querySelector<HTMLInputElement>('[data-mine-title]')!.readOnly).toBe(true);
  });
});

it('moves the focused expanded child among its own siblings and retains the open branch', async () => {
  const fetching = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  vi.stubGlobal('fetch', fetching);
  draw({ listGroups: oneGroup([1]), tasks: [task({ id: 1, title: 'Parent', canEdit: true })],
    subtasksByParent: { '1': [2, 3] },
    subtasks: { '2': task({ id: 2, title: 'First child', canEdit: true }), '3': task({ id: 3, title: 'Second child', canEdit: true }) },
  });
  fireEvent.click(screen.getByTestId('mine-row-twisty-1'));
  const child = screen.getByTestId('mine-row-child-row-2');
  await act(async () => {
    // Wait for the engine chunk as well as the statically loaded adapter.
    await import('../../../drag/engine');
  });
  child.focus();
  fireEvent.keyDown(child, { altKey: true, key: 'ArrowDown' });
  await waitFor(() => expect(fetching.mock.calls.some(([url]) => String(url) === '/items/2/move')).toBe(true));
  const call = fetching.mock.calls.find(([url]) => String(url) === '/items/2/move') as unknown as [string, RequestInit];
  expect(JSON.parse(String(call[1].body))).toMatchObject({ after_id: '3', before_id: null });
  expect(Array.from(child.parentElement!.children).map((item) => item.getAttribute('data-task-id'))).toEqual(['3', '2']);
  expect(screen.getByTestId('mine-row-twisty-1').getAttribute('aria-expanded')).toBe('true');
  expect(document.activeElement).toBe(child);
});

it('keeps successive child and top-level moves in the displayed order used by later payloads', async () => {
  const fetching = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  vi.stubGlobal('fetch', fetching);
  draw({ listGroups: oneGroup([1, 4]), tasks: [task({ id: 1, canEdit: true }), task({ id: 4, canEdit: true })],
    subtasksByParent: { '1': [2, 3], '4': [5, 6] },
    subtasks: Object.fromEntries([2, 3, 5, 6].map(id => [String(id), task({ id, canEdit: true })])),
  });
  fireEvent.click(screen.getByTestId('mine-row-twisty-1'));
  fireEvent.click(screen.getByTestId('mine-row-twisty-4'));
  await act(async () => {
    // Wait for the engine chunk as well as the statically loaded adapter.
    await import('../../../drag/engine');
  });
  const move = async (testId: string, direction: string) => {
    await act(async () => fireEvent.keyDown(screen.getByTestId(testId), { altKey: true, key: direction }));
  };
  const childOrder = (id: number) => Array.from(document.querySelector(`[data-mine-children-of="${id}"]`)!.children).map(row => row.getAttribute('data-task-id'));
  await move('mine-row-child-row-2', 'ArrowDown');
  await move('mine-row-child-row-5', 'ArrowDown');
  expect(childOrder(1)).toEqual(['3', '2']);
  expect(childOrder(4)).toEqual(['6', '5']);
  await move('mine-row-row-1', 'ArrowDown');
  expect(Array.from(screen.getByTestId('mine-list-group-unsectioned').children).filter(row => row.hasAttribute('data-mine-row-for')).map(row => row.getAttribute('data-mine-row-for'))).toEqual(['4', '1']);
  expect(childOrder(1)).toEqual(['3', '2']);
  expect(childOrder(4)).toEqual(['6', '5']);
  await move('mine-row-child-row-2', 'ArrowUp');
  expect(childOrder(1)).toEqual(['2', '3']);
  expect(childOrder(4)).toEqual(['6', '5']);
  // ⚠️ TWO ENDPOINTS IN ONE SEQUENCE, AND WHICH ONE IS THE POINT. A sibling
  // reorder is a fact about the parent's board and keeps `/items/{id}/move`
  // with its `space_id`; the top-level row's own move is a PLACE on this
  // reader's list and goes to `/mine/items/{id}/place`, naming no board.
  // `useMineRowMove.ts`'s own docblock carries the argument.
  const writes = fetching.mock.calls.filter(([url]) => /(\/items\/\d+\/move|\/mine\/items\/\d+\/place)$/.test(String(url)));
  expect(writes.map(([url, init]) => [String(url), JSON.parse(String(init!.body))])).toEqual([
    ['/items/2/move', { section_id: null, after_id: '3', before_id: null, space_id: 900 }],
    ['/items/5/move', { section_id: null, after_id: '6', before_id: null, space_id: 900 }],
    ['/mine/items/1/place', { section_id: null, after_id: '4', before_id: null }],
    ['/items/2/move', { section_id: null, after_id: null, before_id: '3', space_id: 900 }],
  ]);
});

it('on a BOARD a top-level keyboard move takes the board endpoint and names the board', async () => {
  // The twin of the `/mine` sequence above: there a top-level row's own move
  // was `/mine/items/{id}/place` naming no board, because the list is the
  // reader's own arrangement. Here the list IS the board, so the row's place is
  // a `space_links` fact and the two rows in this sequence take the SAME
  // endpoint — see `minePlacement.ts`.
  const fetching = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  vi.stubGlobal('fetch', fetching);
  drawOnBoard({ listGroups: oneGroup([1, 4]), tasks: [task({ id: 1, canEdit: true }), task({ id: 4, canEdit: true })], pickerSpaceId: 900 });
  await act(async () => {
    await import('../../../drag/engine');
  });
  await act(async () => fireEvent.keyDown(screen.getByTestId('mine-row-row-1'), { altKey: true, key: 'ArrowDown' }));
  const writes = fetching.mock.calls.filter(([url]) => /(\/items\/\d+\/move|\/mine\/items\/\d+\/place)$/.test(String(url)));
  expect(writes.map(([url, init]) => [String(url), JSON.parse(String(init!.body))])).toEqual([
    ['/items/1/move', { section_id: null, after_id: '4', before_id: null, space_id: 900 }],
  ]);
  vi.unstubAllGlobals();
});

/**
 * ⚠️ REWRITTEN FOR PHASE 8 SEAM #2 — THE OLD VERSION OF THIS TEST WAS DEAD.
 * It stubbed `window.TasksFlash.say` to `insertAdjacentHTML` its own
 * argument, expecting the pre-port `flash.js` convention where the "Undo"
 * word arrived as literal `<button>` markup INSIDE the message string, and
 * then clicked `[data-mine-child-undo]` to fire it. `childMoveUndo.ts`
 * dropped that whole apparatus (see its own top docblock): `flashSay`'s
 * `action` argument is a real `{ label, onPress }` prop on the STORE'S OWN
 * record now, never markup, and `flash()`/`flashSay()` do not call
 * `window.TasksFlash` at all any more (`chrome/flashStore.ts`'s own
 * docblock). So `say` here was never invoked, `insertAdjacentHTML` never
 * ran, `[data-mine-child-undo]` never existed, and
 * `document.querySelector(...)!.click()` threw `TypeError: Cannot read
 * properties of null` — this test has been failing on every run since the
 * port, not merely under a stale assertion. Fixed by reading the real
 * record off the real store and calling its own `onPress` directly, the
 * same door `Task.test.tsx`'s own Undo tests press through a mocked seam.
 */
it('shows the server original child order after successful Undo without closing its branch', async () => {
  const fetching = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  vi.stubGlobal('fetch', fetching);
  // Fresh store — see `chrome/__tests__/flashes.ts`'s own docblock on why
  // this is the one thing that has to be reset between tests in this file.
  captureFlashes();

  const original: Partial<MineListProps> = { listGroups: oneGroup([1]), tasks: [task({ id: 1, canEdit: true })],
    subtasksByParent: { '1': [2, 3] }, subtasks: { '2': task({ id: 2, canEdit: true }), '3': task({ id: 3, canEdit: true }) } };
  const view = draw(original);
  fireEvent.click(screen.getByTestId('mine-row-twisty-1'));
  await act(async () => {
    await import('../../../drag/engine');
  });
  await act(async () => fireEvent.keyDown(screen.getByTestId('mine-row-child-row-2'), { altKey: true, key: 'ArrowDown' }));
  const order = () => Array.from(document.querySelector('[data-mine-children-of="1"]')!.children).map(row => row.getAttribute('data-task-id'));
  expect(order()).toEqual(['3', '2']);

  // The move's own toast, raised through `flashSay` — one record, carrying
  // the Undo press as a real callback, not a string to parse back out.
  const [moveDone] = readFlashes();

  expect(moveDone?.message).toBe('move_done');
  expect(moveDone?.action?.label).toBe('move_undo');

  await act(async () => {
    moveDone?.action?.onPress();
  });
  await waitFor(() => expect(fetching.mock.calls.some(([url]) => String(url) === '/items/2/move')).toBe(true));

  view.rerender(<TestListHost {...defaultProps({ ...original, subtasksByParent: { '1': [2, 3] } })} />);
  expect(order()).toEqual(['2', '3']);
  expect(screen.getByTestId('mine-row-twisty-1').getAttribute('aria-expanded')).toBe('true');
});

describe('closeOutsideListColumnMenus — list column menus and add-column panel', () => {
  function fixture(attr: string): { anchor: HTMLElement; trigger: HTMLElement; panel: HTMLElement } {
    const anchor = document.createElement('div');
    const trigger = document.createElement('div');

    trigger.setAttribute('aria-haspopup', 'menu');

    const panel = document.createElement('div');

    panel.setAttribute(attr, '');
    anchor.appendChild(trigger);
    anchor.appendChild(panel);
    document.body.appendChild(anchor);

    return { anchor, trigger, panel };
  }

  it('clicks the trigger to close when the target is outside the anchor for data-mine-list-column-menu', () => {
    const { trigger } = fixture('data-mine-list-column-menu');
    const clicked = vi.fn();

    trigger.addEventListener('click', clicked);

    const outside = document.createElement('div');

    document.body.appendChild(outside);
    closeOutsideListColumnMenus(outside);

    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('clicks the trigger to close when the target is outside the anchor for data-mine-list-column-add-menu', () => {
    const { trigger } = fixture('data-mine-list-column-add-menu');
    const clicked = vi.fn();

    trigger.addEventListener('click', clicked);

    const outside = document.createElement('div');

    document.body.appendChild(outside);
    closeOutsideListColumnMenus(outside);

    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('does nothing when the target is inside the panel', () => {
    const { trigger, panel } = fixture('data-mine-list-column-menu');
    const clicked = vi.fn();

    trigger.addEventListener('click', clicked);

    const insidePanel = document.createElement('div');

    panel.appendChild(insidePanel);
    closeOutsideListColumnMenus(insidePanel);

    expect(clicked).not.toHaveBeenCalled();
  });

  it('does nothing when the target is the trigger itself', () => {
    const { trigger } = fixture('data-mine-list-column-menu');
    const clicked = vi.fn();

    trigger.addEventListener('click', clicked);
    closeOutsideListColumnMenus(trigger);

    expect(clicked).not.toHaveBeenCalled();
  });

  it('does not throw when target is null or no menus are open', () => {
    expect(() => closeOutsideListColumnMenus(null)).not.toThrow();
    expect(() => closeOutsideListColumnMenus(document.body)).not.toThrow();
  });
});

describe('collaborators column — personal tasks vs shared tasks', () => {
  const COLLABORATOR_COLUMNS: MineColumn[] = [
    NAME_COLUMN,
    { key: 'collaborators', label: 'Collaborators', class: '', cellClass: '', hidden: false, locked: false, sortable: true, groupable: true, sort: null },
  ];

  it('tasks only in personal space have canAddCollaborators false and do not render the + button', () => {
    draw(
      {
        listGroups: oneGroup([1]),
        tasks: [task({ id: 1, spaceId: 900, boardCount: 1, canEdit: true })],
        pickerSpaceId: 900,
        spaces: [{ id: 900, name: 'My tasks', tenant_id: 1, personal: true }],
        assignable: [{ id: 7, name: 'The reader', initials: 'TR', avatar: null }],
      },
      COLLABORATOR_COLUMNS
    );

    expect(screen.getByTestId('mine-row-cell-collaborators-1')).toBeTruthy();
    expect(screen.queryByTestId('mine-row-cell-collaborators-1-picker-control')).toBeNull();
    expect(screen.getByTestId('mine-row-cell-collaborators-1-info')).toBeTruthy();
  });

  it('tasks from other spaces have canAddCollaborators true, fetch space assignable on open, and exclude reader and assignee', async () => {
    const fetching = vi.fn(async () =>
      new Response(
        JSON.stringify({
          success: true,
          users: [
            { id: 7, name: 'The reader', initials: 'TR', avatar: null },
            { id: 5, name: 'Marta Reyes', initials: 'MR', avatar: null },
            { id: 11, name: 'Ana Ruiz', initials: 'AR', avatar: null },
          ],
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }
      )
    );

    vi.stubGlobal('fetch', fetching);
    draw(
      {
        listGroups: oneGroup([1]),
        tasks: [task({ id: 1, spaceId: 5, boardCount: 1, canEdit: true, assignedTo: 5 })],
        pickerSpaceId: 900,
        spaces: [
          { id: 900, name: 'My tasks', tenant_id: 1, personal: true },
          { id: 5, name: 'Project Space', tenant_id: 1 },
        ],
        assignable: [{ id: 7, name: 'The reader', initials: 'TR', avatar: null }],
      },
      COLLABORATOR_COLUMNS
    );

    const addTrigger = screen.getByTestId('mine-row-cell-collaborators-1-picker-control');
    expect(addTrigger).toBeTruthy();

    fireEvent.click(addTrigger);

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    const [url] = fetching.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/spaces/5/assignable?limit=10');

    // Ana Ruiz (id 11) should be offered
    await waitFor(() => expect(screen.getByTestId('mine-row-cell-collaborators-1-picker-option-11').textContent).toContain('Ana Ruiz'));

    // The reader (id 7) and current assignee Marta Reyes (id 5) should be excluded
    expect(screen.queryByTestId('mine-row-cell-collaborators-1-picker-option-7')).toBeNull();
    expect(screen.queryByTestId('mine-row-cell-collaborators-1-picker-option-5')).toBeNull();

    vi.unstubAllGlobals();
  });

  /**
   * ⚠️ THE BOARD'S OWN ANSWER, and the opposite of the one above. A board
   * sets `collaboratorsIncludeReader` (`BoardWireData::for()`), because
   * putting yourself on a colleague's card is the ordinary thing to do there
   * — unlike `/mine`, where every row is already your own work.
   *
   * ⚠️ AND `assignable` IS SORTED BY NAME HERE, not reader-first.
   * `SpaceController::assignableAdmins()` orders the board's members
   * alphabetically, so `assignable[0]` is Ana Ruiz and not the reader — which
   * is exactly why the filter cannot read that index on a board.
   */
  it('a board offers the reader, and still not the assignee', () => {
    draw(
      {
        listGroups: oneGroup([1]),
        tasks: [task({ id: 1, spaceId: 5, boardCount: 1, canEdit: true, assignedTo: 5 })],
        pickerSpaceId: 5,
        collaboratorsIncludeReader: true,
        spaces: [{ id: 5, name: 'Project Space', tenant_id: 1 }],
        assignable: [
          { id: 11, name: 'Ana Ruiz', initials: 'AR', avatar: null },
          { id: 5, name: 'Marta Reyes', initials: 'MR', avatar: null },
          { id: 7, name: 'The reader', initials: 'TR', avatar: null },
        ],
      },
      COLLABORATOR_COLUMNS
    );

    fireEvent.click(screen.getByTestId('mine-row-cell-collaborators-1-picker-control'));

    expect(screen.getByTestId('mine-row-cell-collaborators-1-picker-option-7').textContent).toContain('The reader');
    expect(screen.getByTestId('mine-row-cell-collaborators-1-picker-option-11').textContent).toContain('Ana Ruiz');
    // The assignee is on the card already — the one exclusion both surfaces make.
    expect(screen.queryByTestId('mine-row-cell-collaborators-1-picker-option-5')).toBeNull();
  });

  it('displays empty message when no colleagues are available in the space', async () => {
    const fetching = vi.fn(async () =>
      new Response(
        JSON.stringify({
          success: true,
          users: [
            { id: 7, name: 'The reader', initials: 'TR', avatar: null },
            { id: 5, name: 'Marta Reyes', initials: 'MR', avatar: null },
          ],
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }
      )
    );

    vi.stubGlobal('fetch', fetching);
    draw(
      {
        listGroups: oneGroup([1]),
        tasks: [task({ id: 1, spaceId: 5, boardCount: 1, canEdit: true, assignedTo: 5 })],
        pickerSpaceId: 900,
        spaces: [
          { id: 900, name: 'My tasks', tenant_id: 1, personal: true },
          { id: 5, name: 'Project Space', tenant_id: 1 },
        ],
        assignable: [{ id: 7, name: 'The reader', initials: 'TR', avatar: null }],
      },
      COLLABORATOR_COLUMNS
    );

    const addTrigger = screen.getByTestId('mine-row-cell-collaborators-1-picker-control');
    fireEvent.click(addTrigger);

    await waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    // PijuT is identity stubbed in ListHost.test.tsx, so it shows 'no_colleagues_in_space'
    await waitFor(() => {
      const empty = screen.getByTestId('mine-row-cell-collaborators-1-picker-empty');
      expect(empty).toBeTruthy();
      expect(empty.textContent).toBe('no_colleagues_in_space');
    });

    vi.unstubAllGlobals();
  });
});



/**
 * F1 — "Duplicate section", wired. `5525deaf` built the dialog
 * (`MineSectionDuplicate.tsx`) and the write (`sectionDuplicate.ts`) and
 * mounted neither; these are the seams between them.
 *
 * ⚠️ EACH POST-WRITE BRANCH HAS A TEST OF ITS OWN, AND THAT IS THE WHOLE
 * DESIGN OF THIS BLOCK. `duplicateSection()` answers three facts —
 * `landedHere`, `madeNewSpace`, neither — and an implementation that posted
 * the copy and then did NOTHING with the answer would satisfy "the request was
 * sent" perfectly while losing the redraw, the navigation and the
 * confirmation. So there is no shared "it duplicates" test: there are three,
 * one per branch, each asserting the other two branches' acts did NOT happen.
 *
 * ⚠️ AND `null` IS NOT `[]`. `list.blade.php:1186-1202`'s own defect — an
 * `!isEmpty()` guard that took the dialog away from the reader whose only
 * other board was archived, losing "New space…" with it — is pinned as two
 * tests, because a single one on the non-empty list passes on the broken
 * version.
 */
describe('F1 — duplicate a section', () => {
  const PREPARATION: MineListGroup[] = [
    { id: '10', name: 'Preparation', isReal: true, isDone: false, ids: [1], total: 1 },
  ];

  const MENU = 'mine-list-group-head-section-10-menu';

  /** The board being read is 900 (`pickerSpaceId`); 21 is somewhere else the reader may write. */
  function drawBoardWithSections(over: Partial<ListHostProps['page']> = {}) {
    return drawOnBoard({
      grouping: { key: 'section' },
      tasks: [task({ id: 1, title: 'Book the room', canEdit: true })],
      listGroups: PREPARATION,
      pickerSpaceId: 900,
      duplicateSpaces: [
        { id: 900, name: "This board" },
        { id: 21, name: 'Marketing site' },
      ],
      ...over,
    });
  }

  function openDuplicateSubmenu(): void {
    fireEvent.click(screen.getByTestId(`${MENU}-button`));
    fireEvent.click(screen.getByTestId(`${MENU}-item-duplicate`));
  }

  /** Open the dialog through the row a reader would actually press. */
  function openDialog(where: 'here' | 'space' | 'new'): void {
    openDuplicateSubmenu();
    fireEvent.click(screen.getByTestId(`${MENU}-item-duplicate:${where}`));
  }

  let assign: ReturnType<typeof vi.fn>;
  let said: SaidFlash[];

  beforeEach(() => {
    assign = vi.fn();
    said = captureFlashes();

    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { ...window.location, assign },
    });

    document.head.innerHTML = '<meta name="csrf-token" content="tok">';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('whether the dialog exists at all — `null` and `[]` are different answers', () => {
    it('offers no "Duplicate section" row where the wire says null — `/mine`, and every board view that draws no section headings', () => {
      drawBoardWithSections({ duplicateSpaces: null });

      fireEvent.click(screen.getByTestId(`${MENU}-button`));

      expect(screen.queryByTestId(`${MENU}-item-duplicate`)).toBeNull();
    });

    /**
     * ⚠️ THIS IS THE READER THE SHIPPED DEFECT LOST. `writableSpaces()` filters
     * ARCHIVED boards out, so somebody whose only other board is archived gets
     * `[]` — and the old `!isEmpty()` guard read that as "no dialog", taking
     * away "In a new space…", the one destination that would have worked for
     * them.
     */
    it('offers it on an EMPTY list, with "In this space" and "In a new space…" and no "In another space…"', () => {
      drawBoardWithSections({ duplicateSpaces: [] });

      openDuplicateSubmenu();

      expect(screen.getByTestId(`${MENU}-item-duplicate:here`)).toBeTruthy();
      expect(screen.getByTestId(`${MENU}-item-duplicate:new`)).toBeTruthy();
      expect(screen.queryByTestId(`${MENU}-item-duplicate:space`)).toBeNull();
    });

    it('offers "In another space…" once the list names a board that is not this one', () => {
      drawBoardWithSections();

      openDuplicateSubmenu();

      expect(screen.getByTestId(`${MENU}-item-duplicate:space`)).toBeTruthy();
    });

    /**
     * ⚠️ A LIST HOLDING ONLY THIS BOARD IS NOT "ANOTHER BOARD" — `mineOtherDuplicateSpace()`,
     * which is the same rule the dialog's own opening target is derived from.
     * `.length > 0` would draw the row and open a dialog that cannot do what
     * the row says.
     */
    it('does not offer it when the only writable board IS the one being read', () => {
      drawBoardWithSections({ duplicateSpaces: [{ id: 900, name: 'This board' }] });

      openDuplicateSubmenu();

      expect(screen.queryByTestId(`${MENU}-item-duplicate:space`)).toBeNull();
    });
  });

  describe('the dialog opens already answering the row that was pressed', () => {
    it('opens on THIS board for "In this space", and draws neither cross-board note', () => {
      drawBoardWithSections();

      openDialog('here');

      expect(screen.getByTestId('mine-section-duplicate')).toBeTruthy();
      expect(screen.queryByTestId('mine-section-duplicate-note-across')).toBeNull();
      expect(screen.queryByTestId('mine-section-duplicate-note-new')).toBeNull();
    });

    it('opens on the OTHER board for "In another space…", and says so', () => {
      drawBoardWithSections();

      openDialog('space');

      expect(screen.getByTestId('mine-section-duplicate-note-across')).toBeTruthy();
    });

    it('opens on "New space…" for "In a new space…", and says THAT instead', () => {
      drawBoardWithSections();

      openDialog('new');

      expect(screen.getByTestId('mine-section-duplicate-note-new')).toBeTruthy();
      expect(screen.queryByTestId('mine-section-duplicate-note-across')).toBeNull();
    });
  });

  describe('what the copy did — the three branches, one test each', () => {
    /**
     * 1. THE COPY LANDED HERE → redraw. `list-sections.js:1949-1953`'s own
     *    `redrawList()`: the section is on the page the reader is looking at
     *    and only the server knows where it sorts.
     */
    it('redraws the list when the copy landed on the board being read — and neither navigates nor says "Saved"', async () => {
      const fetching = answeringWrite({ success: true, section_id: 77, space_id: 900 });

      drawBoardWithSections();
      openDialog('here');

      await act(async () => {
        fireEvent.click(screen.getByTestId('mine-section-duplicate-go'));
      });

      expect(fetching).toHaveBeenCalledWith('/sections/10/duplicate', expect.anything());
      await waitFor(() => expect(visit).toHaveBeenCalled());
      expect(assign).not.toHaveBeenCalled();
      expect(said).toHaveLength(0);
      // The dialog closed on success, exactly as `UIkit.modal(...).hide()` does.
      expect(screen.queryByTestId('mine-section-duplicate')).toBeNull();
    });

    /**
     * 2. A BOARD THAT DID NOT EXIST A MOMENT AGO → follow it.
     *    `list-sections.js:1955-1962`: "Saved" is the right answer about a
     *    board the reader can already find in the rail; about one this press
     *    invented it leaves them holding a name and no way to it.
     *
     *    ⚠️ `window.location.assign`, NEVER `router.visit` — `/{id}` is
     *    `app.show.legacy`, a plain 301, and Inertia does not fall back to a
     *    full location visit without 409 + `X-Inertia-Location`
     *    (`SpaceCreateHost.tsx:57-67`, proven in a browser).
     */
    it('follows a board the copy invented, with a real document load — and does NOT redraw this page', async () => {
      answeringWrite({ success: true, section_id: 77, space_id: 55 });

      drawBoardWithSections();
      openDialog('new');

      await act(async () => {
        fireEvent.click(screen.getByTestId('mine-section-duplicate-go'));
      });

      await waitFor(() => expect(assign).toHaveBeenCalledWith('/55'));
      expect(visit).not.toHaveBeenCalled();
      expect(said).toHaveLength(0);
    });

    /**
     * 3. ANOTHER BOARD THAT ALREADY EXISTED → say so and change nothing.
     *    `list-sections.js:1964-1970`: reloading to show that nothing changed
     *    would throw away the reader's scroll and every branch they had open.
     */
    it('says "Saved" when the copy went to another existing board — no redraw, no navigation', async () => {
      answeringWrite({ success: true, section_id: 77, space_id: 21 });

      drawBoardWithSections();
      openDialog('space');

      await act(async () => {
        fireEvent.click(screen.getByTestId('mine-section-duplicate-go'));
      });

      await waitFor(() => expect(said).toContainEqual({ message: 'saved', status: 'success' }));
      expect(visit).not.toHaveBeenCalled();
      expect(assign).not.toHaveBeenCalled();
    });

    /**
     * ⚠️ AND A REFUSAL KEEPS THE DIALOG ON SCREEN — vanilla hides the modal
     * inside its `.then()` and leaves it standing on the `.catch()`, so the
     * reader can still see and correct the answers they gave.
     */
    it('flashes the endpoint\'s own sentence on a refusal and leaves the dialog open', async () => {
      answeringWrite({ success: false, error: 'That board is archived.' }, 422);

      drawBoardWithSections();
      openDialog('here');

      await act(async () => {
        fireEvent.click(screen.getByTestId('mine-section-duplicate-go'));
      });

      await waitFor(() => expect(said).toContainEqual({ message: 'That board is archived.', status: 'danger' }));
      expect(screen.getByTestId('mine-section-duplicate')).toBeTruthy();
      expect(visit).not.toHaveBeenCalled();
      expect(assign).not.toHaveBeenCalled();
    });
  });

  /**
   * ⚠️ THE BODY IS ASSERTED HERE TOO, THOUGH `sectionDuplicate.test.ts` OWNS
   * THE TRANSLATION. What that suite cannot see is which SECTION and which
   * BOARD this host handed it: an `onDuplicate` bound to the wrong group, or a
   * `spaceId` read off something other than `pickerSpaceId`, produces a
   * perfectly well-formed body about the wrong row.
   */
  it('posts the pressed section\'s id, and the board being read as the "here" target', async () => {
    const fetching = answeringWrite({ success: true, section_id: 77, space_id: 900 });

    drawBoardWithSections();
    openDialog('here');

    await act(async () => {
      fireEvent.click(screen.getByTestId('mine-section-duplicate-go'));
    });

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/sections/10/duplicate');
    expect(JSON.parse(String(init.body))).toMatchObject({ target_space_id: 900, new_space_name: null });
  });
});

/**
 * F2 — "Manage custom fields", the foot of the column-arrange panel
 * (`list.blade.php:781-793`).
 *
 * ⚠️ `/mine` MUST NEVER DRAW IT, AND CANNOT: that view gates the footer on
 * `!empty($canManage)`, which `MyTasksController` never sets, so the wire
 * answers `manageFields: null` there for ever. The absent-key case is tested
 * beside it because the server half of `columnsChrome` is landing separately —
 * the client has to draw nothing for either absence, or the two halves cannot
 * land in either order.
 */
describe('F2 — Manage custom fields', () => {
  const MANAGE = {
    href: '/spaces/13-marketing-site/settings#tasks-field-list',
    label: 'Manage custom fields',
    glyph: 'fas fa-sliders',
  };

  function openColumnPanel(): void {
    fireEvent.click(screen.getByTestId('mine-list-add-column-trigger'));
  }

  it('draws nothing when the wire carries no columnsChrome at all — the two halves land independently', () => {
    draw();
    openColumnPanel();

    expect(screen.queryByTestId('mine-list-add-column-manage')).toBeNull();
  });

  it('draws nothing when manageFields is null — `/mine`, for ever', () => {
    draw({ columnsChrome: { manageFields: null } });
    openColumnPanel();

    expect(screen.queryByTestId('mine-list-add-column-manage')).toBeNull();
  });

  /**
   * ⚠️ A REAL `<a href>`, WITH THE SERVER'S OWN LABEL AND GLYPH. The label
   * cannot come from `t()` — `app.manage_fields` is in the ROOT lang group,
   * not the `js` one the browser is handed, so a client lookup would print
   * `manage_fields` on screen (this suite's own `PijuT` is the identity
   * function, which is exactly what that failure looks like).
   */
  it('draws the row from the wire, as an anchor carrying the settings href', () => {
    drawOnBoard({ columnsChrome: { manageFields: MANAGE } });
    openColumnPanel();

    const row = screen.getByTestId('mine-list-add-column-manage');

    expect(row.tagName).toBe('A');
    expect(row.getAttribute('href')).toBe(MANAGE.href);
    expect(row.textContent).toContain('Manage custom fields');
    expect(row.querySelector('[data-testid="icon:fas fa-sliders"]')).not.toBeNull();
  });

  /**
   * ⚠️ THE PANEL OVER THE COLUMNS, NOT THE PAGE — `space-panel.js`'s
   * `data-space-settings-open="fields"`, whose own comment is the reason:
   * "leaving the board to add a field loses the horizontal scroll position of
   * the very columns this menu is about".
   */
  it('opens the settings panel over the list on a plain press, and does not navigate', () => {
    const onOpenSettings = vi.fn();

    drawOnBoard({ columnsChrome: { manageFields: MANAGE } }, COLUMNS, onOpenSettings);
    openColumnPanel();

    const row = screen.getByTestId('mine-list-add-column-manage');
    const press = createEvent.click(row, { bubbles: true, cancelable: true });

    fireEvent(row, press);

    expect(onOpenSettings).toHaveBeenCalledWith(MANAGE.href);
    expect(press.defaultPrevented).toBe(true);
    expect(visit).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ AND A MODIFIED PRESS IS THE BROWSER'S — `web/nav.ts`'s `handleVisit`,
   * the guard four React sites had copies or omissions of before it was
   * written once. Blade's own anchor keeps working under ⌘-click; a
   * `Pressable` here would have swallowed it.
   *
   * ⚠️ THIS TEST PRINTS `Not implemented: navigation to another Document` AND
   * THAT NOTICE IS THE POINT. jsdom prints it when a real anchor's default
   * action is allowed to run — which is exactly what is being asserted. The
   * day it stops appearing, `defaultPrevented` below is false for the wrong
   * reason.
   */
  it('leaves a ⌘-click to the browser, so the settings page still opens in a tab', () => {
    const onOpenSettings = vi.fn();

    drawOnBoard({ columnsChrome: { manageFields: MANAGE } }, COLUMNS, onOpenSettings);
    openColumnPanel();

    const row = screen.getByTestId('mine-list-add-column-manage');
    const press = createEvent.click(row, { bubbles: true, cancelable: true, metaKey: true });

    fireEvent(row, press);

    expect(onOpenSettings).not.toHaveBeenCalled();
    expect(press.defaultPrevented).toBe(false);
  });
});

/**
 * The nesting maximum the row engine is handed — `MineRowDragHandlers.maxDepth`.
 *
 * ⚠️ THE DEFECT THIS SUITE EXISTS FOR IS A JOURNEY, NOT A LOAD. `rowDrag.ts`
 * used to read `TaskTree::MAX_DEPTH` off `<script data-page>`: Blade writes that
 * tag ONCE (`inertia.blade.php:536`) and Inertia's runtime only ever READS it
 * (`getInitialPageFromDOM`), so on an SPA it answers for whatever document the
 * browser loaded FIRST. `maxDepth` is `MineWire::PROPS_BY_VIEW['list']`-only —
 * `MinePageReactTest::test_the_board_view_does_not_carry_max_depth` pins the
 * omission — while `/`, `/plan` and `/mine` all sit in `Chrome::REACT_EXACT`, so
 * a reader arriving from Home or the board reaches the list with NO new
 * document and the tag states no maximum. That is the PERMISSIVE answer
 * (`mineRowOrder.ts:186-188`), so the over-deep nest was offered, posted, and
 * refused by the server with a 422. Found by review, 2026-09-18.
 *
 * ⚠️ AND IT IS DRIVEN THROUGH `window.TasksListNest`, WHICH IS A REAL CONSUMER
 * AND NOT A STAND-IN. The seam has two readers and this is the second of them:
 * `web/menu/row.ts:2562` asks `offer(element)` when the ⋯ menu opens and greys
 * its Indent row on `why`. The first — the drag's own `accepts()` — is driven at
 * its own seam in `rowDrag.test.ts`. Nothing here is mocked: `armMineRowDrag`
 * publishes this global for real, off the handlers `ListHost` actually built.
 */
describe('the nesting maximum handed to the row engine', () => {
  interface NestApi {
    offer(element: Element): { why: string | null; out: boolean } | null;
  }

  function nestApi(): NestApi {
    return (window as unknown as { TasksListNest: NestApi }).TasksListNest;
  }

  /** The second row of the group, which is the one with a sibling above it to indent under. */
  function secondRow(): Element {
    return document.querySelector('[data-mine-row-for="2"]') as Element;
  }

  const TWO_ROWS = {
    // ⚠️ `canEdit` ON THE ROW, NOT JUST THE PAGE — `nestOffer()` refuses a row
    // whose `data-can-edit` is `0` outright, which is `ListHost.tsx:1630`'s
    // `row.canEdit === true` and not `MineListProps.canEdit`.
    tasks: [task({ id: 1, title: 'First', canEdit: true }), task({ id: 2, title: 'Second', canEdit: true })],
    listGroups: oneGroup([1, 2]),
  };

  it('is the pages own, and follows it across an Inertia visit', async () => {
    // The reader arrived from a page that states no maximum — Home, or the
    // board — so the list's first render has none either.
    const view = draw(TWO_ROWS);

    await waitFor(() => expect(nestApi()).toBeTruthy());

    // Nothing stated: the depth rule cannot fire and the server decides, which
    // is the fallback `window.TASKS_MAX_DEPTH` always had.
    // The visit lands and React re-renders with the LIST's props. No new
    // document, so `<script data-page>` has not moved — only these have.
    view.rerender(<TestListHost {...defaultProps({ ...TWO_ROWS, maxDepth: 1 })} />);

    // `indentRefusal(true, 0, 0, 1)` — one deeper than top level already
    // reaches the limit, so the ⋯ menu greys its Indent row.
    expect(nestApi().offer(secondRow())?.why).toBe('indent_too_deep');
  });

  it('offers the indent again when the page raises the limit', async () => {
    const view = draw({ ...TWO_ROWS, maxDepth: 1 });

    await waitFor(() => expect(nestApi()).toBeTruthy());

    expect(nestApi().offer(secondRow())?.why).toBe('indent_too_deep');

    view.rerender(<TestListHost {...defaultProps({ ...TWO_ROWS, maxDepth: 4 })} />);

    expect(nestApi().offer(secondRow())?.why).toBe(null);
  });
});

// ⚠️ PLAN B0b — a live redraw is a new `page` with the same rows; the row
// must follow it by value, where it used to keep the title it mounted with.
describe('B0b — a live redraw reaches a row that is already drawn', () => {
  it('a colleague’s new title shows in the row', () => {
    const page = (title: string) => ({
      listGroups: oneGroup([1]),
      tasks: [task({ id: 1, spaceId: 900, canEdit: true, title })],
    });
    const view = draw(page('Before the colleague'));

    expect((screen.getByTestId('mine-row-title-1') as HTMLInputElement).value).toBe('Before the colleague');

    view.rerender(<TestListHost {...defaultProps(page('After the colleague'))} />);

    expect((screen.getByTestId('mine-row-title-1') as HTMLInputElement).value).toBe('After the colleague');
  });
});

// The "text size" appearance setting — `useRootTextScale()`'s own
// `data-text-size` `MutationObserver`. `MineListView`'s column headings
// truncated at "larger" because their words grew (`rem`-scaled `fontSize`)
// while their fixed `flexGrow` share of the table did not; this host is
// the one that reads the root ratio (Tier A has no DOM) and hands it down
// as `textScale`, which widens the table to match.
describe('the root text scale reaches the list', () => {
  afterEach(() => {
    document.documentElement.removeAttribute('data-text-size');
    document.documentElement.style.fontSize = '';
  });

  it('gives a metadata column a bigger flexGrow share at the bigger root font-size — never a wider table', async () => {
    document.documentElement.style.fontSize = '20px'; // 125% of the 16px base
    draw();
    document.documentElement.setAttribute('data-text-size', 'larger');

    // The table itself stays exactly the pane's own width, at any root
    // font-size — see `MineListView.tsx`'s own docblock on why a first
    // attempt at this fix (widening the table) was refused. `label`'s base
    // weight is 15 (`MineColumnHead.tsx`'s own `MINE_COLUMN_WEIGHTS`); at
    // scale 1.25 it is a bigger SHARE of that same width instead — the
    // CORRECTED factor `mineColumnGrowthFactor()` computes off this
    // fixture's own two metadata columns (`label`, `space`), not the naive
    // `15 * 1.25` (`mineColumnGrowthFactor()`'s own docblock on why that
    // under-delivers).
    const expectedScale = mineColumnGrowthFactor(['label', 'space'], 1.25);

    await waitFor(() => {
      const content = screen.getByTestId('mine-list-scroll').firstElementChild as HTMLElement;

      expect(getComputedStyle(content).width).toBe('100%');
      expect(getComputedStyle(screen.getByTestId('mine-list-head-label')).flexGrow).toBe(
        String(mineColumnWeight('label', expectedScale))
      );
    });
  });

  it('leaves every column at its ordinary weight at the default text size', () => {
    draw();

    const content = screen.getByTestId('mine-list-scroll').firstElementChild as HTMLElement;

    expect(getComputedStyle(content).width).toBe('100%');
    expect(getComputedStyle(screen.getByTestId('mine-list-head-label')).flexGrow).toBe('15');
  });
});


// ─────────────────────────────────────────────────────────────────────────
// The empty state — an icon, one sentence, one action.
// ─────────────────────────────────────────────────────────────────────────
describe('empty state', () => {
  beforeEach(() => {
    openQuickAddSpy.mockClear();
    visit.mockClear();
  });

  it('offers Add a task on an empty page, and the press opens quick add', () => {
    draw({ tasks: [], listGroups: [] });

    expect(screen.getByTestId('mine-empty')).toBeTruthy();
    fireEvent.click(screen.getByTestId('mine-empty-action'));

    expect(openQuickAddSpy).toHaveBeenCalledTimes(1);
  });

  it('offers Show completed where only the list\'s default emptied it, and the press asks for done=show', () => {
    draw({ tasks: [], listGroups: [], hiddenDone: true, filters: { ...FILTERS, hideDone: true, hideDoneByDefault: true } });

    expect(screen.getByTestId('mine-empty').textContent).toContain('empty_all_done');
    fireEvent.click(screen.getByTestId('mine-empty-action'));

    expect(openQuickAddSpy).not.toHaveBeenCalled();
    expect(String(visit.mock.calls[0][0])).toContain('done=show');
  });

  it('offers Clear filters under a filter, and the press visits the page without them', () => {
    draw({ tasks: [], listGroups: [], filters: { ...FILTERS, priority: 'high' } });

    fireEvent.click(screen.getByTestId('mine-empty-action'));

    expect(openQuickAddSpy).not.toHaveBeenCalled();
    expect(visit).toHaveBeenCalledTimes(1);
    const url = String(visit.mock.calls[0][0]);
    expect(url).not.toContain('priority');
    expect(url).toContain('reset=1');
  });
});
