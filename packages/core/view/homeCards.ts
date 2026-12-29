/**
 * Home's files, mentions and approvals cards, projected from what this device
 * already holds — the phone's own answers to `HomeScreen::filesCard()`,
 * `HomeScreen::mentionsCard()` and `HomeScreen::approvalsCard()`.
 *
 * ⚠️ APPROVALS IS THE ONLY ONE OF THE THREE WHOSE SOURCE IS THE SERVER'S OWN.
 * `OverviewDigest::approvals()` reads `tasks` columns the sync feed already
 * sends, so {@link homeApprovals} is that query on this device's copy of the
 * same rows — see its own note. Files is the same for attachments; mentions
 * is not, and says so below.
 *
 * ⚠️ MENTIONS IS A DIFFERENT SOURCE, NOT A DIFFERENT VOCABULARY.
 * `HomeScreen::mentionsCard()` reads `OverviewDigest::mentions()`, which is a
 * server-side notification log (`alerts` rows of type `mentioned`/
 * `note_mentioned`) — nothing syncs that table to this device. What DOES
 * sync is the comment text itself, and the product's one way of writing a
 * mention into it is the `<@id>` token `packages/core/prose/parse.ts` already
 * parses and `apps/mobile/src/ui/mentions.ts` already resolves for display.
 * `homeMentions()` below scans that instead — the same vocabulary, a
 * narrower source. It also mirrors `OverviewDigest::snippetsFor()`'s own
 * two-step algorithm almost exactly: a `LIKE '%<@id>%'` prefilter that is
 * only ever allowed to over-match, and the real parser (never the LIKE) that
 * decides; one row per task, newest mention wins, first seen while walking
 * newest-first. That is not a coincidence — it is the server checked against
 * for this file.
 *
 * ⚠️ EVERY WEB FACT THIS DEVICE CANNOT ANSWER IS LEFT FOR THE CALLER TO SAY
 * SO, NOT GUESSED. `HomeFile`/`HomeMention` below carry only what this store
 * actually has; see the mobile adapter that turns them into
 * `HomeFileRowShape`/`HomeEventRowShape` for the exact list of web fields
 * with no local answer (an uploader's name, a per-task edit permission, an
 * hour-precision "3 hours ago") and what each one is set to instead.
 *
 * ⚠️ NO REACT, NO PLATFORM IMPORT — a plain function over an injected `Db`,
 * like every other file in this directory.
 */

import type { Db, SqlValue } from '../store/db';
import { addDays, weekStart } from '../when/day';
import { APPROVAL, cardsWhereEditable, pendingKeys, type Card } from './cards';
import { storedHomeLatest, storedMe } from '../store/store';
import { mineWhere } from './mine';
import { parse, plain, type Block, type Inline } from '../prose';

/** `OverviewDigest::EVENTS` — the fetch cap of a card of things that HAPPENED. Files and mentions. */
export const HOME_CARD_LIMIT = 5;

/**
 * `OverviewDigest::ROWS` — the fetch cap of a card of WORK, which is a
 * different number.
 *
 * ⚠️ SIX, AND IT IS NOT {@link HOME_CARD_LIMIT}. The server keeps two caps and
 * `approvals()` takes this one (`app/Services/OverviewDigest.php:71,417`); a
 * reader with six approvals saw six on the web and five here, with nothing on
 * the screen saying a row had been dropped. A cap a client invents for itself
 * is a cap nobody can see.
 */
export const HOME_APPROVAL_LIMIT = 6;

/**
 * How many comment bodies {@link homeMentions} may read on its way to those
 * five tasks.
 *
 * ⚠️ A WINDOW, NOT THE CARD'S OWN CAP, AND IT CANNOT BE THE CARD'S OWN CAP.
 * SQLite does not decide which rows win here — the parser does, after a LIKE
 * that is only ever allowed to over-match — and the walk below also drops
 * every row but the newest per task. So the query has to read past its own
 * five. What it may not do is what it did until this bound: read EVERY comment
 * body in every workspace this device holds, on every `app.revision`, because
 * the `hits.length` break happens in JavaScript long after the rows have been
 * materialised. `homeFiles()` above and `searchFiles()` both bound their own
 * fetch in SQL; this is the same fence.
 *
 * ⚠️ AND IT IS A CEILING WITH A KNOWN EDGE: a reader with more than 100
 * comments naming them, newer than a fifth task's newest mention, loses that
 * fifth row. The upgrade is a mention index written at apply time, not a wider
 * scan — and this device's own mention cursor already limits the card further
 * than the number ever will.
 */
export const MENTION_SCAN_LIMIT = HOME_CARD_LIMIT * 20;

/** `Str::limit(…, 90)` — `HomeScreen::eventRows()`'s own mention-snippet length. */
const SNIPPET_CHARS = 90;

