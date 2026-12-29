/**
 * A Google Calendar meeting on `/mine`'s grid, and the two ways a reader asks
 * it anything — driven through the real `MineCalendarChip`, the real
 * `CalendarHost` and the real `web/menu/row.ts`.
 *
 * ⚠️ THIS FILE EXISTS BECAUSE TWO LISTS HAD COME TO DISAGREE ABOUT THE SAME
 * CHIP. `web/chrome/eventDetailStore.ts`'s `SHAPES` had learnt the
 * class-less `[data-mine-cal-chip]` spelling this chip really wears — so the
 * hide/show repaint reached it — while `web/menu/row.ts`'s `EVENT_TARGETS`
 * still knew only `.tasks-calendar-item`, `.tasks-today-row` and
 * `[data-today-row]`, none of which a Tier A chip can carry (`@piju/ui`
 * exposes no `className` route, and this host stamps `data-today-row` on BLOCK
 * chips only — see its own SEAM 7 effect, which queries
 * `[data-mine-cal-chip][data-block-id]`). A right-click on a meeting therefore
 * matched nothing and opened nothing, on `/mine`'s month and week grids and on
 * every other screen that draws this component. That module's own docblock
 * names the cost of the disagreement: "one list disagreeing with the other
 * about which world a chip lives in is how the ⋯ menu and this module come to
 * answer differently about the same meeting."
 *
 * ⚠️ AND THE ⋯ BESIDE IT WAS A DRAWN, DEAD CONTROL — a second half, and not
 * the same defect said twice. `MineCalendarChip.tsx:349`'s gate is
 * `offerRowMenu && (isTask || isGoogle) && segment === null`, ported verbatim
 * from `calendar-chip.blade.php:133`, so a meeting has always been drawn with
 * a ⋯; `CalendarHost.tsx` answered its `onRowMenu` with `if (chip.taskId !==
 * null)` and dropped every meeting on the floor. Fixing the target list alone
 * would have left it dead, because `react-native-web`'s `PressResponder
 * .onClick` calls `stopPropagation()` unconditionally before it looks at
 * `onPress` — so `web/menu/row.ts`'s own delegated `[data-row-menu]` click
 * listener (bubble phase, deliberately) can never see the press. Both halves,
 * or a silent hole becomes a silent lock.
 *
 * ⚠️ REAL COMPONENTS, NOT A `<div>` WITH THE RIGHT ATTRIBUTES ON IT. A fixture
 * built by hand proves `closest()` works and says nothing about whether the
 * product ever renders that node — which is precisely the hole that let this
 * ship. `eventDetailStore.realChips.test.tsx` is the pattern, and its reason
 * for living in a file of its own is this file's too: importing
 * `web/menu/row` runs its module-scope publish and `wire()`, binding
 * document-level listeners for the life of the file.
 *
 * ⚠️ AND `web/seams.ts` IS NOT MOCKED — it is half of what is under test. The
 * ⋯ path is `CalendarHost` → `openEventRowMenu` → `window.TasksMenu
 * .openEventMenu`, and that member is on the object only because
 * `web/menu/row.ts` publishes it. A spy in the middle would prove a call and
 * nothing about the panel.
 *
 * ⚠️ LABELS ARE ASSERTED BY ACTION. `web/menu/row.ts` binds its own `t` from a
 * bare `PijuT` at module scope, undefined under vitest, so every row's label
 * is its key — and `run()` forks on the action's `event-` prefix anyway.
 */

import { fireEvent, render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Side-effect only — publishes `window.TasksMenu` and binds the module's real
// document listeners. See this file's own docblock.
import '../../../menu/row';

const { armMineChipDragSpy, armMineSpanDragSpy } = vi.hoisted(() => ({
  armMineChipDragSpy: vi.fn<typeof import('../chipDrag').armMineChipDrag>(async () => undefined),
  armMineSpanDragSpy: vi.fn<typeof import('../spanDrag').armMineSpanDrag>(() => () => undefined),
}));

vi.mock('@inertiajs/react', () => ({ router: { visit: vi.fn() }, usePage: () => ({ props: { reader: { region: { weekStart: 1, clock: '24h' } } } }) }));

vi.mock('../chipDrag', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../chipDrag')>();

  return { ...actual, armMineChipDrag: armMineChipDragSpy };
});

