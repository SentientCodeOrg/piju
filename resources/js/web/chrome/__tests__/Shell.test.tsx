/**
 * The shell around a screen: the right sidebar for the mode, the page inside
 * it, the rail's collapsed state remembered, and what a screen says lit.
 *
 * ⚠️ `usePage` IS MOCKED, NOT INERTIA. The shell reads one thing from
 * Inertia — the page's props — and everything else it draws is its own.
 */

import { act, render, screen } from '@testing-library/react';
import React, { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SettingsDialogBlob } from '../../settings/Dialog';
import { forgetSettingsOpen, openSettings, readSettingsOpen } from '../../settings/open';
import { forgetHere } from '../here';
import { askPrompt, forgetSubscribersPrompt } from '../promptStore';
import { COLLAPSED_KEY, Shell } from '../Shell';
import type { ChromeProps } from '../types';
import { useChrome } from '../useChrome';
import { chromeFixture, settingsFixture, systemChromeFixture } from './fixture';

/**
 * ⚠️ `view` AND `calendar` ARE THE TASK PANEL'S, NOT THE SHELL'S, and they are
 * on this object because `usePage()` above is the ONE page-props source the
 * whole tree reads. `TaskPanelHost` — which this shell mounts unconditionally
 * — asks them whether the screen is the single-day agenda, the one window that
 * gets a primed preview column (`resources/js/app/drawer-prime.js`). Absent on
 * every other screen, which is every other test in this file.
 */
let props: {
  chrome: ChromeProps;
  appShell?: boolean;
  bodyClass?: string;
  settings: SettingsDialogBlob;
  view?: string;
  calendar?: { mode: string } | null;
} = { chrome: chromeFixture(), settings: settingsFixture() };

/**
 * ⚠️ THE SETTINGS DIALOG IS TIER A INSIDE A PORTAL, AND `Dialog.tsx` FETCHES
 * ON MOUNT. The shell's own question is only WHETHER the host is rendered and
 * under which conditions, so the dialog itself is one recognisable node —
 * `Dialog.test.tsx` and `Host.test.tsx` own its behaviour. Stubbing it also
 * keeps `Host`'s `<Appearance>` (jsdom has no `matchMedia`) and a network
 * call out of every test in this file.
 */
vi.mock('../../settings/Dialog', () => ({
  Dialog: (): React.ReactElement => <p>the settings dialog</p>,
  closeAndRestore: vi.fn(),
}));

const replaceProp = vi.hoisted(() => vi.fn());
vi.mock('@inertiajs/react', () => ({
  usePage: () => ({ props }),
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-inertia {...rest}>
      {children}
    </a>
  ),
  router: { reload: vi.fn(), visit: vi.fn(), replaceProp },
}));

function Screen({ url, keys }: { url: string; keys?: string[] }): React.ReactElement {
  useChrome(url, 'A screen', keys);

  return <p>the screen</p>;
}

beforeEach(() => {
  forgetHere();
  forgetSettingsOpen();
  localStorage.clear();
  props = { chrome: chromeFixture(), settings: settingsFixture() };
});

afterEach(() => {
  forgetSettingsOpen();
  localStorage.clear();
});

