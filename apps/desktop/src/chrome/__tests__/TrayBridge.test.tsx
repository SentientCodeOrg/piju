import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { world, GALA, TODAY } from '@piju/core/view/__tests__/world';
import { readFocusRun } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import { TrayBridge, type TrayFocusSnapshot } from '../TrayBridge';
import { setImageSource } from '../../rich/images';

const handlers = vi.hoisted(() => new Map<string, (event: { payload: any }) => void>());
const emit = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => {}));
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (name: string, handler: (event: { payload: any }) => void) => {
    handlers.set(name, handler); return () => handlers.delete(name);
  }, emitTo: emit,
}));
vi.mock('../../screens/workLabels', () => ({ desktopLocale: () => 'en' }));
let db: Db;
afterEach(async () => { cleanup(); await db?.close(); handlers.clear(); emit.mockClear(); });
const snapshot = () => emit.mock.calls.filter(call => call[1] === 'tray://focus').at(-1)?.[2] as TrayFocusSnapshot | undefined;
const send = async (action: string, extra = {}) => { await act(async () => { handlers.get('menu://tray-focus')!({ payload: { action, ...extra } }); }); };

it('runs the named task through the shared store, reopens the same run in app, and stops it', async () => {
  db = await world();
  const open = vi.fn();
  const changed = vi.fn();
  render(<TrayBridge db={db} today={TODAY} revision={0} lens={null} locked={false} onChanged={changed} onOpen={open} />);
  await send('focus', { tenantId: GALA, taskId: 6 });
  await waitFor(() => expect(snapshot()?.task?.id).toBe(6));
  expect(await readFocusRun(db)).toBeNull();
  await send('start');
  await waitFor(() => expect(snapshot()?.run?.taskId).toBe(6));
  const run = await readFocusRun(db);
  expect(run?.kind).toBe('focus');
  expect(changed).toHaveBeenCalled();
  await send('resume');
  await waitFor(() => expect(snapshot()?.task?.id).toBe(6));
  await send('app');
  expect(open).toHaveBeenCalledWith({ tenantId: GALA, taskId: 6 });
  expect((await readFocusRun(db))?.clientToken).toBe(run?.clientToken);
  await send('stop');
  await waitFor(() => expect(snapshot()?.run).toBeNull());
  expect(await readFocusRun(db)).toBeNull();
});

it('uses the local search projections and refuses focus writes while locked', async () => {
  db = await world();
  render(<TrayBridge db={db} today={TODAY} revision={0} lens={null} locked onChanged={() => {}} onOpen={() => {}} />);
  await act(async () => { handlers.get('menu://search-request')!({ payload: 'run' }); });
  await waitFor(() => expect(emit.mock.calls.some(call => call[1] === 'tray://search')).toBe(true));
  const found = emit.mock.calls.find(call => call[1] === 'tray://search')![2] as { query: string; tasks: unknown[]; notes: unknown[] };
  expect(found.query).toBe('run');
  expect(found.tasks.length).toBeGreaterThan(0);
  expect(found.notes.length).toBeGreaterThan(0);
  await send('focus', { tenantId: GALA, taskId: 6 });
  await waitFor(() => expect(snapshot()?.task?.id).toBe(6));
  await send('start');
  expect(await readFocusRun(db)).toBeNull();
});

it("sends the description's attachment images main resolved, after the first snapshot (phase I)", async () => {
  setImageSource(async (tenantId, id) => `asset://localhost/${tenantId}/${id}`);
  try {
    db = await world();
    await db.run('update tasks set description = ? where tenant_id = ? and id = ?', ['![hall](/attachments/5/preview)', GALA, 6]);
    render(<TrayBridge db={db} today={TODAY} revision={0} lens={null} locked={false} onChanged={() => {}} onOpen={() => {}} />);
    await send('focus', { tenantId: GALA, taskId: 6 });
    await waitFor(() => expect(snapshot()?.descriptionImages).toEqual({ 5: `asset://localhost/${GALA}/5` }));
    expect(snapshot()?.descriptionHtml).toContain('<img src="/attachments/5/preview"');
  } finally {
    setImageSource(null);
  }
});

it('persists description ticks and refuses a tick from a previously selected task', async () => {
  db = await world();
  await db.run('update tasks set description = ? where tenant_id = ? and id = ?', ['- [ ] Call first\n- [ ] Send notes', GALA, 6]);
  render(<TrayBridge db={db} today={TODAY} revision={0} lens={null} locked={false} onChanged={() => {}} onOpen={() => {}} />);
  await send('focus', { tenantId: GALA, taskId: 6 });
  await waitFor(() => expect(snapshot()?.descriptionHtml).toContain('Call first'));
  await send('tick', { tenantId: GALA, taskId: 6, stepId: 0 });
  await waitFor(() => expect(emit.mock.calls.some(call => call[1] === 'tray://description-ticked' && (call[2] as { ok: boolean }).ok)).toBe(true));
  expect((await db.all<{ description: string }>('select description from tasks where tenant_id = ? and id = ?', [GALA, 6]))[0].description).toBe('- [x] Call first\n- [ ] Send notes');
  await send('tick', { tenantId: GALA, taskId: 999, stepId: 1 });
  expect(emit.mock.calls.filter(call => call[1] === 'tray://description-ticked').at(-1)?.[2]).toMatchObject({ ok: false, taskId: 999 });
});


it('passes per-run minutes without changing preferences and restores a skipped card', async () => {
  db = await world();
  await db.run('update tasks set assigned_to = (select assigned_to from tasks where id = 6) where id = 7');
  render(<TrayBridge db={db} today={TODAY} revision={0} lens={null} locked={false} onChanged={() => {}} onOpen={() => {}} />);
  await send('focus', { tenantId: GALA, taskId: 6 });
  await waitFor(() => expect(snapshot()?.task?.id).toBe(6));
  for (const minutes of [4, 91, 5.5]) {
    await send('start', { minutes });
    expect(await readFocusRun(db)).toBeNull();
  }
  await send('start', { minutes: 45 });
  await waitFor(() => expect(snapshot()?.run?.minutes).toBe(45));
  expect(snapshot()?.minutes).toBe(25);
  await send('stop');
  await waitFor(() => expect(snapshot()?.run).toBeNull());
  await send('another');
  await waitFor(() => expect(snapshot()?.task?.id).not.toBe(6));
  expect(snapshot()?.hasPrevious).toBe(true);
  await send('previous');
  await waitFor(() => expect(snapshot()?.task?.id).toBe(6));
  await send('start', { minutes: null });
  await waitFor(() => expect(snapshot()?.run?.minutes).toBe(25));
});
