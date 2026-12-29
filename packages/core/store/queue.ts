/**
 * Writes that could not leave the phone, kept until they can.
 *
 * The port of `piju:resources/js/offline-store.js` and
 * `piju:resources/js/offline-outbox.js`. Same vocabulary — append-only, drained
 * in order, stopping at the head, coalescing only into the back — and three
 * differences that are all the same difference: **there is a real transaction
 * here, and one process.**
 *
 *   - **No lease.** The browser outbox bounded a cross-tab race it could not
 *     close, because `getItem` and `setItem` are two operations. A claim here
 *     is `BEGIN IMMEDIATE`, and what marks a batch in flight is a column on the
 *     rows themselves. A second drain cannot claim rows that already carry a
 *     `batch_key`; it finds that batch and resumes it.
 *   - **No `floor()`.** There is one floor and it is durable. The web outbox
 *     had to be able to tell the reader it might be lying about "saved on this
 *     device"; this cannot be.
 *   - **The entry at the back is collapsible even when it is the only one.**
 *     There, the head was excluded because the head was what a drain was
 *     sending, and nothing could prove otherwise. Here the claim and the send
 *     are separated by a commit: an unclaimed row is provably not in flight.
 *
 * ⚠️ AND ONE THING IS GENUINELY HARDER: A BATCH IS FIFTY WRITES UNDER ONE KEY.
 * The web queued HTTP requests, one key each. This queues COMMANDS, and the
 * idempotency key belongs to the batch — so the key must be written down before
 * the request goes out and reused verbatim on every retry, or a lost reply
 * becomes fifty second executions. {@link claim} commits the key onto the rows
 * and only then does the caller send. A process killed in that window reopens
 * to a batch that is still claimed, still carrying its key, and is resent
 * unchanged: `IdempotentWrite` then answers out of its own record rather than
 * doing the work again. That window is the phase's gate.
 */

import { KEY_PATTERN, mintClientToken, mintIdempotencyKey, type RandomBytes } from '../wire/batch';
import { isError, isOk, isSkipped, type BatchOutcome } from '../wire/results';
import { MAX_COMMANDS, type Command, type CommandType } from '../wire/types';
import {
  DEPENDS_ON, SECTION_STRIKES, adoptBlockWithin, adoptCommentWithin, adoptHabitWithin, adoptNoteWithin, adoptViewWithin, forkNoteWithin, adoptSectionWithin, adoptWithin, applyLocally, deletePreview, repointTaskRefs,
  dependsOn, forgetLocalBlockWithin, forgetLocalHabitWithin, forgetLocalMintWithin, forgetLocalNoteWithin, forgetLocalSayWithin, forgetLocalSectionWithin, forgetLocalViewWithin,
} from './apply';
import type { Db, SqlValue } from './db';
// A cycle (`store.ts` → `apply.ts` → this module), safe because it is read only inside a function.
import { defaultWorkspaceOf } from './store';

/** `piju:resources/js/offline-outbox.js` — the same twelve, for the same reason. */
export const MAX_TRIES = 12;
export const BACKOFF_CEILING_MS = 30000;

export class QueueError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QueueError';
  }
}

/**
 * The arg keys that may hold a reference to a task, per command — the client
 * half of `TaskCommand::taskRefs()`.
 *
 * ⚠️ A REFERENCE, NEVER "ANYTHING THAT LOOKS LIKE ONE". `TempIdMap`'s header
 * makes the argument from the server's side: substituting on shape breaks the
 * moment somebody titles a task `t7`. This list is why a local id is only ever
 * rewritten in a field that is a reference.
 */
export const TASK_REFS: Readonly<Record<CommandType, readonly string[]>> = {
  'task.create': ['parent_task_id'],
  'task.complete': ['task_id'],
  'task.reopen': ['task_id'],
  'task.update': ['task_id'],
  'task.schedule': ['task_id'],
  'task.assign': ['task_id'],
  'task.labels': ['task_id'],
  'task.reminders': ['task_id'],
  'task.move': ['task_id', 'after_id', 'before_id'],
  'task.delete': ['task_id'],
  // ⚠️ NONE, AND THE EMPTY LIST IS THE DECISION. `space_id` names a BOARD, and
  // a board is never minted by a batch — only a create mints anything, and only
  // tasks. A temp id substituted here would be a task's local id read as a
  // board's, which is a 404 at best and the wrong board at worst.
  'space.pin': [],
  // `space.pin`'s reason: every id names a board.
  'space.reorder_pins': [],
  // ⚠️ YES, AND IT IS THE ORDINARY CASE ON A TRAIN: capture a task and say
  // something on it before either has reached the server. The server declares
  // the same field referable, so the temp id is substituted before its handler
  // sees an argument.
  'comment.create': ['task_id'],
  // ⚠️ NEITHER NAMES A TASK. `comment_id` is the reference these two carry,
  // and it is never a temp id substituted from here — a comment's own local
  // id is followed by `adoptCommentWithin`'s queue tail instead, exactly as
  // a block's and a note's are.
  'comment.update': [],
  'comment.delete': [],
  // An attachment id is the server's own — a file cannot be uploaded to a task
  // that does not exist yet, so nothing here ever names a temp id.
  'attachment.delete': [],
  // ⚠️ `task_id` IS REFERABLE: a batch can create a task and plan time against
  // it before either has reached the server. Move and resize name no task —
  // their `block_id` is a reference too, but never to a TASK, and this list is
  // the one the temp-id substitution reads. A block's own local id is followed
  // by `adoptBlockWithin`'s queue tail instead.
  'block.create': ['task_id'],
  'block.move': [],
  'block.resize': [],
  'block.delete': [],
  'block.complete': [],
  // ⚠️ NONE FOR ALL THREE, AND THE EMPTY LISTS ARE THE DECISION. A note names
  // no task: `space_id` names a BOARD, `folder_id` a shelf and `note_id` a
  // note, none of which a batch ever mints — only a create mints anything, and
  // only tasks. A temp id substituted into any of them would be a task's local
  // id read as something else, which is a 404 at best. A note's own local id
  // is followed by `adoptNoteWithin`'s queue tail instead, exactly as a
  // block's is.
  'note.create': [],
  'note.update': [],
  'note.delete': [],
  'note.pin': [],
  // ⚠️ NONE FOR EITHER, `space.pin`'s REASON. Home's layout names cards, not
  // tasks — `stacks` holds strings like `today_plan` and `space7`, never a
  // task id — so a temp id substituted here would be a task's local id read as
  // a card name.
  'home.arrange': [],
  'home.reset': [],
  // ⚠️ THE SERVER'S OWN `taskRefs()`: the four task verbs name a task that may
  // be a create in the same batch; a reaction names a comment, which is
  // followed by `adoptCommentWithin`'s queue tail instead.
  'comment.react': [],
  'task.link_space': ['task_id'],
  'task.unlink_space': ['task_id'],
  'task.set_home_space': ['task_id'],
  'task.type': ['task_id'],
  // Person-scoped: nothing to re-aim. A run on a task captured offline is
  // re-aimed through `task_id`, the server's own `taskRefs()`.
  'focus.preferences': [],
  'focus.reset': [],
  // The server's `taskRefs()` is `[]`: devices offer the link only on a synced task.
  'day.priority': [],
  'week.intentions': [],
  'task.log_time': ['task_id'],
  // The server's own `taskRefs()`: a placement may name a task, and its
  // neighbours, captured in the same batch.
  'task.place': ['task_id', 'after_id', 'before_id'],
  'task.mine_labels': ['task_id'],
  'task.flags': ['task_id'],
  'task.field': ['task_id'],
  'task.follow': ['task_id'],
  'task.followers': ['task_id'],
  // Both ends: a blocker made offline is named by its local id too.
  'task.depend': ['task_id', 'blocker_task_id'],
  // The server's own `taskRefs()`. An entry id is the server's, never minted here.
  'task.repeat': ['task_id'],
  'task.approve': ['task_id'],
  'time.delete': [],
  // A habit is the reader's own and never a task: a habit made offline is
  // named by `-seq` in `habit_id`/`habit_ids` and re-aimed by
  // `adoptHabitWithin` (`DEPENDS_ON`), never by a temp id.
  'habit.checkin': [],
  'habit.create': [],
  'habit.update': [],
  'habit.archive': [],
  'habit.restore': [],
  'habit.note': [],
  'habit.reorder': [],
  'habit.skip': [],
  'habit.pause': [],
  // A section names a board or a section, never a task.
  'section.create': [],
  'section.rename': [],
  'section.reorder': [],
  'section.delete': [],
  'section.limit': [],
  'section.colour': [],
  'section.description': [],
  'section.done': [],
  'section.duplicate': [],
  'activity.seen': [],
  'space.visit': [],
  'space.visits.forget': [],
  'profile.preferences': [],
  // A saved view names a view by `view_id` (`-seq` until it settles), never a task.
  'view.create': [],
  'view.update': [],
  'view.delete': [],
};

/**
 * Which commands two of, back to back, are one act.
 *
 * ⚠️ `task.create` IS NO, AND IT IS THE CASE THE WEB OUTBOX ARGUES AT LENGTH.
 * Two creates with the same fields are two tasks, not one task typed twice;
 * collapsing them deletes a row the reader made and watched appear.
 *
 * ⚠️ `task.move` IS NO FOR A DIFFERENT REASON: `after_id` and `before_id` name
 * a neighbour in an order that the first move has already changed. Only the
 * later move would reach the server, applied against the order the earlier one
 * never made — the card lands somewhere nobody chose. A move carrying an
 * absolute `at` would be safe, and this list cannot see inside `args`, so the
 * whole type stays out. A caller that wants moves coalesced computes the rank
 * itself and sends one.
 *
 * Everything else names a row that exists and states an absolute new value, so
 * the later of two is the whole truth.
 */
