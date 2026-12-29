/**
 * Offline click-swallowing reaches the screens Blade used to draw, now that
 * React draws different markup — round 3's repair to `offline-view.js`'s
 * `SURFACES`.
 *
 * ⚠️ WHY THIS FILE EXISTS AND `tests/js/tasks-offline-view.test.mjs` COULD
 * NOT CATCH THE DEFECT IT REPAIRS. That suite's own `closestOver()` is a
 * hand-rolled fake that answers `true` for any selector in its own fixture
 * list — it proves the MERGE logic (`shouldSwallow()`'s three questions)
 * behaves correctly given a shape, never that the shape it is given is one a
 * real page actually draws. `b2aced05` deleted `/mine`'s last Blade
 * fallback and React drew different markup in its place; `SURFACES` kept
 * naming the OLD Blade classes (`.tasks-calendar`, `#tasks-list`,
 * `.tasks-gantt`, `.tasks-home`) and every `closestOver`-based assertion
 * stayed green because its stub answers `true` for whatever string it is
 * told to, whether or not that string exists anywhere in the DOM. Four of
 * six governed surfaces were dead — offline click-swallowing did nothing on
 * the list, calendar, timeline and home screens — and nothing in that suite
 * could see it.
 *
 * So this file renders the REAL screens — `MineListView`/`HomeView` (Tier
 * A, unmocked) and `CalendarHost`/`TimelineHost` (Tier B, their own drag
 * engines mocked at the `arm*` boundary only, `CalendarHost.test.tsx`'s own
 * idiom) — and asks the REAL `offline-view.js` (loaded from source, exactly
 * as `tasks-offline-view.test.mjs` loads it) whether a press on each
 * screen's own real root is swallowed, using the DOM's own `Element.
 * closest()` rather than a fixture that already knows the answer.
 *
 * ⚠️ POSITIVE CONTROL, RUN BY HAND AND REPORTED, NOT ENCODED HERE. Every
 * test below was checked once against `offline-view.js` with `SURFACES`
 * reverted to the pre-repair `.tasks-calendar` / `#tasks-list` /
 * `.tasks-gantt` / `.tasks-home` list: all four failed (`shouldSwallow()`
 * returned `false` because none of those selectors match anything these
 * components render), and passed again once the revert was undone. See the
 * batch report for the transcript.
 */

import { render, screen } from '@testing-library/react';
import '../../dueLabel';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { live } from '../commands';
import { offlineShouldSwallow } from '../view';

const { routerVisitSpy, armChipSpy, armSpanSpy, armTimelineSpy, disarmTimelineSpy } = vi.hoisted(() => ({
  routerVisitSpy: vi.fn(),
  armChipSpy: vi.fn(async () => undefined),
  armSpanSpy: vi.fn(() => () => undefined),
  armTimelineSpy: vi.fn(),
  disarmTimelineSpy: vi.fn(),
}));

// Every host below arms its own drag engine on mount; mocked at the `arm*`
// boundary only, exactly as `CalendarHost.test.tsx`/`TimelineHost.test.tsx`
// do — this file asserts SURFACES against the real root markup, not the
// drag engines' own gesture handling, which is those files' own job.
vi.mock('@inertiajs/react', () => ({ router: { visit: routerVisitSpy }, usePage: () => ({ props: { reader: { region: { weekStart: 1, clock: '24h' } } } }) }));

vi.mock('../../app/mine/chipDrag', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../app/mine/chipDrag')>();

  return { ...actual, armMineChipDrag: armChipSpy };
});

vi.mock('../../app/mine/spanDrag', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../app/mine/spanDrag')>();

  return { ...actual, armMineSpanDrag: armSpanSpy };
});

vi.mock('../../app/mine/timelineDrag', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../app/mine/timelineDrag')>();

  return { ...actual, armMineTimelineDrag: armTimelineSpy, disarmMineTimelineDrag: disarmTimelineSpy };
});

import { MineListView, type MineListGroupShape, type MineListViewProps } from '@piju/ui/components/app/mine/MineListView';
import type { MineColumn } from '@piju/ui/components/app/mine/MineColumnHead';
import type { MineListRowTask, MineRowEdit, MineRowEditing, MineRowVocabulary } from '../../../ui/app/mine/MineListRow';
import { MineAddTaskRow, MineComposerRow } from '../../../ui/app/mine/MineComposerRow';
import { MineBoardComposer } from '../../../ui/app/mine/MineBoardComposer';
import { MineBoardView, type MineBoardViewColumn, type MineBoardViewProps } from '@piju/ui/components/app/mine/MineBoardView';
import type { MineBoardColumnShape } from '@piju/ui/components/app/mine/MineBoardColumn';
import type { MineCardTask, MineCardVocabulary } from '@piju/ui/components/app/mine/MineCard';
import { FoldCard } from '@piju/ui/components/app/home/FoldCard';
import { HomeView, type HomeCard, type HomeCardComponent, type HomeCardComponentProps, type HomeViewProps } from '@piju/ui/components/app/HomeView';
import { CalendarHost, type CalendarHostProps } from '../../app/mine/CalendarHost';
import type { MineBoardChrome, MineCalendarChrome, MineFilters } from '../../app/mine/props';
import { TimelineHost, type TimelineHostProps } from '../../app/mine/TimelineHost';
import type { MineFieldDefinition, MineSection, MineTaskRow, MineTimelineChrome } from '../../app/mine/props';

