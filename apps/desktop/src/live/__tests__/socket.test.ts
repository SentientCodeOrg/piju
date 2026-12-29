import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transport } from '@piju/core/wire/types';
import { configureLive, LEAVE_GRACE, livePort } from '../socket';

class FakeSocket {
  static all: FakeSocket[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  sent: Record<string, unknown>[] = [];
  closed = false;
  constructor(public url: string) { FakeSocket.all.push(this); }
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close() { this.closed = true; }
  hear(message: object) { this.onmessage?.({ data: JSON.stringify(message) }); }
}

const LIVE = { key: 'k', wsHost: 'web.piju.app', wsPort: 80, wssPort: 443, forceTLS: true };
const transport: Transport = vi.fn(async ({ path }) => path === '/api/v1/live'
  ? { status: 200, body: { live: LIVE } } : { status: 200, body: { auth: 'k:sig' } }) as unknown as Transport;

const settle = () => vi.advanceTimersByTimeAsync(0);
const asks = (t: Transport) => vi.mocked(t).mock.calls.filter(([request]) => request.path === '/api/v1/live').length;

/** Every watch a test makes is stopped after it: rooms outlive a reconfigure, so they would leak into the next test. */
let stops: (() => void)[] = [];
const watch = (spaceId: number, listener: Parameters<typeof livePort.watch>[1] = () => undefined) => {
  const stop = livePort.watch(spaceId, listener);
  stops.push(stop);
  return stop;
};
const frames = (socket: FakeSocket, event: string) => socket.sent.filter(frame => frame.event === event);

/** Connects, and subscribes to the channels the socket asks for. */
async function connected(): Promise<FakeSocket> {
  await settle();
  const socket = FakeSocket.all.at(-1)!;
  socket.hear({ event: 'pusher:connection_established', data: JSON.stringify({ socket_id: '1.2', activity_timeout: 120 }) });
  await settle();
  return socket;
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.all = [];
  stops = [];
  vi.mocked(transport).mockClear();
  vi.stubGlobal('WebSocket', FakeSocket);
  configureLive(transport);
});
afterEach(async () => {
  stops.forEach(stop => stop());
  await vi.advanceTimersByTimeAsync(LEAVE_GRACE);
  configureLive(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the desktop live socket', () => {
  it('connects on the first watch and subscribes to the space\'s private channel', async () => {
    watch(7, () => undefined);
    const socket = await connected();
    expect(socket.url).toContain('wss://web.piju.app:443/app/k');
    expect(frames(socket, 'pusher:subscribe')).toEqual([{ event: 'pusher:subscribe', data: { channel: 'private-task-space.7', auth: 'k:sig' } }]);
  });

  it('leaves only LEAVE_GRACE after the last watcher stops, and closes the socket then', async () => {
    const stop = watch(7, () => undefined);
    const socket = await connected();
    stop();
    await vi.advanceTimersByTimeAsync(LEAVE_GRACE - 1);
    expect(frames(socket, 'pusher:unsubscribe')).toHaveLength(0);
    expect(socket.closed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(frames(socket, 'pusher:unsubscribe')).toHaveLength(1);
    expect(socket.closed).toBe(true);
  });

  it('keeps the subscription when another task of the same board is opened inside the grace', async () => {
    const stop = watch(7, () => undefined);
    const socket = await connected();
    stop();
    await vi.advanceTimersByTimeAsync(LEAVE_GRACE / 2);
    watch(7, () => undefined);
    await vi.advanceTimersByTimeAsync(LEAVE_GRACE * 2);
    expect(frames(socket, 'pusher:unsubscribe')).toHaveLength(0);
    expect(frames(socket, 'pusher:subscribe')).toHaveLength(1);
    expect(socket.closed).toBe(false);
  });

  it('hands a whisper on the channel to that space\'s watchers and sends one back once subscribed', async () => {
    const heard = vi.fn();
    watch(7, heard);
    const socket = await connected();
    socket.hear({ event: 'pusher_internal:subscription_succeeded', channel: 'private-task-space.7', data: '{}' });
    socket.hear({ event: 'client-typing', channel: 'private-task-space.7', data: JSON.stringify({ task_id: 3, by: 502 }) });
    expect(heard).toHaveBeenCalledWith('typing', { task_id: 3, by: 502 });
    expect(livePort.whisper(7, 'typing', { task_id: 3, by: 1 })).toBe(true);
    expect(frames(socket, 'client-typing')).toHaveLength(1);
    expect(livePort.whisper(8, 'typing', { task_id: 3, by: 1 })).toBe(false);
  });

  it('asks again after a failed config read, but keeps a real "live is off"', async () => {
    let up = false;
    const flaky = vi.fn(async ({ path }: { path: string }) => {
      if (!up) throw new Error('offline');
      return path === '/api/v1/live' ? { status: 200, body: { live: LIVE } } : { status: 200, body: { auth: 'k:sig' } };
    }) as unknown as Transport;
    configureLive(flaky);
    watch(7);
    await settle();
    expect(FakeSocket.all).toHaveLength(0);

    up = true;
    watch(8);
    const socket = await connected();
    expect(asks(flaky)).toBe(2);
    expect(frames(socket, 'pusher:subscribe').map(frame => (frame.data as { channel: string }).channel).sort())
      .toEqual(['private-task-space.7', 'private-task-space.8']);

    const off = vi.fn(async () => ({ status: 200, body: { live: null } })) as unknown as Transport;
    configureLive(off);
    watch(9);
    watch(10);
    await settle();
    expect(asks(off)).toBe(1);
  });

  it('keeps who watches across a reconfigure and joins them on the new socket', async () => {
    const heard = vi.fn();
    configureLive(null);
    watch(7, heard);
    await settle();
    expect(FakeSocket.all).toHaveLength(0);

    configureLive(transport);
    const first = await connected();
    expect(frames(first, 'pusher:subscribe')).toHaveLength(1);

    const next: Transport = request => transport(request);
    configureLive(next);
    await settle();
    expect(first.closed).toBe(true);
    const second = await connected();
    expect(second).not.toBe(first);
    expect(frames(second, 'pusher:subscribe')).toEqual([{ event: 'pusher:subscribe', data: { channel: 'private-task-space.7', auth: 'k:sig' } }]);
    second.hear({ event: 'pusher_internal:subscription_succeeded', channel: 'private-task-space.7', data: '{}' });
    second.hear({ event: 'client-typing', channel: 'private-task-space.7', data: JSON.stringify({ task_id: 3, by: 502 }) });
    expect(heard).toHaveBeenCalledWith('typing', { task_id: 3, by: 502 });
  });

  it('is silent when live is off: no socket is made', async () => {
    configureLive(vi.fn(async () => ({ status: 200, body: { live: null } })) as unknown as Transport);
    watch(7, () => undefined);
    await settle();
    expect(FakeSocket.all).toHaveLength(0);
  });
});