/**
 * A task still visible through its own board or a linked one — the same
 * clause `searchFiles()` in `searchContent.ts` scopes attachments with, kept
 * here rather than shared because it reads as `t`/`a`/`c` differently in
 * each caller's own query.
 *
 * ⚠️ EXPORTED FOR `view/mine.ts`, WHICH IS THE FOURTH LIST THAT NEEDS IT AND
 * WROTE A BARE `assigned_to = ?` INSTEAD. An assignment outlives the
 * membership that allowed it: after `tombstones.space` the store drops the
 * board and its links and keeps the task, and every list that names the
 * reader's work has to stop drawing it. One clause, four callers.
 */
export function visibleTaskClause(alias: string): string {
  return `(
    exists (select 1 from spaces home where home.tenant_id = ${alias}.tenant_id and home.id = ${alias}.space_id)
    or exists (
      select 1 from links visible
        join spaces board on board.tenant_id = visible.tenant_id and board.id = visible.space_id
       where visible.tenant_id = ${alias}.tenant_id and visible.task_id = ${alias}.id
    )
  )`;
}

async function cardsForTasks(
  db: Db, today: string, keys: readonly { tenant_id: number; task_id: number }[], visibleOnly = false,
  /** `24h`/`12h` (plan D9) — defaults to `24h`, which reproduces every existing caller's output unchanged. */
  clock: '24h' | '12h' = '24h'
): Promise<Map<string, Card>> {
  if (keys.length === 0) {
    return new Map();
  }

  const pending = await pendingKeys(db);
  const cards = await cardsWhereEditable(
    db,
    `(${keys.map(() => '(t.tenant_id = ? and t.id = ?)').join(' or ')})${visibleOnly ? ` and ${visibleTaskClause('t')}` : ''}`,
    keys.flatMap((key) => [key.tenant_id, key.task_id]),
    today,
    pending,
    clock
  );

  return new Map(cards.map((card) => [`${card.tenantId}:${card.id}`, card]));
}

export interface HomeFile {
  id: number;
  name: string;
  sizeBytes: number;
  createdAt: string | null;
  task: Card;
}

export interface HomeFilesCard {
  files: HomeFile[];
}

/**
 * The most recently attached files this device has synced, newest first —
 * the local twin of `HomeScreen::filesCard()`'s `rows`.
 *
 * ⚠️ NOT DEDUPED BY TASK, MATCHING THE SERVER. `Attachment::visibleTo()`
 * caps at {@link HOME_CARD_LIMIT} ATTACHMENTS, so two files on the same task
 * can both appear; only mentions are one-row-per-task, because only its row
 * shape is keyed by `taskId` rather than by its own id.
 */
export async function homeFiles(
  db: Db, today: string, limit = HOME_CARD_LIMIT, tenantId: number | null = null, clock: '24h' | '12h' = '24h'
): Promise<HomeFilesCard> {
  const rows = await db.all<{
    tenant_id: number; id: number; task_id: number; name: string;
    mime_type: string | null; size_bytes: number; created_at: string | null;
  }>(
    `select a.tenant_id, a.id, a.task_id,
            coalesce(nullif(a.original_name, ''), a.filename) as name,
            a.mime_type, a.size_bytes, a.created_at
       from attachments a
       join tasks t on t.tenant_id = a.tenant_id and t.id = a.task_id
      where ${visibleTaskClause('t')}${tenantId === null ? '' : ' and a.tenant_id = ?'}
      order by a.created_at is null, a.created_at desc, a.tenant_id desc, a.id desc
      limit ?`,
    [...(tenantId === null ? [] : [tenantId]), limit]
  );

  const byTask = await cardsForTasks(db, today, rows.map((row) => ({ tenant_id: Number(row.tenant_id), task_id: Number(row.task_id) })), false, clock);

  const files: HomeFile[] = [];

  for (const row of rows) {
    const task = byTask.get(`${Number(row.tenant_id)}:${Number(row.task_id)}`);

    // The task was deleted locally (no sync tombstone yet) or its only board
    // is gone — the same "orphaned parent" case `searchFiles()` excludes.
    if (!task) {
      continue;
    }

    files.push({
      id: Number(row.id), name: row.name, sizeBytes: Number(row.size_bytes),
      createdAt: row.created_at, task,
    });
  }

  return { files };
}

/** Whichever inline node names `userId`, anywhere in the tree — `apps/mobile/src/ui/mentions.ts`'s own `kind === 'mention'` check, walked rather than rewritten. */
function inlineNamesUser(nodes: Inline[], userId: number): boolean {
  return nodes.some((node) => {
    if (node.kind === 'mention') {
      return node.userId === userId;
    }

    return 'children' in node && inlineNamesUser(node.children, userId);
  });
}

