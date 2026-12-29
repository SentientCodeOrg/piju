/**
 * `buildRichEditor()` — the DOM contract `web/rich/editor.ts` resolves
 * against, asserted on the real thing.
 *
 * ⚠️ WHY THIS FILE EXISTS AT ALL. The chrome used to be 512 lines of Blade
 * and NOTHING in this repo ever checked it: `editor.test.ts` beside this file
 * builds its own two-line fixture (a `div[data-rich][data-rich-value]` with
 * one `[data-rich-input]`), `TaskRichBox.test.tsx` asserts the mount call,
 * and `DrawerPermissionPayloadTest` and `MyTasksFilesAndNotesTest` both say
 * in as many words that the partial's markup is somebody else's suite to
 * prove. It was nobody's. A dropped `data-*` here produces an editor that
 * paints, formats, and saves nothing — silently, because every lookup in
 * `editor.ts` is a `querySelector` with a null guard.
 *
 * ⚠️ WHAT IT DOES NOT PROVE. It cannot see a glyph substitution being WRONG,
 * only that it is what this file says it is; the Blade is the reference and
 * the two were diffed mechanically once, by rendering the partial and
 * comparing the trees. That diff is not a test because the partial is going
 * away.
 */

import { describe, expect, it } from 'vitest';

import { buildRichEditor, type RichEditorSpec } from '../chrome';
import { richLabels } from '../../../ui/app/__tests__/richLabels';

/** The description box — the full bar, with mentions, task links and sub-tasks. */
function description(over: Partial<RichEditorSpec> = {}): HTMLElement {
  return buildRichEditor(
    {
      box: 'task-9-description-box',
      value: 'task-9-description-body',
      placeholder: 'What is this about?',
      label: 'Description',
      mentions: true,
      taskLinks: true,
      subtasks: true,
      rows: 5,
      ...over,
    },
    richLabels()
  );
}

/** The comment composer — the compact bar. */
function comment(over: Partial<RichEditorSpec> = {}): HTMLElement {
  return buildRichEditor(
    {
      box: 'task-9-comment-box',
      value: 'task-9-comment-body',
      placeholder: 'Write a comment',
      label: 'Comments',
      mentions: true,
      taskLinks: true,
      compact: true,
      rows: 5,
      ...over,
    },
    richLabels()
  );
}

/** The notes pane — the bubble, with the margin. */
function note(over: Partial<RichEditorSpec> = {}): HTMLElement {
  return buildRichEditor(
    {
      box: 'tasks-note-box',
      value: 'tasks-note-body',
      placeholder: 'Write it down',
      label: 'Note',
      bubble: true,
      mentions: true,
      taskLinks: true,
      rows: 16,
      ...over,
    },
    richLabels()
  );
}

describe('the wrapper — the single-point-of-failure chain', () => {
  it('names itself and the hidden field, and draws neither', () => {
    const box = description();

    expect(box.id).toBe('task-9-description-box');
    expect(box.hasAttribute('data-rich')).toBe(true);
    expect(box.getAttribute('data-rich-value')).toBe('task-9-description-body');
    // The field is the HOST's, every time — `TaskRichBox.tsx` and
    // `NotePane.tsx` each draw their own.
    expect(box.querySelector('textarea')).toBeNull();
  });

  it('emits the three capability attributes BARE, and omits them when off', () => {
    const on = description({ uploads: true });

    // ⚠️ `hasAttribute`, NOT a value: `data-rich-mentions="false"` reads as
    // TRUE at `editor.ts`, which is how a description box would grow the `@`
    // picker it must not have.
    expect(on.getAttribute('data-rich-mentions')).toBe('');
    expect(on.getAttribute('data-rich-tasks')).toBe('');
    expect(on.getAttribute('data-rich-uploads')).toBe('');

    const off = description({ mentions: false, taskLinks: false, uploads: false });

    expect(off.hasAttribute('data-rich-mentions')).toBe(false);
    expect(off.hasAttribute('data-rich-tasks')).toBe(false);
    expect(off.hasAttribute('data-rich-uploads')).toBe(false);
  });

  it('writes the row count as an inline custom property, and nothing at all without one', () => {
    expect(note().getAttribute('style')).toBe('--rich-rows: 16;');
    expect(description({ rows: undefined }).hasAttribute('style')).toBe(false);
    expect(description({ rows: 0 }).hasAttribute('style')).toBe(false);
  });

  it('carries the four shape classes, each only where its flag is', () => {
    expect(description().className).toBe('tasks-rich tasks-rich--reserved');
    expect(comment().className).toBe('tasks-rich tasks-rich--reserved tasks-rich--compact');
    expect(note().className).toBe('tasks-rich tasks-rich--reserved tasks-rich--bubble tasks-rich--margin');
    // ⚠️ THE MARGIN IS IGNORED WITHOUT THE BUBBLE — the partial's own
    // `$wantsBubble && ($gutter ?? true)`.
    expect(note({ gutter: false }).className).toBe('tasks-rich tasks-rich--reserved tasks-rich--bubble');
    expect(description({ gutter: true }).className).toBe('tasks-rich tasks-rich--reserved');
  });
});

