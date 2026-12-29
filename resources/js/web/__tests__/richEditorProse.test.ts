/**
 * H1, the notes pane, on the PROSE engine, through the real `mountEditorBox`
 * (collaborative-editing plan §7 P2): no mock of the editor or `rich/host`.
 * Seed, type, the host's commit fires once, the roster's `fill` reaches the box,
 * and the old module is never loaded.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { richLabels } from '../../ui/app/__tests__/richLabels';
import { mountNoteEditor } from '../richEditor';
import { contextOf } from '../proseEditor/mount';

let unmount: (() => void) | null = null;

beforeEach(() => {
  document.head.innerHTML = '<meta name="piju-editor" content="prose off">';
  document.body.innerHTML = '<div id="host"></div><textarea id="note-value"></textarea>';
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
});

afterEach(() => {
  unmount?.();
  unmount = null;
});

describe('mountNoteEditor on the prose engine', () => {
  it('seeds, types, commits once on blur, answers the roster fill, loads no old editor', async () => {
    const host = document.getElementById('host')!;
    const field = document.getElementById('note-value') as HTMLTextAreaElement;
    const changes = vi.fn();

    field.addEventListener('change', changes);

    unmount = mountNoteEditor(host, {
      chrome: { box: 'tasks-note-box', value: 'note-value', placeholder: 'Write', label: 'Body', bubble: true },
      labels: richLabels(),
      seededHtml: '<p>Agenda</p>',
      markdown: 'Agenda',
      boxId: 'tasks-note-box',
      valueId: 'note-value',
      peopleUrl: '/people',
      linksUrl: () => null,
    });

    // The chrome is there at once (Notes.tsx binds `input` on the box in the next effect).
    expect(document.getElementById('tasks-note-box')).not.toBeNull();

    await vi.waitFor(() => expect(document.getElementById('tasks-note-box')!.getAttribute('data-rich-engine')).toBe('prose'));

    const ctx = contextOf('tasks-note-box')!;
    const input = ctx.input;

    expect(input.textContent).toBe('Agenda');
    expect(input.getAttribute('data-rich-wired')).toBe('1');
    expect(field.value).toBe('Agenda');

    ctx.view.dispatch(ctx.view.state.tr.insertText('!', ctx.view.state.doc.content.size - 1));
    expect(field.value).toBe('Agenda!');
    expect(changes).not.toHaveBeenCalled();

    input.dispatchEvent(new Event('blur'));
    expect(changes).toHaveBeenCalledTimes(1);

    window.TasksRichEditor!.fill('tasks-note-box', '<p>Later</p>', 'Later', true);
    expect(input.textContent).toBe('Later');
    expect(field.value).toBe('Later');

    expect(Object.keys(window.TasksRichEditor!)).not.toContain('moveClaim');
  });
});

/**
 * D9: a reader who cannot write watches the room. Through the real `mountNoteEditor` and the real prose
 * box, as `Notes.tsx` mounts the read pane's `pane.viewer`: the box is never editable, and the room's
 * ticket is asked wherever collab may be granted (the server answers `ro` for a viewer).
 */
describe('mountNoteEditor for a note viewer', () => {
  const island = () => ({
    chrome: { box: 'tasks-note-box', value: 'note-value', placeholder: '', label: 'Body', bubble: true },
    labels: richLabels(),
    seededHtml: '<p>Agenda</p>',
    markdown: 'Agenda',
    boxId: 'tasks-note-box',
    valueId: 'note-value',
    editable: false,
    noteId: 5,
  });
  const asked = (): string[] => vi.mocked(fetch).mock.calls.map(([url]) => String(url));

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ status: 200, ok: true, json: () => Promise.resolve({ success: true, collab: false, reason: 'cohort' }) })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('under collab asks the note\'s ticket door, asks no one for people, and stays read-only', async () => {
    document.head.innerHTML = '<meta name="piju-editor" content="prose on">';
    unmount = mountNoteEditor(document.getElementById('host')!, island());

    await vi.waitFor(() => expect(asked()).toContain('/notes/5/collab-ticket'));
    await vi.waitFor(() => expect(contextOf('tasks-note-box')).toBeDefined());

    const ctx = contextOf('tasks-note-box')!;

    expect(asked()).toEqual(['/notes/5/collab-ticket']);
    expect(ctx.input.getAttribute('contenteditable')).toBe('false');
    expect(ctx.box.classList.contains('is-readonly')).toBe(true);
    expect(ctx.input.textContent).toBe('Agenda');
  });

  it('under collab off asks for no ticket and is the read-only box all the same', async () => {
    unmount = mountNoteEditor(document.getElementById('host')!, island());

    await vi.waitFor(() => expect(contextOf('tasks-note-box')).toBeDefined());

    const ctx = contextOf('tasks-note-box')!;

    expect(asked()).toEqual([]);
    expect(ctx.input.getAttribute('contenteditable')).toBe('false');
  });
});
