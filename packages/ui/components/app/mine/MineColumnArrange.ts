/**
 * Rearranging `/mine`'s columns — the pure half of `list-columns.js`, ported.
 * Stage 2's own arithmetic for moving a column, hiding/showing one, encoding
 * an arrangement for the wire, and deciding which move/hide buttons a heading
 * may press right now.
 *
 * ⚠️ NOT THE DOM-REPLAY HALF. `list-columns.js:209-392` exists because vanilla
 * has to `appendChild` a `<th>`/`<td>` across the header row and every row, and
 * to diff a `+` panel's rows so an open menu does not blink — see the stage-2
 * map's own "easier than it looks, do not over-engineer": `MineListView`
 * already shares one `columns` array by reference, so moving a column in React
 * is one state update, and the `+` panel simply re-renders from a shorter
 * `hidden` filter on every commit with no diffing of its own. This file is only
 * the part that has to stay identical to vanilla's OWN rules: what "move"
 * means when a neighbour is hidden, what "hide" refuses, and what the four-verb
 * wire spelling is.
 *
 * ⚠️ THE LOCKED NAME COLUMN NEVER ENTERS THESE FUNCTIONS. Exactly as
 * `list-columns.js`'s own `current()` never reads a name `<th>` at all (it
 * carries no `data-col` — `column-head.blade.php`'s own docblock: "a name
 * heading wearing one would be a column the browser cheerfully offered to drag
 * behind 'Due'"), a caller here hands in `MineColumn[].slice(1)` — the
 * arrangeable columns only — and re-prepends the locked entry itself
 * afterwards. `useMineColumns.ts` is where that split happens.
 *
 * ⚠️ GENERIC OVER THE ELEMENT TYPE, not narrowed to `{key, hidden}`. Vanilla's
 * `columns` are plain `{key, hidden}` pairs because that is all a `<th>`
 * carries; `useMineColumns.ts` holds the FULL `MineColumn` objects (label,
 * class, sort menu, …) and needs `moveColumn`/`setColumnHidden` to reorder and
 * retag those same objects without dropping any of their other fields — so
 * both are generic over any element shape carrying at least `key`/`hidden`,
 * and hand the caller back elements of the SAME type it gave them.
 */

/** What every function below needs from one column — `list-columns.js`'s own `{key, hidden}` shape. */
export interface MineColumnArrangementEntry {
  key: string;
  hidden: boolean;
}

/** How a hidden column is written in what the server stores — `list-columns.js:38`, `App\Services\ColumnPreference::HIDDEN_MARK`. */
export const MINE_COLUMN_HIDDEN_MARK = '-';

/**
 * Where a column lands when it is moved one place — `list-columns.js:72-105`,
 * ported verbatim past the generic.
 *
 * ⚠️ PAST THE NEAREST VISIBLE NEIGHBOUR, not the nearest one. A move that
 * swapped with a hidden column would be a button that changed nothing on
 * screen — twice in a row, on a board with two columns put away.
 *
 * ⚠️ RETURNS THE SAME REFERENCE ON A NO-OP — the leftmost column pressing
 * "Move left", or a key this array does not carry. `useMineColumns.ts` reads
 * that identity to skip a save nobody asked for; disabled buttons keep a
 * reader from reaching this in practice; hitting it anyway costs nothing.
 *
 * @param columns In draw order, arrangeable columns only (no locked entry).
 * @param key The column being moved.
 * @param step -1 for left, 1 for right.
 */
export function moveColumn<T extends MineColumnArrangementEntry>(columns: T[], key: string, step: -1 | 1): T[] {
  const from = columns.findIndex((column) => column.key === key);

  if (from === -1) {
    return columns;
  }

  // The first VISIBLE column on that side. Hidden ones are stepped over
  // rather than landed on.
  let to = -1;

  for (let i = from + step; i >= 0 && i < columns.length; i += step) {
    if (!columns[i].hidden) {
      to = i;
      break;
    }
  }

  if (to === -1) {
    // Already the left-most or right-most VISIBLE column. Any hidden ones
    // beyond it keep their places: they are not on screen, so shuffling them
    // would be a move nobody asked for and nobody sees.
    return columns;
  }

  const moved = columns.slice();

  moved.splice(from, 1);
  moved.splice(to, 0, columns[from]);

  return moved;
}

