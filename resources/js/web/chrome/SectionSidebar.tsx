/**
 * A full-screen section's own sidebar — the account, the workspace, the
 * product — drawn in the app rail's place. The markup is
 * `SectionSidebarView.tsx`, Inertia-free so the desktop draws it too; this
 * file supplies what it names below: `<Link>`, `UserMenu` and the GET form.
 *
 * ⚠️ CLASS FOR CLASS WITH `section-sidebar.blade.php`, so `app-sidebar.css`
 * and `app-section.css` lay it out and colour it unchanged, and the Blade
 * first paint (`resources/views/inertia.blade.php`) is pixel-identical to
 * this component's first render — see `Shell.tsx`'s own docblock on why that
 * swap has to be invisible. A class added here and not there, or drawn in a
 * different order, is a flash on every cold load into a section.
 *
 * ⚠️ AN ITEM'S OWN `inertia` FLAG PICKS THE ELEMENT, NEVER A GUESS MADE HERE.
 * `true` draws `<Link>` (`@inertiajs/react`, keeping the shell mounted across
 * the visit); `false` draws a plain `<a href>` (a destination still on
 * Blade) — the same rule `types.ts` states for every other chrome link, kept
 * by `App\Services\Chrome::isReact()` on the PHP side.
 *
 * ⚠️ AND `lit.keys` DECIDES WHAT LIGHTS; THE CONTRACT CARRIES NO `active`
 * FLAG. The server knows only the request that first drew the document;
 * `lit.keys` is recomputed by the shell every time the on-screen React
 * component calls `useChrome()`, which is the only source that can still be
 * right after an Inertia visit swaps the page without reloading this sidebar.
 * A server flag here would light whichever row Blade resolved for the very
 * first request and then never move again.
 *
 * ⚠️ THE WORKSPACE PICKER IS DRAWN HERE NOW, from `section.picker`, and it is
 * a real GET form rather than a React control — deliberately, and for the one
 * reason that matters. `picker.blade.php` relies on a native HTML behaviour:
 * a `<select>` whose selected `<option>` is disabled submits NO VALUE AT ALL,
 * which is how pressing Show on `/workspace/new` without choosing anything
 * lands on `/workspace` with no `?workspace=` — the reader's own. A React
 * control that navigated by hand would have to reproduce that rule; a form
 * that submits gets it from the browser, and stays class for class with the
 * Blade first paint. Changing workspace changes the chrome itself — the rows,
 * the picker, the rail's lens — so the full load is honest rather than a cost.
 * `null` outside the workspace section, and `null` for a reader with one
 * workspace: `App\Services\Chrome::picker()` holds that guard.
 */

import { Link } from '@inertiajs/react';
import React from 'react';

import { SectionSidebarView, type SectionLinkProps } from './SectionSidebarView';
import { UserMenu } from './UserMenu';
import type { ChromeBrand, ChromeSection, ChromeUser, Lit } from './types';

export { SectionPicker, type SectionPickerProps } from './SectionSidebarView';

export interface SectionSidebarProps {
  section: ChromeSection;
  brand: ChromeBrand;
  lit: Lit;
  user: ChromeUser;
  /** The work rail's shut state. Labels are hidden, so each icon names itself. */
  collapsed?: boolean;
}

/** An item's own `inertia` flag picks the element — this file's docblock. */
function WebLink({ inertia, href, children, ...rest }: SectionLinkProps): React.ReactElement {
  return inertia ? (
    <Link href={href} {...rest}>
      {children}
    </Link>
  ) : (
    <a href={href} {...rest}>
      {children}
    </a>
  );
}

export function SectionSidebar({ section, brand, lit, user, collapsed = false }: SectionSidebarProps): React.ReactElement {
  return (
    <SectionSidebarView
      section={section}
      brand={brand}
      lit={lit}
      collapsed={collapsed}
      Link={WebLink}
      account={<UserMenu user={user} card idSuffix="-section" />}
    />
  );
}
