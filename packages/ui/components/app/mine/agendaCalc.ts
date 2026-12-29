/**
 * Pure geometry and time arithmetic for the day/days agenda — the TypeScript
 * mirror of `resources/js/app/agenda.js`'s own §1 (`stage4b-agenda-drag.md`
 * §1 quotes the whole thing verbatim; every function below cites its own
 * line numbers there). Fourteen functions, ported behaviour-for-behaviour,
 * plus a handful of small extras this stage's components need and the
 * contract does not name individually — each one flagged where it appears.
 *
 * ⚠️ PURE AND PORTABLE, ON PURPOSE. No DOM, no `document`, no `window`, no
 * `new Date` for anything a caller could instead pass in as a number. Every
 * function here takes plain numbers/strings and returns plain numbers/
 * strings/objects — the same discipline `MineCalendarGrid.tsx`'s own
 * `ymdToDm()` and this file's own `dayMonth()` share: a wire date is a
 * string to slice, never an instant to construct.
 *
 * ⚠️ `layout()` IS THE ONE FUNCTION WORTH READING TWICE. It is the mirror of
 * `App\Services\DayAgenda::lanes()`, used by the live drag engine
 * (`agendaDrag.ts`, batch D) to re-lane a column after a move/resize —
 * NOT by the components in this directory for their first paint, which
 * consume `lane`/`lanes` already computed server-side
 * (`MineAgendaTimedChip.lane`/`.lanes` off the wire). It sorts by a STRICT
 * total order (start, then length descending, then title, then the
 * original index as an unconditional tiebreak — see its own docblock below)
 * and scatters its answers back to the CALLER's original array positions,
 * not the sorted order. Both properties are pinned in this file's own
 * tests.
 *
 * ⚠️ TWO NAMES DIFFER FROM `agenda.js`'s OWN, DELIBERATELY. `rowMenuShape()`
 * and `blockWrite()`/`blockCreate()`/`blockPlacement()` are not reproduced
 * here — they belong to whichever engine actually moves a row menu or POSTs
 * a write (batch D's `agendaDrag.ts`), and porting them into a file with no
 * DOM and no `fetch` would just be dead code with nothing to call it.
 *
 * ⚠️ FOUR EXTRAS BEYOND THE CONTRACT'S NAMED FOURTEEN — `briefMinutes`,
 * `headMinutes`, `blockTop`, `blockHeight` and `lanePercent` (five, in fact).
 * The contract says "Tier A cannot read a CSS variable, so take the hour
 * height as a prop and compute brief/snug in `agendaCalc.ts` from it" — this
 * is that computation, factored out of `MineAgendaBlock.tsx` so it is pure
 * and testable on its own rather than inlined in a component. `agenda.js`'s
 * own `briefMinutes()`/`headMinutes()` (`:1406-1422`) are reproduced
 * directly; `blockTop`/`blockHeight`/`lanePercent` restate the three-property
 * CSS formula `app.css:2174-2175,2178-2179` and the percentage arithmetic
 * `agenda-block.blade.php:53-56` compute server-side, as plain numbers a
 * `View`'s `style` can take directly (no custom property, no `calc()` —
 * neither exists in React Native). Named here, once, rather than left
 * unstated: see this batch's own report for the exact prop name
 * (`hourHeightPx`) every consumer threads through.
 */

import { clockLabel } from '@piju/core/when/format';

/** `agenda.js:49` — what a drag rounds to, in minutes. */
export const STEP = 5;

/** `agenda.js:52` — the shortest a block may ever be. */
export const MIN_MINUTES = 5;

/** `agenda.js:55` — the untimed/undrawn default length. */
export const DEFAULT_MINUTES = 60;

/** `agenda.js:58` — a day, in minutes. */
export const DAY_MINUTES = 1440;

/** `agenda.js:73` — the `.is-brief` threshold, in pixels. See `isBrief()`. */
export const BRIEF_PX = 40;

/** `agenda.js:104` — the `.is-snug` threshold, in pixels. See `isSnug()`. */
export const HEAD_PX = 56;

