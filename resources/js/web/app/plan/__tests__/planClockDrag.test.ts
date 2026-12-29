import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { armPlanClockDrop, disarmPlanClockDrop, PLAN_CLOCK_DROP_HOLD_MS, PLAN_CLOCK_DROP_THRESHOLD, type PlanClockDropHandlers } from '../planClockDrag';

/** A 60px-tall canvas standing for 08:00-20:00 (720 minutes over 12 hours = 60px/hour), so `1px === 1 minute` in every expectation below — `agendaDrag.test.ts`'s own convention, matched. */
function fixture(): { canvas: HTMLElement; row: HTMLElement } {
  document.body.innerHTML = '';

  const canvas = document.createElement('div');
  canvas.getBoundingClientRect = () => ({ top: 0, bottom: 720, left: 0, right: 300, width: 300, height: 720, x: 0, y: 0, toJSON: () => ({}) });
  document.body.appendChild(canvas);

  const row = document.createElement('div');
  row.setAttribute('data-plan-task', '42');
  document.body.appendChild(row);

  return { canvas, row };
}

function pointerEvent(type: string, init: Partial<PointerEventInit> & { target?: EventTarget }): PointerEvent {
  const event = new PointerEvent(type, {
    pointerId: 1,
    clientX: 0,
    clientY: 0,
    button: 0,
    bubbles: true,
    cancelable: true,
    ...init,
  });

  if (init.target !== undefined) {
    Object.defineProperty(event, 'target', { value: init.target, enumerable: true });
  }

  return event;
}

function handlers(): PlanClockDropHandlers & { dragging: Array<[number, number | null]>; drops: Array<[number, number]>; cancels: number[] } {
  const dragging: Array<[number, number | null]> = [];
  const drops: Array<[number, number]> = [];
  const cancels: number[] = [];

  return {
    dragging,
    drops,
    cancels,
    onDragging: (taskId, minutes) => dragging.push([taskId, minutes]),
    onDrop: (taskId, minutes) => drops.push([taskId, minutes]),
    onCancel: (taskId) => cancels.push(taskId),
  };
}

const WINDOW = { windowStart: 480, windowEnd: 1200, hourHeightPx: 60 };

describe('armPlanClockDrop — mouse', () => {
  let teardown: (() => void) | null = null;

  afterEach(() => {
    teardown?.();
    teardown = null;
    document.body.innerHTML = '';
  });

  it('does nothing for a press outside `[data-plan-task]`', () => {
    const { canvas } = fixture();
    const other = document.createElement('div');
    document.body.appendChild(other);

    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: other, pointerType: 'mouse', clientX: 10, clientY: 10 }));
    document.dispatchEvent(pointerEvent('pointermove', { target: other, pointerType: 'mouse', clientX: 30, clientY: 30 }));
    document.dispatchEvent(pointerEvent('pointerup', { target: other, pointerType: 'mouse', clientX: 30, clientY: 30 }));

    expect(h.dragging).toEqual([]);
    expect(h.drops).toEqual([]);
  });

  it('does not arm on a press with no movement — a plain click', () => {
    const { canvas, row } = fixture();
    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: row, pointerType: 'mouse', clientX: 10, clientY: 10 }));
    document.dispatchEvent(pointerEvent('pointerup', { target: row, pointerType: 'mouse', clientX: 10, clientY: 10 }));

    expect(h.dragging).toEqual([]);
    expect(h.drops).toEqual([]);
    expect(h.cancels).toEqual([]);
  });

  it(`arms past the ${PLAN_CLOCK_DROP_THRESHOLD}px threshold and reports the snapped minute while over the canvas`, () => {
    const { canvas, row } = fixture();
    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: row, pointerType: 'mouse', clientX: 0, clientY: 0 }));
    // Past the threshold, and landing on the canvas at clientY=122 →
    // minutesAt(122, 60, 480) = 480 + 122/60*60 = 602, snapped to 600.
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientX: 0, clientY: 122 }));

    expect(h.dragging).toEqual([[42, 600]]);
  });

  it('reports `null` once the pointer leaves the canvas mid-drag', () => {
    const { canvas, row } = fixture();
    const outside = document.createElement('div');
    document.body.appendChild(outside);

    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: row, pointerType: 'mouse', clientX: 0, clientY: 0 }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientX: 0, clientY: 60 }));
    document.dispatchEvent(pointerEvent('pointermove', { target: outside, pointerType: 'mouse', clientX: 500, clientY: 500 }));

    expect(h.dragging[h.dragging.length - 1]).toEqual([42, null]);
  });

  it('drops on the clock at the released minute, once armed and released over the canvas', () => {
    const { canvas, row } = fixture();
    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: row, pointerType: 'mouse', clientX: 0, clientY: 0 }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientX: 0, clientY: 60 }));
    document.dispatchEvent(pointerEvent('pointerup', { target: canvas, pointerType: 'mouse', clientX: 0, clientY: 60 }));

    expect(h.drops).toEqual([[42, 540]]);
    // The gesture clears its own ghost before reporting the drop.
    expect(h.dragging[h.dragging.length - 1]).toEqual([42, null]);
  });

  it('cancels (no drop) when released off the canvas after arming', () => {
    const { canvas, row } = fixture();
    const outside = document.createElement('div');
    document.body.appendChild(outside);

    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: row, pointerType: 'mouse', clientX: 0, clientY: 0 }));
    document.dispatchEvent(pointerEvent('pointermove', { target: outside, pointerType: 'mouse', clientX: 500, clientY: 500 }));
    document.dispatchEvent(pointerEvent('pointerup', { target: outside, pointerType: 'mouse', clientX: 500, clientY: 500 }));

    expect(h.drops).toEqual([]);
    expect(h.cancels).toEqual([42]);
  });

  it('clamps the reported minute to the drawn window', () => {
    const { canvas, row } = fixture();
    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: row, pointerType: 'mouse', clientX: 0, clientY: 0 }));
    // clientY=0 on the canvas → minutesAt(0,...) = windowStart = 480, already the floor.
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientX: 0, clientY: 10 }));

    const [, minutes] = h.dragging[h.dragging.length - 1];
    expect(minutes).not.toBeNull();
    expect(minutes as number).toBeGreaterThanOrEqual(WINDOW.windowStart);
    expect(minutes as number).toBeLessThan(WINDOW.windowEnd);
  });
});

