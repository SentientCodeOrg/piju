/**
 * One fold strip — the Tier A twin of `agenda-fold.blade.php` (68L),
 * included twice per agenda (once for the early band, once for the late
 * one) by both `agenda.blade.php` and `agenda-days.blade.php`.
 *
 * ⚠️ PRESENTATIONAL, PER THE BRIEF: props for `open`, `disabled`, `count`,
 * the show/hide labels and `onPress`. This file decides nothing about WHEN
 * a band may close — that is `agenda.js:1633-1635`'s own rule, restated
 * here only in a comment for whoever wires this up: `disabled = count > 0
 * && open`. Taking `disabled` as an explicit prop rather than deriving it
 * from `open`/`count` itself keeps this file a pure function of its props,
 * matching `MineBoardHint.tsx`'s own "no gating, no transport" discipline —
 * and leaves room for a caller with a real reason to disagree with the
 * formula without this file standing in the way.
 *
 * ⚠️ "A FOLD NEVER HIDES WORK" IS ENFORCED BY RENDERING THE BUTTON
 * `disabled`, NOT BY REFUSING THE PRESS. `disabled` rides straight onto
 * `Pressable`'s own `disabled` prop — react-native-web's `PressResponder`
 * itself refuses to arm or fire `onPress` while `disabled` is true
 * (`usePressEvents/PressResponder.js`'s own checks, verified directly
 * against the installed package rather than assumed), and sets
 * `aria-disabled`/drops the tab stop to `-1` for free. This file adds no
 * `if (props.disabled) return;` of its own inside `onPress` — a control
 * that LOOKS pressable and silently refuses to act on press is exactly the
 * "refusing the press" shape the contract calls out as the wrong one,
 * because a screen reader (and `:disabled` CSS) never learns the control is
 * inert. The strip is never removed from the tree either way — Blade's own
 * docblock (`agenda-fold.blade.php:8-16`): "a control that vanishes is one
 * the reader thinks they imagined."
 *
 * ⚠️ BOTH `data-show-label`/`data-hide-label` RIDE UNCONDITIONALLY, WHATEVER
 * STATE THIS IS IN — Blade's own shape (`agenda-fold.blade.php:52-53`) and
 * not in the contract's §0 table, so flagged here per its own rule: added
 * because `agenda.js:1969`-style code elsewhere on this product finds
 * strings by attribute rather than by comparing the text currently shown,
 * the same reason `MineBoardHint.tsx`'s own `data-hint-show`/`-hide` exist.
 * `data-fold-label`/`data-fold-icon` are the same story, one level in —
 * Blade's own `data-fold-label`/`data-fold-icon` markers on the label/glyph
 * spans, kept for the identical reason.
 */

