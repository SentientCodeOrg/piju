/**
 * When: select, then commit — TickTick's own date picker.
 *
 * ⚠️ ONE-TAP COMMIT IS GONE, ON THE OWNER'S OWN WORD (2026-09-23: "the same
 * picker TickTick uses"). The previous cut wrote the moment a shortcut or a
 * calendar day was tapped, because a day with nothing else set is the common
 * case. That is still true, but the owner asked for the held-state shape
 * instead: a shortcut, a calendar day, a time and a length all SELECT into
 * `held`, and only the round ✓ in the header commits it. The
 * round ✕ beside it closes with no write at all — the drawer already has a
 * generic "discard and close", so this sheet does not need a second one.
 *
 * ⚠️ THE MONTH IS ALWAYS ON SCREEN, NOT BEHIND A "Pick a day…" STEP. TickTick
 * never asks which mode you want; it shows the grid first and a row of day
 * shortcuts above it for the cases a tap answers faster than a scroll.
 *
 * ⚠️ TIME IS A ROW IN A CARD, NOT A FOLDED SUMMARY LINE. It names its field,
 * shows the value or an invitation to pick one, and carries its own ✕ —
 * clearing the fact no longer means reopening the whole sheet. A2 (D1): a
 * Repeat row joins it, hosting the shared `ScheduleRepeat` and writing
 * through its own `task.repeat` command (`onRepeat`) rather than
 * `task.schedule`'s patch — absent when the caller passes no `onRepeat`,
 * `start_date`'s own rule for a task that does not exist yet.
 *
 * ⚠️ THE TIME IS THE NATIVE PICKER (`@expo/ui`), WRITTEN LIVE INTO `held`. It
 * used to be a typed HH:MM field whose text reached `held` only on "Use", so
 * the header ✓ pressed straight after typing committed WITHOUT the time. iOS
 * draws a wheel under the chips and every turn of it writes; Android opens its
 * dialog and writes on confirm. The Date it hands back is only a carrier for
 * hour and minute, read in LOCAL fields — never a zone, never a stored day.
 *
 * Writes one `task.schedule` carrying only changed fields.
 *
 * ⚠️ NO REMINDER ROW HERE ANY MORE (R2p, `dev-docs/2026-09-25-multiple-task-
 * reminders.md`). The reader's own reminders are a whole set now
 * (`my_reminders`), not a single `reminder_offset_minutes` this sheet's
 * one-at-a-time `held` could hold — they live on the drawer's own Reminders
 * row (`DrawerSheet.tsx`'s `ReminderCell`/`ReminderPanel`) instead, which
 * writes them straight through `task.reminders` rather than waiting on this
 * sheet's ✓.
 */

