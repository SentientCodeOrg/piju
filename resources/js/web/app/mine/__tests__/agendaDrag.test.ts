/**
 * `/mine`'s agenda hour-grid engine — the pure geometry ported from
 * `agenda.js` §1, and the five (six, counting the bare-chip resize this
 * file's own report names) pointer gestures `agendaDrag.ts` binds directly.
 *
 * ⚠️ `web/drag/engine.ts` IS MOCKED, AND THE MOCK IS THE ONLY THING THAT INSTALLS
 * `window.TasksDrag` — deliberately, and it is what makes this file able to
 * see drag review #1 at all. `beforeEach` DELETES `window.TasksDrag` (a fresh
 * landing on `/mine?cal=day` has none) and `afterEach` calls
 * `vi.resetModules()` so the factory runs again for the next test. So every
 * assertion below about an edge scroll, a scroll compensation, a refused
 * touch-scroll or a haptic is an assertion that the engine's OWN import
 * happened: without it those seven utilities are absent and every read of
 * them is a `?.` that silently answers nothing.
 *
 * ⚠️ AND EVERY GESTURE TEST MUST `await arm(...)`. Nothing is bound until
 * that import lands, so an event dispatched on the same tick as
 * `armMineAgendaDrag()` reaches no listener at all — which is itself one of
 * the tests below.
 *
 * ⚠️ jsdom HAS NO `elementFromPoint`, NO `setPointerCapture`/
 * `hasPointerCapture`/`releasePointerCapture`, AND NO REAL LAYOUT — the same
 * gaps `spanDrag.test.tsx` documents and stubs around. `document
 * .elementFromPoint` is reassigned per test to whatever the scenario means
 * the pointer to be over; `container`'s three pointer-capture methods are
 * polyfilled as no-ops in `fixture()`; `getBoundingClientRect()` is stubbed
 * on the one gridline `hourHeightOf()` reads so every test runs at a fixed,
 * easy-to-check `60px === 1 hour` (so `1px === 1 minute` in every
 * expectation below).
 *
 * ⚠️ THE CHIPS ARE `<button>`s WHERE RNW RENDERS ONE. `MineCalendarChip.tsx`
 * returns a `Pressable` — a real `<button>` — for every task chip and for a
 * time block that names a task, and a plain `<View>` (a `<div>`) for a bare
 * block. Blade renders `<span role="button">` for the same chip. That one
 * difference is drag review #3, and a fixture built only of `<div>`s cannot
 * see it, so `bareChip` and `linkedChip` below are real `<button>`s.
 *
 * ⚠️ WHAT THIS FILE CANNOT PROVE, NAMED RATHER THAN LEFT IMPLICIT: real
 * pointer capture retargeting a click to the capturing container (the
 * swallow tests dispatch at `container` the way a real browser would, but
 * jsdom does not do the retargeting itself), the edge-scroll drift loop
 * against an ACTUAL scroll container (`groundY()`/`edgeScroll()` are
 * exercised as the mocked functions they are, never against a real pane),
 * touch haptics reaching real hardware, and the `data-mine-agenda-dragging`
 * hit-test lift's own CSS half. All four need a real browser or a device.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import React from 'react';

vi.mock('../../../seams', () => ({ flash: vi.fn(), markTaskPending: vi.fn() }));

/**
 * What `web/drag/engine.ts` publishes, and a record of what the engine actually reached
 * for. `INTERACTIVE` is a GETTER so that "the engine read web/drag/helpers.ts's own list
 * rather than its local fallback" is an observable fact and not an inference.
 */
interface DragHarness {
  loads: number;
  groundY: number;
  groundX: number;
  edgeScrolls: Array<{ x: number; y: number }>;
  touchMoves: number;
  contextMenus: number;
  buzzes: number;
  interactiveReads: number;
}

const drag: DragHarness = { loads: 0, groundY: 0, groundX: 0, edgeScrolls: [], touchMoves: 0, contextMenus: 0, buzzes: 0, interactiveReads: 0 };

import { flash, markTaskPending } from '../../../seams';
import {
  armMineAgendaDrag,
  disarmMineAgendaDrag,
  mineAgendaDragArmed,
  MINE_AGENDA_BAND_SELECTOR,
  MINE_AGENDA_BLOCK_SELECTOR,
  MINE_AGENDA_CANVAS_SELECTOR,
  MINE_AGENDA_CHIP_SELECTOR,
  MINE_AGENDA_GRIP_SELECTOR,
  MINE_AGENDA_MOVE_THRESHOLD,
  MINE_AGENDA_UNDATED_SELECTOR,
  mineAgendaClampLength,
  mineAgendaClampStart,
  mineAgendaHhmm,
  mineAgendaMayMove,
  mineAgendaMinutesAt,
  mineAgendaSnap,
  refusesCrossDaySpan,
  type MineAgendaDragHandlers,
} from '../agendaDrag';
import { MineArrangePanel, type MineArrangePanelProps } from '../../../../ui/app/mine/MineArrangePanel';
import type { MineCalendarChipProps } from '../../../../ui/app/mine/MineCalendarChip';

/** `web/drag/engine.ts:1502-1558`'s own object, in miniature — installed ONLY from the module factory above. */
function installTasksDrag(): void {
  (window as unknown as { TasksDrag: unknown }).TasksDrag = {
    edgeScroll: (at: { x: number; y: number }): void => {
      drag.edgeScrolls.push(at);
    },
    groundY: (): number => drag.groundY,
    groundX: (): number => drag.groundX,
    needsHold: (pointerType: string): boolean => pointerType !== 'mouse',
    stillHolding: (dx: number, dy: number): boolean => Math.abs(dx) <= 10 && Math.abs(dy) <= 10,
    buzz: (): void => {
      drag.buzzes += 1;
    },
    refuseTouchScroll: (event: Event): void => {
      drag.touchMoves += 1;
      event.preventDefault();
    },
    refuseContextMenu: (event: Event): void => {
      drag.contextMenus += 1;
      event.preventDefault();
    },
    get INTERACTIVE(): string {
      drag.interactiveReads += 1;

      return 'input, select, textarea, button, a, label, option';
    },
    HOLD_MS: 300,
  };
}

function tasksDragNow(): unknown {
  return (window as unknown as { TasksDrag?: unknown }).TasksDrag;
}

function answering(status: number, body: unknown): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

function bodyOf(fetching: ReturnType<typeof vi.fn>, index = 0): unknown {
  const [, init] = fetching.mock.calls[index] as [string, RequestInit];

  return JSON.parse(String(init.body));
}

function pointerEvent(
  type: string,
  init: { clientX?: number; clientY?: number; pointerId?: number; button?: number; pointerType?: string } = {}
): PointerEvent {
  return new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, pointerId: 1, ...init });
}

function clickEvent(): MouseEvent {
  return new MouseEvent('click', { bubbles: true, cancelable: true });
}

function handlers(overrides: Partial<MineAgendaDragHandlers> = {}): MineAgendaDragHandlers {
  return {
    onBlockMoving: vi.fn(),
    onBlockMoved: vi.fn(),
    onBlockMoveQueued: vi.fn(),
    onBlockMoveRefused: vi.fn(),
    onBlockResizing: vi.fn(),
    onBlockResized: vi.fn(),
    onBlockResizeQueued: vi.fn(),
    onBlockResizeRefused: vi.fn(),
    onChipMoving: vi.fn(),
    onChipScheduled: vi.fn(),
    onChipScheduleQueued: vi.fn(),
    onChipScheduleRefused: vi.fn(),
    onChipResizing: vi.fn(),
    onChipResized: vi.fn(),
    onChipResizeQueued: vi.fn(),
    onChipResizeRefused: vi.fn(),
    ...overrides,
  };
}

/**
 * Arm, and wait for the engine's own `web/drag/engine.ts` import to land.
 *
 * ⚠️ NOT CEREMONY. `armMineAgendaDrag()` binds nothing until that import has
 * resolved (drag review #1), so a gesture dispatched on the same tick as the
 * call reaches no listener at all — asserted directly in the first describe
 * block below.
 */
async function arm(container: HTMLElement, on: MineAgendaDragHandlers): Promise<() => void> {
  const teardown = armMineAgendaDrag(container, on);

  await vi.waitFor(() => {
    expect(mineAgendaDragArmed(container)).toBe(true);
  });

  return teardown;
}

/** One tracked drift frame — `startDrift()` schedules on `requestAnimationFrame`, which jsdom really runs. */
async function drift(): Promise<void> {
  await new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        resolve();
      });
    });
  });
}

/**
 * One container: a pile, a band cell for `2026-09-11`, and two day canvases
 * (`2026-09-11`, `2026-09-12`), each carrying the `data-window-start`/
 * `data-window-end` pair `AgendaHost.tsx:478-488` stamps on every canvas —
 * the whole day here, folded in the tests that are about folds.
 *
 * `canvas1` carries one block (`data-block-id="501"`, 10:00-11:00, a plain
 * `<div>` chip because a bare time block renders as a `View`) with both
 * grips; one bare-timed task wrapper (`data-task-id="20"`, 08:00-08:30) whose
 * chip is a real `<button>` with a foot grip beside it — the sixth gesture
 * this file's report names, and drag review #3's own shape; and one block
 * that names a task (`data-block-id="502"`, 13:00-14:00), whose chip is also
 * a `<button>`. The pile carries one undated task (`data-task-id="9"`); the
 * band carries one all-day task (`data-task-id="30"`) and one multi-day bar
 * (`data-task-id="40"`, 09-10 → 09-12) the clock may not take.
 *
 * `hourHeightOf()` reads `--agenda-hour` first (jsdom never resolves a
 * custom property, so this always falls through), then a
 * `[data-mine-agenda-hour][data-band="open"]` gridline's measured height —
 * stubbed here to exactly 60px, so 1px === 1 minute in every calculation.
 */
