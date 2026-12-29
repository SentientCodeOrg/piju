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
});
it('preserves completion, kind, valid label colour and optional trailing facts', () => {
  const labels = taskRowLabels('es');
  expect(taskRowModel({ ...card, done: true, late: false, type: 'milestone', labels: [{ id: 2, name: 'Design', color: '#aabbcc' }] }, labels, true, '2/3')).toMatchObject({ done: true, kindLabel: labels.milestone, doneLabel: labels.done, labels: [{ color: '#aabbcc' }], due: { tone: 'plain' }, trailing: '2/3' });
});
// ⚠️ ROW 7B: a valid label colour still greys under `muteColours` — never
// left to `null` only because it failed the hex check.
it('greys a valid label colour when muteColours is asked for, and leaves it alone otherwise', () => {
  const labels = taskRowLabels('en');
  const withLabel = { ...card, labels: [{ id: 2, name: 'Design', color: '#aabbcc' }] };
  expect(taskRowModel(withLabel, labels, true, undefined, true)).toMatchObject({ labels: [{ color: null }] });
  expect(taskRowModel(withLabel, labels, true, undefined, false)).toMatchObject({ labels: [{ color: '#aabbcc' }] });
});
// D-phone-redesign: My tasks alone asks for this — the reader's own avatar on their own list is nothing new.
it('drops the assignee only when hideSelf is asked for', () => {
  const labels = taskRowLabels('en');
  const withAssignee = { ...card, assignee: { id: 3, name: 'Ada Lovelace', initials: 'AL' } };
  expect(taskRowModel(withAssignee, labels).assignee).toEqual({ id: 3, name: 'Ada Lovelace', initials: 'AL' });
  expect(taskRowModel(withAssignee, labels, true, undefined, false, true).assignee).toBeNull();
});

// P2: under a day heading the chip keeps the time (and length) alone, in the reader's clock.
it('drops the day from the due chip when dayShown, and the chip when there is no time', () => {
  const labels = taskRowLabels('en');
  const timed = { ...card, when: 'Today 09:00 · 1 h', dueDate: '2026-09-29', dueTime: '09:00', durationMinutes: 60, late: false };
  expect(taskRowModel(timed, labels).due?.text).toBe('Today 09:00 · 1 h');
  expect(taskRowModel(timed, labels, true, undefined, false, false, true).due).toMatchObject({ text: '09:00 · 1 h', tone: 'plain' });
  expect(taskRowModel(timed, labels, true, undefined, false, false, true, '12h').due?.text).toBe('9:00 AM · 1 h');
  expect(taskRowModel({ ...timed, dueTime: null, durationMinutes: null }, labels, true, undefined, false, false, true).due).toBeNull();
});
