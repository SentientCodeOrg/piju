/**
 * The bits of `Mine.tsx` the server cannot decide: that the masthead draws
 * the count chip through the app-bar portal — `tChoice('task_count', total)`
 * when the true total is known, `tChoice('task_count_more', loaded)` when
 * paging hid it — that quick add/AI-assist/the settings gear draw (or do
 * not) exactly as `mast.quickAdd` says, that pressing quick add/AI-assist
 * calls `window.TasksQuickAdd.open()`/`window.TasksPlanWithAi.open()`
 * through `web/seams.ts` (never a `data-*` attribute, and never throwing
 * when neither global is on the document), that the settings gear makes an
 * INERTIA visit rather than a full load — it navigates at all only as a
 * checked deferral, see `Mine.tsx`'s own docblock — that
 * `useChrome` names no rail key, that the toolbar's view switch (STAGE 3:
 * BOTH tabs, list and board) renders a real `<Link>` now that
 * `config('tasks.react_mine')` gives the board a React destination too, and
 * that `Mine.tsx` renders exactly one of `<ListHost>`/`<BoardHost>` on
 * `props.view`, handing it the whole props object (and nothing narrower).
 *
 * ⚠️ `ListHost`/`BoardHost` ARE BOTH MOCKED, DELIBERATELY. They are other
 * batches' files (`resources/js/web/app/mine/ListHost.tsx` /
 * `BoardHost.tsx`), each reading its own seams and needing a much larger,
 * view-shaped fixture (`sections`/`columnOrder`/`listGroups` for the list;
 * `byArea`/`laneOrder`/`chrome` for the board) to exercise correctly — none
 * of which this file is testing. Mocking both keeps this suite about what
 * `Mine.tsx` itself decides: WHICH of the two it renders, and that whichever
 * one is rendered receives `page={props} icon={icon}` and nothing narrower,
 * asserted by inspecting the mock's own received props.
 *
 * ⚠️ `PijuT` IS STUBBED WITH THE REAL `js`-GROUP SOURCE STRINGS for the four
 * keys this screen actually calls (`task_count`, `task_count_more` —
 * checked against `lang/en/app.php`'s `js` block; `workspace_lens_narrowed`,
 * `workspace_lens_clear` — checked to be OUTSIDE it, see `Toolbar.tsx`'s own
 * docblock), so `tChoice()` (imported for real, never mocked) does its own
 * real branch selection and `:count`/`:name` substitution — a stronger,
 * more honest check than asserting a bare key name.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, as `Activity.test.tsx`
 * and `Files.test.tsx` do — `AppBarPage` portals into them and draws nothing
 * when they are absent, which would make the masthead assertions pass for
 * the wrong reason.
 *
 * ⚠️ `Link` IS MOCKED AS A PLAIN ANCHOR CARRYING `data-inertia` AND
 * FORWARDING EVERY OTHER PROP, the same shape `Activity.test.tsx` uses — so
 * `ViewSwitch`'s own `data-testid` per tab survives the mock and a real `<a>`
 * (no `data-inertia`) is distinguishable from it.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { listHostSpy, boardHostSpy, calendarHostSpy, agendaHostSpy, timelineHostSpy, matrixHostSpy, filterPickerSpy } = vi.hoisted(() => ({
  matrixHostSpy: vi.fn(),
  listHostSpy: vi.fn(),
  boardHostSpy: vi.fn(),
  calendarHostSpy: vi.fn(),
  agendaHostSpy: vi.fn(),
  timelineHostSpy: vi.fn(),
  filterPickerSpy: vi.fn(),
}));

vi.mock('@inertiajs/react', () => ({
  Link: ({
    href,
    className,
    children,
    preserveState: _preserveState,
    ...rest
  }: {
    href: string;
    className?: string;
    children: React.ReactNode;
    preserveState?: boolean;
  }) => (
    <a href={href} className={className} data-inertia {...rest}>
      {children}
    </a>
  ),
  // The gear's destination is an Inertia screen, so the gear makes an Inertia
  // visit — see its own test below for why that is the assertion rather than
  // `window.location.assign`.
  router: { visit: vi.fn() },
}));

vi.mock('../../../app/mine/ListHost', () => ({
  ListHost: (props: { page: unknown; icon: (glyph: string) => React.ReactNode }) => {
    listHostSpy(props);

    return <div data-testid="list-host-mock" />;
  },
}));

// ⚠️ `BoardHost` IS MOCKED FOR THE IDENTICAL REASON `ListHost` IS — stage 3's
// own file, reading `window.TASKS_*` and needing a much larger board-shaped
// fixture (`byArea`, `laneOrder`, `sections`, `boardChrome`, …) none of which
// this file is testing. Mocking it keeps this suite about what `Mine.tsx` itself
// decides: which of the two hosts it renders, on `props.view`, and that
// whichever one gets rendered receives the whole props object unnarrowed —
// see `BoardHost.test.tsx` for the board's own container tests.
vi.mock('../../../app/mine/BoardHost', () => ({
  BoardHost: (props: { page: unknown; icon: (glyph: string) => React.ReactNode }) => {
    boardHostSpy(props);

    return <div data-testid="board-host-mock" />;
  },
}));

// ⚠️ `CalendarHost`/`AgendaHost` ARE BOTH MOCKED, FOR THE IDENTICAL REASON
// `ListHost`/`BoardHost` ARE — stage 4b's own addition. `AgendaHost.tsx` is
// this same batch's file, but its OWN container behaviour (the six seams,
// the drag wiring, the composer) has its own, much larger test file
// (`AgendaHost.test.tsx`); what belongs HERE is only the one thing `Mine.tsx`
// itself now decides that it did not before — WHICH of the two calendar-shaped
// hosts renders, on `props.calendar.mode`, with the whole (unnarrowed) props
// object either way.
vi.mock('../../../app/mine/CalendarHost', () => ({
  CalendarHost: (props: { page: unknown; icon: (glyph: string) => React.ReactNode }) => {
    calendarHostSpy(props);

    return <div data-testid="calendar-host-mock" />;
  },
}));

vi.mock('../../../app/mine/AgendaHost', () => ({
  AgendaHost: (props: { page: unknown; icon: (glyph: string) => React.ReactNode }) => {
    agendaHostSpy(props);

    return <div data-testid="agenda-host-mock" />;
  },
}));

// ⚠️ `TimelineHost` IS MOCKED FOR THE IDENTICAL REASON THE OTHER FOUR ARE —
// stage 5's own addition. That host computes the whole chart (row assembly,
// bar placement, the two graph algorithms) and arms a drag engine; it has its
// own, much larger test file (`TimelineHost.test.tsx`). What belongs HERE is
// only what `Mine.tsx` itself decides: that `?view=timeline` renders THIS host
// and no other, with the whole props object.
//
// ⚠️ AND THE TYPE EXPORT HAS TO SURVIVE THE MOCK. `Mine.tsx` imports
// `MineTimelineChrome` from the same module; a factory returning only the
// component would leave the screen's own union without its chrome type at
// runtime — harmless for a `type` import, which is erased, but stated here so
// the next person adding a VALUE export to that module knows to add it below.
vi.mock('../../../app/mine/TimelineHost', () => ({
  TimelineHost: (props: { page: unknown; icon: (glyph: string) => React.ReactNode }) => {
    timelineHostSpy(props);

    return <div data-testid="timeline-host-mock" />;
  },
}));

// The matrix host has its own suite (`MatrixHost.test.tsx`); this file says only
// that `?view=matrix` reaches it, with the page, and that the toolbar drops Group.
vi.mock('../../../app/mine/MatrixHost', () => ({
  MatrixHost: (props: { page: unknown }) => {
    matrixHostSpy(props);

    return <div data-testid="matrix-host-mock" />;
  },
}));

/**
 * ⚠️ A PASS-THROUGH SPY, NOT A STAND-IN — G5. `FilterPicker` is the one
 * toolbar member that reads a prop a later page can widen (`spaces`, one of
 * `MineWire::MERGED_KEYS`), and this file's two picker tests below exercise
 * the REAL component and the REAL `MinePickerGroup` coordination (the shared
 * open panel, the §2.2 DOM order). Replacing it with a stub would take those
 * two tests with it, so the factory imports the original and renders it,
 * recording only what it was handed.
 */
vi.mock('../../../app/mine/FilterPicker', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../app/mine/FilterPicker')>();

  return {
    ...actual,
    FilterPicker: (props: React.ComponentProps<typeof actual.FilterPicker>) => {
      filterPickerSpy(props);

      return <actual.FilterPicker {...props} />;
    },
  };
});

import { router } from '@inertiajs/react';

import Mine from '../Mine';
import { forgetHere, readHere } from '../../../chrome/here';
import type { MastAudience } from '@piju/ui/components/app/index';
import type { AccessWire, MastWire } from '../../../app/board/MastHost';
import type {
  MineArmSummary,
  MineAssignedSummary,
  MineBoardChrome,
  MineCalendarChrome,
  MineFilters,
  MineGrouping,
  MinePeople,
  MineSort,
  MineSortQuery,
  MineTaskRow,
  MineToolbarChrome,
  MineToolbarLabels,
  MineWorkspaces,
} from '../../../app/mine/props';

/** `React.ComponentProps<typeof Mine>` narrowed to one union member — `Extract` distributes over a union where `Partial` alone would not (it would keep only the two members' COMMON keys). */
type ListProps = Extract<React.ComponentProps<typeof Mine>, { view: 'list' }>;
type BoardProps = Extract<React.ComponentProps<typeof Mine>, { view: 'board' }>;
type TimelineProps = Extract<React.ComponentProps<typeof Mine>, { view: 'timeline' }>;

const SOURCE: Record<string, string> = {
  task_count: '{0} No tasks|{1} 1 task|[2,*] :count tasks',
  task_count_more: '{0} No tasks|{1} :count+ task|[2,*] :count+ tasks',
  workspace_lens_narrowed: 'Showing :name only.',
  workspace_lens_clear: 'Show every workspace',
};

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';

  listHostSpy.mockClear();
  filterPickerSpy.mockClear();
  boardHostSpy.mockClear();
  calendarHostSpy.mockClear();
  agendaHostSpy.mockClear();
  // ⚠️ STAGE 5C'S OWN ADDITION — the fetch-more regression pin below is the
  // first test in this file to call `router.visit` from somewhere other than
  // the settings-gear test, and without this, that call would leak into
  // whichever test runs next and falsify its own `not.toHaveBeenCalled()`.
  // `router.visit` is a GENERIC method on the real `Router` class, so it is
  // cast through `unknown` here rather than typed with `vi.mocked()` — the
  // mock's own methods (`mockClear`) are not part of that generic signature.
  (router.visit as unknown as { mockClear: () => void }).mockClear();
  forgetHere();

  // See this file's own docblock. Generic `:param` substitution, matching
  // what the REAL generated `PijuT` does for an ordinary string — harmless
  // ahead of `tChoice()`'s own parsing for a choice one too, since neither
  // of its branch markers (`{n}`, `[a,b]`) ever contains a `:name` token.
  (window as unknown as Record<string, unknown>).PijuT = (key: string, params?: Record<string, string | number>) => {
    let text = SOURCE[key] ?? key;

    for (const name of Object.keys(params ?? {})) {
      text = text.split(':' + name).join(String((params ?? {})[name]));
    }

    return text;
  };

  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { ...window.location, assign: vi.fn(), search: '', pathname: '/mine' },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as unknown as Record<string, unknown>).PijuT;
  delete (window as unknown as Record<string, unknown>).TasksQuickAdd;
  delete (window as unknown as Record<string, unknown>).TasksPlanWithAi;
  forgetHere();
});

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

