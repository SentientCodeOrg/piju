/**
 * The dependency-arrow overlay — the Tier A twin of `gantt-deps.js` (251L)
 * and the `<svg data-gantt-arrows>` it fills (`timeline.blade.php:602-612`,
 * `gantt.css:466-528`).
 *
 * ⚠️ NO `<svg>`, AND THERE IS NO ESCAPE HATCH. `TierAStaysPortableTest::
 * test_no_tier_a_file_renders_an_html_element()` hard-refuses `svg` by name
 * (`tests/Feature/TierAStaysPortableTest.php:149`), and the same test's
 * `test_no_tier_a_file_imports_outside_the_allowed_set()` admits only `react`,
 * `@piju/ui` and `@piju/core` — `react-native-web` ships no SVG primitive of
 * its own to re-export, and nothing under `packages/ui` wraps one. So this
 * file draws every arrow as `View` rectangles: each straight leg of
 * `gantt-deps.js`'s own orthogonal path (`H`/`V` SVG commands only, never a
 * curve — `path()` there, ported as `timelineArrowSegments()` below) becomes
 * one thin, absolutely-positioned box, and the polygon arrowhead becomes a
 * right-pointing CSS border-triangle (three plain border widths, transparent
 * on two sides — a technique that needs nothing this package refuses, unlike
 * `transform: rotate(...)`; see `MineTimelineBar.tsx`'s own top docblock for
 * why that route was refused elsewhere in this batch).
 *
 * ⚠️ NO `getBoundingClientRect()` EITHER, AND THIS IS WHERE THE PORT IMPROVES
 * ON THE VANILLA MODULE RATHER THAN MERELY MATCHING IT. `gantt-deps.js`'s own
 * docblock explains it measures the DOM because Blade's bars are placed by
 * real CSS Grid and nothing server-side knows their pixels. This file has no
 * CSS Grid either (`MineTimelineBar.tsx`'s own top docblock, point 1) — every
 * bar's pixel box is already ANALYTIC, built by `MineTimelineGrid.tsx` from
 * the same `timelineBarLeftPx()`/`timelineBarWidthPx()`/`timelineBarTopPx()`
 * this file's sibling exports, the exact numbers each bar renders itself at.
 * So `boxes` below is a plain lookup, never a measurement, and this component
 * has no DOM access at all — consistent with Tier A, not a workaround of it.
 *
 * ⚠️ WHICH ARROWS EXIST IS NOT THIS FILE'S DECISION. `arrows`/`criticalLinks`
 * are `ganttLinks.ts#plan()`/`criticalPath.ts#criticalOf()`'s own answers,
 * computed once by the caller and passed down whole — this file only lays out
 * and colours what it is handed, the same split `gantt-deps.js:24-27` states
 * ("THE SERVER DECIDES WHICH ARROWS EXIST, this file decides where they go").
 */

