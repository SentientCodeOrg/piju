import { useEffect, useRef, useState } from 'react';

type Row = { id?: number | null; stamp?: string | null };

/** Newest first, a repeated `id` dropped (the first wins). Rows without an id are all kept. */
const dedupe = <R extends Row>(rows: R[]): R[] => {
  const seen = new Set<number>();

  return rows.filter((row) => {
    if (row.id === undefined || row.id === null) return true;
    if (seen.has(row.id)) return false;

    seen.add(row.id);

    return true;
  });
};

/**
 * "Load older" for the task activity timeline. The container's own `timeline` is the newest page;
 * this holds the pages read after it, keyed to the task, and hands back the rows to draw.
 * `fetchPage` takes the oldest drawn row's id and its `stamp` (null when it has none), which lets the
 * server go on if that row was purged since; it answers null when the read failed (then `onFailed`
 * runs and the button stays). Leave it undefined where nothing can be paged (offline) and
 * `loadOlder` is undefined too.
 */
export function useOlderHistory<R extends Row>(opts: {
  taskId: number;
  timeline: R[];
  more: boolean;
  fetchPage?: (before: number, beforeAt: string | null) => Promise<{ timeline: R[]; timeline_more: boolean } | null>;
  onFailed: () => void;
}): { timeline: R[]; more: boolean; loading: boolean; loadOlder?: () => void } {
  const { taskId, timeline, fetchPage } = opts;
  const [older, setOlder] = useState<{ taskId: number; rows: R[]; more: boolean | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const current = useRef(taskId);
  const last = useRef({ taskId, timeline });
  const mine = older !== null && older.taskId === taskId && timeline.length > 0 ? older : null;
  const rows = mine === null ? timeline : dedupe([...timeline, ...mine.rows]);

  current.current = taskId;

  // A re-read of the newest page: another task drops what was paged; the same task keeps it, and
  // the rows a new event pushed off the newest page join the paged ones so no gap opens between.
  useEffect(() => {
    const was = last.current;

    last.current = { taskId, timeline };

    if (was.taskId !== taskId || timeline.length === 0) {
      setOlder(null);
      setLoading(false);
      return;
    }

    const gone = was.timeline.filter((row) => !timeline.some((now) => now.id === row.id));

    // With no page read yet (or one still in flight) they start the paged rows: the page that lands
    // is older than they are, and `more` keeps following the newest page until one answers.
    if (gone.length > 0) setOlder((now) => (now === null || now.taskId !== taskId ? { taskId, rows: dedupe(gone), more: null } : { ...now, rows: dedupe([...gone, ...now.rows]) }));
  }, [taskId, timeline]);

  const oldest = [...rows].reverse().find((row) => row.id !== undefined && row.id !== null);
  const oldestId = oldest?.id ?? null;
  const oldestAt = oldest?.stamp ?? null;

  const loadOlder =
    fetchPage === undefined || oldestId === null
      ? undefined
      : () => {
          if (loading) return;

          setLoading(true);
          void fetchPage(oldestId, oldestAt).then((page) => {
            if (current.current !== taskId) return;

            setLoading(false);

            if (page === null) {
              opts.onFailed();
              return;
            }

            setOlder((now) => ({ taskId, rows: dedupe([...(now?.taskId === taskId ? now.rows : []), ...page.timeline]), more: page.timeline_more }));
          });
        };

  return { timeline: rows, more: mine?.more ?? opts.more, loading, loadOlder };
}
