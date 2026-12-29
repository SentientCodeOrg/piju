/**
 * The phone's bottom bar and the More sheet portaled behind it.
 *
 * ⚠️ `@inertiajs/react` IS MOCKED, NOT INERTIA — same shape `Shell.test.tsx`
 * uses. `BottomBar` and `MoreSheet` never call `usePage()` or `router`, but a
 * matching mock keeps this file honest about what a real `<Link>` would do:
 * render an `<a>`, forward `onClick`, and leave everything else to the DOM.
 *
 * ⚠️ THE SHEET IS QUERIED THROUGH `document`, NOT `container`. `MoreSheet`
 * portals into `document.body`, outside the tree `render()` mounts into, so a
 * `container.querySelector` for anything inside `#app-mobile-more` finds
 * nothing by design — see the assertion that proves the portal itself.
 */

import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { closeSettings, forgetSettingsOpen, openSettings } from '../../settings/open';
import type { ChromeBottomBar, Lit } from '../types';
import { BottomBar } from '../BottomBar';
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

const fixture = chromeFixture();
const bottom: ChromeBottomBar = fixture.bottom!;
const lens = fixture.rail!.lens;

function litWith(keys: string[], bottomMore = false): Lit {
  return { keys: new Set(keys), pins: new Set(), railMore: false, bottomMore };
}

/**
 * Dispatches one touch event of the drag gesture at an explicit millisecond.
 *
 * ⚠️ THE STAMP IS THE POINT: `event.timeStamp` IS THE ONLY CLOCK THE GESTURE
 * READS. `MoreSheet` judges a flick by `(currentY - lastY) / (event.timeStamp
 * - lastTime)` against 0.5px per ms, so a drag fired with whatever stamp jsdom
 * puts on the events is decided by how many milliseconds the machine happened
 * to spend between two `fireEvent` calls — back to back that is routinely
 * under 40ms, which silently turns a deliberate 20px nudge into a dismissing
 * flick, the faster or less contended the run the more often. `fireEvent`
 * cannot carry one (`timeStamp` is no part of `EventInit`, and `Event` exposes
 * only a getter for it), so the event is built with `createEvent` and given an
 * own `timeStamp` — which shadows the prototype's getter — before it is
 * dispatched. Distance and velocity then move independently, one rule per test.
 */
function touch(
  node: Element,
  kind: 'touchStart' | 'touchMove' | 'touchEnd',
  at: number,
  clientY?: number,
): void {
  const init =
    clientY === undefined ? { cancelable: true } : { cancelable: true, touches: [{ clientY }] };
  const event = createEvent[kind](node, init);

  Object.defineProperty(event, 'timeStamp', { value: at });
  fireEvent(node, event);
}

afterEach(() => {
  delete (window as unknown as { UIkit?: unknown }).UIkit;
  forgetSettingsOpen();
});

describe('the bar', () => {
  it('draws one item per primary link, keyed by data-nav-key', () => {
    render(<BottomBar bottom={bottom} lens={null} lit={litWith([])} />);

    const items = document.querySelectorAll('nav.app-bottom-bar > [data-nav-key]');

    expect(items).toHaveLength(bottom.primary.length);
    bottom.primary.forEach((link) => {
      expect(document.querySelector(`[data-nav-key="${link.key}"]`)).not.toBeNull();
    });
  });

  it('lights a primary item from lit.keys, and nothing else', () => {
    render(<BottomBar bottom={bottom} lens={null} lit={litWith(['mine'])} />);

    expect(document.querySelector('[data-nav-key="mine"]')?.className).toContain('active');
    expect(document.querySelector('[data-nav-key="home"]')?.className ?? '').not.toContain('active');
  });

  it('draws the More item with its own href, attribute and label', () => {
    render(<BottomBar bottom={bottom} lens={null} lit={litWith([])} />);

    const more = document.querySelector('[data-nav-more]');

    expect(more?.getAttribute('href')).toBe('#app-mobile-more');
    expect(more?.textContent).toContain(bottom.labels.more);
  });

  it('lights the More item from lit.bottomMore, not from any primary key', () => {
    const { rerender } = render(<BottomBar bottom={bottom} lens={null} lit={litWith([], true)} />);

    expect(document.querySelector('[data-nav-more]')?.className).toContain('active');

    rerender(<BottomBar bottom={bottom} lens={null} lit={litWith(['mine'], false)} />);

    expect(document.querySelector('[data-nav-more]')?.className ?? '').not.toContain('active');
  });

  it('renders an inertia primary link as <Link>, and a plain one as <a>', () => {
    const custom: ChromeBottomBar = {
      ...bottom,
      primary: [
        { key: 'inertia-one', label: 'Screen', icon: 'fas fa-star', href: '/screen', inertia: true, external: false, badge: null },
        { key: 'full-load', label: 'Legacy', icon: 'fas fa-star', href: '/legacy', inertia: false, external: false, badge: null },
      ],
    };

    render(<BottomBar bottom={custom} lens={null} lit={litWith([])} />);

    expect(document.querySelector('[data-nav-key="inertia-one"]')?.hasAttribute('data-inertia')).toBe(true);
    expect(document.querySelector('[data-nav-key="full-load"]')?.hasAttribute('data-inertia')).toBe(false);
  });
});

