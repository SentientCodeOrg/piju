/**
 * `HomeView` — the day sheet. The page measures its own width through `onLayout`, which `@piju/ui`'s `View` cannot be
 * asked for in jsdom (`FileGrid.test.tsx` is the precedent), so these tests exercise what does not depend on it: which
 * section draws what, in which state, and that every control is wired to its callback.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { HomeView, type HomeCard, type HomeCardComponentProps, type HomeViewProps } from '../../../components/app/HomeView';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const row = (id: number, urgency: 'today' | 'overdue', title = `Task ${id}`) => ({
  id, title, kind: 'task' as const, canEdit: true, canTick: true, approval: false, priority: '', priorityChip: null,
  urgency, repeats: false, late: urgency === 'overdue', lateText: null, where: null, parent: null, waitingFor: null, due: { kind: 'none' as const },
});

const comingUp = {
  heading: 'Coming up',
  week: { label: 'This week', href: '/mine?view=calendar&cal=week' },
  days: [
    { day: '2026-10-16', name: 'Fri', date: '16', first: 'Write the brief', firstId: 7, more: '2 more', href: '/mine?view=calendar&cal=day&day=2026-10-16' },
    { day: '2026-10-17', name: 'Sat', date: '17', first: null, firstId: null, more: null, href: '/mine?view=calendar&cal=day&day=2026-10-17' },
  ],
  pull: { label: 'Pull one into today', taskId: 7, day: '2026-10-16', time: '10:00' },
};

function defaultProps(overrides: Partial<HomeViewProps> = {}): HomeViewProps {
  return {
    lensNote: null,
    boards: null,
    dayHead: { date: 'Thursday 15 October', doneText: null, headline: '2 late and 1 due today.', subline: null },
    needsYou: { heading: 'Needs you now', shift: null, more: null, rows: [], empty: 'Nothing due' },
    clear: null,
    comingUp,
    dueSoon: { heading: 'Due soon', count: null, rows: [], empty: 'Nothing in the next week' },
    words: {
      lateShow: 'Show', lateHide: 'Hide', dayNone: 'Nothing due', newForYou: 'New for you', yourSpaces: 'Your spaces', yourSpacesAll: 'All spaces', seeAll: 'See all',
      spaceFigures: { open: 'Open', late: 'Late', done: 'Done this week' },
    },
    lateOpen: false,
    onToggleLate: vi.fn(),
    soonOpen: false,
    onToggleSoon: vi.fn(),
    customise: {
      how: 'Press the cross to hide a section.',
      cardsHeading: 'Add a card',
      cardsRemoved: [],
      boardsAddable: [],
      cardsNone: 'Nothing to add',
      cardsReset: { label: 'Reset cards', hint: '', confirm: { title: '', body: '', confirm: '' } },
      hideCard: 'Hide card',
      missing: null,
    },
    layout: { stacks: [[], [], [], []] },
    cards: {},
    canHideSpaces: true,
    customiseLabel: 'Customise',
    customiseDoneLabel: 'Done',
    quietLabel: 'All quiet:',
    rowMenuLabel: 'Row menu',
    markCompleteLabel: 'Mark complete',
    folded: {},
    revealed: {},
    arranging: false,
    icon,
    renderCard: () => null,
    onClearLens: vi.fn(),
    onOpenTask: vi.fn(),
    onOpenParent: vi.fn(),
    onRowMenu: vi.fn(),
    onComplete: vi.fn(),
    onOpenEvent: vi.fn(),
    onOpenNote: vi.fn(),
    onOpenFile: vi.fn(),
    onShift: vi.fn(),
    onToggleFold: vi.fn(),
    onReveal: vi.fn(),
    onHideCard: vi.fn(),
    onToggleArrange: vi.fn(),
    onRestoreCard: vi.fn(),
    onAddBoardCard: vi.fn(),
    onResetCards: vi.fn(),
    testID: 'home',
    ...overrides,
  };
}

function draw(overrides: Partial<HomeViewProps> = {}) {
  return render(<HomeView {...defaultProps(overrides)} />);
}

const card = (name: string, extra: Record<string, unknown> = {}): HomeCard => ({ card: name, name: `Card ${name}`, glyph: 'fas fa-circle', count: 2, ...extra });
const stub = (props: HomeCardComponentProps): React.ReactElement => <span data-testid={`stub-${props.card.card}`}>{props.card.card}</span>;
const renderStubs = (names: string[]) => (name: string, props: HomeCardComponentProps) => (names.includes(name) ? stub(props) : null);
const entry = (kind: 'card' | 'slot' | 'place', name: string) => ({ kind, card: name });

describe('the pane', () => {
  it('declares the sections the row menu draws for a Home row: the date strip, Priority and Book a time', () => {
    const { container } = draw();

    expect((container.firstChild as HTMLElement).getAttribute('data-menu-offers')).toBe('dates ranks book');
    expect((container.firstChild as HTMLElement).hasAttribute('data-home-scope')).toBe(true);
  });
});

describe('the masthead', () => {
  it('draws the date, the headline as the h1, and the host\'s buttons through the actions slot', () => {
    draw({ dayHead: { date: 'Thursday 15 October', doneText: '3 done this week', headline: '2 late.', subline: 'Next: Stand-up' }, actions: <button type="button" data-quick-add-open>Add task</button> });

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('2 late.');
    expect(screen.getByTestId('home-day-head-date').textContent).toBe('Thursday 15 October · 3 done this week');
    expect(screen.getByTestId('home-day-head-subline').textContent).toBe('Next: Stand-up');
    expect(document.querySelector('[data-home-actions] [data-quick-add-open]')).not.toBeNull();
  });

  it('draws the checklist as one strip and dismisses through the callback', () => {
    const onDismissGettingStarted = vi.fn();
    const { container } = draw({
      gettingStarted: { title: 'Getting started', steps: [{ key: 'space', label: 'Create a space', done: false, href: '/spaces' }], dismiss: 'Dismiss', doneCount: '0 of 5 done', line: 'Getting set up: 0 of 5 done.' },
      onDismissGettingStarted,
    });

    expect(container.querySelector('[data-getting-started]')?.textContent).toContain('Getting set up: 0 of 5 done.');
    fireEvent.click(container.querySelector('[data-getting-started-dismiss]')!);
    expect(onDismissGettingStarted).toHaveBeenCalledTimes(1);
  });
});

describe('the intentions block', () => {
  const intentions = {
    data: { today: { title: 'Send the update', task: null }, week: { titles: ['Ship it'] } },
    words: {
      priorityLabel: "Today's top priority", priorityEmpty: 'Set it', placeholder: 'One sentence', unlink: 'Unlink', save: 'Save', close: 'Close',
      markComplete: 'Mark complete', weekLabel: 'What this week is for', weekEmpty: 'Nothing yet',
    },
    max: 160, editable: true, icon, onSavePriority: vi.fn(), onOpenWeek: vi.fn(),
  };

  it('sits after the masthead and before the setup strip', () => {
    draw({
      intentions,
      gettingStarted: { title: 'Getting started', steps: [{ key: 'space', label: 'Create a space', done: false, href: '/spaces' }], dismiss: 'Dismiss', doneCount: '0 of 5 done', line: 'Getting set up.' },
    });

    const head = screen.getByTestId('home-day-head');
    const block = screen.getByTestId('home-intentions');
    const strip = screen.getByTestId('home-getting-started');

    expect(head.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(block.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('Send the update')).toBeTruthy();
  });

  it('draws nothing without the prop, or with null', () => {
    const { unmount } = draw();
    expect(screen.queryByTestId('home-intentions')).toBeNull();
    unmount();

    draw({ intentions: null });
    expect(screen.queryByTestId('home-intentions')).toBeNull();
  });
});

describe('Needs you', () => {
  const needsYou = {
    heading: 'Needs you now',
    shift: { label: 'Reschedule 2 late', overdue: 2 },
    review: { label: 'Review 1 stale', count: 1 },
    lateBar: { title: '2 tasks are late', oldest: 'Oldest from Thu 8 Oct' },
    more: { href: '/mine?view=list', label: 'Showing 3 of 3 · See all' },
    rows: [row(1, 'today', 'Due today'), row(2, 'overdue', 'Late one'), row(3, 'overdue', 'Late two')],
    groups: { today: 'Today', overdue: 'Overdue' },
    empty: null,
  };

  it('draws today\'s rows under their heading and keeps the late rows inside the bar, shut until Show', () => {
    const { container } = draw({ needsYou });

    expect(screen.getByText('Due today')).toBeTruthy();
    expect(screen.getByText('Today')).toBeTruthy();
    expect(screen.getByText('2 tasks are late')).toBeTruthy();
    expect(screen.getByText('Oldest from Thu 8 Oct')).toBeTruthy();
    // ⚠️ THE BAR IS SHUT, so the late rows are not on the page to be counted: "Showing 3 of 3" would head one row.
    expect(screen.getByRole('link', { name: 'See all' }).getAttribute('href')).toBe('/mine?view=list');
    expect(screen.queryByRole('link', { name: /Showing/ })).toBeNull();
    expect(screen.queryByText('Late one')).toBeNull();
    expect(container.querySelector('[data-late-toggle]')?.getAttribute('aria-expanded')).toBe('false');
  });

  it('draws the late rows inside the bar while open, still marked as the late list the booking drag reads', () => {
    const { container } = draw({ needsYou, lateOpen: true });

    expect(within(container.querySelector('[data-late-bar]') as HTMLElement).getByText('Late one')).toBeTruthy();
    expect(container.querySelectorAll('[data-home-list="late"]')).toHaveLength(2);
    expect(container.querySelector('[data-late-toggle]')?.textContent).toContain('Hide');
    // Every row is drawn now, so the server's own count is true again.
    expect(screen.getByRole('link', { name: 'Showing 3 of 3 · See all' })).toBeTruthy();
  });

  it('keeps the server\'s words where no late row is hidden behind the bar', () => {
    draw({ needsYou: { ...needsYou, lateBar: null, shift: null, review: null, more: { href: '/mine?view=list', label: 'Showing 3 of 9 · See all' } } });

    expect(screen.getByRole('link', { name: 'Showing 3 of 9 · See all' })).toBeTruthy();
  });

  it('wires Show/Hide, Reschedule and Review to the host', () => {
    const onToggleLate = vi.fn();
    const onShift = vi.fn();
    const onReview = vi.fn();
    const { container } = draw({ needsYou, onToggleLate, onShift, onReview });

    fireEvent.click(container.querySelector('[data-late-toggle]')!);
    fireEvent.click(container.querySelector('[data-shift-open]')!);
    fireEvent.click(container.querySelector('[data-home-review]')!);

    expect([onToggleLate, onShift, onReview].map((fn) => fn.mock.calls.length)).toEqual([1, 1, 1]);
  });

  it('draws no bar without a lateBar, and then the late rows stay in the list', () => {
    const { container } = draw({ needsYou: { ...needsYou, lateBar: null, shift: null, review: null } });

    expect(container.querySelector('[data-late-bar]')).toBeNull();
    expect(screen.getByText('Late one')).toBeTruthy();
  });

  it('puts a clear panel in place of the rows when nothing is late or due, and Pull one presses', () => {
    const onPullOne = vi.fn();
    const { container } = draw({ needsYou: { ...needsYou, rows: [], lateBar: null }, clear: 'Clear for today', onPullOne });

    expect(container.querySelector('[data-home-clear]')?.textContent).toContain('Clear for today');
    fireEvent.click(container.querySelector('[data-home-pull]')!);
    expect(onPullOne).toHaveBeenCalledTimes(1);
  });

  it('gives the clear panel its sentence a width the Pull one button wraps under', () => {
    draw({ needsYou: { ...needsYou, rows: [], lateBar: null }, clear: 'Clear for today' });

    const title = getComputedStyle(screen.getByText('Clear for today'));
    expect(title.flexBasis).toBe('160px');
    expect(title.minWidth).toBe('160px');
  });

  it('says nothing in place of rows the headline counts but the list leaves out (blocked or pinned), never "nothing due"', () => {
    const { container } = draw({ needsYou: { ...needsYou, rows: [], lateBar: null, empty: 'Nothing late, nothing due today.' }, clear: null });

    expect(container.querySelector('[data-home-clear]')).toBeNull();
    expect(screen.queryByText('Nothing late, nothing due today.')).toBeNull();
  });

  it('offers no Pull one when the week has nothing to pull', () => {
    const { container } = draw({ clear: 'Clear for today', onPullOne: vi.fn(), comingUp: { ...comingUp, pull: null } });

    expect(container.querySelector('[data-home-clear]')).not.toBeNull();
    expect(container.querySelector('[data-home-pull]')).toBeNull();
  });

  it('puts the pinned band at the top of the column', () => {
    draw({ pinned: <div data-testid="pinned-band" />, needsYou });

    const band = screen.getByTestId('pinned-band');

    expect(band.compareDocumentPosition(screen.getByTestId('home-needs-head')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('Coming up', () => {
  it('draws a cell per day, an empty one saying so, and a link to the day', () => {
    const { container } = draw();

    expect(container.querySelectorAll('[data-coming-day]')).toHaveLength(2);
    expect(screen.getByText('Write the brief')).toBeTruthy();
    expect(screen.getByText('2 more')).toBeTruthy();
    expect(within(container.querySelector('[data-coming-day="2026-10-17"]') as HTMLElement).getByText('Nothing due')).toBeTruthy();
    expect(container.querySelector('[data-coming-day="2026-10-16"]')?.getAttribute('href')).toBe('/mine?view=calendar&cal=day&day=2026-10-16');
    expect(screen.getByRole('link', { name: 'This week' }).getAttribute('href')).toBe('/mine?view=calendar&cal=week');
  });

  it('presses a day through onOpenDay where the host has no router', () => {
    const onOpenDay = vi.fn();
    const { container } = draw({ onOpenDay });

    fireEvent.click(container.querySelector('[data-coming-day="2026-10-17"]')!);
    expect(onOpenDay).toHaveBeenCalledWith('2026-10-17');
  });

  it('keeps the Next-7-days rows under a Show/Hide, drawn only while open and only when there are rows', () => {
    const soon = { heading: 'Next 7 days', count: 1, rows: [row(9, 'today', 'Soon task')], empty: null };
    const onToggleSoon = vi.fn();
    const { container, unmount } = draw({ dueSoon: soon, onToggleSoon });

    expect(screen.queryByText('Soon task')).toBeNull();
    fireEvent.click(container.querySelector('[data-soon-toggle]')!);
    expect(onToggleSoon).toHaveBeenCalledTimes(1);
    unmount();

    const open = draw({ dueSoon: soon, soonOpen: true });

    expect(screen.getByText('Soon task')).toBeTruthy();
    open.unmount();

    const none = draw();

    expect(none.container.querySelector('[data-soon-toggle]')).toBeNull();
  });
  it('answers a press in Coming up\'s rows through soonActions when the host resolves them apart from Needs you', () => {
    const soon = { heading: 'Next 7 days', count: 1, rows: [row(9, 'today', 'Soon task')], empty: null };
    const onOpenTask = vi.fn();
    const own = vi.fn();
    draw({ dueSoon: soon, soonOpen: true, onOpenTask, soonActions: { onOpenTask: own, onOpenParent: vi.fn(), onRowMenu: vi.fn(), onComplete: vi.fn() } });

    fireEvent.click(screen.getByText('Soon task'));
    expect(own).toHaveBeenCalledWith(9);
    expect(onOpenTask).not.toHaveBeenCalled();
  });
});

describe('the cards', () => {
  it('draws Today in the aside inside the booking drop target, and puts Approvals under the late bar', () => {
    const { container } = draw({
      layout: { stacks: [[entry('card', 'today_plan'), entry('card', 'approvals')]] },
      cards: { today_plan: card('today_plan'), approvals: card('approvals') },
      renderCard: renderStubs(['today_plan', 'approvals']),
    });

    expect(container.querySelectorAll('[data-book-drop]')).toHaveLength(1);
    expect(container.querySelector('[data-book-drop] [data-home-fold="today_plan"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="home-lists"] [data-home-fold="approvals"]')).not.toBeNull();
    expect(container.querySelector('[data-home-card]')).toBeNull();
  });

  it('draws Waiting on others beside New for you, and the section carries New for you\'s own title', () => {
    const { container } = draw({
      layout: { stacks: [[entry('card', 'blocked'), entry('card', 'assigned'), entry('place', 'mentions')]] },
      cards: { blocked: card('blocked'), assigned: card('assigned') },
      renderCard: renderStubs(['blocked', 'assigned']),
    });

    expect(container.querySelector('[data-testid="home-duo"] [data-home-fold="blocked"]')).not.toBeNull();
    expect(within(container.querySelector('[data-home-fold="assigned"]') as HTMLElement).getAllByText('New for you').length).toBeGreaterThan(0);
    expect(screen.queryByText('Card assigned')).toBeNull();
  });

  it('draws New for you when only mentions is visible, since the two names are one section', () => {
    draw({
      layout: { stacks: [[entry('slot', 'assigned'), entry('card', 'mentions')]] },
      cards: { assigned: card('assigned') },
      renderCard: renderStubs(['assigned']),
    });

    expect(screen.getByTestId('stub-assigned')).toBeTruthy();
  });

  it('draws nothing for New for you while both names are put away', () => {
    draw({
      layout: { stacks: [[entry('slot', 'assigned'), entry('slot', 'mentions')]] },
      cards: { assigned: card('assigned') },
      renderCard: renderStubs(['assigned']),
    });

    expect(screen.queryByTestId('stub-assigned')).toBeNull();
  });

  it('writes the section\'s own name when its cross is pressed while customising', () => {
    const onHideCard = vi.fn();
    const { container } = draw({
      arranging: true,
      layout: { stacks: [[entry('card', 'blocked')]] },
      cards: { blocked: card('blocked') },
      renderCard: renderStubs(['blocked']),
      onHideCard,
    });

    fireEvent.click(container.querySelector('[data-home-fold="blocked"] [data-card-hide]')!);
    expect(onHideCard).toHaveBeenCalledWith('blocked');
  });

  it('draws the foot cards in their saved order, and none of the sections it places itself', () => {
    const { container } = draw({
      layout: { stacks: [[entry('card', 'notes')], [entry('card', 'files'), entry('slot', 'badges')]] },
      cards: { notes: card('notes'), files: card('files'), badges: card('badges') },
      renderCard: renderStubs(['notes', 'files', 'badges']),
    });

    const foot = Array.from(container.querySelectorAll('[data-testid="home-foot"] [data-home-fold]')).map((node) => node.getAttribute('data-home-fold'));

    expect(foot).toEqual(['notes', 'files']);
  });

  it('draws nothing for a card name the host cannot draw, the belt to HomeCardPreference\'s braces', () => {
    const { container } = draw({ layout: { stacks: [[entry('card', 'mystery')]] }, cards: { mystery: card('mystery') } });

    expect(container.querySelector('[data-home-fold]')).toBeNull();
  });

  it('hides the badge while open and the count is nought, and shows it while shut', () => {
    const cards = { files: card('files', { count: 0 }) };
    const layout = { stacks: [[entry('card', 'files')]] };
    const { container, unmount } = draw({ layout, cards, renderCard: renderStubs(['files']) });

    expect(container.querySelector('[data-testid="home-card-files"]')?.textContent).not.toMatch(/(^|\D)0(\D|$)/);
    unmount();

    const shut = draw({ layout, cards, folded: { files: true }, renderCard: renderStubs(['files']) });

    expect(shut.container.querySelector('[data-testid="home-card-files"]')?.textContent).toMatch(/0/);
  });

  it('folds every declined card\'s quiet phrase into one line, and draws no line without one', () => {
    const { unmount } = draw({
      layout: { stacks: [[entry('place', 'approvals')], [entry('place', 'assigned')]] },
      cards: { approvals: card('approvals', { quiet: 'nothing to approve' }), assigned: card('assigned', { quiet: 'no new assignments' }) },
    });

    expect(screen.getByTestId('home-quiet').textContent).toBe('All quiet: nothing to approve, no new assignments');
    unmount();

    draw({ layout: { stacks: [[entry('place', 'approvals')]] } });
    expect(screen.queryByTestId('home-quiet')).toBeNull();
  });

  it('says it once for New for you: mentions have no phrase of their own while assigned is on the page', () => {
    const cards = { assigned: card('assigned', { quiet: 'no new assignments', forYou: { rows: [], empty: '', showMore: null } }), mentions: card('mentions', { quiet: 'no mentions' }) };
    const both = draw({ layout: { stacks: [[entry('place', 'assigned')], [entry('place', 'mentions')]] }, cards });

    expect(screen.getByTestId('home-quiet').textContent).toBe('All quiet: no new assignments');
    both.unmount();

    // The section is drawn (a card), so no line may claim anything about its feed.
    draw({ layout: { stacks: [[entry('card', 'assigned')], [entry('place', 'mentions')]] }, cards, renderCard: renderStubs(['assigned']) });

    expect(screen.queryByTestId('home-quiet')).toBeNull();
  });
});

describe('Your spaces', () => {
  const space = (slot: number, id: number, name: string) => card(`space${slot}`, {
    board: { id, name, href: `/spaces/${id}-x`, face: { kind: 'class', class: 'fas fa-rocket', emoji: null, url: null } },
    noneText: null,
    figures: [{ value: 5, label: 'Open', tone: 'plain' }, { value: 2, label: 'Late', tone: 'late' }, { value: 1, label: 'Next', tone: 'plain' }, { value: 3, label: 'Done', tone: 'done' }],
  });
  const boards = {
    heading: 'Recently opened', headingId: 'b', allHref: '/spaces', allLabel: 'All', tabs: null, pinned: [],
    recent: [
      { id: 20, name: 'Recent space', href: '/spaces/20-r', face: { kind: 'class' as const, class: 'fas fa-table-columns', emoji: null, url: null }, accent: null, openText: '4 open', lateText: null, figures: { open: 4, late: 0, done: 1 } },
      { id: 10, name: 'Slot space', href: '/spaces/10-s', face: { kind: 'class' as const, class: 'fas fa-table-columns', emoji: null, url: null }, accent: null, openText: '5 open', lateText: null },
    ],
  };

  it('draws the slot spaces first with their figures, then the recent ones, a space once', () => {
    const { container } = draw({ boards, layout: { stacks: [[entry('card', 'space1')]] }, cards: { space1: space(1, 10, 'Slot space') } });

    const names = Array.from(container.querySelectorAll('[data-testid="home-boards-row"] a')).map((tile) => tile.textContent ?? '');

    expect(names).toHaveLength(2);
    expect(names[0]).toContain('Slot space');
    expect(names[0]).toContain('Done this week');
    expect(names[1]).toContain('Recent space');
    expect(screen.getByRole('heading', { name: 'Your spaces' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'All spaces' })).toBeTruthy();
  });

  it('puts a cross on a slot tile only where the host can hide one, and only while customising', () => {
    const props = { boards, layout: { stacks: [[entry('card', 'space1')]] }, cards: { space1: space(1, 10, 'Slot space') }, arranging: true };
    const onHideCard = vi.fn();
    const { container, unmount } = draw({ ...props, onHideCard });

    expect(container.querySelectorAll('[data-testid^="home-hide-"]')).toHaveLength(1);
    fireEvent.click(container.querySelector('[data-testid="home-hide-space1"]')!);
    expect(onHideCard).toHaveBeenCalledWith('space1');
    unmount();

    const desktop = draw({ ...props, canHideSpaces: false });

    expect(desktop.container.querySelector('[data-testid^="home-hide-"]')).toBeNull();
    desktop.unmount();

    const calm = draw({ ...props, arranging: false });

    expect(calm.container.querySelector('[data-testid^="home-hide-"]')).toBeNull();
  });

  it('gives a slot tile no Hide menu and no Clear all, which are a recent tile\'s alone', () => {
    const renderRecentBoard = vi.fn((board: { id: number }, tile: React.ReactElement) => <div data-recent-menu={board.id}>{tile}</div>);
    const onClearRecent = vi.fn();
    const only = { ...boards, recent: [boards.recent[1]] };
    const props = { layout: { stacks: [[entry('card', 'space1')]] }, cards: { space1: space(1, 10, 'Slot space') }, recentActions: { renderRecentBoard, onClearRecent, clearRecentLabel: 'Clear all' } };
    const slotsOnly = draw({ ...props, boards: only });

    expect(slotsOnly.container.querySelector('[data-recent-menu]')).toBeNull();
    expect(screen.queryByText('Clear all')).toBeNull();
    slotsOnly.unmount();

    const mixed = draw({ ...props, boards });

    expect(mixed.container.querySelectorAll('[data-recent-menu]')).toHaveLength(1);
    expect(mixed.container.querySelector('[data-recent-menu="20"]')).not.toBeNull();
    expect(screen.getByText('Clear all')).toBeTruthy();
  });

  it('draws a dashed tile with its words for a slot whose space is gone, even with no recent spaces', () => {
    const none = card('space1', { board: null, noneText: 'You will see details here.', figures: [] });
    const { container } = draw({ boards: null, layout: { stacks: [[entry('card', 'space1')]] }, cards: { space1: none } });

    expect(container.querySelector('[data-board-none]')?.textContent).toBe('You will see details here.');
  });
});

describe('Customise', () => {
  it('toggles through the footer button and draws the hint beside it', () => {
    const onToggleArrange = vi.fn();
    const { container } = draw({ onToggleArrange, customise: { ...defaultProps().customise, missing: 'Some widgets are hidden.' } });

    expect(screen.getByText('Some widgets are hidden.')).toBeTruthy();
    fireEvent.click(container.querySelector('[data-home-arrange]')!);
    expect(onToggleArrange).toHaveBeenCalledTimes(1);
  });

  it('greys the button and does nothing when the host disables Customise', () => {
    const onToggleArrange = vi.fn();
    const { container } = draw({ onToggleArrange, customiseDisabled: true });
    const button = container.querySelector('[data-home-arrange]')!;

    expect(button.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(button);
    expect(onToggleArrange).not.toHaveBeenCalled();
  });
});
