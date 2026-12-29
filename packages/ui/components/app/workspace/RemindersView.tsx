/**
 * `GET /workspace/reminders`'s content — `settings/partials/reminders-body.blade.php`,
 * minus the app-bar half (the dateline chip is the container's — see
 * `TeamsView.tsx`'s own note on what the container owns).
 *
 * ⚠️ TIER A. Draws with `@piju/ui`, `useTokens()` and this directory's own
 * `SettingsHeading`, `SettingsHint` and `FieldRow`.
 *
 * ⚠️ `hours` IS RENDERED AS GIVEN, NOT RECOMPOSED. `ReminderSettingsController::
 * show()` (read before writing this file) builds `sprintf('%02d:00', $hour)`
 * with `"\u{00A0}— " . __('app.reminder_settings_default')` appended to the
 * configured default hour — 24 finished labels, byte-for-byte what Blade
 * printed. This view only ever prints `hour.label`; it never formats a
 * number itself.
 *
 * ⚠️ THE HOUR PICKER IS A LOCAL DISCLOSURE LIST, NOT A NATIVE `<select>`.
 * `@piju/ui` has no select primitive at all (`View`/`Text`/`Pressable`/
 * `TextInput`/`Switch`/`Image`/`ScrollView` is the whole vocabulary — checked
 * against `packages/ui/primitives.tsx` before writing this), and Blade's own
 * `<select>` here is exactly the trap plan §7 names: "a controlled `<select>`
 * renders blank on an absent value." Building the option list by hand — the
 * same shape this directory's own `TeamCard` (add-member) and `PeopleRow`
 * (role) already use — sidesteps that trap entirely: the current option is
 * found by matching `values.allDayHour` against `hours[].value` in plain
 * React state, never a DOM `<select>`'s own selected-index bookkeeping, so
 * there is no "blank" state to fall into.
 *
 * ⚠️ AND IT RAISES ITS OWN `zIndex` WHILE OPEN, THE SAME COUNTERMEASURE
 * `TeamCard` and `PeopleRow` use for the identical reason (plan §7 R8):
 * react-native-web's base `View` is `position: relative; z-index: 0`, so the
 * catch-up and due-soon fields drawn below the hour field are each their own
 * later stacking context and would paint OVER an open option list without
 * this — verified by reasoning through the same shape those two files'
 * docblocks record losing a review round to, not assumed safe because this
 * page has only one dropdown.
 *
 * ⚠️ `values`/`onChange`/`onSave`/`errors`, THE `GoalsView` SHAPE
 * (`resources/js/ui/settings/GoalsView.tsx`) — see `AiView.tsx`'s own note on
 * why the state this earns is `old()` for free. `errors` is one message per
 * field (`Partial<Record<..., string>>`), matching `GoalsView`'s own shape,
 * rather than Blade's single top-of-page `$errors->any()` list
 * (`reminders-body.blade.php:12-23`): `ReminderSettingsRequest::messages()`
 * (read before writing this file) already returns exactly one message per
 * field regardless of which rule failed, so a per-field line loses no
 * information and says which box is wrong without making the reader match a
 * sentence to a field themselves — a deliberate improvement on the Blade
 * shape, using the vocabulary this product's other Tier A forms already
 * share, not a lost behaviour.
 *
 * ⚠️ `catchUpMinutes`/`dueSoonDays` STAY TEXT, NOT NUMBERS. Blade's own
 * `<input type="number">` still posts a string; keeping `values` as three
 * strings is what makes a cleared box distinguishable from a typed `0` (see
 * `ReminderSettingsRequest`'s own docblock on why that distinction matters) —
 * the same reason `GoalsView`'s numeric fields are strings too.
 *
 * ⚠️ `editable`, NOT HIDDEN, MATCHING BLADE EXACTLY. All three fields carry
 * `@disabled(!$canEdit)` in Blade — greyed but present for a viewer, not
 * removed — so this view uses `TextInput.editable` (readOnly, stays in the
 * tab order — plan §7 R7) and the hour control's own `Pressable` is not
 * offered as an open-able disclosure at all when `!canEdit` (it draws the
 * current label as plain text instead, the same "no control that would do
 * nothing" choice `TeamCard`'s name field makes for `!canEdit`). Only the
 * Save button is hidden under `!canEdit`, matching Blade's `@if ($canEdit)`
 * around the button and nothing else.
 *
 * ⚠️ SAVE IS NOT MADE CONDITIONAL ON A CHANGE HERE, UNLIKE `GeneralView`'s
 * LANGUAGE/PLAN SAVES (work surfaces page 14's "a control that can do
 * nothing is not drawn" — considered for this file too, for the same reason
 * `AiView.tsx`'s own docblock records). `props.values` is `Reminders.tsx`'s
 * own state, held one level up and never re-seeded from a post-save reload,
 * so this file has no server-confirmed "current" value to diff a pending one
 * against — only a one-time mount baseline, which cannot tell a successful
 * save from an untouched field once the write lands. Left unconditional
 * deliberately.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { FieldRow } from './FieldRow';
import { SettingsHeading } from './SettingsHeading';
import { SettingsHint } from './SettingsHint';

export interface RemindersViewHour {
  value: string;
  /** The finished label, already carrying the default marker where it applies — printed as given. */
  label: string;
}

