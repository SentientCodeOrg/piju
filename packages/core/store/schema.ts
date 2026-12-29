/**
 * The tables, and the one function that puts them there.
 *
 * ⚠️ EVERY ROW CARRIES A `tenant_id`, AND NOT FOR THE REASON THE SERVER'S DO.
 * There is no row-level security on a phone and nothing to isolate — one person
 * holds this file. The column is here because **`reset` is per workspace**: the
 * feed answers one membership at a time, each with its own cursor, and a reset
 * on one of them must drop that workspace's rows and leave the others exactly
 * where they are. Without the column, `reset` is either a lie or a wipe.
 *
 * ⚠️ AND THERE ARE NO FOREIGN KEYS, DELIBERATELY. A page can name a link whose
 * task is on the next page — `more` is exactly that case, and so is a link to a
 * task in a space the reader cannot see — so referential integrity would refuse
 * rows the server is right to send. The feed is the authority on what is
 * consistent; this file stores what it says. `PRAGMA foreign_keys` is left off.
 *
 * ⚠️ TIMESTAMPS ARE TEXT, VERBATIM. The server sends ISO 8601 with an offset
 * and `Y-m-d` for the two date-only columns, and those are two different things
 * a client must not conflate — the offline plan and the time-zone document both
 * turn on it. Parsing on the way in would pick a zone; storing the string picks
 * nothing.
 */

import type { Db } from './db';

/** Bumped when the DDL below changes; `migrate` reads it out of the file. */
export const SCHEMA_VERSION = 49;

const V1 = `
create table cursors (
  tenant_id integer primary key,
  cursor    text    not null,
  pulled_at integer not null
);

create table spaces (
  tenant_id   integer not null,
  id          integer not null,
  name        text    not null,
  color       text,
  icon        text,
  icon_emoji  text,
  icon_url    text,
  visibility  text    not null,
  archived_at text,
  updated_at  text,
  primary key (tenant_id, id)
);

create table sections (
  tenant_id       integer not null,
  id              integer not null,
  space_id        integer not null,
  name            text    not null,
  rank            text    not null,
  is_done_section integer not null,
  updated_at      text,
  primary key (tenant_id, id)
);
create index idx_sections_space on sections (tenant_id, space_id, rank);

create table tasks (
  tenant_id               integer not null,
  id                      integer not null,
  space_id                integer not null,
  parent_task_id          integer,
  title                   text    not null,
  description             text,
  client_token            text,
  type                    text    not null,
  assigned_to             integer,
  start_date              text,
  due_date                text,
  due_time                text,
  duration_minutes        integer,
  reminder_offset_minutes integer,
  priority                text    not null,
  completed_at            text,
  updated_at              text,
  primary key (tenant_id, id)
);
create index idx_tasks_space on tasks (tenant_id, space_id);
create index idx_tasks_due   on tasks (tenant_id, due_date);
create index idx_tasks_open  on tasks (tenant_id, completed_at);

-- ⚠️ (task_id, space_id) IS THE KEY, matching "uq_space_link" on the server. A
-- task sits on several boards; it sits on one of them once.
create table links (
  tenant_id  integer not null,
  task_id    integer not null,
  space_id   integer not null,
  section_id integer,
  rank       text    not null,
  is_home    integer not null,
  primary key (tenant_id, task_id, space_id)
);
create index idx_links_board on links (tenant_id, space_id, section_id, rank);

create table labels (
  tenant_id integer not null,
  id        integer not null,
  space_id  integer,
  name      text    not null,
  color     text,
  primary key (tenant_id, id)
);

-- ⚠️ "seq" IS THE ORDER AND IT IS "autoincrement", NOT A BARE rowid. A plain
-- integer primary key REUSES the highest id after the row holding it is
-- deleted, and this table's rows are deleted constantly — so a drained queue
-- would hand the next write the seq of one that just left. That seq is the
-- command's wire id ("c<seq>"), its temp_id ("t<seq>") and the local id of a
-- task it mints ("-seq"); reusing it aliases a new write onto a finished one.
create table queue (
  seq            integer primary key autoincrement,
  tenant_id      integer not null,
  type           text    not null,
  args           text    not null,
  target_task_id integer,
  collapse       integer not null default 0,
  mints          integer not null default 0,
  batch_key      text,
  sent_at        integer,
  tries          integer not null default 0,
  next_at        integer not null default 0,
  at             integer not null
);
create index idx_queue_target on queue (target_task_id);

-- What the server refused, kept for the tray Phase 5 draws.
create table dead (
  id             integer primary key autoincrement,
  tenant_id      integer not null,
  seq            integer not null,
  type           text    not null,
  args           text    not null,
  target_task_id integer,
  reason         text    not null,
  code           text,
  message        text,
  http_status    integer,
  detail         text,
  at             integer not null
);
`;

/**
 * ⚠️ THE NAMES OF THE WORKSPACES, WITHOUT WHICH AN OFFLINE PHONE CANNOT DRAW
 * ITS OWN LISTS. `cursors` already answers "which workspaces has this device
 * pulled" — that is what §3's one-cursor-per-membership rule needs — and it
 * says nothing about what any of them is CALLED. The name arrives only in the
 * answer to `GET /api/v1/workspaces`, which is a request; a phone that has been
 * in a drawer for a fortnight opens with no signal and every workspace chip on
 * My tasks, every row on Sync and the "lands on" line under the composer would
 * be a bare id. So the list is written down as it is reconciled.
 *
 * ⚠️ AND `is_default` IS STORED RATHER THAN INFERRED. It is the server's answer
 * to where a headerless write lands — `DefaultWorkspace::effectiveFor()`, the
 * same call `SetApiTenantContext` resolves through — and the composer says
 * "Lands on …" BEFORE the reader taps rather than after. Guessing it from the
 * lowest id would be right for most accounts and silently wrong for anybody who
 * ever chose one in Settings.
 */
const V2 = `
create table workspaces (
  tenant_id  integer primary key,
  name       text    not null,
  is_default integer not null default 0
);
`;

/**
 * ⚠️ WHICH TASK WEARS WHICH LABEL, WHICH THE FEED DID NOT SEND UNTIL PHASE 4.
 * `labels` is the definitions — id, space, name, colour — and said nothing
 * about assignment, so `apply.ts`'s `DRAWS['task.labels']` was `false` and a
 * chip could be queued, sent, and never drawn. The join arrives as its own
 * whole set, so this table is replaced entire on every pull exactly as `links`
 * and `labels` are: the pivot has no timestamp, and absence from the set is the
 * removal.
 *
 * ⚠️ AND A LABEL IS PER SPACE, WHICH IS WHY NOTHING HERE IS KEYED ON ITS NAME.
 * `labels.space_id` is nullable — null is workspace-wide — and three boards may
 * each have an "Urgent" that is a different row. Anything filtering by label
 * matches the id, and offers the labels of the space being looked at.
 */
