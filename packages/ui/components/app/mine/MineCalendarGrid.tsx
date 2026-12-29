/**
 * The month and week windows of `/mine`'s calendar — the Tier A twin of
 * `calendar.blade.php`'s own `else` branch (`:182-270`, the `else` of
 * `isYear()`/`isDay()`/`isDays()`), plus `calendar-spans.blade.php` (56L) and
 * `undated.blade.php` (52L), which that branch includes unconditionally.
 * `cal=day`/`cal=days` are 4b and draw nothing here; `cal=year` is
 * `MineYearGrid.tsx` (batch B).
 *
 * ⚠️ ONE COMPONENT, ONE BLADE BRANCH, ONE CSS-CLASS SWAP. Month and week
 * differ in Blade only by `.tasks-calendar.is-{month|week}` and (month only)
 * the day-count overlay link (`calendar.blade.php:182,243-256`) — everything
 * else, including `calendar-spans`/the chip loop, is identical markup. This
 * file therefore takes a single `mode: 'month' | 'week'` prop and branches
 * internally wherever Blade's own `@if ($calendar->isMonth())`/`isWeek()` do,
 * rather than existing as two components.
 *
 * ⚠️ NO `new Date` IN THIS FILE, PER THE BRIEF. Every date computed here —
 * walking `gridStart` to `gridEnd`, a day's ISO weekday, a step of N days —
 * goes through `calc: MineCalendarCalc`, a prop, exactly as `ScheduleCalendar
 * .tsx`'s own `ScheduleCalc` does for month arithmetic. This file's own calc
 * is a DIFFERENT, narrower shape than `ScheduleCalc` — see this file's own
 * `MineCalendarCalc` docblock for why `ScheduleCalc.monthGrid()` (a fixed
 * 42-cell, six-week picker grid) is the wrong tool here: Blade's own month
 * window pads to WHOLE WEEKS, not six of them (`CalendarWindow.php`'s own
 * `monthWindow()`, cited in the markup map's §3 table — measured at 5 week
 * rows for September 2026, `stage4-findings.md`'s L4).
 *
 * ⚠️ THE ZONE RULE, READ TWICE PER THE CONTRACT. `data-mine-cal-dayzone` sits
 * on the `View` that DIRECTLY parents a day's chips, carries `flexGrow: 1`
 * and a real `minHeight` — `MineBoardColumn.tsx:719-747`'s worked example,
 * ported here verbatim in spirit. ⚠️ UNLIKE `MineBoardColumn`'s own column,
 * The cell stays a plain View; the web/desktop host measures overflow and
 * makes a fixed-height month cell scrollable after its +N button is pressed.
 *
 * ⚠️ AND "DIRECTLY PARENTS" IS LITERAL: A CHIP IS A CHILD OF ITS ZONE, NEVER
 * A GRANDCHILD. `resources/js/web/drag/engine.ts` moves a live drag with `zone.insertBefore(item,
 * sibling)` (`resources/js/web/drag/engine.ts:609`, `placeIn()`), where `sibling` comes out of
 * `zone.querySelectorAll(zoneItemSelector)` — a DESCENDANT query. Put one
 * wrapper `View` around each chip (say, to hold the React `key`) and both
 * nodes become grandchildren: `insertBefore` throws `NotFoundError`, the
 * throw escapes `settle()` inside the drag's own `requestAnimationFrame`
 * loop, and that loop is never re-armed — so the ENGINE GOES DEAF FOR THE
 * REST OF THE PAGE'S LIFE while the pointer keeps reporting. The reader sees
 * the chip snap back and `POST /items/{id}/schedule` carry the date it
 * already had. Measured, September 2026, before this line existed. This is
 * why `renderChip()` below takes the `key` itself and why
 * `MineBoardColumn.tsx:977-989` puts `key` straight on `MineCard` — the same
 * rule, kept the same way. The undated pile is a zone too and obeys it.
 *
 * ⚠️ #16 — ARROW/HOME/END/PAGEUP/PAGEDOWN ARE AN ADDED AFFORDANCE, NEVER A
 * ROVING TAB STOP. An earlier version of this file roved `tabIndex` across
 * the grid's one "day-link"/"day-jump" element per mode, the same pattern
 * `ScheduleCalendar.tsx` uses for its own single-purpose date PICKER — but the
 * parity review named this a defect, correctly: Blade's own month/week cells
 * carry no grid role and no roving `tabindex` of any kind, every one of
 * `tasks-calendar-daylink` (month) and `tasks-calendar-dayjump` (week) is
 * independently, always in the tab order (`calendar.blade.php:199-211,
 * 249-256`), and a picker's "one value, many candidate cells" shape does not
 * describe SEVEN INDEPENDENT NAVIGATIONAL LINKS to seven different pages —
 * collapsing them to one tab stop meant a keyboard reader who never discovers
 * the arrow keys can literally never reach Thursday. So every day-link/
 * day-jump this file draws now carries a bare `tabIndex: 0` — always, never
 * conditional on which cell last moved — and arrow/Home/End/PageUp/PageDown
 * remain wired on top as a genuine ADDITION: pressing one still moves real DOM
 * focus (`cellRefs`/`nudge` below), it simply no longer hides the other stops
 * while doing it. `renderLink`'s own `tabIndex`/`onKeyDown` options (an
 * extension over `MineColumnHead.tsx`'s narrower `renderLink` shape, which
 * carries neither) are what let a single real `<a>` be both a genuine,
 * cmd-clickable link AND a keyboard-accelerator target at once. PageUp/
 * PageDown call an optional `onStepWindow` this file does not implement
 * itself (it cannot fetch a new window — Tier A takes props and callbacks,
 * never transport); absent, they no-op. This keyboard layer is still declared
 * plainly as an IMPROVEMENT over Blade (which has no grid keyboard at all),
 * not a port — only the tab-order PART of the earlier design was the defect.
 *
 * ⚠️ NO `aria-keyshortcuts`, `Intl`, OR THE UNDATED PILE'S "DRAGGING" STATE
 * ARE HANDLED IN REACT. `body.tasks-dragging`/`.tasks-undated.is-drop-target`
 * (`app.css:1649,1717-1721`) are both runtime, drag-engine-toggled DOM state
 * — `chipDrag.ts` (batch C) is expected to stamp its own attribute the same
 * way vanilla toggles a class, and CSS (the lead's file) keys off it exactly
 * as `app.css`'s existing rule does. This file draws the STRUCTURE
 * (`data-mine-cal-undated-block` with a bare `data-empty` flag when the pile
 * has nothing in it) and takes no `isDragActive` prop of its own — one fewer
 * thing for this component to re-render on, matching the whole file's
 * "CSS gates it, never React state" discipline (`MineCard.tsx:8-22`).
 */

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions, type StyleProp } from '../../../index';

