import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CalendarMonthOverflow } from '../CalendarMonthOverflow';

afterEach(() => vi.restoreAllMocks());

it('counts clipped chips and span continuations, then opens only that day for scrolling', async () => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const expanded = this.closest('[data-month-expanded]');
    const top = Number(this.getAttribute('data-top') ?? 0);
    const height = this.matches('[data-mine-cal-dayzone], [data-mine-cal-spanlane]') ? expanded ? 200 : 40 : 20;
    return { top, bottom: top + height, height, left: 0, right: 100, width: 100, x: 0, y: top, toJSON: () => null };
  });
  render(<><div id="tasks-mine-calendar-scope"><div data-mine-cal-grid="month">
    <div data-mine-cal-day="2026-09-27" data-testid="day">
      <div data-mine-cal-spanlane=""><div aria-hidden="true" data-top="0" /><div data-mine-cal-span-continues="" data-top="45">Long task</div></div>
      <div data-mine-cal-dayzone=""><div data-mine-cal-chip="" data-top="0">First</div><div data-mine-cal-chip="" data-top="30">Second</div><div data-mine-cal-chip="" data-top="60">Third</div></div>
    </div>
    <div data-mine-cal-day="2026-09-28"><div data-mine-cal-dayzone=""><div data-mine-cal-chip="">Other day</div></div></div>
  </div></div><CalendarMonthOverflow /></>);
  const more = await screen.findByText('+3');
  expect(screen.getByText('Second').hasAttribute('data-month-overflow-hidden')).toBe(true);
  fireEvent.click(more);
  await waitFor(() => expect(screen.queryByText('+3')).toBeNull());
  expect(screen.getByTestId('day').hasAttribute('data-month-expanded')).toBe(true);
  expect(screen.getByText('Third').hasAttribute('data-month-overflow-hidden')).toBe(false);
  expect(screen.getByText('Other day').closest('[data-month-expanded]')).toBeNull();
  fireEvent.keyDown(screen.getByTestId('day'), { key: 'Escape' });
  expect(await screen.findByText('+3')).toBeTruthy();
});
