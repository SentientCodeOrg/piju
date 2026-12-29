/**
 * What is drawn INSIDE a "Today" row, whichever branch `TodayRow` decided
 * the row itself is — the Tier A twin of `app.partials.home-today-row-body`.
 * Its own file for the reason the Blade partial gives itself: the row
 * around it has four shapes (a plain wrapper for a task, a pressable one for
 * a meeting, a real anchor for a task-linked block, an inert wrapper for
 * anything with nowhere to go) and the clock, the kind glyph, the done tick
 * and the repeat mark are identical in all four.
 *
 * ⚠️ THE TITLE IS A PRESSABLE ONLY ON A TASK ROW, a plain `<Text>` on the
 * other three — `home-today-row-body.blade.php`'s own rule: a task's title
 * is `<button data-open-task>` (phase 9c — it peeks at the drawer instead of
 * navigating), and everything else on this card is either its own press
 * target one level up (`TodayRow`'s branch wrapper) or nothing at all.
 * `onOpenTask` is called only for that one branch.
 *
 * ⚠️ `data-open-task`/`data-task-title` RIDE WITH THE TITLE BUTTON, unchanged
 * from Blade — the second is what `drawnAs()` (`task-drawer.js`) used to find
 * inside a `[data-task-id]` row to re-title it after a rename in the panel,
 * because this card had no other way to hear about one.
 *
 * ⚠️ THAT MECHANISM IS GONE AND ITS JOB IS DONE DIFFERENTLY — round 5,
 * 2026-09-18, deleted `task-drawer.js`. Nothing patches this span's text any
 * more: `TaskPanelHost.tsx:1208` dispatches `tasks:task-updated` on every
 * landed fetch, `web/app/home/useLive.ts` listens for it, and the screen
 * re-asks — so the new name arrives as props on an ordinary re-render rather
 * than as a written-over text node. The attribute itself is NOT dead weight:
 * `web/menu/row.ts:5628-5632` still reads `[data-task-title]` to place the
 * done tick beside a block's title. What no longer exists is a re-titler,
 * and nothing needs one.
 *
 * ⚠️ THE DONE TICK CARRIES `accessibilityLabel`, NOT `aria-hidden` — it is
 * the only thing on the row saying a block is finished. THE REPEAT MARK
 * CARRIES NEITHER: Blade gives it a bare `title` tooltip and nothing else,
 * and this file reproduces that asymmetry rather than "fixing" it, because
 * doing so would be a second, undocumented behaviour change riding along
 * with the port.
 *
 * ⚠️ TIER A. No `fetch`, no `window`, no `document`, no timers.
 */

import React from 'react';
import { Pressable, StyleSheet, Text } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface TodayRowBodyShape {
  /** Already formatted `H:i` by the server — `TodayPlanCard::build()`'s own `sprintf('%02d:%02d', …)`. Never reformatted here. */
  time: string;
  /** The reader's own 12h/24h face of `time`; drawn when present, else `time`. */
  label?: string;
  /** `HomeScreen::todayGlyph()` — already resolved server-side, a bare Font Awesome name (`'fa-hourglass-half'`, `'fa-calendar'`) or `null` for a due-timed task, which draws no kind glyph at all. */
  glyph: string | null;
  done: boolean;
  repeats: boolean;
  /** Non-null only on a task row — decides whether the title is a button or a plain line. */
  taskId: number | null;
  title: string;
}

export interface TodayRowBodyProps {
  row: TodayRowBodyShape;
  timeBlockDoneLabel: string;
  repeatLabel: string;
  icon: (glyph: string) => React.ReactNode;
  /** Fired only when `row.taskId !== null` — the title is the whole of a task row's own press. */
  onOpenTask?: (id: number) => void;
  testID?: string;
}

export function TodayRowBody(props: TodayRowBodyProps): React.ReactElement {
  const tokens = useTokens();
  const { row } = props;

  const styles = StyleSheet.create({
    // `.tasks-today-time` (app.css:13996-14004).
    time: {
      fontFamily: tokens['font-mono'],
      fontSize: 11.84,
      lineHeight: 17.76,
      fontWeight: 700,
      color: tokens.faint,
      minWidth: 40,
      textAlign: 'right',
    },
    // `.tasks-kind-icon` (app.css:12665-12669) — `.72em` of the link's own
    // `.82rem` (13.12px), so ~9.45px.
    kindGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.45,
      lineHeight: 13.12,
      color: tokens.accent,
      marginRight: 4.8,
    },
    // `.tasks-block-done-icon` (app.css:12810-12815).
    doneGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.45,
      lineHeight: 13.12,
      color: tokens.forest,
      marginRight: 4.8,
    },
    // `.tasks-repeat-icon` (app.css:3348-3352).
    repeatGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.28,
      lineHeight: 12.8,
      color: tokens.faint,
      marginRight: 3.52,
    },
    // `.tasks-today-row-title` (app.css:14006-14012) + `button.tasks-today-
    // row-title` (app.css:14023-14033) — one rule, since the button reset
    // otherwise leaves this file's own font declarations to carry the look.
    titleButton: {
      flexShrink: 1,
      minWidth: 0,
    },
    title: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 18.816,
      color: tokens['ink-soft'],
    },
  });

  return (
    <>
      <Text style={styles.time} testID={props.testID === undefined ? undefined : `${props.testID}-time`}>
        {row.label || row.time}
      </Text>

      {row.glyph !== null && (
        <Text style={styles.kindGlyph} aria-hidden>
          {props.icon(`fas ${row.glyph}`)}
        </Text>
      )}

      {row.done && (
        <Text style={styles.doneGlyph} accessibilityLabel={props.timeBlockDoneLabel} testID={props.testID === undefined ? undefined : `${props.testID}-done`}>
          {props.icon('fas fa-check')}
        </Text>
      )}

      {row.repeats && (
        <Text style={styles.repeatGlyph} title={props.repeatLabel}>
          {props.icon('fas fa-rotate')}
        </Text>
      )}

      {row.taskId !== null ? (
        <Pressable
          // ⚠️ A button is its own flex item: without `flexShrink: 1; minWidth: 0` it sizes to the whole title and the line runs past the card.
          style={styles.titleButton}
          onPress={() => props.onOpenTask?.(row.taskId as number)}
          dataSet={{ openTask: String(row.taskId), taskTitle: '' }}
          testID={props.testID === undefined ? undefined : `${props.testID}-title`}
        >
          <Text style={styles.title} numberOfLines={1} title={row.title}>
            {row.title}
          </Text>
        </Pressable>
      ) : (
        <Text style={styles.title} numberOfLines={1} title={row.title} testID={props.testID === undefined ? undefined : `${props.testID}-title`}>
          {row.title}
        </Text>
      )}
    </>
  );
}
