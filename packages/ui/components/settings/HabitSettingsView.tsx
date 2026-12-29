/**
 * Account › Habits: whether the tracker appears in the rail, and which
 * play-money currency the reward stash uses.
 *
 * ⚠️ TIER A. See `FocusView.tsx` for the container/view split this follows.
 * Every sentence arrives translated from `HabitSettingsController::show()`.
 *
 * ⚠️ `HIGHLIGHTS` NAMES THE ANCHORS `TasksSettingsIndex` INDEXES FOR THIS TAB.
 */

import React from 'react';
import { StyleSheet, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';
import { SettingsGroup } from '@piju/ui/components/settings/SettingsGroup';
import { Select, type SelectOption } from './Select';
import { Toggle } from '@piju/ui/components/settings/Toggle';

export const HIGHLIGHTS = ['habits-tracker', 'habits-currency', 'habits-quiet-hours'] as const;

export type HabitSettingsFormValues = {
  enabled: boolean;
  reward_currency: string;
  reminders_respect_quiet_hours: boolean;
};

export interface HabitSettingsLabels {
  trackerHeading: string;
  enabledLabel: string;
  enabledHint: string;
  currencyHeading: string;
  currencyLabel: string;
  currencyHint: string;
  quietHoursHeading: string;
  quietHoursLabel: string;
  quietHoursHint: string;
  save: string;
}

export interface HabitSettingsViewProps {
  labels: HabitSettingsLabels;
  values: HabitSettingsFormValues;
  currencyOptions: SelectOption[];
  errors: Partial<Record<keyof HabitSettingsFormValues, string>>;
  onChange: <K extends keyof HabitSettingsFormValues>(field: K, value: HabitSettingsFormValues[K]) => void;
  onSave: () => void;
  highlight?: string;
  saveIcon?: React.ReactNode;
  testID?: string;
}

function Ring(props: { id: string; highlight?: string; children: React.ReactNode }): React.ReactElement {
  const tokens = useTokens();
  const active = props.highlight === props.id;

  const styles = StyleSheet.create({
    ring: {
      borderRadius: 14,
      borderWidth: 2,
      borderStyle: 'solid',
      borderColor: 'transparent',
    },
    active: {
      borderColor: tokens.accent,
    },
  });

  return (
    <View style={[styles.ring, active && styles.active]} testID={active ? `highlight-${props.id}` : undefined}>
      {props.children}
    </View>
  );
}

export function HabitSettingsView(props: HabitSettingsViewProps): React.ReactElement {
  const { labels, values, errors } = props;

  const styles = StyleSheet.create({
    root: {
      gap: 16,
    },
    actions: {
      flexDirection: 'row',
      gap: 8,
    },
  });

  return (
    <View style={styles.root} testID={props.testID}>
      <Ring id="habits-tracker" highlight={props.highlight}>
        <SettingsGroup title={labels.trackerHeading} testID="habits-tracker">
          <Toggle
            label={labels.enabledLabel}
            hint={labels.enabledHint}
            value={values.enabled}
            onChange={(next) => props.onChange('enabled', next)}
            error={errors.enabled}
            testID="tasks-habits-enabled"
          />
        </SettingsGroup>
      </Ring>

      <Ring id="habits-currency" highlight={props.highlight}>
        <SettingsGroup title={labels.currencyHeading} testID="habits-currency">
          <Select
            label={labels.currencyLabel}
            hint={labels.currencyHint}
            value={values.reward_currency}
            options={props.currencyOptions}
            onChange={(next) => props.onChange('reward_currency', next)}
            error={errors.reward_currency}
            testID="tasks-habits-currency"
          />
        </SettingsGroup>
      </Ring>

      <Ring id="habits-quiet-hours" highlight={props.highlight}>
        <SettingsGroup title={labels.quietHoursHeading} testID="habits-quiet-hours">
          <Toggle
            label={labels.quietHoursLabel}
            hint={labels.quietHoursHint}
            value={values.reminders_respect_quiet_hours}
            onChange={(next) => props.onChange('reminders_respect_quiet_hours', next)}
            error={errors.reminders_respect_quiet_hours}
            testID="tasks-habits-quiet-hours"
          />
        </SettingsGroup>
      </Ring>

      <View style={styles.actions}>
        <Button label={labels.save} icon={props.saveIcon} onPress={props.onSave} testID="tasks-habits-save" />
      </View>
    </View>
  );
}
