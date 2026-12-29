/**
 * `agendaCalc.ts` — pinning the fourteen functions ported from
 * `stage4b-agenda-drag.md` §1 (`agenda.js`'s own pure geometry/time half)
 * plus the extras this stage's components need. `layout()`'s own scatter
 * and total-order determinism, and the brief/snug thresholds at several
 * hour heights (the fixture table measured at `--agenda-hour: 96px`), are
 * the two the batch brief calls out by name.
 *
 * ⚠️ AND IT NOW CARRIES `tests/js/tasks-agenda.test.mjs`'s OWN QUESTIONS TOO.
 * That file asked 74 questions of `resources/js/app/agenda.js`, the classic
 * script this module is the mirror of; when the script was deleted the file
 * went with it, and 35 of its questions across these fourteen functions had no
 * home here. Every one of them is below, each marked `carried from
 * tasks-agenda.test.mjs:<line>` at its old line in that file's last revision,
 * and each sitting in the `describe` of the function it asks about rather than
 * in a block of its own — a question about `planSlot` belongs beside the other
 * `planSlot` questions, not in an appendix nobody reads when they change it.
 * They are heaviest where the equivalence proof found this file thinnest:
 * `planSlot` (7), `durationLabel` (6), `clampStart` (5) and `dayMonth` (4).
 *
 * ⚠️ THREE OF THEM ASK WITH ARGUMENTS THESE SIGNATURES DO NOT ADMIT, and the
 * casts below are deliberate rather than sloppy. `nextComposeStart`,
 * `planSlot` and `durationLabel` are called from JavaScript — `agenda.js`'s
 * own callers omitted the last argument or passed `null` into it — and the
 * bodies all handle that (`minutes > 0`, `isFinite`, `Number(minutes)`).
 * Typing the parameters optional instead would tell every TypeScript caller
 * the argument is skippable, which is not what any of them should hear; a
 * widened cast at the one place that asks the question says the same thing
 * without moving the contract.
 */

import { describe, expect, it } from 'vitest';

import {
  agendaRowTops,
  quietHours,
  quietRuns,
  rowTopsFrom,
  stripAt,
  type AgendaBand,
  BRIEF_PX,
  DAY_MINUTES,
  DEFAULT_MINUTES,
  HEAD_PX,
  MIN_MINUTES,
  STEP,
  blockHeight,
  blockTop,
  briefMinutes,
  clampLength,
  clampStart,
  dayMonth,
  durationLabel,
  endClock,
  headMinutes,
  hhmm,
  isBrief,
  isSnug,
  lanePercent,
  layout,
  minutesAt,
  minutesOf,
  nextComposeStart,
  offerFace,
  planSlot,
  revealOffset,
  snap,
  type LayoutItem,
} from '../agendaCalc';

describe('constants', () => {
  it('match agenda.js verbatim', () => {
    expect(STEP).toBe(5);
    expect(MIN_MINUTES).toBe(5);
    expect(DEFAULT_MINUTES).toBe(60);
    expect(DAY_MINUTES).toBe(1440);
    expect(BRIEF_PX).toBe(40);
    expect(HEAD_PX).toBe(56);
  });
});

describe('snap() — nearest, never down', () => {
  it('rounds to the nearest multiple of the default step', () => {
    expect(snap(602)).toBe(600);
    expect(snap(603)).toBe(605);
  });

  it('takes a custom step', () => {
    expect(snap(23, 10)).toBe(20);
    expect(snap(27, 10)).toBe(30);
  });

  it('falls back to STEP when given a falsy step', () => {
    expect(snap(603, 0)).toBe(605);
  });

  // carried from tasks-agenda.test.mjs:150 — every rounding case here was off
  // the step, so nothing said what an ALREADY-aligned value does. Rounding it
  // on to the next mark would move a block that nobody dragged.
  it('leaves a value already on the step exactly where it is', () => {
    expect(snap(0)).toBe(0);
    expect(snap(570)).toBe(570);
  });
});

describe('minutesAt() — pure pixel-to-minute, unsnapped, unclamped', () => {
  it('converts an offset against the window top', () => {
    expect(minutesAt(96, 96, 480)).toBe(540);
    expect(minutesAt(0, 96, 480)).toBe(480);
    expect(minutesAt(-48, 96, 480)).toBe(450);
  });
});

