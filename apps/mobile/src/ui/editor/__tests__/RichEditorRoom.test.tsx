// @vitest-environment jsdom
/**
 * U, P3 of `dev-docs/2026-10-06-phone-live-editing-plan.md`: `RichEditorView` given a `room` — the page chosen
 * once per mount by the phone switch (M6), M11's ticket handler, the relay per life with its receipt (M12),
 * `AppState`, and the handle's `leave()` and `write()`. `RichEditorView.test.tsx` is the box without a room.
 */
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { WireRequest } from '@piju/core/wire/types';

const held = vi.hoisted(() => ((globalThis as { __DEV__?: boolean }).__DEV__ = false, {
  web: null as null | Record<string, any>,
  inject: vi.fn(),
  appState: [] as Array<(next: string) => void>,
  phone: 'prose on' as string,
  order: [] as string[],
  transport: null as null | ((request: WireRequest) => Promise<unknown>),
  queued: false,
  /** The switch's answer is in memory before the mount (the sign-in's ask, M6). */
  memory: true,
}));
vi.mock('react-native', async () => ({ ...await import('@piju/ui'), Platform: { OS: 'ios' },
  Keyboard: { addListener: () => ({ remove: () => {} }) },
  AppState: { currentState: 'active', addEventListener: (_: string, fn: (next: string) => void) => { held.appState.push(fn); return { remove: () => { held.appState = held.appState.filter((one) => one !== fn); } }; } },
}));
vi.mock('react-native-webview', () => ({
  WebView: React.forwardRef((props: Record<string, any>, ref) => {
    held.web = props;
    React.useImperativeHandle(ref, () => ({ injectJavaScript: held.inject, requestFocus: vi.fn(), reload: vi.fn() }));

    return null;
  }),
}));
vi.mock('../../state', () => ({
  useApp: () => ({
    db: { get: async () => (held.queued ? { one: 1 } : null) },
    locale: 'en', serverUrl: 'https://web.piju.test', pairing: { token: 'tok' }, look: { theme: 'dark', accent: 'teal' },
    transport: held.transport,
    syncAfter: async () => { held.order.push('syncAfter'); held.queued = false; },
  }),
}));
vi.mock('../../theme', () => ({ colour: { paper: '#101010' }, activeScheme: () => 'dark', ACCENT_NAMES: ['indigo', 'teal'], DEFAULT_ACCENT: 'indigo' }));
vi.mock('../../attach', () => ({ pickMedia: vi.fn(), pickDocument: vi.fn() }));
vi.mock('../../openHref', () => ({ openHref: vi.fn() }));
vi.mock('@piju/core/view/linkOptions', () => ({ linkOptions: vi.fn() }));
vi.mock('@piju/core/view/wikiTargets', () => ({ wikiTargets: async () => new Map() }));
vi.mock('../generated', () => ({ EDITOR_HTML: 'old page' }));
vi.mock('../generated-prose', () => ({ PROSE_HTML: 'prose page' }));

import { editorHeld, keepEditor } from '@piju/core/wire/collab';
import type { Transport } from '@piju/core/wire/types';
import { RichEditorView, type RichEditorHandle, type RichEditorViewProps } from '../RichEditorView';

const URL_OK = 'wss://web.piju.test/collab/ws';

