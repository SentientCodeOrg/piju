/**
 * Every payload shape `/api/v1` answers with.
 *
 * ⚠️ THESE NAMES ARE PINNED ON THE SERVER, NOT HERE.
 * `piju:tests/Feature/ApiContractTest.php` asserts the exact key SET of every
 * shape below, so a rename fails there. This file is the client half of that
 * contract and must be edited in the same breath — a type that has drifted from
 * it compiles perfectly and decodes nothing.
 */

// --------------------------------------------------------------- the feed

/**
 * Optional bounds for an offline task feed. Dates are `Y-m-d` in UTC so a
 * desktop can request the same deterministic history on its first pull and
 * every later refresh.
 */
export interface SyncRetentionWindow {
  retainCompletedSince: string;
  calendarFrom: string;
  calendarTo: string;
}

export interface SpaceRow {
  id: number;
  name: string;
  color: string | null;
  /** The class — the fallback for a client that knows neither of the next two. */
  icon: string | null;
  icon_emoji: string | null;
  icon_url: string | null;
  visibility: string;
  archived_at: string | null;
  updated_at: string | null;
}

export interface SectionRow {
  id: number;
  space_id: number;
  name: string;
  /** Base-36 fractional rank. Compare with `compareRanks`, never numerically. */
  rank: string;
  is_done_section: boolean;
  /** How many cards the column means to hold (V25). Absent from a server older than the field. */
  wip_limit?: number | null;
  /** A palette `#rrggbb`, or null (V25). */
  color?: string | null;
  /** What the column is for (V25). */
  description?: string | null;
  updated_at: string | null;
}

export interface TaskRow {
  id: number;
  space_id: number;
  parent_task_id: number | null;
  title: string;
  description: string | null;
  /** The client's own idempotency token, globally unique — set when this client made the row. */
  client_token: string | null;
  type: string;
  assigned_to: number | null;
  /** `Y-m-d`, not ISO 8601. */
  start_date: string | null;
  /** `Y-m-d`, not ISO 8601. */
  due_date: string | null;
  due_time: string | null;
  duration_minutes: number | null;
  priority: string;
  completed_at: string | null;
  updated_at: string | null;
  /**
   * The drawer's repeat shape, `TaskRecurrenceService::wire()`, or null for a
   * task that does not repeat (mobile web-parity D1). Optional: a server a
   * version behind sends no such key, which the store must not read as "no
   * longer repeats" — see `store/schema.ts` V26.
   */
  recurrence?: RecurrenceRule | null;
  /**
   * `Task::APPROVAL_OUTCOMES` or null — set only on an `approval` task, and
   * absent from a server that predates D5, same rule as `recurrence`.
   */
  approval_status?: string | null;
  /**
   * When it was raised, in EPOCH SECONDS, and by whom — D10's creator/created
   * keys (schema V27). `created_by` is ABSENT when the raiser is the reader
   * (the feed's size saving) and null when nobody; an older server sends
   * neither key.
   */
  created_at?: number | null;
  created_by?: number | null;
}

/**
 * One of the web's saved views the reader may apply (D11, read-only) — their
 * own or a shared one (`shared`), on a board they can see. `scope` set is a
 * My tasks view on the personal board, null the board's own. `state` is
 * `ViewState::canonical()`'s query string: `sort`, `group` and the filters.
 */
export interface SavedViewRow {
  id: number;
  space_id: number;
  name: string;
  view: string;
  /** `CalendarWindow::MODES` — only with `view = calendar`, absent when none. */
  mode?: string;
  scope: string | null;
  state: string;
  is_default: boolean;
  shared: boolean;
}

/** `TaskRecurrenceService::wire()` — the drawer's Repeat row, and `RecurrenceRequest`'s own keys. */
export interface RecurrenceRule {
  frequency: string;
  interval: number;
  weekdays: string;
  mode: string;
  ends_on: string | null;
  max_occurrences: number | null;
}

/**
 * Where a card sits. Carries no timestamp at all, which is why the feed sends
 * every link every time.
 */
export interface LinkRow {
  task_id: number;
  space_id: number;
  section_id: number | null;
  rank: string;
  is_home: boolean;
  /**
   * Whether this board draws the task as a row of its own.
   *
   * ⚠️ NOT `is_home`, AND NOT A PERMISSION. A sub-task carried onto a board
   * with its parent gets a row here at `is_listed = false`: readable,
   * reachable, drawn UNDER its parent and never as a card. My tasks' personal
   * half is `is_listed` AND `parent_task_id is null`, and the two clauses have
   * to agree — see `MyTaskQuery::tasks()`.
   *
   * ⚠️ OPTIONAL FOR THE SAME REASON AS {@link SyncPage.personal_space_id}: a
   * server from before this key sends nothing, and `undefined` is "never said"
   * rather than "not listed". It can ride the row where the other cannot,
   * because this set is sent whole and rewritten whole on every pull — see
   * `applyPull`.
   */
  is_listed?: boolean;
}

/**
 * Which task wears which label.
 *
 * ⚠️ ITS OWN SET, BESIDE `labels`, AND FOR THE SAME REASON. The pivot carries
 * no `updated_at` and no `deleted_at` — a label is put on a task and taken off
 * it, and the row simply goes — so the whole set is sent every time and absence
 * from it IS the removal. Half a set is a mass un-labelling.
 */
export interface LabelLinkRow {
  task_id: number;
  label_id: number;
}

/**
 * A label on a note. Whole set, every time, `label_links`' rule: labelling a
 * note does not touch the note's own row, so absence from the set is the removal.
 */
export interface NoteLabelRow {
  note_id: number;
  label_id: number;
}

export interface FollowerRow {
  task_id: number;
  user_id: number;
}

