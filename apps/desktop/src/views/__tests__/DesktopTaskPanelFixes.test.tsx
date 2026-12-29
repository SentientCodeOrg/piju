import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { entries } from '@piju/core/store/queue';
import { GALA, MARTA, ME } from '@piju/core/view/__tests__/world';
import { openUrl } from '@tauri-apps/plugin-opener';
import { flash } from '../../chrome/FlashHost';
import { createTaskActions, Refused } from '../../actions/commands';
import { DesktopWork } from '../../screens/DesktopWork';
import { readLocal } from '../../screens/localProjection';
import { workLabels } from '../../screens/workLabels';
import { DesktopTaskPanel, drawerWords } from '../DesktopTaskPanel';
import { richBox, richValue, typeRich } from '../../rich/__tests__/richTest';
import { drawerDb as localDb, openHomeTask, ownEverything, TODAY } from './fixture';

vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(() => Promise.resolve()), openPath: vi.fn(() => Promise.resolve()) }));
vi.mock('../../chrome/FlashHost', async (original) => ({ ...(await original<typeof import('../../chrome/FlashHost')>()), flash: vi.fn() }));
beforeEach(() => { vi.mocked(flash).mockClear(); vi.mocked(openUrl).mockClear(); });

const RETAINED = { retainCompletedSince: '2026-01-01', calendarFrom: '2026-01-01', calendarTo: '2027-01-01' };
type Db = Awaited<ReturnType<typeof localDb>>;

async function roles(db: Db, role: string, spaces?: Record<number, string>) {
  await db.run('insert into space_roles (tenant_id, space_id, role) select tenant_id, id, ? from spaces', [role]);
  for (const [space, one] of Object.entries(spaces ?? {})) await db.run('update space_roles set role = ? where tenant_id = 1 and space_id = ?', [one, Number(space)]);
}

async function projection(db: Db, taskId: number) {
  const task = await readLocal(db, { kind: 'task', tenantId: GALA, taskId }, TODAY, RETAINED);
  if (task.kind !== 'task' || !task.data || !task.panel) throw new Error('missing task');
  return task;
}

async function open(db: Db, title: string, online = false) {
  const view = render(<DesktopWork db={db} today={TODAY} online={online} revision={0} />);
  await openHomeTask(title);
  await screen.findByTestId('task-detail');
  return view;
}

const drawer = () => within(screen.getByTestId('task-detail'));

describe('1. the dependency picker is the server\'s list', () => {
  it('offers the home board only, done ones too, never a ring or a present blocker, in board order with the section', async () => {
    const db = await localDb();
    // 1 already waits on Gala twelve (a ring); 2 already blocks it.
    await db.run('insert into dependencies (tenant_id, blocker_task_id, blocked_task_id, blocker_open) values (1, 12, 1, 1), (1, 2, 12, 1)');
    // A task on another board only, and 600 more on the home board: no cut.
    await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) values (1, 40, 12, 'On the programme', 'task', 'medium')");
    await db.run("insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (1, 40, 12, null, 'a', 1, 1)");
    for (let id = 1000; id < 1600; id += 1) {
      await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) values (1, ?, 10, ?, 'task', 'medium')", [id, `Bulk ${id}`]);
      await db.run("insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (1, ?, 10, 101, ?, 1, 1)", [id, `z${id}`]);
    }
    const { panel } = await projection(db, 12);
    const offered = panel!.blockers.filter(one => one.id < 1000).map(one => [one.id, one.section, one.open]);
    expect(offered).toEqual([[3, 'To do', true], [7, 'To do', true], [4, 'Doing', true], [5, 'Done', false], [6, '', true]]);
    expect(panel!.blockers.filter(one => one.id >= 1000)).toHaveLength(600);
    // Doing's section rank sits between To do and Done — the bulk rows follow task 4.
    expect(panel!.blockers.findIndex(one => one.id === 1000)).toBeGreaterThan(panel!.blockers.findIndex(one => one.id === 4));
  });

  it('draws the section as each option\'s hint', async () => {
    const db = await localDb();
    await ownEverything(db);
    await open(db, 'Gala twelve');
    fireEvent.click(screen.getByTestId('task-detail-dependencies-list-blocked_by-add'));
    expect(await screen.findByRole('button', { name: /^Confirm the AV hire.*Done/ })).toBeTruthy();
  });

  it('refuses a dependency the server would refuse at admission, and queues nothing', async () => {
    const db = await localDb();
    const actions = createTaskActions({ db, locked: () => false, today: TODAY });
    await db.run('insert into dependencies (tenant_id, blocker_task_id, blocked_task_id, blocker_open) values (1, 12, 7, 1)');
    await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) values (1, 40, 12, 'On the programme', 'task', 'medium')");
    await db.run("insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (1, 40, 12, null, 'a', 1, 1)");

    await expect(actions.execute({ tenantId: 1, taskId: 12, type: 'task.depend', blockerId: 7, on: true })).rejects.toBeInstanceOf(Refused);
    await expect(actions.execute({ tenantId: 1, taskId: 12, type: 'task.depend', blockerId: 40, on: true })).rejects.toThrow('same space');
    await expect(actions.execute({ tenantId: 1, taskId: 12, type: 'task.depend', blockerId: 12, on: true })).rejects.toThrow('itself');
    expect(await entries(db, 1)).toEqual([]);
    await actions.execute({ tenantId: 1, taskId: 12, type: 'task.depend', blockerId: 3, on: true });
    expect((await entries(db, 1)).map(entry => entry.type)).toEqual(['task.depend']);
  });
});

