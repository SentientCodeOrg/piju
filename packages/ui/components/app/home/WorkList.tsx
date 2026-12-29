/**
 * One of the two wide work lists at the top of the grid — "Needs you now"
 * (§ `mine.blade.php:218-281`) and "Due soon" (`:301-318`) — one component
 * for both, since they draw the same rows with the same controls and differ
 * only in tone, heading actions and empty state. Copies of this is how the
 * two came to disagree about which of them opens the drawer, the same
 * argument `home-task-row.blade.php`'s own docblock makes about its three
 * card callers.
 *
 * ⚠️ `more` IS "NEEDS YOU NOW"'S OWN — `HomeScreen::needsYou()` is the only
 * bundle that ever sends it; `dueSoon` sends none and this component draws
 * nothing in its place rather than reserving room for a control that never
 * fires. (The shift and review buttons live on the late bar now.)
 *
 * ⚠️ TWO EMPTY STATES, NOT ONE. "Nothing due" is an achievement worth a
 * green line and a check; "nothing in the next seven days" is simply a quiet
 * week and gets a plain sentence — `emptyGlyph` is what tells them apart,
 * and it is `undefined` for `dueSoon`.
 *
 * ⚠️ TIER A.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { HomeTaskRow, type HomeTaskRowShape } from './HomeTaskRow';

export interface WorkListProps {
  heading: string;
  headingId: string;
  tone: 'late' | 'soon';
  glyph: string;
  /** `dueSoon.count` — drawn only when non-empty; `needsYou` never sets this. */
  count?: number | null;
  more?: { href: string; label: string } | null;
  rows: HomeTaskRowShape[];
  /** Subheadings by `row.urgency`. Drawn only when both groups are present: a lone heading adds nothing. */
  groups?: { today: string; overdue: string };
  empty: string | null;
  /** Set only for "Needs you now" — a plain empty sentence otherwise. */
  emptyGlyph?: string;
  menuLabel: string | null;
  markCompleteLabel: string;
  icon: (glyph: string) => React.ReactNode;
  onOpenTask: (id: number) => void;
  onOpenParent: (id: number) => void;
  onRowMenu: (id: number) => void;
  onComplete: (id: number) => void;
  onSeeMore?: (href: string) => void;
  /** No card and no header band: just the rows (the day sheet's Needs-you list and the rows inside its bars). `groups` then heads even a single group. */
  bare?: boolean;
  renderDue?: (task: HomeTaskRowShape) => React.ReactNode;
  testID?: string;
}

