/**
 * The Mine calendar grid's block row menu, driven through the REAL
 * `web/menu/row.ts` — the one test on this seam that could have caught what
 * `CalendarHost.recurrence.test.tsx`'s attribute-level checks alone cannot:
 * that `web/menu/row.ts:1326`'s own `series = !!state.recurrence` actually
 * reads `true` for a block this host says repeats, and that the menu it
 * builds off that offers "Edit…"/"Stop repeating" (`block-recur-edit` +
 * `block-recur-stop`) rather than "Repeat…" (`block-repeat`, which POSTs a
 * brand new rule with defaults over the reader's real one).
 *
 * The harness is `web/app/mine/__tests__/boardDeletionMenu.test.ts`'s own:
 * `?raw` + `new Function('window', 'document', source)`, loaded against the
 * REAL `document` — the one `render()` mounts `CalendarHost` into — the way
 * `web/app/plan/__tests__/planRowMenuEndToEnd.test.tsx`'s own final two tests
 * do, so a genuine `contextmenu` fired at a node React actually rendered
 * reaches the SAME document-level listener `web/menu/row.ts`'s own `wire()`
 * attaches on a real page.
 *
 * ⚠️ A REAL RIGHT-CLICK, NOT `blockStateOf`/`blockItemsFor` CALLED DIRECTLY
 * — an earlier draft of this file took the direct-call shortcut and reported
 * that NEITHER door into a block's menu worked on this host. That report was
 * half right: `data-today-row` was genuinely missing (`CalendarHost.tsx`'s
 * own SEAM-7-fourth-site effect now stamps it, unconditionally, as its FIRST
 * statement — see that file's own inline comment), and without it
 * `BLOCK_TARGETS` (`.tasks-calendar-item[data-block-id], .tasks-today-row
 * [data-block-id], [data-today-row][data-block-id]`) never matched a
 * class-less Tier A chip at all, so a right-click opened nothing. With that
 * fixed, the right-click path is real and this file now drives it directly:
 * `fireEvent.contextMenu()` on the rendered chip, read the panel `web/menu/
 * row.ts` itself appends to `document.body` back off `[data-menu-action]`.
 *
 * ⚠️ THE ⋯ BUTTON PATH IS A DIFFERENT STORY, AND IT IS NOT A BUG. Digging
 * further: `MineCalendarChip.tsx`'s own row-menu `Pressable` is gated
 * `const rowMenu = (props.offerRowMenu ?? false) && (isTask || isGoogle) &&
 * segment === null` (line ~349) — and that file's own comment says this is
 * PORTED, not invented: `calendar-chip.blade.php:133`'s `$rowMenu` was
 * `(param ?? false) && (id !== null || isEvent) && segment === null`, where
 * `isEvent` means Google only. A time block was NEVER one of the two kinds
 * that gets a ⋯ button here, on Blade OR on this React port — the button
 * simply does not render for a block chip, so there is no `data-row-menu`/
 * `rowMenuFor` node on it to critique for carrying the wrong flavour of
 * identity. Blade's calendar grid relied on the SAME single door this file
 * now drives — a right-click matching `.tasks-calendar-item[data-block-id]`
 * — and never offered a second one for a block. `MineCalendarChip.tsx` is
 * Tier A and outside this unit's ownership regardless; nothing here asks to
 * change it. Verified below (not merely asserted) that the button is absent.
 */

import { fireEvent, render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import menuSource from '../../../menu/row.ts?raw';
import overlayInertSource from '../../../chrome/overlayInert.ts?raw';
import { browserScript, preludeOf } from '../../../../../../tests/js/helpers/typescript.mjs';

/**
 * `web/menu/row.ts` imports two names from `web/chrome/overlayInert.ts` —
 * `closeOverlayAround`, which `leaveModal()` calls, and `OVERLAY_ROOTS`,
 * which `openMenu()` resolves `current.modal` with. `browserScript()` BLANKS
 * a value import rather than resolving it, so without this prelude the very
 * first `openMenu()` is a `ReferenceError` under `'use strict'`. See
 * `preludeOf()`'s own docblock for why it is an IIFE around the real module
 * and not a stub.
 */
const overlayPrelude = (): string =>
  preludeOf(overlayInertSource, ['closeOverlayAround', 'OVERLAY_ROOTS']);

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

import { CalendarHost } from '../CalendarHost';
import type { MineCalendarChip, MineCalendarChrome, MineCalendarProps, MineFilters } from '../props';

/** A time block wire chip — `id` is always null (`props.ts:667-681`'s own contract). */
function blockChip(over: Partial<MineCalendarChip> = {}): MineCalendarChip {
  return { id: null, type: 'time_block', can_edit: true, title: 'Draft the memo', due: '2026-09-10', block_id: 88, ...over };
}

// ⚠️ `React.createElement`, NEVER JSX — this file is `.ts`, not `.tsx`
// (`boardDeletionMenu.test.ts`'s own sibling, the harness this file's own
// top docblock is built on, is `.ts` too), so a `<i />` literal below would
// be a parse error rather than an element.
function icon(glyph: string): React.ReactNode {
  return React.createElement('i', { className: glyph, 'aria-hidden': true });
}

function filters(over: Partial<MineFilters> = {}): MineFilters {
  return {
    assignee: null, creator: null, priority: null, kind: null, label: null, search: null, hideDone: false, pinned: false, held: false,
    due: null, created: null, modified: null, completed: null, space: null, workspace: null,
    field: null, fieldOp: null, fieldValue: null, fieldType: null, fieldIds: [],
    ...over,
  };
}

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
      keys: 'Arrow keys move a day, Page Up and Page Down a month, Home and End the first and last day of the month.',
      scale: 'How much is due', nothing: 'Nothing is due in :year.',
      steps: [
        { level: 0, label: 'Nothing' }, { level: 1, label: '1–2' }, { level: 2, label: '3–5' }, { level: 3, label: '6 or more' },
      ],
    },
  },
  plan: { href: '/plan', label: 'Plan my day', glyph: 'fas fa-wand-magic-sparkles' },
};

