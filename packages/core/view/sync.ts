/**
 * The Sync screen: a sentence, not a diff.
 *
 * ⚠️ NOBODY ELSE HAS A CONFLICT SURFACE, AND WE CANNOT BE SILENT EITHER.
 * Todoist's protocol keys commands by uuid and has no conflict concept at all —
 * the last write wins and nobody is told. Asana marks unsynced work with a
 * cloud and a countdown and stops there. TickTick documents nothing and its
 * users report duplicates. But this server already refuses: every edit carries
 * `base`, `CarriesEditBase` makes it answer 409 with the value it holds, and
 * the write has ALREADY not happened by the time the phone finds out. The only
 * question was what to say about it.
 *
 * ⚠️ SO IT IS NEWS WITH AN UNDO, NOT A MERGE TOOL. The first cut of this screen
 * had two columns labelled "You set" and "Marta set" and two buttons called
 * "Keep mine" and "Keep theirs" — which frightens anybody who has never seen a
 * three-way merge, for no gain: the server already decided, and the task
 * already says what it says. The words `conflict`, `yours`, `theirs`, `version`
 * and `resolve` appear nowhere in what this file produces.
 *
 * ⚠️ AND MOST REFUSALS NEVER REACH IT. `needsTheReader()` is the line: a 409 is
 * the only refusal a person could answer, and everything else is the client's
 * fault or the row's and belongs in the lost list rather than in front of
 * somebody who cannot act on it.
 *
 * ⚠️ THE PERSON WHO MADE THE CHANGE CANNOT BE NAMED YET, and that is a missing
 * endpoint rather than a decision. `conflicts` carries the field and both
 * values; nothing in the feed says who wrote the value that is now there, so
 * the sentence says "somebody" until the directory endpoint of §9 exists.
 */

import type { Db } from '../store/db';
import { buried, entries, type Buried } from '../store/queue';
import { storedWorkspaces } from '../store/store';
import type { CommandType } from '../wire/types';
import { durationLabel, reminderShort, shortDay } from '../when/format';
import { isDay } from '../when/day';

export interface NewsItem {
  /** The `dead` row's id — what "Change it back" is aimed at. */
  id: number;
  tenantId: number;
  taskId: number | null;
  taskTitle: string | null;
  headline: string;
  /** One sentence about what happened, and one about what did not. */
  body: string;
  field: string;
  yours: string | null;
  theirs: string | null;
  /**
   * Set when the refusal is `needs_confirm`: unlinking this board would leave
   * these assignees unable to see the task. The answer is `removeAnyway(id)`,
   * never `changeItBack` — there is no `base` to rewrite.
   */
  confirm?: { spaceId: number; atRisk: { id: number; name: string }[] };
}

export interface WaitingItem {
  seq: number;
  tenantId: number;
  taskId: number | null;
  title: string;
  /** `Edited`, `Made here`, `Ticked off` — what this write is. */
  what: string;
  at: number;
}

export interface WorkspaceState {
  tenantId: number;
  name: string;
  /** Milliseconds, from `cursors.pulled_at`. Null when nothing has been pulled. */
  pulledAt: number | null;
}

export interface LostItem {
  id: number;
  tenantId: number;
  taskTitle: string | null;
  /** Plain language, and it never pretends there is anything to press. */
  message: string;
  /** `Buried['reason']`, so a client can compose its own sentence instead of
   *  this file's own {@link lostMessage} — the phone's Sync page does. */
  reason: Buried['reason'];
  /** `Buried['type']`, so a client can say "didn't pin" rather than "didn't save". */
  type: string;
  /**
   * The server's own sentence for a refusal ("The sidebar holds 12 spaces…"),
   * the only thing that says what to do differently. Null when it speaks to
   * the web's page ("Reload the page.") — there is no page here to reload.
   */
  serverMessage: string | null;
}

export interface SyncScreen {
  news: NewsItem[];
  waiting: WaitingItem[];
  workspaces: WorkspaceState[];
  lost: LostItem[];
}

/**
 * What a waiting command DID, in the reader's words.
 *
 * ⚠️ `Record<CommandType, string>`, NOT `Record<string, string>`, AND THAT IS
 * THE POINT. It was the loose shape until 2026-09-22, so nothing failed when a
 * command joined `CommandType` and never arrived here: the nine added for
 * notes, blocks, comment editing and attachments all fell through to "Changed",
 * and a reader watching four different edits queue up saw the same word four
 * times. The total record makes the compiler refuse the next omission.
 *
 * ⚠️ THE `?? 'Changed'` FALLBACK STAYS ANYWAY. `readEntry` casts the row's
 * `type` column straight out of SQLite, so a queue row written by an older
 * build of this app can hold a string that is not in today's union — the
 * compiler cannot see that, and a crash would be a poor answer to it.
 */