import React, { useMemo, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { DateTimePicker } from '@expo/ui/community/datetime-picker';

import { Button, Chip } from '../parts';
import {
  ScheduleCalendar,
  type ScheduleCalendarCalc,
} from '@piju/ui/components/app/schedule/ScheduleCalendar';
import { SharedTokens } from '../SharedTokens';
import { useApp } from '../state';
import { scheduleChanges } from '@piju/core/when/draft';
import { scheduleLabels } from '@piju/ui/schedule-labels';
import { ScheduleRepeat, type ScheduleRepeatCalc } from '@piju/ui/components/app/schedule/ScheduleRepeat';
import {
  MAX_INTERVAL, MAX_OCCURRENCES, repeatChoiceOf, repeatRuleFor, ruleOf, weekdayCsv, weekdayList, type RepeatRuleLike,
} from '@piju/core/when/recurrence';
import { Glyph, ICON } from '../icons';
import { useReduceMotion } from '../reduceMotion';
import { colour, radius, space, text, themed } from '../theme';
import { strings } from '../strings';
import { useSheetRoute } from './host';
import { SheetHeader } from './SheetHeader';
import { DURATION_PRESETS, dayShortcuts, isWritableDuration } from '@piju/core/when/pick';
import { clockLabel, datedDay, durationLabel } from '@piju/core/when/format';
import { snap } from '@piju/ui/components/app/mine/agendaCalc';
import {
  focusCell,
  isoWeekdayOf,
  monthAround,
  monthGrid,
  shiftYmd,
  stepMonth,
} from '@piju/core/when/calendar';
import type { Schedule } from '@piju/core/actions/write';

/**
 * A thumb's target, not a pointer's. The web panel's day is 32px tall and this
 * sheet's was 40; 44 is the smallest thing a thumb hits reliably, and the grid
 * has the room here that a popover anchored to a table row does not.
 */
export const DAY_HEIGHT = 44;

/** Whether two rules differ, once normalised — `recurrenceDirty()`'s own comparison, ported onto `ruleOf()`. */
function ruleChanged(a: RepeatRuleLike | null | undefined, b: RepeatRuleLike | null | undefined): boolean {
  const left = ruleOf(a ?? null) as unknown as Record<string, unknown>;
  const right = ruleOf(b ?? null) as unknown as Record<string, unknown>;

  return Object.keys(left).some((key) => left[key] !== right[key]);
}

export interface WhenValue {
  /** D2: the span's other end — `tasks.start_date`, carried by the same `task.schedule` as everything else here. */
  start_date?: string | null;
  due_date: string | null;
  due_time: string | null;
  duration_minutes: number | null;
  /**
   * A2 (D1): the task's repeat rule, or null for none — `undefined` is "this
   * caller has no opinion", `start_date`'s own rule: a task not yet created
   * (Capture) has no rule to repeat, so the row stays off rather than
   * offering a control that writes to nothing.
   */
  repeat?: RepeatRuleLike | null;
}

export interface WhenSheetProps {
  value: WhenValue;
  today: string;
  onSet: (schedule: Schedule) => void | Promise<unknown>;
  /** A2: fires alongside `onSet` when the held rule differs from `value.repeat`. Absent hides the Repeat row, `value.repeat`'s own rule. */
  onRepeat?: (rule: RepeatRuleLike | null) => void | Promise<unknown>;
  onClose: () => void;
  /** A day and nothing else (a section duplicate's shift day): no Duration segment, no time or repeat. */
  dateOnly?: boolean;
  /**
   * Plan my day's booking sheet: opens on Duration, names what is being booked,
   * and ✓ passes the whole held day, time and length (a booking has no
   * baseline to diff) — no All day, no Clear. A rejected `onSet` shows its message.
   */
  booking?: { heading: string; note?: string };
}

type Segment = 'date' | 'duration';
type Expanded = 'time' | 'start' | 'repeat' | null;

/** The content, with no `Modal` of its own (D20, D23 — see `ChoiceSheetBody`). */
export function WhenSheetBody({ value, today, onSet, onRepeat, onClose, dateOnly = false, booking, modal = false }: WhenSheetProps & { modal?: boolean }): React.ReactElement {
  const baseline = useRef(value);
  const [held, setHeld] = useState<WhenValue>(value);
  const [segment, setSegment] = useState<Segment>(booking ? 'duration' : 'date');
  const [expanded, setExpanded] = useState<Expanded>(null);
  const [typing, setTyping] = useState<'takes' | null>(null);
  // Whether the native time picker is out: the wheel on iOS, the dialog on Android.
  const [wheel, setWheel] = useState(false);
  // Bumped when a booking snaps the wheel's minute: the native wheel ignores a `value` it already held, so it remounts.
  const [snapped, setSnapped] = useState(0);
  const [typed, setTyped] = useState('');
  // Whether the custom pane is unfolded — `ScheduleRepeatProps.custom`'s own
  // state, kept apart from a rule that is ALREADY custom (a rule with an
  // interval over one, say) so picking a preset row can fold it away again.
  const [repeatCustomOpen, setRepeatCustomOpen] = useState(false);

  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const app = useApp();
  const locale = app.locale;
  const labels = scheduleLabels(locale);
  const close = () => { if (!savingRef.current) onClose(); };
  const tall = useWindowDimensions().height * 0.86;
  const quiet = useReduceMotion();

  /**
   * ⚠️ SIX SUMS FROM `@piju/core`, TWO LABELS FROM THE ACCOUNT'S LANGUAGE, AND
   * NOT ONE MORE MEMBER. The web's calculator carries twenty — recurrence,
   * reminders, forty-eight clock faces — and this sheet needs a month; the
   * component's prop is narrowed to exactly what it calls, so drawing a
   * calendar here does not drag a repeat rule onto the phone.
   *
   * ⚠️ HELD ACROSS RENDERS, because the grid lists it in a `useMemo`'s
   * dependencies: a calculator rebuilt on every keystroke would rebuild 42
   * cells with it.
   */
  const calc = useMemo<ScheduleCalendarCalc>(() => {
    // ⚠️ THE LABELS ARE READ IN HERE, NOT CLOSED OVER FROM `labels`.
    // `scheduleLabels()` builds a fresh object every render, so naming its
    // members as dependencies would rebuild the calculator — and with it all
    // 42 cells — on every keystroke in the time field. The locale is the only
    // thing that actually changes them.
    const said = scheduleLabels(locale);

    return {
      // ⚠️ BOUND TO THE READER'S FIRST DAY (D10) — never the raw import, or
      // every cell would still open the grid on Monday.
      monthGrid: (year, month, todayYmd) => monthGrid(year, month, todayYmd, app.first),
      focusCell,
      monthAround: (ymd) => monthAround(ymd, today),
      stepMonth,
      shiftYmd,
      isoWeekdayOf,
      monthName: said.monthName,
      weekdayName: said.weekdayName,
    };
  }, [today, locale, app.first]);

  /** Successful acknowledgement follows the durable SQLite append. */
  const commit = async (over: Partial<WhenValue>) => {
    if (savingRef.current) return;
    const next = { ...held, ...over };
    if (next.due_date === null) next.due_time = null;
    setHeld(next);
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const patch = booking
        ? { due_date: next.due_date, due_time: next.due_time, duration_minutes: next.duration_minutes }
        : scheduleChanges(baseline.current, next);
      if (booking || Object.keys(patch).length > 0) await onSet(patch);

      // A2: the repeat rule travels over its own command, `task.repeat`, never
      // folded into `task.schedule`'s patch — see `Schedule`'s own docblock on
      // why only that command and `task.update` carry a `base` at all.
      if (onRepeat && ruleChanged(baseline.current.repeat, next.repeat)) {
        await onRepeat(next.repeat ?? null);
      }

      onClose();
    } catch (caught) {
      setError(booking && caught instanceof Error ? caught.message : labels.saveFailed);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const set = (over: Partial<WhenValue>) => {
    if (!savingRef.current) setHeld((was) => ({ ...was, ...over }));
  };

  /** The typed minutes field, for the length row. */
  function typedField(): React.ReactElement {
    return (
      <View style={styles.typing}>
        <TextInput
          editable={!saving}
          value={typed}
          onChangeText={setTyped}
          autoFocus
          keyboardType="number-pad"
          placeholder="5–1440"
          placeholderTextColor={colour.faint}
          style={[text.body, styles.field]}
        />
        <Button
          label={labels.useValue}
          onPress={() => {
            if (!isWritableDuration(Number(typed))) { setError(labels.invalidDuration); return; }
            setError(null);
            set({ duration_minutes: Number(typed) });
            setTyping(null);
          }}
        />
      </View>
    );
  }

  /**
   * D2: the span's other end. A collapsible row like {@link timeRow}'s own,
   * but a day rather than a clock face — the same shared `ScheduleCalendar`
   * the Date segment already draws, at `which="start"` so it pairs against
   * `held.due_date` rather than colouring itself as the due day.
   */
  function startRow(): React.ReactElement {
    const chosen = held.start_date ?? null;

    return (
      <View>
        <View style={styles.cardRow}>
          <Pressable
            onPress={() => setExpanded((was) => (was === 'start' ? null : 'start'))}
            style={styles.cardRowMain}
            accessibilityRole="button"
          >
            <Glyph name="when" size={ICON.inline} color={colour.inkSoft} />
            <Text style={[text.body, styles.cardRowLabel]}>{labels.start}</Text>
            <Text style={[text.body, styles.cardRowValue, { color: chosen ? colour.ink : colour.faint }]}>
              {chosen ? datedDay(chosen, today) : strings.pick}
            </Text>
          </Pressable>
          {chosen ? (
            <Pressable testID="when-start-clear" onPress={() => set({ start_date: null })} hitSlop={8} accessibilityRole="button" accessibilityLabel={strings.whenClear}>
              <Glyph name="close" size={ICON.tiny} color={colour.faint} />
            </Pressable>
          ) : null}
        </View>

        {expanded === 'start' ? (
          <View style={styles.calendar}>
            <SharedTokens>
              <ScheduleCalendar
                which="start"
                calc={calc}
                chosen={chosen}
                paired={held.due_date}
                today={today}
                dayHeight={DAY_HEIGHT}
                labels={{
                  previousMonth: labels.previousMonth,
                  thisMonth: labels.thisMonth,
                  nextMonth: labels.nextMonth,
                }}
                glyphs={{
                  previousMonth: <Glyph name="back" size={ICON.tiny} color={colour.accentDeep} />,
                  thisMonth: <Glyph name="when" size={ICON.tiny} color={colour.accentDeep} />,
                  nextMonth: <Glyph name="forward" size={ICON.tiny} color={colour.accentDeep} />,
                }}
                onPick={(ymd) => set({ start_date: ymd })}
              />
            </SharedTokens>
          </View>
        ) : null}
      </View>
    );
  }

  /**
   * ⚠️ ONE ROW, DRAWN IN BOTH SEGMENTS. The Date card's "Time" row and the
   * Duration segment's start time are the SAME field — `held.due_time` — so
   * this is the one place that reads and writes it, called from wherever it
   * is shown rather than duplicated.
   */
  function timeRow(): React.ReactElement {
    const chosen = held.due_time;
    const dialog = Platform.OS === 'android';
    const [hour, minute] = (chosen ?? '09:00').split(':').map(Number);
    const odd = chosen !== null && !['09:00', '14:00'].includes(chosen) ? chosen : null;

    return (
      <View>
        <View style={styles.cardRow}>
          <Pressable
            onPress={() => { setWheel(false); setExpanded((was) => (was === 'time' ? null : 'time')); }}
            style={styles.cardRowMain}
            accessibilityRole="button"
          >
            <Glyph name="time" size={ICON.inline} color={colour.inkSoft} />
            <Text style={[text.body, styles.cardRowLabel]}>{strings.at}</Text>
            <Text style={[text.body, styles.cardRowValue, { color: chosen ? colour.ink : colour.faint }]}>
              {chosen ? clockLabel(chosen, app.clockFormat) : strings.pick}
            </Text>
          </Pressable>
          {chosen ? (
            <Pressable onPress={() => { setWheel(false); set({ due_time: null }); }} hitSlop={8} accessibilityRole="button" accessibilityLabel={strings.whenClear}>
              <Glyph name="close" size={ICON.tiny} color={colour.faint} />
            </Pressable>
          ) : null}
        </View>

        {expanded === 'time' ? (
          <View style={styles.cardChips}>
            {booking ? null : (
              <Chip
                label={strings.allDay}
                tone={held.due_time === null ? 'accent' : 'plain'}
                onPress={() => { setWheel(false); set({ due_time: null }); }}
              />
            )}
            {['09:00', '14:00'].map((time) => (
              <Chip
                key={time}
                label={clockLabel(time, app.clockFormat)}
                tone={held.due_time === time ? 'accent' : 'plain'}
                onPress={() => set({ due_time: time, due_date: held.due_date ?? today })}
              />
            ))}
            <Chip
              label={odd ? clockLabel(odd, app.clockFormat) : strings.pick}
              tone={odd ? 'accent' : 'plain'}
              onPress={() => {
                // The wheel shows 09:00 when nothing is held, so hold it: ✓ commits what the wheel shows.
                if (!dialog && chosen === null) set({ due_time: '09:00', due_date: held.due_date ?? today });
                setWheel(dialog || !wheel);
              }}
            />
          </View>
        ) : null}

        {expanded === 'time' && wheel && (dialog || chosen !== null) ? (
          <View style={styles.wheel}>
            {/* iOS reads 12h/24h off the locale; the wheel has no words but AM/PM, so the clock choice picks it. */}
            <DateTimePicker
              key={snapped}
              mode="time"
              display="spinner"
              value={new Date(2000, 0, 1, hour, minute)}
              is24Hour={app.clockFormat === '24h'}
              locale={app.clockFormat === '24h' ? 'en_GB' : 'en_US'}
              onValueChange={(_, picked) => {
                const pad = (n: number) => String(n).padStart(2, '0');
                // A booking lands on Plan's five-minute marks (`readFields`), 23:58 on 23:55, never 24:00.
                const minutes = picked.getHours() * 60 + picked.getMinutes();
                const at = booking ? Math.min(1435, snap(minutes)) : minutes;
                set({ due_time: `${pad(Math.floor(at / 60))}:${pad(at % 60)}`, due_date: held.due_date ?? today });
                if (at !== minutes && !dialog) setSnapped((was) => was + 1);
                if (dialog) setWheel(false);
              }}
              onDismiss={() => setWheel(false)}
            />
          </View>
        ) : null}
      </View>
    );
  }

  /**
   * A rule, in words — `picker.ts:861`'s own `repeatLabel()`, composed here
   * over `labels` rather than a translator argument, `ScheduleRepeatCalc`'s
   * own "pre-bound, no ordinals" rule. `Y-m-d` is sliced by hand for the day
   * and month numbers, `when/day.ts`'s own "never a Date for a stored day".
   */
  function repeatMenuLabel(rule: RepeatRuleLike | null, dueYmd: string | null, said: ReturnType<typeof scheduleLabels>): string {
    const choice = repeatChoiceOf(rule, dueYmd);

    if (choice === 'none') return said.repeatNone;
    if (choice === 'daily') return said.repeatDaily;
    if (choice === 'weekdays') return said.repeatWeekdays;
    if (choice === 'custom') return said.repeatCustom;

    const anchor = dueYmd ?? today;
    const anchorDay = Number(anchor.slice(8, 10));
    const anchorMonth = Number(anchor.slice(5, 7));

    if (choice === 'weekly') {
      const days = weekdayList((rule as RepeatRuleLike).weekdays as string | null);
      const iso = days.length === 1 ? days[0] : (isoWeekdayOf(dueYmd) ?? isoWeekdayOf(today) ?? 1);

      return said.repeatWeeklyOn(said.weekdayName(iso));
    }

    if (choice === 'monthly') return said.repeatMonthlyOn(anchorDay);

    return said.repeatYearlyOn(`${anchorDay} ${said.monthNameOnly(anchorMonth)}`);
  }

  /**
   * A2 (D1): the shared `ScheduleRepeat` (`@piju/ui`), hosting the pure
   * calculator ported into `@piju/core/when/recurrence`. Absent entirely
   * when `onRepeat` is — `startRow()`'s own rule on a control with nothing to
   * write to.
   */
  function repeatRow(): React.ReactElement | null {
    if (onRepeat === undefined) return null;

    const rule = held.repeat ?? null;
    const dueYmd = held.due_date;
    // Fix round, finding 4: a weekly rule with no due date anchors on TODAY's
    // weekday, `picker.ts`'s own `isoWeekdayOf(dueYmd) ?? isoWeekdayOf(ymd(new
    // Date()))` — `repeatRuleFor()` itself takes no clock (it is pure and
    // takes only what it is handed), so the host supplies the fallback.
    const anchorYmd = dueYmd ?? today;
    const choice = repeatChoiceOf(rule, dueYmd);
    const custom = repeatCustomOpen || choice === 'custom';

    const calc: ScheduleRepeatCalc = {
      repeatChoiceOf,
      repeatRuleFor: (aChoice, aDueYmd) => repeatRuleFor(aChoice, aDueYmd ?? today),
      ruleOf,
      weekdayList,
      weekdayName: labels.weekdayName,
      repeatLabel: (aRule, aDueYmd) => repeatMenuLabel(aRule, aDueYmd, labels),
    };

    return (
      <View>
        <View style={styles.cardDivider} />
        <View style={styles.cardRow}>
          <Pressable
            testID="when-repeat"
            onPress={() => setExpanded((was) => (was === 'repeat' ? null : 'repeat'))}
            style={styles.cardRowMain}
            accessibilityRole="button"
          >
            <Glyph name="repeat" size={ICON.inline} color={colour.inkSoft} />
            <Text style={[text.body, styles.cardRowLabel]}>{labels.repeat}</Text>
            <Text style={[text.body, styles.cardRowValue, { color: choice === 'none' ? colour.faint : colour.ink }]}>
              {choice === 'none' ? strings.pick : repeatMenuLabel(rule, dueYmd, labels)}
            </Text>
          </Pressable>
          {choice !== 'none' ? (
            <Pressable
              testID="when-repeat-clear"
              onPress={() => { setRepeatCustomOpen(false); set({ repeat: null }); }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={strings.whenClear}
            >
              <Glyph name="close" size={ICON.tiny} color={colour.faint} />
            </Pressable>
          ) : null}
        </View>

        {expanded === 'repeat' ? (
          <SharedTokens>
            <ScheduleRepeat
              calc={calc}
              rule={rule}
              dueYmd={dueYmd}
              custom={custom}
              firstDay={app.first}
              labels={{
                repeatEvery: labels.repeatEvery,
                repeatOnDays: labels.repeatOnDays,
                repeatMode: labels.repeatMode,
                repeatOnSchedule: labels.repeatOnSchedule,
                repeatAfterCompletion: labels.repeatAfterCompletion,
                repeatEndsOn: labels.repeatEndsOn,
                repeatEndsNever: labels.repeatEndsNever,
                repeatMaxOccurrences: labels.repeatMaxOccurrences,
              }}
              customLabel={labels.repeatCustom}
              tick={<Text>✓</Text>}
              onChoose={(picked) => {
                // Fix round, finding 4: custom seeds a REAL rule when there was
                // none — `ruleOf(null)` answers `{frequency: null, ...}`, which
                // is "does not repeat" dressed up as a panel with nothing to
                // edit. An existing rule (however it got there) opens as-is.
                if (picked === 'custom') {
                  setRepeatCustomOpen(true);
                  set({ repeat: rule === null ? ruleOf(repeatRuleFor('custom', anchorYmd)) : rule });

                  return;
                }

                setRepeatCustomOpen(false);
                const picked_ = repeatRuleFor(picked, anchorYmd);

                if (picked_ === null) {
                  set({ repeat: null });

                  return;
                }

                // ⚠️ MODE AND ENDS_ON SURVIVE A CHANGE OF ROW; A CAP DOES NOT —
                // `SchedulePickerHost.tsx`'s own `onPickRepeat()`: "every day
                // until December" is still until December on "every week",
                // but "every day, five times" is not a row this menu has.
                const was = ruleOf(rule);

                set({ repeat: ruleOf({ ...picked_, mode: was.mode, ends_on: was.ends_on, max_occurrences: null }) });
              }}
              onToggleWeekday={(iso) => {
                const normal = ruleOf(rule);
                const days = weekdayList(normal.weekdays);
                const next = days.includes(iso) ? days.filter((day) => day !== iso) : [...days, iso];

                // Fix round, finding 4: toggling a day with no frequency yet
                // (freshly seeded custom, or a hand-built draft) means weekly.
                set({ repeat: { ...normal, frequency: normal.frequency ?? 'weekly', weekdays: weekdayCsv(next.sort((a, b) => a - b)) } });
              }}
              onCustomField={(field, text) => {
                const normal = ruleOf(rule);
                const seeded = { ...normal, frequency: normal.frequency ?? 'weekly' };

                // ⚠️ CLAMPED HERE, NOT IN `ruleOf()` — `SchedulePickerHost.tsx`'s
                // own `customField()`: a typed 9999 must not reach the draft
                // untouched only to be refused later by `RecurrenceRequest`.
                if (field === 'interval') {
                  set({ repeat: ruleOf({ ...seeded, interval: Math.min(MAX_INTERVAL, Math.max(1, Number(text) || 1)) }) });

                  return;
                }

                if (field === 'mode') {
                  set({ repeat: ruleOf({ ...seeded, mode: text === '' ? 'after_completion' : text }) });

                  return;
                }

                if (field === 'ends') {
                  set({ repeat: ruleOf({ ...seeded, ends_on: text }) });

                  return;
                }

                // An empty box is "no cap", a real answer and not a zero.
                const read = ruleOf({ ...seeded, max_occurrences: text }).max_occurrences;
                const cap = read === null ? null : Math.min(MAX_OCCURRENCES, Math.max(1, read));

                set({ repeat: ruleOf({ ...seeded, max_occurrences: cap }) });
              }}
              testID="when-repeat-menu"
            />
          </SharedTokens>
        ) : null}
      </View>
    );
  }

  // Fix round: whether OK would write anything — the same comparison
  // `commit()` already makes before deciding whether to call `onSet`, read
  // early so the shared `SheetHeader` can dim it rather than accept a press
  // that writes nothing.
  const changed = booking
    ? held.due_date !== null && held.due_time !== null && held.duration_minutes !== null
    : Object.keys(scheduleChanges(baseline.current, held)).length > 0
    || (onRepeat !== undefined && ruleChanged(baseline.current.repeat, held.repeat));

  const body = (
      // ⚠️ A NUMBER, NOT '86%': inside a `fitToContents` formSheet a percentage
      // has no parent height to resolve against and is ignored.
      <View style={[styles.sheet, { maxHeight: tall }, modal ? styles.lifted : null]}>
        <SheetHeader
          cancelLabel={strings.cancel}
          applyLabel={strings.save}
          onCancel={close}
          onApply={() => commit({})}
          applyDisabled={!changed}
          middle={dateOnly ? undefined : (
            <View style={styles.segmentedWrap}>
              <View style={styles.segmented}>
                <Pressable
                  onPress={() => setSegment('date')}
                  style={[styles.segmentBtn, segment === 'date' ? styles.segmentBtnActive : null]}
                >
                  <Text style={[text.chip, segment === 'date' ? styles.segmentTextActive : styles.segmentText]}>
                    {strings.whenTabDate}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setSegment('duration')}
                  style={[styles.segmentBtn, segment === 'duration' ? styles.segmentBtnActive : null]}
                >
                  <Text style={[text.chip, segment === 'duration' ? styles.segmentTextActive : styles.segmentText]}>
                    {strings.whenTabDuration}
                  </Text>
                </Pressable>
              </View>
            </View>
          )}
        />

        {/* ⚠️ BOXED, OR RNS FINDS THE SCROLLER: a formSheet resizes the first ScrollView it reaches to the WHOLE sheet at y 0 — over the head, which then takes no taps. */}
        <View collapsable={false} style={{ flexShrink: 1 }}>
        <ScrollView bounces={false}>
          {booking ? (
            <View style={styles.row}>
              <Text style={text.card}>{booking.heading}</Text>
              {/* The note was written for the day the sheet opened on. */}
              {booking.note && held.due_date === baseline.current.due_date ? <Text style={text.small}>{booking.note}</Text> : null}
            </View>
          ) : null}
          {error ? <Text accessibilityRole="alert" style={[text.small, styles.notice]}>{error}</Text> : null}
          {saving ? <Text style={[text.small, styles.notice]}>{labels.saving}</Text> : null}
          <View pointerEvents={saving ? 'none' : 'auto'}>
          {segment === 'date' ? (
            <View>
              <View style={styles.shortcuts}>
                {dayShortcuts(today, app.first).map((shortcut) => (
                  <Chip
                    key={shortcut.key}
                    label={shortcut.key === 'today' ? labels.quickToday : shortcut.key === 'tomorrow' ? labels.quickTomorrow : shortcut.key === 'next-week' ? labels.quickNextWeek : shortcut.label.charAt(0).toUpperCase() + shortcut.label.slice(1)}
                    tone={held.due_date === shortcut.day ? 'accent' : 'plain'}
                    onPress={() => set({ due_date: shortcut.day })}
                  />
                ))}
              </View>

              {/* ⚠️ THE WEB'S OWN MONTH, DRAWN HERE. Batch 3 of
                  dev-docs/2026-09-21-web-components-on-the-phone.md replaced
                  this sheet's hand-drawn grid — and its `M T W T F S S`, which
                  was English on an Italian phone — with the component the web
                  panel draws, off one implementation of the month maths. The
                  chosen day is still never dimmed: the component orders
                  `daySelected` after the out-of-month and today colours, so a
                  date picked on a Saturday of the month before is still the
                  loudest thing in the grid. A tap SELECTS, into `held`; the
                  header's ✓ is what commits it. */}
              <View style={styles.calendar}>
                <SharedTokens>
                  <ScheduleCalendar
                    which="due"
                    calc={calc}
                    chosen={held.due_date}
                    paired={null}
                    today={today}
                    dayHeight={DAY_HEIGHT}
                    labels={{
                      previousMonth: labels.previousMonth,
                      thisMonth: labels.thisMonth,
                      nextMonth: labels.nextMonth,
                    }}
                    // ⚠️ `tiny`, NOT `inline`. Each glyph is drawn inside the
                    // nav button's own `Text`, whose line box is the web
                    // panel's 16px; an 18px icon in it is the size every
                    // other glyph-in-`Text` on this phone already refused
                    // (`CardChrome`, `HomeFileRow`, `HomeEventRow` all pass
                    // `tiny`). The press target is the button plus its
                    // hitSlop, not the icon.
                    glyphs={{
                      previousMonth: <Glyph name="back" size={ICON.tiny} color={colour.accentDeep} />,
                      thisMonth: <Glyph name="when" size={ICON.tiny} color={colour.accentDeep} />,
                      nextMonth: <Glyph name="forward" size={ICON.tiny} color={colour.accentDeep} />,
                    }}
                    onPick={(ymd) => set({ due_date: ymd })}
                  />
                </SharedTokens>
              </View>

              {dateOnly ? null : (
                <View style={styles.card}>
                  {timeRow()}
                  {repeatRow()}
                </View>
              )}
            </View>
          ) : (
            <View>
              {/* M1 (fix round): drawn only where the caller actually carries
                  `start_date` — `undefined` (Capture, and any list that never
                  reads it) is "this caller has no opinion", never "clear it",
                  and a row that can be opened but not cleared back to that
                  state would be a control the value it shows can never undo. */}
              {value.start_date !== undefined ? (
                <View style={styles.card}>
                  {startRow()}
                </View>
              ) : null}

              <View style={styles.card}>
                {timeRow()}
              </View>

              <Row label={strings.takes}>
                {DURATION_PRESETS.map((minutes) => (
                  <Chip
                    key={minutes}
                    label={durationLabel(minutes)}
                    tone={held.duration_minutes === minutes ? 'accent' : 'plain'}
                    onPress={() => set({ duration_minutes: held.duration_minutes === minutes ? null : minutes })}
                  />
                ))}
                <Chip
                  label={
                    held.duration_minutes && !DURATION_PRESETS.includes(held.duration_minutes)
                      ? durationLabel(held.duration_minutes)
                      : strings.pick
                  }
                  tone={
                    held.duration_minutes && !DURATION_PRESETS.includes(held.duration_minutes) ? 'accent' : 'plain'
                  }
                  onPress={() => {
                    setTyped(held.duration_minutes ? String(held.duration_minutes) : '');
                    setTyping('takes');
                  }}
                />
              </Row>

              {typing === 'takes' ? typedField() : null}
            </View>
          )}
          </View>
        </ScrollView>
        </View>

        {booking ? null : (
          <Pressable onPress={() => commit({ due_date: null })} style={styles.clearFoot} hitSlop={8}>
            <Text style={[text.body, styles.clearText]}>{strings.whenClear}</Text>
          </Pressable>
        )}
      </View>
  );

  // ⚠️ THE SCRIM AND BACK GO THROUGH `close`, like the ✕: a dismiss mid-save
  // would close the sheet and then have the commit close it again.
  return modal ? (
    <Modal transparent animationType={quiet ? 'none' : 'slide'} onRequestClose={close}>
      <Pressable style={styles.scrim} onPress={close} />
      {body}
    </Modal>
  ) : body;
}

/**
 * ⚠️ KEPT, MODAL AND ALL, for the drawer — an RN `Modal` outside the
 * navigator, which no root-stack `formSheet` can present over until S2.
 */
export function WhenSheet(props: WhenSheetProps): React.ReactElement {
  return <WhenSheetBody {...props} modal />;
}

/**
 * The root-stack route (D20: `formSheet`, `fitToContents`). `hold` blocks
 * back and the swipe while `onSet` is in flight (host.ts).
 */
export function WhenSheetRoute(): React.ReactElement | null {
  const { props, settle, hold } = useSheetRoute<WhenSheetProps>();

  if (!props) return null;

  return <WhenSheetBody {...props} onSet={(schedule) => hold(() => props.onSet(schedule))} onClose={() => settle(props.onClose)} />;
}

function Row({ label, children }: { label: string; children: React.ReactNode }): React.ReactElement {
  return (
    <View style={styles.row}>
      <Text style={[text.label, styles.rowLabel]}>{label}</Text>
      <View style={styles.rowChips}>{children}</View>
    </View>
  );
}

const styles = themed(() => ({
  scrim: { flex: 1, backgroundColor: 'rgba(15,23,42,0.28)' },
  sheet: { backgroundColor: colour.surface, paddingBottom: space.xl },
  // The route's corners are the system's (D20); only the Modal draws its own.
  lifted: { borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  segmentedWrap: { flex: 1, alignItems: 'center' },
  segmented: { flexDirection: 'row', backgroundColor: colour.surface2, borderRadius: radius.pill, padding: 2 },
  segmentBtn: { paddingVertical: space.xs, paddingHorizontal: space.md, borderRadius: radius.pill },
  segmentBtnActive: { backgroundColor: colour.surface },
  segmentText: { color: colour.muted },
  segmentTextActive: { color: colour.ink, fontWeight: '700' },
  shortcuts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.md },
  // The grid draws its own rows and its own spacing; the sheet supplies only
  // the inset every other row here already sits at.
  calendar: { paddingHorizontal: space.md, paddingTop: space.md },
  card: {
    marginHorizontal: space.lg,
    marginTop: space.lg,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colour.line,
    backgroundColor: colour.surface,
    overflow: 'hidden',
  },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.md, paddingHorizontal: space.lg },
  cardRowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  cardRowLabel: { color: colour.inkSoft },
  cardRowValue: { flex: 1, textAlign: 'right' },
  cardDivider: { height: StyleSheet.hairlineWidth, backgroundColor: colour.line, marginHorizontal: space.lg },
  cardChips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.md },
  row: { paddingHorizontal: space.lg, paddingTop: space.lg, gap: space.sm },
  notice: { paddingHorizontal: space.lg, paddingTop: space.sm },
  rowLabel: {},
  rowChips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  wheel: { paddingHorizontal: space.lg, paddingBottom: space.md },
  typing: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.md },
  field: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colour.lineStrong,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  clearFoot: { alignItems: 'center', paddingTop: space.lg },
  clearText: { color: colour.brick, fontWeight: '600' },
}));