describe('2. a board removal the server asked about', () => {
  async function asked(db: Db) {
    await db.run(
      `insert into dead (tenant_id, seq, type, args, target_task_id, reason, code, http_status, detail, at)
       values (1, 1, 'task.unlink_space', '{"task_id":3,"space_id":12}', 3, 'refused', 'needs_confirm', 409, ?, 0)`,
      [JSON.stringify({ space_id: 12, assignees_at_risk: [{ id: MARTA, name: 'Marta Rossi' }] })]
    );
  }

  it('asks in the web\'s words and sends it again knowingly', async () => {
    const db = await localDb();
    await asked(db);
    await open(db, 'Book the hall for the rehearsal');
    expect(await screen.findByText('Marta Rossi will no longer be able to see this task.')).toBeTruthy();
    fireEvent.click(within(screen.getByTestId('desktop-delete-host')).getByRole('button', { name: 'Remove from this space' }));
    await waitFor(async () => expect((await entries(db, 1)).at(-1)).toMatchObject({ type: 'task.unlink_space', args: { task_id: 3, space_id: 12, confirm: true } }));
    expect(await db.all('select id from dead')).toEqual([]);
    await waitFor(() => expect(screen.queryByText('Marta Rossi will no longer be able to see this task.')).toBeNull());
  });

  it('drops the question on cancel, and sends nothing', async () => {
    const db = await localDb();
    await asked(db);
    await open(db, 'Book the hall for the rehearsal');
    await screen.findByText('Marta Rossi will no longer be able to see this task.');
    fireEvent.click(within(screen.getByTestId('desktop-delete-host')).getAllByRole('button', { name: workLabels().cancel })[0]);
    await waitFor(async () => expect(await db.all('select id from dead')).toEqual([]));
    expect(await entries(db, 1)).toEqual([]);
  });
});

describe('3. completion is the web\'s viewer_can_complete', () => {
  it('offers Mark complete to a commenter only on work assigned to them, and so the sub-task ticks', async () => {
    const db = await localDb();
    await roles(db, 'commenter');
    await db.run('update tasks set assigned_to = null where tenant_id = 1 and id = 3');
    const { data, panel } = await projection(db, 3);
    render(<DesktopTaskPanel data={data} panel={panel} today={TODAY} labels={workLabels()} onOpenTask={() => {}}
      onCommand={() => Promise.resolve(true)} onDraftChange={() => {}} />);
    expect(drawer().queryByRole('button', { name: 'Mark complete' })).toBeNull();
    expect(screen.getByTestId('task-detail-subtasks-list-8-complete').getAttribute('aria-disabled')).toBe('true');
  });

  it('offers it on a task assigned to the reader', async () => {
    const db = await localDb();
    await roles(db, 'commenter');
    const { data, panel } = await projection(db, 6);
    expect(data!.card.assignedTo).toBe(ME);
    render(<DesktopTaskPanel data={data} panel={panel} today={TODAY} labels={workLabels()} onOpenTask={() => {}}
      onCommand={() => Promise.resolve(true)} onDraftChange={() => {}} />);
    expect(await drawer().findByRole('button', { name: 'Mark complete' })).toBeTruthy();
  });
});

describe('4. a board chip edits by its own board\'s role', () => {
  it('draws the section picker on the board the reader edits and not on the one they only view', async () => {
    const db = await localDb();
    await db.run("insert into sections (tenant_id, id, space_id, name, rank, is_done_section) values (1, 120, 12, 'Acts', 'a', 0)");
    await roles(db, 'owner', { 12: 'viewer' });
    await open(db, 'Book the hall for the rehearsal');
    // The picker's own trigger on the board they edit; plain words on the one they view.
    expect(screen.getByTestId('task-detail-boards-row-10-section-open')).toBeTruthy();
    expect(screen.queryByTestId('task-detail-boards-row-12-section-open')).toBeNull();
    expect(screen.getByTestId('task-detail-boards-row-12-section').textContent).toBe('No section');
  });
});

