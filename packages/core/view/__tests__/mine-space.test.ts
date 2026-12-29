/**
 * A space page is My tasks' list scoped to one board — step 3a of
 * `dev-docs/2026-09-23-desktop-board-views.md`: the board's listed top-level
 * cards, in its sections, at its `links.rank`, the order `board()` draws.
 */

import { describe, expect, it } from 'vitest';

import { moveTask } from '../../actions/write';
import { board } from '../boards';
import { myTasks, withListDefault } from '../mine';
import { home } from '../home';
import { search } from '../search';
import { GALA, ME, TODAY, world } from './world';

const GALA_BOARD = { tenantId: GALA, spaceId: 10 };
const read = (db: Awaited<ReturnType<typeof world>>, narrow = {}) => myTasks(db, TODAY, null, 'all', narrow, [], 'section', 'asc', true, true, true, true, GALA_BOARD);

describe('a space page', () => {
  it('groups and orders the board as board() does, section by section', async () => {
    const db = await world();
    const data = await read(db);
    const drawn = Object.fromEntries(data.groups.map(group => [String(group.key), group.cards.map(card => card.id)]));
    const shape = await board(db, GALA, 10, TODAY);

    for (const section of shape.sections) {
      const cards = (await board(db, GALA, 10, TODAY, section.id)).cards
        .filter(card => card.parentTaskId === null).map(card => card.id);
      expect(drawn[section.id === null ? `nosection:${GALA}` : `section:${GALA}:${section.id}`]).toEqual(cards);
    }
    // No section first, then the board's sections in rank order; nobody's "assigned" arm.
    expect(data.groups.map(group => String(group.key))).toEqual([`nosection:${GALA}`, 'section:1:100', 'section:1:101', 'section:1:102']);
    expect(data.space).toEqual(GALA_BOARD);
    expect(data.personalBoard).toEqual(GALA_BOARD);
  });

  it('folds the board\'s own sub-tasks under their parent', async () => {
    const db = await world();
    await db.run(`insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?, 8, 10, 100, 'a', 1, 1)`, [GALA]);
    const data = await read(db);

    expect(data.children[`${GALA}:3`].map(card => card.id)).toEqual([8]);
    expect(data.groups.flatMap(group => group.cards).some(card => card.id === 8)).toBe(false);
  });

  describe('a listed sub-task — PromotedSubtasks::among(), the list only, only while narrowing', () => {
    // 8 is a sub-task of 3 (section 100), listed on the board itself with no section of its own.
    const listed = async () => {
      const db = await world();
      await db.run(`insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?, 8, 10, null, 'a', 1, 1)`, [GALA]);
      return db;
    };
    const rows = (data: Awaited<ReturnType<typeof read>>) => Object.fromEntries(data.groups.map(group => [String(group.key), group.cards.map(card => card.id)]));

    it('draws no row for an orphan while nothing narrows', async () => {
      const db = await listed();
      await db.run('update links set is_listed = 0 where tenant_id = ? and task_id = 3', [GALA]);
      const data = await read(db);

      expect(data.groups.flatMap(group => group.cards).some(card => card.id === 8)).toBe(false);
    });

    it('promotes the one a kind or assignee filter finds into its root\'s section, unranked, chip naming its parent', async () => {
      const db = await listed();
      await db.run("update tasks set type = 'milestone', assigned_to = ? where tenant_id = ? and id = 8", [ME, GALA]);

      for (const narrow of [{ kind: 'milestone' }, { assigneeId: ME }]) {
        const data = await read(db, narrow);

        expect(rows(data)[`section:${GALA}:100`]).toEqual([8]);
        expect(data.promotedFrom[`${GALA}:8`]).toEqual({ id: 3, title: 'Book the hall for the rehearsal' });
      }
      // The board layout (no tree) never promotes.
      const board = await myTasks(db, TODAY, null, 'all', { kind: 'milestone' }, [], 'section', 'asc', true, false, true, true, GALA_BOARD);
      expect(board.groups.flatMap(group => group.cards).map(card => card.id)).toEqual([4]);
      // Nor the timeline, which reads the tree but is not the list.
      const timeline = await myTasks(db, TODAY, null, 'all', { kind: 'milestone' }, [], 'section', 'asc', true, true, true, true, GALA_BOARD, '24h', false);
      expect(timeline.groups.flatMap(group => group.cards).map(card => card.id)).toEqual([4]);
    });

    it('leaves a promoted row out of the board\'s open and total counts — the masthead reads $tasks', async () => {
      const db = await listed();
      await db.run("update tasks set type = 'milestone' where tenant_id = ? and id = 8", [GALA]);
      const data = await read(db, { kind: 'milestone' });

      expect(rows(data)[`section:${GALA}:100`]).toEqual([8]);
      const topLevel = data.groups.flatMap(group => group.cards).filter(card => card.parentTaskId === null);
      expect(data.count).toBe(topLevel.length);
      expect(data.open).toBe(topLevel.filter(card => !card.done).length);
    });

    it('under the list\'s default hide, promotes only the one whose parent is a hidden done card', async () => {
      const db = await listed();
      // Parent open and unlisted: still no row — the default is no filter.
      await db.run('update links set is_listed = 0 where tenant_id = ? and task_id = 3', [GALA]);
      expect((await read(db, { hideDone: 'default' })).groups.flatMap(group => group.cards).some(card => card.id === 8)).toBe(false);

      await db.run('update links set is_listed = 1 where tenant_id = ? and task_id = 3', [GALA]);
      await db.run("update tasks set completed_at = '2026-01-01 00:00:00' where tenant_id = ? and id = 3", [GALA]);
      const data = await read(db, { hideDone: 'default' });

      expect(rows(data)[`section:${GALA}:100`]).toContain(8);
      expect(data.groups.flatMap(group => group.cards).some(card => card.id === 3)).toBe(false);
      expect(data.narrowed).toBe(0);

      // Ticked here (`keptDone`): the parent stays, struck through, its open child still under it.
      const kept = await read(db, withListDefault({}, [`${GALA}:3`]));
      expect(kept.groups.flatMap(group => group.cards).find(card => card.id === 3)?.done).toBe(true);
      expect(kept.children[`${GALA}:3`].map(card => card.id)).toEqual([8]);
      expect(kept.groups.flatMap(group => group.cards).some(card => card.id === 8)).toBe(false);
      expect(kept.narrowed).toBe(0);
      // The reader's own "hide" spares nothing.
      expect((await read(db, withListDefault({ hideDone: true }, [`${GALA}:3`]))).groups.flatMap(group => group.cards).some(card => card.id === 3)).toBe(false);
    });

    it('folds it under a matched parent, drawn once', async () => {
      const db = await listed();
      await db.run('update tasks set assigned_to = ? where tenant_id = ? and id in (3, 8)', [ME, GALA]);
      const data = await read(db, { assigneeId: ME });

      expect(data.children[`${GALA}:3`].map(card => card.id)).toEqual([8]);
      expect(data.groups.flatMap(group => group.cards).filter(card => card.id === 8)).toEqual([]);
    });
  });

  it('carries canEdit on every card and branch', async () => {
    const db = await world();
    await db.run(`insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?, 8, 10, null, 'a', 1, 1)`, [GALA]);
    const data = await read(db);

    expect(data.groups.flatMap(group => group.cards).every(card => card.canEdit === true)).toBe(true);
    expect(data.children[`${GALA}:3`].every(card => card.canEdit === true)).toBe(true);
    await db.run("insert into space_roles (tenant_id, space_id, role) values (?, 99, 'owner')", [GALA]);
    expect((await read(db)).groups.flatMap(group => group.cards).every(card => card.canEdit === false)).toBe(true);
  });

  it('carries canEdit on Home and search cards too, so a viewer\'s row there offers no swipe write', async () => {
    const db = await world();
    const found = async () => (await search(db, 'Book', TODAY)).results;
    const todays = async () => { const read = await home(db, TODAY); return [...read.today, ...read.late.cards, ...read.waiting]; };

    expect((await found()).length).toBeGreaterThan(0);
    expect((await found()).every(card => card.canEdit === true)).toBe(true);
    await db.run("insert into space_roles (tenant_id, space_id, role) values (?, 99, 'owner')", [GALA]);
    expect((await found()).every(card => card.canEdit === false)).toBe(true);
    expect((await todays()).length).toBeGreaterThan(0);
    expect((await todays()).every(card => card.canEdit === false)).toBe(true);
  });

  it('completes a card moved into a done section and reopens it only when it leaves one — TaskService::move()', async () => {
    const db = await world();
    const done = async (id: number) => (await db.get<{ c: string | null }>('select completed_at as c from tasks where tenant_id = ? and id = ?', [GALA, id]))?.c != null;

    await moveTask(db, GALA, 1, { spaceId: 10, sectionId: 102, at: 'end' });
    expect(await done(1)).toBe(true);
    // Within the done section: still done.
    await moveTask(db, GALA, 1, { spaceId: 10, sectionId: 102, at: 'start' });
    expect(await done(1)).toBe(true);
    // Out of it: reopened.
    await moveTask(db, GALA, 5, { spaceId: 10, sectionId: 101, at: 'end' });
    expect(await done(5)).toBe(false);
    // A task ticked done in an open section stays done when it changes section.
    await db.run("update tasks set completed_at = '2026-09-05T08:00:00+00:00' where tenant_id = ? and id = 7", [GALA]);
    await moveTask(db, GALA, 7, { spaceId: 10, sectionId: 101, at: 'end' });
    expect(await done(7)).toBe(true);
  });
});