function icon(glyph: string): React.ReactNode {
  return <i className={glyph} aria-hidden />;
}

const VOCAB: MineRowVocabulary = {
  unassigned: 'unassigned',
  markComplete: 'mark_complete',
  markIncomplete: 'mark_incomplete',
  subtasks: 'subtasks',
  nestedSubtasks: 'nested_subtasks',
  repeats: 'repeat',
  milestone: 'type_milestone',
  approval: 'type_approval',
  sections: 'sections',
  selectTask: 'select_task',
  dragHint: 'Drag to move',
};

const COLUMNS: MineColumn[] = [
  { key: 'title', label: 'Tasks', class: 'tasks-col-name', cellClass: 'tasks-col-name', hidden: false, locked: true, sortable: true, groupable: false, sort: null },
];

/** `MineListRow.chrome.test.tsx`'s own factories, copied rather than imported across a test-file boundary. */
function writeMock(overrides: Partial<MineRowEdit> = {}): MineRowEdit {
  return {
    onUpdate: vi.fn().mockResolvedValue({ ok: true }),
    onAssign: vi.fn().mockResolvedValue({ ok: true }),
    onMove: vi.fn().mockResolvedValue({ ok: true, completed: false }),
    onField: vi.fn().mockResolvedValue({ ok: true }),
    onLabels: vi.fn().mockResolvedValue({ ok: true }),
    onPasteLink: vi.fn().mockResolvedValue({ ok: true, title: 'A page', sourceUrl: 'https://example.org/a' }),
    ...overrides,
  };
}

function editingFixture(overrides: Partial<MineRowEditing> = {}): MineRowEditing {
  return {
    priorityValue: 'medium',
    dueValue: '',
    assignedTo: null,
    sectionId: null,
    labelIds: [],
    fields: [],
    sectionOptions: [{ value: '', label: 'Unsectioned' }],
    assigneeOptions: [],
    labelOptions: [],
    formatDue: (value) => value,
    isDueOverdue: () => false,
    write: writeMock(),
    onAssigneeMenu: vi.fn(),
    onQueued: vi.fn(),
    onRefused: vi.fn(),
    onSaved: vi.fn(),
    onTitlePaste: vi.fn().mockResolvedValue(null),
    renderDateInput: (options) => <input type="date" data-testid={options.testID} defaultValue={options.value} onChange={() => undefined} />,
    ...overrides,
  };
}

/** A row that can be dragged (grip) and edited (inline field) — the two controls the root-only tests could not reach. */
function draggableRow(overrides: Partial<MineListRowTask> = {}): MineListRowTask {
  return {
    id: 1,
    title: 'A task',
    done: false,
    canEdit: true,
    kind: 'task',
    labels: [],
    assignee: null,
    due: null,
    priority: null,
    visibility: { ownBoard: true, label: 'Only me' },
    workspaceName: null,
    fields: [],
    blockedCount: 0,
    blockedTooltip: '',
    boardCount: 1,
    sharedTooltip: null,
    repeats: false,
    promotedFrom: null,
    sectionName: null,
    subCount: null,
    children: [],
    canArrange: true,
    sortable: true,
    editing: editingFixture(),
    ...overrides,
  };
}

