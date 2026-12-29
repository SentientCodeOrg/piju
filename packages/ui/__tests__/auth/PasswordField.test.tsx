/**
 * The password field: masked by default, the toggle flips the mask and its
 * own label, typing reports through `onChangeText`, and hint/error draw as
 * two separate lines the way `Field`'s own test covers.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { PasswordField } from '../../components/auth/PasswordField';

describe('PasswordField', () => {
  it('starts masked, as a password input', () => {
    render(
      <PasswordField label="Password" revealLabel="Show" hideLabel="Hide" onChangeText={vi.fn()} testID="password" />
    );

    const input = screen.getByLabelText('Password') as HTMLInputElement;

    expect(input.type).toBe('password');
    expect(screen.getByText('Show')).toBeTruthy();
  });

  it('reveals the value and flips its own label on press, and masks again on a second press', () => {
    render(
      <PasswordField label="Password" revealLabel="Show" hideLabel="Hide" onChangeText={vi.fn()} testID="password" />
    );

    const input = screen.getByLabelText('Password') as HTMLInputElement;

    fireEvent.click(screen.getByTestId('password-reveal'));
    expect(input.type).toBe('text');
    expect(screen.getByText('Hide')).toBeTruthy();

    fireEvent.click(screen.getByTestId('password-reveal'));
    expect(input.type).toBe('password');
    expect(screen.getByText('Show')).toBeTruthy();
  });

  it('reports what is typed through onChangeText', () => {
    const onChangeText = vi.fn();

    render(<PasswordField label="Password" revealLabel="Show" hideLabel="Hide" onChangeText={onChangeText} />);

    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'hunter2' } });

    expect(onChangeText).toHaveBeenCalledWith('hunter2');
  });

  it('draws the hint and the error as two distinct lines', () => {
    render(
      <PasswordField
        label="Password"
        hint="At least 8 characters."
        error="Too short."
        revealLabel="Show"
        hideLabel="Hide"
        onChangeText={vi.fn()}
      />
    );

    expect(screen.getByText('At least 8 characters.')).toBeTruthy();
    expect(screen.getByText('Too short.')).toBeTruthy();
  });
});
