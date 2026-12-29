/** Offline sentences from the same PHP js group the browser uses. */
import { taskRowStrings } from './generated/task-row';
import { choice } from './mine-labels';

export function taskRowLabels(locale: string) {
  const t = (key: string): string => taskRowStrings[locale]?.[key] ?? key;
  return {
    complete: t('mark_complete'), reopen: t('reopen'), pending: t('task_row_pending'),
    readOnly: t('task_row_read_only'), milestone: t('type_milestone'), approval: t('type_approval'),
    unassigned: t('unassigned'), done: t('completed'),
    priorities: { urgent: t('priority_urgent'), high: t('priority_high'), medium: t('priority_medium'), low: t('priority_low') },
    openSubtasks: (count: number): string => choice(t('open_subtasks_tick'), count),
  };
}
