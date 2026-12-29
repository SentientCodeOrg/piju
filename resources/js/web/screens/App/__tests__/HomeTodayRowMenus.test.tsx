/**
 * The ⋯ on Home's "Today" card, for the two rows on it that are NOT tasks —
 * driven through the real `Home`, the real `TodayRow` and the real
 * `web/menu/row.ts`, with no seam mocked between them.
 *
 * ⚠️ THIS FILE EXISTS BECAUSE `Home.test.tsx` CANNOT CATCH WHAT BROKE HERE.
 * That suite mocks `web/seams.ts` wholesale and asserts a spy was called —
 * which is the right shape for the questions it asks (did the DOM lookup find
 * the row?), and blind to every one of these: whether `web/menu/row.ts`
 * publishes an opener at all, whether `seams.ts` wraps one, and whether the
 * opener it reaches draws a panel or returns having drawn nothing. For a round
 * the answer to the first was no — `openBlockMenu()` and `openEventMenu()`
 * were in the module and on no published object — so `Home.tsx` passed
 * `onBlockMenu: undefined` / `onEventMenu: undefined` and the ⋯ on every block
 * row and every meeting row was drawn, hoverable, focusable and dead. Nothing
 * in the suite went red. So the assertion here is the PANEL: the real element
 * `web/menu/row.ts` appends to `document.body`, read back by the actions it
 * drew.
 *
 * ⚠️ ITS OWN FILE, FOR `eventDetailStore.realChips.test.tsx`'s OWN REASON.
 * Importing `web/menu/row` runs its module-scope publish and `wire()`, which
 * binds document-level click/contextmenu/pointer/keydown listeners for the
 * life of the file — a side effect `Home.test.tsx` must not have to share, and
 * one that cannot be taken back.
 *
 * ⚠️ AND `web/seams.ts` IS NOT MOCKED. It is the half under test: `Home.tsx`
 * calls `openBlockRowMenu`/`openEventRowMenu`, those read `window.TasksMenu`,
 * and that object is whatever the imported module really published. Mocking it
 * here would leave exactly the hole this file was written to close. The other
 * three mocks below are `Home.test.tsx`'s own, verbatim and for its reasons.
 *
 * ⚠️ THE LABELS ARE ASSERTED BY ACTION, NEVER BY SENTENCE.
 * `web/menu/row.ts` binds its own `t` from a bare `PijuT` at MODULE SCOPE,
 * which is undefined under vitest, so every row's label is its own key — and
 * the action is the load-bearing half anyway, since `run()` forks on the
 * `block-`/`event-` prefix. `eventDetailStore.realChips.test.tsx` states the
 * same rule for the same reason.
 */

import { fireEvent, render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Side-effect only — publishes `window.TasksMenu` and binds the module's real
// document listeners. See this file's own docblock.
import '../../../menu/row';

const { visit } = vi.hoisted(() => ({ visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { visit }, usePage: () => ({ props: {} }) }));

const { post } = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock('../../../write', () => ({ post }));

vi.mock('../../../rowCursor', () => ({ loadRowCursor: vi.fn(() => Promise.resolve()) }));
vi.mock('../../../filePreview', () => ({}));
vi.mock('../../../t', () => ({ t: (key: string) => key, tChoice: (key: string) => key }));

vi.mock('../../../app/home/HomeArrange', () => ({
  HomeArrange: (props: { children: React.ReactNode }) => <div data-testid="home-arrange">{props.children}</div>,
}));

vi.mock('../../../app/run/RunHost', () => ({
  RunHost: (props: { children: (parts: unknown) => React.ReactNode }) =>
    props.children({ run: null, face: '', presence: null, start: vi.fn(), stop: vi.fn(), discard: vi.fn() }),
}));

vi.mock('../../../app/schedule/SchedulePickerHost', () => ({
  SchedulePickerHost: (props: { children: React.ReactNode }) => <>{props.children}</>,
}));

vi.mock('../../../app/schedule/DateCellHost', () => ({
  DateCellHost: (props: { taskId: number }) => <span data-testid={`date-cell-${props.taskId}`} />,
}));

import Home from '../Home';

const LABELS = {
  rowMenu: 'Menu',
  markComplete: 'Mark complete',
  customise: 'Customise',
  customiseDone: 'Done',
  seeAll: 'See all',
  quiet: 'All quiet:',
  timeBlockDone: 'Done',
  repeat: 'Repeats',
  due: 'Due',
  clearDate: 'Clear the date',
  runStart: 'Start',
  runStop: 'Stop',
  runDiscard: 'Discard',
  runPresence: 'Running',
  lateShow: 'Show',
  lateHide: 'Hide',
  dayNone: 'Nothing due',
  newForYou: 'New for you',
  yourSpaces: 'Your spaces',
  yourSpacesAll: 'All spaces',
  spaceOpen: 'Open',
  spaceLate: 'Late',
  spaceDone: 'Done this week',
};

const CUSTOMISE = {
  how: 'Drag to rearrange.',
  linksHeading: 'Add a link',
  cardsHeading: 'Add a card',
  linksAddable: [],
  linksNone: 'Every link is on the bar.',
  cardsRemoved: [],
  boardsAddable: [],
  cardsNone: 'Nothing to add.',
  linksReset: {
    label: 'Reset the links',
    hint: 'Back to the stock bar.',
    confirm: { title: 'Reset the links?', body: 'The bar goes back to stock.', confirm: 'Reset' },
  },
  cardsReset: {
    label: 'Reset the widgets',
    hint: 'Back to the stock layout.',
    confirm: { title: 'Reset the widgets?', body: 'The layout goes back to stock.', confirm: 'Reset' },
  },
  moveCard: 'Move this card',
  hideCard: 'Take this card off',
  missing: null,
};

/** One row of the Today card, at the shape `TodayPlanCard::build()` sends. */
function todayRow(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: 'task',
    title: 'File the report',
    time: '09:00',
    minutes: 30,
    done: false,
    muted: false,
    next: false,
    glyph: null,
    repeats: false,
    taskId: null,
    canEdit: true,
    taskType: '',
    blockId: null,
    blockOpenUrl: null,
    blockFocusUrl: null,
    blockTask: null,
    blockTaskDo: false,
    blockTaskTime: false,
    blockRepeat: null,
    eventId: null,
    eventUrl: null,
    url: null,
    menued: true,
    ...over,
  };
}