describe('what the shell draws', () => {
  it('draws the rail, the bottom bar, the bar, the page and the footer on a work page', () => {
    const { container } = render(
      <Shell>
        <Screen url="/trash" />
      </Shell>
    );

    expect(container.querySelector('.app-shell > aside.app-sidebar')).not.toBeNull();
    expect(container.querySelector('.app-shell > nav.app-bottom-bar')).not.toBeNull();
    expect(container.querySelector('.app-shell-main > .app-page > header.app-bar')).not.toBeNull();
    expect(container.querySelector('.app-page > .app-section')?.textContent).toBe('the screen');
    expect(container.querySelector('.app-shell-main > footer.page-footer')).not.toBeNull();
    expect(container.querySelector('.tasks-section-sidebar')).toBeNull();
  });

  it('draws the section sidebar and the phone back bar on a section page, and no rail', () => {
    props = { chrome: systemChromeFixture(), settings: settingsFixture() };

    const { container } = render(
      <Shell>
        <Screen url="/system/users" keys={['system', 'system-users']} />
      </Shell>
    );

    expect(container.querySelector('aside.app-sidebar.tasks-section-sidebar[data-section="system"]')).not.toBeNull();
    expect(container.querySelector('nav.app-bottom-bar')).toBeNull();
    expect(container.querySelector('.app-shell-main > a.tasks-section-backbar')?.getAttribute('href')).toBe(
      'http://piju.test/'
    );
  });

  it('draws no footer on a work surface', () => {
    props = { chrome: chromeFixture(), appShell: true, settings: settingsFixture() };

    const { container } = render(
      <Shell>
        <Screen url="/" />
      </Shell>
    );

    expect(container.querySelector('footer')).toBeNull();
  });

  it('draws the deletion banner above the page when the workspace is going', () => {
    props = {
      chrome: chromeFixture({
        banner: { text: 'Due on the 9th.', linkLabel: 'Stop it', linkHref: '/workspace/danger' },
      }),
      settings: settingsFixture(),
    };

    render(
      <Shell>
        <Screen url="/" />
      </Shell>
    );

    expect(screen.getByText('Stop it').closest('#workspace-going')).not.toBeNull();
  });

  /**
   * ⚠️ A PAGE OBJECT CAN BE OLDER THAN THE BUNDLE READING IT, AND THE WHOLE
   * SHELL WENT DOWN OVER IT. Inertia keeps the page object in `history.state`,
   * so a reader who presses Back after a deploy hands this bundle a `chrome`
   * shaped the way yesterday's server shaped it — with no `timezone` key at
   * all, not a null one. `TimezoneBanner` reads `timezone.stored` in its first
   * effect, so an unguarded render threw there and took the rail, the bar and
   * the page with it.
   *
   * ⚠️ `confirmEmail` IS IN THE SAME TEST BECAUSE IT HAD THE SAME HOLE. Its
   * guard reads `!== null`, which is true of `undefined` — so a page object
   * missing that key drew the strip with no banner behind it and threw on
   * `banner.tone` in render. Both are nullish-coalesced now, which is what
   * makes either absence a strip that simply sits out one Back press.
   */
  it('still draws when a page object from before the strips shipped carries neither', () => {
    // ⚠️ A `Record`, NOT `ChromeProps & { timezone?: … }`. Widening an
    // intersection does not make the ORIGINAL key optional, so `delete` on it
    // is a type error (TS2790) — which `vitest` never sees, because it does
    // not typecheck. Building the stale object as a bare record is what makes
    // "this key was absent before the deploy" expressible at all.
    const stale = { ...chromeFixture() } as Record<string, unknown>;
    delete stale.timezone;
    delete stale.confirmEmail;
    props = { chrome: stale as unknown as ChromeProps, settings: settingsFixture() };

    const { container } = render(
      <Shell>
        <Screen url="/trash" />
      </Shell>
    );

    expect(container.querySelector('.app-shell-main > .app-page > header.app-bar')).not.toBeNull();
    expect(container.querySelector('.app-page > .app-section')?.textContent).toBe('the screen');
    expect(document.getElementById('timezone-banner')).toBeNull();
    expect(document.getElementById('confirm-email-banner')).toBeNull();
  });
});

/**
 * ⚠️ NOTHING ELSE IN THIS FILE MENTIONS TIME ZONES AT ALL — `chromeFixture()`'s
 * own default is `{stored: '', auto: false}` precisely so every other test
 * here sees no new behaviour (`fixture.ts`'s own comment). That left nothing
 * pinning `id="timezone-banner"` or its position as a DIRECT CHILD of the
 * same root `#confirm-email-banner` is, which is the one fact every `:has()`
 * rule in `app.css` for either strip depends on — `Shell.tsx` draws both as
 * siblings of `.app-shell`, before it, in a bare fragment with no wrapper of
 * its own.
 */
