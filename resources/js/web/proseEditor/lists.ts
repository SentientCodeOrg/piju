/**
 * B2 (collaborative-editing plan §7 P1): R4–R6, K7 — the list behaviour.
 *
 * - R4: Enter on an empty item leaves the list (one level out when nested);
 *   Enter elsewhere in an item splits it; Backspace at the start of the FIRST
 *   item of a top-level list lifts it out of the list (the owner, 2026-10-06, on
 *   the phone: Chrome JOINED it to the paragraph above, and so did this editor
 *   until then — `unnestList` is the old list RULE's repair, not a key); one of a
 *   NESTED list's still joins the line above, as Chrome does.
 * - R5: {@link toggleList} is the bullet and number buttons (B1's chrome binds
 *   them; ⌘⇧7/8 and the roster's `format()` come here too). A list that
 *   changes kind keeps its items whole, so a checklist keeps its boxes
 *   (`takeChecks`/`giveChecks`, `editor.ts:1626-1697`); turning a list off
 *   takes them away (`pruneChecks`).
 * - R6: `tight` follows the context ({@link loosen}, and `enter`'s copy).
 * - K7: Tab leaves the box. Nothing here binds it (the old editor had no
 *   indent binding either); `lists.test.ts` pins that it is not consumed.
 *
 * ⚠️ BY CONSTRUCTION, NOT BY REPAIR. The old editor drove `execCommand` and
 * then cleaned up after the browser (`dropHusk`, `unnestList`,
 * `wrapLooseLines`, `pruneChecks`): none of that shape can occur in a PM
 * document, where a list holds items and an item holds blocks.
 *
 * ponytail: a toggle converts or unwraps WHOLE sibling lists plus the selected
 * items of ONE list (splitting that list round them); it never splits a
 * nested list's outer item.
 */
