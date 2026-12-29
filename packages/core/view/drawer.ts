/**
 * The drawer: one task, content first.
 *
 * ⚠️ THE FIRST CUT OF THIS WAS FIVE IDENTICAL GREY ROWS IN A STACK, which is
 * the exact thing the design document criticises Asana for. Five equal rows say
 * nothing is more important than anything else; the title, the description and
 * the subtasks ARE the task, and everything else is a chip in the same
 * vocabulary the composer already speaks.
 *
 * ⚠️ NOTHING EMPTY GETS A ROW. An "Assigned to —" line takes space to say
 * nothing. Unset fields come back in {@link Drawer.offered} as things a person
 * can ADD, and leave that list the moment they are set.
 *
 * ⚠️ AND HELD IS NOT A BANNER. It is the commonest state a phone is in, so a
 * filled warning across the top of every sheet would be a warning about being a
 * phone. One small line, and the words that matter live on Sync.
 */

import type { Db } from '../store/db';
import { storedMe } from '../store/store';
import { remindersFor, type ReminderSpec } from '../store/reminders';
import {
  pendingKeys, toCard, wearBlocked, wearLabels, withOpenSubtasks,
  type BlockedLinkRow, type Card, type CardRow, type LabelLinkRow,
} from './cards';
import { boardsHolding } from './boards';
import { choicePairs } from './mine';
import { foldLine, localMoment, whenChip } from '../when/format';
import { gatherReactions, type ReactionChip } from './reactions';
import { attachedTo, type AttachedFile } from './notes';
import type { ReactionRow } from '../wire/types';
import type { RepeatRuleLike } from '../when/recurrence';

export { deletePreview, type DeletePreview } from '../store/apply';

/** One end of a `dependencies` link, once joined back to the task it names. */
export interface DependencyLink {
  id: number;
  title: string;
  done: boolean;
}

/** One of the people on a task — `TaskController::peopleOn()`'s row. */
export interface DrawerPerson {
  id: number;
  name: string;
  initials: string;
  /** A URL a bearer token can fetch, or null/undefined for nobody's default state. */
  avatar?: string | null;
  assignee: boolean;
}

/** A fact that is not set yet, offered rather than hidden behind a menu. */
export type Offer = 'when' | 'priority' | 'remind' | 'assign';

/**
 * One line of the thread on a task.
 *
 * ⚠️ THE NAME IS JOINED AT READ TIME, NEVER STORED ON THE ROW. The feed sends
 * `user_id` and the directory sends names, exactly as it does for an assignee —
 * a name copied onto a comment would be right on the day it arrived and wrong
 * from the next rename onwards.
 *
 * ⚠️ AND AN AUTHOR CAN BE NOBODY. `comments.user_id` is nullable on the server
 * because an account can be closed and what was said stays; `who` is null for
 * that, and for somebody outside this reader's directory, and the screen says
 * "Somebody" rather than dropping the line.
 */
export interface CommentLine {
  id: number;
  who: string | null;
  initials: string | null;
  /** The author's id and photo URL, for a face beside the line; null where `who` is. */
  authorId?: number | null;
  avatar?: string | null;
  body: string;
  /** The reader's own local day and clock time, or null for a row with no date. */
  when: { day: string; time: string } | null;
  /** The source row's `created_at`, whole, for ordering finer than `when`'s minute; absent on a hand-built line. */
  at?: string | null;
  /** Whether somebody went back and changed it, which the thread says out loud. */
  edited: boolean;
  /** A personal note, only the reader's own: it draws a badge and offers no pin or files. Absent on a hand-built line. */
  personal?: boolean;
  /**
   * Whether this line is still in the queue.
   *
   * ⚠️ THE NEGATIVE ID IS THE ANSWER, AS IT IS FOR A CARD. A comment this
   * device wrote is `-seq` until the server mints one, so "has it gone" needs
   * no column and no second query — and the thread can say so rather than
   * drawing an unsent line exactly like one everybody else can already read.
   *
   * ⚠️ AND AN EDIT STILL IN THE QUEUE COUNTS TOO. A `comment.update` names a
   * line the server minted an id for, so the id stays positive while the new
   * body is on screen — and a row drawn from an unsent write, indistinguishable
   * from one everybody else can read, is the one state this flag exists to
   * prevent. The composer's own line says "Sending"; the edit beside it may
   * not stay silent.
   */
  pending: boolean;
  /**
   * Whether the reader wrote this line.
   *
   * ⚠️ AUTHORSHIP, NOT A PERMISSION THE FEED CARRIES. `comments` has no
   * `viewer_can_*` on the wire — which is why `CommentThread` stays unadopted —
   * but the server's `viewer_can_edit` is exactly `comment.user_id === me`
   * (`TaskController.php:609-611`, enforced in `TaskCommentService::edit()`),
   * and BOTH halves are already on this device: `comments.user_id` rides the
   * feed and `identity` holds the reader's own id. A client that drew Edit on
   * everybody's line would rewrite somebody else's words in its own mirror and
   * keep them there, through restarts and local search, until a reconnect earnt
   * a 403 and the authoritative pull put them back.
   *
   * ⚠️ OPTIONAL, AND ABSENCE MEANS NO. {@link shapeDrawer} sets it on every
   * line; a {@link CommentLine} built by hand — the phone's thread tests do —
   * has none, and a control that is author-only must never be drawn by a fact
   * nobody stated. The shape `TaskAttachmentRow.viewer_can_delete` takes on the
   * wire, for the same direction of failure.
   */
  mine?: boolean;
  /**
   * The chips under the line, grouped by `view/reactions.ts`.
   *
   * ⚠️ NULL IS AN OLD SERVER, `[]` IS NOBODY — the first draws no react control
   * at all. Optional like {@link mine}: a hand-built line has none, and none
   * draws nothing.
   */
  reactions?: ReactionChip[] | null;
  /**
   * The files this comment carried in, oldest first — opened through the same
   * `GET /api/v1/attachments/{id}` a task's own list uses. Optional like
   * {@link mine}: a hand-built line has none.
   */
  files?: AttachedFile[];
}

