/** The offline day planner. `today` and `now` come from the reader's clock. */
import type { Db } from '../store/db';
import { storedComposePrefs, storedMe } from '../store/store';
import { addDays, dayNumber } from '../when/day';
import { bookedSpan, gaps, merged, taskIsBooked } from '../when/freeTime';
import { mineWhere, myTasks } from './mine';
import type { Card } from './cards';

export type PlanPile = 'overdue' | 'today' | 'week' | 'undated';
export interface PlanBlock {
  tenantId: number; id: number; taskId: number | null; title: string | null;
  day: string; start: number; minutes: number; done: boolean;
  taskTenantId: number | null; taskTitle: string | null; taskDone: boolean;
}
export interface PlanMeeting { day: string; start: number; minutes: number }
export interface PlanWindow { start: number; end: number; firstHour: number; lastHour: number; chosen: boolean }
export interface PlanCapacity {
  planned: number; meetings: number; free: number | null; scope: 'left' | 'window' | 'past';
  from: string; until: string; over: boolean;
}
export interface PlanWeekDay {
  day: string; planned: number; meetings: number; total: number; load: number;
  over: boolean; isShown: boolean; isToday: boolean; isPast: boolean;
}
export interface PlanScreen {
  backlog: Record<PlanPile, Card[]>;
  planned: Record<string, { minutes: number; onDay: number; next: string | null }>;
  estimates: Record<string, number>;
  settled: Record<string, true>;
  capacity: PlanCapacity;
  week: { days: PlanWeekDay[]; peak: number };
  window: PlanWindow;
  defaultMinutes: number | null;
  blocks: PlanBlock[];
}

