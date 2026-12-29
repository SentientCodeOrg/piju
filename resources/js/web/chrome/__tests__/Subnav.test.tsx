/**
 * The module's own tab strip: one tab per entry, lit by `lit.keys`.
 */

import { render } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Subnav } from '../Subnav';
import type { Lit } from '../types';
import { systemChromeFixture } from './fixture';

vi.mock('@inertiajs/react', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-inertia {...rest}>
      {children}
    </a>
  ),
}));

const NO_LIT: Lit = { keys: new Set(), pins: new Set(), railMore: false, bottomMore: false };
const { subnav } = systemChromeFixture().bar;

describe('Subnav', () => {
  it('draws one tab per entry, each carrying data-nav-key and its label', () => {
    const { container } = render(<Subnav tabs={subnav} lit={NO_LIT} />);

    expect(container.querySelectorAll('[data-nav-key]').length).toBe(subnav.length);

    subnav.forEach((tab) => {
      expect(container.querySelector(`[data-nav-key="${tab.key}"]`)?.textContent).toContain(tab.label);
    });
  });

  it('draws an inertia tab as a Link and the others as plain anchors', () => {
    const { container } = render(<Subnav tabs={subnav} lit={NO_LIT} />);

    subnav.forEach((tab) => {
      const el = container.querySelector(`[data-nav-key="${tab.key}"]`);
      expect(el?.hasAttribute('data-inertia')).toBe(tab.inertia);
    });
  });

  it('lights the tab lit.keys names and no other', () => {
    // The store, not the server, says which tab: light one the server's own
    // `chrome.active` fallback would not name and expect only that one lit.
    const lit: Lit = { ...NO_LIT, keys: new Set(['system-audit']) };

    const { container } = render(<Subnav tabs={subnav} lit={lit} />);

    const litTab = container.querySelector('[data-nav-key="system-audit"]');
    const otherTab = container.querySelector('[data-nav-key="system-users"]');

    expect(litTab?.className).toContain('active');
    expect(litTab?.getAttribute('aria-current')).toBe('page');

    expect(otherTab?.className ?? '').not.toContain('active');
    expect(otherTab?.hasAttribute('aria-current')).toBe(false);
  });
});