/** One board the task is on. */
export interface DrawerLink {
  spaceId: number;
  name: string;
  isHome: boolean;
  /** Drawn as a card there, rather than carried under its parent. NULL from an old server reads true. */
  isListed: boolean;
  /**
   * The board's colour, the section the task sits in there, and every section
   * that board has — what the web drawer's spaces chip draws and its section
   * picker offers. Optional, per {@link Drawer}'s rule: rows from somewhere
   * without them leave the chip plain and the picker empty.
   */
  color?: string | null;
  sectionId?: number | null;
  sections?: { id: number; name: string; done: boolean }[];
  /** The reader's role on THIS board reaches editor — the web's `space.can_edit`. Null when `space_roles` was never sent. */
  canEdit?: boolean | null;
  /**
   * `spaces.is_personal_mine` — a per-READER fact, `isPersonalMineTo(reader)`,
   * written whole-set from the pull's own `personalSpaceId` (`store.ts`'s
   * `applyPull`, `pull.personalSpaceId !== undefined` branch): every space in
   * the workspace is set to `id is personalSpaceId`. Not `Space::isPersonal()`
   * — a board's OWN visibility is a different fact from whether THIS reader's
   * one personal board happens to be it. Optional: a hand-built row has none.
   */
  isPersonal?: boolean;
}

/**
 * "Only mine": every board the task is on is the reader's own personal board
 * AND nobody but the reader could be notified about it — no other follower,
 * no other assignee — so Follow, the follower chips and "add person" are
 * controls over an audience that provably does not exist.
 *
 * ⚠️ NOT "LISTED IN MY TASKS". That reads `mine_links`, which brings shared
 * tasks into the personal view too — a task can be personal-listed and still
 * sit on a shared board. This reads `links` itself: every one of them, home
 * included, has to be personal.
 *
 * ⚠️ AND A MISSING FLAG IS "NOT ONLY MINE", NEVER "ONLY MINE". `isPersonal`
 * comes from a board row this device may not have pulled yet — an `every()`
 * over an empty array is vacuously true, and a link nobody has named a board
 * for must not make the controls disappear.
 *
 * ⚠️ FOLLOWERS AND THE ASSIGNEE, TOO — A PHONE OR DESKTOP OFFLINE CANNOT SEE
 * A LINK IT LOST ACCESS TO. The links this device holds can all read personal
 * while a shared board it was removed from — or an unlisted sub-task link a
 * parent's "Include sub-tasks" left off — still carries the task on the
 * server, with a colleague following or assigned to it. `me === null` (the
 * device cannot name its own reader) answers false for the same reason as
 * every other `me`-gated fact in this file: "cannot say" must never read as
 * "only mine".
 */
export function onlyMine(
  links: readonly Pick<DrawerLink, 'isPersonal'>[],
  followerIds: readonly number[],
  me: number | null,
  assignedTo: number | null
): boolean {
  if (me === null) {
    return false;
  }

  return links.length > 0 && links.every((link) => link.isPersonal === true)
    && followerIds.every((id) => id === me)
    && (assignedTo === null || assignedTo === me);
}

/**
 * A sub-task as the drawer lists it: the card, how many sub-tasks it has in
 * turn (the web's `subtasks_count`), and the two schedule columns a card does
 * not carry, so its own schedule panel opens on what it holds.
 */
export interface DrawerSubtask extends Card {
  subtasksCount?: number;
  startDate?: string | null;
  reminderOffsetMinutes?: number | null;
}

