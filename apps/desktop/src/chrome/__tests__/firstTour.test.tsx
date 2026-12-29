import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readMark, storedWorkspaces, writeMark } from '@piju/core/store/store';
import { IDEMPOTENCY_HEADER, type Transport } from '@piju/core/wire/types';
import { localDb } from '../../views/__tests__/fixture';
import { TOUR_MARK, useFirstTour } from '../firstTour';

const startTour = vi.hoisted(() => vi.fn());
vi.mock('../../../../../resources/js/web/tour/tourStore', () => ({ startTour }));

type LocalDb = Awaited<ReturnType<typeof localDb>>;

const server = (first: boolean, status = 200) => vi.fn(async () => ({ status, headers: {}, body: { success: true, first } })) as unknown as Transport & ReturnType<typeof vi.fn>;

/** The app opening on this store: before its first pull, then after it. */
function launch(db: LocalDb, transport: Transport) {
  return renderHook(({ syncedAt }: { syncedAt: string | null }) => useFirstTour({ db, transport, online: true, syncedAt }), { initialProps: { syncedAt: null as string | null } });
}

/** A store nothing was ever pulled into, and the pull that names its workspaces. */
async function emptied(db: LocalDb) {
  const held = await storedWorkspaces(db);
  await db.run('delete from workspaces', []);

  return {
    rows: held.length,
    put: async () => {
      for (const one of held) await db.run('insert into workspaces (tenant_id, name, is_default, image) values (?,?,?,?)', [one.tenantId, one.name, one.isDefault ? 1 : 0, one.image ?? null]);
    },
  };
}

beforeEach(() => { startTour.mockClear(); });
afterEach(cleanup);

describe('the first-run walkthrough on this device', () => {
  it('waits for the first pull, then starts once and settles the device', async () => {
    const db = await localDb();
    const { rows, put } = await emptied(db);
    const transport = server(true);
    const app = launch(db, transport);

    await waitFor(async () => expect(await readMark(db, TOUR_MARK)).toBeTruthy());
    const key = await readMark(db, TOUR_MARK);
    expect(transport).not.toHaveBeenCalled();

    expect(rows).toBeGreaterThan(0);
    await put(); // the pull itself must not make this look like an old device
    app.rerender({ syncedAt: '2026-12-22T10:00:00Z' });
    await waitFor(() => expect(startTour).toHaveBeenCalledOnce());
    expect(transport.mock.calls[0]?.[0]).toMatchObject({ method: 'POST', path: '/api/v1/tour', body: { surface: 'desktop' }, headers: { [IDEMPOTENCY_HEADER]: key } });
    await waitFor(async () => expect(await readMark(db, TOUR_MARK)).toBe('seen'));

    app.rerender({ syncedAt: '2026-12-22T10:05:00Z' });
    await new Promise(done => setTimeout(done, 20));
    expect(transport).toHaveBeenCalledOnce();
  });

  it('never interrupts a device that already held work, even one whose update has just dropped its cursors', async () => {
    const db = await localDb();
    await db.run('delete from cursors', []);
    const transport = server(true);
    launch(db, transport).rerender({ syncedAt: '2026-12-22T10:00:00Z' });

    await waitFor(async () => expect(await readMark(db, TOUR_MARK)).toBe('seen'));
    expect(startTour).not.toHaveBeenCalled();
  });

  it('stays quiet when the account has already seen it on another computer', async () => {
    const db = await localDb();
    await writeMark(db, TOUR_MARK, 'owed');
    launch(db, server(false)).rerender({ syncedAt: '2026-12-22T10:00:00Z' });

    await waitFor(async () => expect(await readMark(db, TOUR_MARK)).toBe('seen'));
    expect(startTour).not.toHaveBeenCalled();
  });

  it('asks again on the next sync when the server did not answer', async () => {
    const db = await localDb();
    await writeMark(db, TOUR_MARK, 'owed');
    const transport = server(true, 503);
    launch(db, transport).rerender({ syncedAt: '2026-12-22T10:00:00Z' });

    await waitFor(() => expect(transport).toHaveBeenCalled());
    expect(await readMark(db, TOUR_MARK)).toBe('owed');
    expect(startTour).not.toHaveBeenCalled();
  });

  it('waits while the reader is typing, and starts on the next sync', async () => {
    const db = await localDb();
    await writeMark(db, TOUR_MARK, 'owed');
    const transport = server(true);
    const box = document.body.appendChild(document.createElement('input'));
    box.focus();
    const app = launch(db, transport);
    app.rerender({ syncedAt: '2026-12-22T10:00:00Z' });
    await new Promise(done => setTimeout(done, 30));
    expect(transport).not.toHaveBeenCalled();

    box.remove();
    app.rerender({ syncedAt: '2026-12-22T10:05:00Z' });
    await waitFor(() => expect(startTour).toHaveBeenCalledOnce());
  });
});