describe('the timezone banner sits beside the shell, not inside it', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('draws #timezone-banner as a direct child of the root, immediately before .app-shell', () => {
    vi.spyOn(Intl, 'DateTimeFormat').mockReturnValue({
      resolvedOptions: () => ({ timeZone: 'Asia/Tokyo' }),
    } as unknown as Intl.DateTimeFormat);

    props = {
      chrome: chromeFixture({ timezone: { stored: 'Europe/Rome', auto: false } }),
      settings: settingsFixture(),
    };

    const { container } = render(
      <Shell>
        <Screen url="/trash" />
      </Shell>
    );

    const kids = Array.from(container.children);
    const bannerIndex = kids.findIndex((el) => el.id === 'timezone-banner');
    const shellIndex = kids.findIndex((el) => el.classList.contains('app-shell'));

    expect(bannerIndex).toBeGreaterThanOrEqual(0);
    expect(kids[bannerIndex]?.parentElement).toBe(container);
    expect(shellIndex).toBe(bannerIndex + 1);
  });
});

describe('the body follows the screen', () => {
  /**
   * ⚠️ THE BODY WAS CLASSED BY BLADE FOR THE FIRST DOCUMENT. `app-section.css`
   * hides the tab strip beside a section's sidebar only under
   * `body.tasks-section`; a visit from Trash into the system section left the
   * body saying "work page". Found in a browser.
   */
  it('marks a section page on the body, and unmarks it on the way back', () => {
    document.body.className = 'tasks-page app-chrome';
    props = { chrome: systemChromeFixture(), bodyClass: 'tasks-page', settings: settingsFixture() };

    const { rerender } = render(
      <Shell>
        <Screen url="/system/users" keys={['system', 'system-users']} />
      </Shell>
    );

    expect(document.body.classList.contains('tasks-section')).toBe(true);
    expect(document.body.classList.contains('app-chrome')).toBe(true);

    props = { chrome: chromeFixture(), bodyClass: 'tasks-page', settings: settingsFixture() };
    rerender(
      <Shell>
        <Screen url="/trash" />
      </Shell>
    );

    expect(document.body.classList.contains('tasks-section')).toBe(false);
    expect(document.body.classList.contains('tasks-page')).toBe(true);
  });

  it('marks a work surface with `app` and takes it off a document page, leaving the machinery its class', () => {
    document.body.className = 'tasks-page app-chrome uk-offcanvas-container';
    props = { chrome: chromeFixture(), appShell: true, bodyClass: 'tasks-page app-board', settings: settingsFixture() };

    const { rerender } = render(
      <Shell>
        <Screen url="/" />
      </Shell>
    );

    expect(document.body.classList.contains('app')).toBe(true);
    expect(document.body.classList.contains('app-board')).toBe(true);

    props = { chrome: chromeFixture(), bodyClass: 'tasks-page', settings: settingsFixture() };
    rerender(
      <Shell>
        <Screen url="/trash" />
      </Shell>
    );

    expect(document.body.classList.contains('app')).toBe(false);
    expect(document.body.classList.contains('app-board')).toBe(false);
    // ⚠️ A CLASS UIKIT HUNG ON THE BODY IS NOT THE SHELL'S TO TAKE OFF.
    expect(document.body.classList.contains('uk-offcanvas-container')).toBe(true);
  });
});

describe('what a screen lights', () => {
  it('lights the section row the screen names, before the paint', () => {
    props = { chrome: systemChromeFixture(), settings: settingsFixture() };

    const { container } = render(
      <Shell>
        <Screen url="/system/audit" keys={['system', 'system-audit']} />
      </Shell>
    );

    expect(container.querySelector('#system-page-system-audit')?.className).toContain('active');
    expect(container.querySelector('#system-page-system-users')?.className).not.toContain('active');
  });

  it('follows the screen when it moves', () => {
    function Moving(): React.ReactElement {
      const [url, setUrl] = React.useState('/trash');

      useEffect(() => {
        setUrl('/mine');
      }, []);

      return <Screen url={url} />;
    }

    const { container } = render(
      <Shell>
        <Moving />
      </Shell>
    );

    // ⚠️ THE FILL, NOT THE `active` CLASS. The rail's rows are `@piju/ui` now
    // and carry their state as style — see `Rail.test.tsx`'s own header. The
    // question is unchanged: the screen the reader moved to is lit and the one
    // they left is not.
    // ⚠️ `!`, NOT `?.` — optional chaining on a `not.toBe('')` gives
    // `undefined`, which passes, so the row could be missing entirely and this
    // line would stay green. The `className` assertion it replaced threw.
    expect(container.querySelector<HTMLElement>('[data-nav-key="mine"]')!.style.backgroundColor).not.toBe('');
    expect(container.querySelector<HTMLElement>('[data-nav-key="trash"]')?.style.backgroundColor ?? '').toBe('');
  });
});

