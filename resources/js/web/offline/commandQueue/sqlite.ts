export type SqliteBind = readonly (string | number | boolean | null)[] | Record<string, string | number | boolean | null>;
export type SqliteRow = Record<string, unknown>;

export interface SqliteDatabase {
  exec(sql: string, bind?: SqliteBind): Promise<SqliteRow[]>;
  close(options?: { unlink?: boolean }): Promise<void>;
}

export interface SqliteCapabilityError extends Error {
  code: 'opfs-unavailable';
}

interface WorkerRequest {
  id: number;
  operation: 'open' | 'exec' | 'close';
  name?: string;
  sql?: string;
  bind?: SqliteBind;
  unlink?: boolean;
}

interface WorkerReply {
  id: number;
  ok: boolean;
  rows?: SqliteRow[];
  error?: { code?: string; message: string };
}

function capabilityError(): SqliteCapabilityError {
  const error = new Error('OPFS durable storage is unavailable in this browser') as SqliteCapabilityError;
  error.code = 'opfs-unavailable';

  return error;
}

function supported(): boolean {
  return globalThis.crossOriginIsolated === true && typeof Worker !== 'undefined';
}

export async function openSqlite(name: string): Promise<SqliteDatabase> {
  if (!supported()) {
    throw capabilityError();
  }

  const worker = new Worker(new URL('./sqlite.worker.ts', import.meta.url), { type: 'module' });
  let nextId = 0;
  const pending = new Map<number, { resolve(value: WorkerReply): void; reject(reason: unknown): void }>();

  const fail = (reason: unknown): void => {
    for (const request of pending.values()) {
      request.reject(reason);
    }

    pending.clear();
  };

  worker.addEventListener('error', (event) => fail(event.error ?? new Error(event.message)));
  worker.addEventListener('message', ({ data }: MessageEvent<WorkerReply>) => {
    const request = pending.get(data.id);
    if (!request) {
      return;
    }

    pending.delete(data.id);

    if (data.ok) {
      request.resolve(data);
      return;
    }

    const error = new Error(data.error?.message ?? 'SQLite worker request failed') as Partial<SqliteCapabilityError>;
    if (data.error?.code === 'opfs-unavailable') {
      error.code = 'opfs-unavailable';
    }
    request.reject(error);
  });

  const request = (operation: WorkerRequest['operation'], payload: Omit<WorkerRequest, 'id' | 'operation'> = {}): Promise<WorkerReply> => {
    const id = nextId++;

    return new Promise<WorkerReply>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, operation, ...payload } satisfies WorkerRequest);
    });
  };

  try {
    await request('open', { name });
  } catch (error) {
    worker.terminate();
    throw error;
  }

  return {
    async exec(sql, bind) {
      return (await request('exec', { sql, bind })).rows ?? [];
    },
    async close({ unlink = false } = {}) {
      try {
        await request('close', { unlink });
      } finally {
        worker.terminate();
      }
    },
  };
}
