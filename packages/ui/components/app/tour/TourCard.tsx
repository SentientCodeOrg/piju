/** One card of the first-run walkthrough: what this place is, and the way on. Tier A — the host owns the spotlight, the position and the keyboard. */
import React from 'react';
import { StyleSheet, Text, View } from '../../../index';
import { useTokens } from '../../../tokens';
import { Button } from '../../system/Button';

export interface TourCardProps {
  titleId: string;
  bodyId: string;
  title: string;
  body: string;
  /** "2 of 8". */
  progress: string;
  /** The one way on: the next card, or on the last one its own act. */
  next: { label: string; onPress: () => void };
  back?: { label: string; onPress: () => void };
  /** Leave without the rest — "Skip tour", or "Finish" on the last card. */
  leave: { label: string; onPress: () => void };
  testID?: string;
}

export function TourCard(props: TourCardProps): React.ReactElement {
  const tokens = useTokens();
  const styles = StyleSheet.create({
    card: { gap: 8, padding: 20, backgroundColor: tokens.surface },
    progress: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 18, color: tokens.muted },
    title: { fontFamily: tokens['font-sans'], fontSize: 17, lineHeight: 24, fontWeight: 700, color: tokens.ink },
    body: { fontFamily: tokens['font-sans'], fontSize: 14, lineHeight: 21, color: tokens['ink-soft'] },
    foot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 8 },
    way: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  });
  const testID = props.testID ?? 'tour';

  return (
    <View style={styles.card}>
      <Text style={styles.progress}>{props.progress}</Text>
      <Text id={props.titleId} role="heading" aria-level={2} style={styles.title}>{props.title}</Text>
      <Text id={props.bodyId} style={styles.body}>{props.body}</Text>
      <View style={styles.foot}>
        <Button tone="ghost" label={props.leave.label} onPress={props.leave.onPress} testID={`${testID}-leave`} />
        <View style={styles.way}>
          {props.back ? <Button tone="ghost" label={props.back.label} onPress={props.back.onPress} testID={`${testID}-back`} /> : null}
          <Button label={props.next.label} onPress={props.next.onPress} testID={`${testID}-next`} />
        </View>
      </View>
    </View>
  );
}
