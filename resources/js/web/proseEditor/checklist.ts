/**
 * B3 (collaborative-editing plan §7 P1): K6, X4, R5 (B3 owns the box, B2 the list
 * commands), C4's boxes.
 *
 * Reference: `rich/editor.ts` `toggleCheck` / `putCheck` / `freeChecks`, the `change`
 * listener on the input (X4) and the `beforeinput` `insertParagraph` one (K6).
 *
 * ⚠️ THE BOX IS A WIDGET DECORATION AT THE HEAD OF EACH TASK ITEM, drawn from the
 * item's `checked` attribute. The schema's `toDOM` writes it `disabled` because
 * that is the serialiser's picture; here it is a control when the view is editable
 * and a picture when it is not (C4). R5 needs nothing of its own: B2's
 * `listCommand` moves whole items, so `checked` travels with them and the box is
 * simply redrawn.
 *
 * ⚠️ ENTER: PM sees the key on a touch keyboard too (its input handling turns the
 * `insertParagraph` into an Enter), so K6 holds there without a `beforeinput`.
 * The empty item and the middle/end split are `lists.ts`'s `enter` (a new box,
 * unticked); only "before the first word" is answered here, because PM's split
 * would give the ORIGINAL item's state to the new one above (it gets none).
 */
import { keymap } from 'prosemirror-keymap';
import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, TextSelection } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';

import { DO_EVENT } from './commands';
import { listCommand } from './lists';
import { schema } from './schema';
import type { BoxContext, ChromeHandlersOf, PluginsOf } from './types';

const { list_item: item, paragraph } = schema.nodes;

/** One item's box. A change is a whole action of its own (X4): written to the doc, then committed. */
function box(ctx: BoxContext, checked: boolean, getPos: () => number | undefined): HTMLElement {
  const input = ctx.input.ownerDocument.createElement('input');

  input.type = 'checkbox';
  input.checked = checked;
  input.disabled = !(ctx.view?.editable ?? true);
  // A caret has no business inside the control.
  input.setAttribute('contenteditable', 'false');
  input.addEventListener('change', () => {
    const at = (getPos() ?? 0) - 1;
    const node = ctx.view.state.doc.nodeAt(at);

    if (node?.type === item) {
      ctx.view.dispatch(ctx.view.state.tr.setNodeMarkup(at, undefined, { ...node.attrs, checked: input.checked }));
      ctx.commit();
    }
  });

  return input;
}

/**
 * K6 at the start: Enter before the first word of a non-empty task item opens an
 * item ABOVE and leaves the caret on the words. ⚠️ A PLAIN ONE, NO BOX: the old
 * editor's browser split the item and the box stayed on the words, so the line
 * above saved as `- ` (text.ts writes an empty task item as nothing — it vanished).
 */
const enterAtStart = keymap({
  Enter(state, dispatch) {
    const { $from, empty } = state.selection;
    const d = $from.depth - 1;

    if (!empty || d < 1 || $from.parentOffset !== 0 || $from.parent.content.size === 0 || $from.index(d) !== 0) {
      return false;
    }

    const li = $from.node(d);

    if (li.type !== item || li.attrs.checked === null) {
      return false;
    }

    dispatch?.(state.tr.insert($from.before(d), item.create({ checked: null }, paragraph.create({ tight: $from.parent.attrs.tight }))).scrollIntoView());

    return true;
  },
});

/** `itemsInSelection`: the task-able items the selection touches (the caret's own item when collapsed). */
function itemsAt(ctx: BoxContext): Array<{ node: PMNode; pos: number }> {
  const { doc, selection } = ctx.view.state;
  const found: Array<{ node: PMNode; pos: number }> = [];

  if (selection.empty) {
    for (let d = selection.$from.depth; d > 0 && found.length === 0; d--) {
      if (selection.$from.node(d).type === item) {
        found.push({ node: selection.$from.node(d), pos: selection.$from.before(d) });
      }
    }
  } else {
    doc.nodesBetween(selection.from, selection.to, (node, pos) => {
      if (node.type === item) {
        found.push({ node, pos });
      }
    });
  }

  return found;
}

/**
 * The checklist button (`toggleCheck`): the whole selection moves ONE way, decided
 * once — if any line lacks a box the press finishes the run, only a run that
 * all has one takes them off. A line that is no list yet becomes a bullet first.
 */
function toggleChecklist(ctx: BoxContext): void {
  let items = itemsAt(ctx);

  if (items.length === 0) {
    listCommand('bullet')(ctx.view.state, ctx.view.dispatch);
    items = itemsAt(ctx);
  }

  const adding = items.some(({ node }) => node.attrs.checked === null);
  const tr = ctx.view.state.tr;

  for (const { node, pos } of items) {
    if (adding === (node.attrs.checked === null)) {
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, checked: adding ? false : null });
    }
  }

  // ⚠️ THE CARET ENDS AT THE HEAD OF THE ITEM (`toggleCheck`'s own note): the next word typed goes before the line's words.
  if (tr.docChanged) {
    const { selection } = ctx.view.state;

    if (selection.empty && items.length === 1) {
      tr.setSelection(TextSelection.create(tr.doc, selection.$from.start()));
    }

    ctx.view.dispatch(tr);
  }

  ctx.view.focus();
}

export const plugins: PluginsOf = (ctx) => [
  enterAtStart,
  new Plugin({
    view() {
      const on = (event: Event): void => {
        if ((event as CustomEvent).detail?.action === 'checklist') {
          toggleChecklist(ctx);
        }
      };

      ctx.box.addEventListener(DO_EVENT, on);

      return { destroy: () => ctx.box.removeEventListener(DO_EVENT, on) };
    },
  }),
  new Plugin({
    props: {
      decorations(state) {
        const found: Decoration[] = [];

        state.doc.descendants((node, pos) => {
          if (node.type === item && node.attrs.checked !== null) {
            const checked: boolean = node.attrs.checked;

            // `key`: a redraw reuses the DOM while neither the state nor the mode changed.
            found.push(Decoration.widget(pos + 1, (_view, getPos) => box(ctx, checked, getPos), {
              side: -1,
              key: `check-${checked}-${ctx.view?.editable ?? true}`,
              stopEvent: () => true,
              ignoreSelection: true,
            }));
          }
        });

        return DecorationSet.create(state.doc, found);
      },
    },
  }),
];

export const chromeHandlers: ChromeHandlersOf = () => [];
