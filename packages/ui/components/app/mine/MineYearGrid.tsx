/**
 * The year heat grid — twelve small month grids, each day tinted by how much
 * is due. The Tier A twin of
 * `resources/views/app/partials/calendar-year.blade.php`. Stage 4a, batch B.
 *
 * ⚠️ IT DRAWS NO CHIPS, same as Blade — `CalendarYear::build()` hands back
 * counts and levels only (`resources/js/web/app/mine/props.ts:789-818`'s own
 * `MineYear`/`MineYearMonth`/`MineYearCell`), and this component draws
 * exactly that.
 *
 * ⚠️ THE TYPES ARE LOCAL, NOT IMPORTED FROM `props.ts` — the same choice
 * `MineBoardDetails.tsx` and `MineColumnHead.tsx` (`MineColumn`) already
 * made, for the identical reason: `props.ts` lives under `resources/js/web/`,
 * and `TierAStaysPortableTest` refuses any relative import containing
 * `/web/` from a Tier A file. `MineYear`/`MineYearMonth`/`MineYearCell` below
 * are named the SAME as the wire types and are structurally identical to
 * them, so a caller passing `props.year` straight through needs no mapping.
 *
 * ⚠️ ONE ROVING TAB STOP ACROSS ALL ~365 CELLS — `ScheduleCalendar.tsx:22-26`'s
 * own rule, and `calendar-year.blade.php`'s own reasoning restated: 365 day
 * links plus twelve month headings is 377 tab stops to get past for a reader
 * who wants anything else on the page. The keyboard arithmetic below
 * (`shiftYmd`/`stepMonthYmd`/`targetForYearKey`) is `resources/js/app/
 * year-grid.js`'s `shift`/`stepMonth`/`targetFor`, ported line for line —
 * NOT re-derived — because a year is a real calendar and `new Date` arithmetic
 * that disagrees with the server by one day is exactly the kind of bug a port
 * from prose would introduce. `targetForYearKey` is exported so a future test
 * can pin it the way `tests/js/tasks-year-grid.test.mjs` pins the vanilla.
 *
 * ⚠️ EVERY DAY CELL AND EVERY MONTH HEADING IS A REAL, ⌘-CLICKABLE `<a href>` —
 * `calendar-year.blade.php:95,125-131`'s own markup, and Tier A cannot build
 * one itself (`packages/ui/primitives.tsx`'s own `href` docblock: a `Pressable`
 * wired to both `href` and `onPress` navigates TWICE, once via the anchor and
 * once via whatever `onPress` does). So both are drawn through `renderLink`,
 * the same injection `MineColumnHead.tsx`'s `MineColumnHeadMenu.renderLink`
 * already uses for its sort links — Tier B builds the real anchor with
 * `web/nav.ts`'s `handleVisit` bound to its ref, and hands back the finished
 * node. This file's own `MineYearGridLinkOptions` extends that shape with
 * `tabIndex`/`onKeyDown`/`onFocus`/`refCallback`/`dataSet`, because a day cell
 * additionally needs the roving tab stop and the level marker that a plain
 * sort link never did.
 *
 * ⚠️ NEW MARKER, ANNOUNCED PER §0's OWN RULE: `data-mine-year-today` (bare).
 * The contract's vocabulary table lists `data-mine-year-day` and `data-level`
 * by name but only gestures at "`is-today`'s equivalent" without naming it —
 * this file names it. It sits on the same node as `data-mine-year-day`,
 * present only when `cell.today` is true.
 *
 * ⚠️ NO LEVEL TINT IS PAINTED HERE, ON PURPOSE — "Write no year CSS" is the
 * contract's own instruction. The lead has since added the attribute-keyed
 * twins (`[data-mine-year-day][data-level="1..3"]`, the `:hover`/
 * `:focus-visible` pair, the today ring) beside `app.css:22545-22686`'s own
 * vanilla, class-keyed stylesheet — this component wears `data-mine-year-
 * grid`/`data-mine-year-day`/`data-level`/`data-mine-year-today` and lets
 * those rules paint the colour. A hand-rolled approximation of the four-step
 * scale was rejected: `color-mix()` has no RN equivalent, and guessing at the
 * blend here would be a second implementation of `CalendarYear::BANDS`' own
 * scale to keep in step with the first — the exact failure this codebase's
 * own comments repeatedly warn against (see `calendar-year.blade.php:48-55`'s
 * own paragraph on that).
 *
 * ⚠️ #12's FIX — `styles.day` NOW REACHES THE ANCHOR, THROUGH `renderLink`'s
 * OWN `style` OPTION, NOT A CONTENT WRAPPER. Before this, `styles.day` (the
 * cell's 1/7-width square, its centring, its 3px radius) was declared and
 * never applied anywhere — `renderLink` was called with only a bare `<Text>`
 * as content, so every day cell was a content-width inline item inside the
 * same wrapping row `styles.dow`/`styles.pad` are genuinely `100/7`% wide in,
 * and the columns did not line up under their own headers. `styles.day` keeps
 * `backgroundColor` OUT (see its own comment) — the fill is CSS's job, layered
 * by specificity the same way Blade's own class selectors are — but the rest
 * of its geometry has to land on the exact node carrying `data-mine-year-day`,
 * which only `CalendarHost.tsx`'s `yearRenderLink` (outside this batch) can
 * build. Reported to the lead: this option is added and wired from this file;
 * it does nothing visually until the anchor-builder applies it.
 */