/**
 * A link between two tasks where one blocks the other.
 *
 * ⚠️ WHOLE SET, EVERY TIME, BESIDE `label_links`. Absence from the set is the
 * tombstone. `blocker_open` is the server's evaluation of whether the blocker
 * is unfinished — carried directly so the client needs no join against its
 * local `tasks` table, which may not retain the blocker.
 */
export interface DependencyRow {
  blocker_task_id: number;
  blocked_task_id: number;
  blocker_open: boolean;
}

/**
 * A board this reader has pinned, and where in their own order it sits.
 *
 * ⚠️ ONE PERSON'S SHORTCUT, NOT A FACT ABOUT THE BOARD. `space_pins` on the
 * server carries a `user_id` and no `tenant_id`; the feed scopes it to the
 * caller and to the workspace being asked for, and sends the whole set every
 * time because a pin has no timestamp — it is made and unmade, and the row goes.
 */
export interface PinRow {
  space_id: number;
  /** The reader's own order. A base-36 fractional rank, compared as bytes. */
  rank: string;
}

/**
 * One note.
 *
 * ⚠️ IT WALKS INCREMENTALLY, WHICH `labels` AND `links` CANNOT. The server's
 * table was built the same shape as `tasks` — `updated_at`, `deleted_at`, a
 * rank, a globally unique `client_token` — so it gets a mark and a tombstone
 * bucket of its own. A note is prose and can be long, which is the other half
 * of why it is not sent whole on every pull.
 */
export interface NoteRow {
  id: number;
  space_id: number;
  /** Null for a note that sits directly on the board. */
  folder_id: number | null;
  title: string;
  body: string | null;
  rank: string;
  /**
   * ⚠️ AN INSTANT, NOT A BOOLEAN, because that is what the column is: a note
   * pinned at nine and another at ten have an order, and a flag throws it away.
   */
  pinned_at: string | null;
  updated_at: string | null;
  /** The note's own post-it colour; null (or absent, before b517ae34) = the reader's default. */
  postit_colour?: string | null;
  /** Who last saved it — a `people` id; null for a departed account, absent on an older server. */
  updated_by?: number | null;
  /** `Y-m-d` when this is the reader's note for that day (daily-note plan D1); null otherwise, absent on an older server. */
  journal_day?: string | null;
}

/** A folder of notes. Whole set every time — that table has no timestamps at all. */
export interface NoteFolderRow {
  id: number;
  space_id: number;
  /** The folder it sits in (notes plan D4), null at the top. Absent on an older server = top level. */
  parent_id?: number | null;
  name: string;
  rank: string;
  /** Shared as a public page. Absent on an older server or fixture = false. */
  published?: boolean;
}

/** A workspace's note template (notes plan D3): a name over the title and body a "From template" create fills in. */
export interface NoteTemplateRow {
  id: number;
  name: string;
  title: string;
  body: string;
  /** Rename and delete: the creator or a workspace admin. */
  viewer_can_manage: boolean;
}

/**
 * A file on a task, as the feed LISTS it.
 *
 * ⚠️ WHOLE SET, EVERY TIME, AND FOR A SHARPER REASON THAN THE OTHERS. That
 * table has no `updated_at` AND no `deleted_at` — a file is uploaded and
 * destroyed and the row goes with the bytes — so absence from the set is the
 * only way a removal can be expressed. It also cannot ride on the task's own
 * mark: attaching a file does not write `tasks.updated_at`, so a per-page set
 * would have silently never arrived.
 *
 * ⚠️ STILL NO `url` FIELD, BUT NOT BECAUSE THE BYTES ARE UNREACHABLE ANY
 * MORE. `GET /api/v1/attachments/{attachment}` (`routes/api.php:398-401`) is
 * the bearer-authorised twin of the web's session-guarded download route,
 * gated on `DeviceTokens::READ`; a client builds the request itself from
 * `id` — a `url` here would only be `${baseUrl}/api/v1/attachments/${id}`
 * restated. What was true when this docblock said "unreachable" is the
 * server-side route, which did not exist yet; a client that predates it
 * still has every other field and simply cannot open a file, the same
 * graceful miss an app store build meets any key added after it shipped.
 */
export interface TaskAttachmentRow {
  id: number;
  /** Null for a note's file — sent only to a client that asks (`note_files=1`). */
  task_id: number | null;
  /** The note that owns it (A1); present only when the client sent `note_files=1`. */
  note_id?: number | null;
  /** The comment that carried it in; null for a file on the task itself, absent from an older server. */
  comment_id?: number | null;
  filename: string;
  original_name: string;
  mime_type: string | null;
  size_bytes: number;
  created_at: string | null;
  /**
   * Whether THIS reader may take the file off the task.
   *
   * ⚠️ THE SERVER'S ANSWER, BECAUSE THE CLIENT CANNOT REACH THE QUESTION. The
   * rule is the uploader or an editor of the task's space, and this store holds
   * neither the uploader's id (deliberately — an actor id it cannot name is no
   * use to a phone) nor the reader's role. `TaskSyncFeed` states the boolean.
   *
   * ⚠️ OPTIONAL, LIKE EVERY KEY ADDED TO `/v1` AFTER A BUILD SHIPPED. An app
   * store build meets whichever server it meets; one from before this key sends
   * nothing, and absence reads as "no", which draws no control.
   */
  viewer_can_delete?: boolean;
}

