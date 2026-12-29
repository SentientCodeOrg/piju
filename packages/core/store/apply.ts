/**
 * What a queued command does to the store before the server has seen it.
 *
 * ⚠️ WITHOUT THIS THE APP IS A READ-ONLY MIRROR THAT LIES. Tick a task off with
 * no signal, and a store holding only what the last pull said still draws it
 * open — so the reader taps again, and again, and the queue fills with the same
 * write. The overlay is what makes the screen agree with what the person just
 * did; the queue is what makes it eventually true.
 *
 * ⚠️ AND IT IS WRITTEN INTO THE SAME ROWS, NOT INTO A SHADOW TABLE. A screen
 * reads one place. What distinguishes a local value from a confirmed one is
 * that the queue still names the row — {@link pendingTasks} — which is the
 * pending marker in the plan, and why it is a query and not a column.
 *
 * ⚠️ A CREATE'S TASK GETS A NEGATIVE ID, AND THE SIGN IS THE WHOLE TRICK.
 * `-seq` is unique for the life of the database (the queue's `seq` is
 * `autoincrement`, so it is never reused) and can never collide with a server
 * id, which is a bigint identity starting at 1. So a row the server has never
 * heard of is legible at a glance, in the database and in a debugger, and
 * {@link adopt} is the single place the two id spaces meet.
 */

import { spaceVisitStatement, forgetSpaceVisitsStatement } from './spaceVisits';
import type { CommandType } from '../wire/types';
import { MAX_GROUP, RankError, between, compareRanks, needsRenormalising, renormalise, sequence } from '../wire/rank';
import type { Db, SqlValue } from './db';
// A cycle (`queue.ts` imports this module), safe because it is read only inside a function.
import { TASK_REFS } from './queue';
import { addDays, daysBetween } from '../when/day';
import { parse as parseProse, type Block as ProseBlock, type Inline as ProseInline } from '../prose/parse';

/**
 * The cap on a day's top priority and on each week intention —
 * `TaskWeekCloseService::TITLE_MAX`, and the five-line ceiling is `MAX_INTENTIONS`.
 * Here rather than in `view/dayFocus.ts` (which re-exports it) because that
 * module imports this one.
 */
export const PRIORITY_MAX = 160;
export const MAX_INTENTIONS = 5;
/** Cut to {@link PRIORITY_MAX} CHARACTERS (code points), as the server's `mb_substr`: a UTF-16 cut can leave half an emoji, which `json_decode` refuses. */
export const cutPriority = (title: string): string => Array.from(title).slice(0, PRIORITY_MAX).join('');

/**
 * Which commands change something this store can draw.
 *
 * ⚠️ `task.labels` WAS `false` HERE AND IS NOT ANY MORE. The gap it recorded
 * was the feed's: `labels` carried the DEFINITIONS and never said which task
 * wore which, so a chip could be queued, sent, and drawn nowhere. The feed
 * sends `label_links` now — its own whole set, absence being the removal — so
 * the overlay has an assignment to change and this is `true`.
 */
export const DRAWS: Readonly<Record<CommandType, boolean>> = {
  'task.create': true,
  'task.complete': true,
  'task.reopen': true,
  'task.update': true,
  'task.schedule': true,
  'task.assign': true,
  'task.labels': true,
  // The drawer's Reminders cell and the device's own ringing read `my_reminders`.
  'task.reminders': true,
  'task.move': true,
  'task.delete': true,
  // ⚠️ TRUE, WHICH IS THE WHOLE REASON THE COMMAND EXISTS. The feed has sent
  // `pins` since Phase 4, so this device could draw the rail and change none of
  // it — a filter with a lock on it. Drawn here, a board pinned on a train is
  // pinned on screen before the animation finishes.
  'space.pin': true,
  // The rail draws `pins` by rank, so a drop moves the row before the batch leaves.
  'space.reorder_pins': true,
  // ⚠️ TRUE, AND WITHOUT IT THE FIELD WOULD BE A BOX THAT SWALLOWS WORDS. A
  // comment is drawn from this device's own store, so a line typed with no
  // signal appears in the thread it belongs to and stays there — which is the
  // whole difference between the phone and the web, where the drawer asks the
  // server to redraw the conversation and a cached page has nothing to redraw.
  'comment.create': true,
  // ⚠️ TRUE FOR BOTH, THE THREAD'S OWN ARGUMENT EXTENDED TO EDITING AND
  // WITHDRAWING A LINE. An edit made on a train shows its new body where the
  // line already sits, and a withdrawal removes it, rather than the reader
  // watching either one revert until the queue drains.
  'comment.update': true,
  'comment.delete': true,
  // ⚠️ DRAWN BY THE QUEUE, NOT BY AN OVERLAY. The row is hidden while the
  // command is queued — `view/notes.ts` reads the queue, because the attachment
  // set is replaced whole on every pull and a local delete would come back —
  // so there is nothing here for an overlay to change.
  'attachment.delete': false,
  // ⚠️ TRUE FOR ALL THREE, AND IT IS `comment.create`'s ARGUMENT ABOUT A DAY
  // INSTEAD OF A THREAD. The plan is drawn from this device's own store, so a
  // block planned, dragged or stretched with no signal sits where the reader
  // put it and stays there. Every one of the three states an absolute
  // placement, so `applyLocally` has a row to write and the overlay has
  // something to change.
  'block.create': true,
  'block.move': true,
  'block.resize': true,
  // A block taken off the day leaves it at once, as a deleted note leaves its shelf.
  'block.delete': true,
  // The strike and the tick draw off `completed_at`.
  'block.complete': true,
  // ⚠️ TRUE FOR ALL THREE, AND THIS IS THE FIRST OVERLAY OVER PROSE THAT IS
  // NOT SOMEBODY'S SPEECH. A comment is append-only; a note is rewritten, over
  // and over, which is what a note is for — so all three states an absolute
  // value the store can hold and the list and the page both draw from it.
  // Without it a note written on a train is a title typed into a box that
  // swallows it, and an edit is a save that visibly reverts on the next pull.
  'note.create': true,
  'note.update': true,
  'note.delete': true,
  // The pinned strip and the pane's own thumbtack both draw off `pinned_at`.
  'note.pin': true,
  // ⚠️ TRUE FOR BOTH, `space.pin`'s REASON AGAIN. The feed already sends
  // `home_cards`, so this device can draw Customise and change none of it — a
  // move made in Customise mode has to move the card before the batch has left,
  // or the reader watches their own drag revert until the next pull.
  'home.arrange': true,
  'home.reset': true,
  // ⚠️ TRUE FOR ALL FIVE: each states a fact the store holds — a reaction in
  // `comments.reactions`, a board in `links`, a home in `tasks.space_id`, a
  // kind in `tasks.type` — so a tap on a train shows before the batch leaves.
  'comment.react': true,
  'task.link_space': true,
  'task.unlink_space': true,
  'task.set_home_space': true,
  'task.type': true,
  // The settings screen draws `focus_prefs`, so both are predicted.
  'focus.preferences': true,
  'focus.reset': true,
  // Home and Plan draw both rows from `day_priorities` / `week_intentions`.
  'day.priority': true,
  'week.intentions': true,
  // ⚠️ FALSE: there is no local `time_entries` table, because no phone
  // surface draws hours (D11). The queue row is the whole local record.
  'task.log_time': false,
  // Both change what My tasks draws: a row's section (and, into or out of a
  // done section, whether it is done) and its personal chips.
  'task.place': true,
  'task.mine_labels': true,
  // The pinned band and every list that hides a held task read `mine_flags`.
  'task.flags': true,
  // A field column's cell.
  'task.field': true,
  // The drawer's people stack and its "waiting for" rows.
  'task.follow': true,
  'task.followers': true,
  'task.depend': true,
  // ⚠️ TRUE, NOW THAT THE STORE HOLDS WHAT THEY CHANGE (A2/E, schema V26): the
  // recurrence and approval columns on `tasks`, and the `time_entries` table.
  'task.repeat': true,
  'task.approve': true,
  'time.delete': true,
  // The Habits tab draws `habits.data`'s day codes; only the tick is
  // predicted — streaks and the stash stay the server's (C, D14).
  'habit.checkin': true,
  // Its row's title, goal, colour and reward switch, predicted; the schedule
  // and every sum wait for the pull.
  'habit.create': true,
  'habit.update': true,
  'habit.archive': true,
  'habit.restore': true,
  // Today's note (`habit_notes`), so the editor reopens on what was written.
  'habit.note': true,
  'habit.reorder': true,
  'habit.skip': true,
  'habit.pause': true,
  // A board's sections: the list's headings and the board's columns draw them
  // from `sections`, so each is predicted — `SpaceSettingsController`'s rules.
  'section.create': true,
  'section.rename': true,
  'section.reorder': true,
  'section.delete': true,
  'section.limit': true,
  'section.colour': true,
  'section.description': true,
  'section.done': true,
  // ⚠️ FALSE: a copy is a whole tree the server builds (`SectionDuplicator`) —
  // cards, labels, fields, shifted dates. The next pull draws it.
  'section.duplicate': false,
  // The badge and the divider read `activity_seen`.
  'activity.seen': true,
  'space.visit': true,
  'space.visits.forget': true,
  // Nothing in SQLite draws it; the desktop runtime applies it to its own locale.
  'profile.preferences': false,
  // The views menu reads `saved_views`.
  'view.create': true,
  'view.update': true,
  'view.delete': true,
};

/**
 * A command that names a row an earlier create minted, and the arg field that
 * names it.
 *
 * ⚠️ THIS IS THE LIST `TASK_REFS` CANNOT BE. `TempIdMap` binds a TASK's id, so
 * `commandsFor` substitutes nothing here and a `-seq` in one of these fields
 * would go on the wire verbatim — the server answers 404 about a row nobody
 * can look up and the gesture is buried while the screen still shows it.
 *
 * ⚠️ AND IT IS READ IN THREE PLACES THAT MUST AGREE. `claim()` stops a batch
 * before such a command when the create is in the same prefix, `settle()`
 * orphans them when the create is given up on, and {@link repointQueue} below
 * rewrites them when the create settles. Three hand-written copies is three
 * lists that drift: a fourth family would have been cut and orphaned and never
 * re-pointed, which is a follow-up nothing can ever send.
 *
 * ⚠️ `comment.create` USED TO HAVE NO ENTRY, BECAUSE NOTHING NAMED A COMMENT.
 * `comment.update` and `comment.delete` are the fourth family, and the one
 * this list's own docblock warned about: a family cut and orphaned and never
 * re-pointed is a follow-up nothing can ever send. `MINTS_ROW` in `queue.ts`
 * changed the same day for the same reason.
 *
 * It lives here rather than in `queue.ts` because that module imports this one
 * at load time; the reverse import (`TASK_REFS`) is read only inside a function.
 */
export const DEPENDS_ON: Readonly<Partial<Record<CommandType, string>>> = {
  'block.move': 'block_id',
  'block.resize': 'block_id',
  'block.delete': 'block_id',
  'block.complete': 'block_id',
  'note.update': 'note_id',
  'note.delete': 'note_id',
  'note.pin': 'note_id',
  'comment.update': 'comment_id',
  'comment.delete': 'comment_id',
  // ⚠️ A REACTION ON A LINE STILL IN THE QUEUE WAITS FOR ITS CREATE, and the
  // create's adoption re-aims it — the edit's own story.
  'comment.react': 'comment_id',
  // ⚠️ A SECTION MADE HERE IS NAMED BY `-seq` UNTIL IT SETTLES — by its own
  // verbs, by a card moved or placed into it, a task created in it, and a
  // reorder that lists it. {@link adoptSectionWithin} re-aims all of them; a
  // refused create strikes the card commands to "No section" rather than
  // burying them (`queue.ts`'s `orphanDependents`).
  'section.rename': 'section_id',
  'section.delete': 'section_id',
  'section.limit': 'section_id',
  'section.colour': 'section_id',
  'section.description': 'section_id',
  'section.done': 'section_id',
  'section.duplicate': 'section_id',
  'section.reorder': 'section_ids',
  'task.move': 'section_id',
  'task.place': 'section_id',
  'task.create': 'section_id',
  // ⚠️ A HABIT MADE HERE IS `-seq` UNTIL IT SETTLES, and every habit verb
  // queued behind it names that — {@link adoptHabitWithin} re-aims them.
  'habit.checkin': 'habit_id',
  'habit.update': 'habit_id',
  'habit.archive': 'habit_id',
  'habit.restore': 'habit_id',
  'habit.note': 'habit_id',
  'habit.skip': 'habit_id',
  'habit.pause': 'habit_id',
  'habit.reorder': 'habit_ids',
  // A saved view made here is `-seq` until it settles — {@link adoptViewWithin}.
  'view.update': 'view_id',
  'view.delete': 'view_id',
  // An unsent (negative) pin in the order waits on the create that names it, as a section reorder does.
  'space.reorder_pins': 'space_ids',
};

/** The commands a refused section create re-aims at "No section" instead of burying. */
export const SECTION_STRIKES: readonly CommandType[] = ['task.move', 'task.place', 'task.create', 'section.reorder'];

/** The local id `args` names and cannot express as a temp id, or null. */
export function dependsOn(type: CommandType, args: Record<string, unknown>): number | null {
  const field = DEPENDS_ON[type];

  if (field === undefined) {
    return null;
  }

  // A list (a reorder) waits on the first local id it names: every create it
  // names sits ahead of it in the queue, so the first is enough to hold it.
  const value = args[field];
  const id = Array.isArray(value) ? Number(value.find((one) => Number(one) < 0)) : Number(value);

  return Number.isFinite(id) ? id : null;
}

/**
 * Follow a minted id into the commands already queued against its local one.
 *
 * ⚠️ FOUND BY TYPE, NOT BY `target_task_id`. Neither a block nor a note names
 * a task, so `append` stores `Number(undefined)` → `NaN` → NULL there and a
 * copy of {@link adoptWithin}'s query would match nothing.
 *
 * ⚠️ MUST BE CALLED INSIDE A TRANSACTION.
 */
async function repointQueue(
  db: Db,
  tenantId: number | null,
  field: string,
  localId: number,
  realId: number
): Promise<void> {
  const types = (Object.keys(DEPENDS_ON) as CommandType[]).filter((type) => DEPENDS_ON[type] === field);

  if (types.length === 0) {
    return;
  }

  // `null`: every workspace's queue — a personal-board section is named by a
  // placement queued under the TASK's workspace.
  const rows = await db.all<{ seq: number; args: string }>(
    `select seq, args from queue where ${tenantId === null ? '' : 'tenant_id = ? and'} type in (${types.map(() => '?').join(',')})`,
    [...(tenantId === null ? [] : [tenantId]), ...types] as SqlValue[]
  );

  for (const row of rows) {
    const args = JSON.parse(row.args) as Record<string, unknown>;
    const value = args[field];

    if (Array.isArray(value)) {
      if (!value.some((one) => Number(one) === localId)) continue;

      args[field] = value.map((one) => (Number(one) === localId ? realId : one));
      await db.run('update queue set args = ? where seq = ?', [JSON.stringify(args), row.seq]);

      continue;
    }

    if (Number(value) !== localId) {
      continue;
    }

    args[field] = realId;

    await db.run('update queue set args = ? where seq = ?', [JSON.stringify(args), row.seq]);
  }
}

const SCHEDULE_FIELDS = ['start_date', 'due_date', 'due_time', 'duration_minutes'] as const;
const UPDATE_FIELDS = ['title', 'description', 'priority'] as const;
/** What `note.update` may rewrite — the server's own `UpdateNote::WRITABLE`. */
const NOTE_FIELDS = ['title', 'body', 'folder_id', 'postit_colour'] as const;

function asSql(value: unknown): SqlValue {
  if (value === undefined || value === null) {
    return null;
  }

  if (typeof value === 'string' || typeof value === 'number') {
    return value;
  }

  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }

  return String(value);
}

/**
 * Write the named columns, and only the ones the command actually carried.
 *
 * ⚠️ ABSENT AND NULL ARE DIFFERENT CLAIMS HERE TOO, exactly as they are in a
 * `base` map. `{ due_date: null }` clears the deadline; an absent `due_date`
 * leaves whatever is there. Building the SET clause from the keys present is
 * what keeps the overlay saying the same thing the wire does.
 *
 * ⚠️ AND `updated_at` GOES WITH THEM, BECAUSE `TaskService::update()` STAMPS
 * IT SERVER-SIDE for both callers of this — `task.update`'s fields and
 * `task.schedule`'s dates are the same method's `$attributes`. Left out, My
 * tasks' "Last modified" sort and filter miss an edit made on this device
 * until the next pull tells it what it already knows.
 */
