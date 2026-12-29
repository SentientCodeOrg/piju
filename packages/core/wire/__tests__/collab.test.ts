/**
 * The room's ticket port, shared by the desktop and the phone (phone live editing plan M11), and the phone's
 * switch (M6): `dev-docs/2026-10-06-phone-live-editing-plan.md`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { freshDb } from '../../store/node';
import { append } from '../../store/queue';
import { ASK_AGAIN, RICH_OFF, collabTicket, editorHeld, editorOf, outboxDrained } from '../collab';
import { liveConfig } from '../live';
import type { Transport, WireResponse } from '../types';

const answer = (status: number, body: unknown): Transport => vi.fn(async () => ({ status, body, headers: {} }) as unknown as WireResponse);

afterEach(() => vi.useRealTimers());

describe('collabTicket', () => {
  it('POSTs the document\'s own route and hands back a grant or a refusal', async () => {
    const grant = { ticket: 't', schema: 1, doc: 'note.4', role: 'rw', url: 'wss://web.piju.test/collab/ws' };
    const transport = answer(200, grant);

    expect(await collabTicket(transport, 'note', 4)).toEqual(grant);
    expect(transport).toHaveBeenCalledWith({ method: 'POST', path: '/api/v1/notes/4/collab-ticket', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: {} });
    expect(await collabTicket(answer(200, { collab: false, reason: 'off' }), 'task', 9)).toEqual({ collab: false, reason: 'off' });
  });

  it('answers null for anything else: a non-200, a body with neither, a throw', async () => {
    expect(await collabTicket(answer(429, { ticket: 't' }), 'note', 1)).toBeNull();
    expect(await collabTicket(answer(200, { nope: 1 }), 'note', 1)).toBeNull();
    expect(await collabTicket(vi.fn(async () => { throw new Error('offline'); }), 'note', 1)).toBeNull();
  });
});

describe('outboxDrained', () => {
  it('answers at once when nothing of the document is queued, and with wait 0 asks only once', async () => {
    const db = await freshDb();

    await append(db, { tenantId: 1, type: 'note.update', args: { note_id: 700, body: 'Doors' } });

    expect(await outboxDrained(db, 1, 'note', 701)).toBe(true);
    const at = Date.now();

    expect(await outboxDrained(db, 1, 'note', 700, 0)).toBe(false);
    expect(Date.now() - at).toBeLessThan(150);
    expect(await outboxDrained(db, 2, 'note', 700, 0)).toBe(true);
    expect(await outboxDrained(db, 1, 'task', 700, 0)).toBe(true);
  });
});

describe('editorOf (M6)', () => {
  it('reads `phone`, keeps it per transport, and answers it at once next time while refreshing behind', async () => {
    const transport = answer(200, { phone: 'prose on', editor: 'rich off' });

    expect(editorHeld(transport)).toBeNull();
    expect(await editorOf(transport)).toEqual({ engine: 'prose', collab: 'on' });
    expect(editorHeld(transport)).toEqual({ engine: 'prose', collab: 'on' });
    expect(editorHeld(answer(200, {}))).toBeNull();

    // Next open: the held answer, though the server now says otherwise; inside ASK_AGAIN no GET, past it the
    // refresh moves it for the open after.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.mocked(transport).mockResolvedValue({ status: 200, body: { phone: 'rich off' }, headers: {} } as unknown as WireResponse);
    expect(await editorOf(transport)).toEqual({ engine: 'prose', collab: 'on' });
    expect(transport).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + ASK_AGAIN);
    expect(await editorOf(transport)).toEqual({ engine: 'prose', collab: 'on' });
    await vi.waitFor(() => expect(editorHeld(transport)).toEqual(RICH_OFF));
    expect(transport).toHaveBeenCalledTimes(2);
  });

  it('calls inside ASK_AGAIN share one GET, in flight or answered; another transport asks its own', async () => {
    let reply!: (response: WireResponse) => void;
    const slow: Transport = vi.fn(() => new Promise<WireResponse>((resolve) => { reply = resolve; }));
    const first = editorOf(slow);
    const second = editorOf(slow);

    reply({ status: 200, body: { phone: 'prose on' }, headers: {} } as unknown as WireResponse);
    expect(await first).toEqual({ engine: 'prose', collab: 'on' });
    expect(await second).toEqual({ engine: 'prose', collab: 'on' });
    await editorOf(slow);
    expect(slow).toHaveBeenCalledTimes(1);

    const other = answer(200, { phone: 'rich off' });

    expect(await editorOf(other)).toEqual(RICH_OFF);
    expect(other).toHaveBeenCalledTimes(1);
  });

  it('liveConfig\'s own fetch of the same answer seeds it: the next open has it at once', async () => {
    const transport = answer(200, { phone: 'prose on', live: null });

    expect(await liveConfig(transport)).toBeNull();
    expect(editorHeld(transport)).toEqual({ engine: 'prose', collab: 'on' });
  });

  it('never answered, or unusable: rich off, and nothing kept', async () => {
    for (const transport of [answer(200, { editor: 'prose on' }), answer(200, { phone: 'prose maybe' }), answer(500, { phone: 'prose on' }), vi.fn(async () => { throw new Error('x'); })]) {
      expect(await editorOf(transport)).toEqual(RICH_OFF);
      expect(editorHeld(transport)).toBeNull();
    }
    expect(await editorOf(null)).toEqual(RICH_OFF);
  });

  it('with nothing in memory, an open waits 1.5 s at most', async () => {
    vi.useFakeTimers();
    const slow: Transport = () => new Promise(() => {});
    const asked = editorOf(slow);

    await vi.advanceTimersByTimeAsync(1_499);
    let done = false;

    void asked.then(() => { done = true; });
    await Promise.resolve();
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await asked).toEqual(RICH_OFF);
  });
});
