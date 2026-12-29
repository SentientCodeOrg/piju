/**
 * Google and subscribed calendar events, kept on the device by calendar month —
 * `dev-docs/2026-09-29-calendar-events-on-clients.md` E2-E5.
 *
 * ⚠️ THE SOURCE IS `GET /api/v1/calendar/chips`, NOT A SYNC RESOURCE. The
 * server rebuilds `google_events` wholesale on every Google sync, so there is
 * no row id or `updated_at` a cursor could follow. Instead every fetch is ONE
 * WHOLE MONTH (1st..last, inside the endpoint's 62-day cap) whatever page asked
 * for it, and its row in `calendar_feed` is REPLACED: a deleted event, a hidden
 * calendar or a disconnected account leaves on the next online read of that
 * month. A page of any mode then slices the months it touches.
 *
 * ⚠️ A MULTI-DAY EVENT SITS IN EVERY MONTH IT CROSSES, so a page spanning two
 * months would hold it twice; `readCalendarFeed` dedupes on the chip's identity.
 *
 * ⚠️ OFFLINE OR FAILED, THE ROW IS READ; it is never cleared by a failure.
 */

import type { Db } from '../store/db';
import { addDays } from '../when/day';
import type { Transport } from './types';

/** One chip as the endpoint sends it — the web's `GoogleEventChip` / `SubscribedEventChip`. */
export interface FeedChip {
  id: null; event_id?: string; title: string; type: 'gcal' | 'ics'; due: string | null; start: string | null;
  time: string | null; minutes: number | null; color: string | null; context: string | null;
  event_hidden?: boolean; url?: string | null;
}

export interface FeedBlockMeta {
  block_id: number; block_task_do: boolean;
  recurrence: { id: number; frequency: string; interval: number; weekdays: string | null; ends_on: string | null } | null;
}

/** What is stored for a month, and what the endpoint answered. */
export interface FeedBody {
  google: FeedChip[];
  subscribed: FeedChip[];
  /** By `Y-m-d`. */
  blocks: Record<string, FeedBlockMeta[]>;
  block_repeat_labels: Record<string, unknown> | null;
}

export interface FeedSlice {
  chips: FeedChip[];
  blocks: Record<string, FeedBlockMeta[]>;
  repeatLabels: Record<string, unknown> | null;
}

export interface FeedOptions {
  /** The client's own online signal. Offline never touches the transport. */
  online: boolean;
  /** Milliseconds; injected by tests. */
  now?: number;
  /** Re-fetch every touched month whatever its age (after a write that changed the answer). */
  force?: boolean;
}

/** E5: a month read online is re-fetched once its row is older than this. */
export const FEED_STALE_MS = 15 * 60_000;
/** E4: month rows kept, oldest `fetched_at` evicted. */
export const FEED_MONTHS_KEPT = 24;

/** `Y-m` of a `Y-m-d`. */
const monthOf = (day: string): string => day.slice(0, 7);

function nextMonth(month: string): string {
  const [year, mon] = month.split('-').map(Number);

  return mon === 12 ? `${year + 1}-01` : `${year}-${String(mon + 1).padStart(2, '0')}`;
}

/** Every `Y-m` the range touches. */
export function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];

  for (let month = monthOf(from); month <= monthOf(to); month = nextMonth(month)) {
    months.push(month);
  }

  return months;
}

