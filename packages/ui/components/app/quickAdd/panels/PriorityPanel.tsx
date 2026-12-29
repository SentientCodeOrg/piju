/**
 * Quick add's priority panel — the Tier A twin of
 * `resources/views/app/partials/quick-add-pick.blade.php`'s `priority`
 * branch (`:78-95`) and `web/quickAdd/box.ts`'s `drawPriorityRows()`
 * (`:3590`) and `pickPriority()` (`:3631`).
 *
 * ⚠️ TIER A: PROPS AND CALLBACKS, NOTHING ELSE. No DOM, no `window`, no
 * `document`, no transport. `quickAddView.ts`'s `PriorityPanelProps` is the
 * contract; read it before this file.
 *
 * ⚠️ THIS DRAWS ONLY THE `@if ($name === 'priority')` BRANCH — the four rows
 * and the clear button. The shared chrome around every pick — the pill, the
 * floating `.tasks-qa-panel` wrapper with its own `role`/`aria-label` — is
 * `quick-add-pick.blade.php`'s own shared markup and belongs to whatever
 * composes the five panels.
 *
 * ⚠️ A ROW NEVER TOGGLES ITSELF OFF. `pickPriority()` always writes `!digit`
 * on a press, whatever the sentence already says — there is no "press the
 * chosen rank again to clear it" here, unlike a real radio group. Clearing
 * is the separate button below the rows, exactly as the Blade's own comment
 * said ("clearing is legitimate here and is not in the right-click menu").
 *
 * ⚠️ RANKS, URGENT FIRST, FROM `quickAddCalc.ts`'S OWN `RANKS` — not
 * reimplemented, per this round's instructions; `web/menu/row.ts` reads the
 * same constant so a rank never reads differently in two menus.
 *
 * ⚠️ `icon` IS THE CONTRACT'S OWN, AND IT IS REQUIRED — see
 * `QuickAddIcon`'s docblock in `quickAddView.ts`. An earlier draft of this
 * file declared an OPTIONAL icon of its own with a Unicode stand-in per call
 * site, as two sibling panels independently did; the stand-in is exactly the
 * failure that channel exists to prevent, because a wrong-looking tick is the
 * only evidence a reader ever gets. `testID` alone is still this file's own
 * addition, and nothing on screen depends on it.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { RANKS } from '../quickAddCalc';
import type { PriorityPanelProps as PriorityPanelSpecProps } from '../quickAddView';

export interface PriorityPanelProps extends PriorityPanelSpecProps {
  /** Not part of `quickAddView.ts`'s contract, and nothing on screen reads it. */
  testID?: string;
}

/** `js.priority_{value}` — the label this panel reads off `PriorityPanelProps.labels`. */
const RANK_LABEL_KEY: Record<string, 'priorityUrgent' | 'priorityHigh' | 'priorityMedium' | 'priorityLow'> = {
  urgent: 'priorityUrgent',
  high: 'priorityHigh',
  medium: 'priorityMedium',
  low: 'priorityLow',
};

export function PriorityPanel(props: PriorityPanelProps): React.ReactElement {
  const tokens = useTokens();
  const [hoveredRank, setHoveredRank] = React.useState<string | null>(null);
  const [clearHovered, setClearHovered] = React.useState(false);

  const id = (suffix: string): string | undefined =>
    props.testID === undefined ? undefined : `${props.testID}-${suffix}`;

  const styles = StyleSheet.create({
    rows: {
      flexDirection: 'column',
      gap: 1.6,
    },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8.8,
      width: '100%',
      paddingBlock: 7.2,
      paddingInline: 8.8,
      borderRadius: 9,
    },
    optionHovered: {
      backgroundColor: tokens['accent-tint'],
    },
    // `.tasks-qa-option[data-priority="urgent"] > .fas` — applies whatever
    // the row's own on/off state, unconditionally.
    glyphUrgent: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      color: tokens.brick,
    },
    glyphHigh: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      color: tokens.gold,
    },
    // Medium and low carry no rule of their own, so the glyph inherits the
    // row's own text colour — `.tasks-qa-option`'s base ink-soft, `.is-on`'s
    // ink.
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      color: tokens['ink-soft'],
    },
    glyphOn: {
      color: tokens.ink,
    },
    text: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      color: tokens['ink-soft'],
    },
    textHovered: {
      color: tokens.ink,
    },
    textOn: {
      color: tokens.ink,
      fontWeight: 600,
    },
    check: {
      marginLeft: 'auto',
      fontFamily: tokens['font-sans'],
      fontSize: 10.75,
      color: tokens.forest,
      opacity: 0,
    },
    checkOn: {
      opacity: 1,
    },
    clear: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      alignSelf: 'flex-start',
      marginTop: 4.8,
      paddingBlock: 4,
      paddingInline: 6.4,
      borderRadius: 8,
    },
    clearHovered: {
      backgroundColor: tokens['surface-2'],
    },
    clearGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      color: tokens.muted,
    },
    clearGlyphHovered: {
      color: tokens.brick,
    },
    clearText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      fontWeight: 600,
      color: tokens.muted,
    },
    clearTextHovered: {
      color: tokens.brick,
    },
  });

  return (
    <View testID={props.testID}>
      <View style={styles.rows} testID={id('rows')}>
        {RANKS.map((rank) => {
          const on = props.chosen === rank.value;
          const hovered = hoveredRank === rank.value;
          const fixedGlyph =
            rank.value === 'urgent' ? styles.glyphUrgent : rank.value === 'high' ? styles.glyphHigh : null;

          return (
            <Pressable
              key={rank.value}
              role="button"
              aria-pressed={on}
              dataSet={{ priority: rank.value }}
              onPress={() => props.onPick(rank.value)}
              onHoverIn={() => setHoveredRank(rank.value)}
              onHoverOut={() => setHoveredRank((current) => (current === rank.value ? null : current))}
              style={[styles.option, hovered && styles.optionHovered]}
              testID={id(`row-${rank.value}`)}
            >
              <Text style={fixedGlyph ?? [styles.glyph, on && styles.glyphOn]} aria-hidden>
                {props.icon(`fas ${rank.icon}`)}
              </Text>

              <Text style={[styles.text, hovered && styles.textHovered, on && styles.textOn]}>
                {props.labels[RANK_LABEL_KEY[rank.value]]}
              </Text>

              <Text style={[styles.check, on && styles.checkOn]} aria-hidden>
                {props.icon('fas fa-check')}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {props.chosen !== null && (
        <Pressable
          role="button"
          onPress={() => props.onPick(null)}
          onHoverIn={() => setClearHovered(true)}
          onHoverOut={() => setClearHovered(false)}
          style={[styles.clear, clearHovered && styles.clearHovered]}
          testID={id('clear')}
        >
          <Text style={[styles.clearGlyph, clearHovered && styles.clearGlyphHovered]} aria-hidden>
            {props.icon('fas fa-xmark')}
          </Text>
          <Text style={[styles.clearText, clearHovered && styles.clearTextHovered]}>{props.labels.clearPriority}</Text>
        </Pressable>
      )}
    </View>
  );
}
