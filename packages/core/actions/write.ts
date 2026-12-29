/**
 * What a tap writes.
 *
 * ⚠️ EVERY ONE OF THESE IS A QUEUE ROW AND A STORE ROW IN ONE TRANSACTION, via
 * `queue.append()`. Nothing on any screen waits for the network and nothing
 * says "saved" about something it did not write down: the card is changed
 * before the animation finishes, and the queue is what makes it eventually
 * true.
 *
 * ⚠️ AND THE `base` MAP IS BUILT FROM WHAT THE STORE HELD BEFORE THE EDIT.
 * `CarriesEditBase` compares per field, and absent and null are different
 * claims — `{ due_date: null }` says "I last saw no deadline" and is checked,
 * while an absent key claims nothing. So these functions read the row FIRST and
 * name every field they are about to write, nulls included. Building the map
 * afterwards would name the value this device has just invented.
 *
 * ⚠️ ONLY `task.update` AND `task.schedule` TAKE A `base`. The other seven
 * commands have no rule to check one against — a complete is idempotent, a move
 * is relative, a create has nothing to have moved under it — so sending one
 * would be a field the server drops, which reads to the next person as a check
 * that is running when it is not.
 */

import type { Db } from '../store/db';
import { append, type Appended } from '../store/queue';
import { buried, discard } from '../store/queue';
import { currentNoteId, cutPriority } from '../store/apply';
import type { RandomBytes } from '../wire/batch';
import type { CommandType, RecurrenceRule } from '../wire/types';
import type { ReminderSpec } from '../store/reminders';
import { shiftPlan } from '../when/shift';
import { deviceClock, type Clock } from '../when/clock';
import { due, phaseAt, RUNAWAY_MINUTES, type FocusRun } from '../when/focusRun';
import { clearFocusRun, defaultWorkspaceOf, markFocusRunFiled, readFocusRun, storedFocusPrefs, task } from '../store/store';
import { ROLE_RANK, strongestRole, taskRoles } from '../view/drawer';
import type { CaptureValues } from '../capture/parse';
import { PIN_LIMIT, pinnedOf } from '../view/flags';
import type { RailLayout } from '../view/railLayout';

/** The columns `task.update` writes. */
export interface Edits {
  title?: string;
  description?: string | null;
  priority?: string | null;
}

/** The columns `task.schedule` writes, all four of them at once. */
export interface Schedule {
  start_date?: string | null;
  due_date?: string | null;
  due_time?: string | null;
  duration_minutes?: number | null;
}

interface Held {
  [column: string]: string | number | null;
}

/**
 * What the store held for exactly the fields about to be written.
 *
 * ⚠️ READ BEFORE THE APPEND, ALWAYS. `append()` applies the overlay inside its
 * own transaction, so a base read afterwards would name the reader's own unsent
 * value — the server would compare its current value against a value only this
 * device has ever held and refuse an edit nobody conflicted with.
 */
async function baseFor(db: Db, tenantId: number, taskId: number, fields: string[]): Promise<Held> {
  if (fields.length === 0) {
    return {};
  }

  const row = await db.get<Held>(
    `select ${fields.join(', ')} from tasks where tenant_id = ? and id = ?`,
    [tenantId, taskId]
  );

  const base: Held = {};

  for (const field of fields) {
    base[field] = row ? (row[field] ?? null) : null;
  }

  return base;
}

export async function completeTask(db: Db, tenantId: number, taskId: number, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'task.complete', args: { task_id: taskId } }, now);
}

export async function reopenTask(db: Db, tenantId: number, taskId: number, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'task.reopen', args: { task_id: taskId } }, now);
}

export async function editTask(
  db: Db,
  tenantId: number,
  taskId: number,
  edits: Edits,
  now?: number,
  /**
   * What the reader edited FROM, per field, where that is not the store's
   * text now: a rich box left alone while a pull moved the store under it.
   * Without it the server sees `base == current` and a remote edit is lost.
   */
  from: Held = {},
  /**
   * A live room's description left with text it never stored (collab plan §4.5, P6): the
   * server answers a conflict (`yours`) unless the description already says it, whatever the
   * base. Never folded into another description save (`collapse()`: the names differ).
   */
  fork?: true
): Promise<Appended> {
  const named = Object.keys(edits);
  const base = { ...await baseFor(db, tenantId, taskId, named), ...from };

  return append(db, { tenantId, type: 'task.update', args: { task_id: taskId, ...edits, base, ...(fork === true && edits.description !== undefined ? { fork: true } : {}) } }, now);
}

/**
 * ⚠️ ONE COMMAND CARRYING ALL FOUR COLUMNS, never four commands. The four are a
 * single decision — "this happens on Friday at nine for an hour and a half" —
 * and splitting it gives four chances to half-apply it, four refusals to
 * explain, and an intermediate state (a time on no day) the reader never asked
 * for.
 */
export async function scheduleTask(
  db: Db,
  tenantId: number,
  taskId: number,
  schedule: Schedule,
  now?: number
): Promise<Appended> {
  const named = Object.keys(schedule);
  const base = await baseFor(db, tenantId, taskId, named);

  return append(db, { tenantId, type: 'task.schedule', args: { task_id: taskId, ...schedule, base } }, now);
}

export interface NewTask extends CaptureValues {
  spaceId: number;
  sectionId?: number | null;
  parentTaskId?: number | null;
  /**
   * ⚠️ NOT PARSED, TYPED. The sentence reader eats days, times, lengths and
   * urgency out of a title and deliberately nothing else; a description is
   * prose somebody wrote on purpose, and a parser that tried to find one in a
   * sentence would be guessing at where the title stopped.
   */
  description?: string | null;
  /** Who it is for, from the picker. Nothing in a sentence names a person. */
  assigned_to?: number | null;
  /** Existing labels to link, from the picker. */
  label_ids?: number[] | null;
  /**
   * Names of labels that do not exist yet — `#something` nothing matched,
   * "create it" picked. `CreateTask` resolves them find-or-create inside the
   * create's own transaction, the same as the web's quick add.
   */
  new_labels?: string[] | null;
  source_url?: string | null;
  /** The three fields the sentence's repeat grammar can say — see `TaskRequest`. */
  repeat?: { frequency: string; interval: number; weekdays?: string } | null;
  /**
   * ⚠️ CLIENT-ONLY, NEVER SENT — `createTask` below never copies it into
   * `args`. True when `task.title` already went through the sentence reader
   * (a host's quick-add box parses as it types), so a second host that
   * re-reads an already-parsed title does not eat the words twice. See
   * `apps/desktop/src/actions/commands.ts`.
   */
  parsed?: boolean;
}

/**
 * ⚠️ THE `client_token` IS MINTED BY `append()` AT THE MOMENT THE WRITE IS
 * HELD, not when it is sent, so a create refused and re-sent in a later batch
 * under a different idempotency key still cannot mint two tasks. Nothing here
 * passes one; passing one would be the place that rule got broken.
 *
 * ⚠️ AND A NULL FIELD IS OMITTED RATHER THAN SENT. `CreateTask` takes every one
 * of these as `nullable`, so either would work — but a payload naming five
 * columns the reader never mentioned is a payload the next person has to read
 * to discover it says nothing.
 */
export async function createTask(
  db: Db,
  tenantId: number,
  task: NewTask,
  now?: number,
  random?: RandomBytes
): Promise<Appended> {
  const args: Record<string, unknown> = { space_id: task.spaceId, title: task.title };

  if (task.sectionId !== undefined && task.sectionId !== null) {
    args.section_id = task.sectionId;
  }

  if (task.parentTaskId !== undefined && task.parentTaskId !== null) {
    args.parent_task_id = task.parentTaskId;
  }

  if (task.label_ids && task.label_ids.length > 0) {
    args.label_ids = task.label_ids;
  }

  if (task.new_labels && task.new_labels.length > 0) {
    args.new_labels = task.new_labels;
  }

  if (task.repeat) {
    args.repeat = task.repeat;
  }

  if (task.source_url) args.source_url = task.source_url;

  for (const [key, value] of [
    ['description', task.description],
    ['assigned_to', task.assigned_to],
    ['due_date', task.due_date],
    ['due_time', task.due_time],
    ['duration_minutes', task.duration_minutes],
    ['priority', task.priority],
  ] as const) {
    if (value !== null && value !== undefined) {
      args[key] = value;
    }
  }

  return append(db, { tenantId, type: 'task.create', args }, now, random);
}

