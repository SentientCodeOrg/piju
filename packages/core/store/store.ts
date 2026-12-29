/**
 * The mirror: what the server said, written down so a phone with no signal can
 * still draw it.
 *
 * ⚠️ THIS HOLDS THE SERVER'S ANSWER, AND `apply.ts` HOLDS THE READER'S EDIT ON
 * TOP OF IT. Both write to the same tables on purpose — a screen reads one
 * place — and what tells them apart is the queue: a row the queue still names
 * is a row the server has not confirmed. That is the pending marker, and it is
 * why it is a query rather than a column.
 *
 * ⚠️ A PULL IS APPLIED IN ONE TRANSACTION, INCLUDING ITS CURSOR. The cursor is
 * the claim "everything before this is in the store"; committed apart from the
 * rows it describes, a kill between the two makes that claim false in the
 * direction nothing recovers from — the next pull starts after rows that were
 * never written, and they are missing until the next unrelated `reset`.
 */

import { spaceVisitStatement, legacyVisitQueueStatement, forgetSpaceVisitsStatement } from './spaceVisits';
import type {
  ActivityRow, CommandType, CommentRow, ComposeDefaults, DependencyRow, FieldDefinitionRow, FollowerRow, FieldValueRow, FocusPreferences, HabitNotes, HabitsWire, HomeLatest, HabitWireRow, ReminderSettings, LabelLinkRow, LabelRow, NoteLabelRow, LinkRow, MineFlagRow, DayPriorityRow, WeekIntentionRow, MineLabelRow, MineLinkRow, MyReminderRow, NoteFolderRow, NoteTemplateRow, NoteRow, PersonRow, PinRow, SavedViewRow, SectionRow,
  SpaceRoleRow, SpaceRow, SyncRetentionWindow, TaskAttachmentRow, TaskRow, TimeBlockRow, TimeEntryRow, Tombstones, WorkspaceRow,
} from '../wire/types';
import { applyLocally, dropTaskWithin, replayPinOrders, replayQueue } from './apply';
import type { Db, SqlValue } from './db';
import { phaseAt, type FocusRun } from '../when/focusRun';
import { forgetCalendarFeed } from '../wire/calendarFeed';

/** What {@link applyPull} takes — `Pull` from `../wire/pull`, or a bare `SyncPage`. */
export interface Applicable {
  cursor: string;
  reset: boolean;
  spaces: SpaceRow[];
  sections: SectionRow[];
  tasks: TaskRow[];
  links: LinkRow[];
  labels: LabelRow[];
  /** Optional: a server a version behind sends none, and the chips just do not draw. */
  labelLinks?: LabelLinkRow[];
  /** Optional for the same reason: absent = an older server, leave the stored set alone. */
  noteLabels?: NoteLabelRow[];
  /** Optional, for the same reason. */
  dependencies?: DependencyRow[];
  /** Whole set, this workspace's. Optional; absent = untouched, like `fieldValues`. */
  followers?: FollowerRow[];
  /** Optional, for the same reason: no set, no pinned filter. */
  pins?: PinRow[];
  /**
   * Which board in this workspace is the reader's own, for My tasks.
   *
   * ⚠️ THREE-STATE, AND ALL THREE ARE USED. An id is "this one is yours",
   * `null` is "none here is", and `undefined` is "this server has never been
   * able to say" — the last one leaves the store's own answer untouched, so
   * the screen can tell a short list from an unanswerable one. See
   * `wire/types.ts`'s `SyncPage.personal_space_id` for why it is a field of
   * the answer rather than a column of a space row.
   */
  personalSpaceId?: number | null;
  /** Whole set. Optional, and absent ≠ empty — see the pins below. */
  spaceRoles?: SpaceRoleRow[];
  /**
   * Incremental, like tasks — upserted rather than replaced, with a tombstone
   * bucket of its own. Optional: an older server sends none.
   */
  notes?: NoteRow[];
  /** Whole set. Optional, and absent ≠ empty — see the pins above. */
  noteFolders?: NoteFolderRow[];
  /** Whole set. Optional, same reason. */
  attachments?: TaskAttachmentRow[];
  /** Incremental, like notes: upserted, with a tombstone bucket. Optional. */
  comments?: CommentRow[];
  /** Incremental, `comments`' rule (D20). Optional: a server a version behind sends none. */
  timeEntries?: TimeEntryRow[];
  /** Optional bounded history window this pull requested. */
  retention?: SyncRetentionWindow;
  /** Whole set, default workspace only. Optional. */
  blocks?: TimeBlockRow[];
  /** Whole arrangement, default workspace only. Optional; absent = untouched. See `wire/types.ts`. */
  homeCards?: { stacks: string[][]; stock: string[][] };
  /** Whole value, default workspace only. Optional; absent = untouched, like `homeCards`. */
  focusPreferences?: FocusPreferences;
  /** Whole set, default workspace only (C, D14). Optional; absent = untouched, like `focusPreferences`. */
  habits?: HabitsWire;
  /** Whole set across every workspace, default workspace only. Optional; absent = untouched, like `homeCards`. */
  mineLinks?: MineLinkRow[];
  /** The same, for the reader's own labels. */
  mineLabels?: MineLabelRow[];
  /** The same, for the reader's own reminders; kept with `MY_REMINDERS_MARK`. */
  myReminders?: MyReminderRow[];
  /** The same, for the reader's own pins and holds — no mark, no hash. */
  mineFlags?: MineFlagRow[];
  /** Whole sets, default workspace only; absent = untouched, like `focusPreferences`. */
  dayPriorities?: DayPriorityRow[];
  weekIntentions?: WeekIntentionRow[];
  /** Whole set, this workspace's, with the sig to echo (D3). Optional; absent = untouched. */
  noteTemplates?: NoteTemplateRow[];
  noteTemplatesSig?: string;
  /** Whole sets, this workspace's. Optional; absent = untouched, like `labelLinks`. */
  fieldDefinitions?: FieldDefinitionRow[];
  fieldValues?: FieldValueRow[];
  /** Whole set, this workspace's (D11). Optional; absent = untouched, like `fieldDefinitions`. */
  savedViews?: SavedViewRow[];
  /** Incremental, `comments`' rule: upserted, pruned below today − 30. Optional. */
  activity?: ActivityRow[];
  /** Drop this workspace's activity before `activity` is written. */
  activityReset?: boolean;
  /** Whole values, default workspace only; absent = untouched, like `focusPreferences`. */
  activityPeople?: Record<string, string>;
  activitySeen?: { at: string | null };
  spaceVisits?: Record<string, number>;
  composeDefaults?: ComposeDefaults;
  /** Whole value, default workspace only; absent = untouched. Kept as a mark, so no table. */
  habitNotes?: HabitNotes;
  /** `habitNotes`' rule — see `SyncPage.home_latest`. */
  homeLatest?: HomeLatest;
  /** `homeLatest`'s rule; kept as `REMINDERS_MARK`. */
  reminders?: ReminderSettings;
  tombstones: Tombstones;
}

export interface Applied {
  reset: boolean;
  spaces: number;
  sections: number;
  tasks: number;
  links: number;
  labels: number;
  labelLinks: number;
  pins: number;
  notes: number;
  noteFolders: number;
  attachments: number;
  comments: number;
  blocks?: number;
  tombstoned: number;
  /** Unsent writes laid back over the pulled rows — see {@link applyPull}. */
  replayed: number;
}

/**
 * SQLite's bound-parameter ceiling is 999; this keeps a multi-row INSERT under
 * it whatever the row is.
 *
 * ⚠️ ONE STATEMENT PER CHUNK, NOT ONE PER ROW. On `expo-sqlite` every statement
 * is a JS-to-native round trip, and a first sync writes every space, section,
 * task, link and label an account has — which was one bridge call each, on the
 * phone's JS thread, behind a spinner. The recorded fixture has two tasks, so
 * no test could feel it.
 */
const MAX_BOUND = 900;

function chunksOf<T>(rows: T[], perRow: number): T[][] {
  const size = Math.max(1, Math.floor(MAX_BOUND / Math.max(1, perRow)));
  const chunks: T[][] = [];

  for (let at = 0; at < rows.length; at += size) {
    chunks.push(rows.slice(at, at + size));
  }

  return chunks;
}

/**
 * Insert many rows in as few statements as SQLite's parameter limit allows.
 *
 * @param columns The column list, in the order `bind` returns values.
 * @param conflict The `on conflict (...) do update set ...` tail, or ''.
 */
async function insertMany<T>(
  db: Db,
  table: string,
  columns: readonly string[],
  rows: T[],
  bind: (row: T) => SqlValue[],
  conflict: string
): Promise<void> {
  if (rows.length === 0) {
    return;
  }

  const placeholders = `(${columns.map(() => '?').join(',')})`;

  for (const chunk of chunksOf(rows, columns.length)) {
    const params: SqlValue[] = [];

    for (const row of chunk) {
      params.push(...bind(row));
    }

    await db.run(
      `insert into ${table} (${columns.join(', ')}) values ${chunk.map(() => placeholders).join(',')} ${conflict}`,
      params
    );
  }
}

const bit = (value: boolean): number => (value ? 1 : 0);

/**
 * A boolean the server may not have sent at all.
 *
 * ⚠️ `undefined` BECOMES NULL, NOT `0`. `/v1` runs both ways and a server from
 * before a key sends nothing; writing `0` would record "the server said no"
 * over "the server was never asked", and the two answer My tasks differently —
 * see `schema.ts` V13 and `view/mine.ts`. `bit()` cannot do this because its
 * argument is already known.
 */
const maybeBit = (value: boolean | undefined): SqlValue => (value === undefined ? null : bit(value));

/**
 * ⚠️ `undefined` IS NOT A BOUND VALUE. A row the server sent without an
 * optional key would bind as undefined and throw at the driver rather than
 * writing NULL, which is what the absence means everywhere in this feed.
 */
const orNull = (value: string | number | null | undefined): SqlValue =>
  value === undefined ? null : value;

/**
 * This account is not in that workspace any more.
 *
 * ⚠️ THE CURSOR GOES TOO. A cursor left behind is a claim that this device has
 * pulled that workspace up to a point; rejoining later would resume from it and
 * ask for a delta the server would refuse, when what is wanted is a first pull.
 * The queue is left for the caller, which knows whether those writes can still
 * be sent (they cannot) and owes the reader a record of it — see
 * `queue.abandon()`.
 */
export async function forgetWorkspace(db: Db, tenantId: number): Promise<void> {
  await db.tx(async () => {
    await db.run('delete from local_task_trash where tenant_id = ?', [tenantId]);
    for (const table of [
      'spaces', 'sections', 'tasks', 'links', 'labels', 'label_links', 'dependencies', 'pins', 'people',
      'notes', 'note_folders', 'note_labels', 'attachments', 'comments', 'time_entries', 'time_blocks', 'history_ranges', 'home_cards',
      'space_roles', 'focus_prefs', 'focus_run', 'mine_links', 'mine_label_task', 'my_reminders', 'mine_flags', 'field_definitions', 'field_values',
      'followers', 'saved_views', 'habits', 'activity', 'note_templates',
    ]) {
      await db.run(`delete from ${table} where tenant_id = ?`, [tenantId]);
    }

    await db.run('delete from marks where name = ?', [noteTemplatesMark(tenantId)]);
    await db.run('delete from cursors where tenant_id = ?', [tenantId]);
    await db.run('delete from workspaces where tenant_id = ?', [tenantId]);
  });
}

