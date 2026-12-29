/**
 * The ONE late bar of the day sheet: a title, the oldest date, Review and
 * Reschedule, and a Show/Hide over the late rows. Tier A.
 *
 * ⚠️ COLLAPSED BY DEFAULT, AND THE HOST REMEMBERS THE CHOICE — a Tier A view
 * holds no storage. The rows are its CHILDREN and are not drawn while shut, so
 * the row cursor and the booking drag skip them; that is intended.
 *
 * ⚠️ NO `overflow: hidden` ON THE CARD, UNLIKE THE BOARD: a row's date panel
 * opens inside it, and an `overflow` box clips an absolute panel outright. The
 * radius is on the card alone and nothing paints outside it.
 *
 * ⚠️ BRICK ONLY ON THE TITLE ICON; the buttons stay neutral. Review and
 * Reschedule are optional — the desktop has no Review, and neither shows where
 * the host has nothing to open.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from '../../../index';
import { useTokens } from '../../../tokens';

export interface LateBarProps {
  title: string;
  oldest?: string | null;
  review?: { label: string; onPress: () => void } | null;
  shift?: { label: string; onPress: () => void; count: number } | null;
  open: boolean;
  onToggle: () => void;
  showLabel: string;
  hideLabel: string;
  icon: (glyph: string) => React.ReactNode;
  /** The late rows — drawn only while `open`. */
  children?: React.ReactNode;
  testID?: string;
}

export function LateBar(props: LateBarProps): React.ReactElement {
  const tokens = useTokens();
  const font = { fontFamily: tokens['font-sans'] };
  const button = { minHeight: 44, paddingHorizontal: 14, borderRadius: 9, justifyContent: 'center' as const };
  const styles = StyleSheet.create({
    card: { borderRadius: 14, borderWidth: 1, borderStyle: 'solid', borderColor: tokens.line, backgroundColor: tokens.surface },
    head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 16 },
    mark: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: tokens['brick-tint'] },
    markGlyph: { ...font, fontSize: 15, lineHeight: 15, color: tokens['brick-ink'] },
    copy: { flexGrow: 1, flexShrink: 1, flexBasis: 160, minWidth: 160 },
    title: { ...font, fontSize: 15, lineHeight: 21, fontWeight: 700, color: tokens.ink },
    oldest: { ...font, fontSize: 13.5, lineHeight: 20, color: tokens.muted },
    primary: { ...button, backgroundColor: tokens.ink },
    primaryText: { ...font, fontSize: 14, lineHeight: 21, fontWeight: 600, color: tokens.paper },
    plain: { ...button, borderWidth: 1, borderStyle: 'solid', borderColor: tokens['line-strong'], backgroundColor: tokens.surface },
    plainText: { ...font, fontSize: 14, lineHeight: 21, fontWeight: 600, color: tokens.ink },
    toggle: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10 },
    toggleText: { ...font, fontSize: 14, lineHeight: 21, fontWeight: 600, color: tokens['accent-deep'] },
    toggleGlyph: { ...font, fontSize: 11, lineHeight: 11, color: tokens['accent-deep'] },
    rows: { paddingHorizontal: 12, paddingBottom: 8 },
  });

  return (
    <View style={styles.card} dataSet={{ lateBar: '' }} testID={props.testID}>
      <View style={styles.head}>
        <View style={styles.mark} aria-hidden>
          <Text style={styles.markGlyph}>{props.icon('fas fa-clock')}</Text>
        </View>

        <View style={styles.copy}>
          <Text style={styles.title}>{props.title}</Text>
          {props.oldest ? <Text style={styles.oldest}>{props.oldest}</Text> : null}
        </View>

        {props.review != null && (
          <Pressable style={styles.primary} role="button" onPress={props.review.onPress} dataSet={{ homeReview: '' }} aria-haspopup="dialog" testID={props.testID === undefined ? undefined : `${props.testID}-review`}>
            <Text style={styles.primaryText}>{props.review.label}</Text>
          </Pressable>
        )}

        {props.shift != null && (
          <Pressable style={styles.plain} role="button" onPress={props.shift.onPress} dataSet={{ shiftOpen: '', overdue: props.shift.count }} aria-haspopup="dialog" testID={props.testID === undefined ? undefined : `${props.testID}-shift`}>
            <Text style={styles.plainText}>{props.shift.label}</Text>
          </Pressable>
        )}

        <Pressable
          style={styles.toggle}
          role="button"
          accessibilityState={{ expanded: props.open }}
          onPress={props.onToggle}
          dataSet={{ lateToggle: '' }}
          testID={props.testID === undefined ? undefined : `${props.testID}-toggle`}
        >
          <Text style={styles.toggleText}>{props.open ? props.hideLabel : props.showLabel}</Text>
          <Text style={styles.toggleGlyph} aria-hidden>{props.icon(props.open ? 'fas fa-chevron-up' : 'fas fa-chevron-down')}</Text>
        </Pressable>
      </View>

      {props.open && props.children != null && <View style={styles.rows}>{props.children}</View>}
    </View>
  );
}