describe('the rail remembers being shut', () => {
  it('opens shut when the reader last shut it, on the first render', () => {
    localStorage.setItem(COLLAPSED_KEY, '1');

    const { container } = render(
      <Shell>
        <Screen url="/trash" />
      </Shell>
    );

    expect(container.querySelector('.app-shell')?.className).toContain('is-rail-collapsed');
  });

  it('remembers a toggle', () => {
    const { container } = render(
      <Shell>
        <Screen url="/trash" />
      </Shell>
    );

    // The toggle is the top bar's first control, not the rail head's.
    const button = container.querySelector('.app-bar-lead [data-rail-toggle]') as HTMLButtonElement;
    expect(container.querySelectorAll('[data-rail-toggle]')).toHaveLength(1);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.getAttribute('aria-label')).toBe('Collapse sidebar');

    act(() => {
      button.click();
    });

    expect(container.querySelector('.app-shell')?.className).toContain('is-rail-collapsed');
    expect(localStorage.getItem(COLLAPSED_KEY)).toBe('1');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.getAttribute('aria-label')).toBe('Expand sidebar');
  });

  it('stays open on a workspace section page when the work rail was shut', () => {
    localStorage.setItem(COLLAPSED_KEY, '1');
    props = { chrome: workspaceChromeFixture(), settings: settingsFixture() };

    const { container } = render(
      <Shell>
        <Screen url="/workspace/people" keys={['workspace', 'workspace-people']} />
      </Shell>
    );

    expect(container.querySelector('.app-shell')?.className ?? '').not.toContain('is-rail-collapsed');
    expect(localStorage.getItem(COLLAPSED_KEY)).toBe('1');
    expect(container.querySelector('[data-rail-toggle]')).toBeNull();
  });
});

/**
 * A workspace section page's chrome — `/workspace/*` is a section like
 * `/system/*` but, since the flip, the one section that KEEPS the settings
 * dialog: a workspace admin's errand is not a settings surface the way
 * `/account/*` is. dev-docs/2026-09-05-react-settings-dialog.md §3.1.
 */
function workspaceChromeFixture(): ChromeProps {
  return chromeFixture({
    active: { sidebar: 'workspace', page: 'workspace-people' },
    rail: null,
    bottom: null,
    section: {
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
              key: 'workspace-people',
              id: 'workspace-page-people',
              href: 'http://piju.test/workspace/people',
              label: 'People',
              icon: 'fas fa-users',
              inertia: false,
            },
          ],
        },
      ],
      foot: null,
      // This fixture's reader is in one workspace, so there is nothing to pick
      // between — `App\Services\Chrome::picker()`'s own guard.
      picker: null,
    },
    bar: { subnav: [] },
  });
}

function accountChromeFixture(): ChromeProps {
  const workspace = workspaceChromeFixture();

  return chromeFixture({
    ...workspace,
    active: { sidebar: 'account', page: 'account-profile' },
    section: { ...workspace.section!, key: 'account', title: 'Account' },
  });
}

/**
 * ⚠️ THE DIALOG IS THIS TREE'S ON A REACT PAGE, NOT A SECOND ROOT'S. The Blade
 * island refuses to mount over `script[data-page]` and its layout refuses to
 * include the partial when `reactShell` is set — so if the shell did not draw
 * the host, an Inertia page would have no settings dialog at all. And the
 * capture listener goes with it: without one, the rail's account row is a
 * `<Link>` that visits instead of opening the dialog.
 */
