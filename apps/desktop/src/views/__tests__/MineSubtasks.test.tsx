import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DesktopWork, MINE_TOOLBAR_KEY } from '../../screens/DesktopWork';
import { freshDb } from '@piju/core/store/node';
import { applyPull, rememberMe, rememberPeople, rememberWorkspaces, writeMark } from '@piju/core/store/store';
import type { Applicable } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import { entries } from '@piju/core/store/queue';
import { adopt } from '@piju/core/store/apply';
import { createTask } from '@piju/core/actions/write';
import type { LinkRow, SpaceRow, TaskRow } from '@piju/core/wire/types';
import { findGroup, rowTitles } from './mineListDom';
import { listFirst } from './fixture';

/**
 * B3 — sub-tasks on the desktop's My Tasks, as the web list draws them
 * (`ListHost.tsx`'s `buildRow()`/`buildChild()`, `MyTasksController`'s tree):
 * direct children under their drawn parent, a child that is also the
 * reader's drawn once, the filtered sub-count, a promoted row's parent chip,
 * a fold `DesktopWork` keeps, and a child's own ○, ⋯ and cells.
 */
const TODAY = '2026-09-05';
const WS = 1;
const ME = 501;
const BOARD = 11;
const TEAM = 12;

const space = (over: Partial<SpaceRow> & { id: number; name: string }): SpaceRow => ({
  color: null, icon: null, icon_emoji: null, icon_url: null, visibility: 'team', archived_at: null, updated_at: null, ...over,
});
const task = (over: Partial<TaskRow> & { id: number; space_id: number; title: string }): TaskRow => ({
  parent_task_id: null, description: null, client_token: null, type: 'task', assigned_to: null, start_date: null,
  due_date: TODAY, due_time: null, duration_minutes: null, priority: 'medium',
  completed_at: null, updated_at: '2026-09-01T09:00:00+00:00', ...over,
});
const link = (over: Partial<LinkRow> & { task_id: number; space_id: number }): LinkRow => ({
  section_id: null, rank: 'a', is_home: true, is_listed: true, ...over,
});
const page = (over: Partial<Applicable>): Applicable => ({
  cursor: 'c1', reset: true, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] }, ...over,
});

/**
 * | task | where                                   | drawn as                      |
 * |------|-----------------------------------------|-------------------------------|
 * | 1    | the reader's own board                  | a row, three children         |
 * | 5    | child of 1                              | a child, one of its own       |
 * | 6    | child of 1, done                        | a child                       |
 * | 7    | child of 1, assigned to the reader      | a child ONLY, never a row     |
 * | 8    | child of 5                              | counted on 5, never drawn     |
 * | 2    | team board, assigned, child of 3        | a row, promoted from 3        |
 * | 3    | team board, nobody's                    | nothing but 2's chip          |
 */
async function world(): Promise<Db> {
  const db = await freshDb();
  await listFirst(db);
  await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }]);
  await rememberMe(db, { id: ME, name: 'Reader', initials: 'R' });
  await rememberPeople(db, WS, [{ id: ME, name: 'Reader', initials: 'R' }]);
  await applyPull(db, WS, page({
    personalSpaceId: BOARD,
    spaces: [space({ id: BOARD, name: 'My board', visibility: 'private' }), space({ id: TEAM, name: 'Team' })],
    spaceRoles: [{ space_id: BOARD, role: 'owner' }, { space_id: TEAM, role: 'editor' }],
    tasks: [
      task({ id: 1, space_id: BOARD, title: 'Parent' }),
      task({ id: 5, space_id: BOARD, title: 'Kid one', parent_task_id: 1 }),
      task({ id: 6, space_id: BOARD, title: 'Kid two', parent_task_id: 1, completed_at: `${TODAY}T08:00:00+00:00` }),
      task({ id: 7, space_id: BOARD, title: 'Kid mine', parent_task_id: 1, assigned_to: ME }),
      task({ id: 8, space_id: BOARD, title: 'Grandkid', parent_task_id: 5 }),
      task({ id: 2, space_id: TEAM, title: 'Promoted', parent_task_id: 3, assigned_to: ME }),
      task({ id: 3, space_id: TEAM, title: 'Team parent' }),
    ],
    links: [
      link({ task_id: 1, space_id: BOARD }),
      link({ task_id: 5, space_id: BOARD }), link({ task_id: 6, space_id: BOARD }),
      link({ task_id: 7, space_id: BOARD }), link({ task_id: 8, space_id: BOARD }),
      link({ task_id: 2, space_id: TEAM }), link({ task_id: 3, space_id: TEAM }),
    ],
  }));
  return db;
}

