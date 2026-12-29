/**
 * `buildNotePostIt()` — the DOM contract `web/notePostIt/index.ts` and
 * `web/rich/editor.ts` both resolve against, asserted on the real thing.
 *
 * ⚠️ WHY THIS FILE EXISTS AT ALL — `web/rich/__tests__/chrome.test.ts`'s own
 * reason. The panel used to be 229 lines of Blade, and the only tests that
 * ever read it (`SpaceNotesTest`'s six) assert five substrings of a rendered
 * string. Every lookup in the module is a `querySelector` or a `hasAttribute`
 * with a null guard, so a dropped `data-postit-*` produces a post-it that
 * draws, drags and saves nothing — silently.
 *
 * ⚠️ AND THE LABELS ARE DELIBERATELY NOT ENGLISH HERE. Six of the ten are
 * root-group keys the browser's translator cannot reach, which is why they
 * travel as props; a fixture full of English would pass just as happily
 * against a builder that had gone back to asking for them, or against one
 * that hard-coded a word. Words that could not have come from anywhere but
 * this argument are what make `title`, `aria-label`, `placeholder` and the
 * read-only sentence real assertions.
 *
 * ⚠️ WHAT IT DOES NOT PROVE. It cannot see a glyph substitution being WRONG,
 * only that it is what this file says it is; `note-postit.blade.php` was the
 * reference and the two were read side by side once, while it was still on
 * disk to read. It is deleted now, so what stands behind these assertions is
 * that reading rather than anything a run can repeat.
 */

import { describe, expect, it, vi } from 'vitest';

import { buildNotePostIt, type NotePostItLabels, type NotePostItSpec } from '../chrome';
import { richLabels } from '../../../ui/app/__tests__/richLabels';

/**
 * Ten words that are nobody's English, so an assertion on one of them can only
 * be satisfied by the prop.
 */
function labels(over: Partial<NotePostItLabels> = {}): NotePostItLabels {
  return {
    rename: 'rinomina-questa-nota',
    titlePlaceholder: 'di-cosa-parla',
    titleLabel: 'titolo-della-nota',
    open: 'apri-la-nota',
    shade: 'riduci-alla-barra',
    unshade: 'riapri-la-nota',
    close: 'chiudi-questa-nota',
    bodyPlaceholder: 'scrivi-qui',
    bodyLabel: 'corpo-della-nota',
    readOnly: 'sola-lettura',
    colourButton: 'colore-della-nota',
    colourYellow: 'giallo', colourPink: 'rosa', colourBlue: 'blu', colourGreen: 'verde', colourOrange: 'arancione', colourLilac: 'lilla',
    colourDefault: 'predefinito-giallo',
    ...over,
  };
}

function spec(over: Partial<NotePostItSpec> = {}): NotePostItSpec {
  return {
    id: 42,
    title: 'Runbook',
    body: 'Count the **float**.',
    noteHtml: '<p>Count the <strong>float</strong>.</p>',
    canWrite: true,
    openUrl: '/spaces/13-marketing-site?view=notes&note=42',
    spaceName: 'Marketing site',
    postitColour: null,
    defaultPostitColour: 'yellow',
    saveUrl: '/notes/42/update',
    richLabels: richLabels(),
    ...over,
  };
}

/**
 * ⚠️ IT IS A WAIT NOW, AND EVERY CASE BELOW AWAITS IT. `buildNotePostIt()`
 * takes `web/rich/chrome.ts` through a dynamic `import()` so that module stays
 * out of the layout entry — see its own docblock. Nothing about the DOM this
 * file asserts on changed; what changed is that the element arrives one
 * microtask later.
 *
 * @param over
 * @param words
 */
function build(over: Partial<NotePostItSpec> = {}, words: Partial<NotePostItLabels> = {}): Promise<HTMLElement> {
  return buildNotePostIt(spec(over), labels(words));
}