export const COLLAPSIBLE: Readonly<Record<CommandType, boolean>> = {
  'task.create': false,
  'task.complete': true,
  'task.reopen': true,
  'task.update': true,
  'task.schedule': true,
  'task.assign': true,
  'task.labels': true,
  // A whole set, `task.labels`' reason: the later of two is the whole truth.
  'task.reminders': true,
  'task.move': false,
  'task.delete': true,
  // ⚠️ NO, AND NOT BECAUSE TWO PINS OF ONE BOARD WOULD DISAGREE — they would
  // not; the command states an absolute state and the later of two is the whole
  // truth, which is the rule everything else on this list passes by. It is out
  // because `collapse()` decides sameness by `task_id`, and this command has
  // none: `Number(undefined) !== Number(undefined)` is `NaN !== NaN`, which is
  // TRUE, so the check would silently refuse every fold anyway. A list saying
  // yes and a comparator saying no is worse than a list saying no — and three
  // taps of a pin button send three idempotent commands that land in order.
  'space.pin': false,
  // `space.pin`'s reason: no `task_id` for `collapse()` to compare.
  'space.reorder_pins': false,
  // ⚠️ NEVER. Two comments are two things somebody said, even when the words
  // are identical — this is `task.create`'s argument about a collection, and
  // folding them would delete a line the reader typed and watched appear.
  'comment.create': false,
  // ⚠️ FALSE FOR BOTH, AND `space.pin`'S REASON RATHER THAN
  // `comment.create`'S. An edit states an absolute body and a delete is
  // already-in-that-state under replay, so the later of two really would be
  // the whole truth — but `collapse()` decides sameness by `task_id`, and
  // neither of these carries one, so `NaN !== NaN` refuses the fold anyway. A
  // list saying yes and a comparator saying no is worse than a list saying
  // no. Folding on `comment_id` means generalising `collapse()`, which is not
  // this batch's change to make.
  'comment.update': false,
  'comment.delete': false,
  // ⚠️ FALSE, AND THE REASON IS THE ID. Collapsing is per (type, task): two of
  // these on one task are two DIFFERENT files, and the later one is not the
  // whole truth about the earlier. Two removals of the SAME file would be safe
  // to fold, which this list cannot see — and the second is refused by the
  // server anyway, which is the outcome the drawer already reports.
  'attachment.delete': false,
  // ⚠️ FALSE FOR ALL THREE, AND NOT BECAUSE TWO OF THEM WOULD DISAGREE — they
  // are absolute placements (`TaskCommandRegistry`'s own docblock), so the
  // later of two really is the whole truth. It is `space.pin`'s reason again:
  // `collapse()` decides sameness by `task_id`, and a move and a resize carry
  // none, so `NaN !== NaN` refuses every fold anyway. `block.create` is out for
  // `task.create`'s reason instead — two creates are two blocks on the day, not
  // one block planned twice.
  'block.create': false,
  'block.move': false,
  'block.resize': false,
  'block.delete': false,
  'block.complete': false,
  // ⚠️ `note.update` FOLDS, AND ONLY ITS BODY AUTOSAVE. A post-it or pane
  // saves on every pause — `{note_id, body}`, or `{note_id, title, body}`
  // where it can rename, the title riding along unchanged — and the later of
  // two is the whole truth: `UpdateNote` is last-write-wins with no `base`, so
  // the earlier body reaching the server first buys nothing. With a `base`
  // (the desktop's `editNote(…, from)`) the pair folds too, keeping the
  // EARLIER base ({@link rebase}): the later one names a body only this device
  // ever held. {@link collapse} compares `note_id` for `note.*`, allows exactly
  // those shapes, with or without `base`, and
  // folds a titled pair only when the titles are equal, so the rename it
  // replaces is identical. A title CHANGE never folds — it is an act the
  // reader watched land — and neither does a shelf move. `note.create` is out
  // for `task.create`'s reason: two creates are two pages somebody wrote.
  // `note.delete` and `note.pin` are absolute too, but nothing sends either
  // twice in a breath, and the fold is argued for the body alone.
  'note.create': false,
  'note.update': true,
  'note.delete': false,
  'note.pin': false,
  // ⚠️ FALSE FOR BOTH, AND `space.pin`'s REASON EXACTLY: `collapse()` decides
  // sameness by `task_id`, and neither of these carries one, so `NaN !== NaN`
  // refuses the fold anyway. A later arrange really would be the whole truth —
  // it states the whole `stacks` set — but a list saying yes and a comparator
  // saying no is worse than a list saying no.
  'home.arrange': false,
  'home.reset': false,
  // ⚠️ `comment.react` IS NO: it carries no `task_id`, so `NaN !== NaN`
  // refuses the fold anyway — `space.pin`'s reason.
  'comment.react': false,
  // ⚠️ NO FOR BOTH LINK VERBS, AND THIS ONE IS NOT THE COMPARATOR'S FAULT.
  // `collapse()` compares only `task_id`, so two links of one task to two
  // different boards would fold into the later one and the first board would
  // never be linked. They are two acts.
  'task.link_space': false,
  'task.unlink_space': false,
  // A home and a kind are absolute: the later of two is the whole truth.
  'task.set_home_space': true,
  'task.type': true,
  // ⚠️ FALSE FOR THE PAIR, `home.arrange`'s reason: no `task_id`, so
  // `NaN !== NaN` refuses the fold anyway. And false for `task.log_time`
  // because two runs are two entries, even on one task.
  'focus.preferences': false,
  'focus.reset': false,
  // No `task_id` for the fold to compare — `home.arrange`'s reason.
  'day.priority': false,
  'week.intentions': false,
  'task.log_time': false,
  // ⚠️ `task.place` IS NO: entering or leaving a done section completes or
  // reopens, so two placements are two acts — folded, a move into Done and
  // straight back out would reach the server as the second alone, against a
  // task the first never completed. A label set is the whole truth.
  'task.place': false,
  'task.mine_labels': true,
  // ⚠️ NO: setting one state clears the others, so a pin (which un-snoozed)
  // then an unpin would fold to the unpin alone and leave the snooze standing.
  'task.flags': false,
  // ⚠️ NO: the fold matches `task_id` and the arg NAMES, never `field_id`, so
  // answers to two different fields would reach the server as the second alone.
  'task.field': false,
  // The reader's own follow is one state per task: the later is the truth.
  'task.follow': true,
  // ⚠️ NO, `task.field`'s reason: the fold never compares `admin_id` or
  // `blocker_task_id`, so two people (or two blockers) would reach the server
  // as the second alone.
  'task.followers': false,
  'task.depend': false,
  // One rule per task: the later states the whole of it.
  'task.repeat': true,
  // ⚠️ NO: each answer is a decision the task's history records, and a
  // "changes requested" then "approved" folded would erase the first.
  'task.approve': false,
  // No `task_id` for the fold to compare — `space.pin`'s reason.
  'time.delete': false,
  // No `task_id` for `collapse()` to compare, and two days are two facts.
  'habit.checkin': false,
  'habit.create': false,
  'habit.update': false,
  'habit.archive': false,
  'habit.restore': false,
  'habit.note': false,
  'habit.reorder': false,
  'habit.skip': false,
  'habit.pause': false,
  // No `task_id` for the fold to compare — `space.pin`'s reason — and two
  // creates or two copies are two sections.
  'section.create': false,
  'section.rename': false,
  'section.reorder': false,
  'section.delete': false,
  'section.limit': false,
  'section.colour': false,
  'section.description': false,
  'section.done': false,
  'section.duplicate': false,
  // Two opens are two instants; the later wins at the server, not by folding.
  'activity.seen': false,
  'space.visit': false,
  'space.visits.forget': false,
  // Each row is a subset (no `task_id`); the server's last value per field wins.
  'profile.preferences': false,
  // No `task_id` for the fold to compare — `space.pin`'s reason.
  'view.create': false,
  'view.update': false,
  'view.delete': false,
};

/**
 * The creates whose minted row a LATER command can name.
 *
 * ⚠️ `mints` ON A QUEUE ROW MEANS "THIS BRINGS A TASK INTO BEING", because a
 * temp id may name one and nothing else. Three commands mint a row of their
 * own — a comment, a block, a note — whose id comes back in the create's own
 * answer instead, and all three leave a `-seq` row that {@link forgetMints}
 * must sweep.
 *
 * ⚠️ ALL THREE ARE HERE NOW, WHICH USED TO BE TWO. `comment.create` was the
 * one create nothing ever named — no command carried a `comment_id`, so
 * listing it could only ever produce a false positive — and that was true
 * only until `comment.update`/`comment.delete` existed. `DEPENDS_ON` states
 * this the same way for `block_id` and `note_id`; the three lists are read
 * together and must agree, {@link DEPENDS_ON}'s own docblock says so.
 */
const MINTS_ROW: readonly CommandType[] = ['block.create', 'note.create', 'comment.create', 'section.create', 'habit.create', 'view.create'];

export interface Write {
  tenantId: number;
  type: CommandType;
  args: Record<string, unknown>;
  /** Held: queued and drawn, never sent until released — see {@link HELD}. */
  hold?: boolean;
}

/**
 * `next_at` of a HELD create — ⌃⌥N's note, owner 2026-09-25: "avoid sending
 * notes to the server before a keystroke has been added by the user".
 *
 * ⚠️ A HELD ROW IS OUT OF THE FIFO, NOT AT ITS HEAD. {@link claim} steps over
 * it, and over anything naming its local id, and sends what is behind it;
 * {@link waiting}, {@link nextAttemptAt} and {@link depth} do not see it. Parked
 * with a future `next_at` instead, it would hold every later write of its
 * workspace for as long as the reader left the post-it open.
 *
 * ⚠️ THE FIRST LATER WRITE NAMING IT RELEASES IT ({@link append}), keeping its
 * seq, so it still goes out before that write — except a `note.delete`, which
 * cancels it: the create, and the delete, never leave this device. So a held
 * row is always a note nobody has written in yet.
 */
export const HELD = -1;

export interface Entry {
  seq: number;
  tenantId: number;
  type: CommandType;
  args: Record<string, unknown>;
  targetTaskId: number | null;
  collapse: boolean;
  mints: boolean;
  batchKey: string | null;
  sentAt: number | null;
  tries: number;
  nextAt: number;
  at: number;
}

