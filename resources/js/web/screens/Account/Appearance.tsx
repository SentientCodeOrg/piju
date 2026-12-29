/**
 * Account › Appearance, the full Inertia page — an Inertia visit since the
 * flip put this path in `Chrome::REACT` (dev-docs/2026-09-05-
 * react-settings-dialog.md §5). ~25 lines by design: `useChrome`, `useFlash`,
 * `AppBarPage`, then the same Tier B container the dialog's own pane draws.
 *
 * ⚠️ `applyAnswer` IS CALLED HERE, NOT INSIDE THE CONTAINER. The container is
 * the shared unit between this screen and `Dialog.tsx`'s pane
 * (dev-docs/2026-09-05-react-settings-dialog.md §3.4); each host supplies its
 * own `{host, currentTab}` to the same seam, exactly as `Dialog.tsx`'s own
 * `handleAnswer` does for the dialog's host.
 *
 * ⚠️ THIS SCREEN RESTORES ON UNMOUNT — THE CONTAINER NEVER DID AND STILL
 * MUST NOT. `appearancePreview.ts`'s own docblock: "ONLY THE DIALOG NEEDS
 * PUTTING BACK, and only on the HOST'S close" was true while this tab was
 * Blade, because every way out of `/account/appearance` — saving redirects,
 * navigating away loads a new document — re-rendered from the stored
 * preference. The flip put this path in `Chrome::REACT`, so leaving it for
 * another React screen is now an Inertia visit inside the persistent shell:
 * nothing reloads the document, and `AppearanceContainer` keeps writing
 * `data-theme`/`data-accent` straight onto `<html>` on every change. Without
 * this, clicking Dark here and then navigating to Profile without saving
 * leaves the whole product dark for the rest of the SPA session.
 * `restoreAppearance()` (`settings/answers.ts`) restores to the last SAVED
 * values, never to whatever was on screen before the preview started —
 * `appearancePreview.ts`'s `commit()`/`restore()` contract, run once on mount
 * and again after every successful save — so a preview that was actually
 * saved is left exactly as it is. A tab switch inside the DIALOG still must
 * not restore: that case has no unmount here at all, because the dialog's
 * `Dialog.tsx` keeps `AppearanceContainer` mounted across a rail click.
 */

import React, { useEffect } from 'react';

import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { applyAnswer, restoreAppearance, type SettingsAnswer } from '../../settings/answers';
import AppearanceContainer, { type AppearanceTabProps } from '../../settings/tabs/Appearance';
import type { AppearanceLabels } from '../../../ui/settings/AppearanceView';
import { useFlash, type Flash } from '../../system/useFlash';

const TAB = 'account-appearance';

interface Props extends Omit<AppearanceTabProps, 'labels'> {
  title: string;
  url: string;
  flash: Flash | null;
  labels: AppearanceLabels & { dateline: string };
}

export default function Appearance({ title, url, flash, ...tabProps }: Props): React.ReactElement {
  useChrome(url, title, ['account', TAB]);
  useFlash(flash);

  // See this file's own docblock: leaving this screen for another React one
  // is a visit inside the same persistent shell, not a document reload.
  useEffect(() => restoreAppearance, []);

  const onAnswer = (answer: SettingsAnswer): void => {
    applyAnswer(answer, { host: 'inertia', currentTab: TAB });
  };

  return (
    <>
      <AppBarPage title={title} chips={<span>{tabProps.labels.dateline}</span>} />

      <div className="tasks-shell tasks-shell--page">
        <AppearanceContainer props={tabProps} onAnswer={onAnswer} />
      </div>
    </>
  );
}
