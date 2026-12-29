/**
 * What a row looks like on a list, and the one query every list reads it with.
 *
 * ⚠️ THE SCREENS READ THIS FILE, NOT THE TABLES. Five surfaces draw the same
 * card — My tasks, Home's three lists, a board, the drawer's subtasks and the
 * Sync tray — and each of them would otherwise decide for itself what "late"
 * means, whether a held row is marked, and which of a task's two names to show.
 * Written five times they drift, and the one that drifts is always the one
 * nobody opened this week.
 *
 * ⚠️ AND EVERY VIEW HERE IS A PLAIN FUNCTION OVER AN INJECTED `Db`. No React,
 * no hooks, no native module — the same rule `src/wire/` and `src/store/` are
 * held to, and the reason the screens can be checked without a device.
 */

import type { Db, SqlValue } from '../store/db';
import { pendingTasks } from '../store/apply';
import { isLate, whenChip } from '../when/format';

/** Weakest first, which is `Task::PRIORITIES` — and reversed is the sort. */
export const PRIORITY_ORDER: Readonly<Record<string, number>> = {
  low: 0, medium: 1, high: 2, urgent: 3,
};

/** `Task::TYPES`. A milestone is a point in time; an approval is somebody else's. */
export const TASK = 'task';
export const MILESTONE = 'milestone';
export const APPROVAL = 'approval';

/**
 * The person a card is given to, once the directory can say who that is.
 *
 * ⚠️ SEPARATE FROM `assignedTo`, WHICH IS THE ID AND IS ALWAYS THERE. A
 * colleague who has left the last board they shared with this reader drops out
 * of `GET /api/v1/people` — absence is the removal — while the task goes on
 * naming them. So the id stays and this goes null, and the card draws nothing
 * rather than a number: "assigned to 41" is worse than "assigned", which is
 * worse than saying nothing at all.
 */
export interface CardPerson {
  id: number;
  name: string;
  initials: string;
  /** A URL a bearer token can fetch, or null for nobody's default state — the shared `Avatar`'s own fallback then draws the initials. */
  avatar?: string | null;
}

/** A label as a card wears it. Per space — see {@link labelsFor}. */
export interface CardLabel {
  id: number;
  name: string;
  color: string | null;
}

export interface Card {
  tenantId: number;
  id: number;
  title: string;
  type: string;
  priority: string;
  dueDate: string | null;
  /** `tasks.start_date` — the Agenda list's overlap read. Absent on a hand-built card. */
  startDate?: string | null;
  dueTime: string | null;
  durationMinutes: number | null;
  /** Whether the synced task has an active repeat rule. */
  repeats?: boolean;
  completedAt: string | null;
  /** `tasks.updated_at` — My tasks' "Modified" filter. Absent on a hand-built card. */
  updatedAt?: string | null;
  /** `tasks.created_at` — My tasks' "Created" sort, group and filter (D10). Absent on a hand-built card. */
  createdAt?: string | null;
  /** `tasks.created_by`, and who that is — the "Created by" keys, `assignedTo`/`assignee`'s pair. */
  createdBy?: number | null;
  creator?: CardPerson | null;
  parentTaskId: number | null;
  spaceId: number;
  spaceName: string | null;
  workspaceName: string | null;
  /** The queue still has something to say about this row — the pending marker. */
  pending: boolean;
  /** This device made the row up and the server has never heard of it. */
  local: boolean;
  done: boolean;
  late: boolean;
  /** `Today 09:00 · 1 h 30 m`, or null when the task says nothing about when. */
  when: string | null;
  /** What it is labelled with. Empty until the feed carries `label_links`. */
  labels: CardLabel[];
  /** The id the feed sends. Set even when nothing here can name them. */
  assignedTo: number | null;
  /** Who that is, or null on a device whose directory has not reconciled — see {@link CardPerson}. */
  assignee: CardPerson | null;
  /** How many open tasks block this one. */
  blockedCount: number;
  /** Tooltip for the blocked chip in English. */
  blockedTooltip: string;
  /**
   * Direct children with `completed_at is null`, unfiltered — never a filtered
   * list's `2/5`. Default 0 on a hand-built card; filled by {@link withOpenSubtasks}.
   */
  openSubtasks: number;
  /** Survives a phone-made row's `-seq` → server id rename, so an open drawer can follow it. */
  clientToken?: string | null;
  /**
   * Whether the reader may edit this row — `space_roles` on `spaceId` (the
   * home board) OR any board it is linked onto, at editor or above, the same
   * union `TaskAccessService::canEditTask()` takes server-side. `true` when
   * `space_roles` was never sent at all (a server that predates roles).
   * Filled by {@link cardsWhereEditable} — every list a phone row swipes
   * or drags (Agenda, My tasks, a board, Home, search); absent off
   * `cardsWhere()` and on a hand-built card.
   */
  canEdit?: boolean;
}