export interface Drawer {
  card: Card;
  description: string | null;
  /** `Today 09:00 · 1 h 30 m`, and the same sheet the composer's chip opens. */
  when: string | null;
  /** The whole schedule as one readable line, for the When sheet's fold. */
  schedule: string;
  /**
   * The span's other end, which nothing on the phone draws.
   *
   * ⚠️ HERE BECAUSE A PANEL THAT EDITS IT NOW EXISTS. `tasks.start_date` has
   * been in the local store and on the wire since the first schema, and no
   * read projection had ever named it — the desktop's schedule panel offers a
   * Duration tab whose "Start" row is exactly this column. Without it the panel
   * opens holding `null` for a task that HAS a start date, draws an empty
   * Start row, and Clear-then-OK then writes that `null` over a date the reader
   * was never shown.
   */
  startDate: string | null;
  reminderOffsetMinutes: number | null;
  /** `on Gala · To do` — the home link. */
  homeSpaceName: string | null;
  homeSectionName: string | null;
  /** The home link's section — `null` unsectioned; absent from an older shape. */
  homeSectionId?: number | null;
  /** `also on Studio` — every other board it lives on. */
  alsoOn: string[];
  subtasks: DrawerSubtask[];
  /** Oldest first — a conversation is read downwards. */
  comments: CommentLine[];
  /** When the earliest unsent write about this task was made, or null. */
  heldSince: number | null;
  offered: Offer[];
  /**
   * Dependency links, both directions — optional per this file's own rule on
   * extending {@link Drawer}: a new fact widens the shape rather than
   * replacing it. Undefined only for a hand-built fixture that predates them;
   * {@link shapeDrawer} always sets both, empty arrays included.
   */
  waitingFor?: DependencyLink[];
  waitingOnThis?: DependencyLink[];
  /**
   * The create's own handle — what finds a task this device made once the
   * server has renamed its `-seq` id (`realIdFor`). Optional, like the above.
   */
  clientToken?: string | null;
  /**
   * Whether the reader may edit this task — the strongest role over its home
   * and every board it is linked to, `TaskAccessService::roleInTask()`'s rule.
   *
   * ⚠️ NULL WHEN THE SERVER HAS NEVER SENT `space_roles`: "cannot say", and
   * every row gated on it stays hidden. Optional like the above.
   */
  canEdit?: boolean | null;
  /** The same, at commenter or above. */
  canComment?: boolean | null;
  /** The same, at owner — who may delete somebody else's comment (`TaskCommentService::delete()`). */
  isOwner?: boolean | null;
  /** Every board the task is on that this device holds, the home first. */
  links?: DrawerLink[];
  /** A subtask's parent, when this device holds it; null otherwise. Optional like the above. */
  parent?: { id: number; title: string; clientToken?: string | null } | null;
  /**
   * Who is on the task: the assignee first, then its followers, nobody twice
   * and nobody this device cannot name — `peopleOn()`'s rule. Optional like
   * the above.
   */
  people?: DrawerPerson[];
  /** Whether the reader follows it — the web's `viewer_is_following`. */
  following?: boolean;
  /** Every follower's id in the feed's order, named or not — the comment composer's "will be notified" line. */
  followerIds?: number[];
  /** The reader's own id, null when this device cannot name them. */
  me?: number | null;
  /**
   * Every board it is on is the reader's own personal board — see
   * {@link onlyMine}. Nobody else can ever see it, so Follow and the follower
   * chips are controls over an audience that does not exist.
   */
  onlyMine?: boolean;
  /**
   * The drawer's Repeat row, parsed off `tasks.recurrence`, or null for a
   * task that does not repeat (A2). `undefined` only for a hand-built fixture
   * that predates it, this file's own rule on extending {@link Drawer}.
   */
  recurrence?: RepeatRuleLike | null;
  /** `Task::APPROVAL_OUTCOMES` or null — the approval bar's own state (A2). */
  approvalStatus?: string | null;
  /**
   * Whether the reader may decide this task's completion or approval —
   * `TaskService::assertCanCompleteThis()`'s rule: an editor, or the assignee
   * at commenter or above. Null when {@link canEdit}/{@link canComment} are
   * both null — `space_roles` never sent, "cannot say".
   */
  canComplete?: boolean | null;
  /** The Time section's rows, newest day first — {@link taskTimeEntries} (E). Optional: absent reads as none. */
  timeEntries?: DrawerTimeEntry[];
  /** The reader's own reminders (`my_reminders`), the drawer's Reminders cell. Optional like the above. */
  reminders?: ReminderSpec[];
}

export const ROLE_RANK: Readonly<Record<string, number>> = { viewer: 1, commenter: 2, editor: 3, owner: 4 };

/**
 * The reader's roles on a task's home and every board it is linked to, or
 * null when `space_roles` was never sent. Shared by the drawer and Focus's
 * filing, so the two cannot disagree about who may comment.
 *
 * ⚠️ NO ROLE ROW AT ALL IN THE WORKSPACE IS A SERVER THAT NEVER SENT THEM.
 * One that did names every board the reader can see, and this task is on
 * at least one of those, so an empty answer cannot be a real "none".
 */
export async function taskRoles(db: Db, tenantId: number, taskId: number, spaceId: number): Promise<string[] | null> {
  const anyRole = await db.get<{ n: number }>('select count(*) as n from space_roles where tenant_id = ?', [tenantId]);

  if (Number(anyRole?.n ?? 0) === 0) {
    return null;
  }

  return (await db.all<{ role: string }>(
    `select r.role from space_roles r
      where r.tenant_id = ?
        and (r.space_id = ? or r.space_id in (select space_id from links where tenant_id = ? and task_id = ?))`,
    [tenantId, spaceId, tenantId, taskId]
  )).map((one) => one.role);
}

/** The strongest of {@link taskRoles}' answer as a {@link ROLE_RANK}, or null for "cannot say". */
export function strongestRole(roles: readonly string[] | null | undefined): number | null {
  return roles === null || roles === undefined ? null : Math.max(0, ...roles.map((role) => ROLE_RANK[role] ?? 0));
}

/**
 * The raw material {@link shapeDrawer} needs, with no shaping done to it yet.
 *
 * ⚠️ THE LAST OF §16's FOUR DEFERRED SPLITS — see `boards.ts`'s docblock,
 * which names the other three and the order they landed in. Same shape of
 * cut as `shapeBoards`: one query function returns exactly what the six reads
 * below found, and {@link shapeDrawer} turns that into a {@link Drawer} with
 * no `Db` and no SQL anywhere in it, so the web can hand it rows out of
 * Postgres instead of this device's SQLite and draw the same sheet.
 */