function basePage(over: Partial<MineCalendarProps> & { url?: string; calendarChrome?: MineCalendarChrome } = {}) {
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
  const page = basePage(over);

  render(React.createElement(CalendarHost, { page, icon }));

  return { page };
}

/**
 * `web/menu/row.ts`'s window. `TasksBlockRepeat.ask` is stubbed truthy so
 * `blockStateOf()`'s own `editor` feature-detection reads true — without it
 * `blockItemsFor()` draws NEITHER `block-recur-edit` NOR `block-repeat`
 * (both live behind `if (state.editor)`), which would make this test unable
 * to tell "the series was read" apart from "the editor isn't mounted".
 */
function hostFor(): Record<string, unknown> {
  return {
    clearTimeout: window.clearTimeout.bind(window),
    setTimeout: window.setTimeout.bind(window),
    innerWidth: 1200,
    innerHeight: 800,
    addEventListener: vi.fn(),
    alert: vi.fn(),
    location: { href: '' },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    TasksBlockRepeat: { ask: vi.fn() },
    document,
  };
}

/** Loads `web/menu/row.ts` against the REAL `document` — the one `render()` above mounted `CalendarHost` into, and the one `wire()` attaches its real click/contextmenu listeners to. */
function loadMenu(): void {
  new Function('window', 'document', overlayPrelude() + browserScript(menuSource))(hostFor(), document);
}

function menuActions(): string[] {
  return Array.from(document.querySelectorAll('[data-menu-action]')).map((el) => el.getAttribute('data-menu-action') ?? '');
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
  document.querySelectorAll('.tasks-menu').forEach((panel) => panel.remove());
});

describe('the Mine calendar grid\'s block row menu, end to end through web/menu/row.ts', () => {
  // ⚠️ THE WHOLE OF THE DEFECT — falsified by mutation 5 (deriving the map
  // from the resolved chip's `repeats` flag instead of the wire's own
  // `recurrence`): a block wire chip never carries `repeats` at all
  // (`CalendarHost.tsx:469`'s own comment, "a recurring block states it
  // through recurrence, never repeats"), so that mutation empties
  // `blockSeriesById` outright and `series` reads false for every block —
  // the exact defect this unit fixes. Also falsified by dropping the
  // `data-today-row` stamp (a right-click never reaches `BLOCK_TARGETS`,
  // so no panel is drawn at all and `menuActions()` comes back empty).
  it('a real right-click opens Edit/Stop for a block naming a real series, never Repeat…', () => {
    renderHost({
      byDate: {
        '2026-09-10': [blockChip({
          block_id: 88,
          due: '2026-09-10',
          recurrence: { id: 501, frequency: 'weekly', interval: 1, weekdays: 'MO,WE', ends_on: null },
        })],
      },
    });

    loadMenu();

    const chipEl = document.querySelector('[data-mine-cal-chip][data-block-id="88"]') as HTMLElement;

    expect(chipEl).not.toBeNull();
    // The chip itself is what `BLOCK_TARGETS` must match — no ⋯ button to
    // press for a block here at all (see this file's own top docblock, and
    // the dedicated test below that proves it rather than assumes it).
    fireEvent.contextMenu(chipEl, { clientX: 10, clientY: 10 });

    const actions = menuActions();

    expect(actions).toContain('block-recur-edit');
    expect(actions).toContain('block-recur-stop');
    expect(actions).not.toContain('block-repeat');
  });

  it('a real right-click opens Repeat…, never Edit/Stop, for a block naming no series', () => {
    renderHost({
      byDate: {
        '2026-09-10': [blockChip({ block_id: 89, due: '2026-09-10', recurrence: null })],
      },
    });

    loadMenu();

    const chipEl = document.querySelector('[data-mine-cal-chip][data-block-id="89"]') as HTMLElement;

    fireEvent.contextMenu(chipEl, { clientX: 10, clientY: 10 });

    const actions = menuActions();

    expect(actions).toContain('block-repeat');
    expect(actions).not.toContain('block-recur-edit');
    expect(actions).not.toContain('block-recur-stop');
  });

  // ⚠️ THE ⋯ BUTTON FINDING, PROVEN RATHER THAN ASSERTED — see this file's
  // own top docblock. `MineCalendarChip.tsx`'s row-menu `Pressable` never
  // renders for a block chip (`rowMenu = offerRowMenu && (isTask ||
  // isGoogle) && …`, ported verbatim from `calendar-chip.blade.php:133`), so
  // there is no `[data-row-menu]` node on it at all — not a wrong attribute,
  // an absent button. The right-click above is this grid's ONLY door into a
  // block's menu, on Blade and here alike.
  it('renders no ⋯ button on a block chip at all — the right-click above is the only door', () => {
    renderHost({
      byDate: {
        '2026-09-10': [blockChip({ block_id: 90, due: '2026-09-10' })],
      },
    });

    const chipEl = document.querySelector('[data-mine-cal-chip][data-block-id="90"]') as HTMLElement;

    expect(chipEl).not.toBeNull();
    expect(chipEl.querySelector('[data-row-menu]')).toBeNull();
  });
});
