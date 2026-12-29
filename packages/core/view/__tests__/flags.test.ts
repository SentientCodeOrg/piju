/**
 * The reader's pins and holds on this device — `mine_flags`
 * (dev-docs/2026-10-12-simpler-surface-features.md D1–D4): the whole set from
 * a settled default answer, `task.flags` drawn locally and replayed, the live
 * pin limit refused before the queue, and the held / pinned reads.
 */

import { describe, expect, it } from 'vitest';

import { PinLimitReached, setTaskFlags } from '../../actions/write';
import { recorded, replaying } from '../../wire/__tests__/fixtures';
import { pull } from '../../wire/pull';
import type { LinkRow, MineFlagRow, SpaceRow, TaskRow } from '../../wire/types';
import type { Db } from '../../store/db';
import { freshDb } from '../../store/node';
import { applyPull, forgetEverything, forgetWorkspace, type Applicable } from '../../store/store';
import { home } from '../home';
import { daysLeft, flagsOf, heldDays, heldIds, notHeldWhere, PIN_LIMIT, pinnedCards, pinnedOf, snoozeDays } from '../flags';

const HOME = 1;
const TEAM = 2;
const MINE_BOARD = 10;
const TEAM_BOARD = 20;

const space = (id: number, name: string): SpaceRow => ({
  id, name, color: null, icon: null, icon_emoji: null, icon_url: null,
  visibility: 'private', archived_at: null, updated_at: null,
});
const task = (id: number, spaceId: number, completedAt: string | null = null): TaskRow => ({
  id, space_id: spaceId, parent_task_id: null, title: `T${id}`, description: null, client_token: null,
  type: 'task', assigned_to: null, start_date: null, due_date: null, due_time: null, duration_minutes: null,
  priority: 'medium', completed_at: completedAt, updated_at: null,
});
const link = (taskId: number, spaceId: number): LinkRow => ({
  task_id: taskId, space_id: spaceId, section_id: null, rank: 'a', is_home: true, is_listed: true,
});
const page = (over: Partial<Applicable>): Applicable => ({
  cursor: 'c', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] }, ...over,
});
const flag = (tenantId: number, taskId: number, over: Partial<MineFlagRow> = {}): MineFlagRow => ({
  tenant_id: tenantId, task_id: taskId, pinned_at: null, snoozed_until: null, parked: false, ...over,
});

const HOME_TASKS = Array.from({ length: 14 }, (_, index) => index + 1);

/** HOME holds tasks 1–14 on the personal board (13 done); TEAM holds task 50. */
async function world(): Promise<Db> {
  const db = await freshDb();

  await applyPull(db, HOME, page({
    personalSpaceId: MINE_BOARD,
    spaces: [space(MINE_BOARD, 'Mine')],
    tasks: HOME_TASKS.map((id) => task(id, MINE_BOARD, id === 13 ? '2026-10-01T00:00:00Z' : null)),
    links: HOME_TASKS.map((id) => link(id, MINE_BOARD)),
  }));
  await applyPull(db, TEAM, page({
    spaces: [space(TEAM_BOARD, 'Team')],
    tasks: [task(50, TEAM_BOARD)],
    links: [link(50, TEAM_BOARD)],
  }));

  return db;
}

const flags = (db: Db) => db.all('select tenant_id, task_id, pinned_at is not null as pinned, snoozed_until, parked from mine_flags order by tenant_id, task_id');

describe('mine_flags from the feed', () => {
  it('replaces the set whole, leaves it alone when absent, and an empty set clears', async () => {
    const db = await world();

    await applyPull(db, HOME, page({ mineFlags: [flag(TEAM, 50, { parked: true }), flag(HOME, 1, { snoozed_until: '2026-10-20' })] }));
    expect(await flags(db)).toEqual([
      { tenant_id: HOME, task_id: 1, pinned: 0, snoozed_until: '2026-10-20', parked: 0 },
      { tenant_id: TEAM, task_id: 50, pinned: 0, snoozed_until: null, parked: 1 },
    ]);

    await applyPull(db, TEAM, page({ reset: true, tasks: [task(50, TEAM_BOARD)], links: [link(50, TEAM_BOARD)] }));
    expect((await flags(db)).length).toBe(2);

    await applyPull(db, HOME, page({ mineFlags: [] }));
    expect(await flags(db)).toEqual([]);
  });

  it('reads `mine_flags` off the wire into the pull', async () => {
    const answer = recorded.syncWithMineArrangement;
    const body = { ...(answer.body as Record<string, unknown>), mine_flags: [flag(HOME, 1, { parked: true })], more: false };
    const walked = await pull(replaying([{ ...answer, body }]).transport, { tenantId: HOME });

    expect(walked.mineFlags).toEqual([flag(HOME, 1, { parked: true })]);
  });

  it('lays another workspace’s still-queued task.flags back over the whole set', async () => {
    const db = await world();

    await setTaskFlags(db, TEAM, 50, { pinned: true });
    await applyPull(db, HOME, page({ mineFlags: [] }));

    expect(await flags(db)).toEqual([{ tenant_id: TEAM, task_id: 50, pinned: 1, snoozed_until: null, parked: 0 }]);
  });

  it('is forgotten with the workspace and with the account', async () => {
    const db = await world();
    await applyPull(db, HOME, page({ mineFlags: [flag(TEAM, 50, { parked: true }), flag(HOME, 1, { parked: true })] }));

    await forgetWorkspace(db, TEAM);
    expect((await flags(db)).map((row: any) => row.tenant_id)).toEqual([HOME]);

    await forgetEverything(db);
    expect(await flags(db)).toEqual([]);
  });
});