export interface Claim {
  key: string;
  tenantId: number;
  entries: Entry[];
  commands: Command[];
  /** True when this batch was already on the rows — a drain that did not finish. */
  resumed: boolean;
  tries: number;
}

export interface Buried {
  id: number;
  tenantId: number;
  seq: number;
  type: CommandType;
  args: Record<string, unknown>;
  targetTaskId: number | null;
  reason: 'refused' | 'exhausted' | 'orphaned' | 'unreachable' | 'undeliverable';
  code: string | null;
  message: string | null;
  httpStatus: number | null;
  detail: Record<string, unknown> | null;
  at: number;
}

interface QueueRow {
  seq: number;
  tenant_id: number;
  type: string;
  args: string;
  target_task_id: number | null;
  collapse: number;
  mints: number;
  batch_key: string | null;
  sent_at: number | null;
  tries: number;
  next_at: number;
  at: number;
}

const readEntry = (row: QueueRow): Entry => ({
  seq: Number(row.seq),
  tenantId: Number(row.tenant_id),
  type: row.type as CommandType,
  args: JSON.parse(row.args) as Record<string, unknown>,
  targetTaskId: row.target_task_id === null ? null : Number(row.target_task_id),
  collapse: !!row.collapse,
  mints: !!row.mints,
  batchKey: row.batch_key,
  sentAt: row.sent_at === null ? null : Number(row.sent_at),
  tries: Number(row.tries),
  nextAt: Number(row.next_at),
  at: Number(row.at),
});

/** The wire id of a queue row, and the queue row of a wire id. */
export const wireId = (seq: number): string => `c${seq}`;
export const tempName = (seq: number): string => `t${seq}`;
const seqOfWireId = (id: string): number | null => (/^c\d+$/.test(id) ? Number(id.slice(1)) : null);
const seqOfTempName = (name: string): number | null => (/^t\d+$/.test(name) ? Number(name.slice(1)) : null);

/** `piju:resources/js/offline-outbox.js`'s `backoffFor`, unchanged. */
export function backoffFor(tries: number): number {
  const attempts = Number(tries) || 0;

  if (attempts < 1) {
    return 0;
  }

  return Math.min(BACKOFF_CEILING_MS, 1000 * Math.pow(2, attempts - 1));
}

function ownNames(thing: unknown): string[] | null {
  if (typeof thing !== 'object' || thing === null || Array.isArray(thing)) {
    return null;
  }

  return Object.keys(thing as Record<string, unknown>).sort();
}

function sameNames(a: unknown, b: unknown): boolean {
  const left = ownNames(a);
  const right = ownNames(b);

  if (!left || !right || left.length !== right.length) {
    return false;
  }

  return left.every((name, index) => name === right[index]);
}

/**
 * The survivor's `base` is the EARLIER entry's, per field.
 *
 * ⚠️ THE LATER ENTRY'S BASE WAS WRITTEN AGAINST A VALUE THAT NEVER REACHED THE
 * SERVER. The earlier write is still sitting in this queue, unsent, so the
 * value the later one claims to have last seen is one only this device has ever
 * held: the server would compare against it and either refuse an edit nobody
 * conflicted with, or accept one that quietly overwrote somebody else's. The
 * earlier base names what the reader actually last saw.
 */
function rebase(was: unknown, now: unknown): Record<string, unknown> | null {
  if (ownNames(was) === null || ownNames(now) === null) {
    return null;
  }

  return { ...(now as Record<string, unknown>), ...(was as Record<string, unknown>) };
}

/**
 * The one entry two queued writes become, or null when they stay two.
 *
 * The clauses are `offline-outbox.js`'s `collapse()`, read into this protocol:
 * the same type (its method), the same task (its target) — the same `note_id`
 * for a `note.*`, which folds only a body autosave whose title, if any, is
 * unchanged — the same set of arg
 * names exactly — never a subset, because this file does not know whether an
 * extra field is additive or modal — and a type the list above has argued may
 * be coalesced at all.
 */
export function collapse(earlier: Entry, later: Write): Record<string, unknown> | null {
  if (!earlier.collapse || !COLLAPSIBLE[later.type]) {
    return null;
  }

  if (earlier.type !== later.type || earlier.tenantId !== later.tenantId) {
    return null;
  }

  const id = later.type.startsWith('note.') ? 'note_id' : 'task_id';

  if (Number(earlier.args[id]) !== Number(later.args[id])) {
    return null;
  }

  if (!sameNames(earlier.args, later.args)) {
    return null;
  }

  if (later.type === 'note.update' && (!['body,note_id', 'body,note_id,title', 'base,body,note_id', 'base,body,note_id,title'].includes(ownNames(later.args)!.join())
    || String(earlier.args.title) !== String(later.args.title))) {
    return null;
  }

  if (!Object.prototype.hasOwnProperty.call(later.args, 'base')) {
    return { ...later.args };
  }

  const merged = rebase(earlier.args.base, later.args.base);

  if (!merged) {
    return null;
  }

  return { ...later.args, base: merged };
}

export interface Appended {
  seq: number;
  /** The row this write was folded into, when it did not become one of its own. */
  collapsedInto: number | null;
  /** The local id a create minted, negative and unique for ever. */
  mintedLocalId: number | null;
  /**
   * The create's own idempotency token, minted here.
   *
   * ⚠️ RETURNED SO A CALLER CAN FIND THE ROW AGAIN AFTER IT SETTLES. `adopt()`
   * renames a locally-minted task from `-seq` to the id the server gave it, and
   * the local id then names nothing — so anything that must act on the REAL
   * task (an attachment upload is the one) has no handle left. `client_token`
   * survives the rename, because it is a column on the row rather than its
   * name. See `realIdFor()`.
   */
  clientToken: string | null;
}

/**
 * Hold one write, and draw it.
 *
 * ⚠️ THE QUEUE ROW AND THE OVERLAY ARE ONE TRANSACTION. A store showing an edit
 * whose queue row did not land is the single state nothing recovers from: the
 * screen has already told the reader it is saved, and there is nothing left
 * anywhere that says otherwise.
 */
export async function append(
  db: Db,
  write: Write,
  now = Date.now(),
  random?: RandomBytes
): Promise<Appended> {
  const stamp = new Date(now).toISOString();

  // ⚠️ A CREATE IS GIVEN A `client_token` HERE, AT THE MOMENT IT IS HELD, AND
  // NOT WHEN IT IS SENT. It is the create's own idempotency — the batch key
  // covers one ATTEMPT at one body, and a create that is refused, put back and
  // sent again in a later batch under a different key has no other guard. The
  // column is globally unique on the server precisely so that replay survives a
  // workspace switch, which is exactly what an offline queue does.
  //
  // ⚠️ AND THE SERVER REFUSES A NAMED CREATE WITHOUT ONE. A `temp_id` is what
  // later commands in the batch call the new task by; untokened, a retry mints
  // a SECOND task, the name binds to the duplicate, and everything queued
  // behind it acts on the wrong row. `Batch.add` refuses it at this end too.
  // ⚠️ AND A COMMENT IS GIVEN ONE TOO, for the same reason and a sharper cost.
  // `CreateComment`'s rules make it `required` where a create's is `nullable`:
  // a task posted twice is a duplicate somebody can delete, and a comment
  // posted twice is a thing they said twice, on a board other people are
  // reading, for ever.
  // ⚠️ AND A NOTE, for the create's reason rather than the comment's.
  // `uq_notes_client_token` is global like `tasks.client_token`, and
  // `TaskNoteService::create()` answers a retry out of it — so a batch that
  // committed and lost its reply writes one note rather than two.
  // ⚠️ AND `task.log_time`, whose token is `required` at the server. Its
  // caller passes the run's own token; this only guarantees there is one.
  const args =
    (write.type === 'task.create' || write.type === 'comment.create'
      || write.type === 'block.create' || write.type === 'note.create' || write.type === 'task.log_time'
      || write.type === 'section.create' || write.type === 'section.duplicate' || write.type === 'habit.create'
      || write.type === 'view.create')
    && typeof write.args.client_token !== 'string'
      ? { ...write.args, client_token: mintClientToken(random) }
      : write.args;

  write = { ...write, args };

  return db.tx(async () => {
    // A later write naming a held create releases it; a delete cancels both.
    const named = dependsOn(write.type, write.args);
    const held = named !== null && named < 0
      ? await db.get<{ seq: number }>('select seq from queue where seq = ? and tenant_id = ? and next_at = ?', [-named, write.tenantId, HELD])
      : null;

    if (held && write.type === 'note.delete') {
      await db.run('delete from queue where seq = ?', [held.seq]);
      await applyLocally(db, write.tenantId, Number(held.seq), write.type, write.args, stamp);

      return { seq: Number(held.seq), collapsedInto: Number(held.seq), mintedLocalId: null, clientToken: null };
    }

    if (held) {
      await release(db, Number(held.seq));
    }

    // ⚠️ THE BACK OF THE QUEUE, AND ONLY IF IT IS UNCLAIMED. A row carrying a
    // `batch_key` is a row a request is at this moment describing; replacing it
    // would make the key name a body the server never saw, and the retry that
    // follows would send something else under a name the server has already
    // answered.
    const back = await db.get<QueueRow>(
      'select * from queue where tenant_id = ? order by seq desc limit 1',
      [write.tenantId]
    );

    if (back && back.batch_key === null) {
      const folded = collapse(readEntry(back), write);

      if (folded) {
        await db.run('update queue set args = ?, at = ? where seq = ?', [
          JSON.stringify(folded), now, back.seq,
        ]);

        await applyLocally(db, write.tenantId, Number(back.seq), write.type, folded, stamp);

        return {
          seq: Number(back.seq),
          collapsedInto: Number(back.seq),
          mintedLocalId: null,
          clientToken: null,
        };
      }
    }

    const mints = write.type === 'task.create';
    // ⚠️ `day.priority`'s `task_id` IS A LINK, NOT A TARGET. It changes nothing
    // on the task, is queued under the default workspace rather than the
    // task's, and the server stores the sentence unlinked when the task is
    // gone — so as a target it held the task's row as "Waiting to sync" and
    // would have buried the sentence as `orphaned` with a departed task.
    const target = mints || write.type === 'day.priority' ? null : Number(write.args.task_id);

    await db.run(
      `insert into queue (tenant_id, type, args, target_task_id, collapse, mints, next_at, at)
       values (?,?,?,?,?,?,?,?)`,
      [
        write.tenantId, write.type, JSON.stringify(write.args),
        target === null || Number.isNaN(target) ? null : target,
        COLLAPSIBLE[write.type] ? 1 : 0, mints ? 1 : 0, write.hold ? HELD : 0, now,
      ]
    );

    const row = await db.get<{ seq: number }>('select last_insert_rowid() as seq');

    if (!row) {
      throw new QueueError('The queue accepted a row and would not say which.');
    }

    const seq = Number(row.seq);
    const localId = mints ? -seq : null;

    if (write.type === 'task.delete') {
      await snapshotTaskDeleteWithin(db, write.tenantId, Number(write.args.task_id), seq);
    }

    if (localId !== null) {
      // ⚠️ SET AFTER THE INSERT BECAUSE IT IS DERIVED FROM THE SEQ, and the seq
      // is the database's to give. That is also what makes it unrepeatable:
      // `autoincrement` never hands out a value it has handed out before, so a
      // local id names one task for the life of this file.
      await db.run('update queue set target_task_id = ? where seq = ?', [localId, seq]);
    }

    await applyLocally(db, write.tenantId, seq, write.type, write.args, stamp);

    return {
      seq,
      collapsedInto: null,
      mintedLocalId: localId,
      clientToken: typeof write.args.client_token === 'string' ? write.args.client_token : null,
    };
  });
}

