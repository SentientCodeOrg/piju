/**
 * The date panel of the quick-add box: the four quick picks, a month
 * calendar, the Time/Duration/Repeat rows under it, and the clear button —
 * the React reading of the `@else` branch of
 * `resources/views/app/partials/quick-add-pick.blade.php` (lines 114-260) and
 * of the functions in `resources/js/web/quickAdd/box.ts` that filled it —
 * `drawCalendar()`, `drawWhen()`, `optionList()`, `drawDayClear()` — before
 * round 4b-ii (2026-09-18) deleted the file.
 *
 * ⚠️ IT DRAWS `.tasks-schedule-*`, WHICH IS NOT ITS OWN CSS. Those rules live
 * in `resources/css/app-drawer.css:3216-3957` under a header that calls them
 * the drawer's — `DatePanelProps`' own docblock in `../quickAddView.ts` says
 * so, and the sibling `app/schedule/` family (`SchedulePicker.tsx`,
 * `ScheduleCalendar.tsx`, `ScheduleRepeat.tsx`, `ReminderList.tsx`) already
 * draws that exact stylesheet from Tier A with `useTokens()` and
 * `StyleSheet.create` rather than class names — every measurement below is
 * ported from there, cited to its own CSS rule, the same way that family
 * cites `app-drawer.css` line by line. `ScheduleOption` (from the sibling
 * `ReminderList.tsx`) is reused as-is for the three option lists below: it
 * already matches `.tasks-schedule-option`/`.tasks-schedule-list` exactly and
 * a second implementation of the same tick-column row would be the drift
 * `SchedulePicker.tsx`'s own docblock warns two renderers of one thing invite.
 *
 * ⚠️ TIME AND DURATION ARE INERT WITHOUT A DATE — measured in a browser, not
 * read off the markup (see the batch brief). `box.ts`'s `drawWhen()` disabled
 * the row's own `<button>` rather than hiding it (`can.time = Boolean(parsed.
 * dueDate)`, `can.length = Boolean(parsed.dueDate && parsed.dueTime)`), so a
 * press on a disabled row never reached the handler; `locked` below drives
 * `Pressable`'s own `disabled`, which is the same guarantee. Repeat is never
 * gated — a rule with no date still anchors to today (`TaskRecurrenceService
 * ::firstRunDate()`), which `box.ts`'s `can.repeat = true` already said.
 *
 * ⚠️ THE FOUR THINGS THIS PANEL CANNOT WORK OUT FOR ITSELF ARE PROPS, AND
 * ALL FOUR ARE NOW IN `DatePanelProps`. An earlier draft of that contract
 * carried none of them and this file guessed at all four; each guess is
 * recorded here because each was WRONG on screen, not merely missing:
 *
 *   1. `icon`. `SchedulePickerGlyphs` hands the sibling family a
 *      `React.ReactNode` per icon and Tier A cannot draw a Font Awesome `<i>`
 *      itself (`TierAStaysPortableTest` refuses the tag, and the class name
 *      with it). With no channel this file drew every icon position in the
 *      Blade as an empty slot: eleven marks — four quick picks, three nav
 *      buttons, three row heads and their chevrons, the tick on every option
 *      row and the clear button's ✕ — simply absent.
 *
 *   2. `monthLabel`. `ScheduleCalendar.tsx`'s own `monthName` is Tier B
 *      (`Intl`, kept out of Tier A on purpose — see that file's docblock), so
 *      a panel handed only `{year, month}` drew `09/2026` where
 *      `.tasks-schedule-month` says "September 2026". The container spells it,
 *      exactly as it already spells the seven weekday heads.
 *
 *   3. `dueDateImplied`. `box.ts`'s `drawDayClear()` read
 *      `parsed.dueDateImplied` — the date came from a repeat rule's own token
 *      rather than from a span in the sentence — to choose between "Clear the
 *      date" and "Clear the time". This file approximated it as "a repeat
 *      rule is set alongside a date", which is wrong for every dated sentence
 *      that also repeats ("monday every week" offered to clear the TIME, and
 *      there was no time), and equally wrong for a repeat-implied date once
 *      the reader added an hour.
 *
 *   4. `repeatText`. The repeat row's face for a rule the five preset rows
 *      cannot tick, which `box.ts:3379` sliced out of the sentence itself.
 *      With only `repeatRule` to go on this file said the bare frequency
 *      word, so "every 2 weeks" read as "Every week" — the interval dropped
 *      from the one place the reader could check it, in a phrase that reads
 *      perfectly right. See `repeatValueText()` below; closed in round 4b-ii.
 *
 * ⚠️ A DIRECT CHILD, PER ROW, WITH NO WRAPPER. The six week rows are `View
 * role="row"` siblings straight under the `role="grid"` View, each holding its
 * seven day `Pressable`s directly — the same shape `ScheduleCalendar.tsx`
 * already uses, and the shape this tree needs: a `key`-only wrapper `View` in
 * a grid has made an insert throw elsewhere in this product.
 *
 * ⚠️ ROUND 4b-ii, FINDING 5: NOT FIXED HERE — THE 300px BELONGS TO THE
 * WRAPPER, NOT THIS ROOT. `.tasks-qa-panel--date { width: 300px; }`
 * (`app-quick-add.css:585`, before that file's round 6, 2026-09-18 deletion —
 * the line is history) overrides `.tasks-qa-panel`'s own generic `width:
 * max-content` ON THE SAME ELEMENT that also carries `.tasks-qa-panel`'s
 * `padding: .5rem` and `border: 1px solid` — one box, one number. In React
 * those live in two different files: `QuickAddBox.tsx` draws the padded,
 * bordered wrapper (`styles.panel`, owned by another agent this round) and
 * this file draws what sits inside it. Measured with this round's own
 * fixture (`scratchpad/fixpanels/`, the real `QuickAddBox` + real store, a
 * real Chrome): with NO width set here, this root's own content already
 * measures 302px — close to the Blade's 300 on its own — while the WRAPPER
 * around it measures 320px, i.e. content (302) + the wrapper's own padding
 * and border (16 + 2 = 18) = 320, confirmed additive. Giving this root an
 * explicit `width: 300` (tried, then reverted) brings the CONTENT to exactly
 * 300 but the WRAPPER to 318 — still 18px over the Blade's number, because
 * the wrapper's own chrome sits OUTSIDE whatever this file declares. Worse:
 * if `QuickAddBox.tsx` is later fixed the Blade's own way — a per-picker
 * `width: 300` on `styles.panel` itself, mirroring `.tasks-qa-panel--date`
 * — a `width: 300` declared HERE as well would fight it: the wrapper's own
 * CONTENT box would then be 300 − 18 = 282px, a `View` with an explicit
 * width opts out of `alignItems: 'stretch'`, and this root would overflow
 * that 282px box by 18px, and `styles.panel` now scrolls (`overflowY:
 * 'auto'`, added for finding 1), so the overflow would be a scrollbar rather
 * than a spill — the same 18px either way. The fix belonged in
 * `QuickAddBox.tsx`, and landed there: a per-picker override on
 * `styles.panel` alongside the existing `styles.panelEnd` pattern
 * (`pick.name === 'date' && styles.panelDate`, `panelDate: { width: 300 }`).
 * Still not a width on this root, and this paragraph stays as the argument
 * for why not.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { ScheduleOption } from '@piju/ui/components/app/schedule/ReminderList';
import { clockLabel } from '@piju/core/when/format';
import type { Cell, Repeat } from '../quickAddSpec';
import type { DatePanelProps } from '../quickAddView';

const AT = 'date-panel';

/** `.tasks-schedule-option`'s own `min-height`, and `.tasks-schedule-list`'s `max-height`. */
const ROW_HEIGHT = 34;
const LIST_HEIGHT = 208;

