/**
 * The repeat menu, and the custom pane folded under its last row — the React
 * reading of `web/schedule/picker.ts`'s `fillRepeat()`/`repeatChoices()`/
 * `paintCustom()` and of `schedule-picker.blade.php`'s
 * `[data-schedule-custom]` block.
 *
 * ⚠️ THERE IS NO `weekday` FREQUENCY IN THE DATABASE, AND NO ROW HERE INVENTS
 * ONE. "Every weekday" is a weekly rule carrying `1,2,3,4,5`; "every week" is a
 * weekly rule carrying the one day the task is due. Which row wears the tick is
 * therefore a question about the weekdays column, and it is asked of
 * `repeatChoiceOf()` — never of a chain of conditions written here. Same for
 * what a row would DO: `repeatRuleFor()` answers it and `repeatLabel()` says
 * it. Two renderers, one calculator (§21.2).
 *
 * ⚠️ `repeatLabel` IS PRE-BOUND AND TAKES NO TRANSLATOR. `web/schedule/picker.ts`
 * calls its translator as `(key, fallback, params)` and `web/t.ts`'s `t` is
 * `(key, params)`; handing `t` straight over puts the FALLBACK STRING where
 * `params` belongs and the reader sees the literal "Every week (:day)". That
 * shipped on the vanilla arm as `4539c8c` and was fixed the morning this file
 * was written; the seam pre-binds a correct adapter so there is no argument
 * list left to get wrong (rev3's B4). If a caller ever finds itself passing a
 * translator to `calc.repeatLabel`, it has the wrong function.
 *
 * ⚠️ THE OPEN PANEL WEARS THE TICK. While the custom fields are unfolded, the
 * row the reader is editing IS Custom — and a rule they have not finished
 * building still resolves to a preset for as long as its interval is 1 and its
 * weekdays match the due date, so the tick sat on "Every week" above an open
 * panel headed Custom. `custom` is `SchedulePicker`'s state and it wins here.
 *
 * ⚠️ THE LAST ROW NAMES ITSELF. `repeatRuleFor('custom')` answers the rule the
 * panel OPENS on, which is a weekly one — so labelling that row by its rule
 * would put "Every week" under "Every week". `customLabel` is the `js` group's
 * `repeat_custom`, composed by Tier B like every other sentence here.
 *
 * ⚠️ THE MODE IS TWO BUTTONS, NOT A `<select>`. `@piju/ui` has no picker
 * primitive and React Native's own is a platform sheet; two rows say the same
 * two genuinely different questions the partial's two `<option>`s do — "after I
 * finish it" never leaves two waiting, "on its date" is how a monthly report is
 * due in March whether or not February's is closed. Recorded as a substitution
 * rather than treated as exact.
 *
 * ⚠️ `min`/`max` ON THE TWO NUMBER FIELDS ARE STILL DOCUMENTATION. They are
 * enforced by form validation and this panel submits no form, so the clamp is
 * the host's — `RecurrenceRule::MAX_INTERVAL` and the endpoint's own `max:999`
 * — and the write-back is the field's `key` below, which changes only when the
 * host answers with a different number.
 */

import React, { useRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type StyleProp } from '../../../index';

import { useTokens } from '../../../tokens';
import { ScheduleOption } from './ReminderList';
import type { NormalRepeatRule, RepeatRuleLike } from './SchedulePicker';

/** `repeatChoices()`, in its own order. */
const CHOICES = ['none', 'daily', 'weekly', 'monthly', 'yearly', 'weekdays', 'custom'] as const;

/** The two `RecurrenceRule::MODES` the partial's `<select>` offers. */
const MODES = ['after_completion', 'on_schedule'] as const;

/** Which custom field moved. The host owns every bound and every clamp. */
export type ScheduleCustomField = 'interval' | 'mode' | 'ends' | 'max';

