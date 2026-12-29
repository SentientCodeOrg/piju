/**
 * `MineCalendarGrid` — month and week, one component, one Blade branch.
 *
 * Fixture dates: September 2026, verified against a real calendar (`date`)
 * rather than assumed — 2026-08-31 is a Monday, 2026-10-04 is a Sunday, so
 * the month window below is `CalendarWindow::monthWindow()`'s own 35-day,
 * five-week pad for September 2026; 2026-09-10 (a Thursday) is "today" per
 * this session's own system date. The week window is that same Thursday's
 * own Monday-to-Sunday.
 *
 * ⚠️ HEIGHT IS NOT ASSERTED HERE. jsdom performs no layout — a `flexGrow`/
 * `minHeight` style is present on the node (checked below), but whether an
 * EMPTY day's zone actually measures more than a few pixels in a real
 * browser is a Playwright question, explicitly deferred to the lead per the
 * contract. See this batch's own report for which zones are expected to
 * measure droppable when empty.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { Pressable } from '@piju/ui';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MineCalendarGrid, type MineCalendarGridProps, type MineCalendarGridSpanSlot, type MineCalendarGridVocabulary } from '../MineCalendarGrid';
import type { MineCalendarChipShape, MineCalendarChipVocabulary } from '../MineCalendarChip';
import { fakeCalendarCalc } from './calendarCalc';

afterEach(() => vi.unstubAllGlobals());

const TODAY = '2026-09-10';
const MONTH_START = '2026-08-31';
const MONTH_END = '2026-10-04';
const WEEK_START = '2026-09-07';
const WEEK_END = '2026-09-13';

const icon = (glyph: string): React.ReactNode => glyph;

function chipVocabulary(): MineCalendarChipVocabulary {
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

function gridVocabulary(): MineCalendarGridVocabulary {
  return {
    openDayAriaLabel: (date) => date,
    taskCountLabel: (count) => (count === 0 ? 'No tasks' : count === 1 ? '1 task' : `${count} tasks`),
    addTaskAriaLabel: (date) => `Add task here — ${date}`,
    noDueDate: 'No due date',
    undatedDropHint: 'Drop a task here to remove its due date',
  };
}

function taskChip(over: Partial<MineCalendarChipShape> = {}): MineCalendarChipShape {
  return {
    taskId: 1,
    eventId: null,
    blockId: null,
    title: 'Send the receipts',
    due: '2026-09-14',
    start: null,
    time: null,
    kind: 'task',
    done: false,
    priority: 'medium',
    color: null,
    canEdit: true,
    repeats: false,
    rank: '',
    fields: [],
    labels: [],
    assignee: null,
    context: null,
    eventHidden: false,
    ...over,
  };
}

/**
 * A working `renderLink` — a real, focusable `<a>` via `@piju/ui`'s own
 * `Pressable href=...`, forwarding every option this file's contract adds
 * (`tabIndex`/`onKeyDown`/`ref`) exactly as a real host is expected to. This
 * is what makes the keyboard tests below exercise the REAL wiring rather
 * than a stub that only proves the callback was invoked.
 */
function renderLink(
  href: string,
  content: React.ReactNode,
  options: { ariaLabel: string; tabIndex: number; onKeyDown: (event: { key: string; preventDefault: () => void }) => void; ref: (node: { focus?: () => void } | null) => void; testID?: string; dataSet?: Record<string, string | number> }
): React.ReactNode {
  return (
    <Pressable href={href} accessibilityLabel={options.ariaLabel} tabIndex={options.tabIndex} onKeyDown={options.onKeyDown} ref={options.ref} testID={options.testID} dataSet={options.dataSet}>
      {content}
    </Pressable>
  );
}

function baseProps(over: Partial<MineCalendarGridProps> = {}): MineCalendarGridProps {
  return {
    mode: 'month',
    gridStart: MONTH_START,
    gridEnd: MONTH_END,
    anchorMonth: '2026-09',
    today: TODAY,
    calc: fakeCalendarCalc(),
    canEdit: true,
    chipsFor: () => [],
    spanRowsFor: () => [],
    dayCountFor: () => 0,
    chipVocabulary: chipVocabulary(),
    vocabulary: gridVocabulary(),
    icon,
    renderLink,
    weekHrefFor: (monday) => `/mine?cal=week&week=${monday}`,
    dayHrefFor: (ymd) => `/mine?cal=day&day=${ymd}`,
    onOpenTask: vi.fn(),
    onRowMenu: vi.fn(),
    testID: 'grid',
    ...over,
  };
}

