/**
 * The facts above a day note, read from the local store (daily-note plan D1).
 * `JournalFacts.php` is the other half; its docblock lists the same keys.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Db } from '../../store/db';
import { createNote } from '../../actions/write';
import { freshDb } from '../../store/node';
import { applyPull, rememberMe, rememberWorkspaces, type Applicable } from '../../store/store';
import type { HabitWireRow, HabitsWire } from '../../wire/types';
import { journalFacts, journalLongDate, type JournalFacts } from '../journal';

const TODAY = '2026-10-29';
const DAY = '2026-10-28';
const ME = 900;
/** `TODAY` − 42: the day the feed's first habit code names. */
const FROM = '2026-09-17';

let db: Db;

const page = (habits: HabitsWire): Applicable => ({
  cursor: 'c1', reset: false, personalSpaceId: null, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] }, habits,
});

/** A task on the team board (10), or on the reader's own board (5) when `listed`. */
async function task(
  id: number,
  title: string,
  over: { due?: string | null; time?: string | null; done?: string | null; assignee?: number | null; type?: string; listed?: boolean } = {}
): Promise<void> {
  await db.run(
    'insert into tasks (tenant_id, id, space_id, title, type, priority, assigned_to, due_date, due_time, completed_at) values (1, ?, 10, ?, ?, ?, ?, ?, ?, ?)',
    [id, title, over.type ?? 'task', 'medium', over.assignee === undefined ? null : over.assignee, over.due ?? null, over.time ?? null, over.done ?? null]
  );

  if (over.listed === true) {
    await db.run('insert into links (tenant_id, task_id, space_id, rank, is_home, is_listed) values (1, ?, 5, ?, 0, 1)', [id, '']);
  }
}

const facts = (day = DAY, today = TODAY, meetings: JournalFacts['meetings'] = []) => journalFacts(db, day, { today, meetings });

beforeEach(async () => {
  db = await freshDb();
  await rememberWorkspaces(db, [{ id: 1, name: 'Gala', is_default: true }]);
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (1, 5, 'Mine', 'private', 1), (1, 10, 'Gala board', 'team', 0)");
  await rememberMe(db, { id: ME, name: 'Reader', initials: 'RE' });
});

afterEach(async () => {
  await db.close();
});

describe('the plate: due and done', () => {
  it('splits what was due from what was finished, over the reader\'s plate and nothing else', async () => {
    // Unassigned, on the reader's own board: theirs.
    await task(1, 'Call the printer', { due: DAY, listed: true });
    // A colleague's task handed to the reader, finished that day: due AND done, shown once, as due.
    await task(2, 'Review the deck', { due: DAY, assignee: ME, done: '2026-10-28T10:00:00Z' });
    // Somebody else's, off the reader's board.
    await task(3, 'Not mine', { due: DAY, assignee: 901 });
    // An approval is the approver's queue, not the plate's day.
    await task(4, 'Sign off', { due: DAY, assignee: ME, type: 'approval' });
    // Finished that day, due another: done.
    await task(5, 'Ship the billing page', { due: '2026-10-20', assignee: ME, done: '2026-10-28T12:00:00Z' });
    // Finished that day with no date at all, on the reader's board: done.
    await task(6, 'Tidy the inbox', { done: '2026-10-28T08:00:00Z', listed: true });
    // Finished another day.
    await task(7, 'Last week', { assignee: ME, done: '2026-10-20T08:00:00Z' });
    // Timed tasks come first within the day, undated-time last.
    await task(8, 'Stand up', { due: DAY, time: '09:00', assignee: ME });

    const found = await facts();

    expect(found.due).toEqual([
      { id: 8, title: 'Stand up', done: false, url: '/t/8' },
      { id: 1, title: 'Call the printer', done: false, url: '/t/1' },
      { id: 2, title: 'Review the deck', done: true, url: '/t/2' },
    ]);
    expect(found.done).toEqual([
      { id: 6, title: 'Tidy the inbox', url: '/t/6' },
      { id: 5, title: 'Ship the billing page', url: '/t/5' },
    ]);
  });

  it('keeps a snoozed or parked task in the day it was due: a record lists every task due that day', async () => {
    await task(1, 'Snoozed now', { due: DAY, assignee: ME });
    await task(2, 'Parked now', { due: DAY, assignee: ME });
    await task(3, 'Plain', { due: DAY, assignee: ME });
    await db.run("insert into mine_flags (tenant_id, task_id, snoozed_until, parked) values (1, 1, '2026-11-15', 0), (1, 2, null, 1)");

    expect((await facts()).due.map((row) => row.id)).toEqual([1, 2, 3]);
  });

  it('reads the day in the device zone, not the UTC date', async () => {
    const was = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles';

    try {
      // Los Angeles is UTC−7 on the 28th: that day runs 07:00Z on the 28th to 07:00Z on the 29th.
      await task(1, 'Late the evening before', { assignee: ME, done: '2026-10-28T06:59:00Z' });
      await task(2, 'Just after midnight', { assignee: ME, done: '2026-10-28T07:00:00Z' });
      await task(3, 'Last minute of the day', { assignee: ME, done: '2026-10-29T06:59:00Z' });
      await task(4, 'First minute of the next', { assignee: ME, done: '2026-10-29T07:00:00Z' });

      expect((await facts()).done.map((one) => one.id)).toEqual([2, 3]);
    } finally {
      if (was === undefined) delete process.env.TZ; else process.env.TZ = was;
    }
  });

  it('caps both lists at fifty and cuts a long title at 160', async () => {
    for (let id = 1; id <= 60; id++) {
      await task(id, id === 1 ? 'x'.repeat(200) : `Due ${id}`, { due: DAY, assignee: ME });
      await task(100 + id, `Done ${id}`, { assignee: ME, done: '2026-10-28T10:00:00Z' });
    }

    const found = await facts();

    expect(found.due).toHaveLength(50);
    expect(found.done).toHaveLength(50);
    expect(found.due[0].title).toBe('x'.repeat(160));
  });
});

