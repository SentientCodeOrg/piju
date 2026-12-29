/**
 * The accent chooser's own tiles: a wrapping row of pills, one per accent —
 * a round swatch in the accent's own `hex` and its name beside it. Replaces
 * the generic `Choice` radio-dot group `AppearanceView.tsx` used to draw for
 * this one field, because eight brand colours read as eight colours only at
 * tile size, not at `Choice`'s 14px dot.
 *
 * Ported from the deleted vanilla `.tasks-accent-swatch` pill —
 * `git show 8cb4aeb^:resources/views/app/account/partials/appearance-body.
 * blade.php:109-128` for the markup, `git show 8cb4aeb^:resources/css/
 * app.css` (the `.tasks-accent-swatch` rules around line 23492 in that
 * revision) for the sizing, the checked ring/tint and the "Default" word.
 *
 * ⚠️ TIER A, OVER `@piju/ui` ONLY — a `Pressable` pill holding a plain `View`
 * swatch and a `Text` name, inside a `role="radiogroup"` wrapper.
 *
 * ⚠️ A TILE IS `role="button"`, NOT `role="radio"` — SEE `Choice.tsx` FOR THE
 * SAME CHOICE AND WHY. react-native-web's `Pressable` answers Enter for any
 * role, but only answers Spacebar when the pressed element's own `role` is
 * `button` (or it is a real `<button>`) — `usePressEvents/PressResponder.js`'s
 * `isValidKeyPress`/`isButtonRole`. `@piju/ui`'s `Pressable` exposes no
 * `onKeyDown` a caller could add a second key path through (see its own
 * docblock), so the only lever this file has is the `role` it renders, and a
 * `role="radio"` tile left Space doing nothing — the one key the ARIA radio
 * pattern promises. `role="button"` costs the "radio" announcement (an AT
 * still hears `aria-checked` from `accessibilityState`, which is valid on a
 * button even if less expected there) and buys a working Space; `Choice.tsx`
 * makes the identical trade for the identical reason. Roving tabindex (one
 * tab stop for the whole group, arrows moving the selection) is NOT done
 * here — every tile is still its own stop, so tabbing past this field costs
 * one Tab per accent. Out of scope for this fix.
 *
 * ⚠️ NO CAPTION IS RENDERED HERE. The vanilla body had none either — its
 * `<h2 id="appearance-accent">` sits outside this block, same as
 * `AppearanceView`'s `SettingsGroup` draws `accentHeading`/`accentHint`
 * above where this component is mounted. `label` below names the
 * `radiogroup`'s accessible name; it is never drawn as a `<Text>`.
 *
 * ⚠️ THE "DEFAULT" WORD IS ALREADY INSIDE `option.label`.
 * `AppearanceSettingsController::show()` appends it server-side
 * (`$label .= ' · ' . __('app.appearance_accent_default')`) before this
 * component ever sees it — see AGENTS.md's read-mostly rule, which is why
 * there is no translator here. `isDefault` is kept on the option purely
 * because it is already part of the shape the container sends
 * (`AppearanceAccentOption` in `AppearanceView.tsx`); nothing here branches
 * on it.
 *
 * ⚠️ THE TINT HAS NO `color-mix`, AND `hex` IS NOT TRUSTED TO BE 6 DIGITS.
 * react-native-web draws plain CSS colours only, so the vanilla's
 * checked-state `color-mix(in srgb, var(--swatch-colour) 10%, var(--surface))`
 * becomes the swatch's own hex with a hex alpha suffix instead — `${hex}1a`
 * (`0x1a` / `0xff` ≈ 10% opacity) painted over the pill's `tokens.surface`
 * background by stacking rather than blended into it. `App\Support\Theme
 * ::ALLOWED` (`config/theme.php`) accepts more than `#rrggbb` for an accent —
 * `#rgb`, `rgb(...)`, `oklch(...)`, a bare keyword — so `tintFor()` below only
 * appends the alpha suffix to a value that is actually `#rrggbb` (expanding
 * `#rgb` first); anything else falls back to `tokens['accent-tint']`, the
 * generated palette's own 10%-ish tint for the *current* theme, rather than
 * emitting `rgb(1,2,3)1a` — invalid CSS a browser silently drops, leaving the
 * chosen tile with no tint and nothing failing to say so.
 *
 * ⚠️ THE CHOSEN TILE'S BORDER IS 2px WIDE, AND SO IS EVERY OTHER TILE'S. Only
 * the colour changes on selection (`tokens.line` unchosen, the option's own
 * hex chosen) — a border that *grows* on selection widens the pill by 2px
 * without a fixed tile width to absorb it, which can push the last tile in
 * `flexWrap: 'wrap'`'s row onto a new line as the reader clicks through the
 * eight. Committing to 2px for both states (rather than the vanilla's 1px,
 * which would need a second layer — an inner ring or a shadow — to read as
 * "chosen" at all) keeps the box identical before and after a press.
 *
 * ⚠️ HOVER IS BACK, NOW THAT `Pressable` CAN CARRY ONE. The note this used to
 * make here — that `@piju/ui`'s `Pressable` had no hover callback — stopped
 * being true once `packages/ui/primitives.tsx` grew the `{ hovered, pressed,
 * focused }` state-callback form; this file had simply never been revisited.
 * The vanilla's `.tasks-accent-swatch:hover { background: var(--hover) }`
 * (`git show 8cb4aeb^:resources/css/app.css`, deleted alongside the settings
 * modal) is restated below as `tokens.hover` on the tile — `checked` is
 * placed AFTER it in the style array so a chosen tile's own tint still wins
 * under the pointer, exactly as `.tasks-accent-swatch:has(input:checked)`
 * (declared after `:hover` in that same sheet) outranked hover there too.
 *
 * ⚠️ PRESSING THE ALREADY-CHOSEN TILE STILL CALLS `onChange`. Unlike
 * `Choice`, this follows `CalendarFeedsView`'s own `Swatches` — the nearer
 * relative, a colour picker rather than an abstract exclusive choice — which
 * never guards against re-sending the same value either.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '../../index';

import { useTokens, type Tokens } from '../../tokens';

export interface AccentSwatchOption {
  value: string;
  label: string;
  /** The light theme's own accent hex — every tile draws its OWN colour, never a shared fill. */
  hex: string;
  isDefault: boolean;
}