/** Same traversal shape as `apps/mobile/src/ui/mentions.ts`'s `resolveMentions()`, answering a boolean instead of rewriting the tree. */
function blocksNameUser(blocks: Block[], userId: number): boolean {
  return blocks.some((block) => {
    switch (block.kind) {
      case 'paragraph':
      case 'heading':
        return inlineNamesUser(block.children, userId);
      case 'quote':
        return blocksNameUser(block.children, userId);
      case 'list':
        return block.items.some((item) => blocksNameUser(item.children, userId));
      case 'table':
        return block.head.some((cell) => inlineNamesUser(cell, userId))
          || block.rows.some((row) => row.some((cell) => inlineNamesUser(cell, userId)));
      default:
        return false;
    }
  });
}

/** `TaskMentions::plain()` + `Str::limit(…, 90)` — `HomeScreen::eventRows()`'s own pair, over the shared parser's `plain()`. */
function snippetOf(body: string, name: (id: number) => string): string {
  const flat = plain(body, name).replace(/\s+/g, ' ').trim();

  return flat.length > SNIPPET_CHARS ? `${flat.slice(0, SNIPPET_CHARS).trimEnd()}…` : flat;
}

export interface HomeMention {
  card: Card;
  /** The newest comment on this task naming the reader, plain text, `Str::limit(90)`. */
  snippet: string;
  /** When that comment was written — `null` when the sync feed sent no instant for it. */
  commentedAt: string | null;
}

export interface HomeMentionsCard {
  mentions: HomeMention[];
}

/**
 * Comments naming the signed-in reader, one row per task (the newest
 * mention on it), newest task first — the local twin of
 * `HomeScreen::mentionsCard()`'s `rows`, from a different source; see this
 * file's own docblock.
 *
 * ⚠️ `null`, NEVER `{ mentions: [] }`, WHEN THE DEVICE DOES NOT YET KNOW WHO
 * IT IS. `storedMe()` answers null before the first directory
 * reconciliation — there is no reader id to look for yet, so nothing can
 * honestly be called a mention of them, and that is a DIFFERENT fact from
 * "reconciled, and there are none". Collapsing the two into the same empty
 * array is exactly the fabricated-empty-list this projection must not draw;
 * `null` lets the container tell them apart the same way `useView`'s own
 * `null` already means "not yet known" everywhere else on this screen, and
 * leave the whole card off the page rather than claim "no mentions" for a
 * reader this device has not identified yet.
 */
export async function homeMentions(
  db: Db, today: string, limit = HOME_CARD_LIMIT, tenantId: number | null = null, clock: '24h' | '12h' = '24h'
): Promise<HomeMentionsCard | null> {
  const me = await storedMe(db);

  if (!me) {
    return null;
  }

  const rows = await db.all<{ tenant_id: number; id: number; task_id: number; body: string; created_at: string | null }>(
    `select c.tenant_id, c.id, c.task_id, c.body, c.created_at
       from comments c
       join tasks t on t.tenant_id = c.tenant_id and t.id = c.task_id
      where ${visibleTaskClause('t')} and coalesce(c.personal, 0) = 0 and c.body like ?${tenantId === null ? '' : ' and c.tenant_id = ?'}
      order by c.created_at is null, c.created_at desc, c.tenant_id desc, c.id desc
      limit ?`,
    [`%<@${me.id}>%`, ...(tenantId === null ? [] : [tenantId]), Math.max(limit, MENTION_SCAN_LIMIT)]
  );

  const seen = new Set<string>();
  const hits: { tenant_id: number; task_id: number; body: string; created_at: string | null }[] = [];

  for (const row of rows) {
    if (hits.length >= limit) {
      break;
    }

    // The LIKE only had to over-match; the parser decides, exactly as
    // `OverviewDigest::snippetsFor()` reasons about its own identical pair.
    if (!blocksNameUser(parse(row.body), me.id)) {
      continue;
    }

    const key = `${Number(row.tenant_id)}:${Number(row.task_id)}`;

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    hits.push({ tenant_id: Number(row.tenant_id), task_id: Number(row.task_id), body: row.body, created_at: row.created_at });
  }

  const byTask = await cardsForTasks(db, today, hits, false, clock);
  const mentions: HomeMention[] = [];
  // The drawer's own spelling (`Prose`): the mentioned person's name, "@person" only for nobody this device knows.
  const names = new Map((await db.all<{ id: number; name: string }>('select distinct id, name from people')).map((one) => [Number(one.id), one.name]));
  names.set(me.id, me.name);
  const name = (id: number) => `@${names.get(id) || 'person'}`;

  for (const hit of hits) {
    const task = byTask.get(`${hit.tenant_id}:${hit.task_id}`);

    if (!task) {
      continue;
    }

    mentions.push({ card: task, snippet: snippetOf(hit.body, name), commentedAt: hit.created_at });
  }

  return { mentions };
}