describe('clampStart() — Math.max LAST', () => {
  it('clamps into [windowStart, windowEnd - minutes]', () => {
    expect(clampStart(500, 60, 480, 1200)).toBe(500);
    expect(clampStart(100, 60, 480, 1200)).toBe(480);
    expect(clampStart(1200, 60, 480, 1200)).toBe(1140);
  });

  it('defaults windowEnd to DAY_MINUTES when omitted — windowStart has no such default, matching agenda.js:238-244 exactly', () => {
    expect(clampStart(1430, 60, 0)).toBe(1380);
  });

  it('a window too short for the block still answers its own top, not something above it', () => {
    // last = windowEnd - minutes = 470 - 60 = 410, which is BELOW windowStart
    // (480) — Math.max(480, Math.min(start, 410)) still answers 480, never
    // something above the window's own top.
    expect(clampStart(0, 60, 480, 470)).toBe(480);
  });

  it('is also the head resize bound, asked with minutes=MIN_MINUTES and windowEnd=the foot', () => {
    const foot = 600;

    expect(clampStart(700, MIN_MINUTES, 480, foot)).toBe(foot - MIN_MINUTES);
    expect(clampStart(0, MIN_MINUTES, 480, foot)).toBe(480);
  });

  // carried from tasks-agenda.test.mjs:168-169 — the omitted `windowEnd` was
  // only ever asked with `windowStart` at 0 here, so nothing pinned the pair
  // acting together: above the window it clamps up, inside it passes straight
  // through.
  it('clamps up to a NONZERO windowStart with windowEnd omitted, and passes an in-window start through', () => {
    expect(clampStart(300, 60, 480)).toBe(480);
    expect(clampStart(600, 60, 480)).toBe(600);
  });

  // carried from tasks-agenda.test.mjs:229 — a head dragged above midnight.
  // Nothing here had ever handed this function a negative `start`.
  it('clamps a negative start up to windowStart', () => {
    expect(clampStart(-60, MIN_MINUTES, 0, 630)).toBe(0);
  });

  // carried from tasks-agenda.test.mjs:246 — the one place the two clamps are
  // asked TOGETHER. A block finishing at 08:02 on a grid opening at 08:00: the
  // last legal head is 07:57, above the window, so `clampStart` answers its own
  // top (480) and leaves a foot-minus-head of two minutes — under MIN_MINUTES.
  // `clampLength`'s floor is what stops that reaching a write, and that is why
  // it is applied last.
  it('answers its own top when the window begins past the last legal head — and clampLength then floors the two-minute block', () => {
    const foot = 482;
    const head = clampStart(400, MIN_MINUTES, 480, foot);

    expect(head).toBe(480);
    expect(clampLength(foot - head, 480)).toBe(MIN_MINUTES);
  });

  // carried from tasks-agenda.test.mjs:257 — stating DAY_MINUTES explicitly
  // must answer exactly what omitting it answers, or the default has drifted
  // from the constant it is written as.
  it('an explicit windowEnd of DAY_MINUTES agrees with omitting it', () => {
    expect(clampStart(1350, 60, 480, DAY_MINUTES)).toBe(1350);
    expect(clampStart(1400, 60, 480, DAY_MINUTES)).toBe(clampStart(1400, 60, 480));
  });
});

describe('clampLength() — floor applied last', () => {
  it('clamps into [MIN_MINUTES, DAY_MINUTES - start]', () => {
    expect(clampLength(90, 480)).toBe(90);
    expect(clampLength(2000, 480)).toBe(DAY_MINUTES - 480);
  });

  it('a start so late that DAY_MINUTES - start < MIN_MINUTES still returns MIN_MINUTES', () => {
    expect(clampLength(10, 1439)).toBe(MIN_MINUTES);
  });

  // carried from tasks-agenda.test.mjs:175 — a resize dragged past its own
  // head hands this a negative length. The smallest input asked here was 10.
  it('floors a negative length up to MIN_MINUTES', () => {
    expect(clampLength(-30, 540)).toBe(MIN_MINUTES);
    expect(clampLength(1, 540)).toBe(MIN_MINUTES);
  });
});

describe('nextComposeStart()', () => {
  it('walks forward by the length just drawn', () => {
    expect(nextComposeStart(480, 0, 1440, 60)).toBe(540);
  });

  it('is null when the next slot would be clamped off the grid', () => {
    expect(nextComposeStart(1400, 0, 1440, 60)).toBeNull();
  });

  it('substitutes DEFAULT_MINUTES for a non-positive length', () => {
    expect(nextComposeStart(480, 0, 1440, 0)).toBe(480 + DEFAULT_MINUTES);
  });

  // carried from tasks-agenda.test.mjs:272-273,291 — `agenda.js`'s callers
  // reached this with three arguments and with an explicit `null`; both mean
  // "nothing said", which is an hour. See this file's own header on the cast.
  it('substitutes DEFAULT_MINUTES for an omitted or null length, exactly as a three-argument call did', () => {
    const loose = nextComposeStart as unknown as (start: number, from: number, until: number, minutes?: number | null) => number | null;

    expect(loose(540, 480, 1200)).toBe(600);
    expect(loose(540, 480, 1200, null)).toBe(600);
  });

  // carried from tasks-agenda.test.mjs:299,301 — the SAME start against two
  // windows, one that admits the next hour and one that does not. Asked as a
  // pair, because the point is that the answer turns on `until` alone.
  it('the same start closes against a folded evening and walks on against an open one', () => {
    const loose = nextComposeStart as unknown as (start: number, from: number, until: number, minutes?: number | null) => number | null;

    expect(loose(1140, 480, 1200)).toBeNull();
    expect(loose(1140, 480, 1440)).toBe(1200);
  });
});

