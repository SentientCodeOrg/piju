/**
 * The read half: one workspace's cursor, walked to exhaustion.
 *
 * ⚠️ ONE CURSOR PER WORKSPACE, NOT ONE PER ACCOUNT. `SyncCursor` is bound to
 * the workspace it was issued for and the server refuses one presented against
 * another, so a person in three workspaces holds three cursors and pulls three
 * times. A phone that sends no `X-Tenant-Id` sees exactly one workspace — the
 * account's default — which looks completely healthy and contradicts the
 * product's own rule that a person has ONE list of tasks across every
 * workspace.
 *
 * ⚠️ AND `more` MUST BE WALKED TO THE END BEFORE THE CURSOR IS KEPT. A page is
 * capped at 500 rows per entity; the cursor that came with a capped page is a
 * position part-way through a sweep, and storing it as though the sweep had
 * finished is how rows are skipped for ever.
 */

import {
  TENANT_HEADER,
  type LabelLinkRow,
  type NoteLabelRow,
  type DependencyRow,
  type FollowerRow,
  type FocusPreferences,
  type HabitsWire,
  type PinRow,
  LabelRow,
  type LinkRow,
  type MineLabelRow,
  type MyReminderRow,
  type MineFlagRow,
  type DayPriorityRow,
  type WeekIntentionRow,
  type NoteTemplateRow,
  type FieldDefinitionRow,
  type FieldValueRow,
  type SavedViewRow,
  type MineLinkRow,
  type NoteFolderRow,
  type CommentRow,
  type NoteRow,
  type SectionRow,
  type SpaceRow,
  type SpaceRoleRow,
  type TaskAttachmentRow,
  type ActivityRow,
  type ComposeDefaults,
  type HabitNotes,
  type HomeLatest,
  type ReminderSettings,
  type SyncPage,
  type SyncRetentionWindow,
  type TaskRow,
  type TimeBlockRow,
  type TimeEntryRow,
  type Tombstones,
  type Transport,
  type WireResponse,
} from './types';

export class PullError extends Error {
  /**
   * ⚠️ THE STATUS IS CARRIED, BECAUSE ONE OF THESE IS NOT LIKE THE OTHERS. A
   * 403 means this workspace will not answer THIS device, which a caller can
   * skip past; every other status is a feed that broke, which it cannot. The
   * alternative is matching on the sentence, and a caller that matches on a
   * sentence breaks the day somebody rewords it.
   */
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = 'PullError';
    this.status = status;
  }
}

/** A sweep that never says `more: false` is a server bug, and an unbounded loop here. */
export const MAX_PAGES = 200;

export interface PullOptions {
  /** The workspace to pull. Always send it; see the file's header. */
  tenantId: number;
  /** The cursor kept from the last completed pull, or null for a first sync. */
  cursor?: string | null;
  /** Optional bounded history requested by desktop clients. */
  retention?: SyncRetentionWindow;
  /** Ask for a note's files too (`note_files=1`); the phone does not, until P. */
  noteFiles?: boolean;
  /** The note-templates sig this store holds ('0' for none); absent = not asked (the phone, until P). */
  noteTemplatesSig?: string;
  maxPages?: number;
}

