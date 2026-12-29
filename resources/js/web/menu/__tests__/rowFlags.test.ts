/**
 * The reader's own flags in the row menu — Pin / Unpin, the Snooze flyout, and
 * "Back to my lists" — driven through the REAL `web/menu/row.ts`: what the menu
 * offers, and the exact `POST /mine/items/{id}/flags` body each press sends.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { installReaderFlags } from '../../readerFlags';
import '../row';

type Win = Window & { TasksMenu: { openMenu: (el: Element, at: { x: number; y: number }) => void } };

const win = window as unknown as Win;
const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 }));

function taskRow(parent: Element = document.body, over: Record<string, string> = {}): HTMLElement {
  const el = document.createElement('div');

  el.setAttribute('data-task-row', '');
  el.setAttribute('data-task-id', '9');
  el.setAttribute('data-can-edit', '1');

  for (const name of Object.keys(over)) el.setAttribute(name, over[name]);

  parent.appendChild(el);

  return el;
}

const item = (action: string): HTMLElement | null => document.querySelector(`[data-menu-action="${action}"]`);

function body(): Record<string, unknown> {
  const last = fetchMock.mock.calls.at(-1) as unknown as [string, { body: string }];

  expect(last[0]).toBe('/mine/items/9/flags');

  return JSON.parse(last[1].body);
}

// A Saturday, the reader's (not the browser's): "This weekend" is next Saturday.
const TODAY = '2026-10-17';

beforeEach(() => {
  installReaderFlags({ pinned: [], held: [], today: TODAY });
  document.documentElement.removeAttribute('data-week-start');
  document.body.innerHTML = '';
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.querySelectorAll('.tasks-menu').forEach((panel) => panel.remove());
});

it('offers Pin on a plain row and posts pinned: true', async () => {
  win.TasksMenu.openMenu(taskRow(), { x: 0, y: 0 });
  expect(item('pin')!.textContent).toContain('pin_task');
  item('pin')!.click();

  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(body()).toEqual({ pinned: true });
});

it('offers Unpin on any screen\'s row whose task the reader pinned, and posts pinned: false', async () => {
  installReaderFlags({ pinned: [9], held: [], today: TODAY });
  win.TasksMenu.openMenu(taskRow(), { x: 0, y: 0 });
  expect(item('pin')!.textContent).toContain('unpin_task');
  item('pin')!.click();

  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(body()).toEqual({ pinned: false });
});

it('learns the pin from the write\'s own answer, so the next open says Unpin', async () => {
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, flags: { pinned_at: '2026-10-17T10:00:00Z', snoozed_until: null, parked_at: null } }), { status: 200 }));
  win.TasksMenu.openMenu(taskRow(), { x: 0, y: 0 });
  item('pin')!.click();

  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
  document.querySelectorAll('.tasks-menu').forEach((panel) => panel.remove());
  await vi.waitFor(() => {
    win.TasksMenu.openMenu(taskRow(), { x: 0, y: 0 });
    expect(item('pin')!.textContent).toContain('unpin_task');
  });
});

it('offers Pin and Snooze on an open approval, as desktop and phone do', () => {
  win.TasksMenu.openMenu(taskRow(document.body, { 'data-task-type': 'approval' }), { x: 0, y: 0 });
  expect(item('pin')).not.toBeNull();
  expect(item('snooze')).not.toBeNull();
});

it('offers the flags to a viewer, who may not edit', () => {
  win.TasksMenu.openMenu(taskRow(document.body, { 'data-can-edit': '0' }), { x: 0, y: 0 });
  expect(item('pin')).not.toBeNull();
  expect(item('snooze')).not.toBeNull();
});

it('offers "Make today\'s top priority" on an open task, to a viewer too, and not on a done one', () => {
  win.TasksMenu.openMenu(taskRow(document.body, { 'data-can-edit': '0' }), { x: 0, y: 0 });
  expect(item('day-priority')!.textContent).toContain('home_priority_make');
  document.querySelectorAll('.tasks-menu').forEach((panel) => panel.remove());

  win.TasksMenu.openMenu(taskRow(document.body, { 'data-done': '1' }), { x: 0, y: 0 });
  expect(item('day-priority')).toBeNull();
});

it('posts {task_id} to /plan/priority, opens no submenu, and leaves the rank flyout alone', async () => {
  win.TasksMenu.openMenu(taskRow(), { x: 0, y: 0 });
  item('day-priority')!.click();

  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
  const last = fetchMock.mock.calls.at(-1) as unknown as [string, { body: string }];

  expect(last[0]).toBe('/plan/priority');
  expect(JSON.parse(last[1].body)).toEqual({ task_id: 9 });
  expect(document.querySelector('[data-menu-submenu="day-priority"]')).toBeNull();
  expect(document.querySelector('[data-menu-action="day-priority"][aria-haspopup]')).toBeNull();
});

it('says it was saved once the priority is set, because most screens draw nothing for it', async () => {
  const say = vi.fn();
  const w = window as unknown as { TasksFlash: unknown; TasksViewRefresh: unknown };

  w.TasksFlash = { say };
  w.TasksViewRefresh = { refresh: () => Promise.resolve() };
  win.TasksMenu.openMenu(taskRow(), { x: 0, y: 0 });
  item('day-priority')!.click();

  await vi.waitFor(() => expect(say).toHaveBeenCalledWith('saved', 'success', expect.anything()));
  delete (w as { TasksViewRefresh?: unknown }).TasksViewRefresh;
});

it('still opens the rank flyout for `priority`, which `day-priority` is not', () => {
  const scope = document.createElement('div');

  scope.setAttribute('data-menu-offers', 'dates ranks book');
  document.body.appendChild(scope);
  win.TasksMenu.openMenu(taskRow(scope), { x: 0, y: 0 });
  item('priority')!.click();

  expect(fetchMock).not.toHaveBeenCalled();
  expect(document.querySelector('[data-menu-submenu="priority"]')).not.toBeNull();
});

it('offers nothing for a finished task', () => {
  win.TasksMenu.openMenu(taskRow(document.body, { 'data-done': '1' }), { x: 0, y: 0 });
  expect(item('pin')).toBeNull();
  expect(item('snooze')).toBeNull();
});

it.each([
  ['snooze:tomorrow', '1', '2026-10-18'],
  ['snooze:weekend', '1', '2026-10-24'],
  ['snooze:monday', '1', '2026-10-19'],
  ['snooze:monday', '7', '2026-10-18'],
] as const)('%s (week starts %s) snoozes from the reader\'s Saturday to %s', async (action, weekStart, day) => {
  document.documentElement.setAttribute('data-week-start', weekStart);
  win.TasksMenu.openMenu(taskRow(), { x: 0, y: 0 });
  item('snooze')!.click();
  item(action)!.click();

  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(body()).toEqual({ snoozed_until: day });
});

it('Someday parks the task and sends no date', async () => {
  win.TasksMenu.openMenu(taskRow(), { x: 0, y: 0 });
  item('snooze')!.click();
  item('snooze:someday')!.click();

  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(body()).toEqual({ parked: true });
});

it('Pick a date… asks with a date control and snoozes to the chosen day', async () => {
  win.TasksMenu.openMenu(taskRow(), { x: 0, y: 0 });
  item('snooze')!.click();
  item('snooze:pick')!.click();

  const input = document.querySelector('input[type="date"]') as HTMLInputElement;

  expect(input.min).toBe('2026-10-18');
  expect(fetchMock).not.toHaveBeenCalled();
  input.value = '2031-03-04';
  input.dispatchEvent(new Event('change'));

  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(body()).toEqual({ snoozed_until: '2031-03-04' });
  expect(document.querySelector('input[type="date"]')).toBeNull();
});

it('on a task the reader holds, on any screen, Snooze becomes "Back to my lists" and clears both flags', async () => {
  installReaderFlags({ pinned: [], held: [9], today: TODAY });
  win.TasksMenu.openMenu(taskRow(), { x: 0, y: 0 });
  expect(item('snooze')).toBeNull();
  item('unhold')!.click();

  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(body()).toEqual({ snoozed_until: null, parked: false });
});

it('shows the server\'s sentence when the pin limit refuses', async () => {
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: 'You can pin up to 12 tasks.' }), { status: 422 }));
  const say = vi.fn();

  (window as unknown as { TasksFlash: unknown }).TasksFlash = { say };
  win.TasksMenu.openMenu(taskRow(), { x: 0, y: 0 });
  item('pin')!.click();

  await vi.waitFor(() => expect(say).toHaveBeenCalledWith('You can pin up to 12 tasks.', 'danger', expect.anything()));
});
