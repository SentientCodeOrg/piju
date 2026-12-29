/**
 * Space settings — the page. The container itself is
 * `web/app/spaceSettings/SpaceSettingsPanes.tsx` (Inertia-free, so the desktop
 * mounts it too); this file adds what only the web has: the app bar, the
 * page's flash prop, and the reload over Inertia.
 *
 * ⚠️ `router.visit(window.location.href, …)`, NEVER `router.reload()` — the
 * house rule, and this page is the case it was written for. `reload()` forces
 * `async: true`, is uninterruptible, and its `shouldSetPage()` ignores the
 * query string; `/mine/settings?workspace=7` is the address the rail's lens
 * builds (`rail-workspace.blade.php`), so a reload landing mid-flight could
 * paint another workspace's board over this one. `Home.tsx`, `Spaces.tsx`,
 * `Search.tsx`, `Activity.tsx` and `Notes.tsx` all say the same thing.
 */

import { router } from '@inertiajs/react';
import React from 'react';

import type { SpaceSettingsData } from '@piju/ui/components/app/spaceSettings/types';
import { SpaceSettingsPanes } from '../../app/spaceSettings/SpaceSettingsPanes';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import type { AppScreenProps } from '../../app/types';
import { handleVisit } from '../../nav';
import { useFlash } from '../../system/useFlash';

export interface Props extends SpaceSettingsData, AppScreenProps {
  embedded?: boolean;
  /**
   * Fragment from the opener's href (`#tasks-field-list`, `#tasks-publish-url`,
   * …). The modal never changes `window.location`, so `tabFromHash` would
   * otherwise only see the board's own hash — and "Publish to the web" would
   * open Settings on whatever tab sessionStorage last remembered.
   */
  focusHash?: string;
  onReload?: () => Promise<void>;
  onChanged?: () => void;
}

function PageChrome({ url, title }: { url: string; title: string }): null {
  useChrome(url, title, null);
  return null;
}

export default function SpaceSettings(props: Props): React.ReactElement {
  const { title, url, flash: flashProp, appShell, bodyClass, text } = props;

  // `appScreen()`'s shared props this screen does not read directly.
  void appShell;
  void bodyClass;

  useFlash(flashProp);

  const open = (href: string): void => window.location.assign(href);

  /**
   * Ask for this page again, after a write it answered with JSON.
   *
   * ⚠️ `router.visit`, NEVER `router.reload()` — see this file's own docblock.
   * `preserveUrl: true` is what keeps `?workspace=`.
   */
  const reload = props.onReload ?? ((): Promise<void> => new Promise((resolve) => {
    router.visit(window.location.href, {
      preserveState: true,
      preserveScroll: true,
      preserveUrl: true,
      onSuccess: () => resolve(),
    });
  }));

  return (
    <>
      {/*
        ⚠️ THE BARE WORD, NOT THE COMPOUND `title`. Blade's bar was
        `<x-app-bar :title="__('app.settings')">` with the board named once, in
        the crumb chip below it (`space-settings.blade.php:26,43` at HEAD); the
        "Board — Settings" form was the DOCUMENT title only, which `useChrome`
        already sets from `title`. Passing `title` here names the board twice,
        a line apart.
      */}
      {!props.embedded && <PageChrome url={url} title={title} />}
      {!props.embedded && <AppBarPage
        title={text.page.settings}
        chips={
          <>
            <a
              className="app-bar-chip-link"
              href={props.backHref}
              onClick={handleVisit(props.backHref, open)}
            >
              {props.crumb}
            </a>
            <span className="dot" />
            <span>{props.visibilityLabel}</span>
          </>
        }
        actions={
          <a
            className="nl-btn nl-btn-ghost nl-btn-sm"
            href={props.backHref}
            onClick={handleVisit(props.backHref, open)}
          >
            <i className="fas fa-arrow-left" aria-hidden="true" />
            {text.page.back}
          </a>
        }
      />}

      <div className={props.embedded ? undefined : "tasks-shell tasks-shell--page"} data-testid="space-settings-surface">
        {/*
          ⚠️ THE PANE, AND THE PAGE HAS NO GUTTER WITHOUT IT.
          `body.app .tasks-shell--page` (`app-shell.css:47`) deliberately zeroes
          its OWN padding under the app shell — "the gutter belongs to the pane
          now" — and hands it to `body.app .tasks-pane`'s
          `padding: 0 var(--app-pane-pad) var(--app-pane-pad)` plus
          `.tasks-pane--stack`'s own `padding-top`. A screen that puts its view
          straight inside the shell draws every block flush against the rail.

          ⚠️ THIS IS THE SECOND TIME. Page 5 shipped exactly this and it took a
          browser pass to find (`Search.tsx:434`'s note, and `Spaces.tsx:18`'s
          fixer-round docblock); `Files.tsx:536`, `Activity.tsx:210` and
          `Search.tsx:443` all wear the same wrapper for this page shape. The
          deleted `space-settings.blade.php` had no pane either, because it
          predates that shell — so this is a correction, not a restoration.
        */}
        <div className={props.embedded ? undefined : "tasks-pane tasks-pane--stack"}>
        <SpaceSettingsPanes {...props} reload={reload} />
        </div>
      </div>
    </>
  );
}