async function setFields(
  db: Db,
  tenantId: number,
  taskId: number,
  args: Record<string, unknown>,
  fields: readonly string[],
  now: string
): Promise<void> {
  const named = fields.filter((field) => Object.prototype.hasOwnProperty.call(args, field));

  if (named.length === 0) {
    return;
  }

  const params: SqlValue[] = named.map((field) => asSql(args[field]));

  params.push(now, tenantId, taskId);

  await db.run(
    `update tasks set ${named.map((f) => `${f} = ?`).join(', ')}, updated_at = ? where tenant_id = ? and id = ?`,
    params
  );
}

/**
 * L9 (2nd fix round): "the start moves, not the due date" —
 * `TaskService.php:~799`'s own `applyDateOrder()`, read the column names
 * straight from. A range whose start now falls AFTER its own deadline (the
 * reader set one that could not contain the other) collapses onto the
 * deadline, a task on one day, rather than leaving an inverted range this
 * client alone would ever draw. Only a real clamp writes at all — reading the
 * row back to compare, cheap next to a redundant `updated_at` bump on every
 * `task.schedule` that never touched either date.
 */
async function clampStartToDeadline(db: Db, tenantId: number, taskId: number): Promise<void> {
  const row = await db.get<{ start_date: string | null; due_date: string | null }>(
    'select start_date, due_date from tasks where tenant_id = ? and id = ?',
    [tenantId, taskId]
  );

  if (!row || row.start_date === null || row.due_date === null || row.start_date <= row.due_date) {
    return;
  }

  await db.run('update tasks set start_date = ? where tenant_id = ? and id = ?', [row.due_date, tenantId, taskId]);
}

/**
 * Apply one queued command to the store.
 *
 * Called from inside the same transaction that appends the queue row — a store
 * showing an edit whose queue entry did not land is the one state from which
 * nothing recovers, because the screen has already told the reader it is saved.
 *
 * @param seq The queue row's own sequence, which names a created task as `-seq`.
 */
