/**
 * The account menu: the markup `user-menu.blade.php` draws, and the
 * open/close behaviour `user-menu.js` gave it — ported to this component's
 * own state; `data-chrome-react` is what kept the vanilla script off it, see
 * `UserMenu.tsx`'s own docblock for where that file (deleted in round 6,
 * 2026-09-18) went.
 *
 * ⚠️ `@inertiajs/react` IS MOCKED, NOT INERTIA — `Rail.test.tsx`'s own note:
 * profile/security/appearance draw an Inertia `<Link>` once their URL carries
 * `inertia: true` (plan §3.4), and the stub marks which element that was
 * without needing a real router context.
 */

import { act, fireEvent, render } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BugReportHost } from '../../bug-report/BugReportHost';
import { closeBugReport, isBugReportOpen } from '../../bug-report/useBugReportOpen';
import { forgetSettingsOpen, openSettings } from '../../settings/open';
import { UserMenu } from '../UserMenu';
import type { ChromeUser } from '../types';
import { chromeFixture } from './fixture';

afterEach(() => {
  forgetSettingsOpen();
});

vi.mock('@inertiajs/react', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-inertia {...rest}>
      {children}
    </a>
  ),
}));

function user(overrides: Partial<ChromeUser> = {}): ChromeUser {
  return { ...chromeFixture().user, ...overrides };
}

