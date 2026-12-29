/**
 * The steps under a Focus task's title — `.tasks-focus-steps` in
 * `resources/views/app/focus.blade.php`: a small uppercase head
 * (`labels.steps`) over a plain list of OPEN sub-tasks, each one a whole-row
 * button that ticks and unticks in place.
 *
 * ⚠️ WHY THIS IS A LEAF SEPARATE FROM `FocusView`. The Blade page's own
 * comment names this block "the point of showing a parent" — a task with
 * steps reads as a ramp rather than a wall — and it is drawn nowhere else on
 * the page, so it gets its own file the way `DayHeading` and `ActivityRow`
 * did for Activity: one shape, one leaf.
 *
 * ⚠️ RENDERS NOTHING WHEN `steps` IS EMPTY, RATHER THAN TRUSTING THE CALLER
 * TO CHECK FIRST. `FocusView` never wraps this in its own `steps.length > 0`
 * guard for exactly that reason — Blade's own `@if ($steps->isNotEmpty())`
 * is the one fact this component owns, not a branch `FocusView` has to repeat.
 *
 * ⚠️ A STEP TICKS BOTH WAYS, AND THE PRESS NEVER REMOVES THE ROW. `doneSteps`
 * only changes how a step is DRAWN (struck, the checked glyph) — the step
 * stays in the list either way, because the second press on a struck row is a
 * REOPEN, never a repeat of the first (`.tasks-focus-step` keeps its
 * `data-focus-step` and its click handler after `.is-done` lands, per
 * `focus.js`). `onStep(id, done)` hands back the state the row was drawn in
 * WHEN PRESSED, so the container knows which of the two writes to make
 * without this file knowing either endpoint's URL.
 *
 * ⚠️ THE WHOLE ROW IS THE TARGET, NOT THE 12PX BOX — `.tasks-focus-step`'s own
 * comment: this is a page somebody may have open precisely because fine motor
 * aim and sustained attention are expensive today, so the `Pressable` wraps
 * the glyph and the title together rather than putting `onStep` on the glyph
 * alone.
 *
 * ⚠️ `disabled` STOPS THE PRESS AT THE PRIMITIVE. `busySteps` marks a step
 * with a write in flight; `@piju/ui`'s `Pressable` forwards `disabled` to
 * react-native-web, which is what actually withholds the click — this file
 * only has to look the part (a duller row) and say so to a screen reader
 * (`accessibilityState.disabled`).
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import type { FocusStep } from './FocusView';

export interface StepListProps {
  steps: FocusStep[];
  /** Step ids ticked since the page arrived — drawn struck, box checked. */
  doneSteps: readonly number[];
  /** Step ids with a write in flight — drawn disabled. */
  busySteps: readonly number[];
  icon: (glyph: string) => React.ReactNode;
  /** `done` is the row's state ON SCREEN when pressed: true means the press is a reopen. */
  onStep: (id: number, done: boolean) => void;
  /** `labels.steps` — the head, "Steps". */
  label: string;
}

export function StepList(props: StepListProps): React.ReactElement | null {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    root: {
      marginTop: 28,
    },
    head: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
      textTransform: 'uppercase',
      letterSpacing: 0.48,
      marginBottom: 8,
      lineHeight: 18,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 9.6,
      paddingBlock: 8,
      paddingInline: 6.4,
      borderRadius: 8,
      width: '100%',
    },
    // `.tasks-focus-step:hover { background: var(--surface-2); }` (`app.css:22408`).
    rowHovered: {
      backgroundColor: tokens['surface-2'],
    },
    // ⚠️ `lineHeight: 14` on the glyph, or the ROW grows: Hanken's own line
    // box at 14px is ~18, which plus the 3.2px nudge overtops the title's
    // 18.4 and made every step 37.2px against Blade's 34.4 (measured
    // 2026-09-06). Font Awesome's box was 14 in Blade; this pins it.
    glyph: {
      fontFamily: tokens['font-sans'],
      lineHeight: 14,
      marginTop: 3.2,
      color: tokens.faint,
    },
    glyphDone: {
      color: tokens.forest,
    },
    // ⚠️ `lineHeight: 18.4` — Blade's `<button>` drew the title at
    // `15.2px/normal` (≈18.4 line) inside 8px padding for a 34.4px row; this
    // component's own `normal` had inflated to 22.8, 4.4px too tall per row
    // (G5, `scratchpad/focus-visual-gaps.md`).
    title: {
      flex: 1,
      fontFamily: tokens['font-sans'],
      fontSize: 15.2,
      color: tokens['ink-soft'],
      lineHeight: 18.4,
    },
    titleDone: {
      color: tokens.muted,
      textDecorationLine: 'line-through',
    },
  });

  if (props.steps.length === 0) {
    return null;
  }

  return (
    <View style={styles.root} testID="focus-steps">
      <Text style={styles.head} testID="focus-steps-head">
        {props.label}
      </Text>

      {props.steps.map((step) => {
        const done = props.doneSteps.includes(step.id);
        const busy = props.busySteps.includes(step.id);

        return (
          <Pressable
            key={step.id}
            role="button"
            accessibilityLabel={step.title}
            accessibilityState={{ checked: done, disabled: busy }}
            disabled={busy}
            onPress={() => props.onStep(step.id, done)}
            style={({ hovered }) => [styles.row, hovered && styles.rowHovered]}
            testID={`focus-step-${step.id}`}
          >
            <Text style={[styles.glyph, done && styles.glyphDone]}>
              {props.icon(done ? 'fas fa-square-check' : 'far fa-square')}
            </Text>
            <Text style={[styles.title, done && styles.titleDone]}>{step.title}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
