/**
 * The bin's bulk bar: "N selected", Select all, Restore/Delete permanently,
 * the clear ✕.
 *
 * ⚠️ ITS OWN COMPONENT, NOT INLINE IN `TrashView`, BECAUSE ONE HOST CANNOT
 * LEAVE IT IN THE SCROLLING LIST. `TrashView` still draws it inline by
 * default (`bulkBar: 'inline'`, above the web and desktop list) — but the
 * phone's `BinScreen` wraps the whole list in one `ScrollView`, where ticking
 * a row twenty deep would put the bar off screen at the top, or — worse —
 * inserting it above the rows would shift them under the reader's own
 * finger. That host passes `bulkBar="none"` to `TrashView` and renders this
 * component itself, pinned outside the ScrollView.
 *
 * ⚠️ STILL TIER A. No transport, and no host-specific positioning baked in:
 * the resting look (surface, border, radius) is this component's own; a
 * pinned host's `position: 'absolute'`, its bottom offset and its shadow all
 * arrive through `style`, merged last.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View, useBreakpoint, type StyleProp } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface TrashBulkBarProps {
  count: number;
  selectedWord: string;
  selectAllLabel: string;
  restoreLabel: string;
  purgeLabel: string;
  clearSelectionLabel: string;
  dismissIcon: React.ReactNode;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onBulkRestore: () => void;
  onBulkPurge: () => void;
  style?: StyleProp;
}

export function TrashBulkBar(props: TrashBulkBarProps): React.ReactElement {
  const tokens = useTokens();
  const compact = useBreakpoint() === 'compact';
  // "Select all"'s own hovered flag — a Pressable's style callback cannot
  // reach the child Text that needs to recolour with it; see
  // `bulkGhostHovered`'s own note below.
  const [ghostHovered, setGhostHovered] = useState(false);

  const styles = StyleSheet.create({
    bulkBar: {
      flexDirection: compact ? 'column' : 'row',
      alignItems: compact ? 'stretch' : 'center',
      gap: 10,
      padding: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
    },
    bulkCount: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    bulkCountNumber: {
      fontFamily: tokens['font-sans'],
      color: tokens.ink,
      fontWeight: 700,
      fontSize: 13,
    },
    bulkCountWord: {
      fontFamily: tokens['font-sans'],
      color: tokens.ink,
      fontSize: 13,
    },
    bulkActs: {
      flexDirection: 'row',
      gap: 8,
      flexGrow: compact ? undefined : 1,
    },
    // Compact only: "N selected" and the clear ✕ share one line, so the bar
    // reads at a glance instead of stacking the ✕ under everything else.
    bulkTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    // Compact only: Select all / Restore / Delete permanently as three equal
    // touch targets on their own line, under the count.
    bulkActsRow: {
      flexDirection: 'row',
      gap: 8,
    },
    bulkGhost: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingBlock: 6,
      paddingInline: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      // ⚠️ COMPACT GROWS TO FILL ITS THIRD OF THE ROW; WIDE STAYS INTRINSIC —
      // `undefined` here falls back to the flex-start sizing wide already had.
      flexGrow: compact ? 1 : undefined,
      minHeight: compact ? 40 : undefined,
    },
    // `.tasks-bulk-btn:hover:not(:disabled)` (app.css:12508) applies here too
    // — "Select all" wears `.tasks-bulk-btn.tasks-bulk-btn--quiet`, and only
    // the base class has a `:hover` rule. `border-color` moves onto this
    // `Pressable`'s own style callback; `color` cannot (`bulkGhostText` below
    // names its own), so it moves onto `bulkGhostTextHovered` instead, driven
    // by the same `onHoverIn`/`onHoverOut`-into-state idiom
    // `HomeTaskRow.tsx`'s `parentOn` uses.
    bulkGhostHovered: {
      borderColor: tokens.accent,
    },
    // ⚠️ A COLOUR, ALWAYS. react-native-web's Text has no inherited colour, so
    // a bare <Text> is black — which on the dark ground is a button with no
    // label. This one shipped that way.
    bulkGhostText: {
      fontFamily: tokens['font-sans'],
      color: tokens.ink,
      fontSize: 13,
      textAlign: compact ? 'center' : undefined,
    },
    bulkGhostTextHovered: {
      color: tokens.accent,
    },
    bulkBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: compact ? 'center' : undefined,
      gap: 6,
      paddingBlock: 6,
      paddingInline: 10,
      borderRadius: 8,
      backgroundColor: tokens.accent,
      flexGrow: compact ? 1 : undefined,
      minHeight: compact ? 40 : undefined,
    },
    /**
     * ⚠️ NOT A LITERAL RESTATEMENT OF `.tasks-bulk-btn:hover` — IT CANNOT BE.
     * Blade's own bulk "Restore" wears the plain, `--surface-2` bar button
     * (`.tasks-bulk-btn`, app.css:12494) and only recolours its border and
     * text on hover (`:12508`); this port draws it filled — `accent` here,
     * `brick` on the danger "Delete" below — a look already chosen before
     * this batch. Pasting the literal Blade values (`border-color`/`color:
     * var(--accent)`) onto an already-accent-FILLED button would sit accent
     * text on an accent background and read as no button at all. `accent-
     * deep` is this same product's own idiom for "this exact filled shape,
     * hovered" — `.nl-btn-primary:hover` (dispatch-shell.css:221) — used
     * here instead, a background tint, one of the categories this pass
     * restates. (`.tasks-bulk-btn--danger:hover`, `:12520`, actually goes
     * one further than "border and text": it sets `background: var(
     * --brick-tint)` too — see `bulkBtnDangerHovered` below, which restates
     * a background change either way.)
     */
    bulkBtnHovered: {
      backgroundColor: tokens['accent-deep'],
    },
    bulkBtnText: {
      fontFamily: tokens['font-sans'],
      color: tokens['on-accent'],
      fontSize: 13,
      fontWeight: 600,
      textAlign: compact ? 'center' : undefined,
    },
    bulkBtnDanger: {
      backgroundColor: tokens.brick,
    },
    // Same reasoning as `bulkBtnHovered` above, mirrored for the filled
    // danger button — `.nl-btn-danger:hover`'s own `background: var(
    // --danger-deep)` (dispatch-shell.css:238) has no brick equivalent, so
    // `brick-ink` stands in for it: the same STEP `accent-deep` is from
    // `accent`, not necessarily the same DIRECTION — in light mode
    // `brick-ink` (`#b3261e`) is darker than `brick` (`#dc4a4f`), matching
    // `accent-deep` darkening `accent`, but in dark mode `brick-ink`
    // (`#ff9a9a`) is LIGHTER than `brick` (`#f0787c`); `accent-deep` moves
    // the same way in dark (lighter than `accent` there too), so the
    // relationship between the two pairs still holds even though which way
    // it moves flips with the theme.
    bulkBtnDangerHovered: {
      backgroundColor: tokens['brick-ink'],
    },
    bulkClose: {
      width: 28,
      height: 28,
      alignItems: 'center',
      justifyContent: 'center',
      color: tokens.muted,
    },
    // `.tasks-bulk-close:hover { color: var(--ink) }` (app.css:12545) — the
    // icon inherits `color` from this `Pressable`, same as `dismiss` above.
    bulkCloseHovered: {
      color: tokens.ink,
    },
  });

  const count = (
    <View style={styles.bulkCount}>
      <Text style={styles.bulkCountNumber}>{props.count}</Text>
      <Text style={styles.bulkCountWord}>{props.selectedWord}</Text>
    </View>
  );
  const closeButton = (
    <Pressable
      onPress={props.onClearSelection}
      style={({ hovered }) => [styles.bulkClose, hovered && styles.bulkCloseHovered]}
      accessibilityLabel={props.clearSelectionLabel}
      title={props.clearSelectionLabel}
    >
      {props.dismissIcon}
    </Pressable>
  );
  const selectAllButton = (
    <Pressable
      onPress={props.onSelectAll}
      onHoverIn={() => setGhostHovered(true)}
      onHoverOut={() => setGhostHovered(false)}
      style={({ hovered }) => [styles.bulkGhost, hovered && styles.bulkGhostHovered]}
    >
      <Text style={[styles.bulkGhostText, ghostHovered && styles.bulkGhostTextHovered]}>
        {props.selectAllLabel}
      </Text>
    </Pressable>
  );
  const bulkActButtons = (
    <>
      <Pressable
        onPress={props.onBulkRestore}
        style={({ hovered }) => [styles.bulkBtn, hovered && styles.bulkBtnHovered]}
      >
        <Text style={styles.bulkBtnText}>{props.restoreLabel}</Text>
      </Pressable>

      <Pressable
        onPress={props.onBulkPurge}
        style={({ hovered }) => [
          styles.bulkBtn,
          styles.bulkBtnDanger,
          hovered && styles.bulkBtnDangerHovered,
        ]}
      >
        <Text style={styles.bulkBtnText}>{props.purgeLabel}</Text>
      </Pressable>
    </>
  );

  return (
    <View style={[styles.bulkBar, props.style]} testID="trash-bulk-bar">
      {compact ? (
        <>
          <View style={styles.bulkTopRow}>
            {count}
            {closeButton}
          </View>

          <View style={styles.bulkActsRow}>
            {selectAllButton}
            {bulkActButtons}
          </View>
        </>
      ) : (
        <>
          {count}
          {selectAllButton}
          <View style={styles.bulkActs}>{bulkActButtons}</View>
          {closeButton}
        </>
      )}
    </View>
  );
}
