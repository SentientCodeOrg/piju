/**
 * One month, its heading, and the three ways to leave it — the React reading
 * of `resources/views/app/partials/schedule-calendar.blade.php` and of
 * `web/schedule/picker.ts`'s `paintCalendar()`/`stepMonth()`/`onKeydown()`.
 *
 * ⚠️ THERE ARE THREE OF THESE ON A PANEL AND THEY ARE THREE BECAUSE THEY SIT IN
 * THREE PLACES — the Date tab's, and one under each of the Duration tab's two
 * date rows. The partial says why in its own words and the reason survives the
 * port unchanged: *a single calendar moved between those places would be a node
 * the browser re-parents mid-interaction, which loses focus and any scroll
 * position with it.* `SchedulePicker.tsx` mounts three and hides two; it never
 * moves one.
 *
 * ⚠️ IT DERIVES NO DATE. Every cell, every step and every keyboard landing
 * comes off the calculator prop — one calculator, three renderers (§21.2 of
 * the props contract). There is not one `new Date` in this file and there must
 * never be: `monthGrid` builds the 42 cells, `focusCell` chooses which one
 * holds the tab stop, `monthAround` seeds a month, `stepMonth` moves one and
 * `shiftYmd` walks a day. A sum written here would be the second
 * implementation §21.5's first guard exists to stop — and since batch 3 of
 * `dev-docs/2026-09-21-web-components-on-the-phone.md` the six sums are
 * `@piju/core/when/calendar`'s, which the web host and the phone's `WhenSheet`
 * both hand over.
 *
 * ⚠️ TIER A. Moved from `resources/js/ui/app/schedule/ScheduleCalendar.tsx`
 * (batch 3), unchanged apart from its imports, a narrower `calc` prop
 * ({@link ScheduleCalendarCalc}: the eight members it actually calls, which
 * the web's twenty-member `ScheduleCalc` satisfies structurally), an optional
 * `dayHeight` for a thumb, and a keyboard the native renderer is not offered.
 * The old web path re-exports this.
 *
 * ⚠️ ONE CELL IN THE TAB ORDER, NOT FORTY-TWO. The roving `tabIndex` is the
 * whole reason `@piju/ui`'s `Pressable` gained `tabIndex` and `onKeyDown`
 * (batch 8g): a grid of 42 tab stops is a grid a keyboard reader has to tab
 * through to leave. `focusCell` decides which cell holds it, and it deliberately
 * never picks `cells[0]` when that is a leading day of the month before.
 *
 * ⚠️ THE MONTH FOLLOWS THE FOCUS OFF ITS OWN EDGES. Arrowing right off the 31st
 * steps the month and keeps the focus on the day that was landed on —
 * `web/schedule/picker.ts:3782-3794`'s rule, reproduced here with the same three
 * lines and none of its own arithmetic.
 *
 * ⚠️ A CELL'S ACCESSIBLE NAME IS THE RAW `Y-m-d`, IN EVERY LANGUAGE. That is
 * the partial's own `aria-label` and it is reported rather than fixed here:
 * saying "Monday 21 September" needs a spoken date per cell, which is a label
 * — the host's — and this batch's narrowed calculator does not carry one. It
 * reads worse aloud on a phone than in a browser, where the visible grid is
 * usually what a reader is using. `role="gridcell"` has no React Native
 * equivalent either; `primitives.native.tsx` maps it to `button`, which keeps
 * the one trait that matters on a touch screen.
 *
 * ⚠️ THE MONTH HEADING IS NOT A LIVE REGION HERE. The partial marks it
 * `aria-live="polite"` because stepping a month changes 42 cells and the one
 * fact worth announcing is which month the reader arrived in. `@piju/ui`'s
 * `Text` carries no `aria-live` (§3.7.4 lists it as an eighth prop to be
 * verified against react-native-web's forwarded-props table before it is
 * typed, and this batch does not own that file), so the announcement is lost.
 * Reported rather than approximated.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from '../../../index';

import { useTokens } from '../../../tokens';

/**
 * Which field a calendar writes, named exactly as `data-schedule-cal` names it.
 *
 * ⚠️ `end` WRITES THE DUE DATE. The Duration tab's "End date" IS the due date
 * the Date tab's grid sets — one draft asked twice, which is why there is no
 * syncing between the two tabs to get wrong. `pickDay()` says the same thing by
 * mapping every name but `start` onto `due_date`.
 */
