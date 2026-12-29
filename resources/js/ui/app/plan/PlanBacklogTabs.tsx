/**
 * The backlog tabs — the Tier A twin of `plan.blade.php`'s
 * `<div class="tasks-plan-tabs" role="tablist">` loop (`:862-889`).
 *
 * ⚠️ ROVING `tabIndex`, **AND** AN ARROW-KEY HANDLER — fix batch C's own
 * finding C3, closing a real regression a prior draft of this file shipped:
 * roving `tabIndex` with no way to WALK it is worse than plain buttons,
 * because the unselected tabs are pulled out of the page's own Tab
 * order and there was no arrow-key route back in. `planner.js:580-629`'s own
 * `walkTabs()` is the reference — ArrowRight/ArrowDown moves to the next
 * tab, ArrowLeft/ArrowUp to the previous, Home/End to the first/last, every
 * direction WRAPS, the press SELECTS as it moves (every pile is already in
 * the markup, so following focus costs nothing — the manual-selection half
 * of the WAI-ARIA tabs pattern is for panels that are fetched, which these
 * are not), and focus is moved along with it — `showGroup()` sets the roving
 * `tabIndex` but never moves focus itself, and a strip whose arrow keys
 * changed the selection while the ring stayed behind would be worse than one
 * that ignored them. `SettingsTabStrip.tsx`'s own `tabRefs`-map idiom is the
 * Tier A precedent this file borrows rather than reaching for
 * `document.getElementById`, which is Tier B's tool and not this file's.
 *
 * ⚠️ REAL DOM `id`s, matching Blade's `tasks-plan-tab-{group}` /
 * `tasks-plan-group-{group}` pair exactly — `aria-controls` has to resolve
 * to one, and `PlanBacklog.tsx`'s own panel wears the matching id.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '../../tokens';
import type { PlanGroupKey } from '@piju/ui/components/app/plan/planRow';

/**
 * The one method this file calls on a tab's own node — never named as a DOM
 * type. Same idiom `SettingsTabStrip.tsx`'s own `Focusable` uses.
 */
interface Focusable {
  focus?: () => void;
}

export interface PlanBacklogTabsProps {
  order: readonly ('all' | PlanGroupKey)[];
  labels: Record<'all' | PlanGroupKey, string>;
  active: 'all' | PlanGroupKey;
  onSelect: (key: 'all' | PlanGroupKey) => void;
  icon: (glyph: string) => React.ReactNode;
  /**
   * The tablist's own accessible name — optional, and left unset by
   * `PlanBacklog.tsx`. `plan.blade.php:862`'s `<div class="tasks-plan-tabs"
   * role="tablist">` carries no `aria-label` of its own, unlike
   * `TabStrip.tsx`'s boards strip (which has no heading nearby to lean on);
   * this strip sits directly under `tasks-plan-heading`'s "Waiting", and
   * Blade draws no explicit association even so. Matched rather than
   * improved on.
   */
  ariaLabel?: string;
  /** A finger, not a pointer (the phone): the five tabs share the row, each a 44pt target. */
  touch?: boolean;
  testID?: string;
}

export function PlanBacklogTabs(props: PlanBacklogTabsProps): React.ReactElement {
  const tokens = useTokens();
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);
  const tabRefs = React.useRef(new Map<'all' | PlanGroupKey, Focusable>());
  const glyphs = { all: 'fas fa-layer-group', overdue: 'fas fa-clock-rotate-left', today: 'fas fa-sun', week: 'fas fa-calendar-week', undated: 'fas fa-inbox' };

  const styles = StyleSheet.create({
    // `.tasks-plan-tabs` (app.css:14051-14055).
    tabs: {
      flexDirection: 'row',
      flexWrap: 'nowrap',
      gap: 4,
    },
    // `.tasks-plan-tab` (app.css:14057-14069).
    tab: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingVertical: 5,
      paddingHorizontal: 5,
      borderWidth: 1,
      borderColor: 'transparent',
      borderRadius: 6,
    },
    tabTouch: {
      flex: 1,
      justifyContent: 'center',
      minHeight: 44,
      borderRadius: 10,
    },
    tabHover: {
      backgroundColor: tokens.hover,
    },
    // `.tasks-plan-tab.is-current` (app.css:14073-14077).
    tabOn: {
      borderColor: tokens['line-strong'],
      backgroundColor: tokens['surface-2'],
    },
    tabIcon: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 18,
      color: tokens['ink-soft'],
    },
    tabIconOn: {
      color: tokens.ink,
    },
  });

  // `planner.js:580-629`'s own `walkTabs()` — see this file's own top
  // docblock. `select()` both moves the selection (always) and, when asked,
  // moves focus to the landed tab; a plain press selects without moving
  // focus (the DOM already put it there), an arrow key does both.
  function select(index: number, moveFocus: boolean): void {
    const key = props.order[index];

    if (key === undefined) return;

    props.onSelect(key);

    if (moveFocus) {
      tabRefs.current.get(key)?.focus?.();
    }
  }

  function onKeyDown(event: React.KeyboardEvent, index: number): void {
    const count = props.order.length;

    if (count === 0) return;

    let to: number | null = null;

    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      to = (index + 1) % count;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      to = (index - 1 + count) % count;
    } else if (event.key === 'Home') {
      to = 0;
    } else if (event.key === 'End') {
      to = count - 1;
    }

    if (to === null) return;

    // ⚠️ PREVENTED — ArrowDown/ArrowUp scroll the backlog column otherwise
    // (its own scroller — `PlanBacklog.tsx`'s own top docblock), and a strip
    // that moved the selection AND the list under it would be two answers to
    // one press. `planner.js`'s own `walkTabs()` keeps the identical guard.
    event.preventDefault();
    select(to, true);
  }

  return (
    <View style={styles.tabs} role="tablist" accessibilityLabel={props.ariaLabel} testID={props.testID}>
      {props.order.map((key, index) => {
        const on = key === props.active;

        return (
          <Pressable
            key={key}
            ref={(node) => {
              if (node === null) tabRefs.current.delete(key);
              else tabRefs.current.set(key, node);
            }}
            id={`tasks-plan-tab-${key}`}
            role="tab"
            dataSet={{ tip: props.labels[key] }}
            accessibilityLabel={props.labels[key]}
            accessibilityState={{ selected: on }}
            aria-controls={`tasks-plan-group-${key}`}
            tabIndex={on ? 0 : -1}
            onPress={() => select(index, false)}
            onKeyDown={(event) => onKeyDown(event, index)}
            style={(state) => [styles.tab, props.touch === true && styles.tabTouch, !on && state.hovered && styles.tabHover, on && styles.tabOn]}
            testID={part(key)}
          >
            {props.touch === true
              // A native glyph is a View: inside a Text it sits on the baseline and
              // the 18pt line crops its top, so the phone hosts it in a View.
              ? <View aria-hidden>{props.icon(glyphs[key])}</View>
              : <Text aria-hidden style={[styles.tabIcon, on && styles.tabIconOn]}>{props.icon(glyphs[key])}</Text>}
          </Pressable>
        );
      })}
    </View>
  );
}
