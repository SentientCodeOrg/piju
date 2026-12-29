/**
 * `TodayRow` — the Today card's own `<li>`. Most of this file pins §10.2's
 * attribute table for the Today row (the hard requirement this batch was
 * given verbatim), the `blockTaskTime`-not-`blockTaskDo` run-cluster gate,
 * and the sibling-not-nested `role="button"` shape batch 8b measured.
 *
 * ⚠️ AND THE TWO PRESSES, WHICH THIS FILE HAD NO CASE FOR AT ALL. Round 5
 * changed this component twice — the whole task wrapper became the press
 * target (fix 3), and the block row stopped navigating away (fix 8) — and
 * neither change added a case here. The second one shipped a row that opened
 * the panel AND followed its own `href`, under a green suite, because nothing
 * in the tree drove either press. The last two describes are that hole:
 * `fix 3` on the wrapper and the title, and `fix 8` on the block anchor.
 *
 * ⚠️ "DID NOT NAVIGATE" IS `defaultPrevented`, MEASURED ON A CANCELABLE
 * EVENT. jsdom follows no `href`, so a `.not.toThrow()`-shaped assertion or
 * one reading `window.location` would pass against both the fixed and the
 * broken source. Every press below goes through `press()`, which dispatches a
 * REAL `cancelable` `MouseEvent` and hands the event back to be asked.
 *
 * ⚠️ AND FIX 8's OTHER HALF IS THE CONTAINER'S, so the `fix 8` describe
 * renders this row inside the REAL `web/app/home/HomeArrange`. A hand-rolled
 * stand-in for that listener would be this file testing its own copy of the
 * rule; `TodayRow.cursorPeers.test.tsx`'s import of `web/cursor/row.ts` is the
 * same precedent. The Tier B modules mocked below are the two drag engines
 * (nothing here drags) and `web/seams`, which is what the arm opens the panel
 * through.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { openDrawer } = vi.hoisted(() => ({
  openDrawer: vi.fn(),
}));

vi.mock('../../../../../resources/js/web/seams', () => ({ openDrawer }));

import { HomeArrange } from '../../../../../resources/js/web/app/home/HomeArrange';
import { RunChipLabels } from '../../../components/app/run/RunChip';
import { TodayRow, type TodayPlanRowShape, type TodayRowProps } from '../../../components/app/home/TodayRow';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function runLabels(): RunChipLabels {
  return { runStart: 'Start', runStop: 'Stop', runDiscard: 'Discard' };
}

function row(overrides: Partial<TodayPlanRowShape> = {}): TodayPlanRowShape {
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
    ...overrides,
  };
}

function defaultProps(overrides: Partial<TodayRowProps> = {}): TodayRowProps {
  return {
    row: row(),
    rowMenuLabel: 'Row menu',
    timeBlockDoneLabel: 'Done',
    repeatLabel: 'Repeats',
    icon,
    onOpenTask: vi.fn(),
    onOpenMeeting: vi.fn(),
    onRowMenu: vi.fn(),
    onBlockMenu: vi.fn(),
    onEventMenu: vi.fn(),
    run: null,
    runFace: '',
    runLabels: runLabels(),
    onRunStart: vi.fn(),
    onRunStop: vi.fn(),
    onRunDiscard: vi.fn(),
    testID: 'row',
    ...overrides,
  };
}

function draw(overrides: Partial<TodayRowProps> = {}) {
  return render(<TodayRow {...defaultProps(overrides)} />);
}

/**
 * The same row, inside the container that owns Home's capture-phase click
 * listener — the other half of fix 8.
 */
function drawInHome(overrides: Partial<TodayRowProps> = {}) {
  return render(
    <HomeArrange plainPress={{ current: true }}>
      <TodayRow {...defaultProps(overrides)} />
    </HomeArrange>
  );
}

/**
 * A real, CANCELABLE `click`, handed back so `defaultPrevented` can be asked.
 *
 * ⚠️ NOT `fireEvent.click`, WHICH ANSWERS A BOOLEAN AND THROWS THE EVENT
 * AWAY. The whole question below is whether the anchor's own navigation was
 * suppressed, and jsdom never navigates — so the event object is the only
 * witness there is.
 */
function press(element: Element, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init });

  element.dispatchEvent(event);

  return event;
}

beforeEach(() => {
  openDrawer.mockClear();
});

