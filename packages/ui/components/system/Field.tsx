/**
 * A labelled text field: a small caption above a hairline-bordered box.
 *
 * ⚠️ TIER A, UNCONTROLLED, LIKE EVERY OTHER `TextInput` IN THIS PRODUCT — read
 * through `onChangeText`, never through a `value` prop. See `@piju/ui`'s own
 * `TextInput` docblock.
 *
 * ⚠️ `multiline` LEANS ON THE PROP THIS SAME CHANGE ADDED TO `@piju/ui`
 * (`packages/ui/primitives.tsx`) — react-native-web renders a `<textarea>`
 * for it, which is the whole reason this component did not have to draw its
 * own. `secure`, `inputMode` and `autoComplete` are the same change's other
 * three passthroughs — `secure` renders as `secureTextEntry` on the
 * `TextInput` because a Blade `type="password"` field has no equivalent
 * attribute name in React Native, and this component's own prop stays
 * spelled the way a caller reads it.
 *
 * ⚠️ `hint` AND `error` ARE TWO DIFFERENT LINES, AND BOTH CAN SHOW AT ONCE.
 * `hint` is `.tasks-settings-hint` under a field — help that is true
 * whether or not anything is wrong. `error` is what a submit rejected, drawn
 * after the hint rather than instead of it, in `brick-ink` so it reads as a
 * problem rather than more help; the box's own border turns `brick` at the
 * same time so the two can be read from a glance without the words.
 *
 * ⚠️ `autoFocus`, ADDED FOR THE SIGN-IN HOST (Phase 7). `TextInput` already
 * carries the prop straight through to react-native-web; this file only had
 * to widen its own allow-list to let it pass — the sign-in screen's email
 * field autofocuses today, in the Blade version this ports.
 *
 * ⚠️ `size` IS TWO GEOMETRIES FOR ONE COMPONENT, AND THE DEFAULT IS THE OLD
 * ONE. `'md'` is what every settings panel and `/system` page has always
 * drawn — 8px of padding around 13px text. `'lg'` is the guest host, where a
 * card holds two or three fields and a 44px button, and a 33px-tall input
 * under that button read as an afterthought. Nothing but the auth screens
 * passes it, on purpose: growing every field in the product is a decision
 * about the product, not about this file.
 *
 * ⚠️ THE FOCUS RING IS DRAWN HERE RATHER THAN LEFT TO THE BROWSER, and that
 * is what `onFocus`/`onBlur` on `@piju/ui`'s `TextInput` were added for. The
 * default outline is a platform colour on a card whose every other border
 * comes from the theme, it is drawn tight against a rounded box that is not
 * the shape it assumes, and on a native surface there is no outline at all.
 * The ring is `accent` — `brick` while the field is showing an error, because
 * a red box with a violet ring says two things at once — and it is a shadow
 * rather than a border so that taking focus moves no text by a pixel.
 *
 * ⚠️ AND `spellCheck`, FOR A FIELD WHOSE CONTENT IS NOT LANGUAGE.
 * react-native-web emits `spellcheck="true"` unless told otherwise, so a
 * recovery code, a token or an API key is drawn with red squiggles under it
 * and offered corrections a reader can accept by accident. The Blade input
 * this ports carried `spellcheck="false"`; `@piju/ui`'s `TextInput` gained
 * the prop for it (and defaults `autoCorrect` from the same value).
 */

import React from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from '../../index';

import { fieldFocus } from '../../focusRing';
import { useTokens } from '../../tokens';

/** How much room a field takes: the product's own, or the guest host's. */
export type FieldSize = 'md' | 'lg';

export interface FieldProps {
  label: string;
  defaultValue?: string;
  placeholder?: string;
  maxLength?: number;
  multiline?: boolean;
  secure?: boolean;
  inputMode?: TextInputProps['inputMode'];
  type?: TextInputProps['type'];
  min?: number;
  max?: number;
  autoComplete?: string;
  /** `'none'` for a field holding an identifier rather than a sentence — see `@piju/ui`'s own prop. */
  autoCapitalize?: TextInputProps['autoCapitalize'];
  autoFocus?: boolean;
  /** `false` for a field holding something that is not a word — a recovery code, a token. */
  spellCheck?: boolean;
  /** `'lg'` on the guest host, where a field stands next to a 44px button. Defaults to `'md'`. */
  size?: FieldSize;
  hint?: string;
  error?: string;
  onChangeText: (next: string) => void;
  onSubmitEditing?: () => void;
  accessibilityLabel?: string;
  testID?: string;
}

export function Field(props: FieldProps): React.ReactElement {
  const tokens = useTokens();
  const [focused, setFocused] = React.useState(false);
  const hasError = props.error !== undefined;
  const large = props.size === 'lg';
  const ring = fieldFocus(tokens, hasError ? 'brick' : 'accent');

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
    input: {
      fontFamily: tokens['font-sans'],
      paddingBlock: large ? 11 : 8,
      paddingInline: 12,
      borderRadius: large ? 10 : 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      color: tokens.ink,
      fontSize: large ? 14 : 13,
      ...ring.off,
    },
    inputError: {
      borderColor: tokens.brick,
    },
    multiline: {
      minHeight: 84,
      textAlignVertical: 'top',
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
      <Text style={styles.label}>{props.label}</Text>

      <TextInput
        defaultValue={props.defaultValue}
        placeholder={props.placeholder}
        // ⚠️ `--faint`, NOT THE BROWSER'S DEFAULT — the default is derived
        // from `color` (`--ink` above), which draws the invitation as dark as
        // a typed-in value. Blade says `--faint` on every field it draws
        // (`app-drawer.css:3160` and its two neighbours).
        placeholderTextColor={tokens.faint}
        maxLength={props.maxLength}
        multiline={props.multiline}
        numberOfLines={props.multiline === true ? 4 : undefined}
        secureTextEntry={props.secure}
        inputMode={props.inputMode}
        type={props.type}
        min={props.min}
        max={props.max}
        autoComplete={props.autoComplete}
        autoCapitalize={props.autoCapitalize}
        autoFocus={props.autoFocus}
        spellCheck={props.spellCheck}
        onChangeText={props.onChangeText}
        onSubmitEditing={props.onSubmitEditing}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        accessibilityLabel={props.accessibilityLabel ?? props.label}
        testID={props.testID}
        style={[
          styles.input,
          props.multiline === true && styles.multiline,
          hasError && styles.inputError,
          focused && ring.on,
        ]}
      />

      {props.hint !== undefined && <Text style={styles.hint}>{props.hint}</Text>}

      {hasError && (
        <Text style={styles.error} testID={props.testID === undefined ? undefined : `${props.testID}-error`}>
          {props.error}
        </Text>
      )}
    </View>
  );
}
