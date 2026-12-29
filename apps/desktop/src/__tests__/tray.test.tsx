import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const commands = vi.hoisted(() => [] as { name: string; args?: Record<string, unknown> }[]);
const listeners = vi.hoisted(() => new Map<string, (event: { payload: any }) => void>());
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (name: string, args?: Record<string, unknown>) => {
    commands.push({ name, args });
    if (name === 'tray_snapshot') return snapshot;
    if (name === 'tray_priority_set') return { ...snapshot, priority: args?.priority };
    if (name === 'tray_scope_set') return { ...snapshot, scope: args?.scope };
    if (name === 'shortcuts') return [
      { which: 'task', keys: 'control+alt+KeyT', problem: null },
      { which: 'note', keys: 'control+alt+KeyN', problem: null },
    ];
  },
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: async (name: string, callback: (event: { payload: any }) => void) => {
  listeners.set(name, callback); return () => listeners.delete(name);
} }));
vi.mock('../locale', () => ({ applyLocale: async () => 'en', mirroredLocale: () => 'en', desktopLocale: () => 'en', onDesktopLocale: () => () => undefined, LOCALE_CHANGED: 'locale-changed' }));
vi.mock('../../../../resources/js/lang/store.js', () => ({ t: (key: string) => key }));

import { Tray } from '../tray';

const snapshot = {
  priority: 'all',
  scope: 'needs',
  openAtLogin: false,
  glance: {
    today: '2026-09-27',
    heading: 'Today', openLabel: 'Open', completeLabel: 'Mark complete', priorityLabel: 'Priority',
    allLabel: 'All tasks', urgentLabel: 'Urgent', highLabel: 'High', mediumLabel: 'Medium', lowLabel: 'Low',
    emptyLabel: 'No tasks', rows: [
      { tenantId: 1, taskId: 2, title: 'Call Anna', priority: 'high', spaceName: 'Project', workspaceName: 'Team', isPersonal: false, openSubtasks: 2, dueDate: '2026-09-27' },
      { tenantId: 1, taskId: 3, title: 'Write letter', priority: 'low', spaceName: 'Inbox', workspaceName: 'Team', isPersonal: true, openSubtasks: 0, dueDate: '2026-09-27' },
    ],
    needsRows: [
      { tenantId: 1, taskId: 2, title: 'Call Anna', priority: 'high', spaceName: 'Project', workspaceName: 'Team', isPersonal: false, openSubtasks: 2, dueDate: '2026-09-27' },
      { tenantId: 1, taskId: 3, title: 'Write letter', priority: 'low', spaceName: 'Inbox', workspaceName: 'Team', isPersonal: true, openSubtasks: 0, dueDate: '2026-09-27' },
    ],
    tomorrowRows: [], weekRows: [], assignedRows: [],
  },
};

beforeEach(() => { commands.length = 0; listeners.clear(); localStorage.clear(); localStorage.setItem('app.rail.more', '1'); });
afterEach(cleanup);

