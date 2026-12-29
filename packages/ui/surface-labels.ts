import { surfaceStrings } from './generated/surface';
import { choice } from './mine-labels';

export function surfaceLabels(locale: string, appName = 'PiJu') {
  const t = (key: string): string => (surfaceStrings[locale]?.[key] ?? key).replaceAll(':app', appName);
  return {
    loading: t('loading'), notesEmpty: t('shared_notes_empty'), pinned: t('comment_pinned'),
    noteImport: t('note_import'), noteImportHint: t('note_import_hint'), saveFailed: t('save_failed'),
    todayHeading: t('shared_today_heading'), todayEmpty: t('shared_today_empty'), waitingHeading: t('shared_waiting_heading'),
    groups: { overdue: t('shared_group_overdue'), today: t('due_today'), tomorrow: t('due_tomorrow'), week: t('shared_group_week'), later: t('shared_group_later'), someday: t('schedule_none') },
    openCount: (count: number) => t(count === 1 ? 'shared_open_one' : 'shared_open_count').replaceAll(':count', String(count)),
    homeFilesHeading: t('shared_home_files_heading'), homeFilesEmpty: t('shared_home_files_empty'),
    homeMentionsHeading: t('shared_home_mentions_heading'), homeMentionsEmpty: t('shared_home_mentions_empty'),
    homeApprovalsHeading: t('shared_home_approvals_heading'), homeApprovalsEmpty: t('shared_home_approvals_empty'),
    // The same card where the device has no stored identity: the rows are
    // everyone's open approvals, so the sentence may not claim they are yours.
    homeApprovalsHeadingAny: t('shared_home_approvals_heading_any'), homeApprovalsEmptyAny: t('shared_home_approvals_empty_any'),
    homeShowMore: (count: number) => t(count === 1 ? 'shared_home_show_more_one' : 'shared_home_show_more_count').replaceAll(':count', String(count)),
    // My tasks' three scopes — `MyTaskQuery::SCOPES`, keyed the same way the
    // date groups above are, so a caller can index straight off `MineScope`.
    scopes: { all: t('scope_all'), assigned: t('scope_assigned'), personal: t('scope_personal') },
    // ⚠️ ONE SENTENCE PER HALF, NOT ONE FOR "SOMETHING IS MISSING". They have
    // different causes and different remedies: an older server for the first,
    // a directory this device has never been given for the second.
    mineUnknown: { personal: t('shared_mine_personal_unknown'), assigned: t('shared_mine_assigned_unknown') },
    // The phone's More screen. `allSynced` takes an already-formatted time.
    account: t('account'), close: t('close'),
    // D-phone-redesign: the Display sheet's "Show on rows" section heading.
    rowColumnsHeading: t('mobile_show_on_rows'),
    // My tasks' ⋯: the completed toggle, the grouping picker and its section-mode bucket.
    showCompleted: t('mobile_show_completed'), showSubtasks: t('mobile_show_subtasks'), groupBy: t('mobile_group_by'),
    groupBys: { date: t('schedule_tab_date'), section: t('section') } as Record<string, string>,
    assignedToMe: t('assigned_to_me'),
    pinnedReorderHint: t('pinned_reorder_hint'),
    // The phone's Notes screen: row menu, swipes, bulk and folder words.
    notes: {
      open: t('note_open'), pin: t('note_pin'), unpin: t('note_unpin'), delete: t('note_delete'),
      confirmDelete: t('note_confirm_delete'), confirmBulkDelete: t('notes_bulk_delete_confirm'),
      confirmFolderDelete: t('folder_confirm_delete'), folderDeleteCost: t('folder_confirm_delete_cost'),
      unfiled: t('notes_unfiled'), count: (count: number) => choice(t('notes_count'), count), pickSpace: t('notes_pick_space'),
      titleLabel: t('note_title'), titlePlaceholder: t('note_title_placeholder'), new: t('note_new'), save: t('save'),
      folderNew: t('note_folder_new'), folderName: t('note_folder_name'), folderRename: t('note_folder_rename'),
      folderDelete: t('note_folder_delete'), folderEmpty: t('note_folder_empty'), shareFolderConfirm: t('share_folder_confirm'),
      folderTopLevel: t('folder_top_level'), folderMoveConfirm: t('share_folder_move_confirm'),
      folderSharedViaParent: t('share_folder_via_parent'),
      folderShared: t('share_folder_is_shared'), filteredNoDrag: t('notes_filtered_no_drag'),
      sortedNoDrag: (order: string) => t('notes_sorted_no_drag').replaceAll(':order', order),
    },
    // A space page: its mast's face tile and the "Just my tasks" chip (`MineScreen`'s quick chips).
    space: { iconAndColour: t('icon_and_colour'), quickMine: t('quick_mine') },
    // The phone's Google Calendar screen (D23) — the web tab's own words.
    google: {
      title: t('google_calendar'), dateline: t('google_dateline'), connect: t('google_connect'),
      connected: t('google_connected'), failed: t('google_connect_failed'), unverified: t('google_state_mismatch'),
      full: (count: number) => t('google_accounts_full').replaceAll(':count', String(count)),
    },
    // The phone's own calendars (2026-09-25-phone-device-calendars.md): settings, the Agenda's line, the Month's count.
    phoneCalendars: {
      title: t('phone_calendars_title'), dateline: t('phone_calendars_dateline'), offer: t('phone_calendars_offer'),
      show: t('phone_calendars_show'), dismiss: t('phone_calendars_dismiss'), off: t('phone_calendars_off'),
      allow: t('phone_calendars_allow'), openSettings: t('phone_calendars_open_settings'), switch: t('phone_calendars_switch'),
      home: t('phone_calendars_home'), privacy: t('phone_calendars_privacy'), allHidden: t('phone_calendars_all_hidden'), error: t('phone_calendars_error'),
      untitled: t('sub_event_untitled'), dayItems: (count: number) => choice(t('calendar_day_items'), count),
    },
    // The rail's workspace lens (`Chrome::lens()`) and the note under it (`WorkspaceLensNote::for()`).
    lens: {
      label: t('rail_workspace_label'), all: t('home_all_workspaces'), clear: t('workspace_lens_clear'),
      showing: (name: string) => t('rail_workspace_showing').replaceAll(':name', name),
      narrowed: (name: string) => t('workspace_lens_narrowed').replaceAll(':name', name),
    },
    // A board's own order control: the web's toolbar words, `sort_manual` first.
    boardSort: { sort: t('sort'), board: t('sort_manual'), due: t('sort_due'), priority: t('sort_priority') },
    sync: {
      needsYou: t('mobile_needs_you'),
      syncing: t('mobile_sync_syncing'), notYet: t('mobile_sync_not_yet'), offline: t('mobile_sync_offline'), lost: t('mobile_sync_lost'),
      allSynced: (when: string) => t('mobile_sync_all_synced').replaceAll(':when', when),
      waiting: (count: number) => t(count === 1 ? 'mobile_sync_waiting_one' : 'mobile_sync_waiting').replaceAll(':count', String(count)),
    },
  };
}