describe('armPlanClockDrop — touch', () => {
  let teardown: (() => void) | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    teardown?.();
    teardown = null;
    document.body.innerHTML = '';
    vi.useRealTimers();
  });

  it('does not track a touch move before the hold timer fires — an ordinary scroll', () => {
    const { canvas, row } = fixture();
    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: row, pointerType: 'touch', clientX: 0, clientY: 0 }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'touch', clientX: 0, clientY: 60 }));

    expect(h.dragging).toEqual([]);
  });

  it(`tracks once the ${PLAN_CLOCK_DROP_HOLD_MS}ms hold has fired`, () => {
    const { canvas, row } = fixture();
    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: row, pointerType: 'touch', clientX: 0, clientY: 0 }));
    vi.advanceTimersByTime(PLAN_CLOCK_DROP_HOLD_MS);
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'touch', clientX: 0, clientY: 60 }));

    expect(h.dragging).toEqual([[42, 540]]);
  });

  it('the hold timer never fires for a press already released', () => {
    const { canvas, row } = fixture();
    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: row, pointerType: 'touch', clientX: 0, clientY: 0 }));
    document.dispatchEvent(pointerEvent('pointerup', { target: row, pointerType: 'touch', clientX: 0, clientY: 0 }));
    vi.advanceTimersByTime(PLAN_CLOCK_DROP_HOLD_MS);
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'touch', clientX: 0, clientY: 60 }));

    expect(h.dragging).toEqual([]);
  });

  // ⚠️ FALSIFIED: reverting the `stillHolding` check in `onPointerMove`'s own
  // `!held.tracking` branch (so a touch move before the hold timer fires goes
  // back to a plain `return`, as it did before this batch) turns this red —
  // `h.dragging` gains an entry once the timer fires at 300ms, because the
  // still-pending press was never abandoned. `planner.js`'s own comment,
  // matched: "a finger that wanders before the hold is served is scrolling,
  // and the press goes back to the page" — waiting out the timer regardless
  // would still arm a drag on a row the finger left to scroll past.
  it('abandons a touch hold that drifts past the slop before the timer fires — no drag starts once the timer catches up', () => {
    const { canvas, row } = fixture();
    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: row, pointerType: 'touch', clientX: 0, clientY: 0 }));
    // Past `HOLD_SLOP` (10px, the fallback used with no `window.TasksDrag`
    // loaded) well before the 300ms hold would otherwise fire.
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'touch', clientX: 0, clientY: 60 }));
    vi.advanceTimersByTime(PLAN_CLOCK_DROP_HOLD_MS);
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'touch', clientX: 0, clientY: 60 }));

    expect(h.dragging).toEqual([]);
  });

  it('does NOT abandon a touch hold that drifts within the slop — the timer still fires', () => {
    const { canvas, row } = fixture();
    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: row, pointerType: 'touch', clientX: 0, clientY: 0 }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'touch', clientX: 0, clientY: 4 }));
    vi.advanceTimersByTime(PLAN_CLOCK_DROP_HOLD_MS);
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'touch', clientX: 0, clientY: 60 }));

    expect(h.dragging).toEqual([[42, 540]]);
  });
});

