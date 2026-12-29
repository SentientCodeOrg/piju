/**
 * `mountProseBox`'s host contract (collaborative-editing plan §3.1 C1–C3, C5,
 * C7, C8), the roster (§4.2) and `renderPastesWith`, driven through the real
 * mount — no mock of the editor.
 */

import { readFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import mountSource from '../mount.ts?raw';
import viewSource from '../view.ts?raw';
import { toHtml } from '@piju/core/prose/html';
import { richLabels } from '../../../ui/app/__tests__/richLabels';
import { ROSTER, contextOf, mountProseBox, pasteRenderer, renderPastesWith } from '../mount';
import { PRECEDENCE, REMOTE_META } from '../types';
import type { ProseBoxIsland, ProseBoxPorts } from '../types';

const render = (md: string): string => toHtml(md, { mention: (id) => (id === 18 ? 'Nika Anglani' : null), unknown: 'someone', wiki: () => null, hrefs: 'server' });

let host: HTMLElement;
let field: HTMLTextAreaElement;
let unmount: (() => void) | null;
let counts: { input: number; change: number; commits: string[] };

function mount(markdown: string, extra: Partial<ProseBoxIsland> = {}, ports: ProseBoxPorts = {}): HTMLElement {
  const island: ProseBoxIsland = {
    chrome: { box: 'box-1', value: 'field-1', placeholder: 'Write', label: 'Body' },
    labels: richLabels(),
    seededHtml: render(markdown),
    markdown,
    boxId: 'box-1',
    valueId: 'field-1',
    editable: true,
    onCommit: (md) => counts.commits.push(md),
    ...extra,
  };

  unmount = mountProseBox(host, island, ports);

  const box = document.getElementById('box-1')!;

  box.addEventListener('input', () => counts.input++);
  field.addEventListener('change', () => counts.change++);

  return box.querySelector<HTMLElement>('[data-rich-input]')!;
}

function type(text: string): void {
  const ctx = contextOf('box-1')!;

  ctx.view.dispatch(ctx.view.state.tr.insertText(text, ctx.view.state.doc.content.size - 1));
}

beforeEach(() => {
  delete (window as { TasksRichEditor?: unknown }).TasksRichEditor;
  document.body.innerHTML = '<div id="host"></div><textarea id="field-1"></textarea>';
  host = document.getElementById('host')!;
  field = document.getElementById('field-1') as HTMLTextAreaElement;
  counts = { input: 0, change: 0, commits: [] };
  unmount = null;
});

afterEach(() => {
  unmount?.();
});

describe('C1: an untouched box mirrors the stored text', () => {
  it('a raw HTML block survives a click in and out', () => {
    const input = mount('<div>x</div>');

    input.dispatchEvent(new Event('blur'));

    expect(field.value).toBe('<div>x</div>');
    expect(counts.change).toBe(1);
  });

  it('*i* stays *i*, not the box\'s own _i_', () => {
    const input = mount('*i*');

    input.dispatchEvent(new Event('blur'));

    expect(field.value).toBe('*i*');
  });

  it('a typed character writes the box\'s spelling', () => {
    mount('*i*');
    type('!');

    expect(field.value).toBe('_i!_');
  });
});

describe('C2: one input per local edit, none per remote, change only at a commit', () => {
  it('counts', () => {
    const input = mount('a');

    type('b');
    type('c');
    expect(counts).toMatchObject({ input: 2, change: 0 });

    const ctx = contextOf('box-1')!;

    ctx.view.dispatch(ctx.view.state.tr.insertText('r', 1).setMeta(REMOTE_META, {}));
    expect(counts.input).toBe(2);
    expect(field.value).toBe('rabc');

    input.dispatchEvent(new Event('blur'));
    expect(counts.change).toBe(1);
    expect(counts.commits).toEqual(['rabc']);
  });

  it('a native input event never reaches the host', () => {
    const input = mount('a');

    input.dispatchEvent(new Event('input', { bubbles: true }));

    expect(counts.input).toBe(0);
  });

  it('no change in a room', () => {
    const input = mount('a');

    contextOf('box-1')!.mode = 'room';
    input.dispatchEvent(new Event('blur'));

    expect(counts.change).toBe(0);
  });
});

describe('C3: fill()', () => {
  it('with the text the box already says, writes no content and applies the rest', () => {
    mount('a');
    type('b');

    const doc = contextOf('box-1')!.view.state.doc;

    ROSTER.fill('box-1', render('ab'), 'ab', false);

    expect(contextOf('box-1')!.view.state.doc).toBe(doc);
    expect(field.value).toBe('ab');
    expect(document.getElementById('box-1')!.classList.contains('is-readonly')).toBe(true);
    expect(contextOf('box-1')!.view.editable).toBe(false);
  });

  it('with other text, replaces the content', () => {
    mount('a');
    ROSTER.fill('box-1', render('**z**'), '**z**', true);

    expect(contextOf('box-1')!.view.dom.textContent).toBe('z');
    expect(field.value).toBe('**z**');
  });

  it('never writes content into a bound box', () => {
    mount('a');
    contextOf('box-1')!.mode = 'room';
    ROSTER.fill('box-1', render('z'), 'z', true);

    expect(contextOf('box-1')!.view.dom.textContent).toBe('a');
  });
});

describe('C4: read-only', () => {
  it('the same box, not editable, marked', () => {
    const input = mount('a', { editable: false });

    expect(input.getAttribute('contenteditable')).toBe('false');
    expect(document.getElementById('box-1')!.classList.contains('is-readonly')).toBe(true);
  });
});

describe('C5, C7: host reads', () => {
  it('focus is re-dispatched on the field', () => {
    const input = mount('a');
    let focused = 0;

    field.addEventListener('focus', () => focused++);
    input.dispatchEvent(new Event('focus'));

    expect(focused).toBe(1);
  });

  it('the input is marked wired, the box prose, and keeps the chrome\'s classes', () => {
    const input = mount('a');

    expect(input.getAttribute('data-rich-wired')).toBe('1');
    expect(input.classList.contains('tasks-rich-input')).toBe(true);
    expect(input.getAttribute('aria-label')).toBe('Body');
    expect(document.getElementById('box-1')!.getAttribute('data-rich-engine')).toBe('prose');
  });
});

describe('C8: unmounting a focused box', () => {
  it('fires exactly one final change with the last keystrokes', () => {
    const input = mount('a');

    input.focus();
    expect(document.activeElement).toBe(input);
    type('b');
    unmount!();
    unmount = null;

    expect(counts.change).toBe(1);
    expect(counts.commits).toEqual(['ab']);
    expect(host.innerHTML).toBe('');
  });

  it('an unfocused box commits nothing', () => {
    mount('a');
    unmount!();
    unmount = null;

    expect(counts.change).toBe(0);
  });
});

describe('names (§4.1)', () => {
  it('a chip draws the reader\'s name from the seed; the document holds only the id', () => {
    const input = mount('hi <@18>');

    expect(input.querySelector('[data-mention-id="18"]')!.textContent).toBe('@Nika Anglani');
    expect(JSON.stringify(contextOf('box-1')!.view.state.doc.toJSON())).not.toContain('Nika');
  });

  it('an id the seed did not name asks the names port', async () => {
    const asked: number[][] = [];
    const input = mount('hi', {}, { names: async (ids) => (asked.push(ids), { 7: 'Bea' }) });

    ROSTER.fill('box-1', '<p>hi <span class="tasks-mention" data-mention-id="7" contenteditable="false">@</span></p>', 'hi <@7>', true);
    await Promise.resolve();
    await Promise.resolve();

    expect(asked).toEqual([[7]]);
    expect(input.querySelector('[data-mention-id="7"]')!.textContent).toBe('@Bea');
  });
});

describe('the roster', () => {
  it('has exactly the members a non-test caller reads', () => {
    mount('a');

    expect(Object.keys((window as unknown as { TasksRichEditor: object }).TasksRichEditor).sort()).toEqual(
      ['EMOJI', 'clearFiles', 'files', 'filesPending', 'fill', 'format', 'knowPeople', 'showLinks', 'unwire', 'wire'],
    );
    expect(() => ROSTER.wire()).toThrow(/mountProseBox/);
    expect(() => ROSTER.unwire()).toThrow(/mountProseBox/);
  });

  it('refuses to mount under a roster that is not its own', () => {
    (window as unknown as { TasksRichEditor: object }).TasksRichEditor = { fill() {} };

    expect(() => mount('a')).toThrow(/old editor/);
  });
});

describe('renderPastesWith', () => {
  it('the last caller wins', () => {
    const one = (md: string): string => md;
    const two = (md: string): string => md + '!';

    renderPastesWith(one);
    renderPastesWith(two);
    expect(pasteRenderer()).toBe(two);
    renderPastesWith(null);
    expect(pasteRenderer()).toBe(null);
  });
});

describe('§3.3 key precedence', () => {
  it('view.ts lists the modules menus > checklist > lists > tables > blocks, first', () => {
    const list = /const MODULES[^=]*= \[([^\]]*)\]/.exec(viewSource)![1].split(',').map((name) => name.trim()).filter(Boolean);

    expect(list.slice(0, PRECEDENCE.length)).toEqual([...PRECEDENCE]);
  });
});