describe('the settings dialog', () => {
  it('is mounted on a work page, and draws nothing until a tab is opened', () => {
    render(
      <Shell>
        <Screen url="/trash" />
      </Shell>
    );

    expect(screen.queryByText('the settings dialog')).toBeNull();

    act(() => openSettings('account-profile'));

    expect(screen.getByText('the settings dialog')).toBeTruthy();
  });

  it('is mounted on a workspace section page, which is a section that keeps it', () => {
    props = { chrome: workspaceChromeFixture(), settings: settingsFixture() };

    render(
      <Shell>
        <Screen url="/workspace/people" keys={['workspace', 'workspace-people']} />
      </Shell>
    );

    act(() => openSettings('account-profile'));

    expect(screen.getByText('the settings dialog')).toBeTruthy();
  });

  it('is not mounted on a system section page', () => {
    props = { chrome: systemChromeFixture(), settings: settingsFixture() };

    render(
      <Shell>
        <Screen url="/system/users" keys={['system', 'system-users']} />
      </Shell>
    );

    act(() => openSettings('account-profile'));

    expect(screen.queryByText('the settings dialog')).toBeNull();
  });

  it('is not mounted on an account section page — the tabs are the dialog', () => {
    props = { chrome: accountChromeFixture(), settings: settingsFixture() };

    render(
      <Shell>
        <Screen url="/account/profile" keys={['account', 'account-profile']} />
      </Shell>
    );

    act(() => openSettings('account-profile'));

    expect(screen.queryByText('the settings dialog')).toBeNull();
  });
});

/**
 * ⚠️ THIS IS WHERE THE `@if (empty($inertiaSection)) @include('app.partials
 * .quick-add')` GUARD LIVES NOW. `inertia.blade.php` carried it — and
 * `app/layouts/admin.blade.php:355` before that — on the argument that quick
 * add is a window over WORK and `/workspace`, `/system` and `/account` are an
 * errand away from the work. Round 4b-ii deleted the include, so the rule
 * became `Shell.tsx`'s `section ? null : quickAddDialog`, and
 * `SectionLayoutTest`'s own assertion — `id="tasks-quick-add"` is not in a
 * section page's HTML — went vacuous the same day: no response can carry that
 * id any more. This block is the substitute, and it is a better one, because
 * it asks what a reader can DO rather than what a string contains.
 *
 * ⚠️ AND THE WORKSPACE CASE IS THE SHARP ONE. `/workspace` is a section that
 * KEEPS the settings dialog (it is not in `NO_DIALOG_SECTIONS`), so a shell
 * that folded the two rules together would offer quick add there. They are
 * different questions and the fixtures answer them differently.
 */
describe('quick add follows the section guard the Blade include carried', () => {
  function boxIsUp(): boolean {
    return screen.queryByTestId('piju-quick-add-dialog') !== null;
  }

  function openFromTheSeam(): void {
    const win = window as unknown as { TasksQuickAdd?: { open?: (text?: string) => void } };

    act(() => win.TasksQuickAdd?.open?.(''));
  }

  it('opens on a work page, which is every page that is not a section', () => {
    render(
      <Shell>
        <Screen url="/trash" />
      </Shell>
    );

    expect(boxIsUp()).toBe(false);

    openFromTheSeam();

    expect(boxIsUp()).toBe(true);
  });

  it('does not open on a workspace section page, though the settings dialog does', () => {
    props = { chrome: workspaceChromeFixture(), settings: settingsFixture() };

    render(
      <Shell>
        <Screen url="/workspace/people" keys={['workspace', 'workspace-people']} />
      </Shell>
    );

    openFromTheSeam();

    expect(boxIsUp()).toBe(false);

    // ⚠️ AND THE DOOR IS STILL ON THE WINDOW, WHICH IS THE PARITY. `box.ts`'s
    // `wire()` returned before assigning `.open` on a page with no
    // `#tasks-quick-add`, so the global was there and the member was not;
    // `publishQuickAdd()` runs from `QuickAddHost.tsx`'s module scope and
    // always assigns it, and the refusal moved into `openQuickAdd()`'s own
    // `available` flag. Every caller optional-chains either way, so `q` and
    // the app bar's ✚ do nothing on this page exactly as they did — but a
    // test that asserted the member's ABSENCE would now be asserting the old
    // mechanism rather than the behaviour.
    const win = window as unknown as { TasksQuickAdd?: { open?: unknown } };

    expect(typeof win.TasksQuickAdd?.open).toBe('function');
  });

  it('does not open on a system section page', () => {
    props = { chrome: systemChromeFixture(), settings: settingsFixture() };

    render(
      <Shell>
        <Screen url="/system/users" keys={['system', 'system-users']} />
      </Shell>
    );

    openFromTheSeam();

    expect(boxIsUp()).toBe(false);
  });

  it('does not open on an account section page', () => {
    props = { chrome: accountChromeFixture(), settings: settingsFixture() };

    render(
      <Shell>
        <Screen url="/account/profile" keys={['account', 'account-profile']} />
      </Shell>
    );

    openFromTheSeam();

    expect(boxIsUp()).toBe(false);
  });

  /**
   * ⚠️ THE OTHER HALF OF THE GUARD, AND THE ONE A PROP-NULL IMPLEMENTATION CAN
   * GET WRONG. A reader with the box open who navigates into a section must
   * not be left with a dialog nobody can close and the body still scroll-
   * locked — the store's own note on `setQuickAddChrome(null)` says so. The
   * withdrawal runs on the `offered` transition, not on every rerender that
   * hands over a fresh `chrome` object with the same words in it.
   */
  it('puts an open box away when a rerender moves the page into a section', () => {
    const { rerender } = render(
      <Shell>
        <Screen url="/trash" />
      </Shell>
    );

    openFromTheSeam();

    expect(boxIsUp()).toBe(true);

    props = { chrome: workspaceChromeFixture(), settings: settingsFixture() };

    rerender(
      <Shell>
        <Screen url="/workspace/people" keys={['workspace', 'workspace-people']} />
      </Shell>
    );

    expect(boxIsUp()).toBe(false);
  });
});

