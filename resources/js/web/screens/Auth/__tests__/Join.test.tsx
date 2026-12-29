/**
 * The one screen on this host that has to cross the split with a plain
 * `<a href>` rather than a `<Link>` — see `Join.tsx`'s own header. No
 * `useForm` here either: this screen only ever navigates away.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import Join from '../Join';

const PROPS: React.ComponentProps<typeof Join> = {
  title: 'Join a workspace',
  lead: 'You have been invited to Invited Org',
  brand: { name: 'PiJu', markSrc: '/assets/img/logo-square.svg' },
  body: 'Sign in to accept it. If you do not have an account yet, register first — you will be brought back here.',
  signIn: { label: 'Sign in', href: 'http://piju.test/login' },
  registerPrompt: {
    note: 'No account yet?',
    label: 'Register',
    href: 'http://piju.test/register',
  },
  labels: { language: 'Language' },
  foot: { notice: '© 2026', holder: 'Sentient Code', href: 'https://sentientcode.org' },
  status: null,
  langs: [],
};

function draw(over: Partial<React.ComponentProps<typeof Join>> = {}) {
  return render(<Join {...PROPS} {...over} />);
}

describe('Auth/Join', () => {
  it('draws the sign-in link as a real, full-load anchor', () => {
    draw();

    const link = screen.getByText('Sign in') as HTMLAnchorElement;
    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe('http://piju.test/login');
  });

  it('draws the register prompt beside the sign-in link', () => {
    draw();

    expect(screen.getByText('No account yet?')).toBeTruthy();
    expect(screen.getByText('Register').getAttribute('href')).toBe('http://piju.test/register');
  });

  it('draws neither the sign-in link nor the register prompt for a used or expired invitation', () => {
    draw({
      body: 'Somebody has already joined with this link.',
      signIn: null,
      registerPrompt: null,
    });

    expect(screen.queryByText('Sign in')).toBeNull();
    expect(screen.queryByText('No account yet?')).toBeNull();
  });

  it('always draws the copyright foot as a real link', () => {
    draw({ signIn: null, registerPrompt: null });

    expect(screen.getByText('Sentient Code').getAttribute('href')).toBe('https://sentientcode.org');
  });

  it('corrects the document title', () => {
    draw();

    expect(document.title).toBe('Join a workspace · PiJu');
  });
});