/**
 * `App\Services\DayAgenda::BAND_EARLY`/`BAND_OPEN`/`BAND_LATE` — **three**
 * values, not two. Only `'early'`/`'late'` roll up under a fold; `'open'`
 * rows are always shown. `'quiet'` (plan §11, Plan my day only) is a folded
 * mid-day run: its first row draws as one strip, the rest as zero. Typing this
 * as a two-value enum is the exact
 * mistake the markup explorer's own report warns against (it compiles fine
 * and silently mis-styles the unfolded middle of the day).
 */
export type AgendaBand = 'early' | 'open' | 'late' | 'quiet';

/**
 * The two translated unit letters `durationLabel()` composes with — never
 * hardcoded, and never fetched by this file, which calls no translator
 * (`MineCalendarChip.tsx`'s own vocabulary docblock: "Tier A calls no
 * translator"). `app.duration_unit_hour`/`app.duration_unit_minute`,
 * already resolved by whichever host renders this.
 */
export interface DurationUnits {
  hour: string;
  minute: string;
}

/** One item `layout()` is asked to place — a block's start/length, plus whatever `title` its comparator needs. */
export interface LayoutItem {
  start: number;
  minutes: number;
  title?: string;
}

/** One item, laned. Field-for-field what `agenda.js`'s own `layout()` returns, and what a wire `MineAgendaTimedChip` already carries. */
export interface LayoutPlacement {
  start: number;
  minutes: number;
  lane: number;
  lanes: number;
}

/** A box's own vertical extent, for `revealOffset()` — never a DOM rect, just the two numbers it reads. */
export interface RevealBox {
  top: number;
  bottom: number;
}

/** `planSlot()`'s answer, or `null` when even `MIN_MINUTES` cannot fit before midnight. */
export interface PlanSlot {
  start: number;
  minutes: number;
}

/** `lanePercent()`'s answer — both already 0-100, ready for a `${n}%` style string. */
export interface LanePercent {
  left: number;
  width: number;
}

/**
 * `agenda.js:192-196`. Rounds to the **nearest** multiple of `step`, never
 * down — "flooring makes a block that is dragged one pixel jump backwards
 * by a quarter of an hour, which reads as the drag having gone wrong rather
 * than as a grid" (`:184-186`).
 */
export function snap(minutes: number, step: number = STEP): number {
  const size = step || STEP;

  return Math.round(minutes / size) * size;
}

/**
 * `agenda.js:206-208`. Pure pixel→minute conversion relative to the top of
 * the **drawn** window, not midnight — unsnapped, unclamped.
 */
export function minutesAt(offsetY: number, hourHeightPx: number, windowStart: number, rows?: readonly number[]): number {
  if (rows === undefined) return windowStart + (offsetY / hourHeightPx) * 60;
  for (let hour = 0; hour < 24; hour++) {
    const height = rows[hour + 1] - rows[hour];
    if (height <= 0 || offsetY >= rows[hour + 1]) continue;
    // A folded strip is a third of an hour: anything on it is the fold's own start (plan §11).
    // Half, not equality — a caller may measure the hour off the DOM, a pixel off the prop.
    if (height * 2 < hourHeightPx) return hour * 60;
    const inside = offsetY - rows[hour];
    return hour * 60 + ((inside < 0 ? inside / hourHeightPx : inside / height) * 60);
  }
  return DAY_MINUTES + ((offsetY - rows[24]) / hourHeightPx) * 60;
}

/**
 * `agenda.js:238-244`. Also the head resize's own bound, asked with
 * `minutes = MIN_MINUTES` and `windowEnd` = the foot — not a second
 * function (`:219-226`'s own note; a `clampTop()` existed once and was
 * deleted as a duplicate of this).
 *
 * ⚠️ `Math.max` LAST, so a window too short for the block still answers its
 * own top rather than something above it (`:241-243`) — on conflicting
 * bounds the start-of-window wins, deliberately producing a start that may
 * leave the block longer than `windowEnd - windowStart`.
 */
export function clampStart(start: number, minutes: number, windowStart: number, windowEnd: number = DAY_MINUTES): number {
  const last = windowEnd - minutes;

  return Math.max(windowStart, Math.min(start, last));
}

/**
 * `agenda.js:285-287`. Floor `MIN_MINUTES` applied LAST — a `start` so late
 * that `DAY_MINUTES - start < MIN_MINUTES` still returns `MIN_MINUTES`
 * (callers are expected to have already clamped `start`).
 */