describe('task.flags, drawn here', () => {
  it('keeps one state at a time and deletes the row with no state left', async () => {
    const db = await world();

    await setTaskFlags(db, HOME, 1, { snoozed_until: '2026-10-20' });
    await setTaskFlags(db, HOME, 1, { pinned: true });
    expect(await flags(db)).toEqual([{ tenant_id: HOME, task_id: 1, pinned: 1, snoozed_until: null, parked: 0 }]);

    await setTaskFlags(db, HOME, 1, { parked: true });
    expect(await flags(db)).toEqual([{ tenant_id: HOME, task_id: 1, pinned: 0, snoozed_until: null, parked: 1 }]);

    // An absent key is unchanged; clearing what is not set changes nothing.
    await setTaskFlags(db, HOME, 1, { pinned: false });
    expect((await flags(db)).length).toBe(1);

    await setTaskFlags(db, HOME, 1, { parked: null });
    expect(await flags(db)).toEqual([]);

    expect(await db.all("select type, args from queue where type = 'task.flags' order by seq")).toHaveLength(5);
  });

  it('refuses a thirteenth live pin before the queue, counting only open visible ones', async () => {
    const db = await world();

    // Task 13 is done: its pin is inert and does not count.
    await setTaskFlags(db, HOME, 13, { pinned: true });
    for (const id of HOME_TASKS.filter((id) => id !== 13).slice(0, PIN_LIMIT)) {
      await setTaskFlags(db, HOME, id, { pinned: true });
    }
    expect((await pinnedOf(db)).length).toBe(PIN_LIMIT);

    const queued = (await db.all('select seq from queue')).length;
    await expect(setTaskFlags(db, TEAM, 50, { pinned: true })).rejects.toBeInstanceOf(PinLimitReached);
    expect((await db.all('select seq from queue')).length).toBe(queued);

    // Re-pinning one already pinned is not a new pin.
    await setTaskFlags(db, HOME, 1, { pinned: true });
  });
});