/**
 * One custom field, committed the way the partial's `<input>`s are: on the DOM
 * `change` event, which is blur-when-the-value-moved.
 *
 * ⚠️ IT IS NOT COMMITTED PER KEYSTROKE, AND THAT IS NOT TIDINESS. The host
 * clamps what it is given (`RecurrenceRule::MAX_INTERVAL`, the endpoint's
 * `max:999`) and writes the clamped number back, which here is a change of
 * `key`; a per-keystroke commit would remount the field mid-word and put the
 * caret at the end of it. `@piju/ui`'s `TextInput` is uncontrolled and takes
 * no `onChange`, so the last text typed is kept beside it — and the ref is
 * re-seeded by the remount, because a new `key` is a new instance.
 */
function ClampedField(props: {
  style: StyleProp;
  label: string;
  placeholder?: string;
  /** What the host says the value is. Also the remount `key`. */
  value: string;
  numeric?: boolean;
  onCommit: (text: string) => void;
  testID: string;
}): React.ReactElement {
  const tokens = useTokens();
  const draft = useRef(props.value);

  return (
    <TextInput
      key={props.value}
      style={props.style}
      accessibilityLabel={props.label}
      placeholder={props.placeholder}
      placeholderTextColor={tokens.faint}
      defaultValue={props.value}
      inputMode={props.numeric === true ? 'numeric' : undefined}
      autoComplete="off"
      spellCheck={false}
      onChangeText={(next) => {
        draft.current = next;
      }}
      onSubmitEditing={() => props.onCommit(draft.current)}
      onBlur={() => {
        if (draft.current !== props.value) props.onCommit(draft.current);
      }}
      testID={props.testID}
    />
  );
}

/**
 * The calculator this component asks, and NOT ONE MEMBER MORE —
 * `ScheduleCalendarCalc`'s own precedent (`ScheduleCalendar.tsx:112-129`).
 *
 * ⚠️ THE FIRST FIVE ARE ONE ARM OF `SchedulePicker.tsx`'s `ScheduleCalc`. An
 * audit found no recurrence anywhere in `packages/core` — no table, no write
 * command — so a host built on it has nothing to make them out of, and
 * `ScheduleCalc` is a union: this interface, or an arm carrying none of the
 * five. Nothing in this file draws unless every one of them answers, which is
 * why the union is all-five-or-none rather than five independent optionals —
 * four of them would draw the row and throw inside it. `weekdayName` is the
 * sixth and is NOT one of the five: it names a disc, not a rule, and stays on
 * `ScheduleCalc`'s always-present half for that reason.
 */
export interface ScheduleRepeatCalc {
  /** Which row of the repeat menu a rule is. */
  repeatChoiceOf(rule: RepeatRuleLike | null, dueYmd: string | null): string;
  /** What a row of the repeat menu would do. */
  repeatRuleFor(choice: string, dueYmd: string | null): RepeatRuleLike | null;
  /** ⚠️ PRE-BOUND. No translator argument — see this file's own note above. */
  repeatLabel(rule: RepeatRuleLike | null, dueYmd: string | null): string;
  /** A rule in its six-key normal form. */
  ruleOf(rule: RepeatRuleLike | null): NormalRepeatRule;
  /** The weekdays of a rule, as sorted unique numbers. */
  weekdayList(csv: string | null): number[];
  /** A short weekday name in the page's language. Sliced to two here, as the vanilla does. */
  weekdayName(iso: number): string;
}

