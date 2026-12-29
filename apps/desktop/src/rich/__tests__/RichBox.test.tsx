import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RichBox, type RichBoxProps } from '../RichBox';
import { richBox, richValue, typeRich } from './richTest';

const prose = { people: [], wiki: new Map<string, number>(), links: async () => [] };

function box(props: Partial<RichBoxProps> & Pick<RichBoxProps, 'kind' | 'stored'>) {
  const onSave = vi.fn();
  const onDraft = vi.fn();
  const view = render(<RichBox id="desktop-1-7-test" prose={prose} onSave={onSave} onDraft={onDraft} {...props} />);
  return { onSave, onDraft, view };
}

afterEach(cleanup);

// Acceptance 3 of phase 3, `dev-docs/2026-09-23-rich-editor-on-every-client.md`:
// the baseline rule, not "an `input` fired", decides what is saved.
describe('RichBox saves by its baseline', () => {
  it('saves a block move, which fires no input, and nothing more on unmount', async () => {
    const { onSave, view } = box({ kind: 'note', stored: 'one\n\ntwo' });
    const input = await richBox('Note');
    const first = input.querySelector('p')!.firstChild!;
    const range = document.createRange();
    range.setStart(first, 1);
    range.collapse(true);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    const typed = vi.fn();
    input.addEventListener('input', typed);

    fireEvent.keyDown(input, { key: 'ArrowDown', ctrlKey: true, shiftKey: true });
    view.unmount();

    expect(typed).not.toHaveBeenCalled();
    expect(onSave.mock.calls).toEqual([['two\n\none', 'one\n\ntwo']]);
  });

  it('saves on unmount what was typed but never committed', async () => {
    const { onSave, view } = box({ kind: 'description', stored: 'old' });
    typeRich(await richBox('Description'), 'typed, never blurred');
    expect(onSave).not.toHaveBeenCalled();

    view.unmount();

    expect(onSave.mock.calls).toEqual([['typed, never blurred', 'old']]);
  });

  it('sends nothing for an unchanged blur, even where the box would respell the text', async () => {
    const { onSave, onDraft, view } = box({ kind: 'description', stored: '*x* and **y**' });
    const input = await richBox('Description');

    fireEvent.blur(input);
    fireEvent.blur(input);
    view.unmount();

    expect(onSave).not.toHaveBeenCalled();
    expect(onDraft.mock.calls.every(([text]) => text === undefined)).toBe(true);
  });

  it('seeds a remount from the draft, and the draft saves against the stored text', async () => {
    const { onSave } = box({ kind: 'description', stored: 'stored', draft: 'half-written draft' });
    const input = await richBox('Description');
    expect(richValue(input)).toBe('half-written draft');

    fireEvent.blur(input);
    fireEvent.blur(input);

    expect(onSave.mock.calls).toEqual([['half-written draft', 'stored']]);
  });

  it('a draft whose stored text moved since saves against the base the draft started from (notes D3, O1)', async () => {
    const { onSave } = box({ kind: 'note', stored: 'moved by a pull', draft: 'half-written draft', draftBase: 'what it was edited from' });
    const input = await richBox('Note');
    expect(richValue(input)).toBe('half-written draft');

    fireEvent.blur(input);

    expect(onSave.mock.calls).toEqual([['half-written draft', 'what it was edited from']]);
  });

  it('reports each draft with the base it is edited from, to be kept beside it', async () => {
    const { onDraft } = box({ kind: 'note', stored: 'stored' });
    typeRich(await richBox('Note'), 'typed');

    expect(onDraft).toHaveBeenLastCalledWith('typed', 'stored');
  });

  it('renders a Markdown paste itself, never asking the server', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch');
    const exec = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { value: exec, configurable: true });
    box({ kind: 'description', stored: '' });
    const input = await richBox('Description');
    await new Promise(resolve => setTimeout(resolve, 0));

    fireEvent.paste(input, { clipboardData: { getData: (type: string) => (type === 'text/plain' ? '**x**' : '') } });

    expect(exec).toHaveBeenCalledWith('insertHTML', false, '<p><strong>x</strong></p>\n');
    expect(fetched).not.toHaveBeenCalled();
    fetched.mockRestore();
  });

  it('an older save of its own echoing back is not news: the box keeps the newer one', async () => {
    const onSave = vi.fn(() => new Promise<boolean>(() => {}));
    const { view } = box({ kind: 'description', stored: 'old', onSave });
    const input = await richBox('Description');
    typeRich(input, 'first');
    fireEvent.blur(input);
    typeRich(input, 'second');
    fireEvent.blur(input);
    expect(onSave.mock.calls).toEqual([['first', 'old'], ['second', 'first']]);

    // The store answers the first save while the second is still in flight.
    view.rerender(<RichBox id="desktop-1-7-test" prose={prose} kind="description" stored="first" onSave={onSave} />);
    await new Promise(resolve => setTimeout(resolve, 20));

    expect(richValue(input)).toBe('second');
    expect(input.textContent?.trim()).toBe('second');
  });

  it('puts a refused save back: dirty again, the draft restored, and saved again on unmount', async () => {
    const onSave = vi.fn(async () => false);
    const { onDraft, view } = box({ kind: 'description', stored: 'old', onSave });
    const input = await richBox('Description');
    typeRich(input, 'refused once');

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

  it('draws an attachment image through a bundled stand-in, and stores the Markdown untouched', async () => {
    const { onSave, view } = box({ kind: 'description', stored: '![hall](/attachments/5/preview)' });
    const input = await richBox('Description');
    const img = input.querySelector('img')!;

    expect(img.getAttribute('src')).toBe('/attachments/5/preview');
    expect(img.getAttribute('srcset')).toBeTruthy();
    expect(img.title).toBe('hall');
    fireEvent.blur(input);
    view.unmount();
    expect(onSave).not.toHaveBeenCalled();
  });
});