it('rebuilds the visible list when priority changes, and gives each task separate complete and open controls', async () => {
  render(<Tray />);
  expect(await screen.findByRole('checkbox', { name: /Mark complete: Call Anna/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Write letter' })).toBeTruthy();
  expect(screen.queryByRole('link')).toBeNull();
  expect(fireEvent.contextMenu(screen.getByRole('button', { name: 'Write letter' }))).toBe(false);
  expect(screen.getByRole('menu', { name: 'desktop_tray_more_actions: Write letter' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'desktop_sync_dismiss' }));

  fireEvent.click(screen.getByRole('button', { name: 'desktop_tray_view_options' }));
  fireEvent.click(screen.getByRole('menuitem', { name: /Priority/ }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'High' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Write letter' })).toBeNull());
  expect(commands).toContainEqual({ name: 'tray_priority_set', args: { priority: 'high' } });

  fireEvent.click(screen.getByRole('button', { name: 'Call Anna' }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Mark complete: Call Anna/ }));
  await waitFor(() => expect(commands).toContainEqual({ name: 'tray_task', args: { tenantId: 1, taskId: 2, action: 'complete' } }));
  expect(commands).toContainEqual({ name: 'tray_task', args: { tenantId: 1, taskId: 2, action: 'open' } });
  await waitFor(() => expect(screen.getByText('No tasks')).toBeTruthy());
});

it('opens on Needs you now, shows task metadata, and switches lists', async () => {
  render(<Tray />);
  expect(await screen.findByRole('button', { name: 'desktop_tray_needs_you' })).toBeTruthy();
  expect(screen.getByText('Team')).toBeTruthy();
  expect(screen.getByText('personal_space')).toBeTruthy();
  expect(screen.queryByText('Team · Project')).toBeNull();
  expect(screen.getByRole('checkbox', { name: /Mark complete: Call Anna/ }).querySelector('svg')).toBeTruthy();
  expect(screen.getByRole('checkbox', { name: /Mark complete: Call Anna/ }).getAttribute('data-priority')).toBe('high');
  fireEvent.click(screen.getByRole('button', { name: 'desktop_tray_needs_you' }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'due_tomorrow' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Call Anna' })).toBeNull());
  expect(commands).toContainEqual({ name: 'tray_scope_set', args: { scope: 'tomorrow' } });
});

it('switches between latest and pinned notes, searches, and opens a post-it', async () => {
  render(<Tray />);
  fireEvent.click(await screen.findByRole('button', { name: 'desktop_tray_notes' }));
  await waitFor(() => expect(commands).toContainEqual({ name: 'tray_notes', args: { query: '' } }));
  act(() => listeners.get('tray://notes')!({ payload: {
    query: '', latest: [{ tenantId: 1, id: 7, title: 'New idea', spaceName: 'Project', pinned: false }],
    pinned: [{ tenantId: 1, id: 8, title: 'Keep handy', spaceName: 'Inbox', pinned: true }],
  } }));
  expect(screen.getByRole('button', { name: /New idea/ })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'desktop_tray_latest' }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'desktop_pinned' }));
  expect(screen.getByRole('button', { name: /Keep handy/ })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Keep handy/ }));
  expect(commands).toContainEqual({ name: 'tray_note_open', args: { tenantId: 1, noteId: 8 } });
  fireEvent.contextMenu(screen.getByRole('button', { name: /Keep handy/ }));
  expect(screen.getByRole('menuitem', { name: 'note_postit' })).toBeTruthy();
  expect(screen.getByRole('menuitem', { name: 'note_unpin' })).toBeTruthy();
  fireEvent.click(screen.getByRole('menuitem', { name: 'desktop_tray_open_note_in_app' }));
  expect(commands).toContainEqual({ name: 'tray_note_open', args: { tenantId: 1, noteId: 8, action: 'app', query: '' } });
  fireEvent.contextMenu(screen.getByRole('button', { name: /Keep handy/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'note_unpin' }));
  expect(commands).toContainEqual({ name: 'tray_note_open', args: { tenantId: 1, noteId: 8, action: 'unpin', query: '' } });
  fireEvent.contextMenu(screen.getByRole('button', { name: /Keep handy/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'note_delete' }));
  expect(commands.some(one => one.name === 'tray_note_open' && one.args?.action === 'delete')).toBe(false);
  fireEvent.click(screen.getByRole('menuitem', { name: 'delete_go' }));
  expect(commands).toContainEqual({ name: 'tray_note_open', args: { tenantId: 1, noteId: 8, action: 'delete', query: '' } });
  fireEvent.change(screen.getByRole('searchbox', { name: 'desktop_search_notes_label' }), { target: { value: 'idea' } });
  await waitFor(() => expect(commands).toContainEqual({ name: 'tray_notes', args: { query: 'idea' } }));
  act(() => listeners.get('tray://notes')!({ payload: { query: 'idea', results: [{ tenantId: 1, id: 7, title: 'New idea', spaceName: 'Project', pinned: false }] } }));
  expect(screen.getByRole('button', { name: /New idea/ })).toBeTruthy();
});

it('animates tray visibility when the native window opens and closes', async () => {
  const { container } = render(<Tray />);
  await waitFor(() => expect(listeners.has('tray://closing') && listeners.has('tray://opening')).toBe(true));
  act(() => listeners.get('tray://closing')!({ payload: null }));
  expect(container.querySelector('.tray-closing')).toBeTruthy();
  act(() => listeners.get('tray://opening')!({ payload: null }));
  expect(container.querySelector('.tray-closing')).toBeNull();
});

it('offers a task-specific Focus action without a browser link menu', async () => {
  render(<Tray />);
  fireEvent.click(await screen.findByRole('button', { name: 'open_in_focus: Call Anna' }));
  expect(commands).toContainEqual({ name: 'tray_task', args: { tenantId: 1, taskId: 2, action: 'focus' } });
});

it('shows the Today timeline and Activity in separate menu bar tabs', async () => {
  render(<Tray />);
  fireEvent.click(await screen.findByRole('button', { name: 'home_today_plan' }));
  act(() => listeners.get('tray://today')!({ payload: {
    rows: [{ type: 'task', title: 'Personal reminder', time: '10:00', label: '10:00', minutes: 30,
      taskId: 44, tenantId: 1, blockId: null, blockTask: null, eventId: null, done: false, next: true },
      { type: 'time_block', title: 'Deep work', time: '11:00', minutes: 60, glyph: 'fa-hourglass-half',
        taskId: null, tenantId: 1, blockId: 70, blockTask: 44, blockTaskTime: true, eventId: null, done: false, next: false },
      { type: 'gcal', title: 'Team meeting', time: '12:00', minutes: 30, glyph: 'fa-calendar',
        taskId: null, tenantId: 1, blockId: null, blockTask: null, eventId: 'event-1', done: false, next: false }],
    nowLineIndex: 0, overflow: null, empty: 'No plan yet.', run: null,
    unclosed: { href: '/plan', text: 'Yesterday was never closed' }, lastWeek: null,
    journal: { href: '/notes/today', text: 'Today\'s note' },
    cta: { href: '/plan', label: 'Plan my day' },
  } }));
  expect(screen.getByRole('button', { name: 'Personal reminder' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Personal reminder' }).closest('[role="listitem"]')?.querySelector('.fa-list-check')).not.toBeNull();
  expect(screen.getByRole('button', { name: 'Deep work' }).closest('[role="listitem"]')?.querySelector('.fa-hourglass-half')).not.toBeNull();
  expect(screen.getByRole('button', { name: 'Team meeting' }).closest('[role="listitem"]')?.querySelector('.fa-calendar')).not.toBeNull();
  expect(screen.getByRole('button', { name: 'Yesterday was never closed' }).querySelector('.fa-moon')).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'run_start: Deep work' }));
  expect(commands).toContainEqual({ name: 'tray_timer', args: { action: 'start', taskId: 44 } });
  fireEvent.click(screen.getByRole('button', { name: 'row_menu: Personal reminder' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'mark_complete' }));
  expect(commands).toContainEqual({ name: 'tray_task', args: { tenantId: 1, taskId: 44, action: 'complete' } });
  fireEvent.click(screen.getByRole('button', { name: 'row_menu: Deep work' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'time_block_mark_done' }));
  expect(commands).toContainEqual({ name: 'tray_block', args: { tenantId: 1, blockId: 70, done: true } });
  expect(screen.getByRole('button', { name: 'Plan my day' }).closest('header')?.querySelector('.fa-arrow-right')).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Plan my day' }));
  expect(commands).toContainEqual({ name: 'tray_action', args: { action: 'plan' } });
  expect(screen.getByRole('button', { name: 'Today\'s note' }).querySelector('.fa-calendar-day')).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Today\'s note' }));
  expect(commands).toContainEqual({ name: 'tray_action', args: { action: 'journal' } });
  fireEvent.click(screen.getByRole('button', { name: 'activity_tab' }));
  act(() => listeners.get('tray://activity')!({ payload: [{ key: 'a', tenantId: 1, subject: { kind: 'task', id: 44 }, actor: 'Maria', text: 'finished a task', at: '2026-09-27T10:00:00Z' }] }));
  expect(screen.getByText('finished a task')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'finished a task' }));
  expect(commands).toContainEqual({ name: 'tray_task', args: { tenantId: 1, taskId: 44, action: 'open' } });
});

