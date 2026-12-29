/**
 * B7 (collaborative-editing plan §7 P1): the note chrome's selection bubble
 * (T7), the gutter's grip and drop line (G1) and its `+` line (G2), ⌘⇧↑/⌘⇧↓
 * (K3), and a block move as ONE undo step.
 *
 * Reference: `rich/editor.ts` `wordsPicked`, `placeBubble`, `syncBubble`,
 * `liftable`, `openLineBelow`, `moveBlock`, `nearestTo`, `dropBand`,
 * `placeGutter`, `wireLift`, and the note-shaped chrome in `wire()`.
 *
 * ⚠️ A MOVE IS ONE TRANSACTION: delete + insert in the same `tr` (D11, so P5's
 * N5 measures one step a peer can lose keystrokes to), closed off from the
 * edits on either side, so ⌘Z takes back the move and nothing else — what the
 * old `moveLog` interleaving approximated, `prosemirror-history` does exactly.
 *
 * ⚠️ IT FIRES `change` AND NO `input`, as the old one did (an `insertBefore`
 * fires none; `mirror(input, true)` announced it). So do its undo and redo
 * (`format('undo')` / ⌘Z: `mirror(input, true)`), and so does the line the `+`
 * opens (an `insertBefore`, announced by the block action that follows). The
 * `input` `view.ts` dispatches for those transactions is stopped at the root —
 * outside a room only: in one, `change` never fires and `input` is the only
 * thing hosts hear.
 */
import { closeHistory, isHistoryTransaction, redoDepth, undoDepth } from 'prosemirror-history';
import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';

import { mappingOf, type BoxContext, type ChromeHandlersOf, type PluginsOf } from './types';

interface BlocksState {
  /** The block in hand during a drag (its position, mapped through every change), or null. */
  lifting: number | null;
  /** The last transaction was a move. */
  move: boolean;
  /** The last transaction fires no `input` (a move, a line the `+` opened). */
  quiet: boolean;
  /** The last transaction was an undo or a redo. */
  history: boolean;
  /** The next edit starts an undo step of its own: the last one was a move. */
  close: boolean;
}

type Meta = { move?: true; quiet?: true; lifting?: number | null };

const key = new PluginKey<BlocksState>('blocks');

/** What the margin is about, per box: the block under the pointer, and the one the `+` was pressed beside. */
const margins = new WeakMap<BoxContext, { hovered: Element | null; pointed: Element | null }>();

const LISTS = new Set(['bullet_list', 'ordered_list']);

// ------------------------------------------------------------ positions

/** Where the node an element draws starts, if it is one of the blocks a margin can name. */
function posOf(view: EditorView, dom: Element | null): number | null {
  let found: number | null = null;

  if (dom === null || !view.dom.contains(dom)) {
    return null;
  }

  view.state.doc.descendants((node, pos) => {
    if (found !== null) {
      return false;
    }

    if (view.nodeDOM(pos) === dom) {
      found = pos;

      return false;
    }

    return !node.isTextblock;
  });

  return found;
}

/**
 * `liftable()`: the caret's list ITEM while its list holds more than one,
 * otherwise its top-level block — a block moves among its siblings, which is
 * what keeps the document valid.
 */
function liftablePos(state: EditorState): number | null {
  const { $from } = state.selection;

  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type.name === 'list_item') {
      if ($from.node(depth - 1).childCount > 1) {
        return $from.before(depth);
      }

      break;
    }
  }

  return $from.depth > 0 ? $from.before(1) : null;
}

/** The node at `pos` and its siblings, in order. */
function kinOf(state: EditorState, pos: number): Array<{ pos: number; node: PMNode }> {
  const $pos = state.doc.resolve(pos);
  const start = $pos.start();
  const kin: Array<{ pos: number; node: PMNode }> = [];

  $pos.parent.forEach((node, offset) => kin.push({ pos: start + offset, node }));

  return kin;
}

// ------------------------------------------------------------ the move

/**
 * Move the block at `from` to the boundary `at` (a position between its
 * siblings), the caret going with it as `carrying()` kept it. One
 * transaction, its own undo step. Answers where the block now starts.
 */
