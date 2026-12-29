/**
 * `MineTimelineArrows` — the dependency-arrow overlay, drawn without `<svg>`
 * (refused by `TierAStaysPortableTest`). Pins: `timelineArrowSegments()`
 * reproduces `gantt-deps.js#path()`'s forward (3-segment) and backward
 * (5-segment) shapes exactly, an arrow with a missing endpoint is skipped
 * rather than guessed at, violated always wins colour/weight over the
 * critical-path toggle, and the overlay's own root is click-through.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import {
  MineTimelineArrows,
  timelineArrowHeadBox,
  timelineArrowSegments,
  type MineTimelineArrowsProps,
  type TimelineArrowBox,
} from '../../../components/app/mine/MineTimelineArrows';
import type { GanttArrow } from '../../../components/app/mine/ganttLinks';

function box(overrides: Partial<TimelineArrowBox> = {}): TimelineArrowBox {
  return { left: 0, right: 100, top: 0, height: 18, ...overrides };
}

function defaultProps(overrides: Partial<MineTimelineArrowsProps> = {}): MineTimelineArrowsProps {
  return {
    arrows: [],
    criticalLinks: new Set(),
    criticalPathOn: false,
    boxes: {},
    width: 900,
    height: 300,
    testID: 'arrows',
    ...overrides,
  };
}

function draw(overrides: Partial<MineTimelineArrowsProps> = {}) {
  return render(<MineTimelineArrows {...defaultProps(overrides)} />);
}

describe('timelineArrowSegments — gantt-deps.js#path(), ported to rectangles instead of an SVG `d`', () => {
  it('forward: leaves the right, turns once, arrives at the left — 3 segments', () => {
    const from = box({ left: 0, right: 100, top: 0, height: 18 });
    const to = box({ left: 150, right: 200, top: 60, height: 18 });

    const segments = timelineArrowSegments(from, to, 1.5);

    expect(segments).toHaveLength(3);
    // Leaves the blocker's own right edge, vertically centred (top 0, height 18 → y 9).
    expect(segments[0]).toEqual({ left: 100, top: 8.25, width: 46, height: 1.5 });
    // Arrives flush with the dependant's own left edge (150), centred on its row (y 69).
    expect(segments[2]).toEqual({ left: 146, top: 68.25, width: 4, height: 1.5 });
  });

  it('backward: the dependant starts before the blocker ends — drops below the row, tracks back, rises — 5 segments', () => {
    const from = box({ left: 0, right: 100, top: 0, height: 18 });
    const to = box({ left: 105, right: 150, top: 0, height: 18 });

    const segments = timelineArrowSegments(from, to, 1.5);

    expect(segments).toHaveLength(5);
    // First leg leaves the blocker by exactly ELBOW (10px).
    expect(segments[0]).toEqual({ left: 100, top: 8.25, width: 10, height: 1.5 });
    // Last leg arrives flush with the dependant's own left edge (105).
    expect(segments[4]).toEqual({ left: 95, top: 8.25, width: 10, height: 1.5 });
  });

  it('the forward/backward boundary is exactly ELBOW + CORNER (14px) of clearance', () => {
    const from = box({ left: 0, right: 100, top: 0, height: 18 });

    // Exactly 14px clear: still forward (>= boundary).
    expect(timelineArrowSegments(from, box({ left: 114, right: 160, top: 0, height: 18 }), 1.5)).toHaveLength(3);
    // 13px clear: backward.
    expect(timelineArrowSegments(from, box({ left: 113, right: 160, top: 0, height: 18 }), 1.5)).toHaveLength(5);
  });
});

describe('timelineArrowHeadBox — a 6×8 right-pointing triangle, tip at the target\'s own left edge', () => {
  it('centres on the target\'s row', () => {
    expect(timelineArrowHeadBox(box({ left: 150, top: 60, height: 18 }))).toEqual({ left: 144, top: 65 });
  });
});

describe('which arrows draw', () => {
  it('skips an arrow with either endpoint missing a box — "a live refresh swapped the rows under us"', () => {
    draw({ arrows: [{ from: 1, to: 2, violated: false }], boxes: { 1: box() } });
    expect(screen.queryByTestId('arrows-1:2')).toBeNull();
  });

  it('draws one group per arrow that has both ends, keyed "from:to"', () => {
    const arrows: GanttArrow[] = [{ from: 1, to: 2, violated: false }];

    draw({ arrows, boxes: { 1: box({ right: 50 }), 2: box({ left: 200, top: 60 }) } });
    expect(screen.getByTestId('arrows-1:2')).toBeTruthy();
  });
});

describe('colour and weight — violated always outranks the critical-path toggle', () => {
  const boxes = { 1: box({ right: 50 }), 2: box({ left: 200, top: 60 }) };

  it('a plain, unviolated, non-critical arrow reads muted at .55 opacity', () => {
    draw({ arrows: [{ from: 1, to: 2, violated: false }], boxes, criticalPathOn: false });

    const group = screen.getByTestId('arrows-1:2');
    const segment = group.querySelector('[style]');

    expect(segment?.getAttribute('style') ?? '').toContain('opacity: 0.55');
  });

  it('a violated arrow reads brick-ink at full opacity, whatever the toggle says', () => {
    draw({ arrows: [{ from: 1, to: 2, violated: true }], boxes, criticalPathOn: true });

    const group = screen.getByTestId('arrows-1:2');

    expect(group.getAttribute('data-violated')).toBe('1');
    expect(group.querySelector('[style]')?.getAttribute('style') ?? '').toContain('opacity: 1');
  });

  it('criticalPathOn dims an unviolated, non-critical arrow to .15', () => {
    draw({ arrows: [{ from: 1, to: 2, violated: false }], boxes, criticalPathOn: true, criticalLinks: new Set() });

    const group = screen.getByTestId('arrows-1:2');

    expect(group.getAttribute('data-critical')).toBe('0');
    expect(group.querySelector('[style]')?.getAttribute('style') ?? '').toContain('opacity: 0.15');
  });

  it('criticalPathOn lights a critical, unviolated arrow to full opacity', () => {
    draw({ arrows: [{ from: 1, to: 2, violated: false }], boxes, criticalPathOn: true, criticalLinks: new Set(['1:2']) });

    const group = screen.getByTestId('arrows-1:2');

    expect(group.getAttribute('data-critical')).toBe('1');
    expect(group.querySelector('[style]')?.getAttribute('style') ?? '').toContain('opacity: 1');
  });
});

describe('the overlay is click-through — pointerEvents: none via the style object, not a JSX prop', () => {
  it('sets pointer-events: none on the root', () => {
    draw({});
    expect(screen.getByTestId('arrows').getAttribute('style') ?? '').toContain('pointer-events: none');
  });

  it('sizes the root to the caller\'s width/height, matching MineTimelineGrid\'s inner container', () => {
    draw({ width: 900, height: 330 });
    const el = screen.getByTestId('arrows');

    expect(el.style.width).toBe('900px');
    expect(el.style.height).toBe('330px');
  });
});

describe('the overlay itself — it must never swallow a press meant for a bar', () => {
  // ⚠️ §6.6's OWN ITEM 6, ANSWERED RATHER THAN LEFT OPEN. `pointerEvents` is
  // used as a STYLE KEY here because `packages/ui`'s `View` declares no such
  // prop; nothing in Tier A had ever used it, so the batch that wrote this
  // file could only reason about react-native-web's forwarding and said it
  // "wants a real browser". It reaches the document as a plain INLINE
  // declaration — `style="… pointer-events: none; …"` — which is not a
  // browser-specific route at all, and `getComputedStyle` agrees. Asserted on
  // both, because an inline property jsdom did not understand would still
  // appear in `style` and compute to empty.
  it('renders pointer-events: none, so the web of lines is click-through', () => {
    draw();

    const overlay = screen.getByTestId('arrows');

    expect(overlay.style.pointerEvents).toBe('none');
    expect(window.getComputedStyle(overlay).pointerEvents).toBe('none');
  });

  it('carries data-mine-timeline-arrows — `[data-gantt-arrows]`\'s twin, and the handle a stylesheet would need', () => {
    draw();

    expect(screen.getByTestId('arrows').matches('[data-mine-timeline-arrows]')).toBe(true);
  });
});