export function clampLength(minutes: number, start: number): number {
  return Math.max(MIN_MINUTES, Math.min(minutes, DAY_MINUTES - start));
}

/**
 * `agenda.js:271-276`. Walks forward by the length just drawn; `null` means
 * the next slot would be clamped off the grid — checked by clamping and
 * comparing equality, never by a separate range test.
 */
export function nextComposeStart(start: number, from: number, until: number, minutes: number): number | null {
  const length = minutes > 0 ? Math.round(minutes) : DEFAULT_MINUTES;
  const next = start + length;

  return clampStart(next, length, from, until) === next ? next : null;
}

/**
 * `agenda.js:315-335`. `Math.ceil`, not `snap()` — the one asymmetry on the
 * whole clock: "'plan time for this' at 09:31 rounding to 09:30 would book
 * a minute that has already gone" (`:292-299`). Shortens rather than moves
 * when the day is nearly over; `null` only when even `MIN_MINUTES` cannot
 * fit before midnight.
 */
export function planSlot(now: number, minutes: number): PlanSlot | null {
  const start = Math.ceil(Math.max(0, now) / STEP) * STEP;
  const left = DAY_MINUTES - start;

  if (left < MIN_MINUTES) return null;

  let wanted = Math.round(Number(minutes));

  if (!isFinite(wanted) || wanted < MIN_MINUTES) wanted = DEFAULT_MINUTES;

  return { start, minutes: Math.min(snap(wanted), left) };
}

/**
 * `agenda.js:343-348`. Clamps into `[0, 1439]` BEFORE formatting — the one
 * function that turns any drag arithmetic into the wire's own start-time
 * format; it can never emit `24:00`.
 */
export function hhmm(minutes: number): string {
  const whole = Math.max(0, Math.min(DAY_MINUTES - 1, Math.round(minutes)));
  const hour = Math.floor(whole / 60);
  const pad2 = (value: number): string => (value < 10 ? `0${value}` : String(value));

  return `${pad2(hour)}:${pad2(whole % 60)}`;
}

/**
 * `agenda.js:365-367`. `'24:00'` for midnight, which `hhmm()` cannot say —
 * legal here and nowhere else: a face to SHOW, never a value to read back.
 */
export function endClock(minutes: number): string {
  return minutes >= DAY_MINUTES ? '24:00' : hhmm(minutes);
}

/**
 * `agenda.js:386-388`. Only shows a range (`hh:mm–hh:mm`, an EN DASH —
 * U+2013, not a hyphen) when `stated` is true; otherwise just the start,
 * because an unstated length is drawn at `DEFAULT_MINUTES` but nothing will
 * be written for it.
 *
 * @param clock `24h` or `12h` (plan D9/D10). Defaults to `24h`, which
 *   reproduces every existing caller's output unchanged. `endClock()`'s own
 *   `'24:00'` sentinel is not a real time and is never run through
 *   `clockLabel()` — it stays `'24:00'` at either clock.
 */
export function offerFace(start: number, minutes: number, stated: boolean, clock: '24h' | '12h' = '24h'): string {
  if (!stated) {
    return clockLabel(hhmm(start), clock);
  }

  const end = endClock(start + minutes);

  return `${clockLabel(hhmm(start), clock)}–${end === '24:00' ? end : clockLabel(end, clock)}`;
}

/**
 * `agenda.js:618-622`. Strict `HH:MM` (`00`-`23` : `00`-`59`) — rejects
 * `24:00`, which is `endClock()`'s alone to emit.
 */
export function minutesOf(value: string | null | undefined): number | null {
  const found = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value ?? ''));

  return found === null ? null : Number(found[1]) * 60 + Number(found[2]);
}