describe('planSlot() — Math.ceil, not snap()', () => {
  it('rounds UP to the next STEP, never to the nearest', () => {
    // 09:31 = 571 minutes; ceil to the next 5 is 575 (09:35), never 570 (09:30).
    expect(planSlot(571, 60)).toEqual({ start: 575, minutes: 60 });
  });

  it('shortens rather than moves when the day is nearly over', () => {
    const result = planSlot(DAY_MINUTES - 20, 60);

    expect(result).not.toBeNull();
    expect(result?.start).toBe(DAY_MINUTES - 20);
    expect(result?.minutes).toBeLessThanOrEqual(20);
  });

  it('is null only when even MIN_MINUTES cannot fit before midnight', () => {
    expect(planSlot(DAY_MINUTES - 2, 60)).toBeNull();
  });

  it('substitutes DEFAULT_MINUTES for a non-finite or too-short request', () => {
    expect(planSlot(480, 0)).toEqual({ start: 480, minutes: DEFAULT_MINUTES });
    expect(planSlot(480, NaN)).toEqual({ start: 480, minutes: DEFAULT_MINUTES });
  });

  it('clamps a negative "now" to midnight', () => {
    expect(planSlot(-30, 60)).toEqual({ start: 0, minutes: 60 });
  });

  // carried from tasks-agenda.test.mjs:437-438 — `Math.ceil` on a value
  // ALREADY on the step must answer that step, not the next one. Every
  // rounding case here was off-step, so a `+ STEP` would have passed.
  it('starts at the very minute asked when it is already on the step', () => {
    expect(planSlot(570, 60)).toEqual({ start: 570, minutes: 60 });
    expect(planSlot(0, 60)).toEqual({ start: 0, minutes: 60 });
  });

  // carried from tasks-agenda.test.mjs:446-448 — three EXACT answers
  // approaching midnight, where this file asked only for a loose upper bound.
  // A shortening that cut one minute too many would satisfy the bound.
  it('shortens to exactly what is left of the day, minute for minute', () => {
    expect(planSlot(1380, 60)).toEqual({ start: 1380, minutes: 60 });
    expect(planSlot(1381, 60)).toEqual({ start: 1385, minutes: 55 });
    expect(planSlot(1430, 60)).toEqual({ start: 1430, minutes: 10 });
    expect(planSlot(1434, 60)).toEqual({ start: 1435, minutes: 5 });
  });

  // carried from tasks-agenda.test.mjs:456-457 — the null branch turns on what
  // is LEFT, not on what was asked for: the shortest legal block is refused
  // too when only one minute remains, and `now` at or past midnight is refused
  // outright. The furthest `now` asked here was DAY_MINUTES - 2.
  it('refuses even MIN_MINUTES when the day has less than that left, and refuses midnight itself', () => {
    expect(planSlot(1439, MIN_MINUTES)).toBeNull();
    expect(planSlot(DAY_MINUTES, MIN_MINUTES)).toBeNull();
    expect(planSlot(1436, 60)).toBeNull();
  });

  // carried from tasks-agenda.test.mjs:464-465,468-469 — a length off the
  // five-minute grid is snapped, and an absent one is an hour. Nothing here
  // ever asked for an off-step length in the middle of a day with room to
  // spare, so `snap()`'s part in this answer was untested.
  it('snaps an off-step request, and reads null/undefined as DEFAULT_MINUTES', () => {
    const loose = planSlot as unknown as (now: number, minutes?: number | null) => { start: number; minutes: number } | null;

    expect(loose(540, 7)?.minutes).toBe(5);
    expect(loose(540, 43)?.minutes).toBe(45);
    expect(loose(540, null)?.minutes).toBe(DEFAULT_MINUTES);
    expect(loose(540, undefined)?.minutes).toBe(DEFAULT_MINUTES);
    expect(loose(540)?.minutes).toBe(DEFAULT_MINUTES);
    expect(loose(540, 1)?.minutes).toBeGreaterThanOrEqual(MIN_MINUTES);
  });
});

describe('hhmm() — clamps into [0, 1439] before formatting, never 24:00', () => {
  it('formats an ordinary minute', () => {
    expect(hhmm(0)).toBe('00:00');
    expect(hhmm(90)).toBe('01:30');
    expect(hhmm(1439)).toBe('23:59');
  });

  it('clamps a value at or past midnight', () => {
    expect(hhmm(1440)).toBe('23:59');
    expect(hhmm(-5)).toBe('00:00');
  });

  it('rounds a fractional minute', () => {
    expect(hhmm(90.6)).toBe('01:31');
  });

  // carried from tasks-agenda.test.mjs:51-52 — the rounding happens BEFORE the
  // clamp, so a fraction that rounds up to exactly DAY_MINUTES still comes back
  // as 23:59; and a value wildly past the end of the day is clamped, never
  // wrapped. The boundary case here was already an integer, and the fractional
  // one was nowhere near the edge.
  it('rounds before it clamps, at the edge and far past it', () => {
    expect(hhmm(1439.6)).toBe('23:59');
    expect(hhmm(5000)).toBe('23:59');
  });
});