const SORT: MineSort = { key: 'label', direction: 'asc', sorts: [{ key: 'label', direction: 'asc' }] };
const GROUPING: MineGrouping = { key: 'section' };
const OWN_SUMMARY: MineArmSummary = { count: 0, total: 0 };
const ASSIGNED_SUMMARY: MineAssignedSummary = { count: 0, total: 0, label: 'Assigned to you' };

// ⚠️ `board.inertia: true` — REVISED AT STAGE 3. `MineScreen::chrome()` used
// to patch only the `'list'` entry's `inertia` flag (`SpaceTabs::REACT_VIEWS`
// names neither `list` nor `board`), so pressing "Board" from the React list
// was a full document load. Stage 3 widens `rendersReact()` to the board and,
// with it, the tab patch — a fixture carrying the OLD `board.inertia: false`
// would now be testing a behaviour the server no longer produces. See "the
// toolbar" below for the assertion this fixture feeds.
const TABS = {
  label: 'View',
  items: [
    { key: 'board', glyph: 'fas fa-table-columns', label: 'Board', href: '/mine?view=board', current: false, inertia: true },
    { key: 'list', glyph: 'fas fa-list', label: 'List', href: '/mine', current: true, inertia: true },
    { key: 'calendar', glyph: 'fas fa-calendar-days', label: 'Calendar', href: '/mine?view=calendar', current: false, inertia: false },
  ],
};

/**
 * ⚠️ `kind: 'mine' as const` — THE DISCRIMINANT, AND `as const` BECAUSE THE
 * SPREADS BELOW WOULD OTHERWISE WIDEN IT. `MineScreen::mast()` states it on
 * the wire so `Mine.tsx` can tell `/mine`'s masthead from a board's without
 * sniffing for a key (see that file's own `MineMastWire` docblock); every
 * `{ ...MAST, … }` override in this file inherits it from here, and a bare
 * `'mine'` string would infer as `string` and satisfy neither arm.
 */
const MAST = {
  kind: 'mine' as const,
  title: 'My tasks',
  personalNote: {
    glyph: 'fas fa-user',
    markGlyph: 'fas fa-circle-info',
    word: 'Personal',
    title: 'Personal — only you',
    body: 'Only you can see this board.',
    points: [
      { glyph: 'fas fa-table-columns', text: 'Only you see this board.' },
      { glyph: 'fas fa-user-group', text: 'Nobody else can be added to it.' },
    ],
  },
  quickAdd: {
    add: { glyph: 'fas fa-circle-plus', label: 'Add task', tooltip: 'Add a task · Q' },
    aiAssist: { glyph: 'fas fa-wand-magic-sparkles', label: 'Extract with AI', tooltip: 'Turn a brief into tasks' },
  },
  settings: { href: '/mine/settings', label: 'Settings', glyph: 'fas fa-gear' },
};

/** The 27 `__()` calls `ScheduleChrome::for()` makes — values are not asserted here, only the shape. */
const SCHEDULE_LABELS = {
  due: 'Due',
  start: 'Start',
  end: 'Ends',
  dueTime: 'Time',
  zoneNote: 'Times are your own clock, Europe/Rome (UTC+02:00).',
  allDay: 'All day',
  tabDate: 'Date',
  tabDuration: 'Duration',
  quickToday: 'Today',
  quickTomorrow: 'Tomorrow',
  quickNextWeek: 'Next week',
  quickTonight: 'Tonight',
  previousMonth: 'Previous month',
  thisMonth: 'This month',
  nextMonth: 'Next month',
  reminder: 'Reminder',
  clear: 'Clear',
  ok: 'OK',
  repeat: 'Repeat',
  repeatEvery: 'Every',
  repeatOnDays: 'On',
  repeatMode: 'Mode',
  repeatOnSchedule: 'On schedule',
  repeatAfterCompletion: 'After completion',
  repeatEndsNever: 'Never',
  repeatEndsOn: 'Ends on',
  repeatMaxOccurrences: 'After',
};

/** `toolbarChrome.labels` — the stage 6 fix round's forty-eight resolved words. Values are not asserted here, only the shape `tsc` requires of every fixture. */
const TOOLBAR_LABELS: MineToolbarLabels = {
  addFilter: 'Add filter',
  addSort: 'Add sort',
  anyAssignee: 'Any assignee',
  anyCreator: 'Any creator',
  anyDue: 'Any time',
  anyField: 'Any field',
  anyLabel: 'Any label',
  anyPriority: 'Any priority',
  anySpace: 'Any space',
  anyTime: 'Any time',
  clearFilters: 'Clear',
  clearGrouping: 'Back to sections',
  clearSorts: 'Clear',
  completedOn: 'Completed on',
  completionStatus: 'Completion status',
  createdBy: 'Created by',
  createdByMe: 'Created by me',
  createdOn: 'Created on',
  creatorUnknown: 'Unknown',
  customField: 'Custom field',
  fieldAnyAnswer: 'Any answer',
  fieldCondition: 'Condition',
  fieldMatches: 'Matches',
  fieldNoAnswer: 'No answer',
  fieldValue: 'Value',
  fieldValuePlaceholder: 'Value…',
  filterDue: 'Due',
  group: 'Group',
  modifiedOn: 'Modified on',
  moveSortDown: 'Move down',
  moveSortUp: 'Move up',
  noMoreFilters: 'Nothing more to add.',
  quickFilters: 'Quick filters',
  removeFilter: 'Remove filter',
  removeSort: 'Remove sort',
  reorderSort: 'Drag to reorder, or use the arrow keys',
  space: 'Space',
  unlabelled: 'No label',
  windowDated: 'Has a date',
  windowFinished: 'Finished',
  windowLastMonth: 'Last month',
  windowLastWeek: 'Last week',
  windowNextMonth: 'Next month',
  windowNextWeek: 'Next week',
  windowOverdue: 'Overdue',
  windowToday: 'Today',
  windowUndated: 'No date',
  windowUnfinished: 'Unfinished',
  quickOn: 'on',
};

/** `toolbarChrome` — the twelfth chrome key, now required on every fixture (`Mine.tsx`'s own `MineScreenChrome`). An empty-everything toolbar: no sort, no grouping override, no saved views — enough for `Mine.tsx`'s own branch, never for `Toolbar.tsx`'s (that file's own tests build a fuller one). */
const TOOLBAR_CHROME: MineToolbarChrome = {
  sortRows: [],
  sortAdd: [],
  groupOptions: [],
  quickChips: [],
  filtersClearHref: '/mine',
  savedViews: {
    presets: [],
    rows: [],
    nameMax: 120,
    kinds: {
      board: { icon: 'fas fa-table-columns', label: 'Board' },
      list: { icon: 'fas fa-list', label: 'List' },
      calendar: { icon: 'fas fa-calendar-days', label: 'Calendar' },
      timeline: { icon: 'fas fa-timeline', label: 'Timeline' },
    },
    title: 'Saved views',
    saveThis: 'Save this view',
    nameHint: 'Name this view',
    how: 'Choose filters, a sort or a grouping, then save.',
    stockHow: 'Already matches a stock view.',
    rename: 'Rename',
    update: 'Update',
    delete: 'Delete',
    setDefault: 'Set as default',
    unsetDefault: 'Unset default',
    unavailable: 'Not available',
    save: 'Save',
    failed: 'Could not save.',
    deleteTitle: 'Delete :name?',
    deleteBody: 'This cannot be undone.',
    deleteConfirm: 'Delete',
    overwriteTitle: 'Overwrite :name?',
    overwriteBody: 'This replaces its filters, sort and grouping.',
    overwriteConfirm: 'Overwrite',
  },
  labels: TOOLBAR_LABELS,
  sortsCountLabel: 'sort',
  filtersCountLabel: 'filter',
};

function row(overrides: Partial<MineTaskRow> & { id: number }): MineTaskRow {
  return { title: `Task ${overrides.id}`, spaceId: 1, ...overrides };
}

/** Every field common to both views' props, `Mine.tsx`'s own `MineScreenChrome` plus `AppScreenProps` — factored out once so `fixture()`/`boardFixture()` do not restate it twice and drift. */
function commonFixture() {
  return {
    title: 'My tasks',
    url: '/mine',
    flash: null,
    // ⚠️ `as const` — N1's fix. `AppScreenProps.appShell` is the LITERAL
    // `true`, and a bare `true` inside a function with no return-type
    // annotation infers the WIDENED `boolean` (TypeScript only narrows to a
    // literal type when a surrounding CONTEXTUAL type asks for one, which
    // this function's own return position does not supply). `fixture()`/
    // `boardFixture()` then spread this into a literal that DOES have a
    // contextual type (`ListProps`/`BoardProps`), and `tsc` refused
    // `boolean` where `true` was required.
    appShell: true as const,
    bodyClass: 'tasks-page',

    // `App\Services\ScheduleChrome::for()` — the panel's own bundle. Read
    // whichever host is mocked below never reads it, but both hosts' own
    // `page` type requires it (`tsc` would refuse a fixture missing it).
    schedule: { allDayHour: 9, today: '2026-09-10', labels: SCHEDULE_LABELS },

    scope: 'all' as const,
    sort: SORT,
    filters: FILTERS,
    // ⚠️ NOT `as const` — `MineSortQuery` is `{sort:string} | []`, a MUTABLE
    // empty tuple; `as const` would infer `readonly []`, which a mutable
    // array type refuses. And NOT left bare either, despite what this
    // comment used to claim: a bare `[]`, with no contextual type at this
    // shared helper's own return position, widens to `never[]` — assignable
    // to NEITHER arm (`never[]` has `length: number`; the tuple `[]` allows
    // only zero) — `tsc` was red on both `fixture()` and `boardFixture()`'s
    // own return statements over this, masked behind `people`'s identical
    // bug until that one was cast and this one stopped being hidden behind
    // it. `as MineSortQuery` names the real type so the literal is checked
    // against it directly, same fix as `people` below.
    sortQuery: [] as MineSortQuery,

    savedViews: [],
    savedViewCurrent: null,
    savedViewState: '',
    bareUrlClaimed: false,

    workspaceColumn: false,
    // ⚠️ `as MineWorkspaces` — same reason as `sortQuery`/`people`: a bare
    // `[]` here, in this shared helper with no contextual type of its own,
    // widens to `never[]`, which satisfies neither arm of `Record<string,
    // string> | []` once unioned with `over`'s own optional override.
    workspaces: [] as MineWorkspaces,
    workspaceLens: null,
    lensNote: null,

    rememberState: null,
    rememberSpaceId: 1,
    liveSpaceIds: [1],

    canEdit: true as const,
    editableSpaceIds: [1],
    translations: {},

    labels: [],
    mineLabels: [],
    spaces: [],
    space: { id: 1, name: 'My tasks' },

    readerNow: '2026-09-09T09:00:00+00:00',

    cursor: null,
    hasMore: false,
    truncated: false,
    ceiling: 258,
    displayCap: 900,
    total: 27,
    ownSummary: OWN_SUMMARY,
    assignedSummary: ASSIGNED_SUMMARY,

    tasks: [],
    assignedGroup: { tasks: [] },
    // ⚠️ `as MinePeople`, NOT LEFT TO INFER — `commonFixture()` has no return
    // type of its own (`fixture()`/`boardFixture()` each supply their own
    // contextual type at their OWN return statement, which this shared helper
    // never reaches), so a bare `[]` here widens to `never[]`, not the empty
    // TUPLE `MinePeople`'s own `[]` arm names. `never[]` has `length: number`;
    // the tuple `[]` allows only zero — spread into `fixture()`/`boardFixture()`
    // alongside `over`'s own optional `people?: MinePeople`, the union of the
    // two read `never[] | Record<string, MinePerson>`, and `tsc` refused it
    // (`Target allows only 0 element(s) but source may have more`). `[]` is
    // still exactly right at runtime — `MinePeople`'s own docblock: "ships as
    // an array when empty" is what `MineWire` actually sends — only the
    // WIDENING was wrong.
    people: [] as MinePeople,

    mast: MAST,
    tabs: TABS,
    notices: [],
    columns: [],
    toolbarChrome: TOOLBAR_CHROME,
    // `/mine` draws no "Duplicate section" dialog at all — `MyTasksController`
    // never sets `duplicateSpaces`, so `MineScreen` answers `null` rather than
    // the empty array a board with nowhere to copy to would send. See
    // `MineScreenChrome.duplicateSpaces`'s own docblock on why those two are
    // not the same answer.
    duplicateSpaces: null,
    // ⚠️ `manageFields: null` IS `/mine`'s ANSWER FOR EVER, not a thin
    // fixture: `list.blade.php:781` gates that footer on
    // `!empty($canManage) && isset($space)` and `MyTasksController` sets
    // neither. A board sets both; `ListHost.test.tsx` is where the non-null
    // arm is drawn.
    columnsChrome: { manageFields: null },
  };
}