export interface ScheduleRepeatProps {
  calc: ScheduleRepeatCalc;
  /** The draft's rule, in whatever shape it arrived in — `ruleOf()` normalises. */
  rule: RepeatRuleLike | null;
  /** The due date the weekly and monthly rows are named after. */
  dueYmd: string | null;
  /** Whether the custom pane is unfolded. `SchedulePicker` owns it. */
  custom: boolean;
  labels: {
    repeatEvery: string;
    repeatOnDays: string;
    repeatMode: string;
    repeatOnSchedule: string;
    repeatAfterCompletion: string;
    repeatEndsOn: string;
    repeatEndsNever: string;
    repeatMaxOccurrences: string;
  };
  /** `repeat_custom`, composed by Tier B. */
  customLabel: string;
  tick: React.ReactNode;
  /**
   * A real date control the host may put in the "Ends on" slot, the way
   * `FacePicker` takes the file chooser it cannot render. Absent, a plain text
   * field takes `Y-m-d` — which is what the endpoint validates anyway.
   */
  endsOnPicker?: React.ReactNode;
  onChoose: (choice: string) => void;
  onToggleWeekday: (iso: number) => void;
  onCustomField: (field: ScheduleCustomField, value: string) => void;
  /**
   * The reader's first day of the week, as an ISO weekday (1|6|7) — plan D10.
   * Reorders the seven discs for DISPLAY only; `onToggleWeekday` still takes
   * and `rule.weekdays` still stores the ISO number underneath each one.
   * Defaults to Monday, which reproduces every existing caller's output
   * unchanged.
   */
  firstDay?: number;
  testID?: string;
}