import React, { useRef, useState } from 'react';
import { StyleSheet, Text, View, type StyleProp } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

/**
 * The handle react-native-web attaches `focus()` to — never the DOM type
 * itself. `ScheduleCalendar.tsx`'s own `Focusable` is the precedent: Tier A
 * compiles where there is no `lib.dom`, and a type is as much a dependency as
 * a call is.
 */
interface Focusable {
  focus?: () => void;
}

export interface MineYearCell {
  day: number;
  /** `Y-m-d`. */
  key: string;
  /** `d/m/Y`. */
  label: string;
  count: number;
  /** 0-3, `CalendarYear::level()`. */
  level: number;
  today: boolean;
}

export interface MineYearMonth {
  /** `Y-m`. */
  key: string;
  name: string;
  /** Reading order; `null` pads the days before the 1st. */
  cells: Array<MineYearCell | null>;
}

export interface MineYear {
  /** Seven weekday initials, Monday first. */
  headers: string[];
  months: MineYearMonth[];
  total: number;
  busiest: number;
  /** `Y-m-d` — where the grid's one roving tab stop starts. */
  focus: string;
}

/**
 * The members this file's own keyboard handling reads off a key press —
 * never the DOM event type itself. `TierAStaysPortableTest` refuses
 * `HTMLElement` as literal text, and a type is as much a dependency as a call
 * is (`MineBoardDetails.tsx`'s own inline `{ key: string; preventDefault: ()
 * => void }` on `onEscape` is the same idea; this is a named interface only
 * because two places in this file need it).
 */
export interface KeyPress {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  preventDefault: () => void;
}

export interface MineYearGridLinkOptions {
  accessibilityLabel?: string;
  /** A plain native tooltip — `calendar-year.blade.php`'s own note: `title`, never `uk-tooltip`, because 365 UIkit components on one page say the browser's own tooltip for free. */
  title?: string;
  testID?: string;
  /** The roving tab stop — 0 for the one cell holding it, -1 for every other. Absent on the month heading link, which is always in the normal tab order. */
  tabIndex?: number;
  /** `data-mine-year-day`/`data-level`/`data-mine-year-today` — see this file's own top docblock on why no colour rides with them yet. */
  dataSet?: Record<string, string | number>;
  /**
   * ⚠️ #12's FIX. `styles.day` (width `100/7`%, `aspect-ratio: 1`, centring,
   * 3px radius — background deliberately excluded, see this file's own top
   * docblock) has to land on the real ANCHOR this option's own `renderLink`
   * builds, not on a `content`-level wrapper: `content` renders INSIDE
   * whatever box the anchor already is, so a wrapper cannot make a
   * content-width anchor take up 1/7 of the row the way `styles.dow`/
   * `styles.pad` already do as literal sibling `View`s. `CalendarHost.tsx`'s
   * own `yearRenderLink` (outside this batch's file list) must therefore
   * apply this to the node it returns, or the day cells stay content-width
   * and mis-aligned under their own headers exactly as the parity review
   * measured — reported to the lead, not assumed done.
   */
  style?: StyleProp;
  onKeyDown?: (event: KeyPress) => void;
  /** Mirrors `year-grid.js`'s own `focusin` → `rove()` — a mouse click (or a Tab landing here from outside the grid) claims the roving tab stop too. */
  onFocus?: () => void;
  /** Attached to the real anchor node so a keyboard move can call `.focus()` on it — `ScheduleCalendar.tsx`'s own ref-map pattern, extended across `renderLink`'s boundary. */
  refCallback?: (node: Focusable | null) => void;
}

