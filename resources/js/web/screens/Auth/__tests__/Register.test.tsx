/**
 * What the server cannot decide about the register screen: that the form
 * posts the reader's draft to the action the controller built, that the
 * browser's own time zone rides with it under the Blade form's own field
 * name, that the error line comes off the `errors` PAGE prop, and that the
 * sign-in link is drawn as an Inertia `<Link>` rather than a full load.
 *
 * ⚠️ `useForm` IS MOCKED THE WAY `Login.test.tsx` MOCKS IT — a plain object
 * standing in for the hook's return value. `Link` is mocked too, the way
 * `UserMenu.test.tsx` mocks it, since both live on `@inertiajs/react`.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import Register from '../Register';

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

const PROPS: React.ComponentProps<typeof Register> = {
  title: 'Create an account',
  lead: 'Somewhere for your work to live.',
  brand: { name: 'PiJu', markSrc: '/assets/img/logo-square.svg' },
  action: 'http://piju.test/register',
  fullName: '',
  email: '',
  labels: {
    fullName: 'Your name',
    email: 'Email',
    password: 'Password',
    reveal: 'Show',
    hide: 'Hide',
    confirmPassword: 'Confirm the password',
    submit: 'Create an account',
    language: 'Language',
  },
  social: {
    orLabel: 'or',
    ways: [{ slug: 'google', label: 'Continue with Google', href: 'http://piju.test/register/google' }],
  },
  loginHref: 'http://piju.test/login',
  alreadyHaveAccount: 'Already have an account?',
  signInLabel: 'Sign in',
  foot: { notice: '© 2026', holder: 'Sentient Code', href: 'https://sentientcode.org' },
  status: null,
  langs: [
    { code: 'en', name: 'English', current: true, href: 'http://piju.test/register?lang=en' },
    { code: 'it', name: 'Italiano', current: false, href: 'http://piju.test/register?lang=it' },
  ],
  errors: {},
};

function draw(over: Partial<React.ComponentProps<typeof Register>> = {}) {
  return render(<Register {...PROPS} {...over} />);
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

describe('Auth/Register', () => {
  it('posts the form to the action the controller built', () => {
    draw();

    fireEvent.click(screen.getByTestId('register-submit'));

    expect(form.post).toHaveBeenCalledWith('http://piju.test/register', { preserveScroll: true });
  });

  it('puts the browser time zone into the form data', async () => {
    draw();

    await waitFor(() => expect(form.setData).toHaveBeenCalledWith('timezone', expect.any(String)));
  });

  it('reads the four fields into the Blade form field names, snake_case throughout', () => {
    draw();

    fireEvent.change(screen.getByTestId('register-full-name'), { target: { value: 'New Person' } });
    fireEvent.change(screen.getByTestId('register-email'), { target: { value: 'new@piju.test' } });
    fireEvent.change(screen.getByTestId('register-password'), { target: { value: 'hunter2hunter2' } });
    fireEvent.change(screen.getByTestId('register-password-confirmation'), {
      target: { value: 'hunter2hunter2' },
    });

    expect(form.setData).toHaveBeenCalledWith('full_name', 'New Person');
    expect(form.setData).toHaveBeenCalledWith('email', 'new@piju.test');
    expect(form.setData).toHaveBeenCalledWith('password', 'hunter2hunter2');
    expect(form.setData).toHaveBeenCalledWith('password_confirmation', 'hunter2hunter2');
  });

  it('draws the first sentence off the errors page prop', () => {
    draw({ errors: { email: 'The email has already been taken.' } });

    expect(screen.getByRole('alert').textContent).toBe('The email has already been taken.');
  });

  it('draws the sign-in link as an Inertia Link, not a full load', () => {
    draw();

    const link = screen.getByText('Sign in');

    expect(link.getAttribute('href')).toBe('http://piju.test/login');
    expect(link.hasAttribute('data-inertia')).toBe(true);
  });

  it('draws the social buttons and the language switch as real anchors', () => {
    draw();

    expect(screen.getByText('Continue with Google').getAttribute('href')).toBe(
      'http://piju.test/register/google'
    );
    expect(screen.getByText('Italiano').getAttribute('href')).toBe('http://piju.test/register?lang=it');
  });
});
