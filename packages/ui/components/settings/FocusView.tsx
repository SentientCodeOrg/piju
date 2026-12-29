/**
 * Account › Focus: how long one run of the focus timer is, how long the rest
 * after it is, and whether a completed run writes a row into the table the
 * workspace reports hours from.
 *
 * ⚠️ TIER A. See `resources/js/ui/system/MailboxView.tsx` for the
 * container/view split this follows: `resources/js/web/settings/tabs/Focus.tsx`
 * owns `useSettingsForm`, the two writes (save, reset) and the whole-page
 * consequence; this file owns nothing but the props and callbacks it is
 * handed.
 *
 * ⚠️ EVERY STRING ARRIVES TRANSLATED — the read-mostly rule
 * (`docs/handbook/frontend/react.md`): `FocusSettingsController::show()`
 * builds `labels` with `__()`, and there is no translator import here.
 *
 * ⚠️ `log_time` IS SET APART, NOT DROPPED IN AS A THIRD FIELD OF THE FIRST
 * GROUP. `FocusSettingsController.php`'s own docblock on `update()`: it
 * decides whether a countdown writes a claim about this reader's day into a
 * table a funder is eventually shown, which is why the Blade original gave it
 * its own heading — carried here as a second `SettingsGroup` rather than a
 * third row under the run length and the break.
 *
 * ⚠️ `HIGHLIGHTS` NAMES THE TWO ANCHORS `TasksSettingsIndex` INDEXES FOR THIS
 * TAB (`focus-run`, `focus-log`) — plan §8's kept highlight: `highlight`
 * tones whichever block matches with a plain accent ring, since a real scroll
 * target has no React Native equivalent.
 */

import React from 'react';
import { StyleSheet, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';
import { Field } from '@piju/ui/components/system/Field';
import { Hint } from '../system/Hint';
import { SettingsGroup } from '@piju/ui/components/settings/SettingsGroup';
import { Toggle } from '@piju/ui/components/settings/Toggle';

export const HIGHLIGHTS = ['focus-run', 'focus-log'] as const;

export type FocusFormValues = {
  focus_minutes: string;
  break_minutes: string;
  log_time: boolean;
};

export interface FocusLabels {
  runHeading: string;
  focusLabel: string;
  focusHint: string;
  breakLabel: string;
  breakHint: string;
  logHeading: string;
  logLabel: string;
  logHint: string;
  note: string;
  save: string;
  resetButton: string;
}

export interface FocusViewProps {
  chosen: boolean;
  labels: FocusLabels;
  values: FocusFormValues;
  errors: Partial<Record<keyof FocusFormValues, string>>;
  onChange: <K extends keyof FocusFormValues>(field: K, value: FocusFormValues[K]) => void;
  onSave: () => void;
  onReset: () => void;
  /** The anchor key from `HIGHLIGHTS` to tone, when the settings search sent the reader here. */
  highlight?: string;
  /** Save and reset both refuse a press — the desktop's `mutationsLocked` (A2), a read-only pairing. */
  disabled?: boolean;
  saveIcon?: React.ReactNode;
  /** The phone saves from its navigation header; web and desktop leave this off and keep the button. */
  hideSave?: boolean;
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

export function FocusView(props: FocusViewProps): React.ReactElement {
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
      <Ring id="focus-run" highlight={props.highlight}>
        <SettingsGroup title={labels.runHeading} testID="focus-run">
          <Field
            label={labels.focusLabel}
            defaultValue={values.focus_minutes}
            inputMode="numeric"
            hint={labels.focusHint}
            error={errors.focus_minutes}
            onChangeText={(next) => props.onChange('focus_minutes', next)}
            testID="tasks-focus-minutes"
          />

          <Field
            label={labels.breakLabel}
            defaultValue={values.break_minutes}
            inputMode="numeric"
            hint={labels.breakHint}
            error={errors.break_minutes}
            onChangeText={(next) => props.onChange('break_minutes', next)}
            testID="tasks-focus-break"
          />
        </SettingsGroup>
      </Ring>

      <Ring id="focus-log" highlight={props.highlight}>
        <SettingsGroup title={labels.logHeading} testID="focus-log">
          <Toggle
            label={labels.logLabel}
            hint={labels.logHint}
            value={values.log_time}
            onChange={(next) => props.onChange('log_time', next)}
            error={errors.log_time}
            testID="tasks-focus-log"
          />
        </SettingsGroup>
      </Ring>

      <Hint>{labels.note}</Hint>

      <View style={styles.actions}>
        {props.hideSave !== true && (
          <Button label={labels.save} icon={props.saveIcon} onPress={props.onSave} disabled={props.disabled} testID="tasks-focus-save" />
        )}

        {props.chosen && (
          <Button
            label={labels.resetButton}
            tone="ghost"
            icon={props.resetIcon}
            onPress={props.onReset}
            disabled={props.disabled}
            testID="tasks-focus-reset"
          />
        )}
      </View>
    </View>
  );
}
