/**
 * `DateCell` — the date on a Home row, and the four things about it that are
 * behaviour rather than decoration:
 *
 *  - it wears `data-date-cell` and NEVER `data-date`/`data-date-open`, because
 *    `date-field.js` bound the latter on the document with no class gate and
 *    was loaded on an Inertia Home, before round 6 (2026-09-18) deleted the
 *    file;
 *  - the ✕ is drawn only when there is something to clear, and its press is
 *    reported without the row's own opener hearing it;
 *  - an empty cell draws the glyph AND the plus, with the invitation as its
 *    tooltip — `date-field.js:130-138`'s reason (the file is gone, round 6,
 *    2026-09-18; the lines are history): *a cell that says nothing on
 *    hover is a cell nobody knows is a control*;
 *  - the title/name pair swaps with the value: the exact day is the evidence
 *    behind the word, and an empty cell has no evidence.
 *
 * ⚠️ NO `@testing-library/jest-dom` — plain DOM assertions, the convention
 * `FacePicker.test.tsx` and `SpaceCreate.test.tsx` already keep.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { DateCell, type DateCellProps } from '../../../components/app/schedule/DateCell';

function props(over: Partial<DateCellProps> = {}): DateCellProps {
  return {
    due: { kind: 'edit', value: '2026-09-11', said: 'Friday', overdue: false },
    labels: { due: 'Due', clearDate: 'Clear the date' },
    emptyGlyph: <span data-testid="glyph-calendar" />,
    plusGlyph: <span data-testid="glyph-plus" />,
    clearGlyph: <span data-testid="glyph-cross" />,
    onOpen: vi.fn(),
    onClear: vi.fn(),
    ...over,
  };
}

describe('DateCell', () => {
  it('wears data-date-cell and never the spelling date-field.js claims', () => {
    const { container } = render(<DateCell {...props()} />);

    expect(container.querySelectorAll('[data-date-cell]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-date]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-date-open]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-date-clear]')).toHaveLength(0);
  });

  it('says the words the server said, and titles them with the exact day', () => {
    render(<DateCell {...props()} />);

    expect(screen.getByTestId('date-cell-said').textContent).toBe('Friday');
    expect(screen.getByTestId('date-cell-open').getAttribute('title')).toBe('2026-09-11');
    expect(screen.getByTestId('date-cell-open').getAttribute('aria-label')).toBe('Due');
  });

  it('draws the calendar glyph and the plus when there is no date, and titles it with the invitation', () => {
    render(<DateCell {...props({ due: { kind: 'edit', value: null, said: '', overdue: false } })} />);

    expect(screen.getByTestId('glyph-calendar')).toBeTruthy();
    expect(screen.getByTestId('glyph-plus')).toBeTruthy();
    expect(screen.getByTestId('date-cell-open').getAttribute('title')).toBe('Due');
    expect(screen.queryByTestId('date-cell-said')).toBeNull();
  });

  it('hides the ✕ while there is nothing to clear, and shows it once there is', () => {
    const { rerender } = render(
      <DateCell {...props({ due: { kind: 'edit', value: null, said: '', overdue: false } })} />
    );

    expect(screen.queryByTestId('date-cell-clear')).toBeNull();

    rerender(<DateCell {...props()} />);

    expect(screen.getByTestId('date-cell-clear')).toBeTruthy();
  });

  /**
   * ⚠️ TWO HOOKS IN ONE `dataSet`, AND THE POINT IS THAT NEITHER LOST THE
   * OTHER. `date-field.blade.php:78-83` gives the ✕ `uk-tooltip`, not a native
   * `title` — the product's own rule for an icon-only control
   * (`task-drawer.js:4233-4237`) — so this button gained `ukTooltip` beside
   * the `dateOff` mark `.tasks-date-clear`'s `opacity: 0` rule already needed.
   * The button ABOVE it keeps its native title deliberately (`:59` — the day
   * itself, not a control's name), which the case above this one asserts.
   */
  it('wears UIkit\'s tooltip and keeps its own dateOff mark, with no native title', () => {
    render(<DateCell {...props()} />);

    const clear = screen.getByTestId('date-cell-clear');

    expect(clear.getAttribute('data-tip')).toBe('Clear the date');
    expect(clear.hasAttribute('data-date-off')).toBe(true);
    expect(clear.getAttribute('title')).toBeNull();
    expect(clear.getAttribute('aria-label')).toBe('Clear the date');
  });

  it('reports the open and the clear separately', () => {
    const onOpen = vi.fn();
    const onClear = vi.fn();

    render(<DateCell {...props({ onOpen, onClear })} />);

    fireEvent.click(screen.getByTestId('date-cell-open'));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onClear).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('date-cell-clear'));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  /**
   * ⚠️ THE ROW IS OPENED BY A CLICK ON ITSELF, AND THIS IS A CLICK INSIDE THE
   * ROW — `date-field.js:229`'s one line (before round 6, 2026-09-18, deleted
   * the file). `@piju/ui`'s `onPress` is
   * zero-argument, so the ✕ cannot call `stopPropagation()` itself; what stops
   * it is react-native-web's own press responder, which does so on every press
   * of an enabled `Pressable`. This asserts the outcome that promise is made
   * for: a listener bound the way `task-drawer.js` bound its opener (before
   * round 5 deleted it) never sees the ✕'s click.
   */
  it('does not let the ✕ reach a delegated listener above the cell', () => {
    const outer = vi.fn();
    const { container } = render(
      <div onClick={outer}>
        <DateCell {...props()} />
      </div>
    );

    expect(container).toBeTruthy();

    fireEvent.click(screen.getByTestId('date-cell-clear'));

    expect(outer).not.toHaveBeenCalled();
  });

  it('paints late as a style branch, not as a different tree', () => {
    const { rerender } = render(<DateCell {...props()} />);
    const calm = screen.getByTestId('date-cell-said').getAttribute('style');

    rerender(<DateCell {...props({ due: { kind: 'edit', value: '2026-09-01', said: '2 days ago', overdue: true } })} />);

    const late = screen.getByTestId('date-cell-said');

    expect(late.textContent).toBe('2 days ago');
    expect(late.getAttribute('style')).not.toBe(calm);
  });

  it('draws only `shown` when sent — a time, or the empty glyph — and keeps the exact day in the tooltip and the word and time in the name', () => {
    const { rerender } = render(<DateCell {...props({ due: { kind: 'edit', value: '2026-09-11', said: 'Today', overdue: false, shown: '14:30' } })} />);

    expect(screen.getByTestId('date-cell-said').textContent).toBe('14:30');
    expect(screen.getByTestId('date-cell-open').getAttribute('title')).toBe('2026-09-11');
    expect(screen.getByTestId('date-cell-open').getAttribute('aria-label')).toBe('Due, Today 14:30');

    rerender(<DateCell {...props({ due: { kind: 'edit', value: '2026-09-11', said: 'Today', overdue: false, shown: '' } })} />);

    expect(screen.queryByTestId('date-cell-said')).toBeNull();
    expect(screen.getByTestId('glyph-calendar')).toBeTruthy();
    expect(screen.queryByTestId('glyph-plus')).toBeNull();
    expect(screen.getByTestId('date-cell-open').getAttribute('title')).toBe('2026-09-11');
    expect(screen.getByTestId('date-cell-open').getAttribute('aria-label')).toBe('Due, Today');
  });
});