describe('the priority', () => {
  it('is the day\'s sentence, ticked from the linked task when this device holds it', async () => {
    await task(1, 'Investor update', { assignee: ME, done: '2026-10-28T10:00:00Z' });
    await db.run("insert into day_priorities (day, title, task_id, task_tenant_id) values (?, 'Send the investor update', 1, 1)", [DAY]);

    expect((await facts()).priority).toEqual({ title: 'Send the investor update', taskId: 1, done: true });
  });

  it('draws the sentence with no tick when the task is not here, or never linked', async () => {
    await db.run("insert into day_priorities (day, title, task_id, task_tenant_id) values (?, 'Linked elsewhere', 99, 1)", [DAY]);
    await db.run("insert into day_priorities (day, title, task_id, task_tenant_id) values (?, 'Just words', null, null)", ['2026-10-27']);

    expect((await facts()).priority).toEqual({ title: 'Linked elsewhere', taskId: null, done: null });
    expect((await facts('2026-10-27')).priority).toEqual({ title: 'Just words', taskId: null, done: null });
    expect((await facts('2026-10-26')).priority).toBeNull();
  });
});

describe('the habits', () => {
  /** One code per day from `FROM`, `at` named in the day's own index. */
  const wire = (id: number, title: string, at: Record<number, number | null>, over: Partial<HabitWireRow> = {}): HabitWireRow => {
    const codes: (number | null)[] = Array.from({ length: 48 }, () => 0);

    for (const [index, code] of Object.entries(at)) codes[Number(index)] = code;

    return { id, title, streak: 0, days: codes.map((code) => (code === null ? '' : String(code))).join(','), ...over };
  };

  // DAY is index 41 of a window starting on FROM.
  const index = 41;

  async function held(rows: HabitWireRow[], enabled = true): Promise<void> {
    await applyPull(db, 1, page({ from: FROM, enabled, rows }));
  }

  it('says kept, missed or skipped for the habits expected that day, and leaves out the ones that were not', async () => {
    await held([
      wire(1, 'Run', { [index]: 1 }),
      wire(2, 'Read', { [index]: 0 }),
      wire(3, 'Floss', { [index]: -1 }),
      wire(4, 'Stretch', { [index]: null }),
      wire(5, 'Water', { [index]: 3 }, { goal: 3 }),
      wire(6, 'Walk', { [index]: 2 }, { goal: 3 }),
    ]);

    expect((await facts()).habits).toEqual([
      { id: 1, name: 'Run', state: 'kept' },
      { id: 2, name: 'Read', state: 'missed' },
      { id: 3, name: 'Floss', state: 'skipped' },
      { id: 5, name: 'Water', state: 'kept' },
      { id: 6, name: 'Walk', state: 'missed' },
    ]);
  });

  it('leaves the section out when the stored codes do not cover the day, or the day has not happened', async () => {
    await held([wire(1, 'Run', { [index]: 1 })]);

    // Before the first code.
    expect((await facts('2026-09-16')).habits).toEqual([]);
    // After the reader's today.
    expect((await facts('2026-10-30')).habits).toEqual([]);
    // A device a few days behind its last pull: the day is past the window's 42.
    expect((await facts('2026-11-01', '2026-11-02')).habits).toEqual([]);
    // The window's own edges are inside it.
    expect((await facts(FROM)).habits).toHaveLength(1);
    expect((await facts(TODAY)).habits).toHaveLength(1);
  });

  it('draws nothing when the account has Habits switched off', async () => {
    await held([wire(1, 'Run', { [index]: 1 })], false);

    expect((await facts()).habits).toEqual([]);
  });
});