describe('5. nested sub-task counts', () => {
  it('counts a sub-task\'s own sub-tasks', async () => {
    const db = await localDb();
    await db.run("insert into tasks (tenant_id, id, space_id, parent_task_id, title, type, priority) values (1, 41, 10, 8, 'Find the tuner', 'task', 'medium')");
    await open(db, 'Book the hall for the rehearsal');
    expect(within(screen.getByTestId('task-detail-subtasks-list-8-nested')).getByText('1')).toBeTruthy();
  });
});

describe('6/7. the title box', () => {
  it('grows to its contents, as the web\'s', async () => {
    const tall = vi.spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get').mockReturnValue(58);
    try {
      const db = await localDb();
      await open(db, 'Gala twelve');
      await waitFor(() => expect((screen.getByRole('textbox', { name: 'Title' }) as HTMLTextAreaElement).style.height).toBe('58px'));
    } finally {
      tall.mockRestore();
    }
  });

  it('saves a typed title when the drawer goes away before a blur', async () => {
    const db = await localDb();
    const { data, panel } = await projection(db, 12);
    const onCommand = vi.fn(() => Promise.resolve(true));
    const view = render(<DesktopTaskPanel data={data} panel={panel} today={TODAY} labels={workLabels()} onOpenTask={() => {}}
      onCommand={onCommand} onDraftChange={() => {}} draft={{ title: 'Gala twelve, renamed' }} />);
    view.unmount();
    expect(onCommand).toHaveBeenCalledWith(expect.objectContaining({ type: 'task.update', taskId: 12, edits: { title: 'Gala twelve, renamed' } }));
  });
});

describe('8. the reaction grid', () => {
  it('re-reads the editor\'s faces once it has loaded', async () => {
    const db = await localDb();
    await db.run(
      `insert into comments (tenant_id, id, task_id, user_id, body, created_at, edited_at, reactions)
       values (1, 900, 3, ?, 'Hers.', '2026-09-05T08:00:00+00:00', null, '[]')`, [MARTA]);
    const host = window as unknown as { TasksRichEditor?: { EMOJI?: string[] } };
    const was = host.TasksRichEditor;
    delete host.TasksRichEditor;
    try {
      const { data, panel } = await projection(db, 3);
      render(<DesktopTaskPanel data={data} panel={panel} today={TODAY} labels={workLabels()} onOpenTask={() => {}}
        onCommand={() => Promise.resolve(true)} onDraftChange={() => {}} />);
      // What the module publishes as it evaluates, arriving after the first render.
      host.TasksRichEditor = { ...was, EMOJI: ['🎈'] };
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
      fireEvent.click(screen.getByTestId('task-detail-history-section-comment-thread-900-add-reaction'));
      expect(await screen.findByTestId('task-detail-history-section-comment-thread-900-reaction-picker-0')).toBeTruthy();
    } finally {
      host.TasksRichEditor = was;
    }
  });
});

describe('9. "Personal task"', () => {
  it('opens My Tasks, as the web goes to /mine', async () => {
    const db = await localDb();
    await db.run('update tasks set space_id = 13 where tenant_id = 1 and id = 7');
    await db.run('update links set space_id = 13 where tenant_id = 1 and task_id = 7');
    const { data, panel } = await projection(db, 7);
    const onOpenMine = vi.fn();
    const onOpenSpace = vi.fn();
    render(<DesktopTaskPanel data={data} panel={panel} today={TODAY} labels={workLabels()} onOpenTask={() => {}} onOpenSpace={onOpenSpace} onOpenMine={onOpenMine} />);
    fireEvent.click(screen.getByText('Personal task'));
    expect(onOpenMine).toHaveBeenCalledTimes(1);
    expect(onOpenSpace).not.toHaveBeenCalled();
  });
});

describe('10. the task read', () => {
  it('reads no people or boards the drawer never draws', async () => {
    const { choices } = await projection(await localDb(), 3);
    expect(choices.people).toEqual([]);
    expect(choices.boards).toEqual([]);
  });
});

describe('B. deleting a comment', () => {
  async function thread(role: string) {
    const db = await localDb();
    await roles(db, role);
    await db.run(
      `insert into comments (tenant_id, id, task_id, user_id, body, created_at, edited_at) values
       (1, 900, 3, ?, 'Hers.', '2026-09-05T08:00:00+00:00', null), (1, 901, 3, ?, 'Mine.', '2026-09-05T09:00:00+00:00', null)`, [MARTA, ME]);
    await open(db, 'Book the hall for the rehearsal');
    await screen.findByText('Hers.');
  }

  it('is the author\'s alone for an editor', async () => {
    await thread('editor');
    expect(drawer().getAllByRole('button', { name: 'Delete' })).toHaveLength(1);
  });

  it('is anybody\'s for a board owner', async () => {
    await thread('owner');
    expect(drawer().getAllByRole('button', { name: 'Delete' })).toHaveLength(2);
  });
});

