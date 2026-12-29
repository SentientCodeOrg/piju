import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { CalendarStrip } from '../../../../../resources/js/web/app/mine/calendarPages';
import { calendarFromHref, calendarHref, desktopCalendarPage, useDesktopCalendarPages } from '../useDesktopCalendarPages';
import type { CalendarWindow } from '../mineCalendarPlan';

function Strip() {
  const [window, setWindow] = useState<CalendarWindow>({ mode: 'week', anchor: '2026-09-21' });
  const pages = useDesktopCalendarPages(window, 1, 'mine', setWindow);
  return <><output>{calendarHref(window)}</output><CalendarStrip>{pages.pages.map(page =>
    <div key={page.key} data-mine-cal-page={page.key} style={{ height: 500 }}>{page.key}</div>
  )}</CalendarStrip><button onClick={() => pages.navigate({ mode: 'week', anchor: '2026-09-28' })}>Next</button></>;
}

const originalScrollTo = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollTo');
afterEach(() => {
  cleanup();
  vi.restoreAllMocks(); document.body.className = '';
  if (originalScrollTo) Object.defineProperty(HTMLElement.prototype, 'scrollTo', originalScrollTo);
  else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollTo;
});

it('builds local windows and round-trips their hrefs using the reader week start', () => {
  expect(calendarFromHref('#cal:week:2026-09-23', 7)).toEqual({ mode: 'week', anchor: '2026-09-20' });
  const days = { mode: 'days' as const, anchor: '2026-09-28', span: 7 };
  expect(calendarFromHref(calendarHref(days))).toEqual(days);
  expect(desktopCalendarPage(days, 1).calendar).toMatchObject({ gridStart: '2026-09-28', gridEnd: '2026-10-04' });
  expect(calendarFromHref('/foreign')).toBeNull();
});

it('loads five local week panes, holds the anchor after prepending, and settles navigation into the route', async () => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const strip = document.querySelector<HTMLElement>('[data-mine-cal-strip]');
    const nodes = [...document.querySelectorAll('[data-mine-cal-page]')];
    const index = nodes.indexOf(this);
    const left = index < 0 ? 0 : index * 600 - (strip?.scrollLeft ?? 0);
    return { top: 0, bottom: 500, height: 500, left, right: left + 600, width: 600, x: left, y: 0, toJSON: () => null } as DOMRect;
  });
  const scrollTo = vi.fn(function (this: HTMLElement, options: ScrollToOptions) {
    this.scrollLeft = options.left ?? 0;
    this.dispatchEvent(new Event('scroll'));
    this.dispatchEvent(new Event('scrollend'));
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: scrollTo });
  render(<Strip />);
  await waitFor(() => expect(document.querySelectorAll('[data-mine-cal-page]')).toHaveLength(5), { timeout: 3500 });
  const strip = document.querySelector<HTMLElement>('[data-mine-cal-strip]')!;
  expect(screen.getByRole('status').textContent).toBe('#cal:week:2026-09-21');
  expect(strip.scrollLeft).toBe(1200);
  fireEvent.click(screen.getByText('Next'));
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('#cal:week:2026-09-28'));
  expect(scrollTo).toHaveBeenCalledWith({ left: 1800, behavior: 'smooth' });
  document.body.classList.add('tasks-dragging');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 350)); });
  expect(document.querySelectorAll('[data-mine-cal-page]')).toHaveLength(5);
});