describe('window.TasksDrag — edge-scroll, drift, and the touch/contextmenu refusal', () => {
  // ⚠️ `window.TasksDrag` IS STUBBED DIRECTLY, NOT THROUGH A MOCKED DYNAMIC
  // IMPORT. `dragWindow()` (this file's own helper) re-reads `window
  // .TasksDrag` fresh on every call rather than caching a reference at
  // import time, so simulating "the `web/drag/engine.ts` chunk has already
  // landed" by assigning the global directly exercises the exact same read
  // path a real completed import would, with none of
  // `vi.resetModules()`/`vi.doMock()`'s
  // own fragility against a dynamic `import()` an EARLIER test in this file
  // already triggered for real (every other describe block above arms with
  // no mock at all, which is the state this file is in by the time this one
  // runs).
  let teardown: (() => void) | null = null;
  const drag = { edgeScrolls: [] as Array<{ x: number; y: number }>, touchMoves: 0, contextMenus: 0 };

  beforeEach(() => {
    drag.edgeScrolls = [];
    drag.touchMoves = 0;
    drag.contextMenus = 0;

    (window as unknown as { TasksDrag: unknown }).TasksDrag = {
      edgeScroll: (at: { x: number; y: number }): void => {
        drag.edgeScrolls.push(at);
      },
      groundY: (): number => 0,
      stillHolding: (dx: number, dy: number): boolean => Math.abs(dx) <= 10 && Math.abs(dy) <= 10,
      refuseTouchScroll: (event: Event): void => {
        drag.touchMoves += 1;
        event.preventDefault();
      },
      refuseContextMenu: (event: Event): void => {
        drag.contextMenus += 1;
        event.preventDefault();
      },
    };
  });

  afterEach(() => {
    teardown?.();
    teardown = null;
    document.body.innerHTML = '';
    vi.useRealTimers();
    delete (window as unknown as { TasksDrag?: unknown }).TasksDrag;
  });

  /** One tracked drift frame — `startDrift()` schedules on `requestAnimationFrame`, which jsdom really runs. */
  async function drift(): Promise<void> {
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => resolve());
      });
    });
  }

  it("reaches web/drag/helpers.ts's own edgeScroll on every drift frame while a drag is tracked — a row parked at the canvas's edge keeps moving with no further pointermove", async () => {
    const { canvas, row } = fixture();
    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: row, pointerType: 'mouse', clientX: 0, clientY: 0 }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientX: 0, clientY: 60 }));
    await drift();

    expect(drag.edgeScrolls.length).toBeGreaterThan(0);
    expect(drag.edgeScrolls[0]).toEqual({ x: 0, y: 60 });
  });

  it('a still pointer reports once, not every drift frame — each report is a host render, and 60 Hz of them hung act() on a slow CI runner', async () => {
    const { canvas, row } = fixture();
    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: row, pointerType: 'mouse', clientX: 0, clientY: 0 }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientX: 0, clientY: 60 }));
    await drift();
    await drift();

    expect(drag.edgeScrolls.length).toBeGreaterThan(2);
    expect(h.dragging).toEqual([[42, 540]]);
  });

  it("refuses the page's own touch scroll and Android's context menu for the life of a tracked touch hold, and gives both back on release", () => {
    const { canvas, row } = fixture();
    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);
    vi.useFakeTimers();

    document.dispatchEvent(pointerEvent('pointerdown', { target: row, pointerType: 'touch', clientX: 0, clientY: 0 }));
    vi.advanceTimersByTime(PLAN_CLOCK_DROP_HOLD_MS);

    const panning = new Event('touchmove', { bubbles: true, cancelable: true });
    document.dispatchEvent(panning);
    expect(drag.touchMoves).toBe(1);
    expect(panning.defaultPrevented).toBe(true);

    const menu = new Event('contextmenu', { bubbles: true, cancelable: true });
    document.dispatchEvent(menu);
    expect(drag.contextMenus).toBe(1);

    document.dispatchEvent(pointerEvent('pointerup', { target: canvas, pointerType: 'touch', clientX: 0, clientY: 0 }));

    const afterwards = new Event('touchmove', { bubbles: true, cancelable: true });
    document.dispatchEvent(afterwards);
    expect(drag.touchMoves).toBe(1);
  });
});

