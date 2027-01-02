<?php

/**
 * Tasks module strings.
 *
 * The `js` array is what controllers hand to the view as $translations, which
 * is what window.t() reads. Without it t() silently returns the key.
 */

return [
    'module_name' => 'Tasks',

    // Spaces
    'spaces' => 'Spaces',
    'space' => 'Space',
    'new_space' => 'New space',
    'no_spaces' => 'No spaces yet.',
    'no_spaces_hint' => 'A space holds one team\'s work — its board, its sections and the people who can see it. Create one to get started.',
    // ⚠️ THE SAME SENTENCE THE EMPTY STATE OPENS WITH, minus its call to
    // action. A reader who already has forty spaces does not need telling to
    // create one; a reader looking at somebody else's list still needs telling
    // what the thing in front of them IS. Two keys rather than one so the
    // second half can differ without the first drifting apart.
    'spaces_intro' => 'A space holds one team\'s work — its board, its sections, and the people who can see it. A task can live in more than one.',
    'your_spaces' => 'Your spaces',
    'your_spaces_recent' => 'Recent',
    'your_spaces_all' => 'All spaces',
    // ⚠️ THE FRONT PAGE'S OWN VOCABULARY. Home stopped being a task list
    // and became a set of cards, each answering one question; these are the
    // questions. {@see App\Services\Tasks\OverviewDigest}.
    'open_count' => '{0} nothing open|{1} 1 open|[2,*] :count open',
    'done_this_week' => '{1} 1 done this week|[2,*] :count done this week',
    'home_needs_you' => 'Needs you now',
    'home_see_all' => 'See all',
    'home_overdue_for_you' => 'overdue for you',
    'home_space_late_count' => '{1} :count late|[2,*] :count late',
    'home_space_late_title' => 'Late across the whole space, whoever it\'s assigned to',
    'home_showing_of' => 'Showing :shown of :total · See all',
    'home_due_today' => 'due today',
    'home_quiet' => 'All quiet:',
    'home_quiet_assigned' => 'no new assignments',
    'home_quiet_mentions' => 'no mentions',

    // ⚠️ THE WAY BACK OUT OF A TICK, AND TOP-LEVEL RATHER THAN IN THE `js`
    // GROUP. `delete_undo` below is a browser string because `task-undo.js`
    // reads it through `PijuT`; these two are read by the CONTROLLER and sent
    // as props (`HomeScreen::labels()`), which is what the handbook asks of a
    // sentence that cannot change before the server speaks again. Ticking a
    // task off a React card takes its row away at once — the same felt cost as
    // a delete, wanting the same way back.
    'done_undo_note' => 'Task completed.',
    'done_undo' => 'Undo',
    'home_nothing_due' => 'Nothing late, nothing due today.',
    // ⚠️ THE WAY OUT OF TWO CAPPED, FIXED LISTS. Both cards above answer in
    // date order and neither can be re-cut: "what else is that Thursday" and
    // "where does this land in my week" are windows, not rows, and the windows
    // are on My tasks. Every one of these names the WINDOW it opens rather than
    // the page — "This week" is Monday to Sunday and is deliberately not the
    // rolling seven days the card above it counts.
    //
    // ⚠️ THE KEYS ARE NAMED FOR THE CATALOGUE, not for the bar: `home_link_x`
    // is the label of the entry `x` in {@see App\Services\Tasks\HomeQuickLinks},
    // which is the one place that decides where each goes.
    'home_link_agenda' => 'Day',
    'home_link_week' => 'This week',
    'home_link_month' => 'This month',
    'home_link_list' => 'As a list',
    'home_link_board' => 'As a board',
    'home_link_timeline' => 'On a timeline',
    'home_link_notes' => 'Notes',
    'home_link_files' => 'Files',
    'home_links' => 'Quick links',
    'home_links_lead' => 'Go to',
    'home_link_hint' => 'Open in My tasks',
    'home_link_move' => 'Move this link',
    'home_link_remove' => 'Take this link off the bar',
    'home_link_add' => 'Add a link',
    'home_link_none' => 'Every link is already on the bar.',
    // The bar with nothing on it. It is reachable — a reader may take all four
    // off — and without a sentence the row would simply be gone, which reads as
    // the feature having broken rather than as their own doing.
    'home_link_empty' => 'No quick links. Press Customise to put some back.',
    'home_approvals' => 'Waiting on your approval',
    'home_blocked' => 'Waiting on somebody else',
    'home_mentions' => 'You were mentioned',
    'home_assigned' => 'Latest tasks',
    'home_assigned_to_you' => 'Assigned to you',
    'home_added_by_you' => 'Added by you',
    'home_files' => 'Latest files',
    'home_notes' => 'Notes',
    'home_notes_latest' => 'Latest',
    // ⚠️ "My notes", NOT "See all". The card spans every space and the
    // screen it leads to is one space's — the reader's own — so the words
    // have to name that rather than promise the whole of what is above them.
    'home_notes_mine' => 'All notes',
    'home_none_notes_pinned' => 'No notes pinned yet.',
    // The Home "Today" card's own title. Not "My day" or "Today's plan" —
    // "Today" alone matches the other card titles' length and lets the
    // glyph and the row count say the rest.
    'home_today_plan' => 'Today',
    // ⚠️ THE SPACE CARD'S OWN VOCABULARY. It is the one card about a SPACE
    // rather than about the reader, so its words have to name the space's
    // facts — not "yours".
    'home_space' => 'Space overview',
    'home_space_none' => "You'll see details here once you've been added to a space, or create one.",
    'home_space_add_named' => 'Space overview: :space',
    'home_space_open' => 'Open',
    'home_space_late' => 'Late',
    'home_space_soon' => 'Next 7 days',
    'home_space_done' => 'Done this week',
    'home_space_load' => 'Who is carrying it',
    'home_space_unassigned' => 'Nobody yet',
    'home_space_others' => '{1} and 1 other|[2,*] and :count others',
    'home_space_quiet' => 'Nothing open on this space.',
    'space_card_refused' => 'That space is no longer available to you.',
    'space_card_no_room' => 'There is no room for another space card.',
    'home_show_more' => 'Show :count more|Show :count more',
    'row_menu' => 'More actions',
    'shift_overdue' => 'Reschedule all late',
    'when_next_monday' => 'Next Monday',
    'shift_overdue_n' => 'Reschedule :count late…',
    'home_close_yesterday' => 'Close yesterday →',
    'home_close_last_week' => 'Close last week →',
    'shift_start' => 'Start from',
    'shift_explained' => 'The oldest late task moves to the day you pick. Everything else keeps the gaps between them, so the order you were working in survives.',
    'shift_do' => 'Reschedule them',
    'shift_count' => ':count task moves|:count tasks move',
    'shift_reaches' => 'through :day',
    'home_customise' => 'Customise',
    'home_arrange_done' => 'Done',
    'home_customise_hint' => 'Some widgets are hidden. Click on Customise to add them.',
    'home_customise_how' => 'Press ✕ on a section to take it off the page. Pick from the list below to put it back.',
    'home_customise_nothing' => 'Every widget is already on the page.',
    'home_card_add' => 'Add a widget',
    'home_reset' => 'Reset the widgets',
    'home_reset_hint' => 'Puts every widget back where it started, including the ones you have taken off, and points the space cards at the spaces you have pinned. Your quick links are left alone.',
    'home_reset_links' => 'Reset the links',
    'home_reset_links_hint' => 'Puts the bar back to the links everybody starts with. Your widgets are left alone.',
    'home_hide_card' => 'Take this card off the page',
    'home_move_card' => 'Move this card',
    // Short enough for a chip — `blocked_flag` is the sentence the tooltip and
    // the confirm dialog use, and it does not fit beside a title.
    'home_waiting' => 'Waiting on :count',
    'home_waiting_age' => '{0} today|{1} 1 day|[2,*] :count days',
    'home_clear_today' => 'Clear for today',
    'home_head_both' => ':late late and :today due today.|:late late and :today due today.',
    'home_head_late_only' => ':count late.|:count late.',
    'home_head_today_only' => ':count due today.|:count due today.',
    'home_late_title' => ':count task is late|:count tasks are late',
    'home_late_oldest' => 'Oldest from :date',
    'home_late_show' => 'Show',
    'home_late_hide' => 'Hide',
    'home_coming_up' => 'Coming up',
    'home_day_none' => 'Nothing due',
    'home_day_more' => ':count more|:count more',
    'home_new_for_you' => 'New for you',
    'home_for_you' => 'For you',
    'home_pull_one' => 'Pull one into today',
    'home_setup_line' => 'Getting set up: :done.',
    'home_summary_due' => ':count due today|:count due today',
    'home_summary_meetings' => ':count meeting, first at :time|:count meetings, first at :time',
    'home_summary_late' => ':count late, oldest :age',
    'home_summary_age' => ':count day|:count days',
    'home_start_title' => 'Getting started',
    'home_start_space' => 'Create a space',
    'home_start_task' => 'Add your first task',
    'home_start_due' => 'Give a task a due date',
    'home_start_plan' => 'Plan a block of time',
    'home_start_invite' => 'Invite someone',
    'home_start_dismiss' => 'Dismiss',
    'home_start_guide' => 'Read the guide',
    'home_start_progress' => ':done of :total done',
    'home_start_optional' => ':step (optional)',
    'home_review_open' => 'Review :count stale|Review :count stale',
    'home_review_moved' => 'moved once|moved :count times',
    'home_review_title' => 'Still relevant?',
    'home_review_progress' => ':n of :total',
    'home_review_reschedule' => 'Reschedule',
    'home_review_tomorrow' => 'Tomorrow',
    'home_review_next_week' => 'Next week',
    'home_review_someday' => 'Someday',
    'home_review_done' => 'Done',
    'home_review_drop' => 'Drop',
    'home_review_skip' => 'Skip',
    'home_review_close' => 'Close',
    'home_review_empty' => 'Nothing stale left',
    'home_swipes_label' => 'Swipe rows on a phone',
    'usage_home_heading' => 'Home cards — last 30 days',
    'usage_home_col_card' => 'Card',
    'usage_home_col_hide' => 'Hidden',
    'usage_home_col_restore' => 'Restored',
    'usage_home_col_fold' => 'Folded',
    'usage_home_col_unfold' => 'Unfolded',
    'usage_home_col_open' => 'Opened',
    'usage_home_empty' => 'No card activity yet.',
    // ⚠️ EVERY CARD KEEPS ITS PLACE, EMPTY OR NOT. A front page whose sections
    // appear and disappear per reader is one nobody can learn — "where are my
    // files?" has no answer if the card is simply absent. These are the quiet
    // lines that hold the shape.
    'home_none_soon' => 'Nothing due in the next week.',
    'home_none_blocked' => 'Nothing is waiting on anybody else.',
    'home_none_mentions' => 'Nobody has named you lately.',
    'home_none_assigned' => 'Nothing new has been assigned to you.',
    'home_none_added' => 'You have not added anything lately.',
    'home_none_files' => 'No files added lately.',
    'home_none_notes' => 'No notes written lately.',
    // ⚠️ THE ZERO FORM DROPS THE CLAUSE, NOT JUST THE NUMBER — "No plan yet —
    // 0 tasks due today" invents a debt that is not there. The {0} case is
    // its own shorter sentence, the way `home_streak_days`' is.
    'home_today_plan_empty' => '{0} No plan yet.|{1} No plan yet — 1 task due today.|[2,*] No plan yet — :count tasks due today.',
    // The overflow row's own words — past the eight-row cap, to the planner
    // rather than revealed in place, so it reads differently from
    // `home_show_more` above even though both count what did not fit.
    'home_today_plan_more' => '+:count more|+:count more',
    'spaces_search_placeholder' => 'Search spaces…',
    'spaces_sort_team' => 'By team',
    'spaces_sort_name' => 'By name',
    'spaces_sort_recent' => 'Recently updated',
    'spaces_none_match' => 'No space matches that.',
    'spaces_none_archived' => 'Nothing is archived.',
    'spaces_archived_count' => '{1} :count archived space|[2,*] :count archived spaces',
    'archived' => 'Archived',
    'show_archived' => 'Show archived',
    // The rail item for everything that belongs to the PERSON rather than to
    // a workspace — their name, how they sign in, how the product looks
    // and speaks to them. The workspace's own are the Collaboration section;
    // `settings` is the dialog's word for itself.
    'account' => 'Account',
    'settings' => 'Settings',
    'settings_for' => 'Settings for :name',
    // The dialog's three groups, see TasksNavigation::sections(): the account, how the product behaves for you, what it connects to outside.
    'preferences' => 'Preferences',
    'connections' => 'Connections',
    // The first row of a section's sidebar, and the strip above the app bar on a phone.
    'section_back' => 'Back to your work',
    // The rail item for the product's own screens — superadmins only.
    'system' => 'System',
    'system_mailbox' => 'Mailbox',
    'system_log' => 'Log',
    'system_audit' => 'Audit',
    'system_bugs' => 'Bugs & ideas',
    'system_jobs' => 'Jobs',
    'log_dateline' => 'The last entries of the application log, newest first — superadmins only',
    'log_file_label' => 'File',
    'log_level_label' => 'Level',
    'log_level_any' => 'Any level',
    'log_query_placeholder' => 'A word in the message or the trace',
    'log_filter' => 'Filter',
    'log_window_note' => ':file is :size; the last :read of it were read.',
    'log_capped' => 'Showing the newest :shown of :matched matching entries.',
    'log_empty' => 'Nothing in that window matches.',
    'mail_system_dateline' => 'Where forwarded mail arrives, for every workspace — superadmins only',
    'usage_workspace_label' => 'Workspace',
    'usage_workspace_go' => 'Show',
    'usage_workspace_search' => 'Name, address or id',
    'usage_plan_chip' => 'Plan: :plan',
    'usage_tier_label' => 'Plan',
    'usage_tier_all' => 'Every plan',
    'usage_tier_option' => ':name (:count)',
    'usage_tier_personal' => 'Single people',
    'usage_tier_workspace' => 'Workspaces',
    'usage_tier_personal_one' => 'One person',
    'usage_tier_workspace_one' => 'Workspace',
    'usage_members_count' => '{0} nobody in it|{1} 1 person in it|[2,*] :count people in it',
    'usage_workspace_capped' => 'Showing the first :shown of :matched — search by name, by the owner\'s address, or by id.',
    'usage_workspace_none' => 'Nothing matches that.',

    // ⚠️ THE SETTINGS SEARCH READS THESE, and it reads them out of THIS file:
    // TasksSettingsIndex entries must start `tasks.`, so a label living in
    // `profile.php` or `security.php` would be indexed as its own key. The
    // hints are deliberately full of the words nobody puts in a heading —
    // "2FA", "Authy", "Face ID", "backup codes" — because the hint is what
    // actually does the finding.
    'settings_profile' => 'Your profile',
    'settings_profile_hint' => 'Your name, the address you sign in with, your language and your time zone.',
    'settings_photo' => 'Your photo',
    'settings_photo_hint' => 'The picture that appears beside your name on every space, picker and drawer.',
    'settings_password' => 'Password',
    'settings_password_hint' => 'Change your password. Doing so signs out every other device.',
    'settings_totp' => 'Authenticator app',
    'settings_totp_hint' => 'Two-factor, two-step, 2FA, one-time code, TOTP, Google Authenticator, 1Password, Authy.',
    'settings_email_code' => 'Code by email',
    'settings_email_code_hint' => 'Two-factor by email: a code sent to your address each time you sign in.',
    'settings_recovery' => 'Recovery codes',
    'settings_recovery_hint' => 'Backup codes for when you have lost your phone and cannot reach your authenticator.',
    'settings_paired_apps' => 'Paired apps',
    'settings_paired_apps_hint' => 'The phones, watches and tablets signed in to this account, and the key each one holds.',
    'settings_passkeys' => 'Passkeys',
    'settings_passkeys_hint' => 'Sign in with Face ID, Touch ID, a fingerprint, Windows Hello or a security key instead of a password.',

    // The settings dialog, which is every settings tab opened over the page
    // rather than navigated to.
    // ⚠️ THE SEARCH LOOKS FOR SETTINGS, NOT FOR TABS — the placeholder has to
    // say so, because a box above a list of nine tabs reads as a filter over
    // those nine words and people then do not type what they are looking for.
    'settings_search_placeholder' => 'Search settings — quiet hours, goals, calendars…',
    'settings_search_short' => 'Search settings…',
    'settings_search_none' => 'Nothing in settings matches “:term”.',
    'settings_panel_failed' => 'That tab could not be loaded.',
    'settings_loading' => 'Loading…',
    'settings_retry' => 'Try again',
    'settings_tab_unavailable' => 'Not available yet.',
    'settings_back' => 'All settings',
    'timezone_narrow' => 'Type more to narrow the list',

    // The Teams tab has no sentence of its own on the page; the search index
    // needs one, because "teams" alone is a word nobody searches for when what
    // they actually want is to change who can see a space.
    'teams_intro' => 'Who can see which spaces. A space is shared with a team rather than with a list of people, so a change here reaches every space that team is on.',
    // trans_choice: the space's masthead counts what is on it.
    'task_count' => '{0} No tasks|{1} 1 task|[2,*] :count tasks',
    // ⚠️ THE NOUN ALONE, no number in it. Trash renders the count inside its
    // own <strong> so trash.js can rewrite that one node as rows are restored
    // or purged; a plural string carrying `:count` would put the number in
    // twice. Same word, different job from `task_count` above.
    'task_count_bare' => '{0} tasks|{1} task|[2,*] tasks',
    'space_count' => '{0} No spaces|{1} 1 space|[2,*] :count spaces',

    // Visibility
    'save' => 'Save',
    'icon' => 'Icon',
    // ⚠️ IT NO LONGER SAYS "name, description, colour and icon". Those are
    // edited in the space's own header and on its card — see
    // app.partials.space-identity — and this block is what is left.
    'space_hint' => 'Where this space rolls up, and what happens to it when the work is done.',
    'duplicate_space' => 'Duplicate',
    'save_as_template' => 'Save as template',
    'copy_space_access' => 'Also copy people and teams',
    'duplicate_space_go' => 'Duplicate space',
    'save_template_go' => 'Save template',
    'start_from_template' => 'Start from template',
    'template_none' => 'None — empty space',
    'space_templates' => 'Templates',
    'template_name' => 'Template name',
    'danger_zone' => 'Archive or delete',
    'archive_hint' => 'Archiving hides the space and keeps everything in it. Deleting takes its tasks with it.',
    'visibility' => 'Visibility',
    'visibility_private' => 'Private — chosen people only',
    'visibility_personal' => 'Personal — only you',
    'visibility_team' => 'Team — chosen teams and people',
    'visibility_tenant' => 'Everyone in the workspace',
    // ⚠️ THE SAME FOUR ANSWERS IN ONE WORD, for the space header's audience
    // button — see app.partials.space-share. The sentences above are what the
    // Access panel and the settings screen say, where there is room to explain;
    // in a 52px bar beside the space's name, "Private — chosen people only" was
    // the widest thing on the row and said nothing the panel does not say
    // better one press later.
    'visibility_short_private' => 'Private',
    'visibility_short_personal' => 'Personal',
    'visibility_short_team' => 'Team',
    'visibility_short_tenant' => 'Everyone',

    // Roles
    'role_owner' => 'Owner',
    'role_editor' => 'Editor',
    'role_commenter' => 'Commenter',
    'role_viewer' => 'Viewer',
    'role_author' => 'Author',
    // :role is already lowercased. The code a client matches is `forbidden`, not this text.
    'needs_role' => 'This needs the :role role.',

    // Spaces a task lives on
    // ⚠️ "SPACE", NOT "BOARD". The container is a `task_space` in the schema
    // and a space on screen; "board" is reserved for the kanban VIEW of one
    // (`?view=board`) and for nothing else. A task can be on several spaces.
    'on_boards' => '{1} On 1 space|[2,*] On :count spaces',
    'boards' => 'Spaces',
    'add_to_board' => 'Add to space',
    'board_name' => 'Space name',
    'include_subtasks' => 'Include sub-tasks',
    'section' => 'Section',
    'sections' => 'Sections',
    'new_section' => 'New section',
    'unsectioned' => 'No section',
    'section_pick_hint' => ':name — click to change',
    'done_section' => 'Completes tasks dropped here',

    // Tasks
    'source_remove' => 'Remove the source link',
    'source_open' => 'Open the source page',
    'tasks' => 'Tasks',
    'new_task' => 'New task',
    'no_tasks' => 'Nothing here yet. Add a task below, or from a day on the calendar.',

    /*
     * ⚠️ WHAT `/mine` SAYS WHEN IT IS SHOWING A PAGE RATHER THAN THE LIST.
     * Work surfaces page 11: a response carries at most
     * `App\Services\MineWire::PAGE_SIZE` rows, and says so with `hasMore`.
     * Two different things reach this sentence and it is true of both — a
     * first page with a cursor behind it, and the rarer `truncated` case
     * where `MineWire::DISPLAY_CAP` (or an order SQL cannot express) means no
     * cursor will ever reach the rest. `files_truncated` is the same sentence
     * for the same reason on a space's file cabinet; this one says "the
     * first" rather than "the most recent", because which rows a page holds
     * is the READER'S own order here, not a fixed one.
     */
    'mine_truncated' => 'Showing the first :count tasks. Narrow the list with a filter or a search to see the rest.',
    'due' => 'Due',
    'start' => 'Start',
    'due_time' => 'Time',
    // —─ Which clock a time on this picker means ──────────────────
    'schedule_zone_note' => 'Times are your own clock, :zone. A task due at nine is due at nine wherever you are.',
    // Said the way a person says it: DueLabel names the three days that have
    // names of their own, and lets Carbon and Intl name the rest. Distinct
    // from due_today below, which is the name of a My Tasks BUCKET — the
    // two are the same word in English and drift apart everywhere else.
    // What KIND of thing a task is. A milestone is a point in time rather
    // than a span; an approval is work whose completion is a decision.
    'type_task' => 'Task',
    'type_milestone' => 'Milestone',
    'type_approval' => 'Approval',
    'approval_approved' => 'Approved',
    'approval_changes_requested' => 'Changes requested',
    'approval_rejected' => 'Rejected',
    'approve' => 'Approve',
    'request_changes' => 'Request changes',
    'reject' => 'Reject',
    // The two words a checkbox field is READ as. Its stored form is 1 or
    // nothing; neither is a thing to print at somebody.
    'field_yes' => 'Yes',
    'field_no' => 'No',
    'copy_of' => 'Copy of :title',
    'follow_up_title' => 'Follow-up: :title',
    'follow_up_body' => 'Follows on from [:title](:url).',
    // ---- custom fields, defined per space
    'custom_fields' => 'Fields',
    'custom_fields_hint' => 'Extra columns this space keeps: a client, a budget line, a stage. They belong to this space — a task moved elsewhere arrives without them.',
    'field_name' => 'Field name',
    'field_type' => 'Type',
    'field_choices' => 'Choices',
    'field_choices_hint' => 'One choice per line',
    'add_choice' => 'Add choice',
    'choice_clear_colour' => 'Clear the colour',
    // ---- one-press starting points
    'field_templates_hint' => 'Or start from one of these — you can rename it, re-list its choices and recolour them afterwards.',
    'field_template_already' => 'This space already has that field: ":name".',
    'template_status' => 'Status',
    'template_status_todo' => 'To do',
    'template_status_doing' => 'In progress',
    'template_status_blocked' => 'Blocked',
    'template_status_done' => 'Done',
    'template_health' => 'Health',
    'template_health_on_track' => 'On track',
    'template_health_at_risk' => 'At risk',
    'template_health_off_track' => 'Off track',
    'template_effort' => 'Effort',
    'template_effort_small' => 'Small',
    'template_effort_medium' => 'Medium',
    'template_effort_large' => 'Large',
    'template_effort_xlarge' => 'Extra large',
    'template_review' => 'Review',
    'template_review_draft' => 'Draft',
    'template_review_in_review' => 'In review',
    'template_review_changes' => 'Changes requested',
    'template_review_approved' => 'Approved',
    'template_waiting_on' => 'Waiting on',
    'template_waiting_on_nobody' => 'Nobody',
    'template_waiting_on_colleague' => 'Colleague',
    'template_waiting_on_external' => 'External party',
    'template_waiting_on_decision' => 'Decision',
    'no_fields' => 'No fields yet.',
    'field_type_text' => 'Text',
    'field_type_number' => 'Number',
    'field_type_date' => 'Date',
    'field_type_select' => 'Dropdown',
    'field_type_checkbox' => 'Checkbox',
    'label_name' => 'Label name',
    'add_section' => 'Add section',
    'personal_space' => 'Personal',
    // What a card, a chip, a row or the drawer calls the reader's own space.
    // Not its name: "My tasks" under a task title reads as a heading.
    'personal_task' => 'Personal task',
    // The app bar's heading on a task's own page when its space has gone.
    // `tasks.space_id` is NOT NULL, so this names a deleted space rather
    // than a task that never had one.
    'no_space' => 'No space',
    'preview' => 'Preview',
    'personal_space_hint' => 'Only you can see this space.',
    'add_to_personal' => 'My tasks (personal)',
    'collapse_section' => 'Collapse or expand this section',
    'section_name' => 'Section name',
    'when_today' => 'Today',
    'when_tomorrow' => 'Tomorrow',
    'when_yesterday' => 'Yesterday',
    'when_monday' => 'Monday',
    // ⚠️ THE MAGNITUDE, NOT THE FACT. The bucket heading above an overdue row
    // already says it is late; what no screen said was BY HOW MUCH, and "15
    // Jul" against a today in August is arithmetic the reader was doing in
    // their head. {@see \App\Services\Tasks\DueLabel::lateBy()}.
    'days_late' => ':count day late|:count days late',
    'assignee' => 'Assignee',
    'collaborators' => 'Collaborators',
    'add_collaborator' => 'Add collaborator',
    'unassigned' => 'Unassigned',
    'subtasks' => 'Sub-tasks',
    'subtask_view' => 'Filter and sort sub-tasks',
    'open_task_details' => 'Open task details',
    'nested_subtasks' => 'Has its own sub-tasks — open it to see them',
    'subtask_of' => 'Sub-task of :name',
    'priority' => 'Priority',
    'priority_low' => 'Low',
    'priority_medium' => 'Medium',
    'priority_high' => 'High',
    'priority_urgent' => 'Urgent',
    'completed' => 'Completed',

    // Collaboration
    'comments' => 'Comments',
    'attachments' => 'Attachments',
    'follow' => 'Follow',
    'following' => 'Following',
    'move_to_space' => 'Move to space…',
    'more_actions' => 'More actions',
    'edit' => 'Edit',
    'followers' => 'Followers',
    // The phone drawer's chip row (D-phone-redesign): a missing field's own
    // singular word, never the row's own plural heading above.
    'follower' => 'Follower',
    'event_created' => 'created this task',
    'event_assigned' => 'assigned it to :name',
    'event_unassigned' => 'removed the assignee',
    'event_moved' => 'moved it from :from to :to',
    'event_moved_space' => 'moved it to another space',
    'event_moved_within' => 'changed where it sits in the list',
    'event_completed' => 'completed it',
    'event_reopened' => 'reopened it',
    'event_commented' => 'commented',
    'event_comment_pinned' => 'pinned a comment',
    'event_comment_unpinned' => 'unpinned a comment',
    'event_attached' => 'attached :file',
    'event_a_file' => 'a file',
    'event_labels_added' => 'added :labels',
    'event_labels_removed' => 'removed :labels',
    'event_labels_changed' => 'added :added and removed :removed',
    'event_labels_touched' => 'changed the labels',
    'event_duplicated' => 'made a copy: :title',
    'event_followed_up' => 'started a follow-up: :title',
    'event_converted_to_space' => 'turned this into a space: :name',
    'event_follower_added' => 'put :name on this task',
    'event_follower_removed' => 'took :name off this task',
    'event_somebody' => 'somebody',
    'event_a_space' => 'a space',
    'event_merged' => 'merged a duplicate into this one: :title',
    'event_converted_to_note' => 'turned this into a note: :title',
    'event_converted_from_note' => 'made this from a note: :title',
    'event_a_note' => 'a note',
    'event_type_changed' => 'made this a :to',
    'event_approval_approved' => 'approved it',
    'event_approval_changes_requested' => 'asked for changes',
    'event_approval_rejected' => 'rejected it',
    'event_a_task' => 'a task',
    'event_someone' => 'Someone',
    // Email to task — see dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md.
    // ⚠️ :from IS THE SENDER, WHO IS PROVENANCE AND NOT AUTHORITY. The actor
    // shown beside this sentence is the person whose secret address it was sent
    // to; the sentence names who wrote it.
    'event_email_inbound' => 'received this by email from :from',

    // The events a task's own fields moving leaves behind — see
    // dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md §4.5.
    // ⚠️ ONE SENTENCE PER FACT, NOT ONE PER SAVE. The drawer writes several
    // fields in one request and each of them is its own row, because a record
    // that said "updated the task" would answer nothing anybody asks it.
    'event_due_set' => 'set the deadline to :date',
    'event_due_moved' => 'moved the deadline from :from to :to',
    'event_due_cleared' => 'removed the deadline',
    'event_due_touched' => 'changed the deadline',
    'event_priority_set' => 'set the priority to :priority',
    'event_priority_cleared' => 'removed the priority',
    'event_priority_touched' => 'changed the priority',
    'event_renamed' => 'renamed it — it was ":from"',
    'event_described' => 'edited the description',
    'event_deleted' => 'moved it to the bin',
    'event_deleted_with' => 'moved it to the bin, with :count sub-tasks',
    'event_field_set' => 'set :field to :value',
    'event_field_cleared' => 'cleared :field',
    'event_a_field' => 'a field',
    'event_time_logged' => 'logged :time',

    // ── The rows that are about a SPACE and not about a task. Phase 6 of
    // dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md.
    // ⚠️ THE GRANT SENTENCES NAME THE ROLE. "Gave Marta access" and "gave Marta
    // access as an owner" are different facts about a private space, and the
    // second is the one an audit asks for.
    'event_space_created' => 'made this space',
    'event_space_duplicated' => 'duplicated this space from ":from"',
    'event_space_renamed' => 'renamed the space — it was ":from"',
    'event_space_member_added' => 'gave :name access as :role',
    'event_space_member_removed' => 'took :name off this space',
    'event_space_team_added' => 'gave the :name team access as :role',
    'event_space_team_removed' => 'took the :name team off this space',
    'event_space_visibility' => 'changed who may see this space: :to',
    'event_space_archived' => 'archived this space',
    'event_space_restored' => 'brought this space back',
    'event_note_created' => 'wrote the note ":title"',
    'event_note_edited' => 'rewrote the note ":title"',
    'event_note_deleted' => 'deleted the note ":title"',
    'event_note_restored' => 'restored the note ":title"',
    'event_note_restored_version' => 'restored an earlier version of the note ":title"',
    'event_some_role' => 'a member',

    // ── The rows that are about the WORKSPACE and not about any space — see
    // Activity::TYPE_MEMBER_JOINED. Only somebody who RUNS that workspace is
    // ever served one, so these two sentences are the roster's own history.
    // ⚠️ THEY NAME THE DOOR. A link bound to an address arrived in that
    // person's mail; an open one is a way in for whoever holds it, and which
    // of the two happened is the fact an admin is entitled to.
    'event_member_joined_invitation' => 'joined the workspace as :role, on an invitation',
    'event_member_joined_link' => 'joined the workspace as :role, on an open link',
    // ⚠️ THE SAME TWO SENTENCES WITH NO ROLE IN THEM, for a row whose stored
    // role this version cannot name. Guessing would be an audit line
    // asserting the wrong one — see TaskEventSentence.
    'event_member_joined_invitation_no_role' => 'joined the workspace, on an invitation',
    'event_member_joined_link_no_role' => 'joined the workspace, on an open link',
    'event_a_workspace' => 'a workspace',

    // ── The activity page: the module's record, as opposed to the bell, which
    // is its triage. See dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md.
    // ⚠️ ENGLISH SAYS "Activity" AND THE OTHER TWO MUST NOT. Projects owns
    // *Attività* / *Actividad* in this application, which is why Italian and
    // Spanish keep "Task" untranslated for a task — the same collision.
    'activity' => 'Activity',
    'activity_filter_board' => 'Space',
    'activity_filter_kind' => 'What happened',
    'activity_filter_window' => 'How far back',
    'activity_all_boards' => 'Every space',
    'activity_all_kinds' => 'Everything',
    'activity_kind_done' => 'Finished and reopened',
    'activity_kind_said' => 'Written',
    'activity_kind_when' => 'Deadlines and time',
    'activity_kind_who' => 'People',
    'activity_kind_where' => 'Moved',
    'activity_kind_new' => 'Created and binned',
    'activity_window_days' => 'the last day|the last :count days',
    'activity_last_looked' => 'you last looked on :at',
    'activity_new_above' => 'New since you last looked',
    'activity_today' => 'Today',
    'activity_yesterday' => 'Yesterday',
    // ⚠️ THE RELATIVE-TIME VOCABULARY, spelled out rather than sharing
    // 'activity_today' / 'activity_yesterday' above. Those two are the activity
    // feed's own day HEADINGS and move with the feed; these are what
    // Formatter::dateHuman() returns for any "last seen"-style field, which is
    // a different control that would otherwise silently follow the feed's
    // rewording.
    //
    // ⚠️ THE AGO/IN WORDING IS A PATTERN, NEVER A SUFFIX. It TRAILS the value
    // in English and Italian ("3 giorni fa") and LEADS it in Spanish ("hace 3
    // días"), so concatenating a translated 'ago' onto the end produced
    // "3 días hace". The whole phrase is assembled from :value instead.
    //
    // ⚠️ TWO PATTERNS, BECAUSE A DEADLINE HAS NOT HAPPENED YET.
    // Formatter::timeAgo() reads DateInterval::$invert and picks
    // 'time_from_now_pattern'; without it a deadline two hours away reads
    // "2 hours ago". dateHuman() never needs it — a future calendar date falls
    // back to the plain formatted date rather than inventing wording.
    'activity_date_today' => 'Today',
    'activity_date_yesterday' => 'Yesterday',
    'time_ago_pattern' => ':value ago',
    'time_from_now_pattern' => 'in :value',
    'time_just_now' => 'just now',
    'time_year' => 'year',
    'time_years' => 'years',
    'time_month' => 'month',
    'time_months' => 'months',
    'time_day' => 'day',
    'time_days' => 'days',
    'time_hour' => 'hour',
    'time_hours' => 'hours',
    'time_minute' => 'minute',
    'time_minutes' => 'minutes',
    'activity_more_changes' => '1 more change|:count more changes',
    'activity_empty' => 'Nothing happened in the last day that you can see.|Nothing happened in the last :count days that you can see.',
    'activity_empty_filtered' => 'Nothing of that sort happened in the last day that you can see.|Nothing of that sort happened in the last :count days that you can see.',
    'activity_more' => 'Show more',
    'activity_show' => 'Show',
    'activity_only_person' => 'Showing one person only.',
    'activity_only_named' => 'Showing only :name.',
    'activity_show_everyone' => 'Show everyone',
    // ⚠️ THE TITLE FOR A MESSAGE WITH NO SUBJECT, and it is our own words rather
    // than the header's. Several mail clients write the literal `(no subject)`
    // instead of leaving the header out, so trusting it would give one reader a
    // task called `(no subject)` and another `(senza oggetto)` depending on
    // whose client sent it.
    'mail_task_untitled' => 'Email with no subject',

    // ---------------------------------------------------------------------
    // Email to task — the settings tab (phase E2).
    // See dev-docs/modules/tasks/email-to-task.md.
    // ---------------------------------------------------------------------
    'mail_to_task' => 'Email to task',
    'mail_dateline' => 'Your own address, and what arrives on it',
    'mail_intro' => 'Forward a message to your own address and it becomes a task in your personal space, usually within a minute.',
    // ⚠️ THE SHIPPING STATE, SAID AS A STATE AND NOT AS AN ERROR. Two of the
    // three instances may never turn this on, and the reader who meets this
    // sentence has done nothing wrong.
    'mail_not_configured' => 'This product has no tasks mailbox yet, so there is no address to give you. A superadmin sets one up under System.',
    'mail_address_heading' => 'Your address',
    'mail_address_label' => 'Forward mail to',
    'mail_address_hint' => 'The subject becomes the title and the message becomes the first note. Attachments are not carried yet.',
    // ⚠️ THE WARNING, AND IT IS THE OTHER DIRECTION FROM THE CALENDAR FEEDS'.
    // A feed address leaks your work outward; this one lets whoever holds it
    // put work into your list.
    'mail_secret_note' => 'Anyone who knows this address can put a task in your list. Treat it like a password: do not paste it into a shared document or a public thread, and re-issue it if you do.',
    'mail_regenerate' => 'Re-issue',
    'mail_regenerate_hint' => 'Makes a new address. Anything sent to the old one after that is ignored.',
    'mail_regenerate_confirm' => 'Re-issue your address? The old one stops working at once, including any message already on its way, and it cannot be brought back.',
    'mail_regenerated' => 'Your address has been re-issued.',
    'mail_regenerate_failed' => 'Your address could not be re-issued. It has not changed.',
    'mail_switch_heading' => 'Accepting mail',
    'mail_enabled_label' => 'Turn mail sent to my address into tasks',
    'mail_enabled_hint' => 'Turning this off pauses the address without giving it up: nothing is created while it is off, and turning it back on brings the same address back.',
    'mail_paused_hint' => 'Your address is paused. Anything sent to it is ignored and no task is made. Turning this back on brings the same address back — you do not get a new one.',
    'mail_switch_on' => 'Your address is accepting mail again.',
    'mail_switch_off' => 'Your address is paused.',
    'mail_switch_failed' => 'That could not be saved. Your address has not changed.',

    // The instance's own mailbox — drawn only for a superadmin.
    'mail_instance_heading' => 'The tasks mailbox',
    'mail_instance_intro' => 'One mailbox for the whole product, across every workspace. Everybody\'s address is this one with their own secret between the name and the @.',
    'mail_instance_state_on' => 'This mailbox is being polled every minute.',
    'mail_instance_state_off' => 'Nothing is being polled: the address, the server, the account or the password is still missing.',
    // The transport picker on the system mailbox screen.
    'mail_source_label' => 'Where mail is read from',
    'mail_source_imap' => 'An IMAP mailbox',
    'mail_source_resend' => 'Resend',
    'mail_source_hint' => 'Resend receives on the domain it already sends from, and the poller reads it over the API — no mailbox, no password. IMAP is the older way and stays supported; the fields below are its, and they are kept whichever is selected.',
    'mail_source_resend_missing' => 'Resend is selected but there is no API key in the environment, so nothing is being read. Set RESEND_API_KEY and rebuild the config cache.',
    'mail_instance_address_label' => 'Tasks address',
    'mail_instance_address_hint' => 'The address people forward to, before the secret. Emptying it turns email to task off for everybody, in every workspace.',
    'mail_imap_host_label' => 'IMAP server',
    'mail_imap_port_label' => 'Port',
    'mail_imap_encryption_label' => 'Encryption',
    'mail_imap_username_label' => 'Account',
    'mail_imap_username_hint' => 'Leave this empty to sign in as the address above, which is what a dedicated mailbox usually wants.',
    'mail_imap_password_label' => 'Password',
    'mail_password_kept' => 'A password is stored. Leave this empty to keep it.',
    'mail_password_none' => 'No password is stored yet, so nothing is being collected.',
    'mail_imap_folder_label' => 'Folder',
    'mail_instance_save' => 'Save the mailbox',
    'mail_instance_saved' => 'The mailbox has been saved.',
    // ⚠️ SAID WHERE THE MAILBOX IS CHOSEN, not discovered afterwards. The one
    // property this pipeline must keep is that it never answers anybody.
    'mail_instance_inbound_note' => 'Give this a mailbox nobody replies from. Nothing here ever writes back — no bounce, no receipt, no auto-reply — because an answer would confirm to a stranger that a secret address is live.',
    'mail_address_invalid' => 'That does not look like an email address.',
    'mail_port_invalid' => 'The port has to be a number between 1 and 65535.',
    'mail_encryption_invalid' => 'Choose one of the offered kinds of encryption.',
    'mail_field_invalid' => 'That does not look right for this field.',
    'mail_field_too_long' => 'That is too long for this field.',
    // ⚠️ REFUSED RATHER THAN STORED, because a mailbox whose own name already
    // contains a + can never match anybody: the token is read from the FIRST +
    // in the address, so everything after it would be compared against a name
    // that is only half there. Accepting it would give the whole instance an
    // address that quietly collects nothing.
    'mail_address_no_plus' => 'The address cannot contain a "+". Everybody\'s secret goes after the + in this one, so an address that already has one would never match anybody.',

    // What the poller has been doing — superadmin only, poll bookkeeping and no
    // credentials.
    'mail_poll_heading' => 'What the poller found',
    'mail_poll_never' => 'This mailbox has not been polled yet.',
    'mail_poll_last' => 'Last polled :when.',
    'mail_poll_count' => 'Polls so far: :count. Read as far as message :uid in the mailbox.',
    'mail_poll_ok' => 'The last poll reported no error.',
    'mail_poll_error' => 'The last poll failed at :when: :error',
    'mail_poll_quarantined' => 'Messages given up on and stepped over: :count. They are in no task and no ledger row.',

    'no_timeline' => 'Nothing has happened yet.',
    'timeline' => 'Activity',
    'activity_all' => 'All activity',
    'archive_files' => '{0} no files|{1} 1 file|[2,*] :count files',
    'archive_entries' => '{1} 1 entry|[2,*] :count entries',
    'archive_unreadable' => 'This archive could not be read. Download it to open it yourself.',
    'archive_folders' => '{1} 1 folder|[2,*] :count folders',
    'archive_empty' => 'This archive is empty.',
    'archive_truncated' => '… and :count more not listed.',
    'attachment_drop_lead' => 'Drop files here to attach them',
    'attachment_drop_sub' => 'or click to choose — up to :mb MB each',
    // ⚠️ QUICK ADD'S OVERLAY SAYS THIS ONE INSTEAD. Its veil is
    // `pointer-events: none` — it covers the whole dialog, and a layer that
    // swallowed clicks would put a sheet over the box somebody is typing in —
    // so "or click to choose" is an instruction that does nothing there. The
    // paperclip in its head is the click.
    'attachment_drop_limit' => 'Up to :mb MB each',

    // ⚠️ THE HINT AND THE LABEL AT ONCE, on quick add's paperclip. It is an
    // icon-only control, so it needs a name for a screen reader anyway — and
    // dropping is the faster way in and the one nothing on screen can show, so
    // the name says both.
    'quick_add_files_hint' => 'Attach files — or drop them anywhere on this box',
    'attachment_missing' => 'No file was received.',
    'attachment_storage_unwritable' => 'Attachment storage is not writable.',
    'trash' => "Trash",
    'trash_empty' => "Nothing has been deleted.",
    // The bin's own search, and what it says when it finds nothing. ⚠️ NOT
    // `no_results`: over a bin holding forty other things, "Nothing
    // matches" reads as an empty bin.
    'trash_search' => 'Search the bin',
    'trash_no_results' => 'Nothing in the bin matches “:term”.',
    // ⚠️ WHAT THE MASTHEAD COUNTS WHILE A SEARCH IS ON. `task_count_bare`
    // says "3 tasks" beside "deleted tasks stay here for 90 days", which
    // over a narrowed page claims the bin holds three — the same lie
    // `trash_no_results` exists to stop the empty state telling.
    'trash_match_count' => '{0} matching|{1} matching|[2,*] matching',
    'trash_intro' => "Deleted tasks and notes stay here for :days days, then go for good.",
    'trash_restore' => "Restore",
    'trash_deleted_by' => "deleted by :name",
    'trash_deleted_by_you' => "deleted by you",
    'trash_days_left' => ":count days left",
    'trash_days_left_one' => "Last day",
    'trash_expired' => "Going shortly",
    'trash_subtasks' => "with :count sub-task(s)",
    'trash_no_repeat' => "A restored task does not start repeating again: its repeat rule was removed when it was deleted.",
    // ---- Deleting for good. Separate strings from the ordinary delete's on
    // purpose: "Delete" elsewhere in this module means the reversible one, and
    // a reader who reads them as the same word loses work with no undo.
    'trash_purge' => "Delete permanently",
    'trash_empty_all' => "Empty the trash",
    'trash_selected' => "selected",
    'trash_clear_selection' => "Leave selection",
    'trash_select_row' => "Select :title",
    'event_restored' => "restored this task",
    'event_restored_with' => "restored this task and :count more",
    'attachment_name_unavailable' => 'Could not find a free name for this file. Try renaming it.',
    'attachment_unreadable' => 'The uploaded file could not be read.',
    'add_task_on' => 'Add a task on :date',
    'timeline_view' => 'Timeline',

    // ---- The Gantt: the same chart as the timeline, asked a harder question.
    // The timeline answers "how does this lay out"; this answers "what depends
    // on what". A grid of the space's own columns beside the bars, parents
    // drawn as summaries over their sub-tasks, and milestones as diamonds.
    // See App\Services\SpaceTabs and dev-docs/…-gantt-and-per-board-views.md.
    'gantt_view' => 'Gantt',
    'gantt_summary_of' => 'Spans its sub-tasks',
    'gantt_subtasks_deeper' => '{1} 1 more inside|[2,*] :count more inside',
    'gantt_grid_hint' => 'The columns are the ones your list draws.',
    'gantt_links_undrawn' => '{1} 1 link that is not drawn here|[2,*] :count links that are not drawn here',
    'gantt_detail' => 'How much chart: a streamlined timeline, or the full Gantt',
    'gantt_critical' => 'The critical path: the work that cannot slip without moving the end',
    'gantt_critical_short' => 'Critical path',
    // The word over the view picker's panel — the dropdown the five tabs
    // become on a phone. See app.partials.view-switch.
    'view' => 'View',

    // ---- Which screens a space offers. The space's own shape, set by its
    // owner and seen by everybody who reads it — not a preference, which is
    // what every other word about views on this screen means. The table, the
    // service, the route and these words all say "tab" for that reason; the
    // saved arrangements one control along are "views" and always were.
    // See App\Services\SpaceTabs.
    'tabs' => 'Tabs',
    'tabs_hint' => 'Which screens this space offers everybody who reads it. Board, List and Calendar are always shown.',
    'tab_always_shown' => 'Always shown',
    'tab_toggle' => 'Show or hide this tab',
    'tabs_off_hint' => 'A link to a tab that is turned off opens the board instead.',
    'saved_view_unavailable' => 'This space no longer offers the screen this view opens.',

    // ---- Notes: what the team KNOWS, at ?view=notes, as opposed to what it
    // has to do. A note has no assignee and no deadline, so none of the words
    // a task wears appear here.
    'notes_view' => 'Notes',
    'notes_count' => '{0} No notes|{1} 1 note|[2,*] :count notes',
    'notes_count_title' => 'Notes on this space',
    'notes_empty' => 'No notes in this space yet.',
    'notes_empty_hint' => 'Keep what the team needs to remember here: how something is done, what was decided, who to ask.',
    // ⚠️ THE SAME TWO, FOR A SPACE WHOSE AUDIENCE IS ONE PERSON. My tasks
    // draws this screen for the reader's own space, where "this space" is a
    // word for something nobody else can open and "the team" is nobody: an
    // empty page inviting somebody to write down what the team needs to
    // remember, in a place no colleague will ever read, is an invitation to
    // put it in the wrong place. Said plainly instead — these are private, and
    // the sentence says so rather than leaving it to be discovered.
    'notes_personal_empty' => 'No private notes yet.',
    'notes_personal_empty_hint' => 'Keep what you need to remember here: how something is done, what you decided, who to ask. Nobody else can see these.',
    'notes_empty_search' => 'No note here matches what you asked for.',
    // ⚠️ A CEILING, NOT A PAGE — the reasoning files_truncated gives.
    'notes_truncated' => 'Showing the :count most recently edited notes. Search to find older ones.',
    'notes_search' => 'Search notes',
    'notes_search_clear' => 'Clear the search',
    // ⚠️ NOT "Clear the search". The same control empties the folder, the
    // person and the pin as well, and a reader who had filtered by author
    // and pressed something labelled "search" would not know why their
    // filter went.
    'notes_clear' => 'Clear',
    'note_new' => 'New note',
    // ---- /notes: every note across every workspace, grouped by board. See
    // dev-docs/2026-09-23-notes-page.md §4. Root AND `js` (below): the web
    // controller builds this screen's sentences, the phone reads the `js`
    // copy for its own tab.
    'notes_index_title' => 'Notes',
    'notes_index_empty' => 'No notes in any of your spaces yet.',
    'notes_pick_space' => 'Which space should the note go in?',
    'note_untitled' => 'Untitled note',
    'space_untitled' => 'Untitled space',
    'note_title' => 'Title',
    'note_title_placeholder' => 'What is this about?',
    'note_body' => 'Note',
    // ⚠️ THE TWO KEYS ARE THE WHOLE FEATURE, so the empty box says so. Nothing
    // else on screen would tell a reader that @ and / do anything.
    'note_body_placeholder' => 'Write what the team needs to know. Type @ to name somebody, / to link a task.',
    // ⚠️ AND IT DOES NOT OFFER `@`. The mention picker asks the space who can
    // see it, and a private space answers with one person: the reader. A hint
    // advertising a way to name somebody, on the one screen where there is
    // nobody to name, is a control that does not work.
    'note_personal_body_placeholder' => 'Write what you need to remember. Type / to link a task.',
    'note_cancel' => 'Cancel',
    'note_delete' => 'Delete note',
    'note_saved' => 'Note saved.',
    'note_deleted' => 'Note deleted.',
    'note_pick' => 'Pick a note to read it.',
    'note_pick_hint' => 'Or start a new one.',
    'note_by' => 'By :name',
    'note_edited_by' => 'Last edited by :name',
    'note_conflicted_copy' => ":title (:name's version)",
    'note_forked_notice' => 'Someone else changed this note first, so your changes were saved as a separate copy, ":title".',
    'note_edited_when' => 'Last edited :when',
    // The heading over what points AT the open note — see NoteLinkIndex. "Linked
    // from" rather than "Backlinks": the second is a word from wiki software
    // and the first is what it means.
    'note_linked_from' => 'Linked from',
    // The heading over a note's own headings. "Contents", not "Table of
    // contents": there is no table, and the shorter word is what a reader
    // scanning a panel actually reads.
    'note_contents' => 'Contents',
    'note_from_task' => 'This was a task before it was a note.',
    'note_read_only' => 'You can read this space, so you can read its notes. Writing one needs edit rights on the space.',
    'note_gone' => 'That note is not here any more.',
    // The daily note (D1 of dev-docs/2026-10-29-daily-note.md). ROOT keys, never `js`: the phone's
    // catalogue is built from the root group, and the web receives these as props.
    'journal_folder' => 'Journal',
    'journal_template_name' => 'Daily',
    'journal_today' => 'Today\'s note',
    'journal_prev_day' => 'Previous day',
    'journal_next_day' => 'Next day',
    'journal_priority' => 'Top priority',
    'journal_due' => 'Due',
    'journal_done' => 'Done',
    'journal_habits' => 'Habits',
    'journal_day_plan' => 'Day',
    'journal_empty_past' => 'Nothing recorded for this day',
    'journal_empty_future' => 'Nothing planned yet',
    'journal_state_kept' => 'Kept',
    'journal_state_missed' => 'Missed',
    'journal_state_skipped' => 'Skipped',
    // ---- The post-it: one note laid over the page it was opened from.
    // ⚠️ "Open note" IS TOP-LEVEL AS WELL AS IN `js` BELOW, because the same
    // act is now offered in two places: the row menu builds its item in script
    // and the post-it's bar renders an anchor. One word, said once.
    'note_open' => 'Open note',
    // ⚠️ AND IT DOES NOT MENTION `@` OR `/`'s LINKS, unlike the placeholder
    // above. A post-it has no space behind it to ask who can be named or which
    // tasks could be linked, so it offers neither — and a hint advertising a
    // control that is not there is worse than no hint. See
    // app.partials.note-postit.
    'postit_body_placeholder' => 'Write what the team needs to know. Type / for headings, lists and more.',
    // ⚠️ IT NAMES WHERE THE NOTE GOES, not the gesture. "Collapse" alone reads
    // as folding a section away; what this does is leave the title bar standing
    // where it is, which is the whole point of it.
    'postit_shade' => 'Roll up to the title bar',
    'postit_unshade' => 'Unroll',
    'postit_close' => 'Close this note',
    // ⚠️ THE TOOLTIP ON THE HEADING, and it names the act rather than the
    // gesture: the title IS the control, so "Press to edit" would describe
    // the mouse instead of what happens. Not an aria-label — see the partial:
    // that element is what names the whole post-it.
    'postit_rename' => 'Rename this note',
    // ⚠️ TOP-LEVEL AS WELL AS IN `js`, and this had to be learnt: the row menu
    // builds its item in script and reads the `js` copy through window.t(),
    // while the link popover inside a rich-editor box is BLADE and reads this
    // one. A missing __() key returns the key itself, which is truthy — so the
    // popover printed "app.note_postit" at readers rather than failing.
    'note_postit' => 'Open as post-it',
    'postit_failed' => 'That note could not be opened.',
    // The post-it's own colour picker: the button that opens it, the six
    // names it offers and the "use my default" option above them. Root-group,
    // like the ten labels above — {@see NotePostItChrome::labels()}.
    'postit_colour' => 'Note colour',
    'postit_colour_default' => 'Default (:name)',
    'postit_colour_yellow' => 'Yellow',
    'postit_colour_pink' => 'Pink',
    'postit_colour_blue' => 'Blue',
    'postit_colour_green' => 'Green',
    'postit_colour_orange' => 'Orange',
    'postit_colour_lilac' => 'Lilac',
    // The `/` picker inside a note: what it offers, and what it says when the
    // space has nothing to offer.
    'note_link_task' => 'Link a task',
    'note_link_task_none' => 'No task here matches that.',
    // The `/` picker's two headings. One trigger, two kinds of thing a
    // note points at — see NoteController::linkOptions().
    'note_link_tasks' => 'Tasks',
    'note_link_notes' => 'Notes',
    // ---- Pins and folders: the two ways to find a note again in a space
    // that has forty of them.
    'notes_pinned' => 'Pinned',
    'notes_pin_drop' => 'Drop here to pin',
    'notes_unfiled' => 'Unfiled',
    'note_menu' => 'What you can do to this note',
    'note_label' => 'Label',
    'note_label_any' => 'Any label',
    'note_labels' => 'Labels',
    'note_move_to' => 'Move to',
    'note_move_refused' => 'Pick another space in this workspace that you can edit.',
    'note_move_journal' => 'A day\'s note stays in your journal; it cannot move to another space.',
    'note_labels_none' => 'This space has no labels yet',
    'note_pin' => 'Pin to the top',
    'note_unpin' => 'Unpin',
    // ⚠️ NOT "of this space". It is a tooltip on a row, and the list it is at
    // the top of is the one the row is in — which is true on a team space and
    // on a private one, where "this space" names something only its reader can
    // open. One string rather than two: the neutral wording is no worse
    // anywhere it was already drawn.
    'note_pinned' => 'Pinned to the top of the list',
    'note_folder' => 'Folder',
    'note_folder_or_new' => 'or a new folder',
    // ⚠️ WHERE A NEW NOTE LANDS, ASKED ONLY ON MY TASKS AND ONLY OF A READER
    // IN MORE THAN ONE WORKSPACE. The second sentence is the one that earns
    // the control: a note stays on the space it was written on — there is no
    // move — so the choice is made here or not at all.
    'note_workspace_hint' => 'Where this note will be kept. A note stays in the workspace it was written in.',
    'note_folder_new' => 'New folder',
    'note_folder_add' => 'Add the folder',
    'note_folder_name' => 'Folder name',
    'note_folder_rename' => 'Rename the folder',
    'note_folder_rename_save' => 'Rename',
    'note_folder_delete' => 'Delete the folder',
    'folder_move_into_itself' => 'A folder cannot go inside itself.',
    'folder_top_level' => 'Top level',
    'share_folder_move_confirm' => 'That folder is shared. Moving this folder there makes everything in it public. Continue?',
    'share_folder_via_parent' => 'Shared via parent',
    // ⚠️ THE THIRD BUTTON ON A SHELF'S HEADING, and it names the folder the way
    // the two above it do — the panel it opens is about the FOLDER while the
    // note beside it has a Share button of its own, and a bare "Share" on both
    // would leave the reader guessing which one they pressed.
    'note_folder_share' => 'Share the folder',
    'note_folder_empty' => 'Nothing on this shelf yet.',
    // ---- The order, the narrowings, and the pager.
    'note_sort' => 'Order',
    // ⚠️ "Arranged" AND NOT "MANUAL". Manual names how the order was made;
    // the reader is choosing what they are looking at, and what they are
    // looking at is the order the team put the notes in.
    'note_sort_manual' => 'Arranged',
    'note_sort_name' => 'Name, A to Z',
    'note_sort_name_desc' => 'Name, Z to A',
    'note_sort_added' => 'Newest first',
    'note_sort_oldest' => 'Oldest first',
    'note_sort_edited' => 'Recently edited',
    'note_sort_author' => 'Who edited it',
    'note_folder_any' => 'Any folder',
    'note_by' => 'Edited by',
    'note_by_anyone' => 'Anyone',
    // ⚠️ SAID OF THE NOTE, not of the act. The filter and the icon on every
    // row use one word, because they are answering one question — "can somebody
    // outside read this" — from two places.
    // ⚠️ IMPORT SAYS WHAT ARRIVED, not what was sent. A folder of documents
    // usually holds things this product cannot read, and the honest answer is
    // the count of notes made rather than a complaint about each `.png`.
    'note_import' => 'Import',
    'note_import_hint' => 'Markdown, Word or plain text. One note per file.',
    'note_import_made' => '{0}Nothing could be read|{1}One note imported|[2,*]:count notes imported',
    'note_import_nothing' => 'Nothing there could be read as a note.',
    'note_import_into' => 'Insert a file',
    'note_shared_only' => 'Shared publicly',
    'note_is_shared' => 'Shared publicly',
    'note_pinned_only' => 'Only pinned notes',
    // ⚠️ THE MIRROR OF THE TWO BELOW, and it exists because the grip does
    // not. A note row is dragged by holding it now, which is a gesture with
    // nothing drawn to announce it — so the list says once what every row
    // used to say sixteen pixels at a time.
    // ⚠️ THE INVERSE OF `sorted_no_drag`, and it exists because the grips do
    // not. A card and a chip are their own drag handles now, so nothing is
    // drawn that says the gesture is there — and the second half of each of
    // these matters as much as the first: a reader who has just learnt that
    // the thing moves is a reader who stops pressing it.
    // The `?` those four hints now live behind — see app.partials.hint.
    // ⚠️ THE ACT, NOT THE STATE: a button still saying "Show" while the words
    // are on screen announces the wrong thing to a screen reader, so hint.js
    // swaps these two as it toggles.
    'hint_show' => 'Show the hint',
    'hint_hide' => 'Hide the hint',
    'board_drag_hint' => 'Drag a card to reorder it or move it to another column. Click to open it.',
    'calendar_drag_hint' => 'Drag a task to another day, or into No due date to clear its deadline. Click to open it.',
    // ⚠️ AND THE THIRD SENTENCE NAMES THE DEVICE, which reads as clutter and
    // is not. A pinch on this clock is a `wheel` carrying ctrlKey — what a
    // TRACKPAD sends, and what a touchscreen does not — so agenda-zoom.js
    // answers a trackpad and a mouse's ctrl+scroll and nothing else. "Pinch to
    // zoom" on a tablet would be a sentence promising a gesture that does
    // nothing there.
    'agenda_drag_hint' => 'Drag a task to another hour, up to All day, or into No due date to clear its deadline. Click a task to open it, or an empty hour to add one. Pinch a trackpad to change the height of an hour.',
    'days_drag_hint' => 'Drag a task to another day or hour, up to All day for no time, or into No due date to clear its deadline. Click a task to open it, or an empty hour to add one. Pinch a trackpad to change the height of an hour.',
    // The timeline's own tool: how wide one column is drawn. A stepper, so
    // the two ends are two labels; the group's own name is for a screen
    // reader, which is told it is one control before it meets either half.
    'timeline_zoom' => 'Chart zoom',
    'timeline_zoom_in' => 'Wider days',
    'timeline_zoom_out' => 'Narrower days',
    // The agenda's own tool, and the same stepper on the other axis: how tall
    // one hour is drawn. Five tasks between nine and ten are five slivers at
    // the natural height and five readable blocks two steps up.
    'agenda_zoom' => 'Hour height',
    'agenda_zoom_in' => 'Taller hours',
    'agenda_zoom_out' => 'Shorter hours',
    'notes_drag_hint' => 'Drag a note to reorder it, or onto a folder to file it.',
    'notes_sorted_no_drag' => 'Ordered by :order, so notes cannot be dragged. Choose Arranged to move them.',
    'notes_filtered_no_drag' => 'The list is narrowed, so notes cannot be dragged. Clear the filters to move them.',
    // ⚠️ A THIRD REASON DRAGGING IS GONE, and not a variant of the other
    // two: those name something the reader did and can undo, this one names
    // what the page is. My tasks reads every workspace's personal space and a
    // note's arranged place is one space's.
    'notes_spanned_no_drag' => 'This list holds notes from every space you can see, and each one says which space it is in. To arrange notes by hand, open that space’s own Notes view.',
    'notes_show_more' => '{1} Show 1 more|[2,*] Show :count more',
    'notes_show_rest' => 'Search or filter to see the rest',
    // ---- The module-wide search, which answers about both halves of a
    // space. ⚠️ COUNTED AND LABELLED SEPARATELY: a note is not a task with
    // its fields missing, and one number over a mixed page hides whichever
    // kind the reader was after.
    'result_count_notes' => '{0} no notes|{1} 1 note|[2,*] :count notes',
    // Counted apart from the tasks and the notes, for the reason those two
    // are counted apart from each other: three different things to go and
    // look at, and one number over the three hides whichever the reader
    // actually came for.
    'result_count_files' => '{0} no files|{1} 1 file|[2,*] :count files',
    'result_kind_note' => 'Note',
    'result_kind_file' => 'File',

    // ---- Files: one space's whole cabinet, at ?view=files. The drawer answers
    // "what is on this task"; these words answer "what is in this space".
    'files_view' => 'Files',
    'files_count' => '{0} No files|{1} 1 file|[2,*] :count files',
    'files_empty' => 'No files in this space yet.',
    // ⚠️ AND THE SAME ON A SPACE OF ONE — the reasoning notes_personal_empty
    // gives. My tasks draws this cabinet for the reader's own space.
    'files_personal_empty' => 'No files on your own tasks yet.',
    'files_empty_hint' => 'Anything attached to a task here lands in this list.',
    // ⚠️ A CEILING, NOT A PAGE. The cabinet is filtered and ordered in PHP,
    // so it cannot be paged without giving up matching on the name the reader
    // sees — and a list silently cut off is one somebody trusts to be whole.
    'files_truncated' => 'Showing the :count most recent files in this space. Narrow the list to find older ones.',
    'files_empty_filtered' => 'No file matches what you asked for.',
    'files_search_placeholder' => 'Search by file or task name',
    'files_type_all' => 'Any type',
    'files_type_image' => 'Images',
    'files_type_pdf' => 'PDFs',
    'files_type_doc' => 'Documents',
    'files_type_sheet' => 'Spreadsheets',
    'files_type_text' => 'Text',
    'files_type_audio' => 'Audio',
    'files_type_video' => 'Video',
    'files_type_archive' => 'Archives',
    'files_type_other' => 'Everything else',
    'files_by_all' => 'Anyone',
    'files_by' => 'Uploaded by',
    'files_sort_recent' => 'Newest first',
    'files_sort_oldest' => 'Oldest first',
    'files_sort_name' => 'By name',
    'files_sort_largest' => 'Largest first',
    'files_uploader_unknown' => 'No longer here',
    'files_layout_grid' => 'Grid',
    'files_layout_list' => 'List',
    'files_clear' => 'Clear',
    'files_open_task' => 'Open :task',
    'files_open_note' => 'Open note :note',
    'files_download' => 'Download',
    'files_preview' => 'Preview',
    'files_total_size' => ':size in all',
    'drag_hint' => 'Drag to move',
    'label_org_wide' => 'All spaces',
    'linked_project' => 'Linked project',
    'no_linked_project' => 'No project',
    'linked_project_hint' => 'Links this space to a project, so the work here rolls up to its budget and deadlines.',
    'linked_project_hidden' => 'This space is linked to a project you cannot open. The link is left as it is.',
    'part_of_activity' => 'Part of',
    'no_activity' => 'Not linked to an activity',
    'filter_by_project' => 'Project',
    'all_projects' => 'All projects',
    'apply' => 'Apply',
    'time_logged' => 'Time logged',
    'log_time' => 'Log',
    'time_placeholder' => '90, 1h30, 1.5h',
    'time_amount' => 'How long',
    'time_date' => 'Day the work happened',
    'time_note' => 'What you did (optional)',
    'time_must_be_positive' => 'Log at least a minute.',
    'time_too_long' => 'That is more than a day\'s work on one task — log it against the days it happened.',
    'time_needs_a_date' => 'Time needs the day the work happened.',
    'time_not_understood' => 'Enter minutes, or something like 1h30.',
    'no_time_logged' => 'No time logged yet.',

    // ── The running clock. It proposes; it never asserts.
    'timer_start' => 'Start timer',
    'timer_stop' => 'Stop',
    'timer_discard' => 'Throw away',
    'space_name' => 'Name',
    'name_this_space' => 'Name this space',
    // ⚠️ TOP-LEVEL, NOT `js`, SINCE PAGE 5 (2026-09-06). Both were in
    // the `js` group because `space-create.js` composed the dialog in
    // the browser; the React dialog is handed its sentences as props,
    // so they are read by `SpacesScreen` with `__()` like every other
    // string on that screen. The `js` copies stay until the last
    // vanilla reader of them is gone.
    // ⚠️ TWO SENTENCES THE FACE PICKER OWNS, and it is drawn in two places —
    // the create dialog and the space's own identity editor — so both live
    // here as top-level keys rather than in either screen's own group.
    'face_search_none' => 'Nothing matches that.',
    // ⚠️ NOT A FAILED CREATE. A picture is posted to `/spaces/{id}/icon`, which
    // needs an id, so the space is already made by the time this can be said.
    // It has to tell the reader both halves or they will look for a space that
    // is in fact there.
    'space_picture_postponed' => 'The space was created, but its picture could not be saved.',
    'space_name_needed' => 'A space needs a name.',
    'space_share_off' => 'Take off the list',
    'space_description' => 'Description',
    'space_description_placeholder' => 'What this space is for.',
    'who_can_see' => 'Who can see this space',
    // The space header's own control for the three questions above: the
    // audience, the people named on it, the teams granted it.
    'access' => 'Access',
    'copy_space_link' => 'Copy space link',
    // The face pile's accessible name, and the only place the count is said
    // in words — the pile itself shows it as a number.
    'access_count' => ':count person can see this space|:count people can see this space',
    // The icon and the colour are one control: they are one fact — how a
    // space is recognised in a rail of twelve — and were two fields at
    // opposite ends of a settings form.
    'icon_and_colour' => 'Icon and colour',
    // ── A space's face: a glyph, an emoji, or a picture ──
    'face_icon' => 'Icon',
    'face_emoji' => 'Emoji',
    'face_picture' => 'Picture',
    'emoji_own' => 'Or any emoji your keyboard can type',
    'emoji_none' => 'No emoji',
    'emoji_not_one' => 'That is not a single emoji.',
    'space_picture_choose' => 'Choose a picture',
    'space_picture_remove' => 'Remove the picture',
    'space_picture_hint' => 'A square reads best. Up to :size MB; it is re-saved as a :px px JPEG.',
    'space_image_not_an_image' => 'That file is not a picture this application can read.',
    'space_image_too_large' => 'That picture is too large.',
    'space_image_failed' => 'The picture could not be saved.',
    'colour_custom' => 'Another colour…',
    // The palette a space is recoloured from — see SpaceColours. Named,
    // because "the green one" is how people refer to a space in the rail.
    'colour_slate' => 'Slate',
    'colour_indigo' => 'Indigo',
    'colour_blue' => 'Blue',
    'colour_teal' => 'Teal',
    'colour_green' => 'Green',
    'colour_lime' => 'Lime',
    'colour_amber' => 'Amber',
    'colour_orange' => 'Orange',
    'colour_red' => 'Red',
    'colour_pink' => 'Pink',
    'edit_space' => 'Edit this space',
    'create_space' => 'Create space',
    'space_create_cancel' => 'Cancel',
    'no_one_to_add' => 'Nobody else is in this workspace yet.',
    'invite_people' => 'Invite people',
    'add_description' => 'Add a description…',
    'icon_inbox' => 'Inbox',
    'icon_board' => 'Board',
    'icon_list' => 'Checklist',
    'icon_calendar' => 'Calendar',
    'icon_people' => 'People',
    'icon_heart' => 'Heart',
    'icon_money' => 'Fundraising',
    'icon_megaphone' => 'Campaign',
    'icon_envelope' => 'Post',
    'icon_document' => 'Document',
    'icon_chart' => 'Chart',
    'icon_building' => 'Office',
    'icon_globe' => 'World',
    'icon_leaf' => 'Environment',
    'icon_star' => 'Star',
    'icon_flag' => 'Flag',
    // ── The picker's headings, and the fifty-four glyphs added with them ──
    // ⚠️ A LABEL PER CHOICE, or the picker draws a tooltip reading the key.
    'icon_group_work' => 'Work',
    'icon_group_planning' => 'Planning',
    'icon_group_people' => 'People',
    'icon_group_money' => 'Money',
    'icon_group_making' => 'Making',
    'icon_group_places' => 'Places',
    'icon_group_symbols' => 'Symbols',
    'icon_folder' => 'Folder',
    'icon_notes' => 'Notes',
    'icon_briefcase' => 'Work',
    'icon_archive' => 'Archive',
    'icon_clipboard' => 'Approvals',
    'icon_clock' => 'Time',
    'icon_hourglass' => 'Deadline',
    'icon_target' => 'Goal',
    'icon_route' => 'Roadmap',
    'icon_repeat' => 'Routine',
    'icon_project' => 'Project',
    'icon_handshake' => 'Partners',
    'icon_comments' => 'Discussion',
    'icon_client' => 'Clients',
    'icon_learning' => 'Learning',
    'icon_coins' => 'Budget',
    'icon_receipt' => 'Invoices',
    'icon_card' => 'Payments',
    'icon_cart' => 'Sales',
    'icon_pie' => 'Report',
    'icon_code' => 'Code',
    'icon_bug' => 'Bugs',
    'icon_rocket' => 'Launch',
    'icon_laptop' => 'Computer',
    'icon_server' => 'Server',
    'icon_database' => 'Data',
    'icon_palette' => 'Design',
    'icon_tools' => 'Tools',
    'icon_camera' => 'Photos',
    'icon_music' => 'Music',
    'icon_house' => 'Home',
    'icon_store' => 'Shop',
    'icon_plane' => 'Travel',
    'icon_truck' => 'Delivery',
    'icon_book' => 'Library',
    'icon_food' => 'Food',
    'icon_coffee' => 'Coffee',
    'icon_seedling' => 'Growth',
    'icon_sun' => 'Sun',
    'icon_paw' => 'Pets',
    'icon_fitness' => 'Fitness',
    'icon_bookmark' => 'Bookmark',
    'icon_idea' => 'Ideas',
    'icon_shield' => 'Security',
    'icon_trophy' => 'Wins',
    'icon_pin' => 'Pinned',
    'icon_tag' => 'Labels',
    'icon_bell' => 'Alerts',
    'icon_key' => 'Keys',
    'icon_puzzle' => 'Pieces',
    'icon_done' => 'Done',
    'icon_risk' => 'Risks',
    'icon_fire' => 'Urgent',
    'icon_gear' => 'Settings',
    'no_subtasks' => 'No sub-tasks yet. Add one below to break this into steps.',
    'no_subtasks_match' => 'No sub-task matches these filters.',
    'no_attachments' => 'No files yet.',
    'repeat' => 'Repeat',
    'repeat_never' => 'Does not repeat',
    'repeat_daily' => 'Every day',
    'repeat_weekly' => 'Every week',
    'repeat_monthly' => 'Every month',
    'repeat_yearly' => 'Every year',
    'repeat_every' => 'Every',
    'repeat_ends_on' => 'Until',
    'repeat_mode' => 'When the next one appears',
    'repeat_after_completion' => 'After I finish this one',
    'repeat_on_schedule' => 'On its date, finished or not',
    // ---- the schedule picker's repeat menu (schedule-picker.blade.php).
    // repeat_every/repeat_ends_on/repeat_mode/repeat_after_completion/
    // repeat_on_schedule above are reused as-is; these four are new.
    'repeat_custom' => 'Custom',
    'repeat_weekdays' => 'Every weekday',
    // ⚠️ NOT repeat_weekdays, WHICH IS A RULE AND NOT A QUESTION. That row of
    // the menu means "Monday to Friday"; this labels the seven discs the custom
    // panel asks the reader to tick, where any set is an answer. Reusing the
    // first for the second put "Every weekday" above a control that was showing
    // Tuesday and Saturday.
    'repeat_on_days' => 'On these days',
    'repeat_ends_never' => 'Never',
    'repeat_max_occurrences' => 'Number of times',

    // Teams
    'teams' => 'Teams',
    'tenant_write_refused' => 'That is in another workspace. Switch to it in your profile to make changes there.',
    'link_other_workspace' => 'That space is in another workspace. A task stays in the workspace it was made in.',
    'assignee_would_lose_access' => ':names will no longer be able to see this task once it leaves that space.',
    'transfer_blocked_by_dependency' => 'Cannot transfer task: it has a dependency with ":title" which is not moving.',
    'transfer_only_from_personal' => 'A task may only be transferred from your personal workspace.',
    'transfer_target_not_personal' => 'Target space cannot be in your personal workspace.',
    'reminder_too_many' => 'At most :max reminders per person per task.',
    'reminder_duplicate' => 'A reminder for that time already exists.',
    'reminder_bad_instant' => 'That reminder time is not valid.',
    'reminder_offset_retired' => 'reminder_offset_minutes is no longer accepted: set reminders with task.reminders (PUT /items/{task}/reminders on the web). Update the app.',
    'join_workspace' => 'Join workspace',
    'transfer_to_workspace' => 'Move to workspace',
    'transfer_disclaimer' => 'A task joins a workspace once. It cannot be moved back.',
    'no_teams' => 'No teams yet.',
    'new_team' => 'New team',
    'members' => 'Members',
    'no_members' => 'Nobody in this team yet.',
    'add_member' => 'Add someone…',
    'team_member_search' => 'Search members…',
    'team_member_no_matches' => 'No matches.',
    'remove_member' => 'Remove from team',
    'team_name' => 'Team name',
    'rename' => 'Rename',
    'archive' => 'Archive',
    'restore' => 'Restore',
    'delete' => 'Delete',
    'delete_team_hint' => 'Delete — its space grants go with it',
    'member_count' => '{0} No members|{1} 1 member|[2,*] :count members',
    'team_count' => '{0} No teams|{1} 1 team|[2,*] :count teams',

    'no_team' => 'Not tied to a team',
    // ── Filing a space under a team, from the spaces list ────────────────
    // ⚠️ THE HEADINGS ON THAT PAGE ARE THE GRANTS, and the only place to make
    // one used to be the space's own Access popover. These four are the card's
    // control and what its panel says when there is nothing to choose.
    'add_to_team' => 'Add to team',
    'manage_teams' => 'Manage teams',
    'no_teams_here' => 'This workspace has no teams yet.',
    'every_team_already' => 'Every team in this workspace already has this space.',
    // A card's workspace, drawn only for a reader in more than one.
    'workspace' => 'Workspace',
    'home_all_workspaces' => 'All workspaces',
    // The rail's own workspace control, and the words are the whole reason it
    // is safe to put one there. ⚠️ "Showing", NEVER A BARE WORKSPACE NAME:
    // reads span every workspace here by design, and where a create with no
    // space lands is a different, durable setting (DefaultWorkspace, in
    // Settings). A rail reading "Alpha Org" would promise both.
    'rail_workspace_label' => 'Showing',
    'rail_workspace_showing' => 'Showing: :name',
    // And what the page itself says once it is narrowed — the rail is not
    // where somebody looks to explain a short list.
    'workspace_lens_narrowed' => 'Showing :name only.',
    'workspace_lens_clear' => 'Show every workspace',
    'board' => 'Board',
    'list' => 'List',
    'add_task' => 'Add task',
    'add_tasks' => 'Add :count tasks',
    'add_to_space' => 'Add to space',
    'description' => 'Description',
    'markdown_hint' => 'Markdown: **bold**, _italic_, - list, [text](url)',
    'md_bold' => 'Bold',
    'md_italic' => 'Italic',
    'md_list' => 'Bulleted list',
    'md_link' => 'Link',
    'clear_date' => 'Clear the date',
    // ⚠️ Said in quick add's priority panel and nowhere else. It takes the
    // `!1` back out of the SENTENCE — it is not a null written onto a task,
    // which is a state no control in this module offers.
    'clear_priority' => 'No priority',
    // ⚠️ The other half of the day panel's clear button. It says this when
    // the DATE cannot be cleared there — a date the repeat rule implied has
    // no words of its own to take out — and the hour is all there is to go.
    'clear_time' => 'Clear the time',
    'place_where' => 'Where to show this',
    'place_split' => 'Split view',
    'place_side' => 'Side panel',
    'place_centre' => 'Centred',
    'place_page' => 'Open as page',
    // The seam between a docked panel and the work beside it — see
    // drawer-resize.js. Only ever drawn in split, where there IS something
    // on the other side of it to trade width against.
    'drawer_resize' => 'Drag to resize the panel',
    'assignee_short' => 'Assignee',
    'md_strike' => 'Strikethrough',
    'md_code' => 'Code',
    'md_heading' => 'Heading',
    'md_quote' => 'Quote',
    'md_numbered_list' => 'Numbered list',
    'md_checklist' => 'Checklist',
    // The editor's own furniture: the buttons in the bar, the `/` menu, and
    // the two marks Markdown does not have (see InlineWrapExtension).
    'md_underline' => 'Underline',
    'md_highlight' => 'Highlight',
    'md_code_block' => 'Code block',
    'md_table' => 'Table',
    'md_table_row_menu' => 'Row options',
    'md_table_col_menu' => 'Column options',
    'md_table_row_above' => 'Insert row above',
    'md_table_row_below' => 'Insert row below',
    'md_table_col_left' => 'Insert column left',
    'md_table_col_right' => 'Insert column right',
    'md_table_row_up' => 'Move row up',
    'md_table_row_down' => 'Move row down',
    'md_table_col_move_left' => 'Move column left',
    'md_table_col_move_right' => 'Move column right',
    'md_table_row_delete' => 'Delete row',
    'md_table_col_delete' => 'Delete column',
    'md_table_delete' => 'Delete table',
    'md_divider' => 'Section break',
    'md_paragraph' => 'Paragraph',
    'md_heading_1' => 'Heading 1',
    'md_heading_2' => 'Heading 2',
    'md_heading_3' => 'Heading 3',
    'md_undo' => 'Undo',
    'md_redo' => 'Redo',
    'md_insert' => 'Insert',
    // The handle in the margin, and the ⌘⇧↑/↓ it shares its act with. It
    // names what moves — a line, not a selection — because the words are
    // not what is being dragged.
    'md_move_block' => 'Move this line',
    'md_format' => 'Formatting',
    'md_emoji' => 'Emoji',
    'md_mention' => 'Mention',
    // Whoever a mention names, once the account behind it is gone — an
    // erased person's name must not survive in prose that named them.
    'mention_unknown' => 'someone',
    'md_image' => 'Image',
    'md_embed_link' => 'Embed link',
    'md_attach' => 'Attach a file',
    'md_live_offline' => 'Offline. Your changes will merge when you reconnect.',
    'md_live_too_large' => 'Too large to edit together.',
    'md_live_reload' => 'The editor was updated. Reload to edit together.',
    'md_live_update' => 'The editor was updated. Update the app to edit together.',
    'md_live_off' => 'Live editing is off. Your text is saved.',
    'md_link_a_task' => 'Link a task',
    'md_no_matches' => 'Nothing matches',
    // Singular, unlike `note_link_*` above: those head a list of results, these
    // are one thing to choose from a menu.
    'md_link_task' => 'Task',
    'md_link_note' => 'Note',
    // ⚠️ A VERB, NOT "Create". The row it labels does not create anything: it
    // writes `[[Cash-up]]` into the prose and leaves the note unwritten, which
    // is the whole point of naming a title before there is a page under it.
    // "Create" would promise a note the reader would then go looking for.
    'md_wiki_write' => 'Write',
    'md_link_text' => 'Text',
    'md_link_url' => 'Add URL',
    'md_link_apply' => 'Apply',
    'md_link_edit' => 'Edit link',
    'md_link_open' => 'Open in new tab',
    'md_unlink' => 'Remove link',
    'md_subtask' => 'Sub-task',
    'description_placeholder' => 'Add a description…',
    'close' => 'Close',
    'open_in_page' => 'Open as a page',
    // What the panel says on a screen that docks it EMPTY at load — the
    // agenda, where the detail is a preview column rather than something the
    // reader opens. See `$prime` in app.partials.task-drawer.
    'drawer_pick_a_task' => 'Select a task to preview',
    'no_comments' => 'No comments yet.',
    'write_comment' => 'Write a comment…',
    // The phone drawer's collapsed comment pill (D-phone-redesign, item 6):
    // one word, never the sentence above — the pill is small.
    'comment_placeholder' => 'Comment',
    'edit_comment' => 'Edit comment',
    'reaction_not_an_emoji' => 'A reaction has to be a single emoji.',
    'link_title_scheme_invalid' => 'The url must be an http or https address.',
    'post' => 'Post',
    'add_subtask' => 'Add a sub-task…',
    // ⚠️ THE MOBILE DRAWER'S PLACE SWITCHER AND STATUS-LINE GHOST CHIP. Neither
    // fits `move_to_space` (a different, longer sentence for a different
    // control), so these are their own keys rather than a reuse that drifts.
    'move_to' => 'Move to…',
    'add_when' => 'When',
    'created' => 'Created',
    'drop_here' => 'Drop here',

    'home' => 'Home',
    'pinned' => 'Pinned',
    'pin_space' => 'Keep this space in the sidebar',
    'unpin_space' => 'Take this space out of the sidebar',
    // ⚠️ SHOWN UNDER THE HEADING WHEN NOTHING IS PINNED, which is the state the
    // rail used to draw as nothing at all — so the one feature that makes a
    // rail of twelve spaces usable was invisible until you had found it
    // elsewhere. It names the act and where its control is.
    'pinned_none' => 'Pin a space from its header and it will show up here.',
    // ⚠️ THE ONLY THING THAT ADVERTISES THE DRAG. The rows carry a grab cursor
    // and nothing else, so it is drawn under the list and revealed by hovering
    // one — and not at all where there is a single pin, which cannot move.
    'pinned_reorder_hint' => 'Drag, or Alt + ↑ ↓, to reorder',
    // ⚠️ THE PERSONAL SPACE'S CHIP, WHICH OPENS AN EXPLANATION RATHER THAN A
    // CONTROL — see app.partials.space-personal-pop. The second line is
    // deliberately not "share it with a colleague": a task is readable through
    // the SPACES it is on, there is no per-person grant on one, and naming an
    // assignee or a follower grants nothing.
    'personal_pop_body' => 'Nobody else can see this space, and it cannot be shared.',
    'personal_pop_task' => 'One task on it can be. Open the task and use Add to space — it stays here and shows up there too.',
    'personal_pop_person' => 'To reach one colleague, put the task on a space they are already in. People are named on spaces, not on tasks.',
    'my_tasks' => 'My tasks',
    // ⚠️ THE ONE PAGE IN THE MODULE THAT SHOWS A SINGLE TASK. Every other
    // screen answers "what is on my plate" by showing all of it, which is the
    // right answer for a reader who can cheaply choose between eleven things
    // and the wrong one for a reader who cannot.
    'focus' => 'Focus',
    'focus_lead' => 'One thing at a time.',
    // ⚠️ THE GOOD EMPTY STATE, and it must read as an answer rather than as a
    // dead end: an empty plate is the best possible result on this page.
    'focus_none' => 'Nothing open on your plate.',
    'focus_none_hint' => 'When something is assigned to you, or you add it to your own space, it turns up here.',
    // ⚠️ SAID OUT LOUD RATHER THAN SILENTLY STARTING AGAIN. A reader who has
    // pressed past every task has learnt something true about their day, and
    // a screen that quietly served the first one again would look broken.
    'focus_wrapped' => 'That is everything. Starting over.',
    'focus_done' => 'Done',
    // ⚠️ NOT "Snooze". It moves a real deadline, and the words have to say so
    // or the button becomes a way to skip the same wall all day.
    'focus_not_now' => 'Reschedule',
    'focus_not_now_hint' => 'Choose a new due date for this task.',
    'focus_another' => 'Show me another',
    'focus_defer_today' => 'Today',
    'focus_defer_tomorrow' => 'Tomorrow',
    'focus_defer_next_week' => 'Next week',
    'focus_steps' => 'Steps',
    // ── The brief under the title ─────────────────────────────────────
    // ⚠️ "the rest", NOT "more". The card is showing the first five lines of
    // something the reader can already see is cut off; what the button hands
    // back is the remainder of THAT, not a second helping of something else.
    'focus_description_more' => 'Read the rest',
    'focus_description_less' => 'Show less',
    // ⚠️ WHAT DID NOT HAPPEN, said plainly. A box in a description that sprang
    // back with no word for it reads as the tick not working; this says the
    // prose itself has moved on, which is the one thing the reader could not
    // see. Answered wherever a description is drawn read-only and ticked in
    // place — see App\Services\Tasks\TaskChecklist.
    'description_box_stale' => 'That list has changed since this page was drawn. Nothing was ticked.',
    'stale_page' => 'This page is out of date. Reload it and try again.',
    // ⚠️ WHAT WAS REFUSED AND WHAT WAS NOT, IN ONE SENTENCE. A conflict here is
    // never the whole request — the fields nobody had touched were written —
    // and a message saying "could not save" flat would have the reader retype
    // work that is already on the server. Answered by
    // App\Http\Controllers\Tasks\Concerns\ResolvesTaskAccess::conflicted();
    // WHICH fields moved travels in the body beside it, with both values, so
    // the sentence stays one sentence in every locale.
    'edit_conflict' => 'Some of that had already changed here, so it was not saved. Everything else was.',
    'focus_on_space' => 'on :space',
    'focus_no_date' => 'No deadline',
    'focus_asked_done' => 'That one is finished. Here is the next thing.',
    // ── Break into steps ──────────────────────────────────────────────
    // ⚠️ "Break into steps", NOT "AI suggestions". What the reader wants is the
    // first action; that it came from a model is how, not what.
    'break_into_steps' => 'Break into steps',
    // ── Settings › AI assist (org-wide) ───────────────────────────────
    'ai_assist' => 'AI assist',
    'ai_dateline' => 'Whether this workspace offers to break a task into steps.',
    'ai_intro' => 'These settings are the workspace\'s, not yours. They apply to everybody in it.',
    // ⚠️ IT NAMES WHERE THE KEY LIVES. A reader who ticks the switch with no
    // key set saves happily and sees no button, with nothing anywhere saying
    // why — the exact failure this screen exists to answer.
    'ai_no_key' => 'No API key is set for :app, so nothing here will work yet. Set ANTHROPIC_API_KEY in the environment, then come back.',
    'ai_break_heading' => 'Break into steps',
    'ai_enabled_label' => 'Offer the AI assists: breaking a task into steps, planning the day, and planning from documents',
    'ai_enabled_hint' => 'One switch, three surfaces: a button on every task\'s sub-tasks that suggests its first steps, "Plan my day for me" on the planner that proposes time blocks for the free hours, and "Plan with AI" beside Add task, which reads notes and documents and proposes the tasks they ask for. All three only ever suggest - nothing is created until somebody accepts it.',
    'ai_notes_enabled_label' => 'Let the AI read notes: summarise, rewrite and make tasks from a note',
    'ai_notes_enabled_hint' => 'Off by default, because notes are long-form and often personal. When on, the Summarise, Rewrite and Make tasks actions in the note menu send the text of that one note to the AI provider, only when somebody chooses one. Needs the AI assists above to be switched on too. Nothing is changed until somebody accepts it, and a rewrite can be undone from the note\'s history.',
    'ai_instructions_label' => 'What the model should know about your workspace',
    'ai_instructions_placeholder' => 'e.g. Anything involving money goes past the treasurer first.',
    // ⚠️ IT SAYS WHAT NOT TO PUT HERE. The prompt already explains at length
    // what a step is; repeating that costs money on every call and fights the
    // instructions that are already tuned.
    'ai_instructions_hint' => 'Local facts it cannot guess — who approves what, what you call things. It already knows what a good step looks like, so there is no need to explain that.',
    'ai_spend' => 'This workspace has spent $:amount this month.',
    'ai_save' => 'Save',
    'ai_settings_saved' => 'Saved.',
    'ai_read_only' => 'These are set by an administrator.',
    // ⚠️ THE TWO REFUSALS "PLAN MY DAY" OWNS, and they are not `ai.error_*`
    // sentences: nothing failed and nothing was billed. An empty backlog and a
    // day already full are facts about the reader's week, and "the AI request
    // could not be completed" would be the wrong thing to say about either.
    'ai_plan_no_tasks' => 'There is nothing overdue or due this week to plan into this day.',
    'ai_plan_no_gaps' => 'There is no free time left on this day to plan into.',
    'ai_plan_nothing_fit' => 'The AI looked at the free time and found nothing it could sensibly place. Free up a longer gap, or shorten an estimate, and ask again.',
    // ── "Plan my day for me": the button and its window (phase B2). ────
    // ⚠️ THE BUTTON SAYS THE WHOLE SENTENCE. "Auto-plan" and "AI plan" both
    // name the machinery rather than the offer, and this is a control somebody
    // presses when their morning is a wall — the words have to be the thing
    // they are wishing for.
    // ⚠️ THE PLANNER'S OWN EMPTY DAY, and deliberately not `nothing_due`.
    // That one is about DEADLINES; a day can have nothing due on it and
    // still be the day you mean to do three things. This says what the
    // reader can do about it, in the gesture the page is made of.
    // ⚠️ IT LED WITH THE ONE GESTURE A PHONE CANNOT MAKE. Under 900px the
    // backlog and the clock are never visible together, so "drag a row from the
    // backlog onto an hour" was the empty day's only instruction and was
    // unfollowable on the device most likely to be reading it. The ⋯ works on
    // every pointer and every keyboard, so it leads; the drag is the faster way
    // where there is a mouse, so it follows.
    'plan_day_empty' => 'Nothing is on this day yet. Use a row\'s ⋯ to set time aside for it, or drag the row onto an hour.',
    // ⚠️ ONLY WHERE THE BUTTON IS. It sits about forty pixels above this
    // sentence in a workspace with AI assist on, and went unmentioned.
    'plan_day_empty_ai' => 'Or let "Plan my day for me" fill it in.',
    'ai_plan_button' => 'Plan my day for me',
    'ai_plan_title' => 'A plan for this day',
    // ⚠️ IT SAYS NOTHING IS SET ASIDE YET, `steps_note`'s reason on the clock:
    // the window looks like a plan, and a reader who closed it believing the
    // hours were kept would lose them without ever seeing an error.
    'ai_plan_note' => 'Nothing is set aside yet. Change a start or a length, untick what you do not want, then plan them.',
    'ai_plan_accept' => 'Plan these',
    'ai_plan_keep' => 'Keep this time block',
    'ai_plan_start' => 'Start',
    'ai_plan_length' => 'Length',
    // ── "Plan with AI": the button, its window, and its six refusals ──
    // ⚠️ THE BUTTON NAMES THE OFFER, `ai_plan_button`'s rule. "Extract tasks"
    // and "AI import" both name the machinery; what somebody standing over a
    // twelve-page brief wants is for the planning to be done.
    'ai_extract_button' => 'Plan with AI',
    'ai_extract_title' => 'Plan with AI',
    'ai_extract_intro' => 'Paste what you have — notes, a brief, an email thread — and drop the documents that go with it. Nothing is created until you approve it.',
    'ai_extract_material_label' => 'Notes and instructions',
    'ai_extract_material_placeholder' => 'e.g. Minutes of Tuesday\'s meeting. Marta takes the sponsor letter, before the 30th. Someone has to book the hall.',
    'ai_extract_files_label' => 'Documents',
    // ⚠️ THE LIMITS ARE ON SCREEN BEFORE THE DROP, not in the refusal after
    // it. Both numbers come from TaskPlanPrompts, so the sentence and the
    // check cannot come to disagree.
    'ai_extract_files_hint' => 'PDFs, images, Word, text or CSV — up to :max files, :size MB each.',
    // ⚠️ THE GESTURE LEADS AND THE CHOOSER FOLLOWS. A bordered box with a
    // link in it reads as a button, and nobody holding a PDF over the panel
    // guesses that letting go would work. The zone says so first.
    'ai_extract_files_drop' => 'Drop documents here',
    'ai_extract_files_add' => 'or choose them from your computer',
    'ai_extract_board_label' => 'Where these tasks go',
    'ai_extract_go' => 'Find the tasks',
    // ⚠️ IT SAYS NOTHING IS CREATED YET, `steps_note`'s reason on a third
    // surface — and it matters most here, because a panel holding twelve rows
    // looks more like a board than a proposal does.
    'ai_extract_note' => 'Nothing is created yet. Edit any of these, untick what you do not want, then add them.',
    'ai_extract_accept' => 'Add these tasks',
    'ai_extract_back' => 'Change the material',
    // ⚠️ THE SIX REFUSALS THIS SURFACE OWNS, and none of them is an `ai.error_*`
    // sentence: five cost nothing at all and the sixth is a true answer about
    // the material. "The AI request could not be completed" would blame the
    // stack for a reader dropping six files, or for an invoice that genuinely
    // asks for no work.
    'ai_extract_no_material' => 'There is nothing to read yet. Paste some notes, or drop a document.',
    'ai_extract_nothing_found' => 'The AI read what you gave it and found no work being asked for. Add the part that says what needs doing, and try again.',
    'ai_extract_too_many_files' => 'That is more than :max files at once. Drop the ones that matter most.',
    // ⚠️ EACH NAMES ITS OWN FILE. "One of those documents" was three
    // sentences ago about three different files, and a reader who dropped
    // five had to guess which. `:name` is the client's filename, escaped
    // where it is drawn.
    'ai_extract_file_too_big' => ':name is over :size MB. Send a smaller one, or paste the part that matters.',
    'ai_extract_files_too_big' => 'Those documents are too much to read in one go. Try a few at a time.',
    // ⚠️ NOT THE SAME AS `file_unreadable`, AND THAT IS THE POINT. This one
    // is a format we DO take that turned out to have nothing in it — a blank
    // note, a page that was all markup — so blaming the format would send
    // the reader to convert a file that needed filling in.
    'ai_extract_file_empty' => 'There is nothing in :name to read. Fill it in, or leave it out.',
    'ai_extract_file_unreadable' => ':name cannot be read here. PDFs, images, Word, text and CSV work; anything else has to be pasted.',
    'steps_review' => 'Suggested steps',
    // ⚠️ IT SAYS NOTHING IS SAVED YET, because the panel looks like a list of
    // sub-tasks and a reader who navigated away assuming they were kept would
    // lose them without ever seeing an error.
    'steps_note' => 'Nothing is saved yet. Edit any of these, untick what you do not want, then add them.',
    'steps_add' => 'Add these steps',
    'steps_discard' => 'Discard',
    'steps_more' => 'Suggest more',
    // ── The timer on the focus card ───────────────────────────────────
    // ⚠️ THE LENGTH IS IN THE BUTTON, not "Start timer". A reader who has set
    // ten minutes should be able to see that they are agreeing to ten before
    // they press, because the length is the thing that decides whether they do.
    'focus_timer_start' => 'Start :minutes min',
    'focus_timer_stop' => 'Stop',
    // ── Settings › Focus ──────────────────────────────────────────────
    'focus_settings_dateline' => 'How your timer runs, and whether it counts.',
    'focus_settings_open' => 'Open Focus',
    'focus_settings_intro' => 'These are yours alone. Nobody else sees them, and nobody else is affected by them.',
    'focus_settings_run_heading' => 'One run',
    'focus_minutes_label' => 'How long a run is',
    // ⚠️ THE HINT SAYS WHY THE FLOOR IS LOW. A reader who thinks the "real"
    // answer is 25 will set 25 and never press start; being told a short run
    // is a strategy rather than a failure is the whole point of the field.
    'focus_minutes_hint' => 'Minutes, :min to :max. Twenty-five is the classic — but a short run you actually start beats a long one you do not.',
    'focus_break_label' => 'The break afterwards',
    'focus_break_hint' => 'Minutes, up to :max. Nought means no break is offered.',
    'focus_log_heading' => 'Time worked',
    'focus_log_label' => 'Write a finished run down as time worked on the task',
    'focus_log_hint' => 'When a run finishes, its minutes are logged against the task you were on.',
    // ⚠️ WHAT THE TABLE IS, NOT WHAT THE SWITCH DOES. Somebody cannot agree to
    // this without being told the hours land where the workspace reports
    // from — which is why the sentence names the report rather than the row.
    'focus_log_warning' => 'That time is the same time your workspace reports hours from. Leave this off if you want the timer without the timesheet.',
    'focus_chosen_note' => 'You have chosen these. The default is :minutes minutes.',
    'focus_default_note' => 'You have not chosen yet, so a run is the default :minutes minutes.',
    'focus_settings_save' => 'Save',
    'focus_settings_reset_button' => 'Back to the defaults',
    'focus_settings_saved' => 'Saved.',
    'focus_settings_reset' => 'Back to the defaults.',
    'focus_settings_failed' => 'That did not save. Nothing has changed.',
    'focus_minutes_invalid' => 'A run is between :min and :max minutes.',
    'focus_break_invalid' => 'A break is between 0 and :max minutes.',
    'calendar' => 'Calendar',
    'previous_month' => 'Previous month',
    'next_month' => 'Next month',
    'this_month' => 'This month',
    'previous_year' => 'Previous year',
    'next_year' => 'Next year',
    'this_year' => 'This year',
    'previous_week' => 'Previous week',
    'next_week' => 'Next week',
    'this_week' => 'This week',
    'calendar_year' => 'Year',
    'calendar_month' => 'Month',
    'calendar_week' => 'Week',
    'calendar_day' => 'Day',
    // The Agenda list (`cal=schedule`); "Day" above is the hour grid.
    'calendar_schedule' => 'Agenda',
    'calendar_schedule_empty' => 'Nothing scheduled this month.',
    'calendar_schedule_end' => 'Nothing further',
    'calendar_schedule_quiet' => 'Nothing for three months',
    // The phone's continuous month: a tapped day's menu row.
    'open_in_agenda' => 'Open day',
    'calendar_days' => 'Days',
    'calendar_days_of' => ':count days',
    'calendar_days_more' => 'One more day',
    'calendar_days_fewer' => 'One day fewer',
    'year_scale' => 'How much is due',
    'year_scale_none' => 'Nothing',
    'year_scale_light' => '1–2',
    'year_scale_some' => '3–5',
    'year_scale_heavy' => '6 or more',
    'year_keys' => 'Arrow keys move a day, Page Up and Page Down a month, Home and End the first and last day of the month.',
    'year_nothing' => 'Nothing is due in :year.',
    'calendar_window' => 'View',
    'all_day' => 'All day',
    'show_earlier_hours' => 'Earlier hours',
    'hide_earlier_hours' => 'Hide earlier hours',
    'show_later_hours' => 'Later hours',
    'hide_later_hours' => 'Hide later hours',
    'duration' => 'Duration',
    'duration_none' => 'Not set',
    // ⚠️ ABBREVIATIONS, AND THEY ARE NOT THE SAME WORD IN EVERY LANGUAGE —
    // English shortens a minute to "m" and Italian to "min". Read by
    // App\Services\Tasks\DurationLabel, and stated again under `js` below
    // because a block is re-labelled while it is being resized and cannot ask
    // the server for two letters mid-drag — agenda.js's own job until it was
    // deleted (round 3, `697834c1`), `ClockHost.tsx`'s now.
    'duration_unit_hour' => 'h',
    'duration_unit_minute' => 'm',
    // What a chip in the all-day band says beside a task's name when the work
    // began before the day on screen. ⚠️ ONLY WHEN IT SPANS: "from 20/08" on a
    // chip already sitting under 20/08 is the date said twice.
    'agenda_from' => 'from :date',
    // Mirrors of the js block below: TaskReminder::describe() is pure and hands
    // back a KEY, so the PHP side needs these at the top level too.
    'reminder_none' => 'No reminder',
    'reminder_on_time' => 'On time',
    'reminder_5_min' => '5 minutes early',
    'reminder_30_min' => '30 minutes early',
    'reminder_1_hour' => '1 hour early',
    'reminder_1_day' => '1 day early',
    'reminder_2_days' => '2 days early',
    'reminder_1_week' => '1 week early',
    'reminder_minutes_before' => ':count minutes early',
    // ---- the schedule picker: the popover that replaces the flat Start /
    // Due / Time / Duration row (schedule-picker.blade.php). schedule_time,
    // schedule_start and schedule_all_day are NOT here — they reuse due_time,
    // start and all_day above, the same fields just relocated into the
    // popover. schedule_prev_month/next_month/this_month likewise reuse
    // previous_month/next_month/this_month below.
    'schedule_tab_date' => 'Date',
    'schedule_tab_duration' => 'Duration',
    'quick_today' => 'Today',
    'quick_tomorrow' => 'Tomorrow',
    'quick_next_week' => 'Next week',
    // ⚠️ THE SAME DAY `quick_next_week` NAMES, said the way the right-click
    // deadline menu says it (js.due_in_a_week). Both are seven days on; the
    // drawer's panel calls it "next week" and quick add calls it what it is,
    // because a composer's reader has no month grid open beside the words to
    // check against.
    'quick_in_a_week' => 'In 7 days',
    'quick_tonight' => 'Tonight',
    'schedule_reminder' => 'Reminder',
    'schedule_end' => 'End',
    'schedule_ok' => 'OK',
    'schedule_clear' => 'Clear',
    'previous_day' => 'Previous day',
    'next_day' => 'Next day',
    'previous_days' => 'Previous days',
    'next_days' => 'Next days',
    'these_days' => 'These days',
    'today' => 'Today',
    'open_day' => 'Open :date',
    'nothing_due' => 'Nothing due on this day.',
    'calendar_details' => 'Details',
    'board_details' => 'Details',
    'card_details' => 'Card details',
    'detail_due' => 'Due date',
    'detail_assignee' => 'Assignee',
    'detail_labels' => 'Labels',
    'detail_priority' => 'Priority',
    'detail_fields' => 'Fields',
    'detail_none' => 'the title alone',
    'save_for_everyone' => 'Make this the workspace default',
    'everyone_gets' => 'Anyone in this workspace who has not chosen gets :what.',
    'no_due_date' => 'No due date',
    // What the pile below the calendar is for, said only while it is empty
    // and a drag is running — the one moment an empty pile is on screen.
    'undated_drop_hint' => 'Drop a task here to remove its due date',
    'due_overdue' => 'Overdue',
    'due_today' => 'Today',
    'due_soon' => 'Next 7 days',
    'due_later' => 'Later',
    'due_undated' => 'No date',

    'digest_subject' => 'You have :count task(s) due',
    'digest_greeting' => 'Hello :name,',
    'digest_intro' => 'These :count task(s) assigned to you are due soon or overdue.',
    'digest_overdue' => 'overdue',
    'digest_footer' => 'You are receiving this because you use :app.',

    // Reminder settings — instance-wide, one screen under Settings. ⚠️ Not the
    // Notifications tab: nothing here is one reader's, every field moves what
    // the whole instance gets.
    'reminders' => 'Reminders',
    'reminder_settings_dateline' => 'Workspace-wide — these apply to everybody',
    'reminder_settings_all_day' => 'All-day tasks',
    'reminder_settings_all_day_hint' => 'A task with a due date and no time has no moment to be early to, so its reminder is measured from this hour instead. Not midnight: "an hour before" would then mean eleven the previous night.',
    'reminder_settings_all_day_label' => 'Measure from',
    'reminder_settings_all_day_note' => 'Changing this re-arms nothing. Reminders already set keep the hour they were computed with until their task is next edited; new and rescheduled ones use this at once.',
    'reminder_settings_default' => 'default',
    'reminder_settings_catch_up' => 'Catch-up window',
    'reminder_settings_catch_up_hint' => 'How far back a scan that has been down — a restart, a paused scheduler, a deploy — will still deliver. Anything older is dropped rather than sent, so nobody wakes up to yesterday\'s twenty reminders at once.',
    'reminder_settings_catch_up_label' => 'Minutes',
    'reminder_settings_catch_up_note' => '0 means deliver nothing that is already late — every missed reminder is dropped silently. Leave it at 120 unless you mean that.',
    'reminder_settings_due_soon' => 'Daily digest',
    'reminder_settings_due_soon_hint' => 'How far ahead the daily digest looks when it lists what falls due. It does not affect per-task reminders.',
    'reminder_settings_due_soon_label' => 'Days ahead',
    'reminder_settings_saved' => 'Reminder settings saved',
    'reminder_settings_save_failed' => 'Those settings could not be written. Nothing was changed — the numbers below are still the ones in force.',
    'reminder_settings_hour_invalid' => 'The hour has to be between 00:00 and 23:00.',
    'reminder_settings_catch_up_invalid' => 'The catch-up window has to be between 0 and :max minutes.',
    'reminder_settings_due_soon_invalid' => 'The digest horizon has to be between 1 and :max days.',

    // Merge refusals — the server's, and the reader sees them verbatim:
    // ResolvesTaskAccess::ruleBroken() puts the exception's message straight
    // into the 422 the drawer displays. The `js.merge_*` keys further down are
    // the dialog's own chrome and are a different set.
    'merge_error_itself' => 'A task cannot be merged into itself.',
    'personal_note_no_files' => 'A personal note cannot carry files: a comment\'s files are the task\'s files, and everybody would see them.',
    'personal_note_no_pin' => 'A personal note cannot be pinned.',
    'personal_note_token_kind' => 'This post was already made as a different kind of comment. Post it again as a new one.',
    'merge_error_binned' => 'A task in the bin cannot be merged. Restore it first.',
    'merge_error_related' => 'A task cannot be merged with its own parent or one of its sub-tasks.',
    'merge_error_subtasks_across_spaces' => 'This task has sub-tasks and the two are in different spaces. Move one of them to the other space first.',
    'merge_error_hidden_space' => 'This task is also filed on a space you cannot edit, so it cannot be merged. Ask somebody who can reach both.',
    // Cross-workspace refusals. Reads span every workspace a person
    // belongs to; a role, a grant or a space does not.
    'member_other_workspace' => 'That person is not in this space’s workspace.',
    'team_other_workspace' => 'That team belongs to another workspace.',
    'roster_other_workspace' => 'That person is not in this team’s workspace.',

    // ── The workspace itself: the Workspace section ─────────────────
    //
    // ⚠️ THE PLAN NAMES ARE THE PRODUCT'S THREE TIERS, and they are the same
    // three strings `tenants.plan` stores. A translation here is a label only;
    // App\Support\Tenancy\Plans is what the column and every limit read.
    'workspace' => 'Workspace',
    // ── The three plans ───────────────────────────────────────────────────
    // ⚠️ RENAMED FROM free | team | workspace. The old names described the
    // shape of the customer; these describe what they get, which is the thing
    // somebody choosing is actually choosing between.
    'plan_individual' => 'Individual',
    'plan_plus' => 'Plus',
    'plan_max' => 'Max',
    'plan_individual_desc' => 'Your own space, for your own work. No teams: nobody else is in it and nothing is shared.',
    'plan_plus_desc' => 'For a small group. Up to three teams, and as many people on them as you like.',
    'plan_max_desc' => 'For a company. Teams without a ceiling, and as many people as you like.',
    'plan_price_free' => 'Free',
    // ⚠️ IT SAYS "FREE FOR NOW" IN THE SAME BREATH AS THE PRICE, because
    // nothing bills yet — there is no payment integration in this product — and
    // a price quoted without that describes a charge that never arrives.
    'plan_price' => '€:euros per person, per month — free until :month',
    'plan_unlimited' => 'unlimited',
    'plan_teams_unlimited' => 'Teams without a limit',
    'plan_seats_unlimited' => 'People without a limit',
    // The individual plan has no teams at all, which is not the same sentence
    // as having used them up.
    'plan_teams_none' => 'The Individual plan has no teams. Move to Plus or Max on the Workspace page to make one.',
    'workspace_rename' => 'Rename',
    // Teams, for somebody whose plan does not have them.
    'teams_tier_none' => 'You are on the :plan plan, which has no teams.',
    'teams_tier_counted' => '{0} You are on the :plan plan: no teams yet, of :max allowed.|{1} You are on the :plan plan: 1 team of :max made.|[2,*] You are on the :plan plan: :used of :max teams made.',
    'teams_tier_unlimited' => '{0} You are on the :plan plan: no teams yet, and no limit on them.|{1} You are on the :plan plan: 1 team made, with no limit.|[2,*] You are on the :plan plan: :used teams made, with no limit.',
    'teams_tier_change' => 'Change the plan',
    'teams_locked' => 'Teams come with Plus',
    'teams_locked_hint' => 'A team is how several people reach the same spaces. The Individual plan is your own space and nobody else’s, so it has none. Plus allows three teams and Max allows as many as you like — both are free until :month.',
    'teams_locked_go' => 'See the plans',

    'workspace_which' => 'Which workspace',
    'workspace_which_label' => 'Workspace',
    'workspace_which_show' => 'Show',
    'workspace_you_are_a_member' => 'you are a member, not an admin',

    'workspace_name' => 'Name',
    'workspace_name_hint' => 'What this workspace is called wherever it is named — on spaces, in pickers, and on every screen that says which workspace a row belongs to.',
    'workspace_name_label' => 'Workspace name',
    'workspace_default_elsewhere' => 'Not your default workspace — choose which one is',
    'workspace_is_personal' => 'This is your personal workspace. It was made with your account and holds your own space.',

    // ── The workspace's picture ───────────────────────────────────────
    // The mark the rail's switcher draws beside its name, in place of
    // `fa-building`. {@see \App\Services\WorkspaceImage}.
    'workspace_image' => 'Picture',
    'workspace_image_hint' => 'The mark this workspace wears in the sidebar, where you choose which workspace you are looking at. Without one it wears a building.',
    'workspace_image_choose' => 'Choose a picture',
    'workspace_image_upload' => 'Upload a picture',
    'workspace_image_remove' => 'Remove the picture',
    'workspace_image_formats' => 'A square :formats, up to :mb MB. It is re-encoded on the way in, so nothing but the pixels is kept.',
    // ⚠️ THE CONJUNCTION SquarePhoto CANNOT SPELL ITSELF. A comma is the same
    // mark in every language here and "or" is not.
    'workspace_image_formats_or' => 'or',
    'workspace_image_saved' => 'Picture saved.',
    'workspace_image_removed' => 'Picture removed.',
    'workspace_image_not_an_image' => 'That file is not a picture this application can read.',
    'workspace_image_too_large' => 'That picture is too large.',
    'workspace_image_failed' => 'The picture could not be saved.',

    'workspace_language' => 'Default language',
    'workspace_language_hint' => 'The language this workspace speaks to somebody who has not chosen one of their own. Anybody who has set a language on their profile keeps it.',

    'workspace_plan' => 'Plan',
    'workspace_plan_hint' => 'How many teams this workspace may have and how many people may be on them. A seat is a person on at least one team; an admin who is on none is free.',
    'workspace_plan_label' => 'Plan',
    'plan_teams_count' => '{0} no teams|{1} 1 team|[2,*] :count teams',
    'plan_seats_count' => '{0} no seats|{1} 1 seat|[2,*] :count seats',
    'workspace_plan_change' => 'Change plan',
    'workspace_personal_plan' => 'A personal workspace stays on the free plan — create a workspace to upgrade.',
    'personal_workspace_no_teams' => 'Your personal workspace is just for you — create a workspace to work in teams.',
    'personal_invite_heading' => 'Working with others?',
    'personal_invite_body' => 'A workspace gives you people, teams and shared spaces. Your personal workspace stays yours.',
    'personal_workspace' => 'Personal workspace',
    'workspace_plan_change_for' => 'Change plan for :name',
    'workspace_payments_plan_row' => 'This workspace is on',
    'workspace_payments_price_row' => 'Price',
    'workspace_payments_price' => '€:euros per person, per month',
    'workspace_payments_seats_row' => 'Seats in use',
    'workspace_payments_total_row' => 'Per month',
    'workspace_payments_total' => '€:euros',
    'workspace_payments_total_free' => '€0 — €:euros a month from :month',
    'workspace_payments_change_plan' => 'Change the plan',
    'workspace_plan_downgrade_note' => 'A smaller plan is refused while this workspace is over its limits. Nothing is ever deleted to make one fit.',
    'workspace_admin_only' => 'Only an admin of this workspace can change these.',
    'workspace_teams_used' => 'Teams: :used of :max',
    'workspace_seats_used' => 'Seats: :used of :max',
    'workspace_seat_meaning' => 'A seat is one person on at least one team. Somebody on four teams is still one seat.',
    'workspace_payments' => 'Payments',
    // ⚠️ THE MONTH IS Plans::BILLING_FROM, passed in by the view — the same
    // constant the landing page's pricing section and the plan picker print.
    'workspace_payments_billing_from' => 'Billing starts in :month. Every admin of this workspace will be told at least :notice days before the first charge.',
    'workspace_payments_none' => 'There is no payment method on this workspace and nothing is being charged. Billing is not connected yet, so a plan change here is free and takes effect at once.',
    'invite_seat_note' => 'Joining costs no seat. A seat is taken when somebody is put on a team.',
    'invite_copy' => 'Copy link',

    'workspace_saved' => 'Workspace saved.',
    'workspace_plan_saved' => 'Plan changed.',
    'workspace_language_saved' => 'Default language changed.',
    'workspace_plan_too_small' => 'That plan is too small for this workspace as it stands: :teams teams against :max_teams allowed, and :seats seats against :max_seats. Archive what you no longer need first.',

    // ── Starting a workspace, and who is in one ────────────────────────
    // Both were shell-only until 2026-09-02: nothing in the product made a
    // workspace, and nothing listed the people in one.
    'workspace_unnamed' => 'Unnamed workspace',
    // The identity card's own row, for somebody alone in their personal
    // workspace: what `/workspace` is, said in the sidebar.
    'workspace_settings' => 'Workspace settings',
    'workspace_new' => 'Start another workspace',
    'workspace_new_hint' => 'A separate company, with its own spaces, teams and plan. You become its admin. It does not become your default — the list above is where you choose that — and nothing you have now moves into it.',
    'workspace_new_name_label' => 'Name it',
    'workspace_new_plan_label' => 'Plan',
    'workspace_new_make' => 'Create workspace',
    'workspace_created' => 'Workspace created. You are its admin — invite people to it from Collaboration › People.',

    'workspace_people' => 'People',
    'workspace_people_hint' => 'Everybody in this workspace. Being in it grants settings and billing to an admin and nothing on any space — what somebody may do to the work is decided per space, on the team that reaches it.',
    'workspace_people_none' => 'Nobody is in this workspace.',
    'workspace_member_you' => 'you',
    'workspace_member_seat' => 'Holds a seat',
    'workspace_member_no_seat' => 'On no team — free',
    'workspace_member_role_save' => 'Change role',
    'workspace_member_role_saved' => 'Role changed.',
    'workspace_member_remove' => 'Remove',
    'workspace_member_leave' => 'Leave',
    'workspace_member_remove_confirm' => 'Take :name out of this workspace? They lose every team and every space here, and the seat is freed. Nothing they wrote is deleted.',
    'workspace_member_removed' => 'Taken out of the workspace, along with their teams and their space access.',
    'workspace_member_left' => 'You have left that workspace.',
    'workspace_member_unknown' => 'That person is not in this workspace.',
    // The rule `piju:superadmin` follows one scope up, for the same reason: an
    // workspace with no admin cannot invite one, and the way back is a shell.
    'workspace_member_last_admin' => 'They are the only admin. Make somebody else an admin first, or this workspace would have nobody who can change anything.',
    'workspace_member_only_admin' => 'The only admin — make somebody else one first',
    'workspace_member_personal' => 'That is their personal workspace. It was made with their account and nobody can be taken out of it.',
    'workspace_personal_no_members' => 'Your personal workspace is just for you — create a workspace to invite people.',

    'workspace_invites_pending' => 'Links nobody has taken yet',
    'workspace_invites_pending_none' => 'No invitation is outstanding.',
    'workspace_invite_pending_anyone' => 'Anybody with the link',
    'workspace_invite_pending_until' => 'Works until :date',
    'workspace_invite_revoke' => 'Put it out',

    // ── The workspace section's own three pages ────────────────────────
    // ⚠️ THE SECTION'S NAME, AND IT IS NOT `workspace`. That key is the
    // WORD — it labels the column on a card, the chip on a search hit and the
    // picker on the usage page, everywhere a row has to say which workspace
    // it belongs to. This is what the rail item and the section's own pages are
    // CALLED, and the two drifted apart the moment the section stopped being
    // one settings tab about one noun. Renaming the word would rename thirty
    // screens that are not this one.
    'collaboration' => 'Collaboration',
    'workspace_general' => 'General',
    'workspace_danger' => 'Danger zone',

    // ── Inviting somebody ─────────────────────────────────────────────────
    // Every address is an invitation: nobody is added without consenting.
    'workspace_add' => 'Invite somebody',
    'workspace_add_hint' => 'Type their email address. They are sent an invitation and join when they accept it — nobody is added without saying yes. Leave the box empty to make a link anybody who holds it may take.',
    'workspace_add_placeholder' => 'Email address',
    'workspace_add_link_note' => 'Leave the box empty for a link anybody who holds it may take. Either link works once, and for :days days.',
    'workspace_add_link_confirm' => 'The box is empty, so this makes a link anybody who holds it may take — for fourteen days, until somebody does. Make one?',
    'workspace_add_do' => 'Invite',
    // ── The invitation, in the invitee's inbox ────────────────────
    // ⚠️ ADDRESSED TO SOMEBODY WHO HAS NEVER HEARD OF THIS PRODUCT, which is
    // what makes the inviter's name the first thing in it: a mail that opens
    // with a workspace name is a mail from nobody. The language is the
    // WORKSPACE's — an invitee has no preference to read.
    'invite_mail_subject' => ':person has invited you to :workspace',
    'invite_mail_greeting' => 'Join :workspace',
    'invite_mail_line_invited' => ':person has invited you to join :workspace on :app, where their team keeps its work.',
    'invite_mail_line_address' => 'The invitation is for :email. Sign in with that address, or make an account with it — an invitation is for one address and refuses every other.',
    'invite_mail_action' => 'Accept the invitation',
    'invite_mail_line_life' => 'The link works once, and for :days days.',
    'invite_mail_line_ignore' => 'If you were not expecting this, nothing happens until somebody opens it. Ignore it and it stops working on its own.',

    // ── The account's own address, changed ────────────────────────────────
    // The first mail this product sends about the ACCOUNT rather than the
    // work, and it goes to the address being LEFT — see App\Services\SecurityMail.
    //
    // ⚠️ IT MAY BE READ BY SOMEBODY WHO HAS JUST LOST THE ACCOUNT, so every
    // line is a fact and none of them is reassurance. What people get wrong is
    // the last one: a password reset will not arrive here any more, so "reset
    // it and take it back" is advice that cannot work.
    'security_mail_address_subject' => 'Somebody asked to move your :app account to another address',
    'security_mail_address_greeting' => 'Your address was asked to be changed',
    'security_mail_address_line_changed' => 'On :when, somebody asked to move your :app account from :old to :new. Nothing has changed yet: the move only happens if the link we sent to :new is opened.',
    'security_mail_address_line_why' => 'You are reading this at :old because that is the address being left. Until the new one is confirmed, :old is still the address you sign in with and still where a password reset goes.',
    'security_mail_address_action' => 'Open your account settings',
    'security_mail_address_line_expected' => 'If you asked for this, there is nothing to do here — confirm it from the message sent to :new.',
    'security_mail_address_line_unexpected' => 'If you did not, somebody else knows your password. Change it now: the move cannot complete while the link sits unopened, and changing the password is what stops them asking again.',
    'security_mail_address_line_contact' => 'Write to :contact from this address as soon as you can.',
    // ⚠️ A FORMAT STRING, AND IT IS COPY. `d/m/Y` is 5 September here and
    // 9 May to a reader who says m/d/Y, and the whole value of this mail is
    // somebody deciding whether that moment was them — so the month is a
    // NAME, in their language, rather than a number in somebody else's
    // order. Read by Carbon's `translatedFormat()`, so `M` and `F` are
    // translated and everything else is PHP's own date syntax — which means
    // any literal word in it is BACKSLASH-ESCAPED letter by letter, or `a`
    // becomes am/pm and `t` the length of the month.
    'security_mail_datetime_format' => 'j M Y \a\t H:i',

    // ── The account's own password, changed or added ──────────────────────
    // The sibling of the address notice, and it goes to the address the
    // account HAS — see App\Jobs\SendPasswordChangeNotice for why that is the
    // right mailbox here and the wrong one there. "Added" is its own sentence:
    // an account that arrived over Google gaining a first password has gained
    // a second way in, which is what its owner has to recognise.
    'security_mail_password_subject' => 'The password on your :app account was changed',
    'security_mail_password_subject_set' => 'A password was added to your :app account',
    'security_mail_password_greeting' => 'Your password was changed',
    'security_mail_password_greeting_set' => 'A password was added',
    'security_mail_password_line_changed' => 'The password on your :app account was changed on :when.',
    'security_mail_password_line_set' => 'A password was added to your :app account on :when. Until now it signed in with Google or Apple; from now on the password works as well.',
    'security_mail_password_line_devices' => 'Every other phone, tablet and browser signed in to this account was signed out, and every trusted browser will be asked for its second factor again. The one this was done from stays signed in.',
    'security_mail_password_action' => 'Check your account security',
    'security_mail_password_line_expected' => 'If you made this change, there is nothing to do.',
    'security_mail_password_line_unexpected' => 'If you did not, somebody else knew your password and has chosen a new one. Ask for a password reset from the sign-in page — it will arrive here — then look at the paired apps and trusted devices under Security.',
    'security_mail_password_line_contact' => 'Write to :contact from this address if anything looks wrong.',

    'workspace_person_invited' => 'An invitation is ready for :person. Copy the link now — it is shown only once.',
    'workspace_person_invited_sent' => ':person has been sent an invitation. The link is below as well — copy it if you would rather send it yourself, because it is shown only once.',
    'workspace_person_unknown' => 'Type an email address to invite somebody, or leave the box empty to make a link.',

    // ⚠️ JOINING A WORKSPACE GRANTS NOTHING TO WORK WITH. A membership is
    // settings and billing and no space access at all, so both ways in ended
    // with somebody looking at an empty product until an admin remembered to
    // visit two more tabs. These are the ticks that do it at the same moment.
    'workspace_preassign_hint' => 'Optionally put them on teams and spaces at the same time. A team is what usually carries access to spaces; the spaces listed are the ones you own. A team takes a seat — joining the workspace does not.',
    'workspace_preassign_teams' => 'Teams',
    'workspace_preassign_spaces' => 'Spaces you own',
    'workspace_preassign_role_label' => 'On :space they may',
    'workspace_invite_pending_grants' => 'Joins :what',

    // ── Suspending ────────────────────────────────────────────────────────
    'workspace_member_suspend' => 'Suspend',
    'workspace_member_unsuspend' => 'Let them back in',
    'workspace_member_suspended_chip' => 'Suspended',
    'workspace_member_suspended' => 'Suspended. They can see nothing of this workspace until you let them back in; their teams and their access are kept exactly as they are.',
    'workspace_member_unsuspended' => 'They are back in, exactly where they were.',
    'workspace_member_suspend_self' => 'You cannot suspend yourself — you would not be able to reach the page that lifts it.',

    // ── The end of a workspace ─────────────────────────────────────────
    'workspace_delete' => 'Delete this workspace',
    'workspace_delete_for' => 'Delete :name',
    'workspace_delete_hint' => 'Everything in it goes: every space, every task, every comment and every file. Nothing here can put any of it back. You have :days days to change your mind — it keeps working normally until then, and any admin can stop it.',
    'workspace_delete_takes_teams' => 'Teams that go: :count',
    'workspace_delete_takes_people' => 'People who lose it: :count',
    'workspace_delete_takes_work' => 'Every space, task, comment, note and file in the workspace.',
    'workspace_delete_confirm_label' => 'Type the workspace’s name to confirm',
    'workspace_delete_do' => 'Delete this workspace',
    'workspace_delete_name_mismatch' => 'That is not the name of this workspace, so nothing was done.',
    'workspace_delete_personal' => 'This is a personal workspace and it cannot be deleted. It was made with the account and holds its own space; there is no making another.',
    'workspace_delete_scheduled' => 'This workspace will be deleted on :date. It works normally until then, and any admin can stop it.',
    'workspace_delete_pending' => 'This workspace is due to be deleted on :date, with everything in it.',
    'workspace_delete_pending_hint' => 'Nothing has been deleted yet and nothing is hidden — the workspace works exactly as it did. Stopping it puts everything back to normal with no trace.',
    'workspace_delete_cancel' => 'Do not delete it',
    'workspace_delete_cancelled' => 'That is called off. Nothing was deleted.',
    'workspace_delete_banner' => 'This workspace is due to be deleted on :date, with every space and task in it.',
    'workspace_delete_banner_link' => 'Stop it',

    'plan_teams_exhausted' => 'This workspace’s plan allows :max teams and they are all in use. Change the plan on the Workspace page, or archive a team.',
    'plan_seats_exhausted' => 'This workspace’s plan allows :max seats and they are all taken. Change the plan on the Workspace page, or take somebody off every team they are on.',
    'space_needs_a_name' => 'A space needs a name.',

    // Saved views — named arrangements of one space. See TaskSavedViewService.
    'saved_view_needs_a_name' => 'A saved view needs a name.',
    'saved_view_needs_a_screen' => 'That is not a screen a view can be saved on.',
    'saved_view_too_many' => 'You can keep :count saved views on one space. Delete one to add another.',
    'saved_view_missing' => 'That saved view is no longer there.',
    'saved_views' => 'Views',
    'saved_view_save_this' => 'Save this view',
    'saved_view_name_hint' => 'Name it',
    'saved_view_how' => 'Filter, sort or group the tasks first — then keep the arrangement here under a name.',
    'saved_view_stock_how' => 'This is a stock view. Change a filter or the order to make it yours, then save it under a name.',
    'saved_view_update' => 'Update it to what is on screen',
    'saved_view_delete' => 'Delete this view',
    'saved_view_set_default' => 'Open this space here',
    'saved_view_unset_default' => 'Stop opening this space here',
    'saved_view_name_taken' => 'You already have a view called ":name" here. Pick another name, or update that one.',
    'saved_view_needs_a_scope' => 'A My Tasks view needs to say which tasks it is about.',
    'drop_neighbour_not_here' => 'That card is not on this list any more. Reload the page and try the drag again.',
    'home_error_hidden_subtask' => 'One of this task\'s sub-tasks is on a space you cannot edit, so this task\'s home cannot move there. Ask somebody who can reach both.',
    'drop_neighbours_out_of_order' => 'Those two cards are not in that order any more. Reload the page and try the drag again.',
    'drop_says_two_things' => 'That drop said where it landed twice. Reload the page and try the drag again.',
    'drop_names_no_place' => 'That drop did not say where it landed. Reload the page and try the drag again.',
    'saved_view_rename' => 'Rename this view',
    'saved_view_open_mine_here' => 'Open My tasks here',
    'saved_view_stop_mine_here' => 'Stop opening My tasks here',
    'views_menu' => 'Views',
    'saved_view_overwrite_title' => 'Overwrite ":name"?',
    'saved_view_overwrite_body' => 'It will open what is on screen now instead of the arrangement it was saved with.',
    'saved_view_overwrite_confirm' => 'Overwrite',
    'saved_view_delete_title' => 'Delete ":name"?',
    'saved_view_delete_body' => 'The name and its arrangement are forgotten. No task is touched.',
    'merge_error_dependency_gone' => 'A task this one depends on no longer exists.',

    // Stats — what one reader has finished, and what that has earned them.
    // ⚠️ PERSONAL, AND EVERY STRING HERE SAYS "YOU". This page counts
    // completions BY the reader, which is deliberately not what the front
    // page's "done this week" chip counts (that one is assigned_to = me), so
    // the wording has to be unambiguous about whose work it means.
    'stats' => 'Stats',
    'get_apps' => 'Get the apps',
    'stats_dateline' => 'What you have finished, and how steadily',
    'stats_counts_note' => 'Every number here counts a task you closed yourself, on any space you can reach. Closing a task twice — reopened, then finished again — counts twice, because both were work.',

    // Habits — personal streaks and an optional play-money stash.
    // ⚠️ PERSONAL, LIKE Stats AND Focus. Category C; every row is the
    // session's own admin. The wording says "you" for the same reason Stats
    // does.
    'habits' => 'Habits',
    'habits_dateline' => 'What you keep doing, day after day',
    'habits_empty' => 'No habits yet',
    'habits_empty_hint' => 'Add one you want to keep — a stretch, a walk, a page of reading. Check in on the days you do it.',
    'habits_new' => 'New habit',
    'habits_edit' => 'Edit habit',
    'habits_archive' => 'Archive',
    'habits_title' => 'Name',
    'habits_schedule' => 'Days',
    'habits_reward' => 'Reward stash',
    'habits_reward_hint' => 'Earn play money when you keep the habit; miss a day and it costs double.',
    'habits_reward_unit' => 'Per kept day',
    'habits_reward_aim' => 'What you are saving for',
    'habits_reward_target' => 'Target',
    'habits_streak' => 'Streak',
    'habits_check_in' => 'Check in',
    'habits_uncheck' => 'Undo check-in',
    'habits_amount_save' => 'Save amount',
    'habits_save' => 'Save',
    'habits_cancel' => 'Cancel',
    'habits_save_failed' => 'Could not save that habit.',
    'habits_reminder_headline' => 'Time for a habit',
    'habits_weekday_1' => 'Mon',
    'habits_weekday_2' => 'Tue',
    'habits_weekday_3' => 'Wed',
    'habits_weekday_4' => 'Thu',
    'habits_weekday_5' => 'Fri',
    'habits_weekday_6' => 'Sat',
    'habits_weekday_7' => 'Sun',
    'habits_frequency' => 'How often',
    'habits_frequency_daily' => 'Daily',
    'habits_frequency_weekly' => 'Weekly',
    'habits_frequency_interval' => 'Every N days',
    'habits_times_per_week' => 'Times per week',
    'habits_every_days' => 'Every how many days',
    'habits_goal' => 'Goal',
    'habits_goal_binary' => 'Done or not',
    'habits_goal_count' => 'Count',
    'habits_goal_target' => 'Target',
    'habits_goal_unit' => 'Unit name',
    'habits_check_mode' => 'How to check in',
    'habits_check_auto' => 'Auto +1',
    'habits_check_manual' => 'Enter amount',
    'habits_check_complete_all' => 'Fill target',
    'habits_duration' => 'How long',
    'habits_duration_forever' => 'Forever',
    'habits_duration_custom' => 'Until…',
    'habits_ends_on' => 'Ends on',
    'habits_reminders' => 'Reminders',
    'habits_reminders_add' => 'Add',
    'habits_reminders_hint' => 'Time (HH:MM)',
    'habits_note' => 'Note for today',
    'habits_note_save' => 'Save note',
    'habits_amount_prompt' => 'How much today?',
    'habits_settings_dateline' => 'Whether Habits shows in the rail, and the play-money currency.',
    'habits_settings_open' => 'Open Habits',
    'habits_settings_tracker_heading' => 'Tracker',
    'habits_enabled' => 'Show Habits',
    'habits_enabled_hint' => 'When off, the Habits rail item is hidden and /habits sends you to My tasks. Your habits and stash stay.',
    'habits_settings_currency_heading' => 'Reward currency',
    'habits_currency' => 'Play-money currency',
    'habits_currency_hint' => 'Used only for the reward stash labels — not a real wallet.',
    'habits_settings_currency_invalid' => 'Pick one of the listed currencies.',
    'habits_settings_save' => 'Save',
    'habits_settings_saved' => 'Saved.',
    'habits_settings_failed' => 'That did not save. Nothing has changed.',
    'habits_settings_quiet_hours_heading' => 'Quiet hours',
    'habits_settings_quiet_hours_label' => 'Hold habit reminders during quiet hours',
    'habits_settings_quiet_hours_hint' => 'Uses the same quiet-hours window as task notifications. When off, reminders fire at the chosen time.',
    'habits_skip' => 'Skip today',
    'habits_skip_already_kept' => 'Already checked in today.',
    'habits_pause' => 'Pause',
    'habits_pause_until' => 'Pause until',
    'habits_resume' => 'Resume',
    'habits_paused_until' => 'Paused until :date',
    'habits_restore' => 'Restore',
    'habits_archived' => 'Archived habits',
    'habits_reorder_up' => 'Move up',
    'habits_reorder_down' => 'Move down',
    'habits_colour' => 'Colour',
    'habits_ledger' => 'Reward ledger',
    'habits_ledger_empty' => 'No reward entries yet.',
    'habits_ledger_reason_kept' => 'Kept',
    'habits_ledger_reason_miss' => 'Missed',
    'habits_ledger_reason_streak_7' => '7-day streak',
    'habits_ledger_reason_streak_30' => '30-day streak',
    'habits_ledger_reason_streak_100' => '100-day streak',
    'habits_ledger_reason_perfect_week' => 'Perfect week',
    'habits_ledger_reason_comeback' => 'Comeback',
    'habits_ledger_reason_note' => 'Note bonus',
    'habits_quote_persist' => 'Keep going — persistence adds up.',
    'habits_quote_small_steps' => 'Small steps still count.',
    'habits_quote_show_up' => 'Showing up is the work.',
    'habits_quote_one_day' => 'One day at a time.',
    'habits_quote_quiet_progress' => 'Progress can be quiet.',
    'habits_quote_keep_going' => 'Keep going.',
    'habits_quote_start_small' => 'Start small.',
    'habits_quote_done_is_better' => 'Done beats perfect.',
    'habits_quote_habit_compound' => 'Habits compound.',
    'habits_quote_be_kind' => 'Be kind to yourself.',
    'habits_quote_consistency' => 'Consistency over intensity.',
    'habits_quote_momentum' => 'Momentum starts with one.',
    'habits_quote_present' => 'Stay present.',
    'habits_quote_finish_line' => 'The finish line moves with you.',
    'habits_quote_drip' => 'Steady drops fill the bucket.',
    'habits_quote_practice' => 'Practice, not performance.',
    'habits_quote_return_tomorrow' => 'You can return tomorrow.',
    'habits_quote_soft_win' => 'A soft win still counts.',
    'habits_quote_no_zero' => 'Don\'t let today be zero.',
    'habits_quote_breathe' => 'Pause and breathe.',
    'habits_quotes' => 'Quotes',
    'habits_quotes_hint' => 'Stock lines and your own. One shows on the habit each day.',
    'habits_quotes_add_stock' => 'Add a stock quote',
    'habits_quotes_add_custom' => 'Add your own',
    'habits_quotes_custom_placeholder' => 'Your line',
    'habits_quotes_another' => 'Another',
    'habits_diary' => 'Diary',
    'habits_diary_empty' => 'No notes yet. After you check in, you can write one.',
    'habits_diary_open' => 'Diary',
    'habits_diary_back' => 'Back',
    'habits_month' => 'Recent days',
    'habits_today_summary' => ':done of :total done today',
    'habits_diary_kept' => 'Kept',
    'habits_diary_skipped' => 'Skipped',
    'habits_quote_on' => 'On',
    'habits_quote_off' => 'Off',
    'habits_note_modal_title' => 'How did it go?',
    'habits_note_modal_save' => 'Save note',
    'habits_note_modal_later' => 'Later',
    'habits_note_add' => 'Add a note…',
    'habits_note_edit' => 'Edit today\'s note',
    'habits_note_needs_checkin' => 'Check in or skip today first — a note belongs to the day\'s entry.',
    'habits_diary_edit' => 'Edit this note',
    'habits_note_day_heading' => 'Note for :day',
    'habits_note_day_refused' => 'That day has no check-in, so its note was not saved.',
    'habits_note_delete' => 'Delete note',
    'habits_note_deleted' => 'Note deleted',
    'habits_note_undo' => 'Undo',
    'habits_row_menu' => 'Habit actions',
    'habits_pause_until_action' => 'Pause until…',

    'stats_today' => 'Today',
    'stats_week' => 'This week',
    'stats_month' => 'This month',
    'stats_total' => 'All time',
    'stats_of_goal' => 'of :goal',
    'stats_goal_met' => 'Goal met',
    'stats_goal_to_go' => ':count to go',

    'stats_streaks' => 'Streaks',
    'stats_streak_days' => 'Day streak',
    'stats_streak_weeks' => 'Week streak',
    // The shutdown ritual's own run — phase S3. ⚠️ "CLOSED", NOT "PLANNED":
    // what this counts is evenings the reader finished deliberately, which is
    // a different thing from days they had a plan for.
    'stats_streak_closes' => 'Days closed in a row',
    // The weekly bookend's own run — phase W3. ⚠️ THE DAY'S SENTENCE WITH ONE
    // WORD CHANGED, and that is the point: the two tiles sit side by side and
    // are the same act at two scales, so a reader should be able to tell them
    // apart by the noun alone.
    'stats_streak_week_closes' => 'Weeks closed in a row',
    'stats_streak_best' => 'Best :count',
    // ⚠️ SAID WHERE THE STREAK IS, because it is the rule most likely to look
    // like a bug: a reader at 09:00 who has closed nothing yet still sees
    // yesterday's run, and without this line that reads as a stale number.
    'stats_streak_note' => 'Today does not break a run until it is over — a day you have not finished yet is skipped, not counted as a miss.',
    'stats_streak_none' => 'No run yet. Meet your daily goal to start one.',

    'stats_rhythm' => 'Rhythm',
    'stats_last_days' => 'Last :count days',
    'stats_last_weeks' => 'Last :count weeks',
    'stats_active_days' => 'Days you finished something',
    'stats_best_day' => 'Busiest day',
    'stats_since' => 'Since :date',

    'stats_where' => 'Where the work was',
    'stats_where_elsewhere' => 'Spaces you can no longer open',
    // ⚠️ THE ONE PLACE ON THIS PAGE THAT NAMES A SPACE, and the note is the
    // access rule said out loud rather than left to be noticed.
    'stats_where_note' => 'Only spaces you can still open are named. Work you did on a space you have since been taken off is counted, not named.',
    'stats_where_none' => 'Nothing finished yet.',

    'stats_punctuality' => 'On time',
    'stats_on_time' => 'By the deadline',
    'stats_late' => 'After it',
    'stats_undated' => 'No deadline',
    // ⚠️ WHY THE THIRD BAR EXISTS. Folding undated work into "on time" would
    // make somebody who sets no deadlines look perfect; folding it into "late"
    // would make them look hopeless. It is simply not the question.
    'stats_punctuality_note' => 'A task with no deadline is neither, and is counted apart. This one reads the tasks as they stand now, so a task closed twice is counted once.',

    // The plan against itself — hours, not tasks. EN "Time block", IT "Fascia",
    // ES "Franja"; the internal keys stay `stats_plan_*` in every language.
    'stats_plan' => 'Hours you set aside',
    'stats_plan_planned' => 'Planned',
    'stats_plan_done' => 'Ticked off',
    'stats_plan_logged' => 'Logged from a block',
    'stats_plan_none' => 'No time blocks in the last two weeks.',
    'stats_plan_none_hint' => 'A time block is an hour you set aside for something — separate from when it is due. Plan one and it will show up here.',
    'stats_plan_unavailable' => 'Not available here yet.',
    'stats_plan_note' => 'Minutes, not tasks. "Planned" is every block on the day; "Ticked off" is the ones you marked done. "Logged from a block" counts only the time entries filed from a block, so it is not all the time you have recorded.',

    // ── Calibration: your own estimates against your own hours. Never a
    //    verdict — no "late", no overrun count, no ranking by how badly a row
    //    ran. A constant somebody can multiply by.
    'stats_calibration' => 'How your estimates run',
    'stats_calibration_waiting' => 'Nothing to show yet. A ratio from a handful of tasks is noise rather than self-knowledge, so this waits for :floor — you have :have.',
    'stats_calibration_what_counts' => 'What counts: a finished task you gave a length to, and that only you logged hours against.',
    'stats_calibration_headline' => 'You estimate :estimate and it takes about :actual.',
    'stats_calibration_ratio' => 'About :ratio× your estimate. Multiply by that and you will be close.',
    'stats_calibration_about_right' => 'Your estimates are about right.',
    'stats_calibration_sample' => '{1} From 1 finished task.|[2,*] From :count finished tasks.',
    'stats_calibration_timed' => '{0} None of them were timed with a clock — the hours were typed from memory.|{1} 1 of them was timed with a clock.|[2,*] :count of them were timed with a clock.',
    'stats_calibration_by_space' => 'By space',
    'stats_calibration_by_label' => 'By label',
    'stats_calibration_label_note' => 'A task counts towards every label it carries, so these do not add up to the total above.',
    'stats_calibration_from' => '{1} from 1 task|[2,*] from :count tasks',
    'stats_punctuality_none' => 'Nothing with a deadline finished yet.',

    'stats_badges' => 'Badges',
    'stats_badges_tally' => ':earned of :total',
    'stats_badges_next' => 'Next up',
    'stats_badges_none' => 'None yet — the first is :first.',
    'stats_badges_all' => 'Every badge earned. There is nothing left to reach.',
    'stats_edit_goals' => 'Change your goals',

    'stats_empty' => 'Nothing to count yet',
    'stats_empty_hint' => 'Finish a task and this page starts keeping score. Your goals live under Settings — they are what a streak is measured against.',

    // The six badge families. `:count` is the threshold, never the reader's
    // own number — "100 tasks" is the badge's name and does not change.
    'badge_total' => ':count tasks finished',
    'badge_streak' => ':count-day streak',
    'badge_weeks' => ':count-week streak',
    'badge_goal_days' => ':count days on target',
    // The shutdown ritual's family — phase S3. Named for the ACT, not for the
    // run: "30 days closed" is a thing somebody did thirty times.
    'badge_closes' => ':count days closed',
    // The weekly bookend's family — phase W3, and the same naming rule: "12
    // weeks closed" is twelve Fridays somebody sat down and looked back.
    'badge_week_closes' => ':count weeks closed',
    'badge_locked' => ':count to go',

    // ────────────────────────────────── what a new task starts out as
    //
    // ⚠️ A DEFAULT IS TYPED INTO THE SENTENCE, never applied on the wire. The
    // quick-add box opens with "today !2" already in it — visible, highlighted
    // and one keystroke from being deleted — rather than the server dating a
    // task nobody said anything about. Every one of these strings has to keep
    // that difference readable.
    'new_tasks' => 'New tasks',
    'new_tasks_dateline' => 'How your quick-add box opens — yours alone',
    'new_task_due_heading' => 'Due date',
    'new_task_due_none' => 'No date',
    'new_task_due_hint' => 'The word goes into the box, so a task that is due some other day is one word to change.',
    'new_task_priority_hint' => 'Written as !1 to !4, which you can also type — p1 to p4 say the same thing.',
    'new_task_due_invalid' => 'Pick today, tomorrow, or no date.',
    'new_task_priority_invalid' => 'Pick one of the four priorities, or none.',
    'new_task_duration_heading' => 'Duration',
    'new_task_duration_none' => 'No length',
    'new_task_duration_minutes' => ':count minutes',
    'new_task_duration_hint' => 'Spent only when a new task is given a time — the sentence reads 10:30-11:00 instead of 10:30. On its own it never puts a clock on a task.',

    // The working window: not a compose default, on this tab anyway — see the
    // note in the body partial. One preference, two surfaces.
    'new_task_hours_heading' => 'Working hours',
    'new_task_hours_start' => 'My day starts at',
    'new_task_hours_end' => 'My day ends at',
    'new_task_hours_none' => 'Use the default',
    'new_task_hours_midnight' => 'Midnight',
    'new_task_hours_hint' => 'Where the day view folds the hours away, and the stretch the planner measures your free time against. Left alone, that is :start to :end. Set both, or neither — work outside your hours is never hidden: the fold opens itself for it.',
    'new_task_hours_invalid' => 'Pick a whole hour of the day.',
    'new_task_hours_pair' => 'Set both ends of your day, or neither.',
    'new_task_hours_order' => 'Your day has to end after it starts.',
    'new_task_duration_invalid' => 'Pick 15, 30, 45 or 60 minutes, or no length.',
    'new_tasks_saved' => 'Saved. Quick add will open like that from now on.',
    'new_tasks_save_failed' => 'Could not save that. Nothing was changed.',
    'new_tasks_reset' => 'Quick add opens empty again.',
    'new_tasks_reset_button' => 'Forget these',

    // Goals — the two numbers a streak and every badge are measured against.
    'goals' => 'Goals',
    'goal_dateline' => 'What you are aiming to finish — yours alone',
    'goal_intro' => 'These two numbers are what your streaks and badges are measured against. Nobody else can see them, and changing them changes nothing for anybody else.',
    'goal_daily_label' => 'Tasks a day',
    'goal_weekly_label' => 'Tasks a week',
    'goal_daily_hint' => 'Meet this and the day counts towards your day streak. Between 1 and :max.',
    'goal_weekly_hint' => 'A daily goal alone punishes a week worked in two long days. Between 1 and :max.',
    'goal_default_note' => 'You have never set these, so the standard targets are being used: :daily a day, :weekly a week.',
    'goal_chosen_note' => 'These are yours. The default is :daily a day, :weekly a week.',
    'goal_today_so_far' => 'Finished today',
    'goal_week_so_far' => 'Finished this week',
    'goal_save' => 'Save goals',
    'goal_reset_button' => 'Use the default',
    'goal_saved' => 'Goals saved',
    'goal_reset' => 'Back on the default',
    'goal_save_failed' => 'Your goals could not be saved',
    'goal_daily_invalid' => 'A daily goal has to be a whole number between 1 and :max.',
    'goal_weekly_invalid' => 'A weekly goal has to be a whole number between 1 and :max.',
    'goal_see_stats' => 'See your stats',

    // ── How this reader wants to be measured, rather than what against.
    'goal_measure_heading' => 'How you are measured',
    'goal_off_label' => 'Do not measure me against a goal',
    'goal_off_hint' => 'Takes the target, the streaks and the badges off every screen they appear on. What you have finished stays — the counts, both charts and the breakdown by space are all still there.',
    'goal_off_note' => 'Your numbers are kept while this is on, so turning it back off puts your own target back rather than the default.',
    'goal_off_invalid' => 'Goals are either on or off.',
    'goal_grace_label' => 'Days a week that may be blank',
    'goal_grace_hint' => 'A day streak survives this many unmet days in any seven. A blank day keeps the run going and never counts as a day you met the goal.',
    'goal_grace_none' => 'None — every day has to count',
    'goal_grace_choice' => '{1} 1 day a week|[2,*] :count days a week',
    'goal_grace_invalid' => 'Blank days have to be a whole number between 0 and :max.',
    'stats_goals_off' => 'You have goals turned off, so there is no target, no streak and no badge on this page. Everything below is a record of what you finished.',
    'stats_goals_off_link' => 'Turn goals back on',
    'home_badges_off' => 'Goals are off. This is what you have finished.',

    // Calendar feeds — the addresses a third-party calendar subscribes to.
    // ⚠️ A FEED URL IS A CREDENTIAL. Every string below that describes one has
    // to say so plainly: whoever holds the address sees the work in it, with no
    // sign-in and no trace beyond `last_used_at`.
    'calendar_feeds' => 'Calendar feeds',
    // ⚠️ THE TAB IS CALLED "CALENDARS" AND THE PATH IS STILL
    // /account/calendar-feeds. The page was one thing and is now three,
    // so the LABEL had to stop naming only the first of them; the path stayed
    // because it is in bookmarks, in TasksNavigation's active map and in three
    // route names, and none of that is worth breaking to make a URL match a
    // heading.
    'calendars' => 'Calendars',
    'calendars_dateline' => 'Your work and your week, in both directions',
    'feed_dateline' => 'Your work, in the calendar you already use',
    'feed_intro' => 'Subscribe to your tasks in Google Calendar, Apple Calendar, Outlook or anything else that reads iCalendar. Only tasks with a date appear — a calendar has nowhere to draw the rest.',
    'feed_security_note' => 'Anyone with one of these addresses can read the tasks in it without signing in. Treat it like a password: do not paste it into a shared document, and re-issue it if you do.',
    'feed_new' => 'New feed',
    'feed_create' => 'Create feed',
    'feed_name_label' => 'Name',
    'feed_name_hint' => 'What your calendar application will call it.',
    'feed_kind_label' => 'What it answers with',
    'feed_kind_mine' => 'My tasks',
    'feed_kind_space' => 'One space',
    'feed_scope_label' => 'Which of your tasks',
    'feed_scope_all' => 'Everything on my plate',
    'feed_scope_assigned' => 'Assigned to me',
    'feed_scope_personal' => 'On my own space',
    'feed_space_label' => 'Space',
    'feed_include_completed' => 'Include finished tasks',
    'feed_include_completed_hint' => 'Off by default: a calendar is what is ahead of you. On, it reaches :days days back.',
    'feed_include_time_blocks' => 'Include my time blocks',
    'feed_include_time_blocks_hint' => 'The hours you have set aside, only yours, drawn at their real start and length. Unlike tasks they go out as busy, so anybody checking your availability sees the time is taken.',
    'feed_address' => 'Address',
    'feed_copy' => 'Copy address',
    'feed_copied' => 'Address copied',
    'feed_subscribe' => 'Subscribe',
    'feed_subscribe_hint' => 'Opens your calendar application with this address.',
    'feed_google' => 'Add to Google Calendar',
    'feed_regenerate' => 'Re-issue',
    'feed_regenerate_hint' => 'Makes a new address. Every calendar subscribed to the old one stops updating.',
    'feed_revoke' => 'Revoke',
    'feed_revoke_confirm' => 'Revoke this feed? Every calendar subscribed to it stops updating, and the address cannot be brought back.',
    'feed_last_used' => 'Last fetched :when',
    'feed_never_used' => 'Never fetched',
    'feed_of_space' => 'Space: :name',
    'feed_completed_on' => 'finished tasks included',
    'feed_blocks_on' => 'time blocks included',
    'feed_empty' => 'No feeds yet. Create one and your tasks appear in the calendar you already keep open.',
    'feed_limit_reached' => 'You have the most feeds one account may hold (:max). Revoke one to make another.',
    'feed_created' => 'Feed created. Copy the address into your calendar application.',
    'feed_create_failed' => 'That feed could not be created.',
    'feed_saved' => 'Feed saved',
    'feed_regenerated' => 'New address issued. The old one is dead.',
    'feed_revoked' => 'Feed revoked',
    'feed_not_found' => 'That feed no longer exists.',
    'feed_invalid' => 'Some of that could not be read. Nothing was created.',
    'feed_name_invalid' => 'A feed name can be at most :max characters.',
    'feed_default_mine_name' => 'My tasks',
    'feed_default_space_name' => 'Tasks',
    // The two lines a task carries INSIDE the calendar, where the reader is in
    // another application entirely and has only what the event says.
    'ics_due_at' => 'Due at :time',
    'ics_space' => 'Space: :name',

    // Google Calendar - the events this module READS, as opposed to the feeds
    // above, which are what it writes. Both directions live on one settings
    // tab, because a reader looking for "calendar" wants both.
    // ⚠️ EVERY STRING HERE HAS TO KEEP IT CLEAR THAT NOTHING IS WRITTEN BACK.
    // The scope granted is read-only, and a reader who believed otherwise
    // would edit a meeting here expecting Google to hear about it.
    'google_calendar' => 'Google Calendar',
    'google_dateline' => 'Your meetings, beside your deadlines',
    'google_intro' => 'Connect a Google account and its events are drawn on My Tasks, next to the work due that day. Link up to :count of them — work, personal, a client\'s — and every calendar you tick is drawn. Read-only: nothing you do here changes anything in Google.',
    'google_not_configured' => ':app has no Google client configured yet, so no account can be connected. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the environment.',
    'google_connect' => 'Connect Google Calendar',
    'google_add_account' => 'Link another Google account',
    'google_accounts_full' => 'All :count Google accounts are linked. Disconnect one before linking another.',
    'google_reconnect' => 'Reconnect',
    'google_disconnect' => 'Disconnect',
    'google_disconnect_confirm' => 'Disconnect this Google account? Its events are removed from your calendar here; your other accounts are left exactly as they are. Nothing in Google is touched.',
    'google_connected_as' => 'Connected as :email',
    'google_connected' => 'Google Calendar connected.',
    'google_connected_named' => ':email is connected.',
    'google_disconnected' => 'Google Calendar disconnected.',
    'google_disconnected_named' => ':email is disconnected. Its events are gone from your calendar here.',
    'google_connect_failed' => 'That Google account could not be connected.',
    'google_state_mismatch' => 'That sign-in could not be verified, so nothing was connected. Start again from this page.',
    // The phone's own calendars, read on the device (dev-docs/2026-09-25-phone-device-calendars.md).
    'phone_calendars_title' => 'Phone calendars',
    'phone_calendars_dateline' => 'This phone\'s events, beside your tasks',
    'phone_calendars_offer' => 'Show your phone\'s calendars here',
    'phone_calendars_show' => 'Show',
    'phone_calendars_dismiss' => 'Don\'t show',
    'phone_calendars_error' => 'Couldn\'t read your calendars',
    'phone_calendars_off' => 'Calendar access is off',
    'phone_calendars_allow' => 'Allow',
    'phone_calendars_open_settings' => 'Open Settings',
    'phone_calendars_switch' => 'Show phone calendars',
    'phone_calendars_home' => 'Show on Home',
    'phone_calendars_privacy' => 'Events stay on this phone. :app never sends or changes them.',
    'phone_calendars_all_hidden' => 'Every calendar is hidden, so no event is shown.',
    'calendar_day_items' => '{0} No items|{1} 1 item|[2,*] :count items',
    'google_refresh' => 'Refresh now',
    'google_refreshed' => 'Refreshed. :count events are cached.',
    'google_refreshed_named' => ':email refreshed. :count events are cached.',
    'google_refresh_failed' => 'Those events could not be refreshed.',
    'google_refresh_throttled' => 'Just refreshed. Try again in a minute.',
    'google_last_synced' => 'Last refreshed :when',
    'google_never_synced' => 'Not refreshed yet',
    'google_auto_note' => 'Events refresh on their own every fifteen minutes.',
    'google_reconnect_needed' => 'This account needs reconnecting before its events can be refreshed.',
    'google_calendars_label' => 'Calendars to draw',
    'google_calendars_hint' => 'Only the ones ticked appear on My Tasks, across every account you have linked. Un-ticking one removes its events straight away.',
    'google_calendars_save' => 'Save calendars',
    'google_calendars_saved' => 'Calendars saved.',
    'google_calendar_primary' => 'main calendar',
    'google_revoke_note' => 'Disconnecting deletes this application\'s copy of your access. To withdraw the permission itself, remove :app from your Google account settings.',
    'google_event' => 'Google Calendar event',
    'google_event_untitled' => '(Busy)',
    // ⚠️ ONE SENTENCE FOR TWO CASES, AND THAT IS DELIBERATE. An event that
    // belongs to somebody else and one this reader's calendar never cached
    // are the same answer — see GoogleEventDetail::for(), whose lookup asks
    // both questions in one query. Telling them apart on screen would be the
    // product confirming that a meeting exists somewhere.
    'google_event_gone' => 'That meeting is not on your calendar.',

    // Time blocks - the reader's own plan against the clock, drawn on the day
    // agenda beside deadlines and meetings. See
    // dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md, "The word
    // (decided)": collision decided the word per language, and the internal
    // key stays time_block_* everywhere.
    'time_block' => 'Time block',
    // A task block whose task the owner can no longer see. Nothing is
    // scrubbed — the title was never stored on the block — so this line is
    // drawn instead of it, with no link.
    'time_block_task_unavailable' => 'A task you can no longer open',
    // The aria-label on a completed block's tick — a block's own done state
    // has nothing else in the markup a screen reader would read as "done".
    'time_block_done' => 'Completed',
    // ---- what TaskTimeBlockService refuses, in words.
    //
    // ⚠️ THE SERVICE'S OWN SENTENCES, and they reach the reader VERBATIM: the
    // controller puts `$e->getMessage()` into the 422's `error` field and a
    // toast draws that string — agenda.js's own job before it was deleted
    // (round 3, `697834c1`), `ClockHost.tsx`'s `flash(result.error ?? …)` now.
    // They were plain English until
    // phase 4 gave them a UI; the module runs in Italian on two of the three
    // instances, so a refusal nobody can read is a refusal nobody can act on.
    //
    // ⚠️ THE FIELD NAMES STAY IN ENGLISH INSIDE THEM. `"block_date"` is the
    // key a caller sent, not a word the module chose — translating it would
    // name a field no payload has.
    'time_block_err_required' => '":field" is required.',
    'time_block_err_whole' => '":field" must be a whole number.',
    'time_block_err_title' => '"title" must be text.',
    'time_block_err_one_of' => 'A time block needs exactly one of a task or a title, not both and not neither.',
    'time_block_err_date' => '"block_date" must be a real date, in Y-m-d form.',
    'time_block_err_start' => '"start_time" must be H:i, on a :step-minute step.',
    'time_block_err_duration' => '"duration_minutes" must be :min to :max, in :step-minute steps.',
    'time_block_err_midnight' => 'A time block cannot cross midnight. Shorten it, or start it later.',

    // Repeating a time block - "Deep work, weekdays 9-11". Phase A1 of
    // dev-docs/proposals/2026-08-28-tasks-recurring-blocks-design.md.
    //
    // ⚠️ THE SAME BARGAIN THE BLOCK REFUSALS ABOVE MAKE. The controller puts
    // getMessage() straight into a 422's `error` field and the browser draws it
    // in a toast, so these are sentences a reader sees rather than log lines -
    // and the field names inside them stay English for that block's own reason.
    'time_block_recur_err_frequency' => 'A repeat needs a frequency: :list.',
    'time_block_recur_err_interval' => '"interval" must be a whole number.',
    'time_block_recur_err_weekdays' => '"weekdays" must be ISO day numbers separated by commas, like "1,4".',
    'time_block_recur_err_weekdays_weekly' => 'Days of the week can only be chosen for a weekly repeat.',
    'time_block_recur_err_ends_on' => '"ends_on" must be a real date, in Y-m-d form.',
    'time_block_recur_err_ends_past' => 'An end date must be after today, or there is nothing left to repeat.',
    'time_block_recur_err_already' => 'This time block already repeats. Edit its repeat instead of adding a second one.',
    'time_block_recur_err_detached_live' => 'You moved or resized this time block out of a repeat that is still running. Stop that repeat first, or make a new time block to repeat.',

    // The weekly bookend - phase W1 of
    // dev-docs/proposals/2026-08-28-tasks-weekly-bookend-design.md. The FIRST of
    // the two things TaskWeekCloseService refuses, and it covers both ways of
    // getting the key wrong because they are one mistake: a week is named by the
    // Monday it starts on, or it is not a key. Almost everything else the
    // service takes it upon itself to fix - a long note or a long intention is
    // cut, a blank line is dropped, a sixth intention is left out - because
    // losing the Monday somebody spent writing three sentences would be the
    // worst trade in the feature.
    'week_close_err_monday' => 'A week is named by the Monday it starts on — a real date, in Y-m-d form, and a Monday.',
    // And the second: a Monday that IS one, and is a week this planner is not
    // about. One sentence for both directions, the key above's bargain - too
    // far back and too far ahead are one mistake from the caller's side. See
    // TaskWeekCloseService::assertWeekInReach(), where it is a cost fix as much
    // as a rule: a close written far in the past costs every later read of the
    // streak a date shift per week from it to now.
    'week_close_err_window' => 'That week is too far from this one to plan or to close.',
    // ⚠️ THE ONE SHAPE CHECK THE CONTROLLER MAKES, phase W2, and it exists
    // because an EMPTY list is meaningful: it is how the reader takes their
    // intentions back. Reading a malformed `titles` as "no lines" would delete
    // somebody's week on a request the drawer cannot even produce.
    'week_open_err_titles' => 'The week\'s intentions arrive as a list of lines.',
    // ⚠️ ABOUT THE INSTANCE, NOT ABOUT WHAT THE READER TYPED, which is what
    // makes it the odd one out among these refusals. A deploy checks out code
    // before it migrates, so for the length of one there is a planner drawn
    // against tables that do not exist yet; the reads all draw nothing, and a
    // WRITE has to say so rather than reach the reader as a framework 500 with
    // no sentence in it. Every one of the three writes answers this.
    'week_close_err_ledger' => 'The week\'s ledger is not ready yet — nothing was saved. This usually clears within a minute or two.',

    // The two drawers - phase W2. Monday you write what the week is for; Friday
    // you hold the week up to it and close it the way you close a day.
    //
    // ⚠️ "INTENTION" IS AVOIDED AS A NOUN IN THE VISIBLE WORDS. The tables and
    // the code call them intentions; a reader is asked what the week is FOR,
    // which is the question somebody actually answers on a Monday morning.
    // ⚠️ THE BUTTON IS NAMED FOR THE WINDOW IT OPENS, which is this cluster's
    // own rule — `day_close_button` and `week_close_button` are each their
    // window's title said twice — and it was the one member breaking it. It
    // said "This week", which on this page is ALSO the backlog pile of work due
    // inside seven days and ALSO the name of the day strip: three controls, one
    // phrase, all on one screen, about three unrelated things. The pile is
    // renamed below; this takes the title it should have had.
    'week_open_button' => 'What this week is for',
    'week_open_title' => 'What this week is for',
    'week_open_lead' => 'Up to five lines, in your own words. Editable all week — this is a bookend, not a lock.',
    // ⚠️ EACH BOX IS NUMBERED FOR A SCREEN READER AND FOR NOBODY ELSE. Five
    // identical boxes with one visible label above them is five unnamed fields
    // to anything that reads the page aloud; the numbers are the only honest
    // way to tell them apart, and they are `uk-hidden-visually`.
    'week_open_label' => 'Line :n',
    // ⚠️ THE ORDER IS THE POINT OF THE LIST, so it has to be changeable — five
    // sentences about a week are a ranking as much as a list, and the only way
    // to move one used to be retyping two boxes. Each button names its own line
    // because ten controls reading "up" and "down" say nothing about WHICH
    // sentence they would move.
    'week_open_move_up' => 'Move line :n up',
    'week_open_move_down' => 'Move line :n down',
    'week_open_placeholder' => 'What is this week for?',
    // ⚠️ THE DOT'S WORDS, AND THEY ARE NEVER SEEN — `day_close_nudge`'s rule: a
    // dot drawn by a CSS pseudo-element says nothing at all to a screen reader,
    // so the reason it is there rides inside the button.
    'week_open_nudge' => 'Nothing written down for this week yet.',
    // The quiet line above the plate. ⚠️ ONE KEY AND A COUNT, not a list: the
    // line is the FIRST sentence and how many more there are, because the plate
    // stays the star and the drawer is the full view.
    'week_line_more' => ':title · and :count more',
    'week_line_label' => 'What this week is for',
    'home_priority_label' => 'Today\'s top priority',
    'home_priority_empty' => 'Set today\'s top priority',
    'home_priority_placeholder' => 'One sentence: the thing that makes today count',
    'home_priority_unlink' => 'Unlink the task',
    'home_priority_err_title' => 'Write the priority as text.',

    'week_close_button' => 'Close the week',
    'week_close_title' => 'Close the week',
    'week_close_lead' => 'What the week was for, and what became of it. Nothing here happens on its own.',
    'week_close_intentions_title' => 'What the week was for',
    'week_close_days_title' => 'The days',
    // The numeric goal, when the reader is being measured. ⚠️ TaskGoals' OWN
    // STATE, never a second count: the sentence is built from the figure the
    // front page's badge card already draws. Absent entirely for somebody who
    // turned goals off - they asked not to be measured, and a week's reckoning
    // is the last place to make an exception.
    //
    // ⚠️ THE FIGURE FIRST AND THE TARGET NAMED AFTER IT, which is the shape IT
    // and ES already had and this line did not: ":done finished of the :goal you
    // aim for" made the reader parse a relative clause to find out what the
    // second number was. The three now say one sentence in three languages.
    'week_close_goal' => ':done of :goal, your weekly aim',
    'week_close_note_label' => 'A line about the week',
    'week_close_note_placeholder' => 'Anything worth remembering.',
    'week_close_confirm' => 'Close the week',
    'week_close_empty' => 'Nothing written down for this week. It is still yours to close.',
    // ⚠️ SERVER-BUILT, WHERE THE DAY'S TWIN IS THE BROWSER'S. `day_close_closed_at`
    // takes a clock face, and `HH:MM` can be cut out of a timestamp with a regex
    // in any language; a WEEK is closed on a DAY, and a date formatted in the
    // browser is a date formatted in whatever locale the browser felt like. So
    // the stamp arrives already written, through `translatedFormat()`, and this
    // key lives at the top level rather than in the `js` block.
    'week_close_closed_at' => 'Closed on :when.',
    'week_close_nudge' => 'The working week is over and it is not closed yet.',
    // The second way into the closing drawer - the one pointed at LAST week,
    // offered all through this week while last week is unclosed.
    //
    // ⚠️ IT NAMES THE WEEK IT WOULD CLOSE, and that is the whole reason it is a
    // key of its own rather than `week_close_button` drawn twice: two buttons
    // both reading "Close the week", side by side in one cluster, would be a
    // choice the reader cannot make. The drawer they open is the same window
    // and says which Monday it is about in its own figures.
    'week_close_last_button' => 'Close last week',
    // ⚠️ THE DOT'S WORDS, never seen — `week_close_nudge`'s rule. It states the
    // fact rather than the instruction the button beside it already is.
    'week_close_last_nudge' => 'Last week was never closed.',
    // ⚠️ A FACT, NOT AN INSTRUCTION — `home_today_unclosed`'s rule one level up,
    // and one week of memory. Not "close last week" - that is the planner
    // button this line sends the reader to, and a card is not a control.
    'home_week_unclosed' => 'Last week was never closed',

    // Closing the day - the shutdown ritual, phase S1 of
    // dev-docs/proposals/2026-08-28-tasks-shutdown-ritual-design.md. One
    // refusal so far, and it makes the same bargain the block refusals above
    // do: the controller puts getMessage() straight into a 422's `error` field
    // and the browser draws it in a toast.
    'day_close_err_day' => 'A day to close must be a real date, in Y-m-d form.',
    // ⚠️ NOT AN ERROR, AND THE WORDS SAY SO. Tomorrow being full is a fact
    // about the reader's week; the drawer draws this on the row rather than in
    // a red toast, and the task is left exactly where it was.
    'day_close_err_no_gap' => 'Tomorrow has no free time left for this. Nothing was changed.',
    'day_close_err_planned_already' => 'This one already has all its time set aside. Done or Let go are the honest answers now.',

    // The drawer itself - phase S2. One act at the end of the day: look at what
    // was planned, settle what happened to each piece, close.
    //
    // ⚠️ "CLOSE" AND NOT "FINISH" OR "END". Closing a day is an act somebody
    // performs; finishing one is something the clock does whether or not they
    // were there. The whole feature is the difference.
    'day_close_button' => 'Close the day',
    'day_close_title' => 'Close the day',
    'day_close_lead' => 'What today was for, and what became of it. Nothing here happens on its own.',
    'day_close_done_title' => 'Finished today',
    'day_close_unfinished_title' => 'Planned, still open',
    // ⚠️ WHAT THE QUERY BEHIND IT ACTUALLY MEASURES, and it said something else
    // until T3. This list is "due today, no block, not finished" — it has never
    // asked whether the work was TOUCHED — so "never reached" was a claim the
    // facts could contradict, and did the moment a row beside it said "40m
    // logged". A heading and its own rows must not disagree.
    'day_close_unreached_title' => 'Due today, no time set aside',
    'day_close_note_label' => 'A line about today',
    'day_close_note_placeholder' => 'Anything worth remembering.',
    'day_close_confirm' => 'Close the day',
    // The two sub-headings under "Finished today", and the sentence for a
    // day with nothing to settle. ⚠️ BLADE'S, NOT THE BROWSER'S, like every
    // other piece of fixed chrome in the drawer: they exist before the facts
    // arrive and are only hidden or shown afterwards.
    'day_close_group_planned' => 'With time set aside',
    'day_close_group_offplan' => 'Off plan',
    'day_close_empty' => 'Nothing to settle. The day is yours to close.',
    // The one sentence each kind of row states about itself, built on the
    // server so the browser draws words rather than composing them.
    'day_close_row_today' => ':planned set aside today',
    'day_close_row_left' => ':planned set aside today · :left still to go',
    'day_close_row_estimate' => 'Thought to need :estimate',
    // What the day actually cost - phase T1 of the timer design. A SECOND
    // sentence beside the planned one rather than a rewrite of it: hours set
    // aside are a decision and hours logged are a record, and a drawer that
    // merged the two would be stating a third number nobody measured.
    //
    // ⚠️ IT IS DRAWN ONLY WHERE THERE IS SOMETHING TO SAY. A row with nothing
    // logged gets an empty string, never "0m logged" - see loggedRow(): a
    // nought beside a morning somebody spent would be the drawer scolding them
    // over a stopwatch they never pressed.
    'day_close_row_logged' => ':logged logged',
    // The day's own total. ⚠️ NOT A THIRD `plan_capacity_*` key: those two are
    // the band above the clock, which says what a day is FOR while it is still
    // being planned. This is the only place the module says what an hour cost.
    'day_close_total_logged' => 'Logged :amount',
    // ⚠️ A FACT, NOT AN INSTRUCTION - `home_today_unclosed`'s rule. Closing the
    // day does NOT stop the clock (writing minutes nobody confirmed is the one
    // thing a ledger must never do), so the line says what is true and the stop
    // and discard controls sit beside it.
    'day_close_run_open' => 'A clock is still running on :title',

    // ── The clock where the day is - phase T2 of the timer design ─────────
    //
    // ⚠️ THESE FOUR ARE BLADE'S, and the four in the `js` block are the
    // browser's. The split is not tidiness: every control here is drawn by the
    // server (hidden, and revealed) so it exists on a page whose JavaScript
    // never ran, and the only sentences the browser composes are the two the
    // swap needs - which cannot be server-drawn because the server does not
    // know, when it renders a chip, which OTHER task the reader will still have
    // running by the time they press it.
    //
    // ⚠️ EVERY ONE OF THEM IS A LABEL FOR A GLYPH. ▶, ■ and ✕ say nothing to a
    // screen reader, so each button carries its words in `aria-label` AND in
    // `title` - the module's own pairing on `row_menu`.
    'run_start' => 'Start the clock on this',
    'run_stop' => 'Stop the clock',
    'run_discard' => 'Throw the clock away',
    // ⚠️ THE PRESENCE'S OWN NAME, for the region the running clock is drawn in.
    // Not a heading anybody sees: the line is a title, a clock face and two
    // buttons, and without this a screen reader meets three unrelated fragments
    // in the page's chrome.
    'run_presence_label' => 'The clock you have running',

    // ── The three refusals a stop can meet, in words ──────────────────────
    //
    // ⚠️ ALL THREE ARE THE SERVER'S, not the browser's, because all three are
    // answers to a request rather than sentences a script composes. The `js`
    // block below holds only what the swap question needs, which the server
    // genuinely cannot write.
    //
    // ⚠️ THE STALE TAB. Nothing is written and the clock is left running, so
    // the sentence says both — a refusal that only said "no" would read as the
    // afternoon having been lost.
    'run_stop_moved' => 'That is not the clock that is running now. Nothing was written and the clock is still going — reload the page and try again.',
    // ⚠️ AND THIS ONE NAMES THE WAY OUT, which is the whole reason it exists.
    // A run on a task somebody has since binned has nowhere honest to land, so
    // stopping it can only ever fail; without the second sentence the reader is
    // left pressing a button that will never work, with a full clock and no
    // idea that throwing it away is allowed.
    'run_stop_task_gone' => 'That task has been deleted, so there is nowhere for these minutes to land. Throw the clock away instead.',
    // ⚠️ ONE SENTENCE FOR THREE CASES — somebody else's block, a block that was
    // never there, and a block about different work. Telling them apart would
    // tell a caller which ids exist, which is the rule the 404 itself keeps.
    'run_stop_block_unknown' => 'That planned hour is not one of yours, or is not the work this clock was on. Nothing was written and the clock is still going.',

    // ── The two refusals a pause or a resume can meet ──────────────────────
    //
    // ⚠️ NO THIRD SENTENCE FOR "NO TIMER RUNNING" — a pause or a resume with no
    // open clock at all meets `run_stop`'s own neighbour, `noTimerRunning()`,
    // which is untranslated because it predates this rule. These two are new
    // code and are translated, same as `run_stop_moved` above.
    'run_pause_already_paused' => 'This clock is already paused.',
    'run_resume_not_paused' => 'This clock is not paused.',

    // The two nudges - phase S3.
    //
    // ⚠️ THE FIRST ONE IS THE DOT'S WORDS AND IS NEVER SEEN, in the sense that
    // it is `uk-hidden-visually` inside the Close-the-day button. A dot drawn by
    // a CSS pseudo-element says nothing at all to a screen reader, so the reason
    // it is there is written out and read as part of the button's own name.
    'day_close_nudge' => 'The working day is over and this one is not closed yet.',
    // ⚠️ AND THE SECOND STATES A FACT RATHER THAN ISSUING AN INSTRUCTION. Not
    // "close yesterday" (which nothing can do - the drawer is today's) and not
    // "you forgot": one day of memory, said once, in the reader's own past
    // tense.
    'home_today_unclosed' => 'Yesterday was never closed',

    // The planner - /tasks/plan, phase 5 of the time-blocks design. What is
    // waiting on the left, one day's clock on the right, and dragging between
    // them sets aside TIME rather than moving a deadline.
    //
    // ⚠️ THE WORDS AVOID "BLOCK" AS A VERB HERE. The page is about hours, not
    // about the object — "set aside time" is what somebody planning a morning
    // would say, and it stays true in Italian and Spanish, where the noun is
    // "fascia" and "franja" and the bare word for block is spent on
    // dependency-and-status vocabulary.
    'plan_title' => 'Plan my day',
    'plan_lead' => 'Set aside time for what is waiting. Deadlines stay where they are.',
    'plan_backlog' => 'Waiting',
    // ── Reaching a day that is not in this week.
    // ⚠️ THE TWO ARROWS AND "Today" WERE THE ONLY WAYS TO MOVE, and the strip
    // below reaches the seven days of this week — so anything else was
    // twenty-one presses of a chevron or typing `?day=` into the address bar.
    'plan_jump' => 'Go to a day',
    'plan_jump_go' => 'Go',
    'plan_group_all' => 'All tasks',
    'plan_group_overdue' => 'Overdue',
    'plan_group_today' => 'Due today',
    // ⚠️ "Next 7 days" AND NOT "This week", WHICH IS THE TRUER WORD AS WELL AS
    // THE UNAMBIGUOUS ONE. PlannerBacklog::HORIZON_DAYS is a ROLLING seven days
    // from today — a Friday reader whose pile emptied at the weekend would be
    // told there is nothing coming — while the strip directly above this tab is
    // a calendar week. Two different questions were wearing the same word, and
    // the head's bookend button was wearing it a third time.
    'plan_group_week' => 'Next 7 days',
    'plan_group_undated' => 'No date',
    'plan_group_empty' => 'Nothing in this pile.',
    // ── Narrowing the piles.
    // ⚠️ THE PILES ARE UNBOUNDED. PlannerBacklog takes MyTaskQuery's whole plate
    // and caps nothing — rightly, since a planner that hid work would be lying
    // about the plate — so two hundred overdue tasks meet an unsearchable scroll
    // inside a sticky column about 690px tall. Every other list in this module
    // has a way to narrow it; this one had four tabs and nothing else.
    'plan_filter_label' => 'Narrow what is waiting',
    // ⚠️ IT SAYS BOTH THINGS IT SEARCHES. "Everything waiting on the newsletter
    // space" is the question somebody with two hundred rows is asking, and the
    // space name is already drawn on every row.
    'plan_filter_placeholder' => 'Task or space…',
    'plan_filter_clear' => 'Show everything again',
    // ⚠️ THE PILE'S OTHER EMPTY SENTENCE, AND IT IS THE SERVER'S. It is drawn
    // hidden in every pile that has rows and only ever revealed — planner.js's
    // job (it filled nothing in and built nothing, the `[data-plan-said]`
    // bargain this page already makes twice) before that file was deleted
    // (`1bffc8a2`); `PlanBacklog.tsx` reads this key now, off the
    // same bargain ported in `planRow.ts`. `plan_group_empty` is about a pile
    // that was drawn empty; this one is about rows that are here and hidden.
    // Two absences, two sentences, and only one of them is ever true at a
    // time.
    'plan_filter_none' => 'Nothing here matches.',
    // The day strip's own name, for anything reading the page aloud. ⚠️ NOT
    // "This week" either: it is the third thing on this screen that was called
    // that, and a screen reader announcing a navigation, a tab and a button by
    // one phrase is the collision at its worst.
    'plan_week_nav' => 'Days of this week',
    // The strip opens on today and what is left of the week; this is the way
    // back to the whole of it. ⚠️ ONE LABEL FOR BOTH STATES — it names a MODE,
    // and `aria-pressed` plus the lit border say whether it is on. The all-day
    // cap's two words are a different case: "+2 more" and "Show fewer" are two
    // sentences about two states, not one mode with a name.
    'plan_week_full' => 'Full week',
    // ── The head's overflow menu.
    // ⚠️ IT EXISTS BECAUSE THAT BAND COULD CARRY EIGHT CONTROLS. On a Friday
    // whose last week was never closed the cluster drew the AI offer, "Full
    // week", "Close the day", the week's three buttons and both zoom steppers,
    // and wrapped onto a second row from 1024px down. What stays out here is
    // what an ordinary day reaches for; the week-sized acts and the view toggle
    // are in here.
    'plan_more' => 'More',
    // ⚠️ THE GROUP'S OWN DOT, IN WORDS. A nudge that disappeared into a closed
    // menu would be a nudge that stopped working, so the ⋯ wears the mark when
    // anything inside it does — and a mark drawn by a CSS pseudo-element says
    // nothing at all to a screen reader. Each row keeps its own sentence once
    // the menu is open; this is the one that says the menu is worth opening.
    'plan_more_nudge' => 'Something in this menu is waiting.',
    // Two captions, not two headings — the `tasks-picker-caption` idiom the
    // list view's column menu already uses. ⚠️ "Week" AND NOT "This week":
    // three controls on this page shared that phrase and the whole point of the
    // renaming beside it was to stop them.
    'plan_more_week' => 'Week',
    'plan_more_view' => 'View',
    // ⚠️ IT SAYS THE DEADLINE DOES NOT MOVE, because that is the one thing a
    // reader who knows this module's calendar would assume it does.
    'plan_drag_hint' => 'Drag a row onto the clock to set aside time for it. The deadline does not move.',
    // ⚠️ `plan_grip` STOOD HERE AND IS GONE WITH THE GRIP IT LABELLED. The
    // whole row is the drag surface now and the ⋯ is the keyboard way in, so
    // the sentence that had to explain that Enter meant something and a click
    // meant nothing has nothing left to explain. The ⋯ says `row_menu`, as
    // every other one in the module does, and its menu row is
    // `plan_menu_next_slot` in the `js` block below.
    // The all-day band's cap, on the planner alone — phase P. Two all-day
    // MEETINGS are drawn and the rest wait behind this. ⚠️ ITS OWN KEY, not
    // `home_today_plan_more` reused: that one is the Today card's overflow LINK
    // to this page, and a word shared between a link that leaves and a toggle
    // that opens in place is one act under two behaviours.
    'plan_allday_more' => '+:count more|+:count more',
    'plan_allday_less' => 'Show fewer',
    'plan_planned_of' => ':planned of :estimate planned',
    'plan_planned_only' => ':planned planned',
    // ⚠️ WHICH DAY THE HOURS ARE ON, when they are not on the day being drawn.
    // The two sentences above count the plan that still STANDS — every block
    // from the day on screen forward — so a row can truthfully read "1h 30m of
    // 1h 30m planned" above an empty clock. This is what stops that being a
    // riddle. It is the accessible name of a link to that day, so it is a whole
    // sentence and not the date fragment the eye reads.
    'plan_planned_elsewhere' => 'Time set aside on :day',
    // ⚠️ THE ROW MENU'S REFUSAL, and it names what is still open rather than
    // only what is closed. `/tasks/plan/slot` looks for a hole and finds none;
    // planning ON TOP of something is legal in this module and the clock is
    // right there, so the sentence points at the gesture that still works
    // instead of leaving the reader with a dead menu row.
    'plan_slot_none' => 'No free stretch left on this day. Drag the row onto the clock to plan over something.',
    // ── "Plan at a time…" — the keyboard's own way to choose WHEN.
    // ⚠️ THE OTHER THREE WAYS ALL NEED A POINTER: the drag by definition, the
    // clock's empty-hour composer opens on a press, and "Plan the next free
    // slot" books where the server found room and asks nothing. A reader on a
    // keyboard could set time aside and could not say when, on a screen whose
    // whole subject is when.
    'plan_at_go' => 'Set this time aside',
    // The header's three numbers. ⚠️ THE FREE ONE IS PHRASED AGAINST THE
    // FRAME'S END and drawn on today alone — see App\Services\Tasks\PlannerWeek:
    // "free today" against an 08-20 frame overstates a part-timer's day, and
    // one overstated number costs the other two their credibility.
    'plan_capacity_planned' => 'Planned :amount',
    'plan_capacity_meetings' => 'Meetings :amount',
    'plan_capacity_free' => 'Free before :until ~:amount',
    // ⚠️ THE SAME FIGURE FOR A DAY THAT HAS NOT STARTED, and a different
    // sentence because a different thing is true of it. "Free before 20:00" is
    // about the hours that are LEFT, which on Thursday seen from Tuesday is the
    // whole of it — so that day names both ends of the window instead, and the
    // number is what the window HOLDS once the meetings and blocks already in
    // it are taken out. Drawing nothing at all, which is what this page used to
    // do, left planning tomorrow — the act the screen exists for — with no
    // sense of how much room tomorrow has.
    'plan_capacity_free_window' => 'Free ~:amount of :from–:until',
    // ⚠️ THE OVER-COMMIT MARK'S WORDS, and they are the mark's whole content
    // for anybody who cannot see a glyph. Measured against the MERGED claims on
    // the day rather than against `planned + meetings`, so an hour deliberately
    // planned inside a call does not trip it — see PlannerWeek::claimedMinutes().
    'plan_capacity_over' => 'More is set aside than this day holds.',

    // Subscribed calendars - the .ics addresses staff paste, as opposed to the
    // Google accounts they connect. Third direction on the same tab.
    // ⚠️ THE ADDRESS IS A CREDENTIAL. Nothing here may print it back, and the
    // refusal messages below name the RULE that was broken rather than quoting
    // what was pasted.
    'calendar_subscriptions' => 'Subscribed calendars',
    'sub_intro' => 'Paste the published address of any calendar and its events are drawn on My Tasks. Works with iCloud, Outlook, Fastmail, Google and anything else that publishes an iCalendar address. Read-only, and nothing is sent back.',
    'sub_security_note' => 'Treat one of these addresses like a password: whoever holds it can read that calendar without signing in. It is stored encrypted and is never shown again in full.',
    'sub_where_to_find' => 'In iCloud: share the calendar publicly and copy the link. In Google: Settings for my calendars, Integrate calendar, Secret address in iCal format. In Outlook: Settings, Shared calendars, Publish a calendar, ICS.',
    'sub_url_label' => 'Calendar address',
    'sub_url_hint' => 'Starts with https:// or webcal:// and usually ends in .ics',
    'sub_name_label' => 'Name',
    'sub_name_hint' => 'What it is called on your calendar. Left empty, the address gives it one.',
    'sub_colour_label' => 'Colour',
    'sub_add' => 'Subscribe',
    'sub_new' => 'Subscribe to a calendar',
    'sub_none' => 'No subscribed calendars yet. Paste an address and it appears beside your deadlines.',
    'sub_shown' => 'Draw it on My Tasks',
    'sub_shown_hint' => 'Off, its events are removed straight away and it stops being fetched.',
    'sub_refresh' => 'Refresh now',
    'sub_delete' => 'Remove',
    'sub_delete_confirm' => 'Remove this calendar? Its events disappear from your calendar here. Nothing at the far end is touched.',
    'sub_last_synced' => 'Last fetched :when',
    'sub_never_synced' => 'Not fetched yet',
    'sub_auto_note' => 'Subscribed calendars refresh on their own every fifteen minutes.',
    'sub_added' => 'Subscribed. :count events are cached.',
    'sub_saved' => 'Calendar saved',
    'sub_deleted' => 'Calendar removed',
    'sub_refreshed' => 'Refreshed. :count events are cached.',
    'sub_unchanged' => 'That calendar has not changed since the last fetch.',
    'sub_refresh_throttled' => 'Just fetched. Try again in a minute.',
    'sub_duplicate' => 'You are already subscribed to that address.',
    'sub_limit_reached' => 'You have the most calendars one account may hold (:max). Remove one to add another.',
    'sub_unreadable' => 'This address can no longer be read here. Paste it again to restore the calendar.',
    'sub_add_failed' => 'That calendar could not be added.',
    'sub_fetch_failed' => 'That calendar could not be fetched. It may be a passing problem at the other end.',
    'sub_refused_scheme' => 'That address has to start with https:// or webcal://.',
    'sub_refused_credentials' => 'That address carries a username or password in it, which this cannot use.',
    'sub_refused_port' => 'That address names an unusual port, which this cannot fetch.',
    'sub_refused_private' => 'That address points inside a private network, so this server cannot reach it. A calendar on your own machine or NAS has to be published on the internet first.',
    'sub_refused_unresolved' => 'That address does not resolve to anything.',
    'sub_refused_generic' => 'That address cannot be used here.',
    'sub_event' => 'Subscribed calendar event',
    'sub_event_untitled' => '(Busy)',

    // The badges card on the module\'s front page.
    // ⚠️ `home_badges` IS LOAD-BEARING. The bar at the foot of the front page
    // draws a restore chip per put-away card as `__('app.home_' . $card)`,
    // so a card whose name has no `home_<name>` key here restores as the
    // literal string "app.home_badges".
    'home_badges' => 'Your streak',
    'home_badges_none' => 'Finish a task and your streak starts here.',
    'home_badges_today' => ':done of :goal tasks done today',
    'home_badges_week' => ':done of :goal tasks done this week',
    'home_streak_days' => '{0} No streak yet|{1} 1-day streak|[2,*] :count-day streak',
    'home_badges_more' => 'All stats',

    // Usage — the instance's own use of the module, one screen under Settings.
    // ⚠️ SUPERADMIN-ONLY, and the one screen here that counts across spaces its
    // reader cannot open. Every string below names a number or a person; none
    // of them can carry a space name or a task title, and none of them should
    // start to.
    'usage' => 'Usage',
    'usage_dateline' => 'Every space in one workspace, counted — superadmins only',

    // AI spend by workspace — superadmins only, read across every tenant.
    'ai_usage' => 'AI spend',
    'ai_usage_dateline' => 'What AI assist is costing, workspace by workspace — superadmins only',
    'ai_usage_note' => 'The figures above are the whole product; the table below is what you have filtered it to, spending or not. Amounts are what Anthropic bills for the calls made; no prompt, task or person is recorded.',
    'ai_usage_product_heading' => 'The whole product',
    'ai_usage_heading' => 'By workspace',
    'ai_usage_month' => 'This month',
    'ai_usage_all_time' => 'All time',
    'ai_usage_calls' => 'Calls this month',
    'ai_usage_workspaces_active' => 'Workspaces using it this month',
    'ai_usage_col_workspace' => 'Workspace',
    'ai_usage_col_plan' => 'Plan',
    'ai_usage_col_calls' => 'Calls',
    'ai_usage_col_tokens_in' => 'Tokens in',
    'ai_usage_col_tokens_out' => 'Tokens out',
    'ai_usage_col_month' => 'This month',
    'ai_usage_col_all_time' => 'All time',
    'ai_usage_col_last_used' => 'Last used',
    'ai_usage_never' => 'Never',
    'ai_usage_empty' => 'No workspaces yet.',
    'usage_privacy_note' => 'Numbers, plus the names of the ten heaviest files. Everything else about the private spaces you cannot open stays closed: no space names, no task titles, no way in.',
    'usage_spaces_heading' => 'Spaces',
    'usage_work_heading' => 'Work',
    'usage_files_heading' => 'Files',
    'usage_people_heading' => 'People',
    'system_log_purge' => 'Empty this log',
    'system_log_purge_body' => 'Every entry in :file goes. New entries keep arriving in it as usual.',
    'system_log_purge_note' => 'There is no undo. The usual reason to do this is that something got written here that should not have been, and a copy kept to undo from is that thing kept.',
    'system_log_emptied' => ':file is empty.',
    'system_log_unknown_file' => 'No log file by that name. Nothing was emptied.',
    'system_log_empty_failed' => 'That log could not be opened for writing. Nothing was emptied.',
    'system_log_show_detail' => 'Show detail',
    'system_log_hide_detail' => 'Hide detail',
    // System › Audit — what a superadmin did, and to whom. The `details` keys
    // beside each entry are the product's own words and are deliberately not
    // translated; see the view.
    'system_audit_count' => '{0} nothing recorded yet|{1} one entry|[2,*] :count entries',
    'system_audit_intro' => 'Every act a superadmin has taken in this section, newest first. Nothing here can be edited or removed, which is the point of it.',
    'system_audit_filter' => 'Act',
    'system_audit_filter_all' => 'Everything',
    'system_audit_newest' => 'Back to the newest',
    'system_audit_older' => 'Show earlier entries',
    'system_audit_none' => 'Nothing recorded.',
    'system_audit_console' => 'From the console',
    'system_audit_col_when' => 'When',
    'system_audit_col_who' => 'Who',
    'system_audit_col_act' => 'Act',
    'system_audit_col_subject' => 'Subject',
    'system_audit_col_details' => 'Details',
    'system_audit_subject_user' => 'Account',
    'system_audit_subject_space' => 'Space',
    'system_audit_subject_workspace' => 'Workspace',
    'system_audit_subject_product' => 'Product',
    'system_audit_action_user_suspend' => 'Suspended an account',
    'system_audit_action_user_restore' => 'Let an account back in',
    'system_audit_action_user_erase' => 'Erased an account',
    'system_audit_action_superadmin_grant' => 'Made somebody a superadmin',
    'system_audit_action_superadmin_revoke' => 'Took a superadmin flag away',
    'system_audit_action_space_trash' => 'Binned an orphaned space',
    'system_audit_action_workspace_schedule' => 'Set a workspace to be wound up',
    'system_audit_action_workspace_cancel' => 'Called off a wind-up',
    'system_audit_action_waiver_grant' => 'Granted a not-for-profit waiver',
    'system_audit_action_waiver_refuse' => 'Refused a not-for-profit waiver',
    'system_audit_action_waiver_proof' => 'Opened an applicant\'s proof',
    'system_audit_action_log_purge' => 'Emptied a log file',
    'system_audit_action_mailbox_save' => 'Changed the mailbox settings',

    // System › Bugs — reports from signed-in people.
    'system_bugs_intro' => 'Every bug report and feature suggestion a signed-in person has sent, newest first. Open ones are waiting to be read and closed; archived ones are hidden unless you ask for them.',
    'system_bugs_filter' => 'Status',
    'system_bugs_filter_all' => 'All but archived',
    'system_bugs_status_open' => 'Open',
    'system_bugs_status_resolved' => 'Resolved',
    'system_bugs_open_count' => '{0} none open|{1} one open|[2,*] :count open',
    'system_bugs_none' => 'No reports match.',
    'system_bugs_col_title' => 'Title',
    'system_bugs_col_severity' => 'Severity',
    'system_bugs_col_status' => 'Status',
    'system_bugs_col_reporter' => 'Reporter',
    'system_bugs_col_workspace' => 'Workspace',
    'system_bugs_col_when' => 'When',
    'system_bugs_back' => 'Back to the list',
    'system_bugs_resolve' => 'Mark as resolved',
    'system_bugs_resolved' => 'Resolved',
    'system_bugs_resolved_flash' => 'Report marked as resolved.',
    'system_bugs_field_description' => 'Description',
    'system_bugs_field_context' => 'Context',
    'system_bugs_field_attachments' => 'Attachments',
    'system_bugs_attachments_none' => 'No attachments.',
    'system_bugs_field_page_url' => 'Page',
    'system_bugs_field_page_title' => 'Page title',
    'system_bugs_field_route' => 'Route',
    'system_bugs_field_viewport' => 'Viewport',
    'system_bugs_field_user_agent' => 'Browser',
    'system_bugs_field_locale' => 'Locale',
    'system_bugs_field_ip' => 'IP address',
    'system_bugs_download' => 'Download',
    'system_bugs_field_email' => 'Email',
    'system_bugs_status_archived' => 'Archived',
    'system_bugs_kind_filter' => 'Type',
    'system_bugs_kind_all' => 'Bugs and ideas',
    'system_bugs_kind_bug' => 'Bug',
    'system_bugs_kind_feature' => 'Idea',
    'system_bugs_col_kind' => 'Type',
    'system_bugs_archive' => 'Archive',
    'system_bugs_archived_flash' => 'Archived.',
    'system_bugs_delete' => 'Delete',
    'system_bugs_delete_body' => 'This deletes the report and its attachments for good. It cannot be undone.',
    'system_bugs_deleted_flash' => 'Deleted.',
    'system_bugs_cancel' => 'Cancel',
    'system_audit_action_bug_archive' => 'Archived a bug report or idea',
    'system_audit_action_bug_delete' => 'Deleted a bug report or idea',

    'system_overview' => 'Overview',
    'system_overview_hint' => 'What is running, what is stuck, and what is waiting for you.',
    'system_overview_health' => 'Running',
    'system_overview_attention' => 'Needs you',
    'system_overview_all_clear' => 'Nothing needs you right now.',
    'system_overview_scheduler' => 'Scheduler',
    'system_overview_queue' => 'Queue',
    'system_overview_push' => 'Push notifications',
    'system_overview_ssr' => 'Server rendering',
    'system_overview_waiting' => 'Waiting on a decision',
    'system_overview_ok' => 'Running',
    'system_overview_late' => '{1} one run late|[2,*] :count runs late',
    'system_overview_quiet' => 'Quiet',
    'system_overview_stale' => 'No worker',
    'system_overview_failed' => '{0} none failed|{1} one failed|[2,*] :count failed',
    'system_overview_off' => 'Not configured',
    'system_overview_ssr_off' => 'Off',
    'system_overview_ssr_unasked' => 'Not asked',
    'system_overview_ssr_up' => 'Answering',
    'system_overview_ssr_down' => 'Not answering',
    'system_overview_none' => 'None',
    'system_overview_alert_late' => '{1} A scheduled command has not run when it should have.|[2,*] :count scheduled commands have not run when they should have.',
    'system_overview_alert_stale' => 'Nothing has come off the queue for :minutes minutes. The worker may not be running.',
    'system_overview_alert_failed' => '{1} A job failed and is waiting to be retried or forgotten.|[2,*] :count jobs failed and are waiting to be retried or forgotten.',
    'system_overview_alert_push' => 'No push credentials are configured, so every notification is reported as sent and delivered to nobody.',
    'system_overview_alert_ssr' => 'Server rendering is switched on and is not answering.',
    'system_overview_alert_waivers' => '{1} A not-for-profit waiver is waiting to be decided.|[2,*] :count not-for-profit waivers are waiting to be decided.',
    'system_overview_alert_bugs' => '{1} An open bug report is waiting to be read.|[2,*] :count open bug reports are waiting to be read.',
    'system_overview_alert_spaces' => '{1} A space was left behind by an erasure.|[2,*] :count spaces were left behind by an erasure.',
    'system_overview_alert_workspaces' => '{1} A workspace has nobody left to administer it.|[2,*] :count workspaces have nobody left to administer them.',
    'system_audit_action_user_2fa_reset' => 'Cleared an account\'s second factor',
    'system_audit_action_user_passkeys_clear' => 'Removed an account\'s passkeys',
    'system_audit_action_user_sessions_revoke' => 'Ended an account\'s sessions',
    'system_audit_action_user_password_reset' => 'Sent an account a password reset link',
    // System › Users › one account, and System › Workspaces › one workspace.
    // The two detail pages: what the lists could not answer without a shell.
    'system_detail_capped' => 'Only the first :count are shown.',
    // The pager under every list in the system section. See
    // App\Services\System\Pager for why these page and the picker does not.
    'system_pager_showing' => 'Showing :first–:last of :matched',
    'system_pager_previous' => 'Previous',
    'system_pager_next' => 'Next',
    'system_user_back' => 'All accounts',
    'system_user_identity' => 'Who they are',
    'system_user_verified' => 'Address verified',
    'system_user_username' => 'Username',
    'system_user_timezone' => 'Their time zone',
    'system_user_locale' => 'Their language',
    'system_user_default' => 'Not set',
    'system_user_workspaces' => 'Workspaces',
    'system_user_no_workspaces' => 'In no workspace at all. They can still sign in, and the product is empty for them — which is what an account whose only workspace was deleted looks like.',
    'system_user_role' => 'Role',
    'system_user_joined' => 'Joined',
    'system_user_suspended_here' => 'Suspended here',
    'system_user_workspace_closing' => 'Winding up',
    'system_user_teams' => 'Teams',
    'system_user_no_teams' => 'On no team. A workspace membership grants settings and billing; what somebody may open on a space comes from a team or from the space itself.',
    'system_user_team_archived' => 'archived',
    'system_user_signin' => 'How they get in',
    'system_user_signin_note' => 'What they can sign in with, never the credential itself.',
    'system_user_password' => 'Password set',
    'system_user_totp' => 'Authenticator app',
    'system_user_email_codes' => 'Codes by email',
    'system_user_recovery_codes' => 'Recovery codes left',
    'system_user_passkeys' => 'Passkeys',
    'system_user_sessions' => 'Signed-in sessions',
    // ⚠️ SESSION_DRIVER=redis KEYS BY SESSION ID, WITH NO PER-USER INDEX — see
    // App\Services\System\AccountRecord. The count is genuinely unavailable,
    // not merely uncomputed, so this replaces a number rather than sitting
    // beside one.
    'system_user_sessions_not_tracked' => 'Not tracked with this session driver',
    'system_user_identities' => 'Linked accounts',
    'system_user_devices' => 'Browsers they have signed in from',
    'system_user_device' => 'Browser',
    'system_user_device_unknown' => 'Not recognised',
    'system_user_trusted' => 'Skips the second factor until',
    'system_user_apps' => 'Apps they are signed in on',
    'system_user_no_apps' => 'Not signed in on the desktop or mobile app.',
    'system_apps_desktop' => 'Desktop app',
    'system_apps_mobile' => 'Mobile app',
    'system_apps_intro' => 'Every device signed in to the app, and the build it last reported. Signing out removes the device; an app installed but never signed in is not counted.',
    'system_apps_installs' => 'Installs',
    'system_apps_count' => ':count install|:count installs',
    'system_apps_active_week' => 'Active in 7 days',
    'system_apps_active_month' => 'Active in 30 days',
    'system_apps_versions' => 'Versions',
    'system_apps_col_app' => 'App',
    'system_apps_col_version' => 'Version',
    'system_apps_col_device' => 'Device',
    'system_apps_col_person' => 'Person',
    'system_apps_col_signed_in' => 'Signed in',
    'system_apps_col_last_seen' => 'Last access',
    'system_apps_none' => 'No devices yet.',
    'system_apps_update' => 'update of :date',
    'system_apps_app_desktop' => 'Desktop',
    'system_apps_app_ios' => 'iOS',
    'system_apps_app_android' => 'Android',
    'system_user_invitations' => 'Invitations they minted',
    'system_user_invitations_minted' => 'Minted',
    'system_user_invitations_accepted' => 'Accepted',
    'system_user_invitations_unspent' => 'Still usable',
    'system_user_footprint' => 'What deleting them would do',
    'system_user_footprint_none' => 'Nothing of theirs is anywhere. Deleting the account removes the account.',
    'system_user_footprint_goes' => 'These rows go, in every workspace they are in:',
    'system_user_footprint_stays' => 'And these stay, on purpose:',

    // ⚠️ ONE PHRASE PER `table.column` THE ERASURE PROVES OVER, because the
    // account page used to print the KEYS — `space_links.linked_by` and
    // `field_values.updated_by`, in English, on an Italian screen.
    // `PurgeMapGuardTest` fails the build when a column has no phrase here,
    // in every locale. See SystemUsersController::footprintLabel().
    'system_user_footprint_col_activity_user_id' => 'Activity they caused',
    'system_user_footprint_col_activity_reads_user_id' => 'Where they had read up to',
    'system_user_footprint_col_alert_batches_user_id' => 'Notifications queued for them',
    'system_user_footprint_col_alerts_user_id' => 'Notifications sent to them',
    'system_user_footprint_col_attachments_uploaded_by' => 'Files they uploaded',
    'system_user_footprint_col_board_preferences_user_id' => 'Their board preferences',
    'system_user_footprint_col_calendar_feeds_user_id' => 'Calendar feeds they made',
    'system_user_footprint_col_calendar_preferences_user_id' => 'Their calendar preferences',
    'system_user_footprint_col_calendar_subscriptions_user_id' => 'Calendars they subscribed to',
    'system_user_footprint_col_column_preferences_user_id' => 'Board columns they set up',
    'system_user_footprint_col_comment_reactions_user_id' => 'Reactions they left',
    'system_user_footprint_col_comments_user_id' => 'Comments they wrote',
    'system_user_footprint_col_comments_pinned_by' => 'Comments they pinned',
    'system_user_footprint_col_compose_preferences_user_id' => 'Their new-task preferences',
    'system_user_footprint_col_day_closes_user_id' => 'Days they closed',
    'system_user_footprint_col_day_priorities_user_id' => 'Their top priority for a day',
    'system_user_footprint_col_dependencies_created_by' => 'Dependencies they drew',
    'system_user_footprint_col_digest_log_user_id' => 'Daily digests sent to them',
    'system_user_footprint_col_field_definitions_created_by' => 'Fields they created',
    'system_user_footprint_col_field_values_updated_by' => 'Field values they set',
    'system_user_footprint_col_focus_preferences_user_id' => 'Their focus preferences',
    'system_user_footprint_col_followers_user_id' => 'Tasks they follow',
    'system_user_footprint_col_goal_preferences_user_id' => 'Their goal preferences',
    'system_user_footprint_col_habit_checkins_user_id' => 'Habit days they kept',
    'system_user_footprint_col_habit_preferences_user_id' => 'Their habits tracker settings',
    'system_user_footprint_col_habit_quotes_user_id' => 'Quotes on their habits',
    'system_user_footprint_col_habit_reminder_sends_user_id' => 'Habit reminders sent to them',
    'system_user_footprint_col_habit_reward_entries_user_id' => 'Their habit reward ledger',
    'system_user_footprint_col_habits_user_id' => 'Habits they track',
    'system_user_footprint_col_google_accounts_user_id' => 'Google accounts they linked',
    'system_user_footprint_col_apple_grants_user_id' => 'Sign in with Apple tokens',
    'system_user_footprint_col_home_preferences_user_id' => 'Their home preferences',
    'system_user_footprint_col_home_space_cards_user_id' => 'Spaces on their home',
    'system_user_footprint_col_labels_created_by' => 'Labels they created',
    'system_user_footprint_col_mail_messages_user_id' => 'Email they sent in',
    'system_user_footprint_col_mail_tokens_user_id' => 'Their email-to-task address',
    'system_user_footprint_col_mine_label_task_user_id' => 'Their My tasks labels',
    'system_user_footprint_col_mine_links_user_id' => 'Their My tasks placement',
    'system_user_footprint_col_mine_flags_user_id' => 'Their pins and snoozes',
    'system_user_footprint_col_note_folders_created_by' => 'Note folders they created',
    'system_user_footprint_col_notes_created_by' => 'Notes they wrote',
    'system_user_footprint_col_notes_updated_by' => 'Notes they last edited',
    'system_user_footprint_col_preferences_user_id' => 'Their preferences',
    'system_user_footprint_col_published_notes_user_id' => 'Notes they published',
    'system_user_footprint_col_published_spaces_user_id' => 'Spaces they published',
    'system_user_footprint_col_push_devices_user_id' => 'Devices they get push on',
    'system_user_footprint_col_recurrences_created_by' => 'Repeats they set up',
    'system_user_footprint_col_saved_views_user_id' => 'Views saved for them',
    'system_user_footprint_col_saved_views_created_by' => 'Views they created',
    'system_user_footprint_col_sections_created_by' => 'Sections they created',
    'system_user_footprint_col_sections_updated_by' => 'Sections they last edited',
    'system_user_footprint_col_sessions_user_id' => 'Their signed-in sessions',
    'system_user_footprint_col_space_links_linked_by' => 'Tasks they put on a space',
    'system_user_footprint_col_space_members_user_id' => 'Spaces they are on',
    'system_user_footprint_col_space_members_created_by' => 'People they added to a space',
    'system_user_footprint_col_space_pins_user_id' => 'Spaces they pinned',
    'system_user_footprint_col_space_tabs_updated_by' => 'Space tabs they arranged',
    'system_user_footprint_col_space_teams_created_by' => 'Teams they put on a space',
    'system_user_footprint_col_space_templates_created_by' => 'Space templates they saved',
    'system_user_footprint_col_space_templates_updated_by' => 'Space templates they last edited',
    'system_user_footprint_col_spaces_created_by' => 'Spaces they created',
    'system_user_footprint_col_spaces_deleted_by' => 'Spaces they binned',
    'system_user_footprint_col_spaces_demo_user_id' => 'Their demo space',
    'system_user_footprint_col_spaces_owner_user_id' => 'Spaces they own',
    'system_user_footprint_col_spaces_personal_user_id' => 'Their personal space',
    'system_user_footprint_col_spaces_updated_by' => 'Spaces they last edited',
    'system_user_footprint_col_subscription_events_user_id' => 'Events from calendars they subscribed to',
    'system_user_footprint_col_tasks_assigned_to' => 'Tasks assigned to them',
    'system_user_footprint_col_tasks_completed_by' => 'Tasks they completed',
    'system_user_footprint_col_tasks_created_by' => 'Tasks they created',
    'system_user_footprint_col_tasks_deleted_by' => 'Tasks they binned',
    'system_user_footprint_col_notes_deleted_by' => 'Notes they binned',
    'system_user_footprint_col_note_versions_written_by' => 'Note versions they wrote',
    'system_user_footprint_col_note_templates_created_by' => 'Note templates they saved',
    'system_user_footprint_col_note_templates_updated_by' => 'Note templates they last edited',
    'template_cannot_manage' => 'Only the template\'s creator or a workspace admin may change it.',
    'note_templates_too_many' => 'A workspace can keep :count note templates.',
    'system_user_footprint_col_tasks_updated_by' => 'Tasks they last edited',
    'system_user_footprint_col_teams_created_by' => 'Teams they created',
    'system_user_footprint_col_tenants_personal_for_user_id' => 'Their personal workspace',
    'system_user_footprint_col_time_block_recurrences_user_id' => 'Their repeating time blocks',
    'system_user_footprint_col_time_blocks_user_id' => 'Their time blocks',
    'system_user_footprint_col_time_entries_created_by' => 'Time entries they logged',
    'system_user_footprint_col_time_entries_deleted_by' => 'Time entries they binned',
    'system_user_footprint_col_time_entries_updated_by' => 'Time entries they last edited',
    'system_user_footprint_col_time_runs_user_id' => 'Their focus runs',
    'system_user_footprint_col_view_preferences_user_id' => 'Their view preferences',
    'system_user_footprint_col_view_states_user_id' => 'How they had a view set',
    'system_user_footprint_col_week_closes_user_id' => 'Weeks they closed',
    'system_user_footprint_col_week_intentions_user_id' => 'Their intentions for a week',
    'system_user_footprint_col_tenant_users_user_id' => 'Their workspace memberships',
    'system_user_footprint_col_invitations_created_by' => 'Invitations they sent',
    'system_user_footprint_col_invitations_accepted_by' => 'Invitations they accepted',
    'system_user_footprint_col_users_id' => 'Their account itself',
    'system_user_footprint_col_ai_usage_user_id' => 'AI spend they ran up',
    'system_user_footprint_col_time_entries_user_id' => 'Hours they logged',
    'system_user_footprint_col_system_audit_actor_user_id' => 'Audit entries for what they did',
    'system_user_footprint_col_system_audit_subject_user_id' => 'Audit entries about them',
    'system_user_footprint_col_bug_reports_reporter_user_id' => 'Bug reports they filed',
    'system_user_footprint_col_bug_reports_resolved_by_user_id' => 'Bug reports they resolved',
    'system_user_footprint_col_tenant_users_suspended_by' => 'People they suspended',
    'system_user_verbs' => 'What can be done here',
    'system_workspace_back' => 'All workspaces',
    'system_workspace_see_usage' => 'See what is in it',
    'system_workspace_facts' => 'The workspace',
    'system_workspace_owner' => 'Personal workspace of',
    'system_workspace_max_teams' => 'Teams allowed',
    'system_workspace_max_admins' => 'Admins allowed',
    'system_workspace_due' => 'Winding up on',
    'system_workspace_due_chip' => 'Winding up',
    'system_workspace_people' => 'Who is in it',
    'system_workspace_nobody' => 'Nobody is in it. Nobody can wind it up either — every route that would asks to be its admin.',
    'system_workspace_teams' => 'Teams',
    'system_workspace_no_teams' => 'No teams. Nobody in it can reach a space through one.',
    'system_workspace_work' => 'What is in it',
    'system_workspace_ai_month' => 'AI this month',
    'system_workspace_ai_all_time' => 'AI all time',
    'system_workspace_ai_calls' => 'AI calls this month',
    // The count labels on System › Workspaces › one workspace. Keyed by the
    // TABLE, so a table added to WorkspaceRecord::COUNTS lands here by name —
    // and falls back to that name rather than to a missing translation.
    'system_workspace_count_spaces' => 'Spaces',
    'system_workspace_count_spaces_binned' => 'Spaces in the bin',
    'system_workspace_count_tasks' => 'Tasks',
    'system_workspace_count_tasks_binned' => 'Tasks in the bin',
    'system_workspace_count_tasks_open' => 'Tasks still open',
    'system_workspace_count_notes' => 'Notes',
    'system_workspace_count_notes_binned' => 'Notes in the bin',
    'system_workspace_count_attachments' => 'Files',
    'system_workspace_count_files_bytes' => 'What the files weigh',
    'system_workspace_count_time_entries' => 'Hours logged',
    'system_workspace_count_time_entries_binned' => 'Hours in the bin',
    'system_workspace_count_labels' => 'Labels',
    // System › Jobs. The two failures it exists for are both silent: a
    // scheduler that stops writes nothing to the Log, and a queue with no
    // worker raises nothing at all.
    'system_jobs_late_count' => '{0} nothing late|{1} one task late|[2,*] :count tasks late',
    'system_jobs_failed_count' => '{0} no failed jobs|{1} one failed job|[2,*] :count failed jobs',
    'system_jobs_queue' => 'The queue',
    'system_jobs_pending' => 'Waiting',
    'system_jobs_reserved' => 'Being worked on',
    'system_jobs_delayed' => 'Not due yet',
    'system_jobs_oldest' => 'Oldest waiting job',
    'system_jobs_queue_empty' => 'Nothing waiting',
    'system_jobs_queue_quiet' => 'The queue is empty, which says nothing either way about whether a worker is running.',
    'system_jobs_stale' => 'Work has been waiting more than :minutes minutes. That usually means no worker is running.',
    // ⚠️ REDIS ONLY. A job sitting in the ready list carries no push
    // timestamp there — see App\Services\System\QueueHealth — so these two
    // stand in wherever the database driver would otherwise show an age.
    'system_jobs_age_not_tracked' => 'Not tracked on this driver',
    'system_jobs_age_not_tracked_hint' => 'This queue driver does not record when a waiting job arrived, so a growing backlog here would not turn this page red until something falls overdue.',
    'system_jobs_batches' => 'Batches: :running still running, :failed with failures in them.',
    'system_jobs_push' => 'Push transport',
    'system_jobs_push_apns' => 'Apple (APNs)',
    'system_jobs_push_fcm' => 'Android (FCM)',
    'system_jobs_push_sending' => 'Sending',
    'system_jobs_push_logging' => 'Logging only',
    'system_jobs_push_devices' => '{0} no handsets|{1} :count handset|[2,*] :count handsets',
    'system_jobs_push_unreachable' => '{1} :count registered handset cannot be reached: its platform has no credentials configured, so notifications are written to the log and reported as sent.|[2,*] :count registered handsets cannot be reached: their platform has no credentials configured, so notifications are written to the log and reported as sent.',
    'system_jobs_push_none' => 'No push credentials are configured, so every notification is written to the log and reported as sent. Nothing has been paired yet, so nobody is missing one.',
    'system_jobs_ssr' => 'Server rendering',
    'system_jobs_ssr_renderer' => 'Render process',
    'system_jobs_ssr_bundle' => 'Server bundle',
    'system_jobs_ssr_answering' => 'Answering',
    'system_jobs_ssr_silent' => 'Not answering',
    'system_jobs_ssr_off' => 'Switched off',
    'system_jobs_ssr_unasked' => 'Not asked',
    'system_jobs_ssr_bundle_built' => 'Built',
    'system_jobs_ssr_bundle_missing' => 'Missing',
    'system_jobs_ssr_disabled' => 'Server rendering is switched off here. Where the inertia-ssr program exists that is not a setting: the program cannot start, supervisor marks it FATAL, and the sign-in pages are drawn by the browser alone.',
    'system_jobs_ssr_no_bundle' => 'There is no server bundle on disk, so nothing is even asked to render and no failure is logged. The deploy hook builds one; until it has, the sign-in pages paint a blank frame before the browser fills them in.',
    'system_jobs_ssr_down' => 'Nothing is answering on the render port. Signing in still works — the browser draws the pages — but each one is blank until it does, and nothing else on this box reports the process is gone.',
    'system_jobs_ssr_unasked_hint' => 'The configured gateway cannot be asked whether it is healthy, so this card reports what is on disk and no more.',
    'system_jobs_schedule' => 'Scheduled commands',
    'system_jobs_schedule_note' => 'What the scheduler is registered to run, and when each last finished. A task counts as late :minutes minutes after it was due.',
    'system_jobs_col_task' => 'Task',
    'system_jobs_col_when' => 'When',
    'system_jobs_col_last' => 'Last finished',
    'system_jobs_col_outcome' => 'How it went',
    'system_jobs_col_took' => 'Took',
    'system_jobs_col_runs' => 'Runs',
    'system_jobs_never' => 'Never run',
    'system_jobs_late' => 'Late',
    'system_jobs_outcome_ok' => 'Fine',
    'system_jobs_outcome_failed' => 'Threw',
    'system_jobs_outcome_skipped' => 'Skipped — the last run was still going',
    'system_jobs_failing_since' => '{1} failed once|[2,*] failed :count times in a row',
    'system_jobs_no_tasks' => 'Nothing is scheduled.',
    'system_jobs_failed' => 'Jobs the queue gave up on',
    'system_jobs_col_job' => 'Job',
    'system_jobs_col_queue' => 'Queue',
    'system_jobs_col_failed_at' => 'Failed',
    'system_jobs_col_why' => 'Why',
    'system_jobs_retry' => 'Put it back',
    'system_jobs_forget' => 'Forget it',
    'system_jobs_forget_body' => ':job goes, and with it the only record that the work was ever attempted.',
    'system_jobs_forget_note' => 'There is no undo. Put it back on the queue instead if there is any chance it should still run.',
    'system_jobs_no_failures' => 'Nothing has failed.',
    'system_jobs_gone' => 'That job is not there any more. Somebody may have dealt with it already.',
    'system_jobs_retried' => ':job is back on the queue.',
    'system_jobs_forgotten' => ':job is gone.',
    'system_audit_action_job_retry' => 'Put a failed job back on the queue',
    'system_audit_action_job_forget' => 'Forgot a failed job',
    'system_users' => 'Users',
    'system_users_search' => 'Name, address, username or id',
    'system_users_count' => '{0} nobody yet|{1} one account|[2,*] :count accounts',
    'system_users_none' => 'No account matches that.',
    'system_users_col_email' => 'Address',
    'system_users_col_created' => 'Created',
    'system_users_col_last_login' => 'Last sign-in',
    'system_users_col_tier' => 'Tier',
    'system_users_col_state' => 'Access',
    'system_user_last_login_never' => 'Never',
    'system_user_tier_none' => 'None',
    'system_user_state_active' => 'Allowed',
    'system_user_state_suspended' => 'Suspended',
    'system_user_suspend' => 'Suspend',
    'system_user_restore' => 'Let back in',
    'system_user_suspended' => 'They can no longer sign in, anywhere in the product.',
    'system_user_restored' => 'They can sign in again.',

    'system_user_recovery' => 'Getting them back in',
    'system_user_recovery_note' => 'For somebody locked out of their own account. Each of these makes signing in easier, so each one is written to the audit log and the owner is told by email.',
    'system_user_recovery_none' => 'Not on your own account. Use your account settings, which ask you to prove who you are first.',
    'system_user_password_reset' => 'Send a reset link',
    'system_user_password_reset_body' => 'Emails :email a link for setting a new password. Nothing changes until they open it, and what opens it changes the password and nothing else.',
    'system_user_password_reset_note' => 'The link lasts :minutes minutes and works once. It signs nobody out: if somebody else may be in this account, end every session as well. Send it only to somebody you are satisfied owns the account.',
    'system_user_password_reset_too_many' => 'That is a lot of reset links in one hour. Wait :minutes minutes, or ask another superadmin to send the next one.',
    'system_user_password_reset_sent' => 'A reset link is on its way to :email.',
    'system_user_password_reset_inactive' => 'This account is suspended, so a new password would open nothing. Let them back in first.',
    'system_user_password_reset_throttled' => 'A link went out for this account moments ago. Wait a minute, then send another.',
    'system_user_password_reset_failed' => 'The link could not be sent, so nothing has gone out. Check the mailbox settings and try again.',
    'system_user_2fa_clear' => 'Clear second factor',
    'system_user_2fa_clear_body' => 'Removes :name\'s authenticator app, their remaining recovery codes and the browsers they had marked as trusted. They will be asked to set a second factor up again next time they sign in.',
    'system_user_2fa_clear_note' => 'Only once you are satisfied they are who they say they are. Until they set another one up, a password on its own gets them in.',
    'system_user_2fa_cleared' => 'Their second factor is gone. They sign in with a password alone until they set another one up.',
    'system_user_2fa_nothing' => 'They have no second factor to clear.',
    'system_user_passkeys_clear' => 'Remove every passkey',
    'system_user_passkeys_clear_body' => 'Removes every passkey :name has registered. Any device they were signing in with by fingerprint or face stops working, and they fall back to a password.',
    'system_user_passkeys_cleared' => 'Their passkeys are gone.',
    'system_user_passkeys_nothing' => 'They have no passkeys to remove.',
    'system_user_sessions_revoke' => 'End every session',
    'system_user_sessions_revoke_body' => 'Signs :name out of every browser, everywhere. They sign in again with what they already have; nothing about the account changes.',
    'system_user_sessions_revoked' => 'Every session has ended.',
    'system_user_sessions_nothing' => 'They have no sessions to end.',
    'system_user_superadmin_grant' => 'Make superadmin',
    'system_user_superadmin_grant_body' => ':name will be able to see every workspace in the product, suspend anybody and erase any account. There is no smaller version of this.',
    'system_user_superadmin_grant_confirm' => 'Type :email to confirm',
    'system_user_superadmin_revoke' => 'Take superadmin away',
    'system_user_superadmin_revoke_body' => ':name loses this section entirely. Everything else about the account stays as it is.',
    'system_user_superadmin_granted' => 'They are a superadmin.',
    'system_user_superadmin_revoked' => 'They are no longer a superadmin.',
    'system_user_superadmin_last' => 'The last superadmin cannot be stood down — the product would have nobody left to appoint another.',
    'system_user_recovery_unknown' => 'That is not something this page can do.',
    'system_recovery_mail_subject' => 'Your :app sign-in has been changed',
    'system_recovery_mail_greeting' => 'Hello,',
    'system_recovery_mail_2fa' => 'Somebody at :app cleared the second factor on your account, at your request or in answer to a support ticket. Your authenticator app, your recovery codes and your trusted browsers no longer work.',
    'system_recovery_mail_passkeys' => 'Somebody at :app removed the passkeys from your account, at your request or in answer to a support ticket. The devices you signed in with by fingerprint or face no longer work.',
    'system_recovery_mail_sessions' => 'Somebody at :app signed your account out everywhere, at your request or in answer to a support ticket. Signing in again is all that is needed.',
    'system_recovery_mail_warn' => 'If you did not ask for this, reply to this message straight away and change your password.',
    'system_user_delete' => 'Delete account',
    'system_user_delete_body' => 'Everything :name has made goes, in every workspace they are in. There is no undo and no grace period.',
    'system_user_delete_note' => 'Work they merely signed — a task they completed, a comment they wrote — stays, with their name taken off it.',
    'system_user_delete_confirm' => 'Type :email to confirm',
    'system_user_delete_mismatch' => 'That is not their address. Nothing was deleted.',
    'system_user_deleted' => 'That account is gone, in every workspace it was in.',
    'system_user_not_yourself' => 'Not your own account. Ask another superadmin.',
    'system_user_unknown' => 'No account has that id.',
    'system_user_deleted_with_workspaces' => '{1} That account is gone, and one workspace it was the only member of went with it.|[2,*] That account is gone, and :count workspaces it was the only member of went with it.',
    'system_user_last_admin' => 'They are the only admin of :names. Make somebody else an admin there first.',
    'usage_product_heading' => 'The whole product',
    'usage_product_workspaces' => 'Workspaces',
    'usage_product_people' => 'People',
    'usage_product_spaces' => 'Spaces',
    'usage_product_tasks' => 'Tasks',
    'usage_product_tasks_open' => 'Open tasks',
    'usage_product_files' => 'Files',
    'usage_product_disk' => 'On disk',
    'usage_product_biggest' => 'The :count busiest workspaces',
    'usage_total_spaces' => 'Spaces',
    'usage_total_spaces_private' => 'Private',
    'usage_total_spaces_team' => 'Team',
    'usage_total_spaces_module' => 'Open to everyone',
    'usage_total_spaces_personal' => 'Personal',
    'usage_total_spaces_archived' => 'Archived',
    'usage_total_teams' => 'Teams',
    'usage_total_teams_archived' => 'Archived teams',
    'usage_total_tasks' => 'Tasks',
    'usage_total_tasks_open' => 'Open',
    'usage_total_tasks_completed' => 'Completed',
    'usage_total_tasks_overdue' => 'Overdue',
    'usage_total_tasks_unassigned' => 'Open, nobody assigned',
    'usage_total_comments' => 'Comments',
    'usage_total_notes' => 'Notes',
    'usage_total_files' => 'Files',
    'usage_total_files_size' => 'Stored on disk',
    'usage_total_files_unattributed' => 'Files with no uploader left',
    'usage_total_files_unattributed_size' => 'Weight nobody is left to answer for',
    'usage_total_people_module' => 'Have access',
    'usage_total_people_active' => 'Have used it',
    'usage_members_note' => 'The space columns count private and team spaces somebody is named on, directly or through a team. A space open to everyone in the workspace belongs to nobody in particular and is counted only above.',
    'usage_col_person' => 'Person',
    'usage_col_spaces_created' => 'Created',
    'usage_col_spaces_member' => 'Named on',
    'usage_col_spaces_via_teams' => 'Via a team',
    'usage_col_spaces_reachable' => 'Member of',
    'usage_col_tasks_created' => 'Tasks made',
    'usage_col_tasks_assigned_open' => 'Assigned, open',
    'usage_col_tasks_assigned_overdue' => 'Overdue',
    'usage_col_tasks_completed' => 'Completed',
    'usage_col_comments' => 'Comments',
    'usage_col_notes' => 'Notes',
    'usage_col_files' => 'Files',
    'usage_col_files_bytes' => 'File weight',
    'usage_heaviest_heading' => 'The ten heaviest',
    'usage_heaviest_note' => 'Named so they can be found, and named only. Which space or task each one is on is not said, and nothing here opens.',
    'usage_heaviest_col_file' => 'File',
    'usage_heaviest_col_size' => 'Size',
    'usage_heaviest_col_uploader' => 'Uploaded by',
    'usage_heaviest_col_when' => 'Uploaded',
    'usage_heaviest_empty' => 'Nothing has been attached to anything yet.',
    'usage_heaviest_no_date' => 'Not recorded',
    'usage_col_last_active' => 'Last active',
    'usage_owns' => ':count owned',
    'usage_never' => 'Never',
    'usage_no_grant' => 'no longer has access',
    'usage_deactivated' => 'deactivated',
    'usage_superadmin' => 'superadmin',
    'usage_empty' => 'Nobody has access yet, and nothing has been made.',
    'usage_sort_by' => 'Sort by :column',

    // Notification settings — each admin's own, one screen under Settings.
    'notifications' => 'Notifications',
    'notify_yours_alone' => 'Yours alone — nobody else sees or changes these',
    'notify_events' => 'What reaches you',
    'notify_events_hint' => 'You are only ever told about work in spaces you can already read. These switches decide how you hear about it, not whether you are entitled to. Email starts on for every event — switch off whatever you do not want.',
    'notify_event' => 'Event',
    'notify_channel_internal' => 'In the app',
    'notify_channel_email' => 'Email',
    'notify_channel_push' => 'On your phone',
    'notify_event_assigned' => 'A task is assigned to you',
    'notify_event_mentioned' => 'Someone mentions you in a comment',
    'notify_event_note_mentioned' => 'Someone mentions you in a note',
    'notify_event_commented' => 'Someone comments on a task you follow',
    'notify_event_completed' => 'A task you follow is completed',
    'notify_event_unblocked' => 'A task of yours is no longer waiting for anything',
    'notify_event_added_to_task' => 'Someone puts you on a task',
    'notify_event_added_to_space' => 'You are added to a space',
    // ⚠️ NO CLAIM ABOUT WHO SET IT. A reminder reaches the assignee, or whoever
    // created the task when there is no assignee — see
    // TaskNotifier::reminderAudience() — which is very often not the person who
    // chose the offset. "A task you set a reminder on" told most recipients
    // they had done something they had not, on the one screen where they decide
    // whether to keep hearing about it.
    'notify_event_reminder' => 'A reminder for one of your tasks is due',
    // ── Batching: not WHETHER either, but TOGETHER.
    'notify_batched' => 'Together',
    'notify_batched_hint' => 'Ticked, that event waits and arrives with the others in one email, on the hour. It paces your inbox only — the bell is written straight away either way.',
    'notify_batched_never' => 'Reminders always arrive on their own, at the time you set.',
    'notify_batch_subject' => ':count task updates',
    'notify_batch_intro' => '{1} One thing happened while you were away.|[2,*] :count things happened while you were away.',
    'notify_batch_more' => 'And :count more are waiting. They arrive in the next hour.',

    // ── Quiet hours: not WHETHER somebody is told, only WHEN.
    'notify_quiet' => 'Quiet hours',
    'notify_quiet_hint' => 'The grid above says whether you are told. This says when — one window a day in which nothing leaves for your inbox.',
    'notify_quiet_label' => 'Hold email during these hours',
    'notify_quiet_from' => 'From',
    'notify_quiet_to' => 'Until',
    'notify_quiet_held' => 'Nothing is dropped. Anything that would have arrived in the window is sent the moment it closes, so an evening costs you no news.',
    'notify_quiet_reminder' => 'Reminders are the exception and always arrive on time. A reminder is one you set yourself, for an hour you chose.',
    'notify_quiet_refused' => 'Everything else was saved. Quiet hours were not: the two times have to be different.',

    // ── Held live updates: somebody else's work, waiting for this reader.
    'notify_live' => 'Updates on screen',
    'notify_live_hint' => 'When a colleague changes something on a space you are looking at, the page normally redraws itself as it happens.',
    'notify_live_label' => 'Let me decide when the screen redraws',
    'notify_live_held' => 'Nothing is missed. Changes are collected and a quiet marker appears at the foot of the page; the space redraws when you press it.',
    'notify_live_drawer' => 'A task you have open still keeps up on its own — that one you chose to look at.',

    // ── Appearance: three separable complaints — too tight, too bright, too busy.
    'appearance' => 'Appearance',
    'appearance_dateline' => 'How your screens look — yours alone',
    'appearance_accent' => 'Accent',
    'appearance_accent_hint' => 'The colour of buttons, links and the item you are on. Nothing else changes colour. Picking the default one puts it back.',
    'appearance_accent_default' => 'Default',
    'appearance_accent_indigo' => 'Indigo',
    'appearance_accent_blue' => 'Blue',
    'appearance_accent_teal' => 'Teal',
    'appearance_accent_green' => 'Green',
    'appearance_accent_amber' => 'Amber',
    'appearance_accent_red' => 'Red',
    'appearance_accent_pink' => 'Pink',
    'appearance_accent_slate' => 'Slate',
    'appearance_accent_invalid' => 'Choose one of the accents on offer.',
    'appearance_theme' => 'Theme',
    'appearance_theme_hint' => 'Which palette :app is drawn in. "System" follows your device, so it turns dark when your device does.',
    'appearance_theme_system' => 'System',
    'appearance_theme_light' => 'Light',
    'appearance_theme_dark' => 'Dark',
    'appearance_theme_invalid' => 'Choose the system theme, the light one or the dark one.',
    'appearance_black_label' => 'Pure black when dark',
    'appearance_black_hint' => 'For OLED screens: backgrounds go fully black when the dark theme is in force. Has no effect in light.',
    'appearance_density' => 'Density',
    'appearance_density_hint' => 'How much room a row takes. The text stays the same size either way.',
    'appearance_density_comfortable' => 'Comfortable',
    'appearance_density_compact' => 'Compact',
    'appearance_colour' => 'Colour',
    'appearance_mute_label' => 'Draw space and label colours in grey',
    'appearance_mute_hint' => 'A wall of coloured chips is a bright screen by design. This takes the saturation out of them.',
    'appearance_mute_kept' => 'Icons stay, so you can still tell one space from another. Colour pickers stay too — a row of grey circles would be a control nobody can use.',
    'appearance_contrast_label' => 'Increase contrast',
    'appearance_contrast_hint' => 'Secondary text and borders are drawn stronger, so they are easier to read at a glance. If your computer is already set to increase contrast, that keeps working whether or not this is on.',
    'appearance_contrast_hint_device' => 'Secondary text and borders are drawn stronger, so they are easier to read at a glance. If your phone is already set to increase contrast, that keeps working whether or not this is on.',
    'appearance_text_size' => 'Text size',
    'appearance_text_size_hint' => 'How big the words are. Density (above) changes the spacing between rows; this changes the letters themselves.',
    'appearance_text_size_small' => 'Small',
    'appearance_text_size_default' => 'Default',
    'appearance_text_size_large' => 'Large',
    'appearance_text_size_larger' => 'Larger',
    'appearance_text_size_invalid' => 'Choose one of the text sizes on offer.',
    'appearance_postit' => 'Post-its',
    'appearance_postit_hint' => 'Applies to every note that has no colour of its own, existing notes included. This is yours alone — nobody else who reads the same note sees it in this colour.',
    'appearance_postit_invalid' => 'Choose one of the post-it colours on offer.',
    'appearance_motion' => 'Motion',
    'appearance_motion_label' => 'Stop things sliding and fading',
    'appearance_motion_hint' => 'Everything still happens; it happens at once instead of over a moment. Loading spinners keep turning, because a frozen one reads as a page that has hung.',
    'appearance_motion_os' => 'If your computer is already set to reduce motion, that keeps working whether or not this is on.',
    'appearance_motion_os_device' => 'If your phone is already set to reduce motion, that keeps working whether or not this is on.',
    'appearance_app_icon' => 'App icon',
    'appearance_app_icon_hint' => 'Which icon shows on your home screen. iPhone confirms the change itself; on Android, the new icon appears once you leave the app.',
    'appearance_app_icon_default' => 'Default',
    'appearance_app_icon_mono' => 'Mono',
    'appearance_chosen_note' => 'These are yours. Nothing here is a default anybody else set.',
    'appearance_default_note' => 'You have never changed these, so :app is drawn the way it always has been.',
    'appearance_save' => 'Save appearance',
    'appearance_reset_button' => 'Put it back the way it was',
    'appearance_saved' => 'Appearance saved',
    'appearance_reset' => 'Back to the usual look',
    'appearance_failed' => 'Your appearance settings could not be saved',
    'appearance_density_invalid' => 'Choose either the comfortable or the compact layout.',
    'appearance_switch_invalid' => 'That switch is either on or off.',

    // ── Work-in-progress limits: a note the column keeps about itself.
    'wip_within' => ':count of :limit this column means to hold at once.',
    'wip_over' => ':count here, against the :limit this column means to hold at once. Nothing is stopped; finishing one is usually easier than starting another.',
    'wip_invalid' => 'A limit has to be a whole number between 1 and :max, or none at all.',
    'notify_digest' => 'Daily digest',
    'notify_digest_hint' => 'One email each morning listing the tasks assigned to you that are overdue or due soon.',
    'notify_digest_label' => 'Send me the daily digest',
    'notify_saved' => 'Your notification settings are saved.',
    'notify_subject' => ':event: :title',
    'notify_email_by' => 'By :name',
    'notify_email_open' => 'Open the task',
    'notify_email_footer' => 'You get this email because :app tells you about your work by default.',
    'notify_email_manage' => 'Choose which notifications you receive from :app in Settings › Notifications.',
    'email_link_fallback' => 'If the button does not work, copy this address into your browser:',

    'mark_complete' => 'Mark complete',
    'mark_incomplete' => 'Mark incomplete',

    // Bulk actions: one act, many tasks.
    'bulk_actions' => 'Actions on the selected tasks',
    'bulk_selected' => 'selected',
    'bulk_clear' => 'Clear the selection',
    'select_task' => 'Select this task',
    'bulk_select' => 'Bulk select',
    'bulk_select_all' => 'Select all',
    'reopen' => 'Reopen',

    'filter' => 'Filter',
    'any_assignee' => 'Anyone',
    'assigned_to_me' => 'Assigned to me',
    'any_priority' => 'Any priority',
    'any_label' => 'Any label',
    'unlabelled' => 'No label',
    'add_label' => 'Add a label…',
    'add_label_short' => 'Add label',
    'search' => 'Search',
    // ⚠️ IT NAMES ALL THREE, and it said "tasks". The box has always answered
    // with notes as well and answers with files now, so a placeholder naming
    // one of the three is a control under-selling what it does — a reader
    // looking for a receipt had no reason to type its name here.
    'search_placeholder' => 'Search spaces, tasks, notes and files…',
    'search_prompt' => 'Search spaces, tasks, notes and files…',
    // The way out of the quick box and into the page that filters. ⚠️ THE
    // HINT IS THE POINT: the modal is a term and a list, and what the page
    // adds is everything the space's own filter panel asks. A link that just
    // said "Search" was offering the reader the thing they were already doing.
    'search_advanced' => 'Advanced search',
    'search_advanced_hint' => 'Filter by space, assignee, priority, dates and more',
    // The ✕ beside the field on the search page. It empties the WORDS and
    // keeps the filters; the panel's own Clear does the opposite.
    'search_clear' => 'Clear the search',
    // ── The quick box's pill row.
    // ⚠️ THE THREE KINDS ARE PLURAL AND BARE. They sit beside a number the
    // browser writes onto them — "Notes 3" — so a label reading "Only notes"
    // would be a sentence with a count stuck on the end.
    'search_filters' => 'Narrow the search',
    'search_kind_tasks' => 'Tasks',
    'search_kind_notes' => 'Notes',
    'search_kind_files' => 'Files',
    // ⚠️ SAID ON THE DEAD CONTROL RATHER THAN LEFT TO BE GUESSED. Narrowing to
    // one person is a question about work, and neither a note nor a file has an
    // assignee — so both stand down, and the title is why.
    'search_kind_off_person' => 'A note and a file have no assignee — clear the person to search them',
    // ⚠️ THE PICK PILLS READ AS THEIR OWN VALUE, not as their own name. A pill
    // saying "Person" tells a reader what it is; one saying "Anyone" tells them
    // what the search is currently doing, which is the thing they came to check.
    //
    // ⚠️ AND THE TITLES AND THE "ANY" ROWS ARE THE PANEL'S OWN WORDS, not two
    // more of this box's. `app.assignee`, `app.any_assignee`, `app.space`
    // and `app.any_space` are what the space's filter panel and the search
    // page already print — see partials/filters.blade.php — and a quick box
    // calling the same two things by different names is two vocabularies for
    // one filter. Only the words this control alone needs are below.
    'search_pick_me' => 'Me',
    'search_pick_unassigned' => 'Nobody',
    'search_pick_filter' => 'Type to narrow this list…',
    // ⚠️ IT IS ABOUT COLLEAGUES, NOT ABOUT THE LIST. The picker always draws
    // Anyone, Me and Nobody above this, so "nobody to choose from" was the one
    // sentence in the box contradicted by the three rows directly over it.
    'search_pick_no_people' => 'No colleagues to choose from — the spaces you can see have no other members.',
    'no_colleagues_in_space' => 'No colleagues available in this space',
    'collaborators_need_space' => 'Add to a space first to allow adding collaborators',
    'search_pick_no_spaces' => 'No spaces to choose from.',
    'no_results' => 'Nothing matches “:term”.',
    // ⚠️ A SECOND SENTENCE FOR THE SAME EMPTY LIST, and the difference is
    // whose fault it is. Once the box can be narrowed to Files on one space
    // assigned to one person, "nothing matches" is a claim about the TERM
    // that is flatly untrue — the term may match ninety things the reader
    // has just asked not to see. Same shape, same :term, one honest clause.
    'no_results_narrowed' => 'Nothing matches “:term” with these filters.',
    // The one place left to look, offered where a search came back empty —
    // on the page and in the modal. A task that is not on any space is
    // either gone for good or in the bin, and only one of those is worth a
    // reader's time.
    'no_results_trash' => 'It may have been deleted — look in the bin',
    'results_capped' => 'showing the first :limit',
    // ⚠️ IT COUNTS TASKS, AND ITS ZERO SAYS SO. This chip sits beside two
    // others counting notes and files, so "No results" over a page listing
    // two files was the tasks half speaking for all three — and the reader
    // was looking at the results it said were not there.
    'result_count' => '{0} No tasks|{1} 1 task|[2,*] :count tasks',
    // Ordering. ⚠️ 'sort_manual' is not an ordering — it is the arrangement the
    // team dragged into place, which is why it leads the list and why every
    // other choice turns dragging off. 'sorted_no_drag' is what says so.
    'sort' => 'Sort',
    'sort_manual' => 'Manual order',
    'sort_due' => 'Deadline',
    'sort_priority' => 'Priority',
    'sort_assignee' => 'Assignee',
    // ⚠️ The direction is named PER ORDER rather than "ascending" and
    // "descending". Ascending priority is urgent-first, because urgent is what
    // a priority order is for; ascending deadline is soonest-first, which is
    // the opposite arithmetic on the same word. The URL still says asc/desc.
    'sort_dir_due_asc' => 'Soonest first',
    'sort_dir_due_desc' => 'Latest first',
    'sort_dir_priority_asc' => 'Urgent first',
    'sort_dir_priority_desc' => 'Low first',
    'sort_dir_assignee_asc' => 'A to Z',
    'sort_dir_assignee_desc' => 'Z to A',
    // ── The nine filters that arrived with the promoted search box, and the
    // six orders beside them. The panel groups its controls as four questions
    // rather than listing eleven: who, what, when, where.
    'created_by' => 'Created by',
    'any_creator' => 'Anyone',
    'created_by_me' => 'Created by me',
    'creator_unknown' => 'Nobody',
    'created_on' => 'Created',
    'modified_on' => 'Last modified',
    'completed_on' => 'Completed',
    'filter_due' => 'Deadline',
    'any_due' => 'Any deadline',
    'any_time' => 'Any time',
    'any_workspace' => 'Any workspace',
    'any_space' => 'Any space',
    'custom_field' => 'Field',
    'any_field' => 'Any field',
    'field_value' => 'Value',
    'field_value_placeholder' => 'Its answer…',
    // ⚠️ THE CONDITION IS ITS OWN CONTROL because two of its three answers are
    // not values a field can hold — they ask whether it holds one at all. They
    // lived in the value box as the reserved words "set" and "none", which is
    // an answer nobody could find and a text field that could never be searched
    // for either word.
    'field_condition' => 'Condition',
    'field_matches' => 'Matches',
    'field_any_answer' => 'Has an answer',
    'field_no_answer' => 'No answer',
    'clear_search' => 'Clear the search',
    // ⚠️ ROLLING DAYS, SAID OUT LOUD. "This week" would have to decide which
    // day a week starts on — an org setting this module does not read, and one
    // that would make the same link mean two screens for two readers. "Next 7
    // days" decides nothing and means the same thing to everybody.
    'window_overdue' => 'Overdue',
    'window_today' => 'Today',
    'window_next_week' => 'Next 7 days',
    'window_next_month' => 'Next 30 days',
    'window_last_week' => 'Last 7 days',
    'window_last_month' => 'Last 30 days',
    'window_dated' => 'Has a deadline',
    'window_undated' => 'No deadline',
    'window_finished' => 'Finished',
    'window_unfinished' => 'Not finished',
    'sort_creator' => 'Created by',
    'sort_label' => 'Label',
    'sort_created' => 'Created',
    'sort_modified' => 'Last modified',
    'sort_completed' => 'Completed',
    'sort_space' => 'Space',
    'sort_workspace' => 'Workspace',
    'sort_dir_creator_asc' => 'A to Z',
    'sort_dir_creator_desc' => 'Z to A',
    'sort_dir_label_asc' => 'A to Z',
    'sort_dir_label_desc' => 'Z to A',
    // ⚠️ NEWEST FIRST IS THE NATURAL DIRECTION of all three timestamps, the
    // same inversion priority carries: "recently changed" is what a
    // modification order is FOR, and an order whose default is the useless way
    // round is one everybody reverses before reading.
    'sort_dir_created_asc' => 'Newest first',
    'sort_dir_created_desc' => 'Oldest first',
    'sort_dir_modified_asc' => 'Newest first',
    'sort_dir_modified_desc' => 'Oldest first',
    'sort_dir_completed_asc' => 'Newest first',
    'sort_dir_completed_desc' => 'Oldest first',
    'sort_dir_space_asc' => 'A to Z',
    'sort_dir_space_desc' => 'Z to A',
    'sort_dir_workspace_asc' => 'A to Z',
    'sort_dir_workspace_desc' => 'Z to A',
    // ⚠️ A CUSTOM FIELD SAYS ITS DIRECTION BY TYPE, because there is no one
    // sentence that is true about a number, a date and a tick box. The picker
    // reads the type off the definition — see app.partials.sort-menu.
    'sort_dir_field_text_asc' => 'A to Z',
    'sort_dir_field_text_desc' => 'Z to A',
    'sort_dir_field_select_asc' => 'A to Z',
    'sort_dir_field_select_desc' => 'Z to A',
    'sort_dir_field_number_asc' => 'Low to high',
    'sort_dir_field_number_desc' => 'High to low',
    'sort_dir_field_date_asc' => 'Soonest first',
    'sort_dir_field_date_desc' => 'Latest first',
    'sort_dir_field_checkbox_asc' => 'Checked first',
    'sort_dir_field_checkbox_desc' => 'Unchecked first',
    // What the closed button says. A control that does not state what it is
    // holding is a control that lies: a board sorted three ways deep looks
    // exactly like one nobody has touched.
    'sorts_count' => '{1} 1 sort|[2,*] :count sorts',
    'filters_count' => '{1} 1 filter|[2,*] :count filters',
    'add_sort' => 'Add sort',
    'clear_sorts' => 'Clear sort',
    'remove_sort' => 'Remove this order',
    'move_sort_up' => 'Move up',
    'move_sort_down' => 'Move down',
    // ⚠️ THE GRIP SAYS BOTH WAYS IN, because it is both: a pointer drags it and
    // the arrow keys move it one place. A handle that only whispers "drag" is a
    // control half the readers of this panel cannot use at all.
    'reorder_sort' => 'Drag to reorder, or use the arrow keys',
    'sorted_no_drag' => 'Sorted by :order, so nothing can be dragged. Clear the sort to rearrange.',
    'priority_none' => 'No priority',

    // Grouping: which HEADING each row sits under, which is a different
    // question from the order the rows are in under it.
    //
    // ⚠️ 'group_section' IS NOT A GROUPING. It is the space's own arrangement —
    // rows in `task_sections`, renameable and reorderable and droppable-into —
    // and every other key here is a bucket derived from the rows on screen.
    // That is why it leads the list, and why choosing anything else turns
    // dragging off; 'grouped_no_drag' is what says so.
    'group' => 'Group',
    'group_section' => 'Section',
    'group_due' => 'Due date',
    'group_assignee' => 'Assignee',
    'group_priority' => 'Priority',
    'group_creator' => 'Created by',
    'group_created' => 'Created on',
    'group_modified' => 'Last modified on',
    'group_completed' => 'Completed on',
    'group_label' => 'Label',
    'group_space' => 'Space',
    'grouped_by' => 'Grouped by :name',
    'clear_grouping' => 'Back to sections',
    'grouped_no_drag' => 'Grouped by :name, so nothing can be dragged. Group by section to rearrange.',
    // The bucket headings the four date groupings produce that the filter
    // panel's own vocabulary has no word for. Everything else reuses it —
    // 'window_today', 'window_last_week', 'window_last_month' — because a
    // heading that said something different about the same seven days would be
    // the module disagreeing with itself two controls apart.
    'group_yesterday' => 'Yesterday',
    'group_older' => 'Older',
    'group_later' => 'Later',
    // Only reachable where a task's space did not come back with the page,
    // which is a bug rather than a state — but an honest heading beats every
    // row claiming to be in a space called "".
    'group_no_space' => 'No space',

    'hide_completed' => 'Hide completed',
    // ⚠️ NOT THE SAME ANSWER AS HIDING THEM. This one keeps finished
    // sub-tasks on screen — a reader still has to see that the first
    // three steps are done — and only stops them sitting between the
    // ones that are not.
    'completed_last' => 'Completed at the bottom',

    // ---- The filter panel's quick chips: the five questions people arrive
    // with, each one press rather than a select and an Apply.
    'completion_status' => 'Completion status',
    'quick_filters' => 'Quick filters',
    'quick_incomplete' => 'Incomplete tasks',
    'quick_completed' => 'Completed tasks',
    'quick_mine' => 'Just my tasks',
    'quick_on' => 'on',
    'add_filter' => 'Add filter',
    'remove_filter' => 'Remove this filter',
    'no_more_filters' => 'Every filter is already on the panel.',

    'sort_a_z' => 'A to Z',

    'sort_z_a' => 'Z to A',

    'sort_oldest' => 'Oldest to newest',

    'sort_newest' => 'Newest to oldest',
    'clear_filters' => 'Clear',
    'apply' => 'Apply',

    // Space settings
    'add' => 'Add',
    'role' => 'Role',
    'colour' => 'Colour',
    'move_up' => 'Move up',
    'move_down' => 'Move down',
    'sections_hint' => 'Sections are the board\'s columns and the list\'s headings — the same rows, two views.',
    'no_sections' => 'No sections yet. Everything sits in No section until you add one.',
    'toggle_done_section' => 'Completes tasks dropped here',
    'delete_section_hint' => 'Delete — its tasks move to No section',
    'dependencies' => 'Dependencies',
    'blocked_by' => 'Blocked by',
    'blocked_by_hint' => 'This task waits for these: finish them first.',
    'blocked_by_none' => 'Nothing is holding this up.',
    'blocked_by_add' => 'Add something it waits for…',
    'blocked_by_capped' => 'Only the first 200 tasks in this space are listed. Type to search inside them.',
    'blocking' => 'Blocks',
    'blocking_hint' => 'These tasks wait for this one: finish it and they are free to start.',
    'blocked_flag' => 'Blocked by :count unfinished task|Blocked by :count unfinished tasks',
    'labels' => 'Labels',
    // The phone drawer's chip row: the same singular-word rule as 'follower' above.
    'label' => 'Label',
    'labels_hint' => 'Labels belong to this space. Choose a name or a colour to change it — every task carrying the label updates with it.',
    'no_labels' => 'No labels yet.',
    'new_label' => 'New label',
    'no_space_members' => 'Nobody has a direct role here.',
    'no_team_grants' => 'No teams have a grant here.',
    'add_team' => 'Add a team…',
    'revoke_team' => 'Revoke this team\'s access',
    // ⚠️ SHOWN ON A DISABLED CONTROL, so it is a reason and not an
    // instruction: the reader cannot act on it here, they have to name a second
    // owner first. TaskSpaceService::isLastOwner() is what actually refuses.
    'last_owner_locked' => 'A space keeps its owner. Make somebody else an owner first.',

    'personal_space_already_in_rail' => 'Your own space is already in the sidebar, above the pinned ones.',

    'scope_all' => 'All tasks',
    'scope_assigned' => 'Assigned to me',
    'scope_personal' => 'Personal tasks',


    // ── A space published to the web ───────────────────────────────
    // ⚠️ THE WORDS ON THIS PANE ARE THE FEATURE'S ONLY WARNING. Everything
    // else in Settings is reversible by pressing the opposite button; an
    // address that has been sent to somebody cannot be un-sent, and these
    // sentences are what stands between a roadmap and a leak.
    'publish_tab' => 'Share',
    'publish_hint' => 'Put this space on the web, read-only, at an address you can send to anybody. They need no account and can change nothing.',
    'publish_security_note' => 'Anyone with the address can read this space without signing in. Treat it like a password: do not paste it anywhere public, and re-issue it if you do.',
    'publish_address' => 'Public address',
    'publish_open' => 'Open',
    'publish_do' => 'Publish',
    'publish_save' => 'Save',
    'publish_last_seen' => 'Last opened :when.',
    'publish_never_seen' => 'Nobody has opened it yet.',
    'publish_view_label' => 'What visitors see',
    'publish_view_hint' => 'One screen, fixed. Visitors get no switcher: they see the space the way you publish it.',
    'publish_title_label' => 'Title on the page',
    'publish_title_hint' => 'Leave it empty to use the space\'s own name. Set one where the internal name says something a visitor should not read.',
    'publish_show_assignees' => 'Show who each task belongs to',
    'publish_show_assignees_hint' => 'Off by default: a colleague\'s name on the open web is about someone who was not asked.',
    'publish_show_completed' => 'Show finished tasks',
    'publish_passphrase_label' => 'Passphrase',
    'publish_passphrase' => 'Passphrase',
    'publish_passphrase_placeholder' => 'Leave empty to keep it as it is',
    'publish_passphrase_clear' => 'Remove the passphrase',
    'publish_passphrase_short' => 'A passphrase needs at least :min characters.',
    'publish_locked_on' => 'A passphrase is asked for before the space is shown.',
    'publish_locked_off' => 'No passphrase: the address alone opens it.',
    'publish_locked_hint' => 'This space asks for a passphrase.',
    'publish_locked_wrong' => 'That is not it.',
    'publish_locked_open' => 'Open the space',
    'publish_regenerate_hint' => 'Re-issuing gives the space a new address and kills the old one immediately — the answer to "I pasted it in the wrong channel". Taking it down removes the page altogether.',
    'publish_regenerate_confirm' => 'Issue a new address? Everybody holding the old one loses access at once.',
    'publish_revoke' => 'Take it off the web',
    'publish_revoke_confirm' => 'Take this space off the web? The address stops working immediately, and publishing again gives you a new one.',
    'publish_not_published' => 'This space is not published.',
    // ⚠️ THE SAME SENTENCE ABOUT A NOTE, and it says "this" rather than naming
    // the kind: one message serves a note and a folder, and a reader who has
    // just pressed a button on one of them knows which they pressed.
    'share_not_published' => 'This is not shared.',
    // ⚠️ THE PUBLISHED PAGE'S OWN SENTENCES. They are read by somebody with no
    // account, in the WORKSPACE's language rather than their own — see
    // PublicNoteController::show() — so they have to make sense to a stranger:
    // no "your", no space name, nothing about the product's furniture.
    'share_note_count' => '{0}No notes|{1}One note|[2,*]:count notes',
    'share_truncated' => 'Showing the first :max.',
    'share_nothing_here' => 'There is nothing here yet.',
    // The foot of a published note's page. A space's own says "space".
    'share_footer' => 'A read-only page published with :app.',
    // ⚠️ THE WARNING AND THE QUESTION ON THE FILING CONTROLS. A folder shares
    // as a SET, so moving a note into a shared one publishes it with nobody
    // pressing publish. The user took that decision on 2026-09-09 and asked
    // for these two instead of a per-note opt-in.
    'share_folder_is_shared' => 'Shared',
    // ⚠️ THE SHARE PANEL'S OWN SENTENCES. A space's `publish_*` set is reused
    // wherever it names no subject — the address, Open, Save, the passphrase
    // field, "last opened" — and these are the ones that name one.
    'share_tab' => 'Share',
    'share_hint' => 'Put this on the web, read-only, at an address you can send to anybody. They need no account and can change nothing.',
    'share_hint_folder' => 'Everything in this folder goes out together, and anything moved into it later joins it.',
    'share_security_note' => 'Anyone with the address can read this without signing in. Treat it like a password: do not paste it anywhere public, and re-issue it if you do.',
    'share_do' => 'Share',
    // ⚠️ ITS OWN TOP-LEVEL KEY. `publish_regenerate` lives in the `js` group,
    // and a missing key returns ITSELF — so the panel drew the literal slug
    // "app.publish_regenerate" on screen until somebody read it.
    'share_regenerate' => 'New address',
    'share_show_authors' => 'Show who wrote it and when',
    'share_show_authors_hint' => 'Off by default. The prose is what you chose to publish; a colleague\'s name on the open web is a fact about somebody who was not asked.',
    'share_follow_links' => 'Let links between shared pages work',
    'share_follow_links_hint' => 'Only within what you have shared. A link to anything else is drawn as plain text, because a visitor has no account to open it with.',
    'share_regenerate_confirm' => 'Issue a new address? Everybody holding the old one loses access at once.',
    'share_revoke' => 'Stop sharing',
    'share_revoke_confirm' => 'Stop sharing this? The address stops working immediately, and sharing again gives you a new one.',
    // ⚠️ ITS OWN SENTENCE, because a folder costs more to stop sharing than a
    // note does: the question the reader is answering is about every note on
    // the shelf, including ones somebody else put there, and
    // `share_revoke_confirm` says "this" — which reads as the one thing in
    // front of them.
    'share_folder_revoke_confirm' => 'Stop sharing this folder? Every note in it comes off the web at once, and sharing again gives you a new address.',
    'share_folder_confirm' => 'This folder is shared. Moving this note here makes it public. Continue?',
    'publish_not_personal' => 'A personal space cannot be published.',
    'publish_unknown_view' => 'That is not one of this space\'s screens.',
    'publish_read_only' => 'Read-only',
    'publish_login_to_edit' => 'Log in to edit',
    'publish_open_board' => 'Open space',
    'publish_open_note' => 'Open note',
    'publish_open_notes' => 'Open notes',
    'publish_card_count' => ':count task|:count tasks',
    'publish_truncated' => 'showing the first :max',
    'publish_nothing' => 'Nothing to show here yet.',
    'publish_undated' => 'No date',
    'publish_no_dates' => 'Nothing on this space has a date yet, so there is no timeline to draw.',
    'publish_manage' => 'Publish to the web',
    'publish_danger_zone' => 'Re-issue or take down',
    'publish_write_failed' => 'That could not be saved. If the site has just been updated, try again in a moment.',
    'publish_footer' => 'A read-only space published with :app.',

    'mobile_sync_syncing' => 'Syncing…',
    'mobile_sync_all_synced' => 'All synced · Last sync :when',
    'mobile_sync_not_yet' => 'Not synced yet',
    'mobile_sync_waiting_one' => '1 change waiting to go out',
    'mobile_sync_waiting' => ':count changes waiting to go out',
    'mobile_sync_offline' => 'No connection — changes are saved on this phone and will go out when you are back online.',
    'mobile_sync_lost' => 'Some changes could not be sent',
    // The phone's My tasks ⋯ menu.
    'mobile_show_completed' => 'Show completed',
    'mobile_show_subtasks' => 'Show sub-tasks',
    'mobile_group_by' => 'Group by',
    'mobile_show_on_rows' => 'Show on rows',
    'mobile_columns_save_failed' => "Couldn't save. Nothing changed.",
    'mobile_needs_you' => 'Something needs you',

    'spaces_recently_opened' => 'Recently opened',
    'js' => [
        'pin_task' => 'Pin',
        'home_priority_make' => 'Make today\'s top priority',
        'unpin_task' => 'Unpin',
        'pinned_heading' => 'Pinned',
        'days_left' => '{1} 1 day left|[2,*] :count days left',
        'due_today_left' => 'Due today',
        'days_late_left' => '{1} 1 day late|[2,*] :count days late',
        'snooze' => 'Snooze',
        'snooze_tomorrow' => 'Tomorrow',
        'snooze_weekend' => 'This weekend',
        'snooze_next_week' => 'Next week',
        'snooze_pick' => 'Pick a date…',
        'snoozed_until' => 'Until :date',
        'unsnooze' => 'Unsnooze',
        'someday_move' => 'Move to Someday',
        'someday_chip' => 'Someday',
        'held_back' => 'Back to my lists',
        'view_matrix' => 'Matrix',
        'matrix_do' => 'Do now',
        'matrix_plan' => 'Plan',
        'matrix_delegate' => 'Hand off',
        'matrix_drop' => 'Drop',
        'matrix_move_to' => 'Move to…',
        'matrix_showing' => 'Showing :shown of :total',
        'empty_mine' => 'Nothing here yet',
        'empty_filtered' => 'Nothing matches these filters',
        'empty_all_done' => 'Everything here is done',
        'empty_show_completed' => 'Show completed',
        'empty_add_task' => 'Add a task',
        'empty_clear_filters' => 'Clear filters',
        'week_review_overdue' => 'Overdue',
        'week_review_returning' => 'Coming back',
        'week_review_stale' => 'Gone quiet',
        'week_review_snooze_week' => 'Snooze a week',
        'week_review_someday_count' => '{0} Nothing parked for someday|{1} 1 task parked for someday|[2,*] :count tasks parked for someday',
        'quick_add_suggestions_heading' => 'From your finished tasks',
        'quick_add_keep_text' => 'Keep as text',
        'quick_add_reminder_chip' => 'Remind :when',
        'palette_go_to' => 'Go to',
        'palette_do' => 'Do',
        'palette_new_task' => 'New task',
        'palette_new_note' => 'New note',
        'palette_home' => 'Home',
        'palette_mine' => 'My tasks',
        'palette_plan' => 'Plan',
        'palette_held' => 'Snoozed & someday',
        'palette_settings' => 'Settings',
        'palette_theme' => 'Switch theme',
        'quick_no_date' => 'No date',
        'quick_pinned' => 'Pinned',
        'quick_held' => 'Snoozed & someday',
        'quick_waiting' => 'Waiting on others',
        'assigned_to_others' => 'Someone else',
        'snooze_not_ahead' => 'Pick a day after today.',
        'pin_limit_reached' => 'You can pin up to :count tasks. Unpin one to make room.',
        'quick_done_week' => 'Done in the last 7 days',
        'pinned' => 'Pinned',
        'pin_space' => 'Keep this space in the sidebar',
        'unpin_space' => 'Take this space out of the sidebar',
        'your_spaces_all' => 'All spaces',
        'spaces_none_match' => 'No space matches that.',
        'open_count' => '{0} nothing open|{1} 1 open|[2,*] :count open',
        'space_switcher' => 'Switch space',
        'spaces_search_all' => 'Search all spaces…',
        'spaces_hide_recent' => 'Hide from recent',
        'spaces_clear_recent' => 'Clear all',
        'spaces_recent_empty' => 'Spaces you open will appear here.',
        'spaces_recently_visited' => 'Recently visited',
        'spaces_recently_opened' => 'Recently opened',

        'mention_unknown' => 'someone',
        'book_time' => 'Book a time…',
        'due_changed_note' => 'Date changed.',
        'book_booked' => 'Booked :from–:to.',
        'home_today_next' => 'Next: :title in :time',
        'home_today_next_now' => 'Now: :title',
        'home_today_free' => ':free free after :from',
        'home_today_planned' => ':planned planned',
        'invitation_banner_line' => ':workspace invited you to join as :role.',
        'invitation_banner_join' => 'Join',
        'invitation_banner_decline' => 'Decline',
        'invitation_banner_dismiss' => 'Dismiss',
        'invitation_role_admin' => 'an admin',
        'invitation_role_member' => 'a member',
        'focus_next' => 'Next task',
        'focus_run_duration' => 'Duration (min)',
        'focus_run_duration_hint' => 'Change the default duration in the settings',
        'desktop_sign_in_existing_session' => 'Already signed in in your browser? All options will ask you to confirm that account.',
        'desktop_sign_in_welcome' => 'Welcome to your workspace',
        'desktop_sign_in_intro' => 'Your tasks, right here. Sign in securely in your browser to get started.',
        'desktop_sign_in_browser' => 'Sign in in your browser',
        'desktop_sign_in_google' => 'Continue with Google',
        'desktop_sign_in_apple' => 'Continue with Apple',
        'desktop_sign_in_waiting' => 'Waiting for your browser',
        'desktop_sign_in_instructions' => 'Finish signing in, then choose to return to :app. Keep this window open.',
        'desktop_sign_in_cancel' => 'Cancel',
        'desktop_sign_in_error' => 'The sign-in could not be completed. Try again.',
        'desktop_sign_in_pairing' => 'Open a pairing link from the web app to connect an existing account.',

        // —─ The app bar's sync chip (`apps/desktop/src/chrome/SyncStatus.tsx`) ───
        'desktop_sync_offline' => 'Offline — changes will sync when you\'re back online',
        'desktop_sync_offline_short' => 'Offline',
        'desktop_sync_syncing' => 'Syncing…',
        'rail_workspace_fixed' => 'Showing: :name. The workspace can’t be changed on this page.',
        'rail_more' => 'More',
        'rail_customise' => 'Customise sidebar…',
        'rail_customise_title' => 'Customise sidebar',
        'rail_customise_fixed' => 'Search, Home and My tasks stay at the top.',
        'rail_customise_in_more' => 'In More',
        'rail_customise_up' => 'Move :name up',
        'rail_customise_down' => 'Move :name down',
        'rail_customise_reset' => 'Reset to default',
        'rail_customise_save' => 'Save',
        'rail_customise_cancel' => 'Cancel',
        'desktop_sync_review_one' => '1 change needs a look',
        'desktop_sync_review' => ':count changes need a look',
        'desktop_sync_review_generic' => 'Sync needs a look',
        'desktop_sync_signin_needed' => 'Sign-in needed',

        // —─ The zone bar, when the device has moved ───────────────
        'timezone_moved' => 'Your device says you are in :zone now.',
        'timezone_moved_update' => 'Update my time zone',
        'timezone_moved_dismiss' => 'Not now',
        'link_other_workspace' => 'That space is in another workspace. A task stays in the workspace it was made in.',
        'join_workspace' => 'Join workspace',
        'transfer_to_workspace' => 'Move to workspace',
        'transfer_disclaimer' => 'A task joins a workspace once. It cannot be moved back.',
        'agenda_span_drag_unavailable' => 'Tasks spanning multiple days cannot be dragged from All day. Open the task to change its dates.',
        // ── The Share pane, after a save ──────────────────────────
        'publish_saved' => 'Published.',
        'publish_regenerated' => 'New address issued. The old one has stopped working.',
        'publish_revoked' => 'Taken off the web.',
        'publish_do' => 'Publish',
        'publish_save' => 'Save',
        'publish_locked_on' => 'A passphrase is asked for before the space is shown.',
        'publish_revoke' => 'Take it off the web',
        'publish_regenerate' => 'Re-issue the address',
        'publish_locked_off' => 'No passphrase: the address alone opens it.',
        // ── Renaming a workspace from the row it is named in ───────
        // ⚠️ TWO NAMES IN THE QUESTION, which is why it is UIkit's dialog and
        // not `confirm()`: a one-line native box is worst at exactly this.
        'workspace_rename_confirm' => 'Rename :was to :now? Everywhere it is named — on spaces, in pickers and on every screen that says which workspace a row belongs to — changes with it.',
        'workspace_rename_confirm_ok' => 'Rename it',
        'activity_load_failed' => 'Could not load more of the record.',
        // Habits — browser strings if a sheet ever reads PijuT; the Inertia
        // screen prefers the controller's `labels` prop instead.
        'habits' => 'Habits',
        'habits_dateline' => 'What you keep doing, day after day',
        'habits_empty' => 'No habits yet',
        'habits_empty_hint' => 'Add one you want to keep — a stretch, a walk, a page of reading. Check in on the days you do it.',
        'habits_new' => 'New habit',
        'habits_edit' => 'Edit habit',
        'habits_archive' => 'Archive',
        'habits_title' => 'Name',
        'habits_schedule' => 'Days',
        'habits_reward' => 'Reward stash',
        'habits_reward_hint' => 'Earn play money when you keep the habit; miss a day and it costs double.',
        'habits_reward_unit' => 'Per kept day',
        'habits_reward_aim' => 'What you are saving for',
        'habits_reward_target' => 'Target',
        'habits_streak' => 'Streak',
        'habits_check_in' => 'Check in',
        'habits_uncheck' => 'Undo check-in',
        'habits_amount_save' => 'Save amount',
        'habits_save' => 'Save',
        'habits_cancel' => 'Cancel',
        'habits_save_failed' => 'Could not save that habit.',
        'habits_weekday_1' => 'Mon',
        'habits_weekday_2' => 'Tue',
        'habits_weekday_3' => 'Wed',
        'habits_weekday_4' => 'Thu',
        'habits_weekday_5' => 'Fri',
        'habits_weekday_6' => 'Sat',
        'habits_weekday_7' => 'Sun',
        'habits_frequency' => 'How often',
        'habits_frequency_daily' => 'Daily',
        'habits_frequency_weekly' => 'Weekly',
        'habits_frequency_interval' => 'Every N days',
        'habits_times_per_week' => 'Times per week',
        'habits_every_days' => 'Every how many days',
        'habits_goal' => 'Goal',
        'habits_goal_binary' => 'Done or not',
        'habits_goal_count' => 'Count',
        'habits_goal_target' => 'Target',
        'habits_goal_unit' => 'Unit name',
        'habits_check_mode' => 'How to check in',
        'habits_check_auto' => 'Auto +1',
        'habits_check_manual' => 'Enter amount',
        'habits_check_complete_all' => 'Fill target',
        'habits_duration' => 'How long',
        'habits_duration_forever' => 'Forever',
        'habits_duration_custom' => 'Until…',
        'habits_ends_on' => 'Ends on',
        'habits_reminders' => 'Reminders',
        'habits_reminders_add' => 'Add',
        'habits_reminders_hint' => 'Time (HH:MM)',
        'habits_note' => 'Note for today',
        'habits_note_save' => 'Save note',
        'habits_amount_prompt' => 'How much today?',
        'habits_quotes' => 'Quotes',
        'habits_quotes_hint' => 'Stock lines and your own. One shows on the habit each day.',
        'habits_quotes_add_stock' => 'Add a stock quote',
        'habits_quotes_add_custom' => 'Add your own',
        'habits_quotes_custom_placeholder' => 'Your line',
        'habits_quotes_another' => 'Another',
        'habits_diary' => 'Diary',
        'habits_diary_empty' => 'No notes yet. After you check in, you can write one.',
        'habits_diary_open' => 'Diary',
        'habits_diary_back' => 'Back',
        'habits_month' => 'Recent days',
        'habits_diary_kept' => 'Kept',
        'habits_diary_skipped' => 'Skipped',
        'habits_quote_on' => 'On',
        'habits_quote_off' => 'Off',
        'habits_note_modal_title' => 'How did it go?',
        'habits_note_modal_save' => 'Save note',
        'habits_note_modal_later' => 'Later',
        'habits_row_menu' => 'Habit actions',
        'habits_pause_until_action' => 'Pause until…',
        'habits_skip_already_kept' => 'Already checked in today.',
        'habits_settings_dateline' => 'Whether Habits shows in the rail, and the play-money currency.',
        'habits_settings_open' => 'Open Habits',
        'habits_settings_tracker_heading' => 'Tracker',
        'habits_enabled' => 'Show Habits',
        'habits_enabled_hint' => 'When off, the Habits rail item is hidden and /habits sends you to My tasks. Your habits and stash stay.',
        'habits_settings_currency_heading' => 'Reward currency',
        'habits_currency' => 'Play-money currency',
        'habits_currency_hint' => 'Used only for the reward stash labels — not a real wallet.',
        'habits_settings_save' => 'Save',
        'habits_settings_saved' => 'Saved.',
        'habits_settings_failed' => 'That did not save. Nothing has changed.',
        // ── The first-run walkthrough (web/tour/TourHost) ────────────
        'tour_start' => 'Take the tour',
        'tour_progress' => ':step of :total',
        'tour_next' => 'Next',
        'tour_back' => 'Back',
        'tour_skip' => 'Skip tour',
        'tour_finish' => 'Finish',
        'tour_add_first' => 'Add your first task',
        'tour_welcome_title' => 'Welcome to :app',
        'tour_welcome_body' => 'See where everything is in about a minute. You can take this tour again from your account menu.',
        'tour_home_title' => 'Home: what needs you now',
        'tour_home_body' => 'What is late, what is due today and what the next seven days bring, from every space you are in.',
        'tour_mine_title' => 'My tasks: everything assigned to you',
        'tour_mine_body' => 'See it as a board, a list, a calendar, a timeline or a matrix.',
        'tour_spaces_title' => 'Spaces: where work lives',
        'tour_spaces_body' => 'Make a space for each project or team, and invite the people who work on it. If you see a Demo space, its tasks are samples to practise on.',
        'tour_plan_title' => 'Plan my day: make time for it',
        'tour_plan_body' => 'Drag a task onto the clock to give it an hour, next to your meetings.',
        'tour_search_title' => 'Search: find anything',
        'tour_search_body' => 'Press S on any page to look through your tasks, notes and spaces.',
        'tour_add_title' => 'Add a task from any page',
        'tour_add_body' => 'Press Q, or use Add task, and write it in one line: “Call Anna tomorrow 10:30”. :app fills in the date and the time.',
        'tour_desktop_title' => 'Add tasks without opening :app',
        'tour_desktop_body' => ':app keeps an icon in the menu bar, or in the system tray on Windows. Add a task from there while you work in another app. :app also works offline and syncs when you are back online.',
        'tour_end_title' => 'You are ready',
        'tour_end_body' => 'Your settings and this tour are in your account menu. Now add your first task.',
        // ── Bug report FAB + modal (BugReportHost) ───────────────────
        'bugreport_button' => 'Report a bug or suggest an idea',
        'bugreport_modal_title' => 'Report a bug',
        'bugreport_modal_intro' => 'Tell us what went wrong. The page you were on is attached automatically.',
        'bugreport_field_title' => 'What happened?',
        'bugreport_field_title_placeholder' => 'One line, e.g. "Moving a task to Done shows an error"',
        'bugreport_field_description' => 'Details',
        'bugreport_field_description_placeholder' => 'What you were doing, what you expected, and what happened instead.',
        'bugreport_field_severity' => 'How badly does it block you?',
        'bugreport_field_attachments' => 'Screenshots (optional)',
        'bugreport_attachments_drop' => 'Drop screenshots here',
        'bugreport_attachments_choose' => 'or choose files',
        'bugreport_attachments_hint' => 'Up to :count files, :size MB each. PNG, JPG, GIF, WebP, PDF or text.',
        'bugreport_attachments_none' => 'No file selected',
        'bugreport_context_notice' => 'We also record the page address, your browser and your window size.',
        'bugreport_submit' => 'Send report',
        'bugreport_submitting' => 'Sending…',
        'bugreport_cancel' => 'Cancel',
        'bugreport_close' => 'Close',
        'bugreport_submitted_title' => 'Thank you',
        'bugreport_submitted_message' => 'Your report has been sent. Thank you for taking the time.',
        'bugreport_severity_low' => 'Minor',
        'bugreport_severity_normal' => 'Normal',
        'bugreport_severity_high' => 'Serious',
        'bugreport_severity_critical' => 'Blocking',
        'bugreport_error_generic' => 'The report could not be sent. Please try again.',
        'bugreport_error_title_required' => 'Please describe what happened in one line.',
        'bugreport_error_description_required' => 'Please add some details.',
        'bugreport_kind_label' => 'What is it?',
        'bugreport_kind_bug' => 'A bug',
        'bugreport_kind_feature' => 'An idea',
        'bugreport_feature_modal_title' => 'Suggest a feature',
        'bugreport_feature_modal_intro' => 'Tell us what would make this better for you.',
        'bugreport_feature_field_title' => 'What would you like?',
        'bugreport_feature_field_title_placeholder' => 'One line, e.g. "Let me repeat a task every other week"',
        'bugreport_feature_field_description_placeholder' => 'What you are trying to do, and how it would help.',
        'bugreport_feature_error_description_required' => 'Please describe the idea.',
        'bugreport_feature_submitted_message' => 'Thank you. We read every suggestion.',
        'bugreport_error_too_many_files' => 'Attach at most :count files.',
        'bugreport_error_file_too_large' => 'Each file must be under :size MB.',
        // ⚠️ THE COUNT IS A STRING BY THE TIME IT GETS HERE, so that the
        // capped answer — "9+" — reads as one thing rather than as a
        // number with a sign after it. The browser translator has no
        // plural form, so this sentence works for one and for nine.
        'activity_unseen' => 'New since you last looked: :count',
        // ── Asked once, when a rule lands on a task that has steps ────
        // ⚠️ A CONVENIENCE OVER THE PER-STEP TOGGLES, never the truth. It writes
        // the same flags anybody could set by hand, and the body says where the
        // control is so the offer teaches it rather than replacing it.
        'steps_repeat_title' => 'Bring these steps back every time?',
        'steps_repeat_body' => 'They come back unticked on every occurrence. You can change any of them afterwards with the ↻ on its row.',
        'steps_repeat_count' => ':count steps',
        'steps_repeat_yes' => 'Every time',
        'steps_repeat_no' => 'Just this once',
        // ── Whether one step comes back with its repeating parent ─────
        // ⚠️ THE TWO STATES ARE TWO SENTENCES, not one with a word swapped.
        // The glyph is the same ↻ either way and only its colour differs, so
        // the title is where the fact actually lives for anybody who cannot
        // separate the two colours.
        'subtask_repeats_on' => 'Comes back every time. Press to stop.',
        'subtask_repeats_off' => 'Just this once. Press to bring it back every time.',
        'subtask_repeats_failed' => 'That did not save.',
        // ── The sub-tasks filter/sort menu, drawn in the browser ───────
        // ⚠️ SAME KEY NAMES AS THE TOP-LEVEL GROUP — `task-detail.blade.php:
        // 1153-1270`'s own menu is a straight port, and `filter`/`sort`/
        // `hide_completed`/etc. already exist there for the space's own
        // filter/sort toolbar (`filters.blade.php`, `sort-menu.blade.php`).
        // Reused verbatim rather than duplicated under a new name — `due`
        // above is the standing precedent for a word needed in both a
        // Blade-rendered screen and a browser one.
        'subtask_view' => 'Filter and sort sub-tasks',
        'filter' => 'Filter',
        'hide_completed' => 'Hide completed',
        'completed_last' => 'Completed at the bottom',
        'assigned_to_me' => 'Assigned to me',
        'sort' => 'Sort',
        'sort_manual' => 'Manual order',
        'sort_assignee' => 'Assignee',
        'sort_a_z' => 'A to Z',
        'sort_z_a' => 'Z to A',
        'sort_due' => 'Deadline',
        'sort_oldest' => 'Oldest to newest',
        'sort_newest' => 'Newest to oldest',
        'no_subtasks_match' => 'No sub-task matches these filters.',
        // ── Break into steps, drawn in the browser ────────────────────
        'break_into_steps' => 'Break into steps',
        'personal_space' => 'Personal',
        'space' => 'Space',
        'quick_mine' => 'Just my tasks',
        'saved_view_unavailable' => 'This space no longer offers the screen this view opens.',
        'saved_view_overwrite_title' => 'Overwrite ":name"?',
        'saved_view_overwrite_body' => 'It will open what is on screen now instead of the arrangement it was saved with.',
        'saved_view_delete_title' => 'Delete ":name"?',
        'saved_view_delete_body' => 'The name and its arrangement are forgotten. No task is touched.',
        'steps_review' => 'Suggested steps',
        'steps_note' => 'Nothing is saved yet. Edit any of these, untick what you do not want, then add them.',
        'steps_add' => 'Add these steps',
        'steps_discard' => 'Discard',
        // ⚠️ "Suggest more" RATHER THAN "try again" — the endpoint is sent
        // the sub-tasks the task already has, so a second press asks what
        // is MISSING rather than repeating the first batch.
        'steps_more' => 'Suggest more',
        'steps_keep' => 'Keep this step',
        'steps_edit' => 'Edit this step',
        'steps_failed' => 'Could not suggest steps.',
        // ⚠️ IT SAYS THE LIST IS STILL THERE. Some steps may already have been
        // written, and a panel that closed on the error would leave the reader
        // unable to tell which, with nothing left to press.
        'steps_add_failed' => 'Some steps were not added. The list is still here.',
        // ⚠️ THE RIGHT-CLICK MENU'S ROW, and it names the SCREEN rather than
        // the act: "Focus on this" would read as a priority. The screen is
        // called Focus and this opens it holding the task you pressed on.
        'open_in_focus' => 'Open in focus',
        // ── The focus timer, which draws itself in the browser ────────
        'focus_timer_focus_phase' => 'Focus',
        'focus_timer_break_phase' => 'Break',
        'focus_timer_done' => 'Run finished.',
        'focus_timer_break_over' => 'Break over.',
        // The note on the time entry a finished run files, so a row in a
        // timesheet says where it came from rather than appearing unexplained.
        'focus_timer_note' => 'Focus timer',
        // ⚠️ SAID OUT LOUD. The reader believes their time is being recorded —
        // that is why they turned the box on — and a silent failure is a
        // timesheet quietly missing an afternoon.
        'focus_timer_log_failed' => 'That run was not written down.',
        // ⚠️ THE FOCUS SCREEN'S ONLY FAILURE MESSAGE, and it says what did NOT
        // happen. This page has one task on it: a reader who presses Done and
        // is shown the same task again with no explanation cannot tell whether
        // the work is recorded.
        'focus_failed' => 'That did not save. Nothing has changed.',
        // ── The phone's Focus labels, with a countdown time ────────────
        'mobile_focus_until' => 'Focus until :time',
        'mobile_break_until' => 'Break until :time',
        'mobile_reminder_channel' => 'Task reminders',
        'mobile_reminder_notifications_off' => 'Notifications are off for :app, so this reminder cannot ring on this phone.',
        'mobile_reminder_open_settings' => 'Open Settings',
        'mobile_reminder_push_off' => 'Reminder notifications are switched off in your notification settings, so this one will not ring.',
        'mobile_reminder_exact_off' => 'On this phone, reminders may arrive a few minutes late.',
        'mobile_reminder_exact_allow' => 'Allow exact timing',
        // The phone's own "open the task" link — the web draws this from
        // `open_task_details`, a root key the phone's `PijuT` cannot reach.
        'focus_open_task' => 'Open the task',
        // ── The phone's tab bar and bottom navigation ─────────────────
        'mobile_tab_bar' => 'Tab bar',
        'mobile_tab_bar_edit' => 'Edit',
        'mobile_tab_bar_max' => 'Max number of tabs',
        'mobile_tab_bar_hidden' => 'Not in the bar',
        'mobile_tab_bar_full' => 'The bar is full. Remove one to add another.',
        'mobile_tab_bar_pinned' => 'Always first',
        'mobile_more' => 'More',
        'mobile_settings' => 'Settings',
        // The home-screen quick action's title (My tasks) — nothing else in
        // the `js` group names the tab bare, only its description.
        'mobile_my_tasks' => 'My tasks',
        'mobile_tab_desc_home' => 'Your day at a glance.',
        'mobile_tab_desc_mine' => 'Everything on your plate, sorted and grouped.',
        'mobile_tab_desc_inbox' => 'What needs you, and what didn\'t save.',
        'mobile_tab_desc_search' => 'Find any task.',
        'mobile_tab_desc_boards' => 'Every board you can open.',
        'mobile_tab_desc_focus' => 'One thing at a time, with a timer.',
        'mobile_tab_desc_settings' => 'Your profile, appearance and devices.',
        'mobile_tab_desc_notes' => 'Every note, from every space.',
        'mobile_tab_desc_habits' => 'Your streaks, one tick a day.',
        'mobile_tab_desc_stats' => 'What you have finished, and your goals.',
        'mobile_tab_calendar' => 'Calendar',
        'mobile_tab_plan' => 'Plan',
        'mobile_tab_desc_calendar' => 'Your dated work by month',
        'mobile_tab_desc_plan' => 'Set time aside for your tasks',
        'mobile_plan_day' => 'Day',
        'mobile_plan_day_empty' => 'Nothing is planned for this day yet. Tap a task under Waiting to set time aside for it.',
        'mobile_plan_change_time' => 'Change time…',
        'mobile_plan_past_day' => 'That day has passed. Pick today or a later day.',
        'stats' => 'Stats',
        // The Sync page and the Inbox's one-line refusal notice (mobile,
        // `packages/ui/sync-labels.ts`): the notice itself, each row's
        // headline, its reason as small print, and the calm line.
        'mobile_sync_lost_notice' => '{1} 1 change couldn’t be saved — View|[2,*] :count changes couldn’t be saved — View',
        'mobile_sync_lost_generic' => 'A change didn’t save',
        'desktop_sync_lost_preferences' => 'Your language and region settings didn’t save',
        'mobile_sync_lost_named' => '“:title” didn’t save',
        'mobile_sync_lost_unreachable' => 'You’re no longer in that workspace.',
        'mobile_sync_lost_exhausted' => 'It was tried until it gave up.',
        'mobile_sync_lost_orphaned' => 'It referred to something that no longer exists.',
        'mobile_sync_lost_refused' => 'The server refused it.',
        'mobile_sync_nothing_waiting' => 'Everything is saved.',
        // The mobile UX pass (`packages/ui/mobile-labels.ts`).
        'mobile_remind_me' => 'Remind me',
        'mobile_search_suggested' => 'Suggestions',
        'mobile_move_left' => 'Move left',
        'mobile_move_up' => 'Move up',
        'mobile_move_down' => 'Move down',
        'mobile_swipe_move' => 'Move',
        'mobile_swipe_pin' => 'Pin',
        'mobile_swipe_unpin' => 'Unpin',
        'mobile_display_on' => 'Display, :count on',
        'mobile_manage_view' => 'Manage “:name”',
        'mobile_reset_view' => 'Reset view',
        'mobile_layout' => 'Layout',
        'mobile_display' => 'Display',
        'mobile_no_tasks_match' => 'No tasks match these filters.',
        'mobile_move_right' => 'Move right',
        'mobile_publish_confirm' => 'Anyone with the link will be able to see this space.',
        'mobile_share_public_link' => 'Share public link',
        'mobile_archive_space_confirm' => 'Archive this space? It is hidden, and everything in it is kept.',
        'mobile_inbox_new' => 'Inbox, :n new',
        'mobile_workspace' => 'Workspace',
        'mobile_workspaces' => 'Workspaces',
        'mobile_all_workspaces' => 'All workspaces',
        'mobile_workspace_lens' => 'Workspace: :name',
        // ── The two moments Focus celebrates ─────────────────────────
        // ⚠️ ONE WORD PER FINISHED STEP, ROTATED. The screen shows one task and
        // a reader can close four steps in five minutes; the same string four
        // times running stops being an answer and starts being a tic. They are
        // deliberately flat — a step is a stride inside the work, and the only
        // thing on this page that gets a party is the finish.
        'focus_cheer_nice' => 'Nice.',
        'focus_cheer_one_down' => 'That is one.',
        'focus_cheer_good' => 'Good.',
        'focus_cheer_onwards' => 'Onwards.',
        'focus_previous' => 'Previous task',
        // The calendar-feeds tab's copy button — the address is a
        // credential, so the confirmation is the only sign it worked.
        'feed_copied' => 'Address copied',
        'feed_copy_failed' => 'Could not copy. Select the address and copy it by hand.',
        'settings_save_failed' => 'That could not be saved. Check your connection and try again.',
        'invite_copied' => 'Invitation link copied',
        'invite_copy_failed' => 'Could not copy. Select the link and copy it by hand.',
        // ⚠️ ALSO AT THE TOP LEVEL, where Blade draws the same glyph. The
        // browser is only given this block: `task-create.js`, `list-inline.js`
        // and `task-drawer.js` (all three deleted 2026-09-18, round 5) used
        // to each paint a row's source link after a write the server did not
        // re-render; `ListHost.tsx` and `BoardHost.tsx` read this key as the
        // link's `aria-label` now, on an ordinary React re-render.
        'source_open' => 'Open the source page',
        // ⚠️ THE TASK DETAIL PANEL'S OWN SOURCE ROW (work surfaces page 10),
        // drawn in the browser and needing its own three: the empty box's
        // placeholder, the attach button beside it, and the remove control —
        // `source_remove` matches the top-level key of the same name
        // verbatim, the `search`/`trash_*` precedent for a sentence with two
        // readers.
        'source_placeholder' => 'Paste a link',
        'source_attach' => 'Attach',
        'source_remove' => 'Remove the source link',
        // The ✕ toolbar-picker.js puts in every panel's head. Under `js`
        // because the button is built in the browser — the panel's own
        // title beside it is drawn by Blade and stays at the top level.
        'close_panel' => 'Close',
        // ---- the editor. Under `js` because window.t() resolves against
        // this group alone; the toolbar's own labels are drawn by Blade and
        // stay at the top level.
        'md_subtask_made' => "Sub-task created: :title",
        // ⚠️ NEW, AND THE VANILLA HAS NO TWIN FOR IT. `task-drawer.js:15445`
        // flashes `md_subtask_made` and offers nothing to press; the React
        // panel carries an Undo on that flash, agreed with the user as a
        // deliberate addition. Same one word as `delete_undo`/`move_undo`
        // above, kept as its own key so a locale can word this act's own way
        // back differently from a delete's.
        'md_subtask_undo' => 'Undo',
        'md_files_still_uploading' => "Wait for the files to finish uploading.",
        'comment_empty' => 'A comment cannot be empty.',
        'md_subtask_needs_selection' => "Highlight the words the sub-task should be called.",
        'md_page_cancel' => "Cancel",
        'md_page_save' => "Save",
        'md_page_discard_title' => "Discard changes?",
        'md_page_discard' => "Discard",
        'md_page_keep' => "Keep editing",
        'md_page_hide_keyboard' => "Hide keyboard",
        'md_page_shared' => "Others can edit this task too. If someone changes the description while you're writing, your save will be stopped so neither version is lost.",
        'md_comment_placeholder' => "Ask a question or post an update…",
        'md_notified_one' => ":a will be notified",
        'md_notified_two' => ":a and :b will be notified",
        'md_notified_three' => ":a, :b and :c will be notified",
        'md_notified_many' => ":a, :b and :count others will be notified",
        'md_comment_photo' => "Photo or video",
        'md_comment_file' => "File",
        'md_comment_files_max' => "A comment can carry at most :count files.",
        // ---- the trash screen. HERE AND NOT AT THE TOP LEVEL: window.t()
        // resolves against this group alone, so a key outside it renders as
        // its own name. Blade reads the two it also draws through dot
        // notation — __('app.js.trash_select_all') — rather than a second
        // copy, and TaskRuleViolation::taskNotPurgeable() reads
        // trash_cannot_purge the same way, so one sentence serves the
        // refusal and the screen that shows it.
        'trash_restored' => "Task restored.",
        'trash_kind_note' => 'Note',
        'trash_deleted_notes' => 'Deleted notes',
        'trash_filter_all' => 'All',
        'trash_filter_tasks' => 'Tasks',
        'trash_filter_notes' => 'Notes',
        'trash_note_count' => '{0} notes|{1} note|[2,*] notes',
        'trash_cannot_restore' => "That task cannot be restored.",
        'trash_purged' => "Deleted permanently.",
        'saved_view_failed' => 'Could not save that view.',
        'trash_cannot_purge' => "That task could not be deleted permanently.",
        'trash_select_all' => "Select all",
        'trash_select_none' => "Select none",
        'trash_bulk_restored' => ":count restored.",
        'trash_bulk_purged' => ":count deleted permanently.",
        'trash_bulk_partial' => ":done done, :missed left alone.",
        'trash_empty_all' => 'Empty the trash',

        /*
         * ⚠️ TWO CHOICE STRINGS, PROJECTED WHOLE. The bin's count changes in
         * the browser after every act, so the sentence beside it has to be
         * chosen there — and `trans_choice` is a server function. What crosses
         * is Laravel's own `{0}|{1}|[2,*]` source, picked apart by `tChoice()`
         * in resources/js/web/t.ts. That covers the explicit-count and range
         * forms these three locales use and nothing else; a plural rule needing
         * more than that has to be chosen on the server and passed as a string.
         */
        'task_count_bare' => '{0} tasks|{1} task|[2,*] tasks',
        'trash_item_count' => '{0} items|{1} item|[2,*] items',

        /*
         * ⚠️ THE MASTHEAD'S OWN COUNT, AND THE TWO THINGS IT CAN HONESTLY SAY.
         * Work surfaces page 11: `/mine` pages at `MineWire::PAGE_SIZE`, so a
         * response past the first page reports `total: null` — nobody ran the
         * COUNT that would know the real number, and
         * dev-docs/2026-09-09-pijuapp-my-tasks.md §2.4 measured that second
         * full scan out of existence (127 queries / 1.6 s to deliver 258 of
         * 1,000). `task_count` is what the chip says when the whole matching
         * set was in hand — byte-identical to the top-level key
         * `my-tasks.blade.php:28` prints today, which is the parity that
         * matters for every reader under the page size. `task_count_more` is
         * what it says otherwise: the rows actually loaded, and a `+` for the
         * ones the reader has not scrolled to yet. Decided with the user
         * 2026-09-09, against a growing count with no `+` and against hiding
         * the chip — the same shape Jira and ClickUp draw at their own caps.
         *
         * ⚠️ IN THE `js` GROUP, UNLIKE EVERY OTHER MAST STRING ON THIS PAGE.
         * The handbook's rule is "decide by whether a sentence can change
         * before the server speaks again" — and this one does: the loaded
         * count rises as the container appends each fetched page, with no
         * fresh sentence coming down beside the rows. The rest of `/mine`'s
         * masthead (Personal, the popover, Add task, Settings) is fixed for
         * the life of the page and arrives finished from the controller.
         */
        'task_count' => '{0} No tasks|{1} 1 task|[2,*] :count tasks',
        'task_count_more' => '{0} No tasks|{1} :count+ task|[2,*] :count+ tasks',
        // ---- `/notes`' own mast — item 11 of the adversarial review, the
        // count chip beside the `{kind:'notes'}` heading. Root copy at :786.
        'notes_count' => '{0} No notes|{1} 1 note|[2,*] :count notes',

        /*
         * ⚠️ THE PAGER'S OWN VERB — stage 5b, and it is a NEW key because the
         * `js` group had no pager verb at all. Checked before inventing one:
         * `comment_more` and `description_more` are both "More", and both are
         * DISCLOSURE verbs (show the rest of a comment, the rest of a
         * description) on a body already delivered; `board_others` is
         * "+:count more", a count and not an action. None of them asks the
         * server for anything.
         *
         * ⚠️ AND IT REPLACES A BORROWED SENTENCE THAT WENT STALE ON THE
         * CONTROL. The first cut of the fetch-more button used the server's
         * own `mine_truncated` ("Showing the first :count tasks…") as its
         * label, for the good reason that a key absent from the locales
         * renders as its own name on a live page. But that sentence is
         * `MineScreen` CHROME, deliberately absent from
         * {@see \App\Services\MineWire::fetchMoreOnly()} because re-sending a
         * masthead on every page of a scroll is pure payload — so it keeps
         * page 1's number for the life of the page, and after one append the
         * button read "Showing the first 257 tasks" beside 515 rows. A verb
         * does not go stale.
         *
         * ⚠️ IN THE `js` GROUP for the same reason as `task_count_more` above:
         * the control appears and disappears as the cursor comes and goes,
         * with no fresh sentence coming down beside the rows.
         */
        'fetch_more' => 'Load more tasks',

        /*
         * ⚠️ THE DISPLAY CAP'S OWN SENTENCE, SAID BY THE CLIENT — stage 5b,
         * and a `js` key rather than the server's finished `mine_truncated`
         * for one reason: the COUNT has to be the rows actually on screen,
         * and after an append only the client knows that number.
         * `MineScreen::truncatedNote()` composes its sentence from THIS
         * response's `ownSummary`/`assignedSummary`, and the sentence is
         * chrome that {@see \App\Services\MineWire::fetchMoreOnly()}
         * deliberately does not re-send, so Inertia keeps page 1's number for
         * the life of the page. Rendered as-is after two appends it said
         * "Showing the first 258 tasks" beneath 600 loaded rows.
         *
         * ⚠️ THE WORDING IS `mine_truncated`'s, DELIBERATELY UNCHANGED. It is
         * the sentence this reader already sees on Blade and it is already
         * translated; only who composes it has moved. Keep the two in step.
         *
         * ⚠️ AND IT IS DRAWN ONLY AT THE CAP — `hasMore` TRUE with a NULL
         * cursor, the one state where rows really do exist that no amount of
         * pressing can reach. While a cursor is live the control says what to
         * do instead, and once `hasMore` is false nothing is truncated at all
         * and NO note belongs on the page. The board draws it too now; it
         * never had a truncation notice of any kind.
         */
        'tasks_truncated' => 'Showing the first :count tasks. Narrow the list with a filter or a search to see the rest.',
        'trash_match_count' => '{0} matching|{1} matching|[2,*] matching',

        /*
         * ⚠️ THESE EIGHTEEN ARE ALSO TOP-LEVEL KEYS IN THIS FILE, and the
         * duplication is deliberate rather than an oversight. The bin's
         * page was Blade and rendered them with `__()`; it is React now
         * and reads them through `PijuT`, which is fed by the `js` group
         * alone — while its masthead is STILL Blade until Phase 3 and
         * still reads `app.trash` and `app.trash_intro` server-side. One
         * sentence, two readers, and neither can see the other's group.
         *
         * `TranslationsAgreeTest` fails the build if a key in both groups
         * ever says two different things, which is the only real risk in
         * copying a string: `search` has been in both for far longer than
         * this and nothing was watching it.
         */
        'trash' => 'Trash',
        'trash_search' => 'Search the bin',
        'search_clear' => 'Clear the search',
        'trash_empty' => 'Nothing has been deleted.',
        'trash_no_results' => 'Nothing in the bin matches “:term”.',
        'trash_intro' => 'Deleted tasks and notes stay here for :days days, then go for good.',
        'trash_no_repeat' => 'A restored task does not start repeating again: its repeat rule was removed when it was deleted.',
        'trash_subtasks' => 'with :count sub-task(s)',
        'trash_deleted_by_you' => 'deleted by you',
        'trash_deleted_by' => 'deleted by :name',
        'trash_expired' => 'Going shortly',
        'trash_days_left_one' => 'Last day',
        'trash_days_left' => ':count days left',
        'trash_restore' => 'Restore',
        'trash_purge' => 'Delete permanently',
        'trash_select_row' => 'Select :title',
        'trash_selected' => 'selected',
        'trash_clear_selection' => 'Leave selection',

        'trash_bulk_none' => "Nothing could be done.",
        'trash_still_there' => ":count still in the trash.",
        'trash_confirm_purge' => 'Delete this permanently?',
        'trash_purge_cost' => 'Its sub-tasks and attachments go with it, and nothing can bring it back.',
        'trash_purge_go' => 'Delete permanently',
        'trash_confirm_purge_many' => 'Delete the selected items permanently?',
        'trash_purge_many_cost' => 'Their sub-tasks and attachments go with them, and nothing can bring them back.',
        'trash_confirm_empty' => 'Empty the trash?',
        'trash_empty_cost' => 'Everything in it is deleted permanently, attachments and all, and nothing can bring it back.',
        'trash_empty_go' => 'Empty the trash',
        'saved_for_everyone' => 'Saved. Anyone in this workspace who has not chosen now gets this.',
        'confirm_for_everyone' => 'Make this the default for everyone in this workspace who has not chosen their own?',
        'confirm_for_everyone_go' => 'Make it the default',
        // ---- time logging
        'no_time_logged' => 'No time logged yet.',
        // ⚠️ THE TASK DETAIL PANEL'S OWN HEADING AND FORM (page 10). Two of
        // these — `time_logged`, `log_time` — also name top-level keys, and
        // say the same thing verbatim; the rest are the manual entry's own
        // placeholders and prompt, which only ever draw in the browser.
        'time_logged' => 'Time logged',
        'log_time' => 'Log',
        'time_note_placeholder' => 'Note (optional)',
        'time_minutes_placeholder' => 'Minutes',
        'time_date_placeholder' => 'Date',
        // ⚠️ THE FIELD TEACHES ITS OWN GRAMMAR — `app.time_placeholder`, the
        // string `task-detail.blade.php:861` puts on the same input. The port
        // invented "Minutes" above, which advertises one of the seven forms
        // `TaskTimeAmount.parseTimeAmount()` accepts and leaves the other six
        // to be discovered by being refused.
        'time_placeholder' => '90, 1h30, 1.5h',
        'time_amount' => 'How long',
        'time_date' => 'Day the work happened',
        'time_note' => 'What you did (optional)',
        // Fix round, finding 6: the drawer's time-entry ✕ needs its own
        // accessible name — `delete_file`'s label names the wrong thing.
        'time_entry_delete' => 'Delete this time entry',
        'time_former_member' => 'Former member',
        // A note sheet's own expand button (phone).
        'note_full_screen' => 'Open full screen',
        'note_exit_full_screen' => 'Exit full screen',
        'blocked_by_hint' => 'This task waits for these: finish them first.',
        'blocking_hint' => 'These tasks wait for this one: finish it and they are free to start.',
        'blocked_by_none' => 'Nothing is holding this up.',
        'time_amount_prompt' => 'How many minutes was that?',
        'section_wip' => 'Cards at once',
        'wip_none' => 'No limit',
        'wip_within' => ':count of :limit this column means to hold at once.',
        'wip_over' => ':count here, against the :limit this column means to hold at once. Nothing is stopped; finishing one is usually easier than starting another.',
        'wip_n' => ':count at once',
        'live_one_waiting' => '1 update waiting',
        'live_many_waiting' => ':count updates waiting',
        'live_apply' => 'Show them',
        'task_is_gone' => 'That task is gone — somebody deleted it.',
        'timer_discard' => 'Throw away',
        'timer_discard_sure' => 'Throw it away?',
        'timer_elsewhere' => 'running on another task',
        // The task detail panel's own clock state (page 10) — the same fact
        // `timer_elsewhere` states about a DIFFERENT task, said here about
        // this one's.
        'timer_running' => 'Running…',
        'timer_unattended' => 'This has been going a long time, so nothing is filled in for you. Say what the work was actually worth.',
        'time_not_understood' => 'Enter minutes, or something like 1h30.',
        // ---- the clock where the day is, phase T2 of the timer design
        //
        // ⚠️ THE ONE PLACE IN THIS FEATURE THE BROWSER COMPOSES PROSE, and it
        // is composed from these keys with `window.t()`'s own parameters rather
        // than by joining fragments. The server cannot write this sentence: when
        // it renders a chip it does not know which OTHER task will still be
        // running by the time somebody presses it, and neither does the chip.
        //
        // ⚠️ THE COST IS NAMED BEFORE THE ACT. "Stop X and start here" without
        // the minutes is the same press with the consequence left out — the run
        // being stopped is about to become a row in the table a funder reads,
        // and this is the only moment the reader is shown what that row will
        // say.
        'run_swap_title' => 'Stop the other clock?',
        'run_swap_body' => ':title has been running :amount, which is what stopping it writes down.',
        'run_swap_confirm' => 'Stop it and start here',
        // ⚠️ REFUSED RATHER THAN GUESSED, `proposedMinutes()`'s own rule said to
        // the reader. Past the runaway threshold the server proposes no figure
        // at all, so there is nothing honest for a one-press stop to file — and
        // a plausible number is exactly what the inattention that left the timer
        // running would accept. The clock stays open and the reader settles it
        // where there is a box to type in.
        //
        // ⚠️ IT NAMES NO NUMBER OF HOURS. The threshold is
        // `TaskTimeService::RUNAWAY_HOURS` and a sentence repeating it would be
        // a second copy to keep in step.
        'run_stop_unattended' => 'That clock has been running too long to settle in one press. Open the task and say what the work was worth.',
        // ⚠️ THE FLOOR UNDER EVERY CALLER, and it exists because the silence it
        // replaces hid a whole broken control: the reckoning drawer's Stop
        // handed the press to a carrier holding no run, got a quiet "no" back,
        // and posted nothing while the Discard beside it worked. This should now
        // be unreachable from every surface — each hands its own run over first
        // — and if it is ever reached again it will say so.
        'run_stop_gone' => 'No clock is running here any more — it may have been stopped in another tab.',
        // ⚠️ THREE MORE THAT ALSO EXIST AT THE TOP LEVEL, for `row_menu`'s
        // exact reason: the cluster drawn in Blade reads `app.run_start` and
        // its two neighbours, and the same cluster is built for a block
        // dropped on today's canvas — agenda.js's own job before it was
        // deleted (round 3, `697834c1`), `RunChip.tsx`'s now — where a reload
        // would otherwise be the only way to get a ▶. window.t() resolves
        // against this group alone, so
        // without the copies that freshly dropped block would wear English
        // labels in every locale.
        'run_start' => 'Start the clock on this',
        'run_stop' => 'Stop the clock',
        'run_discard' => 'Throw the clock away',
        // ⚠️ THE PAUSE/RESUME TOGGLE — added 2026-09-15 with
        // `TaskTimeService::pauseRun()`/`resumeRun()`. One control, two
        // labels: `RunPresence.tsx`/`RunChip.tsx` pick between them off
        // `run.paused` rather than drawing a pause button beside a resume
        // button. `js` group only — no root-level twin, unlike the three
        // above, because nothing in Blade draws this verb.
        'run_pause' => 'Pause the clock',
        'run_resume' => 'Resume the clock',
        // ---- the right-click menu
        // The deadline strip, which only the agenda draws — see web/menu/row.ts.
        'due_today' => 'Today',
        'due_tomorrow' => 'Tomorrow',
        'due_this_weekend' => 'This weekend',
        'due_next_monday' => 'Next Monday',
        'due_in_a_week' => 'In 7 days',
        'due_remove' => 'Remove the date',
        'due_date' => 'Due date',
        'duplicate_task' => 'Duplicate task',
        'create_follow_up' => 'Create follow-up task',
        // The board's right-click menu: a column IS an order there, so a task
        // can be put where it belongs instead of at the foot of the column.
        'add_task_above' => 'Add task above',
        'add_task_below' => 'Add task below',
        'add_task_here' => 'Add task here',
        // ⚠️ SAID AFTER THE WRITE, and only where nothing on screen will show
        // what it made. A follow-up has no deadline, so it lands on none of
        // Home's cards and may match no filter on a space; a duplicate is
        // visible almost everywhere and is announced only on the task's own
        // page and in search, which have no view to draw it into. Either way
        // the alternative is a screen where nothing changed, which reads as a
        // dead button. `made_open` is the link beside both.
        //
        // ⚠️ NONE OF THEM MAY CARRY MARKUP. madeSaid() concatenates them into
        // a notification, which UIkit renders as HTML — they are escaped there,
        // so a `<b>` here arrives as the four characters `<b>`.
        //
        // ⚠️ AND `made_open` HAS TO SUIT BOTH SENTENCES. In languages that
        // inflect it for the noun, both halves are about a TASK — "Follow-up
        // created" and "Task duplicated" — so one word answers for both.
        'follow_up_created' => 'Follow-up created.',
        'duplicate_created' => 'Task duplicated.',
        'made_open' => 'Open it',
        'mark_complete' => 'Mark complete',
        'mark_incomplete' => 'Mark incomplete',
        'convert_to' => 'Convert to',
        'convert_subtask' => 'Subtask',
        // ⚠️ THE PICKER'S OWN TITLE, WHICH THE VANILLA NEVER NEEDED. Its
        // "Convert to ›" flyout draws no modal at all — the row pressed
        // already says "Subtask" — so the React overlay that replaces the
        // flyout has a heading with no sentence to inherit.
        'convert_subtask_title' => 'Make a sub-task of…',
        // ⚠️ IN THE SAME FLYOUT AS THE THREE KINDS OF TASK, and it is not
        // one of them: converting to a note takes the work off the space.
        // The sentence below is asked BEFORE it happens, because what it
        // drops cannot be inferred from the word "note".
        'convert_note' => 'Note',
        // ⚠️ NOT "Project", though that is Asana's word for it. A Project in
        // this application is a FUNDED project with its own module — see the
        // naming note in dev-docs/modules/tasks.md — so the row has to say
        // the word this module already uses for the container.
        'convert_space' => 'Space',
        'open_task_details' => 'Open task details',
        'open_in_new_tab' => 'Open in new tab',
        'open_in_new_window' => 'Open in new window',
        'open_in_web_app' => 'Open in the web app',
        // ⚠️ THE SAME TWO ROWS, OFF A TASK. context-menu.js draws them for
        // every OTHER link in the product — the rail, a pinned space, a
        // link out to somebody else's application — now that the browser's
        // own menu is taken everywhere. One panel, one pair of words.
        'link_menu' => 'What you can do with this link',
        'copy_task_link' => 'Copy task link',
        'copy_note_link' => 'Copy note link',
        'link_copied' => 'Link copied',
        'delete_task' => 'Delete task',
        // ⚠️ THE ONLY KEY HINT THAT IS A WORD. The menu draws the key each row
        // answers to on its right; Backspace is drawn as the glyph its own
        // keycap carries (⌫) and every other one is a single letter, so this is
        // the one that has to be said in the reader's language.
        'key_space' => 'Space',
        'confirm_milestone' => 'Turn this into a milestone?',
        'confirm_milestone_cost' => 'A milestone is a single date, so its start date will be cleared.',
        'confirm_milestone_go' => 'Turn into a milestone',
        'confirm_note' => 'Turn this into a note?',
        'confirm_note_body' => 'It becomes a note in this space, and the task itself goes to the bin.',
        'confirm_note_keeps' => 'Only the title and the description survive.',
        'confirm_note_loses' => 'The assignee, the dates, the labels and the comments go to the bin with the task. Its files go with the note.',
        'confirm_note_go' => 'Turn into a note',
        // ⚠️ IT NAMES A GRANT, which almost nothing else in this module
        // does. A new space is private to whoever made it, so the people
        // with sub-tasks here have to be let in or their work would land
        // somewhere they cannot open. Said before, not discovered after.
        'confirm_space' => 'Turn this into a space?',
        'confirm_space_body' => 'A new space stands where this task was, and the task itself goes to the bin.',
        'confirm_space_subtasks' => 'Its sub-tasks become the space’s tasks and keep everything on them.',
        'confirm_space_grants' => 'Whoever they are assigned to is added to the new space.',
        'confirm_space_loses' => 'This task’s own comments, files and labels go to the bin with it.',
        'confirm_space_go' => 'Turn into a space',
        'note_menu' => 'What you can do to this note',
        'note_labels' => 'Labels',
        'note_move_to' => 'Move to',
        'note_duplicate' => 'Duplicate note',
        'note_move_to_space' => 'Move to space…',
        'note_move_to_space_title' => 'Move note to',
        'note_to_task' => 'Convert to task',
        'note_duplicated' => 'Note duplicated',
        'note_moved' => 'Note moved',
        'note_converted_to_task' => 'Converted to a task',
        'note_no_other_spaces' => 'No other space you can edit in this workspace',
        'notes_unfiled' => 'Unfiled',
        // ---- /notes, the `js` copies — see the root group above.
        'notes_index_title' => 'Notes',
        'notes_index_empty' => 'No notes in any of your spaces yet.',
        'notes_pick_space' => 'Which space should the note go in?',
        'note_labels_none' => 'This space has no labels yet',
        'note_edited_by' => 'Last edited by :name',
        'note_gone_kept' => 'This note was deleted. Your text is still here.',
        'desktop_note_forked' => 'Someone else changed this note. Your version was saved as a copy.',
        'description_kept_as_comment' => 'Someone else changed this description. Your version was kept as a comment.',
        'note_restored' => 'Note restored.',
        'note_download_rtf' => 'Download as RTF',
        'note_download_pending' => 'The note is still syncing. Try the download again in a moment.',
        'note_download_docx' => 'Download as Word (.docx)',
        'note_download_odt' => 'Download as OpenDocument (.odt)',
        'note_download_md' => 'Download as Markdown',
        'note_share' => 'Share',
        'note_share_publicly' => 'Share publicly…',
        'note_print' => 'Print note',
        'folder_download' => 'Download folder',
        'note_folder_actions' => 'Folder actions',
        'note_linked_from' => 'Linked from',
        'note_label' => 'Label',
        'note_label_any' => 'Any label',
        'note_by' => 'Edited by',
        'note_by_anyone' => 'Anyone',
        'note_pin' => 'Pin to the top',
        'note_unpin' => 'Unpin',
        'note_open' => 'Open note',
        // ⚠️ THE OPPOSITE GATE TO THE ROW ABOVE, and the words say which is
        // which. On Home and in a search result a press already opens a
        // post-it, so this row is drawn where a press does NOT: the notes tab,
        // where it is how you keep one note up while reading another.
        'note_postit' => 'Open as post-it',
        // The post-it's two states, swapped on the one control that shades
        // it. ⚠️ TWO SENTENCES, NOT ONE WITH A WORD CHANGED — the glyph is a
        // chevron either way and only its direction differs, so the title is
        // where the fact actually lives for anybody who cannot see it turn.
        'postit_shade' => 'Roll up to the title bar',
        'postit_unshade' => 'Unroll',
        'postit_close' => 'Close this note',
        // ⚠️ NOT `save_failed`. Nothing has been typed when this can fire: the
        // note never arrived, so there is nothing outstanding and nothing to
        // try again.
        'postit_failed' => 'That note could not be opened.',
        // The pin on a desktop post-it window's bar (N2): Float on top.
        'postit_float' => 'Float on top',
        'postit_float_hint' => "Keep this note above other apps' windows",
        // The post-it picker's first row (A1b): the root key's js copy — the desktop names the reader's own default.
        'postit_colour_default' => 'Default (:name)',
        // Quick add note (Q2) and the shortcut settings.
        // ⌃⌥N's new note (a post-it): the root key's js copy, the name it starts with.
        'note_untitled' => 'Untitled note',
        'quick_note_nowhere' => 'There is no board to file a note on yet.',
        'shortcut_quick_task' => 'Quick add task',
        'shortcut_quick_note' => 'Quick add note',
        'shortcut_quick_clipboard' => 'Quick add from clipboard',
        'shortcuts_hint' => 'Keyboard shortcuts, from any app.',
        'shortcut_none' => 'Off',
        'shortcut_recording' => 'Press the new keys… (Esc to stop)',
        'shortcut_change' => 'Change',
        'shortcut_turn_off' => 'Turn off',
        'shortcut_taken' => ':keys is in use by another app.',
        'shortcut_same' => ':keys is already used by another of these shortcuts.',
        'shortcut_modifier' => 'Use two of ⌃ ⌥ ⌘ (Ctrl, Alt, Win), or one of them with ⇧ Shift.',
        'shortcut_invalid' => ':keys cannot be used as a shortcut.',
        'shortcut_reserved' => ':keys belongs to the :app menu.',
        'shortcut_unavailable' => 'Shortcuts from any app are not available on this computer.',
        'shortcut_unsaved' => 'The shortcut could not be saved. Try again.',
        // Focus in the tray (Q3): the phase-end notification's switch.
        'focus_alerts' => 'Tell me when a focus or a break ends',
        'focus_alerts_on' => 'On',
        'focus_alerts_turn_on' => 'Turn on',
        'focus_alerts_off' => 'Off',
        'focus_alerts_hint' => "Your system settings can still block :app's notifications.",
        'focus_alerts_failed' => 'That could not be changed. Try again.',
        'note_delete' => 'Delete note',
        'note_confirm_delete' => 'Delete this note?',
        // ---- the desktop's spanning /notes screen — js copies of the root
        // keys above, for the same reason the block this section joins is
        // one: the desktop's `t()` reaches only this group.
        'note_title' => 'Title',
        'note_title_placeholder' => 'What is this about?',
        'note_body' => 'Note',
        'note_read_only' => 'You can read this space, so you can read its notes. Writing one needs edit rights on the space.',
        'note_workspace' => 'Workspace',
        'note_workspace_hint' => 'Where this note will be kept. A note stays in the workspace it was written in.',
        // ⚠️ THE SAME WORDS AS `app.search_pick_filter` — quick add's own
        // `BoardPanel` filter field — kept as a second key because that one
        // sits outside the `js` group and desktop's offline composer reads
        // its labels through `t()`, which only reaches this group.
        'note_board_pick_filter' => 'Type to narrow this list…',
        'note_sort' => 'Order',
        'note_sort_manual' => 'Arranged',
        'note_sort_name' => 'Name, A to Z',
        'note_sort_edited' => 'Recently edited',
        'note_pinned_only' => 'Only pinned notes',
        'note_shared_only' => 'Shared publicly',
        'notes_search' => 'Search notes',
        'notes_clear' => 'Clear',
        'notes_empty_search' => 'No note here matches what you asked for.',
        'note_folder' => 'Folder',
        'note_folder_or_new' => 'or a new folder',
        'note_contents' => 'Contents',
        'note_pick' => 'Pick a note to read it.',
        'note_pick_hint' => 'Or start a new one.',
        'confirm_title' => 'Are you sure?',
        'confirm_go' => 'Confirm',
        'confirm_cancel' => 'Cancel',

        // ---- the typed-answer dialog (prompt-dialog.js). Six buttons across
        // five files used to ask through `window.prompt`; these are the words
        // the window that replaced it says.
        //
        // ⚠️ `prompt_go` IS THE DEFAULT, NOT THE ONLY LABEL. Every call site
        // that is not saving an edit passes its own — "Create" for a thing that
        // did not exist a moment ago, "Copy" for a link being handed over —
        // because a button that says "Save" over an empty box is describing the
        // wrong act.
        'prompt_go' => 'Save',
        'prompt_create' => 'Create',
        'prompt_copy' => 'Copy',
        'prompt_add' => 'Add',
        'prompt_name' => 'Name',
        'prompt_link' => 'Link',
        'new_space_body' => 'It starts private to you. You can let others in from its settings.',
        'new_team_body' => 'A team is a group you can grant a whole space to at once.',
        // The second question on a create, for somebody in several workspaces.
        'prompt_workspace' => 'Workspace',
        'section_name_label' => 'Section name',
        // ⚠️ SAID BECAUSE THE CLIPBOARD REFUSED. This window only opens when
        // `navigator.clipboard` would not take the link, so the sentence has to
        // tell the reader what to do about it rather than pretend it worked.
        'copy_task_link_body' => 'Your browser would not take it directly. It is selected — copy it from here.',
        // The badge on a note in the search modal. Only notes carry one —
        // a search box in a task manager answers with tasks unless it says
        // otherwise.
        'result_kind_note' => 'Note',
        // The same badge on a file, in the modal's one keyboard list.
        'result_kind_file' => 'File',
        // ⚠️ A DIFFERENT SENTENCE FROM THE ONE ABOVE, because it is a
        // different act: a folder is a heading, and throwing it away keeps
        // what was under it.
        'folder_confirm_delete' => 'Delete this folder?',
        'folder_confirm_delete_cost' => 'Its notes and subfolders move up a level.',
        'note_attach_file' => 'Attach a file',
        'note_history' => 'History',
        'note_history_empty' => 'No earlier versions yet.',
        'note_version_restore' => 'Restore this version',
        'note_version_restored' => 'Version restored.',
        'note_save_as_template' => 'Save as template…',
        'note_template_name' => 'Template name',
        'note_from_template' => 'From template',
        'note_from_template_menu' => 'From template…',
        'notes_new_note' => 'New note',
        'notes_blank_note' => 'Blank note',
        'notes_import_file' => 'Import a file…',
        'notes_more' => 'More',
        'notes_move_to_folder' => 'Move to folder…',
        'notes_clear_all' => 'Clear all',
        'notes_hide_list' => 'Hide the list',
        'notes_show_list' => 'Show the list',
        'notes_remove_filter' => 'Remove filter',
        'note_template_rename' => 'Rename template',
        'note_template_delete' => 'Delete template',
        'note_template_saved' => 'Saved as a template.',
        'note_templates_empty' => 'No templates yet. Save a note as one from its menu.',
        'note_template_confirm_delete' => 'Delete this template? Notes made from it stay.',
        'note_template_visible_hint' => 'Everyone in this workspace will be able to use it.',
        'note_templates_manage' => 'Manage templates…',
        'note_templates_title' => 'Note templates',
        'note_template_edit' => 'Edit template',
        'note_template_title_label' => 'Note title',
        'note_template_body_label' => 'Content',
        'note_template_updated' => 'Template saved.',
        'folder_new_sub' => 'New subfolder',
        'folder_move_to' => 'Move to…',
        'folder_depth_limit' => 'Folders can only go three levels deep.',
        'note_editing_now' => ':name is editing',
        'note_changed_elsewhere' => ':name saved changes — yours will be kept as a copy.',
        'note_changed_elsewhere_anon' => 'Somebody saved changes — yours will be kept as a copy.',
        'note_changed_idle' => 'This note was changed elsewhere — it updates when you leave it.',
        'note_ai_summarise' => 'Summarise',
        'note_ai_rewrite' => 'Rewrite',
        'note_ai_make_tasks' => 'Make tasks from this note',
        'note_ai_insert_top' => 'Insert at top',
        'note_ai_replace' => 'Replace',
        'note_ai_menu' => 'AI',
        'note_ai_copy' => 'Copy',
        'note_ai_copied' => 'Copied',
        'note_ai_working' => 'Reading the note…',
        'rephrase_improve' => 'Improve',
        'rephrase_shorten' => 'Shorten',
        'rephrase_grammar' => 'Fix grammar',
        'rephrase_warmer' => 'Warmer',
        'rephrase_urgent' => 'More urgent',
        'rephrase_formal' => 'More formal',
        'rephrase_simpler' => 'Simpler',
        'note_backlinks' => 'Linked from',
        'desktop_folder_name' => 'Folder name',
        'desktop_folder_new' => 'New folder',
        'desktop_folder_add' => 'Add folder',
        'desktop_note_import' => 'Import',
        'desktop_note_import_hint' => 'Markdown, Word or plain text. One note per file.',
        'desktop_note_drop_hint' => 'Drop to import: Markdown, Word or plain text, one note per file.',
        'desktop_note_import_nothing' => 'Nothing there could be read as a note.',
        'desktop_folder_rename' => 'Rename the folder',
        'desktop_folder_rename_save' => 'Rename',
        'desktop_folder_delete' => 'Delete the folder',
        'desktop_folder_cancel' => 'Cancel',
        'desktop_sort_ascending' => 'Ascending',
        'desktop_sort_descending' => 'Descending',
        'desktop_sort_clear' => 'Clear sort',
        'desktop_timer_recent' => 'Recent timers',
        'desktop_timer_search' => 'Search recent timers',
        'desktop_timer_clear' => 'Clear list',
        'desktop_timer_recent_empty' => 'No recent timers yet. Start a clock from a task to add it here.',
        'desktop_timer_restart' => 'Start timer: :title',
        'desktop_timer_remove' => 'Remove from recents: :title',
        'desktop_timer_idle' => 'No timer running.',
        'desktop_timer' => 'Timer',
        'desktop_run_presence' => 'The clock you have running',
        'converted_to_note' => 'It is a note now.',
        'converted_to_space' => 'It is a space now.',
        'no_parent_options' => 'Nothing here can hold a sub-task.',
        'settings_for' => 'Settings for :name',
        'open_in_page' => 'Open as a page',
        'loading' => 'Loading…',
        'search' => 'Search',
        'search_placeholder' => 'Search spaces, tasks, notes and files…',
        'type_task' => 'Task',
        // ⚠️ FOR A BOARD CARD, and only as a fallback. task-drawer.js
        // (deleted 2026-09-18, round 5) used to take the word off the
        // drawer's own priority picker, which the server filled — this is
        // what it says when that picker is not on the page. `TaskSurface.tsx`'s
        // panel is the picker now (`priorityHeading: t('priority')`); the
        // fallback story is unchanged.
        // ⚠️ THE HEADING OF THE MENU'S PRIORITY FLYOUT, and its aria-label.
        // The four ranks below are the rows in it — the same four the
        // panel's picker and the list's cell offer, read here as
        // `priority_` + the column value.
        'priority' => 'Priority',
        'priority_urgent' => 'Urgent',
        // ⚠️ THE OTHER THREE, added for quick add's chips. The board card
        // only ever falls back to "Urgent"; a chip states whichever one was
        // typed, so a locale missing three of the four would draw the raw
        // column value — an English word, in every language.
        'priority_low' => 'Low',
        'priority_medium' => 'Medium',
        'priority_high' => 'High',
        'schedule_invalid_time' => 'Enter a time from 00:00 to 23:59.',
        'schedule_invalid_duration' => 'Enter a duration from 5 to 1440 minutes.',
        'schedule_save_failed' => 'Could not save. Your changes are still here; try again.',
        'schedule_use_value' => 'Use this value',
        // ⚠️ THE CALENDAR'S OWN VOCABULARY, BECAUSE A PHONE HAS NO `Intl` TO
        // TRUST. The web's picker asks `toLocaleDateString()` for these, which
        // answers out of whatever ICU data the browser shipped; Hermes ships
        // its own, a simulator a third, and `@piju/core/when/format` refuses
        // the question outright for exactly that reason. So the phone's month
        // grid reads them from here, projected by
        // `php scripts/build-shared-ui.php`, in the account's own language.
        'schedule_month_year' => ':month :year',
        'schedule_month_1' => 'January',
        'schedule_month_2' => 'February',
        'schedule_month_3' => 'March',
        'schedule_month_4' => 'April',
        'schedule_month_5' => 'May',
        'schedule_month_6' => 'June',
        'schedule_month_7' => 'July',
        'schedule_month_8' => 'August',
        'schedule_month_9' => 'September',
        'schedule_month_10' => 'October',
        'schedule_month_11' => 'November',
        'schedule_month_12' => 'December',
        // ⚠️ THE HEADER SLICES THESE TO TWO CHARACTERS, as the vanilla's
        // `buildWeekdayHeaders()` does. Monday is 1.
        'schedule_weekday_1' => 'Mon',
        'schedule_weekday_2' => 'Tue',
        'schedule_weekday_3' => 'Wed',
        'schedule_weekday_4' => 'Thu',
        'schedule_weekday_5' => 'Fri',
        'schedule_weekday_6' => 'Sat',
        'schedule_weekday_7' => 'Sun',
        'shared_task_unavailable' => 'This task is no longer available.',
        'shared_no_subtasks' => 'No sub-tasks yet.',
        'shared_no_attachments' => 'No attachments yet.',
        'shared_attachments_read_only' => 'File details are available. Opening files is not supported in this app yet.',
        'shared_edited' => 'Edited',
        'shared_open_file' => 'Open file',
        'shared_file_opening' => 'Opening…',
        'shared_file_open_failed' => 'That file could not be opened.',
        'shared_file_gone' => 'That file is not there any more.',
        'shared_file_refused' => 'This phone may not open that file.',
        'shared_file_unpaired' => 'This phone is no longer paired.',
        'shared_file_share' => 'Share',
        'shared_file_no_preview' => 'This kind of file cannot be shown here. Share it to open it in another app.',
        'shared_file_remove' => 'Remove this file',
        'shared_file_remove_confirm' => 'Remove it — there is no undo',
        'shared_file_remove_failed' => 'That file could not be removed.',
        'shared_subtasks_count' => ':done of :total complete',
        'shared_profile_language_hint' => 'The language of supported app screens, web pages and email.',
        'shared_profile_use_phone' => 'Use this phone’s',
        'shared_notes_empty' => 'No notes yet.',
        'shared_today_heading' => 'Today',
        'shared_today_empty' => 'Nothing is due today.',
        'shared_waiting_heading' => 'Waiting on you',
        'shared_group_overdue' => 'Overdue',
        'shared_group_week' => 'This week',
        'shared_group_later' => 'Later',
        'shared_open_one' => ':count open',
        'shared_open_count' => ':count open',
        // ⚠️ THE ROOT `scope_*` KEYS' OWN WORDING, COPIED NOT REWRITTEN, and
        // `TranslationsAgreeTest` holds the two copies together. The root
        // three are the product's words for `MyTaskQuery::SCOPES` — the list
        // view already heads its lane with `app.scope_assigned` — and PijuT
        // and the shared/mobile projection reach only the `js` group.
        'scope_all' => 'All tasks',
        'scope_assigned' => 'Assigned to me',
        'scope_personal' => 'Personal tasks',
        // ⚠️ SAID, RATHER THAN DRAWN AS AN EMPTY LIST. Each half of My tasks
        // rests on something the server sends and an older one does not: which
        // space is the reader's own, and who the reader is. A short list with
        // no explanation is the client asserting the reader has no work.
        // Neither sentence promises a sync will fix it, because for the first
        // one it will not — the server has to be up to date.
        'shared_mine_personal_unknown' => 'Your own space is not in this list yet — this device has not been told which one it is.',
        'shared_mine_assigned_unknown' => 'What is assigned to you is not in this list yet — this device has not been told who you are.',
        // ⚠️ COPIED FROM THE ROOT `home_files`/`home_mentions`/`home_none_*`
        // KEYS, NOT A REWRITE. Those stay where Blade's `__('app.home_files')`
        // reads them; PijuT and the shared/mobile projection only reach the
        // `js` group, so the phone's own Files/Mentions cards need their own
        // copy of the same wording here — `dev-docs/2026-09-21-web-
        // components-on-the-phone.md` batch 1.
        'shared_home_files_heading' => 'Latest files',
        'shared_home_files_empty' => 'No files added lately.',
        'shared_home_mentions_heading' => 'You were mentioned',
        // ⚠️ AND THIS ONE IS NOT `home_none_mentions`'s WORDING, DELIBERATELY.
        // The web card reads `mentioned`/`note_mentioned` alerts
        // (`OverviewDigest::mentions()`); the shared/mobile projection
        // (`packages/core/view/homeCards.ts`) scans the comment bodies this
        // device has synced, which is the only mention source a phone holds.
        // A reader named in a NOTE — or before this device's comment cursor —
        // is named without this card knowing, so "Nobody has named you lately"
        // would be a statement this client cannot make. The sentence says what
        // it can see instead.
        'shared_home_mentions_empty' => 'No comment on this device names you. Mentions in notes are not searched here.',
        // `home_show_more`'s own two forms, split the way `shared_open_one`/
        // `shared_open_count` already split `open_count` — Laravel's plain
        // `singular|plural` choice has no route into a JS `trans_choice`.
        // ⚠️ THE ROOT `home_approvals`'s OWN WORDING, COPIED NOT REWRITTEN —
        // the same reason the files/mentions keys above are copies: PijuT and
        // the shared/mobile projection reach only the `js` group, and Blade's
        // `__('app.home_approvals')` must keep reading the root key.
        'shared_home_approvals_heading' => 'Waiting on your approval',
        // ⚠️ THE WEB CARD HAS NO EMPTY SENTENCE — `HomeScreen::cardDeclines()`
        // drops it from the page instead, because Home draws ten cards there
        // and ten "nothing here" lines are noise. The phone draws a handful of
        // sections and every other one of them answers ("Nothing is due
        // today."), so a section that vanished would read as a bug. It is
        // shown only once a sync has answered on this device — see
        // `HomeScreen.tsx`'s own gate — so it is never a claim made by a phone
        // that has read nothing.
        'shared_home_approvals_empty' => 'Nothing is waiting for your approval.',
        // ⚠️ THE SAME CARD, ON A DEVICE THAT DOES NOT KNOW WHO IS READING IT.
        // `homeApprovals()` drops the assignee filter rather than the rows when
        // there is no stored identity (a server with no `/api/v1/people` never
        // lands one at all), so the list is everyone's and the heading may not
        // say "yours". Two keys rather than one conditional sentence, because
        // "your" is not a word every language drops from the same place.
        'shared_home_approvals_heading_any' => 'Waiting for approval',
        'shared_home_approvals_empty_any' => 'Nothing is waiting for approval.',
        'shared_home_show_more_one' => 'Show :count more',
        'shared_home_show_more_count' => 'Show :count more',
        'task_row_pending' => 'Waiting to sync',
        'task_row_read_only' => 'Read-only',
        'type_milestone' => 'Milestone',
        'type_approval' => 'Approval',
        'approve' => 'Approve',
        'approval_approved' => 'Approved',
        'approval_changes_requested' => 'Changes requested',
        'approval_rejected' => 'Rejected',
        'new_label' => 'New label…',
        'unassigned' => 'Unassigned',
        // ⚠️ THE PICKER SEARCHES ONLY WHERE THERE IS SOMETHING TO SEARCH —
        // the rule the user set on 2026-09-10: a space with more than ten
        // members gets a search box over the faces, a smaller one just shows
        // them. Blade's own assignee menu has no box at all, so these two are
        // new wording rather than a port. Kept apart from `people_search` /
        // `people_no_match`, which are the drawer's WATCHER picker and say a
        // different thing ("who can see this task").
        'assignee_search' => 'Find somebody…',
        'assignee_no_match' => 'Nobody by that name.',
        // Said on the drawer's section picker when the task is in a section this
        // space's list does not hold — a disabled option, so the panel states
        // the task's own answer rather than silently drawing "No section".
        'board_home' => 'Home space',
        'board_make_home' => 'Make this the home space',
        'board_remove' => 'Remove from this space',
        'board_added' => 'Added to :name',
        'board_removed' => 'Removed from :name',
        'board_home_set' => ':name is now the home space',
        'board_none_left' => 'No other space to add it to.',
        'board_no_match' => 'No space by that name.',
        'label_no_match' => 'No label by that name.',
        'no_labels_add_below' => 'No labels. Add one below',
        'no_labels_in_space' => 'No labels available in this space',
        // The two headings in a My tasks row's label menu. Only ever drawn
        // together: a reader with no personal labels sees one ungrouped list.
        'labels_board' => 'Space labels',
        'labels_mine' => 'My labels',
        'no_colleagues_in_space' => 'No colleagues available in this space',
        'collaborators_need_space' => 'Add to a space first to allow adding collaborators',
        'board_confirm_assignee' => ':names will no longer be able to see this task.',
        'board_remove_title' => 'Take it off this space anyway?',
        'board_remove_go' => 'Take it off',
        'board_confirm_yes' => 'Remove anyway',
        'board_confirm_no' => 'Keep it',
        'board_others' => '+:count more',
        // The day agenda's fold strips and its day-jump aria-label — root
        // group only until now (`:1653-1656`, `:1710`), which no browser
        // `PijuT` reaches. Same words, copied for the phone's own agenda.
        'show_earlier_hours' => 'Earlier hours',
        'hide_earlier_hours' => 'Hide earlier hours',
        'show_later_hours' => 'Later hours',
        'hide_later_hours' => 'Hide later hours',
        'open_day' => 'Open :date',
        // ⚠️ THE PLACE MENU AND THE RESIZE GRIP, COPIED INTO THIS GROUP RATHER
        // THAN SHARED. The six sit in the root group already, where the Blade
        // drawer reads them — the browser is only ever handed the `js` block,
        // so `TaskPanelHost.tsx` had six English literals and a `TODO(lang)`
        // beside each until this round. Same words, on purpose: two spellings
        // of one menu is two menus to learn.
        'place_where' => 'Where to show this',
        'place_split' => 'Split view',
        'place_side' => 'Side panel',
        'place_centre' => 'Centred',
        'place_window' => 'Window',
        'place_page' => 'Open as page',
        'drawer_resize' => 'Drag to resize the panel',
        // The sentence the panel holds while it is PRIMED — open, docked and
        // empty, which is how the day agenda draws it from the first paint
        // (`drawer-prime.js`). The same words as the top-level key of this name:
        // the browser is only ever handed this block, so a root key the vanilla
        // drawer reads is unreachable from `TaskPanelHost.tsx` without this line.
        'drawer_pick_a_task' => 'Select a task to preview',
        // The aria-label on each space row's column picker. There is a
        // top-level `section` too, which the Blade label used to carry —
        // the browser is only given this block, so the two are separate
        // entries for the same word rather than one shared.
        'add_to_board' => 'Add to space',
        'section' => 'Section',
        'section_unknown' => 'Section not in this space',
        // The inline "add to space" popover's own search field and its
        // ticked "include sub-tasks" question — the same words as the
        // top-level `board_name`/`include_subtasks`, entered here too
        // because the browser is only ever handed this block.
        'board_name' => 'Space name',
        'include_subtasks' => 'Include sub-tasks',
        // Said under the title in the drawer, where the space would otherwise be
        // named — "My tasks" reads as a heading there, not as an answer.
        'personal_task' => 'Personal task',
        'due' => 'Due',
        'completed' => 'Completed',
        'reopen' => 'Reopen',
        // The comments/activity sort button. The word is the STATE —
        // which end of the history is at the top — and `sort_order`
        // is the accessible name it is folded into.
        'oldest_first' => 'Oldest',
        // The fields section's own search, drawn only on a space with
        // enough of them to get lost in. Blade reads both of these
        // through `tasks.js.*`, so they live here rather than at the top
        // level: one entry, one wording, whichever side draws it.
        'search_fields' => 'Search fields…',
        // The people popover at the top of the drawer. `add_people` names
        // the + beside the stack; Blade reads both of those through
        // `tasks.js.*`, so they live in this block rather than at the top
        // level — one entry, one wording, whichever side draws it.
        'add_people' => 'People on this task',
        'people_search' => 'Add somebody…',
        'people_no_match' => 'Nobody by that name can see this task.',
        // The word over the shortlist the popover opens on: who this reader
        // last put on a task, anywhere. Names what the rows under it ARE —
        // without it a handful of faces reads as "the people who can see
        // this", which is what the search below produces and a different
        // claim entirely.
        'people_recent' => 'Recently added',
        // The Access popover: who can read this task, and through which
        // spaces. `TaskDetailView.tsx` now draws the whole of it — the
        // title, the caveat, the two foot buttons and the rows alike, all
        // still reading `tasks.js.*`. Blade drew the title/caveat/buttons and
        // task-drawer.js the rows until round 5 (2026-09-18) deleted it.
        //
        // ⚠️ `access_partial` IS DRAWN WHETHER OR NOT ANYTHING IS HIDDEN. The
        // list holds only spaces this reader may see, and a caveat that
        // appeared only when there was something to hide would be the
        // disclosure it exists to avoid.
        // The merge dialog — `TaskDialogs.tsx`'s own `MergeDialog` now, still
        // reading `tasks.js.*`. Blade used to draw the chrome and
        // task-drawer.js the numbers, until both went with round 5
        // (2026-09-18).
        //
        // ⚠️ `merge_bin_note` IS SHOWN EVERY TIME, not only when there is a
        // thread to lose: restoring the absorbed task gives back its title and
        // its history and none of the conversation, and that is the one thing
        // about a merge a reader cannot work out from the counts above it.
        'merge_duplicate' => 'Merge duplicate…',
        'merge_search' => 'Find the duplicate…',
        'merge_no_match' => 'No task by that name can be merged into this one.',
        'merge_sentence' => '«:absorbed» will be emptied into «:survivor» and sent to the bin.',
        'merge_bin_note' => 'Restoring it later gives back the task, not the conversation.',
        'merge_swap' => 'Keep «:title» instead',
        'merge_back' => 'Pick another',
        'merge_confirm' => 'Merge',
        'merge_nothing_moves' => 'Nothing to move — it is empty.',
        'merge_done' => 'Merged. :count moved.',
        'merge_failed' => 'Could not merge these two.',
        'merge_comments' => ':count comment|:count comments',
        'merge_attachments' => ':count file|:count files',
        'merge_subtasks' => ':count sub-task|:count sub-tasks',
        'merge_minutes' => ':count logged',
        'merge_labels' => ':count label|:count labels',
        'merge_fields' => ':count field answer|:count field answers',
        'merge_followers' => ':count person following|:count people following',
        'merge_spaces' => ':count space|:count spaces',
        'merge_dependencies' => ':count dependency|:count dependencies',
        'merge_recurrence_stops' => 'Its repeat rule will stop.',
        'access' => 'Who can see this',
        'access_title' => 'Who can see this task',
        'access_partial' => 'Spaces you cannot see are not listed here.',
        'access_readers' => ':count who can read',
        'access_none' => 'This task is on no space you can see.',
        'access_failed' => 'Could not read who can see this.',
        // ⚠️ NOT `access_failed` ABOVE. That one is the task drawer's, and
        // it says "this" about a task; the space header asks the same
        // question about the space, and one string cannot be both.
        'space_access_failed' => 'Could not read who can see this space.',
        'space_settings_failed' => 'Could not open the settings.',
        'space_saved' => 'Saved',
        'space_name_needed' => 'A space needs a name.',
        'space_role_owner' => 'Owner',
        'space_role_editor' => 'Editor',
        'space_role_commenter' => 'Commenter',
        'space_role_viewer' => 'Viewer',
        'space_share_off' => 'Take off the list',
        'space_shared_partly' => 'The space was created, but :count of the teams and people you named could not be added.',
        'people_leave' => 'Leave this task',
        'people_remove' => 'Take :name off',
        'no_field_matches' => 'No field by that name.',
        // The Add-to-space picker's last group, for spaces no team grants —
        // the same words `app.no_team` says on /spaces, which groups the same
        // way. Repeated here rather than read from the root group, which the
        // browser is never handed.
        'no_team' => 'Not tied to a team',
        'newest_first' => 'Newest',
        'sort_order' => 'Order: :order first',
        'no_comments' => 'No comments yet.',
        // ⚠️ THE WORD IS WHAT THE PRESS WILL DO, not what the comment
        // currently is: these two label a BUTTON, unlike `comment_pinned`
        // below, which labels the state a chip is drawn from.
        'comment_pin' => 'Pin to top',
        'comment_unpin' => 'Unpin',
        'comment_pinned' => 'Pinned',
        'comment_pinned_by' => 'Pinned by :name',
        'personal_note' => 'Personal note',
        'personal_note_hint' => 'Only you can see this',
        'comment_copy_link' => 'Copy comment link',
        'comment_link_copied' => 'Link copied',
        // ⚠️ IT SAYS WHAT TO DO INSTEAD. `navigator.clipboard` is unavailable
        // on any page not served over HTTPS, and a copy button that fails
        // silently there is worse than no button.
        'comment_link_copy_failed' => 'Could not copy the link. Open the comment as a page and copy the address from the bar.',
        'comment_more' => 'More',
        'comment_add_reaction' => 'Add reaction',
        // The task detail panel's own two (page 10): the caption over a
        // comment's mention list, and the name drawn in place of one whose
        // author account no longer resolves.
        'comment_mentioned' => 'Mentioned',
        'comment_unknown_author' => 'Deleted user',
        // ⚠️ FIX BATCH V5 — THE COMMENT EDITOR'S OWN TWO WORDS, and not the
        // `js` group's existing `publish_save`/`bulk_cancel`: a key names the
        // act it belongs to, and reusing another screen's would put this box
        // at the mercy of a rewording nobody here would see.
        // `task-detail.blade.php:1609-1612` is where the vanilla draws them.
        'comment_edit_save' => 'Save',
        'comment_edit_cancel' => 'Cancel',
        // ⚠️ NAMES, NOT A COUNT, for the reason `someone_typing` above is: the
        // chip already shows the number, and who nodded is the fact somebody
        // hovers one to learn.
        'comment_reacted_by' => ':names reacted with :emoji',
        // ⚠️ THE CHIP'S NUMBER IS STILL THE TRUE TOTAL. This tail is
        // about the NAMES, which the payload caps — see
        // TaskController::REACTION_NAMES.
        'comment_reacted_and_more' => ':names and :count more',
        // ⚠️ SHOWN ONLY WHEN THE LIST HIT THE CAP, and the number comes from
        // TaskTimeline::LIMIT rather than being written twice.
        'timeline_capped' => 'Only the last :count entries are shown.',
        // ⚠️ NAMES, NOT A COUNT. "2 people are writing" is a sentence nobody
        // can act on; the names tell the reader whether to wait, which is the
        // only decision this line exists to inform.
        'someone_typing' => ':names is writing…|:names are writing…',
        'someone_editing_description' => ':names is editing the description…|:names are editing the description…',
        'delete_field_confirm' => 'Delete this field?',
        'delete_field_cost' => 'Its answers go with it, on every task.',
        'choices_gone_confirm' => 'Save this change to the choices?',
        'choices_gone_body' => 'Dropping or renaming a choice takes it off every task that answered it.',
        'choices_gone_go' => 'Save',
        'select_needs_choices' => 'A dropdown needs at least one choice.',
        'when_today' => 'Today',
        'when_tomorrow' => 'Tomorrow',
        'when_yesterday' => 'Yesterday',
        // ⚠️ THE BROWSER'S HALF OF tasks.days_late. Moving a date on the front
        // page rewrites the badge beside it, and a badge left saying "3 days
        // late" next to a control now reading "Today" is the page
        // contradicting itself in one glance.
        'days_late' => ':count day late|:count days late',
        // The foot of the front page, whose label swaps as the mode does.
        'home_customise' => 'Customise',
        // The toast when an add is refused and the server said nothing usable —
        // a 500 answers with HTML, not JSON. See home-space-card.js.
        'space_card_refused' => 'That space is no longer available to you.',
        'home_arrange_done' => 'Done',
        // The question the reset asks before it throws an arrangement
        // away. It is the one press on the front page that pressing
        // again does not undo. See home-arrange.js.
        'home_reset_confirm' => 'Reset the widgets?',
        'home_reset_body' => 'Every widget goes back where it started, including the ones you have taken off, and the space cards point at the spaces you have pinned. Your quick links are left alone.',
        'home_reset_go' => 'Reset',
        // And the same question about the bar. Two presses, never one:
        // a card is a box of work and a link is a door, and one reset for
        // both would be a press nobody makes twice. See home-links.js.
        'home_reset_links_confirm' => 'Reset the quick links?',
        'home_reset_links_body' => 'The bar goes back to the links everybody starts with, including any you have taken off. Your widgets are left alone.',
        // ⚠️ THE BROWSER REDRAWS THIS SENTENCE, so it needs its own entry
        // here even though the SERVER renders the same one. Taking the last
        // link off happens in the DOM — no reload — and without a line the
        // bar would simply be gone, which reads as the feature having broken
        // rather than as the reader's own doing. See home-links.js.
        'home_link_empty' => 'No quick links. Press Customise to put some back.',
        // ⚠️ NO PIPE HERE. window.t() substitutes `:params` and does NOT
        // select a plural form — a `one|many` string would reach the toast
        // with the pipe in it. The colon form needs no agreement.
        'shift_done' => 'Rescheduled: :count',
        'delete_space_confirm' => 'Delete this space and everything in it?',
        'space_template_saved' => 'Template saved.',
        'space_template_deleted' => 'Template deleted.',
        'delete_template_confirm' => 'Delete this template?',
        'use_space_template' => 'Use template',
        'delete_space_body' => 'Archiving keeps it and hides it instead.',
        'follow' => 'Follow',
        'following' => 'Following',
        'edit' => 'Edit',
        'confirm_move_space' => 'Move this task to another space?',
        'confirm_move_space_cost' => 'Its section and its position are lost, and its sub-tasks go with it.',
        'confirm_move_space_go' => 'Move',
        'add_description' => 'Add a description…',
        'add_label' => 'Add a label…',
        // The inline label picker's own "make one" form — a name and a
        // colour, the same words as the top-level `label_name`/`colour`,
        // entered here too because the browser is only ever handed this
        // block. The submit button reuses `prompt_add` rather than a
        // second "Add".
        'label_name' => 'Label name',
        'colour' => 'Colour',
        // Offered by the drawer's label picker when what was typed matches
        // nothing. The name goes into the "new label" form, where a colour
        // is chosen, rather than becoming a label on the spot.
        'create_label_named' => 'Create “:name”',
        // Said by the same picker when the search found nothing AND there is
        // nothing to make: the name is a label the task already carries, so
        // it is filtered out of the list rather than missing from the board.
        'label_already_here' => 'Already on this task',
        'assignee_short' => 'Assignee',
        // ⚠️ THE GRID LABEL'S OWN WORD, WHICH IS NOT `assignee_short`.
        // `task-detail.blade.php:532` labels the drawer's assignee row with
        // `__('app.assignee')`, and in Italian that is "Assegnatario" where
        // `assignee_short` is "Responsabile" — two different words for the
        // same row if the React panel borrows the shorter one. Same value as
        // the top-level `assignee` in each locale, copied rather than
        // reworded. `assignee_short` keeps its own job: the suffix on a face
        // in the head's stack (`task-drawer.js:2533-2534`) and the mark
        // beside the assignee in the people popover.
        'assignee' => 'Assignee',
        // The phone's assignee field, two rows beside the disc: this over the
        // name, smaller and greyer — never `assignee` above, which labels a
        // picker/column heading rather than a value being shown.
        'assigned_to' => 'Assigned to',
        'collaborators' => 'Collaborators',
        'add_collaborator' => 'Add collaborator',
        'link_address' => 'Address',
        'no_description' => 'No description.',
        'remove_label' => 'Remove label',
        'delete' => 'Delete',
        'uploading' => 'Uploading…',
        'delete_section_confirm' => 'Delete this section?',
        'delete_section_cost' => 'Its tasks move to No section.',
        'delete_label_confirm' => 'Delete this label?',
        'delete_label_cost' => 'It comes off every task carrying it.',
        // ⚠️ THE SAME TWO WORDS THE PAGE USES, repeated into this group
        // because window.t() resolves against it alone — the dependency
        // picker's <optgroup> headings are drawn in the browser. A second
        // spelling of "No section" is a menu that disagrees with the board
        // beside it.
        'unsectioned' => 'No section',
        'section_pick_hint' => ':name — click to change',
        'subtasks' => 'Sub-tasks',
        'blocked_by_add' => 'Add something it waits for…',
        'depends_removed' => 'No longer blocked by that',
        'depends_remove' => 'Remove this blocker',
        'depends_cycle' => 'That would make a loop',
        // ⚠️ THE TASK DETAIL PANEL'S OWN TWO HEADINGS (page 10), matching
        // `blocked_by`/`blocking` at the top level verbatim — the same
        // sub-labels the old drawer already draws over these two lists
        // ("Blocked by"/"Blocks" on every client since 2026-09-25, owner's
        // call; the old "Waiting for" wording is retired). `dependency_add`/`dependency_remove`
        // are new: a generic ⊕/✕ pair shared by both sections, where the old
        // drawer's own add is one direction only and its other has none.
        'dependency_blocked_by' => 'Blocked by',
        'dependency_blocking' => 'Blocks',
        'dependency_add' => 'Add',
        'dependency_remove' => 'Remove',
        'depends_blocked_confirm' => 'This is still blocked by :count unfinished task.|This is still blocked by :count unfinished tasks.',
        'confirm_complete_title' => 'Complete it anyway?',
        'confirm_complete_go' => 'Complete',
        'depends_blocked_row' => 'Blocked by something unfinished',
        // ⚠️ THE SAME SENTENCE AS THE ROW'S OWN `blocked_flag` ABOVE, and it
        // has to be: web/completeToggle.ts rewrites the chip's tooltip when the
        // count changes, and a marker whose words differ from the ones PHP
        // rendered on the row beside it reads as two different facts.
        'blocked_flag' => 'Blocked by :count unfinished task|Blocked by :count unfinished tasks',
        'gantt_subtasks_deeper' => '{1} 1 more inside|[2,*] :count more inside',
        'gantt_summary_of' => 'Spans its sub-tasks',
        'gantt_links_undrawn' => '{1} 1 link that is not drawn here|[2,*] :count links that are not drawn here',

        /*
         * ⚠️ TWO MORE ROW/HEADING WORDS THE `js` GROUP WANTED. Work surfaces
         * page 11 draws both in the browser: `done_section` is the tooltip on a
         * section heading's done flag (`list.blade.php:909`), and `sections`
         * names the static section chip a `/mine` row wears for a space the
         * reader does not arrange (`list-row.blade.php:426`'s
         * `aria-label="{{ __('app.sections') }}: {name}"`) — which that
         * partial's own comment calls "the only place the section is written
         * at all" on this page. Both were top-level keys only, and a `js` key
         * missing from all three locales renders as its own name with every
         * test still green.
         */
        'done_section' => 'Completes tasks dropped here',
        'sections' => 'Sections',

        /*
         * ⚠️ THE WORKSPACE LENS'S TWO SENTENCES, so a React toolbar can say
         * them. `app.partials.workspace-lens` composes both server-side from
         * `request()->query()`; work surfaces page 11 rebuilds that strip in
         * the browser (the wire ships `workspaceLens`/`workspaces`, not a
         * finished note), so the words have to be reachable from there. Both
         * were top-level keys only, and `t()` renders a missing one as its own
         * name with every suite still green — which is what "Showing :name
         * only." was about to become on screen.
         */
        'workspace_lens_narrowed' => 'Showing :name only.',
        'workspace_lens_clear' => 'Show every workspace',

        /*
         * ⚠️ A CHECKBOX FIELD'S TWO WORDS, so a custom column can say "Yes"
         * rather than "1". Work surfaces page 11: `field-cell.blade.php` draws
         * a templated field through `TaskFieldService::display()`, which
         * returns the raw value for text/number/select — correct, those ARE
         * their own display value — and swaps a checkbox's `'0'`/`'1'` for
         * these two. The wire ships `fieldValues` raw (one string per answer,
         * not one rendered sentence per cell), so the swap happens in the
         * browser and the words have to be reachable from there. Both were
         * top-level keys only, and a `js` key missing from all three locales
         * renders as its own name with every test still green.
         */
        'field_yes' => 'Yes',
        'field_no' => 'No',

        /*
         * ⚠️ FOUR ROW WORDS THE `js` GROUP WAS MISSING, and `on_boards` is the
         * one that shows it was an oversight rather than a decision: its exact
         * sibling `blocked_flag` — the other count-bearing chip on the same
         * list row — has been here all along. Work surfaces page 11 needs all
         * four in the browser because `/mine`'s React list draws the shared-space
         * badge, the repeat chip, the promoted-parent chip and the "only me"
         * visibility cell itself, and a `js` key missing from all three locales
         * renders as its own name with every test still green.
         *
         * The COLUMN HEADINGS this row also needs (`tasks`, `task_visibility`,
         * `workspace`) are deliberately NOT here: they arrive already translated
         * on `columns[].label` from App\Services\Mine\MineScreen, which is
         * where a sentence that cannot change before the server speaks again
         * belongs.
         */
        'repeat' => 'Repeat',
        'on_boards' => '{1} On 1 space|[2,*] On :count spaces',
        'subtask_of' => 'Sub-task of :name',
        'visibility_only_me' => 'Only me',
        // ⚠️ THE SAVE SAYING SO WHILE IT HAPPENS, and it is only ever drawn in
        // one place: the line under a note's heading. A note writes itself many
        // times while it is being typed, so this is a word in the furniture and
        // never a notification — a toast per pause would be the module shouting
        // at somebody for writing.
        'saving' => 'Saving…',
        'saved' => 'Saved',
        'save_failed' => 'Could not save',
        // ⚠️ THE DETAIL SWITCH NAMES THE STATE, NOT THE ACTION — the same
        // reading the view switcher's own button makes. So these are the two
        // CHARTS, and they are the words already on the tab and in the saved
        // view picker: one vocabulary, whichever control is saying it.
        // gantt-detail.js reads them; the markup draws `gantt_view` before any
        // script runs, because the server sends the full chart.
        'timeline_view' => 'Timeline',
        'gantt_view' => 'Gantt',

        // A write that never left the machine. Read by web/offline/offline.ts,
        // which picks the half it needs: PijuT substitutes :count but
        // knows nothing about Laravel's `|`, so both halves are given to it
        // and the script splits them.
        'outbox_pending' => ':count change saved on this device, waiting for the network.|:count changes saved on this device, waiting for the network.',
        'outbox_parked' => ':count change is waiting for you to sign in again.|:count changes are waiting for you to sign in again.',
        'outbox_refused' => ':count change could not be saved and was dropped.|:count changes could not be saved and were dropped.',
        // ⚠️ WHAT THE DRAWER SAYS INSTEAD OF "Saved" WHEN THE EDIT WAS ONLY
        // QUEUED. The three above are the pill, which speaks for the whole
        // queue; this one is the status line under the panel the reader is
        // looking at, and "Saved" over a write that has not left the machine is
        // the sentence somebody closes their laptop on.
        'outbox_saved_here' => 'Saved on this device, waiting for the network.',
        // ⚠️ THE WORD FOLLOWED THE BEHAVIOUR. This used to be `outbox_dismiss`
        // — "Dismiss" — on a press that threw the reader's work away. It opens
        // the tray now, and a control that says "Dismiss" must never be the one
        // that discards something the reader has not seen.
        'outbox_review' => 'Review what was not saved',

        // The tray that press opens: what was refused, what the server holds
        // instead, and the two answers. Read by web/offline/offline.ts.
        'conflict_tray_title' => 'Changes that were not saved',
        'conflict_tray_close' => 'Close',
        // Which write it was. The act, then the task — or, for a task that was
        // never made, the title the reader typed into the composer.
        'conflict_task' => 'Task #:id',
        'conflict_act_complete' => 'Completing',
        'conflict_act_reopen' => 'Reopening',
        'conflict_act_create' => 'Creating',
        'conflict_act_move' => 'Moving',
        'conflict_act_delete' => 'Deleting',
        'conflict_act_edit' => 'An edit',
        'conflict_yours' => 'You wrote',
        'conflict_theirs' => 'Now on the server',
        // A field with nothing in it is said in words: drawn as the empty
        // string it reads as a rendering fault rather than as an answer.
        'conflict_empty' => '(empty)',
        'conflict_keep_mine' => 'Keep mine',
        'conflict_keep_theirs' => 'Keep theirs',
        'conflict_kept_mine' => 'Your value was saved.',
        'conflict_kept_theirs' => 'You kept the value on the server.',
        'conflict_sending' => 'Sending…',
        'conflict_send_failed' => 'That could not be sent. It is still here.',
        'conflict_moved_again' => 'It changed again while you were deciding.',
        // Both halves, like the pill's three above: the script splits them.
        'conflict_applied' => ':count other field of this change was saved.|:count other fields of this change were saved.',
        // The two refusals that carry no per-field verdict: one the server
        // turned down flat, one it never answered at all.
        'conflict_exhausted' => 'This never reached the server, and the queue stopped trying.',
        'conflict_refused' => 'The server would not accept this.',
        'conflict_forget' => 'Let it go',
        'conflict_discard_hint' => 'Nothing still in this list was saved. Discarding lets it go for good.',
        'conflict_discard_all' => 'Discard :count change|Discard :count changes',

        // The columns the tray can put words to. Anything else is drawn as the
        // column name itself — a map that had to be complete would be wrong,
        // silently, the week a column was added. The id-valued columns are left
        // out on purpose: `assigned_to` conflicts as two numbers, and calling
        // that "Assignee" asks a question the answer cannot settle.
        'conflict_field_title' => 'Title',
        'conflict_field_description' => 'Description',
        'conflict_field_priority' => 'Priority',
        'conflict_field_due_date' => 'Due date',
        'conflict_field_due_time' => 'Time',
        'conflict_field_start_date' => 'Start date',
        'conflict_field_duration_minutes' => 'Length',
        'conflict_field_source_url' => 'Source link',

        // The banner on a page the service worker served from its cache.
        // Read by tasks/offline-view.js.
        //
        // ⚠️ IT USED TO SAY "Ticking a task off still works — anything else
        // waits", and that was true when the tick was the only write the outbox
        // held. Phase 7 holds six — complete, reopen, create, edit, move,
        // delete — so the old sentence now UNDERSELLS the page: a reader told
        // that only the tick works does not try to write down the thing they
        // came here to write down.
        'offline_banner' => 'You are offline. What you change here is saved on this device and sent when you are back.',
        // ⚠️ THE ONE THING A READER CANNOT SEE FOR THEMSELVES, and the web's
        // offline has to say it out loud. The service worker holds the pages
        // this reader has OPENED; a space they have never visited is not stale
        // here, it is absent — and its link looks like every other link until
        // it is pressed. "Everything, offline" is what the phone is for.
        'offline_limit' => 'Pages you have not opened are not here — open them before you lose signal.',
        'offline_age_now' => 'This page is as the server last sent it.',
        'offline_age_minutes' => 'This page is a few minutes old.',
        'offline_age_hours' => 'This page is a few hours old.',
        'offline_age_days' => 'This page is more than a day old.',
        // ⚠️ SOMEBODY ELSE'S EDIT, ARRIVING WHILE THE PANEL IS OPEN. The
        // panel (`TaskSurface.tsx`, the drawer's successor since round 5,
        // 2026-09-18) re-fetches the task when live.js hears that a space it
        // is on moved, so prose can change under a reader who did nothing —
        // this is the line that tells them why, and it must not read as
        // their own save.
        'live_updated' => 'Updated by a colleague',
        // And the same pull refused. Deliberately not save_failed: the reader
        // saved nothing, and being told a save failed sends them looking for
        // work of their own to redo.
        'live_refresh_failed' => 'Could not refresh this task',
        // ⚠️ THE OTHER HALF OF A ROW'S DEADLINE. schedule-cell.js FETCHES the
        // task before it opens the "when" panel over a list row — a cell knows
        // a day and the panel commits five fields — so the press has a failure
        // of its own, before anything has been asked to save.
        'load_failed' => 'Could not load',
        // ⚠️ THE SAME TWO ABBREVIATIONS AS `duration_unit_*` ABOVE, and they
        // must stay the same: a block is re-labelled on every frame of a
        // resize — agenda.js's own job before it was deleted (2026-09-18,
        // round 5), `ClockHost.tsx`'s now — so the length the handle writes
        // has to be the one the server would have written for the same
        // number. The `js` group is what window.t() resolves against.
        'duration_unit_hour' => 'h',
        'duration_unit_minute' => 'm',
        // Dragging a bar — work that lasts more than one day — to another week,
        // or dragging one of its ends to change how long it runs.
        // `calendar-span.js` did this before it was deleted (2026-09-18,
        // round 5); see `web/app/mine/spanDrag.ts` now, which ports it
        // line-for-line (its own top docblock says so).
        'span_move_failed' => 'Could not move that',
        // Dropping a bar onto an hour on a day it merely crosses — agenda.js's
        // own condition before it was deleted (round 3, `697834c1`), see
        // `agendaDrag.ts` now. Its dates are the task's own, not this day's.
        'span_not_on_a_clock' => 'Work that runs across days is scheduled from the task itself.',

        // ---- time blocks, once the agenda draws them live (phase 4).
        //
        // ⚠️ `time_block` IS HERE AS WELL AS AT THE TOP LEVEL, the arrangement
        // `row_menu` and `new_task` already have: the composer's toggle is
        // built in JavaScript, and window.t() resolves against this block
        // alone. The top-level copy is what the chip partial's glyph says.
        'time_block' => 'Time block',
        'time_block_new' => 'New time block',
        // The group of two buttons above the composer's input, for a reader
        // who cannot see which of them is lit.
        'compose_mode' => 'What this makes',
        // ---- the right-click menu on a block. Its own four rows, because a
        // block is not a task: it has no priority, no assignee, no drawer,
        // and completing one says nothing about the task it plans time for.
        // ⚠️ THE TICK'S OWN LABEL, and it is the same sentence the top-level
        // key says — a block has nothing else in its markup saying it is
        // finished, so the mark carries an aria-label where every other mark
        // on a chip carries a plain title. Here because web/menu/row.ts draws
        // that tick itself when a block is ticked from the menu, on a page
        // that never reloads to be given the server's copy.
        'time_block_done' => 'Completed',
        'time_block_mark_done' => 'Mark done',
        'time_block_mark_undone' => 'Mark not done',
        // ⚠️ THE ONE ROW ON THIS PANEL THAT TOUCHES THE TASK, and the label
        // has to say so: everything else here is a claim on the reader's own
        // hours, and finishing the work is a fact the whole space sees. Drawn
        // only where the chip carries `data-block-task-do` — the block names
        // a task that is still open and that this reader may edit.
        'time_block_mark_done_complete' => 'Mark done and complete',
        // The block's own tick landed; only the task write did not. Said
        // rather than swallowed, because the reader is looking at a struck-
        // through block and would otherwise read it as both halves having
        // happened.
        'time_block_task_complete_failed' => 'Time block marked done, but the task could not be completed.',
        // Only drawn where the block carries `data-block-open` — a bare block
        // has no task, and a task the reader has lost sight of has no link.
        'time_block_open_task' => 'Open task',

        // ---- A Google Calendar event, which stopped being a link out.
        //
        // ⚠️ THE CHIP USED TO BE AN `<a>` TO calendar.google.com, so the only
        // answer this product had to "what is this meeting?" was somebody
        // else's website and the loss of the month the reader was looking at.
        // Everything below already sat in the cache the grid is drawn from.
        // The way out to Google is still offered — as one row, and as a button
        // on the panel — because the meeting is Google's and editing it happens
        // there.
        'event_open_details' => 'Open the meeting',
        'event_open_google' => 'Open in Google Calendar',
        // ⚠️ "Hide" IS WHAT IT FEELS LIKE AND NOT WHAT IT DOES. The chip stays
        // where it was at a third of its opacity, because the hour is still
        // spoken for — a calendar that removed it would answer "am I free on
        // Tuesday?" with a lie. The note below is what says so on the panel, so
        // nobody presses this expecting the meeting to go away.
        'event_hide' => 'Hide from the calendar',
        'event_show' => 'Show on the calendar',
        'event_hidden_note' => 'Hidden — still drawn, faintly, because the time is still taken.',
        'event_all_day' => 'All day',
        'event_calendar' => 'Calendar',
        // ── The Arrange panel (calendar-scroll plan, decision E) ──────────
        'arrange_tasks' => 'Arrange tasks',
        'arrange' => 'Arrange',
        'arrange_list' => 'List',
        'arrange_priority' => 'Priority',
        'arrange_all_lists' => 'All lists',
        'arrange_no_date' => 'No date',
        'arrange_filter' => 'Filter',
        'arrange_overdue' => 'Overdue',
        'arrange_hide_hierarchy' => 'Hide task hierarchy',
        'arrange_hide_completed' => 'Hide completed tasks',
        'event_organiser' => 'Organised by',
        'event_where' => 'Where',
        'event_call' => 'Join the call',
        'event_notes' => 'Notes',
        'event_guests' => 'Guests',
        // ⚠️ ONLY WHERE THE LIST IS SHORTER THAN THE MEETING. The normaliser
        // keeps sixty of a nine-hundred-person invite and counts them all, so
        // the panel can say which it is showing instead of quietly claiming
        // sixty guests. :shown and :count are both numbers.
        'event_guests_some' => ':shown of :count shown',
        'event_you' => 'you',
        'event_optional' => 'optional',
        // ⚠️ GOOGLE'S OWN FOUR ANSWERS, translated here and nowhere else. The
        // stored value stays `accepted`/`declined`/`tentative`/`needsAction`,
        // because a row written in one language is a row the next language
        // cannot read.
        'event_reply_accepted' => 'Coming',
        'event_reply_declined' => 'Not coming',
        'event_reply_tentative' => 'Maybe',
        'event_reply_needsaction' => 'No reply yet',
        'event_attachments' => 'Attachments',
        'event_load_failed' => 'That meeting could not be opened. It may have moved out of the six months this calendar keeps.',
        'preview_file' => 'Preview file',
        'download_file' => 'Download file',
        'time_block_remove' => 'Remove',
        'time_block_remove_confirm' => 'Remove this time block?',
        'time_block_remove_body' => 'The task itself is untouched — only the time you had set aside for it goes.',
        // ---- the series rows and the repeat editor, phase A2 of the
        // recurring-blocks wave. Drawn only where the server stamped
        // `data-block-recurrence`, which it does only where the RULE itself
        // could be read AND the occurrence is still attached — so these words
        // never appear over a series nothing can act on.
        'time_block_recur_repeat' => 'Repeat…',
        'time_block_recur_edit' => 'Repeats — edit…',
        // ⚠ "Stop repeating" IS "remove the series", said as what the reader
        // wants rather than as what the endpoint does. A second row called
        // "Remove the series" would be one act under two names.
        'time_block_recur_stop' => 'Stop repeating',
        // ⚠ "Remove" BECOMES THIS BESIDE "Stop repeating", and only there.
        // The bare word reads as though it might take both.
        'time_block_recur_remove_one' => 'Remove this time block',
        'time_block_recur_remove_one_body' => 'The repeat carries on: only this one time block goes.',
        'time_block_recur_stop_confirm' => 'Stop this repeat?',
        // ⚠ WHAT IT TAKES IS NOT ON SCREEN — time blocks on days this page
        // is not showing — so the two sentences say all three halves out loud:
        // the ones ahead go, the past stays, and so does anything moved.
        'time_block_recur_stop_body' => 'The time blocks it has already planned for the days ahead are removed.',
        'time_block_recur_stop_kept' => 'Ones that have already passed stay, and so does any you have moved or resized.',
        'time_block_recur_new_title' => 'Repeat this time block',
        'time_block_recur_new_body' => 'This time block is the first of the series. The next two weeks of it appear as soon as you save.',
        'time_block_recur_edit_title' => 'Change how this repeats',
        'time_block_recur_edit_body' => 'The time blocks still to come are drawn again from the new repeat. Ones that have already passed keep the shape they had.',
        // ⚠ THE SAME SENTENCE AS THE TOP-LEVEL KEY OF THIS NAME, and
        // deliberately said twice: window.t() resolves against this block alone,
        // and the editor catches this one refusal itself so the caret can go back
        // in the field that caused it instead of the reader meeting it after a
        // close and a reload. `time_block_err_midnight` is here for exactly the
        // same reason.
        'time_block_recur_err_ends_past' => 'An end date must be after today, or there is nothing left to repeat.',
        // ---- the focus and time-entry bridges (phase 7).
        //
        // ⚠️ THE MENU'S "Open in focus" ROW REUSES `open_in_focus` ABOVE and
        // has no key of its own: it is the same act said on a different panel,
        // and a second string for it is how one word comes to be translated
        // two ways.
        //
        // ⚠️ THE STOP OFFER NAMES THE BLOCK BY ITS WINDOW, not by its task —
        // `:label` is "09:00 · 1h", built by TaskTimeBlockService::
        // windowLabel(). The reader has just stopped a clock ON the task, so
        // repeating its title would say the same thing twice; what they need
        // to recognise is WHICH stretch is being ticked.
        'time_block_stop_confirm' => 'Mark the :label time block done?',
        'time_block_stop_body' => 'You have just stopped a clock inside time you had set aside for this task. The task itself is untouched either way.',
        // ---- and the other direction: a block ticked from its own menu,
        // offering the minutes it planned to the table that records hours.
        // Only ever asked where the reader has turned the box on in
        // Settings › Focus — see `data-menu-log-time`.
        'time_block_log_confirm' => 'Log this time?',
        // ⚠️ THE LAST CLAUSE IS THE ONE A READER ACTUALLY NEEDS. This adds an
        // entry; it does not replace, reconcile or cap anything already
        // filed — so somebody who timed the work with the drawer's clock and
        // then ticks the block is about to have BOTH, which is correct (two
        // claims they made) and is not what the first two sentences imply on
        // their own.
        'time_block_log_body' => 'The block is done. Record the minutes it planned against the task — change the figure if the work took longer or shorter. Minutes you have already logged for this task stay as they are.',
        'time_block_log_label' => 'Minutes',
        'time_block_log_go' => 'Log time',
        // What the entry says it came from, the way `focus_timer_note` names
        // the countdown that filed it.
        'time_block_log_note' => 'Time block',
        // ---- the planner's backlog rows (phase 5). ⚠️ HERE AS WELL AS AT THE
        // TOP LEVEL, the `time_block` arrangement: the server draws the sliver
        // once and it is re-said after every drop — planner.js's own job
        // before it was deleted (`1bffc8a2`), `planRow.ts`'s
        // `fillTemplate()` now, read by `PlanBacklog.tsx` — and window.t()
        // resolves against this block alone. `:planned` and `:estimate`
        // arrive already formatted by TasksAgenda.durationLabel(), the
        // browser twin of DurationLabel::short() — so the two halves of one
        // screen cannot disagree about what 90 minutes is called.
        'plan_planned_of' => ':planned of :estimate planned',
        'plan_planned_only' => ':planned planned',
        // The header's three figures, re-said after a drop. ⚠️ AND ALL THREE
        // ARE HERE SINCE PHASE 10, where two used to be missing on the argument
        // that the free figure is PlannerWeek arithmetic with no business in
        // the browser. That argument is untouched and is why the NUMBERS still
        // come from the server — `GET /tasks/plan/head` recomputes them through
        // the same method the page renders from. What is here is only their
        // WORDS, which the browser has to have in the reader's own language to
        // write a figure it has just been handed.
        'plan_capacity_planned' => 'Planned :amount',
        'plan_capacity_meetings' => 'Meetings :amount',
        'plan_capacity_free' => 'Free before :until ~:amount',
        // ⚠️ BOTH FREE SENTENCES HERE, because whichever one the server drew
        // gets repainted rather than decided in the browser — planner.js read
        // `data-plan-scope` off the element for this before it was deleted
        // (`1bffc8a2`); `usePlanHeadFormat.ts` reads `capacity.scope`
        // off the prop now, same rule. A browser holding only the "before
        // HH:MM" copy would rewrite tomorrow's figure into a claim about
        // hours that are left, on a day where none have gone yet.
        'plan_capacity_free_window' => 'Free ~:amount of :from–:until',
        'plan_capacity_over' => 'More is set aside than this day holds.',
        // The task chip's own new row, on the day agenda alone.
        'plan_time' => 'Plan time…',
        // The planner backlog row's own menu row (phase 9) — the ⋯ that
        // replaced the grip, and this page's keyboard way in.
        //
        // ⚠️ ITS OWN KEY THOUGH IT CALLS THE SAME planFor() `plan_time` DOES,
        // which is the opposite of the `open_in_focus` rule two blocks up — and
        // deliberately. There the two panels say the same word because the act
        // is the same and the reader has no way of telling when it happens;
        // here the ellipsis is the difference. "Plan time…" promises a
        // question, and on a chip the reader has already chosen an hour by
        // pointing at it; on a backlog row there is nothing chosen, the clock
        // is right there beside the list, and the row books immediately. A
        // label ending in "…" would be promising a picker that never opens.
        //
        // ⚠️ AND IT SAYS "FREE" NOW, WHICH IT WAS FORBIDDEN TO. This used to
        // book at the next five-minute mark and read nothing else on the clock,
        // so the word would have promised a search nothing performed — and
        // since overlapping blocks are legal, nothing refused the result: the
        // answer to "plan this" was routinely a block over the 10:00 meeting.
        // `/tasks/plan/slot` performs the search now (PlannerWeek::freeGaps()
        // and firstFit(), the same pair the auto-plan and the shutdown drawer
        // spend), so the label may finally say what happens.
        'plan_menu_next_slot' => 'Plan the next free slot',
        // ⚠️ AND THE ELLIPSIS IS EARNED ON THIS ONE, where the row above
        // refuses it — see that key's note. "Plan time…" promises a question,
        // and this row asks it: a window with a start and a length, opened
        // pre-answered from /tasks/plan/slot so the reader is correcting a
        // suggestion rather than composing from an empty form.
        'plan_menu_at' => 'Plan at a time…',
        // Plan §11c: the drag ghost says which write a drop makes; ⌥ flips it.
        'plan_drop_ghost_block' => 'Block · :range',
        'plan_drop_ghost_move' => 'Move due to :time',
        'plan_drop_booked' => 'Block added.',
        'plan_drop_moved' => 'Due time moved.',
        // Plan §11: a free stretch on the clock, drawn quiet in the gap.
        'plan_free_time' => ':time free',
        // The window's own four sentences. ⚠️ ALL FOUR IN THE `js` BLOCK AND
        // NOWHERE ELSE: nothing on the server draws them, plan-at.js writes
        // every one, and a top-level twin would be a second string for one
        // sentence. `plan_at_go` is Blade's and is at the top level for that
        // reason.
        'plan_at_lead' => 'Choose an hour and how long for.',
        'plan_at_looking' => 'Looking for a free stretch…',
        'plan_at_found' => 'The first free stretch is filled in. Change it if you meant another.',
        // ⚠️ NOT A REFUSAL. The fields stay usable: planning over something is
        // legal here and this window is how somebody does it on purpose, so
        // what is lost on a full day is the head start and not the act.
        'plan_at_no_gap' => 'Nothing is free on this day — what you choose will sit over something else.',
        'plan_at_err_fields' => 'Give an hour and a length.',
        'plan_at_day' => 'On :day',
        // ---- "Plan my day for me" (phase B2). ⚠️ HERE AS WELL AS AT THE TOP
        // LEVEL for `ai_plan_accept`, the `plan_planned_of` arrangement: Blade
        // draws the accept button once and plan-ai.js re-says it with a count
        // after every tick, and window.t() resolves against this block alone.
        'ai_plan_accept' => 'Plan these',
        // ⚠️ THE WINDOW OPENS ON THE PRESS AND SAYS THIS FIRST. An ask that
        // takes seconds used to show nothing but a slightly faded button in the
        // head's right-hand corner — the one part of the screen somebody who
        // has just pressed it is not looking at — so the panel's own empty
        // paragraph (`aria-live="polite"`) holds this until the answer replaces
        // it.
        'ai_plan_waiting' => 'Reading your day…',
        'ai_plan_keep' => 'Keep this time block',
        'ai_plan_start' => 'Start',
        'ai_plan_length' => 'Length',
        // The only failure sentence this play owns. Everything else a refusal
        // can say is an `ai.error_*` the server sends as `message`, said back
        // verbatim — see the steps play's own note about why nothing here
        // invents a second wording.
        'ai_plan_failed' => 'Could not plan this day.',

        // ---- "Plan with AI" (the material panel and its review list). Every
        // string web/planWithAi.ts draws; `ai_extract_accept` is here as well
        // at the top level for `ai_plan_accept`'s reason — Blade draws the
        // button once and the panel re-says it with a count on every tick.
        // ⚠️ HERE AS WELL AS AT THE TOP LEVEL, `ai_plan_accept`'s arrangement:
        // Blade draws this label once and web/planWithAi.ts re-says it every
        // the window goes back to the material. window.t() resolves against
        'ai_extract_title' => 'Plan with AI',
        'ai_consent_title' => 'Send your text to Anthropic\'s Claude?',
        'ai_consent_body' => 'AI features send the text you choose to Anthropic, which runs the Claude AI model: the task or note you use AI on (with a task\'s sub-task titles), or the notes and files you ask it to turn into tasks, plus the space\'s name and its section and label names so the results can be filed. Nothing is sent unless you allow it.',
        'ai_consent_allow' => 'Allow',
        'ai_consent_decline' => 'Not now',
        'ai_extract_intro' => 'Paste what you have — notes, a brief, an email thread — and drop the documents that go with it. Nothing is created until you approve it.',
        'ai_extract_material_label' => 'Notes and instructions',
        'ai_extract_material_placeholder' => 'e.g. Minutes of Tuesday\'s meeting. Marta takes the sponsor letter, before the 30th. Someone has to book the hall.',
        'ai_extract_files_label' => 'Documents',
        'ai_extract_files_hint' => 'PDFs, images, Word, text or CSV — up to :max files, :size MB each.',
        'ai_extract_files_drop' => 'Drop documents here',
        'ai_extract_files_add' => 'or choose them from your computer',
        // The phone's attach control, in place of the drop zone (`PlanWithAiScreen`).
        'ai_extract_attach' => 'Attach a document',
        // …and its camera, to photograph a page (`PlanWithAiScreen`).
        'ai_extract_scan' => 'Scan',
        // Scan refused the camera: the sentence and the way to Settings (`PlanWithAiScreen`).
        'ai_extract_camera_denied' => 'Camera access is off. You can allow it in Settings.',
        'ai_extract_open_settings' => 'Open Settings',
        'ai_extract_board_label' => 'Where these tasks go',
        'ai_extract_note' => 'Nothing is created yet. Edit any of these, untick what you do not want, then add them.',
        'ai_extract_back' => 'Change the material',
        'spaces_search_placeholder' => 'Search spaces…',
        'show_archived' => 'Show archived',
        'ai_extract_go' => 'Find the tasks',
        'ai_extract_accept' => 'Add these tasks',
        'ai_extract_accept_count' => 'Add :count tasks',
        'ai_extract_accept_one' => 'Add 1 task',
        // ⚠️ THE PANEL SAYS THIS WHILE IT WAITS, `ai_plan_waiting`'s reason:
        // reading a twelve-page PDF takes long enough that a faded button is
        // not evidence anything is happening.
        'ai_extract_waiting' => 'Reading what you gave it…',
        'ai_extract_keep' => 'Keep this task',
        'ai_extract_field_title' => 'Title',
        'ai_extract_field_description' => 'Description',
        'ai_extract_field_due' => 'Due',
        'ai_extract_field_priority' => 'Priority',
        'ai_extract_field_section' => 'Section',
        'ai_extract_field_labels' => 'Labels',
        'ai_extract_none' => 'None',
        // The only failure sentence this play owns; everything else a refusal
        // can say arrives as the server's own `message` and is said verbatim.
        'ai_extract_failed' => 'Could not read that.',
        'ai_extract_none_kept' => 'Tick at least one task first.',
        'ai_extract_added' => ':count tasks added.',
        'ai_extract_added_one' => '1 task added.',
        // ⚠️ A PARTLY-APPLIED BATCH IS THE CASE THE NUMBER MATTERS MOST IN, and
        // the rows that failed stay on screen — the bulk bar's rule. A batch
        // that reported success and dropped four would be found a week later.
        'ai_extract_partly' => ':added of :count tasks were added. The rest are still here.',
        'ai_extract_remove_file' => 'Remove :name',
        'ai_extract_no_boards' => 'You cannot add tasks to any space yet.',
        // ---- Changing the destination space throws the review list away,
        // and the rows in it are the reader's own editing by then.
        'ai_extract_board_change_title' => 'Start again on another space?',
        'ai_extract_board_change_body' => 'These tasks were proposed for the space you are leaving, and their sections and labels belong to it. Your edits go with them, and finding the tasks again is another AI request.',
        'ai_extract_board_change_go' => 'Change the space',
        // ---- and the three refusals the window answers ITSELF, before the
        // round trip that would earn them — the cut `time_block_err_midnight`
        // already makes on the backlog row's menu. The first is what
        // `/tasks/blocks` refuses outright; the other two are what this play
        // promised, so a row breaking either would be the window contradicting
        // itself.
        'ai_plan_err_step' => 'A start and a length both land on a five-minute mark.',
        'ai_plan_err_short' => 'A time block is at least :min minutes long.',
        'ai_plan_err_frame' => 'That is outside the hours this day draws.',
        // ⚠️ THE SERVICE'S OWN SENTENCE, said without the round trip that
        // would earn it. "Plan time…" at 23:58 has nowhere to put even the
        // shortest block, and the reader should hear the same refusal here
        // that the endpoint would have given them — hence the same key, in
        // the block window.t() can see.
        'time_block_err_midnight' => 'A time block cannot cross midnight. Shorten it, or start it later.',

        // ---- Closing the day (phase S2). The drawer's fixed chrome is Blade's
        // and lives at the top level; everything here is drawn by plan-close.js
        // from the facts endpoint's answer, and window.t() resolves against
        // this block alone.
        //
        // ⚠️ THREE STREAK SENTENCES AND NOT ONE WITH A PLURAL. window.t() has
        // no plurals — the delete dialog below splits pipe forms by hand for
        // exactly that reason — and a run is a number a reader looks at once a
        // day, so three plain sentences beat a parser.
        //
        // ⚠️ AND ZERO IS NOT "0 days in a row". Somebody about to close their
        // first day should be told what is in front of them, not shown a
        // counter at nought.
        'day_close_streak_none' => 'No run yet. Closing today starts one.',
        'day_close_streak_one' => 'One day closed in a row.',
        'day_close_streak_many' => ':count days closed in a row.',
        'day_close_closed_at' => 'Closed at :time.',
        // The three verbs. ⚠️ THEY ARE THE ONLY THREE, and nothing autoplays:
        // "Let go" exists so that saying nothing is a choice somebody made
        // rather than a row they scrolled past.
        'day_close_verb_done' => 'Done',
        'day_close_verb_tomorrow' => 'Tomorrow',
        'day_close_verb_letgo' => 'Let go',
        // What a settled row says afterwards. ⚠️ THE ROW STAYS, in every case:
        // the reader is reading a reckoning, and a row that vanished the moment
        // it was answered would leave them unable to see what they had decided.
        'day_close_said_done' => 'Done.',
        'day_close_said_tomorrow' => 'Tomorrow, :when.',
        'day_close_said_letgo' => 'Left for another day.',
        // ⚠️ THE ONE TOAST THIS DRAWER OWNS. Every refusal ABOUT the reader's
        // day is drawn inline; this is for the stack failing to answer at all,
        // which is the only thing a corner notification is honest about here.
        'day_close_failed' => 'Could not read this day.',
        // The foot, once the day is already closed: the press then lands the
        // note and nothing else, so the label stops promising an act that has
        // already happened.
        'day_close_save' => 'Save this line',

        // ---- The weekly bookend (phase W2). Both drawers' fixed chrome is
        // Blade's and lives at the top level; everything here is drawn by
        // plan-week.js from the facts endpoint's answer, and window.t()
        // resolves against this block alone.
        //
        // ⚠️ THREE STREAK SENTENCES AND NOT ONE WITH A PLURAL, and zero is not
        // "0 weeks in a row" — `day_close_streak_*`'s reasoning, verbatim.
        // window.t() has no plurals at all.
        'week_close_streak_none' => 'No run yet. Closing this week starts one.',
        'week_close_streak_one' => 'One week closed in a row.',
        'week_close_streak_many' => ':count weeks closed in a row.',
        // The foot, once the week is already closed: the press then lands the
        // note and nothing else, so the label stops promising an act that has
        // already happened.
        'week_close_save' => 'Save this line',
        // ⚠️ THE ONLY TWO TOASTS THESE DRAWERS OWN — the stack failing to
        // answer at all. Everything else either lands or says so where it
        // happened.
        'week_close_failed' => 'Could not read this week.',
        'week_open_saved' => 'Saved.',
        // ⚠️ WHERE A MOVED SENTENCE LANDED. Two values changing places says
        // nothing to anything that cannot see the boxes, so the new position
        // goes into the window's own `aria-live` region. Just the number: the
        // sentence itself is in the box the focus has just moved to, and
        // repeating it would be the same words twice in one announcement.
        'week_open_moved' => 'Line :n',
        // ⚠️ THE TWO LABELS THE ROWS CARRY, and they are here rather than at the
        // top level because plan-week.js BUILDS those rows from the facts
        // payload — Blade never writes either word. The check says "held" and
        // not "done": ticking one completes no task, because an intention was
        // never a task. The tick on a day only ever REPORTS what the daily
        // ritual decided; closing the week closes none of its days.
        'week_close_held' => 'Held',
        'week_close_day_closed' => 'This day was closed',
        // `app.week_close_last_button` (en:2680), read again here: the phone's
        // "Close last week" row (review finding 8) reads the `js` group like
        // every other word on `MoreScreen.tsx`, and that root-level key is one
        // `PijuT` cannot reach (js starts at en:4060).
        'week_close_last_button' => 'Close last week',

        // The day/week close drawers' own fixed chrome (title, lead, section
        // headings, the note field, the confirm button) — `PlanCloseWords`/
        // `PlanWeekOpenWords`/`PlanWeekCloseWords` on the web, built with
        // `__()` by `PlannerController::show()` for the Inertia page. The
        // phone has no Inertia page behind these drawers, so it reads its own
        // copy from here (mobile web-parity F) rather than a fallback string.
        'day_close_words_title' => 'Close the day',
        'day_close_words_lead' => 'What today was for, and what became of it. Nothing here happens on its own.',
        'day_close_words_done_title' => 'Finished today',
        'day_close_words_group_planned' => 'With time set aside',
        'day_close_words_group_offplan' => 'Off plan',
        'day_close_words_unfinished_title' => 'Planned, still open',
        'day_close_words_unreached_title' => 'Due today, no time set aside',
        'day_close_words_note_label' => 'A line about today',
        'day_close_words_note_placeholder' => 'Anything worth remembering.',
        'day_close_words_confirm' => 'Close the day',
        'day_close_words_empty' => 'Nothing to settle. The day is yours to close.',
        'week_open_words_title' => 'What this week is for',
        'week_open_words_lead' => 'Up to five lines, in your own words. Editable all week — this is a bookend, not a lock.',
        'week_open_words_label' => 'Line :n',
        'week_open_words_move_up' => 'Move line :n up',
        'week_open_words_move_down' => 'Move line :n down',
        'week_open_words_placeholder' => 'What is this week for?',
        'week_open_words_save' => 'Save',
        'week_close_words_title' => 'Close the week',
        'week_close_words_lead' => 'What the week was for, and what became of it. Nothing here happens on its own.',
        'week_close_words_intentions_title' => 'What the week was for',
        'week_close_words_days_title' => 'The days',
        'week_close_words_note_label' => 'A line about the week',
        'week_close_words_note_placeholder' => 'Anything worth remembering.',
        'week_close_words_confirm' => 'Close the week',
        'week_close_words_empty' => 'Nothing written down for this week. It is still yours to close.',

        'confirm_delete' => 'Delete this? It cannot be undone.',
        'confirm_delete_comment' => 'Delete this comment?',
        'report' => 'Report',
        'report_title' => 'Report this?',
        'report_body' => 'The workspace admins receive the text, its author, and your name and email address. If an admin wrote it, or there is no other admin, the report goes to the :app team.',
        'report_to_admins' => 'Tell the admins',
        'report_to_team' => 'Tell :app',
        'report_sent_admins' => 'Report sent to the workspace admins.',
        'report_sent_team' => 'Report sent to the :app team.',
        'report_failed' => 'The report could not be sent. Check your connection and try again.',
        'confirm_delete_attachment' => 'Delete this file?',
        'confirm_delete_forever' => 'It cannot be undone.',

        // The delete dialog.
        //
        // ⚠️ `confirm_delete` ABOVE IS NOT THIS ONE. That is the one-line
        // browser confirm the comment and attachment buttons still use, where
        // "it cannot be undone" is true. A TASK goes to the bin, and it was
        // saying the opposite of what happens on the one act that has a bin.
        //
        // ⚠️ TWO FORMS, PIPE-SEPARATED, and `window.t` has no plurals — the
        // dialog splits them itself through TasksComplete.plural(). That
        // helper lives in `web/completeToggle.ts` now (`task-drawer.js`,
        // where an earlier copy of it once read, is deleted, 2026-09-18,
        // round 5) — see its own docblock for why the split comes before the
        // substitution.
        'delete_title' => 'Delete this task?',
        'delete_bin_note' => 'It goes to the bin, and you can bring it back from there.',
        'delete_kept_note' => ':count sub-task is on a space of its own, so it stays there whatever you choose.|:count sub-tasks are on spaces of their own, so they stay there whatever you choose.',
        'delete_question' => 'What about the sub-task under it?|What about the :count sub-tasks under it?',
        'delete_take' => 'Delete it too|Delete them too',
        'delete_take_note' => ':count sub-task goes to the bin with it.|:count sub-tasks go to the bin with it.',
        'delete_keep' => 'Keep it|Keep them',
        'delete_keep_note' => 'It becomes a task of its own, where this one was.|They become tasks of their own, where this one was.',
        'delete_go' => 'Delete',
        'delete_failed' => 'Could not work out what this delete would take.',
        'delete_unavailable' => 'The delete dialog did not load. Reload the page and try again.',

        // The offer that follows the delete — see tasks/task-undo.js.
        //
        // ⚠️ IT SAYS WHERE THE TASK WENT AND NOT WHAT WAS DONE TO IT. "Deleted"
        // over a button labelled Undo is a sentence that has to be read twice
        // before it means anything; the bin is the fact, and it is the same
        // word the dialog above used a moment earlier.
        //
        // ⚠️ AND THE SUCCESS IS `trash_restored`, WHICH IS ALREADY HERE. This
        // and the Restore button on the bin are ONE act, and a reader who has
        // met both must not be told about it in two different words.
        'delete_undo_note' => 'Moved to the bin.',
        'delete_undo' => 'Undo',
        'delete_undo_failed' => 'Could not put it back. Open the bin and restore it from there.',
        'assignee_no_access' => 'They cannot see this space. Add them to it first?',
        'add_to_space' => 'Add to space',
        'move_failed' => 'Could not move that',
        'move_done' => 'Moved.',
        'move_undo' => 'Undo',
        'moved_up' => 'Moved up.',
        'moved_down' => 'Moved down.',
        'moved_to_section' => 'Moved to :name.',
        // The drawer's sub-task grip. The list's rows read the top-level
        // `app.drag_hint` through Blade; this list is built in JavaScript,
        // and window.t() resolves against this group alone.
        'drag_hint' => 'Drag to reorder',
        // ⚠️ THE SECTION HEADING'S GRIP SAYS SOMETHING ELSE, and the two are
        // NOT interchangeable. `list.blade.php:848-851` gives that grip
        // `title="{{ __('app.drag_hint') }}"` — the ROOT key, "Drag to move" —
        // while the `js` group's own `drag_hint` above reads "Drag to reorder"
        // and is what the browser modules already say elsewhere. A React
        // heading reaching for the `js` one would quietly reword a control
        // that has said the same thing since it shipped, so the root wording
        // arrives here under its own name.
        'section_drag_hint' => 'Drag to move',
        // ---- the drawer's sub-task rows, which are built in JavaScript and so
        // read every word of themselves through window.t(). ⚠️ Six keys that also
        // exist at the TOP level: window.t() resolves against this group alone, so
        // a row asking for `nested_subtasks` out there gets its own name back.
        'nested_subtasks' => 'Has its own sub-tasks — open it to see them',
        // The completion tick's list glyph and the toast after completing a parent
        // that still has open sub-tasks (dev-docs/2026-09-26-subtask-tick-and-open-children-toast.md).
        'open_subtasks_tick' => ':count open sub-task|:count open sub-tasks',
        'open_subtasks_note' => ':count sub-task still open|:count sub-tasks still open',
        'complete_open_subtasks' => 'Complete them',
        'clear_date' => 'Clear the date',
        // ⚠️ THE THREE MONTH ARROWS' OWN NAMES, MOVED INTO THE BROWSER'S
        // GROUP. They existed only at the TOP level of this file, and
        // `PijuT` carries the `js` group alone
        // (`GenerateJsTranslations::GROUP`) — so `TaskSurface.tsx:1127-1129`,
        // which feeds every calendar popover on the task panel, was naming
        // its arrows "previous_month"/"this_month"/"next_month" on screen
        // in all three locales. A key absent from every locale renders as
        // itself and passes `TranslationsAgreeTest`; found while porting.
        'previous_month' => 'Previous month',
        'this_month' => 'This month',
        'next_month' => 'Next month',
        'subtask_set_due' => 'Set a deadline',
        'subtask_assign' => 'Assign this sub-task',
        'subtask_open' => 'Open this sub-task',
        // ⚠️ A SEVENTH THAT ALSO EXISTS AT THE TOP LEVEL, for the same
        // reason as the six above: the four ⋯ buttons drawn in Blade read
        // `app.row_menu`, and this row is built in JavaScript.
        'row_menu' => 'More actions',
        'subtask_rename' => 'Rename this sub-task',
        // ⚠️ FIX ROUND — NEW. The React row menu's own two-press "really
        // delete this?" — a lighter stand-in for vanilla's own
        // delete-preview dialog (kept/deleted descendant counts), which
        // this menu does not build; see `TaskDetailSubtaskActsProps`'s own
        // report.
        'subtask_confirm_delete' => 'Delete this sub-task?',
        'subtask_sorted_no_drag' => 'Filtered or sorted, so sub-tasks cannot be dragged. Choose “Manual order” and clear the filters to rearrange them.',
        // ---- the outliner rows of the ⋯ menu, and why the indent is off
        'indent' => 'Indent',
        'outdent' => 'Outdent',
        'indent_no_sibling' => 'Nothing above this to nest it under.',
        'indent_too_deep' => 'Sub-tasks nest five levels deep, and this is the fifth.',
        // ---- bulk actions
        // ⚠️ THESE THREE ALSO EXIST AT THE TOP LEVEL (`bulk_actions`,
        // `bulk_selected`, `bulk_clear`, :3304-3306) and were missing from
        // THIS group until the React bulk bar needed them — `PijuT` carries
        // the `js` group alone, so `MineBulkBar.tsx`'s region label, its
        // count word and its ✕ read the bare key without this line, the same
        // gap `ListHost.tsx`'s own header docblock records for
        // `visibility_only_me`/`repeat`/`on_boards`/`subtask_of`.
        'bulk_actions' => 'Actions on the selected tasks',
        'bulk_selected' => 'selected',
        'bulk_clear' => 'Clear the selection',
        'bulk_done' => ':count updated.',
        'bulk_partial' => ':done updated, :missed left alone.',
        'bulk_none' => 'Nothing could be changed.',
        'bulk_deleted' => ':count deleted.',
        'bulk_deleted_partial' => ':done deleted, :missed left alone.',
        'bulk_select' => 'Bulk select',
        // The phone's own wording for the same entry (the ⋯ menu and the
        // long-press row) — the owner asked for "Select" there specifically;
        // `bulk_select` above still says "Bulk select" for the web's own
        // toggle, unchanged.
        'bulk_select_short' => 'Select',
        'bulk_cancel' => 'Cancel',
        'bulk_select_all' => 'Select all',
        'bulk_select_none' => 'Select none',
        'bulk_deadline' => 'Deadline',
        'bulk_no_deadline' => 'No deadline',
        // The row's own picking box — `list-row.blade.php:199-200`. Root scope
        //    only until 2026-09-10, so React drew the bare key.
        'select_task' => 'Select this task',
        // ⚠️ DUPLICATED FROM THE ROOT SCOPE, the same way `field_yes`/`field_no`
        //    and `add_due_date` are. The column heading menu and the `+` panel
        //    are drawn by React and read these through `PijuT`, which is handed
        //    only the `js` array — the root-scope copies below it never reach a
        //    browser. A key missing from here renders AS ITS OWN NAME and
        //    passes every test in the suite, so these are checked by line
        //    number rather than assumed.
        'column_options' => 'Options for :name',
        'group' => 'Group',
        'move_column' => 'Move column',
        'move_column_left' => 'Move left',
        'move_column_right' => 'Move right',
        'hide_column' => 'Hide column',
        'add_column' => 'Add column',
        'no_hidden_columns' => 'Every column is on screen.',
        // ⚠️ THE SERVER'S OWN SENTENCE, WORD FOR WORD — `TaskRuleViolation::tooManyAtOnce()`
        //    says "Up to %d tasks can be changed at once." and this is the browser saying it
        //    BEFORE the reader builds a selection that would be refused whole.
        'bulk_at_most' => 'Up to :max tasks can be changed at once.',
        'add_subtask' => 'Add a sub-task…',
        'subtask_add' => 'Add',
        'bulk_delete_confirm' => 'Delete the selected tasks?',
        'notes_bulk_delete_confirm' => 'Delete the selected notes?',
        'bulk_delete_body' => 'They go to the bin, and you can bring them back from there.',
        'bulk_delete_cost' => 'Their sub-tasks go with them — bar any that are on a space of their own.',
        'new_space' => 'New space',
        'new_task' => 'New task',
        'new_team' => 'New team',
        'rename' => 'Rename',
        'delete_team_confirm' => 'Delete this team?',
        'delete_team_cost' => 'Everyone who reaches a space only through it loses access.',
        'open_in_tab' => 'Open in a new tab',
        'download' => 'Download',
        'preview' => 'Preview',
        'close' => 'Close',
        'flash_dismiss' => 'Dismiss notification',
        'previous' => 'Previous',
        'next' => 'Next',
        'pdf_fallback' => 'Not showing? Open it in a new tab.',
        'media_fallback' => 'Not playing? Open it in a new tab.',
        'text_too_large' => 'Too big to show here. Open it in a new tab.',
        'text_failed' => 'Could not show this file. Download it instead.',
        'uploading_count' => 'Uploading :done of :total…',
        'upload_partial' => ':failed of :total could not be added.',
        // ⚠️ MIRRORED FROM THE TOP LEVEL, VERBATIM — `AttachmentUploader.tsx`'s
        // own drop zone (page 10), read here because window.t() only sees
        // this block. `app.attachment_drop_lead`/`app.attachment_drop_sub`
        // say the same thing for the Blade drawer's identical control.
        'attachment_drop_lead' => 'Drop files here to attach them',
        'attachment_drop_sub' => 'or click to choose — up to :mb MB each',
        // ⚠️ THE PANEL'S OWN THREE, WHERE THE WHOLE SHEET TAKES A DROP —
        // `AttachmentUploader.tsx`. The two above still say the drawer-less
        // page's version, where the zone is the only drop target there is.
        'attachment_add' => 'Add files',
        'attachment_drop_anywhere' => 'or drop them anywhere in this panel — up to :mb MB each',
        'attachment_added' => 'File attached|:count files attached',
        'no_writable_space' => 'You cannot add tasks to any space yet.',
        // ---- the schedule picker (web/schedule/picker.ts). window.t() only
        // reads this group, so the repeat words it also needs are mirrored
        // here from the top level rather than read from it.
        'schedule_none' => 'No date',
        'repeat_daily' => 'Every day',
        'repeat_weekly' => 'Every week',
        'repeat_monthly' => 'Every month',
        'repeat_yearly' => 'Every year',
        'repeat_weekly_on' => 'Every week (:day)',
        'repeat_monthly_on' => 'Every month (:day)',
        // ⚠️ :day, NOT :date — web/schedule/picker.ts's repeatLabel() passes the
        // combined "day + short month" string (dayAndMonth()) under the
        // param name `day`, matching repeat_weekly_on/repeat_monthly_on
        // above rather than getting a name of its own.
        'repeat_yearly_on' => 'Every year (:day)',
        'repeat_weekdays' => 'Every weekday (Mon – Fri)',
        'repeat_custom' => 'Custom',
        'repeat_none' => 'Does not repeat',
        'reminder_none' => 'No reminder',
        'reminder_on_time' => 'On time',
        'reminder_5_min' => '5 minutes early',
        'reminder_30_min' => '30 minutes early',
        'reminder_1_hour' => '1 hour early',
        'reminder_1_day' => '1 day early',
        'reminder_2_days' => '2 days early',
        'reminder_1_week' => '1 week early',
        // ⚠️ A REMINDER BEHIND THE CLOCK NEVER FIRES. The scan looks forward
        // from now, so an offset whose moment has gone by saves cleanly, draws
        // a bell, and then does nothing at all — the panel greys those rows and
        // says this when the task already carries one.
        'reminder_past' => 'That reminder has already gone by',
        'schedule_end_before_start' => 'End must be after start',
        // :minutes is TasksAgenda.MIN_MINUTES, which is DayAgenda::MIN_MINUTES
        // and ScheduleRequest's own `min:5` — the shortest block the day grid
        // can draw. An end typed inside it is refused rather than grown, since
        // 09:03 quietly becoming 09:05 is a lie about a decision.
        'schedule_end_too_soon' => 'The shortest block is :minutes minutes',
        // ⚠️ THE SPELLINGS NAMED HERE ARE THE ONES parseTypedTime() TAKES,
        // and the list grew when it did: a refusal that teaches a narrower
        // grammar than the field has is worse than no refusal at all.
        'schedule_time_not_understood' => 'Not a time. Try 9:30, 930, or 9pm',
        // The first row of both start lists, and the only way out of them.
        'schedule_no_time' => 'No time',
        // ⚠️ THE SCHEDULE PANEL'S CHROME, COPIED FROM THE ROOT GROUP RATHER THAN
        // RE-WORDED. `ScheduleChrome::for()` reads these same keys at the top
        // level for the web's picker; a client with no server to ask — the Tauri
        // desktop — reads the copies through `scripts/build-shared-ui.php`'s
        // projection. `TranslationsAgreeTest` holds the two groups together.
        'start' => 'Start',
        'schedule_end' => 'End',
        'due_time' => 'Time',
        'all_day' => 'All day',
        'schedule_tab_date' => 'Date',
        'schedule_tab_duration' => 'Duration',
        'quick_today' => 'Today',
        'quick_tomorrow' => 'Tomorrow',
        'quick_next_week' => 'Next week',
        'quick_tonight' => 'Tonight',
        'schedule_reminder' => 'Reminder',
        'reminders' => 'Reminders',
        // The phone drawer's own "Notify me" field row heading — the reader's
        // reminders, as plain-text lines beside a muted label (dev-docs
        // 2026-09-25-multiple-task-reminders.md's own R2p field-row batch).
        'reminders_notify_me' => 'Notify me',
        'reminder_add' => 'Add a reminder',
        'reminder_remove' => 'Remove reminder',
        'reminder_at_time' => 'At a time…',
        'reminder_needs_due' => 'Give the task a due date to be reminded before it.',
        'schedule_clear' => 'Clear',
        'schedule_ok' => 'OK',
        'repeat_every' => 'Every',
        'repeat_on_days' => 'On these days',
        'repeat_mode' => 'When the next one appears',
        'repeat_on_schedule' => 'On its date, finished or not',
        'repeat_after_completion' => 'After I finish this one',
        'repeat_ends_never' => 'Never',
        'repeat_ends_on' => 'Until',
        'repeat_max_occurrences' => 'Number of times',
        'schedule_zone_note' => 'Times are your own clock, :zone. A task due at nine is due at nine wherever you are.',
        'schedule_times_on_due_day' => 'Times apply to the due day',
        'schedule_duration_capped' => 'Shortened to fit the day',
        // ⚠️ ONE PRESS, TWO ENDPOINTS, AND A HALF THAT CAN LAND. The schedule
        // goes first and the rule second; when the second is refused the dates
        // ARE stored, so "Could not save" beside a task that has just moved is
        // the one thing the toast may not say.
        'schedule_repeat_failed' => 'The dates were saved. The repeat was not.',

        // ---- the list's section heading: the "+" and the "…" that appear on
        // it. HERE rather than at the top level for the reason the trash keys
        // are: window.t() resolves against this group alone, and the menu is
        // built in JavaScript. The two BUTTONS are Blade's, and read the same
        // keys through dot notation — __('app.js.section_actions') — rather
        // than a second copy that drifts.
        'section_add_task' => 'Add a task to this section',
        // ⚠️ THE ROW UNDER A SECTION, where the heading's `+` above is the
        // same door from the strip. `list.blade.php:1072-1079` draws this one
        // server-side from the ROOT `app.add_task`, so it never needed a `js`
        // twin until the React list drew it too — same three words, checked
        // against the root entry rather than translated afresh.
        'add_task' => 'Add task',
        'section_actions' => 'Section actions',
        // ⚠️ THE BOARD'S ⋯ SAYS "COLUMN", THE LIST'S SAYS "SECTION", and the
        // difference is real: the list draws its menu only on a row in
        // `sections`, while a board column may be an assignee, a deadline
        // window or a field choice — none of which is a section.
        'column_actions' => 'Column actions',
        // Said on a board with one column left: emptying it is not a view.
        'hide_lane_last' => 'The last column cannot be hidden',
        // ⚠️ "COLUMN" ON SCREEN, `lane` IN THE CODE. The reader has one
        // word for the vertical stacks; the code has two things called
        // columns already — see App\Services\HiddenLanes.
        'hide_lane' => 'Hide this column',
        'hidden_lanes' => 'Hidden columns',
        'rename_section' => 'Rename section',
        // ⚠️ MIRRORS THE ROOT `collapse_section` (`:400`), which `__()` on the
        // server already reads for the same button on every Blade page. Added
        // for the React `/mine` list's fold chevron — PijuT resolves against
        // this group alone, and the root copy is unreachable from it.
        'collapse_section' => 'Collapse or expand this section',
        // ⚠️ THE PROMPT, AND IT IS THE ONLY THING THAT SAYS THE FIELD
        // EXISTS. Drawn muted under a heading with nothing under it,
        // for a reader who may write one — and gone for good the moment
        // somebody does.
        // What a section is FOR, under what it is called — the label on the
        // control, not the text itself. ⚠️ IN THE `js` GROUP AND NOT BESIDE
        // `section_name` ABOVE, because section-note.js asks for it too: the
        // Blade partial and the field the press makes must carry the same
        // words, and only this group is projected into the browser. See
        // dev-docs/2026-09-04-pijuapp-section-descriptions.md.
        'section_description' => 'Section description',
        'section_add_description' => 'Add description',
        'section_description_placeholder' => 'What is this section for?',
        'add_section' => 'Add section',
        'add_section_before' => 'Before this one',
        'add_section_after' => 'After this one',
        'duplicate_section' => 'Duplicate section',
        'duplicate_here' => 'In this space',
        'duplicate_to_space' => 'In another space…',
        'duplicate_to_new' => 'In a new space…',
        'section_subtasks' => 'Expand or collapse sub-tasks',
        'section_sections' => 'Expand or collapse sections',
        'expand_all' => 'Expand all',
        'collapse_all' => 'Collapse all',
        'hide_empty_sections' => 'Hide all empty sections',
        'show_empty_sections' => 'Show all empty sections',
        'delete_section' => 'Delete section',
        'new_section' => 'New section',
        'section_name_ask' => 'Name of the new section',
        'menu_back' => 'Back',
        // ---- the "Duplicate section" dialog. Its two BUTTONS and its labels
        // are Blade's and read these through dot notation; the menu entry that
        // opens it is JavaScript's. One set of words either way.
        'duplicate_to' => 'Duplicate to',
        'duplicate_new_space' => '➕ New space…',
        'duplicate_new_space_name' => 'New space name',
        'duplicate_new_space_hint' => 'The space is created private, with you as its owner. Its colour, icon and audience are set afterwards from its own header.',
        'duplicate_name' => 'Section name',
        'duplicate_of' => 'Duplicate of :name',
        'duplicate_details' => 'Task details',
        'duplicate_tasks' => 'Copy the tasks in it',
        'duplicate_description' => 'Description',
        'duplicate_subtasks' => 'Sub-tasks',
        'duplicate_labels' => 'Labels',
        'duplicate_fields' => 'Custom fields',
        'duplicate_assignee' => 'Assignee',
        'duplicate_followers' => 'Followers',
        'duplicate_activity' => 'Linked activity',
        'duplicate_attachments' => 'Attachments',
        'duplicate_dependencies' => 'Dependencies between them',
        'duplicate_across_boards' => 'Labels and fields the other space does not have are left out, and so is anybody who cannot open it.',
        'duplicate_into_new_space' => 'The new space is given the labels and custom fields this work uses. Assignees and followers are still left out — a copy does not grant anybody access.',
        'duplicate_never' => 'Comments, history, logged time and repeats are never copied, and the copies start unfinished.',
        'duplicate_dates' => 'Dates',
        'duplicate_shift_to' => 'Start the copies on',
        'duplicate_shift_hint' => 'Leave empty to keep the dates they have. Set a day and the whole section moves: the earliest date lands here and every other keeps its distance from it. Times and lengths do not change.',
        'duplicate_go' => 'Create new section',
        'duplicate_failed' => 'The section was not copied.',
        // ---- quick add: one box that reads a whole task out of one line.
        //
        // ⚠️ THE WORDS A DATE IS WRITTEN IN ARE NOT HERE. They are the
        // top-level `quick_add_words` block, because the browser is only ever
        // handed this one — see that block's own note for why it cannot live
        // in it.
        'quick_add_open' => 'Quick add',
        'quick_add_title' => 'Add a task',
        'quick_add_title_many' => 'Add multiple tasks',
        'quick_add_remove_line' => 'Remove this task',
        'quick_add_placeholder' => 'tomorrow 10:30-11:00 @who /space #label >Section',
        // Piped first halves; the box picks one at random on every open.
        'quick_add_placeholder_tasks' => 'Call the dentist|Schedule a meeting|Repair the car|Buy groceries|Water the plants',
        'quick_add_more_options' => 'More task options',
        'quick_add_attachment' => 'Attachment',
        // ⚠️ ONE LINE UNTIL IT IS CLICKED, so this string is the whole of
        // the second field until somebody wants it — it has to say what the
        // field is AND that there is a field, in the width of a grey line.
        'quick_add_note_placeholder' => 'Add a description…',
        // ⚠️ THE GLYPHS BESIDE THE BUTTON ARE NOT TRANSLATED — they are keys
        // on a keyboard, not words. This is the sentence behind them.
        'quick_add_note_keys' => 'Add the task — ⌘/Ctrl + Enter, from either field',
        'quick_add_paste_split' => 'First line stays the name; the rest becomes the description.',
        // ⚠️ THE OPT-OUT FROM A MULTI-LINE PASTE — Add files one task per line;
        // this collapses them into one title + brief.
        'quick_add_split' => 'Add as description instead',
        'quick_add_split_done' => 'Filed :count tasks in :board.',
        // ⚠️ IT STOPS AT THE FIRST REFUSAL and says how far it got: what is
        // left in the box afterwards is exactly what was not filed.
        'quick_add_split_stopped' => 'Filed :count of :total. :error',
        'quick_add_undo' => 'Undo',
        'quick_add_undone' => 'Put back. Nothing was filed.',
        'quick_add_undo_failed' => 'Could not take it back — open it and delete it there.',
        // ⚠️ NOT "Close". Esc keeps what was typed on purpose, so this is
        // the only way to throw a sentence away — the word has to say so.
        'quick_add_clear' => 'Empty the box',
        // ⚠️ SAID ONLY ONCE A TIME IS ON SCREEN, and :example is built from
        // the clock the reader typed — so the four characters it is asking
        // for are the four they would type next.
        'quick_add_duration_tip' => 'Add an end time and it takes the length too — :example',
        'quick_add_no_name' => 'Give the task a name — everything typed so far is a date, a person or a label.',
        // ⚠️ THE OTHER WAY TO ARRIVE WITH NO NAME, and it needs a sentence of
        // its own: this reader typed the task one field too low, so telling
        // them what the TITLE parsed to describes a field they never used.
        'quick_add_name_in_note' => 'That is the description — the task still needs a name.',
        // The way out of it, offered beside that sentence.
        'quick_add_use_note_line' => 'Use its first line as the name',
        'quick_add_create_label' => 'Create the label ":name"',
        // ⚠️ SAID BESIDE EVERY DONE SECTION, in the sigil menu and in the
        // picker both. Filing into one COMPLETES the task on arrival —
        // TaskService::insert() calls markComplete() when the section says so
        // — and SpaceController::quickAdd() sends `is_done` for exactly this.
        // A composer that dropped a task into "Done" without a word would be
        // closing work the moment it was written down.
        'quick_add_section_done' => 'completes the task',
        'quick_add_no_match' => 'Nothing on :board matches.',
        'quick_add_saved' => 'Added to :board.',
        // The way to the task just added — the space behind is not repainted,
        // so this link is the only place it exists on screen.
        'quick_add_open_task' => 'Open it',
        // The chip's own text fills :name — "Tomorrow", somebody's name, a
        // label — so this needs no vocabulary of its own.
        'quick_add_remove' => 'Remove :name',
        // ⚠️ Said when a space is CHOSEN, not when the task is saved: an
        // assignee, a label and a column are all resolved against one space,
        // and switching space is what invalidates them.
        'quick_add_assignee_dropped' => ':name cannot see :board, so the task is left unassigned.',
        'quick_add_label_dropped' => ':board has no label called :name.',
        'quick_add_section_dropped' => ':board has no column called :name.',
        // ⚠️ NOT save_failed. Nothing has been typed when this can fire, let
        // alone sent; "Could not save" over an empty box is a message about a
        // write that never happened.
        'quick_add_boards_failed' => 'Could not load the spaces you can file into.',
        // A read that failed and will be retried on the next keystroke, so it
        // says what is still working rather than what is not.
        'quick_add_vocabulary_failed' => 'Could not load what that space offers. Keep typing — the name and the date still work.',
        // What a chip says about a label the box is about to invent.
        'quick_add_new_label_badge' => 'new',
        'quick_add_labels' => ':count labels',
        // ⚠️ SAID AFTER THE TASK EXISTS, not before. A file cannot be posted
        // until there is a task id to post it to, so this is the gap between
        // "added" and the attachment landing.
        'quick_add_files_none' => 'The task was added, but no file could go with it.',
        // ⚠️ Said when the repeat menu cannot compose the words — the word
        // table did not ship with the panel. A menu that answered a press by
        // closing would look like the box misreading the sentence.
        'quick_add_repeat_unavailable' => 'Could not write that rule.',

        // ── The task detail panel, now React (work surfaces page 10) ──
        //
        // ⚠️ `TaskDetailView.tsx` DRAWS THE WHOLE PANEL, interactively —
        // popovers open without a round trip and tabs switch client-side —
        // so its section headings and its own actions have to come from
        // window.t() rather than the top level's `__()`, the same reason
        // the trash's page and the quick-add box are in this group.
        //
        // ⚠️ TEN OF THESE ALSO NAME A TOP-LEVEL KEY, AND SAY THE SAME
        // THING VERBATIM — `search`/`trash_*`'s own precedent for a
        // sentence with two readers: `description`, `boards` (this
        // product's "SPACE", NOT "BOARD" rule, above), `custom_fields`,
        // `attachments`, `labels`, `dependencies`, `move_to_space`,
        // `request_changes`, `reject`, `no_subtasks` and `no_space`. The
        // rest are new: this panel's own headings, its sub-tasks' add and
        // remove, and its two empty states.
        //
        // ⚠️ `task_title` IS THE TITLE FIELD'S ACCESSIBLE NAME, NOT THE
        // NOUN — `titleLabel` in `TaskDetailView.tsx`'s own `labels` prop,
        // read by the text input's `accessibilityLabel`. It was drawn as
        // the bare key `task` until this pass renamed it; a locale missing
        // it read literally as the English word by coincidence, which is
        // what made the miss invisible.
        'task_title' => 'Title',
        'description' => 'Description',
        'people' => 'People',
        'schedule' => 'Schedule',
        'boards' => 'Spaces',
        'task_kind' => 'Type',
        'source' => 'Source',
        'approval_decision' => 'Decision',
        'actions' => 'Actions',
        'custom_fields' => 'Fields',
        'attachments' => 'Attachments',
        'labels' => 'Labels',
        'dependencies' => 'Dependencies',
        'history' => 'Activity',
        'comments_tab' => 'Comments',
        'activity_tab' => 'Activity',
        'task_history_all' => 'All activity',
        'task_history_load_older' => 'Load older',
        'move_to_space' => 'Move to space…',
        'request_changes' => 'Request changes',
        'reject' => 'Reject',
        'add_person' => 'Add person',
        // ⚠️ A PLAIN WORD, NOT A SENTENCE — the assignee pencil's tooltip
        // AND the picker dialog's own heading when it opens on the
        // assignee rather than a follower (`reassignLabel` in
        // `TaskDetailPeopleProps`, concatenated with the assignee's own
        // name the way `BoardsRow`/`DependencyList` already build theirs).
        'assignee_change' => 'Change',
        // ⚠️ GENERIC, AND SUB-TASKS ONLY — every other remove on this panel
        // reuses an existing key (`source_remove`, `remove_label`,
        // `dependency_remove` above).
        'remove' => 'Remove',
        'no_subtasks' => 'No sub-tasks yet. Add one below to break this into steps.',
        'description_more' => 'More',
        'description_less' => 'Less',
        'no_activity' => 'Nothing here yet.',
        'no_space' => 'No space',
        'post_comment' => 'Post',
        // ⚠️ DUPLICATED FROM THE ROOT SCOPE, the same way `field_yes`/`field_no`
        // are — the list row's own inline date/label editors read the `js`
        // copy through `PijuT`, which the root-scope entry above is never
        // handed to a browser.
        'add_due_date' => 'Add due date',
        'add_label_short' => 'Add label',
        // ⚠️ THE TITLE INPUT'S OWN `aria-label`, EXACTLY AS ODD AS
        // `list-row.blade.php:297` DRAWS IT: not the task's own name, the
        // column's — `js.tasks`, duplicated from the root-scope `tasks`
        // entry the same way the two keys above are.
        'tasks' => 'Tasks',
        'mobile_needs_connection' => 'Needs a connection',
        'share_task_link' => 'Share task link',
        'mobile_wait_for_sync' => 'This task\'s changes are still going out. Try again in a moment.',
        // ── Custom field refusals — one sentence for web, API and desktop ──
        'field_takes_type' => '":name" takes a :type.',
        'field_choice_not_offered' => 'That is not one of the choices ":name" offers.',
        'field_type_number' => 'number',
        'field_type_date' => 'date',
        'field_type_text' => 'text',
        'field_type_select' => 'select',
        'field_type_checkbox' => 'checkbox',
        // ── B1 desktop strings: new keys (workLabels()/buildChrome) — the
        // ones copied verbatim from elsewhere are in TranslationsAgreeTest::COPIED ──
        'desktop_home' => 'Home',
        'desktop_appearance' => 'Appearance',
        'desktop_activity_filter_kind' => 'What happened',
        'desktop_activity_filter_window' => 'How far back',
        'desktop_activity_all_boards' => 'Every space',
        'desktop_activity_all_kinds' => 'Everything',
        'desktop_activity_kind_done' => 'Finished and reopened',
        'desktop_activity_kind_said' => 'Written',
        'desktop_activity_kind_when' => 'Deadlines and time',
        'desktop_activity_kind_where' => 'Moved',
        'desktop_activity_kind_new' => 'Created and binned',
        'desktop_activity_only_person' => 'Showing one person only.',
        'desktop_activity_show_everyone' => 'Show everyone',
        'desktop_event_someone' => 'Someone',
        'desktop_activity_last_looked' => 'you last looked on :at',
        'desktop_activity_only_named' => 'Showing only :name.',
        'desktop_home_space_open' => 'Open',
        'desktop_write_comment' => 'Write a comment…',
        'desktop_edit_comment' => 'Edit comment',
        'desktop_md_attach' => 'Attach a file',
        'desktop_your_spaces_recent' => 'Recent',
        'desktop_your_spaces' => 'Your spaces',
        'desktop_home_customise_hint' => 'Some widgets are hidden. Click on Customise to add them.',
        'desktop_home_card_add' => 'Add a widget',
        'desktop_home_customise_nothing' => 'Every widget is already on the page.',
        'desktop_home_hide_card' => 'Take this card off the page',
        'desktop_home_reset' => 'Reset the widgets',
        'desktop_any_priority' => 'Any priority',
        'any_kind' => 'Any type',
        'desktop_any_label' => 'Any label',
        'desktop_unlabelled' => 'No label',
        'desktop_window_next_week' => 'Next 7 days',
        'desktop_files_type_all' => 'Any type',
        'desktop_completion_status' => 'Completion status',
        'desktop_any_due' => 'Any deadline',
        'desktop_account' => 'Account',
        'desktop_appearance_theme' => 'Theme',
        'desktop_appearance_theme_system' => 'System',
        'desktop_appearance_theme_light' => 'Light',
        'desktop_appearance_theme_dark' => 'Dark',
        'desktop_search_kind_files' => 'Files',
        // ── B1 desktop strings: new keys (workLabels()/buildChrome) ──
        'desktop_nav_activity' => 'Activity',
        'today' => 'Today',
        'plan_jump' => 'Go to a day',
        'plan_jump_go' => 'Go',
        'plan_more' => 'More',
        'plan_more_week' => 'Week',
        'plan_more_view' => 'View',
        'plan_week_full' => 'Full week',
        'ai_plan_button' => 'Plan my day for me',
        'day_close_button' => 'Close the day',
        'week_open_button' => 'What this week is for',
        'week_close_button' => 'Close the week',
        'day_close_nudge' => 'The working day is over and this one is not closed yet.',
        'plan_more_nudge' => 'Something in this menu is waiting.',
        'week_open_nudge' => 'Nothing written down for this week yet.',
        'week_close_nudge' => 'The working week is over and it is not closed yet.',
        'week_close_last_nudge' => 'Last week was never closed.',
        'agenda_zoom' => 'Hour height',
        'agenda_zoom_in' => 'Taller hours',
        'agenda_zoom_out' => 'Shorter hours',
        'home_today_plan_empty' => '{0} No plan yet.|{1} No plan yet — 1 task due today.|[2,*] No plan yet — :count tasks due today.',
        'home_today_plan_more' => '+:count more|+:count more',
        'home_today_plan' => 'Today',
        'focus' => 'Focus',
        'desktop_plan_title' => 'Plan my day',
        'desktop_plan_previous' => 'Previous day',
        'desktop_plan_next' => 'Next day',
        'desktop_plan_waiting' => 'Waiting',
        'desktop_plan_empty' => 'Nothing in this pile.',
        'desktop_plan_all' => 'All tasks',
        'desktop_plan_overdue' => 'Overdue',
        'desktop_plan_today' => 'Due today',
        'desktop_plan_week' => 'Next 7 days',
        'desktop_plan_undated' => 'No date',
        'desktop_plan_clock' => 'Day clock',
        'desktop_plan_length' => 'Minutes',
        'desktop_plan_book' => 'Set this time aside',
        'desktop_plan_loading' => 'Reading your plan…',
        'desktop_plan_read_failed' => 'The saved plan could not be read.',
        'desktop_plan_no_slot' => 'No free slot remains in this workday.',
        'desktop_plan_drag_hint' => 'Drag a task onto the clock to set aside time. Its due date stays the same.',
        'desktop_plan_hint_show' => 'Show the hint',
        'desktop_plan_hint_hide' => 'Hide the hint',
        'desktop_plan_filter_label' => 'Narrow what is waiting',
        'desktop_plan_filter_placeholder' => 'Task or space…',
        'desktop_plan_filter_clear' => 'Show everything again',
        'desktop_plan_filter_none' => 'Nothing here matches.',
        'desktop_plan_open_task' => 'Open task',
        'desktop_plan_week_nav' => 'Days of this week',
        'desktop_pinned' => 'Pinned',
        'desktop_empty_tasks' => 'No tasks are saved in this workspace yet.',
        'desktop_empty_boards' => 'No spaces are saved on this device yet.',
        'desktop_empty_section' => 'This section has no saved tasks.',
        'desktop_empty_notes' => 'No notes on this space yet.',
        'desktop_search_tasks_label' => 'Search local tasks',
        'desktop_search_notes_label' => 'Search notes',
        'desktop_search_files_label' => 'Search local files',
        'desktop_search_tasks_waiting' => 'Type at least two characters to search tasks saved on this device.',
        'desktop_search_notes_waiting' => 'Type at least two characters to search notes.',
        'desktop_search_files_waiting' => 'Type at least two characters to search files saved on this device.',
        'desktop_search_tasks_empty' => 'No local tasks match your search.',
        'desktop_search_notes_empty' => 'No notes match your search.',
        'desktop_search_files_empty' => 'No local files match your search.',
        'desktop_search_capped' => 'Showing the first 40 matches. Refine your search to see more.',
        'desktop_search_files_hint' => 'Open a file to see its task. File contents open in the browser.',
        'desktop_back_to_tasks' => 'Back to tasks',
        'desktop_missing_task' => 'This task is no longer saved on this device.',
        'desktop_missing_note' => 'This note is no longer saved on this device.',
        'desktop_subtasks' => 'Subtasks',
        'desktop_no_comments' => 'No comments are saved for this task.',
        'desktop_somebody' => 'Somebody',
        'desktop_load_history' => 'Load history for these dates',
        'desktop_loading_history' => 'Loading history…',
        'desktop_history_offline' => 'Some history for these dates is not saved on this device. Go online to load it.',
        'desktop_history_missing' => 'Some history for these dates is not saved on this device.',
        'desktop_new_task_title' => 'New task title',
        'desktop_pin_space' => 'Pin space',
        'desktop_unpin_space' => 'Unpin space',
        'desktop_task_title' => 'Task title',
        'desktop_save_details' => 'Save details',
        'desktop_assign' => 'Assign',
        'desktop_confirm_delete' => 'Confirm delete',
        'desktop_send_comment' => 'Send',
        'desktop_comment_failed' => 'Your comment could not be saved on this device. Try again.',
        'desktop_save_comment' => 'Save comment',
        'desktop_delete_comment' => 'Delete comment',
        'desktop_note_empty' => 'This note has no text.',
        'desktop_new_note_title' => 'New note title',
        'desktop_add_note' => 'Add note',
        'desktop_note_title' => 'Note title',
        'desktop_note_failed' => 'Your note could not be saved on this device. Try again.',
        'desktop_reschedule_blurb' => 'Move the whole run forward and keep the gaps — the oldest lands on the day you pick, and what was three days behind it still is.',
        'desktop_reschedule_action' => 'Reschedule everything late',
        'desktop_oldest' => 'oldest',
        'desktop_last_lands' => 'last lands',
        'desktop_todays_plan' => 'Today’s plan',
        'desktop_no_pins' => 'No pinned spaces yet. Pin one from a space.',
        'desktop_cards_how' => 'Press ✕ on a section to take it off the page. Pick from the list below to put it back.',
        'desktop_reset_cards_hint' => 'Puts every widget back where it started, including the ones you have taken off.',
        'desktop_reset_confirm_body' => 'Every widget goes back where it started, including the ones you have taken off.',
        'desktop_late_one' => '1 task is late',
        'desktop_late' => ':count tasks are late',
        'desktop_moves_one' => '1 move',
        'desktop_moves' => ':count moves',
        'desktop_open_task' => 'Open task: :title',
        'desktop_open_board' => 'Open space: :name — :workspace',
        'desktop_section_named' => 'Section: :name',
        'desktop_activity_window_one' => 'the last day',
        'desktop_activity_window' => 'the last :count days',
        'desktop_activity_more_changes_one' => '1 more change',
        'desktop_activity_more_changes' => ':count more changes',
        'desktop_activity_empty_one' => 'Nothing happened in the last day that you can see.',
        'desktop_activity_empty' => 'Nothing happened in the last :count days that you can see.',
        'desktop_activity_empty_filtered_one' => 'Nothing of that sort happened in the last day that you can see.',
        'desktop_activity_empty_filtered' => 'Nothing of that sort happened in the last :count days that you can see.',
        'desktop_account_profile' => 'Profile',
        'desktop_account_security' => 'Security',
        'desktop_sign_out' => 'Sign out',
        'desktop_sign_out_unsent_title' => 'Sign out without sending your changes?',
        'desktop_sign_out_unsent_body' => 'Some changes on this computer haven’t been sent yet. Signing out erases them.',
        'desktop_sign_out_unsent_go' => 'Sign out and erase',
        'desktop_retry' => 'Try again',
        'desktop_signed_in_label' => 'Signed in',
        'desktop_file_too_large' => 'That file is larger than 25 MB.',
        'desktop_not_yet_synced' => 'Not yet synced',
        'desktop_about_title' => 'About :app',
        'desktop_unavailable_label' => 'Unavailable',
        'desktop_version_label' => 'Version',
        'desktop_device_label' => 'Device',
        'desktop_local_data_label' => 'Local data',
        'desktop_files_title' => 'Files',
        'desktop_files_empty' => 'No saved files in this space yet.',
        'desktop_file_uncached' => 'This file is not cached on this device. Connect to the internet to download it.',
        'desktop_file_cache_title' => 'Offline files',
        'desktop_file_cache_hint' => 'Recently opened files stay available without a connection. Older files are removed when the cache reaches its limit.',
        'desktop_file_cache_used' => 'Using :size',
        'desktop_file_cache_limit' => 'Maximum cache size',
        'desktop_file_cache_clear' => 'Clear cached files',
        'desktop_file_cache_cleared' => 'Cached files cleared.',
        'desktop_last_sync_label' => 'Last successful sync',
        'desktop_updates_signed_builds' => 'Updates are available in signed release builds.',
        'desktop_check_for_updates' => 'Check for updates',
        'desktop_update_and_restart' => 'Update and restart',
        'desktop_update_version_available' => 'Version :version is available.',
        'desktop_update_notice' => ':app :version is available.',
        'desktop_update_notice_view' => 'View update',
        'desktop_update_urgent' => ':app :version fixes a security issue or a serious bug. Please update now.',
        'desktop_update_confirm' => ':app :version is ready. :app will download it, install it and restart.',
        'desktop_update_not_now' => 'Not now',
        'desktop_release_notes' => 'Release notes',
        'desktop_update_deferred' => 'Finish migration or sync, then try installing again.',
        'desktop_up_to_date' => ':app is up to date.',
        'desktop_update_failed' => 'The update could not be completed. Try again.',
        'desktop_checking_for_updates' => 'Checking for updates…',
        'desktop_downloading_update' => 'Downloading update…',
        'desktop_installing_update' => 'Installing update…',
        'desktop_restart_failed' => 'Restart could not be completed. Try again, or quit and reopen :app.',
        'desktop_restart_app' => 'Restart :app',
        'mobile_update_ready' => 'An update is ready.',
        'desktop_windows_install_note' => 'On Windows, installing closes :app and starts the installer.',
        'desktop_task_read_failed' => 'Your saved task could not be read. Try again.',
        'desktop_tasks_read_failed' => 'Your saved tasks could not be read. Try again.',
        'desktop_change_save_failed' => 'Your change could not be saved on this device. Try again.',
        'desktop_attachment_failed' => 'That file could not be attached.',
        'quick_service_files' => 'Files to attach',
        'quick_service_file_remove' => 'Remove :name',
        'quick_service_files_remove_all' => 'Remove all',
        'quick_service_files_capped' => 'Only the first 10 files were added.',
        'quick_service_files_over_total' => 'Past the 50 MB one task can take at once.',
        'desktop_history_load_failed' => 'History could not be loaded. Your saved tasks are still available. Try again when online.',
        'desktop_saved_task_work_label' => 'Saved task work',
        'desktop_changes_waiting_one' => '1 change waiting to sync.',
        'desktop_changes_waiting' => ':count changes waiting to sync.',
        'desktop_reading_tasks' => 'Reading saved tasks…',
        'desktop_expand_sidebar' => 'Expand sidebar',
        'desktop_collapse_sidebar' => 'Collapse sidebar',
        'desktop_task_views_label' => 'Task views',
        'desktop_sign_in_again' => 'Sign in again before changing tasks.',
        'desktop_workspace_unavailable' => 'Workspace is unavailable.',
        'desktop_time_block_unavailable' => 'This time block is no longer available.',
        'desktop_note_unavailable' => 'This note is no longer available.',
        'desktop_comment_unavailable' => 'This comment is no longer available.',
        'desktop_attachment_unavailable' => 'This file is no longer available.',
        'desktop_section_unavailable' => 'This section is no longer available.',
        'desktop_space_unavailable' => 'This space is unavailable.',
        'desktop_enter_task_title' => 'Enter a task title.',
        'desktop_title_too_long' => 'That title is too long.',
        'desktop_task_self_depend' => 'A task cannot depend on itself.',
        'desktop_task_depend_cross_space' => 'Tasks can only depend on tasks from the same space.',
        'desktop_task_depend_loop' => 'That would make a loop: the two tasks would each be waiting for the other.',
        'desktop_enter_comment' => 'Enter a comment.',
        'desktop_enter_note_title' => 'Enter a note title.',
        'desktop_enter_section_name' => 'Enter a section name.',
        'desktop_section_name_too_long' => 'That name is too long.',
        'desktop_no_transport' => 'No transport.',
        'desktop_history_online_only' => 'Older history can be fetched only while this desktop is online.',
        'desktop_sync_already_active' => 'Sync is already active for this desktop profile. Try again in a moment.',
        'desktop_invalid_saved_account' => 'Invalid saved account.',
        'desktop_profile_closed' => 'This profile is closed.',
        'desktop_account_mismatch' => 'The cached account does not match this profile.',
        'desktop_opening_workspace' => 'Opening your saved workspace…',
        'desktop_workspace_open_failed' => 'Your saved workspace could not be opened. Try again.',
        'desktop_sync_dismiss' => 'Dismiss',
        'desktop_sync_needs_sign_in' => 'Sync needs sign-in',
        'desktop_sync_locked_body' => 'Your local tasks remain available, but changes are locked until this desktop signs in again.',
        'desktop_sync_review_heading' => 'Sync review',
        'desktop_sync_needs_attention' => 'Sync needs attention. Your local tasks are still available.',
        'desktop_sync_changes_need_review' => 'Some saved changes need review. They have not been deleted.',
        'desktop_sync_now' => 'Sync now',
        'desktop_sync_leave_it' => 'Leave it',
        'desktop_sync_change_back' => 'Change it back',
        'mobile_sync_leave_all' => 'Leave them all',
        'desktop_rail_full' => 'The sidebar holds :count spaces. Unpin one to add another.',
        'mobile_sync_pin_lost' => '“:title” wasn’t pinned',
        'desktop_sync_working_offline' => 'Working offline',
        'desktop_sync_offline_body' => 'Your local tasks remain available. Sync will resume when this desktop can reach :app.',
        'desktop_sync_try_sync' => 'Try sync',
        'desktop_sync_heading' => 'Syncing',
        'desktop_sync_updating_body' => 'Updating your local tasks.',
        'desktop_lost_files_notice' => 'These files were not attached because :app closed before their task finished saving: :files. The tasks were saved; attach the files again.',
        'desktop_language_busy' => 'Finish or close quick add first — attachments may still be uploading.',
        'desktop_menu_file' => 'File',
        'desktop_menu_edit' => 'Edit',
        'desktop_menu_format' => 'Format',
        'md_bold' => 'Bold',
        'md_italic' => 'Italic',
        'md_underline' => 'Underline',
        'md_highlight' => 'Highlight',
        'md_strike' => 'Strikethrough',
        'md_paragraph' => 'Paragraph',
        'md_heading_1' => 'Heading 1',
        'md_heading_2' => 'Heading 2',
        'md_heading_3' => 'Heading 3',
        'md_numbered_list' => 'Numbered list',
        'md_list' => 'Bulleted list',
        'md_checklist' => 'Checklist',
        'md_quote' => 'Quote',
        'md_code' => 'Code',
        'md_code_block' => 'Code block',
        'md_link' => 'Link',
        'desktop_menu_shortcuts' => 'Keyboard Shortcuts',
        'desktop_menu_go' => 'Go',
        'desktop_menu_window' => 'Window',
        'desktop_menu_help' => 'Help',
        'desktop_menu_guide' => 'User Guide',
        'desktop_menu_about' => 'About :app…',
        'desktop_menu_check_updates' => 'Check for Updates…',
        'desktop_menu_update_to' => 'Update to :app :version…',
        'desktop_menu_export_diagnostics' => 'Export Diagnostics…',
        'desktop_menu_new_task' => 'New Task',
        'desktop_menu_new_task_ellipsis' => 'New Task…',
        'desktop_menu_new_note' => 'New Note…',
        'desktop_menu_new_focus' => 'New Focus',
        'desktop_menu_open_app' => 'Open :app',
        'desktop_menu_find' => 'Find',
        'desktop_menu_settings' => 'Settings…',
        'desktop_menu_forward' => 'Forward',
        'desktop_menu_close_window' => 'Close Window',
        'desktop_menu_open_at_login' => 'Open at Login',
        'desktop_menu_quit' => 'Quit :app',
        'desktop_menu_undo' => 'Undo',
        'desktop_menu_redo' => 'Redo',
        'desktop_menu_cut' => 'Cut',
        'desktop_menu_copy' => 'Copy',
        'desktop_menu_paste' => 'Paste',
        'desktop_menu_select_all' => 'Select All',
        'desktop_menu_minimize' => 'Minimize',
        'desktop_menu_hide' => 'Hide :app',
        'desktop_menu_hide_others' => 'Hide Others',
        'desktop_menu_show_all' => 'Show All',
        // ── A1 desktop Settings: the rail and the Desktop tab — the copies are in TranslationsAgreeTest::COPIED ──
        'desktop_settings_section_account' => 'Account',
        'desktop_settings_section_preferences' => 'Preferences',
        'desktop_settings_section_connections' => 'Connections',
        'desktop_settings_notifications' => 'Notifications',
        'desktop_settings_new_tasks' => 'New tasks',
        'desktop_settings_goals' => 'Goals',
        'desktop_settings_focus' => 'Focus',
        'desktop_settings_calendars' => 'Calendars',
        'desktop_settings_mail_to_task' => 'Email to task',
        'desktop_settings_search_label' => 'Search the settings\' tabs by name…',
        'desktop_settings_search_placeholder' => 'Search settings…',
        'desktop_settings_search_none' => 'Nothing in settings matches “:term”.',
        'desktop_settings_timezone_narrow' => 'Type more to narrow the list',
        'desktop_settings_save' => 'Save',
        'desktop_settings_desktop' => 'Desktop app',
        // The Desktop app tab's own sub-tabs (too much for one page).
        'desktop_settings_desktop_shortcuts' => 'Shortcuts',
        'desktop_settings_desktop_calendars' => 'Calendars & Reminders',
        'desktop_settings_read_only' => 'This device was paired to read only, so it cannot change settings.',
        'desktop_settings_open_at_login_hint' => 'Opens :app when you sign in to this computer.',
        'desktop_setting_notes_in_window' => 'Open notes in a new window',
        'desktop_setting_notes_in_window_hint' => 'A note you pick opens in a window of its own instead of beside the list.',
        'desktop_setting_spotlight' => 'Show notes and tasks in Spotlight',
        'desktop_setting_spotlight_hint' => 'Search a note or an open task by its title from Spotlight. Off removes them from Spotlight.',
        'desktop_link_missing' => 'That item is not on this device — it may not be synced yet, or it belongs to another account.',
        // S2a: this computer's own task reminders (Settings › Desktop, and a notification's buttons).
        'desktop_reminders_on' => 'Remind me on this Mac',
        'desktop_reminders_on_windows' => 'Remind me on this computer',
        'desktop_reminders_on_hint' => 'This Mac rings your task reminders itself, even offline. It is a channel of its own: it never silences your email or phone reminders. Your system settings can still block :app\'s notifications.',
        'desktop_reminders_on_hint_windows' => 'This computer rings your task reminders itself, even offline. It is a channel of its own: it never silences your email or phone reminders. Your system settings can still block :app\'s notifications.',
        'desktop_reminders_on_zone' => 'Rings on this computer\'s clock (:zone).',
        'desktop_reminder_done' => 'Done',
        'desktop_reminder_snooze' => 'Snooze 10 min',
        // S2b: the reminders row's link to the system settings; the Dock badge and the tray's Today rows (Settings › Desktop).
        'desktop_reminders_settings' => 'Notification settings',
        'desktop_reminders_blocked' => 'Notifications are blocked in System Settings.',
        // The reminders row's notification status: the Allow button, and why nothing rings.
        'desktop_reminders_not_asked' => 'Notifications: not asked yet.',
        'desktop_reminders_allowed' => 'Notifications: allowed.',
        'desktop_reminders_allow' => 'Allow notifications',
        'desktop_reminders_unbundled' => 'Not running from :app.app: this build cannot ring reminders.',
        'desktop_reminders_diagnostic' => 'Waiting in macOS: :pending · Last error: :error',
        'desktop_reminders_no_error' => 'none',
        'desktop_badge_on' => 'Show overdue count on the Dock',
        'desktop_tray_today_on' => 'Menu bar icon and panel',
        'desktop_tray_today_empty' => 'No tasks to show',
        'desktop_tray_needs_you' => 'Needs you now',
        'desktop_tray_next_seven' => 'Next 7 days',
        'desktop_tray_open_main' => 'Open Main Window',
        'desktop_tray_search_waiting' => 'Type at least two characters to search tasks and notes.',
        'desktop_tray_search_empty' => 'No tasks or notes match your search.',
        'desktop_tray_open_note_in_app' => 'Open in app',
        'desktop_tray_new' => 'New',
        'desktop_tray_view_options' => 'View options',
        'desktop_tray_group_by' => 'Group by',
        'desktop_tray_sort_by' => 'Sort by',
        'desktop_tray_order' => 'Order',
        'desktop_tray_date' => 'Date',
        'desktop_tray_title' => 'Title',
        'desktop_tray_none' => 'None',
        'desktop_tray_ascending' => 'Ascending',
        'desktop_tray_descending' => 'Descending',
        'desktop_tray_more_actions' => 'More actions',
        'desktop_tray_notes' => 'Notes',
        'desktop_tray_latest' => 'Latest',
        'desktop_tray_no_recent_notes' => 'No notes written lately.',
        'desktop_tray_no_pinned_notes' => 'No notes pinned yet.',
        'desktop_tray_today_on_windows' => 'System tray icon and panel',
        // S1a: Settings › Desktop › Mac calendars, and an event with no title.
        'desktop_mac_calendars' => 'Mac calendars',
        'desktop_mac_calendars_hint' => 'Shows the events of the calendars you choose beside your tasks, read-only. They stay on this Mac: :app never stores or uploads them.',
        'desktop_mac_calendars_denied' => 'Calendar access is turned off for :app in System Settings › Privacy & Security › Calendars.',
        'desktop_mac_calendars_restricted' => 'Calendar access is restricted on this Mac, by a device profile or Screen Time.',
        'desktop_mac_calendars_unavailable' => 'This copy of :app cannot read your calendars.',
        'desktop_mac_calendars_settings' => 'Calendar privacy settings',
        'desktop_mac_calendars_none' => 'There are no calendars on this Mac.',
        'desktop_mac_event_untitled' => '(Busy)',
        // S1b: Settings › Desktop › "Import from Reminders…".
        'desktop_reminders_import' => 'Import from Reminders…',
        'desktop_reminders_import_hint' => 'Reads the list you choose, once. Nothing syncs back, the list stays untouched, and :app never writes to Reminders.app.',
        'desktop_reminders_import_denied' => 'Reminders access is turned off for :app in System Settings › Privacy & Security › Reminders.',
        'desktop_reminders_import_restricted' => 'Reminders access is restricted on this Mac, by a device profile or Screen Time.',
        'desktop_reminders_import_unavailable' => 'This copy of :app cannot read your reminders.',
        'desktop_reminders_import_settings' => 'Reminders privacy settings',
        'desktop_reminders_import_grant' => 'Allow access',
        'desktop_reminders_import_choose_list' => 'Choose a list',
        'desktop_reminders_import_none' => 'There are no reminder lists on this Mac.',
        'desktop_reminders_import_choose_board' => 'Choose a space',
        'desktop_reminders_import_button' => 'Import',
        'desktop_reminders_import_summary' => 'Imported :imported · already there :already · :repeats repeating not carried',
        'desktop_reminders_import_failed' => 'That import could not finish. Try again.',
        // A reminder with no title, or only whitespace, once trimmed.
        'desktop_reminders_import_untitled' => 'Untitled reminder',
        'desktop_settings_email_browser' => 'Change in your browser',
        'desktop_settings_email_show_address' => 'Show address',
        'desktop_settings_email_show_address_hint' => 'Opens in your browser, signed in as this account.',
        // Settings › Appearance › App icon on a Mac (A1b): the Dock's, per device.
        'desktop_app_icon_hint' => 'Which icon shows in the Dock on this Mac. The menu bar icon stays as it is.',
        // ── A3 desktop Settings: Calendars — feed URLs, Google connect and feed create/regenerate stay browser-only ──
        'desktop_settings_calendars_show_in_browser' => 'Show in your browser',
        'desktop_settings_calendars_google_connect_warning' => 'This opens your browser and links whichever :app account is signed in there — sign in as this account first if it is not already.',
        'desktop_settings_workspace' => 'Workspace settings',
        'desktop_settings_workspace_general' => 'General',
        'desktop_settings_workspace_people' => 'People',
        'desktop_settings_workspace_teams' => 'Teams',
        'desktop_settings_workspace_reminders' => 'Reminders',
        'desktop_settings_workspace_ai' => 'AI assist',
        'desktop_settings_workspace_templates' => 'Templates',
        'desktop_settings_workspace_payments' => 'Payments',
        'desktop_settings_workspace_new' => 'Start another workspace',
        'desktop_settings_workspace_invite_for' => 'For :name. Send this to the person; it is not shown again.',
        'desktop_settings_workspace_teams_browser' => 'Create and edit teams in your browser',
        'desktop_settings_space' => 'Space settings',
        'desktop_settings_space_share_browser' => 'Show the address in your browser',
        'desktop_settings_workspace_templates_empty' => 'This workspace has no templates yet.',
        'desktop_settings_workspace_template_name' => 'Template name',
        'desktop_settings_workspace_member_note' => 'The rest of this workspace’s settings are for its admins.',
        'desktop_settings_workspace_plan_browser' => 'Change the plan in your browser',
        'desktop_settings_workspace_waiver_browser' => 'Apply in your browser',
        'desktop_settings_dateline_profile' => 'Your account',
        'desktop_settings_dateline_appearance' => 'How your screens look — yours alone',
        'desktop_settings_dateline_notifications' => 'Yours alone — nobody else sees or changes these',
        'desktop_settings_dateline_new_tasks' => 'How your quick-add box opens — yours alone',
        'desktop_settings_dateline_focus' => 'How your timer runs, and whether it counts.',
        'desktop_settings_dateline_habits' => 'Whether Habits shows in the rail, and the play-money currency.',
        'desktop_settings_dateline_calendars' => 'Your work and your week, in both directions',
        'desktop_settings_dateline_email' => 'Your own address, and what arrives on it',
        'desktop_section_back' => 'Back to your work',
        'desktop_collaboration' => 'Collaboration',
        'desktop_personal_workspace' => 'Personal workspace',
        'desktop_workspace_which_show' => 'Show',
        'desktop_quit_sync_waiting' => 'Sending your changes… (:count left)',
        'desktop_quit_sync_stuck' => 'Some changes couldn’t be sent. They’ll be sent next time.',
        'desktop_quit_now' => 'Quit now',
        'quick_duration' => 'Duration',
        'quick_duration_custom' => 'e.g. 45, 1h30',
        'quick_description_placeholder' => 'Add a description…',
        'add_block' => 'Add block',
        'quick_cancel' => 'Cancel',
        'quick_hint' => ':keys add · esc close',
        'quick_add_no_labels' => 'No labels yet.',
        'quick_add_no_sections' => 'No sections yet. Everything sits in No section until you add one.',
        'quick_priority_none' => 'No priority',
        'quick_task_added' => 'Added “:title”',
        'quick_block_added' => 'Block added',
        'quick_added_count' => ':count added',
        'quick_block_ignores' => 'Not used for a time block — kept for a task.',
    ],

    // ─────────────────────────────────────── the words quick add reads a date in
    //
    // ⚠️ NOT IN THE `js` BLOCK, and it cannot be: the controllers hand the
    // browser `(array) __('app.js')` and `window.t()` resolves ONE string per
    // key. A parser needs the whole list, so quick-add.blade.php ships this
    // block as its own json_encode()d blob instead.
    //
    // ⚠️ PIPE-SEPARATED, NOT AN ARRAY, and that is a rule rather than a style.
    // TasksTranslationsTest flattens ONE level and compares the key sets of the
    // three files: with arrays here every alias would be its own key
    // (`quick_add_words.tomorrow.1`), so a locale that knows one synonym more
    // than English would fail the parity check for knowing its own language
    // better. As one string per concept each file is free to list as many
    // spellings as its staff actually type.
    //
    // ⚠️ WEEKDAY AND MONTH NAMES ARE DELIBERATELY ABSENT. They come from Intl
    // in the browser, keyed on the page's own lang — the same rule
    // web/dueLabel.ts states at the top of the file, and for the same reason: a
    // third copy of the weekday names is a third thing to keep in step.
    // `am`/`pm` are absent for the opposite reason — they are Latin
    // abbreviations, written the same way in all three languages.
    //
    // ⚠️ ENTRIES MAY BE SEVERAL WORDS, AND THEY OVERLAP ON PURPOSE — Spanish
    // "esta noche" begins with "esta", Italian "fine settimana" ends with
    // "settimana". The parser must therefore try the LONGEST match first;
    // matching in table order would read "esta noche" as *this* followed by a
    // stray word.
    //
    // Everything here is matched lower-cased and accent-sensitive.
    'quick_add_words' => [
        'today' => 'today',
        'tomorrow' => 'tomorrow|tmrw',
        'yesterday' => 'yesterday',
        'tonight' => 'tonight',
        'weekend' => 'weekend',
        // "next monday" — the occurrence after this week's.
        'next' => 'next',
        // "this friday" — the one in the week we are in.
        'this' => 'this',
        // "in 2 days". The keyword is required: a bare number is never a date.
        'in' => 'in',
        // "in a week", where the count is a word rather than a digit.
        'article' => 'a|an',
        'day' => 'day|days',
        'week' => 'week|weeks',
        'month' => 'month|months',
        'year' => 'year|years',
        // Swallowed in front of a clock time, so "at 10:30" leaves no "at"
        // behind in the task's name.
        'at' => 'at',
        // ─────────────────────────────────────────── and how often it comes back
        //
        // ⚠️ READ BEFORE THE DATE, because "every monday" contains a weekday
        // and the date rules would otherwise claim it as a due date and leave
        // "every" in the task's name. quick-add-parse.js states the ordering.
        'every' => 'every|each',
        // "every weekday" is a WEEKLY rule wearing Monday to Friday — there is
        // no weekday frequency, here or in the schema. Tried before `day`,
        // since the Italian "giorni feriali" starts with a spelling of it.
        //
        // ⚠️ THE SINGULAR GOES FIRST in every locale: the repeat picker writes
        // the FIRST spelling in the entry, and matching does not care about the
        // order because the parser sorts by length.
        'weekday' => 'weekday|weekdays',
        // "every monday and thursday" — one rule, two days a week.
        'and' => 'and',
        // ⚠️ THERE IS NO BARE "weekly" HERE, and it is not an omission. It
        // was a spelling of its own and it took the first word out of the
        // commonest titles in this module — "Weekly report" was filed as
        // "report" — because a matched token is cut from the title and nothing
        // in this box rejects a match. The keyword is what tells an
        // instruction from a sentence, exactly as `in` does for a number.
        // the newer sentence words: "day after tomorrow", clock-less times of day, durations, reminders
        'after_tomorrow' => 'day after tomorrow',
        'hour' => 'hour|hours|hr|hrs',
        'minute' => 'minute|minutes|min|mins',
        'for' => 'for',
        'morning' => 'morning',
        'noon' => 'noon|midday',
        'afternoon' => 'afternoon',
        'evening' => 'evening',
        'end_of_month' => 'end of month|end of the month|eom',
        'remind' => 'remind|remind me',
        'before' => 'before',
    ],
    'pin_limit_reached' => 'You can pin up to :count tasks. Unpin one to make room.',
    'quick_no_date' => 'No date',
    'quick_pinned' => 'Pinned',
    'quick_held' => 'Snoozed & someday',
    'quick_waiting' => 'Waiting on others',
    'quick_done_week' => 'Done in the last 7 days',
    'home_pinned_heading' => 'Pinned',
    'home_pinned_all' => 'See all pinned',

    // ──────────────────────────────────────────────── the list's own columns
    //
    // ⚠️ WHICH COLUMNS A LIST DRAWS IS THE READER'S OWN, kept per admin per
    // space — see App\Services\Tasks\ColumnPreference. Every heading carries a
    // menu; the `+` at the end of the row brings back what is hidden.
    'column_options' => 'Options for :name',
    'move_column' => 'Move column',
    'move_column_left' => 'Move left',
    'move_column_right' => 'Move right',
    'hide_column' => 'Hide column',
    'add_column' => 'Add column',
    'no_hidden_columns' => 'Every column is on screen.',
    'manage_fields' => 'Manage custom fields',
    'group_by_this' => 'Group by this column',
    // ⚠️ A COLUMN OF My tasks AND OF NOWHERE ELSE. A space is one space, so a
    // column repeating its name down every row would state nothing; My tasks
    // draws the reader's own private work beside work from spaces their
    // colleagues share, which is the difference between a note to self and a
    // commitment somebody is waiting on.
    'task_done' => 'Done',
    'task_visibility' => 'Task visibility',
    'visibility_only_me' => 'Only me',
    'add_due_date' => 'Add due date',

    // ───────────────────────────────────────────────────────── the demo space
    //
    // ⚠️ WRITTEN INTO THE DATABASE ONCE, in whatever language the admin was
    // reading when they first opened the module — see
    // App\Services\Tasks\TaskDemoSpaceService. Editing a line here changes the
    // spaces seeded from now on and none of the spaces already made, which is
    // right: by then somebody may have renamed the card or written under it.
    //
    // ⚠️ EVERY TITLE IS AN INSTRUCTION. A space of plausible-looking work
    // teaches nothing — the reader has to be told what to try and where.
    'demo' => [
        'space_name' => 'Demo space',
        'space_description' => 'A practice space of your own. Nothing in it is real work — rename it, empty it or delete it whenever you like.',

        'section_todo' => 'To do',
        'section_doing' => 'Doing',
        'section_done' => 'Done',

        'label_start' => 'Start here',
        'label_try' => 'Try it',
        'label_later' => 'Later',

        'field_effort' => 'Effort',
        'effort_small' => 'Small',
        'effort_medium' => 'Medium',
        'effort_large' => 'Large',

        'task_welcome' => 'Start here — this space is yours to break',
        'task_welcome_body' => "Everything here was made for you to practise on, so nothing you do to it matters.\n\n- **Open a card** to see its description, sub-tasks, labels and dates.\n- **Drag a card** between columns. Drop one in **Done** and it completes itself.\n- **Switch view** with Board / List / Calendar at the top of the page.\n- **Filter and sort** from the toolbar — by assignee, priority, label or date.\n- **Press Q** to write a whole task in one line, and **S** to search.\n- When you are done with it, delete this space from its settings.",

        'task_drag' => 'Drag this card to Doing',
        'task_drag_body' => 'Pick it up anywhere and drop it in the next column. On a phone, open it and change the section from inside.',

        'task_subtasks' => 'Open this one — it has sub-tasks',
        'task_subtasks_body' => 'Sub-tasks live in the panel that opens. Tick one off, add one of your own, or open one to give it sub-tasks of its own.',
        'subtask_done' => 'A sub-task that is already done',
        'subtask_open' => 'A sub-task with one of its own',
        'subtask_nested' => 'And here is that one',

        'task_filters' => 'Try the filters and the sort menu',
        'task_filters_body' => 'This one has no assignee, a low priority and a date ten days out — filter by any of those and watch it come and go. The filters live in the address bar, so a filtered view is something you can send to somebody.',

        'task_quick_add' => 'Write a whole task in one line',
        'task_quick_add_body' => "Press **Q** anywhere in :app and type the task the way you would say it out loud.\n\n- `tomorrow 10:30` sets the day and the time. So do `next monday`, `in 3 days` and `2 sep`. Write `10:30-11:00` and it takes the length too.\n- `@name` gives it to somebody, `#label` labels it, `>column` files it in one.\n- `/space` sends it somewhere else — another space, or your own list.\n- `!1` to `!4` set the priority, most urgent first.\n\nWhat it understood is highlighted while you type and said again underneath, so nothing is decided in secret. Anything you did not mean, click off.\n\n**S** searches: in a space it opens that space's own box, and everywhere else it looks across every space you can see.",

        'task_repeats' => 'This one repeats, and its whole schedule is one chip',
        'task_repeats_body' => "Open it and click the date chip. Start, day, time, reminder, repeat and length are all behind it, on two tabs.\n\n- **Date** — quick picks (Today, Tomorrow, Next week, Tonight), a month to page through, and times on the half hour. Type one instead if you prefer: `9:30` and `930` both land.\n- **Reminder** — how far ahead you want telling: on time, 5 or 30 minutes, an hour, a day, two days or a week. This one is set half an hour early.\n- **Repeat** — this one comes back weekly. Complete it and the next appears seven days later; the rule counts from the completion, not the calendar, so nothing piles up while the space sits closed.\n- **Duration**, on the second tab — how long the work takes. It is what draws the task as a block on the Day view, with its length written beside the name. This one is an hour and a half.\n\nNothing is written until **OK**, and that includes emptying: **Clear** blanks the whole panel, then OK is what makes it so.",

        'task_overdue' => 'This one is late, and says so',
        'task_overdue_body' => 'A date in the past is drawn in red everywhere it appears. Move the date or complete the task to clear it.',

        'task_views' => 'Look at this space as a list, then as a calendar',
        'task_views_body' => "All three views show the same tasks under the same filters. The list adds columns you can hide, reorder and sort from their own headings.\n\nThis one runs across three days, so the calendar draws it as a bar rather than a dot. Click the bar and **Shift + ←** or **→** slides the whole thing a day; **Alt + ←** or **→** moves its far end alone, which is how long the work takes. On the Day view it sits in the band above the hours and says which day it began.",

        'task_blocked' => 'This one is waiting for two things',
        'task_blocked_body' => "It cannot start yet, and the row says so — but the hourglass on it counts **one**, not two.\n\nOpen it and read **Dependencies**. It waits for a card still in Doing and for one already in Done, and a blocker that is finished is not in the way any more: it is drawn ticked and struck through, and it stops counting. That is the whole rule — the number is what is still blocking, not how many links there are.\n\nAdd one yourself with **Add something it waits for…**. The picker offers this space's tasks grouped by column, and refuses a link that would close a loop, because work in a loop could never start.\n\nNothing is locked, though. A blocked task can still be completed: you are asked first, and then it is done.",

        'task_blocker' => 'Finish this one and something else is freed',
        'task_blocker_body' => "Open it: under **Dependencies**, **Blocks** names the card being held up. It is the same link read from the other end, so it is never written twice and the two can never disagree.\n\nThat list is deliberately read-only. A dependency is cut from the side that waits, where you can see what cutting it changes.",

        'task_files' => 'Drop a file onto this card',
        'task_files_body' => "Open it and drop one on the dashed box — or several at once, and they go up one after another. A file let go anywhere else on the panel is swallowed harmlessly instead of taking the page with it.\n\nMost of what you attach can be read without saving it first. Pictures, PDFs and text of every kind open in place, sound and film play there, a **.docx** or an **.xlsx** is shown as a PDF made from it, and a **.zip** lists what is inside without being unpacked.",

        'task_duplicate' => 'Copy a whole column, not one card',
        'task_duplicate_body' => "Switch to **List** and use the **⋯** beside a column's name: **Duplicate section**, then where it goes — **In this space**, **In another space…** or **In a new space…**. A plan you have run once becomes one you can run again.\n\nYou choose where it lands — this space, another, or **a new space this copy creates** — what the copy is called, and exactly what travels with it: descriptions, sub-tasks, labels, custom fields, assignee, followers, attachments, and the dependencies between the copied tasks. Comments, history, logged time and repeat rules never travel, and the copies start unfinished. Sent to another space, labels and fields it does not have are left behind, and so is anybody who cannot open it. Sent to a new one, the labels and custom fields this work uses are created there — there is nobody else's vocabulary to disturb — but the people are still left out, because a copy does not grant anybody access. The new space is private and yours; its colour, icon and who else can see it are set afterwards in its settings.\n\n**Start the copies on** is the part worth knowing. Give it a day and the whole plan moves there: the earliest date in the section lands on that day and every other date keeps its distance from it, so a three-week plan is still three weeks long. Leave it empty and the dates are copied as they stand.",

        'task_finished' => 'Something already finished',
        'task_finished_body' => 'Completed tasks stay in the space until you hide them — the toolbar has a switch for that.',
        // ⚠️ APPENDED TO THE BODY ABOVE, and only on a space whose
        // dependency links were actually written — see
        // TaskDemoSpaceService::createTasks(). A card cannot say it is
        // holding something up on an instance where nothing is.
        'task_finished_blocking' => 'It is also the finished half of the lesson two cards up: something in **To do** was waiting for this, and completing it is what drew it ticked and struck through over there.',
    ],
    // ⚠️ THE ONE ORDER WHOSE DIRECTIONS ARE THE OBVIOUS WORDS. Everywhere else
    // in this file "ascending" would be a lie about half the columns — urgent
    // first is what a priority order is FOR — which is exactly why each key
    // spells its own two directions out. A name really does run A to Z.
    'sort_title' => 'Name',
    'sort_dir_title_asc' => 'A to Z',
    'sort_dir_title_desc' => 'Z to A',

    // ── The not-for-profit waiver ────────────────────────────────────────
    // ⚠️ THE NUMBERS ARE App\Support\Tenancy\Waivers', PASSED IN BY THE VIEWS.
    'system_nonprofits' => 'Non-profits',

    // ── System › Orphaned spaces ─────────────────────────────────────────
    // What an erasure leaves behind: a space whose every member was deleted
    // is reachable by nobody and listed nowhere else. See
    // App\Services\OrphanedSpaces.
    'system_spaces' => 'Orphaned spaces',

    // ── System › Orphaned workspaces ─────────────────────────────────────
    // The same question one floor up. See App\Services\OrphanedWorkspaces.
    'system_workspaces' => 'Orphaned workspaces',
    'system_workspaces_count' => '{0} nothing orphaned|{1} one workspace|[2,*] :count workspaces',
    'system_workspaces_search' => 'Workspace name',
    'system_workspaces_none' => 'Every workspace has somebody in it.',
    'system_workspaces_lead' => 'Workspaces nobody is in — and nobody can wind up either, because every route that would asks to be an admin of one and there is no admin left. They keep their spaces, their tasks and their plan until somebody here starts the clock.',
    'system_workspaces_col_workspace' => 'Workspace',
    'system_workspaces_col_plan' => 'Plan',
    'system_workspaces_col_members' => 'People',
    'system_workspaces_col_spaces' => 'Spaces',
    'system_workspaces_col_tasks' => 'Tasks',
    'system_workspaces_col_reason' => 'Why',
    'system_workspaces_col_created' => 'Created',
    'system_workspace_reason_nobody' => 'Everybody in it was deleted or removed',
    'system_workspace_reason_suspended' => 'Everybody in it is suspended',
    'system_workspace_reason_dangling' => 'Its person is not there any more',
    'system_workspace_reason_suspended_hint' => 'Recoverable. Lifting the suspension gives it back — so the clock cannot be started from here.',
    'system_workspace_reason_dangling_hint' => 'A personal workspace whose account (:id) did not finish being erased. Finish that from the console first.',
    'system_workspace_schedule' => 'Start the clock',
    'system_workspace_schedule_body' => 'In :days days :name is deleted outright, with its :spaces and its :tasks. Every table cascades from that one row and there is no undo for it anywhere in this product.',
    'system_workspace_schedule_note' => 'Until then it is untouched, and the clock can be stopped from this page.',
    'system_workspace_schedule_confirm' => 'Type :name to confirm',
    'system_workspace_scheduled' => ':name is due to be deleted on :date.',
    'system_workspace_cancel' => 'Stop the clock',
    'system_workspace_cancelled' => ':name is no longer due to be deleted.',
    // ⚠️ NOT `system_workspace_due` — that key already exists above this file's `js`
    // group ("Winding up on", the card label on a workspace's page) and a second
    // definition here silently won, printing a literal `:date` on that card.
    'system_workspace_deleting' => 'Deleting :date',
    'system_workspace_spaces_count' => '{0} no spaces|{1} one space|[2,*] :count spaces',
    'system_workspace_tasks_count' => '{0} no tasks|{1} one task|[2,*] :count tasks',
    'system_workspace_occupied' => 'Somebody is in that workspace now. Nothing was scheduled.',
    'system_workspace_suspended_refused' => 'Everybody in that workspace is suspended, not deleted. Lift the suspension instead.',
    'system_workspace_unknown' => 'No workspace has that id.',
    'system_workspace_name_mismatch' => 'That is not its name. Nothing was scheduled.',
    'system_workspace_already_due' => 'That workspace is already due to be deleted.',
    'system_workspace_not_due' => 'That workspace is not due to be deleted.',
    'system_workspace_not_ours' => 'Somebody is in that workspace, so its own admins can stop the clock. Nothing was changed.',
    'system_workspace_not_written' => 'That could not be written. Nothing was changed — try again, and look at the log if it happens twice.',
    'system_spaces_count' => '{0} nothing orphaned|{1} one space|[2,*] :count spaces',
    'system_spaces_search' => 'Space or workspace name',
    'system_spaces_none' => 'Every space has somebody who can open it.',
    'system_spaces_lead' => 'Spaces nobody can open. Deleting an account takes their space access with it, so a private space whose only member was that person stays here with its tasks — invisible to every other screen, because the bin is drawn from the spaces a reader can reach.',
    'system_spaces_col_space' => 'Space',
    'system_spaces_col_workspace' => 'Workspace',
    'system_spaces_col_tasks' => 'Tasks',
    'system_spaces_tasks_count' => '{0} no tasks|{1} one task|[2,*] :count tasks',
    'system_spaces_col_reason' => 'Why',
    'system_spaces_col_created' => 'Created',
    'system_space_archived' => 'Archived',
    'system_space_reason_nobody' => 'Everyone who could open it was deleted',
    'system_space_reason_suspended' => 'Everyone who can open it is suspended',
    'system_space_reason_dangling' => 'A grant names an account that is not there',
    'system_space_reason_suspended_hint' => 'Recoverable. Lifting the suspension gives it back — so it cannot be pruned from here.',
    'system_space_reason_dangling_hint' => 'An erasure did not finish. Finish it from the console for that account before pruning this.',
    'system_space_trash' => 'Move to bin',
    'system_space_trash_body' => 'Everything on :name goes to the bin — :tasks in :workspace. Nobody in the product can take it back out, because the bin is drawn from the spaces a reader can reach and nobody can reach this one.',
    'system_space_trash_note' => 'It is hard-deleted :days days later, by the purge that empties every bin.',
    'system_space_trash_confirm' => 'Type :name to confirm',
    'system_space_trashed' => ':name is in the bin.',
    'system_space_reachable' => 'Somebody can open that space now. Nothing was deleted.',
    'system_space_suspended_refused' => 'Everyone who can open that space is suspended, not deleted. Lift the suspension instead.',
    'system_space_unknown' => 'No space has that id.',
    'system_space_already_binned' => 'That space is already in the bin.',
    'system_space_workspace_closing' => 'That workspace is being wound up, and its spaces go with it. Nothing was deleted.',
    'system_space_personal_refused' => 'That space is still somebody\'s personal space. Finish erasing the account it belongs to first.',
    'system_space_name_mismatch' => 'That is not its name. Nothing was deleted.',
    'system_nonprofits_pending_count' => '{0} nothing pending|{1} one pending|[2,*] :count pending',
    'system_nonprofits_hint' => 'Every workspace that has asked to pay nothing because it is a not-for-profit. Read the proof, then grant — the :plan plan at €0 for :months months — or refuse with a note the applicant will read.',
    'system_nonprofits_none' => 'Nobody has applied yet.',
    'system_nonprofits_col_workspace' => 'Workspace',
    'system_nonprofits_col_organisation' => 'Organisation',
    'system_nonprofits_col_registry' => 'Registry and number',
    'system_nonprofits_col_applicant' => 'Applied by',
    'system_nonprofits_col_state' => 'State',
    'system_nonprofits_proof' => 'Proof',
    'system_nonprofits_proof_gone' => 'Proof deleted after the decision',
    'system_nonprofits_until' => 'until :date',
    'system_nonprofits_grant' => 'Grant',
    'system_nonprofits_refuse' => 'Refuse',
    'system_nonprofits_refuse_note' => 'Why — the applicant reads this',
    'system_nonprofits_granted' => 'Waiver granted. The workspace is on the Max plan at €0 and its admins have been told.',
    'system_nonprofits_refused' => 'Waiver refused. The admins have been told, with your note.',
    'system_nonprofits_note_required' => 'A refusal needs a note: it is the one sentence the applicant will read.',

    'waiver_heading' => 'Not-for-profit waiver',
    'waiver_hint' => 'A registered not-for-profit pays nothing — now, and after billing starts. Apply with your registration number and a registry extract; a person reads it, and a granted waiver puts this workspace on the :plan plan at €0 for :months months.',
    'waiver_state_pending' => 'Application for :organisation received on :date. A person will read it and you will get an email either way.',
    'waiver_state_granted' => 'Waiver granted for :organisation until :until. This workspace pays nothing.',
    'waiver_state_renew' => 'It runs out on :until. Renew below with the same form.',
    'waiver_state_refused' => 'The application was refused on :date. You may apply again.',
    'waiver_state_expired' => 'The waiver ran out on :date. The plan is unchanged; apply again to renew it.',
    'waiver_organisation' => 'Organisation',
    'waiver_country' => 'Country (two letters)',
    'waiver_registry' => 'Registry',
    'waiver_registry_placeholder' => 'RUNTS, Charity Commission, 501(c)(3)…',
    'waiver_number' => 'Registration number',
    'waiver_proof' => 'Proof — registry extract or determination letter (PDF or image, under 10 MB)',
    'waiver_proof_hint' => 'Read once by a person and deleted :days days after the decision. The number is what the waiver rests on.',
    'waiver_note' => 'Anything we should know',
    'waiver_apply' => 'Apply for the waiver',
    'waiver_renew' => 'Renew the waiver',
    'waiver_personal' => 'A personal workspace is already free. The waiver is for an organisation\'s workspace.',
    'waiver_go' => 'Apply for a not-for-profit waiver',
    'waiver_applied' => 'Application received. A person will read it, and you will get an email either way.',
    'waiver_already' => 'An application is already pending, or the waiver is not yet due for renewal.',
    'waiver_status_pending' => 'Pending',
    'waiver_status_granted' => 'Granted',
    'waiver_status_refused' => 'Refused',
    'waiver_status_expired' => 'Expired',

    'waiver_mail_greeting' => 'Hello,',
    'waiver_mail_subject_received' => 'Your not-for-profit application for :workspace',
    'waiver_mail_subject_granted' => ':workspace pays nothing — waiver granted',
    'waiver_mail_subject_refused' => 'Your not-for-profit application for :workspace',
    'waiver_mail_subject_expiring' => 'The waiver for :workspace runs out soon',
    'waiver_mail_subject_expired' => 'The waiver for :workspace has run out',
    'waiver_mail_received' => 'We have received the not-for-profit application for :workspace. A person will read the proof and you will hear from us either way.',
    'waiver_mail_granted' => 'The waiver for :workspace is granted until :until. The workspace is on the :plan plan and pays nothing.',
    'waiver_mail_refused' => 'The not-for-profit application for :workspace was refused.',
    'waiver_mail_expiring' => 'The not-for-profit waiver for :workspace runs out on :until.',
    'waiver_mail_expired' => 'The not-for-profit waiver for :workspace has run out. The plan is unchanged.',
    'waiver_mail_note' => 'Note: :note',
    'waiver_mail_renew' => 'You may apply again from the plan tab of the workspace, with the same form.',
    'waiver_mail_action' => 'Open the plan tab',
    'report_mail_subject' => 'Content reported in :workspace',
    'report_mail_comment' => ':reporter reported a comment by :author in :workspace.',
    'report_mail_note' => ':reporter reported a note by :author in :workspace.',
    'report_mail_next' => 'As an admin you decide what to do: talk to its author, have it deleted, or remove the person from the workspace. The author has not been told.',
    'report_mail_says' => 'This is what was reported:',
    'report_mail_action' => 'Open :app',

    // ── Exporting a workspace ────────────────────────────────────────────
    'workspace_export_heading' => 'Export this workspace',
    'workspace_export_hint' => 'Everything in it — spaces, sections, tasks, comments, labels, fields, notes, time entries, teams and members — as one JSON file, or as a zip with one CSV per space that a spreadsheet can open. No secrets are in either.',
    'workspace_export_json' => 'Download as JSON',
    'workspace_export_csv' => 'Download spaces as CSV',
    'system_audit_action_mcp_read' => 'Read system information through an AI agent',
    'system_audit_action_token_admin_minted' => 'Created an AI agent token with system access',
    'system_audit_action_editor_switch' => 'Switched the editor or live editing',
    'collab_description_kept' => 'This version of the description was changed elsewhere while it was being edited live, and could not be merged:',
    'subtask_too_deep' => 'Sub-tasks can be nested :count levels deep.',
    'parent_would_cycle' => 'A task cannot be moved inside one of its own sub-tasks.',
    'assignee_stays_on_task' => 'The assignee is on this task because it is theirs. Change the assignee to take them off.',
    'subtask_cannot_repeat' => 'A sub-task cannot be set to repeat.',
    'task_not_recoverable' => 'That task cannot be restored.',
    'repeat_unknown_frequency' => 'That is not a repeat frequency.',
    'section_other_space' => 'That section belongs to a different space.',
    'activity_other_project' => 'That activity is not part of this space\'s project.',
    'time_entry_impossible' => 'Time is logged in minutes, from 1 up to :max, against a real date.',
    'timer_already_running' => 'A timer is already running. Stop it, or throw it away, before starting another.',
    'timer_none_running' => 'No timer is running.',
    'parent_other_space' => 'The parent task is in a different space.',
    'label_name_taken' => 'A label called ":name" already exists here.',
    'space_would_have_no_owner' => 'That would leave the space with no owner.',
    'personal_space_not_shared' => 'A personal space is yours alone: it cannot be shared with anybody.',
    'personal_space_cannot_delete' => 'A personal space cannot be deleted.',
    'rail_full' => 'The sidebar holds :count spaces. Unpin one to add another.',
    'field_other_space' => 'That field belongs to a different space.',
    'folder_other_space' => 'That folder belongs to a different space.',
    'folder_needs_a_name' => 'A folder needs a name.',
    'folder_name_taken' => 'This space already has a folder called ":name".',
    'field_name_taken' => 'This space already has a field called ":name".',
    'field_needs_a_name' => 'A field needs a name.',
    'field_unknown_type' => 'That is not a field type.',
    'field_template_gone' => 'That field template no longer exists. Reload the page.',
    'space_already_structured' => 'This space already has sections.',
    'personal_space_cannot_seed' => 'A personal space cannot be duplicated or saved as a template.',
    'demo_space_cannot_seed' => 'A demo space cannot be duplicated or saved as a template.',
    'template_other_workspace' => 'That template belongs to another workspace.',
    'select_needs_choices' => 'A dropdown needs at least one choice.',
    'select_too_many_choices' => 'A dropdown can offer :count choices.',
    'space_too_many_fields' => 'A space can have :count fields.',
    'task_unknown_type' => 'That is not a kind of task.',
    'approval_not_an_approval' => 'Only an approval task can be approved or rejected.',
    'approval_unknown_outcome' => 'That is not an approval outcome.',
    'bulk_unknown_action' => 'That is not something that can be done to several tasks at once.',
    'bulk_too_many' => 'Up to :max tasks can be changed at once.',
    'depend_on_itself' => 'A task cannot depend on itself.',
    'depend_would_cycle' => 'That would make a loop: the two tasks would each be waiting for the other.',
    'depend_cross_space' => 'Tasks can only depend on tasks from the same space.',
    'depend_too_many' => 'A task can have up to :max dependencies of each kind.',
    'task_needs_a_space' => 'A task has to be in at least one space. Delete it instead.',
    'home_needs_successor' => 'Make another space the home first, then remove this one.',
    'home_must_be_linked' => 'That space is not one this task is on.',
    'dependencies_unavailable' => 'Task dependencies are not available on this instance yet.',
];
