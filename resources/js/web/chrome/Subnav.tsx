/**
 * The module's own tab strip, drawn inside `.app-bar-nav` when the chrome
 * prop carries any tabs.
 *
 * ⚠️ LIT BY `lit.keys`, AND THE CONTRACT CARRIES NO `active` FLAG TO TEMPT
 * ANYTHING ELSE. `app-subnav.blade.php` lights the tab of the request that
 * drew the document and never again: an Inertia visit from one tab to the
 * next replaces the screen without this component being redrawn by Blade,
 * so a server flag would leave the FIRST tab lit forever. `lit.keys` is the
 * shell's own answer, kept current by every screen's `useChrome()` call and
 * computed once per render by `lights.ts` — see its own docblock for why a
 * screen's named keys always win over a path guess.
 */

import { Link } from '@inertiajs/react';
import React from 'react';

import type { ChromeSubnavTab, Lit } from './types';

export interface SubnavProps {
  tabs: ChromeSubnavTab[];
  lit: Lit;
}

export function Subnav({ tabs, lit }: SubnavProps): React.ReactElement {
  return (
    <div className="app-nav app-subnav">
      <ul className="app-nav-menu">
        {tabs.map((tab) => {
          const active = lit.keys.has(tab.key);
          const className = active ? 'app-nav-link active' : 'app-nav-link';
          const current = active ? 'page' : undefined;

          return (
            <li className="app-nav-item" key={tab.key}>
              {tab.inertia ? (
                <Link href={tab.href} data-nav-key={tab.key} className={className} aria-current={current}>
                  <i className={tab.icon} /> {tab.label}
                </Link>
              ) : (
                <a href={tab.href} data-nav-key={tab.key} className={className} aria-current={current}>
                  <i className={tab.icon} /> {tab.label}
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