import { useTokens } from '../../../tokens';
import { MineCalendarChip, type MineCalendarChipProps, type MineCalendarChipShape, type MineCalendarChipSegment, type MineCalendarChipVocabulary } from './MineCalendarChip';

/**
 * The pure date arithmetic this file needs — a DIFFERENT, narrower shape
 * than `SchedulePicker.tsx`'s own `ScheduleCalc` (see this file's own top
 * docblock for why `monthGrid()`'s fixed 42-cell picker grid is the wrong
 * tool for a window that is already `gridStart..gridEnd` off the wire). A
 * real implementation lives in Tier B, wherever `CalendarHost.tsx` builds
 * one — likely thin wrappers over the SAME vanilla arithmetic
 * `schedulePicker()` already exposes for `shiftYmd`/`isoWeekdayOf`, so
 * nothing here need be a second implementation of either.
 */
export interface MineCalendarCalc {
  /** Every `Y-m-d` from `start` to `end` inclusive, in calendar order. Empty if `end` precedes `start`. */
  daysBetween(start: string, end: string): string[];
  /** 1 (Monday) through 7 (Sunday), or `null` for a value that will not parse. */
  isoWeekdayOf(ymd: string): number | null;
  /** Walks `days` days (negative walks back) from `from`, or `null` if `from` will not parse. */
  shiftYmd(from: string, days: number): string | null;
  /** The day-of-month for display — `14` for `'2026-09-14'`. */
  dayOfMonth(ymd: string): number;
  /** `Y-m` for `ymd` — compared against the window's own anchor month to find a padding day (month mode's `is-outside`). */
  monthOf(ymd: string): string;
  /** A short, localised weekday name — `Carbon::translatedFormat('D')`'s equivalent. `iso` is 1 (Monday) through 7 (Sunday). */
  weekdayShort(iso: number): string;
}

/** `null` for an empty spacer lane; `'continues'` for a collapsed narrow-screen carrier; a real segment otherwise — `MineSpanLane`, field-for-field (`props.ts:772-774`). */
export type MineCalendarGridSpanSlot =
  | null
  | { continues: true; chip: MineCalendarChipShape }
  | { continues?: false; chip: MineCalendarChipShape; segment: MineCalendarChipSegment };

/** The keyboard event this file's own `renderLink` option and cell handlers need — named structurally, never as a DOM type (`ScheduleCalendar.tsx`'s own `Focusable` is the identical precedent). */
export interface MineCalendarGridKeyEvent {
  key: string;
  preventDefault: () => void;
}

/** Words this file does not vary itself — Tier A calls no translator. */
export interface MineCalendarGridVocabulary {
  /**
   * ⚠️ STAND-IN, WEEK MODE ONLY. `app.open_day` ("Open :date") lives only at
   * `lang/en/app.php:1670`, in the ROOT group — absent from `js` entirely
   * (the whole `js` block, `:3790` on, was grepped, not sampled). No `js`-group
   * key says anything close to "open this day" (checked: `open_task_details`,
   * `open_in_new_tab`, `open_in_focus`, `plan_at_day` are the nearest, all
   * plainly wrong for a day-jump's accessible name) — this file therefore
   * does NOT force-fit one. `openDayAriaLabel: (date: string) => string` is
   * called with the already-`d/m/Y`-formatted date and is expected to return
   * that date ALONE where no translated verb exists yet, rather than a
   * mistranslated sentence; supply the real `open_day` interpolation the
   * moment it exists in `js`.
   */
  openDayAriaLabel: (date: string) => string;
  /**
   * ⚠️ STAND-IN, MONTH MODE ONLY. `app.task_count` trans_choice IS in the
   * `js` group (`:203`) and is used here as-is for the count half of the
   * day-count link's aria-label — pass the already-pluralised sentence
   * (`{{0} No tasks|{1} 1 task|[2,*] :count tasks}` resolved for this cell's
   * own count). This vocabulary field is that finished sentence-builder, not
   * a missing key.
   */
  taskCountLabel: (count: number) => string;
  /** `app.add_task_on` ("Add a task on :date") is ALSO root-group only (`:734`) — pass `t('add_task_here')` ("Add task here", `js:354`) meanwhile, the nearest existing key. Called with the already-`d/m/Y`-formatted date for when a real interpolated key exists. */
  addTaskAriaLabel: (date: string) => string;
  /** `app.add_task` — week's "+ Add task" under each day's chips (calendar-scroll plan §7 W). Absent draws none. */
  addTask?: string;
  /** `app.no_due_date` — root-group only (`:1683`); nearest existing `js` key is `due_date` ("Due date", `js:347`). */
  noDueDate: string;
  /** `app.undated_drop_hint` — root-group only (`:1686`); no close `js` match was found (checked "day"/"drop"-adjacent keys across the whole `js` group). Passed through anyway rather than invented; expect it to read oddly until a real `js` key exists. */
  undatedDropHint: string;
}

