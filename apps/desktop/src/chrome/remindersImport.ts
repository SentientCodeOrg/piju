/**
 * Reminders import, main's side — S1b of
 * `dev-docs/2026-09-25-desktop-os-integration.md`. Rust reads EventKit
 * (`reminders_import.rs`); this maps its answer onto the queue: a one-off,
 * repeatable, idempotent `task.create` per incomplete reminder, PiJu's own
 * `client_token` (a UUIDv5 of the account, the target board and EventKit's
 * own identifier — see {@link externalToken}) standing in for the core's own
 * `mintClientToken` so a re-import is a no-op, checked directly against
 * `tasks` rather than `realIdFor()` (see {@link importReminders}, which
 * needs the not-yet-synced case too). Reminders.app is never written to, and
 * a source reminder is never marked done.
 *
 * `task.create` is built by hand here rather than through
 * `@piju/core/actions/write.ts`'s `createTask()`, which forbids passing a
 * `client_token` through it by design — see that file's own docblock. This
 * mirrors what it builds (`write.ts:158-215`) for the handful of columns an
 * imported reminder can carry.
 */
import { invoke } from '@tauri-apps/api/core';
import { append, type Appended } from '@piju/core/store/queue';
import { setReminders } from '@piju/core/actions/write';
import type { ReminderSpec } from '@piju/core/store/reminders';
import { REMINDER_OFFSETS } from '@piju/core/when/pick';
import type { Db } from '@piju/core/store/db';
import { t } from '../../../../resources/js/lang/store.js';

/** A task's `title` column — `create_task_schema.php`'s own limit, the same 255 `insert()` cuts everything else to. */
const TITLE_MAX = 255;

/** `reminders_import.rs`'s `ReminderList`. */
export interface ReminderList {
  id: string;
  title: string;
  color: string | null;
}

/** `reminders_import.rs`'s `RemindersFound`. */
export interface RemindersFound {
  status: 'granted' | 'ask' | 'denied' | 'restricted' | 'unavailable';
  lists: ReminderList[];
}

/** `reminders_import.rs`'s `Alarm`: never both fields. */
export interface ImportAlarm {
  offsetSeconds: number | null;
  at: number | null;
}

/** `reminders_import.rs`'s `ImportReminder`. */
export interface ImportReminder {
  id: string;
  title: string;
  notes: string | null;
  dueYear: number | null;
  dueMonth: number | null;
  dueDay: number | null;
  dueHour: number | null;
  dueMinute: number | null;
  priority: number;
  alarms: ImportAlarm[];
  hasRecurrenceRules: boolean;
}

/** Main's cue to read {@link reminderAccess} again — `reminders_import.rs`'s `CHANGED_EVENT`. */
export const REMINDERS_IMPORT_CHANGED = 'reminders-import:changed';

export const reminderAccess = (): Promise<RemindersFound['status']> => invoke<RemindersFound['status']>('reminder_access');
export const reminderAccessRequest = (): Promise<void> => invoke('reminder_access_request');
export const reminderLists = (): Promise<RemindersFound> => invoke<RemindersFound>('reminder_lists');
export const reminderItems = (listId: string): Promise<ImportReminder[]> => invoke<ImportReminder[]>('reminder_items', { listId });

/** PiJu's own namespace for a UUIDv5 `client_token` — not one of RFC 4122's DNS/URL namespaces, since neither name applies here. */
const NAMESPACE = 'a29e3b8e-6b6b-4b5f-9f3d-9a6c9e6d9f2a';