/**
 * One comment in a task's thread.
 *
 * ⚠️ IT WALKS INCREMENTALLY, AND THAT COLUMN HAD TO BE BUILT. `comments`
 * recorded four different acts — written, edited, pinned, deleted — and no
 * single instant to order by, so this bucket could not exist until the server
 * grew `comments.updated_at` and a trigger to write it. Sending the set whole
 * was never available: a thread is the one thing on a task that grows without
 * bound.
 *
 * ⚠️ THE AUTHOR IS AN ID, LIKE `assigned_to`. A name changes without the
 * comment changing, so it lives in `people` and is joined at read time — a row
 * carrying one would be right on the day it arrived and wrong afterwards.
 *
 * ⚠️ AND `user_id` IS NULLABLE BECAUSE AN ACCOUNT CAN GO. What was said stays;
 * the name goes. The app draws "Somebody" rather than dropping the line.
 */
export interface CommentRow {
  id: number;
  task_id: number;
  user_id: number | null;
  body: string;
  created_at: string | null;
  /** Set only when somebody went back and changed it, which the app says. */
  edited_at: string | null;
  /**
   * A personal note: a comment only its author reads (the server sends it to
   * nobody else). Absent from an older server, which reads as an ordinary one.
   */
  personal?: boolean;
  /**
   * Who reacted with what, in the order they reacted.
   *
   * ⚠️ RAW ROWS, NOT CHIPS. The grouping, the count and the names are
   * presentation — `view/reactions.ts` does them against this device's own
   * `people`, because a name copied onto a row is stale by the next rename.
   *
   * ⚠️ OPTIONAL, AND ABSENCE IS AN OLD SERVER, NEVER "NOBODY REACTED". It is
   * stored as NULL and draws no chips and no control; `[]` is a server saying
   * there are none. See `store/schema.ts` V19.
   */
  reactions?: ReactionRow[];
}

export interface ReactionRow {
  user_id: number;
  emoji: string;
}

/**
 * The reader's role on one board in this workspace.
 *
 * ⚠️ WHOLE SET, EVERY TIME, `personal_space_id`'s REASON: a grant changes
 * without the space row moving, so a role carried on the row would never reach
 * a device that already pulled it.
 */
export interface SpaceRoleRow {
  space_id: number;
  role: SpaceRole;
}

export type SpaceRole = 'owner' | 'editor' | 'commenter' | 'viewer';

export interface TimeBlockRow {
  id: number;
  task_id: number | null;
  title: string | null;
  block_date: string;
  start_time: string;
  duration_minutes: number;
  completed_at: string | null;
}

export interface LabelRow {
  id: number;
  /** null for a workspace-wide label. */
  space_id: number | null;
  name: string;
  color: string | null;
}

/** There is deliberately no `link` or `label` bucket: absence from the whole set is the tombstone. */
export interface Tombstones {
  space: number[];
  section: number[];
  task: number[];
  /**
   * ⚠️ NOTES HAVE ONE AND ATTACHMENTS DO NOT, and the difference is the
   * table's. A resource that walks incrementally needs to be TOLD about a
   * deletion, because a row that merely stops appearing is indistinguishable
   * from one nobody has touched. A resource sent whole every time needs no
   * bucket: absence from the set already says it.
   *
   * ⚠️ OPTIONAL, BECAUSE A SERVER A VERSION BEHIND SENDS NO SUCH KEY. An
   * absent bucket is "nothing was deleted", never "delete everything".
   */
  note?: number[];
  /** Same shape and the same reason as `note`, and optional for the same one. */
  comment?: number[];
  /** `note`'s reason: `time_entries` walks incrementally too (D20). */
  time_entry?: number[];
}

/** A logged time entry (D20) — whose, how long, which day, and the note. Walks incrementally, `NoteRow`'s rule. */
export interface TimeEntryRow {
  id: number;
  task_id: number;
  /** 0 once the person who logged it was erased — the hours stay, unnamed ("Former member"). */
  user_id: number;
  minutes: number;
  /** `Y-m-d`. */
  entry_date: string | null;
  note: string | null;
}

