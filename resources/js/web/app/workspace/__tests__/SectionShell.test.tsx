/**
 * `SectionShell`: mounts `WorkspaceStrip` from the shared `chrome` prop when
 * (and only when) the section on screen is the workspace one, lights it the
 * same way `chrome/Shell.tsx` lights `SectionSidebar`, draws the write-refusal
 * error list (plan §7 R3), and wraps its children.
 *
 * ⚠️ `usePage` IS MOCKED, NOT INERTIA — the same choice `Shell.test.tsx` makes
 * for the same reason: this component reads exactly one thing off it, the
 * `chrome` prop.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { chromeFixture } from '../../../chrome/__tests__/fixture';
import { forgetHere } from '../../../chrome/here';
import type { ChromeProps } from '../../../chrome/types';
import { useChrome } from '../../../chrome/useChrome';
import { SectionShell } from '../SectionShell';

let props: { chrome: ChromeProps } = { chrome: chromeFixture() };

vi.mock('@inertiajs/react', () => ({
  usePage: () => ({ props }),
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-inertia {...rest}>
      {children}
    </a>
  ),
}));

function workspaceSection(): ChromeProps['section'] {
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
    picker: null,
  };
}

function Screen({ keys }: { keys?: string[] }): React.ReactElement {
  useChrome('/workspace', 'Collaboration', keys);

  return (
    <SectionShell>
      <p>the screen's own content</p>
    </SectionShell>
  );
}

beforeEach(() => {
  forgetHere();
  props = { chrome: chromeFixture() };
});

afterEach(() => {
  forgetHere();
});

describe('the phone strip', () => {
  it('mounts WorkspaceStrip when the section is the workspace one', () => {
    props = { chrome: chromeFixture({ rail: null, bottom: null, section: workspaceSection() }) };

    render(<Screen keys={['workspace-general']} />);

    expect(document.querySelector('.tasks-workspace-bar')).not.toBeNull();
    expect(screen.getByText('General')).toBeTruthy();
  });

  it('mounts nothing when there is no section at all — an ordinary work surface', () => {
    render(<Screen />);

    expect(document.querySelector('.tasks-workspace-bar')).toBeNull();
    expect(document.querySelector('.tasks-subnav')).toBeNull();
  });

  it('mounts nothing on the system section — the strip is the workspace one only', () => {
    props = {
      chrome: chromeFixture({
        rail: null,
        bottom: null,
        section: { ...workspaceSection()!, key: 'system' },
      }),
    };

    render(<Screen />);

    expect(document.querySelector('.tasks-workspace-bar')).toBeNull();
  });

  it("lights the tab the screen's own useChrome() key names", () => {
    props = { chrome: chromeFixture({ rail: null, bottom: null, section: workspaceSection() }) };

    render(<Screen keys={['workspace-general']} />);

    // `WorkspaceStrip` draws its OWN `workspace-tab-*` id, not the sidebar's
    // `workspace-page-*` (`item.id` above) — see that file's own docblock,
    // work surfaces page 14 fix batch finding 3: both are in the document at
    // once, so the two must not share an id.
    const item = document.querySelector('#workspace-tab-general');

    expect(item?.getAttribute('aria-current')).toBe('page');
    expect(document.querySelector('#workspace-page-general')).toBeNull();
  });

  it('always renders the children, section or not', () => {
    render(<Screen />);

    expect(screen.getByText("the screen's own content")).toBeTruthy();
  });
});

describe('the error list', () => {
  it('draws nothing when no errors prop is given', () => {
    render(
      <SectionShell>
        <p>content</p>
      </SectionShell>
    );

    expect(document.querySelector('[data-workspace-errors]')).toBeNull();
  });

  it('draws nothing for an empty errors map', () => {
    render(
      <SectionShell errors={{}}>
        <p>content</p>
      </SectionShell>
    );

    expect(document.querySelector('[data-workspace-errors]')).toBeNull();
  });

  it('draws every message from every field, flattened', () => {
    render(
      <SectionShell errors={{ name: ['Name is required'], plan: ['Choose a plan', 'Or keep the current one'] }}>
        <p>content</p>
      </SectionShell>
    );

    const list = document.querySelector('[data-workspace-errors]');
    const items = list?.querySelectorAll('li') ?? [];

    expect(items).toHaveLength(3);
    expect(list?.textContent).toContain('Name is required');
    expect(list?.textContent).toContain('Choose a plan');
    expect(list?.textContent).toContain('Or keep the current one');
  });
});