const V3 = `
create table label_links (
  tenant_id integer not null,
  task_id   integer not null,
  label_id  integer not null,
  primary key (tenant_id, task_id, label_id)
);
create index idx_label_links_task on label_links (tenant_id, task_id);
`;

/**
 * The reader's own pinned boards, in their own order.
 *
 * ⚠️ ITS OWN VERSION, AND THAT IS THE RULE RATHER THAN A PREFERENCE: THE DDL OF
 * A VERSION THAT HAS RUN ANYWHERE IS FROZEN. This table was added to {@link V3}
 * for an afternoon, on a device that had already applied V3 — so `user_version`
 * was 3, the `from < 3` branch did not run again, and every screen that read
 * `pins` failed with `no such table` on a database the migration considered up
 * to date. Nothing warned; the file was simply a version it did not have.
 *
 * ⚠️ AND A DEVICE CANNOT BE FIXED BY EDITING THE PAST. There is no going back
 * to a phone that has already run V3 — the only thing that reaches it is a
 * version it has not seen — which is why the correction is V4 and not a change
 * to V3, even though V3 has never left this machine.
 *
 * Per person on the server and therefore per device here: there is one person
 * behind this file. Whole set on every pull, like `links` and `labels` — a pin
 * has no timestamp, so absence from the set is the unpin.
 */
const V4 = `
create table pins (
  tenant_id integer not null,
  space_id  integer not null,
  rank      text    not null default '',
  primary key (tenant_id, space_id)
);
`;

/**
 * Who the ids in `tasks.assigned_to` belong to, and which of them is the reader.
 *
 * ⚠️ THE FEED HAS ALWAYS SENT A NUMBER AND NEVER A NAME. That is right for a
 * feed — a name changes without the task changing, so denormalising it into
 * every task row would go stale here the moment somebody married — and it left
 * this client with an integer and nothing to resolve it against. `assigned to
 * me` was not approximated badly, it was absent, because nothing told the phone
 * which id was its OWN.
 *
 * ⚠️ `people` IS PER WORKSPACE AND `identity` IS NOT, and the split is the
 * product's. Who can be assigned depends on the boards a reader can see, which
 * is a question about one workspace; who the READER is, is one `users` row
 * across every membership. Keying the second per tenant would invite the phone
 * to believe it was two people.
 *
 * ⚠️ WHOLE SET ON EVERY PULL, like `links`, `labels` and `pins`. A colleague
 * losing access to the last board they shared with this reader has no
 * tombstone anywhere — they simply stop being in the answer — so absence from
 * the set is the removal, exactly as it is for the other three.
 *
 * ⚠️ AND `identity` HOLDS ONE ROW, WHICH THE PRIMARY KEY DOES NOT ENFORCE.
 * `who = 1` is written by every reconciliation and is the only key ever used;
 * a table with no key at all would let two syncs leave two answers to "who am
 * I", which is the one question here that must have exactly one.
 */
const V5 = `
create table people (
  tenant_id integer not null,
  id        integer not null,
  name      text    not null,
  initials  text    not null default '',
  primary key (tenant_id, id)
);

create table identity (
  who      integer primary key,
  id       integer not null,
  name     text    not null,
  initials text    not null default ''
);
`;

/**
 * Notes, their folders, and what is attached to a task.
 *
 * ⚠️ THREE TABLES, TWO DELIVERY SHAPES, AND THE DIFFERENCE IS THE SERVER'S.
 * `notes` walks incrementally — that table has `updated_at` AND `deleted_at`,
 * so it gets a mark and a tombstone bucket exactly as `tasks` does, and rows
 * are upserted rather than replaced. `note_folders` and `attachments` are sent
 * WHOLE on every pull, so they are replaced entire and absence from the set is
 * the removal, exactly as `links`, `labels` and `pins` are.
 *
 * ⚠️ AND `attachments` IS A LIST, NOT A CACHE. There is no `url` and no blob
 * column: the bytes live behind a route inside the web's session guard, which a
 * bearer token cannot reach, so this device can say what is attached and cannot
 * open it. Storing a path to something that does not exist here would be worse
 * than storing nothing.
 *
 * ⚠️ NO FOREIGN KEY FROM `attachments` TO `tasks`, like everything else in this
 * file. A whole set can name a task whose row arrives on the next page of the
 * same walk — `more` is exactly that case — and referential integrity would
 * refuse rows the server is right to send.
 */
const V6 = `
create table notes (
  tenant_id  integer not null,
  id         integer not null,
  space_id   integer not null,
  folder_id  integer,
  title      text    not null,
  body       text,
  rank       text    not null default '',
  pinned_at  text,
  updated_at text,
  primary key (tenant_id, id)
);
create index idx_notes_space on notes (tenant_id, space_id, rank);

create table note_folders (
  tenant_id integer not null,
  id        integer not null,
  space_id  integer not null,
  name      text    not null,
  rank      text    not null default '',
  primary key (tenant_id, id)
);

create table attachments (
  tenant_id     integer not null,
  id            integer not null,
  task_id       integer not null,
  filename      text    not null,
  original_name text    not null,
  mime_type     text,
  size_bytes    integer not null default 0,
  created_at    text,
  primary key (tenant_id, id)
);
create index idx_attachments_task on attachments (tenant_id, task_id);
`;

/**
 * The thread on a task.
 *
 * ⚠️ UPSERTED, NOT REPLACED, BECAUSE COMMENTS WALK INCREMENTALLY — and on the
 * server that took a migration: `comments` recorded four different acts and no
 * single instant to order by, so a trigger now writes `comments.updated_at`.
 * Sending the set whole, as `attachments` are sent, was never on the table: a
 * thread is the one thing on a task that grows without bound, and a busy card
 * outweighs every note in the workspace.
 *
 * ⚠️ NO `updated_at` COLUMN HERE, THOUGH THAT IS WHAT THE FEED WALKS. The
 * cursor already carries the mark; a second copy on the row would be a second
 * answer to "when did this change" with nothing to prefer between them. What
 * this table keeps is what the app DRAWS: who said it, when, and whether they
 * went back and changed it.
 *
 * ⚠️ AND `user_id` IS NULLABLE. What was said stays and the name goes — the app
 * draws "Somebody" rather than dropping a workspace's record of a decision
 * because an account was closed.
 */