/**
 * The month block's own fixed width under `autoFill` (calendar-scroll plan,
 * step 6, §7 Y as amended: "months auto-fill at a minimum readable width").
 * Chosen so a container auto-fills 1-up at 390px, 2-up at both ~900px and
 * ~1000px (the plan's own, un-amended target — still true), and 3-4-up from
 * roughly 1200-1600px — see `yearAutoFillColumns`'s own tests for the exact
 * arithmetic. Bigger than `DEFAULT_MONTH_WIDTH` (below), which stays the
 * DEFAULT (`autoFill` unset) so desktop's own, pre-existing render is untouched
 * (`apps/desktop/src/views/MineCalendar.tsx` — additive, plan step 6's own
 * instruction).
 */
const AUTO_FILL_MONTH_WIDTH = 330;
const DEFAULT_MONTH_WIDTH = 210;
const MONTH_GAP = 16;

/** Fit full rows of months; a divisor of twelve leaves no orphaned last row. */
export function yearAutoFillColumns(containerWidth: number, minWidth: number = AUTO_FILL_MONTH_WIDTH, gap: number = MONTH_GAP): number {
  const fit = Math.max(1, Math.floor((containerWidth + gap) / (minWidth + gap)));
  return [12, 6, 4, 3, 2, 1].find(columns => columns <= fit)!;
}

export interface MineYearGridProps {
  year: MineYear;
  /**
   * Auto-fill at `AUTO_FILL_MONTH_WIDTH` rather than the original
   * `DEFAULT_MONTH_WIDTH` — calendar-scroll plan step 6. Unset (the
   * default) keeps EXACTLY today's rendered width, so a caller that does not
   * pass it (desktop, until its own step 12) is unaffected byte for byte.
   */
  autoFill?: boolean;
  /**
   * A keyboard move that lands outside this year (PageUp from January,
   * PageDown from December, or an Arrow off the 1st/31st) — `CalendarHost.tsx`'s
   * own continuous year (step 6) may have the target year mounted as a
   * sibling page; this file has no page store of its own to look in one.
   * Absent, the move is silently dropped (today's behaviour — a single year
   * had nowhere else to go).
   */
  onEdge?: (ymd: string) => void;
  /** `calendar->label()` — the year's own name (e.g. "2026"), read once per month heading as a visually-hidden suffix, exactly as `calendar-year.blade.php:96` draws it. */
  yearLabel: string;
  /** `app.year_keys`, already resolved — the visually-hidden instruction paragraph read once before the grid. */
  keysHint: string;
  /** `"{cell.label} — {N tasks}"` — `task_count` trans_choice, resolved per cell by the caller. Tier A calls no translator. */
  describeCell: (cell: MineYearCell) => string;
  /** `CalendarWindow::dayQueryFor()`'s own answer, already a full href. */
  hrefForDay: (cell: MineYearCell) => string;
  /** `CalendarWindow::monthQueryFor()`'s own answer, already a full href. */
  hrefForMonth: (monthKey: string) => string;
  /** A real, ⌘-clickable anchor — see this file's own top docblock. Used for both the day cells and the month headings. */
  renderLink: (href: string, content: React.ReactNode, options?: MineYearGridLinkOptions) => React.ReactNode;
  testID?: string;
}