/**
 * The four quick picks, in the partial's own order, each with the Font
 * Awesome mark it prints (`quick-add-pick.blade.php:132-148`).
 *
 * ⚠️ `fa-moon` IS TONIGHT'S AND `fa-sun` IS TOMORROW'S, which reads backwards
 * until you notice tonight is an HOUR (today at six) and tomorrow is a day.
 * Read off the partial rather than chosen, the way `web/app/schedule/
 * glyphs.tsx` reads the drawer's.
 */
const QUICKS: Array<['today' | 'tonight' | 'tomorrow' | 'week', keyof DatePanelProps['labels'], string]> = [
  ['today', 'quickToday', 'fas fa-calendar-day'],
  ['tonight', 'quickTonight', 'fas fa-moon'],
  ['tomorrow', 'quickTomorrow', 'fas fa-sun'],
  // ⚠️ "IN 7 DAYS", NOT "NEXT WEEK" — `quick_in_a_week`'s own word, and the
  // one place quick add's four picks differ from the drawer's own four.
  ['week', 'quickInAWeek', 'fas fa-calendar-plus'],
];

type RepeatKind = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'weekdays';

/**
 * Which of the five offered rules a parsed one IS, or null for the rest —
 * `box.ts`'s own `repeatKindOf()`, ported verbatim. Not one of
 * `quickAddCalc.ts`'s exports, and rightly not: it is what decides which row
 * of THIS list wears a tick, not shared arithmetic.
 */