/** Every table `forgetEverything` empties — `store.test.ts` checks it against `sqlite_master`. */
export const ERASED_TABLES = [
  'spaces', 'sections', 'tasks', 'links', 'labels', 'label_links', 'dependencies', 'pins', 'people',
  'notes', 'note_folders', 'note_labels', 'attachments', 'comments', 'time_entries', 'time_blocks',
  'cursors', 'workspaces', 'identity', 'appearance', 'appearance_unsent', 'searches', 'queue', 'dead', 'local_task_trash',
  'history_ranges', 'home_folds', 'home_cards', 'space_roles', 'focus_prefs', 'focus_run',
  'mine_links', 'mine_label_task', 'my_reminders', 'mine_flags', 'field_definitions', 'field_values', 'followers', 'saved_views', 'habits',
  // Neither belongs to a workspace (`task_tenant_id`), so `forgetWorkspace()` leaves them.
  'day_priorities', 'week_intentions',
  'activity', 'activity_seen', 'compose_prefs', 'activity_people', 'note_templates',
  // ⚠️ MARKS TOO: the Inbox's seen-at and the phone's bar (`tab_bar`) are
  // this reader's, and must not greet the next account.
  'marks',
  // Google / subscribed events by month — another person's diary.
  'calendar_feed',
] as const;

/**
 * Everything this device holds, gone.
 *
 * ⚠️ UNPAIRING HAS TO REACH THE DATABASE AND FOR A WHILE IT DID NOT. Forgetting
 * the token alone made "unpair" mean "this phone cannot talk to the server",
 * where the reader means "this phone is not signed in to that account any
 * more" — and the difference is every task, board, label, pin and queued write
 * still sitting in `piju.db` afterwards, drawn on screen the moment anybody
 * pairs again.
 *
 * ⚠️ AND THE QUEUE IS THE HALF THAT MATTERS. It is not merely stale, it is
 * ADDRESSED: a create held offline names a `space_id` in the previous
 * account's workspace and carries a `client_token`, and the next pairing's
 * first drain would send it — one person's unsent work posted into another
 * person's account, from a phone that had been handed over or sold. The screen
 * has always said "anything still waiting to go out is lost"; this is what
 * makes that sentence true rather than the opposite of true.
 *
 * ⚠️ THE CURSORS TOO, AND THAT ONE IS SUBTLER. `SyncCursor` is tenant-bound and
 * not user-bound, so a cursor minted for one reader is accepted for another in
 * the same workspace — and the feed would answer with a delta computed against
 * what the FIRST person had already seen, leaving the second silently short of
 * rows nothing would ever send again.
 *
 * ⚠️ IT DOES NOT DROP THE SCHEMA. `migrate()` has run, `user_version` is
 * correct, and re-creating the tables would put the one operation that can
 * leave an unopenable database in the path of an ordinary sign-out.
 */
export async function forgetEverything(db: Db): Promise<void> {
  forgetCalendarFeed(db);
  await db.tx(async () => {
    for (const table of ERASED_TABLES) {
      await db.run(`delete from ${table}`);
    }
  });
}

/**
 * Write down what the workspace list said.
 *
 * ⚠️ THE WHOLE SET, AND ROWS NOT IN IT GO. `GET /api/v1/workspaces` answers
 * every membership this credential has, so absence from that answer is the only
 * signal that a membership ended — the same shape `links` and `labels` take in
 * the feed. Upserting alone would leave a workspace the reader was removed from
 * in the chip row for ever, on a screen whose whole job is to say where a task
 * lives.
 *
 * ⚠️ IT DOES NOT DELETE THAT WORKSPACE'S ROWS. Reconciling a membership that
 * has ended means burying its queue as well as dropping its store, and only
 * `sync()` knows how to do both in the right order — see `forgetWorkspace` and
 * `queue.abandon()`. This writes the directory and nothing else.
 */
export async function rememberWorkspaces(db: Db, rows: WorkspaceRow[]): Promise<void> {
  await db.tx(async () => {
    const live = rows.map((row) => Number(row.id));
    const known = await db.all<{ tenant_id: number }>('select tenant_id from workspaces');

    for (const row of known) {
      if (!live.includes(Number(row.tenant_id))) {
        await db.run('delete from workspaces where tenant_id = ?', [Number(row.tenant_id)]);
      }
    }

    for (const row of rows) {
      await db.run(
        `insert into workspaces (tenant_id, name, is_default, image) values (?,?,?,?)
         on conflict (tenant_id) do update set name = excluded.name, is_default = excluded.is_default, image = excluded.image`,
        [Number(row.id), row.name, row.is_default ? 1 : 0, row.image ?? null]
      );
    }
  });
}

export interface StoredWorkspace {
  tenantId: number;
  name: string;
  isDefault: boolean;
  /** `WorkspaceRow.image` — a URL to fetch with the token, not bytes. Absent on a literal: none. */
  image?: string | null;
}

/** The workspace directory, as the last reconciliation left it. */
export async function storedWorkspaces(db: Db): Promise<StoredWorkspace[]> {
  const rows = await db.all<{ tenant_id: number; name: string; is_default: number; image: string | null }>(
    'select tenant_id, name, is_default, image from workspaces order by is_default desc, name, tenant_id'
  );

  return rows.map((row) => ({
    tenantId: Number(row.tenant_id),
    name: row.name,
    isDefault: !!row.is_default,
    image: row.image ?? null,
  }));
}

/** One of the web's saved views, as stored (D11) — {@link SavedViewRow}, camel-cased. */
export interface StoredSavedView {
  tenantId: number;
  id: number;
  spaceId: number;
  name: string;
  view: string;
  /** `CalendarWindow::MODES`, only with `view = calendar`; null is the fallback mode. */
  mode: string | null;
  scope: string | null;
  state: string;
  isDefault: boolean;
  shared: boolean;
}

/**
 * The saved views a screen may apply — `TaskSavedViewService::forMine()`
 * (`scope` set: My tasks' own, on the personal board) or `forSpace()` (one
 * board's, `scope` null) — by name, as the web's picker lists them.
 */
export async function storedSavedViews(
  db: Db, at: { mine: true } | { tenantId: number; spaceId: number },
): Promise<StoredSavedView[]> {
  const rows = await db.all<{
    tenant_id: number; id: number; space_id: number; name: string; view: string; mode: string | null;
    scope: string | null; state: string; is_default: number; shared: number;
  }>(
    'mine' in at
      ? 'select * from saved_views where scope is not null order by lower(name), id'
      : 'select * from saved_views where scope is null and tenant_id = ? and space_id = ? order by lower(name), id',
    'mine' in at ? [] : [at.tenantId, at.spaceId]
  );

  return rows.map((row) => ({
    tenantId: Number(row.tenant_id), id: Number(row.id), spaceId: Number(row.space_id), name: row.name, view: row.view,
    mode: row.mode ?? null, scope: row.scope, state: row.state, isDefault: !!row.is_default, shared: !!row.shared,
  }));
}

/**
 * The view a screen opens on when the reader has left it no state of its own —
 * `TaskSavedViewService::defaultIn()`: their own default first, else the
 * board's shared one.
 */
export function defaultSavedView(views: readonly StoredSavedView[]): StoredSavedView | null {
  return views.find((one) => one.isDefault && !one.shared) ?? views.find((one) => one.isDefault) ?? null;
}

/**
 * Where a create with no workspace lands.
 *
 * ⚠️ THE SERVER'S ANSWER, NOT A GUESS AT IT. `is_default` came from
 * `DefaultWorkspace::effectiveFor()`, which is also what a headerless write
 * resolves through — so the composer's "Lands on …" and the write agree.
 * Falling back to the first row covers a device that has a store and has not
 * yet reconciled, which is the window between a restore and the first sync.
 */
export async function defaultWorkspaceOf(db: Db): Promise<StoredWorkspace | null> {
  const all = await storedWorkspaces(db);

  return all.find((one) => one.isDefault) ?? all[0] ?? null;
}

/**
 * Write down who this workspace's tasks can be assigned to.
 *
 * ⚠️ THE WHOLE SET, AND ROWS NOT IN IT GO — the same shape as
 * {@link rememberWorkspaces} and for the same reason. A colleague losing access
 * to the last board they shared with this reader has no tombstone anywhere;
 * they simply stop being in the answer. Upserting alone would leave them in the
 * assignee filter for ever, offering a choice the server would now refuse.
 *
 * ⚠️ AND IT IS NOT PART OF A `reset`. The feed's reset means "drop this
 * workspace's rows and pull them again", and the directory is not one of those
 * rows — it comes from another endpoint with no cursor. Wiping it there would
 * blank every name on every card for the length of a full re-pull, on the phone
 * of somebody whose access has just changed, which is exactly when they most
 * want to see who is who.
 */
export async function rememberPeople(db: Db, tenantId: number, rows: PersonRow[]): Promise<void> {
  await db.tx(async () => {
    const live = rows.map((row) => Number(row.id));
    const known = await db.all<{ id: number }>('select id from people where tenant_id = ?', [tenantId]);

    for (const row of known) {
      if (!live.includes(Number(row.id))) {
        await db.run('delete from people where tenant_id = ? and id = ?', [tenantId, Number(row.id)]);
      }
    }

    for (const row of rows) {
      await db.run(
        `insert into people (tenant_id, id, name, initials, avatar, spaces) values (?,?,?,?,?,?)
         on conflict (tenant_id, id) do update set name = excluded.name, initials = excluded.initials, avatar = excluded.avatar, spaces = excluded.spaces`,
        [tenantId, Number(row.id), row.name, row.initials, row.avatar ?? null, Array.isArray(row.spaces) ? JSON.stringify(row.spaces.map(Number)) : null]
      );
    }
  });
}

/**
 * Who this device belongs to.
 *
 * ⚠️ ONE ROW, NEVER ONE PER WORKSPACE. A person is one `users` row across every
 * membership — the product says so — and a per-tenant identity would let the
 * phone believe it was two people, which would make "assigned to me" answer
 * differently depending on which workspace's directory reconciled last.
 *
 * ⚠️ IT IS NEVER CLEARED BY A SYNC THAT DID NOT LEARN ONE. An older server
 * answers without `me`; forgetting the id already held would take "mine" away
 * from a reader who has it, to no purpose. Only unpairing clears it.
 */
export async function rememberMe(db: Db, person: PersonRow | null): Promise<void> {
  if (!person) {
    return;
  }

  await db.run(
    `insert into identity (who, id, name, initials) values (1,?,?,?)
     on conflict (who) do update set id = excluded.id, name = excluded.name, initials = excluded.initials`,
    [Number(person.id), person.name, person.initials]
  );
}

/** The reader, or null on a device that has not yet reconciled a directory. */
export async function storedMe(db: Db): Promise<PersonRow | null> {
  const row = await db.get<{ id: number; name: string; initials: string }>(
    'select id, name, initials from identity where who = 1'
  );

  return row ? { id: Number(row.id), name: row.name, initials: row.initials } : null;
}

/** The Inbox's "you have seen this far". */
export const INBOX_MARK = 'inbox_seen';