const V7 = `
create table comments (
  tenant_id  integer not null,
  id         integer not null,
  task_id    integer not null,
  user_id    integer,
  body       text    not null default '',
  created_at text,
  edited_at  text,
  primary key (tenant_id, id)
);
create index idx_comments_task on comments (tenant_id, task_id, created_at);
`;

/**
 * How this account likes to look.
 *
 * ⚠️ ONE ROW, LIKE `identity`, AND FOR THE SAME REASON — `who = 1` is the only
 * key ever used, because "which theme" must have exactly one answer.
 *
 * ⚠️ IT IS HELD HERE RATHER THAN IN THE KEYCHAIN BECAUSE IT IS SYNCED STATE,
 * not a secret: the server owns it (`task_preferences`, the row the web's
 * Appearance tab writes), and this table is the same mirror every other synced
 * thing is kept in — which is what lets the app open dark before it has any
 * signal, rather than flashing white and correcting itself.
 *
 * ⚠️ AND IT IS ITS OWN VERSION RATHER THAN A COLUMN ADDED TO V7. A version's
 * DDL is frozen the moment it has run anywhere: a phone already at 7 never runs
 * the `from < 7` branch again, so an edit to V7 would reach every NEW install
 * and no existing one — which is exactly the class of bug that produced V4.
 */
const V8 = `
create table appearance (
  who    integer primary key,
  theme  text not null default 'system',
  accent text not null default 'indigo'
);
`;

/**
 * What this reader has searched for.
 *
 * ⚠️ THE QUERY IS THE KEY, SO SEARCHING THE SAME THING TWICE IS ONE ROW that
 * moves to the top rather than a list with "gala" in it four times. `at` is
 * what orders it, and what the cap prunes by.
 *
 * ⚠️ IT IS LOCAL AND IT STAYS LOCAL. Nothing about this is synced: what
 * somebody typed into a search box is a fact about this device's use of the
 * product, and sending it to the server would make it a fact about the person
 * that the product keeps. It goes when the phone is unpaired, with everything
 * else.
 */
const V9 = `
create table searches (
  q  text primary key,
  at integer not null
);
`;

/**
 * A look chosen with no signal, waiting to be told to the server.
 *
 * ⚠️ WITHOUT THIS THE NEXT SYNC UNDID THE CHOICE. `setLook` repaints first and
 * PATCHes best-effort; when the PATCH got no answer, the sync that followed
 * asked `GET /v1/appearance`, was told the desk's old answer, and wrote it over
 * the one the reader had just made in a tunnel — dark for two minutes, then
 * light again with nothing said. This row is the choice that has not landed:
 * the sync sends it before it asks, and asks only once it has landed.
 *
 * ⚠️ ONE ROW, `who = 1`, LIKE `appearance` ITSELF, and its own version rather
 * than a column on 8 — a version's DDL is frozen the moment it has run anywhere.
 */
const V10 = `
create table appearance_unsent (
  who    integer primary key,
  theme  text not null,
  accent text not null
);
`;

/**
 * Completed-task history the reader deliberately brought back from the server.
 *
 * ⚠️ A RANGE IS NOT INFERRED FROM THE OLDEST LOCAL ROW. A retained feed may
 * hold an old task through a link or a later normal pull without having filled
 * every day before it, so the oldest date is not proof that the interval is
 * locally available. These rows are that proof, scoped to the workspace whose
 * feed supplied it.
 *
 * ⚠️ ITS OWN VERSION, NOT A LATE EDIT TO V10. A database that already ran V10
 * never re-runs its DDL; every additive local change therefore gets a new,
 * immutable migration.
 */
const V11 = `
create table history_ranges (
  tenant_id integer not null,
  from_date text not null,
  to_date   text not null,
  primary key (tenant_id, from_date, to_date),
  check (from_date <= to_date)
);
create index idx_history_ranges_tenant_dates on history_ranges (tenant_id, from_date, to_date);
`;

/**
 * Which cards on Home this reader has folded shut.
 *
 * ⚠️ THE WEB KEEPS THIS IN `window.localStorage` (`web/offline/commands.ts`
 * notes it against `onToggleFold`), which is a per-device UI preference and
 * nothing the server has ever heard of. A phone has no localStorage and no
 * generic preference bag, so its equivalent is a row here — the same place
 * `appearance` and `searches` already keep what belongs to this device.
 *
 * ⚠️ IT IS LOCAL AND IT STAYS LOCAL, like `searches`. No command carries it,
 * no feed sends it, and it goes when the phone is unpaired.
 *
 * ⚠️ ONLY WHAT THE READER CHANGED IS WRITTEN. A card with no row is open,
 * which is every card on a fresh install — so absence is the default rather
 * than a set of rows some later card would not be in.
 *
 * ⚠️ ITS OWN VERSION, NOT A LATE EDIT TO V11 — a version's DDL is frozen the
 * moment it has run anywhere.
 */
const V12 = `
create table home_folds (
  name text primary key,
  open integer not null
);
`;

/**
 * The two facts My tasks cannot be asked without.
 *
 * ⚠️ THE FIRST `alter table` IN THIS FILE, AND THE RULE IS UNCHANGED: a
 * version's DDL is frozen the moment it has run anywhere, so these columns are
 * added by a NEW version rather than written into V1's `create table`. A phone
 * already at 12 never re-runs the `from < 1` branch; an edit there would reach
 * every new install and no existing one, which is the bug that produced V4.
 *
 * ⚠️ BOTH ARE NULLABLE, AND THE NULL IS THE POINT. `/v1` runs both ways: a
 * build in an app store meets whichever server it meets, and one from before
 * these keys sends neither. NULL is "this server has never said", which is a
 * different fact from `0` — and a different fact again from a server that
 * answers `personal_space_id: null`, which says "no board here is yours" and
 * writes `0` across the workspace:
 *
 *  - `spaces.is_personal_mine` NULL — nothing here can say which board is the
 *    reader's own, so the personal half of My tasks is UNKNOWN. Answering it
 *    with an empty list would be this client inventing a fact about the
 *    reader's work. `view/mine.ts` says so on screen instead.
 *  - `links.is_listed` NULL — the same, for "does this board draw the task as
 *    a card". Read as `0` it would empty the personal list; read as `1` it
 *    would fill it with inherited sub-tasks.
 *
 * NO DEFAULT, deliberately: a `default 0` would write the wrong one of those
 * two answers into every row that predates this version, silently, and there
 * would be nothing left to distinguish it from a server that really said no.
 *
 * ⚠️ AND A NULL HERE IS TRANSIENT IN THE ORDINARY CASE — BUT ONLY BECAUSE
 * NEITHER COLUMN IS FILLED FROM A ROW DELIVERED BY MTIME. `links` is replaced
 * whole on every pull, and `is_personal_mine` is written across the whole
 * workspace from the answer's own `personal_space_id` field rather than off a
 * space row. That distinction is the bug this version was corrected for: a
 * space is re-sent only when its own `updated_at` passes the cursor's mark, a
 * deploy moves no `updated_at`, and a device that had already synced would
 * have stayed NULL for ever. So one sync against a server that sends the field
 * fills both, and the window is "migrated, not yet pulled" — which on a phone
 * with no signal is as long as the flight.
 *
 * ⚠️ THE COLUMN IS A LOCAL PROJECTION OF A READER-SCOPED FACT, which is why it
 * sits on `spaces` although the fact is not about the board: this store holds
 * exactly one reader's rows, and the personal half of My tasks is a join
 * against the board it names. See `store.ts`'s `applyPull` and `view/mine.ts`.
 */