function repeatKindOf(rule: Repeat | null): RepeatKind | null {
  if (rule === null || Number(rule.interval) !== 1) return null;

  const days = rule.weekdays || [];

  if (rule.frequency === 'weekly' && days.length > 0) {
    return days.join(',') === '1,2,3,4,5' ? 'weekdays' : null;
  }

  if (days.length !== 0) return null;

  return rule.frequency === 'daily' || rule.frequency === 'weekly'
    || rule.frequency === 'monthly' || rule.frequency === 'yearly'
    ? (rule.frequency as RepeatKind)
    : null;
}

function repeatKindLabel(kind: RepeatKind | null, labels: DatePanelProps['labels']): string {
  switch (kind) {
    case 'daily': return labels.repeatDaily;
    case 'weekly': return labels.repeatWeekly;
    case 'monthly': return labels.repeatMonthly;
    case 'yearly': return labels.repeatYearly;
    case 'weekdays': return labels.repeatWeekdays;
    default: return '';
  }
}

/**
 * What the repeat row says on its face — `box.ts:3364`'s own `repeatSaid()`,
 * both of its branches.
 *
 * ⚠️ THE TWO BRANCHES ANSWER IN DIFFERENT VOICES AND THAT IS THE POINT. A
 * rule one of the five rows can tick is said in the PRODUCT's words, the
 * translated label the row itself carries (`t(known.key)` there,
 * `repeatKindLabel()` here) — so an Italian reader who typed `each week` sees
 * "Ogni settimana", not their own English back. Everything else — an interval
 * past 1, weekdays outside the Monday-Friday preset — is said in the READER's
 * words, sliced straight out of the sentence.
 *
 * ⚠️ ROUND 4b-ii, FINDING 6, CLOSED HERE: `repeatText` IS THAT SLICE AND IT
 * ARRIVES ALREADY DECIDED. Until this round this function had only `rule`, so
 * "every 2 weeks" came out as `repeatWeekly` — "Every week", the same phrase a
 * plain weekly rule gets, with the interval silently dropped from the one
 * place the reader could check it. It could not be composed here either: Tier
 * A cannot call `t()` (see this file's own top docblock) and `labels.
 * repeatWeekly` is a finished sentence in three locales, not a template a
 * number can be dropped into without breaking Italian and Spanish plural
 * agreement. And it must not be composed ANYWHERE: `quick_add_words.every` is
 * `every|each`, so a reader who wrote `each 2 weeks` has to read `each 2
 * weeks` back — a string built from `rule.interval` plus a word would reword
 * them. So the sentence's own text is what travels, and it travels null for
 * every rule the rows above can tick, which is the preset branch saying "not
 * mine". See `DatePanelProps.repeatText` and `QuickAddBoxProps.repeatText`.
 *
 * ⚠️ THE `rule === null` GUARD COMES FIRST, AND NOT ONLY FOR TIDINESS.
 * `repeatText` is null for no rule AND for a preset rule; an empty row and a
 * ticked one are told apart by the RULE, never by the text.
 */
function repeatValueText(
  rule: Repeat | null,
  repeatText: string | null,
  labels: DatePanelProps['labels']
): string {
  if (rule === null) return '';

  const kind = repeatKindOf(rule);

  if (kind !== null) return repeatKindLabel(kind, labels);

  if (repeatText !== null && repeatText !== '') return repeatText;

  // ⚠️ THE LAST RESORT, AND IT IS REACHED ONLY WHERE `box.ts` WOULD ALSO HAVE
  // SAID NOTHING USEFUL: a rule the rows cannot tick whose token is not in the
  // sentence at all — the pickers write a rule the reader never typed. `box.
  // ts:3379` answered `''` there (no mark, nothing to slice); the bare
  // frequency word is strictly more than that and strictly less than the
  // truth, which is why it is below the slice and not instead of it.
  return repeatKindLabel(
    rule.frequency === 'daily' || rule.frequency === 'weekly'
      || rule.frequency === 'monthly' || rule.frequency === 'yearly'
      ? (rule.frequency as RepeatKind)
      : null,
    labels
  );
}

/** Structural, never a DOM type — the two members `DateOptionList`'s scroll effect touches. */
interface Scrollable {
  scrollTop?: number;
  scrollTo?: (options: { y: number; animated?: boolean }) => void;
}

