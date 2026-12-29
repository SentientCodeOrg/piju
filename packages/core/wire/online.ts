/**
 * The eight online verbs from the ⋯ menu — duplicate, follow-up, convert to
 * sub-task/note/space, transfer, and the two pickers that feed them.
 *
 * ⚠️ THESE HAVE NO OFFLINE STORY. Each one runs against the server's live
 * copy of the task — `duplicate()` reads its current title, `reparent()`
 * checks the live tree depth — so there is no local apply to queue and no
 * replay to reconcile. A queued edit to the SAME task must land first, which
 * is why {@link act} refuses up front while {@link isPending} is true, same
 * as an id this device minted locally and the server has never seen (a
 * negative id — see `store/queue.ts`).
 */

import { isPending } from '../store/apply';
import type { Db } from '../store/db';
import type { Pickable, Uploader } from './attachments';
import { withAiConsent } from './aiConsent';
import { IDEMPOTENCY_HEADER, TENANT_HEADER, type Transport } from './types';

export class OnlineError extends Error {
  readonly status: number | null;
  readonly body: unknown;

  constructor(message: string, status: number | null = null, body: unknown = undefined) {
    super(message);
    this.name = 'OnlineError';
    this.status = status;
    this.body = body;
  }
}

/** Refused before any request went out — see the file's header. */
export class OnlineRefused extends Error {
  readonly code: 'pending' | 'unsent';

  constructor(code: 'pending' | 'unsent', message: string) {
    super(message);
    this.name = 'OnlineRefused';
    this.code = code;
  }
}

export const ACT_VERBS = ['duplicate', 'follow-up', 'parent', 'to-space', 'transfer', 'to-note',
  // The drawer's own online acts (desktop batch 2e): the web's `/items/{id}/…` of the same name.
  'move-to-space', 'labels/create', 'timer/start', 'update', 'merge'] as const;
export type ActVerb = (typeof ACT_VERBS)[number];

export interface DuplicateResult {
  task_id: number;
}

export interface FollowUpResult {
  task_id: number;
}

export interface ReparentResult {
  parent_task_id: number | null;
  section_id: number | null;
}

export interface ToSpaceResult {
  space_id: number;
  url: string;
}

export interface ToNoteResult {
  note_id: number;
  url: string;
}

/** `transfer` and `move-to-space` answer with nothing but the envelope. */
export type TransferResult = Record<string, never>;

/** `labels/create` — the label it made and attached. */
export interface NewLabelResult {
  label: { id: number; name: string; color: string | null };
}

export type ActResult<V extends ActVerb> = V extends 'duplicate'
  ? DuplicateResult
  : V extends 'follow-up'
    ? FollowUpResult
    : V extends 'parent'
      ? ReparentResult
      : V extends 'to-space'
        ? ToSpaceResult
        : V extends 'to-note'
          ? ToNoteResult
          : V extends 'labels/create'
            ? NewLabelResult
            : V extends 'transfer' | 'move-to-space'
              ? TransferResult
              : Record<string, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorMessage(body: unknown, status: number): string {
  return isRecord(body) && typeof body.error === 'string' ? body.error : `The server answered ${status}.`;
}

async function refuseIfUnsendable(db: Db, tenantId: number, taskId: number): Promise<void> {
  if (taskId < 0) {
    throw new OnlineRefused('unsent', `Task ${taskId} has not reached the server yet.`);
  }

  if (await isPending(db, tenantId, taskId)) {
    throw new OnlineRefused('pending', `Task ${taskId} still has queued writes; this verb runs against the server's own copy.`);
  }
}

/**
 * One of the task's mutating verbs — `POST /api/v1/tasks/{task}/{verb}`, plus
 * `X-Idempotency-Key` so a lost reply and a retry cannot mint two rows.
 */
export async function act<V extends ActVerb>(
  transport: Transport,
  db: Db,
  tenantId: number,
  taskId: number,
  verb: V,
  body: Record<string, unknown>,
  idempotencyKey: string
): Promise<ActResult<V>> {
  await refuseIfUnsendable(db, tenantId, taskId);

  return (await post(transport, tenantId, `tasks/${taskId}/${verb}`, body, idempotencyKey)) as ActResult<V>;
}

/**
 * One online write that names no task in its path — a comment's pin, the
 * reader's own timer — `POST /api/v1/{path}` with the same headers as {@link act}.
 */
