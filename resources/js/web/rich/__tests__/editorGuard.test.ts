/**
 * The old editor leaves a prose box alone (collaborative-editing plan §4.3):
 * its load-time sweep does not wire one, and its document-level click handler
 * does not `format()` one. One box of each kind on one document.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { buildRichEditor } from '../chrome';
import { richLabels } from '../../../ui/app/__tests__/richLabels';

function draw(id: string, prose: boolean): HTMLElement {
  const box = buildRichEditor({ box: id, value: id + '-field', placeholder: '', label: id }, richLabels());

  if (prose) {
    box.setAttribute('data-rich-engine', 'prose');
  }

  document.body.appendChild(box);

  return box.querySelector<HTMLElement>('[data-rich-input]')!;
}

let rich: HTMLElement;
let prose: HTMLElement;

beforeEach(async () => {
  vi.resetModules();
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
  document.body.innerHTML = '';
  rich = draw('rich-box', false);
  prose = draw('prose-box', true);
  (document as unknown as { execCommand: () => boolean }).execCommand = vi.fn(() => true);
  await import('../editor');
});

describe('a prose box beside a rich one', () => {
  it('the sweep wires only the rich box', () => {
    expect(rich.getAttribute('data-rich-wired')).toBe('1');
    expect(prose.hasAttribute('data-rich-wired')).toBe(false);
  });

  it('a toolbar press formats only the rich box', () => {
    const press = (input: HTMLElement): void => {
      input.closest('[data-rich]')!.querySelector<HTMLElement>('[data-rich-do="bold"]')!.click();
    };

    press(prose);
    expect(document.activeElement).not.toBe(prose);

    press(rich);
    expect(document.activeElement).toBe(rich);
  });
});