it('routes right-click quick actions for the selected task', async () => {
  render(<Tray />);
  const row = (await screen.findByRole('button', { name: 'Call Anna' })).closest('[role="listitem"]')!;
  fireEvent.contextMenu(row, { clientX: 120, clientY: 90 });
  expect(screen.getByRole('menuitem', { name: 'copy_task_link' })).toBeTruthy();
  fireEvent.click(screen.getByRole('menuitem', { name: 'open_in_focus' }));
  expect(commands).toContainEqual({ name: 'tray_task', args: { tenantId: 1, taskId: 2, action: 'focus' } });
  expect(screen.queryByRole('menu', { name: 'desktop_tray_more_actions: Call Anna' })).toBeNull();
});

it('offers the main task actions and confirms deletion before sending it', async () => {
  render(<Tray />);
  const row = (await screen.findByRole('button', { name: 'Call Anna' })).closest('[role="listitem"]')!;
  const facts = { tenantId: 1, taskId: 2, canEdit: true, online: true, pending: false,
    type: 'task', subtasks: 2, targets: [{ spaceId: 8, name: 'Project', isPersonal: false }],
    parents: [{ id: 9, title: 'Parent' }] };
  fireEvent.contextMenu(row, { clientX: 120, clientY: 90 });
  await waitFor(() => expect(listeners.has('tray://task-context')).toBe(true));
  act(() => listeners.get('tray://task-context')!({ payload: facts }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'duplicate_task' }));
  expect(commands).toContainEqual({ name: 'tray_task', args: { tenantId: 1, taskId: 2, action: 'duplicate', targetId: undefined, includeSubtasks: true } });

  fireEvent.contextMenu(row, { clientX: 120, clientY: 90 });
  act(() => listeners.get('tray://task-context')!({ payload: facts }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'add_to_space ›' }));
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'include_subtasks: ✓' }));
  expect(screen.getByRole('menuitemcheckbox', { name: 'include_subtasks:' }).getAttribute('aria-checked')).toBe('false');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Project' }));
  expect(commands).toContainEqual({ name: 'tray_task', args: { tenantId: 1, taskId: 2, action: 'link-space', targetId: 8, includeSubtasks: false } });

  fireEvent.contextMenu(row, { clientX: 120, clientY: 90 });
  act(() => listeners.get('tray://task-context')!({ payload: facts }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'delete_task' }));
  expect(commands.filter(one => one.args?.action === 'delete')).toHaveLength(0);
  fireEvent.click(screen.getByRole('menuitem', { name: 'delete_take' }));
  expect(commands).toContainEqual({ name: 'tray_task', args: { tenantId: 1, taskId: 2, action: 'delete', targetId: undefined, includeSubtasks: true } });
});