describe('the contenteditable', () => {
  it('is the role, the name and the placeholder — and stays genuinely empty', () => {
    const input = description().querySelector('[data-rich-input]') as HTMLElement;

    expect(input.className).toBe('tasks-rich-input tasks-markdown');
    expect(input.getAttribute('contenteditable')).toBe('true');
    expect(input.getAttribute('role')).toBe('textbox');
    expect(input.getAttribute('aria-multiline')).toBe('true');
    expect(input.getAttribute('aria-label')).toBe('Description');
    expect(input.getAttribute('data-placeholder')).toBe('What is this about?');
    // ⚠️ `:empty::before` IS THE PLACEHOLDER. One whitespace text node and
    // the box never shows it.
    expect(input.childNodes.length).toBe(0);
  });

  it('takes a seed where one is passed, which no caller does today', () => {
    const input = description({ richHtml: '<p>Rent a glitterball.</p>' })
      .querySelector('[data-rich-input]') as HTMLElement;

    expect(input.innerHTML).toBe('<p>Rent a glitterball.</p>');
  });
});

describe('every control', () => {
  it('declares type="button" — all of them, in all three shapes', () => {
    [description(), comment(), note(), description({ uploads: true, compact: true })].forEach((box) => {
      const buttons = Array.from(box.querySelectorAll('button'));

      expect(buttons.length).toBeGreaterThan(0);
      buttons.forEach((one) => {
        // ⚠️ A `<button>` WITHOUT IT IS A SUBMIT BUTTON, and the comment
        // composer has historically lived inside a `<form>`: the failure
        // reads as "pressing Bold posts the comment".
        expect(one.getAttribute('type')).toBe('button');
      });
    });
  });

  it('never carries a tabindex, and the whole thing carries no title', () => {
    const box = description({ uploads: true });

    expect(box.querySelector('[tabindex]')).toBeNull();
    expect(box.querySelector('[title]')).toBeNull();
  });
});

describe('the formats — one list, three places', () => {
  const EXPECTED = [
    ['bold', 'fa-bold', 'Bold', 'mod+B'],
    ['italic', 'fa-italic', 'Italic', 'mod+I'],
    ['underline', 'fa-underline', 'Underline', 'mod+U'],
    ['highlight', 'fa-highlighter', 'Highlight', 'mod+shift+H'],
    ['strikeThrough', 'fa-strikethrough', 'Strikethrough', 'mod+shift+X'],
    ['insertUnorderedList', 'fa-list-ul', 'Bulleted list', 'mod+shift+8'],
    ['insertOrderedList', 'fa-list-ol', 'Numbered list', 'mod+shift+7'],
    ['checklist', 'fa-square-check', 'Checklist', 'mod+shift+9'],
    ['quote', 'fa-quote-right', 'Quote', null],
    ['code', 'fa-code', 'Code', 'mod+shift+C'],
    ['pre', 'fa-file-code', 'Code block', null],
    ['link', 'fa-link', 'Link', 'mod+K'],
  ];

  function formatsIn(within: Element): Array<Array<string | null>> {
    return Array.from(within.querySelectorAll('[data-rich-do]'))
      .filter((one) => !['undo', 'redo', 'mention'].includes(one.getAttribute('data-rich-do') ?? ''))
      .map((one) => [
        one.getAttribute('data-rich-do'),
        (one.querySelector('i') as HTMLElement).className.replace('fas ', ''),
        one.getAttribute('data-rich-tip'),
        one.getAttribute('data-rich-key'),
      ]);
  }

  it('draws the same twelve, in the same order, on the bar', () => {
    expect(formatsIn(description().querySelector('.tasks-rich-bar') as Element)).toEqual(EXPECTED);
  });

  it('draws them inside the compact bar’s A popover instead', () => {
    expect(formatsIn(comment().querySelector('[data-rich-pop]') as Element)).toEqual(EXPECTED);
  });

  it('draws them in the bubble on a note', () => {
    expect(formatsIn(note().querySelector('[data-rich-bubble]') as Element)).toEqual(EXPECTED);
  });

  it('names each one twice — the tooltip and the accessible name are the same word', () => {
    const bold = description().querySelector('[data-rich-do="bold"]') as HTMLElement;

    expect(bold.getAttribute('aria-label')).toBe('Bold');
    expect(bold.getAttribute('data-rich-tip')).toBe('Bold');
  });

  it('separates the groups with span hairlines, never divs', () => {
    const bar = description().querySelector('.tasks-rich-bar') as Element;
    const rules = Array.from(bar.querySelectorAll('.tasks-rich-divider'));

    expect(rules.length).toBe(5);
    rules.forEach((one) => expect(one.tagName).toBe('SPAN'));
  });
});

