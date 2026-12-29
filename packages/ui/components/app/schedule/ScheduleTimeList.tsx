/**
 * A clock face, typed or picked — the React reading of `web/schedule/picker.ts`'s
 * `fillTimeList()`/`applyTyped()` and of the two `[data-schedule-typed]` boxes
 * in `schedule-picker.blade.php`.
 *
 * ⚠️ THE BOX AND THE LIST ARE ONE CONTROL, NOT TWO. They used to ignore each
 * other completely — the list sat at forty-eight rows while the box narrowed to
 * one — so a reader had to decide up front which of the two they were using.
 * `narrow()` off the calculator is what makes the digits move the list under
 * them, and it is READ here, never re-derived: half past nine is `930`, `0930`,
 * `9:30`, `9.30` and `9pm` to different people, and exactly one function in this
 * product knows that (§21.2).
 *
 * ⚠️ THE HEAD OF A START LIST IS "No time", AND ONLY WHILE THE BOX IS EMPTY.
 * It is the way OUT of the forty-eight faces from the tab the reader is already
 * on — the same call the All Day switch makes on the other tab. It is not a
 * match for `9`, so a row that stayed at the head of a narrowed list would be
 * the one thing Enter could not mean. The end list is offered none: an end with
 * nothing to end is the LENGTH being cleared, and emptying the box says that.
 *
 * ⚠️ A TYPED TIME COMMITS ON BLUR TOO, NOT ONLY ON ENTER — `onChange`'s own
 * note: a reader who types `930` and then presses OK has said what they mean.
 * The DOM `change` event fires on blur only when the value actually moved, and
 * `@piju/ui`'s `TextInput` has no such event, so `touched` below stands in for
 * it. Without that stand-in, clicking a row in the list would blur the box
 * first and commit whatever happened to be in it.
 *
 * ⚠️ A REFUSAL PUTS THE OLD VALUE BACK, and does it by REMOUNTING the field.
 * `@piju/ui`'s `TextInput` is deliberately uncontrolled (no `value` prop — see
 * its own docblock), so `revertTyped()`'s straight write onto the node has no
 * portable spelling; bumping a `key` is what `SpaceCreate.tsx` and
 * `FacePicker.tsx` already do for the same reason, and `autoFocus` on the
 * remount is what keeps the caret where Enter left it.
 */

import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from '../../../index';

import { useTokens } from '../../../tokens';
import { ScheduleOption } from './ReminderList';

/** The three rows that hold a clock face, named as `data-schedule-row` names them. */
export type ScheduleTimeRow = 'time' | 'start-time' | 'end-time';

/**
 * The scroller's own handle, named STRUCTURALLY by the two members this file
 * touches and never as a DOM type — `SettingsRail.tsx`'s rule, and the reason
 * is the same: `resources/js/ui/` compiles where there is no `lib.dom` at all.
 * react-native-web hands back an element carrying `scrollTop`; React Native
 * hands back a ScrollView carrying `scrollTo`. Neither is required, and a
 * platform with neither simply opens the list at the top.
 */
interface Scrollable {
  scrollTop?: number;
  scrollTo?: (options: { y: number; animated?: boolean }) => void;
}

/** `.tasks-schedule-option`'s own `min-height`, and `.tasks-schedule-list`'s `max-height`. */
const ROW_HEIGHT = 34;
const LIST_HEIGHT = 208;

/**
 * The calculator this component asks, and NOT ONE MEMBER MORE —
 * `ScheduleCalendarCalc`'s own precedent (`ScheduleCalendar.tsx:112-129`).
 *
 * ⚠️ TWO OF `ScheduleCalc`'s TWENTY, AND NEITHER IS A SUM THIS FILE COULD DO.
 * `narrow` is the one function in the product that knows half past nine is
 * `930`, `0930`, `9:30`, `9.30` and `9pm`; `clockFace` is the reader's own
 * language writing a face down. The faces themselves arrive as a prop, built
 * by whoever knows whether this row is a start or an end — so taking the
 * whole calculator here would have carried recurrence, reminders and the
 * month grid into a list of clock faces.
 */
export interface ScheduleTimeListCalc {
  /** The faces still worth showing while somebody types. */
  narrow(faces: string[], query: string, offGrid: boolean): string[];
  /** A clock face as the reader's own language writes it. The label, never the value. */
  clockFace(face: string | null): string;
}

export interface ScheduleTimeListProps {
  calc: ScheduleTimeListCalc;
  which: ScheduleTimeRow;
  /** `timeSlots(START_MINUTES)` for a start, `endSlots(due_time)` for an end. */
  faces: string[];
  /** The face the draft is holding, which wears the tick and opens the box. */
  chosen: string | null;
  /**
   * Whether this row holds a START — the head row, and `narrow`'s `offGrid`.
   * `09:07` is a legal answer on a start and is not one on an end, where every
   * face `endSlots()` offers has already been ruled legal.
   */
  isStart: boolean;
  /** Offer a typed time off the half-hour grid (19:15); defaults to `isStart`. */
  offGrid?: boolean;
  labels: {
    /** The field's accessible name — `app.due_time` or `app.schedule_end`. */
    field: string;
    /** `schedule_no_time`, composed by Tier B. */
    noTime: string;
    /** `schedule_time_not_understood`, composed by Tier B. */
    notUnderstood: string;
    placeholder: string;
  };
  tick: React.ReactNode;
  /**
   * Whether to put the caret in the box as the row opens — `focusTyped()`'s
   * own question, asked of the host because it is a platform one. On a touch
   * screen the focus raises the keyboard, which covers the list underneath, so
   * a reader who meant to pick a row is shown a way to type instead.
   */
  focusField: boolean;
  onPick: (face: string | null) => void;
  /** Whether the typed text was taken. False puts the old value back. */
  onTyped: (raw: string) => boolean;
  /** Somebody is typing: the refusal on screen dies before they finish. */
  onTyping: () => void;
  testID?: string;
}

