/**
 * The engine dispatcher (collaborative-editing plan §4.2): where it reads the
 * engine, that either engine's module answers `renderPastesWith` and `EMOJI`,
 * and §3.1 C9 — a failed chunk load is forgotten and the next box retries.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EMOJI } from '@piju/core/prose/emoji';
import { richLabels } from '../../ui/app/__tests__/richLabels';

type Dispatcher = typeof import('../editorBox');

async function fresh(): Promise<Dispatcher> {
  vi.resetModules();

  return import('../editorBox');
}

function meta(content: string): void {
  const tag = document.createElement('meta');

  tag.name = 'piju-editor';
  tag.content = content;
  document.head.appendChild(tag);
}

const island = {
  chrome: { box: 'box-1', value: 'field-1', placeholder: '', label: 'Body' },
  labels: richLabels(),
  seededHtml: '<p>a</p>',
  markdown: 'a',
  boxId: 'box-1',
  valueId: 'field-1',
  editable: true,
};

beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '<div id="host"></div><textarea id="field-1"></textarea>';
  window.localStorage.clear();
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
});

afterEach(() => {
  vi.doUnmock('../proseEditor/mount');
  vi.restoreAllMocks();
});

describe('which engine', () => {
  it('the layout\'s meta wins', async () => {
    meta('prose on');
    window.localStorage.setItem('piju.editor', 'rich off');

    expect((await fresh()).editorSwitches()).toEqual({ engine: 'prose', collab: 'on' });
  });

  it('the desktop\'s cached /v1/live answer, with no meta', async () => {
    window.localStorage.setItem('piju.editor', 'prose off');

    expect((await fresh()).editorSwitches()).toEqual({ engine: 'prose', collab: 'off' });
  });

  it('rich off when nothing says', async () => {
    expect((await fresh()).editorSwitches()).toEqual({ engine: 'rich', collab: 'off' });
  });
});

describe('loadEditorModule', () => {
  it('prose: the prose module, renderPastesWith and EMOJI', async () => {
    meta('prose off');

    const loaded = await (await fresh()).loadEditorModule();

    expect(loaded).toBe(await import('../proseEditor/mount'));
    expect(typeof loaded.renderPastesWith).toBe('function');
    expect(loaded.EMOJI).toEqual(EMOJI);
  });

  it('rich: the old module, the same two names', async () => {
    const loaded = await (await fresh()).loadEditorModule();

    expect(loaded).toBe(await import('../rich/editor'));
    expect(typeof loaded.renderPastesWith).toBe('function');
  });
});

describe('C9: a failed load is forgotten', () => {
  it('the first import rejects, the second mount works', async () => {
    meta('prose off');

    let calls = 0;

    vi.doMock('../proseEditor/mount', async (actual) => {
      calls += 1;

      if (calls === 1) {
        throw new Error('404: an old chunk');
      }

      return actual();
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const dispatcher = await fresh();
    const host = document.getElementById('host')!;

    dispatcher.mountEditorBox(host, island);
    await expect(dispatcher.loadEditorModule()).rejects.toThrow();
    // The chrome is drawn at once and stays (unbound), as `mountRichBox` always left it.
    expect(host.querySelector('[data-rich]')).not.toBeNull();
    expect(host.querySelector('[data-rich-engine]')).toBeNull();
    expect(console.warn).toHaveBeenCalled();

    const unmount = dispatcher.mountEditorBox(host, island);

    await vi.waitFor(() => expect(host.querySelector('[data-rich-engine="prose"]')).not.toBeNull());
    unmount();
    expect(host.innerHTML).toBe('');
  });
});

describe('the chrome it draws at once stays the box (old engine)', () => {
  it('a cold first box is bound where it stands: the old module\'s load-time sweep must not make its own mount redraw it', async () => {
    const { mountEditorBox } = await fresh();
    const host = document.getElementById('host')!;
    const unmount = mountEditorBox(host, island);
    const drawn = host.querySelector('[data-rich-input]')!;

    await vi.waitFor(() => expect(drawn.getAttribute('data-rich-wired')).toBe('1'));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(host.querySelector('[data-rich-input]')).toBe(drawn);
    expect(host.querySelector('[data-rich-adopt]')).toBeNull();
    unmount();
  });
});
