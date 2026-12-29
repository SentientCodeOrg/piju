/**
 * Deliberate retrieval of completed work outside the rolling desktop window.
 *
 * The normal sync cursor cannot recover older rows: it describes changes after
 * the last pull, while history is a new request for a bounded older interval.
 * We therefore start this feed walk at its beginning and apply it through the
 * ordinary transactional pull path, which keeps and replays pending commands.
 */

import type { Db } from '../store/db';
import { applyPull, knownHistoryRanges, rememberHistoryRange, type Applied } from '../store/store';
import { pull } from '../wire/pull';
import type { Transport } from '../wire/types';
import { historyWindowFor, includeHistory, SyncError } from './sync';

export interface HistoryHydration {
  tenantId: number;
  from: string;
  to: string;
}

export interface HydratedHistory {
  range: HistoryHydration;
  applied: Applied;
}

/**
 * Fetch and retain one older-history range.
 *
 * `applyPull` commits all rows (and replays the pending queue) before the
 * marker is written. A failed walk or failed store application therefore never
 * claims that a range is available locally.
 */
export async function hydrateHistory(
  db: Db,
  transport: Transport,
  range: HistoryHydration,
  now = Date.now,
): Promise<HydratedHistory> {
  const requested = historyWindowFor(range.from, range.to);
  const retention = includeHistory(requested, await knownHistoryRanges(db, range.tenantId));
  const walked = await pull(transport, { tenantId: range.tenantId, retention });

  if (walked.actedIn !== range.tenantId) {
    throw new SyncError(
      `Asked for workspace ${range.tenantId} and the server answered for ${walked.actedIn}.`
    );
  }

  // A cursorless history request is an ordinary full feed from the server's
  // view, but it is additive from the local store's view: it must not erase a
  // previously hydrated, older interval merely because this request starts at
  // a later date. `applyPull` still uses its one transaction and replay path;
  // only the server's reset signal is suppressed for this additive import.
  const applied = await applyPull(db, range.tenantId, { ...walked, reset: false }, now(), { advanceCursor: false });

  // The marker is intentionally after the pull transaction: a range means the
  // rows have committed, not merely that a request was started.
  await rememberHistoryRange(db, range.tenantId, range);

  return { range, applied };
}