const TASK_DELETE_TABLES = [
  'tasks', 'links', 'label_links', 'mine_links', 'mine_label_task',
  'my_reminders', 'field_values', 'followers', 'dependencies', 'time_blocks',
] as const;

type TaskDeleteTable = typeof TASK_DELETE_TABLES[number];
type Snapshot = Record<TaskDeleteTable, Array<Record<string, string | number | null>>>;

async function snapshotTaskDeleteWithin(db: Db, tenantId: number, taskId: number, seq: number): Promise<void> {
  const root = await db.get<{ title: string; space_id: number }>(
    'select title, space_id from tasks where tenant_id = ? and id = ?', [tenantId, taskId]
  );
  if (!root) return;
  const preview = await deletePreview(db, tenantId, taskId);
  const ids = [taskId, ...preview.subtree, ...preview.kept];
  const slots = ids.map(() => '?').join(',');
  const snapshot = {} as Snapshot;
  for (const table of TASK_DELETE_TABLES) {
    const filter = table === 'dependencies'
      ? `(blocker_task_id in (${slots}) or blocked_task_id in (${slots}))`
      : `${table === 'tasks' ? 'id' : 'task_id'} in (${slots})`;
    const allTenants = table === 'time_blocks' && taskId > 0;
    const params = table === 'dependencies' ? [tenantId, ...ids, ...ids] : allTenants ? ids : [tenantId, ...ids];
    snapshot[table] = await db.all(`select * from ${table} where ${allTenants ? '' : 'tenant_id = ? and '}${filter}`, params);
  }
  await db.run('insert into local_task_trash (seq, tenant_id, task_id, title, space_id, snapshot) values (?,?,?,?,?,?)',
    [seq, tenantId, taskId, root.title, root.space_id, JSON.stringify(snapshot)]);
}

/** A delete still in this device's outbox can be undone without a connection. */
export async function pendingTaskDeletes(db: Db, spaceId?: number): Promise<Array<{ seq: number; tenantId: number; taskId: number; title: string }>> {
  const rows = await db.all<{ seq: number; tenant_id: number; task_id: number; title: string }>(
    `select t.seq, t.tenant_id, t.task_id, t.title from local_task_trash t
     join queue q on q.seq = t.seq and q.batch_key is null
     ${spaceId === undefined ? '' : 'where t.space_id = ?'} order by t.seq desc`,
    spaceId === undefined ? [] : [spaceId]
  );
  return rows.map(row => ({ seq: row.seq, tenantId: row.tenant_id, taskId: row.task_id, title: row.title }));
}

export async function restorePendingTaskDelete(db: Db, seq: number): Promise<boolean> {
  return db.tx(async () => {
    const row = await db.get<{ snapshot: string }>(
      `select t.snapshot from local_task_trash t join queue q on q.seq = t.seq
       where t.seq = ? and q.type = 'task.delete' and q.batch_key is null`, [seq]
    );
    if (!row) return false;
    const snapshot = JSON.parse(row.snapshot) as Snapshot;
    await db.run('delete from queue where seq = ? and batch_key is null', [seq]);
    for (const table of TASK_DELETE_TABLES) {
      for (const item of snapshot[table]) {
        const columns = Object.keys(item);
        await db.run(`insert or replace into ${table} (${columns.join(',')}) values (${columns.map(() => '?').join(',')})`,
          columns.map(column => item[column]));
      }
    }
    return true;
  });
}

/** How many writes wait to be sent — a {@link HELD} create is not one yet. */
export async function depth(db: Db, tenantId?: number): Promise<number> {
  const row = await db.get<{ n: number }>(
    tenantId === undefined
      ? `select count(*) as n from queue where next_at <> ${HELD}`
      : `select count(*) as n from queue where tenant_id = ? and next_at <> ${HELD}`,
    tenantId === undefined ? [] : [tenantId]
  );

  return row ? Number(row.n) : 0;
}

/** A held create becomes an ordinary due row, at its own seq. */
export async function release(db: Db, seq: number): Promise<void> {
  await db.run('update queue set next_at = 0 where seq = ? and next_at = ?', [seq, HELD]);
}

/**
 * The preference edits still owed to the server, merged in `seq` order — null
 * when there are none. A claimed row stays in `queue` until `settle` deletes it,
 * so a batch in flight still counts as pending.
 */
export async function queuedProfilePreferences(db: Db): Promise<Record<string, unknown> | null> {
  const rows = await db.all<{ args: string }>("select args from queue where type = 'profile.preferences' order by seq");

  return rows.length === 0 ? null : Object.assign({}, ...rows.map((row) => JSON.parse(row.args)));
}

export async function entries(db: Db, tenantId?: number): Promise<Entry[]> {
  const rows = await db.all<QueueRow>(
    tenantId === undefined
      ? 'select * from queue order by seq'
      : 'select * from queue where tenant_id = ? order by seq',
    tenantId === undefined ? [] : [tenantId]
  );

  return rows.map(readEntry);
}

/**
 * Every workspace with something waiting — a drain loop's worklist.
 *
 * ⚠️ THE HEAD'S `next_at` DECIDES, NOT THE QUEUE'S SMALLEST. A backing-off head
 * with fresh writes behind it has a minimum of zero across its rows, so
 * `min(next_at)` would list the workspace as ready and {@link claim} would
 * rightly answer nothing — a round trip to the database, per workspace, per
 * poll, for a queue that cannot move. The head is the only entry a drain can
 * send, so it is the only one whose clock matters.
 *
 * ⚠️ THE HEAD IS THE FIRST ROW THAT IS NOT {@link HELD}: a workspace holding
 * only a held create has nothing waiting.
 */
export async function waiting(db: Db, now = Date.now()): Promise<number[]> {
  const rows = await db.all<{ tenant_id: number }>(
    `select tenant_id from queue q
      where next_at <= ?
        and seq = (select min(seq) from queue where tenant_id = q.tenant_id and next_at <> ${HELD})
      order by seq`,
    [now]
  );

  return rows.map((row) => Number(row.tenant_id));
}

/**
 * When the earliest held write may next be tried, or null when none is held.
 *
 * ⚠️ THE SAME "HEAD DECIDES" RULE {@link waiting} STATES, for the same reason:
 * a backing-off head with fresh writes behind it has a `min(next_at)` of zero
 * across its rows, so the smallest over the whole table would say "now" about a
 * queue that cannot move — and a caller waking on that answer would spin.
 *
 * A {@link HELD} row is never the head, `waiting`'s rule.
 *
 * ⚠️ AND IT IS AN ABSOLUTE INSTANT, NOT A DELAY. The caller sets a timer, and a
 * phone can sleep between the two; a duration computed here would be spent by
 * the time anything read it.
 */
export async function nextAttemptAt(db: Db): Promise<number | null> {
  const row = await db.get<{ at: number | null }>(
    `select min(next_at) as at from queue q
      where seq = (select min(seq) from queue where tenant_id = q.tenant_id and next_at <> ${HELD})`
  );

  return row && row.at !== null ? Number(row.at) : null;
}

/**
 * Turn the claimed rows into the commands that go on the wire.
 *
 * ⚠️ A LOCAL ID IS REWRITTEN TO A `temp_id` ONLY WHERE THE CREATE THAT MINTS IT
 * IS IN THIS BATCH. That is the server's rule read from this end: `TempIdMap`
 * resolves a name against the names THIS envelope declared, and nothing else. A
 * follow-up whose create is in an earlier batch cannot be here holding a
 * negative id at all — {@link adopt} rewrote every {@link TASK_REFS} field
 * naming it (a neighbour's `after_id`/`before_id` and a child's
 * `parent_task_id` included) the moment the create settled, and the create is
 * always the lower seq, so it is never behind.
 */
function commandsFor(entries: Entry[]): Command[] {
  const names = new Map<number, string>();

  for (const entry of entries) {
    if (entry.mints && entry.targetTaskId !== null) {
      names.set(entry.targetTaskId, tempName(entry.seq));
    }
  }

  return entries.map((entry) => {
    const args: Record<string, unknown> = { ...entry.args };

    for (const field of TASK_REFS[entry.type] ?? []) {
      const value = args[field];

      if (typeof value === 'number' && names.has(value)) {
        args[field] = names.get(value);
      }
    }

    const command: Command = { id: wireId(entry.seq), type: entry.type, args };

    if (entry.mints) {
      command.temp_id = tempName(entry.seq);
    }

    return command;
  });
}

