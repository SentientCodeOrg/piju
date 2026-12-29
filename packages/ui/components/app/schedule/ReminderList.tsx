/**
 * The reminder menu, and the one row shape every list in this panel is built
 * from — the React reading of `web/schedule/picker.ts`'s `reminderItems()` and
 * `fillList()`.
 *
 * ⚠️ A REMINDER IN THE PAST NEVER FIRES, AND NOTHING SAYS SO. The scan looks
 * forward from now, so "a day before" on a task due this afternoon is a row
 * that saves cleanly, draws a bell beside the task, and then simply does
 * nothing — the worst of the three possible answers, because the reader
 * believes they are covered. So a row whose moment has gone is DISABLED as well
 * as greyed, and kept legible rather than faded away: a reader has to be able
 * to read what they cannot pick, or the list is one they count rows in.
 *
 * ⚠️ AND IT IS MEASURED AGAINST THE INSTANCE'S OWN ALL-DAY HOUR, NEVER 9 AND
 * NEVER A BROWSER GLOBAL. `reminderPast(draft, offset, now, allDayHour)` is
 * the calculator's, and `allDayHour` is `schedule.allDayHour` — the same
 * `TaskSettings::allDayHour()` the Blade partial prints into
 * `window.TASKS_REMINDER_ALL_DAY_HOUR`. One source, two readers, no drift
 * (§21.2). An instance that has moved the hour greys different rows, and that
 * is the point.
 *
 * ⚠️ "None" HAS NO MOMENT AND IS NEVER GREYED; nor is anything on an undated
 * task, which has no moment either. `reminderPast` answers false for both, so
 * this file asks it and decides nothing.
 *
 * ⚠️ THE OFFSETS COME OFF `REMINDER_OFFSETS` AND ARE NEVER RETYPED. There are
 * three copies of that list in this product already (`TaskReminder::OFFSETS`,
 * `web/schedule/picker.ts`, `packages/core/when/pick.ts`); §21.2 says the React
 * picker adds no fourth, and reading the seam is how that promise is kept.
 *
 * ⚠️ THE SEVEN NAMES ARE NOT COMPOSED HERE. They are `js`-group strings
 * ("A day before", "An hour before") that Tier B reads through `web/t.ts` and
 * hands down as `nameFor` — §3.1's rule, and the reason this file takes a
 * function rather than an offsets-to-labels map is `reminderLabel()`'s own last
 * branch: an offset nobody has a word for is shown as its own number rather
 * than mislabelled as the nearest one.
 */

import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from '../../../index';

import { useTokens } from '../../../tokens';

/** `.tasks-schedule-list`'s `max-height`. */
const LIST_HEIGHT = 208;

export interface ScheduleOptionProps {
  label: string;
  /** The tick — what the task holds now. */
  on: boolean;
  /** The ring — what Enter is about to give it, while a list is narrowed. */
  lead?: boolean;
  /** A moment that has already gone by: greyed AND unpressable. */
  past?: boolean;
  tick: React.ReactNode;
  onPress: () => void;
  testID?: string;
}

/**
 * One row of any list in this panel — the time faces, the reminders and the
 * repeat menu all draw this.
 *
 * ⚠️ THE TICK COLUMN IS ALWAYS THERE, LIT OR NOT — the sub-task sort menu's
 * rule. A row whose tick appears only when chosen moves sideways when you pick
 * it, and the rows above it stop lining up. The sheet does that with
 * `visibility: hidden`, which `@piju/ui`'s `Style` refuses (React Native has no
 * such property); an empty box of the same width is the portable spelling.
 */