describe('armPlanClockDrop / disarmPlanClockDrop', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('a second arm call on the same canvas is a no-op — returns the same teardown', () => {
    const { canvas } = fixture();
    const h = handlers();

    const first = armPlanClockDrop(canvas, () => WINDOW, h);
    const second = armPlanClockDrop(canvas, () => WINDOW, handlers());

    expect(second).toBe(first);

    first();
  });

  it('disarm stops the engine from reporting further gestures', () => {
    const { canvas, row } = fixture();
    const h = handlers();
    armPlanClockDrop(canvas, () => WINDOW, h);
    disarmPlanClockDrop(canvas);

    document.dispatchEvent(pointerEvent('pointerdown', { target: row, pointerType: 'mouse', clientX: 0, clientY: 0 }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientX: 0, clientY: 60 }));

    expect(h.dragging).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Part 2 — a task chip already drawn ON the clock is a SECOND drag source
// for this same engine, alongside the backlog row above. See `planClockDrag
// .ts`'s own top docblock, "PART 2" addendum.
// ─────────────────────────────────────────────────────────────────────────
describe('armPlanClockDrop — Part 2, a due-time task chip on the canvas as a drag source', () => {
  let teardown: (() => void) | null = null;

  /** A task chip INSIDE `canvas`, carrying the same identity `MineCalendarChip.tsx` stamps on every task-kind chip — `data-mine-cal-chip`, `data-task-id` and `data-can-edit="1"` (`PlannerController::dayChips()` ships `can_edit: true`; a read-only chip is refused, as `agendaDrag.ts` refused it). */
  function taskChip(canvas: HTMLElement, taskId: number, extra: Record<string, string> = {}): HTMLElement {
    const chip = document.createElement('div');
    chip.setAttribute('data-mine-cal-chip', '');
    chip.setAttribute('data-task-id', String(taskId));
    chip.setAttribute('data-can-edit', '1');
    for (const [name, value] of Object.entries(extra)) {
      chip.setAttribute(name, value);
    }
    canvas.appendChild(chip);

    return chip;
  }

  afterEach(() => {
    teardown?.();
    teardown = null;
    document.body.innerHTML = '';
  });

  it('arms on a due-time task chip inside the canvas, reporting that chip’s own `data-task-id`', () => {
    const { canvas } = fixture();
    const chip = taskChip(canvas, 55);
    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: chip, pointerType: 'mouse', clientX: 0, clientY: 0 }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientX: 0, clientY: 60 }));

    expect(h.dragging).toEqual([[55, 540]]);
  });

  it('drops through to `onDrop` with the chip’s own task id at the released minute', () => {
    const { canvas } = fixture();
    const chip = taskChip(canvas, 55);
    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: chip, pointerType: 'mouse', clientX: 0, clientY: 0 }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientX: 0, clientY: 60 }));
    document.dispatchEvent(pointerEvent('pointerup', { target: canvas, pointerType: 'mouse', clientX: 0, clientY: 60 }));

    expect(h.drops).toEqual([[55, 540]]);
  });

  // ⚠️ FALSIFIED: dropping the `!canvas.contains(chip)` clause out of
  // `dragSourceTaskId()` turns this red — `h.dragging` gains `[[55, 540]]`,
  // because a chip anywhere in the document (not only this canvas) would
  // then arm. `PlanClockAllDayBand`'s own chips are exactly this case: a
  // SIBLING of the canvas, never a descendant.
  it('does NOT arm on a task chip that sits OUTSIDE this canvas (e.g. the all-day band)', () => {
    const { canvas } = fixture();
    const chip = document.createElement('div');
    chip.setAttribute('data-mine-cal-chip', '');
    chip.setAttribute('data-task-id', '55');
    // Deliberately a SIBLING of canvas, not appended to it.
    document.body.appendChild(chip);

    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: chip, pointerType: 'mouse', clientX: 0, clientY: 0 }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientX: 0, clientY: 60 }));

    expect(h.dragging).toEqual([]);
  });

  // ⚠️ FALSIFIED, TWO LAYERS DEEP. `dragSourceTaskId()` guards this twice —
  // `chip.hasAttribute('data-task-id')` in the early return, AND the final
  // `positiveIntAttribute(chip, 'data-task-id')` read, which already answers
  // `null` for a block chip on its own (no such attribute to parse). Dropping
  // ONLY the early check leaves this test green (the final read still
  // saves it) — dropping BOTH, by making the final read fall back to
  // `data-block-id` when `data-task-id` is absent (a plausible real
  // mistake — "grab whatever identity the chip has"), turns it red:
  // `h.dragging` gains `[[900, 540]]`. Confirmed both ways by hand.
  it('does NOT arm on a time-block chip (no `data-task-id`)', () => {
    const { canvas } = fixture();
    const chip = document.createElement('div');
    chip.setAttribute('data-mine-cal-chip', '');
    chip.setAttribute('data-block-id', '900');
    canvas.appendChild(chip);

    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: chip, pointerType: 'mouse', clientX: 0, clientY: 0 }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientX: 0, clientY: 60 }));

    expect(h.dragging).toEqual([]);
  });

  // ⚠️ THE SAME ATTRIBUTE-FALLBACK MUTATION ABOVE DOES NOT TURN THIS ONE RED
  // — checked by hand, not assumed. `data-event-id` is a STRING (`'evt-1'`),
  // and `positiveIntAttribute()`'s own `Number(...)` parse answers `NaN` for
  // it regardless of which attribute is read, so this case is protected by
  // the numeric parse itself, one layer deeper than the block-chip case
  // above. What this test actually pins is structural: `MineCalendarChip
  // .tsx`'s own identity block never stamps `data-task-id` on an event chip
  // (`isGoogle`/`isOther` branches, never `isTask`) — confirmed by reading
  // that file, not just by this fixture agreeing with itself.
  it('does NOT arm on a Google/`ics` event chip (no `data-task-id`)', () => {
    const { canvas } = fixture();
    const chip = document.createElement('div');
    chip.setAttribute('data-mine-cal-chip', '');
    chip.setAttribute('data-event-id', 'evt-1');
    canvas.appendChild(chip);

    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: chip, pointerType: 'mouse', clientX: 0, clientY: 0 }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientX: 0, clientY: 60 }));

    expect(h.dragging).toEqual([]);
  });

  // ⚠️ FALSIFIED: removing the `data-agenda-drag-disabled` check from
  // `dragSourceTaskId()` turns this red — `h.dragging` gains `[[55, 540]]`.
  it('does NOT arm on a task chip explicitly marked `data-agenda-drag-disabled`', () => {
    const { canvas } = fixture();
    const chip = taskChip(canvas, 55, { 'data-agenda-drag-disabled': '' });
    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: chip, pointerType: 'mouse', clientX: 0, clientY: 0 }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientX: 0, clientY: 60 }));

    expect(h.dragging).toEqual([]);
  });

  it('does NOT arm on a read-only chip (`data-can-edit` not "1") — `agendaDrag.ts` never moved one either', () => {
    const { canvas } = fixture();
    const chip = taskChip(canvas, 55, { 'data-can-edit': '0' });
    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: chip, pointerType: 'mouse', clientX: 0, clientY: 0 }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientX: 0, clientY: 60 }));

    expect(h.dragging).toEqual([]);
  });

  it('a plain click on the chip (no movement) does not arm — the drawer press still works untouched', () => {
    const { canvas } = fixture();
    const chip = taskChip(canvas, 55);
    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: chip, pointerType: 'mouse', clientX: 10, clientY: 10 }));
    document.dispatchEvent(pointerEvent('pointerup', { target: chip, pointerType: 'mouse', clientX: 10, clientY: 10 }));

    expect(h.dragging).toEqual([]);
    expect(h.drops).toEqual([]);
  });
});