function move(ctx: BoxContext, from: number, at: number): number | null {
  const { view } = ctx;
  const { state } = view;
  const node = state.doc.nodeAt(from);

  if (node === null || at === from || at === from + node.nodeSize) {
    return null;
  }

  const margin = margins.get(ctx);
  const wasHovered = margin !== undefined && margin.hovered !== null && margin.hovered === view.nodeDOM(from);
  const to = from + node.nodeSize;
  const tr = state.tr.delete(from, to);
  const into = tr.mapping.map(at);
  const sel = state.selection;

  tr.insert(into, node);

  // `carrying()`: the caret goes with the block, and a selection comes back as a caret at its start.
  const caretAt = sel.from >= from && sel.to <= to ? sel.from + into - from : tr.mapping.map(sel.from);

  tr.setSelection(TextSelection.near(tr.doc.resolve(caretAt)));

  // ⚠️ IN A ROOM `closeHistory` MEANS NOTHING TO `Y.UndoManager`: `cut()` ends the step on both
  // sides, or N1's undo merges the move with the typing around it (P1 review).
  ctx.history.cut?.();
  view.dispatch(closeHistory(tr.setMeta(key, { move: true } satisfies Meta)));
  ctx.history.cut?.();

  // The margin stays beside the line that moved, as it did when the node itself moved.
  if (wasHovered) {
    margin!.hovered = view.nodeDOM(into) as Element | null;
  }

  return into;
}

/** K3: move the caret's block past the sibling above (-1) or below (1). */
export function moveBlock(ctx: BoxContext, step: -1 | 1): boolean {
  const { state } = ctx.view;
  const pos = liftablePos(state);

  if (pos === null) {
    return false;
  }

  const kin = kinOf(state, pos);
  const at = kin.findIndex((one) => one.pos === pos);
  const next = kin[at + step];

  if (next === undefined) {
    return false;
  }

  return move(ctx, pos, step < 0 ? next.pos : next.pos + next.node.nodeSize) !== null;
}

/**
 * G2: a fresh line under the block the gutter's `+` was pressed beside (or
 * the caret's), the caret in it — what a BLOCK pick from the `+` menu does
 * first (B4's `runInsert`, `length === 0 && BLOCK_ACTIONS[action]`). An empty
 * line is the one already there; inside a list the new line is an item.
 */
export function openLineBelow(ctx: BoxContext): void {
  const { view } = ctx;
  const { state } = view;
  const margin = margins.get(ctx);
  const after = margin?.pointed ?? null;

  if (margin !== undefined) {
    margin.pointed = null;
  }

  let pos = after !== null && ctx.input.contains(after) ? posOf(view, after) : liftablePos(state);
  let node = pos === null ? null : state.doc.nodeAt(pos);

  if (pos === null || node === null) {
    return;
  }

  // A list is not a block to put a paragraph after: the anchor is the caret's item, or the last one.
  if (LISTS.has(node.type.name)) {
    const { $from } = state.selection;
    let item: number | null = null;

    for (let depth = $from.depth; depth > 0 && item === null; depth--) {
      if ($from.node(depth).type.name === 'list_item' && $from.before(depth) > pos && $from.before(depth) < pos + node.nodeSize) {
        item = $from.before(depth);
      }
    }

    pos = item ?? pos + node.nodeSize - 1 - node.lastChild!.nodeSize;
    node = state.doc.nodeAt(pos)!;
  }

  // The text the reader sees (a chip's name included), as the old `textContent` read it.
  const words = (view.nodeDOM(pos) as Element | null)?.textContent ?? node.textContent;

  if (node.type.name !== 'horizontal_rule' && words.trim() === '') {
    view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(pos + 1))));

    return;
  }

  const { schema } = state;
  const line = node.type.name === 'list_item' ? schema.nodes.list_item.createAndFill()! : schema.nodes.paragraph.create();
  const at = pos + node.nodeSize;
  const tr = state.tr.insert(at, line);

  view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1))).setMeta(key, { quiet: true } satisfies Meta));
}

// ------------------------------------------------------------ the bubble (T7)