function hexOf(bytes: Uint8Array): string {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

function bytesOfUuid(uuid: string): Uint8Array {
  const hex = uuid.replace(/-/g, '');
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

/**
 * RFC 4122 UUIDv5 of `${accountId}:${tenantId}:${spaceId}:${externalId}`,
 * under {@link NAMESPACE}. The `client_token` a re-import checks (see
 * {@link importReminders}) — deterministic so the same reminder imported into
 * the same board always names the same token (idempotent re-import), and
 * `client_token` is GLOBALLY unique on the server (`AGENTS.md`'s "Schema"
 * section, not per tenant) — so the board is folded into the name too, or
 * importing the same list into two boards mints the same token for what
 * should be two distinct tasks and the second create is rejected.
 */
export async function externalToken(accountId: string, tenantId: number, spaceId: number, externalId: string): Promise<string> {
  const name = `${accountId}:${tenantId}:${spaceId}:${externalId}`;
  const bytes = new Uint8Array(16 + new TextEncoder().encode(name).length);
  bytes.set(bytesOfUuid(NAMESPACE));
  bytes.set(new TextEncoder().encode(name), 16);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', bytes)).slice(0, 16);
  digest[6] = (digest[6] & 0x0f) | 0x50; // version 5
  digest[8] = (digest[8] & 0x3f) | 0x80; // variant 10
  const hex = hexOf(digest);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The nearest of `REMINDER_OFFSETS` to `minutes`, ties toward the smaller. */
export function snapOffset(minutes: number): number {
  return REMINDER_OFFSETS.reduce((best, offset) => {
    const [bestGap, gap] = [Math.abs(best - minutes), Math.abs(offset - minutes)];
    return gap < bestGap || (gap === bestGap && offset < best) ? offset : best;
  });
}

/** RFC 5545 (`EKReminder::priority`'s own doc): 1–4 high, 5 medium, 6–9 low, 0 (none) medium. */
export function mapPriority(raw: number): 'high' | 'medium' | 'low' {
  if (raw >= 1 && raw <= 4) return 'high';
  if (raw >= 6 && raw <= 9) return 'low';
  return 'medium';
}

/**
 * `dueDate`/`dueTime` from the Rust date-components shape, or both null with
 * no due date at all. Hour is the more significant field: present with no
 * minute reads as `:00`; a minute with no hour is impossible to place, so it
 * is dropped and the reminder reads as all-day.
 */
export function mapDue(item: Pick<ImportReminder, 'dueYear' | 'dueMonth' | 'dueDay' | 'dueHour' | 'dueMinute'>): { dueDate: string | null; dueTime: string | null } {
  if (item.dueYear === null || item.dueMonth === null || item.dueDay === null) return { dueDate: null, dueTime: null };
  const dueDate = `${String(item.dueYear).padStart(4, '0')}-${String(item.dueMonth).padStart(2, '0')}-${String(item.dueDay).padStart(2, '0')}`;
  const dueTime = item.dueHour === null ? null : `${String(item.dueHour).padStart(2, '0')}:${String(item.dueMinute ?? 0).padStart(2, '0')}`;
  return { dueDate, dueTime };
}

/**
 * Alarms → `ReminderSpec[]`, deduplicated and capped at five — `setReminders`'s
 * own rule (`write.ts`'s docblock). A relative alarm's `offsetSeconds` is
 * negative (seconds before the due date): converted to positive minutes and
 * snapped to `REMINDER_OFFSETS`; an absolute one keeps its epoch second as an
 * ISO instant.
 */
export function mapReminders(alarms: ImportAlarm[]): ReminderSpec[] {
  const specs: ReminderSpec[] = [];
  const seen = new Set<string>();
  for (const alarm of alarms) {
    const spec: ReminderSpec | null = alarm.at !== null
      ? { at: new Date(alarm.at * 1000).toISOString() }
      : alarm.offsetSeconds !== null
        ? { offset: snapOffset(Math.round(-alarm.offsetSeconds / 60)) }
        : null;
    if (spec === null) continue;
    const key = JSON.stringify(spec);
    if (seen.has(key)) continue;
    seen.add(key);
    specs.push(spec);
    if (specs.length >= 5) break;
  }
  return specs;
}

export interface ImportSummary {
  imported: number;
  alreadyThere: number;
  repeatsNotCarried: number;
}

/**
 * A reminder's raw title → the task's `title` (never empty, never over
 * {@link TITLE_MAX}) and what to prepend to the description, if anything.
 * Trimmed first; an empty result falls back to `desktop_reminders_import_untitled`
 * rather than reaching the server as `''`, which `tasks.title` accepts but no
 * board should draw a blank row for. A title past {@link TITLE_MAX} is cut
 * there — never silently dropped — and the overflow is carried into the
 * description instead of lost.
 */
export function mapTitle(raw: string): { title: string; overflow: string | null } {
  const trimmed = raw.trim();
  const named = trimmed === '' ? t('desktop_reminders_import_untitled') : trimmed;
  if (named.length <= TITLE_MAX) return { title: named, overflow: null };
  return { title: named.slice(0, TITLE_MAX), overflow: named.slice(TITLE_MAX) };
}

/**
 * Any row already carrying `token` for `tenantId` — synced (positive id) or
 * still local-only and unsynced (negative id). {@link realIdFor} answers
 * `null` for the negative case BY DESIGN (its own docblock: it names the REAL
 * id after sync, for an attachment upload); using it alone here would let a
 * re-import in the same offline session, before the first import's creates
 * sync, re-queue duplicate `task.create`/`task.reminders` writes.
 */
async function alreadyQueuedOrSynced(db: Db, tenantId: number, token: string): Promise<boolean> {
  const row = await db.get<{ id: number }>('select id from tasks where tenant_id = ? and client_token = ?', [tenantId, token]);
  return row !== null;
}

/**
 * The module-level single-flight guard (MED-4): a second call arriving while
 * one is still running does not start a second, overlapping import — it
 * waits for and returns the SAME summary the run already in flight produces,
 * `coalesce()`'s (`chrome/localEvents.ts`) sibling for a call that has a
 * result to hand back rather than firing and forgetting.
 *
 * ponytail: one flight for the whole module, not one per (db, tenant,
 * space) — a second call for a genuinely different board while the first is
 * still running would wait on the wrong run. `RemindersImport.tsx` has one
 * Import button behind one `busy` flag, so that never happens today; key
 * `inFlight` by db+tenant+space if a second concurrent call site appears.
 */
let inFlight: Promise<ImportSummary> | null = null;

export async function importReminders(
  db: Db, accountId: string, tenantId: number, spaceId: number, items: ImportReminder[], now?: number,
): Promise<ImportSummary> {
  if (inFlight !== null) return inFlight;
  const run = runImport(db, accountId, tenantId, spaceId, items, now).finally(() => { inFlight = null; });
  inFlight = run;
  return run;
}

/**
 * One reminder → one `task.create` (+ `task.reminders` when it carries an
 * alarm), skipped when already queued or synced — a re-import is a no-op,
 * even before the first import's creates have synced. `task.create`'s args
 * are built by hand (see this file's own docblock) rather than through
 * `createTask()`.
 */
async function runImport(
  db: Db, accountId: string, tenantId: number, spaceId: number, items: ImportReminder[], now?: number,
): Promise<ImportSummary> {
  const summary: ImportSummary = { imported: 0, alreadyThere: 0, repeatsNotCarried: 0 };
  for (const item of items) {
    const token = await externalToken(accountId, tenantId, spaceId, item.id);
    if (await alreadyQueuedOrSynced(db, tenantId, token)) {
      summary.alreadyThere++;
      continue;
    }
    const { dueDate, dueTime } = mapDue(item);
    const { title, overflow } = mapTitle(item.title);
    const args: Record<string, unknown> = { space_id: spaceId, title, client_token: token };
    const description = [overflow, item.notes].filter((part): part is string => part !== null).join('\n\n');
    if (description !== '') args.description = description;
    if (dueDate !== null) args.due_date = dueDate;
    if (dueTime !== null) args.due_time = dueTime;
    args.priority = mapPriority(item.priority);

    const created: Appended = await append(db, { tenantId, type: 'task.create', args }, now);
    summary.imported++;
    if (item.hasRecurrenceRules) summary.repeatsNotCarried++;

    const reminders = mapReminders(item.alarms);
    if (reminders.length > 0 && created.mintedLocalId !== null) {
      await setReminders(db, tenantId, created.mintedLocalId, reminders, now);
    }
  }
  return summary;
}
