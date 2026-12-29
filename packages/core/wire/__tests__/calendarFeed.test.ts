import { describe, expect, it } from 'vitest';
import { freshDb } from '../../store/node';
import { forgetEverything } from '../../store/store';
import { FEED_MONTHS_KEPT, FEED_STALE_MS, prefetchCalendarFeed, readCalendarFeed, type FeedChip } from '../calendarFeed';
import type { Transport, WireRequest } from '../types';

const chip = (over: Partial<FeedChip>): FeedChip => ({
  id: null, event_id: 'e1', title: 'Standup', type: 'gcal', due: '2026-10-05', start: '2026-10-05',
  time: '09:00', minutes: 30, color: null, context: 'Work', ...over,
});

/** A server whose answer per month is `months[Y-m]`; `null` = a 500. */
function server(months: Record<string, FeedChip[] | null>) {
  const asked: WireRequest[] = [];
  const transport: Transport = async (request) => {
    asked.push(request);
    const chips = months[request.query!.from.slice(0, 7)];

    return chips === null || chips === undefined
      ? { status: 500, headers: {}, body: null }
      : { status: 200, headers: {}, body: { google: chips, subscribed: [], blocks: {}, block_repeat_labels: null } };
  };

  return { transport, asked };
}

const T0 = Date.parse('2026-10-01T10:00:00Z');