/** `ListProps` — `commonFixture()` plus the list's own 17-key data shape and its two extra chrome strings. `ListHost`'s own list-shaped fields are included even though the mock never reads them (`tsc` still requires them). */
function fixture(over: Partial<ListProps> = {}): ListProps {
  return {
    ...commonFixture(),
    view: 'list',
    pinned: [],
    sortOptions: ['label', 'due'],
    grouping: GROUPING,
    groupOptions: ['label'],
    sectionNames: [],

    fetchMoreOnly: ['tasks', 'assignedGroup', 'cursor', 'hasMore', 'truncated'],

    sections: [],
    columnOrder: [],
    fields: [],
    fieldValues: [],
    colourMap: [],
    assignable: [],
    pickerSpaceId: 1,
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

    emptyText: 'Nothing here yet.',
    truncatedNote: null,

    ...over,
  };
}

/** `BoardProps` — `commonFixture()` plus `MineBoardProps`'s own 17-key shape and `MineScreen::boardChrome()`'s bundle, stage 3's own addition. A board with no sections, no lanes and every board-only string blank — enough for `Mine.tsx`'s own branch, never for `BoardHost`'s (mocked; see `BoardHost.test.tsx` for that fixture). */
function boardFixture(over: Partial<BoardProps> = {}): BoardProps {
  // ⚠️ `boardChrome`, NEVER `chrome` — N1's fix. See `BoardScreenProps`'s own
  // docblock in `Mine.tsx`: `chrome` is already `App\Services\Chrome`'s
  // shared rail object on every Inertia screen, and this fixture used to
  // build the SAME wrong belief the first draft of `Mine.tsx` shipped with.
  const boardChrome: MineBoardChrome = {
    unsectioned: 'Unsectioned',
    addSection: 'Add section',
    addTask: 'Add task',
    sectionAddTask: 'Add',
    columnActions: 'Column actions',
    dragHint: 'Drag',
    sectionName: 'Section name',
    doneSection: 'Done column',
    moveColumn: 'Move column',
    moveLeft: 'Move left',
    moveRight: 'Move right',
    hideLane: 'Hide',
    hideLaneLast: 'Cannot hide the last column',
    hiddenLanes: 'Hidden columns',
    details: { label: 'Board details', title: 'Card details', choices: [], everyone: null },
    hint: null,
  };

  return {
    ...commonFixture(),
    view: 'board',
    sortOptions: ['manual'],
    grouping: GROUPING,
    groupOptions: ['section'],

    fetchMoreOnly: [],

    sections: [],
    byArea: [],
    laneOrder: [],
    fields: [],
    fieldValues: [],
    colourMap: [],
    assignable: [],
    pickerSpaceId: 1,
    repeats: [],
    blocked: [],
    hiddenLanes: [],
    cardDetailChoices: [],
    cardDetails: [],
    cardEveryone: [],
    canSetDefault: false,

    boardChrome,

    ...over,
  };
}

/** `React.ComponentProps<typeof Mine>` narrowed to the calendar member — stage 4b's own addition, `AgendaHost`/`CalendarHost`'s shared shape. */
type CalendarProps = Extract<React.ComponentProps<typeof Mine>, { view: 'calendar' }>;

/**
 * `CalendarProps` — `commonFixture()` plus `MineCalendarProps`'s own shape and
 * `MineScreen::calendarChrome()`'s bundle. Defaults to `month`, the same mode
 * `MyTasksController`'s own fallback resolves to on a bare `?view=calendar`
 * (`CalendarPreference::FALLBACK_MODE`) — a test wanting `day`/`days` passes
 * `{ calendar: { mode: 'day', … } }` and gets `AgendaHost`, exactly as
 * `Mine.tsx`'s own new ternary decides.
 */
function calendarFixture(over: Partial<CalendarProps> = {}): CalendarProps {
  const calendarChrome: MineCalendarChrome = {
    details: { label: 'Month', icon: 'fas fa-calendar-days', windowTitle: 'View', title: 'Calendar details', modes: [], choices: [], everyone: null },
    nav: { label: 'September 2026', previous: { href: '/mine?cal=month', label: 'Previous month' }, next: { href: '/mine?cal=month', label: 'Next month' }, today: { href: '/mine?cal=month', label: 'Today' }, here: true, hint: null, span: null },
    grid: {
      openDay: 'Open :date',
      addTaskOn: 'Add a task on :date',
      noDueDate: 'No due date',
      undatedDropHint: 'Drop a task here to remove its due date',
      googleEvent: 'Google Calendar event',
      year: { keys: '', scale: 'How much is due', nothing: 'Nothing is due in :year.', steps: [] },
    },
    plan: { href: '/plan', label: 'Plan my day', glyph: 'fas fa-wand-magic-sparkles' },
  };

  return {
    ...commonFixture(),
    view: 'calendar',
    // `MineCommonProps`'s own sort/group/fetch-more fields — `commonFixture()`
    // sets none of them (`fixture()`/`boardFixture()` each supply their own);
    // the calendar reads none of these either, so `boardFixture()`'s own
    // values stand in unchanged.
    sortOptions: ['manual'],
    grouping: GROUPING,
    groupOptions: ['section'],
    fetchMoreOnly: [],
    calendar: { mode: 'month', anchor: '2026-09-01T00:00:00+00:00', gridStart: '2026-08-31', gridEnd: '2026-10-04', span: 3, now: '2026-09-09T09:00:00+00:00' },
    byDate: [],
    spanRows: [],
    spanChips: [],
    barChips: [],
    agenda: null,
    daysAgenda: null,
    year: null,
    undated: [],
    detailChoices: [],
    details: [],
    canSetDefault: false,
    everyone: [],
    newTaskMinutes: null,
    timeBlocks: false,
    openRun: null,
    blockLogTime: false,
    fields: [],
    assignable: [],
    people: [] as MinePeople,

    calendarChrome,
    truncatedNote: null,
    emptyText: '',
    boardChrome: null,

    ...over,
  };
}

function draw(over: Partial<ListProps> = {}) {
  return render(<Mine {...fixture(over)} />);
}

/**
 * `App\Services\SpaceMast::for()`'s own payload plus the discriminant — the
 * masthead a BOARD carries, which `Mine.tsx` draws through `MastHost` from
 * work-surfaces page 12 on.
 *
 * ⚠️ INERT AGAINST A REAL REQUEST, AND DELIBERATELY EXERCISED ANYWAY. Nothing
 * sends `kind: 'board'` today — the board is still Blade — so this fixture is
 * the only thing standing between "the masthead swap was written" and "the
 * masthead swap works". Everything it carries is `SpaceMast::for()`'s real
 * shape, `MastHost.test.tsx`'s own `MAST` read key for key.
 *
 * ⚠️ `workspace`/`bin` ARE NON-NULL HERE, unlike in `MastHost.test.tsx`: this
 * is the fixture that proves F2's two pieces of chrome travel all the way from
 * this screen's wire to the bar, which a `null` pair could not.
 */
/**
 * `SpaceMast::for()`'s own audience bundle, lifted out of `BOARD_MAST` so a
 * test can vary it — `MastWire.audience` is NULLABLE, so spreading it straight
 * off the fixture makes every member optional and `tsc` refuses the result.
 */
const AUDIENCE: MastAudience = {
  word: 'Private',
  label: 'Private — chosen people only',
  glyph: 'fas fa-lock',
  count: 2,
  countLabel: '2 people can see this',
  faces: [],
};

const BOARD_MAST: MastWire & { kind: 'board' } = {
  kind: 'board',
  spaceId: 13,
  spaceUrl: '/spaces/13-marketing-site',
  name: 'Marketing site',
  description: '',
  face: { kind: 'class', class: 'fas fa-table-columns', emoji: null, url: null },
  color: '#667eea',
  personal: false,
  personalMine: false,
  canManage: true,
  workspace: { name: 'Acme', label: 'Workspace', glyph: 'fas fa-building' },
  bin: { href: '/spaces/13-marketing-site?view=trash', label: 'Trash', glyph: 'fas fa-trash-can' },
  audience: AUDIENCE,
  personalNote: null,
  pin: { on: false, label: 'Pin to the rail', endpoint: '/spaces/13/pin' },
  settingsHref: '/spaces/13-marketing-site/settings',
  back: { href: '/spaces', label: 'Spaces' },
  quickAdd: {
    add: { glyph: 'fas fa-circle-plus', label: 'Add task', tooltip: 'Add a task · Q' },
    aiAssist: { glyph: 'fas fa-wand-magic-sparkles', label: 'Extract with AI', tooltip: 'Turn a brief into tasks' },
  },
  writes: {
    update: '/spaces/13/update',
    icon: '/spaces/13/icon',
    iconRemove: '/spaces/13/icon/remove',
    visibility: '/spaces/13/visibility',
    members: '/spaces/13/members',
    membersRemove: '/spaces/13/members/remove',
    teams: '/spaces/13/teams',
    teamsRemove: '/spaces/13/teams/remove',
  },
  labels: {
    iconAndColour: 'Icon and colour',
    spaceName: 'Name',
    spaceDescription: 'Description',
    descriptionPlaceholder: 'Add a description',
    colour: 'Colour',
    colourCustom: 'Custom',
    icon: 'Icon',
    faceIcon: 'Icon',
    faceEmoji: 'Emoji',
    facePicture: 'Picture',
    emojiOwn: 'Your own',
    emojiNone: 'No emoji',
    search: 'Search',
    searchNone: 'Nothing matches that.',
    pictureChoose: 'Choose a picture',
    pictureRemove: 'Remove picture',
    save: 'Save',
    access: 'Access',
    whoCanSee: 'Who can see',
    members: 'Members',
    teams: 'Teams',
    copyLink: 'Copy link',
    publishManage: 'Publish & manage',
    settings: 'Settings',
    spaces: 'Spaces',
    pin: 'Pin',
    unpin: 'Unpin',
    saveFailed: 'Something went wrong.',
  },
};

