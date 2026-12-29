/**
 * The quiet-hours time field: a labelled `<input type="time">` that reports
 * every change and never disables itself.
 *
 * ⚠️ NO `@testing-library/jest-dom` HERE — `vitest.setup.ts` registers only
 * Testing Library's own cleanup, not jest-dom's matchers, and the package is
 * not a dependency of this tree. Assertions read the DOM node's own
 * properties instead of `toHaveValue`/`toBeDisabled`.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { TimeField } from '../TimeField';

describe('TimeField', () => {
  it('draws the current value', () => {
    render(<TimeField label="From" value="22:00" onChange={vi.fn()} testID="quiet-from" />);

    expect((screen.getByTestId('quiet-from') as HTMLInputElement).value).toBe('22:00');
  });

  it('reaches onChange with the typed value', () => {
    const onChange = vi.fn();

    render(<TimeField label="From" value="22:00" onChange={onChange} testID="quiet-from" />);
    fireEvent.change(screen.getByTestId('quiet-from'), { target: { value: '23:30' } });

    expect(onChange).toHaveBeenCalledWith('23:30');
  });

  it('carries no disabled attribute — it stays live whatever the switch above it says', () => {
    render(<TimeField label="From" value="22:00" onChange={vi.fn()} testID="quiet-from" />);

    expect((screen.getByTestId('quiet-from') as HTMLInputElement).disabled).toBe(false);
  });

  it('associates the label with the input', () => {
    render(<TimeField label="From" value="22:00" onChange={vi.fn()} testID="quiet-from" />);

    expect(screen.getByLabelText('From')).toBeTruthy();
  });
});