export interface CardRow {
  tenant_id: number;
  id: number;
  title: string;
  type: string;
  priority: string;
  due_date: string | null;
  start_date?: string | null;
  due_time: string | null;
  duration_minutes: number | null;
  recurrence?: string | null;
  completed_at: string | null;
  updated_at?: string | null;
  created_at?: string | null;
  created_by?: number | null;
  creator_name?: string | null;
  creator_initials?: string | null;
  parent_task_id: number | null;
  space_id: number;
  space_name: string | null;
  workspace_name: string | null;
  assigned_to: number | null;
  assignee_name: string | null;
  assignee_initials: string | null;
  assignee_avatar?: string | null;
  client_token?: string | null;
}

/**
 * ⚠️ LEFT JOINS ON BOTH NAMES, AND THAT IS NOT DEFENSIVENESS. A page of the
 * feed can name a task whose space is on the NEXT page — which is why this
 * store has no foreign keys at all — and the workspace directory is written by
 * a sync that a freshly restored device has not run yet. An inner join would
 * make those rows vanish from every list rather than draw with a missing chip.
 */
/** The columns {@link SELECT} and {@link EDITABLE_SELECT} share — split out so the latter can add one more before the `from`. */
const CARD_COLUMNS = `
  t.tenant_id, t.id, t.title, t.type, t.priority, t.due_date, t.start_date, t.due_time,
         t.duration_minutes, t.recurrence, t.completed_at, t.updated_at, t.parent_task_id, t.space_id,
         t.assigned_to, t.client_token, t.created_at, t.created_by,
         s.name as space_name, w.name as workspace_name,
         p.name as assignee_name, p.initials as assignee_initials, p.avatar as assignee_avatar,
         -- A raiser this workspace's directory lacks may be in another one's: ids are global.
         coalesce(cp.name, (select name from people where id = t.created_by limit 1)) as creator_name,
         coalesce(cp.initials, (select initials from people where id = t.created_by limit 1)) as creator_initials`;

const CARD_FROM = `
    from tasks t
    left join spaces s on s.tenant_id = t.tenant_id and s.id = t.space_id
    left join workspaces w on w.tenant_id = t.tenant_id
    left join people p on p.tenant_id = t.tenant_id and p.id = t.assigned_to
    left join people cp on cp.tenant_id = t.tenant_id and cp.id = t.created_by
`;

const SELECT = `select ${CARD_COLUMNS}${CARD_FROM}`;

function hasRepeat(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try { return Boolean((JSON.parse(raw) as { frequency?: unknown }).frequency); }
  catch { return false; }
}

/** The set the pending marker is drawn from, as one lookup rather than one query per row. */
export async function pendingKeys(db: Db, tenantId?: number): Promise<Set<string>> {
  const ids = await pendingTasks(db, tenantId);

  if (tenantId !== undefined) {
    return new Set(ids.map((id) => `${tenantId}:${id}`));
  }

  // ⚠️ THE KEY IS THE PAIR, NEVER THE TASK ID ALONE. Two workspaces can both
  // hold a task with id 12 — they are separate id spaces on the server and
  // separate rows here — so a set of bare ids would put a held marker on
  // somebody else's card.
  const rows = await db.all<{ tenant_id: number; target_task_id: number }>(
    'select distinct tenant_id, target_task_id from queue where target_task_id is not null'
  );

  return new Set(rows.map((row) => `${Number(row.tenant_id)}:${Number(row.target_task_id)}`));
}

