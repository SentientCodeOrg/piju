/**
 * The Today card's "Next: … / 2 h free after 14:00" line, ticked each minute.
 * `todayGlance()` does the sums in core; this only says them in the reader's
 * words and keeps the minute fresh — web and desktop share it.
 *
 * ⚠️ THE MINUTE TICK STOPS WHILE THE TAB IS HIDDEN and recomputes the moment it
 * is shown again: a backgrounded page that wakes a timer every minute is a
 * battery bill for a line nobody is reading.
 */

import { useEffect, useRef, useState } from 'react';

import { todayGlance, type GlanceRow } from '@piju/core/view/todayGlance';
import { clockLabel } from '@piju/core/when/format';
import { t } from '../../t';
import { format as timeAmount } from '../../timeAmount';

export interface GlanceLines {
  next: string | null;
  free: string | null;
}

export function glanceLines(rows: GlanceRow[], now: number, hours: { start: string; end: string }, clock: '24h' | '12h' = '24h'): GlanceLines {
  const glance = todayGlance(rows, now, hours);
  const next = glance.next === null
    ? null
    : glance.next.running
      ? t('home_today_next_now', { title: glance.next.title })
      : t('home_today_next', { title: glance.next.title, time: timeAmount(glance.next.inMinutes) });
  const free = [
    glance.freeMinutes > 0 && glance.freeFrom !== null
      ? t('home_today_free', { free: timeAmount(glance.freeMinutes), from: clockLabel(glance.freeFrom, clock) })
      : null,
    glance.plannedMinutes > 0 ? t('home_today_planned', { planned: timeAmount(glance.plannedMinutes) }) : null,
  ].filter((part): part is string => part !== null).join(' · ');

  return { next, free: free === '' ? null : free };
}

/** Minutes since midnight in `zone` (the reader's), else on this device's own clock. */
export function minutesIn(zone: string | null | undefined, at: Date = new Date()): number {
  if (zone) {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
      const of = (type: string) => Number(parts.find(part => part.type === type)?.value);
      const minutes = of('hour') * 60 + of('minute');

      if (Number.isFinite(minutes)) return minutes;
    } catch {
      // An unknown zone name: the device's own clock is the next best answer.
    }
  }

  return at.getHours() * 60 + at.getMinutes();
}

/** `read()` re-run on every minute boundary; paused while the document is hidden, re-read on return. */
export function useMinuteNow(read: () => number): number {
  const [now, setNow] = useState(read);
  const reading = useRef(read);

  reading.current = read;

  useEffect(() => {
    let timer: number | undefined;

    function arm(): void {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setNow(reading.current());
        arm();
      }, 60000 - (Date.now() % 60000));
    }

    function onVisibility(): void {
      if (document.visibilityState === 'hidden') {
        window.clearTimeout(timer);
        timer = undefined;

        return;
      }

      setNow(reading.current());
      arm();
    }

    if (document.visibilityState !== 'hidden') arm();
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return now;
}