describe('§10.2 — a TASK row', () => {
  it('wears todayRow, taskId, taskType, canEdit and an EMPTY menuOffers', () => {
    const { container } = draw({ row: row({ taskId: 77, taskType: 'milestone', canEdit: false }) });

    const el = container.querySelector('[data-task-id="77"]') as HTMLElement;

    expect(el).toBeTruthy();
    expect(el.hasAttribute('data-today-row')).toBe(true);
    expect(el.getAttribute('data-task-type')).toBe('milestone');
    expect(el.getAttribute('data-can-edit')).toBe('0');
    // ⚠️ THE HARD REQUIREMENT: an empty declaration, not an absent one and
    // not `"ranks"` — `stateOf()`'s "none of the sections apply to me".
    // Without it the pane's own `data-menu-offers="ranks"` reaches this row
    // and it grows a six-button deadline strip on a line drawn AT a time.
    expect(el.getAttribute('data-menu-offers')).toBe('');
  });

  it('carries no data-block-id and no data-event-id', () => {
    const { container } = draw();

    expect(container.querySelector('[data-block-id]')).toBeNull();
    expect(container.querySelector('[data-event-id]')).toBeNull();
  });

  it('the ⋯ fires onRowMenu(taskId), never onBlockMenu/onEventMenu', () => {
    const onRowMenu = vi.fn();
    const onBlockMenu = vi.fn();
    draw({ row: row({ taskId: 501 }), onRowMenu, onBlockMenu });

    fireEvent.click(screen.getByTestId('row-menu'));

    expect(onRowMenu).toHaveBeenCalledWith(501);
    expect(onBlockMenu).not.toHaveBeenCalled();
  });
});

describe('§10.2 — a BLOCK row', () => {
  function blockRow(overrides: Partial<TodayPlanRowShape> = {}): TodayPlanRowShape {
    return row({
      type: 'time_block',
      taskId: null,
      taskType: '',
      blockId: 900,
      blockOpenUrl: '/items/12/open',
      blockFocusUrl: '/plan?focus=900',
      blockTask: 12,
      blockTaskDo: true,
      blockTaskTime: true,
      url: '/items/12/open',
      menued: true,
      ...overrides,
    });
  }

  it('wears todayRow, blockId, blockOpen, blockFocus, blockTask — and both blockTaskDo AND blockTaskTime, bare', () => {
    const { container } = draw({ row: blockRow() });

    const el = container.querySelector('[data-block-id="900"]') as HTMLElement;

    expect(el).toBeTruthy();
    expect(el.hasAttribute('data-today-row')).toBe(true);
    expect(el.getAttribute('data-block-open')).toBe('/items/12/open');
    expect(el.getAttribute('data-block-focus')).toBe('/plan?focus=900');
    expect(el.getAttribute('data-block-task')).toBe('12');
    // ⚠️ BOTH CROSS — `blockTaskDo` for `web/menu/row.ts`'s "Mark complete"
    // read, `blockTaskTime` for the run cluster's own gate — and neither is
    // the other.
    expect(el.getAttribute('data-block-task-do')).toBe('');
    expect(el.getAttribute('data-block-task-time')).toBe('');
    expect(el.hasAttribute('data-task-id')).toBe(false);
    expect(el.hasAttribute('data-menu-offers')).toBe(false);
  });

  it('omits data-block-task-do when the field is false, rather than writing ="0"', () => {
    const { container } = draw({ row: blockRow({ blockTaskDo: false }) });

    const el = container.querySelector('[data-block-id="900"]') as HTMLElement;

    expect(el.hasAttribute('data-block-task-do')).toBe(false);
  });

  it('renders a REAL anchor for the task-linked URL, with data-menu-through', () => {
    draw({ row: blockRow(), testID: 'row' });

    const link = screen.getByTestId('row-open');
    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe('/items/12/open');
    expect(link.hasAttribute('data-menu-through')).toBe(true);
    expect(link.getAttribute('aria-haspopup')).toBe('dialog');
  });

  it('carries the series as data-block-recurrence (the rule id) and data-block-repeat (the shape, minus the id)', () => {
    const { container } = draw({
      row: blockRow({ blockRepeat: { id: 42, frequency: 'weekly', interval: 1 } }),
    });

    const el = container.querySelector('[data-block-id="900"]') as HTMLElement;

    expect(el.getAttribute('data-block-recurrence')).toBe('42');
    expect(JSON.parse(el.getAttribute('data-block-repeat') as string)).toEqual({ frequency: 'weekly', interval: 1 });
  });

  it('the ⋯ carries data-row-menu-block and fires onBlockMenu(blockId)', () => {
    const onBlockMenu = vi.fn();
    const onRowMenu = vi.fn();
    draw({ row: blockRow(), onBlockMenu, onRowMenu });

    const menu = screen.getByTestId('row-menu');
    expect(menu.getAttribute('data-row-menu-block')).toBe('900');

    fireEvent.click(menu);

    expect(onBlockMenu).toHaveBeenCalledWith(900);
    expect(onRowMenu).not.toHaveBeenCalled();
  });

  it('a BARE block (no blockTask, no url) draws a plain, non-interactive wrapper', () => {
    draw({ row: blockRow({ blockTask: null, blockTaskDo: false, blockTaskTime: false, url: null }), testID: 'row' });

    expect(screen.queryByTestId('row-open')).toBeNull();
  });
});

