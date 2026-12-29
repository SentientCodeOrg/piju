/**
 * `BridgeSocket` against the provider's own use of a socket (plan §4.3 of
 * `dev-docs/2026-10-06-phone-live-editing-plan.md`): what it posts, what it
 * tells its listeners, and in which order.
 */
import { describe, expect, it } from 'vitest';
import type { FromPage } from '../../src/ui/editor/bridge';
import { bridgeSockets, fromB64, toB64 } from '../bridgeSocket';

function sockets(changed?: () => void) {
  const posted: FromPage[] = [];
  const { Socket, heard, closing } = bridgeSockets((message) => posted.push(message), changed);

  return { Socket, heard, closing, posted };
}

describe('frames as base64', () => {
  it('round-trips every byte, across the 32k chunks', () => {
    const bytes = new Uint8Array(100_003).map((_, i) => (i * 31 + 7) % 256);

    expect(new Uint8Array(fromB64(toB64(bytes)))).toEqual(bytes);
    expect(toB64(new Uint8Array([0, 1, 2]))).toBe('AAEC');
    expect(fromB64('')).toEqual(new ArrayBuffer(0));
  });
});

describe('BridgeSocket', () => {
  it('asks native to open the url, and is CONNECTING until the relay says open', () => {
    const { Socket, heard, posted } = sockets();
    const socket = new Socket('wss://web.piju.app/collab/ws');
    const opened: unknown[] = [];

    socket.addEventListener('open', (event) => opened.push(event));

    expect(posted).toEqual([{ type: 'sockOpen', id: 1, url: 'wss://web.piju.app/collab/ws' }]);
    expect(socket.readyState).toBe(0);
    expect(socket.binaryType).toBe('arraybuffer');
    heard({ type: 'sock', id: 1, ev: 'open' });
    expect(socket.readyState).toBe(1);
    expect(opened).toHaveLength(1);
  });

  it('posts a frame at once while OPEN, and drops one while it is not (the provider queues those)', () => {
    const { Socket, heard, posted } = sockets();
    const socket = new Socket('wss://x/');

    socket.send(new Uint8Array([1]));
    expect(posted).toHaveLength(1);
    heard({ type: 'sock', id: 1, ev: 'open' });
    socket.send(new Uint8Array([0, 1, 2]));
    socket.send(new Uint8Array([0, 1, 2]).buffer);

    expect(posted.slice(1)).toEqual([{ type: 'sockSend', id: 1, b64: 'AAEC' }, { type: 'sockSend', id: 1, b64: 'AAEC' }]);
    heard({ type: 'sock', id: 1, ev: 'close', code: 1006, reason: '' });
    socket.send(new Uint8Array([9]));
    expect(posted).toHaveLength(3);
  });

  it('hands each frame to the listeners as an ArrayBuffer, one event per frame, in arrival order', () => {
    const { Socket, heard } = sockets();
    const socket = new Socket('wss://x/');
    const got: number[][] = [];

    socket.addEventListener('message', (event) => got.push([...new Uint8Array((event as { data: ArrayBuffer }).data)]));
    heard({ type: 'sock', id: 1, ev: 'open' });
    heard({ type: 'sock', id: 1, ev: 'message', b64: [toB64(new Uint8Array([1])), toB64(new Uint8Array([2, 3])), toB64(new Uint8Array([4]))] });

    expect(got).toEqual([[1], [2, 3], [4]]);
  });

  it('close(): says sockClose once, closing meanwhile, and works with every listener removed', () => {
    const { Socket, heard, posted } = sockets();
    const socket = new Socket('wss://x/');
    const listener = () => { throw new Error('removed'); };

    socket.addEventListener('close', listener);
    socket.removeEventListener('close', listener);
    heard({ type: 'sock', id: 1, ev: 'open' });
    socket.close();
    socket.close();

    expect(posted.filter((one) => one.type === 'sockClose')).toHaveLength(1);
    expect(socket.readyState).toBe(2);
  });

  it('the relay\'s close ends it: CLOSED, with the code and the reason, and a later message of that socket is nobody\'s', () => {
    const { Socket, heard } = sockets();
    const socket = new Socket('wss://x/');
    const closes: unknown[] = [];
    const frames: unknown[] = [];

    socket.addEventListener('close', (event) => closes.push(event));
    socket.addEventListener('message', (event) => frames.push(event));
    heard({ type: 'sock', id: 1, ev: 'close', code: 4003, reason: 'refused' });
    heard({ type: 'sock', id: 1, ev: 'message', b64: ['AA=='] });

    expect(socket.readyState).toBe(3);
    expect(closes).toEqual([{ code: 4003, reason: 'refused', wasClean: false }]);
    expect(frames).toEqual([]);
  });

  it('CLOSING, as a native socket: a frame that arrives is dropped, closing() says so, and changed is told after the close listeners ran', () => {
    const order: string[] = [];
    const { Socket, heard, closing } = sockets(() => order.push(`changed ${closing()}`));
    const socket = new Socket('wss://x/');
    const frames: unknown[] = [];

    socket.addEventListener('message', (event) => frames.push(event));
    socket.addEventListener('close', () => order.push('close listener'));
    heard({ type: 'sock', id: 1, ev: 'open' });
    expect(closing()).toBe(false);
    socket.close();
    heard({ type: 'sock', id: 1, ev: 'message', b64: ['AA=='] });
    heard({ type: 'sock', id: 1, ev: 'close', code: 1000, reason: '' });

    expect(frames).toEqual([]);
    expect(order).toEqual(['changed true', 'close listener', 'changed false']);
  });

  it('numbers its sockets, so a reconnect is a new id and an old id\'s events cannot reach it', () => {
    const { Socket, heard, posted } = sockets();
    const first = new Socket('wss://x/');
    const second = new Socket('wss://x/');
    const frames: unknown[] = [];

    second.addEventListener('message', (event) => frames.push(event));
    heard({ type: 'sock', id: 1, ev: 'message', b64: ['AA=='] });

    expect(posted.map((one) => (one as { id: number }).id)).toEqual([1, 2]);
    expect(first.id).not.toBe(second.id);
    expect(frames).toEqual([]);
  });
});
