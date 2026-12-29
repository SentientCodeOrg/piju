/**
 * The application bar: the org mark, the two anchors `AppBarPage` portals
 * into, the account menu's own half, the tab strip, and the height it
 * publishes for `app-shell.css` to read.
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppBar } from '../AppBar';
import { TimezoneBanner } from '../TimezoneBanner';
import type { ChromeBar, Lit } from '../types';
import { chromeFixture, systemChromeFixture } from './fixture';

vi.mock('@inertiajs/react', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-inertia {...rest}>
      {children}
    </a>
  ),
}));

const NO_LIT: Lit = { keys: new Set(), pins: new Set(), railMore: false, bottomMore: false };
const NO_SUBNAV: ChromeBar = { subnav: [] };
const chrome = chromeFixture();

afterEach(() => {
  document.body.style.removeProperty('--tasks-chrome-h');
  document.body.style.removeProperty('--app-confirm-h');
  document.body.style.removeProperty('--app-confirm-only-h');
});

describe('AppBar', () => {
  it('draws the org mark, the page anchors, and the global half holding the menu', () => {
    const { container } = render(<AppBar brand={chrome.brand} bar={NO_SUBNAV} user={chrome.user} lit={NO_LIT} />);

    const org = container.querySelector('header.app-bar > a.app-bar-org');
    expect(org?.getAttribute('href')).toBe(chrome.brand.href);
    expect(org?.getAttribute('aria-label')).toBe(chrome.brand.label);
    expect(org?.querySelector('img')?.getAttribute('src')).toBe(chrome.brand.wide);

    const lead = container.querySelector('header.app-bar > .app-bar-lead');
    expect(lead?.querySelector('#app-bar-page[data-app-bar-page]')).not.toBeNull();

    const tail = container.querySelector('header.app-bar > .app-bar-actions#app-bar-page-actions');
    expect(tail?.hasAttribute('data-app-bar-page-actions')).toBe(true);

    const applicationHalf = container.querySelector('header.app-bar > .app-bar-global');
    expect(applicationHalf?.querySelector('.user-menu-dropdown')).not.toBeNull();
  });

  it('draws a bar action as an icon link carrying its unseen count', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ count: 3, cap: 9 }))));
    const bar: ChromeBar = {
      subnav: [],
      actions: [{ key: 'activity', label: 'Activity', icon: 'fas fa-wave-square', href: '/activity', inertia: true, external: false, badge: { url: '/activity/unseen', title: ':count new' } }],
    };

    const { container } = render(<AppBar brand={chrome.brand} bar={bar} user={chrome.user} lit={NO_LIT} />);

    const icon = container.querySelector('.app-bar-global > a.app-bar-icon');
    expect(icon?.getAttribute('href')).toBe('/activity');
    await waitFor(() => expect(icon?.querySelector('.app-bar-icon-badge')?.textContent).toBe('3'));
    expect(icon?.getAttribute('aria-label')).toBe('Activity — 3 new');
    vi.unstubAllGlobals();
  });

  it('draws no tab strip when the chrome carries none', () => {
    const { container } = render(<AppBar brand={chrome.brand} bar={NO_SUBNAV} user={chrome.user} lit={NO_LIT} />);

    expect(container.querySelector('.app-bar-nav')).toBeNull();
  });

  it('draws the tab strip inside .app-bar-nav when the chrome carries tabs', () => {
    const system = systemChromeFixture();
    const lit: Lit = { ...NO_LIT, keys: new Set(['system-users']) };

    const { container } = render(<AppBar brand={system.brand} bar={system.bar} user={system.user} lit={lit} />);

    const nav = container.querySelector('header.app-bar > .app-bar-nav');
    expect(nav).not.toBeNull();
    expect(nav?.querySelectorAll('[data-nav-key]').length).toBe(system.bar.subnav.length);
  });

  it('publishes --tasks-chrome-h on document.body after mount', () => {
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 52.4,
      width: 0,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);

    render(<AppBar brand={chrome.brand} bar={NO_SUBNAV} user={chrome.user} lit={NO_LIT} />);

    // Rounded to nearest: 52.4 alone (no `.tasks-toolbar` and no strip in this document).
    expect(document.body.style.getPropertyValue('--tasks-chrome-h')).toBe('52px');

    rect.mockRestore();
  });

  it('tracks every calendar toolbar across navigation and later height changes', async () => {
    let notifyResize: () => void = () => undefined;
    const watched = new Set<Element>();
    const disconnect = vi.fn(() => watched.clear());
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { notifyResize = callback; }
      observe(element: Element): void { watched.add(element); }
      unobserve(element: Element): void { watched.delete(element); }
      disconnect = disconnect;
    });
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element): DOMRect {
      return { height: this.isConnected ? Number(this.getAttribute('data-height') ?? 52) : 0 } as DOMRect;
    });
    const heights: Record<string, number> = { list: 40, agenda: 90, 'multi-day': 120, week: 80, month: 60, year: 44 };
    function Page({ view }: { view: string | null }): React.ReactElement {
      return <><AppBar brand={chrome.brand} bar={NO_SUBNAV} user={chrome.user} lit={NO_LIT} />
        {view !== null && <div key={view} className="tasks-toolbar" data-height={heights[view]} />}</>;
    }
    const { container, rerender, unmount } = render(<Page view="list" />);
    const oldToolbar = container.querySelector('.tasks-toolbar')!;
    expect(document.body.style.getPropertyValue('--tasks-chrome-h')).toBe('92px');
    try {
      rerender(<Page view="agenda" />);
      await waitFor(() => expect(document.body.style.getPropertyValue('--tasks-chrome-h')).toBe('142px'));
      const agendaToolbar = container.querySelector('.tasks-toolbar')!;
      rerender(<Page view="multi-day" />);
      await waitFor(() => expect(document.body.style.getPropertyValue('--tasks-chrome-h')).toBe('172px'));
      const toolbar = container.querySelector('.tasks-toolbar')!;
      expect(watched.has(agendaToolbar)).toBe(false);
      expect(watched.has(oldToolbar)).toBe(false);
      expect(watched.has(toolbar)).toBe(true);
      toolbar.setAttribute('data-height', '130');
      act(() => notifyResize());
      expect(document.body.style.getPropertyValue('--tasks-chrome-h')).toBe('182px');
      for (const view of ['week', 'month', 'year']) {
        const previous = container.querySelector('.tasks-toolbar')!;
        rerender(<Page view={view} />);
        await waitFor(() => expect(document.body.style.getPropertyValue('--tasks-chrome-h')).toBe(`${52 + heights[view]}px`));
        expect(watched.has(previous)).toBe(false);
        expect(watched.has(container.querySelector('.tasks-toolbar')!)).toBe(true);
      }
      rerender(<Page view={null} />);
      await waitFor(() => expect(document.body.style.getPropertyValue('--tasks-chrome-h')).toBe('52px'));
      rerender(<Page view="agenda" />);
      await waitFor(() => expect(document.body.style.getPropertyValue('--tasks-chrome-h')).toBe('142px'));
    } finally {
      unmount();
      expect(disconnect).toHaveBeenCalled();
      rect.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  /**
   * ⚠️ THE DEFECT THIS PINS IS THE ONE THE "Confirm your email address" STRIP
   * FOUND. Every consumer reads this value as a viewport OFFSET, and the two
   * bands' heights only summed to one while `.app-shell` started at the top of
   * the window. The strip is drawn above the shell, so it has to be counted.
   */
  it('counts the confirm-email strip, which is drawn above the shell', () => {
    const strip = document.createElement('div');
    strip.id = 'confirm-email-banner';
    document.body.appendChild(strip);

    const rect = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element): DOMRect {
        const height = this === strip ? 58 : 52.4;

        return { height, width: 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
      });

    render(<AppBar brand={chrome.brand} bar={NO_SUBNAV} user={chrome.user} lit={NO_LIT} />);

    expect(document.body.style.getPropertyValue('--tasks-chrome-h')).toBe('110px');

    rect.mockRestore();
    strip.remove();
  });

  /**
   * ⚠️ THE SECOND STRIP IS THE SAME DEFECT AGAIN, AND `bands()` IS THE ONLY
   * PLACE THAT CAN KNOW ABOUT IT. `#timezone-banner` is drawn by the same
   * `Shell` fragment, in the same slot above `.app-shell`, so every consumer
   * reading `--tasks-chrome-h` as a viewport offset is wrong by its height
   * while it shows — the docked task panel over the toolbar's controls, the
   * drawer's container back over the toolbar's bottom.
   */
  it('counts the time-zone strip, which is drawn in the same slot', () => {
    const strip = document.createElement('div');
    strip.id = 'timezone-banner';
    document.body.appendChild(strip);

    const rect = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element): DOMRect {
        const height = this === strip ? 55 : 52.4;

        return { height, width: 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
      });

    render(<AppBar brand={chrome.brand} bar={NO_SUBNAV} user={chrome.user} lit={NO_LIT} />);

    expect(document.body.style.getPropertyValue('--tasks-chrome-h')).toBe('107px');

    rect.mockRestore();
    strip.remove();
  });

  /**
   * ⚠️ THE SCROLLING-PAGE RESERVATION READS A DIFFERENT PAIR OF PROPERTIES
   * FROM `--tasks-chrome-h` ABOVE — `--app-confirm-h` (the strips' own sum,
   * never the bar's) and `--app-confirm-only-h` (the confirm strip alone,
   * for `#timezone-banner`'s sticky offset in app.css). Desktop's static CSS
   * fallback for both is a fixed 58px/55px pair measured at rest; this pins
   * that this component overwrites them with whatever `getBoundingClientRect`
   * actually reports — the number that is still right once a phone wraps a
   * strip's buttons to their own line, which a static constant cannot be.
   */
  it('publishes --app-confirm-h and --app-confirm-only-h from the strips alone, not the bar', () => {
    const confirm = document.createElement('div');
    confirm.id = 'confirm-email-banner';
    const zone = document.createElement('div');
    zone.id = 'timezone-banner';

    const rect = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element): DOMRect {
        const height = this === confirm ? 91 : this === zone ? 88 : 52.4;

        return { height, width: 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
      });

    try {
      // Confirm strip alone: both properties equal the one strip's height.
      document.body.appendChild(confirm);
      const { unmount: unmountOne } = render(
        <AppBar brand={chrome.brand} bar={NO_SUBNAV} user={chrome.user} lit={NO_LIT} />
      );
      expect(document.body.style.getPropertyValue('--app-confirm-h')).toBe('91px');
      expect(document.body.style.getPropertyValue('--app-confirm-only-h')).toBe('91px');
      unmountOne();
      confirm.remove();
      document.body.style.removeProperty('--app-confirm-h');
      document.body.style.removeProperty('--app-confirm-only-h');

      // Zone strip alone: the total is the zone's height; there is no
      // confirm strip to stick under, so its own property is unset.
      document.body.appendChild(zone);
      const { unmount: unmountTwo } = render(
        <AppBar brand={chrome.brand} bar={NO_SUBNAV} user={chrome.user} lit={NO_LIT} />
      );
      expect(document.body.style.getPropertyValue('--app-confirm-h')).toBe('88px');
      expect(document.body.style.getPropertyValue('--app-confirm-only-h')).toBe('');
      unmountTwo();
      zone.remove();
      document.body.style.removeProperty('--app-confirm-h');

      // Both together: the total is the pair's sum; the confirm strip's own
      // property is unaffected by the zone strip beside it.
      document.body.appendChild(confirm);
      document.body.appendChild(zone);
      render(<AppBar brand={chrome.brand} bar={NO_SUBNAV} user={chrome.user} lit={NO_LIT} />);
      expect(document.body.style.getPropertyValue('--app-confirm-h')).toBe('179px');
      expect(document.body.style.getPropertyValue('--app-confirm-only-h')).toBe('91px');
    } finally {
      rect.mockRestore();
      confirm.remove();
      zone.remove();
    }
  });

  /**
   * ⚠️ AND THE ORDER MAKES IT CERTAIN, WHICH IS WHY THIS RENDERS THE REAL
   * COMPONENT RATHER THAN A STAND-IN `<div>`. `TimezoneBanner` cannot be in
   * any first paint: whether to draw turns on the DEVICE's zone, which only
   * the browser knows, so it decides in a passive `useEffect` — and a passive
   * effect runs AFTER this component's `useLayoutEffect` has already
   * published. The strip can therefore only ever arrive as a mutation, and the
   * mutation observer returns early whenever the band identities match, which
   * they always do for an id `bands()` does not look for. A list that knows
   * the id is both necessary and sufficient; this pins both halves, by
   * watching the height go up when the strip is raised and back down when
   * "Not now" takes it away.
   */
  it('republishes when the real strip is raised after mount, and again when it goes', async () => {
    (window as unknown as { PijuT: unknown }).PijuT = (key: string): string => key;
    vi.spyOn(Intl, 'DateTimeFormat').mockReturnValue({
      resolvedOptions: () => ({ timeZone: 'Pacific/Auckland' }),
    } as unknown as Intl.DateTimeFormat);

    const rect = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element): DOMRect {
        const strip = this.id === 'timezone-banner' || this.closest?.('#timezone-banner') !== null;

        return { height: strip ? 55 : 52.4 } as DOMRect;
      });

    try {
      render(
        <>
          <AppBar brand={chrome.brand} bar={NO_SUBNAV} user={chrome.user} lit={NO_LIT} />
          <TimezoneBanner timezone={{ stored: 'Europe/Rome', auto: false }} />
        </>
      );

      // The bar alone at the moment `publish()` ran; the strip is one passive
      // effect and one mutation behind it.
      await waitFor(() => expect(document.body.style.getPropertyValue('--tasks-chrome-h')).toBe('107px'));
      expect(document.getElementById('timezone-banner')).not.toBeNull();

      fireEvent.click(screen.getByText('timezone_moved_dismiss'));

      await waitFor(() => expect(document.body.style.getPropertyValue('--tasks-chrome-h')).toBe('52px'));
    } finally {
      rect.mockRestore();
      vi.restoreAllMocks();
      delete (window as unknown as { PijuT?: unknown }).PijuT;
      localStorage.clear();
    }
  });
});