export interface RemindersViewValues {
  /** One of `hours[].value`. */
  allDayHour: string;
  catchUpMinutes: string;
  dueSoonDays: string;
}

export interface RemindersViewErrors {
  allDayHour?: string;
  catchUpMinutes?: string;
  dueSoonDays?: string;
}

export interface RemindersViewText {
  allDay: string;
  allDayHint: string;
  allDayLabel: string;
  allDayNote: string;
  catchUp: string;
  catchUpHint: string;
  catchUpLabel: string;
  catchUpNote: string;
  dueSoon: string;
  dueSoonHint: string;
  dueSoonLabel: string;
  save: string;
}

export interface RemindersViewProps {
  canEdit: boolean;
  hours: RemindersViewHour[];
  maxCatchUpMinutes: number;
  maxDueSoonDays: number;
  values: RemindersViewValues;
  onChange: <K extends keyof RemindersViewValues>(field: K, value: RemindersViewValues[K]) => void;
  onSave: () => void;
  errors: RemindersViewErrors;
  text: RemindersViewText;
  /** Font Awesome nodes from the web container — Tier A does not know Font Awesome. Native passes nothing. */
  allDayIcon?: React.ReactNode;
  catchUpIcon?: React.ReactNode;
  dueSoonIcon?: React.ReactNode;
  saveIcon?: React.ReactNode;
  testID?: string;
}