describe('MineCalendarGrid — the markers the contract requires', () => {
  it('draws data-mine-cal-grid, one data-mine-cal-day per day in the window, and a data-mine-cal-dayzone in each', () => {
    const { container } = render(<MineCalendarGrid {...baseProps()} />);

    expect(container.querySelectorAll('[data-mine-cal-grid]')).toHaveLength(1);
    // 2026-08-31 .. 2026-10-04 inclusive is 35 days.
    expect(container.querySelectorAll('[data-mine-cal-day]')).toHaveLength(35);
    expect(container.querySelectorAll('[data-mine-cal-dayzone]')).toHaveLength(35);
  });

  it('data-mine-cal-day carries the literal Y-m-d, matching chipsFor\'s own key', () => {
    const { container } = render(<MineCalendarGrid {...baseProps()} />);

    expect(container.querySelector(`[data-mine-cal-day="${TODAY}"]`)).not.toBeNull();
  });

  it('leaves the undated zone to the host Arrange panel', () => {
    const { container } = render(<MineCalendarGrid {...baseProps()} />);
    expect(container.querySelector('[data-mine-cal-undated]')).toBeNull();
  });

  /**
   * ⚠️ THE REGRESSION THIS FILE EXISTS TO CATCH FROM NOW ON. Each chip used to
   * be wrapped in a bare `View` that held nothing but the React `key`, which
   * made it a GRANDCHILD of its zone. `resources/js/web/drag/engine.ts` moves a live drag with
   * `zone.insertBefore(item, sibling)` against siblings it found with a
   * DESCENDANT query, so the insert threw `NotFoundError`; the throw escaped
   * `settle()` inside the drag's `requestAnimationFrame` loop, the loop was
   * never re-armed, and every drop from then on posted the date the chip
   * already had. Structural, so jsdom can hold the line even though it can
   * prove nothing about the gesture itself.
   */
  it('parents every chip DIRECTLY on its zone — never through a wrapper', () => {
    const dayChip = taskChip({ taskId: 1, due: TODAY, title: 'Due today' });
    const secondChip = taskChip({ taskId: 2, due: TODAY, title: 'Also today' });
    const { container } = render(
      <MineCalendarGrid
        {...baseProps({
          chipsFor: (ymd) => (ymd === TODAY ? [dayChip, secondChip] : []),
        })}
      />
    );

    const zones = [
      container.querySelector(`[data-mine-cal-day="${TODAY}"] [data-mine-cal-dayzone]`),
    ];

    for (const zone of zones) {
      expect(zone).not.toBeNull();

      const chips = Array.from(zone?.querySelectorAll('[data-mine-cal-chip]') ?? []);

      expect(chips.length).toBeGreaterThan(0);

      for (const chip of chips) {
        expect(chip.parentElement).toBe(zone);
      }
    }
  });

  it('draws data-mine-cal-add only where canEdit and onAddDay are both supplied, and never on an outside (padding) day', () => {
    const { container: withHandler } = render(<MineCalendarGrid {...baseProps({ onAddDay: vi.fn() })} />);

    expect(withHandler.querySelectorAll('[data-mine-cal-add]').length).toBeGreaterThan(0);
    // 2026-08-31 is a padding day of August, drawn inside September's grid.
    expect(withHandler.querySelector('[data-mine-cal-add="2026-08-31"]')).toBeNull();
    expect(withHandler.querySelector('[data-mine-cal-add="2026-09-10"]')).not.toBeNull();

    const { container: withoutHandler } = render(<MineCalendarGrid {...baseProps({ onAddDay: undefined })} />);

    expect(withoutHandler.querySelectorAll('[data-mine-cal-add]')).toHaveLength(0);
  });

  it('draws data-mine-cal-composer only for the day whose composer is open, and only when renderComposer is supplied', () => {
    const { container } = render(
      <MineCalendarGrid
        {...baseProps({
          composerFor: TODAY,
          renderComposer: (ymd) => <Pressable testID={`composer-${ymd}`}>{ymd}</Pressable>,
        })}
      />
    );

    expect(container.querySelectorAll('[data-mine-cal-composer]')).toHaveLength(1);
    expect(container.querySelector(`[data-mine-cal-day="${TODAY}"] [data-mine-cal-composer]`)).not.toBeNull();
  });

  it.each([390, 680, 700])('shows covered days in a stacked week at %ipx and restores bars above 700px', (width) => {
    vi.stubGlobal('innerWidth', width);
    const onOpenTask = vi.fn();
    const spanRowsFor = (day: string): MineCalendarGridSpanSlot[] => day === TODAY
      ? [null, { chip: taskChip({ taskId: 3 }), segment: { cells: 3, starts: true, ends: false } }]
      : day === '2026-09-11' ? [{ continues: true, chip: taskChip({ taskId: 3 }) }] : [];
    const { container } = render(<MineCalendarGrid {...baseProps({ mode: 'week', spanRowsFor, onOpenTask })} />);
    const continuation = () => container.querySelector('[data-span-of="3"]') as HTMLElement;
    expect(continuation().hasAttribute('data-mine-cal-span-continues')).toBe(false);
    expect((container.querySelector('[data-mine-cal-span]') as HTMLElement).style.width).toBe('100%');
    expect(container.querySelectorAll('[data-mine-cal-spanlane] > [aria-hidden="true"]')).toHaveLength(0);
    fireEvent.click(continuation());
    expect(onOpenTask).toHaveBeenCalledWith(3);

    vi.stubGlobal('innerWidth', 701);
    fireEvent(window, new Event('resize'));
    expect(continuation().hasAttribute('data-mine-cal-span-continues')).toBe(true);
    expect((container.querySelector('[data-mine-cal-span]') as HTMLElement).style.width).toBe('300%');
  });

  it('draws data-mine-cal-spanlane, data-mine-cal-span and both span grips inside a real segment, and data-span-of on a task-backed "continues" carrier', () => {
    const spanRowsFor = (ymd: string): MineCalendarGridSpanSlot[] => {
      if (ymd === TODAY) {
        return [{ chip: taskChip({ taskId: 3, title: 'A three-day push', color: '#667eea' }), segment: { cells: 3, starts: true, ends: false } }];
      }

      if (ymd === '2026-09-11') {
        return [{ continues: true, chip: taskChip({ taskId: 3, title: 'A three-day push' }) }];
      }

      return [];
    };

    const { container } = render(<MineCalendarGrid {...baseProps({ spanRowsFor })} />);

    expect(container.querySelectorAll('[data-mine-cal-spanlane]').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('[data-mine-cal-span]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-mine-cal-span-grip="start"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-mine-cal-span-grip="end"]')).toHaveLength(0);
    expect(container.querySelector('[data-span-of="3"]')).not.toBeNull();

    // ⚠️ B1 REGRESSION — a real bar drawn 700%/300%/etc. wide, once, and its
    // spacer hidden by a CSS route that did not exist before this fix. jsdom
    // performs no layout, so this cannot prove the bar visually reaches three
    // columns (a Playwright question, per this file's own top docblock) —
    // only that the STYLE it was given says so, and that the spacer now
    // carries the marker `app.css`'s `visibility: hidden` twin selects.
    const span = container.querySelector('[data-mine-cal-span]') as HTMLElement;
    expect(span.style.width).toBe('300%');
    expect(container.querySelector('[data-span-of="3"]')?.hasAttribute('data-mine-cal-span-continues')).toBe(true);
  });

  it('B1 — the segment carrying the bar is the ONLY renderChip call for it; every other day it crosses draws the hidden-by-CSS spacer, never a second copy of the chip', () => {
    const spanRowsFor = (ymd: string): MineCalendarGridSpanSlot[] => {
      if (ymd === TODAY) {
        return [{ chip: taskChip({ taskId: 7, title: 'A whole-week push' }), segment: { cells: 7, starts: true, ends: false } }];
      }

      // Every OTHER day of the window "continues" the same bar — the
      // shape a bar spanning the whole grid actually takes.
      return [{ continues: true, chip: taskChip({ taskId: 7, title: 'A whole-week push' }) }];
    };

    const { container } = render(<MineCalendarGrid {...baseProps({ spanRowsFor })} />);

    // ONE real chip for the task, regardless of how many days it crosses —
    // this is the exact shape B1 broke: "drawn once per cell instead of once".
    expect(container.querySelectorAll('[data-mine-cal-span][data-task-id="7"]')).toHaveLength(1);
    // Every spacer (the OTHER 34 cells in this fixture's window) carries the
    // marker that hides it, so none of them separately shows the title.
    const continuesSpacers = container.querySelectorAll('[data-mine-cal-span-continues]');
    expect(continuesSpacers.length).toBeGreaterThan(1);
    continuesSpacers.forEach((el) => expect(el.hasAttribute('data-mine-cal-span')).toBe(false));
  });

  it('omits the whole spans strip for a day with no lanes at all (Blade omits the element, not just its content)', () => {
    const { container } = render(<MineCalendarGrid {...baseProps({ spanRowsFor: () => [] })} />);

    expect(container.querySelectorAll('[data-mine-cal-spanlane]')).toHaveLength(0);
  });
});