function fixture(): {
  container: HTMLElement;
  pile: HTMLElement;
  band: HTMLElement;
  canvas1: HTMLElement;
  canvas2: HTMLElement;
  block: HTMLElement;
  gripTop: HTMLElement;
  gripBottom: HTMLElement;
  blockChip: HTMLElement;
  bareBlock: HTMLElement;
  bareGrip: HTMLElement;
  bareChip: HTMLElement;
  linkedBlock: HTMLElement;
  linkedChip: HTMLElement;
  pileChip: HTMLElement;
  bandChip: HTMLElement;
  spanChip: HTMLElement;
} {
  const container = document.createElement('div');

  (container as unknown as { setPointerCapture: () => void }).setPointerCapture = () => undefined;
  (container as unknown as { hasPointerCapture: () => boolean }).hasPointerCapture = () => true;
  (container as unknown as { releasePointerCapture: () => void }).releasePointerCapture = () => undefined;

  const gridline = document.createElement('div');

  gridline.setAttribute('data-mine-agenda-hour', '9');
  gridline.setAttribute('data-band', 'open');
  gridline.getBoundingClientRect = () => ({ height: 60 }) as DOMRect;
  container.appendChild(gridline);

  const pile = document.createElement('div');

  pile.setAttribute('data-mine-cal-undated', '');
  container.appendChild(pile);

  const band = document.createElement('div');

  band.setAttribute('data-mine-agenda-band', '2026-09-11');
  container.appendChild(band);

  const canvas1 = document.createElement('div');

  canvas1.setAttribute('data-mine-agenda-canvas', '2026-09-11');
  canvas1.setAttribute('data-window-start', '0');
  canvas1.setAttribute('data-window-end', '1440');
  canvas1.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
  container.appendChild(canvas1);

  const canvas2 = document.createElement('div');

  canvas2.setAttribute('data-mine-agenda-canvas', '2026-09-12');
  canvas2.setAttribute('data-window-start', '0');
  canvas2.setAttribute('data-window-end', '1440');
  canvas2.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
  container.appendChild(canvas2);

  const block = document.createElement('div');

  block.setAttribute('data-mine-agenda-block', '');
  block.setAttribute('data-start', '600'); // 10:00
  block.setAttribute('data-minutes', '60');
  canvas1.appendChild(block);

  const gripTop = document.createElement('div');

  gripTop.setAttribute('data-mine-agenda-grip', 'top');
  block.appendChild(gripTop);

  const gripBottom = document.createElement('div');

  gripBottom.setAttribute('data-mine-agenda-grip', 'bottom');
  block.appendChild(gripBottom);

  const blockChip = document.createElement('div');

  blockChip.setAttribute('data-mine-cal-chip', '');
  blockChip.setAttribute('data-block-id', '501');
  blockChip.setAttribute('data-due', '2026-09-11');
  block.appendChild(blockChip);

  const bareBlock = document.createElement('div');

  bareBlock.setAttribute('data-mine-agenda-block', '');
  bareBlock.setAttribute('data-start', '480'); // 08:00
  bareBlock.setAttribute('data-minutes', '30');
  canvas1.appendChild(bareBlock);

  const bareGrip = document.createElement('div');

  bareGrip.setAttribute('data-mine-agenda-grip', 'bottom');
  bareBlock.appendChild(bareGrip);

  // ⚠️ A REAL `<button>` — `MineCalendarChip.tsx:861`'s `Pressable`. See this
  // file's own top docblock.
  const bareChip = document.createElement('button');

  bareChip.setAttribute('data-mine-cal-chip', '');
  bareChip.setAttribute('data-task-id', '20');
  bareChip.setAttribute('data-can-edit', '1');
  bareChip.setAttribute('data-due', '2026-09-11');
  bareBlock.appendChild(bareChip);

  const linkedBlock = document.createElement('div');

  linkedBlock.setAttribute('data-mine-agenda-block', '');
  linkedBlock.setAttribute('data-start', '780'); // 13:00
  linkedBlock.setAttribute('data-minutes', '60');
  canvas1.appendChild(linkedBlock);

  // A time block that names a task is `interactive` too, so it is a button.
  const linkedChip = document.createElement('button');

  linkedChip.setAttribute('data-mine-cal-chip', '');
  linkedChip.setAttribute('data-block-id', '502');
  linkedChip.setAttribute('data-due', '2026-09-11');
  linkedBlock.appendChild(linkedChip);

  const pileChip = document.createElement('button');

  pileChip.setAttribute('data-mine-cal-chip', '');
  pileChip.setAttribute('data-task-id', '9');
  pileChip.setAttribute('data-can-edit', '1');
  pile.appendChild(pileChip);

  const bandChip = document.createElement('button');

  bandChip.setAttribute('data-mine-cal-chip', '');
  bandChip.setAttribute('data-task-id', '30');
  bandChip.setAttribute('data-can-edit', '1');
  bandChip.setAttribute('data-due', '2026-09-11');
  band.appendChild(bandChip);

  const spanChip = document.createElement('button');

  spanChip.setAttribute('data-mine-cal-chip', '');
  spanChip.setAttribute('data-task-id', '40');
  spanChip.setAttribute('data-can-edit', '1');
  spanChip.setAttribute('data-start', '2026-09-10');
  spanChip.setAttribute('data-due', '2026-09-12');
  band.appendChild(spanChip);

  document.body.appendChild(container);
  armedContainers.push(container);

  return {
    container,
    pile,
    band,
    canvas1,
    canvas2,
    block,
    gripTop,
    gripBottom,
    blockChip,
    bareBlock,
    bareGrip,
    bareChip,
    linkedBlock,
    linkedChip,
    pileChip,
    bandChip,
    spanChip,
  };
}

/**
 * Every container `fixture()` has handed out this test — disarmed in
 * `afterEach()` below, unconditionally.
 *
 * ⚠️ NECESSARY, NOT JUST TIDY. `armMineAgendaDrag()` binds its
 * `pointerup`/`pointercancel` release net on `document` ONCE, permanently,
 * for the life of the engine — mirroring `agenda.js`'s own single,
 * always-on `finish` binding (this file's own top docblock on why, versus
 * `spanDrag.ts`'s dynamically added/removed net). `document` is ONE shared
 * object across every test in this file; a test whose own gesture is never
 * released (the "stale drag" test, deliberately) would otherwise leave a
 * live closure on `document` that answers a LATER, unrelated test's own
 * `pointerup` — which is exactly what a real host's unmount effect calling
 * this engine's own returned teardown (or `disarmMineAgendaDrag()`) prevents
 * in production.
 */
const armedContainers: HTMLElement[] = [];

beforeEach(() => {
  // A fresh landing on the agenda has no `TasksDrag` at all: the ONLY thing
  // that may put one there is the engine's own `web/drag/engine.ts` import.
  delete (window as unknown as { TasksDrag?: unknown }).TasksDrag;
  drag.loads = 0;
  drag.groundY = 0;
  drag.groundX = 0;
  drag.edgeScrolls = [];
  drag.touchMoves = 0;
  drag.contextMenus = 0;
  drag.buzzes = 0;
  drag.interactiveReads = 0;

  // ⚠️ `resetModules()` + `doMock()`, NOT A HOISTED `vi.mock()`. A hoisted
  // factory runs ONCE for the whole file — the module is cached from the
  // first test's own import — and every test after it would then find a
  // `window.TasksDrag` that this engine did not fetch, which is precisely
  // the accident (drag review #1's own non-determinism) these tests exist to
  // rule out. Re-registering per test makes "the engine imported web/drag/engine.ts"
  // an observable fact in EVERY one of them.
  vi.resetModules();
  vi.doMock('../../../drag/engine', () => {
    drag.loads += 1;
    installTasksDrag();

    return {};
  });
});

afterEach(() => {
  // First, always — a test that fails while fake timers are installed would
  // otherwise hang every test after it inside `vi.waitFor()`.
  vi.useRealTimers();
  armedContainers.forEach(disarmMineAgendaDrag);
  armedContainers.length = 0;
  document.body.innerHTML = '';
  document.body.className = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.doUnmock('../../../drag/engine');
});

describe('pure geometry — agenda.js §1, ported', () => {
  it('mineAgendaSnap rounds to the NEAREST multiple of step, never down', () => {
    expect(mineAgendaSnap(62)).toBe(60);
    expect(mineAgendaSnap(63)).toBe(65);
    expect(mineAgendaSnap(600, 10)).toBe(600);
    // A malformed/disabled grid step means the agenda's normal five-minute
    // grid, exactly like `agendaCalc.snap()` — never NaN geometry.
    expect(mineAgendaSnap(62, 0)).toBe(60);
  });

  it('mineAgendaMinutesAt is a pure pixel-to-minute conversion relative to the window top', () => {
    expect(mineAgendaMinutesAt(300, 60, 0)).toBe(300);
    expect(mineAgendaMinutesAt(60, 60, 480)).toBe(540);
  });

  it('mineAgendaClampStart takes the window start LAST, so a too-short window answers its own top', () => {
    expect(mineAgendaClampStart(700, 60, 0, 1440)).toBe(700);
    expect(mineAgendaClampStart(1400, 60, 0, 1440)).toBe(1380);
    expect(mineAgendaClampStart(-50, 60, 0, 1440)).toBe(0);
    // A window too short for the block still answers its own top.
    expect(mineAgendaClampStart(100, 120, 50, 100)).toBe(50);
  });

  it('mineAgendaClampLength floors MIN_MINUTES applied last, past midnight included', () => {
    expect(mineAgendaClampLength(30, 600)).toBe(30);
    expect(mineAgendaClampLength(2, 600)).toBe(5);
    expect(mineAgendaClampLength(60, 1439)).toBe(5);
  });

  it('mineAgendaHhmm clamps into [0, 1439] before formatting and never emits 24:00', () => {
    expect(mineAgendaHhmm(630)).toBe('10:30');
    expect(mineAgendaHhmm(540)).toBe('09:00');
    expect(mineAgendaHhmm(1440)).toBe('23:59');
    expect(mineAgendaHhmm(-5)).toBe('00:00');
  });
});

describe('mineAgendaMayMove — a block has no can_edit and is still draggable', () => {
  it('a block chip is always movable, with no data-can-edit attribute at all', () => {
    const { blockChip } = fixture();

    expect(blockChip.getAttribute('data-can-edit')).toBeNull();
    expect(mineAgendaMayMove(blockChip)).toBe(true);
  });

  it('a task chip needs data-can-edit="1", with no page-wide fallback', () => {
    const { bareChip } = fixture();

    expect(mineAgendaMayMove(bareChip)).toBe(true);
    bareChip.setAttribute('data-can-edit', '0');
    expect(mineAgendaMayMove(bareChip)).toBe(false);
    bareChip.removeAttribute('data-can-edit');
    expect(mineAgendaMayMove(bareChip)).toBe(false);
  });
});

