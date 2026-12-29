import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TaskListSection } from '../components/app/task/TaskListSection';
import { View } from '../primitives';
import { SectionChoices } from '../components/app/boards/SectionChoices';
import { taskRowLabels } from '../task-row-labels';
import { surfaceLabels } from '../surface-labels';

it('distinguishes loading task snapshots, empty groups and populated groups', () => {
  const labels = surfaceLabels('it');
  const view = render(<TaskListSection title={labels.todayHeading} items={null} loading={labels.loading} empty={labels.todayEmpty} />);
  expect(screen.getByText(labels.loading)).toBeTruthy(); expect(screen.queryByText(labels.todayEmpty)).toBeNull();
  view.rerender(<TaskListSection title={labels.todayHeading} items={[]} loading={labels.loading} empty={labels.todayEmpty} />);
  expect(screen.getByText(labels.todayEmpty)).toBeTruthy(); expect(screen.queryByText(labels.loading)).toBeNull();
});
it('renders a cached task group in one pass with identity-safe open/completion actions', () => {
  const open = vi.fn(), toggle = vi.fn(), labels = taskRowLabels('en');
  const items = Array.from({ length: 200 }, (_, tenantId) => ({ key: `${tenantId}:12`, task: { title: `Task ${tenantId}`, kind: 'task', done: false, labels: [], assignee: null, due: null }, labels,
    onOpen: () => open({ tenantId, taskId: 12 }), openLabel: `Open ${tenantId}`, onToggle: () => toggle({ tenantId, taskId: 12 }) }));
  render(<TaskListSection title="Cached tasks" items={items} loading="Loading" empty="Empty" />);
  expect(screen.getAllByRole('button')).toHaveLength(400);
  fireEvent.click(screen.getByRole('button', { name: 'Open 199' })); expect(open).toHaveBeenCalledWith({ tenantId: 199, taskId: 12 });
  fireEvent.click(screen.getByRole('button', { name: `${labels.complete}: Task 0` })); expect(toggle).toHaveBeenCalledWith({ tenantId: 0, taskId: 12 });
});
it('wraps each row by its key, keeping the wrapper as the list identity', () => {
  const labels = taskRowLabels('en');
  const items = [
    { key: '1:12', task: { title: 'Sign the budget', kind: 'task' as const, done: false, labels: [], assignee: null, due: null }, labels },
    { key: '1:13', task: { title: 'Ship the release', kind: 'task' as const, done: false, labels: [], assignee: null, due: null }, labels },
  ];
  const wrapRow = vi.fn((key: string, row: React.ReactElement) => <View testID={`wrap-${key}`}>{row}</View>);

  render(<TaskListSection title="Today" items={items} loading="Loading" empty="Empty" wrapRow={wrapRow} />);

  expect(wrapRow).toHaveBeenCalledTimes(2);
  expect(wrapRow.mock.calls.map(([key]) => key)).toEqual(['1:12', '1:13']);
  expect(screen.getByText('Sign the budget')).toBeTruthy();
  expect(screen.getByText('Ship the release')).toBeTruthy();
});
/**
 * ⚠️ ONE IDIOM PER SCREEN. Home draws this section, the files card and the
 * mentions card one under the other; nested in `FoldCard` without `flush` the
 * card's 17.6 padding and this section's own 16 inset both applied, so a task
 * row's text sat 16 from the screen edge and a file row's at 34.6 — and the
 * card's heading was drawn twice.
 */
it('draws neither a second heading nor a second inset when it sits inside a card', () => {
  const item = { key: '1:12', task: { title: 'Sign the budget', kind: 'task' as const, done: false, labels: [], assignee: null, due: null },
    labels: taskRowLabels('en'), onOpen: vi.fn() };
  const view = render(<TaskListSection title="Waiting on your approval" items={[item, { ...item, key: '1:13' }]} loading="Loading" empty="Empty" flush />);
  const rows = view.container.querySelectorAll('[data-testid="row"], div');

  expect(screen.queryByRole('heading', { name: 'Waiting on your approval' })).toBeNull();
  expect([...rows].some(row => getComputedStyle(row).paddingLeft === '16px')).toBe(false);

  view.rerender(<TaskListSection title="Waiting on your approval" items={[item]} loading="Loading" empty="Empty" />);
  expect(screen.getByRole('heading', { name: 'Waiting on your approval' })).toBeTruthy();
  expect([...view.container.querySelectorAll('div')].some(row => getComputedStyle(row).paddingLeft === '16px')).toBe(true);
});
it('preserves null and numeric section identity, counts and selected controls', () => {
  const select = vi.fn();
  render(<SectionChoices choices={[{ key: null, label: 'No section', count: 2 }, { key: 0, label: 'Section zero', count: 3 }]} selected={null} onSelect={select} />);
  expect(screen.getByRole('button', { name: 'No section (2)' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Section zero (3)' })); expect(select).toHaveBeenCalledWith(0);
  fireEvent.click(screen.getByRole('button', { name: 'No section (2)' })); expect(select).toHaveBeenLastCalledWith(null);
});
