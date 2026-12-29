/**
 * The reminders this phone should ring itself, from what it already holds.
 *
 * The scan's own filters (`TaskReminderService::armed()`): open tasks, not on a
 * demo board, due in the future — and only the reader's own (`my_reminders`).
 * The instant and the tag are the server's twins
 * (`../when/reminder`), so a push the server would send for the same reminder
 * carries the same tag and can be skipped. Nothing past the `budget` nearest
 * instants is returned; those are left to push.
 *
 * See dev-docs/2026-09-25-phone-local-reminders.md.
 */

import type { Db } from './db';
import { MY_REMINDERS_MARK, readMark, storedHomeLatest, storedReminderSettings } from './store';
import { identifier, triggerAt } from '../when/reminder';

export interface WantedReminder {
  identifier: string;
  /** Epoch ms. */
  at: number;
  title: string;
  taskId: number;
  clientToken: string | null;
  spaceId: number;
}

interface ReminderRow {
  id: number; space_id: number; title: string; client_token: string | null;
  due_date: string | null; due_time: string | null; offset_minutes: number | null; at: string | null;
}

/** One reminder as `task.reminders` and `my_reminders` say it: minutes before due, or an ISO instant. */
export type ReminderSpec = { offset: number } | { at: string };

/** The reader's own reminders on one task — the drawer's Reminders cell. */
export async function remindersFor(db: Db, tenantId: number, taskId: number): Promise<ReminderSpec[]> {
  const rows = await db.all<{ offset_minutes: number | null; at: string | null }>(
    'select offset_minutes, at from my_reminders where tenant_id = ? and task_id = ? order by rowid',
    [tenantId, taskId]
  );

  return rows.map((row) => (row.offset_minutes != null ? { offset: Number(row.offset_minutes) } : { at: String(row.at) }));
}

/** iOS keeps 64 pending notifications; Focus holds up to 2 of them. */
export const REMINDER_BUDGET = 60;

/** What `POST /api/v1/devices/push` accepts in `local_reminders`. */
const TAG = /^piju\.r\.(?:[0-9a-f]{32}|i\d+)\.\d+$/;

/**
 * `viaPush`: the phone rings in push's stead, so the account's reminder →
 * push switch gates it. The desktop is its own channel (its own per-device
 * toggle) and passes false.
 *
 * `zone`: the clock the instant is computed in. Defaults to the reader's
 * `settings.zone` (the phone's own behaviour, unchanged); the desktop passes
 * its device's own zone (`core/when/clock.ts`), per the spec — the Mac rings
 * on its own clock, not the account's.
 */
export async function wantedReminders(db: Db, nowMs: number, budget = REMINDER_BUDGET, viaPush = true, zone?: string): Promise<WantedReminder[]> {
  const settings = await storedReminderSettings(db);
  const reader = (await db.get<{ id: number }>('select id from identity where who = 1'))?.id;

  if (settings === null || (viaPush && !settings.push) || reader == null) {
    return [];
  }

  const demo = new Set((await storedHomeLatest(db)).demo_spaces);
  // Only the reader's own `my_reminders` (R3 of
  // dev-docs/2026-09-25-multiple-task-reminders.md). Before the first settled
  // pull sets the mark, nothing rings — the same gate as `reminders` above.
  if ((await readMark(db, MY_REMINDERS_MARK)) !== '1') {
    return [];
  }

  const rows = await db.all<ReminderRow>(
    `select t.id, t.space_id, t.title, t.client_token, t.due_date, t.due_time, r.offset_minutes, r.at
       from my_reminders r join tasks t on t.tenant_id = r.tenant_id and t.id = r.task_id
      where t.completed_at is null`
  );

  const wanted: WantedReminder[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    const at = demo.has(row.space_id)
      ? null
      : row.at != null
        ? Date.parse(row.at)
        : triggerAt(row.due_date, row.due_time, row.offset_minutes, settings.all_day_hour, zone ?? settings.zone);

    if (at === null || !(at > nowMs)) {
      continue;
    }

    const tag = identifier(row.client_token, row.id, Math.floor(at / 1000));

    // An offline row with a foreign token has no tag the server would accept;
    // two reminders of one task at one instant ring once (the server's claim).
    if (TAG.test(tag) && !seen.has(tag)) {
      seen.add(tag);
      wanted.push({ identifier: tag, at, title: row.title, taskId: row.id, clientToken: row.client_token, spaceId: row.space_id });
    }
  }

  return wanted.sort((a, b) => a.at - b.at || a.identifier.localeCompare(b.identifier)).slice(0, budget);
}
