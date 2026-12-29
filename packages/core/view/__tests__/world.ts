/**
 * A store with something in it, for the view tests.
 *
 * ⚠️ TWO WORKSPACES, AND BOTH OF THEM HOLD A TASK 12. Server task ids are per
 * tenant, so the same number naming two different tasks is the ordinary case
 * and not a contrivance — it is what every cross-workspace list has to get
 * right, and what a set of bare ids gets wrong.
 */

import { applyPull, rememberMe, rememberPeople, rememberWorkspaces } from '../../store/store';
import { freshDb } from '../../store/node';
import type { Applicable } from '../../store/store';
import type { Db } from '../../store/db';
import type { TaskRow } from '../../wire/types';

export const TODAY = '2026-09-05';

export const GALA = 1;
export const STUDIO = 2;

/** The reader, and two colleagues. `ME` is in both workspaces; `JO` is in one. */
export const ME = 501;
export const MARTA = 502;
export const JO = 503;

const task = (over: Partial<TaskRow> & { id: number; space_id: number; title: string }): TaskRow => ({
  parent_task_id: null,
  description: null,
  client_token: null,
  type: 'task',
  assigned_to: null,
  start_date: null,
  due_date: null,
  due_time: null,
  duration_minutes: null,
  priority: 'medium',
  completed_at: null,
  updated_at: '2026-09-01T09:00:00+00:00',
  ...over,
});

const page = (over: Partial<Applicable>): Applicable => ({
  cursor: 'c1',
  reset: true,
  // ⚠️ TOLD, AND TOLD "NONE OF THESE". No board in this world is the reader's
  // own, which is a different claim from a server that cannot say — see
  // `view/__tests__/mine.test.ts`, which owns the personal-board cases.
  personalSpaceId: null,
  spaces: [],
  sections: [],
  tasks: [],
  links: [],
  labels: [],
  tombstones: { space: [], section: [], task: [] },
  ...over,
});