describe('the settings dialog closes when the shell stops offering one', () => {
  it('closes the store when a rerender moves the page into a section with no dialog', () => {
    const { rerender } = render(
      <Shell>
        <Screen url="/trash" />
      </Shell>
    );

    act(() => openSettings('account-profile'));
    expect(readSettingsOpen()).toEqual({ tab: 'account-profile' });

    props = { chrome: systemChromeFixture(), settings: settingsFixture() };
    rerender(
      <Shell>
        <Screen url="/system/users" keys={['system', 'system-users']} />
      </Shell>
    );

    expect(readSettingsOpen()).toEqual({ tab: null });
  });
});

describe('the settings capture listener', () => {
  it('claims a click on an account link, on a work page, in the capture phase', () => {
    render(
      <Shell>
        <Screen url="/trash" />
      </Shell>
    );

    const link = document.createElement('a');
    link.href = '/account/profile';
    document.body.appendChild(link);

    act(() => {
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    });

    expect(screen.getByText('the settings dialog')).toBeTruthy();

    link.remove();
  });

  it('binds nothing on a section page that has no dialog to open', () => {
    props = { chrome: systemChromeFixture(), settings: settingsFixture() };

    render(
      <Shell>
        <Screen url="/system/users" keys={['system', 'system-users']} />
      </Shell>
    );

    const link = document.createElement('a');
    link.href = '/account/profile';
    document.body.appendChild(link);

    const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    act(() => {
      link.dispatchEvent(event);
    });

    // Left alone: the link navigates, which is the answer the server gives.
    expect(event.defaultPrevented).toBe(false);

    link.remove();
  });

  it('unbinds when the shell goes, so a torn-down tree claims no clicks', () => {
    const { unmount } = render(
      <Shell>
        <Screen url="/trash" />
      </Shell>
    );

    unmount();

    const link = document.createElement('a');
    link.href = '/account/profile';
    document.body.appendChild(link);

    const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    link.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);

    link.remove();
  });
});

/**
 * ⚠️ THE SHELL'S OWN HALF OF THE PRIMED COLUMN, WHICH IS THE WIRING AND
 * NOTHING ELSE. `TaskPanelHost.test.tsx` owns what the column draws and when;
 * what this file proves is that the props Inertia hands the SHELL are the
 * props that host reads — the host is mounted here, `usePage()` is the only
 * page-props source in the tree, and nothing threads a prop down to it.
 */
