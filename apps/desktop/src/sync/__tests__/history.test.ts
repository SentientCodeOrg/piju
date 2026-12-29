import { describe, expect, it } from 'vitest';

import { freshDb } from '@piju/core/store/node';
import { recorded } from '@piju/core/wire/__tests__/fixtures';
import type { Transport } from '@piju/core/wire/types';

import { HistoryOfflineError, createHistoryHydrator } from '../history';

describe('desktop older-history hydration', () => {
  it('refuses to hydrate while the desktop is offline', async () => {
    // Removing the connectivity gate would turn an intentional online action
    // into a transport failure that the UI cannot distinguish from a bad range.
    const db = await freshDb();
    const hydrator = createHistoryHydrator(db, async () => recorded.syncFirst, () => false);

    await expect(hydrator.hydrate({ tenantId: 7, from: '2025-09-19', to: '2025-12-19' }))
      .rejects.toBeInstanceOf(HistoryOfflineError);
  });

  it('merges overlapping requests before asking the filtered feed', async () => {
    // Without range coalescing, an overlapping calendar gesture performs two
    // complete feed walks and stores two redundant coverage markers.
    const db = await freshDb();
    const requests: string[] = [];
    const transport: Transport = async (request) => {
      const query = request.query ?? {};
      requests.push(`${query.retain_completed_since}:${query.calendar_to}`);

      return { ...recorded.syncFirst, headers: { 'X-Tenant-Id': '7' } };
    };
    const hydrator = createHistoryHydrator(db, transport, () => true);

    await hydrator.hydrate([
      { tenantId: 7, from: '2025-09-19', to: '2025-12-19' },
      { tenantId: 7, from: '2025-12-01', to: '2026-03-19' },
    ]);

    expect(requests).toEqual(['2025-09-19:2026-03-19']);
  });

  it('rejects a reversed request before overlapping ranges can absorb it', async () => {
    // Coalescing first used to hide this invalid range behind the wider valid
    // request, so the caller received a successful but misleading hydration.
    const db = await freshDb();
    const hydrator = createHistoryHydrator(db, async () => recorded.syncFirst, () => true);

    await expect(hydrator.hydrate([
      { tenantId: 7, from: '2025-09-19', to: '2026-03-19' },
      { tenantId: 7, from: '2025-12-19', to: '2025-09-19' },
    ])).rejects.toThrow('History range starts after it ends');
  });
});