describe('ligatures', () => {
  // jsdom draws nothing, and stubs a `.css?raw` import to '' (see TaskPanelHost.test.tsx): the sheet is read from disk. PM's rule turns them off, ours (loaded after, and
  // outranking it by an attribute) gives them back as the old editor's input has them.
  it('prose.css undoes prosemirror.css\'s ligatures rule, is imported after it, and matches the mounted input', () => {
    mount('caffè Office');

    // The variable, not the inline expression: `import.meta.url` inlined into `new URL()` resolves against jsdom's origin.
    const testModuleUrl = import.meta.url;
    const proseCss = readFileSync(new URL('../prose.css', testModuleUrl), 'utf8');

    const input = document.querySelector('#box-1 [data-rich-input]')!;

    expect(input.classList.contains('ProseMirror')).toBe(true);
    expect(input.closest('[data-rich-engine="prose"]')).not.toBeNull();
    expect(proseCss).toMatch(/\[data-rich-engine="prose"\] \.ProseMirror\s*\{[^}]*font-variant-ligatures:\s*inherit;[^}]*font-feature-settings:\s*inherit;/);
    expect(mountSource.indexOf("'prosemirror-view/style/prosemirror.css'")).toBeGreaterThan(-1);
    expect(mountSource.indexOf("'./prose.css'")).toBeGreaterThan(mountSource.indexOf("'prosemirror-view/style/prosemirror.css'"));
  });
});