export interface MineCalendarGridProps {
  /**
   * Whether a queued write is outstanding for this task — the offline-queue
   * mark, `MineCalendarChip`'s `pending`.
   *
   * ⚠️ OPTIONAL, AND BLADE HAS NO EQUIVALENT AT ALL: its calendar sends none
   * of its writes through the queue, so it never has a pending chip to draw.
   * The React calendar does (settled with the user, 2026-09-10), which is
   * exactly why the mark has to exist here — a write that queues invisibly is
   * worse than one that fails loudly.
   */
  isPending?: (taskId: number) => boolean;
  mode: 'month' | 'week';
  /** `Y-m-d` — `calendar.gridStart`/`gridEnd` off the wire, verbatim. */
  gridStart: string;
  gridEnd: string;
  /** `Y-m` — the window's own anchor month, for month mode's padding-day dimming. Ignored in week mode, which pads nothing (`CalendarWindow.php`'s own week window is exactly 7 days). */
  anchorMonth: string;
  /** `Y-m-d` — the reader's own day, off `calendar.now`, already sliced server- or host-side. */
  today: string;
  /**
   * The reader's first day of the week, as an ISO weekday (1|6|7) — plan D6.
   * `gridStart`/`gridEnd` already come off the wire bound to it
   * (`CalendarWindow`); this is only for Home/End's own snap-to-week-edge,
   * which this file computes itself. Defaults to Monday, which reproduces
   * every existing caller's output unchanged.
   */
  firstDay?: number;
  /**
   * `24h` or `12h` (plan D9/D10), forwarded straight to every
   * `MineCalendarChip`. Defaults to `24h`, which reproduces every existing
   * caller's output unchanged.
   */
  clock?: '24h' | '12h';
  calc: MineCalendarCalc;
  /** The page's own `$canEdit` — falls back for a chip's `can_edit === null` and gates the add button. */
  canEdit: boolean;
  /** Single-day chips for one cell — `byDate[ymd] ?? []`, already resolved to this file's chip shape. */
  chipsFor: (ymd: string) => MineCalendarChipShape[];
  /** One cell's lane strip — `spanRows[ymd] ?? []`. */
  spanRowsFor: (ymd: string) => MineCalendarGridSpanSlot[];
  /**
   * Month mode's day-count badge — `count(byDate[ymd] ?? []) + count(spanChips[ymd]
   * ?? [])` (`calendar.blade.php:243`: "THE BARS COUNT TOO"). Not read in week
   * or on a padding day.
   */
  dayCountFor: (ymd: string) => number;
  chipVocabulary: MineCalendarChipVocabulary;
  vocabulary: MineCalendarGridVocabulary;
  /** Renders an FA glyph — Tier B's job; see `MineCalendarChip`'s identical seam. */
  icon: (glyph: string) => React.ReactNode;
  /**
   * Wraps `content` in a real `<a href>` — `MineColumnHead.tsx`'s own
   * `renderLink` seam, EXTENDED with `tabIndex`/`onKeyDown` so the same real,
   * cmd-clickable link can also be this grid's one roving keyboard stop (see
   * this file's own top docblock). A caller not wiring the two options still
   * gets a working link; it just does not join the roving order.
   */
  renderLink: (
    href: string,
    content: React.ReactNode,
    options: {
      ariaLabel: string;
      tabIndex: number;
      onKeyDown: (event: MineCalendarGridKeyEvent) => void;
      /** Forwarded onto the underlying `Pressable`'s own `ref` — how this file imperatively moves DOM focus after an arrow/Home/End/PageUp/PageDown move, the same `nudge`-and-`.focus()` pattern `ScheduleCalendar.tsx` uses on its own `Pressable`. */
      ref: (node: { focus?: () => void } | null) => void;
      testID?: string;
      /** Web-only markers the host forwards to the real anchor. Month counts use this to remove the desktop-only empty tab stop while leaving the phone link intact. */
      dataSet?: Record<string, string | number>;
    }
  ) => React.ReactNode;
  /** Month mode's day-count link destination — `CalendarWindow::weekQueryFor()`'s equivalent, built by the host (this file has no `calendarUrl`/query-string knowledge of its own). */
  weekHrefFor: (mondayYmd: string) => string;
  /** Week mode's day-jump link destination — `CalendarWindow::dayQueryFor()`'s equivalent. */
  dayHrefFor: (ymd: string) => string;
  /** PageUp/PageDown — absent no-ops. See this file's own top docblock: a judgement call, not a certainty. */
  onStepWindow?: (direction: -1 | 1) => void;
  /** The `+` was pressed. Absent draws no button at all, even where `canEdit` and in-range would otherwise show one — mirrors `MineComposerRow`'s own "no callback, no control" rule. */
  onAddDay?: (ymd: string) => void;
  /** The day whose inline composer is open, or `null`. */
  composerFor?: string | null;
  /** Week only: a one-day task chip's end grip (calendar-scroll plan H). Opt-in — only a host that arms `spanDrag` for it asks. */
  endGrip?: boolean;
  /** Renders the composer's own field — batch C's hook decides what that is; this file only reserves the marked slot (`data-mine-cal-composer`). */
  renderComposer?: (ymd: string) => React.ReactNode;
  onOpenTask: (id: number) => void;
  onOpenEvent?: (eventId: string) => void;
  onOpenBlock?: (blockId: string) => void;
  /** A chip's ⋯. The host decides task vs. Google-event handling off the chip it is handed back. */
  onRowMenu: (chip: MineCalendarChipShape) => void;
  /**
   * Opt-in, default `'chips'` (unchanged): a day cell's own zone draws its
   * chips exactly as it always has. `'count'` draws NO chips at all — the
   * whole zone becomes one pressable that calls `onPickDay`, showing a small
   * count badge (`dayCountFor`'s own already-combined number, all-day
   * included) when it is above zero and nothing when it is not. The phone's
   * month grid is the first caller — a day cell there is a jump to that
   * day's agenda, never a place to read or open an individual task. Web and
   * desktop never set this.
   */
  cellMode?: 'chips' | 'count';
  /** Fires when a `cellMode: 'count'` cell is pressed, with that cell's own `Y-m-d`. Ignored in `'chips'` mode (the default). */
  onPickDay?: (ymd: string) => void;
  /**
   * `cellMode: 'count'` only, phone's own inline day panel (TickTick's own
   * shaded column): the `Y-m-d` whose panel sits open below this row, or
   * `null`/absent for none. That one cell tints (`styles.dayOpen`) and
   * carries `accessibilityState.expanded` — the host (`CalendarScreen.tsx`)
   * owns the actual panel; this file only marks which cell it belongs to.
   */
  openDay?: string | null;
  /**
   * Opt-in, phone only: this grid is ONE WEEK ROW of a continuous vertical
   * scroll (TickTick's month view), composed into a list by the host. No
   * weekday banner and no undated pile (the host draws its own banner once,
   * and a list with no end has no "below"), no padding-day dimming (there is
   * no current month), the 1st of a month wears `monthLabel`'s word beside
   * its number, and a stepped line traces the edge between two months: a
   * top border on each of a month's first seven days, a left border on its
   * 1st unless it opens the row. Web and desktop never set this.
   */
  continuous?: { monthLabel: (ymd: string) => string };
  /**
   * ArrowUp/ArrowDown past this grid's first/last row, with the `Y-m-d` one
   * week on — the same weekday, in the page above or below. The web's
   * continuous month draws one grid per page and focuses that day in the
   * neighbour. Absent, the move clamps exactly as before.
   */
  onEdge?: (ymd: string) => void;
  testID?: string;
}

const GLYPH = {
  add: 'fas fa-plus',
  noDueDate: 'fas fa-calendar-xmark',
};

