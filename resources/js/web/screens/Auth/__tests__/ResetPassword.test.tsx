/**
 * What the server cannot decide about the reset-password screen: that the
 * token the controller handed in as a prop rides in `useForm`'s own data
 * rather than on screen, that the form posts to the action the controller
 * built, and that the "back to sign in" link is an Inertia `<Link>` rather
 * than a full load.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ResetPassword from '../ResetPassword';

const { useForm } = vi.hoisted(() => ({ useForm: vi.fn() }));

vi.mock('@inertiajs/react', () => ({
  useForm,
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-inertia {...rest}>
      {children}
    </a>
  ),
}));

interface FormState {
  data: Record<string, string>;
  processing: boolean;
  setData: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
}

let form: FormState;

const PROPS: React.ComponentProps<typeof ResetPassword> = {
  title: 'A new password',
  lead: 'Choose a new password for this account.',
  brand: { name: 'PiJu', markSrc: '/assets/img/logo-square.svg' },
  action: 'http://piju.test/reset-password',
  token: 'a-token-nobody-should-see',
  email: 'someone@piju.test',
  labels: {
    email: 'Email',
    password: 'New password',
    reveal: 'Show',
    hide: 'Hide',
    confirmPassword: 'Confirm the password',
    submit: 'Set the password',
    language: 'Language',
  },
  loginHref: 'http://piju.test/login',
  backToSignInLabel: 'Back to sign in',
  foot: { notice: '© 2026', holder: 'Sentient Code', href: 'https://sentientcode.org' },
  status: null,
  langs: [
    { code: 'en', name: 'English', current: true, href: 'http://piju.test/reset-password?lang=en' },
    { code: 'it', name: 'Italiano', current: false, href: 'http://piju.test/reset-password?lang=it' },
  ],
  errors: {},
};

function draw(over: Partial<React.ComponentProps<typeof ResetPassword>> = {}) {
  return render(<ResetPassword {...PROPS} {...over} />);
}

beforeEach(() => {
  form = {
    data: {},
    processing: false,
    setData: vi.fn((field: string, value: string) => {
      form.data[field] = value;
    }),
    post: vi.fn(),
  };

  useForm.mockReturnValue(form);
});

describe('Auth/ResetPassword', () => {
  it('seeds the form with the token prop, and draws no field for it', () => {
    draw();

    expect(useForm).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'a-token-nobody-should-see', email: 'someone@piju.test' })
    );
    expect(screen.queryByDisplayValue('a-token-nobody-should-see')).toBeNull();
  });

  it('posts the form to the action the controller built', () => {
    draw();

    fireEvent.click(screen.getByTestId('reset-password-submit'));

    expect(form.post).toHaveBeenCalledWith('http://piju.test/reset-password', { preserveScroll: true });
  });

  it('reads the three fields into the form data', () => {
    draw();

    fireEvent.change(screen.getByTestId('reset-password-email'), { target: { value: 'other@piju.test' } });
    fireEvent.change(screen.getByTestId('reset-password-password'), { target: { value: 'hunter2hunter2' } });
    fireEvent.change(screen.getByTestId('reset-password-password-confirmation'), {
      target: { value: 'hunter2hunter2' },
    });

    expect(form.setData).toHaveBeenCalledWith('email', 'other@piju.test');
    expect(form.setData).toHaveBeenCalledWith('password', 'hunter2hunter2');
    expect(form.setData).toHaveBeenCalledWith('password_confirmation', 'hunter2hunter2');
  });

  it('draws the first sentence off the errors page prop', () => {
    draw({ errors: { email: 'That link is no longer valid. Ask for a new one.' } });

    expect(screen.getByRole('alert').textContent).toBe('That link is no longer valid. Ask for a new one.');
  });

  it('draws the back-to-sign-in link as an Inertia Link, not a full load', () => {
    draw();

    const link = screen.getByText('Back to sign in');

    expect(link.getAttribute('href')).toBe('http://piju.test/login');
    expect(link.hasAttribute('data-inertia')).toBe(true);
  });
});