/** The selection, where both ends are in this box's prose and it is not a caret. */
function wordsPicked(input: Element): Range | null {
  const selection = input.ownerDocument.getSelection();

  if (!selection || selection.isCollapsed || !selection.rangeCount) {
    return null;
  }

  if (!input.contains(selection.anchorNode) || !input.contains(selection.focusNode)) {
    return null;
  }

  const range = selection.getRangeAt(0);

  return range && !range.collapsed ? range : null;
}

/** Over the first line of the selection; below it where it would climb out of the prose. Fails soft. */
function placeBubble(box: Element, input: Element, bubble: HTMLElement, range: Range): void {
  try {
    const rects = range.getClientRects();
    const at = rects && rects.length ? rects[0] : range.getBoundingClientRect();

    if (!at || (!at.height && !at.top)) {
      return;
    }

    const boxAt = box.getBoundingClientRect();
    const wide = bubble.offsetWidth || 0;
    const tall = bubble.offsetHeight || 0;
    let top = at.top - boxAt.top - tall - 8;
    const proseTop = input.getBoundingClientRect().top;

    if (at.top - tall - 8 < proseTop || at.top - tall - 8 < 0) {
      top = at.bottom - boxAt.top + 8;
    }

    const room = Math.max(4, (box.clientWidth || 0) - wide - 4);
    const left = at.left + (at.width / 2) - (wide / 2) - boxAt.left;

    bubble.style.top = top + 'px';
    bubble.style.left = Math.max(4, Math.min(left, room)) + 'px';
  } catch {
    // The sheet's placement stands.
  }
}

/** Show the format popover over a selection, or put it away (`suppress`: while a press is still selecting). */
function syncBubble(box: Element, input: Element, suppress: boolean): void {
  const bubble = box.querySelector<HTMLElement>('[data-rich-bubble]');

  if (!bubble) {
    return;
  }

  const range = input.getAttribute('contenteditable') === 'true' && !suppress ? wordsPicked(input) : null;

  if (!range) {
    bubble.hidden = true;

    return;
  }

  bubble.hidden = false;
  placeBubble(box, input, bubble, range);
}

// ------------------------------------------------------------ the margin (G1)

/** `nearestTo()`: nearest by height, not inside — a divider is one pixel of rectangle. */
function nearestTo(kin: Element[], y: number): Element | null {
  let best: Element | null = null;
  let away: number | null = null;

  for (const one of kin) {
    const band = one.getBoundingClientRect();
    const gap = y < band.top ? band.top - y : y > band.bottom ? y - band.bottom : 0;

    if (away === null || gap < away) {
      away = gap;
      best = one;
    }
  }

  return best;
}

/** `dropBand()`: which sibling of the block in hand the pointer is level with, and which side; past either end counts. */
function dropBand(view: EditorView, lifting: number, y: number): { over: Element; after: boolean } | null {
  const kin = kinOf(view.state, lifting)
    .filter((one) => one.pos !== lifting)
    .map((one) => view.nodeDOM(one.pos) as Element | null)
    .filter((one): one is Element => one !== null && one.getBoundingClientRect !== undefined);

  if (!kin.length) {
    return null;
  }

  if (y < kin[0].getBoundingClientRect().top) {
    return { over: kin[0], after: false };
  }

  if (y > kin[kin.length - 1].getBoundingClientRect().bottom) {
    return { over: kin[kin.length - 1], after: true };
  }

  const over = nearestTo(kin, y);

  if (!over) {
    return null;
  }

  const band = over.getBoundingClientRect();

  return { over, after: y > band.top + (band.height / 2) };
}

/** `placeGutter()`: the `+` and the grip beside the block under the pointer; none without one, or out of view. */
function placeGutter(box: Element, input: Element, block: Element | null): void {
  const marks = box.querySelectorAll<HTMLElement>('[data-rich-plus], [data-rich-move]');

  if (!marks.length || box.hasAttribute('data-rich-lifting')) {
    return;
  }

  const showing = (on: boolean): void => marks.forEach((mark) => { mark.hidden = !on; });

  try {
    if (input.getAttribute('contenteditable') !== 'true' || !block) {
      showing(false);

      return;
    }

    const at = block.getBoundingClientRect();

    if (!at.height && !at.top) {
      showing(false);

      return;
    }

    const inputAt = input.getBoundingClientRect();

    if (at.bottom < inputAt.top || at.top > inputAt.bottom) {
      showing(false);

      return;
    }

    const boxAt = box.getBoundingClientRect();

    showing(true);

    // Centred on the first line, not aligned to the top: a divider is a couple of pixels.
    marks.forEach((mark) => {
      const tall = mark.offsetHeight || 22;

      mark.style.top = (at.top - boxAt.top + (Math.min(at.height, 24) / 2) - (tall / 2)) + 'px';
    });
  } catch {
    showing(false);
  }
}