export async function world(): Promise<Db> {
  const db = await freshDb();

  await rememberWorkspaces(db, [
    { id: GALA, name: 'Gala', is_default: true },
    { id: STUDIO, name: 'Studio', is_default: false },
  ]);

  await applyPull(db, GALA, page({
    spaces: [
      {
        id: 10, name: 'Gala', color: '#667eea', icon: null, icon_emoji: '🎪',
        icon_url: null, visibility: 'team', archived_at: null, updated_at: null,
      },
      {
        id: 11, name: 'Archive', color: null, icon: null, icon_emoji: null,
        icon_url: null, visibility: 'team', archived_at: '2026-08-01T00:00:00+00:00', updated_at: null,
      },
      {
        id: 12, name: 'Programme', color: null, icon: null, icon_emoji: null,
        icon_url: null, visibility: 'team', archived_at: null, updated_at: null,
      },
    ],
    sections: [
      { id: 100, space_id: 10, name: 'To do', rank: 'a', is_done_section: false, updated_at: null },
      { id: 101, space_id: 10, name: 'Doing', rank: 'b', is_done_section: false, updated_at: null },
      { id: 102, space_id: 10, name: 'Done', rank: 'c', is_done_section: true, updated_at: null },
    ],
    tasks: [
      task({ id: 1, space_id: 10, title: 'Send the caterer the final headcount', due_date: '2026-09-03' }),
      task({
        id: 2, space_id: 10, title: 'Chase the venue about the loading bay',
        due_date: '2026-09-04', assigned_to: MARTA,
      }),
      task({
        id: 3, space_id: 10, title: 'Book the hall for the rehearsal',
        due_date: TODAY, due_time: '09:00', duration_minutes: 90, priority: 'high',
        description: 'Ask for the side room too.',
      }),
      task({ id: 4, space_id: 10, title: 'Programmes at the printer', due_date: TODAY, type: 'milestone' }),
      task({
        id: 5, space_id: 10, title: 'Confirm the AV hire',
        due_date: TODAY, completed_at: '2026-09-05T08:12:00+00:00',
      }),
      task({
        id: 6, space_id: 10, title: 'Draft the running order',
        due_date: '2026-09-08', assigned_to: ME,
      }),
      task({ id: 7, space_id: 10, title: 'Find a spare projector' }),
      task({ id: 8, space_id: 10, title: 'Confirm the piano is tuned', parent_task_id: 3 }),
      task({
        id: 9, space_id: 10, title: 'Ring the caretaker about keys',
        parent_task_id: 3, completed_at: '2026-09-04T17:00:00+00:00',
      }),
      task({ id: 12, space_id: 10, title: 'Gala twelve', due_date: '2026-08-20' }),
    ],
    links: [
      { task_id: 1, space_id: 10, section_id: 100, rank: 'a', is_home: true, is_listed: true },
      { task_id: 2, space_id: 10, section_id: 100, rank: 'b', is_home: true, is_listed: true },
      { task_id: 3, space_id: 10, section_id: 100, rank: 'c', is_home: true, is_listed: true },
      { task_id: 4, space_id: 10, section_id: 101, rank: 'a', is_home: true, is_listed: true },
      { task_id: 5, space_id: 10, section_id: 102, rank: 'a', is_home: true, is_listed: true },
      { task_id: 6, space_id: 10, section_id: null, rank: 'a', is_home: true, is_listed: true },
      { task_id: 7, space_id: 10, section_id: 100, rank: 'd', is_home: true, is_listed: true },
      { task_id: 12, space_id: 10, section_id: 100, rank: 'e', is_home: true, is_listed: true },
    ],
    labels: [
      { id: 900, space_id: 10, name: 'Urgent', color: '#ff0000' },
      // ⚠️ TWO "URGENT"S, IN TWO SPACES, WHICH IS THE TRAP THE SEARCH FILTER
      // HAS TO SURVIVE. A flat list of every label in the account merges them.
      { id: 901, space_id: 12, name: 'Urgent', color: '#00ff00' },
      // Workspace-wide: `space_id` null, offered alongside any space's own.
      { id: 902, space_id: null, name: 'Blocked', color: '#0000ff' },
    ],
    labelLinks: [
      { task_id: 1, label_id: 900 },
      { task_id: 3, label_id: 902 },
    ],
    // This reader pinned the Programme board first and Gala after it, which is
    // their own order and deliberately not alphabetical.
    pins: [
      { space_id: 12, rank: 'a' },
      { space_id: 10, rank: 'b' },
    ],
    noteFolders: [
      { id: 800, space_id: 10, name: 'Minutes', rank: 'a' },
    ],
    notes: [
      // ⚠️ ONE PINNED, ONE FILED, ONE LOOSE — the three states a notes list has
      // to draw, and the order it has to put them in.
      {
        id: 700, space_id: 10, folder_id: null, title: 'Running order',
        body: 'Doors at seven.', rank: 'b', pinned_at: '2026-09-04T09:00:00+00:00',
        updated_at: '2026-09-04T09:00:00+00:00',
      },
      {
        id: 701, space_id: 10, folder_id: 800, title: 'Committee, 2 Sep',
        body: 'Agreed the budget.\nRevisit the bar in October.', rank: 'a', pinned_at: null,
        updated_at: '2026-09-02T18:00:00+00:00',
      },
      {
        id: 702, space_id: 10, folder_id: null, title: 'Ideas', body: null,
        rank: 'c', pinned_at: null, updated_at: '2026-09-01T10:00:00+00:00',
      },
    ],
    attachments: [
      {
        id: 900, task_id: 3, filename: 'plan-1.pdf', original_name: 'Floor plan.pdf',
        mime_type: 'application/pdf', size_bytes: 1_500_000, created_at: '2026-09-03T11:00:00+00:00',
      },
      {
        id: 901, task_id: 3, filename: 'hall.jpg', original_name: 'hall.jpg',
        mime_type: 'image/jpeg', size_bytes: 820, created_at: '2026-09-03T11:05:00+00:00',
      },
    ],
  }));

  // ⚠️ THE DIRECTORY IS PER WORKSPACE AND THE READER IS NOT. `people` is who a
  // task in THIS workspace can be given to; `identity` is one row, because a
  // person is one `users` row across every membership.
  await rememberPeople(db, GALA, [
    { id: ME, name: 'Owner', initials: 'O' },
    { id: MARTA, name: 'Marta Rossi', initials: 'MR' },
  ]);

  await rememberMe(db, { id: ME, name: 'Owner', initials: 'O' });

  await applyPull(db, STUDIO, page({
    cursor: 'c2',
    spaces: [{
      id: 20, name: 'Studio', color: '#0ea472', icon: null, icon_emoji: null,
      icon_url: null, visibility: 'team', archived_at: null, updated_at: null,
    }],
    sections: [{ id: 200, space_id: 20, name: 'Backlog', rank: 'a', is_done_section: false, updated_at: null }],
    tasks: [
      task({ id: 12, space_id: 20, title: 'Sign off the seating plan', type: 'approval' }),
      task({ id: 13, space_id: 20, title: 'Studio thirteen', due_date: '2026-09-30' }),
    ],
    links: [
      { task_id: 12, space_id: 20, section_id: 200, rank: 'a', is_home: true, is_listed: true },
      { task_id: 13, space_id: 20, section_id: 200, rank: 'b', is_home: true, is_listed: true },
    ],
    labels: [],
  }));

  await rememberPeople(db, STUDIO, [
    { id: ME, name: 'Owner', initials: 'O' },
    { id: JO, name: 'Jo Kerr', initials: 'JK' },
  ]);

  // Task 3 also lives on the Programme board — multi-homing, which is one chip
  // here and a submenu in Asana.
  await db.run(
    'insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?,?,?,?,?,?,?)',
    [GALA, 3, 12, null, 'a', 0, 1]
  );

  return db;
}
