/**
 * The focus ring a bordered, rectangular text field draws for itself.
 *
 * ⚠️ IT EXISTS BECAUSE THE PLATFORM'S OWN RING IS WRONG HERE, AND THE PRODUCT
 * HAD ALREADY SAID SO TWICE BEFORE THIS FILE. `resources/js/ui/system/
 * Field.tsx` drew this exact pair inline — *"The default outline is a platform
 * colour on a card whose every other border comes from the theme, it is drawn
 * tight against a rounded box that is not the shape it assumes, and on a native
 * surface there is no outline at all"* — and `TaskDetailView.tsx`'s subtask row
 * names the same fallback by what a reader actually sees: *"the browser's own
 * dotted ring: a rectangle round the whole field."* Every other bordered field
 * in the React screens had simply never been told, so each one drew that dotted
 * rectangle on focus while the Blade page it replaced drew `border-color:
 * var(--accent)` (`uikit-theme.css:47-53`, the rule every `.uk-input` follows).
 * This is that rule, portable.
 *
 * ⚠️ `off` GOES IN THE FIELD'S OWN BASE STYLE, NOT BESIDE `on`. Turning the
 * platform ring off is unconditional — a field that only says `outlineStyle:
 * 'none'` while focused has already been painted over by the time the style
 * lands. `outlineStyle`, never the `outline` shorthand, which `@piju/ui`'s
 * style guard refuses outright (`packages/ui/style.ts`: *"use borderColor, or
 * leave focus to the platform"*); a native surface ignores the property.
 *
 * ⚠️ THE RING IS A SHADOW, NOT A SECOND BORDER OR A WIDER ONE. `borderWidth`
 * 1 → 2 on focus repaints the box at the same size (`box-sizing: border-box`
 * everywhere here) but moves the text inside it by a pixel, on every field the
 * caret enters. `Field.tsx` settled that already and this keeps its geometry.
 *
 * ⚠️ AND THE SHADOW COLOUR IS A `*-tint` TOKEN WITH NO `shadowOpacity`. A
 * `var(--…)` colour handed to react-native-web's shadow shorthand drops the
 * opacity it is paired with and paints the glow at full strength; the tint
 * tokens are already the faded colour, so the halo is drawn by naming one
 * rather than by fading `accent`.
 *
 * Callers hold their own `focused` state — `@piju/ui`'s `TextInput` has
 * `onFocus`/`onBlur` for exactly this — and spread `off` into the field's base
 * style, then add `on` while focused:
 *
 * ```ts
 * const [focused, setFocused] = React.useState(false);
 * const ring = fieldFocus(tokens);
 * const styles = StyleSheet.create({
 *   field: { …, borderWidth: 1, borderColor: tokens.line, ...ring.off },
 *   fieldFocused: ring.on,
 * });
 * // <TextInput onFocus={…} onBlur={…} style={[styles.field, focused && styles.fieldFocused]} />
 * ```
 *
 * ⚠️ TIER A. No DOM, no `var(--token)`, nothing imported from `resources/js/web/`.
 */

import type { Tokens } from './tokens';

export interface FieldFocusStyles {
  /** Spread into the field's own base style: the platform ring off, for good. */
  off: { outlineStyle: 'none' };
  /** Added while the field has focus: the accent border, and a tint halo behind it. */
  on: {
    borderColor: string;
    shadowColor: string;
    shadowOffset: { width: number; height: number };
    shadowRadius: number;
  };
}

/**
 * The ring in the palette in force.
 *
 * @param tokens the palette, from `useTokens()`.
 * @param tone which colour the ring takes — `accent` normally, `brick` while
 *   the field is showing an error, because a red box with a violet ring says
 *   two things at once (`Field.tsx`'s own ruling).
 */
export function fieldFocus(tokens: Tokens, tone: 'accent' | 'brick' = 'accent'): FieldFocusStyles {
  return {
    off: { outlineStyle: 'none' },
    on: {
      borderColor: tokens[tone],
      shadowColor: tokens[tone === 'accent' ? 'accent-tint' : 'brick-tint'],
      shadowOffset: { width: 0, height: 0 },
      shadowRadius: 5,
    },
  };
}