const V13 = `
alter table spaces add column is_personal_mine integer;
alter table links add column is_listed integer;
`;

const V14 = `
create table dependencies (
  tenant_id       integer not null,
  blocker_task_id integer not null,
  blocked_task_id integer not null,
  blocker_open    integer not null
);

create index idx_dependencies_blocked on dependencies (tenant_id, blocked_task_id);
`;

/**
 * A planned stretch of the day — personal, `user_id`-scoped on the server.
 *
 * ⚠️ STORED UNDER THE DEFAULT WORKSPACE, AND THAT IS THE FEED'S RULE. The
 * server feed answers per tenant while blocks are per person, so `TaskSyncFeed`
 * emits them under the reader's default workspace only. Absent from another
 * workspace's answer leaves this table untouched.
 *
 * ⚠️ AND IT IS THE FIRST BUCKET A HISTORY PULL CAN SHRINK. Whole-set buckets
 * apply as `delete from ... where tenant_id = ?` then reinsert; because a history
 * pull narrows the calendar window, the store writes down the requested window
 * and replaces `where tenant_id = ? and block_date between ? and ?`.
 */
const V15 = `
create table time_blocks (
  tenant_id        integer not null,
  id               integer not null,
  task_id          integer,
  title            text,
  block_date       text    not null,
  start_time       text    not null,
  duration_minutes integer not null,
  completed_at     text,
  primary key (tenant_id, id)
);

create index idx_time_blocks_date on time_blocks (tenant_id, block_date);
create index idx_time_blocks_task on time_blocks (tenant_id, task_id);
`;

/**
 * Whether the reader may take this file off the task — the server's own answer,
 * per attachment, kept beside the row it is about.
 *
 * ⚠️ THE ONE VERSION APPLIED BY HAND, BECAUSE IT MAY ALREADY HAVE RUN. A merge
 * briefly folded this `alter table` into V15, so two shapes of database are
 * stamped 15: one carrying the column and one without it. A plain block would
 * repair the second and throw `duplicate column name` at the first — inside the
 * single transaction the whole migration runs in, which leaves a file that will
 * not open again. So the column is looked for before it is added. Every other
 * version is a frozen block exactly so that it never needs this.
 */
const V16 = `
alter table attachments add column viewer_can_delete integer;
`;

/**
 * Where a screen keeps "you have already seen this far".
 *
 * ⚠️ LOCAL, AND NOT IN THE FEED — which is a limitation, not a design. A read
 * marker that does not sync means a second device shows the same news again;
 * the alternative needs a reader-scoped bucket on the wire, which is recorded
 * as a gap in `dev-docs/2026-09-21-client-ui-parity.md` rather than invented
 * here. One phone is the common case and it is right for that one.
 *
 * ⚠️ A TABLE RATHER THAN A COLUMN ON `identity`, because the next screen that
 * wants one should not be a migration. `name` is the screen's own key.
 */
const V17 = `
create table if not exists marks (
  name text primary key,
  at   text not null
);
`;

/**
 * Home's whole arrangement, in this device's own store — the local twin of
 * `SyncPage.home_cards`.
 *
 * ⚠️ ONE ROW, `tenant_id` AS ITS OWN PRIMARY KEY, because the feed only ever
 * sends this field for the default workspace: there is never more than one row
 * to hold. `stacks` and `stock` are stored as the JSON text the wire already
 * sends — `string[][]` of card names, a leading `-` marking a hidden one —
 * rather than normalised into rows, for `pins`' reason turned up to eleven:
 * nothing here is ever queried by name, only read and written whole.
 */
const V18 = `
create table if not exists home_cards (
  tenant_id integer not null primary key,
  stacks    text not null,
  stock     text not null
);
`;

/**
 * Reactions on a comment, and the reader's role on each board.
 *
 * ⚠️ `comments.reactions` IS JSON TEXT, `home_cards`' PRECEDENT: the wire's own
 * `[{user_id, emoji}]`, read and written whole with its comment and never
 * queried inside. NULLABLE WITH NO DEFAULT, and the null is the point — a
 * server from before the key sends nothing, which is "cannot say", not "no
 * reactions". A `default '[]'` would write the wrong answer into every row.
 *
 * ⚠️ `space_roles` IS A WHOLE SET, like `pins`: a grant changes without the
 * space row moving, so the feed sends every role on every pull and absence is
 * the revocation.
 *
 * ⚠️ AND THE CURSORS GO. A reaction made before the server's trigger existed
 * never touched its comment, so a phone that already holds the comment would
 * never be sent it. Dropping every cursor makes the next sync of each
 * workspace one full pull (`reset`), which is the only thing that reaches
 * those rows. The queue is untouched; a reset replays it.
 */
const V19 = `
alter table comments add column reactions text;

create table space_roles (
  tenant_id integer not null,
  space_id  integer not null,
  role      text    not null,
  primary key (tenant_id, space_id)
);

delete from cursors;
`;

/**
 * Focus: the reader's timer settings, and the one run this device is timing.
 *
 * ⚠️ `focus_prefs` IS `home_cards`' SHAPE AND RULE: per person on the server,
 * sent in the default workspace's answer only, so one row at most, replaced
 * delete-then-insert. `chosen` and the two defaults ride with it because the
 * settings screen draws "your choice" against "the default", and a reset
 * predicted offline needs the defaults it resets to.
 *
 * ⚠️ `focus_run` IS LOCAL AND HOLDS ONE ROW (`check (id = 1)`). Both deadlines
 * are written at start as epoch ms, so a phone killed mid-run still knows when
 * the focus phase and the break end. `client_token` is minted at start and is
 * the `task.log_time` token, so filing twice is one entry. It is NOT in a
 * pull's reset list: a reset pull must not end a live run.
 */