// ── approvals ─────────────────────────────────────────────────────────────

export interface HomeApprovalsCard {
  approvals: Card[];
  /**
   * Whether these are the reader's OWN approvals.
   *
   * ⚠️ `false` MEANS THE HEADING MAY NOT SAY "YOURS". This device has no
   * stored identity, so the rows below are every open approval it can see —
   * the same unfiltered set `home()`'s `waiting` has always answered with, and
   * drawing them under "waiting on your approval" is the false heading this
   * card exists to replace.
   */
  mine: boolean;
}

/**
 * Approvals waiting on the signed-in reader — the local twin of
 * `HomeScreen::approvalsCard()`'s rows, from `OverviewDigest::approvals()`
 * (`app/Services/OverviewDigest.php:417`).
 *
 * ⚠️ EVERY COLUMN IT NEEDS IS ALREADY IN THE FEED, which is why this card
 * crosses and mentions had to change source: `assigned_to`, `completed_at`,
 * `type` and `due_date` are all in `TaskSyncFeed::taskRow()`. The server's
 * four clauses are the four here, and its order — undated LAST (`due_date IS
 * NULL` sorts as 1), then the date, then the id — is the order here.
 *
 * ⚠️ `tenant_id` IS A FOURTH SORT KEY THE SERVER HAS NO NEED OF. One
 * workspace is one id space there; this device holds several at once, so two
 * approvals can both be task 5 on the same date and `order by … id` alone
 * would leave their order to SQLite. The server's three keys are kept ahead
 * of it, so a single-workspace reader sees exactly the server's order.
 *
 * ⚠️ THE LIMIT IS IN THE QUERY, never applied to a loaded set — the same
 * sentence `OverviewDigest::blocked()` writes about itself, and what
 * `homeFiles()` above already does. The hydration that follows is
 * `cardsForTasks()`, so labels, the pending marker and the assignee arrive
 * through `cards.ts` like every other list's.
 *
 * ⚠️ WITHOUT A STORED IDENTITY IT WIDENS RATHER THAN REFUSES — the one place
 * this card does NOT follow `homeMentions()`. A mention of nobody is not a
 * thing that exists, so that projection can only answer `null`; an approval
 * exists whoever it is for, and the reader can act on it from the row either
 * way. Answering `null` here lost every one of them on a server with no
 * `/api/v1/people` (`sync()` swallows that endpoint's failure, so the identity
 * never lands and the state is permanent, not momentary). So the filter comes
 * off, {@link HomeApprovalsCard.mine} says so, and the caller heads the list
 * with a sentence that does not claim these are the reader's.
 */
export async function homeApprovals(
  db: Db, today: string, limit: number | null = HOME_APPROVAL_LIMIT, tenantId: number | null = null,
  clock: '24h' | '12h' = '24h'
): Promise<HomeApprovalsCard> {
  const me = await storedMe(db);

  const rows = await db.all<{ tenant_id: number; id: number }>(
    `select t.tenant_id, t.id
       from tasks t
      where ${me ? 't.assigned_to = ? and ' : ''}t.completed_at is null and t.type = ?
        and ${visibleTaskClause('t')}${tenantId === null ? '' : ' and t.tenant_id = ?'}
      order by t.due_date is null, t.due_date, t.id, t.tenant_id
      ${limit === null ? '' : 'limit ?'}`,
    [...(me ? [me.id] : []), APPROVAL, ...(tenantId === null ? [] : [tenantId]), ...(limit === null ? [] : [limit])]
  );

  const byTask = await cardsForTasks(
    db,
    today,
    rows.map((row) => ({ tenant_id: Number(row.tenant_id), task_id: Number(row.id) })),
    false,
    clock
  );

  const approvals: Card[] = [];

  for (const row of rows) {
    const card = byTask.get(`${Number(row.tenant_id)}:${Number(row.id)}`);

    // Only a task whose board went while the row stayed — `cardsWhere()`
    // reads the same `tasks` table this query did, so it cannot miss one.
    if (card) {
      approvals.push(card);
    }
  }

  return { approvals, mine: me !== null };
}

// ── the reader's own open work: blocked, the shift's backlog, done this week ──

/**
 * `OverviewDigest::mineOpen()` as SQL over alias `t`: ASSIGNED to the reader
 * (`mineWhere(me, 'assigned')`, visibility included — never My tasks' personal
 * half, which the web's Home does not read), unfinished, not an approval.
 * No stored identity answers nothing.
 */
