/**
 * Account › Goals — the Inertia screen: `useChrome`, the flash, the masthead,
 * then the shared tab container. dev-docs/2026-09-05-react-settings-
 * dialog.md §3.4: "the Inertia screen is a ~25-line wrapper; the dialog pane
 * renders the same container with props from its own fetch."
 *
 * ⚠️ THIS FILE OWNS `applyAnswer()`, THE WAY `Dialog.tsx`'S OWN `handleAnswer`
 * DOES FOR THE DIALOG. `GoalsTab` only forwards what `useSettingsForm`
 * resolves to; something has to actually apply a whole-page consequence
 * (a toast, a shell repaint, a reload) when this tab is drawn as a full page
 * with no dialog host wrapping it.
 *
 * ⚠️ IN `Chrome::REACT` SINCE THE FLIP, so the rail Inertia-visits this path
 * rather than full-loading it, and the same container the dialog's pane draws
 * is drawn here inside the shell that is already running.
 */

import { Link } from '@inertiajs/react';
import React from 'react';

import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import GoalsTab from '../../settings/tabs/Goals';
import { applyAnswer, type SettingsAnswer } from '../../settings/answers';
import { useFlash, type Flash } from '../../system/useFlash';
import type { GoalsFormValues, GoalsLabels } from '@piju/ui/components/settings/GoalsView';
import type { SelectOption } from '@piju/ui/components/settings/Select';

interface Props {
  title: string;
  url: string;
  flash: Flash | null;
  dateline: string;
  statsUrl: string;
  statsLabel: string;
  today: string;
  week: string;
  chosen: boolean;
  graceOptions: SelectOption[];
  labels: GoalsLabels;
  values: GoalsFormValues;
}

export default function Goals({ title, url, flash, dateline, statsUrl, statsLabel, ...tabProps }: Props): React.ReactElement {
  useChrome(url, title, ['account', 'account-goals']);
  useFlash(flash);

  const onAnswer = (answer: SettingsAnswer): void => {
    applyAnswer(answer, { host: 'inertia', currentTab: 'account-goals' });
  };

  return (
    <>
      <AppBarPage
        title={title}
        chips={<span>{dateline}</span>}
        actions={
          // ⚠️ `Link`, NOT `<a>` — `/stats` is a React screen as of this
          // commit (`Chrome::REACT`); a plain anchor tears this shell down
          // to redraw it identically a moment later.
          <Link className="nl-btn nl-btn-ghost nl-btn-sm" href={statsUrl}>
            <i className="fas fa-chart-line" aria-hidden="true" />
            {statsLabel}
          </Link>
        }
      />

      <div className="tasks-shell tasks-shell--page">
        <GoalsTab props={tabProps} onAnswer={onAnswer} />
      </div>
    </>
  );
}
