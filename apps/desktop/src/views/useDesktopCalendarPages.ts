import { useEffect, useMemo, useState } from 'react';
import { calendarWindowKey, useCalendarPages, type CalendarPageData } from '../../../../resources/js/web/app/mine/calendarPages';
import { windowFor } from '@piju/core/sync/sync';
import { calendarRange, calendarStep, calendarWindowAt, DEFAULT_SPAN, type CalendarWindow } from './mineCalendarPlan';

export const calendarHref = (window: CalendarWindow): string => `#cal:${window.mode}:${window.anchor}${window.mode === 'days' ? `:${window.span}` : ''}`;
export function calendarFromHref(href: string, first: 1 | 6 | 7 = 1): CalendarWindow | null {
  const [, mode, anchor, span] = /^#cal:(year|month|week|days|day|schedule):(\d{4}-\d{2}-\d{2})(?::(\d+))?$/.exec(href) ?? [];
  return mode ? calendarWindowAt(mode as CalendarWindow['mode'], anchor, span === undefined ? undefined : Number(span), first) : null;
}

/** The Agenda list ends where the device's sync window does (D11): no row lies beyond it, so no page either. Other modes always step. */
export function scheduleCanStep(window: CalendarWindow, direction: -1 | 1, today: string): boolean {
  if (window.mode !== 'schedule') return true;
  const { calendarFrom, calendarTo } = windowFor(today);
  const month = calendarStep(window, direction).anchor.slice(0, 7);
  return month >= calendarFrom.slice(0, 7) && month <= calendarTo.slice(0, 7);
}

export function desktopCalendarPage(window: CalendarWindow, first: 1 | 6 | 7): CalendarPageData {
  const range = calendarRange(window, first);
  return { calendar: { ...window, gridStart: range.from, gridEnd: range.to, span: window.span ?? DEFAULT_SPAN, firstDay: first % 7, now: null } };
}

/** The web store owns anchoring, caps and drag freezes; local windows need no transport. */
export function useDesktopCalendarPages(window: CalendarWindow, first: 1 | 6 | 7, scope: string, onWindow: (window: CalendarWindow) => void, today?: string) {
  const resetKey = `${scope}:${first}:${window.mode}:${window.span ?? DEFAULT_SPAN}`;
  const seed = useMemo(() => desktopCalendarPage(window, first), [window.mode, window.anchor, window.span, first, resetKey]);
  const [measured, setMeasured] = useState(false);
  useEffect(() => { const box = document.querySelector('[data-mine-cal-page]')?.getBoundingClientRect(); setMeasured(!!box && box.width > 0 && box.height > 0); }, [resetKey]);
  const store = useCalendarPages({
    seed, seedHref: calendarHref(window), resetKey, enabled: measured,
    strip: measured && ['week', 'days', 'day'].includes(window.mode),
    step: async (page, direction) => {
      const shown = page.props.calendar;
      const next = direction === 0 ? shown : calendarStep(shown, direction);
      return { href: calendarHref(next), props: desktopCalendarPage(next, first) };
    },
    canStep: (page, direction) => today === undefined || scheduleCanStep(page.props.calendar, direction, today),
    onVisibleHref: href => { const next = calendarFromHref(href, first); if (next) onWindow(next); },
  });
  function navigate(next: CalendarWindow): void {
    const key = calendarWindowKey(desktopCalendarPage(next, first).calendar);
    if (measured && store.pages.some(page => page.key === key)) store.scrollToPage(key);
    else onWindow(next);
  }
  return { ...store, navigate };
}