export function ScheduleRepeat(props: ScheduleRepeatProps): React.ReactElement {
  const tokens = useTokens();
  const { calc } = props;

  const rule = calc.ruleOf(props.rule);
  const chosen = props.custom ? 'custom' : calc.repeatChoiceOf(props.rule, props.dueYmd);
  const lit = calc.weekdayList(rule.weekdays);
  const first = props.firstDay ?? 1;
  // Seven ISO weekdays, starting from the reader's own first day — display
  // order only. `onToggleWeekday`/`rule.weekdays` below still read and write
  // the ISO number, whichever disc it is drawn under.
  const weekOrder = Array.from({ length: 7 }, (_, i) => ((first - 1 + i) % 7) + 1);

  const styles = StyleSheet.create({
    // `.tasks-schedule-custom` — `padding: .25rem 0 .35rem`.
    custom: { paddingTop: 4, paddingBottom: 5.6 },
    // `.tasks-schedule-field` — `margin: 0 0 .45rem`.
    field: { marginBottom: 7.2 },
    caption: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.24,
      lineHeight: 14,
      fontWeight: 700,
      letterSpacing: 0.41,
      textTransform: 'uppercase',
      color: tokens.faint,
      marginBottom: 2.88,
    },
    // `.tasks-schedule-input`.
    input: {
      width: '100%',
      minHeight: 30.4,
      paddingVertical: 2.4,
      paddingHorizontal: 6.4,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 8,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.ink,
      outlineStyle: 'none',
    },
    // ⚠️ `.tasks-schedule-days` USES `repeat(7, auto)` AND `space-between`, AND
    // THE SHEET SAYS WHY: a `1fr` track hands each disc the panel's width ÷ 7,
    // which is round-ish in a narrow drawer and an oval in a wide one. The
    // circle states its own size; what flexes is the space between discs.
    days: { flexDirection: 'row', justifyContent: 'space-between', gap: 3.2 },
    disc: {
      width: 32,
      height: 32,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 16,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
      backgroundColor: tokens['surface-2'],
    },
    discOn: { backgroundColor: tokens.accent, borderColor: tokens.accent },
    discText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.56,
      lineHeight: 15,
      fontWeight: 700,
      color: tokens.muted,
    },
    discTextOn: { color: tokens['on-accent'] },
    modes: { flexDirection: 'row', gap: 3, padding: 3, borderRadius: 9, backgroundColor: tokens['surface-2'] },
    mode: { flex: 1, alignItems: 'center', paddingVertical: 5.6, borderRadius: 6 },
    modeOn: { backgroundColor: tokens.surface },
    modeText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 16,
      fontWeight: 600,
      color: tokens.muted,
    },
    modeTextOn: { color: tokens.ink, fontWeight: 700 },
  });

  const at = props.testID ?? 'schedule-repeat';

  return (
    <View testID={at}>
      <View testID={`${at}-menu`}>
        {CHOICES.map((choice) => (
          <ScheduleOption
            key={choice}
            label={
              choice === 'custom'
                ? props.customLabel
                : calc.repeatLabel(calc.repeatRuleFor(choice, props.dueYmd), props.dueYmd)
            }
            on={choice === chosen}
            tick={props.tick}
            onPress={() => props.onChoose(choice)}
            testID={`${at}-choice-${choice}`}
          />
        ))}
      </View>

      {props.custom && (
        <View style={styles.custom} testID={`${at}-custom`}>
          <View style={styles.field}>
            <Text style={styles.caption}>{props.labels.repeatEvery}</Text>
            <ClampedField
              style={styles.input}
              label={props.labels.repeatEvery}
              value={String(rule.interval)}
              numeric
              onCommit={(next) => props.onCustomField('interval', next)}
              testID={`${at}-interval`}
            />
          </View>

          {/* ⚠️ A GROUP WITH A NAME, because seven buttons reading "Mo Tu We…"
              are seven controls a screen reader announces with nothing to say
              what they are FOR. The caption is a plain `Text`, as it is a plain
              `<span>` in the partial: a label with no field names nothing. */}
          <View style={styles.field}>
            <Text style={styles.caption} id={`${at}-days-label`}>
              {props.labels.repeatOnDays}
            </Text>

            <View role="group" aria-labelledby={`${at}-days-label`} style={styles.days} testID={`${at}-days`}>
              {weekOrder.map((iso) => {
                const on = lit.indexOf(iso) !== -1;

                return (
                  <Pressable
                    key={iso}
                    role="button"
                    accessibilityLabel={calc.weekdayName(iso)}
                    aria-pressed={on}
                    onPress={() => props.onToggleWeekday(iso)}
                    style={[styles.disc, on && styles.discOn]}
                    testID={`${at}-day-${iso}`}
                  >
                    <Text style={[styles.discText, on && styles.discTextOn]}>
                      {calc.weekdayName(iso).slice(0, 2)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.field}>
            <Text style={styles.caption}>{props.labels.repeatMode}</Text>

            <View role="group" accessibilityLabel={props.labels.repeatMode} style={styles.modes}>
              {MODES.map((mode) => {
                const on = rule.mode === mode;
                const label =
                  mode === 'after_completion'
                    ? props.labels.repeatAfterCompletion
                    : props.labels.repeatOnSchedule;

                return (
                  <Pressable
                    key={mode}
                    role="button"
                    accessibilityLabel={label}
                    accessibilityState={{ checked: on }}
                    aria-pressed={on}
                    onPress={() => props.onCustomField('mode', mode)}
                    style={[styles.mode, on && styles.modeOn]}
                    testID={`${at}-mode-${mode}`}
                  >
                    <Text style={[styles.modeText, on && styles.modeTextOn]} numberOfLines={1}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* An empty date is how "never" is said — which no date control has a
              way of showing, so the tooltip says it. */}
          <View style={styles.field}>
            <Text style={styles.caption}>{props.labels.repeatEndsOn}</Text>

            {props.endsOnPicker ?? (
              <ClampedField
                style={styles.input}
                label={props.labels.repeatEndsOn}
                placeholder={props.labels.repeatEndsNever}
                value={rule.ends_on ?? ''}
                onCommit={(next) => props.onCustomField('ends', next)}
                testID={`${at}-ends`}
              />
            )}
          </View>

          <View style={styles.field}>
            <Text style={styles.caption}>{props.labels.repeatMaxOccurrences}</Text>
            <ClampedField
              style={styles.input}
              label={props.labels.repeatMaxOccurrences}
              value={rule.max_occurrences === null ? '' : String(rule.max_occurrences)}
              numeric
              onCommit={(next) => props.onCustomField('max', next)}
              testID={`${at}-max`}
            />
          </View>
        </View>
      )}
    </View>
  );
}