describe('the sub-task button', () => {
  it('sits at the end of the bar, past a divider, only where it is asked for', () => {
    const bar = description().querySelector('.tasks-rich-bar') as Element;
    const last = bar.lastElementChild as HTMLElement;

    expect(last.hasAttribute('data-rich-subtask')).toBe(true);
    expect((last.querySelector('i') as HTMLElement).className).toBe('fas fa-diagram-successor');
    expect(last.getAttribute('data-rich-key')).toBe('mod+shift+Enter');
    expect((last.previousElementSibling as HTMLElement).className).toBe('tasks-rich-divider');

    expect(description({ subtasks: false }).querySelector('[data-rich-subtask]')).toBeNull();
    expect(comment().querySelector('[data-rich-subtask]')).toBeNull();
  });

  it('is in the bubble too, on a note that asks for one', () => {
    const bubble = note({ subtasks: true }).querySelector('[data-rich-bubble]') as Element;

    expect(bubble.querySelector('[data-rich-subtask]')).not.toBeNull();
  });
});

describe('the bubble and the margin', () => {
  it('are drawn only for the bubble shape, and the margin only with a gutter', () => {
    expect(description().querySelector('[data-rich-bubble]')).toBeNull();
    expect(comment().querySelector('[data-rich-bubble]')).toBeNull();

    const pane = note();

    expect(pane.querySelector('[data-rich-bubble]')).not.toBeNull();
    expect(pane.querySelector('[data-rich-plus]')).not.toBeNull();
    expect(pane.querySelector('[data-rich-move]')).not.toBeNull();
    expect(pane.querySelector('[data-rich-drop]')).not.toBeNull();

    const postIt = note({ gutter: false });

    // ⚠️ THE BUBBLE SURVIVES THE MARGIN GOING. `[data-rich-bubble]` is the
    // gate for the whole note-shaped chrome, ⌘⇧↑ included — dropping the
    // margin for width must not take the capability with it.
    expect(postIt.querySelector('[data-rich-bubble]')).not.toBeNull();
    expect(postIt.querySelector('[data-rich-plus]')).toBeNull();
    expect(postIt.querySelector('[data-rich-move]')).toBeNull();
    expect(postIt.querySelector('[data-rich-drop]')).toBeNull();
  });

  it('ships all four hidden', () => {
    const pane = note();

    ['[data-rich-bubble]', '[data-rich-plus]', '[data-rich-move]', '[data-rich-drop]'].forEach((hook) => {
      expect((pane.querySelector(hook) as HTMLElement).hidden).toBe(true);
    });
  });

  it('gives the margin’s + the bar’s own insert hook, and the grip its chord', () => {
    const pane = note();
    const plus = pane.querySelector('[data-rich-plus]') as HTMLElement;
    const move = pane.querySelector('[data-rich-move]') as HTMLElement;

    expect(plus.hasAttribute('data-rich-insert')).toBe(true);
    expect(plus.getAttribute('aria-haspopup')).toBe('true');
    expect(plus.getAttribute('aria-expanded')).toBe('false');
    expect((plus.querySelector('i') as HTMLElement).className).toBe('fas fa-plus');

    expect(move.getAttribute('data-rich-key')).toBe('mod+shift+ArrowUp');
    expect((move.querySelector('i') as HTMLElement).className).toBe('fas fa-grip-vertical');

    expect((pane.querySelector('[data-rich-drop]') as HTMLElement).getAttribute('aria-hidden')).toBe('true');
  });
});