describe('§10.2 — a MEETING row', () => {
  function meetingRow(overrides: Partial<TodayPlanRowShape> = {}): TodayPlanRowShape {
    return row({
      type: 'gcal',
      taskId: null,
      taskType: '',
      eventId: 'abc123',
      eventUrl: 'https://calendar.google.com/event?eid=abc123',
      muted: false,
      menued: true,
      ...overrides,
    });
  }

  it('wears todayRow, eventId, eventUrl — and eventHidden only while muted', () => {
    const { container, rerender } = draw({ row: meetingRow() });

    let el = container.querySelector('[data-event-id="abc123"]') as HTMLElement;
    expect(el.hasAttribute('data-today-row')).toBe(true);
    expect(el.getAttribute('data-event-url')).toBe('https://calendar.google.com/event?eid=abc123');
    expect(el.hasAttribute('data-event-hidden')).toBe(false);

    rerender(<TodayRow {...defaultProps({ row: meetingRow({ muted: true }) })} />);
    el = document.querySelector('[data-event-id="abc123"]') as HTMLElement;
    expect(el.getAttribute('data-event-hidden')).toBe('1');
  });

  // ⚠️ BEYOND §10.2's TABLE, AND THE OTHER HALF OF A RULE. The event panel's
  // loading heading exists so the box never opens with an empty title on a
  // slow connection; `EventDetailDialogHost`'s `titleOf()` read the calendar
  // chip's `title` attribute or this row's `.tasks-today-row-title` element,
  // and `@piju/ui` exposes no `className` at all — so the second reader
  // answered `null` on every React row and the heading stood blank for the
  // whole fetch. The attribute below is that element's answer; a task row and
  // a block row are not asked for one, and do not carry it.
  it('carries the meeting’s own name for the event panel’s loading heading', () => {
    const { container } = draw({ row: meetingRow({ title: 'Weekly planning' }) });

    const el = container.querySelector('[data-event-id="abc123"]') as HTMLElement;

    expect(el.getAttribute('data-event-title')).toBe('Weekly planning');
    expect(el.querySelector('.tasks-today-row-title')).toBeNull();
  });

  it('a task row carries no data-event-title', () => {
    const { container } = draw();

    expect(container.querySelector('[data-event-title]')).toBeNull();
  });

  it('presses to open the meeting panel — role="button", aria-haspopup="dialog" — and fires onOpenMeeting(eventId)', () => {
    const onOpenMeeting = vi.fn();
    draw({ row: meetingRow(), onOpenMeeting, testID: 'row' });

    const wrapper = screen.getByTestId('row-open');
    expect(wrapper.tagName).toBe('BUTTON');
    expect(wrapper.getAttribute('aria-haspopup')).toBe('dialog');

    fireEvent.click(wrapper);

    expect(onOpenMeeting).toHaveBeenCalledWith('abc123');
  });

  it('a SUBSCRIBED .ics meeting with no eventId carries no identity, no link and no menu', () => {
    draw({
      row: row({ type: 'ics', taskId: null, taskType: '', eventId: null, url: null, menued: false, title: 'Busy' }),
      testID: 'row',
    });

    expect(screen.queryByTestId('row-open')).toBeNull();
    expect(screen.queryByTestId('row-menu')).toBeNull();
  });

  it('the ⋯ fires onEventMenu(eventId), never onRowMenu/onBlockMenu', () => {
    const onEventMenu = vi.fn();
    const onRowMenu = vi.fn();
    const onBlockMenu = vi.fn();
    draw({ row: meetingRow(), onEventMenu, onRowMenu, onBlockMenu });

    fireEvent.click(screen.getByTestId('row-menu'));

    expect(onEventMenu).toHaveBeenCalledWith('abc123');
    expect(onRowMenu).not.toHaveBeenCalled();
    expect(onBlockMenu).not.toHaveBeenCalled();
  });
});

