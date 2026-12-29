/**
 * The front page's container: the six writes, the exact `only:` list each one
 * re-asks with, and the two facts about the page that live outside its own
 * tree.
 *
 * ⚠️ `router` IS MOCKED WITH `visit` AND NOTHING ELSE, ON PURPOSE. A call to
 * `router.reload()` would throw here rather than pass quietly — which is the
 * whole point: `reload()` forces `async: true`, is uninterruptible, and its
 * `shouldSetPage()` ignores the query string this page carries (`?workspace=`).
 *
 * ⚠️ AND `layout` IS ASSERTED IN BOTH OF THE LISTS THAT CAN EMPTY A CARD. The
 * approvals card's "nothing to say today" is `layout.stacks[i][j].kind ===
 * 'place'`, derived server-side: leave `layout` out of the live re-ask or the
 * overdue shift and React draws an empty card where Blade drew a hidden
 * marker, and the reader's own position for it is lost on the next save.
 *
 * ⚠️ `HomeArrange`, `RunHost` AND `SchedulePickerHost` ARE STUBBED. Each has
 * its own suite (`web/app/home/__tests__/`, `web/app/run/__tests__/`,
 * `web/app/schedule/__tests__/`); here they are pass-throughs, so what is
 * proved is the wiring between the real `HomeView` tree and this container's
 * callbacks rather than three subtrees a second time.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { visit, page } = vi.hoisted(() => ({ visit: vi.fn(), page: { props: {} as Record<string, unknown> } }));

vi.mock('@inertiajs/react', () => ({ router: { visit }, usePage: () => page }));

const { post } = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock('../../../write', () => ({ post }));

const book = vi.hoisted(() => ({ options: null as null | { onDrop(taskId: number, wanted: number): void }, next: vi.fn() }));

vi.mock('../../../app/home/bookDrag', async (original) => ({
  ...(await original<typeof import('../../../app/home/bookDrag')>()),
  armBookDrag: (options: { onDrop(taskId: number, wanted: number): void }) => {
    book.options = options;

    return () => undefined;
  },
  bookNextSlot: book.next,
}));

const seams = vi.hoisted(() => ({
  closeDrawer: vi.fn(),
  confirmThen: vi.fn(),
  filePreview: vi.fn(() => undefined),
  flash: vi.fn(),
  // ⚠️ `web/undo.ts` IS NOT MOCKED IN THIS FILE — `offerUndoComplete`'s own
  // `offer()` reaches these two through `./seams`, which resolves to the
  // SAME `web/seams.ts` this mock replaces regardless of the relative
  // specifier either file wrote it with.
  flashSay: vi.fn(() => 1),
  dismissFlash: vi.fn(),
  openDrawer: vi.fn(),
  openNoteMenu: vi.fn(),
  openRowMenu: vi.fn(),
  putCursorOn: vi.fn(),
  toggleComplete: vi.fn(),
}));

vi.mock('../../../seams', () => seams);
vi.mock('../../../complete', () => ({ loadComplete: () => Promise.resolve() }));
vi.mock('../../../app/plan/PlanWeekHost', () => ({
  PlanWeekHost: (props: { onSaved?: () => void }) => <button type="button" data-testid="week-host" onClick={() => props.onSaved?.()} />,
}));
vi.mock('../../../rowCursor', () => ({ loadRowCursor: vi.fn(() => Promise.resolve()) }));
vi.mock('../../../filePreview', () => ({}));
// The glance sentences carry their numbers, so a test can read the minutes off them.
vi.mock('../../../t', () => ({
  tChoice: (key: string, count: number) => `${key}|${count}`,
  t: (key: string, params?: Record<string, string | number>) =>
    (key.startsWith('home_today_') || key === 'book_booked') && params !== undefined ? `${key}|${Object.values(params).join('|')}` : key,
}));

vi.mock('../../../app/home/HomeArrange', () => ({
  HomeArrange: (props: { arranging: boolean; children: React.ReactNode }) => (
    <div data-testid="home-arrange" data-arranging={props.arranging ? '1' : '0'}>
      {props.children}
    </div>
  ),
}));

vi.mock('../../../app/run/RunHost', () => ({
  RunHost: (props: { children: (parts: unknown) => React.ReactNode }) =>
    props.children({ run: null, face: '', presence: null, start: vi.fn(), stop: vi.fn(), discard: vi.fn() }),
}));

vi.mock('../../../app/schedule/SchedulePickerHost', () => ({
  SchedulePickerHost: (props: { children: React.ReactNode }) => <>{props.children}</>,
}));

vi.mock('../../../app/home/StaleReviewHost', () => ({
  StaleReviewHost: (props: { open: boolean; onClose(): void; onChanged(): void }) =>
    props.open ? (
      <button type="button" data-testid="stale-host" onClick={() => { props.onClose(); props.onChanged(); }} />
    ) : null,
}));

vi.mock('../../../app/plan/PlanAtHost', () => ({ PlanAtHost: () => null }));

vi.mock('../../../app/schedule/DateCellHost', () => ({
  DateCellHost: (props: { taskId: number; due: { late?: string } }) => (
    <span data-testid={`date-cell-${props.taskId}`} data-late={props.due.late ?? ''} />
  ),
}));

import Home from '../Home';
import { load as loadLocale } from '../../../../lang/store.js';
import { forgetEventDetail, readShowingEvent } from '../../../chrome/eventDetailStore';
import { _resetForTests as resetWeekStore, readPlanWeekOpen } from '../../../app/plan/planWeekStore';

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
  swipes: 'Swipe rows on a phone',
  lateShow: 'Show',
  lateHide: 'Hide',
  dayNone: 'Nothing due',
  newForYou: 'New for you',
  yourSpaces: 'Your spaces',
  yourSpacesAll: 'All spaces',
  spaceOpen: 'open',
  spaceLate: 'late',
  spaceDone: 'done this week',
  doneUndoNote: 'Task completed.',
  doneUndo: 'Undo',
  planAt: { go: 'Set this time aside', cancel: 'Cancel' },
  review: { title: 'Still relevant?', progress: ':n of :total', reschedule: 'Reschedule', tomorrow: 'Tomorrow', nextWeek: 'Next week', someday: 'Someday', done: 'Done', drop: 'Drop', skip: 'Skip', close: 'Close', empty: 'Nothing stale left' },
};

const CUSTOMISE = {
  how: 'Drag to rearrange.',
  linksHeading: 'Add a link',
  cardsHeading: 'Add a card',
  linksAddable: [{ key: 'week', label: 'This week', icon: 'fas fa-calendar-week', saved: false }],
  linksNone: 'Every link is on the bar.',
  cardsRemoved: [{ card: 'mentions', label: 'Mentions' }],
  boardsAddable: [{ id: 4, label: 'Add Marketing site' }],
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

const DAYS = ['2026-10-04', '2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10'].map((day, index) => ({
  day, name: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][index], date: String(4 + index),
  first: index === 1 ? 'Draft the brief' : null, firstId: index === 1 ? 77 : null, more: null, href: `/plan?day=${day}`,
}));

const COMING_UP = {
  heading: 'Coming up',
  week: { label: 'Week view', href: '/plan?view=week' },
  days: DAYS,
  pull: { label: 'Pull Draft the brief into today', taskId: 77, day: '2026-10-05', time: '14:30' as string | null },
};

/** A `needsYou` that carries the one late bar, as `HomeScreen::needsYou()` sends it while anything is late. */
const LATE_BAR = { title: '2 tasks late', oldest: 'The oldest is 12 days late' };