describe('the task panel is handed this page\'s own props', () => {
  afterEach(() => {
    document.body.classList.remove('tasks-split-open');
  });

  it('draws no panel of any kind on an ordinary screen', () => {
    render(
      <Shell>
        <Screen url="/trash" />
      </Shell>
    );

    expect(document.querySelector('[data-task-panel]')).toBeNull();
  });

  it('primes the column on the single-day agenda, empty, from the first paint', () => {
    props = { ...props, view: 'calendar', calendar: { mode: 'day' } };

    render(
      <Shell>
        <Screen url="/mine?view=calendar&cal=day" />
      </Shell>
    );

    // ⚠️ THE EDIT THAT MAKES THIS RED: reading the agenda off anything but
    // `usePage()` in TaskPanelHost.tsx — a prop threaded from the SCREEN
    // would never reach a host the screen does not render.
    expect(document.querySelector('[data-task-panel]')?.getAttribute('data-task-panel')).toBe('split');
    expect(document.body.classList.contains('tasks-split-open')).toBe(true);
  });

  it('leaves the multi-day agenda alone', () => {
    props = { ...props, view: 'calendar', calendar: { mode: 'days' } };

    render(
      <Shell>
        <Screen url="/mine?view=calendar&cal=days" />
      </Shell>
    );

    expect(document.querySelector('[data-task-panel]')).toBeNull();
    expect(document.body.classList.contains('tasks-split-open')).toBe(false);
  });
});

/**
 * The four dialog windows phase 8 part 2b round 4a mounted here, on 2026-09-17,
 * in the same change that deleted their Blade partials and vanilla drivers.
 *
 * ⚠️ WHAT THESE PIN IS THE MOUNT, NOT THE DIALOG. Each host has its own file
 * of tests that renders it directly and owns everything it draws. What only
 * this file can prove is that the host is ON THE PAGE — mounted from Inertia's
 * one persistent layout — because that is exactly the fact every seam in the
 * product depends on and no host's own test can see.
 *
 * ⚠️ AND A MISSING MOUNT IS SILENT, WHICH IS WHY EACH ONE GETS A TEST RATHER
 * THAN A GLANCE AT THE RENDER. None of the four throws when it is absent:
 * `promptStore.ts` falls back to the browser's own `window.prompt()` while
 * nobody is subscribed, and the other three publish a `window.Tasks*` seam
 * whose callers all feature-detect it and simply draw no row. Deleting a line
 * from `Shell.tsx` therefore degrades the product without reddening anything —
 * it has already happened once in this round, on `askSectionName()`, which
 * spent a whole unit opening the browser's grey box on `/mine` because the
 * caller had been re-pointed before the host was mounted.
 */
