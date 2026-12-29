/**
 * My Tasks' shared list words for a client with no server to ask — the row
 * vocabulary `ListHost.tsx` builds with `t()`, the column words `MineScreen`
 * sends, and the "No section" choice. The web keeps `t()`.
 */
import { mineStrings } from './generated/mine';
import type { MineListViewProps } from './components/app/mine/MineListView';
import type { MineBulkBarLabels } from './components/app/mine/MineBulkBar';

export function mineLabels(locale: string) {
  const t = (key: string): string => mineStrings[locale]?.[key] ?? mineStrings.en[key] ?? key;
  const vocabulary: MineListViewProps['vocabulary'] = {
    selectTask: t('select_task'), unassigned: t('unassigned'),
    markComplete: t('mark_complete'), markIncomplete: t('mark_incomplete'),
    subtasks: t('subtasks'), nestedSubtasks: t('nested_subtasks'), repeats: t('repeat'),
    openSubtasks: (count: number): string => choice(t('open_subtasks_tick'), count),
    milestone: t('type_milestone'), approval: t('type_approval'), sections: t('sections'),
    tasksField: t('tasks'), priorityField: t('priority'),
    priorityLow: t('priority_low'), priorityMedium: t('priority_medium'), priorityHigh: t('priority_high'), priorityUrgent: t('priority_urgent'),
    assigneeField: t('assignee'), dueField: t('due'), addDueDate: t('add_due_date'), clearDate: t('clear_date'),
    dragHint: t('drag_hint'), openTaskDetails: t('open_task_details'), rowMenu: t('row_menu'), pending: t('task_row_pending'),
    searchPeople: t('assignee_search'), noPeopleMatch: t('assignee_no_match'),
    addLabel: t('add_label_short'), noLabelsInSpace: t('no_labels_in_space'),
    labelsBoard: t('labels_board'), labelsMine: t('labels_mine'), sourceOpen: t('source_open'),
  };
  return {
    vocabulary,
    columns: {
      title: t('tasks'), label: t('labels'), assignee: t('assignee'), collaborators: t('collaborators'), due: t('due'),
      priority: t('priority'), space: t('task_visibility'), workspace: t('workspace'),
    },
    /** The toolbar's search box — `MineSearchBox.tsx`'s own three keys. */
    search: { search: t('search'), placeholder: t('search_placeholder'), clear: t('search_clear') },
    unsectioned: t('unsectioned'),
    /** The empty state: nothing yet, or nothing under the filters (`js.empty_*`). */
    empty: { mine: t('empty_mine'), filtered: t('empty_filtered'), addTask: t('empty_add_task'), clearFilters: t('empty_clear_filters') },
    /** The header's `+ Add task` (`MineScreen::mast()`), a section's `+ Add task` row and its composer (`ListHost.tsx`). */
    addTask: t('add_task'), quickAddTooltip: `${t('quick_add_open')} · Q`, newTask: t('new_task'), sectionAddTask: t('section_add_task'),
    bulkSelect: t('bulk_select'), bulkCancel: t('bulk_cancel'),
    /** The phone's own ⋯/long-press entry — "Select"; the desktop toggle keeps the web's "Bulk select". */
    bulkSelectShort: t('bulk_select_short'),
    /** The day agenda's fold strips (`CalendarScreen.tsx`). */
    showEarlierHours: t('show_earlier_hours'), hideEarlierHours: t('hide_earlier_hours'),
    showLaterHours: t('show_later_hours'), hideLaterHours: t('hide_later_hours'),
    /** The month grid's day-jump aria-label (`app.open_day`) and the all-day band's "+N more" chip (`app.board_others`). */
    openDay: (date: string): string => t('open_day').replace(':date', date),
    /** The phone's continuous month: a tapped day's menu row (`app.open_in_agenda`). */
    openInAgenda: t('open_in_agenda'),
    others: (count: number): string => t('board_others').replaceAll(':count', String(count)),
    /** The view switch — `SpaceTabStrip::for()`'s `app.view` and the List tab's `app.list`. */
    view: t('view'), list: t('list'), board: t('board'), calendar: t('calendar'), timeline: t('timeline_view'),
    /** The board's own words — `MineScreen::boardChrome()`'s done flag, `Space::contextLabel()`'s "Personal task", `wip-count.blade.php`'s title. */
    doneSection: t('done_section'), personalTask: t('personal_task'),
    /** Section grouping's last group, list and board alike — `MyTasksController`'s `assignedGroup.label`. */
    assigned: t('scope_assigned'),
    wipOver: (count: number, limit: number): string => choice(t('wip_over'), count).replaceAll(':limit', String(limit)),
    wipWithin: (count: number, limit: number): string => choice(t('wip_within'), count).replaceAll(':limit', String(limit)),
    /** A promoted row's parent chip — `app.subtask_of`. */
    subtaskOf: (name: string): string => t('subtask_of').replace(':name', name),
    /** A drop the list cannot place, and the keyboard move's live-region words — `useMineRowMove.ts`'s own keys. */
    moveFailed: t('move_failed'), movedUp: t('moved_up'), movedDown: t('moved_down'),
    movedToSection: (name: string): string => t('moved_to_section').replace(':name', name),
    /** An answer a field refuses — `TaskFieldService::normalise()`'s two sentences. */
    fieldTakesType: (name: string, type: string): string => t('field_takes_type').replace(':name', name).replace(':type', t(`field_type_${type}`)),
    fieldChoiceNotOffered: (name: string): string => t('field_choice_not_offered').replace(':name', name),
    /** A checkbox field's cell and heading, and a field grouping's unanswered bucket. */
    fieldYes: t('field_yes'), fieldNo: t('field_no'), fieldNoAnswer: t('field_no_answer'),
    /**
     * A board's sections (3c): a column's tools (`MineScreen::boardChrome()`),
     * a list heading's menu (`ListHost.tsx`'s `sectionMenuLabels`), the name
     * prompt, the delete confirm and the duplicate dialog (`duplicateLabels`).
     */
    sections: {
      columnActions: t('column_actions'), sectionName: t('section_name'), moveColumn: t('move_column'),
      moveLeft: t('move_column_left'), moveRight: t('move_column_right'), hideLane: t('hide_lane'),
      hideLaneLast: t('hide_lane_last'), hiddenLanes: t('hidden_lanes'), addSection: t('add_section'),
      description: t('section_description'), boardDetails: t('board_details'), cardDetails: t('card_details'),
      closePanel: t('close_panel'),
      menu: {
        menu: t('section_actions'), rename: t('rename_section'), addSection: t('add_section'),
        addBefore: t('add_section_before'), addAfter: t('add_section_after'), duplicateSection: t('duplicate_section'),
        duplicateHere: t('duplicate_here'), duplicateToSpace: t('duplicate_to_space'), duplicateToNew: t('duplicate_to_new'),
        wip: t('section_wip'), subtasks: t('section_subtasks'), sections: t('section_sections'), expandAll: t('expand_all'),
        collapseAll: t('collapse_all'), hideEmptySections: t('hide_empty_sections'), showEmptySections: t('show_empty_sections'),
        deleteSection: t('delete_section'), back: t('menu_back'),
      },
      wipNone: t('wip_none'), wipN: (count: number): string => choice(t('wip_n'), count),
      nameLabel: t('section_name_label'), collapse: t('collapse_section'), dragHint: t('section_drag_hint'),
      nameAsk: t('section_name_ask'), newSection: t('new_section'), add: t('prompt_add'), cancel: t('confirm_cancel'),
      deleteConfirm: t('delete_section_confirm'), deleteCost: t('delete_section_cost'), deleteGo: t('delete_go'),
      duplicate: {
        title: t('duplicate_section'), close: t('close'), to: t('duplicate_to'), newSpace: t('duplicate_new_space'),
        newSpaceName: t('duplicate_new_space_name'), newSpaceHint: t('duplicate_new_space_hint'), name: t('duplicate_name'),
        of: t('duplicate_of'), details: t('duplicate_details'), tasks: t('duplicate_tasks'),
        detail: {
          description: t('duplicate_description'), subtasks: t('duplicate_subtasks'), labels: t('duplicate_labels'),
          fields: t('duplicate_fields'), assignee: t('duplicate_assignee'), followers: t('duplicate_followers'),
          attachments: t('duplicate_attachments'), dependencies: t('duplicate_dependencies'),
        },
        dates: t('duplicate_dates'), shiftTo: t('duplicate_shift_to'), shiftHint: t('duplicate_shift_hint'),
        acrossBoards: t('duplicate_across_boards'), intoNewSpace: t('duplicate_into_new_space'), never: t('duplicate_never'),
        cancel: t('confirm_cancel'), go: t('duplicate_go'),
      },
    },
    /**
     * The calendar (3d) — `MineScreen::calendarChrome()`'s words: the mode
     * picker and its details, the window bar's three links per mode, the drag
     * hint, the grid's and the year's own words, and a chip's vocabulary.
     */
    calendarChrome: {
      mode: {
        year: t('calendar_year'), month: t('calendar_month'), week: t('calendar_week'), days: t('calendar_days'), day: t('calendar_day'),
        schedule: t('calendar_schedule'),
      } as Record<'year' | 'month' | 'week' | 'days' | 'day' | 'schedule', string>,
      window: t('calendar_window'), details: t('calendar_details'),
      detail: (key: string): string => t(`detail_${key}`),
      // ⚠️ ALWAYS "Today" NOW, IN EVERY MODE (calendar-scroll plan, decision
      // D, §7 T) — Apple Calendar's own pill never renames itself
      // "This month"/"This week". `step[mode][2]` below is UNUSED for this
      // reason: kept whole, never trimmed to two, on the same "a table
      // cannot say the wrong unit" argument its own comment already makes.
      today: t('today'),
      step: {
        year: [t('previous_year'), t('next_year'), t('this_year')],
        month: [t('previous_month'), t('next_month'), t('this_month')],
        week: [t('previous_week'), t('next_week'), t('this_week')],
        days: [t('previous_days'), t('next_days'), t('these_days')],
        day: [t('previous_day'), t('next_day'), t('today')],
        // A page of the Agenda list is a month, so it steps like one.
        schedule: [t('previous_month'), t('next_month'), t('this_month')],
      } as Record<'year' | 'month' | 'week' | 'days' | 'day' | 'schedule', [string, string, string]>,
      dragHint: t('calendar_drag_hint'), hintShow: t('hint_show'), hintHide: t('hint_hide'),
      /** The agenda (3e): its two hints, the `days` span stepper, the empty day and the zoom pair. */
      daysDragHint: t('days_drag_hint'), agendaDragHint: t('agenda_drag_hint'),
      daysOf: (count: number): string => t('calendar_days_of').replace(':count', String(count)),
      daysMore: t('calendar_days_more'), daysFewer: t('calendar_days_fewer'),
      /** A block whose task this device has not got — `TimeBlockReader::titleFor()`'s own words. */
      taskUnavailable: t('time_block_task_unavailable'),
      /** The Agenda list's empty month, its last row on a device, and the all-day tag. */
      scheduleEmpty: t('calendar_schedule_empty'), scheduleEnd: t('calendar_schedule_end'), allDay: t('all_day'),
      nothingDue: t('nothing_due'), zoom: t('agenda_zoom'), zoomIn: t('agenda_zoom_in'), zoomOut: t('agenda_zoom_out'),
      addTaskOn: (date: string): string => t('add_task_on').replace(':date', date),
      noDueDate: t('no_due_date'), undatedDropHint: t('undated_drop_hint'), googleEvent: t('google_event'),
      timeBlock: t('time_block'), timeBlockDone: t('time_block_done'),
      yearKeys: t('year_keys'), yearScale: t('year_scale'),
      yearNothing: (year: string): string => t('year_nothing').replace(':year', year),
      yearSteps: [
        { level: 0, label: t('year_scale_none') }, { level: 1, label: t('year_scale_light') },
        { level: 2, label: t('year_scale_some') }, { level: 3, label: t('year_scale_heavy') },
      ],
    },
    /** The phone's views menu (left header item) — save/rename/update/delete a saved view, and the menu's own label. */
    viewsMenu: t('views_menu'),
    savedView: {
      saveThis: t('saved_view_save_this'), rename: t('saved_view_rename'), update: t('saved_view_update'),
      delete: t('saved_view_delete'), nameHint: t('saved_view_name_hint'), needsAName: t('saved_view_needs_a_name'),
      nameTaken: (name: string): string => t('saved_view_name_taken').replace(':name', name),
      openMineHere: t('saved_view_open_mine_here'), stopMineHere: t('saved_view_stop_mine_here'),
      setDefault: t('saved_view_set_default'), unsetDefault: t('saved_view_unset_default'),
    },
    /** The timeline (3f) — `MineScreen::timelineChrome()`'s words. */
    timelineChrome: {
      zoom: t('timeline_zoom'), zoomIn: t('timeline_zoom_in'), zoomOut: t('timeline_zoom_out'),
      detail: t('gantt_detail'), critical: t('gantt_critical'), criticalShort: t('gantt_critical_short'), space: t('space'),
      summaryOf: t('gantt_summary_of'),
    },
    /** The Kind filter — `FilterPicker.tsx`'s `task_kind`, `any_kind` and `type_<kind>`. */
    kind: { heading: t('task_kind'), any: t('any_kind'), task: t('type_task'), milestone: t('type_milestone'), approval: t('type_approval') } as Record<string, string>,
    /** A section's "Add task here" (`BoardHost.tsx`). */
    addTaskHere: t('add_task_here'),
    /** The toolbar's panels and count chip — the words `MineScreen::toolbarChrome()` and `mast()` resolve for the web. */
    toolbar: {
      sort: t('sort'), sortManual: t('sort_manual'), sortsCount: (count: number) => choice(t('sorts_count'), count),
      addSort: t('add_sort'), clearSorts: t('clear_sorts'), removeSort: t('remove_sort'),
      moveSortUp: t('move_sort_up'), moveSortDown: t('move_sort_down'), reorderSort: t('reorder_sort'),
      /** `app.sort_<key>` — the web's key: `due` where core says `when`. */
      sortName: (key: string) => t(`sort_${key}`),
      /** `app.sort_dir_<key>_<direction>`. */
      sortDirection: (key: string, direction: string) => t(`sort_dir_${key}_${direction}`),
      group: t('group'), clearGrouping: t('clear_grouping'),
      /** `app.group_<key>` — the web's key: `due` where core says `date`. */
      groupName: (key: string) => t(`group_${key}`),
      filter: t('filter'), filtersCount: (count: number) => choice(t('filters_count'), count),
      clearFilters: t('clear_filters'), quickFilters: t('quick_filters'), quickOn: t('quick_on'),
      quickIncomplete: t('quick_incomplete'), quickCompleted: t('quick_completed'),
      windowOverdue: t('window_overdue'), windowNextWeek: t('window_next_week'),
      windowToday: t('window_today'), windowNextMonth: t('window_next_month'), windowDated: t('window_dated'),
      windowUndated: t('window_undated'), windowLastWeek: t('window_last_week'), windowLastMonth: t('window_last_month'),
      windowFinished: t('window_finished'), windowUnfinished: t('window_unfinished'),
      modifiedOn: t('modified_on'), completedOn: t('completed_on'), anyTime: t('any_time'), unlabelled: t('unlabelled'),
      /** D10/D11: the creator/created filters, the stamp buckets' other words, and the saved views row. */
      createdBy: t('created_by'), createdByMe: t('created_by_me'), createdOn: t('created_on'),
      anyCreator: t('any_creator'), creatorUnknown: t('creator_unknown'),
      groupLater: t('group_later'), groupYesterday: t('group_yesterday'), groupOlder: t('group_older'), savedViews: t('saved_views'),
      addFilter: t('add_filter'), removeFilter: t('remove_filter'), noMoreFilters: t('no_more_filters'),
      anyPriority: t('any_priority'), anyLabel: t('any_label'), anyAssignee: t('any_assignee'), anySpace: t('any_space'),
      anyDue: t('any_due'), filterDue: t('filter_due'), completionStatus: t('completion_status'), hideCompleted: t('hide_completed'),
      space: t('space'), closePanel: t('close_panel'),
      taskCount: (count: number) => choice(t('task_count'), count),
      personalWord: t('visibility_short_personal'), personalTitle: t('visibility_personal'),
      personalBody: t('personal_pop_body'), personalTask: t('personal_pop_task'), personalPerson: t('personal_pop_person'),
      /** The custom-field trio — `FilterPicker.tsx`'s `mkTrio()` words. */
      customField: t('custom_field'), anyField: t('any_field'), fieldCondition: t('field_condition'),
      fieldMatches: t('field_matches'), fieldAnyAnswer: t('field_any_answer'), fieldNoAnswer: t('field_no_answer'),
      fieldValue: t('field_value'), fieldValuePlaceholder: t('field_value_placeholder'),
    },
  };
}

