import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WireRequest } from '@piju/core/wire/types';
import type { Db } from '@piju/core/store/db';
import { rowMenuWorld, PARENT, TODAY as MENU_TODAY } from './rowMenuWorld';
import { flash } from '../../chrome/FlashHost';
import { DesktopWork } from '../../screens/DesktopWork';
import { drawerDb as localDb, openHomeTask, ownEverything, TODAY } from './fixture';

vi.mock('../../chrome/FlashHost', async (original) => ({ ...(await original<typeof import('../../chrome/FlashHost')>()), flash: vi.fn() }));
beforeEach(() => vi.mocked(flash).mockClear());

/**
 * The drawer's ⋯ online verbs go through My Tasks' row port — the SAME
 * transport path — and say "Needs a connection" offline, sending nothing.
 */
async function world(online: boolean, answer: (request: WireRequest) => Record<string, unknown> | Promise<Record<string, unknown>> = () => ({}), prepare?: (db: Db) => Promise<unknown>) {
  const db = await localDb();
  await ownEverything(db);
  await prepare?.(db);
  const requests: WireRequest[] = [];
  const transport = vi.fn(async (request: WireRequest) => {
    requests.push(request);
    return { status: 200, headers: {}, body: { success: true, ...(await answer(request)) } };
  });
  const view = render(<DesktopWork db={db} today={TODAY} online={online} revision={0} transport={transport} />);
  await openHomeTask('Book the hall for the rehearsal');
  await screen.findByTestId('task-detail');
  const posted = () => requests.filter(request => request.method === 'POST').map(request => [request.path, request.body]);
  return { db, view, transport, requests, posted, rerender: (syncedAt: number) => view.rerender(<DesktopWork db={db} today={TODAY} online={online} revision={syncedAt} syncedAt={`2026-09-23T10:00:0${syncedAt}Z`} transport={transport} />) };
}

/** A copy of task 8 under a new id — what the next pull brings. */
async function pulled(db: Db, id: number, title: string) {
  await db.run('create temp table if not exists pulled as select * from tasks where 0');
  await db.run('insert into pulled select * from tasks where tenant_id = 1 and id = 8');
  await db.run('update pulled set id = ?, title = ?', [id, title]);
  await db.run('insert into tasks select * from pulled');
  await db.run('delete from pulled');
}
/** An answer held until the test lets it go. */
function held() {
  let release: (body: Record<string, unknown>) => void = () => undefined;
  const answer = new Promise<Record<string, unknown>>(resolve => { release = resolve; });
  return { answer, release: (body: Record<string, unknown>) => release(body) };
}
const openBeside = openHomeTask;

const more = () => fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
const drawerTitle = () => (screen.getByRole('textbox', { name: 'Title' }) as HTMLTextAreaElement).value;