function taskRow(id: number, over: Record<string, unknown> = {}) {
  return {
    id, title: `Task ${id}`, kind: 'task', canEdit: true, canTick: true, approval: false, priority: 'medium', priorityChip: null,
    urgency: '', repeats: false, late: false, lateText: null, where: null, parent: null, waitingFor: null, due: { kind: 'none' },
    ...over,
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
      overdue: { count: 2, word: 'overdue', late: true },
      today: { count: 1, word: 'due today', shown: true },
      done: { text: '3 done this week' },
      summary: '1 due today · 2 late, oldest 12 days',
      date: 'Saturday 3 October',
      headline: '2 late and 1 due today',
      plan: { href: '/plan', label: 'Plan my day' },
      quickAdd: {
        add: { glyph: 'fas fa-circle-plus', label: 'Add task', tooltip: 'Add a task' },
        aiAssist: null,
      },
    },
    boards: null,
    needsYou: {
      heading: 'Needs you now',
      shift: { label: 'Reschedule everything late', overdue: 2 },
      lateBar: LATE_BAR,
      more: null,
      rows: [],
      empty: 'Nothing late.',
    },
    dueSoon: { heading: 'Due soon', count: null, rows: [], empty: 'Nothing soon.' },
    comingUp: COMING_UP,
    spaceFigures: {},
    customise: CUSTOMISE,
    layout: {
      stacks: [[{ kind: 'card' as const, card: 'blocked' }], [{ kind: 'slot' as const, card: 'mentions' }]],
    },
    cards: {
      blocked: { card: 'blocked', name: 'Blocked', glyph: 'fas fa-ban', count: 0, rows: [], empty: 'Nothing blocked.', showMore: null },
    },
    shift: {
      title: 'Reschedule everything late',
      said: 'The oldest lands on the day you pick.',
      startLabel: 'Start from',
      goLabel: 'Reschedule',
      cancelLabel: 'Cancel',
      closeLabel: 'Close',
      options: [{ start: 0, word: 'Today', day: 'Mon 7 Sep', count: '2 tasks', reaches: null }],
    },
    lensNote: null,
    liveSpaceIds: [1, 2],
    labels: LABELS,
    gettingStarted: null,
    intentions: {
      today: { day: '2026-10-03', title: 'Send the investor update', task: null },
      week: { monday: '2026-09-28', titles: ['Ship the billing page'] },
      words: {
        priorityLabel: "Today's top priority", priorityEmpty: "Set today's top priority", placeholder: 'One sentence', unlink: 'Unlink the task',
        save: 'Save', close: 'Close', markComplete: 'Mark complete', weekLabel: 'What this week is for', weekEmpty: 'Nothing written down for this week yet.',
      },
      max: 160,
    },
    weekWords: { open: {}, close: {}, titleMax: 160, noteMax: 500 },
    schedule: { allDayHour: 9, labels: {}, today: '2026-10-03' },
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

/**
 * The Tier A controls carry no `testID` of their own: `FoldCard` marks them
 * with the same attributes the vanilla module used, so these read the DOM the
 * way `home-arrange.js` did.
 */
function card(name: string): Element {
  const found = document.querySelector(`[data-home-fold="${name}"]`);

  if (found === null) throw new Error(`no card called ${name}`);

  return found;
}

function summary(name: string): HTMLElement {
  return card(name).querySelector('[aria-expanded]') as HTMLElement;
}

function hideCardButton(name: string): HTMLElement {
  return card(name).querySelector('[data-card-hide]') as HTMLElement;
}

/** The page's own stored fold state: `fold.ts` writes only the `true` ones. */
function storedFolds(): Record<string, boolean> {
  return JSON.parse(window.localStorage.getItem('app.home.folded') ?? '{}');
}

/** Every `/home/usage` post so far, the counter `sendUsage` fires for a card's fold, unfold and open. */
const usage = () => post.mock.calls.filter(([url]) => url === '/home/usage');

/** Let the write chain and its re-ask settle. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** The visit's `only:` list, for the nth visit. */
function only(index = 0): string[] {
  return (visit.mock.calls[index][1] as { only: string[] }).only;
}

beforeEach(() => {
  loadLocale('en', {});
  page.props = {};
  visit.mockReset();
  post.mockReset();
  post.mockResolvedValue({ kind: 'ok', body: {} });
  seams.confirmThen.mockReset();
  seams.confirmThen.mockImplementation((request: { onConfirm(): void }) => request.onConfirm());
  seams.flash.mockReset();
  seams.flashSay.mockClear();
  seams.dismissFlash.mockClear();
  seams.toggleComplete.mockReset();
  resetWeekStore();
  window.localStorage.clear();
});

afterEach(() => {
  document.body.innerHTML = '';
});

function pinnedRow(id: number, over: Record<string, unknown> = {}) {
  return {
    id, title: `Pinned ${id}`, kind: 'task', canEdit: true, canTick: true, approval: false, priority: 'medium', priorityChip: null,
    urgency: '', repeats: false, late: false, lateText: null, where: 'Marketing site', parent: null, waitingFor: null,
    due: { kind: 'edit', value: '2026-10-06', text: 'Tue', title: 'Tue 6 Oct', late: null }, dueYmd: '2026-10-06', countdown: 'x',
    ...over,
  };
}

describe('the pinned band', () => {
  it('draws the server rows above the lists with the countdown stated from the reader day, and routes the press to the row menu', () => {
    draw({
      pinned: {
        heading: 'Pinned',
        rows: [pinnedRow(7), pinnedRow(8, { dueYmd: '2026-10-03', due: { kind: 'edit', value: '2026-10-03', text: 'Today', title: 'Today', late: null } }), pinnedRow(9, { dueYmd: null, due: { kind: 'edit', value: '', text: '', title: '', late: null } })],
        total: 7,
        more: { href: '/mine?view=list&pinned=only', label: 'See all pinned' },
      },
    });

    const band = document.querySelector('[data-pinned-band]') as HTMLElement;

    expect(band.textContent).toContain('Pinned 7');
    expect(band.textContent).toContain('days_left|3');
    expect(band.textContent).toContain('due_today_left');
    expect(band.querySelectorAll('[data-task-id]').length).toBe(3);

    fireEvent.click(band.querySelector('[data-row-menu]') as HTMLElement);
    expect(seams.openRowMenu).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText('See all pinned'));
    expect(visit).toHaveBeenCalledWith('/mine?view=list&pinned=only');
  });

  it('draws nothing when there are no pins', () => {
    draw({ pinned: null });
    expect(document.querySelector('[data-pinned-band]')).toBeNull();
  });
});

// `Home.tsx`'s `AFTER_SHIFT`, written out: the page's own fields, then the day sheet's two (`comingUp`, `spaceFigures`).
const AFTER_SHIFT = ['masthead', 'pinned', 'needsYou', 'dueSoon', 'comingUp', 'spaceFigures', 'cards', 'shift', 'layout', 'gettingStarted', 'intentions'];