export type ScheduleCalendarName = 'due' | 'start' | 'end';

/**
 * The handle react-native-web attaches `focus()` to — named STRUCTURALLY, by
 * the one method this file calls on it, and never as a DOM type.
 * `SettingsRail.tsx`'s `ClearableInput` is the precedent and the reason is the
 * same: `resources/js/ui/` compiles where there is no `lib.dom` at all, and a
 * type is as much a dependency as a call is.
 */
interface Focusable {
  focus?: () => void;
}

/** One box of the grid, exactly as the calculator shapes one. */
export interface ScheduleMonthCell {
  ymd: string;
  day: number;
  inMonth: boolean;
  isToday: boolean;
}

/**
 * The calculator this component asks, and NOT ONE MEMBER MORE.
 *
 * ⚠️ IT IS EIGHT OF `ScheduleCalc`'s TWENTY, AND THE NARROWING IS THE WHOLE
 * REASON A PHONE CAN DRAW THIS. The web's full calculator — recurrence,
 * reminders, time slots, typed-time parsing — satisfies this structurally, so
 * no web caller changed; a native host builds only what a month needs and
 * acquires no repeat rule by drawing a date.
 *
 * ⚠️ SIX SUMS AND TWO LABELS. `monthGrid`, `focusCell`, `monthAround`,
 * `stepMonth`, `shiftYmd` and `isoWeekdayOf` are one implementation in
 * `@piju/core/when/calendar`, which both hosts hand over. `monthName` and
 * `weekdayName` are NOT maths: they are the reader's own language, and a
 * portable component has no business deciding what September is called. They
 * stay host-supplied, as every other sentence on this screen does.
 */
export interface ScheduleCalendarCalc {
  /** Always 42 cells, always six rows, Monday first. `month` is 1-12. */
  monthGrid(year: number, month: number, todayYmd: string | null): ScheduleMonthCell[];
  /** Which cell of a grid holds the one tab stop. Never a leading day of the month before. */
  focusCell(cells: ScheduleMonthCell[], wanted: string | null, here: string | null): string | null;
  /** The month a date sits in, or the month it is now. */
  monthAround(ymd: string | null): { year: number; month: number };
  /** A month moved by `by`, normalised across a year boundary. */
  stepMonth(year: number, month: number, by: number): { year: number; month: number };
  /** A day walked, as a `Y-m-d`. */
  shiftYmd(from: string, days: number): string | null;
  /** Monday is 1, Sunday is 7. */
  isoWeekdayOf(ymd: string | null): number | null;
  /** The month, said in the reader's language. A label, never a sum. */
  monthName(year: number, month: number): string;
  /** A weekday name in the reader's language. Sliced to two here, as the vanilla does. */
  weekdayName(iso: number): string;
}

interface Shown {
  /** The `resetToken` this month was seeded for. */
  token: number;
  year: number;
  /** 1-12, the product's own convention everywhere a month is written down. */
  month: number;
  /** The cell holding the one tab stop, or null to let `focusCell` decide. */
  focus: string | null;
}

