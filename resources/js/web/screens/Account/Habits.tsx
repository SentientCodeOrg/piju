/**
 * Account › Habits — the Inertia screen: `useChrome`, the flash, the
 * masthead, then the shared tab container. Same shape as `Focus.tsx`.
 */

import React from 'react';

import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import HabitsTab from '../../settings/tabs/Habits';
import { applyAnswer, type SettingsAnswer } from '../../settings/answers';
import { useFlash, type Flash } from '../../system/useFlash';
import type { HabitSettingsFormValues, HabitSettingsLabels } from '@piju/ui/components/settings/HabitSettingsView';
import type { SelectOption } from '@piju/ui/components/settings/Select';

interface Props {
  title: string;
  url: string;
  flash: Flash | null;
  dateline: string;
  openUrl: string;
  openLabel: string;
  labels: HabitSettingsLabels;
  currencyOptions: SelectOption[];
  values: HabitSettingsFormValues;
}

export default function Habits({ title, url, flash, dateline, openUrl, openLabel, ...tabProps }: Props): React.ReactElement {
  useChrome(url, title, ['account', 'account-habits']);
  useFlash(flash);

  const onAnswer = (answer: SettingsAnswer): void => {
    applyAnswer(answer, { host: 'inertia', currentTab: 'account-habits' });
  };

  return (
    <>
      <AppBarPage
        title={title}
        chips={<span>{dateline}</span>}
        actions={
          <a className="nl-btn nl-btn-ghost nl-btn-sm" href={openUrl}>
            <i className="fas fa-calendar-check" aria-hidden="true" />
            {openLabel}
          </a>
        }
      />

      <div className="tasks-shell tasks-shell--page">
        <HabitsTab props={tabProps} onAnswer={onAnswer} />
      </div>
    </>
  );
}