export interface ClaimOptions {
  tenantId: number;
  now?: number;
  limit?: number;
  random?: RandomBytes;
  /** For a test that wants a fixed key; otherwise one is minted. */
  key?: string;
}

/**
 * Take the front of one workspace's queue, stamp it, and commit before sending.
 *
 * ⚠️ THE COMMIT IS THE POINT. The key is on the rows in the database BEFORE the
 * request is built, so a process killed at any instant afterwards reopens to a
 * batch that knows its own name. Mint the key at send time instead and a kill
 * between the send and the answer leaves rows that will be sent again under a
 * key the server has never seen — which is a second execution of every write in
 * them.
 *
 * ⚠️ AND AN ALREADY-CLAIMED BATCH IS RESUMED, NEVER JOINED. Rows carrying a
 * `batch_key` are a request somebody has already described; adding to them
 * would change the body under its own name. This is also what makes a second
 * concurrent drain harmless without a lease: it finds the same batch and sends
 * the same bytes.
 */
export async function claim(db: Db, options: ClaimOptions): Promise<Claim | null> {
  const now = options.now ?? Date.now();
  const limit = Math.min(options.limit ?? MAX_COMMANDS, MAX_COMMANDS);

  if (options.key !== undefined && !KEY_PATTERN.test(options.key)) {
    throw new QueueError(`An idempotency key must match ${KEY_PATTERN}; the server ignores one that does not.`);
  }

  return db.tx(async () => {
    const held = await db.all<QueueRow>(
      'select * from queue where tenant_id = ? and batch_key is not null order by seq',
      [options.tenantId]
    );

    if (held.length) {
      const key = held[0].batch_key as string;
      // ⚠️ ONE KEY PER BATCH, AND ROWS OF A SECOND KEY WOULD BE A BUG THIS
      // FILE MUST NOT PAPER OVER BY SENDING THEM TOGETHER.
      const batch = held.filter((row) => row.batch_key === key).map(readEntry);

      if (batch[0].nextAt > now) {
        return null;
      }

      return {
        key,
        tenantId: options.tenantId,
        entries: batch,
        commands: commandsFor(batch),
        resumed: true,
        tries: batch[0].tries,
      };
    }

    // ⚠️ A {@link HELD} ROW TAKES NO PLACE IN THE LIMIT: enough of them at the
    // head would fill it and leave nothing claimable in front of due writes.
    const rows = await db.all<QueueRow>(
      'select * from queue where tenant_id = ? and next_at <> ? order by seq limit ?',
      [options.tenantId, HELD, limit]
    );

    if (!rows.length) {
      return null;
    }

    // ⚠️ THE DUE PREFIX, AND ONLY THE PREFIX. An entry behind a backing-off one
    // is never sent early: two writes to a task landing out of order leave it in
    // the state of whichever lost, and nothing tells the reader which. This used
    // to check `rows[0]` and then claim every row it had selected, which is the
    // same thing ONLY while `settle` stamps one `next_at` across a whole batch
    // and appended rows carry zero — an invariant nothing stated and no test
    // held. Cutting the list is what the comment always claimed.
    const due: Entry[] = [];

    // ⚠️ AND IT STOPS AT A COMMAND NAMING A ROW THIS BATCH IS STILL CREATING,
    // WHICH IS THE PROTOCOL'S OWN RULE READ FROM THIS END. `CreateTimeBlock`'s
    // docblock states it for a block: "a `block.move` queued behind a
    // `block.create` in the same batch has no way to name the row it just made
    // and must wait for a real id" — `TempIdMap` binds a TASK's id and nothing
    // else, so {@link TASK_REFS} deliberately leaves `block_id` and `note_id`
    // out and {@link commandsFor} cannot substitute anything here. Sent
    // together, the follow-up goes on the wire carrying the raw local id, the
    // handler answers 404, and the gesture is buried while the row on screen
    // still shows it. Cut here, the create settles alone and
    // `adoptBlockWithin` / `adoptNoteWithin`'s queue tail rewrites the
    // follow-up to the real id before the next claim builds it.
    //
    // ⚠️ ONLY WHEN THE CREATE IS IN THIS PREFIX. A negative `block_id` or
    // `note_id` whose create has left the queue is a row nothing will ever
    // rewrite; cutting for that one would return `null` for ever and wedge the
    // whole workspace's queue behind it. It goes out, is refused, and lands in
    // the tray — which is what happens today and is not a wedge.
    const minting = new Set<number>();
    const forking = new Set<number>();
    // ⚠️ A HELD CREATE, AND ANYTHING NAMING IT, IS STEPPED OVER — `continue`,
    // never `break` — see {@link HELD}. Everything else keeps its order.
    const stepped = new Set((await db.all<{ seq: number }>(
      'select seq from queue where tenant_id = ? and next_at = ?', [options.tenantId, HELD]
    )).map((row) => -Number(row.seq)));

    for (const row of rows) {
      const entry = readEntry(row);
      const names = dependsOn(entry.type, entry.args);

      if (names !== null && stepped.has(names)) {
        stepped.add(-entry.seq);
        continue;
      }

      if (entry.nextAt > now) {
        break;
      }

      if (MINTS_ROW.includes(entry.type)) {
        minting.add(-entry.seq);
      }

      if (names !== null && minting.has(names)) {
        break;
      }

      // ⚠️ AND AT A LATER WRITE NAMING A NOTE A BASED `note.update` IN THIS
      // BATCH MAY FORK. A body edit plus a rename collapse will not fold would
      // both meet the stale base and fork twice. Cut here, the fork settles
      // alone and `forkNoteWithin` re-points the follower to the copy.
      if (names !== null && DEPENDS_ON[entry.type] === 'note_id' && forking.has(names)) {
        break;
      }

      if (entry.type === 'note.update' && Object.prototype.hasOwnProperty.call(entry.args, 'base')) {
        forking.add(Number(entry.args.note_id));
      }

      // ⚠️ AND A SECTION STILL QUEUED IN ANOTHER WORKSPACE: a placement is
      // queued under the task's, the personal board's section under its own.
      if (names !== null && names < 0 && await db.get('select seq from queue where seq = ? and tenant_id <> ?', [-names, options.tenantId])) {
        break;
      }

      due.push(entry);
    }

    if (due.length === 0) {
      return null;
    }

    const ready = due;

    const key = options.key ?? mintIdempotencyKey(options.random);
    const seqs = ready.map((entry) => entry.seq);

    await db.run(
      `update queue set batch_key = ?, sent_at = ? where seq in (${seqs.map(() => '?').join(',')})`,
      [key, now, ...seqs] as SqlValue[]
    );

    return {
      key,
      tenantId: options.tenantId,
      entries: ready.map((entry) => ({ ...entry, batchKey: key, sentAt: now })),
      commands: commandsFor(ready),
      resumed: false,
      tries: ready[0].tries,
    };
  });
}

/** Put a claimed batch back, unsent — a session that lapsed, or a drain called off. */
export async function unclaim(db: Db, claimed: Claim): Promise<void> {
  await db.run('update queue set batch_key = null, sent_at = null where batch_key = ?', [claimed.key]);
}

const forksKept = new Set<(tenantId: number, taskId: number) => void>();

/** Hear a description fork the server refused and kept as a comment (collab P6 review G-1). */
export function onForkKept(listener: (tenantId: number, taskId: number) => void): () => void {
  forksKept.add(listener);
  return () => { forksKept.delete(listener); };
}

/** Say it in a task window, which holds no queue: main hands it the news (collab P8 review S4). */
export function announceForkKept(tenantId: number, taskId: number): void {
  forksKept.forEach(listener => listener(tenantId, taskId));
}

async function bury(
  db: Db,
  entry: Entry,
  reason: Buried['reason'],
  now: number,
  code: string | null = null,
  message: string | null = null,
  httpStatus: number | null = null,
  detail: Record<string, unknown> | null = null
): Promise<void> {
  await db.run(
    `insert into dead (tenant_id, seq, type, args, target_task_id, reason, code, message, http_status, detail, at)
     values (?,?,?,?,?,?,?,?,?,?,?)`,
    [
      entry.tenantId, entry.seq, entry.type, JSON.stringify(entry.args),
      entry.targetTaskId, reason, code, message, httpStatus,
      detail === null ? null : JSON.stringify(detail), now,
    ]
  );
}

/**
 * The local ids a settlement has given up on: tasks, and the rows that are
 * minted without being `mints`.
 */
interface Dropped {
  /** `target_task_id` values — what {@link orphaned} used to be on its own. */
  tasks: Set<number>;
  /** `-seq` values for a comment, a block, a note or a section. */
  rows: Set<number>;
  /**
   * The sections among `rows` the server REFUSED — the only ones known not to
   * exist there. A card moved into one goes to "No section"; into any other
   * dropped section (a lost reply, an exhausted batch) its move is buried, since
   * the server most likely made the section and a struck move would really move it.
   */
  refused: Set<number>;
}

const nothingDropped = (): Dropped => ({ tasks: new Set(), rows: new Set(), refused: new Set() });

/**
 * Drop the optimistic rows every create in this batch drew, and say which.
 *
 * ⚠️ IT RETURNS THE IDS BECAUSE DROPPING THE ROW IS HALF THE JOB. Every caller
 * of this owes {@link orphanDependents} the other half — a command queued
 * BEHIND the batch, naming one of these ids, is a command nothing will ever
 * rewrite and the server will answer 404 about.
 *
 * ⚠️ MUST BE CALLED INSIDE THE SETTLING TRANSACTION.
 */
