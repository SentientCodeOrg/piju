/**
 * "Coming up" — the seven days after today as cells, each naming its first
 * task and how many more, and (Q16) the Next-7-days rows under a Show/Hide.
 * Tier A.
 *
 * ⚠️ IT MEASURES ITS OWN WIDTH, NEVER THE WINDOW'S: at seven 110px cells and
 * their gaps or more it draws seven equal cells; below that, a horizontal
 * `ScrollView` of 128px cells. No snapping — `ScrollViewProps` forwards none.
 *
 * ⚠️ A CELL IS A REAL LINK ON THE WEB (`href`) AND A PRESS WHERE THE HOST HAS
 * NO ROUTER (`onOpenDay`), `SectionHead`'s own rule. An empty day is a dashed
 * "Nothing due" cell and still opens its day.
 *
 * ⚠️ THE ROWS ARE THE HOST'S (`soon.children`) and are not drawn while shut.
 */
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type LayoutEvent } from '../../../index';
import { useTokens } from '../../../tokens';
import { SectionHead } from './SectionHead';

export interface ComingUpDayShape {
  day: string;
  name: string;
  date: string;
  first: string | null;
  firstId: number | null;
  more: string | null;
  href: string;
}

export interface ComingUpShape {
  heading: string;
  week: { label: string; href: string };
  days: ComingUpDayShape[];
  /** The soonest task of the week, and the day and time it holds now (what an undo posts back). */
  pull: { label: string; taskId: number; day: string; time: string | null } | null;
}

export interface ComingUpProps {
  data: ComingUpShape;
  none: string;
  /** Q16: the Next-7-days rows under a Show/Hide. Absent draws the strip alone. */
  soon?: { heading: string; count: number | null; open: boolean; onToggle: () => void; showLabel: string; hideLabel: string; children: React.ReactNode } | null;
  onOpenDay?: (day: string) => void;
  onWeek?: () => void;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

const CELL = 110;
const GAP = 10;
const SCROLL_CELL = 128;

export function ComingUp(props: ComingUpProps): React.ReactElement {
  const tokens = useTokens();
  const [width, setWidth] = useState<number | null>(null);
  const wide = width !== null && width >= 7 * CELL + 6 * GAP;
  const font = { fontFamily: tokens['font-sans'] };
  const styles = StyleSheet.create({
    section: { gap: 14 },
    row: { flexDirection: 'row', gap: GAP, paddingBottom: 4 },
    cell: { minHeight: 104, gap: 8, padding: 12, borderRadius: 12, borderWidth: 1, borderStyle: 'solid', borderColor: tokens.line, backgroundColor: tokens.surface },
    cellWide: { flex: 1, minWidth: 0 },
    cellScroll: { width: SCROLL_CELL },
    cellEmpty: { borderStyle: 'dashed', borderColor: tokens['line-strong'], backgroundColor: tokens.paper },
    top: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 6 },
    name: { ...font, fontSize: 13, lineHeight: 19.5, fontWeight: 600, color: tokens.muted },
    date: { ...font, fontSize: 20, lineHeight: 26, fontWeight: 700, color: tokens.ink },
    first: { ...font, fontSize: 13, lineHeight: 17.5, color: tokens['ink-soft'] },
    none: { ...font, fontSize: 13, lineHeight: 17.5, color: tokens.muted },
    more: { ...font, fontSize: 12.5, lineHeight: 18.75, color: tokens.muted, marginTop: 'auto' },
    toggle: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
    toggleHeading: { ...font, flexShrink: 1, fontSize: 13.5, lineHeight: 20, fontWeight: 600, color: tokens.muted },
    toggleCount: { ...font, fontSize: 12, lineHeight: 18, fontWeight: 700, color: tokens.muted },
    toggleSpacer: { flexGrow: 1 },
    toggleText: { ...font, fontSize: 14, lineHeight: 21, fontWeight: 600, color: tokens['accent-deep'] },
    toggleGlyph: { ...font, fontSize: 11, lineHeight: 11, color: tokens['accent-deep'] },
  });

  const cells = props.data.days.map((day) => {
    const empty = day.first === null;

    return (
      <Pressable
        key={day.day}
        style={[styles.cell, wide ? styles.cellWide : styles.cellScroll, empty && styles.cellEmpty]}
        {...(props.onOpenDay === undefined ? { href: day.href } : { onPress: () => props.onOpenDay?.(day.day) })}
        dataSet={{ comingDay: day.day }}
        testID={props.testID === undefined ? undefined : `${props.testID}-day-${day.day}`}
      >
        <View style={styles.top}>
          <Text style={styles.name}>{day.name}</Text>
          <Text style={styles.date}>{day.date}</Text>
        </View>
        {empty ? <Text style={styles.none}>{props.none}</Text> : <Text style={styles.first} numberOfLines={3}>{day.first}</Text>}
        {day.more !== null && <Text style={styles.more}>{day.more}</Text>}
      </Pressable>
    );
  });

  return (
    <View
      style={styles.section}
      onLayout={(event: LayoutEvent) => { const measured = event.nativeEvent.layout.width; if (measured > 0) setWidth(measured); }}
      dataSet={{ comingUp: '' }}
      testID={props.testID}
    >
      <SectionHead
        title={props.data.heading}
        link={{ label: props.data.week.label, ...(props.onWeek === undefined ? { href: props.data.week.href } : { onPress: props.onWeek }) }}
        testID={props.testID === undefined ? undefined : `${props.testID}-head`}
      />

      {wide ? <View style={styles.row}>{cells}</View> : <ScrollView horizontal><View style={styles.row}>{cells}</View></ScrollView>}

      {props.soon != null && (
        <View>
          <Pressable
            style={styles.toggle}
            role="button"
            accessibilityState={{ expanded: props.soon.open }}
            onPress={props.soon.onToggle}
            dataSet={{ soonToggle: '' }}
            testID={props.testID === undefined ? undefined : `${props.testID}-toggle`}
          >
            <Text style={styles.toggleHeading}>{props.soon.heading}</Text>
            {props.soon.count !== null && <Text style={styles.toggleCount}>{props.soon.count}</Text>}
            <View style={styles.toggleSpacer} />
            <Text style={styles.toggleText}>{props.soon.open ? props.soon.hideLabel : props.soon.showLabel}</Text>
            <Text style={styles.toggleGlyph} aria-hidden>{props.icon(props.soon.open ? 'fas fa-chevron-up' : 'fas fa-chevron-down')}</Text>
          </Pressable>
          {props.soon.open && props.soon.children}
        </View>
      )}
    </View>
  );
}