export interface DrawerRows {
  row: CardRow & {
    description: string | null;
    start_date: string | null;
    reminder_offset_minutes: number | null;
    assigned_to: number | null;
    /** Optional: the web's Postgres rows have no device-side create to follow. */
    client_token?: string | null;
    /** JSON text, `RecurrenceRule`'s shape, or null — A2. */
    recurrence?: string | null;
    /** `Task::APPROVAL_OUTCOMES` or null — A2. */
    approval_status?: string | null;
  };
  pending: Set<string>;
  home: { space_id: number; section_id: number | null } | null;
  homeSpace: { name: string } | null;
  homeSection: { name: string } | null;
  alsoOn: string[];
  children: (CardRow & { subtasks_count?: number; start_date?: string | null; reminder_offset_minutes?: number | null })[];
  thread: {
    id: number; user_id: number | null; body: string; created_at: string | null; edited_at: string | null;
    who: string | null; initials: string | null; avatar?: string | null;
    personal?: number | null;
    /** Optional: rows from somewhere that has no reactions leave the chips undrawn. */
    reactions?: ReactionRow[] | null;
  }[];
  /** Who a reactor id is. Optional, like the reactions it names. */
  names?: ReadonlyMap<number, string>;
  /** The reader's role on the home and every linked board; null when `space_roles` was never sent. */
  roles?: string[] | null;
  links?: DrawerLink[];
  held: { at: number | null } | null;
  /**
   * The reader's own id, or null on a device that has not reconciled a
   * directory yet — {@link storedMe}'s own answer, which `view/mine.ts` and
   * `view/search.ts` already read for the same "is this mine" question.
   */
  me: number | null;
  /** Comment ids this device is still holding a `comment.update` for. */
  unsent: number[];
  /** This one task's own labels — {@link wearLabels} does the rest. */
  labels: LabelLinkRow[];
  /**
   * `dependencies` joined back to `tasks` for a title and a done flag, both
   * directions. The join is inner on purpose: a blocker or a blocked task
   * this device does not hold a row for cannot be named, so it is skipped
   * rather than drawn with a blank title.
   */
  waitingFor: { id: number; title: string; completed_at: string | null; blocker_open: number }[];
  waitingOnThis: { id: number; title: string; completed_at: string | null; blocker_open: number }[];
  /** Every still-open blocker, counted straight off `dependencies` — see the query's own note. */
  blockedCount: number;
  /** The parent row, when this device holds one. Optional: absent reads as none. */
  parent?: { id: number; title: string; clientToken?: string | null } | null;
  /** `followers` in the feed's order, named from `people`. Optional: absent reads as nobody. */
  followers?: { id: number; name: string | null; initials: string | null; avatar?: string | null }[];
  /** Every file on the task, {@link attachedTo}'s answer; the thread keeps those a comment carried. */
  files?: AttachedFile[];
  /** The Time section's own rows — {@link taskTimeEntries}' answer (E). */
  timeEntries?: DrawerTimeEntry[];
  /** {@link remindersFor}'s answer. */
  reminders?: ReminderSpec[];
}