function mineOpenWhere(meId: number | null, tenantId: number | null, today: string): { sql: string; params: SqlValue[] } {
  const mine = mineWhere(meId, 'assigned', today);
  return {
    sql: `${mine.sql} and t.completed_at is null and t.type <> ?${tenantId === null ? '' : ' and t.tenant_id = ?'}`,
    params: [...mine.params, APPROVAL, ...(tenantId === null ? [] : [tenantId])],
  };
}

/** `OverviewDigest::whereBlocked()` — an OPEN blocker; the feed's `blocker_open` already folds in finished and deleted. */
const BLOCKED = `exists (
  select 1 from dependencies d
   where d.tenant_id = t.tenant_id and d.blocked_task_id = t.id and d.blocker_open = 1
)`;

/**
 * The reader's work waiting on somebody else's — the local twin of
 * `OverviewDigest::blocked()` (`app/Services/OverviewDigest.php:454`).
 *
 * ⚠️ ORDER AND CAP ARE THE SERVER'S: undated last, then the date, then the id
 * (`tenant_id` after it, {@link homeApprovals}' fourth key), {@link
 * HOME_APPROVAL_LIMIT} rows. Each card's `blockedCount` is the open-blocker
 * count the server sets as `blocked_by_count`.
 */
export async function homeBlocked(
  db: Db, today: string, limit: number = HOME_APPROVAL_LIMIT, tenantId: number | null = null,
  clock: '24h' | '12h' = '24h'
): Promise<Card[]> {
  const me = await storedMe(db);
  const mine = mineOpenWhere(me?.id ?? null, tenantId, today);
  const rows = await db.all<{ tenant_id: number; id: number }>(
    `select t.tenant_id, t.id from tasks t
      where ${mine.sql} and ${BLOCKED}
      order by t.due_date is null, t.due_date, t.id, t.tenant_id
      limit ?`,
    [...mine.params, limit]
  );
  const byTask = await cardsForTasks(db, today, rows.map((row) => ({ tenant_id: Number(row.tenant_id), task_id: Number(row.id) })), false, clock);

  return rows
    .map((row) => byTask.get(`${Number(row.tenant_id)}:${Number(row.id)}`))
    .filter((card): card is Card => card !== undefined);
}

/**
 * Every overdue task of the reader's, oldest first — `OverviewDigest::
 * overdueDates()`, which the shift dialog previews and moves.
 *
 * ⚠️ UNCAPPED, STRICTLY BEFORE TODAY, AND THE BLOCKED ONES ARE IN — the
 * server's three rules, pinned by its own three tests and by this file's.
 */
export async function homeOverdueDates(
  db: Db, today: string, tenantId: number | null = null
): Promise<{ tenantId: number; id: number; dueDate: string }[]> {
  const me = await storedMe(db);
  const mine = mineOpenWhere(me?.id ?? null, tenantId, today);
  const rows = await db.all<{ tenant_id: number; id: number; due_date: string }>(
    `select t.tenant_id, t.id, t.due_date from tasks t
      where ${mine.sql} and t.due_date is not null and t.due_date < ?
      order by t.due_date, t.id, t.tenant_id`,
    [...mine.params, today]
  );

  return rows.map((row) => ({ tenantId: Number(row.tenant_id), id: Number(row.id), dueDate: row.due_date }));
}

/**
 * What the reader closed since their own Monday — `OverviewDigest::
 * doneThisWeek()`: assigned to them, any kind, finished on or after Monday
 * midnight on THIS device's clock.
 *
 * ⚠️ COMPARED AS INSTANTS, NEVER AS STRINGS. `completed_at` is the server's
 * `timestamptz` or a locally written ISO stamp — two spellings of one instant,
 * which a string compare against a local midnight would misorder by the
 * offset. The SQL half only narrows to a day either side.
 */
export async function homeDoneThisWeek(db: Db, today: string, tenantId: number | null = null): Promise<number> {
  const me = await storedMe(db);
  // Finished work counts whether or not its owner still holds it back (`OverviewDigest::doneThisWeek()` ignores flags).
  const mine = mineWhere(me?.id ?? null, 'assigned', today, 'show');
  const monday = weekStart(today);
  const [year, month, day] = monday.split('-').map(Number);
  const from = new Date(year, month - 1, day).getTime();
  const rows = await db.all<{ completed_at: string }>(
    `select t.completed_at from tasks t
      where ${mine.sql} and t.completed_at is not null and t.completed_at >= ?${tenantId === null ? '' : ' and t.tenant_id = ?'}`,
    [...mine.params, addDays(monday, -1), ...(tenantId === null ? [] : [tenantId])]
  );

  return rows.filter((row) => Date.parse(row.completed_at) >= from).length;
}

// ── notes ────────────────────────────────────────────────────────────────

export interface HomeNote {
  folderName?: string | null;
  tenantId: number;
  id: number;
  spaceId: number;
  title: string;
  pinned: boolean;
  spaceName: string | null;
  updatedAt: string | null;
}