const key = (tenantId: number, taskId: number): string => `${tenantId}:${taskId}`;
const clock = (minutes: number): string => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:00`;
const minute = (value: string): number => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));

function windowFrom(prefs: Awaited<ReturnType<typeof storedComposePrefs>>): PlanWindow {
  const start = prefs?.work_start;
  const end = prefs?.work_end;
  const chosen = start != null && end != null && start >= 0 && end > start && end <= 1440;
  const from = chosen ? start : 480;
  const until = chosen ? end : 1200;
  return { start: from, end: until, firstHour: Math.floor(from / 60), lastHour: Math.max(Math.floor(from / 60), Math.floor((until - 1) / 60)), chosen };
}

export async function planWindow(db: Db): Promise<PlanWindow> { return windowFrom(await storedComposePrefs(db)); }

export interface StoredBlock { tenant_id: number; id: number; task_id: number | null; title: string | null; block_date: string; start_time: string; duration_minutes: number; completed_at: string | null; task_tenant_id?: number | null; task_title?: string | null; task_done?: number }
export const block = (row: StoredBlock): PlanBlock => ({
  tenantId: Number(row.tenant_id), id: Number(row.id), taskId: row.task_id === null ? null : Number(row.task_id),
  taskTenantId: row.task_tenant_id ?? null, taskTitle: row.task_title ?? null, taskDone: row.task_done === 1,
  title: row.title, day: row.block_date, start: minute(row.start_time), minutes: Number(row.duration_minutes), done: row.completed_at !== null,
});
export const blockSelect = `select b.*, t.tenant_id as task_tenant_id, t.title as task_title,
  t.completed_at is not null as task_done from time_blocks b left join tasks t
  on t.id = b.task_id and t.tenant_id = coalesce(
    (select tenant_id from tasks where id = b.task_id and tenant_id = b.tenant_id),
    (select tenant_id from tasks where id = b.task_id and b.task_id > 0 limit 1))`;
const spansOf = (blocks: PlanBlock[]): [number, number][] => blocks.map(one => [one.start, one.start + one.minutes]);
const meetingSpans = (meetings: PlanMeeting[], day: string): [number, number][] => meetings.filter(one => one.day === day).map(one => [one.start, Math.min(1440, one.start + one.minutes)]);

export interface BookableTask { tenantId: number; id: number; dueDate: string | null; dueTime: string | null; durationMinutes: number | null; done: boolean }

/** The booked timed tasks among `tasks` — `PlannerWeek::bookedTasks()`, over the one rule in `taskIsBooked()`. */
export function bookedSpans(tasks: readonly BookableTask[], blocks: readonly PlanBlock[]): { day: string; span: [number, number] }[] {
  return tasks.flatMap(task => {
    if (task.dueDate === null || !task.dueTime) return [];
    const own = blocks.some(one => one.day === task.dueDate && one.taskId === task.id && (one.taskTenantId ?? one.tenantId) === task.tenantId);
    return taskIsBooked(task, own) ? [{ day: task.dueDate, span: bookedSpan(minute(task.dueTime), task.durationMinutes!) }] : [];
  });
}

interface StoredTimedTask { tenant_id: number; id: number; due_date: string; due_time: string; duration_minutes: number | null }

/** First whole fit; otherwise the largest gap, snapped to the writer's five-minute step. */
export async function nextSlot(db: Db, day: string, now: number, minutes: number, meetings: PlanMeeting[] = []): Promise<{ start: number; minutes: number } | null> {
  const window = await planWindow(db);
  const blocks = (await db.all<StoredBlock>(`${blockSelect} where block_date = ?`, [day])).map(block);
  // Booked timed tasks are taken too (owner, 2026-09-29) — `PlannerController::slot()` reads the same rule.
  const plate = mineWhere((await storedMe(db))?.id ?? null);
  const timed = await db.all<StoredTimedTask>(`select t.tenant_id, t.id, t.due_date, t.due_time, t.duration_minutes from tasks t where ${plate.sql} and t.due_date = ? and t.due_time is not null and t.completed_at is null`, [...plate.params, day]);
  const booked = bookedSpans(timed.map(row => ({ tenantId: Number(row.tenant_id), id: Number(row.id), dueDate: row.due_date, dueTime: row.due_time, durationMinutes: row.duration_minutes === null ? null : Number(row.duration_minutes), done: false })), blocks);
  const free = gaps(Math.max(window.start, now), window.end, spansOf(blocks).concat(meetingSpans(meetings, day), booked.map(one => one.span)));
  const wanted = Math.max(5, Math.floor(minutes / 5) * 5);
  let best: { start: number; minutes: number } | null = null;
  for (const [from, until] of free) {
    const start = Math.ceil(from / 5) * 5;
    const room = Math.floor((until - start) / 5) * 5;
    if (room < 5) continue;
    if (room >= wanted) return { start, minutes: wanted };
    if (best === null || room > best.minutes) best = { start, minutes: room };
  }
  return best;
}

/** Local backlog, capacity and week strip, including meetings supplied by calendar feeds. */
export async function planScreen(db: Db, today: string, day: string, { lens = null, now = 0, meetings = [] }: { lens?: number | null; now?: number; meetings?: PlanMeeting[] } = {}): Promise<PlanScreen> {
  const [mine, prefs] = await Promise.all([myTasks(db, today, lens), storedComposePrefs(db)]);
  const window = windowFrom(prefs);
  const backlog: PlanScreen['backlog'] = { overdue: [], today: [], week: [], undated: [] };
  const horizon = [addDays(today, 7), day].sort().at(-1)!;
  for (const card of mine.groups.flatMap(group => group.cards)) {
    if (card.done) continue;
    const due = card.dueDate;
    if (due === null) backlog.undated.push(card);
    else if (due < today) backlog.overdue.push(card);
    else if (due === today) backlog.today.push(card);
    else if (due <= horizon) backlog.week.push(card);
  }

  const monday = addDays(day, -((new Date(dayNumber(day) * 86_400_000).getUTCDay() + 6) % 7));
  const weekDays = Array.from({ length: 7 }, (_, index) => addDays(monday, index));
  const [standingRows, weekRows] = await Promise.all([
    db.all<StoredBlock>(`${blockSelect} where block_date >= ?`, [day]),
    db.all<StoredBlock>(`${blockSelect} where block_date between ? and ?`, [monday, weekDays[6]]),
  ]);
  const planned: PlanScreen['planned'] = {};
  for (const row of standingRows.map(block)) {
    if (row.taskId === null) continue;
    const id = key(row.taskTenantId ?? row.tenantId, row.taskId);
    const fact = planned[id] ?? { minutes: 0, onDay: 0, next: null };
    fact.minutes += row.minutes;
    if (row.day === day) fact.onDay += row.minutes;
    if (row.day > day && (fact.next === null || row.day < fact.next)) fact.next = row.day;
    planned[id] = fact;
  }
  const estimates: Record<string, number> = {};
  const settled: Record<string, true> = {};
  for (const card of Object.values(backlog).flat()) {
    const id = key(card.tenantId, card.id);
    const estimate = card.durationMinutes ?? 0;
    estimates[id] = estimate;
    const minutes = planned[id]?.minutes ?? 0;
    if (estimate > 0 ? minutes >= estimate : minutes > 0) settled[id] = true;
  }

  const weekBlocks = weekRows.map(block);
  const blocks = weekBlocks.filter(one => one.day === day);
  const totals = Object.fromEntries(weekDays.map(one => [one, 0])) as Record<string, number>;
  for (const row of weekBlocks) totals[row.day] += row.minutes;
  // A booked timed task is planned time (owner, 2026-09-29) — `PlannerController::headFigures()`.
  const booked = bookedSpans(mine.groups.flatMap(group => group.cards).filter(card => card.dueDate !== null && card.dueDate in totals), weekBlocks);
  for (const { day: on, span: [start, end] } of booked) totals[on] += end - start;
  const holds = window.end - window.start;
  const meetingTotals = Object.fromEntries(weekDays.map(one => [one, meetings.filter(event => event.day === one).reduce((sum, event) => sum + Math.min(event.minutes, 1440 - event.start), 0)]));
  // Every day's claim merged, as the head's is — an hour planned inside a call is one hour on every pill.
  const spansOn = (one: string): [number, number][] => merged(spansOf(weekBlocks.filter(row => row.day === one)).concat(meetingSpans(meetings, one), booked.filter(row => row.day === one).map(row => row.span)));
  const claimedOn = (one: string): number => spansOn(one).reduce((sum, [start, end]) => sum + end - start, 0);
  const span = spansOn(day);
  const claimed = claimedOn(day);
  const scope = day === today ? 'left' : day > today ? 'window' : 'past';
  const floor = scope === 'left' ? Math.max(window.start, now) : window.start;
  const free = scope === 'past' ? null : gaps(floor, window.end, span).reduce((sum, [start, end]) => sum + end - start, 0);
  const over = scope !== 'past' && holds > 0 && claimed > holds;
  const days = weekDays.map(one => ({
    day: one, planned: totals[one], meetings: meetingTotals[one], total: totals[one] + meetingTotals[one],
    load: holds > 0 ? Math.min(100, Math.round((totals[one] + meetingTotals[one]) / holds * 100)) : 0,
    over: one === day ? over : holds > 0 && claimedOn(one) > holds,
    isShown: one === day, isToday: one === today, isPast: one < today,
  }));
  return {
    backlog, planned, estimates, settled, blocks, window, defaultMinutes: prefs?.duration ?? null,
    capacity: { planned: totals[day] ?? 0, meetings: meetingTotals[day] ?? 0, free, scope, from: clock(window.start), until: clock(window.end), over },
    week: { days, peak: Math.max(...days.map(one => one.total)) },
  };
}

/**
 * The block a drop booked, as it stands NOW (review H1): `adoptBlockWithin()` renumbers `-seq` to
 * the server's id when the create settles — or deletes it outright for a task outside the default
 * workspace, whose feed brings the server's copy back. So look it up by what it is, not its old id.
 */
export async function bookedBlock(db: Db, made: { tenantId: number; blockId: number; taskId: number; day: string; start: string; minutes: number }) {
  return await db.get<{ tenant_id: number; id: number }>(
    `select tenant_id, id from time_blocks where (tenant_id = ? and id = ?)
       or (task_id = ? and block_date = ? and substr(start_time, 1, 5) = ? and duration_minutes = ?)
     order by (tenant_id = ? and id = ?) desc, id desc limit 1`,
    [made.tenantId, made.blockId, made.taskId, made.day, made.start, made.minutes, made.tenantId, made.blockId]) ?? null;
}