/**
 * Give a task to somebody, or take it back off them.
 *
 * ⚠️ NULL IS "NOBODY", AND IT IS A REAL CHOICE RATHER THAN A CLEARED FIELD.
 * `AssignTask` takes `assigned_to` as nullable precisely so unassigning is
 * something a person can say; a picker with no way back would make the first
 * mis-tap permanent.
 *
 * ⚠️ AND THERE IS NO `base`. `task.assign` has no edit-base rule on the server
 * — the last write wins, which is what makes it idempotent under replay — so
 * sending one would be a field the server drops, reading to the next person as
 * a check that is running when it is not.
 *
 * ⚠️ THE SERVER MAY STILL REFUSE IT. `AssigneeHasNoAccess` is a 422 with the
 * person and the board named: assignment does not grant access, so somebody
 * outside the board's roster cannot hold its work. The directory this client
 * offers from is `adminsWhoCanView()` for exactly that reason, so the refusal
 * should be unreachable from the picker — and it is still drawn in the tray if
 * a roster changed while the phone was offline.
 */
export async function assignTask(
  db: Db,
  tenantId: number,
  taskId: number,
  assigneeId: number | null,
  now?: number
): Promise<Appended> {
  return append(db, { tenantId, type: 'task.assign', args: { task_id: taskId, assigned_to: assigneeId } }, now);
}

export interface Move {
  /** The board being dropped onto. Left out, the card stays where it lives. */
  spaceId?: number;
  /** Explicit null moves it out of every section. */
  sectionId?: number | null;
  /** The card it lands after, or the one it lands before. */
  afterId?: number;
  beforeId?: number;
  /** `start` or `end`, which is the whole of `MoveTask`'s absolute vocabulary. */
  at?: 'start' | 'end';
}

/**
 * ⚠️ `at` IS `start` OR `end`, AND A RANK IS NEVER SENT. `MoveTask` validates
 * it against exactly those two, and the client computes its own optimistic rank
 * from the neighbours it can see — see `apply.ts`'s `drawMove`. A phone that
 * sent a rank would be telling the server an order it had not agreed to.
 */
export async function moveTask(db: Db, tenantId: number, taskId: number, move: Move, now?: number): Promise<Appended> {
  const args: Record<string, unknown> = { task_id: taskId };

  if (move.spaceId !== undefined) {
    args.space_id = move.spaceId;
  }

  if (move.sectionId !== undefined) {
    args.section_id = move.sectionId;
  }

  if (move.afterId !== undefined) {
    args.after_id = move.afterId;
  } else if (move.beforeId !== undefined) {
    args.before_id = move.beforeId;
  } else {
    args.at = move.at ?? 'end';
  }

  return append(db, { tenantId, type: 'task.move', args }, now);
}

/**
 * Put a task in a section of the reader's own personal board, for My tasks —
 * `task.place`, the web's `POST /mine/items/{id}/place`. Never moves the task
 * on any board; entering a done section completes it, leaving one reopens it.
 *
 * @param tenantId The TASK's workspace — the section may be in another one.
 * @param sectionId A personal-board section, or null for "No section".
 * @param between The rows it lands between, as a drag names them; none is the end.
 */
export async function placeTask(
  db: Db,
  tenantId: number,
  taskId: number,
  sectionId: number | null,
  now?: number,
  between: { afterId?: number | null; beforeId?: number | null } = {}
): Promise<Appended> {
  const { afterId = null, beforeId = null } = between;
  // The server refuses a drop that names neighbours AND an anchor.
  const place = afterId === null && beforeId === null ? { at: 'end' }
    : { ...(afterId === null ? {} : { after_id: afterId }), ...(beforeId === null ? {} : { before_id: beforeId }) };

  return append(db, { tenantId, type: 'task.place', args: { task_id: taskId, section_id: sectionId, ...place } }, now);
}

/** The reader's own labels on a task, the whole set — `task.mine_labels`. */
export async function setMineLabels(
  db: Db,
  tenantId: number,
  taskId: number,
  labelIds: number[],
  now?: number
): Promise<Appended> {
  return append(db, { tenantId, type: 'task.mine_labels', args: { task_id: taskId, label_ids: labelIds } }, now);
}

/**
 * The reader's own reminders on a task, the whole set — `task.reminders`,
 * the web's `PUT /items/{id}/reminders`. Each is `{offset}` (minutes before
 * due) or `{at}` (ISO 8601); at most five, the server's rule.
 */
export async function setReminders(
  db: Db,
  tenantId: number,
  taskId: number,
  reminders: ReminderSpec[],
  now?: number
): Promise<Appended> {
  return append(db, { tenantId, type: 'task.reminders', args: { task_id: taskId, reminders } }, now);
}

/** {@link setTaskFlags} refused a thirteenth live pin locally, before the queue. */
export class PinLimitReached extends Error {
  constructor() {
    super(`At most ${PIN_LIMIT} tasks can be pinned.`);
    this.name = 'PinLimitReached';
  }
}

/**
 * The reader's own pin, snooze or someday — `task.flags`, the web's
 * `POST /mine/items/{id}/flags`. An absent key is unchanged, null/false clears;
 * setting one state clears the others. A new pin past {@link PIN_LIMIT} live
 * ones (counted as {@link pinnedOf} does) throws {@link PinLimitReached} and
 * queues nothing.
 */
export async function setTaskFlags(
  db: Db,
  tenantId: number,
  taskId: number,
  flags: { pinned?: boolean | null; snoozed_until?: string | null; parked?: boolean | null },
  now?: number
): Promise<Appended> {
  if (flags.pinned) {
    const pins = await pinnedOf(db);

    if (!pins.some((pin) => pin.tenant_id === tenantId && pin.task_id === taskId) && pins.length >= PIN_LIMIT) {
      throw new PinLimitReached();
    }
  }

  return append(db, { tenantId, type: 'task.flags', args: { task_id: taskId, ...flags } }, now);
}

/**
 * Every label on a task, the whole set — `task.labels`, the web's
 * `POST /items/{id}/labels`. Picking one from the board's existing labels
 * sends the complete list back, same as removing one does (`TaskSurface.tsx`'s
 * own `onPickLabel`/`onRemoveLabel`); there is no add/remove pair on the wire.
 */
export async function setTaskLabels(
  db: Db,
  tenantId: number,
  taskId: number,
  labelIds: number[],
  now?: number
): Promise<Appended> {
  return append(db, { tenantId, type: 'task.labels', args: { task_id: taskId, label_ids: labelIds } }, now);
}

/**
 * Set or clear a task's repeat rule — `task.repeat`, the web's
 * `POST /items/{id}/recurrence` (A2, D1). `rule: null` (or a rule with a null
 * `frequency`) stops it — the web's own "an empty frequency is stop
 * repeating", unchanged. A state, not a delta, so a replay lands where the
 * first application did.
 */
export async function repeatTask(
  db: Db,
  tenantId: number,
  taskId: number,
  rule: RecurrenceRule | null,
  now?: number
): Promise<Appended> {
  return append(db, { tenantId, type: 'task.repeat', args: { task_id: taskId, rule } }, now);
}

/**
 * Decide an approval task — `task.approve`, the web's `POST /items/{id}/approve`
 * (A2, D5). The outcome is absolute (`Task::APPROVAL_OUTCOMES`), so a replay
 * records one decision, not two.
 */
export async function approveTask(db: Db, tenantId: number, taskId: number, outcome: string, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'task.approve', args: { task_id: taskId, outcome } }, now);
}

/**
 * Withdraw a logged time entry — `time.delete`, the web's
 * `POST /time/{id}/delete` (E, D20). The withdrawal is soft on the server and
 * the feed tombstones it; here the row simply goes.
 */
export async function deleteTimeEntry(db: Db, tenantId: number, entryId: number, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'time.delete', args: { entry_id: entryId } }, now);
}