import { lift } from 'prosemirror-commands';
import { keymap } from 'prosemirror-keymap';
import { Fragment, type Node as PMNode, type NodeType } from 'prosemirror-model';
import { AllSelection, Plugin, Selection, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { canSplit } from 'prosemirror-transform';

import { schema } from './schema';
import { REMOTE_META, type BoxContext, type ChromeHandlersOf, type PluginsOf } from './types';

const { bullet_list: bullet, ordered_list: ordered, list_item: item, paragraph } = schema.nodes;

export type ListKind = 'bullet' | 'ordered';

const isList = (node: PMNode | null | undefined): node is PMNode => node?.type === bullet || node?.type === ordered;

/** A node in a replacement, and whether it is new (only new lists merge into a neighbour). */
interface Piece {
  node: PMNode;
  fresh: boolean;
}

/** A list with `items`, of `type`; an ordered one starts at `start`. */
function listOf(type: NodeType, items: PMNode[], start = 1): PMNode {
  return type.create(type === ordered ? { start } : null, items);
}

const kids = (node: PMNode): PMNode[] => Array.from({ length: node.childCount }, (_v, i) => node.child(i));

/** A block going into an item is tight (`R6`); one leaving the lists for a plain parent is not. */
function withTight(block: PMNode, tight: boolean): PMNode {
  return block.type === paragraph && block.attrs.tight !== tight ? block.type.create({ ...block.attrs, tight }, block.content, block.marks) : block;
}

/**
 * The items' blocks, as they stand once the list round them is gone. A box
 * goes with its item, and so does the space the renderer put after it.
 */
function unwrapped(items: PMNode[], inItem: boolean): PMNode[] {
  return items.flatMap((it) => {
    const blocks: PMNode[] = [];

    it.forEach((child, _o, i) => {
      const lead = i === 0 && it.attrs.checked !== null && child.firstChild?.isText ? /^[\s\u00a0]*/.exec(child.firstChild.text!)![0].length : 0;

      blocks.push(withTight(lead ? child.copy(child.content.cut(lead)) : child, inItem));
    });

    return blocks;
  });
}

/**
 * Where the selection stands among the textblocks of a stretch of the
 * document — kept so it can be put back after the stretch is rebuilt.
 */
function anchorsOf(doc: PMNode, from: number, to: number, positions: number[]): Array<[number, number] | null> {
  const blocks: number[] = [];

  doc.nodesBetween(from, to, (node, pos) => {
    if (node.isTextblock) {
      blocks.push(pos);
    }
  });

  return positions.map((pos) => {
    const at = blocks.findIndex((start) => pos >= start && pos <= start + doc.nodeAt(start)!.nodeSize - 1);

    return at < 0 ? null : [at, pos - blocks[at] - 1];
  });
}

/**
 * Swap `count` siblings from `from` for `pieces`, joining a new list into the
 * list beside it, and put the selection back on the same words.
 */
function replaceNodes(state: EditorState, from: number, count: number, pieces: Piece[]): Transaction {
  const { tr, selection } = state;
  const $from = state.doc.resolve(from);
  const parent = $from.parent;
  const first = $from.index();
  const last = first + count;
  let start = from;
  let end = from;

  for (let i = first; i < last; i++) {
    end += parent.child(i).nodeSize;
  }

  const all = [...pieces];
  const before = first > 0 ? parent.child(first - 1) : null;
  const after = last < parent.childCount ? parent.child(last) : null;

  if (isList(before)) {
    all.unshift({ node: before, fresh: false });
    start -= before.nodeSize;
  }

  if (isList(after)) {
    all.push({ node: after, fresh: false });
    end += after.nodeSize;
  }

  const out: Piece[] = [];

  for (const piece of all) {
    const last2 = out[out.length - 1];

    if (last2 !== undefined && isList(piece.node) && last2.node.type === piece.node.type && (last2.fresh || piece.fresh)) {
      last2.node = last2.node.copy(last2.node.content.append(piece.node.content));
      last2.fresh = true;
    } else {
      out.push({ ...piece });
    }
  }

  const kept = anchorsOf(state.doc, start, end, [selection.anchor, selection.head]);

  tr.replaceWith(start, end, Fragment.from(out.map((piece) => piece.node)));

  if (selection instanceof AllSelection) {
    return tr.setSelection(new AllSelection(tr.doc));
  }

  if (kept[0] !== null && kept[1] !== null) {
    const blocks: number[] = [];

    tr.doc.nodesBetween(start, start + out.reduce((sum, piece) => sum + piece.node.nodeSize, 0), (node, pos) => {
      if (node.isTextblock) {
        blocks.push(pos);
      }
    });

    const at = ([index, offset]: [number, number]): number => blocks[index] + 1 + offset;

    tr.setSelection(TextSelection.create(tr.doc, at(kept[0]), at(kept[1])));
  }

  return tr;
}

/** The ancestor list item the selection sits in, with its depth, or null. */
function itemAt(state: EditorState): { depth: number } | null {
  const { $from } = state.selection;

  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type === item) {
      return { depth: d };
    }
  }

  return null;
}

/**
 * Turn the selected lines into a bullet or numbered list, or back to prose when
 * they already are one (the toolbar button, ⌘⇧7/8, the rules' list half).
 *
 * @param keep The typing rule's mode: never turn a list of this kind off.
 */
