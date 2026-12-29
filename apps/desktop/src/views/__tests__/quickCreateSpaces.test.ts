/**
 * The desktop popover's create, as `DesktopWork` (Plan) and `Mine` (My tasks) send it: where it lands with the
 * chip untouched (`quickCreateBoard`) and the `task.create` it becomes (`quickCreateTaskCommand`).
 */
import { afterEach, expect, it } from 'vitest';
import type { Db } from '@piju/core/store/db';
import { world } from '@piju/core/view/__tests__/world';
import { loadQuickCreateSpaces, quickCreateBoard, quickCreateTaskCommand } from '../quickCreateSpaces';

let db: Db | undefined;
afterEach(async () => { await db?.close(); db = undefined; });

it('an untouched chip lands where the chip says: its first row', async () => {
  const store = db = await world();
  const [first] = await loadQuickCreateSpaces(store);

  expect(await quickCreateBoard(store)).toEqual({ tenantId: first.tenantId, spaceId: first.spaceId });
  expect(await quickCreateBoard(store, { space: { tenantId: 1, spaceId: 910 } })).toEqual({ tenantId: 1, spaceId: 910 });
});

it('a reader with no personal board files to the first writable board, never save_failed', async () => {
  const store = db = await world();
  await store.run('update spaces set is_personal_mine = 0');
  const [first] = await loadQuickCreateSpaces(store);

  expect(first).toBeDefined();
  expect(await quickCreateBoard(store)).toEqual({ tenantId: first.tenantId, spaceId: first.spaceId });
});

it('the command names the board\'s workspace and space, and spreads the `+` fields into NewTask\'s keys', () => {
  expect(quickCreateTaskCommand({ tenantId: 2, spaceId: 30 }, 'Ship', '2026-09-08', {
    time: '09:00', minutes: 45, description: 'Notes', priority: 'high',
    fields: { section_id: 7, assigned_to: 5, label_ids: [3], repeat: { frequency: 'daily', interval: 1 } },
  })).toEqual({
    type: 'task.create',
    tenantId: 2,
    task: {
      title: 'Ship', spaceId: 30, sectionId: 7, assigned_to: 5, label_ids: [3], repeat: { frequency: 'daily', interval: 1 },
      parsed: true, due_date: '2026-09-08', due_time: '09:00', duration_minutes: 45, description: 'Notes', priority: 'high',
    },
  });
  expect(quickCreateTaskCommand({ tenantId: 1, spaceId: 10 }, 'Bare', '2026-09-08').task).toEqual({
    title: 'Bare', spaceId: 10, sectionId: null, assigned_to: null, label_ids: null, repeat: null,
    parsed: true, due_date: '2026-09-08', due_time: null, duration_minutes: null, description: null, priority: null,
  });
});
