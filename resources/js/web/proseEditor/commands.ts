/**
 * B1 (collaborative-editing plan §7 P1): the format actions and the ⌘ keys (T1, K1, K2 outside a room, K4, X2, X3).
 *
 * Reference: `rich/editor.ts` `run()` / `format()` (the actions), the ⌘ handler on the
 * input (K1/K2/K4), `wrapSelection`, `toggleHighlight`, `askForSubtask`.
 *
 * ⚠️ THE ACTIONS THIS MODULE DOES NOT OWN ARE ANNOUNCED, NOT RUN. A checklist, a
 * link and a table belong to B3/B5/B8; the bar button, ⌘K, ⌘⇧9 and the Format
 * menu all reach them through ONE seam — a `prose:do` event on the box,
 * `detail.action` being `data-rich-do`'s word — so the owner binds its command
 * once, for every way of asking for it. The two lists are `lists.ts`'s
 * `toggleList` (its own bar buttons bind it too; ⌘⇧7/8 and the Format menu come here).
 */
import { chainCommands, newlineInCode, setBlockType, wrapIn } from 'prosemirror-commands';
import { keymap } from 'prosemirror-keymap';
import type { MarkType } from 'prosemirror-model';
import { Plugin, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state';

import { toggleList } from './lists';
import { redo, undo, type BoxContext, type ChromeHandlersOf, type PluginsOf } from './types';
import { schema } from './schema';

/** The seam for the actions another module owns. `event.detail.action` is `data-rich-do`'s vocabulary. */
export const DO_EVENT = 'prose:do';

/** Actions another module owns and has not exported a command for: the checklist, the link panel, the table. */
const ELSEWHERE = new Set(['checklist', 'link', 'table']);

/** `rich/editor.ts` `BLOCK_ACTIONS`: what replaces or inserts a block, and so cannot run in a cell. */
const BLOCK_ACTIONS = new Set(['p', 'h1', 'h2', 'h3', 'quote', 'pre', 'hr', 'table', 'insertUnorderedList', 'insertOrderedList', 'checklist']);

/** `run()`'s `INLINE_TAGS`, as marks. */
const MARKS: Record<string, string> = { bold: 'strong', italic: 'em', strikeThrough: 'del', underline: 'u', highlight: 'mark' };

function within(state: EditorState, names: string[]): boolean {
  const $from = state.selection.$from;

  for (let depth = $from.depth; depth > 0; depth--) {
    if (names.includes($from.node(depth).type.name)) {
      return true;
    }
  }

  return false;
}

/** The contiguous run of `type` that holds `pos`, inside one textblock. */
function runOf(state: EditorState, pos: number, type: MarkType): [number, number] | null {
  const $pos = state.doc.resolve(pos);
  const base = $pos.start();
  let run: [number, number] | null = null;
  let found: [number, number] | null = null;

  $pos.parent.forEach((child, offset) => {
    const from = base + offset;
    const to = from + child.nodeSize;

    if (!type.isInSet(child.marks)) {
      run = null;

      return;
    }

    run = run === null ? [from, to] : [run[0], to];

    if (run[0] <= pos && pos <= run[1]) {
      found = run;
    }
  });

  return found;
}

/**
 * Bold, italic, underline, strike, highlight. What the browser's command did:
 * a caret turns the mark on for what is typed next (no document change, so no
 * `input`); a range is wholly marked → unmarked, else marked. Highlight alone
 * is the old `toggleHighlight`: inside a highlight, take that WHOLE run off.
 */
function toggle(ctx: BoxContext, type: MarkType): void {
  const { state, dispatch } = ctx.view;
  const { empty, $from, from, to, ranges } = state.selection;

  if (type.name === 'mark') {
    const inside = empty ? type.isInSet($from.marks()) : $from.nodeAfter !== null && type.isInSet($from.nodeAfter.marks);
    const run = inside ? runOf(state, empty ? from : from + 1, type) : null;

    if (run !== null) {
      dispatch(state.tr.removeMark(run[0], run[1], type));

      return;
    }
  }

  if (empty) {
    dispatch(type.isInSet(state.storedMarks ?? $from.marks()) ? state.tr.removeStoredMark(type) : state.tr.addStoredMark(type.create()));

    return;
  }

  let whole = true;

  state.doc.nodesBetween(from, to, (node) => {
    if (node.isInline && !type.isInSet(node.marks)) {
      whole = false;
    }
  });

  const tr: Transaction = state.tr;

  for (const range of ranges) {
    if (whole) {
      tr.removeMark(range.$from.pos, range.$to.pos, type);
    } else {
      tr.addMark(range.$from.pos, range.$to.pos, type.create());
    }
  }

  // ⚠️ HIGHLIGHT IS BUILT BY HAND IN THE OLD EDITOR (`insertHTML`), WHICH LEAVES THE CARET AFTER IT: typing goes on in the
  // highlight. The browser's own bold, italic… keep the range selected, and typing replaces it.
  dispatch(!whole && type.name === 'mark' ? tr.setSelection(TextSelection.create(tr.doc, to)) : tr);
}

/**
 * Inline code. Not a toggle (`wrapSelection(input, 'code', true)`): a range
 * becomes its TEXT in code, other marks dropped; a caret opens one to type into.
 */
function code(ctx: BoxContext): void {
  const { state, dispatch } = ctx.view;
  const { empty, from, to, $from, $to } = state.selection;
  const type = schema.marks.code;

  if (empty) {
    dispatch(state.tr.addStoredMark(type.create()));

    return;
  }

  let plain = $from.parent === $to.parent;

  state.doc.nodesBetween(from, to, (node) => {
    if (node.isInline && !node.isText) {
      plain = false;
    }
  });

  // ⚠️ A RANGE THAT HOLDS A CHIP, AN IMAGE OR TWO BLOCKS IS MARKED, NOT RETYPED: replacing it with its text would drop the chip.
  const text = plain ? state.doc.textBetween(from, to) : '';
  const tr = plain ? state.tr.replaceWith(from, to, schema.text(text, [type.create()])) : state.tr.addMark(from, to, type.create());

  // The caret ends after the code (`insertHTML`'s way), still inside it for what is typed next.
  dispatch(tr.setSelection(TextSelection.create(tr.doc, plain ? from + text.length : to)));
}

/** `execCommand('insertHorizontalRule')`: the rule goes in, and a line after it to carry on writing on. */
function rule(ctx: BoxContext): void {
  const { state, dispatch } = ctx.view;
  const type = schema.nodes.horizontal_rule;
  const tr = state.tr.replaceSelectionWith(type.create());
  let at = -1;

  tr.mapping.maps[0].forEach((_a, _b, start, end) => {
    tr.doc.nodesBetween(start, end, (node, pos) => {
      if (node.type === type && at < 0) {
        at = pos;
      }
    });
  });

  if (at >= 0) {
    const after = at + 1;

    if (tr.doc.resolve(after).nodeAfter === null) {
      tr.insert(after, schema.nodes.paragraph.create({ tight: false }));
    }

    tr.setSelection(TextSelection.near(tr.doc.resolve(after), 1));
  }

  dispatch(tr);
}

/** Turn the caret's block into `type` (h1–h3, p, pre), or wrap it (quote). */
function block(ctx: BoxContext, action: string): void {
  const { state, dispatch, } = ctx.view;
  const { nodes } = schema;

  if (action === 'quote') {
    wrapIn(nodes.blockquote)(state, dispatch);
  } else if (action === 'pre') {
    setBlockType(nodes.code_block)(state, dispatch);
  } else if (action === 'p') {
    setBlockType(nodes.paragraph, { tight: false })(state, dispatch);
  } else {
    setBlockType(nodes.heading, { level: Number(action.slice(1)) })(state, dispatch);
  }
}

/**
 * Run one toolbar action (`data-rich-do`'s vocabulary) on this box: the bar,
 * the ⌘ keys and the desktop's Format menu all come here.
 */
export function format(ctx: BoxContext, action: string): void {
  const { view } = ctx;

  if (!view.editable) {
    return;
  }

  view.focus();

  // ⚠️ A CELL HOLDS INLINE TEXT AND NOTHING ELSE (`run()`'s own note).
  if (BLOCK_ACTIONS.has(action) && within(view.state, ['table_cell', 'table_header'])) {
    return;
  }

  if (action === 'undo') {
    undo(ctx);
  } else if (action === 'redo') {
    redo(ctx);
  } else if (MARKS[action] !== undefined) {
    toggle(ctx, schema.marks[MARKS[action]]);
  } else if (action === 'code') {
    code(ctx);
  } else if (action === 'hr') {
    rule(ctx);
  } else if (action === 'insertUnorderedList' || action === 'insertOrderedList') {
    toggleList(ctx, action === 'insertUnorderedList' ? 'bullet' : 'ordered');
  } else if (ELSEWHERE.has(action)) {
    ctx.box.dispatchEvent(new CustomEvent(DO_EVENT, { detail: { action } }));
  } else if (action === 'mention') {
    // TYPED, not inserted as a chip: a mention has to be chosen, in the picker the `@` opens.
    view.dispatch(view.state.tr.insertText('@'));
  } else if (['p', 'h1', 'h2', 'h3', 'quote', 'pre'].includes(action)) {
    // ⚠️ NOT A HEADING INSIDE A BULLET: the old button renamed the whole list, so a press there does nothing.
    if (!within(view.state, ['list_item'])) {
      block(ctx, action);
    }
  }
}

/**
 * The words between two positions as the old editor's `selection.toString()`
 * gave them: a mention chip reads `@Name` (the reader's), a wiki link its title.
 */
export function wordsBetween(ctx: BoxContext, from: number, to: number): string {
  return ctx.view.state.doc.textBetween(from, to, ' ', (node) => (
    node.type.name === 'mention' ? '@' + (ctx.names.get(String(node.attrs.id)) ?? '') : node.type.name === 'wiki' ? String(node.attrs.title) : ''
  ));
}

/**
 * K4 / G3: ask the page for a sub-task from the highlighted words. The prose is
 * not touched, and only where the bar offers the button.
 */
export function askForSubtask(ctx: BoxContext): void {
  if (ctx.box.querySelector('[data-rich-subtask]') === null) {
    return;
  }

  const { empty, from, to } = ctx.view.state.selection;
  const words = empty ? '' : wordsBetween(ctx, from, to).trim().replace(/\s+/g, ' ');

  ctx.box.dispatchEvent(new CustomEvent('tasks:rich-subtask', { detail: { title: words.slice(0, 255) } }));
}

/** `rich/editor.ts`'s ⌘ handler, key for key. */
function actionFor(event: KeyboardEvent): string | null {
  const key = String(event.key || '').toLowerCase();
  const code = String(event.code || '');
  const shift = event.shiftKey;

  if (!shift && key === 'b') return 'bold';
  if (!shift && key === 'i') return 'italic';
  if (!shift && key === 'u') return 'underline';
  if (key === 'k') return 'link';
  if (shift && key === 'x') return 'strikeThrough';
  if (shift && key === 'h') return 'highlight';
  if (shift && key === 'c') return 'code';
  // ⚠️ THE PHYSICAL KEY FOR THE DIGITS: Shift makes ⌘⇧8 arrive as `*` or `(` by layout.
  if (shift && code === 'Digit7') return 'insertOrderedList';
  if (shift && code === 'Digit8') return 'insertUnorderedList';
  if (shift && code === 'Digit9') return 'checklist';

  return null;
}

/**
 * Shift+Enter: the browser's `insertLineBreak` in the old editor — a line inside the
 * paragraph, item, quote or heading (a `<br>`, which a heading saves as a space), a
 * newline inside code. PM claims every Enter, so without this the key did nothing.
 */
const lineBreak: Command = (state, dispatch) => {
  dispatch?.(state.tr.replaceSelectionWith(schema.nodes.hard_break.create()).scrollIntoView());

  return true;
};

export const plugins: PluginsOf = (ctx) => [
  keymap({ 'Shift-Enter': chainCommands(newlineInCode, lineBreak) }),
  new Plugin({
    props: {
      // ⚠️ A NATIVE UNDO (Edit ▸ Undo, the context menu, an iPad gesture) arrives as `beforeinput`, not a key: left to
      // prosemirror-history, which a room swaps out, the browser undid the DOM and the room took it as a new edit.
      handleDOMEvents: {
        beforeinput(view, event) {
          const type = (event as InputEvent).inputType;

          if ((type !== 'historyUndo' && type !== 'historyRedo') || !view.editable) {
            return false;
          }

          event.preventDefault();
          (type === 'historyUndo' ? undo : redo)(ctx);

          return true;
        },
      },
      handleKeyDown(view, event) {
        if ((!event.metaKey && !event.ctrlKey) || !view.editable) {
          return false;
        }

        const key = String(event.key || '').toLowerCase();

        if (event.shiftKey && key === 'enter') {
          if (ctx.box.querySelector('[data-rich-subtask]') === null) {
            return false;
          }

          askForSubtask(ctx);

          return true;
        }

        // ⚠️ CLAIMED WHETHER OR NOT THERE IS ANYTHING TO UNDO: the browser's own stack knows nothing of this document.
        if (key === 'z' || key === 'y') {
          (key === 'y' || event.shiftKey ? redo : undo)(ctx);

          return true;
        }

        const action = actionFor(event);

        if (action === null) {
          return false;
        }

        format(ctx, action);

        return true;
      },
    },
  }),
];

export const chromeHandlers: ChromeHandlersOf = () => [];
