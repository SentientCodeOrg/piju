/**
 * The web's one write for a card's placement — the drag's `send` and, since
 * 3b, a freshly composed card's placement (`BoardHost.tsx`), which used to
 * `post()` past the offline queue.
 */
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../../../seams', () => ({ enableDrag: vi.fn(), markTaskPending: vi.fn() }));

import { postMineCardMove } from '../cardDrag';

afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as { PijuCommandQueue?: unknown }).PijuCommandQueue;
});

it('holds a board placement the server cannot be reached for as a queued task.move', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
  const enqueue = vi.fn(async () => undefined);
  (window as { PijuCommandQueue?: unknown }).PijuCommandQueue = { enqueue };

  const result = await postMineCardMove({ surface: 'board', spaceId: 7 }, 9001, '11', { after_id: '1', before_id: '2' });

  expect(result).toEqual({ kind: 'queued' });
  expect(enqueue).toHaveBeenCalledWith({
    type: 'task.move', args: { task_id: 9001, section_id: 11, after_id: '1', before_id: '2', space_id: 7 },
  });
});

it('posts My tasks\' placement to /mine/items/{id}/place, with no board and the outbox header', async () => {
  const fetching = vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 }));
  vi.stubGlobal('fetch', fetching);

  await postMineCardMove({ surface: 'mine', spaceId: 5 }, 9001, '', { after_id: null, before_id: null });

  const [url, init] = fetching.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe('/mine/items/9001/place');
  expect(JSON.parse(String(init.body))).toEqual({ section_id: null, at: 'start' });
  expect(init.headers).toMatchObject({ 'X-Offline-Queue': '1' });
});