/** Everything the note-shaped chrome wires (`wire()`'s `[data-rich-bubble], [data-rich-plus]` block). */
function wireNoteChrome(ctx: BoxContext, view: EditorView, on: (target: EventTarget, type: string, fn: EventListener) => void): () => void {
  const { box, input } = ctx;
  const doc = box.ownerDocument;
  const margin = { hovered: null as Element | null, pointed: null as Element | null };
  let picking = false;

  margins.set(ctx, margin);

  const marked = (): Element | null => (margin.hovered && input.contains(margin.hovered) ? margin.hovered : null);
  const refresh = (): void => {
    syncBubble(box, input, picking);
    placeGutter(box, input, marked());
  };
  const onProse = (node: EventTarget | null): boolean => {
    const over = node as Element | null;

    if (!over || !over.closest) {
      return false;
    }

    return input.contains(over) || (box.contains(over) && !!over.closest('[data-rich-plus], [data-rich-move]'));
  };
  const unhover = (): void => {
    if (margin.hovered === null || box.hasAttribute('data-rich-lifting')) {
      return;
    }

    margin.hovered = null;
    refresh();
  };
  const bandIn = (parent: Element, y: number): Element | null => nearestTo(Array.from(parent.children), y);
  const blockUnder = (y: number): Element | null => {
    const block = bandIn(input, y);

    if (block && (block.tagName === 'UL' || block.tagName === 'OL') && block.children.length > 1) {
      return bandIn(block, y) ?? block;
    }

    return block;
  };

  on(doc, 'selectionchange', refresh);
  on(input, 'mousedown', () => {
    picking = true;
    syncBubble(box, input, true);
  });
  on(doc, 'mouseup', () => {
    if (picking) {
      picking = false;
      refresh();
    }
  });
  on(input, 'keyup', refresh);
  on(input, 'focus', refresh);
  on(input, 'scroll', refresh);
  // Unless focus is moving into the popover: Shift+Arrow, then Tab, is the keyboard's way to its buttons.
  on(input, 'blur', (event) => {
    if ((event as FocusEvent).relatedTarget instanceof Element && ((event as FocusEvent).relatedTarget as Element).closest('[data-rich-bubble]')) {
      return;
    }

    syncBubble(box, input, true);
    placeGutter(box, input, null);
  });
  // And it goes once focus leaves IT too.
  on(box, 'focusout', (event) => {
    const into = (event as FocusEvent).relatedTarget as Node | null;

    if (!(event.target as Element).closest?.('[data-rich-bubble]') || (into && box.contains(into))) {
      return;
    }

    syncBubble(box, input, true);
  });
  on(input, 'mousemove', (event) => {
    if (box.hasAttribute('data-rich-lifting')) {
      return;
    }

    const over = blockUnder((event as MouseEvent).clientY);

    if (over !== margin.hovered) {
      margin.hovered = over;
      refresh();
    }
  });
  on(input, 'mouseleave', (event) => {
    if (!onProse((event as MouseEvent).relatedTarget)) {
      unhover();
    }
  });
  on(doc, 'mousemove', (event) => {
    if (margin.hovered !== null && !box.hasAttribute('data-rich-lifting') && !onProse(event.target)) {
      unhover();
    }
  });

  // G2: a press on an insert button remembers which block the margin was beside (only the margin's `+` has one).
  for (const opener of Array.from(box.querySelectorAll('[data-rich-insert]'))) {
    on(opener, 'mousedown', () => {
      margin.pointed = opener.hasAttribute('data-rich-plus') ? marked() : null;
    });
  }

  const handle = box.querySelector<HTMLElement>('[data-rich-move]');

  if (handle !== null) {
    wireLift(ctx, view, handle, marked, refresh, on);
  }

  return refresh;
}

