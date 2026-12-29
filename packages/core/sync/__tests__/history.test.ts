import { describe, expect, it } from 'vitest';

import { freshDb } from '../../store/node';
import { knownHistoryRanges } from '../../store/store';
import { recorded } from '../../wire/__tests__/fixtures';
import type { Transport } from '../../wire/types';
import { hydrateHistory } from '../history';
import { SyncError } from '../sync';

describe('explicit history hydration', () => {
  it('records a fetched range only after its rows commit', async () => {
    // Removing either the pull/store apply or the marker write would leave the
    // retained interval unavailable to a caller deciding whether to fetch it.
    const db = await freshDb();
    await db.run("insert into queue (tenant_id, type, args, at) values (7, 'task.complete', '{\"task_id\":1}', 0)");
    const transport: Transport = async (request) => {
      expect(request).toMatchObject({
        path: '/api/v1/tasks/sync',
        query: {
          retain_completed_since: '2025-09-19',
          calendar_from: '2025-09-19',
          calendar_to: '2025-12-19',
        },
        headers: { 'X-Tenant-Id': '7' },
      });

      return { ...recorded.syncFirst, headers: { 'X-Tenant-Id': '7' } };
    };

    await hydrateHistory(db, transport, { tenantId: 7, from: '2025-09-19', to: '2025-12-19' });

    expect(await knownHistoryRanges(db, 7)).toContainEqual({ from: '2025-09-19', to: '2025-12-19' });
    expect(await db.all('select * from queue')).toHaveLength(1);
  });

  it('keeps earlier coverage when a later range is hydrated', async () => {
    // Treating a cursorless history feed as a normal reset would make the
    // second request erase the first marker, so the UI would fetch it forever.
    const db = await freshDb();
    const transport: Transport = async () => ({ ...recorded.syncFirst, headers: { 'X-Tenant-Id': '7' } });

    await hydrateHistory(db, transport, { tenantId: 7, from: '2024-09-19', to: '2024-12-19' });
    await hydrateHistory(db, transport, { tenantId: 7, from: '2025-09-19', to: '2025-12-19' });

    expect(await knownHistoryRanges(db, 7)).toEqual([
      { from: '2024-09-19', to: '2024-12-19' },
      { from: '2025-09-19', to: '2025-12-19' },
    ]);
  });

  it('rejects a history response without the requested workspace echo', async () => {
    // Accepting a missing echo would let an intermediary strip the tenant
    // header and leave a range marker attached to unverified rows.
    const db = await freshDb();
    const transport: Transport = async () => ({ ...recorded.syncFirst, headers: {} });

    await expect(
      hydrateHistory(db, transport, { tenantId: 7, from: '2025-09-19', to: '2025-12-19' })
    ).rejects.toBeInstanceOf(SyncError);

    expect(await knownHistoryRanges(db, 7)).toEqual([]);
  });
});
