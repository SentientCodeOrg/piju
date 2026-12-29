/**
 * What the server cannot decide about the forgot-password screen: that the
 * form posts to the action the controller built, that the error line comes
 * off the `errors` page prop, and that the "back to sign in" link is an
 * Inertia `<Link>` rather than a full load.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ForgotPassword from '../ForgotPassword';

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

const PROPS: React.ComponentProps<typeof ForgotPassword> = {
  title: 'Forgotten password',
  lead: 'Give us the address you sign in with and we will send a link.',
  brand: { name: 'PiJu', markSrc: '/assets/img/logo-square.svg' },
  action: 'http://piju.test/forgot-password',
  email: '',
  labels: {
    email: 'Email',
    submit: 'Send the link',
    language: 'Language',
  },
  loginHref: 'http://piju.test/login',
  backToSignInLabel: 'Back to sign in',
  foot: { notice: '© 2026', holder: 'Sentient Code', href: 'https://sentientcode.org' },
  status: null,
  langs: [
    { code: 'en', name: 'English', current: true, href: 'http://piju.test/forgot-password?lang=en' },
    { code: 'it', name: 'Italiano', current: false, href: 'http://piju.test/forgot-password?lang=it' },
  ],
  errors: {},
};

function draw(over: Partial<React.ComponentProps<typeof ForgotPassword>> = {}) {
  return render(<ForgotPassword {...PROPS} {...over} />);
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

describe('Auth/ForgotPassword', () => {
  it('posts the form to the action the controller built', () => {
    draw();

    fireEvent.click(screen.getByTestId('forgot-password-submit'));

    expect(form.post).toHaveBeenCalledWith('http://piju.test/forgot-password', { preserveScroll: true });
  });

  it('reads the field into the form data', () => {
    draw();

    fireEvent.change(screen.getByTestId('forgot-password-email'), { target: { value: 'a@b.test' } });

    expect(form.setData).toHaveBeenCalledWith('email', 'a@b.test');
  });

  it('draws the first sentence off the errors page prop', () => {
    draw({ errors: { email: 'We could not find an account with that address.' } });

    expect(screen.getByRole('alert').textContent).toBe('We could not find an account with that address.');
  });

  it('draws the flashed status as the notice, whether or not the address exists', () => {
    draw({
      status: 'If that address has an account here, a link is on its way. It is good for an hour.',
    });

    expect(screen.getByTestId('forgot-password-notice').textContent).toBe(
      'If that address has an account here, a link is on its way. It is good for an hour.'
    );
  });

  it('draws the back-to-sign-in link as an Inertia Link, not a full load', () => {
    draw();

    const link = screen.getByText('Back to sign in');

    expect(link.getAttribute('href')).toBe('http://piju.test/login');
    expect(link.hasAttribute('data-inertia')).toBe(true);
  });
});
