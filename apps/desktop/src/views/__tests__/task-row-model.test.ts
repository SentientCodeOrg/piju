import { expect, it } from 'vitest';
import type { Card } from '@piju/core/view/cards';
import { taskRowLabels } from '@piju/ui/task-row-labels';
import { taskRowModel } from '../taskRowModel';
const card: Card = { tenantId: 7, id: 12, title: 'Launch', type: 'task', priority: 'urgent', dueDate: '2026-09-20', dueTime: null, durationMinutes: null, completedAt: null, parentTaskId: null, spaceId: 9, spaceName: 'Marketing', workspaceName: 'Acme', pending: true, local: false, done: false, late: true, when: 'Yesterday', labels: [{ id: 2, name: 'Design', color: 'invalid' }], assignedTo: 5, assignee: null, blockedCount: 0, blockedTooltip: '', openSubtasks: 0 };
it('maps display facts without inventing a missing person or accepting invalid colours', () => {
  const labels = taskRowLabels('it');
  expect(taskRowModel(card, labels)).toMatchObject({ title: 'Launch', assignee: null, priority: { label: labels.priorities.urgent, tone: 'urgent' }, labels: [{ color: null }], due: { tone: 'overdue', text: 'Yesterday' }, pending: true, board: 'Marketing', workspace: 'Acme' });
  expect(taskRowModel(card, labels, false).workspace).toBeNull();
  expect(card.labels[0].color).toBe('invalid');
  expect(taskRowModel({ ...card, openSubtasks: 2 }, labels).openSubtasks).toBe(2);
  expect(taskRowModel({ ...card, blockedCount: 2, blockedTooltip: 'Waiting for 2 unfinished tasks' }, labels).facts).toEqual([{ label: 'Waiting for 2 unfinished tasks' }]);
});
it('preserves completion, kind, valid label colour and optional trailing facts', () => {
  const labels = taskRowLabels('es');
  expect(taskRowModel({ ...card, done: true, late: false, type: 'milestone', labels: [{ id: 2, name: 'Design', color: '#aabbcc' }] }, labels, true, '2/3')).toMatchObject({ done: true, kindLabel: labels.milestone, doneLabel: labels.done, labels: [{ color: '#aabbcc' }], due: { tone: 'plain' }, trailing: '2/3' });
});