export interface ScheduleCalendarProps {
  which: ScheduleCalendarName;
  calc: ScheduleCalendarCalc;
  /** The date this calendar sets. Filled, and the only filled thing on the panel. */
  chosen: string | null;
  /** The other end of the span, drawn tinted — context rather than choice. */
  paired: string | null;
  /** Today, as `Y-m-d`. The server's day, never the browser's. */
  today: string;
  labels: { previousMonth: string; thisMonth: string; nextMonth: string };
  glyphs: {
    previousMonth: React.ReactNode;
    thisMonth: React.ReactNode;
    nextMonth: React.ReactNode;
  };
  /**
   * Bump this to re-seed the month around `chosen` and drop the focus —
   * `applyQuick()`'s `view.months.due = null; view.focus.due = null` and
   * nothing else. Every other change to `chosen` leaves the month where the
   * reader put it, which is `seedMonth()`'s own "only once" rule.
   */
  resetToken?: number;
  /**
   * How tall one day's press target is. `.tasks-schedule-day`'s own `2rem` by
   * default, which is the web panel's.
   *
   * ⚠️ A PHONE RAISES IT, AND THAT IS NOT DECORATION. 32px is a pointer's
   * target; a thumb's is 44, and the sheet this grid now sits in drew 40
   * before it. The disc inside stays 32 either way — the round thing is the
   * `::before`'s own size and a taller one would go back to being the ellipse
   * the stylesheet's comment warns about.
   */
  dayHeight?: number;
  onPick: (ymd: string) => void;
  testID?: string;
}