// ─────────────────────────────────────────────────────────────────────────
// The pure calculator — `resources/js/app/year-grid.js`'s `parse`/`format`/
// `shift`/`stepMonth`/`targetFor`, ported verbatim. UTC throughout, for the
// same reason the vanilla is: a local-time `Date` crossing a DST boundary
// adds 23 or 25 hours to a midnight and lands on the day it started on.
// ─────────────────────────────────────────────────────────────────────────

function parseYmd(ymd: string): [number, number, number] | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;

  const parts = ymd.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));

  if (formatYmd(date) !== ymd) return null;

  return parts;
}

function formatYmd(date: Date): string {
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');

  return String(date.getUTCFullYear()).padStart(4, '0') + '-' + month + '-' + day;
}

function shiftYmd(ymd: string, days: number): string | null {
  const parts = parseYmd(ymd);

  if (parts === null) return null;

  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));

  date.setUTCDate(date.getUTCDate() + days);

  return formatYmd(date);
}

/** The same day of the month, a number of months away, clamped to the length of the month it lands in — Page Up from the 31st of March is NOT the 31st of February, which `Date` would roll forward to 3 March. */
function stepMonthYmd(ymd: string, months: number): string | null {
  const parts = parseYmd(ymd);

  if (parts === null) return null;

  const landed = new Date(Date.UTC(parts[0], parts[1] - 1 + months, 1));
  const length = new Date(Date.UTC(landed.getUTCFullYear(), landed.getUTCMonth() + 1, 0)).getUTCDate();

  landed.setUTCDate(Math.min(parts[2], length));

  return formatYmd(landed);
}

/**
 * Where a key press wants the focus, or `null` when the key is not ours.
 * Pure, and exported so a future test can pin it without a rendered grid —
 * `year-grid.js`'s own `window.TasksYearGrid.targetFor`, restated.
 */
export function targetForYearKey(ymd: string, key: string): string | null {
  if (parseYmd(ymd) === null) return null;

  if (key === 'ArrowLeft') return shiftYmd(ymd, -1);
  if (key === 'ArrowRight') return shiftYmd(ymd, 1);
  // ⚠️ UP AND DOWN ARE A WEEK, not a row of whatever grid is on screen — every
  // mini-month is Monday-first, so a week is exactly the column above, and
  // across a month boundary it is still the same weekday.
  if (key === 'ArrowUp') return shiftYmd(ymd, -7);
  if (key === 'ArrowDown') return shiftYmd(ymd, 7);

  // ⚠️ THE MONTH, NOT THE WEEK — this is where the year parts company with
  // `ScheduleCalendar`'s own Home/End. That grid IS one month; here a month
  // is the unit a reader is looking at, and the week's ends are one arrow away.
  if (key === 'Home') return ymd.slice(0, 8) + '01';

  if (key === 'End') {
    const parts = parseYmd(ymd);

    if (parts === null) return null;

    return formatYmd(new Date(Date.UTC(parts[0], parts[1], 0)));
  }

  if (key === 'PageUp') return stepMonthYmd(ymd, -1);
  if (key === 'PageDown') return stepMonthYmd(ymd, 1);

  return null;
}

