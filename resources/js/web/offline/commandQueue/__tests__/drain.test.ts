import { describe, expect, it, vi } from 'vitest';

import { createCommandDrainer } from '../drain';
import type { CommandDatabase, StoredCommand } from '../database';

const command = (id: string): StoredCommand => ({
  id,
  owner: 17,
  type: 'task.complete',
  args: { task_id: id },
  state: 'queued',
  attempts: 0,
  createdAt: '2026-09-18T15:00:00Z',
});

function database(commands: StoredCommand[]): CommandDatabase {
  return {
    insert: vi.fn(async () => {}), oldest: vi.fn((limit = 50) => Promise.resolve(commands.slice(0, limit))), markSending: vi.fn(async (ids: readonly string[]) => ids),
    remove: vi.fn(async () => {}),
    restoreSending: vi.fn(async () => {}), putDead: vi.fn(async () => {}), rewriteTempId: vi.fn(async () => {}),
    purge: vi.fn(async () => {}), close: vi.fn(async () => {}),
  } as unknown as CommandDatabase;
}

describe('command draining', () => {
  it('posts the oldest fifty commands in order', async () => {
    const store = database(Array.from({ length: 51 }, (_, index) => command(String(index + 1))));
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true, results: Array.from({ length: 50 }, (_, index) => ({ id: String(index + 1), type: 'task.complete', status: 'ok' })) })));

    await createCommandDrainer(store, fetcher).drain();

    expect(fetcher).toHaveBeenCalledWith('/api/v1/tasks/commands', expect.objectContaining({ body: expect.stringContaining('"id":"1"') }));
    expect(JSON.parse(String(fetcher.mock.calls[0][1].body)).commands).toHaveLength(50);
  });

  it('keeps the first terminal result and never treats later skipped commands as sent', async () => {
    const commands = [command('one'), command('two'), command('three')];
    const store = database(commands);
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      success: true,
      results: [
        { id: 'one', type: 'task.complete', status: 'ok' },
        { id: 'two', type: 'task.complete', status: 'error', error: { code: 'forbidden' } },
        { id: 'three', type: 'task.complete', status: 'skipped' },
      ],
    })));

    await expect(createCommandDrainer(store, fetcher).drain()).resolves.toBe('blocked');
    expect(store.remove).toHaveBeenCalledWith(['one']);
    expect(store.putDead).toHaveBeenCalledWith('two', { code: 'forbidden' });
    expect(store.restoreSending).toHaveBeenCalledOnce();
  });

  it.each([401, 419, 500])('leaves the batch queued after a whole-request %i response', async (status) => {
    const store = database([command('one')]);
    const fetcher = vi.fn().mockResolvedValue(new Response('', { status }));

    await createCommandDrainer(store, fetcher).drain();

    expect(store.restoreSending).toHaveBeenCalledOnce();
    expect(store.remove).not.toHaveBeenCalled();
  });

  it('keeps commands queued when a response mismatches their command type', async () => {
    const store = database([command('one')]);
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      success: true,
      results: [{ id: 'one', type: 'task.delete', status: 'ok' }],
    })));

    await expect(createCommandDrainer(store, fetcher).drain()).rejects.toThrow('Malformed task command response');
    expect(store.restoreSending).toHaveBeenCalledOnce();
    expect(store.remove).not.toHaveBeenCalled();
  });

  it('keeps commands queued when a response skips without a terminal result', async () => {
    const store = database([command('one')]);
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      success: true,
      results: [{ id: 'one', type: 'task.complete', status: 'skipped' }],
    })));

    await expect(createCommandDrainer(store, fetcher).drain()).rejects.toThrow('Malformed task command response');
    expect(store.restoreSending).toHaveBeenCalledOnce();
  });

  it('shares one in-flight drain between concurrent callers', async () => {
    const store = database([command('one')]);
    let finish!: (response: Response) => void;
    const fetcher = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; }));
    const drainer = createCommandDrainer(store, fetcher);

    const first = drainer.drain();
    const second = drainer.drain();
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    finish(new Response(JSON.stringify({ success: true, results: [{ id: 'one', type: 'task.complete', status: 'ok' }] })));

    await expect(Promise.all([first, second])).resolves.toEqual(['sent', 'sent']);
    expect(fetcher).toHaveBeenCalledOnce();
  });
});
