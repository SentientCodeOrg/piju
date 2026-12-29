/**
 * A row with a checkbox and a label — `remember`, `trust_device`.
 *
 * ⚠️ NOT `ui/settings/Toggle`, WHICH IS A `Switch`. A switch acts the moment
 * it is pressed; a checkbox's value travels with the form it sits in and
 * does nothing on its own until that form submits. The two-factor challenge
 * page carries one inside each of its two forms (plan §4), and each means
 * something different to the request it rides with — a `Switch` there would
 * fire before the reader ever meant to submit anything.
 *
 * ⚠️ `@piju/ui` HAS NO CHECKBOX PRIMITIVE, ONLY `Switch`. The box below is
 * drawn from `View` and `Text`, the same way every other Tier A component
 * draws what react-native-web has no primitive for — `ui/settings/SecretLine`
 * draws its own value box the same way.
 *
 * ⚠️ ONE `Pressable` FOR THE WHOLE ROW, UNLIKE `Toggle`'S TWO. `Toggle` splits
 * the label from the `Switch` because a `Pressable` wrapping a native
 * `Switch` risks firing both the wrapper's `onPress` and the switch's own
 * `change` for one touch. A checkbox drawn as a plain `View` has no native
 * interaction of its own, so one `Pressable` around the box and the label —
 * the same relationship a `<label>` wrapping a real `<input type="checkbox">`
 * has — is what a single tap should do here.
 *
 * ⚠️ AND THEREFORE `role="checkbox"` WITH `accessibilityState`, WHICH A
 * DRAWN BOX CANNOT DO WITHOUT. `@piju/ui`'s `Pressable` defaults `role` to
 * `'button'` and maps only `accessibilityState.checked` to `aria-checked`
 * (`packages/ui/primitives.tsx`, whose own docblock records this exact bug
 * being found once already on the Trash tick). Leave them out and the tick is
 * a `<Text>✓</Text>` a screen reader reads as CONTENT, not state: "Keep me
 * signed in, button", pressed, and nothing announced changes — on a control
 * that on `/two-factor-challenge` decides whether this laptop stops asking
 * for a second factor for thirty days. `ui/TrashRow`, `ui/system/Choice` and
 * `ui/settings/AccentSwatches` all say it the same way.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface CheckRowProps {
  label: string;
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  testID?: string;
}

export function CheckRow(props: CheckRowProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    box: {
      width: 18,
      height: 18,
      borderRadius: 4,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      alignItems: 'center',
      justifyContent: 'center',
    },
    boxChecked: {
      backgroundColor: tokens.accent,
      borderColor: tokens.accent,
    },
    mark: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      fontWeight: 700,
      lineHeight: 14,
      color: tokens['on-accent'],
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    disabled: {
      opacity: 0.5,
    },
  });

  const toggle = (): void => {
    if (props.disabled !== true) props.onChange(!props.value);
  };

  return (
    <Pressable
      onPress={toggle}
      role="checkbox"
      accessibilityState={{ checked: props.value }}
      disabled={props.disabled}
      accessibilityLabel={props.label}
      style={[styles.row, props.disabled === true && styles.disabled]}
      testID={props.testID}
    >
      <View style={[styles.box, props.value && styles.boxChecked]} testID={props.testID === undefined ? undefined : `${props.testID}-box`}>
        {props.value && <Text style={styles.mark}>{'✓'}</Text>}
      </View>

      <Text style={styles.label}>{props.label}</Text>
    </Pressable>
  );
}
