/**
 * The facts above a day note (D1 of dev-docs/2026-10-29-daily-note.md): what a
 * day held, read from this device's store, never stored on the note. The twin of
 * `App\Services\JournalFacts::forDay()`.
 *
 * ⚠️ {@link JournalFacts} IS THE CONTRACT. `JournalFacts.php`'s docblock mirrors
 * it key for key (camel case on purpose) and a PHP test asserts the keys; the
 * facts never cross the API, so no wire fixture holds the two together.
 *
 * ⚠️ WHAT THE DEVICE CANNOT KNOW IS LEFT OUT, NEVER DRAWN EMPTY. The store holds
 * a priority from two days back, habit codes for the feed's 42-day window and the
 * completed tasks its retention kept, so a far-past day reads thinner than on the
 * web (plan Q9). A habit window that misses the day returns no habits at all.
 */

import type { Db } from '../store/db';
import { habitsEnabled, storedHabits, storedMe } from '../store/store';
import { DAY_PATTERN, addDays, daysBetween } from '../when/day';
import { APPROVAL } from './cards';
import { codeOn, meets } from './habits';
import { mineWhere } from './mine';
import { block, blockSelect, type StoredBlock } from './plan';

/** Every list stops here, and every title is cut: `JournalFacts::CAP` and `::TITLE`. */
const CAP = 50;
const TITLE = 160;

/** How far back the feed's habit codes reach, `habits.ts`'s `MONTH_SPAN_DAYS`. */
const HABIT_WINDOW = 42;

export interface JournalFacts {
  /** `Y-m-d`. */
  day: string;
  /** The reader's sentence for the day; `taskId` and `done` are null together when the linked task is not on this device. */
  priority: { title: string; taskId: number | null; done: boolean | null } | null;
  /** The plate's tasks due on the day, done ones too. */
  due: { id: number; title: string; done: boolean; url: string }[];
  /** The plate's tasks finished in the day's local hours and not already in `due`. */
  done: { id: number; title: string; url: string }[];
  /** The habits expected that day, one state each. Empty for a future day, or a day the stored codes do not cover. */
  habits: { id: number; name: string; state: 'kept' | 'missed' | 'skipped' }[];
  /** Booked blocks, `HH:MM` both ends, in start order. */
  blocks: { title: string; start: string; end: string; taskId: number | null }[];
  /** Calendar events the host read (`readCalendarFeed`, the OS calendars); passed through, capped. */
  meetings: { title: string; start: string | null; end: string | null }[];
}

const cut = (title: string): string => {
  const letters = Array.from(title);

  return letters.length <= TITLE ? title : letters.slice(0, TITLE).join('').trimEnd();
};

const clock = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** The device's own midnight of a `Y-m-d`, as an instant, `homeDoneThisWeek`'s idiom. */
function localMidnight(day: string): number {
  const [year, month, date] = (DAY_PATTERN.exec(day) as RegExpExecArray).slice(1).map(Number);

  return new Date(year, month - 1, date).getTime();
}

/**
 * @param today The reader's day, for the habits' future cut.
 * @param meetings The day's meetings, already de-duplicated by the host (it owns the calendar reads).
 */
export async function journalFacts(
  db: Db,
  day: string,
  { today, meetings }: { today: string; meetings: JournalFacts['meetings'] }
): Promise<JournalFacts> {
  const [due, done] = await tasksOn(db, day, today);

  return {
    day,
    priority: await priorityOn(db, day),
    due,
    done,
    habits: await habitsOn(db, day, today),
    blocks: await blocksOn(db, day),
    meetings: meetings.slice(0, CAP).map((one) => ({ ...one, title: cut(one.title) })),
  };
}

async function priorityOn(db: Db, day: string): Promise<JournalFacts['priority']> {
  const row = await db.get<{ title: string; task_id: number | null; task_tenant_id: number | null }>(
    'select title, task_id, task_tenant_id from day_priorities where day = ?', [day]
  );

  if (row == null) {
    return null;
  }

  const task = row.task_id == null || row.task_tenant_id == null
    ? undefined
    : await db.get<{ completed_at: string | null }>(
      'select completed_at from tasks where tenant_id = ? and id = ?', [row.task_tenant_id, row.task_id]
    );

  return {
    title: cut(row.title),
    taskId: task == null ? null : Number(row.task_id),
    done: task == null ? null : task.completed_at !== null,
  };
}

