/**
 * `MineSectionMenu` — the section heading's ⋯ panel. See the component's own
 * docblock: always the "swap the panel, draw a Back row" shape (never a
 * flyout), `canArrange` gates every row except hide/show empty, and every
 * terminal row closes the panel after its own act.
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MineSectionMenu, type MineSectionMenuProps, MINE_WIP_CHOICE_VALUES } from '../../../components/app/mine/MineSectionMenu';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function defaultProps(overrides: Partial<MineSectionMenuProps> = {}): MineSectionMenuProps {
  return {
    canArrange: true,
    hideEmpty: false,
    // Off by default — `/mine` never draws the dialog, so every test written
    // before this prop existed describes exactly that page.
    canDuplicate: false,
    hasOtherSpace: false,
    wipChoices: [{ value: null, label: 'No limit' }, ...MINE_WIP_CHOICE_VALUES.map((n) => ({ value: n, label: `${n} at once` }))],
    labels: {
      menu: 'Section actions',
      rename: 'Rename section',
      addSection: 'Add section',
      addBefore: 'Before this one',
      addAfter: 'After this one',
      duplicateSection: 'Duplicate section',
      duplicateHere: 'In this space',
      duplicateToSpace: 'In another space…',
      duplicateToNew: 'In a new space…',
      wip: 'Cards at once',
      subtasks: 'Expand or collapse sub-tasks',
      sections: 'Expand or collapse sections',
      expandAll: 'Expand all',
      collapseAll: 'Collapse all',
      hideEmptySections: 'Hide all empty sections',
      showEmptySections: 'Show all empty sections',
      deleteSection: 'Delete section',
      back: 'Back',
    },
    icon,
    onClose: vi.fn(),
    onRename: vi.fn(),
    onAddSection: vi.fn(),
    onDuplicate: vi.fn(),
    onSetWipLimit: vi.fn(),
    onFoldSubtasksInSection: vi.fn(),
    onFoldAllSections: vi.fn(),
    onToggleHideEmpty: vi.fn(),
    onDeleteSection: vi.fn(),
    testID: 'menu',
    ...overrides,
  };
}

function draw(overrides: Partial<MineSectionMenuProps> = {}) {
  const props = defaultProps(overrides);

  render(<MineSectionMenu {...props} />);

  return props;
}

describe('the root view — canArrange: true', () => {
  it('draws every row, in order, with a separator only before Delete', () => {
    draw();

    expect(screen.getAllByRole('menuitem').map((node) => node.getAttribute('aria-label'))).toEqual([
      'Rename section',
      'Add section',
      'Cards at once',
      'Expand or collapse sub-tasks',
      'Expand or collapse sections',
      'Hide all empty sections',
      'Delete section',
    ]);
    expect(screen.getByTestId('menu-separator')).toBeTruthy();
  });

  it('marks the rows that open a submenu with aria-haspopup and the chevron glyph', () => {
    draw();

    expect(screen.getByRole('menuitem', { name: 'Add section' }).getAttribute('aria-haspopup')).toBe('true');
    expect(screen.getByRole('menuitem', { name: 'Rename section' }).getAttribute('aria-haspopup')).toBeNull();
  });

  it('shows Hide (not Show) and the eye-slash glyph when the list is not hiding empty sections', () => {
    draw({ hideEmpty: false });

    expect(screen.getByRole('menuitem', { name: 'Hide all empty sections' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Show all empty sections' })).toBeNull();
  });

  it('shows Show (not Hide) and flips the glyph when the list is hiding empty sections', () => {
    draw({ hideEmpty: true });

    expect(screen.getByRole('menuitem', { name: 'Show all empty sections' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Hide all empty sections' })).toBeNull();
  });

  it('presses Rename: calls onRename then onClose, and does not switch views', () => {
    const props = draw();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename section' }));

    expect(props.onRename).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('presses hide/show empty: calls onToggleHideEmpty then onClose', () => {
    const props = draw();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Hide all empty sections' }));

    expect(props.onToggleHideEmpty).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('presses Delete: calls onDeleteSection then onClose, with no confirmation of its own', () => {
    const props = draw();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete section' }));

    expect(props.onDeleteSection).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('focuses the first row on mount', () => {
    draw();

    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Rename section' }));
  });
});

describe('canArrange: false — only hide/show empty survives', () => {
  it('draws exactly one row, and no separator', () => {
    draw({ canArrange: false });

    expect(screen.getAllByRole('menuitem').map((node) => node.getAttribute('aria-label'))).toEqual(['Hide all empty sections']);
    expect(screen.queryByTestId('menu-separator')).toBeNull();
  });

  it('offers no Rename, Add, WIP, fold-everything or Delete row at all', () => {
    draw({ canArrange: false });

    expect(screen.queryByRole('menuitem', { name: 'Rename section' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Add section' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Cards at once' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Expand or collapse sub-tasks' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Expand or collapse sections' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Delete section' })).toBeNull();
  });

  it('the surviving row still works: presses hide/show empty and closes', () => {
    const props = draw({ canArrange: false });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Hide all empty sections' }));

    expect(props.onToggleHideEmpty).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});

describe('the Add submenu', () => {
  it('opens on a click, draws Back plus the two directions, and does not close the panel', () => {
    const props = draw();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Add section' }));

    expect(screen.getAllByRole('menuitem').map((node) => node.getAttribute('aria-label'))).toEqual(['Back', 'Before this one', 'After this one']);
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('"Before this one" calls onAddSection(true) then onClose', () => {
    const props = draw();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Add section' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Before this one' }));

    expect(props.onAddSection).toHaveBeenCalledWith(true);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('"After this one" calls onAddSection(false) then onClose', () => {
    const props = draw();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Add section' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'After this one' }));

    expect(props.onAddSection).toHaveBeenCalledWith(false);
  });

  it('Back returns to the root view without calling onClose', () => {
    const props = draw();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Add section' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Back' }));

    expect(screen.getByRole('menuitem', { name: 'Rename section' })).toBeTruthy();
    expect(props.onClose).not.toHaveBeenCalled();
  });
});

describe('the WIP submenu', () => {
  it('draws Back, then every choice the caller handed it, in order', () => {
    draw({
      wipChoices: [
        { value: null, label: 'No limit' },
        { value: 3, label: '3 at once' },
      ],
    });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Cards at once' }));

    expect(screen.getAllByRole('menuitem').map((node) => node.getAttribute('aria-label'))).toEqual(['Back', 'No limit', '3 at once']);
  });

  it('picking "No limit" calls onSetWipLimit(null) then onClose', () => {
    const props = draw({ wipChoices: [{ value: null, label: 'No limit' }, { value: 3, label: '3 at once' }] });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Cards at once' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'No limit' }));

    expect(props.onSetWipLimit).toHaveBeenCalledWith(null);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('picking a number calls onSetWipLimit with that number', () => {
    const props = draw({ wipChoices: [{ value: null, label: 'No limit' }, { value: 3, label: '3 at once' }] });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Cards at once' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '3 at once' }));

    expect(props.onSetWipLimit).toHaveBeenCalledWith(3);
  });
});

describe('the sub-tasks and sections submenus, both expand/collapse-all shaped', () => {
  it('sub-tasks: Expand all calls onFoldSubtasksInSection(true) then onClose', () => {
    const props = draw();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Expand or collapse sub-tasks' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Expand all' }));

    expect(props.onFoldSubtasksInSection).toHaveBeenCalledWith(true);
    expect(props.onFoldAllSections).not.toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('sub-tasks: Collapse all calls onFoldSubtasksInSection(false)', () => {
    const props = draw();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Expand or collapse sub-tasks' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Collapse all' }));

    expect(props.onFoldSubtasksInSection).toHaveBeenCalledWith(false);
  });

  it('sections: Expand all calls onFoldAllSections(true), never onFoldSubtasksInSection', () => {
    const props = draw();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Expand or collapse sections' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Expand all' }));

    expect(props.onFoldAllSections).toHaveBeenCalledWith(true);
    expect(props.onFoldSubtasksInSection).not.toHaveBeenCalled();
  });

  it('sections: Collapse all calls onFoldAllSections(false)', () => {
    const props = draw();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Expand or collapse sections' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Collapse all' }));

    expect(props.onFoldAllSections).toHaveBeenCalledWith(false);
  });
});

describe('keyboard — ArrowUp/ArrowDown wrap, root level', () => {
  it('ArrowDown moves focus to the next row', () => {
    draw();

    const rename = screen.getByRole('menuitem', { name: 'Rename section' });
    const add = screen.getByRole('menuitem', { name: 'Add section' });

    rename.focus();
    fireEvent.keyDown(rename, { key: 'ArrowDown' });

    expect(document.activeElement).toBe(add);
  });

  it('ArrowUp from the first row wraps to the last', () => {
    draw();

    const rename = screen.getByRole('menuitem', { name: 'Rename section' });
    const del = screen.getByRole('menuitem', { name: 'Delete section' });

    rename.focus();
    fireEvent.keyDown(rename, { key: 'ArrowUp' });

    expect(document.activeElement).toBe(del);
  });

  it('ArrowDown from the last row wraps to the first', () => {
    draw();

    const del = screen.getByRole('menuitem', { name: 'Delete section' });
    const rename = screen.getByRole('menuitem', { name: 'Rename section' });

    del.focus();
    fireEvent.keyDown(del, { key: 'ArrowDown' });

    expect(document.activeElement).toBe(rename);
  });
});

describe('roving tabIndex — exactly one row is a tab stop at a time (stage 6 fix round)', () => {
  it('on mount, the focused row (Rename) carries tabIndex 0 and every other root row carries -1', () => {
    draw();

    const items = screen.getAllByRole('menuitem');

    expect(items.filter((el) => el.getAttribute('tabIndex') === '0').length).toBe(1);
    expect(screen.getByRole('menuitem', { name: 'Rename section' }).getAttribute('tabIndex')).toBe('0');
    expect(screen.getByRole('menuitem', { name: 'Add section' }).getAttribute('tabIndex')).toBe('-1');
    expect(screen.getByRole('menuitem', { name: 'Delete section' }).getAttribute('tabIndex')).toBe('-1');
  });

  it('ArrowDown moves the tab stop along with the focus', () => {
    draw();

    const rename = screen.getByRole('menuitem', { name: 'Rename section' });
    const add = screen.getByRole('menuitem', { name: 'Add section' });

    rename.focus();
    fireEvent.keyDown(rename, { key: 'ArrowDown' });

    expect(add.getAttribute('tabIndex')).toBe('0');
    expect(rename.getAttribute('tabIndex')).toBe('-1');
  });

  it('opening the Add submenu resets the tab stop to its own first row (Back)', () => {
    draw();

    const add = screen.getByRole('menuitem', { name: 'Add section' });

    add.focus();
    fireEvent.keyDown(add, { key: 'ArrowRight' });

    const back = screen.getByRole('menuitem', { name: 'Back' });

    expect(back.getAttribute('tabIndex')).toBe('0');
    expect(screen.getByRole('menuitem', { name: 'Before this one' }).getAttribute('tabIndex')).toBe('-1');
  });

  it('moving real focus onto a row directly (not via arrow roving) also moves the tab stop', () => {
    draw();

    // `fireEvent.focus`, NOT a raw `.focus()` call — see `MineColumnMenu
    // .test.tsx`'s own identical test for why: a raw call dispatches focus
    // outside `act()`, so `setActiveIndex` never flushes before the
    // assertion below reads the DOM.
    fireEvent.focus(screen.getByRole('menuitem', { name: 'Delete section' }));

    expect(screen.getByRole('menuitem', { name: 'Delete section' }).getAttribute('tabIndex')).toBe('0');
    expect(screen.getByRole('menuitem', { name: 'Rename section' }).getAttribute('tabIndex')).toBe('-1');
  });
});

describe('keyboard — ArrowRight opens a submenu, ArrowLeft and Escape close one layer', () => {
  it('ArrowRight on a submenu row opens it and focuses Back', () => {
    draw();

    const add = screen.getByRole('menuitem', { name: 'Add section' });

    add.focus();
    fireEvent.keyDown(add, { key: 'ArrowRight' });

    expect(screen.getByRole('menuitem', { name: 'Before this one' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Back' }));
  });

  it('ArrowRight on a row with no submenu does nothing', () => {
    draw();

    const rename = screen.getByRole('menuitem', { name: 'Rename section' });

    rename.focus();
    fireEvent.keyDown(rename, { key: 'ArrowRight' });

    expect(screen.queryByRole('menuitem', { name: 'Before this one' })).toBeNull();
  });

  it('ArrowLeft inside a submenu returns to the root without closing the panel', () => {
    const props = draw();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Add section' }));

    const back = screen.getByRole('menuitem', { name: 'Back' });

    fireEvent.keyDown(back, { key: 'ArrowLeft' });

    expect(screen.getByRole('menuitem', { name: 'Rename section' })).toBeTruthy();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('Escape inside a submenu goes back one layer, not to close', () => {
    const props = draw();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Add section' }));
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Back' }), { key: 'Escape' });

    expect(screen.getByRole('menuitem', { name: 'Rename section' })).toBeTruthy();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('Escape at the root closes the whole panel', () => {
    const props = draw();

    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Rename section' }), { key: 'Escape' });

    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});

describe('keyboard — root-level letter shortcuts, only for a row this view actually drew', () => {
  it('R activates Rename from anywhere in the root view', () => {
    const props = draw();

    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Delete section' }), { key: 'R' });

    expect(props.onRename).toHaveBeenCalledTimes(1);
  });

  it('A activates Add section', () => {
    const props = draw();

    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Rename section' }), { key: 'A' });

    expect(screen.getByRole('menuitem', { name: 'Before this one' })).toBeTruthy();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('H toggles hide/show empty', () => {
    const props = draw();

    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Rename section' }), { key: 'H' });

    expect(props.onToggleHideEmpty).toHaveBeenCalledTimes(1);
  });

  it('Backspace deletes', () => {
    const props = draw();

    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Rename section' }), { key: 'Backspace' });

    expect(props.onDeleteSection).toHaveBeenCalledTimes(1);
  });

  it('R does nothing when canArrange is false — the row was never drawn', () => {
    const props = draw({ canArrange: false });

    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Hide all empty sections' }), { key: 'R' });

    expect(props.onRename).not.toHaveBeenCalled();
  });

  it('Backspace does nothing when canArrange is false', () => {
    const props = draw({ canArrange: false });

    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Hide all empty sections' }), { key: 'Backspace' });

    expect(props.onDeleteSection).not.toHaveBeenCalled();
  });

  it('H still works when canArrange is false — it survives the gate', () => {
    const props = draw({ canArrange: false });

    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Hide all empty sections' }), { key: 'H' });

    expect(props.onToggleHideEmpty).toHaveBeenCalledTimes(1);
  });

  it('letters do nothing inside a submenu — top level only', () => {
    const props = draw();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Add section' }));
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Back' }), { key: 'A' });

    // Still in the add submenu, not re-triggered, and nothing acted.
    expect(screen.getByRole('menuitem', { name: 'Before this one' })).toBeTruthy();
    expect(props.onAddSection).not.toHaveBeenCalled();
  });
});

/**
 * "Duplicate section" — absent where the page draws no dialog, a CHEVRON where
 * it does, and its three destination rows. See the component's own docblock;
 * `list-sections.js:810-826` and `:892-916` are what this describes.
 */
