/**
 * The reader's pins and holds — `mine_flags` (dev-docs/2026-10-12-simpler-surface-features.md
 * D1–D6). The device's twin of `Task::scopeNotHeldBy()` and `MineFlags`'s live-pin rule.
 *
 * ⚠️ HELD IS PARKED, OR SNOOZED PAST TODAY — the reader's today, the device's
 * day. A snooze ending today is already back. A read-time filter, no job.
 */

import type { Db, SqlValue } from '../store/db';
import { addDays, daysBetween, nextWeekday } from '../when/day';
import { cardsWhereEditable, type Card } from './cards';
import { visibleTaskClause } from './homeCards';

/** Up to 12 live pins, `MineFlags::PIN_LIMIT` (= `TaskSpacePins::LIMIT`). */
export const PIN_LIMIT = 12;

/**
 * A clause keeping out the tasks the reader holds back — for `mineWhere()` and
 * `mineOpenWhere()`. `inverse` keeps ONLY those, for `held=only`.
 */
export function notHeldWhere(alias: string, today: string, inverse = false): { sql: string; params: SqlValue[] } {
  return {
    sql: `${inverse ? '' : 'not '}exists (select 1 from mine_flags held
      where held.tenant_id = ${alias}.tenant_id and held.task_id = ${alias}.id
        and (held.parked = 1 or held.snoozed_until > ?))`,
    params: [today],
  };
}

/** Every held task, keyed `tenantId:taskId`. */
export async function heldIds(db: Db, today: string): Promise<Set<string>> {
  const rows = await db.all<{ tenant_id: number; task_id: number }>(
    'select tenant_id, task_id from mine_flags where parked = 1 or snoozed_until > ?',
    [today]
  );

  return new Set(rows.map((row) => `${row.tenant_id}:${row.task_id}`));
}

/** Each held task's coming-back day, keyed `tenantId:taskId`; null is someday (parked). */
export async function heldDays(db: Db, today: string): Promise<Map<string, string | null>> {
  const rows = await db.all<{ tenant_id: number; task_id: number; snoozed_until: string | null; parked: number }>(
    'select tenant_id, task_id, snoozed_until, parked from mine_flags where parked = 1 or snoozed_until > ?',
    [today]
  );

  return new Map(rows.map((row) => [`${row.tenant_id}:${row.task_id}`, Number(row.parked) === 1 ? null : row.snoozed_until]));
}

export interface PinnedKey {
  tenant_id: number;
  task_id: number;
  pinned_at: string;
}

/**
 * The live pins (D4): open tasks the device still shows, newest pin first,
 * then the higher task id. A pin on anything else is inert and not counted.
 * Ordered by instant, not text: a local stamp is `…Z` and the feed's carries
 * the server session's offset.
 */
export async function pinnedOf(db: Db): Promise<PinnedKey[]> {
  return db.all<PinnedKey>(
    `select f.tenant_id, f.task_id, f.pinned_at
       from mine_flags f
       join tasks t on t.tenant_id = f.tenant_id and t.id = f.task_id
      where f.pinned_at is not null and t.completed_at is null and ${visibleTaskClause('t')}
      order by julianday(f.pinned_at) desc, f.task_id desc`
  );
}

/**
 * The reader's live pins as cards, newest pin first (`pinnedOf()`'s order) —
 * the Pinned band on Home and the My tasks list, on desktop and phone. Read by
 * (workspace, id), never the plate: a pin can sit on a colleague's card.
 * `lens` keeps one workspace's, as the rail's lens does.
 */
export async function pinnedCards(db: Db, today: string, pending: Set<string>, clock: '24h' | '12h', lens: number | null = null): Promise<Card[]> {
  const pins = (await pinnedOf(db)).filter((pin) => lens === null || pin.tenant_id === lens);

  if (pins.length === 0) return [];

  const cards = await cardsWhereEditable(
    db,
    `(${pins.map(() => '(t.tenant_id = ? and t.id = ?)').join(' or ')})`,
    pins.flatMap((pin) => [pin.tenant_id, pin.task_id]),
    today,
    pending,
    clock
  );
  const byKey = new Map(cards.map((card) => [`${card.tenantId}:${card.id}`, card]));

  return pins.flatMap((pin) => byKey.get(`${pin.tenant_id}:${pin.task_id}`) ?? []);
}

export interface TaskFlags {
  pinned: boolean;
  snoozedUntil: string | null;
  parked: boolean;
  /** Parked, or snoozed past `today`. */
  held: boolean;
}

/** What the reader has done to one task — the row menu's Pin/Unpin and Snooze/Unsnooze. */
export async function flagsOf(db: Db, tenantId: number, taskId: number, today: string): Promise<TaskFlags> {
  const row = await db.get<{ pinned_at: string | null; snoozed_until: string | null; parked: number }>(
    'select pinned_at, snoozed_until, parked from mine_flags where tenant_id = ? and task_id = ?',
    [tenantId, taskId]
  );
  const parked = Number(row?.parked ?? 0) === 1;
  const snoozedUntil = row?.snoozed_until ?? null;

  return { pinned: row?.pinned_at != null, snoozedUntil, parked, held: parked || (snoozedUntil !== null && snoozedUntil > today) };
}

/** Days from `today` to `due` (both `Y-m-d`): positive left, 0 due today, negative late. */
export function daysLeft(due: string, today: string): number {
  return daysBetween(today, due.slice(0, 10));
}

/**
 * The Snooze row's three days, each strictly after the reader's `today` — a
 * snooze ending today hides nothing (and the server refuses it): tomorrow, the
 * next Saturday, the next first day of the reader's week (`first`, ISO 1|6|7).
 * One rule for web, desktop and phone.
 */
export function snoozeDays(today: string, first = 1): { tomorrow: string; weekend: string; nextWeek: string } {
  return { tomorrow: addDays(today, 1), weekend: nextWeekday(today, 6), nextWeek: nextWeekday(today, first) };
}
