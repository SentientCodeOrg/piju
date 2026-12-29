/**
 * One reckoning row — a task's title, its sentence and the verbs the reader
 * can answer it with. The day close's own row, shared with the week close's
 * review step so the two cannot drift.
 *
 * Tier A: props and callbacks only. No DOM, no transport, no `PijuT`.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

/** `snooze` and `someday` are the week review's; the day close never offers them. */
export type PlanCloseVerb = 'done' | 'tomorrow' | 'letgo' | 'snooze' | 'someday';

export interface PlanCloseRowVM {
  taskId: number;
  tenantId?: number | null;
  title: string;
  /** `ReadsDayCloseFacts::row()`'s own url — a real `<a href>`, matching `plan-close.js:433-443`. */
  url: string;
  /** The row's own sentence — planned and/or logged, already joined. '' for a row with nothing to say. */
  said: string;
  /** `[]` for the two "Finished today" lists, which ask nothing. */
  verbs: readonly PlanCloseVerb[];
  /** What the reader decided, once they have. `null` while the row is still open. */
  settled: string | null;
  /** A refusal drawn under this row alone. `null` when there is none. */
  refusal: string | null;
  /** This row's own write in flight — disables its verbs. */
  busy: boolean;
}

export interface PlanCloseRowProps {
  row: PlanCloseRowVM;
  verbLabels: Partial<Record<PlanCloseVerb, string>>;
  /** Native hosts: touch targets reach 44. */
  bare?: boolean;
  onVerb: (taskId: number, verb: PlanCloseVerb, tenantId?: number | null) => void;
  /** Native-only: opens the row's own task. The web keeps the `href` navigation unforked. */
  onOpenRow?: (taskId: number, tenantId?: number | null) => void;
  testID?: string;
}

export function PlanCloseRow({ row, verbLabels, bare, onVerb, onOpenRow, testID }: PlanCloseRowProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    row: {
      borderWidth: 1,
      borderColor: row.refusal !== null ? tokens['brick'] : tokens['line'],
      borderRadius: 8,
      padding: 10,
      gap: 6,
    },
    // ⚠️ A4 — A REAL LINK'S OWN WRAPPER, `href`-ONLY, NO `onPress` — the
    // same shape `ui/app/NoteListRow.tsx` uses (`primitives.tsx`'s own
    // `href` docblock): a same-app destination with nothing else bound to
    // the click needs no `onPress` to fight the anchor's own navigation.
    rowTitleLink: { alignSelf: 'stretch' },
    rowTitle: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 18, fontWeight: '600', color: tokens['ink'] },
    rowSaid: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 16, color: tokens['muted'] },
    rowSettled: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 16, color: tokens['forest-ink'] },
    rowRefusal: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 16, color: tokens['brick-ink'] },
    verbs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
    verbButton: {
      paddingBlock: 6,
      paddingInline: 10,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: tokens['line-strong'],
      ...(bare ? { minHeight: 44, justifyContent: 'center' as const } : null),
    },
    verbButtonText: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 16, fontWeight: '600', color: tokens['ink-soft'] },
  });

  return (
    <View style={styles.row} testID={testID ? `${testID}-row-${row.taskId}` : undefined}>
      <Pressable
        style={styles.rowTitleLink}
        href={row.url !== '' ? row.url : undefined}
        onPress={onOpenRow ? () => onOpenRow(row.taskId, row.tenantId) : undefined}
        testID={testID ? `${testID}-row-${row.taskId}-title` : undefined}
      >
        <Text style={styles.rowTitle} numberOfLines={2}>
          {row.title}
        </Text>
      </Pressable>
      {row.said !== '' ? <Text style={styles.rowSaid}>{row.said}</Text> : null}
      {row.settled !== null ? <Text style={styles.rowSettled}>{row.settled}</Text> : null}
      {row.refusal !== null ? <Text style={styles.rowRefusal}>{row.refusal}</Text> : null}
      {row.settled === null && row.verbs.length > 0 ? (
        <View style={styles.verbs}>
          {row.verbs.map((verb) => (
            <Pressable
              key={verb}
              style={styles.verbButton}
              disabled={row.busy}
              onPress={() => onVerb(row.taskId, verb, row.tenantId)}
              testID={testID ? `${testID}-row-${row.taskId}-${verb}` : undefined}
            >
              <Text style={styles.verbButtonText}>{verbLabels[verb] ?? verb}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}