beforeEach(() => {
  document.body.innerHTML = '<div data-mine-view-tool-slot=""></div>';
  vi.clearAllMocks();
  (window as unknown as Record<string, unknown>).PijuT = (key: string) => key;
  document.documentElement.lang = 'en';
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).PijuT;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

/**
 * The real TypeScript module's pure gate. The old vanilla source had to be
 * evaluated inside a fake browser to expose `shouldSwallow`; the port exports
 * the same decision directly, while `live()` supplies the production command
 * vocabulary exactly as `installOfflineView()` does.
 */
function loadShouldSwallow(): { shouldSwallow: (closest: ((selector: string) => Element | null) | null, type?: string) => boolean } {
  return { shouldSwallow: (closest, type) => offlineShouldSwallow(closest, live(), type) };
}

/** A day-sheet `HomeView`'s props, every callback a spy; `over` overrides. */
function homeProps(over: Partial<HomeViewProps> = {}): HomeViewProps {
  return {
    lensNote: null,
    boards: null,
    dayHead: { date: 'Thursday 15 October', doneText: null, headline: '1 late.', subline: null },
    needsYou: { heading: 'Needs you now', shift: null, more: null, rows: [], empty: 'Nothing due' },
    clear: null,
    comingUp: { heading: 'Coming up', week: { label: 'This week', href: '/w' }, days: [], pull: null },
    dueSoon: { heading: 'Due soon', count: null, rows: [], empty: 'Nothing in the next week' },
    words: { lateShow: 'Show', lateHide: 'Hide', dayNone: 'Nothing due', newForYou: 'New for you', yourSpaces: 'Your spaces', yourSpacesAll: 'All spaces', spaceFigures: { open: 'Open', late: 'Late', done: 'Done' } },
    lateOpen: false, onToggleLate: vi.fn(), soonOpen: false, onToggleSoon: vi.fn(),
    customise: {
      how: 'Press the cross.', linksHeading: 'Add a link', cardsHeading: 'Add a card', linksAddable: [], linksNone: 'Nothing to add',
      cardsRemoved: [], boardsAddable: [], cardsNone: 'Nothing to add',
      linksReset: { label: 'Reset links', hint: '', confirm: { title: '', body: '', confirm: '' } },
      cardsReset: { label: 'Reset cards', hint: '', confirm: { title: '', body: '', confirm: '' } },
      moveCard: 'Move card', hideCard: 'Hide card', missing: null,
    },
    layout: { stacks: [[], [], [], []] },
    cards: {},
    canHideSpaces: true,
    customiseLabel: 'Customise', customiseDoneLabel: 'Done', quietLabel: 'All quiet:', rowMenuLabel: 'Row menu', markCompleteLabel: 'Mark complete',
    folded: {}, revealed: {}, arranging: false, icon, renderCard: () => null,
    onClearLens: vi.fn(), onOpenTask: vi.fn(), onOpenParent: vi.fn(), onRowMenu: vi.fn(), onComplete: vi.fn(),
    onOpenEvent: vi.fn(), onOpenNote: vi.fn(), onOpenFile: vi.fn(), onShift: vi.fn(), onToggleFold: vi.fn(),
    onReveal: vi.fn(), onHideCard: vi.fn(), onToggleArrange: vi.fn(), onRestoreCard: vi.fn(), onAddBoardCard: vi.fn(), onResetCards: vi.fn(),
    testID: 'home',
    ...over,
  };
}

describe('the four screens SURFACES failed open on, now recognised by a real render', () => {
  it('the list: MineListView\'s own root is a governed surface', () => {
    const columns: MineColumn[] = [
      { key: 'title', label: 'Tasks', class: 'tasks-col-name', cellClass: 'tasks-col-name', hidden: false, locked: true, sortable: true, groupable: false, sort: null },
    ];
    const vocabulary: MineRowVocabulary = {
      unassigned: 'unassigned',
      markComplete: 'mark_complete',
      markIncomplete: 'mark_incomplete',
      subtasks: 'subtasks',
      nestedSubtasks: 'nested_subtasks',
      repeats: 'repeat',
      milestone: 'type_milestone',
      approval: 'type_approval',
      sections: 'sections',
      selectTask: 'select_task',
    };
    const row: MineListRowTask = {
      id: 1,
      title: 'A task',
      done: false,
      canEdit: true,
      kind: 'task',
      labels: [],
      assignee: null,
      due: null,
      priority: null,
      visibility: { ownBoard: true, label: 'Only me' },
      workspaceName: null,
      fields: [],
      blockedCount: 0,
      blockedTooltip: '',
      boardCount: 1,
      sharedTooltip: null,
      repeats: false,
      promotedFrom: null,
      sectionName: null,
      subCount: null,
      children: [],
    };
    const group: MineListGroupShape = { key: 'unsectioned', section: { name: 'Unsectioned', foldable: true }, rows: [row], total: 1 };
    const props: MineListViewProps = {
      columns,
      fieldCount: 0,
      groups: [group],
      vocabulary,
      descriptionLabel: 'section_description',
      doneSectionTooltip: 'done_section',
      emptyText: 'no_tasks',
      truncatedNote: null,
      icon,
      testID: 'mine-list',
    };

    render(<MineListView {...props} />);

    const root = screen.getByTestId('mine-list');
    const { shouldSwallow } = loadShouldSwallow();

    expect(shouldSwallow((selector) => root.closest(selector), 'click')).toBe(true);
  });

  it('home: HomeView\'s own root is a governed surface', () => {
    render(<HomeView {...homeProps()} />);

    const root = screen.getByTestId('home');
    const { shouldSwallow } = loadShouldSwallow();

    expect(shouldSwallow((selector) => root.closest(selector), 'click')).toBe(true);
  });

  it('the calendar (month/week/year): CalendarHost\'s own root is a governed surface', () => {
    const filters: MineFilters = {
      assignee: null, creator: null, priority: null, kind: null, label: null, search: null, hideDone: false, pinned: false, held: false,
      due: null, created: null, modified: null, completed: null, space: null, workspace: null,
      field: null, fieldOp: null, fieldValue: null, fieldType: null, fieldIds: [],
    };
    const chrome: MineCalendarChrome = {
      details: {
        label: 'Week', icon: 'fas fa-calendar-week', windowTitle: 'View', title: 'Details',
        modes: [{ key: 'week', icon: 'fas fa-calendar-week', label: 'Week', href: '/mine?view=calendar&cal=week&week=2026-09-07', current: true }],
        choices: [{ key: 'due', label: 'Due date' }],
        everyone: null,
      },
      nav: {
        label: '7 - 13 September 2026',
        previous: { href: '/mine?view=calendar&cal=week&week=2026-08-31', label: 'Previous week' },
        next: { href: '/mine?view=calendar&cal=week&week=2026-09-14', label: 'Next week' },
        today: { href: '/mine?view=calendar&cal=week&week=2026-09-07', label: 'Today' },
        here: false,
        hint: { text: 'Drag a task to reschedule it.', show: 'Show hint', hide: 'Hide hint' },
        span: null,
      },
      grid: {
        openDay: 'Open :date', addTaskOn: 'Add a task on :date', noDueDate: 'No due date',
        undatedDropHint: 'Drop a task here to remove its due date', googleEvent: 'Google Calendar event',
        year: { keys: '', scale: '', nothing: '', steps: [] },
      },
      plan: { href: '/plan', label: 'Plan my day', glyph: 'fas fa-wand-magic-sparkles' },
    };
    const page: CalendarHostProps['page'] = {
      view: 'calendar', scope: 'all',
      sort: { key: 'manual', direction: 'asc', sorts: [] },
      filters, sortOptions: ['manual'], grouping: { key: 'due' }, groupOptions: ['due'], sortQuery: [],
      savedViews: [], savedViewCurrent: null, savedViewState: '', bareUrlClaimed: false,
      workspaceColumn: false, workspaces: [], workspaceLens: null,
      rememberState: null, rememberSpaceId: 4, liveSpaceIds: [4],
      canEdit: true, editableSpaceIds: [4], bodyClass: 'tasks-page',
      labels: [], mineLabels: [], spaces: [{ id: 4, name: 'My tasks', tenant_id: 1, personal: true }], space: { id: 4, name: 'My tasks' },
      readerNow: '2026-09-10T09:00:00+00:00',
      cursor: null, hasMore: false, truncated: false, ceiling: 258, displayCap: 900, total: 0,
      fetchMoreOnly: ['calendar', 'byDate', 'spanRows', 'spanChips', 'barChips', 'undated'],
      ownSummary: { count: 0, total: 0 }, assignedSummary: { count: 0, total: 0, label: 'Assigned to you' },
      calendar: { mode: 'week', anchor: '2026-09-07T00:00:00+00:00', gridStart: '2026-09-07', gridEnd: '2026-09-13', span: 7, now: '2026-09-10T09:00:00+00:00', firstDay: 1 },
      byDate: {}, spanRows: {}, spanChips: {}, barChips: {}, agenda: null, daysAgenda: null, year: null, undated: [],
      detailChoices: [], details: [], canSetDefault: false, everyone: [], newTaskMinutes: null, timeBlocks: false,
      openRun: null, blockLogTime: false, fields: [], assignable: [], people: [],
      arrange: { open: null, due: ['none'], group: 'list', space: null, hierarchy: true },
      calendarChrome: chrome, truncatedNote: null, url: '/mine?view=calendar&cal=week&week=2026-09-07',
    };

    render(<CalendarHost page={page} icon={icon} />);

    const root = document.getElementById('tasks-mine-calendar-scope');

    expect(root).not.toBeNull();

    const { shouldSwallow } = loadShouldSwallow();

    expect(shouldSwallow((selector) => root!.closest(selector), 'click')).toBe(true);
  });

  it('the gantt/timeline: TimelineHost\'s own root is a governed surface', () => {
    const filters: MineFilters = {
      assignee: null, creator: null, priority: null, kind: null, label: null, search: null, hideDone: false, pinned: false, held: false,
      due: null, created: null, modified: null, completed: null, space: null, workspace: null,
      field: null, fieldOp: null, fieldValue: null, fieldType: null, fieldIds: [],
    };
    const chrome: MineTimelineChrome = {
      space: 'Board', timelineZoom: 'Chart zoom', timelineZoomIn: 'Zoom in', timelineZoomOut: 'Zoom out',
      ganttDetail: 'Chart detail', ganttCritical: 'Critical path', ganttCriticalShort: 'Path',
      ganttSummaryOf: 'Spans its sub-tasks', noDueDate: 'No due date',
    };
    const sections: MineSection[] = [{ id: 1, name: 'To do', description: '' }];
    const fields: MineFieldDefinition[] = [];
    const task: MineTaskRow = { id: 11, title: 'Draft the brief', spaceId: 4, sectionId: 1, canEdit: true, rank: 'a0' };
    const page: TimelineHostProps['page'] = {
      view: 'timeline', scope: 'all',
      sort: { key: 'manual', direction: 'asc', sorts: [] },
      filters, sortOptions: ['manual'], grouping: { key: 'section' }, groupOptions: ['section'], sortQuery: [],
      savedViews: [], savedViewCurrent: null, savedViewState: '', bareUrlClaimed: false,
      workspaceColumn: false, workspaces: [], workspaceLens: null,
      rememberState: null, rememberSpaceId: 4, liveSpaceIds: [4],
      canEdit: true, editableSpaceIds: [4], bodyClass: 'tasks-page',
      labels: [], mineLabels: [], spaces: [{ id: 4, name: 'My tasks', tenant_id: 1, personal: true }], space: { id: 4, name: 'My tasks' },
      readerNow: '2026-09-10T09:00:00+00:00',
      cursor: null, hasMore: false, truncated: false, ceiling: 258, displayCap: 900, total: 1,
      fetchMoreOnly: ['tasks', 'window', 'dependencyLinks', 'subtasksByParent'],
      ownSummary: { count: 1, total: 1 }, assignedGroup: { tasks: [] }, assignedSummary: { count: 0, total: 0, label: 'Assigned to you' },
      tasks: [task], people: {}, sections,
      columnOrder: [{ key: 'title', hidden: false }, { key: 'due', hidden: false }],
      fields, fieldValues: {}, colourMap: {}, assignable: [],
      window: { start: '2026-09-01T00:00:00+00:00', end: '2026-09-30T00:00:00+00:00', days: 30, unit: 'day', columns: 30 },
      dependencyLinks: [], subtasks: {}, subtasksByParent: {}, subtasksDeeper: {},
      timelineChrome: chrome, truncatedNote: null, url: '/mine?view=timeline',
    };

    render(<TimelineHost page={page} icon={icon} />);

    const root = document.getElementById('tasks-mine-timeline-scope');

    expect(root).not.toBeNull();

    const { shouldSwallow } = loadShouldSwallow();

    expect(shouldSwallow((selector) => root!.closest(selector), 'click')).toBe(true);
  });
});

/**
 * ⚠️ WHY THIS SECOND `describe` EXISTS, ROUND 3. Two adversarial reviewers
 * found that the block above proves ONLY that each screen's ROOT is
 * recognised — `closest()` walking upward from a root always finds itself,
 * whatever `LIVE` says. Widening `SURFACES` to govern the list, calendar,
 * timeline and Home without widening `LIVE` to match React's own markup
 * swallowed every control on those screens except the handful an entry
 * already named correctly: `data-mine-grip` (the list's row drag),
 * `data-mine-inline` (the list's inline field), `data-mine-add-task`/
 * `data-mine-composer` (creating a task, list and board both), and
 * `data-card-handle`'s CLICK (Home's fold) all matched NOTHING in `LIVE`
 * until commands.ts was corrected alongside this file — "a queue nobody can
 * put anything into", `commands.ts`'s own docblock, reached from a second
 * direction the first round of tests never drove a press against.
 *
 * Each test below finds the REAL control inside a REAL render and asks the
 * REAL `shouldSwallow()` about a press on IT, not on the screen's root —
 * the only way to catch a selector that stopped matching, or a `dataSet`
 * key deleted from the component that draws it (a reviewer's own example:
 * deleting `dataSet={{ complete: … }}` from a row would pass every test
 * upstream of this file; the complete-toggle tests below fail the moment it
 * is gone).
 *
 * ⚠️ POSITIVE CONTROL, RUN BY HAND AND REPORTED — see the batch report for
 * the transcript, the same drill as the block above: `SURFACES` reverted to
 * the pre-repair list, every test in this block fails (the four screens are
 * not even recognised as surfaces any more, so `onSurface` is false before
 * `LIVE` is ever asked); restored, all pass again.
 */
describe('controls inside each screen, not just its root — the class of regression closestOver() could not see', () => {
  it('list: the row grip arms a drag (pointerdown) and stays swallowed for a click', () => {
    const group: MineListGroupShape = { key: 'unsectioned', section: { name: 'Unsectioned', foldable: true }, rows: [draggableRow()], total: 1 };
    const props: MineListViewProps = {
      columns: COLUMNS, fieldCount: 0, groups: [group], vocabulary: VOCAB,
      descriptionLabel: 'section_description', doneSectionTooltip: 'done_section', emptyText: 'no_tasks',
      truncatedNote: null, icon, testID: 'mine-list',
    };

    render(<MineListView {...props} />);

    const grip = document.querySelector('[data-mine-grip]');

    expect(grip).not.toBeNull();

    const { shouldSwallow } = loadShouldSwallow();

    expect(shouldSwallow((selector) => grip!.closest(selector), 'pointerdown')).toBe(false);
    expect(shouldSwallow((selector) => grip!.closest(selector), 'click')).toBe(true);
  });

  it('list: the complete toggle stays live — deleting its dataSet key would fail this, and only this', () => {
    const group: MineListGroupShape = { key: 'unsectioned', section: { name: 'Unsectioned', foldable: true }, rows: [draggableRow()], total: 1 };
    const props: MineListViewProps = {
      columns: COLUMNS, fieldCount: 0, groups: [group], vocabulary: VOCAB,
      descriptionLabel: 'section_description', doneSectionTooltip: 'done_section', emptyText: 'no_tasks',
      truncatedNote: null, icon, testID: 'mine-list',
    };

    render(<MineListView {...props} />);

    const complete = document.querySelector('[data-complete]');

    expect(complete).not.toBeNull();

    const { shouldSwallow } = loadShouldSwallow();

    expect(shouldSwallow((selector) => complete!.closest(selector), 'click')).toBe(false);
  });

  it('list: the inline title field stays live', () => {
    const group: MineListGroupShape = { key: 'unsectioned', section: { name: 'Unsectioned', foldable: true }, rows: [draggableRow()], total: 1 };
    const props: MineListViewProps = {
      columns: COLUMNS, fieldCount: 0, groups: [group], vocabulary: VOCAB,
      descriptionLabel: 'section_description', doneSectionTooltip: 'done_section', emptyText: 'no_tasks',
      truncatedNote: null, icon, testID: 'mine-list',
    };

    render(<MineListView {...props} />);

    const inline = document.querySelector('[data-mine-inline]');

    expect(inline).not.toBeNull();

    const { shouldSwallow } = loadShouldSwallow();

    expect(shouldSwallow((selector) => inline!.closest(selector), 'click')).toBe(false);
  });

  it('list: the add-task trigger and its open composer field both stay live', () => {
    const group: MineListGroupShape = {
      key: 'unsectioned', section: { name: 'Unsectioned', foldable: true }, rows: [draggableRow()], total: 1, hasAdd: true,
    };
    const props: MineListViewProps = {
      columns: COLUMNS, fieldCount: 0, groups: [group], vocabulary: VOCAB,
      descriptionLabel: 'section_description', doneSectionTooltip: 'done_section', emptyText: 'no_tasks',
      truncatedNote: null, icon, testID: 'mine-list',
      renderAddRow: () => (
        <>
          <MineAddTaskRow label="Add task" icon={icon} onPress={() => undefined} testID="mine-list-add-task" />
          <MineComposerRow
            placeholder="New task"
            accessibilityLabel="Task"
            columns={[]}
            onSubmit={() => undefined}
            onClose={() => undefined}
            testID="mine-list-composer"
          />
        </>
      ),
    };

    render(<MineListView {...props} />);

    const addTask = document.querySelector('[data-mine-add-task]');
    const composer = document.querySelector('[data-mine-composer]');

    expect(addTask).not.toBeNull();
    expect(composer).not.toBeNull();

    const { shouldSwallow } = loadShouldSwallow();

    expect(shouldSwallow((selector) => addTask!.closest(selector), 'click')).toBe(false);
    expect(shouldSwallow((selector) => composer!.closest(selector), 'click')).toBe(false);
  });

  it('board: the complete toggle stays live too — the same mutation, the other row component', () => {
    const chrome: MineBoardChrome = {
      unsectioned: 'No section', addSection: 'Add section', addTask: 'Add task',
      sectionAddTask: 'Add a task to this section', columnActions: 'Column actions', dragHint: 'Drag to move',
      sectionName: 'Section name', doneSection: 'Completes tasks dropped here', moveColumn: 'Move column',
      moveLeft: 'Move left', moveRight: 'Move right', hideLane: 'Hide this column',
      hideLaneLast: 'The last column cannot be hidden', hiddenLanes: 'Hidden columns',
      details: { label: 'Board details', title: 'Card details', choices: [], everyone: null }, hint: null,
    };
    const cardVocabulary: MineCardVocabulary = {
      markComplete: 'Mark complete', markIncomplete: 'Mark incomplete', rowMenu: 'More actions',
      priorityUrgent: 'Urgent', repeats: 'Repeat', subtasks: 'Sub-tasks',
    };
    const task: MineCardTask = {
      id: 1, title: 'A task', kind: 'task', kindLabel: null, done: false, canEdit: true, priority: 'medium',
      rank: '', dueValue: '', due: null, assignee: null, labels: [], fields: [], fieldsOwned: true,
      approval: null, repeats: false, blockedCount: 0, blockedTooltip: '', subtasksCount: 0,
      completedSubtasksCount: 0, boardCount: 1, context: null,
    };
    const column: MineBoardColumnShape = { id: '4', name: 'In progress', hideKey: '4', isDone: false };
    const columnEntry: MineBoardViewColumn = { column, tasks: [task], putAway: false, hideDisabled: false, wipTooltip: null };
    const props: MineBoardViewProps = {
      columns: [columnEntry], assigned: null, isSectionGrouping: true, canEdit: true, mayMoveColumns: true,
      details: [], detailsOther: [], menuOffersPlace: true, chrome, descriptionLabel: 'Section description',
      cardVocabulary, icon, onAddTask: vi.fn(), onRenameCommit: vi.fn(), onRenameCancel: vi.fn(),
      onMoveLeft: vi.fn(), onMoveRight: vi.fn(), onHide: vi.fn(), onAddSection: vi.fn(),
      onOpenTask: vi.fn(), onRowMenu: vi.fn(), onToggleDone: vi.fn(), testID: 'view',
    };

    render(<MineBoardView {...props} />);

    const complete = document.querySelector('[data-complete]');
    const row = document.querySelector('[data-task-row][data-task-id]');

    expect(complete).not.toBeNull();
    expect(row).not.toBeNull();

    const { shouldSwallow } = loadShouldSwallow();

    // The complete toggle is a CLICK, and stays live regardless of the
    // board's own `pointerdown`-only drag entry.
    expect(shouldSwallow((selector) => complete!.closest(selector), 'click')).toBe(false);
    // And the row itself: armed for the drag, swallowed for the click that
    // would open the drawer — `task.move`'s own two-question shape, still
    // true after this round's port.
    expect(shouldSwallow((selector) => row!.closest(selector), 'pointerdown')).toBe(false);
    expect(shouldSwallow((selector) => row!.closest(selector), 'click')).toBe(true);
  });

  it('board: the add-task trigger and its open composer field both stay live', () => {
    const chrome: MineBoardChrome = {
      unsectioned: 'No section', addSection: 'Add section', addTask: 'Add task',
      sectionAddTask: 'Add a task to this section', columnActions: 'Column actions', dragHint: 'Drag to move',
      sectionName: 'Section name', doneSection: 'Completes tasks dropped here', moveColumn: 'Move column',
      moveLeft: 'Move left', moveRight: 'Move right', hideLane: 'Hide this column',
      hideLaneLast: 'The last column cannot be hidden', hiddenLanes: 'Hidden columns',
      details: { label: 'Board details', title: 'Card details', choices: [], everyone: null }, hint: null,
    };
    const cardVocabulary: MineCardVocabulary = {
      markComplete: 'Mark complete', markIncomplete: 'Mark incomplete', rowMenu: 'More actions',
      priorityUrgent: 'Urgent', repeats: 'Repeat', subtasks: 'Sub-tasks',
    };
    const column: MineBoardColumnShape = { id: '4', name: 'In progress', hideKey: '4', isDone: false };
    const columnEntry: MineBoardViewColumn = { column, tasks: [], putAway: false, hideDisabled: false, wipTooltip: null };
    const props: MineBoardViewProps = {
      columns: [columnEntry], assigned: null, isSectionGrouping: true, canEdit: true, mayMoveColumns: true,
      details: [], detailsOther: [], menuOffersPlace: true, chrome, descriptionLabel: 'Section description',
      cardVocabulary, icon, onAddTask: vi.fn(), onRenameCommit: vi.fn(), onRenameCancel: vi.fn(),
      onMoveLeft: vi.fn(), onMoveRight: vi.fn(), onHide: vi.fn(), onAddSection: vi.fn(),
      onOpenTask: vi.fn(), onRowMenu: vi.fn(), onToggleDone: vi.fn(), testID: 'view',
      renderComposer: () => (
        <MineBoardComposer
          value=""
          busy={false}
          placeholder="New task"
          onChange={() => undefined}
          onSubmit={() => undefined}
          onClose={() => undefined}
          kind="task"
          testID="mine-board-composer"
        />
      ),
    };

    render(<MineBoardView {...props} />);

    const addTask = document.querySelector('[data-mine-add-task]');
    const composer = document.querySelector('[data-mine-composer]');

    expect(addTask).not.toBeNull();
    expect(composer).not.toBeNull();

    const { shouldSwallow } = loadShouldSwallow();

    expect(shouldSwallow((selector) => addTask!.closest(selector), 'click')).toBe(false);
    expect(shouldSwallow((selector) => composer!.closest(selector), 'click')).toBe(false);
  });

  it('board: a new SECTION\'s composer is a different write with no command, and stays swallowed', () => {
    // ⚠️ THE NEGATIVE CASE, NAMED SO IT IS NOT ASSUMED. `MineBoardComposer`
    // draws the identical field for a section draft; `kind="section"`
    // deliberately withholds `data-mine-composer` so this write — which has
    // no command in commands.ts — is not accidentally unlocked by sharing a
    // component with the one that does.
    const chrome: MineBoardChrome = {
      unsectioned: 'No section', addSection: 'Add section', addTask: 'Add task',
      sectionAddTask: 'Add a task to this section', columnActions: 'Column actions', dragHint: 'Drag to move',
      sectionName: 'Section name', doneSection: 'Completes tasks dropped here', moveColumn: 'Move column',
      moveLeft: 'Move left', moveRight: 'Move right', hideLane: 'Hide this column',
      hideLaneLast: 'The last column cannot be hidden', hiddenLanes: 'Hidden columns',
      details: { label: 'Board details', title: 'Card details', choices: [], everyone: null }, hint: null,
    };
    const cardVocabulary: MineCardVocabulary = {
      markComplete: 'Mark complete', markIncomplete: 'Mark incomplete', rowMenu: 'More actions',
      priorityUrgent: 'Urgent', repeats: 'Repeat', subtasks: 'Sub-tasks',
    };
    const props: MineBoardViewProps = {
      columns: [], assigned: null, isSectionGrouping: true, canEdit: true, mayMoveColumns: true,
      details: [], detailsOther: [], menuOffersPlace: true, chrome, descriptionLabel: 'Section description',
      cardVocabulary, icon, onAddTask: vi.fn(), onRenameCommit: vi.fn(), onRenameCancel: vi.fn(),
      onMoveLeft: vi.fn(), onMoveRight: vi.fn(), onHide: vi.fn(), onAddSection: vi.fn(),
      onOpenTask: vi.fn(), onRowMenu: vi.fn(), onToggleDone: vi.fn(), testID: 'view',
      sectionComposer: (
        <MineBoardComposer
          value=""
          busy={false}
          placeholder="New section"
          onChange={() => undefined}
          onSubmit={() => undefined}
          onClose={() => undefined}
          kind="section"
          testID="mine-board-section-composer"
        />
      ),
    };

    render(<MineBoardView {...props} />);

    const sectionComposer = screen.getByTestId('mine-board-section-composer');

    expect(document.querySelector('[data-mine-composer]')).toBeNull();

    const { shouldSwallow } = loadShouldSwallow();

    expect(shouldSwallow((selector) => sectionComposer.closest(selector), 'click')).toBe(true);
  });

  it("home: a pinned card's fold toggle (no drag handle) is still allowed on a click", () => {
    const { container } = render(
      <div data-home-scope>
        <FoldCard name="today_plan" chrome={{ name: 'Today', glyph: 'fas fa-sun', count: 1, face: null }} open onToggleFold={() => undefined}
          pinned arranging={false} icon={() => null} testID="pinned">{null}</FoldCard>
      </div>,
    );
    const fold = container.querySelector('[data-card-fold]');
    expect(fold).not.toBeNull();
    expect(container.querySelector('[data-card-handle]')).toBeNull();
    expect(loadShouldSwallow().shouldSwallow((selector) => fold!.closest(selector), 'click')).toBe(false);
  });

  it('home: the fold toggle stays live on a click, and the cross that hides a card stays swallowed', () => {
    function CardStub(props: HomeCardComponentProps): React.ReactElement {
      return <span data-testid={`stub-${props.card.card}`}>{props.card.name}</span>;
    }

    const cards: Record<string, HomeCard> = { files: { card: 'files', name: 'Latest files', glyph: 'fas fa-paperclip', count: 4 } };

    render(<HomeView {...homeProps({ layout: { stacks: [[{ kind: 'card', card: 'files' }]] }, cards, renderCard: (name, cardProps) => (name === 'files' ? <CardStub {...cardProps} /> : null) })} />);

    const fold = document.querySelector('[data-card-fold]');
    const hide = document.querySelector('[data-card-hide]');

    expect(fold).not.toBeNull();
    expect(hide).not.toBeNull();
    // No card has a drag handle any more: the arrangement is hide and restore only.
    expect(document.querySelector('[data-card-handle]')).toBeNull();

    const { shouldSwallow } = loadShouldSwallow();

    // A fold writes `localStorage` alone.
    expect(shouldSwallow((selector) => fold!.closest(selector), 'click')).toBe(false);
    // The cross is a real server write (`onHideCard` -> `saveCards()`) with no command of its own.
    expect(shouldSwallow((selector) => hide!.closest(selector), 'click')).toBe(true);
  });

  // Today's top priority and the week row (2026-10-19-home-week-and-day-focus.md, Q11): the web stays online for both
  // rows, so a press is swallowed and the banner explains; the tick is `task.complete`, which the web does hold.
  it('home: the priority sentence and the week row stay swallowed, and the priority tick stays live', () => {
    render(<HomeView {...homeProps({
      intentions: {
        data: { today: { title: 'Ship it', task: { id: 7, done: false, canTick: true } }, week: { titles: ['One'] } },
        words: {
          priorityLabel: 'Top priority', priorityEmpty: 'Set it', placeholder: 'One sentence', unlink: 'Unlink', save: 'Save', close: 'Close',
          markComplete: 'Mark complete', weekLabel: 'The week', weekEmpty: 'Nothing',
        },
        max: 160, editable: true, icon, onSavePriority: vi.fn(), onOpenWeek: vi.fn(),
      },
    })} />);

    const { shouldSwallow } = loadShouldSwallow();
    const pressed = (selector: string): boolean => {
      const node = document.querySelector(selector);

      expect(node, selector).not.toBeNull();

      return shouldSwallow((closest) => node!.closest(closest), 'click');
    };

    expect(pressed('[data-testid="home-intentions-priority-said"]')).toBe(true);
    expect(pressed('[data-week-row]')).toBe(true);
    expect(pressed('[data-priority-tick]')).toBe(false);
  });

  it('home: the late bar and Coming up\'s Show/Hide, and the masthead\'s Add task and Plan with AI, stay live', () => {
    const soonRow = {
      id: 9, title: 'Soon', kind: 'task' as const, canEdit: true, canTick: true, approval: false, priority: '', priorityChip: null,
      urgency: 'soon', repeats: false, late: false, lateText: null, where: null, parent: null, waitingFor: null, due: { kind: 'none' as const },
    };

    render(<HomeView {...homeProps({
      needsYou: { heading: 'Needs you now', shift: { label: 'Reschedule 1 late', overdue: 1 }, more: null, lateBar: { title: '1 task is late', oldest: 'Oldest from Thu 8 Oct' }, rows: [], empty: null },
      dueSoon: { heading: 'Due soon', count: 1, rows: [soonRow], empty: null },
      actions: <><button type="button" data-quick-add-open>Add task</button><button type="button" data-plan-ai-open>Plan with AI</button></>,
    })} />);

    const { shouldSwallow } = loadShouldSwallow();
    const live = (selector: string) => {
      const node = document.querySelector(selector);

      expect(node, selector).not.toBeNull();

      return shouldSwallow((closest) => node!.closest(closest), 'click');
    };

    expect(live('[data-late-toggle]')).toBe(false);
    expect(live('[data-soon-toggle]')).toBe(false);
    expect(live('[data-quick-add-open]')).toBe(false);
    expect(live('[data-plan-ai-open]')).toBe(false);
    // The bar's Reschedule is a write with no command: named so it is not assumed live.
    expect(live('[data-shift-open]')).toBe(true);
  });
});