export interface HomeNotesCard {
  latest: HomeNote[];
  pinned: HomeNote[];
}

/**
 * The notes card's two lists — `OverviewDigest::notes()` (latest EDITED
 * first, a pin holds no place) and `pinnedNotes()` (ordered by the pin), each
 * capped at {@link HOME_CARD_LIMIT}. A note is visible exactly when its board
 * is, so the join to `spaces` is the whole access check, as on the server.
 */
export async function homeNotes(db: Db, limit = HOME_CARD_LIMIT, tenantId: number | null = null): Promise<HomeNotesCard> {
  const read = (where: string, order: string) => db.all<{
    tenant_id: number; id: number; space_id: number; title: string; pinned_at: string | null; updated_at: string | null; space_name: string; folder_name: string | null;
  }>(
    `select n.tenant_id, n.id, n.space_id, n.title, n.pinned_at, n.updated_at, s.name as space_name, f.name as folder_name
       from notes n
       join spaces s on s.tenant_id = n.tenant_id and s.id = n.space_id
       left join note_folders f on f.tenant_id = n.tenant_id and f.space_id = n.space_id and f.id = n.folder_id
      where ${where}${tenantId === null ? '' : ' and n.tenant_id = ?'}
      order by ${order}, n.id desc, n.tenant_id desc
      limit ?`,
    [...(tenantId === null ? [] : [tenantId]), limit]
  ).then((rows) => rows.map((row): HomeNote => ({
    tenantId: Number(row.tenant_id), id: Number(row.id), spaceId: Number(row.space_id), title: row.title,
    pinned: row.pinned_at !== null, spaceName: row.space_name, folderName: row.folder_name, updatedAt: row.updated_at,
  })));
  const [latest, pinned] = await Promise.all([
    read('1 = 1', 'n.updated_at is null, n.updated_at desc'),
    read('n.pinned_at is not null', 'n.pinned_at desc'),
  ]);

  return { latest, pinned };
}

/** Parent titles for sub-task rows — `taskRows()`' "Sub-task of X", one query for the list. */
export async function parentTitles(db: Db, cards: readonly Card[]): Promise<Map<string, string>> {
  const keys = cards.filter((card) => card.parentTaskId !== null);

  if (keys.length === 0) {
    return new Map();
  }

  const rows = await db.all<{ tenant_id: number; id: number; title: string }>(
    `select tenant_id, id, title from tasks where ${keys.map(() => '(tenant_id = ? and id = ?)').join(' or ')}`,
    keys.flatMap((card) => [card.tenantId, card.parentTaskId as number])
  );

  return new Map(rows.map((row) => [`${Number(row.tenant_id)}:${Number(row.id)}`, row.title]));
}

// ── "Latest tasks": assigned to you / added by you ───────────────────────

/** One row of either list: the task as it is NOW, the board named, and when it happened. */
export interface HomeLatestRow {
  card: Card;
  spaceName: string;
  at: string | null;
}

/**
 * "Assigned to you" — `OverviewDigest::assignedRecently()` itself, synced as
 * `home_latest` (it reads `alerts`, which never reaches a device), in the
 * server's order and cap. The task is read locally, so the title and the done
 * tick are what the task is now — as the web's join reads them — and a task
 * this device no longer sees (`Task::visibleTo()`) drops out.
 */
export async function homeAssigned(
  db: Db, today: string, tenantId: number | null = null, clock: '24h' | '12h' = '24h'
): Promise<HomeLatestRow[]> {
  const rows = (await storedHomeLatest(db)).assigned.filter((row) => tenantId === null || row.tenant_id === tenantId);
  const byTask = await cardsForTasks(db, today, rows, true, clock);

  return rows.flatMap((row) => {
    const card = byTask.get(`${row.tenant_id}:${row.task_id}`);

    return card ? [{ card, spaceName: row.space_name, at: row.at }] : [];
  });
}

/**
 * "Added by you" — `OverviewDigest::createdRecently()` on this device's rows:
 * `created_by` the reader, visible, not a series' live occurrence (a stored
 * `recurrence` is exactly `recurrences.task_id`), not on a demo board
 * (`home_latest.demo_spaces`), newest first with an undated row LAST, then the
 * id; done tasks kept. The board is named only when this device holds it —
 * the server's own "the join carries the check".
 */