vi.mock('../spanDrag', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../spanDrag')>();

  return { ...actual, armMineSpanDrag: armMineSpanDragSpy };
});

import {
  MineCalendarChip,
  type MineCalendarChipProps,
  type MineCalendarChipShape,
  type MineCalendarChipVocabulary,
} from '../../../../ui/app/mine/MineCalendarChip';
import { CalendarHost } from '../CalendarHost';
import type { MineCalendarChip as MineCalendarChipWire, MineCalendarChrome, MineCalendarProps, MineFilters } from '../props';

function icon(glyph: string): React.ReactNode {
  return <i className={glyph} aria-hidden />;
}

// ─────────────────────────────────────────────────────────────────────────────
// The real chip, on its own.

function vocabulary(): MineCalendarChipVocabulary {
  return {
    rowMenu: 'More actions',
    typeMilestone: 'Milestone',
    typeApproval: 'Approval',
    googleEvent: 'Calendar',
    timeBlock: 'Time block',
    repeats: 'Repeat',
    timeBlockDone: 'Completed',
    priorityUrgent: 'Urgent',
    priorityHigh: 'High',
    priorityMedium: 'Medium',
    priorityLow: 'Low',
  };
}

function googleChip(over: Partial<MineCalendarChipShape> = {}): MineCalendarChipShape {
  return {
    taskId: null,
    eventId: 'evt-1',
    blockId: null,
    title: 'Weekly planning',
    due: null,
    start: null,
    time: '09:00',
    kind: 'gcal',
    done: false,
    priority: '',
    color: '#4285f4',
    canEdit: false,
    repeats: false,
    rank: '',
    fields: [],
    labels: [],
    assignee: null,
    context: 'Work',
    eventHidden: false,
    ...over,
  } as MineCalendarChipShape;
}

function chipProps(over: Partial<MineCalendarChipProps> = {}): MineCalendarChipProps {
  return {
    chip: googleChip(),
    vocabulary: vocabulary(),
    icon,
    onOpen: vi.fn(),
    onRowMenu: vi.fn(),
    testID: 'chip',
    ...over,
  } as MineCalendarChipProps;
}

/** `window.TasksMenu.EVENT_TARGETS` — the real, imported list. */
function eventTargets(): string {
  return (window as unknown as { TasksMenu: { EVENT_TARGETS: string } }).TasksMenu.EVENT_TARGETS;
}

/** Every row of whatever panel `web/menu/row.ts` has appended to `<body>`. */
function menuActions(): string[] {
  return Array.from(document.querySelectorAll('.tasks-menu [data-menu-action]'))
    .map((item) => item.getAttribute('data-menu-action') ?? '');
}

// ─────────────────────────────────────────────────────────────────────────────
// The real host, for the ⋯. Fixture shape copied from
// `mineCalendarRowMenu.test.ts`, which drives the same grid for a block.

const CHROME: MineCalendarChrome = {
  details: {
    label: 'Week', icon: 'fas fa-calendar-week', windowTitle: 'View', title: 'Details',
    modes: [
      { key: 'year', icon: 'fas fa-calendar', label: 'Year', href: '/mine?view=calendar&cal=year&year=2026', current: false },
      { key: 'month', icon: 'fas fa-calendar-days', label: 'Month', href: '/mine?view=calendar&cal=month&month=2026-09', current: false },
      { key: 'week', icon: 'fas fa-calendar-week', label: 'Week', href: '/mine?view=calendar&cal=week&week=2026-09-07', current: true },
      { key: 'days', icon: 'fas fa-calendar-day', label: 'Days', href: '/mine?view=calendar&cal=days&day=2026-09-10&span=3', current: false },
      { key: 'day', icon: 'fas fa-sun', label: 'Day', href: '/mine?view=calendar&cal=day&day=2026-09-10', current: false },
    ],
    choices: [
      { key: 'due', label: 'Due date' },
      { key: 'labels', label: 'Labels' },
    ],
    everyone: null,
  },
  nav: {
    label: '7 – 13 September 2026',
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
    year: {
      keys: 'Arrow keys move a day.',
      scale: 'How much is due', nothing: 'Nothing is due in :year.',
      steps: [
        { level: 0, label: 'Nothing' }, { level: 1, label: '1–2' }, { level: 2, label: '3–5' }, { level: 3, label: '6 or more' },
      ],
    },
  },
  plan: { href: '/plan', label: 'Plan my day', glyph: 'fas fa-wand-magic-sparkles' },
};

