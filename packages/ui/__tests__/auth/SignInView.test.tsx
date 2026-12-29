/**
 * The sign-in card: the three fields, the one error line, and the passkey
 * button that is absent until the container says the browser can run a
 * ceremony.
 *
 * ⚠️ THE ABSENT PASSKEY BUTTON IS THE ASSERTION WORTH HAVING. A WebAuthn
 * ceremony has no non-scripted equivalent, so a control that opens nothing is
 * worse than no control — and the state where it is missing is the one the
 * server renders, which nothing else in this suite sees.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SignInView, type SignInViewProps } from '../../components/auth/SignInView';

const LABELS = {
  email: 'Email',
  password: 'Password',
  reveal: 'Show',
  hide: 'Hide',
  remember: 'Keep me signed in',
  submit: 'Sign in',
};

function draw(over: Partial<SignInViewProps> = {}) {
  return render(
    <SignInView
      markSrc="/mark.svg"
      brandName="PiJu"
      lead="Sign in to your workspace."
      labels={LABELS}
      email=""
      remember={false}
      busy={false}
      onEmail={vi.fn()}
      onPassword={vi.fn()}
      onRemember={vi.fn()}
      onSubmit={vi.fn()}
      {...over}
    />
  );
}

describe('SignInView', () => {
  it('draws the lead, the two fields and the submit', () => {
    draw();

    expect(screen.getByText('Sign in to your workspace.')).toBeTruthy();
    expect(screen.getByTestId('sign-in-email')).toBeTruthy();
    expect(screen.getByTestId('sign-in-password')).toBeTruthy();
    expect(screen.getByTestId('sign-in-submit')).toBeTruthy();
  });

  it('starts the email field with what the server echoed back', () => {
    draw({ email: 'someone@piju.test' });

    expect((screen.getByTestId('sign-in-email') as HTMLInputElement).value).toBe('someone@piju.test');
  });

  /**
   * ⚠️ NEITHER IS DECORATION, AND NEITHER CAN BE LEFT TO THE KEYBOARD.
   * `users.username` is matched exactly: a phone capitalising the first letter
   * of an empty field types `Dev` for `dev`, and autocorrect turns a handle
   * into a word — both fail the sign-in with nothing on screen to explain it.
   * `inputMode="email"` suppresses both as a side effect on the platforms
   * measured, which is a keyboard's behaviour rather than a promise.
   */
  it('never lets the platform capitalise or correct the identifier', () => {
    draw();

    const box = screen.getByTestId('sign-in-email');

    expect(box.getAttribute('autocapitalize')).toBe('none');
    expect(box.getAttribute('spellcheck')).toBe('false');
    expect(box.getAttribute('autocorrect')).toBe('off');
  });

  /**
   * ⚠️ THE IDENTIFIER TOKEN, NOT THE EMAIL ONE. The box takes an address or a
   * handle and `autocomplete="username"` is what a password manager fills
   * either with; `email` names a contact detail instead.
   */
  it('asks the password manager for the identifier', () => {
    draw();

    expect(screen.getByTestId('sign-in-email').getAttribute('autocomplete')).toBe('username');
  });

  it('reads the two fields through their callbacks', () => {
    const onEmail = vi.fn();
    const onPassword = vi.fn();

    draw({ onEmail, onPassword });

    fireEvent.change(screen.getByTestId('sign-in-email'), { target: { value: 'a@b.test' } });
    fireEvent.change(screen.getByTestId('sign-in-password'), { target: { value: 'hunter2' } });

    expect(onEmail).toHaveBeenCalledWith('a@b.test');
    expect(onPassword).toHaveBeenCalledWith('hunter2');
  });

  it('submits from the button and from Enter in a field', () => {
    const onSubmit = vi.fn();

    draw({ onSubmit });

    fireEvent.click(screen.getByTestId('sign-in-submit'));
    fireEvent.keyDown(screen.getByTestId('sign-in-password'), { key: 'Enter' });

    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it('flips remember through its callback', () => {
    const onRemember = vi.fn();

    draw({ onRemember, remember: false });
    fireEvent.click(screen.getByText('Keep me signed in'));

    expect(onRemember).toHaveBeenCalledWith(true);
  });

  it('draws one error line and one notice, or neither', () => {
    const { rerender } = draw();

    expect(screen.queryByRole('alert')).toBeNull();

    rerender(
      <SignInView
        markSrc="/mark.svg"
        brandName="PiJu"
        lead="Sign in"
        labels={LABELS}
        email=""
        remember={false}
        busy={false}
        error="Those details do not match an account."
        notice="You have been signed out."
        onEmail={vi.fn()}
        onPassword={vi.fn()}
        onRemember={vi.fn()}
        onSubmit={vi.fn()}
      />
    );

    expect(screen.getByRole('alert').textContent).toBe('Those details do not match an account.');
    expect(screen.getByTestId('sign-in-notice').textContent).toBe('You have been signed out.');
  });

  it('draws no passkey button until the container offers one', () => {
    const { rerender } = draw();

    expect(screen.queryByTestId('sign-in-passkey')).toBeNull();

    const onPress = vi.fn();

    rerender(
      <SignInView
        markSrc="/mark.svg"
        brandName="PiJu"
        lead="Sign in"
        labels={LABELS}
        email=""
        remember={false}
        busy={false}
        onEmail={vi.fn()}
        onPassword={vi.fn()}
        onRemember={vi.fn()}
        onSubmit={vi.fn()}
        passkey={{ label: 'Use a passkey', message: null, busy: false, onPress }}
      />
    );

    fireEvent.click(screen.getByTestId('sign-in-passkey'));

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('sign-in-passkey-message')).toBeNull();
  });

  it('says what the last passkey attempt said, when there is something to say', () => {
    draw({ passkey: { label: 'Use a passkey', message: 'Cancelled.', busy: false, onPress: vi.fn() } });

    expect(screen.getByTestId('sign-in-passkey-message').textContent).toBe('Cancelled.');
  });

  it('draws the social, below and language nodes it is handed', () => {
    draw({
      social: <a href="/login/google">Continue with Google</a>,
      below: <span>Forgotten your password?</span>,
      languages: <span>Italiano</span>,
    });

    expect(screen.getByText('Continue with Google')).toBeTruthy();
    expect(screen.getByText('Forgotten your password?')).toBeTruthy();
    expect(screen.getByText('Italiano')).toBeTruthy();
  });
});