export interface SyncPage {
  /** Opaque, tenant-bound, and expiring with the server's purge retention. Store it verbatim. */
  cursor: string;
  /** The client must drop its store — and keep its queue. */
  reset: boolean;
  /** The page was capped; go round again before trusting the cursor. */
  more: boolean;
  spaces: SpaceRow[];
  sections: SectionRow[];
  tasks: TaskRow[];
  /** Whole set, every time. */
  links: LinkRow[];
  /** Whole set, every time. */
  labels: LabelRow[];
  /** Whole set, every time. */
  label_links: LabelLinkRow[];
  /** Whole set, every time; absent on an older server = leave the stored set alone. */
  note_labels?: NoteLabelRow[];
  /** Whole set, every time. */
  dependencies?: DependencyRow[];
  /**
   * Who follows each retained task — whole set in every workspace's answer,
   * `label_links`' rule (a follow hard-deletes and moves no task mtime).
   * Optional only for an older server: absent = leave the stored set alone.
   */
  followers?: FollowerRow[];
  /** Whole set, every time. This reader's own. */
  pins: PinRow[];
  /**
   * Which board in this workspace is the READER'S OWN personal one, or null
   * for a reader who has none here.
   *
   * ⚠️ A FIELD OF THE ANSWER, NOT A COLUMN OF A SPACE ROW, AND THAT IS THE
   * WHOLE POINT. `spaces` is delivered incrementally, by row mtime: a known
   * board is re-sent only when its own `updated_at` passes the cursor's mark.
   * Deploying a feature moves no `updated_at`, so a device that has already
   * synced would pull `spaces: []` for ever and never be told. The fact also
   * changes when the READER changes, not when the row does, which is the
   * other half of the same argument. So it rides with `links`, `labels` and
   * `pins` — sent whole, in every answer.
   *
   * ⚠️ OPTIONAL, AND THE ABSENCE IS A THIRD ANSWER. `/v1` runs both ways: a
   * build in an app store meets whichever server it meets, and one from
   * before this key sends nothing. `undefined` is "this server never said",
   * which is NOT `null` — answering My tasks' personal scope with an empty
   * list on a server that cannot be asked would be the client inventing a
   * fact about the reader's work. The store keeps the distinction; see
   * `store/schema.ts` V13.
   *
   * ⚠️ AND IT IS THE READER'S OWN BOARD, NEVER A `personal_user_id`. The
   * column names a person; this names the one board the person asking is
   * entitled to know about. See `TaskSyncFeed::since()`.
   */
  personal_space_id?: number | null;
  /**
   * The reader's role on every board of this workspace they can see.
   *
   * ⚠️ OPTIONAL, AND ABSENCE IS "THIS SERVER CANNOT SAY" — the drawer's
   * `canEdit`/`canComment` answer null and the menu rows gated on them stay
   * hidden. See {@link SpaceRoleRow}.
   */
  space_roles?: SpaceRoleRow[];
  /** Incremental, like tasks — and paged, so `more` covers it. */
  notes: NoteRow[];
  /** Whole set, every time. */
  note_folders: NoteFolderRow[];
  /** Whole set, every time. */
  attachments: TaskAttachmentRow[];
  /** Incremental, like notes — and paged, so `more` covers it. */
  comments: CommentRow[];
  /** Whole set, default workspace only. Optional. */
  blocks?: TimeBlockRow[];
  /**
   * Where every Home card sits, and which ones are held off it — the desktop's
   * and the web's one shared arrangement.
   *
   * ⚠️ NAMES, NOT IDS. `stacks` and `stock` are `string[][]`: each inner array
   * is one stack of card names top to bottom, and a leading `-` marks a card
   * present in that stack but hidden. `stock` is the same shape for `home.reset`
   * to copy back into `stacks`.
   *
   * ⚠️ DEFAULT WORKSPACE ONLY, AND OPTIONAL FOR TWO DIFFERENT REASONS AT ONCE.
   * Every other workspace's answer omits the key entirely — `undefined` there
   * is permanent, not "not yet pulled" — and a server a version behind also
   * sends nothing. Either way `undefined` means "leave the stored arrangement
   * untouched"; see `store/store.ts`'s `applyPull`.
   */
  home_cards?: { stacks: string[][]; stock: string[][] };
  /**
   * The reader's Focus timer settings, `home_cards`' rule exactly: default
   * workspace only, whole value, no cursor. Absent — another workspace's
   * answer, or a server that could not read the row — leaves the stored row
   * alone.
   */
  focus_preferences?: FocusPreferences;
  /**
   * The reader's own My tasks placement per task — `mine_links`, `home_cards`'
   * rule: default workspace only, whole set, absent = leave the stored set
   * alone. Each row names its TASK's workspace, which may be any membership.
   */
  mine_links?: MineLinkRow[];
  /** The reader's own labels per task — `mine_label_task`, the same rule. */
  mine_label_task?: MineLabelRow[];
  /**
   * The reader's own reminders — `my_reminders`, sent only to a client that
   * asks (`my_reminders=1`), `activity_people`' gate: absent = unchanged,
   * `[]` = none, a list replaces the whole stored set. Each row names its
   * TASK's workspace. `TaskReminders::wholeSetFor()`.
   */
  my_reminders?: MyReminderRow[];
  /**
   * The reader's own pin, snooze or someday per task — `mine_flags`, `mine_links`'
   * rule but only on a settled answer (never the first page): absent =
   * unchanged, `[]` = none, a list replaces the whole stored set. No hash.
   */
  mine_flags?: MineFlagRow[];
  /**
   * The reader's top priority per day and the week's intentions
   * (dev-docs/2026-10-19-home-week-and-day-focus.md) — `focus_preferences`'
   * rule: default workspace only, whole sets, no cursor; absent = leave the
   * stored rows alone. A priority's `task_id`/`tenant_id` are null when the
   * reader cannot see the task; the sentence still goes.
   */
  day_priorities?: DayPriorityRow[];
  week_intentions?: WeekIntentionRow[];
  /**
   * A workspace's note templates, whole set — only to a client that echoed
   * `note_templates_sig`, and only when the server's differs; absent = unchanged.
   */
  note_templates?: NoteTemplateRow[];
  /** The sig to echo next time; present exactly when `note_templates` is. */
  note_templates_sig?: string;
  /**
   * Custom fields of the visible boards, and their non-blank answers on
   * retained tasks — whole sets in every workspace's answer, `label_links`'
   * rule (both tables hard-delete; an answer moves no task mtime). Optional
   * only for an older server: absent = leave the stored sets alone.
   *
   * ⚠️ PLUS a hidden board's TEMPLATED fields that answer a retained task —
   * what the web's My Tasks folds onto the reader's own board's field with the
   * same `template_key` — sent as `space_id` 0, `name` '' and `rank` ''. They
   * exist to be folded, never drawn as a column of their own.
   */
  field_definitions?: FieldDefinitionRow[];
  field_values?: FieldValueRow[];
  /** Whole set, every workspace, `field_definitions`' rule (D11). Optional: absent = leave the stored set alone. */
  saved_views?: SavedViewRow[];
  /**
   * The reader's habits (C, D14), `focus_preferences`' rule: default workspace
   * only, whole set, absent = leave the stored set alone.
   */
  habits?: HabitsWire;
  /**
   * Time entries changed since the cursor (D20) — `comments`' rule exactly:
   * incremental, paged (`more` covers it), with its own tombstone bucket.
   * Optional only for a server a version behind.
   */
  time_entries?: TimeEntryRow[];
  /**
   * The activity record (D2 of dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md):
   * this workspace's readable rows of the last 30 days, walked by its own mark
   * in pages of 100 (`more` covers it), upserted on `(tenant_id, id)` — a row
   * may arrive twice. Only on an incremental answer whose task page is not
   * full; absent = nothing new to say.
   */
  activity?: ActivityRow[];
  /** Drop this workspace's `activity` before applying: the locale, the workspaces run or the boards seen changed. */
  activity_reset?: true;
  /** `{id: name}` for every person the reader's window names, every workspace — whole value, default workspace only. */
  activity_people?: Record<string, string>;
  /** The reader's seen mark — whole value, default workspace only. */
  activity_seen?: { at: string | null };
  /** Latest space visits across workspaces, default workspace only. */
  space_visits?: Record<string, number>;
  /** `TaskComposeDefaults::forAdmin()` — whole value, default workspace only; no window (the device computes it). */
  compose_defaults?: ComposeDefaults;
  /**
   * The reader's notes on their own today, `{habit id: note}` — whole value,
   * default workspace only, `activity_people`' gate (never a first page), sent
   * when it changed; a new day re-sends it. `HabitService::todayNotes()`.
   */
  habit_notes?: HabitNotes;
  /**
   * What Home's "Latest tasks" and space cards need that the device cannot
   * derive — whole value, default workspace only, `activity_people`' gate
   * (never a first page), sent on every settled pull (no mark).
   */
  home_latest?: HomeLatest;
  /**
   * What the phone needs to ring a reminder itself at the instant the server
   * armed — `home_latest`'s gate. Absent (an older server): schedule nothing.
   * See dev-docs/2026-09-25-phone-local-reminders.md.
   */
  reminders?: ReminderSettings;
  tombstones: Tombstones;
}

