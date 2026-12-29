/**
 * `eventDetailStore.ts`'s selectors, asked of the chips the product ACTUALLY
 * DRAWS — and of the real `web/menu/row.ts` that reads the paint back.
 *
 * ⚠️ THIS FILE EXISTS BECAUSE `eventDetailStore.test.ts` PASSED THROUGH A
 * ROUND IN WHICH EVERY ONE OF THOSE SELECTORS MATCHED NOTHING. It builds its
 * chips by hand — `<div class="tasks-calendar-item" data-event-id=…>` — which
 * is a picture of `event-detail.js`'s world, not of this one: the calendar and
 * the Today card are `@piju/ui`, which exposes no `className` route at all, so
 * no chip can wear either class even in principle, and `resources/views/app/`
 * keeps no screen that could draw one. A fixture with the right attributes on
 * it proves that `closest()` works. It proves nothing about whether the
 * product ever renders that node. So every chip below is rendered by the two
 * components that really draw meetings — `ui/app/home/TodayRow.tsx` and
 * `ui/app/mine/MineCalendarChip.tsx` (which is also the chip `MineAgendaBlock`
 * and `PlanClockAllDayBand` wrap) — and the assertions are made against those.
 *
 * ⚠️ AND THE CONSUMER IS THE REAL ONE, NOT A MOCK OF IT.
 * `HomeEventRow.dataDone.test.tsx`'s own pattern: `web/menu/row.ts` publishes
 * `eventStateOf`/`eventItemsFor` onto `window.TasksMenu` the instant it is
 * imported, and those are the two functions a right-click on a meeting really
 * calls. The scenario they are here for is the one the broken paint produced:
 * hide a meeting from the ⋯ menu, and the NEXT right-click offers "Hide from
 * the calendar" again for a meeting that is already hidden.
 *
 * ⚠️ ITS OWN FILE, FOR `HomeEventRow.dataDone.test.tsx`'s OWN REASON.
 * Importing `web/menu/row.ts` runs its module-scope `wire()`, which binds
 * document-level click/contextmenu/keydown listeners for the life of the file
 * — a side effect the store's other, React-free tests must not have to share.
 */