export async function applyLocally(
  db: Db,
  tenantId: number,
  seq: number,
  type: CommandType,
  args: Record<string, unknown>,
  now: string
): Promise<void> {
  const taskId = Number(args.task_id);

  switch (type) {
    case 'task.create': {
      const id = -seq;
      const spaceId = Number(args.space_id);

      // ⚠️ AN UPSERT, BECAUSE THIS RUNS MORE THAN ONCE. {@link replayQueue}
      // lays every unsent write back over the store after a pull, and after a
      // `reset` it is the ONLY thing that puts a locally-created task back at
      // all — the reset dropped every row of the workspace, this one included,
      // while the queue that still owes it to the server was deliberately
      // kept. A plain insert would throw the second time.
      // B2 review: raised now, by the reader — `comment.create`'s stamp below —
      // so an offline create is in `creator=me`/`created=today` before it syncs.
      const me = await db.get<{ id: number }>('select id from identity where who = 1');

      await db.run(
        `insert into tasks (tenant_id, id, space_id, parent_task_id, title, description, client_token,
                            type, assigned_to, start_date, due_date, due_time, duration_minutes,
                            reminder_offset_minutes, priority, completed_at, updated_at, created_at, created_by)
         values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         on conflict (tenant_id, id) do update set
           space_id = excluded.space_id, parent_task_id = excluded.parent_task_id,
           title = excluded.title, description = excluded.description,
           client_token = excluded.client_token, assigned_to = excluded.assigned_to,
           start_date = excluded.start_date, due_date = excluded.due_date,
           due_time = excluded.due_time, duration_minutes = excluded.duration_minutes,
           priority = excluded.priority, updated_at = excluded.updated_at`,
        [
          tenantId, id, spaceId, asSql(args.parent_task_id), String(args.title ?? ''),
          asSql(args.description), asSql(args.client_token), 'task',
          asSql(args.assigned_to), asSql(args.start_date), asSql(args.due_date),
          asSql(args.due_time), asSql(args.duration_minutes), null,
          asSql(args.priority) ?? 'medium', null, now, now, me ? Number(me.id) : null,
        ]
      );

      // ⚠️ A CARD WITH NO LINK IS A TASK ON NO BOARD, WHICH IS A TASK NOBODY
      // SEES. The server writes the home link as part of the create; so does
      // this, with an empty rank — `compareRanks` sorts '' first, which puts an
      // unsent card at the top of its section rather than in an order the
      // server never agreed to.
      // ⚠️ AND `is_listed = 1`, WHICH IS WHAT `createHome()` WRITES. Leaving
      // the column NULL here said "the server has never told this device
      // whether this board draws the card" about a row the server has never
      // seen — so My tasks read the whole workspace as a mystery the moment
      // anybody captured a task offline, and the new card was in no scope.
      // A create's home link is listed; that is not a fact this client is
      // waiting to be told.
      await db.run(
        `insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed)
         values (?,?,?,?,?,?,?)
         on conflict (tenant_id, task_id, space_id) do update set
           section_id = excluded.section_id, is_home = excluded.is_home,
           is_listed = excluded.is_listed`,
        [tenantId, id, spaceId, asSql(args.section_id), '', 1, 1]
      );

      // ⚠️ `label_ids` ONLY, NEVER `new_labels`. An existing label's id is
      // something this store already holds a row for, so linking it is the
      // same write `task.labels` below makes; a name in `new_labels` names a
      // label that does not exist yet ANYWHERE, and only the server can mint
      // one — this device has no id to draw a chip with until the next pull
      // resolves it. Drawing nothing for it rather than inventing a
      // provisional local label matches this store, which keeps no such
      // thing today.
      const labelIds = Array.isArray(args.label_ids) ? args.label_ids : [];

      for (const labelId of labelIds) {
        const numericLabelId = Number(labelId);

        if (Number.isFinite(numericLabelId)) {
          await db.run(
            `insert into label_links (tenant_id, task_id, label_id) values (?,?,?)
             on conflict (tenant_id, task_id, label_id) do nothing`,
            [tenantId, id, numericLabelId]
          );
        }
      }

      // `TaskService::create()` follows the task for its creator and its assignee.
      await drawFollower(db, tenantId, id, await myId(db));
      await drawFollower(db, tenantId, id, args.assigned_to);

      return;
    }

    case 'comment.react': {
      await drawReaction(db, tenantId, Number(args.comment_id), String(args.emoji ?? ''), args.on !== false);

      return;
    }

    case 'task.link_space':
      await drawLink(db, tenantId, taskId, args);

      return;

    case 'task.unlink_space': {
      // ⚠️ THE SUBTREE'S ROWS ON THAT BOARD GO WITH IT, as `unlink()` deletes
      // them (`TaskSpaceLinkService`), and a home link never does: the server
      // refuses that, so predicting it would draw a card nowhere.
      const spaceId = Number(args.space_id);
      const home = await db.get<{ n: number }>(
        'select count(*) as n from links where tenant_id = ? and task_id = ? and space_id = ? and is_home = 1',
        [tenantId, taskId, spaceId]
      );

      if (Number(home?.n ?? 0) > 0) {
        return;
      }

      // ⚠️ NOR THE LAST BOARD IT IS A CARD ON — `aTaskNeedsABoard`.
      const listed = await db.all<{ space_id: number }>(
        'select space_id from links where tenant_id = ? and task_id = ? and coalesce(is_listed, 1) = 1',
        [tenantId, taskId]
      );

      if (listed.length === 1 && Number(listed[0].space_id) === spaceId) {
        return;
      }

      const moving = [taskId, ...(await descendantsOf(db, tenantId, taskId))];

      await db.run(
        `delete from links where tenant_id = ? and space_id = ? and task_id in (${moving.map(() => '?').join(',')})`,
        [tenantId, spaceId, ...moving]
      );

      return;
    }

    case 'task.set_home_space': {
      // ⚠️ ONLY ONTO A BOARD IT IS ALREADY ON — `setHome()` refuses anything
      // else, and the flip is what the server writes: one `is_home` row.
      const spaceId = Number(args.space_id);
      const link = await db.get<{ n: number }>(
        'select count(*) as n from links where tenant_id = ? and task_id = ? and space_id = ? and coalesce(is_listed, 1) = 1',
        [tenantId, taskId, spaceId]
      );

      // Listed, too: an inherited row cannot be a home (`homeBoardMustBeLinked`).
      if (Number(link?.n ?? 0) === 0) {
        return;
      }

      await db.run('update links set is_home = (space_id = ?) where tenant_id = ? and task_id = ?', [
        spaceId, tenantId, taskId,
      ]);
      // `TaskSpaceLinkService::setHome()` stamps `updated_at` along with `space_id`.
      await db.run('update tasks set space_id = ?, updated_at = ? where tenant_id = ? and id = ?', [
        spaceId, now, tenantId, taskId,
      ]);

      return;
    }

    case 'task.type':
      // ⚠️ A MILESTONE IS A MOMENT, SO IT LOSES ITS START — what the web's
      // conversion writes (`TaskService::convertType()`), which also stamps
      // `updated_at`.
      await db.run(
        `update tasks set type = ?, start_date = case when ? = 'milestone' then null else start_date end,
                          updated_at = ?
          where tenant_id = ? and id = ?`,
        [String(args.type ?? 'task'), String(args.type ?? 'task'), now, tenantId, taskId]
      );

      return;

    case 'task.repeat': {
      // ⚠️ A STATE, NOT A DELTA — `RepeatTask`'s own docblock. `rule` is
      // `null`, or a rule whose `frequency` is `null`, for "stop repeating";
      // anything else is stored whole, exactly as the wire hands it back, so
      // a replay lands on the same JSON it wrote the first time.
      const rule = args.rule as Record<string, unknown> | null | undefined;
      const stops = rule === null || rule === undefined || rule.frequency === null || rule.frequency === undefined;

      await db.run('update tasks set recurrence = ?, updated_at = ? where tenant_id = ? and id = ?', [
        stops ? null : JSON.stringify(rule), now, tenantId, taskId,
      ]);

      return;
    }

    case 'task.approve': {
      // `TaskService::approve()`'s own rule: `changes_requested` reopens,
      // anything else closes — `ApproveTask`'s own comment on the two outcomes
      // that close the task and the one that does not.
      const outcome = String(args.outcome ?? '');
      const closes = outcome !== 'changes_requested';

      await db.run('update tasks set approval_status = ?, updated_at = ? where tenant_id = ? and id = ?', [
        outcome, now, tenantId, taskId,
      ]);

      if (closes) {
        await db.run('update tasks set completed_at = ? where tenant_id = ? and id = ? and completed_at is null', [
          now, tenantId, taskId,
        ]);
        await db.run('update dependencies set blocker_open = 0 where tenant_id = ? and blocker_task_id = ?', [tenantId, taskId]);
      } else {
        await db.run('update tasks set completed_at = null where tenant_id = ? and id = ?', [tenantId, taskId]);
        await db.run('update dependencies set blocker_open = 1 where tenant_id = ? and blocker_task_id = ?', [tenantId, taskId]);
      }

      return;
    }

    case 'time.delete':
      // The server's withdrawal is soft and the feed tombstones it,
      // `comment.delete`'s own story; here the row simply goes.
      await db.run('delete from time_entries where tenant_id = ? and id = ?', [tenantId, Number(args.entry_id)]);

      return;

    case 'comment.create': {
      // ⚠️ `-seq` LIKE A CREATE'S TASK, AND THE SIGN IS THE SAME TRICK. A
      // comment the server has never heard of is legible at a glance, cannot
      // collide with a bigint identity, and is what {@link adoptComment} renames
      // when the real id comes back.
      //
      // ⚠️ AND AN UPSERT, BECAUSE THIS RUNS AGAIN AFTER EVERY PULL. Replay lays
      // the unsent writes back over the store, and after a `reset` it is the
      // only thing that puts this line back at all.
      const me = await db.get<{ id: number }>('select id from identity where who = 1');

      await db.run(
        // ⚠️ '[]' ONLY WHERE THIS WORKSPACE'S SERVER IS KNOWN TO SEND REACTIONS —
        // a comment already carrying them, or `space_roles`, which shipped with
        // them. Otherwise NULL, "cannot say", like every line from that server.
        `insert into comments (tenant_id, id, task_id, user_id, body, created_at, edited_at, reactions, personal)
         values (?,?,?,?,?,?,null,
           case when exists (select 1 from comments where tenant_id = ? and reactions is not null)
                  or exists (select 1 from space_roles where tenant_id = ?)
                then '[]' end, ?)
         on conflict (tenant_id, id) do update set
           task_id = excluded.task_id, body = excluded.body, created_at = excluded.created_at,
           personal = excluded.personal`,
        [tenantId, -seq, taskId, me ? Number(me.id) : null, String(args.body ?? ''), now, tenantId, tenantId, args.personal ? 1 : null]
      );

      // ⚠️ A PERSONAL NOTE FOLLOWS NOBODY — not its author, not who it names;
      // the server's `create()` skips both, so the overlay must not draw them.
      if (!args.personal) {
        // Saying something follows the task — `TaskCommentService`'s own rule.
        await drawFollower(db, tenantId, taskId, me?.id);
        await drawCarried(db, tenantId, taskId, -seq, args.attachment_ids);
        // …and so does being named in it — `followNamed()`, every mention fresh on a create.
        await followMentioned(db, tenantId, taskId, '', String(args.body ?? ''));
      }

      return;
    }

    case 'comment.update': {
      const commentId = Number(args.comment_id);
      // ⚠️ READ BEFORE THE OVERWRITE, `TaskCommentService::update()`'s own
      // order — the only way to tell a fresh mention from one that has sat in
      // the sentence since it was posted.
      const existing = await db.get<{ task_id: number; body: string | null; personal: number | null }>(
        'select task_id, body, personal from comments where tenant_id = ? and id = ?', [tenantId, commentId]
      );

      // ⚠️ `edited_at` IS STAMPED WITH THIS DEVICE'S OWN CLOCK, AND THAT IS
      // DELIBERATELY PROVISIONAL — the same shape `drawMove`'s optimistic
      // rank takes. The overlay is what makes the thread say "edited" the
      // instant the reader saves; the next pull's `comments` bucket carries
      // the server's own stamp and overwrites this one, which is what the
      // desktop's e2e restart test actually reads back — the local guess is
      // never the value that settles.
      await db.run('update comments set body = ?, edited_at = ? where tenant_id = ? and id = ?', [
        String(args.body ?? ''), now, tenantId, commentId,
      ]);
      await drawCarried(db, tenantId, existing?.task_id ?? null, commentId, args.attachment_ids);

      // A personal note names nobody into the task, `edit()`'s own skip.
      if (existing?.task_id !== undefined && existing.task_id !== null && !existing.personal) {
        await followMentioned(db, tenantId, existing.task_id, existing.body ?? '', String(args.body ?? ''));
      }

      return;
    }

    case 'comment.delete':
      // The server's delete is SOFT and the feed tombstones it, `note.delete`'s
      // own story; here the row simply goes, which is what the tombstone does
      // to the mirror when it arrives. A refused delete is not undone by
      // this — `settle` clears the cursor on a refusal, and the authoritative
      // pull that follows brings the line back.
      await db.run('delete from comments where tenant_id = ? and id = ?', [tenantId, Number(args.comment_id)]);

      return;

    case 'task.complete':
      // `markComplete()` stamps `updated_at` along with `completed_at`.
      await db.run('update tasks set completed_at = ?, updated_at = ? where tenant_id = ? and id = ?', [
        now, now, tenantId, taskId,
      ]);
      // A finished blocker blocks nothing — the feed's `blocker_open`, now.
      await db.run('update dependencies set blocker_open = 0 where tenant_id = ? and blocker_task_id = ?', [tenantId, taskId]);

      return;

    case 'task.reopen':
      // `markReopened()`'s `$task->save()` stamps `updated_at` too.
      await db.run('update tasks set completed_at = null, updated_at = ? where tenant_id = ? and id = ?', [
        now, tenantId, taskId,
      ]);
      await db.run('update dependencies set blocker_open = 1 where tenant_id = ? and blocker_task_id = ?', [tenantId, taskId]);

      return;

    case 'task.update': {
      const changesDescription = Object.prototype.hasOwnProperty.call(args, 'description');
      // ⚠️ READ BEFORE THE OVERWRITE, for the reason `comment.update` reads
      // its own row first — only the difference is a fresh mention.
      const before = changesDescription
        ? (await db.get<{ description: string | null }>(
          'select description from tasks where tenant_id = ? and id = ?', [tenantId, taskId]
        ))?.description ?? ''
        : '';

      await setFields(db, tenantId, taskId, args, UPDATE_FIELDS, now);

      if (changesDescription) {
        await followMentioned(db, tenantId, taskId, before, String(args.description ?? ''));
      }

      return;
    }

    case 'task.schedule':
      await setFields(db, tenantId, taskId, args, SCHEDULE_FIELDS, now);
      await clampStartToDeadline(db, tenantId, taskId);

      return;

    case 'task.assign':
      // `TaskService::assign()` stamps `updated_at` along with `assigned_to`.
      await db.run('update tasks set assigned_to = ?, updated_at = ? where tenant_id = ? and id = ?', [
        asSql(args.assigned_to), now, tenantId, taskId,
      ]);
      // `TaskService::assign()` follows the task for the new assignee.
      await drawFollower(db, tenantId, taskId, args.assigned_to);

      return;

    case 'task.move': {
      await drawMove(db, tenantId, taskId, args, now);

      return;
    }

    case 'task.delete': {
      // ⚠️ THE PREVIEW DECIDES. A sub-task listed on a board of its own
      // survives on the server (`keepIndependentDescendants`): it is lifted to
      // the top level, which is predicted here, and re-homed onto that board,
      // which is not — the pull that follows draws it. Then: with `promote`,
      // the asked children become cards of their own; otherwise their
      // subtrees go with the task.
      const preview = await deletePreview(db, tenantId, taskId);

      // ⚠️ `updated_at` TOO — `keepIndependentDescendants()` and
      // `promoteChildren()` both re-home the survivor through `reparent()`,
      // which stamps it like `move()` does.
      for (const kept of preview.kept) {
        await db.run('update tasks set parent_task_id = null, updated_at = ? where tenant_id = ? and id = ?', [
          now, tenantId, kept,
        ]);
      }

      if (args.subtasks === 'promote') {
        for (const child of preview.asked) {
          await db.run('update tasks set parent_task_id = null, updated_at = ? where tenant_id = ? and id = ?', [
            now, tenantId, child,
          ]);
          await db.run('update links set is_listed = 1 where tenant_id = ? and task_id = ? and is_home = 1', [
            tenantId, child,
          ]);
        }
      } else {
        for (const gone of preview.subtree) {
          await forgetTaskRowsWithin(db, tenantId, gone);
        }
      }

      await forgetTaskRowsWithin(db, tenantId, taskId);

      return;
    }

    case 'space.reorder_pins': {
      // Every pin on this device, in rail order — `forRail()`'s `rank`, then a
      // stable tie-break (the server's is `space_pins.id`, which the feed does
      // not send). `space_id` alone names a pin: space ids are global.
      const own = (await db.all<{ space_id: number; rank: string }>('select space_id, rank from pins order by tenant_id, space_id'))
        .sort((a, b) => compareRanks(a.rank, b.rank))
        .map((row) => Number(row.space_id));
      const wanted = Array.isArray(args.space_ids) ? args.space_ids.map(Number) : [];
      const ordered = reorderedPins(own, wanted);
      const ranks = sequence(null, null, ordered.length);

      for (const [at, spaceId] of ordered.entries()) {
        await db.run('update pins set rank = ? where space_id = ?', [ranks[at], spaceId]);
      }

      return;
    }

    case 'space.pin': {
      // ⚠️ THE STATE THE COMMAND ASKED FOR, WRITTEN AS THE ROW'S PRESENCE.
      // `pins` has no column for "pinned"; a board is in the set or it is not,
      // exactly as the feed sends it — so drawing an unpin means deleting the
      // row rather than flipping a flag that does not exist.
      const spaceId = Number(args.space_id);

      if (!Number.isFinite(spaceId)) {
        return;
      }

      if (args.pinned) {
        // ⚠️ AN EMPTY RANK, LIKE A LOCALLY CREATED CARD'S. `compareRanks` sorts
        // '' first, which puts a board just pinned at the top of the rail
        // rather than in an order the server never agreed to — and the next
        // pull replaces it with the rank the server computed.
        //
        // An upsert, because `replayQueue` lays this back over the store after
        // every pull and after a `reset` it is the only thing that puts an
        // unsent pin back at all.
        await db.run(
          `insert into pins (tenant_id, space_id, rank) values (?,?,?)
           on conflict (tenant_id, space_id) do nothing`,
          [tenantId, spaceId, '']
        );
      } else {
        await db.run('delete from pins where tenant_id = ? and space_id = ?', [tenantId, spaceId]);
      }

      return;
    }

    case 'task.place':
      await drawPlace(db, tenantId, taskId, args, now);

      return;

    case 'task.mine_labels': {
      // `task.labels`' rule on the reader's own set: replaced whole.
      await db.run('delete from mine_label_task where tenant_id = ? and task_id = ?', [tenantId, taskId]);

      for (const id of Array.isArray(args.label_ids) ? args.label_ids : []) {
        const labelId = Number(id);

        if (Number.isFinite(labelId)) {
          await db.run(
            `insert into mine_label_task (tenant_id, task_id, label_id) values (?,?,?)
             on conflict (tenant_id, task_id, label_id) do nothing`,
            [tenantId, taskId, labelId]
          );
        }
      }

      return;
    }

    case 'task.field':
      await drawField(db, tenantId, taskId, args);

      return;

    case 'task.follow': {
      const me = await myId(db);

      if (args.on === true) {
        await drawFollower(db, tenantId, taskId, me);
      } else if (me !== null) {
        await db.run('delete from followers where tenant_id = ? and task_id = ? and user_id = ?', [tenantId, taskId, me]);
      }

      return;
    }

    case 'task.followers': {
      const person = Number(args.admin_id);

      if (args.on === true) {
        await drawFollower(db, tenantId, taskId, person);

        return;
      }

      // ⚠️ `removeFollower()`'s refusal: the assignee stays on the task unless
      // they take themselves off.
      const task = await db.get<{ assigned_to: number | null }>(
        'select assigned_to from tasks where tenant_id = ? and id = ?', [tenantId, taskId]
      );

      if (person !== (await myId(db)) && task?.assigned_to !== null && Number(task?.assigned_to) === person) {
        return;
      }

      await db.run('delete from followers where tenant_id = ? and task_id = ? and user_id = ?', [tenantId, taskId, person]);

      return;
    }

    case 'task.depend':
      await drawDepend(db, tenantId, taskId, args);

      return;

    case 'task.labels': {
      // ⚠️ THE WHOLE SET, REPLACED, BECAUSE THAT IS WHAT THE COMMAND MEANS.
      // `SetTaskLabels` takes `label_ids` as `present` — an empty array is a
      // valid instruction to take every label off — so this deletes first and
      // writes what was named, rather than merging, which would make "remove
      // the last one" impossible to express.
      await db.run('delete from label_links where tenant_id = ? and task_id = ?', [tenantId, taskId]);

      const ids = Array.isArray(args.label_ids) ? args.label_ids : [];

      for (const id of ids) {
        const labelId = Number(id);

        if (Number.isFinite(labelId)) {
          // An upsert, because `replayQueue` lays this back over the store on
          // every pull — see the note on `task.create`.
          await db.run(
            `insert into label_links (tenant_id, task_id, label_id) values (?,?,?)
             on conflict (tenant_id, task_id, label_id) do nothing`,
            [tenantId, taskId, labelId]
          );
        }
      }

      return;
    }

    case 'task.flags': {
      // `MineFlags::set()`'s rule: an absent key leaves its state, a falsy one
      // clears it, setting one clears the others; no state left, no row. A
      // pin keeps its first stamp, so a replay does not reorder the band.
      const row = await db.get<{ pinned_at: string | null; snoozed_until: string | null; parked: number }>(
        'select pinned_at, snoozed_until, parked from mine_flags where tenant_id = ? and task_id = ?', [tenantId, taskId]
      );
      let state = { pinned_at: row?.pinned_at ?? null, snoozed_until: row?.snoozed_until ?? null, parked: Number(row?.parked ?? 0) };
      const none = { pinned_at: null, snoozed_until: null, parked: 0 };

      if ('pinned' in args) state = args.pinned ? { ...none, pinned_at: state.pinned_at ?? now } : { ...state, pinned_at: null };
      if ('snoozed_until' in args) {
        state = typeof args.snoozed_until === 'string' && args.snoozed_until !== ''
          ? { ...none, snoozed_until: args.snoozed_until }
          : { ...state, snoozed_until: null };
      }
      if ('parked' in args) state = args.parked ? { ...none, parked: 1 } : { ...state, parked: 0 };

      if (state.pinned_at === null && state.snoozed_until === null && state.parked === 0) {
        await db.run('delete from mine_flags where tenant_id = ? and task_id = ?', [tenantId, taskId]);
      } else {
        await db.run(
          `insert into mine_flags (tenant_id, task_id, pinned_at, snoozed_until, parked) values (?,?,?,?,?)
           on conflict (tenant_id, task_id) do update set
             pinned_at = excluded.pinned_at, snoozed_until = excluded.snoozed_until, parked = excluded.parked`,
          [tenantId, taskId, state.pinned_at, state.snoozed_until, state.parked]
        );
      }

      return;
    }

    case 'task.reminders': {
      // `task.labels`' rule on the reader's own set: replaced whole.
      await db.run('delete from my_reminders where tenant_id = ? and task_id = ?', [tenantId, taskId]);

      for (const spec of Array.isArray(args.reminders) ? args.reminders as Record<string, unknown>[] : []) {
        await db.run('insert into my_reminders (tenant_id, task_id, offset_minutes, at) values (?,?,?,?)', [
          tenantId, taskId, typeof spec.offset === 'number' ? spec.offset : null, typeof spec.at === 'string' ? spec.at : null,
        ]);
      }

      return;
    }

    case 'block.create': {
      const id = -seq;
      const blockTaskId = typeof args.task_id === 'number' ? args.task_id : null;
      const title = typeof args.title === 'string' ? args.title : null;
      const blockDate = String(args.block_date ?? '');
      const startTime = String(args.start_time ?? '');
      const durationMinutes = Number(args.duration_minutes ?? 0);

      await db.run(
        `insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes, completed_at)
         values (?,?,?,?,?,?,?,null)
         on conflict (tenant_id, id) do update set
           task_id = excluded.task_id, title = excluded.title, block_date = excluded.block_date,
           start_time = excluded.start_time, duration_minutes = excluded.duration_minutes`,
        [tenantId, id, blockTaskId, title, blockDate, startTime, durationMinutes]
      );

      return;
    }

    case 'block.move': {
      const id = Number(args.block_id);
      const blockDate = String(args.block_date ?? '');
      const startTime = String(args.start_time ?? '');

      await db.run(
        'update time_blocks set block_date = ?, start_time = ? where tenant_id = ? and id = ?',
        [blockDate, startTime, tenantId, id]
      );

      return;
    }

    case 'block.resize': {
      const id = Number(args.block_id);
      const durationMinutes = Number(args.duration_minutes ?? 0);

      if (args.start_time !== undefined && args.start_time !== null) {
        await db.run(
          'update time_blocks set duration_minutes = ?, start_time = ? where tenant_id = ? and id = ?',
          [durationMinutes, String(args.start_time), tenantId, id]
        );
      } else {
        await db.run(
          'update time_blocks set duration_minutes = ? where tenant_id = ? and id = ?',
          [durationMinutes, tenantId, id]
        );
      }

      return;
    }

    case 'block.delete': {
      await db.run('delete from time_blocks where tenant_id = ? and id = ?', [tenantId, Number(args.block_id)]);

      return;
    }

    case 'block.complete': {
      // `complete()`'s own rule: a done block keeps its first tick.
      await db.run(
        `update time_blocks set completed_at = case when ? then coalesce(completed_at, ?) else null end where tenant_id = ? and id = ?`,
        [args.done ? 1 : 0, now, tenantId, Number(args.block_id)]
      );

      return;
    }

    case 'note.create': {
      // ⚠️ `-seq` LIKE A CREATE'S TASK AND A COMMENT'S LINE, and the sign is
      // the same trick: unique for the life of this file, impossible to
      // confuse with the server's bigint identity, and the single thing
      // {@link adoptNoteWithin} renames when the real id comes back.
      //
      // ⚠️ AN UPSERT, BECAUSE THIS RUNS AGAIN AFTER EVERY PULL. Replay lays
      // the unsent writes back over the store, and after a `reset` it is the
      // only thing that puts a note written on a train back at all.
      //
      // ⚠️ AN EMPTY `rank`, LIKE A LOCALLY-CREATED CARD'S AND A FRESH PIN'S.
      // `boardNotes` orders by `rank` after the pins, and '' sorts first —
      // which is where the server puts a new note too (`noteRankAt(…, 0)`
      // ranks it above everything on its shelf), so the two agree before the
      // pull rather than after it.
      await db.run(
        `insert into notes (tenant_id, id, space_id, folder_id, title, body, rank, pinned_at, updated_at, journal_day)
         values (?,?,?,?,?,?,?,null,?,?)
         on conflict (tenant_id, id) do update set
           space_id = excluded.space_id, folder_id = excluded.folder_id,
           title = excluded.title, body = excluded.body, updated_at = excluded.updated_at,
           journal_day = excluded.journal_day`,
        [
          tenantId, -seq, Number(args.space_id), asSql(args.folder_id),
          String(args.title ?? ''), asSql(args.body), '', now, asSql(args.journal_day),
        ]
      );

      return;
    }

    case 'note.update': {
      // ⚠️ ONLY THE FIELDS THE COMMAND CARRIED, which is `setFields`' rule on
      // a different table: `UpdateNote` forwards an absent key as absent and
      // the server leaves that column alone, so an overlay that wrote all
      // three would disagree with the write it is standing in for — an
      // autosave of the body would draw the note untitled and unfiled until
      // the next pull put it back.
      const noteId = Number(args.note_id);
      const named = NOTE_FIELDS.filter((field) => Object.prototype.hasOwnProperty.call(args, field));

      if (!Number.isFinite(noteId)) {
        return;
      }

      const params: SqlValue[] = named.map((field) => asSql(args[field]));

      await db.run(
        `update notes set ${[...named.map((f) => `${f} = ?`), 'updated_at = ?'].join(', ')}
          where tenant_id = ? and id = ?`,
        [...params, now, tenantId, noteId]
      );

      return;
    }

    case 'note.pin': {
      // ⚠️ `pinned_at` ALONE — `updated_at` DELIBERATELY UNTOUCHED, mirroring
      // `TaskNoteService::pin()`'s own rule: pinning is not an edit to what a
      // note says, so a pinned board's "last edited" column does not move.
      const noteId = Number(args.note_id);

      if (!Number.isFinite(noteId)) {
        return;
      }

      await db.run(
        'update notes set pinned_at = ? where tenant_id = ? and id = ?',
        [args.pinned ? now : null, tenantId, noteId]
      );

      return;
    }

    case 'note.delete':
      // The server's delete is SOFT and the feed tombstones it; here the row
      // simply goes, which is what the tombstone does to the mirror when it
      // arrives. A refused delete is not undone by this — `settle` clears the
      // cursor on a refusal, and the authoritative pull that follows brings
      // the note back.
      await db.run('delete from notes where tenant_id = ? and id = ?', [tenantId, Number(args.note_id)]);

      return;

    case 'home.arrange': {
      // ⚠️ `stacks` ONLY. `stock` is the server's own reference copy for
      // `home.reset` to fall back to, and this command never touches it — the
      // same asymmetry `note.update`'s `setFields` draws between a field a
      // command writes and one it merely carries along.
      const stacks = Array.isArray(args.stacks) ? (args.stacks as string[][]) : [];

      // ⚠️ AN UPSERT WITH AN EMPTY `stock` FALLBACK, because this can run
      // before any pull has ever written the row — replay after a `reset`,
      // `space.pin`'s own reason. A real `stock` arrives with the next pull and
      // overwrites it; nothing here ever reads `stock` back out for drawing.
      await db.run(
        `insert into home_cards (tenant_id, stacks, stock) values (?,?,'[]')
         on conflict (tenant_id) do update set stacks = excluded.stacks`,
        [tenantId, JSON.stringify(stacks)]
      );

      return;
    }

    case 'home.reset': {
      const row = await db.get<{ stock: string }>('select stock from home_cards where tenant_id = ?', [tenantId]);

      // Nothing to reset TO until a pull has told this device what the stock
      // layout is — the same "no row yet" case `home.arrange` upserts past,
      // except here there is nothing honest to write.
      if (!row) {
        return;
      }

      await db.run('update home_cards set stacks = ? where tenant_id = ?', [row.stock, tenantId]);

      return;
    }

    // ⚠️ DELETE-THEN-INSERT WITH NO TENANT FILTER. The row is one person's,
    // and the command's tenant (where it was queued) can differ from the
    // pull's (the default workspace), so a keyed upsert could leave two rows.
    // Both keep the defaults the row already held, or 25/5 when there is none,
    // and both state a whole state, so a replay lands where the first did.
    case 'focus.preferences':
    case 'focus.reset': {
      const was = await db.get<{ default_focus_minutes: number; default_break_minutes: number }>(
        'select default_focus_minutes, default_break_minutes from focus_prefs limit 1'
      );
      const defaultFocus = was ? Number(was.default_focus_minutes) : 25;
      const defaultBreak = was ? Number(was.default_break_minutes) : 5;
      const chosen = type === 'focus.preferences';

      await db.run('delete from focus_prefs');
      await db.run(
        `insert into focus_prefs (tenant_id, focus_minutes, break_minutes, log_time, chosen,
                                  default_focus_minutes, default_break_minutes) values (?,?,?,?,?,?,?)`,
        [
          tenantId,
          chosen ? Number(args.focus_minutes) : defaultFocus,
          chosen ? Number(args.break_minutes) : defaultBreak,
          chosen && args.log_time === true ? 1 : 0,
          chosen ? 1 : 0,
          defaultFocus,
          defaultBreak,
        ]
      );

      return;
    }

    // Home's two rows, whole states. No tenant filter: the rows are one
    // person's, and both commands queue only under the default workspace.
    // `normaliseTitles`' rules, `TaskWeekCloseService::putIntentions()`'s.
    case 'day.priority': {
      const day = String(args.day);
      const title = typeof args.title === 'string' ? cutPriority(args.title.trim()).trimEnd() : '';

      await db.run('delete from day_priorities where day = ?', [day]);

      if (title !== '') {
        const task = args.task_id === null || args.task_id === undefined ? null : Number(args.task_id);

        // The command carries only the id, and the task may live in another
        // workspace than the queue's: ids are global, so ask the store, and
        // fall back to the queue's when this device has not pulled it.
        const home = task === null ? null
          : (await db.get<{ tenant_id: number }>('select tenant_id from tasks where id = ? order by tenant_id = ? desc limit 1', [task, tenantId]))?.tenant_id ?? tenantId;

        await db.run('insert into day_priorities (day, title, task_id, task_tenant_id) values (?,?,?,?)', [day, title, task, home]);
      }

      return;
    }

    case 'week.intentions': {
      const titles = (Array.isArray(args.titles) ? args.titles : [])
        .filter((one): one is string => typeof one === 'string')
        .map((one) => cutPriority(one.trim()).trimEnd())
        .filter((one) => one !== '')
        .slice(0, MAX_INTENTIONS);

      await db.run('delete from week_intentions where monday = ?', [String(args.monday)]);

      for (const [index, title] of titles.entries()) {
        await db.run('insert into week_intentions (monday, position, title) values (?,?,?)', [String(args.monday), index + 1, title]);
      }

      return;
    }

    // ⚠️ THE TICK ONLY. One code in `days`, clamped as `HabitService::setDay()`
    // clamps; streak and stash wait for the pull. No tenant filter, `focus.*`'s
    // reason: the row is one person's. A day past the stored window (the week
    // rolled over offline) pads with 0, "expected, not yet ticked".
    case 'habit.checkin': {
      const row = await db.get<{ tenant_id: number; id: number; data: string }>('select tenant_id, id, data from habits where id = ?', [Number(args.habit_id)]);

      if (!row) {
        return;
      }

      const habit = JSON.parse(row.data) as { from: string; goal?: number; days: (number | null)[] };
      const index = daysBetween(habit.from, String(args.day));

      if (index < 0 || habit.days[index] === null) {
        return;
      }

      while (habit.days.length <= index) habit.days.push(0);
      const amount = Math.max(0, Number(args.amount));
      habit.days[index] = habit.goal === undefined ? Math.min(1, amount) : amount;
      await db.run('update habits set data = ? where tenant_id = ? and id = ?', [JSON.stringify(habit), row.tenant_id, row.id]);

      return;
    }

    // ── The rest of a habit's verbs. One person's rows, so no tenant filter
    // (`habit.checkin`'s reason); nothing the server sums is predicted.
    case 'habit.create': {
      // `-seq`, like a section: {@link adoptHabitWithin} renames it. An upsert,
      // because replay runs this again after every pull. Its week starts on
      // the `starts_on` it names, so earlier days are not expected.
      const from = (await db.get<{ data: string }>('select data from habits where id <> ? limit 1', [-seq]))?.data;
      const start = String(args.starts_on ?? now.slice(0, 10));
      const since = from === undefined ? addDays(start, -42) : (JSON.parse(from) as { from: string }).from;
      const last = await db.get<{ position: number | null }>('select max(position) as position from habits where id <> ?', [-seq]);
      const had = await db.get<{ position: number }>('select position from habits where id = ?', [-seq]);
      const habit = habitFields({ id: -seq, title: '', streak: 0, from: since, days: Array(Math.max(0, daysBetween(since, start))).fill(null) }, args);

      await db.run('insert or replace into habits (tenant_id, id, position, data) values (?,?,?,?)', [
        tenantId, -seq, had?.position ?? Number(last?.position ?? -1) + 1, JSON.stringify(habit),
      ]);

      return;
    }

    case 'habit.update':
    case 'habit.archive':
    case 'habit.restore':
    case 'habit.skip':
    case 'habit.pause': {
      const row = await db.get<{ data: string }>('select data from habits where id = ?', [Number(args.habit_id)]);

      if (!row) {
        return;
      }

      const habit = JSON.parse(row.data) as StoredHabitData;

      if (type === 'habit.update') {
        Object.assign(habit, habitFields(habit, args));
      } else if (type === 'habit.archive' || type === 'habit.restore') {
        // Drawn under "Archived" until the pull, which sends active habits only.
        habit.archived = type === 'habit.archive';
      } else if (type === 'habit.pause') {
        habit.paused = args.paused_until === null ? undefined : String(args.paused_until);
      } else {
        // `HabitService::skip()`: an expected day that is not kept.
        const index = daysBetween(habit.from, String(args.day));
        const code = index < habit.days.length ? habit.days[index] : 0;

        if (index < 0 || code === null || (code !== -1 && code >= (habit.goal ?? 1))) {
          return;
        }

        while (habit.days.length <= index) habit.days.push(0);
        habit.days[index] = -1;
      }

      await db.run('update habits set data = ? where id = ?', [JSON.stringify(habit), Number(args.habit_id)]);

      return;
    }

    // ⚠️ TODAY'S NOTE ONLY, `habit_notes`' shape (a mark, see `storedHabitNotes`):
    // an older day's note is the diary's, online. A later day than the one
    // held starts that day's map afresh. Trimmed and blank-clears as
    // `HabitService::trimNote()` does; a day with no check-in is the server's
    // to refuse (the editor offers none).
    case 'habit.note': {
      const day = String(args.day);
      const raw = (await db.get<{ at: string }>("select at from marks where name = 'habit_notes'"))?.at;
      const held = raw ? JSON.parse(raw) as { day: string; notes: Record<string, string> } : { day: '', notes: {} };

      if (day < held.day) {
        return;
      }

      const notes = day === held.day ? { ...held.notes } : {};
      const text = typeof args.note === 'string' ? args.note.trim().slice(0, 2000) : '';

      if (text === '') delete notes[String(args.habit_id)];
      else notes[String(args.habit_id)] = text;

      await db.run(
        "insert into marks (name, at) values ('habit_notes', ?) on conflict (name) do update set at = excluded.at",
        [JSON.stringify({ day, notes })]
      );

      return;
    }

    case 'space.visit': {
      const statement = spaceVisitStatement(`${tenantId}:${args.space_id}`, Number(args.at));
      await db.run(statement.sql, statement.params);
      break;
    }
    case 'space.visits.forget': {
      const statement = forgetSpaceVisitsStatement(args.visits as Record<string, number>);
      await db.run(statement.sql, statement.params);
      break;
    }
    // ⚠️ NEVER BACKWARDS, the server's own rule (`TaskActivityReads::advance()`):
    // a seen replayed older than the stored mark leaves it. Compared as
    // instants — the device writes `…Z`, the feed `…+00:00`. And never past
    // `now`, the server's `least(at, now())`: a future mark would hide rows yet to come.
    case 'activity.seen': {
      const at = Date.parse(String(args.at)) > Date.parse(now) ? now : String(args.at);
      const held = (await db.get<{ at: string | null }>('select at from activity_seen where id = 1'))?.at ?? null;

      if (held === null || Date.parse(at) > Date.parse(held)) {
        await db.run('insert or replace into activity_seen (id, at) values (1, ?)', [at]);
      }

      return;
    }

    // ── The reader's saved views, clause for clause `TaskSavedViewService`'s.
    case 'view.create': {
      // `-seq`, like a habit: {@link adoptViewWithin} renames it. An upsert,
      // because replay runs this again after every pull — which is also what
      // keeps it through the pull's whole-set replace.
      const board = args.space_id != null
        ? Number(args.space_id)
        : Number((await db.get<{ id: number }>(
          'select id from spaces where tenant_id = ? and is_personal_mine = 1 limit 1', [tenantId]
        ))?.id ?? 0);
      const view = String(args.view);

      await db.run(
        `insert or replace into saved_views (tenant_id, id, space_id, name, view, mode, scope, state, is_default, shared)
         values (?,?,?,?,?,?,?,?,0,0)`,
        [tenantId, -seq, board, String(args.name), view, view === 'calendar' ? (args.mode as string | null | undefined) ?? null : null,
          (args.scope as string | null | undefined) ?? null, String(args.state ?? '')]
      );

      if (args.is_default) await starView(db, -seq);

      return;
    }

    case 'view.update': {
      const id = Number(args.view_id);

      if ('name' in args) {
        await db.run('update saved_views set name = ? where id = ?', [String(args.name), id]);
      }

      // `replaceState()`: off calendar the mode goes; on calendar an unsent mode is kept.
      if ('state' in args) {
        const view = String(args.view);

        await db.run(
          `update saved_views set view = ?, state = ?,
             mode = case when ? <> 'calendar' then null when ? is null then mode else ? end where id = ?`,
          [view, String(args.state), view, (args.mode as string | null | undefined) ?? null, (args.mode as string | null | undefined) ?? null, id]
        );
      }

      if ('is_default' in args) {
        if (args.is_default) {
          await starView(db, id);
        } else {
          await db.run('update saved_views set is_default = 0 where id = ?', [id]);
        }
      }

      return;
    }

    case 'view.delete':
      await db.run('delete from saved_views where id = ?', [Number(args.view_id)]);

      return;

    case 'habit.reorder': {
      // `HabitService::reorder()`: the named ids in order; the rest keep theirs.
      for (const [position, id] of (Array.isArray(args.habit_ids) ? args.habit_ids : []).entries()) {
        await db.run('update habits set position = ? where id = ?', [position, Number(id)]);
      }

      return;
    }

    // ── A board's sections, clause for clause `TaskSpaceService`'s.
    case 'section.create': {
      // `-seq`, like a note: {@link adoptSectionWithin} renames it. Appended
      // after the board's last rank (`nextSectionRank()`); an upsert, because
      // replay runs this again after every pull.
      const spaceId = Number(args.space_id);
      const last = await db.get<{ rank: string | null }>(
        'select max(rank) as rank from sections where tenant_id = ? and space_id = ? and id <> ?', [tenantId, spaceId, -seq]
      );
      const had = await db.get<{ rank: string }>('select rank from sections where tenant_id = ? and id = ?', [tenantId, -seq]);

      await db.run(
        `insert into sections (tenant_id, id, space_id, name, rank, is_done_section, updated_at) values (?,?,?,?,?,?,?)
         on conflict (tenant_id, id) do update set name = excluded.name`,
        [tenantId, -seq, spaceId, String(args.name ?? ''), had?.rank ?? between(last?.rank ?? null, null), args.is_done_section === true ? 1 : 0, now]
      );

      return;
    }

    case 'section.rename':
      await db.run('update sections set name = ?, updated_at = ? where tenant_id = ? and id = ?', [
        String(args.name ?? ''), now, tenantId, Number(args.section_id),
      ]);

      return;

    case 'section.reorder': {
      // `reorderSections()`: the named ids that are this board's, re-ranked in
      // the order named; every other section keeps its rank.
      const own = new Set((await db.all<{ id: number }>('select id from sections where tenant_id = ? and space_id = ?', [
        tenantId, Number(args.space_id),
      ])).map((row) => Number(row.id)));
      const kept = (Array.isArray(args.section_ids) ? args.section_ids : []).map(Number).filter((id) => own.has(id));
      const ranks = sequence(null, null, kept.length);

      for (const [at, id] of kept.entries()) {
        await db.run('update sections set rank = ?, updated_at = ? where tenant_id = ? and id = ?', [ranks[at], now, tenantId, id]);
      }

      return;
    }

    case 'section.delete': {
      // `deleteSection()`: the board's memberships go unsectioned and their
      // tasks are stamped; the cards stay. A placement in My tasks is not a
      // membership and is left as the server leaves it.
      const sectionId = Number(args.section_id);
      const affected = await db.all<{ task_id: number }>('select task_id from links where tenant_id = ? and section_id = ?', [tenantId, sectionId]);

      await db.run('update links set section_id = null where tenant_id = ? and section_id = ?', [tenantId, sectionId]);
      for (const row of affected) {
        await db.run('update tasks set updated_at = ? where tenant_id = ? and id = ?', [now, tenantId, Number(row.task_id)]);
      }
      await db.run('delete from sections where tenant_id = ? and id = ?', [tenantId, sectionId]);

      return;
    }

    case 'section.limit': {
      // `clampWipLimit()`: nought and below is no limit; the ceiling is 50.
      const limit = args.limit === null || args.limit === undefined ? null : Math.trunc(Number(args.limit));

      await db.run('update sections set wip_limit = ?, updated_at = ? where tenant_id = ? and id = ?', [
        limit === null || !(limit >= 1) ? null : Math.min(MAX_WIP_LIMIT, limit), now, tenantId, Number(args.section_id),
      ]);

      return;
    }

    case 'section.colour': {
      // `setSectionColour()`: off the palette is no colour.
      const said = String(args.color ?? '').trim();

      await db.run('update sections set color = ?, updated_at = ? where tenant_id = ? and id = ?', [
        SECTION_COLOURS.includes(said.toLowerCase()) ? said : null, now, tenantId, Number(args.section_id),
      ]);

      return;
    }

    case 'section.description': {
      // `setSectionDescription()`: trimmed, blank is none, cut at 1000.
      const said = String(args.description ?? '').trim();

      await db.run('update sections set description = ?, updated_at = ? where tenant_id = ? and id = ?', [
        said === '' ? null : [...said].slice(0, MAX_SECTION_DESCRIPTION).join(''), now, tenantId, Number(args.section_id),
      ]);

      return;
    }

    case 'section.done':
      await db.run('update sections set is_done_section = ?, updated_at = ? where tenant_id = ? and id = ?', [
        args.is_done_section === true ? 1 : 0, now, tenantId, Number(args.section_id),
      ]);

      return;

    default:
      return;
  }
}