/**
 * State the amount a named day of a habit holds — `habit.checkin` (C, D14/D15).
 * `tenantId` is the stored habit's (the default workspace's), so a pull of
 * that workspace replays it back over the fresh row. A future day is the
 * server's to refuse.
 */
export async function checkInHabit(db: Db, tenantId: number, habitId: number, day: string, amount: number, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'habit.checkin', args: { habit_id: habitId, day, amount } }, now);
}

/**
 * Home's two rows (dev-docs/2026-10-19-home-week-and-day-focus.md). Both are
 * person-scoped whole states, queued under the DEFAULT workspace whatever the
 * linked task's: one queue drains in order, and only the default pull carries
 * the sets, so `replayQueue` on it lays every queued one back on.
 */
async function dayFocusTenant(db: Db): Promise<number> {
  const tenantId = (await defaultWorkspaceOf(db))?.tenantId;

  if (tenantId === undefined) {
    throw new Error('No workspace is stored yet, so there is nowhere to queue the day focus.');
  }

  return tenantId;
}

/**
 * State the sentence a named day holds — `day.priority`. A null title clears
 * the day, link included. `task` is the SYNCED task it points at (the id is all
 * that is sent); `day` is the device's own today when the reader wrote it.
 *
 * ⚠️ A TEMP (NEGATIVE) ID LINKS NOTHING. The command's args are never re-aimed
 * when the task's own create lands (`taskRefs` is empty), so the server would
 * store the sentence unlinked while the local row kept pointing at the temp id.
 * The sentence is kept, unlinked, on both sides.
 */
export async function setDayPriority(
  db: Db, day: string, title: string | null, task: { tenantId: number; id: number } | null, now?: number
): Promise<Appended> {
  return append(db, {
    tenantId: await dayFocusTenant(db),
    type: 'day.priority',
    args: { day, title: title === null ? null : cutPriority(title), task_id: task !== null && task.id > 0 ? task.id : null },
  }, now);
}

/** State the week's intentions (`monday` is the Monday), `week.intentions`. */
export async function setWeekIntentions(db: Db, monday: string, titles: string[], now?: number): Promise<Appended> {
  return append(db, { tenantId: await dayFocusTenant(db), type: 'week.intentions', args: { monday, titles: titles.map(cutPriority) } }, now);
}

/**
 * Where every other habit verb is queued: the stored habits' workspace — the
 * one `checkInHabit` is handed — else the default. One queue, so a habit made
 * offline stays ahead of everything that names its `-seq`.
 */
async function habitTenant(db: Db): Promise<number> {
  const tenantId = (await db.get<{ tenant_id: number }>('select tenant_id from habits limit 1'))?.tenant_id
    ?? (await defaultWorkspaceOf(db))?.tenantId;

  if (tenantId === undefined) {
    throw new Error('No workspace is stored yet, so there is nowhere to queue the habit.');
  }

  return Number(tenantId);
}

const habitWrite = async (db: Db, type: CommandType, args: Record<string, unknown>, now?: number): Promise<Appended> =>
  append(db, { tenantId: await habitTenant(db), type, args }, now);

/**
 * `habit.create` — the web's form (`HabitsView`'s `habitDraftPayload()`), plus
 * the `starts_on` the phone's today names. Drawn at once under `-seq`; the
 * `client_token` is minted by `append`.
 */
export async function createHabit(db: Db, form: Record<string, unknown>, now?: number): Promise<Appended> {
  return habitWrite(db, 'habit.create', form, now);
}

/** `habit.update` — whichever form fields changed; the rest, the title included, stay as the server has them. */
export async function updateHabit(db: Db, habitId: number, fields: Record<string, unknown>, now?: number): Promise<Appended> {
  return habitWrite(db, 'habit.update', { ...fields, habit_id: habitId }, now);
}

/** `habit.archive`, or `habit.restore` when `archived` is false. */
export async function archiveHabit(db: Db, habitId: number, archived: boolean, now?: number): Promise<Appended> {
  return habitWrite(db, archived ? 'habit.archive' : 'habit.restore', { habit_id: habitId }, now);
}

/** `habit.note` — a named day's note; null or blank clears it. The day needs a check-in. */
export async function noteHabit(db: Db, habitId: number, day: string, note: string | null, now?: number): Promise<Appended> {
  return habitWrite(db, 'habit.note', { habit_id: habitId, day, note }, now);
}

/** A section's name as `SectionRequest` takes it: trimmed, at most 120 characters (not UTF-16 units), never empty. */
function sectionName(raw: string): string {
  const name = [...raw.trim()].slice(0, 120).join('');

  if (!name) throw new Error('A section needs a name.');

  return name;
}

/** `section.create` — appended after the board's last section; the made id is `-seq` until it settles. */
export async function createSection(db: Db, tenantId: number, spaceId: number, name: string, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'section.create', args: { space_id: spaceId, name: sectionName(name), is_done_section: false } }, now);
}

export async function renameSection(db: Db, tenantId: number, sectionId: number, name: string, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'section.rename', args: { section_id: sectionId, name: sectionName(name) } }, now);
}

/** `section.reorder` — the whole order of the ids named. */
export async function reorderSections(db: Db, tenantId: number, spaceId: number, ids: number[], now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'section.reorder', args: { space_id: spaceId, section_ids: ids } }, now);
}

export async function deleteSection(db: Db, tenantId: number, sectionId: number, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'section.delete', args: { section_id: sectionId } }, now);
}

/** `section.limit` — null (or nought) is no limit; the prediction clamps as the server does. */
export async function setSectionLimit(db: Db, tenantId: number, sectionId: number, limit: number | null, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'section.limit', args: { section_id: sectionId, limit } }, now);
}

/** `section.colour` — a palette hex, or null for none. */
export async function setSectionColour(db: Db, tenantId: number, sectionId: number, color: string | null, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'section.colour', args: { section_id: sectionId, color } }, now);
}

/** `section.description` — blank clears it. */
export async function setSectionDescription(db: Db, tenantId: number, sectionId: number, description: string | null, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'section.description', args: { section_id: sectionId, description } }, now);
}

/** `section.done` — entering or leaving the board's done sections. */
export async function setSectionDone(db: Db, tenantId: number, sectionId: number, done: boolean, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'section.done', args: { section_id: sectionId, is_done_section: done } }, now);
}

/** `section.duplicate` — `POST /sections/{id}/duplicate`'s own body; the next pull draws the copy. */
export async function duplicateSection(db: Db, tenantId: number, sectionId: number, body: Record<string, unknown>, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'section.duplicate', args: { ...body, section_id: sectionId } }, now);
}

/** `habit.reorder` — the whole order. */
export async function reorderHabits(db: Db, habitIds: number[], now?: number): Promise<Appended> {
  return habitWrite(db, 'habit.reorder', { habit_ids: habitIds }, now);
}

/** `habit.skip` — a named day skipped; a kept day is left kept. */
export async function skipHabit(db: Db, habitId: number, day: string, now?: number): Promise<Appended> {
  return habitWrite(db, 'habit.skip', { habit_id: habitId, day }, now);
}

/** `habit.pause` — paused until a day, or resumed with null. */
export async function pauseHabit(db: Db, habitId: number, until: string | null, now?: number): Promise<Appended> {
  return habitWrite(db, 'habit.pause', { habit_id: habitId, paused_until: until }, now);
}

/** A saved view as the menu makes it — `view.create`'s args, camel-cased. */
export interface NewSavedView {
  name: string;
  /** `ViewPreference::VIEWS`: board|list|calendar|timeline. */
  view: string;
  /** `CalendarWindow::MODES`, kept only with `view = calendar`. */
  mode?: string | null;
  /** Set for a My Tasks view; null (with `spaceId`) for a board's own. */
  scope: string | null;
  /** `ViewState::canonical()`'s query string — `writeViewState()`. */
  state: string;
  isDefault?: boolean;
  /** A board view's board; absent for My Tasks (the personal board). */
  spaceId?: number;
}

