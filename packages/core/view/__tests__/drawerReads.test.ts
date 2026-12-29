import { expect, it } from 'vitest';

import { GALA, TODAY, world } from './world';
import { drawer, subtaskOrder, taskFields } from '../drawer';

it('reads the drawer’s fields, sibling order and each board’s sections', async () => {
  const db = await world();
  await db.run(`insert into field_definitions (tenant_id, id, space_id, name, type, template_key, options, rank) values
    (?, 71, 10, 'Stage', 'select', 'stage', '[{"label":"Draft","color":"#94a3b8"},"Final"]', 'b'),
    (?, 70, 10, 'Budget', 'number', 'budget', null, 'a'),
    (?, 72, 12, 'Elsewhere', 'text', 'elsewhere', null, 'a')`, [GALA, GALA, GALA]);
  await db.run('insert into field_values (tenant_id, task_id, field_id, value) values (?, 3, 71, ?)', [GALA, 'Draft']);

  // The home board's fields in rank order; another board's are not this task's.
  expect(await taskFields(db, GALA, 3)).toEqual([
    { id: 70, name: 'Budget', type: 'number', choices: [], choiceColors: {}, value: null },
    { id: 71, name: 'Stage', type: 'select', choices: ['Draft', 'Final'], choiceColors: { Draft: '#94a3b8' }, value: 'Draft' },
  ]);

  // Sub-tasks by their home link's rank, then id; one with no link last.
  await db.run('insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?, 8, 10, null, ?, 1, 0), (?, 9, 10, null, ?, 1, 0)', [GALA, 'm', GALA, 'c']);
  expect(await subtaskOrder(db, GALA, 3)).toEqual([9, 8]);
  await db.run('delete from links where tenant_id = ? and task_id = 9', [GALA]);
  expect(await subtaskOrder(db, GALA, 3)).toEqual([8, 9]);

  const read = await drawer(db, GALA, 3, TODAY);
  const home = read?.links?.find(link => link.isHome);
  expect(home).toMatchObject({ spaceId: 10, sectionId: 100 });
  expect(home?.sections?.map(section => [section.id, section.done])).toEqual([[100, false], [101, false], [102, true]]);

  // The card's own tick: one open direct child (8), the done one (9) never
  // counted — `shapeDrawer` reads this off `children`, not a bare `toCard()`.
  expect(read?.card.openSubtasks).toBe(1);
  // Each subtask row carries its OWN openSubtasks too (grandchildren of the
  // parent), from `drawer()`'s own `withOpenSubtasks` pass — neither 8 nor 9
  // has children of its own.
  expect(read?.subtasks.map(subtask => subtask.openSubtasks)).toEqual([0, 0]);
});