describe('the box itself', () => {
  it('is the [data-postit] the module finds it by, carrying the id by value', async () => {
    const box = (await build());

    expect(box.matches('[data-postit]')).toBe(true);
    expect(box.getAttribute('data-postit')).toBe('42');
    // ⚠️ AND NOTHING ELSE IN THE FRAGMENT WEARS IT. `draw()` used to pick the
    // box out of a detached holder with one `querySelector`.
    expect(box.querySelectorAll('[data-postit]')).toHaveLength(0);
  });

  it('is a group and not a dialog, and is focusable without being a tab stop', async () => {
    const box = (await build());

    // A post-it is deliberately non-modal: you carry on reading the page under
    // it, and you may have four.
    expect(box.getAttribute('role')).toBe('group');
    // What `box.focus()` needs, and what gives the Escape handler a host.
    expect(box.getAttribute('tabindex')).toBe('-1');
    expect(box.getAttribute('aria-labelledby')).toBe('tasks-postit-title-42');
    expect(box.querySelector('#tasks-postit-title-42')).not.toBeNull();
  });

  it('carries the save endpoint by value, which is what decides there is any saving', async () => {
    expect((await build()).getAttribute('data-postit-save')).toBe('/notes/42/update');
  });

  it('emits every data-postit-* hook BARE, because they are read value-blind', async () => {
    const box = (await build());

    for (const name of [
      'data-postit-bar',
      'data-postit-title',
      'data-postit-rename',
      'data-postit-state',
      'data-postit-shade',
      'data-postit-close',
      'data-postit-panel',
      'data-postit-resize',
    ]) {
      const node = box.matches('[' + name + ']') ? box : box.querySelector('[' + name + ']');

      expect(node, name + ' is not in the panel at all').not.toBeNull();
      // `data-postit-close="false"` would read as a yes to `hasAttribute`.
      expect(node?.getAttribute(name), name + ' carries a value').toBe('');
    }
  });

  it('writes neither of the two attributes the module owns', async () => {
    const box = (await build());

    expect(box.hasAttribute('data-postit-height')).toBe(false);
    expect(box.hasAttribute('data-postit-moved')).toBe(false);
  });

  it('paints yellow, this note\'s own colour and the reader\'s default the same three ways', async () => {
    const stock = await build();

    expect(stock.hasAttribute('data-postit-colour')).toBe(false);
    expect(stock.hasAttribute('data-postit-colour-raw')).toBe(false);
    expect(stock.getAttribute('data-postit-default-colour')).toBe('yellow');

    const own = await build({ postitColour: 'pink', defaultPostitColour: 'blue' });

    expect(own.getAttribute('data-postit-colour')).toBe('pink');
    expect(own.getAttribute('data-postit-colour-raw')).toBe('pink');

    const inherited = await build({ postitColour: null, defaultPostitColour: 'blue' });

    expect(inherited.getAttribute('data-postit-colour')).toBe('blue');
    expect(inherited.hasAttribute('data-postit-colour-raw')).toBe(false);
  });

  it('builds the colour picker for a writer only, checked on this note\'s own colour', async () => {
    const writable = await build({ postitColour: 'pink' });
    const toggle = writable.querySelector('[data-postit-colour-toggle]');
    const menu = writable.querySelector('[data-postit-colours]');

    expect(toggle).not.toBeNull();
    expect(menu).not.toBeNull();
    expect((menu as HTMLElement).hidden).toBe(true);

    const options = Array.from(writable.querySelectorAll('[data-postit-colour-option]'));

    expect(options).toHaveLength(7); // "use the default" plus the six names.
    expect(options.find((o) => o.getAttribute('data-value') === 'pink')?.getAttribute('aria-pressed')).toBe('true');
    expect(options.find((o) => o.getAttribute('data-value') === '')?.getAttribute('aria-pressed')).toBe('false');

    expect((await build({ canWrite: false })).querySelector('[data-postit-colour-toggle]')).toBeNull();

    // ⚠️ AND FOR A CALLER THAT SUPPLIES NO DEFAULT AT ALL — the desktop's own
    // `PostIts.ts`, whose `pickEdits()` cannot carry a pick anywhere yet. See
    // `NotePostItSpec.defaultPostitColour`'s own docblock and `drawBar`'s gate.
    const noDesktopGate = await build({ defaultPostitColour: undefined });

    expect(noDesktopGate.querySelector('[data-postit-colour-toggle]')).toBeNull();
  });

  it('declares type="button" on every button, so none of them submits', async () => {
    const box = (await build());
    const buttons = Array.from(box.querySelectorAll('button'));

    expect(buttons.length).toBeGreaterThan(0);
    expect(buttons.every((button) => button.getAttribute('type') === 'button')).toBe(true);
  });

  it('gives the grip no tab stop and nothing to read', async () => {
    const grip = (await build()).querySelector('[data-postit-resize]');

    expect(grip?.tagName).toBe('SPAN');
    expect(grip?.className).toBe('tasks-postit-size');
    expect(grip?.getAttribute('aria-hidden')).toBe('true');
    expect(grip?.hasAttribute('tabindex')).toBe(false);
  });
});

