// @vitest-environment node

import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openCommandDatabase } from '../database';
import type { SqliteDatabase, SqliteRow } from '../sqlite';

let sqlite: Awaited<ReturnType<typeof sqlite3InitModule>>;
let raw: InstanceType<Awaited<ReturnType<typeof sqlite3InitModule>>['oo1']['DB']>;
let driver: SqliteDatabase;

beforeEach(async () => {
  sqlite ??= await sqlite3InitModule();
  raw = new sqlite.oo1.DB(':memory:');
  driver = {
    async exec(sql, bind) {
      return raw.exec({ sql, bind, rowMode: 'object', returnValue: 'resultRows' }) as SqliteRow[];
    },
    async close() {
      raw.close();
    },
  };
});

afterEach(async () => {
  await driver.close();
});

describe('the owner-scoped command database', () => {
  it('adds a claim column when opening an OPFS database written before tab claims', async () => {
    raw.exec({ sql: `
      CREATE TABLE command_queue (
        owner INTEGER NOT NULL,
        id TEXT NOT NULL,
        type TEXT NOT NULL,
        args TEXT NOT NULL,
        temp_id TEXT,
        state TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        terminal_result TEXT,
        PRIMARY KEY (owner, id)
      )
    ` });

    const store = await openCommandDatabase(1, driver);
    await store.insert({ id: 'legacy', type: 'task.complete', args: { task_id: 11 }, createdAt: '2026-09-18T15:00:00Z' });

    await expect(store.markSending(['legacy'], 'tab-one')).resolves.toEqual(['legacy']);
  });

  it('does not return one owner’s commands to another', async () => {
    const first = await openCommandDatabase(1, driver);
    const second = await openCommandDatabase(2, driver);

    await first.insert({ id: 'first', type: 'task.complete', args: { task_id: 11 }, createdAt: '2026-09-18T15:00:00Z' });
    await second.insert({ id: 'second', type: 'task.complete', args: { task_id: 22 }, createdAt: '2026-09-18T15:01:00Z' });

    await expect(first.oldest()).resolves.toEqual([expect.objectContaining({ id: 'first', owner: 1 })]);
    await expect(second.oldest()).resolves.toEqual([expect.objectContaining({ id: 'second', owner: 2 })]);
  });

  it('restores an interrupted sending command when the owner opens the database again', async () => {
    const first = await openCommandDatabase(1, driver);
    await first.insert({ id: 'interrupted', type: 'task.complete', args: { task_id: 11 }, createdAt: '2026-09-18T15:00:00Z' });
    await first.markSending(['interrupted'], 'tab-one');

    const reopened = await openCommandDatabase(1, driver);
    await reopened.restoreSending();

    await expect(reopened.oldest()).resolves.toEqual([expect.objectContaining({ id: 'interrupted', state: 'queued' })]);
  });

  it('rewrites a temporary task id only in declared reference fields', async () => {
    const store = await openCommandDatabase(1, driver);
    await store.insert({
      id: 'update', type: 'task.update', createdAt: '2026-09-18T15:00:00Z',
      args: { task_id: 'draft', description: 'draft' },
    });

    await store.rewriteTempId('draft', 42);

    await expect(store.oldest()).resolves.toEqual([expect.objectContaining({
      args: { task_id: 42, description: 'draft' },
    })]);
  });

  it('projects terminal command results separately from queued commands', async () => {
    const store = await openCommandDatabase(1, driver);
    await store.insert({ id: 'queued', type: 'task.complete', args: { task_id: 11 }, createdAt: '2026-09-18T15:00:00Z' });
    await store.insert({ id: 'dead', type: 'task.update', args: { task_id: 12 }, createdAt: '2026-09-18T15:01:00Z' });
    await store.putDead('dead', { code: 'forbidden', message: 'Not allowed' });

    await expect(store.oldest()).resolves.toEqual([expect.objectContaining({ id: 'queued' })]);
    await expect(store.dead()).resolves.toEqual([expect.objectContaining({
      id: 'dead',
      state: 'dead',
      terminalResult: { code: 'forbidden', message: 'Not allowed' },
    })]);
  });

  it('lets only the tab that claimed a queued command send it', async () => {
    const first = await openCommandDatabase(1, driver);
    const second = await openCommandDatabase(1, driver);
    await first.insert({ id: 'shared', type: 'task.complete', args: { task_id: 11 }, createdAt: '2026-09-18T15:00:00Z' });

    await expect(first.markSending(['shared'], 'tab-one')).resolves.toEqual(['shared']);
    await expect(second.markSending(['shared'], 'tab-two')).resolves.toEqual([]);
  });
});