/**
 * `MineBulkBar`'s own words — `bulk_actions`/`bulk_selected`/`bulk_clear`/
 * `mark_complete`/`mark_incomplete`/`priority`/`assignee`/`sections`/`delete`/
 * `bulk_select_all`/`bulk_select_none`, all in the `js` group and projected
 * into `generated/mine.ts`. One copy, read by both phone screens instead of
 * each keeping its own `bulkLabels()`.
 */
export function bulkBar(locale: string, allPicked: boolean): MineBulkBarLabels {
  const t = (key: string): string => mineStrings[locale]?.[key] ?? mineStrings.en[key] ?? key;

  return {
    regionLabel: t('bulk_actions'),
    selectedWord: t('bulk_selected'),
    selectAllLabel: allPicked ? t('bulk_select_none') : t('bulk_select_all'),
    complete: t('mark_complete'),
    reopen: t('mark_incomplete'),
    priorityLabel: t('priority'),
    priorityPlaceholder: `${t('priority')}…`,
    assigneeLabel: t('assignee'),
    assigneePlaceholder: `${t('assignee')}…`,
    sectionsLabel: t('sections'),
    sectionsPlaceholder: `${t('sections')}…`,
    deleteLabel: t('delete'),
    clearLabel: t('bulk_clear'),
    // The phone's own sixth button (`BulkToolbar`'s Deadline) — not read by
    // `MineBulkBar` itself, which hosts `BulkDeadline` off `t()` directly.
    deadlineLabel: t('bulk_deadline'),
    noDeadlineLabel: t('bulk_no_deadline'),
  };
}

