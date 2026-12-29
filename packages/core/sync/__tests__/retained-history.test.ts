import { expect, it } from 'vitest';
import { freshDb } from '../../store/node';
import { cursorFor, knownHistoryRanges } from '../../store/store';
import { recorded } from '../../wire/__tests__/fixtures';
import type { SyncPage, Transport, WireResponse } from '../../wire/types';
import { hydrateHistory } from '../history';
import { sync, windowFor } from '../sync';

const range = { tenantId: 7, from: '2024-01-01', to: '2024-12-31' };

function server() {
  const first = recorded.syncFirst.body as SyncPage;
  let revoked = false;
  let reset = false;
  let member = true;
  let revision = 0;
  const transport: Transport = async (request): Promise<WireResponse> => {
    if (request.path === '/api/v1/workspaces') return {
      status: 200, headers: {}, body: { workspaces: member ? [{ id: 7, name: 'North', is_default: true }] : [] },
    };
    if (request.path !== '/api/v1/tasks/sync') return { status: 404, headers: {}, body: {} };
    const retained = !revoked && (request.query?.retain_completed_since ?? '') <= '2024-06-01';
    const body: SyncPage = {
      ...first, cursor: `revision-${++revision}`, reset, more: false,
      tasks: retained && (!request.query?.cursor || reset)
        ? [{ ...first.tasks[0], id: 202, title: 'Retained history', completed_at: '2024-06-01T12:00:00Z' }] : [],
      links: retained ? [{ task_id: 202, space_id: 1, section_id: null, rank: 'a', is_home: true }] : [],
      labels: retained ? [{ id: 42, space_id: 1, name: 'Historical label', color: null }] : [],
      label_links: retained ? [{ task_id: 202, label_id: 42 }] : [],
      attachments: retained ? [{ id: 50, task_id: 202, filename: 'old.pdf', original_name: 'old.pdf', mime_type: 'application/pdf', size_bytes: 3, created_at: '2024-06-01T12:00:00Z' }] : [],
      tombstones: { task: revoked ? [202] : [], space: [], section: [] },
    };
    return { status: 200, headers: { 'X-Tenant-Id': '7' }, body };
  };
  return { transport, revoke() { revoked = true; }, reset() { reset = true; }, removeMembership() { member = false; } };
}

it.each([false, true])('keeps hydrated relationships on a normal retention pull (reset=%s) while honoring revocation', async reset => {
  const db = await freshDb();
  const remote = server();
  try {
    const options = { pullOnly: true, retention: windowFor('2026-09-19') };
    await sync(db, remote.transport, options);
    await hydrateHistory(db, remote.transport, range);
    if (reset) remote.reset();
    await sync(db, remote.transport, options);
    expect(await db.all('select id from tasks')).toEqual([{ id: 202 }]);
    expect(await db.all('select task_id from links')).toEqual([{ task_id: 202 }]);
    expect(await db.all('select label_id from label_links')).toEqual([{ label_id: 42 }]);
    expect(await db.all('select name from labels')).toEqual([{ name: 'Historical label' }]);
    expect(await db.all('select id from attachments')).toEqual([{ id: 50 }]);
    expect(await knownHistoryRanges(db, 7)).toEqual([{ from: '2024-01-01', to: '2024-12-31' }]);

    remote.revoke();
    await sync(db, remote.transport, options);
    for (const table of ['tasks', 'links', 'label_links', 'labels', 'attachments']) {
      expect(await db.all(`select * from ${table}`)).toEqual([]);
    }
    remote.removeMembership();
    await sync(db, remote.transport, options);
    expect(await knownHistoryRanges(db, 7)).toEqual([]);
  } finally { await db.close(); }
});

it('preserves the reconciliation cursor when hydrating a separate history walk', async () => {
  const db = await freshDb();
  const remote = server();
  try {
    await sync(db, remote.transport, { pullOnly: true, retention: windowFor('2026-09-19') });
    expect(await cursorFor(db, 7)).toBe('revision-1');
    await hydrateHistory(db, remote.transport, range);
    // Otherwise a cursorless history walk can hide previously known spaces
    // from the next feed's revocation/tombstone comparison.
    expect(await cursorFor(db, 7)).toBe('revision-1');
    await hydrateHistory(db, remote.transport, { tenantId: 7, from: '2025-01-01', to: '2025-12-31' });
    expect(await db.all('select task_id from links')).toEqual([{ task_id: 202 }]);
    expect(await db.all('select id from attachments')).toEqual([{ id: 50 }]);
  } finally { await db.close(); }
});
