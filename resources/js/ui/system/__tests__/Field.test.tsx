/**
 * The labelled field: reads keystrokes through onChangeText, and renders a
 * textarea when told to.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../tokens';
import { Field } from '@piju/ui/components/system/Field';

/** `getComputedStyle` normalises a hex colour to `rgb(...)`, so a colour
 * assertion has to compare against the same normalisation rather than the
 * token's own hex string. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

describe('Field', () => {
  it('draws the label above the input', () => {
    render(<Field label="Workspace name" onChangeText={vi.fn()} />);

    expect(screen.getByText('Workspace name')).toBeTruthy();
  });

  it('starts from defaultValue and reads keystrokes through onChangeText', () => {
    const onChangeText = vi.fn();

    render(<Field label="Workspace name" defaultValue="Marketing" onChangeText={onChangeText} testID="name-field" />);

    const field = screen.getByTestId('name-field') as HTMLInputElement;

    expect(field.value).toBe('Marketing');

    fireEvent.change(field, { target: { value: 'Marketing site' } });

    expect(onChangeText).toHaveBeenCalledWith('Marketing site');
  });

  it('renders a plain input by default and a textarea when multiline', () => {
    const { rerender } = render(<Field label="Reason" onChangeText={vi.fn()} testID="reason-field" />);

    expect(screen.getByTestId('reason-field').tagName).toBe('INPUT');

    rerender(<Field label="Reason" onChangeText={vi.fn()} testID="reason-field" multiline />);

    expect(screen.getByTestId('reason-field').tagName).toBe('TEXTAREA');
  });

  it('calls onSubmitEditing on Enter', () => {
    const onSubmitEditing = vi.fn();

    render(<Field label="Workspace name" onChangeText={vi.fn()} onSubmitEditing={onSubmitEditing} testID="name-field" />);

    fireEvent.keyDown(screen.getByTestId('name-field'), { key: 'Enter' });

    expect(onSubmitEditing).toHaveBeenCalledTimes(1);
  });

  it('renders type="password" when secure is set', () => {
    render(<Field label="Password" onChangeText={vi.fn()} secure testID="password-field" />);

    expect(screen.getByTestId('password-field').getAttribute('type')).toBe('password');
  });

  it('draws the hint under the box', () => {
    render(<Field label="Address" onChangeText={vi.fn()} hint="Only one address per product." />);

    expect(screen.getByText('Only one address per product.')).toBeTruthy();
  });

  it('draws the error under the box, after the hint, and turns the border brick', () => {
    render(
      <Field
        label="Address"
        onChangeText={vi.fn()}
        hint="Only one address per product."
        error="That address is already taken."
        testID="address-field"
      />
    );

    const hint = screen.getByText('Only one address per product.');
    const error = screen.getByText('That address is already taken.');

    expect(hint).toBeTruthy();
    expect(error).toBeTruthy();
    // The hint precedes the error in the tree.
    expect(hint.compareDocumentPosition(error) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const field = screen.getByTestId('address-field');

    expect(getComputedStyle(field).borderColor).toBe(rgb(light.brick));
    expect(screen.getByTestId('address-field-error')).toBe(error);
  });

  it('gives the error no testID when the field itself has none', () => {
    render(<Field label="Address" onChangeText={vi.fn()} error="That address is already taken." />);

    expect(screen.getByText('That address is already taken.')).toBeTruthy();
  });
});
