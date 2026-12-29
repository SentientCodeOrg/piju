/**
 * B2: R4–R6, K7 — the list behaviour, through the real `mountProseBox()`.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { drive, type Driver } from './typing';

let box: Driver;

afterEach(() => box?.unmount());

const press = (selector: string): void => {
  box.ctx.box.querySelector<HTMLElement>(selector)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
};
const bullets = (): void => press('[data-rich-do="insertUnorderedList"]');
const numbers = (): void => press('[data-rich-do="insertOrderedList"]');

describe('R4: Enter and Backspace in a list', () => {
  it('Enter on an empty item leaves the list', () => {
    box = drive('');
    box.type('- a');
    box.key('Enter');
    box.key('Enter');
    box.type('b');

    expect(box.field.value).toBe('- a\n\nb');
  });

  it('Enter on an empty item in the middle splits the list', () => {
    box = drive('- a\n- c');
    box.caret('a');
    box.key('Enter');
    box.key('Enter');
    box.type('x');

    expect(box.field.value).toBe('- a\n\nx\n\n- c');
  });

  it('Enter on an empty nested item moves it one level out', () => {
    box = drive('- a\n  - b');
    box.caret('b');
    box.key('Enter');
    box.key('Enter');
    box.type('c');

    expect(box.field.value).toBe('- a\n  - b\n- c');
  });

  it('Enter in an ordered list opens the next number', () => {
    box = drive('1. a\n2. b');
    box.caret('b');
    box.key('Enter');
    box.type('c');

    expect(box.field.value).toBe('1. a\n2. b\n3. c');
  });

  it('Backspace at the start of a later item joins it to the one above, as Chrome did', () => {
    box = drive('- a\n- b');
    box.caret('b', 'start');
    box.key('Backspace');

    expect(box.field.value).toBe('- ab');
  });

  it('Backspace at the start of a first item under a paragraph lifts it out of the list, never joining the paragraph', () => {
    box = drive('p\n\n- a\n- b');
    box.caret('a', 'start');
    box.key('Backspace');

    expect(box.field.value).toBe('p\n\na\n\n- b');
    // The caret stays where it was: before the words, which are now a paragraph's.
    box.type('x');
    expect(box.field.value).toBe('p\n\nxa\n\n- b');
  });

  it('Backspace at the start of a checklist\'s first item lifts it out too, and the box goes with the list', () => {
    box = drive('p\n\n- a\n- b');
    box.caret('a', 'start');
    press('[data-rich-do="checklist"]');
    expect(box.field.value).toBe('p\n\n- [ ] a\n- b');
    box.caret('a', 'start');
    box.key('Backspace');

    expect(box.field.value).toBe('p\n\na\n\n- b');
  });

  it('a soft keyboard\'s delete (a beforeinput and no key) at a first item lifts it too, and one anywhere else is left to the browser', () => {
    const deleteBackward = (): InputEvent => {
      const event = new InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true, cancelable: true });

      box.ctx.view.dom.dispatchEvent(event);

      return event;
    };

    box = drive('p\n\n- a\n- b');
    box.caret('a', 'start');
    expect(deleteBackward().defaultPrevented).toBe(true);
    expect(box.field.value).toBe('p\n\na\n\n- b');

    box.unmount();
    box = drive('- a\n- b');
    box.caret('b', 'start');
    expect(deleteBackward().defaultPrevented).toBe(false);
    expect(box.field.value).toBe('- a\n- b');

    box.unmount();
    box = drive('- a\n  - b');
    box.caret('b', 'start');
    expect(deleteBackward().defaultPrevented).toBe(false);
  });

  describe('a top-level list\'s first item LIFTS, never wraps into the block above (joinBackward did), by the key and by a soft keyboard\'s delete', () => {
    const deleteBackward = (): boolean => {
      const event = new InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true, cancelable: true });

      box.ctx.view.dom.dispatchEvent(event);

      return event.defaultPrevented;
    };
    const paths = { key: () => box.key('Backspace').defaultPrevented, soft: deleteBackward };

    it.each([
      ['under a quote', '> q\n\n- a\n- b', 'a', '> q\n\na\n\n- b'],
      ['under another list', '- x\n\n1. a\n2. b', 'a', '- x\n\na\n\n1. b'],
      ['inside a quote', '> - a\n> - b', 'a', '> a\n>\n> - b'],
      ['a checklist read from Markdown, without the space after its box', 'p\n\n- [ ] a\n- b', ' a', 'p\n\na\n\n- b'],
    ])('%s', (_name, markdown, at, lifted) => {
      for (const path of ['key', 'soft'] as const) {
        box?.unmount();
        box = drive(markdown);
        box.caret(at, 'start');

        expect(paths[path](), path).toBe(true);
        expect(box.field.value, path).toBe(lifted);
      }
    });

    it('both paths agree straight after a typed `- ` made the list', () => {
      const ends = (['key', 'soft'] as const).map((path) => {
        box?.unmount();
        box = drive('p');
        box.caret('p');
        box.key('Enter');
        box.type('- ');
        expect(box.ctx.view.state.doc.lastChild!.type.name).toBe('bullet_list');
        paths[path]();

        return box.field.value;
      });

      expect(ends).toEqual(['p', 'p']);
    });

    it('a soft delete reads a caret the browser moved and has not reported yet', () => {
      box = drive('p\n\n- a\n- b');
      box.ctx.view.dom.focus();
      box.caret('b');

      const walker = document.createTreeWalker(box.ctx.view.dom, NodeFilter.SHOW_TEXT);

      while (walker.nextNode()!.nodeValue !== 'a');
      getSelection()!.collapse(walker.currentNode, 0);

      expect(deleteBackward()).toBe(true);
      expect(box.field.value).toBe('p\n\na\n\n- b');
    });

    it('a soft delete during a composition is left to the IME', () => {
      box = drive('p\n\n- a\n- b');
      box.caret('a', 'start');
      box.ctx.view.dom.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      expect(box.ctx.view.composing).toBe(true);

      expect(deleteBackward()).toBe(false);
      expect(box.field.value).toBe('p\n\n- a\n- b');
    });
  });

  it('Backspace at the start of a nested item joins the item above', () => {
    box = drive('- a\n  - b\n  - c');
    box.caret('b', 'start');
    box.key('Backspace');

    expect(box.field.value).toBe('- ab\n  - c');
  });

  it('Backspace at the very start of the document lifts the first item out of its list', () => {
    box = drive('- a\n- b');
    box.caret('a', 'start');

    expect(box.key('Backspace').defaultPrevented).toBe(true);
    expect(box.field.value).toBe('a\n\n- b');
  });

  it('Backspace inside an item is left to the base keymap', () => {
    box = drive('- ab');
    box.caret('ab');

    expect(box.key('Backspace').defaultPrevented).toBe(false);
  });
});

describe('R5: the bullet and number buttons', () => {
  it('turn plain lines into a list, and a list back into lines', () => {
    box = drive('a\n\nb');
    box.select(1, box.ctx.view.state.doc.content.size - 1);
    bullets();

    expect(box.field.value).toBe('- a\n- b');

    bullets();

    expect(box.field.value).toBe('a\n\nb');
  });

  it('a bulleted list becomes a numbered one and keeps its boxes', () => {
    box = drive('- [ ] a\n- [x] b');
    box.select(1, box.ctx.view.state.doc.content.size - 1);
    numbers();

    expect(box.field.value).toBe('1. [ ] a\n2. [x] b');
  });

  it('turning a checklist off takes the boxes with it', () => {
    box = drive('- [x] a\n- [ ] b');
    box.select(1, box.ctx.view.state.doc.content.size - 1);
    bullets();

    expect(box.field.value).toBe('a\n\nb');
  });

  it('changes one item and leaves its neighbours', () => {
    box = drive('- a\n- b\n- c');
    box.caret('b');
    numbers();

    expect(box.field.value).toBe('- a\n\n1. b\n\n- c');
  });

  it('keeps the selection on the same words', () => {
    box = drive('a\n\nb');
    box.caret('b');
    bullets();

    expect(box.ctx.view.state.selection.$from.parent.textContent).toBe('b');
  });

  it('is refused in a table cell', () => {
    box = drive('| a | b |\n|---|---|\n| c | d |');
    box.caret('d');
    bullets();

    expect(box.field.value).toBe('| a | b |\n|---|---|\n| c | d |');
  });
});

describe('R6: a list typed by hand is tight', () => {
  it('serialises with no blank lines between items', () => {
    box = drive('');
    box.type('- a');
    box.key('Enter');
    box.type('b');
    box.key('Enter');
    box.type('c');

    expect(box.field.value).toBe('- a\n- b\n- c');
  });

  it('a loose list stays loose', () => {
    box = drive('- a\n\n- b');
    box.caret('b');
    box.key('Enter');
    box.type('c');

    expect(box.field.value).toBe('- a\n\n- b\n\n- c');
  });
});

describe('K7: Tab leaves the box', () => {
  it('is not consumed, in a list or out of one', () => {
    box = drive('- a');
    box.caret('a');

    expect(box.key('Tab').defaultPrevented).toBe(false);

    box.unmount();
    box = drive('one');
    box.caret('one');

    expect(box.key('Tab').defaultPrevented).toBe(false);
  });
});