describe('the four dialog hosts are mounted on every Inertia page', () => {
  afterEach(() => {
    forgetSubscribersPrompt();
    vi.restoreAllMocks();
  });

  /**
   * ⚠️ THE ASSERTION IS THAT `window.prompt` IS NOT CALLED, NOT MERELY THAT A
   * DIALOG APPEARED. `askPrompt` answers from the browser's own box whenever
   * `listeners.size === 0`, and a browser box in jsdom resolves to `null`
   * without drawing anything — so a test that only looked for the dialog node
   * would fail with a confusing absence rather than naming the cause. With
   * `<PromptDialogHost />` deleted from `Shell.tsx` this line is what goes red,
   * and it says which of the two paths ran.
   */
  it('routes askPrompt through the product\'s own dialog, never the browser box', () => {
    const browserBox = vi.fn(() => null);
    vi.stubGlobal('prompt', browserBox);

    render(
      <Shell>
        <Screen url="/trash" />
      </Shell>
    );

    act(() => {
      void askPrompt({ title: 'Name this section', value: 'New section' });
    });

    expect(browserBox).not.toHaveBeenCalled();
    expect(screen.getByTestId('piju-prompt-backdrop')).not.toBeNull();
  });

  /**
   * ⚠️ THE SEAM, NOT THE DIALOG, FOR THE OTHER THREE. `web/menu/row.ts` reads
   * these three off `window` at press time and gates its rows on them —
   * `!!(win.TasksBlockRepeat && win.TasksBlockRepeat.ask)` and its two
   * siblings — so "is the function there" IS the behaviour a reader sees as a
   * row in the ⋯ panel. The stores publish the pure halves at import time; what
   * the MOUNT adds is `ask` / `open`, which is why those are the names checked.
   */
  it('publishes the delete, event-detail and block-repeat seams a menu press reads', () => {
    render(
      <Shell>
        <Screen url="/trash" />
      </Shell>
    );

    const win = window as unknown as {
      TasksDeleteDialog?: { ask?: unknown };
      TasksEventDetail?: { open?: unknown };
      TasksBlockRepeat?: { ask?: unknown };
    };

    expect(typeof win.TasksDeleteDialog?.ask).toBe('function');
    expect(typeof win.TasksEventDetail?.open).toBe('function');
    expect(typeof win.TasksBlockRepeat?.ask).toBe('function');
  });

  /**
   * ⚠️ THE ONE HOST THAT TAKES A PROP, AND THE PROP IS LOAD-BEARING RATHER
   * THAN DECORATIVE. `BlockRepeatDialogHost` publishes `ask` only while its
   * `labels` are non-null, so passing it `null` — or forgetting to thread
   * `chrome.dialogs` to it at all — does not draw an unlabelled editor, it
   * withdraws the editor from the ⋯ panel entirely. That is the correct
   * answer on a guest page and the wrong one everywhere else, and nothing
   * else in the suite can tell the two apart.
   */
  it('offers the repeat editor on a signed-in page and withdraws it without the words', () => {
    const win = window as unknown as { TasksBlockRepeat?: { ask?: unknown } };

    const { unmount } = render(
      <Shell>
        <Screen url="/trash" />
      </Shell>
    );

    expect(typeof win.TasksBlockRepeat?.ask).toBe('function');

    unmount();

    // The guest shape: `HandleInertiaRequests` sends `chrome` as null for a
    // guest screen, so `Shell.tsx`'s `chrome.dialogs?.blockRepeat ?? null`
    // reaches the host as null. A page object older than this bundle (no
    // `dialogs` key at all) arrives the same way — see `types.ts`.
    props = { ...props, chrome: chromeFixture({ dialogs: null }) };

    render(
      <Shell>
        <Screen url="/trash" />
      </Shell>
    );

    expect(win.TasksBlockRepeat?.ask).toBeUndefined();
  });
});

describe('the first-run walkthrough', () => {
  it('starts once for an account still owed it, tells the server when it is left, and leaves the menu able to start it again', () => {
    const sent = vi.fn(async () => new Response('{"success":true,"first":true}', { status: 200 }));
    vi.stubGlobal('fetch', sent);
    props = { chrome: chromeFixture({ tour: true }), settings: settingsFixture() };
    const page = (url: string): React.ReactElement => (
      <Shell>
        <Screen url={url} />
      </Shell>
    );
    const { rerender } = render(page('/'));

    expect(screen.getByTestId('tour')).toBeTruthy();
    const claims = (): unknown[] => sent.mock.calls.filter((call) => String((call as unknown[])[0]).endsWith('/preferences/tour'));
    expect(claims()).toHaveLength(0); // a reload now must still find it owed

    act(() => screen.getByTestId('tour-leave').click());
    expect(claims()).toHaveLength(1);
    expect(replaceProp).toHaveBeenCalledWith('chrome.tour', false); // or Back from another document shows it again
    // The next page object was built before the claim landed: it still says it is owed.
    rerender(page('/mine'));
    expect(screen.queryByTestId('tour')).toBeNull();
    expect(claims()).toHaveLength(1);

    act(() => document.querySelector<HTMLElement>('.tour-item')?.click());
    expect(screen.getByTestId('tour')).toBeTruthy();
    act(() => screen.getByTestId('tour-leave').click());
    expect(document.activeElement).toBe(document.querySelector('.user-menu-button')); // not the row its menu just hid

    act(() => document.querySelector<HTMLElement>('.tour-item')?.click());
    props = { chrome: systemChromeFixture(), settings: settingsFixture() };
    rerender(page('/system/users'));
    props = { chrome: chromeFixture({ tour: false }), settings: settingsFixture() };
    rerender(page('/'));
    expect(screen.queryByTestId('tour')).toBeNull();
    vi.unstubAllGlobals();
  });
});
