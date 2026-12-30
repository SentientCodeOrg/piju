import { taskDetailStrings } from './generated/task-detail';

export function taskDetailLabels(locale: string) {
  const t = (key: string): string => taskDetailStrings[locale]?.[key] ?? key;
  return {
    missingTask: t('shared_task_unavailable'),
    /** The phone's assignee field's own small label, above the name — never `assignee`, which labels the picker/column heading. */
    assignedTo: t('assigned_to'),
    // Fix round, finding 6: the chip row's own "Description"/"Assign" labels
    // were English-only legacy strings (`strings.ts`) — these two were
    // already in the generated bundle for the web, just not read here yet.
    description: t('description'),
    assignee: t('assignee'),
    subtasks: t('subtasks'),
    noSubtasks: t('shared_no_subtasks'),
    comments: t('comments_tab'),
    noComments: t('no_comments'),
    somebody: t('comment_unknown_author'),
    edited: t('shared_edited'),
    sending: t('conflict_sending'),
    attachments: t('attachments'),
    noAttachments: t('shared_no_attachments'),
    attachmentsReadOnly: t('shared_attachments_read_only'),
    loading: t('loading'),
    openFile: t('shared_open_file'),
    openingFile: t('shared_file_opening'),
    openFileFailed: t('shared_file_open_failed'),
    fileGone: t('shared_file_gone'),
    openFileRefused: t('shared_file_refused'),
    openFileUnpaired: t('shared_file_unpaired'),
    shareFile: t('shared_file_share'),
    noPreview: t('shared_file_no_preview'),
    removeFile: t('shared_file_remove'),
    removeFileConfirm: t('shared_file_remove_confirm'),
    removeFileFailed: t('shared_file_remove_failed'),
    close: t('close'),
    /** `:names is writing…|:names are writing…` — the live notices, composed by `useTaskPresence`. */
    typing: t('someone_typing'), editing: t('someone_editing_description'),
    deleteFile: t('delete'),
    report: t('report'),
    moreActions: t('more_actions'),
    waitingFor: t('blocked_by'),
    waitingOnThis: t('blocking'),
    // The drawer's header, status line, ⋯ Add rows and the done banner.
    back: t('menu_back'), priority: t('priority'),
    moveTo: t('move_to'), moveToSpace: t('move_to_space'), addWhen: t('add_when'),
    addSubtask: t('add_subtask'), addAttachment: t('attachment_add'), addComment: t('write_comment'),
    doneNote: t('done_undo_note'), undo: t('done_undo'),
    // `:count day late|:count days late` — every locale's form is two-way.
    daysLate: (count: number) => (t('days_late').split('|')[count === 1 ? 0 : 1] ?? '').replaceAll(':count', String(count)),
    completedCount: (done: number, total: number) => t('shared_subtasks_count').replaceAll(':done', String(done)).replaceAll(':total', String(total)),
    // The task menu: duplicate/follow-up/convert, add-to-board, transfer, delete.
    personalSpace: t('personal_space'),
    duplicateTask: t('duplicate_task'), createFollowUp: t('create_follow_up'),
    approve: t('approve'), requestChanges: t('request_changes'), reject: t('reject'),
    followUpCreated: t('follow_up_created'), madeOpen: t('made_open'),
    convertedToNote: t('converted_to_note'), convertedToSpace: t('converted_to_space'),
    convertTo: t('convert_to'), typeTask: t('type_task'), typeMilestone: t('type_milestone'), typeApproval: t('type_approval'),
    convertSubtask: t('convert_subtask'), convertNote: t('convert_note'), convertSpace: t('convert_space'),
    addToBoard: t('add_to_board'), boardMakeHome: t('board_make_home'), boardRemove: t('board_remove'),
    // The eye — "who can see this task" (`AccessSheet.tsx`'s own
    // `AccessPanel`, `board_home` doubling as the panel's HOME badge word,
    // same as `TaskDetailAccessProps.homeBadgeLabel` on web/desktop).
    accessTitle: t('access_title'), accessFailed: t('access_failed'), accessNone: t('access_none'),
    accessPartial: t('access_partial'), boardHome: t('board_home'),
    boardConfirmAssignee: t('board_confirm_assignee'), includeSubtasks: t('include_subtasks'),
    joinWorkspace: t('join_workspace'), transferToWorkspace: t('transfer_to_workspace'), transferDisclaimer: t('transfer_disclaimer'),
    deleteTask: t('delete_task'), deleteTitle: t('delete_title'), deleteBinNote: t('delete_bin_note'),
    deleteQuestion: t('delete_question'), deleteTake: t('delete_take'), deleteTakeNote: t('delete_take_note'),
    deleteKeep: t('delete_keep'), deleteKeepNote: t('delete_keep_note'), deleteKeptNote: t('delete_kept_note'), deleteGo: t('delete_go'),
    confirmMilestone: t('confirm_milestone'), confirmMilestoneCost: t('confirm_milestone_cost'), confirmMilestoneGo: t('confirm_milestone_go'),
    confirmNote: t('confirm_note'), confirmNoteBody: t('confirm_note_body'), confirmNoteGo: t('confirm_note_go'),
    confirmNoteKeeps: t('confirm_note_keeps'), confirmNoteLoses: t('confirm_note_loses'),
    confirmSpace: t('confirm_space'), confirmSpaceBody: t('confirm_space_body'), confirmSpaceGo: t('confirm_space_go'),
    confirmSpaceGrants: t('confirm_space_grants'), confirmSpaceLoses: t('confirm_space_loses'), confirmSpaceSubtasks: t('confirm_space_subtasks'),
    confirmCancel: t('confirm_cancel'),
    commentAddReaction: t('comment_add_reaction'), commentReactedBy: t('comment_reacted_by'), commentReactedAndMore: t('comment_reacted_and_more'),
    noParentOptions: t('no_parent_options'), saveFailed: t('save_failed'),
    needsConnection: t('mobile_needs_connection'), shareTaskLink: t('share_task_link'), waitForSync: t('mobile_wait_for_sync'),
    // Fix round (D3/D4 mobile drawer): labels, followers, dependencies,
    // custom fields, comment edit/delete — every one of these keys was
    // already in the generated bundle, just not read by this wrapper yet.
    // Fix round (phone field rows): the Labels row's own muted heading —
    // `labels` was already in the generated bundle for the web's `propRow`,
    // just not read by this wrapper yet.
    labels: t('labels'),
    addLabel: t('add_label'), removeLabel: t('remove_label'), labelNoMatch: t('label_no_match'),
    addPerson: t('add_person'), peopleNoMatch: t('people_no_match'),
    // The phone drawer's redesigned chip row (D-phone-redesign): the missing-
    // label/missing-follower chip's own singular word — never `labels`/
    // `addPerson` above, which are the row's own heading and the web/
    // desktop's shared "+ Add person" ghost.
    chipLabel: t('label'), chipFollower: t('follower'),
    // The followers row's own accessibility label (item 3) — never
    // `addPerson` above, the web/desktop's shared "+ Add person" ghost.
    followersLabel: t('followers'),
    // The collapsed comment pill's own one-word placeholder (item 6).
    commentPlaceholder: t('comment_placeholder'),
    // Whole-round review, item 10: the follower chip's own ✕, "Take :name
    // off" — never `dependencyRemove` (a different feature's label).
    peopleRemove: (name: string) => t('people_remove').replaceAll(':name', name),
    follow: t('follow'), following: t('following'),
    dependencyAdd: t('dependency_add'), dependencyRemove: t('dependency_remove'),
    customFields: t('custom_fields'), searchFields: t('search_fields'), noFieldMatches: t('no_field_matches'),
    search: t('search'), clearDate: t('clear_date'),
    edit: t('edit'), confirmDeleteComment: t('confirm_delete_comment'),
    commentEditCancel: t('comment_edit_cancel'), commentEditSave: t('comment_edit_save'),
    // E: the drawer's Time section — the web's own four field words, the
    // list's empty line, and the timer's own three verbs.
    timeSection: t('time_logged'), noTimeLogged: t('no_time_logged'),
    timeNote: t('time_note'), timePlaceholder: t('time_placeholder'),
    timeAmount: t('time_amount'), timeDate: t('time_date'),
    logTime: t('log_time'), runStart: t('run_start'), runStop: t('run_stop'), runDiscard: t('run_discard'),
    timeEntryDelete: t('time_entry_delete'),
    /** Who logged an entry once their account is erased — `who` arrives null. */
    formerMember: t('time_former_member'),
    noteFullScreen: t('note_full_screen'), noteExitFullScreen: t('note_exit_full_screen'),
    timerUnattended: t('timer_unattended'), timerElsewhere: t('timer_elsewhere'),
    amountInvalid: t('time_not_understood'),
    merge: t('merge_duplicate'), mergeSentence: t('merge_sentence'), history: t('history'), actions: t('actions'),
    // The phone's own `MergeSheet` (`sheets/MergeSheet.tsx`) — the shared Tier
    // A `MergeDialog`'s search/preview/confirm words the drawer's old
    // Alert-only flow never read.
    mergeSearch: t('merge_search'), mergeNoMatch: t('merge_no_match'), mergeNothingMoves: t('merge_nothing_moves'),
    mergeBinNote: t('merge_bin_note'), mergeSwap: t('merge_swap'), mergeBack: t('merge_back'),
    mergeConfirm: t('merge_confirm'), mergeDone: t('merge_done'), mergeFailed: t('merge_failed'),
    // R2p: the mobile drawer's own Reminders row and panel (`ReminderCell`/
    // `ReminderPanel`, `@piju/ui`) — the same six keys the desktop reads off
    // its own `t()` directly.
    // The task's Activity feed (`TaskActivity.tsx`): comments and changes in one list.
    activity: t('activity_tab'), allActivity: t('task_history_all'), loadOlder: t('task_history_load_older'),
    activityLoadFailed: t('activity_load_failed'), noActivity: t('no_activity'),
    oldestFirst: t('oldest_first'), newestFirst: t('newest_first'),
    sortOrder: (order: string) => t('sort_order').replaceAll(':order', order),
    // `1 more change|:count more changes`, folded under a run of three or more.
    moreChanges: (count: number) => (count === 1 ? t('desktop_activity_more_changes_one') : t('desktop_activity_more_changes').replaceAll(':count', String(count))),
    reminders: t('reminders'),
    // Fix round: the phone's "Notify me" field-row heading, beside the reminders proper.
    notifyMe: t('reminders_notify_me'),
    reminderAdd: t('reminder_add'), reminderRemove: t('reminder_remove'),
    reminderAtTime: t('reminder_at_time'), reminderNeedsDue: t('reminder_needs_due'), reminderPast: t('reminder_past'),
  };
}

/**
 * The same projection read key by key, `:name` placeholders filled — for a
 * phone screen hosting a web view whose container reads `t()` (Plan with AI,
 * the bin). A miss answers the key, `PijuT`'s rule.
 */
export function taskDetailT(locale: string): (key: string, params?: Record<string, string | number>) => string {
  return (key, params = {}) => Object.entries(params).reduce(
    (line, [name, value]) => line.replaceAll(`:${name}`, String(value)),
    taskDetailStrings[locale]?.[key] ?? key,
  );
}
