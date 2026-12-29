/**
 * `SectionSidebar`: the rows it draws, which element an item becomes, and
 * that it lights by `lit.keys` and by nothing the server said.
 *
 * ⚠️ `@inertiajs/react` IS MOCKED THE SAME WAY `Shell.test.tsx` MOCKS IT —
 * `Link` as a plain anchor carrying `data-inertia`, so a test can tell the
 * two elements apart without needing a real Inertia context.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SectionSidebar } from '../SectionSidebar';
import type { ChromeBrand, ChromeSection, ChromeSectionPicker, ChromeUser, Lit } from '../types';

vi.mock('@inertiajs/react', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-inertia {...rest}>
      {children}
    </a>
  ),
}));

const BRAND: ChromeBrand = { wide: '/assets/img/logo.svg', square: '', href: '/', label: 'PiJu' };

const USER: ChromeUser = {
  name: 'Root Person',
  initials: 'RP',
  photo: null,
  workspace: null,
  locales: [{ code: 'en', name: 'English', current: true }],
  themes: [{ value: 'system', label: 'System', current: true }],
  labels: {
    account: 'Account',
    profile: 'Profile',
    security: 'Security',
    appearance: 'Appearance',
    language: 'English',
    theme: 'Theme',
    signOut: 'Sign out',
  },
  urls: {
    profile: { href: 'http://piju.test/account/profile', inertia: false },
    security: { href: 'http://piju.test/account/security', inertia: false },
    appearance: { href: 'http://piju.test/account/appearance', inertia: false },
    language: 'http://piju.test/account/language',
    theme: 'http://piju.test/account/appearance/theme',
    logout: 'http://piju.test/logout',
  },
  csrf: 'token-123',
};

function lit(keys: string[] = []): Lit {
  return { keys: new Set(keys), pins: new Set(), railMore: false, bottomMore: false };
}

function section(overrides: Partial<ChromeSection> = {}): ChromeSection {
  return {
    key: 'system',
    title: 'System',
    icon: 'fas fa-shield-halved',
    backLabel: 'Back to your work',
    backHref: 'http://piju.test/',
    rows: [
      {
        label: null,
        items: [
          {
            key: 'system-usage',
            id: 'system-page-system-usage',
            href: 'http://piju.test/system/usage',
            label: 'Usage',
            icon: 'fas fa-chart-simple',
            inertia: false,
          },
          {
            key: 'system-users',
            id: 'system-page-system-users',
            href: 'http://piju.test/system/users',
            label: 'Users',
            icon: 'fas fa-users-gear',
            inertia: true,
          },
        ],
      },
    ],
    foot: null,
    picker: null,
    ...overrides,
  };
}

function picker(overrides: Partial<ChromeSectionPicker> = {}): ChromeSectionPicker {
  return {
    label: 'Workspace',
    showLabel: 'Show',
    action: 'http://piju.test/workspace/people',
    options: [
      { id: 7, name: 'Alpha Org', disabled: false, selected: true },
      { id: 9, name: 'Beta Org \u2014 you are a member', disabled: false, selected: false },
    ],
    ...overrides,
  };
}

describe('the sidebar shell', () => {
  it('carries the section key and wraps everything in the sticky column', () => {
    const { container } = render(<SectionSidebar section={section()} brand={BRAND} lit={lit()} user={USER} />);

    const aside = container.querySelector('aside.app-sidebar.tasks-section-sidebar');

    expect(aside?.getAttribute('data-section')).toBe('system');
    expect(aside?.querySelector(':scope > .app-sidebar-sticky')).not.toBeNull();
  });

  it('draws the wide mark only when the section carries no square one', () => {
    const { container } = render(<SectionSidebar section={section()} brand={BRAND} lit={lit()} user={USER} />);

    expect(container.querySelector('.app-sidebar-brand-wide')).not.toBeNull();
    expect(container.querySelector('.app-sidebar-brand-square')).toBeNull();
  });

  it('draws the square mark too when brand.square is set', () => {
    const { container } = render(
      <SectionSidebar section={section()} brand={{ ...BRAND, square: '/assets/img/mark.svg' }} lit={lit()} user={USER} />
    );

    expect(container.querySelector('.app-sidebar-brand-square')?.getAttribute('src')).toBe('/assets/img/mark.svg');
  });
});

describe('the back row', () => {
  it('is the first row, before the title', () => {
    const { container } = render(<SectionSidebar section={section()} brand={BRAND} lit={lit()} user={USER} />);

    const sticky = container.querySelector('.app-sidebar-sticky') as HTMLElement;
    const back = sticky.querySelector('.tasks-section-back') as HTMLElement;
    const title = sticky.querySelector('.tasks-section-title') as HTMLElement;

    expect(back).not.toBeNull();
    expect(title).not.toBeNull();
    expect(back.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(back.getAttribute('href')).toBe('http://piju.test/');
    expect(back.getAttribute('data-label')).toBe('Back to your work');
    expect(screen.getByText('Back to your work')).toBeTruthy();
  });

  it('is a plain anchor, never lit, regardless of what lit.keys carries', () => {
    const { container } = render(
      <SectionSidebar section={section()} brand={BRAND} lit={lit(['system', 'system-users'])} user={USER} />
    );

    const back = container.querySelector('.tasks-section-back');

    expect(back?.tagName).toBe('A');
    expect(back?.className).not.toContain('active');
    expect(back?.hasAttribute('data-inertia')).toBe(false);
  });
});

describe('the title', () => {
  it('draws the section icon and title text, and labels the nav with it', () => {
    const { container } = render(<SectionSidebar section={section()} brand={BRAND} lit={lit()} user={USER} />);

    expect(container.querySelector('.app-sidebar-title-icon')?.className).toContain('fa-shield-halved');
    expect(container.querySelector('.app-sidebar-title-text')?.textContent).toBe('System');
    expect(container.querySelector('nav')?.getAttribute('aria-label')).toBe('System');
  });
});

describe('rows and items', () => {
  it('gives each item its id, href and label', () => {
    render(<SectionSidebar section={section()} brand={BRAND} lit={lit()} user={USER} />);

    const usage = document.getElementById('system-page-system-usage');

    expect(usage?.getAttribute('href')).toBe('http://piju.test/system/usage');
    expect(usage?.getAttribute('data-label')).toBe('Usage');
  });

  it('names each icon with a UIkit tooltip only while the sidebar is shut', () => {
    const named = section({
      rows: [
        {
          label: null,
          items: [
            {
              key: 'system-usage',
              id: 'system-page-system-usage',
              href: 'http://piju.test/system/usage',
              label: 'Usage: <b>',
              icon: 'fas fa-chart-simple',
              inertia: false,
            },
          ],
        },
      ],
    });

    const open = render(<SectionSidebar section={named} brand={BRAND} lit={lit()} user={USER} />);

    expect(document.getElementById('system-page-system-usage')?.hasAttribute('data-tip')).toBe(false);
    expect(open.container.querySelector('.tasks-section-back')?.hasAttribute('data-tip')).toBe(false);
    open.unmount();

    const shut = render(<SectionSidebar section={named} brand={BRAND} lit={lit()} user={USER} collapsed />);

    expect(document.getElementById('system-page-system-usage')?.getAttribute('data-tip')).toBe('Usage: <b>');
    expect(shut.container.querySelector('.tasks-section-back')?.getAttribute('data-tip')).toBe('Back to your work');
  });

  it('draws a labelled row with its own heading, and an unlabelled one with none', () => {
    const withLabel = section({
      rows: [
        {
          label: 'Pinned',
          items: [
            {
              key: 'pin-1',
              id: 'account-page-pin-1',
              href: 'http://piju.test/account/pin-1',
              label: 'Pin one',
              icon: 'fas fa-star',
              inertia: false,
            },
          ],
        },
      ],
    });

    const { container } = render(<SectionSidebar section={withLabel} brand={BRAND} lit={lit()} user={USER} />);

    expect(container.querySelector('.app-sidebar-pins-head')?.textContent).toBe('Pinned');
  });

  it('draws no heading li for an unlabelled row', () => {
    const { container } = render(<SectionSidebar section={section()} brand={BRAND} lit={lit()} user={USER} />);

    expect(container.querySelector('.app-sidebar-pins-head')).toBeNull();
  });

  it('lights the row lit.keys names and no other', () => {
    const twoRows = section({
      rows: [
        {
          label: null,
          items: [
            {
              key: 'system-usage',
              id: 'system-page-system-usage',
              href: 'http://piju.test/system/usage',
              label: 'Usage',
              icon: 'fas fa-chart-simple',
              inertia: false,
            },
            {
              key: 'system-users',
              id: 'system-page-system-users',
              href: 'http://piju.test/system/users',
              label: 'Users',
              icon: 'fas fa-users-gear',
              inertia: true,
            },
          ],
        },
      ],
    });

    render(<SectionSidebar section={twoRows} brand={BRAND} lit={lit(['system', 'system-users'])} user={USER} />);

    const usage = document.getElementById('system-page-system-usage');
    const users = document.getElementById('system-page-system-users');

    expect(usage?.className).not.toContain('active');
    expect(usage?.hasAttribute('aria-current')).toBe(false);
    expect(users?.className).toContain('active');
    expect(users?.getAttribute('aria-current')).toBe('page');
  });

  it('draws an inertia item as a Link and a non-inertia item as a plain anchor', () => {
    render(<SectionSidebar section={section()} brand={BRAND} lit={lit()} user={USER} />);

    const usage = document.getElementById('system-page-system-usage');
    const users = document.getElementById('system-page-system-users');

    expect(usage?.hasAttribute('data-inertia')).toBe(false);
    expect(users?.hasAttribute('data-inertia')).toBe(true);
  });
});

describe('the foot', () => {
  it('renders nothing extra when section.foot is null', () => {
    const { container } = render(<SectionSidebar section={section()} brand={BRAND} lit={lit()} user={USER} />);

    expect(container.querySelector('.app-sidebar-foot')).toBeNull();
  });

  it('renders the one foot item, lit by lit.keys like any other', () => {
    const withFoot = section({
      foot: {
        key: 'workspace-new',
        id: 'workspace-page-new',
        href: 'http://piju.test/workspace/new',
        label: 'New workspace',
        icon: 'fas fa-plus',
        inertia: false,
      },
    });

    const { container } = render(<SectionSidebar section={withFoot} brand={BRAND} lit={lit(['workspace-new'])} user={USER} />);

    const foot = container.querySelector('.app-sidebar-foot');
    const link = document.getElementById('workspace-page-new');

    expect(foot).not.toBeNull();
    expect(link?.getAttribute('href')).toBe('http://piju.test/workspace/new');
    expect(link?.className).toContain('active');
  });
});

describe('the identity card', () => {
  it('mounts after the rows, inside the foot-group, with the section suffix on its ids', () => {
    const { container } = render(<SectionSidebar section={section()} brand={BRAND} lit={lit()} user={USER} />);

    const sticky = container.querySelector('.app-sidebar-sticky') as HTMLElement;
    const group = sticky.querySelector('.app-sidebar-foot-group') as HTMLElement;
    const card = sticky.querySelector('.app-sidebar-user-slot') as HTMLElement;

    expect(group).not.toBeNull();
    expect(card).not.toBeNull();
    expect(sticky.lastElementChild).toBe(group);
    expect(group.lastElementChild).toBe(card);
    expect(card.querySelector('[aria-controls="userMenu-section"]')).not.toBeNull();
    expect(card.querySelector('#userMenu-section')).not.toBeNull();
  });
});

/**
 * ⚠️ THE PICKER IS A REAL GET FORM, AND THE `disabled` ROW IS THE MECHANISM.
 * A `<select>` whose selected option is disabled submits no value at all —
 * which is how pressing Show on `/workspace/new` without choosing anything
 * asks for `/workspace` with no `?workspace=`, the reader's own. These tests
 * pin the three facts that rule needs: the form's method and action, that the
 * provisional row is drawn and disabled, and that it is nonetheless the one on
 * show.
 */
