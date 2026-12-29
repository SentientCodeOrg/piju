/**
 * How a board's Settings and masthead writes reach their `/api/v1` mirrors
 * (`routes/api.php`'s A5 block) — shared by the desktop and the phone.
 *
 * ⚠️ AN EXPLICIT MAP, AND EVERY PATH NAMES THE BOARD BEING EDITED. The web's
 * writes are `/spaces/{id}/…` (the masthead's are absolute and may carry the
 * board's slug, `/spaces/13-launch/update`) and `/labels|fields/{id}/…`. A
 * board path naming another board, a label or field this board's read did not
 * list, or anything this table does not know — the Sections pane's writes,
 * which are queued commands (`../actions/sectionPaths`) — is a thrown error,
 * never a guessed URL.
 */

const BOARD = /^\/spaces\/(\d+)(?:-[^/]*)?\/(labels|fields|fields\/template|fields\/reorder|tabs|publish|publish\/regenerate|publish\/delete|archive|restore|delete|duplicate|template|update|icon|icon\/remove|visibility|members|members\/remove|teams|teams\/remove)$/;
const ROW = /^\/(labels|fields)\/(\d+)\/(update|delete)$/;

/** The labels and fields the board's own read listed — the only rows a write may name. */
export interface SpaceRows { labels: readonly number[]; fields: readonly number[] }

/** The mirror a web write path lands on, for the board being edited. */
export function spaceMirrorPath(spaceId: number, webPath: string, rows: SpaceRows = { labels: [], fields: [] }): string {
  // The pathname by hand, not `new URL()` — React Native's URL has no reliable `pathname`.
  const path = webPath.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '').split(/[?#]/)[0];
  const board = path.match(BOARD);
  if (board) {
    if (Number(board[1]) !== spaceId) throw new Error(`${path} names another board than ${spaceId}`);
    return `/api/v1/spaces/${spaceId}/${board[2]}`;
  }
  const row = path.match(ROW);
  if (row) {
    if (!rows[row[1] as 'labels' | 'fields'].includes(Number(row[2]))) throw new Error(`${path} is not a row of board ${spaceId}`);
    return `/api/v1${path}`;
  }
  throw new Error(`no board mirror for ${path}`);
}