describe('the raised "+"', () => {
  const withAdd: ChromeBottomBar = { ...bottom, add: { label: 'Add task' } };

  it('is drawn in the middle slot, as a quick-add opener, when add is set and a dialog is present', () => {
    const { container } = render(<BottomBar bottom={withAdd} lens={null} lit={litWith([])} addable />);
    const nav = container.querySelector('nav.app-bottom-bar')!;
    const add = nav.querySelector('button[data-quick-add-open]') as HTMLElement;

    expect(add.getAttribute('aria-label')).toBe('Add task');
    expect(Array.from(nav.children).indexOf(add)).toBe(Math.floor(bottom.primary.length / 2));
  });

  it('does not throw for a bar restored from history that predates `add`', () => {
    const old = { ...bottom } as Partial<ChromeBottomBar> as ChromeBottomBar;
    delete (old as { add?: unknown }).add;
    const { container } = render(<BottomBar bottom={old} lens={null} lit={litWith([])} addable />);
    expect(container.querySelector('[data-quick-add-open]')).toBeNull();
  });

  it('is absent when add is null, or when no quick-add dialog is on the page', () => {
    const none = render(<BottomBar bottom={bottom} lens={null} lit={litWith([])} addable />);
    expect(none.container.querySelector('[data-quick-add-open]')).toBeNull();
    none.unmount();

    const noDialog = render(<BottomBar bottom={withAdd} lens={null} lit={litWith([])} />);
    expect(noDialog.container.querySelector('[data-quick-add-open]')).toBeNull();
  });
});

describe('the sheet', () => {
  it('is portaled to document.body, carrying the uk-offcanvas attribute', () => {
    const { container } = render(<BottomBar bottom={bottom} lens={null} lit={litWith([])} />);

    const sheet = document.getElementById('app-mobile-more');

    expect(sheet).not.toBeNull();
    expect(container.contains(sheet)).toBe(false);
    expect(sheet?.getAttribute('uk-offcanvas')).toBe('overlay: true');
  });

  it('draws the handle with its label', () => {
    render(<BottomBar bottom={bottom} lens={null} lit={litWith([])} />);

    expect(document.querySelector('#app-mobile-more .app-sheet-handle')?.getAttribute('aria-label')).toBe(
      bottom.labels.close
    );
  });

  it('draws headers, dividers and links in the order the fixture gives them', () => {
    render(<BottomBar bottom={bottom} lens={null} lit={litWith([])} />);

    const rows = Array.from(document.querySelectorAll('#app-mobile-more > .uk-offcanvas-bar > .app-sheet-nav > li'));

    expect(rows).toHaveLength(bottom.sheet.length);

    rows.forEach((row, index) => {
      const entry = bottom.sheet[index]!;

      if (entry.type === 'header') {
        expect(row.className).toBe('app-sheet-header');
        expect(row.textContent).toBe(entry.label);
      } else if (entry.type === 'divider') {
        expect(row.className).toBe('app-sheet-divider');
        expect(row.getAttribute('role')).toBe('separator');
      } else {
        const anchor = row.querySelector('a');

        expect(anchor?.getAttribute('href')).toBe(entry.link.href);
        expect(anchor?.textContent).toContain(entry.link.label);
      }
    });
  });

  it('never repeats a primary key as a sheet row', () => {
    render(<BottomBar bottom={bottom} lens={null} lit={litWith([])} />);

    const primaryHrefs = new Set(bottom.primary.map((link) => link.href));
    const sheetLinks = Array.from(document.querySelectorAll('#app-mobile-more .app-sheet-nav a'));

    sheetLinks.forEach((anchor) => {
      expect(primaryHrefs.has(anchor.getAttribute('href') ?? '')).toBe(false);
    });
  });

  it('lights a sheet link from lit.keys', () => {
    render(<BottomBar bottom={bottom} lens={null} lit={litWith(['system-users'])} />);

    expect(screen.getByText('Users').closest('a')?.className).toContain('active');
    expect(screen.getByText('Usage').closest('a')?.className ?? '').not.toContain('active');
  });

  it('renders an inertia sheet link as <Link>, and a plain one as <a>', () => {
    render(<BottomBar bottom={bottom} lens={null} lit={litWith([])} />);

    // Trash is inertia: true in the fixture; Search is not.
    expect(screen.getByText('Trash').closest('a')?.hasAttribute('data-inertia')).toBe(true);
    expect(screen.getByText('Search').closest('a')?.hasAttribute('data-inertia')).toBe(false);
  });
});