describe('today\'s top priority and the week', () => {
  const linked = { day: '2026-10-03', title: 'Ship the billing page', task: { id: 7, tenantId: 1, done: false, canTick: true } };
  const withTask = () => ({ intentions: { ...(props().intentions as object), today: linked } });

  it('saves the sentence as {title} alone, then re-asks only the block', async () => {
    draw();

    fireEvent.click(screen.getByTestId('home-view-intentions-priority-said'));
    fireEvent.change(screen.getByPlaceholderText('One sentence'), { target: { value: 'New sentence' } });
    await act(async () => { fireEvent.click(screen.getByTestId('home-view-intentions-priority-save')); });

    expect(post).toHaveBeenCalledWith('/plan/priority', { title: 'New sentence' });
    expect(only()).toEqual(['intentions']);
  });

  it('draws the answer at once and does not re-ask the block', async () => {
    const answer = { ...(props().intentions as object), today: { day: '2026-10-03', title: 'The answered sentence', task: null } };

    post.mockResolvedValueOnce({ kind: 'ok', body: { intentions: answer } });
    draw();

    fireEvent.click(screen.getByTestId('home-view-intentions-priority-said'));
    fireEvent.change(screen.getByPlaceholderText('One sentence'), { target: { value: 'The answered sentence' } });
    await act(async () => { fireEvent.click(screen.getByTestId('home-view-intentions-priority-save')); });

    expect(screen.getByText('The answered sentence')).toBeTruthy();
    expect(screen.queryByText('Send the investor update')).toBeNull();
    expect(visit).not.toHaveBeenCalled();
  });

  it('unlinks as {title, task_id: null}', async () => {
    draw(withTask());

    fireEvent.click(screen.getByTestId('home-view-intentions-priority-said'));
    await act(async () => { fireEvent.click(screen.getByText('Unlink the task')); });

    expect(post).toHaveBeenCalledWith('/plan/priority', { title: 'Ship the billing page', task_id: null });
  });

  it('keeps the draft and shows the refusal\'s sentence', async () => {
    post.mockResolvedValueOnce({ kind: 'refused', error: 'Write the priority as text.', body: {} });
    draw();

    fireEvent.click(screen.getByTestId('home-view-intentions-priority-said'));
    await act(async () => { fireEvent.click(screen.getByTestId('home-view-intentions-priority-save')); });

    expect(screen.getByText('Write the priority as text.')).toBeTruthy();
    expect(visit).not.toHaveBeenCalled();
  });

  it('hands the priority tick\'s own node to the completion door with the state asked for', async () => {
    draw(withTask());

    await act(async () => { fireEvent.click(screen.getByTestId('home-view-intentions-priority-tick')); });

    expect(seams.toggleComplete).toHaveBeenCalledTimes(1);
    const [node, done] = seams.toggleComplete.mock.calls[0] as unknown as [HTMLElement, boolean];

    expect(node.hasAttribute('data-priority-tick')).toBe(true);
    expect(done).toBe(true);
    expect(post).not.toHaveBeenCalled();
  });

  // `toggleComplete` writes the state it was asked for onto the node and nowhere else (`web/completeToggle.ts`'s shim).
  const nodeTakesIt = (): void => {
    seams.toggleComplete.mockImplementation((node: Element, done: boolean) => node.setAttribute('aria-checked', String(done)));
  };

  it('draws the box checked from the node while the prop is stale, and a second press asks for the reopen', async () => {
    nodeTakesIt();
    draw(withTask());
    const tick = screen.getByTestId('home-view-intentions-priority-tick');

    await act(async () => { fireEvent.click(tick); });
    expect(tick.querySelector('.fa-check')).not.toBeNull();

    await act(async () => { fireEvent.click(tick); });
    expect(seams.toggleComplete.mock.calls.map((call) => call[1])).toEqual([true, false]);
    expect(tick.querySelector('.fa-check')).toBeNull();
  });

  it('draws the box unchecked again when the door writes the refusal back onto the node', async () => {
    nodeTakesIt();
    draw(withTask());
    const tick = screen.getByTestId('home-view-intentions-priority-tick');

    await act(async () => { fireEvent.click(tick); });
    expect(tick.querySelector('.fa-check')).not.toBeNull();

    await act(async () => { tick.setAttribute('aria-checked', 'false'); });
    expect(tick.querySelector('.fa-check')).toBeNull();
  });

  it('with the same task in Needs you, a Needs-you tick toggles the Needs-you node, not the priority tick', async () => {
    draw({ ...withTask(), needsYou: { ...(props().needsYou as object), rows: [taskRow(7)] } });

    const rowTick = document.querySelector('[data-complete="7"]:not([data-priority-tick])') as HTMLElement;

    expect(rowTick).not.toBeNull();
    await act(async () => { fireEvent.click(rowTick); });

    expect(seams.toggleComplete).toHaveBeenCalledTimes(1);
    expect((seams.toggleComplete.mock.calls[0] as unknown as [HTMLElement])[0]).toBe(rowTick);
  });

  it('opens the week editor over Home on the week\'s Monday, and mounts its host only then', async () => {
    draw();

    expect(screen.queryByTestId('week-host')).toBeNull();
    await act(async () => { fireEvent.click(screen.getByTestId('home-view-intentions-week')); });

    expect(readPlanWeekOpen()).toEqual({ open: true, which: 'open', day: '2026-09-28' });
    expect(screen.getByTestId('week-host')).toBeTruthy();
  });

  it('re-asks only the block after a week save', async () => {
    draw();

    await act(async () => { fireEvent.click(screen.getByTestId('home-view-intentions-week')); });
    fireEvent.click(screen.getByTestId('week-host'));

    expect(only()).toEqual(['intentions']);
  });
});

describe('every re-ask', () => {
  it('is a visit at the current address, keeping the query and the scroll', async () => {
    draw();

    document.dispatchEvent(new CustomEvent('tasks:task-updated'));
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(visit).toHaveBeenCalledTimes(1);
    expect(visit.mock.calls[0][0]).toBe(window.location.href);
    expect(visit.mock.calls[0][1]).toMatchObject({ preserveState: true, preserveScroll: true, preserveUrl: true });
  });

  it('asks for layout after somebody else moves a row', async () => {
    draw();

    document.dispatchEvent(new CustomEvent('tasks:space-changed'));
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(only()).toEqual(AFTER_SHIFT);
  });
});

describe('taking a card off and putting it back', () => {
  it('posts the whole arrangement with the card marked, then re-asks', async () => {
    draw();

    fireEvent.click(screen.getByTestId('home-view-arrange'));
    fireEvent.click(hideCardButton('blocked'));
    await settle();

    expect(post).toHaveBeenCalledWith('/preferences/home', { stacks: [['-blocked'], ['-mentions']] });
    expect(only()).toEqual(['layout', 'cards', 'customise']);
  });

  it('brings one back at the position its marker held', async () => {
    draw();

    fireEvent.click(screen.getByTestId('home-view-arrange'));
    fireEvent.click(screen.getByText('Mentions'));
    await settle();

    expect(post).toHaveBeenCalledWith('/preferences/home', { stacks: [['blocked'], ['mentions']] });
    expect(only()).toEqual(['layout', 'cards', 'customise']);
  });
});

/**
 * "New for you" is ONE section made of two card names. The ✕ and either restore chip
 * write both, or the section would come back half-hidden with no chip left to finish it.
 */
describe('the New for you section writes assigned and mentions together', () => {
  const panel = { missing: null, cardsRemoved: [{ card: 'mentions', label: 'Mentions' }] };
  const assigned = { card: 'assigned', name: 'Landed', glyph: 'fas fa-inbox', count: 0, tabs: { assigned: 'Assigned', added: 'Added', label: 'Landed', forYou: 'For you' }, assigned: { rows: [], empty: 'Nothing assigned.', showMore: null }, added: { rows: [], empty: 'Nothing added.', showMore: null } };

  it('hides both names when the section is taken off, and says it under the section\'s own title', async () => {
    draw({
      layout: { stacks: [[{ kind: 'card', card: 'blocked' }], [{ kind: 'card', card: 'assigned' }, { kind: 'card', card: 'mentions' }]] },
      cards: { ...(props().cards as Record<string, unknown>), assigned },
    });

    expect(card('assigned').textContent).toContain('New for you');

    fireEvent.click(screen.getByTestId('home-view-arrange'));
    fireEvent.click(hideCardButton('assigned'));
    await settle();

    expect(post).toHaveBeenCalledWith('/preferences/home', { stacks: [['blocked'], ['-assigned', '-mentions']] });
    expect(only()).toEqual(['layout', 'cards', 'customise']);
  });

  it('restores both names from the one chip', async () => {
    draw({
      layout: { stacks: [[{ kind: 'card', card: 'blocked' }], [{ kind: 'slot', card: 'assigned' }, { kind: 'slot', card: 'mentions' }]] },
      customise: { ...CUSTOMISE, ...panel },
    });

    fireEvent.click(screen.getByTestId('home-view-arrange'));
    fireEvent.click(screen.getByText('Mentions'));
    await settle();

    expect(post).toHaveBeenCalledWith('/preferences/home', { stacks: [['blocked'], ['assigned', 'mentions']] });
    expect(only()).toEqual(['layout', 'cards', 'customise']);
  });
});

