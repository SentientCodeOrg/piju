/**
 * The panel behind "Customise" — `mine.blade.php:492-594`. The sections put
 * away and their restore chips, the reset, and (web) the swipe switch; drawn
 * only while `arranging`. The go-to links section went with the links bar.
 *
 * ⚠️ RENDERED BY THE SERVER AND MERELY SHOWN, exactly as Blade's own
 * docblock states — the list changes with every add and every removal, both
 * of which already re-render the page, so this component holds no state of
 * its own beyond whether it is visible.
 *
 * ⚠️ THE RESET ASKS NOTHING HERE. `onResetCards` fires on the press; the
 * confirmation (`cardsReset.confirm`) is the CONTAINER's `confirmThen()`,
 * because this is the one press on this page that cannot be undone by
 * pressing it again and a Tier A component owns no dialog of its own.
 *
 * ⚠️ TIER A.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface CustomiseResetShape {
  label: string;
  hint: string;
  confirm: { title: string; body: string; confirm: string };
}

export interface CustomisePanelShape {
  how: string;
  cardsHeading: string;
  cardsRemoved: Array<{ card: string; label: string }>;
  boardsAddable: Array<{ id: number; label: string }>;
  cardsNone: string;
  cardsReset: CustomiseResetShape;
  hideCard: string;
  missing: string | null;
}

export type CustomisePanelProps = {
  customise: CustomisePanelShape;
  arranging: boolean;
  icon: (glyph: string) => React.ReactNode;
  onRestoreCard: (card: string) => void;
  onAddBoardCard: (spaceId: number) => void;
  onResetCards: () => void;
  /** "Swipe rows on a phone" — a web-only switch; absent, the row is not drawn. */
  swipes?: { label: string; on: boolean; onToggle: (on: boolean) => void };
  testID?: string;
};