/**
 * The bulk bar's own outcome sentence — `MineBulkBar`'s "N updated.",
 * "Nothing could be changed." or "N updated, M left alone." One copy, read
 * by both phone screens instead of each keeping its own `bulkWord()` closure.
 */
export function bulkOutcome(locale: string, done: number, missed: number, deleted = false): string {
  const t = (key: string): string => mineStrings[locale]?.[key] ?? mineStrings.en[key] ?? key;

  // A bulk Delete says "deleted", not "updated".
  if (missed === 0) return t(deleted ? 'bulk_deleted' : 'bulk_done').replace(':count', String(done));
  if (done === 0) return t('bulk_none');

  return t(deleted ? 'bulk_deleted_partial' : 'bulk_partial').replace(':done', String(done)).replace(':missed', String(missed));
}

/**
 * Laravel's `trans_choice` over one finished string: `{n}` an exact count,
 * `[a,b]`/`[a,*]` a range, and unmarked parts English's one/other.
 */
export function choice(line: string, count: number): string {
  const parts = line.split('|');
  const marked = parts.find((part) => {
    const exact = /^\{(\d+)\}/.exec(part);
    if (exact) return Number(exact[1]) === count;
    const range = /^\[(\d+),(\d+|\*)\]/.exec(part);
    return range !== null && count >= Number(range[1]) && (range[2] === '*' || count <= Number(range[2]));
  });
  const picked = marked ?? parts[count === 1 ? 0 : Math.min(1, parts.length - 1)] ?? '';
  return picked.replace(/^(\{\d+\}|\[[^\]]*\])\s*/, '').replaceAll(':count', String(count));
}