const V20 = `
create table if not exists focus_prefs (
  tenant_id             integer not null primary key,
  focus_minutes         integer not null default 25,
  break_minutes         integer not null default 5,
  log_time              integer not null default 0,
  chosen                integer not null default 0,
  default_focus_minutes integer not null default 25,
  default_break_minutes integer not null default 5
);

create table if not exists focus_run (
  id            integer primary key check (id = 1),
  tenant_id     integer not null,
  task_id       integer not null,
  client_token  text    not null,
  minutes       integer not null,
  break_minutes integer not null,
  started_at    integer not null,
  focus_ends_at integer not null,
  break_ends_at integer not null,
  filed         integer not null default 0
);
`;

/**
 * The reader's own My tasks arrangement, and (empty until B6 fills them) the
 * boards' custom fields — one bump for both, `dev-docs/2026-09-23-desktop-mine-unified-list.md`.
 *
 * ⚠️ `mine_links` AND `mine_label_task` ARE `home_cards`' RULE WITH A TWIST.
 * The server's rows are per PERSON and arrive in the default workspace's answer
 * only, replaced whole — but each names a task that may live in ANY workspace,
 * so `tenant_id` here is the TASK'S, which is what joins it to `tasks` and what
 * `forgetWorkspace` drops by. `section_id` names a section of the reader's
 * personal board, whichever workspace that board is in; null is "No section".
 *
 * ⚠️ NO CURSOR DROP: both are whole sets on every default pull, so the first
 * pull after this version fills them.
 */
const V21 = `
create table if not exists mine_links (
  tenant_id  integer not null,
  task_id    integer not null,
  section_id integer,
  rank       text    not null default '',
  primary key (tenant_id, task_id)
);

create table if not exists mine_label_task (
  tenant_id integer not null,
  task_id   integer not null,
  label_id  integer not null,
  primary key (tenant_id, task_id, label_id)
);

create table if not exists field_definitions (
  tenant_id    integer not null,
  id           integer not null,
  space_id     integer not null,
  name         text    not null,
  type         text    not null,
  template_key text,
  options      text,
  rank         text    not null default '',
  primary key (tenant_id, id)
);
create index if not exists idx_field_definitions_space on field_definitions (tenant_id, space_id, rank);

create table if not exists field_values (
  tenant_id integer not null,
  task_id   integer not null,
  field_id  integer not null,
  value     text,
  primary key (tenant_id, task_id, field_id)
);
`;

/**
 * Who follows a task (2s of the desktop screens plan). Only adds a table, so a
 * 21 keeps everything; the feed sends the set whole on every pull.
 */
const V22 = `
create table if not exists followers (
  tenant_id integer not null,
  task_id   integer not null,
  user_id   integer not null,
  primary key (tenant_id, task_id, user_id)
);
`;

/**
 * Which comment carried a file in — null for a file on the task itself — so an
 * offline thread can draw a comment's own files. `attachments` is a whole set,
 * so the first pull after this version fills the column; no cursor drop.
 */
const V23 = `
alter table attachments add column comment_id integer;
`;

/**
 * The workspace's picture URL (`WorkspaceRow.image`), so the rail's switcher
 * can wear it offline. `workspaces` is rewritten whole on every sync, so the
 * next one fills it; no cursor drop.
 */
const V24 = `
alter table workspaces add column image text;
`;

/**
 * A section's WIP limit, colour and description (3c), which the board's column
 * and the list's heading draw. `sections` is delivered by row mtime and a
 * deploy moves none, so the cursors go: one full pull fills the columns.
 */
const V25 = `
alter table sections add column wip_limit integer;
alter table sections add column color text;
alter table sections add column description text;

delete from cursors;
`;

/**
 * A run started from the drawer's Time section is not the Focus screen's
 * pomodoro ({@link FocusRun.kind}); `focus_run` is local, never synced.
 * V16's pattern: `focus_run` is `create table if not exists`, so a file that
 * re-enters this branch on a table already carrying the column must not
 * `alter table` twice.
 */
async function addFocusRunKind(db: Db): Promise<void> {
  const columns = await db.all<{ name: string }>('pragma table_info(focus_run)');

  if (columns.some((column) => column.name === 'kind')) {
    return;
  }

  await db.exec("alter table focus_run add column kind text not null default 'focus'");
}

/**
 * The phone at web parity, A2 and E: a task's repeat rule and approval
 * answer, and the time entries a drawer's Time section lists.
 *
 * ⚠️ `recurrence` IS A JSON BLOB, NOT SIX COLUMNS. The wire already hands it
 * over as one shape (`TaskRecurrenceService::wire()`) and nothing here ever
 * queries a field of it — `view/drawer.ts` reads it whole, the way
 * `field_values.value` is read whole — so six columns would be six places to
 * keep in step with a shape this store never inspects.
 *
 * ⚠️ `time_entries` HAS NO `tenant_id` UNIQUE CONSTRAINT BEYOND ITS OWN id,
 * `comments`' own shape: it walks incrementally, upserted on `(tenant_id, id)`,
 * with its own tombstone bucket — never replaced whole like `links`.
 *
 * ⚠️ `delete from cursors` — THE AMENDED RULE. A device that has already
 * synced holds tasks with no `recurrence`/`approval_status` column read yet
 * and no `time_entries` at all; without the reset those rows never receive
 * the two new columns and the table never receives a single row, because the
 * cursor claims everything before it is already in the store.
 */
const V26 = `
alter table tasks add column recurrence text;
alter table tasks add column approval_status text;

create table time_entries (
  tenant_id  integer not null,
  id         integer not null,
  task_id    integer not null,
  user_id    integer not null,
  minutes    integer not null,
  entry_date text,
  note       text,
  primary key (tenant_id, id)
);
create index idx_time_entries_task on time_entries (tenant_id, task_id);

delete from cursors;
`;

/**
 * The phone at web parity, B2: who raised a task and when (D10's creator and
 * created keys), and the web's saved views (D11, read-only).
 *
 * ⚠️ `saved_views` IS A WHOLE SET PER WORKSPACE, `field_definitions`' rule:
 * a deleted view hard-deletes on the server, so absence is the tombstone and
 * `applyPull` replaces the workspace's rows. `state` is the web's canonical
 * query string, stored verbatim and parsed only when a view is applied.
 *
 * ⚠️ `delete from cursors` — V26's rule: tasks already held never receive the
 * two new columns, and the new key is only read from the next full pull.
 */
const V27 = `
alter table tasks add column created_at text;
alter table tasks add column created_by integer;

create table saved_views (
  tenant_id  integer not null,
  id         integer not null,
  space_id   integer not null,
  name       text not null,
  view       text not null,
  scope      text,
  state      text not null,
  is_default integer not null default 0,
  shared     integer not null default 0,
  primary key (tenant_id, id)
);

delete from cursors;
`;