// Phase I of `dev-docs/2026-10-02-notes-bigger-items.md`: the real picture through `srcset`, never `src`.
describe('RichBox draws an attachment image for real', () => {
  it('swaps the stand-in for the cached URL, keeps `src`, and saves the same Markdown', async () => {
    const image = vi.fn().mockResolvedValue('asset://localhost/cache/attachments/5-p1-image');
    const { onSave, view } = box({ kind: 'note', stored: 'see\n\n![hall](/attachments/5/preview)', prose: { ...prose, image } });
    const input = await richBox('Note');
    const img = input.querySelector('img')!;

    await waitFor(() => expect(img.getAttribute('srcset')).toBe('asset://localhost/cache/attachments/5-p1-image'));
    expect(image).toHaveBeenCalledWith(5);
    expect(img.getAttribute('src')).toBe('/attachments/5/preview');
    input.querySelector('p')!.append(' more');
    fireEvent.input(input);
    view.unmount();
    expect(onSave.mock.calls[0][0]).toBe('see more\n\n![hall](/attachments/5/preview)');
  });

  it('keeps the stand-in when the image is refused, and goes back to it when the file fails to load', async () => {
    const { view } = box({ kind: 'description', stored: '![a](/attachments/5/preview) ![b](/attachments/6/preview)', prose: {
      ...prose, image: async (id: number) => (id === 6 ? 'asset://localhost/broken' : null),
    } });
    const input = await richBox('Description');
    const [refused, broken] = [...input.querySelectorAll('img')];
    const standIn = refused.getAttribute('srcset');

    await waitFor(() => expect(broken.getAttribute('srcset')).toBe('asset://localhost/broken'));
    expect(refused.getAttribute('srcset')).toBe(standIn);
    fireEvent.error(broken);
    expect(broken.getAttribute('srcset')).toBe(standIn);
    view.unmount();
  });
});

// The drawer raises the description's section while a panel is open, or Labels paints over the `/` menu.
it('tells the host when the editor opens or closes a panel', async () => {
  const onPopout = vi.fn();
  box({ kind: 'description', stored: '', onPopout });
  const input = await richBox('Description');

  input.dispatchEvent(new CustomEvent('tasks:rich-popout', { bubbles: true, detail: { open: true } }));
  input.dispatchEvent(new CustomEvent('tasks:rich-popout', { bubbles: true, detail: { open: false } }));

  expect(onPopout.mock.calls).toEqual([[true], [false]]);
});

// A1: a note box with an upload port takes every file into its prose.
it('marks a note box with an upload port inline, and a description box plain', async () => {
  const onUpload = vi.fn();
  box({ kind: 'note', stored: '', onUpload });
  const note = await richBox('Note');
  expect(note.closest('[data-rich]')!.getAttribute('data-rich-uploads')).toBe('inline');
  cleanup();

  box({ kind: 'description', stored: '', onUpload });
  const description = await richBox('Description');
  expect(description.closest('[data-rich]')!.getAttribute('data-rich-uploads')).toBe('');
});