/**
 * `agenda.js:635-696` — the mirror of `DayAgenda::lanes()`. "A cluster ends
 * when a block starts at or after everything before it has finished, and a
 * zero-length gap is not an overlap — back-to-back meetings share a
 * column" (`:627-634`).
 *
 * ⚠️ VISIT ORDER IS A STRICT TOTAL ORDER, NOT THE CALLER'S ARRAY ORDER.
 * `items` is first copied and annotated with its own original index, then
 * sorted by: `start` ascending, then `minutes` descending (a longer block
 * starting at the same minute sorts FIRST), then `title` alphabetically,
 * then the original index ascending as a final, UNCONDITIONAL tiebreak.
 * Because the index tiebreak is unique per item, no two distinct entries
 * can ever compare equal — so the result is fully deterministic regardless
 * of whether the host's own sort is itself stable.
 *
 * ⚠️ THE OUTPUT IS INDEX-ALIGNED WITH THE INPUT, NOT THE SORTED ORDER.
 * `placed[entry.index] = …` scatters every answer back to the position its
 * item held in `items` — a port that returns the sorted order instead
 * silently disagrees with every caller that zips this against its own
 * array (`agenda.js`'s own `relayout()` is exactly such a caller).
 *
 * ⚠️ LANE COUNT IS PER-CLUSTER, NOT PER-ITEM. `flush()` assigns ONE `lanes`
 * value — `Math.max(1, laneEnds.length)` at flush time — to every member of
 * the cluster, so a block that only briefly overlaps two others still gets
 * the cluster-wide column count and the grid stays rectangular.
 */
export function layout(items: readonly LayoutItem[]): LayoutPlacement[] {
  interface Indexed {
    item: LayoutItem;
    index: number;
  }

  interface Clustered extends Indexed {
    lane: number;
  }

  const sorted: Indexed[] = items.map((item, index) => ({ item, index }));

  sorted.sort(
    (a, b) =>
      a.item.start - b.item.start ||
      b.item.minutes - a.item.minutes ||
      String(a.item.title ?? '').localeCompare(String(b.item.title ?? '')) ||
      a.index - b.index
  );

  const placed: LayoutPlacement[] = [];
  let cluster: Clustered[] = [];
  let laneEnds: number[] = [];

  function flush(): void {
    const lanes = Math.max(1, laneEnds.length);

    for (const entry of cluster) {
      placed[entry.index] = {
        start: entry.item.start,
        minutes: entry.item.minutes,
        lane: entry.lane,
        lanes,
      };
    }

    cluster = [];
    laneEnds = [];
  }

  for (const entry of sorted) {
    const end = entry.item.start + entry.item.minutes;

    if (cluster.length > 0 && entry.item.start >= Math.max(...laneEnds)) {
      flush();
    }

    let lane = -1;

    for (let i = 0; i < laneEnds.length; i++) {
      if (entry.item.start >= laneEnds[i]) {
        lane = i;
        break;
      }
    }

    if (lane === -1) lane = laneEnds.length;

    laneEnds[lane] = end;
    cluster.push({ item: entry.item, index: entry.index, lane });
  }

  if (cluster.length > 0) flush();

  return placed;
}

/**
 * `agenda.js:717-722`. `null` means "already adequately in view" — "a page
 * that jumps on load to show something already visible is a page fighting
 * the reader." Margin is ABOVE the mark only, never centered.
 */
export function revealOffset(box: RevealBox, viewport: number, margin: number): number | null {
  if (box.top >= margin && box.bottom <= viewport) return null;

  return box.top - margin;
}

/**
 * `agenda.js:592-616`. Empty for non-positive/non-finite. Units are handed
 * in, never hardcoded — this file calls no translator, matching every
 * other vocabulary in this directory (`MineCalendarChip.tsx`'s own
 * `MineCalendarChipVocabulary`).
 */
export function durationLabel(minutes: number, units: DurationUnits): string {
  const whole = Math.round(Number(minutes));

  if (!isFinite(whole) || whole <= 0) return '';

  const hours = Math.floor(whole / 60);
  const rest = whole % 60;
  const restText = `${rest}${units.minute}`;

  if (hours === 0) return restText;

  const hoursText = `${hours}${units.hour}`;

  return rest === 0 ? hoursText : `${hoursText} ${restText}`;
}

/** The quick-create popover's own duration presets, in minutes. */
export const DURATION_PRESETS: readonly number[] = [5, 10, 15, 20, 25, 30, 45, 60, 90, 120, 180, 240];

/**
 * A typed duration to minutes: `45`, `90m`, `30min`, `1h`, `1h30`, `1:30`,
 * `1.5h`, `1,5h` (a decimal comma). `1:5` reads as a clock does, 1h05 — never
 * 1h50. `null` for anything else, or a length outside
 * 5..1440 or off the 5-minute step — the caller keeps the old value.
 */
