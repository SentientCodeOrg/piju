/**
 * Where the screen says it is, and what the shell lights for it.
 *
 * ⚠️ THE RULES ARE ASSERTED ON `lightsFor()` AND THE STORE, NOT THROUGH A
 * RENDERER. `useChrome` is a layout effect around `syncChrome`; testing it
 * through React would test the dependency array and hide the rules
 * underneath. The bug that made these worth writing survives the move from
 * DOM-patching to props: a pin is matched by comparing its path with the
 * page's, and a rail that emitted the legacy `/13` while the page was at
 * `/spaces/13-marketing-site` lit no pin, on any screen, and nothing said so.
 *
 * ⚠️ AND THE SUFFIX IS READ AT IMPORT, so a test that wants a different one
 * has to set `document.title` before the module is loaded. That is what the
 * dynamic imports below are for — it is the module's own contract:
 * recomputing the suffix from a title this module WROTE is the bug the
 * constant exists to prevent.
 */

import { render } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { chromeFixture, systemChromeFixture } from '../chrome/__tests__/fixture';
import { forgetHere, publishHere, readHere, subscribeHere } from '../chrome/here';
import { lightsFor, marks, pathOf } from '../chrome/lights';

/**
 * Load a fresh copy of the module against the title now in the document.
 *
 * ⚠️ AND A FRESH COPY OF THE STORE WITH IT. `vi.resetModules()` gives the
 * re-imported `useChrome` its own `here.ts`; reading the store through the
 * static import above would be reading a different module's state.
 */
async function loadWithTitle(title: string) {
  document.title = title;
  vi.resetModules();

  const [chrome, store] = await Promise.all([import('../chrome/useChrome'), import('../chrome/here')]);

  return { ...chrome, readHere: store.readHere };
}

beforeEach(() => {
  forgetHere();
});

describe('which rail item is lit', () => {
  it('lights the item whose path the page is under', () => {
    const lit = lightsFor(chromeFixture(), { url: '/spaces/13-marketing-site', keys: null });

    expect(lit.keys.has('spaces')).toBe(true);
    expect(lit.keys.has('home')).toBe(false);
  });

  /**
   * ⚠️ HOME'S PATH IS `/`, WHICH PREFIXES EVERYTHING. Without the exception it
   * is the one item lit on every page in the product.
   */
  it('lights Home only at the root', () => {
    expect(lightsFor(chromeFixture(), { url: '/trash', keys: null }).keys.has('home')).toBe(false);
    expect(lightsFor(chromeFixture(), { url: '/', keys: null }).keys.has('home')).toBe(true);
  });

  it('lets an explicit key set override the path, as $navActive does', () => {
    const lit = lightsFor(chromeFixture(), { url: '/spaces/13-marketing-site', keys: ['mine'] });

    expect([...lit.keys]).toEqual(['mine']);
  });

  it('lights nothing for an explicitly empty set, because that is a decision too', () => {
    const lit = lightsFor(chromeFixture(), { url: '/spaces', keys: [] });

    expect(lit.keys.size).toBe(0);
  });

  it('stands on the server answer until a screen has spoken', () => {
    const lit = lightsFor(chromeFixture({ active: { sidebar: 'trash', page: null } }), { url: '', keys: null });

    expect([...lit.keys]).toEqual(['trash']);
    expect(lit.pins.size).toBe(0);
  });
});

describe('the pins', () => {
  it('lights the pin whose board the page is on, by its canonical path', () => {
    const lit = lightsFor(chromeFixture(), { url: '/spaces/13-marketing-site/settings', keys: null });

    expect([...lit.pins]).toEqual([13]);
  });

  /**
   * ⚠️ A PIN IS LIT BY THE BOARD, NEVER BY A KEY. Naming keys must not put
   * the pins out: the screen is on a board AND under Spaces.
   */
  it('keeps lighting a pin when the screen names keys', () => {
    const lit = lightsFor(chromeFixture(), { url: '/spaces/2-product', keys: ['spaces'] });

    expect([...lit.pins]).toEqual([2]);
  });

  it('does not let one board prefix another', () => {
    const lit = lightsFor(chromeFixture(), { url: '/spaces/13-marketing-site', keys: null });

    expect(lit.pins.has(2)).toBe(false);
  });
});

describe('the two More items', () => {
  it('lights the rail More when the active key is inside its flyout', () => {
    const chrome = chromeFixture();
    chrome.rail!.more = [{ ...chrome.rail!.primary[6]!, key: 'stats' }];

    expect(lightsFor(chrome, { url: '/stats', keys: null }).railMore).toBe(true);
    expect(lightsFor(chrome, { url: '/plan', keys: null }).railMore).toBe(false);
  });

  it('lights the bottom bar More by absence, as the Blade bar does', () => {
    expect(lightsFor(chromeFixture(), { url: '/trash', keys: null }).bottomMore).toBe(true);
    expect(lightsFor(chromeFixture(), { url: '/mine', keys: null }).bottomMore).toBe(false);
  });
});

