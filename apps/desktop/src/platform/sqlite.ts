import type { Driver, SqlValue } from '@piju/core/store/db';

import { nativeDatabase, type NativeSqlDriver } from './native';

/**
 * Adapts the desktop host's narrowly scoped SQLite port to the portable store
 * driver. SQL templates and their values stay separate all the way to Rust.
 */
export function desktopDriver(native: NativeSqlDriver): Driver;
export function desktopDriver(profileId: string): Promise<Driver>;
export function desktopDriver(source: NativeSqlDriver | string): Driver | Promise<Driver> {
  if (typeof source === 'string') {
    return Promise.resolve(desktopDriver(nativeDatabase(source)));
  }

  return {
    execute(sql: string, params: SqlValue[]) {
      return source.execute(sql, params);
    },

    async executeScript(sql: string) {
      await source.executeScript(sql);
    },

    async close() {
      await source.close();
    },
  };
}