export function RemindersView(props: RemindersViewProps): React.ReactElement {
  const tokens = useTokens();
  const [hourOpen, setHourOpen] = useState(false);

  const styles = StyleSheet.create({
    root: {
      gap: 6.4,
    },
    // See this file's own docblock on the R8 countermeasure.
    hourField: {
      zIndex: hourOpen ? 30 : 0,
    },
    control: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      minWidth: 200,
      minHeight: 32,
      paddingVertical: 4.8,
      paddingHorizontal: 8,
      borderRadius: 6,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    controlValue: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens.ink,
    },
    disclosure: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      color: tokens.muted,
    },
    anchor: {
      position: 'relative',
      alignSelf: 'flex-start',
    },
    list: {
      position: 'absolute',
      top: 36,
      left: 0,
      minWidth: 200,
      maxHeight: 260,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
      zIndex: 31,
      overflow: 'hidden',
    },
    option: {
      paddingVertical: 6.4,
      paddingHorizontal: 10.4,
    },
    optionHovered: {
      backgroundColor: tokens.hover,
    },
    optionText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    number: {
      width: 96,
      paddingVertical: 6.4,
      paddingHorizontal: 9.6,
      borderRadius: 6,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      color: tokens.ink,
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      outlineStyle: 'none',
    },
    numberError: {
      borderColor: tokens.brick,
    },
    error: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 17,
      color: tokens['brick-ink'],
    },
    // ⚠️ `flexDirection: 'row'` IS EXPLICIT, NOT THE DOM DEFAULT.
    // react-native-web's own default is `column` (unlike a real `<button>`),
    // so left unset the icon sat above the label instead of beside it
    // (measured live: 57×45, the check stacked on top of the word — work
    // surfaces page 14 follow-up). `color` is set here too, on the Pressable
    // itself, so the icon (a raw DOM node, not a `<Text>`) inherits it rather
    // than falling back to black — `saveLabel` below keeps its own explicit
    // color regardless. `ui/system/Button.tsx` states the same two rules.
    save: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      alignSelf: 'flex-start',
      marginTop: 6.4,
      paddingVertical: 7.2,
      paddingHorizontal: 14.4,
      borderRadius: 6,
      backgroundColor: tokens.accent,
      color: tokens['on-accent'],
    },
    saveHovered: {
      backgroundColor: tokens['accent-deep'],
    },
    saveLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      fontWeight: 700,
      color: tokens['on-accent'],
    },
  });

  const currentHour = props.hours.find((hour) => hour.value === props.values.allDayHour);

  return (
    <View style={styles.root} testID={props.testID}>
      <SettingsHeading label={props.text.allDay} icon={props.allDayIcon} anchor="reminders-all-day" />
      <SettingsHint>{props.text.allDayHint}</SettingsHint>
      <FieldRow label={props.text.allDayLabel} hint={props.text.allDayNote} testID="reminders-all-day-field">
        <View style={styles.hourField} testID="reminders-all-day-zone">
          {props.canEdit ? (
            <View style={styles.anchor}>
              <Pressable
                role="button"
                accessibilityLabel={props.text.allDayLabel}
                accessibilityState={{ expanded: hourOpen }}
                onPress={() => setHourOpen((open) => !open)}
                style={styles.control}
                testID="reminders-all-day-hour"
              >
                <Text style={styles.controlValue}>{currentHour?.label ?? props.values.allDayHour}</Text>
                <Text style={styles.disclosure}>{hourOpen ? '▲' : '▼'}</Text>
              </Pressable>

              {hourOpen && (
                <View style={styles.list}>
                  {props.hours.map((hour) => (
                    <Pressable
                      key={hour.value}
                      role="button"
                      onPress={() => {
                        props.onChange('allDayHour', hour.value);
                        setHourOpen(false);
                      }}
                      style={({ hovered }) => [styles.option, hovered && styles.optionHovered]}
                    >
                      <Text style={styles.optionText}>{hour.label}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>
          ) : (
            <Text style={styles.controlValue}>{currentHour?.label ?? props.values.allDayHour}</Text>
          )}
        </View>
      </FieldRow>
      {props.errors.allDayHour !== undefined && <Text style={styles.error}>{props.errors.allDayHour}</Text>}

      <SettingsHeading label={props.text.catchUp} icon={props.catchUpIcon} anchor="reminders-catch-up" />
      <SettingsHint>{props.text.catchUpHint}</SettingsHint>
      <FieldRow label={props.text.catchUpLabel} hint={props.text.catchUpNote}>
        <TextInput
          inputMode="numeric"
          defaultValue={props.values.catchUpMinutes}
          onChangeText={(next) => props.onChange('catchUpMinutes', next)}
          editable={props.canEdit}
          accessibilityLabel={props.text.catchUpLabel}
          style={[styles.number, props.errors.catchUpMinutes !== undefined && styles.numberError]}
          testID="reminders-catch-up"
        />
      </FieldRow>
      {props.errors.catchUpMinutes !== undefined && <Text style={styles.error}>{props.errors.catchUpMinutes}</Text>}

      <SettingsHeading label={props.text.dueSoon} icon={props.dueSoonIcon} anchor="reminders-due-soon" />
      <SettingsHint>{props.text.dueSoonHint}</SettingsHint>
      <FieldRow label={props.text.dueSoonLabel}>
        <TextInput
          inputMode="numeric"
          defaultValue={props.values.dueSoonDays}
          onChangeText={(next) => props.onChange('dueSoonDays', next)}
          editable={props.canEdit}
          accessibilityLabel={props.text.dueSoonLabel}
          style={[styles.number, props.errors.dueSoonDays !== undefined && styles.numberError]}
          testID="reminders-due-soon"
        />
      </FieldRow>
      {props.errors.dueSoonDays !== undefined && <Text style={styles.error}>{props.errors.dueSoonDays}</Text>}

      {props.canEdit && (
        <Pressable
          role="button"
          onPress={props.onSave}
          accessibilityLabel={props.text.save}
          style={({ hovered }) => [styles.save, hovered && styles.saveHovered]}
          testID="reminders-save"
        >
          {props.saveIcon}
          <Text style={styles.saveLabel}>{props.text.save}</Text>
        </Pressable>
      )}
    </View>
  );
}