async function forgetMints(db: Db, claimed: Claim): Promise<Dropped> {
  const dropped = nothingDropped();

  for (const entry of claimed.entries) {
    if (entry.mints && entry.targetTaskId !== null && entry.targetTaskId < 0) {
      await forgetLocalMintWithin(db, entry.tenantId, entry.targetTaskId);
      dropped.tasks.add(entry.targetTaskId);
    }

    // ⚠️ AND THE ROWS THAT ARE MINTED WITHOUT BEING `mints` — see
    // {@link MINTS_ROW}. All three leave a negative-id row behind when the
    // batch is condemned, and all three must be swept or the reader keeps a
    // line, a block or a page that will never be sent and looks exactly like
    // one that was.
    if (entry.type === 'comment.create') {
      await forgetLocalSayWithin(db, entry.tenantId, -entry.seq);
      // ⚠️ ADDED WITH `comment.update`/`comment.delete`. A comment condemned
      // alongside an edit or a removal naming its local id, in the same
      // batch, must retire that dependent too — see {@link orphanDependents}'s
      // `dropped.rows` sweep below, driven by {@link DEPENDS_ON}.
      dropped.rows.add(-entry.seq);
    }
    if (entry.type === 'block.create') {
      await forgetLocalBlockWithin(db, entry.tenantId, -entry.seq);
      dropped.rows.add(-entry.seq);
    }
    if (entry.type === 'note.create') {
      await forgetLocalNoteWithin(db, entry.tenantId, -entry.seq);
      dropped.rows.add(-entry.seq);
    }
    if (entry.type === 'section.create') {
      await forgetLocalSectionWithin(db, entry.tenantId, -entry.seq);
      dropped.rows.add(-entry.seq);
    }
    if (entry.type === 'habit.create') {
      await forgetLocalHabitWithin(db, -entry.seq);
      dropped.rows.add(-entry.seq);
    }
    if (entry.type === 'view.create') {
      await forgetLocalViewWithin(db, -entry.seq);
      dropped.rows.add(-entry.seq);
    }
  }

  return dropped;
}

/**
 * Bury every write still queued that names a row this settlement gave up on.
 *
 * ⚠️ THE ONE SWEEP, CALLED FROM ALL FOUR PATHS, AND IT USED TO BE CALLED FROM
 * ONE. A refused create ran it; a `requery`, an exhausted batch and a
 * {@link condemn} did not — they dropped the optimistic row and deleted their
 * own queue entries, and a follow-up queued BEHIND the batch was left naming
 * `-7` for ever. It goes out, earns a 404, and lands in the tray as a refusal
 * about a row that never existed — the exact outcome the refused-create sweep
 * exists to prevent, reached by three doors it was not watching. True for
 * tasks since the first phase and for blocks since batch 4; notes would have
 * been the third.
 *
 * ⚠️ CALLED AFTER THE BATCH'S OWN ROWS HAVE GONE, NEVER BEFORE. A command
 * INSIDE the batch has its own verdict — applied, exhausted, undeliverable —
 * and burying it here as `orphaned` would overwrite the true one. Only what is
 * left behind is an orphan.
 *
 * ⚠️ THE TASKS FIRST, BECAUSE BURYING A DEPENDENT CREATE FEEDS THE SECOND
 * PASS. A refused `task.create` buries the `block.create` that names it, and a
 * drag of THAT block is two links down; adding the block's local id as it goes
 * is what lets the second pass see it. A note is never in that chain — a note
 * names no task, so `append` stores NULL in `target_task_id` for all three
 * `note.*` and this query cannot reach one.
 *
 * ⚠️ MUST BE CALLED INSIDE THE SETTLING TRANSACTION.
 */
async function orphanDependents(db: Db, tenantId: number, dropped: Dropped, now: number): Promise<void> {
  for (const localId of dropped.tasks) {
    const rows = await db.all<QueueRow>('select * from queue where tenant_id = ? and target_task_id = ?', [
      tenantId, localId,
    ]);

    for (const row of rows) {
      const entry = readEntry(row);

      await bury(db, entry, 'orphaned', now);
      await db.run('delete from queue where seq = ?', [row.seq]);

      // A comment on a task that will never exist goes with the task.
      if (entry.type === 'comment.create') {
        await forgetLocalSayWithin(db, entry.tenantId, -entry.seq);
        // Its own dependents follow it — an edit or a removal queued behind
        // it naming this local id is a second link in the same chain the
        // block branch below already walks.
        dropped.rows.add(-entry.seq);
      }
      if (entry.type === 'block.create') {
        await forgetLocalBlockWithin(db, entry.tenantId, -entry.seq);
        dropped.rows.add(-entry.seq);
      }
    }

    await forgetLocalMintWithin(db, tenantId, localId);
  }

  // ⚠️ A NEIGHBOUR IS NOT A TARGET. A drop queued beside the unsent row names
  // it as `after_id`/`before_id`, which `target_task_id` never sees; left in,
  // the server gets a negative neighbour. The move itself stands — the
  // neighbour is struck, and a move left naming none goes to the end.
  if (dropped.tasks.size > 0) {
    for (const row of await db.all<QueueRow>(`select * from queue where tenant_id = ? and type in ('task.place', 'task.move')`, [tenantId])) {
      const args = JSON.parse(row.args) as Record<string, unknown>;
      const struck = ['after_id', 'before_id'].filter((field) => dropped.tasks.has(Number(args[field])));

      if (struck.length === 0) continue;

      for (const field of struck) delete args[field];
      if (args.after_id == null && args.before_id == null) args.at ??= 'end';

      await db.run('update queue set args = ? where seq = ?', [JSON.stringify(args), row.seq]);
    }
  }

  if (dropped.rows.size === 0) {
    return;
  }

  // ⚠️ DRIVEN BY {@link DEPENDS_ON}, WHICH IS THE LIST {@link claim} CUTS ON.
  // The two must agree: a follow-up `claim` refuses to send is a follow-up
  // this sweep is the only thing that can retire.
  // ⚠️ A CARD COMMAND NAMING A SECTION IS SWEPT IN EVERY WORKSPACE'S QUEUE: a
  // placement is queued under the task's, the personal board's section under its own.
  const types = Object.keys(DEPENDS_ON) as CommandType[];
  const rows = await db.all<QueueRow>(
    `select * from queue where (tenant_id = ? or type in (${SECTION_STRIKES.map(() => '?').join(',')}))
       and type in (${types.map(() => '?').join(',')})`,
    [tenantId, ...SECTION_STRIKES, ...types] as SqlValue[]
  );
  const list = (entry: Entry): unknown => entry.args.section_ids ?? entry.args.habit_ids;
  const names = (entry: Entry): number[] => (Array.isArray(list(entry))
    ? (list(entry) as unknown[]).map(Number)
    : [dependsOn(entry.type, entry.args) ?? NaN]).filter((id) => dropped.rows.has(id));

  for (const row of rows) {
    const entry = readEntry(row);
    const gone = names(entry);

    // A refused section's card commands are struck below, not buried — and a
    // task made in a section that is gone is still made, unsectioned: burying
    // it would lose what the reader typed and strand its local row.
    if (gone.length === 0 || entry.type === 'task.create'
      || (SECTION_STRIKES.includes(entry.type) && gone.every((id) => dropped.refused.has(id)))) {
      continue;
    }

    // A habit order still stands without the one habit that never came to be.
    if (entry.type === 'habit.reorder') {
      const kept = (entry.args.habit_ids as unknown[]).filter((id) => !dropped.rows.has(Number(id)));

      await db.run('update queue set args = ? where seq = ?', [JSON.stringify({ ...entry.args, habit_ids: kept }), row.seq]);
      continue;
    }

    await bury(db, entry, 'orphaned', now);
    await db.run('delete from queue where seq = ?', [row.seq]);
  }

  // ⚠️ A CARD MOVED INTO A SECTION THE SERVER REFUSED STILL MOVED. It goes to
  // "No section" — where a deleted section's cards go — and a reorder drops the
  // id; neither is buried.
  for (const row of await db.all<QueueRow>(
    `select * from queue where type in (${SECTION_STRIKES.map(() => '?').join(',')})`, [...SECTION_STRIKES] as SqlValue[]
  )) {
    const args = JSON.parse(row.args) as Record<string, unknown>;

    const struck = row.type === 'task.create' ? dropped.rows : dropped.refused;

    if (Array.isArray(args.section_ids) && args.section_ids.some((id) => struck.has(Number(id)))) {
      args.section_ids = args.section_ids.filter((id) => !struck.has(Number(id)));
    } else if (struck.has(Number(args.section_id))) {
      args.section_id = null;
    } else {
      continue;
    }

    await db.run('update queue set args = ? where seq = ?', [JSON.stringify(args), row.seq]);
  }
}

/**
 * Bury a whole batch this device should never have sent, and take it out of the
 * queue.
 *
 * ⚠️ WITHOUT THIS THE QUEUE WEDGES FOR EVER. `readBatch` throws for any 4xx
 * that is not a 425 or a 403 — a malformed envelope, a duplicate id, a body the
 * server will refuse every single time — and the rows keep their `batch_key`,
 * so the next claim resumes that exact batch, rebuilds the same request and
 * throws again. Nothing behind it can ever go out. The same is true of a
 * `BatchError` raised while BUILDING the request. Both are defects in what was
 * queued rather than answers about it, so they belong in the tray with the
 * reason written down, not in an unbounded loop.
 */
export async function condemn(
  db: Db,
  claimed: Claim,
  message: string,
  status: number | null = null,
  now = Date.now()
): Promise<number> {
  return db.tx(async () => {
    for (const entry of claimed.entries) {
      await bury(db, entry, 'undeliverable', now, null, message, status, null);
    }

    const dropped = await forgetMints(db, claimed);

    await db.run('delete from queue where batch_key = ?', [claimed.key]);
    await orphanDependents(db, claimed.tenantId, dropped, now);

    return claimed.entries.length;
  });
}