/** `reminders`: the reader's zone, the instance's all-day hour, and the reminder → push switch. */
export interface ReminderSettings {
  zone: string;
  all_day_hour: number;
  push: boolean;
}

/**
 * `home_latest`. `assigned` is `OverviewDigest::assignedRecently()` in its
 * order (`at` the notification's instant, `space_name` the board it was
 * raised on); `demo_spaces` the boards `createdRecently()` skips;
 * `space_cards` `HomeSpaceCards::forAdmin()`, slot => board id.
 */
export interface HomeLatest {
  assigned: { tenant_id: number; task_id: number; space_name: string; at: string | null }[];
  demo_spaces: number[];
  space_cards: Record<string, number>;
}

/**
 * One activity row. `text` is the sentence in the reader's locale with every
 * person written `{p:ID}`, resolved through `activity_people` ("someone" when
 * absent); `task_id` and `space_id` null together is a workspace row.
 */
export interface ActivityRow {
  id: number;
  task_id: number | null;
  space_id: number | null;
  actor_id: number | null;
  type: string;
  /** ISO 8601, UTC. */
  at: string;
  text: string;
}

/** `habit_notes`: `day` is the reader's today; a habit with no note there is absent. */
export interface HabitNotes {
  day: string;
  notes: Record<string, string>;
}

export interface ComposeDefaults {
  priority: string | null;
  due: string | null;
  duration: number | null;
  /** Minutes after midnight, or null for the product's day. */
  work_start: number | null;
  work_end: number | null;
  chosen: boolean;
}

/** One board's custom field. `options` is JSON `[{label, color}]` for a select, else null. */
export interface FieldDefinitionRow {
  id: number;
  space_id: number;
  name: string;
  type: 'text' | 'number' | 'date' | 'select' | 'checkbox';
  template_key: string | null;
  options: string | null;
  rank: string;
}

/** One task's answer to one field, as stored (normalised) on the server. */
export interface FieldValueRow {
  task_id: number;
  field_id: number;
  value: string;
}

/** A task's section on the reader's personal board; `section_id` null is "No section". */
export interface MineLinkRow {
  tenant_id: number;
  task_id: number;
  section_id: number | null;
  rank: string;
}

/** One personal label (a `labels` row on the personal board) on one task. */
export interface MineLabelRow {
  tenant_id: number;
  task_id: number;
  label_id: number;
}

/**
 * One of the reader's flags on a task (dev-docs/2026-10-12-simpler-surface-features.md
 * D1): at most one of `pinned_at` (ISO 8601), `snoozed_until` (`Y-m-d`) or `parked`.
 */
export interface MineFlagRow {
  tenant_id: number;
  task_id: number;
  pinned_at: string | null;
  snoozed_until: string | null;
  parked: boolean;
}

/** One day's top priority: a sentence, optionally pointing at a task. */
export interface DayPriorityRow {
  day: string;
  title: string;
  task_id: number | null;
  tenant_id: number | null;
}

/** One line of a week's intentions, `position` from 1. */
export interface WeekIntentionRow {
  monday: string;
  position: number;
  title: string;
}

/** One of the reader's reminders: an `offset` in minutes before due, or an exact `at` (ISO 8601, UTC). */
export interface MyReminderRow {
  tenant_id: number;
  task_id: number;
  offset?: number;
  at?: string;
}

/** `FocusTimerPreferences::forAdmin()` plus its defaults, as the feed and the two focus commands send it. */
export interface FocusPreferences {
  focus_minutes: number;
  break_minutes: number;
  log_time: boolean;
  chosen: boolean;
  default_focus_minutes: number;
  default_break_minutes: number;
}

/**
 * One habit as `HabitService::wire()` sends it — null keys left out. `days`
 * is one comma-separated code per day from {@link HabitsWire.from}: empty not
 * expected, `-1` skipped, else the amount; trailing zeros are trimmed, so a
 * day past the end is expected and untouched. `goal` is the count target
 * (absent: yes/no); `mode` absent is `auto`; `reward` absent is Reward mode
 * off. Streaks are the server's.
 */
