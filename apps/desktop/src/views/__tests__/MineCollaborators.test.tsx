import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DesktopWork, MINE_TOOLBAR_KEY } from '../../screens/DesktopWork';
import { freshDb } from '@piju/core/store/node';
import { applyPull, rememberMe, rememberPeople, rememberWorkspaces, writeMark } from '@piju/core/store/store';
import type { Applicable } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import { entries } from '@piju/core/store/queue';
import type { LinkRow, SectionRow, SpaceRow, TaskRow } from '@piju/core/wire/types';
import { flash } from '../../chrome/FlashHost';
import { findGroup, taskRow } from './mineListDom';
import { listFirst } from './fixture';

vi.mock('../../chrome/FlashHost', async (original) => ({ ...(await original<typeof import('../../chrome/FlashHost')>()), flash: vi.fn() }));

/**
 * B2c — the collaborators cell, wired to the same `task.followers` offline
 * command `commands.ts` gained in 779c8752: a team-board row's own picker
 * (`MineListRow`'s shared component — reused verbatim, never re-drawn here)
 * offers the reader's workspace, excludes the reader (`/mine` never offers
 * yourself) and the task's own collaborators/assignee (the shared row's own
 * filter), queues one `task.followers` per press, and a refusal reverts with
 * one toast exactly as every other B2 cell does. A personal-board-only row
 * gets no picker at all — `canAddCollaborators` is `false` there.
 */
const TODAY = '2026-09-05';
const WS = 1;
const ME = 501;
const ADA = 502;
const BOB = 503;
/** The reader's personal board. */
const BOARD = 11;
/** A team board the reader edits. */
const TEAM = 12;
const DOING = 70;

const space = (over: Partial<SpaceRow> & { id: number; name: string }): SpaceRow => ({
  color: null, icon: null, icon_emoji: null, icon_url: null, visibility: 'team', archived_at: null, updated_at: null, ...over,
});
const section = (over: Partial<SectionRow> & { id: number; name: string }): SectionRow => ({
  space_id: BOARD, rank: 'a', is_done_section: false, updated_at: null, ...over,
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

async function collabDb(): Promise<Db> {
  const db = await freshDb();
  await listFirst(db);
  await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }]);
  await rememberMe(db, { id: ME, name: 'Reader', initials: 'R' });
  await rememberPeople(db, WS, [
    { id: ME, name: 'Reader', initials: 'R' }, { id: ADA, name: 'Ada', initials: 'A' }, { id: BOB, name: 'Bob', initials: 'B' },
  ]);
  await applyPull(db, WS, page({
    personalSpaceId: BOARD,
    spaces: [space({ id: BOARD, name: 'My board', visibility: 'private' }), space({ id: TEAM, name: 'Team' })],
    sections: [section({ id: DOING, name: 'Doing' })],
    spaceRoles: [{ space_id: BOARD, role: 'owner' }, { space_id: TEAM, role: 'editor' }],
    tasks: [
      task({ id: 1, space_id: BOARD, title: 'Home task' }),
      task({ id: 2, space_id: TEAM, title: 'Team task', assigned_to: ME, priority: 'high' }),
    ],
    links: [link({ task_id: 1, space_id: BOARD }), link({ task_id: 2, space_id: TEAM })],
  }));
  return db;
}

const opened: Db[] = [];
beforeEach(() => vi.mocked(flash).mockClear());
afterEach(async () => { cleanup(); await Promise.all(opened.splice(0).map(db => db.close())); });

async function openMine(more?: (db: Db) => Promise<void>): Promise<Db> {
  const db = await collabDb();
  opened.push(db);
  await more?.(db);
  await writeMark(db, MINE_TOOLBAR_KEY, JSON.stringify({ group: 'date', sorts: [{ key: 'when', direction: 'asc' }] }));
  render(<DesktopWork db={db} today={TODAY} online={false} mutationsLocked={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
  await findGroup('Today');
  return db;
}

/** Every queued command, as `[tenant, type, args]`. */
async function queued(db: Db): Promise<[number, string, unknown][]> {
  return (await entries(db)).map(entry => [entry.tenantId, entry.type, entry.args]);
}

describe('the desktop collaborators cell', () => {
  it('offers the team board\'s people, minus the reader, and queues one task.followers on a pick', async () => {
    const db = await openMine();

    fireEvent.click(screen.getByTestId('mine-row-cell-collaborators-2-picker-control'));
    expect(await screen.findByTestId('mine-row-cell-collaborators-2-picker-option-503')).toBeTruthy();
    expect(screen.getByTestId('mine-row-cell-collaborators-2-picker-option-502')).toBeTruthy();
    // Not offered: the reader (`/mine` never offers yourself).
    expect(screen.queryByTestId(`mine-row-cell-collaborators-2-picker-option-${ME}`)).toBeNull();

    fireEvent.click(screen.getByTestId('mine-row-cell-collaborators-2-picker-option-503'));
    await waitFor(async () => expect((await queued(db)).at(-1)).toEqual([WS, 'task.followers', { task_id: 2, admin_id: BOB, on: true }]));

    expect(within(taskRow(2)).queryByText('Waiting to sync')).toBeNull();
    expect(flash).not.toHaveBeenCalled();
  });

  it('draws no add control on a row homed only on the personal board, and shows the info glyph instead', async () => {
    await openMine();

    expect(screen.queryByTestId('mine-row-cell-collaborators-1-picker-control')).toBeNull();
    expect(screen.getByTestId('mine-row-cell-collaborators-1-info')).toBeTruthy();
  });

  it('reverts a refused add and shows one toast, nothing queued', async () => {
    const db = await openMine();
    // Admission refuses a task this device no longer holds.
    await db.run('delete from tasks where tenant_id = ? and id = ?', [WS, 2]);

    fireEvent.click(screen.getByTestId('mine-row-cell-collaborators-2-picker-control'));
    fireEvent.click(await screen.findByTestId('mine-row-cell-collaborators-2-picker-option-503'));

    await waitFor(() => expect(flash).toHaveBeenCalledTimes(1));
    expect(vi.mocked(flash).mock.calls[0][1]).toBe('danger');
    expect(await queued(db)).toEqual([]);
  });
});
