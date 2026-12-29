/**
 * One deleted task in the bin: what it was, where it would come back to, how
 * long is left, and the two acts.
 *
 * ⚠️ TIER A. It draws with `@piju/ui` primitives and reads its colours from
 * `useTokens()`, so it has no stylesheet, no class names and no cascade — which
 * is what would let it run under react-native-web unchanged. See
 * dev-docs/2026-09-05-pijuapp-react-frontend.md §13 for the rules and what they
 * cost.
 *
 * ⚠️ EVERY STRING ARRIVES TRANSLATED AND EVERY ICON ARRIVES AS A NODE. The
 * component calls no translator and knows what an icon is on no platform: the
 * web passes a Font Awesome `<i>`, a phone would pass a Phosphor glyph, and
 * neither belongs to the row. That is also why there is no `t()` import here
 * and there must never be one — `PijuT` is a browser global.
 *
 * ⚠️ THE TICK IS A `Pressable`, NOT A CHECKBOX, because React Native has no
 * checkbox. `role="checkbox"` with `accessibilityState.checked` is what makes a
 * drawn box announce itself as one, and the target is the whole 34px square
 * rather than the 13px glyph — which is the reason the Blade row wrapped its
 * input in a `<label>`.
 *
 * ⚠️ AND THE DESTRUCTIVE ACT IS SHAPED DIFFERENTLY ON PURPOSE, exactly as it
 * was in Blade: icon-only, in `--brick`, separated from Restore. Two same-shaped
 * buttons reading "Restore" and "Delete permanently" are one mis-click apart and
 * only one of them can be taken back.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View, useBreakpoint } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface TrashRowProps {
  title: string;
  /** The board it would come back to. This list crosses boards, so it is named. */
  spaceName: string;
  /** "3 sub-tasks", already counted and already translated. Absent draws nothing. */
  subtasks?: string;
  /** A row that is not a task says what it is: icon and word, ahead of the space chip. */
  kindLabel?: string;
  kindIcon?: React.ReactNode;
  /** "Deleted by Dan", or "Deleted by you". Absent draws nothing. */
  deletedBy?: string;
  /** "6 days left", "Expires today", "Expired" — the words are the caller's. */
  remaining: string;
  /** Whether `remaining` should read as a warning rather than a fact. */
  urgent?: boolean;

  /** A reader with view rights everywhere gets a list and no controls at all. */
  actionable?: boolean;
  selected?: boolean;
  onSelect?: () => void;
  onRestore?: () => void;
  onPurge?: () => void;

  selectLabel: string;
  restoreLabel: string;
  purgeLabel: string;
  restoreIcon?: React.ReactNode;
  purgeIcon?: React.ReactNode;
}