export function toCard(row: CardRow, today: string, pending: Set<string>, clock: '24h' | '12h' = '24h'): Card {
  const done = row.completed_at !== null;

  return {
    tenantId: Number(row.tenant_id),
    id: Number(row.id),
    title: row.title,
    type: row.type,
    priority: row.priority,
    dueDate: row.due_date,
    startDate: row.start_date ?? null,
    dueTime: row.due_time,
    durationMinutes: row.duration_minutes === null ? null : Number(row.duration_minutes),
    repeats: hasRepeat(row.recurrence),
    completedAt: row.completed_at,
    updatedAt: row.updated_at ?? null,
    createdAt: row.created_at ?? null,
    createdBy: row.created_by == null ? null : Number(row.created_by),
    creator: !row.creator_name || !row.created_by
      ? null
      : { id: Number(row.created_by), name: row.creator_name, initials: row.creator_initials ?? '' },
    parentTaskId: row.parent_task_id === null ? null : Number(row.parent_task_id),
    spaceId: Number(row.space_id),
    spaceName: row.space_name,
    workspaceName: row.workspace_name,
    pending: pending.has(`${Number(row.tenant_id)}:${Number(row.id)}`),
    // ⚠️ THE SIGN IS THE WHOLE TEST. A create mints `-seq`, which can never
    // collide with a server id, so a row the server has never heard of is
    // legible at a glance — see `apply.ts`.
    local: Number(row.id) < 0,
    done,
    // ⚠️ A COMPLETED TASK IS NEVER LATE. It is finished; saying otherwise puts
    // a red date on work somebody has already done, which is the one thing a
    // triage list must not do.
    late: !done && isLate(row.due_date, today),
    labels: [],
    assignedTo: row.assigned_to === null ? null : Number(row.assigned_to),
    // ⚠️ FALSY RATHER THAN `=== null`, BECAUSE A QUERY MAY NOT HAVE JOINED THE
    // DIRECTORY AT ALL. `CardRow` names these columns, and a caller building a
    // row by hand — or a SELECT written before this join existed — leaves them
    // `undefined`, which `=== null` reads as "a name is there" and puts
    // `undefined` on screen.
    assignee: !row.assignee_name || !row.assigned_to
      ? null
      : {
        id: Number(row.assigned_to),
        name: row.assignee_name,
        initials: row.assignee_initials ?? '',
        avatar: row.assignee_avatar ?? null,
      },
    blockedCount: 0,
    blockedTooltip: '',
    openSubtasks: 0,
    clientToken: row.client_token ?? null,
    when: whenChip(
      {
        due_date: row.due_date,
        due_time: row.due_time,
        duration_minutes: row.duration_minutes === null ? null : Number(row.duration_minutes),
        reminder_offset_minutes: null,
      },
      today,
      clock
    ),
  };
}

/**
 * Cards from rows a caller already has.
 *
 * ⚠️ THE SECOND CLIENT'S DOOR INTO THIS FILE. `cardsWhere()` below is this plus
 * a SQLite query, and the query is the only half that needs the phone. The web
 * selects the same columns out of Postgres — they agree by construction,
 * because the phone's `tasks` table was built from what `TaskSyncFeed` sends —
 * and reaches the product's card rules through here. See
 * piju:dev-docs/2026-09-05-pijuapp-react-frontend.md §16.
 *
 * ⚠️ `pending` DEFAULTS TO EMPTY, AND THAT IS THE RIGHT ANSWER RATHER THAN A
 * STUB. The marker means "this device holds a write the server has not seen",
 * which is the phone's offline queue. A client whose writes were acknowledged
 * before the page rendered has none, and saying so is not the same as not
 * knowing.
 */
export function cardsFrom(
  rows: CardRow[],
  today: string,
  pending: Set<string> = new Set(),
  labels: LabelLinkRow[] = [],
  blocked: BlockedLinkRow[] = [],
  clock: '24h' | '12h' = '24h'
): Card[] {
  return wearBlocked(
    wearLabels(
      rows.map((row) => toCard(row, today, pending, clock)),
      labels
    ),
    blocked
  );
}

