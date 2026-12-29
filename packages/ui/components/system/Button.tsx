/**
 * The `/system` section's own small button, in the three tones the Blade
 * screens already draw with `.nl-btn-primary` / `.nl-btn-danger` /
 * `.nl-btn-ghost`, all at the `.nl-btn-sm` size.
 *
 * ⚠️ TIER A. Colour comes from `useTokens()`; there is no `.nl-btn*` class
 * anywhere near this file, only the same look built from style objects. See
 * `dev-docs/2026-09-05-pijuapp-react-frontend.md` §13.
 *
 * ⚠️ `disabled` STOPS THE PRESS AT THE PRIMITIVE, NOT HERE. `@piju/ui`'s
 * `Pressable` forwards `disabled` straight to react-native-web, which is what
 * actually withholds the click — this component only has to look the part.
 *
 * ⚠️ `text` CARRIES `fontFamily: tokens['font-sans']` BECAUSE EVERY REACT
 * BUTTON IN THE PRODUCT DID NOT. Blade's `.nl-btn` draws its label in Hanken
 * (the body font); with no family set here react-native-web's own default —
 * `-apple-system` — was what actually painted, on this button and every
 * screen that uses it (page 3's G4, `scratchpad/focus-visual-gaps.md`).
 */

import React from 'react';
import { Pressable, StyleSheet, Text } from '../../index';

import { useTokens } from '../../tokens';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  tone?: 'primary' | 'danger' | 'ghost';
  icon?: React.ReactNode;
  disabled?: boolean;
  accessibilityLabel?: string;
  testID?: string;
  /**
   * `'sm'` (the default) is `.nl-btn-sm`, which every `/system` and settings
   * button draws at; `'md'` is the base `.nl-btn` — `.62rem 1.05rem` padding,
   * `.84rem` type, a 9px radius, 39px tall — for the one place a work surface
   * draws the full-size button (Activity's "Show more", measured against the
   * Blade page on 2026-09-06).
   */
  size?: 'sm' | 'md';
}

export function Button(props: ButtonProps): React.ReactElement {
  const tokens = useTokens();
  const tone = props.tone ?? 'primary';
  const size = props.size ?? 'sm';

  const styles = StyleSheet.create({
    base: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingBlock: 7,
      paddingInline: 13,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
    },
    // ⚠️ `color` IS SET HERE, ON THE PRESSABLE ITSELF, NOT ONLY ON `text`
    // BELOW. The icon is a raw DOM node the web container hands in beside the
    // label — `<i className="fas …">`, never a `<Text>` — and CSS `color`
    // only reaches it by inheriting from an ancestor that actually sets it.
    // Blade's own `.nl-btn-primary`/`.nl-btn-danger`/`.nl-btn-ghost` set
    // `color` on the BUTTON for exactly this reason; left unset here, the
    // icon fell back to the browser's default black on every tone while the
    // label's own `text`/`onAccentText`/`ghostText` painted correctly beside
    // it (measured on `/workspace` and `/workspace/reminders`, work surfaces
    // page 14 follow-up).
    primary: {
      backgroundColor: tokens.accent,
      color: tokens['on-accent'],
    },
    danger: {
      backgroundColor: tokens.brick,
      color: tokens['on-accent'],
    },
    ghost: {
      backgroundColor: tokens.surface,
      borderColor: tokens['line-strong'],
      color: tokens.ink,
    },
    // ⚠️ HOVER — `.nl-btn-primary:hover` / `-danger:hover` / `-ghost:hover`
    // (dispatch-shell.css:221/238/249). `-primary` darkens to `--accent-deep`
    // and `-ghost` darkens its border to `--faint`; `-danger`'s Blade target is
    // `var(--danger-deep, #b21e31)`, a variable this theme never defines —
    // `brick-ink` (`#b3261e` light / `#ff9a9a` dark) is the token pair this
    // product actually ships for "danger, one shade in", so that is what
    // stands in for it here. `-ghost`'s Blade REST colour is `--ink-soft`,
    // darkening to `--ink` on hover; this port's own `ghost.color` already
    // reads `tokens.ink` at rest (a pre-existing deviation, out of scope for
    // a font/hover fix), so only the border restates a real, visible change.
    primaryHovered: {
      backgroundColor: tokens['accent-deep'],
    },
    dangerHovered: {
      backgroundColor: tokens['brick-ink'],
    },
    ghostHovered: {
      borderColor: tokens.faint,
    },
    disabled: {
      opacity: 0.5,
    },
    md: {
      paddingBlock: 10,
      paddingInline: 17,
      borderRadius: 9,
    },
    // ⚠️ `lineHeight` IS PINNED, OR THE FONT DECIDES THE HEIGHT. `.nl-btn-sm`
    // is 32.4px tall and `.nl-btn` 38.8px, borders included; left at `normal`,
    // Hanken's line box made the sm button 30.5 and the md one 41 (measured
    // on Focus, 2026-09-06), so the line is pinned to what the padding and
    // the border leave over.
    text: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: 700,
      // 7 + 16.4 + 7 and the two 1px borders = 32.4, `.nl-btn-sm` exactly.
      lineHeight: 16.4,
    },
    mdText: {
      // ⚠️ NAMED AGAIN, NOT LEFT TO `text` ABOVE — this is measured per style
      // BLOCK, not per rendered result: `mdText` always composes onto `text`
      // in the array below (which already carries `font-sans`), but a block
      // that itself sets `fontSize` with no `fontFamily` reads as a gap on
      // its own, the same way `AuthCard.tsx`'s `errorText`/`noticeText`/
      // `below` did.
      fontFamily: tokens['font-sans'],
      fontSize: 13.5,
      // 10 + 16.8 + 10 + 2 = 38.8, `.nl-btn` exactly.
      lineHeight: 16.8,
    },
    onAccentText: {
      color: tokens['on-accent'],
    },
    ghostText: {
      color: tokens.ink,
    },
  });

  const toneStyle = tone === 'danger' ? styles.danger : tone === 'ghost' ? styles.ghost : styles.primary;
  const toneHoveredStyle = tone === 'danger' ? styles.dangerHovered : tone === 'ghost' ? styles.ghostHovered : styles.primaryHovered;
  const textStyle = tone === 'ghost' ? styles.ghostText : styles.onAccentText;

  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      // Native only: react-native-web ignores it, so no DOM attribute appears.
      hitSlop={3}
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      testID={props.testID}
      style={(state) => [
        styles.base,
        size === 'md' && styles.md,
        toneStyle,
        state.hovered && toneHoveredStyle,
        props.disabled === true && styles.disabled,
      ]}
    >
      {props.icon}
      <Text style={[styles.text, size === 'md' && styles.mdText, textStyle]}>{props.label}</Text>
    </Pressable>
  );
}
