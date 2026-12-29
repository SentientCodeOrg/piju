/**
 * The head's three figures — the Tier A twin of `plan.blade.php:296-342`'s
 * `.tasks-plan-capacity`: "Planned 4h30 · Meetings 2h · Free before 20:00
 * ~1h30", with the over-commit mark folded in.
 *
 * ⚠️ FACTS, NOT JUDGEMENT — `plan.blade.php:296-303`'s own words, restated
 * here because this file draws the one part of that argument that is visual:
 * `over` recolours the "Planned" figure and reveals a glyph, and NOTHING
 * else — no red, no toast, no refusal. The mark and its hidden sentence are
 * `PlanHeadHost`'s job to compose (see `usePlanHeadFormat.ts`); this file
 * only places the three finished strings and the boolean.
 *
 * ⚠️ THE SEPARATOR IS "EVERY FIGURE AFTER THE FIRST", NOT A FIXED PAIR —
 * `app.css:13727-13738`'s own general-sibling rule, restated because Tier A
 * has no CSS combinator to lean on: the three figures are filtered to the
 * ones that exist (`free` is `null` on a day behind us) and a "·" is placed
 * between each pair of DRAWN figures, never at a fixed index.
 *
 * ⚠️ `overSaidText` IS ALWAYS RENDERED, EMPTY WHEN `!over` —
 * `plan.blade.php:325`'s own `uk-hidden-visually` span, drawn either way so a
 * screen reader always finds the node and never mid-sentence appears one
 * that was not there a moment before.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface PlanCapacityProps {
  over: boolean;
  /** `app.plan_capacity_planned` with `:amount` filled in. */
  plannedText: string;
  /** `app.plan_capacity_meetings` with `:amount` filled in. */
  meetingsText: string;
  /** `app.plan_capacity_free`/`_free_window`, or `null` on a day behind us (`capacity.scope === 'past'`). */
  freeText: string | null;
  /** `app.plan_capacity_over`, or `''` when `!over` — see this file's own top docblock. */
  overSaidText: string;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

export function PlanCapacity(props: PlanCapacityProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    // `.tasks-plan-capacity` — `app.css:13711-13718`: wrapping row, `gap: .2rem
    // .7rem` = 3.2/11.2, `.82rem` = 13.12, `--ink-soft`.
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 3.2 },
    figure: { fontFamily: tokens['font-sans'], fontSize: 13.12, color: tokens['ink-soft'] },
    // `.tasks-plan-capacity.is-over [data-plan-figure="planned"]` — `app.css:13755-13758`: `--gold-ink`, 600.
    figurePlannedOver: { color: tokens['gold-ink'], fontWeight: '600' },
    // `.tasks-plan-figure.is-free` — `app.css:13781`: `--forest-ink` (AA-contrast green, not `--forest` — see that rule's own comment).
    figureFree: { color: tokens['forest-ink'] },
    separator: { fontFamily: tokens['font-sans'], fontSize: 13.12, color: tokens.faint, marginHorizontal: 3.6 },
    // `.tasks-plan-overmark` — `app.css:13745-13750`: `--gold-ink`, hidden unless `.is-over`.
    overGlyph: { fontFamily: tokens['font-sans'], fontSize: 13.12, color: tokens['gold-ink'], marginLeft: -1.6 },
    // The portable approximation of `.uk-hidden-visually` — `MineYearGrid.tsx`'s
    // own `srOnly`, copied rather than imported (no shared export of it exists yet).
    srOnly: { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden' },
  });

  const figures: Array<{ key: string; node: React.ReactNode }> = [
    {
      key: 'planned',
      node: (
        <Text style={[styles.figure, props.over && styles.figurePlannedOver]} testID={testIdOf(props.testID, 'planned')}>
          {props.plannedText}
        </Text>
      ),
    },
    {
      key: 'meetings',
      node: (
        <Text style={styles.figure} testID={testIdOf(props.testID, 'meetings')}>
          {props.meetingsText}
        </Text>
      ),
    },
  ];

  if (props.freeText !== null) {
    figures.push({
      key: 'free',
      node: (
        <Text style={[styles.figure, styles.figureFree]} testID={testIdOf(props.testID, 'free')}>
          {props.freeText}
        </Text>
      ),
    });
  }

  return (
    <View style={styles.row} dataSet={props.over ? { planCapacityOver: '' } : undefined} testID={props.testID}>
      {figures.map((figure, index) => (
        <React.Fragment key={figure.key}>
          {index > 0 && (
            <Text style={styles.separator} aria-hidden>
              ·
            </Text>
          )}
          {figure.node}
          {/* The over-mark rides right after "Planned", between it and "Meetings" —
              `plan.blade.php:322-324`'s own placement: it belongs to the figure it qualifies. */}
          {figure.key === 'planned' && props.over && (
            <Text style={styles.overGlyph} aria-hidden testID={testIdOf(props.testID, 'overmark')}>
              {props.icon('fas fa-triangle-exclamation')}
            </Text>
          )}
        </React.Fragment>
      ))}

      {/* Always drawn, empty or not — see this file's own top docblock.
          `styles.srOnly` is the portable `.uk-hidden-visually` — a 1×1 box,
          clipped, never `display: none`, so assistive tech still reaches it. */}
      <Text style={styles.srOnly} testID={testIdOf(props.testID, 'over-said')}>
        {props.overSaidText}
      </Text>
    </View>
  );
}

function testIdOf(base: string | undefined, suffix: string): string | undefined {
  return base === undefined ? undefined : `${base}-${suffix}`;
}