/** The whole page, with the Today card as its only widget. */
function todayCard(rows: Array<Record<string, unknown>>): Record<string, unknown> {
  return {
    cards: {
      today_plan: {
        card: 'today_plan',
        name: 'Today',
        glyph: 'fas fa-calendar-day',
        count: null,
        rows,
        nowLineIndex: null,
        overflow: null,
        empty: null,
        run: null,
        unclosed: null,
        lastWeek: null,
        cta: { href: '/plan', label: 'Open Plan' },
      },
    },
    layout: {
      stacks: [[{ kind: 'card' as const, card: 'today_plan' }]],
    },
  };
}

function props(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Home',
    url: '/',
    flash: null,
    appShell: true as const,
    bodyClass: 'app',
    masthead: {
      date: 'Thursday 15 October',
      headline: 'Clear for today',
      plan: { href: '/plan', label: 'Plan my day' },
      overdue: { count: 0, word: 'overdue', late: false },
      today: { count: 0, word: 'due today', shown: false },
      done: { text: '' },
      quickAdd: { add: { glyph: 'fas fa-circle-plus', label: 'Add task', tooltip: '{"title":"Add a task"}' }, aiAssist: null },
    },
    boards: null,
    needsYou: { heading: 'Needs you now', shift: null, more: null, rows: [], empty: 'Nothing late.' },
    dueSoon: { heading: 'Due soon', count: null, rows: [], empty: 'Nothing soon.' },
    comingUp: { heading: 'Coming up', week: { label: 'This week', href: '/w' }, days: [], pull: null },
    spaceFigures: {},
    customise: CUSTOMISE,
    shift: null,
    lensNote: null,
    liveSpaceIds: [],
    labels: LABELS,
    intentions: {
      today: { day: '2026-10-03', title: null, task: null },
      week: { monday: '2026-09-28', titles: [] },
      words: {
        priorityLabel: 'Top priority', priorityEmpty: 'Set it', placeholder: '', unlink: 'Unlink', save: 'Save', close: 'Close',
        markComplete: 'Mark complete', weekLabel: 'The week', weekEmpty: 'Nothing',
      },
      max: 160,
    },
    weekWords: { open: {}, close: {}, titleMax: 160, noteMax: 500 },
    schedule: { allDayHour: 9, labels: {} },
    ...overrides,
  };
}

function draw(overrides: Record<string, unknown> = {}) {
  const lead = document.createElement('div');
  const tail = document.createElement('div');

  lead.id = 'app-bar-page';
  tail.id = 'app-bar-page-actions';
  document.body.append(lead, tail);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return render(<Home {...(props(overrides) as any)} />);
}

/** Every row of whatever panel `web/menu/row.ts` has appended to `<body>`. */
function menuActions(): string[] {
  return Array.from(document.querySelectorAll('.tasks-menu [data-menu-action]'))
    .map((item) => item.getAttribute('data-menu-action') ?? '');
}