describe('the / menu', () => {
  function picks(box: HTMLElement): string[] {
    return Array.from(box.querySelectorAll('[data-insert-pick]')).map(
      (one) => one.getAttribute('data-insert-pick') as string
    );
  }

  it('offers the blocks in order, and the needs-gated rows only where they are met', () => {
    expect(picks(description())).toEqual([
      'p',
      'h1',
      'h2',
      'h3',
      'insertUnorderedList',
      'insertOrderedList',
      'checklist',
      'quote',
      'pre',
      'table',
      'hr',
      'emoji',
      'mention',
      'link',
      'link-tasks',
      'link-notes',
    ]);

    // No mentions, no task links, no uploads — the blocks alone.
    expect(picks(description({ mentions: false, taskLinks: false }))).toEqual([
      'p',
      'h1',
      'h2',
      'h3',
      'insertUnorderedList',
      'insertOrderedList',
      'checklist',
      'quote',
      'pre',
      'table',
      'hr',
      'emoji',
      'link',
    ]);

    expect(picks(description({ uploads: true }))).toContain('image');
    expect(picks(description())).not.toContain('image');
    expect(picks(description({ uploads: true }))).not.toContain('attach');

    // A1: a note's box — Image AND "Attach a file", both into the prose.
    const inline = note({ uploads: 'inline' });
    expect(inline.getAttribute('data-rich-uploads')).toBe('inline');
    expect(picks(inline)).toEqual(expect.arrayContaining(['image', 'attach']));
    expect(inline.querySelector('[data-rich-files]')).toBeNull();
  });

  it('matches the typed query against the WORD, never the key', () => {
    const rows = Array.from(description().querySelectorAll('[data-insert-pick]')).map((one) => [
      one.getAttribute('data-insert-pick'),
      one.getAttribute('data-insert-label'),
    ]);

    // ⚠️ THE FAILURE THIS CATCHES IS FILTERING, not a label: `openInsert()`
    // lowercases `data-insert-label` and asks whether the query is in it, so
    // a raw key here answers `/tab` with nothing.
    expect(rows).toContainEqual(['table', 'Table']);
    expect(rows).toContainEqual(['h1', 'Heading 1']);
    expect(rows).toContainEqual(['link', 'Embed link']);
    expect(rows).toContainEqual(['link-tasks', 'Task']);
    rows.forEach(([, label]) => expect(label).not.toMatch(/^app\./));
  });

  it('draws H1 as letters and everything else as a glyph, in a span column', () => {
    const menu = description().querySelector('[data-rich-menu]') as Element;
    const heading = menu.querySelector('[data-insert-pick="h1"]') as HTMLElement;
    const glyph = heading.firstElementChild as HTMLElement;

    expect(glyph.tagName).toBe('SPAN');
    expect(glyph.className).toBe('tasks-rich-menu-glyph');
    expect(glyph.textContent).toBe('H1');
    expect(glyph.querySelector('i')).toBeNull();

    const table = menu.querySelector('[data-insert-pick="table"]') as HTMLElement;

    expect(((table.firstElementChild as HTMLElement).querySelector('i') as HTMLElement).className)
      .toBe('fas fa-table');
    expect((table.lastElementChild as HTMLElement).textContent).toBe('Table');
  });

  it('keeps the three rules, the heading, the wiki word and the two wells, in order', () => {
    const menu = description().querySelector('[data-rich-menu]') as HTMLElement;

    expect(menu.hidden).toBe(true);
    expect(menu.getAttribute('role')).toBe('menu');
    expect(menu.getAttribute('aria-label')).toBe('Insert');
    expect(menu.getAttribute('data-rich-wiki-label')).toBe('Write');
    expect(menu.querySelectorAll('[data-rich-menu-rule]').length).toBe(3);
    expect((menu.querySelector('.tasks-rich-menu-head') as HTMLElement).textContent).toBe('Insert');

    // ⚠️ ORDER IS WHAT `[data-rich-menu-blocks]` IS FOR — it is read by
    // nothing and kept anyway, because it is what puts the blocks ahead of
    // the task rows and the empty state, both of which ARE read.
    expect(Array.from(menu.children).map((one) => one.className || one.getAttributeNames().join(' '))).toEqual([
      'tasks-rich-menu-head',
      'data-rich-menu-blocks',
      'data-rich-menu-tasks',
      'tasks-rich-menu-empty',
    ]);

    const blank = menu.querySelector('[data-rich-menu-empty]') as HTMLElement;

    expect(blank.hidden).toBe(true);
    expect(blank.textContent).toBe('Nothing matches');
    expect((menu.querySelector('[data-rich-menu-tasks]') as HTMLElement).childNodes.length).toBe(0);
  });

  it('gives each row role="menuitem" and never a tabindex', () => {
    const menu = description().querySelector('[data-rich-menu]') as Element;

    Array.from(menu.querySelectorAll('[data-insert-pick]')).forEach((one) => {
      expect(one.getAttribute('role')).toBe('menuitem');
      expect(one.className).toBe('tasks-rich-menu-item');
    });
  });
});