import { render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Side-effect only — publishes `window.TasksMenu`. See this file's own
// docblock.
import '../../menu/row';

import { TodayRow, type TodayPlanRowShape, type TodayRowProps } from '@piju/ui/components/app/home/TodayRow';
import {
  MineCalendarChip,
  type MineCalendarChipProps,
  type MineCalendarChipShape,
  type MineCalendarChipVocabulary,
} from '@piju/ui/components/app/mine/MineCalendarChip';

import { CHIPS, HIDDEN_CLASS, chipsFor, forgetEventDetail, paint, setHidden } from '../eventDetailStore';

const icon = (glyph: string): React.ReactNode => <span data-testid={`icon:${glyph}`} aria-hidden />;

// ─────────────────────────────────────────────────────────────────────────────
// The two real emitters.

function meetingRow(over: Partial<TodayPlanRowShape> = {}): TodayPlanRowShape {
  return {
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
    ...over,
  } as TodayPlanRowShape;
}

function rowProps(over: Partial<TodayRowProps> = {}): TodayRowProps {
  return {
    row: meetingRow(),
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
    runLabels: { runStart: 'Start', runStop: 'Stop', runDiscard: 'Discard' },
    onRunStart: vi.fn(),
    onRunStop: vi.fn(),
    onRunDiscard: vi.fn(),
    testID: 'row',
    ...over,
  } as unknown as TodayRowProps;
}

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

/** One meeting, drawn the two ways the product draws it, in one document. */
function drawBothShapes(): void {
  render(
    <>
      <TodayRow {...rowProps()} />
      <MineCalendarChip {...chipProps()} />
    </>
  );
}

/** `window.TasksMenu.eventStateOf` — the real, imported function. */
function eventStateOf(element: Element): { event: string; url: string; hidden: boolean } {
  return (
    window as unknown as {
      TasksMenu: { eventStateOf(el: Element): { event: string; url: string; hidden: boolean } };
    }
  ).TasksMenu.eventStateOf(element);
}

/** `window.TasksMenu.eventItemsFor` — the rows the ⋯ / right-click draws. */
function eventActions(element: Element): string[] {
  const items = (
    window as unknown as {
      TasksMenu: { eventItemsFor(state: unknown): Array<{ action?: string }> };
    }
  ).TasksMenu.eventItemsFor(eventStateOf(element));

  return items.map((item) => item.action).filter((action): action is string => typeof action === 'string');
}

beforeEach(() => {
  forgetEventDetail();
});

afterEach(() => {
  forgetEventDetail();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ─────────────────────────────────────────────────────────────────────────────

describe('the selectors reach the chips the product actually draws', () => {
  it('finds Home’s “Today” meeting row, which wears no class at all', () => {
    render(<TodayRow {...rowProps()} />);

    const found = document.querySelectorAll(CHIPS);

    expect(found).toHaveLength(1);
    expect((found[0] as HTMLElement).getAttribute('data-event-id')).toBe('evt-1');
    // The half the selector keys on. Both or neither — see `TodayRow.tsx`.
    expect((found[0] as HTMLElement).hasAttribute('data-today-row')).toBe(true);
    expect((found[0] as HTMLElement).className).not.toContain('tasks-today-row');
  });

  it('finds a calendar’s Google chip, which wears no class either', () => {
    render(<MineCalendarChip {...chipProps()} />);

    const found = document.querySelectorAll(CHIPS);

    expect(found).toHaveLength(1);
    expect((found[0] as HTMLElement).getAttribute('data-event-id')).toBe('evt-1');
    expect((found[0] as HTMLElement).hasAttribute('data-mine-cal-chip')).toBe(true);
    expect((found[0] as HTMLElement).className).not.toContain('tasks-calendar-item');
  });

  it('reaches every drawn copy of one meeting and no other meeting', () => {
    render(
      <>
        <TodayRow {...rowProps()} />
        <MineCalendarChip {...chipProps()} />
        <MineCalendarChip {...chipProps({ chip: googleChip({ eventId: 'evt-2', title: 'Something else' }), testID: 'other' })} />
      </>
    );

    expect(document.querySelectorAll(chipsFor('evt-1'))).toHaveLength(2);
    expect(document.querySelectorAll(CHIPS)).toHaveLength(3);
  });

  it('never claims a task chip or a time block drawn by the same component', () => {
    render(
      <>
        <MineCalendarChip {...chipProps({ chip: googleChip({ taskId: 7, eventId: null, kind: 'task', priority: 'medium' }), testID: 'task' })} />
        <MineCalendarChip {...chipProps({ chip: googleChip({ eventId: null, blockId: 'b-3', kind: 'time_block' }), testID: 'block' })} />
      </>
    );

    expect(document.querySelectorAll(CHIPS)).toHaveLength(0);
  });
});

describe('the repaint lands on the real chips', () => {
  it('fades every copy and takes the fade off again, without removing a node', () => {
    drawBothShapes();

    paint('evt-1', true);

    const chips = Array.from(document.querySelectorAll<HTMLElement>(chipsFor('evt-1')));

    expect(chips).toHaveLength(2);

    for (const chip of chips) {
      expect(chip.classList.contains(HIDDEN_CLASS)).toBe(true);
      expect(chip.getAttribute('data-event-hidden')).toBe('1');
    }

    paint('evt-1', false);

    // ⚠️ HIDING IS NOT REMOVING — the hour is still spoken for.
    expect(document.querySelectorAll(chipsFor('evt-1'))).toHaveLength(2);

    for (const chip of chips) {
      expect(chip.classList.contains(HIDDEN_CLASS)).toBe(false);
      expect(chip.hasAttribute('data-event-hidden')).toBe(false);
    }
  });
});

// ⚠️ THE SCENARIO THE BROKEN SELECTOR PRODUCED, END TO END. `web/menu/row.ts`
// :4984 calls `TasksEventDetail.setHidden(id, action === 'event-hide')`; that
// call is the one below. With the paint reaching nothing, the row never gained
// `data-event-hidden`, so `eventStateOf()` still read `hidden: false` and the
// next right-click offered "Hide from the calendar" for a meeting that was
// already hidden — and pressing it POSTed the same state a second time.
//
// The labels are asserted by ACTION rather than by sentence because
// `web/menu/row.ts` binds its own `t` from a bare `PijuT` at module scope,
// which is not defined under vitest — and the action is the load-bearing half
// anyway: `:4984` keys the write on `action === 'event-hide'`.
describe('hiding a meeting from the ⋯ menu survives the next right-click', () => {
  function answerHide(hidden: boolean): ReturnType<typeof vi.fn> {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ success: true, hidden }) });

    vi.stubGlobal('fetch', fetchMock);

    return fetchMock;
  }

  it('offers “Show on the calendar” the second time, on both shapes', async () => {
    drawBothShapes();

    const row = document.querySelector('[data-today-row][data-event-id="evt-1"]') as HTMLElement;
    const chip = document.querySelector('[data-mine-cal-chip][data-event-id="evt-1"]') as HTMLElement;

    expect(eventStateOf(row).hidden).toBe(false);
    expect(eventActions(row)).toContain('event-hide');
    expect(eventActions(chip)).toContain('event-hide');

    answerHide(true);

    await setHidden('evt-1', true);

    expect(row.getAttribute('data-event-hidden')).toBe('1');
    expect(chip.getAttribute('data-event-hidden')).toBe('1');
    expect(eventStateOf(row).hidden).toBe(true);

    expect(eventActions(row)).toContain('event-show');
    expect(eventActions(row)).not.toContain('event-hide');
    expect(eventActions(chip)).toContain('event-show');
    expect(eventActions(chip)).not.toContain('event-hide');
  });

  it('and brings it back the same way', async () => {
    drawBothShapes();

    const row = document.querySelector('[data-today-row][data-event-id="evt-1"]') as HTMLElement;

    answerHide(true);
    await setHidden('evt-1', true);

    answerHide(false);
    await setHidden('evt-1', false);

    expect(row.hasAttribute('data-event-hidden')).toBe(false);
    expect(eventActions(row)).toContain('event-hide');
  });
});