describe('the bar', () => {
  it('names the whole post-it from the heading, which carries no label of its own', async () => {
    const title = (await build()).querySelector('[data-postit-title]');

    expect(title?.textContent).toBe('Runbook');
    // A label here would BECOME the group's accessible name.
    expect(title?.hasAttribute('aria-label')).toBe(false);
  });

  it('makes the heading a control for a writer, with the word from the props', async () => {
    const title = (await build()).querySelector('[data-postit-title]');

    expect(title?.getAttribute('role')).toBe('button');
    expect(title?.getAttribute('tabindex')).toBe('0');
    expect(title?.getAttribute('title')).toBe('rinomina-questa-nota');
  });

  it('offers a viewer no rename at all, on the heading or beside it', async () => {
    const box = (await build({ canWrite: false }));
    const title = box.querySelector('[data-postit-title]');

    expect(title?.textContent).toBe('Runbook');
    expect(title?.hasAttribute('role')).toBe(false);
    expect(title?.hasAttribute('tabindex')).toBe(false);
    expect(title?.hasAttribute('title')).toBe(false);
    expect(box.querySelector('[data-postit-rename]')).toBeNull();
  });

  it('renders the rename field shut, sized, and named from the props', async () => {
    const field = (await build()).querySelector('[data-postit-rename]') as HTMLInputElement | null;

    expect(field?.tagName).toBe('INPUT');
    expect(field?.hidden).toBe(true);
    expect(field?.getAttribute('type')).toBe('text');
    expect(field?.getAttribute('maxlength')).toBe('200');
    // What `saving()` reads the moment the panel is wired.
    expect(field?.value).toBe('Runbook');
    expect(field?.getAttribute('placeholder')).toBe('di-cosa-parla');
    expect(field?.getAttribute('aria-label')).toBe('titolo-della-nota');
  });

  it('never wears data-note-title, which is the notes screen hook', async () => {
    // `notes.js` sweeps the document for it and would wire a second live-save
    // onto this heading — two writers of one name, racing.
    expect((await build()).querySelector('[data-note-title]')).toBeNull();
    expect((await build({ canWrite: false })).querySelector('[data-note-title]')).toBeNull();
  });

  it('leaves the state line in the document with nothing in it', async () => {
    const line = (await build()).querySelector('[data-postit-state]');

    // A live region announces nothing if it was not there before its text
    // changed.
    expect(line?.textContent).toBe('');
    expect(line?.getAttribute('role')).toBe('status');
    expect(line?.getAttribute('aria-live')).toBe('polite');
  });

  it('is a real anchor out to the notes screen, so ⌘-click still works', async () => {
    const out = (await build()).querySelector('a.tasks-postit-button');

    expect(out?.getAttribute('href')).toBe('/spaces/13-marketing-site?view=notes&note=42');
    expect(out?.getAttribute('title')).toBe('apri-la-nota');
    expect(out?.getAttribute('aria-label')).toBe('apri-la-nota');
    expect(out?.querySelector('i')?.className).toBe('fas fa-up-right-from-square');
  });

  it('opens unrolled, and says so on the control rather than only in the icon', async () => {
    const shade = (await build()).querySelector('[data-postit-shade]');

    expect(shade?.getAttribute('aria-expanded')).toBe('true');
    expect(shade?.getAttribute('title')).toBe('riduci-alla-barra');
    expect(shade?.getAttribute('aria-label')).toBe('riduci-alla-barra');
    expect(shade?.querySelector('i')?.className).toBe('fas fa-chevron-up');
  });

  it('draws the close button with the props word and the partial glyph', async () => {
    const close = (await build()).querySelector('[data-postit-close]');

    expect(close?.getAttribute('title')).toBe('chiudi-questa-nota');
    expect(close?.getAttribute('aria-label')).toBe('chiudi-questa-nota');
    expect(close?.querySelector('i')?.className).toBe('fas fa-xmark');
  });

  it('names the board, and omits the element entirely when there is none', async () => {
    expect((await build()).querySelector('.tasks-postit-where')?.textContent).toBe('Marketing site');
    expect((await build({ spaceName: null })).querySelector('.tasks-postit-where')).toBeNull();
  });
});

