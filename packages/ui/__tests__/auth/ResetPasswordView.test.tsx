/**
 * The reset-password card: the address, the two password fields, and the
 * reveal toggles drawn independently — no field for the token, which travels
 * only in the container's `useForm` data.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ResetPasswordView, type ResetPasswordViewProps } from '../../components/auth/ResetPasswordView';

const LABELS = {
  email: 'Email',
  password: 'New password',
  reveal: 'Show',
  hide: 'Hide',
  confirmPassword: 'Confirm the password',
  submit: 'Set the password',
};

function draw(over: Partial<ResetPasswordViewProps> = {}) {
  return render(
    <ResetPasswordView
      markSrc="/mark.svg"
      brandName="PiJu"
      lead="Choose a new password for this account."
      labels={LABELS}
      email=""
      busy={false}
      onEmail={vi.fn()}
      onPassword={vi.fn()}
      onPasswordConfirmation={vi.fn()}
      onSubmit={vi.fn()}
      {...over}
    />
  );
}

describe('ResetPasswordView', () => {
  it('draws the lead, the three fields and the submit — and no token field', () => {
    draw();

    expect(screen.getByText('Choose a new password for this account.')).toBeTruthy();
    expect(screen.getByTestId('reset-password-email')).toBeTruthy();
    expect(screen.getByTestId('reset-password-password')).toBeTruthy();
    expect(screen.getByTestId('reset-password-password-confirmation')).toBeTruthy();
    expect(screen.getByTestId('reset-password-submit')).toBeTruthy();
    expect(screen.queryByDisplayValue(/token/i)).toBeNull();
  });

  it('starts the address with what the server handed back — the query, or a failed retry', () => {
    draw({ email: 'someone@piju.test' });

    expect((screen.getByTestId('reset-password-email') as HTMLInputElement).value).toBe(
      'someone@piju.test'
    );
  });

  it('reads all three fields through their own callbacks', () => {
    const onEmail = vi.fn();
    const onPassword = vi.fn();
    const onPasswordConfirmation = vi.fn();

    draw({ onEmail, onPassword, onPasswordConfirmation });

    fireEvent.change(screen.getByTestId('reset-password-email'), { target: { value: 'a@b.test' } });
    fireEvent.change(screen.getByTestId('reset-password-password'), { target: { value: 'hunter2hunter2' } });
    fireEvent.change(screen.getByTestId('reset-password-password-confirmation'), {
      target: { value: 'hunter2hunter2' },
    });

    expect(onEmail).toHaveBeenCalledWith('a@b.test');
    expect(onPassword).toHaveBeenCalledWith('hunter2hunter2');
    expect(onPasswordConfirmation).toHaveBeenCalledWith('hunter2hunter2');
  });

  it('reveals each password field independently of the other', () => {
    draw();

    fireEvent.click(screen.getByTestId('reset-password-password-reveal'));

    expect((screen.getByTestId('reset-password-password') as HTMLInputElement).type).toBe('text');
    expect((screen.getByTestId('reset-password-password-confirmation') as HTMLInputElement).type).toBe(
      'password'
    );
  });

  it('submits from the button and from Enter in the confirmation field', () => {
    const onSubmit = vi.fn();

    draw({ onSubmit });

    fireEvent.click(screen.getByTestId('reset-password-submit'));
    fireEvent.keyDown(screen.getByTestId('reset-password-password-confirmation'), { key: 'Enter' });

    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it('draws one error line off the errors prop', () => {
    draw({ error: 'That link is no longer valid. Ask for a new one.' });

    expect(screen.getByRole('alert').textContent).toBe('That link is no longer valid. Ask for a new one.');
  });

  it('draws the below and language nodes it is handed', () => {
    draw({ below: <span>Back to sign in</span>, languages: <span>Italiano</span> });

    expect(screen.getByText('Back to sign in')).toBeTruthy();
    expect(screen.getByText('Italiano')).toBeTruthy();
  });
});