export function TrashRow(props: TrashRowProps): React.ReactElement {
  const tokens = useTokens();
  const compact = useBreakpoint() === 'compact';

  // ⚠️ BUILT PER RENDER RATHER THAN AT MODULE SCOPE, WHICH IS THE COST OF
  // GIVING UP THE CASCADE. A stylesheet re-resolves `var(--surface)` for free
  // when the theme changes; a style object holds the value it was given, so it
  // has to be made again when the palette does. `StyleSheet.create` still runs,
  // because the guard it carries is the point.
  const styles = StyleSheet.create({
    row: {
      flexDirection: compact ? 'column' : 'row',
      alignItems: compact ? 'stretch' : 'center',
      justifyContent: 'space-between',
      gap: compact ? 9 : 16,
      paddingBlock: 11,
      paddingInline: 14,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 12,
    },
    tick: {
      alignItems: 'center',
      justifyContent: 'center',
      width: 34,
      height: 34,
      flexShrink: 0,
      borderRadius: 8,
    },
    box: {
      width: 16,
      height: 16,
      borderWidth: 1,
      borderStyle: 'solid',
      borderRadius: 4,
      borderColor: props.selected === true ? tokens.accent : tokens['line-strong'],
      backgroundColor: props.selected === true ? tokens.accent : 'transparent',
      alignItems: 'center',
      justifyContent: 'center',
    },
    boxMark: {
      width: 8,
      height: 8,
      borderRadius: 2,
      backgroundColor: tokens['on-accent'],
    },
    lead: {
      flexDirection: 'row',
      // ⚠️ TOP-ALIGNED IN COMPACT, NOT CENTRED — a centred tick drifts down
      // against a two- or three-line title, reading as floating rather than
      // belonging to the row it selects.
      alignItems: compact ? 'flex-start' : 'center',
      gap: 8,
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
    },
    main: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      gap: 4,
    },
    title: {
      fontFamily: tokens['font-sans'],
      color: tokens.ink,
      fontWeight: 600,
      fontSize: 14,
    },
    meta: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
    },
    metaText: {
      fontFamily: tokens['font-sans'],
      color: tokens.muted,
      fontSize: 12,
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 4,
      paddingBlock: 1,
      paddingInline: 7,
      borderRadius: 999,
      backgroundColor: tokens['surface-2'],
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    chipUrgent: {
      backgroundColor: tokens['brick-tint'],
      borderColor: 'transparent',
    },
    chipText: {
      fontFamily: tokens['font-sans'],
      color: tokens.muted,
      fontSize: 11,
      fontWeight: 700,
      lineHeight: 18,
    },
    chipTextUrgent: {
      color: tokens.brick,
    },
    side: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: compact ? 'flex-end' : 'flex-start',
      gap: 8,
      flexShrink: 0,
    },
    restore: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      // ⚠️ TALLER IN COMPACT — a touch target, not a hover target: 5px of
      // padding reads fine at a cursor's point but is under the ~36pt row
      // a finger needs.
      paddingBlock: compact ? 9 : 5,
      paddingInline: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      flexGrow: compact ? 1 : undefined,
    },
    restoreText: {
      fontFamily: tokens['font-sans'],
      color: tokens.ink,
      fontSize: 13,
      fontWeight: 600,
    },
    // ⚠️ `.nl-btn-ghost:hover` (`resources/css/dispatch-shell.css:249`) is the
    // Blade twin of this "Restore" button — `border-color: var(--faint)` is
    // the one part of it that still applies: its `color: var(--ink)` is
    // already this button's resting colour (not the ghost tone's own
    // `--ink-soft`, an earlier port decision this batch leaves alone), and its
    // `transform`/`box-shadow` are decorative, not one of the categories this
    // pass restates.
    restoreHovered: {
      borderColor: tokens.faint,
    },
    purge: {
      alignItems: 'center',
      justifyContent: 'center',
      // ⚠️ 36pt IN COMPACT — a touch target, not a hover target; see `restore`.
      width: compact ? 36 : 30,
      height: compact ? 36 : 30,
      flexShrink: 0,
      borderRadius: 8,
      // ⚠️ A TRANSPARENT BORDER, LOAD-BEARING — same reason
      // `resources/js/ui/app/Mast.tsx`'s `name` field states one: Blade's own
      // `.tasks-trash-purge` (app.css:15295) is `border: 1px solid
      // transparent` at rest for exactly this, so the hover border below
      // does not add 2px and shift the row.
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
      // ⚠️ `--faint` AT REST, NOT `--brick` — `.tasks-trash-purge`'s own base
      // `color: var(--faint)` (app.css:15305), which this file had drawn as
      // `brick` unconditionally: the same pre-existing divergence
      // `run/RunPresence.tsx`'s `pressGlyph` disclosed and fixed the same
      // way (resting colour, not an inverted hover) — a resting `brick`
      // would have made `purgeHovered`'s own colour change below invisible,
      // since the icon already looked the way the hover was meant to.
      color: tokens.faint,
    },
    // `.tasks-trash-purge:hover:not(:disabled)` (app.css:15309) — all three
    // properties now restated: border and background as before, plus
    // `color: var(--brick)`, which the resting fix above makes visible
    // again. Its `:focus-visible` pairing is the same colour change, not an
    // outline, so it is left for keyboard focus to pick up on its own rather
    // than duplicated as a second style.
    purgeHovered: {
      borderColor: tokens.brick,
      backgroundColor: tokens['brick-tint'],
      color: tokens.brick,
    },
  });

  // ⚠️ ONE ELEMENT, TWO HOMES. In compact it joins the wrapping meta line —
  // the space chip, who deleted it, how long is left, all one sentence a
  // finger never has to hunt for; at the wide breakpoint it stays where it
  // always was, beside the acts (`side`, unchanged).
  const remainingChip = (
    <View style={[styles.chip, props.urgent === true && styles.chipUrgent]}>
      <Text style={[styles.chipText, props.urgent === true && styles.chipTextUrgent]}>
        {props.remaining}
      </Text>
    </View>
  );

  return (
    <View style={styles.row}>
      <View style={styles.lead}>
        {props.actionable === true && (
          // ⚠️ NO HOVER. The Blade twin, `.tasks-trash-check` (app.css:15242),
          // only ever carries `cursor: pointer` — no `:hover` rule at all.
          <Pressable
            style={styles.tick}
            role="checkbox"
            accessibilityLabel={props.selectLabel}
            accessibilityState={{ checked: props.selected === true }}
            onPress={props.onSelect}
          >
            <View style={styles.box}>{props.selected === true && <View style={styles.boxMark} />}</View>
          </Pressable>
        )}

        <View style={styles.main}>
          <Text style={styles.title} numberOfLines={compact ? 3 : 1} title={props.title}>
            {props.title}
          </Text>

          <View style={styles.meta}>
            {props.kindLabel !== undefined && (
              <View style={styles.chip}>
                {props.kindIcon}
                <Text style={styles.chipText}>{props.kindLabel}</Text>
              </View>
            )}
            <View style={styles.chip}>
              <Text style={styles.chipText}>{props.spaceName}</Text>
            </View>

            {props.subtasks !== undefined && <Text style={styles.metaText}>{props.subtasks}</Text>}
            {props.deletedBy !== undefined && <Text style={styles.metaText}>{props.deletedBy}</Text>}
            {compact && remainingChip}
          </View>
        </View>
      </View>

      {/* ⚠️ COMPACT DRAWS NOTHING HERE FOR A NON-ACTIONABLE ROW. Wide still
          needs it for `remainingChip` alone (a reader with view rights only
          still sees how long is left); compact already moved that chip into
          `meta` above, so an empty `side` here would be a blank gap the
          row's own `gap` still charges for. */}
      {(!compact || props.actionable === true) && (
        <View style={styles.side}>
          {!compact && remainingChip}

          {props.actionable === true && (
            <Pressable
              style={({ hovered }) => [styles.restore, hovered && styles.restoreHovered]}
              onPress={props.onRestore}
              accessibilityLabel={props.restoreLabel}
            >
              {props.restoreIcon}
              <Text style={styles.restoreText}>{props.restoreLabel}</Text>
            </Pressable>
          )}

          {props.actionable === true && (
            <Pressable
              style={({ hovered }) => [styles.purge, hovered && styles.purgeHovered]}
              onPress={props.onPurge}
              title={props.purgeLabel}
              accessibilityLabel={props.purgeLabel}
            >
              {props.purgeIcon}
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}
