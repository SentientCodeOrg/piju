/**
 * B8 (collaborative-editing plan §7 P1): X1 — tables.
 *
 * ⚠️ THE HEADER ROW IS NOT OPTIONAL. GitHub Flavored Markdown has no way to
 * write a table without one, so a table built without `table_header` cells
 * serialises to something the renderer refuses to read back as a table.
 *
 * ⚠️ AND A PARAGRAPH AFTER IT. A table as the last node leaves no line to
 * carry on writing on, and no way to make one.
 *
 * `insertTable` is the command the `+` menu's row (B4) calls; the Format
 * menu and the bar arrive as `DO_EVENT` with `action: 'table'`. Block actions
 * inside a cell are refused in `commands.ts` (`format()`), as `run()` did.
 * `rich/editor.ts` `insertTable` `:1483`, guard `:1740-1746`.
 *
 * The table's handles (`[data-rich-table]`, drawn by `rich/chrome.ts`) stand
 * on the left edge of the caret's row and the top edge of its column; each
 * opens a menu that adds, moves or removes that row or column (or the table),
 * and tints it while open. Dragging a handle moves its row or column to where
 * it is dropped (pointer events: mouse and touch alike). ⌘⇧↑/↓ (the block move,
 * `blocks.ts`) moves the caret's row instead of the whole table. Tab and
 * Shift-Tab walk the cells; Tab in the last cell adds a row and goes on into
 * it, Shift-Tab in the first leaves the box as everywhere else (K7).
 *
 * ⚠️ THE HEADER ROW STAYS FIRST: no row goes above it, it is not deleted and
 * it does not move, or the first row would not be `table_header` (see the
 * first ⚠️). `headerFirst()` retypes the cells a column insert puts in it.
 */
import {
  addColumnAfter, addColumnBefore, addRowAfter, addRowBefore, deleteColumn, deleteRow, deleteTable, findTable, goToNextCell,
  moveTableColumn, moveTableRow, selectedRect, TableMap,
} from 'prosemirror-tables';
import { Plugin, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

import { DO_EVENT } from './commands';
import { schema } from './schema';
import { dismissPanels } from './toolbar';
import type { BoxContext, ChromeHandlersOf, PluginsOf } from './types';

const COLUMNS = 3;

/** A cell holds inline text and nothing else: no table inside a table. */
const inCell = (state: EditorState): boolean => {
  const { $from } = state.selection;

  for (let d = $from.depth; d > 0; d -= 1) {
    if ($from.node(d).type.name === 'table_cell' || $from.node(d).type.name === 'table_header') {
      return true;
    }
  }

  return false;
};

/**
 * Whether the whole selection sits in one cell (a cell holds inline content, so
 * its parent): `selectedRect` throws on one that runs out of the table.
 */
const inOneCell = (state: EditorState): boolean => {
  const { $from, $to } = state.selection;

  return $from.sameParent($to) && ($from.parent.type === schema.nodes.table_cell || $from.parent.type === schema.nodes.table_header);
};

/**
 * Insert a header row and two body rows (three columns, as the old button
 * made) after the caret's top-level block — replacing it when it is an empty
 * paragraph — with a paragraph after, and the caret in the first header cell.
 */
export function insertTable(ctx: BoxContext): void {
  const { view } = ctx;

  if (!view.editable || inCell(view.state)) {
    return;
  }

  const { table, table_row: row, table_header: head, table_cell: cell, paragraph } = schema.nodes;
  const cells = (type: typeof cell) => Array.from({ length: COLUMNS }, () => type.createAndFill()!);
  const node = table.create(null, [row.create(null, cells(head)), row.create(null, cells(cell)), row.create(null, cells(cell))]);
  const { $from } = view.state.selection;
  const top = $from.node(1);
  const empty = top.type === paragraph && top.content.size === 0;
  const at = empty ? $from.before(1) : $from.after(1);
  const tr = view.state.tr;

  if (empty) {
    tr.replaceWith(at, $from.after(1), [node, paragraph.create({ tight: false })]);
  } else {
    tr.insert(at, [node, paragraph.create({ tight: false })]);
  }

  // table open, row open, cell open.
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 3)).scrollIntoView());
  view.focus();
}

/** Whether the caret's (or the selection's) rows take in the header row. */
const onHeader = (state: EditorState): boolean => selectedRect(state).top === 0;

