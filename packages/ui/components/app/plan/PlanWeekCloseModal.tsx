/**
 * "Close the week" — the weekly bookend's closing drawer (Tier A).
 *
 * A reckoning, not a checklist — see `PlanWeekHost.tsx` and
 * `resources/views/app/partials/plan-week-close.blade.php` for the feature's
 * own reasoning. Two lists: the sentences written on Monday, each with one
 * check the reader decides, and the week's seven days, which report and ask
 * nothing at all.
 *
 * Tier A: props and callbacks only. No DOM, no transport, no `PijuT`.
 */

import React from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from '@piju/ui';

import { Field } from '@piju/ui/components/system/Field';
import { useTokens } from '@piju/ui/tokens';

import { PlanCloseRow, type PlanCloseRowVM, type PlanCloseVerb } from './PlanCloseRow';

export interface PlanWeekCloseIntentionVM {
  position: number;
  title: string;
  held: boolean;
  /** A refusal drawn under this line alone. `null` when there is none. */
  refusal: string | null;
  busy: boolean;
}

export interface PlanWeekCloseDayVM {
  day: string;
  name: string;
  said: string;
  closed: boolean;
  isToday: boolean;
}

/**
 * The review step: the day close's rows and verbs, in lists. A host passes
 * `null` (or omits it) when all three lists are empty, and the step is not drawn.
 */
export interface PlanWeekCloseReview {
  sections: readonly { key: string; title: string; rows: readonly PlanCloseRowVM[] }[];
  /** "3 tasks parked for someday" — the server's own sentence, '' for none. */
  footnote: string;
  verbLabels: Partial<Record<PlanCloseVerb, string>>;
  onVerb: (taskId: number, verb: PlanCloseVerb, tenantId?: number | null) => void;
  /** Native-only: opens the row's own task. The web keeps the `href` navigation. */
  onOpenRow?: (taskId: number, tenantId?: number | null) => void;
}

export interface PlanWeekCloseLabels {
  title: string;
  lead: string;
  intentionsTitle: string;
  daysTitle: string;
  empty: string;
  noteLabel: string;
  notePlaceholder: string;
  dismiss: string;
  held: string;
  dayClosed: string;
  close: string;
}

