/**
 * A bare dropdown: an accessible name, no visible caption — the React
 * reading of the one plain `<select>` on this screen that has no `<label>`
 * beside it, `space-settings-body.blade.php:423-427`'s field-type picker
 * (`aria-label="app.field_type"`, no caption in the markup at all).
 *
 * ⚠️ NOT `../../settings/Select`. That component always draws `props.label`
 * as a visible caption (`Select.tsx:122`), and this control has none — the
 * same problem `ui/app/AccessRoster.tsx`'s own unexported `RoleSelect` solves
 * for the same reason (contract v2 §4.1's own note). This file is that
 * solution's reusable Tier A cousin, built the same way `Select.tsx` is (an
 * inline disclosure list rather than a native popover, because React Native
 * has no such element) — narrowed to drop the caption/hint/error `Select`
 * always draws.
 *
 * ⚠️ CONTROLLED, UNLIKE EVERY `TextInput` ON THIS SCREEN. There is no native
 * `<select>` behind this to read a `defaultValue` off; the current choice is
 * simply whichever option's `value` equals `props.value`, so — like
 * `Select.tsx` — this is one of the few Tier A controls on this screen for
 * which `value` really is a live prop and not a `defaultValue` in disguise.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { useCoarsePointer } from './pointer';
import { PhoneMenu } from './phone';
import type { Option } from './types';

export interface InlineSelectProps {
  value: string;
  options: Option[];
  accessibilityLabel: string;
  disabled?: boolean;
  /** Open above the control — for one drawn at the foot of a pane, where a list below is cut off. */
  dropUp?: boolean;
  onChange: (next: string) => void;
  testID?: string;
}

export function InlineSelect(props: InlineSelectProps): React.ReactElement {
  const tokens = useTokens();
  const coarse = useCoarsePointer();
  const [open, setOpen] = useState(false);
  const current = props.options.find((option) => option.value === props.value);

  const styles = StyleSheet.create({
    wrap: {
      position: 'relative',
    },
    // `.uk-select.uk-form-small` (app.css:10516-10522's row) and its
    // `.tasks-shell .uk-select.uk-form-small` 40px coarse-pointer rule
    // (app.css:11257/11275-11277) — coarse ONLY; UIkit's own small select is
    // 30px tall, which is the height the row beside it is drawn for.
    control: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      minWidth: 144,
      // ⚠️ 30px WITH A MOUSE, 40 ON A THUMB. `.uk-form-small`'s own height is
      // 30 and `app.css:11276-11277` grows it inside `.tasks-shell` under
      // `@media (pointer: coarse)` alone — see `./pointer`.
      minHeight: coarse ? 40 : 30,
      paddingVertical: 6,
      paddingHorizontal: 8,
      borderRadius: 6,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    controlDisabled: {
      opacity: 0.5,
    },
    value: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens.ink,
    },
    disclosure: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 16,
      color: tokens.muted,
    },
    list: {
      position: 'absolute',
      left: 0,
      zIndex: 20,
      minWidth: 144,
      borderRadius: 6,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      overflow: 'hidden',
    },
    listDown: {
      top: 42,
    },
    listUp: {
      bottom: 42,
    },
    option: {
      paddingVertical: 8,
      paddingHorizontal: 10,
    },
    optionDivider: {
      borderTopWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    optionSelected: {
      backgroundColor: tokens['accent-tint'],
    },
    optionText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens.ink,
    },
  });

  return (
    <View style={styles.wrap} testID={props.testID}>
      <PhoneMenu label={props.accessibilityLabel} value={props.value} options={props.options} onChange={props.onChange} disabled={props.disabled}>
        <Pressable
          role="combobox"
          accessibilityLabel={props.accessibilityLabel}
          accessibilityState={{ expanded: open }}
          disabled={props.disabled}
          onPress={() => setOpen((was) => !was)}
          style={[styles.control, props.disabled === true && styles.controlDisabled]}
          testID={props.testID === undefined ? undefined : `${props.testID}-control`}
        >
          <Text style={styles.value}>{current?.label ?? ''}</Text>
          <Text style={styles.disclosure}>{open ? '▲' : '▼'}</Text>
        </Pressable>
      </PhoneMenu>

      {open && (
        <View
          role="listbox"
          accessibilityLabel={props.accessibilityLabel}
          style={[styles.list, props.dropUp === true ? styles.listUp : styles.listDown]}
          testID={props.testID === undefined ? undefined : `${props.testID}-list`}
        >
          {props.options.map((option, index) => {
            const selected = option.value === props.value;

            return (
              <Pressable
                key={option.value}
                role="option"
                accessibilityLabel={option.label}
                accessibilityState={{ selected }}
                testID={props.testID === undefined ? undefined : `${props.testID}-option-${option.value}`}
                onPress={() => {
                  props.onChange(option.value);
                  setOpen(false);
                }}
                style={[styles.option, index > 0 && styles.optionDivider, selected && styles.optionSelected]}
              >
                <Text style={styles.optionText}>{option.label}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}
