import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Transport, type WireRequest, type WireResponse } from '../types';
import {
  EDITING,
  PONG_WAIT,
  TYPING,
  authorise,
  channelFor,
  createLiveSocket,
  liveConfig,
  parseWhisper,
  type LiveConfig,
  type LiveWebSocket,
} from '../live';

class FakeSocket implements LiveWebSocket {
  static all: FakeSocket[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code?: number }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  sent: Array<Record<string, unknown>> = [];
  closed = false;

  readonly url: string;

  constructor(url: string) {
    this.url = url;
    FakeSocket.all.push(this);
  }

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }

  close() {
    this.closed = true;
  }

  serve(event: string, data: unknown, channel?: string) {
    this.onmessage?.({ data: JSON.stringify({ event, data, ...(channel ? { channel } : {}) }) });
  }

  establish(socketId = '1.2', activity = 30) {
    this.serve('pusher:connection_established', JSON.stringify({ socket_id: socketId, activity_timeout: activity }));
  }

  events(name: string) {
    return this.sent.filter((m) => m.event === name);
  }
}

const config: LiveConfig = { key: 'k3y', wsHost: 'web.piju.app', wsPort: 8080, wssPort: 443, forceTLS: true };
const flush = () => vi.advanceTimersByTimeAsync(0);

function setup(auth: (socketId: string, channel: string) => Promise<string | null> = async (id, ch) => `k3y:sig-${id}-${ch}`) {
  const heard: unknown[] = [];
  const asked: string[] = [];
  const live = createLiveSocket({
    config,
    authorise: (id, ch) => {
      asked.push(`${id} ${ch}`);

      return auth(id, ch);
    },
    WebSocket: FakeSocket,
    setTimer: (run, ms) => setTimeout(run, ms),
    clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
    onWhisper: (kind, spaceId, payload) => heard.push([kind, spaceId, payload]),
  });

  return { live, heard, asked, socket: () => FakeSocket.all[FakeSocket.all.length - 1] };
}

async function subscribed(space = 13) {
  const s = setup();
  s.live.join(space);
  s.socket().establish();
  await flush();
  s.socket().serve('pusher_internal:subscription_succeeded', '{}', channelFor(space));

  return s;
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.all = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the whisper', () => {
  it('keeps two positive numbers and nothing else', () => {
    expect(parseWhisper({ task_id: '7', by: 3, name: 'Mallory' })).toEqual({ task_id: 7, by: 3 });
    expect(parseWhisper('{"task_id":7,"by":3}')).toEqual({ task_id: 7, by: 3 });
    expect(parseWhisper('not json')).toBeNull();
    expect(parseWhisper({ task_id: 0, by: 3 })).toBeNull();
    expect(parseWhisper({ task_id: 7, by: -1 })).toBeNull();
    expect(parseWhisper({ task_id: 'x', by: 3 })).toBeNull();
    expect(parseWhisper([7, 3])).toBeNull();
    expect(parseWhisper(null)).toBeNull();
  });
});

describe('the two calls', () => {
  const answering = (response: WireResponse | Error) => {
    const asked: WireRequest[] = [];
    const transport: Transport = async (request) => {
      asked.push(request);
      if (response instanceof Error) throw response;

      return response;
    };

    return { transport, asked };
  };

  it('reads the config: null when live is off, undefined when it could not be asked', async () => {
    const live = { ...config, enabledTransports: ['ws', 'wss'], authEndpoint: '/broadcasting/auth' };
    const ok = answering({ status: 200, headers: {}, body: { live } });

    expect(await liveConfig(ok.transport)).toEqual(config);
    expect(ok.asked[0]).toMatchObject({ method: 'GET', path: '/api/v1/live' });
    expect(await liveConfig(answering({ status: 200, headers: {}, body: { live: null } }).transport)).toBeNull();
    expect(await liveConfig(answering({ status: 200, headers: {}, body: { live: { key: 'k' } } }).transport)).toBeNull();
    expect(await liveConfig(answering({ status: 500, headers: {}, body: '<html>' }).transport)).toBeUndefined();
    expect(await liveConfig(answering({ status: 200, headers: {}, body: '<html>' }).transport)).toBeUndefined();
    expect(await liveConfig(answering(new Error('offline')).transport)).toBeUndefined();
  });

  it('asks for a channel signature, null when refused', async () => {
    const ok = answering({ status: 200, headers: {}, body: { auth: 'k3y:abc' } });

    expect(await authorise(ok.transport, '1.2', 'private-task-space.13')).toBe('k3y:abc');
    expect(ok.asked[0]).toMatchObject({
      method: 'POST',
      path: '/api/v1/broadcasting/auth',
      body: { socket_id: '1.2', channel_name: 'private-task-space.13' },
    });
    expect(await authorise(answering({ status: 403, headers: {}, body: {} }).transport, '1.2', 'x')).toBeNull();
    expect(await authorise(answering(new Error('offline')).transport, '1.2', 'x')).toBeNull();
  });
});

