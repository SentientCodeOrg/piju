import { openCommandDatabase } from './database';
import { createCommandBridge } from './bridge';
import { createCommandDrainer } from './drain';
import { createCommandQueue } from './queue';
import { openSqlite } from './sqlite';
import type { StoredCommand } from './database';

export interface CommandQueueState {
  pending: number;
  dead: StoredCommand[];
}

function ownerOf(document: Document): number | undefined {
  const value = document.querySelector('meta[name="current-admin-id"]')?.getAttribute('content')?.trim();
  const owner = Number(value);
  return Number.isSafeInteger(owner) && owner > 0 ? owner : undefined;
}

export async function installCommandQueue(host: Window = window): Promise<void> {
  const owner = ownerOf(host.document);
  if (!owner) return;

  try {
    const page = host as Window & {
      SentientOutboxInstance?: { drain?(): Promise<unknown> };
      PijuCommandQueue?: unknown;
    };
    const database = await openCommandDatabase(owner, await openSqlite(`commands-${owner}`));
    await database.restoreSending();
    const queue = createCommandQueue(database);
    const bridge = createCommandBridge(createCommandDrainer(database), {
      drain: async () => page.SentientOutboxInstance?.drain?.(),
    });
    const notify = async (): Promise<void> => {
      const pending = (await database.oldest()).length;
      const dead = await database.dead();
      host.document.dispatchEvent(new CustomEvent<CommandQueueState>('piju:command-queue-changed', { detail: { pending, dead } }));
    };
    const drain = () => bridge.drain()
      .catch(() => 'retry-later' as const)
      .then(async (result) => {
        await notify();
        return result;
      });
    const enqueue = async (...args: Parameters<typeof queue.enqueue>) => {
      const command = await queue.enqueue(...args);
      await notify();
      void drain();
      return command;
    };
    const discard = async (id: string) => {
      await database.remove([id]);
      await notify();
    };
    const discardAll = async () => {
      await database.remove((await database.dead()).map(({ id }) => id));
      await notify();
    };
    const purge = async () => {
      await database.purge();
      await notify();
    };

    page.PijuCommandQueue = { ...queue, enqueue, drain, purge, discard, discardAll, terminal: database.dead };
    host.addEventListener('online', drain);
    host.document.addEventListener('sentient:auth-restored', drain);
    host.document.addEventListener('submit', (event) => {
      const form = event.target;
      if (form instanceof Element && form.classList.contains('logout-form')) void purge();
    }, true);
    await drain();
  } catch {
    // Durable storage is optional capability: route outbox continues unchanged.
  }
}

void installCommandQueue();
