/**
 * Account › Focus — the Inertia screen: `useChrome`, the flash, the
 * masthead, then the shared tab container. See `Goals.tsx`'s own docblock —
 * the same ~25-line shape (plan §3.4).
 *
 * ⚠️ THIS FILE OWNS `applyAnswer()`, THE WAY `Dialog.tsx`'S OWN `handleAnswer`
 * DOES FOR THE DIALOG — see `Goals.tsx`'s own docblock.
 *
 * ⚠️ IN `Chrome::REACT` SINCE THE FLIP, so the rail Inertia-visits this path
 * rather than full-loading it, and the same container the dialog's pane draws
 * is drawn here inside the shell that is already running.
 */

import React from 'react';

import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import FocusTab from '../../settings/tabs/Focus';
import { applyAnswer, type SettingsAnswer } from '../../settings/answers';
import { useFlash, type Flash } from '../../system/useFlash';
import type { FocusFormValues, FocusLabels } from '@piju/ui/components/settings/FocusView';

interface Props {
  title: string;
  url: string;
  flash: Flash | null;
  dateline: string;
  openUrl: string;
  openLabel: string;
  chosen: boolean;
  labels: FocusLabels;
  values: FocusFormValues;
}

export default function Focus({ title, url, flash, dateline, openUrl, openLabel, ...tabProps }: Props): React.ReactElement {
  useChrome(url, title, ['account', 'account-focus']);
  useFlash(flash);

  const onAnswer = (answer: SettingsAnswer): void => {
    applyAnswer(answer, { host: 'inertia', currentTab: 'account-focus' });
  };

  return (
    <>
      <AppBarPage
        title={title}
        chips={<span>{dateline}</span>}
        actions={
          <a className="nl-btn nl-btn-ghost nl-btn-sm" href={openUrl}>
            <i className="fas fa-circle-dot" aria-hidden="true" />
            {openLabel}
          </a>
        }
      />

      <div className="tasks-shell tasks-shell--page">
        <FocusTab props={tabProps} onAnswer={onAnswer} />
      </div>
    </>
  );
}
