/**
 * The shared submit bar: draws the label, presses through `onPress`, and
 * refuses the press while `busy` — the one state every one of its callers
 * (`SignInView`, `RegisterView`, `ForgotPasswordView`, `ResetPasswordView`,
 * `TwoFactorView` twice, `AppConfirmView`'s "allow") already treated as both
 * the disable and the dim.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { AuthButton } from '../../components/auth/AuthButton';

describe('AuthButton', () => {
  it('draws the label and presses through onPress', () => {
    const onPress = vi.fn();

    render(<AuthButton label="Sign in" busy={false} onPress={onPress} testID="the-button" />);

    expect(screen.getByText('Sign in')).toBeTruthy();

    fireEvent.click(screen.getByTestId('the-button'));

    expect(onPress).toHaveBeenCalled();
  });

  it('does not press while busy', () => {
    const onPress = vi.fn();

    render(<AuthButton label="Sign in" busy onPress={onPress} testID="the-button" />);

    fireEvent.click(screen.getByTestId('the-button'));

    expect(onPress).not.toHaveBeenCalled();
  });
});
