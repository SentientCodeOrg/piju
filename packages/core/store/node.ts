/**
 * The driver the tests use: `node:sqlite`, which ships with Node and needs no
 * package.
 *
 * ⚠️ THE SAME ENGINE THE PHONE RUNS, WHICH IS WHY THIS SUBSTITUTION IS HONEST.
 * `expo-sqlite` and `node:sqlite` are both SQLite: the transaction semantics
 * this store leans on — `BEGIN IMMEDIATE`, savepoints, `autoincrement` never
 * reusing a rowid, `BINARY` collation on TEXT — are the engine's, not the
 * binding's. What is NOT tested here is the binding, which is why `expo.ts` is
 * four lines with nothing to get wrong.
 */

import { DatabaseSync } from 'node:sqlite';
import { openDb, type Db, type Driver, type SqlValue } from './db';
import { migrate } from './schema';

export function nodeDriver(path = ':memory:'): Driver {
  const db = new DatabaseSync(path);

  return {
    async execute(sql: string, params: SqlValue[]) {
      return db.prepare(sql).all(...(params as never[]));
    },

    async executeScript(sql: string) {
      db.exec(sql);
    },

    async close() {
      db.close();
    },
  };
}

/** An empty database with the schema on it. */
export async function freshDb(path = ':memory:'): Promise<Db> {
  const db = openDb(nodeDriver(path));

  await migrate(db);

  return db;
}
