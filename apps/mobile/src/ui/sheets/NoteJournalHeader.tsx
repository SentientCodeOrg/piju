/**
 * The facts above a day note on the phone (D1 of dev-docs/2026-10-29-daily-note.md): Tier A's `JournalHeader`, fed from
 * THIS DEVICE'S store, so it draws offline. Its own component so an ordinary note never reads a calendar: `NoteSheet`
 * mounts it only for a note that has a `journal_day`.
 *
 * ⚠️ THE MEETINGS ARE THE HOST'S TO READ (`journalFacts`' docblock): the Google and `.ics` feed's cache and the phone's
 * own calendars, one day of them, through the same `useCalendarEvents` the Agenda and Home use.
 *
 * ⚠️ THE ARROWS OPEN THE NEIGHBOUR DAY'S NOTE, OR ITS DRAFT: they push another note sheet (backlinks do the same), and a
 * day that has no note yet writes nothing until the reader changes something there.
 */

import React from 'react';
import { JournalHeader } from '@piju/ui/components/app/JournalHeader';
import { journalFacts, journalLongDate } from '@piju/core/view/journal';
import { addDays } from '@piju/core/when/day';

import { journalMeetings, journalWords } from '../journal';
import { openHref } from '../openHref';
import { useCalendarEvents } from '../screens/calendarEvents';
import { SharedTokens } from '../SharedTokens';
import { useApp, useView } from '../state';
import { useDeviceEvents } from '../useDeviceEvents';

export function NoteJournalHeader({ day, onOpenJournal }: { day: string; onOpenJournal: (day: string) => void }): React.ReactElement | null {
  const app = useApp();
  const words = journalWords(app.locale);
  const device = useDeviceEvents(day);
  const meetings = journalMeetings(day, useCalendarEvents(device, day, day).chipsFor(day));
  // Re-read when the store changes (`useView`'s revision) and when a calendar read lands.
  const facts = useView((held) => journalFacts(held.db, day, { today: held.today, meetings }), [day, JSON.stringify(meetings)]);

  if (facts === null) return null;

  return (
    <SharedTokens>
      <JournalHeader
        testID="note-sheet-journal"
        longDate={journalLongDate(day, app.locale)}
        prev={{ label: words.journal_prev_day, onPress: () => onOpenJournal(addDays(day, -1)) }}
        next={{ label: words.journal_next_day, onPress: () => onOpenJournal(addDays(day, 1)) }}
        facts={facts}
        labels={{
          priority: words.journal_priority, due: words.journal_due, done: words.journal_done, habits: words.journal_habits,
          dayPlan: words.journal_day_plan, emptyPast: words.journal_empty_past, emptyFuture: words.journal_empty_future,
          kept: words.journal_state_kept, missed: words.journal_state_missed, skipped: words.journal_state_skipped,
        }}
        past={day < app.today}
        clock={app.clockFormat}
        // Ids are global and the tenant comes off the row; `openHref` opens a task this phone holds as a drawer.
        onOpenTask={(_id, url) => openHref(url, app.serverUrl, app.db)}
      />
    </SharedTokens>
  );
}