describe('endClock() — 24:00 for midnight, a face to show and never a value to read back', () => {
  it('draws an ordinary end as hhmm', () => {
    expect(endClock(90)).toBe('01:30');
  });

  it('draws 24:00 at or past DAY_MINUTES', () => {
    expect(endClock(DAY_MINUTES)).toBe('24:00');
    expect(endClock(DAY_MINUTES + 30)).toBe('24:00');
  });

  // carried from tasks-agenda.test.mjs:64 — the minute IMMEDIATELY below the
  // cutover, which nothing here asked for. A `>` written as `>=` by mistake
  // says midnight a minute early, and every other case in this block would
  // still pass.
  it('the last minute of the day is still a clock face, not midnight', () => {
    expect(endClock(DAY_MINUTES - 1)).toBe('23:59');
    expect(endClock(0)).toBe('00:00');
  });
});

describe('offerFace()', () => {
  it('shows only the start when unstated', () => {
    expect(offerFace(840, 60, false)).toBe('14:00');
  });

  it('shows a range with an EN DASH (U+2013), not a hyphen, when stated', () => {
    const face = offerFace(840, 15, true);

    expect(face).toBe('14:00–14:15');
    expect(face).not.toContain('-');
  });

  it('the range can end at 24:00', () => {
    expect(offerFace(DAY_MINUTES - 30, 60, true)).toBe('23:30–24:00');
  });

  it('reads 12h when asked, and the 24:00 sentinel stays 24:00 — plan D9/D10', () => {
    expect(offerFace(840, 60, false, '12h')).toBe('2:00 PM');
    expect(offerFace(840, 15, true, '12h')).toBe('2:00 PM–2:15 PM');
    expect(offerFace(DAY_MINUTES - 30, 60, true, '12h')).toBe('11:30 PM–24:00');
  });
});

describe('minutesOf() — strict HH:MM, rejects 24:00', () => {
  it('parses a valid clock string', () => {
    expect(minutesOf('00:00')).toBe(0);
    expect(minutesOf('23:59')).toBe(1439);
    expect(minutesOf('09:05')).toBe(545);
  });

  it('rejects 24:00 — endClock()’s alone to emit', () => {
    expect(minutesOf('24:00')).toBeNull();
  });

  it('rejects garbage, absent and malformed values', () => {
    expect(minutesOf('not a time')).toBeNull();
    expect(minutesOf(null)).toBeNull();
    expect(minutesOf(undefined)).toBeNull();
    expect(minutesOf('9:05')).toBeNull();
  });

  // carried from tasks-agenda.test.mjs:42-44 — the same set
  // `DayAgendaTest::testAnythingThatIsNotAClockFaceIsAllDay` holds the server
  // to. The empty string is the `data-due`/`data-time` an undated tile really
  // carries; `12:60` is an out-of-range MINUTE, which this file's malformed set
  // had no case for; `09:30:00` is a valid face with garbage after it, which is
  // what pins the regex's own end anchor.
  it('rejects the empty string, an out-of-range minute and a valid prefix with a tail', () => {
    expect(minutesOf('')).toBeNull();
    expect(minutesOf('12:60')).toBeNull();
    expect(minutesOf('09:30:00')).toBeNull();
  });
});