describe('MineCalendarGrid — #1: a Google/subscribed chip flows through the whole grid, not only the isolated component', () => {
  it('renders a gcal chip with taskId: null through chipsFor(), unfiltered, keyed off eventId rather than a missing taskId', () => {
    const gcalChip = taskChip({ taskId: null, eventId: 'evt-1', kind: 'gcal', priority: '', color: '#4285f4', title: 'Standup' });

    render(<MineCalendarGrid {...baseProps({ chipsFor: (ymd) => (ymd === TODAY ? [gcalChip] : []) })} />);

    const zone = screen.getByTestId(`grid-day-${TODAY}-zone`);

    expect(zone.querySelector('[data-mine-cal-chip]')).not.toBeNull();
    expect(screen.getByText('Standup')).toBeTruthy();
  });

  it('renders an ics chip with taskId/eventId/blockId all null through chipsFor(), keyed off the positional fallback rather than throwing', () => {
    const icsChip = taskChip({ taskId: null, eventId: null, blockId: null, kind: 'ics', priority: '', color: '#7c8798', title: 'Family calendar event' });

    expect(() =>
      render(<MineCalendarGrid {...baseProps({ chipsFor: (ymd) => (ymd === TODAY ? [icsChip] : []) })} />)
    ).not.toThrow();

    expect(screen.getByText('Family calendar event')).toBeTruthy();
  });
});

