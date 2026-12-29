/**
 * B1 (collaborative-editing plan §7 P1): the bar, the compact formats popover, tooltips, panel dismissal, the placeholder
 * (T1–T5, T8–T10, G3, and the placeholder P0 left to this batch).
 *
 * Reference: `rich/editor.ts` `labelButtons`, `shortcutLabel`, `showPopover`,
 * `panelsOpen`/`dismissPanels`, `syncExpanded`, `KEEPS_FOCUS`.
 *
 * ⚠️ THE PANELS ARE OTHER MODULES' (the insert and mention menus, the emoji grid,
 * the link panel and popover), AND THEY ARE PUT AWAY, AND ANNOUNCED, HERE, THROUGH
 * THEIR DOM: hidden, or built and removed. A module that closes one of them
 * hides it (or removes it) and nothing more; `aria-expanded` and
 * `tasks:rich-popout` follow from the DOM, so none of them dispatches either.
 */
import { Plugin } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';

import { askForSubtask, format } from './commands';
import type { BoxContext, ChromeHandlersOf, PluginsOf } from './types';

/** Everything in a bar whose press must not move focus out of the box (`KEEPS_FOCUS`, verbatim). */
const KEEPS_FOCUS = [
  '[data-rich-do]',
  '[data-rich-insert]',
  '[data-rich-bubble]',
  '[data-rich-plus]',
  '[data-rich-move]',
  '[data-rich-formats]',
  '[data-rich-emoji]',
  '[data-rich-attach]',
  '[data-rich-pop]',
  '[data-insert-pick]',
  '[data-emoji-pick]',
  '[data-rich-subtask]',
  // The link panel's two FIELDS are typed into, so only its buttons keep the caret.
  '[data-rich-link-apply]',
  '[data-rich-link-remove]',
  '[data-rich-link-menu]',
  '[data-rich-table]',
].join(',');

/** The panels that stand over the prose, each toggled by `hidden`, bar the mention menu (built and removed). */
const PANELS = '[data-rich-menu], [data-rich-emoji-grid], [data-rich-link], [data-rich-link-menu], [data-rich-table-menu], [data-rich-pop], [data-mention-menu]';

/** The panels `syncExpanded` counts: the formats popover is not one (it never grows past the bar). */
const LIFTING = '[data-rich-menu], [data-rich-emoji-grid], [data-rich-link], [data-rich-link-menu], [data-rich-table-menu], [data-mention-menu]';

const KEY_GLYPHS: Record<string, string> = {
  arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', enter: '↵', escape: 'Esc',
};

function onApple(): boolean {
  const navigator = (window.navigator || {}) as Navigator;

  return /Mac|iPhone|iPad|iPod/.test(String(navigator.platform || navigator.userAgent || ''));
}

/** `mod+shift+X` as the keys of THIS machine: the server cannot know which. */
export function shortcutLabel(spec: string): string {
  const parts = String(spec || '').split('+');
  const key = parts.pop();
  const apple = onApple();
  const keys = parts.map((part) => {
    if (part === 'mod') return apple ? '⌘' : 'Ctrl';
    if (part === 'shift') return apple ? '⇧' : 'Shift';
    if (part === 'alt') return apple ? '⌥' : 'Alt';

    return part;
  });

  keys.push(KEY_GLYPHS[String(key).toLowerCase()] || String(key).toUpperCase());

  return apple ? keys.join('') : keys.join('+');
}

/** T4: every bar button's tooltip, shortcut and all (not a control that opens a panel over itself). */
function labelButtons(box: Element): void {
  for (const button of Array.from(box.querySelectorAll('[data-rich-tip]'))) {
    if (button.getAttribute('aria-haspopup') === 'true') {
      continue;
    }

    const tip = button.getAttribute('data-rich-tip') || '';
    const key = button.getAttribute('data-rich-key');

    button.setAttribute('data-tip', key ? tip + ' · ' + shortcutLabel(key) : tip);
    button.setAttribute('data-tip-delay', '400');
  }
}

const shown = (el: Element | null): boolean => el !== null && !(el as HTMLElement).hidden;

/** Whether anything is standing over this box's prose. */
function panelsOpen(box: Element): boolean {
  return Array.from(box.querySelectorAll(PANELS)).some((panel) => panel.hasAttribute('data-mention-menu') || shown(panel));
}

/** The compact bar's formats popover: one panel open at a time (`showPopover`). */
function showPopover(box: Element, panel: Element | null): void {
  for (const other of Array.from(box.querySelectorAll<HTMLElement>('[data-rich-pop]'))) {
    if (other !== panel) {
      other.hidden = true;
      other.parentNode?.querySelector('[aria-haspopup]')?.setAttribute('aria-expanded', 'false');
    }
  }

  if (panel !== null) {
    (panel as HTMLElement).hidden = !(panel as HTMLElement).hidden;
    panel.parentNode?.querySelector('[aria-haspopup]')?.setAttribute('aria-expanded', (panel as HTMLElement).hidden ? 'false' : 'true');
  }
}

/**
 * T8/T9: put every panel away. Their own state goes with it — the `/` menu's
 * trigger attributes and task rows (`closeInsert`), the mention menu itself.
 *
 * @returns whether there was anything to close.
 */