export interface HabitWireRow {
  id: number;
  title: string;
  color?: string;
  goal?: number;
  unit?: string;
  mode?: 'manual' | 'complete_all';
  streak: number;
  paused?: string;
  quote?: string;
  /** The form's settings, each absent at its default: every day, forever, no reminders, a stash unit of 10. */
  schedule?: { days?: number[]; times_per_week?: number; every?: number };
  /** `duration_kind: days` — how many. */
  duration?: number;
  /** `duration_kind: custom` — the last day. */
  ends?: string;
  reminders?: string[];
  reward?: { aim?: string; target?: number; unit?: number; balance: number };
  days: string;
}

export interface HabitsWire {
  /** `Y-m-d`, the reader's today − 42: the day `days[0]` names — so the reader's today is `from` + 42. */
  from: string;
  /** The account's Habits switch; off, the apps hide the tab (`/habits` redirects away). Absent on an older server: on. */
  enabled?: boolean;
  /** The stash's currency code; absent is EUR. The apps format each balance in it (`formatBalance`). */
  currency?: string;
  rows: HabitWireRow[];
}

// ----------------------------------------------------------- the commands

/**
 * The twenty the server recognises. It refuses a type outside this list rather
 * than ignoring it, so a client inventing one is told.
 *
 * ⚠️ `space.pin` IS THE FIRST THAT IS NOT ABOUT A TASK, and it exists because
 * the feed already sent `pins`: this device could read the rail, filter Home by
 * it, and change none of it. The prefix is what keeps that legible — `task.` was
 * never a rule, it was the scope of the phase that wrote the first nine.
 *
 * ⚠️ AND `comment.create` IS THE FIRST THAT IS PROSE. Everything else states a
 * FACT about a task — done, when, who, which board — and is last-write-wins or
 * already-in-that-state when the outbox replays it. A comment is append-only,
 * which is easier still: nothing to fight over. What it needs is its token, and
 * unlike a create's — which the queue mints only for `task.create` — this
 * command's is `required` at the server, because a comment posted twice is
 * visible to everybody on the board with no way to tell which to delete.
 *
 * ⚠️ `comment.update`/`comment.delete` FINISH THE THREAD, ADDED BESIDE THE
 * CREATE RATHER THAN LATER. Neither mints — both name a comment that already
 * has a real id, the create's own row once settled or one that arrived off
 * the feed — so neither needs a `temp_id` or an adoption path. Both changed
 * what {@link ../store/apply.ts!DEPENDS_ON} and
 * {@link ../store/queue.ts!MINTS_ROW} say about `comment.create`: it used to
 * be the one create nothing ever named, and now something does.
 *
 * ⚠️ AND `note.*` IS THE FIRST FAMILY WHOSE SERVER HALF WAS WRITTEN FOR THIS
 * CLIENT rather than already existing. `notes` and `note_folders` have ridden
 * the feed since Phase 6 and every client of it has been a reader; these three
 * are the verb. `note.create` MINTS — a note, not a task — so it takes no
 * `temp_id` (`TaskCommandController` refuses one on any handler that does not
 * mint a task) and the new id comes back in the create's own answer as
 * `note_id`, exactly as `comment.create` answers `comment_id` and
 * `block.create` answers `block_id`. Its idempotency is `client_token`, which
 * `uq_notes_client_token` makes global the way `tasks.client_token` is.
 */
