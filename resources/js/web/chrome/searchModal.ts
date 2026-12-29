/**
 * The chrome's Search row opens the quick box, not the standalone page.
 *
 * ⚠️ THIS IS A REGRESSION REPAIR, AND THE CAUSE IS WORTH KEEPING. Search has
 * been two things since the modal shipped: a dialog over whatever you are
 * looking at, and `/search` for when you want the whole page. The vanilla
 * driver chose between them by intercepting any click on an
 * `a[href="/search"]` — no class to remember, and with JavaScript off the link
 * stayed a link. Then `/search` joined `Chrome::REACT_EXACT` and the rail's
 * Search row became an Inertia `<Link>`: Inertia answers the press first, and
 * the module's listener stood down on `defaultPrevented` precisely so the
 * reader is not asked the same question twice. Correct in itself, and it left
 * the dialog unreachable from the chrome on every Inertia document — `/`,
 * `/spaces` and `/search` itself — with the `S` key the only way in.
 *
 * ⚠️ SO THE BRIDGE IS INVERTED, exactly as it is for the row menu: React owns
 * the press and calls the opener. See `seams.ts openSearchModal()`.
 *
 * ⚠️ AND THERE IS NO LISTENER LEFT TO STAND DOWN. Round 4b-i deleted
 * `web/searchModal.ts` and its `a[href="/search"]` interception with it — the
 * overlay is React now (`web/chrome/SearchOverlayHost.tsx`), mounted by
 * `Shell.tsx`, with no href to watch. Nothing about THIS file changed: it
 * still claims the press and still calls `openSearchModal()`, which still
 * answers whether the box actually opened. What changed is that this is now
 * the only way in from a link, rather than the Inertia half of two.
 *
 * ⚠️ IT IS THE SAME HANDLER ON BOTH BRANCHES, Inertia `<Link>` and plain `<a>`.
 * A Search row whose behaviour depends on a server flag is a row nobody can
 * reason about.
 *
 * ⚠️ AND A MODIFIED CLICK IS STILL A NAVIGATION. Cmd, ctrl, shift, alt and the
 * middle button all mean "open the page somewhere else", which a dialog cannot
 * do — the checks mirror Inertia's own `shouldIntercept()` so that the two
 * arms of the same row agree about what a press is.
 */

import type React from 'react';

import { openSearchModal } from '../seams';

import type { ChromeLink } from './types';

/** What `TasksNavigation` calls the search item, and what its href is. */
const SEARCH_KEY = 'search';
const SEARCH_HREF = '/search';

/**
 * ⚠️ BY KEY *AND* BY HREF. The key is what the nav service names the item; the
 * href is what the module matches on. A rail configured to point the Search row
 * somewhere else — a saved view, another workspace's search — would be a link
 * this dialog cannot answer, and it must be left to navigate.
 */
export function isSearchLink(link: ChromeLink): boolean {
  return link.key === SEARCH_KEY && link.href === SEARCH_HREF && !link.external;
}

/**
 * The Search row's `onClick`, or `undefined` for every other row.
 *
 * Handed to Inertia's `<Link>` as its `onClick` prop: Inertia calls it before
 * `shouldIntercept()`, so preventing the default here is what stops the visit.
 */
export function searchModalPress(
  link: ChromeLink
): ((event: React.MouseEvent<Element>) => void) | undefined {
  if (!isSearchLink(link)) return undefined;

  // ⚠️ `Element`, NOT `HTMLAnchorElement`. Inertia's `<Link>` declares its
  // `onClick` prop over `MouseEvent<Element>`, and a narrower parameter is not
  // assignable to it — the same handler has to satisfy the `<Link>` and the
  // plain `<a>` alike, and nothing below reads an anchor's own members.
  return (event: React.MouseEvent<Element>) => {
    // Somebody nearer the row has already answered it — a sheet closing over
    // it, a drag that ended on it — so it is not ours to claim.
    if (event.defaultPrevented) return;

    // "Open it over there", which no dialog can honour.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (event.button !== 0) return;

    // ⚠️ THE ORDER IS THE CONTRACT. Ask first, suppress only on a yes: a
    // document without the module, or without UIkit, must go to the page.
    if (openSearchModal()) {
      event.preventDefault();
    }
  };
}