/** `view.update`'s acts: any of a name, a layout (`view` and `state` together, `mode` optional) and the star. */
export interface SavedViewEdits {
  name?: string;
  view?: string;
  mode?: string | null;
  state?: string;
  isDefault?: boolean;
}

/**
 * Where a new saved view is queued, `habitTenant`'s model: the board's
 * workspace, else a stored My Tasks view's, else the one holding the personal
 * board, else the default. A wrong guess heals itself: the adopted row drops
 * at that workspace's next pull and arrives in the right one's.
 */
async function viewTenant(db: Db, spaceId?: number): Promise<number> {
  const tenantId = (spaceId !== undefined
    ? (await db.get<{ tenant_id: number }>('select tenant_id from spaces where id = ?', [spaceId]))?.tenant_id
    : (await db.get<{ tenant_id: number }>('select tenant_id from saved_views where scope is not null and shared = 0 order by tenant_id limit 1'))?.tenant_id
      ?? (await db.get<{ tenant_id: number }>('select tenant_id from spaces where is_personal_mine = 1 order by tenant_id limit 1'))?.tenant_id)
    ?? (await defaultWorkspaceOf(db))?.tenantId;

  if (tenantId === undefined) {
    throw new Error('No workspace is stored yet, so there is nowhere to queue the view.');
  }

  return Number(tenantId);
}

/** A stored view's own workspace, so its edits queue behind its create. */
async function savedViewTenant(db: Db, viewId: number): Promise<number> {
  const row = await db.get<{ tenant_id: number }>('select tenant_id from saved_views where id = ?', [viewId]);

  if (!row) {
    throw new Error(`No saved view ${viewId} is stored.`);
  }

  return Number(row.tenant_id);
}

/**
 * `view.create` — drawn at once under `-seq`; the `client_token` is minted by
 * `append`. A board view passes `spaceId` and `scope: null`.
 */
export async function createSavedView(db: Db, saved: NewSavedView, now?: number): Promise<Appended> {
  return append(db, {
    tenantId: await viewTenant(db, saved.spaceId),
    type: 'view.create',
    args: {
      name: saved.name,
      view: saved.view,
      ...(saved.view === 'calendar' && saved.mode ? { mode: saved.mode } : {}),
      ...(saved.spaceId !== undefined ? { space_id: saved.spaceId } : { scope: saved.scope }),
      state: saved.state,
      is_default: saved.isDefault ?? false,
    },
  }, now);
}

/**
 * `view.update` — only the acts named. `view` and `state` travel together or
 * not at all; an unsent `mode` keeps the stored one on calendar.
 */
export async function updateSavedView(db: Db, viewId: number, edits: SavedViewEdits, now?: number): Promise<Appended> {
  if ((edits.view === undefined) !== (edits.state === undefined)) {
    throw new Error('A saved view\'s view and state are written together.');
  }

  return append(db, {
    tenantId: await savedViewTenant(db, viewId),
    type: 'view.update',
    args: {
      view_id: viewId,
      ...(edits.name !== undefined ? { name: edits.name } : {}),
      ...(edits.view !== undefined ? { view: edits.view, state: edits.state } : {}),
      ...(edits.view !== undefined && edits.mode ? { mode: edits.mode } : {}),
      ...(edits.isDefault !== undefined ? { is_default: edits.isDefault } : {}),
    },
  }, now);
}

/** `view.delete`. A replay answered `not_found` is the delete holding. */
export async function deleteSavedView(db: Db, viewId: number, now?: number): Promise<Appended> {
  return append(db, { tenantId: await savedViewTenant(db, viewId), type: 'view.delete', args: { view_id: viewId } }, now);
}

/**
 * Answer one of a board's custom fields on a task — `task.field`, the web's
 * `POST /items/{id}/fields`. A null or empty value clears the answer.
 */
export async function setTaskField(
  db: Db,
  tenantId: number,
  taskId: number,
  fieldId: number,
  value: string | null,
  now?: number
): Promise<Appended> {
  return append(db, { tenantId, type: 'task.field', args: { task_id: taskId, field_id: fieldId, value } }, now);
}

/**
 * The reader follows a task, or stops — `task.follow`, the web's
 * `POST /items/{id}/follow`.
 */
export async function followTask(db: Db, tenantId: number, taskId: number, on: boolean, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'task.follow', args: { task_id: taskId, on } }, now);
}

/**
 * Put somebody on a task, or take them off — `task.followers`, the web's
 * `POST /items/{id}/followers` and `/followers/remove`.
 */
export async function setTaskFollower(
  db: Db,
  tenantId: number,
  taskId: number,
  personId: number,
  on: boolean,
  now?: number
): Promise<Appended> {
  return append(db, { tenantId, type: 'task.followers', args: { task_id: taskId, admin_id: personId, on } }, now);
}

/**
 * `taskId` waits for `blockerId`, or stops — `task.depend`, the web's
 * `POST /items/{id}/depends-on` and `/depends-on/remove`.
 */
export async function dependOn(
  db: Db,
  tenantId: number,
  taskId: number,
  blockerId: number,
  on: boolean,
  now?: number
): Promise<Appended> {
  return append(db, { tenantId, type: 'task.depend', args: { task_id: taskId, blocker_task_id: blockerId, on } }, now);
}

/**
 * Bin a task.
 *
 * @param subtasks The answer to "and its sub-tasks?" — `promote` keeps them as
 *        cards, `delete` takes them. Omitted is the server's default, `delete`,
 *        and sends nothing, so an old server sees the command it always did.
 */
export async function deleteTask(
  db: Db,
  tenantId: number,
  taskId: number,
  now?: number,
  subtasks?: 'delete' | 'promote'
): Promise<Appended> {
  return append(db, {
    tenantId, type: 'task.delete', args: subtasks ? { task_id: taskId, subtasks } : { task_id: taskId },
  }, now);
}

/**
 * Add or withdraw the reader's own reaction.
 *
 * ⚠️ `on` IS THE WANTED STATE, NEVER A TOGGLE — `pinSpace`'s reason: a batch is
 * retried whole, and a toggle replayed after a lost answer undoes itself.
 */
export async function reactToComment(
  db: Db,
  tenantId: number,
  commentId: number,
  emoji: string,
  on: boolean,
  now?: number
): Promise<Appended> {
  return append(db, { tenantId, type: 'comment.react', args: { comment_id: commentId, emoji, on } }, now);
}

/** Put a task on another board of this workspace, its sub-tasks with it unless told otherwise. */
export async function linkSpace(
  db: Db,
  tenantId: number,
  taskId: number,
  spaceId: number,
  options: { sectionId?: number | null; includeSubtasks?: boolean } = {},
  now?: number
): Promise<Appended> {
  const args: Record<string, unknown> = { task_id: taskId, space_id: spaceId };

  if (options.sectionId !== undefined && options.sectionId !== null) {
    args.section_id = options.sectionId;
  }

  if (options.includeSubtasks !== undefined) {
    args.include_subtasks = options.includeSubtasks;
  }

  return append(db, { tenantId, type: 'task.link_space', args }, now);
}

/**
 * Take a task off a board.
 *
 * ⚠️ `confirm` IS SENT ONLY BY {@link removeAnyway}. The first press asks the
 * server whether anybody would lose sight of it; a `needs_confirm` refusal is
 * the question, and the Inbox is where it is answered.
 */
export async function unlinkSpace(
  db: Db,
  tenantId: number,
  taskId: number,
  spaceId: number,
  now?: number
): Promise<Appended> {
  return append(db, { tenantId, type: 'task.unlink_space', args: { task_id: taskId, space_id: spaceId } }, now);
}

export async function setHomeSpace(
  db: Db,
  tenantId: number,
  taskId: number,
  spaceId: number,
  now?: number
): Promise<Appended> {
  return append(db, { tenantId, type: 'task.set_home_space', args: { task_id: taskId, space_id: spaceId } }, now);
}

export async function convertType(
  db: Db,
  tenantId: number,
  taskId: number,
  type: 'task' | 'milestone' | 'approval',
  now?: number
): Promise<Appended> {
  return append(db, { tenantId, type: 'task.type', args: { task_id: taskId, type } }, now);
}