/** Whether the selection spans every column — `deleteColumn` refuses that only when it is told to dispatch. */
const allColumns = (state: EditorState): boolean => {
  const rect = selectedRect(state);

  return rect.left === 0 && rect.right === rect.map.width;
};

/**
 * Move the caret's row or column to the index `target` names (from its own),
 * the caret going with it (the library's own `select` would leave a cell
 * selection nothing here draws). The header row neither moves nor has a row
 * moved above it.
 */
const move = (axis: 'row' | 'col', target: (from: number) => number): Command => (state, dispatch) => {
  const rect = selectedRect(state);
  const from = axis === 'row' ? rect.top : rect.left;
  const to = target(from);

  // A merged cell (pasted HTML; Markdown has none) would carry its neighbours along.
  if (to === from || new Set(rect.map.map).size !== rect.map.map.length || to < 0 || to >= (axis === 'row' ? rect.map.height : rect.map.width) || (axis === 'row' && Math.min(from, to) === 0)) {
    return false;
  }

  const offset = state.selection.$from.parentOffset;
  const options = { from, to, select: false };

  return (axis === 'row' ? moveTableRow(options) : moveTableColumn(options))(state, dispatch && ((tr) => {
    const table = tr.doc.nodeAt(rect.tableStart - 1)!;
    const at = rect.tableStart + TableMap.get(table).positionAt(axis === 'row' ? to : rect.top, axis === 'row' ? rect.left : to, table);

    dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1 + Math.min(offset, tr.doc.nodeAt(at)!.content.size))));
  }));
};

/** What each `data-rich-table-do` row runs. */
const ACTIONS: Record<string, Command> = {
  rowAbove: (state, dispatch) => !onHeader(state) && addRowBefore(state, dispatch),
  rowBelow: addRowAfter,
  colLeft: addColumnBefore,
  colRight: addColumnAfter,
  rowUp: move('row', (from) => from - 1),
  rowDown: move('row', (from) => from + 1),
  colMoveLeft: move('col', (from) => from - 1),
  colMoveRight: move('col', (from) => from + 1),
  rowDelete: (state, dispatch) => !onHeader(state) && deleteRow(state, dispatch),
  colDelete: (state, dispatch) => !allColumns(state) && deleteColumn(state, dispatch),
  tableDelete: deleteTable,
};

/**
 * Retype any `table_cell` in the caret's table's first row as `table_header`:
 * `addColumn` puts a plain cell there when the column beside it is all header
 * (a table whose body rows were all deleted).
 */
function headerFirst(tr: Transaction): Transaction {
  const found = findTable(tr.selection.$from);

  found?.node.firstChild!.forEach((cell, offset) => {
    if (cell.type !== schema.nodes.table_header) {
      tr.setNodeMarkup(found.start + 1 + offset, schema.nodes.table_header, cell.attrs);
    }
  });

  return tr;
}

/** Run a table command (one of {@link ACTIONS}, or a drag's move) on the view. */
function act(view: EditorView, command: Command | undefined): boolean {
  return command !== undefined && view.editable && inOneCell(view.state)
    && command(view.state, (tr) => view.dispatch(headerFirst(tr).scrollIntoView()));
}

const toolsOf = (ctx: BoxContext): HTMLElement | null => ctx.box.querySelector<HTMLElement>('[data-rich-table]');
/** The open menu (`row` or `col`), or null. */
const openMenuOf = (ctx: BoxContext): HTMLElement | null => ctx.box.querySelector<HTMLElement>('[data-rich-table-menu]:not([hidden])');
const openerOf = (ctx: BoxContext, kind: string): HTMLElement | null => ctx.box.querySelector<HTMLElement>(`[data-rich-table-open="${kind}"]`);

/** The moves: a menu stays open after one, so a row can be walked several places. */
const MOVES = new Set(['rowUp', 'rowDown', 'colMoveLeft', 'colMoveRight']);

/** Grey out the rows this table cannot take where the caret is. */
function refresh(ctx: BoxContext, view: EditorView): void {
  for (const row of Array.from(ctx.box.querySelectorAll<HTMLButtonElement>('[data-rich-table-do]'))) {
    row.disabled = !ACTIONS[row.getAttribute('data-rich-table-do') ?? '']?.(view.state);
  }
}