describe('refusesCrossDaySpan', () => {
  it('is false for a chip with no start date at all', () => {
    const chip = document.createElement('div');

    chip.setAttribute('data-due', '2026-09-12');
    expect(refusesCrossDaySpan(chip, '2026-09-10')).toBe(false);
  });

  it('is true only when the chip genuinely spans days AND the surface is not the due day', () => {
    const chip = document.createElement('div');

    chip.setAttribute('data-start', '2026-09-10');
    chip.setAttribute('data-due', '2026-09-12');
    expect(refusesCrossDaySpan(chip, '2026-09-11')).toBe(true);
    expect(refusesCrossDaySpan(chip, '2026-09-12')).toBe(false);
  });

  it('a single-day chip (start === due) never refuses', () => {
    const chip = document.createElement('div');

    chip.setAttribute('data-start', '2026-09-11');
    chip.setAttribute('data-due', '2026-09-11');
    expect(refusesCrossDaySpan(chip, '2026-09-11')).toBe(false);
    expect(refusesCrossDaySpan(chip, '2026-09-12')).toBe(false);
  });
});

describe('the vocabulary — selectors match the fixture', () => {
  it('matches every marker this file reads', () => {
    const { container, canvas1, block, gripTop, gripBottom, band, pile, blockChip } = fixture();

    expect(container.querySelectorAll(MINE_AGENDA_CANVAS_SELECTOR).length).toBe(2);
    expect(container.querySelector(MINE_AGENDA_BLOCK_SELECTOR)).toBe(block);
    expect(container.querySelectorAll(MINE_AGENDA_GRIP_SELECTOR).length).toBe(3);
    expect(gripTop.matches(MINE_AGENDA_GRIP_SELECTOR)).toBe(true);
    expect(gripBottom.matches(MINE_AGENDA_GRIP_SELECTOR)).toBe(true);
    expect(band.matches(MINE_AGENDA_BAND_SELECTOR)).toBe(true);
    expect(pile.matches(MINE_AGENDA_UNDATED_SELECTOR)).toBe(true);
    expect(blockChip.matches(MINE_AGENDA_CHIP_SELECTOR)).toBe(true);
    expect(canvas1.closest(MINE_AGENDA_CANVAS_SELECTOR)).toBe(canvas1);
  });

  it('never spells vanilla\'s own [data-agenda-canvas] — the one rule keeping agenda.js off every press', () => {
    const { container } = fixture();

    // ⚠️ `agenda.js:850-856` arms its own `.tasks-shell` listeners when
    // `[data-agenda-canvas]` exists AND `window.TasksDrag` does. Now that
    // this engine loads `web/drag/engine.ts` itself, the second condition is always
    // true on a React `/mine`, so this rule carries the whole weight.
    expect(MINE_AGENDA_CANVAS_SELECTOR).toBe('[data-mine-agenda-canvas]');
    expect(container.querySelectorAll('[data-agenda-canvas]').length).toBe(0);
  });
});

describe('web/drag/engine.ts is loaded before anything is bound — drag review #1, seams review #5', () => {
  it('binds nothing until the import lands, and window.TasksDrag is there when it does', async () => {
    const { container, canvas1, blockChip } = fixture();
    const onBlockMoving = vi.fn();

    document.elementFromPoint = () => canvas1;
    expect(tasksDragNow()).toBeUndefined();

    armMineAgendaDrag(container, handlers({ onBlockMoving }));

    // Same tick: the import has not resolved, so there is no listener yet.
    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
    expect(onBlockMoving).not.toHaveBeenCalled();

    await vi.waitFor(() => {
      expect(mineAgendaDragArmed(container)).toBe(true);
    });

    expect(drag.loads).toBe(1);
    expect(tasksDragNow()).toBeDefined();

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
    expect(onBlockMoving).toHaveBeenCalledWith(501, { blockId: 501, day: '2026-09-11', start: 630, minutes: 60 });
  });

  it('reads its INTERACTIVE list off web/drag/helpers.ts rather than the local fallback', async () => {
    const { container, canvas1, blockChip } = fixture();

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers());

    expect(drag.interactiveReads).toBe(0);
    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    expect(drag.interactiveReads).toBe(1);
  });

  it('reaches web/drag/helpers.ts\'s own edgeScroll on every drift frame — without it a chip cannot be dragged off screen at all', async () => {
    const { container, canvas1, blockChip } = fixture();

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers());

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
    await drift();

    expect(drag.edgeScrolls.length).toBeGreaterThan(0);
    expect(drag.edgeScrolls[0]).toEqual({ x: 0, y: 130 });
  });

  it('compensates for a pane scrolled under the pointer — 12:30, not 10:30', async () => {
    const { container, canvas1, blockChip } = fixture();
    const onBlockMoving = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onBlockMoving }));

    // The measured pair: pointer +48px and the pane scrolled +192px under it
    // wrote `12:30` on Blade and `10:30` here, off by exactly the scroll.
    // At this fixture's 60px/hour the same story is +30px and +120px.
    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
    expect(onBlockMoving).toHaveBeenLastCalledWith(501, { blockId: 501, day: '2026-09-11', start: 630, minutes: 60 });

    drag.groundY = 120;
    await vi.waitFor(() => {
      expect(onBlockMoving).toHaveBeenLastCalledWith(501, { blockId: 501, day: '2026-09-11', start: 750, minutes: 60 });
    });

    document.dispatchEvent(pointerEvent('pointerup', { clientY: 130 }));
    await vi.waitFor(() => {
      expect(fetching).toHaveBeenCalled();
    });

    expect(bodyOf(fetching)).toEqual({ block_date: '2026-09-11', start_time: '12:30' });
  });

  it('re-aims when the strip turns a page under a still pointer — groundX moved, groundY did not (calendar-scroll plan, C)', async () => {
    const { container, canvas1, canvas2, blockChip } = fixture();
    const onBlockMoving = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onBlockMoving }));

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
    expect(onBlockMoving).toHaveBeenLastCalledWith(501, { blockId: 501, day: '2026-09-11', start: 630, minutes: 60 });

    // The next page slid under the pointer, but nothing has scrolled: no re-aim.
    document.elementFromPoint = () => canvas2;
    await drift();
    expect(onBlockMoving).toHaveBeenLastCalledWith(501, { blockId: 501, day: '2026-09-11', start: 630, minutes: 60 });

    // `flipStrip()` turned the strip a page: groundX changed, groundY did not.
    drag.groundX = 800;
    await vi.waitFor(() => {
      expect(onBlockMoving).toHaveBeenLastCalledWith(501, { blockId: 501, day: '2026-09-12', start: 630, minutes: 60 });
    });

    document.dispatchEvent(pointerEvent('pointerup', { clientY: 130 }));
    await vi.waitFor(() => {
      expect(fetching).toHaveBeenCalled();
    });

    expect(bodyOf(fetching)).toEqual({ block_date: '2026-09-12', start_time: '10:30' });
  });

  it('refuses the page\'s own touch scroll for the life of an armed hold', async () => {
    const { container, canvas1, blockChip } = fixture();

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers());
    vi.useFakeTimers();

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100, pointerType: 'touch' }));
    vi.advanceTimersByTime(300);

    const panning = new Event('touchmove', { bubbles: true, cancelable: true });

    document.dispatchEvent(panning);

    expect(drag.touchMoves).toBe(1);
    expect(panning.defaultPrevented).toBe(true);

    vi.useRealTimers();
  });

  it('buzzes when the touch hold is served, and unbinds the refusal on release', async () => {
    const { container, canvas1, blockChip } = fixture();

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers());
    vi.useFakeTimers();

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100, pointerType: 'touch' }));
    expect(drag.buzzes).toBe(0);
    vi.advanceTimersByTime(300);
    expect(drag.buzzes).toBe(1);

    document.dispatchEvent(pointerEvent('pointerup', { clientY: 100, pointerType: 'touch' }));

    const afterwards = new Event('touchmove', { bubbles: true, cancelable: true });

    document.dispatchEvent(afterwards);
    expect(drag.touchMoves).toBe(0);

    vi.useRealTimers();
  });

  it('reaches web/drag/helpers.ts\'s own refuseContextMenu, so Android\'s native menu never opens over a held block', async () => {
    const { container, canvas1, blockChip } = fixture();

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers());
    vi.useFakeTimers();

    try {
      blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100, pointerType: 'touch' }));
      vi.advanceTimersByTime(300);

      const menu = new Event('contextmenu', { bubbles: true, cancelable: true });

      document.dispatchEvent(menu);

      // ⚠️ `menu.defaultPrevented` alone proves nothing — this file calls
      // `preventDefault()` itself right after, which is exactly why drag
      // review #1 could say this one "survives" while its web/drag/engine.ts half was
      // unreachable. The COUNT is the fact.
      expect(drag.contextMenus).toBe(1);
      expect(menu.defaultPrevented).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('skips the edge scroll ONLY over the pile — not whenever the pointer is over nothing', async () => {
    const { container, blockChip } = fixture();

    // ⚠️ `elementFromPoint` answers null for a pointer outside the viewport,
    // which is precisely when a drag needs to scroll (drag review #6).
    document.elementFromPoint = () => null;
    await arm(container, handlers());

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
    await drift();

    expect(drag.edgeScrolls.length).toBeGreaterThan(0);
  });

  it('and really does skip it over the pile, which is pinned to the scrollport\'s own bottom', async () => {
    const { container, pile, blockChip } = fixture();

    document.elementFromPoint = () => pile;
    await arm(container, handlers());

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
    await drift();

    expect(drag.edgeScrolls.length).toBe(0);
  });
});