describe('the panel', () => {
  it('asks before throwing an arrangement away, in the server own words', async () => {
    draw();

    fireEvent.click(screen.getByTestId('home-view-arrange'));
    fireEvent.click(screen.getByText('Reset the widgets'));

    expect(seams.confirmThen).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Reset the widgets?', body: 'The layout goes back to stock.', confirm: 'Reset' })
    );

    await settle();

    expect(post).toHaveBeenCalledWith('/preferences/home/reset', {});
    expect(only()).toEqual(['layout', 'cards', 'customise']);
  });

  it('adds a board card by naming the BOARD, never a slot', async () => {
    draw();

    fireEvent.click(screen.getByTestId('home-view-arrange'));
    fireEvent.click(screen.getByText('Add Marketing site'));
    await settle();

    expect(post).toHaveBeenCalledWith('/preferences/home/space', { space_id: 4 });
    expect(only()).toEqual(['layout', 'cards', 'customise']);
  });

  it('says so when a board has gone, rather than redrawing a page that has not changed', async () => {
    post.mockResolvedValue({ kind: 'refused', error: 'That space is no longer available to you.', body: {} });

    draw();

    fireEvent.click(screen.getByTestId('home-view-arrange'));
    fireEvent.click(screen.getByText('Add Marketing site'));
    await settle();

    expect(seams.flash).toHaveBeenCalledWith('That space is no longer available to you.', 'warning');
    expect(visit).not.toHaveBeenCalled();
  });

  it('draws no link chips and no link reset: the quick-link bar is gone, though the payload still names a link', () => {
    draw();

    fireEvent.click(screen.getByTestId('home-view-arrange'));

    // The panel is open (its card section is there) and the fixture still offers 'This week'.
    expect(screen.getByText('Reset the widgets')).toBeTruthy();
    expect(CUSTOMISE.linksAddable).toHaveLength(1);
    expect(screen.queryByText('This week')).toBeNull();
    expect(screen.queryByText('Add a link')).toBeNull();
    expect(screen.queryByText('Reset the links')).toBeNull();
  });
});

describe('the overdue shift', () => {
  it('sends an offset in days and asks for everything it moved', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { moved: 6 } });

    draw();

    fireEvent.click(screen.getByTestId('home-view-late-shift'));
    fireEvent.click(screen.getByTestId('home-shift-go'));
    await settle();

    expect(post).toHaveBeenCalledWith('/items/overdue/shift', { start: 0 });
    expect(only()).toEqual(AFTER_SHIFT);
    expect(screen.queryByTestId('home-shift-dialog')).toBeNull();
  });
});

describe('the folds', () => {
  it('remembers a shut card under home-collapse.js own key', () => {
    draw();

    fireEvent.click(summary('blocked'));

    expect(storedFolds()).toEqual({ blocked: true });
  });

  it('starts a card shut when the reader shut it last time', () => {
    window.localStorage.setItem('app.home.folded', JSON.stringify({ blocked: true }));

    draw();

    expect(summary('blocked').getAttribute('aria-expanded')).toBe('false');
  });
});

/**
 * The late bar and Coming up's rows are collapsed until the reader presses Show, and the
 * choice rides in the same `app.home.folded` object under `late_open` / `soon_open`.
 * `fold.ts` stores only `true`, so each name means the NON-default state and absent means shut.
 */
describe('the late bar and the Coming up rows remember Show per device', () => {
  const lateOnly = () => document.querySelectorAll('[data-task-id="601"]').length;
  const soonOnly = () => document.querySelectorAll('[data-task-id="602"]').length;
  const lateToggle = () => screen.getByTestId('home-view-late-toggle');
  const soonToggle = () => screen.getByTestId('home-view-coming-up-toggle');
  const drawBoth = () => draw({
    needsYou: { heading: 'Needs you now', shift: { label: 'Reschedule everything late', overdue: 2 }, lateBar: LATE_BAR, more: null, rows: [taskRow(601, { urgency: 'overdue', late: true, lateText: '12 days late' })], empty: null },
    dueSoon: { heading: 'Due soon', count: 1, rows: [taskRow(602)], empty: null },
  });

  it('starts collapsed, shows the late rows on Show and keeps them across a reload', () => {
    const first = drawBoth();

    expect(lateOnly()).toBe(0);
    expect(lateToggle().textContent).toContain('Show');

    fireEvent.click(lateToggle());

    expect(lateOnly()).toBe(1);
    expect(lateToggle().textContent).toContain('Hide');
    expect(storedFolds()).toEqual({ late_open: true });

    first.unmount();
    drawBoth();

    expect(lateOnly()).toBe(1);
    expect(lateToggle().textContent).toContain('Hide');
  });

  it('collapses again on Hide, and a reload stays collapsed', () => {
    window.localStorage.setItem('app.home.folded', JSON.stringify({ late_open: true }));
    const first = drawBoth();

    expect(lateOnly()).toBe(1);

    fireEvent.click(lateToggle());

    expect(lateOnly()).toBe(0);
    expect(storedFolds()).toEqual({});

    first.unmount();
    drawBoth();

    expect(lateOnly()).toBe(0);
    expect(lateToggle().textContent).toContain('Show');
  });

  it('does the same for the Coming up rows, under its own name, leaving the late bar alone', () => {
    const first = drawBoth();

    expect(soonOnly()).toBe(0);

    fireEvent.click(soonToggle());

    expect(soonOnly()).toBe(1);
    expect(lateOnly()).toBe(0);
    expect(storedFolds()).toEqual({ soon_open: true });

    first.unmount();
    drawBoth();

    expect(soonOnly()).toBe(1);

    fireEvent.click(soonToggle());

    expect(soonOnly()).toBe(0);
    expect(storedFolds()).toEqual({});
  });

  it('keeps both open flags side by side in the one object', () => {
    drawBoth();

    fireEvent.click(lateToggle());
    fireEvent.click(soonToggle());

    expect(storedFolds()).toEqual({ late_open: true, soon_open: true });
  });

  it('posts nothing to /home/usage for either toggle, though a card fold still does', () => {
    drawBoth();

    fireEvent.click(lateToggle());
    fireEvent.click(lateToggle());
    fireEvent.click(soonToggle());
    fireEvent.click(soonToggle());

    expect(usage()).toHaveLength(0);

    // The same filter does see a card: the counter is alive, these two names are simply not its.
    fireEvent.click(summary('blocked'));

    expect(usage().map(([, body]) => body)).toEqual([{ card: 'blocked', action: 'fold' }]);
  });
});

describe('the drawer place', () => {
  it('seeds centre while this screen is up, and puts back what it found', () => {
    const drawer = document.createElement('div');

    drawer.id = 'tasks-drawer';
    drawer.setAttribute('data-drawer-place', 'split');
    document.body.appendChild(drawer);

    const view = draw();

    // Home has no board or list behind the panel for a drawer to sit beside.
    expect(drawer.getAttribute('data-drawer-place')).toBe('centre');

    view.unmount();

    // `#tasks-drawer` outlives this React tree; a screen that left its own
    // value behind would hand `/spaces` Home placement for the session.
    expect(drawer.getAttribute('data-drawer-place')).toBe('split');
  });
});

describe('the app bar and the masthead', () => {
  const quietMasthead = (quickAdd: unknown) => ({
    overdue: { count: 0, word: 'overdue', late: false },
    today: { count: 0, word: 'due today', shown: false },
    done: null,
    summary: null,
    date: 'Saturday 3 October',
    headline: 'Nothing is waiting',
    plan: { href: '/plan', label: 'Plan my day' },
    quickAdd,
  });

  it('hands the app bar the name, the date and the done count, and no buttons', () => {
    draw();

    const lead = document.getElementById('app-bar-page') as HTMLElement;
    const tail = document.getElementById('app-bar-page-actions') as HTMLElement;

    // ⚠️ ONE h1 ON THE PAGE: the headline is it, so the bar's name is plain text.
    expect(lead.querySelector('h1')).toBeNull();
    expect(lead.querySelector('.app-bar-title')?.textContent).toBe('Home');
    expect(document.querySelectorAll('h1, [role="heading"][aria-level="1"]')).toHaveLength(1);
    expect(lead.querySelector('.app-bar-chips')?.textContent).toBe('Saturday 3 October3 done this week');
    expect(lead.querySelector('.app-bar-chips .dot')).not.toBeNull();
    expect(document.querySelector('[data-urgency-chip]')).toBeNull();
    expect(tail.childElementCount).toBe(0);
  });

  it('opens the masthead on the headline, the one h1, with no date line of its own', () => {
    draw();

    const head = screen.getByTestId('home-view-day-head');

    expect(screen.queryByTestId('home-view-day-head-date')).toBeNull();
    expect(head.querySelector('[aria-level="1"]')?.textContent).toBe('2 late and 1 due today');
    expect(head.querySelector('h1')?.textContent).toBe('2 late and 1 due today');
  });

  it('draws Plan my day, Add task and Plan with AI inside the masthead, wired by their attributes', () => {
    draw({
      masthead: {
        ...(props().masthead as Record<string, unknown>),
        quickAdd: {
          add: { glyph: 'fas fa-circle-plus', label: 'Add task', tooltip: 'Add a task' },
          aiAssist: { glyph: 'fas fa-wand-magic-sparkles', label: 'Plan with AI', tooltip: 'Plan this day with AI' },
        },
      },
    });

    const actions = screen.getByTestId('home-view-day-head').querySelector('[data-home-actions]') as HTMLElement;
    const plan = actions.querySelector('a[href="/plan"]') as HTMLElement;
    const ai = actions.querySelector('[data-plan-ai-open]') as HTMLElement;
    const add = actions.querySelector('[data-quick-add-open]') as HTMLElement;

    expect(plan.textContent).toBe('Plan my day');
    expect(ai.getAttribute('aria-label')).toBe('Plan with AI');
    expect(ai.getAttribute('data-tip')).toBe('Plan this day with AI');
    expect(add.getAttribute('aria-label')).toBe('Add task');
    expect(add.className).toContain('app-bar-add-task');
    // Inside the page's own scope, so `offline/commands.ts` can name them.
    expect(add.closest('[data-home-scope]')).not.toBeNull();
  });

  it('draws no quick add and no AI button for a reader who may not write anywhere, and keeps Plan my day', () => {
    draw({ masthead: quietMasthead(null) });

    const actions = document.querySelector('[data-home-actions]') as HTMLElement;

    expect(document.querySelector('[data-quick-add-open]')).toBeNull();
    expect(document.querySelector('[data-plan-ai-open]')).toBeNull();
    expect(actions.querySelector('a[href="/plan"]')?.textContent).toBe('Plan my day');
  });

  it('draws the AI button only where the workspace offers it', () => {
    draw({ masthead: quietMasthead({ add: { glyph: 'fas fa-circle-plus', label: 'Add task', tooltip: 'Add a task' }, aiAssist: null }) });

    expect(document.querySelector('[data-quick-add-open]')).not.toBeNull();
    expect(document.querySelector('[data-plan-ai-open]')).toBeNull();
  });
});

