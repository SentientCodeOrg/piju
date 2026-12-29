/**
 * The Agenda list — one calendar month of it, `dev-docs/2026-09-29-calendar-
 * agenda-list.md` D5/D7/D8/D10. A Tier A view (props and callbacks, no
 * transport): the web host mounts one per page of its store, desktop and
 * phone mount it on their own months. `scheduleDays()` (`calendarItems.ts`)
 * has already sorted, split and deduped; this only draws.
 *
 * Each day is a row: its date on the left (`9` over `Wed`), then its items,
 * all-day first. An item is `MineCalendarChip` unchanged — the same glyphs,
 * colours and ⋯ as the grid — beside what the row says about WHEN: a range
 * (`09:25` over `09:45`, `00:30 +1` — `+N` past N midnights — on the end line), just the start when the chip carries
 * no length, the word "All day", or, for an item that began on an earlier day,
 * its range of dates (`9 Sep – 11 Sep`).
 *
 * ⚠️ EVERY DAY ROW WEARS `data-mine-cal-day`, INSIDE THE HOST'S
 * `[data-mine-cal-page]`. The page store's scroll anchor and `pageAtTop()`
 * find the row at the top of the viewport through it; a row without the
 * marker would leave a prepended month shoving the reader's place.
 *
 * ⚠️ TEXT NAMES `tokens['font-sans']` AND A PIXEL `lineHeight` — a bare
 * react-native-web `<Text>` draws in -apple-system, and a unitless line-height
 * comes out short. A row `View` is a column by default: every row here says
 * `flexDirection: 'row'`.
 *
 * ⚠️ TAP IS THE CHIP'S OWN (`onOpen`), AND RIGHT-CLICK NEEDS NOTHING HERE: a
 * task chip wears `data-task-row` + `data-task-id`, which `web/menu/row.ts`'s
 * `MENU_TARGETS` matches, and a meeting wears `data-event-id`. Only a time
 * block needs its host to stamp `data-today-row` (see `CalendarHost`).
 */

import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from '../../../index';
import { useTokens } from '../../../tokens';
import { clockLabel } from '@piju/core/when/format';
import { MineCalendarChip, type MineCalendarChipShape, type MineCalendarChipVocabulary } from './MineCalendarChip';
import type { MineCalendarCalc } from './MineCalendarGrid';
import { chipOpener, type ScheduleDay, type ScheduleItem } from './calendarItems';

export interface MineScheduleListWords {
  /** `app.all_day`. */
  allDay: string;
  /** `app.calendar_schedule_empty` — under a heading with no rows. */
  empty: string;
}

export interface MineScheduleListProps {
  /** The month's heading — the page's `nav.label`. */
  heading: string;
  /** This month's days, from `scheduleDays()`. */
  days: readonly ScheduleDay[];
  calc: Pick<MineCalendarCalc, 'dayOfMonth' | 'isoWeekdayOf' | 'weekdayShort'>;
  /** A short localised month name for a date — `Sep`. */
  monthShort: (ymd: string) => string;
  clock: '24h' | '12h';
  /** `Y-m-d`; that row is drawn as today. */
  today: string;
  words: MineScheduleListWords;
  /** One line above the heading / below the last row — an edge's "Nothing for three months" / "Nothing further". */
  noteBefore?: string;
  noteAfter?: string;
  chipVocabulary: MineCalendarChipVocabulary;
  icon: (glyph: string) => React.ReactNode;
  isPending?: (taskId: number) => boolean;
  onOpenTask: (taskId: number) => void;
  onOpenEvent?: (eventId: string) => void;
  onOpenBlock?: (blockId: string) => void;
  /** The ⋯. `date` is the row it was pressed on — a running item is drawn twice. Absent draws none. */
  onRowMenu?: (chip: MineCalendarChipShape, date: string) => void;
  /** A long press on a row (the phone's action sheet). Absent leaves the chip's own. */
  onRowHold?: (chip: MineCalendarChipShape, date: string) => void;
  /** A day row's top in this list's own box — the phone scrolls to today's. */
  onDayLayout?: (date: string, y: number) => void;
  /** The date on its own row above the day's items, so the items get the full width (the phone). */
  stacked?: boolean;
  /**
   * PHONE-ONLY — web and desktop pass none; output unchanged. The day heading already says the date, so a chip
   * that is a single day (no start, or start equal to due) drops its own d/m date (the time column keeps the time).
   */
  dayShown?: boolean;
  /** PHONE-ONLY — web and desktop pass none; output unchanged. The width of the time column, in px (default 52, or 76 at 12h). */
  whenPx?: number;
  testID?: string;
}

/** Start on line one; the end (with its `+N`) stacked under it, or nothing when the chip carries no length. */
function timeLines(item: ScheduleItem, clock: '24h' | '12h'): string[] {
  const start = clockLabel(item.start, clock);

  if (item.end === null) return [start];

  return [start, `${clockLabel(item.end, clock)}${item.nextDay > 0 ? ` +${item.nextDay}` : ''}`];
}