/** Close the open menu, keeping the handles where they are. */
function closeMenu(ctx: BoxContext): void {
  const menu = openMenuOf(ctx);

  if (menu !== null) {
    menu.hidden = true;
    openerOf(ctx, menu.getAttribute('data-rich-table-menu') ?? '')?.setAttribute('aria-expanded', 'false');
  }
}

/** Put `el` at (`left`, `top`) in the box, kept inside its width. */
function put(ctx: BoxContext, el: HTMLElement, left: number, top: number): void {
  const room = Math.max(0, (ctx.box.clientWidth || 0) - (el.offsetWidth || 0));

  el.style.left = Math.max(0, room > 0 ? Math.min(left, room) : left) + 'px';
  el.style.top = Math.max(0, top) + 'px';
}

/** A handle being dragged: which, from where, to where so far. */
interface Drag {
  kind: 'row' | 'col';
  handle: HTMLElement;
  pointerId: number;
  /** The pointer's coordinate along the drag's axis when it went down. */
  start: number;
  from: number;
  to: number;
  /** Past the few pixels that tell a drag from a press. */
  moved: boolean;
  /** How far is still a press: a fingertip wobbles more than a mouse. */
  slop: number;
}

const drags = new WeakMap<BoxContext, Drag>();

/** How far a press may wander and still be a press that opens the menu: mouse, finger. */
const SLOP = 4;
const TOUCH_SLOP = 10;

/** The caret's table as drawn, or null. */
function tableOf(view: EditorView): HTMLTableElement | null {
  const found = inOneCell(view.state) ? findTable(view.state.selection.$from) : null;
  const dom = found === null ? null : view.nodeDOM(found.pos);

  return dom instanceof HTMLElement && dom.tagName === 'TABLE' ? (dom as HTMLTableElement) : null;
}

/** The rows (or the header row's cells, one per column: Markdown merges none) a drag walks over. */
const slotsOf = (table: HTMLTableElement, kind: 'row' | 'col'): HTMLElement[] => (kind === 'row' ? Array.from(table.rows) : Array.from(table.rows[0]?.cells ?? []));

/** Which row or column `point` (a clientY, or a clientX) is over, held inside the table; never the header row. */
function slotAt(table: HTMLTableElement, kind: 'row' | 'col', point: number, from: number): number {
  const slots = slotsOf(table, kind);
  let to = from;

  slots.forEach((slot, index) => {
    const at = slot.getBoundingClientRect();
    const [start, end] = kind === 'row' ? [at.top, at.bottom] : [at.left, at.right];

    if ((point >= start || index === 0) && (point < end || index === slots.length - 1)) {
      to = index;
    }
  });

  return kind === 'row' ? Math.max(1, to) : to;
}

/** The line where a drop would land: after the slot when moving forward, before it when moving back. */
function showDrop(ctx: BoxContext, table: HTMLTableElement, drag: Drag): void {
  const line = ctx.box.querySelector<HTMLElement>('[data-rich-table-drop]');
  const slot = slotsOf(table, drag.kind)[drag.to];

  if (line === null) {
    return;
  }

  line.hidden = slot === undefined || drag.to === drag.from;

  if (slot === undefined || line.hidden) {
    return;
  }

  const at = slot.getBoundingClientRect();
  const whole = table.getBoundingClientRect();
  const boxAt = ctx.box.getBoundingClientRect();
  const forward = drag.to > drag.from;

  if (drag.kind === 'row') {
    line.style.left = whole.left - boxAt.left + 'px';
    line.style.top = (forward ? at.bottom : at.top) - boxAt.top - 1 + 'px';
    line.style.width = whole.width + 'px';
    line.style.height = '';
  } else {
    line.style.left = (forward ? at.right : at.left) - boxAt.left - 1 + 'px';
    line.style.top = whole.top - boxAt.top + 'px';
    line.style.width = '';
    line.style.height = whole.height + 'px';
  }
}

