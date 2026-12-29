/**
 * One colour dot and the shared ten-swatch palette it opens — the Tier A
 * reading of `resources/views/app/partials/colour-pick.blade.php` and
 * `colour-pick-pop.blade.php`, and of `resources/js/app/colour-pick.js`'s
 * `open()`/`apply()`/`close()` triangle (checklist items 42-48).
 *
 * ⚠️ THREE STATES, NOT TWO. `value.colored` is `true` (filled), `false`
 * (explicitly none — the hollow, dashed dot) or `null` (this control has no
 * "none" at all, e.g. a label). See `ColourValue`'s own docblock in
 * `./types`.
 *
 * ⚠️ WHICH DOT'S POPOVER IS OPEN IS THE CALLER'S STATE, NOT THIS FILE'S.
 * `open` is a plain prop; pressing the dot when it is already open calls
 * `onClose(true)` (toggle-close, focus back to the dot), pressing it while
 * closed calls `onToggle()` so the caller can close whichever OTHER dot may
 * be open and open this one instead. Escape and an outside click are the
 * CONTAINER's job (a `document`-level, capture-phase listener — the
 * `Pressable` underneath every dot and swatch calls `stopPropagation()` on
 * both `click` and `keydown`, so nothing inside this component could ever
 * see either) — this file draws the popover and reacts to presses inside
 * it, nothing more. OFF THE WEB there is no `document`: an open popover draws
 * its own transparent backdrop, and a press on it is `onClose(false)`.
 *
 * ⚠️ THE NATIVE FALLBACK IS THE CALLER'S, TOO. An `<input type="color">` is
 * DOM Tier A may not render (`TierAStaysPortableTest`'s HTML-element check);
 * `renderCustom(hex, onPick)` is how the container hands this file a real one
 * to place inside the custom swatch slot.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from '@piju/ui';

import { useTokens } from '../../tokens';
import type { ColourValue, PaletteSwatch } from '@piju/ui/components/app/spaceSettings/types';

export interface ColourDotProps {
  value: ColourValue;
  label: string;
  palette: PaletteSwatch[];
  defaultColour: string;
  open: boolean;
  /** This dot's own DOM id — the container moves focus back to it by id after a close. */
  domId: string;
  disabled?: boolean;
  /** The popover's own `role="dialog"` name. */
  dialogLabel: string;
  /** The native colour input's title AND aria-label. */
  customLabel: string;
  renderCustom?: (hex: string, onPick: (hex: string) => void) => React.ReactNode;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
  onToggle: () => void;
  onPick: (hex: string) => void;
  onClose: (restoreFocus: boolean) => void;
  onKeyDown: (event: React.KeyboardEvent) => void;
}

/** `.tasks-colour-pop`'s width. */
const POP_WIDTH = 184;

