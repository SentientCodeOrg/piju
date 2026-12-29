/**
 * The language switch: real links except for the locale that arrives with no
 * address, which is a `<span aria-current>`, and nothing drawn at all for a
 * single-locale deployment.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { LanguageWays } from '../LanguageWays';

describe('LanguageWays', () => {
  it('draws a real link for every locale but the current one', () => {
    render(
      <LanguageWays
        ariaLabel="Language"
        languages={[
          { code: 'en', name: 'English', current: true, href: null },
          { code: 'it', name: 'Italiano', current: false, href: '/login?lang=it' },
          { code: 'es', name: 'Español', current: false, href: '/login?lang=es' },
        ]}
      />
    );

    const it_ = screen.getByText('Italiano');
    expect(it_.tagName).toBe('A');
    expect(it_.getAttribute('href')).toBe('/login?lang=it');
    expect(it_.getAttribute('hreflang')).toBe('it');
    expect(it_.getAttribute('rel')).toBe('nofollow');

    const es = screen.getByText('Español');
    expect(es.getAttribute('href')).toBe('/login?lang=es');
  });

  it('draws the current locale as a span with aria-current, not a link', () => {
    render(
      <LanguageWays
        ariaLabel="Language"
        languages={[
          { code: 'en', name: 'English', current: true, href: null },
          { code: 'it', name: 'Italiano', current: false, href: '/login?lang=it' },
        ]}
      />
    );

    const en = screen.getByText('English');
    expect(en.tagName).toBe('SPAN');
    expect(en.getAttribute('aria-current')).toBe('true');
  });

  // The server is what decides which language has an address
  // (`RendersGuestScreen`): building one for the page you are on and then not
  // drawing it still ships `?lang=en` in the props blob, which is an offer to
  // switch to where you already are. So the missing address IS the signal, and
  // this test would fail if the branch ever went back to reading `current`.
  it('reads the absent address, not the flag, when the two disagree', () => {
    render(
      <LanguageWays
        ariaLabel="Language"
        languages={[
          { code: 'en', name: 'English', current: false, href: null },
          { code: 'it', name: 'Italiano', current: true, href: '/login?lang=it' },
        ]}
      />
    );

    expect(screen.getByText('English').tagName).toBe('SPAN');
    expect(screen.getByText('Italiano').tagName).toBe('A');
  });

  it('replaces an underscore with a hyphen in hreflang', () => {
    render(
      <LanguageWays
        ariaLabel="Language"
        languages={[
          { code: 'en', name: 'English', current: true, href: null },
          { code: 'pt_BR', name: 'Português (Brasil)', current: false, href: '/login?lang=pt_BR' },
        ]}
      />
    );

    expect(screen.getByText('Português (Brasil)').getAttribute('hreflang')).toBe('pt-BR');
  });

  it('renders nothing for a single-locale deployment', () => {
    const { container } = render(
      <LanguageWays ariaLabel="Language" languages={[{ code: 'en', name: 'English', current: true, href: null }]} />
    );

    expect(container.innerHTML).toBe('');
  });

  it('carries the given aria-label on the nav', () => {
    render(
      <LanguageWays
        ariaLabel="Language"
        languages={[
          { code: 'en', name: 'English', current: true, href: null },
          { code: 'it', name: 'Italiano', current: false, href: '/login?lang=it' },
        ]}
      />
    );

    expect(screen.getByRole('navigation', { name: 'Language' })).toBeTruthy();
  });
});
