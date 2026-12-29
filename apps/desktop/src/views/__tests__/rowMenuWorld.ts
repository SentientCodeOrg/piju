/**
 * Two workspaces for the row menu's tests: the reader's personal board (11), a
 * team board they edit (12, with a two-child task), one they only view (13),
 * and a second workspace whose people must never be offered in the first.
 */
import { freshDb } from '@piju/core/store/node';
import { applyPull, rememberMe, rememberPeople, rememberWorkspaces, type Applicable } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import { listFirst } from './fixture';
import type { LinkRow, SpaceRow, TaskRow } from '@piju/core/wire/types';

export const TODAY = '2026-09-05';
export const WS = 1;
export const OTHER_WS = 2;
export const ME = 501;
export const PERSONAL = 11;
export const TEAM = 12;
export const VIEWED = 13;
/** On the personal board. */
export const SOLO = 1;
/** On the team board, with sub-tasks 3 and 4. */
export const PARENT = 2;
/** An approval on the team board. */
export const APPROVAL = 5;
/** On the board the reader only views. */
export const LOOKED_AT = 6;

const space = (over: Partial<SpaceRow> & { id: number; name: string }): SpaceRow => ({
  color: null, icon: null, icon_emoji: null, icon_url: null, visibility: 'private', archived_at: null, updated_at: null, ...over,
});
const task = (over: Partial<TaskRow> & { id: number; space_id: number; title: string }): TaskRow => ({
  parent_task_id: null, description: null, client_token: null, type: 'task', assigned_to: ME, start_date: null, due_date: null,
  due_time: null, duration_minutes: null, priority: 'medium', completed_at: null,
  updated_at: '2026-09-01T09:00:00+00:00', ...over,
});
const link = (task_id: number, space_id: number, rank: string): LinkRow => ({ task_id, space_id, section_id: null, rank, is_home: true, is_listed: true });
const page = (over: Partial<Applicable>): Applicable => ({
  cursor: 'c1', reset: true, spaces: [], sections: [], tasks: [], links: [], labels: [], tombstones: { space: [], section: [], task: [] }, ...over,
});

export async function rowMenuWorld(): Promise<Db> {
  const db = await freshDb();
  await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }, { id: OTHER_WS, name: 'Studio', is_default: false }]);
  await rememberMe(db, { id: ME, name: 'Reader', initials: 'R' });
  await rememberPeople(db, WS, [{ id: ME, name: 'Reader', initials: 'R' }, { id: 502, name: 'Ada', initials: 'A' }]);
  await rememberPeople(db, OTHER_WS, [{ id: 503, name: 'Bob', initials: 'B' }]);
  await applyPull(db, WS, page({
    personalSpaceId: PERSONAL,
    spaces: [space({ id: PERSONAL, name: 'My board' }), space({ id: TEAM, name: 'Programme' }), space({ id: VIEWED, name: 'Minutes' })],
    spaceRoles: [{ space_id: PERSONAL, role: 'owner' }, { space_id: TEAM, role: 'editor' }, { space_id: VIEWED, role: 'viewer' }],
    tasks: [
      task({ id: SOLO, space_id: PERSONAL, title: 'Ship the thing' }),
      task({ id: PARENT, space_id: TEAM, title: 'Plan the menu' }),
      task({ id: 3, space_id: TEAM, title: 'Starters', parent_task_id: PARENT, assigned_to: null }),
      task({ id: 4, space_id: TEAM, title: 'Mains', parent_task_id: PARENT, assigned_to: null }),
      task({ id: APPROVAL, space_id: TEAM, title: 'Sign off the budget', type: 'approval' }),
      task({ id: LOOKED_AT, space_id: VIEWED, title: 'Read the minutes' }),
    ],
    links: [link(SOLO, PERSONAL, 'a'), link(PARENT, TEAM, 'b'), link(3, TEAM, 'c'), link(4, TEAM, 'd'), link(APPROVAL, TEAM, 'e'), link(LOOKED_AT, VIEWED, 'f')],
  }));
  await listFirst(db);
  return db;
}