describe('the workspace picker', () => {
  it('draws nothing at all when the section carries no picker', () => {
    const { container } = render(<SectionSidebar section={section()} brand={BRAND} lit={lit()} user={USER} />);

    expect(container.querySelector('.tasks-section-picker')).toBeNull();
    expect(container.querySelector('.tasks-workspace-picker')).toBeNull();
  });

  it('wears the classes the Blade partial wears, in the slot between the title and the rows', () => {
    const { container } = render(
      <SectionSidebar section={section({ key: 'workspace', picker: picker() })} brand={BRAND} lit={lit()} user={USER} />
    );

    const slot = container.querySelector('.tasks-section-picker') as HTMLElement;
    const form = slot.querySelector('form.tasks-workspace-picker') as HTMLFormElement;
    const title = container.querySelector('.tasks-section-title') as HTMLElement;
    const nav = container.querySelector('nav') as HTMLElement;

    expect(form).not.toBeNull();
    expect(form.method).toBe('get');
    expect(form.getAttribute('action')).toBe('http://piju.test/workspace/people');
    expect(title.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(slot.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('labels the select by the sidebar id, so the strip copy keeps its own', () => {
    const { container } = render(
      <SectionSidebar section={section({ key: 'workspace', picker: picker() })} brand={BRAND} lit={lit()} user={USER} />
    );

    const label = container.querySelector('label.tasks-drawer-label') as HTMLLabelElement;
    const select = container.querySelector('select.uk-select.uk-form-small') as HTMLSelectElement;

    expect(label.getAttribute('for')).toBe('workspace-sidebar-pick');
    expect(label.textContent).toBe('Workspace');
    expect(select.id).toBe('workspace-sidebar-pick');
    expect(select.name).toBe('workspace');
    expect(container.querySelector('button[type="submit"]')?.textContent).toBe('Show');
  });

  it('draws one option per workspace, name already finished', () => {
    const { container } = render(
      <SectionSidebar section={section({ key: 'workspace', picker: picker() })} brand={BRAND} lit={lit()} user={USER} />
    );

    const options = Array.from(container.querySelectorAll('option'));

    expect(options.map((option) => option.value)).toEqual(['7', '9']);
    expect(options.map((option) => option.textContent)).toEqual(['Alpha Org', 'Beta Org — you are a member']);
  });

  it('shows the selected workspace without setting selected on an option', () => {
    const { container } = render(
      <SectionSidebar
        section={{
          ...section({ key: 'workspace' }),
          picker: picker({
            options: [
              { id: 7, name: 'Alpha Org', disabled: false, selected: false },
              { id: 9, name: 'Beta Org', disabled: false, selected: true },
            ],
          }),
        }}
        brand={BRAND}
        lit={lit()}
        user={USER}
      />
    );

    expect((container.querySelector('select') as HTMLSelectElement).value).toBe('9');
  });

  it('draws the provisional row disabled and still on show, and points Show at /workspace', () => {
    const { container } = render(
      <SectionSidebar
        section={section({
          key: 'workspace',
          picker: picker({
            action: 'http://piju.test/workspace',
            options: [
              { id: 7, name: 'Alpha Org', disabled: false, selected: false },
              { id: 0, name: 'Unnamed workspace', disabled: true, selected: true },
            ],
          }),
        })}
        brand={BRAND}
        lit={lit()}
        user={USER}
      />
    );

    const select = container.querySelector('select') as HTMLSelectElement;
    const provisional = Array.from(container.querySelectorAll('option')).find(
      (option) => option.value === '0'
    ) as HTMLOptionElement;

    expect(provisional.disabled).toBe(true);
    expect(provisional.selected).toBe(true);
    expect(select.value).toBe('0');
    // ⚠️ AND THAT IS WHY THE ATTRIBUTE ITSELF IS THE ASSERTION. Form
    // submission builds an entry only for a selected option "that is not
    // disabled" (HTML, constructing the entry list), so a real browser sends
    // no `workspace` at all from here and Show asks for `/workspace` bare.
    // jsdom does not implement that clause — its `FormData` reads the
    // select's value regardless — so what is pinned here is the markup the
    // rule acts on, and the browser pass drives the real thing.
    expect((container.querySelector('form') as HTMLFormElement).getAttribute('action')).toBe(
      'http://piju.test/workspace'
    );
  });

  it('submits the form when a workspace is chosen, saving the second click', () => {
    const { container } = render(
      <SectionSidebar section={section({ key: 'workspace', picker: picker() })} brand={BRAND} lit={lit()} user={USER} />
    );

    const form = container.querySelector('form') as HTMLFormElement;
    const submit = vi.fn();
    form.submit = submit;

    fireEvent.change(container.querySelector('select') as HTMLSelectElement, { target: { value: '9' } });

    expect(submit).toHaveBeenCalledTimes(1);
  });
});