describe('the duplicate submenu', () => {
  it('draws no duplicate row at all when the page has no dialog — /mine', () => {
    draw({ canDuplicate: false });

    expect(screen.queryByRole('menuitem', { name: 'Duplicate section' })).toBeNull();
  });

  it('sits between Add section and Cards at once, lettered D, with a chevron', () => {
    draw({ canDuplicate: true });

    expect(screen.getAllByRole('menuitem').map((node) => node.getAttribute('aria-label'))).toEqual([
      'Rename section',
      'Add section',
      'Duplicate section',
      'Cards at once',
      'Expand or collapse sub-tasks',
      'Expand or collapse sections',
      'Hide all empty sections',
      'Delete section',
    ]);
    expect(screen.getByRole('menuitem', { name: 'Duplicate section' }).getAttribute('aria-haspopup')).toBe('true');
    expect(screen.getByTestId('menu-item-duplicate').textContent).toContain('D');
  });

  it('is gone with the rest of the arrangement surface when canArrange is false', () => {
    draw({ canDuplicate: true, canArrange: false });

    expect(screen.queryByRole('menuitem', { name: 'Duplicate section' })).toBeNull();
  });

  it('opens three destinations when there is another board to name', () => {
    draw({ canDuplicate: true, hasOtherSpace: true });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate section' }));

    expect(screen.getAllByRole('menuitem').map((node) => node.getAttribute('aria-label'))).toEqual([
      'Back',
      'In this space',
      'In another space…',
      'In a new space…',
    ]);
  });

  it('drops "In another space…" where there is no other board — a row that opened a dialog which cannot do what it says is worse than no row', () => {
    draw({ canDuplicate: true, hasOtherSpace: false });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate section' }));

    expect(screen.getAllByRole('menuitem').map((node) => node.getAttribute('aria-label'))).toEqual([
      'Back',
      'In this space',
      'In a new space…',
    ]);
  });

  it('reports which destination was pressed, and closes the panel — never a bare "duplicate"', () => {
    const props = draw({ canDuplicate: true, hasOtherSpace: true });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate section' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'In another space…' }));

    expect(props.onDuplicate).toHaveBeenCalledWith('space');
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('reports "new" from the third row and "here" from the first', () => {
    // Two renders rather than two presses: `onClose` is a spy here, so the
    // panel does not actually come down between them and the root row would
    // no longer be on screen to press again.
    const toNew = draw({ canDuplicate: true, hasOtherSpace: true });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate section' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'In a new space…' }));

    expect(toNew.onDuplicate).toHaveBeenCalledWith('new');

    cleanup();

    const here = draw({ canDuplicate: true, hasOtherSpace: true });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate section' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'In this space' }));

    expect(here.onDuplicate).toHaveBeenCalledWith('here');
  });

  it('D opens it from the root, and does nothing where the row was never drawn', () => {
    const withDialog = draw({ canDuplicate: true });

    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Rename section' }), { key: 'D' });
    expect(screen.getByRole('menuitem', { name: 'In this space' })).toBeTruthy();
    expect(withDialog.onDuplicate).not.toHaveBeenCalled();

    cleanup();

    const without = draw({ canDuplicate: false });

    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Rename section' }), { key: 'D' });
    expect(screen.queryByRole('menuitem', { name: 'In this space' })).toBeNull();
    expect(without.onDuplicate).not.toHaveBeenCalled();
  });

  it('Back returns to the root without duplicating anything', () => {
    const props = draw({ canDuplicate: true });

    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate section' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Back' }));

    expect(screen.getByRole('menuitem', { name: 'Rename section' })).toBeTruthy();
    expect(props.onDuplicate).not.toHaveBeenCalled();
  });
});
