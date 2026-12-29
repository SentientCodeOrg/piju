/**
 * `ScheduleCalendar` — the month grid, and the keyboard is the point of it.
 *
 * Six behaviours are asserted here and every one of them is a census item:
 * ←/→ a day, ↑/↓ a week, Home/End the week's ends, PageUp/PageDown a month
 * (§16.11c); arrowing off the grid steps the month and KEEPS the focus
 * (§16.11d); and one cell in the tab order, not forty-two (§16.11c's own
 * warning, and `schedule-calendar.blade.php:50-52`'s).
 *
 * ⚠️ IT STAYS HERE THOUGH THE COMPONENT MOVED. Batch 3 of
 * `dev-docs/2026-09-21-web-components-on-the-phone.md` moved
 * `ScheduleCalendar` into `packages/ui`; this suite drives it through the
 * re-export at the old path, unchanged, which is what says the WEB is
 * unchanged by the move. The keyboard it asserts is web-only by construction
 * now (`Platform.OS`), so this is also the only place it is exercised.
 *
 * ⚠️ THE ARITHMETIC IS NOT UNDER TEST HERE AND MUST NOT BE. `monthGrid`,
 * `focusCell` and `shiftYmd` are the shared calculator's, pinned by
 * `web/schedule/__tests__/picker.test.ts`; what these assert is what the
 * component DID with the answers — which cell holds the tab stop, where the
 * focus went, and which month the heading names.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ScheduleCalendar, type ScheduleCalendarProps } from '@piju/ui/components/app/schedule/ScheduleCalendar';
import { TODAY, fakeCalc } from './calc';

function props(over: Partial<ScheduleCalendarProps> = {}): ScheduleCalendarProps {
  return {
    which: 'due',
    calc: fakeCalc(),
    chosen: null,
    paired: null,
    today: TODAY,
    labels: { previousMonth: 'Previous month', thisMonth: 'This month', nextMonth: 'Next month' },
    glyphs: { previousMonth: '<', thisMonth: 'o', nextMonth: '>' },
    onPick: vi.fn(),
    ...over,
  };
}

function cell(ymd: string): HTMLElement {
  return screen.getByTestId(`schedule-cal-due-day-${ymd}`);
}

function tabStops(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('[role="gridcell"][tabindex="0"]')).map(
    (node) => node.getAttribute('aria-label') ?? ''
  );
}

describe('ScheduleCalendar', () => {
  it('draws forty-two cells in six rows, Monday first', () => {
    const { container } = render(<ScheduleCalendar {...props()} />);

    expect(container.querySelectorAll('[role="gridcell"]')).toHaveLength(42);
    expect(container.querySelectorAll('[role="row"]')).toHaveLength(6);
    expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe('2026-09');
  });

  /**
   * ⚠️ UIkit's TOOLTIP, NOT THE BROWSER'S. All three nav buttons carry
   * `uk-tooltip` beside their `aria-label` in the partial —
   * `schedule-calendar.blade.php:27-31`, `:35-39`, `:41-45` — the product's
   * own rule for an icon-only control (`task-drawer.js:4233-4237`). The port
   * wrote a native `title`, which is a different bubble in a different place.
   */
  it('gives all three month buttons a data-tip and no native title', () => {
    render(<ScheduleCalendar {...props()} />);

    for (const [test, said] of [
      ['schedule-cal-due-prev', 'Previous month'],
      ['schedule-cal-due-jump', 'This month'],
      ['schedule-cal-due-next', 'Next month'],
    ] as const) {
      const button = screen.getByTestId(test);

      expect(button.getAttribute('data-tip')).toBe(said);
      expect(button.getAttribute('title')).toBeNull();
      expect(button.getAttribute('aria-label')).toBe(said);
    }
  });

  it('puts exactly one cell in the tab order, and it is today when nothing is chosen', () => {
    const { container } = render(<ScheduleCalendar {...props()} />);

    expect(tabStops(container)).toEqual([TODAY]);
  });

  it('puts the tab stop on the chosen day when there is one', () => {
    const { container } = render(<ScheduleCalendar {...props({ chosen: '2026-09-24' })} />);

    expect(tabStops(container)).toEqual(['2026-09-24']);
  });

  it('moves a day with the arrows and keeps one tab stop', () => {
    const { container } = render(<ScheduleCalendar {...props()} />);

    fireEvent.keyDown(cell(TODAY), { key: 'ArrowRight' });

    expect(tabStops(container)).toEqual(['2026-09-08']);
    expect(document.activeElement).toBe(cell('2026-09-08'));

    fireEvent.keyDown(cell('2026-09-08'), { key: 'ArrowLeft' });

    expect(tabStops(container)).toEqual([TODAY]);
    expect(document.activeElement).toBe(cell(TODAY));
  });

  it('moves a week with ↑ and ↓', () => {
    render(<ScheduleCalendar {...props()} />);

    fireEvent.keyDown(cell(TODAY), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(cell('2026-09-14'));

    fireEvent.keyDown(cell('2026-09-14'), { key: 'ArrowUp' });
    expect(document.activeElement).toBe(cell(TODAY));
  });

  it('goes to the week’s ends with Home and End', () => {
    // 2026-09-10 is a Thursday; its week runs Monday the 7th to Sunday the 13th.
    render(<ScheduleCalendar {...props({ chosen: '2026-09-10' })} />);

    fireEvent.keyDown(cell('2026-09-10'), { key: 'End' });
    expect(document.activeElement).toBe(cell('2026-09-13'));

    fireEvent.keyDown(cell('2026-09-13'), { key: 'Home' });
    expect(document.activeElement).toBe(cell('2026-09-07'));
  });

  it('steps a month with PageUp and PageDown, and takes the focus with it', () => {
    render(<ScheduleCalendar {...props()} />);

    fireEvent.keyDown(cell(TODAY), { key: 'PageDown' });

    expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe('2026-10');
    // The focused cell has to come with the month, or the roving tab stop stays
    // on a day that is no longer drawn and nothing has focus.
    expect(document.activeElement?.getAttribute('aria-label')).toBe('2026-10-01');

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'PageUp' });

    expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe('2026-09');
  });

  /**
   * ⚠️ A PRESS IS NOT A KEY. `web/schedule/picker.ts:3291`'s `stepMonth()`
   * repaints and focuses nothing; only `onKeydown()` moves the focus. This
   * component bumped its refocus counter inside `stepMonth()` instead, so the
   * three nav BUTTONS threw the focus onto a day cell — against the rule its
   * own `nudge` docblock states, and, once the phone mounted this grid, onto
   * a VoiceOver cursor sitting on "Next month". Found by batch 3's
   * adversarial review.
   */
  it('leaves the focus on the nav button it was pressed on', () => {
    render(<ScheduleCalendar {...props()} />);

    const next = screen.getByTestId('schedule-cal-due-next');

    next.focus();
    fireEvent.click(next);

    expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe('2026-10');
    expect(document.activeElement).toBe(next);
  });

  /**
   * §16.11d. September 2026's grid runs 31 August to 11 October; arrowing right
   * off its last cell is a day the month on screen does not draw, and the
   * vanilla's rule is that the month follows the focus rather than the focus
   * stopping dead.
   */
  it('steps the month when the focus walks off the grid, and keeps the focus', () => {
    render(<ScheduleCalendar {...props({ chosen: '2026-10-11' })} />);

    expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe('2026-10');

    fireEvent.keyDown(cell('2026-10-11'), { key: 'ArrowLeft' });

    // 10 October is drawn inside October's own grid, so the month does not move.
    expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe('2026-10');

    fireEvent.keyDown(cell('2026-10-10'), { key: 'ArrowUp' });
    fireEvent.keyDown(cell('2026-10-03'), { key: 'ArrowUp' });
    fireEvent.keyDown(cell('2026-09-26'), { key: 'ArrowUp' });
    fireEvent.keyDown(cell('2026-09-19'), { key: 'ArrowUp' });
    fireEvent.keyDown(cell('2026-09-12'), { key: 'ArrowUp' });
    fireEvent.keyDown(cell('2026-09-05'), { key: 'ArrowUp' });

    // 29 August is off the top of October's grid: the month steps to hold it,
    // and the focus is on the day that was landed on rather than on nothing.
    expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe('2026-08');
    expect(document.activeElement).toBe(cell('2026-08-29'));
  });

  it('ignores a key it does not own', () => {
    render(<ScheduleCalendar {...props()} />);

    const before = screen.getByTestId('schedule-cal-due-month').textContent;

    fireEvent.keyDown(cell(TODAY), { key: 'a' });

    expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe(before);
  });

  it('reports a press as the day it is, and never as a date to be parsed', () => {
    const onPick = vi.fn();

    render(<ScheduleCalendar {...props({ onPick })} />);

    fireEvent.click(cell('2026-09-23'));

    expect(onPick).toHaveBeenCalledWith('2026-09-23');
  });

  it('steps the month with its two nav buttons and comes home with the third', () => {
    render(<ScheduleCalendar {...props({ chosen: '2026-12-02' })} />);

    expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe('2026-12');

    fireEvent.click(screen.getByTestId('schedule-cal-due-next'));
    expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe('2027-01');

    fireEvent.click(screen.getByTestId('schedule-cal-due-prev'));
    expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe('2026-12');

    fireEvent.click(screen.getByTestId('schedule-cal-due-jump'));
    expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe('2026-09');
  });

  /**
   * `seedMonth()` returns early when the month is already known, which is why a
   * pick leaves the reader where they were — and why `applyQuick()` has to null
   * it by hand. `resetToken` is that null.
   */
  it('stays where the reader put it until the reset token moves', () => {
    const { rerender } = render(<ScheduleCalendar {...props({ chosen: null, resetToken: 0 })} />);

    fireEvent.click(screen.getByTestId('schedule-cal-due-next'));
    expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe('2026-10');

    rerender(<ScheduleCalendar {...props({ chosen: '2026-11-04', resetToken: 0 })} />);
    expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe('2026-10');

    rerender(<ScheduleCalendar {...props({ chosen: '2026-11-04', resetToken: 1 })} />);
    expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe('2026-11');
  });

  it('marks the chosen day selected and today as current', () => {
    const { container } = render(<ScheduleCalendar {...props({ chosen: '2026-09-24' })} />);

    expect(cell('2026-09-24').getAttribute('aria-selected')).toBe('true');
    expect(cell(TODAY).getAttribute('aria-current')).toBe('date');
    expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(1);
  });
});