/** Put a drag away, moving the row or column when `drop` and it went somewhere. */
function endDrag(ctx: BoxContext, view: EditorView, drop: boolean): void {
  const drag = drags.get(ctx);

  if (drag === undefined) {
    return;
  }

  drags.delete(ctx);
  drag.handle.style.transform = '';
  toolsOf(ctx)?.classList.remove('is-dragging');

  const line = ctx.box.querySelector<HTMLElement>('[data-rich-table-drop]');

  if (line !== null) {
    line.hidden = true;
  }

  if (drag.moved) {
    // The click that follows a drag is not a press: the opener lets it go once.
    drag.handle.setAttribute('data-rich-table-dragged', '');

    if (drop) {
      act(view, move(drag.kind, () => drag.to));
    }

    view.focus();
  }

  sync(ctx, view);
}

/**
 * Stand the handles on the caret's row (its left edge) and column (its top
 * edge), the open menu beside its handle and the tint over what it acts on;
 * or put them away: when the box is not being edited (focus in the prose or on
 * the tools), the caret is not in one cell, or the table is scrolled out of
 * the prose.
 */
function sync(ctx: BoxContext, view: EditorView): void {
  const tools = toolsOf(ctx);

  if (tools === null) {
    return;
  }

  const focused = view.hasFocus() || tools.contains(tools.ownerDocument.activeElement);
  const found = view.editable && focused && inOneCell(view.state) ? findTable(view.state.selection.$from) : null;
  const table = found === null ? null : (view.nodeDOM(found.pos) as HTMLElement | null);
  const at = table?.getBoundingClientRect?.();
  const field = ctx.input.getBoundingClientRect();
  const cell = at === undefined ? null : (view.nodeDOM(view.state.selection.$from.before()) as HTMLElement | null);
  const here = cell?.getBoundingClientRect?.();

  if (at === undefined || here === undefined || at.bottom < field.top || at.top > field.bottom) {
    closeMenu(ctx);
    tools.hidden = true;

    return;
  }

  tools.hidden = false;

  const boxAt = ctx.box.getBoundingClientRect();
  const x = (v: number): number => v - boxAt.left;
  const y = (v: number): number => v - boxAt.top;
  const row = openerOf(ctx, 'row');
  const col = openerOf(ctx, 'col');

  // Each sits astride the table's border: the row's on its left edge, the column's on its top edge.
  const held = drags.get(ctx)?.handle;

  // The handle being dragged keeps its place: its transform carries the pointer's offset from it.
  if (row !== null && row !== held) {
    put(ctx, row, x(at.left) - (row.offsetWidth || 0) / 2, y((here.top + here.bottom) / 2) - (row.offsetHeight || 0) / 2);
  }

  if (col !== null && col !== held) {
    put(ctx, col, x((here.left + here.right) / 2) - (col.offsetWidth || 0) / 2, y(at.top) - (col.offsetHeight || 0) / 2);
  }

  const menu = openMenuOf(ctx);
  const drag = drags.get(ctx);
  // The tint follows the open menu, or the handle being dragged.
  const kind = drag?.moved === true ? drag.kind : menu?.getAttribute('data-rich-table-menu');

  if (kind !== 'row' && kind !== 'col') {
    return;
  }

  const isRow = kind === 'row';
  const opener = isRow ? row : col;
  const mark = tools.querySelector<HTMLElement>('[data-rich-table-mark]');

  if (menu !== null && opener !== null) {
    // Each move is tried on a copy of the table: only while somebody is looking at the rows.
    refresh(ctx, view);
    put(ctx, menu, isRow ? opener.offsetLeft + opener.offsetWidth + 4 : opener.offsetLeft, isRow ? opener.offsetTop : opener.offsetTop + opener.offsetHeight + 4);
  }

  if (mark !== null) {
    const left = isRow ? at.left : here.left;
    const top = isRow ? here.top : at.top;

    mark.style.left = x(left) + 'px';
    mark.style.top = y(top) + 'px';
    mark.style.width = ((isRow ? at.right : here.right) - left) + 'px';
    mark.style.height = ((isRow ? here.bottom : at.bottom) - top) + 'px';
  }
}

/** A press on one of a menu's rows: run it and keep the caret in the box; a move keeps the menu open. */
function run(ctx: BoxContext, name: string): void {
  if (!MOVES.has(name)) {
    closeMenu(ctx);
  }

  act(ctx.view, ACTIONS[name]);
  ctx.view.focus();
  sync(ctx, ctx.view);
}