export function parseDuration(text: string): number | null {
  const raw = text.trim().toLowerCase().replace(/\s+/g, '').replace(',', '.').replace(/mins?$/, 'm');
  let minutes: number;
  let found: RegExpExecArray | null;

  if ((found = /^(\d+):([0-5]?\d)$/.exec(raw)) !== null) minutes = Number(found[1]) * 60 + Number(found[2]);
  else if ((found = /^(\d+(?:\.\d+)?)h(?:(\d+)m?)?$/.exec(raw)) !== null) minutes = Math.round(Number(found[1]) * 60 + Number(found[2] ?? 0));
  else if ((found = /^(\d+)m?$/.exec(raw)) !== null) minutes = Number(found[1]);
  else return null;

  return minutes >= MIN_MINUTES && minutes <= DAY_MINUTES && minutes % STEP === 0 ? minutes : null;
}

/**
 * `agenda.js:531-535` — the twin of `Carbon::parse($chip['due'])->format('d/m')`,
 * a string slice rather than a `Date` (the same discipline
 * `MineCalendarChip.tsx`'s own `ymdToDm()` documents).
 */
export function dayMonth(iso: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ''));

  return match === null ? '' : `${match[3]}/${match[2]}`;
}

/**
 * `agenda.js:1406-1409`. A pixel threshold, expressed in minutes against
 * whichever hour height is current — Tier A's substitute for reading
 * `--agenda-hour` off the cascade, which it structurally cannot do.
 *
 * ⚠️ `textScale`, ADDED FOR "TEXT SIZE" (adversarial review) — `BRIEF_PX` is
 * a THRESHOLD FOR TEXT, not a layout constant: it says how tall a block has
 * to be before its facts row has room to draw, and that row is words, which
 * grow with the reader's chosen size while `hourHeightPx` (a CSS pixel
 * height, never remified) does not. Left at `1`, a block goes on being
 * judged against the DEFAULT size's threshold once the words in it no
 * longer fit at "Large"/"Larger". This file is Tier A and reads no DOM, so
 * the ratio comes in as a plain number — see `useRootTextScale.ts` (web) for
 * where it is measured.
 */
export function briefMinutes(hourHeightPx: number, textScale: number = 1): number {
  return ((BRIEF_PX * textScale) / hourHeightPx) * 60;
}

/** `agenda.js:1410-1412` — `headMinutes`' own twin, `HEAD_PX` in place of `BRIEF_PX`. Same `textScale`, same reason. */
export function headMinutes(hourHeightPx: number, textScale: number = 1): number {
  return ((HEAD_PX * textScale) / hourHeightPx) * 60;
}

/**
 * `.is-brief` — `agenda.js:1657`'s own `minutes < briefMinutes(hour)`, a
 * STRICT less-than (a block exactly at the threshold is not brief). Hides a
 * block's facts row; see the fixture table for measured examples at
 * `--agenda-hour: 96px`.
 */
export function isBrief(minutes: number, hourHeightPx: number, textScale: number = 1): boolean {
  return minutes < briefMinutes(hourHeightPx, textScale);
}

/** `.is-snug` — `agenda.js:1670`'s own `minutes < headMinutes(hour)`, same strict comparison, a different threshold. */
export function isSnug(minutes: number, hourHeightPx: number, textScale: number = 1): boolean {
  return minutes < headMinutes(hourHeightPx, textScale);
}

/**
 * The three-property top formula every placement on the clock shares
 * (`app.css:2174-2175` etc.: `top: calc((var(--start) - var(--window-start))
 * * var(--agenda-hour) / 60)`), as a plain pixel number — there is no custom
 * property and no `calc()` in React Native.
 */
export function blockTop(start: number, windowStart: number, hourHeightPx: number, rows?: readonly number[]): number {
  if (rows === undefined) return ((start - windowStart) * hourHeightPx) / 60;
  // Past midnight (a block crossing it): an hour a full hour tall past the last row, as `minutesAt()` reads it back.
  if (start >= DAY_MINUTES) return rows[24] + ((start - DAY_MINUTES) * hourHeightPx) / 60;
  const hour = Math.min(23, Math.max(0, Math.floor(start / 60)));
  return rows[hour] + ((start - hour * 60) / 60) * (rows[hour + 1] - rows[hour]);
}

/**
 * Plan §11 — each hour row's pixel height: a closed early/late row is 0, and a
 * `'quiet'` run is one strip (a third of an hour, so never mistaken for an
 * hour by `minutesAt()`) followed by zeros.
 */