describe('the drawn window — a folded day, drag review #2 and #5', () => {
  it('adopts a pile chip at the minute under the pointer IN THE CANVAS\'S OWN WINDOW — 17:30, not 09:30', async () => {
    const { container, canvas1, pileChip } = fixture();
    const fetching = answering(200, { success: true });

    // Every ordinary day is folded: `data-window-start="480"`. The measured
    // pair on 2026-09-13 was Blade `17:30`, React `09:20` — a residual of
    // exactly the window start.
    canvas1.setAttribute('data-window-start', '480');
    document.elementFromPoint = () => canvas1;
    await arm(container, handlers());

    pileChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 0 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 570 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 570 }));

    await vi.waitFor(() => {
      expect(fetching).toHaveBeenCalled();
    });

    expect(bodyOf(fetching)).toEqual({ due_date: '2026-09-11', due_time: '17:30' });
  });

  it('clamps a MOVE to the drawn window rather than to the whole day', async () => {
    const { container, canvas1, blockChip } = fixture();
    const fetching = answering(200, { success: true });

    canvas1.setAttribute('data-window-start', '480');
    canvas1.setAttribute('data-window-end', '1200');
    document.elementFromPoint = () => canvas1;
    await arm(container, handlers());

    // 10:00 dragged up 200 minutes lands at 06:40, which is inside a folded
    // band the reader cannot see. The window top is the answer.
    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 200 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 0 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 0 }));

    await vi.waitFor(() => {
      expect(fetching).toHaveBeenCalled();
    });

    expect(bodyOf(fetching)).toEqual({ block_date: '2026-09-11', start_time: '08:00' });
  });

  it('and clamps it to the window of the canvas it is OVER, not the one it left', async () => {
    const { container, canvas1, canvas2, blockChip } = fixture();
    const fetching = answering(200, { success: true });

    canvas1.setAttribute('data-window-start', '0');
    canvas2.setAttribute('data-window-start', '540');
    document.elementFromPoint = () => canvas2;
    await arm(container, handlers());

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 200 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 100 })); // 10:00 − 100min = 08:20
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 100 }));

    await vi.waitFor(() => {
      expect(fetching).toHaveBeenCalled();
    });

    expect(bodyOf(fetching)).toEqual({ block_date: '2026-09-12', start_time: '09:00' });
  });

  it('pins a head grip at the window top, so a resize that cannot move writes NOTHING', async () => {
    const { container, canvas1, block, gripTop } = fixture();
    const onBlockResized = vi.fn();
    const fetching = answering(200, { success: true });

    // The measured case: a day folded to its own 08:00, the 08:00 block's
    // head pulled up two hours. Blade writes nothing at all — the head pins
    // at the window top and the no-op guard fires. React wrote a start ABOVE
    // the window, a time the reader never chose, with no unfold to show it.
    block.setAttribute('data-start', '480');
    block.setAttribute('data-minutes', '90');
    canvas1.setAttribute('data-window-start', '480');
    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onBlockResized }));

    gripTop.dispatchEvent(pointerEvent('pointerdown', { clientY: 200 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 80 })); // −120min
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 80 }));

    expect(fetching).not.toHaveBeenCalled();
    expect(onBlockResized).not.toHaveBeenCalled();
  });

  it('still lets a FOOT grip grow past the window end, exactly as vanilla does — it unfolds rather than refusing', async () => {
    const { container, canvas1, gripBottom } = fixture();
    const fetching = answering(200, { success: true });

    canvas1.setAttribute('data-window-end', '720'); // the grid stops at 12:00
    document.elementFromPoint = () => canvas1;
    await arm(container, handlers());

    // 10:00 + 60 grown by 180 minutes ends at 14:00, past the late fold.
    // `agenda.js:3284` does not clamp this either; it calls `unfoldFor()`.
    gripBottom.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 280 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 280 }));

    await vi.waitFor(() => {
      expect(fetching).toHaveBeenCalled();
    });

    expect(bodyOf(fetching)).toEqual({ duration_minutes: 240 });
  });

  it('reads zero as a real answer and an absent attribute as the whole day', async () => {
    const { container, canvas1, blockChip } = fixture();
    const fetching = answering(200, { success: true });

    canvas1.removeAttribute('data-window-start');
    canvas1.setAttribute('data-window-end', '');
    document.elementFromPoint = () => canvas1;
    await arm(container, handlers());

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 700 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 100 })); // 10:00 − 600min = 00:00
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 100 }));

    await vi.waitFor(() => {
      expect(fetching).toHaveBeenCalled();
    });

    expect(bodyOf(fetching)).toEqual({ block_date: '2026-09-11', start_time: '00:00' });
  });
});

describe('a task chip rendered as a real <button> — drag review #3', () => {
  it('is draggable by its own body when it sits inside a block wrapper', async () => {
    const { container, canvas1, bareChip } = fixture();
    const onChipMoving = vi.fn();
    const fetching = answering(200, { success: true });

    expect(bareChip.tagName).toBe('BUTTON');
    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onChipMoving }));

    // Blade, on the same gesture (a press on the title line, dragged 96px),
    // wrote `{due_date, due_time: "11:00"}`; React wrote nothing at all,
    // because `surface = block` contains the chip and the chip IS a control.
    bareChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
    expect(onChipMoving).toHaveBeenLastCalledWith(20, { taskId: 20, due: '2026-09-11', time: 510 });

    document.dispatchEvent(pointerEvent('pointerup', { clientY: 130 }));
    await vi.waitFor(() => {
      expect(fetching).toHaveBeenCalled();
    });

    expect(bodyOf(fetching)).toEqual({ due_date: '2026-09-11', due_time: '08:30' });
  });

  it('and so is a time block that names a task, which RNW renders as a button too', async () => {
    const { container, canvas1, linkedChip } = fixture();
    const onBlockMoving = vi.fn();

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onBlockMoving }));

    linkedChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));

    expect(onBlockMoving).toHaveBeenCalledWith(502, { blockId: 502, day: '2026-09-11', start: 810, minutes: 60 });
  });

  it('but a real control INSIDE the chip still owns its own press', async () => {
    const { container, bareChip } = fixture();
    const onChipMoving = vi.fn();
    const menu = document.createElement('button');

    menu.setAttribute('data-row-menu', '');
    bareChip.appendChild(menu);
    await arm(container, handlers({ onChipMoving }));

    menu.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));

    expect(onChipMoving).not.toHaveBeenCalled();
  });
});

describe('a block move', () => {
  it('does nothing under MINE_AGENDA_MOVE_THRESHOLD', async () => {
    const { container, blockChip } = fixture();
    const onBlockMoving = vi.fn();

    await arm(container, handlers({ onBlockMoving }));

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 100 + MINE_AGENDA_MOVE_THRESHOLD - 1 }));

    expect(onBlockMoving).not.toHaveBeenCalled();
  });

  it('reports the live position on the same canvas, past threshold', async () => {
    const { container, canvas1, blockChip } = fixture();
    const onBlockMoving = vi.fn();

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onBlockMoving }));

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 })); // +30px === +30min at 60px/hr

    expect(onBlockMoving).toHaveBeenCalledWith(501, { blockId: 501, day: '2026-09-11', start: 630, minutes: 60 });
  });

  it('hands off to a new column and posts the new day on release', async () => {
    const { container, canvas2, blockChip } = fixture();
    const onBlockMoving = vi.fn();
    const onBlockMoved = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => canvas2;
    await arm(container, handlers({ onBlockMoving, onBlockMoved }));

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
    expect(onBlockMoving).toHaveBeenLastCalledWith(501, { blockId: 501, day: '2026-09-12', start: 630, minutes: 60 });

    document.dispatchEvent(pointerEvent('pointerup', { clientY: 130 }));
    await vi.waitFor(() => expect(onBlockMoved).toHaveBeenCalled());

    expect(fetching).toHaveBeenCalledTimes(1);
    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/blocks/501/move');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ block_date: '2026-09-12', start_time: '10:30' });
    expect((init.headers as Record<string, string>)['X-Offline-Queue']).toBe('1');
    expect(onBlockMoved).toHaveBeenCalledWith({ blockId: 501, day: '2026-09-12', start: 630, minutes: 60 });
  });

  it('a drop over nothing valid clears the preview and writes nothing', async () => {
    const { container, blockChip } = fixture();
    const onBlockMoving = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => document.createElement('div');
    await arm(container, handlers({ onBlockMoving }));

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 130 }));

    expect(fetching).not.toHaveBeenCalled();
    expect(onBlockMoving).toHaveBeenLastCalledWith(501, null);
  });

  it('a block is never offered the pile or the band — refused for anything carrying a block_id', async () => {
    const { container, pile, blockChip } = fixture();
    const onBlockMoving = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => pile;
    await arm(container, handlers({ onBlockMoving }));

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 130 }));

    expect(fetching).not.toHaveBeenCalled();
    expect(onBlockMoving).toHaveBeenLastCalledWith(501, null);
  });
});

describe('plan §11 — a move across a folded mid-day stretch', () => {
  // 60px hours from midnight; 11:00–15:00 folded to one 20px strip.
  const heights = Array.from({ length: 24 }, (_unused, hour) => (hour === 11 ? 20 : hour > 11 && hour < 15 ? 0 : 60));
  const tops = heights.reduce((all, height) => [...all, all[all.length - 1] + height], [0]);

  it('lands on the minute drawn under the pointer, not the pixel distance travelled', async () => {
    const { container, canvas1, blockChip } = fixture();
    const onBlockMoving = vi.fn();

    canvas1.setAttribute('data-row-tops', tops.join(','));
    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onBlockMoving }));

    // Grabbed 20 minutes into the 10:00 block, dropped where 15:30 is drawn (680 + 30).
    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 620 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 710 }));

    expect(onBlockMoving).toHaveBeenLastCalledWith(501, { blockId: 501, day: '2026-09-11', start: 910, minutes: 60 });
  });

  it('a block dropped on a closed strip lands on the fold\'s start, not less the grab offset (M3)', async () => {
    const { container, canvas1, block, blockChip } = fixture();
    const onBlockMoving = vi.fn();

    block.setAttribute('data-start', '900'); // 15:00, drawn at 680
    canvas1.setAttribute('data-row-tops', tops.join(','));
    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onBlockMoving }));

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 690 })); // 10 minutes in
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 670 })); // the 11:00 strip

    expect(onBlockMoving).toHaveBeenLastCalledWith(501, { blockId: 501, day: '2026-09-11', start: 660, minutes: 60 });
  });

  it('a fold opened mid-drag keeps the block under the pointer — the move counts from the minute pressed (H2)', async () => {
    const { container, canvas1, block, blockChip } = fixture();
    const onBlockMoving = vi.fn();

    block.setAttribute('data-start', '900');
    canvas1.setAttribute('data-row-tops', tops.join(','));
    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onBlockMoving }));

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 690 })); // 15:10
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 670 }));
    // The dwell opens the fold: the rows go linear under the pointer.
    canvas1.removeAttribute('data-row-tops');
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 671 })); // 11:11 now

    // 11:11 less the 10-minute grab, snapped — not 14:40, four hours off the pointer.
    expect(onBlockMoving).toHaveBeenLastCalledWith(501, { blockId: 501, day: '2026-09-11', start: 660, minutes: 60 });
  });

  it('stays linear on a canvas with no row tops', async () => {
    const { container, canvas1, blockChip } = fixture();
    const onBlockMoving = vi.fn();

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onBlockMoving }));

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 620 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 710 }));

    expect(onBlockMoving).toHaveBeenLastCalledWith(501, { blockId: 501, day: '2026-09-11', start: 690, minutes: 60 });
  });
});

