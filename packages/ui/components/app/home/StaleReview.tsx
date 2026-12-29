/** "Still relevant?" — one late task at a time. A plain panel; the host owns the overlay and the index. Tier A. */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from '../../../index';
import { useTokens } from '../../../tokens';

export interface StaleItem { id: number; title: string; where: string | null; meta: string; /** Y-m-d the task is due, for the undo of a reschedule. */ due?: string | null; /** `H:i` the task is due at, put back with the date by the undo. */ time?: string | null }
export type StaleWhen = 'tomorrow' | 'next_week' | 'someday';
export interface StaleReviewLabels {
  title: string; progress: string; reschedule: string; tomorrow: string; nextWeek: string; someday: string;
  done: string; drop: string; skip: string; close: string; empty: string;
}
export interface StaleReviewProps {
  items: StaleItem[];
  index: number;
  labels: StaleReviewLabels;
  onReschedule: (id: number, when: StaleWhen) => void;
  onDone: (id: number) => void;
  onDrop: (id: number) => void;
  onSkip: () => void;
  onClose: () => void;
  busy?: boolean;
  testID?: string;
}

export function StaleReview(props: StaleReviewProps): React.ReactElement {
  const tokens = useTokens();
  const { labels, busy = false } = props;
  const item = props.items[props.index];
  const text = { fontFamily: tokens['font-sans'] };
  const styles = StyleSheet.create({
    panel: { gap: 12, padding: 16 },
    head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    title: { ...text, fontSize: 16, lineHeight: 24, fontWeight: 700, color: tokens.ink },
    muted: { ...text, fontSize: 12.8, lineHeight: 19.2, color: tokens.muted },
    task: { ...text, fontSize: 15, lineHeight: 22.5, fontWeight: 600, color: tokens.ink },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    button: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: tokens.line },
    off: { opacity: 0.5 },
    label: { ...text, fontSize: 13, lineHeight: 19.5, fontWeight: 600, color: tokens.ink },
  });
  const button = (name: string, label: string, press: () => void) => (
    <Pressable key={name} role="button" accessibilityLabel={label} disabled={busy} onPress={press}
      style={busy ? [styles.button, styles.off] : styles.button} dataSet={{ staleAction: name }}>
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={styles.panel} dataSet={{ staleReview: '' }} testID={props.testID}>
      <View style={styles.head}>
        <Text role="heading" aria-level={2} style={styles.title}>{labels.title}</Text>
        {item && <Text style={styles.muted}>{labels.progress.replace(':n', String(props.index + 1)).replace(':total', String(props.items.length))}</Text>}
      </View>
      {item ? (
        <>
          <View>
            <Text style={styles.task}>{item.title}</Text>
            {item.where !== null && <Text style={styles.muted}>{item.where}</Text>}
            <Text style={styles.muted}>{item.meta}</Text>
          </View>
          <Text style={styles.muted}>{labels.reschedule}</Text>
          <View style={styles.row}>
            {button('tomorrow', labels.tomorrow, () => props.onReschedule(item.id, 'tomorrow'))}
            {button('next_week', labels.nextWeek, () => props.onReschedule(item.id, 'next_week'))}
            {button('someday', labels.someday, () => props.onReschedule(item.id, 'someday'))}
          </View>
          <View style={styles.row}>
            {button('done', labels.done, () => props.onDone(item.id))}
            {button('drop', labels.drop, () => props.onDrop(item.id))}
            {button('skip', labels.skip, props.onSkip)}
          </View>
        </>
      ) : (
        <Text style={styles.muted}>{labels.empty}</Text>
      )}
      <View style={styles.row}>{button('close', labels.close, props.onClose)}</View>
    </View>
  );
}
