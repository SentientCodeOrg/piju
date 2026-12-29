import type { WorkLabels } from '../views/shared';
import { t, tChoice } from '../../../../resources/js/web/t';

/** The account's locale, read at call time (`../locale.ts`). */
export { desktopLocale } from '../locale';

/**
 * Desktop's vocabulary, read from the loaded locale.
 *
 * ⚠️ CALLED, NOT CACHED. `t()`/`tChoice()` read whatever `store.js` currently
 * has loaded (`PijuT`). `load()` runs again when the account's
 * locale changes (B2), and every call site must see the
 * new strings on its next render rather than the ones this module captured at
 * import time. A caller does `workLabels()` inline or takes a local
 * `const labels = workLabels();` inside a function body — never a module-level
 * `const labels = workLabels()`.
 */
export function workLabels(): WorkLabels {
  return {
    home: t('desktop_home'), mine: t('mobile_my_tasks'), boards: t('boards'), search: t('search'), appearance: t('desktop_appearance'), notes: t('notes_index_title'), plan: t('desktop_plan_title'), focus: t('focus_timer_focus_phase'), stats: t('stats'), habits: t('habits'), activity: t('desktop_nav_activity'), trash: t('trash'),
    // ── Activity (A) — `lang/en/app.php`'s own `activity_*` words.
    activityFilterBoard: t('convert_space'), activityFilterKind: t('desktop_activity_filter_kind'), activityFilterWindow: t('desktop_activity_filter_window'),
    activityAllBoards: t('desktop_activity_all_boards'), activityAllKinds: t('desktop_activity_all_kinds'),
    activityKindDone: t('desktop_activity_kind_done'), activityKindSaid: t('desktop_activity_kind_said'), activityKindWhen: t('desktop_activity_kind_when'),
    activityKindWho: t('people'), activityKindWhere: t('desktop_activity_kind_where'), activityKindNew: t('desktop_activity_kind_new'),
    activityWindow: days => (days === 1 ? t('desktop_activity_window_one') : t('desktop_activity_window', { count: days })),
    activityLastLooked: at => t('desktop_activity_last_looked', { at }),
    activityOnlyPerson: t('desktop_activity_only_person'),
    activityOnlyNamed: name => t('desktop_activity_only_named', { name }),
    activityShowEveryone: t('desktop_activity_show_everyone'),
    activityEmpty: days => (days === 1 ? t('desktop_activity_empty_one') : t('desktop_activity_empty', { count: days })),
    activityEmptyFiltered: days => (days === 1 ? t('desktop_activity_empty_filtered_one') : t('desktop_activity_empty_filtered', { count: days })),
    activitySomeone: t('desktop_event_someone'),
    activityMoreChanges: count => (count === 1 ? t('desktop_activity_more_changes_one') : t('desktop_activity_more_changes', { count })),
    emptyTasks: t('desktop_empty_tasks'), emptyBoards: t('desktop_empty_boards'),
    emptySection: t('desktop_empty_section'),
    emptyNotes: t('desktop_empty_notes'),
    searchLabel: t('desktop_search_tasks_label'), searchNotesLabel: t('desktop_search_notes_label'), searchFilesLabel: t('desktop_search_files_label'),
    searchWaiting: t('desktop_search_tasks_waiting'),
    searchNotesWaiting: t('desktop_search_notes_waiting'),
    searchFilesWaiting: t('desktop_search_files_waiting'),
    searchEmpty: t('desktop_search_tasks_empty'), searchNotesEmpty: t('desktop_search_notes_empty'),
    searchFilesEmpty: t('desktop_search_files_empty'),
    searchCapped: t('desktop_search_capped'), searchTasks: t('tasks'), searchFiles: t('desktop_search_kind_files'),
    searchFilesHint: t('desktop_search_files_hint'),
    back: t('desktop_back_to_tasks'), missingTask: t('desktop_missing_task'), missingNote: t('desktop_missing_note'), noDescription: t('no_description'),
    subtasks: t('desktop_subtasks'), comments: t('comments_tab'), noComments: t('desktop_no_comments'), somebody: t('desktop_somebody'),
    pending: '', done: t('completed'), open: t('desktop_home_space_open'), unassigned: t('unassigned'),
    loadHistory: t('desktop_load_history'), loadingHistory: t('desktop_loading_history'),
    historyOffline: t('desktop_history_offline'),
    historyMissing: t('desktop_history_missing'),
    complete: t('confirm_complete_go'), reopen: t('reopen'), newTitle: t('desktop_new_task_title'), addTask: t('add_task'), pin: t('desktop_pin_space'), unpin: t('desktop_unpin_space'), pinned: t('desktop_pinned'),
    taskTitle: t('desktop_task_title'), description: t('description'), saveDetails: t('desktop_save_details'),
    assign: t('desktop_assign'), labels: t('labels'), move: t('note_move_to'), noSection: t('unsectioned'), deleteTask: t('delete_task'), confirmDelete: t('desktop_confirm_delete'), cancel: t('confirm_cancel'),
    commentPlaceholder: t('desktop_write_comment'), sendComment: t('desktop_send_comment'), commentFailed: t('desktop_comment_failed'),
    editComment: t('edit'), editCommentPlaceholder: t('desktop_edit_comment'), saveComment: t('desktop_save_comment'), deleteComment: t('desktop_delete_comment'),
    noteEmpty: t('desktop_note_empty'),
    newNote: t('desktop_new_note_title'), addNote: t('desktop_add_note'), noteTitle: t('desktop_note_title'), noteBody: t('note_body'),
    deleteNote: t('note_delete'), noteFailed: t('desktop_note_failed'),
    attachFile: t('desktop_md_attach'),
    rescheduleBlurb: t('desktop_reschedule_blurb'),
    rescheduleAction: t('desktop_reschedule_action'), oldest: t('desktop_oldest'), lastLands: t('desktop_last_lands'),
    // ⚠️ THE PRODUCT'S OWN `app.home_approvals`, because this list is that card
    // now. "Waiting on you" stood over every open approval in every workspace,
    // this reader's or not; `waitingForApproval` is what a device with no stored
    // identity gets, where the rows genuinely are everybody's.
    todaysPlan: t('desktop_todays_plan'), waitingOnYou: t('shared_home_approvals_heading'),
    waitingForApproval: t('shared_home_approvals_heading_any'), nothingToday: t('shared_today_empty'),
    orderRecent: t('desktop_your_spaces_recent'), noPins: t('desktop_no_pins'),
    late: count => (count === 1 ? t('desktop_late_one') : t('desktop_late', { count })),
    moves: count => (count === 1 ? t('desktop_moves_one') : t('desktop_moves', { count })),
    openTask: title => t('desktop_open_task', { title }),
    openBoard: (name, workspace) => t('desktop_open_board', { name, workspace }),
    section: name => t('desktop_section_named', { name }),
    // ⚠️ WORDING REUSED FROM `lang/en/app.php` WHERE THE WEB HOME ALREADY SAYS
    // THE SAME THING (`home_customise`/`home_arrange_done`/`home_hide_card`/
    // `home_reset`/`home_customise_hint`).
    yourSpaces: t('desktop_your_spaces'), customise: t('home_customise'), customiseDone: t('home_arrange_done'),
    customiseHint: t('desktop_home_customise_hint'),
    cardsHeading: t('desktop_home_card_add'), cardsNone: t('desktop_home_customise_nothing'),
    cardsHow: t('desktop_cards_how'),
    hideCard: t('desktop_home_hide_card'),
    resetCards: t('desktop_home_reset'),
    resetCardsHint: t('desktop_reset_cards_hint'),
    resetConfirmTitle: t('home_reset_confirm'),
    resetConfirmBody: t('desktop_reset_confirm_body'),
    resetConfirmGo: t('home_reset_go'),
    // ── The old toolbar's words Search and the group headings still read
    // (`lang/en/app.php`'s own words).
    mineSortWhen: t('sort_due'),
    mineFilterPriority: t('priority'),
    mineAnyPriority: t('desktop_any_priority'), mineAnyLabel: t('desktop_any_label'),
    mineUnassigned: t('unassigned'), mineNoLabel: t('desktop_unlabelled'),
    mineQuickOverdue: t('shared_group_overdue'), mineQuickWeek: t('desktop_window_next_week'),
    mineClear: t('notes_clear'),
    // ── My tasks' bulk bar — the web's own `bulk_*`/`mark_*`/`select_task`
    // words, `lang/en/app.php`'s `js` group, read verbatim for parity
    // (`useMineSelection.ts`'s own `buildLabels`/`deleteSelected`).
    mineBulkRegion: t('bulk_actions'),
    mineBulkSelected: t('bulk_selected'),
    mineBulkSelectAll: t('bulk_select_all'),
    mineBulkSelectNone: t('bulk_select_none'),
    mineBulkMarkComplete: t('mark_complete'),
    mineBulkMarkIncomplete: t('mark_incomplete'),
    mineBulkPriority: t('priority'),
    mineBulkAssignee: t('assignee'),
    mineBulkSections: t('sections'),
    mineBulkUnsectioned: t('unsectioned'),
    mineBulkDelete: t('delete'),
    mineBulkClear: t('bulk_clear'),
    mineSelectTask: t('select_task'),
    mineBulkDeleteConfirmTitle: t('bulk_delete_confirm'),
    mineBulkDeleteConfirmBody: t('bulk_delete_body'),
    mineBulkDeleteConfirmCost: t('bulk_delete_cost'),
    mineBulkDeleteConfirmGo: t('delete'),
    mineBulkDone: count => t('bulk_done', { count }),
    mineBulkPartial: (done, missed) => t('bulk_partial', { done, missed }),
    mineBulkNone: t('bulk_none'),
    // ── The search page's filter row — `lang/en/app.php`'s own words for the
    // keys named on `WorkLabels`'s own docblock for this group.
    searchFilterType: t('task_kind'), searchFilterAnyType: t('desktop_files_type_all'), searchFilterTaskKind: t('type_task'),
    searchFilterCompletionStatus: t('desktop_completion_status'), searchFilterHideCompleted: t('hide_completed'),
    searchFilterAnyDue: t('desktop_any_due'),
    searchResultKindNote: t('result_kind_note'), searchResultKindFile: t('result_kind_file'),
    // ── My tasks' row menu — see `WorkLabels`'s own docblock on this group.
    mineRowMenu: t('row_menu'),
    mineRowMarkComplete: t('mark_complete'), mineRowMarkIncomplete: t('mark_incomplete'),
    mineRowOpenDetails: t('open_task_details'),
    mineRowConvertTo: t('convert_to'), mineRowTypeTask: t('type_task'), mineRowTypeMilestone: t('type_milestone'), mineRowTypeApproval: t('type_approval'),
    mineRowOnlyMe: t('visibility_only_me'), mineRowOnBoards: count => tChoice('on_boards', count), mineRowRepeats: t('repeat'),
  };
}