export const plugins: PluginsOf = (ctx) => [
  new Plugin({
    props: {
      // ⚠️ A TABLE THAT ENDS THE BOX (stored so, or its line after deleted) has no line to carry on
      // writing on: a press below it makes one, as `insertTable` does, and puts the caret there.
      handleClick(view, _pos, event) {
        const { doc } = view.state;
        const last = doc.lastChild;
        const dom = last?.type === schema.nodes.table ? view.nodeDOM(doc.content.size - last.nodeSize) : null;

        if (!view.editable || !(dom instanceof HTMLElement) || event.clientY <= dom.getBoundingClientRect().bottom) {
          return false;
        }

        const tr = view.state.tr.insert(doc.content.size, schema.nodes.paragraph.create({ tight: false }));

        view.dispatch(tr.setSelection(TextSelection.create(tr.doc, doc.content.size + 1)).scrollIntoView());

        return true;
      },
      // ⚠️ ENTER IN A CELL IS A LINE BREAK, as in the old editor (`<br>`): a cell is one line of
      // Markdown, so it is written as a space. Lead decision: parity.
      handleKeyDown(view, event) {
        if (!view.editable || !inCell(view.state) || event.isComposing) {
          return false;
        }

        // Tab walks the cells. In the last one it adds a row and walks on into it; Shift-Tab in the
        // first finds no cell and the key leaves the box (K7).
        if (event.key === 'Tab' && !event.metaKey && !event.ctrlKey && !event.altKey) {
          const direction = event.shiftKey ? -1 : 1;

          if (goToNextCell(direction)(view.state, view.dispatch)) {
            return true;
          }

          return direction === 1 && act(view, ACTIONS.rowBelow) && goToNextCell(1)(view.state, view.dispatch);
        }

        // The block move (only where `blocks.ts` has one: a box with the bubble), in a cell: the row
        // moves, never the whole table, even when the row cannot.
        if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && (event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey
          && inOneCell(view.state) && ctx.box.querySelector('[data-rich-bubble]') !== null) {
          act(view, ACTIONS[event.key === 'ArrowUp' ? 'rowUp' : 'rowDown']);

          return true;
        }

        if (event.key !== 'Enter' || event.metaKey || event.ctrlKey || event.altKey) {
          return false;
        }

        view.dispatch(view.state.tr.replaceSelectionWith(schema.nodes.hard_break.create()).scrollIntoView());

        return true;
      },
    },
    // The box's own event, listened for once: the bar, ⌘ keys and Format menu all say `table` this way.
    view: (view) => {
      const on = (event: Event): void => {
        if ((event as CustomEvent).detail?.action === 'table') {
          insertTable(ctx);
        }
      };

      let current = view;
      const again = (): void => sync(ctx, current);
      // Focus going from the prose to the handle (Tab out of the last cell) keeps the menu.
      const blur = (event: Event): void => {
        if (!toolsOf(ctx)?.contains((event as FocusEvent).relatedTarget as Node | null)) {
          again();
        }
      };
      const leave = (event: Event): void => {
        const into = (event as FocusEvent).relatedTarget as Node | null;

        // Out of the box altogether: nothing is focused while `focusout` runs, so this puts it away.
        if (!toolsOf(ctx)?.contains(into) && !ctx.input.contains(into)) {
          sync(ctx, current);
        }
      };
      const escape = (event: Event): void => {
        const menu = openMenuOf(ctx);

        if ((event as KeyboardEvent).key === 'Escape' && menu !== null) {
          event.stopPropagation();
          closeMenu(ctx);
          openerOf(ctx, menu.getAttribute('data-rich-table-menu') ?? '')?.focus();
        }
      };
      // Dragging a handle moves its row or column; a press that stays put is the opener's click.
      const down = (event: PointerEvent): void => {
        const handle = (event.target as Element | null)?.closest?.<HTMLElement>('[data-rich-table-open]') ?? null;
        const kind = handle?.getAttribute('data-rich-table-open');

        handle?.removeAttribute('data-rich-table-dragged');

        // The first finger only, the plain button only (a ctrl-click opens a context menu and never comes up).
        if (handle === null || (kind !== 'row' && kind !== 'col') || event.button !== 0 || event.ctrlKey || !event.isPrimary || drags.has(ctx)
          || !current.editable || !inOneCell(current.state)) {
          return;
        }

        const rect = selectedRect(current.state);
        const from = kind === 'row' ? rect.top : rect.left;

        // The header row does not move: its handle opens the menu and nothing else.
        if (kind === 'row' && from === 0) {
          return;
        }

        drags.set(ctx, {
          kind, handle, pointerId: event.pointerId, start: kind === 'row' ? event.clientY : event.clientX, from, to: from, moved: false,
          slop: event.pointerType === 'touch' ? TOUCH_SLOP : SLOP,
        });
        handle.setPointerCapture?.(event.pointerId);
      };
      const drag = (event: PointerEvent): void => {
        const held = drags.get(ctx);
        const table = held === undefined || event.pointerId !== held.pointerId ? null : tableOf(current);

        if (held === undefined || table === null) {
          return;
        }

        // The button came up somewhere this never heard of: the drag is over, and goes nowhere.
        if (event.pointerType === 'mouse' && (event.buttons & 1) === 0) {
          endDrag(ctx, current, false);

          return;
        }

        const point = held.kind === 'row' ? event.clientY : event.clientX;

        if (!held.moved) {
          if (Math.abs(point - held.start) < held.slop) {
            return;
          }

          held.moved = true;
          dismissPanels(ctx);
          toolsOf(ctx)?.classList.add('is-dragging');
          sync(ctx, current);
        }

        held.handle.style.transform = (held.kind === 'row' ? 'translateY(' : 'translateX(') + (point - held.start) + 'px)';
        held.to = slotAt(table, held.kind, point, held.from);
        showDrop(ctx, table, held);
      };
      const drop = (event: PointerEvent): void => {
        if (drags.get(ctx)?.pointerId === event.pointerId) {
          endDrag(ctx, current, event.type === 'pointerup');
        }
      };
      const tools = toolsOf(ctx);
      const win = ctx.box.ownerDocument.defaultView;

      tools?.addEventListener('pointerdown', down);
      tools?.addEventListener('pointermove', drag);
      tools?.addEventListener('pointerup', drop);
      tools?.addEventListener('pointercancel', drop);
      tools?.addEventListener('lostpointercapture', drop);

      ctx.box.addEventListener(DO_EVENT, on);
      ctx.input.addEventListener('focus', again);
      ctx.input.addEventListener('blur', blur);
      ctx.input.addEventListener('scroll', again);
      tools?.addEventListener('focusout', leave);
      tools?.addEventListener('keydown', escape);
      win?.addEventListener('resize', again);
      // A reconfigure rebuilds this view without an update.
      sync(ctx, view);

      return {
        update: (next) => {
          current = next;
          sync(ctx, next);
        },
        destroy: () => {
          ctx.box.removeEventListener(DO_EVENT, on);
          ctx.input.removeEventListener('focus', again);
          ctx.input.removeEventListener('blur', blur);
          ctx.input.removeEventListener('scroll', again);
          tools?.removeEventListener('focusout', leave);
          tools?.removeEventListener('keydown', escape);
          tools?.removeEventListener('pointerdown', down);
          tools?.removeEventListener('pointermove', drag);
          tools?.removeEventListener('pointerup', drop);
          tools?.removeEventListener('pointercancel', drop);
          tools?.removeEventListener('lostpointercapture', drop);
          endDrag(ctx, current, false);
          win?.removeEventListener('resize', again);
        },
      };
    },
  }),
];

export const chromeHandlers: ChromeHandlersOf = (ctx) => [
  {
    selector: '[data-rich-table-open]',
    run: (control, event) => {
      const dragged = control.hasAttribute('data-rich-table-dragged');

      control.removeAttribute('data-rich-table-dragged');

      // A pointer's click after a drag is not a press; a keyboard or screen reader's (detail 0) always is.
      if (dragged && (event as MouseEvent).detail !== 0) {
        return;
      }

      const kind = control.getAttribute('data-rich-table-open') ?? '';
      const menu = ctx.box.querySelector<HTMLElement>(`[data-rich-table-menu="${kind}"]`);
      const open = menu?.hidden === false;

      // One panel at a time: the other menu, a link popover or the emoji grid goes as this opens.
      dismissPanels(ctx);

      if (menu !== null && !open) {
        menu.hidden = false;
        control.setAttribute('aria-expanded', 'true');
        sync(ctx, ctx.view);
      }
    },
  },
  { selector: '[data-rich-table-do]', run: (control) => run(ctx, control.getAttribute('data-rich-table-do') ?? '') },
];
