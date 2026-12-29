/**
 * `MineColumnMenu` — the board column's `⋯` panel. Two groups: Move (gated
 * on `columnMoves`) and Hide (unconditional) — see the file's own top
 * docblock for why the Hide row survives every gate the Move group answers
 * to.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MineColumnMenu, type MineColumnMenuProps } from '../../../components/app/mine/MineColumnMenu';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function defaultProps(overrides: Partial<MineColumnMenuProps> = {}): MineColumnMenuProps {
  return {
    columnMoves: true,
    moveColumnLabel: 'Move column',
    moveLeftLabel: 'Move left',
    moveRightLabel: 'Move right',
    onMoveLeft: vi.fn(),
    onMoveRight: vi.fn(),
    hideKey: '4',
    hideLabel: 'Hide this column',
    hideDisabled: false,
    hideDisabledLabel: 'The last column cannot be hidden',
    onHide: vi.fn(),
    onClose: vi.fn(),
    icon,
    testID: 'col-menu',
    ...overrides,
  };
}

function draw(overrides: Partial<MineColumnMenuProps> = {}) {
  return render(<MineColumnMenu {...defaultProps(overrides)} />);
}

describe('the Move group — gated on columnMoves alone', () => {
  it('draws Move left and Move right, with their own glyphs and labels, when columnMoves is true', () => {
    draw({ columnMoves: true });

    expect(screen.getByTestId('col-menu-move-group')).toBeTruthy();
    expect(screen.getByText('Move left')).toBeTruthy();
    expect(screen.getByText('Move right')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-arrow-left')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-arrow-right')).toBeTruthy();
    expect(screen.getByText('Move column')).toBeTruthy();
  });

  it('is ABSENT when columnMoves is false — the restrictive fixture: a derived bucket, the unsectioned column, or a reader who may not rearrange', () => {
    draw({ columnMoves: false });

    expect(screen.queryByTestId('col-menu-move-group')).toBeNull();
    expect(screen.queryByText('Move left')).toBeNull();
    expect(screen.queryByText('Move right')).toBeNull();
    expect(screen.queryByText('Move column')).toBeNull();
  });

  it('presses Move left / Move right through the caller-supplied callbacks', () => {
    const onMoveLeft = vi.fn();
    const onMoveRight = vi.fn();

    draw({ onMoveLeft, onMoveRight });

    fireEvent.click(screen.getByTestId('col-menu-move-left'));
    fireEvent.click(screen.getByTestId('col-menu-move-right'));

    expect(onMoveLeft).toHaveBeenCalledTimes(1);
    expect(onMoveRight).toHaveBeenCalledTimes(1);
  });

  it('carries data-lane-move="left"/"right" — board-columns.js\'s own handler reads it', () => {
    draw({ columnMoves: true });

    expect(screen.getByTestId('col-menu-move-left').getAttribute('data-lane-move')).toBe('left');
    expect(screen.getByTestId('col-menu-move-right').getAttribute('data-lane-move')).toBe('right');
  });
});

describe('the Hide group — UNCONDITIONAL, the non-negotiable gate test', () => {
  it('is present when columnMoves is true', () => {
    draw({ columnMoves: true });

    expect(screen.getByTestId('col-menu-hide')).toBeTruthy();
    expect(screen.getByText('Hide this column')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-eye-slash')).toBeTruthy();
  });

  it('is STILL present when columnMoves is false — a viewer, or a board grouped by assignee/deadline/field, still sees Hide', () => {
    draw({ columnMoves: false });

    expect(screen.getByTestId('col-menu-hide')).toBeTruthy();
    expect(screen.getByText('Hide this column')).toBeTruthy();
  });

  it('carries data-lane-hide with the hideKey, including the empty string for the unsectioned column', () => {
    draw({ hideKey: '' });

    expect(screen.getByTestId('col-menu-hide').getAttribute('data-lane-hide')).toBe('');
  });

  it('presses Hide through onHide', () => {
    const onHide = vi.fn();

    draw({ onHide });
    fireEvent.click(screen.getByTestId('col-menu-hide'));

    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it('disables the button and carries the "last column" title only while hideDisabled is true — re-read on every render, never cached', () => {
    // ⚠️ `aria-disabled`, NOT a DOM `.disabled` property — `@piju/ui`'s
    // `Pressable` renders a `<div role="button">`, never a real `<button>`
    // (`packages/ui/primitives.tsx`'s own docblock: "UNLESS `href` IS SET"),
    // so a plain `.disabled` cast reads `undefined` on every row. Matches
    // `MineBulkBar.test.tsx`/`AccessRoster.test.tsx`'s own established
    // assertion.
    const { rerender } = draw({ hideDisabled: true, hideDisabledLabel: 'The last column cannot be hidden' });

    const button = screen.getByTestId('col-menu-hide');

    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('title')).toBe('The last column cannot be hidden');

    const onHide = vi.fn();

    rerender(<MineColumnMenu {...defaultProps({ onHide, hideDisabled: true })} />);
    fireEvent.click(screen.getByTestId('col-menu-hide'));
    expect(onHide).not.toHaveBeenCalled();

    // The board emptied out from under it and a sibling came back — the SAME
    // component, re-rendered with a fresh boolean, re-enables without a
    // remount. `MineColumnMenu.tsx`'s own docblock: "there is no local
    // snapshot in here for it to go stale in."
    rerender(<MineColumnMenu {...defaultProps({ onHide, hideDisabled: false })} />);
    expect(screen.getByTestId('col-menu-hide').getAttribute('aria-disabled')).not.toBe('true');
    expect(screen.getByTestId('col-menu-hide').getAttribute('title')).toBeNull();

    fireEvent.click(screen.getByTestId('col-menu-hide'));
    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it('draws no title at all while enabled — Blade never sets one on a live button', () => {
    draw({ hideDisabled: false });

    expect(screen.getByTestId('col-menu-hide').getAttribute('title')).toBeNull();
  });

  it('separates the Hide group from the Move group with a rule only when the Move group is drawn', () => {
    const { unmount } = draw({ columnMoves: true });

    // The sibling-combinator rule Blade uses (`.tasks-picker-group +
    // .tasks-picker-group`) only ever fires between two groups — this file's
    // own approximation is a style applied to the SECOND group alone.
    expect(getComputedStyle(screen.getByTestId('col-menu-hide-group')).marginTop).not.toBe('0px');
    unmount();

    draw({ columnMoves: false });
    expect(getComputedStyle(screen.getByTestId('col-menu-hide-group')).marginTop).toBe('0px');
  });
});

it('the panel wears role="menu" and every row role="menuitem"', () => {
  draw();

  expect(screen.getByRole('menu')).toBeTruthy();
  expect(screen.getAllByRole('menuitem').length).toBe(3);
});

describe('keyboard roving — N16, settled with the user: keep the roles, build the behaviour', () => {
  it('focuses the first row (Move left) on mount, when the Move group is drawn', () => {
    draw({ columnMoves: true });
    expect(document.activeElement).toBe(screen.getByTestId('col-menu-move-left'));
  });

  it('focuses the only row (Hide) on mount, when the Move group is absent', () => {
    draw({ columnMoves: false });
    expect(document.activeElement).toBe(screen.getByTestId('col-menu-hide'));
  });

  it('ArrowDown moves focus to the next row, in draw order: Move left, Move right, Hide', () => {
    draw({ columnMoves: true });

    const moveLeft = screen.getByTestId('col-menu-move-left');
    const moveRight = screen.getByTestId('col-menu-move-right');
    const hide = screen.getByTestId('col-menu-hide');

    fireEvent.keyDown(moveLeft, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(moveRight);

    fireEvent.keyDown(moveRight, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(hide);
  });

  it('ArrowDown from the last row (Hide) wraps to the first (Move left)', () => {
    draw({ columnMoves: true });

    fireEvent.keyDown(screen.getByTestId('col-menu-hide'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByTestId('col-menu-move-left'));
  });

  it('ArrowUp from the first row (Move left) wraps to the last (Hide)', () => {
    draw({ columnMoves: true });

    fireEvent.keyDown(screen.getByTestId('col-menu-move-left'), { key: 'ArrowUp' });
    expect(document.activeElement).toBe(screen.getByTestId('col-menu-hide'));
  });

  it('ArrowUp/ArrowDown wrap between the two rows when the Move group is absent — never throws on a lone row', () => {
    draw({ columnMoves: false });

    const hide = screen.getByTestId('col-menu-hide');

    fireEvent.keyDown(hide, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(hide);

    fireEvent.keyDown(hide, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(hide);
  });

  it('Home jumps to Move left from anywhere; End jumps to Hide from anywhere', () => {
    draw({ columnMoves: true });

    fireEvent.keyDown(screen.getByTestId('col-menu-move-right'), { key: 'Home' });
    expect(document.activeElement).toBe(screen.getByTestId('col-menu-move-left'));

    fireEvent.keyDown(screen.getByTestId('col-menu-move-left'), { key: 'End' });
    expect(document.activeElement).toBe(screen.getByTestId('col-menu-hide'));
  });

  it('Escape, from any row, calls onClose', () => {
    const onClose = vi.fn();

    draw({ columnMoves: true, onClose });
    fireEvent.keyDown(screen.getByTestId('col-menu-move-right'), { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('roving still lands on the disabled Hide row — the press is refused, not the focus', () => {
    const onHide = vi.fn();

    draw({ columnMoves: true, hideDisabled: true, onHide });
    fireEvent.keyDown(screen.getByTestId('col-menu-move-right'), { key: 'ArrowDown' });

    const hide = screen.getByTestId('col-menu-hide');

    expect(document.activeElement).toBe(hide);
    fireEvent.click(hide);
    expect(onHide).not.toHaveBeenCalled();
  });
});

describe('roving tabIndex — exactly one row is a tab stop at a time', () => {
  it('on mount, the focused row (Move left) carries tabIndex 0 and the other two carry -1', () => {
    draw({ columnMoves: true });

    expect(screen.getByTestId('col-menu-move-left').getAttribute('tabIndex')).toBe('0');
    expect(screen.getByTestId('col-menu-move-right').getAttribute('tabIndex')).toBe('-1');
    expect(screen.getByTestId('col-menu-hide').getAttribute('tabIndex')).toBe('-1');
  });

  it('on mount with the Move group absent, the only row (Hide) carries tabIndex 0', () => {
    draw({ columnMoves: false });

    expect(screen.getByTestId('col-menu-hide').getAttribute('tabIndex')).toBe('0');
  });

  it('ArrowDown moves the tab stop along with the focus', () => {
    draw({ columnMoves: true });

    fireEvent.keyDown(screen.getByTestId('col-menu-move-left'), { key: 'ArrowDown' });

    expect(screen.getByTestId('col-menu-move-right').getAttribute('tabIndex')).toBe('0');
    expect(screen.getByTestId('col-menu-move-left').getAttribute('tabIndex')).toBe('-1');
    expect(screen.getByTestId('col-menu-hide').getAttribute('tabIndex')).toBe('-1');
  });

  it('never more than one row carries tabIndex 0, all the way around the ring', () => {
    draw({ columnMoves: true });

    const rows = [screen.getByTestId('col-menu-move-left'), screen.getByTestId('col-menu-move-right'), screen.getByTestId('col-menu-hide')];

    function tabStops(): number {
      return rows.filter((row) => row.getAttribute('tabIndex') === '0').length;
    }

    expect(tabStops()).toBe(1);

    fireEvent.keyDown(rows[0], { key: 'ArrowDown' });
    expect(tabStops()).toBe(1);

    fireEvent.keyDown(rows[1], { key: 'ArrowDown' });
    expect(tabStops()).toBe(1);
    expect(screen.getByTestId('col-menu-hide').getAttribute('tabIndex')).toBe('0');

    // Wraps back to Move left.
    fireEvent.keyDown(rows[2], { key: 'ArrowDown' });
    expect(tabStops()).toBe(1);
    expect(screen.getByTestId('col-menu-move-left').getAttribute('tabIndex')).toBe('0');
  });

  it('moving real focus onto a row directly (not via arrow roving) also moves the tab stop', () => {
    draw({ columnMoves: true });

    // `fireEvent.focus`, NOT a raw `.focus()` call — the latter dispatches
    // real focus outside of `act()`, so the resulting `setActiveIndex` never
    // flushes before the assertion below reads the DOM. Every OTHER test in
    // this describe block drives the change through `fireEvent.keyDown`,
    // which already wraps `act()` for the identical reason.
    fireEvent.focus(screen.getByTestId('col-menu-move-right'));

    expect(screen.getByTestId('col-menu-move-right').getAttribute('tabIndex')).toBe('0');
    expect(screen.getByTestId('col-menu-move-left').getAttribute('tabIndex')).toBe('-1');
  });

  it('the disabled Hide row still becomes the tab stop once roving reaches it', () => {
    draw({ columnMoves: true, hideDisabled: true });

    fireEvent.keyDown(screen.getByTestId('col-menu-move-right'), { key: 'ArrowDown' });

    expect(screen.getByTestId('col-menu-hide').getAttribute('tabIndex')).toBe('0');
  });
});