/**
 * `wireLift()`: drag one block by the grip. A DROP LINE (`[data-rich-drop]`)
 * says where it would land; the block moves ON RELEASE, once. A live reorder
 * was refused: every paragraph jumped as it was passed.
 */
function wireLift(
  ctx: BoxContext,
  view: EditorView,
  handle: HTMLElement,
  marked: () => Element | null,
  refresh: () => void,
  on: (target: EventTarget, type: string, fn: EventListener) => void,
): void {
  const { box, input } = ctx;
  let lifted = false;
  let landing: { over: Element; after: boolean } | null = null;

  const showLanding = (at: { over: Element; after: boolean } | null): void => {
    const line = box.querySelector<HTMLElement>('[data-rich-drop]');

    landing = at;

    if (!line) {
      return;
    }

    if (!at) {
      line.hidden = true;

      return;
    }

    try {
      const edge = at.over.getBoundingClientRect();
      const boxAt = box.getBoundingClientRect();
      const proseAt = input.getBoundingClientRect();

      line.hidden = false;
      line.style.top = ((at.after ? edge.bottom : edge.top) - boxAt.top) + 'px';
      line.style.left = (proseAt.left - boxAt.left) + 'px';
      line.style.width = proseAt.width + 'px';
    } catch {
      line.hidden = true;
    }
  };

  on(handle, 'pointerdown', (event) => {
    const press = event as PointerEvent;

    if (press.button !== 0 || !view.editable) {
      return;
    }

    const hovered = marked();
    const pos = hovered !== null ? posOf(view, hovered) : liftablePos(view.state);

    if (pos === null) {
      return;
    }

    // The press must not move focus: the caret says which block, and a blur in the drawer is a save.
    press.preventDefault();
    lifted = true;
    box.setAttribute('data-rich-lifting', '');
    view.dispatch(view.state.tr.setMeta(key, { lifting: pos } satisfies Meta));

    try {
      handle.setPointerCapture?.(press.pointerId);
    } catch {
      // The document's own pointerup below still ends the drag.
    }
  });

  on(handle, 'pointermove', (event) => {
    const lifting = key.getState(view.state)?.lifting ?? null;

    if (lifted && lifting !== null) {
      showLanding(dropBand(view, lifting, (event as PointerEvent).clientY));
    }
  });

  const drop = (event: Event): void => {
    if (!lifted) {
      return;
    }

    const lifting = key.getState(view.state)?.lifting ?? null;
    const over = landing === null ? null : posOf(view, landing.over);

    lifted = false;
    // The move happens here, once, on release.
    view.dispatch(view.state.tr.setMeta(key, { lifting: null } satisfies Meta));

    if (lifting !== null && over !== null) {
      move(ctx, lifting, landing!.after ? over + view.state.doc.nodeAt(over)!.nodeSize : over);
    }

    showLanding(null);
    box.removeAttribute('data-rich-lifting');

    const pointerId = (event as PointerEvent).pointerId;

    if (handle.hasPointerCapture?.(pointerId)) {
      handle.releasePointerCapture(pointerId);
    }

    // A commit whether or not anything moved, as the old drop always mirrored with `true`.
    ctx.commit();
    refresh();
  };

  on(handle, 'pointerup', drop);
  on(handle, 'pointercancel', drop);
  // The document catches the release a failed capture would lose.
  on(box.ownerDocument, 'pointerup', drop);
  on(box.ownerDocument, 'pointercancel', drop);
}

// ------------------------------------------------------------ the plugin

/**
 * Whether each event on `prosemirror-history`'s undo and redo stacks is a
 * move, read in the view's `update` — a plugin's `apply` runs before
 * history's own, so the depths are only true there. Empty in a room (no such
 * history), where no commit fires anyway.
 */