/**
 * How far a screen has already shown its reader, or null if it never has.
 *
 * ⚠️ LOCAL TO THIS DEVICE AND NOT ON THE WIRE, which is a known limitation
 * rather than a decision — see `marks` in `schema.ts` and capability follow-on
 * 6 in `dev-docs/2026-09-21-client-ui-parity.md`. A second phone shows the same
 * news again.
 */
export async function readMark(db: Db, name: string): Promise<string | null> {
  const row = await db.get<{ at: string }>('select at from marks where name = ?', [name]);

  return row ? row.at : null;
}

export async function writeMark(db: Db, name: string, at: string): Promise<void> {
  await db.run(
    'insert into marks (name, at) values (?, ?) on conflict (name) do update set at = excluded.at',
    [name, at]
  );
}

/**
 * How this account likes to look, written down so the app opens right.
 *
 * ⚠️ HELD LOCALLY BECAUSE OF THE FIRST FRAME. The answer lives on the server —
 * it is the row the web's Appearance tab writes — but a phone that asked the
 * network for it would open in light, get an answer a second later and repaint,
 * which is exactly the flash every dark-mode implementation is judged on.
 */
/** The optional look fields beyond theme/accent, camel-cased column-side. */
export interface OptionalLook {
  highContrast?: boolean;
  density?: string;
  muteColours?: boolean;
  reduceMotion?: boolean;
  textSize?: string;
  pureBlack?: boolean;
  /** The reader's default post-it colour (V35). */
  postitColour?: string;
}

const OPTIONAL_LOOK_COLUMNS: Record<keyof OptionalLook, string> = {
  highContrast: 'high_contrast',
  density: 'density',
  muteColours: 'mute_colours',
  reduceMotion: 'reduce_motion',
  textSize: 'text_size',
  pureBlack: 'pure_black',
  postitColour: 'postit_colour',
};

function boolish(value: unknown): number {
  return value ? 1 : 0;
}

/** `undefined` in, `undefined` out — the column is never touched. Bools become 0/1. */
function optionalValue(field: keyof OptionalLook, look: OptionalLook): string | number | undefined {
  const raw = look[field];

  if (raw === undefined) {
    return undefined;
  }

  return field === 'density' || field === 'textSize' || field === 'postitColour' ? raw as string : boolish(raw);
}

/**
 * ⚠️ A FIELD LEFT `undefined` LEAVES ITS COLUMN ALONE, IT NEVER WRITES A
 * DEFAULT OVER WHAT WAS THERE. `apps/desktop/src/look.ts`'s `saveLook` calls
 * this knowing only theme and accent — it has no opinion on the other four —
 * and a write that defaulted a missing field to off would silence a `true`
 * this same row already held. Built dynamically rather than as 2^5 branches:
 * only the columns a caller actually named join the `insert`/`update` list,
 * and every column left out keeps whatever the table's default or the
 * existing row already says.
 */
export async function rememberAppearance(
  db: Db,
  look: { theme: string; accent: string } & OptionalLook
): Promise<void> {
  const columns = ['theme', 'accent'];
  const params: (string | number)[] = [look.theme, look.accent];

  for (const field of Object.keys(OPTIONAL_LOOK_COLUMNS) as (keyof OptionalLook)[]) {
    const value = optionalValue(field, look);

    if (value !== undefined) {
      columns.push(OPTIONAL_LOOK_COLUMNS[field]);
      params.push(value);
    }
  }

  const sets = columns.map((column) => `${column} = excluded.${column}`).join(', ');

  await db.alone([{
    sql: `insert into appearance (who, ${columns.join(', ')}) values (1,${columns.map(() => '?').join(',')})
     on conflict (who) do update set ${sets}`,
    params,
  }]);
}

/**
 * Null until something has been chosen or synced — the caller uses the
 * product's own. Every optional field defaults to the setting's own default
 * (false, `'comfortable'`, `'default'`): a row stored before its own V had no
 * answer, which is exactly what that default means.
 */
export async function storedAppearance(
  db: Db
): Promise<{ theme: string; accent: string } & Required<OptionalLook> | null> {
  const row = await db.get<{
    theme: string; accent: string; high_contrast: number | null;
    density: string | null; mute_colours: number | null; reduce_motion: number | null; text_size: string | null;
    pure_black: number | null; postit_colour: string | null;
  }>('select theme, accent, high_contrast, density, mute_colours, reduce_motion, text_size, pure_black, postit_colour from appearance where who = 1');

  return row
    ? {
      theme: row.theme, accent: row.accent,
      highContrast: Number(row.high_contrast) === 1,
      density: row.density ?? 'comfortable',
      muteColours: Number(row.mute_colours) === 1,
      reduceMotion: Number(row.reduce_motion) === 1,
      textSize: row.text_size ?? 'default',
      pureBlack: Number(row.pure_black) === 1,
      postitColour: row.postit_colour ?? 'yellow',
    }
    : null;
}

/**
 * Remember that this reader folded a Home card shut, or opened it again.
 *
 * ⚠️ IT IS NOT SYNCED AND IT IS NOT OWED TO ANYBODY. Unlike the look above,
 * no server row corresponds to this: the web keeps the same fact in its own
 * `localStorage`, per browser. So there is no `_unsent` twin and no PATCH —
 * writing the row IS the whole operation.
 *
 * ⚠️ AND IT IS NOT A `touch()`. A fold changes nothing any view queries, so
 * the caller writes this and repaints itself rather than bumping the
 * revision every list on the screen re-queries on.
 */
export async function rememberHomeFold(db: Db, name: string, open: boolean): Promise<void> {
  await db.alone([{
    sql: `insert into home_folds (name, open) values (?,?)
     on conflict (name) do update set open = excluded.open`,
    params: [name, open ? 1 : 0],
  }]);
}

/** Only the cards the reader has actually changed; anything absent is open. */
export async function storedHomeFolds(db: Db): Promise<Record<string, boolean>> {
  const rows = await db.all<{ name: string; open: number }>('select name, open from home_folds');

  return Object.fromEntries(rows.map((row) => [row.name, Number(row.open) === 1]));
}

/**
 * The stored Home arrangement, or null on a device that has never pulled the
 * default workspace's feed.
 *
 * ⚠️ NO `tenantId` PARAMETER, LIKE {@link storedMe}. The feed sends this field
 * for the default workspace alone, so at most one row can ever exist — the
 * caller does not know which tenant it belongs to until this answers, which is
 * why the tenant id rides in the return value rather than being asked for.
 */
export async function storedHomeCards(
  db: Db
): Promise<{ tenantId: number; stacks: string[][]; stock: string[][] } | null> {
  const row = await db.get<{ tenant_id: number; stacks: string; stock: string }>(
    'select tenant_id, stacks, stock from home_cards limit 1'
  );

  if (!row) {
    return null;
  }

  return {
    tenantId: Number(row.tenant_id),
    stacks: JSON.parse(row.stacks) as string[][],
    stock: JSON.parse(row.stock) as string[][],
  };
}

/** The stored Focus settings, camel-cased, and whose row they sit under. */
export interface StoredFocusPrefs {
  tenantId: number;
  focusMinutes: number;
  breakMinutes: number;
  logTime: boolean;
  chosen: boolean;
  defaultFocusMinutes: number;
  defaultBreakMinutes: number;
}

/**
 * The reader's Focus settings, or null on a device the feed has never told —
 * the screen then uses the web's defaults (25/5, no logging). No `tenantId`
 * parameter, {@link storedHomeCards}' reason.
 */
export async function storedFocusPrefs(db: Db): Promise<StoredFocusPrefs | null> {
  const row = await db.get<{
    tenant_id: number; focus_minutes: number; break_minutes: number; log_time: number; chosen: number;
    default_focus_minutes: number; default_break_minutes: number;
  }>('select * from focus_prefs limit 1');

  return row
    ? {
      tenantId: Number(row.tenant_id),
      focusMinutes: Number(row.focus_minutes),
      breakMinutes: Number(row.break_minutes),
      logTime: Number(row.log_time) === 1,
      chosen: Number(row.chosen) === 1,
      defaultFocusMinutes: Number(row.default_focus_minutes),
      defaultBreakMinutes: Number(row.default_break_minutes),
    }
    : null;
}

/** A stored habit: its wire row, `days` decoded to codes, plus the day `days[0]` names. */
export type StoredHabit = Omit<HabitWireRow, 'days'> & { days: (number | null)[]; from: string; tenantId: number; archived?: boolean };

/** Set to '1' when the account has Habits switched off — a mark, so no table changes. */
const HABITS_OFF_MARK = 'habits_off';

/** The account's stash currency — `habits.currency`, EUR when absent. */
const HABITS_CURRENCY_MARK = 'habits_currency';

export async function habitsCurrency(db: Db): Promise<string> {
  return (await readMark(db, HABITS_CURRENCY_MARK)) || 'EUR';
}

/** Whether the account has Habits on — true until a feed says otherwise. */
export async function habitsEnabled(db: Db): Promise<boolean> {
  return (await readMark(db, HABITS_OFF_MARK)) !== '1';
}

/** Today's note per habit — `habit_notes`, a mark holding its JSON. */
export const HABIT_NOTES_MARK = 'habit_notes';

/** The stored `habit_notes`, or an empty one before a pull has said. */
export async function storedHabitNotes(db: Db): Promise<HabitNotes> {
  const raw = await readMark(db, HABIT_NOTES_MARK);

  return raw ? JSON.parse(raw) as HabitNotes : { day: '', notes: {} };
}

/** `home_latest`, a mark holding its JSON. */
export const HOME_LATEST_MARK = 'home_latest';

/** The stored `home_latest`, or an empty one before a pull has said. */
export async function storedHomeLatest(db: Db): Promise<HomeLatest> {
  const raw = await readMark(db, HOME_LATEST_MARK);

  return raw ? JSON.parse(raw) as HomeLatest : { assigned: [], demo_spaces: [], space_cards: {} };
}

/** `reminders` (zone, all-day hour, push), a mark holding its JSON; absent until a pull says. */
export const REMINDERS_MARK = 'reminders';

/**
 * Set once a pull has sent `my_reminders`: from then on `wantedReminders()`
 * reads that table, and before it rings nothing. The local
 * `tasks.reminder_offset_minutes` column stays (no schema bump), and every
 * task upsert nulls it since R3, so no reader draws a stale offset from it.
 */
export const MY_REMINDERS_MARK = 'my_reminders';

/**
 * The note-templates sig this store last took for a workspace (D3), echoed on
 * the next pull. ⚠️ NOT DROPPED ON `reset`: neither is the table — the sig alone
 * says whether the set is current.
 */
const noteTemplatesMark = (tenantId: number): string => `note_templates_sig:${tenantId}`;

/** What `pull` echoes as `note_templates_sig`: the held sig, or '0' before any. */
export async function noteTemplatesSigFor(db: Db, tenantId: number): Promise<string> {
  return (await readMark(db, noteTemplatesMark(tenantId))) ?? '0';
}

/** The stored `reminders`, or null before a pull (or an older server) has said. */
export async function storedReminderSettings(db: Db): Promise<ReminderSettings | null> {
  const raw = await readMark(db, REMINDERS_MARK);

  return raw ? JSON.parse(raw) as ReminderSettings : null;
}

