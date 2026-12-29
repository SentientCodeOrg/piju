/**
 * Account › Goals: the two numbers one admin is measured against, and how
 * hard the target is allowed to press on them.
 *
 * ⚠️ TIER A. See `resources/js/ui/system/MailboxView.tsx` for the
 * container/view split this follows: `resources/js/web/settings/tabs/Goals.tsx`
 * owns `useSettingsForm`, the two writes (save, reset) and the whole-page
 * consequence; this file owns nothing but the props and callbacks it is
 * handed.
 *
 * ⚠️ EVERY STRING ARRIVES TRANSLATED. `GoalSettingsController::show()` builds
 * `labels` with `__()`/`trans_choice()` — the read-mostly rule
 * (`docs/handbook/frontend/react.md`), because nothing on this tab
 * changes before the server speaks again. There is no translator import here
 * and there must never be one.
 *
 * ⚠️ THE NUMBERS STAY LIVE WHEN `goals_off` IS ON — `GoalSettingsController.
 * php`'s own docblock on `update()`: turning goals off is asking not to be
 * measured, not asking to be forgotten, so the two `Field`s are never
 * disabled by the switch.
 *
 * ⚠️ `HIGHLIGHTS` NAMES THE FOUR ANCHORS `TasksSettingsIndex` INDEXES FOR THIS
 * TAB (`goals-numbers`, `goals-measure`, `tasks-goal-grace`, `tasks-goal-off`)
 * — plan §8's kept highlight, now that the Blade id a search hit used to
 * scroll to no longer exists. `highlight` tones whichever block matches with
 * a plain accent ring; a real scroll target has no React Native equivalent,
 * so the hit still opens the right tab and tones the right block instead.
 */

import React from 'react';
import { StyleSheet, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';
import { Field } from '@piju/ui/components/system/Field';
import { Hint } from '../system/Hint';
import { StatCard, StatGrid } from '../system/StatCard';
import { SettingsGroup } from '@piju/ui/components/settings/SettingsGroup';
import { Toggle } from '@piju/ui/components/settings/Toggle';
import { Select, type SelectOption } from './Select';

export const HIGHLIGHTS = ['goals-numbers', 'goals-measure', 'tasks-goal-grace', 'tasks-goal-off'] as const;

export type GoalsFormValues = {
  daily_goal: string;
  weekly_goal: string;
  goals_off: boolean;
  grace_days: string;
};

export interface GoalsLabels {
  todayLabel: string;
  weekLabel: string;
  numbersHeading: string;
  dailyLabel: string;
  dailyHint: string;
  weeklyLabel: string;
  weeklyHint: string;
  measureHeading: string;
  offLabel: string;
  offHint: string;
  graceLabel: string;
  graceHint: string;
  note: string;
  save: string;
  resetButton: string;
}

export interface GoalsViewProps {
  today: string;
  week: string;
  chosen: boolean;
  graceOptions: SelectOption[];
  labels: GoalsLabels;
  values: GoalsFormValues;
  errors: Partial<Record<keyof GoalsFormValues, string>>;
  onChange: <K extends keyof GoalsFormValues>(field: K, value: GoalsFormValues[K]) => void;
  onSave: () => void;
  onReset: () => void;
  /** The anchor key from `HIGHLIGHTS` to tone, when the settings search sent the reader here. */
  highlight?: string;
  saveIcon?: React.ReactNode;
  resetIcon?: React.ReactNode;
  testID?: string;
}

/** A plain accent ring around one block — see the file's own docblock on `HIGHLIGHTS`. */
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

export function GoalsView(props: GoalsViewProps): React.ReactElement {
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
      <StatGrid>
        <StatCard label={labels.todayLabel} value={props.today} testID="tasks-goal-today" />
        <StatCard label={labels.weekLabel} value={props.week} testID="tasks-goal-week" />
      </StatGrid>

      <Ring id="goals-numbers" highlight={props.highlight}>
        <SettingsGroup title={labels.numbersHeading} testID="goals-numbers">
          <Field
            label={labels.dailyLabel}
            defaultValue={values.daily_goal}
            inputMode="numeric"
            hint={labels.dailyHint}
            error={errors.daily_goal}
            onChangeText={(next) => props.onChange('daily_goal', next)}
            testID="tasks-goal-daily"
          />

          <Field
            label={labels.weeklyLabel}
            defaultValue={values.weekly_goal}
            inputMode="numeric"
            hint={labels.weeklyHint}
            error={errors.weekly_goal}
            onChangeText={(next) => props.onChange('weekly_goal', next)}
            testID="tasks-goal-weekly"
          />
        </SettingsGroup>
      </Ring>

      <Ring id="goals-measure" highlight={props.highlight}>
        <SettingsGroup title={labels.measureHeading} testID="goals-measure">
          <Ring id="tasks-goal-off" highlight={props.highlight}>
            <Toggle
              label={labels.offLabel}
              hint={labels.offHint}
              value={values.goals_off}
              onChange={(next) => props.onChange('goals_off', next)}
              error={errors.goals_off}
              testID="tasks-goal-off"
            />
          </Ring>

          <Ring id="tasks-goal-grace" highlight={props.highlight}>
            <Select
              label={labels.graceLabel}
              value={values.grace_days}
              options={props.graceOptions}
              onChange={(next) => props.onChange('grace_days', next)}
              hint={labels.graceHint}
              error={errors.grace_days}
              testID="tasks-goal-grace"
            />
          </Ring>

          <Hint>{labels.note}</Hint>
        </SettingsGroup>
      </Ring>

      <View style={styles.actions}>
        <Button label={labels.save} icon={props.saveIcon} onPress={props.onSave} testID="tasks-goals-save" />

        {props.chosen && (
          <Button
            label={labels.resetButton}
            tone="ghost"
            icon={props.resetIcon}
            onPress={props.onReset}
            testID="tasks-goals-reset"
          />
        )}
      </View>
    </View>
  );
}