function moveLedger(): (state: EditorState, prev: EditorState) => boolean {
  let done: boolean[] = [];
  let undone: boolean[] = [];

  return (state, prev) => {
    const own = key.getState(state)!;
    let moved = false;

    if (own.history) {
      if (undoDepth(state) < undoDepth(prev)) {
        moved = done.pop() === true;
        undone.push(moved);
      } else {
        moved = undone.pop() === true;
        done.push(moved);
      }
    } else if (state.doc !== prev.doc && undoDepth(state) > 0) {
      // A new event (or the oldest ones cut past history's depth); an edit joining the last event adds none.
      if (undoDepth(state) > undoDepth(prev) || undoDepth(state) < done.length) {
        done.push(own.move);
      }

      undone = [];
    }

    done = done.slice(Math.max(0, done.length - undoDepth(state)));
    undone = undone.slice(Math.max(0, undone.length - redoDepth(state)));

    return moved;
  };
}

export const plugins: PluginsOf = (ctx) => [
  new Plugin<BlocksState>({
    key,
    state: {
      init: () => ({ lifting: null, move: false, quiet: false, history: false, close: false }),
      apply(tr, prev) {
        const meta = tr.getMeta(key) as Meta | undefined;
        let lifting = prev.lifting;

        if (meta !== undefined && 'lifting' in meta) {
          lifting = meta.lifting ?? null;
        } else if (lifting !== null) {
          const mapped = mappingOf(tr).mapResult(lifting, 1);

          lifting = mapped.deletedAfter ? null : mapped.pos;
        }

        // Another module's `appendTransaction` (B2's loosening) belongs to the transaction it follows.
        if (tr.getMeta('appendedTransaction') !== undefined) {
          return { ...prev, lifting };
        }

        return {
          lifting,
          move: meta?.move === true,
          quiet: meta?.move === true || meta?.quiet === true,
          history: isHistoryTransaction(tr),
          close: tr.docChanged ? meta?.move === true : prev.close,
        };
      },
    },
    // ⚠️ THE EDIT AFTER A MOVE IS A STEP OF ITS OWN: typing into the moved line within
    // `newGroupDelay` would otherwise join the move, and ⌘Z would take back both.
    filterTransaction(tr, state) {
      if (key.getState(state)?.close && tr.docChanged && !isHistoryTransaction(tr) && tr.getMeta('appendedTransaction') === undefined) {
        closeHistory(tr);
      }

      return true;
    },
    props: {
      decorations(state) {
        const lifting = key.getState(state)?.lifting ?? null;
        const node = lifting === null ? null : state.doc.nodeAt(lifting);

        return node ? DecorationSet.create(state.doc, [Decoration.node(lifting!, lifting! + node.nodeSize, { class: 'is-lifting' })]) : null;
      },
      // K3: ⌘⇧↑/⌘⇧↓, in a box with note chrome only (post-its included: the shape, not the grip).
      handleKeyDown(view, event) {
        if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) {
          return false;
        }

        if (!ctx.box.querySelector('[data-rich-bubble]') || !view.editable) {
          return false;
        }

        if (moveBlock(ctx, event.key === 'ArrowUp' ? -1 : 1)) {
          ctx.commit();
        }

        return true;
      },
    },
    view(view) {
      const listeners: Array<[EventTarget, string, EventListener]> = [];
      const on = (target: EventTarget, type: string, fn: EventListener): void => {
        target.addEventListener(type, fn);
        listeners.push([target, type, fn]);
      };
      const ledger = moveLedger();
      let quiet = false;

      // The `input` `view.ts` dispatches for a quiet transaction stops at the root (see the docblock).
      on(ctx.input, 'input', (event) => {
        if (quiet && ctx.mode === 'local') {
          event.stopPropagation();
        }
      });

      const refresh = ctx.box.querySelector('[data-rich-bubble], [data-rich-plus]') ? wireNoteChrome(ctx, view, on) : null;

      return {
        // ⚠️ RUNS INSIDE `updateState`, BEFORE `view.ts` mirrors and dispatches the `input`.
        update(view, prevState) {
          if (view.state === prevState) {
            return;
          }

          const moved = ledger(view.state, prevState);

          quiet = moved || key.getState(view.state)!.quiet;

          // A move undone or redone: `mirror(input, true)`, as `format('undo')` and ⌘Z did.
          if (moved) {
            ctx.commit();
          }

          refresh?.();
        },
        destroy() {
          listeners.forEach(([target, type, fn]) => target.removeEventListener(type, fn));
          margins.delete(ctx);
        },
      };
    },
  }),
];

export const chromeHandlers: ChromeHandlersOf = () => [];