/**
 * `setDefault()`: one of the reader's own defaults per picker. A board view's
 * star clears the others on its board; a My Tasks one clears EVERY scope-set
 * row, because `storedSavedViews({mine})` reads across workspaces. Two
 * offline devices: the last to arrive wins, and the next pull agrees.
 */
async function starView(db: Db, id: number): Promise<void> {
  const row = await db.get<{ tenant_id: number; space_id: number; scope: string | null }>(
    'select tenant_id, space_id, scope from saved_views where id = ?', [id]
  );

  if (!row) return;

  await (row.scope === null
    ? db.run('update saved_views set is_default = 0 where shared = 0 and scope is null and tenant_id = ? and space_id = ?', [row.tenant_id, row.space_id])
    : db.run('update saved_views set is_default = 0 where shared = 0 and scope is not null'));
  await db.run('update saved_views set is_default = 1 where id = ?', [id]);
}

/** A stored habit's `data`: the wire row with `days` decoded, and the phone's own `archived`. */
type StoredHabitData = {
  id: number; title: string; color?: string; goal?: number; unit?: string; mode?: string; streak: number;
  paused?: string; reward?: { aim?: string; target?: number; unit?: number; balance: number };
  schedule?: { days?: number[]; times_per_week?: number; every?: number }; duration?: number; ends?: string; reminders?: string[];
  from: string; days: (number | null)[]; archived?: boolean;
};

/**
 * The fields of the web's habit form a stored row draws, laid over `habit` as
 * `HabitService::create()`/`update()` would store them: only what `args` sends.
 */