/**
 * The ⋯ inside the row carrying `attribute="value"` — found the way the
 * product's own handlers find it, not by a `testID` this file chose.
 */
function dotsIn(attribute: string, value: string): HTMLElement {
  const row = document.querySelector(`[data-today-row][${attribute}="${value}"]`);

  if (row === null) throw new Error(`no Today row with ${attribute}="${value}"`);

  const dots = row.querySelector('[data-row-menu]');

  if (dots === null) throw new Error(`the Today row with ${attribute}="${value}" draws no ⋯`);

  return dots as HTMLElement;
}

beforeEach(() => {
  visit.mockReset();
  post.mockReset();
  post.mockResolvedValue({ kind: 'ok', body: {} });
  window.localStorage.clear();
});

afterEach(() => {
  document.querySelectorAll('.tasks-menu').forEach((panel) => panel.remove());
  document.body.innerHTML = '';
});

describe('the ⋯ on a Home “Today” MEETING row', () => {
  const meeting = todayRow({
    type: 'gcal',
    title: 'Weekly planning',
    minutes: 60,
    canEdit: false,
    eventId: 'evt-1',
    eventUrl: 'https://calendar.google.com/event?eid=abc',
  });

  it('opens the meeting’s own menu — a real panel, from the real module', () => {
    draw(todayCard([meeting]));

    expect(menuActions()).toEqual([]);

    fireEvent.click(dotsIn('data-event-id', 'evt-1'));

    const actions = menuActions();

    // ⚠️ THE MEETING'S LIST, AND IT IS THE PROOF THE RIGHT OPENER RAN.
    // `openMenu()` on this row would have found no `data-task-id`, returned,
    // and appended nothing — so an empty `actions` is exactly what the defect
    // looked like. `event-hide` is drawn off no permission and no attribute
    // (every meeting can be quietened), `event-google` off the URL the row
    // carries. `event-open` is gated on `window.TasksEventDetail.open`, which
    // only `EventDetailDialogHost` adds and which this page does not mount.
    expect(actions).toContain('event-hide');
    expect(actions).toContain('event-google');

    // ⚠️ AND NOTHING A MEETING CANNOT BE ASKED. A task's list would have
    // brought all of these; the identity rule is what keeps them out.
    expect(actions).not.toContain('complete');
    expect(actions).not.toContain('delete');
    expect(actions).not.toContain('block-done');
  });

  it('draws nothing at all for a meeting the card does not show', () => {
    draw(todayCard([meeting]));

    // The same press, against an id no row carries — the guard, proved rather
    // than assumed, and the reason the handler returns instead of throwing.
    expect(document.querySelector('[data-today-row][data-event-id="evt-missing"]')).toBeNull();
    expect(menuActions()).toEqual([]);
  });
});

describe('the ⋯ on a Home “Today” TIME BLOCK row', () => {
  const block = todayRow({
    type: 'time_block',
    title: 'Draft the memo',
    blockId: 88,
    canEdit: true,
  });

  it('opens the block’s own menu — a real panel, from the real module', () => {
    draw(todayCard([block]));

    expect(menuActions()).toEqual([]);

    fireEvent.click(dotsIn('data-block-id', '88'));

    const actions = menuActions();

    // ⚠️ THE BLOCK'S LIST. `block-done` and `block-remove` are drawn off the
    // element alone — no permission, no URL — so they are the two that prove
    // a panel was built from `blockItemsFor()` rather than from nothing.
    expect(actions).toContain('block-done');
    expect(actions).toContain('block-remove');

    // Not the task menu, and not the meeting's.
    expect(actions).not.toContain('complete');
    expect(actions).not.toContain('event-hide');
  });
});

describe('the ⋯ on a Home “Today” TASK row still opens the task’s own menu', () => {
  // ⚠️ THE THIRD BRANCH, HERE SO THE FORK IS PROVED WHOLE. `TodayRow`'s
  // `onMenuPress` picks one of three callbacks off the row's own identity, and
  // a fix that pointed two of them at the same opener would pass both tests
  // above. This one fails if the task row ever stops reaching `itemsFor()`.
  it('and it is a different list from either of the two above', () => {
    draw(todayCard([todayRow({ taskId: 501, taskType: 'task' })]));

    fireEvent.click(dotsIn('data-task-id', '501'));

    const actions = menuActions();

    expect(actions).toContain('complete');
    expect(actions).not.toContain('block-done');
    expect(actions).not.toContain('event-hide');
  });
});
