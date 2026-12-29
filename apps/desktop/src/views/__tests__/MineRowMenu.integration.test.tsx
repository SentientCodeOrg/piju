/**
 * The row menu on the real My Tasks screen, opened from the shared row's own
 * ⋯ and from one delegated right-click and keyboard opener: one menu at a
 * time surviving a re-render, a fixed panel over the list that closes on an
 * outside press, a scroll, a reorder or selecting, focus in and back to the
 * ⋯, the canEdit gate off real roles, and the confirms that queue or send.
 */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DesktopWork } from '../../screens/DesktopWork';
import { entries } from '@piju/core/store/queue';
import type { Db } from '@piju/core/store/db';
import type { WireRequest } from '@piju/core/wire/types';
import { APPROVAL, LOOKED_AT, PARENT, PERSONAL, SOLO, TODAY, WS, rowMenuWorld } from './rowMenuWorld';
import { taskRow } from './mineListDom';

const opened: Db[] = [];
// The page's width without a scrollbar — what a right-aligned panel measures from, not `innerWidth`.
beforeEach(() => { Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 1000 }); });
afterEach(async () => { cleanup(); vi.restoreAllMocks(); await Promise.all(opened.splice(0).map(db => db.close())); });
const rect = (top: number, bottom: number) => ({ top, bottom, left: 872, right: 900, width: 28, height: bottom - top, x: 872, y: top, toJSON: () => ({}) });

const menus = () => screen.queryAllByRole('menu');
const panelFor = (id: number) => screen.queryByTestId(`mine-row-menu-${WS}:${id}-panel`);
/** The shared row's own ⋯. */
const dots = (id: number) => screen.getByTestId(`mine-row-row-menu-${id}`);
const drawnIds = () => [...document.querySelectorAll<HTMLElement>('[data-task-row]')].map(node => Number(node.dataset.taskId));

async function openMine(over: { online?: boolean; transport?: (request: WireRequest) => Promise<{ status: number; headers: Record<string, string>; body: unknown }> } = {}) {
  const db = await rowMenuWorld();
  opened.push(db);
  const view = render(<DesktopWork db={db} today={TODAY} online={over.online ?? false} transport={over.transport} />);
  fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
  await screen.findByDisplayValue('Plan the menu');
  return { db, view };
}

async function openMenu(id: number) {
  // A write re-reads the screen, so the row may be mid-remount.
  fireEvent.contextMenu(await screen.findByTestId(`mine-row-row-${id}`), { clientX: 40, clientY: 20 });
  return screen.findByRole('menu', { name: 'More actions' });
}