describe('a block resize', () => {
  it('the foot grip changes only the length', async () => {
    const { container, canvas1, gripBottom } = fixture();
    const onBlockResizing = vi.fn();
    const onBlockResized = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onBlockResizing, onBlockResized }));

    gripBottom.dispatchEvent(pointerEvent('pointerdown', { clientY: 200 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 320 })); // +120min

    expect(onBlockResizing).toHaveBeenCalledWith(501, { start: 600, minutes: 180 });

    document.dispatchEvent(pointerEvent('pointerup', { clientY: 320 }));
    await vi.waitFor(() => expect(onBlockResized).toHaveBeenCalled());

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/blocks/501/resize');
    expect(JSON.parse(String(init.body))).toEqual({ duration_minutes: 180 });
    expect(onBlockResized).toHaveBeenCalledWith({ blockId: 501, start: 600, minutes: 180 });
  });

  it('the head grip moves the start and holds the foot still, in ONE body', async () => {
    const { container, canvas1, gripTop } = fixture();
    const onBlockResized = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onBlockResized }));

    gripTop.dispatchEvent(pointerEvent('pointerdown', { clientY: 200 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 140 })); // -60min

    document.dispatchEvent(pointerEvent('pointerup', { clientY: 140 }));
    await vi.waitFor(() => expect(onBlockResized).toHaveBeenCalled());

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({ duration_minutes: 120, start_time: '09:00' });
    expect(onBlockResized).toHaveBeenCalledWith({ blockId: 501, start: 540, minutes: 120 });
  });

  it('a resize that snaps back to its exact origin writes NOTHING — the no-op guard, checked before any fork', async () => {
    const { container, canvas1, gripBottom } = fixture();
    const onBlockResizing = vi.fn();
    const onBlockResized = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onBlockResizing, onBlockResized }));

    gripBottom.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 })); // away
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 100 })); // back to origin, net zero
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 100 }));

    expect(fetching).not.toHaveBeenCalled();
    expect(onBlockResized).not.toHaveBeenCalled();
    expect(onBlockResizing).toHaveBeenLastCalledWith(501, null);
  });

  it('an unmoved press writes nothing and reports nothing at all', async () => {
    const { container, gripBottom } = fixture();
    const onBlockResizing = vi.fn();
    const fetching = answering(200, { success: true });

    await arm(container, handlers({ onBlockResizing }));

    gripBottom.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 100 }));

    expect(fetching).not.toHaveBeenCalled();
    expect(onBlockResizing).not.toHaveBeenCalled();
  });
});

describe('a bare timed task chip resized from its own grip — the sixth gesture this report names', () => {
  it('posts to /items/{id}/schedule, never /blocks/…, with due_time on the head only', async () => {
    const { container, canvas1, bareGrip } = fixture();
    const onChipResized = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onChipResized }));

    bareGrip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 })); // +30min

    document.dispatchEvent(pointerEvent('pointerup', { clientY: 130 }));
    await vi.waitFor(() => expect(onChipResized).toHaveBeenCalled());

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/items/20/schedule');
    expect(JSON.parse(String(init.body))).toEqual({ duration_minutes: 60 });
    expect(markTaskPending).not.toHaveBeenCalled();
    expect(onChipResized).toHaveBeenCalledWith({ taskId: 20, start: 480, minutes: 60 });
  });
});

describe('a chip adopted from the pile onto the clock', () => {
  it('reports the live schedule and posts due_date + due_time', async () => {
    const { container, canvas1, pileChip } = fixture();
    const onChipMoving = vi.fn();
    const onChipScheduled = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => container.querySelector(MINE_AGENDA_UNDATED_SELECTOR);
    await arm(container, handlers({ onChipMoving, onChipScheduled }));

    pileChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 0 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 10 }));
    expect(onChipMoving).toHaveBeenLastCalledWith(9, { taskId: 9, due: null, time: null });

    document.elementFromPoint = () => canvas1;
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 300 }));
    expect(onChipMoving).toHaveBeenLastCalledWith(9, { taskId: 9, due: '2026-09-11', time: 300 });

    document.dispatchEvent(pointerEvent('pointerup', { clientY: 300 }));
    await vi.waitFor(() => expect(onChipScheduled).toHaveBeenCalled());

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/items/9/schedule');
    expect(JSON.parse(String(init.body))).toEqual({ due_date: '2026-09-11', due_time: '05:00' });
    // `markTaskPending()` only fires for a QUEUED write (see the dedicated
    // describe block below) — a plain success never calls it, matching
    // `chipDrag.ts`'s own "nothing further on plain success."
    expect(markTaskPending).not.toHaveBeenCalled();
    expect(onChipScheduled).toHaveBeenCalledWith({ taskId: 9, due: '2026-09-11', time: 300 });
  });

  it('dropping on the all-day band resets its scroller on release and writes due_time: null', async () => {
    const { container, band, pileChip } = fixture();
    const scroller = document.createElement('div');
    scroller.setAttribute('data-mine-agenda-band-scroll', '2026-09-11');
    band.replaceWith(scroller);
    scroller.appendChild(band);
    scroller.scrollTop = 180;
    const onChipScheduled = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => band;
    await arm(container, handlers({ onChipScheduled }));

    pileChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 0 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 10 }));
    expect(scroller.scrollTop).toBe(180);
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 10 }));
    expect(scroller.scrollTop).toBe(0);
    await vi.waitFor(() => expect(onChipScheduled).toHaveBeenCalled());

    expect(bodyOf(fetching)).toEqual({ due_date: '2026-09-11', due_time: null });
  });

  // m8/M9 (calendar-scroll plan, step 3 review) — a chip that started on the
  // pile/panel (already undated) dropped BACK onto it resolves to the same
  // `null` due date it already had: a same-zone drop, nothing written. This
  // used to POST `due_date: null` for an already-undated task on every small,
  // accidental drag inside the panel's own zone — now the panel is the MAIN
  // drag source for every undated task, not a rare corner.
  it('dropped back on the pile posts nothing — a same-zone drop', async () => {
    const { container, pile, pileChip } = fixture();
    const onChipScheduled = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => pile;
    await arm(container, handlers({ onChipScheduled }));

    pileChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 0 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 10 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 10 }));

    // No network round trip to wait for — flush microtasks instead.
    await Promise.resolve();
    await Promise.resolve();

    expect(fetching).not.toHaveBeenCalled();
    expect(onChipScheduled).not.toHaveBeenCalled();
  });

  it('a task with no data-can-edit="1" never arms a gesture at all', async () => {
    const { container, pile, pileChip } = fixture();
    const onChipMoving = vi.fn();

    pileChip.setAttribute('data-can-edit', '0');
    document.elementFromPoint = () => pile;
    await arm(container, handlers({ onChipMoving }));

    pileChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 0 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 10 }));

    expect(onChipMoving).not.toHaveBeenCalled();
  });
});

