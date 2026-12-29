/**
 * The day stepper — the Tier A twin of `plan.blade.php:221-295`'s
 * `.tasks-plan-stepper`: back arrow, the day heading (a control since phase
 * 10 — it opens a jump-to-date popover), forward arrow, and "Today" when the
 * day on screen is not today.
 *
 * ⚠️ PREV / NEXT / TODAY ARE REAL, ⌘-CLICKABLE LINKS, NEVER BUTTONS —
 * `plan.blade.php`'s own words, restated on `MineCalendarNav.tsx`'s top
 * docblock for the identical shape: "nothing about this page is state the
 * browser holds, so moving day is an ADDRESS." Tier A cannot build one
 * itself (`packages/ui/primitives.tsx`'s own `href` docblock: a `Pressable`
 * wired to both `href` and `onPress` navigates twice), so every one of the
 * three crosses through `renderLink` — the same injection `MineCalendarNav`
 * already uses for its own prev/next/current triple.
 *
 * ⚠️ THE JUMP POPOVER'S DATE INPUT IS THE HOST'S, NEVER THIS FILE'S.
 * `@piju/ui`'s `TextInput` has no `type="date"` and Tier A may not reach the
 * DOM — `HabitsView.tsx`'s own `renderPauseDateInput` is the precedent this
 * file's `renderDayInput` copies verbatim: a native `<input type="date">`,
 * built and wired (`onChange`, the Enter-to-submit) by the web container,
 * handed back as a finished node this file only places.
 *
 * ⚠️ OPEN/CLOSE IS THE HOST'S STATE, NOT THIS FILE'S — the same split
 * `PopoverField.tsx` documents at length: Escape and an outside click are a
 * `document` question and Tier A may not ask it. `jumpOpen`/`onToggleJump`
 * are read-and-called only; nothing here owns a `useState`.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface PlanStepperLinkOptions {
  accessibilityLabel?: string;
  title?: string;
  testID?: string;
}

export interface PlanStepperLabels {
  /** `app.previous_day`. */
  previousDay: string;
  /** `app.next_day`. */
  nextDay: string;
  /** `app.today` — the "Today" link's own visible word (`plan.blade.php:278`). */
  today: string;
  /** `app.plan_jump` — the day heading's `title`/`aria-haspopup` target AND the popover form's own label. */
  jump: string;
  /** `app.plan_jump_go` — the popover's submit button. */
  jumpGo: string;
}

