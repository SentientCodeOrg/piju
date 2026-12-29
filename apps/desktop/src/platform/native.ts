import { invoke } from '@tauri-apps/api/core';
import type { SqlValue } from '@piju/core/store/db';

export interface NativeSqlDriver {
  execute(sql: string, params: SqlValue[]): Promise<unknown[]>;
  executeScript(sql: string): Promise<void>;
  close(): Promise<void>;
}

export interface NativeCredentialVault {
  credentialLoad(profileId: string): Promise<string | null>;
  credentialSave(profileId: string, token: string): Promise<void>;
  credentialRemove(profileId: string): Promise<void>;
}

export type NativeInvoker = <Result>(command: string, args?: Record<string, unknown>) => Promise<Result>;

type BoundValue =
  | { type: 'text'; value: string }
  | { type: 'integer'; value: number }
  | { type: 'real'; value: number }
  | { type: 'null' }
  | { type: 'blob'; value: number[] };

function boundValue(value: SqlValue): BoundValue {
  if (value === null) {
    return { type: 'null' };
  }

  if (value instanceof Uint8Array) {
    return { type: 'blob', value: Array.from(value) };
  }

  if (typeof value === 'string') {
    return { type: 'text', value };
  }

  return Number.isSafeInteger(value)
    ? { type: 'integer', value }
    : { type: 'real', value };
}

/**
 * Builds the private Tauri bridge. It deliberately has no arbitrary path or
 * filesystem operation: Rust derives the one profile database from profileId.
 */
export function nativePlatform(call: NativeInvoker): {
  database(profileId: string): NativeSqlDriver;
  credentials: NativeCredentialVault;
} {
  return {
    database(profileId) {
      return {
        execute(sql, params) {
          return call<unknown[]>('sqlite_execute', {
            profileId,
            sql,
            params: params.map(boundValue),
          });
        },

        async executeScript(sql) {
          await call<void>('sqlite_execute_script', { profileId, sql });
        },

        async close() {
          await call<void>('sqlite_close', { profileId });
        },
      };
    },

    credentials: {
      credentialLoad(profileId) {
        return call<string | null>('credential_load', { profileId });
      },

      async credentialSave(profileId, token) {
        await call<void>('credential_save', { profileId, token });
      },

      async credentialRemove(profileId) {
        await call<void>('credential_remove', { profileId });
      },
    },
  };
}

const platform = nativePlatform(invoke);

export function nativeDatabase(profileId: string): NativeSqlDriver {
  return platform.database(profileId);
}

export const nativeCredentials = platform.credentials;