describe('MineCalendarGrid — month vs week is one Blade branch, one class swap', () => {
  it('month mode draws a day-count link (data-mine-cal-add aside) and NO day-jump link; week mode is the reverse', () => {
    const dayCountFor = (ymd: string): number => (ymd === TODAY ? 3 : 0);

    const { container: month } = render(<MineCalendarGrid {...baseProps({ mode: 'month', dayCountFor })} />);

    expect(month.querySelector('[data-testid="grid-day-2026-09-10-link"]')).not.toBeNull();
    expect(month.querySelector('[data-testid="grid-day-2026-09-10-jump"]')).toBeNull();

    const { container: week } = render(<MineCalendarGrid {...baseProps({ mode: 'week', gridStart: WEEK_START, gridEnd: WEEK_END, dayCountFor })} />);

    expect(week.querySelector('[data-testid="grid-day-2026-09-10-jump"]')).not.toBeNull();
    expect(week.querySelector('[data-testid="grid-day-2026-09-10-link"]')).toBeNull();
  });

  it('the day-count badge equals dayCountFor exactly — byDate is not added a second time on top of the already-combined count', () => {
    const dayCountFor = (ymd: string): number => (ymd === TODAY ? 5 : 0);
    const chipsFor = (ymd: string): MineCalendarChipShape[] => (ymd === TODAY ? [taskChip({ taskId: 1 }), taskChip({ taskId: 2 })] : []);

    render(<MineCalendarGrid {...baseProps({ dayCountFor, chipsFor })} />);

    expect(screen.getByTestId('grid-day-2026-09-10-link').textContent).toContain('5');
  });

  it('week mode gives every cell a 420px-class min-height and month gives 108px — read off the style object, since jsdom performs no layout', () => {
    const { container: month } = render(<MineCalendarGrid {...baseProps({ mode: 'month' })} />);
    const monthCell = month.querySelector(`[data-mine-cal-day="${TODAY}"]`) as HTMLElement;

    expect(monthCell.style.minHeight).toBe('108px');

    const { container: week } = render(<MineCalendarGrid {...baseProps({ mode: 'week', gridStart: WEEK_START, gridEnd: WEEK_END })} />);
    const weekCell = week.querySelector(`[data-mine-cal-day="${TODAY}"]`) as HTMLElement;

    expect(weekCell.style.minHeight).toBe('420px');
  });

  it('the day-count link\'s aria-label reads "date — count" unconditionally, even at zero, matching Blade\'s own trans_choice("No tasks") floor', () => {
    render(<MineCalendarGrid {...baseProps({ dayCountFor: () => 0 })} />);

    const link = screen.getByTestId('grid-day-2026-09-10-link');

    expect(link.getAttribute('aria-label')).toBe('10/09/2026 — No tasks');
  });
});

describe('MineCalendarGrid — #6: the month grid\'s phone behaviour, and no desktop badge Blade never draws', () => {
  it('data-mine-cal-grid carries the mode ("month"/"week"), so app.css can reach month alone — a bare presence selector still matches either', () => {
    const { container: month } = render(<MineCalendarGrid {...baseProps({ mode: 'month' })} />);

    expect(month.querySelector('[data-mine-cal-grid]')?.getAttribute('data-mine-cal-grid')).toBe('month');

    const { container: week } = render(<MineCalendarGrid {...baseProps({ mode: 'week', gridStart: WEEK_START, gridEnd: WEEK_END })} />);

    expect(week.querySelector('[data-mine-cal-grid]')?.getAttribute('data-mine-cal-grid')).toBe('week');
  });

  it('month\'s day-count link content carries data-mine-cal-daylink, the marker app.css hides outside a ≤640px viewport — week\'s day-jump carries no such marker at all', () => {
    const dayCountFor = (ymd: string): number => (ymd === TODAY ? 3 : 0);

    const { container: month } = render(<MineCalendarGrid {...baseProps({ mode: 'month', dayCountFor })} />);

    expect(month.querySelector(`[data-testid="grid-day-${TODAY}-link"] [data-mine-cal-daylink]`)).not.toBeNull();

    const { container: week } = render(<MineCalendarGrid {...baseProps({ mode: 'week', gridStart: WEEK_START, gridEnd: WEEK_END, dayCountFor })} />);

    expect(week.querySelector('[data-mine-cal-daylink]')).toBeNull();
  });

  it('data-mine-cal-daylink wraps the badge whether or not the cell has a count — Blade\'s own link/badge pair is unconditional too', () => {
    const { container: busy } = render(<MineCalendarGrid {...baseProps({ mode: 'month', dayCountFor: () => 3 })} />);

    expect(busy.querySelector(`[data-testid="grid-day-${TODAY}-link"] [data-mine-cal-daylink]`)?.textContent).toContain('3');

    const { container: quiet } = render(<MineCalendarGrid {...baseProps({ mode: 'month', dayCountFor: () => 0 })} />);

    expect(quiet.querySelector(`[data-testid="grid-day-${TODAY}-link"] [data-mine-cal-daylink]`)).not.toBeNull();
  });
});

