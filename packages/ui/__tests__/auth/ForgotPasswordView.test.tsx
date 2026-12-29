/**
 * The forgot-password card: one field, one submit, the deliberately vague
 * notice.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ForgotPasswordView, type ForgotPasswordViewProps } from '../../components/auth/ForgotPasswordView';

const LABELS = {
  email: 'Email',
  submit: 'Send the link',
};

function draw(over: Partial<ForgotPasswordViewProps> = {}) {
  return render(
    <ForgotPasswordView
      markSrc="/mark.svg"
      brandName="PiJu"
      lead="Give us the address you sign in with and we will send a link."
      labels={LABELS}
      email=""
      busy={false}
      onEmail={vi.fn()}
      onSubmit={vi.fn()}
      {...over}
    />
  );
}

describe('ForgotPasswordView', () => {
  it('draws the lead, the field and the submit', () => {
    draw();

    expect(
      screen.getByText('Give us the address you sign in with and we will send a link.')
    ).toBeTruthy();
    expect(screen.getByTestId('forgot-password-email')).toBeTruthy();
    expect(screen.getByTestId('forgot-password-submit')).toBeTruthy();
  });

  it('starts the field with what the server echoed back', () => {
    draw({ email: 'someone@piju.test' });

    expect((screen.getByTestId('forgot-password-email') as HTMLInputElement).value).toBe(
      'someone@piju.test'
    );
  });

  it('reads the field through its callback', () => {
    const onEmail = vi.fn();

    draw({ onEmail });
    fireEvent.change(screen.getByTestId('forgot-password-email'), { target: { value: 'a@b.test' } });

    expect(onEmail).toHaveBeenCalledWith('a@b.test');
  });

  it('submits from the button and from Enter in the field', () => {
    const onSubmit = vi.fn();

    draw({ onSubmit });

    fireEvent.click(screen.getByTestId('forgot-password-submit'));
    fireEvent.keyDown(screen.getByTestId('forgot-password-email'), { key: 'Enter' });

    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it('draws the same notice whether or not the address exists', () => {
    draw({
      notice:
        'If that address has an account here, a link is on its way. It is good for an hour.',
    });

    expect(screen.getByTestId('forgot-password-notice').textContent).toBe(
      'If that address has an account here, a link is on its way. It is good for an hour.'
    );
  });

  it('draws the below and language nodes it is handed', () => {
    draw({ below: <span>Back to sign in</span>, languages: <span>Italiano</span> });

    expect(screen.getByText('Back to sign in')).toBeTruthy();
    expect(screen.getByText('Italiano')).toBeTruthy();
  });
});