describe('the reads', () => {
  it('holds a parked task and a snooze until its day, in the given today', async () => {
    const db = await world();
    await applyPull(db, HOME, page({ mineFlags: [
      flag(HOME, 1, { snoozed_until: '2026-10-13' }),
      flag(HOME, 2, { parked: true }),
      flag(HOME, 3, { pinned_at: '2026-10-12T09:00:00Z' }),
    ] }));

    expect([...(await heldIds(db, '2026-10-12'))].sort()).toEqual(['1:1', '1:2']);
    expect([...(await heldIds(db, '2026-10-13'))]).toEqual(['1:2']);
    // The held list's chip: the day a snooze ends, null for someday.
    expect([...(await heldDays(db, '2026-10-12'))].sort()).toEqual([['1:1', '2026-10-13'], ['1:2', null]]);

    const clause = notHeldWhere('t', '2026-10-12');
    const shown = await db.all<{ id: number }>(`select id from tasks t where t.tenant_id = 1 and id <= 3 and ${clause.sql} order by id`, clause.params);
    expect(shown.map((row) => row.id)).toEqual([3]);

    const only = notHeldWhere('t', '2026-10-12', true);
    const held = await db.all<{ id: number }>(`select id from tasks t where ${only.sql} order by id`, only.params);
    expect(held.map((row) => row.id)).toEqual([1, 2]);
  });

  it('orders pins newest first, then the higher task id', async () => {
    const db = await world();
    await applyPull(db, HOME, page({ mineFlags: [
      flag(HOME, 1, { pinned_at: '2026-10-10T09:00:00Z' }),
      flag(HOME, 2, { pinned_at: '2026-10-11T09:00:00Z' }),
      flag(HOME, 3, { pinned_at: '2026-10-11T09:00:00Z' }),
      flag(HOME, 13, { pinned_at: '2026-10-12T09:00:00Z' }),
    ] }));

    expect((await pinnedOf(db)).map((pin) => pin.task_id)).toEqual([3, 2, 1]);
  });

  it('orders by instant, whether a stamp is local `Z` or the feed\'s own offset', async () => {
    const db = await world();
    await applyPull(db, HOME, page({ mineFlags: [
      // 09:30 in Rome is 07:30Z — older than the local 08:00Z pin, though its text sorts higher.
      flag(HOME, 1, { pinned_at: '2026-10-11T09:30:00+02:00' }),
      flag(HOME, 2, { pinned_at: '2026-10-11T08:00:00.000Z' }),
    ] }));

    expect((await pinnedOf(db)).map((pin) => pin.task_id)).toEqual([2, 1]);
  });

  it('draws the pins as cards keyed by workspace and id, and a lens keeps one workspace', async () => {
    const db = await world();
    await applyPull(db, TEAM, page({ spaces: [space(TEAM_BOARD, 'Team')], tasks: [task(1, TEAM_BOARD), task(50, TEAM_BOARD)], links: [link(1, TEAM_BOARD), link(50, TEAM_BOARD)] }));
    await applyPull(db, HOME, page({ mineFlags: [flag(TEAM, 50, { pinned_at: '2026-10-12T09:00:00Z' }), flag(HOME, 1, { pinned_at: '2026-10-11T09:00:00Z' })] }));

    const key = (cards: { tenantId: number; id: number }[]) => cards.map((card) => `${card.tenantId}:${card.id}`);

    // Task 1 exists in both workspaces; only HOME's is pinned.
    expect(key(await pinnedCards(db, '2026-10-12', new Set(), '24h'))).toEqual([`${TEAM}:50`, `${HOME}:1`]);
    expect(key(await pinnedCards(db, '2026-10-12', new Set(), '24h', HOME))).toEqual([`${HOME}:1`]);
  });

  it('reads one task\'s flags', async () => {
    const db = await world();
    await applyPull(db, HOME, page({ mineFlags: [flag(HOME, 1, { snoozed_until: '2026-10-14' }), flag(HOME, 2, { pinned_at: '2026-10-11T09:00:00Z' })] }));

    expect(await flagsOf(db, HOME, 1, '2026-10-12')).toEqual({ pinned: false, snoozedUntil: '2026-10-14', parked: false, held: true });
    expect((await flagsOf(db, HOME, 1, '2026-10-14')).held).toBe(false);
    expect(await flagsOf(db, HOME, 2, '2026-10-12')).toEqual({ pinned: true, snoozedUntil: null, parked: false, held: false });
  });

  it('offers snooze days strictly after today, next week from the reader\'s week start', () => {
    // Saturday 17 October 2026.
    expect(snoozeDays('2026-10-17')).toEqual({ tomorrow: '2026-10-18', weekend: '2026-10-24', nextWeek: '2026-10-19' });
    expect(snoozeDays('2026-10-17', 7).nextWeek).toBe('2026-10-18');
    expect(snoozeDays('2026-10-17', 6).nextWeek).toBe('2026-10-24');
    // A Wednesday: this weekend is the coming Saturday.
    expect(snoozeDays('2026-10-14')).toEqual({ tomorrow: '2026-10-15', weekend: '2026-10-17', nextWeek: '2026-10-19' });
  });

  it('keeps a snoozed or parked task out of Home\'s late count and its shift', async () => {
    const db = await world();
    const due = (id: number, day: string): TaskRow => ({ ...task(id, MINE_BOARD), due_date: day });
    await applyPull(db, HOME, page({
      personalSpaceId: MINE_BOARD,
      spaces: [space(MINE_BOARD, 'Mine')],
      tasks: [due(1, '2026-10-01'), due(2, '2026-10-02'), due(3, '2026-10-03')],
      links: [link(1, MINE_BOARD), link(2, MINE_BOARD), link(3, MINE_BOARD)],
      mineFlags: [flag(HOME, 1, { parked: true }), flag(HOME, 2, { snoozed_until: '2026-10-20' })],
    }));

    const late = (await home(db, '2026-10-12')).late;

    expect(late.count).toBe(1);
    expect(late.cards?.map((card) => card.id)).toEqual([3]);
  });

  it('counts days left from the given today', () => {
    expect(daysLeft('2026-10-15', '2026-10-12')).toBe(3);
    expect(daysLeft('2026-10-12', '2026-10-12')).toBe(0);
    expect(daysLeft('2026-10-10 09:00:00', '2026-10-12')).toBe(-2);
  });
});