describe('opening', () => {
  it('keeps one menu open across two rows, whichever way it was opened', async () => {
    await openMine();

    await openMenu(SOLO);
    expect(panelFor(SOLO)).toBeTruthy();

    fireEvent.pointerDown(taskRow(PARENT));
    fireEvent.contextMenu(taskRow(PARENT), { clientX: 40, clientY: 20 });
    await waitFor(() => expect(panelFor(PARENT)).toBeTruthy());
    expect(menus()).toHaveLength(1);

    fireEvent.pointerDown(dots(SOLO));
    fireEvent.click(dots(SOLO));
    await waitFor(() => expect(panelFor(SOLO)).toBeTruthy());
    expect(menus()).toHaveLength(1);

    // Its own ⋯ counts as inside (`data-row-menu`): the press toggles it shut
    // rather than an outside close followed by a reopen.
    fireEvent.pointerDown(dots(SOLO));
    fireEvent.click(dots(SOLO));
    await waitFor(() => expect(menus()).toHaveLength(0));
  });

  it('survives the re-render every sync tick causes', async () => {
    const { db, view } = await openMine();
    await openMenu(PARENT);

    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);

    await screen.findByDisplayValue('Plan the menu');
    await waitFor(() => expect(panelFor(PARENT)).toBeTruthy());
  });

  it('opens at the pointer on a right-click, under the ⋯ from the ⋯, dropping up near the bottom', async () => {
    await openMine();

    const panel = await openMenu(PARENT);
    expect(panel.style.position).toBe('fixed');
    expect(panel.style.left).toBe('40px');
    expect(panel.style.top).toBe('20px');
    // Never taller than the room under it; it scrolls inside.
    expect(panel.style.maxHeight).toBe(`${window.innerHeight - 20 - 8}px`);
    expect(panel.style.overflowY).toBe('auto');
    // One fixed panel over the list, inside no row.
    expect(panel.closest('[data-task-row]')).toBeNull();

    fireEvent.keyDown(document, { key: 'Escape' });
    vi.spyOn(dots(PARENT), 'getBoundingClientRect').mockReturnValue({ top: 100, bottom: 128, left: 872, right: 900, width: 28, height: 28, x: 872, y: 100, toJSON: () => ({}) });
    fireEvent.click(dots(PARENT));
    const below = await screen.findByRole('menu', { name: 'More actions' });
    expect(below.style.right).toBe('100px');
    expect(below.style.top).toBe('128px');

    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.contextMenu(taskRow(SOLO), { clientX: 40, clientY: window.innerHeight - 10 });
    const up = await screen.findByRole('menu', { name: 'More actions' });
    expect(up.style.bottom).toBe('10px');
    expect(up.style.top).toBe('');
    expect(up.style.maxHeight).toBe(`${window.innerHeight - 10 - 8}px`);
  });

  it('re-places itself for what it holds: a short menu drops down, a long submenu goes where there is room', async () => {
    await openMine();
    let tall = 100;
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'menu' ? tall : 0;
    });
    const high = window.innerHeight;
    // The ⋯ sits low: the 380px guess goes up, the measured 100px fits below.
    vi.spyOn(dots(PARENT), 'getBoundingClientRect').mockReturnValue(rect(high - 168, high - 140));
    fireEvent.click(dots(PARENT));
    await waitFor(() => expect(screen.getByRole('menu', { name: 'More actions' }).style.top).toBe(`${high - 140}px`));
    expect(screen.getByRole('menu', { name: 'More actions' }).style.maxHeight).toBe('132px');

    tall = 300;
    fireEvent.click(screen.getByLabelText('Convert to'));
    const convert = await screen.findByRole('menu', { name: 'Convert to' });
    await waitFor(() => expect(convert.style.bottom).toBe('168px'));
    expect(convert.style.top).toBe('');
    expect(convert.style.maxHeight).toBe(`${high - 168 - 8}px`);
  });

  it('opens from the keyboard: Shift+F10 and the ContextMenu key', async () => {
    await openMine();

    fireEvent.keyDown(taskRow(PARENT), { key: 'F10', shiftKey: true });
    await waitFor(() => expect(panelFor(PARENT)).toBeTruthy());

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menus()).toHaveLength(0);
    fireEvent.keyDown(taskRow(SOLO), { key: 'ContextMenu' });
    await waitFor(() => expect(panelFor(SOLO)).toBeTruthy());
  });

  it('stands down inside a link or a field, leaving the browser its own menu', async () => {
    await openMine();

    for (const tag of ['a', 'input']) {
      const inner = document.createElement(tag);
      taskRow(PARENT).appendChild(inner);
      const shown = fireEvent.contextMenu(inner, { clientX: 40, clientY: 20 });
      expect(shown).toBe(true);
      inner.remove();
    }
    expect(menus()).toHaveLength(0);
  });
});