class FakeSocket {
  static all: FakeSocket[] = [];
  /** The close code Node answers a `close()` with, a tick later; null: no answer. */
  static echo: number | null = null;
  binaryType = '';
  readyState = 0;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: unknown) => void) | null = null;
  onclose: ((event: { code: number; reason?: string }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  closes: unknown[][] = [];
  url: string;
  headers?: Record<string, string>;

  constructor(url: string, _protocols: undefined, options?: { headers: Record<string, string> }) {
    this.url = url;
    this.headers = options?.headers;
    FakeSocket.all.push(this);
  }

  send(): void {}
  close(...args: unknown[]): void {
    const code = FakeSocket.echo;

    this.closes.push(args);
    this.readyState = 2;
    if (code !== null) setTimeout(() => { this.readyState = 3; this.onclose?.({ code }); }, 0);
  }
}

function mount(over: Partial<RichEditorViewProps> = {}) {
  const props: RichEditorViewProps = {
    kind: 'description', tenantId: 7, spaceId: null, stored: 'Old', draft: null, people: [],
    onSeeded: vi.fn(), onInput: vi.fn(), onCommit: vi.fn(), onFocus: vi.fn(), onBlur: vi.fn(), onFloor: vi.fn(), say: vi.fn(),
    room: { doc: 'note', id: 5, undelivered: vi.fn(async () => { held.order.push('save'); }) },
    onRoom: vi.fn(), onStored: vi.fn(), onAcked: vi.fn(), onText: vi.fn(),
    ...over,
  };
  const ref = React.createRef<RichEditorHandle>();

  if (held.memory) keepEditor(held.transport as unknown as Transport, { phone: held.phone });
  const view = render(<RichEditorView ref={ref} {...props} />);

  return { props, ref, unmount: view.unmount, rerender: (more: Partial<RichEditorViewProps>) => view.rerender(<RichEditorView ref={ref} {...props} {...more} />) };
}

const post = (message: unknown, data = JSON.stringify(message)) =>
  act(async () => { held.web!.onMessage({ nativeEvent: { url: 'about:blank', data } }); });

function injected(): Array<Record<string, any>> {
  return held.inject.mock.calls.map(([script]) => JSON.parse(/^window\.__piju&&window\.__piju\((.*)\);true;$/s.exec(String(script))![1]));
}

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const answered = async (seq: number) => {
  await vi.waitFor(() => expect(injected().some((one) => one.type === 'ticketed' && one.seq === seq)).toBe(true));

  return injected().find((one) => one.type === 'ticketed' && one.seq === seq)!.answer;
};
const posts = () => held.order.filter((one) => one.startsWith('POST'));

beforeEach(() => {
  held.inject.mockReset();
  held.web = null;
  held.appState = [];
  held.order = [];
  held.queued = false;
  held.memory = true;
  held.phone = 'prose on';
  FakeSocket.all = [];
  FakeSocket.echo = null;
  vi.stubGlobal('WebSocket', FakeSocket);
  // A new transport per test: the switch's answer is kept per transport.
  held.transport = vi.fn(async (request: WireRequest) => {
    if (request.path === '/api/v1/live') return { status: 200, body: { phone: held.phone }, headers: {} };
    held.order.push(`POST ${request.path}`);

    return { status: 200, body: { ticket: 't', schema: 1, doc: 'note.5', role: 'rw', url: URL_OK }, headers: {} };
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Mounted on the prose page, seeded: the relay of this life exists. */
async function seeded(over: Partial<RichEditorViewProps> = {}) {
  const box = mount(over);

  await vi.waitFor(() => expect(held.web).not.toBeNull());
  await post({ type: 'ready', rich: true });
  await post({ type: 'seeded', baseline: 'Old' });

  return box;
}

it('with the switch off the phone mounts the old page, seeds no room, and never asks for a ticket', async () => {
  held.phone = 'rich off';
  mount();

  await vi.waitFor(() => expect(held.web).not.toBeNull());
  expect(held.web!.source).toEqual({ html: 'old page' });
  await post({ type: 'ready', rich: true });
  expect(injected().find((one) => one.type === 'seed')).not.toHaveProperty('room');

  await post({ type: 'ticket', seq: 1 });
  expect(await answered(1)).toBeNull();
  expect(vi.mocked(held.transport!).mock.calls.map(([request]) => request.path)).toEqual(['/api/v1/live']);
});

it('no room at all: the old page at once, and the switch is never asked', () => {
  mount({ room: undefined });

  expect(held.web!.source).toEqual({ html: 'old page' });
  expect(held.transport).not.toHaveBeenCalled();
});

it('nothing in memory: the old page at once, never a wait; the refresh behind it serves the next open', async () => {
  held.memory = false;
  mount();

  expect(held.web!.source).toEqual({ html: 'old page' }); // in the same render: no blank box while /v1/live answers
  await vi.waitFor(() => expect(editorHeld(held.transport as unknown as Transport)).toEqual({ engine: 'prose', collab: 'on' }));

  cleanup();
  held.web = null;
  mount();
  expect(held.web!.source).toEqual({ html: 'prose page' });
});

it('prose on in memory: the prose page at once, a seed naming the room on the pairing\'s host; memory serves the next open at once', async () => {
  mount();

  expect(held.web!.source).toEqual({ html: 'prose page' });
  await post({ type: 'ready', rich: true });
  expect(injected().find((one) => one.type === 'seed')!.room).toEqual({ doc: 'note', id: 5, host: 'web.piju.test' });

  cleanup();
  held.web = null;
  held.memory = false;
  held.phone = 'rich off'; // the server would say so now; this open uses what memory holds
  mount();
  expect(held.web!.source).toEqual({ html: 'prose page' });
});

it('mounts share one /v1/live ask: N opens, at most one GET', async () => {
  for (let n = 0; n < 5; n += 1) {
    mount();
    await settle();
    cleanup();
  }

  expect(vi.mocked(held.transport!).mock.calls.filter(([request]) => request.path === '/api/v1/live')).toHaveLength(1);
});

it('prose off: the prose page, no room in the seed', async () => {
  held.phone = 'prose off';
  mount();

  await vi.waitFor(() => expect(held.web?.source).toEqual({ html: 'prose page' }));
  await post({ type: 'ready', rich: true });
  expect(injected().find((one) => one.type === 'seed')).not.toHaveProperty('room');
});

it('the first ticket of a life seeded with a draft queues the draft before the POST', async () => {
  await seeded({ draft: 'Draft' });

  await post({ type: 'ticket', seq: 1 });
  expect(await answered(1)).toMatchObject({ ticket: 't', url: URL_OK });
  expect(held.order).toEqual(['save', 'syncAfter', 'POST /api/v1/notes/5/collab-ticket']);
});

it('a second ticket in the same life, with a draft, queues nothing and runs no syncAfter', async () => {
  await seeded({ draft: 'Draft' });

  await post({ type: 'ticket', seq: 1 });
  await answered(1);
  held.order = [];
  await post({ type: 'ticket', seq: 2 });
  await answered(2);
  expect(held.order).toEqual(['POST /api/v1/notes/5/collab-ticket']);
});

it('the outbox holds the document: a full drain and pull before the POST', async () => {
  await seeded();
  held.queued = true;

  await post({ type: 'ticket', seq: 1 });
  await answered(1);
  expect(held.order).toEqual(['syncAfter', 'POST /api/v1/notes/5/collab-ticket']);
});

it('after onNoteAdopted, the POST names the copy', async () => {
  const { rerender, props } = await seeded();

  rerender({ room: { ...props.room!, id: 6 } });
  await post({ type: 'ticket', seq: 1 });
  await answered(1);
  expect(posts()).toEqual(['POST /api/v1/notes/6/collab-ticket']);
});

/** This life's ticket (`seq`), and its socket `seq` open and established (two frames heard) with one frame sent. */
async function established(seq: number): Promise<void> {
  await post({ type: 'ticket', seq });
  await answered(seq);
  await post({ type: 'sockOpen', id: seq, url: URL_OK });
  const socket = FakeSocket.all.at(-1)!;

  socket.readyState = 1;
  socket.onopen!({});
  socket.onmessage!({ data: new Uint8Array([1]).buffer });
  socket.onmessage!({ data: new Uint8Array([2]).buffer });
  await post({ type: 'sockSend', id: seq, b64: 'AQ==' });
  held.order = [];
}

/** The web process dies; the next life is seeded with the host's draft. */
async function reborn(box: Awaited<ReturnType<typeof seeded>>) {
  box.rerender({ draft: 'Old typed' });
  await act(async () => { held.web!.onRenderProcessGone({ nativeEvent: {} }); });
  await post({ type: 'ready', rich: true });
  expect(injected().filter((one) => one.type === 'seed').at(-1)).toMatchObject({ draft: 'Old typed' });
  await post({ type: 'seeded', baseline: 'Old' });
}

/** A bound life with a real socket typed (`sent` as given), the host held its draft, and the web process died; the next life asks. */
async function diedWithDraft(sent: boolean) {
  const box = await seeded();

  FakeSocket.echo = 1000;
  await established(9);
  await post({ type: 'input', markdown: 'Old typed', sent });
  expect(box.props.onInput).toHaveBeenCalledWith('Old typed', sent);
  await reborn(box);
  await post({ type: 'ticket', seq: 1 });
  await answered(1);

  return box;
}

it('a process death with an undelivered draft: the next life\'s first ticket saves it before the POST, and only then', async () => {
  const box = await diedWithDraft(false);

  expect(held.order).toEqual(['save', 'syncAfter', 'POST /api/v1/notes/5/collab-ticket']);
  // The dead receipt was read: the unmount does not save it again.
  box.unmount();
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(box.props.room!.undelivered).toHaveBeenCalledTimes(1);
});

it('a process death whose draft was sent, every socket clean: the next life saves nothing', async () => {
  await diedWithDraft(true);

  expect(FakeSocket.all[0].closes).toEqual([[1000]]);
  expect(held.order).toEqual(['POST /api/v1/notes/5/collab-ticket']);
});

it('a dead life\'s undelivered receipt outlives a next life that never asks: the unmount saves', async () => {
  const box = await seeded();

  await post({ type: 'input', markdown: 'Old typed', sent: false });
  await reborn(box);
  box.unmount();
  await vi.waitFor(() => expect(box.props.room!.undelivered).toHaveBeenCalledTimes(1));
});

it('two deaths before an ask: the clean second receipt never hides the first\'s undelivered draft', async () => {
  const box = await seeded();

  await post({ type: 'input', markdown: 'Old typed', sent: false });
  await reborn(box);
  await reborn(box);
  await post({ type: 'ticket', seq: 1 });
  await answered(1);
  expect(held.order).toEqual(['save', 'syncAfter', 'POST /api/v1/notes/5/collab-ticket']);
});

it('an unmount without a completed left: an undelivered receipt saves the draft; a delivered one does not', async () => {
  const one = await seeded();

  await post({ type: 'input', markdown: 'Old typed', sent: false });
  one.unmount();
  await vi.waitFor(() => expect(one.props.room!.undelivered).toHaveBeenCalledTimes(1));

  // Delivered: a sent draft on a socket that carried frames and closed clean.
  const two = await seeded();

  FakeSocket.echo = 1000;
  await established(1);
  await post({ type: 'input', markdown: 'Old typed', sent: true });
  two.unmount();
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(FakeSocket.all.at(-1)!.closes).toEqual([[1000]]);
  expect(two.props.room!.undelivered).not.toHaveBeenCalled();
});

it('a left that comes after leave() gave up is not heard: the receipt still decides, and saves', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const box = await seeded();

  await post({ type: 'input', markdown: 'Old typed', sent: false });
  const leaving = box.ref.current!.leave();
  const { seq } = injected().find((one) => one.type === 'leave')!;

  await vi.advanceTimersByTimeAsync(3_500);
  expect(await leaving).toBeNull();
  await post({ type: 'left', seq, text: 'Old typed', stored: 'Old', keep: true, fork: false });
  vi.useRealTimers();
  box.unmount();
  await vi.waitFor(() => expect(box.props.room!.undelivered).toHaveBeenCalledTimes(1));
});

it('a frame over the bridge\'s cap never went: the life is lossy, and the unmount saves', async () => {
  const one = await seeded();

  await post({ type: 'input', markdown: 'Old typed', sent: true });
  await post(null, JSON.stringify({ type: 'sockSend', id: 1, b64: 'A'.repeat(12_000_004) }));
  one.unmount();
  await vi.waitFor(() => expect(one.props.room!.undelivered).toHaveBeenCalledTimes(1));
});

it('background closes the room\'s socket; active lets a waiting open go', async () => {
  await seeded();
  await post({ type: 'ticket', seq: 1 });
  await answered(1);
  await post({ type: 'sockOpen', id: 1, url: URL_OK });
  const socket = FakeSocket.all[0];

  expect(socket.headers).toEqual({ Origin: 'https://web.piju.test' });
  socket.readyState = 1;
  act(() => held.appState.forEach((fn) => fn('inactive')));
  expect(socket.closes).toEqual([]);
  act(() => held.appState.forEach((fn) => fn('background')));
  expect(socket.closes).toEqual([[1000, 'away']]);
  socket.readyState = 3;
  socket.onclose!({ code: 1000 });
  await post({ type: 'sockOpen', id: 2, url: URL_OK });
  expect(FakeSocket.all).toHaveLength(1);
  act(() => held.appState.forEach((fn) => fn('active')));
  expect(FakeSocket.all).toHaveLength(2);
});

it('room, stored, acked and text reach the host; input carries sent only while bound', async () => {
  const { props } = await seeded();

  await post({ type: 'room', bound: true });
  await post({ type: 'stored', markdown: 'Peer', updatedAt: '2026-10-06T10:00:00+00:00' });
  await post({ type: 'acked' });
  await post({ type: 'text', markdown: 'Peer typed' });
  await post({ type: 'input', markdown: 'Mine' });
  await post({ type: 'room', bound: false, stored: 'Peer', keep: true });

  expect(props.onRoom).toHaveBeenNthCalledWith(1, true, undefined, undefined);
  expect(props.onRoom).toHaveBeenNthCalledWith(2, false, 'Peer', true);
  expect(props.onStored).toHaveBeenCalledWith('Peer', '2026-10-06T10:00:00+00:00');
  expect(props.onAcked).toHaveBeenCalledTimes(1);
  expect(props.onText).toHaveBeenCalledWith('Peer typed');
  expect(props.onInput).toHaveBeenCalledWith('Mine');
});

it('leave() answers the page\'s left; write() its written; neither hangs without an answer', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { ref } = await seeded();

  const leaving = ref.current!.leave(true);
  const sentLeave = injected().find((one) => one.type === 'leave')!;

  expect(sentLeave).toEqual({ type: 'leave', seq: expect.any(Number), discard: true });
  await post({ type: 'left', seq: sentLeave.seq, text: 'Old', stored: 'Old', keep: false, fork: false });
  expect(await leaving).toEqual({ type: 'left', seq: sentLeave.seq, text: 'Old', stored: 'Old', keep: false, fork: false });

  const writing = ref.current!.write('AI words', 'top');
  const sentWrite = injected().find((one) => one.type === 'write')!;

  expect(sentWrite).toEqual({ type: 'write', seq: expect.any(Number), markdown: 'AI words', at: 'top' });
  await post({ type: 'written', seq: sentWrite.seq, done: true });
  expect(await writing).toBe(true);

  const silent = ref.current!.leave();

  await vi.advanceTimersByTimeAsync(3_500);
  expect(await silent).toBeNull();
  vi.useRealTimers();
});