export type CommandType =
  | 'task.create'
  | 'task.complete'
  | 'task.reopen'
  | 'task.update'
  | 'task.schedule'
  | 'task.assign'
  | 'task.labels'
  // The reader's own reminders on a task, the whole set (`task.labels`' shape):
  // `{task_id, reminders: [{offset} | {at}]}` — `PUT /items/{id}/reminders`.
  | 'task.reminders'
  | 'task.move'
  | 'task.delete'
  | 'space.pin'
  // The rail's drag and Alt+↑/↓: the reader's pins in a new order, the whole
  // named set — `TaskSpacePins::reorder()`, whose slot rule the store mirrors.
  | 'space.reorder_pins'
  | 'comment.create'
  | 'comment.update'
  | 'comment.delete'
  | 'attachment.delete'
  | 'block.create'
  | 'block.move'
  | 'block.resize'
  // A plan taken off the day — `TaskTimeBlockService::delete()`, hard, as the web's `/blocks/{id}/delete`.
  | 'block.delete'
  // A block ticked off, or the tick taken back — `TaskTimeBlockService::complete()`, a state.
  | 'block.complete'
  | 'note.create'
  | 'note.update'
  | 'note.delete'
  | 'note.pin'
  // ⚠️ THE FIRST PAIR ABOUT HOME'S OWN LAYOUT, NOT A TASK, A NOTE OR A BLOCK.
  // Like `space.pin`, the feed already sends the whole fact — `home_cards` —
  // so this device can draw Customise and change none of it. `home.arrange`
  // states the whole `stacks` set; `home.reset` takes no args at all, because
  // "back to the stock layout" needs nothing but the stock the feed already
  // carries.
  | 'home.arrange'
  | 'home.reset'
  // ⚠️ THE DRAWER'S MENU AND THE THREAD'S CHIPS. None of the five mints, and
  // each states the state it wants rather than a toggle: `comment.react` says
  // `on`, a link names its board, a type names its type. A toggle replayed
  // after a lost answer undoes itself.
  | 'comment.react'
  | 'task.link_space'
  | 'task.unlink_space'
  | 'task.set_home_space'
  | 'task.type'
  // ⚠️ FOCUS. The two settings commands are person-scoped like `home.*`: the
  // server ignores the tenant, and each states the whole state rather than a
  // toggle. `task.log_time` files a run's minutes under the token minted when
  // the run started, so a replay is one entry.
  | 'focus.preferences'
  | 'focus.reset'
  | 'task.log_time'
  // ⚠️ THE READER'S OWN MY TASKS ARRANGEMENT. Both name the task and its own
  // workspace; `task.place` names a section of the reader's personal board
  // (any workspace's task may sit there) and never moves a board link.
  | 'task.place'
  | 'task.mine_labels'
  // The reader's own pin, snooze or someday: `{task_id, pinned?, snoozed_until?,
  // parked?}` — absent = unchanged, null/false clears, one state at a time.
  // `POST /mine/items/{id}/flags`.
  | 'task.flags'
  // A board's custom field answered on a task (B6): `{task_id, field_id,
  // value}`, a null or empty value clears — `POST /items/{id}/fields`.
  | 'task.field'
  // The drawer's people and "waiting for" (2s), each a wanted state:
  // `task.follow {task_id, on}` — `POST /items/{id}/follow` (the reader);
  // `task.followers {task_id, admin_id, on}` — `/items/{id}/followers[/remove]`;
  // `task.depend {task_id, blocker_task_id, on}` — `/items/{id}/depends-on[/remove]`.
  | 'task.follow'
  | 'task.followers'
  | 'task.depend'
  // The phone at web parity (S1): `task.repeat {task_id, rule|null}` —
  // `POST /items/{id}/recurrence`; `task.approve {task_id, outcome}` —
  // `/items/{id}/approve`; `time.delete {entry_id}` — `/time/{id}/delete`.
  | 'task.repeat'
  | 'task.approve'
  | 'time.delete'
  // Habits (C, D14/D15): `habit.checkin {habit_id, day, amount}` states the
  // amount a named day holds, so a replay lands on that day; a future day is
  // refused. Person-scoped like `focus.*`.
  | 'habit.checkin'
  // Home's two rows (dev-docs/2026-10-19-home-week-and-day-focus.md), each a
  // whole state: `day.priority {day, title|null, task_id|null}`;
  // `week.intentions {monday, titles}`. Person-scoped like `focus.*`.
  | 'day.priority'
  | 'week.intentions'
  // The rest of `/habits`' writes, each a state. `habit.create {client_token,
  // ...the web's form}` MINTS a habit (not a task): its id comes back as
  // `habit_id`, `section.create`'s shape. `habit.update {habit_id, title,
  // ...changed fields}`; `habit.archive`/`habit.restore {habit_id}`;
  // `habit.note {habit_id, day, note|null}`; `habit.reorder {habit_ids}`;
  // `habit.skip {habit_id, day}`; `habit.pause {habit_id, paused_until|null}`.
  | 'habit.create'
  | 'habit.update'
  | 'habit.archive'
  | 'habit.restore'
  | 'habit.note'
  | 'habit.reorder'
  | 'habit.skip'
  | 'habit.pause'
  // A board's sections (3c) — `SpaceSettingsController`'s section routes.
  // `section.create {space_id, name, client_token}` MINTS a section (not a
  // task): its id comes back as `section_id`, `note.create`'s shape. The rest
  // name one by `section_id`; `section.reorder {space_id, section_ids}` states
  // the whole order. `section.duplicate` is drawn by the next pull.
  | 'section.create'
  | 'section.rename'
  | 'section.reorder'
  | 'section.delete'
  | 'section.limit'
  | 'section.colour'
  | 'section.description'
  | 'section.duplicate'
  // `section.done {section_id, is_done_section}` — the Sections pane's "Done
  // section" switch (mobile round 3 O23; `SetSectionDone`).
  | 'section.done'
  // The activity record's seen mark (D5): `activity.seen {at}`, person-scoped
  // like `focus.*`; the server keeps the later of the two, capped at now.
  | 'activity.seen'
  | 'space.visit'
  | 'space.visits.forget'
  // Language, week start, time format, time zone: `profile.preferences` carries
  // only the keys the reader changed (absent = leave, null = clear); person-scoped.
  | 'profile.preferences'
  // The reader's saved views (dev-docs/2026-09-24-mine-views-menu.md).
  // `view.create {name, view, mode?, scope?, space_id?, state, is_default?,
  // client_token}` MINTS a view: its id comes back as `view_id`. `view.update
  // {view_id, name? | (view, mode?, state)? | is_default?}`; `view.delete {view_id}`.
  | 'view.create'
  | 'view.update'
  | 'view.delete';

/** The only command that mints a task, and therefore the only one a `temp_id` may name. */
export const MINTS_TASK: readonly CommandType[] = ['task.create'];

/** Most commands one batch may carry — `TaskCommandController::MAX_COMMANDS`. */
export const MAX_COMMANDS = 50;

/**
 * A field's value as the caller last SAW it, compared per field.
 *
 * ⚠️ ABSENT AND NULL ARE DIFFERENT CLAIMS. `{ due_date: null }` says "I last
 * saw no deadline" and is checked; an absent key claims nothing and that field
 * is written unchecked. Build this with explicit nulls, never by dropping
 * undefined keys.
 */
export type BaseMap = Record<string, unknown>;

export interface Command {
  /** The client's own id for this queue entry. Echoed back in the result. */
  id: string;
  type: CommandType;
  args?: Record<string, unknown>;
  /** A name later commands in this batch may use in place of an id a create has not been given yet. */
  temp_id?: string;
}

export interface CommandOk {
  id: string;
  type: CommandType;
  status: 'ok';
  data: Record<string, unknown>;
  /** Echoed only when the caller sent one. Absent means this command minted nothing. */
  temp_id?: string;
}

export interface CommandError {
  id: string;
  type: CommandType;
  status: 'error';
  error: {
    /** Stable slug: `not_found`, `forbidden`, `rule_violation`, `assignee_no_access`, `duplicate_token`, … */
    code: string;
    message: string;
    /** What this command ALONE would have answered. The batch is still a 200. */
    http_status: number;
  } & Record<string, unknown>;
}

