/**
 * What the server cannot decide about the sign-in screen: that the form posts
 * the reader's draft to the action the controller built, that the browser's own
 * time zone rides with it, that the error line comes off the `errors` PAGE prop
 * rather than the form's own bag, that the passkey button is drawn only after
 * the browser has been asked whether it can run a ceremony, and that the two
 * foot links are Inertia `<Link>`s rather than full loads.
 *
 * ⚠️ `useForm` IS MOCKED THE WAY `System/__tests__/Mailbox.test.tsx` MOCKS IT:
 * a plain object standing in for the hook's return value, with `setData` and
 * `post` as spies this file inspects. `Link` is mocked too, the way
 * `Register.test.tsx` mocks it, since both live on `@inertiajs/react`.
 * `./passkeys` is mocked for a third reason — WebAuthn has no jsdom.
 *
 * ⚠️ NO CEREMONY HERE EVER SUCCEEDS, ON PURPOSE. The success path ends at
 * `window.location.href = …`, which jsdom refuses to perform; what is worth
 * pinning is the two failure sentences and the silence of an automatic start,
 * and all three are reachable without navigating.
 */

import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import Login from '../Login';

const { useForm } = vi.hoisted(() => ({ useForm: vi.fn() }));
const { canSignIn, signIn } = vi.hoisted(() => ({ canSignIn: vi.fn(), signIn: vi.fn() }));

