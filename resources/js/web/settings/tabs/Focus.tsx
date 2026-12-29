/**
 * Account › Focus — the form container: `useSettingsForm`, a second one for
 * the reset, and nothing else. dev-docs/2026-09-05-react-settings-dialog.md
 * §3.4/§5. See `Goals.tsx`'s own docblock — the same shape, one form fewer.
 *
 * ⚠️ `props` ARRIVES `unknown` (`./index.ts`'s own `SettingsTabContainerProps`),
 * narrowed here with a typed cast against the shape
 * `FocusSettingsController::show()` builds, shared by the JSON branch and the
 * Inertia branch through `settingsTab()`'s one `$props` array.
 *
 * ⚠️ `chosen` IS TRACKED LOCALLY — see `Goals.tsx`'s own docblock: nothing
 * here ever reloads the page, so the reset button's visibility follows the
 * actual result of the last save or reset, not only the value the tab was
 * opened with.
 */

import React, { useState } from 'react';

import { FocusView, type FocusFormValues, type FocusLabels } from '@piju/ui/components/settings/FocusView';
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
interface FocusTabProps {
  chosen: boolean;
  labels: FocusLabels;
  values: FocusFormValues;
}

export default function FocusTab({ props, onAnswer, highlight }: SettingsTabContainerProps): React.ReactElement {
  const p = props as FocusTabProps;

  const [chosen, setChosen] = useState(p.chosen);

  // ⚠️ `FocusFormValues` IS A `type` ALIAS — see `Goals.tsx`'s own docblock:
  // a named `interface` with no index signature does not satisfy
  // `useSettingsForm`'s own `T extends Record<string, unknown>` constraint
  // (`TS2344`); a `type` alias for a plain object shape does.
  const form = useSettingsForm<FocusFormValues>({
    tab: 'account-focus',
    initial: p.values,
    action: '/account/focus',
    onAnswer: (answer) => {
      if (answer.ok) setChosen(true);
      onAnswer(answer);
    },
  });

  const resetForm = useSettingsForm<Record<string, string>>({
    tab: 'account-focus-reset',
    initial: {},
    action: '/account/focus/reset',
    onAnswer: (answer) => {
      if (answer.ok) setChosen(false);
      onAnswer(answer);
    },
  });

  return (
    <FocusView
      chosen={chosen}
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