export function listCommand(kind: ListKind, keep = false) {
  return (state: EditorState, dispatch?: (tr: Transaction) => void): boolean => {
    const { $from, $to } = state.selection;
    const want = kind === 'bullet' ? bullet : ordered;
    let range = $from.blockRange($to);

    // ⚠️ A CELL HOLDS INLINE TEXT AND NOTHING ELSE (`editor.ts:1732-1746`), and a code block no list.
    if (range === null || $from.parent.type.spec.code === true || Array.from({ length: $from.depth + 1 }, (_v, d) => $from.node(d)).some((node) => node.type.spec.tableRole !== undefined)) {
      return false;
    }

    // Lines of one item are that item's: the unit is the item.
    if (range.parent.type === item) {
      range = $from.blockRange($to, isList)!;
    }

    let tr: Transaction;

    if (isList(range.parent)) {
      const list = range.parent;
      const items = kids(list).slice(range.startIndex, range.endIndex);
      const head = kids(list).slice(0, range.startIndex);
      const tail = kids(list).slice(range.endIndex);
      const at = $from.before(range.depth);

      if (list.type === want && keep) {
        return false;
      }

      const middle: Piece[] = list.type === want
        ? unwrapped(items, state.doc.resolve(at).parent.type === item).map((node) => ({ node, fresh: false }))
        : [{ node: listOf(want, items), fresh: true }];

      tr = replaceNodes(state, at, 1, [
        ...(head.length ? [{ node: list.copy(Fragment.from(head)), fresh: false }] : []),
        ...middle,
        ...(tail.length ? [{ node: tailList(list, tail), fresh: false }] : []),
      ]);
    } else {
      const siblings = kids(range.parent).slice(range.startIndex, range.endIndex);
      const off = !keep && siblings.every((node) => node.type === want);
      const pieces: Piece[] = [];
      let run: PMNode[] = [];
      const flush = (): void => {
        if (run.length) {
          pieces.push({ node: listOf(want, run.map((block) => item.create(null, withTight(block, true)))), fresh: true });
          run = [];
        }
      };

      for (const node of siblings) {
        if (off) {
          unwrapped(kids(node), false).forEach((block) => pieces.push({ node: block, fresh: false }));
        } else if (isList(node)) {
          flush();
          pieces.push({ node: node.type === want ? node : listOf(want, kids(node)), fresh: node.type !== want });
        } else {
          run.push(node);
        }
      }

      flush();
      tr = replaceNodes(state, range.start, siblings.length, pieces);
    }

    if (dispatch !== undefined) {
      dispatch(tr.scrollIntoView());
    }

    return true;
  };
}

/** The rest of a list a toggle split: a list of its own kind, counting from 1 as the browser's second `ol` did. */
const tailList = (list: PMNode, items: PMNode[]): PMNode => listOf(list.type, items);

/** `toggleList(ctx, kind)`: the same command, run on a box (B1's `format()` and the toolbar call it). */
export function toggleList(ctx: BoxContext, kind: ListKind): boolean {
  const done = listCommand(kind)(ctx.view.state, ctx.view.dispatch);

  ctx.view.focus();

  return done;
}

/**
 * A typing rule's list half (`1. `, `- `): make the caret's line an item of
 * `kind` — or leave it alone when it is one already (an empty transaction).
 * An ordered list the rule started on its own keeps the typed number (`2024. `).
 */
export function ruleList(state: EditorState, kind: ListKind, typed: number): Transaction {
  let made: Transaction | null = null;

  listCommand(kind, true)(state, (tr) => {
    made = tr;
  });

  const tr: Transaction = made ?? state.tr;
  const $head = tr.selection.$from;

  // ⚠️ ONLY A LIST THIS RULE MADE: one that joined another would renumber it.
  for (let d = $head.depth; made !== null && kind === 'ordered' && typed !== 1 && typed >= 0 && d > 0; d--) {
    if ($head.node(d).type === ordered) {
      if ($head.node(d).childCount === 1) {
        tr.setNodeMarkup($head.before(d), undefined, { start: typed });
      }

      break;
    }
  }

  return tr;
}

/** Enter in an item: split it, or leave the list when it is empty (R4, R6). */
const enter = (state: EditorState, dispatch?: (tr: Transaction) => void): boolean => {
  const { $from, $to } = state.selection;
  const at = itemAt(state);

  if (!(state.selection instanceof TextSelection) || at === null || !$from.sameParent($to) || at.depth !== $from.depth - 1) {
    return false;
  }

  const li = $from.node(at.depth);

  if ($from.parent.content.size === 0 && li.childCount === 1) {
    return leaveItem(state, dispatch);
  }

  const atEnd = $to.pos === $from.end();
  const tr = state.tr.delete($from.pos, $to.pos);
  const checked = li.attrs.checked === null ? null : false;
  const types = [
    { type: item, attrs: { checked } },
    atEnd ? { type: paragraph, attrs: { tight: $from.parent.attrs.tight } } : null,
  ];

  if (!canSplit(tr.doc, $from.pos, 2, types)) {
    return false;
  }

  if (dispatch !== undefined) {
    dispatch(tr.split($from.pos, 2, types).scrollIntoView());
  }

  return true;
};

