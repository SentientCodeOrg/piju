/**
 * The reader's own reminders on a task, beside its Due date — R2 of
 * `dev-docs/2026-09-25-multiple-task-reminders.md` (D7).
 *
 * Each reminder is an offset before due (`{offset}`) or an exact instant
 * (`{at}`), at most five. Nothing here holds the set: `reminders` is the whole
 * set and every change hands back the whole next one, the `task.reminders`
 * command's own shape.
 *
 * Two parts, because the panel is anchored where the schedule picker's is (and
 * hoisted the same way), not under the "+": {@link ReminderCell} is the chips
 * and the trigger, {@link ReminderPanel} is what the trigger opens.
 *
 * ⚠️ EDITABLE WHOEVER THE READER IS. The reminders are the viewer's own, so
 * a viewer without edit rights on the task still gets the "+" and the ✕.
 *
 * ⚠️ AN OFFSET ON AN UNDATED TASK IS DORMANT, NOT WRONG — it arms once the task
 * gets a due date — so its chip is drawn muted, and no new one can be added
 * until there is a date to be early to. A reminder whose moment has gone is
 * muted too, and a new one in the past is refused: the old picker's rule
 * (`ReminderList`'s docblock) — a reminder that saves and never rings is the
 * worst answer, because the reader believes they are covered.
 *
 * ⚠️ AN EXACT TIME IS PICKED AND SHOWN ON THIS DEVICE'S CLOCK: the calendar
 * gives a day, the time list a face, and the pair is read as local wall time
 * (`new Date(y, m, d, h, i)`), which is the setter's device zone the plan names.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { localMoment } from '@piju/core/when/format';
import { useTokens } from '@piju/ui/tokens';
import { Chip } from '@piju/ui/components/system/Chip';
import { ScheduleCalendar, type ScheduleCalendarCalc } from './ScheduleCalendar';
import { ScheduleOption } from './ReminderList';
import { ScheduleTimeList, type ScheduleTimeListCalc } from './ScheduleTimeList';

export type ReminderSpec = { offset: number } | { at: string };

/** The server's own cap — `TaskReminders::MAX`. */
export const MAX_REMINDERS = 5;

interface Shared {
  reminders: ReminderSpec[];
  /** "30 minutes early" — the product's own seven names (`reminderNames()`). */
  offsetName: (offset: number) => string;
  /** Whether the task has a due date; without one an offset has no moment. */
  dated: boolean;
  /** Whether an offset's moment has already gone — `calc.reminderPast()` over the task's due. */
  past: (offset: number) => boolean;
  onChange: (next: ReminderSpec[]) => void;
}

export interface ReminderCellProps extends Shared {
  calc: { dateWord(ymd: string | null): string; clockFace(face: string | null): string };
  open: boolean;
  onToggle: () => void;
  /** `reminders` names the cell and the "+"; `past` is the old picker's `reminder_past`. */
  labels: { heading: string; add: string; remove: string; past: string };
  glyphs: { add: React.ReactNode; remove: React.ReactNode };
  /** Grows the "+" and each "✕" past their 17pt box — `Pressable`'s own prop, unset on web/desktop. */
  hitSlop?: number;
  /** Epoch ms; a test pins it. */
  now?: number;
  testID?: string;
}

export interface ReminderPanelProps extends Shared {
  /** `TaskReminder::OFFSETS`, off the seam — never retyped. */
  offsets: readonly number[];
  /** The schedule panel's own calculator: the grid, the clock faces. */
  calc: ScheduleCalendarCalc & ScheduleTimeListCalc & { timeSlots(stepMinutes?: number): string[] };
  today: string;
  /** A thumb's target for the calendar's own days — `WhenSheet`'s `DAY_HEIGHT`, unset on web/desktop. */
  dayHeight?: number;
  /** Shut the panel — every pick does. */
  onDone: () => void;
  labels: {
    atTime: string;
    needsDue: string;
    back: string;
    past: string;
    /** The time list's own three and the calendar's, the schedule panel's. */
    time: string;
    noTime: string;
    notUnderstood: string;
    previousMonth: string;
    thisMonth: string;
    nextMonth: string;
  };
  glyphs: { tick: React.ReactNode; previousMonth: React.ReactNode; thisMonth: React.ReactNode; nextMonth: React.ReactNode };
  focusTypedField?: boolean;
  now?: number;
  testID?: string;
}

