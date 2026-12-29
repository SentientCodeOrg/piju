import { describe, expect, it } from 'vitest';
import type { Db } from '@piju/core/store/db';
import { adopt } from '@piju/core/store/apply';
import { realIdFor } from '@piju/core/store/store';
import { world, GALA, STUDIO } from '@piju/core/view/__tests__/world';
import {
  externalToken, importReminders, mapDue, mapPriority, mapReminders, mapTitle, snapOffset, type ImportAlarm, type ImportReminder,
} from '../remindersImport';

/** Every queued row of `type`, args parsed — read back the way a re-import's own lookup would. */
async function queuedRows(db: Db, type: string): Promise<{ seq: number; args: Record<string, unknown> }[]> {
  const rows = await db.all<{ seq: number; args: string }>('select seq, args from queue where type = ? order by seq', [type]);
  return rows.map(row => ({ seq: row.seq, args: JSON.parse(row.args) as Record<string, unknown> }));
}

/** A minimal incomplete reminder, everything else defaulted. */
function reminder(over: Partial<ImportReminder> & { id: string }): ImportReminder {
  return {
    title: 'Untitled', notes: null, dueYear: null, dueMonth: null, dueDay: null, dueHour: null, dueMinute: null,
    priority: 0, alarms: [], hasRecurrenceRules: false,
    ...over,
  };
}