/**
 * A command the server never reached.
 *
 * ⚠️ THREE KEYS AND NO `data`, WHICH IS THE WHOLE POINT. The batch stops at the
 * first refusal and every command behind it is reported as untouched rather
 * than silently omitted — so a client can tell "this did not run" from "this
 * ran and I lost the answer", which is the difference between requeuing the
 * entry and duplicating the work.
 */
export interface CommandSkipped {
  id: string;
  type: CommandType;
  status: 'skipped';
}

export type CommandResult = CommandOk | CommandError | CommandSkipped;

export interface CommandBatchResponse {
  success: true;
  results: CommandResult[];
}

/**
 * What a replay looks like when the original answer was too large to keep.
 *
 * ⚠️ READ IT AS "RE-QUERY", NEVER AS AN ERROR. The status is 200 because the
 * work happened, which is the whole guarantee the idempotency key makes. What
 * is missing is only the record of WHICH commands applied.
 */
export interface UnretainedReplay {
  success: true;
  replay_body_unavailable: true;
}

// ------------------------------------------------------- the workspaces

/**
 * One workspace this credential may act in — `GET /api/v1/workspaces`.
 *
 * ⚠️ THE ONLY ANSWER TO "WHAT ELSE AM I IN". Every other endpoint acts in
 * exactly one workspace and echoes which; a phone holds one cursor per
 * membership, and `SyncCursor` refuses a cursor minted for another tenant, so
 * without this list a second workspace is unreachable and undiscoverable —
 * the server answers 403 identically for a workspace that does not exist and
 * one that is merely not yours, on purpose, so probing is out.
 */
export interface WorkspaceRow {
  id: number;
  name: string;
  /**
   * Where a request naming no workspace lands.
   *
   * ⚠️ NOT "THE ONE CHOSEN IN SETTINGS". For most accounts nothing was ever
   * chosen and the answer is the first membership.
   * `DefaultWorkspace::effectiveFor()` is the one place that rule is written,
   * and `SetApiTenantContext` resolves a headerless request through the same
   * call — so this is a promise about behaviour, not a stored preference.
   */
  is_default: boolean;
  /**
   * The workspace's picture: an absolute URL on the BEARER route
   * (`/api/v1/workspaces/{id}/image?v=…`), fetched with this token — the
   * web's own is session-gated. The `v=` moves when the picture does, so the
   * whole URL is a cache key. Null for none; absent from a server older than
   * the field.
   */
  image?: string | null;
}

/**
 * One person, from `GET /api/v1/people` — the directory that makes
 * `assigned_to` mean something.
 *
 * ⚠️ THE FEED SENDS AN ID AND NEVER A NAME, WHICH IS RIGHT AND WAS THE WHOLE
 * PROBLEM. A name is a fact about a person that changes without the task
 * changing, so denormalising it into every task row would go stale on a device
 * the moment somebody married. But until this endpoint existed the phone had a
 * number and nothing to resolve it against — so "assigned to me" was not
 * approximate, it was uncomputable, because nothing told this device which id
 * was its own.
 *
 * ⚠️ FOUR FIELDS. `avatar` is a URL on the bearer-reachable
 * `GET /api/v1/people/{user}/photo` — never the web's session-guarded route,
 * which a bearer token cannot fetch — absent or null for anybody with no
 * photo. No handle and no address: a handle is what a MENTION is written
 * with and this client has no comments.
 */
export interface PersonRow {
  id: number;
  name: string;
  /** The server's two letters, so the same colleague is not abbreviated two ways. */
  initials: string;
  /** A URL a bearer token can fetch, or null/absent for nobody's default state. */
  avatar?: string | null;
  /** The reader's boards this person can see (`/people` only, never `me`); absent from an older server. */
  spaces?: number[];
}

// ------------------------------------------------------------- the rest

export interface AttachmentRow {
  id: number;
  filename: string;
  original_name: string | null;
  mime_type: string | null;
  size_bytes: number;
  created_at: string | null;
}

export interface PushDeviceRow {
  id: number;
  platform: string;
  last_seen_at: string | null;
  created_at: string | null;
}

// ---------------------------------------------------------------- wire

/** Names the workspace to act in, and echoed on every successful response. */
export const TENANT_HEADER = 'X-Tenant-Id';

/** One per batch, held across every retry of that batch. */
export const IDEMPOTENCY_HEADER = 'X-Idempotency-Key';

/** Set by the server on an answer it did not execute. */
export const REPLAY_HEADER = 'X-Idempotent-Replay';

export interface WireRequest {
  /**
   * ⚠️ `PATCH` IS HERE FOR ONE ROUTE AND IS NOT AN INVITATION. This protocol
   * writes through a command batch — one POST carrying an ordered log — which
   * is what makes the offline queue possible at all, and a second verb is a
   * second way to change something with none of that behind it.
   * `/api/v1/profile` is the exception because an account is not a task: it has
   * no queue, no `base` map and no replay story, and a partial update of two
   * fields is exactly what PATCH means.
   */
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  query?: Record<string, string>;
  headers: Record<string, string>;
  body?: unknown;
}

export interface WireResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

/**
 * The seam every call goes through.
 *
 * ⚠️ AN INTERFACE RATHER THAN `fetch`, SO THIS PACKAGE STAYS HEADLESS. Phase 1
 * has no React, no SQLite and no native module in it; the transport is supplied
 * by whoever is using it, which is what lets the tests replay recorded fixtures
 * with no server and no network.
 */
export type Transport = (request: WireRequest) => Promise<WireResponse>;