describe('layout() — the mirror of DayAgenda::lanes()', () => {
  it('gives every non-overlapping item its own lane, lanes=1', () => {
    const items: LayoutItem[] = [
      { start: 0, minutes: 30 },
      { start: 60, minutes: 30 },
      { start: 120, minutes: 30 },
    ];

    expect(layout(items)).toEqual([
      { start: 0, minutes: 30, lane: 0, lanes: 1 },
      { start: 60, minutes: 30, lane: 0, lanes: 1 },
      { start: 120, minutes: 30, lane: 0, lanes: 1 },
    ]);
  });

  it('two overlapping 60-minute blocks each get a lane, lanes=2 — the fixture pair', () => {
    const items: LayoutItem[] = [
      { start: 600, minutes: 60, title: 'Design review' },
      { start: 630, minutes: 60, title: 'Overlaps the review' },
    ];

    expect(layout(items)).toEqual([
      { start: 600, minutes: 60, lane: 0, lanes: 2 },
      { start: 630, minutes: 60, lane: 1, lanes: 2 },
    ]);
  });

  it('a zero-length gap is not an overlap — back-to-back items share a lane', () => {
    const items: LayoutItem[] = [
      { start: 0, minutes: 60 },
      { start: 60, minutes: 60 },
    ];

    expect(layout(items)).toEqual([
      { start: 0, minutes: 60, lane: 0, lanes: 1 },
      { start: 60, minutes: 60, lane: 0, lanes: 1 },
    ]);
  });

  it('a cluster of three gets the CLUSTER-WIDE lane count, not a per-item overlap count', () => {
    // A: 0-90, B: 30-90 (overlaps A only), C: 60-90 (overlaps A and B).
    // A and B open two lanes; C needs a third even though it never overlaps
    // anything that isn't already in the same cluster.
    const items: LayoutItem[] = [
      { start: 0, minutes: 90, title: 'A' },
      { start: 30, minutes: 60, title: 'B' },
      { start: 60, minutes: 30, title: 'C' },
    ];

    const placed = layout(items);

    expect(placed[0]).toEqual({ start: 0, minutes: 90, lane: 0, lanes: 3 });
    expect(placed[1]).toEqual({ start: 30, minutes: 60, lane: 1, lanes: 3 });
    expect(placed[2]).toEqual({ start: 60, minutes: 30, lane: 2, lanes: 3 });
  });

  it('a later, independent cluster is laned separately from an earlier one', () => {
    const items: LayoutItem[] = [
      { start: 0, minutes: 60 },
      { start: 0, minutes: 60 },
      { start: 120, minutes: 30 },
    ];

    const placed = layout(items);

    expect(placed[0].lanes).toBe(2);
    expect(placed[1].lanes).toBe(2);
    expect(placed[2]).toEqual({ start: 120, minutes: 30, lane: 0, lanes: 1 });
  });

  it('SCATTERS results back to the ORIGINAL array positions, not the sorted order', () => {
    // Fed already reverse-sorted by start; the answer must still land back
    // at index 0/1/2 matching each item's OWN start/minutes, not the order
    // layout() internally visits them in.
    const items: LayoutItem[] = [
      { start: 120, minutes: 30, title: 'third' },
      { start: 60, minutes: 30, title: 'second' },
      { start: 0, minutes: 30, title: 'first' },
    ];

    const placed = layout(items);

    expect(placed[0]).toMatchObject({ start: 120, minutes: 30 });
    expect(placed[1]).toMatchObject({ start: 60, minutes: 30 });
    expect(placed[2]).toMatchObject({ start: 0, minutes: 30 });
  });

  it('is a STRICT TOTAL ORDER — start, then minutes desc, then title, then index — and therefore deterministic', () => {
    // Same start, same minutes, same (missing) title: only the original
    // index can break the tie, and it must do so consistently.
    const items: LayoutItem[] = [
      { start: 0, minutes: 60 },
      { start: 0, minutes: 60 },
      { start: 0, minutes: 60 },
    ];

    const first = layout(items);
    const second = layout(items);

    expect(first).toEqual(second);
    // The comparator's index tiebreak visits them in original order, so the
    // first-fit lane assignment is 0, 1, 2 — not scrambled.
    expect(first.map((p) => p.lane)).toEqual([0, 1, 2]);
  });

  it('a longer block starting at the same minute sorts FIRST (minutes descending)', () => {
    const items: LayoutItem[] = [
      { start: 0, minutes: 15, title: 'short' },
      { start: 0, minutes: 90, title: 'long' },
    ];

    const placed = layout(items);

    // The long one is visited first and takes lane 0; the short one, visited
    // second, cannot share (0 < 90) and opens lane 1.
    expect(placed[0]).toEqual({ start: 0, minutes: 15, lane: 1, lanes: 2 });
    expect(placed[1]).toEqual({ start: 0, minutes: 90, lane: 0, lanes: 2 });
  });

  it('same start and length: alphabetical by title breaks the tie before the index does', () => {
    const items: LayoutItem[] = [
      { start: 0, minutes: 60, title: 'Zebra' },
      { start: 0, minutes: 60, title: 'Apple' },
    ];

    const placed = layout(items);

    // 'Apple' sorts before 'Zebra', so it is visited first and lands lane 0
    // even though it is the SECOND item in the input array.
    expect(placed[0]).toEqual({ start: 0, minutes: 60, lane: 1, lanes: 2 });
    expect(placed[1]).toEqual({ start: 0, minutes: 60, lane: 0, lanes: 2 });
  });

  it('an empty input returns an empty placement', () => {
    expect(layout([])).toEqual([]);
  });

  it('first-fit reuses a freed lane rather than always opening a new one', () => {
    // A: 0-30 (lane 0), B: 0-30 (lane 1), A ends at 30; C starts at 30 and
    // should reuse lane 0 rather than opening a third lane it does not need
    // — but note 30 >= max(laneEnds) flushes the cluster first, so C starts
    // a FRESH cluster of its own (lanes=1). Use a case that stays one
    // cluster: A 0-60, B 0-30 (frees lane 1 at 30, before A's own 60), C
    // 30-60.
    const items: LayoutItem[] = [
      { start: 0, minutes: 60, title: 'A' },
      { start: 0, minutes: 30, title: 'B' },
      { start: 30, minutes: 30, title: 'C' },
    ];

    const placed = layout(items);

    expect(placed[0]).toEqual({ start: 0, minutes: 60, lane: 0, lanes: 2 });
    expect(placed[1]).toEqual({ start: 0, minutes: 30, lane: 1, lanes: 2 });
    // C starts at 30, which is >= laneEnds[1] (30, B's own end) but < laneEnds[0]
    // (60, A's own end) — not >= Math.max(laneEnds)=60, so the cluster does
    // NOT flush; C first-fits into lane 1, the one B just freed.
    expect(placed[2]).toEqual({ start: 30, minutes: 30, lane: 1, lanes: 2 });
  });
});