describe('plan §11c — which write a drop means', () => {
  let teardown: (() => void) | null = null;

  afterEach(() => {
    teardown?.();
    teardown = null;
    document.body.innerHTML = '';
  });

  function booking(): PlanClockDropHandlers & { books: boolean[]; dropped: boolean[] } {
    const books: boolean[] = [];
    const dropped: boolean[] = [];

    return {
      books,
      dropped,
      onDragging: (_taskId, minutes, book) => {
        if (minutes !== null) books.push(book);
      },
      onDrop: (_taskId, _minutes, _at, book) => dropped.push(book),
      onCancel: () => undefined,
    };
  }

  it('a backlog row books; ⌥ on the drop moves instead', () => {
    const { canvas, row } = fixture();
    const h = booking();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: row, pointerType: 'mouse' }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientY: 60 }));
    document.dispatchEvent(pointerEvent('pointerup', { target: canvas, pointerType: 'mouse', clientY: 60 }));
    document.dispatchEvent(pointerEvent('pointerdown', { target: row, pointerType: 'mouse' }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientY: 60 }));
    document.dispatchEvent(pointerEvent('pointerup', { target: canvas, pointerType: 'mouse', clientY: 60, altKey: true }));

    expect(h.dropped).toEqual([true, false]);
  });

  it('⌥ pressed and let go with the pointer still re-reports at once', () => {
    const { canvas, row } = fixture();
    const h = booking();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: row, pointerType: 'mouse' }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientY: 60 }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', altKey: true }));
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt', altKey: false }));

    expect(h.books).toEqual([true, false, true]);
  });

  it('a due-time chip moves by default and books with ⌥; a read-only chip does not arm at all', () => {
    const { canvas } = fixture();
    const chip = document.createElement('div');
    chip.setAttribute('data-mine-cal-chip', '');
    chip.setAttribute('data-task-id', '55');
    chip.setAttribute('data-can-edit', '1');
    canvas.appendChild(chip);
    const h = booking();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);

    document.dispatchEvent(pointerEvent('pointerdown', { target: chip, pointerType: 'mouse' }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientY: 60 }));
    document.dispatchEvent(pointerEvent('pointerup', { target: canvas, pointerType: 'mouse', clientY: 60 }));
    document.dispatchEvent(pointerEvent('pointerdown', { target: chip, pointerType: 'mouse' }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientY: 60 }));
    document.dispatchEvent(pointerEvent('pointerup', { target: canvas, pointerType: 'mouse', clientY: 60, altKey: true }));
    expect(h.dropped).toEqual([false, true]);

    teardown();
    chip.setAttribute('data-can-edit', '0');
    const quiet = booking();
    teardown = armPlanClockDrop(canvas, () => WINDOW, quiet);
    document.dispatchEvent(pointerEvent('pointerdown', { target: chip, pointerType: 'mouse' }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientY: 60 }));
    document.dispatchEvent(pointerEvent('pointerup', { target: canvas, pointerType: 'mouse', clientY: 60 }));
    expect(quiet.dropped).toEqual([]);
  });
});

