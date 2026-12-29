/**
 * The head's right-hand cluster — the Tier A twin of `plan.blade.php:343-615`'s
 * `.tasks-plan-tools`: "Plan my day for me" (gated on `aiUsable`), "Close the
 * day" (today only, wearing S3's quiet dot), the ⋯ overflow (the week's two
 * bookends, the way back to last week, and the "Full week" view toggle — each
 * gated on its own offered/nudge facts), and the hour-height zoom stepper.
 *
 * ⚠️ EVERY ACT HERE OPENS SOMETHING THIS BATCH DOES NOT OWN. `onOpenAi` is
 * wired by the host to `planWithAi()?.open()`; `onOpenDayClose` to batch
 * 13d's `openPlanClose(day)`; `onOpenWeekOpen`/`onOpenWeekClose`/
 * `onOpenWeekCloseLast` to 13d's `openPlanWeekOpen(day)`/`openPlanWeekClose(
 * day, monday?)` — all real, landed stores (`PlanCloseHost.tsx`'s own
 * docblock names this batch's head button as their caller). This file only
 * calls the prop; which store answers it is `PlanHeadHost`'s business.
 * `onToggleWeek` is the one exception — the WEEK_KEY fold. This file still
 * only calls the prop: `PlanHeadHost` (batch 13e) is the real `localStorage`
 * read/write and the `weekOpen` state itself, matching every other row here.
 *
 * ⚠️ ONE DOT, FIVE HOSTS — `app.css:13549-13577`'s own rule, restated: Close
 * the day and each of the three week-bookend rows wear their own nudge dot,
 * and the ⋯ trigger ITSELF wears one when anything inside the menu does
 * (`moreNudged`, derived here from the same three flags plus nothing for the
 * view toggle, which is never a nudge).
 *
 * ⚠️ THE ZOOM GROUP HAS NO TIER A OWNER ANYWHERE ELSE EITHER —
 * `AgendaHost.tsx`'s own precedent ("no Tier A owner in the contract's own §4
 * shape list … built here with `@piju/ui` directly"). This file is the one
 * exception: `/plan`'s zoom sits inside `PlanTools`'s own markup
 * (`plan.blade.php:610-614`, the LAST child of `.tasks-plan-tools`), so it is
 * built as part of this component rather than inline in the host a second
 * time — the identical row `AgendaHost.tsx` draws, `zoomGroup`/`zoomButton`
 * styles copied from there for the same measurements.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';

export interface PlanToolsLabels {
  /** `app.ai_plan_button`. */
  aiPlan: string;
  /** `app.day_close_button` — `labels.dayClose`. */
  dayClose: string;
  /** `app.plan_more`. */
  more: string;
  /** `app.plan_more_week` — `labels.moreWeek`. */
  moreWeek: string;
  /** `app.plan_more_view` — `labels.moreView`. */
  moreView: string;
  /** `app.week_open_button`. */
  weekOpen: string;
  /** `app.week_close_button`. */
  weekClose: string;
  /** `app.week_close_last_button`. */
  weekCloseLast: string;
  /** `app.plan_week_full`. */
  weekFull: string;
  /** `js` group `agenda_zoom` — `AgendaHost.tsx`'s own `agendaWords.agendaZoom`. */
  zoomGroup: string;
  /** `js` group `agenda_zoom_in`. */
  zoomIn: string;
  /** `js` group `agenda_zoom_out`. */
  zoomOut: string;
}

/**
 * The five nudge sentences, a screen reader's half of each still accent
 * dot — `PlannerController::show()`'s own `nudgeSaid` prop, ALWAYS all five,
 * never gated on the flag that decides whether anything is drawn (the flag
 * is what this component reads to decide THAT; this is only ever read once
 * that flag is already true). Every one is a root-level `lang/{locale}/
 * app.php` key (`week_open_nudge` at en:2591 through `plan_more_nudge` at
 * en:2836) — none is in the `js` group, which does not start until en:3984
 * — so `PijuT` cannot read any of them and they arrive as a prop instead.
 */
