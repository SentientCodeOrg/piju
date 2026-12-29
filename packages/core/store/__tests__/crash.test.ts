/**
 * The gate: kill the process mid-drain and prove the queue is intact.
 *
 * ⚠️ A REAL PROCESS, REALLY KILLED. Everything else in this directory runs in
 * one Node process where a `finally` always gets its turn; that is the case
 * this test is not about. The child opens a database file, does the work, and
 * SIGKILLs itself — no unwinding, no flush, no clean close — and the assertions
 * are made by a second process opening the same file afterwards.
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDb } from '../db';
import { drain } from '../drain';
import { depth, entries } from '../queue';
import { migrate } from '../schema';
import { task } from '../store';
import { nodeDriver } from '../node';

const here = fileURLToPath(new URL('.', import.meta.url));
const child = join(here, 'crash-child.ts');
const register = join(here, 'ts-register.mjs');

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'piju-crash-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Run the child to the named stage and hand back whatever it managed to say. */
function killAt(stage: string, path: string): { key?: string; commands?: { id: string }[] } {
  let out = '';
  let killed = false;

  try {
    out = execFileSync(process.execPath, ['--no-warnings', '--import', register, child, path, stage], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    killed = true;

    const failure = error as { status: number | null; signal: string | null; stdout?: string; stderr?: string };

    // SIGKILL is the point. Anything else means the child died of its own bug.
    expect(failure.signal, failure.stderr ?? '').toBe('SIGKILL');
    out = failure.stdout ?? '';
  }

  // ⚠️ ASSERTED, NOT ASSUMED. A child that returned normally would make every
  // assertion below a statement about an orderly shutdown — which is the case
  // this file is not about — and all of them would still pass.
  expect(killed, 'the child exited instead of being killed').toBe(true);

  return out.trim() ? JSON.parse(out.trim()) : {};
}

async function reopen(path: string) {
  const db = openDb(nodeDriver(path));

  await migrate(db);

  return db;
}

describe('a process killed mid-drain', () => {
  it('leaves the queue whole, and still carrying the key it was sending under', async () => {
    const path = join(dir, 'queue.db');
    const said = killAt('mid-drain', path);

    expect(said.key).toMatch(/^[A-Za-z0-9_-]{16,64}$/);

    const db = await reopen(path);

    expect(await depth(db, 1)).toBe(2);

    const held = await entries(db, 1);

    // Not "the writes are somewhere": the batch knows its own name, which is
    // the only thing that keeps a replay from being a second execution.
    expect(held.map((entry) => entry.batchKey)).toEqual([said.key, said.key]);
    expect(held.map((entry) => entry.tries)).toEqual([0, 0]);
  });

  it('resends the SAME key rather than minting a new one', async () => {
    const path = join(dir, 'queue.db');
    const said = killAt('mid-drain', path);
    const db = await reopen(path);

    const asked: Record<string, string>[] = [];

    const report = await drain(
      db,
      async (request) => {
        asked.push(request.headers);

        return {
          status: 200,
          // As a replay of a batch that DID reach the server before the phone
          // died: this is the answer the key exists to fetch.
          headers: { 'X-Idempotent-Replay': '1' },
          body: {
            success: true,
            results: (said.commands ?? []).map((command) => ({
              id: command.id, type: 'task.complete', status: 'ok', data: {},
            })),
          },
        };
      },
      { tenantId: 1 }
    );

    expect(asked[0]['X-Idempotency-Key']).toBe(said.key);
    expect(report.sent).toBe(2);
    expect(await depth(db, 1)).toBe(0);
  });

  it('sends the same commands, in the same order, under that key', async () => {
    const path = join(dir, 'queue.db');
    const said = killAt('mid-drain', path);
    const db = await reopen(path);

    let sent: { commands: { id: string; type: string }[] } | undefined;

    await drain(db, async (request) => {
      sent = request.body as { commands: { id: string; type: string }[] };

      return { status: 200, headers: {}, body: { success: true, results: [] } };
    }, { tenantId: 1 });

    expect(sent?.commands.map((command) => command.id)).toEqual((said.commands ?? []).map((c) => c.id));
    expect(sent?.commands.map((command) => command.type)).toEqual(['task.complete', 'task.update']);
  });
});

describe('a process killed before it ever claimed', () => {
  it('leaves the writes queued and unclaimed', async () => {
    const path = join(dir, 'queue.db');

    killAt('before-claim', path);

    const db = await reopen(path);

    expect(await depth(db, 1)).toBe(2);
    expect((await entries(db, 1)).every((entry) => entry.batchKey === null)).toBe(true);
    // And the overlay is there, so the screen still agrees with what was done.
    expect((await task(db, 1, 1))?.title).toBe('Book the big hall');
    expect((await task(db, 1, 1))?.completed_at).not.toBeNull();
  });
});

describe('a process killed with a write half made', () => {
  it('leaves neither half', async () => {
    const path = join(dir, 'queue.db');

    killAt('mid-append', path);

    const db = await reopen(path);

    // The queue row and the overlay are one transaction. A store showing an
    // edit whose queue row did not land is the one state nothing recovers from.
    expect(await depth(db, 1)).toBe(0);
    expect((await task(db, 1, 1))?.completed_at).toBeNull();
  });
});