/**
 * Keep a board in the rail, or take it back out.
 *
 * ⚠️ IT SENDS THE STATE IT WANTS, NEVER A TOGGLE, and that is what makes it
 * survive the outbox. A batch is retried WHOLE, so a command before a failure
 * runs twice — a toggle would end where it started, and the reader would watch
 * a board they pinned quietly unpin itself. It is also the shape the web posts,
 * for the reason its own route gives: two people pressing pin at the same
 * moment both mean "pinned".
 *
 * ⚠️ AND THERE IS NO `base`. `CarriesEditBase` has no rule to check one
 * against here — a pin is one person's own row and nobody else can have moved
 * it — so sending one would be a field the server drops, which reads to the
 * next person as a check that is running when it is not.
 */
export async function pinSpace(
  db: Db,
  tenantId: number,
  spaceId: number,
  pinned: boolean,
  now?: number
): Promise<Appended> {
  return append(db, { tenantId, type: 'space.pin', args: { space_id: spaceId, pinned } }, now);
}

/**
 * Put the reader's pins in a new order — the rail's drag and Alt+↑/↓.
 *
 * ⚠️ THE IDS THE RAIL COULD SEE, NOT EVERY PIN. A lens narrowed to one
 * workspace names that workspace's pins only; the rest keep their slots, on
 * the server ({@link import('../store/apply').reorderedPins}'s rule) and here.
 * `tenantId` is only the queue's lane: `space_pins` is the reader's own, in
 * every workspace at once.
 */
export async function reorderPins(db: Db, tenantId: number, spaceIds: number[], now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'space.reorder_pins', args: { space_ids: spaceIds } }, now);
}

/**
 * Save the reader's own Home arrangement.
 *
 * ⚠️ THE WHOLE `stacks` SET, LIKE `pinSpace`'s WHOLE STATE. A move in
 * Customise mode sends every stack, not the one card that moved, because
 * that is what `home.arrange` means on the wire and what {@link
 * import('../store/apply').DRAWS} has a row to overwrite with.
 *
 * ⚠️ AND THERE IS NO `base`, `pinSpace`'s OWN REASON: nobody else can have
 * moved this reader's own arrangement, so there is no previous value to check
 * one against.
 */
export async function arrangeHome(db: Db, tenantId: number, stacks: string[][], now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'home.arrange', args: { stacks } }, now);
}

/**
 * Put Home back to the stock layout the feed last sent.
 *
 * ⚠️ NO ARGS AT ALL. `home.reset` names no state of its own to send — "back to
 * stock" is a fact the server already holds, not a value this device computes
 * and posts, so there is nothing here for a `base` to check either.
 */
export async function resetHome(db: Db, tenantId: number, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'home.reset', args: {} }, now);
}

/**
 * Say something on a task.
 *
 * ⚠️ THE FIRST WRITE IN THIS FILE THAT IS PROSE, and the easiest one to hold:
 * a thread is append-only, so there is no previous value for two people to
 * disagree about and no `base` map to carry. What it needs is its own
 * `client_token`, which {@link append} mints for this type as it does for a
 * create — a comment sent twice is not a duplicate somebody can quietly delete,
 * it is a thing they said twice, on a board other people read.
 *
 * ⚠️ AND THE BODY IS SENT AS TYPED. `@handle` is resolved on the SERVER, by
 * `TaskMentions`, against who can actually see the task — a phone that tried to
 * resolve mentions itself would notify from a directory that is as old as its
 * last sync, and would name people it should not.
 *
 * ⚠️ `attachmentIds` ARE FILES ALREADY UPLOADED — real ids, from
 * {@link ../wire/attachments.ts!uploadForComment} — never a file waiting for
 * signal. A queued command naming ids nothing has created yet could not be
 * replayed honestly; one naming real ids can, and the server ties only those on
 * this task and not already on a comment.
 *
 * @param body Trimmed by the caller; an empty comment is refused at both ends.
 * @param personal A note only the writer reads: it follows nobody and carries no files.
 */
export async function sayOnTask(
  db: Db,
  tenantId: number,
  taskId: number,
  body: string,
  now?: number,
  random?: RandomBytes,
  attachmentIds: number[] = [],
  personal = false
): Promise<Appended> {
  const args: Record<string, unknown> = { task_id: taskId, body };

  if (attachmentIds.length > 0) args.attachment_ids = attachmentIds;
  // A note for the writer alone; the server refuses it with files.
  if (personal) args.personal = true;

  return append(db, { tenantId, type: 'comment.create', args }, now, random);
}

/**
 * Rewrite something already said.
 *
 * ⚠️ NOT COLLAPSIBLE, `COLLAPSIBLE`'s own note: two edits are two commands
 * applied in order, so what the store shows is what the server ends up with.
 *
 * `attachmentIds` on {@link sayOnTask}'s terms: uploaded first, real ids only.
 */
export async function editComment(
  db: Db,
  tenantId: number,
  commentId: number,
  body: string,
  now?: number,
  attachmentIds: number[] = []
): Promise<Appended> {
  const args: Record<string, unknown> = { comment_id: commentId, body };

  if (attachmentIds.length > 0) args.attachment_ids = attachmentIds;

  return append(db, { tenantId, type: 'comment.update', args }, now);
}

/**
 * Withdraw something said.
 *
 * ⚠️ SOFT ON THE SERVER, GONE FROM THE THREAD — {@link deleteNote}'s own
 * bargain. The overlay removes the line here; a refusal clears the cursor and
 * the authoritative pull that follows brings it back.
 */
export async function deleteComment(db: Db, tenantId: number, commentId: number, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'comment.delete', args: { comment_id: commentId } }, now);
}

export interface CreateBlockInput {
  taskId?: number | null;
  title?: string | null;
  blockDate: string;
  startTime: string;
  durationMinutes: number;
  clientToken?: string;
}

export async function createTimeBlock(
  db: Db,
  tenantId: number,
  input: CreateBlockInput,
  now?: number,
  random?: RandomBytes
): Promise<Appended> {
  const args: Record<string, unknown> = {
    block_date: input.blockDate,
    start_time: input.startTime,
    duration_minutes: input.durationMinutes,
  };
  if (input.taskId !== undefined && input.taskId !== null) {
    args.task_id = input.taskId;
  }
  if (input.title !== undefined && input.title !== null) {
    args.title = input.title;
  }
  if (input.clientToken !== undefined) {
    args.client_token = input.clientToken;
  }

  return append(db, { tenantId, type: 'block.create', args }, now, random);
}

export async function moveTimeBlock(
  db: Db,
  tenantId: number,
  blockId: number,
  blockDate: string,
  startTime: string,
  now?: number
): Promise<Appended> {
  return append(db, {
    tenantId,
    type: 'block.move',
    args: { block_id: blockId, block_date: blockDate, start_time: startTime },
  }, now);
}

export async function resizeTimeBlock(
  db: Db,
  tenantId: number,
  blockId: number,
  durationMinutes: number,
  startTime?: string,
  now?: number
): Promise<Appended> {
  const args: Record<string, unknown> = {
    block_id: blockId,
    duration_minutes: durationMinutes,
  };
  if (startTime !== undefined) {
    args.start_time = startTime;
  }

  return append(db, { tenantId, type: 'block.resize', args }, now);
}

/** Take a block off the day — the web's `/blocks/{id}/delete`, queued. Absolute, so replay-safe: a second one finds nothing and answers 404. */
export async function deleteTimeBlock(db: Db, tenantId: number, blockId: number, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'block.delete', args: { block_id: blockId } }, now);
}

/** Tick a block off, or take the tick back — the web's `/blocks/{id}/complete`, queued. A state, so replay lands where the first did. */
export async function completeTimeBlock(db: Db, tenantId: number, blockId: number, done: boolean, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'block.complete', args: { block_id: blockId, done } }, now);
}

export interface NewNote {
  spaceId: number;
  title: string;
  body?: string | null;
  folderId?: number | null;
  clientToken?: string;
  /** Not sent until something names it — ⌃⌥N's empty note (`queue.ts`'s `HELD`). */
  hold?: boolean;
  /** `Y-m-d`: this is the reader's note for that day, on a personal board (daily-note plan D1). */
  journalDay?: string;
}

