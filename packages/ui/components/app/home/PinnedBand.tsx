/**
 * The "Pinned" band — the reader's pinned tasks, above Home's lists and above
 * My tasks' groups (dev-docs/2026-10-12-simpler-surface-features.md D5, D6).
 *
 * ⚠️ TIER A, NO TRANSPORT. Rows arrive finished: web from the server, desktop
 * and phone from core's `pinnedOf()`. Every press goes up as an id; the host
 * posts `task.flags`.
 *
 * ⚠️ THE COUNTDOWN LIVES HERE AND NOWHERE ELSE (D6): a row with a due date
 * draws "3 days left" / "Due today" / "2 days late" in place of its date chip,
 * from `days` — the host's `daysLeft(due, today)`, positive left, 0 today,
 * negative late. This file asks no clock, so it cannot disagree with the
 * reader's day. The wording arrives as `countdown` (tChoice on the host).
 *
 * ⚠️ HOME DRAWS FIVE AND ENDS THE BAND IN `more` ("See all pinned"): the host
 * caps the rows (the web's server does, desktop slices) and says where the rest
 * are; My tasks passes neither. The row is `HomeTaskRow`, so `data-task-id` and
 * the tick behave as in the lists — and a pinned task is left out of those
 * lists by the host (one row per task id).
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { HomeTaskRow, type HomeTaskRowShape } from './HomeTaskRow';
import { ShowMore } from './ShowMore';

export interface PinnedRow {
  task: HomeTaskRowShape;
  /** `daysLeft(due, today)`; `null` for an undated task, which draws no countdown. */
  days: number | null;
  /** The full due date, for the chip's tooltip. */
  dueTitle?: string;
}

export interface PinnedCountdown {
  /** `days_left` — tChoice over a positive count. */
  left: (days: number) => string;
  /** `due_today_left`. */
  today: string;
  /** `days_late_left` — tChoice over the (positive) days late. */
  late: (days: number) => string;
}

export interface PinnedBandProps {
  /** `pinned_heading` / `home_pinned_heading`. */
  heading: string;
  rows: PinnedRow[];
  countdown: PinnedCountdown;
  /** `home_pinned_all`, and where it goes: the band's last line, for a host that drew only the first few. */
  more?: { label: string; onPress: () => void };
  menuLabel: string | null;
  markCompleteLabel: string;
  icon: (glyph: string) => React.ReactNode;
  onOpenTask: (id: number) => void;
  onOpenParent: (id: number) => void;
  onRowMenu: (id: number) => void;
  onComplete: (id: number) => void;
  renderDue?: (task: HomeTaskRowShape) => React.ReactNode;
  testID?: string;
}

/** The row with its date chip swapped for the countdown (D6). */
function counted(row: PinnedRow, words: PinnedCountdown): HomeTaskRowShape {
  if (row.days === null) {
    return { ...row.task, due: { kind: 'none' }, lateText: null };
  }

  const text = row.days < 0 ? words.late(-row.days) : row.days === 0 ? words.today : words.left(row.days);

  // `lateText: null` — the countdown already says it, and a second pill would too.
  return { ...row.task, due: { kind: 'chip', text, title: row.dueTitle ?? text, overdue: row.days < 0 }, lateText: null };
}

export function PinnedBand(props: PinnedBandProps): React.ReactElement | null {
  const tokens = useTokens();

  if (props.rows.length === 0) {
    return null;
  }

  const styles = StyleSheet.create({
    band: {
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 16,
      paddingVertical: 12,
      paddingHorizontal: 17.6,
      marginBottom: 16,
    },
    heading: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.76,
      lineHeight: 20.64,
      fontWeight: 700,
      color: tokens.ink,
      marginBottom: 4,
    },
  });

  return (
    <View style={styles.band} dataSet={{ pinnedBand: '' }} testID={props.testID}>
      <Text style={styles.heading} role="heading">{props.heading}</Text>

      {props.rows.map((row) => (
        <HomeTaskRow
          key={row.task.rowKey ?? row.task.id}
          task={counted(row, props.countdown)}
          menuLabel={props.menuLabel}
          markCompleteLabel={props.markCompleteLabel}
          icon={props.icon}
          onOpen={props.onOpenTask}
          onOpenParent={props.onOpenParent}
          onRowMenu={props.onRowMenu}
          onComplete={props.onComplete}
          renderDue={props.renderDue}
          testID={props.testID === undefined ? undefined : `${props.testID}-row`}
        />
      ))}

      {props.more !== undefined && <ShowMore showMore={{ text: props.more.label, from: props.rows.length }} onPress={props.more.onPress} testID={props.testID === undefined ? undefined : `${props.testID}-all`} />}
    </View>
  );
}
