import type { SqliteDatabase, SqliteRow } from './sqlite';
import { TASK_REFERENCE_FIELDS } from '../commands';

export type CommandState = 'queued' | 'sending' | 'dead';

export interface CommandEnvelope {
  id: string;
  type: string;
  args: Record<string, unknown>;
  tempId?: string;
  createdAt: string;
}

export interface StoredCommand extends CommandEnvelope {
  owner: number;
  state: CommandState;
  attempts: number;
  terminalResult?: Record<string, unknown>;
}

export interface CommandDatabase {
  insert(command: CommandEnvelope): Promise<void>;
  oldest(limit?: number): Promise<StoredCommand[]>;
  dead(): Promise<StoredCommand[]>;
  markSending(ids: readonly string[], claim: string): Promise<string[]>;
  remove(ids: readonly string[]): Promise<void>;
  restoreSending(): Promise<void>;
  putDead(id: string, result: Record<string, unknown>): Promise<void>;
  rewriteTempId(tempId: string, taskId: number): Promise<void>;
  purge(): Promise<void>;
  close(options?: { unlink?: boolean }): Promise<void>;
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS command_queue (
    owner INTEGER NOT NULL,
    id TEXT NOT NULL,
    type TEXT NOT NULL,
    args TEXT NOT NULL,
    temp_id TEXT,
    state TEXT NOT NULL CHECK (state IN ('queued', 'sending', 'dead')),
    attempts INTEGER NOT NULL DEFAULT 0,
    claim_id TEXT,
    created_at TEXT NOT NULL,
    terminal_result TEXT,
    PRIMARY KEY (owner, id)
  );
  CREATE INDEX IF NOT EXISTS command_queue_owner_state_created_at
    ON command_queue (owner, state, created_at);
`;

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Stored command JSON must be an object');
  }

  return value as Record<string, unknown>;
}

function rowToCommand(row: SqliteRow): StoredCommand {
  return {
    id: String(row.id),
    owner: Number(row.owner),
    type: String(row.type),
    args: object(JSON.parse(String(row.args))),
    tempId: row.temp_id === null ? undefined : String(row.temp_id),
    state: String(row.state) as CommandState,
    attempts: Number(row.attempts),
    createdAt: String(row.created_at),
    terminalResult: row.terminal_result === null ? undefined : object(JSON.parse(String(row.terminal_result))),
  };
}

function replaceTempId(type: string, args: Record<string, unknown>, tempId: string, taskId: number): Record<string, unknown> {
  const next = { ...args };
  for (const field of TASK_REFERENCE_FIELDS[type] ?? []) {
    if (next[field] === tempId) {
      next[field] = taskId;
    }
  }

  return next;
}

export async function openCommandDatabase(owner: number, driver: SqliteDatabase): Promise<CommandDatabase> {
  if (!Number.isSafeInteger(owner) || owner < 1) {
    throw new Error('Command database owners must be positive integer user IDs');
  }

  await driver.exec(SCHEMA);

  // Existing OPFS files predate claim_id. SQLite has no portable
  // `ADD COLUMN IF NOT EXISTS`, so inspect the table before extending it.
  const columns = await driver.exec('PRAGMA table_info(command_queue)');
  if (!columns.some(({ name }) => name === 'claim_id')) {
    await driver.exec('ALTER TABLE command_queue ADD COLUMN claim_id TEXT');
  }

  return {
    async insert(command) {
      await driver.exec(
        `INSERT INTO command_queue (owner, id, type, args, temp_id, state, attempts, created_at)
         VALUES (?, ?, ?, ?, ?, 'queued', 0, ?)`,
        [owner, command.id, command.type, JSON.stringify(command.args), command.tempId ?? null, command.createdAt],
      );
    },
    async oldest(limit = 50) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
        throw new Error('Command batches must contain between 1 and 50 commands');
      }

      return (await driver.exec(
        `SELECT owner, id, type, args, temp_id, state, attempts, created_at, terminal_result
         FROM command_queue
         WHERE owner = ? AND state = 'queued'
         ORDER BY created_at ASC, id ASC
         LIMIT ?`,
        [owner, limit],
      )).map(rowToCommand);
    },
    async dead() {
      return (await driver.exec(
        `SELECT owner, id, type, args, temp_id, state, attempts, created_at, terminal_result
         FROM command_queue
         WHERE owner = ? AND state = 'dead'
         ORDER BY created_at ASC, id ASC`,
        [owner],
      )).map(rowToCommand);
    },
    async markSending(ids, claim) {
      if (ids.length === 0) {
        return [];
      }

      await driver.exec('BEGIN IMMEDIATE');
      try {
        for (const id of ids) {
          await driver.exec(
            `UPDATE command_queue
             SET state = 'sending', attempts = attempts + 1
                 , claim_id = ?
             WHERE owner = ? AND id = ? AND state = 'queued'`,
            [claim, owner, id],
          );
        }
        const claimed = (await driver.exec(
          `SELECT id FROM command_queue
           WHERE owner = ? AND state = 'sending' AND claim_id = ?`,
          [owner, claim],
        )).map(({ id }) => String(id));
        await driver.exec('COMMIT');
        return claimed;
      } catch (error) {
        await driver.exec('ROLLBACK');
        throw error;
      }
    },
    async remove(ids) {
      if (ids.length === 0) {
        return;
      }

      await driver.exec('BEGIN IMMEDIATE');
      try {
        for (const id of ids) {
          await driver.exec('DELETE FROM command_queue WHERE owner = ? AND id = ?', [owner, id]);
        }
        await driver.exec('COMMIT');
      } catch (error) {
        await driver.exec('ROLLBACK');
        throw error;
      }
    },
    async restoreSending() {
      await driver.exec("UPDATE command_queue SET state = 'queued', claim_id = NULL WHERE owner = ? AND state = 'sending'", [owner]);
    },
    async putDead(id, result) {
      await driver.exec(
         `UPDATE command_queue
         SET state = 'dead', terminal_result = ?, claim_id = NULL
         WHERE owner = ? AND id = ?`,
        [JSON.stringify(result), owner, id],
      );
    },
    async rewriteTempId(tempId, taskId) {
      const rows = await driver.exec(
        `SELECT id, type, args FROM command_queue
         WHERE owner = ? AND state IN ('queued', 'sending')`,
        [owner],
      );

      await driver.exec('BEGIN IMMEDIATE');
      try {
        for (const row of rows) {
          const args = replaceTempId(String(row.type), object(JSON.parse(String(row.args))), tempId, taskId);
          await driver.exec('UPDATE command_queue SET args = ? WHERE owner = ? AND id = ?', [JSON.stringify(args), owner, String(row.id)]);
        }
        await driver.exec('COMMIT');
      } catch (error) {
        await driver.exec('ROLLBACK');
        throw error;
      }
    },
    async purge() {
      await driver.exec('DELETE FROM command_queue WHERE owner = ?', [owner]);
    },
    async close(options) {
      await driver.close(options);
    },
  };
}