it('keeps new actions and app controls in separate bottom menus', async () => {
  render(<Tray />);
  fireEvent.click(await screen.findByRole('button', { name: 'desktop_tray_more_actions' }));
  expect(screen.getByRole('menuitem', { name: 'desktop_menu_new_task_ellipsis' })).toBeTruthy();
  expect(screen.queryByRole('menuitemcheckbox', { name: 'desktop_menu_open_at_login' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'PiJu' }));
  expect(screen.getByRole('menuitem', { name: 'desktop_tray_open_main' })).toBeTruthy();
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'desktop_menu_open_at_login' }));
  await waitFor(() => expect(commands).toContainEqual({ name: 'tray_action', args: { action: 'autostart' } }));
});

it('groups and sorts visible tasks from the view menu', async () => {
  render(<Tray />);
  fireEvent.click(await screen.findByRole('button', { name: 'desktop_tray_view_options' }));
  fireEvent.click(screen.getByRole('menuitem', { name: /desktop_tray_group_by/ }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'space' }));
  expect(screen.getByText('Project')).toBeTruthy();
  fireEvent.click(screen.getByRole('menuitem', { name: /desktop_tray_sort_by/ }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'desktop_tray_title' }));
  expect(localStorage.getItem('tray-sort')).toBe('title');
  fireEvent.click(screen.getByRole('menuitem', { name: /desktop_tray_order/ }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'desktop_tray_descending' }));
  expect(localStorage.getItem('tray-order')).toBe('desc');
});

