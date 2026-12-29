/**
 * The Agenda list's rules, pure — `dev-docs/2026-09-29-calendar-agenda-list.md`
 * D7-D9. One copy for every client (web, desktop, phone): each hands
 * `scheduleDays()` its chips per day and draws what comes back.
 *
 * ⚠️ WHEN A ROW SHOWS A TIME, AND WHEN IT CANNOT. A chip is TIMED only on a
 * day that holds its start (`start` is null or the row's own date) AND carries
 * a `time`. A chip whose `start` is BEFORE the row's date is CONTINUING: the
 * server lists a bar on the first day a page shows of it, so a bar that ends
 * on a page's 1st reaches that row with its DUE time, which is a deadline and
 * not an hour to be somewhere. Continuing rows go to the all-day section and
 * the view prints their range in place of a time.
 */

import type { FeedChip } from '@piju/core/wire/calendarFeed';
import type { MineCalendarChipShape } from './MineCalendarChip';

/** One row's item — the chip, and what the list prints beside it. */
export interface ScheduleItem {
  /** The dedupe key: `t:12`, `e:abc`, `b:7`, else `kind|context|title|start|due|time`. */
  key: string;
  chip: MineCalendarChipShape;
  /** Began before this row's day — draws its range, in the all-day section. */
  continuing: boolean;
  /** `H:i` on a timed item, else `null`. */
  start: string | null;
  /** `H:i`, only when the chip carries `minutes`; the wrapped clock time past midnight. */
  end: string | null;
  /** Days the end lies past the start's own day (0 = same day) — the view suffixes "+N". */
  nextDay: number;
}

export interface ScheduleDay {
  date: string;
  /** Continuing items first, then the day's untimed ones, in the order given. */
  allDay: ScheduleItem[];
  /** By start minute, stable. */
  timed: ScheduleItem[];
}

/** `MineAgendaBand`'s own desktop dedupe key, extended with the three ids a wire chip has. */
export function scheduleItemKey(chip: MineCalendarChipShape): string {
  if (chip.taskId !== null) return `t:${chip.taskId}`;
  if (chip.eventId !== null) return `e:${chip.eventId}`;
  if (chip.blockId !== null) return `b:${chip.blockId}`;

  return `${chip.kind}|${chip.context ?? ''}|${chip.title}|${chip.start ?? ''}|${chip.due ?? ''}|${chip.time ?? ''}`;
}

function minutesOf(hhmm: string): number {
  const found = /^(\d{1,2}):(\d{2})/.exec(hhmm);

  return found === null ? 0 : Number(found[1]) * 60 + Number(found[2]);
}