describe('the link panel', () => {
  it('is two real inputs and two buttons, hidden, as a group', () => {
    const panel = description().querySelector('[data-rich-link]') as HTMLElement;

    expect(panel.hidden).toBe(true);
    expect(panel.getAttribute('role')).toBe('group');
    expect(panel.getAttribute('aria-label')).toBe('Link');

    const text = panel.querySelector('[data-rich-link-text]') as HTMLInputElement;
    const url = panel.querySelector('[data-rich-link-url]') as HTMLInputElement;

    expect(text.tagName).toBe('INPUT');
    expect(text.getAttribute('type')).toBe('text');
    expect(text.getAttribute('maxlength')).toBe('500');
    expect(text.getAttribute('placeholder')).toBe('Text');
    expect(text.getAttribute('aria-label')).toBe('Text');

    expect(url.getAttribute('type')).toBe('url');
    expect(url.getAttribute('maxlength')).toBe('2000');
    expect(url.getAttribute('placeholder')).toBe('Add URL');

    const remove = panel.querySelector('[data-rich-link-remove]') as HTMLElement;
    const apply = panel.querySelector('[data-rich-link-apply]') as HTMLElement;

    expect(remove.hidden).toBe(true);
    expect(remove.textContent).toBe('Remove link');
    expect(apply.hidden).toBe(false);
    expect(apply.textContent).toBe('Apply');
    // Cancel is not a thing this panel offers; Remove is, and it is first.
    expect(remove.nextElementSibling).toBe(apply);
  });
});

describe('the link popover', () => {
  it('keeps post-it, edit, remove, go — in that order, with the post-it hidden', () => {
    const popover = description().querySelector('[data-rich-link-menu]') as HTMLElement;

    expect(popover.hidden).toBe(true);
    expect(popover.getAttribute('role')).toBe('group');

    const address = popover.firstElementChild as HTMLElement;

    expect(address.tagName).toBe('SPAN');
    expect(address.hasAttribute('data-rich-link-menu-url')).toBe(true);
    expect(address.textContent).toBe('');

    const rows = Array.from(popover.querySelectorAll('.tasks-rich-link-menu-item')).map((one) => [
      one.getAttributeNames().filter((name) => name.startsWith('data-rich-link-'))[0],
      (one.querySelector('i') as HTMLElement).className,
      (one.querySelector('span') as HTMLElement).textContent,
      (one as HTMLElement).hidden,
    ]);

    // ⚠️ POST-IT FIRST. On a link to a note it is the whole point of
    // pressing; `editor.ts` decides that from the address on every open.
    expect(rows).toEqual([
      ['data-rich-link-postit', 'fas fa-note-sticky', 'Open as post-it', true],
      ['data-rich-link-edit', 'fas fa-pen', 'Edit link', false],
      ['data-rich-link-off', 'fas fa-link-slash', 'Remove link', false],
      ['data-rich-link-go', 'fas fa-arrow-up-right-from-square', 'Open in new tab', false],
    ]);
  });
});

