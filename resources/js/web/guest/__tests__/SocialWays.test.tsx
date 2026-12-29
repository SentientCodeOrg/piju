/**
 * The social sign-in buttons: one link per configured provider, the "or"
 * rule between them and the form, and nothing at all when none is
 * configured.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { SocialWays } from '../SocialWays';

describe('SocialWays', () => {
  it('draws a real link per configured provider, with the composed label', () => {
    render(
      <SocialWays
        orLabel="or"
        ways={[
          { slug: 'google', label: 'Continue with Google', href: '/auth/social/google' },
          { slug: 'apple', label: 'Continue with Apple', href: '/auth/social/apple' },
        ]}
      />
    );

    const google = screen.getByText('Continue with Google');
    expect(google.tagName).toBe('A');
    expect(google.getAttribute('href')).toBe('/auth/social/google');
    expect(google.id).toBe('social-google');

    expect(screen.getByText('Continue with Apple').getAttribute('href')).toBe('/auth/social/apple');
    expect(screen.getByText('or')).toBeTruthy();
  });

  it('draws each provider\'s own mark, decorative, without changing the label', () => {
    render(
      <SocialWays
        orLabel="or"
        ways={[
          { slug: 'google', label: 'Continue with Google', href: '/auth/social/google' },
          { slug: 'apple', label: 'Continue with Apple', href: '/auth/social/apple' },
        ]}
      />
    );

    const google = screen.getByText('Continue with Google');
    const googleIcon = google.querySelector('svg');
    expect(googleIcon).toBeTruthy();
    expect(googleIcon?.getAttribute('aria-hidden')).toBe('true');
    expect(googleIcon?.querySelectorAll('path').length).toBe(4); // Google's four-colour "G"

    const apple = screen.getByText('Continue with Apple');
    const appleIcon = apple.querySelector('svg');
    expect(appleIcon).toBeTruthy();
    expect(appleIcon?.getAttribute('aria-hidden')).toBe('true');

    // The label text itself is unchanged — the icon is additional markup, not a rewrite.
    expect(google.textContent).toBe('Continue with Google');
    expect(apple.textContent).toBe('Continue with Apple');
  });

  // ⚠️ THE WORD ALONE IS NOT THE RULE. `.social-or` drew its two hairlines as
  // `::before`/`::after`, which an inline style object cannot express — ported
  // as declarations only, "OR" ends up flush left with a stray gap after it
  // and nothing saying the form and these buttons are alternatives. Every
  // other test here renders `ways: []`, where this component draws nothing at
  // all, which is exactly why the loss went unseen.
  it('draws a rule either side of the word', () => {
    const { container } = render(
      <SocialWays
        orLabel="or"
        ways={[{ slug: 'google', label: 'Continue with Google', href: '/auth/social/google' }]}
      />
    );

    const rules = container.querySelectorAll('p > span[aria-hidden="true"]');

    expect(rules.length).toBe(2);

    rules.forEach((rule) => {
      const style = (rule as HTMLElement).style;

      expect(style.flex).toBe('1 1 0%');
      expect(style.height).toBe('1px');
      expect(style.background).toContain('--line');
    });
  });

  it('renders nothing when no provider is configured', () => {
    const { container } = render(<SocialWays orLabel="or" ways={[]} />);

    expect(container.innerHTML).toBe('');
  });
});
