/**
 * H7-H10 on the PROSE engine, through the real `RichBox` -> `mountEditorBox`
 * (collaborative-editing plan §7 P3): no mock of the editor, the dispatcher or
 * the host. `RichBox.test.tsx` runs the same host on the old engine; the engine
 * is read once per document, so each engine is its own file.
 */
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { openUrl } from '@tauri-apps/plugin-opener';
import { contextOf, pasteRenderer } from '../../../../../resources/js/web/proseEditor/mount';
import { RichBox, type RichBoxProps } from '../RichBox';
import { richBox, richValue } from './richTest';

vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(async () => {}) }));

const prose = { people: [{ id: 3, name: 'Ada' }], wiki: new Map<string, number>(), links: async () => [] };
const ID = 'desktop-1-7-test';

beforeAll(() => {
  document.head.innerHTML = '<meta name="piju-editor" content="prose off">';
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
});
afterEach(cleanup);

function box(props: Partial<RichBoxProps> & Pick<RichBoxProps, 'kind' | 'stored'>) {
  const onSave = vi.fn();
  const onDraft = vi.fn();
  const view = render(<RichBox id={ID} prose={prose} onSave={onSave} onDraft={onDraft} {...props} />);
  return { onSave, onDraft, view };
}

/** Replace what the box says, as one editor transaction (the prose twin of `typeRich`). */
function typeProse(text: string): void {
  const { view } = contextOf(`${ID}-box`)!;
  const { schema, doc, tr } = view.state;
  view.dispatch(tr.replaceWith(0, doc.content.size, schema.nodes.paragraph.create(null, text === '' ? undefined : schema.text(text))));
}

describe.each([
  ['H7 note pane', 'note', 'Note'],
  ['H9 task description', 'description', 'Description'],
  ['H10 comment', 'comment', 'Comments'],
  ['H10 comment edit', 'commentEdit', 'Edit comment'],
] as const)('%s on the prose engine', (_name, kind, label) => {
  it('mounts prose over the chrome, and saves on unmount what was typed but never blurred (C7)', async () => {
    const { onSave, view } = box({ kind, stored: 'old' });
    const input = await richBox(label);

    expect(input.closest('[data-rich]')!.getAttribute('data-rich-engine')).toBe('prose');
    typeProse('typed, never blurred');
    expect(onSave).not.toHaveBeenCalled();

    view.unmount();

    expect(onSave.mock.calls).toEqual([['typed, never blurred', 'old']]);
  });

  it('a blur commits once, and an unchanged blur sends nothing', async () => {
    const { onSave, onDraft, view } = box({ kind, stored: '*x* and **y**' });
    const input = await richBox(label);

    fireEvent.blur(input);
    expect(onSave).not.toHaveBeenCalled();
    typeProse('changed');
    expect(onDraft).toHaveBeenLastCalledWith('changed', '*x* and **y**');
    fireEvent.blur(input);
    fireEvent.blur(input);
    view.unmount();

    expect(onSave.mock.calls).toEqual([['changed', '*x* and **y**']]);
  });
});

