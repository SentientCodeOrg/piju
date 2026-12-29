/**
 * Which parts of the chrome are lit, given the chrome and where the screen is.
 *
 * ⚠️ THE RULES ARE THE BLADE COMPONENTS' RULES, RESTATED OVER PROPS. Blade
 * lights a rail item when `TasksNavigation::resolve()` names its key, a pin
 * when the request is under the board's path, the rail's More when the active
 * key is one of the flyout's, and the bottom bar's More when no primary item
 * is lit. The browser cannot run the prefix table, so it lights by the link's
 * own path instead (`marks`), exactly as the pre-Phase-3 `syncChrome` did —
 * unless the screen named its keys, which always wins: an explicit "these,
 * and none other" is a decision the screen made, and a path guess must not
 * override it, even when the set is empty.
 *
 * ⚠️ AND BEFORE ANY SCREEN HAS SPOKEN, THE SERVER'S ANSWER STANDS. The shell
 * renders in the same commit as the screen, but a screen that has not called
 * `useChrome()` (a test, a screen written without it) would otherwise light
 * nothing; `chrome.active` is what Blade would have lit for the request that
 * drew the document.
 */

import type { Here } from './here';
import type { ChromeLink, ChromeProps, Lit } from './types';

/**
 * Does this link point at the page now on screen?
 *
 * ⚠️ PREFIX MATCHING, NOT EQUALITY, AND `/` IS THE EXCEPTION. `Spaces` must
 * stay lit on `/spaces/13-marketing-site`, so a rail path is a prefix of the
 * page's — but Home's path is `/`, which prefixes everything. Blade's own
 * resolver draws the same distinction with a page-prefix table; this is the
 * browser-side half of the same rule.
 *
 * ⚠️ BOTH SIDES ARE PATHS, WITH NO QUERY ON EITHER. `here` is cut at the `?`
 * before it arrives and a link's href is cut here.
 */
export function marks(linkPath: string, here: string): boolean {
  const path = pathOf(linkPath);

  if (path === '/') return here === '/';

  return here === path || here.startsWith(path + '/');
}

/** The path of an href, absolute or not, with no query and no hash. */
export function pathOf(href: string): string {
  const bare = href.split('#')[0]?.split('?')[0] ?? '';

  if (bare.startsWith('/')) return bare;

  // An absolute URL, as `url()` builds for the account menu and the sections.
  const cut = bare.indexOf('://');

  if (cut === -1) return bare === '' ? '/' : '/' + bare;

  const slash = bare.indexOf('/', cut + 3);

  return slash === -1 ? '/' : bare.slice(slash);
}

const NONE: Lit = { keys: new Set(), pins: new Set(), railMore: false, bottomMore: false };

function keyedLinks(chrome: ChromeProps): ChromeLink[] {
  const links: ChromeLink[] = [];

  if (chrome.rail !== null) links.push(...chrome.rail.primary.flatMap((link) => link.children ?? [link]), ...chrome.rail.more, ...chrome.rail.bottom);

  if (chrome.bottom !== null) {
    links.push(...chrome.bottom.primary);

    for (const entry of chrome.bottom.sheet) {
      if (entry.type === 'link') links.push(entry.link);
    }
  }

  return links;
}

export function lightsFor(chrome: ChromeProps, here: Here): Lit {
  if (chrome === undefined) return NONE;

  let keys: Set<string>;

  if (here.keys !== null) {
    keys = new Set(here.keys);
  } else if (here.url !== '') {
    keys = new Set();

    for (const link of keyedLinks(chrome)) {
      if (marks(link.href, here.url)) keys.add(link.key);
    }

    for (const tab of chrome.bar.subnav) {
      if (marks(tab.href, here.url)) keys.add(tab.key);
    }

    if (chrome.section !== null) {
      for (const row of chrome.section.rows) {
        for (const item of row.items) {
          if (marks(item.href, here.url)) keys.add(item.key);
        }
      }

      if (chrome.section.foot !== null && marks(chrome.section.foot.href, here.url)) keys.add(chrome.section.foot.key);
    }
  } else {
    keys = new Set([chrome.active.sidebar, chrome.active.page].filter((key): key is string => key !== null));
  }

  const pins = new Set<number>();

  if (chrome.rail !== null && here.url !== '') {
    for (const pin of chrome.rail.pins) {
      if (marks(pin.url, here.url)) pins.add(pin.id);
    }
  }

  const railMore = chrome.rail !== null && chrome.rail.more.some((link) => keys.has(link.key));
  const bottomMore = chrome.bottom !== null && !chrome.bottom.primary.some((link) => keys.has(link.key));

  return { keys, pins, railMore, bottomMore };
}
