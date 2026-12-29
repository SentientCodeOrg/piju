/**
 * A radio group: a small caption above a row of choices, each a filled dot
 * beside its label. Stands in for the Blade `<input type="radio">` rows —
 * `.tasks-mail-source`'s transport picker (IMAP or Resend) is the first
 * caller, and any other exclusive choice among two or three short labels
 * reaches for this rather than growing its own markup.
 *
 * ⚠️ TIER A. There is no native `<input type="radio">` for a Pressable to
 * wrap, so the dot is drawn — a bordered circle that fills with `accent` and
 * gets an `on-accent` centre when checked — the same way `TrashRow`'s own
 * tick draws a checkbox no host element provides.
 *
 * ⚠️ EACH OPTION IS `role="button"`, NOT `role="radio"`. react-native-web's
 * `Pressable` answers Enter for any role, but only answers Spacebar when the
 * pressed element's own `role` is `button` (or it is a real `<button>`) —
 * `usePressEvents/PressResponder.js`'s `isValidKeyPress`/`isButtonRole`.
 * `@piju/ui`'s `Pressable` exposes no `onKeyDown` a caller could add a
 * second key path through, so the only lever this file has is the `role` it
 * renders: a `role="radio"` option left Space doing nothing — the one key
 * the ARIA radio pattern promises. `role="button"` costs the "radio"
 * announcement (an AT still hears `aria-checked` from `accessibilityState`,
 * which is valid on a button even if less expected there) and buys a
 * working Space. `resources/js/ui/settings/AccentSwatches.tsx` makes the
 * identical trade for the identical reason. Roving tabindex (one tab stop
 * for the whole group, arrows moving the selection) is NOT done here — every
 * option is still its own stop. Out of scope for this fix.
 *
 * ⚠️ `accessibilityState={{ checked }}` IS THE MARKUP. `@piju/ui`'s
 * `Pressable` turns the state into `aria-checked` itself (see its own
 * docblock on why that translation cannot be skipped); a caller that needs
 * `role="radiogroup"` on the wrapper gets it here, if and only if
 * `ViewProps` already carries `role` — this file does not widen that prop
 * simply because a radio group wants it.
 *
 * ⚠️ PRESSING THE ALREADY-CHECKED OPTION CALLS NOTHING. `onChange` fires
 * only when the pressed value differs from `props.value`, exactly as a real
 * `<input type="radio">` group never fires a `change` event for a click that
 * did not change which one is checked — a caller wiring this straight to a
 * `PATCH` does not have to also guard against re-sending the same value.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '../../index';

import { useTokens } from '../../tokens';

export interface ChoiceOption {
  value: string;
  label: string;
}

export interface ChoiceProps {
  label: string;
  value: string;
  options: ChoiceOption[];
  onChange: (value: string) => void;
  hint?: string;
  testID?: string;
}

export function Choice(props: ChoiceProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    field: {
      gap: 6,
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      fontWeight: 600,
      color: tokens.muted,
    },
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 14,
    },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    dot: {
      width: 14,
      height: 14,
      borderRadius: 7,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      alignItems: 'center',
      justifyContent: 'center',
    },
    dotChecked: {
      backgroundColor: tokens.accent,
      borderColor: tokens.accent,
    },
    dotInner: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: tokens['on-accent'],
    },
    optionText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    hint: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
    },
  });

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{props.label}</Text>

      <View role="radiogroup" style={styles.row} testID={props.testID}>
        {props.options.map((option) => {
          const checked = option.value === props.value;

          // ⚠️ NO HOVER STYLE HERE. This option's own class,
          // `.tasks-mail-source` (`MailboxView.tsx`'s screen, this
          // component's first caller), carries no CSS at all in this
          // repository — a bare, unstyled native radio row in Blade, so
          // there is no rule to restate.
          return (
            <Pressable
              key={option.value}
              role="button"
              accessibilityLabel={option.label}
              accessibilityState={{ checked }}
              testID={props.testID === undefined ? undefined : `${props.testID}-${option.value}`}
              onPress={() => {
                if (!checked) props.onChange(option.value);
              }}
              style={styles.option}
            >
              <View style={[styles.dot, checked && styles.dotChecked]}>{checked && <View style={styles.dotInner} />}</View>
              <Text style={styles.optionText}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {props.hint !== undefined && <Text style={styles.hint}>{props.hint}</Text>}
    </View>
  );
}