/**
 * Take the item the caret is in out of its list: nested, it becomes an item of
 * the outer list after the one it sat under (the rest of its list goes with it
 * as a sub-list); at the top, a plain paragraph between the two halves.
 */
function leaveItem(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  const { $from } = state.selection;
  const depth = $from.depth - 1;
  const list = $from.node(depth - 1);
  const at = $from.index(depth - 1);

  if (!isList(list)) {
    return false;
  }

  const head = kids(list).slice(0, at);
  const tail = kids(list).slice(at + 1);
  const here = list.child(at);
  const outer = $from.node(depth - 2);

  if (dispatch === undefined) {
    return true;
  }

  if (outer.type !== item) {
    const tr = replaceNodes(state, $from.before(depth - 1), 1, [
      ...(head.length ? [{ node: list.copy(Fragment.from(head)), fresh: false }] : []),
      ...unwrapped([here], false).map((node) => ({ node, fresh: false })),
      ...(tail.length ? [{ node: tailList(list, tail), fresh: false }] : []),
    ]);

    dispatch(tr.scrollIntoView());

    return true;
  }

  // Nested: the lifted item lands after the outer item, carrying the rest of the list.
  const lifted = item.create(here.attrs, tail.length ? [...kids(here), tailList(list, tail)] : here.content);
  const kept = outer.copy(Fragment.from(kids(outer).flatMap((child) => (child !== list ? [child] : head.length ? [list.copy(Fragment.from(head))] : []))));
  const outerAt = $from.before(depth - 2);
  const tr = state.tr.replaceWith(outerAt, outerAt + outer.nodeSize, Fragment.from([kept, lifted]));

  // Block-wise: the caret goes to the start of the lifted item's first block, where it was.
  dispatch(tr.setSelection(TextSelection.create(tr.doc, outerAt + kept.nodeSize + 2 + $from.parentOffset)).scrollIntoView());

  return true;
}

/** The caret, empty, at the start of the first block of a list's FIRST item: the item's depth, or null. */
function firstItemStart(state: EditorState): { depth: number } | null {
  const { $from, empty } = state.selection;
  const at = itemAt(state);

  return empty && at !== null && $from.parentOffset === 0 && at.depth === $from.depth - 1 && $from.index(at.depth) === 0 && $from.index(at.depth - 1) === 0 ? at : null;
}

/** That item's list is not itself inside an item. */
const topLevel = (state: EditorState, at: { depth: number }): boolean => state.selection.$from.node(at.depth - 2).type !== item;

/** {@link firstItemStart}'s block, lifted out of its list by PM's `lift`; a box's item drops the space the renderer put after the box, as {@link unwrapped} does. */
function liftOut(state: EditorState, at: { depth: number }, dispatch?: (tr: Transaction) => void): boolean {
  const { $from } = state.selection;
  const first = $from.parent.firstChild;
  const lead = $from.node(at.depth).attrs.checked !== null && first?.isText ? /^[\s\u00a0]*/.exec(first.text!)![0].length : 0;

  return lift(state, dispatch && ((tr) => dispatch((lead ? tr.delete(tr.selection.from, tr.selection.from + lead) : tr).scrollIntoView())));
}