function habitFields(habit: StoredHabitData, args: Record<string, unknown>): StoredHabitData {
  const has = (key: string): boolean => Object.prototype.hasOwnProperty.call(args, key);
  const next = { ...habit };
  const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value : undefined);

  if (has('title')) next.title = String(args.title);
  if (has('color')) next.color = text(args.color);
  if (has('goal_kind')) next.goal = args.goal_kind === 'count' ? next.goal ?? 1 : undefined;
  if (next.goal !== undefined && has('goal_target')) next.goal = Math.max(1, Number(args.goal_target) || 1);
  if (next.goal !== undefined && has('goal_unit_name')) next.unit = text(args.goal_unit_name);
  if (next.goal !== undefined && has('check_mode')) next.mode = args.check_mode === 'auto' ? undefined : String(args.check_mode);
  if (next.goal === undefined) {
    next.unit = undefined;
    next.mode = undefined;
  }
  // The form's settings, in the wire row's shape (absent at the default).
  if (has('schedule')) {
    const schedule = args.schedule as StoredHabitData['schedule'];
    next.schedule = schedule?.days?.length === 7 ? undefined : schedule;
  }
  if (has('duration_kind')) {
    next.duration = args.duration_kind === 'days' ? Number(args.duration_days) || undefined : undefined;
    next.ends = args.duration_kind === 'custom' ? text(args.ends_on) : undefined;
  }
  if (has('reminders')) next.reminders = Array.isArray(args.reminders) && args.reminders.length > 0 ? args.reminders.map(String) : undefined;
  if (has('reward_enabled')) {
    next.reward = args.reward_enabled === true ? next.reward ?? { balance: 0 } : undefined;
  }
  if (next.reward !== undefined) {
    next.reward = { ...next.reward };
    if (has('reward_aim')) next.reward.aim = text(args.reward_aim);
    if (has('reward_target')) next.reward.target = args.reward_target === null ? undefined : Number(args.reward_target);
    if (has('reward_unit')) next.reward.unit = Number(args.reward_unit) === 10 ? undefined : Number(args.reward_unit);
  }

  return next;
}

/** `TaskSpaceService::MAX_WIP_LIMIT` and `MAX_SECTION_DESCRIPTION`. */
const MAX_WIP_LIMIT = 50;
const MAX_SECTION_DESCRIPTION = 1000;

/** `SpaceColours::CHOICES`' values — the palette a section's colour must come from. */
const SECTION_COLOURS = ['#64748b', '#667eea', '#3b82f6', '#14b8a6', '#0ea472', '#84cc16', '#f59e0b', '#f97316', '#ef4444', '#ec4899'];

/**
 * A section of the reader's personal board (any workspace's), with whether it
 * is a done section — or null when this store holds no such section.
 */
async function personalSection(db: Db, sectionId: number): Promise<{ done: boolean } | null> {
  const row = await db.get<{ done: number }>(
    `select s.is_done_section as done
       from sections s
       join spaces board on board.tenant_id = s.tenant_id and board.id = s.space_id
      where s.id = ? and board.is_personal_mine = 1`,
    [sectionId]
  );

  return row ? { done: Number(row.done) === 1 } : null;
}

/**
 * A card's rank among `neighbours` (itself left out, in rank order): after
 * `after_id`, else before `before_id`, else at the end for `at: 'end'`, else at
 * the start — `task.move`'s and `task.place`'s shared arithmetic.
 */
function rankAmong(neighbours: { task_id: number; rank: string }[], args: Record<string, unknown>, current: string): string {
  const ranks = neighbours.map((row) => row.rank ?? '');
  const at = (id: unknown): number =>
    neighbours.findIndex((row) => Number(row.task_id) === Number(id));

  let before: string | null = null;
  let after: string | null = null;

  const afterId = at(args.after_id);
  const beforeId = at(args.before_id);

  if (args.after_id !== undefined && args.after_id !== null && afterId >= 0) {
    before = ranks[afterId];
    after = afterId + 1 < ranks.length ? ranks[afterId + 1] : null;
  } else if (args.before_id !== undefined && args.before_id !== null && beforeId >= 0) {
    before = beforeId > 0 ? ranks[beforeId - 1] : null;
    after = ranks[beforeId];
  } else if (args.at === 'end') {
    before = ranks.length > 0 ? ranks[ranks.length - 1] : null;
  } else {
    // `start`, and the fallback for a neighbour this device has never heard of.
    after = ranks.length > 0 ? ranks[0] : null;
  }

  let rank = current;

  try {
    rank = between(before, after);
  } catch (error) {
    // ⚠️ THE CARD KEEPS THE RANK IT HAD RATHER THAN THROWING. `between()`
    // refuses when a gap has been bisected past `MAX_LENGTH`, which needs a
    // renormalisation the server does and this device cannot ask for offline.
    // Aborting here would roll back the queue row as well, and the reader would
    // watch a drag they made be forgotten — a wrong position that the next pull
    // corrects is cheaper than a write that never happened.
    if (!(error instanceof RankError)) {
      throw error;
    }
  }

  return rank;
}

/**
 * `task.place` over the store — `MineVocabulary::place()`: write the
 * placement, then complete on entering a done section or reopen on leaving
 * one (`handleCompletionOnMove()`).
 *
 * ⚠️ THE PRIOR SECTION IS THE PLACEMENT'S, ELSE THE TASK'S OWN LINK WHEN ITS
 * HOME IS A PERSONAL BOARD — the server's two reads, in its order. A replay
 * finds the task already where it asks to go, so nothing enters or leaves and
 * `completed_at` keeps whatever the queue before it said.
 *
 * ⚠️ AN UNKNOWN SECTION DRAWS NOTHING. The server refuses a section off the
 * personal board, and the store holds every personal section a pull sent; a
 * guess here would draw a row in a group the refusal then takes it out of.
 */
async function drawPlace(db: Db, tenantId: number, taskId: number, args: Record<string, unknown>, now: string): Promise<void> {
  const sectionId = args.section_id === null || args.section_id === undefined ? null : Number(args.section_id);
  const next = sectionId === null ? null : await personalSection(db, sectionId);

  if (sectionId !== null && next === null) {
    return;
  }

  const placed = await db.get<{ section_id: number | null; rank: string }>(
    'select section_id, rank from mine_links where tenant_id = ? and task_id = ?',
    [tenantId, taskId]
  );
  // `$priorSectionId === null` on the server covers BOTH no placement and a
  // placement in "No section", so the fallback runs for either.
  const priorId = placed && placed.section_id !== null
    ? placed.section_id
    : (await db.get<{ section_id: number | null }>(
      `select l.section_id
         from links l
         join tasks t on t.tenant_id = l.tenant_id and t.id = l.task_id and t.space_id = l.space_id
         join spaces board on board.tenant_id = l.tenant_id and board.id = l.space_id
        where l.tenant_id = ? and l.task_id = ? and board.is_personal_mine = 1`,
      [tenantId, taskId]
    ))?.section_id ?? null;
  const prior = priorId === null ? null : await personalSection(db, Number(priorId));

  // `groupInReadOrder()`: the section's top-level rows as My Tasks draws them
  // — listed on a personal board, no parent, and filed by the reader's
  // placement when there is one, else by the board link (`withPlaceOn()`) —
  // the task itself left out, rank then id. Neighbours are matched by id
  // alone, as the server's are. Nothing named reads as `at: 'end'`.
  const section = sectionId === null ? 'is null' : '= ?';
  const board = (column: string) => `(select l.${column} from links l
         join spaces board on board.tenant_id = l.tenant_id and board.id = l.space_id
        where l.tenant_id = t.tenant_id and l.task_id = t.id and board.is_personal_mine = 1 limit 1)`;
  const neighbours = await db.all<{ tenant_id: number; task_id: number; rank: string }>(
    `select tenant_id, task_id, rank from (
       select t.tenant_id, t.id as task_id,
              case when m.task_id is not null then m.section_id else ${board('section_id')} end as section_id,
              case when m.task_id is not null then m.rank else ${board('rank')} end as rank
         from tasks t
         left join mine_links m on m.tenant_id = t.tenant_id and m.task_id = t.id
        where t.parent_task_id is null
          and exists (select 1 from links l
                join spaces board on board.tenant_id = l.tenant_id and board.id = l.space_id
               where l.tenant_id = t.tenant_id and l.task_id = t.id and l.is_listed = 1 and board.is_personal_mine = 1)
     ) where section_id ${section} and not (tenant_id = ? and task_id = ?)
     order by rank, task_id`,
    [...(sectionId === null ? [] : [sectionId]), tenantId, taskId]
  );

  // `renormaliseGroup()`: ties or empty ranks renumber the group in its read
  // order first, and every row keeps its new rank as a placement — a board
  // link's included (663cc058); the board link itself is left alone.
  if (neighbours.length > 0 && neighbours.length <= MAX_GROUP && needsRenormalising(neighbours.map((row) => row.rank ?? ''))) {
    const ranks = renormalise(neighbours.length);

    for (const [index, row] of neighbours.entries()) {
      row.rank = ranks[index];
      await db.run(
        `insert into mine_links (tenant_id, task_id, section_id, rank) values (?,?,?,?)
         on conflict (tenant_id, task_id) do update set rank = excluded.rank`,
        [row.tenant_id, row.task_id, sectionId, row.rank]
      );
    }
  }

  const named = (args.after_id ?? null) !== null || (args.before_id ?? null) !== null;
  const rank = rankAmong(neighbours, { ...args, at: args.at ?? (named ? undefined : 'end') }, placed?.rank ?? '');

  await db.run(
    `insert into mine_links (tenant_id, task_id, section_id, rank) values (?,?,?,?)
     on conflict (tenant_id, task_id) do update set section_id = excluded.section_id, rank = excluded.rank`,
    [tenantId, taskId, sectionId, rank]
  );

  // ⚠️ `updated_at` GOES WITH THE COMPLETION FLIP ONLY, NOT WITH A PLAIN
  // PLACEMENT. `handleCompletionOnMove()` reaches `updated_at` by calling
  // `TaskService::complete()`/`reopen()`, and only when the drop actually
  // enters or leaves a done section — a placement rearranged mine_links.rank,
  // which is not the task's own row.
  if (next?.done) {
    await db.run(
      'update tasks set completed_at = ?, updated_at = ? where tenant_id = ? and id = ? and completed_at is null',
      [now, now, tenantId, taskId]
    );
    // A finished blocker blocks nothing — the feed's `blocker_open`, now.
    await db.run('update dependencies set blocker_open = 0 where tenant_id = ? and blocker_task_id = ?', [tenantId, taskId]);
  } else if (prior?.done) {
    await db.run('update tasks set completed_at = null, updated_at = ? where tenant_id = ? and id = ?', [
      now, tenantId, taskId,
    ]);
    await db.run('update dependencies set blocker_open = 1 where tenant_id = ? and blocker_task_id = ?', [tenantId, taskId]);
  }
}

/** The select choices a field's stored `options` JSON (`[{label,color}]`, or a bare label list) offers. */
function choicesFor(optionsJson: string | null): string[] {
  if (!optionsJson) {
    return [];
  }

  let decoded: unknown;

  try {
    decoded = JSON.parse(optionsJson);
  } catch {
    return [];
  }

  if (!Array.isArray(decoded)) {
    return [];
  }

  const labels: string[] = [];

  for (const choice of decoded) {
    const raw = choice && typeof choice === 'object' && 'label' in (choice as Record<string, unknown>)
      ? (choice as Record<string, unknown>).label
      : choice;
    const label = typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : '';

    if (label !== '') {
      labels.push(label);
    }
  }

  return labels;
}

export const REFUSE = Symbol('refuse');

/**
 * `TaskFieldService::normalise()`, ported: a submitted value as it should be
 * STORED, or `null` to clear it, or {@link REFUSE} for whatever the server
 * would throw `TaskRuleViolation` over — which changes nothing, the same as
 * the exception leaving the existing answer untouched.
 */
export function normaliseField(type: string, optionsJson: string | null, raw: string): string | null | typeof REFUSE {
  const trimmed = raw.trim();

  if (trimmed === '') {
    return null;
  }

  switch (type) {
    case 'number': {
      // Comma decimals, because half the people using this type them:
      // "1,5" is one and a half on an Italian keyboard.
      const candidate = trimmed.replace(/,/g, '.');

      if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(candidate)) {
        return REFUSE;
      }

      // Trailing zeroes dropped so "1.50" and "1.5" are one value rather
      // than two that sort and group apart.
      const fixed = Number(candidate).toFixed(6).replace(/0+$/, '').replace(/\.$/, '');

      return fixed === '' ? '0' : fixed;
    }

    case 'date': {
      const day = trimmed.slice(0, 10);
      const parts = day.split('-');

      if (parts.length !== 3) {
        return REFUSE;
      }

      const toInt = (s: string) => { const n = parseInt(s, 10); return Number.isNaN(n) ? 0 : n; };
      const [year, month, dayOfMonth] = parts.map(toInt);

      // Round-tripped: a naive Date ROLLS OVER rather than refusing, so
      // '2026-13-45' would be stored as though somebody meant February.
      if (month < 1 || month > 12 || year < 1 || year > 32767) {
        return REFUSE;
      }

      const daysInMonth = new Date(year, month, 0).getDate();

      if (dayOfMonth < 1 || dayOfMonth > daysInMonth) {
        return REFUSE;
      }

      return day;
    }

    case 'checkbox':
      // Anything truthy is a tick; the stored form is always '1'.
      return ['1', 'true', 'yes', 'on'].includes(trimmed.toLowerCase()) ? '1' : null;

    case 'select':
      return choicesFor(optionsJson).includes(trimmed) ? trimmed : REFUSE;

    default:
      return Array.from(trimmed).slice(0, 255).join('');
  }
}

/**
 * `task.field` over the store — `TaskFieldService::setValue()`, normalising
 * ported from `TaskFieldService::normalise()`: an empty answer is no row, a
 * refused one changes nothing (the server throws, so the existing answer
 * stands), anything else replaces the one there.
 *
 * ⚠️ A FIELD OFF EVERY BOARD THE TASK IS ON DRAWS NOTHING — the server's
 * refusal (`fieldBelongsToAnotherSpace`), so a cell never shows an answer the
 * dead queue then takes back. A hidden board's field (`space_id` 0) joins no
 * link, so it draws nothing either: the server would take it on a task that
 * is on that board, which this store cannot know — the pull brings it back.
 */
async function drawField(db: Db, tenantId: number, taskId: number, args: Record<string, unknown>): Promise<void> {
  const fieldId = Number(args.field_id);
  const field = await db.get<{ type: string; options: string | null }>(
    `select f.type, f.options
       from field_definitions f
       join links l on l.tenant_id = f.tenant_id and l.space_id = f.space_id
      where f.tenant_id = ? and f.id = ? and l.task_id = ?`,
    [tenantId, fieldId, taskId]
  );

  if (!field) {
    return;
  }

  const raw = args.value === null || args.value === undefined ? '' : String(args.value);
  const value = normaliseField(field.type, field.options, raw);

  if (value === REFUSE) {
    return;
  }

  if (value === null) {
    await db.run('delete from field_values where tenant_id = ? and task_id = ? and field_id = ?', [tenantId, taskId, fieldId]);

    return;
  }

  await db.run(
    `insert into field_values (tenant_id, task_id, field_id, value) values (?,?,?,?)
     on conflict (tenant_id, task_id, field_id) do update set value = excluded.value`,
    [tenantId, taskId, fieldId, value]
  );
}

/** The reader's own id, or null on a device that has not reconciled a directory. */
async function myId(db: Db): Promise<number | null> {
  const me = await db.get<{ id: number }>('select id from identity where who = 1');

  return me ? Number(me.id) : null;
}

/** `TaskService::follow()` over the store: already following is not an error. */
async function drawFollower(db: Db, tenantId: number, taskId: number, userId: unknown): Promise<void> {
  if (userId === null || userId === undefined || !Number.isFinite(Number(userId))) {
    return;
  }

  await db.run(
    'insert into followers (tenant_id, task_id, user_id) values (?,?,?) on conflict do nothing',
    [tenantId, taskId, Number(userId)]
  );
}

function walkMentionInlines(nodes: readonly ProseInline[], ids: number[], seen: Set<number>): void {
  for (const node of nodes) {
    switch (node.kind) {
      case 'mention':
        if (node.userId !== undefined && !seen.has(node.userId)) {
          seen.add(node.userId);
          ids.push(node.userId);
        }

        break;
      case 'strong':
      case 'em':
      case 'del':
      case 'mark':
      case 'u':
      case 'link':
        walkMentionInlines(node.children, ids, seen);
        break;
      case 'image':
        walkMentionInlines(node.alt, ids, seen);
        break;
      default:
        break;
    }
  }
}