const opened: Db[] = [];
afterEach(async () => { cleanup(); await Promise.all(opened.splice(0).map(db => db.close())); });

/** ⚠️ GROUPED BY DATE, DEADLINE FIRST — a remembered choice (sections and manual order are the default); these tests read the "Today" run. */
async function openMine(db?: Db, profileId?: string): Promise<Db> {
  if (!db) opened.push(db = await world());
  // Done sub-tasks drawn (the list hides them by default since 2026-10-12): these tests count and act on them.
  await writeMark(db, MINE_TOOLBAR_KEY, JSON.stringify({ group: 'date', sorts: [{ key: 'when', direction: 'asc' }], narrow: { hideDone: false } }));
  render(<DesktopWork db={db} profileId={profileId} today={TODAY} online={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
  await findGroup('Today');
  return db;
}

async function queued(db: Db): Promise<[number, string, unknown][]> {
  return (await entries(db)).map(entry => [entry.tenantId, entry.type, entry.args]);
}

const branch = (id: number) => screen.queryByTestId(`mine-row-children-${id}`);
const childTitles = (id: number): string[] =>
  [...branch(id)!.querySelectorAll('[data-testid^="mine-row-child-title-"]')].map(node => (node as HTMLInputElement).value);

async function unfold(id: number): Promise<HTMLElement> {
  fireEvent.click(await screen.findByTestId(`mine-row-twisty-${id}`));
  return waitFor(() => { expect(branch(id)).toBeTruthy(); return branch(id)!; });
}

/** The opened drawer's title — a box when the reader may edit it, a heading when not. */
async function drawerTitle(timeout?: number): Promise<string> {
  const title = await screen.findByTestId('task-detail-title', undefined, timeout === undefined ? undefined : { timeout });
  return title instanceof HTMLTextAreaElement || title instanceof HTMLInputElement ? title.value : title.textContent ?? '';
}

describe('sub-tasks on My tasks', () => {
  it('draws each child under its own parent, once, with the filtered sub-count', async () => {
    await openMine();

    // 7 is the reader's AND its parent is drawn: under the parent only.
    expect(rowTitles().sort()).toEqual(['Parent', 'Promoted']);
    expect(screen.getByTestId('mine-row-subcount-1').textContent).toContain('1/3');
    expect(screen.queryByTestId('mine-row-subcount-2')).toBeNull();
    expect(branch(1)).toBeNull();

    const kids = await unfold(1);
    expect(childTitles(1).sort()).toEqual(['Kid mine', 'Kid one', 'Kid two']);
    for (const id of [5, 6, 7]) expect(within(kids).getByTestId(`mine-row-child-row-${id}`).dataset.childOf).toBe('1');
    // A grandchild is a count on its parent, never a row.
    expect(screen.getByTestId('mine-row-child-nested-5').textContent).toContain('0/1');
    expect(screen.queryByTestId('mine-row-child-row-8')).toBeNull();
    expect(document.querySelector('[data-task-id="8"]')).toBeNull();
  });

  it('names the parent a promoted row came out of', async () => {
    await openMine();

    expect(screen.getByTestId('mine-row-promoted-2').textContent).toContain('Team parent');
    expect(screen.getByTestId('mine-row-promoted-2').getAttribute('data-tip')).toContain('Sub-task of Team parent');
    expect(screen.queryByTestId('mine-row-promoted-1')).toBeNull();
  });

  it('keeps a branch open across a queued write and a trip away from the screen', async () => {
    const db = await openMine();
    await unfold(1);

    const kid = screen.getByTestId('mine-row-child-title-5') as HTMLInputElement;
    fireEvent.change(kid, { target: { value: 'Kid renamed' } });
    fireEvent.blur(kid);
    await waitFor(async () => expect((await queued(db)).at(-1)).toEqual([WS, 'task.update', { task_id: 5, title: 'Kid renamed', base: { title: 'Kid one' } }]));
    expect(screen.queryByTestId('mine-row-child-pending-5')).toBeNull();
    expect(branch(1)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    await waitFor(() => expect(screen.queryByTestId('mine-row-twisty-1')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    await screen.findByTestId('mine-row-twisty-1');
    expect(branch(1)).toBeTruthy();

    fireEvent.click(screen.getByTestId('mine-row-twisty-1'));
    await waitFor(() => expect(branch(1)).toBeNull());
  });

  it('acts on the child: its cells, its ○ and its ⋯', async () => {
    const db = await openMine();
    await unfold(1);

    fireEvent.click(screen.getByTestId('mine-row-child-cell-priority-5-picker-control'));
    fireEvent.click(await screen.findByTestId('mine-row-child-cell-priority-5-picker-option-urgent'));
    await waitFor(async () => expect((await queued(db)).at(-1)).toEqual([WS, 'task.update', { task_id: 5, priority: 'urgent', base: { priority: 'medium' } }]));

    fireEvent.click(await screen.findByTestId('mine-row-child-checkbox-7'));
    await waitFor(async () => expect((await queued(db)).at(-1)?.slice(0, 2)).toEqual([WS, 'task.complete']));
    expect((await queued(db)).at(-1)?.[2]).toMatchObject({ task_id: 7 });

    fireEvent.click(await screen.findByTestId('mine-row-child-menu-6'));
    await waitFor(() => expect(screen.queryByTestId(`mine-row-menu-${WS}:6-panel`)).toBeTruthy());
    expect(screen.queryByTestId(`mine-row-menu-${WS}:1-panel`)).toBeNull();
  });

  it('sweeps an open branch into select-all and a shift-range, so a bulk act reaches the children', async () => {
    const db = await openMine();
    await unfold(1);

    fireEvent.click(await screen.findByTestId('mine-bulk-toggle'));
    // Two ticks — a child has none — but the sweep is every visible row.
    const ticks = () => screen.getAllByRole('checkbox', { name: 'Select this task' });
    expect(ticks()).toHaveLength(2);
    expect(rowTitles()).toEqual(['Parent', 'Promoted']);
    fireEvent.click(ticks()[0]);
    fireEvent.keyDown(window, { key: 'Shift' });
    fireEvent.click(ticks()[1]);
    fireEvent.keyUp(window, { key: 'Shift' });
    expect(screen.getByTestId('mine-bulk-bar-count').textContent).toBe('5 selected');

    fireEvent.click(ticks()[0]);
    fireEvent.click(ticks()[1]);
    const bar = screen.getByTestId('mine-bulk-bar');
    fireEvent.click(within(bar).getByRole('button', { name: 'Select all' }));
    expect(screen.getByTestId('mine-bulk-bar-count').textContent).toBe('5 selected');
    fireEvent.click(within(bar).getByRole('button', { name: 'Mark complete' }));

    await waitFor(async () => {
      const completed = (await queued(db)).filter(([, type]) => type === 'task.complete').map(([, , args]) => (args as { task_id: number }).task_id);
      expect(completed.sort()).toEqual(expect.arrayContaining([1, 2, 5, 7]));
    });
    // Folded, the children leave the sweep again.
    fireEvent.click(await screen.findByTestId('mine-row-twisty-1'));
    await waitFor(() => expect(branch(1)).toBeNull());
    fireEvent.click(within(screen.getByTestId('mine-bulk-bar')).getByRole('button', { name: 'Select all' }));
    expect(screen.getByTestId('mine-bulk-bar-count').textContent).toBe('2 selected');
  });

  it('keeps an offline parent\'s branch open through the sync that gives it its real id', async () => {
    const db = await world();
    const plain = { due_date: TODAY, due_time: null, duration_minutes: null, priority: 'medium' as const };
    const made = await createTask(db, WS, { ...plain, spaceId: BOARD, title: 'Offline parent' });
    const local = made.mintedLocalId as number;
    await createTask(db, WS, { ...plain, spaceId: BOARD, title: 'Offline kid', parentTaskId: local });
    const { rerender } = render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
    opened.push(db);
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    await unfold(local);

    await adopt(db, WS, local, 123);
    rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);
    await screen.findByTestId('mine-row-twisty-123');
    expect(branch(123)).toBeTruthy();
    expect(childTitles(123)).toEqual(['Offline kid']);
  });

  it('keeps open branches per profile across a reload, and never another profile\'s', async () => {
    window.sessionStorage.clear();
    const db = await openMine(undefined, 'account-7');
    await unfold(1);
    cleanup();

    await openMine(db, 'account-7');
    await screen.findByTestId('mine-row-twisty-1');
    expect(branch(1)).toBeTruthy();
    cleanup();

    await openMine(db, 'account-8');
    await screen.findByTestId('mine-row-twisty-1');
    expect(branch(1)).toBeNull();
  });
});

describe('two workspaces, one task id', () => {
  it('opens the task of the row pressed, not its namesake in the other workspace', async () => {
    const STUDIO = 2;
    const db = await freshDb();
  await listFirst(db);
    opened.push(db);
    await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }, { id: STUDIO, name: 'Studio', is_default: false }]);
    await rememberMe(db, { id: ME, name: 'Reader', initials: 'R' });
    for (const [tenant, board, title] of [[WS, 31, 'Gala forty'], [STUDIO, 32, 'Studio forty']] as const) {
      await rememberPeople(db, tenant, [{ id: ME, name: 'Reader', initials: 'R' }]);
      await applyPull(db, tenant, page({
        spaces: [space({ id: board, name: `Board ${tenant}` })], spaceRoles: [{ space_id: board, role: 'editor' }],
        tasks: [task({ id: 40, space_id: board, title, assigned_to: ME })], links: [link({ task_id: 40, space_id: board })],
      }));
    }
    await writeMark(db, MINE_TOOLBAR_KEY, JSON.stringify({ group: 'date', sorts: [{ key: 'when', direction: 'asc' }] }));
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    const openList = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
      await findGroup('Today');
    };
    const rowOf = (title: string) => screen.getByDisplayValue(title).closest<HTMLElement>('[data-task-row]')!;
    // Waited for, not read once: a swap draws the last task until the next one is read.
    const opens = (title: string) => waitFor(async () => expect(await drawerTitle()).toBe(title), { timeout: 5000 });

    await openList();
    rowOf('Studio forty').focus();
    fireEvent.keyDown(rowOf('Studio forty'), { key: 'Enter' });
    await opens('Studio forty');

    await openList();
    fireEvent.click(rowOf('Gala forty').querySelector('[data-mine-task-name-cell]')!);
    await opens('Gala forty');

    await openList();
    fireEvent.click(rowOf('Studio forty').querySelector('[data-mine-task-name-cell]')!);
    await opens('Studio forty');

    // The title itself opens too (owner, 2026-10-12) — after the double-click wait.
    await openList();
    fireEvent.click(screen.getByDisplayValue('Gala forty'), { detail: 1 });
    await opens('Gala forty');

    // A double-click renames instead.
    await openList();
    const title = screen.getByDisplayValue('Studio forty') as HTMLInputElement;
    fireEvent.dblClick(title);
    expect(title.readOnly).toBe(false);
  });
});