const WHAT: Record<CommandType, string> = {
  'task.create': 'Made here',
  'task.complete': 'Ticked off',
  'task.reopen': 'Reopened',
  'task.update': 'Edited',
  'task.schedule': 'Re-timed',
  'task.assign': 'Reassigned',
  'task.labels': 'Relabelled',
  'task.reminders': 'Changed your reminders',
  'task.move': 'Moved',
  'task.delete': 'Deleted',
  'space.pin': 'Pinned',
  'space.visit': 'Changed',
  'space.visits.forget': 'Changed',
  'space.reorder_pins': 'Rearranged the rail',
  'comment.create': 'Said',
  'comment.update': 'Reworded',
  'comment.delete': 'Deleted a comment',
  'attachment.delete': 'Removed a file',
  'block.create': 'Blocked time',
  'block.move': 'Moved a block',
  'block.resize': 'Resized a block',
  'block.delete': 'Removed a block',
  'block.complete': 'Ticked a block',
  'note.create': 'Wrote a note',
  'note.update': 'Edited a note',
  'note.delete': 'Deleted a note',
  'note.pin': 'Pinned a note',
  'home.arrange': 'Rearranged Home',
  'home.reset': 'Reset Home',
  'comment.react': 'Reacted',
  'task.link_space': 'Added to a board',
  'task.unlink_space': 'Taken off a board',
  'task.set_home_space': 'Given a new home',
  'task.type': 'Converted',
  'focus.preferences': 'Changed focus settings',
  'focus.reset': 'Reset focus settings',
  'day.priority': "Set today's top priority",
  'week.intentions': "Wrote this week's intentions",
  'task.log_time': 'Logged time worked',
  'task.place': 'Moved in My tasks',
  'task.mine_labels': 'Relabelled for you',
  'task.flags': 'Pinned or snoozed for you',
  'task.field': 'Answered a field',
  'task.follow': 'Followed or unfollowed',
  'task.followers': 'Changed who follows',
  'task.depend': 'Changed what it waits for',
  'task.repeat': 'Changed how it repeats',
  'task.approve': 'Answered an approval',
  'time.delete': 'Removed logged time',
  'habit.checkin': 'Checked in a habit',
  'habit.create': 'Added a habit',
  'habit.update': 'Edited a habit',
  'habit.archive': 'Archived a habit',
  'habit.restore': 'Restored a habit',
  'habit.note': 'Noted a habit',
  'habit.reorder': 'Rearranged habits',
  'habit.skip': 'Skipped a habit',
  'habit.pause': 'Paused or resumed a habit',
  'section.create': 'Added a section',
  'section.rename': 'Renamed a section',
  'section.reorder': 'Rearranged sections',
  'section.delete': 'Deleted a section',
  'section.limit': 'Changed a WIP limit',
  'section.colour': 'Recoloured a section',
  'section.description': 'Described a section',
  'section.done': 'Changed a done section',
  'section.duplicate': 'Duplicated a section',
  'activity.seen': 'Caught up on activity',
  'profile.preferences': 'Changed your preferences',
  'view.create': 'Saved a view',
  'view.update': 'Changed a saved view',
  'view.delete': 'Deleted a saved view',
};

/** The same refusal pressed six times, folded into one line: the reader leaves it once, not six times. */
export function groupLost(lost: LostItem[]): LostItem[][] {
  const groups = new Map<string, LostItem[]>();

  for (const one of lost) {
    const key = JSON.stringify([one.type, one.taskTitle, one.reason, one.serverMessage]);
    groups.set(key, [...(groups.get(key) ?? []), one]);
  }

  return [...groups.values()];
}