describe('seeded text the renderer pads', () => {
  const MD = '```js\nconst a = 1;\nconsole.log(a);\n```\n\n- [ ] open task\n- [x] done task\n  - [ ] nested task\n\n```\na\n\n```';

  // `toHtml()` ends a code block with "\n" and puts one before a nested list: neither is text the reader wrote.
  it('a code block holds no trailing newline (PM would draw an empty last line), a checklist item no trailing space', () => {
    mount(MD);

    const ctx = contextOf('box-1')!;
    const codes: string[] = [];
    const items: string[] = [];

    ctx.view.state.doc.descendants((node) => {
      if (node.type.name === 'code_block') {
        codes.push(node.textContent);
      } else if (node.type.name === 'paragraph') {
        items.push(node.textContent);
      }
    });

    // The second block's blank last line is the writer's (`a\n\n` stored), so one newline stays there.
    expect(codes).toEqual(['const a = 1;\nconsole.log(a);', 'a\n']);
    expect(items).toEqual([' open task', ' done task', ' nested task']);
    expect(ctx.input.querySelectorAll('pre')[0].querySelector('.ProseMirror-trailingBreak')).toBeNull();
  });

  it('and the field is byte-for-byte what it was', () => {
    mount(MD);

    const ctx = contextOf('box-1')!;

    expect(field.value).toBe(MD);
    ctx.view.dispatch(ctx.view.state.tr.insertText('!', 1));
    ctx.commit();

    expect(field.value).toBe(MD.replace('const a', '!const a'));
  });
});