describe('the same pair through a REAL MineArrangePanel.tsx zone (calendar-scroll plan, step 3) — proving the real component against this engine, not the hand-built pile above', () => {
  function panelChipProps(): MineCalendarChipProps['chip'] {
    return {
      taskId: 9,
      eventId: null,
      blockId: null,
      title: 'Ship the report',
      due: null,
      start: null,
      time: null,
      kind: 'task',
      done: false,
      priority: 'medium',
      color: null,
      canEdit: true,
      repeats: false,
      rank: '',
      fields: [],
      labels: [],
      assignee: null,
      context: null,
      eventHidden: false,
    };
  }

  function panelProps(over: Partial<MineArrangePanelProps> = {}): MineArrangePanelProps {
    return {
      chips: [panelChipProps()],
      arrange: { due: ['none'], group: 'list', space: null, hierarchy: true },
      onArrangeChange: () => undefined,
      chipVocabulary: {
        rowMenu: 'Row menu', typeMilestone: 'Milestone', typeApproval: 'Approval', googleEvent: 'Calendar',
        timeBlock: 'Time block', repeats: 'Repeats', timeBlockDone: 'Done',
        priorityUrgent: 'Urgent', priorityHigh: 'High', priorityMedium: 'Medium', priorityLow: 'Low',
      },
      vocabulary: {
        arrangeTasks: 'Arrange tasks', list: 'List', priority: 'Priority', allLists: 'All lists', noDate: 'No date', close: 'Close', dropHint: 'Drop here',
        filter: 'Filter', overdue: 'Overdue', hideHierarchy: 'Hide task hierarchy', hideCompleted: 'Hide completed tasks',
      },
      icon: (glyph) => glyph,
      onOpenTask: () => undefined,
      onRowMenu: () => undefined,
      testID: 'arrange',
      ...over,
    };
  }

  /** `fixture()`'s own container, plus a REAL, docked-open `MineArrangePanel` mounted inside it — its `[data-mine-cal-undated]` zone is what this describe block drags onto/from, in place of `fixture()`'s hand-built `pile`. */
  function fixtureWithRealPanel() {
    vi.stubGlobal('innerWidth', 1440);

    const built = fixture();
    const host = document.createElement('div');

    built.container.appendChild(host);
    // ⚠️ `React.createElement`, NOT JSX — this file is `.ts`, not `.tsx`, so
    // the JSX transform never runs over it.
    render(React.createElement(MineArrangePanel, panelProps()), { container: host });

    const realZone = host.querySelector('[data-mine-cal-undated]') as HTMLElement;
    const realChip = host.querySelector('[data-mine-cal-chip][data-task-id="9"]') as HTMLElement;

    return { ...built, realZone, realChip };
  }

  it('adopted from the real panel zone onto the clock reports the live schedule and posts due_date + due_time', async () => {
    const { container, canvas1, realZone, realChip } = fixtureWithRealPanel();
    const onChipScheduled = vi.fn();
    const fetching = answering(200, { success: true });

    expect(realZone).not.toBeNull();
    expect(realChip).not.toBeNull();

    document.elementFromPoint = () => realZone;
    await arm(container, handlers({ onChipScheduled }));

    realChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 0 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 10 }));

    document.elementFromPoint = () => canvas1;
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 300 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 300 }));
    await vi.waitFor(() => expect(onChipScheduled).toHaveBeenCalled());

    expect(bodyOf(fetching)).toEqual({ due_date: '2026-09-11', due_time: '05:00' });
  });

  it('a clock chip dropped back on the real panel zone writes due_date: null', async () => {
    const { container, canvas1, realZone, pileChip: clockChip } = fixtureWithRealPanel();

    // Give the fixture's own clock-adjacent chip a due date, mirroring the
    // hand-built `bandChip`/`spanChip` shape — reusing `pileChip` here only
    // as an already-armed, already-editable `[data-mine-cal-chip]` node the
    // fixture places on the canvas' own ancestor chain is more than this
    // block needs; the drop target under test is the REAL panel zone, not
    // where the drag started.
    clockChip.setAttribute('data-due', '2026-09-11');
    canvas1.appendChild(clockChip);

    const onChipScheduled = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => realZone;
    await arm(container, handlers({ onChipScheduled }));

    clockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 0 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 10 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 10 }));
    await vi.waitFor(() => expect(onChipScheduled).toHaveBeenCalled());

    expect(bodyOf(fetching)).toEqual({ due_date: null });
  });

  // review m3/B2 — every other "real drop" test above hit-tests a REAL
  // component zone (`document.elementFromPoint`, real pointer events), but
  // never the CLOSED panel's own drop strip specifically — the one element
  // review B2 found unreachable behind the split task panel. Mounting the
  // panel narrow (closed by its own default) and hit-testing the strip
  // itself, rather than calling a handler directly, is what actually proves
  // the strip is a real, reachable drop target for this engine.
  it('a clock chip dropped on the CLOSED panel\'s own drop strip — hit-tested for real, not a direct handler call — writes due_date: null', async () => {
    vi.stubGlobal('innerWidth', 390); // narrow: the panel is closed by its own default.

    const built = fixture();
    const host = document.createElement('div');

    built.container.appendChild(host);
    render(React.createElement(MineArrangePanel, panelProps()), { container: host });

    const dropStrip = host.querySelector('[data-mine-arrange-drop-strip][data-mine-cal-undated]') as HTMLElement;
    const clockChip = built.pileChip;

    expect(host.querySelector('[data-mine-arrange-panel][data-open]')).toBeNull();
    expect(dropStrip).not.toBeNull();

    clockChip.setAttribute('data-due', '2026-09-11');
    built.canvas1.appendChild(clockChip);

    const onChipScheduled = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => dropStrip;
    await arm(built.container, handlers({ onChipScheduled }));

    clockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 0 }));
    built.container.dispatchEvent(pointerEvent('pointermove', { clientY: 10 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 10 }));
    await vi.waitFor(() => expect(onChipScheduled).toHaveBeenCalled());

    expect(bodyOf(fetching)).toEqual({ due_date: null });
  });

  // step 4 — plan's own rule: "a drop on the undated zone by a chip that
  // started in the panel (No date OR Overdue block) POSTs nothing."
  it('an Overdue-block chip dropped on the real "No date" zone POSTs nothing', async () => {
    vi.stubGlobal('innerWidth', 1440);

    const built = fixture();
    const host = document.createElement('div');

    built.container.appendChild(host);
    render(
      React.createElement(MineArrangePanel, panelProps({
        arrange: { due: ['none', 'overdue'], group: 'list', space: null, hierarchy: true },
        overdueChips: [{ ...panelChipProps(), taskId: 11, due: '2026-09-01' }],
      })),
      { container: host }
    );

    const noDateZone = host.querySelector('[data-mine-cal-undated]') as HTMLElement;
    const overdueChip = host.querySelector('[data-mine-arrange-overdue] [data-mine-cal-chip][data-task-id="11"]') as HTMLElement;

    expect(noDateZone).not.toBeNull();
    expect(overdueChip).not.toBeNull();

    const onChipScheduled = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => noDateZone;
    await arm(built.container, handlers({ onChipScheduled }));

    overdueChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 0 }));
    built.container.dispatchEvent(pointerEvent('pointermove', { clientY: 10 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 10 }));

    expect(onChipScheduled).not.toHaveBeenCalled();
    expect(fetching).not.toHaveBeenCalled();
  });
});

describe('a band chip moved onto the clock', () => {
  it('carries its existing due date across a move and reports the new time', async () => {
    const { container, canvas1, bandChip } = fixture();
    const onChipScheduled = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onChipScheduled }));

    bandChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 0 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 120 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 120 }));
    await vi.waitFor(() => expect(onChipScheduled).toHaveBeenCalled());

    expect(bodyOf(fetching)).toEqual({ due_date: '2026-09-11', due_time: '02:00' });
  });
});

describe('a bar the clock cannot take says so — drag review #10', () => {
  it('does not start a gesture or flash an error on a spanning all-day task', async () => {
    const { container, canvas1, spanChip } = fixture();
    const onChipMoving = vi.fn();

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onChipMoving }));

    spanChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));

    expect(flash).not.toHaveBeenCalled();
    expect(onChipMoving).not.toHaveBeenCalled();
  });

  it('and answers a FINGER on the same bar with the silence the product already gives it', async () => {
    const { container, canvas1, spanChip } = fixture();

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers());

    spanChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100, pointerType: 'touch' }));

    expect(flash).not.toHaveBeenCalled();
  });
});

describe('refusal restores the ORIGINAL geometry, and is flashed', () => {
  it('a refused block move reports the pre-drag position and clears the live preview first', async () => {
    const { container, canvas2, blockChip } = fixture();
    const onBlockMoving = vi.fn();
    const onBlockMoveRefused = vi.fn();

    answering(422, { success: false, error: 'Someone else already moved this.' });
    document.elementFromPoint = () => canvas2;
    await arm(container, handlers({ onBlockMoving, onBlockMoveRefused }));

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 130 }));

    await vi.waitFor(() => expect(onBlockMoveRefused).toHaveBeenCalled());

    expect(onBlockMoveRefused).toHaveBeenCalledWith(501, { blockId: 501, day: '2026-09-11', start: 600, minutes: 60 }, 'Someone else already moved this.');
    expect(onBlockMoving).toHaveBeenLastCalledWith(501, null);
    expect(flash).toHaveBeenCalledWith('Someone else already moved this.', 'danger');
  });

  it('and it reverts onto the block\'s OWN canvas even with a blank data-due — drag review #9', async () => {
    const { container, canvas2, blockChip } = fixture();
    const onBlockMoveRefused = vi.fn();

    // Vanilla reverts to `settled.homeCanvas`, a DOM fact that cannot be
    // blank. Reading `data-due` instead sent a refused cross-day move back
    // onto the day it was refused ON.
    blockChip.setAttribute('data-due', '');
    answering(422, { success: false, error: 'No.' });
    document.elementFromPoint = () => canvas2;
    await arm(container, handlers({ onBlockMoveRefused }));

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 130 }));

    await vi.waitFor(() => expect(onBlockMoveRefused).toHaveBeenCalled());

    expect(onBlockMoveRefused).toHaveBeenCalledWith(501, { blockId: 501, day: '2026-09-11', start: 600, minutes: 60 }, 'No.');
  });

  it('falls back to save_failed when the server names no error', async () => {
    const { container, canvas1, gripBottom } = fixture();
    const onBlockResizeRefused = vi.fn();

    answering(422, { success: false });
    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onBlockResizeRefused }));

    gripBottom.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 220 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 220 }));

    await vi.waitFor(() => expect(onBlockResizeRefused).toHaveBeenCalled());
    expect(flash).toHaveBeenCalledWith('save_failed', 'danger');
  });

  it('a refused chip schedule restores the ORIGINAL due date and time, not just the field the gesture touched', async () => {
    const { container, band, bareChip } = fixture();
    const onChipMoving = vi.fn();
    const onChipScheduleRefused = vi.fn();

    answering(422, { success: false, error: 'Refused.' });
    document.elementFromPoint = () => band;
    await arm(container, handlers({ onChipMoving, onChipScheduleRefused }));

    bareChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 0 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 10 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 10 }));

    await vi.waitFor(() => expect(onChipScheduleRefused).toHaveBeenCalled());
    expect(onChipScheduleRefused).toHaveBeenCalledWith(20, { taskId: 20, due: '2026-09-11', time: 480 }, 'Refused.');
  });
});

describe('a queued write', () => {
  it('marks the task pending and reports onChipScheduleQueued, never onChipScheduled', async () => {
    const { container, canvas1, pileChip } = fixture();
    const onChipScheduled = vi.fn();
    const onChipScheduleQueued = vi.fn();

    answering(202, { success: true, queued: true });
    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onChipScheduled, onChipScheduleQueued }));

    pileChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 0 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 60 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 60 }));

    await vi.waitFor(() => expect(onChipScheduleQueued).toHaveBeenCalledWith(9));
    expect(onChipScheduled).not.toHaveBeenCalled();
    expect(markTaskPending).toHaveBeenCalledWith(9);
  });

  it('a queued BLOCK write never calls markTaskPending — it would search data-task-id and match nothing', async () => {
    const { container, canvas2, blockChip } = fixture();
    const onBlockMoveQueued = vi.fn();

    answering(202, { success: true, queued: true });
    document.elementFromPoint = () => canvas2;
    await arm(container, handlers({ onBlockMoveQueued }));

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 130 }));

    await vi.waitFor(() => expect(onBlockMoveQueued).toHaveBeenCalledWith(501));
    expect(markTaskPending).not.toHaveBeenCalled();
  });
});