/**
 * `App\Services\SpaceMast::access()`'s own return — the `Inertia::optional()`
 * prop that is ABSENT on a board's first render and arrives only after the
 * audience chip has asked for it.
 *
 * ⚠️ DELIBERATELY THE THINNEST LEGAL ONE. Every list is empty and `canManage`
 * is false, which is exactly what `AccessRoster` draws with no add row at all
 * — the shape `MastHost.test.tsx` proves must not throw. Nothing here is about
 * the roster's own behaviour; it is about the prop ARRIVING.
 */
const ACCESS_WIRE: AccessWire = {
  canManage: false,
  visibility: { value: 'private', choices: [] },
  members: [],
  teams: [],
  assignable: [],
  grantableTeams: [],
  memberRoles: [],
  addMemberRoles: [],
  teamRoles: [],
  empty: { members: 'Nobody yet', teams: 'No teams yet' },
  lockedNote: '',
  labels: { addMember: 'Add', addTeam: 'Add', role: 'Role', add: 'Add', removeMember: 'Remove', revokeTeam: 'Revoke' },
};

/** The same list payload `draw()` builds, arrived at by a board path and carrying a board's masthead. */
function drawWithBoardMast(over: Partial<ListProps> = {}) {
  return render(<Mine {...fixture({ url: '/spaces/13-marketing-site', mast: BOARD_MAST, ...over })} />);
}

function drawBoard(over: Partial<BoardProps> = {}) {
  return render(<Mine {...boardFixture(over)} />);
}

function drawCalendar(over: Partial<CalendarProps> = {}) {
  return render(<Mine {...calendarFixture(over)} />);
}

/**
 * `TimelineProps` — `commonFixture()` plus `MineTimelineProps`'s own 14-key
 * shape and `MineScreen::timelineChrome()`'s nine strings. An empty chart is
 * enough for `Mine.tsx`'s own branch and useless for `TimelineHost`'s (mocked;
 * see `TimelineHost.test.tsx` for a chart with every shape of row on it).
 */
function timelineFixture(over: Partial<TimelineProps> = {}): TimelineProps {
  return {
    ...commonFixture(),
    view: 'timeline',
    sortOptions: ['manual'],
    grouping: GROUPING,
    groupOptions: ['section'],

    fetchMoreOnly: [],
    emptyText: 'Nothing here yet',
    truncatedNote: null,
    boardChrome: null,

    sections: [],
    columnOrder: [],
    fields: [],
    fieldValues: [],
    colourMap: [],
    assignable: [],
    window: { start: '2026-09-01T00:00:00+00:00', end: '2026-09-30T00:00:00+00:00', days: 30, unit: 'day', columns: 30 },
    dependencyLinks: [],
    subtasks: [],
    subtasksByParent: [],
    subtasksDeeper: [],

    timelineChrome: {
      space: 'Board',
      timelineZoom: 'Chart zoom',
      timelineZoomIn: 'Zoom in',
      timelineZoomOut: 'Zoom out',
      ganttDetail: 'Chart detail',
      ganttCritical: 'Critical path',
      ganttCriticalShort: 'Path',
      ganttSummaryOf: 'Spans its sub-tasks',
      noDueDate: 'No due date',
    },

    ...over,
  };
}

function drawTimeline(over: Partial<TimelineProps> = {}) {
  return render(<Mine {...timelineFixture(over)} />);
}

describe('the matrix', () => {
  it('renders MatrixHost, and none of the other hosts, with the whole page', () => {
    render(<Mine {...({ ...timelineFixture(), view: 'matrix', schedule: { today: '2026-09-10' } } as never)} />);

    expect(screen.getByTestId('matrix-host-mock')).toBeTruthy();
    expect(screen.queryByTestId('timeline-host-mock')).toBeNull();
    expect(screen.queryByTestId('list-host-mock')).toBeNull();
    expect((matrixHostSpy.mock.calls.at(-1)?.[0] as { page: { view: string } }).page.view).toBe('matrix');
  });
});

describe('the count chip', () => {
  it('reads tChoice("task_count", total) when the true total is known', () => {
    draw({ total: 27 });

    expect(screen.getByTestId('mine-mast-count-chip').textContent).toBe('27 tasks');
  });

  it('reads tChoice("task_count_more", loaded) — never total — once paging has hidden the true total', () => {
    draw({
      total: null,
      // ⚠️ `hasMore: true` WITH A CURSOR — G4. This fixture used to leave the
      // default `hasMore: false` beside `total: null`, a pair the server
      // cannot send: with no incoming cursor `wholeSetInHand()` is true the
      // moment `hasMore()` is false, so a first response that holds nothing
      // more always carries a REAL total. Written that way the test read as
      // "null total ⇒ +", and the fix for the chip's other arm (no `+` once
      // there is provably nothing more to fetch) would have looked like a
      // regression against a state nothing produces.
      hasMore: true,
      cursor: 'after-1',
      tasks: [row({ id: 1 }), row({ id: 2 }), row({ id: 3 })],
      assignedGroup: { tasks: [row({ id: 4 }), row({ id: 5 })] },
    });

    // loaded = tasks.length (3) + assignedGroup.tasks.length (2) = 5.
    expect(screen.getByTestId('mine-mast-count-chip').textContent).toBe('5+ tasks');
  });

  /**
   * ⚠️ STAGE 5C — THE REGRESSION PIN. `useMineFetchMore` used to be called
   * separately INSIDE `ListHost`/`BoardHost`, so this chip — drawn one level
   * up, off the raw Inertia `props` — never saw a fetched page folded in at
   * all. `/mine` ships no `Inertia::merge()` prop (`useMineFetchMore.ts`'s
   * own docblock), so a fetch-more response REPLACES `tasks`/`assignedGroup`
   * on the page object with page 2's rows ALONE — a screen still reading
   * `props.tasks` straight would report "1+ tasks" beside three rows actually
   * on screen. `Mine.tsx` now calls the hook itself and hands `ListHost` the
   * CONTROLS through `fetchMore`, captured here off the mock exactly the way
   * every other assertion in this file reads what a host received.
   */
  it('reports page 1 + page 2 rows together after a fetch-more append, never page 2 alone', () => {
    const { rerender } = draw({
      total: null,
      hasMore: true,
      cursor: 'after-1',
      fetchMoreOnly: ['tasks', 'assignedGroup', 'cursor', 'hasMore', 'truncated'],
      tasks: [row({ id: 1 }), row({ id: 2 })],
      assignedGroup: { tasks: [] },
    });

    // Before any fetch: two rows on screen, "2+ tasks".
    expect(screen.getByTestId('mine-mast-count-chip').textContent).toBe('2+ tasks');

    const received = listHostSpy.mock.calls[listHostSpy.mock.calls.length - 1]?.[0] as {
      fetchMore: { fetchMore: () => void };
    };

    act(() => { received.fetchMore.fetchMore(); });

    expect(router.visit).toHaveBeenCalledTimes(1);

    // `router.visit` is a GENERIC method on the real `Router` class (see the
    // beforeEach's own note on the same cast), so `.mock.calls` is read
    // through `unknown` rather than `vi.mocked()`.
    const [, sent] = (router.visit as unknown as {
      mock: { calls: Array<[string, { onSuccess: (response: { props: unknown }) => void; onFinish: () => void }]> };
    }).mock.calls[0];

    const page2 = fixture({
      total: null,
      hasMore: false,
      cursor: null,
      tasks: [row({ id: 3 })],
      assignedGroup: { tasks: [] },
    });

    // Inertia's own order: the props swap, then the visit's `onSuccess`.
    act(() => {
      rerender(<Mine {...page2} />);
      sent.onSuccess({ props: page2 });
      sent.onFinish();
    });

    // If this regresses: the chip counts page 2's row ALONE — "1+ task" —
    // while three rows are actually on screen. This is the exact defect
    // stage 5c exists to close.
    //
    // ⚠️ "3 tasks", NOT "3+ tasks" — G4. The last response of a sequence
    // still carries `total: null` (`wholeSetInHand()` reads the INCOMING
    // cursor, non-null on every page after the first), so the chip used to
    // keep its `+` forever: "600+ tasks" over exactly 600 rows with nothing
    // left to fetch. `hasMore: false` says no further row exists, so the
    // rows on screen ARE the whole set and the exact key is the honest one.
    expect(screen.getByTestId('mine-mast-count-chip').textContent).toBe('3 tasks');
  });

  /**
   * ⚠️ G4's OTHER ARM, AND THE ONE THAT MUST KEEP ITS `+`. `truncated` is
   * `hasMore: true` with a NULL cursor — the display cap. More rows genuinely
   * exist and no cursor can reach them, so the count on screen is a floor and
   * not a total. Tested on a FIRST response with `total: null`, which is the
   * only shape that reaches this branch.
   */
  it('keeps the "+" at the display cap, where more rows exist that no cursor can reach', () => {
    draw({
      total: null,
      hasMore: true,
      cursor: null,
      truncated: true,
      tasks: [row({ id: 1 }), row({ id: 2 })],
      assignedGroup: { tasks: [] },
    });

    // If this regresses: a reader whose list was cut at `MineWire::DISPLAY_CAP`
    // is told the two rows they can see are all there is.
    expect(screen.getByTestId('mine-mast-count-chip').textContent).toBe('2+ tasks');
  });
});

/**
 * ⚠️ G5 — THE TOOLBAR AND THE HOSTS MUST READ ONE PAGE.
 *
 * `Mine.tsx` calls `useMineFetchMore` once and hands the FOLDED page to
 * whichever host it renders, but the toolbar's own props were still read off
 * the raw Inertia `props`. For every `MineWire::COMMON_KEYS` value that is
 * fine — a fetch-more never re-sends them — and for `fields`/`assignable` it
 * is fine too (re-sent, but whole-set values a page never narrows, so the
 * fold takes the response's own and the two objects are the same reference).
 *
 * `spaces` is neither. It is a `MERGED_KEYS` dictionary, it rides in
 * `fetchMoreOnly()`, and the fold UNIONS it — so after an append the raw prop
 * holds page N's `completeSpaces()` output alone while the fold holds every
 * board any row on screen belongs to. The board that disappears from the
 * Board filter is exactly the one `completeSpaces()` exists for: a
 * `Task::visibleTo()` row whose HOME board the reader is not a member of,
 * named by a page-1 row and by nothing on page 2.
 */
