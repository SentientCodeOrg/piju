/**
 * The `EditorView` and its fixed plugin list (collaborative-editing plan §4.1,
 * §4.5 "Events", §3.3 key precedence).
 *
 * ⚠️ THE ORDER BELOW IS THE KEY PRECEDENCE, and it is P0's: menus > checklist >
 * lists > tables > blocks, then every other module, then history, then the base
 * keymap (`types.ts` `PRECEDENCE`). PM asks plugins in order and the first to
 * claim a key wins. No batch reorders it; a batch fills its own module.
 *
 * ⚠️ THE EVENTS HOSTS SEE (§3.1 C2, §4.5):
 * - the field mirrors on EVERY doc change, remote ones included ("make tasks"
 *   and AI read it);
 * - `input` reaches the box once per LOCAL doc change and never for a remote
 *   one (or one marked `QUIET_META`): native `input` events are swallowed at the root and one is dispatched
 *   per transaction instead, so typing, a rule, a menu pick and a toolbar press
 *   all count the same;
 * - `change` only at {@link BoxContext.commit} moments, never in a room.
 */
import { baseKeymap } from 'prosemirror-commands';
import { history, redo as historyRedo, undo as historyUndo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import type { Node as PMNode } from 'prosemirror-model';
import { EditorState, type Plugin, type Transaction } from 'prosemirror-state';
import { EditorView, type NodeView } from 'prosemirror-view';

import * as blocks from './blocks';
import * as checklist from './checklist';
import * as commands from './commands';
import * as links from './links';
import * as lists from './lists';
import { toMarkdownOf } from './markdown';
import * as menus from './menus';
import * as paste from './paste';
import * as rules from './rules';
import * as tables from './tables';
import * as toolbar from './toolbar';
import * as uploads from './uploads';
import { emitInput, ours, QUIET_META, REMOTE_META, type BatchModule, type BoxContext } from './types';

/** Every batch module, keys first in {@link PRECEDENCE} order, then the rest. */
const MODULES: BatchModule[] = [
  menus, checklist, lists, tables, blocks,
  commands, rules, links, paste, uploads, toolbar,
];

/** A mention chip, labelled from the mounting reader's names (§4.1), never from the document. */
function mentionView(ctx: BoxContext, node: PMNode): NodeView {
  const id = String(node.attrs.id);
  const dom = ctx.input.ownerDocument.createElement('span');

  dom.className = 'tasks-mention';
  dom.setAttribute('data-mention-id', id);
  dom.setAttribute('contenteditable', 'false');
  dom.textContent = '@' + (ctx.names.get(id) ?? '');

  // N6: an id this reader cannot name reads as `mention_unknown`, never as another reader's name.
  const unknown = (): void => {
    if (!ctx.names.has(id) && ctx.ports.unknown !== undefined) {
      dom.textContent = '@' + ctx.ports.unknown;
    }
  };

  if (!ctx.names.has(id) && ctx.ports.names !== undefined && /^\d+$/.test(id)) {
    void ctx.ports.names([Number(id)]).then((found) => {
      const name = found[Number(id)];

      if (name !== undefined) {
        ctx.names.set(id, name);
        dom.textContent = '@' + name;
      } else {
        unknown();
      }
    }, unknown);
  } else {
    unknown();
  }

  return { dom, ignoreMutation: () => true };
}

/** A wiki link, its href the reader's own (harvested from `seededHtml`), unwritten when unknown. */
function wikiView(ctx: BoxContext, node: PMNode): NodeView {
  const title = String(node.attrs.title);
  const href = ctx.wikis.get(title) ?? null;
  const dom = ctx.input.ownerDocument.createElement(href === null ? 'span' : 'a');

  dom.className = href === null ? 'tasks-wiki tasks-wiki--unwritten' : 'tasks-wiki';

  if (href !== null) {
    dom.setAttribute('href', href);
  }

  dom.setAttribute('data-wiki-title', title);
  dom.textContent = title;

  return { dom, ignoreMutation: () => true };
}

/** Each box's module plugins, made once: a mode change keeps them (and their state) and swaps only the history. */
const modulePlugins = new WeakMap<BoxContext, Plugin[]>();

/**
 * The plugin list: every module's, then the mode's history (`prosemirror-history`
 * outside a room, y-prosemirror's sync, cursor and undo inside one), then the
 * base keymap.
 */
export function pluginsFor(ctx: BoxContext, mode: Plugin[] = [history()]): Plugin[] {
  if (!modulePlugins.has(ctx)) {
    modulePlugins.set(ctx, MODULES.flatMap((module) => module.plugins(ctx)));
  }

  return [...modulePlugins.get(ctx)!, ...mode, keymap(baseKeymap)];
}

/**
 * Change mode (§4.5 "Undo"): the same document, the same modules (their state
 * kept), another history. Local mode starts a fresh undo stack.
 */
export function reconfigure(ctx: BoxContext, mode: BoxContext['mode'], plugins?: Plugin[], undoPair?: BoxContext['history']): void {
  ctx.mode = mode;
  ctx.history = undoPair ?? { undo: historyUndo, redo: historyRedo };
  ctx.view.updateState(ctx.view.state.reconfigure({ plugins: pluginsFor(ctx, plugins) }));
}

/**
 * A peer's change, as y-prosemirror marks it. ⚠️ OWN UNDO ARRIVES LOOKING REMOTE
 * (`y-sync$` with `isUndoRedoOperation`, P1 review): it is a local edit and fires `input`.
 */
export function isRemote(tr: Transaction): boolean {
  const meta = tr.getMeta(REMOTE_META) as { isUndoRedoOperation?: boolean } | undefined;

  return meta !== undefined && meta.isUndoRedoOperation !== true;
}

/**
 * Mirror the box into its field: the stored text while the box still says what
 * it was filled with (the baseline, §3.1 C1), its own spelling otherwise.
 */
export function mirror(ctx: BoxContext, baseline: { spelled: string; stored: string }): void {
  if (ctx.field === null) {
    return;
  }

  const spelled = toMarkdownOf(ctx.view.state.doc, ctx.input.ownerDocument);

  ctx.field.value = spelled === baseline.spelled ? baseline.stored : spelled;
}

/**
 * Put a view on `ctx.input` and bind the events hosts read. Answers the way to
 * take the listeners back; the caller destroys the view.
 */
export function createView(
  ctx: BoxContext,
  doc: PMNode,
  baseline: () => { spelled: string; stored: string },
  editable: () => boolean,
): () => void {
  ctx.history = { undo: historyUndo, redo: historyRedo };
  ctx.view = new EditorView({ mount: ctx.input }, {
    state: EditorState.create({ doc, plugins: pluginsFor(ctx) }),
    editable,
    // ⚠️ BEFORE EVERY PLUGIN'S KEYMAP (a view's own prop is asked first): a native caret move whose `selectionchange`
    // has not been dispatched yet is read now, or Chrome's Enter right after ← split at the OLD caret and could delete
    // the words a selection held. PM's own keydown flush reads only pending mutations; this is `onSelectionChange`'s.
    //
    // ⚠️ ONLY FOR A KEY THAT WAS REALLY PRESSED (`target` set). On iOS and Android PM lets Enter happen natively, then,
    // INSIDE the flush that reads the DOM change, asks this prop with an Enter it made up and never dispatched. A flush
    // from in there read the caret out of the browser's own new `<li>`, so no keymap saw an item to leave, every one
    // declined, and PM kept the native result: Enter on an empty bullet added a bullet instead of leaving the list.
    handleKeyDown(view, event) {
      if (event.target !== null && (event.key === 'Enter' || event.key === 'Backspace' || event.key === 'Delete')) {
        (view as unknown as { domObserver: { flush(): void } }).domObserver.flush();
      }

      return false;
    },
    nodeViews: {
      mention: (node) => mentionView(ctx, node),
      wiki: (node) => wikiView(ctx, node),
    },
    dispatchTransaction(tr) {
      const view = ctx.view;

      // y-prosemirror dispatches its cursor metas from a timer, which can land after an unmount.
      if (view.isDestroyed) {
        return;
      }

      view.updateState(view.state.apply(tr));

      if (!tr.docChanged) {
        return;
      }

      mirror(ctx, baseline());

      if (!isRemote(tr) && !tr.getMeta(QUIET_META)) {
        emitInput(ctx);
      }
    },
  });

  const listeners: Array<[EventTarget, string, EventListener]> = [];
  const on = (target: EventTarget, type: string, fn: EventListener): void => {
    target.addEventListener(type, fn);
    listeners.push([target, type, fn]);
  };

  // ⚠️ AFTER `new EditorView`, so PM's own `input` handling on the same root
  // has run; this stops only the native event from reaching the host.
  on(ctx.input, 'input', (event) => {
    if (!ours.has(event)) {
      event.stopImmediatePropagation();
    }
  });
  on(ctx.input, 'blur', () => ctx.commit());
  // C5: hosts remember the value on the field's focus; the field never takes focus itself.
  on(ctx.input, 'focus', () => ctx.field?.dispatchEvent(new Event('focus', { bubbles: false })));

  const handlers = MODULES.flatMap((module) => module.chromeHandlers(ctx));

  for (const type of ['click', 'mousedown'] as const) {
    on(ctx.box, type, (event) => {
      const target = event.target as Element | null;

      for (const handler of handlers) {
        if ((handler.event ?? 'click') !== type) {
          continue;
        }

        const control = target?.closest?.(handler.selector) as HTMLElement | null;

        if (control !== null && control !== undefined && ctx.box.contains(control)) {
          handler.run(control, event);

          return;
        }
      }
    });
  }

  return () => listeners.forEach(([target, type, fn]) => target.removeEventListener(type, fn));
}