describe('closing', () => {
  it('closes on a press outside it, and not on one inside', async () => {
    await openMine();
    const panel = await openMenu(PARENT);

    fireEvent.pointerDown(panel);
    expect(menus()).toHaveLength(1);
    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(menus()).toHaveLength(0));
  });

  it('closes when the list scrolls under it', async () => {
    await openMine();
    await openMenu(PARENT);

    fireEvent.scroll(screen.getByTestId('mine-list-scroll'));
    await waitFor(() => expect(menus()).toHaveLength(0));
  });

  it('does not close when the panel itself scrolls', async () => {
    await openMine();
    const panel = await openMenu(PARENT);

    fireEvent.scroll(panel);
    fireEvent.scroll(panel.firstElementChild as Element);
    expect(menus()).toHaveLength(1);
  });

  it('closes when the window is resized', async () => {
    await openMine();
    await openMenu(PARENT);

    fireEvent(window, new Event('resize'));
    await waitFor(() => expect(menus()).toHaveLength(0));
  });

  it('closes when its row shifts under it, and not while the row stays put', async () => {
    const { db, view } = await openMine();
    let top = 200;
    vi.spyOn(taskRow(PARENT), 'getBoundingClientRect').mockImplementation(() => rect(top, top + 32));
    await openMenu(PARENT);

    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);
    await screen.findByDisplayValue('Plan the menu');
    await waitFor(() => expect(panelFor(PARENT)).toBeTruthy());

    // Something above it — a notice, a bar — pushes the row down.
    top = 240;
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={2} />);
    await waitFor(() => expect(menus()).toHaveLength(0));
  });

  it('closes when a re-read moves its row, and not when the row stays put', async () => {
    const { db, view } = await openMine();
    const [first, ...rest] = drawnIds();
    const last = rest.at(-1)!;
    await openMenu(first);

    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);
    await waitFor(() => expect(panelFor(first)).toBeTruthy());

    // The last row is listed on the personal board, ranked first — manual
    // order (the default) now reads it before the first.
    await db.run(`insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?, ?, ?, null, '0', 0, 1)`, [WS, last, PERSONAL]);
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={2} />);
    await waitFor(() => expect(drawnIds()[0]).toBe(last));
    await waitFor(() => expect(menus()).toHaveLength(0));
  });

  it('closes when selecting turns on', async () => {
    await openMine();
    await openMenu(PARENT);

    fireEvent.click(screen.getByTestId('mine-bulk-toggle'));
    await waitFor(() => expect(menus()).toHaveLength(0));

    // Cleared, not merely hidden: leaving selecting does not bring it back.
    fireEvent.click(screen.getByTestId('mine-bulk-toggle'));
    await screen.findByTestId(`mine-row-row-menu-${PARENT}`);
    expect(menus()).toHaveLength(0);
  });

  it('moves focus into the panel, and back to the row\'s ⋯ on Escape', async () => {
    await openMine();
    await openMenu(PARENT);

    await waitFor(() => expect(document.activeElement?.getAttribute('role')).toBe('menuitem'));
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(document.activeElement).toBe(dots(PARENT));
  });
});

describe('what it offers', () => {
  it('gates every write on the reader\'s role on the task\'s board', async () => {
    await openMine();

    const editable = await openMenu(PARENT);
    expect(within(editable).getByLabelText('Delete task')).toBeTruthy();
    expect(within(editable).getByLabelText('Convert to')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    const viewed = await openMenu(LOOKED_AT);
    expect(within(viewed).queryByLabelText('Delete task')).toBeNull();
    expect(within(viewed).queryByLabelText('Convert to')).toBeNull();
    expect(within(viewed).queryByLabelText('Duplicate task')).toBeNull();
    expect(within(viewed).getByLabelText('Mark complete')).toBeTruthy();
  });

  it('re-reads what it offers when a sync changes the reader\'s role while it is open', async () => {
    const { db, view } = await openMine();
    const panel = await openMenu(PARENT);
    expect(within(panel).getByLabelText('Delete task')).toBeTruthy();

    await db.run("update space_roles set role = 'viewer' where tenant_id = ? and space_id = 12", [WS]);
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);

    await waitFor(() => expect(within(screen.getByRole('menu', { name: 'More actions' })).queryByLabelText('Delete task')).toBeNull());
  });

  it('answers an approval in the task, not by completing it', async () => {
    const { db } = await openMine();
    const panel = await openMenu(APPROVAL);

    fireEvent.click(within(panel).getByLabelText('Approve'));

    // The task opens beside the list (2c), where the decision is made.
    expect(await screen.findByTestId('task-detail')).toBeTruthy();
    expect(await entries(db, WS)).toEqual([]);
  });
});