describe('the toolbar reads the folded page, not the raw props — G5', () => {
  it('hands FilterPicker the same `spaces` the host is drawing from, after an append', () => {
    const { rerender } = draw({
      total: null,
      hasMore: true,
      cursor: 'after-1',
      fetchMoreOnly: ['tasks', 'assignedGroup', 'spaces', 'cursor', 'hasMore', 'truncated'],
      tasks: [row({ id: 1 })],
      assignedGroup: { tasks: [] },
      spaces: [{ id: 900, name: "A board only page one names", tenant_id: 1 }],
    });

    const received = listHostSpy.mock.calls[listHostSpy.mock.calls.length - 1]?.[0] as {
      fetchMore: { fetchMore: () => void };
    };

    act(() => { received.fetchMore.fetchMore(); });

    const [, sent] = (router.visit as unknown as {
      mock: { calls: Array<[string, { onSuccess: (response: { props: unknown }) => void; onFinish: () => void }]> };
    }).mock.calls[0];

    const page2 = fixture({
      total: null,
      hasMore: false,
      cursor: null,
      fetchMoreOnly: ['tasks', 'assignedGroup', 'spaces', 'cursor', 'hasMore', 'truncated'],
      tasks: [row({ id: 2 })],
      assignedGroup: { tasks: [] },
      spaces: [{ id: 901, name: 'A board only page two names', tenant_id: 1 }],
    });

    act(() => {
      rerender(<Mine {...page2} />);
      sent.onSuccess({ props: page2 });
      sent.onFinish();
    });

    const host = listHostSpy.mock.calls[listHostSpy.mock.calls.length - 1]?.[0] as { page: { spaces: unknown } };
    const picker = filterPickerSpy.mock.calls[filterPickerSpy.mock.calls.length - 1]?.[0] as { spaces: unknown };

    // ⚠️ REFERENTIAL, ON PURPOSE. What is being pinned is "one page, read in
    // two places", not the fold's own merge rule — that belongs to
    // `useMineFetchMore.test.tsx` and to the two host suites, and asserting
    // the merged CONTENT here would make this test fail for their reasons
    // as well as its own. If the toolbar goes back to `props.spaces` this is
    // page 2's array while the rows below it are page 1 + page 2.
    expect(picker.spaces).toBe(host.page.spaces);
    expect(picker.spaces).not.toBe(page2.spaces);
  });
});


// ─────────────────────────────────────────────────────────────────────────
// ⚠️ ONE PAGE FACT, FOUR WRITERS AND TWO LINK BUILDERS. `/mine` and
// `/spaces/{space}` share this screen from work-surfaces page 12 on, and a
// placement means a different act on each: `mine_links` (the reader's own
// arrangement of tasks from many boards) against `space_links` (the board, as
// everybody who can see it sees it). `Mine.tsx` resolves the surface ONCE from
// `AppScreenProps.url` and hands it down; nothing below it may infer it, or the
// hosts can disagree — and two of the ways they disagree are SILENT.
// `minePlacement.test.ts` pins the recogniser itself; this pins the THREAD.
// ─────────────────────────────────────────────────────────────────────────

describe('the surface and the base path reach the hosts and the toolbar', () => {
  function lastFilterPicker(): { basePath: string } {
    return filterPickerSpy.mock.calls[filterPickerSpy.mock.calls.length - 1]?.[0] as { basePath: string };
  }

  it('tells the list host it is /mine, and builds the toolbar onto /mine', () => {
    draw({ url: '/mine' });

    expect((listHostSpy.mock.calls[0]?.[0] as { surface?: string }).surface).toBe('mine');
    expect(lastFilterPicker().basePath).toBe('/mine');
  });

  it('tells the board host it is a BOARD when the reader arrived by a board path', () => {
    drawBoard({ url: '/spaces/13-marketing-site' });

    expect((boardHostSpy.mock.calls[0]?.[0] as { surface?: string }).surface).toBe('board');
  });

  it('builds the toolbar onto the board path the reader arrived by, slug and all', () => {
    draw({ url: '/spaces/13-marketing-site' });

    expect(lastFilterPicker().basePath).toBe('/spaces/13-marketing-site');
  });

  it('the search box clears onto that same path rather than /mine', () => {
    draw({ url: '/spaces/13-marketing-site', filters: { ...FILTERS, search: 'urgent' } });

    const href = document.querySelector('[data-search-box] a')?.getAttribute('href') ?? '';

    expect(new URL(href, 'https://example.test').pathname).toBe('/spaces/13-marketing-site');
  });

  it('a path that is NOT a board stays /mine — /spaces, /spaces/new and a board’s own settings page', () => {
    for (const url of ['/spaces', '/spaces/new', '/spaces/13-marketing-site/settings']) {
      listHostSpy.mockClear();
      draw({ url });
      expect((listHostSpy.mock.calls[0]?.[0] as { surface?: string }).surface).toBe('mine');
    }
  });
});

