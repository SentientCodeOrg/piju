/**
 * The day sheet's masthead: the date line, the headline sentence, one subline
 * and the host's buttons. Tier A.
 *
 * ⚠️ THE BUTTONS ARE A SLOT, NOT PROPS. Add task and Plan with AI are found by
 * document listeners (`[data-quick-add-open]`), and a react-native-web
 * `Pressable` stops the click before any document listener hears it; the host
 * hands in plain Tier B buttons and this file only lays them out.
 */
import React from 'react';
import { StyleSheet, Text, View } from '../../../index';
import { useTokens } from '../../../tokens';

export interface DayHeadProps {
  /** Null → no date line: the web draws it in its top bar. */
  date?: string | null;
  /** "N done this week" — the muted suffix on the date line. */
  doneText?: string | null;
  headline: string;
  /** The glance line, or the server's summary while Today is put away. */
  subline?: string | null;
  actions?: React.ReactNode;
  testID?: string;
}

export function DayHead(props: DayHeadProps): React.ReactElement {
  const tokens = useTokens();
  const text = { fontFamily: tokens['font-sans'], color: tokens.muted };
  const styles = StyleSheet.create({
    head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16 },
    copy: { flexGrow: 1, flexShrink: 1, flexBasis: 320, minWidth: 240, gap: 6 },
    date: { ...text, fontSize: 14, lineHeight: 21, fontWeight: 500 },
    headline: { fontFamily: tokens['font-sans'], fontSize: 34, lineHeight: 39, fontWeight: 700, letterSpacing: -0.68, color: tokens.ink },
    subline: { ...text, fontSize: 16, lineHeight: 24 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, flexShrink: 0, maxWidth: '100%' },
  });

  return (
    <View style={styles.head} testID={props.testID}>
      <View style={styles.copy}>
        {props.date ? (
          <Text style={styles.date} testID={props.testID === undefined ? undefined : `${props.testID}-date`}>
            {props.doneText ? `${props.date} · ${props.doneText}` : props.date}
          </Text>
        ) : null}
        <Text role="heading" aria-level={1} style={styles.headline} testID={props.testID === undefined ? undefined : `${props.testID}-headline`}>{props.headline}</Text>
        {props.subline ? <Text style={styles.subline} testID={props.testID === undefined ? undefined : `${props.testID}-subline`}>{props.subline}</Text> : null}
      </View>
      {props.actions != null && <View style={styles.actions} dataSet={{ homeActions: '' }}>{props.actions}</View>}
    </View>
  );
}