describe('convert to milestone', () => {
  it('asks first, and only the yes queues task.type', async () => {
    const { db } = await openMine();

    await openMenu(PARENT);
    fireEvent.click(screen.getByLabelText('Convert to'));
    fireEvent.click(await screen.findByLabelText('Milestone'));
    expect(await screen.findByText('Turn this into a milestone?')).toBeTruthy();
    expect(screen.getByText('A milestone is a single date, so its start date will be cleared.')).toBeTruthy();
    fireEvent.click(screen.getByText('Cancel'));
    expect(await entries(db, WS)).toEqual([]);

    await openMenu(PARENT);
    fireEvent.click(screen.getByLabelText('Convert to'));
    fireEvent.click(await screen.findByLabelText('Milestone'));
    fireEvent.click(await screen.findByText('Turn into a milestone'));

    await waitFor(async () => expect((await entries(db, WS)).map(entry => [entry.type, entry.args])).toEqual([['task.type', { task_id: PARENT, type: 'milestone' }]]));
  });
});

describe('delete', () => {
  it.each([
    ['Keep them', 'promote'],
    ['Delete them too', 'delete'],
  ])('asks about the sub-tasks; "%s" queues subtasks: %s', async (answer, subtasks) => {
    const { db } = await openMine();

    fireEvent.click(within(await openMenu(PARENT)).getByLabelText('Delete task'));
    expect(await screen.findByText('Delete this task?')).toBeTruthy();
    expect(screen.getByText('What about the 2 sub-tasks under it?')).toBeTruthy();
    fireEvent.click(screen.getByText(answer));

    await waitFor(async () => expect((await entries(db, WS)).at(-1)).toMatchObject({ type: 'task.delete', args: { task_id: PARENT, subtasks } }));
  });

  it('asks nothing about sub-tasks on a leaf, and sends none', async () => {
    const { db } = await openMine();

    fireEvent.click(within(await openMenu(SOLO)).getByLabelText('Delete task'));
    expect(screen.queryByText(/sub-task/)).toBeNull();
    fireEvent.click(await screen.findByText('Delete'));

    await waitFor(async () => expect((await entries(db, WS)).at(-1)?.args).toEqual({ task_id: SOLO }));
  });
});