/** The query half of {@link drawer} — one read each, no rule applied to any of them yet. */
export async function drawerRows(db: Db, tenantId: number, taskId: number): Promise<DrawerRows | null> {
  const pending = await pendingKeys(db, tenantId);

  const row = await db.get<CardRow & {
    description: string | null;
    start_date: string | null;
    reminder_offset_minutes: number | null;
    assigned_to: number | null;
    client_token: string | null;
    recurrence: string | null;
    approval_status: string | null;
  }>(
    `select t.tenant_id, t.id, t.title, t.type, t.priority, t.due_date, t.due_time,
            t.duration_minutes, t.completed_at, t.parent_task_id, t.space_id,
            t.description, t.start_date, t.reminder_offset_minutes, t.assigned_to, t.client_token,
            t.recurrence, t.approval_status,
            s.name as space_name, w.name as workspace_name,
            p.name as assignee_name, p.initials as assignee_initials, p.avatar as assignee_avatar
       from tasks t
       left join spaces s on s.tenant_id = t.tenant_id and s.id = t.space_id
       left join workspaces w on w.tenant_id = t.tenant_id
       left join people p on p.tenant_id = t.tenant_id and p.id = t.assigned_to
      where t.tenant_id = ? and t.id = ?`,
    [tenantId, taskId]
  );

  if (!row) {
    return null;
  }

  // ⚠️ THE HOME LINK, NOT THE FIRST LINK. `links.is_home` is what says which
  // board a task belongs to; the others are where it also appears. Picking one
  // arbitrarily would make "on Gala · To do" say something different every
  // time the link set was rewritten by a pull.
  const home = await db.get<{ space_id: number; section_id: number | null }>(
    'select space_id, section_id from links where tenant_id = ? and task_id = ? and is_home = 1',
    [tenantId, taskId]
  );

  const homeSpace = home
    ? await db.get<{ name: string }>('select name from spaces where tenant_id = ? and id = ?', [tenantId, home.space_id])
    : null;

  const homeSection = home && home.section_id !== null
    ? await db.get<{ name: string }>(
      'select name from sections where tenant_id = ? and id = ?',
      [tenantId, home.section_id]
    )
    : null;

  const alsoOn = home
    ? (await boardsHolding(db, tenantId, Number(home.space_id), [taskId])).get(taskId) ?? []
    : [];

  // H3 (fix round): the home link's own rank, never done-first — the server
  // orders a sibling read with `inSiblingOrder()` (`Task.php:724`), purely
  // `space_links.rank` then `id`, with no completion split at all. A drawer
  // ordered done-first read right until a `task.move` rewrote `links.rank`
  // underneath it, when Move up/down (this fix round's own D8) stopped
  // matching what was drawn — {@link subtaskOrder}'s own query, joined here
  // instead of read a second time.
  const children = await db.all<DrawerRows['children'][number]>(
    `select t.tenant_id, t.id, t.title, t.type, t.priority, t.due_date, t.due_time,
            t.duration_minutes, t.completed_at, t.parent_task_id, t.space_id,
            t.assigned_to, t.start_date, t.reminder_offset_minutes,
            (select count(*) from tasks c where c.tenant_id = t.tenant_id and c.parent_task_id = t.id) as subtasks_count,
            s.name as space_name, w.name as workspace_name,
            p.name as assignee_name, p.initials as assignee_initials, p.avatar as assignee_avatar
       from tasks t
       left join spaces s on s.tenant_id = t.tenant_id and s.id = t.space_id
       left join workspaces w on w.tenant_id = t.tenant_id
       left join people p on p.tenant_id = t.tenant_id and p.id = t.assigned_to
       left join links l on l.tenant_id = t.tenant_id and l.task_id = t.id and l.is_home = 1
      where t.tenant_id = ? and t.parent_task_id = ?
      order by l.rank is null, l.rank, t.id`,
    [tenantId, taskId]
  );

  const said = await db.all<{
    id: number; user_id: number | null; body: string; created_at: string | null; edited_at: string | null;
    who: string | null; initials: string | null; avatar: string | null; reactions: string | null; personal: number | null;
  }>(
    `select c.id, c.user_id, c.body, c.created_at, c.edited_at, c.reactions, c.personal,
            p.name as who, p.initials as initials, p.avatar as avatar
       from comments c
       left join people p on p.tenant_id = c.tenant_id and p.id = c.user_id
      where c.tenant_id = ? and c.task_id = ?
      order by c.created_at, c.id`,
    [tenantId, taskId]
  );

  const thread = said.map((one) => ({
    ...one, reactions: one.reactions === null ? null : (JSON.parse(one.reactions) as ReactionRow[]),
  }));

  const names = new Map((await db.all<{ id: number; name: string }>(
    'select id, name from people where tenant_id = ?',
    [tenantId]
  )).map((one) => [Number(one.id), one.name] as const));

  const roles = await taskRoles(db, tenantId, taskId, Number(row.space_id));

  const sections = await db.all<{ id: number; space_id: number; name: string; is_done_section: number }>(
    `select c.id, c.space_id, c.name, c.is_done_section
       from sections c
      where c.tenant_id = ? and c.space_id in (select space_id from links where tenant_id = ? and task_id = ?)
      order by c.rank, c.id`,
    [tenantId, tenantId, taskId]
  );

  const links = (await db.all<{ space_id: number; name: string; color: string | null; section_id: number | null; is_home: number; is_listed: number | null; role: string | null; is_personal_mine: number | null }>(
    `select l.space_id, s.name, s.color, l.section_id, l.is_home, l.is_listed, r.role, s.is_personal_mine
       from links l
       join spaces s on s.tenant_id = l.tenant_id and s.id = l.space_id
       left join space_roles r on r.tenant_id = l.tenant_id and r.space_id = l.space_id
      where l.tenant_id = ? and l.task_id = ?
      order by l.is_home desc, s.name, l.space_id`,
    [tenantId, taskId]
  )).map((one) => ({
    spaceId: Number(one.space_id), name: one.name, isHome: !!one.is_home, isListed: one.is_listed !== 0,
    color: one.color, sectionId: one.section_id === null ? null : Number(one.section_id),
    sections: sections.filter((section) => Number(section.space_id) === Number(one.space_id))
      .map((section) => ({ id: Number(section.id), name: section.name, done: !!section.is_done_section })),
    canEdit: roles === null ? null : (ROLE_RANK[one.role ?? ''] ?? 0) >= ROLE_RANK.editor,
    isPersonal: one.is_personal_mine === 1,
  }));

  const held = await db.get<{ at: number | null }>(
    'select min(at) as at from queue where tenant_id = ? and target_task_id = ?',
    [tenantId, taskId]
  );

  const me = await storedMe(db);

  // ⚠️ BY TYPE, NOT BY `target_task_id`, WHICH IS NULL FOR BOTH. `append`
  // reads that column out of `args.task_id` and a comment-scoped command
  // carries only a `comment_id` — the block and note families are the same
  // shape, `adoptCommentWithin`'s own note. A comment id is unique within the
  // workspace, so intersecting against this thread's own ids below is exact.
  //
  // ⚠️ ONLY THE EDIT. A queued `comment.delete` has already taken its line out
  // of the mirror, so there is no row left here to mark at all; Sync's waiting
  // list, which reads every queue entry, is where that write is visible.
  const editing = await db.all<{ args: string }>(
    "select args from queue where tenant_id = ? and type = 'comment.update'",
    [tenantId]
  );

  const unsent = editing
    .map((one) => Number((JSON.parse(one.args) as { comment_id?: unknown }).comment_id))
    .filter((id) => Number.isFinite(id));

  const labels = await db.all<LabelLinkRow>(
    `select l.tenant_id, l.task_id, b.id, b.name, b.color
       from label_links l
       join labels b on b.tenant_id = l.tenant_id and b.id = l.label_id
      where l.tenant_id = ? and l.task_id = ?
      order by b.name, b.id`,
    [tenantId, taskId]
  );

  // ⚠️ INNER JOINED TO `tasks`, SO A TASK THIS DEVICE DOES NOT HOLD DROPS OUT
  // RATHER THAN DRAWING A BLANK TITLE. `dependencies` is its own table with no
  // FK to enforce that both ends are ones this device has pulled.
  const waitingFor = await db.all<{ id: number; title: string; completed_at: string | null; blocker_open: number }>(
    `select t.id, t.title, t.completed_at, d.blocker_open
       from dependencies d
       join tasks t on t.tenant_id = d.tenant_id and t.id = d.blocker_task_id
      where d.tenant_id = ? and d.blocked_task_id = ?
      order by t.title, t.id`,
    [tenantId, taskId]
  );

  const waitingOnThis = await db.all<{ id: number; title: string; completed_at: string | null; blocker_open: number }>(
    `select t.id, t.title, t.completed_at, d.blocker_open
       from dependencies d
       join tasks t on t.tenant_id = d.tenant_id and t.id = d.blocked_task_id
      where d.tenant_id = ? and d.blocker_task_id = ?
      order by t.title, t.id`,
    [tenantId, taskId]
  );

  // ⚠️ UNJOINED, UNLIKE `waitingFor` ABOVE. `wearBlocked`'s own count — see
  // `cards.ts` — is every still-open blocker, whether or not this device has
  // pulled that task; `waitingFor` drops the ones it cannot name, which would
  // undercount the badge for exactly the case it exists to warn about.
  const blockedCount = await db.get<{ count: number }>(
    'select count(*) as count from dependencies where tenant_id = ? and blocked_task_id = ? and blocker_open = 1',
    [tenantId, taskId]
  );

  const followers = await db.all<{ id: number; name: string | null; initials: string | null; avatar: string | null }>(
    `select f.user_id as id, p.name, p.initials, p.avatar
       from followers f
       left join people p on p.tenant_id = f.tenant_id and p.id = f.user_id
      where f.tenant_id = ? and f.task_id = ?
      order by f.rowid`,
    [tenantId, taskId]
  );

  // ⚠️ NULL WHEN THIS DEVICE DOES NOT HOLD THE PARENT — a link with no title
  // to draw is a link to nowhere. A `-seq` parent made offline is a row too.
  const parent = row.parent_task_id === null ? null : await db.get<{ id: number; title: string; client_token: string | null }>(
    'select id, title, client_token from tasks where tenant_id = ? and id = ?',
    [tenantId, row.parent_task_id]
  );

  return {
    row, pending, home, homeSpace, homeSection, alsoOn, children, thread, names, roles, links, held,
    me: me?.id ?? null, unsent, labels, waitingFor, waitingOnThis, blockedCount: Number(blockedCount?.count ?? 0),
    parent: parent ? { id: Number(parent.id), title: parent.title, clientToken: parent.client_token } : null,
    followers,
    files: await attachedTo(db, tenantId, taskId),
    timeEntries: await taskTimeEntries(db, tenantId, taskId),
    reminders: await remindersFor(db, tenantId, taskId),
  };
}