/** `Y-m-d` → `d/m/Y`, matching `$day->format('d/m/Y')` — a string slice, not a `Date`; see this file's own top docblock and `MineCalendarChip.tsx`'s identical `ymdToDm()` for why this is safe. */
function ymdToDmy(ymd: string): string {
  return `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;
}

interface Focusable {
  focus?: () => void;
}

export function MineCalendarGrid(props: MineCalendarGridProps): React.ReactElement {
  const tokens = useTokens();
  const { width } = useWindowDimensions();
  const stackedWeek = props.mode === 'week' && width <= 700;
  const { calc } = props;
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  const days = calc.daysBetween(props.gridStart, props.gridEnd);
  const weeks: string[][] = [];

  for (let start = 0; start < days.length; start += 7) weeks.push(days.slice(start, start + 7));

  // ⚠️ SEEDED FROM `today`, NOT `days[0]` — a roving stop landing on a
  // padding day of the month before is the exact trap `ScheduleCalendar
  // .tsx`'s own `focusCell` exists to avoid (its top docblock's own words).
  // Falls back to the window's first day when `today` is not even inside it
  // (a week far from the current one, say).
  const [focused, setFocused] = useState<string>(days.includes(props.today) ? props.today : (days[0] ?? props.gridStart));
  const cellRefs = useRef(new Map<string, Focusable>());
  const [nudge, setNudge] = useState(0);
  // `.tasks-calendar-add:hover { background: var(--accent); color: var(
  // --on-accent); }` (app.css:3374) — the reveal-on-hover itself is already
  // carried by `[data-mine-cal-add]`'s own CSS bridge (app.css:23393-23410,
  // opacity AND this same background/colour swap), but that bridge cannot
  // reach `addGlyph`'s own explicit `color` (an inline value always wins
  // over an inherited one) — restated here, keyed by day, matching
  // `MineAgendaBand.tsx`'s own identical `hoveredAddDate`.
  const [hoveredAddYmd, setHoveredAddYmd] = useState<string | null>(null);

  useEffect(() => {
    if (nudge === 0) return;
    cellRefs.current.get(focused)?.focus?.();
  }, [nudge, focused]);

  // The window itself changed under this component (a prev/next/today visit
  // landed a NEW `gridStart`/`gridEnd`) — re-seed rather than roving onto a
  // `focused` value the new window may not even contain.
  useEffect(() => {
    setFocused(days.includes(props.today) ? props.today : (days[0] ?? props.gridStart));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.gridStart, props.gridEnd]);

  function refFor(ymd: string): (node: Focusable | null) => void {
    return (node) => {
      if (node === null) cellRefs.current.delete(ymd);
      else cellRefs.current.set(ymd, node);
    };
  }

  function moveFocus(from: string, deltaDays: number): void {
    const moved = calc.shiftYmd(from, deltaDays);

    if (moved !== null && !days.includes(moved) && Math.abs(deltaDays) === 7 && props.onEdge !== undefined) {
      props.onEdge(moved);

      return;
    }

    if (moved === null || !days.includes(moved)) return; // clamped — see this file's own top docblock

    setFocused(moved);
    setNudge((count) => count + 1);
  }

  function moveToWeekEdge(from: string, edge: 'start' | 'end'): void {
    const iso = calc.isoWeekdayOf(from);

    if (iso === null) return;

    // ⚠️ THE READER'S OWN FIRST DAY, NOT ALWAYS MONDAY — plan D10/§3, the
    // same formula as `web/schedule/picker.ts`'s `onKeydown()`:
    // `-((iso - first + 7) % 7)` for the start edge, `6 - that` for the end.
    const first = props.firstDay ?? 1;
    const offset = (((iso - first) % 7) + 7) % 7;
    const delta = edge === 'start' ? -offset : 6 - offset;

    moveFocus(from, delta);
  }

  function onCellKeyDown(ymd: string): (event: MineCalendarGridKeyEvent) => void {
    return (event) => {
      const key = event.key;

      if (key === 'ArrowLeft') {
        event.preventDefault();
        moveFocus(ymd, -1);
      } else if (key === 'ArrowRight') {
        event.preventDefault();
        moveFocus(ymd, 1);
      } else if (key === 'ArrowUp') {
        event.preventDefault();
        moveFocus(ymd, -7);
      } else if (key === 'ArrowDown') {
        event.preventDefault();
        moveFocus(ymd, 7);
      } else if (key === 'Home') {
        event.preventDefault();
        moveToWeekEdge(ymd, 'start');
      } else if (key === 'End') {
        event.preventDefault();
        moveToWeekEdge(ymd, 'end');
      } else if (key === 'PageUp') {
        event.preventDefault();
        props.onStepWindow?.(-1);
      } else if (key === 'PageDown') {
        event.preventDefault();
        props.onStepWindow?.(1);
      }
    };
  }

  // `1rem = 16px` throughout this port.
  const styles = StyleSheet.create({
    // `.tasks-calendar.is-month`/`.is-week` (app.css:1731-1741).
    grid: {
      flexDirection: 'column',
      gap: 1,
    },
    dowRow: {
      flexDirection: 'row',
      gap: 1,
    },
    // `.tasks-calendar-dow` (app.css:1743-1755) — ⚠️ #B5 FIX. This cell
    // already carried the Blade padding but no fill: the grey band Blade
    // draws behind `MON TUE WED…` was simply absent, and the text was left-
    // aligned plain case rather than centred/upper-cased.
    dow: {
      flex: 1,
      minWidth: 0,
      paddingTop: 8,
      paddingHorizontal: 9.6,
      paddingBottom: 4.8,
      backgroundColor: tokens['surface-2'],
    },
    dowText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.56,
      fontWeight: '800',
      letterSpacing: 0.95,
      textTransform: 'uppercase',
      textAlign: 'center',
      color: tokens.faint,
    },
    weekRow: {
      flexDirection: 'row',
      gap: 1,
    },
    // `.tasks-calendar-day` (app.css:1758-1765; 108px month / 420px week min-height).
    day: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'column',
      minHeight: 108,
      padding: 4.8,
      backgroundColor: tokens.surface,
    },
    dayWeekMode: {
      minHeight: 420,
    },
    dayOutside: {
      backgroundColor: tokens['surface-2'],
    },
    // ⚠️ #11 — A FILL, NOT AN OUTLINE. `.tasks-calendar-day.is-today {
    // background: var(--accent-tint); }` (app.css:3022) — Blade never rings
    // today's cell, it tints it. The border this replaced also shifted every
    // child one pixel out of line with its neighbours; a fill has no such
    // side effect.
    dayToday: {
      backgroundColor: tokens['accent-tint'],
    },
    // The open day's own column — TickTick shades it while its panel sits
    // open below. A border, not just `dayToday`'s own fill, so opening
    // TODAY'S cell still reads as a distinct, deliberate state rather than
    // silently matching the "today" tint it already wears.
    dayOpen: {
      backgroundColor: tokens['accent-tint'],
      borderWidth: 2,
      borderColor: tokens['accent-deep'],
    },
    dayHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 20,
    },
    daynum: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      fontWeight: '700',
      color: tokens.ink,
    },
    daynumOutside: {
      color: tokens.faint,
      fontWeight: '500',
    },
    dayname: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.6,
      color: tokens.faint,
      marginLeft: 3.2,
    },
    dayjumpPress: {
      flexDirection: 'row',
      alignItems: 'baseline',
    },
    // ⚠️ #6 — a plain pass-through box; `app.css`'s `[data-mine-cal-daylink]`
    // rule is what actually shows/hides it. No layout of its own beyond what
    // `daycount`/`daylinkPress` (its own children) already carry.
    daylinkContent: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    daylinkPress: {
      minWidth: 8,
      minHeight: 8,
      alignItems: 'flex-end',
    },
    daycount: {
      minWidth: 20,
      height: 20,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: tokens['accent-tint'],
    },
    daycountText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.4,
      fontWeight: '700',
      color: tokens['accent-deep'],
    },
    // `cellMode: 'count'`'s own zone — the WHOLE cell is the tap target
    // (never only a corner badge), so the day's own count reads as one clear
    // affordance rather than a number buried among chips that no longer draw.
    countCell: {
      flexGrow: 1,
      minHeight: 24,
      alignItems: 'center',
      justifyContent: 'center',
    },
    addButton: {
      width: 22,
      height: 22,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 6,
    },
    addButtonHover: {
      backgroundColor: tokens.accent,
    },
    addGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      color: tokens.muted,
    },
    addRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4.8,
      paddingVertical: 2.88,
      paddingHorizontal: 5.6,
      borderRadius: 5,
    },
    addRowHover: {
      backgroundColor: tokens['surface-2'],
    },
    addRowText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
    },
    addGlyphHover: {
      color: tokens['on-accent'],
    },
    // `.tasks-calendar-spans` (app.css:3588-3603): `--span-h: 1.15rem`,
    // `--span-gap: .15rem`, `margin: .1rem -.5rem .05rem`.
    //
    // ⚠️ #B1 FIX — `marginHorizontal: -4.8`, WHICH WAS MISSING. Blade's own
    // negative horizontal margin cancels the CELL's own `.5rem` padding so
    // this strip's "100%" is the whole day cell's outer width, one grid
    // column — the base a multi-day bar's `cells * 100%` width (below) has
    // to measure against, or a 7-cell bar comes out seven-sevenths of a box
    // already 9.6px too narrow per cell and drifts short of the row it is
    // meant to reach. `-4.8` mirrors `styles.day`'s own `padding: 4.8`.
    spans: {
      flexDirection: 'column',
      gap: 2.4,
      marginBottom: 2.4,
      marginHorizontal: stackedWeek ? 0 : -4.8,
    },
    spanSlotEmpty: {
      height: 18.4,
    },
    spanContinues: {
      height: 18.4,
      borderRadius: 4,
      paddingHorizontal: 6.4,
      justifyContent: 'center',
    },
    spanContinuesText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      color: tokens.muted,
    },
    // The zone rule — see this file's own top docblock. `minHeight` here is
    // deliberately smaller than the CELL's own 108px: this is the leftover
    // after the head/add-button/span-lanes take their own space, and its
    // EXACT pixel value is a Playwright question against a real 108px cell,
    // not a jsdom one (this file's own report says so explicitly).
    dayzone: {
      flexGrow: 1,
      minHeight: 24,
      flexDirection: 'column',
      gap: 2.4,
    },
    hidden: {
      display: 'none',
    },
    // `continuous`'s month edge and the 1st's month word.
    monthMark: { fontWeight: '700', color: tokens['accent-deep'] },
  });

  /**
   * One chip.
   *
   * ⚠️ `key` IS TAKEN HERE RATHER THAN ON A WRAPPER — see this file's own top
   * docblock on the zone rule. A caller that needs a React key for a chip in a
   * DROP ZONE must hand it in, never wrap the returned element, because
   * `resources/js/web/drag/engine.ts` moves a dragged chip with `zone.insertBefore(item, sibling)` and
   * a wrapper makes both `item` and `sibling` grandchildren of the zone.
   */
  function renderChip(
    chip: MineCalendarChipShape,
    segment?: MineCalendarChipSegment,
    testID?: string,
    key?: React.Key,
    // ⚠️ #5 — the undated pile's own 20rem-per-item cap, never a wrapper: this
    // lands on the chip's OWN root via `MineCalendarChipProps.style`, so the
    // chip stays the zone's direct child.
    extraStyle?: StyleProp
  ): React.ReactElement {
    const onOpen: (() => void) | undefined =
      chip.taskId !== null
        ? () => props.onOpenTask(chip.taskId as number)
        : chip.kind === 'gcal' || chip.kind === 'ics'
          ? chip.eventId !== null
            ? () => props.onOpenEvent?.(chip.eventId as string)
            : undefined
          : chip.kind === 'time_block' && chip.blockId !== null
            ? () => props.onOpenBlock?.(chip.blockId as string)
            : undefined;

    const chipProps: MineCalendarChipProps = {
      chip,
      segment: segment ?? null,
      // Week only (calendar-scroll plan H); month was not asked for (§7 W).
      endGrip: props.mode === 'week' && props.endGrip === true,
      offerRowMenu: true,
      // The outbox mark. `isPending` is optional so a caller with no offline
      // queue at all — a test, or the space page when page 12 reaches it —
      // simply never draws one.
      pending: chip.taskId !== null && props.isPending?.(chip.taskId) === true,
      vocabulary: props.chipVocabulary,
      clock: props.clock,
      icon: props.icon,
      onOpen,
      onRowMenu: () => props.onRowMenu(chip),
      style: extraStyle,
      testID,
    };

    return <MineCalendarChip key={key} {...chipProps} />;
  }

  function renderSpans(ymd: string, testID?: string): React.ReactElement | null {
    const slots = props.spanRowsFor(ymd);

    // The whole strip is OMITTED, not merely emptied, when there are no
    // lanes — `calendar-spans.blade.php:22`.
    if (slots.length === 0) return null;

    return (
      <View style={styles.spans} dataSet={{ mineCalSpanlane: '' }} testID={testID}>
        {slots.map((slot, index) => {
          if (slot === null) {
            return stackedWeek ? null : <View key={index} style={styles.spanSlotEmpty} aria-hidden />;
          }

          if (slot.continues === true) {
            const carrierStyle: StyleProp = [styles.spanContinues, { borderLeftWidth: 3, borderLeftColor: slot.chip.color ?? tokens.accent }, stackedWeek && { height: 'auto', paddingVertical: 2.88, paddingHorizontal: 5.6, borderRadius: 5, backgroundColor: tokens['surface-2'] }];
            // `title` lands on the inner `Text`, never the outer container —
            // `ViewProps` carries no `title` route at all (`MineCalendarChip
            // .tsx`'s own identical, disclosed workaround; `DateChip.tsx` is
            // the original precedent).
            const label = (
              <Text style={styles.spanContinuesText} dataSet={{ taskTitle: '' }} title={slot.chip.title} numberOfLines={1}>
                {slot.chip.title}
              </Text>
            );

            // Desktop carriers reserve a lane beneath the spanning bar.
            // Stacked weeks show them as actionable labels for covered days;
            // omit the desktop-only hiding marker in that layout.
            if (slot.chip.taskId !== null) {
              return (
                <Pressable
                  key={index}
                  role="button"
                  dataSet={{ spanOf: String(slot.chip.taskId), ...(!stackedWeek ? { mineCalSpanContinues: '' } : {}) }}
                  onPress={() => props.onOpenTask(slot.chip.taskId as number)}
                  style={carrierStyle}
                >
                  {label}
                </Pressable>
              );
            }

            return (
              <View key={index} dataSet={!stackedWeek ? { mineCalSpanContinues: '' } : {}} style={carrierStyle}>
                {label}
              </View>
            );
          }

          // ⚠️ #B1 FIX — `key`/`extraStyle` PASSED STRAIGHT INTO `renderChip`,
          // NO WRAPPER. The wrapper this replaced (`<View key={index}>…`)
          // cost nothing while the segment rendered at its own single-cell
          // width, but it is exactly the shape L16 (`stage4-findings.md`)
          // names as the zone-rule trap — a chip one level deeper than its
          // caller thinks. `spanWidthStyle` is the other half of the actual
          // fix: `segment.cells` grid columns wide, overflowing across the
          // LATER day cells in this row (see that function's own docblock),
          // which is what makes this ONE element read as a continuous bar
          // rather than a small chip sitting only in the day it starts on.
          return renderChip(slot.chip, slot.segment, undefined, index, spanWidthStyle(slot.segment.cells));
        })}
      </View>
    );
  }

  /**
   * ⚠️ #B1 FIX. `calendar-spans.blade.php`/`CalendarSpans::plan()` draw a bar
   * ONCE, `segment.cells` grid columns wide, in the cell it starts in —
   * Blade does the overflow with `width: calc((var(--span-cells)*100%) +
   * ((var(--span-cells)-1)*1px))` on a `position: relative; z-index: 1;` box
   * (`app.css:3623-3639`), painting across the LATER sibling cells in the
   * row, which otherwise paint over it (that file's own comment: "the bar
   * disappeared at the first grid line"). `styles.spans`'s own negative
   * horizontal margin (above) already makes "100%" here equal one whole grid
   * column, so `cells * 100%` is `cells` columns — the same arithmetic,
   * without `calc()`.
   *
   * ⚠️ NO `calc()`, ON PURPOSE. `packages/ui/style.ts`'s own denylist would
   * not even catch a raw `calc()` string (`CustomFieldList.tsx`/
   * `MineColumnMenu.tsx` both record the identical choice for the same
   * reason: "not a property React Native has at all, the exact kind of
   * web-only escape hatch that guard exists to catch"). Dropped with it:
   * the `+ (cells-1)*1px` term compensating for `weekRow`'s own 1px
   * inter-cell gaps — at most a few pixels short over a whole week, against
   * a defect that was the same chip drawn a dozen times over.
   *
   * `zIndex` alone is enough here — `styles.chip` already carries
   * `position: 'relative'` unconditionally (the drag review's #14 fix, for
   * the resize grips), and `z-index` only needs a positioned box under it.
   */
  function spanWidthStyle(cells: number): StyleProp {
    return { width: stackedWeek ? '100%' : `${cells * 100}%`, zIndex: 1 };
  }

  function renderDay(ymd: string, columnIndex: number): React.ReactElement {
    const isOutside = props.mode === 'month' && props.continuous === undefined && calc.monthOf(ymd) !== props.anchorMonth;
    const isToday = ymd === props.today;
    const isOpenDay = props.openDay !== undefined && props.openDay !== null && ymd === props.openDay;
    const chips = props.chipsFor(ymd);
    const dayOfMonth = calc.dayOfMonth(ymd);
    // Hoisted so both the month head's own corner badge AND `cellMode:
    // 'count'`'s own zone badge read the identical, already-combined number
    // (`calendar.blade.php:243`'s own "the bars count too" — never
    // `chips.length` alone). Fix round #9: only ever CALLED where one of
    // those two draws — a week cell reads neither and must not pay for a
    // count nobody asked it for.
    const dayCount = props.mode === 'month' || props.cellMode === 'count' ? props.dayCountFor(ymd) : 0;
    // `continuous`'s month edge: the day a week above sits in the month before.
    const edgeTop = props.continuous !== undefined && dayOfMonth <= 7;
    const edgeLeft = props.continuous !== undefined && dayOfMonth === 1 && columnIndex > 0;

    // ⚠️ #B1 FIX — `zIndex: 7 - columnIndex`, WHICH WAS THE REST OF THE BUG.
    // `spanWidthStyle` (above) already sizes a bar's OWN box `segment.cells`
    // columns wide and gives IT `position: relative; z-index: 1` — enough on
    // Blade, where a plain `.tasks-calendar-day` carries no `z-index` of its
    // own at all, so the bar's positioned descendant escapes all the way up
    // to the row's shared stacking context and simply outranks a sibling
    // cell's `z-index: auto` background. Measured here instead: react-
    // native-web gives EVERY `View` an explicit `position: relative; z-index:
    // 0`, not the browser's own unset `auto` — and a NON-auto z-index on a
    // positioned box, per the CSS stacking spec, makes that box its OWN
    // stacking context. So every day cell was ALREADY its own sealed
    // context, and the bar's `z-index: 1` only ever won inside the one it
    // was born in — a day cell three columns to the right, tied at the SAME
    // `z-index: 0` as its overflowing neighbour, still painted its own
    // opaque `tokens.surface` background later in DOM order and over it. A
    // bar's own z-index cannot reach past that boundary; only the CELL it
    // sits in can. A span only ever reaches RIGHTWARD (`CalendarSpans::plan()`
    // draws it from the day it starts, never before), so ranking every day
    // cell strictly above the ones to its right — regardless of whether this
    // particular cell happens to host a bar today — costs nothing where nothing
    // overlaps (z-index is inert between boxes that do not visually overlap)
    // and is what lets ANY future bar's overflow paint correctly without this
    // file having to know, per render, which columns currently hold one.
    const dayStyle: StyleProp = [
      styles.day,
      { zIndex: 7 - columnIndex },
      props.mode === 'week' && styles.dayWeekMode,
      isOutside && styles.dayOutside,
      isToday && styles.dayToday,
      // Last, so the open day's own tint/border wins over `dayToday`'s tint
      // and either edge line (review finding 9) rather than losing to
      // whichever of those happens to sit later in a plain array merge.
      isOpenDay && styles.dayOpen,
    ];

    const dateLabel = ymdToDmy(ymd);

    let head: React.ReactElement;

    if (props.mode === 'week') {
      // `tasks-calendar-dayjump` — ALWAYS a link in week mode
      // (`calendar.blade.php:199-203`), and — #16 — EVERY ONE of the seven
      // stays in the tab order, exactly as Blade's own seven ordinary `<a>`
      // tags do. See this file's own top docblock: `tabIndex` used to be
      // roved (`isFocused ? 0 : -1`), so Tab reached one day instead of
      // seven — a real loss the parity review named a defect, not the
      // improvement it was meant to be. Arrow/Home/End/PageUp/PageDown stay,
      // as an ADDED affordance on top of ordinary tab order rather than a
      // replacement for it — `onCellKeyDown` still moves real DOM focus via
      // `cellRefs`/`nudge` below, it just no longer hides the other six
      // while doing it.
      const jumpContent = (
        <View style={styles.dayjumpPress}>
          <Text style={styles.daynum}>{dayOfMonth}</Text>
          <Text style={styles.dayname}>{calc.weekdayShort(calc.isoWeekdayOf(ymd) ?? 1)}</Text>
        </View>
      );

      head = (
        <View style={styles.dayHead}>
          {props.renderLink(props.dayHrefFor(ymd), jumpContent, {
            ariaLabel: props.vocabulary.openDayAriaLabel(dateLabel),
            tabIndex: 0,
            onKeyDown: onCellKeyDown(ymd),
            ref: refFor(ymd),
            testID: part(`day-${ymd}-jump`),
          })}
          {/* Week's "+ Add task" row (below) replaces this `+` when drawn. */}
          {(props.vocabulary.addTask === undefined || props.cellMode === 'count') && renderAddButton(ymd, isOutside)}
        </View>
      );
    } else {
      // Month mode: a plain, non-interactive day number — Blade's own
      // `<span class="tasks-calendar-daynum">` (`:207`) — PLUS the
      // always-present `tasks-calendar-daylink` (`:249-256`), always in the
      // tab order regardless of whether this cell has a count (#16).
      // `$dayCount = count($byDate[$key] ?? []) + count($spanChips[$key] ??
      // [])` (`calendar.blade.php:243`) — `dayCountFor` is that ALREADY-COMBINED
      // number; `chips.length` (this cell's `byDate` alone) is not added a
      // second time on top of it.
      head = (
        <View style={styles.dayHead}>
          <Text style={[styles.daynum, isOutside && styles.daynumOutside]}>
            {dayOfMonth}
            {props.continuous !== undefined && dayOfMonth === 1 && (
              <Text style={styles.monthMark} testID={part(`day-${ymd}-month`)}> {props.continuous.monthLabel(ymd)}</Text>
            )}
          </Text>
          {/* `tasks-calendar-dayname` (`calendar.blade.php:210`) — Blade
              renders this in MONTH mode too, not only week's own dayjump;
              its own comment says it is "only ever shown when the week
              stacks into one column on a phone, where the day-of-week
              header row is gone". `styles.hidden` is a disclosed
              simplification: this file has no `@media` route of its own for
              the ≤640px reveal Blade's CSS gives it (`@piju/ui` exports a
              `useBreakpoint()` this component does not yet use) — present in
              the DOM, permanently hidden, rather than silently dropped. */}
          <Text style={[styles.dayname, styles.hidden]}>{calc.weekdayShort(calc.isoWeekdayOf(ymd) ?? 1)}</Text>
          <View style={styles.dayjumpPress}>
            {renderAddButton(ymd, isOutside)}
            {/* `cellMode: 'count'`'s own zone badge (below) already says
                this cell's count, tappable over the WHOLE zone — this
                corner link would be the same number twice. */}
            {props.cellMode !== 'count' && props.renderLink(
              props.weekHrefFor(ymd),
              // ⚠️ #6 — `data-mine-cal-daylink` WRAPS THE CONTENT, NEW MARKER
              // (announced per the contract's §0 rule). `app.css` hides this
              // outside a ≤640px viewport and reveals it inside one — Blade's
              // own `.tasks-calendar-daylink { display: none; }` keeps the
              // whole day-count badge off the desktop ENTIRELY; without this,
              // React drew a count badge on every month cell Blade never
              // shows there. The marker sits on this CONTENT node, not the
              // anchor `renderLink` builds (`CalendarHost.tsx`, outside this
              // batch's file list) — see this file's own report for what that
              // means for the anchor's own residual, empty tab stop on
              // desktop.
              <View dataSet={{ mineCalDaylink: '' }} style={styles.daylinkContent}>
                {dayCount > 0 ? (
                  <View style={styles.daycount}>
                    <Text style={styles.daycountText}>{dayCount}</Text>
                  </View>
                ) : (
                  <View style={styles.daylinkPress} />
                )}
              </View>,
              {
                // Blade draws this aria-label unconditionally, even at zero
                // (`trans_choice`'s own `{0} No tasks` form) — never gated on
                // `dayCount > 0`, which only decides the visible BADGE.
                ariaLabel: `${dateLabel} — ${props.vocabulary.taskCountLabel(dayCount)}`,
                // The phone keeps Blade's ordinary link. On desktop its
                // CONTENT is hidden, so the anchor itself carries a marker
                // for the web CSS to hide too: an empty labelled tab stop is
                // no more useful than the badge Blade omits there.
                tabIndex: 0,
                onKeyDown: onCellKeyDown(ymd),
                ref: refFor(ymd),
                testID: part(`day-${ymd}-link`),
                dataSet: { mineCalDaylinkAnchor: '' },
              }
            )}
          </View>
        </View>
      );
    }

    return (
      <View
        key={ymd}
        style={dayStyle}
        dataSet={{ mineCalDay: ymd, ...(edgeTop ? { mineCalEdgeTop: '' } : {}), ...(edgeLeft ? { mineCalEdgeLeft: '' } : {}) }}
        testID={part(`day-${ymd}`)}
      >
        {head}

        {/* Under the head, OUTSIDE the zone: a desktop month zone is
            `overflow: hidden` (`mine.css`), so in a full day an anchor after
            the chips sat below its clip, and `HoistedPanel` read it as
            scrolled away and closed the composer the moment it opened. */}
        {props.cellMode !== 'count' && props.composerFor === ymd && props.renderComposer !== undefined && (
          <View dataSet={{ mineCalComposer: '' }} testID={part(`day-${ymd}-composer`)}>
            {props.renderComposer(ymd)}
          </View>
        )}

        {renderSpans(ymd, part(`day-${ymd}-spans`))}

        <View style={styles.dayzone} dataSet={{ mineCalDayzone: '' }} testID={part(`day-${ymd}-zone`)}>
          {props.cellMode === 'count' ? (
            <Pressable
              role="button"
              accessibilityLabel={`${dateLabel} — ${props.vocabulary.taskCountLabel(dayCount)}`}
              accessibilityState={{ expanded: isOpenDay }}
              onPress={() => props.onPickDay?.(ymd)}
              style={styles.countCell}
              testID={part(`day-${ymd}-count`)}
            >
              {/* Hidden at zero — a count says nothing worth reading there. */}
              {dayCount > 0 && (
                <View style={styles.daycount}>
                  <Text style={styles.daycountText}>{dayCount}</Text>
                </View>
              )}
            </Pressable>
          ) : (
            <>
              {chips.map((chip, index) =>
                renderChip(chip, undefined, part(`day-${ymd}-chip-${index}`), chip.taskId ?? chip.eventId ?? chip.blockId ?? index)
              )}

              {props.mode === 'week' && props.composerFor !== ymd && renderAddRow(ymd)}
            </>
          )}
        </View>
      </View>
    );
  }

  function renderAddButton(ymd: string, isOutside: boolean): React.ReactElement | null {
    if (!props.canEdit || isOutside || props.onAddDay === undefined) return null;

    return (
      <Pressable
        role="button"
        accessibilityLabel={props.vocabulary.addTaskAriaLabel(ymdToDmy(ymd))}
        title={props.vocabulary.addTaskAriaLabel(ymdToDmy(ymd))}
        dataSet={{ mineCalAdd: ymd }}
        onPress={() => props.onAddDay?.(ymd)}
        onHoverIn={() => setHoveredAddYmd(ymd)}
        onHoverOut={() => setHoveredAddYmd(null)}
        style={[styles.addButton, hoveredAddYmd === ymd && styles.addButtonHover]}
        testID={part(`day-${ymd}-add`)}
      >
        <Text style={[styles.addGlyph, hoveredAddYmd === ymd && styles.addGlyphHover]}>{props.icon(GLYPH.add)}</Text>
      </Pressable>
    );
  }

  /** Week's "+ Add task" under a day's chips (§7 W) — the same composer as the head's `+`. At rest only on touch; `shared/mine.css` fades it in on hover. */
  function renderAddRow(ymd: string): React.ReactElement | null {
    if (!props.canEdit || props.onAddDay === undefined || props.vocabulary.addTask === undefined) return null;

    return (
      <Pressable
        role="button"
        accessibilityLabel={props.vocabulary.addTaskAriaLabel(ymdToDmy(ymd))}
        dataSet={{ mineCalAddrow: ymd }}
        onPress={() => props.onAddDay?.(ymd)}
        style={(state) => [styles.addRow, state.hovered && styles.addRowHover]}
        testID={part(`day-${ymd}-addrow`)}
      >
        <Text style={styles.addGlyph}>{props.icon(GLYPH.add)}</Text>
        <Text style={styles.addRowText}>{props.vocabulary.addTask}</Text>
      </Pressable>
    );
  }


  return (
    <>
      {/* ⚠️ #6 — `data-mine-cal-grid` NOW CARRIES `mode` ("month"/"week"),
          not a bare marker. `app.css`'s phone-only rules need to reach month
          alone (Blade's own `.tasks-calendar.is-month` scoping) without also
          matching week, which keeps its chips/add button/day-jump at every
          width. Presence-only selectors (`[data-mine-cal-grid]`) still match
          either value, so this does not change what the existing marker
          tests assert. */}
      <View style={styles.grid} dataSet={{ mineCalGrid: props.mode }} testID={props.testID}>
        {/* ⚠️ MONTH ONLY — THE WEEK HAS NO BANNER, decided with the user
            2026-09-11 after seeing both. A week cell draws its own
            `7 Mon` / `8 Tue`, so a MON TUE WED band above it says the same
            thing a second time; a month cell draws only the number, so there
            the band is the only place the weekday is named.

            This deviates from Blade, which draws the banner in week mode at
            desktop width and drops it only when the week stacks
            (`app.css:2917`). The deviation is deliberate and it is the whole
            of it: Blade also HIDES the per-cell `dayname` above 640px
            (`app.css:2891`), so it never shows both. React keeps the per-cell
            name at every width — the user's call, "React is more complete" —
            and dropping the band is what stops that being a duplication.

            ⚠️ NOT `aria-hidden` where it IS drawn, unlike `ScheduleCalendar.tsx`'s
            identical-looking row: that component's cells each carry the full
            date as their accessible name and this grid's month cells do not,
            so hiding it from a screen reader would be an invented regression.
            `calendar.blade.php`'s own `.tasks-calendar-dow` carries no
            `aria-hidden` either. */}
        {props.mode !== 'week' && props.continuous === undefined && (
          <View style={styles.dowRow} dataSet={{ mineCalDowRow: '' }}>
            {(weeks[0] ?? []).map((ymd) => (
              <View key={ymd} style={styles.dow}>
                <Text style={styles.dowText}>{calc.weekdayShort(calc.isoWeekdayOf(ymd) ?? 1)}</Text>
              </View>
            ))}
          </View>
        )}

        {/* ⚠️ NO `role="row"`/`role="grid"` ON THESE WEEK ROWS. The roving
            stop is a real `<a>` (`role="link"`, via `renderLink`) inside each
            cell, not a `role="gridcell"` the way `ScheduleCalendar.tsx`'s own
            disc-only cell can afford to be — a link and a gridcell are
            mutually exclusive ARIA roles on the same element, and preserving
            "this is a link" mattered more than a formal, half-satisfied grid
            pattern this file cannot fully deliver (no `role="gridcell"` on
            the cell itself, since the cell holds a bag of separately
            interactive things — chips, an add button, a link — not one
            widget). Arrow/Home/End/PageUp/PageDown are offered as a plain
            affordance on top of ordinary structure, the way a webmail list
            offers them without declaring itself a grid. */}
        {weeks.map((week, index) => (
          <View key={index} style={styles.weekRow} dataSet={{ mineCalWeekRow: '' }}>
            {week.map((ymd, columnIndex) => renderDay(ymd, columnIndex))}
          </View>
        ))}
      </View>


    </>
  );
}