export function agendaRowHeights(hours: readonly AgendaBand[], hourHeightPx: number, earlyOpen: boolean, lateOpen: boolean): number[] {
  return Array.from({ length: 24 }, (_unused, hour) => {
    const band = hours[hour] ?? 'open';
    if (band === 'early' && !earlyOpen) return 0;
    if (band === 'late' && !lateOpen) return 0;
    if (band === 'quiet') return hours[hour - 1] === 'quiet' ? 0 : Math.round(hourHeightPx / 3);
    return hourHeightPx;
  });
}

/**
 * The 25 cumulative row tops `blockTop()`/`minutesAt()` take as `rows`, or
 * `undefined` when no row is quiet — so every day without a fold keeps the
 * linear formula exactly.
 */
export function agendaRowTops(hours: readonly AgendaBand[], hourHeightPx: number, earlyOpen: boolean, lateOpen: boolean): number[] | undefined {
  if (!hours.includes('quiet')) return undefined;
  const tops = [0];
  for (const height of agendaRowHeights(hours, hourHeightPx, earlyOpen, lateOpen)) tops.push(tops[tops.length - 1] + height);
  return tops;
}

/**
 * Plan §11 — the whole hours of each free gap, rounded inward, that fold:
 * three or more, all `'open'`, none holding `now` or anything drawn. Answers
 * `[fromHour, toHour)` runs.
 */
export function quietRuns(gaps: readonly [number, number][], hours: readonly AgendaBand[], now: number | null, drawn: readonly [number, number][]): [number, number][] {
  const runs: [number, number][] = [];
  const quietable = (hour: number): boolean => (hours[hour] ?? 'open') === 'open'
    && (now === null || now < hour * 60 || now >= hour * 60 + 60)
    && !drawn.some(([start, end]) => start < hour * 60 + 60 && end > hour * 60);
  for (const [start, end] of gaps) {
    if (now !== null && start <= now && now < end) continue;
    let from = Math.ceil(start / 60);
    for (let hour = from; hour <= Math.floor(end / 60); hour++) {
      if (hour < Math.floor(end / 60) && quietable(hour)) continue;
      if (hour - from >= 3) runs.push([from, hour]);
      from = hour + 1;
    }
  }
  return runs;
}

/** A canvas's `data-row-tops` back into `rows` — `undefined` for anything but 25 finite numbers, so a missing attribute stays linear. */
export function rowTopsFrom(raw: string | null | undefined): number[] | undefined {
  const rows = raw ? raw.split(',').map(Number) : [];

  return rows.length === 25 && rows.every(Number.isFinite) ? rows : undefined;
}

/**
 * `hours` with every run marked `'quiet'` unless it overlaps an `opened` hour
 * range — a range, not a start, so a fold the reader opened stays open when a
 * drop, a resize or a refresh trims or splits it (plan §11).
 */
export function quietHours(hours: readonly AgendaBand[], runs: readonly [number, number][], opened: readonly [number, number][]): AgendaBand[] {
  const out = Array.from({ length: 24 }, (_unused, hour) => hours[hour] ?? 'open');
  for (const [from, to] of runs) if (!opened.some(([start, end]) => start < to && end > from)) for (let hour = from; hour < to; hour++) out[hour] = 'quiet';
  return out;
}

/** Plan §11 — the fold's start minute when `offsetY` lands on a closed strip (a row under half an hour tall), else `null`. */
export function stripAt(offsetY: number, hourHeightPx: number, rows: readonly number[] | undefined): number | null {
  if (rows === undefined) return null;
  for (let hour = 0; hour < 24; hour++) {
    const height = rows[hour + 1] - rows[hour];
    if (height > 0 && height * 2 < hourHeightPx && offsetY >= rows[hour] && offsetY < rows[hour + 1]) return hour * 60;
  }
  return null;
}

/** The formula's other half — `height: calc(var(--minutes) * var(--agenda-hour) / 60)`, as a pixel number. */
export function blockHeight(minutes: number, hourHeightPx: number): number {
  return (minutes * hourHeightPx) / 60;
}

