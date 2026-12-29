/**
 * The phone's bottom tab bar: the primary destinations, plus the More item
 * that opens the sheet behind it.
 *
 * ⚠️ TWO ELEMENTS, ONE COMPONENT, DIFFERENT HOMES. `<nav class="app-bottom-bar">`
 * stays exactly where `Shell.tsx` puts it — a fixed-position sibling of the
 * rail, inside `.app-shell` — because `Shell.test.tsx` asserts
 * `.app-shell > nav.app-bottom-bar` and nothing here should move it. The sheet
 * behind the More item is a different story; see `MoreSheet.tsx` for why it
 * is portaled away instead of nesting under this `<nav>`. A `<>` fragment
 * keeps both without adding a wrapper `<nav>` would not otherwise have.
 *
 * ⚠️ `uk-toggle` IS KEPT VERBATIM, like `components/app-mobile-bar.blade.php`
 * wears it. UIkit's toggle plugin opens `#app-mobile-more` by reading this
 * attribute off a delegated document click — it needs no ref, no handler and
 * no React state here, so wiring it any other way would be inventing a second
 * way to open the same sheet UIkit already knows how to open.
 */

import { Link } from '@inertiajs/react';
import React from 'react';

import { MoreSheet } from './MoreSheet';
import { searchModalPress } from './searchModal';
import type { ChromeBottomBar, ChromeLens, Lit } from './types';

export interface BottomBarProps {
  bottom: ChromeBottomBar;
  /** The workspace switcher, drawn flat inside the sheet; null when the page does not narrow. */
  lens: ChromeLens | null;
  lit: Lit;
  /** `chrome.dialogs.quickAdd` is present — without it nothing answers `[data-quick-add-open]`. */
  addable?: boolean;
}

export function BottomBar({ bottom, lens, lit, addable = false }: BottomBarProps): React.ReactElement {
  // The "+" sits in the middle slot; `QuickAddHost` opens the composer from any `[data-quick-add-open]`.
  const addAt = bottom.add != null && addable ? Math.floor(bottom.primary.length / 2) : -1;

  return (
    <>
      <nav className="app-bottom-bar">
        {bottom.primary.map((link, index) => {
          const className = lit.keys.has(link.key) ? 'app-bottom-bar-item active' : 'app-bottom-bar-item';
          const body = (
            <>
              <i className={link.icon} />
              <span>{link.label}</span>
            </>
          );

          // Search is the box over this page, not a page of its own — the
          // same row the rail draws, answering the same way. `undefined` for
          // every other item. See `searchModal.ts`.
          const onClick = searchModalPress(link);

          const item = link.inertia ? (
            <Link
              key={link.key}
              href={link.href}
              data-nav-key={link.key}
              className={className}
              onClick={onClick}
            >
              {body}
            </Link>
          ) : (
            <a
              key={link.key}
              href={link.href}
              data-nav-key={link.key}
              className={className}
              onClick={onClick}
            >
              {body}
            </a>
          );

          return index === addAt ? (
            <React.Fragment key={link.key}>
              <button type="button" data-quick-add-open className="app-bottom-bar-add" aria-label={bottom.add.label}>
                <i className="fas fa-plus" aria-hidden="true" />
              </button>
              {item}
            </React.Fragment>
          ) : (
            item
          );
        })}

        {/* ⚠️ `data-nav-more` IS READ BY THE REACT CHROME SYNC, same as every
             `data-nav-key` — see `app-mobile-bar.blade.php`'s own note. It is
             lit by `lit.bottomMore` (computed in `lights.ts` as "no primary
             item is lit"), never decided here. */}
        <a
          href="#app-mobile-more"
          uk-toggle=""
          data-nav-more=""
          className={lit.bottomMore ? 'app-bottom-bar-item active' : 'app-bottom-bar-item'}
        >
          <i className="fas fa-ellipsis-h" />
          <span>{bottom.labels.more}</span>
        </a>
      </nav>

      <MoreSheet bottom={bottom} lens={lens} lit={lit} />
    </>
  );
}