export function CustomisePanel(props: CustomisePanelProps): React.ReactElement | null {
  const tokens = useTokens();
  const { customise } = props;

  // ⚠️ BOTH CHIP LISTS SHARE ONE `.tasks-home-restore` HOVER, keyed by a
  // namespaced string so a card's own name and a board id can
  // never collide in one `Set`-of-one. `.tasks-home-restore:hover` (app.css:
  // 19496) turns the dashed grey pill solid forest — see `chipHovered`/
  // `chipTextHovered` below.
  //
  // ⚠️ NOT RESTATING `.tasks-home-restore.is-new:hover` (app.css:20444,
  // `border-color: --accent` alone) HERE. Blade marks the BOARDS chips
  // `is-new` (`mine.blade.php:565`) so they rest accent-
  // tinted, not dashed-and-muted; this file draws both chip lists with the
  // one `chip` style regardless, which is a resting-style gap this batch's
  // three (typeface/placeholder/hover) does not cover. Restoring the hover
  // that matches what is ACTUALLY drawn today, rather than inventing the
  // `is-new` hover for a variant this file does not yet render, until that
  // gap is fixed on its own.
  const [hoveredChip, setHoveredChip] = useState<string | null>(null);
  // `.tasks-home-reset:hover` (app.css:20495) — one row, one button; a plain
  // boolean is enough, unlike the chip lists above.
  const [cardsResetHovered, setCardsResetHovered] = useState(false);

  const styles = StyleSheet.create({
    panel: {
      marginTop: 12.8,
      paddingTop: 12.8,
      borderTopWidth: 1,
      borderTopStyle: 'solid',
      borderTopColor: tokens.line,
      gap: 6.4,
    },
    how: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens.muted,
    },
    what: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 16.128,
      fontWeight: 700,
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      color: tokens.faint,
      marginTop: 6.4,
    },
    chips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 5.6,
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      paddingVertical: 4.48,
      paddingHorizontal: 9.6,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: tokens['line-strong'],
    },
    chipGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 11.2,
      color: tokens.muted,
    },
    chipText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 16.576,
      fontWeight: 600,
      color: tokens.muted,
    },
    // `.tasks-home-restore:hover` (app.css:19496) — "dashed until pressed,
    // solid on hover: the outline says 'this is a space something came out
    // of'."
    chipHovered: {
      borderStyle: 'solid',
      borderColor: tokens.forest,
      backgroundColor: tokens['forest-tint'],
    },
    chipTextHovered: {
      color: tokens.forest,
    },
    none: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 17.92,
      color: tokens.faint,
    },
    resetRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 4.8,
    },
    resetButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      paddingVertical: 4.8,
      paddingHorizontal: 9.6,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    resetGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 10.88,
      color: tokens.muted,
    },
    resetText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 16.576,
      fontWeight: 600,
      color: tokens.ink,
    },
    // `.tasks-home-reset:hover { background: --brick; color:
    // --on-accent; }` (app.css:20495).
    resetButtonHovered: {
      backgroundColor: tokens.brick,
    },
    resetTextHovered: {
      color: tokens['on-accent'],
    },
    resetHint: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 16.128,
      color: tokens.faint,
    },
    toggle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 6.4,
    },
    toggleBox: {
      width: 16,
      height: 16,
      borderRadius: 4,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      alignItems: 'center',
      justifyContent: 'center',
    },
    toggleBoxOn: {
      backgroundColor: tokens.accent,
      borderColor: tokens.accent,
    },
    toggleMark: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 16,
      color: tokens['on-accent'],
    },
  });

  if (!props.arranging) {
    return null;
  }

  const cardsEmpty = customise.cardsRemoved.length === 0 && customise.boardsAddable.length === 0;

  return (
    <View id="tasks-home-customise" style={styles.panel} dataSet={{ homeCustomise: '' }} testID={props.testID}>
      <Text style={styles.how}>{customise.how}</Text>

      <Text style={styles.what}>{customise.cardsHeading}</Text>
      <View style={styles.chips} dataSet={{ homeHidden: '' }}>
        {customise.cardsRemoved.map((removed) => {
          const key = `card-${removed.card}`;
          const hovered = hoveredChip === key;
          return (
            <Pressable
              key={removed.card}
              style={hovered ? [styles.chip, styles.chipHovered] : styles.chip}
              dataSet={{ homeRestore: removed.card }}
              onPress={() => props.onRestoreCard(removed.card)}
              onHoverIn={() => setHoveredChip(key)}
              onHoverOut={() => setHoveredChip((was) => (was === key ? null : was))}
            >
              <Text style={hovered ? [styles.chipGlyph, styles.chipTextHovered] : styles.chipGlyph} aria-hidden>
                {props.icon('fas fa-rotate-left')}
              </Text>
              <Text style={hovered ? [styles.chipText, styles.chipTextHovered] : styles.chipText}>{removed.label}</Text>
            </Pressable>
          );
        })}

        {customise.boardsAddable.map((board) => {
          const key = `board-${board.id}`;
          const hovered = hoveredChip === key;
          return (
            <Pressable
              key={board.id}
              style={hovered ? [styles.chip, styles.chipHovered] : styles.chip}
              dataSet={{ spaceCardAdd: board.id }}
              onPress={() => props.onAddBoardCard(board.id)}
              onHoverIn={() => setHoveredChip(key)}
              onHoverOut={() => setHoveredChip((was) => (was === key ? null : was))}
            >
              <Text style={hovered ? [styles.chipGlyph, styles.chipTextHovered] : styles.chipGlyph} aria-hidden>
                {props.icon('fas fa-plus')}
              </Text>
              <Text style={hovered ? [styles.chipText, styles.chipTextHovered] : styles.chipText}>{board.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {cardsEmpty && <Text style={styles.none}>{customise.cardsNone}</Text>}

      <View style={styles.resetRow}>
        <Pressable
          style={cardsResetHovered ? [styles.resetButton, styles.resetButtonHovered] : styles.resetButton}
          dataSet={{ homeReset: '' }}
          onPress={props.onResetCards}
          onHoverIn={() => setCardsResetHovered(true)}
          onHoverOut={() => setCardsResetHovered(false)}
        >
          <Text style={cardsResetHovered ? [styles.resetGlyph, styles.resetTextHovered] : styles.resetGlyph} aria-hidden>
            {props.icon('fas fa-rotate-left')}
          </Text>
          <Text style={cardsResetHovered ? [styles.resetText, styles.resetTextHovered] : styles.resetText}>{customise.cardsReset.label}</Text>
        </Pressable>
        <Text style={styles.resetHint}>{customise.cardsReset.hint}</Text>
      </View>

      {props.swipes !== undefined && (
        <Pressable
          style={styles.toggle}
          role="checkbox"
          accessibilityState={{ checked: props.swipes.on }}
          aria-checked={props.swipes.on}
          dataSet={{ homeSwipes: '' }}
          onPress={() => props.swipes?.onToggle(!props.swipes.on)}
        >
          <View style={props.swipes.on ? [styles.toggleBox, styles.toggleBoxOn] : styles.toggleBox}>
            {props.swipes.on && <Text style={styles.toggleMark} aria-hidden>{'\u2713'}</Text>}
          </View>
          <Text style={styles.how}>{props.swipes.label}</Text>
        </Pressable>
      )}
    </View>
  );
}