function clock(total: number): string {
  const wrapped = total % 1440;

  return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`;
}

function itemOn(chip: MineCalendarChipShape, date: string): ScheduleItem {
  const continuing = chip.start !== null && chip.start < date;
  const timed = !continuing && chip.time !== null;
  const length = timed && typeof chip.minutes === 'number' && chip.minutes > 0 ? chip.minutes : null;
  const at = timed ? minutesOf(chip.time as string) : 0;

  return {
    key: scheduleItemKey(chip),
    chip,
    continuing,
    start: timed ? (chip.time as string) : null,
    end: length === null ? null : clock(at + length),
    nextDay: length === null ? 0 : Math.floor((at + length) / 1440),
  };
}

/**
 * The list, day by day.
 *
 * - `days` are the dates that have items, in any order; `itemsOn(date)` their chips.
 * - A key seen on two days is kept on the EARLIEST (a bar sits on its first
 *   visible day of each merged page, so two pages give it twice).
 * - `today` repeats a range still running on it — `(start ?? due) < today <= due` —
 *   as a continuing item on today's row, so the list that opens at today does
 *   not leave it stranded above. Only when `within` (the drawn `[first, last]`
 *   days) holds today; without `within` it always does.
 * - Days that end up with nothing are dropped.
 */
export function scheduleDays(
  days: readonly string[],
  itemsOn: (date: string) => readonly MineCalendarChipShape[],
  today: string,
  within?: readonly [string, string]
): ScheduleDay[] {
  const ordered = [...new Set(days)].sort();
  const seen = new Set<string>();
  const byDate = new Map<string, ScheduleDay>();
  const running: MineCalendarChipShape[] = [];

  const dayOf = (date: string): ScheduleDay => {
    let day = byDate.get(date);

    if (day === undefined) {
      day = { date, allDay: [], timed: [] };
      byDate.set(date, day);
    }

    return day;
  };

  for (const date of ordered) {
    for (const chip of itemsOn(date)) {
      const key = scheduleItemKey(chip);

      if (seen.has(key)) continue;

      seen.add(key);

      const item = itemOn(chip, date);

      if (item.start === null) dayOf(date).allDay.push(item);
      else dayOf(date).timed.push(item);

      if (chip.due !== null && (chip.start ?? chip.due) < today && today <= chip.due) running.push(chip);
    }
  }

  if (running.length > 0 && (within === undefined || (within[0] <= today && today <= within[1]))) {
    const day = dayOf(today);
    const listed = new Set([...day.allDay, ...day.timed].map((item) => item.key));

    const repeats = running.filter((chip) => !listed.has(scheduleItemKey(chip))).map((chip) => itemOn(chip, today));

    day.allDay.unshift(...repeats);
  }

  return [...byDate.values()]
    .filter((day) => day.allDay.length + day.timed.length > 0)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((day) => ({
      ...day,
      // Continuing first: it began before anything else on the row. Stable.
      allDay: [...day.allDay.filter((item) => item.continuing), ...day.allDay.filter((item) => !item.continuing)],
      // Stable: the sort keeps the order given within one minute.
      timed: day.timed.map((item, at) => ({ item, at })).sort((a, b) => minutesOf(a.item.start as string) - minutesOf(b.item.start as string) || a.at - b.at).map((one) => one.item),
    }));
}

export interface ScheduleOpeners {
  onOpenTask: (taskId: number) => void;
  onOpenEvent?: (eventId: string) => void;
  onOpenBlock?: (blockId: string) => void;
}

/** What a press on a chip opens — `MineAgendaBand`'s own ternary: a task, an event with an id, a block with an id. */
export function chipOpener(chip: MineCalendarChipShape, handlers: ScheduleOpeners): (() => void) | undefined {
  if (chip.taskId !== null) return () => handlers.onOpenTask(chip.taskId as number);

  if (chip.kind === 'gcal' || chip.kind === 'ics') {
    return chip.eventId !== null ? () => handlers.onOpenEvent?.(chip.eventId as string) : undefined;
  }

  return chip.kind === 'time_block' && chip.blockId !== null ? () => handlers.onOpenBlock?.(chip.blockId as string) : undefined;
}

/**
 * A wire feed chip (`GET /api/v1/calendar/chips`) as the shape every calendar
 * draws — moved here from the desktop's `MineCalendar.tsx` so the phone reads
 * the same one. `url` is not on the shape: a client that opens a link keeps its
 * own `eventId -> url` map.
 */
export function feedChip(wire: FeedChip): MineCalendarChipShape {
  return {
    taskId: null, eventId: wire.type === 'gcal' ? wire.event_id ?? null : null, blockId: null,
    title: wire.title, kind: wire.type, due: wire.due, start: wire.start, time: wire.time, minutes: wire.minutes,
    done: false, priority: '', color: wire.color, canEdit: false, repeats: false, rank: '', fields: [], labels: [],
    assignee: null, context: wire.context, eventHidden: wire.event_hidden === true,
  };
}

/** E7: one event, whichever client drew it — effective start, due, time, length, title. `null` when untitled. */
function twinKey(chip: MineCalendarChipShape): string | null {
  const title = chip.title.trim().toLocaleLowerCase();

  return title === '' ? null : [chip.start ?? chip.due, chip.due, chip.time, chip.minutes ?? null, title].join('|');
}

/**
 * The device's (or Mac's) events minus those the server's feed already draws —
 * the server wins. A single-day device chip has `start: null` where the
 * server's has `start === due`, hence the effective start. The two sides say
 * "untitled" in their own words, so an untitled pair never matches.
 */
export function dropTwins<T extends MineCalendarChipShape>(server: MineCalendarChipShape[], other: T[]): T[] {
  const known = new Set(server.map(twinKey).filter((key): key is string => key !== null));

  return other.filter((chip) => {
    const key = twinKey(chip);

    return key === null || !known.has(key);
  });
}