describe('plan §11c review — a drag can always be abandoned', () => {
  let teardown: (() => void) | null = null;

  afterEach(() => {
    teardown?.();
    teardown = null;
    document.body.innerHTML = '';
  });

  function tracked(): { h: ReturnType<typeof handlers>; canvas: HTMLElement } {
    const { canvas, row } = fixture();
    const h = handlers();
    teardown = armPlanClockDrop(canvas, () => WINDOW, h);
    document.dispatchEvent(pointerEvent('pointerdown', { target: row, pointerType: 'mouse' }));
    document.dispatchEvent(pointerEvent('pointermove', { target: canvas, pointerType: 'mouse', clientY: 60 }));

    return { h, canvas };
  }

  it('M2: a teardown mid-drag tells the host (onCancel), so its ghost and `tasks-dragging` go', () => {
    const { h } = tracked();
    teardown?.();
    teardown = null;

    expect(h.cancels).toEqual([42]);
    expect(h.dragging.at(-1)).toEqual([42, null]);
  });

  it('M3: Escape cancels in place — no drop, even when the pointer is then let go over the clock', () => {
    const { h, canvas } = tracked();
    const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
    document.dispatchEvent(escape);
    document.dispatchEvent(pointerEvent('pointerup', { target: canvas, pointerType: 'mouse', clientY: 60 }));

    expect(escape.defaultPrevented).toBe(true);
    expect(h.cancels).toEqual([42]);
    expect(h.drops).toEqual([]);
  });

  it('M3: the window losing focus cancels too', () => {
    const { h } = tracked();
    window.dispatchEvent(new Event('blur'));

    expect(h.cancels).toEqual([42]);
    expect(h.drops).toEqual([]);
  });

  it('L6: Alt during a tracked drag keeps its default (menu bar focus, a WM window-move) from the OS', () => {
    tracked();
    const alt = new KeyboardEvent('keydown', { key: 'Alt', altKey: true, cancelable: true, bubbles: true });
    document.dispatchEvent(alt);

    expect(alt.defaultPrevented).toBe(true);
  });
});
