import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TaskTitle, TaskTitleInput } from '../components/app/task/TaskTitle';
import { TaskCompletion } from '../components/app/task/TaskCompletion';
import { TaskMetadata } from '../components/app/task/TaskMetadata';
import { SubtaskList } from '../components/app/task/SubtaskList';
it('shares readable task titles and editable title callbacks', () => {
  const change = vi.fn();
  render(<><TaskTitle title="Readable title" /><TaskTitleInput defaultValue="Draft" accessibilityLabel="Task title" onChangeText={change} /></>);
  expect(screen.getByRole('heading', { name: 'Readable title' })).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Task title'), { target: { value: 'New title' } }); expect(change).toHaveBeenCalledWith('New title');
});
it('preserves completion state and refuses disabled actions', () => {
  const toggle = vi.fn();
  const view = render(<TaskCompletion done label="Reopen" disabled onToggle={toggle} />);
  fireEvent.click(screen.getByRole('button', { name: 'Reopen' })); expect(toggle).not.toHaveBeenCalled();
  view.rerender(<TaskCompletion done label="Reopen" onToggle={toggle} />);
  expect(screen.getByRole('button').getAttribute('aria-pressed')).toBe('true'); fireEvent.click(screen.getByRole('button')); expect(toggle).toHaveBeenCalledOnce();
});
it('keeps workspace context and supplied board navigation', () => {
  const open = vi.fn(); render(<TaskMetadata items={[{ label: 'Workspace' }, { label: 'Board', onPress: open }]} />);
  expect(screen.getByText('Workspace')).toBeTruthy(); fireEvent.click(screen.getByRole('link', { name: 'Board' })); expect(open).toHaveBeenCalledOnce();
});
it('distinguishes filtered-away children from an empty subtask set', () => {
  const props = { items: [] as number[], itemKey: (id: number) => id, renderItem: (id: number) => String(id), emptyLabel: 'No subtasks', filteredEmptyLabel: 'No matches' };
  const view = render(<SubtaskList {...props} total={2} />); expect(screen.getByText('No matches')).toBeTruthy();
  view.rerender(<SubtaskList {...props} />); expect(screen.getByText('No subtasks')).toBeTruthy();
  view.rerender(<SubtaskList {...props} items={[12, 13]} />); expect(screen.queryByText('No subtasks')).toBeNull(); expect(screen.getByRole('list').textContent).toBe('1213');
});
