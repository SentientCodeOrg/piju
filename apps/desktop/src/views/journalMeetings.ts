import type { JournalFacts } from '@piju/core/view/journal';
import type { FeedChip } from '@piju/core/wire/calendarFeed';
import { hhmm, minutesOf } from '@piju/core/when/time';
import { titleOf, type LocalEvent } from '../chrome/localEvents';

/**
 * The day's meetings as a day note's header says them (`JournalFacts::meetings()`): the month cache's Google and
 * `.ics` chips plus the Mac's own calendars, ONE ROW PER MEETING (the same event arrives through two doors, so the key
 * is `dedupeEvents()`'s), a multi-day event that began earlier all-day, in start order.
 */
export function journalMeetings(day: string, chips: readonly FeedChip[], local: readonly LocalEvent[]): JournalFacts['meetings'] {
  const seen = new Set<string>();
  const out: JournalFacts['meetings'] = [];
  const events = [
    ...chips.map(chip => ({ title: chip.title, start: chip.start, time: chip.time, minutes: chip.minutes, hidden: chip.event_hidden === true })),
    ...local.map(event => ({ title: titleOf(event), start: event.start, time: event.time, minutes: event.minutes, hidden: false })),
  ];

  for (const event of events) {
    const key = `${event.title.trim().replace(/\s+/g, ' ').toLowerCase()}|${event.time ?? ''}|${event.minutes || 60}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // A muted event is not a meeting of the day (`HomeScreen::meetingsLeft()` drops it after the same dedupe).
    if (event.hidden) continue;
    const start = (event.start ?? day) === day ? minutesOf(event.time) : null;
    out.push({ title: event.title, start: start === null ? null : hhmm(start), end: start === null || !event.minutes ? null : hhmm(start + event.minutes) });
  }

  return out.sort((a, b) => (a.start ?? '').localeCompare(b.start ?? '') || a.title.localeCompare(b.title));
}