describe('the day plan', () => {
  it('joins a block to its task\'s title, in start order, ending at the block\'s length', async () => {
    await task(7, 'Billing page', { assignee: ME });
    await db.run('insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes) values (1, 1, 7, null, ?, ?, ?)', [DAY, '10:00', 120]);
    await db.run('insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes) values (1, 2, null, ?, ?, ?, ?)', ['Stand-up', DAY, '09:00', 30]);
    await db.run('insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes) values (1, 3, null, ?, ?, ?, ?)', ['Late', DAY, '23:30', 120]);
    await db.run('insert into time_blocks (tenant_id, id, task_id, title, block_date, start_time, duration_minutes) values (1, 4, null, ?, ?, ?, ?)', ['Another day', '2026-10-29', '09:00', 30]);

    expect((await facts()).blocks).toEqual([
      { title: 'Stand-up', start: '09:00', end: '09:30', taskId: null },
      { title: 'Billing page', start: '10:00', end: '12:00', taskId: 7 },
      { title: 'Late', start: '23:30', end: '23:59', taskId: null },
    ]);
  });

  it('passes the host\'s meetings through, capped and cut', async () => {
    const meetings = Array.from({ length: 60 }, (_, at) => ({ title: at === 0 ? 'm'.repeat(200) : `Meeting ${at}`, start: '14:00', end: '15:00' }));
    const found = await facts(DAY, TODAY, meetings);

    expect(found.meetings).toHaveLength(50);
    expect(found.meetings[0]).toEqual({ title: 'm'.repeat(160), start: '14:00', end: '15:00' });
    expect((await facts(DAY, TODAY, [{ title: 'All day', start: null, end: null }])).meetings).toEqual([{ title: 'All day', start: null, end: null }]);
  });

  it('has exactly the documented keys, nothing else', async () => {
    expect(Object.keys(await facts()).sort()).toEqual(['blocks', 'day', 'done', 'due', 'habits', 'meetings', 'priority']);
  });
});

describe('the long date', () => {
  it('says the weekday and the day with no year, day first in English', () => {
    expect(journalLongDate('2026-10-29', 'en')).toMatch(/^Thursday,? 29 October$/);
    expect(journalLongDate('2026-10-29', 'it')).toMatch(/^giovedì,? 29 ottobre$/);
  });

  it('does not slip a day in a zone behind UTC', () => {
    const was = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles';

    try {
      expect(journalLongDate('2026-10-29', 'en')).toMatch(/^Thursday,? 29 October$/);
    } finally {
      if (was === undefined) delete process.env.TZ; else process.env.TZ = was;
    }
  });
});

describe('a day note on the device', () => {
  it('is created with its day in the command and in the local row', async () => {
    const made = await createNote(db, 1, { spaceId: 5, title: DAY, body: '## Plan', journalDay: DAY });

    expect(JSON.parse((await db.get<{ args: string }>('select args from queue where seq = ?', [made.seq]))!.args))
      .toMatchObject({ space_id: 5, title: DAY, journal_day: DAY });
    expect(await db.all('select title, journal_day from notes where id = ?', [-made.seq])).toEqual([{ title: DAY, journal_day: DAY }]);

    // An ordinary note says nothing about a day.
    const plain = await createNote(db, 1, { spaceId: 5, title: 'Plain' });

    expect(JSON.parse((await db.get<{ args: string }>('select args from queue where seq = ?', [plain.seq]))!.args)).not.toHaveProperty('journal_day');
    expect(await db.all('select journal_day from notes where id = ?', [-plain.seq])).toEqual([{ journal_day: null }]);
  });

  it('is stored from the pull, and an older server that sends no key reads as an ordinary note', async () => {
    const note = { space_id: 5, folder_id: null, body: '', rank: '', pinned_at: null, updated_at: '2026-10-29T09:00:00Z' };
    await applyPull(db, 1, {
      cursor: 'c1', reset: false, personalSpaceId: null, spaces: [], sections: [], tasks: [], links: [], labels: [],
      tombstones: { space: [], section: [], task: [] },
      notes: [{ id: 1, title: DAY, journal_day: DAY, ...note }, { id: 2, title: 'Old server', ...note }],
    });

    expect(await db.all('select id, journal_day from notes order by id')).toEqual([{ id: 1, journal_day: DAY }, { id: 2, journal_day: null }]);
  });
});
