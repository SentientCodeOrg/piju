/**
 * A password field: `Field`'s look, with a reveal toggle beside the input.
 *
 * ⚠️ THIS IS THE ONLY PASSWORD-REVEAL CONTROL IN THE PRODUCT. `ui/settings/
 * SecretLine` reveals a stored value that never changes under the reader's
 * own typing; this is a live `TextInput`, and the toggle only flips whether
 * the browser masks what is already there — `secureTextEntry` on
 * react-native-web renders `type="password"` for `true` and `type="text"`
 * for `false`.
 *
 * ⚠️ NOT BUILT ON `ui/system/Field`, EVEN THOUGH IT LOOKS LIKE IT. `Field`
 * has no slot inside its input for a second control, and putting a `Button`
 * next to a whole `Field` (`SecretLine`'s shape) would put the toggle beside
 * the LABEL too, not the input. This repeats `Field`'s layout with the
 * toggle laid over the input's own trailing edge instead.
 *
 * ⚠️ THE TOGGLE IS INSIDE THE BOX, NOT A SECOND BOX BESIDE IT. It used to be
 * a bordered control in a row with the input, which made the password field
 * visibly narrower than the email field stacked above it and drew two
 * competing boxes on one line. Absolutely positioned over the input's
 * trailing edge, the field keeps `Field`'s exact geometry — same width, same
 * border, and the browser's focus ring still outlines the whole box, because
 * the `TextInput` is still the element that owns the border and the focus.
 *
 * ⚠️ WHICH IS WHY THE INPUT CARRIES `paddingInlineEnd` LARGER THAN ITS OWN
 * PADDING: it reserves the strip the toggle sits over, so a revealed password
 * scrolls to the edge of the words rather than under them. The reserve is
 * sized for the longest label the product ships — Italian `Nascondi` — and
 * `toggle.maxWidth` holds the control to that same strip, so a longer word in
 * a future locale is clipped rather than allowed to sit over the value. The
 * two numbers move together or not at all.
 *
 * ⚠️ IT DRAWS `Field`'s `'lg'` GEOMETRY UNCONDITIONALLY, AND HAS NO `size`
 * PROP TO SAY SO. Every caller is a guest screen, every guest screen passes
 * `size="lg"` to the `Field`s beside this one, and a password box a pixel
 * shorter than the email box above it is exactly the mismatch the toggle's
 * own note is about. The numbers here and `Field`'s `large` branch move
 * together — `paddingBlock: 11`, `borderRadius: 10`, 14px text.
 *
 * ⚠️ `action` IS A NODE AND SITS IN THE LABEL'S ROW — "Forgotten your
 * password?" beside the word "Password", where somebody who cannot remember
 * it is already looking. It is a node for the reason every link on this host
 * is one: `@piju/ui`'s `Pressable` has no `href` and react-native-web
 * forwards none of `href`/`rel`, so a real link has no Tier A form at all and
 * the container hands one down finished (`SignInView`'s own docblock, and the
 * Phase 7 plan's §3.6).
 *
 * ⚠️ THE FOCUS RING IS `Field`'s, FOR `Field`'s REASONS — a shadow rather
 * than a fatter border, so focus moves no text; `accent`, or `brick` while
 * the field is showing an error.
 *
 * ⚠️ THE TOGGLE'S OWN WORDS ARE PROPS, LIKE EVERYTHING ELSE ON THIS HOST.
 * `revealLabel`/`hideLabel` swap as the state flips rather than the control
 * showing an icon, because there is no icon font loaded on this host — see
 * `auth/partials/social-ways.blade.php`'s own note on the identical
 * constraint for the social buttons. The state is legible without one: the
 * word is `muted` while the value is masked and `accent-deep` while it is
 * shown, so the control reads as on rather than merely relabelled.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

/**
 * The strip at the input's trailing edge the toggle sits over, and the padding
 * the input holds clear for it. One number, read twice — see the docblock.
 */
const RESERVE = 78;