export async function homeCreated(
  db: Db, today: string, limit = HOME_CARD_LIMIT, tenantId: number | null = null, clock: '24h' | '12h' = '24h'
): Promise<HomeLatestRow[]> {
  const me = await storedMe(db);

  if (!me) {
    return [];
  }

  const demo = (await storedHomeLatest(db)).demo_spaces;
  const rows = await db.all<{ tenant_id: number; id: number; space_name: string | null; created_at: string | null }>(
    `select t.tenant_id, t.id, s.name as space_name, t.created_at
       from tasks t
       left join spaces s on s.tenant_id = t.tenant_id and s.id = t.space_id
      where t.created_by = ? and t.recurrence is null and ${visibleTaskClause('t')}
        ${demo.length > 0 ? `and t.space_id not in (${demo.map(() => '?').join(',')})` : ''}
        ${tenantId === null ? '' : 'and t.tenant_id = ?'}
      order by t.created_at is null, t.created_at desc, t.id desc, t.tenant_id desc
      limit ?`,
    [me.id, ...demo, ...(tenantId === null ? [] : [tenantId]), limit]
  );
  const byTask = await cardsForTasks(db, today, rows.map((row) => ({ tenant_id: Number(row.tenant_id), task_id: Number(row.id) })), false, clock);

  return rows.flatMap((row) => {
    const card = byTask.get(`${Number(row.tenant_id)}:${Number(row.id)}`);

    return card ? [{ card, spaceName: row.space_name ?? '', at: row.created_at }] : [];
  });
}

// ── space cards ───────────────────────────────────────────────────────────

/** `spaceOverviews()`' `$members` — how many people are named before "and N others". */
export const HOME_SPACE_MEMBERS = 4;

export interface HomeSpaceOverview {
  slot: number;
  tenantId: number;
  spaceId: number;
  name: string;
  /** `SpaceGlyph::of()`. */
  face: { kind: 'image' | 'emoji' | 'class'; class: string; emoji: string | null; url: string | null };
  open: number;
  late: number;
  soon: number;
  doneWeek: number;
  unassigned: number;
  /** Ranked by open count, then id — `spaceLoad()`'s window. */
  members: { id: number; name: string; open: number }[];
  /** People past {@link HOME_SPACE_MEMBERS}. */
  others: number;
}

/** A space by where it lives: workspaces number their spaces independently. */
export interface HomeSpaceRef {
  tenantId: number;
  spaceId: number;
}

/** The numbers a space tile or card states — `spaceCounts()` + `spaceLoad()` for one space. */
export type HomeSpaceFigures = HomeSpaceRef & Omit<HomeSpaceOverview, 'slot' | 'tenantId' | 'spaceId' | 'name' | 'face'>;

/**
 * `OverviewDigest::spaceOverviews()`' counting, for any spaces this device
 * holds — the slot cards' and the RECENT tiles' one source. Every LISTED link
 * on the board, the whole board's and not the reader's; late and soon are day
 * strings against `today`, done counts completions since the start of the day
 * six days back on this device's clock (`homeDoneThisWeek()`'s rule).
 *
 * ⚠️ `members` OF 0 SKIPS WHO CARRIES THE WORK, as the server does: a tile
 * states open, late and done and nothing else, so `unassigned`/`members`/
 * `others` come back empty rather than computed and thrown away.
 */
export async function homeSpaceFigures(
  db: Db, today: string, refs: readonly HomeSpaceRef[], members = HOME_SPACE_MEMBERS
): Promise<HomeSpaceFigures[]> {
  const [year, month, day] = addDays(today, -6).split('-').map(Number);
  const weekFrom = new Date(year, month - 1, day).getTime();
  const figures: HomeSpaceFigures[] = [];

  for (const { tenantId: tenant, spaceId } of refs) {
    const listed = `from links l join tasks t on t.tenant_id = l.tenant_id and t.id = l.task_id
      where l.tenant_id = ? and l.space_id = ? and coalesce(l.is_listed, 1) = 1`;
    const [counts, done, load] = await Promise.all([
      db.get<{ open: number | null; late: number | null; soon: number | null }>(
        `select sum(case when t.completed_at is null then 1 else 0 end) as open,
                sum(case when t.completed_at is null and t.due_date is not null and substr(t.due_date, 1, 10) < ? then 1 else 0 end) as late,
                sum(case when t.completed_at is null and t.due_date is not null
                          and substr(t.due_date, 1, 10) >= ? and substr(t.due_date, 1, 10) <= ? then 1 else 0 end) as soon
           ${listed}`,
        [today, today, addDays(today, 7), tenant, spaceId]
      ),
      // Narrowed a day wide by string, decided as instants — see `homeDoneThisWeek()`.
      db.all<{ completed_at: string }>(
        `select t.completed_at ${listed} and t.completed_at is not null and t.completed_at >= ?`,
        [tenant, spaceId, addDays(today, -7)]
      ),
      members === 0
        ? Promise.resolve([] as { assigned_to: number | null; n: number; name: string | null }[])
        : db.all<{ assigned_to: number | null; n: number; name: string | null }>(
          `select t.assigned_to, count(*) as n, p.name
             ${listed.replace('where', 'left join people p on p.tenant_id = t.tenant_id and p.id = t.assigned_to where')}
              and t.completed_at is null
            group by t.assigned_to`,
          [tenant, spaceId]
        ),
    ]);
    const named = load
      .filter((row) => row.assigned_to !== null)
      .sort((a, b) => Number(b.n) - Number(a.n) || Number(a.assigned_to) - Number(b.assigned_to));
    const kept = named.slice(0, Math.max(0, members));

    figures.push({
      tenantId: tenant, spaceId,
      open: Number(counts?.open ?? 0),
      late: Number(counts?.late ?? 0),
      soon: Number(counts?.soon ?? 0),
      doneWeek: done.filter((row) => Date.parse(row.completed_at) >= weekFrom).length,
      unassigned: Number(load.find((row) => row.assigned_to === null)?.n ?? 0),
      // An id with no name still counts: the number is the fact, the name the label.
      members: kept.map((row) => ({ id: Number(row.assigned_to), name: row.name || '—', open: Number(row.n) })),
      others: named.length - kept.length,
    });
  }

  return figures;
}