/** The reader's habits in the server's order — empty on a device the feed has never told. */
export async function storedHabits(db: Db): Promise<StoredHabit[]> {
  const rows = await db.all<{ tenant_id: number; data: string }>('select tenant_id, data from habits order by position');

  return rows.map((row) => ({ ...(JSON.parse(row.data) as Omit<StoredHabit, 'tenantId'>), tenantId: Number(row.tenant_id) }));
}

/**
 * The stored run whatever its phase, over ones included — what the filing
 * rules read. A screen wants {@link storedFocusRun}.
 */
export async function readFocusRun(db: Db): Promise<FocusRun | null> {
  const row = await db.get<{
    tenant_id: number; task_id: number; client_token: string; minutes: number; break_minutes: number;
    started_at: number; focus_ends_at: number; break_ends_at: number; filed: number; kind: string;
  }>('select * from focus_run where id = 1');

  return row
    ? {
      tenantId: Number(row.tenant_id),
      taskId: Number(row.task_id),
      clientToken: row.client_token,
      minutes: Number(row.minutes),
      breakMinutes: Number(row.break_minutes),
      startedAt: Number(row.started_at),
      focusEndsAt: Number(row.focus_ends_at),
      breakEndsAt: Number(row.break_ends_at),
      filed: Number(row.filed) === 1,
      // `V27`'s own default: a row this column predates reads as `'focus'`, the kind every run was before this.
      kind: row.kind === 'drawer' ? 'drawer' : 'focus',
    }
    : null;
}

/**
 * The live run — focus or break phase — or null. ⚠️ A RUN WHOSE BREAK HAS
 * ENDED IS NOT ANSWERED: it is over, and forces nothing on the screen (D5).
 */
export async function storedFocusRun(db: Db, now = Date.now()): Promise<FocusRun | null> {
  const run = await readFocusRun(db);

  return run && phaseAt(run, now) !== 'over' ? run : null;
}

/** Write the one run, replacing whatever was there. */
export async function saveFocusRun(db: Db, run: FocusRun): Promise<void> {
  await db.run(
    `insert or replace into focus_run (id, tenant_id, task_id, client_token, minutes, break_minutes,
                                       started_at, focus_ends_at, break_ends_at, filed, kind)
     values (1,?,?,?,?,?,?,?,?,?,?)`,
    [
      run.tenantId, run.taskId, run.clientToken, run.minutes, run.breakMinutes,
      run.startedAt, run.focusEndsAt, run.breakEndsAt, bit(run.filed), run.kind,
    ]
  );
}

/**
 * Drop the run. ⚠️ WITH A TOKEN, ONLY THAT RUN: a filing pass that awaited
 * between reading the run and clearing it must not delete a newer run saved in
 * the meantime. Bare, whatever is there.
 */
export async function clearFocusRun(db: Db, clientToken?: string): Promise<void> {
  await (clientToken === undefined
    ? db.run('delete from focus_run')
    : db.run('delete from focus_run where client_token = ?', [clientToken]));
}

/** Mark that run's focus phase settled — scoped by token, {@link clearFocusRun}'s reason; never resurrects a cleared run. */
export async function markFocusRunFiled(db: Db, clientToken: string): Promise<void> {
  await db.run('update focus_run set filed = 1 where client_token = ?', [clientToken]);
}

/**
 * A look the reader chose that the server has not heard yet.
 *
 * ⚠️ THIS IS WHAT STOPS THE NEXT SYNC UNDOING A TAP MADE IN A TUNNEL. The
 * choice is drawn and stored the moment it is made; its PATCH is best-effort.
 * When that PATCH got no answer, the sync that followed asked the server, was
 * told the desk's old look, and wrote it over the reader's — so the sync now
 * sends whatever is held here BEFORE it asks, and asks only once it has landed.
 *
 * ⚠️ THE WHOLE LOOK, NOT THE FIELD THAT CHANGED. Two taps in one lift ride
 * collapse into one row, and the server keeps its own other three answers
 * either way, because the PATCH names only theme and accent.
 */
/**
 * ⚠️ A FIELD LEFT `undefined` KEEPS WHATEVER WAS ALREADY OWED, `rememberAppearance`'s
 * OWN REASON — an accent tap that knows nothing about the other four must not
 * erase one of them still waiting from before it. Every optional column on
 * `appearance_unsent` is nullable with no default (V32/V33), so the raw
 * value — including a real `null` for "unknown" — goes straight into
 * `excluded.<column>`, and `coalesce` on the update falls back to the row's
 * own column rather than to a default.
 */
export async function holdUnsentLook(
  db: Db,
  look: { theme: string; accent: string } & OptionalLook
): Promise<void> {
  const columns = Object.keys(OPTIONAL_LOOK_COLUMNS) as (keyof OptionalLook)[];
  const dbColumns = columns.map((field) => OPTIONAL_LOOK_COLUMNS[field]);
  const params = [look.theme, look.accent, ...columns.map((field) => optionalValue(field, look) ?? null)];
  const sets = [
    'theme = excluded.theme', 'accent = excluded.accent',
    ...dbColumns.map((column) => `${column} = coalesce(excluded.${column}, appearance_unsent.${column})`),
  ];

  await db.run(
    `insert into appearance_unsent (who, theme, accent, ${dbColumns.join(', ')}) values (1,?,?,${dbColumns.map(() => '?').join(',')})
     on conflict (who) do update set ${sets.join(', ')}`,
    params
  );
}

/** Every optional field is `undefined` when nothing has ever said — never defaulted. */
export async function unsentLook(
  db: Db
): Promise<{ theme: string; accent: string } & { [K in keyof OptionalLook]: OptionalLook[K] } | null> {
  const row = await db.get<{
    theme: string; accent: string; high_contrast: number | null;
    density: string | null; mute_colours: number | null; reduce_motion: number | null; text_size: string | null;
    pure_black: number | null; postit_colour: string | null;
  }>('select theme, accent, high_contrast, density, mute_colours, reduce_motion, text_size, pure_black, postit_colour from appearance_unsent where who = 1');

  if (!row) {
    return null;
  }

  return {
    theme: row.theme, accent: row.accent,
    highContrast: row.high_contrast === null ? undefined : Number(row.high_contrast) === 1,
    density: row.density ?? undefined,
    muteColours: row.mute_colours === null ? undefined : Number(row.mute_colours) === 1,
    reduceMotion: row.reduce_motion === null ? undefined : Number(row.reduce_motion) === 1,
    textSize: row.text_size ?? undefined,
    pureBlack: row.pure_black === null ? undefined : Number(row.pure_black) === 1,
    postitColour: row.postit_colour ?? undefined,
  };
}

export async function clearUnsentLook(db: Db): Promise<void> {
  await db.run('delete from appearance_unsent');
}

/**
 * How many searches this device remembers.
 *
 * ⚠️ SHORT ON PURPOSE. A history is a shortcut back to something typed
 * minutes ago, not a record of everything anybody has ever looked for — and on
 * a screen where it sits above the results, a long one is in the way of the
 * thing it is offering to find.
 */
export const SEARCHES_KEPT = 8;

/**
 * Remember what was searched for.
 *
 * ⚠️ ON SUBMIT AND NEVER ON A KEYSTROKE, which is the caller's business and the
 * reason this takes a whole query rather than watching one. Recording as
 * somebody types fills the list with the prefixes of one word.
 */
export async function rememberSearch(db: Db, query: string, now = Date.now()): Promise<void> {
  const q = query.trim();

  if (q === '') {
    return;
  }

  await db.alone([
    {
      sql: 'insert into searches (q, at) values (?,?) on conflict (q) do update set at = excluded.at',
      params: [q, now],
    },
    // ⚠️ PRUNED HERE RATHER THAN AT READ TIME, so the table cannot grow without
    // bound on a device nobody ever reads the list on.
    {
      sql: `delete from searches where q not in (
         select q from searches order by at desc limit ${SEARCHES_KEPT})`,
    },
  ]);
}

/** Newest first — the one somebody just typed is the one they want again. */
export async function recentSearches(db: Db): Promise<string[]> {
  const rows = await db.all<{ q: string }>(
    `select q from searches order by at desc limit ${SEARCHES_KEPT}`
  );

  return rows.map((row) => row.q);
}

export async function forgetSearches(db: Db): Promise<void> {
  await db.run('delete from searches');
}

/** Drop one remembered search, leaving the rest of the history untouched. */
export async function forgetSearch(db: Db, query: string): Promise<void> {
  await db.run('delete from searches where q = ?', [query.trim()]);
}

/**
 * The directory, as the last reconciliation left it.
 *
 * ⚠️ ACROSS WORKSPACES BY DEFAULT, DEDUPLICATED ON THE ID. One person can be in
 * two of this reader's workspaces, and a card names them by an id that means
 * the same person in both — so a list that carried them twice would draw two
 * chips for one colleague on a screen that spans memberships, which My tasks
 * and Search both do.
 */
/** Binds (space, tenant, space): the person sees the board, or nobody's `spaces` names it yet. */
export const SEES_BOARD = 'spaces is null or ? in (select value from json_each(spaces))'
  + ' or not exists (select 1 from people seen, json_each(seen.spaces) where seen.tenant_id = ? and json_each.value = ?)';

export async function storedPeople(db: Db, tenantId?: number, spaceId?: number): Promise<PersonRow[]> {
  // `spaceId`: only who can see that board — `SpaceController::assignableAdmins()`,
  // the web picker's rule and what `TaskService::assign()` accepts. A row with
  // no `spaces` (older server) is not filtered: the roster is what it had before.
  // Nor is a board nobody lists yet (made offline, or since the last people pull).
  const onBoard = spaceId === undefined ? '' : ` and (${SEES_BOARD})`;
  const rows = await db.all<{ id: number; name: string; initials: string; avatar: string | null }>(
    tenantId === undefined
      ? 'select id, min(name) as name, min(initials) as initials, min(avatar) as avatar from people group by id order by name, id'
      : `select id, name, initials, avatar from people where tenant_id = ?${onBoard} order by name, id`,
    tenantId === undefined ? [] : spaceId === undefined ? [tenantId] : [tenantId, spaceId, tenantId, spaceId]
  );

  return rows.map((row) => ({ id: Number(row.id), name: row.name, initials: row.initials, avatar: row.avatar }));
}

/**
 * The id a locally-minted task ended up with, once the server has settled it.
 *
 * ⚠️ FOUND BY `client_token`, NEVER BY THE LOCAL ID. `adopt()` renames the row
 * from `-seq` to the id the server gave it, so afterwards the local id names
 * nothing at all — and the one thing that must act on the REAL task is an
 * attachment upload, which is a request rather than a queue row and therefore
 * cannot be replayed against a name only this device knows.
 *
 * ⚠️ AND IT ANSWERS null WHILE THE CREATE IS STILL LOCAL, which is a state the
 * caller has to be able to tell apart from "gone". A negative id means the
 * server has not seen it yet; the caller says so rather than uploading against
 * a row nobody can find.
 */
export async function realIdFor(db: Db, tenantId: number, clientToken: string): Promise<number | null> {
  const row = await db.get<{ id: number }>(
    'select id from tasks where tenant_id = ? and client_token = ?',
    [tenantId, clientToken]
  );

  const id = row ? Number(row.id) : null;

  return id !== null && id > 0 ? id : null;
}