describe('two overlapping gestures on the SAME block — drag review #5', () => {
  it('a later gesture supersedes an earlier one still in flight: the stale refusal touches nothing, and the newer write settles normally', async () => {
    const { container, canvas1, canvas2, blockChip } = fixture();
    const onBlockMoveRefused = vi.fn();
    const onBlockMoved = vi.fn();

    let resolveFirst!: (response: Response) => void;
    let resolveSecond!: (response: Response) => void;
    const first = new Promise<Response>((resolve) => {
      resolveFirst = resolve;
    });
    const second = new Promise<Response>((resolve) => {
      resolveSecond = resolve;
    });
    const fetching = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);

    vi.stubGlobal('fetch', fetching);

    document.elementFromPoint = () => canvas2;
    await arm(container, handlers({ onBlockMoveRefused, onBlockMoved }));

    // Gesture A: drag forward, release — its write is held open.
    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 130 }));

    // Gesture B: BEFORE A answers, the SAME block is dragged again.
    document.elementFromPoint = () => canvas1;
    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 160 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 160 }));

    expect(fetching).toHaveBeenCalledTimes(2);

    resolveFirst(new Response(JSON.stringify({ success: false, error: 'stale' }), { status: 422, headers: { 'Content-Type': 'application/json' } }));
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(onBlockMoveRefused).not.toHaveBeenCalled();

    resolveSecond(new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    await vi.waitFor(() => expect(onBlockMoved).toHaveBeenCalled());

    expect(onBlockMoveRefused).not.toHaveBeenCalled();
    expect(onBlockMoved).toHaveBeenCalledWith({ blockId: 501, day: '2026-09-11', start: 660, minutes: 60 });
  });
});

describe('the click that follows a real drag is swallowed — drag review #4', () => {
  it('swallows the click pointer capture retargets to the CONTAINER, which is the only one a browser fires', async () => {
    const { container, canvas2, blockChip } = fixture();
    const reached = vi.fn();

    answering(200, { success: true });
    document.elementFromPoint = () => canvas2;
    await arm(container, handlers());
    document.addEventListener('click', reached);

    try {
      blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
      container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
      document.dispatchEvent(pointerEvent('pointerup', { clientY: 130 }));

      // ⚠️ AT THE CONTAINER. `container.setPointerCapture()` was taken on the
      // first moved frame, so this is where the browser fires the click — the
      // single case the old chip-bound listener could never see.
      container.dispatchEvent(clickEvent());

      expect(reached).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('click', reached);
    }
  });

  it('and does not survive to eat the reader\'s NEXT genuine click', async () => {
    const { container, canvas2, blockChip } = fixture();
    const reached = vi.fn();

    answering(200, { success: true });
    document.elementFromPoint = () => canvas2;
    await arm(container, handlers());
    document.addEventListener('click', reached);

    try {
      blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
      container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
      document.dispatchEvent(pointerEvent('pointerup', { clientY: 130 }));

      container.dispatchEvent(clickEvent());
      expect(reached).not.toHaveBeenCalled();

      // A later, genuine click on the chip — the drawer press this screen is
      // FOR. The old `{ once: true }` listener was still standing and ate it.
      blockChip.dispatchEvent(clickEvent());
      expect(reached).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener('click', reached);
    }
  });

  it('expires after 400ms even when no click ever arrives — agenda.js:2545\'s own timer', async () => {
    const { container, canvas2, blockChip } = fixture();
    const reached = vi.fn();

    answering(200, { success: true });
    document.elementFromPoint = () => canvas2;
    await arm(container, handlers());
    document.addEventListener('click', reached);
    vi.useFakeTimers();

    try {
      blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
      container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
      document.dispatchEvent(pointerEvent('pointerup', { clientY: 130 }));

      // The drag ended with no click of its own — a window that lost focus.
      vi.advanceTimersByTime(400);

      blockChip.dispatchEvent(clickEvent());
      expect(reached).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
      document.removeEventListener('click', reached);
    }
  });

  it('does NOT swallow a click when nothing actually moved', async () => {
    const { container, blockChip } = fixture();
    const bubbled = vi.fn();

    await arm(container, handlers());
    blockChip.addEventListener('click', bubbled);

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 100 }));
    blockChip.dispatchEvent(clickEvent());

    expect(bubbled).toHaveBeenCalledTimes(1);
  });

  it('and a teardown mid-drag leaves no swallower standing at all', async () => {
    const { container, canvas2, blockChip } = fixture();
    const reached = vi.fn();

    answering(200, { success: true });
    document.elementFromPoint = () => canvas2;
    await arm(container, handlers());
    document.addEventListener('click', reached);

    try {
      blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
      container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
      document.dispatchEvent(pointerEvent('pointerup', { clientY: 130 }));

      disarmMineAgendaDrag(container);

      container.dispatchEvent(clickEvent());
      expect(reached).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener('click', reached);
    }
  });
});

describe('body.tasks-dragging — seams review #7', () => {
  it('is set for the life of a mouse drag, so live.js\'s busy() refuses the re-ask that would wipe it', async () => {
    const { container, canvas1, blockChip } = fixture();

    answering(200, { success: true });
    document.elementFromPoint = () => canvas1;
    await arm(container, handlers());

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    expect(document.body.classList.contains('tasks-dragging')).toBe(false);

    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
    expect(document.body.classList.contains('tasks-dragging')).toBe(true);

    document.dispatchEvent(pointerEvent('pointerup', { clientY: 130 }));
    expect(document.body.classList.contains('tasks-dragging')).toBe(false);
  });

  it('is set the moment a touch hold is served, before anything has moved', async () => {
    const { container, canvas1, blockChip } = fixture();

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers());
    vi.useFakeTimers();

    try {
      blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100, pointerType: 'touch' }));
      expect(document.body.classList.contains('tasks-dragging')).toBe(false);

      vi.advanceTimersByTime(300);
      expect(document.body.classList.contains('tasks-dragging')).toBe(true);

      document.dispatchEvent(pointerEvent('pointerup', { clientY: 100, pointerType: 'touch' }));
      expect(document.body.classList.contains('tasks-dragging')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is cleared by a teardown taken mid-gesture, so the page is never left permanently busy', async () => {
    const { container, canvas1, blockChip } = fixture();

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers());

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
    expect(document.body.classList.contains('tasks-dragging')).toBe(true);

    disarmMineAgendaDrag(container);
    expect(document.body.classList.contains('tasks-dragging')).toBe(false);
  });

  it('is cleared by the force-finish a fresh pointerdown does to a stale gesture', async () => {
    const { container, canvas1, blockChip, bareChip } = fixture();

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers());

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100, pointerId: 1 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130, pointerId: 1 }));
    expect(document.body.classList.contains('tasks-dragging')).toBe(true);

    bareChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 200, pointerId: 2 }));
    expect(document.body.classList.contains('tasks-dragging')).toBe(false);
  });
});

describe('touch needs its own hold — 300ms within 10px, agenda.js §3.11-12', () => {
  it('does not track before the hold is served, and abandons on drift past the slop', async () => {
    const { container, canvas1, blockChip } = fixture();
    const onBlockMoving = vi.fn();

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onBlockMoving }));
    vi.useFakeTimers();

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100, pointerType: 'touch' }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 108, pointerType: 'touch' })); // 8px, still within 10px slop
    vi.advanceTimersByTime(299);
    expect(onBlockMoving).not.toHaveBeenCalled();

    container.dispatchEvent(pointerEvent('pointermove', { clientY: 115, pointerType: 'touch' })); // 15px, past slop — abandons
    vi.advanceTimersByTime(10);
    expect(onBlockMoving).not.toHaveBeenCalled();

    vi.useRealTimers();
  });

  it('arms after 300ms held within slop, then tracks a move past the 4px threshold measured from the served hold', async () => {
    const { container, canvas1, blockChip } = fixture();
    const onBlockMoving = vi.fn();

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onBlockMoving }));
    vi.useFakeTimers();

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100, pointerType: 'touch' }));
    vi.advanceTimersByTime(300);

    // Held served; a move within 4px of the SERVED position still does nothing.
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 102, pointerType: 'touch' }));
    expect(onBlockMoving).not.toHaveBeenCalled();

    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130, pointerType: 'touch' }));
    expect(onBlockMoving).toHaveBeenCalledWith(501, { blockId: 501, day: '2026-09-11', start: 630, minutes: 60 });

    vi.useRealTimers();
  });

  it('a tap released before the hold is served does nothing and swallows no click', async () => {
    const { container, blockChip } = fixture();
    const bubbled = vi.fn();

    await arm(container, handlers());
    blockChip.addEventListener('click', bubbled);
    vi.useFakeTimers();

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100, pointerType: 'touch' }));
    vi.advanceTimersByTime(150);
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 100, pointerType: 'touch' }));
    blockChip.dispatchEvent(clickEvent());

    expect(bubbled).toHaveBeenCalledTimes(1);

    vi.useRealTimers();
  });
});

describe('any stale drag is force-finished on the next pointerdown', () => {
  it('a press with no release still lets the very next pointerdown start a clean gesture on a different subject', async () => {
    const { container, canvas1, blockChip, bareChip } = fixture();
    const onChipMoving = vi.fn();

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onChipMoving }));

    // Gesture on the block — never released, matching a press that lands
    // outside anything this engine listens to before it ever moves.
    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100, pointerId: 1 }));

    // A fresh press on a DIFFERENT subject arrives before any
    // pointerup/pointercancel for the first — `agenda.js`'s own rule (spec
    // §3.2) force-finishes the stale one first rather than leaving it stuck.
    bareChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 200, pointerId: 2 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 210, pointerId: 2 }));

    expect(onChipMoving).toHaveBeenCalledWith(20, { taskId: 20, due: '2026-09-11', time: 490 });
  });
});

describe('a control inside the chip owns its own press', () => {
  it('a real button inside the chip is not hijacked into a drag', async () => {
    const { container, blockChip } = fixture();
    const onBlockMoving = vi.fn();
    const button = document.createElement('button');

    blockChip.appendChild(button);
    await arm(container, handlers({ onBlockMoving }));

    button.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));

    expect(onBlockMoving).not.toHaveBeenCalled();
  });
});