export interface Settlement {
  /**
   * How many of the claimed rows the answer actually mentioned.
   *
   * ⚠️ ZERO IS A BROKEN ANSWER, NOT AN EMPTY ONE. The server names every
   * command it was sent — applied, refused or skipped — so a 200 that mentions
   * none of them is a reply to a request this device did not make. The rows are
   * put back unclaimed either way; a drain that kept going would send them
   * again, get the same answer, and spin until its ceiling.
   */
  matched: number;
  sent: number;
  refused: number;
  skipped: number;
  /** temp_id → the id the server minted, already adopted into the store. */
  minted: Map<string, number>;
  /** True when the caller must sync before it can say what happened. */
  requery: boolean;
  /** True when the whole batch is waiting on a backoff. */
  retrying: boolean;
  exhausted: boolean;
}

/**
 * Apply one batch's answer to the rows that produced it.
 *
 * ⚠️ ONE TRANSACTION, AND NOTHING IS REPORTED UNTIL IT COMMITS. The web outbox
 * had to argue this against a store that could accept a write and abort the
 * transaction afterwards; here it is simply what a transaction is. A settle
 * that throws leaves the batch exactly as it was — claimed, keyed, and about to
 * be sent again unchanged, which is the safe direction.
 */
export async function settle(
  db: Db,
  claimed: Claim,
  outcome: BatchOutcome,
  now = Date.now()
): Promise<Settlement> {
  return db.tx(async () => {
    const bySeq = new Map(claimed.entries.map((entry) => [entry.seq, entry]));
    const report: Settlement = {
      matched: 0, sent: 0, refused: 0, skipped: 0,
      minted: new Map(), requery: false, retrying: false, exhausted: false,
    };

    if (outcome.verdict === 'requery') {
      // ⚠️ THE ROWS GO, AND NOTHING IS BURIED. The status was 200 and the work
      // happened — that is the whole guarantee the key makes; what the server
      // could not keep is the record of WHICH commands applied. Re-sending them
      // under a fresh key would do the work a second time, and telling the
      // reader they were refused would be false. The store is reconciled by the
      // sync the caller now owes.
      // ⚠️ AND THE LOCAL ROWS ANY CREATE IN IT WROTE. The work happened, so the
      // server minted the task and the next pull brings it down — while the
      // negative-id row this device drew optimistically is now orphaned from
      // the queue entry that named it, so nothing will ever adopt it or clean
      // it up. Left behind, the reader sees the same task twice for ever, one
      // of which can never be edited or completed against the server.
      const dropped = await forgetMints(db, claimed);

      await db.run('delete from queue where batch_key = ?', [claimed.key]);
      // ⚠️ AND WHAT WAS QUEUED BEHIND THEM. The work happened, so the server
      // minted a real id — but nothing left on this device can map `-seq` to
      // it, so an edit queued against the local id is unsendable. Buried as
      // `orphaned` the tray says so; left queued it earns a 404 and reads as a
      // refusal of the edit rather than a consequence of the lost reply.
      await orphanDependents(db, claimed.tenantId, dropped, now);
      report.requery = true;
      report.matched = claimed.entries.length;

      return report;
    }

    if (outcome.verdict === 'retry') {
      const tries = claimed.tries + 1;

      if (tries >= MAX_TRIES) {
        for (const entry of claimed.entries) {
          // ⚠️ NO DETAIL, AND NOT BECAUSE ONE WAS MISLAID. An exhausted batch's
          // last answer was a 5xx, a 425 or no answer at all — a server that
          // never decided anything about it — so there is no per-command
          // verdict to show and the tray must not pretend there is.
          await bury(db, entry, 'exhausted', now, null, null, outcome.status ?? null, null);
        }

        // ⚠️ SAME AS THE REFUSED-CREATE CASCADE BELOW, AND IT USED TO DISAGREE
        // WITH IT. Nothing will ever send these, so a task this device made up
        // will never exist anywhere else — and a negative-id row with no queue
        // entry behind it is a card that looks real, syncs never, and cannot be
        // completed.
        const dropped = await forgetMints(db, claimed);

        await db.run('delete from queue where batch_key = ?', [claimed.key]);
        await orphanDependents(db, claimed.tenantId, dropped, now);
        report.exhausted = true;
        report.refused = claimed.entries.length;
        report.matched = claimed.entries.length;

        return report;
      }

      // ⚠️ THE KEY STAYS ON THE ROWS. A retry is the SAME request; a fresh key
      // would be a second execution of anything the first attempt did reach.
      await db.run('update queue set tries = ?, next_at = ? where batch_key = ?', [
        tries, now + backoffFor(tries), claimed.key,
      ]);

      report.retrying = true;
      report.matched = claimed.entries.length;

      return report;
    }

    // ⚠️ TWO SETS, BECAUSE `mints` MEANS "THIS BRINGS A TASK INTO BEING".
    // A refused `block.create` or `note.create` has no `target_task_id` to be
    // keyed by, so its dependents are found by type and matched on the field
    // {@link DEPENDS_ON} names. {@link orphanDependents} walks both.
    const dropped = nothingDropped();

    for (const result of outcome.results) {
      const seq = seqOfWireId(result.id);
      const entry = seq === null ? undefined : bySeq.get(seq);

      if (!entry) {
        // A slot naming a row this batch did not send. Nothing to settle.
        continue;
      }

      report.matched += 1;

      if (isOk(result)) {
        await db.run('delete from queue where seq = ?', [entry.seq]);

        // ⚠️ A COMMENT IS THE SECOND THING THIS CLIENT MINTS AN ID FOR, and it
        // is settled here rather than through `minted` because it is not a
        // TASK: that map is keyed by the `temp_id` a create carries, which
        // exists so LATER COMMANDS can name the new row. The id comes back in
        // this command's own answer and the local row is renamed on the spot
        // — or dropped, if the pull that carries the server's copy got here
        // first — and either way `adoptCommentWithin` repoints anything
        // `comment.update`/`comment.delete` queued behind it against `-seq`.
        if (entry.type === 'comment.create') {
          const said = Number((result.data as { comment_id?: unknown } | undefined)?.comment_id);

          if (Number.isInteger(said) && said > 0) {
            await adoptCommentWithin(db, entry.tenantId, -entry.seq, said);
          } else {
            // ⚠️ AN `ok` WITH NO `comment_id` IS STILL AN UNADOPTABLE ROW, AND
            // A COMMENT NOW HAS DEPENDENTS WHERE IT USED TO HAVE NONE — the
            // block/note precedent this branch used to be the one exception
            // to. The queue entry is deleted either way, so leaving the
            // `-seq` row would strand a line that syncs never and leave any
            // edit or removal queued against it naming an id nobody can
            // resolve.
            await forgetLocalSayWithin(db, entry.tenantId, -entry.seq);
            dropped.rows.add(-entry.seq);
          }
        }

        if (entry.type === 'block.create') {
          const blockId = Number((result.data as { block_id?: unknown } | undefined)?.block_id);

          if (Number.isInteger(blockId) && blockId > 0) {
            await adoptBlockWithin(db, entry.tenantId, -entry.seq, blockId);
          } else {
            // ⚠️ AN `ok` WITH NO `block_id` IS STILL AN UNADOPTABLE ROW, and a
            // block has dependents where a comment has none. The queue entry is
            // deleted either way, so leaving the `-seq` row would strand it for
            // ever — a block on screen that syncs never — and leave every move
            // queued against it naming an id nobody can resolve. The server did
            // make the block, so the next pull brings down its real copy; what
            // this device invented goes, with its dependents.
            await forgetLocalBlockWithin(db, entry.tenantId, -entry.seq);
            dropped.rows.add(-entry.seq);
          }
        }

        // ⚠️ A NOTE IS THE THIRD ROW THIS CLIENT MINTS AN ID FOR, and it is
        // settled here rather than through `minted` for the comment's reason:
        // that map is keyed by the `temp_id` a create carries, and the server
        // refuses a `temp_id` on any command that does not mint a TASK. The
        // id comes back in this command's own answer, and the local row is
        // renamed on the spot — or dropped, if the pull carrying the server's
        // copy got here first.
        if (entry.type === 'note.create') {
          const noteId = Number((result.data as { note_id?: unknown } | undefined)?.note_id);

          if (Number.isInteger(noteId) && noteId > 0) {
            // ⚠️ `existing: true` IS A NOTE SOMEBODY ELSE WROTE FIRST (a day's note, made by the web or a phone), and
            // the create's body went nowhere: `adoptNoteWithin` keeps the row or drops it, and the next pull writes the
            // server's text over it. When nothing is queued behind the create to carry that body, it rides as a based
            // update — which forks unless the server's note already says the same. Asked BEFORE the adoption, which
            // renames the `-seq` the queued edits name.
            const body = entry.args.body;
            const carried = (result.data as { existing?: unknown } | undefined)?.existing === true && typeof body === 'string' && body !== ''
              && !(await db.all<{ args: string }>("select args from queue where tenant_id = ? and type = 'note.update'", [entry.tenantId]))
                .some((row) => Number((JSON.parse(row.args) as Record<string, unknown>).note_id) === -entry.seq);

            await adoptNoteWithin(db, entry.tenantId, -entry.seq, noteId);

            if (carried) {
              await db.run(
                `insert into queue (tenant_id, type, args, target_task_id, collapse, mints, next_at, at) values (?,?,?,?,?,?,?,?)`,
                [entry.tenantId, 'note.update', JSON.stringify({ note_id: noteId, body, base: { body } }), null, COLLAPSIBLE['note.update'] ? 1 : 0, 0, 0, now]
              );
            }
          } else {
            // An `ok` with no `note_id` is an unadoptable row with dependents,
            // exactly as a block's is: the queue entry goes either way, so
            // leaving the `-seq` row would strand a page that syncs never and
            // leave every edit queued against it naming an id nobody can
            // resolve. The server did write the note, so the next pull brings
            // down its real copy.
            await forgetLocalNoteWithin(db, entry.tenantId, -entry.seq);
            dropped.rows.add(-entry.seq);
          }
        }

        // ⚠️ A BASED `note.update` THE SERVER FORKED: `ok`, but the writer's
        // body went to a new note. The copy lands locally, the original takes
        // `theirs`, and writes queued behind it follow the copy.
        if (entry.type === 'note.update') {
          const data = result.data as { forked?: { note_id: number; title: string; folder_id: number | null } | null; theirs?: { title: string; body: string } | null } | undefined;

          if (data?.forked && Number(data.forked.note_id) > 0) {
            await forkNoteWithin(db, entry.tenantId, Number(entry.args.note_id), data.forked, entry.args.body, data.theirs ?? null);
          }
        }

        // A section, the note's way: the id comes back as `section_id`.
        if (entry.type === 'section.create') {
          const sectionId = Number((result.data as { section_id?: unknown } | undefined)?.section_id);

          if (Number.isInteger(sectionId) && sectionId > 0) {
            await adoptSectionWithin(db, entry.tenantId, -entry.seq, sectionId);
          } else {
            await forgetLocalSectionWithin(db, entry.tenantId, -entry.seq);
            dropped.rows.add(-entry.seq);
          }
        }

        // A habit, the section's way: the id comes back as `habit_id`.
        if (entry.type === 'habit.create') {
          const habitId = Number((result.data as { habit_id?: unknown } | undefined)?.habit_id);

          if (Number.isInteger(habitId) && habitId > 0) {
            await adoptHabitWithin(db, -entry.seq, habitId);
          } else {
            await forgetLocalHabitWithin(db, -entry.seq);
            dropped.rows.add(-entry.seq);
          }
        }

        // A saved view, the habit's way: the id comes back as `view_id`.
        if (entry.type === 'view.create') {
          const viewId = Number((result.data as { view_id?: unknown } | undefined)?.view_id);

          if (Number.isInteger(viewId) && viewId > 0) {
            await adoptViewWithin(db, -entry.seq, viewId);
          } else {
            await forgetLocalViewWithin(db, -entry.seq);
            dropped.rows.add(-entry.seq);
          }
        }

        report.sent += 1;

        continue;
      }

      // ⚠️ A REMOVAL THAT FINDS NOTHING HAS DONE ITS JOB. A replayed
      // `block.delete` — its first answer lost — meets the block its first
      // application already took: that 404 is the removal holding, not a
      // refusal to file in the tray.
      if (isError(result) && (entry.type === 'block.delete' || entry.type === 'view.delete') && result.error.code === 'not_found') {
        await db.run('delete from queue where seq = ?', [entry.seq]);
        report.sent += 1;

        continue;
      }

      if (isError(result)) {
        // A refusal changes no server row, so the next delta may omit it.
        // Persist the need for an authoritative reset in this settlement's
        // transaction, including when the following pull fails or we restart.
        await db.run('delete from cursors where tenant_id = ?', [entry.tenantId]);

        // ⚠️ AND THE DEFAULT WORKSPACE'S, for the two refusals that touched
        // `my_reminders`: that set arrives only in the default answer, hash-
        // gated, so a refused `task.reminders` elsewhere would keep its
        // optimistic rows, and a refused `task.delete` the rows it took,
        // until the set next changed on the server. A fresh cursor resends it.
        if (entry.type === 'task.reminders' || entry.type === 'task.delete') {
          const home = await defaultWorkspaceOf(db);

          if (home !== null) await db.run('delete from cursors where tenant_id = ?', [home.tenantId]);
        }

        await db.run('delete from queue where seq = ?', [entry.seq]);

        // ⚠️ A REFUSED DESCRIPTION FORK IS NOT THE TRAY'S (collab P6 review G-1): the server kept its
        // words as a comment, so "Change it back" would only write them twice. The host says so.
        if (entry.type === 'task.update' && entry.args.fork === true && Number(result.error.http_status) === 409) {
          forksKept.forEach(listener => listener(entry.tenantId, Number(entry.args.task_id)));
        } else {
          await bury(
            db, entry, 'refused', now,
            String(result.error.code ?? ''), String(result.error.message ?? ''),
            Number(result.error.http_status) || null, result.error as Record<string, unknown>
          );
        }
        report.refused += 1;

        // The tray keeps the words; the thread must not keep a line nobody
        // else will ever see. See `forgetLocalSayWithin`.
        if (entry.type === 'comment.create') {
          await forgetLocalSayWithin(db, entry.tenantId, -entry.seq);
          // Its own dependents follow it — `comment.update`/`comment.delete`
          // queued behind it naming this local id, per `DEPENDS_ON`.
          dropped.rows.add(-entry.seq);
        }

        if (entry.type === 'block.create') {
          await forgetLocalBlockWithin(db, entry.tenantId, -entry.seq);
          dropped.rows.add(-entry.seq);
        }

        // The tray keeps the words; the board must not keep a page nobody
        // else will ever open. See `forgetLocalNoteWithin`.
        if (entry.type === 'note.create') {
          await forgetLocalNoteWithin(db, entry.tenantId, -entry.seq);
          dropped.rows.add(-entry.seq);
        }

        if (entry.type === 'section.create') {
          await forgetLocalSectionWithin(db, entry.tenantId, -entry.seq);
          dropped.rows.add(-entry.seq);
          dropped.refused.add(-entry.seq);
        }

        if (entry.type === 'habit.create') {
          await forgetLocalHabitWithin(db, -entry.seq);
          dropped.rows.add(-entry.seq);
        }

        if (entry.type === 'view.create') {
          await forgetLocalViewWithin(db, -entry.seq);
          dropped.rows.add(-entry.seq);
        }

        if (entry.mints && entry.targetTaskId !== null) {
          dropped.tasks.add(entry.targetTaskId);
        }

        continue;
      }

      if (isSkipped(result)) {
        // ⚠️ PUT BACK UNCLAIMED AND UNCOUNTED. The server says it never reached
        // them, so they have not been tried: bumping `tries` here would spend a
        // write's whole retry budget on refusals that were never about it.
        await db.run('update queue set batch_key = null, sent_at = null where seq = ?', [entry.seq]);
        report.skipped += 1;
      }
    }

    // ⚠️ A REFUSED CREATE TAKES ITS DEPENDENTS WITH IT. They name a row that
    // will never exist: left queued they would go out with `task_id: -7` or
    // `note_id: -7`, and the server would answer 404 about something nobody
    // can look up — one round trip and one baffling tray entry per dependent.
    // Buried as `orphaned`, the tray can say the true thing instead, which is
    // that the create failed. Run AFTER the loop above, which has already
    // deleted every row this batch carried, so only what is left behind is an
    // orphan.
    await orphanDependents(db, claimed.tenantId, dropped, now);

    // ⚠️ AFTER THE ROWS HAVE MOVED, SO IT REWRITES ONLY WHAT IS LEFT. A skipped
    // follow-up put back a moment ago is exactly what needs the real id.
    const adopted = new Map<number, number>();

    for (const [name, realId] of outcome.minted) {
      const seq = seqOfTempName(name);

      if (seq === null) {
        continue;
      }

      await adoptWithin(db, claimed.tenantId, -seq, realId, false);
      adopted.set(-seq, realId);
      report.minted.set(name, realId);
    }

    // The queue's references, every minted id at once — one read, not one per id.
    await repointTaskRefs(db, claimed.tenantId, adopted);

    // Anything still carrying this key was never mentioned in the answer.
    await db.run('update queue set batch_key = null, sent_at = null where batch_key = ?', [claimed.key]);

    return report;
  });
}