describe('the drawer ⋯, online', () => {
  it('hides AI steps when workspace AI is disabled', async () => {
    const { requests } = await world(true, request => request.method === 'GET' ? { ai_steps_enabled: false } : {});
    await waitFor(() => expect(requests.some(request => request.path === '/api/v1/tasks/3' && request.method === 'GET')).toBe(true));
    expect(screen.queryByTestId('task-detail-ai-steps-button')).toBeNull();
    expect(screen.queryByTestId('task-detail-subtasks-list-steps-trigger')).toBeNull();
  });

  it('offers AI steps only when the workspace enabled AI, and sends the live description', async () => {
    const { posted } = await world(true, request => request.method === 'GET'
      ? { ai_steps_enabled: true }
      : request.path.endsWith('/steps') ? { steps: ['Call the venue', 'Send the invite'] } : {});
    const button = await screen.findByTestId('task-detail-ai-steps-button');
    fireEvent.click(button);
    await waitFor(() => expect(posted()).toContainEqual(['/api/v1/tasks/3/steps', { description: 'Ask for the side room too.' }]));
    expect(await screen.findByDisplayValue('Call the venue')).toBeTruthy();
    expect(screen.getByDisplayValue('Send the invite')).toBeTruthy();
  });

  it('duplicates through the port, then opens the copy once a pull has brought it — and says nothing', async () => {
    const { posted, rerender, db } = await world(true, () => ({ task_id: 4242 }));
    more();
    fireEvent.click(await screen.findByTestId('task-detail-more-act-duplicate'));
    await waitFor(() => expect(posted()).toEqual([['/api/v1/tasks/3/duplicate', {}]]));
    await pulled(db, 4242, 'The copy');
    rerender(1);
    await waitFor(() => expect(drawerTitle()).toBe('The copy'));
    expect(flash).not.toHaveBeenCalled();
  });

  it('drops the wait once the reader has gone somewhere else — a late pull opens nothing', async () => {
    const { posted, rerender, db } = await world(true, () => ({ task_id: 4242 }));
    more();
    fireEvent.click(await screen.findByTestId('task-detail-more-act-duplicate'));
    await waitFor(() => expect(posted()).toHaveLength(1));
    await openBeside('Gala twelve');
    await waitFor(() => expect(drawerTitle()).toBe('Gala twelve'));
    await pulled(db, 4242, 'The copy');
    rerender(1);
    rerender(2);
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(drawerTitle()).toBe('Gala twelve');
  });

  it('creates a follow-up and opens it at once when this device already holds it', async () => {
    const { posted, db } = await world(true, () => ({ task_id: 8 }));
    const made = (await db.get<{ title: string }>('select title from tasks where tenant_id = 1 and id = 8'))!.title;
    more();
    fireEvent.click(await screen.findByTestId('task-detail-more-act-follow_up'));
    await waitFor(() => expect(posted()).toEqual([['/api/v1/tasks/3/follow-up', {}]]));
    await waitFor(() => expect(drawerTitle()).toBe(made));
  });

  it('makes it a sub-task of what the server offers', async () => {
    const { posted, requests } = await world(true, request => (request.method === 'GET' ? { options: [{ id: 12, title: 'Hold it here' }] } : {}));
    more();
    fireEvent.click(await screen.findByTestId('task-detail-more-convert-toggle'));
    fireEvent.click(await screen.findByRole('button', { name: /Subtask/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Hold it here' }));
    expect(requests.find(request => request.path.endsWith('/parent-options'))).toMatchObject({ method: 'GET', path: '/api/v1/tasks/3/parent-options' });
    await waitFor(() => expect(posted()).toEqual([['/api/v1/tasks/3/parent', { parent_task_id: 12, at: 'end' }]]));
  });

  it('turns it into a note after the confirm, and says so', async () => {
    const { posted } = await world(true, () => ({ note_id: 40, url: '/n/40' }));
    more();
    fireEvent.click(await screen.findByTestId('task-detail-more-convert-toggle'));
    // Not Home's own Notes card toggle, drawn beside the panel.
    fireEvent.click(await screen.findByRole('button', { name: /^Note(?!s)/ }));
    expect(posted()).toEqual([]);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn into a note' }));
    await waitFor(() => expect(posted()).toEqual([['/api/v1/tasks/3/to-note', {}]]));
    await waitFor(() => expect(flash).toHaveBeenCalledWith('It is a note now.', 'success'));
  });

  it('offers the company boards Add to board may transfer to, and transfers after the confirm', async () => {
    const { posted } = await world(true, request => (request.method === 'GET'
      ? { spaces: [], transfer_spaces: [{ id: 77, name: 'Acme roadmap', workspace: 'Acme', workspace_id: 9, teams: [] }] }
      : {}),
    // Nothing on this device it could be linked to: only the transfer rows are offered.
    db => db.run("update space_roles set role = 'viewer' where tenant_id = 1 and space_id not in (select space_id from links where tenant_id = 1 and task_id = 3)"));
    fireEvent.click(await screen.findByTestId('task-detail-boards-row-add'));
    const acme = await screen.findByRole('button', { name: /Acme roadmap/ });
    // A transfer takes every sub-task: with no board here to link, the question is not asked.
    expect(screen.queryByText('Include sub-tasks')).toBeNull();
    fireEvent.click(acme);
    expect(posted()).toEqual([]);
    fireEvent.click(await screen.findByRole('button', { name: 'Move to workspace' }));
    await waitFor(() => expect(posted()).toEqual([['/api/v1/tasks/3/transfer', { space_id: 77 }]]));
  });

  it('closes only the drawer the transfer was confirmed in — not the one opened while it was answering', async () => {
    const late = held();
    const { posted } = await world(true, request => (request.method === 'GET'
      ? { spaces: [], transfer_spaces: [{ id: 77, name: 'Acme roadmap', workspace: 'Acme', workspace_id: 9, teams: [] }] }
      : late.answer));
    fireEvent.click(await screen.findByTestId('task-detail-boards-row-add'));
    fireEvent.click(await screen.findByRole('button', { name: /Acme roadmap/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Move to workspace' }));
    await waitFor(() => expect(posted()).toHaveLength(1));
    await openBeside('Gala twelve');
    await waitFor(() => expect(drawerTitle()).toBe('Gala twelve'));
    late.release({});
    await waitFor(() => expect(flash).toHaveBeenCalledWith(expect.stringContaining('Acme roadmap'), 'success'));
    expect(screen.getByTestId('task-detail')).toBeTruthy();
    expect(drawerTitle()).toBe('Gala twelve');
  });

  it('draws only the latest Add to board ask\'s transfer rows', async () => {
    const first = held();
    let asks = 0;
    await world(true, request => {
      // The drawer's own detail read (desktop 2e) is not Add to board's ask.
      if (request.method !== 'GET' || !request.path.endsWith('/space-options')) return {};
      asks += 1;
      return asks === 1 ? first.answer : { spaces: [], transfer_spaces: [{ id: 78, name: 'Fresh board', workspace: 'Acme', workspace_id: 9, teams: [] }] };
    });
    const add = await screen.findByTestId('task-detail-boards-row-add');
    fireEvent.click(add);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.click(add);
    await waitFor(() => expect(asks).toBe(2));
    if (!screen.queryByRole('button', { name: /Fresh board/ })) fireEvent.click(add);
    await screen.findByRole('button', { name: /Fresh board/ });
    first.release({ spaces: [], transfer_spaces: [{ id: 79, name: 'Stale board', workspace: 'Acme', workspace_id: 9, teams: [] }] });
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.queryByRole('button', { name: /Stale board/ })).toBeNull();
  });

  it('opens My Tasks\' row menu on a sub-task\'s ⋯: its follow-up goes through the port and says so, with the way in', async () => {
    let made = 0;
    const { posted, db } = await world(true, () => ({ task_id: made }));
    const other = (await db.get<{ id: number; title: string }>('select id, title from tasks where tenant_id = 1 and id not in (3, 8) order by id limit 1'))!;
    made = other.id;
    const dots = document.querySelector<HTMLElement>('[data-row-menu-for="8"]');
    expect(dots).not.toBeNull();
    fireEvent.click(dots!);
    const menu = await screen.findByTestId('task-detail-subtask-menu-panel');
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Create follow-up task' }));
    await waitFor(() => expect(posted()).toEqual([['/api/v1/tasks/8/follow-up', {}]]));
    await waitFor(() => expect(flash).toHaveBeenCalledWith('Follow-up created.', 'success', expect.objectContaining({ label: 'Open it' })));
    const link = vi.mocked(flash).mock.calls.find(call => call[0] === 'Follow-up created.')![2]!;
    link.onPress();
    await waitFor(() => expect(drawerTitle()).toBe(other.title));
  });
});

describe('My Tasks\' row menu, to note', () => {
  it('says the task is a note now, and opens the note', async () => {
    const db = await rowMenuWorld();
    await db.run("insert into notes (tenant_id, id, space_id, title, body) select tenant_id, 7, space_id, 'Made from a task', null from tasks where tenant_id = 1 and id = ?", [PARENT]);
    const transport = vi.fn(async (_request: WireRequest) => ({ status: 200, headers: {}, body: { success: true, note_id: 7, url: '/x' } }));
    render(<DesktopWork db={db} today={MENU_TODAY} online revision={0} transport={transport} />);
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    fireEvent.contextMenu(await screen.findByTestId(`mine-row-row-${PARENT}`), { clientX: 40, clientY: 20 });
    fireEvent.click(await screen.findByLabelText('Convert to'));
    fireEvent.click(within(await screen.findByRole('menu', { name: 'Convert to' })).getByLabelText('Note'));
    fireEvent.click(await screen.findByText('Turn into a note'));
    await waitFor(() => expect(flash).toHaveBeenCalledWith('It is a note now.', 'success'));
    expect(await screen.findByDisplayValue('Made from a task')).toBeTruthy();
    await db.close();
  });
});

describe('the drawer ⋯, offline', () => {
  it('says each online verb needs a connection and sends nothing', async () => {
    const { transport } = await world(false);
    more();
    fireEvent.click(await screen.findByTestId('task-detail-more-act-duplicate'));
    expect(flash).toHaveBeenLastCalledWith('Needs a connection', 'danger');
    more();
    fireEvent.click(await screen.findByTestId('task-detail-more-convert-toggle'));
    fireEvent.click(await screen.findByRole('button', { name: /Subtask/ }));
    expect(flash).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('task-add-picker')).toBeNull();

    // The sub-task row's menu greys its online rows, saying why.
    fireEvent.click(document.querySelector<HTMLElement>('[data-row-menu-for="8"]')!);
    const menu = await screen.findByTestId('task-detail-subtask-menu-panel');
    const duplicate = within(menu).getByRole('menuitem', { name: 'Duplicate task' });
    expect(duplicate.getAttribute('aria-disabled')).toBe('true');
    expect(within(menu).getAllByText('Needs a connection').length).toBeGreaterThan(0);
    fireEvent.click(duplicate);
    expect(transport).not.toHaveBeenCalled();
  });
});