describe('arming and teardown', () => {
  it('registers listeners once however many times it is called for the same container, keeping the latest handlers', async () => {
    const { container, canvas1, blockChip } = fixture();
    const first = vi.fn();
    const second = vi.fn();

    document.elementFromPoint = () => canvas1;
    armMineAgendaDrag(container, handlers({ onBlockMoving: first }));
    await arm(container, handlers({ onBlockMoving: second }));

    expect(drag.loads).toBe(1);

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('returns a teardown, and every later call on the SAME container returns the identical one back', async () => {
    const { container } = fixture();

    const teardownA = await arm(container, handlers());
    const teardownB = armMineAgendaDrag(container, handlers());

    expect(teardownA).toBe(teardownB);
  });

  it('disarm cancels an in-progress gesture, and a pointerup that follows does nothing further', async () => {
    const { container, canvas1, blockChip } = fixture();
    const onBlockMoving = vi.fn();
    const onBlockMoved = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers({ onBlockMoving, onBlockMoved }));

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));

    disarmMineAgendaDrag(container);

    document.dispatchEvent(pointerEvent('pointerup', { clientY: 130 }));
    await Promise.resolve();

    expect(fetching).not.toHaveBeenCalled();
    expect(onBlockMoved).not.toHaveBeenCalled();
  });

  it('arm → disarm → arm leaves a WORKING engine, not a dead node — drag review #7', async () => {
    const { container, canvas1, blockChip } = fixture();
    const onBlockMoving = vi.fn();

    document.elementFromPoint = () => canvas1;
    await arm(container, handlers());
    expect(mineAgendaDragArmed(container)).toBe(true);

    disarmMineAgendaDrag(container);
    expect(mineAgendaDragArmed(container)).toBe(false);

    await arm(container, handlers({ onBlockMoving }));

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));

    // Exactly once: the torn-down engine's own container listeners are gone,
    // so the re-armed one is the only engine on the node.
    expect(onBlockMoving).toHaveBeenCalledTimes(1);
    expect(onBlockMoving).toHaveBeenCalledWith(501, { blockId: 501, day: '2026-09-11', start: 630, minutes: 60 });
  });

  it('is a harmless no-op for a container this file never armed', () => {
    const { container } = fixture();

    expect(() => disarmMineAgendaDrag(container)).not.toThrow();
    expect(mineAgendaDragArmed(container)).toBe(false);
  });
});

/**
 * ⚠️ FIX-ROUND REVIEW R1 — A TEARDOWN IS NOT A REMOTE CONTROL OVER THE
 * CONTAINER. The three registries are keyed by NODE, so a teardown handed
 * back by an earlier arm and run after a later one had registered used to
 * delete the live engine's entries while its listeners stayed bound:
 * `mineAgendaDragArmed()` answered `false` about a container that was still
 * listening, and the next arm bound a SECOND engine over the first. Measured
 * on the unfixed file: one press+move raised `onBlockMoving` twice, and one
 * drag posted twice.
 *
 * `AgendaHost.tsx` does not reach this today — it discards the returned
 * teardown (`void armMineAgendaDrag(...)`) and disarms through
 * `disarmMineAgendaDrag()` — but the `@returns` invites a caller to hold one,
 * the suite's own `arm()` helper returns it, and the test above asserts it is
 * the canonical one to keep.
 */
describe('fix-review R1 — a stale teardown owns nothing', () => {
  it('cannot make mineAgendaDragArmed lie about a container that is still listening', async () => {
    const { container, canvas1 } = fixture();

    document.elementFromPoint = () => canvas1;

    // The first engine's own teardown, kept by the caller past its disarm —
    // the misuse this guards.
    const stale = await arm(container, handlers());

    stale();
    expect(mineAgendaDragArmed(container)).toBe(false);

    await arm(container, handlers());
    expect(mineAgendaDragArmed(container)).toBe(true);

    stale();

    expect(mineAgendaDragArmed(container)).toBe(true);
  });

  it('so one press+move raises ONE callback and one drag posts ONCE — the double-bind the lie caused', async () => {
    const { container, canvas1, blockChip } = fixture();
    const onBlockMoving = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => canvas1;

    const stale = await arm(container, handlers());

    stale();
    await arm(container, handlers({ onBlockMoving }));
    stale();

    // The next render's own arm. With the registration intact it is the
    // no-op every re-render is; with `ARMED` wrongly cleared it bound a
    // second engine over the first, which is still listening.
    await arm(container, handlers({ onBlockMoving }));

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));

    expect(onBlockMoving).toHaveBeenCalledTimes(1);

    document.dispatchEvent(pointerEvent('pointerup', { clientY: 130 }));
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(bodyOf(fetching)).toEqual({ block_date: '2026-09-11', start_time: '10:30' });
  });

  it('is idempotent for the plain double-call too: nothing shared is unmarked twice', async () => {
    const { container, canvas1, blockChip } = fixture();
    const onBlockMoving = vi.fn();

    document.elementFromPoint = () => canvas1;

    const teardown = await arm(container, handlers({ onBlockMoving }));

    teardown();
    expect(() => teardown()).not.toThrow();

    // Still disarmed, still unbound, and `document.body` is not left carrying
    // a class the second call would have "removed" from some other gesture.
    expect(mineAgendaDragArmed(container)).toBe(false);

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));

    expect(onBlockMoving).not.toHaveBeenCalled();
  });

  it('a live engine keeps its dragging mark when a stale teardown runs mid-gesture', async () => {
    const { container, canvas1, blockChip } = fixture();

    document.elementFromPoint = () => canvas1;

    const stale = await arm(container, handlers());

    stale();
    await arm(container, handlers());

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));

    expect(document.body.classList.contains('tasks-dragging')).toBe(true);

    stale();

    expect(document.body.classList.contains('tasks-dragging')).toBe(true);
  });
});

/**
 * ⚠️ FIX-ROUND REVIEW R2 — THE ASYNC SEAM ITSELF, WHICH NOTHING EXERCISED.
 * `armMineAgendaDrag()` binds nothing until its own `web/drag/engine.ts` import lands
 * (drag review #1), and the two edges of that gap had no test at all: an
 * import that never lands, and a teardown taken before one that does. Both
 * were measured correct at the time — these are what keeps them that way.
 */
describe('fix-review R2 — the web/drag/engine.ts seam, both edges', () => {
  it('an import that FAILS binds nothing and arms nothing — the page still works, it just cannot drag', async () => {
    const { container, canvas1, blockChip } = fixture();
    const onBlockMoving = vi.fn();
    const fetching = answering(200, { success: true });

    document.elementFromPoint = () => canvas1;

    // ⚠️ RE-REGISTERED FOR THIS TEST ONLY, over `beforeEach`'s own landing
    // factory — a chunk blocked, 404'd by a deploy mid-session, or simply
    // offline. The module is dynamically imported at arm time, so the
    // factory that is registered when `armMineAgendaDrag()` runs is the one
    // that answers.
    vi.doMock('../../../drag/engine', () => {
      drag.loads += 1;

      throw new Error('chunk blocked');
    });

    const teardown = armMineAgendaDrag(container, handlers({ onBlockMoving }));

    await vi.waitFor(() => expect(drag.loads).toBe(1));
    await Promise.resolve();
    await Promise.resolve();

    expect(tasksDragNow()).toBeUndefined();
    expect(mineAgendaDragArmed(container)).toBe(false);

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));
    document.dispatchEvent(pointerEvent('pointerup', { clientY: 130 }));
    await Promise.resolve();

    // Nothing half-armed: no callback, no write, and no listener left on the
    // container to answer a later press either.
    expect(onBlockMoving).not.toHaveBeenCalled();
    expect(fetching).not.toHaveBeenCalled();
    expect(() => teardown()).not.toThrow();
  });

  it('and the next render is free to retry — a failed load is never cached as "armed"', async () => {
    const { container, canvas1, blockChip } = fixture();
    const onBlockMoving = vi.fn();
    let blocked = true;

    document.elementFromPoint = () => canvas1;

    vi.doMock('../../../drag/engine', () => {
      drag.loads += 1;

      if (blocked) {
        throw new Error('chunk blocked');
      }

      installTasksDrag();

      return {};
    });

    armMineAgendaDrag(container, handlers({ onBlockMoving }));
    await vi.waitFor(() => expect(drag.loads).toBe(1));
    await Promise.resolve();
    await Promise.resolve();

    expect(mineAgendaDragArmed(container)).toBe(false);

    // The retry: the chunk is reachable now, and nothing about the first
    // attempt stands in the way — no `ARMING` promise left behind, no
    // `TEARDOWN` entry to return early on.
    blocked = false;
    vi.resetModules();

    await arm(container, handlers({ onBlockMoving }));

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));

    expect(onBlockMoving).toHaveBeenCalledTimes(1);
  });

  it('a teardown taken BEFORE the import lands still disarms — nothing binds when it arrives', async () => {
    const { container, canvas1, blockChip } = fixture();
    const onBlockMoving = vi.fn();

    document.elementFromPoint = () => canvas1;

    // Same tick as the arm: `web/drag/engine.ts` cannot have landed yet, so this is the
    // teardown of an engine that does not exist — a host unmounted inside
    // the same frame it mounted in.
    const teardown = armMineAgendaDrag(container, handlers({ onBlockMoving }));

    teardown();

    await vi.waitFor(() => expect(drag.loads).toBe(1));
    await Promise.resolve();
    await Promise.resolve();

    expect(mineAgendaDragArmed(container)).toBe(false);

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));

    expect(onBlockMoving).not.toHaveBeenCalled();
  });

  it('and the container is left armable — a remount after that disarm gets a WORKING engine', async () => {
    const { container, canvas1, blockChip } = fixture();
    const onBlockMoving = vi.fn();

    document.elementFromPoint = () => canvas1;

    armMineAgendaDrag(container, handlers())();

    await vi.waitFor(() => expect(drag.loads).toBe(1));
    await Promise.resolve();
    await Promise.resolve();

    await arm(container, handlers({ onBlockMoving }));

    blockChip.dispatchEvent(pointerEvent('pointerdown', { clientY: 100 }));
    container.dispatchEvent(pointerEvent('pointermove', { clientY: 130 }));

    expect(onBlockMoving).toHaveBeenCalledTimes(1);
  });
});

it('refuses dragging a spanning all-day task even on its ending day', () => {
  const { bareChip } = fixture();
  bareChip.setAttribute('data-start', '2026-09-10');
  bareChip.setAttribute('data-due', '2026-09-12');
  const band = document.createElement('div');
  band.setAttribute('data-mine-agenda-band', '2026-09-12');
  band.append(bareChip);
  expect(mineAgendaMayMove(bareChip)).toBe(false);
});
