/**
 * Defect 7 (a pasted rich line inserted escaped Markdown as text) and
 * defect 16 (`3. ` lost its number). jsdom has no execCommand, so each test
 * stubs the commands the code under test issues.
 */

import { expect, it, vi } from 'vitest';

import { buildRichEditor } from '../chrome';
import { richLabels } from '../../../ui/app/__tests__/richLabels';
import { toMarkdown } from '../text';
import * as richEditor from '../editor';

function box(): HTMLElement {
  document.body.innerHTML = '';

  const built = buildRichEditor(
    { box: 'b', value: 'f', placeholder: 'p', label: 'l', mentions: false, taskLinks: false, compact: true },
    richLabels()
  );

  document.body.appendChild(built);

  const field = document.createElement('textarea');

  field.id = 'f';
  document.body.appendChild(field);
  richEditor.wire(built);

  return built.querySelector('[data-rich-input]') as HTMLElement;
}

function paste(input: HTMLElement, html: string, plain = ''): void {
  const event = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };

  event.clipboardData = { getData: (type: string) => (type === 'text/html' ? html : plain) };
  input.dispatchEvent(event);
}

const pastes: Array<[string, string]> = [
  ['<p>C:\\Users\\me</p>', 'C:\\Users\\me'],
  ['<p>1984. A year</p>', '1984. A year'],
  ['<p>+ plus</p>', '+ plus'],
  ['<span>C:\\server</span>', 'C:\\server'],
  ['<p>\\d+</p>', '\\d+']
];

pastes.forEach(([html, text]) => {
  it(`pasting ${html} inserts the text ${text}, not escaped Markdown`, () => {
    const input = box();
    const calls: Array<[string, string]> = [];

    document.execCommand = ((command: string, _ui: boolean, value: string) => {
      calls.push([command, value]);

      return true;
    }) as typeof document.execCommand;

    paste(input, html);

    expect(calls).toEqual([['insertText', text]]);
  });
});

['<del>x</del>', '<mark>x</mark>', '<ol><li>item</li></ol>'].forEach((html) => {
  it(`pasting ${html} is rendered, never inserted as literal text`, () => {
    const input = box();
    const calls: string[] = [];

    document.execCommand = ((command: string) => {
      calls.push(command);

      return true;
    }) as typeof document.execCommand;
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));

    paste(input, html);

    expect(calls).not.toContain('insertText');
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

it('pasting a line that is real Markdown after unescaping still renders it', () => {
  const input = box();
  const calls: Array<[string, string]> = [];

  document.execCommand = ((command: string, _ui: boolean, value: string) => {
    calls.push([command, value]);

    return true;
  }) as typeof document.execCommand;
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));

  paste(input, '<p><strong>bold</strong></p>');

  expect(calls).toEqual([]);
  expect(fetch).toHaveBeenCalledTimes(1);
  vi.unstubAllGlobals();
});

[
  ['3. ', 3, '3'],
  ['2024. ', 2024, '2024'],
  ['1. ', 1, null]
].forEach(([marker, , start]) => {
  it(`typing "${marker}" makes an ordered list with start=${start}`, () => run(marker as string, start as string | null, ''));
  ['above', 'below'].forEach((where) => {
    it(`typing "${marker}" next to a list (${where}) leaves that list's start alone`, () => run(marker as string, null, where));
  });
});

function run(marker: string, start: string | null, neighbour: string): void {
  {
    vi.useFakeTimers();

    const input = box();

    // The one command listRule issues: wrap the caret's block in an ol.
    document.execCommand = ((command: string) => {
      if (command !== 'insertOrderedList') {
        return true;
      }

      const selection = window.getSelection()!;
      const node = selection.anchorNode!;
      const line = (node.nodeType === 3 ? node.parentNode : node) as HTMLElement;
      const block = (line === input ? input.firstChild! : line) as Element;
      const item = document.createElement('li');
      // Like Chrome: an adjacent ol takes the new item.
      const near = [block.previousElementSibling, block.nextElementSibling].find((n) => n && n.tagName === 'OL');
      let list = document.createElement('ol');

      item.appendChild(document.createElement('br'));

      if (near) {
        list = near as HTMLOListElement;
        near === block.previousElementSibling ? list.appendChild(item) : list.insertBefore(item, list.firstChild);
        input.removeChild(block);
      } else {
        list.appendChild(item);
        input.replaceChild(list, block);
      }

      const range = document.createRange();

      range.setStart(item, 0);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);

      return true;
    }) as typeof document.execCommand;

    input.innerHTML = (neighbour === 'above' ? '<ol><li>a</li><li>b</li></ol>' : '') + '<div>' + marker + '</div>' +
      (neighbour === 'below' ? '<ol><li>a</li><li>b</li></ol>' : '');
    input.focus();

    const text = input.querySelector('div')!.firstChild as Text;
    const range = document.createRange();

    range.setStart(text, text.length);
    range.collapse(true);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);

    input.dispatchEvent(new Event('input', { bubbles: true }));
    vi.runAllTimers();
    vi.useRealTimers();

    const list = input.querySelector('ol')!;

    expect(list.getAttribute('start')).toBe(start);

    if (start) {
      expect(toMarkdown(input)).toBe(start + '.');
    }
  }
}