/**
 * Bury every write held for a workspace this account can no longer reach.
 *
 * ⚠️ THEY CANNOT BE SENT AND MUST NOT BE SILENTLY DROPPED. A membership taken
 * away makes every queued write for that workspace a permanent 403 — left
 * queued they put the workspace on {@link waiting}'s list for ever and buy one
 * refused round trip per sync. Deleted quietly, the reader's unsent work
 * vanishes with no record that it ever existed. Buried, the tray can say the
 * true thing: this was yours, it was never sent, and here is why.
 */
export async function abandon(db: Db, tenantId: number, now = Date.now()): Promise<number> {
  return db.tx(async () => {
    const rows = await db.all<QueueRow>('select * from queue where tenant_id = ? order by seq', [tenantId]);

    for (const row of rows) {
      await bury(db, readEntry(row), 'unreachable', now);
    }

    await db.run('delete from queue where tenant_id = ?', [tenantId]);

    return rows.length;
  });
}

/**
 * Forget one buried write, because somebody has dealt with it.
 *
 * ⚠️ THE ONLY WAY A ROW LEAVES `dead`, AND IT TAKES A DECISION. A refusal a
 * person has answered — redone, or deliberately left — has stopped being news,
 * and a tray that never empties is a tray nobody reads. Nothing prunes this
 * table on a timer: a write the reader lost is a fact about their work, and the
 * only good reason for it to disappear is that they have seen it.
 */
export async function discard(db: Db, id: number): Promise<void> {
  await db.run('delete from dead where id = ?', [id]);
}

export async function buried(db: Db, tenantId?: number): Promise<Buried[]> {
  const rows = await db.all<{
    id: number; tenant_id: number; seq: number; type: string; args: string;
    target_task_id: number | null; reason: string; code: string | null;
    message: string | null; http_status: number | null; detail: string | null; at: number;
  }>(
    tenantId === undefined
      ? 'select * from dead order by id'
      : 'select * from dead where tenant_id = ? order by id',
    tenantId === undefined ? [] : [tenantId]
  );

  return rows.map((row) => ({
    id: Number(row.id),
    tenantId: Number(row.tenant_id),
    seq: Number(row.seq),
    type: row.type as CommandType,
    args: JSON.parse(row.args) as Record<string, unknown>,
    targetTaskId: row.target_task_id === null ? null : Number(row.target_task_id),
    reason: row.reason as Buried['reason'],
    code: row.code,
    message: row.message,
    httpStatus: row.http_status === null ? null : Number(row.http_status),
    detail: row.detail === null ? null : (JSON.parse(row.detail) as Record<string, unknown>),
    at: Number(row.at),
  }));
}