export async function drawer(
  db: Db, tenantId: number, taskId: number, today: string, clock: '24h' | '12h' = '24h'
): Promise<Drawer | null> {
  const rows = await drawerRows(db, tenantId, taskId);

  if (!rows) {
    return null;
  }

  const shaped = shapeDrawer(rows, today, clock);

  // Cheap: one grouped query gives every child row its own openSubtasks too.
  return { ...shaped, subtasks: (await withOpenSubtasks(db, shaped.subtasks)) as DrawerSubtask[] };
}

/**
 * The shaping half of {@link drawer}.
 *
 * ⚠️ THE WHOLE OF `drawer()` EXCEPT ITS SIX READS, AND THAT IS THE POINT — see
 * `shapeBoards`'s own docblock in `boards.ts`, which states the rule this
 * split follows: the query is the only half that needs the phone's local
 * store, and the rules — what counts as "held", which facts are offered
 * rather than drawn, how a thread is ordered — are the product's and belong
 * to both clients.
 *
 * ⚠️ DO NOT LET THIS TYPE SHRINK WHAT THE WEB ALREADY DRAWS. `Drawer` is the
 * phone's own sheet, not the whole of what a task carries — the web's drawer
 * shows comments' reactions, pins and attachments, custom fields, dependency
 * links and more that this phone screen does not, and none of that is here.
 * A future caller reaching for the rest extends {@link Drawer} with optional
 * fields rather than this function inventing a second, incompatible shape.
 *
 * @param rows {@link DrawerRows} — a query's own answer, unshaped.
 * @param today
 * @param clock `24h` or `12h` (plan D9). Defaults to `24h`, which reproduces
 *   every existing caller's output unchanged.
 */