/**
 * `agenda-block.blade.php:38,53-56`'s own percentage arithmetic —
 * `$width = 100 / max(1, $lanes)`, `--left: round($width * $lane, 4)`,
 * `--width: round($width, 4)` — restated as plain 0-100 numbers a `View`'s
 * `style` can turn into `${n}%` strings directly. Never
 * `calc(var(--lane)/var(--lanes))`: dividing by a custom property is a CSS
 * Values-4 feature this codebase avoids on purpose, and React Native has no
 * custom properties to divide regardless.
 */
export function lanePercent(lane: number, lanes: number): LanePercent {
  const width = 100 / Math.max(1, lanes);
  const round4 = (value: number): number => Math.round(value * 10000) / 10000;

  return { left: round4(width * lane), width: round4(width) };
}

/** `DayAgenda::DEFAULT_FIRST_HOUR`/`DEFAULT_LAST_HOUR` when the reader has not chosen a window. */
const FIRST_HOUR = 8;
const LAST_HOUR = 19;

/** One thing on a day: timed when it carries a `time`, all-day otherwise. */
export interface AgendaItem<T> { item: T; time: string | null; minutes: number | null; title: string }
export interface AgendaTimed<T> { item: T; start: number; minutes: number; lane: number; lanes: number }
export interface AgendaColumn<T> { key: string; isToday: boolean; allDay: T[]; timed: AgendaTimed<T>[]; count: number }

/** `DayAgenda::bandOf()`. */
export function bandOf(hour: number, first = FIRST_HOUR, end = LAST_HOUR + 1): AgendaBand {
  return hour < first ? 'early' : hour >= end ? 'late' : 'open';
}

/** `DayAgenda::inBand()` — how many timed things touch a band's hours. */
export function inBand(timed: { start: number; minutes: number }[], band: AgendaBand, first = FIRST_HOUR, end = LAST_HOUR + 1): number {
  return timed.filter(({ start, minutes }) => {
    for (let hour = Math.floor(start / 60); hour <= Math.min(Math.floor(Math.max(0, start + minutes - 1) / 60), 23); hour += 1) if (bandOf(hour, first, end) === band) return true;
    return false;
  }).length;
}

/**
 * `MultiDayAgenda::forDays()` over `DayAgenda::forDay()` — one column a day,
 * each timed thing laned (`layout()`, `DayAgenda::lanes()`'s
 * mirror), the folds open where they hide work or the reader's own hour.
 */
export function buildAgenda<T>(days: string[], itemsOn: (day: string) => AgendaItem<T>[], today: string, nowMinutes: number, hours?: { start: number; end: number }) {
  const first = hours && Number.isInteger(hours.start) && hours.start >= 0 && hours.start < 24 ? hours.start : FIRST_HOUR;
  const end = hours && Number.isInteger(hours.end) && hours.end > first && hours.end <= 24 ? hours.end : LAST_HOUR + 1;
  const earlyMinutes = first * 60;
  const lateMinutes = end * 60;
  let earlyOpen = false;
  let lateOpen = false;
  let earlyCount = 0;
  let lateCount = 0;
  const columns: AgendaColumn<T>[] = days.map((key) => {
    const items = itemsOn(key);
    const allDay: T[] = [];
    const clock: { item: T; start: number; minutes: number; title: string }[] = [];
    for (const one of items) {
      const start = minutesOf(one.time);
      if (start === null) allDay.push(one.item);
      else clock.push({ item: one.item, start, minutes: clampLength(one.minutes ?? 60, start), title: one.title });
    }
    const placed = layout(clock);
    const timed = clock.map((one, index) => ({ item: one.item, start: one.start, minutes: one.minutes, lane: placed[index].lane, lanes: placed[index].lanes }));
    const now = key === today ? nowMinutes : null;
    const early = inBand(timed, 'early', first, end);
    const late = inBand(timed, 'late', first, end);
    earlyOpen ||= early > 0 || (now !== null && now < earlyMinutes);
    lateOpen ||= late > 0 || (now !== null && now >= lateMinutes);
    earlyCount += early;
    lateCount += late;
    return { key, isToday: key === today, allDay, timed, count: items.length };
  });
  return {
    columns,
    hours: Array.from({ length: 24 }, (_, hour) => bandOf(hour, first, end)),
    earlyOpen, lateOpen, earlyCount, lateCount, earlyMinutes, lateMinutes, nowMinutes,
  };
}
