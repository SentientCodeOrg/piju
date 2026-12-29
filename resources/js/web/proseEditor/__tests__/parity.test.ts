/**
 * The P8 editor-parity review's fixes, through the real `mountProseBox()`:
 * Shift+Enter, typed spaces, a caret move read before Enter, a native undo and a
 * soft break at a link's end (collaborative-editing plan §11).
 */
import { TextSelection } from 'prosemirror-state';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { drive, type Driver } from './typing';

let box: Driver;

afterEach(() => box?.unmount());

describe('Shift+Enter is the old `insertLineBreak`', () => {
  it.each([
    ['a paragraph', 'alpha', 'alpha', 'alpha  \ntwo'],
    ['a checklist item', '- [ ] one\n- [ ] three', 'one', '- [ ] one  \n  two\n- [ ] three'],
    ['a list item', '- one\n- three', 'one', '- one  \n  two\n- three'],
    ['a quote', '> one', 'one', '> one  \n> two'],
    ['a heading (saved as a space, as Chrome did)', '# one', 'one', '# one two'],
    ['code (a newline)', '```\nconst a = 1;\n```', '1;', '```\nconst a = 1;\ntwo\n```'],
  ])('in %s: a line inside the block', (_where, markdown, at, saved) => {
    box = drive(markdown);
    box.caret(at);

    expect(box.key('Enter', { shiftKey: true }).defaultPrevented).toBe(true);

    box.type('two');

    expect(box.field.value).toBe(saved);
  });
});

describe('typed spaces are spelled as the old editor stored them', () => {
  it.each([
    ['two at a line\'s start', '  indented', 'first\n\n  indented'],
    ['four at a line\'s start (no code block)', '    four', 'first\n\n    four'],
    ['a run inside a line', 'a  b', 'first\n\na  b'],
  ])('%s', (_what, typed, saved) => {
    box = drive('first');
    box.caret('first');
    box.key('Enter');
    box.type(typed);

    expect(box.field.value).toBe(saved);
  });

  it('a typed no-break space before a letter is still a space, and code keeps plain ones', () => {
    box = drive('```\nx\n```');
    box.caret('x');
    box.type('  y');

    expect(box.field.value).toBe('```\nx  y\n```');

    box.unmount();
    box = drive('');
    box.type('10 € ok');

    expect(box.field.value).toBe('10 € ok');
  });
});

describe('a caret the browser moved is read before Enter (Chrome)', () => {
  it('splits at the DOM caret, not at the selection PM last heard of', () => {
    box = drive('onetwo');
    box.ctx.view.dom.focus();
    box.caret('two');

    const text = box.ctx.view.dom.querySelector('span[data-tight], p')!.firstChild!;

    // A native ← whose `selectionchange` has not been dispatched yet.
    getSelection()!.collapse(text, 3);
    box.key('Enter');

    expect(box.field.value).toBe('one\n\ntwo');
  });

  it('leaves the caret alone for the Enter PM makes up inside a DOM-change read (iOS, Android)', () => {
    box = drive('- one');
    box.ctx.view.dom.focus();

    const view = box.ctx.view;

    view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
    box.key('Enter');
    expect(view.state.doc.lastChild!.childCount).toBe(2);

    const flush = vi.spyOn((view as unknown as { domObserver: { flush(): void } }).domObserver, 'flush');
    // PM's `keyEvent(13, 'Enter')`: created, never dispatched, so it has no target.
    const made = Object.assign(document.createEvent('Event'), { keyCode: 13, key: 'Enter', code: 'Enter' });

    made.initEvent('keydown', true, true);
    // The browser's caret is already somewhere PM cannot place: its own new `<li>`, here the box's start.
    getSelection()!.collapse(view.dom, 0);
    view.someProp('handleKeyDown', (f) => f(view, made as unknown as KeyboardEvent));

    expect(flush).not.toHaveBeenCalled();
    expect(view.state.doc.childCount).toBe(2);
    expect(view.state.doc.firstChild!.childCount).toBe(1);
    expect(view.state.doc.lastChild!.type.name).toBe('paragraph');
  });
});

describe('a native undo goes to the box\'s own history (in a room, y-undo)', () => {
  it.each([['historyUndo', 'undo'], ['historyRedo', 'redo']] as const)('%s', (inputType, which) => {
    box = drive('alpha');

    const pair = { undo: vi.fn(() => true), redo: vi.fn(() => true) };

    box.ctx.history = pair;

    const event = new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true });

    box.ctx.view.dom.dispatchEvent(event);

    expect(pair[which]).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });
});

describe('a soft break at the end of a link is a space (137eb97c regression)', () => {
  it('[foo\\n](/url)bar keeps its words apart', () => {
    box = drive('[foo\n](/url)bar');
    box.caret('bar');
    box.type('x');

    expect(box.field.value).toBe('[foo ](/url)barx');
  });
});