export function shapeDrawer(rows: DrawerRows, today: string, clock: '24h' | '12h' = '24h'): Drawer {
  const { row, pending, homeSpace, homeSection, alsoOn, children, thread, held, me, unsent, labels, waitingFor, waitingOnThis, blockedCount } = rows;
  const names = rows.names ?? new Map<number, string>();
  const strongest = strongestRole(rows.roles);
  const editing = new Set(unsent);

  const bare = toCard(row, today, pending, clock);
  const card = {
    ...wearBlocked(
      wearLabels([bare], labels),
      blockedCount > 0 ? [{ tenant_id: bare.tenantId, blocked_task_id: bare.id, count: blockedCount } as BlockedLinkRow] : []
    )[0],
    // ⚠️ FROM `children` (ALREADY LOADED, UNFILTERED), NOT `withOpenSubtasks`
    // — bare `toCard()` leaves this 0, which silenced the drawer's own toast.
    openSubtasks: children.filter((child) => child.completed_at === null).length,
  };

  // ⚠️ OLDEST FIRST, AND `created_at` IS THE ORDER RATHER THAN THE ID. Both
  // agree for anything this client wrote, and they can disagree for an import:
  // what a reader is looking at is a conversation, so the order that matters is
  // the order it was said in.
  //
  // ⚠️ SORTED HERE, NOT BY SQLITE, BECAUSE THE TWO WRITERS OF `created_at` DO
  // NOT SPELL IT THE SAME WAY. The server sends Carbon's `+00:00`; this device
  // stamps its own unsent lines with `toISOString()`'s `.000Z`; a text column
  // compares the two as strings, which is chronological only for as long as the
  // server's clock stays UTC and nobody adds a fraction of a second. Parsing
  // both makes the order the order things were said in, whatever the spelling.
  const instant = (iso: string | null): number => {
    const at = iso ? Date.parse(iso) : Number.NaN;

    return Number.isNaN(at) ? 0 : at;
  };

  // An unsent line is `-seq`, so two of them in the same millisecond keep the
  // order they were typed in only by the size of the number, not its sign.
  const ordered = thread.slice().sort((a, b) =>
    instant(a.created_at) - instant(b.created_at) || Math.abs(Number(a.id)) - Math.abs(Number(b.id)));

  const reminder = row.reminder_offset_minutes === null ? null : Number(row.reminder_offset_minutes);

  const offered: Offer[] = [];

  if (!row.due_date && !row.due_time) {
    offered.push('when');
  }

  // ⚠️ `medium` IS THE COLUMN'S DEFAULT AND NOT A CHOICE ANYBODY MADE, so it is
  // offered rather than drawn. A chip reading "Medium" on every task in the
  // account is a chip that means nothing.
  if (row.priority === 'medium') {
    offered.push('priority');
  }

  if (reminder === null) {
    offered.push('remind');
  }

  if (row.assigned_to === null) {
    offered.push('assign');
  }

  return {
    card,
    description: row.description,
    when: whenChip(
      {
        due_date: row.due_date,
        due_time: row.due_time,
        duration_minutes: card.durationMinutes,
        reminder_offset_minutes: reminder,
      },
      today,
      clock
    ),
    schedule: foldLine({
      due_date: row.due_date,
      due_time: row.due_time,
      duration_minutes: card.durationMinutes,
      reminder_offset_minutes: reminder,
    }, clock),
    startDate: row.start_date ?? null,
    reminderOffsetMinutes: reminder,
    homeSpaceName: homeSpace?.name ?? card.spaceName,
    homeSectionName: homeSection?.name ?? null,
    // Unknown (undefined) with no home link — never "unsectioned" by default.
    homeSectionId: rows.home ? rows.home.section_id : undefined,
    parent: rows.parent ?? null,
    alsoOn,
    subtasks: children.map((child) => ({
      ...toCard(child, today, pending, clock),
      subtasksCount: Number(child.subtasks_count ?? 0),
      startDate: child.start_date ?? null,
      reminderOffsetMinutes: child.reminder_offset_minutes === null || child.reminder_offset_minutes === undefined ? null : Number(child.reminder_offset_minutes),
    })),
    comments: ordered.map((one) => ({
      id: Number(one.id),
      who: one.who,
      initials: one.initials,
      authorId: one.user_id === null ? null : Number(one.user_id),
      avatar: one.avatar ?? null,
      body: one.body,
      when: localMoment(one.created_at),
      at: one.created_at,
      edited: one.edited_at !== null,
      personal: !!one.personal,
      pending: Number(one.id) < 0 || editing.has(Number(one.id)),
      // ⚠️ `me === null` IS "NOT MINE", NEVER "EVERYBODY'S". A device that has
      // not reconciled a directory cannot name its reader, and answering true
      // there would draw the author-only control on every line — the one
      // failure this flag exists to stop.
      mine: one.user_id !== null && me !== null && Number(one.user_id) === me,
      reactions: gatherReactions(one.reactions ?? null, me, names),
      files: (rows.files ?? []).filter((file) => file.commentId === Number(one.id)),
    })),
    heldSince: held && held.at !== null ? Number(held.at) : null,
    offered,
    waitingFor: waitingFor.map((one) => ({ id: Number(one.id), title: one.title, done: one.completed_at !== null })),
    waitingOnThis: waitingOnThis.map((one) => ({ id: Number(one.id), title: one.title, done: one.completed_at !== null })),
    clientToken: row.client_token ?? null,
    canEdit: strongest === null ? null : strongest >= ROLE_RANK.editor,
    canComment: strongest === null ? null : strongest >= ROLE_RANK.commenter,
    isOwner: strongest === null ? null : strongest >= ROLE_RANK.owner,
    links: rows.links ?? [],
    people: peopleOn(row, rows.followers ?? []),
    following: me !== null && (rows.followers ?? []).some((one) => Number(one.id) === me),
    followerIds: (rows.followers ?? []).map((one) => Number(one.id)),
    me,
    onlyMine: onlyMine(
      rows.links ?? [],
      (rows.followers ?? []).map((one) => Number(one.id)),
      me,
      row.assigned_to === null ? null : Number(row.assigned_to)
    ),
    recurrence: parseRecurrence(row.recurrence),
    approvalStatus: row.approval_status ?? null,
    canComplete: strongest === null
      ? null
      : strongest >= ROLE_RANK.editor
        || (row.assigned_to !== null && Number(row.assigned_to) === me && strongest >= ROLE_RANK.commenter),
    timeEntries: rows.timeEntries ?? [],
    reminders: rows.reminders ?? [],
  };
}

/** `tasks.recurrence` is JSON text or null; a row this device cannot parse reads as "does not repeat" rather than throwing. */
function parseRecurrence(text: string | null | undefined): RepeatRuleLike | null {
  if (text === null || text === undefined) {
    return null;
  }

  try {
    return JSON.parse(text) as RepeatRuleLike;
  } catch {
    return null;
  }
}

/** `TaskController::peopleOn()`: the assignee, then the followers, once each, named or skipped. */
function peopleOn(
  row: { assigned_to: number | null; assignee_name: string | null; assignee_initials: string | null; assignee_avatar?: string | null },
  followers: { id: number; name: string | null; initials: string | null; avatar?: string | null }[]
): DrawerPerson[] {
  const assignee = row.assigned_to === null ? null : Number(row.assigned_to);
  const people: DrawerPerson[] = [];
  const seen = new Set<number>();

  for (const one of [
    ...(assignee === null ? [] : [{ id: assignee, name: row.assignee_name, initials: row.assignee_initials, avatar: row.assignee_avatar }]),
    ...followers,
  ]) {
    const id = Number(one.id);

    if (seen.has(id) || !one.name) {
      continue;
    }

    seen.add(id);
    people.push({ id, name: one.name, initials: one.initials ?? '', avatar: one.avatar ?? null, assignee: id === assignee });
  }

  return people;
}

/** A board the task could be added to. */
export interface LinkTarget {
  spaceId: number;
  name: string;
  /** The reader's own personal board, which the screen names in its own words. */
  isPersonal: boolean;
}

/**
 * Where "Add to board" may put this task — `TaskController::spaceOptions()`'s
 * filter, read off this store.
 *
 * ⚠️ NOT ALREADY LISTED, RATHER THAN NOT LINKED. A board the task only
 * inherited from its parent is still offered, because linking it promotes the
 * row (`writeLink()`); one it is already a card on is not.
 *
 * ⚠️ NULL WHEN `space_roles` WAS NEVER SENT — {@link Drawer.canEdit}'s rule.
 * Every space here is this workspace's, which is also the server's rule: a task
 * never links across workspaces.
 */