describe('the masthead actions', () => {
  it('draws quick add, AI assist and the settings gear when the reader may write', () => {
    draw();

    expect(screen.getByTestId('mine-mast-quick-add')).toBeTruthy();
    expect(screen.getByTestId('mine-mast-ai-assist')).toBeTruthy();
    expect(screen.getByTestId('mine-mast-settings')).toBeTruthy();
  });

  it('draws neither quick-add control when the server sends quickAdd: null, and still draws the settings gear', () => {
    draw({ mast: { ...MAST, quickAdd: null } });

    expect(screen.queryByTestId('mine-mast-quick-add')).toBeNull();
    expect(screen.queryByTestId('mine-mast-ai-assist')).toBeNull();
    expect(screen.getByTestId('mine-mast-settings')).toBeTruthy();
  });

  // ⚠️ FIX ROUND — the seam itself, not a `data-*` attribute. `MineMast.tsx`
  // already proved (in its own suite) that pressing calls `onQuickAdd`/
  // `onAiAssist`; this proves what `Mine.tsx` wires those callbacks TO —
  // `window.TasksQuickAdd.open()`/`window.TasksPlanWithAi.open()`, through
  // `web/seams.ts`'s `quickAdd()`/`planWithAi()`, never `() => undefined`.
  it('presses quick add and calls window.TasksQuickAdd.open() through the seam', () => {
    const open = vi.fn();

    (window as unknown as Record<string, unknown>).TasksQuickAdd = { open };

    draw();

    fireEvent.click(screen.getByTestId('mine-mast-quick-add'));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('presses AI assist and calls window.TasksPlanWithAi.open() through the seam', () => {
    const open = vi.fn();

    (window as unknown as Record<string, unknown>).TasksPlanWithAi = { open };

    draw();

    fireEvent.click(screen.getByTestId('mine-mast-ai-assist'));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('does not throw pressing quick add or AI assist when neither global is on the document', () => {
    draw();

    expect(() => fireEvent.click(screen.getByTestId('mine-mast-quick-add'))).not.toThrow();
    expect(() => fireEvent.click(screen.getByTestId('mine-mast-ai-assist'))).not.toThrow();
  });

  // ⚠️ THE GEAR — A CHECKED DEFERRAL, NOT AN OVERSIGHT. See `Mine.tsx`'s own
  // docblock: `#tasks-space-settings` (the dialog `window.TasksSpacePanel.open()`
  // would show) is markup only the Blade `my-tasks`/`space` pages include,
  // never `inertia.blade.php` — so on this page's own render that element does
  // not exist, and the seam would be a proven no-op. This still asserts the
  // navigation `Mine.tsx` keeps instead.
  it('opens settings over the current view and offers a separate-page link', () => {
    const show = vi.fn(function (this: HTMLDialogElement) { this.setAttribute('open', ''); });
    HTMLDialogElement.prototype.showModal = show;
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
    draw({ mast: { ...MAST, settings: { href: '/mine/settings', label: 'Settings', glyph: 'fas fa-gear' } } });
    fireEvent.click(screen.getByTestId('mine-mast-settings'));
    expect(show).toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeTruthy();
    expect(router.visit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('link', { name: 'open_in_page' }));
    expect(router.visit).toHaveBeenCalledWith('/mine/settings');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

/**
 * F1 — the masthead is chosen on `mast.kind`, and on nothing else.
 *
 * ⚠️ `MastHost` IS **NOT** MOCKED HERE, UNLIKE THE FIVE VIEW HOSTS. What is
 * being tested is precisely that this screen assembles the BOARD's masthead —
 * the render prop, the three `AppBarPage` slots, the chevron — and a stand-in
 * would let every one of those be wrong while the test passed. It is a pure
 * presentation container until something is pressed, so the real one costs
 * this file nothing.
 */
describe('the masthead — /mine draws its own, a board draws the board\'s', () => {
  it('draws MineMastChips and no board identity on kind: "mine" — the live page, unchanged', () => {
    draw();

    expect(screen.getByTestId('mine-mast-chips')).toBeTruthy();
    expect(screen.getByTestId('mine-mast-personal')).toBeTruthy();

    expect(screen.queryByTestId('mast-chips')).toBeNull();
    expect(screen.queryByTestId('mast-name')).toBeNull();
    expect(document.querySelector('.app-bar-back')).toBeNull();
  });

  /**
   * ⚠️ THE "Personal" CHIP IS WHY THIS SWAP IS MANDATORY AND NOT COSMETIC.
   * `MineMastChips` takes a REQUIRED, non-nullable `personalNote`, so it draws
   * that chip unconditionally — on a shared board that is a false statement
   * about who can see the work.
   */
  it('draws the board masthead on kind: "board", and none of /mine\'s own chips', () => {
    drawWithBoardMast();

    expect(screen.getByTestId('mast-chips')).toBeTruthy();
    expect(screen.getByTestId('mast-actions')).toBeTruthy();
    // The identity tile and the always-editable name — `MastHeading`, handed
    // to `AppBarPage`'s `heading` slot.
    expect(screen.getByTestId('mast-identity-icon')).toBeTruthy();
    expect((screen.getByTestId('mast-name') as HTMLInputElement).value).toBe('Marketing site');
    expect(screen.getByTestId('mast-audience')).toBeTruthy();

    expect(screen.queryByTestId('mine-mast-chips')).toBeNull();
    expect(screen.queryByTestId('mine-mast-personal')).toBeNull();
  });

  it('draws the chevron out of the board, from the wire, where Files draws its own', () => {
    drawWithBoardMast();

    const back = document.querySelector('.app-bar-back');

    expect(back).not.toBeNull();
    expect(back?.getAttribute('href')).toBe('/spaces');
    expect(back?.getAttribute('aria-label')).toBe('Spaces');
    expect(back?.querySelector('i.fas.fa-chevron-left')).not.toBeNull();
  });

  /**
   * ⚠️ THE COUNT CHIP IS THIS SCREEN'S ON BOTH ARMS — `MastHost` takes it as
   * its OWN prop rather than reading a cabinet's. The paging arithmetic
   * (`countTotal`/`loaded`/`wholeSetLoaded`) must survive the swap intact, so
   * both of its branches are exercised through the board masthead too.
   */
  it('keeps the derived count chip working through the board masthead, both branches', () => {
    const { unmount } = drawWithBoardMast({ total: 27 });

    expect(screen.getByTestId('mast-count-chip').textContent).toBe('27 tasks');
    // A board has no cabinet, so the total-size chip beside it is never drawn.
    expect(screen.queryByTestId('mast-total-chip')).toBeNull();

    unmount();

    drawWithBoardMast({
      total: null,
      hasMore: true,
      cursor: 'after-1',
      tasks: [row({ id: 1 }), row({ id: 2 }), row({ id: 3 })],
      assignedGroup: { tasks: [row({ id: 4 }), row({ id: 5 })] },
    });

    expect(screen.getByTestId('mast-count-chip').textContent).toBe('5+ tasks');
  });
});

/**
 * F2 — the two pieces of board chrome no React page draws at all. Pinned at
 * the view's own level in `ui/app/__tests__/Mast.test.tsx`; pinned HERE as the
 * whole journey, wire → `Mine.tsx` → `MastHost` → the bar.
 */
describe('the board masthead\'s workspace chip and bin', () => {
  it('draws the workspace chip from the wire', () => {
    drawWithBoardMast();

    expect(screen.getByTestId('mast-workspace').textContent).toBe('Acme');
  });

  /**
   * ⚠️ THE ASSERTION THAT MATTERS IS THE NEGATIVE ONE. "Something navigated"
   * passes on the broken version too: the first cut of this sent the press
   * through a `window.location.assign` helper, which tears down and rebuilds
   * the whole React shell for a page Inertia can swap in place —
   * `TrashController::forSpace()` answers `Inertia::render('Trash', …)`
   * (`TrashController.php:84,:116`), checked against the controller rather
   * than guessed from the URL.
   */
  it('draws the bin, and pressing it makes an INERTIA visit — never a full document load', () => {
    drawWithBoardMast();

    fireEvent.click(screen.getByTestId('mast-bin'));

    expect(router.visit).toHaveBeenCalledWith('/spaces/13-marketing-site?view=trash');
    expect(window.location.assign).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ AND IT MUST NOT LAND IN THE SETTINGS MODAL EITHER — `Mine.tsx` hands
   * `MastHost` its own `open` (the modal opener) as the last-resort
   * destination, so a bin that fell through `MastHost`'s router instead of
   * being recognised would open a settings dialog over the board.
   */
  it('does not open the settings modal when the bin is pressed', () => {
    drawWithBoardMast();

    fireEvent.click(screen.getByTestId('mast-bin'));

    expect(document.querySelector('.piju-space-settings-modal')).toBeNull();
  });
});

/**
 * F3 — `window.TASKS_SPACE_ID`. `space.blade.php:608` sets it in a
 * `@push('scripts')` block that `inertia.blade.php` has not got, so on a React
 * board three still-vanilla readers lose the board: the task panel stops
 * suppressing the "which board is this on" line and prints the board's own
 * name under every task on it, and quick add / AI assist stop pre-selecting
 * the board the reader is looking at.
 */
describe('window.TASKS_SPACE_ID', () => {
  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).TASKS_SPACE_ID;
  });

  it('publishes the board\'s id while a board masthead is on screen, and puts back what was there on unmount', () => {
    const holder = window as unknown as Record<string, unknown>;

    holder.TASKS_SPACE_ID = 99;

    const { unmount } = drawWithBoardMast();

    expect(holder.TASKS_SPACE_ID).toBe(13);

    unmount();

    // ⚠️ RESTORED, NOT DELETED — `Notes.tsx:964-984`'s own pattern. The global
    // outlives an Inertia visit, so a screen that writes one and leaves
    // without putting back what it found answers for whichever page was up
    // first.
    expect(holder.TASKS_SPACE_ID).toBe(99);
  });

  it('touches nothing on /mine, which has never had one', () => {
    const holder = window as unknown as Record<string, unknown>;

    draw();

    expect('TASKS_SPACE_ID' in holder).toBe(false);
  });
});

/**
 * `identityCatalogue` / `access` — `Inertia::optional()`, absent on the first
 * render of a board and asked for when the popover that needs them opens.
 *
 * ⚠️ WHAT IS BEING PINNED IS THAT THE ASK REACHES THE WIRE FROM **THIS**
 * SCREEN. `MastHost.test.tsx` already proves the popovers survive the prop
 * arriving late; what it cannot prove is that `Mine.tsx` hands them down at
 * all — a screen passing a non-`undefined` placeholder (an empty object, the
 * folded page's own stale copy) satisfies every one of those tests while the
 * partial visit is never issued and the editor stays empty for ever. So the
 * assertion here is on `router.visit`'s own `only:` list.
 */
describe('identityCatalogue / access — the optional props, asked for from this screen', () => {
  it('issues only: ["identityCatalogue"] the first time the board identity tile is pressed, and nothing before', () => {
    drawWithBoardMast();

    expect(router.visit).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('mast-identity-icon'));

    expect(router.visit).toHaveBeenCalledWith(
      window.location.href,
      expect.objectContaining({ only: ['identityCatalogue'], preserveUrl: true, preserveState: true, preserveScroll: true })
    );
  });

  it('issues only: ["access"] the first time the audience chip is pressed, and asks again for neither once the prop is on the page', () => {
    const props = fixture({ url: '/spaces/13-marketing-site', mast: BOARD_MAST });
    const { rerender } = render(<Mine {...props} />);

    fireEvent.click(screen.getByTestId('mast-audience'));

    expect(router.visit).toHaveBeenCalledWith(window.location.href, expect.objectContaining({ only: ['access'] }));

    // A second press on the same chip closes it — `MastHost.openPopover`'s own
    // toggle — so the re-open below is a real first-open-with-the-prop.
    fireEvent.click(screen.getByTestId('mast-audience'));
    (router.visit as unknown as { mockClear: () => void }).mockClear();

    // The partial response lands: Inertia merges `access` into the props it
    // already holds and re-renders this screen with them.
    rerender(<Mine {...{ ...props, access: ACCESS_WIRE }} />);

    fireEvent.click(screen.getByTestId('mast-audience'));

    // If this regresses the popover re-asks on every open — a request per
    // press, for a prop the page is already holding.
    expect(router.visit).not.toHaveBeenCalled();
    expect(screen.getByTestId('access-roster')).toBeTruthy();
  });

  /**
   * ⚠️ THE MASTHEAD READS THE RAW INERTIA PROPS, NEVER THE FOLD — and on this
   * screen the two really do come apart. `useMineFetchMore` returns a SNAPSHOT
   * of the props as they stood when a page was appended (`accumulated.page`),
   * and it keeps returning that snapshot for as long as `page.tasks`' array
   * identity is unchanged. A partial reload that re-sends only chrome —
   * `only: ['mast', 'access']` after a roster write, `only: ['mast', 'chrome']`
   * after an identity write, `only: ['identityCatalogue']` on a first open —
   * does not touch `tasks`, so the fold never notices it and the snapshot's
   * `mast` stays exactly as stale as it was.
   *
   * G5's own test above is the mirror of this one: `spaces` MUST come from the
   * fold, `mast`/`identityCatalogue`/`access` MUST NOT. Both directions are
   * silent failures, which is why each has a test of its own.
   */
  it('repaints the masthead from a re-asked `mast` after a fetch-more has folded a page — the fold is the ROWS, not the chrome', () => {
    const only = ['tasks', 'assignedGroup', 'cursor', 'hasMore', 'truncated'];
    const page1 = fixture({
      url: '/spaces/13-marketing-site',
      mast: BOARD_MAST,
      total: null,
      hasMore: true,
      cursor: 'after-1',
      fetchMoreOnly: only,
      tasks: [row({ id: 1 })],
      assignedGroup: { tasks: [] },
    });
    const { rerender } = render(<Mine {...page1} />);

    expect(screen.getByTestId('mast-audience').textContent).toContain('Private');

    const received = listHostSpy.mock.calls[listHostSpy.mock.calls.length - 1]?.[0] as {
      fetchMore: { fetchMore: () => void };
    };

    act(() => { received.fetchMore.fetchMore(); });

    const [, sent] = (router.visit as unknown as {
      mock: { calls: Array<[string, { onSuccess: (response: { props: unknown }) => void; onFinish: () => void }]> };
    }).mock.calls[0];

    const page2 = fixture({
      url: '/spaces/13-marketing-site',
      mast: BOARD_MAST,
      total: null,
      hasMore: false,
      cursor: null,
      fetchMoreOnly: only,
      tasks: [row({ id: 2 })],
      assignedGroup: { tasks: [] },
    });

    act(() => {
      rerender(<Mine {...page2} />);
      sent.onSuccess({ props: page2 });
      sent.onFinish();
    });

    // A roster write's own `only: ['mast', 'access']` answer: the audience is
    // now the whole workspace. `tasks` is untouched by that response, so the
    // fold is still handing back its snapshot — a screen reading `page.mast`
    // would keep drawing "Private" for the life of the page.
    const widened: ListProps = {
      ...page2,
      // `MastWire.audience` is nullable, so it is rebuilt from the fixture's
      // own non-null value rather than spread through the union.
      mast: { ...BOARD_MAST, audience: { ...AUDIENCE, word: 'Workspace', label: 'Everyone in Acme' } },
    };

    act(() => { rerender(<Mine {...widened} />); });

    expect(screen.getByTestId('mast-audience').textContent).toContain('Workspace');
  });
});

/**
 * F3 — the four views, on a BOARD.
 *
 * `MineWire::PAGED_VIEWS` is `['list', 'board']` and nothing else: a calendar's
 * "more" is a different DATE window and a timeline's window already spans every
 * dated task, so neither is ever handed a `MyTaskWindow`, a cursor, or a reason
 * to append. What that must mean on this screen is that only the two paged
 * hosts are given the fetch CONTROLS at all — a calendar host holding a
 * `fetchMore()` is one refactor away from calling it.
 */
describe('the views a board draws, and which of them page', () => {
  it('hands the fetch controls to the list and the board, and to neither the calendar nor the timeline', () => {
    drawWithBoardMast();
    expect(listHostSpy.mock.calls.at(-1)?.[0]).toHaveProperty('fetchMore');

    drawBoard({ url: '/spaces/13-marketing-site', mast: BOARD_MAST });
    expect(boardHostSpy.mock.calls.at(-1)?.[0]).toHaveProperty('fetchMore');

    drawCalendar({ url: '/spaces/13-marketing-site', mast: BOARD_MAST });
    expect(calendarHostSpy.mock.calls.at(-1)?.[0]).not.toHaveProperty('fetchMore');

    drawTimeline({ url: '/spaces/13-marketing-site', mast: BOARD_MAST });
    expect(timelineHostSpy.mock.calls.at(-1)?.[0]).not.toHaveProperty('fetchMore');
  });

  /**
   * ⚠️ AND THE LIST GETS THE SETTINGS OPENER, WHICH IS THIS SCREEN'S AND NOT
   * ITS OWN. The column panel's "Manage custom fields" row
   * (`list.blade.php:781-793`) opens the board's settings OVER the columns --
   * `space-panel.js`'s `data-space-settings-open="fields"`, whose reason is
   * that leaving the page loses their horizontal scroll. `ListHost` has no
   * `SpaceSettingsModal` of its own and must not grow one: there is exactly
   * ONE on this screen, and the masthead's own last-resort destination already
   * uses it.
   */
  it('hands ListHost the screen\'s own settings opener, and it really opens the one modal', async () => {
    drawWithBoardMast();

    const received = listHostSpy.mock.calls.at(-1)?.[0] as { onOpenSettings?: (href: string) => void };

    expect(typeof received.onOpenSettings).toBe('function');

    await act(async () => {
      received.onOpenSettings?.('/spaces/13-marketing-site/settings#tasks-field-list');
    });

    expect(document.querySelector('.piju-space-settings-modal')).not.toBeNull();
  });

  /**
   * ⚠️ THE MASTHEAD IS CHOSEN ON `mast.kind` AND NEVER ON `view` — so a
   * board's CALENDAR must not draw "Personal" either. `MineMastChips` takes a
   * non-nullable `personalNote` and would state it on every one of these.
   */
  it('draws the board masthead on every view a board can be read in, never /mine\'s own chips', () => {
    for (const drawOne of [
      () => drawWithBoardMast(),
      () => drawBoard({ url: '/spaces/13-marketing-site', mast: BOARD_MAST }),
      () => drawCalendar({ url: '/spaces/13-marketing-site', mast: BOARD_MAST }),
      () => drawTimeline({ url: '/spaces/13-marketing-site', mast: BOARD_MAST }),
    ]) {
      const { unmount } = drawOne();

      expect(screen.getByTestId('mast-name')).toBeTruthy();
      expect(screen.queryByTestId('mine-mast-personal')).toBeNull();

      unmount();
    }
  });
});

describe('the chrome', () => {
  it('names no rail key, letting the path light the rail\'s own My tasks item', () => {
    draw({ url: '/mine' });

    expect(readHere()).toEqual({ url: '/mine', keys: null });
  });
});

describe('the toolbar', () => {
  // ⚠️ REWRITTEN AT STAGE 3 — NOT PRESERVED. This test used to assert `board`
  // fell back to a plain `<a>` (`data-inertia` absent), proving Board was a
  // full-page reload off the React list. That was correct UNDER STAGE 1's OWN
  // SCOPE, where the board had no React destination to link to at all
  // (`rendersReact()` answered `false` for `?view=board`); it stopped being
  // correct the moment stage 3 gave the board one. `Mine.tsx` draws
  // `tabs.items` exactly as `MineScreen::chrome()` hands them over — this
  // file does not decide which tab is Inertia, it only proves the rendering
  // is faithful to whatever the server said, which is why the fixture (not
  // this test's assertions) is what changed: see `TABS`'s own updated
  // docblock above.
  it('draws the view switch through a real <Link> for BOTH tabs now the board answers Inertia too', () => {
    draw();

    const list = screen.getByTestId('view-switch-list');
    const board = screen.getByTestId('view-switch-board');

    expect(list.tagName).toBe('A');
    expect(list.hasAttribute('data-inertia')).toBe(true);
    expect(list.getAttribute('href')).toBe('/mine');

    expect(board.tagName).toBe('A');
    expect(board.hasAttribute('data-inertia')).toBe(true);
    expect(board.getAttribute('href')).toBe('/mine?view=board');
  });

  it('still draws a plain <a> for calendar — stages 4-5 have not given it a React destination', () => {
    draw();

    const calendar = screen.getByTestId('view-switch-calendar');

    expect(calendar.tagName).toBe('A');
    expect(calendar.hasAttribute('data-inertia')).toBe(false);
  });

  it('draws the mandatory line break between the switch and the (empty, stage-6) picker cluster', () => {
    const { container } = draw();

    expect(container.querySelector('.tasks-toolbar .tasks-toolbar-break')).toBeTruthy();
  });

  it('draws no PICKER at stage 1 — saved views, filters, sort, group and search are stage 6 — but DOES draw the (empty) view-tool slot', () => {
    const { container } = draw();

    // ⚠️ REWRITTEN, NOT PRESERVED — N13/N12, stage 3's fix round.
    // `Toolbar.tsx` grew the view-tool slot THIS round, settled with the
    // user 2026-09-10 rather than waiting for stage 6
    // (`stage3-fix-contract.md` §2.1): `<div data-mine-view-tool-slot>`
    // renders UNCONDITIONALLY (`Toolbar.tsx`'s own docblock: "a portal
    // target that only existed when `viewTool` was already non-empty
    // would be a node found AFTER the very portal that was going to fill
    // it"), so the toolbar row then had FOUR children on the list view, not
    // three — the segmented control, the phone view dropdown (since
    // removed), the mandatory break, and this empty slot. `Mine.tsx` passes no
    // `viewTool` on the list view (stage 6's own job), so the slot itself
    // draws with no content — `BoardHost.test.tsx` is where a NON-empty
    // slot (the board's own `MineBoardDetails`/`MineBoardHint` portal) is
    // proven.
    // ⚠️ AND REWRITTEN AGAIN AT STAGE 6 ASSEMBLY. The four children above
    // were the toolbar before it had any pickers: this assertion's own job
    // was to pin that the slot renders empty rather than not at all, and it
    // pinned the picker-less row as a side effect. The row is now the full
    // §2.2 sequence, and DOM ORDER IS TAB ORDER here — so the order is what
    // this test asserts, not the count.
    const toolbar = container.querySelector('.tasks-toolbar');

    expect(toolbar?.querySelector('.tasks-segmented')).toBeTruthy();
    expect(toolbar?.querySelector('.tasks-toolbar-break')).toBeTruthy();

    const slot = toolbar?.querySelector('[data-mine-view-tool-slot]');

    expect(slot).toBeTruthy();
    expect(slot?.textContent).toBe('');
  });

  // ⚠️ THE ONE THING NO BATCH COULD TEST: that the page actually mounts what
  // six files spent stage 6 building. Every picker's own suite renders the
  // picker alone, and `useMinePickerGroup()` answers `null` outside a
  // provider without complaining — so a toolbar with no pickers, or pickers
  // with no provider above them, is green everywhere except here.
  it('mounts the four pickers in the §2.2 DOM order', () => {
    // ⚠️ `groupOptions` MUST BE NON-EMPTY OR THE FOURTH NEVER DRAWS, and
    // that is `GroupPicker`'s own (correct) early return, not a defect here:
    // `TOOLBAR_CHROME` ships `[]` for every other test in this file.
    const { container } = draw(fixture({
      toolbarChrome: { ...TOOLBAR_CHROME, groupOptions: [{ key: 'label', name: 'Label', icon: 'fas fa-tag', href: '/mine?group=label', isCurrent: false }] },
    }));

    const toolbar = container.querySelector('.tasks-toolbar');
    const toggles = Array.from(toolbar?.querySelectorAll('[data-picker-toggle]') ?? []);

    expect(toggles.map((node) => node.getAttribute('data-picker-toggle'))).toEqual([
      'tasks-saved-btn',
      'tasks-filters-btn',
      'tasks-sort-btn',
      'tasks-group-btn',
    ]);
  });

  // ⚠️ THE SEARCH BOX CARRIES NO `data-picker-toggle`, AND THAT MATCHES
  // BLADE. `search-box.blade.php` draws it as `tasks-picker tasks-search-box`
  // with its own `.tasks-search-open` button — it is a coordinator member by
  // id (`tasks-search-box`) without being one of the four attribute-keyed
  // triggers, so it is found here by its class.
  it('puts the search box AFTER the view-tool slot — my-tasks.blade.php:439', () => {
    const { container } = draw(fixture());

    const toolbar = container.querySelector('.tasks-toolbar');
    const children = Array.from(toolbar?.children ?? []);
    const slotAt = children.findIndex((node) => node.hasAttribute('data-mine-view-tool-slot'));
    const searchAt = children.findIndex((node) => node.classList.contains('tasks-search-box'));

    expect(slotAt).toBeGreaterThan(-1);
    expect(searchAt).toBeGreaterThan(slotAt);
  });

  // ⚠️ THE PROVIDER IS THE ASSEMBLY, AND ITS ABSENCE IS SILENT. Without it
  // every member falls back to managing its own `open` — the pickers still
  // draw, their own suites still pass, and the one thing lost is that
  // opening one closes the others. Proven through behaviour rather than by
  // looking for the context: press two triggers and require that only the
  // second panel is open.
  it('shares one open panel across the pickers — the provider is above them', () => {
    const { container } = draw(fixture());

    const filters = container.querySelector('[data-picker-toggle="tasks-filters-btn"]');
    const sort = container.querySelector('[data-picker-toggle="tasks-sort-btn"]');

    expect(filters).toBeTruthy();
    expect(sort).toBeTruthy();

    fireEvent.click(filters as Element);
    expect(container.querySelector('[data-picker-panel="tasks-filters-btn"]')).toBeTruthy();

    fireEvent.click(sort as Element);
    expect(container.querySelector('[data-picker-panel="tasks-sort-btn"]')).toBeTruthy();
    expect(container.querySelector('[data-picker-panel="tasks-filters-btn"]')).toBeNull();
  });

  // ⚠️ THE SERVER'S OWN SENTENCE AND THE SERVER'S OWN HREF, drawn verbatim.
  // This used to reconstruct the clear link from `window.location` and so
  // dropped `ViewState::RESET` — `workspace-lens.blade.php:38-47`'s own
  // comment: "This line took the mark off the page and left the list narrowed
  // under it." Whether the note is drawn at all is `MineScreen`'s decision
  // too (it already knows `Workspaces::several()`), so the container's only
  // job is null-or-draw.
  it('draws the lens note and its clear link exactly as MineScreen finished them', () => {
    draw({
      lensNote: {
        text: 'Showing Acme GmbH only.',
        clear: { label: 'Show every workspace', href: '/mine?workspace=all&reset=1' },
      },
    });

    expect(screen.getByTestId('mine-workspace-lens').textContent).toBe(
      'Showing Acme GmbH only.Show every workspace',
    );
    expect(screen.getByTestId('mine-workspace-lens-clear').getAttribute('href')).toBe(
      '/mine?workspace=all&reset=1',
    );
  });

  it('draws no workspace lens when the server sent none', () => {
    draw({ lensNote: null });

    expect(screen.queryByTestId('mine-workspace-lens')).toBeNull();
  });
});

describe('the notices', () => {
  it('draws every entry of notices, sort first then group, as direct children of .tasks-pane', () => {
    const { container } = draw({
      notices: [
        { glyph: 'fas fa-arrow-down-short-wide', text: 'Sorted by Deadline, so nothing can be dragged.' },
        { glyph: 'fas fa-user', text: 'Grouped by Assignee, so nothing can be dragged.' },
      ],
    });

    const pane = container.querySelector('.tasks-pane');
    const notices = pane?.querySelectorAll(':scope > .tasks-sort-notice');

    expect(notices).toHaveLength(2);
    expect(notices?.[0]?.textContent).toBe('Sorted by Deadline, so nothing can be dragged.');
    expect(notices?.[1]?.textContent).toBe('Grouped by Assignee, so nothing can be dragged.');
  });

  // ⚠️ FIX ROUND — `.tasks-pane--stack` added a top gutter
  // (`padding-top: var(--app-pane-pad)`) `my-tasks.blade.php:456`'s plain
  // `class="tasks-pane"` never had; see `Mine.tsx`'s own comment on this
  // element. Guards the regression, since `.tasks-pane .tasks-pane--stack`
  // selector queries would both match either way.
  it('draws the pane as plain .tasks-pane, never .tasks-pane--stack', () => {
    const { container } = draw();

    expect(container.querySelector('.tasks-pane--stack')).toBeNull();
    expect(container.querySelector('.tasks-pane')).toBeTruthy();
  });
});

describe('the list', () => {
  it('renders ListHost with icon and the whole props object as page, unnarrowed', () => {
    draw({ total: 27 });

    expect(screen.getByTestId('list-host-mock')).toBeTruthy();
    expect(listHostSpy).toHaveBeenCalledTimes(1);

    const received = listHostSpy.mock.calls[0]?.[0] as { page: Record<string, unknown>; icon: (glyph: string) => React.ReactNode };

    expect(received.page.total).toBe(27);
    expect(received.page.columns).toEqual([]);
    expect(received.page.emptyText).toBe('Nothing here yet.');
    expect(typeof received.icon).toBe('function');
  });

  it('never renders BoardHost for a list-view payload', () => {
    draw();

    expect(screen.queryByTestId('board-host-mock')).toBeNull();
    expect(boardHostSpy).not.toHaveBeenCalled();
  });
});

// ⚠️ STAGE 3 — `BoardHost` IS THE SIBLING `ListHost` GAINED, NOT A SECOND
// CALLER OF IT (contract §4.1/§4.2: "render `<ListHost>` for 'list' and
// `<BoardHost>` for 'board'"). Every assertion here mirrors "the list"
// above, one view over.
describe('the board', () => {
  it('renders BoardHost, not ListHost, for a board-view payload', () => {
    drawBoard();

    expect(screen.getByTestId('board-host-mock')).toBeTruthy();
    expect(screen.queryByTestId('list-host-mock')).toBeNull();
    expect(boardHostSpy).toHaveBeenCalledTimes(1);
    expect(listHostSpy).not.toHaveBeenCalled();
  });

  it('hands BoardHost icon and the whole props object as page, unnarrowed — `boardChrome` (board-only) included', () => {
    drawBoard({ total: 41 });

    const received = boardHostSpy.mock.calls[0]?.[0] as { page: Record<string, unknown>; icon: (glyph: string) => React.ReactNode };

    expect(received.page.total).toBe(41);
    expect(received.page.view).toBe('board');
    // ⚠️ `boardChrome`, NEVER `chrome` — N1's fix. `Mine.test.tsx`'s own
    // first draft asserted `received.page.chrome.unsectioned`, off a
    // fixture built the same wrong way `BoardScreenProps` itself was
    // (`chrome` is already `App\Services\Chrome`'s shared rail object on
    // every Inertia screen) — rewritten, not preserved, per this round's
    // own rule for a test that pins a defect rather than a behaviour.
    expect((received.page.boardChrome as MineBoardChrome).unsectioned).toBe('Unsectioned');
    // `columns` stays on the payload (common chrome, `[]` for a board — see
    // `Mine.tsx`'s own `MineScreenChrome` docblock) though `BoardHost` never
    // reads it.
    expect(received.page.columns).toEqual([]);
    expect(typeof received.icon).toBe('function');
  });

  it('still draws the shared masthead and toolbar above the board — they read no `view`', () => {
    drawBoard();

    expect(screen.getByTestId('mine-mast-count-chip')).toBeTruthy();
    expect(screen.getByTestId('view-switch-board')).toBeTruthy();
  });
});

// ⚠️ STAGE 4B (BATCH H) — `CalendarHost.tsx` (year/month/week) gained a
// SIBLING, `AgendaHost.tsx` (day/days, the hour grid), rather than a fourth
// arm — `Mine.tsx`'s own new ternary reads `props.calendar.mode` to choose
// between the two, on top of the existing `props.view === 'calendar'` check.
// This is the one thing that ternary itself decides; each host's OWN
// behaviour has its own, much larger test file (`CalendarHost.test.tsx`,
// `AgendaHost.test.tsx`).
describe('the calendar — two sibling hosts, chosen by calendar.mode', () => {
  it.each(['month', 'week', 'year'] as const)('renders CalendarHost, not AgendaHost, for mode=%s', (mode) => {
    drawCalendar({ calendar: { mode, anchor: '2026-09-01T00:00:00+00:00', gridStart: '2026-08-31', gridEnd: '2026-10-04', span: 3, now: '2026-09-09T09:00:00+00:00' } });

    expect(screen.getByTestId('calendar-host-mock')).toBeTruthy();
    expect(screen.queryByTestId('agenda-host-mock')).toBeNull();
    expect(calendarHostSpy).toHaveBeenCalledTimes(1);
    expect(agendaHostSpy).not.toHaveBeenCalled();
  });

  it.each(['day', 'days'] as const)('renders AgendaHost, not CalendarHost, for mode=%s', (mode) => {
    drawCalendar({ calendar: { mode, anchor: '2026-09-10T00:00:00+00:00', gridStart: '2026-09-10', gridEnd: '2026-09-10', span: 3, now: '2026-09-09T09:00:00+00:00' } });

    expect(screen.getByTestId('agenda-host-mock')).toBeTruthy();
    expect(screen.queryByTestId('calendar-host-mock')).toBeNull();
    expect(agendaHostSpy).toHaveBeenCalledTimes(1);
    expect(calendarHostSpy).not.toHaveBeenCalled();
  });

  it('hands whichever host is chosen the whole (unnarrowed) props object as page', () => {
    drawCalendar({
      calendar: { mode: 'day', anchor: '2026-09-10T00:00:00+00:00', gridStart: '2026-09-10', gridEnd: '2026-09-10', span: 3, now: '2026-09-09T09:00:00+00:00' },
      newTaskMinutes: 45,
    });

    const received = agendaHostSpy.mock.calls[0]?.[0] as { page: Record<string, unknown>; icon: (glyph: string) => React.ReactNode };

    expect(received.page.view).toBe('calendar');
    expect(received.page.newTaskMinutes).toBe(45);
    // `plan` is OPTIONAL on the wire — `MineScreen::calendarChrome()` omits it
    // on a board — so this `/mine` fixture has to say it is there before
    // reading through it.
    const chrome = received.page.calendarChrome as MineCalendarChrome;

    expect(chrome.plan).toBeDefined();
    expect(chrome.plan?.label).toBe('Plan my day');
    expect(typeof received.icon).toBe('function');
  });

  it('still draws the shared masthead and toolbar above the agenda — they read no `calendar.mode`', () => {
    drawCalendar({ calendar: { mode: 'day', anchor: '2026-09-10T00:00:00+00:00', gridStart: '2026-09-10', gridEnd: '2026-09-10', span: 3, now: '2026-09-09T09:00:00+00:00' } });

    expect(screen.getByTestId('mine-mast-count-chip')).toBeTruthy();
  });
});

// ⚠️ STAGE 5 — THE FOURTH HOST. `?view=timeline` still answers Blade until
// `MyTasksController::rendersReact()` names it (deliberately the last step of
// the stage), so this branch is typed and wired ahead of the flip and this
// file is what says it works the moment the flip lands.
describe('the timeline', () => {
  it('renders TimelineHost, and none of the other three, for a timeline-view payload', () => {
    drawTimeline();

    expect(screen.getByTestId('timeline-host-mock')).toBeTruthy();
    expect(screen.queryByTestId('list-host-mock')).toBeNull();
    expect(screen.queryByTestId('board-host-mock')).toBeNull();
    expect(screen.queryByTestId('calendar-host-mock')).toBeNull();
    expect(screen.queryByTestId('agenda-host-mock')).toBeNull();
    expect(timelineHostSpy).toHaveBeenCalledTimes(1);
  });

  it('hands it icon and the whole props object as page, unnarrowed — `timelineChrome` and `window` included', () => {
    drawTimeline({ window: { start: '2026-10-01T00:00:00+00:00', end: '2026-10-31T00:00:00+00:00', days: 31, unit: 'day', columns: 31 } });

    const received = timelineHostSpy.mock.calls[0]?.[0] as { page: Record<string, unknown>; icon: (glyph: string) => React.ReactNode };

    expect(received.page.view).toBe('timeline');
    expect((received.page.window as { columns: number }).columns).toBe(31);
    expect((received.page.timelineChrome as { noDueDate: string }).noDueDate).toBe('No due date');
    expect(typeof received.icon).toBe('function');
  });

  it('draws the plain pane, not the board\'s own — the chart scrolls itself, the pane does not stop scrolling', () => {
    drawTimeline();

    expect(document.querySelector('.tasks-pane--board')).toBeNull();
    expect(document.querySelector('.tasks-pane')).not.toBeNull();
  });

  it('counts the two arms for the chip, exactly as the list and the board do', () => {
    drawTimeline({ total: 9 });

    expect(screen.getByTestId('mine-mast-count-chip').textContent).toBe('9 tasks');
  });

  // ⚠️ THE REQUEST BODY, NOT THAT A CALL HAPPENED — this screen's own
  // `/preferences/view` effect is what makes a saved view come back on the
  // view the reader last chose, and it is a superset of Blade's click-only
  // listener. `fetch` is stubbed for this ONE test rather than for the file:
  // every other test here lets `post()`'s own failure path swallow it.
  it('remembers the view — the same POST the switcher makes, with `timeline` as the value', async () => {
    const fetching = vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    vi.stubGlobal('fetch', fetching);

    drawTimeline({ rememberSpaceId: 4 });

    await vi.waitFor(() => expect(fetching).toHaveBeenCalled());

    const [url, init] = fetching.mock.calls[0] as unknown as [string, { body: string }];
    const body = JSON.parse(init.body) as { space_id: number; view: string };

    expect(url).toBe('/preferences/view');
    expect(body).toEqual({ space_id: 4, view: 'timeline' });
  });
});

 it('persists an explicit filter reset as empty state', async () => {
   const fetching = vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
   vi.stubGlobal('fetch', fetching);
   drawTimeline({ rememberSpaceId: 4, rememberState: '' });
   await vi.waitFor(() => expect(fetching.mock.calls.some(call => {
     const [url, init] = call as unknown as [string, RequestInit];
     return url === '/preferences/view-state' && init.body === JSON.stringify({ space_id: 4, view: 'timeline', state: '' });
   })).toBe(true));
 });