describe('revealOffset() — null means already adequately in view', () => {
  it('is null when the box already sits within [margin, viewport]', () => {
    expect(revealOffset({ top: 100, bottom: 200 }, 800, 80)).toBeNull();
  });

  it('offsets by the margin above the mark only — never centered', () => {
    expect(revealOffset({ top: 40, bottom: 140 }, 800, 80)).toBe(-40);
    expect(revealOffset({ top: 900, bottom: 1000 }, 800, 80)).toBe(820);
  });

  // carried from tasks-agenda.test.mjs:887 — EXACTLY at the margin is still
  // comfortable, which is `>=` and not `>`. The null case here used a top
  // strictly greater than the margin, so the comparison could have been either.
  it('a top sitting exactly on the margin is left alone', () => {
    expect(revealOffset({ top: 87, bottom: 89 }, 800, 87)).toBeNull();
  });

  // carried from tasks-agenda.test.mjs:897 — the BOTTOM edge alone overflowing.
  // The case here had both edges past the viewport, so nothing said the bottom
  // is read at all: a block whose top is on screen and whose end is not is a
  // block the reader cannot see the length of.
  it('pulls up a box whose top is comfortable but whose bottom hangs off the viewport', () => {
    expect(revealOffset({ top: 700, bottom: 900 }, 800, 87)).toBe(613);
    expect(revealOffset({ top: 1400, bottom: 1402 }, 800, 87)).toBe(1313);
  });
});

describe('durationLabel()', () => {
  const units = { hour: 'h', minute: 'm' };

  it('matches the fixture face: 15m, 30m, 1h, 2h', () => {
    expect(durationLabel(15, units)).toBe('15m');
    expect(durationLabel(30, units)).toBe('30m');
    expect(durationLabel(60, units)).toBe('1h');
    expect(durationLabel(120, units)).toBe('2h');
  });

  it('joins hours and minutes with a space when both are non-zero', () => {
    expect(durationLabel(90, units)).toBe('1h 30m');
  });

  it('is empty for zero, negative or non-finite input', () => {
    expect(durationLabel(0, units)).toBe('');
    expect(durationLabel(-15, units)).toBe('');
    expect(durationLabel(NaN, units)).toBe('');
  });

  it('never hardcodes the unit letters — a different vocabulary changes the face', () => {
    expect(durationLabel(90, { hour: ' hr', minute: ' min' })).toBe('1 hr 30 min');
  });

  // carried from tasks-agenda.test.mjs:934 — the four absences this file never
  // asked about. `NaN` alone was tested, which leaves the `isFinite` guard
  // proved against one of the two things it refuses; `Infinity` is the other.
  // `null` and `undefined` reach here from a chip with no length, and `'soon'`
  // from a wire value that is not a number at all.
  it('says nothing for null, undefined, Infinity or a non-numeric string', () => {
    const loose = durationLabel as unknown as (minutes: unknown, units: { hour: string; minute: string }) => string;

    expect(loose(null, units)).toBe('');
    expect(loose(undefined, units)).toBe('');
    expect(loose(Infinity, units)).toBe('');
    expect(loose(-Infinity, units)).toBe('');
    expect(loose('soon', units)).toBe('');
  });

  // carried from tasks-agenda.test.mjs:943-944 — the case only a drag produces:
  // the pointer hands over a float mid-frame, and 89.6 TRUNCATED reads "1h 29m"
  // beside a block drawn at ninety. Nothing here ever passed a fraction.
  it('rounds a fractional length rather than truncating it', () => {
    expect(durationLabel(89.6, units)).toBe('1h 30m');
    expect(durationLabel(89.4, units)).toBe('1h 29m');
  });

  // carried from tasks-agenda.test.mjs:928,945 — a numeric STRING is coerced
  // (`Number(minutes)`, not a bare arithmetic), and there is no upper clamp: a
  // whole day is 24h, not 23h 59m and not ''. The largest input here was 120.
  it('coerces a numeric string, and puts no ceiling on the hours', () => {
    const loose = durationLabel as unknown as (minutes: unknown, units: { hour: string; minute: string }) => string;

    expect(loose('90', units)).toBe('1h 30m');
    expect(durationLabel(DAY_MINUTES, units)).toBe('24h');
    expect(durationLabel(DAY_MINUTES + 60, units)).toBe('25h');
  });

  // carried from tasks-agenda.test.mjs:920-927 — the rest of that file's own
  // face table, which this one covered only at 15/30/60/90/120.
  it('matches the rest of the face table', () => {
    expect(durationLabel(1, units)).toBe('1m');
    expect(durationLabel(5, units)).toBe('5m');
    expect(durationLabel(45, units)).toBe('45m');
    expect(durationLabel(61, units)).toBe('1h 1m');
    expect(durationLabel(180, units)).toBe('3h');
  });
});