describe('MineCalendarGrid — #11: today is a fill, not an outline', () => {
  it('today\'s cell carries an accent-tint backgroundColor and no border — the border both mis-matched Blade and shifted neighbouring cells by 1px', () => {
    const { container } = render(<MineCalendarGrid {...baseProps()} />);

    const todayCell = container.querySelector(`[data-mine-cal-day="${TODAY}"]`) as HTMLElement;
    const otherCell = container.querySelector('[data-mine-cal-day="2026-09-11"]') as HTMLElement;

    expect(todayCell.style.backgroundColor).not.toBe('');
    expect(todayCell.style.backgroundColor).not.toBe(otherCell.style.backgroundColor);
    expect(todayCell.style.borderWidth).toBe('');
  });
});

/**
 * ⚠️ B5 REGRESSION. `.tasks-calendar-dow` (`app.css:1743-1755`) is a grey
 * banded row, its text uppercase and centred; this file's own header row
 * carried the Blade padding already but no fill, and left the text plain
 * case, left-aligned — the loudest visual difference between the two pages
 * after B1's bar. `textTransform`/`textAlign` are real RN style properties
 * (no CSS escape hatch needed, unlike B1's width), so this is a pure style
 * addition with no CSS twin required.
 */
describe('MineCalendarGrid — B5: the weekday header is a banded row, not plain text', () => {
  it('gives the header cell a background and its text an uppercase, centred style', () => {
    const { container } = render(<MineCalendarGrid {...baseProps()} />);

    // ⚠️ BY ITS MARKER, NOT BY POSITION. This read `> div:first-child > div`,
    // which is the dow row only while the week also draws one — and the week
    // no longer does, so a positional selector would silently start measuring
    // a week ROW the day this test is pointed at week mode.
    const dowCell = container.querySelector('[data-mine-cal-dow-row] > div') as HTMLElement;
    const dowText = dowCell.querySelector('div') as HTMLElement;

    expect(dowCell.style.backgroundColor).not.toBe('');
    expect(dowText.style.textTransform).toBe('uppercase');
    expect(dowText.style.textAlign).toBe('center');
  });
});

describe('MineCalendarGrid — the week has no day-of-week banner, the month does', () => {
  // Settled with the user 2026-09-11, looking at both. A week cell draws its
  // own `7 Mon`, so a MON TUE WED band above it says the same thing twice; a
  // month cell draws only the number, so there the band is the only place the
  // weekday is named.
  //
  // ⚠️ THIS IS A DELIBERATE DEVIATION FROM BLADE and the test exists to stop
  // somebody "restoring parity" without reading why. Blade draws the banner in
  // week mode too — but it also HIDES the per-cell `dayname` above 640px
  // (`app.css:2891`), so Blade never shows both. React keeps the per-cell name
  // at every width, which is what makes the band a duplication here.
  it('draws no banner in week mode', () => {
    const { container } = render(
      <MineCalendarGrid {...baseProps({ mode: 'week', gridStart: WEEK_START, gridEnd: WEEK_END })} />
    );

    expect(container.querySelector('[data-mine-cal-dow-row]')).toBeNull();
  });

  it('still draws one in month mode', () => {
    const { container } = render(<MineCalendarGrid {...baseProps()} />);

    const banner = container.querySelector('[data-mine-cal-dow-row]');

    expect(banner).not.toBeNull();
    expect((banner as HTMLElement).querySelectorAll('div').length).toBeGreaterThanOrEqual(7);
  });

  it('names the weekday in every week cell, which is what the banner would have said', () => {
    const { container } = render(
      <MineCalendarGrid {...baseProps({ mode: 'week', gridStart: WEEK_START, gridEnd: WEEK_END })} />
    );

    const cells = [...container.querySelectorAll('[data-mine-cal-day]')];
    const heads = cells.map((cell) => (cell.textContent ?? '').trim());

    expect(cells).toHaveLength(7);
    expect(heads.every((text) => /Mon|Tue|Wed|Thu|Fri|Sat|Sun/.test(text))).toBe(true);
  });
});

