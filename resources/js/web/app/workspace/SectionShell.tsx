/**
 * The web-only wrapper every one of the seven `/workspace/*` screens mounts
 * around its Tier A view — plan p14 §6, batch 14k ("the Tier B section
 * shell"). This is the "chrome around a React screen" this batch owns; it is
 * not a container (it reads no controller-specific prop) and not a screen
 * (it draws none of a page's own content).
 *
 * ⚠️ TWO THINGS LIVE HERE, AND BOTH ARE PLUMBING THE SEVEN SCREENS WOULD
 * OTHERWISE EACH WRITE THEIR OWN COPY OF:
 *
 *   1. The phone strip. `nav.blade.php` was `@include`d at the top of every
 *      one of the seven Blade views' own body — never by the chrome — and
 *      plan p14 §4.1 deletes it with nothing named in its place. This file
 *      is that place: it reads `chrome.section` off Inertia's own shared
 *      props (the same prop `chrome/Shell.tsx` reads for the desktop
 *      sidebar) and mounts `WorkspaceStrip` when the section is the
 *      workspace one, computing `lit` the identical way `Shell.tsx` does
 *      (`lightsFor(chrome, useHere())`) so the phone strip and the desktop
 *      sidebar light the same tab from the same screen's own
 *      `useChrome(url, title, key)` call — plan §1.0d.
 *
 *   2. The write-refusal error list — plan §7 R3's countermeasure. These
 *      writes are `fetch`, so Inertia's shared `errors` bag never fills
 *      (that only happens on a visit `router.*` made itself); the top-of-page
 *      `@if ($errors->any())` list Blade drew from the SESSION becomes, here,
 *      a list drawn from the screen's own local state — whatever `errors` map
 *      `write.ts::saved()` returned on the LAST write this screen made.
 *      Optional, and empty by default: Payments makes no writes at all, and a
 *      screen whose own form shows field errors inline has no use for a
 *      second, generic list.
 *
 * ⚠️ THE FLASH IS DELIBERATELY NOT HERE. Every other Inertia screen in the
 * product — see `resources/js/web/screens/System/Workspace.tsx:77`, and
 * every `Account/*`/`App/*` container besides — calls
 * `useFlash(props.flash)` (`resources/js/web/system/useFlash.ts`) itself,
 * directly, once, at the top of the container. Printing it a second time
 * from inside this wrapper would be the flash shown twice; the seven
 * containers batch 14l writes keep doing what every screen before them did.
 *
 * ⚠️ THE ISLAND ROOT GETS `flex: 1 1 0; min-width: 0`. `children` is a Tier A
 * view — a react-native-web `View` at its root — and `View` is
 * `flex-shrink: 0` by default (`packages/ui/primitives.tsx`), the shape this
 * repository has already been bitten by inside a CSS flex box (see
 * `resources/js/web/screens/App/Home.tsx`'s own docblock on `.app-bar-chips`,
 * and the memory note this plan's batches were briefed with). Applying the
 * rule here, once, is cheaper than seven Tier A views each remembering it.
 */

import { usePage } from '@inertiajs/react';
import React, { useMemo } from 'react';

import { useHere } from '../../chrome/here';
import { lightsFor } from '../../chrome/lights';
import type { ChromeProps } from '../../chrome/types';
import { WorkspaceStrip } from './WorkspaceStrip';

interface SectionShellPageProps {
  chrome: ChromeProps;
  [key: string]: unknown;
}

export interface SectionShellProps {
  /**
   * Field errors from the screen's last `write.ts::saved()` call, keyed by
   * field — `SavedResult`'s own `errors` shape. Omitted, or `{}`, when there
   * has been no refusal to show; the list draws nothing either way.
   */
  errors?: Record<string, string[]>;
  children: React.ReactNode;
}

export function SectionShell({ errors, children }: SectionShellProps): React.ReactElement {
  const { chrome } = usePage().props as unknown as SectionShellPageProps;
  const here = useHere();
  const lit = useMemo(() => lightsFor(chrome, here), [chrome, here]);
  const section = chrome.section;

  const messages = errors === undefined ? [] : Object.values(errors).flat();

  return (
    <>
      {section !== null && section.key === 'workspace' && <WorkspaceStrip section={section} lit={lit} />}

      {messages.length > 0 && (
        <div className="uk-alert uk-alert-danger" data-workspace-errors>
          <ul className="uk-list uk-margin-remove">
            {messages.map((message, index) => (
              <li key={index}>{message}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="tasks-workspace-shell" style={{ flex: '1 1 0', minWidth: 0 }}>
        {children}
      </div>
    </>
  );
}
