/**
 * "Close the day" View (Tier A).
 *
 * The shutdown ritual's drawer — see `PlanCloseHost.tsx` and
 * `resources/views/app/partials/plan-close.blade.php` for the feature's own
 * reasoning. This file draws the reckoning: the streak, the day's totals, the
 * still-running clock (if any), the four row lists and their verbs, the note
 * and the close/save button. Every fetch, every write and the row-settling
 * logic live in the host.
 *
 * ⚠️ SECTIONS ARE OMITTED RATHER THAN HIDDEN — a Tier A component has no
 * `[hidden]` CSS to lean on, and not rendering an empty section is the
 * idiomatic React shape of the same rule the Blade partial states: "a
 * section drawn first and emptied by a script is one that flashes."
 *
 * Tier A: props and callbacks only. No DOM, no transport, no `PijuT`.
 */

import React from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from '@piju/ui';

import { Field } from '@piju/ui/components/system/Field';
import { useTokens } from '@piju/ui/tokens';

import { PlanCloseRow, type PlanCloseRowVM, type PlanCloseVerb } from './PlanCloseRow';

export type { PlanCloseRowVM, PlanCloseVerb };

export interface PlanCloseRunLine {
  /** The server's own sentence — "A clock is still running on X." */
  said: string;
  canStop: boolean;
  /** Either verb's write in flight. */
  busy: boolean;
}

export interface PlanCloseLabels {
  title: string;
  lead: string;
  doneTitle: string;
  groupPlanned: string;
  groupOffplan: string;
  unfinishedTitle: string;
  unreachedTitle: string;
  empty: string;
  noteLabel: string;
  notePlaceholder: string;
  dismiss: string;
  runStop: string;
  runDiscard: string;
  verbDone: string;
  verbTomorrow: string;
  verbLetgo: string;
  close: string;
}

export interface PlanCloseModalProps {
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
  noteMax: number;
  streakText: string;
  /** "Closed at 18:42" — '' before a first close. */
  stateText: string;
  totalsText: string;
  run: PlanCloseRunLine | null;
  doneOnPlan: readonly PlanCloseRowVM[];
  doneOffPlan: readonly PlanCloseRowVM[];
  unfinished: readonly PlanCloseRowVM[];
  unreached: readonly PlanCloseRowVM[];
  empty: boolean;
  noteValue: string;
  /**
   * ⚠️ FALSE UNTIL `GET /plan/close/facts` HAS ANSWERED FOR THIS OPEN. The
   * note `Field` below keys off this rather than off `noteValue` itself —
   * `Field` is uncontrolled (`ui/system/Field.tsx`'s own docblock), so a
   * key that includes the live value forces a remount, and the unmounted
   * `<input>` was still focused, on every keystroke (A1). Keying on
   * `factsReady` instead changes the key exactly once per open — when a day
   * already closed hands over its saved note — and never again for typing.
   */
  factsReady: boolean;
  /** `day_close_confirm`, or `day_close_save` once the day is closed. */
  goLabel: string;
  busy: boolean;
  labels: PlanCloseLabels;
  onChangeNote: (next: string) => void;
  onClose: () => void;
  onGo: () => void;
  onVerb: (taskId: number, verb: PlanCloseVerb, tenantId?: number | null) => void;
  onRunStop: () => void;
  onRunDiscard: () => void;
  /**
   * Native hosts: the screen's own head carries the title and ✕, the screen
   * itself is the container, and touch targets reach 44. Web and desktop
   * never pass it.
   */
  bare?: boolean;
  icon: (glyph: string) => React.ReactNode;
  /**
   * Native-only: opens the row's own task. The web keeps `rowTitleLink`'s
   * `href` navigation unforked — pass this only from a host with somewhere
   * native to send it (`PlanCloseScreen`'s own `onOpenTask`).
   */
  onOpenRow?: (taskId: number, tenantId?: number | null) => void;
  testID?: string;
}