export function ColourDot(props: ColourDotProps): React.ReactElement {
  const tokens = useTokens();
  const hollow = props.value.colored === false;
  const dotHex = props.value.hex === '' ? props.defaultColour : props.value.hex;
  const [dotHovered, setDotHovered] = useState(false);
  const [hoveredSwatch, setHoveredSwatch] = useState<string | null>(null);
  // OFF THE WEB the palette opens where the dot is, and a dot near a phone's
  // right edge would push half of it off screen: it is nudged left to fit.
  const wrapRef = useRef<{ measureInWindow?: (callback: (x: number) => void) => void } | null>(null);
  const screenWidth = useWindowDimensions().width;
  const [nudge, setNudge] = useState(0);

  useEffect(() => {
    setNudge(0);
    if (props.open && Platform.OS !== 'web') wrapRef.current?.measureInWindow?.((x) => setNudge(Math.min(0, screenWidth - 8 - (x + POP_WIDTH))));
  }, [props.open, screenWidth]);

  const styles = StyleSheet.create({
    // ⚠️ `zIndex` WHILE OPEN, AND IT IS NOT BELT-AND-BRACES. react-native-web's
    // base `View` style is `position: relative; z-index: 0`
    // (`node_modules/react-native-web/dist/exports/View/index.js:116-135`), so
    // EVERY `View` on the screen is its own stacking context and a later
    // sibling paints over an earlier one's absolutely-positioned child
    // whatever that child's own `zIndex` says. In the DOM this problem does
    // not exist — `.tasks-settings-row` is a plain `<li>` that starts no
    // stacking context, which is why `.tasks-colour-pop { z-index: 30 }`
    // (app.css:18362-18372) has always been enough there. Raising this
    // wrapper puts the palette over the name field and the buttons BESIDE the
    // dot; the containing row and list have to be raised by the pane, which
    // is what `SectionsPane`/`LabelsPane`/`FieldsPane`/`ChoiceEditor` each do
    // from their own `openColour` comparison. Verified in a real browser:
    // before this, `document.elementFromPoint()` at a swatch's centre
    // returned the NEXT section's row, so a real mouse could not press a
    // single swatch on any row but the last.
    wrap: {
      flexDirection: 'row',
      flexShrink: 0,
      position: 'relative',
      zIndex: props.open ? 30 : 0,
    },
    // `.tasks-colour-dot` (app.css:18331-18339).
    dot: {
      width: 21.6,
      height: 21.6,
      borderRadius: 999,
      borderWidth: 0,
      backgroundColor: dotHex,
    },
    // `.tasks-colour-pick.is-blank .tasks-colour-dot` (app.css:18355-18358).
    dotHollow: {
      backgroundColor: 'transparent',
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: tokens['line-strong'],
    },
    // ⚠️ HOVER — `.tasks-colour-dot:hover` (`app.css:19104`): a two-layer
    // `box-shadow: 0 0 0 2px var(--surface), 0 0 0 3px var(--line-strong)`,
    // drawn OUTSIDE the box on a property that never touches its own size —
    // and, on a hollow dot, entirely apart from the `1px dashed` BORDER
    // (also `--line-strong`) that dot already carries at rest, since
    // `box-shadow` and `border` are independent properties in CSS. Blade
    // shows both, unchanged and un-shrunk, at once.
    //
    // DISCLOSED, NOT REPRODUCED. `@piju/ui`'s style guard refuses the
    // `boxShadow` shorthand outright, and the `shadow*` quartet it allows in
    // its place exposes only BLUR (`shadowRadius`) with no spread control —
    // it can paint a soft halo, never this rule's crisp, uniformly-offset
    // ring (and see `findings-central.md`'s own note on handing a `var()`
    // colour to `shadowColor` besides). `outline*` COULD draw a crisp ring
    // without touching the box or the border, but every `Pressable` in this
    // product already wears one meaning for that property:
    // `resources/css/piju-ui.css:72-75` keys the keyboard focus ring off
    // `[data-piju-pressable]:focus-visible`, entirely inline styles for a
    // reason — an inline `outline*` set from `hovered` here would sit in
    // that same `style` attribute and win over the central rule outright
    // the moment a reader is BOTH keyboard-focused and mouse-hovering this
    // same dot (`SettingsTabStrip.tsx`'s own fix, this same round, is the
    // other half of that hazard).
    //
    // What is left is `border*` — the same "nearest portable stand-in"
    // trade `dotOpen` below already makes for its own ring, so hover now
    // costs the same thing open does rather than inventing a fourth
    // technique. What a reader loses: on a FILLED dot, growing a border
    // where rest drew none (`dot`'s own `borderWidth: 0`) pulls the visible
    // fill in by the border's own width on every side — 2px each way —
    // rather than sitting flush outside it; on a HOLLOW dot the SAME
    // property already carries the resting dash, so hovering does not add a
    // second, outside ring the way Blade does — it REPLACES the `1px
    // dashed` with a `2px solid` for as long as the pointer stays. Ordered
    // before `dotOpen` so open still wins on top of it, matching
    // `[aria-expanded="true"]` (`:19111`) outranking the bare `:hover` rule
    // by coming later in the sheet at equal specificity.
    dotHovered: {
      borderWidth: 2,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
    },
    // `.tasks-colour-dot[aria-expanded="true"]` (app.css:18348-18350).
    dotOpen: {
      borderWidth: 2,
      borderStyle: 'solid',
      borderColor: tokens.accent,
    },
    // `.tasks-colour-pop` (app.css:18362-18372).
    pop: {
      position: 'absolute',
      top: 27,
      left: 0,
      zIndex: 30,
      padding: 8,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 12,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.18,
      shadowRadius: 18,
      width: POP_WIDTH,
    },
    swatches: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 4.8,
    },
    // `.tasks-identity-swatch` (app.css:17803-17816).
    swatch: {
      width: 23.2,
      height: 23.2,
      borderRadius: 999,
      borderWidth: 0,
    },
    // `.tasks-identity-swatch:hover` (`app.css:18582`) — the same two-layer
    // ring recipe as the dot's own `:hover` above, in `--line-strong`, and
    // the same disclosed trade: see `dotHovered`'s own comment for why
    // `border*` is what Tier A has here rather than a faithful,
    // outside-the-box ring, and exactly what that costs a swatch on every
    // hover. Ordered before `swatchOn` so the chosen swatch's own ring still
    // wins on top of it, matching `.is-on` (`:18589`) outranking the bare
    // `:hover` rule by coming later in the sheet at equal specificity.
    swatchHovered: {
      borderWidth: 2,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
    },
    // `.tasks-identity-swatch.is-on` (app.css:17826-17828) — a ring, not a border,
    // so the disc stays the same size whichever swatch is picked; Tier A has no
    // box-shadow ring, so a border is the nearest portable stand-in.
    swatchOn: {
      borderWidth: 2,
      borderStyle: 'solid',
      borderColor: tokens.ink,
    },
    // ponytail: a fixed 4000px square, not a portal — Android drops touches
    // outside the parent's bounds, so a host there may still want a Modal.
    backdrop: {
      position: 'absolute',
      top: -2000,
      left: -2000,
      width: 4000,
      height: 4000,
      zIndex: 29,
    },
    customSlot: {
      width: 23.2,
      height: 23.2,
      borderRadius: 999,
      overflow: 'hidden',
    },
  });

  function press(): void {
    if (props.open) {
      props.onClose(true);

      return;
    }

    props.onToggle();
  }

  function pick(hex: string): void {
    props.onPick(hex);
    props.onClose(true);
  }

  return (
    <View ref={(node: unknown) => { wrapRef.current = node as typeof wrapRef.current; }} style={styles.wrap} testID={props.testID}>
      <Pressable
        id={props.domId}
        role="button"
        disabled={props.disabled}
        title={props.label}
        accessibilityLabel={props.label}
        aria-haspopup="dialog"
        accessibilityState={{ expanded: props.open }}
        dataSet={
          props.value.colored === null
            ? { colourOpen: '' }
            : { colourOpen: '', colored: props.value.colored ? '1' : '0' }
        }
        style={[styles.dot, hollow && styles.dotHollow, dotHovered && styles.dotHovered, props.open && styles.dotOpen]}
        onPress={press}
        onKeyDown={props.onKeyDown}
        onHoverIn={() => setDotHovered(true)}
        onHoverOut={() => setDotHovered(false)}
        testID={props.testID === undefined ? undefined : `${props.testID}-dot`}
      />

      {props.open && Platform.OS !== 'web' && (
        <Pressable
          style={styles.backdrop}
          onPress={() => props.onClose(false)}
          testID={props.testID === undefined ? undefined : `${props.testID}-backdrop`}
        />
      )}

      {props.open && (
        <View
          id="tasks-colour-pop"
          role="dialog"
          accessibilityLabel={props.dialogLabel}
          style={[styles.pop, nudge !== 0 && { left: nudge }]}
          dataSet={{ colourPop: '' }}
          testID={props.testID === undefined ? undefined : `${props.testID}-pop`}
        >
          <View style={styles.swatches}>
            {props.palette.map((swatch) => {
              const on = !hollow && swatch.hex.toLowerCase() === dotHex.toLowerCase();

              return (
                <Pressable
                  key={swatch.hex}
                  role="button"
                  title={swatch.label}
                  accessibilityLabel={swatch.label}
                  aria-pressed={on}
                  dataSet={{ colourSwatch: swatch.hex }}
                  style={[
                    styles.swatch,
                    { backgroundColor: swatch.hex },
                    hoveredSwatch === swatch.hex && styles.swatchHovered,
                    on && styles.swatchOn,
                  ]}
                  onPress={() => pick(swatch.hex)}
                  onHoverIn={() => setHoveredSwatch(swatch.hex)}
                  onHoverOut={() => setHoveredSwatch((current) => (current === swatch.hex ? null : current))}
                  testID={props.testID === undefined ? undefined : `${props.testID}-swatch-${swatch.hex}`}
                />
              );
            })}

            {props.renderCustom !== undefined && (
              <View style={styles.customSlot} testID={props.testID === undefined ? undefined : `${props.testID}-custom`}>
                {props.renderCustom(dotHex, (hex) => pick(hex))}
              </View>
            )}
          </View>
        </View>
      )}
    </View>
  );
}
