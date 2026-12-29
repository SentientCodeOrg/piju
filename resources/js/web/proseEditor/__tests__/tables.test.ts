/**
 * B8: X1 — tables, through the real `mountProseBox()`.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { DO_EVENT, format } from '../commands';
import { insertTable } from '../tables';
import { drive, type Driver } from './typing';

let box: Driver;

afterEach(() => box?.unmount());

const act = (action: string): void => {
  box.ctx.box.dispatchEvent(new CustomEvent(DO_EVENT, { detail: { action } }));
};
const SHAPE = '|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |';

describe('X1: tables', () => {
  it('the table action inserts a header row and two body rows, then a line to write on', () => {
    box = drive('');
    act('table');
    box.type('h');

    expect(box.field.value).toBe(SHAPE.replace('|  |', '| h |'));
    expect(box.ctx.view.state.doc.lastChild!.type.name).toBe('paragraph');
    expect(box.ctx.view.state.selection.$from.parent.type.name).toBe('table_header');
  });

  it('the Format-menu path is the same event, and a table goes after a non-empty block', () => {
    box = drive('hello');
    box.caret('hello');
    act('table');

    expect(box.field.value.startsWith('hello\n\n|')).toBe(true);
    // The line after: without it a table last in the box leaves nowhere to carry on writing.
    expect(box.ctx.view.state.doc.lastChild!.type.name).toBe('paragraph');
  });

  it('Enter in a cell is a line break, written as a space (the old editor\'s <br>)', () => {
    box = drive('| a | b |\n| --- | --- |\n| 1 | 2 |');
    box.caret('1', 'end');
    const event = box.key('Enter');
    box.type('x');

    expect(event.defaultPrevented).toBe(true);
    expect(box.field.value).toBe('| a | b |\n| --- | --- |\n| 1 x | 2 |');
  });

  it('keeps column alignment on the round trip', () => {
    const md = '| a | b | c |\n| :-- | --: | :-: |\n| 1 | 2 | 3 |';

    box = drive(md);
    box.caret('3');
    box.type('4');

    expect(box.field.value).toBe(md.replace('3 |', '34 |'));
  });

  it('a press below a table that ends the box makes a line to write on there, and nowhere else', () => {
    const md = '| a | b |\n| --- | --- |\n| 1 | 2 |';
    /** As PM's own mousedown/mouseup hands a click to the plugins; jsdom lays the table out at 0–60px. */
    const click = (y: number): boolean => {
      box.ctx.box.querySelector('table')!.getBoundingClientRect = () => ({ top: 0, bottom: 60, left: 0, right: 100 }) as DOMRect;

      return box.ctx.view.someProp('handleClick', (f) => f(box.ctx.view, 0, new MouseEvent('click', { clientY: y }))) === true;
    };

    box = drive(md);
    expect(click(40)).toBe(false);
    expect(click(90)).toBe(true);
    box.type('after');

    expect(box.field.value).toBe(md + '\n\nafter');
    // A second press below finds a line already there: no second one.
    expect(click(200)).toBe(false);
  });

  it('blocks block actions inside a cell, and a table inside a table', () => {
    box = drive('| a | b |\n| --- | --- |\n| 1 | 2 |');
    box.caret('1');
    format(box.ctx, 'h1');
    format(box.ctx, 'quote');
    act('table');
    insertTable(box.ctx);

    expect(box.field.value).toBe('| a | b |\n| --- | --- |\n| 1 | 2 |');
  });
});

