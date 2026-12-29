/**
 * The desktop rail: what it draws from the chrome prop, and the four things it
 * does that the server cannot — the unseen count, the ✕, the reorder, and the
 * two flyouts.
 *
 * ⚠️ THE ROWS ARE `@piju/ui` NOW, SO THE HANDLES ARE `data-*` AND NOT CLASSES.
 * `Rail.tsx` is the HOST — the `<aside>`, the sticky child, the brand, the
 * panels, the transport — and the column inside it is
 * `@piju/ui/components/app/chrome/Rail`, which is React Native and therefore
 * has no `className` to give. Every `.app-sidebar-*` selector below that named
 * a row became the portable component's own mark: `.app-sidebar-link` →
 * `[data-rail-link]`, `.app-sidebar-pin-row` → `[data-rail-pin]`,
 * `.app-sidebar-pin` → `[data-rail-pin-link]`, and so on. The QUESTIONS are
 * unchanged; only the way this file names an element is. The selectors that
 * still say `.app-sidebar` — the band, the sticky box, the brand and its two
 * marks, and `.uk-dropdown` — are unchanged because those elements still are.
 *
 * ⚠️ AND "IS IT LIT" IS READ OFF THE INLINE STYLE, NOT A CLASS.
 * react-native-web writes a component's own style as `style="…"` on the
 * element (measured against this very tree), so an active row carries the
 * surface fill and an idle one carries none — which is a stronger question
 * than `className` contains 'active' was, because it fails if the fill is
 * dropped while the class survives.
 *
 * ⚠️ THE ATTRIBUTE ASSERTIONS ARE NOT PEDANTRY, AND THEY OUTLIVE THE MODULES
 * THAT MADE THEM NECESSARY. `space-identity.js` acted on
 * `[data-identity-space]` through a listener delegated on the DOCUMENT, and
 * `space-pin.js` did the same for `[data-pin-id]` and `[data-unpin]`. Both are
 * deleted now — identity's with the Blade board (`b2dd408d`), pin's in round 6
 * (2026-09-18) — so neither can fight this component for a press today.
 *
 * ⚠️ WHICH IS NOT A REASON TO DROP THESE ASSERTIONS. They are what stops the
 * markup drifting back to names that mean "a document-level script owns this
 * row", and `Rail.tsx`'s own docblock asks the next reader not to reintroduce
 * one. A row that grew one back would say so to anything that later looks,
 * and nothing else in the suite would notice.
 *
 * ⚠️ `@inertiajs/react` IS MOCKED, NOT INERTIA. The rail reads two things from
 * it: `<Link>` for a destination that is already React, and `router.reload()`
 * for "the rail is the server's list, ask for it again". Stubbing the reload
 * also makes "did this act re-ask?" assertable, which is the difference between
 * a held write and a done one.
 */

import { act, fireEvent, render, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RAIL_CUSTOMISE } from '../../contextMenu';
import { Rail } from '../Rail';
import type { ChromePin, ChromeRail, Lit } from '../types';
import { chromeFixture } from './fixture';

// ⚠️ `visit` JOINED `reload` IN THE MOCK, AND THAT IS THE PORT'S ONE REAL
// CHANGE OF MECHANISM. The rail's rows used to BE `<Link>`s, so "is this an
// Inertia destination?" could be asked of the element. A portable row is one
// `<a href>` whichever it is — `@piju/ui`'s `Pressable` calls `onPress` with no
// event, so a row wired to both an href and a callback cannot preventDefault
// the anchor and a ⌘-press would do both things — so the host claims the press
// itself and calls `router.visit()`. Stubbing it is how "did the shell answer
// this press, or was it left to the browser?" is still assertable.
const { reload, visit } = vi.hoisted(() => ({ reload: vi.fn(), visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-inertia {...rest}>
      {children}
    </a>
  ),
  router: { reload, visit },
}));

/** Nothing lit, which is the state every assertion starts from. */
function lights(overrides: Partial<Lit> = {}): Lit {
  return { keys: new Set<string>(), pins: new Set<number>(), railMore: false, bottomMore: false, ...overrides };
}

function railOf(patch: Partial<ChromeRail> = {}): ChromeRail {
  const rail = chromeFixture().rail!;

  return { ...rail, ...patch };
}

/** The same rail with nothing to fetch, for a test that is about something else. */
function quiet(patch: Partial<ChromeRail> = {}): ChromeRail {
  const rail = railOf(patch);

  return { ...rail, primary: rail.primary.map((link) => ({ ...link, badge: null })) };
}

function draw(rail: ChromeRail, lit: Lit = lights(), collapsed = false): ReturnType<typeof render> {
  const { brand, user } = chromeFixture();

  return render(
    <Rail rail={rail} brand={brand} lit={lit} collapsed={collapsed} user={user} />
  );
}

/** Answer every `fetch` with this status and body, and report what was asked. */
function answering(status: number, body: unknown): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(async () =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  );

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

/** What the product's notification was told. */
const notified: Array<Record<string, string>> = [];