describe('externalToken', () => {
  it('is deterministic, 36 characters, and a valid UUIDv5', async () => {
    const first = await externalToken('account-1', GALA, 10, 'ext-1');
    const again = await externalToken('account-1', GALA, 10, 'ext-1');
    expect(first).toBe(again);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('differs for a different account or a different external id', async () => {
    const base = await externalToken('account-1', GALA, 10, 'ext-1');
    expect(await externalToken('account-2', GALA, 10, 'ext-1')).not.toBe(base);
    expect(await externalToken('account-1', GALA, 10, 'ext-2')).not.toBe(base);
  });

  it('is the same token for the same reminder re-imported into the same board', async () => {
    const first = await externalToken('account-1', GALA, 10, 'ext-1');
    const again = await externalToken('account-1', GALA, 10, 'ext-1');
    expect(first).toBe(again);
  });

  it('differs for the same reminder imported into a different board — client_token is global, not per tenant', async () => {
    const base = await externalToken('account-1', GALA, 10, 'ext-1');
    expect(await externalToken('account-1', GALA, 12, 'ext-1')).not.toBe(base); // same tenant, different space
    expect(await externalToken('account-1', STUDIO, 10, 'ext-1')).not.toBe(base); // different tenant, same space number
  });
});

describe('mapPriority', () => {
  it.each([
    [0, 'medium'], [1, 'high'], [4, 'high'], [5, 'medium'], [6, 'low'], [9, 'low'],
  ] as const)('%i -> %s', (raw, expected) => {
    expect(mapPriority(raw)).toBe(expected);
  });
});

describe('mapDue', () => {
  it('is null/null with no due date at all', () => {
    expect(mapDue({ dueYear: null, dueMonth: null, dueDay: null, dueHour: null, dueMinute: null })).toEqual({ dueDate: null, dueTime: null });
  });

  it('is a date with no time for an all-day reminder', () => {
    expect(mapDue({ dueYear: 2026, dueMonth: 9, dueDay: 25, dueHour: null, dueMinute: null })).toEqual({ dueDate: '2026-09-25', dueTime: null });
  });

  it('carries the time when EventKit set one', () => {
    expect(mapDue({ dueYear: 2026, dueMonth: 9, dueDay: 25, dueHour: 14, dueMinute: 5 })).toEqual({ dueDate: '2026-09-25', dueTime: '14:05' });
  });

  it('reads an hour with no minute as :00 — a legitimate EKReminder shape, not all-day', () => {
    expect(mapDue({ dueYear: 2026, dueMonth: 9, dueDay: 25, dueHour: 15, dueMinute: null })).toEqual({ dueDate: '2026-09-25', dueTime: '15:00' });
  });

  it('drops a minute with no hour — impossible to place, so it reads as all-day', () => {
    expect(mapDue({ dueYear: 2026, dueMonth: 9, dueDay: 25, dueHour: null, dueMinute: 30 })).toEqual({ dueDate: '2026-09-25', dueTime: null });
  });
});

describe('snapOffset', () => {
  it('is a no-op on an exact offset', () => {
    expect(snapOffset(30)).toBe(30);
    expect(snapOffset(1440)).toBe(1440);
  });

  it('snaps to the nearer of two offsets', () => {
    expect(snapOffset(20)).toBe(30); // between 5 and 30, nearer 30
    expect(snapOffset(10)).toBe(5); // between 5 and 30, nearer 5
  });

  it('ties toward the smaller offset', () => {
    // Exactly between 30 and 60 is 45: 30 wins.
    expect(snapOffset(45)).toBe(30);
  });
});

describe('mapReminders', () => {
  it('maps a relative alarm to a snapped positive-minute offset', () => {
    const alarms: ImportAlarm[] = [{ offsetSeconds: -1_800, at: null }]; // 30 min before
    expect(mapReminders(alarms)).toEqual([{ offset: 30 }]);
  });

  it('maps an absolute alarm to an ISO instant', () => {
    const alarms: ImportAlarm[] = [{ offsetSeconds: null, at: 1_790_000_000 }];
    expect(mapReminders(alarms)).toEqual([{ at: new Date(1_790_000_000 * 1000).toISOString() }]);
  });

  it('deduplicates identical specs and caps at five', () => {
    const alarms: ImportAlarm[] = [
      { offsetSeconds: -1_800, at: null }, { offsetSeconds: -1_800, at: null }, // dup
      { offsetSeconds: -60, at: null }, { offsetSeconds: -300, at: null }, { offsetSeconds: -86_400, at: null },
      { offsetSeconds: -172_800, at: null }, { offsetSeconds: -604_800, at: null },
    ];
    const specs = mapReminders(alarms);
    expect(specs.length).toBe(5);
    expect(new Set(specs.map(spec => JSON.stringify(spec))).size).toBe(5);
  });
});

describe('mapTitle', () => {
  it('passes an ordinary title through untouched', () => {
    expect(mapTitle('Buy milk')).toEqual({ title: 'Buy milk', overflow: null });
  });

  it('trims surrounding whitespace', () => {
    expect(mapTitle('  Buy milk  ')).toEqual({ title: 'Buy milk', overflow: null });
  });

  it('falls back to the untitled key when empty, or whitespace-only, after trimming', () => {
    expect(mapTitle('')).toEqual({ title: 'Untitled reminder', overflow: null });
    expect(mapTitle('   ')).toEqual({ title: 'Untitled reminder', overflow: null });
  });

  it('cuts a title over 255 characters at 255, carrying the rest as overflow', () => {
    const long = 'a'.repeat(300);
    const { title, overflow } = mapTitle(long);
    expect(title).toBe('a'.repeat(255));
    expect(overflow).toBe('a'.repeat(45));
    expect(title.length).toBe(255);
  });

  it('is exactly 255 with no overflow at the boundary', () => {
    const exact = 'a'.repeat(255);
    expect(mapTitle(exact)).toEqual({ title: exact, overflow: null });
  });
});

/**
 * `realIdFor` only finds a POSITIVE id (`store.ts`'s own rule): a freshly
 * queued `task.create` lands at a negative, locally-minted one until a sync
 * adopts it. `importReminders` itself no longer relies on it (it checks
 * `tasks` directly, any sign), but these tests still use it to confirm the
 * real, synced row exists after adoption.
 */
async function adoptEverything(db: Db, tenantId: number): Promise<void> {
  const minted = await db.all<{ id: number }>('select id from tasks where tenant_id = ? and id < 0', [tenantId]);
  for (const { id } of minted) {
    await adopt(db, tenantId, id, 1_000_000 - id);
  }
}

describe('importReminders', () => {
  it('imports incomplete reminders once, and a re-import after sync is idempotent', async () => {
    const db = await world();
    const items: ImportReminder[] = [
      reminder({ id: 'ext-a', title: 'Buy milk', dueYear: 2026, dueMonth: 9, dueDay: 25, priority: 2 }),
      reminder({ id: 'ext-b', title: 'Call the vet', notes: 'ask about the vaccine', priority: 8, alarms: [{ offsetSeconds: -1_800, at: null }] }),
      reminder({ id: 'ext-c', title: 'Renew the passport', hasRecurrenceRules: true }),
    ];

    const first = await importReminders(db, 'account-1', GALA, 10, items);
    expect(first).toEqual({ imported: 3, alreadyThere: 0, repeatsNotCarried: 1 });

    // The exact task.create args, not just "a row exists" — every field a
    // reminder can carry, for the two rows that carry the most of them.
    const created = await queuedRows(db, 'task.create');
    expect(created).toHaveLength(3);
    const tokenA = await externalToken('account-1', GALA, 10, 'ext-a');
    expect(created[0].args).toEqual({
      space_id: 10, title: 'Buy milk', client_token: tokenA, due_date: '2026-09-25', priority: 'high',
    });
    const tokenB = await externalToken('account-1', GALA, 10, 'ext-b');
    expect(created[1].args).toEqual({
      space_id: 10, title: 'Call the vet', client_token: tokenB, description: 'ask about the vaccine', priority: 'low',
    });

    // `task.reminders`' own target is the LOCAL id `task.create` just minted
    // (negative — nothing has synced yet), not some other id.
    const reminderRows = await queuedRows(db, 'task.reminders');
    expect(reminderRows).toHaveLength(1);
    const mintedForB = await db.get<{ id: number }>('select id from tasks where client_token = ?', [tokenB]);
    expect(mintedForB?.id).toBeLessThan(0);
    expect(reminderRows[0].args).toEqual({ task_id: mintedForB?.id, reminders: [{ offset: 30 }] });

    await adoptEverything(db, GALA); // simulate the sync between two imports

    // A reminder that already landed (by `client_token`) is skipped, not re-created.
    const second = await importReminders(db, 'account-1', GALA, 10, items);
    expect(second).toEqual({ imported: 0, alreadyThere: 3, repeatsNotCarried: 0 });

    expect(await realIdFor(db, GALA, tokenA)).not.toBeNull();
  });

  it('is idempotent even BEFORE the first import syncs — the negative, not-yet-adopted id still counts as already there', async () => {
    const db = await world();
    const items: ImportReminder[] = [
      reminder({ id: 'ext-a', title: 'Buy milk' }),
      reminder({ id: 'ext-b', title: 'Call the vet' }),
    ];

    const first = await importReminders(db, 'account-1', GALA, 10, items);
    expect(first).toEqual({ imported: 2, alreadyThere: 0, repeatsNotCarried: 0 });

    const countAfterFirst = await db.get<{ c: number }>("select count(*) as c from queue where type = 'task.create'", []);
    expect(countAfterFirst?.c).toBe(2);

    // No adoption in between: every minted row is still negative/local.
    const second = await importReminders(db, 'account-1', GALA, 10, items);
    expect(second).toEqual({ imported: 0, alreadyThere: 2, repeatsNotCarried: 0 });

    // No duplicate task.create/task.reminders queued for the same, still-unsynced tokens.
    const countAfterSecond = await db.get<{ c: number }>("select count(*) as c from queue where type = 'task.create'", []);
    expect(countAfterSecond?.c).toBe(2);
  });

  it('mints a distinct client_token — and so imports again — for the same reminder into a different board', async () => {
    const db = await world();
    const items: ImportReminder[] = [reminder({ id: 'ext-a', title: 'Buy milk' })];

    const intoGala = await importReminders(db, 'account-1', GALA, 10, items);
    expect(intoGala).toEqual({ imported: 1, alreadyThere: 0, repeatsNotCarried: 0 });

    // Same account, same external id, different board (still within GALA, a different space).
    const intoProgramme = await importReminders(db, 'account-1', GALA, 12, items);
    expect(intoProgramme).toEqual({ imported: 1, alreadyThere: 0, repeatsNotCarried: 0 });

    const countAfter = await db.get<{ c: number }>("select count(*) as c from queue where type = 'task.create'", []);
    expect(countAfter?.c).toBe(2);
  });

  it('adds up imported vs already-there vs repeats-not-carried across a mixed fixture', async () => {
    const db = await world();
    const items: ImportReminder[] = [
      reminder({ id: 'r1', title: 'One' }),
      reminder({ id: 'r2', title: 'Two', hasRecurrenceRules: true }),
      reminder({ id: 'r3', title: 'Three', hasRecurrenceRules: true }),
    ];
    await importReminders(db, 'account-9', GALA, 10, [items[0]]);
    await adoptEverything(db, GALA); // simulate the sync between two imports
    const summary = await importReminders(db, 'account-9', GALA, 10, items);
    expect(summary).toEqual({ imported: 2, alreadyThere: 1, repeatsNotCarried: 2 });
  });

  it('MED-2: a title over 255 characters is cut for task.create, and the overflow is prepended to the description', async () => {
    const db = await world();
    const long = 'a'.repeat(260);
    const items: ImportReminder[] = [reminder({ id: 'ext-a', title: long, notes: 'the notes' })];

    const summary = await importReminders(db, 'account-1', GALA, 10, items);
    expect(summary).toEqual({ imported: 1, alreadyThere: 0, repeatsNotCarried: 0 });

    const [created] = await queuedRows(db, 'task.create');
    expect((created.args.title as string).length).toBe(255);
    expect(created.args.title).toBe('a'.repeat(255));
    expect(created.args.description).toBe(`${'a'.repeat(5)}\n\nthe notes`);
  });

  it('MED-4: a second call while one is still running does not start a second, overlapping import', async () => {
    const db = await world();
    const items: ImportReminder[] = [reminder({ id: 'ext-a', title: 'Buy milk' })];

    // Neither call is awaited before the other starts.
    const firstCall = importReminders(db, 'account-1', GALA, 10, items);
    const secondCall = importReminders(db, 'account-1', GALA, 10, items);

    const [first, second] = await Promise.all([firstCall, secondCall]);
    // The in-flight guard hands the second caller the SAME run's own result.
    expect(second).toEqual(first);
    expect(first).toEqual({ imported: 1, alreadyThere: 0, repeatsNotCarried: 0 });

    // Only one run's worth of rows queued — the second call never started its own.
    const created = await queuedRows(db, 'task.create');
    expect(created).toHaveLength(1);
  });

  it('MED-4: a call after the in-flight one finishes runs its own, separate import', async () => {
    const db = await world();
    const items: ImportReminder[] = [reminder({ id: 'ext-a', title: 'Buy milk' })];
    const others: ImportReminder[] = [reminder({ id: 'ext-b', title: 'Call the vet' })];

    await importReminders(db, 'account-1', GALA, 10, items);
    const second = await importReminders(db, 'account-1', GALA, 10, others);
    expect(second).toEqual({ imported: 1, alreadyThere: 0, repeatsNotCarried: 0 });

    const created = await queuedRows(db, 'task.create');
    expect(created).toHaveLength(2);
  });
});