/**
 * Defect B — the ⋯ on a Home "Today" task row opened nothing.
 *
 * ⚠️ THE REAL CONSUMER OVER THE REAL PRODUCER, NOT A MOCK OF EITHER.
 * `Home.tsx`'s own `onRowMenu` used to resolve a row through
 * `[data-task-row][data-task-id]` alone, and a Today row wears
 * `[data-today-row]`, so it found nothing and returned in silence.
 *
 * ⚠️ AND THE FIX IS THE LOOKUP, NOT THE ROW — WHICH THE FIRST ATTEMPT GOT
 * BACKWARDS AND PAID FOR. Stamping `data-task-row` onto the Today row also
 * made it match `web/cursor/row.ts`'s `ROWS`, and `putOn()` tries `ROWS`
 * before `PEERS` and returns; the `PEERS` fork exists for this exact card,
 * because Home can draw one task twice. With the stamp, peeking from Today
 * lit the same task's row two cards away and ↑/↓ began walking the clock —
 * the defect `PEERS`'s own docblock names. The row keeps its own spelling and
 * `onRowMenu` reads it; `test_a_today_row_stays_out_of_the_cursors_rows`
 * below is what keeps that true. This test
 * renders the actual `Home` screen (the consumer — `onRowMenu`/`rowFor` are
 * local closures here, so there is no export to call directly) over an
 * actual `today_plan` card, which mounts the real, unmocked `TodayRow`, and
 * presses the real ⋯ button; only the terminal side effect
 * (`web/seams.ts`'s `openRowMenu`) is the mock this whole file already
 * makes for every test, never the DOM lookup this defect broke.
 */