describe('the run cluster — gated on blockTaskTime, never blockTaskDo, via runChipGate()', () => {
  function runnableBlock(overrides: Partial<TodayPlanRowShape> = {}): TodayPlanRowShape {
    return row({
      type: 'time_block',
      taskId: null,
      taskType: '',
      blockId: 900,
      blockTask: 12,
      blockTaskDo: false,
      blockTaskTime: true,
      url: '/items/12/open',
      menued: true,
      ...overrides,
    });
  }

  it('is drawn when blockId && blockTask && blockTaskTime, regardless of blockTaskDo', () => {
    draw({ row: runnableBlock({ blockTaskDo: false }), testID: 'row' });

    expect(screen.getByTestId('row-run-start')).toBeTruthy();
  });

  it('is NOT drawn when blockTaskTime is false, even if blockTaskDo is true', () => {
    draw({ row: runnableBlock({ blockTaskDo: true, blockTaskTime: false }), testID: 'row' });

    expect(screen.queryByTestId('row-run-start')).toBeNull();
    expect(screen.queryByTestId('row-run-clock')).toBeNull();
  });

  it('is NOT drawn on a block with no task attached', () => {
    draw({ row: runnableBlock({ blockTask: null }), testID: 'row' });

    expect(screen.queryByTestId('row-run-start')).toBeNull();
  });

  it('reads "running" by comparing the page-wide run to THIS row\'s blockTask, not its blockId', () => {
    draw({ row: runnableBlock({ blockTask: 12 }), run: { taskId: 12, paused: false }, runFace: '4:11', testID: 'row' });

    expect(screen.getByTestId('row-run-clock').textContent).toBe('4:11');
    expect(screen.queryByTestId('row-run-start')).toBeNull();
  });

  it('idle when the running task is a different one', () => {
    draw({ row: runnableBlock({ blockTask: 12 }), run: { taskId: 999, paused: false }, testID: 'row' });

    expect(screen.getByTestId('row-run-start')).toBeTruthy();
    expect(screen.queryByTestId('row-run-clock')).toBeNull();
  });

  it('a stop from the chip carries its OWN block id (§16.53)', () => {
    const onRunStop = vi.fn();
    draw({ row: runnableBlock({ blockId: 900, blockTask: 12 }), run: { taskId: 12, paused: false }, onRunStop, testID: 'row' });

    fireEvent.click(screen.getByTestId('row-run-stop'));

    expect(onRunStop).toHaveBeenCalledWith(900);
  });
});

describe('role="button" is never nested — batch 8b\'s measured finding', () => {
  it('the meeting wrapper and the ⋯ button are siblings, not nested buttons', () => {
    const { container } = draw({
      row: row({ type: 'gcal', taskId: null, taskType: '', eventId: 'e1', menued: true }),
    });

    expect(container.querySelector('button button')).toBeNull();
  });
});

describe('ROUND 5 FIX 3 — a TASK row presses across its WHOLE wrapper, and never twice', () => {
  it('the wrapper is a DIV, announced to nobody and out of the tab order — never a <button> around the title\'s own', () => {
    const { container } = draw({ row: row({ taskId: 501 }), testID: 'row' });

    const wrapper = screen.getByTestId('row-open');

    // `Flash.tsx`'s shape: the box keeps its press for a mouse, stops being
    // announced, and leaves the tab order to the action inside it. A default
    // `role="button"` here would draw a `<button>` wrapping the title's own,
    // which is invalid HTML and silently zeroes the OUTER control's
    // Enter/Space handling (batch 8b's measured finding).
    expect(wrapper.tagName).toBe('DIV');
    expect(wrapper.getAttribute('tabindex')).toBe('-1');
    expect(container.querySelector('button button')).toBeNull();
  });

  it('a press on the row\'s own padding — the WRAPPER, not the title — fires onOpenTask(taskId)', () => {
    // ⚠️ THE DEFECT FIX 3 EXISTS FOR: `.tasks-today-row[data-task-id]
    // .tasks-today-row-link:hover` tinted the full wrapper, so a click 67px
    // right of the title landed inside the tint and did nothing at all.
    const onOpenTask = vi.fn();
    draw({ row: row({ taskId: 501 }), onOpenTask, testID: 'row' });

    press(screen.getByTestId('row-open'));

    expect(onOpenTask).toHaveBeenCalledTimes(1);
    expect(onOpenTask).toHaveBeenCalledWith(501);
  });

  it('a press on the TITLE fires onOpenTask EXACTLY ONCE, not twice', () => {
    // ⚠️ THE OTHER HALF, AND THE ONE A WRAPPER PRESS COULD HAVE BROKEN.
    // react-native-web's `PressResponder.onClick` calls `stopPropagation()`
    // unconditionally and only the FIRST ancestor using the responder runs its
    // `onPress`, so the title's press never reaches the wrapper's as well.
    const onOpenTask = vi.fn();
    draw({ row: row({ taskId: 501 }), onOpenTask, testID: 'row' });

    press(screen.getByTestId('row-body-title'));

    expect(onOpenTask).toHaveBeenCalledTimes(1);
    expect(onOpenTask).toHaveBeenCalledWith(501);
  });
});