vi.mock('@inertiajs/react', () => ({
  useForm,
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-inertia {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('../passkeys', () => ({ canSignIn, signIn }));

interface FormState {
  data: Record<string, string>;
  processing: boolean;
  setData: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
}

let form: FormState;

const PROPS: React.ComponentProps<typeof Login> = {
  title: 'Sign in',
  lead: 'Sign in to your workspace.',
  brand: { name: 'PiJu', markSrc: '/assets/img/logo-square.svg' },
  action: 'http://piju.test/login',
  email: '',
  labels: {
    email: 'Email',
    password: 'Password',
    reveal: 'Show',
    hide: 'Hide',
    remember: 'Keep me signed in',
    submit: 'Sign in',
    language: 'Language',
  },
  passkey: {
    label: 'Use a passkey',
    failed: 'That did not work.',
    cancelled: 'Cancelled.',
    autostart: false,
    optionsUrl: 'http://piju.test/passkey/options',
    loginUrl: 'http://piju.test/passkey/login',
  },
  social: {
    orLabel: 'or',
    ways: [{ slug: 'google', label: 'Continue with Google', href: 'http://piju.test/login/google' }],
  },
  links: [
    { key: 'forgot', label: 'Forgotten your password?', href: 'http://piju.test/forgot-password' },
    { key: 'register', label: 'Create an account', href: 'http://piju.test/register' },
  ],
  foot: { notice: '© 2026', holder: 'Sentient Code', href: 'https://sentientcode.org' },
  status: null,
  langs: [
    { code: 'en', name: 'English', current: true, href: 'http://piju.test/login?lang=en' },
    { code: 'it', name: 'Italiano', current: false, href: 'http://piju.test/login?lang=it' },
  ],
  errors: {},
};

function draw(over: Partial<React.ComponentProps<typeof Login>> = {}) {
  return render(<Login {...PROPS} {...over} />);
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
  canSignIn.mockReturnValue(false);
  signIn.mockResolvedValue({ ok: false, cancelled: true });
});

describe('Auth/Login', () => {
  it('posts the form to the action the controller built', () => {
    draw();

    fireEvent.click(screen.getByTestId('sign-in-submit'));

    expect(form.post).toHaveBeenCalledWith('http://piju.test/login', { preserveScroll: true });
  });

  it('puts the browser time zone into the form data', async () => {
    draw();

    await waitFor(() => expect(form.setData).toHaveBeenCalledWith('timezone', expect.any(String)));
  });

  it('sends the Blade form values for remember, not a JSON boolean', () => {
    draw();

    fireEvent.click(screen.getByText('Keep me signed in'));
    expect(form.setData).toHaveBeenCalledWith('remember', '1');

    fireEvent.click(screen.getByText('Keep me signed in'));
    expect(form.setData).toHaveBeenCalledWith('remember', '');
  });

  it('draws the first sentence off the errors page prop', () => {
    draw({ errors: { email: 'Those details do not match an account.' } });

    expect(screen.getByRole('alert').textContent).toBe('Those details do not match an account.');
  });

  it('draws the flashed status as the notice', () => {
    draw({ status: 'Your password has been changed.' });

    expect(screen.getByTestId('sign-in-notice').textContent).toBe('Your password has been changed.');
  });

  it('draws the social buttons and the language switch as real anchors', () => {
    draw();

    expect(screen.getByText('Continue with Google').getAttribute('href')).toBe('http://piju.test/login/google');
    expect(screen.getByText('Italiano').getAttribute('href')).toBe('http://piju.test/login?lang=it');
  });

  it('draws the two foot links as Inertia Links, not a full load', () => {
    draw();

    const forgot = screen.getByText('Forgotten your password?');

    expect(forgot.getAttribute('href')).toBe('http://piju.test/forgot-password');
    expect(forgot.hasAttribute('data-inertia')).toBe(true);

    const register = screen.getByText('Create an account');

    expect(register.getAttribute('href')).toBe('http://piju.test/register');
    expect(register.hasAttribute('data-inertia')).toBe(true);
  });

  it('draws no passkey button where the browser cannot run a ceremony', async () => {
    draw();

    await waitFor(() => expect(canSignIn).toHaveBeenCalled());

    expect(screen.queryByTestId('sign-in-passkey')).toBeNull();
    expect(signIn).not.toHaveBeenCalled();
  });

  it('reveals the passkey button once the browser has been checked, and asks the server for options', async () => {
    canSignIn.mockReturnValue(true);

    draw();

    await waitFor(() => expect(screen.getByTestId('sign-in-passkey')).toBeTruthy());

    fireEvent.click(screen.getByTestId('sign-in-passkey'));

    await waitFor(() =>
      expect(signIn).toHaveBeenCalledWith({
        optionsUrl: 'http://piju.test/passkey/options',
        loginUrl: 'http://piju.test/passkey/login',
        timezone: expect.any(String),
        remember: false,
      })
    );

    await waitFor(() => expect(screen.getByTestId('sign-in-passkey-message').textContent).toBe('Cancelled.'));
  });

  it('says the failure sentence when the ceremony failed rather than was cancelled', async () => {
    canSignIn.mockReturnValue(true);
    signIn.mockResolvedValue({ ok: false, cancelled: false });

    draw();

    await waitFor(() => expect(screen.getByTestId('sign-in-passkey')).toBeTruthy());
    fireEvent.click(screen.getByTestId('sign-in-passkey'));

    await waitFor(() => expect(screen.getByTestId('sign-in-passkey-message').textContent).toBe('That did not work.'));
  });

  /**
   * ⚠️ AND IT SAYS NOTHING WHEN IT FAILS. `NotAllowedError` on an automatic
   * start usually means the engine wanted a gesture first; telling somebody who
   * has touched nothing that they cancelled something is worse than silence.
   */
  it('starts the ceremony by itself when the app asked for it, and stays silent when it fails', async () => {
    canSignIn.mockReturnValue(true);

    draw({ passkey: { ...PROPS.passkey, autostart: true } });

    await waitFor(() => expect(signIn).toHaveBeenCalledTimes(1));

    expect(screen.queryByTestId('sign-in-passkey-message')).toBeNull();
  });

  // -------------------------------------------------------- remembering

  it('leaves the social hrefs untouched until the box is ticked, matching what SSR emitted', () => {
    draw();

    expect(screen.getByText('Continue with Google').getAttribute('href')).toBe('http://piju.test/login/google');
  });

  it('ticking the box rewrites the social hrefs with ?remember=1', () => {
    draw();

    fireEvent.click(screen.getByText('Keep me signed in'));

    expect(screen.getByText('Continue with Google').getAttribute('href')).toBe(
      'http://piju.test/login/google?remember=1'
    );
  });

  it('unticking the box after ticking it restores the plain href', () => {
    draw();

    fireEvent.click(screen.getByText('Keep me signed in'));
    fireEvent.click(screen.getByText('Keep me signed in'));

    expect(screen.getByText('Continue with Google').getAttribute('href')).toBe('http://piju.test/login/google');
  });

  it('preserves an existing query string when appending remember', () => {
    draw({
      social: {
        orLabel: 'or',
        ways: [{ slug: 'google', label: 'Continue with Google', href: 'http://piju.test/login/google?foo=bar' }],
      },
    });

    fireEvent.click(screen.getByText('Keep me signed in'));

    const href = screen.getByText('Continue with Google').getAttribute('href') ?? '';
    const url = new URL(href);

    expect(url.searchParams.get('foo')).toBe('bar');
    expect(url.searchParams.get('remember')).toBe('1');
  });

  it('ticking the box passes remember into the passkey ceremony', async () => {
    canSignIn.mockReturnValue(true);

    draw();

    await waitFor(() => expect(screen.getByTestId('sign-in-passkey')).toBeTruthy());

    fireEvent.click(screen.getByText('Keep me signed in'));
    fireEvent.click(screen.getByTestId('sign-in-passkey'));

    await waitFor(() =>
      expect(signIn).toHaveBeenCalledWith({
        optionsUrl: 'http://piju.test/passkey/options',
        loginUrl: 'http://piju.test/passkey/login',
        timezone: expect.any(String),
        remember: true,
      })
    );
  });
});