export interface Pull {
  /** Keep this only once the whole walk is done. */
  cursor: string;
  /**
   * The store must be dropped — and the queue kept.
   *
   * ⚠️ THE QUEUE IS NOT PART OF THE STORE. It holds writes the server has not
   * seen; dropping it with the rows loses the reader's own work, silently, on
   * an event as ordinary as being added to a board.
   */
  reset: boolean;
  spaces: SpaceRow[];
  sections: SectionRow[];
  tasks: TaskRow[];
  /** The whole set, from the last page — see the note in {@link pull}. */
  links: LinkRow[];
  /** The whole set, from the last page. */
  labels: LabelRow[];
  labelLinks: LabelLinkRow[];
  /** The last page's whole set; `undefined` when the server never sent the key. */
  noteLabels?: NoteLabelRow[];
  dependencies: DependencyRow[];
  /** The last page's whole set, like `fieldValues` — see {@link SyncPage.followers}. */
  followers?: FollowerRow[];
  pins: PinRow[];
  /**
   * The reader's own board in this workspace, from the last page.
   *
   * ⚠️ `undefined` IS "THIS SERVER NEVER SAID" AND `null` IS "YOU HAVE NONE
   * HERE" — two different claims, and the store keeps them apart. See
   * {@link SyncPage.personal_space_id}.
   */
  personalSpaceId?: number | null;
  /** From the last page; `undefined` when the server never sent the key. */
  spaceRoles?: SpaceRoleRow[];
  /**
   * Accumulated across pages, like tasks — notes walk incrementally and are
   * paged, so the last page is not the whole answer.
   */
  notes: NoteRow[];
  /** Accumulated across pages, like notes, and for the same reason. */
  comments: CommentRow[];
  /** Accumulated across pages, `comments`' rule (D20). */
  timeEntries?: TimeEntryRow[];
  /** The whole set, from the last page. */
  noteFolders: NoteFolderRow[];
  /** The whole set, from the last page. */
  attachments: TaskAttachmentRow[];
  /** Whole set, default workspace only. */
  blocks?: TimeBlockRow[];
  /** From the last page, like the whole sets above — see {@link SyncPage.home_cards}. */
  homeCards?: { stacks: string[][]; stock: string[][] };
  /** From the last page that named it, like `homeCards` — see {@link SyncPage.focus_preferences}. */
  focusPreferences?: FocusPreferences;
  /** From the last page that named it, like `focusPreferences` — see {@link SyncPage.habits}. */
  habits?: HabitsWire;
  /** From the last page that named it, like `homeCards` — see {@link SyncPage.mine_links}. */
  mineLinks?: MineLinkRow[];
  /** The same, for {@link SyncPage.mine_label_task}. */
  mineLabels?: MineLabelRow[];
  /** From the last page that named it, like `mineLinks` — see {@link SyncPage.my_reminders}. */
  myReminders?: MyReminderRow[];
  /** From the last page that named it, like `myReminders` — see {@link SyncPage.mine_flags}. */
  mineFlags?: MineFlagRow[];
  /** From the last page that named them, like `focusPreferences` — see {@link SyncPage.day_priorities}. */
  dayPriorities?: DayPriorityRow[];
  weekIntentions?: WeekIntentionRow[];
  /** From the page that named it — see {@link SyncPage.note_templates}; absent = unchanged. */
  noteTemplates?: NoteTemplateRow[];
  noteTemplatesSig?: string;
  /** The last page's whole sets, like `labelLinks` — see {@link SyncPage.field_definitions}. */
  fieldDefinitions?: FieldDefinitionRow[];
  fieldValues?: FieldValueRow[];
  /** The last page's whole set, like `fieldDefinitions` — see {@link SyncPage.saved_views}. */
  savedViews?: SavedViewRow[];
  /** Accumulated across pages, like `timeEntries`; `undefined` when no page carried the key. */
  activity?: ActivityRow[];
  /** Some page said `activity_reset`: drop this workspace's rows before applying `activity`. */
  activityReset?: boolean;
  /** The last page's answer, like `homeCards`. */
  activityPeople?: Record<string, string>;
  activitySeen?: { at: string | null };
  spaceVisits?: Record<string, number>;
  composeDefaults?: ComposeDefaults;
  /** The last page's answer, like `activityPeople`. */
  habitNotes?: HabitNotes;
  /** The last page's answer, like `habitNotes` — see {@link SyncPage.home_latest}. */
  homeLatest?: HomeLatest;
  /** The last page's answer, like `homeLatest`. */
  reminders?: ReminderSettings;
  /** Optional bounded history window this pull requested. */
  retention?: SyncRetentionWindow;
  tombstones: Tombstones;
  pages: number;
  /** What the server says it acted in. Compare it with what you asked for. */
  actedIn: number | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readEcho(response: WireResponse): number | null {
  const raw = response.headers[TENANT_HEADER] ?? response.headers[TENANT_HEADER.toLowerCase()];

  if (raw === undefined) {
    return null;
  }

  const id = Number(raw);

  return Number.isInteger(id) ? id : null;
}

function assertPage(body: unknown): asserts body is SyncPage {
  if (!isRecord(body)) {
    throw new PullError(`The feed answers with a JSON object; got ${typeof body}.`);
  }

  // ⚠️ `label_links` IS NOT ON THIS LIST, DELIBERATELY. It was added to the
  // feed after this client shipped, and the `/v1` promise runs both ways: a
  // build in an app store meets whichever server it meets, and an older one
  // sends no such key. Requiring it here would turn "this server is a version
  // behind" into "this page is malformed", which is the failure that stops the
  // sync rather than degrading it — the label chips simply do not draw.
  for (const key of ['cursor', 'reset', 'more', 'spaces', 'sections', 'tasks', 'links', 'labels', 'tombstones']) {
    if (!(key in body)) {
      throw new PullError(`The feed answered without ${key}. The contract changed, or this is not the feed.`);
    }
  }

  if (typeof body.cursor !== 'string') {
    // ⚠️ THE CURSOR IS OPAQUE AND MUST STAY A STRING. The moment a client
    // round-trips it through its own decoder it starts losing fields the server
    // later adds to it.
    throw new PullError('The cursor must be an opaque string; store it verbatim and send it back unchanged.');
  }
}

/** One request. Exported for tests and for a caller that wants to page by hand. */
export async function pullPage(
  transport: Transport,
  options: { tenantId: number; cursor?: string | null; retention?: SyncRetentionWindow; noteFiles?: boolean; noteTemplatesSig?: string }
): Promise<{ page: SyncPage; actedIn: number | null }> {
  const response = await transport({
    method: 'GET',
    path: '/api/v1/tasks/sync',
    query: {
      ...(options.cursor ? { cursor: options.cursor } : {}),
      // This client stores `habit_notes`; without it the server neither sends nor marks them.
      habit_notes: '1',
      // Likewise `my_reminders` (dev-docs/2026-09-25-multiple-task-reminders.md, D4).
      my_reminders: '1',
      ...(options.noteFiles ? { note_files: '1' } : {}),
      ...(options.noteTemplatesSig !== undefined ? { note_templates_sig: options.noteTemplatesSig } : {}),
      ...(options.retention ? {
        retain_completed_since: options.retention.retainCompletedSince,
        calendar_from: options.retention.calendarFrom,
        calendar_to: options.retention.calendarTo,
      } : {}),
    },
    headers: {
      [TENANT_HEADER]: String(options.tenantId),
      Accept: 'application/json',
    },
  });

  // ⚠️ 403 IS "NOT YOUR WORKSPACE", AND IT IS THE SAME ANSWER FOR ONE THAT DOES
  // NOT EXIST — so it cannot be used to probe which workspace ids are real, and
  // a client must not treat it as "retry with a different id".
  if (response.status === 403) {
    throw new PullError(`Workspace ${options.tenantId} is not one of this account's.`, 403);
  }

  if (response.status !== 200) {
    throw new PullError(`The feed answered ${response.status}.`, response.status);
  }

  assertPage(response.body);

  return { page: response.body, actedIn: readEcho(response) };
}

/**
 * Walk one workspace's feed until the server stops saying `more`.
 *
 * ⚠️ `links`, `labels` AND `label_links` COME FROM THE LAST PAGE, NOT MERGED
 * ACROSS THEM.
 * Both are sent whole every time, because neither table can report a change or
 * a delete — absence from the set IS the tombstone. Merging pages would union
 * away exactly that signal: a link deleted between page one and page three
 * would survive in the union and the card would stay on a board it has left.
 */
export async function pull(transport: Transport, options: PullOptions): Promise<Pull> {
  const limit = options.maxPages ?? MAX_PAGES;

  const spaces: SpaceRow[] = [];
  const sections: SectionRow[] = [];
  const tasks: TaskRow[] = [];
  const notes: NoteRow[] = [];
  const comments: CommentRow[] = [];
  const tombstones: Required<Tombstones> = { space: [], section: [], task: [], note: [], comment: [], time_entry: [] };
  // Accumulated only once a page has actually named the key — `undefined` in
  // the returned `Pull` must still mean "a server that never said", `comments`'
  // own reason, and not "asked and got zero across every page".
  let timeEntries: TimeEntryRow[] | undefined;

  let links: LinkRow[];
  let labels: LabelRow[];
  let labelLinks: LabelLinkRow[];
  let noteLabels: NoteLabelRow[] | undefined;
  let dependencies: DependencyRow[] = [];
  let followers: FollowerRow[] | undefined;
  let pins: PinRow[];
  let noteFolders: NoteFolderRow[];
  let attachments: TaskAttachmentRow[];
  let blocks: TimeBlockRow[] | undefined;
  let homeCards: { stacks: string[][]; stock: string[][] } | undefined;
  let focusPreferences: FocusPreferences | undefined;
  let habits: HabitsWire | undefined;
  let mineLinks: MineLinkRow[] | undefined;
  let mineLabels: MineLabelRow[] | undefined;
  let myReminders: MyReminderRow[] | undefined;
  let mineFlags: MineFlagRow[] | undefined;
  let dayPriorities: DayPriorityRow[] | undefined;
  let weekIntentions: WeekIntentionRow[] | undefined;
  let noteTemplates: NoteTemplateRow[] | undefined;
  let noteTemplatesSig: string | undefined;
  let fieldDefinitions: FieldDefinitionRow[] | undefined;
  let fieldValues: FieldValueRow[] | undefined;
  let savedViews: SavedViewRow[] | undefined;
  let activity: ActivityRow[] | undefined;
  let activityReset = false;
  let activityPeople: Record<string, string> | undefined;
  let spaceVisits: Record<string, number> | undefined;
  let activitySeen: { at: string | null } | undefined;
  let composeDefaults: ComposeDefaults | undefined;
  let habitNotes: HabitNotes | undefined;
  let homeLatest: HomeLatest | undefined;
  let reminders: ReminderSettings | undefined;
  let personalSpaceId: number | null | undefined;
  let spaceRoles: SpaceRoleRow[] | undefined;
  let cursor = options.cursor ?? null;
  let reset = false;
  let actedIn: number | null = null;
  let pages = 0;

  for (;;) {
    const { page, actedIn: echo } = await pullPage(transport, {
      tenantId: options.tenantId,
      cursor,
      retention: options.retention,
      noteFiles: options.noteFiles,
      noteTemplatesSig: options.noteTemplatesSig,
    });

    pages++;
    actedIn = echo ?? actedIn;

    if (pages === 1) {
      // `reset` is the server answering a request that carried no cursor. Only
      // the first page of a walk can carry it, and a later page claiming it
      // would mean the walk itself restarted underneath us.
      reset = page.reset === true;
    }

    spaces.push(...page.spaces);
    sections.push(...page.sections);
    tasks.push(...page.tasks);
    links = page.links;
    labels = page.labels;
    labelLinks = page.label_links ?? [];
    noteLabels = page.note_labels;
    dependencies = page.dependencies ?? [];
    followers = page.followers;
    pins = page.pins ?? [];

    // ⚠️ ACCUMULATED, LIKE TASKS, BECAUSE NOTES ARE PAGED. The three whole-set
    // buckets above take the LAST page's answer; a paged one has to keep every
    // page or the walk delivers only its tail.
    notes.push(...(page.notes ?? []));
    comments.push(...(page.comments ?? []));

    if (page.time_entries !== undefined) {
      timeEntries = [...(timeEntries ?? []), ...page.time_entries];
    }

    // ⚠️ A RESET ON A LATER PAGE DISCARDS WHAT EARLIER PAGES OF THIS WALK
    // CARRIED: the server started its activity walk again under a new scope.
    if (page.activity_reset === true) {
      activity = [];
      activityReset = true;
    }
    if (page.activity !== undefined) {
      activity = [...(activity ?? []), ...page.activity];
    }
    activityPeople = page.activity_people ?? activityPeople;
    spaceVisits = page.space_visits ?? spaceVisits;
    activitySeen = page.activity_seen ?? activitySeen;
    composeDefaults = page.compose_defaults ?? composeDefaults;
    habitNotes = page.habit_notes ?? habitNotes;
    homeLatest = page.home_latest ?? homeLatest;
    reminders = page.reminders ?? reminders;
    noteFolders = page.note_folders ?? [];
    attachments = page.attachments ?? [];
    if (page.blocks !== undefined) {
      blocks = page.blocks;
    }
    // The last page's answer, like `blocks` above.
    if (page.home_cards !== undefined) {
      homeCards = page.home_cards;
    }
    if (page.focus_preferences !== undefined) {
      focusPreferences = page.focus_preferences;
    }
    if (page.habits !== undefined) {
      habits = page.habits;
    }
    if (page.mine_links !== undefined) {
      mineLinks = page.mine_links;
    }
    if (page.mine_label_task !== undefined) {
      mineLabels = page.mine_label_task;
    }
    if (page.mine_flags !== undefined) {
      mineFlags = page.mine_flags;
    }
    if (page.day_priorities !== undefined) {
      dayPriorities = page.day_priorities;
    }
    if (page.week_intentions !== undefined) {
      weekIntentions = page.week_intentions;
    }

    if (page.my_reminders !== undefined) {
      myReminders = page.my_reminders;
    }
    if (page.note_templates !== undefined && page.note_templates_sig !== undefined) {
      noteTemplates = page.note_templates;
      noteTemplatesSig = page.note_templates_sig;
    }
    fieldDefinitions = page.field_definitions;
    fieldValues = page.field_values;
    savedViews = page.saved_views;
    // The last page's answer, like the whole sets above — and left
    // `undefined` by a server that does not send the key at all.
    personalSpaceId = page.personal_space_id;
    spaceRoles = page.space_roles;

    tombstones.space.push(...page.tombstones.space);
    tombstones.section.push(...page.tombstones.section);
    tombstones.task.push(...page.tombstones.task);
    tombstones.note.push(...(page.tombstones.note ?? []));
    tombstones.comment.push(...(page.tombstones.comment ?? []));
    tombstones.time_entry.push(...(page.tombstones.time_entry ?? []));

    if (page.more !== true) {
      cursor = page.cursor;
      break;
    }

    // ⚠️ A CURSOR THAT DOES NOT MOVE IS AN INFINITE LOOP, NOT A SLOW SWEEP.
    // Checked rather than trusted, because the failure is a phone that pulls
    // for ever on somebody's mobile data.
    if (page.cursor === cursor) {
      throw new PullError('The feed said there was more but returned the same cursor; refusing to loop.');
    }

    cursor = page.cursor;

    if (pages >= limit) {
      throw new PullError(`The feed was still paging after ${limit} pages; refusing to loop.`);
    }
  }

  return {
    cursor: cursor as string,
    reset,
    spaces,
    sections,
    tasks,
    links,
    labels,
    labelLinks,
    noteLabels,
    dependencies,
    followers,
    pins,
    notes,
    comments,
    timeEntries,
    noteFolders,
    attachments,
    blocks,
    homeCards,
    focusPreferences,
    habits,
    mineLinks,
    mineLabels,
    myReminders,
    mineFlags,
    dayPriorities,
    weekIntentions,
    noteTemplates,
    noteTemplatesSig,
    fieldDefinitions,
    fieldValues,
    savedViews,
    activity,
    activityReset,
    activityPeople,
    activitySeen,
    spaceVisits,
    composeDefaults,
    habitNotes,
    homeLatest,
    reminders,
    retention: options.retention,
    personalSpaceId,
    spaceRoles,
    tombstones: {
      space: [...new Set(tombstones.space)],
      section: [...new Set(tombstones.section)],
      task: [...new Set(tombstones.task)],
      note: [...new Set(tombstones.note)],
      comment: [...new Set(tombstones.comment)],
      time_entry: [...new Set(tombstones.time_entry)],
    },
    pages,
    actedIn,
  };
}
