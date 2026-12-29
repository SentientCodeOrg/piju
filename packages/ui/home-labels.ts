import { homeStrings } from './generated/home';
import { choice } from './mine-labels';

/**
 * Home's words for a client with no server to ask — the same `app.*` keys
 * `HomeScreen::needsYou()`/`dueSoon()`/`masthead()`/`shift()`/`taskRows()` and
 * the blocked, approvals and notes cards resolve for the web.
 */
export function homeLabels(locale: string) {
  const t = (key: string): string => homeStrings[locale]?.[key] ?? key;
  return {
    needsYou: t('home_needs_you'), shiftOverdue: t('shift_overdue'),
    shiftOverdueN: (count: number) => t('shift_overdue_n').replaceAll(':count', String(count)), seeAll: t('home_see_all'),
    nothingDue: t('home_nothing_due'), dueSoon: t('due_soon'), noneSoon: t('home_none_soon'),
    daysLate: (count: number) => choice(t('days_late'), count),
    subtaskOf: (name: string) => t('subtask_of').replaceAll(':name', name),
    waiting: (count: number) => t('home_waiting').replaceAll(':count', String(count)),
    priorities: { urgent: t('priority_urgent'), high: t('priority_high'), low: t('priority_low') } as Record<string, string>,
    overdue: t('due_overdue'), overdueForYou: t('home_overdue_for_you'), today: t('due_today'), dueToday: t('home_due_today'),
    showingOf: (shown: number, total: number) => t('home_showing_of').replaceAll(':shown', String(shown)).replaceAll(':total', String(total)),
    doneThisWeek: (count: number) => choice(t('done_this_week'), count),
    addTask: t('add_task'), clearToday: t('home_clear_today'),
    /**
     * The day sheet's headline — `HomeScreen::masthead()`'s three whole sentences, never spliced fragments.
     * `late`/`today` are the counts the client already shows; zero on both is "Clear for today".
     */
    headline: (late: number, today: number) => {
      if (late > 0 && today > 0) return choice(t('home_head_both'), late).replaceAll(':late', String(late)).replaceAll(':today', String(today));
      if (late > 0) return choice(t('home_head_late_only'), late);
      return today > 0 ? choice(t('home_head_today_only'), today) : t('home_clear_today');
    },
    // The late bar, Coming up, New for you and the tiles (`HomeScreen::needsYou()`/`comingUp()`/`labels()`).
    lateTitle: (count: number) => choice(t('home_late_title'), count),
    lateOldest: (date: string) => t('home_late_oldest').replaceAll(':date', date),
    lateShow: t('home_late_show'), lateHide: t('home_late_hide'),
    comingUp: t('home_coming_up'), dayNone: t('home_day_none'), weekView: t('home_link_week'), pullOne: t('home_pull_one'),
    dayMore: (count: number) => choice(t('home_day_more'), count),
    newForYou: t('home_new_for_you'), forYou: t('home_for_you'),
    yourSpaces: t('your_spaces'), yourSpacesAll: t('your_spaces_all'), planMyDay: t('plan_title'),
    blocked: t('home_blocked'), noneBlocked: t('home_none_blocked'), approvals: t('home_approvals'),
    notes: t('home_notes'), notesLatest: t('home_notes_latest'), pinned: t('pinned'),
    noneNotes: t('home_none_notes'), noneNotesPinned: t('home_none_notes_pinned'), notesMine: t('home_notes_mine'),
    when: { today: t('when_today'), tomorrow: t('when_tomorrow'), yesterday: t('when_yesterday'), monday: t('when_monday'), nextMonday: t('when_next_monday') },
    /** The same four by key — `dueLabel`'s `translate(key, fallback)`. */
    whenKeys: {
      when_today: t('when_today'), when_tomorrow: t('when_tomorrow'), when_yesterday: t('when_yesterday'), when_monday: t('when_monday'),
    } as Record<string, string>,
    /** The phone's fourth shift option — `next_week` (`ShiftOption.key === 'next-week'`). */
    nextWeek: t('next_week'),
    shiftCount: (count: number) => choice(t('shift_count'), count),
    shiftReaches: (day: string) => t('shift_reaches').replaceAll(':day', day),
    shiftExplained: t('shift_explained'), shiftStart: t('shift_start'), shiftDo: t('shift_do'),
    rowMenu: t('row_menu'), markComplete: t('mark_complete'),
    // `HomeScreen::assignedCard()` and `spaceCard()`.
    assigned: t('home_assigned'), assignedToYou: t('home_assigned_to_you'), addedByYou: t('home_added_by_you'),
    noneAssigned: t('home_none_assigned'), noneAdded: t('home_none_added'),
    space: {
      open: t('home_space_open'), late: t('home_space_late'), soon: t('home_space_soon'), done: t('home_space_done'),
      load: t('home_space_load'), unassigned: t('home_space_unassigned'), quiet: t('home_space_quiet'),
      others: (count: number) => choice(t('home_space_others'), count),
    },
    /** `HomeScreen::labels().quiet` and the declined cards' `quiet` phrases. */
    quiet: { lead: t('home_quiet'), assigned: t('home_quiet_assigned'), mentions: t('home_quiet_mentions') },
    noSpaces: t('no_spaces'),
    /** Today's top priority and the week's intentions — `HomeScreen::intentions()['words']`, key for key. */
    dayFocus: {
      priorityLabel: t('home_priority_label'), priorityEmpty: t('home_priority_empty'),
      placeholder: t('home_priority_placeholder'), unlink: t('home_priority_unlink'),
      save: t('save'), close: t('close'), markComplete: t('mark_complete'),
      weekLabel: t('week_line_label'), weekEmpty: t('week_open_nudge'),
    },
    /** The stale review ("Still relevant?") and the link that opens it. */
    reviewOpen: (count: number) => choice(t('home_review_open'), count),
    review: {
      title: t('home_review_title'), progress: t('home_review_progress'), reschedule: t('home_review_reschedule'),
      tomorrow: t('home_review_tomorrow'), nextWeek: t('home_review_next_week'), someday: t('home_review_someday'),
      done: t('home_review_done'), drop: t('home_review_drop'), skip: t('home_review_skip'), close: t('home_review_close'),
      empty: t('home_review_empty'),
    },
  };
}

export type HomeLabels = ReturnType<typeof homeLabels>;