/**
 * The phone at web parity, C: the reader's habits (D14).
 *
 * ⚠️ `focus_prefs`' RULE: per person on the server, sent in the default
 * workspace's answer only, so the whole set is replaced delete-then-insert.
 * `data` is the wire row verbatim plus its `from`, read and written whole —
 * a local `habit.checkin` rewrites one code in its `days`, and nothing ever
 * queries inside it.
 *
 * ⚠️ `delete from cursors` — the amended rule for a version that starts
 * storing a feed key the client used to ignore.
 */
const V28 = `
create table habits (
  tenant_id integer not null,
  id        integer not null,
  position  integer not null,
  data      text    not null,
  primary key (tenant_id, id)
);

delete from cursors;
`;

/**
 * The desktop's activity record and Plan's defaults
 * (dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md D2–D7).
 *
 * ⚠️ `activity` IS `comments`' RULE: walked incrementally by its own mark and
 * upserted on `(tenant_id, id)` — the feed re-reads a few seconds behind its
 * mark, so a row may arrive twice. `activity_reset` empties one workspace's
 * rows first. A task tombstone deletes none of them: a task restored from the
 * bin gets its history back, and a row whose task is not held is not drawn.
 *
 * ⚠️ THE OTHER THREE ARE ONE PERSON'S, ONE ROW OR ONE SET, `focus_prefs`'
 * rule: sent in the default workspace's answer only, replaced whole. No
 * `tenant_id` — nothing about them differs by workspace.
 *
 * ⚠️ `delete from cursors` — the amended rule for a version that starts
 * storing feed keys the client used to ignore.
 */
const V29 = `
create table activity (
  tenant_id integer not null,
  id        integer not null,
  task_id   integer,
  space_id  integer,
  actor_id  integer,
  type      text    not null,
  at        text    not null,
  text      text    not null,
  primary key (tenant_id, id)
);
create index idx_activity_at on activity (tenant_id, at);

create table activity_seen (
  id integer primary key check (id = 1),
  at text
);

create table compose_prefs (
  id         integer primary key check (id = 1),
  work_start integer,
  work_end   integer,
  duration   integer,
  priority   text,
  due        text,
  chosen     integer not null default 0
);

create table activity_people (
  id   integer primary key,
  name text    not null
);

delete from cursors;
`;

/**
 * A saved view remembers its calendar mode (dev-docs/2026-09-24-mine-views-menu.md).
 *
 * ⚠️ NO `delete from cursors`: `saved_views` comes whole on every pull, so the
 * next pull fills `mode`; a cursor reset would buy every phone a full re-sync
 * for nothing.
 */
const V30 = `
alter table saved_views add column mode text;
`;

/**
 * A person's face — `GET /api/v1/people`'s new `avatar` field, kept beside
 * the two letters it falls back to.
 *
 * ⚠️ NO `delete from cursors`, FOR THE SAME REASON V30's OWN MIGRATION GIVES.
 * `people` is the other table sent whole on every pull (its own docblock: "a
 * colleague losing access... simply stop[s] being in the answer"), so the
 * next pull fills this column on every row without a cursor reset asking the
 * server for anything again.
 *
 * ⚠️ NULLABLE, OLD ROWS NULL. A device that has not synced since this shipped
 * holds rows with no `avatar` at all until the next pull rewrites them — the
 * same "no photo yet" state a brand-new colleague with none stored on the
 * server reads as, so `Avatar`'s own initials fallback needs no third case.
 */
const V31 = `
alter table people add column avatar text;
`;

/**
 * The web's `high_contrast` bool (67e41748), landing on the same two rows
 * V8/V10 already keep this account's look in.
 *
 * ⚠️ ITS OWN VERSION, V8/V10's OWN REASON — both are frozen the moment they
 * have run anywhere. `appearance` gets `default 0`: an old row synced before
 * this shipped reads as off, which is the setting's own default on the
 * server. `appearance_unsent` gets NO default and stays nullable: null there
 * means "this tap never touched contrast", never "off" — a caller that knows
 * only theme/accent (`apps/desktop/src/look.ts`'s `saveLook`) must be able to
 * hold a look with no answer on contrast at all, without clobbering
 * whatever a previous tap already owed the server.
 */
const V32 = `
alter table appearance add column high_contrast integer not null default 0;
alter table appearance_unsent add column high_contrast integer;
`;

/**
 * The web's `density`, `mute_colours`, `reduce_motion` and `text_size`
 * (bc63a4e9), landing on the same two rows V32 just did — V32's own reason,
 * repeated four times: `appearance` gets a default matching the server's own
 * (`AppearancePreference::DENSITY_COMFORTABLE`, off, off, `TEXT_SIZE_DEFAULT`),
 * `appearance_unsent` gets no default and stays nullable, so a caller that
 * knows only theme/accent/high_contrast (`apps/desktop/src/look.ts`'s
 * `saveLook`) can still hold a look with no answer on any of these four,
 * without clobbering what a previous tap already owed the server.
 */
const V33 = `
alter table appearance add column density text not null default 'comfortable';
alter table appearance add column mute_colours integer not null default 0;
alter table appearance add column reduce_motion integer not null default 0;
alter table appearance add column text_size text not null default 'default';
alter table appearance_unsent add column density text;
alter table appearance_unsent add column mute_colours integer;
alter table appearance_unsent add column reduce_motion integer;
alter table appearance_unsent add column text_size text;
`;

/**
 * The web's `pure_black` (f24f8430), landing on the same two rows V32/V33
 * did — the same reason: `appearance` defaults to off, matching the server's
 * own default; `appearance_unsent` stays nullable with no default, so a
 * caller that knows nothing about it (`apps/desktop/src/look.ts`'s
 * `saveLook`) never clobbers a `true` already owed.
 */
const V34 = `
alter table appearance add column pure_black integer not null default 0;
alter table appearance_unsent add column pure_black integer;
`;

/**
 * The web's post-it colour (b517ae34): the note's own (`notes.postit_colour`,
 * null = the reader's default) and the reader's default (`appearance`, the
 * server's `yellow`; `appearance_unsent` nullable, V32's reason).
 *
 * ⚠️ `delete from cursors` — V26's rule: a note coloured before this version
 * was pulled with its colour dropped, and its cursor claims it is held.
 */
const V35 = `
alter table notes add column postit_colour text;
alter table appearance add column postit_colour text not null default 'yellow';
alter table appearance_unsent add column postit_colour text;
delete from cursors;
`;

