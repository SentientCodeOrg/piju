/**
 * H2 (description), H3 (comment composer), H4 (comment edit) and H5 (note
 * templates, which ride on the same island) on the PROSE engine, through the
 * real `mountTaskRichBox` -> `mountEditorBox` (collaborative-editing plan §7
 * P2): no mock of the editor. Seed, type, `onCommit` fires once with the
 * typed text, the roster's `fill` reaches the box.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { richLabels } from '../../../../ui/app/__tests__/richLabels';
import { contextOf } from '../../../proseEditor/mount';
import { mountTaskRichBox } from '../taskRichEditor';

let unmount: (() => void) | null = null;

beforeEach(() => {
  document.head.innerHTML = '<meta name="piju-editor" content="prose off">';
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
});

afterEach(() => {
  unmount?.();
  unmount = null;
});

describe.each([
  ['H2 description', { mentions: true, taskLinks: true, subtasks: true, rows: 5 }],
  ['H3 comment composer', { mentions: true, taskLinks: true, compact: true, rows: 3 }],
  ['H4 comment edit / H5 template', { compact: true, rows: 8 }],
])('%s on the prose engine', (_name, extra) => {
  it('seeds, types, commits once, answers the roster fill', async () => {
    document.body.innerHTML = '<div id="host"></div><textarea id="v-1"></textarea>';

    const onCommit = vi.fn();
    const onInput = vi.fn();

    unmount = mountTaskRichBox(document.getElementById('host')!, {
      chrome: { box: 'b-1', value: 'v-1', placeholder: 'Write', label: 'Body', ...extra },
      labels: richLabels(),
      seededHtml: '<p>Seed</p>',
      markdown: 'Seed',
      boxId: 'b-1',
      valueId: 'v-1',
      editable: true,
      onCommit,
      onInput,
    });

    await vi.waitFor(() => expect(document.getElementById('b-1')!.getAttribute('data-rich-engine')).toBe('prose'));

    const ctx = contextOf('b-1')!;

    expect(ctx.input.textContent).toBe('Seed');

    ctx.view.dispatch(ctx.view.state.tr.insertText(' more', ctx.view.state.doc.content.size - 1));
    expect(onInput).toHaveBeenLastCalledWith('Seed more');
    expect(onCommit).not.toHaveBeenCalled();

    ctx.input.dispatchEvent(new Event('blur'));
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith('Seed more');

    // The composer's reset after a post: `fill(box, '', '', true)`.
    window.TasksRichEditor!.fill('b-1', '', '', true);
    expect((document.getElementById('v-1') as HTMLTextAreaElement).value).toBe('');
    expect(ctx.view.state.doc.textContent).toBe('');
  });
});