beforeEach(() => {
  reload.mockClear();
  visit.mockClear();
  notified.length = 0;
  (window as unknown as Record<string, unknown>).UIkit = {
    notification: (options: Record<string, string>) => notified.push(options),
  };

  // A body with no `count` in it: the badge asks, learns nothing, stays hidden.
  answering(200, {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as unknown as Record<string, unknown>).UIkit;
  // jsdom ships none of its own; the drag tests below put one there.
  delete (document as unknown as Record<string, unknown>).elementFromPoint;
});

describe('what the rail draws', () => {
  it('draws the mark, the destinations, the pinned boards and the foot', () => {
    const { container } = draw(quiet());

    expect(container.querySelector('aside.app-sidebar > .app-sidebar-sticky')).not.toBeNull();
    expect(container.querySelector('[data-rail-head] .app-sidebar-brand-wide')?.getAttribute('src')).toBe(
      '/assets/img/logo.svg'
    );
    expect(container.querySelector('[data-nav-key="home"]')?.textContent).toBe('Home');
    expect(container.querySelector('[data-nav-key="spaces"]')).not.toBeNull();

    const foot = container.querySelector('[data-rail-foot]');

    expect(foot?.querySelector('[data-nav-key="trash"]')).not.toBeNull();
    expect(foot?.querySelector('[data-nav-key="system"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-rail-pin]')).toHaveLength(2);
  });

  // The toggle lives in the top bar on the web (AppBar.tsx), not in the rail's head.
  it('draws no toggle of its own', () => {
    const { container } = draw(quiet());

    expect(container.querySelector('[data-rail-toggle]')).toBeNull();
  });

  // ⚠️ THE IDENTITY CARD CARRIES THESE TWO NOW, PRESENTATIONALLY — the server's
  // own `rail.bottom` is untouched (`ChromePropsTest` pins that); this is the
  // one place the filter happens.
  it('draws the foot list without the account and workspace rows the identity card now carries', () => {
    const { container } = draw(quiet());
    const foot = container.querySelector('[data-rail-foot]');

    expect(foot?.querySelector('[data-nav-key="trash"]')).not.toBeNull();
    expect(foot?.querySelector('[data-nav-key="system"]')).not.toBeNull();
    expect(foot?.querySelector('[data-nav-key="account"]')).toBeNull();
    expect(foot?.querySelector('[data-nav-key="workspace"]')).toBeNull();
  });

  it('draws the identity card after the foot list, inside one foot-group as the sticky column\'s last child', () => {
    const { container } = draw(quiet());
    const sticky = container.querySelector('.app-sidebar-sticky') as HTMLElement;
    // ⚠️ THE COLUMN IS ONE ELEMENT INSIDE THE STICKY BOX NOW, and it is what
    // the "last child" question has to be asked of: the sticky box's own last
    // child is the portable rail's root, and the `margin-top: auto` that pushes
    // the foot group down is inside THAT column.
    const root = sticky.querySelector('[data-rail-root]') as HTMLElement;
    const group = root.querySelector('[data-rail-foot-group]') as HTMLElement;
    const foot = root.querySelector('[data-rail-foot]') as HTMLElement;
    const card = root.querySelector('[data-rail-user-slot]') as HTMLElement;

    expect(root).not.toBeNull();
    expect(group).not.toBeNull();
    expect(foot).not.toBeNull();
    expect(card).not.toBeNull();
    expect(sticky.lastElementChild).toBe(root);
    expect(root.lastElementChild).toBe(group);
    expect(group.lastElementChild).toBe(card);
    expect(foot.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card.querySelector('.user-menu-button')).not.toBeNull();
  });

  it('draws no square mark where a workspace has none, and one where it has', () => {
    const bare = draw(quiet());

    expect(bare.container.querySelector('.app-sidebar-brand-square')).toBeNull();
    bare.unmount();

    const { brand, user } = chromeFixture();
    const { container } = render(
      <Rail
        rail={quiet()}
        brand={{ ...brand, square: '/marks/square.png' }}
        lit={lights()}
        collapsed={false}
       
        user={user}
      />
    );

    expect(container.querySelector('.app-sidebar-brand-square')?.getAttribute('src')).toBe('/marks/square.png');
  });

  it('draws a pin with its name, its workspace, its own face and its colour', () => {
    const { container } = draw(quiet());
    const rows = container.querySelectorAll<HTMLElement>('[data-rail-pin]');
    const glyphed = rows[0]!;
    const emojied = rows[1]!;

    expect(glyphed.querySelector('[data-rail-pin-link]')?.textContent).toContain('Marketing site');
    expect(glyphed.querySelector('[data-rail-pin-org]')?.textContent).toBe('Alpha Org');

    // ⚠️ THE COLOUR IS ON THE GLYPH, NOT A `--identity-color` ON THE ROW. The
    // custom property existed so `space-identity.js` could repaint a renamed
    // board's row from OUTSIDE React, and so the stylesheet could fall back to
    // the rail's own inks through `var(--identity-color, …)`. That module is
    // deleted, a portable component cannot read a custom property at all, and
    // the fallback is now the `??` in the component — so the board's colour
    // arrives where it is drawn. `#123456`, as react-native-web serialises it.
    expect((glyphed.querySelector('[data-rail-pin-face="class"]') as HTMLElement).style.color).toBe(
      'rgb(18, 52, 86)'
    );

    // ⚠️ ONE FACE IS DRAWN, NOT THREE WITH TWO HIDDEN. The three-in-the-markup
    // shape was `space-identity.js`'s: it swapped `hidden` between them in
    // place. Nothing swaps them now, and React Native has no `hidden`
    // attribute — so the face a board wears is the face that is rendered, and
    // the other two are absent.
    expect(glyphed.querySelector('[data-rail-pin-face="class"] i.fa-star')).not.toBeNull();
    expect(glyphed.querySelector('[data-rail-pin-face="emoji"]')).toBeNull();
    expect(glyphed.querySelector('img')).toBeNull();

    expect(emojied.querySelector('[data-rail-pin-face="emoji"]')?.textContent).toBe('🚀');
    expect(emojied.querySelector('[data-rail-pin-face="class"]')).toBeNull();
    expect(emojied.querySelector('img')).toBeNull();
  });

  /**
   * ⚠️ THE OTHER HALF OF THE RULE THE `--identity-color` FALLBACK CARRIED, and
   * the half a test that only checks a coloured board would never see: a board
   * with no colour of its own must still take the rail's quiet icon ink when
   * the row is idle and the ACCENT when it is active. Written as its own case
   * because the fixture's colourless pin wears an emoji, which has no ink.
   */
  it('gives a board with no colour of its own the rail\'s own inks', () => {
    const plain: ChromePin = {
      id: 31,
      name: 'Plain',
      workspace: '',
      url: '/spaces/31-plain',
      icon: 'fas fa-table-columns',
      emoji: '',
      image: '',
      color: null,
      inertia: false,
      unpinUrl: '/spaces/31/pin',
    };

    const idle = draw(quiet({ pins: [plain] }));
    const idleInk = (idle.container.querySelector('[data-rail-pin-face="class"]') as HTMLElement).style.color;

    idle.unmount();

    const { container } = draw(quiet({ pins: [plain] }), lights({ pins: new Set([31]) }));
    const litInk = (container.querySelector('[data-rail-pin-face="class"]') as HTMLElement).style.color;

    expect(idleInk).not.toBe('');
    expect(litInk).not.toBe('');
    expect(litInk).not.toBe(idleInk);
  });

  it('draws a picture face where the board has one', () => {
    const pin: ChromePin = {
      id: 7,
      name: 'Design',
      workspace: '',
      url: '/spaces/7-design',
      icon: '',
      emoji: '',
      image: '/marks/design.png',
      color: null,
      inertia: false,
      unpinUrl: '/spaces/7/pin',
    };

    const { container } = draw(quiet({ pins: [pin] }));
    const row = container.querySelector<HTMLElement>('[data-rail-pin]')!;

    // ⚠️ THE `<img>` IS react-native-web's OWN. `@piju/ui`'s `Image` paints the
    // picture as a background and keeps a real `<img src>` beside it for
    // assistive tech, which is the element carrying the URL here.
    expect(row.querySelector('img')?.getAttribute('src')).toBe('/marks/design.png');
    expect(row.querySelector('[data-rail-pin-face="class"]')).toBeNull();
    expect(row.querySelector('[data-rail-pin-face="emoji"]')).toBeNull();
    expect(row.querySelector('[data-rail-pin-org]')).toBeNull();
  });

  it('lights what the shell says is lit, and nothing else', () => {
    const { container } = draw(quiet(), lights({ keys: new Set(['spaces']), pins: new Set([13]) }));
    const lit = container.querySelector<HTMLElement>('[data-nav-key="spaces"]')!;
    const idle = container.querySelector<HTMLElement>('[data-nav-key="home"]')!;

    // ⚠️ THE FILL, WHERE THIS USED TO READ THE `active` CLASS. A portable row
    // carries its state as style, so the active surface IS the assertion — and
    // an idle row must carry no fill at all rather than a different one.
    expect(lit.style.backgroundColor).not.toBe('');
    expect(lit.getAttribute('aria-current')).toBe('page');
    expect(idle.style.backgroundColor).toBe('');
    expect(idle.getAttribute('aria-current')).toBeNull();

    const rows = container.querySelectorAll('[data-rail-pin]');

    // ⚠️ `!`, NOT `?.` — see `Shell.test.tsx`: `expect(undefined).not.toBe('')`
    // passes, so an absent row would not fail this.
    expect(rows[0]!.querySelector<HTMLElement>('[data-rail-pin-link]')!.style.backgroundColor).not.toBe('');
    expect(rows[0]?.querySelector('[data-rail-pin-link]')?.getAttribute('aria-current')).toBe('page');
    expect(rows[1]?.querySelector<HTMLElement>('[data-rail-pin-link]')?.style.backgroundColor).toBe('');
    expect(rows[1]?.querySelector('[data-rail-pin-link]')?.getAttribute('aria-current')).toBeNull();
  });

  /**
   * ⚠️ THE SAME QUESTION, ASKED OF THE WIRE RATHER THAN OF THE ELEMENT. It used
   * to read `data-inertia` off the row, because a React destination WAS a
   * `<Link>` and a Blade one was an `<a>`. Every row is one `<a href>` now, so
   * what distinguishes them is what happens on a press: the shell claims a
   * React destination (default prevented, `router.visit`) and leaves a Blade
   * one entirely alone, href and all, for the browser to follow.
   */
  it('claims the press for a React destination and leaves a Blade one to the browser', () => {
    const { container } = draw(quiet());
    // Trash is `inertia: true` in the fixture; Home is not.
    const react = container.querySelector<HTMLElement>('[data-nav-key="trash"]')!;
    const blade = container.querySelector<HTMLElement>('[data-nav-key="home"]')!;

    expect(react.getAttribute('href')).toBe('/trash');
    expect(blade.getAttribute('href')).toBe('/');

    expect(fireEvent.click(blade)).toBe(true);
    expect(visit).not.toHaveBeenCalled();

    // `fireEvent` answers false when a handler prevented the default, which is
    // exactly what "the shell answered this press" means here.
    expect(fireEvent.click(react)).toBe(false);
    expect(visit).toHaveBeenCalledWith('/trash');
  });

  /**
   * ⚠️ THE ONLY TEST THAT PROVES THE WIRE, NOT JUST THE DEFAULT. Every pin
   * `Chrome::pins()` sends today is `inertia: false` (`ChromePropsTest`), so a
   * suite that only draws the fixture's own pins would never render the
   * `<Link>` branch at all. This flips one pin to `inertia: true` by hand —
   * the board port's later flip in miniature — and checks both the anchor a
   * reader on a still-Blade board keeps, and the drag guard `Rail.tsx`'s own
   * ⚠️ says both branches must carry, or reordering breaks silently the day
   * the flag goes true.
   */
  it('claims a pin\'s press when it is React and leaves a Blade board to the browser', () => {
    const blade: ChromePin = {
      id: 21,
      name: 'Still Blade',
      workspace: '',
      url: '/spaces/21-still-blade',
      icon: '',
      emoji: '',
      image: '',
      color: null,
      inertia: false,
      unpinUrl: '/spaces/21/pin',
    };
    const react: ChromePin = { ...blade, id: 22, name: 'Already React', url: '/spaces/22-already-react', inertia: true, unpinUrl: '/spaces/22/pin' };

    const { container } = draw(quiet({ pins: [blade, react] }));
    const rows = container.querySelectorAll<HTMLAnchorElement>('[data-rail-pin-link]');
    const bladeLink = rows[0]!;
    const reactLink = rows[1]!;

    expect(bladeLink.getAttribute('href')).toBe('/spaces/21-still-blade');
    expect(reactLink.getAttribute('href')).toBe('/spaces/22-already-react');

    expect(fireEvent.click(bladeLink)).toBe(true);
    expect(visit).not.toHaveBeenCalled();

    expect(fireEvent.click(reactLink)).toBe(false);
    expect(visit).toHaveBeenCalledWith('/spaces/22-already-react');

    // ⚠️ THE DRAG GUARD MOVED TO THE STYLESHEET, AND IT HAD TO. `draggable` is
    // not a React Native prop and `-webkit-user-drag` is not a React Native
    // style, so neither can be written by the portable row; `app-sidebar.css`
    // hangs both off the row's own `[data-rail-pin-reorder]` mark instead —
    // the same bargain the repo already keeps for `:hover`. What is assertable
    // here is that the mark is on every arrangeable row, which is what the rule
    // matches; jsdom applies no stylesheet, so the property itself is not.
    for (const row of container.querySelectorAll('[data-rail-pin]')) {
      expect(row.hasAttribute('data-rail-pin-reorder')).toBe(true);
    }
  });

  it('carries no attribute the vanilla modules act on', () => {
    const { container } = draw(quiet());

    expect(container.querySelector('[data-pin-id]')).toBeNull();
    expect(container.querySelector('[data-pin-reorder]')).toBeNull();
    expect(container.querySelector('[data-unpin]')).toBeNull();
    expect(container.querySelector('[data-identity-space]')).toBeNull();
    expect(container.querySelector('[data-identity-glyph]')).toBeNull();
    expect(container.querySelector('[data-identity-tip]')).toBeNull();
    expect(container.querySelector('#tasksActivityBadge')).toBeNull();
  });
});

describe('the tooltips', () => {
  it('writes the real attribute only while the rail is shut', () => {
    const open = draw(quiet());

    expect(open.container.querySelector('[data-nav-key="home"]')?.getAttribute('data-tip')).toBe('');
    open.unmount();

    const { container } = draw(quiet(), lights(), true);

    expect(container.querySelector('[data-nav-key="home"]')?.getAttribute('data-tip')).toBe('Home');
  });

  it('says which keys open the search, open or shut — `mod` is Ctrl off a Mac', () => {
    const withKeys = (rail: ChromeRail): ChromeRail => ({
      ...rail,
      primary: rail.primary.map((link) => (link.key === 'search' ? { ...link, shortcut: 'mod+K / S' } : link)),
    });
    const open = draw(withKeys(quiet()));

    expect(open.container.querySelector('[data-nav-key="search"]')?.getAttribute('data-tip')).toBe('Search · Ctrl+K / S');
    open.unmount();

    const { container } = draw(withKeys(quiet()), lights(), true);

    expect(container.querySelector('[data-nav-key="search"]')?.getAttribute('data-tip')).toBe('Search · Ctrl+K / S');
  });

  it('carries a board name as plain text — the tooltip draws it as text, never HTML', () => {
    const pin: ChromePin = {
      id: 4,
      name: '<b>Q3</b> & "co"',
      workspace: '',
      url: '/spaces/4-q3',
      icon: '',
      emoji: '',
      image: '',
      color: null,
      inertia: false,
      unpinUrl: '/spaces/4/pin',
    };

    const { container } = draw(quiet({ pins: [pin] }), lights(), true);

    expect(container.querySelector('[data-rail-pin-link]')?.getAttribute('data-tip')).toBe('<b>Q3</b> & "co"');
  });
});

describe('the pinned block', () => {
  it('keeps its heading over an empty list and says what an empty one means', () => {
    const { container } = draw(quiet({ pins: [] }));

    expect(container.querySelector('[data-rail-pins-head]')?.textContent).toBe('Pinned');
    expect(container.querySelector('[data-rail-pins-empty]')?.textContent).toBe(
      'Pin a space from its header and it will show up here.'
    );
    expect(container.querySelector('[data-rail-pins-hint]')).toBeNull();
  });

  it('does not advertise a reorder that one row cannot do', () => {
    const one = draw(quiet({ pins: [chromeFixture().rail!.pins[0]!] }));

    expect(one.container.querySelector('[data-rail-pins-hint]')).toBeNull();
    one.unmount();

    const { container } = draw(quiet());

    expect(container.querySelector('[data-rail-pins-hint]')?.textContent).toBe('Drag, or Alt + ↑ ↓, to reorder');
  });
});

describe('the unseen count', () => {
  function badge(): HTMLElement | null {
    return document.querySelector('[data-rail-badge]');
  }

  it('asks the endpoint the server named, and draws the number', async () => {
    const fetching = answering(200, { count: 3, cap: 9 });

    draw(railOf());

    await waitFor(() => {
      expect(badge()?.textContent).toBe('3');
    });

    expect(fetching.mock.calls[0]?.[0]).toBe('/activity/unseen');
    expect((fetching.mock.calls[0]?.[1] as RequestInit).credentials).toBe('same-origin');
    // ⚠️ "DRAWN" RATHER THAN "NOT HIDDEN". The pill shipped as a `hidden`
    // `<span>` because `activity-badge.js` filled a span the server had already
    // written; React has owned it since the rail crossed, React Native has no
    // `hidden` attribute, and the component now renders the pill only once
    // there is a number — so every "stays hidden" below reads "is not drawn".
    // Nothing about what a reader sees changes.
    expect(badge()).not.toBeNull();
    expect(badge()?.getAttribute('title')).toBe('New since you last looked: 3');
  });

  it('stops at the ceiling the server gave', async () => {
    answering(200, { count: 41, cap: 9 });

    draw(railOf());

    await waitFor(() => {
      expect(badge()?.textContent).toBe('9+');
    });

    expect(badge()?.getAttribute('title')).toBe('New since you last looked: 9+');
  });

  it('stays hidden when the answer is nought, and when there is no answer', async () => {
    const nought = answering(200, { count: 0, cap: 9 });

    const drawn = draw(railOf());

    await waitFor(() => {
      expect(nought).toHaveBeenCalled();
    });
    expect(badge()).toBeNull();
    drawn.unmount();

    const failing = vi.fn(async () => {
      throw new Error('offline');
    });

    vi.stubGlobal('fetch', failing);
    draw(railOf());

    await waitFor(() => {
      expect(failing).toHaveBeenCalled();
    });
    expect(badge()).toBeNull();
  });

  it('does not ask on the page the count is about', () => {
    const fetching = answering(200, { count: 3, cap: 9 });

    draw(railOf(), lights({ keys: new Set(['activity']) }));

    expect(fetching).not.toHaveBeenCalled();
    expect(badge()).toBeNull();
  });

  /**
   * ⚠️ THE THREE `activity-badge.js` ASKED AND THIS SUITE DID NOT.
   *
   * Round 6 deleted that module — `RailBadge` above has done this job since
   * the rail crossed, and `Rail.tsx:177-184` withholds the `id` on purpose so
   * the two cannot both draw the same pill. Retiring its suite would have
   * dropped three questions with no twin here, which is how a deletion takes
   * coverage with it: the remaining five were already covered above, and the
   * sixth (the endpoint built client-side from the rail's own link) is
   * genuinely obsolete, because `App\Services\Chrome` supplies `badge.url` now.
   *
   * All three below are about the SAME rule — a badge is a convenience, and no
   * page in this product may fail over one, so every path that is not a number
   * leaves the span exactly as it shipped: hidden.
   */
  it('asks nothing at all when the browser says it is offline', async () => {
    const fetching = answering(200, { count: 3, cap: 9 });
    const was = Object.getOwnPropertyDescriptor(window.navigator, 'onLine');

    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });

    try {
      draw(railOf());

      await Promise.resolve();

      expect(fetching).not.toHaveBeenCalled();
      expect(badge()).toBeNull();
    } finally {
      if (was === undefined) delete (window.navigator as { onLine?: boolean }).onLine;
      else Object.defineProperty(window.navigator, 'onLine', was);
    }
  });

  it('stays hidden when the server refuses, rather than drawing the refusal', async () => {
    const refusing = answering(503, { count: 7, cap: 9 });

    draw(railOf());

    await waitFor(() => {
      expect(refusing).toHaveBeenCalled();
    });

    // ⚠️ THE BODY IS A PERFECTLY GOOD NUMBER, and that is the point: the check
    // is `response.ok`, so a count carried by a 503 must not be believed.
    expect(badge()).toBeNull();
  });

  it('stays hidden when the count is not a number', async () => {
    const answered = answering(200, { count: '3', cap: 9 });

    draw(railOf());

    await waitFor(() => {
      expect(answered).toHaveBeenCalled();
    });

    expect(badge()).toBeNull();
  });
});

