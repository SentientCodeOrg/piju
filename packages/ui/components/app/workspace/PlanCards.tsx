/**
 * The plan picker — `.tasks-plan-card`, a radio-per-card list drawn twice:
 * the current workspace's plan on `general.blade.php:433-478` and the
 * about-to-exist workspace's on `new.blade.php:151-186`. Every sentence on a
 * card arrives finished (`priceLine`/`teamsLine`/`seatsLine` are built
 * server-side with `trans_choice`/`Plans::billingMonth`, per plan §1.1's own
 * note) — this file lays them out and owns no translator.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` and `useTokens()` only.
 *
 * ⚠️ CONTROLLED, LIKE A RADIO GROUP HAS TO BE. There is no native
 * `<input type="radio">` behind this — `value` is the plan `key` currently
 * chosen and `onChange` is how the caller (holding its own form state, per
 * plan §1.0f/R3 — no shared `errors`/`old` prop) hears about a change.
 * Pressing the already-selected card calls nothing, the same guard
 * `ui/system/Choice.tsx` states for the identical reason.
 *
 * ⚠️ `role="button"`, NOT `role="radio"`, ON EACH CARD — `ui/system/Choice
 * .tsx`'s own docblock explains why: react-native-web's `Pressable` only
 * answers Space for a `button` role, and this package's `Pressable` gives a
 * caller no second way to wire the key. `role="radiogroup"` sits on the
 * wrapper, `accessibilityState={{ checked }}` on each card, exactly as that
 * file does it.
 *
 * ⚠️ `current` (WHICH PLAN THE WORKSPACE IS ON TODAY) IS NOT DRAWN.
 * `.tasks-plan-card--current` is added to the Blade markup
 * (`general.blade.php:436`) but `grep -n "tasks-plan-card--current"
 * resources/css/` finds no rule for it anywhere — the class is a no-op
 * today, so nothing here reproduces a highlight Blade itself never painted.
 * `checked` (`value === option.key`) is the only visual state, matching
 * `.tasks-plan-card:has(input:checked)`, which IS a real rule.
 *
 * ⚠️ THE THREE-ACROSS GRID IS FLEX, NOT CSS GRID — `gridTemplateColumns` is
 * refused by `@piju/ui`'s style guard (no CSS Grid in React Native). Each
 * card takes a `flexBasis` wide enough that three fit a normal page and one
 * wraps to its own line on a narrow one; `workspace.css:87-97`'s own
 * `repeat(3, minmax(0, 1fr))` behind a `900px` media query has no Tier A
 * equivalent (no media query, no `View` resize breakpoint here), so this is
 * an approximation of the same shape rather than a pixel match.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface PlanCardOption {
  key: string;
  label: string;
  description: string;
  /** Finished server-side — `plan_price_free` or `plan_price`. */
  priceLine: string;
  /** Finished server-side, pluralised — `plan_teams_unlimited` or `plan_teams_count`. */
  teamsLine: string;
  /** Finished server-side, pluralised — `plan_seats_unlimited` or `plan_seats_count`. */
  seatsLine: string;
}

export interface PlanCardsProps {
  plans: PlanCardOption[];
  /** The plan `key` currently chosen in the form. */
  value: string;
  onChange: (key: string) => void;
  disabled?: boolean;
  /** The radio group's own name — `app.workspace_plan` or `app.workspace_new_plan_label`. */
  accessibilityLabel: string;
  testID?: string;
}

export function PlanCards(props: PlanCardsProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    list: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 9.6,
      marginTop: 5.6,
      marginBottom: 14.4,
    },
    card: {
      flexGrow: 1,
      flexBasis: 220,
      minWidth: 200,
      flexDirection: 'row',
      gap: 10.4,
      alignItems: 'flex-start',
      paddingVertical: 12.8,
      paddingHorizontal: 14.4,
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
    },
    cardHovered: {
      borderColor: tokens.accent,
    },
    cardChecked: {
      borderColor: tokens.accent,
      backgroundColor: tokens['accent-tint'],
    },
    cardDisabled: {
      opacity: 0.75,
    },
    dot: {
      marginTop: 4,
      width: 15,
      height: 15,
      borderRadius: 8,
      borderWidth: 1.5,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    dotChecked: {
      borderColor: tokens.accent,
      backgroundColor: tokens.accent,
    },
    dotCentre: {
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: tokens['on-accent'],
    },
    body: {
      flexShrink: 1,
      minWidth: 0,
      gap: 2.4,
    },
    head: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      gap: 8,
    },
    name: {
      fontFamily: tokens['font-sans'],
      fontSize: 15.7,
      lineHeight: 20,
      fontWeight: 700,
      color: tokens.ink,
    },
    price: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.2,
      lineHeight: 16,
      fontWeight: 600,
      color: tokens['accent-deep'],
    },
    desc: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.1,
      lineHeight: 18,
      color: tokens['ink-soft'],
    },
    limits: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.2,
      lineHeight: 16,
      color: tokens.muted,
    },
  });

  return (
    <View style={styles.list} role="radiogroup" accessibilityLabel={props.accessibilityLabel} testID={props.testID}>
      {props.plans.map((plan) => {
        const checked = plan.key === props.value;

        return (
          <Pressable
            key={plan.key}
            role="button"
            disabled={props.disabled}
            accessibilityState={{ checked }}
            accessibilityLabel={plan.label}
            onPress={() => {
              if (plan.key !== props.value) props.onChange(plan.key);
            }}
            testID={props.testID === undefined ? undefined : `${props.testID}-${plan.key}`}
            style={({ hovered }) => [
              styles.card,
              hovered && !checked && styles.cardHovered,
              checked && styles.cardChecked,
              props.disabled === true && styles.cardDisabled,
            ]}
          >
            <View style={[styles.dot, checked && styles.dotChecked]}>{checked && <View style={styles.dotCentre} />}</View>

            <View style={styles.body}>
              <View style={styles.head}>
                <Text style={styles.name}>{plan.label}</Text>
                <Text style={styles.price}>{plan.priceLine}</Text>
              </View>

              <Text style={styles.desc}>{plan.description}</Text>

              <Text style={styles.limits}>
                {plan.teamsLine} · {plan.seatsLine}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