function empty(): FeedBody {
  return { google: [], subscribed: [], blocks: {}, block_repeat_labels: null };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function bodyOf(value: unknown): FeedBody | null {
  if (!isRecord(value)) {
    return null;
  }

  return {
    google: Array.isArray(value.google) ? value.google as FeedChip[] : [],
    subscribed: Array.isArray(value.subscribed) ? value.subscribed as FeedChip[] : [],
    blocks: isRecord(value.blocks) ? value.blocks as FeedBody['blocks'] : {},
    block_repeat_labels: isRecord(value.block_repeat_labels) ? value.block_repeat_labels : null,
  };
}

async function stored(db: Db, month: string): Promise<{ body: FeedBody; fetchedAt: number } | null> {
  const row = await db.get<{ body: string; fetched_at: string }>(
    'select body, fetched_at from calendar_feed where month = ?', [month]
  );

  if (row === null) {
    return null;
  }

  try {
    return { body: bodyOf(JSON.parse(row.body)) ?? empty(), fetchedAt: Date.parse(row.fetched_at) };
  } catch {
    return null;
  }
}

const inflight = new WeakMap<Db, Map<string, Promise<void>>>();
/** Bumped by `forgetCalendarFeed`; a GET that started under an older epoch writes nothing. */
const epochs = new WeakMap<Db, number>();

/**
 * ⚠️ SIGN-OUT CALLS THIS BEFORE IT ERASES (`forgetEverything`): a month GET
 * already on the wire must not land A's events in the database B pairs into.
 */
export function forgetCalendarFeed(db: Db): void {
  epochs.set(db, (epochs.get(db) ?? 0) + 1);
  inflight.delete(db);
}

/**
 * One GET for a month, its row replaced on a 200; anything else leaves the row
 * alone. Eviction never drops a month in `keep` (the caller's own read).
 */
function refresh(transport: Transport, db: Db, month: string, now: number, keep: string[]): Promise<void> {
  const epoch = epochs.get(db) ?? 0;
  const pending = inflight.get(db) ?? new Map<string, Promise<void>>();

  inflight.set(db, pending);

  const running = pending.get(month);

  if (running !== undefined) {
    return running;
  }

  const work = (async () => {
    try {
      const last = addDays(`${nextMonth(month)}-01`, -1);
      const answer = await transport({
        method: 'GET', path: '/api/v1/calendar/chips', query: { from: `${month}-01`, to: last },
        headers: { Accept: 'application/json' },
      });
      const body = answer.status === 200 ? bodyOf(answer.body) : null;

      if (body === null || (epochs.get(db) ?? 0) !== epoch) {
        return;
      }

      await db.run(
        'insert into calendar_feed (month, body, fetched_at) values (?, ?, ?) '
        + 'on conflict (month) do update set body = excluded.body, fetched_at = excluded.fetched_at',
        [month, JSON.stringify(body), new Date(now).toISOString()]
      );
      await db.run(
        'delete from calendar_feed where month not in '
        + '(select month from calendar_feed order by fetched_at desc, month desc limit ?) '
        + `and month not in (${keep.map(() => '?').join(', ')})`,
        [FEED_MONTHS_KEPT, ...keep]
      );
    } catch {
      // The row on disk is the answer; a failure never clears it.
    } finally {
      pending.delete(month);
    }
  })();

  pending.set(month, work);

  return work;
}

/**
 * The chips and block facts for `from..to` (`Y-m-d`), from the month rows the
 * range touches, refreshing stale or missing months first (concurrently) when
 * online. A caller wanting the disk answer at once reads with `online: false`
 * first, then online.
 *
 * ⚠️ ONLINE, A MONTH ALREADY BEING FETCHED IS WAITED FOR before its row is
 * read, so a read racing a forced refresh never publishes the row from before
 * the write that forced it.
 */
export async function readCalendarFeed(
  transport: Transport | undefined, db: Db, from: string, to: string, options: FeedOptions
): Promise<FeedSlice> {
  const now = options.now ?? Date.now();
  const slice: FeedSlice = { chips: [], blocks: {}, repeatLabels: null };
  const seen = new Set<string>();
  const months = monthsBetween(from, to);

  if (options.online && transport !== undefined) {
    await Promise.all(months.map(async (month) => {
      await inflight.get(db)?.get(month);
      const row = await stored(db, month);

      if (row === null || options.force === true || now - row.fetchedAt >= FEED_STALE_MS) {
        await refresh(transport, db, month, now, months);
      }
    }));
  }

  for (const month of months) {
    const row = await stored(db, month);

    if (row === null) {
      continue;
    }

    for (const chip of [...row.body.google, ...row.body.subscribed]) {
      const end = chip.due ?? chip.start;
      const key = [chip.type, chip.event_id, chip.title, chip.start, chip.due, chip.time].join('|');

      if (end === null || (chip.start ?? end) > to || end < from || seen.has(key)) {
        continue;
      }

      seen.add(key);
      slice.chips.push(chip);
    }

    for (const [day, metas] of Object.entries(row.body.blocks)) {
      if (day >= from && day <= to) {
        slice.blocks[day] = metas;
      }
    }

    slice.repeatLabels ??= row.body.block_repeat_labels;
  }

  return slice;
}

/**
 * E4: after a successful sync, re-read last month through +2 months — each
 * only once its row is older than `FEED_STALE_MS` (a desktop syncs after every
 * local commit). Sequential, and never throws.
 */
export async function prefetchCalendarFeed(transport: Transport, db: Db, today: string, now = Date.now()): Promise<void> {
  const months: string[] = [];

  for (let month = monthOf(addDays(`${monthOf(today)}-01`, -1)); months.length < 4; month = nextMonth(month)) {
    months.push(month);
  }

  for (const month of months) {
    const row = await stored(db, month);

    if (row === null || now - row.fetchedAt >= FEED_STALE_MS) {
      await refresh(transport, db, month, now, months);
    }
  }
}