it('shows the current global bindings and OS navigation keys on the right', async () => {
  const platform = vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue('MacIntel');
  try {
    render(<Tray />);
    fireEvent.click(await screen.findByRole('button', { name: 'desktop_tray_more_actions' }));
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'desktop_menu_new_task_ellipsis' }).textContent).toContain('⌃⌥T'));
    expect(screen.getByRole('menuitem', { name: 'desktop_menu_new_note' }).textContent).toContain('⌃⌥N');
    expect(screen.getByRole('menuitem', { name: 'desktop_menu_new_focus' }).textContent).toContain('⌘6');
    fireEvent.click(screen.getByRole('button', { name: 'PiJu' }));
    expect(screen.getByRole('menuitem', { name: 'desktop_menu_quit' }).textContent).toContain('⌘Q');
    cleanup();
    platform.mockReturnValue('Win32');
    render(<Tray />);
    fireEvent.click(await screen.findByRole('button', { name: 'desktop_tray_more_actions' }));
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'desktop_menu_new_note' }).textContent).toContain('Ctrl+Alt+N'));
    expect(screen.getByRole('menuitem', { name: 'desktop_menu_new_focus' }).textContent).toContain('Ctrl+6');
  } finally { platform.mockRestore(); }
});

it('searches tasks and notes together and opens each in its window or in the app', async () => {
  render(<Tray />);
  fireEvent.click(await screen.findByRole('button', { name: 'search' }));
  fireEvent.change(screen.getByRole('searchbox', { name: 'search' }), { target: { value: 'idea' } });
  await waitFor(() => expect(commands).toContainEqual({ name: 'tray_search', args: { query: 'idea' } }));
  act(() => listeners.get('tray://search')!({ payload: {
    query: 'idea', capped: false, tasks: [{ tenantId: 1, id: 90, title: 'An idea task', spaceName: 'Project' }],
    notes: [{ tenantId: 1, id: 91, title: 'An idea note', spaceName: 'Project', pinned: false }],
  } }));
  fireEvent.click(screen.getByRole('button', { name: /An idea task/ }));
  expect(commands).toContainEqual({ name: 'tray_task', args: { tenantId: 1, taskId: 90, action: 'open' } });
  fireEvent.contextMenu(screen.getByRole('button', { name: /An idea task/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'desktop_tray_open_note_in_app' }));
  expect(commands).toContainEqual({ name: 'tray_task', args: { tenantId: 1, taskId: 90, action: 'app' } });
  fireEvent.click(screen.getByRole('button', { name: /An idea note/ }));
  expect(commands).toContainEqual({ name: 'tray_note_open', args: { tenantId: 1, noteId: 91 } });
  fireEvent.contextMenu(screen.getByRole('button', { name: /An idea note/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'desktop_tray_open_note_in_app' }));
  expect(commands).toContainEqual({ name: 'tray_note_open', args: { tenantId: 1, noteId: 91, action: 'app', query: 'idea' } });
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'changed' } });
  expect(screen.queryByRole('button', { name: /An idea task/ })).toBeNull();
  act(() => listeners.get('tray://search')!({ payload: { query: 'idea', tasks: [], notes: [], capped: false } }));
  expect(screen.getByText('loading')).toBeTruthy();
  act(() => listeners.get('tray://session-ended')!({ payload: null }));
  expect(screen.getByRole('button', { name: 'tasks' }).getAttribute('aria-current')).toBe('page');
  fireEvent.click(screen.getByRole('button', { name: 'search' }));
  expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('');
});

