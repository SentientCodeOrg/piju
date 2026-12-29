/**
 * `.tasks-plan-head`'s own three-child row — `plan.blade.php:217-220`: the
 * day stepper left, the capacity line centred, the tools right,
 * `justify-content: space-between`.
 *
 * ⚠️ THREE SLOTS, NOT ONE BIG PROP INTERFACE — `Toolbar.tsx`'s own
 * `pickers`/`search`/`viewTool` precedent: `PlanStepper`, `PlanCapacity` and
 * `PlanTools` are independently testable components with their own,
 * already-sizeable prop lists, and folding all three into one interface here
 * would only rename every one of their props once. This file draws layout
 * and nothing else.
 *
 * ⚠️ AND IT IS WHY THE BAND HAS EXACTLY THREE CHILDREN — the Blade's own
 * warning, restated: a fourth slot would spread four things evenly across
 * `space-between` and move the capacity line off-centre. The run presence
 * line (`plan.blade.php:644`) and the week strip (`:661`) are the CHROME's
 * siblings, not this row's — `PlanHeadHost` places them outside this
 * component, never inside it.
 *
 * ⚠️ `raised` PUTS THIS ROW ABOVE WHAT FOLLOWS IT ON THE PAGE, NOT ABOVE ITS
 * OWN CHILDREN — REPRODUCED: pressing `PlanTools`'s ⋯ (or `PlanStepper`'s
 * day heading) opened a popover whose lower half painted invisible, cut by
 * a clean edge exactly where this row ends. `@piju/ui`'s `View` is
 * `position: relative; z-index: 0` on every node, so `PlanTools`'/
 * `PlanStepper`'s own `zIndex: 30` popovers are trapped inside THEIR OWN
 * stacking context — raising them higher cannot escape it, only raising an
 * ANCESTOR both share with the backlog/clock row that follows this one
 * (`PlanHeadHost.tsx`'s "chrome" column) can. `MineBoardColumn.tsx`'s own
 * `raised`/`headRaised` pair is the precedent this file follows rather than
 * inventing a new shape: raise the row ONLY WHILE A POPOVER IS OPEN, never
 * unconditionally — the same scoping `raised` has there (threaded from
 * `onMenuOpenChange`, never just left on). An always-raised head would sit
 * above page chrome that has its own reasons to paint over a CLOSED head (a
 * sticky masthead, another screen's modal) for no popover actually open to
 * protect — a fix with no failure case attached is a fix nobody can reason
 * about later. `zIndex: 1` is enough to clear a `z-index: 0` sibling, the
 * same headroom `MineBoardColumn.tsx`'s own `headRaised` uses against
 * `cardsArea`.
 */

import React from 'react';
import { StyleSheet, View } from '@piju/ui';

export interface PlanHeadProps {
  stepper: React.ReactNode;
  capacity: React.ReactNode;
  tools: React.ReactNode;
  /**
   * Either child popover is open — `PlanStepper`'s jump popover or
   * `PlanTools`'s ⋯ panel — and this row must paint above the backlog/clock
   * row that follows it in the page. See this file's own top docblock's
   * `raised` paragraph. `false`/absent leaves this row at its default,
   * unraised stacking.
   */
  raised?: boolean;
  testID?: string;
}

export function PlanHead(props: PlanHeadProps): React.ReactElement {
  const styles = StyleSheet.create({
    // `.tasks-plan-head` — `app.css:13436-13442`: wrapping row, space-between,
    // `gap: .5rem .9rem` = 8/14.4.
    head: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      rowGap: 8,
      columnGap: 14.4,
    },
    // Raises this row above the backlog/clock row that follows it on the
    // page while `raised` is true — see this file's own top docblock.
    headRaised: {
      zIndex: 1,
    },
  });

  return (
    <View style={[styles.head, props.raised === true && styles.headRaised]} testID={props.testID}>
      {props.stepper}
      {props.capacity}
      {props.tools}
    </View>
  );
}
