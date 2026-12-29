/**
 * The one row whose swipe buttons are showing, app-wide (O21).
 *
 * ⚠️ ITS OWN MODULE, NOT `parts.tsx`: the lists and `dragReorder` call
 * {@link closeOpenSwipe}, and a dozen suites mock `parts` with only what
 * their screen draws.
 */

type Row = { close: () => void };

let open: Row | null = null;

/** A list's scroll start, a drag lift: whatever row is open springs shut. */
export function closeOpenSwipe(): void {
  const row = open;

  open = null;
  row?.close();
}

/** A row settled open: the one before it closes. */
export function markOpen(row: Row): void {
  if (open !== row) open?.close();
  open = row;
}

export function markClosed(row: Row): void {
  if (open === row) open = null;
}
