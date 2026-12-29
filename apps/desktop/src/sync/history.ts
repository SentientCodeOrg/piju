/**
 * The desktop boundary around intentional older-history retrieval.
 *
 * The core owns the SQLite schema and feed semantics. This file supplies only
 * desktop concerns: connectivity and batching a reader's overlapping calendar
 * requests. It receives the Db created through the native desktop driver; it
 * neither opens browser storage nor knows an OPFS fallback.
 */

import type { Db } from '@piju/core/store/db';
import {
  hydrateHistory,
  type HistoryHydration,
  type HydratedHistory,
} from '@piju/core/sync/history';
import { historyWindowFor } from '@piju/core/sync/sync';
import type { Transport } from '@piju/core/wire/types';
import { t } from '../../../../resources/js/web/t';

export type Connectivity = () => boolean | Promise<boolean>;

export class HistoryOfflineError extends Error {
  constructor() {
    super(t('desktop_history_online_only'));
    this.name = 'HistoryOfflineError';
  }
}

/** A narrow service used by desktop views when a reader asks for older dates. */
export interface HistoryHydrator {
  hydrate(range: HistoryHydration | HistoryHydration[]): Promise<HydratedHistory[]>;
}

/**
 * Coalesce only requests that overlap in the same workspace. Adjacent ranges
 * remain separate: a one-day gap is not evidence that the client has that day.
 */
export function mergeHistoryRequests(ranges: readonly HistoryHydration[]): HistoryHydration[] {
  const ordered = [...ranges].sort(
    (left, right) => left.tenantId - right.tenantId || left.from.localeCompare(right.from) || left.to.localeCompare(right.to)
  );
  const merged: HistoryHydration[] = [];

  for (const range of ordered) {
    const previous = merged.at(-1);

    if (previous && previous.tenantId === range.tenantId && range.from <= previous.to) {
      if (range.to > previous.to) {
        previous.to = range.to;
      }

      continue;
    }

    merged.push({ ...range });
  }

  return merged;
}

/**
 * Make the only desktop entry point for explicit history hydration.
 *
 * `hydrateHistory` is intentionally invoked after the online check: offline
 * is a known local state, not a failed network operation to surface as one.
 */
export function createHistoryHydrator(
  db: Db,
  transport: Transport,
  isOnline: Connectivity,
): HistoryHydrator {
  return {
    async hydrate(input) {
      const ranges = Array.isArray(input) ? input : [input];

      if (ranges.length === 0) {
        return [];
      }

      if (!await isOnline()) {
        throw new HistoryOfflineError();
      }

      // Validate each original request before mergeHistoryRequests can absorb
      // a reversed interval into a wider valid neighbour.
      for (const range of ranges) {
        historyWindowFor(range.from, range.to);
      }

      const merged = mergeHistoryRequests(ranges);

      const hydrated: HydratedHistory[] = [];
      // One SQLite connection has one transaction owner. Separate ranges must
      // not overlap applyPull transactions, even within one reader gesture.
      for (const range of merged) hydrated.push(await hydrateHistory(db, transport, range));
      return hydrated;
    },
  };
}