describe('the flat lens', () => {
  it('renders nothing when the page does not narrow', () => {
    render(<BottomBar bottom={bottom} lens={null} lit={litWith([])} />);

    expect(document.querySelector('.app-rail-lens-flat')).toBeNull();
  });

  it('renders nothing for a fixed lens, which has no list to offer', () => {
    // `Chrome::fixedLens()` on a page that cannot narrow: an empty "Workspace" header otherwise.
    render(<BottomBar bottom={bottom} lens={{ ...lens!, options: [], disabled: true }} lit={litWith([])} />);

    expect(document.querySelector('.app-rail-lens-flat')).toBeNull();
  });

  it('renders the header, one row per option, and the divider after', () => {
    render(<BottomBar bottom={bottom} lens={lens} lit={litWith([])} />);

    const list = document.querySelector('.app-rail-lens-flat');
    const rows = Array.from(list?.children ?? []);

    // header + 3 options (all workspaces, Alpha Org, Beta Org) + divider
    expect(rows).toHaveLength(5);
    expect(rows[0]?.className).toBe('app-sheet-header');
    expect(rows[0]?.textContent).toBe(lens!.label);
    expect(rows[4]?.className).toBe('app-sheet-divider');
  });

  it('marks the current option with aria-current, and none other', () => {
    render(<BottomBar bottom={bottom} lens={lens} lit={litWith([])} />);

    const current = screen.getByText('Alpha Org').closest('a');
    const other = screen.getByText('Beta Org').closest('a');

    expect(current?.getAttribute('aria-current')).toBe('true');
    expect(current?.className).toContain('active');
    expect(other?.getAttribute('aria-current')).toBeNull();
  });

  it('draws the glyph for "all workspaces" and a workspace with no mark, and a picture for one that has one', () => {
    render(<BottomBar bottom={bottom} lens={lens} lit={litWith([])} />);

    const all = screen.getByText('All workspaces').closest('a');
    const beta = screen.getByText('Beta Org').closest('a');

    expect(all?.querySelector('i')?.className).toBe('fas fa-city');
    expect(beta?.querySelector('img')?.getAttribute('src')).toBe('/marks/beta.png');
  });
});

describe('UIkit absent', () => {
  it('renders without throwing, and a swipe on the handle does nothing', () => {
    expect(() => render(<BottomBar bottom={bottom} lens={null} lit={litWith([])} />)).not.toThrow();

    const bar = document.querySelector('#app-mobile-more .uk-offcanvas-bar') as HTMLElement;
    const handle = document.querySelector('#app-mobile-more .app-sheet-handle') as HTMLElement;

    // No listener bound means the drag has no observable effect at all: the
    // bar never picks up the inline transform the real gesture would apply.
    expect(() => {
      touch(handle, 'touchStart', 0, 100);
      touch(bar, 'touchMove', 1000, 250);
      touch(bar, 'touchEnd', 1000);
    }).not.toThrow();

    expect(bar.style.transform).toBe('');
  });
});