function walkMentionBlocks(blocks: readonly ProseBlock[], ids: number[], seen: Set<number>): void {
  for (const block of blocks) {
    switch (block.kind) {
      case 'paragraph':
      case 'heading':
        walkMentionInlines(block.children, ids, seen);
        break;
      case 'quote':
        walkMentionBlocks(block.children, ids, seen);
        break;
      case 'list':
        for (const item of block.items) walkMentionBlocks(item.children, ids, seen);
        break;
      case 'table':
        walkMentionInlines(block.head.flat(), ids, seen);
        for (const row of block.rows) walkMentionInlines(row.flat(), ids, seen);
        break;
      default:
        break;
    }
  }
}

/**
 * `TaskMentions::ids()`, read off the tree {@link parseProse} already builds
 * rather than a second regex pass — a mention inside a code span or fence
 * never became a `mention` node to begin with, which is `outsideCode()`'s
 * whole job on the server.
 */
function mentionIds(body: string): number[] {
  const ids: number[] = [];

  walkMentionBlocks(parseProse(body), ids, new Set<number>());

  return ids;
}

/**
 * `TaskMentions::added()` + `followNamed()`/the description's own loop
 * (`TaskService::update()`), mirrored for the ids this device can vouch for.
 *
 * ⚠️ SCOPED TO THE LOCAL DIRECTORY, NOT RE-CHECKED FOR ACCESS. The server's
 * `appViewerIds()` and `canViewTask()` are a round trip this device cannot
 * make offline; `people` is already the access-filtered set the last pull's
 * directory carried, so a mention resolving to a row there is the closest
 * local equivalent. No self-exclusion: the server's `allowed()` does not
 * carry one either — `follow()` is a no-op when already following.
 */
async function followMentioned(db: Db, tenantId: number, taskId: number, before: string, after: string): Promise<void> {
  const known = new Set(mentionIds(before));
  const fresh = mentionIds(after).filter((id) => !known.has(id));

  if (fresh.length === 0) {
    return;
  }

  const inDirectory = await db.all<{ id: number }>(
    `select id from people where tenant_id = ? and id in (${fresh.map(() => '?').join(',')})`,
    [tenantId, ...fresh]
  );

  for (const row of inDirectory) {
    await drawFollower(db, tenantId, taskId, row.id);
  }
}

/** `TaskDependencyService::MAX_LINKS` and `MAX_WALK`. */
const MAX_DEPENDENCIES = 50;
const MAX_WALK = 1000;

/**
 * `task.depend` over the store — `TaskDependencyService::link()` / `unlink()`.
 *
 * ⚠️ EVERY REFUSAL `link()` MAKES DRAWS NOTHING, so the drawer never shows a
 * row the dead queue then takes back: itself, a blocker this workspace's store
 * does not hold (another workspace's, or one the reader cannot open), no board
 * the two share (home or linked), a ring, and either end at the cap. An
 * unproven walk is refused, as on the server. The editor check is the drawer's
 * `canEdit`, which never offers the control.
 */
async function drawDepend(db: Db, tenantId: number, taskId: number, args: Record<string, unknown>): Promise<void> {
  const blockerId = Number(args.blocker_task_id);

  if (args.on !== true) {
    await db.run('delete from dependencies where tenant_id = ? and blocked_task_id = ? and blocker_task_id = ?', [
      tenantId, taskId, blockerId,
    ]);

    return;
  }

  if (blockerId === taskId) {
    return;
  }

  const blocker = await db.get<{ completed_at: string | null }>(
    'select completed_at from tasks where tenant_id = ? and id = ?', [tenantId, blockerId]
  );

  if (!blocker) {
    return;
  }

  if (!(await shareABoard(db, tenantId, taskId, blockerId))) {
    return;
  }

  if (await db.get('select 1 as n from dependencies where tenant_id = ? and blocked_task_id = ? and blocker_task_id = ?', [
    tenantId, taskId, blockerId,
  ])) {
    return;
  }

  // ⚠️ FROM THE BLOCKER, LOOKING FOR THE WAITING TASK — `reaches()`'s direction.
  const upstream = await dependencyWalk(db, tenantId, blockerId, 'blockers');

  if (upstream === null || upstream.has(taskId)) {
    return;
  }

  const room = await db.get<{ blockers: number; dependents: number }>(
    `select (select count(*) from dependencies where tenant_id = ? and blocked_task_id = ?) as blockers,
            (select count(*) from dependencies where tenant_id = ? and blocker_task_id = ?) as dependents`,
    [tenantId, taskId, tenantId, blockerId]
  );

  if (Number(room?.blockers) >= MAX_DEPENDENCIES || Number(room?.dependents) >= MAX_DEPENDENCIES) {
    return;
  }

  await db.run(
    'insert into dependencies (tenant_id, blocker_task_id, blocked_task_id, blocker_open) values (?,?,?,?)',
    [tenantId, blockerId, taskId, blocker.completed_at === null ? 1 : 0]
  );
}

/**
 * Every task reached from `from` along the dependency links — its `blockers`
 * (what it waits on, and theirs) or its `dependents` (`dependentIds()`: what
 * waits on it, and on those) — or null when the walk passes `MAX_WALK` steps
 * and cannot prove where it ends, which every caller reads as a refusal.
 */
export async function dependencyWalk(db: Db, tenantId: number, from: number, along: 'blockers' | 'dependents'): Promise<Set<number> | null> {
  const [next, known] = along === 'blockers' ? ['blocker_task_id', 'blocked_task_id'] : ['blocked_task_id', 'blocker_task_id'];
  let frontier = [from];
  const seen = new Set<number>();

  for (let steps = 0; frontier.length > 0; steps += 1) {
    if (steps > MAX_WALK) {
      return null;
    }

    const rows = await db.all<{ id: number }>(
      `select ${next} as id from dependencies where tenant_id = ? and ${known} in (${frontier.map(() => '?').join(',')})`,
      [tenantId, ...frontier]
    );

    frontier = [];

    for (const { id } of rows) {
      if (!seen.has(Number(id))) {
        seen.add(Number(id));
        frontier.push(Number(id));
      }
    }
  }

  return seen;
}

/** Whether two tasks share a board — `taskSpaceIds()`: the home and every link. */
export async function shareABoard(db: Db, tenantId: number, a: number, b: number): Promise<boolean> {
  const boards = (id: number): Promise<{ space_id: number }[]> => db.all(
    `select space_id from links where tenant_id = ? and task_id = ?
     union select space_id from tasks where tenant_id = ? and id = ?`,
    [tenantId, id, tenantId, id]
  );
  const mine = new Set((await boards(a)).map((row) => Number(row.space_id)));

  return (await boards(b)).some((row) => mine.has(Number(row.space_id)));
}

/** Every task under this one in the store, at any depth. */
async function descendantsOf(db: Db, tenantId: number, taskId: number): Promise<number[]> {
  const rows = await db.all<{ id: number }>(
    `with recursive under(id) as (
       select id from tasks where tenant_id = ? and parent_task_id = ?
       union
       select t.id from tasks t join under u on t.parent_task_id = u.id where t.tenant_id = ?
     ) select id from under`,
    [tenantId, taskId, tenantId]
  );

  return rows.map((row) => Number(row.id));
}

/**
 * `TaskCommentService::carry()`, drawn: tie the named files to the comment —
 * only ones on this task and not already on a comment. Replayed after every
 * pull, since the whole-set `attachments` bucket says null until the server
 * has the command.
 */
async function drawCarried(db: Db, tenantId: number, taskId: number | null, commentId: number, ids: unknown): Promise<void> {
  const wanted = Array.isArray(ids) ? ids.map(Number).filter((id) => Number.isInteger(id) && id > 0) : [];

  if (taskId === null || wanted.length === 0) return;

  await db.run(
    `update attachments set comment_id = ?
      where tenant_id = ? and task_id = ? and comment_id is null and id in (${wanted.map(() => '?').join(',')})`,
    [commentId, tenantId, taskId, ...wanted]
  );
}

/**
 * Add or take away the reader's own reaction.
 *
 * ⚠️ AN UPSERT ON THE PAIR, BECAUSE REPLAY RUNS THIS AFTER EVERY PULL. A pull
 * that does not yet carry the reaction gets it added once; one that already
 * does is left as it is. A toggle would draw it twice or not at all.
 *
 * ⚠️ AND A NULL LIST STAYS NULL. It is an old server that cannot say who
 * reacted; inventing `[me]` would draw one chip where there may be ten.
 */
async function drawReaction(db: Db, tenantId: number, commentId: number, emoji: string, on: boolean): Promise<void> {
  const row = await db.get<{ reactions: string | null }>(
    'select reactions from comments where tenant_id = ? and id = ?',
    [tenantId, commentId]
  );
  const me = await db.get<{ id: number }>('select id from identity where who = 1');

  if (!row || row.reactions === null || !me || emoji === '') {
    return;
  }

  const mine = (one: { user_id: number; emoji: string }): boolean =>
    Number(one.user_id) === Number(me.id) && one.emoji === emoji;
  const was = JSON.parse(row.reactions) as { user_id: number; emoji: string }[];
  const now = was.filter((one) => !mine(one));

  if (on) {
    now.push({ user_id: Number(me.id), emoji });
  }

  await db.run('update comments set reactions = ? where tenant_id = ? and id = ?', [
    JSON.stringify(on && was.some(mine) ? was : now), tenantId, commentId,
  ]);
}

/**
 * Put a task, and with `include_subtasks` its subtree, on a board.
 *
 * ⚠️ `writeLink()`'S RULE, NOT A PLAIN INSERT: a row already there keeps its
 * section and rank and only ever gains `is_listed` — linking an inherited
 * sub-task promotes it, and never demotes anything. The subtree's rows are
 * unsectioned and listed only when `include_subtasks` (default true) says so.
 */
async function drawLink(db: Db, tenantId: number, taskId: number, args: Record<string, unknown>): Promise<void> {
  const spaceId = Number(args.space_id);
  const include = args.include_subtasks !== false;
  // A section from another board is dropped to null, `sectionInSpace()`'s answer.
  const section = args.section_id === undefined || args.section_id === null
    ? null
    : await db.get<{ id: number }>('select id from sections where tenant_id = ? and id = ? and space_id = ?', [
      tenantId, Number(args.section_id), spaceId,
    ]);
  const put = async (id: number, sectionId: number | null, listed: boolean): Promise<void> => {
    await db.run(
      `insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed)
       values (?,?,?,?,'',0,?)
       on conflict (tenant_id, task_id, space_id) do update set
         is_listed = max(coalesce(links.is_listed, 0), excluded.is_listed)`,
      [tenantId, id, spaceId, sectionId, listed ? 1 : 0]
    );
  };

  await put(taskId, section ? Number(section.id) : null, true);

  for (const id of await descendantsOf(db, tenantId, taskId)) {
    await put(id, null, include);
  }
}

/** One task's own rows in the mirror, gone — what a tombstone does. */
async function forgetTaskRowsWithin(db: Db, tenantId: number, id: number): Promise<void> {
  // A block planned for it goes with it — the web draws none for a binned
  // task (`excludingTrashedTasks()`).
  // ⚠️ EVERY WORKSPACE'S COPY, NOT ONLY THE TASK'S. Blocks ride the default
  // workspace's feed whatever workspace their task is in, so a block naming
  // this task is stored under the default tenant. A server id is one task
  // anywhere; a local (negative) one is only this workspace's.
  await db.run('delete from time_blocks where task_id = ? and (tenant_id = ? or ? > 0)', [id, tenantId, id]);
  await db.run('delete from tasks where tenant_id = ? and id = ?', [tenantId, id]);
  await db.run('delete from links where tenant_id = ? and task_id = ?', [tenantId, id]);
  await db.run('delete from label_links where tenant_id = ? and task_id = ?', [tenantId, id]);
  await db.run('delete from mine_links where tenant_id = ? and task_id = ?', [tenantId, id]);
  await db.run('delete from mine_label_task where tenant_id = ? and task_id = ?', [tenantId, id]);
  await db.run('delete from my_reminders where tenant_id = ? and task_id = ?', [tenantId, id]);
  await db.run('delete from field_values where tenant_id = ? and task_id = ?', [tenantId, id]);
  await db.run('delete from followers where tenant_id = ? and task_id = ?', [tenantId, id]);
  // ⚠️ BOTH ENDS. A blocker deleted with its parent's subtree, or transferred
  // away, must stop blocking now, not at the next pull (Focus's D2). The
  // table is replaced whole by every pull, and the replay forgets it again.
  await db.run('delete from dependencies where tenant_id = ? and (blocker_task_id = ? or blocked_task_id = ?)', [
    tenantId, id, id,
  ]);
}

/**
 * A task the server says is gone — deleted, or transferred out of this
 * workspace — and everything that hung off it.
 *
 * ⚠️ MUST BE CALLED INSIDE A TRANSACTION.
 */
export async function dropTaskWithin(db: Db, tenantId: number, id: number): Promise<void> {
  await forgetTaskRowsWithin(db, tenantId, id);
  await db.run('delete from attachments where tenant_id = ? and task_id = ?', [tenantId, id]);
  await db.run('delete from comments where tenant_id = ? and task_id = ?', [tenantId, id]);
  // A task gone takes its logged time with it (mobile web-parity E's amended rule).
  await db.run('delete from time_entries where tenant_id = ? and task_id = ?', [tenantId, id]);
}

/**
 * Take a task this device has just transferred to another workspace, and its
 * subtree, out of this one's store.
 *
 * ⚠️ THE ACTING DEVICE'S HALF OF THE DEPARTURE TOMBSTONE. Every other device
 * still syncing the source learns it from the feed's `task` bucket; this one
 * calls this the moment the transfer answers, so the card does not sit on a
 * board it has left until the next pull.
 */
export async function forgetDepartedTask(db: Db, tenantId: number, taskId: number, now = Date.now()): Promise<void> {
  await db.tx(async () => {
    const gone = [...(await descendantsOf(db, tenantId, taskId)), taskId];
    const said = new Set((await db.all<{ id: number }>(
      `select id from comments where tenant_id = ? and task_id in (${gone.map(() => '?').join(',')})`,
      [tenantId, ...gone]
    )).map((one) => Number(one.id)));

    // ⚠️ AND WHAT IS STILL QUEUED ABOUT THEM, BURIED IN THE SAME BREATH. Sent to
    // this workspace, a write naming a task that has left is a 404 that stops
    // the batch and everything behind it. A claimed row is already on the wire
    // and settles on its own; only the unsent ones go, `queue.ts`'s `bury()`
    // shape, as `orphaned`.
    const held = await db.all<{
      seq: number; type: string; args: string; target_task_id: number | null;
    }>('select seq, type, args, target_task_id from queue where tenant_id = ? and batch_key is null', [tenantId]);

    for (const row of held) {
      const commentId = DEPENDS_ON[row.type as CommandType] === 'comment_id'
        ? Number((JSON.parse(row.args) as Record<string, unknown>).comment_id)
        : null;

      if (!gone.includes(Number(row.target_task_id)) && !(commentId !== null && said.has(commentId))) {
        continue;
      }

      await db.run(
        `insert into dead (tenant_id, seq, type, args, target_task_id, reason, at)
         values (?,?,?,?,?,'orphaned',?)`,
        [tenantId, row.seq, row.type, row.args, row.target_task_id, now]
      );
      await db.run('delete from queue where seq = ?', [row.seq]);
    }

    for (const id of gone) {
      await dropTaskWithin(db, tenantId, id);
    }
  });
}

/** What deleting a task would take — `TaskService::deletionPreview()`, read off this store. */
export interface DeletePreview {
  /** Direct children, whatever happens to them. */
  subtasks: number;
  /** Sub-tasks listed on a board the dying branch is not on: they survive, and nobody is asked. */
  kept: number[];
  /** The direct children the "keep or delete sub-tasks" question is about. */
  asked: number[];
  /** What "delete them too" takes: every descendant except the kept branches. */
  subtree: number[];
}

/**
 * Which sub-tasks a delete would take, and which survive it.
 *
 * ⚠️ THE SERVER'S WALK, `independentNodesUnder()`, OVER LOCAL LINKS. A child
 * listed on a board its parent's branch is not listed on is independent, and
 * the walk stops under it: its branch travels with it. A NULL `is_listed` (a
 * server from before the column) counts as listed, which can only keep more.
 */