describe('the socket', () => {
  it('connects lazily, to the Pusher v7 URL', () => {
    const { live } = setup();

    expect(FakeSocket.all).toHaveLength(0);
    live.join(13);
    live.join(13);
    expect(FakeSocket.all).toHaveLength(1);
    expect(FakeSocket.all[0].url).toBe('wss://web.piju.app:443/app/k3y?protocol=7&client=js&version=8.4.0&flash=false');
  });

  it('uses ws and wsPort without TLS', () => {
    const live = createLiveSocket({
      config: { ...config, forceTLS: false },
      authorise: async () => null,
      WebSocket: FakeSocket,
      setTimer: (run, ms) => setTimeout(run, ms),
      clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
      onWhisper: () => undefined,
    });
    live.join(1);
    expect(FakeSocket.all[0].url.startsWith('ws://web.piju.app:8080/app/k3y?')).toBe(true);
    live.close();
  });

  it('subscribes after connection_established with the signature for that socket id', async () => {
    const { live, socket, asked } = setup();
    live.join(13);
    await flush();
    expect(socket().events('pusher:subscribe')).toHaveLength(0);

    socket().establish('9.9');
    await flush();
    expect(asked).toEqual(['9.9 private-task-space.13']);
    expect(socket().events('pusher:subscribe')).toEqual([
      { event: 'pusher:subscribe', data: { channel: 'private-task-space.13', auth: 'k3y:sig-9.9-private-task-space.13' } },
    ]);

    live.join(14);
    await flush();
    expect(socket().events('pusher:subscribe')).toHaveLength(2);
  });

  it('whispers only on a confirmed channel, numbers only', async () => {
    const { live, socket } = setup();
    live.join(13);
    socket().establish();
    await flush();

    expect(live.whisper(13, TYPING, { task_id: 7, by: 3 })).toBe(false);
    socket().serve('pusher_internal:subscription_succeeded', '{}', 'private-task-space.13');
    expect(live.whisper(13, TYPING, { task_id: 7, by: 3, name: 'x' } as never)).toBe(true);
    expect(live.whisper(14, TYPING, { task_id: 7, by: 3 })).toBe(false);
    expect(socket().events('client-typing')).toEqual([
      { event: 'client-typing', channel: 'private-task-space.13', data: { task_id: 7, by: 3 } },
    ]);
  });

  it('hands on client-editing and client-typing, drops garbage and other events', async () => {
    const { socket, heard } = await subscribed(13);

    socket().serve('client-editing', { task_id: 7, by: '4' }, 'private-task-space.13');
    socket().serve('client-typing', '{"task_id":7,"by":5}', 'private-task-space.13');
    socket().serve('client-typing', 'garbage', 'private-task-space.13');
    socket().serve('client-typing', { task_id: 7, by: 0 }, 'private-task-space.13');
    socket().serve('client-typing', { task_id: 7, by: 5 }, 'private-task-space.99');
    socket().serve('client-shouting', { task_id: 7, by: 5 }, 'private-task-space.13');
    socket().serve('App\\Events\\TaskSpaceChanged', { space_id: 13 }, 'private-task-space.13');
    socket().onmessage?.({ data: '{{{' });

    expect(heard).toEqual([
      [EDITING, 13, { task_id: 7, by: 4 }],
      [TYPING, 13, { task_id: 7, by: 5 }],
    ]);
  });

  it('survives a listener that throws', async () => {
    const live = createLiveSocket({
      config,
      authorise: async () => 'k3y:s',
      WebSocket: FakeSocket,
      setTimer: (run, ms) => setTimeout(run, ms),
      clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
      onWhisper: () => {
        throw new Error('boom');
      },
    });
    live.join(13);
    FakeSocket.all[0].establish();
    await flush();
    FakeSocket.all[0].serve('pusher_internal:subscription_succeeded', '{}', 'private-task-space.13');
    expect(() => FakeSocket.all[0].serve('client-typing', { task_id: 7, by: 5 }, 'private-task-space.13')).not.toThrow();
    live.close();
  });

  it('answers a ping with a pong', async () => {
    const { socket } = await subscribed();
    socket().serve('pusher:ping', {});
    expect(socket().events('pusher:pong')).toHaveLength(1);
  });

  it('pings after activity_timeout of silence, and reconnects when no pong comes', async () => {
    const { socket } = await subscribed();
    const first = socket();

    await vi.advanceTimersByTimeAsync(29_000);
    first.serve('pusher:pong', {}); // any frame re-arms
    await vi.advanceTimersByTimeAsync(29_999);
    expect(first.events('pusher:ping')).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(first.events('pusher:ping')).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(PONG_WAIT);
    expect(first.closed).toBe(true);
    expect(FakeSocket.all).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('a pong in time keeps the socket', async () => {
    const { socket } = await subscribed();
    await vi.advanceTimersByTimeAsync(30_000);
    socket().serve('pusher:pong', {});
    await vi.advanceTimersByTimeAsync(PONG_WAIT);
    expect(socket().closed).toBe(false);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it('reconnects with capped backoff and re-subscribes with fresh auth', async () => {
    const { socket, asked, live } = await subscribed(13);

    socket().onclose?.({ code: 1006 });
    expect(live.whisper(13, TYPING, { task_id: 1, by: 2 })).toBe(false);
    await vi.advanceTimersByTimeAsync(999);
    expect(FakeSocket.all).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeSocket.all).toHaveLength(2);

    // Fails again before establishing: the wait doubles.
    socket().onclose?.({ code: 1006 });
    await vi.advanceTimersByTimeAsync(1999);
    expect(FakeSocket.all).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeSocket.all).toHaveLength(3);

    socket().establish('5.5');
    await flush();
    expect(asked).toEqual(['1.2 private-task-space.13', '5.5 private-task-space.13']);
    expect(socket().events('pusher:subscribe')[0]).toMatchObject({ data: { auth: 'k3y:sig-5.5-private-task-space.13' } });

    // Capped.
    for (let i = 0; i < 10; i++) {
      socket().onclose?.({ code: 1006 });
      await vi.advanceTimersByTimeAsync(30_000);
    }
    expect(FakeSocket.all).toHaveLength(13);
  });

  it('a socket that never says hello is dropped and retried', async () => {
    const { live } = setup();
    live.join(13);
    await vi.advanceTimersByTimeAsync(PONG_WAIT);
    expect(FakeSocket.all[0].closed).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('takes a pusher:error as information: the socket and its channel stay', async () => {
    const { socket, live } = await subscribed();
    for (const code of [4001, 4009, 4200, 4301, null]) socket().serve('pusher:error', { code, message: 'x' });
    expect(socket().closed).toBe(false);
    expect(live.whisper(13, TYPING, { task_id: 1, by: 2 })).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it('does not reconnect after a 4000-range close', async () => {
    const { socket } = await subscribed();
    socket().onclose?.({ code: 4001 });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('backs off after a 4200-range close, even when each new socket says hello', async () => {
    const { socket } = await subscribed();
    socket().onclose?.({ code: 4200 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSocket.all).toHaveLength(2);
    // Established but closed again before any channel is confirmed: the wait doubles, no 1 s loop.
    socket().establish();
    await flush();
    socket().onclose?.({ code: 4200 });
    await vi.advanceTimersByTimeAsync(1999);
    expect(FakeSocket.all).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeSocket.all).toHaveLength(3);
  });

  it('a 4009 in reply to a subscribe unjoins that channel alone, and the next join asks again', async () => {
    const { live, socket, asked } = setup();
    live.join(13);
    socket().establish();
    await flush();
    socket().serve('pusher_internal:subscription_succeeded', '{}', channelFor(13));
    live.join(14);
    await flush();
    socket().serve('pusher:error', { code: 4009, message: 'Connection is unauthorized' });
    expect(socket().closed).toBe(false);
    expect(live.whisper(13, TYPING, { task_id: 1, by: 2 })).toBe(true);
    socket().serve('pusher_internal:subscription_succeeded', '{}', channelFor(14));
    expect(live.whisper(14, TYPING, { task_id: 1, by: 2 })).toBe(false);

    live.join(14);
    await flush();
    expect(asked.filter((line) => line.endsWith(channelFor(14)))).toHaveLength(2);
    expect(socket().events('pusher:subscribe')).toHaveLength(3);
  });

  it('leaving unsubscribes, and the last leave closes the socket and every timer', async () => {
    const { live, socket } = await subscribed(13);
    live.join(14);
    await flush();

    live.leave(14);
    live.leave(14);
    expect(socket().events('pusher:unsubscribe')).toEqual([
      { event: 'pusher:unsubscribe', data: { channel: 'private-task-space.14' } },
    ]);
    expect(socket().closed).toBe(false);

    live.leave(13);
    expect(socket().closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaving during a reconnect wait cancels it', async () => {
    const { live, socket } = await subscribed(13);
    socket().onclose?.({ code: 1006 });
    live.leave(13);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it('a refused channel is unjoined, never retried on its own, and asked again by the next join', async () => {
    let answer: string | null = null;
    const { live, socket, asked } = setup(async () => answer);
    live.join(13);
    live.join(14);
    socket().establish();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(asked).toHaveLength(2);
    expect(socket().events('pusher:subscribe')).toHaveLength(0);
    expect(live.whisper(13, TYPING, { task_id: 1, by: 2 })).toBe(false);
    // Nothing left joined: the socket closed, and nothing comes back by itself.
    expect(socket().closed).toBe(true);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(asked).toHaveLength(2);

    answer = 'k3y:ok';
    live.join(13);
    expect(FakeSocket.all).toHaveLength(2);
    socket().establish();
    await flush();
    expect(asked).toHaveLength(3);
    expect(socket().events('pusher:subscribe')).toHaveLength(1);
  });

  it('an authorisation that throws is a refusal', async () => {
    const { live, socket } = setup(async () => {
      throw new Error('offline');
    });
    live.join(13);
    socket().establish();
    await flush();
    expect(socket().events('pusher:subscribe')).toHaveLength(0);
  });

  it('close() stops everything', async () => {
    const { live, socket } = await subscribed(13);
    live.close();
    expect(socket().closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