/**
 * Write a page of a board's shared knowledge.
 *
 * ⚠️ IT MINTS, AND WHAT IT MINTS IS NOT A TASK. {@link append} gives it a
 * `client_token` for {@link createTask}'s reason — `uq_notes_client_token` is
 * global, so a batch that committed and lost its reply writes one note — but
 * `mints` on the queue row stays false, because that flag means "a temp id may
 * name this" and `TempIdMap` binds a task's id and nothing else. The note's own
 * id comes back in the create's answer and `settle` adopts it there.
 *
 * ⚠️ THE TITLE IS SENT AS TYPED AND AN EMPTY ONE IS THE CALLER'S TO REFUSE.
 * The server gives an empty title the product's word for an untitled note,
 * which is a translated string this package cannot produce — so a caller that
 * allowed one would draw a different title from the one the next pull brings
 * down. Every caller here asks for a title first.
 *
 * @param note `title` trimmed by the caller.
 */
export async function createNote(
  db: Db,
  tenantId: number,
  note: NewNote,
  now?: number,
  random?: RandomBytes
): Promise<Appended> {
  const args: Record<string, unknown> = { space_id: note.spaceId, title: note.title };

  if (note.body !== undefined) {
    args.body = note.body;
  }
  if (note.folderId !== undefined) {
    args.folder_id = note.folderId;
  }
  if (note.clientToken !== undefined) {
    args.client_token = note.clientToken;
  }
  if (note.journalDay !== undefined) {
    args.journal_day = note.journalDay;
  }

  return append(db, { tenantId, type: 'note.create', args, hold: note.hold }, now, random);
}

/** What a rewrite may change. An absent key claims nothing and is not written. */
export interface NoteEdits {
  title?: string;
  body?: string | null;
  folderId?: number | null;
  /** The post-it colour's name; null = the reader's default. */
  postitColour?: string | null;
}

/**
 * Rewrite one.
 *
 * ⚠️ ABSENT AND NULL ARE DIFFERENT CLAIMS, all the way to the column.
 * `UpdateNote` reads its attributes with `array_key_exists` and
 * `applyLocally` builds its SET clause the same way, so an edit carrying only
 * a body leaves the title and the shelf alone — which is the defect the web
 * fixed with `NoteController::writtenFields()`: building the full shape from a
 * validated set renamed every autosaved note to "Untitled" and tipped it off
 * its shelf.
 *
 * ⚠️ A BODY AUTOSAVE FOLDS into an unsent one of the same note at the back of
 * the queue, which is `COLLAPSIBLE`'s own note: the later body is the whole
 * truth under `UpdateNote`'s last-write-wins. A title may ride along only if it
 * is the same in both; a title change or a shelf stays its own command.
 *
 * ⚠️ `from` IS THE BODY THIS DEVICE LAST SAW THE SERVER HOLD, and only a caller
 * that passes it sends `base` — without it the body is last-write-wins, which
 * is the phone until it passes one. With it, a body somebody else moved
 * forks on the server: the settle lands the copy (`forkNoteWithin`) and fires
 * `onNoteAdopted(tenant, original, copy)`.
 */
export async function editNote(
  db: Db,
  tenantId: number,
  noteId: number,
  edits: NoteEdits,
  now?: number,
  from?: { body: string },
  fork?: true
): Promise<Appended> {
  const args: Record<string, unknown> = { note_id: currentNoteId(db, tenantId, noteId) };

  if (from !== undefined && edits.body !== undefined) {
    args.base = { body: from.body };
  }

  // A live room left with text it never stored (collab plan §4.5): `UpdateNote` keeps it as a
  // copy unless the note already says it. Never folded into another body save (`collapse()`).
  if (fork === true && edits.body !== undefined) {
    args.fork = true;
  }

  if (edits.title !== undefined) {
    args.title = edits.title;
  }
  if (edits.body !== undefined) {
    args.body = edits.body;
  }
  if (edits.folderId !== undefined) {
    args.folder_id = edits.folderId;
  }
  if (edits.postitColour !== undefined) {
    args.postit_colour = edits.postitColour;
  }

  return append(db, { tenantId, type: 'note.update', args }, now);
}

/**
 * Bin one.
 *
 * ⚠️ SOFT ON THE SERVER AND FINAL ON SCREEN, which is the web's own bargain:
 * `deleted_at` buys the bin, which lists notes beside tasks for a client that
 * asks for them (`bin()`'s `kinds`). The overlay removes the row here; a refusal clears the cursor and
 * the authoritative pull that follows brings it back.
 */
export async function deleteNote(db: Db, tenantId: number, noteId: number, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'note.delete', args: { note_id: currentNoteId(db, tenantId, noteId) } }, now);
}

/**
 * Put a note at the top of its board, or take it back down.
 *
 * ⚠️ AN ABSOLUTE VALUE, NOT A TOGGLE — `pinned` states the wanted end state
 * (`space.pin`'s own shape), so a second application of the same command
 * lands exactly where the first did. {@see \App\Services\TaskNoteService::pin()}'s
 * own rule: the same edit right that writes the note, never ownership, and
 * `updated_at` is deliberately left alone — see {@link apply.ts}'s own
 * `note.pin` case.
 */
export async function pinNote(db: Db, tenantId: number, noteId: number, pinned: boolean, now?: number): Promise<Appended> {
  return append(db, { tenantId, type: 'note.pin', args: { note_id: currentNoteId(db, tenantId, noteId), pinned } }, now);
}

/**
 * Take a file off a task.
 *
 * ⚠️ A COMMAND, UNLIKE THE UPLOAD, and the difference is the bytes. An upload
 * cannot ride in the batch envelope — 25 MB of photo is ~33 MB of base64 in one
 * `args` value — so it has an endpoint of its own and needs signal. A removal
 * is an integer: it queues like every other write, it retries under its own
 * key, and it can be done on a train.
 *
 * ⚠️ AND NOTHING IS DELETED HERE. `view/notes.ts` hides what this queues, for
 * the reason its own docblock gives: the attachment set is replaced whole on
 * every pull, so a row deleted from the mirror would come back until the
 * command lands.
 *
 * ⚠️ THE SERVER DECIDES WHETHER IT MAY GO — the uploader may remove their own,
 * an editor may remove anybody's — and it says so per file in the feed. Until
 * this client stores that answer the control is not drawn at all; a queued
 * command a reader should not have been offered comes back refused, into the
 * news the Sync screen already shows.
 */
export async function removeAttachment(
  db: Db,
  tenantId: number,
  attachmentId: number,
  now?: number
): Promise<Appended> {
  return append(db, { tenantId, type: 'attachment.delete', args: { attachment_id: attachmentId } }, now);
}

export interface Rescheduled {
  moved: number;
  lastLands: string | null;
}

/**
 * Move the whole late run forward, keeping the gaps.
 *
 * ⚠️ THE PLAN IS KEYED BY POSITION, NEVER BY TASK ID. Two workspaces are two id
 * spaces on the server and two sets of rows here, so a task 12 in each of them
 * is two different tasks — and a plan keyed by id would silently drop one of
 * them and move the other to the wrong day. This is the one control in the
 * product that reads across every membership at once, which is exactly where
 * that collision was waiting.
 *
 * ⚠️ AND IT SENDS ABSOLUTE DATES, ONE `task.schedule` EACH. The web sends a
 * verb and lets the server do the arithmetic; a phone with no signal has no
 * server clock, and a command log's whole property is that the server never
 * re-derives what a command says. Fifty late tasks span two batches, in order,
 * under their own keys — which the queue already does.
 */
export async function rescheduleLate(
  db: Db,
  late: { tenantId: number; id: number; dueDate: string }[],
  start: string,
  now?: number
): Promise<Rescheduled> {
  const due: Record<number, string> = {};

  late.forEach((task, at) => {
    due[at] = task.dueDate;
  });

  const plan = shiftPlan(due, start);
  let lastLands: string | null = null;
  let moved = 0;

  for (const [at, day] of Object.entries(plan)) {
    const task = late[Number(at)];

    await scheduleTask(db, task.tenantId, task.id, { due_date: day }, now);
    moved += 1;

    if (lastLands === null || day > lastLands) {
      lastLands = day;
    }
  }

  return { moved, lastLands };
}