export function MineYearGrid(props: MineYearGridProps): React.ReactElement {
  const tokens = useTokens();
  const { year } = props;
  const [width, setWidth] = useState(0);
  const columns = yearAutoFillColumns(width);
  const monthWidth = props.autoFill && width > 0 ? (width - (columns - 1) * MONTH_GAP) / columns : props.autoFill ? AUTO_FILL_MONTH_WIDTH : DEFAULT_MONTH_WIDTH;

  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  // The year currently drawn, so a prev/next-YEAR navigation (which redraws
  // this same component with a new `year` prop, not a remount) reseeds the
  // roving focus rather than keeping last year's day alive — the exact
  // "adjust state when a prop changes, during render" shape
  // `ScheduleCalendar.tsx`'s own `Shown`/`token` pair uses.
  const yearToken = year.months[0]?.key.slice(0, 4) ?? year.focus.slice(0, 4);

  const [shown, setShown] = useState<{ token: string; focus: string }>(() => ({
    token: yearToken,
    focus: year.focus,
  }));

  let state = shown;

  if (state.token !== yearToken) {
    state = { token: yearToken, focus: year.focus };
    setShown(state);
  }

  const cellRefs = useRef(new Map<string, Focusable>());

  function moveTo(ymd: string): void {
    if (state.focus === ymd) return;

    setShown({ token: yearToken, focus: ymd });
  }

  // `year-grid.js`'s own `keydown` handler, restated: a modifier means the
  // reader is asking the browser for something (Alt+Left is Back), so it is
  // never intercepted; the key is prevented as soon as it is recognised as
  // OURS, whether or not the target day turns out to be on screen — arrowing
  // off 31 December must not scroll the page.
  function onCellKeyDown(fromYmd: string): (event: KeyPress) => void {
    return (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

      const wanted = targetForYearKey(fromYmd, event.key);

      if (wanted === null) return;

      event.preventDefault();

      const next = cellRefs.current.get(wanted);

      if (!next) {
        // Outside this year (PageUp from January, PageDown from December, an
        // Arrow off the 1st/31st) — the host's own page store, not this file,
        // knows whether a neighbour year is mounted.
        props.onEdge?.(wanted);

        return;
      }

      moveTo(wanted);
      next.focus?.();
    };
  }

  const styles = StyleSheet.create({
    root: {},
    // The standard "visible to a screen reader only" recipe — RN has no
    // `clip`/`white-space`, so `position: absolute` plus a 1px box and
    // `overflow: hidden` is the portable approximation of `.uk-hidden-visually`.
    srOnly: { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden' },
    // `.tasks-year` — `app.css:22545-22557`: `repeat(auto-fill, minmax(210px,1fr))`,
    // `gap: 1.25rem 1rem`. RN has no CSS grid; a wrapping row of ≥210px items
    // is the same shape `ScheduleCalendar.tsx`'s own week row comment already
    // justifies for a fixed column count.
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 21.6, marginBottom: 16 },
    // Use a divisor of twelve so every row has the same number of months.
    monthSection: { width: monthWidth, flexGrow: 0, flexBasis: monthWidth },
    monthName: {
      marginBottom: 5.6,
      fontFamily: tokens['font-sans'],
      fontSize: 13.1,
      fontWeight: '600',
      letterSpacing: 0.5,
      textTransform: 'uppercase',
      color: tokens.muted,
    },
    // ⚠️ #B3 FIX — `color: tokens.muted`, WHICH WAS MISSING. `month.name`
    // draws inside a real `<a href>` (`renderLink`, below) with no `color`
    // of its own, so it inherited the anchor's browser-default link blue —
    // `.tasks-year-name a { color: inherit }` (`app.css:22573`) is Blade's
    // fix for the identical anchor, and the CSS tier cannot see it here.
    // Matches this file's own day cells, which avoid the same trap the same
    // way: `styles.dayText`'s own explicit `color: tokens.ink` beats the
    // anchor's inherited default rather than fighting it with a stylesheet
    // rule the anchor-builder (`CalendarHost.tsx`, outside this batch) would
    // have to apply instead.
    monthNameText: {
      color: tokens.muted,
    },
    monthGrid: { flexDirection: 'row', flexWrap: 'wrap' },
    dow: {
      width: `${100 / 7}%`,
      textAlign: 'center',
      paddingBottom: 3.2,
      fontFamily: tokens['font-sans'],
      fontSize: 9.9,
      color: tokens.faint,
    },
    // ⚠️ #12 — NO `backgroundColor` HERE, ON PURPOSE. This style is now
    // applied to the same node `app.css`'s `[data-mine-year-day][data-level=
    // "N"]` twins select — an inline fill on that exact node would always beat
    // a non-`!important` external rule regardless of attribute-selector
    // specificity, which is precisely how the level tints would go dark. The
    // base (level-0) fill instead comes from a NEW `[data-mine-year-day] {
    // background: var(--surface-2); }` rule in app.css, at lower specificity
    // than the `[data-level="N"]` overrides — the same two-step layering
    // Blade's own `.tasks-year-day` / `.tasks-year-day[data-level="1"]`
    // achieves via class specificity. See this file's own top docblock for
    // the rest of why this style previously did nothing at all.
    day: {
      width: `${100 / 7}%`,
      aspectRatio: 1,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 3,
    },
    dayText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.9,
      color: tokens.ink,
    },

  });

  return (
    <View style={styles.root} testID={props.testID} dataSet={{ mineYearGrid: '' }}>
      {/* `calendar-year.blade.php:64-67` — before the grid, not attached to
          any cell, so a screen reader announces it once on the way in rather
          than on every arrow press. */}
      <Text style={styles.srOnly}>{props.keysHint}</Text>

      <View style={styles.grid} testID={part('grid')} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
        {year.months.map((month) => (
          <View key={month.key} style={styles.monthSection} testID={part(`month-${month.key}`)}>
            <Text role="heading" aria-level={2} style={styles.monthName}>
              {props.renderLink(
                props.hrefForMonth(month.key),
                <>
                  <Text style={styles.monthNameText}>{month.name}</Text>{' '}
                  <Text style={styles.srOnly}>{props.yearLabel}</Text>
                </>,
                { testID: part(`month-link-${month.key}`) }
              )}
            </Text>

            <View style={styles.monthGrid}>
              {year.headers.map((header, index) => (
                <Text key={index} aria-hidden style={styles.dow}>
                  {header}
                </Text>
              ))}

              {Array.from({ length: 42 }, (_, index) => {
                const cell = month.cells[index];
                if (!cell) {
                  const first = month.cells.findIndex(day => day !== null);
                  const key = shiftYmd(`${month.key}-01`, index - first)!;
                  const [y, m, d] = key.split('-');
                  const outside = { key, day: Number(d), label: `${d}/${m}/${y}`, count: 0, level: 0, today: false };
                  return <React.Fragment key={key}>{props.renderLink(props.hrefForDay(outside),
                    <Text style={[styles.dayText, { color: tokens.faint }]}>{outside.day}</Text>,
                    { style: styles.day, accessibilityLabel: outside.label, tabIndex: -1, dataSet: { mineYearOutside: key }, testID: part(`pad-${month.key}-${index}`) }
                  )}</React.Fragment>;
                }
                return (
                  <React.Fragment key={cell.key}>
                    {props.renderLink(
                      props.hrefForDay(cell),
                      <Text style={styles.dayText}>{cell.day}</Text>,
                      {
                        accessibilityLabel: props.describeCell(cell),
                        title: props.describeCell(cell),
                        tabIndex: cell.key === state.focus ? 0 : -1,
                        // #12 — the cell's own square/centring/radius, which
                        // must land on the anchor itself. See this option's
                        // own docblock on `MineYearGridLinkOptions.style`.
                        style: styles.day,
                        dataSet: {
                          // ⚠️ STEP 6 — THE VALUE IS NOW THE CELL'S OWN `Y-m-d`,
                          // not a bare marker. `calendarPages.ts`'s own anchor
                          // (`useCalendarScrollAnchor`) reads it the same way it
                          // already reads `data-mine-cal-day`'s value, so a year
                          // page anchors a prepend/evict too. Every existing CSS
                          // selector (`[data-mine-year-day]`, `[data-level="N"]`)
                          // matches on PRESENCE, never on this value, so nothing
                          // painted by app.css changes.
                          mineYearDay: cell.key,
                          level: cell.level,
                          ...(cell.today ? { mineYearToday: '' } : {}),
                        },
                        onKeyDown: onCellKeyDown(cell.key),
                        onFocus: () => moveTo(cell.key),
                        refCallback: (node) => {
                          if (node === null) cellRefs.current.delete(cell.key);
                          else cellRefs.current.set(cell.key, node);
                        },
                        testID: part(`day-${cell.key}`),
                      }
                    )}
                  </React.Fragment>
                );
              })}
            </View>
          </View>
        ))}
      </View>


    </View>
  );
}