export async function syncScreen(db: Db, today: string): Promise<SyncScreen> {
  const directory = await storedWorkspaces(db);

  const cursors = await db.all<{ tenant_id: number; pulled_at: number }>(
    'select tenant_id, pulled_at from cursors'
  );

  const pulled = new Map(cursors.map((row) => [Number(row.tenant_id), Number(row.pulled_at)]));

  const held = await entries(db);
  const titles = await titlesFor(db, [
    ...held.map((entry) => [entry.tenantId, entry.targetTaskId] as const),
  ]);

  const dead = await buried(db);
  const deadTitles = await titlesFor(db, dead.map((one) => [one.tenantId, one.targetTaskId] as const));
  const spaceNames = await titlesFor(db, dead.map((one) => [one.tenantId, typeof one.args.space_id === 'number' ? one.args.space_id : null] as const), 'spaces', 'name');

  const news: NewsItem[] = [];
  const lost: LostItem[] = [];

  for (const one of dead) {
    const title = deadTitles.get(`${one.tenantId}:${one.targetTaskId}`)
      ?? (typeof one.args.title === 'string' ? one.args.title : null);

    if (isAnswerable(one)) {
      news.push(...newsFrom(one, title, today));

      continue;
    }

    // A pin names no task; its space is what the reader recognises.
    const named = title ?? (typeof one.args.space_id === 'number' ? spaceNames.get(`${one.tenantId}:${one.args.space_id}`) ?? null : null);
    lost.push({ id: one.id, tenantId: one.tenantId, taskTitle: named, message: lostMessage(one, named), reason: one.reason, type: one.type, serverMessage: one.message && !/\b(page|drag)\b/i.test(one.message) ? one.message : null });
  }

  return {
    news,
    waiting: held.map((entry) => ({
      seq: entry.seq,
      tenantId: entry.tenantId,
      taskId: entry.targetTaskId,
      title: titles.get(`${entry.tenantId}:${entry.targetTaskId}`)
        ?? (typeof entry.args.title === 'string' ? entry.args.title : 'A task'),
      // ⚠️ `note.pin` READS ITS OWN ARGS — item 17 of the adversarial
      // review. `WHAT` is a flat `CommandType -> string` map and cannot say
      // "Pinned a note" for one row and "Unpinned a note" for another of the
      // same type; an absolute `pinned: false` was reading as "Pinned a
      // note" regardless.
      what: entry.type === 'note.pin' ? (entry.args.pinned ? 'Pinned a note' : 'Unpinned a note') : WHAT[entry.type] ?? 'Changed',
      at: entry.at,
    })),
    workspaces: directory.map((one) => ({
      tenantId: one.tenantId,
      name: one.name,
      // ⚠️ ONE ROW PER MEMBERSHIP, so "up to date" is per workspace and never
      // an average of two. This is Asana's countdown tally, made specific.
      pulledAt: pulled.get(one.tenantId) ?? null,
    })),
    lost,
  };
}

/**
 * A refusal a person can answer: a 409 on an edit, or an unlink that would
 * strand somebody.
 *
 * ⚠️ `needs_confirm` IS ALSO A 409 AND CARRIES NO `conflicts`, so without its
 * own branch it fell to the lost list — a sentence with no button, about a
 * change the reader can still make by saying "yes, remove it".
 */
export function isAnswerable(one: Buried): boolean {
  return one.reason === 'refused' && one.httpStatus === 409
    && (one.code === 'needs_confirm' || conflictsOf(one).length > 0);
}

interface Conflict {
  field: string;
  yours: string | null;
  theirs: string | null;
}

function conflictsOf(one: Buried): Conflict[] {
  const raw = one.detail?.conflicts;

  if (!Array.isArray(raw)) {
    return [];
  }

  return raw
    .filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null)
    .map((entry) => ({
      field: String(entry.field ?? ''),
      yours: entry.yours === null || entry.yours === undefined ? null : String(entry.yours),
      theirs: entry.theirs === null || entry.theirs === undefined ? null : String(entry.theirs),
    }))
    .filter((entry) => entry.field !== '');
}

function newsFrom(one: Buried, title: string | null, today: string): NewsItem[] {
  if (one.code === 'needs_confirm') {
    const atRisk = Array.isArray(one.detail?.assignees_at_risk) ? one.detail.assignees_at_risk : [];

    return [{
      id: one.id,
      tenantId: one.tenantId,
      taskId: one.targetTaskId,
      taskTitle: title,
      headline: 'Taking this off a board needs your say',
      body: one.message ?? `${title ?? 'A task'} was not taken off the board.`,
      field: 'space_id',
      yours: null,
      theirs: null,
      confirm: {
        spaceId: Number(one.detail?.space_id ?? one.args.space_id),
        atRisk: (atRisk as unknown[])
          .filter((person): person is Record<string, unknown> => typeof person === 'object' && person !== null)
          .map((person) => ({ id: Number(person.id), name: String(person.name ?? '') })),
      },
    }];
  }

  return conflictsOf(one).map((conflict) => ({
    id: one.id,
    tenantId: one.tenantId,
    taskId: one.targetTaskId,
    taskTitle: title,
    headline: 'Somebody changed this while you were offline',
    body: `${title ?? 'A task'} ${became(conflict.field, conflict.theirs, today)}.`
      + ` Your change${changedTo(conflict.field, conflict.yours, today)} didn't go through.`,
    field: conflict.field,
    yours: conflict.yours,
    theirs: conflict.theirs,
  }));
}

