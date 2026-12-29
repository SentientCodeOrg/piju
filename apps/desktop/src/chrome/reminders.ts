/**
 * Task reminders rung by this computer — S2a of
 * `dev-docs/2026-09-25-desktop-os-integration.md`, main's side.
 *
 * Main computes; Rust rings (`src-tauri/src/reminders.rs`), as Focus does
 * (`focusTray.ts`). The triggers are the phone's own (`@piju/core/store/reminders`:
 * the reader's open tasks with an offset, the server's instant and tag), taken
 * from 120 minutes back — the server's catch-up, so a launch still rings what
 * it missed and nothing older — plus this computer's snoozes. The desktop is
 * its own channel: the account's reminder → push switch does not gate it, its
 * own toggle ("Remind me on this Mac", in Rust's config) does.
 *
 * ⚠️ SENT ON DB OPEN AND EVERY REVISION (`DesktopWork`'s effect), and `null`
 * on sign-out. A later send always wins, by generation.
 *
 * ⚠️ SNOOZE IS LOCAL (owner, 2026-09-25): one more trigger 10 minutes out, in
 * this db's marks. The task's `due_time` is never touched and nothing is sent.
 */

import { invoke } from '@tauri-apps/api/core';
import type { Db } from '@piju/core/store/db';
import { REMINDER_BUDGET, wantedReminders, type WantedReminder } from '@piju/core/store/reminders';
import { readMark, writeMark } from '@piju/core/store/store';
import { deviceClock } from '@piju/core/when/clock';
import { identifier } from '@piju/core/when/reminder';
import { scheduleLabels } from '@piju/ui/schedule-labels';
import { t } from '../../../../resources/js/lang/store.js';
import type { DesktopCommand } from '../actions/commands';
import { desktopLocale } from '../screens/workLabels';

/** The server's catch-up window (`TaskReminderService`); Rust's `CATCH_UP_MS`. */
export const CATCH_UP_MS = 120 * 60_000;
export const SNOOZE_MS = 10 * 60_000;
export const SNOOZES_MARK = 'desktop_reminder_snoozes';

/** A button's answer, as Rust queues it (`reminders::Answer`) — the Windows toast's and the macOS delegate's alike. */
export interface ReminderAnswer {
  action: 'done' | 'snooze';
  identifier: string;
  taskId: number;
  clientToken: string | null;
}

async function storedSnoozes(db: Db): Promise<WantedReminder[]> {
  const raw = await readMark(db, SNOOZES_MARK);
  return raw ? JSON.parse(raw) as WantedReminder[] : [];
}

/** This db's reader (`identity where who = 1`) — the same recipient check `wantedReminders` applies. */
function readerId(db: Db): Promise<number | null> {
  return db.get<{ id: number }>('select id from identity where who = 1').then(row => row?.id ?? null);
}

/**
 * The open task an answer names — by its token first (a local id is replaced once synced), and only
 * one the reader is reminded of: theirs by the legacy recipient rule, or one they hold a reminder on
 * (`my_reminders`, which may name somebody else's task — dev-docs/2026-09-25-multiple-task-reminders.md).
 */
function openTask(db: Db, taskId: number, clientToken: string | null, reader: number) {
  return db.get<{ tenant_id: number; id: number; space_id: number; title: string; client_token: string | null }>(
    `select tenant_id, id, space_id, title, client_token from tasks
      where completed_at is null
        and (coalesce(assigned_to, created_by) = ? or exists (select 1 from my_reminders r where r.tenant_id = tasks.tenant_id and r.task_id = tasks.id))
        and (client_token = ? or id = ?) order by client_token = ? desc limit 1`,
    [reader, clientToken, taskId, clientToken]);
}

/**
 * What this computer should ring: the nearest {@link REMINDER_BUDGET}, from
 * {@link CATCH_UP_MS} ago, on this device's own clock zone — never
 * `settings.zone`, per the spec (a reader travelling without their phone
 * sees the Mac and the email disagree; the row says which clock this is).
 */
export async function deviceReminders(db: Db, now: number): Promise<WantedReminder[]> {
  const since = now - CATCH_UP_MS;
  const wanted = await wantedReminders(db, since, REMINDER_BUDGET, false, deviceClock().zone);
  const reader = await readerId(db);
  for (const snooze of await storedSnoozes(db)) {
    const task = reader != null && snooze.at > since ? await openTask(db, snooze.taskId, snooze.clientToken, reader) : undefined;
    if (task) wanted.push({ ...snooze, taskId: Number(task.id), title: task.title });
  }
  return wanted.sort((a, b) => a.at - b.at || a.identifier.localeCompare(b.identifier)).slice(0, REMINDER_BUDGET);
}

let generation = 0;

/** Describe this db's triggers to Rust — or `null`: signed out, or leaving for another account, which also clears what already rang. */
export async function sendReminders(db: Db | null, now = Date.now()): Promise<void> {
  generation = Math.max(Date.now(), generation + 1);
  const mine = generation;
  const items = db ? await deviceReminders(db, now) : [];
  const schedule = db && {
    title: scheduleLabels(desktopLocale()).reminderTitle,
    done: t('desktop_reminder_done'),
    snooze: t('desktop_reminder_snooze'),
    items: items.map(one => ({ identifier: one.identifier, at: one.at, body: one.title, taskId: one.taskId, clientToken: one.clientToken })),
  };
  await invoke('reminders_schedule', { schedule, generation: mine }).catch(() => undefined);
}

/**
 * Done or Snooze from a notification. Done is an ordinary `task.complete`
 * through `run` (the screen's own admission: queued, offline or not); Snooze
 * adds one local trigger {@link SNOOZE_MS} out. A task already finished, or
 * gone, answers nothing.
 */
export async function reminderAction(db: Db, run: (command: DesktopCommand) => Promise<unknown>, answer: ReminderAnswer, now = Date.now()): Promise<void> {
  const reader = await readerId(db);
  const task = reader != null ? await openTask(db, answer.taskId, answer.clientToken, reader) : undefined;
  if (!task) return;
  if (answer.action === 'done') {
    await run({ type: 'task.complete', tenantId: Number(task.tenant_id), taskId: Number(task.id) });
    return;
  }
  const at = now + SNOOZE_MS;
  const kept = (await storedSnoozes(db)).filter(snooze => snooze.at > now - CATCH_UP_MS);
  kept.push({
    identifier: identifier(task.client_token, Number(task.id), Math.floor(at / 1000)),
    at, title: task.title, taskId: Number(task.id), clientToken: task.client_token, spaceId: Number(task.space_id),
  });
  await writeMark(db, SNOOZES_MARK, JSON.stringify(kept));
}

/**
 * S2b: every answer Rust queued (`reminders::deliver`), taken once
 * (`reminders_answers` empties the queue) and acted on in order. Called on
 * Rust's cue (`reminder:action`) AND once main is up: a button that launched
 * the app answered before main could hear it. Whether any was taken.
 *
 * An answer that fails is kept for the next take, once — and only for the
 * same db: another account's task could share its id.
 */
let again: { db: Db; answer: ReminderAnswer }[] = [];

export async function takeAnswers(db: Db, run: (command: DesktopCommand) => Promise<unknown>): Promise<boolean> {
  const retried = again.filter(one => one.db === db).map(one => one.answer);
  again = [];
  const answers = [...retried, ...(await invoke<ReminderAnswer[]>('reminders_answers').catch(() => []) ?? [])];
  for (const answer of answers) {
    await reminderAction(db, run, answer).catch(() => { if (!retried.includes(answer)) again.push({ db, answer }); });
  }
  return answers.length > 0;
}
