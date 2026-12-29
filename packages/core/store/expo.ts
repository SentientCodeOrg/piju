/**
 * The driver the phone uses. The only file in `src/store/` that names a native
 * module, and nothing under test imports it.
 *
 * ⚠️ `expo-sqlite` IS A `peerDependency` IN SPIRIT: this file is not reachable
 * from `src/store/index.ts` on purpose, so vitest never resolves it and the
 * store's whole test suite runs on plain Node.
 */

import type { Driver, SqlValue } from './db';

/** The slice of `expo-sqlite`'s `SQLiteDatabase` this needs. */
export interface ExpoDatabase {
  execAsync(source: string): Promise<void>;
  getAllAsync(source: string, params: SqlValue[]): Promise<unknown[]>;
  runAsync(source: string, params: SqlValue[]): Promise<unknown>;
  closeAsync(): Promise<void>;
}

/**
 * ⚠️ EVERY STATEMENT GOES THROUGH `getAllAsync`, INCLUDING THE WRITES.
 * `runAsync` answers with a change count and no rows, so `insert .. returning`
 * and `pragma user_version` — both of which this store reads — come back empty
 * through it. One path that always returns rows is one fewer place to get the
 * branch wrong, and SQLite charges nothing for a statement that has none.
 */
export function expoDriver(db: ExpoDatabase): Driver {
  return {
    async execute(sql: string, params: SqlValue[]) {
      return db.getAllAsync(sql, params);
    },

    async executeScript(sql: string) {
      await db.execAsync(sql);
    },

    async close() {
      await db.closeAsync();
    },
  };
}
