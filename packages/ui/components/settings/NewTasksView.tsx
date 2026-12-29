/**
 * Account › New tasks: what this reader's new tasks start out as, and the
 * working window that decides where the day agenda folds.
 *
 * ⚠️ TIER A. See `resources/js/ui/system/MailboxView.tsx` for the
 * container/view split this follows: `resources/js/web/settings/tabs/
 * NewTasks.tsx` owns `useSettingsForm`, the two writes (save, reset) and the
 * whole-page consequence; this file owns nothing but the props and callbacks
 * it is handed.
 *
 * ⚠️ EVERY STRING ARRIVES TRANSLATED — the read-mostly rule
 * (`docs/handbook/frontend/react.md`): `ComposeSettingsController::show()`
 * builds `labels` and every option's own label with `__()`, and there is no
 * translator import here.
 *
 * ⚠️ "None" IS FIRST IN ALL THREE CHOICE GROUPS AND CHECKED BY DEFAULT, the
 * Blade original's own rule (`new-tasks-body.blade.php`'s docblock): it is
 * where everybody starts, and its value is the empty string the request's
 * `ConvertEmptyStringsToNull` turns into `null`. `dueOptions`/
 * `priorityOptions`/`durationOptions` all carry that empty-value entry first,
 * built by the controller so this file never invents the vocabulary.
 *
 * ⚠️ THE WORKING WINDOW IS NOT A COMPOSE DEFAULT AND IS ON THIS TAB ANYWAY —
 * `ComposeSettingsController`'s own docblock: it changes nothing about a new
 * task, but it is the same kind of fact (one reader's own answer about their
 * own working) and it is saved and forgotten by the same Save and the same
 * reset. Hours in the UI (`work_starts_hour`/`work_ends_hour`, `0`-`23` and
 * `1`-`24`), minutes in the column — the conversion is
 * `ComposeSettingsRequest`'s, not this file's.
 *
 * ⚠️ `HIGHLIGHTS` NAMES THE FOUR ANCHORS `TasksSettingsIndex` INDEXES FOR THIS
 * TAB — plan §8's kept highlight: `highlight` tones whichever block matches
 * with a plain accent ring, since a real scroll target has no React Native
 * equivalent.
 */

import React from 'react';
import { StyleSheet, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';
import { Choice, type ChoiceOption } from '@piju/ui/components/system/Choice';
import { Notice } from '@piju/ui/components/system/Notice';
import { SettingsGroup } from '@piju/ui/components/settings/SettingsGroup';
import { Select, type SelectOption } from './Select';

export const HIGHLIGHTS = ['new-task-due', 'new-task-priority', 'new-task-duration', 'new-task-hours'] as const;

export type NewTasksFormValues = {
  default_due: string;
  default_priority: string;
  default_duration: string;
  work_starts_hour: string;
  work_ends_hour: string;
};

export interface NewTasksLabels {
  dueHeading: string;
  dueHint: string;
  priorityHeading: string;
  priorityHint: string;
  durationHeading: string;
  durationHint: string;
  hoursHeading: string;
  hoursStartLabel: string;
  hoursEndLabel: string;
  hoursHint: string;
  save: string;
  resetButton: string;
}

export interface NewTasksViewProps {
  chosen: boolean;
  dueOptions: ChoiceOption[];
  priorityOptions: ChoiceOption[];
  durationOptions: ChoiceOption[];
  startHourOptions: SelectOption[];
  endHourOptions: SelectOption[];
  labels: NewTasksLabels;
  values: NewTasksFormValues;
  errors: Partial<Record<keyof NewTasksFormValues, string>>;
  onChange: <K extends keyof NewTasksFormValues>(field: K, value: NewTasksFormValues[K]) => void;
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

export function NewTasksView(props: NewTasksViewProps): React.ReactElement {
  const { labels, values, errors } = props;

  const styles = StyleSheet.create({
    root: {
      gap: 16,
    },
    hoursRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
    },
    hoursHalf: {
      flexGrow: 1,
      flexBasis: '46%',
      minWidth: 160,
    },
    actions: {
      flexDirection: 'row',
      gap: 8,
    },
  });

  return (
    <View style={styles.root} testID={props.testID}>
      <Ring id="new-task-due" highlight={props.highlight}>
        <Choice
          label={labels.dueHeading}
          value={values.default_due}
          options={props.dueOptions}
          onChange={(next) => props.onChange('default_due', next)}
          hint={labels.dueHint}
          testID="tasks-new-task-due"
        />

        {errors.default_due !== undefined && (
          <Notice tone="danger" testID="tasks-new-task-due-error">
            {errors.default_due}
          </Notice>
        )}
      </Ring>

      <Ring id="new-task-priority" highlight={props.highlight}>
        <Choice
          label={labels.priorityHeading}
          value={values.default_priority}
          options={props.priorityOptions}
          onChange={(next) => props.onChange('default_priority', next)}
          hint={labels.priorityHint}
          testID="tasks-new-task-priority"
        />

        {errors.default_priority !== undefined && (
          <Notice tone="danger" testID="tasks-new-task-priority-error">
            {errors.default_priority}
          </Notice>
        )}
      </Ring>

      <Ring id="new-task-duration" highlight={props.highlight}>
        <Choice
          label={labels.durationHeading}
          value={values.default_duration}
          options={props.durationOptions}
          onChange={(next) => props.onChange('default_duration', next)}
          hint={labels.durationHint}
          testID="tasks-new-task-duration"
        />

        {errors.default_duration !== undefined && (
          <Notice tone="danger" testID="tasks-new-task-duration-error">
            {errors.default_duration}
          </Notice>
        )}
      </Ring>

      <Ring id="new-task-hours" highlight={props.highlight}>
        <SettingsGroup title={labels.hoursHeading} hint={labels.hoursHint} testID="new-task-hours">
          <View style={styles.hoursRow}>
            <View style={styles.hoursHalf}>
              <Select
                label={labels.hoursStartLabel}
                value={values.work_starts_hour}
                options={props.startHourOptions}
                onChange={(next) => props.onChange('work_starts_hour', next)}
                error={errors.work_starts_hour}
                testID="tasks-new-task-hours-start"
              />
            </View>

            <View style={styles.hoursHalf}>
              <Select
                label={labels.hoursEndLabel}
                value={values.work_ends_hour}
                options={props.endHourOptions}
                onChange={(next) => props.onChange('work_ends_hour', next)}
                error={errors.work_ends_hour}
                testID="tasks-new-task-hours-end"
              />
            </View>
          </View>
        </SettingsGroup>
      </Ring>

      <View style={styles.actions}>
        <Button label={labels.save} icon={props.saveIcon} onPress={props.onSave} testID="tasks-new-tasks-save" />

        {props.chosen && (
          <Button
            label={labels.resetButton}
            tone="ghost"
            icon={props.resetIcon}
            onPress={props.onReset}
            testID="tasks-new-tasks-reset"
          />
        )}
      </View>
    </View>
  );
}