export interface PlanToolsNudgeSaid {
  /** `app.day_close_nudge`. */
  day: string;
  /** `app.plan_more_nudge`. */
  more: string;
  /** `app.week_open_nudge`. */
  weekOpen: string;
  /** `app.week_close_nudge`. */
  weekClose: string;
  /** `app.week_close_last_nudge`. */
  weekLast: string;
}

export interface PlanToolsBookend {
  openOffered: boolean;
  openNudge: boolean;
  closeOffered: boolean;
  closeNudge: boolean;
  /** `data-week-monday` — the Monday the "Close last week" row names, for whoever wires `onOpenWeekCloseLast`. */
  lastMonday: string | null;
  lastOffered: boolean;
  lastNudge: boolean;
}

export interface PlanToolsProps {
  aiUsable: boolean;
  onOpenAi: () => void;
  isToday: boolean;
  closeDayNudged: boolean;
  onOpenDayClose: () => void;
  bookend: PlanToolsBookend;
  /** Whether the "Full week" toggle row has anything to reveal — `plan.blade.php`'s own `$weekHides`. */
  weekHides: boolean;
  /** `aria-pressed` — always `false` at this batch's own render; see this file's own top docblock on the fold. */
  weekOpen: boolean;
  onToggleWeek: () => void;
  onOpenWeekOpen: () => void;
  onOpenWeekClose: () => void;
  onOpenWeekCloseLast: () => void;
  zoomOutDisabled: boolean;
  zoomInDisabled: boolean;
  onZoomOut: () => void;
  onZoomIn: () => void;
  labels: PlanToolsLabels;
  nudgeSaid: PlanToolsNudgeSaid;
  /** Whether the ⋯ panel is open — owned by the host, the identical split `PlanStepper`'s jump popover documents. */
  moreOpen: boolean;
  onToggleMore: () => void;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

export function PlanTools(props: PlanToolsProps): React.ReactElement {
  const tokens = useTokens();

  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  const moreOffered = props.bookend.openOffered || props.bookend.closeOffered || props.bookend.lastOffered || props.weekHides;
  const moreNudged = props.bookend.openNudge || props.bookend.closeNudge || props.bookend.lastNudge;
  const weekGroupOffered = props.bookend.openOffered || props.bookend.closeOffered || props.bookend.lastOffered;

  const styles = StyleSheet.create({
    // `.tasks-plan-tools` — `app.css:13455-13465`: row, wrap, `gap: .4rem` = 6.4.
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6.4 },
    nudgeHost: { position: 'relative' },
    // `.is-nudged::after` — `app.css:13555-13566`: a still 6×6 accent dot, top-right of a small ghost button.
    nudgeDotCorner: { position: 'absolute', top: 4, right: 4, width: 6, height: 6, borderRadius: 3, backgroundColor: tokens.accent },
    // `.tasks-plan-more-panel .tasks-col-action.is-nudged::after` — `app.css:13589-13594`: centred on the row's right edge.
    nudgeDotInline: { position: 'absolute', top: '50%', right: 6, marginTop: -3, width: 6, height: 6, borderRadius: 3, backgroundColor: tokens.accent },
    // Icon-only ghost button (⋯) — `MineCalendarNav.tsx`'s own `navButton` idiom.
    moreButton: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
    moreGlyph: { fontFamily: tokens['font-sans'], fontSize: 12, color: tokens.ink },
    // The ⋯ popover — `.tasks-picker-panel.tasks-plan-more-panel` (`app.css:13581`): `min-width: min(240px, 92vw)`.
    popover: {
      position: 'absolute',
      top: '100%',
      right: 0,
      marginTop: 4,
      minWidth: 220,
      maxWidth: 260,
      zIndex: 30,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 12,
      padding: 6.4,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: 0.14,
      shadowRadius: 30,
    },
    group: { flexDirection: 'column' },
    groupWithRule: { marginTop: 5.6, paddingTop: 5.6, borderTopWidth: 1, borderStyle: 'solid', borderTopColor: tokens.line },
    caption: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.92,
      lineHeight: 14.88,
      fontWeight: '800',
      letterSpacing: 0.69,
      textTransform: 'uppercase',
      color: tokens.faint,
      paddingTop: 1.6,
      paddingBottom: 3.2,
      paddingHorizontal: 5.6,
    },
    action: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      width: '100%',
      paddingVertical: 5.12,
      paddingHorizontal: 5.6,
      borderRadius: 6,
      position: 'relative',
    },
    actionHovered: { backgroundColor: tokens['surface-2'] },
    actionGlyph: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 18, color: tokens.accent, width: 14 },
    actionText: { fontFamily: tokens['font-sans'], fontSize: 13.12, lineHeight: 19.68, color: tokens['ink-soft'] },
    actionTextOn: { color: tokens.accent, fontWeight: '700' },
    srOnly: { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden' },
    // `AgendaHost.tsx`'s own zoom group/button.
    zoomGroup: { flexDirection: 'row', alignItems: 'center', gap: 2 },
    zoomButton: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
    zoomButtonDisabled: { opacity: 0.4 },
    zoomGlyph: { fontFamily: tokens['font-sans'], fontSize: 11, color: tokens.ink },
  });

  return (
    <View style={styles.row} testID={props.testID}>
      {props.aiUsable && (
        <Button
          label={props.labels.aiPlan}
          onPress={props.onOpenAi}
          tone="ghost"
          size="sm"
          icon={
            <Text aria-hidden style={{ color: tokens.accent, fontFamily: tokens['font-sans'] }}>
              {props.icon('fas fa-wand-magic-sparkles')}
            </Text>
          }
          testID={part('ai')}
        />
      )}

      {props.isToday && (
        <View style={styles.nudgeHost}>
          <Button
            label={props.labels.dayClose}
            onPress={props.onOpenDayClose}
            tone="ghost"
            size="sm"
            icon={
              <Text aria-hidden style={{ color: tokens.accent, fontFamily: tokens['font-sans'] }}>
                {props.icon('fas fa-moon')}
              </Text>
            }
            testID={part('close-day')}
          />
          {props.closeDayNudged && (
            <>
              <View aria-hidden style={styles.nudgeDotCorner} />
              <Text style={styles.srOnly}>{props.nudgeSaid.day}</Text>
            </>
          )}
        </View>
      )}

      {moreOffered && (
        <View style={styles.nudgeHost} dataSet={props.moreOpen ? { planPopoverOpen: '' } : undefined}>
          <Pressable
            role="button"
            accessibilityLabel={props.labels.more}
            accessibilityState={{ expanded: props.moreOpen }}
            onPress={props.onToggleMore}
            style={styles.moreButton}
            dataSet={{ tip: props.labels.more }}
            testID={part('more')}
          >
            <Text style={styles.moreGlyph} aria-hidden>
              {props.icon('fas fa-ellipsis')}
            </Text>
          </Pressable>
          {moreNudged && (
            <>
              <View aria-hidden style={styles.nudgeDotCorner} />
              <Text style={styles.srOnly}>{props.nudgeSaid.more}</Text>
            </>
          )}

          {props.moreOpen && (
            <View style={styles.popover} dataSet={{ planPopoverPanel: '' }} testID={part('more-panel')}>
              {weekGroupOffered && (
                <View style={styles.group}>
                  <Text style={styles.caption}>{props.labels.moreWeek}</Text>

                  {props.bookend.openOffered && (
                    <Pressable
                      role="menuitem"
                      onPress={props.onOpenWeekOpen}
                      style={(state) => [styles.action, state.hovered && styles.actionHovered]}
                      testID={part('week-open')}
                    >
                      <Text style={styles.actionGlyph} aria-hidden>
                        {props.icon('fas fa-bookmark')}
                      </Text>
                      <Text style={styles.actionText}>{props.labels.weekOpen}</Text>
                      {props.bookend.openNudge && (
                        <>
                          <View aria-hidden style={styles.nudgeDotInline} />
                          <Text style={styles.srOnly}>{props.nudgeSaid.weekOpen}</Text>
                        </>
                      )}
                    </Pressable>
                  )}

                  {props.bookend.closeOffered && (
                    <Pressable
                      role="menuitem"
                      onPress={props.onOpenWeekClose}
                      style={(state) => [styles.action, state.hovered && styles.actionHovered]}
                      testID={part('week-close')}
                    >
                      <Text style={styles.actionGlyph} aria-hidden>
                        {props.icon('fas fa-moon')}
                      </Text>
                      <Text style={styles.actionText}>{props.labels.weekClose}</Text>
                      {props.bookend.closeNudge && (
                        <>
                          <View aria-hidden style={styles.nudgeDotInline} />
                          <Text style={styles.srOnly}>{props.nudgeSaid.weekClose}</Text>
                        </>
                      )}
                    </Pressable>
                  )}

                  {props.bookend.lastOffered && (
                    <Pressable
                      role="menuitem"
                      onPress={props.onOpenWeekCloseLast}
                      style={(state) => [styles.action, state.hovered && styles.actionHovered]}
                      testID={part('week-close-last')}
                    >
                      <Text style={styles.actionGlyph} aria-hidden>
                        {props.icon('fas fa-moon')}
                      </Text>
                      <Text style={styles.actionText}>{props.labels.weekCloseLast}</Text>
                      {props.bookend.lastNudge && (
                        <>
                          <View aria-hidden style={styles.nudgeDotInline} />
                          <Text style={styles.srOnly}>{props.nudgeSaid.weekLast}</Text>
                        </>
                      )}
                    </Pressable>
                  )}
                </View>
              )}

              {props.weekHides && (
                <View style={[styles.group, weekGroupOffered && styles.groupWithRule]}>
                  <Text style={styles.caption}>{props.labels.moreView}</Text>

                  <Pressable
                    role="menuitemcheckbox"
                    accessibilityState={{ checked: props.weekOpen }}
                    // `weekOpen` is real state now — `PlanHeadHost.tsx`'s own
                    // `WEEK_KEY`/`storedWeek()`/`rememberWeek()` (batch 13e),
                    // matching `plan.blade.php:589`'s `aria-pressed="false"`
                    // default at load and `planner.js:141-143`'s "ONLY THE
                    // OPENING CASE IS APPLIED AT LOAD".
                    onPress={props.onToggleWeek}
                    style={(state) => [styles.action, state.hovered && styles.actionHovered]}
                    testID={part('week-toggle')}
                  >
                    <Text style={[styles.actionGlyph, props.weekOpen && styles.actionTextOn]} aria-hidden>
                      {props.icon('fas fa-calendar-week')}
                    </Text>
                    <Text style={[styles.actionText, props.weekOpen && styles.actionTextOn]}>{props.labels.weekFull}</Text>
                  </Pressable>
                </View>
              )}
            </View>
          )}
        </View>
      )}

      <View role="group" accessibilityLabel={props.labels.zoomGroup} style={styles.zoomGroup} testID={part('zoom')}>
        <Pressable
          role="button"
          disabled={props.zoomOutDisabled}
          accessibilityLabel={props.labels.zoomOut}
          dataSet={{ tip: props.labels.zoomOut }}
          onPress={props.onZoomOut}
          style={[styles.zoomButton, props.zoomOutDisabled && styles.zoomButtonDisabled]}
          testID={part('zoom-out')}
        >
          <Text style={styles.zoomGlyph}>{props.icon('fas fa-magnifying-glass-minus')}</Text>
        </Pressable>
        <Pressable
          role="button"
          disabled={props.zoomInDisabled}
          accessibilityLabel={props.labels.zoomIn}
          dataSet={{ tip: props.labels.zoomIn }}
          onPress={props.onZoomIn}
          style={[styles.zoomButton, props.zoomInDisabled && styles.zoomButtonDisabled]}
          testID={part('zoom-in')}
        >
          <Text style={styles.zoomGlyph}>{props.icon('fas fa-magnifying-glass-plus')}</Text>
        </Pressable>
      </View>
    </View>
  );
}