export function dismissPanels(ctx: BoxContext): boolean {
  const { box } = ctx;
  const was = panelsOpen(box);

  showPopover(box, null);

  const menu = box.querySelector<HTMLElement>('[data-rich-menu]');

  if (menu !== null) {
    menu.hidden = true;

    const tasks = menu.querySelector('[data-rich-menu-tasks]');

    if (tasks !== null) {
      tasks.textContent = '';
    }
  }

  for (const name of ['slash', 'slash-query', 'link-kind', 'wiki']) {
    box.removeAttribute('data-rich-' + name);
  }

  for (const panel of Array.from(box.querySelectorAll<HTMLElement>('[data-rich-emoji-grid], [data-rich-link], [data-rich-link-menu], [data-rich-table-menu]'))) {
    panel.hidden = true;
  }

  for (const opener of Array.from(box.querySelectorAll('[data-rich-table-open]'))) {
    opener.setAttribute('aria-expanded', 'false');
  }

  box.querySelector('[data-mention-menu]')?.remove();

  return was;
}

/** `syncExpanded`: `aria-expanded` on the openers, and one `tasks:rich-popout` saying whether any panel is up. */
function syncExpanded(box: Element): void {
  const insertOpen = shown(box.querySelector('[data-rich-menu]'));
  const emojiOpen = shown(box.querySelector('[data-rich-emoji-grid]'));

  for (const opener of Array.from(box.querySelectorAll('[data-rich-insert][aria-haspopup]'))) {
    opener.setAttribute('aria-expanded', insertOpen ? 'true' : 'false');
  }

  for (const opener of Array.from(box.querySelectorAll('[data-rich-emoji][aria-haspopup]'))) {
    opener.setAttribute('aria-expanded', emojiOpen ? 'true' : 'false');
  }

  const open = insertOpen || emojiOpen || shown(box.querySelector('[data-rich-link]')) || shown(box.querySelector('[data-rich-link-menu]')) || shown(box.querySelector('[data-rich-table-menu]')) || box.querySelector('[data-mention-menu]') !== null;

  // ⚠️ THE LIFT `TaskRichBox` DOES FOR AN OPEN PANEL (every react-native-web section is its own stacking context).
  box.dispatchEvent(new CustomEvent('tasks:rich-popout', { bubbles: true, detail: { open } }));
}

/** Whether a mutation is about a panel opening or closing, not about the prose. */
function aboutPanel(record: MutationRecord, input: Element): boolean {
  if (input.contains(record.target)) {
    return false;
  }

  if (record.type === 'attributes') {
    return (record.target as Element).matches?.(LIFTING) === true;
  }

  return [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)]
    .some((node) => node.nodeType === 1 && ((node as Element).matches(LIFTING) || (node as Element).querySelector(LIFTING) !== null));
}

/** The text of an empty box's invitation: `[data-placeholder]`, which `:empty::before` never reaches on a ProseMirror root (it always holds a `<p>`). */
function placeholder(ctx: BoxContext): Plugin {
  return new Plugin({
    props: {
      decorations(state) {
        const { doc } = state;
        const text = ctx.input.getAttribute('data-placeholder');

        if (!text || doc.childCount !== 1 || doc.firstChild!.type.name !== 'paragraph' || doc.firstChild!.content.size > 0) {
          return null;
        }

        return DecorationSet.create(doc, [Decoration.widget(1, () => {
          const hint = ctx.input.ownerDocument.createElement('span');

          hint.textContent = text;
          hint.setAttribute('contenteditable', 'false');
          hint.setAttribute('data-rich-placeholder', '');
          hint.style.cssText = 'color:var(--faint);pointer-events:none;user-select:none;-webkit-user-select:none;';

          return hint;
        }, { side: 1, key: 'placeholder' })]);
      },
    },
  });
}

export const plugins: PluginsOf = (ctx) => [
  placeholder(ctx),
  new Plugin({
    props: {
      // T8: Escape puts a panel away and goes no further; with none open it is the drawer's.
      handleKeyDown(_view, event) {
        if (event.key !== 'Escape' || !dismissPanels(ctx)) {
          return false;
        }

        event.stopPropagation();

        return true;
      },
      // T9: a press in the prose puts away whatever stood over it.
      handleDOMEvents: {
        mousedown() {
          dismissPanels(ctx);

          return false;
        },
      },
    },
    // Plugin views are rebuilt when a fill swaps the state, so all of this is idempotent and taken back.
    view() {
      const doc = ctx.box.ownerDocument;
      const outside = (event: Event): void => {
        if (!ctx.box.contains(event.target as Node | null)) {
          dismissPanels(ctx);
        }
      };
      const observer = new MutationObserver((records) => {
        if (records.some((record) => aboutPanel(record, ctx.input))) {
          syncExpanded(ctx.box);
        }
      });

      labelButtons(ctx.box);
      doc.addEventListener('mousedown', outside);
      observer.observe(ctx.box, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });

      return {
        destroy() {
          doc.removeEventListener('mousedown', outside);
          observer.disconnect();
        },
      };
    },
  }),
];

export const chromeHandlers: ChromeHandlersOf = (ctx) => [
  // T5: a press on any control of the bar leaves the caret where it is.
  { selector: KEEPS_FOCUS, event: 'mousedown', run: (_control, event) => event.preventDefault() },
  // T1–T3: the format, undo/redo and mention buttons.
  { selector: '[data-rich-do]', run: (control) => format(ctx, control.getAttribute('data-rich-do') as string) },
  // G3
  { selector: '[data-rich-subtask]', run: () => askForSubtask(ctx) },
  // T2: the compact bar's formats popover.
  { selector: '[data-rich-formats]', run: () => showPopover(ctx.box, ctx.box.querySelector('[data-rich-pop]')) },
];
