/**
 * The register card: four fields, one submit, and the two `PasswordField`
 * reveal toggles drawn independently of one another.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { RegisterView, type RegisterViewProps } from '../../components/auth/RegisterView';

const LABELS = {
  fullName: 'Your name',
  email: 'Email',
  password: 'Password',
  reveal: 'Show',
  hide: 'Hide',
  confirmPassword: 'Confirm the password',
  submit: 'Create an account',
};

function draw(over: Partial<RegisterViewProps> = {}) {
  return render(
    <RegisterView
      markSrc="/mark.svg"
      brandName="PiJu"
      lead="Somewhere for your work to live."
      labels={LABELS}
      fullName=""
      email=""
      busy={false}
      onFullName={vi.fn()}
      onEmail={vi.fn()}
      onPassword={vi.fn()}
      onPasswordConfirmation={vi.fn()}
      onSubmit={vi.fn()}
      {...over}
    />
  );
}

describe('RegisterView', () => {
  it('draws the lead, the four fields and the submit', () => {
    draw();

    expect(screen.getByText('Somewhere for your work to live.')).toBeTruthy();
    expect(screen.getByTestId('register-full-name')).toBeTruthy();
    expect(screen.getByTestId('register-email')).toBeTruthy();
    expect(screen.getByTestId('register-password')).toBeTruthy();
    expect(screen.getByTestId('register-password-confirmation')).toBeTruthy();
    expect(screen.getByTestId('register-submit')).toBeTruthy();
  });

  it('starts the name and email fields with what the server echoed back', () => {
    draw({ fullName: 'New Person', email: 'someone@piju.test' });

    expect((screen.getByTestId('register-full-name') as HTMLInputElement).value).toBe('New Person');
    expect((screen.getByTestId('register-email') as HTMLInputElement).value).toBe('someone@piju.test');
  });

  it('reads all four fields through their own callbacks', () => {
    const onFullName = vi.fn();
    const onEmail = vi.fn();
    const onPassword = vi.fn();
    const onPasswordConfirmation = vi.fn();

    draw({ onFullName, onEmail, onPassword, onPasswordConfirmation });

    fireEvent.change(screen.getByTestId('register-full-name'), { target: { value: 'New Person' } });
    fireEvent.change(screen.getByTestId('register-email'), { target: { value: 'a@b.test' } });
    fireEvent.change(screen.getByTestId('register-password'), { target: { value: 'hunter2hunter2' } });
    fireEvent.change(screen.getByTestId('register-password-confirmation'), {
      target: { value: 'hunter2hunter2' },
    });

    expect(onFullName).toHaveBeenCalledWith('New Person');
    expect(onEmail).toHaveBeenCalledWith('a@b.test');
    expect(onPassword).toHaveBeenCalledWith('hunter2hunter2');
    expect(onPasswordConfirmation).toHaveBeenCalledWith('hunter2hunter2');
  });

  it('reveals each password field independently of the other', () => {
    draw();

    fireEvent.click(screen.getByTestId('register-password-reveal'));

    expect((screen.getByTestId('register-password') as HTMLInputElement).type).toBe('text');
    expect((screen.getByTestId('register-password-confirmation') as HTMLInputElement).type).toBe('password');
  });

  it('submits from the button and from Enter in the confirmation field', () => {
    const onSubmit = vi.fn();

    draw({ onSubmit });

    fireEvent.click(screen.getByTestId('register-submit'));
    fireEvent.keyDown(screen.getByTestId('register-password-confirmation'), { key: 'Enter' });

    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it('draws one error line off the errors prop', () => {
    draw({ error: 'That address is already taken.' });

    expect(screen.getByRole('alert').textContent).toBe('That address is already taken.');
  });

  it('draws the social, below and language nodes it is handed', () => {
    draw({
      social: <a href="/register/google">Continue with Google</a>,
      below: <span>Already have an account?</span>,
      languages: <span>Italiano</span>,
    });

    expect(screen.getByText('Continue with Google')).toBeTruthy();
    expect(screen.getByText('Already have an account?')).toBeTruthy();
    expect(screen.getByText('Italiano')).toBeTruthy();
  });
});