/**
 * One scrollable list of `ScheduleOption` rows, scrolled to the chosen one —
 * `box.ts`'s `optionList()`, whose own last lines were exactly this:
 * `host.querySelector('.tasks-schedule-option.is-on')` `.scrollIntoView({
 * block: 'nearest' })`. Shared by the Time and Duration layers; the Repeat
 * layer builds its own six rows (one of them, "Does not repeat", has no
 * member of `items` to be) but is short enough (204px of 208) that the same
 * effect would rarely fire, so it is spared the extra generic.
 */
function DateOptionList<T extends string | number>(props: {
  items: T[];
  chosen: T | null;
  labelFor: (item: T) => string;
  /** `optionList()` appended `<i class="fas fa-check">` to every row (`box.ts:3202`, before round 4b-ii, 2026-09-18, deleted the file). */
  tick: React.ReactNode;
  onPick: (item: T) => void;
  testID: string;
}): React.ReactElement {
  const listRef = useRef<unknown>(null);
  const chosenIndex = props.items.findIndex((item) => item === props.chosen);

  useEffect(() => {
    const scroller = listRef.current as Scrollable | null;

    if (scroller === null || chosenIndex < 1) return;

    const y = Math.max(0, (chosenIndex + 1) * ROW_HEIGHT - LIST_HEIGHT);

    if (typeof scroller.scrollTo === 'function') scroller.scrollTo({ y, animated: false });
    else scroller.scrollTop = y;
  }, [chosenIndex]);

  return (
    <ScrollView
      ref={(node) => {
        listRef.current = node;
      }}
      style={{ maxHeight: LIST_HEIGHT }}
      testID={props.testID}
    >
      {props.items.map((item) => (
        <ScheduleOption
          key={String(item)}
          label={props.labelFor(item)}
          on={item === props.chosen}
          tick={props.tick}
          onPress={() => props.onPick(item)}
          testID={`${props.testID}-option-${String(item)}`}
        />
      ))}
    </ScrollView>
  );
}

/**
 * One of the three rows under the calendar: a word, the value it is holding,
 * and the layer under it — `.tasks-schedule-rowwrap`/`.tasks-schedule-rowbtn`
 * /`.tasks-schedule-layer`, the same shape `SchedulePicker.tsx`'s own
 * `ScheduleRowShell` already draws for the drawer.
 *
 * ⚠️ `locked` DRIVES `Pressable`'s OWN `disabled`, WHICH IS THE ENFORCEMENT.
 * A locked row's press never reaches `onToggle` at all — the same guarantee
 * `box.ts`'s real `<button disabled>` gave the vanilla arm.
 */
function DateRow(props: {
  testID: string;
  label: string;
  value: string;
  /** The row's own mark — `fa-clock`, `fa-hourglass-half`, `fa-repeat`. */
  glyph: React.ReactNode;
  /** `.tasks-schedule-rowchevron`, the same `fa-chevron-right` on all three. */
  chevron: React.ReactNode;
  locked: boolean;
  open: boolean;
  onToggle: () => void;
  children?: React.ReactNode;
}): React.ReactElement {
  const tokens = useTokens();
  const [hovered, setHovered] = useState(false);

  const styles = StyleSheet.create({
    // `.tasks-schedule-rowbtn` — 40px, radius 8, `.82rem`/600.
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8.8,
      minHeight: 40,
      paddingHorizontal: 5.6,
      borderRadius: 8,
    },
    // `.tasks-schedule-rowbtn:hover` (`app-drawer.css:3631`).
    rowHovered: { backgroundColor: tokens['surface-2'] },
    // The icons line up as a column of their own, or the three words start at
    // three different places down the panel — `SchedulePicker.tsx`'s own
    // `ScheduleRowShell` style, which draws the same stylesheet.
    glyph: {
      width: 16,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 18,
      color: tokens.faint,
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      fontWeight: 600,
      color: tokens['ink-soft'],
    },
    labelHovered: { color: tokens.ink },
    // `.tasks-schedule-rowbtn:disabled` (`:3644`).
    labelLocked: { color: tokens.faint },
    value: {
      flex: 1,
      minWidth: 0,
      textAlign: 'right',
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      fontWeight: 700,
      color: tokens.ink,
    },
    // Nothing chosen yet reads as an invitation rather than as a value.
    valueEmpty: { color: tokens.faint, fontWeight: 500 },
    valueLocked: { color: tokens.faint, fontWeight: 500 },
    // `.tasks-schedule-rowchevron` — `SchedulePicker.tsx`'s own `chevron`.
    chevron: { fontFamily: tokens['font-sans'], fontSize: 9.6, lineHeight: 14, color: tokens.faint },
    // `.tasks-schedule-layer` — indented and ruled off.
    layer: {
      marginTop: 1.6,
      marginBottom: 5.6,
      marginLeft: 15.2,
      paddingLeft: 8,
      borderLeftWidth: 2,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
  });

  return (
    <View testID={props.testID}>
      <Pressable
        role="button"
        accessibilityLabel={props.label}
        accessibilityState={{ expanded: props.open, disabled: props.locked }}
        disabled={props.locked}
        onPress={props.onToggle}
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => setHovered(false)}
        style={[styles.row, !props.locked && hovered && styles.rowHovered]}
        testID={`${props.testID}-open`}
      >
        <Text style={styles.glyph} aria-hidden>
          {props.glyph}
        </Text>
        <Text style={[styles.label, !props.locked && hovered && styles.labelHovered, props.locked && styles.labelLocked]}>
          {props.label}
        </Text>
        <Text
          style={[styles.value, props.value === '' && styles.valueEmpty, props.locked && styles.valueLocked]}
          numberOfLines={1}
          testID={`${props.testID}-value`}
        >
          {props.value}
        </Text>
        <Text style={styles.chevron} aria-hidden>
          {props.chevron}
        </Text>
      </Pressable>

      {props.open && (
        <View style={styles.layer} testID={`${props.testID}-layer`}>
          {props.children}
        </View>
      )}
    </View>
  );
}