describe('UserMenu', () => {
  it('carries data-chrome-react on its root, so the vanilla script leaves it alone', () => {
    const { container } = render(<UserMenu user={user()} />);

    expect(container.querySelector('.user-menu-dropdown')?.hasAttribute('data-chrome-react')).toBe(true);
  });

  it('draws the name and the initials, and no photo when the reader has none', () => {
    const { container, getAllByText } = render(<UserMenu user={user({ photo: null })} />);

    expect(getAllByText('Root Person').length).toBeGreaterThan(0);
    expect(getAllByText('RP').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('img').length).toBe(0);
    expect(container.querySelectorAll('.is-photo').length).toBe(0);
  });

  it('draws the photo, under the letters, on both avatars when the reader has one', () => {
    const { container } = render(<UserMenu user={user({ photo: 'https://cdn.test/me.png' })} />);

    const images = container.querySelectorAll('img.user-avatar-img');
    expect(images.length).toBe(2);
    images.forEach((img) => expect(img.getAttribute('src')).toBe('https://cdn.test/me.png'));
    expect(container.querySelectorAll('.is-photo').length).toBe(2);
    // The letters are still there, under the photo.
    expect(container.querySelectorAll('.user-avatar-letters').length).toBe(2);
  });

  it('opens on the button and closes on an outside click', () => {
    const { container, getByText } = render(
      <div>
        <UserMenu user={user()} />
        <button type="button">elsewhere</button>
      </div>
    );

    const dropdown = container.querySelector('.user-menu-dropdown') as HTMLElement;
    const button = container.querySelector('.user-menu-button') as HTMLButtonElement;

    expect(dropdown.className).not.toContain('open');
    expect(button.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(button);

    expect(dropdown.className).toContain('open');
    expect(button.getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(getByText('elsewhere'));

    expect(dropdown.className).not.toContain('open');
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes on Escape and focuses the button', () => {
    const { container } = render(<UserMenu user={user()} />);

    const dropdown = container.querySelector('.user-menu-dropdown') as HTMLElement;
    const button = container.querySelector('.user-menu-button') as HTMLButtonElement;

    fireEvent.click(button);
    expect(dropdown.className).toContain('open');

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(dropdown.className).not.toContain('open');
    expect(document.activeElement).toBe(button);
  });

  it('closes when the settings store opens, from a caller other than its own click', () => {
    const { container } = render(<UserMenu user={user()} />);

    const dropdown = container.querySelector('.user-menu-dropdown') as HTMLElement;
    const button = container.querySelector('.user-menu-button') as HTMLButtonElement;

    fireEvent.click(button);
    expect(dropdown.className).toContain('open');

    act(() => {
      openSettings('account-profile');
    });

    expect(dropdown.className).not.toContain('open');
  });

  it('does not react to a tab switch inside an already-open dialog', () => {
    act(() => {
      openSettings('account-profile');
    });

    const { container } = render(<UserMenu user={user()} />);

    const dropdown = container.querySelector('.user-menu-dropdown') as HTMLElement;
    const button = container.querySelector('.user-menu-button') as HTMLButtonElement;

    fireEvent.click(button);
    expect(dropdown.className).toContain('open');

    act(() => {
      openSettings('account-security');
    });

    // Already open before this render started: the closed → open edge
    // already happened, so a later tab switch leaves this menu alone.
    expect(dropdown.className).toContain('open');
  });

  it('opens the language row without closing the panel it sits in', () => {
    const { container } = render(<UserMenu user={user()} />);

    const button = container.querySelector('.user-menu-button') as HTMLButtonElement;
    fireEvent.click(button);

    const dropdown = container.querySelector('.user-menu-dropdown') as HTMLElement;
    const languageRow = container.querySelector('.language-menu-item') as HTMLElement;

    expect(languageRow.className).not.toContain('open');
    expect(languageRow.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(languageRow);

    expect(languageRow.className).toContain('open');
    expect(languageRow.getAttribute('aria-expanded')).toBe('true');
    expect(dropdown.className).toContain('open');
  });

  it('opens the language row with Enter or Space too, not only a click', () => {
    const { container } = render(<UserMenu user={user()} />);

    const button = container.querySelector('.user-menu-button') as HTMLButtonElement;
    fireEvent.click(button);
    const languageRow = container.querySelector('.language-menu-item') as HTMLElement;

    fireEvent.keyDown(languageRow, { key: 'Enter' });
    expect(languageRow.className).toContain('open');

    fireEvent.keyDown(languageRow, { key: ' ' });
    expect(languageRow.className).not.toContain('open');
  });

  it('keeps the language list inside the window when opened near the bottom and after resizing', () => {
    const { container } = render(<UserMenu user={user()} card />);
    fireEvent.click(container.querySelector('.user-menu-button')!);
    const row = container.querySelector('.language-menu-item') as HTMLElement;
    const panel = container.querySelector('.language-submenu') as HTMLElement;
    let anchorTop = window.innerHeight - 100;
    vi.spyOn(row, 'getBoundingClientRect').mockImplementation(() => ({ top: anchorTop } as DOMRect));
    Object.defineProperty(panel, 'offsetHeight', { value: 400 });

    fireEvent.click(row);
    expect(anchorTop + Number.parseFloat(panel.style.top) + panel.offsetHeight).toBe(window.innerHeight - 8);

    anchorTop = -20;
    fireEvent(window, new Event('resize'));
    expect(anchorTop + Number.parseFloat(panel.style.top)).toBe(8);

    anchorTop = window.innerHeight - 50;
    fireEvent.scroll(document.body);
    expect(anchorTop + Number.parseFloat(panel.style.top) + panel.offsetHeight).toBe(window.innerHeight - 8);
  });

  it('closes on Escape without letting the keypress reach anything behind it', () => {
    const { container } = render(<UserMenu user={user()} />);

    const button = container.querySelector('.user-menu-button') as HTMLButtonElement;
    fireEvent.click(button);

    // fireEvent returns false when a listener called preventDefault().
    expect(fireEvent.keyDown(document, { key: 'Escape' })).toBe(false);
    expect(container.querySelector('.user-menu-dropdown')?.className).not.toContain('open');
  });

  it('gives every form the token and its own action', () => {
    const testUser = user();
    const { container } = render(<UserMenu user={testUser} />);

    const languageForm = container.querySelector('#languageSubmenu') as HTMLFormElement;
    const themeForm = container.querySelector('#themeRow') as HTMLFormElement;
    const logoutForm = container.querySelector('.logout-form') as HTMLFormElement;

    [languageForm, themeForm, logoutForm].forEach((form) => {
      expect(form.querySelector('input[name="_token"]')?.getAttribute('value')).toBe(testUser.csrf);
    });

    expect(languageForm.getAttribute('action')).toBe(testUser.urls.language);
    expect(themeForm.getAttribute('action')).toBe(testUser.urls.theme);
    expect(logoutForm.getAttribute('action')).toBe(testUser.urls.logout);
  });

  it('draws the security link when the account has a security route', () => {
    const testUser = user();
    const { container } = render(<UserMenu user={testUser} />);

    const security = container.querySelector('a.menu-item i.fa-shield-halved')?.closest('a');
    expect(security?.getAttribute('href')).toBe(testUser.urls.security?.href);
  });

  it('draws profile as a plain <a> today, and as an Inertia <Link> once its URL says so', () => {
    const plain = render(<UserMenu user={user()} />).container;
    expect(plain.querySelector('.fa-user-edit')?.closest('a')?.hasAttribute('data-inertia')).toBe(false);

    const testUser = user({
      urls: { ...user().urls, profile: { href: 'http://piju.test/account/profile', inertia: true } },
    });
    const { container } = render(<UserMenu user={testUser} />);

    expect(container.querySelector('.fa-user-edit')?.closest('a')?.hasAttribute('data-inertia')).toBe(true);
  });

  it('opens an external link in a new tab, and every other one in place', () => {
    const link = { icon: 'fas fa-book-open', inertia: false, badge: null };
    const { getByText } = render(<UserMenu user={user({ links: [
      { ...link, key: 'guide', label: 'Guide', href: '/guide', external: false },
      { ...link, key: 'apps', label: 'Get the apps', href: 'https://piju.app/#downloads', external: true },
    ] })} />);

    expect(getByText('Guide').closest('a')?.getAttribute('target')).toBeNull();
    expect(getByText('Get the apps').closest('a')?.getAttribute('target')).toBe('_blank');
    expect(getByText('Get the apps').closest('a')?.getAttribute('href')).toBe('https://piju.app/#downloads');
  });

  it('draws no security link when the account has no security route', () => {
    const { container, queryByText } = render(<UserMenu user={user({ urls: { ...user().urls, security: null } })} />);

    expect(container.querySelector('i.fa-shield-halved')).toBeNull();
    expect(queryByText(user().labels.security)).toBeNull();
  });

  it('marks the current locale and the current theme active, with aria-current', () => {
    const { container } = render(<UserMenu user={user()} />);

    const currentLocale = container.querySelector('.language-submenu-item.active') as HTMLButtonElement;
    expect(currentLocale.getAttribute('value')).toBe('en');
    expect(currentLocale.getAttribute('aria-current')).toBe('true');

    const otherLocale = container.querySelector('.language-submenu-item:not(.active)') as HTMLButtonElement;
    expect(otherLocale.getAttribute('value')).toBe('it');
    expect(otherLocale.hasAttribute('aria-current')).toBe(false);

    const currentTheme = container.querySelector('.theme-segment-item.active') as HTMLButtonElement;
    expect(currentTheme.getAttribute('value')).toBe('system');
    expect(currentTheme.getAttribute('aria-current')).toBe('true');

    const otherThemes = container.querySelectorAll('.theme-segment-item:not(.active)');
    expect(otherThemes.length).toBe(2);
    otherThemes.forEach((theme) => expect(theme.hasAttribute('aria-current')).toBe(false));
  });
});

/**
 * ⚠️ THE BAR-MODE SUITE ABOVE RUNS UNCHANGED, WHICH IS THE WHOLE POINT OF
 * MAKING `card`/`idSuffix` OPTIONAL. Nothing above this line was touched by
 * the card work; everything below renders with `card` (and sometimes
 * `idSuffix`) explicitly.
 */
describe('UserMenu, the bug report row', () => {
  afterEach(() => {
    act(() => {
      closeBugReport();
    });
  });

  // ⚠️ IT REPLACED A FLOATING BUTTON that sat over every row's own actions
  // bottom-right. It is drawn only while a host can answer it — the desktop
  // mounts one only when it has somewhere to send the report.
  it('is absent with no BugReportHost mounted', () => {
    const { container } = render(<UserMenu user={user()} />);

    expect(container.querySelector('.bug-report-item')).toBeNull();
  });

  it('opens the report dialog and closes the menu, with the host mounted', () => {
    const { container } = render(
      <>
        <UserMenu user={user()} />
        <BugReportHost />
      </>
    );

    expect(document.querySelector('.bug-report-fab')).toBeNull();
    fireEvent.click(container.querySelector('.user-menu-button')!);
    const row = container.querySelector<HTMLButtonElement>('.bug-report-item')!;

    expect(row.querySelector('i.fa-bug')).not.toBeNull();
    expect(row.textContent).toBe('bugreport_button');

    fireEvent.click(row);

    expect(isBugReportOpen()).toBe(true);
    expect(container.querySelector('.user-menu-dropdown')?.className).not.toContain('open');
  });
});

describe('UserMenu, card mode', () => {
  function withTeam(hasTeam: boolean): ChromeUser {
    return user({
      workspace: {
        planLabel: 'Max',
        team: {
          href: '/workspace',
          inertia: true,
          label: hasTeam ? '3 members' : 'Invite people',
          icon: hasTeam ? 'fas fa-users' : 'fas fa-user-plus',
        },
      },
    });
  }

  it('appends is-card to the wrapper only when card is true', () => {
    const bar = render(<UserMenu user={user()} />);
    expect(bar.container.querySelector('.user-menu-dropdown')?.className).not.toContain('is-card');
    bar.unmount();

    const { container } = render(<UserMenu user={user()} card />);
    expect(container.querySelector('.user-menu-dropdown')?.className).toContain('is-card');
  });

  it("shows the name and a plan chip on the trigger, instead of the bar's hidden label", () => {
    const { container } = render(<UserMenu user={withTeam(true)} card />);
    const trigger = container.querySelector('.user-menu-button') as HTMLElement;

    expect(trigger.querySelector('.app-sidebar-user-name')?.textContent).toBe('Root Person');
    expect(trigger.querySelector('.tasks-chip.app-sidebar-user-plan')?.textContent).toBe('Max');
    expect(trigger.querySelector('.uk-hidden')).toBeNull();
  });

  it("skips the panel's own name header — the trigger already carries it", () => {
    const cardVersion = render(<UserMenu user={withTeam(true)} card />);
    expect(cardVersion.container.querySelector('.user-info-section')).toBeNull();
    cardVersion.unmount();

    const barVersion = render(<UserMenu user={withTeam(true)} />);
    expect(barVersion.container.querySelector('.user-info-section')).not.toBeNull();
  });

  it('draws no plan chip when the reader has no workspace applied', () => {
    const { container } = render(<UserMenu user={user({ workspace: null })} card />);

    expect(container.querySelector('.app-sidebar-user-plan')).toBeNull();
    expect(container.querySelector('.app-sidebar-user-team')).toBeNull();
  });

  it('draws the team row as the roster link when the workspace already has teammates', () => {
    const { container } = render(<UserMenu user={withTeam(true)} card />);
    const row = container.querySelector('.app-sidebar-user-team') as HTMLElement;

    expect(row).not.toBeNull();
    expect(row.querySelector('i')?.className).toContain('fa-users');
    expect(row.textContent).toContain('3 members');
  });

  it('draws the team row as an invite CTA when the workspace has nobody to show yet', () => {
    const { container } = render(<UserMenu user={withTeam(false)} card />);
    const row = container.querySelector('.app-sidebar-user-team') as HTMLElement;

    expect(row).not.toBeNull();
    expect(row.querySelector('i')?.className).toContain('fa-user-plus');
    expect(row.textContent).toContain('Invite people');
  });

  it('draws no team row when the workspace has nothing to offer', () => {
    const { container } = render(
      <UserMenu user={user({ workspace: { planLabel: 'Individual', team: null } })} card />
    );

    expect(container.querySelector('.app-sidebar-user-team')).toBeNull();
  });

  it("reaches every id this instance owns, through idSuffix, and none of the bar's bare ones", () => {
    const { container } = render(<UserMenu user={withTeam(true)} card idSuffix="-rail" />);

    expect(container.querySelector('#userMenu-rail')).not.toBeNull();
    expect(container.querySelector('[aria-controls="userMenu-rail"]')).not.toBeNull();
    expect(container.querySelector('#languageSubmenu-rail')).not.toBeNull();
    expect(container.querySelector('#themeRow-rail')).not.toBeNull();
    expect(container.querySelector('#userMenu')).toBeNull();
    expect(container.querySelector('#languageSubmenu')).toBeNull();
    expect(container.querySelector('#themeRow')).toBeNull();
  });

  /**
   * ⚠️ THE DEPLOY-SAFETY CASE `types.ts` DOCUMENTS ON `ChromeUser.workspace`:
   * a chrome restored from `history.state` after a deploy predating this
   * field carries no `workspace` key at all, not even `null`. The card must
   * not throw reading it — only omit the plan badge and the team row.
   */
  it('does not throw when workspace is missing entirely, and just omits the plan badge and team row', () => {
    const { workspace: _drop, ...withoutWorkspace } = user();
    const stale = withoutWorkspace as ChromeUser;

    expect(() => render(<UserMenu user={stale} card />)).not.toThrow();

    const { container } = render(<UserMenu user={stale} card idSuffix="-x" />);

    expect(container.querySelector('.app-sidebar-user-plan')).toBeNull();
    expect(container.querySelector('.app-sidebar-user-team')).toBeNull();
  });
});
