/**
 * The Collaboration section's own sub-navigation, on a phone — the React
 * replacement for `resources/views/app/workspace/nav.blade.php`, which plan
 * p14 §4.1 deletes in the flip commit with nothing named in its place.
 *
 * ⚠️ CLASS FOR CLASS WITH THE DELETED PARTIAL, so `workspace.css`'s
 * `.tasks-workspace-bar` / `.tasks-subnav` rules and `app-section.css`'s
 * `@media (min-width: 960px)` rule (which hides both above the breakpoint,
 * where `SectionSidebar.tsx`'s own copy is on screen instead) keep doing
 * their job unchanged. `nav.blade.php`'s own docblock: "this strip is the
 * phone's now" — above 960px the section draws in a sidebar of its own with
 * the same picker at its head; below it this is all the navigation the
 * section has.
 *
 * ⚠️ DRAWN INSIDE EACH SCREEN'S OWN BODY, NOT BY THE GLOBAL SHELL.
 * `nav.blade.php` was `@include`d by every one of the seven page templates
 * (general, people, new, payments, ai, reminders, teams) — never by
 * `components/section-sidebar.blade.php`, which only ever included the
 * picker partial. `SectionSidebar.tsx` (batch 14a, not this file) is the
 * global chrome's own copy and stays exactly as it is; this component is
 * mounted by `SectionShell.tsx`, which every one of the seven containers
 * wraps its content in.
 *
 * ⚠️ `chrome.section.rows`/`.foot`/`.picker` ARE ALREADY THE RIGHT DATA, so
 * this file draws them and computes nothing of its own. `Chrome::section()`'s
 * workspace branch (`app/Services/Chrome.php`) already: appends
 * `?workspace=` to every row's href via `WorkspaceSectionContext`, omits the
 * rows entirely for a non-admin (`isTenantAdmin()`), and never puts the query
 * on the foot (`/workspace/new`, which is about no workspace at all). A
 * second gate here would either duplicate that check or, worse, disagree with
 * it.
 *
 * ⚠️ `lit` IS THE CALLER'S, computed the same way `chrome/Shell.tsx` computes
 * it for `SectionSidebar` — `lightsFor(chrome, useHere())` — so `SectionShell`
 * does that once and this component stays a pure, easily-tested view over its
 * props, exactly like `SectionSidebar` itself.
 *
 * ⚠️ WORK SURFACES PAGE 14 FIX BATCH — THIS STRIP OWNS ITS OWN DOM IDS, NOT
 * `item.id`/`foot.id`. Those are `Chrome::section()`'s `workspace-page-*`,
 * the SAME ids `SectionSidebar.tsx` draws for its own copy of these rows —
 * both are mounted on every visit and only `app-section.css`'s
 * `@media (min-width: 960px)` hides one, so drawing them here too put
 * `#workspace-page-people` on the page twice, with a bare
 * `document.getElementById`/`#fragment` lookup always resolving to the
 * `display:none` sidebar copy. `nav.blade.php` used `workspace-tab-{key}`
 * for exactly this reason (`components/section-sidebar.blade.php`'s own
 * comment: *"distinct from the strip's `*-tab-*`, because both are in the
 * document and an id is a promise about being unique"*) — `tabId()` below
 * rebuilds that from `item.key` (`Chrome::section()`'s `'workspace-' . $key`,
 * so stripping the `workspace-` prefix recovers the bare page key). The foot
 * carried a THIRD id in Blade, not a `-tab-` twin of `workspace-page-new` —
 * `id="workspace-new-link"` — reproduced here literally.
 */

import { Link } from '@inertiajs/react';
import React from 'react';

import type { ChromeSection, ChromeSectionItem, Lit } from '../../chrome/types';
import { WorkspacePicker } from './WorkspacePicker';

export interface WorkspaceStripProps {
  section: ChromeSection;
  lit: Lit;
}

/**
 * `nav.blade.php`'s own `id="workspace-tab-{{ $key }}"` — `item.key` is
 * `Chrome::section()`'s `'workspace-' . $key`, so stripping that prefix
 * recovers the bare page key the strip's id was always built from.
 */
function tabId(item: ChromeSectionItem): string {
  return `workspace-tab-${item.key.replace(/^workspace-/, '')}`;
}

function StripLink({ item, lit }: { item: ChromeSectionItem; lit: Lit }): React.ReactElement {
  const active = lit.keys.has(item.key);
  const ariaCurrent = active ? 'page' : undefined;
  const id = tabId(item);

  const children = (
    <>
      <i className={item.icon} aria-hidden="true" />
      <span>{item.label}</span>
    </>
  );

  if (item.inertia) {
    return (
      <Link href={item.href} id={id} aria-current={ariaCurrent}>
        {children}
      </Link>
    );
  }

  return (
    <a href={item.href} id={id} aria-current={ariaCurrent}>
      {children}
    </a>
  );
}

/**
 * The "start one" link at the foot — `nav.blade.php`'s own
 * `#workspace-new-link`, drawn beside the picker rather than in the tab row:
 * it is a link to an ungated page, not one of the pages the picker's choice
 * changes.
 */
function StripFoot({ foot }: { foot: ChromeSectionItem }): React.ReactElement {
  const className = 'nl-btn nl-btn-sm tasks-workspace-header';
  // `nav.blade.php`'s own literal id, not a `-tab-` twin of the sidebar
  // foot's `workspace-page-new` — see this file's own docblock.
  const id = 'workspace-new-link';
  const children = (
    <>
      <i className="fas fa-plus" aria-hidden="true" />
      <span>{foot.label}</span>
    </>
  );

  if (foot.inertia) {
    return (
      <Link className={className} href={foot.href} id={id}>
        {children}
      </Link>
    );
  }

  return (
    <a className={className} href={foot.href} id={id}>
      {children}
    </a>
  );
}

export function WorkspaceStrip({ section, lit }: WorkspaceStripProps): React.ReactElement {
  const items = section.rows.flatMap((row) => row.items);

  return (
    <>
      <div className="tasks-workspace-bar">
        {section.picker !== null && <WorkspacePicker picker={section.picker} />}
        {section.foot !== null && <StripFoot foot={section.foot} />}
      </div>

      {items.length > 0 && (
        <nav className="tasks-subnav" aria-label={section.title}>
          <ul className="uk-subnav">
            {items.map((item) => (
              <li key={item.id} className={lit.keys.has(item.key) ? 'uk-active' : undefined}>
                <StripLink item={item} lit={lit} />
              </li>
            ))}
          </ul>
        </nav>
      )}
    </>
  );
}
