/**
 * `DisplayRowColumnsSection.items` for whichever keys `useRowColumns` says
 * this space's answer carries — one small map, read by both My tasks and a
 * board rather than each keeping its own copy.
 */
import { mineLabels } from '@piju/ui/mine-labels';
import type { IconName } from './icons';
import type { RowColumnKey } from '@piju/ui/components/app/task/TaskRowContent';

const ICON: Record<RowColumnKey, IconName> = {
  due: 'when', label: 'label', priority: 'priority', assignee: 'person', space: 'board', workspace: 'workspace',
};

export function rowColumnItems(locale: string, available: readonly RowColumnKey[]): readonly { key: RowColumnKey; label: string; icon: IconName }[] {
  const mine = mineLabels(locale);
  // ⚠️ `due`: THE SAME WORD THE WEB COLUMN HEADER USES (`mine.columns.due`),
  // not `surface.groupBys.date` — that is the Grouping row's own "Date",
  // a different sentence for a different row.
  const label: Record<RowColumnKey, string> = {
    due: mine.columns.due, label: mine.columns.label, priority: mine.columns.priority,
    assignee: mine.columns.assignee, space: mine.toolbar.space, workspace: mine.columns.workspace,
  };

  return available.map((key) => ({ key, label: label[key], icon: ICON[key] }));
}