/** Cards matching a clause over `tasks t`, already joined to both names. */
export async function cardsWhere(
  db: Db,
  where: string,
  params: SqlValue[],
  today: string,
  pending: Set<string>,
  clock: '24h' | '12h' = '24h'
): Promise<Card[]> {
  const rows = await db.all<CardRow>(`${SELECT} where ${where}`, params);
  const cards = rows.map((row) => toCard(row, today, pending, clock));
  const labelled = await withLabels(db, cards);

  return withOpenSubtasks(db, await withBlocked(db, labelled));
}

/**
 * Fill in what each card is labelled with.
 *
 * ⚠️ ONE QUERY FOR THE WHOLE LIST, NOT ONE PER CARD. A list is up to a few
 * hundred rows and every one of them would otherwise be a round trip to SQLite
 * on the phone's JS thread — the same mistake `applyPull` was making with its
 * one-statement-per-row inserts, and just as invisible against a two-row
 * fixture.
 *
 * ⚠️ AND THE PAIR IS THE KEY, NEVER THE TASK ID. Two workspaces are two id
 * spaces; a bare id would hang one workspace's chips on another's card.
 */
export async function withLabels(db: Db, cards: Card[]): Promise<Card[]> {
  if (cards.length === 0) {
    return cards;
  }

  const rows = await db.all<LabelLinkRow>(
    `select l.tenant_id, l.task_id, b.id, b.name, b.color
       from label_links l
       join labels b on b.tenant_id = l.tenant_id and b.id = l.label_id
      order by b.name, b.id`
  );

  return wearLabels(cards, rows);
}

/** One row of "this task wears this label", however it was fetched. */
export interface LabelLinkRow {
  tenant_id: number;
  task_id: number;
  id: number;
  name: string;
  color: string | null;
}

/**
 * Hang each label on the card that wears it.
 *
 * ⚠️ PURE, SO THE WEB CAN CALL IT TOO. `withLabels()` above is this plus one
 * SQLite query, and the query is the only half that needs the phone's local
 * store — the web already has these rows, from Postgres, in an Inertia prop.
 * Splitting the shaping out is what makes the view-model layer genuinely
 * shared rather than shared in principle. See
 * piju:dev-docs/2026-09-05-pijuapp-react-frontend.md §16.
 */
export function wearLabels(cards: Card[], rows: LabelLinkRow[]): Card[] {
  const worn = new Map<string, CardLabel[]>();

  for (const row of rows) {
    const key = `${Number(row.tenant_id)}:${Number(row.task_id)}`;

    worn.set(key, [...(worn.get(key) ?? []), { id: Number(row.id), name: row.name, color: row.color }]);
  }

  return cards.map((card) => ({ ...card, labels: worn.get(`${card.tenantId}:${card.id}`) ?? [] }));
}

export function blockedTooltip(count: number): string {
  if (count <= 0) return '';
  return count === 1
    ? 'Waiting for 1 unfinished task'
    : `Waiting for ${count} unfinished tasks`;
}

export interface BlockedLinkRow {
  tenant_id: number;
  blocked_task_id: number;
  count: number;
}

export function wearBlocked(cards: Card[], rows: BlockedLinkRow[]): Card[] {
  const counts = new Map<string, number>();

  for (const row of rows) {
    counts.set(`${Number(row.tenant_id)}:${Number(row.blocked_task_id)}`, Number(row.count));
  }

  return cards.map((card) => {
    const count = counts.get(`${card.tenantId}:${card.id}`) ?? 0;
    return {
      ...card,
      blockedCount: count,
      blockedTooltip: blockedTooltip(count),
    };
  });
}

export async function withBlocked(db: Db, cards: Card[]): Promise<Card[]> {
  if (cards.length === 0) {
    return cards;
  }

  const rows = await db.all<BlockedLinkRow>(
    `select tenant_id, blocked_task_id, count(*) as count
       from dependencies
      where blocker_open = 1
      group by tenant_id, blocked_task_id`
  );

  return wearBlocked(cards, rows);
}

/** SQLite's bound-parameter ceiling is 999; keeps the `in (...)` below it. */
const ID_CHUNK = 400;

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];

  for (let at = 0; at < items.length; at += size) {
    out.push(items.slice(at, at + size));
  }

  return out;
}

