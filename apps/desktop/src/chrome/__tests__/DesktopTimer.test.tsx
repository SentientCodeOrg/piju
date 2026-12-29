import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Transport } from '@piju/core/wire/types';
import { DesktopTimerHost, useDesktopTimer, type TrayTimerSnapshot } from '../DesktopTimer';

const native = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => {}));
const emit = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => {}));
const handlers = vi.hoisted(() => new Map<string, (event: { payload: any }) => void>());
vi.mock('@tauri-apps/api/core', () => ({ invoke: native }));
vi.mock('@tauri-apps/api/event', () => ({ emitTo: emit, listen: async (name: string, handler: (event: { payload: any }) => void) => {
  handlers.set(name, handler); return () => { if (handlers.get(name) === handler) handlers.delete(name); };
} }));
afterEach(() => { cleanup(); native.mockClear(); emit.mockClear(); handlers.clear(); });
const snapshot = () => emit.mock.calls.filter(call => call[1] === 'tray://timer').at(-1)?.[2] as TrayTimerSnapshot;
const send = async (action: string | { action: string; taskId?: number }) => { await act(async () => { handlers.get('menu://tray-timer')!({ payload: action }); }); };
function Controls() {
  const timer = useDesktopTimer()!;
  return <><button onClick={() => timer.start(6, 'Draft')}>Start</button><output>{timer.run?.title ?? 'Idle'}</output></>;
}

it('shares a started clock with native, accepts menu-bar pause/resume/stop, and clears on unmount', async () => {
  const started = new Date().toISOString();
  const transport: Transport = vi.fn(async request => ({ status: 200, headers: {}, body: request.method === 'GET' ? { run: null } : {
    timer: { task_id: 6, started_at: started, elapsed_seconds: 120, paused: request.path.endsWith('/pause') },
  } }));
  const onOpen = vi.fn();
  const view = render(<DesktopTimerHost transport={transport} online revision={0} onChanged={() => {}} onOpen={onOpen}><Controls /></DesktopTimerHost>);
  await waitFor(() => expect(transport).toHaveBeenCalledWith(expect.objectContaining({ path: '/api/v1/timer/current' })));
  fireEvent.click(screen.getByText('Start'));
  await waitFor(() => expect(snapshot().run?.title).toBe('Draft'));
  expect(native).toHaveBeenCalledWith('timer_schedule', expect.objectContaining({ schedule: expect.objectContaining({ elapsedSeconds: 120, paused: false }) }));
  await send('pause');
  await waitFor(() => expect(snapshot().run?.paused).toBe(true));
  await send('pause');
  await waitFor(() => expect(snapshot().run?.paused).toBe(false));
  await send('app');
  expect(onOpen).toHaveBeenCalledWith(6);
  await send('stop');
  await waitFor(() => expect(snapshot().run).toBeNull());
  expect(transport).toHaveBeenCalledWith(expect.objectContaining({ path: '/api/v1/timer/stop', body: expect.objectContaining({ started_at: started, minutes: 2 }) }));
  view.unmount();
  expect(native).toHaveBeenLastCalledWith('timer_schedule', expect.objectContaining({ schedule: null }));
});

it('restores the server clock and keeps its time baseline while offline, refusing menu writes', async () => {
  const transport: Transport = vi.fn(async () => ({ status: 200, headers: {}, body: { run: {
    task_id: 6, started_at: new Date().toISOString(), elapsed_seconds: 150, title: 'Restored', can_stop: true, can_discard: true, paused: false,
  } } }));
  const props = { transport, revision: 0, onChanged: vi.fn(), onOpen: vi.fn(), children: <Controls /> };
  const view = render(<DesktopTimerHost {...props} online />);
  await waitFor(() => expect(snapshot().run?.title).toBe('Restored'));
  const observed = snapshot().observedAt;
  view.rerender(<DesktopTimerHost {...props} online={false} />);
  expect(snapshot().observedAt).toBe(observed);
  expect(snapshot().online).toBe(false);
  await send('pause');
  await send('stop');
  expect(transport).toHaveBeenCalledTimes(1);
  await send('request');
  expect(snapshot().run?.elapsedSeconds).toBe(150);
});

