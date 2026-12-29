import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transport } from '@piju/core/wire/types';

const app = vi.hoisted(() => ({ state: 'active', handlers: new Set<(next: string) => void>() }));
vi.mock('react-native', () => ({
  AppState: {
    get currentState() { return app.state; },
    addEventListener: (_type: string, handler: (next: string) => void) => { app.handlers.add(handler); return { remove: () => app.handlers.delete(handler) }; },
  },
}));

const editorOf = vi.hoisted(() => vi.fn(async () => ({ engine: 'rich', collab: 'off' })));
vi.mock('@piju/core/wire/collab', async (real) => ({ ...await real<object>(), editorOf }));

import { configureLive, LEAVE_GRACE, livePort, originOf } from '../socket';

class FakeSocket {
  static all: FakeSocket[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  sent: Record<string, unknown>[] = [];
  closed = false;
  url: string;
  options?: { headers: Record<string, string> };
  constructor(url: string, _protocols?: unknown, options?: { headers: Record<string, string> }) { this.url = url; this.options = options; FakeSocket.all.push(this); }
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close() { this.closed = true; }
  hear(message: object) { this.onmessage?.({ data: JSON.stringify(message) }); }
}

const LIVE = { key: 'k', wsHost: 'web.piju.app', wsPort: 80, wssPort: 443, forceTLS: true };
const transport: Transport = vi.fn(async ({ path }) => path === '/api/v1/live'
  ? { status: 200, body: { live: LIVE } } : { status: 200, body: { auth: 'k:sig' } }) as unknown as Transport;

const settle = () => vi.advanceTimersByTimeAsync(0);
const frames = (socket: FakeSocket, event: string) => socket.sent.filter(frame => frame.event === event);
const move = (next: string) => { app.state = next; app.handlers.forEach(handler => handler(next)); };
const asks = (t: Transport) => vi.mocked(t).mock.calls.filter(([request]) => request.path === '/api/v1/live').length;

/** Every watch a test makes is stopped after it: rooms outlive a reconfigure, so they would leak into the next test. */
let stops: (() => void)[] = [];
const watch = (spaceId: number, listener: Parameters<typeof livePort.watch>[1] = () => undefined) => {
  const stop = livePort.watch(spaceId, listener);
  stops.push(stop);
  return stop;
};

/** Connects the newest socket and lets it subscribe. */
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
  app.state = 'active';
  vi.mocked(transport).mockClear();
  vi.stubGlobal('WebSocket', FakeSocket);
  configureLive(transport, 'https://piju.test/some/path');
});
afterEach(async () => {
  stops.forEach(stop => stop());
  await vi.advanceTimersByTimeAsync(LEAVE_GRACE);
  configureLive(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the phone live socket', () => {
  it('names the pairing\'s server as the Origin, through RN\'s headers argument', async () => {
    watch(7, () => undefined);
    const socket = await connected();
    expect(socket.url).toContain('wss://web.piju.app:443/app/k');
    expect(socket.options).toEqual({ headers: { Origin: 'https://piju.test' } });
    expect(frames(socket, 'pusher:subscribe')).toEqual([{ event: 'pusher:subscribe', data: { channel: 'private-task-space.7', auth: 'k:sig' } }]);
  });

  it('reads an origin without `new URL`', () => {
    expect(originOf('http://10.0.2.2:8080/')).toBe('http://10.0.2.2:8080');
    expect(originOf('https://piju.test')).toBe('https://piju.test');
    expect(originOf('')).toBe('');
  });

  it('joins nothing while the app is not active, and joins on return', async () => {
    app.state = 'background';
    configureLive(null);
    configureLive(transport, 'https://piju.test');
    watch(7, () => undefined);
    await settle();
    expect(FakeSocket.all).toHaveLength(0);

    move('active');
    const socket = await connected();
    expect(frames(socket, 'pusher:subscribe')).toHaveLength(1);
  });

  it('closes at once on background, whispers nothing then, and re-joins what is still watched on return', async () => {
    const heard = vi.fn();
    watch(7, heard);
    const first = await connected();
    first.hear({ event: 'pusher_internal:subscription_succeeded', channel: 'private-task-space.7', data: '{}' });
    expect(livePort.whisper(7, 'typing', { task_id: 1, by: 2 })).toBe(true);

    move('background');
    await settle();
    expect(first.closed).toBe(true);
    expect(livePort.whisper(7, 'typing', { task_id: 1, by: 2 })).toBe(false);

    move('active');
    const second = await connected();
    expect(second).not.toBe(first);
    expect(frames(second, 'pusher:subscribe')).toEqual([{ event: 'pusher:subscribe', data: { channel: 'private-task-space.7', auth: 'k:sig' } }]);
    second.hear({ event: 'pusher_internal:subscription_succeeded', channel: 'private-task-space.7', data: '{}' });
    second.hear({ event: 'client-typing', channel: 'private-task-space.7', data: JSON.stringify({ task_id: 5, by: 3 }) });
    expect(heard).toHaveBeenCalledWith('typing', { task_id: 5, by: 3 });
    // The config was read once for the session, not on every foreground.
    expect(vi.mocked(transport).mock.calls.filter(([request]) => request.path === '/api/v1/live')).toHaveLength(1);
  });

  it('stays on iOS\'s inactive (a banner, the app switcher) and leaves only on background', async () => {
    watch(7);
    const socket = await connected();
    socket.hear({ event: 'pusher_internal:subscription_succeeded', channel: 'private-task-space.7', data: '{}' });
    move('inactive');
    await settle();
    expect(socket.closed).toBe(false);
    expect(livePort.whisper(7, 'typing', { task_id: 1, by: 2 })).toBe(true);
    move('background');
    await settle();
    expect(socket.closed).toBe(true);
  });

  it('asks for the config again on the next foreground when the last ask failed', async () => {
    let up = false;
    const flaky = vi.fn(async ({ path }: { path: string }) => {
      if (!up) return { status: 503, body: 'down' };
      return path === '/api/v1/live' ? { status: 200, body: { live: LIVE } } : { status: 200, body: { auth: 'k:sig' } };
    }) as unknown as Transport;
    configureLive(flaky, 'https://piju.test');
    watch(7);
    await settle();
    expect(FakeSocket.all).toHaveLength(0);

    up = true;
    move('background');
    move('active');
    const socket = await connected();
    expect(asks(flaky)).toBe(2);
    expect(frames(socket, 'pusher:subscribe')).toHaveLength(1);
  });

  it('joins a watch made before the session was configured, once it is', async () => {
    configureLive(null);
    watch(7);
    await settle();
    expect(FakeSocket.all).toHaveLength(0);
    configureLive(transport, 'https://piju.test');
    const socket = await connected();
    expect(frames(socket, 'pusher:subscribe')).toEqual([{ event: 'pusher:subscribe', data: { channel: 'private-task-space.7', auth: 'k:sig' } }]);
  });

  it('leaves LEAVE_GRACE after the last watcher stops', async () => {
    const stop = watch(7, () => undefined);
    const socket = await connected();
    stop();
    await vi.advanceTimersByTimeAsync(LEAVE_GRACE - 1);
    expect(frames(socket, 'pusher:unsubscribe')).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(socket.closed).toBe(true);
  });

  it('asks the editor switch (plan M6) at each new session, so the first note opens knowing it', () => {
    editorOf.mockClear();
    configureLive(null);
    expect(editorOf).not.toHaveBeenCalled();
    configureLive(transport, 'https://piju.test');
    configureLive(transport, 'https://piju.test');
    expect(editorOf.mock.calls).toEqual([[transport]]);
  });

  it('is silent with no transport', async () => {
    configureLive(null);
    watch(7, () => undefined);
    await settle();
    expect(FakeSocket.all).toHaveLength(0);
    expect(livePort.whisper(7, 'typing', { task_id: 1, by: 2 })).toBe(false);
  });
});