describe('C. the ⋯ menu\'s links', () => {
  async function menu(online: boolean) {
    const db = await localDb();
    await open(db, 'Gala twelve', online);
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
  }

  it('copies the web\'s link with no server to ask', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await menu(false);
    fireEvent.click(await drawer().findByText('Copy task link'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://web.piju.app/items/12/open'));
    await waitFor(() => expect(flash).toHaveBeenCalledWith('Link copied', 'success'));
  });

  it('says a new tab needs a connection only while offline', async () => {
    vi.mocked(flash).mockClear();
    await menu(false);
    fireEvent.click((await drawer().findAllByText('Open in new tab'))[0]);
    expect(flash).toHaveBeenCalledWith(drawerWords('en').t('mobile_needs_connection'), 'danger');
    expect(openUrl).not.toHaveBeenCalled();
  });

  it('opens the web\'s page in the system browser when online, and Focus in the app', async () => {
    await menu(true);
    fireEvent.click(await drawer().findByText('Open in new window'));
    expect(openUrl).toHaveBeenCalledWith('https://web.piju.app/items/12/open');
    fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
    fireEvent.click(await drawer().findByText('Open in focus'));
    await screen.findByTestId('focus-screen');
    expect(openUrl).not.toHaveBeenCalledWith(expect.stringContaining('/focus'));
  });
});

describe('E. the sub-task composer\'s schedule', () => {
  it('opens the full panel and creates the line with its time', async () => {
    const db = await localDb();
    await open(db, 'Book the hall for the rehearsal');
    fireEvent.click(await screen.findByTestId('task-detail-subtasks-list-composer-date-open'));
    fireEvent.click(await screen.findByRole('button', { name: 'Tonight' }));
    fireEvent.click(await screen.findByRole('button', { name: 'OK' }));
    const composer = screen.getByRole('textbox', { name: 'Add a sub-task…' });
    fireEvent.change(composer, { target: { value: 'Call the venue' } });
    fireEvent.keyDown(composer, { key: 'Enter' });
    await waitFor(async () => expect((await entries(db, 1)).at(-1)).toMatchObject({
      type: 'task.create', args: { title: 'Call the venue', parent_task_id: 3, due_date: TODAY, due_time: '18:00' },
    }));
  });
});

describe('2c. the panel frame\'s words and the open row', () => {
  it('reads "Open as page" and the grip from the generated words', () => {
    expect(drawerWords('it').t('place_page')).toBe('Apri come pagina');
    expect(drawerWords('it').t('break_into_steps')).toBe('Dividi in passi');
    expect(drawerWords('it').t('drawer_resize')).toBe('Trascina per ridimensionare il pannello');
  });

  it('marks the row the panel is showing as the web does', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    const row = (tenant: number, id: number) => document.querySelector<HTMLElement>(`[data-task-row][data-tenant-id="${tenant}"][data-task-id="${id}"]`);
    await waitFor(() => { if (!row(1, 6)) throw new Error('rows not drawn'); });
    fireEvent.keyDown(row(1, 6)!, { key: 'Enter' });
    await screen.findByRole('region', { name: 'Draft the running order' });
    await waitFor(() => expect(row(1, 6)!.classList.contains('is-open')).toBe(true));
    // Studio's twelve, not Gala's: the tenant is part of which row it is.
    fireEvent.keyDown(row(2, 12)!, { key: 'Enter' });
    await screen.findByRole('region', { name: 'Sign off the seating plan' });
    await waitFor(() => expect(row(2, 12)!.classList.contains('is-open')).toBe(true));
    expect(row(1, 6)!.classList.contains('is-open')).toBe(false);
  });
});

describe('2d. the description keeps its words while its own save is in flight', () => {
  it('does not put the stored text back when the reader leaves the box before the save echoes', async () => {
    const db = await localDb();
    await ownEverything(db);
    const task = await projection(db, 3);
    let admit = () => {};
    const onCommand = vi.fn(() => new Promise<boolean>(resolve => { admit = () => resolve(true); }));
    render(<DesktopTaskPanel data={task.data!} panel={task.panel} today={TODAY} attachments={task.attachments} labels={workLabels()} prose={{ people: [], wiki: new Map(), links: async () => [] }}
      onOpenTask={() => {}} onCommand={onCommand} onDraftChange={() => {}} />);
    const box = await richBox('Description');
    box.focus();
    typeRich(box, 'New words');
    // Leaving the box commits: the save is queued, and the store has not answered yet.
    box.blur();
    await waitFor(() => expect(onCommand).toHaveBeenCalledWith(expect.objectContaining({ type: 'task.update', edits: { description: 'New words' } })));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(box.textContent?.trim()).toBe('New words');
    expect(richValue(box)).toBe('New words');
    admit();
  });
});