function filters(over: Partial<MineFilters> = {}): MineFilters {
  return {
    assignee: null, creator: null, priority: null, kind: null, label: null, search: null, hideDone: false, pinned: false, held: false,
    due: null, created: null, modified: null, completed: null, space: null, workspace: null,
    field: null, fieldOp: null, fieldValue: null, fieldType: null, fieldIds: [],
    ...over,
  };
}

/** A Google meeting as it arrives on the `/mine` wire. */
function meetingWire(over: Partial<MineCalendarChipWire> = {}): MineCalendarChipWire {
  return {
    id: null,
    type: 'gcal',
    can_edit: false,
    title: 'Weekly planning',
    due: '2026-09-10',
    time: '09:00',
    event_id: 'evt-1',
    ...over,
  } as MineCalendarChipWire;
}

function basePage(over: Partial<MineCalendarProps> & { url?: string } = {}) {
  const { url = '/mine?view=calendar&cal=week&week=2026-09-07', ...rest } = over;

  return {
    view: 'calendar' as const,
    scope: 'all' as const,
    sort: { key: 'manual', direction: 'asc' as const, sorts: [] },
    filters: filters(),
    sortOptions: ['manual'],
    grouping: { key: 'due' },
    groupOptions: ['due'],
    sortQuery: [] as [],
    savedViews: [],
    savedViewCurrent: null,
    savedViewState: '',
    bareUrlClaimed: false,
    workspaceColumn: false,
    workspaces: [] as [],
    workspaceLens: null,
    rememberState: null,
    rememberSpaceId: 4,
    liveSpaceIds: [4],
    canEdit: true as const,
    editableSpaceIds: [4],
    bodyClass: 'tasks-page',
    labels: [],
    mineLabels: [],
    spaces: [{ id: 4, name: 'My tasks', tenant_id: 1, personal: true as const }],
    space: { id: 4, name: 'My tasks' },
    readerNow: '2026-09-10T09:00:00+00:00',
    cursor: null,
    hasMore: false,
    truncated: false,
    ceiling: 258,
    displayCap: 900,
    total: 1,
    fetchMoreOnly: ['calendar', 'byDate', 'spanRows', 'spanChips', 'barChips', 'undated'],
    ownSummary: { count: 1, total: 1 },
    assignedSummary: { count: 0, total: 0, label: 'Assigned to you' },
    calendar: { mode: 'week' as const, anchor: '2026-09-07T00:00:00+00:00', gridStart: '2026-09-07', gridEnd: '2026-09-13', span: 7, now: '2026-09-10T09:00:00+00:00' },
    byDate: {},
    spanRows: {},
    spanChips: {},
    barChips: {},
    agenda: null,
    daysAgenda: null,
    year: null,
    undated: [],
    arrange: { open: null, due: ['none'], group: 'list', space: null, hierarchy: true },
    detailChoices: ['due', 'labels'],
    details: ['due', 'labels'],
    canSetDefault: false as const,
    everyone: [],
    newTaskMinutes: null,
    timeBlocks: false,
    openRun: null,
    blockLogTime: false,
    fields: [],
    assignable: [],
    people: [] as [],
    calendarChrome: CHROME,
    truncatedNote: null,
    url,
    ...rest,
  };
}

function renderHost(over: Parameters<typeof basePage>[0] = {}) {
  render(<CalendarHost page={basePage(over)} icon={icon} />);
}

beforeEach(() => {
  document.body.innerHTML = '<div data-mine-view-tool-slot=""></div>';
  vi.clearAllMocks();
  document.documentElement.lang = 'en';
});