import React, { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import type { AgendaBand } from '@piju/ui/components/app/mine/agendaCalc';

export interface MineAgendaFoldProps {
  /** A fold never applies to the open band — `AgendaBand` minus `'open'`. Also `data-mine-agenda-fold`'s own value. */
  band: Exclude<AgendaBand, 'open'>;
  open: boolean;
  /**
   * "A band holding work cannot be folded closed" — `agenda.js:1633-1635`'s
   * own formula, restated for whoever wires this: `count > 0 && open`. Taken
   * as a prop rather than derived; see this file's own top docblock.
   */
  disabled: boolean;
  count: number;
  /** `app.show_earlier_hours`/`app.show_later_hours` — the CLOSED state's label, and (unconditionally) `data-show-label`. */
  showLabel: string;
  /** `app.hide_earlier_hours`/`app.hide_later_hours` — the OPEN state's label, and (unconditionally) `data-hide-label`. */
  hideLabel: string;
  icon: (glyph: string) => React.ReactNode;
  onPress: () => void;
  /**
   * Pixels the strip's own left padding draws as — Tier A's substitute for
   * `--agenda-gutter` (parity review #10; `MineAgendaGrid.tsx`/
   * `MineAgendaBand.tsx` take the identical prop, exactly this name).
   * Defaults to 62, `app.css:1843`'s own fallback, matching what this file
   * always hardcoded. `useMineAgendaZoom` (batch C) is the intended source —
   * the real value is smaller on the narrowest screens (46px at 390px), and
   * Tier A cannot read `--agenda-gutter` off the cascade itself, so the
   * number has to arrive as a prop.
   */
  gutterPx?: number;
  testID?: string;
}

const GLYPH = {
  chevronUp: 'fas fa-chevron-up',
  chevronDown: 'fas fa-chevron-down',
};

/**
 * The only member this file reads off whatever `Pressable` forwards — never
 * `HTMLElement` by name (`TierAStaysPortableTest`'s own rule), and OPTIONAL, so
 * the same code is inert rather than broken on a renderer that has no such
 * question to answer. See `focusIsVisible()` below.
 */
type FoldNodeHandle = { matches?: (selector: string) => boolean };

/**
 * Blade's own half of the tint rule (`app.css`: `.tasks-agenda-fold:hover,
 * .tasks-agenda-fold:focus-visible`) — asked of the element itself.
 *
 * ⚠️ `:focus-visible`, NOT `:focus`, AND react-native-web CANNOT TELL THE TWO
 * APART (fix-round review, Disc2). Its `Pressable` raises `focused` from a
 * plain DOM `focus` event (`exports/Pressable/index.js`'s own `focusHandler`)
 * and the string `focus-visible` does not occur anywhere in the installed
 * package — so a port driven by `state.focused` tints a fold the reader merely
 * CLICKED, which Blade does not. Measured on the two running pages, mouse
 * click with the pointer then moved off: Blade's strip is back to
 * `surface-2`/`faint`, React's stayed `accent-tint`/`accent-deep`.
 *
 * So the answer is asked of the host node rather than guessed at from a
 * modality flag this file would have to invent: `:focus-visible` is the very
 * predicate the stylesheet uses, and the browser has already decided it by the
 * time the focus event is dispatched (measured in Chrome, inside the handler:
 * `false` for a mouse press, `true` for Tab, on this exact `<div
 * role="button" tabindex="0">`).
 *
 * ⚠️ A RENDERER THAT CANNOT ANSWER TREATS A FOCUS AS VISIBLE. On native there
 * is no pointer focus to exclude — focus arrives from a keyboard or an
 * assistive technology, which is exactly the case Blade tints for — so `true`
 * is the honest fallback for a handle with no `matches` (and for an engine
 * that refuses the selector outright).
 */
function focusIsVisible(node: FoldNodeHandle | null): boolean {
  if (node === null || node.matches === undefined) {
    return true;
  }

  try {
    return node.matches(':focus-visible');
  } catch {
    return true;
  }
}

/**
 * `agenda-fold.blade.php:46`: `$pointsUp = ($band === BAND_EARLY) !== (bool)
 * $open` — early+folded → up, early+open → down, late+folded → down,
 * late+open → up ("back into the day").
 */
function pointsUp(band: Exclude<AgendaBand, 'open'>, open: boolean): boolean {
  return (band === 'early') !== open;
}

export function MineAgendaFold(props: MineAgendaFoldProps): React.ReactElement {
  const tokens = useTokens();
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);
  const up = pointsUp(props.band, props.open);
  const label = props.open ? props.hideLabel : props.showLabel;
  const gutterPx = props.gutterPx ?? 62;

  // ⚠️ D3, FIX-OF-THE-FIX ROUND — `hovered`/`focused` TRACKED HERE, NOT LEFT
  // TO CSS. `app.css`'s own rule is `:hover`/`:focus-visible` ONLY — never
  // `aria-expanded`/`open` — so a disabled (hence always-open, per this
  // file's own `disabled = count > 0 && open` formula) fold at rest must read
  // in the resting `faint` colour, same as Blade. The PREVIOUS code tinted
  // the icon/label accent-deep off `props.open` alone: correct for nothing
  // Blade actually does, and — because `disabled` implies `open` — ALWAYS
  // true on a disabled fold, so the reported "accent, not muted" bug was this
  // tint showing through the 0.5 opacity below, not a missing opacity (that
  // part already worked). `highlighted` mirrors the Pressable's own `style`
  // callback (further gated by `!disabled`, exactly like
  // `.tasks-agenda-fold:disabled:hover` reverting to `faint`/`surface-2`) so
  // the two Text nodes below — which sit OUTSIDE that callback's own reach —
  // agree with the background they sit on.
  //
  // ⚠️ AND `focusVisible` IS THIS FILE'S OWN, NOT THE `Pressable`'s `focused`
  // (fix-round review, Disc2) — see `focusIsVisible()` above for why
  // react-native-web's own flag is true after a plain mouse click where
  // Blade's `:focus-visible` is not. The style callback below reads it too,
  // for the same reason.
  const nodeRef = useRef<FoldNodeHandle | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focusVisible, setFocusVisible] = useState(false);
  const highlighted = (hovered || focusVisible) && !props.disabled;

  const captureNode = useCallback((node: unknown) => {
    nodeRef.current = node as FoldNodeHandle | null;
  }, []);

  const styles = StyleSheet.create({
    // `.tasks-agenda-fold` (app.css:1906-1920) — the CSS's own `width:100%`.
    //
    // ⚠️ PARITY REVIEW #9 — `width: '100%'`, NOT ONLY `alignSelf:'stretch'`.
    // `alignSelf` is a FLEX-ITEM property: it does nothing unless the parent
    // is itself a flex (or grid) container, and it buys nothing at all against
    // this control's own intrinsic sizing regardless — `@piju/ui`'s `Pressable`
    // is a `<div role="button">` (never a real `<button>`; see that file's own
    // top docblock), but that host element still sizes to its CONTENT the
    // moment nothing states an explicit width, which measured 216px/206px
    // against Blade's 680/1160 on the fixture set. A `width` percentage does
    // not depend on the parent's own display mode the way `alignSelf` does —
    // it only needs a definite width on SOME ancestor, which the agenda's own
    // column root always has — so it is kept here rather than left to
    // whichever container `AgendaHost.tsx` (not this batch's file) happens to
    // place this strip in.
    fold: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7.2,
      alignSelf: 'stretch',
      width: '100%',
      paddingVertical: 6.4,
      paddingRight: 9.6,
      // `.4rem .6rem .4rem` plus the gutter's own custom property is
      // `paddingVertical`/`paddingRight`/`paddingLeft` here — the left
      // padding is the gutter's own width (`gutterPx`, parity review #10;
      // `app.css:1843`'s own 62px fallback) so the strip's words start where
      // the ruler's hour labels do.
      paddingLeft: gutterPx,
      backgroundColor: tokens['surface-2'],
    },
    // `:hover`/`:focus-visible` (app.css:1922-1923).
    foldActive: {
      backgroundColor: tokens['accent-tint'],
    },
    // `:disabled` (app.css:1928-1929) — opacity alone; `Pressable`'s own
    // `disabled` prop already drops the tab stop and sets `aria-disabled`.
    foldDisabled: {
      opacity: 0.5,
    },
    icon: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      color: tokens.faint,
    },
    iconActive: {
      color: tokens['accent-deep'],
    },
    // `.tasks-agenda-fold` itself (app.css:1906-1920): `.72rem`/700/`.02em`.
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 17.28,
      fontWeight: '700',
      letterSpacing: 0.23,
      color: tokens.faint,
    },
    labelActive: {
      color: tokens['accent-deep'],
    },
    // `.tasks-agenda-fold-count` (app.css:1932-1945).
    count: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 15,
      minWidth: 18,
      // ⚠️ `minHeight`, NOT `height` (adversarial review, "larger" text
      // size). `lineHeight: 15` scales with `fontSize` through `remify()`;
      // a fixed `height` did not, and clipped the pill's own count past the
      // product's default size.
      minHeight: 18,
      paddingHorizontal: 4.8,
      borderRadius: 9,
      borderWidth: 1,
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      color: tokens['ink-soft'],
      textAlign: 'center',
    },
  });

  return (
    <Pressable
      ref={captureNode}
      role="button"
      accessibilityState={{ expanded: props.open }}
      disabled={props.disabled}
      onPress={props.onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      onFocus={() => setFocusVisible(focusIsVisible(nodeRef.current))}
      onBlur={() => setFocusVisible(false)}
      dataSet={{
        mineAgendaFold: props.band,
        showLabel: props.showLabel,
        hideLabel: props.hideLabel,
      }}
      style={(state) => [styles.fold, (state.hovered || focusVisible) && !props.disabled && styles.foldActive, props.disabled && styles.foldDisabled]}
      testID={props.testID}
    >
      <Text style={[styles.icon, highlighted && styles.iconActive]} aria-hidden dataSet={{ foldIcon: '' }} testID={part('icon')}>
        {props.icon(up ? GLYPH.chevronUp : GLYPH.chevronDown)}
      </Text>

      <Text style={[styles.label, highlighted && styles.labelActive]} dataSet={{ foldLabel: '' }} testID={part('label')}>
        {label}
      </Text>

      {props.count > 0 && (
        <Text style={styles.count} testID={part('count')}>
          {String(props.count)}
        </Text>
      )}
    </Pressable>
  );
}
