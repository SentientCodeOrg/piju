/**
 * Account › Habits — the form container: `useSettingsForm` and nothing else.
 * Same shape as `Focus.tsx` / `Goals.tsx`, one form fewer (no reset).
 */

import React from 'react';

import {
  HabitSettingsView,
  type HabitSettingsFormValues,
  type HabitSettingsLabels,
} from '@piju/ui/components/settings/HabitSettingsView';
import type { SelectOption } from '@piju/ui/components/settings/Select';
import { useSettingsForm } from '../useSettingsForm';
import type { SettingsTabContainerProps } from './index';

interface HabitsTabProps {
  labels: HabitSettingsLabels;
  currencyOptions: SelectOption[];
  values: HabitSettingsFormValues;
}

export default function HabitsTab({ props, onAnswer, highlight, send }: SettingsTabContainerProps): React.ReactElement {
  const p = props as HabitsTabProps;

  const form = useSettingsForm<HabitSettingsFormValues>({
    tab: 'account-habits',
    initial: p.values,
    action: '/account/habits',
    onAnswer,
    send,
  });

  return (
    <HabitSettingsView
      labels={p.labels}
      currencyOptions={p.currencyOptions}
      values={form.values}
      errors={form.errors}
      onChange={form.setData}
      onSave={() => void form.submit()}
      highlight={highlight}
    />
  );
}