/**
 * `[due, done]` over the plate (`mineWhere(me, 'all')`): listed on a personal board, or assigned to the reader.
 *
 * ⚠️ HELD TASKS (`'show'`) STAY: a day's record lists every task due that day, snoozed or parked now or not.
 */
async function tasksOn(db: Db, day: string, today: string): Promise<[JournalFacts['due'], JournalFacts['done']]> {
  const plate = mineWhere((await storedMe(db))?.id ?? null, 'all', today, 'show');
  const notApproval = `(t.type is null or t.type != '${APPROVAL}')`;
  const url = (id: number): string => `/t/${id}`;

  const dueRows = await db.all<{ tenant_id: number; id: number; title: string; completed_at: string | null }>(
    `select t.tenant_id, t.id, t.title, t.completed_at from tasks t
      where ${plate.sql} and t.due_date = ? and ${notApproval}
      order by t.due_time is null, t.due_time, t.id limit ${CAP}`,
    [...plate.params, day]
  );
  const due = dueRows.map((row) => ({ id: Number(row.id), title: cut(row.title), done: row.completed_at !== null, url: url(Number(row.id)) }));

  // ⚠️ COMPARED AS INSTANTS, NEVER AS STRINGS: `completed_at` is the server's timestamptz or a locally written
  // stamp, two spellings of one instant. The SQL only narrows to the days either side of the local one.
  const from = localMidnight(day);
  const until = localMidnight(addDays(day, 1));
  const doneRows = await db.all<{ tenant_id: number; id: number; title: string; completed_at: string; due_date: string | null }>(
    `select t.tenant_id, t.id, t.title, t.completed_at, t.due_date from tasks t
      where ${plate.sql} and ${notApproval} and t.completed_at >= ? and t.completed_at < ?
      order by t.completed_at, t.id`,
    [...plate.params, addDays(day, -1), addDays(day, 2)]
  );
  const done = doneRows
    .filter((row) => {
      const at = Date.parse(row.completed_at);

      return at >= from && at < until && row.due_date !== day;
    })
    .slice(0, CAP)
    .map((row) => ({ id: Number(row.id), title: cut(row.title), url: url(Number(row.id)) }));

  return [due, done];
}

async function habitsOn(db: Db, day: string, today: string): Promise<JournalFacts['habits']> {
  if (day > today || !(await habitsEnabled(db))) {
    return [];
  }

  const habits = (await storedHabits(db)).filter((habit) => habit.archived !== true);

  // ⚠️ ONE HABIT THE CODES DO NOT COVER MAKES THE SECTION UNKNOWABLE, so it is left out whole.
  if (habits.some((habit) => { const index = daysBetween(habit.from, day); return index < 0 || index > HABIT_WINDOW; })) {
    return [];
  }

  return habits.flatMap((habit) => {
    const code = codeOn(habit, day);

    if (code === null) {
      return [];
    }

    return [{
      id: Number(habit.id),
      name: cut(habit.title),
      state: code === -1 ? 'skipped' as const : meets(habit.goal ?? null, Math.max(code, 0)) ? 'kept' as const : 'missed' as const,
    }];
  }).slice(0, CAP);
}

async function blocksOn(db: Db, day: string): Promise<JournalFacts['blocks']> {
  const rows = await db.all<StoredBlock>(`${blockSelect} where block_date = ? order by b.start_time, b.id limit ${CAP}`, [day]);

  return rows.map(block).map((one) => ({
    title: cut(one.title ?? one.taskTitle ?? ''),
    start: clock(one.start),
    // `DayAgenda::lengthOf()`: five minutes at least, and never past 23:59.
    end: clock(Math.min(one.start + Math.max(5, one.minutes), 1439)),
    taskId: one.taskId,
  }));
}

/**
 * `Thursday 29 October`, `Formatter::longDay`'s: no year (the ISO title carries
 * it), English day-first as the rest of the product writes it.
 */
export function journalLongDate(day: string, locale: string): string {
  const [year, month, date] = (DAY_PATTERN.exec(day) as RegExpExecArray).slice(1).map(Number);

  // UTC on both sides: the day is a date with no zone, and a local-midnight instant can fall on its neighbour.
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, date)));
}
