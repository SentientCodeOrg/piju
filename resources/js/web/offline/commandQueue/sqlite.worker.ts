import sqlite3InitModule, { type Sqlite3Static } from '@sqlite.org/sqlite-wasm';

import type { SqliteBind, SqliteRow } from './sqlite';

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

let sqlite: Sqlite3Static | undefined;
let database: InstanceType<Sqlite3Static['oo1']['OpfsDb']> | undefined;

function reply(message: WorkerReply): void {
  postMessage(message);
}

function failure(id: number, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  reply({ id, ok: false, error: { message } });
}

async function open(name: string): Promise<void> {
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(name)) {
    throw new Error('SQLite database names must contain only letters, digits, underscores, and hyphens');
  }

  sqlite ??= await sqlite3InitModule();
  if (!sqlite.oo1.OpfsDb) {
    const error = new Error('OPFS durable storage is unavailable in this browser') as Error & { code: string };
    error.code = 'opfs-unavailable';
    throw error;
  }

  database?.close();
  database = new sqlite.oo1.OpfsDb(`/${name}.sqlite3`);
}

self.addEventListener('message', async ({ data }: MessageEvent<WorkerRequest>) => {
  try {
    if (data.operation === 'open') {
      await open(data.name ?? '');
      reply({ id: data.id, ok: true });
      return;
    }

    if (!database) {
      throw new Error('SQLite database is not open');
    }

    if (data.operation === 'exec') {
      const rows = database.exec({
        sql: data.sql ?? '',
        bind: data.bind,
        rowMode: 'object',
        returnValue: 'resultRows',
      }) as SqliteRow[];
      reply({ id: data.id, ok: true, rows });
      return;
    }

    const filename = database.filename;
    database.close();
    database = undefined;
    if (data.unlink === true) {
      await navigator.storage.getDirectory().then((root) => root.removeEntry(filename.slice(1)));
    }
    reply({ id: data.id, ok: true });
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'opfs-unavailable') {
      reply({ id: data.id, ok: false, error: { code: 'opfs-unavailable', message: error.message } });
      return;
    }

    failure(data.id, error);
  }
});