/**
 * The same list with one column shown or put away — `list-columns.js:119-135`.
 *
 * ⚠️ IT KEEPS ITS PLACE. Hiding is not removing — a column brought back
 * belongs where it was, not at the end, or every unhide would be followed by
 * two presses of "Move left".
 *
 * ⚠️ THE LAST VISIBLE COLUMN CANNOT BE PUT AWAY. The locked name column is
 * always there (it never reaches this function at all — see this file's own
 * docblock), so the table would still draw rows; but a list of nothing but
 * titles with a `+` at the end reads as a page that failed, and the reader's
 * way out of it is a menu that is now empty. Showing a column is never
 * refused — it can only raise the visible count.
 *
 * ⚠️ RETURNS THE SAME REFERENCE when the hide is refused, or `key` names no
 * column here — see `moveColumn`'s own note on why that matters.
 *
 * @param columns Arrangeable columns only.
 */
export function setColumnHidden<T extends MineColumnArrangementEntry>(columns: T[], key: string, hidden: boolean): T[] {
  const visible = columns.filter((column) => !column.hidden).length;

  if (hidden && visible <= 1) {
    return columns;
  }

  if (!columns.some((column) => column.key === key)) {
    return columns;
  }

  return columns.map((column) => (column.key === key ? { ...column, hidden } : column));
}

/**
 * An arrangement as `POST /preferences/columns` stores it — `list-columns.js`'s
 * own `encode()`, the SAME spelling `App\Services\ColumnPreference::encode()`
 * reads: keys in draw order, a leading `-` on the hidden ones. Two spellings
 * for one list is how the browser and the server come to disagree about what
 * was saved.
 *
 * @param columns Arrangeable columns only — the locked entry is never part of
 *        the stored string (`ColumnPreference::LOCKED`/`encode()` both refuse
 *        it even if it were sent).
 */
export function encodeColumns(columns: readonly MineColumnArrangementEntry[]): string[] {
  return columns.map((column) => (column.hidden ? `${MINE_COLUMN_HIDDEN_MARK}${column.key}` : column.key));
}

/** Which move/hide buttons a heading may press right now. */
export interface MineColumnMoveState {
  /** This column is already the left-most VISIBLE one. */
  disabledLeft: boolean;
  /** This column is already the right-most VISIBLE one. */
  disabledRight: boolean;
  /** At most one column is visible — hiding this one (or any other) is refused. Same value for every entry. */
  hideDisabled: boolean;
}

/**
 * Every column's own move/hide state, in one pass — `list-columns.js`'s
 * `refreshMenus()` (`:283-318`), minus the DOM write: that function ALSO sets
 * `.disabled` on three buttons per heading, which `MineColumnHead.tsx` does by
 * reading this map's answer for its own `column.key` and passing it straight
 * to `Pressable`'s own `disabled` prop.
 *
 * @param columns Arrangeable columns only.
 * @returns One entry per column, keyed by `key`.
 */
export function mineColumnMoveStates(
  columns: readonly MineColumnArrangementEntry[]
): Record<string, MineColumnMoveState> {
  const visible = columns.filter((column) => !column.hidden);
  const first = visible.length > 0 ? visible[0].key : null;
  const last = visible.length > 0 ? visible[visible.length - 1].key : null;
  const hideDisabled = visible.length <= 1;

  const out: Record<string, MineColumnMoveState> = {};

  for (const column of columns) {
    out[column.key] = {
      disabledLeft: column.key === first,
      disabledRight: column.key === last,
      hideDisabled,
    };
  }

  return out;
}