afterEach(() => {
  document.querySelectorAll('.tasks-menu').forEach((panel) => panel.remove());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ─────────────────────────────────────────────────────────────────────────────

describe('the menu’s meeting target list reaches the chip the product really draws', () => {
  it('matches a real MineCalendarChip rendered for a Google event', () => {
    render(<MineCalendarChip {...chipProps()} />);

    const chip = document.querySelector('[data-mine-cal-chip][data-event-id="evt-1"]') as HTMLElement;

    expect(chip).not.toBeNull();
    // The two halves of why the old list missed it: no class to match on, and
    // no `data-today-row` — that mark is stamped on BLOCK chips only, by the
    // host's own SEAM 7 effect.
    expect(chip.className).not.toContain('tasks-calendar-item');
    expect(chip.hasAttribute('data-today-row')).toBe(false);

    expect(chip.closest(eventTargets())).toBe(chip);
  });

  it('never claims the task or the time block the same component draws', () => {
    render(
      <>
        <MineCalendarChip {...chipProps({ chip: googleChip({ taskId: 7, eventId: null, kind: 'task', priority: 'medium' }), testID: 'task' })} />
        <MineCalendarChip {...chipProps({ chip: googleChip({ eventId: null, blockId: 'b-3', kind: 'time_block' }), testID: 'block' })} />
      </>
    );

    expect(document.querySelectorAll(eventTargets())).toHaveLength(0);
  });

  it('a real right-click on that chip opens the meeting’s own menu', () => {
    render(<MineCalendarChip {...chipProps()} />);

    const chip = document.querySelector('[data-mine-cal-chip][data-event-id="evt-1"]') as HTMLElement;

    expect(menuActions()).toEqual([]);

    // ⚠️ RIGHT-CLICK IS THE ONE GESTURE `PressResponder` LETS THROUGH, which
    // is why this door works with no bridge at all — and why it was the whole
    // of what the target list was costing.
    fireEvent.contextMenu(chip, { clientX: 10, clientY: 10 });

    const actions = menuActions();

    // ⚠️ `event-hide` IS DRAWN OFF NO PERMISSION AND NO ATTRIBUTE — every
    // meeting on this grid can be quietened, which is why `openEventMenu()`
    // has no empty-list case to refuse on. `event-google` is absent here on
    // purpose: `MineWire::slimCalendarChip()` unsets `url` on every calendar
    // chip, so no `/mine` meeting has ever carried a Google address — Blade
    // drew from the same wire.
    expect(actions).toContain('event-hide');
    expect(actions).not.toContain('complete');
    expect(actions).not.toContain('block-done');
  });
});

describe('the ⋯ on a Google meeting, on the real grid', () => {
  it('is drawn — the gate is ported from Blade and admits a meeting', () => {
    renderHost({ byDate: { '2026-09-10': [meetingWire()] } });

    const chip = document.querySelector('[data-mine-cal-chip][data-event-id="evt-1"]') as HTMLElement;

    expect(chip).not.toBeNull();
    expect(chip.querySelector('[data-row-menu]')).not.toBeNull();
    // The chip names the meeting on its own button, which is how the host
    // finds it back without interpolating Google's id into a selector.
    expect(chip.querySelector('[data-row-menu-for="evt-1"]')).not.toBeNull();
  });

  it('opens the meeting’s own menu when pressed — a real panel, through the real seam', () => {
    renderHost({ byDate: { '2026-09-10': [meetingWire()] } });

    const dots = document.querySelector('[data-mine-cal-chip][data-event-id="evt-1"] [data-row-menu]') as HTMLElement;

    expect(menuActions()).toEqual([]);

    fireEvent.click(dots);

    const actions = menuActions();

    // ⚠️ AN EMPTY LIST IS EXACTLY WHAT THE DEFECT LOOKED LIKE — the button was
    // drawn, the press landed, and nothing was appended. It is also what
    // calling the TASK opener on this chip would produce: `stateOf()` finds no
    // `data-task-id`, `openMenu()` returns, and the press looks answered.
    expect(actions).toContain('event-hide');
    expect(actions).not.toContain('complete');
    expect(actions).not.toContain('delete');
  });

  it('still opens the TASK menu for a task chip on the same grid', () => {
    // ⚠️ THE FORK PROVED WHOLE. A fix that pointed both arms of
    // `onRowMenu` at the event opener would pass the test above.
    renderHost({
      byDate: {
        '2026-09-10': [{ id: 71, type: 'task', can_edit: true, title: 'File the report', due: '2026-09-10', priority: 'medium', rank: 'a' } as unknown as MineCalendarChipWire],
      },
    });

    const dots = document.querySelector('[data-mine-cal-chip][data-task-id="71"] [data-row-menu]') as HTMLElement;

    expect(dots).not.toBeNull();

    fireEvent.click(dots);

    const actions = menuActions();

    expect(actions).toContain('complete');
    expect(actions).not.toContain('event-hide');
  });
});
