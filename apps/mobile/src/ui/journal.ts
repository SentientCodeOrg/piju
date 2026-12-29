/**
 * The daily note on the phone (D1 of dev-docs/2026-10-29-daily-note.md): which note a day opens, what a day with
 * none opens on, and the day's meetings as the header says them.
 *
 * ⚠️ NOTHING IS CREATED BY LOOKING. A day with no note opens `NoteSheet` on a {@link JournalDraft}: the sheet writes
 * nothing until the first change (the web composer's rule), and that one write is a `note.create` with `journal_day`
 * and no folder (the server files it in Journal). Stepping back a week leaves no seven empty notes.
 *
 * ⚠️ THE DEVICE NEVER KNOWS WHICH WORKSPACE IS THE PERSONAL ONE (it is not on the wire). A day is looked up across
 * every workspace, and a new one is made on the DEFAULT workspace's own board (`spaces.is_personal_mine`), as the
 * desktop's `openJournal` does.
 */

import type { Db } from '@piju/core/store/db';
import { defaultWorkspaceOf } from '@piju/core/store/store';
import { canEditBoard } from '@piju/core/view/allNotes';
import type { JournalFacts } from '@piju/core/view/journal';
import { noteTemplates, type NoteCard } from '@piju/core/view/notes';
import { hhmm, minutesOf } from '@piju/core/when/time';
import type { MineCalendarChipShape } from '@piju/ui/components/app/mine/MineCalendarChip';
import { journalStrings } from '@piju/ui/generated/journal';

/** A day with no note yet: the board it will be made on, and the body it opens with (the "Daily" template, else ''). */
export interface JournalDraft { day: string; spaceId: number; body: string }

/** What the `note` route takes. `draft` is present until the first change makes the note, then the route is that note's. */
export type NoteRoute = NoteCard & { canEdit?: boolean; draft?: JournalDraft };

/** The Journal's words (`journal_*`, the shared-UI projection), English when a locale is not listed. */
export const journalWords = (locale: string): Record<string, string> => journalStrings[locale] ?? journalStrings.en;

/**
 * The route for `day`'s note: the reader's own note for that day, in whichever workspace holds it; else a draft on the
 * default workspace's personal board. `null`: this phone has no personal board to make one on (before its first sync).
 */
export async function journalRoute(db: Db, day: string, locale: string): Promise<NoteRoute | null> {
  const home = await defaultWorkspaceOf(db);
  // One per workspace (the server's index is `(tenant_id, created_by, journal_day)`): the OLDEST wins a tie, the rule
  // the server's doors and the desktop follow, so every door of the product opens the same note. A note made on this
  // device and not yet pushed (a negative local id) comes last, or it would win over the server's own.
  const held = await db.get<{ tenant_id: number; space_id: number; id: number; title: string; pinned_at: string | null; updated_at: string | null; folder_id: number | null }>(
    'select tenant_id, space_id, id, title, pinned_at, updated_at, folder_id from notes where journal_day = ? order by id < 0, id limit 1', [day]
  );

  if (held) {
    return {
      tenantId: Number(held.tenant_id), id: Number(held.id), title: held.title, preview: null, pinned: held.pinned_at !== null,
      updatedAt: held.updated_at, folderId: held.folder_id, folderName: null,
      // A viewer's note opens read-only, as the Notes screen opens it.
      canEdit: await canEditBoard(db, Number(held.tenant_id), Number(held.space_id)),
    };
  }

  const board = home && await db.get<{ id: number }>('select id from spaces where tenant_id = ? and is_personal_mine = 1 order by id limit 1', [home.tenantId]);

  if (!home || !board) return null;

  // That workspace's "Daily" template (its localised name, or `daily`), lowest id: the server's `journalTemplate()` rule.
  const names = [journalWords(locale).journal_template_name, 'daily'].map((name) => name.trim().toLowerCase());
  const template = (await noteTemplates(db))
    .filter((one) => one.tenantId === home.tenantId && names.includes(one.name.trim().toLowerCase()))
    .sort((a, b) => a.id - b.id)[0];

  return {
    tenantId: home.tenantId, id: 0, title: day, preview: null, pinned: false, updatedAt: null, folderId: null, folderName: null, canEdit: true,
    draft: { day, spaceId: Number(board.id), body: template?.body ?? '' },
  };
}

/**
 * The day's meetings as a day note's header says them (`JournalFacts['meetings']`), from `useCalendarEvents().chipsFor(day)`,
 * which has already merged the Google and `.ics` feed with the phone's own calendars and dropped THEIR twins. A multi-day
 * event that began earlier is all-day today. A meeting the reader hid is not listed (Home's rule), and ONE MEETING IS
 * ONE ROW however many doors it arrived by (Google and an `.ics`, two phone calendars): `JournalFacts::meetings()`'s key.
 */
// Only the chip is read, so the shape is structural: this file is a route, not a consumer of the device calendars
// (the guard `deviceCalendarGuard.test.ts` counts importers of `deviceEvents` by name).
export function journalMeetings(day: string, events: readonly { chip: MineCalendarChipShape }[]): JournalFacts['meetings'] {
  const seen = new Set<string>();

  return events.flatMap(({ chip }) => {
    const key = `${chip.title.trim().replace(/\s+/g, ' ').toLowerCase()}|${chip.time ?? ''}|${chip.minutes || 60}`;

    if (chip.eventHidden || seen.has(key)) return [];
    seen.add(key);

    const start = (chip.start ?? day) === day ? minutesOf(chip.time) : null;

    return [{ title: chip.title, start: start === null ? null : hhmm(start), end: start === null || !chip.minutes ? null : hhmm(start + chip.minutes) }];
  });
}