describe('Defect B — the ⋯ on a Home “Today” task row', () => {
  beforeEach(() => {
    seams.openRowMenu.mockReset();
  });

  it('finds the row by its own data-today-row and opens its menu', () => {
    draw({
      cards: {
        today_plan: {
          card: 'today_plan',
          name: 'Today',
          glyph: 'fas fa-calendar-day',
          count: null,
          rows: [
            {
              type: 'task',
              title: 'File the report',
              time: '09:00',
              minutes: 30,
              done: false,
              muted: false,
              next: false,
              glyph: null,
              repeats: false,
              taskId: 501,
              canEdit: true,
              taskType: 'task',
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
            },
          ],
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
    });

    // The row's own ⋯ — `TodayRow.tsx`'s `dataSet={{ rowMenu: '', ... }}`,
    // found the same way `Home.tsx`'s own `onRowMenu` finds it: a descendant
    // of the row `rowFor()` resolves.
    const dots = document.querySelector('[data-task-id="501"] [data-row-menu]') as HTMLElement | null;

    expect(dots).toBeTruthy();

    fireEvent.click(dots as HTMLElement);

    expect(seams.openRowMenu).toHaveBeenCalledTimes(1);

    const row = seams.openRowMenu.mock.calls[0][0] as Element;

    // The row `onRowMenu` actually resolved — proof the Today spelling reached
    // the DOM and was read, not just that SOME click handler fired.
    expect(row.getAttribute('data-task-id')).toBe('501');
    expect(row.hasAttribute('data-today-row')).toBe(true);
  });

});

/**
 * `onCompleted`'s own skip — dev-docs/2026-09-26-subtask-tick-and-open-
 * children-toast.md, "The toast → Web", step 4: `web/completeToggle.ts` has
 * already offered its own "N sub-tasks still open" toast for a completion
 * that left children open, and `flashStore.ts`'s toasts stack rather than
 * replace one another — so Home must not ALSO offer its own Undo for the
 * same tick. `web/undo.ts` is not mocked (see the `seams` fixture's own
 * note), so `offerUndoComplete` firing is read off the real `flashSay` mock.
 */
describe('Home’s own onCompleted — skips its Undo toast when the answer left sub-tasks open', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // ⚠️ `needsYou`, NOT THE TODAY CARD. `TodayRow.tsx:394-409` stamps
  // `data-today-row` deliberately WITHOUT `data-task-row` (the cursor
  // conflict its own docblock explains), so `onCompleted`'s
  // `[data-task-row][data-task-id]` lookup never finds a Today row at all —
  // `row` stays `null` and neither branch below would ever be exercised.
  // `HomeTaskRow.tsx:314-315` is the one that stamps both.
  function drawNeedsYouTask(): void {
    draw({
      needsYou: {
        heading: 'Needs you now',
        shift: null,
        more: null,
        rows: [
          {
            id: 501,
            title: 'File the report',
            kind: 'task',
            canEdit: true,
            canTick: true,
            approval: false,
            priority: 'medium',
            priorityChip: null,
            urgency: '',
            repeats: false,
            late: false,
            lateText: null,
            where: null,
            parent: null,
            waitingFor: null,
            due: { kind: 'none' },
          },
        ],
        empty: 'Nothing late.',
      },
    });
  }

  /** Past `DONE_HOLD_MS + DONE_LEAVE_MS` (`Home.tsx:176-177`), inside `act`. */
  async function settleAnimation(): Promise<void> {
    await act(async () => {
      vi.advanceTimersByTime(500);
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  it('hands an overdue editable row\'s late words to its date cell', () => {
    draw({
      needsYou: {
        heading: 'Needs you now',
        shift: null,
        more: null,
        rows: [
          {
            id: 502, title: 'Pay the invoice', kind: 'task', canEdit: true, canTick: true, approval: false,
            priority: 'medium', priorityChip: null, urgency: '', repeats: false, late: true, lateText: '20 days late',
            where: null, parent: null, waitingFor: null,
            due: { kind: 'edit', value: '2026-09-13', said: '13 Sep', overdue: true },
          },
        ],
        empty: 'Nothing late.',
      },
    });

    expect(screen.getByTestId('date-cell-502').getAttribute('data-late')).toBe('20 days late');
  });

  it('still offers Undo as usual when nothing was left open', async () => {
    drawNeedsYouTask();

    document.dispatchEvent(
      new CustomEvent('tasks:task-completed', { cancelable: true, detail: { id: '501', done: true } })
    );

    await settleAnimation();

    expect(seams.flashSay).toHaveBeenCalledTimes(1);
    expect(visit).toHaveBeenCalled();
  });

  it('offers Undo for the priority\'s task even though no row on the page draws it', async () => {
    draw({ intentions: { ...(props().intentions as object), today: { day: '2026-10-03', title: 'Ship it', task: { id: 7, tenantId: 1, done: false, canTick: true } } } });

    expect(document.querySelector('[data-task-row][data-task-id="7"]')).toBeNull();
    document.dispatchEvent(new CustomEvent('tasks:task-completed', { cancelable: true, detail: { id: '7', done: true } }));
    await settleAnimation();

    expect(seams.flashSay).toHaveBeenCalledTimes(1);
    expect(visit).toHaveBeenCalled();
  });

  it('offers no Undo for a reopen of a task no row draws', async () => {
    draw();

    document.dispatchEvent(new CustomEvent('tasks:task-completed', { cancelable: true, detail: { id: '7', done: false } }));
    await settleAnimation();

    expect(seams.flashSay).not.toHaveBeenCalled();
  });

  it('skips Undo when the answer carries openSubtaskIds', async () => {
    drawNeedsYouTask();

    document.dispatchEvent(
      new CustomEvent('tasks:task-completed', {
        cancelable: true,
        detail: { id: '501', done: true, openSubtaskIds: [7, 8] },
      })
    );

    await settleAnimation();

    // The re-ask still happens — only the Undo offer is skipped.
    expect(visit).toHaveBeenCalled();
    expect(seams.flashSay).not.toHaveBeenCalled();
  });
});

/**
 * The Today card's MEETING row — the left click, which was a dead control on a
 * row that announces `aria-haspopup="dialog"`.
 *
 * ⚠️ IT HAS TO BE THIS CALLBACK AND NOT THE PANEL'S OWN DELEGATED LISTENER.
 * `EventDetailDialogHost` binds `click` on `document` over the same chip
 * selector, which is how every Blade chip opened the panel — but
 * `react-native-web`'s `PressResponder.onClick` calls `stopPropagation()`
 * unconditionally on every non-disabled `Pressable` BEFORE it looks at whether
 * an `onPress` is wired, so a press on this row's own opener reaches
 * `document` in the CAPTURE phase and never in the bubble phase. Measured on
 * the real row: capture 1 / bubble 0. Until `onOpenMeeting` was wired the left
 * click and the ⋯ were both dead here and only right-click worked
 * (`onContextMenu` is the one gesture `PressResponder` lets through), which
 * left a touch device with no route to the panel anywhere in the product.
 *
 * ⚠️ AND THE CONSUMER IS THE REAL STORE. `eventDetailStore.ts` is not mocked
 * in this file; `readShowingEvent()` below is the same reading
 * `EventDetailDialogHost` subscribes to, so what is proved is that the press
 * reaches the panel's own state rather than that some spy was called.
 */
describe('the left click on a Home “Today” meeting row', () => {
  function meetingCard(): Record<string, unknown> {
    return {
      cards: {
        today_plan: {
          card: 'today_plan',
          name: 'Today',
          glyph: 'fas fa-calendar-day',
          count: null,
          rows: [
            {
              type: 'gcal',
              title: 'Weekly planning',
              time: '09:00',
              minutes: 60,
              done: false,
              muted: false,
              next: false,
              glyph: null,
              repeats: false,
              taskId: null,
              canEdit: false,
              taskType: '',
              blockId: null,
              blockOpenUrl: null,
              blockFocusUrl: null,
              blockTask: null,
              blockTaskDo: false,
              blockTaskTime: false,
              blockRepeat: null,
              eventId: 'evt-1',
              eventUrl: 'https://calendar.google.com/event?eid=abc',
              url: null,
              menued: true,
            },
          ],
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

  beforeEach(() => {
    forgetEventDetail();
  });

  afterEach(() => {
    forgetEventDetail();
  });

  it('opens the event panel on the meeting the row names', () => {
    draw(meetingCard());

    const row = document.querySelector('[data-today-row][data-event-id="evt-1"]') as HTMLElement;

    expect(row).toBeTruthy();

    // The row really does announce a dialog — which is the promise this press
    // has to keep.
    const opener = row.querySelector('[aria-haspopup="dialog"]') as HTMLElement;

    expect(opener).toBeTruthy();
    expect(readShowingEvent()).toBeNull();

    fireEvent.click(opener);

    expect(readShowingEvent()).toBe('evt-1');
  });

  it('carries the row’s own name for the panel’s loading heading', () => {
    draw(meetingCard());

    const row = document.querySelector('[data-today-row][data-event-id="evt-1"]') as HTMLElement;

    // `EventDetailDialogHost`'s `titleOf()` reads this. The vanilla read
    // `.tasks-today-row-title`, which `@piju/ui` can never draw.
    expect(row.getAttribute('data-event-title')).toBe('Weekly planning');
    expect(row.querySelector('.tasks-today-row-title')).toBeNull();
  });
});

describe('the lines above the lists', () => {
  const subline = () => document.querySelector('[data-testid="home-view-day-head-subline"]')?.textContent;

  // ⚠️ THE SUBLINE NEVER REPEATS A COUNT THE HEADLINE OR THE LATE BAR STATES: it is today's meetings, or the glance, or nothing.
  const countsRepeated = (text: string | undefined) => /\blate\b|\bdue\b|\boldest\b|\bdays?\b/.test(text ?? '');

  it('draws the meetings left as the subline while the Today card is not on the page, and no count', () => {
    draw({ masthead: { ...(props().masthead as Record<string, unknown>), agenda: '2 meetings left, next at 14:00' } });

    expect(document.querySelector('[data-home-fold="today_plan"]')).toBeNull();
    expect(subline()).toBe('2 meetings left, next at 14:00');
    expect(countsRepeated(subline())).toBe(false);
    expect(subline()).not.toContain('late');
  });

  it('keeps the meetings and never the summary when the reader hides Today', () => {
    draw({
      masthead: { ...(props().masthead as Record<string, unknown>), agenda: '1 meeting left, next at 15:00' },
      cards: (todayProps() as { cards: Record<string, unknown> }).cards,
      layout: { stacks: [[{ kind: 'slot', card: 'today_plan' }]] },
    });

    // The Today data is still on the wire, but a hidden card draws nothing, so there is no glance to say.
    expect(document.querySelector('[data-home-fold="today_plan"]')).toBeNull();
    expect(subline()).toBe('1 meeting left, next at 15:00');
    expect(subline()).not.toContain('2 late');
  });

  it('draws no subline at all, and no gap, when there are no meetings, even though the summary holds counts', () => {
    // `masthead.summary` still says "1 due today · 2 late, oldest 12 days" for the old clients; the day sheet must not.
    draw();

    expect(screen.getByTestId('home-view-day-head-headline').textContent).toBe('2 late and 1 due today');
    expect(subline()).toBeUndefined();
    expect(document.querySelector('[data-testid="home-view-day-head-subline"]')).toBeNull();
  });

  it('draws the checklist as one line strip with its next step, and dismissing hides it at once and writes the preference', async () => {
    draw({
      gettingStarted: {
        title: 'Getting started',
        steps: [
          { key: 'space', label: 'Create a space', done: true, href: '/spaces' },
          { key: 'task', label: 'Add a task', done: false, href: '/my-tasks' },
        ],
        dismiss: 'Dismiss',
        doneCount: '1 of 5 done',
        line: 'Getting set up: 1 of 5 done. Next: Add a task',
      },
    });

    const strip = document.querySelector('[data-getting-started]') as HTMLElement;

    expect(strip.textContent).toContain('Getting set up: 1 of 5 done. Next: Add a task');
    // The card variant would draw the heading, the progress words and every step.
    expect(strip.textContent).not.toContain('Getting started');
    expect(strip.querySelector('[data-getting-started-step="space"]')).toBeNull();
    expect(strip.querySelector('[data-getting-started-step="task"]')?.textContent).toBe('Add a task');

    fireEvent.click(document.querySelector('[data-getting-started-dismiss]')!);
    await settle();

    expect(document.querySelector('[data-getting-started]')).toBeNull();
    expect(post).toHaveBeenCalledWith('/preferences/home/checklist', {});
  });
});

describe('the stale review', () => {
  it('opens from the button beside the shift button, and closing re-asks the page', async () => {
    draw({
      needsYou: {
        heading: 'Needs you now',
        shift: { label: 'Reschedule everything late', overdue: 2 },
        review: { label: 'Review 2 stale', count: 2 },
        lateBar: LATE_BAR,
        more: null,
        rows: [],
        empty: null,
      },
    });

    fireEvent.click(document.querySelector('[data-home-review]')!);
    fireEvent.click(screen.getByTestId('stale-host'));
    await settle();

    expect(screen.queryByTestId('stale-host')).toBeNull();
    expect(only()).toEqual(AFTER_SHIFT);
  });
});

describe('booking a time', () => {
  it('installs the PlanAt seam the row menu feature-detects, and takes it down on leaving', () => {
    const view = draw();
    const seam = (window as unknown as { TasksPlanAt?: { open?: unknown } }).TasksPlanAt;

    expect(typeof seam?.open).toBe('function');
    view.unmount();
    expect(seam?.open).toBeUndefined();
  });

  it('refreshes the Today card when a block is booked from anywhere', async () => {
    draw();

    document.dispatchEvent(new CustomEvent('tasks:block-created'));
    await settle();

    expect(only()).toEqual(['cards']);
  });
});

/**
 * "Pull one into today" sits in the "Clear for today" block, and posts the schedule route
 * with the day alone: the route keeps the time of a task it is not told about. Its Undo
 * posts back the day AND the time the task held when the page was asked.
 */
describe('pulling one task into today', () => {
  const clearMasthead = () => ({
    ...(props().masthead as Record<string, unknown>),
    overdue: { count: 0, word: 'overdue', late: false },
    today: { count: 0, word: 'due today', shown: false },
    headline: 'Clear for today',
    summary: null,
  });
  const undoOffer = () => seams.flashSay.mock.calls.at(-1) as unknown as [string, string, { label: string; onPress(): void }];

  beforeEach(() => {
    seams.flashSay.mockClear();
    seams.dismissFlash.mockClear();
  });

  it('draws the pull button only while the day is clear and the server named a task', () => {
    draw({ masthead: clearMasthead() });

    expect(screen.getByTestId('home-view-clear')).toBeTruthy();
    expect(screen.getByTestId('home-view-pull').textContent).toBe('Pull Draft the brief into today');
  });

  it('says what a clear day means in the panel, not the headline again', () => {
    draw({ masthead: clearMasthead(), needsYou: { ...(props().needsYou as Record<string, unknown>), rows: [], lateBar: null, empty: 'Nothing late, nothing due today.' } });

    expect(screen.getByTestId('home-view-clear').textContent).toContain('Nothing late, nothing due today.');
    expect(screen.getByTestId('home-view-clear').textContent).not.toContain('Clear for today');
  });

  it('says nothing under a headline that counts tasks the rows leave out (all blocked), instead of "nothing due"', () => {
    draw({
      masthead: { ...clearMasthead(), today: { count: 1, word: 'due today', shown: true }, headline: '1 due today.' },
      needsYou: { ...(props().needsYou as Record<string, unknown>), rows: [], lateBar: null, empty: 'Nothing late, nothing due today.' },
    });

    expect(screen.queryByTestId('home-view-clear')).toBeNull();
    expect(screen.queryByText('Nothing late, nothing due today.')).toBeNull();
  });

  it('draws no pull button when nothing can be pulled', () => {
    draw({ masthead: clearMasthead(), comingUp: { ...COMING_UP, pull: null } });

    expect(screen.getByTestId('home-view-clear')).toBeTruthy();
    expect(screen.queryByTestId('home-view-pull')).toBeNull();
  });

  it('draws no pull button while something is late, even when the server named a task', () => {
    draw();

    expect(screen.queryByTestId('home-view-clear')).toBeNull();
    expect(screen.queryByTestId('home-view-pull')).toBeNull();
  });

  it('moves the task to the reader\'s day, re-asks, and offers an Undo that puts back the day and the time', async () => {
    draw({ masthead: clearMasthead() });

    fireEvent.click(screen.getByTestId('home-view-pull'));
    await settle();

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/items/77/schedule', { due_date: '2026-10-03' });
    expect(only()).toEqual(AFTER_SHIFT);
    expect(visit).toHaveBeenCalledTimes(1);
    expect(seams.flashSay).toHaveBeenCalledTimes(1);
    expect(undoOffer()[0]).toBe('move_done');
    expect(undoOffer()[2].label).toBe('move_undo');

    post.mockClear();
    visit.mockClear();
    undoOffer()[2].onPress();
    await settle();

    expect(seams.dismissFlash).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/items/77/schedule', { due_date: '2026-10-05', due_time: '14:30' });
    expect(only()).toEqual(AFTER_SHIFT);
  });

  it('sends a null time back when the task held none, so a time the pull kept is cleared', async () => {
    draw({ masthead: clearMasthead(), comingUp: { ...COMING_UP, pull: { ...COMING_UP.pull, time: null } } });

    fireEvent.click(screen.getByTestId('home-view-pull'));
    await settle();

    post.mockClear();
    undoOffer()[2].onPress();
    await settle();

    expect(post).toHaveBeenCalledWith('/items/77/schedule', { due_date: '2026-10-05', due_time: null });
  });

  it('says so on a refusal: a flash, no Undo, and no re-ask of a page that did not change', async () => {
    post.mockResolvedValue({ kind: 'refused', error: 'You cannot move that task.', body: {} });

    draw({ masthead: clearMasthead() });

    fireEvent.click(screen.getByTestId('home-view-pull'));
    await settle();

    expect(post).toHaveBeenCalledWith('/items/77/schedule', { due_date: '2026-10-03' });
    expect(seams.flash).toHaveBeenCalledWith('You cannot move that task.', 'danger');
    expect(seams.flashSay).not.toHaveBeenCalled();
    expect(visit).not.toHaveBeenCalled();
  });

  it('says the generic words when the request itself fails', async () => {
    post.mockRejectedValue(new Error('offline'));

    draw({ masthead: clearMasthead() });

    fireEvent.click(screen.getByTestId('home-view-pull'));
    await settle();

    expect(seams.flash).toHaveBeenCalledWith('save_failed', 'danger');
    expect(seams.flashSay).not.toHaveBeenCalled();
    expect(visit).not.toHaveBeenCalled();
  });
});

describe('Your spaces tiles', () => {
  it('state the figures the server sent for the space, and the navigation\'s own open count where it sent none', () => {
    page.props = { chrome: { spaceNavigation: { accountId: 17, spaces: [
      { key: '1:1', id: 1, tenantId: 1, name: 'Studio', workspace: 'Alpha', pinned: false, taskCount: 3, href: '/spaces/1-studio' },
      { key: '1:2', id: 2, tenantId: 1, name: 'Garden', workspace: 'Alpha', pinned: false, taskCount: 9, href: '/spaces/2-garden' },
    ] } } };
    localStorage.setItem('piju:space-visits:17', JSON.stringify(['1:1', '1:2']));
    draw({
      boards: { heading: 'Recently opened', headingId: 'opened', allHref: '/spaces', allLabel: 'All spaces', tabs: null, recent: [], pinned: [] },
      spaceFigures: { 1: { open: 5, late: 1, done: 4 } },
    });

    const tiles = Array.from(screen.getByTestId('home-view-boards').querySelectorAll('a[href^="/spaces/"]')) as HTMLElement[];
    const studio = tiles.find((tile) => tile.textContent?.includes('Studio')) as HTMLElement;
    const garden = tiles.find((tile) => tile.textContent?.includes('Garden')) as HTMLElement;

    expect(studio.textContent).toMatch(/5.*open.*1.*late.*4.*done this week/);
    // ⚠️ NO FIGURES, NO CLAIM: the compact tile with the navigation's own open count, never "0 late, 0 done this week".
    expect(garden.textContent).toContain('9 open');
    expect(garden.textContent).not.toMatch(/late|done/);
  });
});

const gcal = (id: string, title: string, time: string, minutes: number) => ({
  type: 'gcal', title, time, minutes, done: false, muted: false, next: false, glyph: null, repeats: false, taskId: null,
  canEdit: false, taskType: '', blockId: null, blockOpenUrl: null, blockFocusUrl: null, blockTask: null, blockTaskDo: false,
  blockTaskTime: false, blockRepeat: null, eventId: id, eventUrl: null, url: null, menued: true,
});

function todayProps(): Record<string, unknown> {
  return {
    cards: {
      today_plan: {
        card: 'today_plan', name: 'Today', glyph: 'fas fa-calendar-day', count: null,
        rows: [gcal('evt-1', 'Standup', '09:00', 30), gcal('evt-2', 'Review', '11:00', 60)],
        nowLineIndex: null, overflow: null, empty: null, run: null, unclosed: null, lastWeek: null,
        cta: { href: '/plan', label: 'Open Plan' },
        window: { start: '08:00', end: '18:00' }, tz: 'UTC',
      },
    },
    layout: { stacks: [[{ kind: 'card' as const, card: 'today_plan' }]] },
  };
}

describe('the Today glance and its minute tick', () => {
  it('leaves the Today footer door out: the masthead\'s Plan my day is the same one', () => {
    draw(todayProps());

    expect(document.querySelector('[data-home-fold="today_plan"]')).not.toBeNull();
    expect(screen.queryByText('Open Plan')).toBeNull();
    expect(screen.getAllByText('Plan my day')).toHaveLength(1);
  });

  // The glance left the card and is the masthead's subline.
  const glance = () => document.querySelector('[data-testid="home-view-day-head-subline"]')?.textContent ?? '';
  const nowLineBefore = (id: string) => {
    const line = document.querySelector('[data-today-now]') as Element;
    const row = document.querySelector(`[data-today-row][data-event-id="${id}"]`) as Element;

    return Boolean(line.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING);
  };
  const visibility = (state: 'hidden' | 'visible') => {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(new Date('2026-10-03T08:55:30Z'));
  });

  afterEach(() => {
    visibility('visible');
    vi.useRealTimers();
  });

  it('says what is next and where the free time starts, in the reader\'s zone', () => {
    draw(todayProps());

    expect(glance()).toBe('home_today_next|Standup|5m · home_today_free|7h 35m|08:55');
    expect(nowLineBefore('evt-1')).toBe(true);
  });

  it('moves the now-line and the next row on the minute', () => {
    draw(todayProps());

    act(() => {
      vi.advanceTimersByTime(35 * 60000);
    });

    expect(glance()).toBe('home_today_next|Review|1h 30m · home_today_free|7h 30m|09:30');
    expect(nowLineBefore('evt-2')).toBe(true);
    expect(nowLineBefore('evt-1')).toBe(false);
  });

  it('stops ticking while hidden and recomputes at once on return', () => {
    draw(todayProps());
    visibility('hidden');
    act(() => {
      vi.advanceTimersByTime(40 * 60000);
    });

    expect(glance()).toContain('home_today_next|Standup|5m');

    visibility('visible');

    expect(glance()).toContain('home_today_next|Review|');
  });
});

describe('the glance sums over the whole day', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(new Date('2026-10-03T08:55:30Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('finds the next row among the uncapped spans, not only the eight drawn', () => {
    const base = todayProps() as { cards: { today_plan: Record<string, unknown> } };
    const early = Array.from({ length: 8 }, (_, i) => ({ type: 'task', title: `Early ${i}`, time: `08:${String(i).padStart(2, '0')}`, minutes: 1, done: true }));

    base.cards.today_plan.rows = early.map((row) => ({ ...gcal(`e${row.title}`, row.title, row.time, 1), done: true }));
    base.cards.today_plan.spans = [...early, { type: 'task', title: 'Ninth', time: '14:00', minutes: 30, done: false }];
    draw(base);

    expect(document.querySelector('[data-testid="home-view-day-head-subline"]')?.textContent).toContain('home_today_next|Ninth|');
  });
});

describe('the booked toast', () => {
  it('speaks the reader\'s own clock', async () => {
    seams.flashSay.mockClear();
    book.next.mockResolvedValue({ kind: 'ok', start: 9 * 60, minutes: 30, blockId: 4 });
    draw({ reader: { region: { clock: '12h' } } });

    book.options?.onDrop(7, 30);
    await settle();

    expect(seams.flashSay.mock.calls.map((call) => String(call[0])).join('\n')).toMatch(/book_booked\|9:00 AM\|9:30 AM/);
  });
});

describe('the swipe switch', () => {
  it('is on by default and writes the opposite when pressed', () => {
    draw({ swipes: true });
    fireEvent.click(screen.getByTestId('home-view-arrange'));

    const box = screen.getByRole('checkbox');

    expect(box.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(box);

    expect(post).toHaveBeenCalledWith('/preferences/home/swipes', { on: false });
    expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe('false');
  });

  it('starts off for a reader who turned it off', () => {
    draw({ swipes: false });
    fireEvent.click(screen.getByTestId('home-view-arrange'));

    expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe('false');
  });
});

describe('counting card use', () => {
  it('posts a fold and an unfold, with the card name and nothing else', () => {
    draw();

    fireEvent.click(summary('blocked'));
    fireEvent.click(summary('blocked'));

    expect(usage().map(([, body]) => body)).toEqual([
      { card: 'blocked', action: 'fold' },
      { card: 'blocked', action: 'unfold' },
    ]);
    expect(usage()[0][3]).toBe(true);
  });

  it('posts an open for a link pressed inside a card, and none for one outside', () => {
    const stop = (event: Event) => event.preventDefault();

    document.addEventListener('click', stop);
    const withLink = todayProps() as { cards: { today_plan: Record<string, unknown> } };
    withLink.cards.today_plan.unclosed = { href: '/plan?day=2026-10-14', text: 'Close yesterday' };
    draw(withLink);

    fireEvent.click(document.querySelector('[data-home-fold="today_plan"] a[href^="/plan"]') as Element);
    expect(usage().map(([, body]) => body)).toEqual([{ card: 'today_plan', action: 'open' }]);

    // The masthead's own link sits inside the page's scope but in no card.
    fireEvent.click(document.querySelector('[data-home-actions] a[href="/plan"]') as Element);
    expect(usage()).toHaveLength(1);
    document.removeEventListener('click', stop);
  });

  it('stays silent when the post fails or throws', async () => {
    draw();
    post.mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(summary('blocked'));
    post.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    fireEvent.click(summary('blocked'));
    await settle();

    expect(seams.flash).not.toHaveBeenCalled();
  });
});


it('shows only actual recent visits in the selected workspace, with no pinned tab', () => {
  page.props = { chrome: { rail: { lens: { workspace: 2 } }, spaceNavigation: { accountId: 17, spaces: [
    { key: '1:1', id: 1, tenantId: 1, name: 'Studio', workspace: 'Alpha', pinned: false, taskCount: 3, href: '/spaces/1-studio' },
    { key: '2:2', id: 2, tenantId: 2, name: 'Opened', workspace: 'Beta', pinned: true, taskCount: 4, href: '/spaces/2-opened' },
    { key: '2:3', id: 3, tenantId: 2, name: 'Unvisited pin', workspace: 'Beta', pinned: true, taskCount: 2, href: '/spaces/3-unvisited' },
  ] } } };
  localStorage.setItem('piju:space-visits:17', JSON.stringify(['gone', '1:1', '2:2']));
  draw({ boards: { heading: 'Recently opened', headingId: 'opened', allHref: '/spaces', allLabel: 'All spaces', tabs: null, recent: [], pinned: [] } });
  const strip = screen.getByTestId('home-view-boards');
  expect(strip.textContent).toContain('Opened');
  expect(strip.textContent).not.toContain('Studio');
  expect(strip.textContent).not.toContain('Unvisited pin');
  expect(strip.querySelector('[role="tab"]')).toBeNull();
  expect(strip.textContent).not.toContain('Spaces you open will appear here.');
});

it('explains an empty recent spaces list even when accessible spaces exist', () => {
  page.props = { chrome: { spaceNavigation: { accountId: 17, spaces: [
    { key: '1:1', id: 1, tenantId: 1, name: 'Unvisited space', workspace: 'Alpha', pinned: false, taskCount: 3, href: '/spaces/1-unvisited' },
  ] } } };
  draw({ boards: { heading: 'Recently opened', headingId: 'opened', allHref: '/spaces', allLabel: 'All spaces', tabs: null, recent: [], pinned: [] } });

  expect(screen.getByTestId('home-view-boards-empty').textContent).toBe('Spaces you open will appear here.');
  expect(screen.getByTestId('home-view-boards-all').getAttribute('href')).toBe('/spaces');
});