/**
 * Redo a change somebody else's edit refused.
 *
 * ⚠️ THE SAME COMMAND, WITH `base` SET TO `theirs`. The server sent back the
 * value it holds precisely so this is one round trip rather than two, and the
 * new base then matches what is there — so the write applies rather than being
 * refused a second time with nothing new to say.
 *
 * ⚠️ AND THE BURIED ROW GOES EITHER WAY. Redone or left, the reader has seen
 * it; a tray that never empties is a tray nobody reads.
 */
export async function changeItBack(db: Db, deadId: number, now?: number): Promise<Appended | null> {
  const rows = await buried(db);
  const one = rows.find((row) => row.id === deadId);

  // ⚠️ NOT FOR `needs_confirm`: re-sending that unlink as it was earns the same
  // 409. Its answer is {@link removeAnyway}, and the row stays for it.
  if (!one || one.code === 'needs_confirm') {
    return null;
  }

  const conflicts = Array.isArray(one.detail?.conflicts) ? one.detail.conflicts : [];
  const base: Record<string, unknown> = {};

  for (const conflict of conflicts as Record<string, unknown>[]) {
    if (typeof conflict?.field === 'string') {
      base[conflict.field] = conflict.theirs ?? null;
    }
  }

  const args = { ...one.args, base: { ...(one.args.base as Record<string, unknown> ?? {}), ...base } };
  const written = await append(db, { tenantId: one.tenantId, type: one.type as CommandType, args }, now);

  await discard(db, deadId);

  return written;
}

/**
 * Take the task off the board after all, knowing who loses sight of it.
 *
 * ⚠️ {@link changeItBack}'s SHAPE FOR THE OTHER 409. The buried unlink is
 * appended again with `confirm: true`, and the buried row goes either way.
 * Anything but a buried `needs_confirm` unlink answers null and touches nothing.
 */
export async function removeAnyway(db: Db, deadId: number, now?: number): Promise<Appended | null> {
  const one = (await buried(db)).find((row) => row.id === deadId);

  if (!one || one.type !== 'task.unlink_space' || one.code !== 'needs_confirm') {
    return null;
  }

  const written = await append(db, {
    tenantId: one.tenantId, type: one.type, args: { ...one.args, confirm: true },
  }, now);

  await discard(db, deadId);

  return written;
}

/** Leave it. The change stays lost, and the reader has said so. */
export async function leaveIt(db: Db, deadId: number): Promise<void> {
  await discard(db, deadId);
}

// ------------------------------------------------------------------ focus

/** `FocusTimerPreferences::MIN_*`/`MAX_*`, pinned by `view/fixtures/focus-pick.json`'s `clamps`. */
export const FOCUS_CLAMPS = { minMinutes: 5, maxMinutes: 90, minBreak: 0, maxBreak: 60 } as const;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, Math.round(value)));

/**
 * Where a person-scoped Focus command is queued: under the `focus_prefs`
 * row's tenant, or the default (else first) stored workspace. The server
 * ignores the tenant; the queue needs one.
 */
async function focusTenant(db: Db): Promise<number> {
  const tenantId = (await storedFocusPrefs(db))?.tenantId ?? (await defaultWorkspaceOf(db))?.tenantId;

  if (tenantId === undefined) {
    throw new Error('No workspace is stored yet, so there is nowhere to queue the Focus settings.');
  }

  return tenantId;
}

/** Save the whole Focus settings, clamped as the server clamps. State, not toggle. */
export async function saveFocusPreferences(
  db: Db, prefs: { focusMinutes: number; breakMinutes: number; logTime: boolean }, now?: number
): Promise<Appended> {
  return append(db, {
    tenantId: await focusTenant(db),
    type: 'focus.preferences',
    args: {
      focus_minutes: clamp(prefs.focusMinutes, FOCUS_CLAMPS.minMinutes, FOCUS_CLAMPS.maxMinutes),
      break_minutes: clamp(prefs.breakMinutes, FOCUS_CLAMPS.minBreak, FOCUS_CLAMPS.maxBreak),
      log_time: prefs.logTime,
    },
  }, now);
}

/**
 * The reader opened the activity record at `at` (D5): queued in the default
 * workspace, person-scoped, never moving the mark backwards.
 */
export async function markActivitySeen(db: Db, at: string, now?: number): Promise<Appended> {
  const tenantId = (await defaultWorkspaceOf(db))?.tenantId;

  if (tenantId === undefined) {
    throw new Error('No workspace is stored yet, so there is nowhere to queue the seen mark.');
  }

  return append(db, { tenantId, type: 'activity.seen', args: { at } }, now);
}

export interface ProfilePreferenceEdits {
  language?: string | null;
  weekStart?: string | null;
  timeFormat?: string | null;
  timezone?: string | null;
  timezoneAuto?: boolean;
  /** Quick add's suggestions (plan 2026-10-12 D14); absent on the server means on. */
  quickAddSuggestions?: boolean;
  /** How the sidebar's movable rows are arranged; null forgets it so the default answers (plan 2026-10-12, customisable sidebar). */
  railLayout?: RailLayout | null;
}

/**
 * Queue the preference keys the reader changed — only those, so a replay leaves
 * alone a field another device changed. Two saves are two rows, never folded.
 */
export async function saveProfilePreferences(db: Db, edits: ProfilePreferenceEdits, now?: number): Promise<Appended> {
  const tenantId = (await defaultWorkspaceOf(db))?.tenantId;

  if (tenantId === undefined) {
    throw new Error('No workspace is stored yet, so there is nowhere to queue the preferences.');
  }

  const names = { language: 'language', weekStart: 'week_start', timeFormat: 'time_format', timezone: 'timezone', timezoneAuto: 'timezone_auto', quickAddSuggestions: 'quick_add_suggestions', railLayout: 'rail_layout' } as const;
  const args: Record<string, unknown> = {};

  for (const [key, name] of Object.entries(names)) {
    const value = edits[key as keyof ProfilePreferenceEdits];

    if (value !== undefined) {
      args[name] = value;
    }
  }

  return append(db, { tenantId, type: 'profile.preferences', args }, now);
}

/** Back to the defaults, with logging off. No args, `resetHome`'s reason. */
export async function resetFocusPreferences(db: Db, now?: number): Promise<Appended> {
  return append(db, { tenantId: await focusTenant(db), type: 'focus.reset', args: {} }, now);
}

/**
 * One Focus writer at a time per database.
 *
 * ⚠️ `Db.tx` REFUSES A SECOND TRANSACTION WHILE ONE IS OPEN — it cannot tell a
 * nested one from a concurrent one — so a tick's `reconcileRun` and a Done's
 * `settleRun` each queueing an entry would make the second `append` throw.
 * Chained here, each waits for the one before; a failure is returned to its
 * own caller and does not break the chain.
 *
 * ponytail: per-Db serial chain for the Focus writers only; a general queue in
 * `Db.tx` (one that can still refuse a truly nested call) if more writers need it.
 */
const focusChains = new WeakMap<Db, Promise<unknown>>();

function serially<T>(db: Db, work: () => Promise<T>): Promise<T> {
  const turn = (focusChains.get(db) ?? Promise.resolve()).then(work);

  focusChains.set(db, turn.catch(() => undefined));

  return turn;
}

type TimeEntry = { taskId: number; minutes: number; entryDate: string; note?: string; clientToken: string };

/** File minutes against a task. `clientToken` is the run's own, so a second filing is the same entry. */
export function logTime(db: Db, tenantId: number, entry: TimeEntry, now?: number): Promise<Appended> {
  return serially(db, () => queueLogTime(db, tenantId, entry, now));
}

/** {@link logTime} unchained — for the filing rules, which already hold the chain. */
function queueLogTime(db: Db, tenantId: number, entry: TimeEntry, now?: number): Promise<Appended> {
  return append(db, {
    tenantId,
    type: 'task.log_time',
    args: {
      task_id: entry.taskId,
      minutes: entry.minutes,
      entry_date: entry.entryDate,
      ...(entry.note === undefined ? {} : { note: entry.note }),
      client_token: entry.clientToken,
    },
  }, now);
}