describe('a section', () => {
  it('lights the rail item and the tab together from a key set', () => {
    const lit = lightsFor(systemChromeFixture(), { url: '/system/audit', keys: ['system', 'system-audit'] });

    expect(lit.keys.has('system')).toBe(true);
    expect(lit.keys.has('system-audit')).toBe(true);
    expect(lit.keys.has('system-users')).toBe(false);
  });

  it('lights the section row and the tab by path when no key is named', () => {
    const lit = lightsFor(systemChromeFixture(), { url: '/system/audit', keys: null });

    expect(lit.keys.has('system-audit')).toBe(true);
  });
});

describe('paths', () => {
  it('cuts an absolute URL, a query and a hash down to a path', () => {
    expect(pathOf('http://piju.test/account/profile?x=1#y')).toBe('/account/profile');
    expect(pathOf('http://piju.test')).toBe('/');
    expect(pathOf('/spaces?sort=name')).toBe('/spaces');
  });

  it('matches by segment, not by string prefix', () => {
    expect(marks('/spaces', '/spaces/13-marketing-site')).toBe(true);
    expect(marks('/spaces', '/spacesx')).toBe(false);
  });
});

describe('the store', () => {
  it('notifies on a change and stays quiet on a repeat', () => {
    const heard = vi.fn();
    const stop = subscribeHere(heard);

    publishHere({ url: '/trash', keys: ['trash'] });
    publishHere({ url: '/trash', keys: ['trash'] });

    expect(heard).toHaveBeenCalledTimes(1);
    expect(readHere()).toEqual({ url: '/trash', keys: ['trash'] });

    stop();
    publishHere({ url: '/mine', keys: null });
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe('the hook itself', () => {
  /**
   * ⚠️ THE HOOK JOINS THE KEYS TO KEY ITS EFFECT, AND AN EMPTY JOIN SPLITS
   * TO ONE BLANK KEY. Asserted through the hook, not through `syncChrome`,
   * because the join is the hook's and a test of `lightsFor` with `[]`
   * never met it.
   */
  it('publishes an explicitly empty set as empty, not as one blank key', async () => {
    const { useChrome: hook, readHere } = await loadWithTitle('Home - PiJu');

    function Screen(): React.ReactElement | null {
      hook('/spaces', 'Spaces', []);

      return null;
    }

    render(React.createElement(Screen));

    expect(readHere()).toEqual({ url: '/spaces', keys: [] });
  });

  it('publishes a set of keys from the hook, before the paint', async () => {
    const { useChrome: hook, readHere } = await loadWithTitle('Home - PiJu');

    function Screen(): React.ReactElement | null {
      hook('/system/audit?page=2', 'Audit', ['system', 'system-audit']);

      return null;
    }

    render(React.createElement(Screen));

    expect(readHere()).toEqual({ url: '/system/audit', keys: ['system', 'system-audit'] });
    expect(document.title).toBe('Audit - PiJu');
  });
});

describe('the tab', () => {
  it('appends the suffix the document loaded with', async () => {
    const { syncChrome } = await loadWithTitle('Home - PiJu');

    syncChrome('/trash', 'Trash');

    expect(document.title).toBe('Trash - PiJu');
  });

  /**
   * ⚠️ THE SUFFIX IS CAPTURED ONCE. Recomputing it from a title this module
   * wrote is how "Trash - PiJu - PiJu" happens on the second visit.
   */
  it('does not let the suffix accumulate', async () => {
    const { syncChrome } = await loadWithTitle('Home - PiJu');

    syncChrome('/trash', 'Trash');
    syncChrome('/mine', 'My tasks');

    expect(document.title).toBe('My tasks - PiJu');
  });

  it('adds no suffix when the document had none', async () => {
    const { syncChrome } = await loadWithTitle('Sign in');

    syncChrome('/trash', 'Trash');

    expect(document.title).toBe('Trash');
  });

  it('cuts at the last separator, because a page name may carry one', async () => {
    const { syncChrome } = await loadWithTitle('Q3 - launch - PiJu');

    syncChrome('/trash', 'Trash');

    expect(document.title).toBe('Trash - PiJu');
  });

  it('publishes the path and the keys, with the query cut off', async () => {
    const { syncChrome, readHere } = await loadWithTitle('Home - PiJu');

    syncChrome('/system/users?q=ann', 'Users', ['system', 'system-users']);

    expect(readHere()).toEqual({ url: '/system/users', keys: ['system', 'system-users'] });
  });

  it('reads a bare key as a one-element set and null as "let the path decide"', async () => {
    const { syncChrome, readHere } = await loadWithTitle('Home - PiJu');

    syncChrome('/mine', 'My tasks', 'mine');
    expect(readHere().keys).toEqual(['mine']);

    syncChrome('/mine', 'My tasks', null);
    expect(readHere().keys).toBeNull();
  });
});
