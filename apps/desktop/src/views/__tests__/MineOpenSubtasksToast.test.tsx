/**
 * The tick and the "still open" toast (dev-docs/2026-09-26-subtask-tick-and-
 * open-children-toast.md), driven through the real `DesktopWork` — real
 * `rowPort`, real db, so `openChildren`'s SQL runs for real. `FlashHost` is
 * mocked because its visual box is `Shell.tsx`'s, never `DesktopWork`'s own
 * (`Mine.test.tsx`'s bare render carries no `<FlashHost/>` either).
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DesktopWork } from '../../screens/DesktopWork';
import { freshDb } from '@piju/core/store/node';
import { applyPull, rememberMe, rememberPeople, rememberWorkspaces } from '@piju/core/store/store';
import type { Applicable } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import type { LinkRow, SpaceRow, TaskRow } from '@piju/core/wire/types';
import { entries } from '@piju/core/store/queue';
import { findGroup, taskRow } from './mineListDom';
import { listFirst } from './fixture';

vi.mock('../../chrome/FlashHost', async (original) => ({ ...(await original<typeof import('../../chrome/FlashHost')>()), flash: vi.fn() }));
import { flash } from '../../chrome/FlashHost';

const TODAY = '2026-09-05';
const WS = 1;
const ME = 501;
const BOARD = 11;

const space = (over: Partial<SpaceRow> & { id: number; name: string }): SpaceRow => ({
  color: null, icon: null, icon_emoji: null, icon_url: null, visibility: 'private', archived_at: null, updated_at: null, ...over,
});
const task = (over: Partial<TaskRow> & { id: number; space_id: number; title: string }): TaskRow => ({
  parent_task_id: null, description: null, client_token: null, type: 'task', assigned_to: ME, start_date: null,
  due_date: null, due_time: null, duration_minutes: null, priority: 'medium', completed_at: null,
  updated_at: '2026-09-01T09:00:00+00:00', ...over,
});
const link = (over: Partial<LinkRow> & { task_id: number; space_id: number }): LinkRow => ({
  section_id: null, rank: 'a', is_home: true, is_listed: true, ...over,
});
const page = (over: Partial<Applicable>): Applicable => ({
  cursor: 'c1', reset: true, spaces: [], sections: [], tasks: [], links: [], labels: [], tombstones: { space: [], section: [], task: [] }, ...over,
});

/** One parent with two open children (4/5) and a done child (6) that must never count. */
async function worldWithSubtasks(): Promise<Db> {
  const db = await freshDb();
  await listFirst(db);
  await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }]);
  await rememberMe(db, { id: ME, name: 'Reader', initials: 'R' });
  await rememberPeople(db, WS, [{ id: ME, name: 'Reader', initials: 'R' }]);
  await applyPull(db, WS, page({
    personalSpaceId: BOARD,
    spaces: [space({ id: BOARD, name: 'My board' })],
    tasks: [
      task({ id: 1, space_id: BOARD, title: 'Solo task' }),
      task({ id: 4, space_id: BOARD, title: 'Plan the menu' }),
      task({ id: 5, space_id: BOARD, title: 'Starters', parent_task_id: 4 }),
      task({ id: 6, space_id: BOARD, title: 'Mains', parent_task_id: 4 }),
      task({ id: 7, space_id: BOARD, title: 'Dessert', parent_task_id: 4, completed_at: `${TODAY}T08:00:00+00:00` }),
    ],
    links: [
      link({ task_id: 1, space_id: BOARD }), link({ task_id: 4, space_id: BOARD }), link({ task_id: 5, space_id: BOARD }),
      link({ task_id: 6, space_id: BOARD }), link({ task_id: 7, space_id: BOARD }),
    ],
  }));
  return db;
}

const opened: Db[] = [];
afterEach(async () => { cleanup(); vi.mocked(flash).mockClear(); await Promise.all(opened.splice(0).map(db => db.close())); });

function appBar(): void {
  if (document.getElementById('app-bar-page')) return;
  document.body.insertAdjacentHTML('beforeend', '<span id="app-bar-page" data-app-bar-page></span><div id="app-bar-page-actions" data-app-bar-page-actions></div>');
}

async function openMine(db: Db) {
  appBar();
  render(<DesktopWork db={db} today={TODAY} online={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
  await findGroup('No section');
}

describe('the sub-task tick and its "still open" toast', () => {
  it('draws the tick on the row with two open children, and none on the row with none', async () => {
    const db = await worldWithSubtasks();
    opened.push(db);
    await openMine(db);

    expect(screen.getByTestId('mine-row-checkbox-4').getAttribute('aria-label')).toContain('2 open sub-tasks');
    expect(screen.getByTestId('mine-row-checkbox-1').getAttribute('aria-label')).not.toContain('open sub-task');
  });

  it('a single tick on the open-children row offers "Complete them", once, with the open count', async () => {
    const db = await worldWithSubtasks();
    opened.push(db);
    await openMine(db);

    fireEvent.click(screen.getByTestId('mine-row-checkbox-4'));
    await waitFor(async () => expect((await entries(db)).some(one => one.type === 'task.complete' && (one.args as { task_id: number }).task_id === 4)).toBe(true));
    await waitFor(() => expect(flash).toHaveBeenCalledTimes(1));
    expect(flash).toHaveBeenCalledWith('2 sub-tasks still open', 'primary', undefined, expect.objectContaining({ label: 'Complete them' }));
  });

  it('completing the row with no open children raises no toast', async () => {
    const db = await worldWithSubtasks();
    opened.push(db);
    await openMine(db);

    fireEvent.click(screen.getByTestId('mine-row-checkbox-1'));
    await waitFor(async () => expect((await entries(db)).some(one => one.type === 'task.complete')).toBe(true));
    expect(flash).not.toHaveBeenCalled();
  });

  it('"Complete them" writes one task.complete per open, non-trashed child — never the already-completed one', async () => {
    const db = await worldWithSubtasks();
    opened.push(db);
    await openMine(db);

    fireEvent.click(screen.getByTestId('mine-row-checkbox-4'));
    await waitFor(() => expect(flash).toHaveBeenCalledTimes(1));
    const action = vi.mocked(flash).mock.calls[0][3] as { onPress(): void };
    action.onPress();

    await waitFor(async () => {
      const types = (await entries(db)).filter(one => one.type === 'task.complete').map(one => (one.args as { task_id: number }).task_id);
      expect(types.sort()).toEqual([4, 5, 6]);
    });
  });
});