export function DatePanel(props: DatePanelProps): React.ReactElement {
  const tokens = useTokens();
  const timeFormat = props.timeFormat ?? '24h';

  const [hoveredQuick, setHoveredQuick] = useState<string | null>(null);
  const [hoveredNav, setHoveredNav] = useState<'prev' | 'home' | 'next' | null>(null);
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);
  const [hoveredClear, setHoveredClear] = useState(false);

  const hasDate = props.dueDate !== null;
  // ⚠️ THE LENGTH ROW WAITS FOR THE HOUR TOO — `box.ts`'s `can.length =
  // Boolean(parsed.dueDate && parsed.dueTime)`. A length is written as an
  // END, and an end needs a start.
  const timeLocked = !hasDate;
  const lengthLocked = !hasDate || props.dueTime === null;

  const timeOpen = props.when === 'time' && !timeLocked;
  const lengthOpen = props.when === 'length' && !lengthLocked;
  const repeatOpen = props.when === 'repeat';

  const timeValue = clockLabel(props.dueTime, timeFormat);
  const lengthValue = props.dueDuration !== null ? props.lengthLabel(props.dueDuration) : '';
  const repeatValue = repeatValueText(props.repeatRule, props.repeatText, props.labels);

  // `box.ts`'s own `drawDayClear()`, verbatim: `implied ? (dueTime ? 'time'
  // : '') : 'date'`, keyed off `parsed.dueDateImplied` — which is now a prop
  // rather than the guess this file used to make (see its top docblock).
  // `dueDate === null` is answered directly: hidden, matching the Blade's own
  // comment, "there is nothing to clear".
  const clears: '' | 'date' | 'time' = !hasDate
    ? ''
    : props.dueDateImplied ? (props.dueTime !== null ? 'time' : '') : 'date';

  const repeatRows: Array<{ key: string; label: string; kind: RepeatKind | null }> = [
    { key: 'daily', label: props.labels.repeatDaily, kind: 'daily' },
    { key: 'weekly', label: props.labels.repeatWeekly, kind: 'weekly' },
    { key: 'monthly', label: props.labels.repeatMonthly, kind: 'monthly' },
    { key: 'yearly', label: props.labels.repeatYearly, kind: 'yearly' },
    { key: 'weekdays', label: props.labels.repeatWeekdays, kind: 'weekdays' },
    // ⚠️ LAST, NOT FIRST — `box.ts`'s own `REPEATS.map(...).concat([{value:
    // '', label: t('repeat_none')}])`.
    { key: 'none', label: props.labels.repeatNone, kind: null },
  ];
  const activeKind = props.repeatRule === null ? null : repeatKindOf(props.repeatRule);

  const weeks: Cell[][] = [];

  for (let start = 0; start < props.cells.length; start += 7) {
    weeks.push(props.cells.slice(start, start + 7));
  }

  const styles = StyleSheet.create({
    // `.tasks-schedule-quick` — four equal columns, `margin: .25rem 0 .5rem`.
    // A CSS grid is refused in Tier A; four `flex: 1` boxes are the same four
    // columns (`ScheduleCalendar.tsx`'s own week row makes the identical
    // substitution for seven).
    quick: { flexDirection: 'row', gap: 4.8, marginTop: 4, marginBottom: 8 },
    quickButton: {
      flex: 1,
      minWidth: 0,
      minHeight: 40,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 5.6,
      paddingHorizontal: 3.2,
      backgroundColor: tokens['surface-2'],
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
      borderRadius: 9,
    },
    // `.tasks-schedule-quick-btn:hover` (`app-drawer.css:3435`).
    quickButtonHovered: { borderColor: tokens.accent, backgroundColor: tokens['accent-tint'] },
    // `.tasks-schedule-quick-btn > i` — `.82rem`, `--muted`, and `--accent` on
    // the button's own hover. `SchedulePicker.tsx`'s `quickGlyph`, to the
    // pixel: one stylesheet, two readings of it would drift.
    quickGlyph: { fontFamily: tokens['font-sans'], fontSize: 13.12, lineHeight: 18, color: tokens.muted },
    quickGlyphHovered: { color: tokens.accent },
    quickLabel: {
      maxWidth: '100%',
      fontFamily: tokens['font-sans'],
      fontSize: 10.24,
      lineHeight: 14,
      fontWeight: 700,
      color: tokens['ink-soft'],
    },
    quickLabelHovered: { color: tokens['accent-deep'] },
    // `.tasks-schedule-cal` — `margin: 0 0 .35rem`.
    cal: { marginBottom: 5.6 },
    // `.tasks-schedule-calnav` — `gap: .15rem`, `margin: 0 0 .25rem`.
    nav: { flexDirection: 'row', alignItems: 'center', gap: 2.4, marginBottom: 4 },
    // `.tasks-schedule-month` — `.8rem`/800, ellipsised.
    month: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      fontWeight: 800,
      color: tokens.ink,
    },
    // `.tasks-schedule-navbtn` — 1.7rem square, radius 8.
    navButton: {
      width: 27.2,
      height: 27.2,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
    },
    // `.tasks-schedule-navbtn:hover` (`:3496`).
    navButtonHovered: { backgroundColor: tokens['surface-2'] },
    // `.tasks-schedule-navbtn > i` — `ScheduleCalendar.tsx`'s own `navGlyph`.
    navGlyph: { fontFamily: tokens['font-sans'], fontSize: 11.52, lineHeight: 16, color: tokens.muted },
    navGlyphHovered: { color: tokens.ink },
    // `.tasks-schedule-weekdays` / `.tasks-schedule-week` — seven equal
    // tracks, `gap: 1px`.
    week: { flexDirection: 'row', gap: 1 },
    weekdayCell: { flex: 1, minWidth: 0, alignItems: 'center', paddingVertical: 2.4 },
    weekday: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.6,
      lineHeight: 13,
      fontWeight: 800,
      letterSpacing: 0.384,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    // `.tasks-schedule-day` — the press target is the whole column, 2rem tall.
    day: { flex: 1, minWidth: 0, height: 32, alignItems: 'center', justifyContent: 'center' },
    // `.tasks-schedule-day::before` is a pseudo-element; this is the nested
    // box that replaces it, per `ScheduleCalendar.tsx`'s own comment on why
    // the disc cannot simply be the cell's background.
    disc: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: 'transparent',
    },
    // `.tasks-schedule-day.is-today::before { box-shadow: inset 0 0 0 1px
    // var(--line-strong); }` (`app-drawer.css:3571`) — a RING, never a fill,
    // "so it never competes with the answer" (that file's own comment).
    // Round 4b-ii, finding 7: `Cell.isToday` arriving `false` is a STORE
    // defect (`monthGrid()` called with no `todayYmd`), owned elsewhere —
    // this rule and the `!selected` guard below it are already correct and
    // unchanged by that round; `__tests__/DatePanel.test.tsx`'s "the
    // calendar draws today" cases are this file's own proof, so a
    // regression here fails loudly rather than waiting on the store.
    discToday: { borderColor: tokens['line-strong'] },
    // `.tasks-schedule-day:hover::before` (`:3566`).
    discHovered: { backgroundColor: tokens['surface-2'] },
    discSelected: { backgroundColor: tokens.accent, borderColor: tokens.accent },
    dayText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18,
      fontWeight: 600,
      color: tokens.ink,
    },
    dayOutside: { color: tokens.faint, fontWeight: 500 },
    dayToday: { color: tokens['accent-deep'] },
    daySelected: { color: tokens['on-accent'], fontWeight: 800 },
    // `.tasks-qa-panel-clear` — inline, radius 8, `.76rem`/600.
    clear: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      alignSelf: 'flex-start',
      marginTop: 4.8,
      paddingVertical: 4,
      paddingHorizontal: 6.4,
      borderRadius: 8,
    },
    // `.tasks-qa-panel-clear:hover`.
    clearHovered: { backgroundColor: tokens['surface-2'] },
    clearText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      lineHeight: 18.24,
      fontWeight: 600,
      color: tokens.muted,
    },
    clearTextHovered: { color: tokens.brick },
  });

  return (
    <View testID={AT}>
      {/* ⚠️ ICONS IN A ROW, NOT FOUR MENU LINES — `:131-148`'s own four
          `.tasks-schedule-quick-btn`s. Four full-width rows would be taller
          than the calendar under them for four answers that are one press
          each. */}
      <View style={styles.quick} testID={`${AT}-quick`}>
        {QUICKS.map(([which, labelKey, glyph]) => (
          <Pressable
            key={which}
            role="button"
            accessibilityLabel={props.labels[labelKey]}
            onPress={() => props.onPickQuickDay(which)}
            onHoverIn={() => setHoveredQuick(which)}
            onHoverOut={() => setHoveredQuick((current) => (current === which ? null : current))}
            style={[styles.quickButton, hoveredQuick === which && styles.quickButtonHovered]}
            testID={`${AT}-quick-${which}`}
          >
            <Text
              style={[styles.quickGlyph, hoveredQuick === which && styles.quickGlyphHovered]}
              aria-hidden
            >
              {props.icon(glyph)}
            </Text>
            <Text
              style={[styles.quickLabel, hoveredQuick === which && styles.quickLabelHovered]}
              numberOfLines={1}
            >
              {props.labels[labelKey]}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.cal} testID={`${AT}-cal`}>
        <View style={styles.nav}>
          {/* ⚠️ NOT A LIVE REGION HERE. `@piju/ui`'s `Text` carries no
              `aria-live` — `ScheduleCalendar.tsx`'s own docblock names the
              identical gap for the drawer's month heading. Reported rather
              than approximated. */}
          <Text style={styles.month} numberOfLines={1} testID={`${AT}-cal-month`}>
            {props.monthLabel}
          </Text>

          <Pressable
            role="button"
            accessibilityLabel={props.labels.previousMonth}
            onPress={() => props.onStepMonth(-1)}
            onHoverIn={() => setHoveredNav('prev')}
            onHoverOut={() => setHoveredNav((current) => (current === 'prev' ? null : current))}
            style={[styles.navButton, hoveredNav === 'prev' && styles.navButtonHovered]}
            testID={`${AT}-cal-prev`}
          >
            <Text style={[styles.navGlyph, hoveredNav === 'prev' && styles.navGlyphHovered]} aria-hidden>
              {props.icon('fas fa-chevron-left')}
            </Text>
          </Pressable>

          <Pressable
            role="button"
            accessibilityLabel={props.labels.thisMonth}
            onPress={() => props.onStepMonth(0)}
            onHoverIn={() => setHoveredNav('home')}
            onHoverOut={() => setHoveredNav((current) => (current === 'home' ? null : current))}
            style={[styles.navButton, hoveredNav === 'home' && styles.navButtonHovered]}
            testID={`${AT}-cal-home`}
          >
            <Text style={[styles.navGlyph, hoveredNav === 'home' && styles.navGlyphHovered]} aria-hidden>
              {props.icon('fas fa-calendar-day')}
            </Text>
          </Pressable>

          <Pressable
            role="button"
            accessibilityLabel={props.labels.nextMonth}
            onPress={() => props.onStepMonth(1)}
            onHoverIn={() => setHoveredNav('next')}
            onHoverOut={() => setHoveredNav((current) => (current === 'next' ? null : current))}
            style={[styles.navButton, hoveredNav === 'next' && styles.navButtonHovered]}
            testID={`${AT}-cal-next`}
          >
            <Text style={[styles.navGlyph, hoveredNav === 'next' && styles.navGlyphHovered]} aria-hidden>
              {props.icon('fas fa-chevron-right')}
            </Text>
          </Pressable>
        </View>

        <View style={styles.week} aria-hidden testID={`${AT}-cal-weekdays`}>
          {props.weekdays.map((day, index) => (
            <View key={index} style={styles.weekdayCell}>
              <Text style={styles.weekday}>{day}</Text>
            </View>
          ))}
        </View>

        <View role="grid" testID={`${AT}-cal-grid`}>
          {weeks.map((row, index) => (
            <View key={index} role="row" style={styles.week}>
              {row.map((cell) => {
                const selected = cell.ymd === props.dueDate;

                return (
                  <Pressable
                    key={cell.ymd}
                    role="gridcell"
                    accessibilityLabel={cell.ymd}
                    accessibilityState={selected ? { selected: true } : undefined}
                    onPress={() => props.onPickDay(cell.ymd)}
                    onHoverIn={() => setHoveredDay(cell.ymd)}
                    onHoverOut={() => setHoveredDay((current) => (current === cell.ymd ? null : current))}
                    style={styles.day}
                    testID={`${AT}-cal-day-${cell.ymd}`}
                  >
                    <View
                      style={[
                        styles.disc,
                        cell.isToday && !selected && styles.discToday,
                        hoveredDay === cell.ymd && styles.discHovered,
                        selected && styles.discSelected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.dayText,
                          !cell.inMonth && styles.dayOutside,
                          cell.isToday && !selected && styles.dayToday,
                          selected && styles.daySelected,
                        ]}
                      >
                        {String(cell.day)}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      </View>

      <View testID={`${AT}-rows`}>
        <DateRow
          testID={`${AT}-row-time`}
          label={props.labels.dueTime}
          value={timeValue}
          glyph={props.icon('fas fa-clock')}
          chevron={props.icon('fas fa-chevron-right')}
          locked={timeLocked}
          open={timeOpen}
          onToggle={() => props.onOpenWhen('time')}
        >
          {timeOpen && (
            <DateOptionList
              items={props.timeFaces}
              chosen={props.dueTime}
              labelFor={(face) => clockLabel(face, timeFormat)}
              tick={props.icon('fas fa-check')}
              onPick={props.onPickTime}
              testID={`${AT}-times`}
            />
          )}
        </DateRow>

        <DateRow
          testID={`${AT}-row-length`}
          label={props.labels.duration}
          value={lengthValue}
          glyph={props.icon('fas fa-hourglass-half')}
          chevron={props.icon('fas fa-chevron-right')}
          locked={lengthLocked}
          open={lengthOpen}
          onToggle={() => props.onOpenWhen('length')}
        >
          {lengthOpen && (
            <DateOptionList
              items={props.lengths}
              chosen={props.dueDuration}
              labelFor={props.lengthLabel}
              tick={props.icon('fas fa-check')}
              onPick={props.onPickLength}
              testID={`${AT}-lengths`}
            />
          )}
        </DateRow>

        {/* ⚠️ NEVER LOCKED, UNLIKE THE TWO ROWS ABOVE — `box.ts`'s own
            `can.repeat = true`. A rule with no date still starts somewhere. */}
        <DateRow
          testID={`${AT}-row-repeat`}
          label={props.labels.repeat}
          value={repeatValue}
          glyph={props.icon('fas fa-repeat')}
          chevron={props.icon('fas fa-chevron-right')}
          locked={false}
          open={repeatOpen}
          onToggle={() => props.onOpenWhen('repeat')}
        >
          {repeatOpen && (
            <ScrollView style={{ maxHeight: LIST_HEIGHT }} testID={`${AT}-repeats`}>
              {repeatRows.map((row) => (
                <ScheduleOption
                  key={row.key}
                  label={row.label}
                  on={row.kind === null ? props.repeatRule === null : activeKind === row.kind}
                  tick={props.icon('fas fa-check')}
                  onPress={() => props.onPickRepeat(row.kind)}
                  testID={`${AT}-repeats-option-${row.key}`}
                />
              ))}
            </ScrollView>
          )}
        </DateRow>
      </View>

      {/* Hidden while the sentence carries no date: there is nothing to
          clear, and a control that does nothing is a control to try. */}
      {clears !== '' && (
        <Pressable
          role="button"
          accessibilityLabel={clears === 'time' ? props.labels.clearTime : props.labels.clearDate}
          onPress={props.onClearDate}
          onHoverIn={() => setHoveredClear(true)}
          onHoverOut={() => setHoveredClear(false)}
          style={[styles.clear, hoveredClear && styles.clearHovered]}
          testID={`${AT}-clear`}
        >
          <Text style={[styles.clearText, hoveredClear && styles.clearTextHovered]} aria-hidden>
            {props.icon('fas fa-xmark')}
          </Text>
          <Text style={[styles.clearText, hoveredClear && styles.clearTextHovered]}>
            {clears === 'time' ? props.labels.clearTime : props.labels.clearDate}
          </Text>
        </Pressable>
      )}
    </View>
  );
}
