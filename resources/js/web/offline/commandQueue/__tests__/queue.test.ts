import { describe, expect, it, vi } from 'vitest';

import { createCommandQueue } from '../queue';
import type { CommandDatabase, CommandEnvelope, StoredCommand } from '../database';

function database(): CommandDatabase {
  return {
    insert: vi.fn<(command: CommandEnvelope) => Promise<void>>().mockResolvedValue(),
    oldest: vi.fn<() => Promise<StoredCommand[]>>().mockResolvedValue([]),
    dead: vi.fn<() => Promise<StoredCommand[]>>().mockResolvedValue([]),
    markSending: vi.fn<() => Promise<string[]>>().mockResolvedValue([]),
    remove: vi.fn<() => Promise<void>>().mockResolvedValue(),
    restoreSending: vi.fn<() => Promise<void>>().mockResolvedValue(),
    putDead: vi.fn<() => Promise<void>>().mockResolvedValue(),
    rewriteTempId: vi.fn<() => Promise<void>>().mockResolvedValue(),
    purge: vi.fn<() => Promise<void>>().mockResolvedValue(),
    close: vi.fn<() => Promise<void>>().mockResolvedValue(),
  };
}

describe('command admission', () => {
  it('rejects an unknown server command without writing it', async () => {
    const store = database();
    const queue = createCommandQueue(store);

    await expect(queue.enqueue({ type: 'task.erase_everything', args: {} })).rejects.toThrow('unknown');
    expect(store.insert).not.toHaveBeenCalled();
  });

  it('rejects a named create without its server idempotency token', async () => {
    const store = database();
    const queue = createCommandQueue(store);

    await expect(queue.enqueue({ type: 'task.create', args: { title: 'Train tickets' } })).rejects.toThrow('client_token');
    expect(store.insert).not.toHaveBeenCalled();
  });

  it('persists a valid command envelope', async () => {
    const store = database();
    const queue = createCommandQueue(store);

    await queue.enqueue({ type: 'task.complete', args: { task_id: 11 } });

    expect(store.insert).toHaveBeenCalledWith(expect.objectContaining({ type: 'task.complete', args: { task_id: 11 } }));
  });
});
