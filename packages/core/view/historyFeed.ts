/**
 * The task detail's History feed, as a pure function: order, folds and cut.
 * Tier A: no React, no DOM, so the web, the desktop and the phone draw the
 * same feed from the same rules. Shaped structurally, so a view's own row and
 * comment types flow through.
 */

export type HistoryFilter = 'all' | 'comments';

/** The part of a timeline row the feed reads. */
export interface HistoryRow {
  /** The server's event id: a change's identity when present, stable as older pages join. */
  id?: number | null;
  text: string;
  actor: string;
  /** ISO 8601 instant, what the feed orders by. Absent or unparsable sorts as the oldest. */
  stamp?: string | null;
  /** `commented` rows repeat a comment card and are not drawn. */
  type?: string | null;
}

/** The part of a comment the feed reads. */
export interface HistoryComment {
  pinned?: boolean;
  created_at?: string | null;
}

/** How many feed entries show before the oldest fold behind "Show N more". */
const HISTORY_SHORT = 10;

/** A run of this many changes or more folds to its latest one. */
const RUN_FOLDS_AT = 3;

/** The run nearest the newest end shows this many of its latest changes before it folds. */
const NEWEST_RUN_SHOWS = 3;

/**
 * One timeline row. `n` is its place among the rows the feed keeps, oldest
 * first (test ids only); `id` is what it is, so it survives the 50-row window
 * sliding.
 */
export type HistoryChange<R extends HistoryRow = HistoryRow> = { row: R; n: number; id: string };

/** One thing the feed draws. A folded run counts as one. */
export type HistoryEntry<C extends HistoryComment = HistoryComment, R extends HistoryRow = HistoryRow> =
  | { kind: 'comment'; comment: C }
  | { kind: 'change'; change: HistoryChange<R> }
  // `run` numbers runs from the oldest (test ids); `id` is its oldest change's (which changes when older rows join it: ask any of `changes`' ids). `changes` are all of
  // them in reading order and `shown` the tail left visible while it is folded.
  | { kind: 'run'; run: number; id: string; changes: HistoryChange<R>[]; shown: HistoryChange<R>[] };

const momentOf = (iso: string | null | undefined): number => {
  const ms = iso ? Date.parse(iso) : NaN;

  return Number.isNaN(ms) ? 0 : ms;
};

/**
 * Pure: the order, folds and cut of the feed.
 *
 * Pinned comments lead whatever the order and are not repeated in place.
 * Unpinned comments and (filter All) the timeline rows merge by time; a
 * `commented` row is dropped, its card is already there. `timeline` arrives
 * newest first, so it is reversed before the stable sort and rows that share
 * a stamp keep their sequence. Consecutive rows are a run: three or more fold
 * to their latest, except the run nearest the newest end, which shows its
 * latest three. `entries` is in reading order with the oldest `hidden` of
 * them cut unless `showAll`. `capAt` is the entry the cap notice sits beside,
 * on its older side (before it oldest first, after it otherwise), or -1.
 */
export function historyFeed<C extends HistoryComment, R extends HistoryRow>(input: {
  comments: C[];
  timeline: R[];
  filter: HistoryFilter;
  newestFirst: boolean;
  showAll: boolean;
  capped?: boolean;
}): { pinned: C[]; entries: HistoryEntry<C, R>[]; hidden: number; capAt: number } {
  const pinned = input.comments.filter((comment) => comment.pinned);
  const dated: { at: number; comment?: C; change?: HistoryChange<R> }[] = input.comments
    .filter((comment) => !comment.pinned)
    .map((comment) => ({ at: momentOf(comment.created_at), comment }));

  if (input.filter === 'all') {
    const seen = new Map<string, number>();

    [...input.timeline]
      .reverse()
      .filter((row) => row.type !== 'commented')
      .forEach((row, n) => {
        // The event's id when the server sent one. Otherwise its content, not its position: older
        // rows drop off the window and shift every place.
        const base = `${row.stamp ?? ''}|${row.actor}|${row.text}`;
        const twin = seen.get(base) ?? 0;

        seen.set(base, twin + 1);
        dated.push({ at: momentOf(row.stamp), change: { row, n, id: typeof row.id === 'number' ? String(row.id) : `${base}#${twin}` } });
      });
  }

  dated.sort((a, b) => a.at - b.at);

  const parts: (C | HistoryChange<R>[])[] = [];

  for (const one of dated) {
    const last = parts[parts.length - 1];

    if (one.comment !== undefined) parts.push(one.comment);
    else if (Array.isArray(last)) last.push(one.change!);
    else parts.push([one.change!]);
  }

  const newestRun = parts.map((part) => Array.isArray(part)).lastIndexOf(true);
  let runs = 0;
  let entries = parts.flatMap((part, at): HistoryEntry<C, R>[] => {
    if (!Array.isArray(part)) return [{ kind: 'comment', comment: part }];

    const run = runs++;
    const keep = at === newestRun ? NEWEST_RUN_SHOWS : 1;

    return part.length < (at === newestRun ? NEWEST_RUN_SHOWS + 1 : RUN_FOLDS_AT)
      ? part.map((change) => ({ kind: 'change', change }))
      : [{ kind: 'run', run, id: part[0].id, changes: part, shown: part.slice(-keep) }];
  });

  const hidden = input.showAll ? 0 : Math.max(entries.length - HISTORY_SHORT, 0);
  // Where the oldest kept change sits, oldest first and after the cut; hidden when it or what
  // lies just older than it is behind "Show N more".
  const oldestChange = entries.findIndex((entry) => entry.kind !== 'comment') - hidden;
  const capped = input.capped === true && input.filter === 'all' && oldestChange >= 0 && (hidden === 0 || oldestChange > 0);

  entries = entries.slice(hidden);

  if (input.newestFirst) {
    entries = entries
      .reverse()
      .map((entry) => (entry.kind === 'run' ? { ...entry, changes: [...entry.changes].reverse(), shown: [...entry.shown].reverse() } : entry));
  }

  const capAt = !capped ? -1 : input.newestFirst ? entries.length - 1 - oldestChange : oldestChange;

  return { pinned, entries, hidden, capAt };
}