describe('UIkit present', () => {
  function stubUIkit(): { hide: ReturnType<typeof vi.fn> } {
    const hide = vi.fn();
    const on = vi.fn();
    const off = vi.fn();

    (window as unknown as { UIkit: unknown }).UIkit = {
      offcanvas: () => ({ hide }),
      util: { on, off },
    };

    return { hide };
  }

  /**
   * The three tests below are the two dismissal rules, taken one at a time:
   * 90px of travel, or 0.5px per ms of final velocity. Each drag is one
   * `touchmove`, so the distance and the speed are both read straight off the
   * numbers passed to `touch()` — see its note on why the stamps are explicit.
   */
  it('hides the sheet on a slow drag of more than 90px down', () => {
    const { hide } = stubUIkit();

    render(<BottomBar bottom={bottom} lens={null} lit={litWith([])} />);

    const bar = document.querySelector('#app-mobile-more .uk-offcanvas-bar')!;
    const handle = document.querySelector('#app-mobile-more .app-sheet-handle')!;

    // 150px over a full second is 0.15px per ms, well under the flick
    // threshold: the distance rule dismisses this one on its own.
    touch(handle, 'touchStart', 0, 100);
    touch(bar, 'touchMove', 1000, 250);
    touch(bar, 'touchEnd', 1000);

    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('hides the sheet on a fast flick that never travels 90px', () => {
    const { hide } = stubUIkit();

    render(<BottomBar bottom={bottom} lens={null} lit={litWith([])} />);

    const bar = document.querySelector('#app-mobile-more .uk-offcanvas-bar')!;
    const handle = document.querySelector('#app-mobile-more .app-sheet-handle')!;

    // The same 20px the slow drag below ignores, in 5ms: 4px per ms, eight
    // times the threshold. Only the velocity rule can dismiss this one.
    touch(handle, 'touchStart', 0, 100);
    touch(bar, 'touchMove', 5, 120);
    touch(bar, 'touchEnd', 5);

    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('does not hide the sheet on a slow drag of less than 90px', () => {
    const { hide } = stubUIkit();

    render(<BottomBar bottom={bottom} lens={null} lit={litWith([])} />);

    const bar = document.querySelector('#app-mobile-more .uk-offcanvas-bar')!;
    const handle = document.querySelector('#app-mobile-more .app-sheet-handle')!;

    // 20px over a full second is 0.02px per ms: neither rule fires.
    touch(handle, 'touchStart', 0, 100);
    touch(bar, 'touchMove', 1000, 120);
    touch(bar, 'touchEnd', 1000);

    expect(hide).not.toHaveBeenCalled();
  });

  it('hides the sheet when an inertia link is clicked', () => {
    const { hide } = stubUIkit();

    render(<BottomBar bottom={bottom} lens={null} lit={litWith([])} />);

    fireEvent.click(screen.getByText('Trash').closest('a')!);

    expect(hide).toHaveBeenCalledTimes(1);
  });

  /**
   * ⚠️ AN ACCOUNT ROW OPENS A DIALOG INSTEAD OF VISITING, AND THE SHEET IS
   * STILL OPEN OVER IT. `settings/capture.ts` claims that click in the capture
   * phase and stops propagation — no visit, no re-render of this component,
   * and UIkit's own delegated close denied along with everything else. The
   * sheet therefore watches the store: the closed → open edge is its cue.
   * dev-docs/2026-09-05-react-settings-dialog.md §3.1.
   */
  it('hides itself when the settings dialog opens, whoever opened it', () => {
    const { hide } = stubUIkit();

    render(<BottomBar bottom={bottom} lens={null} lit={litWith([])} />);

    openSettings('account-profile');

    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('asks UIkit nothing when the dialog only switches tab, or closes', () => {
    const { hide } = stubUIkit();

    render(<BottomBar bottom={bottom} lens={null} lit={litWith([])} />);

    openSettings('account-profile');
    expect(hide).toHaveBeenCalledTimes(1);

    openSettings('account-security');
    closeSettings();

    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('does not hide itself for a dialog that was already open when it mounted', () => {
    const { hide } = stubUIkit();

    openSettings('account-profile');

    render(<BottomBar bottom={bottom} lens={null} lit={litWith([])} />);

    expect(hide).not.toHaveBeenCalled();
  });
});
