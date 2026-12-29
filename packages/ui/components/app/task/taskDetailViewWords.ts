import type { TaskDetailLabels } from './TaskDetailView';

/**
 * The sentence source `TaskDetailView`'s `labels` prop is built from —
 * `resources/js/web/app/task/TaskSurface.tsx`'s own `labels={{...}}` object,
 * moved here byte-for-byte so the word list lives beside the view it feeds
 * rather than buried in the container. Tier A, so `t` arrives as a plain
 * function rather than this file reaching for `PijuT` itself — the same
 * discipline every other Tier A file in this directory follows.
 */
export type TaskDetailWordsTranslator = (key: string, params?: Record<string, string | number>) => string;

export function taskDetailViewWords(t: TaskDetailWordsTranslator): TaskDetailLabels {
  return {
    titleLabel: t('task_title'),
    descriptionHeading: t('description'),
    peopleHeading: t('people'),
    // ⚠️ FIX BATCH V6. `t('due')`, NOT `t('schedule')` —
    // `task-detail.blade.php:661-665`'s own docblock: "THE LABEL
    // IS 'DUE' … What a reader opens a task to check is the
    // deadline; the start, the clock and the length are how that
    // deadline is qualified, and naming the row after the least
    // of them would bury it." The row still bundles start/due/
    // time/length/recurrence together — only its heading was
    // wrong.
    scheduleHeading: t('due'),
    scheduleClearDate: t('clear_date'),
    priorityHeading: t('priority'),
    boardsHeading: t('boards'),
    kindHeading: t('task_kind'),
    followLabel: t('follow'),
    followingLabel: t('following'),
    // ⚠️ TWO KEYS, NOT ONE — see `TaskDetailLabels.assigneeHeading`.
    // `assignee` labels the grid row (the Blade page's own word for it);
    // `assignee_short` is the suffix on a face and the mark in the
    // people popover, and the two differ in Italian.
    assigneeHeading: t('assignee'),
    assigneeShortLabel: t('assignee_short'),
    moveHeading: t('move_to_space'),
    completionHeading: t('approval_decision'),
    actsHeading: t('actions'),
    customFieldsHeading: t('custom_fields'),
    customFieldsEmpty: null,
    attachmentsHeading: t('attachments'),
    subtasksHeading: t('subtasks'),
    labelsHeading: t('labels'),
    dependenciesHeading: t('dependencies'),
    timeHeading: t('time_logged'),
  };
}

/** `mergeMoveLines()` — `task-drawer.js`'s own function: what a merge moves, one worded line per kind. Shared by the web's and the desktop's drawer hosts. */
export function mergeMoveLines(
  moved: Record<string, unknown>,
  t: TaskDetailWordsTranslator,
  tChoice: (key: string, count: number) => string
): string[] {
  const lines: string[] = [];
  const dropped = Number(moved.dependencies_dropped ?? 0);
  const counted: Record<string, number> = {
    comments: Number(moved.comments ?? 0),
    attachments: Number(moved.attachments ?? 0),
    subtasks: Number(moved.subtasks ?? 0),
    labels: Number(moved.labels ?? 0),
    fields: Number(moved.fields ?? 0),
    followers: Number(moved.followers ?? 0),
    spaces: Number(moved.spaces ?? 0),
    dependencies: Math.max(0, Number(moved.dependencies ?? 0) - dropped),
  };

  (
    [
      ['comments', 'merge_comments'],
      ['attachments', 'merge_attachments'],
      ['subtasks', 'merge_subtasks'],
      ['labels', 'merge_labels'],
      ['fields', 'merge_fields'],
      ['followers', 'merge_followers'],
      ['spaces', 'merge_spaces'],
      ['dependencies', 'merge_dependencies'],
    ] as const
  ).forEach(([key, langKey]) => {
    const count = counted[key];

    if (count > 0) lines.push(tChoice(langKey, count));
  });

  const minutes = Number(moved.minutes ?? 0);

  if (minutes > 0) lines.push(t('merge_minutes', { count: String(minutes) }));
  if (moved.recurrence_stops === true) lines.push(t('merge_recurrence_stops'));

  return lines;
}
