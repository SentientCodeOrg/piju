/**
 * A bordered, rectangular text field that draws its own focus ring.
 *
 * ⚠️ IT IS A WRAPPER AND NOT A HOOK BECAUSE THE STATE IS THE WHOLE POINT.
 * `@piju/ui`'s `TextInput` gained `onFocus`/`onBlur` so a field could draw a
 * ring (`resources/js/ui/system/Field.tsx` was the first to), but every caller
 * reaching for them has to hold a `useState` of its own, add a second style
 * entry, and remember `outlineStyle: 'none'` in the first — three things to
 * get right, in a file whose subject is something else entirely, and most of
 * this product's bordered fields simply never did. They therefore drew the
 * platform's fallback instead: *"the browser's own dotted ring, a rectangle
 * round the whole field"* (`TaskDetailView.tsx`'s own words), where the Blade
 * page each one replaced drew `border-color: var(--accent)`. Swapping
 * `TextInput` for `FieldInput` at a call site is the entire change.
 *
 * ⚠️ EVERY OTHER PROP IS `TextInputProps`, UNTOUCHED AND FORWARDED. This adds
 * exactly one name (`ringTone`) and intercepts exactly three (`style`,
 * `onFocus`, `onBlur`) — both handlers are still called, after the ring's own
 * state is set, so a caller that already had something to do on blur (a
 * commit, a save) keeps it.
 *
 * ⚠️ NO `ref`. Forwarding one means naming the handle's type, and the only
 * name for it on the web is a DOM name, which `TierAStaysPortableTest` refuses
 * in `resources/js/ui/` (see `SettingsRail.tsx`'s `ClearableInput` for the
 * long version). A field that needs its ref reaches for `TextInput` directly
 * and pairs it with `fieldFocus` by hand, exactly as `SettingsRail` does.
 *
 * ⚠️ A FIELD NOBODY MAY TYPE IN DRAWS NO RING. `editable={false}` reaches
 * react-native-web as `readOnly`, which — deliberately, see `TextInputProps.
 * editable` — stays focusable and copyable; an accent ring round it would
 * promise an edit that cannot happen, so the ring is skipped and the field
 * keeps whatever border its own style gives it.
 *
 * ⚠️ TIER A. No DOM, no `var(--token)`, nothing imported from `resources/js/web/`.
 */

import React from 'react';
import { TextInput, type StyleProp, type TextInputProps } from '../index';

import { fieldFocus } from '../focusRing';
import { useTokens } from '../tokens';

export interface FieldInputProps extends TextInputProps {
  /**
   * Which colour the ring takes. `'brick'` for a field already showing an
   * error — a red box with a violet ring says two things at once. Default
   * `'accent'`.
   */
  ringTone?: 'accent' | 'brick';
}

export function FieldInput({ style, ringTone, onFocus, onBlur, ...rest }: FieldInputProps): React.ReactElement {
  const tokens = useTokens();
  const [focused, setFocused] = React.useState(false);
  const ring = fieldFocus(tokens, ringTone ?? 'accent');
  const wearsRing = focused && rest.editable !== false;

  // ⚠️ `ring.on` LAST, AFTER THE CALLER'S OWN ARRAY. A caller drawing a
  // conditional border of its own (an error state, a disabled state) still
  // hands one flat `style` prop; the ring is added on top of whatever that
  // resolves to, which is the same precedence `Field.tsx` settled on when it
  // put `inputFocused` after `inputError`.
  const styles: StyleProp = [style, ring.off, wearsRing && ring.on];

  return (
    <TextInput
      {...rest}
      onFocus={() => {
        setFocused(true);
        onFocus?.();
      }}
      onBlur={() => {
        setFocused(false);
        onBlur?.();
      }}
      style={styles}
    />
  );
}