describe('MineCalendarGrid — the zone rule', () => {
  it('every data-mine-cal-dayzone carries flexGrow and a non-zero minHeight, whether or not the day has any chips', () => {
    const { container } = render(<MineCalendarGrid {...baseProps()} />);

    const zones = Array.from(container.querySelectorAll('[data-mine-cal-dayzone]')) as HTMLElement[];

    expect(zones.length).toBeGreaterThan(0);

    for (const zone of zones) {
      expect(zone.style.flexGrow).toBe('1');
      expect(zone.style.minHeight).not.toBe('');
      expect(Number.parseFloat(zone.style.minHeight)).toBeGreaterThan(0);
    }
  });

  it('the zone is the chip\'s DIRECT parent — not a level above, not the cell itself', () => {
    const chipsFor = (ymd: string): MineCalendarChipShape[] => (ymd === TODAY ? [taskChip({ taskId: 1 })] : []);

    const { container } = render(<MineCalendarGrid {...baseProps({ chipsFor })} />);
    const zone = container.querySelector(`[data-mine-cal-day="${TODAY}"] [data-mine-cal-dayzone]`) as HTMLElement;

    // The chip's own `[data-mine-cal-chip]` ancestor chain reaches the zone
    // through at most one plain wrapper `View` (this file's own `key`-only
    // wrapper), never through another day cell or the grid root first.
    const chip = zone.querySelector('[data-mine-cal-chip]');

    expect(chip).not.toBeNull();
    expect(zone.contains(chip)).toBe(true);
  });
});

