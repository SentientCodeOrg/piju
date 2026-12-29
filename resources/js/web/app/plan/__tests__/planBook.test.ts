import { afterEach, describe, expect, it, vi } from 'vitest';

import { _resetPlanBookForTests, bookBlock, planBookToken } from '../planBook';

function jsonResponse(status: number, body: unknown): Response {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) } as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
  _resetPlanBookForTests();
});

describe('bookBlock', () => {
  it('POSTs `/blocks` and reports the server’s own placement on success, dispatching `tasks:block-created`', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { success: true, block: { id: 501, start_time: '09:30:00', duration_minutes: 45 } }));
    vi.stubGlobal('fetch', fetchMock);

    const events: CustomEvent[] = [];
    const onCreated = (event: Event) => events.push(event as CustomEvent);
    document.addEventListener('tasks:block-created', onCreated);

    const result = await bookBlock({ taskId: 7, day: '2026-09-15', start: 570, wanted: 45 });

    expect(result).toEqual({ kind: 'ok', blockId: 501, start: 570, minutes: 45 });
    expect(events).toHaveLength(1);
    expect(events[0].detail).toEqual({ taskId: 7, blockId: 501, day: '2026-09-15', start: 570, minutes: 45 });

    document.removeEventListener('tasks:block-created', onCreated);
  });

  // ⚠️ FALSIFIED: reverting the `answer.kind === 'queued'` branch in
  // `bookBlock()`'s `.then()` (so a queued write falls into the `refused`
  // branch below it, `error: null`) turns this red — `result.kind` reads
  // `'refused'` instead of `'queued'`. `write.ts`'s own fabricated 202
  // (`{success: true, queued: true}`, the offline outbox's answer) is
  // `answer.kind === 'queued'` by construction (`send()`'s own `queued`-
  // checked-first rule) — see this file's own top docblock on why a second,
  // separate variant is what stops a caller drawing a red error over a write
  // the outbox actually accepted.
  it('reports `queued`, never `refused`, when the offline outbox took the write — no error to draw', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(202, { success: true, queued: true }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await bookBlock({ taskId: 7, day: '2026-09-15', start: 570, wanted: 45 });

    expect(result).toEqual({ kind: 'queued' });
  });

  it('reports `refused` with the SERVICE’S OWN SENTENCE, not a generic one', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(422, { success: false, error: 'That would overlap an existing block.' }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await bookBlock({ taskId: 7, day: '2026-09-15', start: 570, wanted: 45 });

    expect(result).toEqual({ kind: 'refused', error: 'That would overlap an existing block.' });
  });

  it('refuses a second attempt at the same (task, start) while the first is still in flight', async () => {
    let resolveFirst: (value: Response) => void = () => undefined;
    const fetchMock = vi.fn().mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveFirst = resolve;
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    const first = bookBlock({ taskId: 7, day: '2026-09-15', start: 570, wanted: 45 });
    const second = await bookBlock({ taskId: 7, day: '2026-09-15', start: 570, wanted: 45 });

    expect(second).toEqual({ kind: 'flying' });

    resolveFirst(jsonResponse(200, { success: true, block: { id: 9, start_time: '09:30:00', duration_minutes: 45 } }));
    await first;
  });

  it('mints one token per (task, start) key and reuses it for a repeated attempt', () => {
    const first = planBookToken('7@570');
    const second = planBookToken('7@570');
    const third = planBookToken('7@600');

    expect(first).toBe(second);
    expect(first).not.toBe(third);
  });
});
