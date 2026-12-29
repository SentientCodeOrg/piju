/**
 * The activity record, drawn from this device's own store — D4 of
 * dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md.
 *
 * ⚠️ THE SENTENCES ARE THE SERVER'S. Each row arrives worded in the reader's
 * locale with every person written `{p:ID}`; this resolves the tokens through
 * `activity_people` and does nothing else to the words. What it owns is the
 * web's arithmetic: one actor on one subject within an hour is one bundle
 * (`TaskActivityFeed::bundle()`), the six kinds (`ActivityController::KINDS`),
 * the day heading and the badge's capped count — all pinned by
 * `fixtures/activity-bundles.json`, which PHP writes.
 *
 * ⚠️ A TASK ROW WHOSE TASK IS NOT HELD IS NOT DRAWN — binned, or on a board
 * this device cannot see. The row stays in the store, so a task restored
 * from the bin gets its history back.
 *
 * Tier A: no React, no DOM.
 */

import type { Db, SqlValue } from '../store/db';
import { storedActivityPeople, storedActivitySeen } from '../store/store';
import { addDays } from '../when/day';

/** `TaskActivityFeed::BUNDLE_WINDOW`. */
export const BUNDLE_WINDOW = 3600;

/** `TaskActivityFeed::UNSEEN_CAP` — the badge says "9+" from here. */
export const UNSEEN_CAP = 9;

/** `TaskActivityFeed::PAGE` — bundles per screenful. */
export const ACTIVITY_PAGE = 40;

/** `TaskActivityFeed::OVERFETCH`: rows read per bundle the badge may count. */
const OVERFETCH = 6;

/** `ActivityController::KINDS`. */
export const ACTIVITY_KINDS = {
  done: ['completed', 'reopened', 'approval'],
  said: ['commented', 'comment_pinned', 'described'],
  when: ['due_date', 'time_logged'],
  who: ['assigned', 'unassigned', 'follower', 'member_joined'],
  where: ['moved', 'space_link', 'home_changed', 'converted_to_note', 'converted_from_note', 'converted_to_space'],
  new: ['created', 'email_inbound', 'deleted'],
} as const;

export type ActivityKind = keyof typeof ACTIVITY_KINDS;

/** One stored row. */
export interface ActivityEvent {
  tenantId: number;
  id: number;
  taskId: number | null;
  spaceId: number | null;
  actorId: number | null;
  type: string;
  /** ISO 8601, UTC. */
  at: string;
  text: string;
}

export interface ActivityLine {
  id: number;
  type: string;
  text: string;
  at: string;
}

export interface ActivityBundle {
  /** Unique and stable across a longer page: head time, subject, actor. */
  key: string;
  tenantId: number;
  /** A task row, a board row (no task), or a workspace row (neither). */
  subject: { kind: 'task' | 'board' | 'workspace'; id: number };
  actorId: number | null;
  actor: string;
  type: string;
  text: string;
  at: string;
  /** `Y-m-d` on this device's clock. */
  day: string;
  /** 'today', 'yesterday', or the day itself — the caller words it. */
  heading: string;
  kind: ActivityKind | null;
  /** The first bundle at or before the seen mark: "new since you last looked" is drawn above it. */
  newAbove: boolean;
  /** The bundle's other acts, newest first. */
  lines: ActivityLine[];
}

export interface ActivityOptions {
  spaceId?: number | null;
  actorId?: number | null;
  kind?: ActivityKind | null;
  days: 7 | 30;
  /** The workspace lens, or null for every workspace. */
  lens: number | null;
  /** The seen mark to draw the divider at; null draws none. */
  lastSeen: string | null;
  /** The word for a person the map cannot name. */
  someone: string;
  limit?: number;
}

/** The kind a type counts under, or null for one the filter never offers. */
export function kindOf(type: string): ActivityKind | null {
  for (const [kind, types] of Object.entries(ACTIVITY_KINDS) as [ActivityKind, readonly string[]][]) {
    if (types.includes(type)) {
      return kind;
    }
  }

  return null;
}

