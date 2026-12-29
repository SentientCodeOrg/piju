/**
 * `WorkspaceStrip`: the phone-only replacement for
 * `resources/views/app/workspace/nav.blade.php` — plan p14 §4.1 deletes that
 * partial with nothing named in its place; this is the place. Draws
 * `chrome.section`'s own rows, foot and picker; computes nothing of its own.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { ChromeSection, ChromeSectionPicker, Lit } from '../../../chrome/types';
import { WorkspaceStrip } from '../WorkspaceStrip';

vi.mock('@inertiajs/react', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-inertia {...rest}>
      {children}
    </a>
  ),
}));

function lit(keys: string[] = []): Lit {
  return { keys: new Set(keys), pins: new Set(), railMore: false, bottomMore: false };
}

function picker(): ChromeSectionPicker {
  return {
    label: 'Workspace',
    showLabel: 'Show',
    action: 'http://piju.test/workspace/people',
    options: [
      { id: 7, name: 'Alpha Org', disabled: false, selected: true },
      { id: 9, name: 'Beta Org', disabled: false, selected: false },
    ],
  };
}

function section(overrides: Partial<ChromeSection> = {}): ChromeSection {
  return {
    key: 'workspace',
    title: 'Collaboration',
    icon: 'fas fa-building',
    backLabel: 'Back to your work',
    backHref: 'http://piju.test/',
    rows: [
      {
        label: null,
        items: [
          {
            key: 'workspace-general',
            id: 'workspace-page-general',
            href: 'http://piju.test/workspace',
            label: 'General',
            icon: 'fas fa-gear',
            inertia: true,
          },
          {
            key: 'workspace-people',
            id: 'workspace-page-people',
            href: 'http://piju.test/workspace/people',
            label: 'People',
            icon: 'fas fa-users',
            inertia: true,
          },
        ],
      },
    ],
    foot: {
      key: 'workspace-new',
      id: 'workspace-page-new',
      href: 'http://piju.test/workspace/new',
      label: 'New workspace',
      icon: 'fas fa-plus',
      inertia: true,
    },
    picker: picker(),
    ...overrides,
  };
}

describe('the workspace bar', () => {
  it('draws the picker and the foot link inside .tasks-workspace-bar', () => {
    const { container } = render(<WorkspaceStrip section={section()} lit={lit()} />);

    const bar = container.querySelector('.tasks-workspace-bar');

    expect(bar).not.toBeNull();
    expect(bar?.querySelector('form.tasks-workspace-picker')).not.toBeNull();
    // `nav.blade.php`'s own id — NOT `workspace-page-new`, which
    // `SectionSidebar.tsx` already draws on the same page (finding 3: two
    // elements answering the same id, one of them `display:none`).
    expect(bar?.querySelector('#workspace-new-link')?.getAttribute('href')).toBe('http://piju.test/workspace/new');
    expect(bar?.querySelector('#workspace-page-new')).toBeNull();
  });

  it('draws no picker when the section carries none — a reader with one workspace', () => {
    const { container } = render(<WorkspaceStrip section={section({ picker: null })} lit={lit()} />);

    expect(container.querySelector('form.tasks-workspace-picker')).toBeNull();
  });

  it('draws nothing at the foot when the section carries none', () => {
    const { container } = render(<WorkspaceStrip section={section({ foot: null })} lit={lit()} />);

    expect(container.querySelector('#workspace-new-link')).toBeNull();
  });

  it("draws the foot as a plain anchor when it is not Inertia's", () => {
    const notInertia = section({ foot: { ...section().foot!, inertia: false } });
    const { container } = render(<WorkspaceStrip section={notInertia} lit={lit()} />);

    const foot = container.querySelector('#workspace-new-link');

    expect(foot?.tagName).toBe('A');
    expect(foot?.getAttribute('data-inertia')).toBeNull();
  });
});

describe('the tab row', () => {
  it('draws one tab per row item, in .tasks-subnav > .uk-subnav', () => {
    render(<WorkspaceStrip section={section()} lit={lit()} />);

    const nav = screen.getByRole('navigation', { name: 'Collaboration' });

    expect(nav.className).toBe('tasks-subnav');
    expect(nav.querySelectorAll('.uk-subnav > li')).toHaveLength(2);
    expect(screen.getByText('General')).toBeTruthy();
    expect(screen.getByText('People')).toBeTruthy();
  });

  it('draws nothing at all — no <nav> — when the section carries no rows (a member, not an admin)', () => {
    const { container } = render(<WorkspaceStrip section={section({ rows: [] })} lit={lit()} />);

    expect(container.querySelector('nav.tasks-subnav')).toBeNull();
  });

  it('lights the tab lit.keys names, as uk-active, and no other', () => {
    const { container } = render(<WorkspaceStrip section={section()} lit={lit(['workspace-people'])} />);

    const items = Array.from(container.querySelectorAll('.uk-subnav > li'));

    expect(items[0]?.className).toBe('');
    expect(items[1]?.className).toBe('uk-active');
  });

  it("gives every row its own `workspace-tab-*` id, distinct from the sidebar's `workspace-page-*` (finding 3)", () => {
    const { container } = render(<WorkspaceStrip section={section()} lit={lit()} />);

    expect(container.querySelector('#workspace-tab-general')?.getAttribute('href')).toBe('http://piju.test/workspace');
    expect(container.querySelector('#workspace-tab-people')?.getAttribute('href')).toBe(
      'http://piju.test/workspace/people'
    );
    expect(container.querySelector('#workspace-page-general')).toBeNull();
    expect(container.querySelector('#workspace-page-people')).toBeNull();
  });

  it('draws an inertia item as a Link and a non-inertia item as a plain anchor', () => {
    const mixed = section({
      rows: [
        {
          label: null,
          items: [
            { ...section().rows[0]!.items[0]!, inertia: true },
            { ...section().rows[0]!.items[1]!, inertia: false },
          ],
        },
      ],
    });

    render(<WorkspaceStrip section={mixed} lit={lit()} />);

    expect(screen.getByText('General').closest('a')?.hasAttribute('data-inertia')).toBe(true);
    expect(screen.getByText('People').closest('a')?.hasAttribute('data-inertia')).toBe(false);
  });
});
