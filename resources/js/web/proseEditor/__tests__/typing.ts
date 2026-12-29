/**
 * B2's shared driver: a real `mountProseBox()` box, typed into the way PM is —
 * `handleTextInput` first, the plain insert when no plugin takes the character —
 * and keys as real `keydown` events on the view's root.
 */
import { toHtml } from '@piju/core/prose/html';
import { TextSelection } from 'prosemirror-state';
import { richLabels } from '../../../ui/app/__tests__/richLabels';
import { contextOf, mountProseBox } from '../mount';
import type { BoxContext } from '../types';

// jsdom draws no layout: `scrollIntoView` asks a Range for rects.
Range.prototype.getClientRects ??= (() => []) as unknown as Range['getClientRects'];
Range.prototype.getBoundingClientRect ??= (() => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 })) as unknown as Range['getBoundingClientRect'];

export interface Driver {
  ctx: BoxContext;
  field: HTMLTextAreaElement;
  counts: { input: number; change: number };
  type(text: string): void;
  key(key: string, init?: KeyboardEventInit): KeyboardEvent;
  /** Put the caret at the end of the Nth textblock holding `text`'s first match (or its start). */
  caret(text: string, at?: 'start' | 'end'): void;
  select(from: number, to: number): void;
  unmount(): void;
}

export function drive(markdown: string, chrome: { bubble?: boolean } = {}): Driver {
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
  document.body.innerHTML = '<div id="host"></div><textarea id="field-1"></textarea>';

  const field = document.getElementById('field-1') as HTMLTextAreaElement;
  const counts = { input: 0, change: 0 };
  const html = toHtml(markdown, { mention: () => null, unknown: 'someone', wiki: () => null, hrefs: 'server' });
  const unmount = mountProseBox(document.getElementById('host')!, {
    chrome: { box: 'box-1', value: 'field-1', placeholder: 'Write', label: 'Body', ...chrome },
    labels: richLabels(),
    seededHtml: html,
    markdown,
    boxId: 'box-1',
    valueId: 'field-1',
    editable: true,
  });

  document.getElementById('box-1')!.addEventListener('input', () => counts.input++);
  field.addEventListener('change', () => counts.change++);

  const ctx = contextOf('box-1')!;
  const { view } = ctx;
  const select = (from: number, to = from): void => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));

  return {
    ctx,
    field,
    counts,
    select,
    caret(text, at = 'end') {
      let found = -1;

      view.state.doc.descendants((node, pos) => {
        if (found < 0 && node.isText && node.text!.includes(text)) {
          found = pos + node.text!.indexOf(text) + (at === 'end' ? text.length : 0);
        }
      });

      if (found < 0) {
        throw new Error('No text ' + text);
      }

      select(found);
    },
    type(text) {
      for (const char of text) {
        const { from, to } = view.state.selection;

        if (!view.someProp('handleTextInput', (f) => f(view, from, to, char, () => view.state.tr.insertText(char, from, to)))) {
          view.dispatch(view.state.tr.insertText(char, from, to));
        }
      }
    },
    key(key, init = {}) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });

      view.dom.dispatchEvent(event);

      return event;
    },
    unmount,
  };
}
