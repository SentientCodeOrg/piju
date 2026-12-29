/**
 * What the server cannot decide about the app-confirm screen: that "allow"
 * and "deny" are two separate posts to the same action, distinguished only by
 * which `useForm` fired — `AppSignInController::decide()`'s whole test is
 * `$request->input('decision') !== 'allow'`.
 *
 * ⚠️ `useForm` IS MOCKED PER CALL, NOT ONCE. `Login.test.tsx`'s mock returns
 * ONE shared object for every call, which is right there because that screen
 * holds one form; this screen holds two, and a shared mock would make
 * `allow.post` and `deny.post` the same spy, unable to tell which button was
 * actually pressed. `useForm.mockImplementation` branches on the initial
 * `decision` value instead.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import AppConfirm from '../AppConfirm';

const { useForm } = vi.hoisted(() => ({ useForm: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ useForm }));

interface FormState {
  processing: boolean;
  post: ReturnType<typeof vi.fn>;
  setData?: ReturnType<typeof vi.fn>;
}

let allowForm: FormState;
let denyForm: FormState;

const PROPS: React.ComponentProps<typeof AppConfirm> = {
  title: 'Connect an app',
  lead: 'An app is asking to connect to your account',
  brand: { name: 'PiJu', markSrc: '/assets/img/logo-square.svg' },
  action: 'http://piju.test/login/app/confirm',
  accountLine: 'You are signed in as Phone Owner.',
  grants: 'If you allow this, the app will be able to read and change your tasks.',
  labels: { allow: 'Connect the app', deny: 'Not now', language: 'Language' },
  note: 'You can remove a connected app at any time under Settings, Security.',
  foot: { notice: '© 2026', holder: 'Sentient Code', href: 'https://sentientcode.org' },
  status: null,
  langs: [{ code: 'en', name: 'English', current: true, href: 'http://piju.test/login/app/confirm?lang=en' }],
};

function draw(over: Partial<React.ComponentProps<typeof AppConfirm>> = {}) {
  return render(<AppConfirm {...PROPS} {...over} />);
}

beforeEach(() => {
  allowForm = { processing: false, post: vi.fn() };
  denyForm = { processing: false, post: vi.fn() };

  allowForm.setData = vi.fn();

  useForm.mockImplementation((initial: { decision: string }) =>
    initial.decision === 'allow' ? allowForm : denyForm
  );
});

describe('Auth/AppConfirm', () => {
  it('posts the allow form when the allow button is pressed', () => {
    draw();

    fireEvent.click(screen.getByTestId('app-confirm-allow'));

    expect(allowForm.post).toHaveBeenCalledWith(PROPS.action, { preserveScroll: true });
    expect(denyForm.post).not.toHaveBeenCalled();
  });

  it('posts the deny form when the deny button is pressed', () => {
    draw();

    fireEvent.click(screen.getByTestId('app-confirm-deny'));

    expect(denyForm.post).toHaveBeenCalledWith(PROPS.action, { preserveScroll: true });
    expect(allowForm.post).not.toHaveBeenCalled();
  });

  it('draws the account line, the grants sentence and the foot note', () => {
    draw();

    expect(screen.getByTestId('app-confirm-account').textContent).toBe('You are signed in as Phone Owner.');
    expect(screen.getByText(PROPS.note)).toBeTruthy();
    expect(screen.getByText('Sentient Code').getAttribute('href')).toBe('https://sentientcode.org');
  });

  it('offers no people box on the phone handoff', () => {
    draw();

    expect(screen.queryByTestId('app-confirm-people')).toBeNull();
  });

  it('draws the people box off, and ticking it puts people=true on the allow form', () => {
    draw({ people: { label: 'Manage people', hint: 'May add members.' } });

    const row = screen.getByTestId('app-confirm-people');
    expect(row.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText('May add members.')).toBeTruthy();

    fireEvent.click(row);

    expect(allowForm.setData).toHaveBeenCalledWith('people', true);
    expect(useForm).toHaveBeenCalledWith({ decision: 'allow', people: false });
  });
});