/**
 * Backspace at the start of an item's first block. The old editor left it to
 * Chrome, which JOINS the line to the one before in reading order (`- ab`, or
 * `pa` for a first item under a paragraph) and does nothing at the very start
 * of the document. ⚠️ A TOP-LEVEL LIST'S FIRST ITEM NOW LIFTS OUT OF THE LIST
 * instead (the owner, 2026-10-06, on the Pixel, and every other editor): PM's
 * `lift`, never `joinBackward`, which WRAPS into the block before before it
 * lifts (a list under a quote went into the quote, a numbered list under a
 * bulleted one became its bullets) — {@link liftOut}, and {@link softBackspace}
 * for a keyboard that sends no key.
 * A NESTED list's first item still joins the line above, as Chrome does, and an
 * item that is not first in its list is joined by the base keymap, which agrees.
 */
const backspace = (state: EditorState, dispatch?: (tr: Transaction) => void): boolean => {
  const { $from } = state.selection;
  const at = firstItemStart(state);

  if (at === null) {
    return false;
  }

  if (topLevel(state, at)) {
    return liftOut(state, at, dispatch);
  }

  const before = Selection.findFrom(state.doc.resolve($from.before(at.depth - 1)), -1, true);

  if (before !== null && dispatch !== undefined) {
    // The space that ended the line above is not drawn, and is not kept by the join.
    let at = before.from;

    while (state.doc.textBetween(at - 1, at) === ' ') {
      at--;
    }

    const tr = state.tr.delete(at, $from.pos);

    dispatch(tr.setSelection(TextSelection.create(tr.doc, at)).scrollIntoView());
  }

  return true;
};

/**
 * R6: `tight` is a list item's way of saying "no blank line", so a paragraph
 * anywhere else is not tight. PM makes a new paragraph with the schema's
 * default (`true`), and two tight paragraphs side by side at the root would
 * serialise as ONE run of text — so the caret's block and its neighbours are
 * set right after every edit. Inside an item the paragraph keeps what the one
 * it came from had (`enter`), which is how a hand-typed list stays tight and a
 * loose one stays loose.
 */
const loosen = new Plugin({
  appendTransaction(trs, _old, state) {
    const { $head } = state.selection;

    // A peer's edit is theirs to normalise: a fix here would be a local edit, broadcast back (collab).
    if (!trs.some((tr) => tr.docChanged) || trs.some((tr) => tr.getMeta(REMOTE_META)) || $head.depth < 1) {
      return null;
    }

    const holder = $head.node($head.depth - 1);

    if (holder.type === item) {
      return null;
    }

    const at = $head.index($head.depth - 1);
    let tr: Transaction | null = null;
    let pos = $head.start($head.depth - 1);

    holder.forEach((child, offset, i) => {
      if (i >= at - 1 && i <= at + 1 && child.type === paragraph && child.attrs.tight === true) {
        tr = (tr ?? state.tr).setNodeMarkup(pos + offset, undefined, { ...child.attrs, tight: false });
      }
    });

    return tr;
  },
});

/**
 * ⚠️ A SOFT KEYBOARD SENDS NO BACKSPACE (the Pixel's Gboard: `keyCode` 229, hidden from the keymap), only the
 * `beforeinput` of the delete. PM then has to INFER the key from the DOM the browser changed, and for the join
 * Blink does at a first item it did not: the words came out joined onto the paragraph above, whatever the keymap
 * says. So the lift is decided here, before the browser acts, exactly as the key would have.
 */
const softBackspace = new Plugin({
  props: {
    handleDOMEvents: {
      beforeinput(view, event) {
        if ((event as InputEvent).inputType !== 'deleteContentBackward' || view.composing) {
          return false;
        }

        // As `handleKeyDown` does for the key (`view.ts`): a caret move whose `selectionchange` is still pending is read now.
        (view as unknown as { domObserver: { flush(): void } }).domObserver.flush();

        const at = firstItemStart(view.state);

        if (at === null || !topLevel(view.state, at)) {
          return false;
        }

        event.preventDefault();

        return liftOut(view.state, at, view.dispatch);
      },
    },
  },
});

export const plugins: PluginsOf = () => [keymap({ Enter: enter, Backspace: backspace }), loosen, softBackspace];

export const chromeHandlers: ChromeHandlersOf = () => [];
