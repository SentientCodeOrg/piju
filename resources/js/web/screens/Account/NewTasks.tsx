/**
 * Account › New tasks — the Inertia screen: `useChrome`, the flash, the
 * masthead, then the shared tab container. See `Goals.tsx`'s own docblock —
 * the same ~25-line shape (plan §3.4).
 *
 * ⚠️ NO ACTIONS SLOT, UNLIKE GOALS AND FOCUS — `new-tasks.blade.php` draws
 * only the dateline chip, no action link.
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
import NewTasksTab from '../../settings/tabs/NewTasks';
import { applyAnswer, type SettingsAnswer } from '../../settings/answers';
import { useFlash, type Flash } from '../../system/useFlash';
import type { NewTasksFormValues, NewTasksLabels } from '@piju/ui/components/settings/NewTasksView';
import type { ChoiceOption } from '../../../ui/system/Choice';
import type { SelectOption } from '@piju/ui/components/settings/Select';

interface Props {
  title: string;
  url: string;
  flash: Flash | null;
  dateline: string;
  chosen: boolean;
  dueOptions: ChoiceOption[];
  priorityOptions: ChoiceOption[];
  durationOptions: ChoiceOption[];
  startHourOptions: SelectOption[];
  endHourOptions: SelectOption[];
  labels: NewTasksLabels;
  values: NewTasksFormValues;
}

export default function NewTasks({ title, url, flash, dateline, ...tabProps }: Props): React.ReactElement {
  useChrome(url, title, ['account', 'account-new-tasks']);
  useFlash(flash);

  const onAnswer = (answer: SettingsAnswer): void => {
    applyAnswer(answer, { host: 'inertia', currentTab: 'account-new-tasks' });
  };

  return (
    <>
      <AppBarPage title={title} chips={<span>{dateline}</span>} />

      <div className="tasks-shell tasks-shell--page">
        <NewTasksTab props={tabProps} onAnswer={onAnswer} />
      </div>
    </>
  );
}