/**
 * The reader's own reminders (dev-docs/2026-09-25-multiple-task-reminders.md,
 * D6): `mine_links`' rule — per person, the default workspace's answer only,
 * replaced whole, `tenant_id` the TASK'S. One of `offset_minutes` / `at` (ISO
 * 8601) per row. Empty until a pull sends `my_reminders`; until then
 * `wantedReminders()` reads the legacy column (`MY_REMINDERS_MARK`).
 *
 * ⚠️ NO CURSOR DROP: the server holds this set's hash in a mark it keeps only
 * for a client that asks, so the first asking pull sends it whole.
 */
const V36 = `
create table if not exists my_reminders (
  tenant_id      integer not null,
  task_id        integer not null,
  offset_minutes integer,
  at             text
);
create index if not exists idx_my_reminders_task on my_reminders (tenant_id, task_id);
`;

/**
 * `GET /api/v1/people`'s new `spaces` — which of the reader's boards each
 * person can see (JSON array), so an assignee picker offers the task's board's
 * `assignableAdmins()` and not the whole roster. V31's reasons: `people` is
 * sent whole on every pull, so no cursor drop; NULL (old row, old server) reads
 * as "unknown" and `storedPeople()` does not filter on it.
 */
const V37 = `
alter table people add column spaces text;
`;

/**
 * The sub-task tick and the "still open" toast
 * (dev-docs/2026-09-26-subtask-tick-and-open-children-toast.md): `withOpenSubtasks()`
 * counts direct children by `(tenant_id, parent_task_id)`, grouped across the
 * whole `tasks` table the way `withBlocked()` already reads `dependencies` —
 * this index is what keeps that a SEARCH rather than a SCAN.
 *
 * ⚠️ NO CURSOR DROP: an index changes no row's shape, only how it is found.
 */
const V38 = `
create index if not exists idx_tasks_parent on tasks (tenant_id, parent_task_id);
`;

const V39 = `
create table if not exists local_task_trash (
  seq integer primary key,
  tenant_id integer not null,
  task_id integer not null,
  title text not null,
  space_id integer not null,
  snapshot text not null
);
create trigger if not exists local_task_trash_queue_deleted
after delete on queue begin
  delete from local_task_trash where seq = old.seq;
end;
`;

/**
 * V40: the Google and subscribed calendar events, one row per `Y-m` month —
 * `dev-docs/2026-09-29-calendar-events-on-clients.md` E3.
 *
 * ⚠️ `body` IS THE ENDPOINT'S ANSWER VERBATIM, AND A ROW IS REPLACED WHOLE. The
 * server rebuilds `google_events` on every sync, so there is nothing to follow
 * a delta with; replacing the month is how a deleted event, a hidden calendar
 * or a disconnected account leaves this device. Not a synced table: no cursor
 * drop, no tenant (the person's own events).
 */
const V40 = `
create table if not exists calendar_feed (
  month      text primary key,
  body       text not null,
  fetched_at text not null
);
`;

/**
 * V41: whether a folder of notes is published — `dev-docs/2026-09-30-phone-notes-interactions.md` D7.
 * The feed sends it whole with every folder row, so there is no cursor drop: the
 * next pull replaces the set.
 */
const V41 = 'alter table note_folders add column published integer not null default 0;';

/**
 * V42: who last edited a note (`notes.updated_by`, a `people` id) and a note's
 * labels (`note_labels`, `label_links`' shape and rule: whole set per pull) —
 * `dev-docs/2026-09-30-notes-improvements.md` D5, for the desktop's pane.
 *
 * ⚠️ `delete from cursors` — V26's rule: a note already held was pulled with
 * `updated_by` dropped, and is re-sent only when it changes.
 */
const V42 = `
alter table notes add column updated_by integer;
create table if not exists note_labels (
  tenant_id integer not null,
  note_id   integer not null,
  label_id  integer not null,
  primary key (tenant_id, note_id, label_id)
);
delete from cursors;
`;

/**
 * A file belongs to a task OR a note (notes plan A1): `task_id` loses its
 * `not null` and `note_id` arrives. SQLite cannot drop a constraint, so the
 * table is rebuilt with its rows; the next pull (`note_files=1`, a whole set)
 * fills in the note-owned ones, so no cursor is dropped.
 */
const V43 = `
create table attachments_v43 (
  tenant_id         integer not null,
  id                integer not null,
  task_id           integer,
  note_id           integer,
  comment_id        integer,
  filename          text    not null,
  original_name     text    not null,
  mime_type         text,
  size_bytes        integer not null default 0,
  created_at        text,
  viewer_can_delete integer,
  primary key (tenant_id, id)
);
insert into attachments_v43 (tenant_id, id, task_id, comment_id, filename, original_name, mime_type, size_bytes, created_at, viewer_can_delete)
  select tenant_id, id, task_id, comment_id, filename, original_name, mime_type, size_bytes, created_at, viewer_can_delete from attachments;
drop table attachments;
alter table attachments_v43 rename to attachments;
create index idx_attachments_task on attachments (tenant_id, task_id);
create index idx_attachments_note on attachments (tenant_id, note_id);
`;

/**
 * V44: a workspace's note templates (notes plan D3), whole set per workspace,
 * sent only when the echoed sig (`marks`, `note_templates_sig:{tenant}`) differs.
 * A new table, so no cursor drop.
 */
const V44 = `
create table if not exists note_templates (
  tenant_id         integer not null,
  id                integer not null,
  name              text    not null,
  title             text    not null,
  body              text    not null,
  viewer_can_manage integer not null default 0,
  primary key (tenant_id, id)
);
`;

/**
 * V45: nested note folders (notes plan D4) — `parent_id`, null at the top.
 * `note_folders` is a whole set, so the next pull fills it; no cursor drop.
 */
const V45 = 'alter table note_folders add column parent_id integer;';

/**
 * V46: the reader's own pin, snooze or someday per task
 * (dev-docs/2026-10-12-simpler-surface-features.md D1) — `my_reminders`' rule:
 * per person, replaced whole by a settled default-workspace pull, `tenant_id`
 * the TASK'S. One state per row. A new table, so no cursor drop.
 */
const V46 = `
create table if not exists mine_flags (
  tenant_id     integer not null,
  task_id       integer not null,
  pinned_at     text,
  snoozed_until text,
  parked        integer not null default 0,
  primary key (tenant_id, task_id)
);
`;

/**
 * V47: Home's two rows (dev-docs/2026-10-19-home-week-and-day-focus.md) — the
 * reader's top priority per day and the week's intentions, sent whole by every
 * default-workspace pull. New tables, so no cursor drop. `task_tenant_id`, not
 * `tenant_id`: neither table belongs to a workspace, and `forgetWorkspace()`
 * deletes by `tenant_id`; leaving the linked task's workspace must not delete
 * the reader's sentence.
 */