/**
 * The space cards, `space1..3` — `HomeScreen::spaceCardPayload()` over this
 * device's rows. WHICH board fills a slot is the server's (`home_latest.
 * space_cards`, `HomeSpaceCards::forAdmin()`); a slot whose board this device
 * does not hold is dropped, as `spaceOverviews()` drops one `visibleTo()`
 * refuses. The numbers are {@link homeSpaceFigures}'.
 */
export async function homeSpaceCards(
  db: Db, today: string, tenantId: number | null = null, members = HOME_SPACE_MEMBERS
): Promise<HomeSpaceOverview[]> {
  const slots = Object.entries((await storedHomeLatest(db)).space_cards)
    .map(([slot, spaceId]) => ({ slot: Number(slot), spaceId: Number(spaceId) }))
    .sort((a, b) => a.slot - b.slot);
  const found: { slot: number; tenantId: number; spaceId: number; name: string; face: HomeSpaceOverview['face'] }[] = [];

  for (const { slot, spaceId } of slots) {
    const space = await db.get<{ tenant_id: number; name: string; icon: string | null; icon_emoji: string | null; icon_url: string | null }>(
      `select tenant_id, name, icon, icon_emoji, icon_url from spaces where id = ?${tenantId === null ? '' : ' and tenant_id = ?'} limit 1`,
      [spaceId, ...(tenantId === null ? [] : [tenantId])]
    );

    if (!space) {
      continue;
    }

    found.push({
      slot, tenantId: Number(space.tenant_id), spaceId, name: space.name,
      face: {
        kind: space.icon_url ? 'image' : space.icon_emoji ? 'emoji' : 'class',
        class: space.icon || 'fas fa-table-columns', emoji: space.icon_emoji ?? null, url: space.icon_url ?? null,
      },
    });
  }

  const figures = await homeSpaceFigures(db, today, found, members);

  return found.map((card, at) => ({ ...card, ...figures[at] }));
}

// ── "New for you": assigned and mentioned, one feed ──────────────────────

/** One row of {@link newForYou}: a hand-over, or a mention with its words. */
export type ForYouRow =
  | { kind: 'assigned'; row: HomeLatestRow }
  | { kind: 'mention'; mention: HomeMention };

/**
 * `HomeScreen::forYou()` on this device's rows: `assigned` and `mentions`
 * merged newest first (`at` / `commentedAt`; an undated row last, and at one
 * instant the hand-over leads), a task in both drawn once on its newest
 * event, capped at `cap`.
 */
export function newForYou(assigned: readonly HomeLatestRow[], mentions: readonly HomeMention[], cap = HOME_CARD_LIMIT): ForYouRow[] {
  const instant = (value: string | null): number => {
    const at = value === null ? NaN : Date.parse(value);

    return Number.isNaN(at) ? -Infinity : at;
  };
  const merged: { at: number; row: ForYouRow }[] = [
    ...assigned.map((row) => ({ at: instant(row.at), row: { kind: 'assigned', row } as ForYouRow })),
    ...mentions.map((mention) => ({ at: instant(mention.commentedAt), row: { kind: 'mention', mention } as ForYouRow })),
  ];
  const seen = new Set<string>();
  const taskOf = (row: ForYouRow): Card => (row.kind === 'assigned' ? row.row.card : row.mention.card);

  return merged
    .sort((a, b) => (a.at === b.at ? 0 : a.at < b.at ? 1 : -1))
    .filter(({ row }) => {
      const key = `${taskOf(row).tenantId}:${taskOf(row).id}`;

      return seen.has(key) ? false : (seen.add(key), true);
    })
    .slice(0, cap)
    .map(({ row }) => row);
}