/** A picked day and face, read on this device's clock, as an ISO instant. */
function instantOf(ymd: string, face: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const [h, i] = face.split(':').map(Number);

  return new Date(y, m - 1, d, h, i).toISOString();
}

const isOffset = (spec: ReminderSpec): spec is { offset: number } => 'offset' in spec;

/** Whether the reminder can no longer ring: an offset with no date, or a moment gone by. */
function dormant(spec: ReminderSpec, shared: Shared, now: number): boolean {
  return isOffset(spec) ? !shared.dated || shared.past(spec.offset) : !(Date.parse(spec.at) > now);
}

export function ReminderCell(props: ReminderCellProps): React.ReactElement {
  const tokens = useTokens();
  const at = props.testID ?? 'reminder-cell';
  const now = props.now ?? Date.now();

  const nameOf = (spec: ReminderSpec): string => {
    if (isOffset(spec)) return props.offsetName(spec.offset);

    const moment = localMoment(spec.at);

    return moment === null ? spec.at : `${props.calc.dateWord(moment.day)} ${props.calc.clockFace(moment.time)}`;
  };

  const styles = StyleSheet.create({
    // ⚠️ SHRINKABLE AND CAPPED: a react-native-web View is `flex-shrink: 0`,
    // so without these a row of five chips measured 693px in a 260px column
    // and `flexWrap` never had a line to wrap at.
    cell: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 4.8,
      flexShrink: 1,
      minWidth: 0,
      maxWidth: '100%',
    },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 1.6, minWidth: 0 },
    icon: {
      width: 16.8,
      height: 16.8,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8.4,
    },
    glyph: { fontFamily: tokens['font-sans'], fontSize: 11.2, lineHeight: 16, color: tokens.faint },
  });

  return (
    <View style={styles.cell} testID={at}>
      {props.reminders.map((spec, index) => {
        const gone = dormant(spec, props, now);

        return (
          <View key={index} style={styles.chip} testID={`${at}-chip-${index}`}>
            <Chip
              label={nameOf(spec)}
              muted={gone}
              title={gone && (!isOffset(spec) || props.dated) ? props.labels.past : undefined}
              testID={`${at}-chip-${index}-label`}
            />
            <Pressable
              role="button"
              accessibilityLabel={`${props.labels.remove}: ${nameOf(spec)}`}
              dataSet={{ tip: props.labels.remove }}
              onPress={() => props.onChange(props.reminders.filter((_, other) => other !== index))}
              hitSlop={props.hitSlop}
              style={styles.icon}
              testID={`${at}-remove-${index}`}
            >
              <Text style={styles.glyph} aria-hidden>
                {props.glyphs.remove}
              </Text>
            </Pressable>
          </View>
        );
      })}

      {props.reminders.length < MAX_REMINDERS && (
        // The marker the container's outside-click test reads — `PopoverField`'s own.
        <View dataSet={props.open ? { popoverOpen: '' } : undefined}>
          <Pressable
            role="button"
            accessibilityLabel={props.labels.add}
            accessibilityState={{ expanded: props.open }}
            dataSet={{ tip: props.reminders.length === 0 ? props.labels.heading : props.labels.add }}
            onPress={props.onToggle}
            hitSlop={props.hitSlop}
            style={styles.icon}
            testID={`${at}-add`}
          >
            <Text style={styles.glyph} aria-hidden>
              {props.glyphs.add}
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

export function ReminderPanel(props: ReminderPanelProps): React.ReactElement {
  const tokens = useTokens();
  const [exact, setExact] = useState(false);
  const [day, setDay] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const at = props.testID ?? 'reminder-panel';

  /** A ticked offset is taken off again; anything already held is not added twice (the server's 422). */
  const pick = (spec: ReminderSpec): void => {
    const same = (one: ReminderSpec): boolean =>
      isOffset(spec) ? isOffset(one) && one.offset === spec.offset : !isOffset(one) && Date.parse(one.at) === Date.parse(spec.at);

    if (props.reminders.some(same)) {
      if (isOffset(spec)) props.onChange(props.reminders.filter((one) => !same(one)));
    } else if (props.reminders.length < MAX_REMINDERS) {
      props.onChange([...props.reminders, spec]);
    }
    props.onDone();
  };

  const pickAt = (face: string | null): boolean => {
    if (face === null || day === null) return false;

    const iso = instantOf(day, face);

    if (!(Date.parse(iso) > (props.now ?? Date.now()))) {
      setRefused(true);

      return false;
    }

    pick({ at: iso });

    return true;
  };

  const back = (): void => {
    setRefused(false);
    if (day !== null) setDay(null);
    else setExact(false);
  };

  const styles = StyleSheet.create({
    // `PopoverField`'s own popover box, without its placement: the anchor places it.
    panel: {
      width: 260,
      gap: 4,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 10,
      padding: 4,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.18,
      shadowRadius: 18,
    },
    hint: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      lineHeight: 18,
      color: tokens.faint,
      paddingVertical: 4,
      paddingHorizontal: 7.2,
    },
    refusal: { color: tokens.brick },
  });

  return (
    <View style={styles.panel} testID={at}>
      {!exact ? (
        <>
          {props.offsets.map((offset) => (
            <ScheduleOption
              key={offset}
              label={props.offsetName(offset)}
              on={props.reminders.some((one) => isOffset(one) && one.offset === offset)}
              past={!props.dated || props.past(offset)}
              tick={props.glyphs.tick}
              onPress={() => pick({ offset })}
              testID={`${at}-offset-${offset}`}
            />
          ))}
          {!props.dated && (
            <Text style={styles.hint} testID={`${at}-needs-due`}>
              {props.labels.needsDue}
            </Text>
          )}
          <ScheduleOption
            label={props.labels.atTime}
            on={false}
            tick={props.glyphs.tick}
            onPress={() => setExact(true)}
            testID={`${at}-exact`}
          />
        </>
      ) : (
        <>
          <ScheduleOption label={props.labels.back} on={false} tick={props.glyphs.tick} onPress={back} testID={`${at}-back`} />
          {day === null ? (
            <ScheduleCalendar
              which="due"
              calc={props.calc}
              chosen={null}
              paired={null}
              today={props.today}
              dayHeight={props.dayHeight}
              labels={props.labels}
              glyphs={props.glyphs}
              onPick={setDay}
              testID={`${at}-calendar`}
            />
          ) : (
            <ScheduleTimeList
              calc={props.calc}
              which="time"
              // Times already gone by today are not offered; a typed one is still refused.
              faces={props.calc.timeSlots().filter((face) => Date.parse(instantOf(day, face)) > (props.now ?? Date.now()))}
              chosen={null}
              isStart={false}
              offGrid
              labels={{ field: props.labels.time, noTime: props.labels.noTime, notUnderstood: props.labels.notUnderstood, placeholder: '09:30' }}
              tick={props.glyphs.tick}
              focusField={props.focusTypedField === true}
              onPick={pickAt}
              onTyped={(raw) => pickAt(props.calc.narrow(props.calc.timeSlots(), raw, true)[0] ?? null)}
              onTyping={() => setRefused(false)}
              testID={`${at}-times`}
            />
          )}
          {refused && (
            <Text style={[styles.hint, styles.refusal]} testID={`${at}-refused`}>
              {props.labels.past}
            </Text>
          )}
        </>
      )}
    </View>
  );
}