export interface PlanStepperProps {
  /** `$calendar->label()` — "Monday 31 August 2026", already locale-formatted. */
  dayLabel: string;
  previousHref: string;
  nextHref: string;
  /** `null` on today — `plan.blade.php:277`'s own `@unless ($isToday)`, which hides the link entirely rather than disabling it. */
  todayHref: string | null;
  labels: PlanStepperLabels;
  /** Whether the jump-to-date popover is open. Owned by the host — see this file's own top docblock. */
  jumpOpen: boolean;
  onToggleJump: () => void;
  /** `Y-m-d` — the date input's starting value. */
  shownDay: string;
  /** A real `<input type="date">`, supplied by the web container — see this file's own top docblock. */
  renderDayInput: (field: { defaultValue: string; testID: string }) => React.ReactNode;
  /** The popover's "Go" press. The host reads whatever the injected date input's own `onChange` last recorded. */
  onJumpGo: () => void;
  renderLink: (href: string, content: React.ReactNode, options?: PlanStepperLinkOptions) => React.ReactNode;
  /** `(glyph: string) => ReactNode` — Tier A draws no Font Awesome tag of its own. */
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

export function PlanStepper(props: PlanStepperProps): React.ReactElement {
  const tokens = useTokens();

  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  const styles = StyleSheet.create({
    // `.tasks-plan-stepper` — `app.css:13444-13448`: a tight row, `gap: .35rem` = 5.6.
    row: { flexDirection: 'row', alignItems: 'center', gap: 5.6 },
    // `.nl-btn-ghost.nl-btn-sm`, icon-only — `MineCalendarNav.tsx`'s own `navButton`
    // is the identical idiom for an icon-only ghost nav arrow.
    navButton: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
    navGlyph: { fontFamily: tokens['font-sans'], fontSize: 12, color: tokens.ink },
    // `.tasks-plan-day` — `app.css:13667-13682`: no border, no background, bold, centred, `min-width: 11rem` = 176.
    dayButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      minWidth: 176,
      justifyContent: 'center',
      paddingHorizontal: 3.2,
    },
    dayLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      fontWeight: '600',
      color: tokens.ink,
      textAlign: 'center',
    },
    // `.tasks-plan-day-caret` — `app.css:13691-13692`: `.6rem` = 9.6, faint.
    caret: { fontFamily: tokens['font-sans'], fontSize: 9.6, color: tokens.faint },
    // "Today" — `.nl-btn-ghost.nl-btn-sm` WITH a visible label, `ui/system/Button.tsx`'s
    // own measured ghost/sm metrics (paddingBlock 7 / paddingInline 13 / radius 8 /
    // fontSize 12.5 / weight 700 / lineHeight 16.4) copied rather than imported,
    // because `Button` is `Pressable`-only and this is a real link.
    todayPill: {
      paddingVertical: 7,
      paddingHorizontal: 13,
      borderRadius: 8,
    },
    todayText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      fontWeight: '700',
      lineHeight: 16.4,
      color: tokens.ink,
    },
    // The jump popover — `.tasks-picker-panel.tasks-plan-jump` (`app.css:13699`):
    // `min-width: min(240px, 92vw)`, the viewport-relative half dropped per
    // `MineColumnMenu.tsx`'s own precedent (`@piju/ui` styles take no `min()`).
    popoverWrap: { position: 'relative' },
    popover: {
      position: 'absolute',
      top: '100%',
      left: 0,
      marginTop: 4,
      minWidth: 240,
      zIndex: 30,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 10,
      padding: 8,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: 0.14,
      shadowRadius: 30,
    },
    // `.tasks-plan-jump-form` — `app.css:13701-13705`: column, `gap: .35rem` = 5.6.
    jumpForm: { flexDirection: 'column', gap: 5.6 },
    jumpLabel: { fontFamily: tokens['font-sans'], fontSize: 11.5, fontWeight: '600', color: tokens.muted },
    jumpGoButton: {
      alignSelf: 'flex-start',
      backgroundColor: tokens.accent,
      paddingVertical: 7,
      paddingHorizontal: 13,
      borderRadius: 8,
    },
    jumpGoText: { fontFamily: tokens['font-sans'], fontSize: 12.5, fontWeight: '700', lineHeight: 16.4, color: tokens['on-accent'] },
  });

  return (
    <View style={styles.row} testID={props.testID}>
      {props.renderLink(
        props.previousHref,
        <Text style={styles.navGlyph} aria-hidden>
          {props.icon('fas fa-chevron-left')}
        </Text>,
        { accessibilityLabel: props.labels.previousDay, title: props.labels.previousDay, testID: part('prev') }
      )}

      <View style={styles.popoverWrap} dataSet={props.jumpOpen ? { planPopoverOpen: '' } : undefined}>
        <Pressable
          role="button"
          accessibilityLabel={props.labels.jump}
          accessibilityState={{ expanded: props.jumpOpen }}
          onPress={props.onToggleJump}
          style={styles.dayButton}
          title={props.labels.jump}
          testID={part('day')}
        >
          <Text style={styles.dayLabel} numberOfLines={1}>
            {props.dayLabel}
          </Text>
          <Text style={styles.caret} aria-hidden>
            {props.icon('fas fa-chevron-down')}
          </Text>
        </Pressable>

        {props.jumpOpen && (
          <View style={styles.popover} dataSet={{ planPopoverPanel: '' }} testID={part('jump-panel')}>
            <View style={styles.jumpForm}>
              <Text style={styles.jumpLabel}>{props.labels.jump}</Text>
              {props.renderDayInput({ defaultValue: props.shownDay, testID: part('jump-input') ?? 'plan-jump-input' })}
              <Pressable role="button" onPress={props.onJumpGo} style={styles.jumpGoButton} testID={part('jump-go')}>
                <Text style={styles.jumpGoText}>{props.labels.jumpGo}</Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>

      {props.renderLink(
        props.nextHref,
        <Text style={styles.navGlyph} aria-hidden>
          {props.icon('fas fa-chevron-right')}
        </Text>,
        { accessibilityLabel: props.labels.nextDay, title: props.labels.nextDay, testID: part('next') }
      )}

      {props.todayHref !== null &&
        props.renderLink(
          props.todayHref,
          <View style={styles.todayPill}>
            <Text style={styles.todayText}>{props.labels.today}</Text>
          </View>,
          { testID: part('today') }
        )}
    </View>
  );
}