export function PlanCloseModal(props: PlanCloseModalProps): React.ReactElement {
  const tokens = useTokens();

  const bare = props.bare === true;

  const styles = StyleSheet.create({
    container: bare ? { flex: 1 } : {
      backgroundColor: tokens['surface'],
      borderRadius: 16,
      width: 560,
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
    // ⚠️ A2 — EXPLICIT, NOT INHERITED. See `PlanAtModal.tsx`'s own note on
    // this same style: this is the modal it was measured on — the note
    // field's centre landed under the footer because nothing here pinned
    // the scroll area's `flexGrow`/`flexShrink`/`minHeight` against
    // `container`'s `maxHeight: '90vh'`.
    scroll: {
      flexGrow: 1,
      flexShrink: 1,
      minHeight: 0,
    },
    body: { paddingBlock: 16, paddingInline: 22, gap: 12 },
    metaText: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 18, color: tokens['ink-soft'] },
    lead: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 18, color: tokens['ink-soft'] },
    runLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: tokens['gold-tint'],
      borderRadius: 8,
      paddingBlock: 8,
      paddingInline: 10,
    },
    runSaid: { flex: 1, fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 18, color: tokens['gold-ink'] },
    runButton: { width: 26, height: 26, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
    section: { gap: 8 },
    heading: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 18, fontWeight: '700', color: tokens['ink'] },
    subheading: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 16,
      fontWeight: '700',
      color: tokens['muted'],
      textTransform: 'uppercase',
      marginTop: 4,
    },
    emptyText: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 18, color: tokens['muted'] },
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

  const verbLabels = { done: props.labels.verbDone, tomorrow: props.labels.verbTomorrow, letgo: props.labels.verbLetgo };

  const renderRow = (row: PlanCloseRowVM): React.ReactElement => (
    <PlanCloseRow
      key={`${row.tenantId ?? ''}:${row.taskId}`}
      row={row}
      verbLabels={verbLabels}
      bare={bare}
      onVerb={props.onVerb}
      onOpenRow={props.onOpenRow}
      testID={props.testID}
    />
  );

  const anyDone = props.doneOnPlan.length > 0 || props.doneOffPlan.length > 0;

  return (
    <View style={styles.container} testID={props.testID}>
      {bare ? null : (
        <View style={styles.header}>
          <View style={styles.titleRow}>
            {props.icon('fas fa-moon')}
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
          {props.streakText !== '' ? <Text style={styles.metaText}>{props.streakText}</Text> : null}
          {props.stateText !== '' ? <Text style={styles.metaText}>{props.stateText}</Text> : null}
          {props.totalsText !== '' ? <Text style={styles.metaText}>{props.totalsText}</Text> : null}

          {props.run !== null ? (
            <View style={styles.runLine} testID={props.testID ? `${props.testID}-run` : undefined}>
              {props.icon('fas fa-stopwatch')}
              <Text style={styles.runSaid}>{props.run.said}</Text>
              {props.run.canStop ? (
                <>
                  <Pressable
                    style={styles.runButton}
                    onPress={props.onRunStop}
                    disabled={props.run.busy}
                    hitSlop={bare ? 9 : undefined}
                    accessibilityLabel={props.labels.runStop}
                    testID={props.testID ? `${props.testID}-run-stop` : undefined}
                  >
                    {props.icon('fas fa-stop')}
                  </Pressable>
                  <Pressable
                    style={styles.runButton}
                    onPress={props.onRunDiscard}
                    disabled={props.run.busy}
                    hitSlop={bare ? 9 : undefined}
                    accessibilityLabel={props.labels.runDiscard}
                    testID={props.testID ? `${props.testID}-run-discard` : undefined}
                  >
                    {props.icon('fas fa-xmark')}
                  </Pressable>
                </>
              ) : null}
            </View>
          ) : null}

          <Text style={styles.lead}>{props.labels.lead}</Text>

          {anyDone ? (
            <View style={styles.section}>
              <Text style={styles.heading}>{props.labels.doneTitle}</Text>
              {props.doneOnPlan.length > 0 ? (
                <>
                  <Text style={styles.subheading}>{props.labels.groupPlanned}</Text>
                  {props.doneOnPlan.map(renderRow)}
                </>
              ) : null}
              {props.doneOffPlan.length > 0 ? (
                <>
                  <Text style={styles.subheading}>{props.labels.groupOffplan}</Text>
                  {props.doneOffPlan.map(renderRow)}
                </>
              ) : null}
            </View>
          ) : null}

          {props.unfinished.length > 0 ? (
            <View style={styles.section} testID={props.testID ? `${props.testID}-unfinished` : undefined}>
              <Text style={styles.heading}>{props.labels.unfinishedTitle}</Text>
              {props.unfinished.map(renderRow)}
            </View>
          ) : null}

          {props.unreached.length > 0 ? (
            <View style={styles.section} testID={props.testID ? `${props.testID}-unreached` : undefined}>
              <Text style={styles.heading}>{props.labels.unreachedTitle}</Text>
              {props.unreached.map(renderRow)}
            </View>
          ) : null}

          {props.empty ? <Text style={styles.emptyText}>{props.labels.empty}</Text> : null}

          <Field
            key={props.factsReady ? 'note-ready' : 'note-loading'}
            label={props.labels.noteLabel}
            defaultValue={props.noteValue}
            placeholder={props.labels.notePlaceholder}
            multiline
            maxLength={props.noteMax}
            onChangeText={props.onChangeNote}
            testID={props.testID ? `${props.testID}-note` : undefined}
          />
        </View>
      </ScrollView>

      <View style={styles.footer}>
        {bare ? null : (
          <Pressable style={styles.ghostButton} onPress={props.onClose} testID={props.testID ? `${props.testID}-dismiss` : undefined}>
            <Text style={styles.ghostButtonText}>{props.labels.dismiss}</Text>
          </Pressable>
        )}
        <Pressable
          style={styles.goButton}
          onPress={props.onGo}
          disabled={props.busy}
          testID={props.testID ? `${props.testID}-go` : undefined}
        >
          {props.icon('fas fa-moon')}
          <Text style={styles.goButtonText}>{props.goLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}