export async function deletePreview(db: Db, tenantId: number, taskId: number): Promise<DeletePreview> {
  const listed = async (id: number): Promise<number[]> =>
    (await db.all<{ space_id: number }>(
      'select space_id from links where tenant_id = ? and task_id = ? and coalesce(is_listed, 1) = 1',
      [tenantId, id]
    )).map((row) => Number(row.space_id));
  const childrenOf = async (id: number): Promise<number[]> =>
    (await db.all<{ id: number }>('select id from tasks where tenant_id = ? and parent_task_id = ? order by id', [
      tenantId, id,
    ])).map((row) => Number(row.id));

  const children = await childrenOf(taskId);
  const kept: number[] = [];
  const subtree: number[] = [];
  let frontier = new Map<number, number[]>([[taskId, await listed(taskId)]]);

  // Bounded like the server's walk (`TaskTree::MAX_DEPTH`).
  for (let depth = 0; frontier.size > 0 && depth < 5; depth += 1) {
    const next = new Map<number, number[]>();

    for (const [parent, boards] of frontier) {
      for (const child of await childrenOf(parent)) {
        const own = await listed(child);

        if (own.some((space) => !boards.includes(space))) {
          kept.push(child);
          continue;
        }

        subtree.push(child);
        next.set(child, own);
      }
    }

    frontier = next;
  }

  return { subtasks: children.length, kept, asked: children.filter((id) => !kept.includes(id)), subtree };
}

/**
 * Draw a move, which means computing the rank the server is about to compute.
 *
 * ⚠️ `at` IS `start` OR `end` AND HAS NEVER BEEN A RANK. `MoveTask`'s rule is
 * `Rule::in([AT_START, AT_END])`, so the wire's whole vocabulary for a position
 * is "the top", "the bottom", or a neighbour named by `after_id` / `before_id`.
 * This used to write `args.at` straight into `links.rank`, which put the string
 * `end` in a column of base-36 ranks — sorting the card into the middle of its
 * own section, on every device, for ever, and looking like a rank the whole
 * time. Nothing caught it because Phase 4 is the first thing to move a card.
 *
 * ⚠️ SO THE OPTIMISTIC RANK IS COMPUTED HERE AND IS DELIBERATELY PROVISIONAL.
 * `after_id` names a neighbour in an order the server holds and this device may
 * not agree with, so `between()` over the local links puts the card where THIS
 * store thinks the neighbour is; the server does the same arithmetic against
 * its own order and the next pull replaces the value. The two agree whenever
 * nobody else has reordered the section, which is the ordinary case — and
 * drawing nothing at all was the alternative, which means a card that does not
 * move under the thumb that just dragged it.
 *
 * ⚠️ AND `task.move` IS NOT COLLAPSIBLE, which is what keeps this honest: two
 * drags are two commands applied in order, so the rank each one computes is
 * computed against the state the one before it left.
 */
async function drawMove(
  db: Db,
  tenantId: number,
  taskId: number,
  args: Record<string, unknown>,
  now: string
): Promise<void> {
  const link = await db.get<{ space_id: number; section_id: number | null; rank: string }>(
    args.space_id === undefined
      ? 'select space_id, section_id, rank from links where tenant_id = ? and task_id = ? and is_home = 1'
      : 'select space_id, section_id, rank from links where tenant_id = ? and task_id = ? and space_id = ?',
    args.space_id === undefined ? [tenantId, taskId] : [tenantId, taskId, Number(args.space_id)]
  );

  if (!link) {
    return;
  }

  const spaceId = Number(link.space_id);
  const sectionId = Object.prototype.hasOwnProperty.call(args, 'section_id')
    ? (args.section_id === null || args.section_id === undefined ? null : Number(args.section_id))
    : (link.section_id === null ? null : Number(link.section_id));

  // ⚠️ THE CARD ITSELF IS NOT ONE OF ITS OWN NEIGHBOURS. Left in, "move to the
  // end" computes a rank after the card's current one, which is where it
  // already is — so the commonest move on a board would do nothing.
  const neighbours = await db.all<{ task_id: number; rank: string }>(
    `select task_id, rank from links
      where tenant_id = ? and space_id = ? and task_id <> ?
        and section_id ${sectionId === null ? 'is null' : '= ?'}
      order by rank, task_id`,
    sectionId === null ? [tenantId, spaceId, taskId] : [tenantId, spaceId, taskId, sectionId]
  );

  const rank = rankAmong(neighbours, args, link.rank);

  const sets: string[] = ['rank = ?'];
  const params: SqlValue[] = [rank];

  if (Object.prototype.hasOwnProperty.call(args, 'section_id')) {
    sets.push('section_id = ?');
    params.push(sectionId);
  }

  params.push(tenantId, taskId, spaceId);

  await db.run(
    `update links set ${sets.join(', ')} where tenant_id = ? and task_id = ? and space_id = ?`,
    params
  );

  // `TaskService::move()` stamps the task's own `updated_at` too, not just the
  // link row this function otherwise only touches.
  await db.run('update tasks set updated_at = ? where tenant_id = ? and id = ?', [now, tenantId, taskId]);

  // ⚠️ THEN ITS DONE-SECTION RULE, clause for clause: entering a done section
  // completes; LEAVING one for a different section reopens a completed task —
  // never merely changing section (`TaskService::move()`'s own note).
  const doneSection = async (id: number | null): Promise<boolean> => id !== null && Number((await db.get<{ done: number }>(
    'select is_done_section as done from sections where tenant_id = ? and id = ?', [tenantId, id]
  ))?.done) === 1;
  const from = link.section_id === null ? null : Number(link.section_id);

  if (await doneSection(sectionId)) {
    await db.run('update tasks set completed_at = ? where tenant_id = ? and id = ? and completed_at is null', [now, tenantId, taskId]);
    await db.run('update dependencies set blocker_open = 0 where tenant_id = ? and blocker_task_id = ?', [tenantId, taskId]);
  } else if (from !== null && from !== sectionId && await doneSection(from)) {
    await db.run('update tasks set completed_at = null where tenant_id = ? and id = ? and completed_at is not null', [tenantId, taskId]);
    await db.run('update dependencies set blocker_open = 1 where tenant_id = ? and blocker_task_id = ?', [tenantId, taskId]);
  }
}

/**
 * The server has minted a real id for a task this device made up.
 *
 * ⚠️ THE QUEUE IS REWRITTEN TOO, AND IT HAS TO BE. A create followed by a
 * complete is two queue rows, the second naming `-seq`. Inside one batch that
 * reference travels as a `temp_id`; once the create has settled, the batch is
 * over and the only name the server answers to is the real one. Leaving the
 * negative id in `args` sends `task_id: -7`, which is a 404 about a row nobody
 * can find.
 *
 * ⚠️ AND THE REAL ROW MAY ALREADY BE HERE, which a bare rename cannot survive.
 * A create whose reply was lost leaves the batch claimed; the same sync then
 * PULLS, and the server had in fact created the task — so the store holds both
 * `-7` and `77` by the time the replayed answer arrives. `update tasks set
 * id = 77 where id = -7` is then a primary-key violation on `(tenant_id, id)`,
 * thrown from inside settle's transaction, out through drain, out through sync,
 * and repeated on every sync afterwards because the batch stays claimed. When
 * the real row is already there it is the truth and the local one is a
 * duplicate: drop the duplicate rather than trying to become it.
 *
 * ⚠️ MUST BE CALLED INSIDE A TRANSACTION. {@link adopt} is the form that opens
 * one; this is the form settle uses, because `Db.tx` no longer nests.
 */
export async function adoptWithin(db: Db, tenantId: number, localId: number, realId: number, repoint = true): Promise<void> {
  const already = await db.get<{ id: number }>(
    'select id from tasks where tenant_id = ? and id = ?',
    [tenantId, realId]
  );

  if (already) {
    await db.run('delete from tasks where tenant_id = ? and id = ?', [tenantId, localId]);
    await db.run('delete from links where tenant_id = ? and task_id = ?', [tenantId, localId]);
  } else {
    await db.run('update tasks set id = ? where tenant_id = ? and id = ?', [realId, tenantId, localId]);

    // ⚠️ THE LINKS ONE AT A TIME, FOR THE SAME REASON. `(tenant_id, task_id,
    // space_id)` is the key, so a local link to a board the pull has already
    // linked the real task onto would collide exactly as the row above would.
    const links = await db.all<{ space_id: number }>(
      'select space_id from links where tenant_id = ? and task_id = ?',
      [tenantId, localId]
    );

    for (const link of links) {
      await db.run(
        'delete from links where tenant_id = ? and task_id = ? and space_id = ?',
        [tenantId, realId, link.space_id]
      );
    }

    await db.run('update links set task_id = ? where tenant_id = ? and task_id = ?', [realId, tenantId, localId]);
  }

  // ⚠️ AND THE LABEL LINKS FOLLOW THE ID. A create followed by a `task.labels`
  // leaves rows naming `-7`; left behind they are chips on a task nobody can
  // find, and the real row draws none.
  await db.run('delete from label_links where tenant_id = ? and task_id = ?', [tenantId, realId]);
  await db.run(
    'update label_links set task_id = ? where tenant_id = ? and task_id = ?',
    [realId, tenantId, localId]
  );

  await db.run('update tasks set parent_task_id = ? where tenant_id = ? and parent_task_id = ?', [
    realId, tenantId, localId,
  ]);

  // The reader's own placement and labels, and field answers, follow the id,
  // the label links' rule. Only when this device holds some: a pulled row
  // under the real id stays.
  for (const table of ['mine_links', 'mine_label_task', 'my_reminders', 'field_values', 'followers']) {
    if (!(await db.get(`select 1 as n from ${table} where tenant_id = ? and task_id = ?`, [tenantId, localId]))) {
      continue;
    }

    await db.run(`delete from ${table} where tenant_id = ? and task_id = ?`, [tenantId, realId]);
    await db.run(`update ${table} set task_id = ? where tenant_id = ? and task_id = ?`, [realId, tenantId, localId]);
  }

  // A "waiting for" drawn against the local id, from either end.
  await db.run('update dependencies set blocked_task_id = ? where tenant_id = ? and blocked_task_id = ?', [realId, tenantId, localId]);
  await db.run('update dependencies set blocker_task_id = ? where tenant_id = ? and blocker_task_id = ?', [realId, tenantId, localId]);
  // …and never twice, when a pull already brought the same pair under the real id.
  await db.run(
    `delete from dependencies where tenant_id = ? and (blocker_task_id = ? or blocked_task_id = ?) and rowid not in
       (select min(rowid) from dependencies where tenant_id = ? group by blocker_task_id, blocked_task_id)`,
    [tenantId, realId, realId, tenantId]
  );

  // ⚠️ AND A FOCUS RUN ON THE CAPTURED TASK. Left naming `-7`, the run's task
  // is gone the moment the create settles, and `reconcileRun` ends it unfiled.
  await db.run('update focus_run set task_id = ? where tenant_id = ? and task_id = ?', [realId, tenantId, localId]);

  if (repoint) await repointTaskRefs(db, tenantId, new Map([[localId, realId]]));
}

/**
 * {@link adoptWithin}'s queue tail, for every id a settlement minted in ONE
 * pass over the workspace's queue.
 *
 * ⚠️ EVERY REFERENCE FIELD OF EVERY ROW IN THE WORKSPACE, not only the rows
 * aimed at it: a drop queued beside an unsent row names it as `after_id`,
 * and a sub-task captured under it as `parent_task_id` — neither targets it.
 */
export async function repointTaskRefs(db: Db, tenantId: number, ids: ReadonlyMap<number, number>): Promise<void> {
  if (ids.size === 0) return;

  const rows = await db.all<{ seq: number; type: CommandType; args: string; target_task_id: number | null }>(
    'select seq, type, args, target_task_id from queue where tenant_id = ?',
    [tenantId]
  );

  for (const row of rows) {
    const args = JSON.parse(row.args) as Record<string, unknown>;
    const fields = (TASK_REFS[row.type] ?? []).filter((field) => ids.has(Number(args[field])));
    const target = ids.get(Number(row.target_task_id));

    if (fields.length === 0 && target === undefined) {
      continue;
    }

    for (const field of fields) {
      args[field] = ids.get(Number(args[field]));
    }

    await db.run('update queue set target_task_id = ?, args = ? where seq = ?', [
      target ?? row.target_task_id, JSON.stringify(args), row.seq,
    ]);
  }
}

/**
 * A comment this device wrote, given the id the server minted for it.
 *
 * ⚠️ USED TO BE THE TASK VERSION WITH THE HARD HALF REMOVED, BECAUSE NOTHING
 * POINTED AT A COMMENT. `comment.update`/`comment.delete` now do, so this
 * needs {@link adoptBlockWithin}'s/{@link adoptNoteWithin}'s tail for their
 * own reason: edit a comment on a train, and the edit was queued against
 * `-7`; the create settles, the row becomes `900`, and the edit still says
 * `-7`. Without the rewrite the server answers 404 `not_found`, `settle`
 * buries the edit as refused, and the correction is silently lost while the
 * line on screen still shows it.
 *
 * ⚠️ WHAT IT KEPT FROM BEFORE IS THE COLLISION CHECK: the pull that carries
 * the server's copy can arrive before the batch settles — the feed sends a
 * comment the moment it exists — and then the real row is already there and
 * this local one is a duplicate to drop rather than a row to become.
 *
 * ⚠️ AND THE REWRITE RUNS ON BOTH BRANCHES, `adoptNoteWithin`'s own note: the
 * queued edits still name the local id whichever branch dropped or renamed
 * the row, and an adoption that rewrote only one branch would leave them
 * pointing at nothing.
 *
 * ⚠️ MUST BE CALLED INSIDE A TRANSACTION, like {@link adoptWithin}.
 */
export async function adoptCommentWithin(
  db: Db,
  tenantId: number,
  localId: number,
  realId: number
): Promise<void> {
  const already = await db.get<{ id: number }>(
    'select id from comments where tenant_id = ? and id = ?',
    [tenantId, realId]
  );

  if (already) {
    await db.run('delete from comments where tenant_id = ? and id = ?', [tenantId, localId]);
  } else {
    await db.run('update comments set id = ? where tenant_id = ? and id = ?', [realId, tenantId, localId]);
  }

  // Its files follow it until the next pull says the same.
  await db.run('update attachments set comment_id = ? where tenant_id = ? and comment_id = ?', [realId, tenantId, localId]);
  await repointQueue(db, tenantId, 'comment_id', localId, realId);
}

/**
 * Forget a comment this device wrote and the server will never accept.
 *
 * ⚠️ THE ROW OUTLIVES ITS QUEUE ENTRY UNLESS SOMEBODY REMOVES IT — the same
 * rule {@link forgetLocalMintWithin} states for a task. A refused comment left
 * in the thread is a line the reader believes they said, on a board where
 * nobody else can see it, for ever.
 */
export async function forgetLocalSayWithin(db: Db, tenantId: number, localId: number): Promise<void> {
  await db.run('delete from comments where tenant_id = ? and id = ?', [tenantId, localId]);
  // The files stay on the task — the upload happened — just not on a line.
  await db.run('update attachments set comment_id = null where tenant_id = ? and comment_id = ?', [tenantId, localId]);
}

/**
 * Adopt a time block id minted on the server into the mirror.
 *
 * ⚠️ MUST BE CALLED INSIDE A TRANSACTION, like {@link adoptWithin}.
 */
export async function adoptBlockWithin(
  db: Db,
  tenantId: number,
  localId: number,
  realId: number
): Promise<void> {
  const already = await db.get<{ id: number }>(
    'select id from time_blocks where tenant_id = ? and id = ?',
    [tenantId, realId]
  );
  // `defaultWorkspaceOf()`'s order, read here: `store.ts` imports this module.
  const home = await db.get<{ tenant_id: number }>('select tenant_id from workspaces order by is_default desc, name, tenant_id limit 1');

  // ⚠️ ONLY THE DEFAULT WORKSPACE KEEPS A SETTLED BLOCK. Blocks ride that
  // workspace's feed alone (`TaskSyncFeed`), so a block planned for a task in
  // another one — sent under that task's workspace, which is the only place
  // the server can see the task — would be a copy no pull ever refreshes or
  // takes away. It goes on settling; the default feed brings the server's.
  if (already || (home !== undefined && home !== null && Number(home.tenant_id) !== tenantId)) {
    await db.run('delete from time_blocks where tenant_id = ? and id = ?', [tenantId, localId]);
  } else {
    await db.run('update time_blocks set id = ? where tenant_id = ? and id = ?', [realId, tenantId, localId]);
  }

  // ⚠️ AND THE QUEUE FOLLOWS THE ID — {@link adoptWithin}'s tail, which this
  // function was copied from without it. Plan a block on a train and then drag
  // it before the queue drains: the move was queued against `-7`, the create
  // settles, the row becomes `900`, and the move still says `-7`. The server
  // answers 404 `not_found`, the entry is buried as refused, and the reader's
  // drag is silently lost. Driven by {@link DEPENDS_ON}, which is the same list
  // `claim()` cuts on and `settle()` orphans by.
  await repointQueue(db, tenantId, 'block_id', localId, realId);
}

/**
 * Forget a time block this device wrote and the server will never accept.
 */