describe('the panel', () => {
  it('gives a writer the note-shaped editor and no margin', async () => {
    const rich = (await build()).querySelector('[data-rich]');

    expect(rich?.id).toBe('tasks-postit-box-42');
    expect(rich?.getAttribute('data-rich-value')).toBe('tasks-postit-body-42');
    expect(rich?.classList.contains('tasks-rich--bubble')).toBe(true);
    // 3rem of margin is a tenth of every line on a 320px post-it.
    expect(rich?.classList.contains('tasks-rich--margin')).toBe(false);
    expect(rich?.querySelector('[data-rich-bubble]')).not.toBeNull();
    expect(rich?.querySelector('.tasks-rich-bar')).toBeNull();
  });

  it('refuses the three affordances a post-it has no page behind it for', async () => {
    const rich = (await build()).querySelector('[data-rich]');

    // Bare attributes are read with `hasAttribute`, so absent is the only "no".
    expect(rich?.hasAttribute('data-rich-mentions')).toBe(false);
    expect(rich?.hasAttribute('data-rich-tasks')).toBe(false);
    expect(rich?.hasAttribute('data-rich-uploads')).toBe(false);
  });

  it('seeds the box with the renderer output and names it from the props', async () => {
    const input = (await build()).querySelector('[data-rich-input]');

    expect(input?.innerHTML).toBe('<p>Count the <strong>float</strong>.</p>');
    expect(input?.getAttribute('aria-label')).toBe('corpo-della-nota');
    expect(input?.getAttribute('data-placeholder')).toBe('scrivi-qui');
  });

  it('leaves an empty note genuinely empty, because the placeholder is :empty::before', async () => {
    expect((await build({ noteHtml: '' })).querySelector('[data-rich-input]')?.innerHTML).toBe('');
  });

  it('draws the hidden mirror field, holding the MARKDOWN and not the HTML', async () => {
    const mirror = (await build()).querySelector('#tasks-postit-body-42') as HTMLTextAreaElement | null;

    // A host that draws the box and forgets this gets an editor that formats
    // perfectly and saves nothing.
    expect(mirror?.tagName).toBe('TEXTAREA');
    expect(mirror?.hidden).toBe(true);
    expect(mirror?.value).toBe('Count the **float**.');
    expect(mirror?.closest('form')).toBeNull();

    // ⚠️ AND IT IS THE ELEMENT'S TEXT CHILD, WHICH `.value =` ALONE IS NOT.
    // The partial wrote `<textarea …>{{ $note->body }}</textarea>`; assigning
    // `.value` on a detached textarea sets the raw value and the dirty flag
    // and leaves the node childless, so the prose is in the property and
    // nowhere in the tree. `.value` reads the same either way — which is why
    // the assertion above passes over both — so this is the half that says
    // which one was written.
    expect(mirror?.defaultValue).toBe('Count the **float**.');
    expect(mirror?.textContent).toBe('Count the **float**.');
    expect(mirror?.outerHTML).toContain('Count the **float**.');
  });

  it('hands a viewer prose, the sentence from the props, and no editor', async () => {
    const box = (await build({ canWrite: false }));

    // `[data-rich]` absent is exactly what the module tests to skip fetching
    // the editor chunk.
    expect(box.querySelector('[data-rich]')).toBeNull();
    expect(box.querySelector('#tasks-postit-body-42')).toBeNull();
    expect(box.querySelector('.tasks-postit-read')?.innerHTML)
      .toBe('<p>Count the <strong>float</strong>.</p>');
    expect(box.querySelector('.tasks-postit-read')?.classList.contains('tasks-markdown')).toBe(true);

    const told = box.querySelector('p.tasks-postit-readonly');

    expect(told?.textContent).toBe('sola-lettura');
  });

  // ⚠️ THE THIRD SHAPE, AND THE ONLY WAY TO REACH IT IS TO BREAK THE IMPORT.
  // `buildNotePostIt()` takes `web/rich/chrome.ts` through a dynamic
  // `import()`, so the editor's source stays out of the layout entry that
  // evaluates on every page in the product. A deploy that lands while a page
  // is open makes that chunk 404 — and if the builder REJECTED there,
  // `show()`'s catch would `forget()` every post-it being restored, losing a
  // reader's whole desk to one bad moment on the network. So it degrades.
  it('a builder that will not load is prose, and says nothing about rights', async () => {
    vi.resetModules();
    vi.doMock('../../rich/chrome', () => { throw new Error('chunk 404'); });

    try {
      const fresh = await import('../chrome');
      const box = await fresh.buildNotePostIt(spec(), labels());

      // No editor, and — this is the half that matters — no mirror field, so
      // `saving()` answers null and nothing on the box claims it can save.
      expect(box.querySelector('[data-rich]')).toBeNull();
      expect(box.querySelector('#tasks-postit-body-42')).toBeNull();

      // The note is still perfectly readable, which is most of what a post-it
      // is for.
      expect(box.querySelector('.tasks-postit-read')?.innerHTML)
        .toBe('<p>Count the <strong>float</strong>.</p>');

      // ⚠️ AND NOT THE READ-ONLY SENTENCE. `app.note_read_only` says this
      // reader may not write the note — a sentence about RIGHTS, and a flat
      // lie about a chunk that would not load. A viewer gets it; this does
      // not.
      expect(box.querySelector('p.tasks-postit-readonly')).toBeNull();
    } finally {
      vi.doUnmock('../../rich/chrome');
      vi.resetModules();
    }
  });

  it('keeps the note id out of the ids of a second note', async () => {
    const other = (await build({ id: 7 }));

    expect(other.getAttribute('aria-labelledby')).toBe('tasks-postit-title-7');
    expect(other.querySelector('[data-rich]')?.id).toBe('tasks-postit-box-7');
    expect(other.querySelector('[data-rich]')?.getAttribute('data-rich-value'))
      .toBe('tasks-postit-body-7');
    expect(other.querySelector('#tasks-postit-body-7')).not.toBeNull();
  });
});