export function WorkList(props: WorkListProps): React.ReactElement {
  const tokens = useTokens();
  const late = props.tone === 'late';
  const grouped = props.groups !== undefined
    && (props.bare === true || (props.rows.some((r) => r.urgency === 'today') && props.rows.some((r) => r.urgency === 'overdue')));

  const styles = StyleSheet.create({
    group: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 16.5,
      fontWeight: 700,
      letterSpacing: 0.6,
      textTransform: 'uppercase',
      color: tokens.muted,
      marginTop: 6,
      marginBottom: 2,
      ...(props.bare === true ? { fontSize: 13.5, lineHeight: 20, fontWeight: 600, letterSpacing: 0, textTransform: 'none' as const, marginTop: 0, marginBottom: 4 } : {}),
    },
    // `.tasks-home-card` — the two work lists share the card shell.
    card: {
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 16,
      padding: 17.6,
    },
    /*
      ⚠️ A BAND, NOT A LINE — `.tasks-home-card > .tasks-home-title`
      (app.css:19289). The negative margins are the card's own 17.6px padding
      inverted, so the tint reaches the border on three sides, and the radius is
      the card's 16 minus its 1px border; anything less and the colour stops
      short of the corner, which reads as a mistake rather than as a band.

      ⚠️ AND THE TWO LISTS ARE TOLD APART BY COLOUR, each already the colour it
      uses to mean that: brick is late everywhere in this product, indigo is
      "this is simply what is next". The rows below stay on white, so the card
      still reads as paper with a label on it rather than as a coloured box.
    */
    heading: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8.8,
      marginTop: -17.6,
      marginLeft: -17.6,
      marginRight: -17.6,
      marginBottom: 12,
      paddingVertical: 9.6,
      paddingHorizontal: 17.6,
      borderTopLeftRadius: 15,
      borderTopRightRadius: 15,
      borderBottomWidth: 1,
      borderBottomStyle: 'solid',
      backgroundColor: late ? tokens['brick-tint'] : tokens['accent-tint'],
      borderBottomColor: late ? 'rgba(220, 74, 79, .18)' : tokens.line,
    },
    glyph: {
      width: 26,
      height: 26,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: tokens.surface,
    },
    glyphText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 12.48,
      color: late ? tokens.brick : tokens.muted,
    },
    headingText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.76,
      lineHeight: 20.64,
      fontWeight: 700,
      color: tokens.ink,
    },
    count: {
      minWidth: 22.4,
      paddingVertical: 1.6,
      paddingHorizontal: 7.2,
      borderRadius: 999,
      backgroundColor: tokens['surface-2'],
    },
    countText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 17.28,
      fontWeight: 700,
      textAlign: 'center',
      color: tokens.muted,
    },
    // ⚠️ WRAPS, AND MAY SHRINK: on a phone the three controls are wider than the band, and
    // an unwrapped group ran past the card's right edge (the "Showing 6 of 10" link was cut off).
    actions: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      flexShrink: 1,
      minWidth: 0,
      gap: 8,
      marginLeft: 'auto',
    },
    more: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4.8,
    },
    moreText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17.76,
      fontWeight: 600,
      color: tokens.muted,
    },
    rows: {
      gap: 0,
    },
    empty: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 6.4,
    },
    emptyGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.76,
      lineHeight: 13.76,
      color: tokens.forest,
    },
    emptyText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.76,
      lineHeight: 19.264,
      color: tokens.forest,
    },
    emptyPlain: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 17.92,
      color: tokens.faint,
    },
  });

  const body = props.rows.length > 0 ? (
        <View style={styles.rows} dataSet={{ homeList: props.tone }}>
          {props.rows.map((task, index) => (
            <React.Fragment key={task.rowKey ?? task.id}>
            {grouped && (index === 0 || task.urgency !== props.rows[index - 1].urgency) && (
              <Text role="heading" aria-level={3} style={styles.group} testID={props.testID === undefined ? undefined : `${props.testID}-group-${task.urgency}`}>
                {props.groups?.[task.urgency as 'today' | 'overdue']}
              </Text>
            )}
            <HomeTaskRow
              task={task}
              menuLabel={props.menuLabel}
              markCompleteLabel={props.markCompleteLabel}
              icon={props.icon}
              onOpen={props.onOpenTask}
              onOpenParent={props.onOpenParent}
              onRowMenu={props.onRowMenu}
              onComplete={props.onComplete}
              renderDue={props.renderDue}
              testID={props.testID}
            />
            </React.Fragment>
          ))}
        </View>
      ) : (
        props.empty !== null &&
        (props.emptyGlyph !== undefined ? (
          <View style={styles.empty} testID={props.testID === undefined ? undefined : `${props.testID}-empty`}>
            <Text style={styles.emptyGlyph} aria-hidden>
              {props.icon(props.emptyGlyph)}
            </Text>
            <Text style={styles.emptyText}>{props.empty}</Text>
          </View>
        ) : (
          <Text style={styles.emptyPlain} testID={props.testID === undefined ? undefined : `${props.testID}-empty`}>
            {props.empty}
          </Text>
        ))
      );

  if (props.bare === true) {
    return <View testID={props.testID}>{body}</View>;
  }

  return (
    <View style={styles.card} testID={props.testID}>
      <View style={styles.heading}>
        <View style={styles.glyph} aria-hidden>
          <Text style={styles.glyphText}>{props.icon(props.glyph)}</Text>
        </View>

        <Text role="heading" aria-level={2} id={props.headingId} style={styles.headingText}>
          {props.heading}
        </Text>

        {props.count !== undefined && props.count !== null && (
          <View style={styles.count}>
            <Text style={styles.countText}>{props.count}</Text>
          </View>
        )}

        {props.more != null && (
          <View style={styles.actions}>
            <Pressable style={styles.more} href={props.more.href} testID={props.testID === undefined ? undefined : `${props.testID}-more`}>
              <Text style={styles.moreText}>{props.more.label}</Text>
            </Pressable>
          </View>
        )}
      </View>

      {body}
    </View>
  );
}