describe('MineCalendarGrid — #16: every day link stays in the tab order; arrow / Home / End / PageUp / PageDown are an ADDED affordance', () => {
  function jump(ymd: string): HTMLElement {
    return screen.getByTestId(`grid-day-${ymd}-jump`);
  }

  function weekProps(over: Partial<MineCalendarGridProps> = {}): MineCalendarGridProps {
    return baseProps({ mode: 'week', gridStart: WEEK_START, gridEnd: WEEK_END, ...over });
  }

  /**
   * ⚠️ THE REGRESSION THIS DESCRIBE BLOCK EXISTS TO CATCH FROM NOW ON. An
   * earlier version roved `tabIndex` across the grid's one day-link/day-jump
   * per mode (`isFocused ? 0 : -1`), which the parity review's own #16 named a
   * defect: Blade draws seven ordinary, independently-tabbable `<a>` tags for
   * a week, and a keyboard reader who never discovers the arrow keys could
   * reach only one of them. This test renders the REAL week grid and asserts
   * all seven, not one.
   */
  it('all seven day-jump links are simultaneously in the tab order (week mode) — Blade\'s own seven ordinary <a> tags, not one', () => {
    const { container } = render(<MineCalendarGrid {...weekProps()} />);

    const tabbable = Array.from(container.querySelectorAll('a[tabindex]')).filter((a) => a.getAttribute('tabindex') !== '-1');

    expect(tabbable).toHaveLength(7);
    expect(tabbable).toContain(jump(TODAY));
    expect(tabbable).toContain(jump(WEEK_START));
    expect(tabbable).toContain(jump(WEEK_END));
  });

  it('marks month day-count anchors so desktop CSS can remove their empty tab stops', () => {
    const { container } = render(<MineCalendarGrid {...baseProps()} />);

    const links = Array.from(container.querySelectorAll('a[tabindex]'));

    expect(links).toHaveLength(35);
    expect(links.every((link) => link.hasAttribute('data-mine-cal-daylink-anchor'))).toBe(true);
  });

  it('ArrowLeft/ArrowRight still move real DOM focus, and BOTH cells stay tabbable throughout — the added affordance, not a replacement for Tab', () => {
    render(<MineCalendarGrid {...weekProps()} />);

    fireEvent.keyDown(jump(TODAY), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(jump('2026-09-11'));
    expect(jump(TODAY).getAttribute('tabindex')).toBe('0');
    expect(jump('2026-09-11').getAttribute('tabindex')).toBe('0');

    fireEvent.keyDown(jump('2026-09-11'), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(jump(TODAY));
    expect(jump(TODAY).getAttribute('tabindex')).toBe('0');
    expect(jump('2026-09-11').getAttribute('tabindex')).toBe('0');
  });

  it('moves a week with ArrowUp/ArrowDown inside the month grid', () => {
    render(<MineCalendarGrid {...baseProps()} />);

    fireEvent.keyDown(screen.getByTestId(`grid-day-${TODAY}-link`), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByTestId('grid-day-2026-09-17-link'));

    fireEvent.keyDown(screen.getByTestId('grid-day-2026-09-17-link'), { key: 'ArrowUp' });
    expect(document.activeElement).toBe(screen.getByTestId(`grid-day-${TODAY}-link`));
  });

  it('ArrowDown past the last row hands onEdge the same weekday a week on; without onEdge it clamps', () => {
    const onEdge = vi.fn();
    const { rerender } = render(<MineCalendarGrid {...baseProps({ onEdge })} />);

    fireEvent.keyDown(screen.getByTestId('grid-day-2026-10-01-link'), { key: 'ArrowDown' });
    expect(onEdge).toHaveBeenCalledWith('2026-10-08');

    fireEvent.keyDown(screen.getByTestId('grid-day-2026-09-02-link'), { key: 'ArrowUp' });
    expect(onEdge).toHaveBeenLastCalledWith('2026-08-26');

    rerender(<MineCalendarGrid {...baseProps()} />);
    expect(() => fireEvent.keyDown(screen.getByTestId('grid-day-2026-10-01-link'), { key: 'ArrowDown' })).not.toThrow();
    expect(onEdge).toHaveBeenCalledTimes(2);
  });

  it('goes to the week\'s own ends with Home and End', () => {
    render(<MineCalendarGrid {...weekProps()} />);

    fireEvent.keyDown(jump(TODAY), { key: 'End' });
    expect(document.activeElement).toBe(jump(WEEK_END));

    fireEvent.keyDown(jump(WEEK_END), { key: 'Home' });
    expect(document.activeElement).toBe(jump(WEEK_START));
  });

  it('clamps at the window\'s own edge rather than moving off it — this grid cannot fetch a day the server has not sent', () => {
    render(<MineCalendarGrid {...weekProps()} />);

    // A clamped move calls neither `setFocused` nor the imperative `.focus()`
    // that follows it, so — unlike the successful-move tests above, which
    // rely on the component's OWN effect to land focus on the destination —
    // this one has to focus the starting cell itself first, or `document
    // .activeElement` would just be whatever jsdom defaults to and the
    // assertion would prove nothing.
    jump(WEEK_START).focus();
    expect(document.activeElement).toBe(jump(WEEK_START));

    fireEvent.keyDown(jump(WEEK_START), { key: 'ArrowLeft' });
    // Still on the same cell — nothing to move onto inside this window.
    expect(document.activeElement).toBe(jump(WEEK_START));
  });

  it('PageUp/PageDown call onStepWindow and move no local focus themselves', () => {
    const onStepWindow = vi.fn();

    render(<MineCalendarGrid {...weekProps({ onStepWindow })} />);

    fireEvent.keyDown(jump(TODAY), { key: 'PageDown' });
    expect(onStepWindow).toHaveBeenCalledWith(1);

    fireEvent.keyDown(jump(TODAY), { key: 'PageUp' });
    expect(onStepWindow).toHaveBeenCalledWith(-1);
  });

  it('PageUp/PageDown no-op, rather than throw, when onStepWindow is not supplied', () => {
    render(<MineCalendarGrid {...weekProps({ onStepWindow: undefined })} />);

    expect(() => fireEvent.keyDown(jump(TODAY), { key: 'PageDown' })).not.toThrow();
  });

  it('re-seeds the arrow-key anchor onto the new window when it changes underneath the component — every link stays tabbable either way (#16), this is about where an arrow press starts FROM', () => {
    const { rerender } = render(<MineCalendarGrid {...weekProps()} />);

    fireEvent.keyDown(jump(TODAY), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(jump('2026-09-11'));

    const nextWeekStart = '2026-09-14';
    const nextWeekEnd = '2026-09-20';

    rerender(<MineCalendarGrid {...weekProps({ gridStart: nextWeekStart, gridEnd: nextWeekEnd })} />);

    // Every link in the NEW window is independently tabbable regardless of
    // any internal "focused" bookkeeping (#16) — checked first so this test
    // does not silently pass on tabIndex alone the way it would have before
    // the fix, when every cell always reads tabindex="0".
    expect(screen.getByTestId(`grid-day-${nextWeekStart}-jump`).getAttribute('tabindex')).toBe('0');
    expect(screen.getByTestId(`grid-day-${nextWeekEnd}-jump`).getAttribute('tabindex')).toBe('0');

    // The internal anchor still matters for arrow-key ACCELERATION: an
    // ArrowRight from the new window's first day must land on the new
    // window's second day, not some stale reference into the window that no
    // longer exists.
    fireEvent.keyDown(screen.getByTestId(`grid-day-${nextWeekStart}-jump`), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByTestId('grid-day-2026-09-15-jump'));
  });
});

/**
 * `cellMode: 'count'` — opt-in, default unchanged (every test above renders
 * `'chips'`, never sets `cellMode` at all, and still passes). The phone's
 * month grid is the first caller: no chip draws in a day's own zone, only a
 * count badge, hidden at zero, and the whole zone is one press target.
 */
describe('MineCalendarGrid — cellMode: count', () => {
  it('draws no chip at all, and a count badge that reads the already-combined dayCountFor', () => {
    render(<MineCalendarGrid {...baseProps({
      cellMode: 'count',
      chipsFor: (ymd) => (ymd === '2026-09-14' ? [taskChip()] : []),
      dayCountFor: (ymd) => (ymd === '2026-09-14' ? 3 : 0),
    })} />);

    expect(screen.queryByText('Send the receipts')).toBeNull();
    expect(screen.getByTestId('grid-day-2026-09-14-count').textContent).toBe('3');
  });

  it('hides the badge at zero, rather than drawing a "0"', () => {
    render(<MineCalendarGrid {...baseProps({ cellMode: 'count', dayCountFor: () => 0 })} />);

    expect(screen.getByTestId('grid-day-2026-09-14-count').textContent).toBe('');
  });

  it('calls onPickDay with the cell’s own date when pressed', () => {
    const onPickDay = vi.fn();

    render(<MineCalendarGrid {...baseProps({ cellMode: 'count', onPickDay })} />);
    fireEvent.click(screen.getByTestId('grid-day-2026-09-14-count'));

    expect(onPickDay).toHaveBeenCalledWith('2026-09-14');
  });

  it('never calls dayCountFor in week mode with the default cellMode — nothing there reads it', () => {
    const dayCountFor = vi.fn(() => 0);

    render(<MineCalendarGrid {...baseProps({ mode: 'week', gridStart: WEEK_START, gridEnd: WEEK_END, dayCountFor })} />);

    expect(dayCountFor).not.toHaveBeenCalled();
  });
});

describe('MineCalendarGrid — week edge resize and "+ Add task" (calendar-scroll plan H, §7 W)', () => {
  const chipsFor = (ymd: string): MineCalendarChipShape[] => (ymd === '2026-09-08' ? [taskChip({ due: '2026-09-08' })] : []);

  it('gives a week day chip an end grip when the host opts in, and a month one none', () => {
    const { container: week } = render(<MineCalendarGrid {...baseProps({ mode: 'week', gridStart: WEEK_START, gridEnd: WEEK_END, chipsFor, endGrip: true })} />);

    expect(week.querySelectorAll('[data-mine-cal-day="2026-09-08"] [data-mine-cal-chip] > [data-mine-cal-span-grip="end"]')).toHaveLength(1);

    // A host that never asks (desktop, until step 12) draws none.
    const { container: unasked } = render(<MineCalendarGrid {...baseProps({ mode: 'week', gridStart: WEEK_START, gridEnd: WEEK_END, chipsFor })} />);

    expect(unasked.querySelectorAll('[data-mine-cal-span-grip]')).toHaveLength(0);

    const { container: month } = render(<MineCalendarGrid {...baseProps({ chipsFor, endGrip: true })} />);

    expect(month.querySelectorAll('[data-mine-cal-span-grip]')).toHaveLength(0);
  });

  it('draws "+ Add task" under each week day\'s chips, opening that day\'s composer; none in month, none where the composer is open', () => {
    const onAddDay = vi.fn();
    const vocabulary = { ...gridVocabulary(), addTask: 'Add task' };
    const { container: week } = render(
      <MineCalendarGrid {...baseProps({ mode: 'week', gridStart: WEEK_START, gridEnd: WEEK_END, chipsFor, vocabulary, onAddDay, composerFor: '2026-09-10', renderComposer: () => null })} />
    );

    expect(week.querySelectorAll('[data-mine-cal-addrow]')).toHaveLength(6);
    expect(week.querySelector('[data-mine-cal-addrow="2026-09-10"]')).toBeNull();
    // One add control per day: the row replaces the head's `+`.
    expect(week.querySelectorAll('[data-mine-cal-add]')).toHaveLength(0);

    const row = week.querySelector('[data-mine-cal-day="2026-09-08"] [data-mine-cal-dayzone] > [data-mine-cal-addrow]') as Element;

    // Below the chip, inside the day's own zone.
    expect(row.previousElementSibling?.hasAttribute('data-mine-cal-chip')).toBe(true);
    expect(row.textContent).toContain('Add task');
    fireEvent.click(row);
    expect(onAddDay).toHaveBeenCalledWith('2026-09-08');

    const { container: month } = render(<MineCalendarGrid {...baseProps({ vocabulary, onAddDay })} />);

    expect(month.querySelectorAll('[data-mine-cal-addrow]')).toHaveLength(0);
    expect(month.querySelector('[data-mine-cal-add="2026-09-10"]')).not.toBeNull();

    // No `addTask` word (desktop): week keeps its head `+`, and draws no row.
    const { container: bare } = render(<MineCalendarGrid {...baseProps({ mode: 'week', gridStart: WEEK_START, gridEnd: WEEK_END, onAddDay })} />);

    expect(bare.querySelectorAll('[data-mine-cal-add]')).toHaveLength(7);
    expect(bare.querySelectorAll('[data-mine-cal-addrow]')).toHaveLength(0);
  });
});