import React from 'react';
import { StyleSheet, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { MAX_ARROWS, type GanttArrow } from './ganttLinks';

/** How far an arrow reaches past a bar before it turns — `gantt-deps.js:35`. */
const ELBOW = 10;

/** The shortest leg worth drawing — `gantt-deps.js:38`. */
const CORNER = 4;

/** One bar's pixel box, in the chart's own scrollable coordinate space — never the viewport's. Built by `MineTimelineGrid.tsx`, not measured here. */
export interface TimelineArrowBox {
  left: number;
  right: number;
  top: number;
  height: number;
}

interface ArrowSegment {
  left: number;
  top: number;
  width: number;
  height: number;
}

function hSeg(x1: number, x2: number, y: number, strokeWidth: number): ArrowSegment {
  return { left: Math.min(x1, x2), top: y - strokeWidth / 2, width: Math.abs(x2 - x1), height: strokeWidth };
}

function vSeg(x: number, y1: number, y2: number, strokeWidth: number): ArrowSegment {
  return { left: x - strokeWidth / 2, top: Math.min(y1, y2), width: strokeWidth, height: Math.abs(y2 - y1) };
}

/**
 * The path from one bar's end to another bar's start, as a list of straight
 * rectangles rather than an SVG `d` string — `gantt-deps.js:67-100`'s own
 * `path()`, ported whole (same constants, same two shapes, same comments
 * abbreviated below; see that file for the full reasoning).
 *
 * ⚠️ ORTHOGONAL, LEAVES THE RIGHT, ARRIVES AT THE LEFT — a dependency is
 * "this finishes, then that begins".
 *
 *  - **Forward.** Out to the right, turn to the target's row, in. 3 segments.
 *  - **Backward.** The dependant starts before the blocker ends (the
 *    violated case, and also the merely tight one) — out, down past the row,
 *    back, up into the target. 5 segments.
 */
export function timelineArrowSegments(from: TimelineArrowBox, to: TimelineArrowBox, strokeWidth: number): ArrowSegment[] {
  const startX = from.right;
  const startY = Math.round(from.top + from.height / 2);
  const endX = to.left;
  const endY = Math.round(to.top + to.height / 2);

  if (endX - startX >= ELBOW + CORNER) {
    const turn = endX - CORNER < startX + ELBOW ? startX + ELBOW : endX - CORNER;

    return [hSeg(startX, turn, startY, strokeWidth), vSeg(turn, startY, endY, strokeWidth), hSeg(turn, endX, endY, strokeWidth)];
  }

  const below = Math.max(startY, endY) + Math.round(Math.max(from.height, to.height) / 2) + CORNER;

  return [
    hSeg(startX, startX + ELBOW, startY, strokeWidth),
    vSeg(startX + ELBOW, startY, below, strokeWidth),
    hSeg(startX + ELBOW, endX - ELBOW, below, strokeWidth),
    vSeg(endX - ELBOW, below, endY, strokeWidth),
    hSeg(endX - ELBOW, endX, endY, strokeWidth),
  ];
}

/** The arrowhead's own top-left, as a 6×8 right-pointing triangle whose tip lands at the target's own left edge, vertically centred — `gantt-deps.js:114-116`'s own `head()`. */
export function timelineArrowHeadBox(to: TimelineArrowBox): { left: number; top: number } {
  const y = Math.round(to.top + to.height / 2);

  return { left: to.left - 6, top: y - 4 };
}

export interface MineTimelineArrowsProps {
  /** `GanttLinks::plan()`/`ganttLinks.ts#plan()`'s own `arrows` — already capped at `MAX_ARROWS`; imported here only so the invariant is checked, never to recompute it. */
  arrows: readonly GanttArrow[];
  /** `CriticalPath::of()`/`criticalPath.ts#criticalOf()`'s own `links`, keyed `"blocker:blocked"`. */
  criticalLinks: ReadonlySet<string>;
  /** Whether `gantt-critical.js`'s toggle is on — see `MineTimelineBar.tsx`'s own note: the marks are always computed, this only decides whether they are shown. */
  criticalPathOn: boolean;
  /** Every drawn bar's pixel box, keyed by task id. An arrow with either end missing is skipped — `gantt-deps.js:206-211`'s own "a live refresh swapped the rows under us. Skipped rather than guessed at." */
  boxes: Readonly<Record<number, TimelineArrowBox>>;
  /** The scrollable chart's own full size — matches `MineTimelineGrid.tsx`'s inner container exactly, so this overlay spans header-to-last-row and edge-to-edge. */
  width: number;
  height: number;
  testID?: string;
}

export function MineTimelineArrows(props: MineTimelineArrowsProps): React.ReactElement {
  const tokens = useTokens();
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  const styles = StyleSheet.create({
    root: {
      position: 'absolute',
      top: 0,
      left: 0,
      // ⚠️ A STYLE KEY, NOT A JSX PROP — `View` (`packages/ui/primitives.tsx`)
      // declares no `pointerEvents` prop of its own; it forwards
      // `style={flatten(style)}` straight to react-native-web's own `View`,
      // which reads `pointerEvents` FROM the style object (RNW moved off the
      // standalone prop some versions ago). Not in `REFUSED`/`REFUSED_VALUES`
      // (`packages/ui/style.ts`), so `assertStyle` passes it through. No
      // existing Tier A file uses this key today (grepped `resources/js/ui`
      // and `packages/ui`, zero hits) — worth a real-browser check once this
      // is wired into a page, since it cannot be rendered here to confirm the
      // click-through visually. Matches `.tasks-gantt-arrows { pointer-events:
      // none; }` (`gantt.css:466-475`) — "a web of lines over the bars that
      // swallowed a click would break the one gesture this chart has".
      pointerEvents: 'none',
    },
    // ⚠️ EVERY ARROW'S OWN GROUP MUST BE POSITIONED TOO, EXPLICITLY AT THE
    // OVERLAY'S OWN ORIGIN — not left to default flow. `segment`/`head`
    // below are `position: 'absolute'` with coordinates computed relative to
    // THIS component's root (`styles.root`, `top:0, left:0`); without this,
    // a per-arrow wrapper sitting in normal flex flow (RN's own default
    // `position: 'relative'`) would still establish a positioning context,
    // but not reliably at the root's own (0,0) — a zero-sized flow item's
    // placement is an implementation detail, not a coordinate this file gets
    // to assume.
    arrowGroup: {
      position: 'absolute',
      top: 0,
      left: 0,
    },
    segment: {
      position: 'absolute',
    },
    head: {
      position: 'absolute',
      width: 0,
      height: 0,
      borderTopWidth: 4,
      borderBottomWidth: 4,
      borderLeftWidth: 6,
      borderTopColor: 'transparent',
      borderBottomColor: 'transparent',
    },
  });

  // Past MAX_ARROWS the array should already be capped by `plan()` itself —
  // this is defence in depth, not a second decision about what to draw.
  const drawable = props.arrows.length > MAX_ARROWS ? props.arrows.slice(0, MAX_ARROWS) : props.arrows;

  return (
    <View
      aria-hidden
      // `[data-gantt-arrows]`'s twin (`timeline.blade.php:611`). Not one of
      // `timelineDrag.ts`'s eight selectors — nothing binds a gesture to the
      // overlay — but it is the handle a stylesheet needs if the
      // `pointerEvents` style key below ever turns out not to reach the
      // document on some browser: `[data-mine-timeline-arrows] {
      // pointer-events: none; }` is a one-line twin of `gantt.css:466-475`,
      // and without a marker there would be nothing to hang it on. The style
      // key is the primary route and this file's own test asserts it resolves.
      dataSet={{ mineTimelineArrows: '' }}
      style={[styles.root, { width: props.width, height: props.height }]}
      testID={props.testID}
    >
      {drawable.map((arrow) => {
        const from = props.boxes[arrow.from];
        const to = props.boxes[arrow.to];

        if (from === undefined || to === undefined) {
          return null;
        }

        const critical = props.criticalLinks.has(`${arrow.from}:${arrow.to}`);

        // `gantt.css:355-357,613-616,648-670` — violated always wins colour
        // and weight, whatever the critical-path toggle says ("this is
        // impossible outranks this is tight"); the toggle then only changes
        // an UNVIOLATED link's own weight and how dim the rest of the chart
        // gets.
        const color = arrow.violated ? tokens['brick-ink'] : props.criticalPathOn && critical ? tokens.ink : tokens.muted;
        const opacity = arrow.violated ? 1 : props.criticalPathOn ? (critical ? 1 : 0.15) : 0.55;
        const strokeWidth = arrow.violated || (props.criticalPathOn && critical) ? 2 : 1.5;

        const segments = timelineArrowSegments(from, to, strokeWidth);
        const headBox = timelineArrowHeadBox(to);
        const key = `${arrow.from}:${arrow.to}`;

        return (
          <View
            key={key}
            aria-hidden
            style={styles.arrowGroup}
            dataSet={{ ganttArrow: key, violated: arrow.violated ? '1' : '0', critical: critical ? '1' : '0' }}
            testID={part(key)}
          >
            {segments.map((segment, index) => (
              // ⚠️ SPREAD, NOT THE `style={[...]}` ARRAY FORM — `segment`'s
              // shape (`ArrowSegment`, plain numeric fields with no index
              // signature) does not unify cleanly with `StyleProp`'s own
              // recursive array type when mixed into one array literal
              // alongside `Style`-typed objects; merging into one plain
              // object first is exactly what `flatten()` would produce
              // anyway, stated instead of inferred.
              <View key={index} style={{ ...styles.segment, ...segment, backgroundColor: color, opacity }} />
            ))}
            <View style={{ ...styles.head, ...headBox, borderLeftColor: color, opacity }} />
          </View>
        );
      })}
    </View>
  );
}