describe('X1: the table menu', () => {
  const TABLE = '| a | b |\n| --- | --- |\n| 1 | 2 |';
  const part = (selector: string): HTMLElement => box.ctx.box.querySelector<HTMLElement>(selector)!;
  /**
   * A menu row, its menu opened first from its own handle (the row's for row actions and the
   * table's, the column's for column actions): its rows are greyed out only while it is open.
   */
  const row = (act: string): HTMLButtonElement => {
    const kind = act.startsWith('col') ? 'col' : 'row';

    if (part(`[data-rich-table-menu="${kind}"]`).hidden) {
      press(part(`[data-rich-table-open="${kind}"]`));
    }

    return part(`[data-rich-table-menu="${kind}"] [data-rich-table-do="${act}"]`) as HTMLButtonElement;
  };
  const press = (el: HTMLElement): void => {
    // As a pointer does it: the mousedown the bar keeps the caret through, then the click.
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  };
  const at = (text: string): void => {
    box = drive(TABLE + '\n\nafter');
    box.ctx.view.focus();
    box.caret(text);
  };

  it('stands while the caret is in a table of a focused box, and goes when it leaves', () => {
    at('1');
    expect(part('[data-rich-table]').hidden).toBe(false);
    expect(part('[data-rich-table-menu]').hidden).toBe(true);

    box.caret('after');
    expect(part('[data-rich-table]').hidden).toBe(true);
  });

  it('opens from its handle, and Escape puts it away', () => {
    at('1');
    press(part('[data-rich-table-open]'));
    expect(part('[data-rich-table-menu]').hidden).toBe(false);
    expect(part('[data-rich-table-open]').getAttribute('aria-expanded')).toBe('true');

    box.key('Escape');
    expect(part('[data-rich-table-menu]').hidden).toBe(true);
    expect(part('[data-rich-table-open]').getAttribute('aria-expanded')).toBe('false');
  });

  it('has a handle for the row and one for the column, one menu open at a time', () => {
    at('1');
    press(part('[data-rich-table-open="row"]'));
    expect(part('[data-rich-table-menu="row"]').hidden).toBe(false);
    expect(part('[data-rich-table-menu="row"] [data-rich-table-do="colLeft"]')).toBeNull();

    press(part('[data-rich-table-open="col"]'));
    expect(part('[data-rich-table-menu="row"]').hidden).toBe(true);
    expect(part('[data-rich-table-open="row"]').getAttribute('aria-expanded')).toBe('false');
    expect(part('[data-rich-table-menu="col"]').hidden).toBe(false);
    expect(part('[data-rich-table-menu="col"] [data-rich-table-do="rowAbove"]')).toBeNull();
  });

  it('a move keeps its menu open, so the row can go several places', () => {
    box = drive('| a |\n| --- |\n| 1 |\n| 2 |\n| 3 |');
    box.ctx.view.focus();
    box.caret('1');
    press(row('rowDown'));
    press(row('rowDown'));

    expect(part('[data-rich-table-menu="row"]').hidden).toBe(false);
    expect(box.field.value).toBe('| a |\n| --- |\n| 2 |\n| 3 |\n| 1 |');
    expect(row('rowDown').disabled).toBe(true);
  });

  it('adds a row below and a column either side, header cells in the header row', () => {
    at('1');
    press(row('rowBelow'));
    expect(box.field.value).toBe(TABLE + '\n|  |  |\n\nafter');
    expect(part('[data-rich-table-menu]').hidden).toBe(true);

    box.caret('a');
    press(row('colRight'));
    expect(box.field.value).toBe('| a |  | b |\n| --- | --- | --- |\n| 1 |  | 2 |\n|  |  |  |\n\nafter');
    expect(box.ctx.view.state.doc.firstChild!.firstChild!.child(1).type.name).toBe('table_header');

    box.caret('a');
    press(row('colLeft'));
    expect(box.field.value.split('\n')[0]).toBe('|  | a |  | b |');
  });

  it('adds a row above a body row, never above the header', () => {
    at('a');
    expect(row('rowAbove').disabled).toBe(true);
    expect(row('rowDelete').disabled).toBe(true);

    box.caret('1');
    expect(row('rowAbove').disabled).toBe(false);
    press(row('rowAbove'));
    expect(box.field.value).toBe('| a | b |\n| --- | --- |\n|  |  |\n| 1 | 2 |\n\nafter');
  });

  it('deletes a body row and a column, but not the last column', () => {
    at('1');
    press(row('rowDelete'));
    expect(box.field.value).toBe('| a | b |\n| --- | --- |\n\nafter');

    box.caret('b');
    press(row('colDelete'));
    expect(box.field.value).toBe('| a |\n| --- |\n\nafter');

    box.caret('a');
    expect(row('colDelete').disabled).toBe(true);
  });

  it('deletes the row or column in the middle, wherever the caret is', () => {
    box = drive('| a | b | c |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |\n| 7 | 8 | 9 |');
    box.ctx.view.focus();
    box.caret('5');
    press(row('rowDelete'));
    expect(box.field.value).toBe('| a | b | c |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n| 7 | 8 | 9 |');

    box.caret('b');
    press(row('colDelete'));
    expect(box.field.value).toBe('| a | c |\n| --- | --- |\n| 1 | 3 |\n| 7 | 9 |');
  });

  it('moves a body row up and down, the caret going with it, never past the header', () => {
    box = drive('| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |');
    box.ctx.view.focus();
    box.caret('3');
    expect(row('rowDown').disabled).toBe(true);
    press(row('rowUp'));
    expect(box.field.value).toBe('| a | b |\n| --- | --- |\n| 3 | 4 |\n| 1 | 2 |');
    box.type('x');
    expect(box.field.value).toBe('| a | b |\n| --- | --- |\n| 3x | 4 |\n| 1 | 2 |');

    expect(row('rowUp').disabled).toBe(true);
    press(row('rowDown'));
    expect(box.field.value).toBe('| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3x | 4 |');

    box.caret('a');
    expect(row('rowUp').disabled).toBe(true);
    expect(row('rowDown').disabled).toBe(true);
  });

  it('moves a column left and right, header and alignment with it', () => {
    box = drive('| a | b | c |\n| :-- | --: | --- |\n| 1 | 2 | 3 |');
    box.ctx.view.focus();
    box.caret('2');
    press(row('colMoveLeft'));
    expect(box.field.value).toBe('| b | a | c |\n| --: | :-- | --- |\n| 2 | 1 | 3 |');
    expect(row('colMoveLeft').disabled).toBe(true);

    box.type('y');
    press(row('colMoveRight'));
    press(row('colMoveRight'));
    expect(box.field.value).toBe('| a | c | b |\n| :-- | --- | --: |\n| 1 | 3 | 2y |');
    expect(row('colMoveRight').disabled).toBe(true);
  });

  it('⌘⇧↑/↓ in a cell moves the row, and never the whole table', () => {
    box = drive('before\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |', { bubble: true });
    box.caret('3');
    expect(box.key('ArrowUp', { metaKey: true, shiftKey: true }).defaultPrevented).toBe(true);
    expect(box.field.value).toBe('before\n\n| a | b |\n| --- | --- |\n| 3 | 4 |\n| 1 | 2 |');

    // The row cannot go above the header, and the table stays where it is.
    expect(box.key('ArrowUp', { metaKey: true, shiftKey: true }).defaultPrevented).toBe(true);
    expect(box.field.value.startsWith('before\n\n| a |')).toBe(true);
  });

  it('⌘⇧↑/↓ stays the browser\'s own in a box with no block move', () => {
    box = drive('| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |');
    box.caret('3');

    expect(box.key('ArrowUp', { metaKey: true, shiftKey: true }).defaultPrevented).toBe(false);
  });

  it('a selection running out of the table puts the handle away instead of throwing', () => {
    at('2');
    const { doc } = box.ctx.view.state;

    expect(() => box.select(box.ctx.view.state.selection.from, doc.content.size - 1)).not.toThrow();
    expect(part('[data-rich-table]').hidden).toBe(true);
    expect(box.key('ArrowDown', { metaKey: true, shiftKey: true }).defaultPrevented).toBe(false);
  });

  it('a column added beside a header-only table is a header cell', () => {
    box = drive('| a | b |\n| --- | --- |\n\nafter');
    box.ctx.view.focus();
    box.caret('b');
    press(row('colRight'));
    box.caret('a');
    press(row('colLeft'));

    expect(box.ctx.view.state.doc.firstChild!.firstChild!.content.content.map((cell) => cell.type.name)).toEqual(['table_header', 'table_header', 'table_header', 'table_header']);
  });

  it('keeps the handle when focus goes from the prose to it, and puts it away when focus leaves the box', () => {
    at('2');
    const open = part('[data-rich-table-open]');

    open.focus();
    expect(part('[data-rich-table]').hidden).toBe(false);

    open.blur();
    expect(part('[data-rich-table]').hidden).toBe(true);
  });

  describe('dragging a handle', () => {
    /** A pointer event as the browser sends it; jsdom has no PointerEvent constructor. */
    const pointer = (el: Element, type: string, at: { x?: number; y?: number }, kind = 'mouse'): void => {
      const event = new MouseEvent(type, {
        bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: at.x ?? 0, clientY: at.y ?? 0,
      });

      Object.defineProperty(event, 'pointerId', { value: 7 });
      Object.defineProperty(event, 'pointerType', { value: kind });
      Object.defineProperty(event, 'isPrimary', { value: true });
      el.dispatchEvent(event);
    };
    /** jsdom lays nothing out: stand the rows 20px tall, and the header cells 50px wide, from 0. */
    const lay = (): void => {
      const table = box.ctx.box.querySelector('table')!;

      Array.from(table.rows).forEach((tr, i) => {
        tr.getBoundingClientRect = () => ({ top: i * 20, bottom: i * 20 + 20, left: 0, right: 150, width: 150, height: 20 }) as DOMRect;
      });
      Array.from(table.rows[0].cells).forEach((th, i) => {
        th.getBoundingClientRect = () => ({ top: 0, bottom: 20, left: i * 50, right: i * 50 + 50, width: 50, height: 20 }) as DOMRect;
      });
    };
    const drag = (kind: 'row' | 'col', from: { x?: number; y?: number }, to: { x?: number; y?: number }, device = 'mouse'): HTMLElement => {
      const handle = part(`[data-rich-table-open="${kind}"]`);

      pointer(handle, 'pointerdown', from, device);
      pointer(handle, 'pointermove', to, device);
      pointer(handle, 'pointerup', to, device);
      // A pointer's click says how many presses it was; a keyboard's says 0.
      handle.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));

      return handle;
    };

    it('moves a row to where it is dropped, the caret with it, and opens no menu', () => {
      box = drive('| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n| 5 | 6 |');
      box.ctx.view.focus();
      box.caret('1');
      lay();
      drag('row', { y: 30 }, { y: 75 });

      expect(box.field.value).toBe('| a | b |\n| --- | --- |\n| 3 | 4 |\n| 5 | 6 |\n| 1 | 2 |');
      expect(box.ctx.view.state.selection.$from.parent.textContent).toBe('1');
      expect(part('[data-rich-table-menu="row"]').hidden).toBe(true);
      expect(part('[data-rich-table-drop]').hidden).toBe(true);
    });

    it('never drops a row above the header', () => {
      box = drive('| a |\n| --- |\n| 1 |\n| 2 |');
      box.ctx.view.focus();
      box.caret('2');
      lay();
      drag('row', { y: 50 }, { y: 5 });

      expect(box.field.value).toBe('| a |\n| --- |\n| 2 |\n| 1 |');
    });

    it('moves a column, header and alignment with it', () => {
      box = drive('| a | b | c |\n| :-- | --- | --: |\n| 1 | 2 | 3 |');
      box.ctx.view.focus();
      box.caret('3');
      lay();
      drag('col', { x: 125 }, { x: 10 });

      expect(box.field.value).toBe('| c | a | b |\n| --: | :-- | --- |\n| 3 | 1 | 2 |');
    });

    it('a finger may wobble further than a mouse and still open the menu', () => {
      at('1');
      lay();
      drag('row', { y: 50 }, { y: 58 }, 'touch');

      expect(part('[data-rich-table-menu="row"]').hidden).toBe(false);
      expect(box.field.value).toBe(TABLE + '\n\nafter');
    });

    it('the header row\'s handle does not drag: it opens the menu', () => {
      at('a');
      lay();
      drag('row', { y: 10 }, { y: 30 });

      expect(part('[data-rich-table-menu="row"]').hidden).toBe(false);
      expect(part('[data-rich-table-drop]').hidden).toBe(true);
      expect(box.field.value).toBe(TABLE + '\n\nafter');
    });

    it('a keyboard press after a touch drag (which no click follows) still opens the menu', () => {
      box = drive('| a |\n| --- |\n| 1 |\n| 2 |');
      box.ctx.view.focus();
      box.caret('1');
      lay();
      const handle = part('[data-rich-table-open="row"]');

      pointer(handle, 'pointerdown', { y: 30 }, 'touch');
      pointer(handle, 'pointermove', { y: 50 }, 'touch');
      pointer(handle, 'pointerup', { y: 50 }, 'touch');
      expect(box.field.value).toBe('| a |\n| --- |\n| 2 |\n| 1 |');

      handle.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }));
      expect(part('[data-rich-table-menu="row"]').hidden).toBe(false);
    });

    it('a mouse whose button came up unheard ends the drag where it began', () => {
      box = drive('| a |\n| --- |\n| 1 |\n| 2 |');
      box.ctx.view.focus();
      box.caret('1');
      lay();
      const handle = part('[data-rich-table-open="row"]');

      pointer(handle, 'pointerdown', { y: 30 });
      pointer(handle, 'pointermove', { y: 50 });
      const up = new MouseEvent('pointermove', { bubbles: true, buttons: 0, clientY: 50 });

      Object.defineProperty(up, 'pointerId', { value: 7 });
      Object.defineProperty(up, 'pointerType', { value: 'mouse' });
      handle.dispatchEvent(up);

      expect(part('[data-rich-table]').classList.contains('is-dragging')).toBe(false);
      expect(handle.style.transform).toBe('');
      expect(box.field.value).toBe('| a |\n| --- |\n| 1 |\n| 2 |');
    });

    it('a press that stays within a few pixels is still a press: the menu opens, nothing moves', () => {
      at('1');
      lay();
      drag('row', { y: 50 }, { y: 52 });

      expect(part('[data-rich-table-menu="row"]').hidden).toBe(false);
      expect(box.field.value).toBe(TABLE + '\n\nafter');
    });
  });

  it('deletes the table', () => {
    at('2');
    press(row('tableDelete'));
    expect(box.field.value).toBe('after');
  });

  it('Tab walks the cells, picking each one\'s words; Shift-Tab before the first leaves the box', () => {
    at('a');
    expect(box.key('Tab').defaultPrevented).toBe(true);
    box.type('x');
    expect(box.field.value.split('\n')[0]).toBe('| a | x |');

    box.caret('a', 'start');
    expect(box.key('Tab', { shiftKey: true }).defaultPrevented).toBe(false);
  });

  it('Tab in the last cell adds a row and goes on into its first cell', () => {
    at('2');
    expect(box.key('Tab').defaultPrevented).toBe(true);
    box.type('n');
    expect(box.field.value).toBe(TABLE + '\n| n |  |\n\nafter');

    // The new row's own last cell does it again.
    expect(box.key('Tab').defaultPrevented).toBe(true);
    expect(box.key('Tab').defaultPrevented).toBe(true);
    box.type('m');
    expect(box.field.value).toBe(TABLE + '\n| n |  |\n| m |  |\n\nafter');
  });

  it('Tab in a header-only table adds a body row of plain cells', () => {
    box = drive('| a | b |\n| --- | --- |');
    box.caret('b');
    box.key('Tab');
    box.type('1');

    expect(box.field.value).toBe('| a | b |\n| --- | --- |\n| 1 |  |');
    expect(box.ctx.view.state.doc.firstChild!.child(1).firstChild!.type.name).toBe('table_cell');
  });
});
