<?php

/**
 * ⚠️ THE ROOT-LEVEL KEYS, NOT THE `js` GROUP, each shared projection reads — by
 * generated file. `build-shared-ui.php` projects them and SharedUiProjectionTest
 * checks them against this same list; anything else a projection holds must be
 * a `js` key. Root keys are the ones no browser `PijuT` reads: Blade's own task
 * detail strings, the phone's More screen, and the rich editor's `md_*` buttons.
 */
return [
    // Two column words, then the toolbar's panels and the count chip — the
    // words `MineScreen::toolbarChrome()`/`mast()` resolve for the web.
    'mine' => [
        'task_visibility', 'workspace',
        // Smart-list presets (`TaskSavedViewService::PRESETS` labels).
        'quick_no_date', 'quick_pinned', 'quick_held', 'quick_waiting', 'quick_done_week',
        'sort', 'sort_manual', 'sorts_count', 'add_sort', 'clear_sorts', 'remove_sort', 'move_sort_up', 'move_sort_down', 'reorder_sort',
        'sort_title', 'sort_due', 'sort_priority', 'sort_label', 'sort_modified', 'sort_completed', 'sort_space', 'sort_workspace',
        'sort_dir_title_asc', 'sort_dir_title_desc', 'sort_dir_due_asc', 'sort_dir_due_desc',
        'sort_dir_priority_asc', 'sort_dir_priority_desc', 'sort_dir_label_asc', 'sort_dir_label_desc',
        'sort_dir_modified_asc', 'sort_dir_modified_desc',
        'sort_dir_completed_asc', 'sort_dir_completed_desc', 'sort_dir_space_asc', 'sort_dir_space_desc',
        'sort_dir_workspace_asc', 'sort_dir_workspace_desc',
        // A space page's assignee order (`TaskSort::OPTIONS`).
        'sort_assignee', 'sort_dir_assignee_asc', 'sort_dir_assignee_desc',
        'group', 'clear_grouping', 'group_due', 'group_section', 'group_priority', 'group_assignee', 'group_label',
        'group_space', 'group_completed', 'created_by', 'created_by_me',
        // D10's creator/created keys and the stamp buckets' words; D11's saved views row.
        'sort_creator', 'sort_created', 'sort_dir_creator_asc', 'sort_dir_creator_desc', 'sort_dir_created_asc',
        'sort_dir_created_desc', 'group_creator', 'group_created', 'group_modified', 'group_later', 'group_yesterday',
        'group_older', 'creator_unknown', 'created_on', 'any_creator', 'saved_views',
        'filter', 'filters_count', 'clear_filters', 'quick_filters', 'quick_on', 'quick_incomplete', 'quick_completed',
        'window_overdue', 'window_next_week', 'add_filter', 'remove_filter', 'no_more_filters', 'any_priority',
        'any_label', 'any_assignee', 'any_space', 'any_due', 'filter_due', 'completion_status', 'hide_completed', 'space',
        'task_count', 'visibility_short_personal', 'visibility_personal', 'personal_pop_body', 'personal_pop_task',
        'personal_pop_person',
        'window_today', 'window_next_month', 'window_dated', 'window_undated', 'modified_on', 'completed_on', 'any_time',
        'window_last_week', 'window_last_month', 'window_finished', 'window_unfinished', 'unlabelled',
        // Custom fields: the filter trio, the unanswered heading, a field order's direction words.
        'custom_field', 'any_field', 'field_condition', 'field_matches', 'field_any_answer', 'field_no_answer',
        'field_value', 'field_value_placeholder',
        'sort_dir_field_text_asc', 'sort_dir_field_text_desc', 'sort_dir_field_select_asc', 'sort_dir_field_select_desc',
        'sort_dir_field_number_asc', 'sort_dir_field_number_desc', 'sort_dir_field_date_asc', 'sort_dir_field_date_desc',
        'sort_dir_field_checkbox_asc', 'sort_dir_field_checkbox_desc',
        // The view switch: its List tab and the strip's own name (`SpaceTabStrip::for()`).
        'list', 'view',
        // The board: its view tab (and the two not built yet), a done column's
        // flag, a card's "Personal task" (`Space::contextLabel()`) and the WIP count.
        'board', 'calendar', 'timeline_view', 'done_section', 'personal_task', 'wip_over', 'wip_within',
        // A board column's rename field and the board's details panel (3c).
        'section_name', 'board_details', 'card_details',
        // Section grouping's last group — `MyTasksController`'s `assignedGroup` label.
        'scope_assigned',
        // The calendar (3d): `MineScreen::calendarChrome()`'s mode picker, details,
        // window bar, drag hint, grid and year words.
        'calendar_year', 'calendar_month', 'calendar_week', 'calendar_window', 'calendar_details',
        'detail_due', 'detail_assignee', 'detail_labels', 'detail_priority', 'detail_fields',
        'previous_year', 'next_year', 'this_year', 'previous_month', 'next_month', 'this_month',
        'previous_week', 'next_week', 'this_week', 'calendar_drag_hint', 'hint_show', 'hint_hide',
        'add_task_on', 'no_due_date', 'undated_drop_hint', 'google_event',
        'year_keys', 'year_scale', 'year_nothing', 'year_scale_none', 'year_scale_light', 'year_scale_some', 'year_scale_heavy',
        // The agenda (3e): the day and days modes, their window bar and span stepper, the drag hint, the empty day and the zoom.
        'calendar_days', 'calendar_day', 'calendar_schedule', 'calendar_schedule_empty', 'calendar_schedule_end', 'all_day', 'open_in_agenda', 'previous_day', 'next_day', 'today', 'previous_days', 'next_days', 'these_days',
        'calendar_days_of', 'calendar_days_more', 'calendar_days_fewer', 'days_drag_hint', 'agenda_drag_hint',
        'nothing_due', 'agenda_zoom', 'agenda_zoom_in', 'agenda_zoom_out', 'time_block_task_unavailable',
        // The timeline (3f): `MineScreen::timelineChrome()`'s zoom pair, the detail and critical-path switches.
        'timeline_zoom', 'timeline_zoom_in', 'timeline_zoom_out', 'gantt_detail', 'gantt_critical', 'gantt_critical_short', 'gantt_summary_of',
        // The phone's views menu (My tasks left header item): saved-view save/rename/update/delete/name prompts, and the menu's own label.
        'saved_view_save_this', 'saved_view_rename', 'saved_view_update', 'saved_view_delete', 'saved_view_name_hint',
        'saved_view_needs_a_name', 'saved_view_name_taken', 'saved_view_open_mine_here', 'saved_view_stop_mine_here', 'views_menu',
        // The same menu on a space (`SavedViewsPicker`'s own star).
        'saved_view_set_default', 'saved_view_unset_default',
    ],
    'task-detail' => ['more_actions', 'blocked_by', 'blocking', 'done_undo_note', 'done_undo', 'write_comment', 'move_to', 'add_when', 'personal_space',
        // The phone's Plan with AI refusing an oversized document before it uploads.
        'ai_extract_file_too_big',
        // The phone drawer's redesigned chip row (D-phone-redesign): the
        // missing-follower/missing-label chip's own singular word — never
        // 'followers'/'labels' (the row's own plural heading), and never
        // 'add_person' (shared with the web/desktop's own "+ Add person").
        'follower', 'label',
        // The followers field row's own accessibility label (item 3) — the
        // row itself draws no heading text, unlike assignee/reminders/labels.
        'followers',
        // The collapsed comment pill's own one-word placeholder (item 6) —
        // never `write_comment` above, the expanded composer's own sentence.
        'comment_placeholder'],
    'surface' => [
        'account', 'mobile_needs_you', 'sort', 'sort_manual', 'sort_due', 'sort_priority',
        'mobile_sync_syncing', 'mobile_sync_all_synced', 'mobile_sync_not_yet', 'mobile_sync_waiting_one',
        'mobile_sync_waiting', 'mobile_sync_offline', 'mobile_sync_lost', 'mobile_show_completed', 'mobile_show_subtasks', 'mobile_group_by',
        // The rail's workspace lens and its note — `Chrome::lens()`'s and `WorkspaceLensNote::for()`'s words.
        'rail_workspace_label', 'rail_workspace_showing', 'home_all_workspaces', 'workspace_lens_narrowed', 'workspace_lens_clear',
        // Notes' Import — the web control's own words (`NotesScreen::labels()`).
        'note_import', 'note_import_hint',
        // Nested folders (D4): "Move to…"'s top level and its shared-target question.
        'folder_top_level', 'share_folder_move_confirm', 'share_folder_via_parent',
        // The rail's pins, arranged: `Chrome::rail()`'s `reorderHint`.
        'pinned_reorder_hint',
        // A space page's mast face tile and its "Just my tasks" chip.
        'icon_and_colour', 'quick_mine',
        // D23: the phone's Google Calendar screen — the web tab's own words.
        'google_calendar', 'google_dateline', 'google_connect', 'google_connected', 'google_connect_failed',
        'google_accounts_full', 'google_state_mismatch',
        // The phone's own calendars (2026-09-25-phone-device-calendars.md): its settings, the Agenda's line and the Month count.
        'phone_calendars_title', 'phone_calendars_dateline', 'phone_calendars_offer', 'phone_calendars_show',
        'phone_calendars_dismiss', 'phone_calendars_off', 'phone_calendars_allow', 'phone_calendars_open_settings',
        'phone_calendars_switch', 'phone_calendars_home', 'phone_calendars_privacy', 'phone_calendars_all_hidden', 'phone_calendars_error',
        'calendar_day_items', 'sub_event_untitled',
        // D-phone-redesign: the Display sheet's "Show on rows" section heading,
        // and useRowColumns' save-failed notice.
        'mobile_show_on_rows', 'mobile_columns_save_failed',
        // The phone's Notes screen: ⋯ menu, folder modal and heading menu, the publish confirm.
        'note_new', 'note_folder_new', 'note_folder_name', 'note_folder_rename', 'note_folder_delete', 'note_folder_empty',
        'save', 'note_title_placeholder', 'share_folder_confirm',
        // The desktop's Notes screen: a shared shelf's word, and why the list cannot be dragged.
        'share_folder_is_shared', 'notes_filtered_no_drag', 'notes_sorted_no_drag',
    ],
    // Home's top section and the cards the desktop draws from local rows —
    // `HomeScreen::needsYou()`/`dueSoon()`/`masthead()`/`shift()`/`taskRows()`
    // and the blocked/approvals/notes cards' own words.
    // The daily note's header and the Home line (`JournalHeader`, the Today card).
    'journal' => [
        'journal_today', 'journal_prev_day', 'journal_next_day', 'journal_priority', 'journal_due', 'journal_done',
        'journal_habits', 'journal_day_plan', 'journal_empty_past', 'journal_empty_future', 'journal_template_name',
        'journal_state_kept', 'journal_state_missed', 'journal_state_skipped',
    ],
    'home' => [
        'home_pinned_heading', 'home_pinned_all',
        'home_needs_you', 'shift_overdue', 'home_see_all', 'home_nothing_due', 'due_soon', 'home_none_soon',
        'days_late', 'subtask_of', 'home_waiting', 'priority_urgent', 'priority_high', 'priority_low',
        'due_overdue', 'home_overdue_for_you', 'home_showing_of', 'due_today', 'home_due_today', 'done_this_week', 'add_task', 'home_clear_today',
        'home_blocked', 'home_none_blocked', 'home_approvals',
        'home_notes', 'home_notes_latest', 'pinned', 'home_none_notes', 'home_none_notes_pinned', 'home_notes_mine',
        'when_today', 'when_tomorrow', 'when_yesterday', 'when_monday', 'when_next_monday', 'next_week',
        'shift_overdue_n', 'shift_count', 'shift_reaches', 'shift_explained', 'shift_start', 'shift_do',
        'row_menu', 'mark_complete',
        // The "Latest tasks" and space-overview cards (desktop).
        'home_assigned', 'home_assigned_to_you', 'home_added_by_you', 'home_none_assigned', 'home_none_added',
        'home_space_open', 'home_space_late', 'home_space_soon', 'home_space_done',
        'home_space_load', 'home_space_unassigned', 'home_space_others', 'home_space_quiet',
        // The "All quiet" line.
        'home_quiet', 'home_quiet_assigned', 'home_quiet_mentions',
        // The stale review ("Still relevant?").
        'home_review_title', 'home_review_progress', 'home_review_reschedule', 'home_review_tomorrow', 'home_review_next_week',
        'home_review_someday', 'home_review_done', 'home_review_drop', 'home_review_skip', 'home_review_close', 'home_review_empty', 'home_review_open',
        // The Spaces widget's empty state, shared with SpacesView.tsx's own (`no_spaces`).
        'no_spaces',
        // The day sheet (2026-10-15-home-day-sheet.md): the headline's three sentences, the late bar and its
        // toggle, Coming up, New for you, and the words the tiles and the Plan door reuse. `home_setup_line`
        // is the server's alone (`gettingStarted.line`) and stays out.
        'home_head_both', 'home_head_late_only', 'home_head_today_only', 'home_late_title', 'home_late_oldest',
        'home_late_show', 'home_late_hide', 'home_coming_up', 'home_day_none', 'home_day_more',
        'home_new_for_you', 'home_for_you', 'home_pull_one',
        'your_spaces', 'your_spaces_all', 'home_link_week', 'plan_title',
        // Today's top priority and the week's intentions (2026-10-19-home-week-and-day-focus.md): the
        // words of `HomeScreen::intentions()['words']`, which a device with no server reads from here.
        'home_priority_label', 'home_priority_empty', 'home_priority_placeholder', 'home_priority_unlink',
        'week_line_label', 'week_open_nudge', 'save', 'close',
    ],
    // A phone-scheduled reminder's title: the push's own `notify_event_reminder`.
    'schedule' => ['notify_event_reminder'],
    'focus' => [
        'focus', 'focus_lead', 'focus_none', 'focus_none_hint', 'focus_wrapped', 'focus_done',
        'focus_not_now', 'focus_not_now_hint', 'focus_another', 'focus_defer_today', 'focus_defer_tomorrow',
        'focus_defer_next_week', 'focus_steps', 'focus_description_more', 'focus_description_less',
        'focus_on_space', 'focus_no_date', 'focus_asked_done', 'focus_timer_start', 'focus_timer_stop',
        'open_in_page', 'focus_settings_dateline', 'focus_settings_intro', 'focus_settings_run_heading',
        'focus_settings_save', 'focus_settings_reset_button', 'focus_settings_saved', 'focus_settings_reset',
        'focus_settings_failed', 'focus_minutes_label', 'focus_minutes_hint', 'focus_break_label',
        'focus_break_hint', 'focus_log_heading', 'focus_log_label', 'focus_log_hint', 'focus_log_warning',
        'focus_chosen_note', 'focus_default_note', 'focus_minutes_invalid', 'focus_break_invalid',
    ],
];
