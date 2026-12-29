/**
 * Account › Goals — the form container: `useSettingsForm`, a second one for
 * the reset, and nothing else. dev-docs/2026-09-05-react-settings-dialog.md
 * §3.4/§5.
 *
 * ⚠️ THE VIEW OWNS NOTHING BUT PROPS AND CALLBACKS; THIS FILE OWNS THE
 * TRANSPORT — `../../../ui/settings/GoalsView.tsx`'s own docblock, the split
 * `MailboxView.tsx`/`Mailbox.tsx` already state for `/system`.
 *
 * ⚠️ `props` ARRIVES `unknown` (`./index.ts`'s own `SettingsTabContainerProps`)
 * BECAUSE THE REGISTRY HOLDS NINE DIFFERENT SHAPES — narrowed here with a
 * typed cast against the shape `GoalSettingsController::show()` builds, shared
 * by the JSON branch (the dialog's own fetch) and the Inertia branch (the full
 * page) through `settingsTab()`'s one `$props` array.
 *
 * ⚠️ A SECOND `useSettingsForm`, FOR THE RESET. Reset is its own POST with no
 * fields (`GoalSettingsController::reset()`), not a sentinel folded into the
 * main form's own submit — the Blade original's hidden `reset-form`, restated:
 * one `useSettingsForm` per form on the tab (plan §3.4). It is keyed
 * `account-goals-reset` rather than `account-goals` so the two never share a
 * draft.
 *
 * ⚠️ `chosen` IS TRACKED LOCALLY, NOT ONLY READ FROM `props`. Nothing here
 * ever reloads the page — plan §3.3's whole point — so the reader who saves
 * for the first time must see the reset button appear, and one who resets
 * must see it vanish, without a round trip beyond the write itself.
 *
 * ⚠️ EVERY ANSWER IS FORWARDED, NEVER APPLIED HERE. `onAnswer` is supplied by
 * whoever mounts this container — `Dialog.tsx`'s own `handleAnswer`, or the
 * Inertia screen's own — which is what actually calls `applyAnswer()`; this
 * file has no opinion about which host it is running in (plan §5's
 * reconciliation note 2).
 */

import React, { useState } from 'react';

import { GoalsView, type GoalsFormValues, type GoalsLabels } from '@piju/ui/components/settings/GoalsView';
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
interface GoalsTabProps {
  today: string;
  week: string;
  chosen: boolean;
  graceOptions: SelectOption[];
  labels: GoalsLabels;
  values: GoalsFormValues;
}

export default function GoalsTab({ props, onAnswer, highlight, send }: SettingsTabContainerProps): React.ReactElement {
  const p = props as GoalsTabProps;

  const [chosen, setChosen] = useState(p.chosen);

  // ⚠️ `GoalsFormValues` IS A `type` ALIAS, NOT AN `interface` — the same
  // choice `AppearanceValues` (`Appearance.tsx`) makes. A named `interface`
  // with no index signature of its own does not satisfy `useSettingsForm`'s
  // `T extends Record<string, unknown>` constraint (`TS2344`); a `type`
  // alias for a plain object shape does.
  const form = useSettingsForm<GoalsFormValues>({
    tab: 'account-goals',
    initial: p.values,
    action: '/account/goals',
    onAnswer: (answer) => {
      if (answer.ok) setChosen(true);
      onAnswer(answer);
    },
    send,
  });

  const resetForm = useSettingsForm<Record<string, string>>({
    tab: 'account-goals-reset',
    initial: {},
    action: '/account/goals/reset',
    onAnswer: (answer) => {
      if (answer.ok) setChosen(false);
      onAnswer(answer);
    },
    send,
  });

  return (
    <GoalsView
      today={p.today}
      week={p.week}
      chosen={chosen}
      graceOptions={p.graceOptions}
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