describe('the online verbs', () => {
  function server() {
    const requests: WireRequest[] = [];
    const transport = vi.fn(async (request: WireRequest) => {
      requests.push(request);
      return { status: 200, headers: {}, body: request.method === 'GET' ? { success: true, options: [{ id: SOLO, title: 'Ship the thing' }] } : { success: true, task_id: 99, note_id: 7, space_id: 8, url: '/x' } };
    });
    return { requests, transport };
  }
  const sent = (requests: WireRequest[]) => requests.filter(request => request.path.startsWith('/api/v1/tasks/')).map(request => [request.method, request.path, request.body]);

  it('Duplicate and Follow-up send their verb', async () => {
    const { requests, transport } = server();
    await openMine({ online: true, transport });

    fireEvent.click(within(await openMenu(PARENT)).getByLabelText('Duplicate task'));
    await waitFor(() => expect(sent(requests)).toHaveLength(1));
    fireEvent.click(within(await openMenu(PARENT)).getByLabelText('Create follow-up task'));
    await waitFor(() => expect(sent(requests)).toHaveLength(2));

    expect(sent(requests)).toEqual([['POST', `/api/v1/tasks/${PARENT}/duplicate`, {}], ['POST', `/api/v1/tasks/${PARENT}/follow-up`, {}]]);
  });

  it.each([
    ['Note', 'Turn into a note', 'to-note'],
    ['Space', 'Turn into a space', 'to-space'],
  ])('Convert to %s confirms, then sends %s', async (row, go, verb) => {
    const { requests, transport } = server();
    await openMine({ online: true, transport });

    await openMenu(PARENT);
    fireEvent.click(screen.getByLabelText('Convert to'));
    fireEvent.click(within(await screen.findByRole('menu', { name: 'Convert to' })).getByLabelText(row));
    expect(sent(requests)).toEqual([]);
    fireEvent.click(await screen.findByText(go));

    await waitFor(() => expect(sent(requests)).toEqual([['POST', `/api/v1/tasks/${PARENT}/${verb}`, {}]]));
  });

  it('Convert to Subtask asks the server for parents, then sends `parent`', async () => {
    const { requests, transport } = server();
    await openMine({ online: true, transport });

    await openMenu(PARENT);
    fireEvent.click(screen.getByLabelText('Convert to'));
    fireEvent.click(await screen.findByLabelText('Subtask'));
    fireEvent.click(await within(await screen.findByRole('menu', { name: 'Subtask' })).findByLabelText('Ship the thing'));

    await waitFor(() => expect(sent(requests)).toEqual([
      ['GET', `/api/v1/tasks/${PARENT}/parent-options`, undefined],
      ['POST', `/api/v1/tasks/${PARENT}/parent`, { parent_task_id: SOLO, at: 'end' }],
    ]));
  });

  it('Add to space queues the link, carrying the sub-task choice', async () => {
    const { db } = await openMine();

    await openMenu(PARENT);
    fireEvent.click(screen.getByLabelText('Add to space'));
    const panel = await screen.findByRole('menu', { name: 'Add to space' });
    fireEvent.click(within(panel).getByLabelText('Include sub-tasks'));
    // f48f989a: the personal board is called "Personal" (`personal_space`).
    fireEvent.click(within(panel).getByLabelText('Personal'));

    await waitFor(async () => expect((await entries(db, WS)).at(-1)).toMatchObject({ type: 'task.link_space', args: { task_id: PARENT, space_id: 11, include_subtasks: false } }));
  });

  // `row.ts`'s I: the list's own `TasksListNest` — under the sibling above, the drag's own reparent.
  it('Indent reparents under the sibling above; the first row greys it, and a row off this board gets none', async () => {
    const { requests, transport } = server();
    await openMine({ online: true, transport });
    // /mine: the team board's rows are not the reader's to arrange there.
    expect(within(await openMenu(PARENT)).queryByLabelText('Indent')).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });

    fireEvent.click(screen.getByRole('button', { name: 'Spaces' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open space: Programme — Gala' }));
    await screen.findByDisplayValue('Sign off the budget');
    expect(within(await openMenu(PARENT)).getByLabelText('Indent').getAttribute('aria-disabled')).toBe('true');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(menus()).toHaveLength(0));

    within(await openMenu(APPROVAL)).getByLabelText('Indent');
    fireEvent.keyDown(document.body, { key: 'i' });
    // The space page's masthead reads its own (`GET …/mast`, A5); the row's write is the one POST.
    const writes = () => requests.filter(request => request.method !== 'GET');
    await waitFor(() => expect(writes().map(request => [request.method, request.path])).toEqual([['POST', `/api/v1/tasks/${APPROVAL}/parent`]]));
    expect(writes()[0].body).toMatchObject({ parent_task_id: PARENT, at: 'end' });
  });

  it('are greyed offline, and a press sends nothing', async () => {
    const { requests, transport } = server();
    await openMine({ online: false, transport });

    const duplicate = within(await openMenu(PARENT)).getByLabelText('Duplicate task');
    expect(duplicate.getAttribute('aria-disabled')).toBe('true');
    expect(within(duplicate).getByText('Needs a connection')).toBeTruthy();
    await act(async () => { fireEvent.click(duplicate); });

    expect(requests).toEqual([]);
  });
});
