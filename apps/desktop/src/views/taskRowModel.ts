import type { Card } from '@piju/core/view/cards';
import type { TaskRowDisplay } from '@piju/ui/components/app/task/TaskRowContent';
import type { taskRowLabels } from '@piju/ui/task-row-labels';

/** Preserve only display facts here; callbacks retain the original Card identity. */
export function taskRowModel(card: Card, labels: ReturnType<typeof taskRowLabels>, manyWorkspaces = true, trailing?: string | null): TaskRowDisplay {
  const priority = card.priority as keyof typeof labels.priorities;
  return {
    title: card.title, kind: card.type,
    kindLabel: card.type === 'milestone' ? labels.milestone : card.type === 'approval' ? labels.approval : null,
    done: card.done, doneLabel: card.done ? labels.done : null,
    labels: card.labels.map(label => ({ ...label, color: swatch(label.color) })),
    assignee: card.assignee ? { name: card.assignee.name } : null, due: card.when ? { text: card.when, title: card.when, tone: card.late ? 'overdue' : 'plain' } : null,
    priority: priority in labels.priorities ? { tone: priority, label: labels.priorities[priority] } : null,
    board: card.spaceName, workspace: manyWorkspaces ? card.workspaceName : null,
    pending: card.pending, trailing,
    facts: card.blockedCount > 0 ? [{ label: card.blockedTooltip }] : undefined,
    openSubtasks: card.openSubtasks,
  };
}
function swatch(color: string | null): string | null {
  return color && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(color) ? color : null;
}
