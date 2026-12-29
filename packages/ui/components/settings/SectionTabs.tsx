/**
 * The section-tab strip: a settings screen that draws more than one section
 * on the same tab switches between them with this pill row, never a second
 * level of the rail. First drawn for the Calendars tab's three sections
 * (`CalendarFeedsView.tsx`'s own docblock explains why `role="tablist"` is
 * deliberately not used); the desktop's own Settings › Desktop app tab reuses
 * it unchanged for its four (`apps/desktop/src/screens/Shortcuts.tsx`).
 *
 * ⚠️ TIER A. `@piju/ui` primitives, `useTokens()`, no DOM, no class names.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

/** One section a settings screen switches between, drawn as a pill below. */
export interface SectionTab {
  key: string;
  label: string;
  /** The container's own icon element; native passes nothing. */
  icon?: React.ReactNode;
}

export interface SectionTabsProps {
  sections: SectionTab[];
  current: string;
  onSelect: (key: string) => void;
  /** The strip's own accessible name — what the pills, together, are choosing between. */
  ariaLabel: string;
  /** Prefixes every pill's testID: `${testIDPrefix}-${key}`. */
  testIDPrefix: string;
}

export function SectionTabs(props: SectionTabsProps): React.ReactElement {
  const tokens = useTokens();
  // Which pill the pointer is over, or none — needed only so the label below can recolour with it.
  const [hovered, setHovered] = React.useState<string | null>(null);

  const styles = StyleSheet.create({
    tabs: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignSelf: 'flex-start',
      gap: 4,
      padding: 4,
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
    },
    tab: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingBlock: 6,
      paddingInline: 12,
      borderRadius: 8,
    },
    // This pill strip is the product's own `.tasks-settings-tab`
    // (app-nav.css:107, shared with the app bar's subnav and a space's own
    // settings tabs). `:hover` there is `background: var(--surface-2); color:
    // var(--ink)`; `tabCurrent` stays declared after it below so a selected
    // tab's own background still wins under the pointer, matching
    // `.tasks-settings-tab.is-on` outranking `:hover` there.
    tabHovered: { backgroundColor: tokens['surface-2'] },
    tabCurrent: { backgroundColor: tokens.surface },
    tabText: { fontFamily: tokens['font-sans'], fontSize: 13, color: tokens.muted },
    // A `Pressable`'s style callback cannot reach a child `Text`, so hovering
    // this needs the same `onHoverIn`/`onHoverOut`-into-state idiom
    // `HomeTaskRow.tsx`'s `parentOn` uses, rather than a second callback.
    tabTextHovered: { color: tokens.ink },
    tabTextCurrent: { color: tokens.ink, fontWeight: 600 },
  });

  return (
    <View role="navigation" accessibilityLabel={props.ariaLabel} style={styles.tabs}>
      {props.sections.map((tab) => {
        const current = tab.key === props.current;
        const isHovered = hovered === tab.key;

        return (
          <Pressable
            key={tab.key}
            role="link"
            accessibilityLabel={tab.label}
            accessibilityState={{ selected: current }}
            onPress={() => props.onSelect(tab.key)}
            onHoverIn={() => setHovered(tab.key)}
            onHoverOut={() => setHovered((was) => (was === tab.key ? null : was))}
            style={[styles.tab, isHovered && styles.tabHovered, current && styles.tabCurrent]}
            testID={`${props.testIDPrefix}-${tab.key}`}
          >
            {tab.icon}
            <Text style={[styles.tabText, isHovered && styles.tabTextHovered, current && styles.tabTextCurrent]}>
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