export function ScheduleCalendar(props: ScheduleCalendarProps): React.ReactElement {
  const tokens = useTokens();
  const { calc } = props;
  const wanted = props.resetToken ?? 0;

  const [state, setState] = useState<Shown | null>(null);

  // ⚠️ SEEDED DURING RENDER, WHICH IS REACT'S OWN ANSWER FOR "adjust state when
  // a prop changes". `seedMonth()` is lazy in the vanilla too — it returns
  // early when the month is already known — so a re-seed happens exactly when
  // `applyQuick()` nulls it and never on an ordinary pick.
  let shown = state;

  if (shown === null || shown.token !== wanted) {
    const around = calc.monthAround(props.chosen);

    shown = { token: wanted, year: around.year, month: around.month, focus: null };
    setState(shown);
  }

  const here = shown;

  const cells = useMemo(
    () => calc.monthGrid(here.year, here.month, props.today),
    [calc, here.year, here.month, props.today]
  );

  // ⚠️ THE FALLBACK PREFERS A DAY OF THE MONTH ON SCREEN, and that is
  // `focusCell`'s whole job: `cells[0]` is a leading day of the month BEFORE in
  // every grid but the six a year that open on a Monday, so a step to March
  // that put the tab stop there landed the reader on 23 February under a
  // heading saying March.
  const focused = calc.focusCell(cells, here.focus ?? props.chosen, props.today);

  const cellRefs = useRef(new Map<string, Focusable>());
  // Bumped only by a key that moved the tab stop, which is exactly the
  // vanilla's `holding` test — it refocuses only when the focus was already
  // inside this grid. A month stepped with the mouse leaves the focus on the
  // nav button, there and here.
  const [nudge, setNudge] = useState(0);
  // ⚠️ HOVER STATE, LIFTED — the callback form of `Pressable`'s own `style`
  // reaches only its own box, and each of these also recolours a child
  // `Text`; see `packages/ui/primitives.tsx`'s `onHoverIn`/`onHoverOut`
  // docblock. One cell can be hovered at a time, so a single key is enough for
  // the whole 42-cell grid.
  const [hoveredNav, setHoveredNav] = useState<'prev' | 'today' | 'next' | null>(null);
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);

  useEffect(() => {
    if (nudge === 0) return;
    if (focused === null) return;

    cellRefs.current.get(focused)?.focus?.();
  }, [nudge, focused]);

  function goToMonth(year: number, month: number, focus: string | null): void {
    setState({ token: wanted, year, month, focus });
  }

  /**
   * ⚠️ IT DOES NOT NUDGE, AND THAT IS A FIX. This bumped `nudge`
   * unconditionally, so the three nav BUTTONS moved the focus onto a day cell
   * — which the comment on `nudge` above already said they must not, and which
   * `web/schedule/picker.ts:3291`'s own `stepMonth()` does not do either (only
   * `onKeydown()` focuses). On a phone that is worse than a stray focus ring:
   * `focus()` exists on every React Native host view, so VoiceOver's cursor
   * jumped off "Next month" onto a date on every page. `PageUp`/`PageDown`
   * nudge for themselves, below.
   */
  function stepMonth(by: number): void {
    const moved = calc.stepMonth(here.year, here.month, by);

    // The focused cell has to come with the month, or the roving tab stop stays
    // on a day that is no longer drawn and nothing has focus.
    goToMonth(moved.year, moved.month, null);
  }

  function moveFocus(from: string, days: number): void {
    const moved = calc.shiftYmd(from, days);

    if (moved === null) return;

    // The month follows the focus off its own edges — a keyboard reader
    // arrowing off the 31st means next month, not nothing.
    const inside = calc.monthGrid(here.year, here.month, null).some((cell) => cell.ymd === moved);
    const landed = inside ? { year: here.year, month: here.month } : calc.monthAround(moved);

    goToMonth(landed.year, landed.month, moved);
    setNudge((count) => count + 1);
  }

  const styles = StyleSheet.create({
    // `.tasks-schedule-cal` — `margin: 0 0 .35rem`.
    root: { marginBottom: 5.6 },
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
    // `.tasks-schedule-navbtn:hover` (`app-drawer.css:3496`) — background and
    // (on the glyph, since the button's own text is the glyph) colour.
    navButtonHovered: { backgroundColor: tokens['surface-2'] },
    navGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 16,
      color: tokens.muted,
    },
    navGlyphHovered: { color: tokens.ink },
    // `.tasks-schedule-weekdays` / `.tasks-schedule-week` — seven equal tracks,
    // `gap: 1px`. A CSS grid is refused in Tier A; seven `flex: 1` boxes are
    // the same seven columns.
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
    // `.tasks-schedule-day` — the press target is the whole column and 2rem
    // tall; the round thing inside it is the height's own size.
    day: {
      flex: 1,
      minWidth: 0,
      height: props.dayHeight ?? 32,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // ⚠️ `.tasks-schedule-day::before` IS A PSEUDO-ELEMENT AND THIS IS THE
    // NESTED BOX THAT REPLACES IT. React Native has no pseudo-elements (and
    // `@piju/ui`'s `Style` refuses `content` outright), and the sheet's own
    // comment says why the disc cannot simply be the cell's background: a
    // column is ~42px wide and a day is 32px tall, so `borderRadius: 50%` on
    // the cell draws an ELLIPSE that flattens as the panel widens.
    disc: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: 'transparent',
    },
    discToday: { borderColor: tokens['line-strong'] },
    // `.tasks-schedule-day:hover::before` (`app-drawer.css:3566`) —
    // `background: var(--surface-2)`. Ordered before `discSelected`/
    // `discPaired` below so those still win on top of it, matching
    // `.is-selected:hover::before`/`.is-paired::before` (`:3581`, `:3594`)
    // outranking the bare `:hover` rule by coming later in the sheet.
    discHovered: { backgroundColor: tokens['surface-2'] },
    discSelected: { backgroundColor: tokens.accent, borderColor: tokens.accent },
    discPaired: { backgroundColor: tokens['accent-tint'], borderColor: tokens['accent-tint'] },
    dayText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18,
      fontWeight: 600,
      color: tokens.ink,
    },
    // The days either side of the month. Present rather than blank: a grid that
    // ends mid-row makes the last week look like a mistake.
    dayOutside: { color: tokens.faint, fontWeight: 500 },
    dayToday: { color: tokens['accent-deep'] },
    daySelected: { color: tokens['on-accent'], fontWeight: 800 },
    dayPaired: { color: tokens['accent-deep'], fontWeight: 700 },
  });

  const at = props.testID ?? `schedule-cal-${props.which}`;

  const weeks: Array<typeof cells> = [];

  for (let start = 0; start < cells.length; start += 7) weeks.push(cells.slice(start, start + 7));

  // ⚠️ THE FIRST DAY OF THE WEEK COMES FROM THE GRID, NEVER A SECOND PROP.
  // `calc.monthGrid` is already bound to the reader's first day (plan D10),
  // so the grid's own opening row IS that answer — reading it back here is
  // what keeps the header and the Home/End keys unable to disagree with the
  // cells underneath them. `[1, 2, 3, 4, 5, 6, 7]` said "Monday first" no
  // matter what the calculator drew; the TS guard (plan §8) refuses that
  // literal precisely because it stops tracking the grid the moment a reader
  // is not Monday-first.
  const firstIso = weeks.length > 0 ? calc.isoWeekdayOf(weeks[0][0].ymd) ?? 1 : 1;

  return (
    <View style={styles.root} testID={at}>
      <View style={styles.nav}>
        <Text style={styles.month} numberOfLines={1} testID={`${at}-month`}>
          {calc.monthName(here.year, here.month)}
        </Text>

        <Pressable
          role="button"
          accessibilityLabel={props.labels.previousMonth}
          // ⚠️ THE PRODUCT'S TOOLTIP (`data-tip`), NOT `title`. All three nav buttons in
          // `schedule-calendar.blade.php` carry `uk-tooltip` beside their
          // `aria-label` — `:27-31`, `:35-39`, `:41-45` — the product-wide
          // rule for an icon-only control that `boardButton()` states at
          // `task-drawer.js:4233-4237`.
          dataSet={{ tip: props.labels.previousMonth }}
          // ⚠️ `hitSlop`, BECAUSE 27.2px IS A POINTER'S TARGET. The sheet this
          // grid now also sits in had `hitSlop={12}` on its own two arrows
          // before the move; react-native-web ignores the prop (its own
          // docblock in `primitive-types.ts` says so), so the web panel is
          // unchanged and the phone gets ~43px — the same rule `dayHeight`
          // answers for the cells.
          hitSlop={8}
          onPress={() => stepMonth(-1)}
          onHoverIn={() => setHoveredNav('prev')}
          onHoverOut={() => setHoveredNav((current) => (current === 'prev' ? null : current))}
          style={[styles.navButton, hoveredNav === 'prev' && styles.navButtonHovered]}
          testID={`${at}-prev`}
        >
          <Text style={[styles.navGlyph, hoveredNav === 'prev' && styles.navGlyphHovered]}>
            {props.glyphs.previousMonth}
          </Text>
        </Pressable>

        {/* Back to where the reader started. A calendar three years out has no
            other way home that is not thirty-six presses — and `monthAround(null)`
            is `seedMonth(which, null)`, the same call the vanilla makes here. */}
        <Pressable
          role="button"
          accessibilityLabel={props.labels.thisMonth}
          // `schedule-calendar.blade.php:35-39` — see the previous button.
          dataSet={{ tip: props.labels.thisMonth }}
          hitSlop={8}
          onPress={() => {
            const home = calc.monthAround(null);

            goToMonth(home.year, home.month, null);
          }}
          onHoverIn={() => setHoveredNav('today')}
          onHoverOut={() => setHoveredNav((current) => (current === 'today' ? null : current))}
          style={[styles.navButton, hoveredNav === 'today' && styles.navButtonHovered]}
          testID={`${at}-jump`}
        >
          <Text style={[styles.navGlyph, hoveredNav === 'today' && styles.navGlyphHovered]}>
            {props.glyphs.thisMonth}
          </Text>
        </Pressable>

        <Pressable
          role="button"
          accessibilityLabel={props.labels.nextMonth}
          // `schedule-calendar.blade.php:41-45` — see the previous button.
          dataSet={{ tip: props.labels.nextMonth }}
          hitSlop={8}
          onPress={() => stepMonth(1)}
          onHoverIn={() => setHoveredNav('next')}
          onHoverOut={() => setHoveredNav((current) => (current === 'next' ? null : current))}
          style={[styles.navButton, hoveredNav === 'next' && styles.navButtonHovered]}
          testID={`${at}-next`}
        >
          <Text style={[styles.navGlyph, hoveredNav === 'next' && styles.navGlyphHovered]}>
            {props.glyphs.nextMonth}
          </Text>
        </Pressable>
      </View>

      {/* The weekday header, in the page's language and hidden from a screen
          reader — the grid's own cells carry the date. `buildWeekdayHeaders()`
          takes the first two characters of the short name; so does this. */}
      <View style={styles.week} aria-hidden>
        {(weeks[0] ?? []).map((cell) => (
          <View key={cell.ymd} style={styles.weekdayCell}>
            <Text style={styles.weekday}>
              {calc.weekdayName(calc.isoWeekdayOf(cell.ymd) ?? 1).slice(0, 2)}
            </Text>
          </View>
        ))}
      </View>

      <View role="grid" testID={`${at}-grid`}>
        {weeks.map((row, index) => (
          <View key={index} role="row" style={styles.week}>
            {row.map((cell) => {
              const selected = cell.ymd === props.chosen;
              const paired = !selected && cell.ymd === props.paired;

              return (
                <Pressable
                  key={cell.ymd}
                  ref={(node) => {
                    if (node === null) cellRefs.current.delete(cell.ymd);
                    else cellRefs.current.set(cell.ymd, node);
                  }}
                  role="gridcell"
                  accessibilityLabel={cell.ymd}
                  accessibilityState={selected ? { selected: true } : undefined}
                  aria-current={cell.isToday ? 'date' : undefined}
                  // ⚠️ THE ROVING TAB STOP, AND THE WHOLE REASON `tabIndex` IS
                  // ON `Pressable` AT ALL. One cell in the tab order; the arrow
                  // keys move which.
                  tabIndex={cell.ymd === focused ? 0 : -1}
                  // ⚠️ THE WEB'S ONLY, AND THE GATE IS NOT TIDINESS.
                  // `primitives.native.tsx` warns once per run for a
                  // `Pressable` given an `onKeyDown` it cannot honour, and a
                  // phone has no roving tab stop to move: 42 cells would
                  // report a feature nobody asked for. `BoardTile` gates its
                  // web-only styling the same way.
                  onKeyDown={Platform.OS !== 'web' ? undefined : (event) => {
                    const key = event.key;
                    let days: number | null = null;

                    if (key === 'ArrowLeft') days = -1;
                    else if (key === 'ArrowRight') days = 1;
                    else if (key === 'ArrowUp') days = -7;
                    else if (key === 'ArrowDown') days = 7;
                    else if (key === 'Home' || key === 'End') {
                      // ⚠️ THE SAME FORMULA AS `web/schedule/picker.ts`'s
                      // `onKeydown()` — plan §3: `-((iso - first + 7) % 7)`
                      // for Home, `6 - that` for End. `first` is `firstIso`,
                      // read off the grid above rather than assumed Monday.
                      const offset = (((calc.isoWeekdayOf(cell.ymd) ?? firstIso) - firstIso) % 7 + 7) % 7;

                      days = key === 'Home' ? -offset : 6 - offset;
                    }
                    else if (key === 'PageUp' || key === 'PageDown') {
                      event.preventDefault();
                      stepMonth(key === 'PageUp' ? -1 : 1);
                      // A key moved the tab stop, so the tab stop's new home
                      // takes the focus — the `holding` test in the vanilla.
                      setNudge((count) => count + 1);

                      return;
                    }

                    if (days === null) return;

                    event.preventDefault();
                    moveFocus(cell.ymd, days);
                  }}
                  onPress={() => {
                    goToMonth(here.year, here.month, cell.ymd);
                    props.onPick(cell.ymd);
                  }}
                  onHoverIn={() => setHoveredDay(cell.ymd)}
                  onHoverOut={() => setHoveredDay((current) => (current === cell.ymd ? null : current))}
                  style={styles.day}
                  testID={`${at}-day-${cell.ymd}`}
                >
                  <View
                    style={[
                      styles.disc,
                      cell.isToday && !selected && styles.discToday,
                      hoveredDay === cell.ymd && styles.discHovered,
                      paired && styles.discPaired,
                      selected && styles.discSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayText,
                        !cell.inMonth && styles.dayOutside,
                        cell.isToday && !selected && styles.dayToday,
                        paired && styles.dayPaired,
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
  );
}