/**
 * `{p:ID}` → the name, or `someone` for a person the map does not hold; `{{`
 * → `{`, the server's escape for a brace in user text (`TaskEventSentence::text()`).
 */
export function speak(text: string, people: ReadonlyMap<number, string>, someone: string): string {
  return text.replace(/\{\{|\{p:(\d+)\}/g, (_, id: string | undefined) => (id === undefined ? '{' : people.get(Number(id)) ?? someone));
}

const seconds = (at: string): number => Math.floor(Date.parse(at) / 1000);

/** What a row is about: its task, else its board, else its workspace — `bundle()`'s own subject key. */
function subjectOf(row: ActivityEvent): ActivityBundle['subject'] {
  if (row.taskId !== null) return { kind: 'task', id: row.taskId };
  if (row.spaceId !== null) return { kind: 'board', id: row.spaceId };

  return { kind: 'workspace', id: row.tenantId };
}

/**
 * `TaskActivityFeed::bundle()`: rows newest first, grouped by subject and
 * actor while each stays within {@link BUNDLE_WINDOW} of its bundle's head.
 * Interleaving does not close a bundle.
 */
export function bundle<T extends ActivityEvent>(rows: readonly T[]): T[][] {
  const bundles: T[][] = [];
  const open = new Map<string, number>();

  for (const row of rows) {
    const subject = subjectOf(row);
    const key = `${subject.kind === 'task' ? '' : subject.kind === 'board' ? 's' : 'w'}${subject.id}:${row.actorId ?? 0}`;
    const index = open.get(key);

    if (index !== undefined && seconds(bundles[index][0].at) - seconds(row.at) <= BUNDLE_WINDOW) {
      bundles[index].push(row);
      continue;
    }

    bundles.push([row]);
    open.set(key, bundles.length - 1);
  }

  return bundles;
}

/** `Y-m-d` of an instant on this device's clock. */
export function dayOf(at: string): string {
  const d = new Date(at);

  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** `ActivityScreen::dayLabel()`'s three answers, unworded. */
export function headingOf(day: string, today: string): string {
  if (day === today) return 'today';
  if (day === addDays(today, -1)) return 'yesterday';

  return day;
}

/**
 * `TaskActivityFeed::unseen()`: bundles of other people's acts after `since`,
 * at most {@link UNSEEN_CAP}. Rows newest first; a full over-fetch answers the
 * cap whatever it bundles into.
 */
export function unseenFrom(rows: readonly ActivityEvent[], since: string, readerId: number | null): number {
  const take = UNSEEN_CAP * OVERFETCH + 1;
  const fresh = rows
    .filter((row) => Date.parse(row.at) > Date.parse(since) && (row.actorId === null || row.actorId !== readerId))
    .slice(0, take);

  return fresh.length >= take ? UNSEEN_CAP : Math.min(bundle(fresh).length, UNSEEN_CAP);
}

/** Local midnight of `today` minus `days`, as the feed's own `…+00:00` text. */
function floorOf(today: string, days: number): string {
  const [y, m, d] = today.split('-').map(Number);

  return new Date(y, m - 1, d - days).toISOString().slice(0, 19) + '+00:00';
}

/** Minute precision, as the web compares `Y-m-d H:i` against the mark. */
const minute = (at: string): number => Math.floor(Date.parse(at) / 60000);

async function rows(db: Db, floor: string, where: string[], params: SqlValue[]): Promise<ActivityEvent[]> {
  const found = await db.all<{
    tenant_id: number; id: number; task_id: number | null; space_id: number | null; actor_id: number | null; type: string; at: string; text: string;
  }>(
    `select a.* from activity a
      where a.at >= ?
        and (a.task_id is null or exists (select 1 from tasks t where t.tenant_id = a.tenant_id and t.id = a.task_id))
        ${where.map((clause) => `and ${clause}`).join(' ')}
      order by a.at desc, a.id desc`,
    [floor, ...params]
  );

  return found.map((row) => ({
    tenantId: Number(row.tenant_id), id: Number(row.id), taskId: row.task_id === null ? null : Number(row.task_id),
    spaceId: row.space_id === null ? null : Number(row.space_id), actorId: row.actor_id === null ? null : Number(row.actor_id),
    type: row.type, at: row.at, text: row.text,
  }));
}

/** The record for `today`'s window, bundled, filtered and worded — `ActivityController::index()`'s answer. */
export async function activityScreen(
  db: Db, today: string, options: ActivityOptions
): Promise<{ bundles: ActivityBundle[]; more: boolean; empty: boolean }> {
  const where: string[] = [];
  const params: SqlValue[] = [];

  if (options.lens !== null) {
    where.push('a.tenant_id = ?');
    params.push(options.lens);
  }
  if (options.actorId) {
    where.push('a.actor_id = ?');
    params.push(options.actorId);
  }
  if (options.kind) {
    const types = ACTIVITY_KINDS[options.kind];
    where.push(`a.type in (${types.map(() => '?').join(',')})`);
    params.push(...types);
  }
  if (options.spaceId) {
    // `TaskActivityFeed::taskIds()` for one board: home or linked, sub-tasks included.
    where.push(`((a.task_id is null and a.space_id = ?)
      or a.task_id in (select id from tasks where tenant_id = a.tenant_id and space_id = ?)
      or a.task_id in (select task_id from links where tenant_id = a.tenant_id and space_id = ?))`);
    params.push(options.spaceId, options.spaceId, options.spaceId);
  }

  const people = await storedActivityPeople(db);
  const limit = options.limit ?? ACTIVITY_PAGE;
  const grouped = bundle(await rows(db, floorOf(today, options.days), where, params));
  let divider = false;

  const bundles = grouped.slice(0, limit).map((events): ActivityBundle => {
    const [head, ...rest] = events;
    const subject = subjectOf(head);
    const newAbove = !divider && options.lastSeen !== null && minute(head.at) <= minute(options.lastSeen);

    divider = divider || newAbove;

    return {
      key: `${head.at}|${subject.kind[0]}${subject.id}|${head.actorId ?? 0}`,
      tenantId: head.tenantId,
      subject,
      actorId: head.actorId,
      actor: head.actorId === null ? options.someone : people.get(head.actorId) ?? options.someone,
      type: head.type,
      text: speak(head.text, people, options.someone),
      at: head.at,
      day: dayOf(head.at),
      heading: headingOf(dayOf(head.at), today),
      kind: kindOf(head.type),
      newAbove,
      lines: rest.map((line) => ({ id: line.id, type: line.type, text: speak(line.text, people, options.someone), at: line.at })),
    };
  });

  return { bundles, more: grouped.length > limit, empty: bundles.length === 0 };
}

/**
 * The badge: other people's bundles since the later of the seen mark and
 * today − 30, narrowed by the lens — `ActivityController::unseen()`. "9+" at
 * the cap, as the web's rail draws it.
 */
export async function unseenCount(db: Db, today: string, lens: number | null): Promise<number | '9+'> {
  const seen = await storedActivitySeen(db);
  const floor = floorOf(today, 30);
  const since = seen !== null && Date.parse(seen) > Date.parse(floor) ? seen : floor;
  const readerId = (await db.get<{ id: number }>('select id from identity where who = 1'))?.id ?? null;
  const held = await rows(db, floor, lens === null ? [] : ['a.tenant_id = ?'], lens === null ? [] : [lens]);
  const count = unseenFrom(held, since, readerId === null ? null : Number(readerId));

  return count >= UNSEEN_CAP ? '9+' : count;
}