export async function cursorFor(db: Db, tenantId: number): Promise<string | null> {
  const row = await db.get<{ cursor: string }>('select cursor from cursors where tenant_id = ?', [tenantId]);

  return row ? row.cursor : null;
}

/** Every workspace this device has ever pulled — one cursor each, which is §3's rule. */
export async function knownWorkspaces(db: Db): Promise<number[]> {
  const rows = await db.all<{ tenant_id: number }>('select tenant_id from cursors order by tenant_id');

  return rows.map((row) => Number(row.tenant_id));
}

/**
 * Whether this device has actually READ the workspaces it belongs to — which
 * is the only ground a screen has for drawing "there is none of this".
 *
 * ⚠️ A CURSOR, NEVER A CLOCK. A screen used to ask "has a sync finished in
 * this process?", which is three different wrong answers at once. `sync()`
 * pulls one workspace at a time and the mobile host stamps its clock in a
 * `finally`, so a run whose SECOND pull threw still looked finished — and Home
 * then said "nothing is waiting for your approval" about a workspace it had
 * never read. The identity is no better a proxy: `rememberMe` happens AFTER
 * the pull, inside a `try` that swallows a server with no `/api/v1/people` at
 * all. And a clock held in a process is gone the moment the app is killed, so
 * a phone that had synced for months opened offline claiming it held nothing.
 *
 * A cursor row is none of those things: it is written inside the transaction
 * that applied a pull, one per workspace, and it is on disk. `workspaces` is
 * reconciled BEFORE the first pull of a sync (see `sync()`'s own note), so a
 * membership with no cursor beside it is exactly "known about, not yet read".
 *
 * ⚠️ AND AN EMPTY DEVICE IS `false`, NOT VACUOUSLY TRUE. Before the first
 * reconciliation there are no memberships either, and "every one of nothing
 * has been read" is the fabricated empty list this exists to prevent.
 */
export async function pulledEveryWorkspace(db: Db): Promise<boolean> {
  const row = await db.get<{ known: number; pulled: number }>(
    `select count(*) as known,
            count(c.tenant_id) as pulled
       from workspaces w
       left join cursors c on c.tenant_id = w.tenant_id`
  );

  return row !== null && Number(row.known) > 0 && Number(row.pulled) === Number(row.known);
}

/** One explicit completed-history interval the desktop has fetched. */
export interface HistoryRange {
  from: string;
  to: string;
}

/**
 * The ranges are evidence, not a derived view of task rows — see V11.
 *
 * Ordered dates make callers' coverage checks deterministic without making an
 * assumption that ranges were inserted in any particular order.
 */
export async function knownHistoryRanges(db: Db, tenantId: number): Promise<HistoryRange[]> {
  const rows = await db.all<{ from_date: string; to_date: string }>(
    `select from_date, to_date from history_ranges
     where tenant_id = ? order by from_date, to_date`,
    [tenantId]
  );

  return rows.map((row) => ({ from: row.from_date, to: row.to_date }));
}

/**
 * Remember an interval only after its pull has committed. The primary key
 * makes a retry harmless: a completed request may lose its response before
 * the caller learns that it succeeded.
 */
export async function rememberHistoryRange(db: Db, tenantId: number, range: HistoryRange): Promise<void> {
  await db.run(
    `insert into history_ranges (tenant_id, from_date, to_date) values (?,?,?)
     on conflict (tenant_id, from_date, to_date) do nothing`,
    [tenantId, range.from, range.to]
  );
}

/**
 * Write one completed pull into the store.
 *
 * ⚠️ TAKES A COMPLETED WALK, NEVER A PAGE. `pull()` is what follows `more` to
 * exhaustion and keeps the last page's whole `links` and `labels`; applying a
 * single page would write a truncated set as though it were the whole one, and
 * absence from that set is this feed's tombstone. Half a set is therefore a
 * mass delete.
 */