describe('RichBox on the prose engine', () => {
  it('seeds a remount from the draft, and the draft saves against the base it started from (notes D3, O1)', async () => {
    const { onSave } = box({ kind: 'note', stored: 'moved by a pull', draft: 'half-written draft', draftBase: 'what it was edited from' });
    const input = await richBox('Note');
    expect(richValue(input)).toBe('half-written draft');

    fireEvent.blur(input);

    expect(onSave.mock.calls).toEqual([['half-written draft', 'what it was edited from']]);
  });

  it('puts a refused save back and saves it again on unmount', async () => {
    const onSave = vi.fn(async () => false);
    const { onDraft, view } = box({ kind: 'description', stored: 'old', onSave });
    const input = await richBox('Description');
    typeProse('refused once');

    fireEvent.blur(input);
    await waitFor(() => expect(onDraft).toHaveBeenLastCalledWith('refused once', 'old'));
    onSave.mockResolvedValue(true);
    view.unmount();

    expect(onSave.mock.calls).toEqual([['refused once', 'old'], ['refused once', 'old']]);
  });

  it('saves nothing when it closes before the editor has wired', () => {
    const { onSave, view } = box({ kind: 'description', stored: 'stored', draft: 'a restored draft' });

    view.unmount();

    expect(onSave).not.toHaveBeenCalled();
  });

  it('a fresher stored text reaches an unfocused clean box through the roster fill, and the handle clears it', async () => {
    const handle = { current: null as import('../RichBox').RichBoxHandle | null };
    const { view } = box({ kind: 'note', stored: 'old', handle });
    const input = await richBox('Note');

    view.rerender(<RichBox id={ID} prose={prose} kind="note" stored="newer" onSave={() => {}} handle={handle} />);
    await waitFor(() => expect(richValue(input)).toBe('newer'));
    expect(contextOf(`${ID}-box`)!.view.state.doc.textContent).toBe('newer');

    handle.current!.clear();
    expect(richValue(input)).toBe('');
    expect(contextOf(`${ID}-box`)!.view.state.doc.textContent).toBe('');
  });

  it('renders a Markdown paste itself, with this board\'s names (the module renderer, set on focusin)', async () => {
    box({ kind: 'description', stored: '' });
    const input = await richBox('Description');

    fireEvent.focusIn(input);
    await waitFor(() => expect(pasteRenderer()).not.toBeNull());

    expect(await pasteRenderer()!('**x**')).toBe('<p><strong>x</strong></p>\n');
  });

  it('names a mention id through the board\'s people, and leaves an unknown id out', async () => {
    box({ kind: 'note', stored: 'hi <@3> and <@9>' });
    await richBox('Note');
    const ctx = contextOf(`${ID}-box`)!;

    expect(await ctx.ports.names!([3, 9])).toEqual({ 3: 'Ada' });
  });

  it('draws an attachment image through the stand-in, then the cached URL, and stores the Markdown untouched', async () => {
    const image = vi.fn().mockResolvedValue('asset://localhost/cache/attachments/5-p1-image');
    const { onSave, view } = box({ kind: 'note', stored: 'see\n\n![hall](/attachments/5/preview)', prose: { ...prose, image } });
    const input = await richBox('Note');
    const img = input.querySelector('img[src^="/attachments/"]')!;

    await waitFor(() => expect(img.getAttribute('srcset')).toBe('asset://localhost/cache/attachments/5-p1-image'));
    expect(img.getAttribute('src')).toBe('/attachments/5/preview');
    view.unmount();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('a plain click on a link in the box only places the caret; ⌘-click follows it (links.tsx on the real engine)', async () => {
    box({ kind: 'note', stored: '[site](https://x.test)' });
    const input = await richBox('Note');
    const link = input.querySelector('a')!;

    expect(fireEvent.click(link)).toBe(false);
    expect(openUrl).not.toHaveBeenCalled();
    fireEvent.click(link, { metaKey: true });
    expect(vi.mocked(openUrl).mock.calls).toEqual([['https://x.test']]);
  });

  it('tells the host when the editor opens or closes a panel', async () => {
    const onPopout = vi.fn();
    box({ kind: 'description', stored: '', onPopout });
    const input = await richBox('Description');

    input.dispatchEvent(new CustomEvent('tasks:rich-popout', { bubbles: true, detail: { open: true } }));
    input.dispatchEvent(new CustomEvent('tasks:rich-popout', { bubbles: true, detail: { open: false } }));

    expect(onPopout.mock.calls).toEqual([[true], [false]]);
  });

  it('marks a note box with an upload port inline, and a description box plain', async () => {
    box({ kind: 'note', stored: '', onUpload: vi.fn() });
    expect((await richBox('Note')).closest('[data-rich]')!.getAttribute('data-rich-uploads')).toBe('inline');
    cleanup();

    box({ kind: 'description', stored: '', onUpload: vi.fn() });
    expect((await richBox('Description')).closest('[data-rich]')!.getAttribute('data-rich-uploads')).toBe('');
  });
});