describe('taking a board out of the rail', () => {
  function cross(): HTMLButtonElement {
    return document.querySelectorAll<HTMLButtonElement>('[data-rail-unpin]')[0]!;
  }

  it('posts the endpoint the row carries and re-asks for the chrome alone', async () => {
    const fetching = answering(200, { success: true });

    draw(quiet());
    fireEvent.click(cross());

    expect(cross().disabled).toBe(true);

    await waitFor(() => {
      expect(reload).toHaveBeenCalledWith({ only: ['chrome'] });
    });

    expect(fetching.mock.calls[0]?.[0]).toBe('/spaces/13/pin');

    const sent = fetching.mock.calls[0]?.[1] as RequestInit;

    expect(sent.method).toBe('POST');
    expect(JSON.parse(String(sent.body))).toEqual({ pinned: false });
  });

  it('gives the button back and says what the server said when it refuses', async () => {
    answering(422, { success: false, error: 'That board is gone.' });

    draw(quiet());
    fireEvent.click(cross());

    await waitFor(() => {
      expect(cross().disabled).toBe(false);
    });

    expect(notified[0]?.message).toBe('That board is gone.');
    expect(notified[0]?.status).toBe('danger');
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('arranging the rail', () => {
  it('moves a row on Alt + arrow and saves the order it is in now', async () => {
    const fetching = answering(200, { success: true });
    const { container } = draw(quiet());

    fireEvent.keyDown(container.querySelectorAll('[data-rail-pin-link]')[0]!, { key: 'ArrowDown', altKey: true });

    expect(
      [...container.querySelectorAll<HTMLElement>('[data-rail-pin]')].map((row) => row.dataset.railPin)
    ).toEqual(['2', '13']);

    await waitFor(() => {
      expect(fetching).toHaveBeenCalled();
    });

    expect(fetching.mock.calls[0]?.[0]).toBe('/spaces/pins/reorder');
    expect(JSON.parse(String((fetching.mock.calls[0]?.[1] as RequestInit).body))).toEqual({ space_ids: [2, 13] });
  });

  /**
   * ⚠️ `elementFromPoint` IS STUBBED BECAUSE jsdom HAS NONE. The drag asks the
   * document which row is under the pointer rather than asking the event, since
   * with the pointer captured every move reports the row that was picked up —
   * so the one thing this environment cannot answer is the one thing the
   * handler leans on. Everything else here is the real path: the 5px threshold,
   * `is-dragging`, the move, and the save on release.
   */
  it('carries a row under the pointer and saves where it was dropped', async () => {
    const fetching = answering(200, { success: true });
    const { container } = draw(quiet());
    const rows = () => [...container.querySelectorAll<HTMLElement>('[data-rail-pin]')];
    const held = rows()[0]!;

    document.elementFromPoint = () => rows()[1]!;

    fireEvent.pointerDown(held, { button: 0, pointerId: 1, clientY: 100 });

    act(() => {
      window.dispatchEvent(
        Object.assign(new MouseEvent('pointermove', { bubbles: true, clientY: 120, buttons: 1 }), { pointerId: 1 })
      );
    });

    expect(rows().map((row) => row.dataset.railPin)).toEqual(['2', '13']);
    // ⚠️ THE TRAVELLING ROW IS NAMED BY ITS OWN MARK, not by `.is-dragging`.
    // A portable row has no class to add, so the component states the fact as
    // `data-rail-pin-dragging` and draws the fade itself.
    expect(container.querySelector('[data-rail-dragging]')?.getAttribute('data-rail-pin')).toBe('13');

    act(() => {
      window.dispatchEvent(Object.assign(new MouseEvent('pointerup', { bubbles: true }), { pointerId: 1 }));
    });

    expect(container.querySelector('[data-rail-dragging]')).toBeNull();

    // ⚠️ THE CLICK THE RELEASE PRODUCES, AND IT IS SWALLOWED. The pointer comes
    // up over an anchor, so the browser follows with a click — without which
    // arranging the rail took you to whichever board you dropped onto. Firing
    // it here is what the browser would do, and it also disarms the one-shot
    // listener before the next test presses anything.
    fireEvent.click(container.querySelector('[data-rail-pin-link]')!);

    await waitFor(() => {
      expect(fetching).toHaveBeenCalled();
    });

    expect(JSON.parse(String((fetching.mock.calls[0]?.[1] as RequestInit).body))).toEqual({ space_ids: [2, 13] });
  });

  it('leaves a press that never travelled as an ordinary click on a link', () => {
    const fetching = answering(200, { success: true });
    const { container } = draw(quiet());

    document.elementFromPoint = () => container.querySelectorAll<HTMLElement>('[data-rail-pin]')[1]!;

    fireEvent.pointerDown(container.querySelector<HTMLElement>('[data-rail-pin]')!, {
      button: 0,
      pointerId: 1,
      clientY: 100,
    });

    act(() => {
      // Under the threshold: nothing is held, nothing moves.
      window.dispatchEvent(
        Object.assign(new MouseEvent('pointermove', { bubbles: true, clientY: 103, buttons: 1 }), { pointerId: 1 })
      );
      window.dispatchEvent(Object.assign(new MouseEvent('pointerup', { bubbles: true }), { pointerId: 1 }));
    });

    expect(
      [...container.querySelectorAll<HTMLElement>('[data-rail-pin]')].map((row) => row.dataset.railPin)
    ).toEqual(['13', '2']);
    expect(fetching).not.toHaveBeenCalled();
  });

  it('does not walk a row off either end of the list', () => {
    const fetching = answering(200, { success: true });
    const { container } = draw(quiet());

    fireEvent.keyDown(container.querySelectorAll('[data-rail-pin-link]')[0]!, { key: 'ArrowUp', altKey: true });

    expect(
      [...container.querySelectorAll<HTMLElement>('[data-rail-pin]')].map((row) => row.dataset.railPin)
    ).toEqual(['13', '2']);
    expect(fetching).not.toHaveBeenCalled();
  });

  it('leaves an arrow with no Alt to the browser', () => {
    const fetching = answering(200, { success: true });
    const { container } = draw(quiet());

    fireEvent.keyDown(container.querySelectorAll('[data-rail-pin-link]')[0]!, { key: 'ArrowDown' });

    expect(fetching).not.toHaveBeenCalled();
  });

  it('re-asks for the list when the server refuses the order', async () => {
    answering(500, { success: false, error: 'No.' });

    const { container } = draw(quiet());

    fireEvent.keyDown(container.querySelectorAll('[data-rail-pin-link]')[0]!, { key: 'ArrowDown', altKey: true });

    await waitFor(() => {
      expect(reload).toHaveBeenCalledWith({ only: ['chrome'] });
    });

    expect(notified[0]?.message).toBe('No.');
    // The rows go back at once: the reload answers the same set, which changes no signature.
    expect(
      [...container.querySelectorAll<HTMLElement>('[data-rail-pin]')].map((row) => row.dataset.railPin)
    ).toEqual(['13', '2']);
  });
});

describe('the More flyout', () => {
  const more = [
    { key: 'help', label: 'Help', icon: 'fas fa-circle-question', href: '/help', inertia: false, external: true, badge: null },
  ];

  it('is not drawn when the server put nothing behind it', () => {
    const { container } = draw(quiet());

    expect(container.querySelector('[data-label="More"]')).toBeNull();
  });

  it('opens its panel, lights when what is inside it is lit, and shuts again', () => {
    const dark = draw(quiet({ more }), lights());
    const unlit = dark.container.querySelector<HTMLElement>('[data-label="More"]')!.style.backgroundColor;

    dark.unmount();

    const { container } = draw(quiet({ more }), lights({ railMore: true, keys: new Set(['help']) }));
    const toggle = container.querySelector<HTMLElement>('[data-label="More"]')!;

    // ⚠️ THE FILL AGAIN, WHERE THIS READ THE `active` CLASS — and both halves
    // are asked, so a row that drew the surface unconditionally would fail too.
    expect(unlit).toBe('');
    expect(toggle.style.backgroundColor).not.toBe('');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('.uk-dropdown')).toBeNull();

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    const panel = document.querySelector('.uk-dropdown.uk-open')!;

    expect(panel.querySelector('.uk-nav.uk-dropdown-nav')).not.toBeNull();
    expect(panel.querySelector('li')?.className).toBe('uk-active');
    expect(panel.querySelector('a')?.getAttribute('target')).toBe('_blank');

    fireEvent.click(document.body);

    expect(document.querySelector('.uk-dropdown')).toBeNull();
  });
});

describe('the workspace lens', () => {
  it('is not drawn on a page that cannot narrow', () => {
    const { container } = draw(quiet({ lens: null }));

    expect(container.querySelector('[data-rail-lens]')).toBeNull();
  });

  it('holds its place on a page that cannot narrow: fixed, no chevron, no list, and a tip saying why', () => {
    // ⚠️ A ROW THAT CAME AND WENT moved every destination under it, so a
    // click aimed at one landed on the next.
    const fixed = {
      label: 'Showing', said: 'ALI', tooltip: 'Showing: ALI. The workspace can’t be changed on this page.',
      image: null, narrowed: true, workspace: null, options: [], disabled: true,
    };
    const { container } = draw(quiet({ lens: fixed }));
    const button = container.querySelector<HTMLElement>('[data-rail-lens-btn]')!;

    expect(button.hasAttribute('data-rail-lens-fixed')).toBe(true);
    expect(container.querySelector('[data-rail-lens-name]')?.textContent).toBe('ALI');
    expect(button.dataset.tip).toBe(fixed.tooltip);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('aria-haspopup')).toBeNull();
    expect(button.querySelector('i.fa-chevron-right')).toBeNull();

    fireEvent.click(button);

    expect(document.querySelector('.app-rail-lens-drop')).toBeNull();
  });

  it('says what is on screen, and marks the choice in force inside its flyout', () => {
    const { container } = draw(quiet());

    expect(container.querySelector('[data-rail-lens-label]')?.textContent).toBe('Showing');
    expect(container.querySelector('[data-rail-lens-name]')?.textContent).toBe('Alpha Org');
    // Narrowed to one workspace, with no mark of its own.
    expect(container.querySelector('[data-rail-lens-btn] i.fa-building')).not.toBeNull();

    fireEvent.click(container.querySelector('[data-rail-lens-btn]')!);

    // ⚠️ THE PANEL, NOT THE NAME. "Beta Org" is also the workspace under a
    // pinned board's name in the rail itself.
    const panel = document.querySelector('.uk-dropdown.uk-open.app-rail-lens-drop')!;
    const rows = panel.querySelectorAll('li');

    expect(rows).toHaveLength(3);
    expect(rows[0]?.querySelector('i.fa-city')).not.toBeNull();
    expect(rows[1]?.className).toBe('uk-active');
    expect(rows[1]?.querySelector('a')?.getAttribute('aria-current')).toBe('true');
    expect(rows[2]?.querySelector('img.app-workspace-mark')?.getAttribute('src')).toBe('/marks/beta.png');
    expect(rows[2]?.querySelector('a')?.getAttribute('href')).toBe('/spaces?workspace=2');
  });

  it('shuts on Escape and hands the focus back to the control', () => {
    const { container } = draw(quiet());
    const toggle = container.querySelector<HTMLElement>('[data-rail-lens-btn]')!;

    fireEvent.click(toggle);
    expect(document.querySelector('.app-rail-lens-drop')).not.toBeNull();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(document.querySelector('.app-rail-lens-drop')).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });
});

describe('the More group (Focus and Habits folded under one row)', () => {
  const grouped = (): ChromeRail => {
    const rail = quiet();
    const [focus, habits] = [rail.primary.find((l) => l.key === 'focus')!, rail.primary.find((l) => l.key === 'habits')!];

    return {
      ...rail,
      primary: [
        ...rail.primary.filter((l) => l.key !== 'focus' && l.key !== 'habits'),
        { ...focus, key: 'more', label: 'More', icon: 'fas fa-ellipsis', href: '#', children: [focus, habits] },
      ],
    };
  };
  const me = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-rail-group="more"]');
  const keys = (c: HTMLElement) => [...c.querySelectorAll('[data-nav-key]')].map((n) => n.getAttribute('data-nav-key'));

  beforeEach(() => localStorage.clear());

  it('is shut by default: a button, aria-expanded false, no children drawn', () => {
    const { container } = draw(grouped());

    expect(me(container)?.getAttribute('aria-expanded')).toBe('false');
    expect(keys(container)).not.toContain('focus');
    expect(keys(container)).not.toContain('habits');
  });

  it('opens on a press, and remembers it', () => {
    const first = draw(grouped());

    fireEvent.click(me(first.container)!);
    expect(me(first.container)?.getAttribute('aria-expanded')).toBe('true');
    expect(keys(first.container)).toEqual(expect.arrayContaining(['focus', 'habits']));
    expect(localStorage.getItem('app.rail.more')).toBe('1');
    first.unmount();

    const again = draw(grouped());

    expect(me(again.container)?.getAttribute('aria-expanded')).toBe('true');
  });

  it('is open while the page is Focus or Habits, with the child lit', () => {
    const { container } = draw(grouped(), lights({ keys: new Set(['habits']) }));

    expect(me(container)?.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('[data-nav-key="habits"]')?.getAttribute('aria-current')).toBe('page');
    expect(container.querySelector('[data-nav-key="focus"]')?.getAttribute('aria-current')).toBeNull();
  });

  it('a shut sidebar keeps Focus and Habits as plain icons', () => {
    const { container } = draw(grouped(), lights(), true);

    expect(me(container)).toBeNull();
    expect(keys(container)).toEqual(expect.arrayContaining(['focus', 'habits']));
  });

  describe('Customise sidebar…', () => {
    const layout = { order: ['plan', 'spaces', 'focus', 'habits'], more: ['focus', 'habits'] };
    const custom = (): ChromeRail => ({
      ...grouped(),
      customise: { layout, defaults: { order: ['plan', 'spaces', 'focus', 'habits'], more: ['focus', 'habits'] }, url: '/preferences/rail' },
    });
    const press = (c: HTMLElement) => fireEvent.click(c.querySelector('[data-nav-key="customise"]')!);

    it('is the last row of the open group, and a press opens the dialog over the page', () => {
      const { container } = draw(custom());

      fireEvent.click(me(container)!);
      expect(keys(container).filter((k) => ['focus', 'habits', 'customise'].includes(k!))).toEqual(['focus', 'habits', 'customise']);
      expect(document.querySelector('[data-testid="rail-layout-dialog"]')).toBeNull();

      press(container);

      const dialog = document.querySelector('[data-testid="rail-layout-dialog"]');

      expect(dialog?.getAttribute('aria-modal')).toBe('true');
      // The movable rows this reader has, labelled by the rail's own words.
      expect([...dialog!.querySelectorAll('[data-rail-layout-key]')].map((n) => n.getAttribute('data-rail-layout-key'))).toEqual(['plan', 'spaces', 'focus', 'habits']);
    });

    it('draws no such row when the server sent no layout (a page older than the bundle)', () => {
      const { container } = draw(grouped());

      fireEvent.click(me(container)!);

      expect(container.querySelector('[data-nav-key="customise"]')).toBeNull();
    });

    it('opens on the right-click menu item\'s event too, and Cancel puts it away', () => {
      draw(custom());

      act(() => {
        document.dispatchEvent(new CustomEvent(RAIL_CUSTOMISE));
      });
      expect(document.querySelector('[data-testid="rail-layout-dialog"]')).not.toBeNull();

      fireEvent.click(document.querySelector('[data-testid="rail-layout-cancel"]')!);
      expect(document.querySelector('[data-testid="rail-layout-dialog"]')).toBeNull();
    });

    it('saves by POSTing the arrangement to the server\'s URL, then asks for the rail again', async () => {
      const fetching = answering(200, { success: true });
      const { container } = draw(custom());

      fireEvent.click(me(container)!);
      press(container);
      // Habits out of More: a layout that is no longer the default.
      fireEvent.click(document.querySelector('[data-testid="rail-layout-more-habits"] input')!);
      fireEvent.click(document.querySelector('[data-testid="rail-layout-save"]')!);

      await waitFor(() => expect(reload).toHaveBeenCalledWith({ only: ['chrome'] }));

      const call = fetching.mock.calls.find((c) => c[0] === '/preferences/rail')!;

      expect(call[1]).toMatchObject({ method: 'POST' });
      expect(JSON.parse(String((call[1] as RequestInit).body))).toEqual({
        rail_layout: { order: ['plan', 'spaces', 'habits', 'focus'], more: ['focus'] },
      });
      expect(document.querySelector('[data-testid="rail-layout-dialog"]')).toBeNull();
    });

    it('a refusal says so and keeps the dialog, with the arrangement, open', async () => {
      answering(422, { message: 'no' });
      const { container } = draw(custom());

      fireEvent.click(me(container)!);
      press(container);
      fireEvent.click(document.querySelector('[data-testid="rail-layout-save"]')!);

      await waitFor(() => expect(notified).toEqual([{ message: 'Could not save', status: 'danger', pos: 'bottom-right' }]));
      expect(document.querySelector('[data-testid="rail-layout-dialog"]')).not.toBeNull();
      expect(reload).not.toHaveBeenCalled();
    });
  });
});
