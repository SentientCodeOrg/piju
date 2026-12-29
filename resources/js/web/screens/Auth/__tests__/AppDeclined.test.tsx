/**
 * The refusal page has no transport at all — no `useForm` to mock, nothing to
 * post. What is worth pinning is that the body sentence and the copyright
 * foot arrive as props, and the tab is corrected on mount.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import AppDeclined from '../AppDeclined';

const PROPS: React.ComponentProps<typeof AppDeclined> = {
  title: 'Nothing was shared',
  lead: 'Nothing was shared',
  brand: { name: 'PiJu', markSrc: '/assets/img/logo-square.svg' },
  body: 'The app was not connected and has no access to your account. You can close this window.',
  labels: { language: 'Language' },
  foot: { notice: '© 2026', holder: 'Sentient Code', href: 'https://sentientcode.org' },
  status: null,
  langs: [],
};

function draw(over: Partial<React.ComponentProps<typeof AppDeclined>> = {}) {
  return render(<AppDeclined {...PROPS} {...over} />);
}

describe('Auth/AppDeclined', () => {
  it('draws the body sentence', () => {
    draw();

    expect(screen.getByText(/You can close this window/)).toBeTruthy();
  });

  it('corrects the document title', () => {
    draw();

    expect(document.title).toBe('Nothing was shared · PiJu');
  });

  it('draws the copyright foot as a real link', () => {
    draw();

    expect(screen.getByText('Sentient Code').getAttribute('href')).toBe('https://sentientcode.org');
  });
});