it('opens task Focus inside the menu, controls its run, and reopens there during a countdown', async () => {
  render(<Tray />);
  fireEvent.click(await screen.findByRole('button', { name: 'open_in_focus: Call Anna' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Focus' }).getAttribute('aria-current')).toBe('page'));
  expect(commands).toContainEqual({ name: 'tray_task', args: { tenantId: 1, taskId: 2, action: 'focus' } });
  act(() => listeners.get('tray://focus')!({ payload: {
    task: { tenantId: 1, id: 2, title: 'Call Anna', spaceName: 'Project' }, run: null, minutes: 25, busy: false, ready: true, steps: [],
  } }));
  expect(screen.getByTestId('focus-previous').closest('.tray-focus-top')).not.toBeNull();
  expect(screen.getByTestId('focus-another').closest('.tray-list')).toBeNull();
  expect(screen.getByTestId('focus-timer-start').closest('.tray-focus-actions')).not.toBeNull();
  expect(screen.getByTestId('focus-run-duration').closest('.tray-list')).not.toBeNull();
  fireEvent.change(screen.getByTestId('focus-run-duration'), { target: { value: '45' } });
  fireEvent.click(screen.getByRole('button', { name: 'Start 45 min' }));
  expect(commands).toContainEqual({ name: 'tray_focus', args: { action: 'start', minutes: 45 } });
  act(() => listeners.get('tray://focus')!({ payload: {
    task: { tenantId: 1, id: 2, title: 'Call Anna', spaceName: 'Project' },
    run: { kind: 'focus', focusEndsAt: Date.now() + 60_000, breakEndsAt: Date.now() + 120_000 },
    minutes: 25, busy: false, ready: true, steps: [],
  } }));
  expect(screen.getByRole('timer').textContent).toContain('1:00');
  fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
  expect(commands).toContainEqual({ name: 'tray_focus', args: { action: 'stop' } });
  fireEvent.click(screen.getByRole('button', { name: 'desktop_tray_open_note_in_app' }));
  expect(commands).toContainEqual({ name: 'tray_focus', args: { action: 'app' } });
  fireEvent.click(screen.getByRole('button', { name: 'tasks' }));
  Object.assign(snapshot, { focusActive: true });
  try {
    act(() => listeners.get('tray://opening')!({ payload: null }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Focus' }).getAttribute('aria-current')).toBe('page'));
    expect(commands).toContainEqual({ name: 'tray_focus', args: { action: 'resume' } });
  } finally { Object.assign(snapshot, { focusActive: false }); }
});


it('keeps Latest chronological and shows the folder alongside the space', async () => {
  render(<Tray />);
  fireEvent.click(await screen.findByRole('button', { name: 'desktop_tray_notes' }));
  act(() => listeners.get('tray://notes')!({ payload: {
    query: '', latest: [
      { tenantId: 1, id: 7, title: 'Recent', spaceName: 'Project', pinned: false },
      { tenantId: 1, id: 8, title: 'Pinned recent', spaceName: 'Project', folderName: 'Launch', pinned: true },
    ], pinned: [
      { tenantId: 1, id: 9, title: 'Pinned old', spaceName: 'Project', folderName: 'Archive', pinned: true },
      { tenantId: 1, id: 8, title: 'Pinned recent', spaceName: 'Project', folderName: 'Launch', pinned: true },
    ],
  } }));
  expect(screen.getAllByRole('listitem').map(row => row.textContent)).toEqual([
    'RecentProject', 'Pinned recentProject · Launch',
  ]);
});

it('uses the shared app tooltip for Open in focus', async () => {
  render(<Tray />);
  const button = await screen.findByRole('button', { name: 'open_in_focus: Call Anna' });
  expect(button.hasAttribute('title')).toBe(false);
  button.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
  expect((await screen.findByRole('tooltip')).textContent).toBe('open_in_focus');
  button.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse', relatedTarget: document.body }));
});

it('uses the saved theme and follows live accent changes in the shared Focus buttons', async () => {
  const { DEFAULT_LOOK } = await import('../look');
  const { palette } = await import('@piju/ui/palette');
  localStorage.setItem('desktop.look', JSON.stringify({ ...DEFAULT_LOOK, theme: 'dark', accent: 'green' }));
  render(<Tray />);
  await screen.findByRole('button', { name: 'tasks' });
  expect(document.documentElement.style.colorScheme).toBe('dark');
  expect(document.documentElement.style.getPropertyValue('--accent')).toBe(palette('dark', 'green').accent);
  fireEvent.click(screen.getByRole('button', { name: 'Focus' }));
  act(() => listeners.get('tray://focus')!({ payload: {
    task: { tenantId: 1, id: 2, title: 'Call Anna', spaceName: 'Project' }, run: null, minutes: 25, busy: false, ready: true, steps: [],
  } }));
  const done = screen.getByRole('button', { name: 'Done' });
  expect(done.style.backgroundColor).toBeTruthy();
  const colour = done.style.backgroundColor;
  localStorage.setItem('desktop.look', JSON.stringify({ ...DEFAULT_LOOK, theme: 'light', accent: 'indigo' }));
  act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'desktop.look' })));
  expect(document.documentElement.style.colorScheme).toBe('light');
  expect(document.documentElement.style.getPropertyValue('--accent')).toBe(palette('light', 'indigo').accent);
  expect(done.style.backgroundColor).not.toBe(colour);
});

it("draws the description's attachment image from the map main sent (phase I)", async () => {
  render(<Tray />);
  fireEvent.click(await screen.findByRole('button', { name: 'Focus' }));
  act(() => listeners.get('tray://focus')!({ payload: {
    task: { tenantId: 1, id: 2, title: 'Call Anna', spaceName: 'Project' }, run: null, minutes: 25, busy: false, ready: true, steps: [],
    descriptionHtml: '<p><img src="/attachments/5/preview" alt="hall" /></p>', descriptionImages: { 5: 'asset://localhost/5' },
  } }));
  const img = document.querySelector('.tray-focus-description img')!;
  await waitFor(() => expect(img.getAttribute('srcset')).toBe('asset://localhost/5'));
});

it('ticks description checkboxes and reverts a refused write', async () => {
  render(<Tray />);
  fireEvent.click(await screen.findByRole('button', { name: 'Focus' }));
  act(() => listeners.get('tray://focus')!({ payload: {
    task: { tenantId: 1, id: 2, title: 'Call Anna', spaceName: 'Project' }, run: null, minutes: 25, busy: false, ready: true, steps: [],
    descriptionCanTick: true, descriptionHtml: '<ul><li><input type="checkbox" disabled>Call first</li></ul>',
  } }));
  const box = screen.getByRole('checkbox') as HTMLInputElement;
  expect(box.disabled).toBe(false);
  fireEvent.click(box);
  await waitFor(() => expect(commands).toContainEqual({ name: 'tray_focus', args: { action: 'tick', tenantId: 1, taskId: 2, stepId: 0 } }));
  await act(async () => listeners.get('tray://description-ticked')!({ payload: { tenantId: 1, taskId: 2, stepId: 0, ok: false } }));
  expect(box.checked).toBe(false);
  fireEvent.click(box);
  await waitFor(() => expect(listeners.has('tray://description-ticked')).toBe(true));
  await act(async () => listeners.get('tray://description-ticked')!({ payload: { tenantId: 1, taskId: 2, stepId: 0, ok: true } }));
  expect(box.checked).toBe(true);
});

it('shows a task clock, sends pause and stop, and removes the elapsed clock when it ends', async () => {
  render(<Tray />);
  await waitFor(() => expect(listeners.has('tray://timer')).toBe(true));
  const run = { taskId: 6, startedAt: '2026-09-27T10:00:00Z', title: 'Draft', elapsedSeconds: 90, paused: true, canStop: true };
  act(() => listeners.get('tray://timer')!({ payload: { run, observedAt: Date.now() - 60_000, online: true, spaceName: 'Gala' } }));
  expect(screen.getByRole('timer').textContent).toBe('1:30');
  expect(screen.getByText('Gala').className).toBe('tray-focus-space');
  expect(screen.getByRole('button', { name: 'run_stop' }).className).toBe('tray-focus-stop');
  expect(screen.getByRole('button', { name: 'desktop_tray_open_note_in_app' }).className).toBe('tray-icon');
  fireEvent.click(screen.getByRole('button', { name: 'run_resume' }));
  expect(commands).toContainEqual({ name: 'tray_timer', args: { action: 'pause' } });
  fireEvent.click(screen.getByRole('button', { name: 'run_stop' }));
  expect(commands).toContainEqual({ name: 'tray_timer', args: { action: 'stop' } });
  act(() => listeners.get('tray://timer')!({ payload: { run: null, observedAt: Date.now(), online: true } }));
  expect(screen.queryByRole('timer')).toBeNull();
  expect(screen.getByText('desktop_timer_recent_empty')).toBeTruthy();
});

it('always offers Timer and searches, restarts and clears recent clocks', async () => {
  render(<Tray />);
  fireEvent.click(screen.getByRole('button', { name: 'desktop_timer' }));
  await waitFor(() => expect(listeners.has('tray://timer')).toBe(true));
  act(() => listeners.get('tray://timer')!({ payload: { run: null, online: true, observedAt: 0, recents: [
    { taskId: 6, title: 'Draft report', spaceName: 'Gala', startedAt: '2026-09-27' },
    { taskId: 7, title: 'Review notes', spaceName: 'Office', startedAt: '2026-09-26' },
  ] } }));
  fireEvent.change(screen.getByRole('searchbox', { name: 'desktop_timer_search' }), { target: { value: 'gala' } });
  expect(screen.getByText('Draft report')).toBeTruthy();
  expect(screen.queryByText('Review notes')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'desktop_timer_restart' }));
  expect(commands).toContainEqual({ name: 'tray_timer', args: { action: 'start', taskId: 6 } });
  fireEvent.click(screen.getByRole('button', { name: 'desktop_timer_remove' }));
  expect(commands).toContainEqual({ name: 'tray_timer', args: { action: 'remove', taskId: 6 } });
  fireEvent.click(screen.getByRole('button', { name: 'desktop_timer_clear' }));
  expect(commands).toContainEqual({ name: 'tray_timer', args: { action: 'clear' } });
  act(() => listeners.get('tray://session-ended')!({ payload: null }));
  fireEvent.click(screen.getByRole('button', { name: 'desktop_timer' }));
  expect(screen.queryByText('Draft report')).toBeNull();
});

it("a note link in the focus description asks first: Open note opens the note's window, Open as post-it its post-it", async () => {
  render(<Tray />);
  fireEvent.click(await screen.findByRole('button', { name: 'Focus' }));
  act(() => listeners.get('tray://focus')!({ payload: {
    task: { tenantId: 1, id: 2, title: 'Call Anna', spaceName: 'Project' }, run: null, minutes: 25, busy: false, ready: true, steps: [],
    descriptionCanTick: false, descriptionHtml: '<p><a href="/notes/8/open">Plan</a></p>',
  } }));
  const link = await screen.findByRole('link', { name: 'Plan' });
  fireEvent.click(link);
  fireEvent.click(document.querySelectorAll<HTMLButtonElement>('[data-note-link-menu] button')[0]);
  await waitFor(() => expect(commands).toContainEqual({ name: 'tray_note_open', args: { tenantId: 1, noteId: 8, action: 'window' } }));
  fireEvent.click(link);
  fireEvent.click(document.querySelectorAll<HTMLButtonElement>('[data-note-link-menu] button')[1]);
  await waitFor(() => expect(commands).toContainEqual({ name: 'tray_note_open', args: { tenantId: 1, noteId: 8, action: 'postit' } }));
});