export async function forgetLocalBlockWithin(db: Db, tenantId: number, localId: number): Promise<void> {
  await db.run('delete from time_blocks where tenant_id = ? and id = ?', [tenantId, localId]);
}

/**
 * Adopt a note id minted on the server into the mirror.
 *
 * ⚠️ THE THIRD PAIR, AND IT NEEDS {@link adoptWithin}'s TAIL FOR THE REASON
 * THE BLOCK ONE DOES. Write a note on a train, fix its title, and the edit was
 * queued against `-7`; the create settles, the row becomes `412`, and the edit
 * still says `-7`. The server answers 404 `not_found`, `settle` buries the edit
 * as refused, and the reader's correction is silently lost while the note on
 * screen still shows it.
 *
 * ⚠️ FOUND BY TYPE, NOT BY `target_task_id`. A note names no task, so `append`
 * stores `Number(undefined)` → `NaN` → NULL there for all three and a copy of
 * `adoptWithin`'s query would match nothing. The reference these carry is
 * `note_id`, which `TASK_REFS` deliberately does not list — a temp id
 * substituted into it would be a task's local id read as a note's.
 *
 * ⚠️ AND THE REWRITE RUNS ON BOTH BRANCHES. When the pull carrying the
 * server's copy beat this answer the local row is a duplicate to drop rather
 * than a row to become — but the queued edits still name the local id either
 * way, and an adoption that renamed only the row it kept would leave them
 * pointing at nothing.
 *
 * ⚠️ MUST BE CALLED INSIDE A TRANSACTION, like {@link adoptWithin}.
 */
export async function adoptNoteWithin(
  db: Db,
  tenantId: number,
  localId: number,
  realId: number
): Promise<void> {
  const already = await db.get<{ id: number }>(
    'select id from notes where tenant_id = ? and id = ?',
    [tenantId, realId]
  );

  if (already) {
    await db.run('delete from notes where tenant_id = ? and id = ?', [tenantId, localId]);
  } else {
    await db.run('update notes set id = ? where tenant_id = ? and id = ?', [realId, tenantId, localId]);
  }

  await repointQueue(db, tenantId, 'note_id', localId, realId);
  adoptedNotes.set(db, (adoptedNotes.get(db) ?? new Map()).set(`${tenantId}:${localId}`, realId));
  noteAdoptions.forEach(listener => listener(tenantId, localId, realId));
}

const noteAdoptions = new Set<(tenantId: number, localId: number, realId: number) => void>();

/**
 * Every local note id this run has seen adopted. A list drawn before the push
 * answered still holds the `-seq` id, and a pin, move or delete pressed on it
 * would otherwise go out naming a note that no longer exists — refused, and an
 * edit lost (2026-10-01, a delete pressed 23 s after its create).
 *
 * ponytail: in memory, per database — a local id is `-seq`, never reused
 * within one database (a fresh one after sign-out starts its seq again, hence
 * the key), and a restart redraws every screen from the renamed rows.
 */
const adoptedNotes = new WeakMap<Db, Map<string, number>>();

/** The id a note write should name: the server's, once this device's local id has been adopted. */
export function currentNoteId(db: Db, tenantId: number, noteId: number): number {
  return noteId < 0 ? adoptedNotes.get(db)?.get(`${tenantId}:${noteId}`) ?? noteId : noteId;
}

/**
 * Hear a note this device wrote take its server id — a host still holding the
 * local id (the desktop's post-it window of a note made offline) follows it.
 */
export function onNoteAdopted(listener: (tenantId: number, localId: number, realId: number) => void): () => void {
  noteAdoptions.add(listener);
  return () => { noteAdoptions.delete(listener); };
}

/**
 * A based `note.update` the server forked: the writer's text went to a new
 * note `copy`, and the original stands as `theirs` (null when it is binned).
 *
 * ⚠️ THE COPY IS BUILT FROM THE ORIGINAL'S LOCAL ROW unless a pull already
 * brought it — the duplicate check {@link adoptNoteWithin} makes — with the
 * body the command carried and the title and shelf the server answered. No
 * local row for the original either means nothing to copy from: the next pull
 * brings it.
 *
 * ⚠️ NOT `adoptedNotes`. That map is for local `-seq` ids; the original keeps
 * its own id and stays editable. The queue's later writes naming it DO follow
 * the copy — `claim()` cut them off this batch so they could — and so do the
 * hosts, through {@link onNoteAdopted}'s listeners.
 *
 * Idempotent: a second run finds the copy, rewrites the same `theirs`, and
 * re-points nothing.
 *
 * ⚠️ MUST BE CALLED INSIDE A TRANSACTION, like {@link adoptWithin}.
 */
export async function forkNoteWithin(
  db: Db,
  tenantId: number,
  fromId: number,
  copy: { note_id: number; title: string; folder_id: number | null },
  body: unknown,
  theirs: { title: string; body: string } | null
): Promise<void> {
  const already = await db.get<{ id: number }>('select id from notes where tenant_id = ? and id = ?', [tenantId, copy.note_id]);

  if (!already) {
    await db.run(
      `insert into notes (tenant_id, id, space_id, folder_id, title, body, rank, pinned_at, updated_at)
        select tenant_id, ?, space_id, ?, ?, ?, rank, null, updated_at from notes where tenant_id = ? and id = ?`,
      [copy.note_id, copy.folder_id, copy.title, asSql(body), tenantId, fromId]
    );
  }

  if (theirs === null) {
    await db.run('delete from notes where tenant_id = ? and id = ?', [tenantId, fromId]);
  } else {
    await db.run('update notes set title = ?, body = ? where tenant_id = ? and id = ?', [theirs.title, theirs.body, tenantId, fromId]);
  }

  await repointQueue(db, tenantId, 'note_id', fromId, copy.note_id);
  noteAdoptions.forEach(listener => listener(tenantId, fromId, copy.note_id));
}

/**
 * Forget a note this device wrote and the server will never accept.
 *
 * ⚠️ THE ROW OUTLIVES ITS QUEUE ENTRY UNLESS SOMEBODY REMOVES IT — the rule
 * {@link forgetLocalMintWithin} states for a task and
 * {@link forgetLocalSayWithin} for a comment. A refused note left on the board
 * is a page the reader believes they wrote, which nobody else can open, for
 * ever.
 */
export async function forgetLocalNoteWithin(db: Db, tenantId: number, localId: number): Promise<void> {
  await db.run('delete from notes where tenant_id = ? and id = ?', [tenantId, localId]);
}

/**
 * The server has minted a real id for a section this device made up — the
 * note's adoption, plus the cards drawn into it: board memberships and My
 * tasks placements (any workspace's) follow the id, and so does every queued
 * command naming it, whichever workspace queued it.
 *
 * ⚠️ MUST BE CALLED INSIDE A TRANSACTION.
 */
export async function adoptSectionWithin(db: Db, tenantId: number, localId: number, realId: number): Promise<void> {
  const already = await db.get<{ id: number }>('select id from sections where tenant_id = ? and id = ?', [tenantId, realId]);

  if (already) {
    await db.run('delete from sections where tenant_id = ? and id = ?', [tenantId, localId]);
  } else {
    await db.run('update sections set id = ? where tenant_id = ? and id = ?', [realId, tenantId, localId]);
  }

  await db.run('update links set section_id = ? where section_id = ?', [realId, localId]);
  await db.run('update mine_links set section_id = ? where section_id = ?', [realId, localId]);
  await repointQueue(db, null, 'section_id', localId, realId);
  await repointQueue(db, null, 'section_ids', localId, realId);
}

/** A section the server will never make: gone, and what was drawn into it is unsectioned. */
export async function forgetLocalSectionWithin(db: Db, tenantId: number, localId: number): Promise<void> {
  await db.run('delete from sections where tenant_id = ? and id = ?', [tenantId, localId]);
  await db.run('update links set section_id = null where section_id = ?', [localId]);
  await db.run('update mine_links set section_id = null where section_id = ?', [localId]);
}

/**
 * The server has minted a real id for a habit this device made up: the row
 * follows it — or goes, if the pull carrying the server's copy got here
 * first — and so does every habit verb queued against `-seq`.
 *
 * ⚠️ MUST BE CALLED INSIDE A TRANSACTION.
 */
export async function adoptHabitWithin(db: Db, localId: number, realId: number): Promise<void> {
  const already = await db.get<{ id: number }>('select id from habits where id = ?', [realId]);

  if (already) {
    await db.run('delete from habits where id = ?', [localId]);
  } else {
    await db.run(
      "update habits set id = ?, data = json_set(data, '$.id', ?) where id = ?", [realId, realId, localId]
    );
  }

  await repointQueue(db, null, 'habit_id', localId, realId);
  await repointQueue(db, null, 'habit_ids', localId, realId);
  // Today's note, held under the made-up id (`habit.note`'s mark).
  const from = `$.notes."${localId}"`;
  await db.run(
    `update marks set at = json_set(json_remove(at, ?), ?, json_extract(at, ?)) where name = 'habit_notes' and json_extract(at, ?) is not null`,
    [from, `$.notes."${realId}"`, from, from]
  );
}

/**
 * The server has minted a real id for a saved view this device made up — the
 * habit's adoption. "Already pulled" looks in EVERY workspace: ids are global,
 * and a create queued under the wrong guess arrives in the personal one.
 *
 * ⚠️ MUST BE CALLED INSIDE A TRANSACTION.
 */
export async function adoptViewWithin(db: Db, localId: number, realId: number): Promise<void> {
  const already = await db.get<{ id: number }>('select id from saved_views where id = ?', [realId]);

  if (already) {
    await db.run('delete from saved_views where id = ?', [localId]);
  } else {
    await db.run('update saved_views set id = ? where id = ?', [realId, localId]);
  }

  await repointQueue(db, null, 'view_id', localId, realId);
}

/** A saved view the server will never make. */
export async function forgetLocalViewWithin(db: Db, localId: number): Promise<void> {
  await db.run('delete from saved_views where id = ?', [localId]);
}

/** A habit the server will never make. */
export async function forgetLocalHabitWithin(db: Db, localId: number): Promise<void> {
  await db.run('delete from habits where id = ?', [localId]);
}

/** {@link adoptBlockWithin}, in a transaction of its own. */
export async function adoptBlock(db: Db, tenantId: number, localId: number, realId: number): Promise<void> {
  await db.tx(() => adoptBlockWithin(db, tenantId, localId, realId));
}

/** {@link adoptWithin}, in a transaction of its own. */
export async function adopt(db: Db, tenantId: number, localId: number, realId: number): Promise<void> {
  await db.tx(() => adoptWithin(db, tenantId, localId, realId));
}

/**
 * Forget a task this device made up and the server will never mint.
 *
 * ⚠️ THE ROW OUTLIVES ITS QUEUE ENTRY UNLESS SOMEBODY REMOVES IT, and a task
 * with a negative id and nothing queued is a card that can never be edited,
 * completed or synced, and looks exactly like a real one. Every path that
 * drops a create's queue row without adopting an id owes this: a refusal, an
 * exhausted batch, and a replay whose per-command answer the server could not
 * keep.
 *
 * ⚠️ MUST BE CALLED INSIDE A TRANSACTION, like {@link adoptWithin}.
 */
export async function forgetLocalMintWithin(db: Db, tenantId: number, localId: number): Promise<void> {
  await db.run('delete from tasks where tenant_id = ? and id = ?', [tenantId, localId]);
  await db.run('delete from links where tenant_id = ? and task_id = ?', [tenantId, localId]);
  await db.run('delete from label_links where tenant_id = ? and task_id = ?', [tenantId, localId]);
  await db.run('delete from mine_links where tenant_id = ? and task_id = ?', [tenantId, localId]);
  await db.run('delete from mine_label_task where tenant_id = ? and task_id = ?', [tenantId, localId]);
  await db.run('delete from my_reminders where tenant_id = ? and task_id = ?', [tenantId, localId]);
  await db.run('delete from field_values where tenant_id = ? and task_id = ?', [tenantId, localId]);
  await db.run('delete from followers where tenant_id = ? and task_id = ?', [tenantId, localId]);
  await db.run('delete from dependencies where tenant_id = ? and (blocker_task_id = ? or blocked_task_id = ?)', [
    tenantId, localId, localId,
  ]);
}

/**
 * Lay every unsent write back over the store.
 *
 * ⚠️ THE STORE IS THE LAST PULL WITH THE QUEUE ON TOP OF IT, AND THIS IS THE
 * SECOND HALF OF THAT SENTENCE. A pull upserts the server's rows, which is the
 * server's opinion of a task the reader edited ten seconds ago and has not sent
 * yet — so without this the edit visibly reverts, while the pending marker
 * cheerfully reports that it is still queued. The reader watches their own
 * work disappear and does it again.
 *
 * ⚠️ AND AFTER A `reset` IT IS THE ONLY THING THAT PUTS A LOCALLY-CREATED TASK
 * BACK. The reset drops every row of the workspace, including the negative-id
 * rows no server has heard of, while the queue that owes them is kept on
 * purpose. Replayed, they reappear; not replayed, they are invisible until
 * they land, which is exactly when the reader would have given up and made
 * them again.
 *
 * ⚠️ IN `seq` ORDER, WHICH IS THE ORDER THEY WILL BE SENT IN. Any other order
 * is a different final state — two edits to one field are not commutative, and
 * the one the store shows must be the one the server will end up with.
 *
 * ⚠️ AND EACH ENTRY REPLAYS AT ITS OWN `at`, NOT AT NOW. A completion's
 * `completed_at` is a fact about when the reader ticked it off; re-stamping it
 * on every sync would walk it forward all afternoon.
 */
export async function replayQueue(db: Db, tenantId: number): Promise<number> {
  const rows = await db.all<{ seq: number; type: string; args: string; at: number }>(
    'select seq, type, args, at from queue where tenant_id = ? order by seq',
    [tenantId]
  );

  for (const row of rows) {
    await applyLocally(
      db,
      tenantId,
      Number(row.seq),
      row.type as CommandType,
      JSON.parse(row.args) as Record<string, unknown>,
      new Date(Number(row.at)).toISOString()
    );
  }

  return rows.length;
}

/**
 * Every queued `space.reorder_pins`, from EVERY workspace, in `seq` order.
 *
 * ⚠️ A PIN ORDER IS ONE RAIL ACROSS WORKSPACES, BUT A PULL REPLACES ONE
 * WORKSPACE'S PINS AND {@link replayQueue} REPLAYS ONE WORKSPACE'S QUEUE. A
 * reorder queued in B re-ranked A's pins too; pulling A puts the server's old
 * ranks back on A's alone, and B's replay never runs — so the rail interleaves
 * two orders until the command is sent. `applyPull` calls this after replacing
 * pins, so the whole rail is re-ranked from one local order again.
 */
export async function replayPinOrders(db: Db): Promise<void> {
  const rows = await db.all<{ seq: number; tenant_id: number; args: string; at: number }>(
    "select seq, tenant_id, args, at from queue where type = 'space.reorder_pins' order by seq"
  );

  for (const row of rows) {
    await applyLocally(
      db,
      Number(row.tenant_id),
      Number(row.seq),
      'space.reorder_pins',
      JSON.parse(row.args) as Record<string, unknown>,
      new Date(Number(row.at)).toISOString()
    );
  }
}

/**
 * Every task the queue still has something to say about.
 *
 * The pending marker: the store shows a value the server has not confirmed, and
 * this is the list of rows that is true of.
 */
export async function pendingTasks(db: Db, tenantId?: number): Promise<number[]> {
  const rows = await db.all<{ target_task_id: number }>(
    tenantId === undefined
      ? 'select distinct target_task_id from queue where target_task_id is not null'
      : 'select distinct target_task_id from queue where target_task_id is not null and tenant_id = ?',
    tenantId === undefined ? [] : [tenantId]
  );

  return rows.map((row) => Number(row.target_task_id));
}

export async function isPending(db: Db, tenantId: number, taskId: number): Promise<boolean> {
  const row = await db.get<{ n: number }>(
    'select count(*) as n from queue where tenant_id = ? and target_task_id = ?',
    [tenantId, taskId]
  );

  return !!row && Number(row.n) > 0;
}

/**
 * `TaskSpacePins::reorder()`'s slot rule, verbatim: the pins `wanted` names
 * trade the slots they already held, in the order it names them; every pin it
 * leaves out keeps its own. A rail narrowed by the lens names one workspace's
 * pins only, and the rest must not move — or vanish — under it.
 */
export function reorderedPins(own: readonly number[], wanted: readonly number[]): number[] {
  const named = [...new Set(wanted)].filter((id) => own.includes(id));
  let next = 0;

  return own.map((id) => (named.includes(id) ? named[next++] : id));
}