describe('the bar', () => {
  it('is absent from the bubble shape entirely', () => {
    expect(note().querySelector('.tasks-rich-bar')).toBeNull();
    expect(note({ gutter: false }).querySelector('.tasks-rich-bar')).toBeNull();
  });

  it('is + / undo / redo / the twelve / sub-task on a description', () => {
    const bar = description().querySelector('.tasks-rich-bar') as Element;
    const first = bar.firstElementChild as HTMLElement;

    expect(first.hasAttribute('data-rich-insert')).toBe(true);
    expect(first.getAttribute('aria-haspopup')).toBe('true');
    expect(first.getAttribute('aria-expanded')).toBe('false');

    expect((bar.querySelector('[data-rich-do="undo"] i') as HTMLElement).className).toBe('fas fa-rotate-left');
    expect((bar.querySelector('[data-rich-do="redo"] i') as HTMLElement).className).toBe('fas fa-rotate-right');
    expect(bar.querySelector('[data-rich-do="undo"]')?.getAttribute('data-rich-key')).toBe('mod+Z');
    expect(bar.querySelector('[data-rich-do="redo"]')?.getAttribute('data-rich-key')).toBe('mod+shift+Z');

    // The compact bar's own controls are not here.
    expect(bar.querySelector('[data-rich-formats]')).toBeNull();
    expect(bar.querySelector('[data-rich-emoji]')).toBeNull();
  });

  it('is + / A / emoji / @ / paperclip on a comment, with the A popover its SIBLING', () => {
    const bar = comment({ uploads: true }).querySelector('.tasks-rich-bar') as Element;

    expect(Array.from(bar.children).map((one) => one.className)).toEqual([
      'tasks-rich-button',
      'tasks-rich-pop-wrap',
      'tasks-rich-button',
      'tasks-rich-button',
      'tasks-rich-button',
    ]);

    const wrap = bar.querySelector('.tasks-rich-pop-wrap') as HTMLElement;
    const opener = wrap.firstElementChild as HTMLElement;
    const pop = wrap.lastElementChild as HTMLElement;

    // ⚠️ `showPopover()` FINDS THE OPENER WITH
    // `panel.parentNode.querySelector('[aria-haspopup]')`, so flattening this
    // wrapper stops `aria-expanded` tracking — and the wrapper is what the
    // absolutely-positioned popover hangs off.
    expect(opener.hasAttribute('data-rich-formats')).toBe(true);
    expect(opener.getAttribute('aria-haspopup')).toBe('true');
    expect((opener.querySelector('i') as HTMLElement).className).toBe('fas fa-font');
    expect(pop.hasAttribute('data-rich-pop')).toBe(true);
    expect(pop.hidden).toBe(true);
    expect(pop.getAttribute('role')).toBe('group');

    expect((bar.querySelector('[data-rich-emoji] i') as HTMLElement).className).toBe('fas fa-face-smile');
    expect((bar.querySelector('[data-rich-do="mention"] i') as HTMLElement).className).toBe('fas fa-at');
    expect((bar.querySelector('[data-rich-attach] i') as HTMLElement).className).toBe('fas fa-paperclip');
  });

  it('drops the @ and the paperclip where the box did not ask for them', () => {
    const bar = comment().querySelector('.tasks-rich-bar') as Element;

    expect(bar.querySelector('[data-rich-do="mention"]')).not.toBeNull();
    expect(bar.querySelector('[data-rich-attach]')).toBeNull();
    expect(comment({ mentions: false }).querySelector('[data-rich-do="mention"]')).toBeNull();
  });
});

describe('the file tray', () => {
  it('exists only where uploads are on — which is nowhere in the product today', () => {
    expect(description().querySelector('[data-rich-files]')).toBeNull();

    const tray = description({ uploads: true }).querySelector('[data-rich-files]') as HTMLElement;

    expect(tray.className).toBe('tasks-rich-files');
    expect(tray.hidden).toBe(true);
    expect(tray.childNodes.length).toBe(0);
  });
});

describe('element order — the tab order and the stacking order', () => {
  it('is input, bubble, plus, move, drop, menu, link, link menu, table menu, files, bar', () => {
    const full = buildRichEditor(
      {
        box: 'every-branch',
        value: 'every-branch-body',
        placeholder: 'p',
        label: 'l',
        bubble: true,
        mentions: true,
        taskLinks: true,
        uploads: true,
        subtasks: true,
        rows: 4,
      },
      richLabels()
    );

    expect(Array.from(full.children).map((one) => one.className)).toEqual([
      'tasks-rich-input tasks-markdown',
      'tasks-rich-bubble',
      'tasks-rich-plus',
      'tasks-rich-move',
      'tasks-rich-drop',
      'tasks-rich-menu',
      'tasks-rich-link',
      'tasks-rich-link-menu',
      'tasks-rich-table-tools',
      'tasks-rich-files',
    ]);

    // The bar is LAST, after every panel — and a bubble box has none.
    expect(Array.from(description().children).map((one) => one.className).pop()).toBe('tasks-rich-bar');
  });
});
