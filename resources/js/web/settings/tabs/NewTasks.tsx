/**
 * Account › New tasks — the form container: `useSettingsForm`, a second one
 * for the reset, and nothing else. dev-docs/2026-09-05-react-settings-
 * dialog.md §3.4/§5. See `Goals.tsx`'s own docblock for the shape this
 * follows.
 *
 * ⚠️ `props` ARRIVES `unknown` (`./index.ts`'s own `SettingsTabContainerProps`),
 * narrowed here with a typed cast against the shape
 * `ComposeSettingsController::show()` builds, shared by the JSON branch and
 * the Inertia branch through `settingsTab()`'s one `$props` array.
 *
 * ⚠️ `chosen` IS TRACKED LOCALLY — see `Goals.tsx`'s own docblock: nothing
 * here ever reloads the page, so the reset button's visibility follows the
 * actual result of the last save or reset, not only the value the tab was
 * opened with.
 */

import React, { useState } from 'react';

import { NewTasksView, type NewTasksFormValues, type NewTasksLabels } from '@piju/ui/components/settings/NewTasksView';
import type { ChoiceOption } from '../../../ui/system/Choice';
import type { SelectOption } from '@piju/ui/components/settings/Select';
import { useSettingsForm } from '../useSettingsForm';
import type { SettingsTabContainerProps } from './index';

/**
 * ⚠️ `highlight` IS A CONTAINER PROP, NOT A FIELD OF THE TAB'S OWN JSON. It
 * used to be read off `props` here, where nothing ever put it: the JSON
 * `settingsTab()` answers is the controller's `$props` array and carries no
 * anchor, so the tone never appeared. `Dialog.tsx` passes it now
 * (`./index.ts`'s own docblock), and an Inertia screen mounting this
 * container passes none — a full page has no dialog anchor to honour.
 */
interface NewTasksTabProps {
  chosen: boolean;
  dueOptions: ChoiceOption[];
  priorityOptions: ChoiceOption[];
  durationOptions: ChoiceOption[];
  startHourOptions: SelectOption[];
  endHourOptions: SelectOption[];
  labels: NewTasksLabels;
  values: NewTasksFormValues;
}

export default function NewTasksTab({ props, onAnswer, highlight, send }: SettingsTabContainerProps): React.ReactElement {
  const p = props as NewTasksTabProps;

  const [chosen, setChosen] = useState(p.chosen);

  // ⚠️ `NewTasksFormValues` IS A `type` ALIAS — see `Goals.tsx`'s own
  // docblock: a named `interface` with no index signature does not satisfy
  // `useSettingsForm`'s own `T extends Record<string, unknown>` constraint
  // (`TS2344`); a `type` alias for a plain object shape does.
  const form = useSettingsForm<NewTasksFormValues>({
    tab: 'account-new-tasks',
    initial: p.values,
    action: '/account/new-tasks',
    onAnswer: (answer) => {
      if (answer.ok) setChosen(true);
      onAnswer(answer);
    },
    send,
  });

  const resetForm = useSettingsForm<Record<string, string>>({
    tab: 'account-new-tasks-reset',
    initial: {},
    action: '/account/new-tasks/reset',
    onAnswer: (answer) => {
      if (answer.ok) setChosen(false);
      onAnswer(answer);
    },
    send,
  });

  return (
    <NewTasksView
      chosen={chosen}
      dueOptions={p.dueOptions}
      priorityOptions={p.priorityOptions}
      durationOptions={p.durationOptions}
      startHourOptions={p.startHourOptions}
      endHourOptions={p.endHourOptions}
      labels={p.labels}
      values={form.values}
      errors={form.errors}
      onChange={form.setData}
      onSave={() => void form.submit()}
      onReset={() => void resetForm.submit()}
      highlight={highlight}
    />
  );
}