const V47 = `
create table if not exists day_priorities (
  day            text primary key,
  title          text not null,
  task_id        integer,
  task_tenant_id integer
);
create table if not exists week_intentions (
  monday   text    not null,
  position integer not null,
  title    text    not null,
  primary key (monday, position)
);
`;

/**
 * V48: the day a note is the daily note of (`notes.journal_day`, `Y-m-d`),
 * dev-docs/2026-10-29-daily-note.md. A device looks a day up with it and files
 * the note it creates on the press with it.
 *
 * ⚠️ `delete from cursors`, V26's rule: a note already held was pulled with the
 * column dropped, and is re-sent only when it changes, so every workspace is
 * pulled afresh. The server ships the column first; an older one sends none and
 * the pull stores null.
 */
const V48 = `
alter table notes add column journal_day text;
delete from cursors;
`;

/**
 * V49: a personal note (`comments.personal`), dev-docs/2026-11-10-personal-notes-on-a-task.md.
 *
 * ⚠️ `delete from cursors`, V19's rule: a note written from the web or MCP
 * before this device updated was pulled without its flag and is re-sent only
 * when it changes, so every workspace is pulled afresh. NULL is "ordinary",
 * which is what an older server's row is.
 */
const V49 = `
alter table comments add column personal integer;
delete from cursors;
`;

/** V16, skipped on a file a merge already gave the column to. */
async function addViewerCanDelete(db: Db): Promise<void> {
  const columns = await db.all<{ name: string }>('pragma table_info(attachments)');

  if (columns.some((column) => column.name === 'viewer_can_delete')) {
    return;
  }

  await db.exec(V16);
}

/**
 * Bring an empty or older database up to {@link SCHEMA_VERSION}.
 *
 * ⚠️ `user_version` RATHER THAN A TABLE OF OUR OWN, and the difference is that
 * it exists before any statement of ours has run. A version kept in a row has
 * to be read out of a table that may not be there yet, so the "is this database
 * empty" branch and the "which version is it" branch become two questions with
 * two failure modes. The pragma is zero on a file that has never been touched.
 *
 * ⚠️ AND THE WHOLE MIGRATION IS ONE TRANSACTION. A device is killed whenever
 * the OS feels like it; a half-applied schema is a database that will not open
 * again and cannot be repaired from inside the app.
 */
export async function migrate(db: Db): Promise<number> {
  await db.exec('pragma journal_mode = wal');
  await db.exec('pragma busy_timeout = 5000');

  // ⚠️ THE VERSION IS READ INSIDE THE TRANSACTION THAT ACTS ON IT. Read outside,
  // two processes opening the same file both see 0, the first takes the write
  // lock and creates the schema, and the second waits on BEGIN IMMEDIATE and
  // then runs `create table cursors` against a database that already has one —
  // so `migrate()` throws on a perfectly healthy file. The crash test already
  // opens this file from two processes; only the child dying first hides it.
  return db.tx(async () => {
    const row = await db.get<{ user_version: number }>('pragma user_version');
    const from = row ? Number(row.user_version) : 0;

    if (from >= SCHEMA_VERSION) {
      return from;
    }

    if (from < 1) {
      await db.exec(V1);
    }

    if (from < 2) {
      await db.exec(V2);
    }

    if (from < 3) {
      await db.exec(V3);
    }

    if (from < 4) {
      await db.exec(V4);
    }

    if (from < 5) {
      await db.exec(V5);
    }

    if (from < 6) {
      await db.exec(V6);
    }

    if (from < 7) {
      await db.exec(V7);
    }

    if (from < 8) {
      await db.exec(V8);
    }

    if (from < 9) {
      await db.exec(V9);
    }

    if (from < 10) {
      await db.exec(V10);
    }

    if (from < 11) {
      await db.exec(V11);
    }

    if (from < 12) {
      await db.exec(V12);
    }

    if (from < 13) {
      await db.exec(V13);
    }

    if (from < 14) {
      await db.exec(V14);
    }

    if (from < 15) {
      await db.exec(V15);
    }

    if (from < 16) {
      await addViewerCanDelete(db);
    }

    if (from < 17) {
      await db.exec(V17);
    }

    if (from < 18) {
      await db.exec(V18);
    }

    if (from < 19) {
      await db.exec(V19);
    }

    if (from < 20) {
      await db.exec(V20);
    }

    if (from < 21) {
      await db.exec(V21);
    }

    if (from < 22) {
      await db.exec(V22);
    }

    if (from < 23) {
      await db.exec(V23);
    }

    if (from < 24) {
      await db.exec(V24);
    }

    if (from < 25) {
      await db.exec(V25);
    }

    if (from < 26) {
      await db.exec(V26);
      await addFocusRunKind(db);
    }

    if (from < 27) {
      await db.exec(V27);
    }

    if (from < 28) {
      await db.exec(V28);
    }

    if (from < 29) {
      await db.exec(V29);
    }

    if (from < 30) {
      await db.exec(V30);
    }

    if (from < 31) {
      await db.exec(V31);
    }

    if (from < 32) {
      await db.exec(V32);
    }

    if (from < 33) {
      await db.exec(V33);
    }

    if (from < 34) {
      await db.exec(V34);
    }

    if (from < 35) {
      await db.exec(V35);
    }

    if (from < 36) {
      await db.exec(V36);
    }

    if (from < 37) {
      await db.exec(V37);
    }

    if (from < 38) {
      await db.exec(V38);
    }

    if (from < 39) {
      await db.exec(V39);
    }

    if (from < 40) {
      await db.exec(V40);
    }

    if (from < 41) {
      await db.exec(V41);
    }

    if (from < 42) {
      await db.exec(V42);
    }

    if (from < 43) {
      await db.exec(V43);
    }

    if (from < 44) {
      await db.exec(V44);
    }

    if (from < 45 && !(await db.all<{ name: string }>('pragma table_info(note_folders)')).some((column) => column.name === 'parent_id')) {
      await db.exec(V45);
    }

    if (from < 46) {
      await db.exec(V46);
    }

    if (from < 47) {
      await db.exec(V47);
    }

    if (from < 48) {
      await db.exec(V48);
    }

    if (from < 49) {
      await db.exec(V49);
    }

    // ⚠️ INTERPOLATED, WHICH IS SAFE ONLY BECAUSE IT IS A CONSTANT IN THIS
    // FILE. `pragma user_version = ?` is not bindable in SQLite.
    await db.exec(`pragma user_version = ${SCHEMA_VERSION}`);

    return SCHEMA_VERSION;
  });
}