export function MineScheduleList(props: MineScheduleListProps): React.ReactElement {
  const tokens = useTokens();
  const { calc, clock, today } = props;
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  const styles = useMemo(() => StyleSheet.create({
    heading: { fontFamily: tokens['font-sans'], fontSize: 20, lineHeight: 28, fontWeight: '700', color: tokens.ink, marginTop: 24, marginBottom: 4 },
    note: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 19.5, color: tokens.faint, paddingVertical: 8 },
    day: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 8, borderTopWidth: 1, borderTopColor: tokens.line },
    date: { width: 44, alignItems: 'center' },
    stackedDay: { flexDirection: 'column', alignItems: 'stretch', gap: 4 },
    stackedDate: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
    stackedItems: { alignSelf: 'stretch', gap: 4 },
    dateNumber: { fontFamily: tokens['font-sans'], fontSize: 20, lineHeight: 26, fontWeight: '700', color: tokens.ink },
    dateWeekday: { fontFamily: tokens['font-sans'], fontSize: 11, lineHeight: 16.5, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase', color: tokens.faint },
    todayText: { color: tokens.accent },
    items: { flex: 1, flexShrink: 1, flexGrow: 1, flexBasis: 0, minWidth: 0, gap: 4 },
    item: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
    // One time per line (12.5px digits): "10:20" fits 52px, "10:20 AM" fits 76px. Fixed, so chips align across rows.
    when: { width: props.whenPx ?? (clock === '12h' ? 76 : 52), flexShrink: 0 },
    whenLine: { fontFamily: tokens['font-sans'], fontSize: 12.5, lineHeight: 20, color: tokens.muted },
    whenEnd: { color: tokens.faint },
    tick: { width: 14, flexShrink: 0, fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 20, color: tokens.muted },
    chip: { flex: 1, flexShrink: 1, flexGrow: 1, flexBasis: 0, minWidth: 0 },
  }), [tokens, clock, props.whenPx]);

  function whenLines(item: ScheduleItem): string[] {
    if (item.start !== null) return timeLines(item, clock);

    const { start, due } = item.chip;

    if (item.continuing && start !== null && due !== null) {
      const label = (ymd: string): string => `${calc.dayOfMonth(ymd)} ${props.monthShort(ymd)}`;

      return [label(start), `– ${label(due)}`];
    }

    return [props.words.allDay];
  }

  function renderItem(item: ScheduleItem, date: string, repeat = false): React.ReactElement {
    // A span keeps its dates: the heading names one day, a span is more than one. A server event says
    // `start === due` for one day (a task or device event, `start: null`), so both are single-day.
    const single = props.dayShown && (item.chip.start === null || item.chip.start === item.chip.due);
    const chip = single ? { ...item.chip, start: null, due: null } : item.chip;
    // A block draws its own done tick; a task or a meeting gets the check here.
    const tick = chip.done && chip.kind !== 'time_block';

    return (
      <View key={item.key} style={styles.item} dataSet={{ mineSchedItem: '' }} testID={part(`${date}-item-${item.key}`)}>
        <View style={styles.when} dataSet={{ mineSchedWhen: item.start !== null ? 'timed' : item.continuing ? 'range' : 'allday' }}>
          {(repeat && item.start === null && !item.continuing ? [] : whenLines(item)).map((line, i) => (
            <Text key={i} style={[styles.whenLine, i > 0 && styles.whenEnd]} dataSet={{ mineSchedLine: '' }}>
              {line}
            </Text>
          ))}
        </View>
        <Text style={styles.tick} aria-hidden={!tick}>
          {tick ? props.icon('fas fa-check') : ''}
        </Text>
        <View style={styles.chip}>
          <MineCalendarChip
            chip={chip}
            offerRowMenu={props.onRowMenu !== undefined}
            pending={chip.taskId !== null && props.isPending?.(chip.taskId) === true}
            vocabulary={props.chipVocabulary}
            clock={clock}
            icon={props.icon}
            onOpen={chipOpener(chip, props)}
            onRowMenu={props.onRowMenu && (() => props.onRowMenu?.(chip, date))}
            onLongPress={props.onRowHold && (() => props.onRowHold?.(chip, date))}
            testID={part(`${date}-chip-${item.key}`)}
          />
        </View>
      </View>
    );
  }

  return (
    <View testID={props.testID}>
      {props.noteBefore !== undefined && (
        <Text style={styles.note} dataSet={{ mineSchedNote: 'before' }} testID={part('note-before')}>
          {props.noteBefore}
        </Text>
      )}

      <Text role="heading" aria-level={2} style={styles.heading} dataSet={{ mineSchedHeading: '' }} testID={part('heading')}>
        {props.heading}
      </Text>

      {props.days.length === 0 && (
        <Text style={styles.note} dataSet={{ mineSchedEmpty: '' }} testID={part('empty')}>
          {props.words.empty}
        </Text>
      )}

      {props.days.map((day) => {
        const isToday = day.date === today;

        return (
          <View key={day.date} style={[styles.day, props.stacked && styles.stackedDay]} onLayout={props.onDayLayout && ((event) => props.onDayLayout?.(day.date, event.nativeEvent.layout.y))} dataSet={{ mineCalDay: day.date, ...(isToday ? { mineCalToday: '' } : {}) }} testID={part(`day-${day.date}`)}>
            <View style={props.stacked ? styles.stackedDate : styles.date}>
              <Text style={[styles.dateNumber, isToday && styles.todayText]}>{calc.dayOfMonth(day.date)}</Text>
              <Text style={[styles.dateWeekday, isToday && styles.todayText]}>{calc.weekdayShort(calc.isoWeekdayOf(day.date) ?? 1)}</Text>
            </View>

            <View style={props.stacked ? styles.stackedItems : styles.items}>
              {/* The all-day word once per day, on its first row. */}
              {day.allDay.map((item, i) => renderItem(item, day.date, i > 0 && day.allDay.slice(0, i).some((before) => before.start === null && !before.continuing)))}
              {day.timed.map((item) => renderItem(item, day.date))}
            </View>
          </View>
        );
      })}

      {props.noteAfter !== undefined && (
        <Text style={styles.note} dataSet={{ mineSchedNote: 'after' }} testID={part('note-after')}>
          {props.noteAfter}
        </Text>
      )}
    </View>
  );
}