/**
 * What the task says now.
 *
 * ⚠️ NO JARGON, AND NO FIELD NAMES. A person who has never heard of a merge
 * should read this and understand it completely: somebody changed it first,
 * your change did not stick, press this to redo it.
 */
function became(field: string, theirs: string | null, today: string): string {
  switch (field) {
    case 'due_date':
      return theirs ? `is now due ${value(field, theirs, today)}` : 'now has no deadline';
    case 'start_date':
      return theirs ? `now starts ${value(field, theirs, today)}` : 'now has no start date';
    case 'due_time':
      return theirs ? `is now at ${theirs}` : 'no longer has a time';
    case 'duration_minutes':
      return theirs ? `now takes ${value(field, theirs, today)}` : 'no longer has a length';
    case 'reminder_offset_minutes':
      return theirs ? `will now ${value(field, theirs, today)}` : 'no longer has a reminder';
    case 'title':
      return theirs ? `is now called “${theirs}”` : 'was renamed';
    case 'priority':
      return theirs ? `is now ${theirs} priority` : 'no longer has a priority';
    case 'description':
      return 'has a different description now';
    default:
      return 'was changed';
  }
}

function changedTo(field: string, yours: string | null, today: string): string {
  // A description is paragraphs: quoting it inline made "Your change to
  // ISSUES didn't go through" — name the field instead.
  if (field === 'description') {
    return ' to the description';
  }

  if (yours === null) {
    return '';
  }

  return ` to ${value(field, yours, today)}`;
}

/** The wire's strings, said the way the rest of the app says them. */
function value(field: string, raw: string, today: string): string {
  if ((field === 'due_date' || field === 'start_date') && isDay(raw)) {
    // 'en' on purpose: this sentence is English (the card's other words are), and an ambient locale would mix "12 set" into it.
    return shortDay(raw, today, 'en');
  }

  if (field === 'duration_minutes' && /^\d+$/.test(raw)) {
    return durationLabel(Number(raw));
  }

  if (field === 'reminder_offset_minutes' && /^\d+$/.test(raw)) {
    return reminderShort(Number(raw));
  }

  return raw;
}

/**
 * ⚠️ A LINE SAYING THE WRITE IS GONE, NEVER A QUESTION. Its neighbours in
 * `dead` — a batch this device should never have built, one refused at the
 * envelope, a workspace that went away — cannot be acted on by anybody, and
 * offering a button that does nothing is worse than saying so.
 */
function lostMessage(one: Buried, title: string | null): string {
  const named = title ?? 'a task';

  switch (one.reason) {
    case 'unreachable':
      return `A change to ${named} could not be sent — you are no longer in that workspace.`;
    case 'exhausted':
      return `A change to ${named} was tried until it gave up. It has not been saved.`;
    case 'orphaned':
      return `A change to ${named} referred to something that no longer exists. It has not been saved.`;
    case 'undeliverable':
      return `A change to ${named} could not be sent. It has not been saved.`;
    default:
      return one.message
        ? `A change to ${named} was refused: ${one.message}`
        : `A change to ${named} was refused. It has not been saved.`;
  }
}

async function titlesFor(db: Db, pairs: (readonly [number, number | null])[], table: 'tasks' | 'spaces' = 'tasks', column: 'title' | 'name' = 'title'): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const wanted = pairs.filter((pair): pair is readonly [number, number] => pair[1] !== null);

  if (wanted.length === 0) {
    return found;
  }

  const rows = await db.all<{ tenant_id: number; id: number; title: string }>(
    `select tenant_id, id, ${column} as title from ${table} where ${wanted.map(() => '(tenant_id = ? and id = ?)').join(' or ')}`,
    wanted.flatMap((pair) => [pair[0], pair[1]])
  );

  for (const row of rows) {
    found.set(`${Number(row.tenant_id)}:${Number(row.id)}`, row.title);
  }

  return found;
}
