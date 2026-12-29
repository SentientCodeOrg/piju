/**
 * A two-way (or more) tab strip, drawn the way the boards strip's
 * "Recent"/"Pinned" pair does (`mine.blade.php:151-167`) — the same shape
 * the Assigned card's "Assigned to you"/"Added by you" chips and the Notes
 * card's "Latest"/"Pinned" chips need (§6 of the props contract: these are
 * cards this batch does not own, but the tab vocabulary is this batch's row
 * vocabulary, and three copies of one tablist is how they come to disagree
 * about focus).
 *
 * ⚠️ A REAL `role="tablist"`, NOT TWO BUTTONS. Blade's own comment on the
 * boards strip is why: a keyboard reader gets the arrow keys and a screen
 * reader is told the panel below changed, neither of which two unrelated
 * buttons would say.
 *
 * ⚠️ ROVING `tabIndex`, THE ARIA TABS PATTERN. The active tab is the only one
 * in the page's own tab order (`tabIndex={0}`); the rest are reached with the
 * arrow keys once the strip has focus. `@piju/ui`'s `Pressable` forwards an
 * explicit `tabIndex` unchanged (batch 8g), which is what this depends on.
 *
 * ⚠️ THE PANELS ARE NOT DRAWN HERE. Each caller owns its own two panels (the
 * boards strip renders both board rows; the cards this batch does not own
 * render their own two lists) — this component draws the strip alone, and
 * the caller wires `id`/`controls` to match its own panel ids.
 *
 * ⚠️ TIER A.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface TabStripItem {
  key: string;
  label: string;
  /** This tab button's own DOM id — the panel points back at it with `aria-labelledby`. */
  id: string;
  /** The panel this tab opens — `aria-controls`. */
  controls: string;
}

export interface TabStripProps {
  items: TabStripItem[];
  active: string;
  onSelect: (key: string) => void;
  /** The tablist's own accessible name — `role="group"`'s `aria-label` on the boards strip, the card's own name on the others. */
  ariaLabel: string;
  testID?: string;
}

export function TabStrip(props: TabStripProps): React.ReactElement {
  const tokens = useTokens();
  // `.tasks-home-tab:hover { color: --ink; }` (app.css:20572) — one key,
  // since only one tab is under the pointer at a time.
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const styles = StyleSheet.create({
    // `.tasks-home-tabs` (app.css:19615).
    strip: {
      flexDirection: 'row',
      gap: 4,
    },
    // `.tasks-home-tab` — a plain text tab, underlined when live.
    tab: {
      paddingVertical: 3.2,
      paddingHorizontal: 8,
      borderRadius: 999,
    },
    tabOn: {
      backgroundColor: tokens['surface-2'],
    },
    tabText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      lineHeight: 18.24,
      fontWeight: 700,
      color: tokens.muted,
    },
    tabTextOn: {
      color: tokens.ink,
    },
  });

  return (
    <View style={styles.strip} role="tablist" accessibilityLabel={props.ariaLabel} testID={props.testID}>
      {props.items.map((item) => {
        const on = item.key === props.active;
        // ⚠️ REUSES `tabTextOn` FOR THE HOVER TOO — both are the same
        // `color: --ink` Blade already draws for `.is-on` and for
        // `:hover`, so a second, identical style object would only be a copy.
        const inkText = on || hoveredKey === item.key;

        return (
          <Pressable
            key={item.key}
            id={item.id}
            role="tab"
            style={[styles.tab, on && styles.tabOn]}
            accessibilityState={{ selected: on }}
            aria-controls={item.controls}
            tabIndex={on ? 0 : -1}
            onPress={() => props.onSelect(item.key)}
            onHoverIn={() => setHoveredKey(item.key)}
            onHoverOut={() => setHoveredKey((was) => (was === item.key ? null : was))}
            testID={props.testID === undefined ? undefined : `${props.testID}-${item.key}`}
          >
            <Text style={[styles.tabText, inkText && styles.tabTextOn]}>{item.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