describe('the calendar feed', () => {
  it('asks for the whole month, and replaces its row on the next read', async () => {
    const db = await freshDb();
    const one = server({ '2026-10': [chip({})] });

    const first = await readCalendarFeed(one.transport, db, '2026-10-05', '2026-10-05', { online: true, now: T0 });

    expect(one.asked[0].query).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(first.chips.map((c) => c.title)).toEqual(['Standup']);

    const gone = server({ '2026-10': [] });
    const later = await readCalendarFeed(gone.transport, db, '2026-10-05', '2026-10-05', { online: true, now: T0 + 16 * 60_000 });

    expect(later.chips).toEqual([]);
  });

  it('does not re-fetch a month younger than 15 minutes', async () => {
    const db = await freshDb();
    const one = server({ '2026-10': [chip({})] });

    await readCalendarFeed(one.transport, db, '2026-10-05', '2026-10-05', { online: true, now: T0 });
    await readCalendarFeed(one.transport, db, '2026-10-06', '2026-10-06', { online: true, now: T0 + 60_000 });

    expect(one.asked).toHaveLength(1);
  });

  it('offline reads the row and never touches the transport', async () => {
    const db = await freshDb();
    const one = server({ '2026-10': [chip({})] });

    await readCalendarFeed(one.transport, db, '2026-10-05', '2026-10-05', { online: true, now: T0 });
    const off = server({});
    const read = await readCalendarFeed(off.transport, db, '2026-10-05', '2026-10-11', { online: false, now: T0 });

    expect(off.asked).toEqual([]);
    expect(read.chips).toHaveLength(1);
  });

  it('keeps the old row when the GET fails', async () => {
    const db = await freshDb();

    await readCalendarFeed(server({ '2026-10': [chip({})] }).transport, db, '2026-10-05', '2026-10-05', { online: true, now: T0 });
    const read = await readCalendarFeed(server({ '2026-10': null }).transport, db, '2026-10-05', '2026-10-05', { online: true, now: T0 + 20 * 60_000 });

    expect(read.chips).toHaveLength(1);
  });

  it('slices by overlap: a week across two months reads both rows', async () => {
    const db = await freshDb();
    const one = server({
      '2026-09': [chip({ event_id: 'a', title: 'A', due: '2026-09-30', start: '2026-09-30' }), chip({ event_id: 'z', title: 'Z', due: '2026-09-02', start: '2026-09-02' })],
      '2026-10': [chip({ event_id: 'b', title: 'B', due: '2026-10-02', start: '2026-10-02' })],
    });

    const read = await readCalendarFeed(one.transport, db, '2026-09-28', '2026-10-04', { online: true, now: T0 });

    expect(read.chips.map((c) => c.title)).toEqual(['A', 'B']);
    expect(one.asked).toHaveLength(2);
  });

  it('returns a multi-day event that crosses months once, and a bar that began earlier', async () => {
    const db = await freshDb();
    const trip = chip({ event_id: 'trip', title: 'Trip', start: '2026-09-29', due: '2026-10-02', time: null, minutes: null });
    const one = server({ '2026-09': [trip], '2026-10': [trip] });

    const read = await readCalendarFeed(one.transport, db, '2026-09-28', '2026-10-04', { online: true, now: T0 });
    expect(read.chips).toHaveLength(1);

    const october = await readCalendarFeed(one.transport, db, '2026-10-01', '2026-10-01', { online: false, now: T0 });
    expect(october.chips).toHaveLength(1);
  });

  it('keeps 24 months, evicting the oldest fetch', async () => {
    const db = await freshDb();
    const all: Record<string, FeedChip[]> = {};
    const months: string[] = [];

    for (let i = 0; i < FEED_MONTHS_KEPT + 1; i += 1) {
      const month = `${2024 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;

      months.push(month);
      all[month] = [];
    }

    const one = server(all);

    for (const [i, month] of months.entries()) {
      await readCalendarFeed(one.transport, db, `${month}-01`, `${month}-01`, { online: true, now: T0 + i * 1000 });
    }

    const rows = await db.all<{ month: string }>('select month from calendar_feed order by month');

    expect(rows).toHaveLength(FEED_MONTHS_KEPT);
    expect(rows.map((r) => r.month)).not.toContain(months[0]);
  });

  it('prefetches last month through +2, across a year end', async () => {
    const db = await freshDb();
    const one = server({});

    await prefetchCalendarFeed(one.transport, db, '2026-11-15', T0);

    expect(one.asked.map((r) => r.query!.from)).toEqual(['2026-10-01', '2026-11-01', '2026-12-01', '2027-01-01']);
  });
  it('prefetch skips a month read within 15 minutes', async () => {
    const db = await freshDb();
    const one = server({ '2026-10': [chip({})] });

    await readCalendarFeed(one.transport, db, '2026-10-05', '2026-10-05', { online: true, now: T0 });
    const again = server({});
    await prefetchCalendarFeed(again.transport, db, '2026-11-15', T0 + FEED_STALE_MS - 1);

    expect(again.asked.map((r) => r.query!.from)).toEqual(['2026-11-01', '2026-12-01', '2027-01-01']);
  });

  it('never evicts a month the same read just touched', async () => {
    const db = await freshDb();
    const one = server(Object.fromEntries(['2024', '2025', '2026'].flatMap((year) =>
      Array.from({ length: 12 }, (_unused, at) => [`${year}-${String(at + 1).padStart(2, '0')}`, []]))));

    // 25 months in one read, all stamped with the same `now`.
    await readCalendarFeed(one.transport, db, '2024-01-01', '2026-01-31', { online: true, now: T0 });

    expect(await db.all('select month from calendar_feed')).toHaveLength(FEED_MONTHS_KEPT + 1);
  });

  it('a read waits for a refresh of its month already on the wire', async () => {
    const db = await freshDb();
    await readCalendarFeed(server({ '2026-10': [chip({})] }).transport, db, '2026-10-05', '2026-10-05', { online: true, now: T0 });

    let answer!: () => void;
    const slow: Transport = () => new Promise((resolve) => {
      answer = () => resolve({ status: 200, headers: {}, body: { google: [chip({ event_hidden: true })], subscribed: [], blocks: {}, block_repeat_labels: null } });
    });
    const forced = readCalendarFeed(slow, db, '2026-10-05', '2026-10-05', { online: true, force: true, now: T0 + 1000 });
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The row is fresh, so this read would not fetch — but it must not publish the pre-write row either.
    const racing = readCalendarFeed(server({}).transport, db, '2026-10-05', '2026-10-05', { online: true, now: T0 + 2000 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    answer();

    expect((await racing).chips[0].event_hidden).toBe(true);
    expect((await forced).chips[0].event_hidden).toBe(true);
  });

  it('a GET that lands after sign-out writes nothing', async () => {
    const db = await freshDb();
    let answer!: () => void;
    const slow: Transport = () => new Promise((resolve) => {
      answer = () => resolve({ status: 200, headers: {}, body: { google: [chip({})], subscribed: [], blocks: {}, block_repeat_labels: null } });
    });

    const prefetch = prefetchCalendarFeed(slow, db, '2026-10-15', T0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await forgetEverything(db);
    answer();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(await db.all('select month from calendar_feed')).toEqual([]);
    void prefetch;
  });
});
