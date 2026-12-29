/**
 * "This week" — the weekly bookend's opening drawer (Tier A).
 *
 * Up to five sentences about what the week is for, reorderable by two
 * buttons per line — see `PlanWeekHost.tsx` and
 * `resources/views/app/partials/plan-week-open.blade.php` for the feature's
 * own reasoning (why boxes and not a drag, why there is no position field).
 *
 * ⚠️ DOM ORDER IS POSITION, THE VANILLA FILE'S OWN RULE, KEPT HERE TOO. This
 * component draws `lines` in array order and reports a move as two indices;
 * the host is the one that decides what "swap two values" means for a save
 * that replaces the whole list.
 *
 * Tier A: props and callbacks only. No DOM, no transport, no `PijuT`.
 */

import React from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from '@piju/ui';

import { Field } from '@piju/ui/components/system/Field';
import { useTokens } from '@piju/ui/tokens';

export interface PlanWeekOpenLabels {
  title: string;
  lead: string;
  placeholder: string;
  lineLabel: (n: number) => string;
  moveUp: (n: number) => string;
  moveDown: (n: number) => string;
  save: string;
  close: string;
}

export interface PlanWeekOpenModalProps {
  /**
   * The server's own cap for this field, from the service that enforces it.
   *
   * ⚠️ A COURTESY, NOT THE GUARD. `TaskDayCloseService`/`TaskWeekCloseService`
   * truncate whatever arrives regardless, so a browser ignoring this changes
   * nothing about what is stored — it only stops the reader where the server
   * would stop them, instead of losing the tail of a sentence on submit.
   * A literal here would be one more place to remember on the day a cap moves,
   * which is the drift `PlannerController::numbered()` already argues against.
   */
  titleMax: number;
  /** Exactly `TaskWeekCloseService::MAX_INTENTIONS` (5) entries, blanks included. */
  values: readonly string[];
  busy: boolean;
  /**
   * ⚠️ FALSE UNTIL `GET /plan/week/facts` HAS ANSWERED FOR THIS OPEN — see
   * `PlanCloseModal.tsx`'s own `factsReady` docblock. Folded into each line
   * `Field`'s `key` together with {@link fieldVersion} below.
   */
  factsReady: boolean;
  /**
   * ⚠️ A MOVE-GENERATION COUNTER, NOT THE LIVE TEXT. `Field` is uncontrolled
   * (`ui/system/Field.tsx`'s own docblock), so the only way a PROGRAMMATIC
   * value change — the host's own `handleMove` swapping two boxes' text —
   * reaches an already-mounted input is a fresh `key`, forcing a remount
   * that re-applies `defaultValue`. Keying on the value itself (A1) does
   * that on every keystroke too, unmounting the focused `<input>` mid-word.
   * This counter only advances when `onMove` actually swaps something, so
   * typing never touches it.
   */
  fieldVersion: number;
  /**
   * ⚠️ THE SAME POLITE REGION `plan-week-open.blade.php:149` DRAWS
   * (`data-week-said`, key `week_open_moved`) — a move swaps two values,
   * which says nothing to anything that cannot see the boxes. `''` when
   * nothing has moved yet this open.
   */
  movedSaid: string;
  labels: PlanWeekOpenLabels;
  onChangeLine: (index: number, next: string) => void;
  onMove: (index: number, direction: 'up' | 'down') => void;
  onClose: () => void;
  onSave: () => void;
  /** Native hosts: the screen's head carries title and ✕, the screen is the container. See `PlanCloseModal`. */
  bare?: boolean;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

export function PlanWeekOpenModal(props: PlanWeekOpenModalProps): React.ReactElement {
  const tokens = useTokens();

  const bare = props.bare === true;

  const styles = StyleSheet.create({
    container: bare ? { flex: 1 } : {
      backgroundColor: tokens['surface'],
      borderRadius: 16,
      width: 480,
      maxWidth: '100%',
      maxHeight: Platform.select({ web: '90vh', native: '100%' }),
      flexDirection: 'column',
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: tokens['line'],
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBlock: 18,
      paddingInline: 22,
      borderBottomWidth: 1,
      borderBottomColor: tokens['line-soft'],
    },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    title: { fontFamily: tokens['font-sans'], fontSize: 17, lineHeight: 22, fontWeight: '700', color: tokens['ink'] },
    closeButton: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
    // ⚠️ A2 — EXPLICIT, NOT INHERITED. See `PlanCloseModal.tsx`'s own note.
    scroll: {
      flexGrow: 1,
      flexShrink: 1,
      minHeight: 0,
    },
    body: { paddingBlock: 16, paddingInline: 22, gap: 12 },
    lead: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 18, color: tokens['ink-soft'] },
    lineRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    lineField: { flex: 1 },
    moves: { flexDirection: 'column', gap: 2 },
    // Bare: the two stacked buttons are themselves 44 wide, so no slop overlaps.
    moveButton: {
      width: bare ? 44 : 24,
      height: bare ? 34 : 20,
      borderRadius: 4,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: tokens['line-strong'],
    },
    moveButtonDisabled: { opacity: 0.35 },
    // The portable `.uk-hidden-visually` — `PlanCapacity.tsx`'s own copy,
    // repeated here for the move announcement (`plan-week-open.blade.php:149`).
    srOnly: { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden' },
    footer: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 10,
      paddingBlock: 16,
      paddingInline: 22,
      borderTopWidth: 1,
      borderTopColor: tokens['line-soft'],
      // ⚠️ A2 — OPAQUE. See `PlanAtModal.tsx`'s own note on this style.
      backgroundColor: tokens['surface'],
    },
    ghostButton: { paddingBlock: 9, paddingInline: 14, borderRadius: 8 },
    ghostButtonText: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 18, fontWeight: '600', color: tokens['ink-soft'] },
    goButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingBlock: 9,
      paddingInline: 16,
      borderRadius: 8,
      backgroundColor: tokens['accent'],
      opacity: props.busy ? 0.65 : 1,
    },
    goButtonText: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 18, fontWeight: '700', color: tokens['on-accent'] },
  });

  const last = props.values.length - 1;

  return (
    <View style={styles.container} testID={props.testID}>
      {bare ? null : (
        <View style={styles.header}>
          <View style={styles.titleRow}>
            {props.icon('fas fa-bookmark')}
            <Text style={styles.title}>{props.labels.title}</Text>
          </View>
          <Pressable
            style={styles.closeButton}
            onPress={props.onClose}
            accessibilityLabel={props.labels.close}
            testID={props.testID ? `${props.testID}-close` : undefined}
          >
            {props.icon('fas fa-xmark')}
          </Pressable>
        </View>
      )}

      <ScrollView style={styles.scroll} {...(bare ? { automaticallyAdjustKeyboardInsets: true } : null)}>
        <View style={styles.body}>
          <Text style={styles.lead}>{props.labels.lead}</Text>

          {props.values.map((value, index) => {
            const n = index + 1;

            return (
              <View style={styles.lineRow} key={index}>
                <View style={styles.lineField}>
                  <Field
                    key={props.factsReady ? `line-${index}-ready-${props.fieldVersion}` : `line-${index}-loading`}
                    label={props.labels.lineLabel(n)}
                    defaultValue={value}
                    placeholder={props.labels.placeholder}
                    maxLength={props.titleMax}
                    autoComplete="off"
                    onChangeText={(next) => props.onChangeLine(index, next)}
                    testID={props.testID ? `${props.testID}-line-${n}` : undefined}
                  />
                </View>
                <View style={styles.moves}>
                  <Pressable
                    style={[styles.moveButton, index === 0 ? styles.moveButtonDisabled : null]}
                    disabled={index === 0}
                    onPress={() => props.onMove(index, 'up')}
                    accessibilityLabel={props.labels.moveUp(n)}
                    testID={props.testID ? `${props.testID}-line-${n}-up` : undefined}
                  >
                    {props.icon('fas fa-chevron-up')}
                  </Pressable>
                  <Pressable
                    style={[styles.moveButton, index === last ? styles.moveButtonDisabled : null]}
                    disabled={index === last}
                    onPress={() => props.onMove(index, 'down')}
                    accessibilityLabel={props.labels.moveDown(n)}
                    testID={props.testID ? `${props.testID}-line-${n}-down` : undefined}
                  >
                    {props.icon('fas fa-chevron-down')}
                  </Pressable>
                </View>
              </View>
            );
          })}

          <Text style={styles.srOnly} aria-live="polite" testID={props.testID ? `${props.testID}-said` : undefined}>
            {props.movedSaid}
          </Text>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        {bare ? null : (
          <Pressable style={styles.ghostButton} onPress={props.onClose} testID={props.testID ? `${props.testID}-dismiss` : undefined}>
            <Text style={styles.ghostButtonText}>{props.labels.close}</Text>
          </Pressable>
        )}
        <Pressable
          style={styles.goButton}
          onPress={props.onSave}
          disabled={props.busy}
          testID={props.testID ? `${props.testID}-go` : undefined}
        >
          {props.icon('fas fa-bookmark')}
          <Text style={styles.goButtonText}>{props.labels.save}</Text>
        </Pressable>
      </View>
    </View>
  );
}
