/**
 * The chrome's Search row opens the quick box, and does not leave the page.
 *
 * ⚠️ THE REGRESSION THIS PINS. `/search` became an Inertia screen, the rail's
 * Search row became a real `<Link>`, and `web/searchModal.ts`'s href interception
 * — which stands down on `defaultPrevented` so the reader is not asked the
 * same question twice — stopped firing on every Inertia document. The dialog
 * was still loaded, still bound to the `S` key, and unreachable from the three
 * places that draw a Search row. Nothing in the suite noticed, because every
 * assertion about that row was about its `href`.
 *
 * ⚠️ SO THE ASSERTION IS `defaultPrevented`, NOT A ROUTER SPY. What must be
 * true is that Inertia never gets to intercept: its `<Link>` calls the
 * `onClick` prop first and then asks `shouldIntercept()`, which is `false` for
 * an already-prevented event. A mock `<Link>` cannot prove that by not being
 * called; the flag on the event can.
 *
 * ⚠️ `window.TasksSearchModal` IS THE REAL SEAM, NOT A MODULE MOCK. `seams.ts`
 * reads the global `web/searchModal.ts` writes, so a test that stubs the global
 * exercises every line between the press and the module — which is the whole
 * of what broke.
 */

import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BottomBar } from '../BottomBar';
import { Rail } from '../Rail';
import { isSearchLink, searchModalPress } from '../searchModal';
import type { ChromeBottomBar, ChromeLink, ChromeRail, Lit } from '../types';
import { chromeFixture } from './fixture';

vi.mock('@inertiajs/react', () => ({
  usePage: () => ({ props: {} }),
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-inertia {...rest}>
      {children}
    </a>
  ),
  router: { reload: vi.fn(), visit: vi.fn() },
}));

interface Windowish {
  TasksSearchModal?: { open?(): boolean };
}

/** Put the module on the document, answering `opens` when asked. */
function withModal(opens: boolean): ReturnType<typeof vi.fn> {
  const open = vi.fn(() => opens);

  (window as unknown as Windowish).TasksSearchModal = { open };

  return open;
}

function lights(overrides: Partial<Lit> = {}): Lit {
  return { keys: new Set<string>(), pins: new Set<number>(), railMore: false, bottomMore: false, ...overrides };
}

/**
 * ⚠️ `inertia: true`, UNLIKE THE FIXTURE'S. `Chrome::REACT_EXACT` holds
 * `/search`, so the row the reader actually presses is a `<Link>` — the branch
 * the regression lived on.
 */
function railOf(): ChromeRail {
  const rail = chromeFixture().rail!;
  const primary = rail.primary.map((link) =>
    link.key === 'search' ? { ...link, inertia: true } : link
  );

  return { ...rail, primary, pins: [], lens: null };
}

/** The press, dispatched so its `defaultPrevented` can be read back. */
function press(node: Element, init: MouseEventInit = {}): MouseEvent {
  const event = createEvent.click(node, { button: 0, ...init });

  fireEvent(node, event);

  return event as MouseEvent;
}

/** UIkit's offcanvas, only as far as `hideSheet` reaches into it. */
function stubUIkit(): { hide: ReturnType<typeof vi.fn> } {
  const hide = vi.fn();

  (window as unknown as { UIkit: unknown }).UIkit = {
    offcanvas: () => ({ hide }),
    util: { on: vi.fn(), off: vi.fn() },
  };

  return { hide };
}

afterEach(() => {
  delete (window as unknown as Windowish).TasksSearchModal;
  delete (window as unknown as { UIkit?: unknown }).UIkit;
  vi.restoreAllMocks();
});

describe('which row this is', () => {
  const link = (patch: Partial<ChromeLink> = {}): ChromeLink => ({
    key: 'search',
    label: 'Search',
    icon: 'fas fa-magnifying-glass',
    href: '/search',
    inertia: true,
    external: false,
    badge: null,
    ...patch,
  });

  it('is the search row', () => {
    expect(isSearchLink(link())).toBe(true);
    expect(searchModalPress(link())).toBeTypeOf('function');
  });

  it('is not any other row', () => {
    expect(searchModalPress(link({ key: 'home', href: '/' }))).toBeUndefined();
  });

  // The dialog answers ONE question — "where is that task, in this workspace".
  // A Search row pointed anywhere else is a page, and has to stay one.
  it('is not a search row pointed somewhere else', () => {
    expect(isSearchLink(link({ href: '/search?space=13' }))).toBe(false);
    expect(isSearchLink(link({ external: true }))).toBe(false);
  });
});

describe("the rail's Search row", () => {
  it('opens the dialog and never lets Inertia visit', () => {
    const open = withModal(true);

    render(<Rail
        rail={railOf()}
        lit={lights()}
        brand={chromeFixture().brand!}
        user={chromeFixture().user}
        collapsed={false}
      />);

    const event = press(screen.getByText('Search').closest('a')!);

    expect(open).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  // A document whose layout bundle has not run, or an older deploy without the
  // export: the row is a link again rather than a control that does nothing.
  it('leaves the link alone when the module is absent', () => {
    render(<Rail
        rail={railOf()}
        lit={lights()}
        brand={chromeFixture().brand!}
        user={chromeFixture().user}
        collapsed={false}
      />);

    expect(press(screen.getByText('Search').closest('a')!).defaultPrevented).toBe(false);
  });

  it('leaves the link alone when the dialog says it did not open', () => {
    const open = withModal(false);

    render(<Rail
        rail={railOf()}
        lit={lights()}
        brand={chromeFixture().brand!}
        user={chromeFixture().user}
        collapsed={false}
      />);

    const event = press(screen.getByText('Search').closest('a')!);

    expect(open).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(false);
  });

  // ⚠️ ONE TEST PER MODIFIER WOULD BE ONE TEST PER LINE OF THE GUARD. What is
  // being pinned is the rule: "open it over there" is a navigation, and a
  // dialog cannot be opened in another tab.
  it.each([
    ['meta', { metaKey: true }],
    ['ctrl', { ctrlKey: true }],
    ['shift', { shiftKey: true }],
    ['alt', { altKey: true }],
    ['the middle button', { button: 1 }],
  ])('lets %s through to the page', (_name, init) => {
    const open = withModal(true);

    render(<Rail
        rail={railOf()}
        lit={lights()}
        brand={chromeFixture().brand!}
        user={chromeFixture().user}
        collapsed={false}
      />);

    const event = press(screen.getByText('Search').closest('a')!, init);

    expect(open).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});

describe("the phone's Search row", () => {
  const fixture = chromeFixture();
  const bottom: ChromeBottomBar = fixture.bottom!;

  it('opens the dialog from the More sheet, with the sheet dismissed', () => {
    const { hide } = stubUIkit();
    const open = withModal(true);

    render(<BottomBar bottom={bottom} lens={null} lit={lights()} />);

    // The sheet is portaled into `document.body`, so it is queried through the
    // screen rather than the render container — BottomBar.test.tsx's own note.
    const event = press(screen.getByText('Search').closest('a')!);

    expect(open).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);

    // ⚠️ A DIALOG UNDER A FULL-HEIGHT OFFCANVAS IS A DIALOG NOBODY SEES.
    expect(hide).toHaveBeenCalledTimes(1);
  });
});