/**
 * Fill each card's `openSubtasks` — direct children with `completed_at is
 * null`, unfiltered.
 *
 * ⚠️ SCOPED TO THE LIST'S OWN IDS, NOT A TABLE SCAN. `parent_task_id in
 * (...)` (chunked under SQLite's ~999 bound-parameter ceiling — see
 * `ID_CHUNK`) plus `tenant_id in (...)`; the pair is still matched in JS,
 * never the parent id alone, because two tenants can both parent children
 * under the same id.
 */
export async function withOpenSubtasks(db: Db, cards: Card[]): Promise<Card[]> {
  if (cards.length === 0) {
    return cards;
  }

  const tenantIds = [...new Set(cards.map((card) => card.tenantId))];
  const parentIds = [...new Set(cards.map((card) => card.id))];
  const counts = new Map<string, number>();

  for (const idsChunk of chunk(parentIds, ID_CHUNK)) {
    const rows = await db.all<{ tenant_id: number; parent_task_id: number; count: number }>(
      `select tenant_id, parent_task_id, count(*) as count
         from tasks
        where completed_at is null
          and tenant_id in (${tenantIds.map(() => '?').join(',')})
          and parent_task_id in (${idsChunk.map(() => '?').join(',')})
        group by tenant_id, parent_task_id`,
      [...tenantIds, ...idsChunk]
    );

    for (const row of rows) {
      counts.set(`${Number(row.tenant_id)}:${Number(row.parent_task_id)}`, Number(row.count));
    }
  }

  return cards.map((card) => ({ ...card, openSubtasks: counts.get(`${card.tenantId}:${card.id}`) ?? 0 }));
}

/**
 * `cardsWhere()`'s own `SELECT`, plus `canEdit` as a correlated subquery —
 * editor or above in `space_roles`, on the task's home board OR any board it
 * is linked onto. Every list whose rows offer a write the server can refuse
 * (`assertCanEditTask`) — a drag, a swipe's When/Priority/Move — reads
 * {@link cardsWhereEditable}; the rest read `cardsWhere()` itself and never
 * pay for a column their own screen never asks.
 *
 * ⚠️ THE SAME RULE AS `drawer.ts`'s `taskRoles()` (:314), WRITTEN AS SQL
 * RATHER THAN READ THEN REDUCED IN JS — link them: both read `space_roles`
 * on `t.space_id` OR `select space_id from links where … task_id = t.id`;
 * `taskRoles()` returns every role found and leaves the caller to take the
 * strongest, this filters to `role in ('owner','editor')` directly, which is
 * exactly `ROLE_RANK.editor` and above. A change to either one's board set
 * (home + the links union) belongs in both at once, or the two drift.
 *
 * ⚠️ A CORRELATED SUBQUERY, NOT A SEPARATE ROUND TRIP OVER `links` — it runs
 * once per row inside SQLite's own query plan, and `(tenant_id, task_id,
 * space_id)` being `links`' own primary key means the inner `l.tenant_id = ?
 * and l.task_id = ?` is a SEARCH on that key's prefix, never a table scan —
 * `cardsEditable.test.ts`'s own `EXPLAIN QUERY PLAN` assertion proves it.
 */
/** The exists-subquery half of {@link EDITABLE_SELECT}, shared with {@link openChildIds} so the rule is written once. */
const CAN_EDIT_EXISTS = `exists(
           select 1 from space_roles r
            where r.tenant_id = t.tenant_id
              and r.role in ('owner', 'editor')
              and (r.space_id = t.space_id or r.space_id in (
                select space_id from links l where l.tenant_id = t.tenant_id and l.task_id = t.id
              ))
         )`;

const EDITABLE_SELECT = `select ${CARD_COLUMNS},
         ${CAN_EDIT_EXISTS} as can_edit${CARD_FROM}`;

/**
 * Cards matching a clause, `canEdit` included — see {@link EDITABLE_SELECT}'s
 * own docblock for who calls this and why it is not `cardsWhere()` itself.
 *
 * ⚠️ THE "NEVER SYNCED A ROLE AT ALL" FALLBACK IS ONE STORE-WIDE CHECK, NOT
 * PER TENANT — {@link editableFromRole}'s "cannot say, read as allowed" rule,
 * cheapened: `space_roles` is a handful of rows for the whole device, so one
 * `count(*)` decides every row in this list rather than a second per-tenant
 * pass. A multi-tenant device where one workspace has synced roles and
 * another genuinely never has would read the quiet one as "cannot say" too;
 * accepted here because a phone signed into a roleless tenant alongside a
 * roled one is not a shape this device's own accounts produce today.
 */