it.each(['Home', 'Plan'])('publishes clocks started by the actual %s block control', async surface => {
  const { world, TODAY } = await import('@piju/core/view/__tests__/world');
  const { HomeToday, useHomeToday } = await import('../../views/HomeToday');
  const { Plan } = await import('../../views/Plan');
  const db = await world();
  await db.run('insert into time_blocks (tenant_id,id,task_id,block_date,start_time,duration_minutes) values (1,71,6,?,?,60)', [TODAY, '09:00']);
  const transport: Transport = vi.fn(async request => ({ status: 200, headers: {}, body: request.method === 'GET' ? { run: null } : {
    timer: { task_id: 6, started_at: new Date().toISOString(), elapsed_seconds: 0, paused: false },
  } }));
  const noOp = () => {};
  const tasks: never[] = [];
  function LocalToday() {
    const { card } = useHomeToday({ db, tasks, today: TODAY, now: 540, lens: null, revision: 0, online: false, shown: true });
    return <HomeToday card={card} onOpenTask={noOp} onOpenPlan={noOp} onOpenEvent={noOp} />;
  }
  try {
    render(<DesktopTimerHost db={db} transport={transport} online revision={0} onChanged={noOp} onOpen={noOp}>
      {surface === 'Plan' ? <Plan db={db} today={TODAY} lens={null} revision={0} locked={false} onDay={noOp} onOpenTask={noOp}
        onBook={async () => -1} onBlock={async () => null} /> : <LocalToday />}
    </DesktopTimerHost>);
    fireEvent.click(await screen.findByRole('button', { name: 'Start the clock on this' }));
    await waitFor(() => expect(snapshot().run).toMatchObject({ taskId: 6, title: 'Draft the running order' }));
    expect(transport).toHaveBeenCalledWith(expect.objectContaining({ path: '/api/v1/tasks/6/timer/start' }));
    await waitFor(() => expect(snapshot().spaceName).toBeTruthy());
    expect(native).toHaveBeenCalledWith('timer_schedule', expect.objectContaining({ schedule: expect.objectContaining({ elapsedSeconds: 0, paused: false }) }));
  } finally { cleanup(); await db.close(); }
});

it('persists recent clocks per database and removes recents without deleting recorded time', async () => {
  const { world } = await import('@piju/core/view/__tests__/world');
  const { readMark } = await import('@piju/core/store/store');
  const db = await world();
  await db.run('insert into time_entries (tenant_id,id,task_id,user_id,minutes) values (1,901,6,1,12)');
  const transport: Transport = vi.fn(async request => ({ status: 200, headers: {}, body: request.method === 'GET' ? { run: null } : {
    timer: { task_id: 6, started_at: new Date().toISOString(), elapsed_seconds: 0, paused: false },
  } }));
  const props = { db, transport, online: true, revision: 0, onChanged: vi.fn(), onOpen: vi.fn(), children: <Controls /> };
  try {
    let view = render(<DesktopTimerHost {...props} />);
    await waitFor(() => expect(transport).toHaveBeenCalled());
    fireEvent.click(screen.getByText('Start'));
    await waitFor(() => expect(snapshot().recents?.[0]).toMatchObject({ taskId: 6, title: 'Draft' }));
    await waitFor(async () => expect(JSON.parse((await readMark(db, 'desktop-timer-recents'))!)).toHaveLength(1));
    await send('stop');
    await waitFor(() => expect(snapshot().run).toBeNull());
    view.unmount();
    view = render(<DesktopTimerHost {...props} online={false} />);
    await waitFor(() => expect(snapshot().recents).toHaveLength(1));
    const writes = vi.mocked(transport).mock.calls.length;
    await send({ action: 'start', taskId: 6 });
    expect(transport).toHaveBeenCalledTimes(writes);
    await send({ action: 'remove', taskId: 6 });
    await waitFor(async () => expect(JSON.parse((await readMark(db, 'desktop-timer-recents'))!)).toEqual([]));
    expect(await db.get('select minutes from time_entries where id = 901')).toEqual({ minutes: 12 });
    view.unmount();
    await db.alone([{ sql: 'update marks set at = ? where name = ?', params: [JSON.stringify([{ taskId: 6, title: 'Draft', spaceName: 'Gala', startedAt: '2026-09-27' }]), 'desktop-timer-recents'] }]);
    view = render(<DesktopTimerHost {...props} />);
    await waitFor(() => expect(snapshot().recents).toHaveLength(1));
    await send({ action: 'start', taskId: 999 });
    expect(snapshot().run).toBeNull();
    await send({ action: 'start', taskId: 6 });
    await waitFor(() => expect(snapshot().run?.taskId).toBe(6));
    await send('stop');
    await waitFor(() => expect(snapshot().run).toBeNull());
    await send({ action: 'clear' });
    await waitFor(async () => expect(JSON.parse((await readMark(db, 'desktop-timer-recents'))!)).toEqual([]));
    expect(await db.get('select minutes from time_entries where id = 901')).toEqual({ minutes: 12 });
    view.unmount();
  } finally { cleanup(); await db.close(); }
});