export async function applyPull(
  db: Db, tenantId: number, pull: Applicable, now = Date.now(),
  options: { advanceCursor?: boolean } = {},
): Promise<Applied> {
  return db.tx(async () => {
    if (pull.reset) {
      for (const table of [
        'spaces', 'sections', 'tasks', 'links', 'labels', 'label_links', 'pins',
        'notes', 'note_folders', 'note_labels', 'attachments', 'comments', 'time_entries', 'history_ranges',
        // ⚠️ NEITHER FOCUS TABLE. A reset pull must not end a live run, and one
        // whose feed left `focus_preferences` out (the server could not read
        // it) must not wipe the prefs and silently stop filing: absent means
        // leave alone. `applyPull` replaces the row below when the field is sent.
        'dependencies', 'time_blocks', 'home_cards', 'space_roles', 'field_definitions', 'field_values', 'followers',
        'saved_views', 'activity',
        // ⚠️ NOT `mine_links`/`mine_label_task`: they arrive only in the
        // DEFAULT workspace's answer, so another workspace's reset would drop
        // its tasks' placements with nothing in its own answer to put them
        // back. The default answer replaces them whole; a dropped task's row
        // joins to nothing.
      ]) {
        await db.run(`delete from ${table} where tenant_id = ?`, [tenantId]);
      }
    }

    await insertMany(
      db,
      'spaces',
      ['tenant_id', 'id', 'name', 'color', 'icon', 'icon_emoji', 'icon_url', 'visibility', 'archived_at', 'updated_at'],
      pull.spaces,
      (space) => [
        tenantId, space.id, space.name, orNull(space.color), orNull(space.icon),
        orNull(space.icon_emoji), orNull(space.icon_url), space.visibility,
        orNull(space.archived_at), orNull(space.updated_at),
      ],
      `on conflict (tenant_id, id) do update set
         name = excluded.name, color = excluded.color, icon = excluded.icon,
         icon_emoji = excluded.icon_emoji, icon_url = excluded.icon_url,
         visibility = excluded.visibility, archived_at = excluded.archived_at,
         updated_at = excluded.updated_at`
    );

    // ⚠️ WRITTEN ACROSS THE WHOLE WORKSPACE FROM THE ANSWER'S OWN FIELD, NEVER
    // OFF A SPACE ROW. `spaces` is delivered by row mtime, and a deploy moves
    // no mtime: a device that has already synced pulls `spaces: []` for ever,
    // so a marker carried on the row would reach a new install and no existing
    // one. The column here is local storage for a whole-set fact — every row
    // in the workspace is answered on every pull that carries the field, which
    // is also why `personal_user_id` changing hands needs no tombstone.
    //
    // ⚠️ AND `undefined` TOUCHES NOTHING. A server from before the field
    // cannot be asked, and NULL is what My tasks reads as "not been told" —
    // see `schema.ts` V13 and `view/mine.ts`. `null` is an answer: no board
    // here is the reader's own, and every row is set to 0 to say so.
    if (pull.personalSpaceId !== undefined) {
      await db.run(
        'update spaces set is_personal_mine = (id is ?) where tenant_id = ?',
        [pull.personalSpaceId, tenantId]
      );
    }

    await insertMany(
      db,
      'sections',
      ['tenant_id', 'id', 'space_id', 'name', 'rank', 'is_done_section', 'wip_limit', 'color', 'description', 'updated_at'],
      pull.sections,
      (section) => [
        tenantId, section.id, section.space_id, section.name, section.rank,
        bit(section.is_done_section), orNull(section.wip_limit), orNull(section.color), orNull(section.description),
        orNull(section.updated_at),
      ],
      `on conflict (tenant_id, id) do update set
         space_id = excluded.space_id, name = excluded.name, rank = excluded.rank,
         is_done_section = excluded.is_done_section, wip_limit = excluded.wip_limit, color = excluded.color,
         description = excluded.description, updated_at = excluded.updated_at`
    );

    const readerId = (await db.get<{ id: number }>('select id from identity where who = 1'))?.id ?? null;

    await insertMany(
      db,
      'tasks',
      [
        'tenant_id', 'id', 'space_id', 'parent_task_id', 'title', 'description', 'client_token',
        'type', 'assigned_to', 'start_date', 'due_date', 'due_time', 'duration_minutes',
        'priority', 'completed_at', 'updated_at', 'recurrence', 'approval_status',
        'created_at', 'created_by',
      ],
      pull.tasks,
      (task) => [
        tenantId, task.id, task.space_id, orNull(task.parent_task_id), task.title,
        orNull(task.description), orNull(task.client_token), task.type,
        orNull(task.assigned_to), orNull(task.start_date), orNull(task.due_date),
        orNull(task.due_time), orNull(task.duration_minutes),
        task.priority,
        orNull(task.completed_at), orNull(task.updated_at),
        // ⚠️ `undefined` (a server a version behind) MUST NOT ERASE A ROW
        // ALREADY HELD — but this is an upsert, not a per-field `update`, so
        // the column is stamped every time a task row is upserted at all.
        // V26's own `delete from cursors` is what makes that safe: it forces
        // every task to arrive again, from a server that is now new enough to
        // answer both keys, before this branch is ever reached for it.
        task.recurrence === undefined ? null : (task.recurrence === null ? null : JSON.stringify(task.recurrence)),
        task.approval_status === undefined ? null : orNull(task.approval_status),
        // V27's pair, the same `undefined` rule and the same cursor reset.
        // Epoch seconds stored as ISO 8601, like every other stamp here; an
        // absent raiser next to a `created_at` is the reader (`TaskRow`).
        // (A row read back out of this store already holds the ISO string.)
        typeof task.created_at === 'number' ? new Date(task.created_at * 1000).toISOString() : orNull(task.created_at),
        task.created_by !== undefined ? task.created_by : task.created_at === undefined ? null : readerId,
      ],
      `on conflict (tenant_id, id) do update set
         space_id = excluded.space_id, parent_task_id = excluded.parent_task_id,
         title = excluded.title, description = excluded.description,
         client_token = excluded.client_token, type = excluded.type,
         assigned_to = excluded.assigned_to, start_date = excluded.start_date,
         due_date = excluded.due_date, due_time = excluded.due_time,
         duration_minutes = excluded.duration_minutes,
         reminder_offset_minutes = null,
         priority = excluded.priority, completed_at = excluded.completed_at,
         updated_at = excluded.updated_at, recurrence = excluded.recurrence,
         approval_status = excluded.approval_status,
         created_at = excluded.created_at, created_by = excluded.created_by`
    );

    // ⚠️ REPLACED WHOLE, NEVER MERGED. `links` and `labels` carry no timestamp
    // and are sent complete on every pull precisely because absence from the
    // set IS the delete — see `TaskSyncFeed`'s header. Upserting them one by
    // one would keep a link the server has removed for ever, which draws a card
    // on a board it is no longer on.
    await db.run('delete from links where tenant_id = ?', [tenantId]);

    await insertMany(
      db,
      'links',
      ['tenant_id', 'task_id', 'space_id', 'section_id', 'rank', 'is_home', 'is_listed'],
      pull.links,
      (link) => [
        tenantId, link.task_id, link.space_id, orNull(link.section_id), link.rank,
        bit(link.is_home),
        // Null where the server said nothing — see `maybeBit`. This set is
        // deleted and rewritten whole, so there is no old value to preserve.
        maybeBit(link.is_listed),
      ],
      ''
    );

    await db.run('delete from labels where tenant_id = ?', [tenantId]);

    await insertMany(
      db,
      'labels',
      ['tenant_id', 'id', 'space_id', 'name', 'color'],
      pull.labels,
      (label) => [tenantId, label.id, orNull(label.space_id), label.name, orNull(label.color)],
      ''
    );

    // ⚠️ REPLACED WHOLE TOO, AND ONLY WHEN THE SERVER SENT ONE. The pivot has
    // no timestamp, so absence from the set is the removal — but a server a
    // version behind sends no set at all, and clearing the table on that would
    // strip every chip off every card because the feed said nothing. Absent and
    // empty are different claims here exactly as they are in a `base` map.
    // ⚠️ AND ONLY WHEN THE SERVER SENT ONE, for the same reason as the labels
    // below: absent and empty are different claims, and clearing on absent
    // would unpin everything because an older server said nothing.
    if (pull.pins !== undefined) {
      await db.run('delete from pins where tenant_id = ?', [tenantId]);

      await insertMany(
        db,
        'pins',
        ['tenant_id', 'space_id', 'rank'],
        pull.pins,
        (pin) => [tenantId, pin.space_id, pin.rank],
        ''
      );
    }

    // ⚠️ AND THE ROLES, THE SAME WAY. Absent is an older server, whose drawer
    // answers `canEdit: null`; clearing on absent would turn "cannot say" into
    // "may do nothing".
    if (pull.spaceRoles !== undefined) {
      await db.run('delete from space_roles where tenant_id = ?', [tenantId]);

      await insertMany(
        db,
        'space_roles',
        ['tenant_id', 'space_id', 'role'],
        pull.spaceRoles,
        (one) => [tenantId, one.space_id, one.role],
        ''
      );
    }

    if (pull.labelLinks !== undefined) {
      await db.run('delete from label_links where tenant_id = ?', [tenantId]);

      await insertMany(
        db,
        'label_links',
        ['tenant_id', 'task_id', 'label_id'],
        pull.labelLinks,
        (link) => [tenantId, link.task_id, link.label_id],
        ''
      );
    }

    if (pull.dependencies !== undefined) {
      await db.run('delete from dependencies where tenant_id = ?', [tenantId]);

      await insertMany(
        db,
        'dependencies',
        ['tenant_id', 'blocker_task_id', 'blocked_task_id', 'blocker_open'],
        pull.dependencies,
        (dep) => [tenantId, dep.blocker_task_id, dep.blocked_task_id, dep.blocker_open ? 1 : 0],
        ''
      );
    }

    // Followers: `label_links`' rule, in the feed's (the web's) order.
    if (pull.followers !== undefined) {
      await db.run('delete from followers where tenant_id = ?', [tenantId]);
      await insertMany(db, 'followers', ['tenant_id', 'task_id', 'user_id'], pull.followers,
        (f) => [tenantId, f.task_id, f.user_id], '');
    }

    // Custom fields: `label_links`' rule, both whole sets of this workspace.
    if (pull.fieldDefinitions !== undefined) {
      await db.run('delete from field_definitions where tenant_id = ?', [tenantId]);
      await insertMany(db, 'field_definitions', ['tenant_id', 'id', 'space_id', 'name', 'type', 'template_key', 'options', 'rank'],
        pull.fieldDefinitions,
        (f) => [tenantId, f.id, f.space_id, f.name, f.type, orNull(f.template_key), orNull(f.options), f.rank], '');
    }

    // Saved views (D11): `field_definitions`' rule, this workspace's whole set.
    if (pull.savedViews !== undefined) {
      await db.run('delete from saved_views where tenant_id = ?', [tenantId]);
      // ⚠️ AND THE SAME IDS UNDER ANY OTHER WORKSPACE. A view queued under a
      // wrong guess (`viewTenant`) is adopted there; the server's copy lands
      // here. Ids are global, so one id is one view — held once.
      for (const id of pull.savedViews.map((v) => v.id)) {
        await db.run('delete from saved_views where id = ? and tenant_id <> ?', [id, tenantId]);
      }
      await insertMany(db, 'saved_views', ['tenant_id', 'id', 'space_id', 'name', 'view', 'mode', 'scope', 'state', 'is_default', 'shared'],
        pull.savedViews,
        (v) => [tenantId, v.id, v.space_id, v.name, v.view, orNull(v.mode), orNull(v.scope), v.state, bit(v.is_default), bit(v.shared)], '');
    }

    if (pull.fieldValues !== undefined) {
      await db.run('delete from field_values where tenant_id = ?', [tenantId]);
      await insertMany(db, 'field_values', ['tenant_id', 'task_id', 'field_id', 'value'], pull.fieldValues,
        (v) => [tenantId, v.task_id, v.field_id, v.value], '');
    }

    // A note's labels: `label_links`' rule — this workspace's whole set.
    if (pull.noteLabels !== undefined) {
      await db.run('delete from note_labels where tenant_id = ?', [tenantId]);
      await insertMany(db, 'note_labels', ['tenant_id', 'note_id', 'label_id'], pull.noteLabels,
        (one) => [tenantId, one.note_id, one.label_id], '');
    }

    // ⚠️ NOTES ARE UPSERTED, NOT REPLACED, BECAUSE THEY WALK INCREMENTALLY.
    // The server sends the ones that changed since the cursor; deleting the
    // table first would drop every note nobody has touched, which is nearly all
    // of them, and the only way back would be a `reset`.
    await insertMany(
      db,
      'notes',
      ['tenant_id', 'id', 'space_id', 'folder_id', 'title', 'body', 'rank', 'pinned_at', 'updated_at', 'postit_colour', 'updated_by', 'journal_day'],
      pull.notes ?? [],
      (note) => [
        tenantId, note.id, note.space_id, orNull(note.folder_id), note.title,
        orNull(note.body), note.rank ?? '', orNull(note.pinned_at), orNull(note.updated_at), orNull(note.postit_colour),
        orNull(note.updated_by), orNull(note.journal_day),
      ],
      `on conflict (tenant_id, id) do update set
         space_id = excluded.space_id, folder_id = excluded.folder_id, title = excluded.title,
         body = excluded.body, rank = excluded.rank, pinned_at = excluded.pinned_at,
         updated_at = excluded.updated_at, postit_colour = excluded.postit_colour, updated_by = excluded.updated_by,
         journal_day = excluded.journal_day`
    );

    // Note templates (D3): whole set, only when the server's sig differed.
    if (pull.noteTemplates !== undefined && pull.noteTemplatesSig !== undefined) {
      await db.run('delete from note_templates where tenant_id = ?', [tenantId]);
      await insertMany(db, 'note_templates', ['tenant_id', 'id', 'name', 'title', 'body', 'viewer_can_manage'], pull.noteTemplates,
        (one) => [tenantId, one.id, one.name, one.title, one.body, bit(one.viewer_can_manage)], '');
      await writeMark(db, noteTemplatesMark(tenantId), pull.noteTemplatesSig);
    }

    if (pull.noteFolders !== undefined) {
      await db.run('delete from note_folders where tenant_id = ?', [tenantId]);

      await insertMany(
        db,
        'note_folders',
        ['tenant_id', 'id', 'space_id', 'parent_id', 'name', 'rank', 'published'],
        pull.noteFolders,
        (folder) => [tenantId, folder.id, folder.space_id, folder.parent_id ?? null, folder.name, folder.rank ?? '', folder.published ? 1 : 0],
        ''
      );
    }

    // ⚠️ REPLACED WHOLE, LIKE THE PINS. That table has no `updated_at` and no
    // `deleted_at` — a file is uploaded and destroyed and the row goes with the
    // bytes — so absence from the set is the only way a removal arrives.
    if (pull.attachments !== undefined) {
      await db.run('delete from attachments where tenant_id = ?', [tenantId]);

      await insertMany(
        db,
        'attachments',
        ['tenant_id', 'id', 'task_id', 'note_id', 'comment_id', 'filename', 'original_name', 'mime_type', 'size_bytes', 'created_at', 'viewer_can_delete'],
        pull.attachments,
        (one) => [
          tenantId, one.id, orNull(one.task_id), orNull(one.note_id), orNull(one.comment_id), one.filename, one.original_name,
          orNull(one.mime_type), one.size_bytes, orNull(one.created_at),
          // ⚠️ NULL FOR A SERVER THAT HAS NEVER SAID, which is a different fact
          // from `0` and reads the same way on screen: no control. `undefined`
          // here is an older deployment, not a refusal.
          one.viewer_can_delete === undefined ? null : (one.viewer_can_delete ? 1 : 0),
        ],
        ''
      );
    }

    // ⚠️ UPSERTED LIKE THE NOTES, AND FOR THE SAME REASON. The server sends the
    // comments that changed since the cursor; emptying the table first would
    // drop every one nobody has touched — which on a thread is nearly all of
    // them — and the only way back would be a `reset`.
    await insertMany(
      db,
      'comments',
      ['tenant_id', 'id', 'task_id', 'user_id', 'body', 'created_at', 'edited_at', 'reactions', 'personal'],
      pull.comments ?? [],
      (one) => [
        tenantId, one.id, one.task_id, orNull(one.user_id), one.body ?? '',
        orNull(one.created_at), orNull(one.edited_at),
        // ⚠️ NULL FOR A SERVER THAT NEVER SENT THE KEY, NEVER '[]' — see V19.
        one.reactions === undefined ? null : JSON.stringify(one.reactions),
        one.personal ? 1 : null,
      ],
      `on conflict (tenant_id, id) do update set
         task_id = excluded.task_id, user_id = excluded.user_id, body = excluded.body,
          created_at = excluded.created_at, edited_at = excluded.edited_at,
          reactions = excluded.reactions, personal = excluded.personal`
    );

    // ⚠️ UPSERTED LIKE THE COMMENTS, AND FOR THE SAME REASON (D20): the server
    // sends the entries that changed since the cursor, so emptying the table
    // first would drop every one nobody has touched.
    await insertMany(
      db,
      'time_entries',
      ['tenant_id', 'id', 'task_id', 'user_id', 'minutes', 'entry_date', 'note'],
      pull.timeEntries ?? [],
      (one) => [tenantId, one.id, one.task_id, one.user_id, one.minutes, orNull(one.entry_date), orNull(one.note)],
      `on conflict (tenant_id, id) do update set
         task_id = excluded.task_id, user_id = excluded.user_id, minutes = excluded.minutes,
         entry_date = excluded.entry_date, note = excluded.note`
    );

    // ⚠️ REPLACED WHOLE, AND IT IS THE FIRST BUCKET A HISTORY PULL CAN SHRINK.
    // Whole-set buckets apply as `delete from ... where tenant_id = ?` then reinsert;
    // because a history pull narrows the calendar window, the store writes down the
    // requested window and replaces `where tenant_id = ? and block_date between ? and ?`.
    if (pull.blocks !== undefined) {
      if (pull.retention?.calendarFrom && pull.retention?.calendarTo) {
        await db.run(
          'delete from time_blocks where tenant_id = ? and block_date between ? and ?',
          [tenantId, pull.retention.calendarFrom, pull.retention.calendarTo]
        );
      } else {
        await db.run('delete from time_blocks where tenant_id = ?', [tenantId]);
      }

      await insertMany(
        db,
        'time_blocks',
        ['tenant_id', 'id', 'task_id', 'title', 'block_date', 'start_time', 'duration_minutes', 'completed_at'],
        pull.blocks,
        (block) => [
          tenantId, block.id, orNull(block.task_id), orNull(block.title),
          block.block_date, block.start_time, block.duration_minutes, orNull(block.completed_at),
        ],
        // ⚠️ AN UPSERT, AND IT IS THE ONLY WHOLE-SET BUCKET THAT NEEDS ONE.
        // Every other one empties the whole tenant scope first, so a primary
        // key collision is impossible; this one deletes a SUBSET, keyed on the
        // LOCAL `block_date`. A block whose stored date is outside the window
        // while the server's copy is inside it survives that delete, and a bare
        // insert then raises on `(tenant_id, id)` — inside `applyPull`'s single
        // transaction, so the whole pull is lost and every later pull repeats
        // it. Reachable by moving a block on the web from below the calendar
        // floor into this month.
        `on conflict (tenant_id, id) do update set
           task_id = excluded.task_id, title = excluded.title, block_date = excluded.block_date,
           start_time = excluded.start_time, duration_minutes = excluded.duration_minutes,
           completed_at = excluded.completed_at`
      );

      // ⚠️ AND WHAT IS STILL BELOW THE FLOOR AFTERWARDS, BECAUSE THE FLOOR
      // ROLLS AND THE BOUNDED DELETE ABOVE CANNOT REACH UNDER IT. `windowFor`
      // puts `calendarFrom` at today−12 months and moves it forward every day;
      // a block that drops below it and is then deleted on the web is named by
      // no later pull and matched by no later delete, so it stays on disk for
      // ever. The reader dials the range back, sees it, drags it, and the
      // server answers 404 about a row it destroyed months ago.
      //
      // ⚠️ AFTER THE INSERT, NOT BEFORE. Run first, it would delete the stale
      // row a block dragged up from below the floor still occupies — and take
      // the `on conflict` above out of the only path that exercises it, which
      // is the collision `store.test.ts`'s drift test was written for.
      //
      // ⚠️ AND NEVER ON A HISTORY PULL. `hydrateHistory` is the one caller that
      // passes `advanceCursor: false`, and it narrows `calendarFrom` to the
      // interval it asked for: swept on that pull, hydrating Jan 2024 would
      // erase the Dec 2023 rows a previous hydration committed. An ORDINARY
      // pull cannot do that — `sync()` widens its window with `includeHistory`
      // to cover every range this device has hydrated, so nothing hydrated is
      // ever below its floor.
      if (options.advanceCursor !== false && pull.retention?.calendarFrom) {
        await db.run(
          'delete from time_blocks where tenant_id = ? and block_date < ?',
          [tenantId, pull.retention.calendarFrom]
        );
      }
    }

    // ⚠️ REPLACED WHOLE, LIKE THE PINS, AND FOR THE SAME REASON — one row, sent
    // whole every time the server has anything to say about it. `undefined`
    // leaves the stored row exactly where it is: a server a version behind, or
    // any workspace besides the default one, simply never mentions this field.
    //
    // ⚠️ DELETE-THEN-INSERT, NOT AN UPSERT ON `tenant_id`. `home_cards` is
    // per-person, not per-workspace: the field only ever arrives for the
    // default workspace, so at most one row may exist. An upsert keyed on
    // `tenant_id` leaves the OLD tenant's row in place when the reader's
    // default workspace changes — the new tenant_id doesn't conflict with it,
    // so both rows survive and `storedHomeCards`'s bare `limit 1` can keep
    // answering the stale one forever.
    if (pull.homeCards !== undefined) {
      await db.run('delete from home_cards');
      await db.run(
        'insert into home_cards (tenant_id, stacks, stock) values (?,?,?)',
        [tenantId, JSON.stringify(pull.homeCards.stacks), JSON.stringify(pull.homeCards.stock)]
      );
    }

    // `home_cards`' rule and its reason: one person's row, delete-then-insert.
    if (pull.focusPreferences !== undefined) {
      const prefs = pull.focusPreferences;

      await db.run('delete from focus_prefs');
      await db.run(
        `insert into focus_prefs (tenant_id, focus_minutes, break_minutes, log_time, chosen,
                                  default_focus_minutes, default_break_minutes) values (?,?,?,?,?,?,?)`,
        [
          tenantId, prefs.focus_minutes, prefs.break_minutes, bit(prefs.log_time), bit(prefs.chosen),
          prefs.default_focus_minutes, prefs.default_break_minutes,
        ]
      );
    }

    // `focus_prefs`' rule: one person's set, delete-then-insert with no tenant
    // filter; the queued `habit.checkin`s are laid back on by `replayQueue`.
    if (pull.habits !== undefined) {
      const { from, rows } = pull.habits;

      await writeMark(db, HABITS_OFF_MARK, pull.habits.enabled === false ? '1' : '');
      await writeMark(db, HABITS_CURRENCY_MARK, pull.habits.currency ?? '');
      await db.run('delete from habits');
      for (const [position, row] of rows.entries()) {
        const days = row.days === '' ? [] : row.days.split(',').map((code) => (code === '' ? null : Number(code)));
        await db.run('insert into habits (tenant_id, id, position, data) values (?,?,?,?)', [tenantId, row.id, position, JSON.stringify({ ...row, from, days })]);
      }
    }

    // ⚠️ `home_cards`' RULE, EXCEPT THAT THE ROWS NAME TASKS IN EVERY
    // WORKSPACE: the default answer is the whole set, so everything goes and
    // what it says is written. Then any OTHER workspace's queued placement or
    // label write is laid back on top — `replayQueue` below replays this
    // workspace's queue only, and without this a task elsewhere would jump
    // back to its old section until that workspace's own pull.
    if (pull.mineLinks !== undefined || pull.mineLabels !== undefined) {
      if (pull.mineLinks !== undefined) {
        await db.run('delete from mine_links');
        await insertMany(db, 'mine_links', ['tenant_id', 'task_id', 'section_id', 'rank'], pull.mineLinks,
          (row) => [row.tenant_id, row.task_id, orNull(row.section_id), row.rank], 'on conflict do nothing');
      }

      if (pull.mineLabels !== undefined) {
        await db.run('delete from mine_label_task');
        await insertMany(db, 'mine_label_task', ['tenant_id', 'task_id', 'label_id'], pull.mineLabels,
          (row) => [row.tenant_id, row.task_id, row.label_id], 'on conflict do nothing');
      }

      // ⚠️ ONLY THE PLACEMENT/LABEL COMMANDS, NOT THE WHOLE QUEUE. Replaying
      // every queued command for another workspace here would re-apply rows
      // that workspace's own pull hasn't touched — a queued task.update or
      // task.complete would be laid down early, ahead of the pull that is
      // actually meant to reconcile it. In `seq` order, like `replayQueue`.
      const elsewhereRows = await db.all<{ tenant_id: number; seq: number; type: string; args: string; at: number }>(
        `select tenant_id, seq, type, args, at from queue
         where tenant_id <> ? and type in ('task.place', 'task.mine_labels') order by seq`,
        [tenantId]
      );

      for (const row of elsewhereRows) {
        await applyLocally(
          db,
          Number(row.tenant_id),
          Number(row.seq),
          row.type as CommandType,
          JSON.parse(row.args) as Record<string, unknown>,
          new Date(Number(row.at)).toISOString()
        );
      }
    }

    // `mine_links`' rule: the whole set across every workspace, then any OTHER
    // workspace's queued `task.reminders` laid back on (this one's is
    // `replayQueue`'s).
    if (pull.myReminders !== undefined) {
      await db.run('delete from my_reminders');
      await insertMany(db, 'my_reminders', ['tenant_id', 'task_id', 'offset_minutes', 'at'], pull.myReminders,
        (row) => [row.tenant_id, row.task_id, orNull(row.offset), orNull(row.at)], '');
      await writeMark(db, MY_REMINDERS_MARK, '1');

      const elsewhere = await db.all<{ tenant_id: number; seq: number; args: string; at: number }>(
        "select tenant_id, seq, args, at from queue where tenant_id <> ? and type = 'task.reminders' order by seq",
        [tenantId]
      );

      for (const row of elsewhere) {
        await applyLocally(db, Number(row.tenant_id), Number(row.seq), 'task.reminders',
          JSON.parse(row.args) as Record<string, unknown>, new Date(Number(row.at)).toISOString());
      }
    }

    // `my_reminders`' rule for the reader's pins and holds, then EVERY
    // still-queued `task.flags` laid back on — another workspace's here, this
    // one's by `replayQueue` — so an unsent flag survives the whole set.
    if (pull.mineFlags !== undefined) {
      await db.run('delete from mine_flags');
      await insertMany(db, 'mine_flags', ['tenant_id', 'task_id', 'pinned_at', 'snoozed_until', 'parked'], pull.mineFlags,
        (row) => [row.tenant_id, row.task_id, orNull(row.pinned_at), orNull(row.snoozed_until), row.parked ? 1 : 0], 'on conflict do nothing');

      const elsewhere = await db.all<{ tenant_id: number; seq: number; args: string; at: number }>(
        "select tenant_id, seq, args, at from queue where tenant_id <> ? and type = 'task.flags' order by seq",
        [tenantId]
      );

      for (const row of elsewhere) {
        await applyLocally(db, Number(row.tenant_id), Number(row.seq), 'task.flags',
          JSON.parse(row.args) as Record<string, unknown>, new Date(Number(row.at)).toISOString());
      }
    }

    // Home's two rows: whole sets from the default answer, so the queue is
    // laid back on by `replayQueue` below (both commands queue only under the
    // default workspace). `task_tenant_id`, never `tenant_id` — see V47.
    if (pull.dayPriorities !== undefined) {
      await db.run('delete from day_priorities');
      await insertMany(db, 'day_priorities', ['day', 'title', 'task_id', 'task_tenant_id'], pull.dayPriorities,
        (row) => [row.day, row.title, orNull(row.task_id), orNull(row.tenant_id)], 'on conflict do nothing');
    }
    if (pull.weekIntentions !== undefined) {
      await db.run('delete from week_intentions');
      await insertMany(db, 'week_intentions', ['monday', 'position', 'title'], pull.weekIntentions,
        (row) => [row.monday, row.position, row.title], 'on conflict do nothing');
    }

    // ⚠️ UPSERTED, NEVER REPLACED: the feed walks it by its own mark and
    // re-reads a few seconds behind it, so a row may arrive twice. Pruned to
    // the thirty days the feed keeps. A task tombstone below deletes none of
    // these — a task restored from the bin gets its history back.
    if (pull.activityReset === true) {
      await db.run('delete from activity where tenant_id = ?', [tenantId]);
    }
    if (pull.activity !== undefined) {
      await insertMany(db, 'activity', ['tenant_id', 'id', 'task_id', 'space_id', 'actor_id', 'type', 'at', 'text'], pull.activity,
        (row) => [tenantId, row.id, orNull(row.task_id), orNull(row.space_id), orNull(row.actor_id), row.type, row.at, row.text],
        `on conflict (tenant_id, id) do update set task_id = excluded.task_id, space_id = excluded.space_id,
           actor_id = excluded.actor_id, type = excluded.type, at = excluded.at, text = excluded.text`);
      await db.run('delete from activity where tenant_id = ? and at < ?', [tenantId, activityFloor(now)]);
    }

    // `focus_prefs`' rule for all three: one person's, replaced whole.
    if (pull.activityPeople !== undefined) {
      await db.run('delete from activity_people');
      await insertMany(db, 'activity_people', ['id', 'name'], Object.entries(pull.activityPeople),
        ([id, name]) => [Number(id), name], '');
    }
    // Replaced whole; a queued `habit.note` is laid back on by `replayQueue`.
    if (pull.habitNotes !== undefined) {
      await writeMark(db, HABIT_NOTES_MARK, JSON.stringify(pull.habitNotes));
    }
    if (pull.homeLatest !== undefined) {
      await writeMark(db, HOME_LATEST_MARK, JSON.stringify(pull.homeLatest));
    }
    if (pull.reminders !== undefined) {
      await writeMark(db, REMINDERS_MARK, JSON.stringify(pull.reminders));
    }
    if (pull.spaceVisits !== undefined) {
      const legacy = legacyVisitQueueStatement();
      await db.run(legacy.sql, legacy.params);
      await writeMark(db, 'space-visits', JSON.stringify(pull.spaceVisits));
      // This person-wide value includes pending visits in OTHER workspaces too.
      const visits = await db.all<{ tenant_id: number; type: string; args: string }>("select tenant_id, type, args from queue where type in ('space.visit', 'space.visits.forget') order by seq");
      for (const visit of visits) {
        const args = JSON.parse(visit.args);
        const statement = visit.type === 'space.visits.forget' ? forgetSpaceVisitsStatement(args.visits)
          : spaceVisitStatement(`${visit.tenant_id}:${args.space_id}`, Number(args.at));
        await db.run(statement.sql, statement.params);
      }
    }
    if (pull.activitySeen !== undefined) {
      await db.run('insert or replace into activity_seen (id, at) values (1, ?)', [pull.activitySeen.at]);
    }
    if (pull.composeDefaults !== undefined) {
      const c = pull.composeDefaults;

      await db.run(
        'insert or replace into compose_prefs (id, work_start, work_end, duration, priority, due, chosen) values (1,?,?,?,?,?,?)',
        [c.work_start, c.work_end, c.duration, c.priority, c.due, bit(c.chosen)]
      );
    }

    let tombstoned = 0;

    for (const id of pull.tombstones.space ?? []) {
      await db.run('delete from spaces where tenant_id = ? and id = ?', [tenantId, id]);
      // ⚠️ AND EVERYTHING THAT HUNG OFF IT. The feed tombstones the space and
      // says nothing about its sections and links, because on the server they
      // went with it. A client that deletes only the named row keeps orphan
      // sections that no board will ever draw and no later page will ever
      // mention again.
      await db.run('delete from sections where tenant_id = ? and space_id = ?', [tenantId, id]);
      await db.run('delete from links where tenant_id = ? and space_id = ?', [tenantId, id]);
      await db.run('delete from pins where tenant_id = ? and space_id = ?', [tenantId, id]);
      await db.run('delete from space_roles where tenant_id = ? and space_id = ?', [tenantId, id]);
      // ⚠️ AND THE NOTES AND FOLDERS FILED IN IT, for the reason the sections
      // and links above go: the feed tombstones the space and says nothing
      // about what was inside, because on the server it went with it.
      await db.run('delete from notes where tenant_id = ? and space_id = ?', [tenantId, id]);
      await db.run('delete from note_folders where tenant_id = ? and space_id = ?', [tenantId, id]);
      // ⚠️ AND NOT THE THREADS, DELIBERATELY. A comment hangs off a TASK, and
      // this block does not delete tasks either — a card can live on several
      // boards, so losing one board is not losing the card. Cascading comments
      // here would strip the conversation off a task that is still in the
      // store and still drawn on another board; they go when their task goes,
      // which is the `task` bucket below.
      tombstoned += 1;
    }

    for (const id of pull.tombstones.section ?? []) {
      await db.run('delete from sections where tenant_id = ? and id = ?', [tenantId, id]);
      tombstoned += 1;
    }

    // ⚠️ A TRANSFER OUT ARRIVES HERE TOO. `task_departures` rides this bucket
    // on the server, one id per task in the subtree that left, so nothing
    // new is needed to drop it — see `forgetDepartedTask` for the acting device.
    for (const id of pull.tombstones.task ?? []) {
      await dropTaskWithin(db, tenantId, id);
      tombstoned += 1;
    }

    // ⚠️ NOTES HAVE A TOMBSTONE BUCKET AND THE OTHER TWO DO NOT, because notes
    // walk incrementally: a row that merely stops appearing is indistinguishable
    // from one nobody has touched, which is nearly all of them.
    for (const id of pull.tombstones.note ?? []) {
      await db.run('delete from notes where tenant_id = ? and id = ?', [tenantId, id]);
      tombstoned += 1;
    }

    for (const id of pull.tombstones.comment ?? []) {
      await db.run('delete from comments where tenant_id = ? and id = ?', [tenantId, id]);
      tombstoned += 1;
    }

    // `comment`'s own bucket and reason: `time_entries` walks incrementally too (D20).
    for (const id of pull.tombstones.time_entry ?? []) {
      await db.run('delete from time_entries where tenant_id = ? and id = ?', [tenantId, id]);
      tombstoned += 1;
    }

    // Explicit history is a separate cursorless walk. Advancing the normal
    // cursor from it would lose that cursor's known-space revocation evidence.
    if (options.advanceCursor !== false) {
      await db.run(
        `insert into cursors (tenant_id, cursor, pulled_at) values (?,?,?)
         on conflict (tenant_id) do update set cursor = excluded.cursor, pulled_at = excluded.pulled_at`,
        [tenantId, pull.cursor, now]
      );
    }

    // ⚠️ THE REPLAY IS PART OF APPLYING A PULL, NOT SOMETHING THE CALLER OWES.
    // Everything above is the server's answer, and the queue is what this
    // device knows that the server does not — so the store is only correct with
    // both, and the window between them is a store that has silently reverted
    // the reader's unsent edits. It used to be one line in `sync()`, which made
    // every other caller of this function wrong by omission: the whole-set link
    // replacement above wipes the links a locally created task was drawn with,
    // so a pull without a replay orphans every offline card from its board
    // while leaving the task row in place, visible nowhere.
    const replayed = await replayQueue(db, tenantId);

    // The rail is one order across workspaces: a reorder queued in ANOTHER
    // workspace re-ranked these pins too — see `replayPinOrders`.
    if (pull.pins !== undefined) {
      await replayPinOrders(db);
    }

    return {
      reset: pull.reset,
      spaces: pull.spaces.length,
      sections: pull.sections.length,
      tasks: pull.tasks.length,
      links: pull.links.length,
      labels: pull.labels.length,
      labelLinks: pull.labelLinks?.length ?? 0,
      pins: pull.pins?.length ?? 0,
      notes: pull.notes?.length ?? 0,
      noteFolders: pull.noteFolders?.length ?? 0,
      attachments: pull.attachments?.length ?? 0,
      comments: pull.comments?.length ?? 0,
      blocks: pull.blocks?.length,
      tombstoned,
      replayed,
    };
  });
}

