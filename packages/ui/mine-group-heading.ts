import { fieldIdOf, type MineField, type MineGroupBy } from '@piju/core/view/mine';
import { mineLabels } from './mine-labels';
import { surfaceLabels } from './surface-labels';
import { taskRowLabels } from './task-row-labels';

/**
 * A group's heading in the reader's words where core sends an English
 * placeholder — shared by the desktop's `Mine.tsx` and the phone's `GroupedList`. A data name (a
 * section, a label, a board) is already the reader's own words.
 *
 * ponytail: `priority:<value>` falls back to core's English placeholder, as the desktop's does.
 */
export function groupHeading(group: { key: string; label: string }, groupBy: MineGroupBy, locale: string, fields: readonly MineField[] = []): string {
  const key = group.key as string;
  const mine = mineLabels(locale);

  if (groupBy === 'section') {
    if (key.startsWith('nosection:')) return mine.unsectioned;
    if (key === 'assigned') return surfaceLabels(locale).assignedToMe;

    return group.label;
  }

  if (groupBy === 'date') return (surfaceLabels(locale).groups as Record<string, string>)[key] ?? group.label;

  const fieldId = fieldIdOf(groupBy);

  if (fieldId !== null) {
    if (key === 'field:none') return mine.fieldNoAnswer;

    return fields.find((one) => one.id === fieldId)?.type === 'checkbox' ? (key === 'field=1' ? mine.fieldYes : mine.fieldNo) : group.label;
  }

  // D10: the web's own bucket words — `TaskGrouping::DUE_NAMES`/`PAST_NAMES`.
  const bucket = key.slice(key.indexOf(':') + 1);
  const words: Record<string, string> = groupBy === 'due'
    ? { overdue: mine.toolbar.windowOverdue, today: mine.toolbar.windowToday, soon: mine.toolbar.windowNextWeek, later: mine.toolbar.groupLater, undated: mine.toolbar.windowUndated }
    : groupBy === 'created' || groupBy === 'modified' || groupBy === 'completed'
      ? { today: mine.toolbar.windowToday, yesterday: mine.toolbar.groupYesterday, week: mine.toolbar.windowLastWeek, month: mine.toolbar.windowLastMonth, older: mine.toolbar.groupOlder, none: mine.toolbar.windowUnfinished }
      : {};

  if (words[bucket] !== undefined) return words[bucket];
  if (groupBy === 'creator' && key === 'creator:none') return mine.toolbar.creatorUnknown;
  if (groupBy === 'label' && key === 'label:none') return mine.toolbar.unlabelled;
  if (groupBy === 'assignee' && key === 'assignee:none') return taskRowLabels(locale).unassigned;

  return group.label;
}