export function ScheduleTimeList(props: ScheduleTimeListProps): React.ReactElement {
  const tokens = useTokens();
  const { calc } = props;

  const [query, setQuery] = useState('');
  const [touched, setTouched] = useState(false);
  const [generation, setGeneration] = useState(0);

  // ⚠️ THE BOX WEARS THE SAME FACE AS THE ROWS UNDER IT, and it can:
  // `parseTypedTime()` reads a meridiem, so `1:30 PM` written here comes back
  // as 13:30 when it is committed.
  const held = calc.clockFace(props.chosen);
  const text = touched ? query : held;

  // ⚠️ NEVER SEEDED FROM THE TASK'S OWN TIME. `view.query` is set only by the
  // input and cleared by both doors of a layer; seeding it would narrow the
  // list to the one answer the reader already has.
  const narrowed = calc.narrow(props.faces, touched ? query : '', props.offGrid ?? props.isStart);

  const options: Array<{ value: string | null; label: string }> = narrowed.map((face) => ({
    value: face,
    label: calc.clockFace(face),
  }));

  if (props.isStart && !touched) options.unshift({ value: null, label: props.labels.noTime });

  // ⚠️ THE LEAD IS NOT THE TICK. The tick says what the task holds now; this
  // says what Enter is about to give it, and while a list is narrowed those are
  // usually different rows.
  const lead = touched && query !== '' && narrowed.length !== 0 ? narrowed[0] : null;

  // ⚠️ HELD AS `unknown` AND NARROWED AT THE POINT OF USE. The primitive's own
  // ref type is the platform's element, and naming that type here is exactly
  // what `TierAStaysPortableTest` refuses; what this file actually wants is the
  // two members below and nothing else.
  const listRef = useRef<unknown>(null);
  const wanted = lead ?? props.chosen;
  const wantedIndex = options.findIndex((option) => option.value === wanted);

  useEffect(() => {
    const scroller = listRef.current as Scrollable | null;

    if (scroller === null || wantedIndex < 1) return;

    // ⚠️ AN APPROXIMATION OF `scrollIntoView({ block: 'nearest' })`, AND IT IS
    // NAMED AS ONE. Nothing portable can ask an element where it sits, so the
    // row's own `min-height` stands in: bring the wanted row to the bottom edge
    // of the list, which is what `nearest` does for a row below the fold in a
    // list that is at the top. Without it a task due at four in the afternoon
    // opens its time row at midnight.
    const y = Math.max(0, (wantedIndex + 1) * ROW_HEIGHT - LIST_HEIGHT);

    if (typeof scroller.scrollTo === 'function') scroller.scrollTo({ y, animated: false });
    else scroller.scrollTop = y;
  }, [wantedIndex]);

  function commit(): void {
    const taken = props.onTyped(text);

    setTouched(false);
    setQuery('');

    if (!taken) setGeneration((count) => count + 1);
  }

  const styles = StyleSheet.create({
    // `.tasks-schedule-input` — full width, 1.9rem tall, radius 8.
    field: {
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
    list: { maxHeight: LIST_HEIGHT },
    // `.tasks-schedule-nothing`.
    nothing: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      lineHeight: 18,
      fontWeight: 600,
      color: tokens.faint,
      paddingVertical: 8,
      paddingHorizontal: 7.2,
    },
  });

  const at = props.testID ?? `schedule-times-${props.which}`;

  return (
    <View testID={at}>
      <TextInput
        key={`${props.which}-${generation}`}
        style={styles.field}
        accessibilityLabel={props.labels.field}
        placeholder={props.labels.placeholder}
        placeholderTextColor={tokens.faint}
        defaultValue={held}
        autoFocus={props.focusField}
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        onChangeText={(next) => {
          setTouched(true);
          setQuery(next);
          props.onTyping();
        }}
        onSubmitEditing={commit}
        onBlur={() => {
          if (touched) commit();
        }}
        testID={`${at}-typed`}
      />

      <ScrollView
        ref={(node) => {
          listRef.current = node;
        }}
        style={styles.list}
        testID={`${at}-list`}
      >
        {options.map((option) => (
          <ScheduleOption
            key={option.value ?? 'none'}
            label={option.label}
            on={option.value === props.chosen}
            lead={lead !== null && option.value === lead}
            tick={props.tick}
            onPress={() => props.onPick(option.value)}
            testID={`${at}-option-${option.value ?? 'none'}`}
          />
        ))}

        {options.length === 0 && (
          <Text style={styles.nothing} testID={`${at}-nothing`}>
            {props.labels.notUnderstood}
          </Text>
        )}
      </ScrollView>
    </View>
  );
}
