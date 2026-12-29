import { expect, it } from 'vitest';
import { world, GALA, STUDIO, TODAY, MARTA, JO } from './world';
import { board } from '../boards';
import { facets, UNASSIGNED } from '../search';
import { filterBoardCards } from '../boardFilter';
import { completeTask } from '../../actions/write';

it('filters the labelled local board snapshot, combines predicates and keeps section counts', async () => {
  const db = await world();
  try {
    const view = await board(db, GALA, 10, TODAY, 100);
    expect(filterBoardCards(view.cards, { labelId: 900 }).map(c => c.id)).toEqual([1]);
    // A web view's `label=none` (B2 review): the unlabelled ones, never an empty board.
    expect(filterBoardCards(view.cards, { labelId: UNASSIGNED }).map(c => c.id))
      .toEqual(view.cards.filter(c => c.labels.length === 0).map(c => c.id));
    expect(filterBoardCards(view.cards, { labelId: UNASSIGNED }).length).toBeGreaterThan(0);
    expect(filterBoardCards(view.cards, { labelId: 902, done: false }).map(c => c.id)).toEqual([3]);
    expect(filterBoardCards(view.cards, { assigneeId: MARTA }).map(c => c.id)).toEqual([2]);
    expect(filterBoardCards(view.cards, { assigneeId: UNASSIGNED }).every(c => c.assignedTo === null)).toBe(true);
    expect(filterBoardCards(view.cards, { assigneeId: MARTA, labelId: 900 })).toEqual([]);
    expect(filterBoardCards(view.cards, { kind: 'milestone' })).toEqual([]);
    expect(filterBoardCards(view.cards, {})).toEqual(view.cards);
    expect(filterBoardCards(view.cards, { priority: 'high' }).map(c => c.id)).toEqual([3]);
    // `due: 'overdue'` with no `today` passed leaves the dimension unfiltered,
    // same as `taskFilterSql`'s own guard.
    expect(filterBoardCards(view.cards, { due: 'overdue' })).toEqual(view.cards);
    expect(filterBoardCards(view.cards, { due: 'overdue' }, TODAY).map(c => c.id).sort((a, b) => a - b)).toEqual([1, 2, 12]);
    expect(filterBoardCards(view.cards, { due: 'week' }, TODAY).map(c => c.id)).toEqual([3]);
    await completeTask(db, GALA, 1);
    const updated = await board(db, GALA, 10, TODAY, 100);
    expect(filterBoardCards(updated.cards, { labelId: 900, done: true })[0]).toMatchObject({ id: 1, pending: true });
    expect(filterBoardCards(updated.cards, { labelId: 900, done: false })).toEqual([]);
    expect(updated.sections.find(s => s.id === 100)?.count).toBe(view.sections.find(s => s.id === 100)?.count);
  } finally { await db.close(); }
});

it('retains labels on linked tasks and removes synced-away label associations', async () => {
  const db = await world();
  try {
    expect(filterBoardCards((await board(db, GALA, 12, TODAY, null)).cards, { labelId: 902 }).map(c => c.id)).toEqual([3]);
    await db.run('delete from label_links where tenant_id = ? and task_id = ? and label_id = ?', [GALA, 3, 902]);
    expect(filterBoardCards((await board(db, GALA, 12, TODAY, null)).cards, { labelId: 902 })).toEqual([]);
  } finally { await db.close(); }
});

it('scopes same-numbered board choices and labels by tenant, including the directory', async () => {
  const db = await world();
  try {
    await db.run("insert into spaces (tenant_id,id,name,visibility) values (?,10,'Studio collision','team')", [STUDIO]);
    await db.run("insert into labels (tenant_id,id,space_id,name) values (?,900,10,'Studio label')", [STUDIO]);
    const chosen = await facets(db, 10, STUDIO);
    expect(chosen.spaces.every(s => s.tenantId === STUDIO)).toBe(true);
    expect(chosen.labels.map(l => l.name)).toEqual(['Studio label']);
    expect(chosen.people.some(p => p.id === JO)).toBe(true);
    expect(chosen.people.some(p => p.id === MARTA)).toBe(false);
    expect((await facets(db, 10, GALA)).labels.map(l => l.name)).toEqual(['Blocked', 'Urgent']);
    await db.run('insert into label_links (tenant_id,task_id,label_id) values (?,12,900)', [STUDIO]);
    const gala = await board(db, GALA, 10, TODAY, 100);
    expect(gala.cards.find(c => c.id === 12)?.labels).toEqual([]);
  } finally { await db.close(); }
});