describe('dayMonth() — the twin of Carbon::parse($due)->format(\'d/m\')', () => {
  it('reorders a Y-m-d string without constructing a Date', () => {
    expect(dayMonth('2026-09-11')).toBe('11/09');
  });

  it('is empty for anything that does not match Y-m-d', () => {
    expect(dayMonth('not-a-date')).toBe('');
    expect(dayMonth(null)).toBe('');
    expect(dayMonth(undefined)).toBe('');
  });

  // carried from tasks-agenda.test.mjs:93 — three refusals that are all
  // date-SHAPED, which `'not-a-date'` is not. The empty string is the
  // `data-due` an undated tile really carries; `27/08/2026` is the same day
  // written the other way round, and a regex without its anchors would find a
  // match inside it; `2026-8-7` is a Y-m-d with single-digit fields, which the
  // server never writes and which must not be half-read.
  it('refuses the empty string, a D/M/Y string and an unpadded Y-M-D', () => {
    expect(dayMonth('')).toBe('');
    expect(dayMonth('27/08/2026')).toBe('');
    expect(dayMonth('2026-8-7')).toBe('');
    expect(dayMonth('tomorrow')).toBe('');
  });

  // carried from tasks-agenda.test.mjs:90 — a leading zero in the MONTH, which
  // the one valid case here (`2026-09-11`) had nowhere to lose. The slice must
  // carry the padding through rather than reassembling from numbers.
  it('keeps a leading-zero month and day through the reorder', () => {
    expect(dayMonth('2026-01-05')).toBe('05/01');
    expect(dayMonth('2026-08-27')).toBe('27/08');
  });
});

describe('briefMinutes()/headMinutes()/isBrief()/isSnug() — the fixture table at --agenda-hour: 96px', () => {
  const HOUR = 96;

  it.each([
    [15, true, true],
    [30, false, true],
    [45, false, false],
    [60, false, false],
    [120, false, false],
  ])('%i minutes at 96px/hour: brief=%s, snug=%s', (minutes, brief, snug) => {
    expect(isBrief(minutes, HOUR)).toBe(brief);
    expect(isSnug(minutes, HOUR)).toBe(snug);
  });

  it('the thresholds move with a different hour height — not a fixed minute count', () => {
    // At 60px/hour, BRIEF_PX(40) is 40 minutes and HEAD_PX(56) is 56 minutes.
    expect(briefMinutes(60)).toBe(40);
    expect(headMinutes(60)).toBe(56);
    expect(isBrief(45, 60)).toBe(false);
    expect(isBrief(30, 60)).toBe(true);
    expect(isSnug(50, 60)).toBe(true);
    expect(isSnug(60, 60)).toBe(false);
  });

  it('the comparison is strict — exactly at the threshold is not brief/snug', () => {
    const hour = 96;
    const exactBrief = briefMinutes(hour);

    expect(isBrief(exactBrief, hour)).toBe(false);
  });

  /**
   * ⚠️ ADVERSARIAL REVIEW, "LARGER" TEXT SIZE — the threshold is a THRESHOLD
   * FOR TEXT: at 125% root font-size the facts row's own words need 125% the
   * room, so the pixel height that used to fit them no longer does unless
   * the threshold scales the same way.
   */
  it('textScale widens the threshold, so a block that fit the words at 100% is judged the same at 125%', () => {
    expect(briefMinutes(60)).toBe(40);
    expect(briefMinutes(60, 1.25)).toBe(50);
    expect(headMinutes(60, 1.25)).toBe(70);
  });

  it('defaults textScale to 1, unchanged from a caller that passes nothing', () => {
    expect(briefMinutes(60, undefined)).toBe(briefMinutes(60));
    expect(isBrief(45, 60, undefined)).toBe(isBrief(45, 60));
  });
});

describe('blockTop()/blockHeight() — the three-property CSS formula as plain pixels', () => {
  it('matches the measured height table at 96px/hour', () => {
    expect(blockHeight(15, 96)).toBe(24);
    expect(blockHeight(30, 96)).toBe(48);
    expect(blockHeight(45, 96)).toBe(72);
    expect(blockHeight(60, 96)).toBe(96);
    expect(blockHeight(120, 96)).toBe(192);
  });

  it('top is zero at the window start and grows with the hour height', () => {
    expect(blockTop(480, 480, 96)).toBe(0);
    expect(blockTop(540, 480, 96)).toBe(96);
    expect(blockTop(0, 480, 96)).toBe(-768);
  });
});

describe('lanePercent() — agenda-block.blade.php:53-56 as plain 0-100 numbers', () => {
  it('a single-lane block spans the full width', () => {
    expect(lanePercent(0, 1)).toEqual({ left: 0, width: 100 });
  });

  it('the two-lane fixture: 0%/50% and 50%/50%', () => {
    expect(lanePercent(0, 2)).toEqual({ left: 0, width: 50 });
    expect(lanePercent(1, 2)).toEqual({ left: 50, width: 50 });
  });

  it('three lanes round to 4 decimal places, matching round($width, 4)', () => {
    const one = lanePercent(0, 3);
    const two = lanePercent(1, 3);
    const three = lanePercent(2, 3);

    expect(one).toEqual({ left: 0, width: 33.3333 });
    expect(two).toEqual({ left: 33.3333, width: 33.3333 });
    expect(three).toEqual({ left: 66.6667, width: 33.3333 });
  });

  it('treats lanes < 1 as 1, matching Math.max(1, lanes)', () => {
    expect(lanePercent(0, 0)).toEqual({ left: 0, width: 100 });
  });
});