/**
 * The oldest instant the activity record keeps: the start of this device's
 * day thirty days ago, in the feed's own `…+00:00` shape so it compares as text.
 */
export function activityFloor(now: number): string {
  const day = new Date(now);

  return new Date(day.getFullYear(), day.getMonth(), day.getDate() - 30).toISOString().slice(0, 19) + '+00:00';
}

/** The reader's seen mark, or null when never seen (or never told). */
export async function storedActivitySeen(db: Db): Promise<string | null> {
  return (await db.get<{ at: string | null }>('select at from activity_seen where id = 1'))?.at ?? null;
}

/** `{id: name}` for the activity record's people. */
export async function storedActivityPeople(db: Db): Promise<Map<number, string>> {
  const rows = await db.all<{ id: number; name: string }>('select id, name from activity_people');

  return new Map(rows.map((row) => [Number(row.id), row.name]));
}

/** Plan's compose defaults, or null before a pull has said. */
export async function storedComposePrefs(db: Db): Promise<ComposeDefaults | null> {
  const row = await db.get<{ work_start: number | null; work_end: number | null; duration: number | null; priority: string | null; due: string | null; chosen: number }>(
    'select work_start, work_end, duration, priority, due, chosen from compose_prefs where id = 1'
  );

  return row ? { ...row, chosen: Number(row.chosen) === 1 } : null;
}