export interface PasswordFieldProps {
  label: string;
  /** A finished link drawn at the end of the label's row — "Forgotten your password?". */
  action?: React.ReactNode;
  defaultValue?: string;
  placeholder?: string;
  autoComplete?: string;
  autoFocus?: boolean;
  hint?: string;
  error?: string;
  /** The toggle's own label while the value is masked — "Show", translated. */
  revealLabel: string;
  /** The toggle's own label while the value is shown — "Hide", translated. */
  hideLabel: string;
  onChangeText: (next: string) => void;
  onSubmitEditing?: () => void;
  accessibilityLabel?: string;
  testID?: string;
}

export function PasswordField(props: PasswordFieldProps): React.ReactElement {
  const tokens = useTokens();
  const [revealed, setRevealed] = useState(false);
  const [focused, setFocused] = useState(false);
  const hasError = props.error !== undefined;

  const styles = StyleSheet.create({
    field: {
      gap: 6,
    },
    labelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      fontWeight: 600,
      color: tokens.muted,
    },
    row: {
      justifyContent: 'center',
    },
    input: {
      fontFamily: tokens['font-sans'],
      paddingBlock: 11,
      paddingInline: 12,
      paddingInlineEnd: RESERVE,
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      color: tokens.ink,
      fontSize: 14,
      // ⚠️ SEE `ui/system/Field`: the platform's own outline is off because
      // the ring below replaces it.
      outlineStyle: 'none',
    },
    inputError: {
      borderColor: tokens.brick,
    },
    inputFocused: {
      borderColor: tokens.accent,
      shadowColor: tokens['accent-tint'],
      shadowOffset: { width: 0, height: 0 },
      shadowRadius: 5,
    },
    inputFocusedError: {
      borderColor: tokens.brick,
      shadowColor: tokens['brick-tint'],
    },
    // ⚠️ NO HOVER STYLE FOR THIS BUTTON. There is no reveal toggle at all in
    // any of the Blade forms this file replaces (`login`/`register`/
    // `reset-password.blade.php` each drew a bare `<input type="password">`)
    // — a React-only control with no Blade twin to restate a hover from.
    toggle: {
      position: 'absolute',
      insetInlineEnd: 1,
      alignItems: 'center',
      justifyContent: 'center',
      maxWidth: RESERVE,
      paddingBlock: 11,
      paddingInline: 10,
      borderRadius: 10,
      backgroundColor: 'transparent',
    },
    toggleText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      fontWeight: 600,
      letterSpacing: 0.3,
      color: tokens.muted,
    },
    toggleTextOn: {
      color: tokens['accent-deep'],
    },
    hint: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
    },
    error: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens['brick-ink'],
    },
  });

  return (
    <View style={styles.field}>
      <View style={styles.labelRow}>
        <Text style={styles.label}>{props.label}</Text>
        {props.action}
      </View>

      <View style={styles.row}>
        <TextInput
          defaultValue={props.defaultValue}
          placeholder={props.placeholder}
          // ⚠️ `--faint`, NOT THE BROWSER'S DEFAULT derived from `color`
          // above — see `ui/system/Field.tsx`'s identical note; Blade says
          // `--faint` on every field it draws (`app-drawer.css:3160` and its
          // two neighbours).
          placeholderTextColor={tokens.faint}
          autoFocus={props.autoFocus}
          autoComplete={props.autoComplete}
          secureTextEntry={!revealed}
          onChangeText={props.onChangeText}
          onSubmitEditing={props.onSubmitEditing}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          accessibilityLabel={props.accessibilityLabel ?? props.label}
          testID={props.testID}
          style={[
            styles.input,
            hasError && styles.inputError,
            focused && styles.inputFocused,
            focused && hasError && styles.inputFocusedError,
          ]}
        />

        <Pressable
          onPress={() => setRevealed((was) => !was)}
          accessibilityLabel={revealed ? props.hideLabel : props.revealLabel}
          style={styles.toggle}
          testID={props.testID === undefined ? undefined : `${props.testID}-reveal`}
        >
          <Text style={[styles.toggleText, revealed && styles.toggleTextOn]}>
            {revealed ? props.hideLabel : props.revealLabel}
          </Text>
        </Pressable>
      </View>

      {props.hint !== undefined && <Text style={styles.hint}>{props.hint}</Text>}

      {hasError && (
        <Text style={styles.error} testID={props.testID === undefined ? undefined : `${props.testID}-error`}>
          {props.error}
        </Text>
      )}
    </View>
  );
}
