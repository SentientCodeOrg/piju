/**
 * S1 of the phone's web-parity plan: the feed grew `recurrence` and
 * `approval_status` on each task row and a whole-set `time_entries`, and the
 * command vocabulary grew `task.repeat`, `task.approve` and `time.delete`.
 *
 * ⚠️ THIS BUILD IS THE "OLD CLIENT" FOR THOSE KEYS: its store has no column or
 * table for any of them yet (A2 and E add them). The recorded answers must
 * still decode and apply, the new keys ignored, or a deploy of S1 would break
 * every phone in the wild on its next pull.
 */

import { describe, expect, it } from 'vitest';

import { pull } from '../../wire/pull';
import { readBatch } from '../../wire/results';
import { recorded } from '../../wire/__tests__/fixtures';
import { freshDb } from '../node';
import { applyPull } from '../store';

describe('the parity keys, read by a build that predates them', () => {
  it('applies the recorded pull and ignores recurrence, approval_status, time_entries and their tombstones', async () => {
    const body = recorded.syncWithParity.body as {
      tasks: Array<Record<string, unknown>>;
      time_entries: unknown[];
      tombstones: Record<string, number[]>;
    };
    expect(body.tasks.some((row) => row.recurrence !== null)).toBe(true);
    expect(body.tasks.some((row) => row.approval_status === 'approved')).toBe(true);
    expect(body.time_entries.length).toBeGreaterThan(0);
    expect(body.tombstones.time_entry.length).toBeGreaterThan(0);

    const db = await freshDb();
    const walked = await pull(async () => recorded.syncWithParity, { tenantId: 1 });

    await applyPull(db, 1, walked);

    const stored = await db.all<{ id: number }>('select id from tasks where tenant_id = 1 order by id');
    expect(stored.map((row) => row.id)).toEqual(body.tasks.map((row) => Number(row.id)).sort((a, b) => a - b));
  });

  it('reads the three new commands\' answers as ordinary results', () => {
    const outcome = readBatch(recorded.commandsParity);

    expect(outcome.results.map((result) => [result.type, result.status])).toEqual([
      ['task.repeat', 'ok'],
      ['task.approve', 'ok'],
      ['time.delete', 'ok'],
      ['task.log_time', 'ok'],
    ]);
  });
});