export function ScheduleOption(props: ScheduleOptionProps): React.ReactElement {
  const tokens = useTokens();
  const past = props.past === true;
  const [hovered, setHovered] = useState(false);
  // ⚠️ GATED ON `!past` — `.tasks-schedule-option.is-past:hover`
  // (`app-drawer.css:3755`) reasserts `background: none; color: var(--faint)`,
  // i.e. a past/disabled row shows no hover at all, and RN style arrays only
  // ever ADD a property, so leaving this ungated would still paint the tint.
  const showHover = hovered && !past;

  const styles = StyleSheet.create({
    // `.tasks-schedule-option` — 34px tall, radius 7, `.8rem`/600.
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      minHeight: 34,
      paddingHorizontal: 7.2,
      borderRadius: 7,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
    },
    // `.is-lead` is `inset 0 0 0 1px var(--accent)` in the sheet. A ring and
    // not a fill: the one filled thing on this panel is the chosen day, and a
    // second would be a second answer. The transparent border above is what
    // keeps lighting it from moving the row.
    lead: { borderColor: tokens.accent },
    // `.tasks-schedule-option:hover` (`app-drawer.css:3714`) — `background:
    // var(--surface-2)`. Ordered before `labelOn`/`labelPast` below so those
    // still win on top of it, the way `.is-on`/`.is-past` outrank the bare
    // `:hover` rule by coming later in the sheet at equal specificity.
    optionHovered: { backgroundColor: tokens['surface-2'] },
    tick: { width: 12.8, alignItems: 'center' },
    tickGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16,
      color: tokens.accent,
    },
    tickGlyphPast: { color: tokens.faint },
    label: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      fontWeight: 600,
      color: tokens['ink-soft'],
    },
    // Same rule, the colour half: `:hover` is `color: var(--ink)`.
    labelHovered: { color: tokens.ink },
    labelOn: { color: tokens['accent-deep'] },
    labelPast: { color: tokens.faint },
  });

  return (
    <Pressable
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ checked: props.on, disabled: past }}
      aria-current={props.on ? 'true' : undefined}
      disabled={past}
      onPress={props.onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={[styles.option, props.lead === true && styles.lead, showHover && styles.optionHovered]}
      testID={props.testID}
    >
      <View style={styles.tick} aria-hidden>
        {props.on ? <Text style={[styles.tickGlyph, past && styles.tickGlyphPast]}>{props.tick}</Text> : null}
      </View>

      <Text
        style={[styles.label, showHover && styles.labelHovered, props.on && styles.labelOn, past && styles.labelPast]}
        numberOfLines={1}
      >
        {props.label}
      </Text>
    </Pressable>
  );
}

export interface ReminderListProps {
  /** Native sheets already own scrolling; avoid a nested Android scroll responder. */
  scroll?: boolean;
  /** `REMINDER_OFFSETS` off the seam — never a fourth copy. */
  offsets: readonly number[];
  /** The offset the draft is holding; `null` is "no reminder". */
  chosen: number | null | undefined;
  /** Already composed by Tier B from the `js` group — see this file's docblock. */
  nameFor: (offset: number | null) => string;
  /** `reminderPast(draft, offset, undefined, schedule.allDayHour)`, asked per row. */
  past: (offset: number) => boolean;
  tick: React.ReactNode;
  onPick: (offset: number | null) => void;
  testID?: string;
}

export function ReminderList(props: ReminderListProps): React.ReactElement {
  const styles = StyleSheet.create({ list: { maxHeight: LIST_HEIGHT } });
  const at = props.testID ?? 'schedule-reminders';
  const List = props.scroll === false ? View : ScrollView;

  return (
    <List style={props.scroll === false ? undefined : styles.list} testID={at}>
      <ScheduleOption
        label={props.nameFor(null)}
        on={props.chosen === null}
        tick={props.tick}
        onPress={() => props.onPick(null)}
        testID={`${at}-option-none`}
      />

      {props.offsets.map((offset) => (
        <ScheduleOption
          key={offset}
          label={props.nameFor(offset)}
          on={props.chosen === offset}
          past={props.past(offset)}
          tick={props.tick}
          onPress={() => props.onPick(offset)}
          testID={`${at}-option-${offset}`}
        />
      ))}
    </List>
  );
}