describe('ROUND 5 FIX 8 — a BLOCK row peeks at its task instead of navigating, and the ANCHOR is not the half that does it', () => {
  function blockRow(overrides: Partial<TodayPlanRowShape> = {}): TodayPlanRowShape {
    return row({
      type: 'time_block',
      taskId: null,
      taskType: '',
      blockId: 900,
      blockOpenUrl: '/items/12/open',
      blockFocusUrl: '/plan?focus=900',
      blockTask: 12,
      blockTaskDo: true,
      blockTaskTime: true,
      url: '/items/12/open',
      menued: true,
      ...overrides,
    });
  }

  it('the anchor carries NO onPress of its own — on its own it fires nothing and suppresses nothing', () => {
    // ⚠️ THE REGRESSION THIS CASE EXISTS FOR. Round 5 wired `onPress`
    // BESIDE `href` on the belief that `@piju/ui`'s `Pressable` intercepts the
    // anchor's default. It does not — `primitives.tsx`'s own `href` docblock
    // says so, and its `() => onPress()` throws the click event away — so a
    // plain press opened the panel AND let the browser follow
    // `/items/12/open → /t/12`. Both halves are asserted: nothing fired, and
    // nothing prevented.
    const onOpenTask = vi.fn();
    draw({ row: blockRow(), onOpenTask, testID: 'row' });

    const event = press(screen.getByTestId('row-open'));

    expect(onOpenTask).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('inside the REAL HomeArrange a plain left click peeks at the task AND stops the navigation', () => {
    drawInHome({ row: blockRow(), testID: 'row' });

    const event = press(screen.getByTestId('row-open'));

    // The id off the wrapper's own `data-block-task`, as a string —
    // `peekedBlockRow()` read the attribute and handed it straight to `open()`,
    // and `openTaskPanel` takes `number | string`.
    expect(openDrawer).toHaveBeenCalledTimes(1);
    expect(openDrawer).toHaveBeenCalledWith('12');
    expect(event.defaultPrevented).toBe(true);
  });

  it('a ⌘-click is still the browser\'s: a new tab, no peek, nothing prevented', () => {
    // ⚠️ AND `onOpenTask` IS ASKED HERE TOO, because this is the sharper
    // half of the same regression: react-native-web's `PressResponder` calls
    // `onPress` for a ⌘-click and a shift-click (it excludes `altKey` and
    // nothing else), so an `onPress` on the anchor would peek on the one
    // gesture whose whole point is opening the task somewhere else.
    const onOpenTask = vi.fn();
    drawInHome({ row: blockRow(), onOpenTask, testID: 'row' });

    const event = press(screen.getByTestId('row-open'), { metaKey: true });

    expect(openDrawer).not.toHaveBeenCalled();
    expect(onOpenTask).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('a shift-click and a non-primary button are left alone too', () => {
    drawInHome({ row: blockRow(), testID: 'row' });

    expect(press(screen.getByTestId('row-open'), { shiftKey: true }).defaultPrevented).toBe(false);
    expect(press(screen.getByTestId('row-open'), { button: 1 }).defaultPrevented).toBe(false);
    expect(openDrawer).not.toHaveBeenCalled();
  });

  it('a block whose task the reader cannot see keeps its plain navigation, and promises no dialog', () => {
    // ⚠️ THE VALUE, NOT THE PRESENCE — no `data-block-task` means no arm,
    // and `aria-haspopup` has to agree with that.
    drawInHome({
      row: blockRow({ blockTask: null, blockTaskDo: false, blockTaskTime: false }),
      testID: 'row',
    });

    const event = press(screen.getByTestId('row-open'));

    expect(openDrawer).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
    expect(screen.getByTestId('row-open').hasAttribute('aria-haspopup')).toBe(false);
  });
});

describe('emphasis and passing facts through, never recomputing them', () => {
  it('draws `next` as a style branch off row.next, asked nowhere else', () => {
    const { container: plain } = draw({ row: row({ next: false }) });
    const { container: next } = draw({ row: row({ next: true }) });

    // Both render the identical row shape but for `next` — this test only
    // pins that the prop is read, not any particular pixel value.
    expect(plain.firstChild).not.toEqual(next.firstChild);
  });
});