export async function cardsWhereEditable(
  db: Db,
  where: string,
  params: SqlValue[],
  today: string,
  pending: Set<string>,
  clock: '24h' | '12h' = '24h'
): Promise<Card[]> {
  const [rows, anyRoles] = await Promise.all([
    db.all<CardRow & { can_edit: number }>(`${EDITABLE_SELECT} where ${where}`, params),
    db.get<{ n: number }>('select count(*) as n from space_roles'),
  ]);

  const rolesSynced = Number(anyRoles?.n ?? 0) > 0;
  const cards = rows.map((row) => ({
    ...toCard(row, today, pending, clock),
    canEdit: rolesSynced ? Number(row.can_edit) === 1 : true,
  }));
  const labelled = await withLabels(db, cards);

  return withOpenSubtasks(db, await withBlocked(db, labelled));
}

/**
 * Ids of a task's open, non-trashed direct children the local actor may
 * EDIT — the toast's "Complete them" reads this before it dares write.
 *
 * ⚠️ SAME RULE AS {@link EDITABLE_SELECT}, SHARED RATHER THAN COPIED — both
 * read {@link CAN_EDIT_EXISTS}, so a change to who may edit a task changes
 * this list too, without a second place to remember.
 */
export async function openChildIds(db: Db, tenantId: number, taskId: number): Promise<number[]> {
  const [rows, anyRoles] = await Promise.all([
    db.all<{ id: number; can_edit: number }>(
      `select t.id, ${CAN_EDIT_EXISTS} as can_edit
         from tasks t
        where t.tenant_id = ? and t.parent_task_id = ? and t.completed_at is null`,
      [tenantId, taskId]
    ),
    db.get<{ n: number }>('select count(*) as n from space_roles'),
  ]);

  const rolesSynced = Number(anyRoles?.n ?? 0) > 0;

  return rows
    .filter((row) => (rolesSynced ? Number(row.can_edit) === 1 : true))
    .map((row) => Number(row.id));
}

/**
 * Which of these tasks the local actor may edit — {@link CAN_EDIT_EXISTS} for a
 * space page's rows (the drag and Move up/down gate), every one of them when
 * `space_roles` was never sent ({@link cardsWhereEditable}'s rule).
 */
export async function editableIds(db: Db, tenantId: number, ids: readonly number[]): Promise<Set<number>> {
  if (ids.length === 0) return new Set();

  const [rows, anyRoles] = await Promise.all([
    db.all<{ id: number; can_edit: number }>(
      `select t.id, ${CAN_EDIT_EXISTS} as can_edit from tasks t where t.tenant_id = ? and t.id in (${ids.map(() => '?').join(',')})`,
      [tenantId, ...ids]
    ),
    db.get<{ n: number }>('select count(*) as n from space_roles'),
  ]);
  const rolesSynced = Number(anyRoles?.n ?? 0) > 0;

  return new Set(rows.filter((row) => !rolesSynced || Number(row.can_edit) === 1).map((row) => Number(row.id)));
}

/**
 * The order a list of cards is read in.
 *
 * ⚠️ A DAY, THEN A TIME, THEN URGENCY, THEN THE TITLE — and a task with no time
 * sorts after one that has a time on the same day rather than before it.
 * SQLite and Postgres disagree about where NULL goes in an ORDER BY, which is
 * why this is decided here in JavaScript rather than in the query: the rule the
 * reader sees must not depend on which database drew the screen.
 */
export function byWhen(a: Card, b: Card): number {
  const day = (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31');

  if (day !== 0) {
    return day;
  }

  const time = (a.dueTime ?? '99:99').localeCompare(b.dueTime ?? '99:99');

  if (time !== 0) {
    return time;
  }

  const urgency = (PRIORITY_ORDER[b.priority] ?? 1) - (PRIORITY_ORDER[a.priority] ?? 1);

  return urgency !== 0 ? urgency : a.title.localeCompare(b.title);
}