export interface PlanWeekCloseModalProps {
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
  stateText: string;
  totalsText: string;
  goalText: string;
  intentions: readonly PlanWeekCloseIntentionVM[];
  days: readonly PlanWeekCloseDayVM[];
  review?: PlanWeekCloseReview | null;
  empty: boolean;
  noteValue: string;
  /**
   * ⚠️ FALSE UNTIL `GET /plan/week/facts` HAS ANSWERED FOR THIS OPEN — see
   * `PlanCloseModal.tsx`'s own `factsReady` docblock, the same reasoning
   * repeated here: the note `Field` keys off THIS, never off `noteValue`
   * itself, or every keystroke unmounts the focused input (A1).
   */
  factsReady: boolean;
  /** `week_close_confirm`, or `week_close_save` once the week is closed. */
  goLabel: string;
  busy: boolean;
  labels: PlanWeekCloseLabels;
  onChangeNote: (next: string) => void;
  onToggleHeld: (position: number, held: boolean) => void;
  onClose: () => void;
  onGo: () => void;
  /** Native hosts: the screen's head carries title and ✕, the screen is the container. See `PlanCloseModal`. */
  bare?: boolean;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

export function PlanWeekCloseModal(props: PlanWeekCloseModalProps): React.ReactElement {
  const tokens = useTokens();

  const bare = props.bare === true;
  const review = props.review ?? null;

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
    // ⚠️ A2 — EXPLICIT, NOT INHERITED. See `PlanCloseModal.tsx`'s own note.
    scroll: {
      flexGrow: 1,
      flexShrink: 1,
      minHeight: 0,
    },
    body: { paddingBlock: 16, paddingInline: 22, gap: 12 },
    metaText: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 18, color: tokens['ink-soft'] },
    lead: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 18, color: tokens['ink-soft'] },
    section: { gap: 8 },
    heading: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 18, fontWeight: '700', color: tokens['ink'] },
    intentionRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
      borderWidth: 1,
      borderColor: tokens['line'],
      borderRadius: 8,
      padding: 10,
    },
    check: {
      width: 18,
      height: 18,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: tokens['line-strong'],
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 2,
    },
    checkOn: { backgroundColor: tokens['accent'], borderColor: tokens['accent'] },
    checkMark: { color: tokens['on-accent'], fontSize: 12, lineHeight: 14, fontWeight: '700' },
    intentionBody: { flex: 1, gap: 4 },
    intentionTitle: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 18, color: tokens['ink'] },
    intentionTitleHeld: { textDecorationLine: 'line-through', color: tokens['muted'] },
    intentionRefusal: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 16, color: tokens['brick-ink'] },
    dayRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBlock: 6,
      paddingInline: 10,
      borderRadius: 8,
      backgroundColor: tokens['paper-deep'],
    },
    dayRowToday: { borderWidth: 1, borderColor: tokens['accent'] },
    dayName: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 16, fontWeight: '600', color: tokens['ink'] },
    daySaid: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 16, color: tokens['muted'] },
    dayMark: { marginLeft: 6 },
    footnote: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 16, color: tokens['muted'] },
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
          {props.goalText !== '' ? <Text style={styles.metaText}>{props.goalText}</Text> : null}

          <Text style={styles.lead}>{props.labels.lead}</Text>

          {props.intentions.length > 0 ? (
            <View style={styles.section} testID={props.testID ? `${props.testID}-intentions` : undefined}>
              <Text style={styles.heading}>{props.labels.intentionsTitle}</Text>
              {props.intentions.map((line) => (
                <View
                  key={line.position}
                  style={styles.intentionRow}
                  testID={props.testID ? `${props.testID}-intention-${line.position}` : undefined}
                >
                  <Pressable
                    style={[styles.check, line.held ? styles.checkOn : null]}
                    disabled={line.busy}
                    hitSlop={bare ? 13 : undefined}
                    onPress={() => props.onToggleHeld(line.position, !line.held)}
                    accessibilityLabel={props.labels.held}
                    role="checkbox"
                    accessibilityState={{ checked: line.held }}
                    testID={props.testID ? `${props.testID}-intention-${line.position}-held` : undefined}
                  >
                    {line.held ? <Text style={styles.checkMark}>✓</Text> : null}
                  </Pressable>
                  <View style={styles.intentionBody}>
                    <Text style={[styles.intentionTitle, line.held ? styles.intentionTitleHeld : null]}>{line.title}</Text>
                    {line.refusal !== null ? <Text style={styles.intentionRefusal}>{line.refusal}</Text> : null}
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          {props.empty ? <Text style={styles.emptyText}>{props.labels.empty}</Text> : null}

          {review ? (
            <>
              {review.sections.map((section) => (
                <View key={section.key} style={styles.section} testID={props.testID ? `${props.testID}-review-${section.key}` : undefined}>
                  <Text style={styles.heading}>{section.title}</Text>
                  {section.rows.map((row) => (
                    <PlanCloseRow
                      key={`${row.tenantId ?? ''}:${row.taskId}`}
                      row={row}
                      verbLabels={review.verbLabels}
                      bare={bare}
                      onVerb={review.onVerb}
                      onOpenRow={review.onOpenRow}
                      testID={props.testID ? `${props.testID}-review` : undefined}
                    />
                  ))}
                </View>
              ))}
              {review.footnote !== '' ? <Text style={styles.footnote}>{review.footnote}</Text> : null}
            </>
          ) : null}

          {props.days.length > 0 ? (
            <View style={styles.section} testID={props.testID ? `${props.testID}-days` : undefined}>
              <Text style={styles.heading}>{props.labels.daysTitle}</Text>
              {props.days.map((day) => (
                <View key={day.day} style={[styles.dayRow, day.isToday ? styles.dayRowToday : null]}>
                  <Text style={styles.dayName}>{day.name}</Text>
                  <Text style={styles.daySaid}>{day.said}</Text>
                  {day.closed ? (
                    <View style={styles.dayMark} accessibilityLabel={props.labels.dayClosed}>
                      {props.icon('far fa-moon')}
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}

          <Field
            key={props.factsReady ? 'week-close-note-ready' : 'week-close-note-loading'}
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
