import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DesktopWork } from '../../screens/DesktopWork';
import { freshDb } from '@piju/core/store/node';
import { applyPull, rememberMe, rememberWorkspaces } from '@piju/core/store/store';
import type { Applicable } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import type { LinkRow, SpaceRow, TaskRow } from '@piju/core/wire/types';
import { entries } from '@piju/core/store/queue';
import { findGroup } from './mineListDom';
import { listFirst } from './fixture';

/** The list's own `+ Add task` composer — the web's `useMineComposer` under a local `task.create`. */
const TODAY = '2026-09-05';
const BOARD = 11;

const space = (id: number, name: string): SpaceRow => ({
  id, name, color: null, icon: null, icon_emoji: null, icon_url: null, visibility: 'private', archived_at: null, updated_at: null,
});
const task = (id: number, spaceId: number, title: string): TaskRow => ({
  id, space_id: spaceId, title, parent_task_id: null, description: null, client_token: null, type: 'task',
  assigned_to: null, start_date: null, due_date: null, due_time: null, duration_minutes: null,
  priority: 'medium', completed_at: null, updated_at: '2026-09-01T09:00:00+00:00',
});
const link = (taskId: number, spaceId: number): LinkRow => ({
  task_id: taskId, space_id: spaceId, section_id: null, rank: 'a', is_home: true, is_listed: true,
});
const page = (over: Partial<Applicable>): Applicable => ({
  cursor: 'c1', reset: true, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] }, ...over,
});

async function composeDb(): Promise<Db> {
  const db = await freshDb();
  await listFirst(db);
  await rememberWorkspaces(db, [{ id: 1, name: 'Gala', is_default: true }, { id: 2, name: 'Studio', is_default: false }]);
  await rememberMe(db, { id: 501, name: 'Reader', initials: 'R' });
  await applyPull(db, 1, page({ personalSpaceId: BOARD, spaces: [space(BOARD, 'My board')], tasks: [task(1, BOARD, 'Alpha')], links: [link(1, BOARD)] }));
  // A second workspace still marking a board of its own as the reader's — its
  // unsectioned bucket draws, but a create from it would land on board 11.
  await applyPull(db, 2, page({ personalSpaceId: 30, spaces: [space(30, 'Old board')], tasks: [task(40, 30, 'Studio own')], links: [link(40, 30)] }));
  return db;
}

const opened: Db[] = [];
afterEach(async () => {
  cleanup();
  await Promise.all(opened.splice(0).map(db => db.close()));
});

async function openMine(): Promise<Db> {
  const db = await composeDb();
  opened.push(db);
  render(<DesktopWork db={db} today={TODAY} online={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
  await findGroup('No section');
  await screen.findByDisplayValue('Studio own');
  return db;
}

describe('the My Tasks list composer', () => {
  it('stores the title as typed — the web\'s list composer reads no dates out of it', async () => {
    const db = await openMine();

    fireEvent.click(screen.getByTestId('mine-list-add-task-nosection:1-button'));
    const box = await screen.findByPlaceholderText('New task');
    fireEvent.change(box, { target: { value: 'Call mom tomorrow' } });
    fireEvent.keyDown(box, { key: 'Enter' });

    await waitFor(async () => {
      const queued = (await entries(db)).find(entry => entry.type === 'task.create');
      expect(queued?.args).toMatchObject({ space_id: BOARD, title: 'Call mom tomorrow' });
      expect(queued?.args).not.toHaveProperty('due_date');
    });
    await waitFor(() => expect((screen.getByPlaceholderText('New task') as HTMLInputElement).value).toBe(''));
  });

  it('closes on a blank Enter and queues nothing — the web\'s isMineComposerSubmittable', async () => {
    const db = await openMine();

    fireEvent.click(screen.getByTestId('mine-list-add-task-nosection:1-button'));
    const box = await screen.findByPlaceholderText('New task');
    fireEvent.change(box, { target: { value: '   ' } });
    fireEvent.keyDown(box, { key: 'Enter' });

    await waitFor(() => expect(screen.queryByPlaceholderText('New task')).toBeNull());
    expect((await entries(db)).some(entry => entry.type === 'task.create')).toBe(false);
  });

  it('offers no add row under another workspace\'s group, where the task would land on a different board', async () => {
    await openMine();

    expect(screen.getByTestId('mine-list-add-task-nosection:1-button')).toBeTruthy();
    expect(screen.queryByTestId('mine-list-add-task-nosection:2-button')).toBeNull();
  });
});