export async function post(
  transport: Transport,
  tenantId: number | null,
  path: string,
  body: Record<string, unknown>,
  idempotencyKey: string
): Promise<Record<string, unknown>> {
  const response = await withAiConsent(transport, () => transport({
    method: 'POST',
    path: `/api/v1/${path}`,
    headers: {
      // Null names no workspace: the row names it, and the server `actIn()`s off it (the bin).
      ...(tenantId === null ? {} : { [TENANT_HEADER]: String(tenantId) }),
      [IDEMPOTENCY_HEADER]: idempotencyKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body,
  }));

  if (response.status < 200 || response.status >= 300) {
    throw new OnlineError(errorMessage(response.body, response.status), response.status, response.body);
  }

  if (!isRecord(response.body) || response.body.success !== true) {
    throw new OnlineError('The server answered without success: true.', response.status, response.body);
  }

  return response.body;
}

export interface SpaceOption {
  id: number;
  name: string;
  color: string | null;
  teams: { id: number; name: string }[];
  [key: string]: unknown;
}

export interface TransferSpaceOption extends SpaceOption {
  workspace: string | null;
  workspace_id: number;
}

export interface SpaceOptionsResult {
  spaces: SpaceOption[];
  transfer_spaces: TransferSpaceOption[];
  has_subtasks: boolean;
  workspace: string | null;
  several_workspaces: boolean;
  is_personal: boolean;
  personal_workspace_id: number;
}

export interface ParentOption {
  id: number;
  title: string;
}

export interface ParentOptionsResult {
  options: ParentOption[];
}

/** One online read, `GET /api/v1/tasks/{task}{rest}`. */
async function getOptions<T>(transport: Transport, tenantId: number, taskId: number, rest: string): Promise<T> {
  const response = await transport({
    method: 'GET',
    path: `/api/v1/tasks/${taskId}${rest}`,
    headers: {
      [TENANT_HEADER]: String(tenantId),
      Accept: 'application/json',
    },
  });

  if (response.status !== 200) {
    throw new OnlineError(errorMessage(response.body, response.status), response.status, response.body);
  }

  if (!isRecord(response.body) || response.body.success !== true) {
    throw new OnlineError('The server answered without success: true.', response.status, response.body);
  }

  return response.body as unknown as T;
}

/** `GET /api/v1/tasks/{task}/space-options` — the Add-to-board and Transfer pickers. */
export function spaceOptions(transport: Transport, tenantId: number, taskId: number): Promise<SpaceOptionsResult> {
  return getOptions<SpaceOptionsResult>(transport, tenantId, taskId, '/space-options');
}

/** `GET /api/v1/tasks/{task}/parent-options` — the convert-to-sub-task picker. */
export function parentOptions(transport: Transport, tenantId: number, taskId: number): Promise<ParentOptionsResult> {
  return getOptions<ParentOptionsResult>(transport, tenantId, taskId, '/parent-options');
}

/**
 * `GET /api/v1/tasks/{task}` — the web drawer's own read (`detailPayload()`),
 * for what a device store does not hold: the activity timeline, the time list
 * and the reader's run, move targets, the source, comment pins. Typed only as
 * far as the desktop drawer reads it.
 */
export interface TaskDetail {
  ai_steps_enabled?: boolean;
  task: {
    move_targets: { id: number; name: string }[];
    source_url: string | null;
    approval_status: string | null;
    comments: { id: number; pinned: boolean; pinned_by_name: string | null }[];
    time_entries: { id: number; minutes: number; entry_date: string; note: string | null; who: string; viewer_can_delete: boolean }[];
    time_total_minutes: number;
    time_run: { task_id: number; started_at: string; elapsed_seconds?: number; paused?: boolean; unattended?: boolean; proposed_minutes?: number | null } | null;
    viewer_can_log_time: boolean;
  };
  timeline: { id?: number | null; icon: string; text: string; actor: string; at: string | null; label?: string | null; stamp?: string | null; type?: string | null }[];
  timeline_limit: number;
  timeline_more: boolean;
  /** This reader's saved feed filter; absent from an older server. */
  history_filter?: 'all' | 'comments';
}

export function detail(transport: Transport, tenantId: number, taskId: number): Promise<TaskDetail> {
  return getOptions<TaskDetail>(transport, tenantId, taskId, '');
}

/** `GET /api/v1/tasks/{task}/access` — who can see it, per board (`accessPanel()`). */
export interface AccessResult {
  spaces: { id: number; name: string; color?: string | null; is_home: boolean; readers?: number[] }[];
  people: Record<string, { id: number; name: string; initials: string; avatar: string | null }>;
}

export function access(transport: Transport, tenantId: number, taskId: number): Promise<AccessResult> {
  return getOptions<AccessResult>(transport, tenantId, taskId, '/access');
}

/** One task a merge may fold in, with the board it is on (`TaskController::mergeOptions()`). */
export interface MergeOption {
  id: number;
  title: string;
  done: boolean;
  space: string;
}

/** `GET /api/v1/tasks/{task}/merge-options?q=` — the tasks a merge may fold in. */
export function mergeOptions(transport: Transport, tenantId: number, taskId: number, query: string): Promise<{ options: MergeOption[] }> {
  return getOptions(transport, tenantId, taskId, `/merge-options?q=${encodeURIComponent(query)}`);
}

/** `GET /api/v1/tasks/{task}/merge-preview?from=` — what folding `from` in would move. */
export function mergePreview(transport: Transport, tenantId: number, taskId: number, from: number): Promise<{ moved: Record<string, unknown>; survivor: string; absorbed: string }> {
  return getOptions(transport, tenantId, taskId, `/merge-preview?from=${from}`);
}

/** One row of the drawer's History — `TaskController::history()`'s `timeline`. */
export interface TaskTimelineRow {
  /** The event's id: what `history()` takes as `before` to read the page older than it. */
  id?: number | null;
  icon: string;
  text: string;
  actor: string;
  at: string | null;
  label?: string | null;
  stamp?: string | null;
  type?: string | null;
}

/**
 * `GET /api/v1/tasks/{task}/history` — the drawer's own Activity (A2, D6).
 * `before` is an event id: the page of changes strictly older than it; `beforeAt` is that
 * event's `stamp`, which lets the server go on if the event was purged since.
 * Online-only, `mergeOptions`' reason: a device holds no local copy of a
 * task's whole history to draw offline.
 */
export function history(
  transport: Transport, tenantId: number, taskId: number, before?: number, beforeAt?: string | null
): Promise<{ timeline: TaskTimelineRow[]; timeline_limit: number; timeline_more: boolean; history_filter?: 'all' | 'comments' }> {
  const asked = before === undefined ? '' : `?before=${before}${beforeAt ? `&before_at=${encodeURIComponent(beforeAt)}` : ''}`;

  return getOptions(transport, tenantId, taskId, `/history${asked}`);
}

/**
 * `GET /api/v1/{path}` — a read that names no task: Stats and Goals (D16 of
 * the mobile web-parity plan), each the web screen's own props as JSON.
 * Online-only: a report over the whole history has no device copy.
 */
export async function read<T>(
  transport: Transport,
  path:
    | 'stats'
    | 'account/goals'
    | `trash${string}`
    | `activity?days=${number}${string}`
    | `plan/facts?day=${string}`
    | `habits/${'diary' | 'ledger'}${string}`
    // The day/week close drawers (mobile web-parity F) — `DayCloseController`/
    // `WeekCloseController`'s own facts reads, mounted with no tenant header:
    // both act for `Auth::id()` alone, `DayCloseController.php`'s own docblock.
    | `plan/close/facts?day=${string}`
    | `plan/week/facts?monday=${string}`
    // The New space dialog's options (`?tenant_id=` re-reads under another workspace).
    | `spaces/${string}`
    // The Home checklist (and links/badges) the phone does not keep locally.
    | `home/extras${string}`
    // A note's History (D2 of the notes bigger-items plan): online-only, never synced.
    | `notes/${number}/versions${'' | `/${number}`}`
    // A note's public-share state, and the folders this reader may share (the share sheet's reads).
    | `notes/${number}/share`
    // The phone's Move to space picker: the boards this note may go to.
    | `notes/${number}/space-options`
    | 'notes/folders/shares'
): Promise<T> {
  const response = await transport({ method: 'GET', path: `/api/v1/${path}`, headers: { Accept: 'application/json' } });

  if (response.status !== 200) {
    throw new OnlineError(errorMessage(response.body, response.status), response.status, response.body);
  }

  return response.body as T;
}

/**
 * Save the reader's goals, or reset them with `values: null` —
 * `POST /api/v1/account/goals[/reset]`. A refused number answers 422 with the
 * request's own `errors`; any other failure throws.
 */
export async function writeGoals(
  transport: Transport, values: Record<string, unknown> | null, idempotencyKey: string
): Promise<{ ok: boolean; message: string; errors?: Record<string, string[]> }> {
  const response = await transport({
    method: 'POST',
    path: values === null ? '/api/v1/account/goals/reset' : '/api/v1/account/goals',
    headers: { [IDEMPOTENCY_HEADER]: idempotencyKey, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: values ?? {},
  });

  if (response.status === 422 && isRecord(response.body)) {
    return { ok: false, message: String(response.body.message ?? ''), errors: response.body.errors as Record<string, string[]> };
  }

  if (response.status !== 200 || !isRecord(response.body)) {
    throw new OnlineError(errorMessage(response.body, response.status), response.status, response.body);
  }

  return { ok: response.body.ok === true, message: String(response.body.message ?? '') };
}

/**
 * One row of `GET /api/v1/activity` — the sync feed's own shape
 * (`TaskActivityFeed::wireRows()`): the sentence in the reader's locale with
 * every person written `{p:ID}`, resolved through the answer's own
 * `activity_people` exactly as a synced row is.
 *
 * ⚠️ `tenant_id` IS THIS READ'S OWN ADDITION — `wireRows($rows, true)`,
 * `ActivityController::online()`'s only caller passing that flag. The sync
 * feed's own rows never carry it (a synced row is written under its own
 * workspace's local store already); an online row has no local task to join
 * back to its workspace, so the wire carries the id the row was read under.
 */
export interface OnlineActivityRow {
  id: number;
  tenant_id: number;
  task_id: number | null;
  space_id: number | null;
  actor_id: number | null;
  type: string;
  at: string;
  text: string;
}

/**
 * `GET /api/v1/activity?days=90|365[&cursor=…][&space=…]` — S2 of
 * dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md, the record
 * beyond the device's own 30 days. Online-only, and it never moves the
 * reader's seen mark — asking further back is not looking at the record
 * again (`ActivityController::online()`'s own rule), and neither is paging
 * further back with `cursor`.
 *
 * ⚠️ `more`/`next`, THE WEB PAGE'S OWN "Show more" SHAPE. `next` is opaque —
 * `ActivityController::online()`'s own cursor format — and is handed back
 * unchanged as `cursor` to continue; `more` is false and `next` is null once
 * the record is exhausted.
 */
export function activity(
  transport: Transport, days: 90 | 365, cursor?: string, spaceId?: number | null
): Promise<{ activity: OnlineActivityRow[]; activity_people: Record<string, string>; more: boolean; next: string | null }> {
  return read(transport, `activity?days=${days}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}${spaceId != null ? `&space=${spaceId}` : ''}`);
}

/** `PlannerController::facts()`'s answer — the plan head's three server-decided nudges. */
export interface PlanFacts {
  /** Said back, `day` being the day this answer is about — `head()`'s own rule: an answer that lands after the reader has stepped to another day must be droppable. */
  day: string;
  closeNudge: boolean;
  bookend: {
    monday: string;
    isCurrent: boolean;
    openOffered: boolean;
    openNudge: boolean;
    closeOffered: boolean;
    closeNudge: boolean;
    lastMonday: string | null;
    lastOffered: boolean;
    lastNudge: boolean;
    line: string | null;
    more: number;
  };
  weekLine: { label: string; said: string } | null;
}

/**
 * `GET /api/v1/plan/facts?day=YYYY-MM-DD` — the close nudge, the weekly
 * bookend and the week's own sentence, exactly as `PlannerController::show()`
 * composes them for the page itself.
 */
export function planFacts(transport: Transport, day: string): Promise<PlanFacts> {
  return read(transport, `plan/facts?day=${encodeURIComponent(day)}`);
}

/** One diary day — `HabitService::diaryNotesByHabit()`'s row; a noteless day has `note: ''`. */
export interface HabitDiaryDay {
  day: string;
  /** The day in the reader's language, e.g. "Thursday 24 September 2026". */
  dayLabel: string;
  note: string;
  kept: boolean;
  skipped: boolean;
  amount: number;
}

/**
 * `GET /api/v1/habits/diary[?before=Y-m-d]` — the reader's active habits'
 * check-ins, `{habit id: days}` newest first, thirty days ending the day
 * before `before` (default: today, included). `before` in the answer is the
 * next, older page's; null when nothing older is left. Online-only.
 */
export function habitsDiary(
  transport: Transport, before: string | null = null
): Promise<{ diary: Record<string, HabitDiaryDay[]>; before: string | null }> {
  return read(transport, before === null ? 'habits/diary' : `habits/diary?before=${before}`);
}

/** One reward ledger line — `HabitService::ledgerForUser()`. */
export interface HabitLedgerLine {
  habitId: number;
  habitTitle: string;
  day: string;
  reason: string;
  kind: 'credit' | 'debit';
  amount: number;
  signedAmount: number;
  /** Signed, in the reader's currency: `HabitReward::format()`. */
  label: string;
}

/**
 * `GET /api/v1/habits/ledger` — the web's reward ledger (the latest 30 lines,
 * settled first) and the stock quote catalogue. Online-only.
 */
export function habitsLedger(
  transport: Transport
): Promise<{ ledger: HabitLedgerLine[]; quoteCatalogue: { key: string; body: string }[] }> {
  return read(transport, 'habits/ledger');
}

/** What the bin can hold. */
export type BinKind = 'task' | 'note';

/** One row of the bin — `TaskTrashService::deletedFor()`. */
export interface BinItem {
  /** Absent from an older server: a task. */
  kind?: 'task' | 'note';
  id: number;
  title: string;
  space_name: string;
  subtask_count: number;
  deleted_by: string | null;
  deleted_by_you: boolean;
  days_left: number | null;
  viewer_can_restore: boolean;
}

/**
 * `GET /api/v1/trash[?q=][&space_id=]` — the web bin's own list, every
 * workspace the reader is in, or — with `spaceId` — one board's own (the
 * desktop board tab's "T" — `TrashController::index()`'s `api.*` branch).
 * Online-only: the bin is not in the feed.
 */
export function bin(transport: Transport, term: string | null, spaceId?: number, kinds?: BinKind[]): Promise<{ items: BinItem[]; term: string | null; retentionDays: number; maxSearch: number }> {
  // encodeURIComponent, not URLSearchParams: the latter writes a space as `+`, a wire change f820f351 never meant.
  const query = [
    ...(term !== null && term !== '' ? [`q=${encodeURIComponent(term)}`] : []),
    ...(spaceId !== undefined ? [`space_id=${spaceId}`] : []),
    // Notes are listed only when asked for; a caller that sends none never sees one.
    ...(kinds !== undefined && kinds.length > 0 ? [`kinds=${kinds.join(',')}`] : []),
  ].join('&');

  return read(transport, (query === '' ? 'trash' : `trash?${query}`) as `trash${string}`);
}

/**
 * The bin's four writes — `POST /api/v1/tasks/{id}/restore|purge`,
 * `/trash/bulk` and `/trash/empty` — each the web's own, answering its tally.
 * A refusal throws {@link OnlineError} carrying the server's sentence.
 *
 * ⚠️ `empty`'S OWN `spaceId` — `TrashController::empty()` already reads
 * `space_id` off the body (`findSpaceOr404()`-resolved) for the web's own
 * per-board "Empty the trash"; restore/purge/bulk resolve per task and need
 * none.
 */
export function binAct(
  transport: Transport,
  act:
    | { restore: number }
    | { purge: number }
    | { restoreNote: number }
    | { purgeNote: number }
    | { bulk: 'restore' | 'purge'; ids: number[]; noteIds?: number[]; kinds?: BinKind[] }
    | { empty: true; spaceId?: number; kinds?: BinKind[] },
  idempotencyKey: string
): Promise<Record<string, unknown>> {
  if ('restore' in act) return post(transport, null, `tasks/${act.restore}/restore`, {}, idempotencyKey);
  if ('purge' in act) return post(transport, null, `tasks/${act.purge}/purge`, {}, idempotencyKey);
  if ('restoreNote' in act) return post(transport, null, `notes/${act.restoreNote}/restore`, {}, idempotencyKey);
  if ('purgeNote' in act) return post(transport, null, `notes/${act.purgeNote}/purge`, {}, idempotencyKey);
  // `kinds` gates notes on the server: a body without it never touches one.
  if ('bulk' in act) {
    return post(transport, null, 'trash/bulk', {
      task_ids: act.ids,
      ...(act.noteIds !== undefined ? { note_ids: act.noteIds } : {}),
      ...(act.kinds !== undefined ? { kinds: act.kinds } : {}),
      action: act.bulk,
    }, idempotencyKey);
  }

  return post(transport, null, 'trash/empty', {
    ...(act.spaceId === undefined ? {} : { space_id: act.spaceId }),
    ...(act.kinds !== undefined ? { kinds: act.kinds } : {}),
  }, idempotencyKey);
}

/** A task "Plan with AI" proposes — `TaskPlanExtractor`'s row. */
export interface PlanProposal {
  title: string;
  description?: string;
  due_date?: string;
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  section_id?: number | null;
  label_ids?: number[];
}

/** `TaskAiController::planFromMaterial()`'s answer, a refusal's included. */
export interface PlanAnswer {
  success?: boolean;
  /** A refusal's machine code — `nothing_found`, `rate_limit`. Never drawn. */
  error?: string;
  /** A refusal's sentence, which is what a screen prints. */
  message?: string;
  space_id?: number;
  tasks?: PlanProposal[];
  sections?: { id: number; name: string }[];
  labels?: { id: number; name: string; color?: string }[];
}

/**
 * `POST /api/v1/plan/extract` — the web panel's own read: notes and at most
 * one picked document, turned into proposals. It writes nothing; the tasks
 * kept are created afterwards as ordinary `task.create`s.
 *
 * ⚠️ A REFUSAL IS AN ANSWER, NOT A THROW: its body carries the sentence
 * (`PlanWithAiHost`'s rule — `message`, never `error`). Only no answer at all
 * throws {@link OnlineError}. With a document it goes through the uploader
 * port, because `Transport` carries JSON and multipart is not JSON; one over
 * {@link PLAN_FILE_MAX_BYTES} is refused here as `file_too_big`, unsent.
 */
/**
 * The largest document "Plan with AI" reads — `TaskPlanPrompts::MAX_FILE_BYTES`,
 * under the attachments' own `MAX_BYTES`. The server can narrow it further and
 * says so in its own refusal; this only saves uploading what it will refuse.
 */
export const PLAN_FILE_MAX_BYTES = 5 * 1024 * 1024;

export async function extractPlan(
  transport: Transport,
  spaceId: number,
  text: string,
  idempotencyKey: string,
  document?: { upload: Uploader; baseUrl: string; token: string; file: Pickable },
  tenantId?: number,
): Promise<{ ok: boolean; body: PlanAnswer }> {
  if (document && (document.file.size ?? 0) > PLAN_FILE_MAX_BYTES) {
    return { ok: false, body: { success: false, error: 'file_too_big' } };
  }

  let status: number;
  let body: unknown;

  try {
    const response = await withAiConsent(transport, () => document
      ? document.upload({
        url: `${document.baseUrl}/api/v1/plan/extract`,
        headers: { Accept: 'application/json', Authorization: `Bearer ${document.token}`, [IDEMPOTENCY_HEADER]: idempotencyKey,
          ...(tenantId ? { [TENANT_HEADER]: String(tenantId) } : {}) },
        file: document.file,
        fieldName: 'files[]',
        fields: { space_id: String(spaceId), text },
      })
      : transport({
        method: 'POST',
        path: '/api/v1/plan/extract',
        headers: { [IDEMPOTENCY_HEADER]: idempotencyKey, 'Content-Type': 'application/json', Accept: 'application/json',
          ...(tenantId ? { [TENANT_HEADER]: String(tenantId) } : {}) },
        body: { space_id: spaceId, text },
      }));
    status = response.status;
    body = response.body;
  } catch {
    throw new OnlineError('There was no connection.', null);
  }

  const answer = isRecord(body) ? (body as PlanAnswer) : {};

  return { ok: status >= 200 && status < 300 && answer.success === true, body: answer };
}

/** `NotePresenceController::ping()`'s answer (D5 of the notes bigger-items plan). */
export interface NotePresence {
  /** Other PEOPLE editing it now — never the caller, on any device. */
  editors: { id: number; name: string; client: string }[];
  updated_at: string | null;
  updated_by: number | null;
  updated_by_name: string | null;
  /** Only when `since` was older (any saver, the caller on another device too): the one note, never a full sync. */
  title?: string;
  body?: string;
}

/**
 * `POST /api/v1/notes/{id}/presence` — say "I have this note open" (`editing`:
 * its box has focus) and ask whether its text moved past `since`. Every 10 s,
 * only while the note is open and the window visible.
 */
export async function notePresence(transport: Transport, noteId: number, editing: boolean, since: string | null): Promise<NotePresence> {
  const response = await transport({
    method: 'POST',
    path: `/api/v1/notes/${noteId}/presence`,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: { editing, since },
  });

  if (response.status !== 200 || !isRecord(response.body)) {
    throw new OnlineError(errorMessage(response.body, response.status), response.status, response.body);
  }

  return response.body as unknown as NotePresence;
}
