/**
 * H12, the native Format menu, on the PROSE engine (collaborative-editing plan
 * §7 P3): `formatFocused` reaches the real roster `format` of a real prose box.
 * `formatMenu.test.ts` pins the routing against a stub roster.
 */
import { expect, it } from 'vitest';
import { mountEditorBox } from '../../../../../resources/js/web/editorBox';
import { contextOf } from '../../../../../resources/js/web/proseEditor/mount';
import { richLabels } from '../../../../../resources/js/ui/app/__tests__/richLabels';
import { formatFocused } from '../formatMenu';

// jsdom has no layout: ProseMirror scrolls the caret into view.
const rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) };
Range.prototype.getClientRects = () => [rect] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => rect as DOMRect;

it('the menu turns the focused prose box\'s paragraph into a heading, and leaves a button it does not offer', async () => {
  document.head.innerHTML = '<meta name="piju-editor" content="prose off">';
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
  document.body.innerHTML = '<div id="host"></div><textarea id="v"></textarea>';
  const unmount = mountEditorBox(document.getElementById('host')!, {
    chrome: { box: 'b', value: 'v', placeholder: 'Write', label: 'Body', rows: 5 }, labels: richLabels(),
    seededHtml: '<p>Title</p>', markdown: 'Title', boxId: 'b', valueId: 'v', editable: true,
  });
  await expect.poll(() => contextOf('b') !== undefined).toBe(true);
  const ctx = contextOf('b')!;
  ctx.input.focus();

  formatFocused('h2');

  expect(ctx.view.state.doc.firstChild!.type.name).toBe('heading');
  expect((document.getElementById('v') as HTMLTextAreaElement).value).toBe('## Title');

  formatFocused('notAButton');
  expect(ctx.view.state.doc.firstChild!.type.name).toBe('heading');
  unmount();
});