export async function linkTargets(db: Db, tenantId: number, taskId: number): Promise<LinkTarget[] | null> {
  const anyRole = await db.get<{ n: number }>('select count(*) as n from space_roles where tenant_id = ?', [tenantId]);

  if (Number(anyRole?.n ?? 0) === 0) {
    return null;
  }

  const rows = await db.all<{ id: number; name: string; is_personal_mine: number | null }>(
    `select s.id, s.name, s.is_personal_mine
       from spaces s
       join space_roles r on r.tenant_id = s.tenant_id and r.space_id = s.id and r.role in ('owner', 'editor')
      where s.tenant_id = ? and s.archived_at is null
        and s.id not in (
          select space_id from links where tenant_id = ? and task_id = ? and coalesce(is_listed, 1) = 1
        )
      order by s.name, s.id`,
    [tenantId, tenantId, taskId]
  );

  return rows.map((one) => ({ spaceId: Number(one.id), name: one.name, isPersonal: one.is_personal_mine === 1 }));
}

/** One of the task's board's custom fields and its answer — `TaskFieldService::forTask()`, less the words. */
export interface TaskField {
  id: number;
  name: string;
  type: string;
  choices: string[];
  /** `{choice: hex}` for the choices that carry a colour — `FieldDefinition::choiceColors()`. */
  choiceColors: Record<string, string>;
  value: string | null;
}

/**
 * The drawer's custom fields: the home board's definitions in rank order, each
 * with this task's answer — `TaskFieldService::forTask()`, read off this store.
 * `display` and the answer's colour are the screen's (a date is said in its
 * reader's words); the choices are {@link choicePairs}', `mine.ts`'s own.
 */
export async function taskFields(db: Db, tenantId: number, taskId: number): Promise<TaskField[]> {
  const rows = await db.all<{ id: number; name: string; type: string; options: string | null; value: string | null }>(
    `select d.id, d.name, d.type, d.options, v.value
       from tasks t
       join field_definitions d on d.tenant_id = t.tenant_id and d.space_id = t.space_id
       left join field_values v on v.tenant_id = d.tenant_id and v.field_id = d.id and v.task_id = t.id
      where t.tenant_id = ? and t.id = ?
      order by d.rank, d.id`,
    [tenantId, taskId]
  );

  return rows.map((row) => {
    const pairs = row.type === 'select' ? choicePairs(row.options) : [];

    return {
      id: Number(row.id), name: row.name, type: row.type,
      choices: pairs.map((pair) => pair.label),
      choiceColors: Object.fromEntries(pairs.filter((pair) => pair.color !== null).map((pair) => [pair.label, pair.color as string])),
      value: row.value === null || row.value === '' ? null : row.value,
    };
  });
}

/** One row of the drawer's Time section — {@link taskTimeEntries}' own answer. */
export interface DrawerTimeEntry {
  id: number;
  minutes: number;
  /** `Y-m-d`, or null for a row this device holds with no date at all. */
  entryDate: string | null;
  note: string | null;
  who: string | null;
  /**
   * `TaskTimeService::withdraw()`'s own rule (`DeleteTimeEntry`'s docblock):
   * its own author, or an editor. `canEdit === null` ("cannot say") answers
   * false rather than true — an unproven permission is not one to draw a
   * delete control over.
   */
  viewerCanDelete: boolean;
}

/**
 * The drawer's Time section: this task's logged entries, newest day first —
 * E of mobile web-parity, mirroring the web's own list (`TaskSurface.tsx`'s
 * `timeEntries`).
 */
export async function taskTimeEntries(db: Db, tenantId: number, taskId: number): Promise<DrawerTimeEntry[]> {
  const me = await storedMe(db);
  const canEdit = await taskEditableBy(db, tenantId, taskId);

  const rows = await db.all<{ id: number; minutes: number; entry_date: string | null; note: string | null; user_id: number; who: string | null }>(
    `select e.id, e.minutes, e.entry_date, e.note, e.user_id, p.name as who
       from time_entries e
       left join people p on p.tenant_id = e.tenant_id and p.id = e.user_id
      where e.tenant_id = ? and e.task_id = ?
      order by e.entry_date is null, e.entry_date desc, e.id desc`,
    [tenantId, taskId]
  );

  return rows.map((row) => ({
    id: Number(row.id),
    minutes: Number(row.minutes),
    entryDate: row.entry_date ?? null,
    note: row.note ?? null,
    who: row.who ?? null,
    viewerCanDelete: canEdit === true || (me !== null && Number(row.user_id) === me.id),
  }));
}

/** `taskRoles()`'s strongest answer, at editor or above, for the task's home board. Null ("cannot say") reads as false. */
async function taskEditableBy(db: Db, tenantId: number, taskId: number): Promise<boolean> {
  const row = await db.get<{ space_id: number }>('select space_id from tasks where tenant_id = ? and id = ?', [tenantId, taskId]);

  if (row === null) {
    return false;
  }

  const strongest = strongestRole(await taskRoles(db, tenantId, taskId, Number(row.space_id)));

  return strongest !== null && strongest >= ROLE_RANK.editor;
}

/**
 * A task's sub-task ids in sibling order — each child's home link rank, the
 * order the server's `inSiblingOrder()` sends and `task.move` rewrites (a
 * drag in the drawer names its neighbours from this). A child with no link
 * sorts last, by id.
 */
export async function subtaskOrder(db: Db, tenantId: number, taskId: number): Promise<number[]> {
  return (await db.all<{ id: number }>(
    `select t.id
       from tasks t
       left join links l on l.tenant_id = t.tenant_id and l.task_id = t.id and l.is_home = 1
      where t.tenant_id = ? and t.parent_task_id = ?
      order by l.rank is null, l.rank, t.id`,
    [tenantId, taskId]
  )).map((one) => Number(one.id));
}
