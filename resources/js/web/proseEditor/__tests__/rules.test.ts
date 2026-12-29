/**
 * B2: R1–R3, the typing rules — through the real `mountProseBox()`, typed the
 * way PM is (`typing.ts`). The box's hidden field is what a host would save.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { TextSelection, type Transaction } from 'prosemirror-state';

import { schema } from '../schema';
import { REMOTE_META } from '../types';
import { drive, type Driver } from './typing';

let box: Driver;

afterEach(() => box?.unmount());

describe('R1: the seven inline rules fire on the closing mark', () => {
  it.each([
    ['**b** ', '**b**'],
    ['*i* ', '_i_'],
    ['_u_ ', '_u_'],
    ['~~s~~ ', '~~s~~'],
    ['==h== ', '==h=='],
    ['++p++ ', '++p++'],
    ['`c` ', '`c`'],
  ])('%s becomes formatting, and the closing mark and its opener are gone', (typed, saved) => {
    box = drive('');
    box.type(typed + 'end');

    expect(box.field.value).toBe(saved + ' end');
    // The words after it are plain: the caret left the mark.
    expect(box.ctx.view.state.doc.textContent).not.toMatch(/[*_~=+`]/);
  });

  it('is two edits, as the old one was: the character, then the rule', () => {
    box = drive('');
    box.type('**hi*');
    box.counts.input = 0;
    box.type('*');

    expect(box.counts.input).toBe(2);
  });

  it('needs a space or bracket before the opener of `*x*`, and keeps it', () => {
    box = drive('');
    box.type('a *i* (==h==) end');

    expect(box.field.value).toBe('a _i_ (==h==) end');
    expect(box.ctx.view.state.doc.textContent).toBe('a i (h) end');
  });

  it('leaves `i++ then j++` and `2*3*4` alone', () => {
    box = drive('');
    box.type('i++ then j++ and 2*3*4 ');

    expect(box.field.value).toBe('i++ then j++ and 2\\*3\\*4');
  });
});

describe('R2: the block rules fire on the marker plus a space', () => {
  it.each([
    ['# ', 'T', '# T'],
    ['###### ', 'six', '###### six'],
    ['> ', 'q', '> q'],
    ['- ', 'b', '- b'],
    ['* ', 'b', '- b'],
    ['+ ', 'b', '- b'],
    ['1. ', 'n', '1. n'],
    ['1) ', 'n', '1. n'],
    ['[] ', 'todo', '- [ ] todo'],
    ['[x] ', 'done', '- [x] done'],
    ['[ ] ', 'todo', '- [ ] todo'],
  ])('%s starts a block', (marker, words, saved) => {
    box = drive('');
    box.type(marker + words);

    expect(box.field.value).toBe(saved);
  });

  it('puts a box on the item a bullet rule just made', () => {
    box = drive('');
    box.type('- [ ] a');

    expect(box.field.value).toBe('- [ ] a');
    expect(box.ctx.view.state.doc.firstChild!.firstChild!.attrs.checked).toBe(false);
  });

  it('turns a bulleted line into a numbered one', () => {
    box = drive('- a');
    box.caret('a', 'start');
    box.type('1. ');

    expect(box.field.value).toBe('1. a');
  });

  it('keeps the number typed on an ordered list it started', () => {
    box = drive('');
    box.type('3. three');

    expect(box.field.value).toBe('3. three');
  });

  it('turns the line the caret is on, not the one above', () => {
    box = drive('alpha');
    box.caret('alpha');
    box.key('Enter');
    box.type('# Title');

    expect(box.field.value).toBe('alpha\n\n# Title');
  });

  it('Enter between two plain lines keeps two paragraphs, not one run of text (R6)', () => {
    box = drive('');
    box.type('one');
    box.key('Enter');
    box.type('two');

    expect(box.field.value).toBe('one\n\ntwo');
  });

  it.each([
    ['#', ' ', 1], // in a box with nothing else in it a heading is part of the keystroke's own edit
    ['>', ' ', 1],
    ['-', ' ', 2], // a list is one edit more
    ['[]', ' ', 3], // a box on a line that was not an item, one more again
  ])('counts the old editor\'s edits: %s%s fires %i `input`', (marker, last, count) => {
    box = drive('');
    box.type(marker);
    box.counts.input = 0;
    box.type(last);

    expect(box.counts.input).toBe(count);
  });
});

describe('R2: counting edits past the first line', () => {
  it('a heading on a later line is an edit of its own', () => {
    box = drive('');
    box.type('x');
    box.key('Enter');
    box.type('#');
    box.counts.input = 0;
    box.type(' ');

    expect(box.counts.input).toBe(2);
  });
});

describe('R3: where the rules may not fire', () => {
  it('a marker past the first word is prose', () => {
    box = drive('');
    box.type('see - this and # not ');

    expect(box.field.value).toBe('see - this and # not');
  });

  it('a heading marker inside a list item is left as typed', () => {
    box = drive('');
    box.type('- item');
    box.key('Enter');
    box.type('# not');

    expect(box.field.value).toBe('- item\n- \\# not');
  });

  it('no block rule in a table cell, but an inline one still fires', () => {
    box = drive('| a | b |\n|---|---|\n| c | d |');
    box.caret('d');
    box.type('- x **y** ');

    expect(box.field.value).toContain('- x **y**');
    expect(box.ctx.view.state.doc.child(0).textContent).toContain('-');
    expect(box.field.value).not.toMatch(/^- /m);
  });

  it('a character that replaces a selection is ruled on the caret it leaves, as the old editor did', () => {
    box = drive('**hi*x');
    box.caret('x');
    box.select(box.ctx.view.state.selection.from - 1, box.ctx.view.state.selection.from);
    box.type('*');

    expect(box.field.value).toBe('**hi**');
    expect(box.ctx.view.state.doc.firstChild!.firstChild!.marks.map((mark) => mark.type.name)).toEqual(['strong']);
  });

  it('a no-break space typed after a mark is a space', () => {
    box = drive('');
    box.type('**hi**\u00a0there');

    expect(box.field.value).toBe('**hi** there');
  });

  it('a code block is not ruled', () => {
    box = drive('```\nx\n```');
    box.caret('x');
    box.type('- ');

    expect(box.field.value).toContain('- ');
    expect(box.ctx.view.state.doc.child(0).type.name).toBe('code_block');
  });
});

describe('collab: a peer\'s transaction is not normalised here (REMOTE_META)', () => {
  const remote = (tr: Transaction): Transaction => tr.setMeta(REMOTE_META, true);

  it('unbreak leaves a remote no-break space alone, and fixes a local one', () => {
    box = drive('alpha');
    const { view } = box.ctx;
    const end = view.state.doc.content.size - 1;

    const tr = view.state.tr.insertText('\u00a0b', end);

    view.dispatch(remote(tr.setSelection(TextSelection.create(tr.doc, end + 2))));
    expect(view.state.doc.textContent).toBe('alpha\u00a0b');

    view.dispatch(view.state.tr.insertText('c', view.state.doc.content.size - 1));
    expect(view.state.doc.textContent).toBe('alpha\u00a0bc');

    view.dispatch(view.state.tr.insertText('\u00a0d', view.state.doc.content.size - 1));
    expect(view.state.doc.textContent).toBe('alpha\u00a0bc d');
  });

  it('loosen leaves a remote tight root paragraph alone', () => {
    box = drive('alpha');
    const { view } = box.ctx;
    const tight = schema.nodes.paragraph.create({ tight: true });

    view.dispatch(remote(view.state.tr.insert(view.state.doc.content.size, tight)));
    expect(view.state.doc.lastChild!.attrs.tight).toBe(true);

    view.dispatch(view.state.tr.insertText('x', 1));
    expect(view.state.doc.lastChild!.attrs.tight).toBe(false);
  });
});
