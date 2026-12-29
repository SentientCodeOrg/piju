/**
 * The Space settings tab strip — sections / labels / fields, and, for a
 * manager of a shared board, tabs / share / space. The React reading of
 * `space-settings-body.blade.php`'s `[data-settings-tabs]` row and of
 * `space-settings.js`'s `wireTabs()` (checklist item 23).
 *
 * ⚠️ THIS PAGE HAS NO NO-SCRIPT STATE (checklist item 21, dropped — an
 * Inertia document always runs). So the strip is always drawn and always
 * live: there is no "hidden until enhanced" branch to reproduce.
 *
 * ⚠️ ARROWLEFT/ARROWRIGHT MOVE FOCUS **AND** SELECTION, AND WRAP AT BOTH
 * ENDS; A MOUSE CLICK MOVES SELECTION ONLY. `onSelect`'s second argument is
 * that distinction, carried all the way up to the container exactly as
 * `space-settings.js`'s own `show(tab, moveFocus)` carries it. Focus is moved
 * with a ref, the same idiom `ScheduleCalendar.tsx`'s roving grid uses — not a
 * `document.getElementById` call, which is Tier B's tool, not this file's.
 *
 * ⚠️ NO LITERAL `tasks-settings-tab`/`tasks-settings-tablist` CLASS. `@piju/ui`
 * exposes no `className` at all (`IdentityEditor.tsx`'s own note); the classes
 * `app-nav.css:105-179` paints are reproduced here as `useTokens()`-driven
 * style objects, numerically, not by name.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '../../tokens';
import { useCoarsePointer } from '@piju/ui/components/app/spaceSettings/pointer';
import type { SpaceSettingsTab, SpaceSettingsTabKey } from '@piju/ui/components/app/spaceSettings/types';

/**
 * The one method this file calls on a tab's own node — never named as a DOM
 * type. Same idiom as `ScheduleCalendar.tsx`'s `Focusable`.
 */
interface Focusable {
  focus?: () => void;
}

export interface SettingsTabStripProps {
  tabs: SpaceSettingsTab[];
  active: SpaceSettingsTabKey;
  /** The tablist's own accessible name — `text.page.settings`. */
  label: string;
  icon: (glyph: string) => React.ReactNode;
  onSelect: (key: SpaceSettingsTabKey, moveFocus: boolean) => void;
  testID?: string;
}

export function SettingsTabStrip(props: SettingsTabStripProps): React.ReactElement {
  const tokens = useTokens();
  const coarse = useCoarsePointer();
  const tabRefs = React.useRef(new Map<SpaceSettingsTabKey, Focusable>());
  const [hovered, setHovered] = React.useState<SpaceSettingsTabKey | null>(null);

  const styles = StyleSheet.create({
    // `.tasks-settings-tablist`'s row (app.css:18182-18189).
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 3.2,
      marginBottom: 16,
      paddingBottom: 8,
      borderBottomWidth: 1,
      borderBottomStyle: 'solid',
      borderBottomColor: tokens.line,
    },
    // Base, shared with the app bar's own strip and the workspace subnav
    // (app-nav.css:105-131).
    tab: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      paddingVertical: 5.6,
      paddingHorizontal: 11.2,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
      backgroundColor: 'transparent',
      // app-nav.css:138-142 `@media (pointer: coarse)` — a 40px touch target,
      // AND ONLY THERE: the padding above is 28px with a mouse, which that
      // rule's own comment calls "a density chosen for a pointer that lands
      // where it is aimed". See `./pointer`.
      minHeight: coarse ? 40 : undefined,
    },
    // app-nav.css:144-150 — the hover sets the BACKGROUND **and** the colour;
    // a tint under a still-muted word is half the rule.
    tabHovered: {
      backgroundColor: tokens['surface-2'],
    },
    // ⚠️ NO LOCAL FOCUS RING — app-nav.css:152-157's own
    // `:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px }`
    // is drawn centrally instead, by `resources/css/piju-ui.css:72-75`, keyed
    // on `data-piju-pressable:focus-visible` (every `@piju/ui` `Pressable`
    // carries the attribute). A prior pass drew this same ring from `state.
    // focused` here, which is PLAIN focus — `PressableState` has no
    // `:focus-visible` equivalent — so it rang on every mouse click, not only
    // a keyboard arrival; and because `@piju/ui` styles land in the DOM as an
    // inline `style` attribute, that local ring would ALSO have beaten the
    // central rule outright rather than deferring to it, on every focus,
    // mouse or keyboard alike. Deleted rather than corrected: the central
    // rule already draws the right ring, at the right time, for this tab like
    // every other `Pressable` in the product.
    // app-nav.css:159-165.
    tabOn: {
      backgroundColor: tokens.accent,
      borderColor: tokens.accent,
    },
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 12.8,
      opacity: 0.8,
      color: tokens.muted,
    },
    glyphOn: {
      opacity: 1,
      color: tokens['on-accent'],
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 17,
      fontWeight: 700,
      color: tokens.muted,
    },
    // app-nav.css:144-150's own `color: var(--ink)`.
    labelHovered: {
      color: tokens.ink,
    },
    labelOn: {
      color: tokens['on-accent'],
    },
  });

  function select(index: number, moveFocus: boolean): void {
    const tab = props.tabs[index];

    if (tab === undefined) return;

    props.onSelect(tab.key, moveFocus);

    if (moveFocus) {
      tabRefs.current.get(tab.key)?.focus?.();
    }
  }

  function onKeyDown(event: React.KeyboardEvent, index: number): void {
    const count = props.tabs.length;

    if (count === 0) return;

    if (event.key === 'ArrowRight') {
      event.preventDefault();
      select((index + 1) % count, true);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      select((index - 1 + count) % count, true);
    }
  }

  return (
    <View style={styles.row} role="tablist" accessibilityLabel={props.label} testID={props.testID}>
      {props.tabs.map((tab, index) => {
        const on = tab.key === props.active;

        return (
          <Pressable
            key={tab.key}
            ref={(node) => {
              if (node === null) tabRefs.current.delete(tab.key);
              else tabRefs.current.set(tab.key, node);
            }}
            role="tab"
            accessibilityLabel={tab.label}
            accessibilityState={{ selected: on }}
            tabIndex={on ? 0 : -1}
            style={(state) => [styles.tab, !on && state.hovered && styles.tabHovered, on && styles.tabOn]}
            onHoverIn={() => setHovered(tab.key)}
            onHoverOut={() => setHovered((was) => (was === tab.key ? null : was))}
            onPress={() => select(index, false)}
            onKeyDown={(event) => onKeyDown(event, index)}
            testID={props.testID === undefined ? undefined : `${props.testID}-${tab.key}`}
          >
            <Text style={[styles.glyph, on && styles.glyphOn]}>{props.icon(tab.icon)}</Text>
            {/*
              ⚠️ THE HOVER INK IS DRAWN FROM THE STRIP'S OWN STATE, NOT FROM THE
              `Pressable`'s. `state.hovered` is only handed to the STYLE
              FUNCTION, which paints the pill; the label is a child `Text` and
              cannot see it — so the strip tracks which tab the pointer is over
              and paints the word from that. `app-nav.css:144-150` sets both.
            */}
            <Text style={[styles.label, !on && hovered === tab.key && styles.labelHovered, on && styles.labelOn]}>
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
