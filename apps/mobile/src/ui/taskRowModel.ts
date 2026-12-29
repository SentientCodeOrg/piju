import { whenChip } from '@piju/core/when/format';
import type { Card } from '@piju/core/view/cards';
import type { TaskRowDisplay } from '@piju/ui/components/app/task/TaskRowContent';
import type { taskRowLabels } from '@piju/ui/task-row-labels';

/**
 * Preserve only display facts here; callbacks retain the original Card identity.
 *
 * ⚠️ `muteColours` IS A PLAIN BOOLEAN, NOT `./theme`'s `muteColour()` — this
 * file stays free of `react-native` on purpose (`__tests__/task-row-model.test.ts`
 * imports it with no RN mock at all), so the caller (`TaskRow.tsx`, which
 * already reads `app.look`) passes the account's own setting in rather than
 * this module reaching for the palette itself.
 */
export function taskRowModel(card: Card, labels: ReturnType<typeof taskRowLabels>, manyWorkspaces = true, trailing?: string | null, muteColours = false, hideSelf = false, dayShown = false, clock: '24h' | '12h' = '24h'): TaskRowDisplay {
  const priority = card.priority as keyof typeof labels.priorities;
  return {
    title: card.title, kind: card.type,
    kindLabel: card.type === 'milestone' ? labels.milestone : card.type === 'approval' ? labels.approval : null,
    done: card.done, doneLabel: card.done ? labels.done : null,
    // ⚠️ MUTED AFTER VALIDATION, NOT INSTEAD OF IT (row 7b) — the same
    // `--label-color` the web greys with `body.tasks-mute-colours`, never
    // the priority stripe or an icon.
    labels: card.labels.map(label => ({ ...label, color: muteColours ? null : swatch(label.color) })),
    // `hideSelf` is `TaskRow`'s own answer (this card is the reader's, on a list
    // that is all theirs) — `card.assignee` unchanged everywhere else.
    assignee: hideSelf ? null : card.assignee,
    due: due(card, dayShown, clock),
    priority: priority in labels.priorities ? { tone: priority, label: labels.priorities[priority] } : null,
    board: card.spaceName, workspace: manyWorkspaces ? card.workspaceName : null,
    pending: card.pending, trailing, openSubtasks: card.openSubtasks,
  };
}
function swatch(color: string | null): string | null {
  return color && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(color) ? color : null;
}

/** Under a day heading the date is said already, so only the time (and length) is left. */
function due(card: Card, dayShown: boolean, clock: '24h' | '12h'): TaskRowDisplay['due'] {
  const text = dayShown
    ? whenChip({ due_date: null, due_time: card.dueTime, duration_minutes: card.durationMinutes, reminder_offset_minutes: null }, '', clock)
    : card.when;

  return text ? { text, title: text, tone: card.late ? 'overdue' : 'plain' } : null;
}