export interface AccentSwatchesProps {
  /** The `radiogroup`'s accessible name. Not rendered — see the file's own docblock. */
  label: string;
  value: string;
  options: AccentSwatchOption[];
  onChange: (value: string) => void;
  testID?: string;
}

const HEX6 = /^#[0-9a-fA-F]{6}$/;
const HEX3 = /^#[0-9a-fA-F]{3}$/;

/**
 * The chosen tile's tint — `${hex}1a` when `hex` really is `#rrggbb`
 * (expanding `#rgb` first), `tokens['accent-tint']` otherwise. See this
 * file's own docblock for why `hex` cannot be assumed to be six digits.
 */
export function tintFor(hex: string, tokens: Tokens): string {
  if (HEX6.test(hex)) return `${hex}1a`;

  if (HEX3.test(hex)) {
    const expanded = `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`;
    return `${expanded}1a`;
  }

  return tokens['accent-tint'];
}

export function AccentSwatches(props: AccentSwatchesProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 8,
    },
    tile: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingBlock: 8,
      paddingInlineStart: 8,
      paddingInlineEnd: 14,
      borderRadius: 999,
      borderWidth: 2,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    tileHovered: {
      backgroundColor: tokens.hover,
    },
    swatch: {
      width: 22,
      height: 22,
      borderRadius: 11,
      flexShrink: 0,
    },
    name: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
  });

  return (
    <View role="radiogroup" accessibilityLabel={props.label} style={styles.row} testID={props.testID}>
      {props.options.map((option) => {
        const checked = option.value === props.value;

        return (
          <Pressable
            key={option.value}
            role="button"
            accessibilityLabel={option.label}
            accessibilityState={{ checked }}
            onPress={() => props.onChange(option.value)}
            testID={props.testID === undefined ? undefined : `${props.testID}-${option.value}`}
            style={({ hovered }) => [
              styles.tile,
              hovered && styles.tileHovered,
              checked && { borderColor: option.hex, backgroundColor: tintFor(option.hex, tokens) },
            ]}
          >
            <View style={[styles.swatch, { backgroundColor: option.hex }]} />
            <Text style={styles.name}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
