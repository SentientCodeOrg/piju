/**
 * The challenge container: four posts to three URLs, two independent
 * `trust_device` values, and the `recovery` flag that decides which verifier
 * the controller reaches for.
 *
 * ⚠️ `useForm` IS MOCKED BY WHAT IT WAS ASKED FOR, NOT BY CALL ORDER. The
 * screen calls it four times — the code form, the recovery form, and the two
 * bodiless posts (mail a code, cancel) — and a counter would drift the moment a
 * state change re-ran them. The two four-field forms are told apart by their
 * `recovery` seed, which is the same field the server branches on; the two
 * bodiless ones share a spy and are told apart by the URL they post to, which
 * is the only thing that differs about them.
 *
 * ⚠️ AND `trust_device` IS ASSERTED AS THE WORD `yes`. `TwoFactorChallengeTest
 * ::test_the_challenge_page_names_nobody` searches the response for
 * `value="<id>"`; a checkbox reading `value="1"` matched that for user 1, which
 * is why the Blade said `yes` and why the port kept the wire value.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import TwoFactorChallenge from '../TwoFactorChallenge';

const { useForm } = vi.hoisted(() => ({ useForm: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ useForm }));

interface FormState {
  data: Record<string, string>;
  processing: boolean;
  setData: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
}

function newForm(): FormState {
  const form: FormState = {
    data: {},
    processing: false,
    setData: vi.fn((field: string, value: string) => {
      form.data[field] = value;
    }),
    post: vi.fn(),
  };

  return form;
}

let code: FormState;
let recovery: FormState;
let bodiless: FormState;

const PROPS: React.ComponentProps<typeof TwoFactorChallenge> = {
  title: 'Two-factor authentication',
  lead: 'Enter the code to finish signing in.',
  brand: { name: 'PiJu', markSrc: '/assets/img/logo-square.svg' },
  action: 'http://piju.test/two-factor-challenge',
  emailAction: 'http://piju.test/two-factor-challenge/email',
  cancelAction: 'http://piju.test/two-factor-challenge/cancel',
  labels: {
    code: 'Code',
    codePlaceholder: '123456',
    trustDevice: 'Do not ask for a code on this device again',
    submit: 'Continue',
    cancel: 'Sign in as somebody else',
    useRecovery: 'Use a recovery code instead',
    recovery: 'Recovery code',
    recoveryPlaceholder: 'xxxxx-xxxxx',
    language: 'Language',
  },
  sendCode: 'Email a code to 2f******@piju.test',
  recoveryOffered: true,
  foot: { notice: '© 2026', holder: 'Sentient Code', href: 'https://sentientcode.org' },
  status: null,
  langs: [
    { code: 'en', name: 'English', current: true, href: 'http://piju.test/two-factor-challenge?lang=en' },
    { code: 'it', name: 'Italiano', current: false, href: 'http://piju.test/two-factor-challenge?lang=it' },
  ],
  errors: {},
};

function draw(over: Partial<React.ComponentProps<typeof TwoFactorChallenge>> = {}) {
  return render(<TwoFactorChallenge {...PROPS} {...over} />);
}

beforeEach(() => {
  code = newForm();
  recovery = newForm();
  bodiless = newForm();

  useForm.mockImplementation((initial: Record<string, string>) => {
    if (Object.keys(initial).length === 0) return bodiless;

    return initial.recovery === '1' ? recovery : code;
  });
});

describe('Auth/TwoFactorChallenge', () => {
  it('posts the code to the challenge URL', () => {
    draw();

    fireEvent.change(screen.getByTestId('two-factor-code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByTestId('two-factor-submit'));

    expect(code.setData).toHaveBeenCalledWith('code', '123456');
    expect(code.post).toHaveBeenCalledWith('http://piju.test/two-factor-challenge', { preserveScroll: true });
  });

  it('sends trust_device as the word yes, and as an empty string when it is off again', () => {
    draw();

    fireEvent.click(screen.getByTestId('two-factor-trust'));
    expect(code.setData).toHaveBeenCalledWith('trust_device', 'yes');

    fireEvent.click(screen.getByTestId('two-factor-trust'));
    expect(code.setData).toHaveBeenCalledWith('trust_device', '');
  });

  it('gives the recovery form its own trust_device and leaves the first form alone', () => {
    draw();

    fireEvent.click(screen.getByTestId('two-factor-recovery-summary'));
    fireEvent.click(screen.getByTestId('two-factor-recovery-trust'));
    fireEvent.change(screen.getByTestId('two-factor-recovery-code'), { target: { value: 'aaaaa-bbbbb' } });
    fireEvent.click(screen.getByTestId('two-factor-recovery-submit'));

    expect(recovery.setData).toHaveBeenCalledWith('trust_device', 'yes');
    expect(recovery.setData).toHaveBeenCalledWith('code', 'aaaaa-bbbbb');
    expect(recovery.post).toHaveBeenCalledWith('http://piju.test/two-factor-challenge', { preserveScroll: true });

    expect(code.setData).not.toHaveBeenCalledWith('trust_device', 'yes');
    expect(code.post).not.toHaveBeenCalled();
  });

  it('seeds the recovery form with the flag the controller branches on', () => {
    draw();

    expect(useForm).toHaveBeenCalledWith(
      expect.objectContaining({ recovery: '1' })
    );
    expect(useForm).toHaveBeenCalledWith(
      expect.objectContaining({ recovery: '' })
    );
  });

  it('puts the browser time zone on both forms', () => {
    draw();

    expect(code.setData).toHaveBeenCalledWith('timezone', expect.any(String));
    expect(recovery.setData).toHaveBeenCalledWith('timezone', expect.any(String));
  });

  it('mails a code and cancels through the two bodiless posts', () => {
    draw();

    fireEvent.click(screen.getByTestId('two-factor-send-code'));
    expect(bodiless.post).toHaveBeenCalledWith('http://piju.test/two-factor-challenge/email', { preserveScroll: true });

    fireEvent.click(screen.getByTestId('two-factor-cancel'));
    expect(bodiless.post).toHaveBeenCalledWith('http://piju.test/two-factor-challenge/cancel');
  });

  it('draws no mail button where email is not one of this account methods', () => {
    draw({ sendCode: null });

    expect(screen.queryByTestId('two-factor-send-code')).toBeNull();
  });

  it('draws no recovery block where this account has no recovery codes', () => {
    draw({ recoveryOffered: false });

    expect(screen.queryByTestId('two-factor-recovery-summary')).toBeNull();
  });

  it('draws the first errors sentence and the flashed status', () => {
    draw({ errors: { code: 'That code is not right.' }, status: 'A code is on its way.' });

    expect(screen.getByRole('alert').textContent).toBe('That code is not right.');
    expect(screen.getByTestId('two-factor-notice').textContent).toBe('A code is on its way.');
  });

  /**
   * ⚠️ THE INVARIANT THE BLADE'S OWN DOCBLOCK NAMED. Nothing on this screen may
   * say who is being asked; the address that does appear is the masked one the
   * controller folded into the sentence, and there is no user id in any prop.
   */
  it('names nobody', () => {
    const { container } = draw();

    expect(container.textContent).toContain('2f******@piju.test');
    expect(container.innerHTML).not.toContain('name="user');
  });
});