/**
 * Queue a run's entry if the rules allow one; answers the minutes queued.
 *
 * ⚠️ `log_time` IS READ HERE, AT FILING TIME, not at start (D14). Under a
 * minute files nothing. A task this store no longer holds cannot take an
 * entry, and a reader known to be below commenter is skipped rather than sent
 * a write known to 403 (D25) — but an unknown role (`space_roles` never sent)
 * files anyway, and a refusal lands in the lost list.
 *
 * ⚠️ THE PREFERENCE GATES A FOCUS RUN ONLY (fix round, finding 1). It is
 * Focus's own "log my sessions" toggle, off by default and null before the
 * prefs sync — a drawer run has no such toggle to read and must always file
 * what the reader explicitly started and stopped; gating it on the same flag
 * silently dropped every drawer entry on an otherwise ordinary phone.
 */
async function fileRun(db: Db, run: FocusRun, minutes: number, entryDate: string, note: string, now: number): Promise<number> {
  if (minutes < 1) {
    return 0;
  }

  if (run.kind !== 'drawer' && !(await storedFocusPrefs(db))?.logTime) {
    return 0;
  }

  const row = await task(db, run.tenantId, run.taskId);

  if (!row) {
    return 0;
  }

  const strongest = strongestRole(await taskRoles(db, run.tenantId, run.taskId, Number(row.space_id)));

  if (strongest !== null && strongest < ROLE_RANK.commenter) {
    return 0;
  }

  await queueLogTime(db, run.tenantId, { taskId: run.taskId, minutes, entryDate, note, clientToken: run.clientToken }, now);

  return minutes;
}

/** The day the focus phase ended, in the reader's zone — the day it was worked (D14). */
const dayOf = (clock: Clock, at: number): string => deviceClock(clock.zone, () => new Date(at)).today();

/**
 * End the stored run, filing what it is owed, and clear it. Answers the
 * minutes queued (0 for none).
 *
 * `keep` is the web's `settle({keep})`: true for Done (the elapsed part of an
 * unfinished focus phase, dated today), false for Stop, Not now and Show me
 * another (nothing). A run whose focus phase already ended is owed its whole
 * length, dated on the day it ended, whichever — unless it was filed already.
 *
 * ⚠️ QUEUE, THEN CLEAR — TWO STEPS, NOT ONE TRANSACTION. `append` opens its
 * own and `db.tx` does not nest. A crash between the two leaves the run for
 * the next pass to file again under the SAME token, which the server answers
 * from the entry it already made; clearing first could lose the entry.
 */
export function settleRun(db: Db, clock: Clock, now: number, keep: boolean, note: string): Promise<number> {
  return serially(db, () => settleNow(db, clock, now, keep, note));
}

async function settleNow(db: Db, clock: Clock, now: number, keep: boolean, note: string): Promise<number> {
  const run = await readFocusRun(db);

  if (!run) {
    return 0;
  }

  const inFocus = phaseAt(run, now) === 'focus';
  const minutes = inFocus && !keep ? 0 : due(run, now);
  // An early Done is dated on the day of `now`; a run that reached its end, on the day it ended (D14).
  const filed = await fileRun(db, run, minutes, dayOf(clock, inFocus ? now : run.focusEndsAt), note, now);

  await clearFocusRun(db, run.clientToken);

  return filed;
}

/**
 * Stop the drawer's own clock (E): file what it is owed, unless the reader
 * has plainly forgotten it was running.
 *
 * ⚠️ THE RUNAWAY RULE IS `TaskTimeService::RUNAWAY_HOURS`'S OWN, PORTED
 * (fix round, finding 2): past {@link RUNAWAY_MINUTES} elapsed, filing a
 * number — even one capped at the drawer's own ceiling — is a plausible LIE
 * about what was actually worked, exactly the case the web's
 * `proposedMinutes()` refuses by answering null rather than a figure. This
 * files nothing instead and says `unattended: true`, so the host can tell
 * the reader rather than silently logging a guess.
 *
 * ⚠️ IGNORES `run.kind`, ON PURPOSE: a caller that means to stop the DRAWER's
 * run says so by calling this rather than {@link settleRun}, and a stray call
 * against a Focus run (which the drawer never starts) is answered `{minutes:
 * 0, unattended: false}` rather than acting on somebody else's clock.
 */
export function settleDrawerRun(db: Db, clock: Clock, now: number, note: string): Promise<{ minutes: number; unattended: boolean }> {
  return serially(db, () => settleDrawerNow(db, clock, now, note));
}

async function settleDrawerNow(db: Db, clock: Clock, now: number, note: string): Promise<{ minutes: number; unattended: boolean }> {
  const run = await readFocusRun(db);

  if (!run || run.kind !== 'drawer') {
    return { minutes: 0, unattended: false };
  }

  // Stop always means "keep what ran" — there is no "discard the phase" choice here, unlike Focus's Done/Not now.
  const elapsed = due(run, now);
  const unattended = elapsed > RUNAWAY_MINUTES;
  const filed = unattended ? 0 : await fileRun(db, run, elapsed, dayOf(clock, now), note, now);

  await clearFocusRun(db, run.clientToken);

  return { minutes: filed, unattended };
}

/**
 * Bring the stored run up to `now`: at launch, on foreground and on the
 * screen's tick. Answers `'settled'` when the run ended (the host cancels its
 * notifications and redraws), `'phase'` when focus crossed into the break and
 * its entry was filed if owed, and null when nothing changed.
 *
 * D16: a task completed elsewhere settles kept (its elapsed time is filed if
 * logging is on); one this store no longer holds ends unfiled.
 *
 * ⚠️ THE HOST'S CONTRACT: a run can vanish without either of these answering
 * `'settled'` — sign-out (`forgetEverything`), `forgetWorkspace`, another
 * pass settling it first. So a host holding notification ids (or a Live
 * Activity) cancels them whenever `storedFocusRun` answers null or a
 * different run's token, not only on `'settled'`. A null answer here with
 * notifications still scheduled means exactly that.
 *
 * ⚠️ EVERY WRITE IS SCOPED TO THE RUN THAT WAS READ (its token), so two
 * passes racing — a tick and a Done — never resurrect a cleared run or touch
 * a newer one saved meanwhile. Both may queue the entry; the shared token
 * makes that one entry at the server.
 */
export function reconcileRun(db: Db, clock: Clock, now: number, note: string): Promise<'settled' | 'phase' | null> {
  return serially(db, () => reconcileNow(db, clock, now, note));
}

async function reconcileNow(db: Db, clock: Clock, now: number, note: string): Promise<'settled' | 'phase' | null> {
  const run = await readFocusRun(db);

  if (!run) {
    return null;
  }

  const row = await task(db, run.tenantId, run.taskId);

  if (!row) {
    await clearFocusRun(db, run.clientToken);

    return 'settled';
  }

  const phase = phaseAt(run, now);

  // ⚠️ `phase === 'over'` AUTO-SETTLES A FOCUS RUN ONLY (fix round, finding 2).
  // Its `minutes` is the session the reader chose — reaching the end of it IS
  // the event, and filing it is correct. A drawer run's `minutes` is only a
  // backstop ceiling nobody chose; auto-filing it the instant a forgotten
  // clock crosses that ceiling would silently log the whole ceiling as if it
  // were the truth. It stays running instead — the web's own server timer has
  // no auto-stop either — until an explicit Stop calls {@link settleDrawerRun},
  // which never files past the shorter, real {@link RUNAWAY_MINUTES}.
  if (row.completed_at !== null || (phase === 'over' && run.kind !== 'drawer')) {
    await settleNow(db, clock, now, true, note);

    return 'settled';
  }

  if (phase === 'break' && !run.filed) {
    // Queue, then mark — {@link settleRun}'s order and reason.
    await fileRun(db, run, run.minutes, dayOf(clock, run.focusEndsAt), note, now);
    await markFocusRunFiled(db, run.clientToken);

    return 'phase';
  }

  return null;
}
