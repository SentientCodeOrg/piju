/**
 * The notifications grid: one switch per row × column, reading `value`
 * defensively and calling `onToggle` with the pair that changed.
 *
 * ⚠️ EVERY LOOKUP GOES THROUGH THE NESTED `<input>`, NOT THE TESTID'D
 * WRAPPER. `@piju/ui`'s `Switch` puts `testID` on the outer `View` it
 * returns and `checked`/`disabled`/`aria-label` on the native `<input>`
 * nested inside it — confirmed against `react-native-web`'s own `Switch`
 * source, which spreads `testID` through `other` onto the wrapper and
 * threads `disabled`/`aria-label` to the `<input>` by hand. `cell()` below
 * is the one place that distinction lives so every test does not have to
 * repeat it.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../resources/js/tokens';
import { Matrix } from '../../components/settings/Matrix';

/** `getComputedStyle`/inline styles normalise a hex colour to `rgb(...)` — `EmailView.test.tsx`'s own helper. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

const ROWS = [
  { key: 'task-due', label: 'Task due' },
  { key: 'mentioned', label: 'Mentioned' },
];
const COLUMNS = [
  { key: 'email', label: 'Email' },
  { key: 'push', label: 'Push' },
];

function cell(testId: string): HTMLInputElement {
  return screen.getByTestId(testId).querySelector('input') as HTMLInputElement;
}

describe('Matrix', () => {
  it('draws a switch per row × column pair', () => {
    render(<Matrix rows={ROWS} columns={COLUMNS} value={{}} onToggle={vi.fn()} testID="notify" />);

    expect(screen.getAllByRole('switch')).toHaveLength(4);
  });

  it('reads value defensively, missing rows and columns read as unchecked', () => {
    render(
      <Matrix
        rows={ROWS}
        columns={COLUMNS}
        value={{ 'task-due': { email: true } }}
        onToggle={vi.fn()}
        testID="notify"
      />
    );

    expect(cell('notify-task-due-email').checked).toBe(true);
    expect(cell('notify-task-due-push').checked).toBe(false);
    expect(cell('notify-mentioned-email').checked).toBe(false);
  });

  it('toggles a cell, calling onToggle with the row, the column and the new value', () => {
    const onToggle = vi.fn();

    render(<Matrix rows={ROWS} columns={COLUMNS} value={{}} onToggle={onToggle} testID="notify" />);
    fireEvent.click(cell('notify-mentioned-push'));

    expect(onToggle).toHaveBeenCalledWith('mentioned', 'push', true);
  });

  it('builds the default accessibility label from the row and column labels', () => {
    render(<Matrix rows={ROWS} columns={COLUMNS} value={{}} onToggle={vi.fn()} testID="notify" />);

    expect(cell('notify-task-due-email').getAttribute('aria-label')).toBe('Task due — Email');
  });

  it('lets a caller override the accessibility label', () => {
    render(
      <Matrix
        rows={ROWS}
        columns={COLUMNS}
        value={{}}
        onToggle={vi.fn()}
        labels={(row, column) => `${row}/${column} custom`}
        testID="notify"
      />
    );

    expect(cell('notify-task-due-email').getAttribute('aria-label')).toBe('task-due/email custom');
  });

  it('disables one cell without disabling the rest', () => {
    render(
      <Matrix
        rows={ROWS}
        columns={COLUMNS}
        value={{}}
        onToggle={vi.fn()}
        disabled={(row, column) => row === 'mentioned' && column === 'push'}
        testID="notify"
      />
    );

    expect(cell('notify-mentioned-push').disabled).toBe(true);
    expect(cell('notify-mentioned-email').disabled).toBe(false);
  });

  /**
   * ⚠️ INLINE COLOUR, NOT A CLASS — same reasoning as `Toggle.test.tsx`'s
   * own note and `packages/ui/__tests__/primitives.test.tsx`'s.
   */
  it('follows the accent token on every cell', () => {
    render(
      <Matrix
        rows={ROWS}
        columns={COLUMNS}
        value={{ 'task-due': { email: true } }}
        onToggle={vi.fn()}
        testID="notify"
      />
    );

    const checkedWrapper = cell('notify-task-due-email').parentElement as HTMLElement;
    const uncheckedWrapper = cell('notify-task-due-push').parentElement as HTMLElement;
    const checkedTrack = checkedWrapper.children[0] as HTMLElement;
    const uncheckedTrack = uncheckedWrapper.children[0] as HTMLElement;
    const checkedThumb = checkedWrapper.children[1] as HTMLElement;
    const uncheckedThumb = uncheckedWrapper.children[1] as HTMLElement;

    expect(checkedTrack.style.backgroundColor).toBe(rgb(light.accent));
    expect(uncheckedTrack.style.backgroundColor).toBe(rgb(light['line-strong']));
    expect(checkedThumb.style.backgroundColor).toBe(rgb(light.surface));
    expect(uncheckedThumb.style.backgroundColor).toBe(rgb(light.surface));
  });

  /**
   * ⚠️ A1 — a disabled cell (the "Together" column's exemption in
   * `NotificationsView.tsx`) must look disabled, not like an ordinary off
   * switch. See `Toggle.test.tsx`'s own note on `switchColours()`.
   */
  it('draws a disabled cell in RNW\'s own disabled grey, distinct from a live off cell', () => {
    render(
      <Matrix
        rows={ROWS}
        columns={COLUMNS}
        value={{}}
        onToggle={vi.fn()}
        disabled={(row, column) => row === 'mentioned' && column === 'push'}
        testID="notify"
      />
    );

    const disabledWrapper = cell('notify-mentioned-push').parentElement as HTMLElement;
    const liveOffWrapper = cell('notify-mentioned-email').parentElement as HTMLElement;
    const disabledTrack = disabledWrapper.children[0] as HTMLElement;
    const liveOffTrack = liveOffWrapper.children[0] as HTMLElement;

    expect(disabledTrack.style.backgroundColor).toBe(rgb('#d5d5d5'));
    expect(disabledTrack.style.backgroundColor).not.toBe(liveOffTrack.style.backgroundColor);
    expect(liveOffTrack.style.backgroundColor).toBe(rgb(light['line-strong']));
  });
});
