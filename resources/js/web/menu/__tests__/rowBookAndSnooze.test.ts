/**
 * Home's two additions to the row menu, driven through the REAL
 * `web/menu/row.ts`: "Book a time…" (`plan-at`) appears only where the screen
 * declares `book` AND a PlanAt host is mounted; and a `date:` action offers
 * the row's old date back (`data-due`).
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { offer, offerCompleteChildren } = vi.hoisted(() => ({ offer: vi.fn(), offerCompleteChildren: vi.fn() }));

vi.mock('../../undo', () => ({ offer, offerCompleteChildren }));

import '../row';

type Win = Window & { TasksPlanAt?: { open?: (row: Element) => void }; TasksMenu: { openMenu: (el: Element, at: { x: number; y: number }) => void } };

const win = window as unknown as Win;

function scope(offers: string): void {
  const root = document.createElement('div');

  root.setAttribute('data-menu-offers', offers);
  document.body.appendChild(root);
}

function taskRow(over: Record<string, string> = {}): HTMLElement {
  const el = document.createElement('div');

  el.setAttribute('data-task-row', '');
  el.setAttribute('data-task-id', '9');
  el.setAttribute('data-can-edit', '1');

  for (const name of Object.keys(over)) el.setAttribute(name, over[name]);

  document.body.appendChild(el);

  return el;
}

const item = (action: string): HTMLElement | null => document.querySelector(`[data-menu-action="${action}"]`);

beforeEach(() => {
  document.body.innerHTML = '';
  offer.mockReset();
  delete win.TasksPlanAt;
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.querySelectorAll('.tasks-menu').forEach((panel) => panel.remove());
});

it('offers "Book a time…" only with the book token AND the PlanAt seam', () => {
  scope('dates ranks book');
  win.TasksPlanAt = { open: vi.fn() };
  win.TasksMenu.openMenu(taskRow(), { x: 0, y: 0 });
  expect(item('plan-at')).not.toBeNull();
});

it('does not offer it without the token', () => {
  scope('dates ranks');
  win.TasksPlanAt = { open: vi.fn() };
  win.TasksMenu.openMenu(taskRow(), { x: 0, y: 0 });
  expect(item('plan-at')).toBeNull();
});

it('does not offer it without the seam', () => {
  scope('dates ranks book');
  win.TasksMenu.openMenu(taskRow(), { x: 0, y: 0 });
  expect(item('plan-at')).toBeNull();
});

it('pressing it opens the PlanAt host on the row', () => {
  const open = vi.fn();
  const row = taskRow();

  scope('book');
  win.TasksPlanAt = { open };
  win.TasksMenu.openMenu(row, { x: 0, y: 0 });
  item('plan-at')!.click();
  expect(open).toHaveBeenCalledWith(row);
});

it('a date change offers the old date back once it has landed', async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 }));

  vi.stubGlobal('fetch', fetchMock);
  scope('dates');
  win.TasksMenu.openMenu(taskRow({ 'data-due': '2026-09-10' }), { x: 0, y: 0 });
  item('date:tomorrow')!.click();

  await vi.waitFor(() => expect(offer).toHaveBeenCalledTimes(1));
  await offer.mock.calls[0][1]();

  const last = fetchMock.mock.calls.at(-1) as unknown as [string, { body: string }];

  expect(last[0]).toBe('/items/9/schedule');
  expect(JSON.parse(last[1].body)).toEqual({ due_date: '2026-09-10' });
});

it('an undated row\'s undo removes the date again', async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 }));

  vi.stubGlobal('fetch', fetchMock);
  scope('dates');
  win.TasksMenu.openMenu(taskRow({ 'data-due': '' }), { x: 0, y: 0 });
  item('date:today')!.click();

  await vi.waitFor(() => expect(offer).toHaveBeenCalledTimes(1));
  await offer.mock.calls[0][1]();

  const last = fetchMock.mock.calls.at(-1) as unknown as [string, { body: string }];

  expect(JSON.parse(last[1].body)).toEqual({ due_date: null });
});

it('a row that states no date offers no undo', async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 }));

  vi.stubGlobal('fetch', fetchMock);
  scope('dates');
  win.TasksMenu.openMenu(taskRow(), { x: 0, y: 0 });
  item('date:tomorrow')!.click();

  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(offer).not.toHaveBeenCalled();
});