// ------------------------------------------------------------- readers

export interface StoredTask extends TaskRow {
  tenant_id: number;
}

export async function spaces(db: Db, tenantId?: number): Promise<(SpaceRow & { tenant_id: number })[]> {
  const where = tenantId === undefined ? '' : 'where tenant_id = ?';
  const params: SqlValue[] = tenantId === undefined ? [] : [tenantId];

  return db.all(`select * from spaces ${where} order by tenant_id, name, id`, params);
}

/** One board's sections, in the order the switcher draws them. */
export async function sections(db: Db, tenantId: number, spaceId: number): Promise<(SectionRow & { tenant_id: number })[]> {
  // ⚠️ ORDERED BY THE RANK'S OWN BYTES, exactly as `board()` orders its cards
  // and for exactly the same reason — see that function's header.
  return db.all(
    'select * from sections where tenant_id = ? and space_id = ? order by rank, id',
    [tenantId, spaceId]
  );
}

export async function task(db: Db, tenantId: number, id: number): Promise<StoredTask | null> {
  return db.get<StoredTask>('select * from tasks where tenant_id = ? and id = ?', [tenantId, id]);
}

/**
 * One board's cards, in the order the reader sees them.
 *
 * ⚠️ THE RANK IS ORDERED BY THE DATABASE'S OWN BYTE COMPARISON, WHICH IS WHAT
 * `compareRanks` DOES AND WHAT POSTGRES DOES. SQLite's default `BINARY`
 * collation on a TEXT column compares bytes, so the three agree — which is the
 * only reason a board drawn from this table matches one drawn from the server.
 * A `COLLATE NOCASE` anywhere near this column breaks that silently: base-36
 * ranks are lower-case, so it would look identical until the day one is not.
 */
export async function board(
  db: Db,
  tenantId: number,
  spaceId: number
): Promise<(StoredTask & { section_id: number | null; rank: string; is_home: number })[]> {
  return db.all(
    `select t.*, l.section_id, l.rank, l.is_home
       from links l
       join tasks t on t.tenant_id = l.tenant_id and t.id = l.task_id
      where l.tenant_id = ? and l.space_id = ?
      order by l.section_id is null, l.section_id, l.rank, t.id`,
    [tenantId, spaceId]
  );
}

/**
 * Every custom field this store holds, and every answer — for field columns,
 * filters and grouping on a list that spans workspaces (My tasks). Definitions
 * in each board's own order; `options` stays the wire's JSON string.
 * `space_id` 0 is a board the reader cannot see: fold its answers by
 * `template_key`, never draw it as a column or filter of its own.
 */
export async function customFields(db: Db): Promise<{
  definitions: (FieldDefinitionRow & { tenant_id: number })[];
  values: (FieldValueRow & { tenant_id: number })[];
}> {
  return {
    definitions: await db.all('select * from field_definitions order by tenant_id, space_id, rank, id'),
    values: await db.all('select * from field_values order by tenant_id, task_id, field_id'),
  };
}