describe('plan §11 — mid-day folds', () => {
  const H = 96;
  // 08:00–20:00 open, early/late folded — Plan's ordinary day.
  const day: AgendaBand[] = Array.from({ length: 24 }, (_unused, hour) => (hour < 8 ? 'early' : hour >= 20 ? 'late' : 'open'));

  it('a fold never covers now: the gap holding now stays open, any other one folds', () => {
    // Free 09:00–15:00 and 16:00–20:00.
    const gaps: [number, number][] = [[540, 900], [960, 1200]];

    expect(quietRuns(gaps, day, 600, [])).toEqual([[16, 20]]);
    expect(quietRuns(gaps, day, 1000, [])).toEqual([[9, 15]]);
    expect(quietRuns(gaps, day, null, [])).toEqual([[9, 15], [16, 20]]);
    for (const now of [540, 600, 899, 960, 1199]) {
      for (const [from, to] of quietRuns(gaps, day, now, [])) expect(now < from * 60 || now >= to * 60).toBe(true);
    }
  });

  it('folds whole hours only, three or more, rounded inward, around anything drawn', () => {
    expect(quietRuns([[550, 790]], day, null, [])).toEqual([[10, 13]]); // 09:10–13:10 → 10:00–13:00
    expect(quietRuns([[550, 770]], day, null, [])).toEqual([]);          // 09:10–12:50 → two whole hours
    expect(quietRuns([[540, 780]], day, null, [])).toEqual([[9, 13]]);
    expect(quietRuns([[540, 1200]], day, null, [[720, 750]])).toEqual([[9, 12], [13, 20]]);
    expect(quietRuns([[0, 1440]], day, null, [])).toEqual([[8, 20]]);
  });

  it('blockTop with rows equals the linear formula when no row is quiet, and skips a folded run otherwise', () => {
    // agendaRowTops() answers only when a row is quiet, so the unfolded rows are built by hand.
    expect(agendaRowTops(day, H, false, false)).toBeUndefined();

    const tops = [0];
    day.forEach((band) => tops.push(tops[tops.length - 1] + (band === 'open' ? H : 0)));
    for (let minute = 480; minute <= 1200; minute += 7) expect(blockTop(minute, 480, H, tops)).toBeCloseTo(blockTop(minute, 480, H));

    const folded = quietHours(day, [[10, 14]], []);
    const rows = agendaRowTops(folded, H, false, false)!;
    const strip = rows[11] - rows[10];
    expect(strip).toBe(32);
    expect(blockTop(570, 480, H, rows)).toBe(blockTop(570, 480, H)); // before the fold: unchanged
    expect(blockTop(870, 480, H, rows)).toBe(blockTop(870, 480, H) - (4 * H - strip)); // after: four hours up, less the strip
    expect(quietHours(day, [[10, 14]], [[10, 14]])).toEqual(day); // an opened fold draws open
  });

  it('minutesAt is blockTop\'s inverse off the fold, and the fold\'s start on its strip', () => {
    const rows = agendaRowTops(quietHours(day, [[10, 14]], []), H, false, false)!;
    for (const minute of [480, 505, 599, 840, 861, 1199]) expect(minutesAt(blockTop(minute, 480, H, rows), H, 480, rows)).toBeCloseTo(minute);
    expect(minutesAt(rows[10] + 5, H, 480, rows)).toBe(600);
    expect(minutesAt(rows[10] + 5, H + 1, 480, rows)).toBe(600); // a measured hour a pixel off still knows the strip
    expect(minutesAt(100, H, 480)).toBe(480 + (100 / H) * 60); // no rows: linear
  });

  it('an opened fold stays open when a drop trims or splits it (H3)', () => {
    // reclose.ts: 13–17 opened, then 13:00–13:30 booked — the run becomes 14–17.
    expect(quietHours(day, [[14, 17]], [[13, 17]])).toEqual(day);
    // Split by a block at 15:00: both halves overlap the opened range.
    expect(quietHours(day, [[9, 12], [16, 20]], [[9, 20]])).toEqual(day);
    // A run that never touched it still folds.
    expect(quietHours(day, [[9, 12], [14, 17]], [[14, 17]]).slice(9, 12)).toEqual(['quiet', 'quiet', 'quiet']);
  });

  it('stripAt names the fold under a strip, nothing off it', () => {
    const rows = agendaRowTops(quietHours(day, [[10, 14]], []), H, false, false)!;
    expect(stripAt(rows[10] + 1, H, rows)).toBe(600);
    expect(stripAt(rows[10] - 1, H, rows)).toBeNull();
    expect(stripAt(rows[14] + 1, H, rows)).toBeNull();
    expect(stripAt(100, H, undefined)).toBeNull();
  });

  it('a block past midnight draws past the last row, the late hours folded or not', () => {
    const rows = agendaRowTops(quietHours(day, [[10, 14]], []), H, false, false)!;
    expect(blockTop(1500, 480, H, rows)).toBe(rows[24] + H);
    expect(minutesAt(blockTop(1500, 480, H, rows), H, 480, rows)).toBe(1500);
  });

  it('reads data-row-tops back, and nothing else', () => {
    expect(rowTopsFrom(Array.from({ length: 25 }, (_unused, index) => index * 10).join(','))).toHaveLength(25);
    expect(rowTopsFrom(null)).toBeUndefined();
    expect(rowTopsFrom('1,2,3')).toBeUndefined();
  });
});
