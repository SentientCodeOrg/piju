/**
 * B3: K6, X4, R5, C4's boxes, and the checklist button — through the real `mountProseBox()`.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { drive, type Driver } from './typing';

let box: Driver;

afterEach(() => box?.unmount());

const boxes = (): HTMLInputElement[] => Array.from(box.ctx.input.querySelectorAll<HTMLInputElement>('li > input[type="checkbox"]'));
const press = (selector: string): void => {
  box.ctx.box.querySelector<HTMLElement>(selector)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
};
const all = (): void => box.select(1, box.ctx.view.state.doc.content.size - 1);

describe('K6: Enter in a checklist item', () => {
  it('at the end opens an unticked checklist item below', () => {
    box = drive('- [x] one');
    box.caret('one');
    box.key('Enter');
    box.type('two');

    expect(box.field.value).toBe('- [x] one\n- [ ] two');
  });

  it('in the middle splits the words, the new half unticked', () => {
    box = drive('- [x] onetwo');
    box.caret('one');
    box.key('Enter');

    expect(box.field.value).toBe('- [x] one\n- [ ] two');
  });

  it('at the start opens one ABOVE, with no box, saved as `- ` as the old editor did, and the caret stays on the words', () => {
    box = drive('- [x] one');
    box.select(3, 3);
    box.key('Enter');
    box.type('x');

    const list = box.ctx.view.state.doc.firstChild!;

    expect(list.childCount).toBe(2);
    expect(list.child(0).attrs.checked).toBe(null);
    expect(list.child(1).attrs.checked).toBe(true);
    expect(box.field.value).toBe('- \n- [x] x one');
  });

  it('on an empty item ends the list and takes the box away', () => {
    box = drive('- [ ] one');
    box.caret('one');
    box.key('Enter');
    box.key('Enter');
    box.type('after');

    expect(box.field.value).toBe('- [ ] one\n\nafter');
    expect(boxes()).toHaveLength(1);
  });

  it('leaves a plain bullet to the list code', () => {
    box = drive('- one');
    box.caret('one', 'start');
    box.key('Enter');
    box.type('x');

    expect(box.field.value).toBe('- \n- xone');
  });
});

describe('X4: clicking a box', () => {
  it('toggles, writes the doc and commits once', () => {
    box = drive('- [ ] a\n- [x] b');

    const [first] = boxes();

    expect(first.disabled).toBe(false);
    expect(first.getAttribute('contenteditable')).toBe('false');

    first.click();

    expect(box.field.value).toBe('- [x] a\n- [x] b');
    expect(box.counts.change).toBe(1);
    expect(box.counts.input).toBe(1);

    boxes()[1].click();

    expect(box.field.value).toBe('- [x] a\n- [ ] b');
    expect(box.counts.change).toBe(2);
  });

  it('draws a box for each task item and none for plain ones', () => {
    box = drive('- [ ] a\n- b');

    expect(boxes()).toHaveLength(1);
  });
});

describe('C4: a read-only box', () => {
  it('draws its boxes disabled, and a click changes nothing', () => {
    box = drive('- [ ] a');
    expect(boxes()[0].disabled).toBe(false);

    // What `fill(…, false)` does to the view.
    box.ctx.view.setProps({ editable: () => false });

    expect(boxes()[0].disabled).toBe(true);

    boxes()[0].click();

    expect(box.field.value).toBe('- [ ] a');
    expect(box.counts.change).toBe(0);
  });
});

describe('R5: the list buttons carry the boxes', () => {
  it('bullet to number keeps the boxes drawn and ticked', () => {
    box = drive('- [ ] a\n- [x] b');
    all();
    press('[data-rich-do="insertOrderedList"]');

    expect(box.field.value).toBe('1. [ ] a\n2. [x] b');
    expect(boxes().map((c) => c.checked)).toEqual([false, true]);
  });

  it('turning the list off draws no box', () => {
    box = drive('- [x] a');
    all();
    press('[data-rich-do="insertUnorderedList"]');

    expect(boxes()).toHaveLength(0);
  });
});

describe('the checklist button and ⌘⇧9', () => {
  it('turns a line into a checklist item, and a run of them back', () => {
    box = drive('a');
    box.caret('a');
    press('[data-rich-do="checklist"]');

    expect(box.field.value).toBe('- [ ] a');

    press('[data-rich-do="checklist"]');

    expect(box.field.value).toBe('- a');
  });

  it('puts a box on every line of a mixed run, then takes them all off', () => {
    box = drive('- [x] a\n- b');
    all();
    press('[data-rich-do="checklist"]');

    expect(box.field.value).toBe('- [x] a\n- [ ] b');

    // jsdom's focus() reads its own, collapsed, selection back: put the range back.
    all();
    press('[data-rich-do="checklist"]');

    expect(box.field.value).toBe('- a\n- b');
  });

  it('⌘⇧9 is the same press', () => {
    box = drive('a');
    box.caret('a');
    box.key('9', { code: 'Digit9', metaKey: true, shiftKey: true });

    expect(box.field.value).toBe('- [ ] a');
  });
});
