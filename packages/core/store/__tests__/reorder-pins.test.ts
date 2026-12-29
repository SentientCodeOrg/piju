import { describe, expect, it } from 'vitest';
import { reorderPins } from '../../actions/write';
import { compareRanks } from '../../wire/rank';
import { dependsOn, reorderedPins } from '../apply';
import { entries } from '../queue';
import { freshDb } from '../node';
import { applyPull, type Applicable } from '../store';
import type { Db } from '../db';

const rail = async (db: Db) => (await db.all<{ space_id: number; rank: string }>('select space_id, rank from pins'))
  .sort((a, b) => compareRanks(a.rank, b.rank)).map((row) => Number(row.space_id));

const pull = (pins: { space_id: number; rank: string }[]): Applicable => ({
  cursor: 'c', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] }, pins,
});

describe('space.reorder_pins — TaskSpacePins::reorder()\'s slot rule', () => {
  it('trades the named pins among the slots they held and leaves the rest put', () => {
    expect(reorderedPins([1, 2, 3, 4, 5], [4, 2])).toEqual([1, 4, 3, 2, 5]);
    // Unknown ids and repeats name nothing.
    expect(reorderedPins([1, 2, 3], [3, 99, 3, 1])).toEqual([3, 2, 1]);
    expect(reorderedPins([1, 2, 3], [])).toEqual([1, 2, 3]);
  });

  it('an unsent (negative) pin holds the order behind its create', () => {
    expect(dependsOn('space.reorder_pins', { space_ids: [3, -5, 4] })).toBe(-5);
    expect(dependsOn('space.reorder_pins', { space_ids: [3, 4] })).toBeNull();
  });

  it('queues the ids and redraws every pin on the device, the unnamed ones in their slots', async () => {
    const db = await freshDb();
    // Gala's 10 and 12, Studio's 20 between them — a rail narrowed to Gala names 12 and 10 only.
    for (const [tenantId, spaceId, rank] of [[1, 10, 'a'], [2, 20, 'b'], [1, 12, 'c']] as const) {
      await db.run('insert into pins (tenant_id, space_id, rank) values (?,?,?)', [tenantId, spaceId, rank]);
    }

    await reorderPins(db, 1, [12, 10]);

    const rows = await db.all<{ space_id: number; rank: string }>('select space_id, rank from pins');
    expect(rows.sort((a, b) => compareRanks(a.rank, b.rank)).map((row) => Number(row.space_id))).toEqual([12, 20, 10]);
    expect((await entries(db)).map((entry) => [entry.type, entry.args])).toEqual([['space.reorder_pins', { space_ids: [12, 10] }]]);
    await db.close();
  });

  it('holds the order when another workspace is pulled while the command waits in the second one', async () => {
    const db = await freshDb();
    for (const [tenantId, spaceId, rank] of [[1, 10, 'a'], [2, 20, 'b'], [1, 12, 'c']] as const) {
      await db.run('insert into pins (tenant_id, space_id, rank) values (?,?,?)', [tenantId, spaceId, rank]);
    }

    await reorderPins(db, 2, [12, 20, 10]);
    expect(await rail(db)).toEqual([12, 20, 10]);

    // Workspace 1 pulled first: the server's old ranks for ITS pins only.
    await applyPull(db, 1, pull([{ space_id: 10, rank: 'a' }, { space_id: 12, rank: 'c' }]));

    expect(await rail(db)).toEqual([12, 20, 10]);
    await db.close();
  });
});
