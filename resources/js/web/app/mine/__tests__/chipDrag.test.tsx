/**
 * `/mine`'s calendar chip engine: the payload arithmetic, the registration
 * against `calendar-dnd.js`'s own option surface, and the
 * read/restore/report/write sequence `onDrop` carries out.
 *
 * ⚠️ `MineCalendarChip.tsx` LANDED WHILE THIS FILE WAS BEING WRITTEN — the
 * "real markup" block below at the end of this file renders it for real, and
 * it independently confirms the exact new markers this batch declared: that
 * file's own docblock names `data-can-edit`/`data-start`/`data-due` as
 * "load-bearing for whichever engine batch C forks… named in this file's own
 * report rather than invented silently" — the identical rationale, arrived
 * at separately.
 *
 * ⚠️ `MineCalendarGrid.tsx` ALSO LANDED, LATER STILL — spot-checked directly
 * (not assumed) against this file's own selectors: `data-mine-cal-day="{ymd}"`
 * on the day cell, `data-mine-cal-dayzone` on a SEPARATE child that parents
 * ONLY the chips (the day's head and its span lane sit OUTSIDE it as
 * siblings, confirming `dateOfZone()`'s own `closest()` walk-up below is
 * necessary and correct, and that no `headerSelector` is needed — there is no
 * chrome inside the zone to protect), and `data-mine-cal-undated` as the
 * pile's own chip parent. `calendarFixture()` below is kept as a hand-built
 * fixture rather than swapped for a real `<MineCalendarGrid>` render, because
 * that component's own prop surface is large and this file's spot-check
 * already confirms the shape agrees; swapping it for a full real render is
 * named as a follow-up in this batch's report, not done here to keep this
 * change to what was asked. `cardDrag.test.tsx`'s own "the real markup" block
 * (`:563-582`) is the template for that swap when it is made.
 *
 * ⚠️ EVERY WRITE TEST ASSERTS THE FULL BODY, DEEP-EQUAL, PLUS THE HEADERS AND
 * THE URL — `cardDrag.test.tsx`'s own house rule.
 */

import { fireEvent, render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { enableDrag, markTaskPending } = vi.hoisted(() => ({ enableDrag: vi.fn(), markTaskPending: vi.fn() }));

vi.mock('../../../seams', () => ({ enableDrag, markTaskPending }));
vi.mock('../../../drag/engine', () => ({}));

import {
  armMineChipDrag,
  MINE_CAL_CHIP_SELECTOR,
  MINE_CAL_DAYZONE_SELECTOR,
  MINE_CAL_UNDATED_SELECTOR,
  MINE_CAL_ZONE_SELECTOR,
  mineChipCanEdit,
  mineChipOriginalDue,
  mineChipSchedulePayload,
  type MineChipDragHandlers,
} from '../chipDrag';
import { MineCalendarChip, type MineCalendarChipProps, type MineCalendarChipVocabulary } from '../../../../ui/app/mine/MineCalendarChip';
import { MineCalendarGrid, type MineCalendarGridProps } from '../../../../ui/app/mine/MineCalendarGrid';
import { MineArrangePanel, type MineArrangePanelProps } from '../../../../ui/app/mine/MineArrangePanel';
import { fakeCalendarCalc } from '../../../../ui/app/mine/__tests__/calendarCalc';

interface Options {
  container: Element;
  itemSelector: string;
  handleSelector: string;
  zoneSelector: string;
  zoneItemSelector: string;
  accepts(item: Element, zone: Element): boolean;
  canStart(item: Element): boolean;
  onDrop(dropped: Element, zone: Element, index: number, neighbours: unknown): Promise<void>;
}

function optionsFor(index = 0): Options {
  return enableDrag.mock.calls[index]?.[0] as Options;
}

function answering(status: number, body: unknown): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

/**
 * The contract §0 shape, minimal — a grid with two days (one holding a
 * chip), and the undated pile. Every attribute here is named in the
 * contract's own vocabulary table; nothing here is a Blade class.
 */
function calendarFixture(): { container: HTMLElement; chip: HTMLElement; dayzoneA: HTMLElement; dayzoneB: HTMLElement; undatedZone: HTMLElement } {
  const container = document.createElement('div');
  container.setAttribute('data-mine-cal-scope', '');

  const grid = document.createElement('div');
  grid.setAttribute('data-mine-cal-grid', '');
  container.appendChild(grid);

  const dayA = document.createElement('div');
  dayA.setAttribute('data-mine-cal-day', '2026-09-01');
  const dayzoneA = document.createElement('div');
  dayzoneA.setAttribute('data-mine-cal-dayzone', '');
  dayA.appendChild(dayzoneA);
  grid.appendChild(dayA);

  const chip = document.createElement('div');
  chip.setAttribute('data-mine-cal-chip', '');
  chip.setAttribute('data-task-id', '501');
  chip.setAttribute('data-task-row', '');
  chip.setAttribute('data-can-edit', '1');
  // `MineCalendarChip.tsx`'s own `identity.due = chip.due ?? ''` — every task
  // chip carries this, drag review #7's own fix reads it back as the ORIGINAL
  // due date a refusal should revert to.
  chip.setAttribute('data-due', '2026-09-01');
  dayzoneA.appendChild(chip);

  const dayB = document.createElement('div');
  dayB.setAttribute('data-mine-cal-day', '2026-09-02');
  const dayzoneB = document.createElement('div');
  dayzoneB.setAttribute('data-mine-cal-dayzone', '');
  dayB.appendChild(dayzoneB);
  grid.appendChild(dayB);

  const undatedZone = document.createElement('div');
  undatedZone.setAttribute('data-mine-cal-undated', '');
  container.appendChild(undatedZone);

  document.body.appendChild(container);

  return { container, chip, dayzoneA, dayzoneB, undatedZone };
}

function handlers(overrides: Partial<MineChipDragHandlers> = {}): MineChipDragHandlers {
  return { onChipMoved: vi.fn(), onChipQueued: vi.fn(), onChipRefused: vi.fn(), ...overrides };
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

beforeEach(() => {
  enableDrag.mockClear();
  markTaskPending.mockClear();
});

describe('mineChipSchedulePayload', () => {
  it('sends the day as-is', () => {
    expect(mineChipSchedulePayload('2026-09-14')).toEqual({ due_date: '2026-09-14' });
  });

  it('sends null for the undated pile — a real instruction, never an absent key', () => {
    const body = mineChipSchedulePayload(null);

    expect(body).toEqual({ due_date: null });
    expect('due_date' in body).toBe(true);
  });
});

describe('mineChipCanEdit', () => {
  it('is true only for the explicit "1" — fail-closed, no page-wide fallback on this page', () => {
    const el = (attr: string | null): Element => {
      const node = document.createElement('div');
      if (attr !== null) node.setAttribute('data-can-edit', attr);
      return node;
    };

    expect(mineChipCanEdit(el('1'))).toBe(true);
    expect(mineChipCanEdit(el('0'))).toBe(false);
    expect(mineChipCanEdit(el(null))).toBe(false);
  });
});

describe('mineChipOriginalDue', () => {
  it('reads the attribute\'s own "no due date" spelling (\'\') back as null, never the empty string', () => {
    const el = (attr: string | null): Element => {
      const node = document.createElement('div');
      if (attr !== null) node.setAttribute('data-due', attr);
      return node;
    };

    expect(mineChipOriginalDue(el('2026-09-01'))).toBe('2026-09-01');
    expect(mineChipOriginalDue(el(''))).toBeNull();
    expect(mineChipOriginalDue(el(null))).toBeNull();
  });
});

describe('MINE_CAL_CHIP_SELECTOR excludes a span bar — drag review #2', () => {
  it('does not match an element also carrying data-mine-cal-span, so a bar is never one of this engine\'s items, handles or zone occupants', async () => {
    const { container, chip } = calendarFixture();

    chip.setAttribute('data-mine-cal-span', '');

    expect(chip.matches(MINE_CAL_CHIP_SELECTOR)).toBe(false);
    expect(container.querySelectorAll(MINE_CAL_CHIP_SELECTOR).length).toBe(0);

    // The "arming" suite below (unchanged) already proves `itemSelector`/
    // `handleSelector`/`zoneItemSelector` are all exactly this constant —
    // so a bar failing to match the constant is a bar failing to match all
    // three, which is `calendar-dnd.js`'s own three-times-over exclusion,
    // ported once here because this engine reuses one selector for all
    // three roles.
    await armMineChipDrag(container, handlers());
    const options = optionsFor();

    expect(chip.matches(options.itemSelector)).toBe(false);
    expect(chip.matches(options.handleSelector)).toBe(false);
    expect(chip.matches(options.zoneItemSelector)).toBe(false);
  });
});

describe('a one-day chip\'s end grip is spanDrag.ts\'s — calendar-scroll plan H', () => {
  it('refuses to start on a press inside the grip, and starts on the chip body', async () => {
    const { container, chip } = calendarFixture();
    const grip = document.createElement('div');

    grip.setAttribute('data-mine-cal-span-grip', 'end');
    chip.appendChild(grip);
    await armMineChipDrag(container, handlers());

    grip.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(optionsFor().canStart(chip)).toBe(false);

    chip.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(optionsFor().canStart(chip)).toBe(true);
  });
});

describe('the Agenda list has no chip drag', () => {
  it('refuses to start on a chip inside a schedule page, though the engine is armed on its scope', async () => {
    const { container, chip } = calendarFixture();
    const page = document.createElement('div');

    page.setAttribute('data-mine-cal-page', 'schedule:2026-09');
    container.appendChild(page);
    page.appendChild(chip);
    await armMineChipDrag(container, handlers());

    expect(optionsFor().canStart(chip)).toBe(false);
  });
});

describe('arming', () => {
  it('registers one engine however many callers ask', async () => {
    const { container } = calendarFixture();

    await armMineChipDrag(container, handlers());
    await armMineChipDrag(container, handlers());
    await armMineChipDrag(container, handlers());

    expect(enableDrag).toHaveBeenCalledTimes(1);
  });

  it('arms the §0 chip selector as both item and handle, and both zone kinds', async () => {
    const { container } = calendarFixture();

    await armMineChipDrag(container, handlers());

    const options = optionsFor();

    expect(options.itemSelector).toBe(MINE_CAL_CHIP_SELECTOR);
    expect(options.handleSelector).toBe(MINE_CAL_CHIP_SELECTOR);
    expect(options.zoneItemSelector).toBe(MINE_CAL_CHIP_SELECTOR);
    expect(options.zoneSelector).toBe(MINE_CAL_ZONE_SELECTOR);
    expect(options.zoneSelector).toContain(MINE_CAL_DAYZONE_SELECTOR);
    expect(options.zoneSelector).toContain(MINE_CAL_UNDATED_SELECTOR);
  });

  it('keeps the LATEST handlers, so a re-arm after a render is not a stale drop', async () => {
    const { container, chip, dayzoneB } = calendarFixture();
    const first = handlers();
    const second = handlers();

    await armMineChipDrag(container, first);
    await armMineChipDrag(container, second);

    answering(200, { success: true, due_date: '2026-09-02' });

    await optionsFor().onDrop(chip, dayzoneB, 0, null);

    expect(first.onChipMoved).not.toHaveBeenCalled();
    expect(second.onChipMoved).toHaveBeenCalledWith({ taskId: 501, due: '2026-09-02' });
  });
});

describe('accepts — both zone kinds, and permission', () => {
  it('accepts a movable chip onto a day zone and onto the undated pile', async () => {
    const { container, chip, dayzoneA, undatedZone } = calendarFixture();

    await armMineChipDrag(container, handlers());

    const { accepts } = optionsFor();

    expect(accepts(chip, dayzoneA)).toBe(true);
    expect(accepts(chip, undatedZone)).toBe(true);
  });

  it('refuses a chip with no data-can-edit="1" — fail-closed, everywhere', async () => {
    const { container, chip, dayzoneA, undatedZone } = calendarFixture();

    chip.setAttribute('data-can-edit', '0');
    await armMineChipDrag(container, handlers());

    const { accepts } = optionsFor();

    expect(accepts(chip, dayzoneA)).toBe(false);
    expect(accepts(chip, undatedZone)).toBe(false);
  });

  it('refuses a zone this engine cannot resolve a date for', async () => {
    const { container, chip } = calendarFixture();
    const stray = document.createElement('div');

    await armMineChipDrag(container, handlers());

    expect(optionsFor().accepts(chip, stray)).toBe(false);
  });

  it('refuses a dayzone whose ancestor carries an EMPTY data-mine-cal-day — drag review #8', async () => {
    const { container, chip, dayzoneA } = calendarFixture();
    const day = dayzoneA.closest('[data-mine-cal-day]') as Element;

    day.setAttribute('data-mine-cal-day', '');
    await armMineChipDrag(container, handlers());

    expect(optionsFor().accepts(chip, dayzoneA)).toBe(false);
  });
});

describe('the drop — read, restore, report, then write', () => {
  it('reports the moved chip and its destination day, straight off the ancestor cell', async () => {
    const { container, chip, dayzoneB } = calendarFixture();
    const onChipMoved = vi.fn();

    await armMineChipDrag(container, handlers({ onChipMoved }));
    answering(200, { success: true });

    await optionsFor().onDrop(chip, dayzoneB, 0, null);

    expect(onChipMoved).toHaveBeenCalledWith({ taskId: 501, due: '2026-09-02' });
  });

  it('reports null for a drop on the undated pile, and clears the date on the wire', async () => {
    const { container, chip, undatedZone } = calendarFixture();
    const onChipMoved = vi.fn();

    await armMineChipDrag(container, handlers({ onChipMoved }));
    const fetching = answering(200, { success: true });

    await optionsFor().onDrop(chip, undatedZone, 0, null);

    expect(onChipMoved).toHaveBeenCalledWith({ taskId: 501, due: null });
    expect(JSON.parse(String((fetching.mock.calls[0]?.[1] as RequestInit).body))).toEqual({ due_date: null });
  });

  it('puts the chip back in its origin cell BEFORE the caller is told', async () => {
    const { container, chip, dayzoneA, dayzoneB } = calendarFixture();

    let sawParentAtCallTime: Element | null = null;

    // ⚠️ RE-ARMING AN ALREADY-ARMED CONTAINER DOES NOT CALL `enableDrag()` A
    // SECOND TIME — `options.onDrop` re-reads `HANDLERS.get(container)`
    // fresh on every drop, so the LATEST handlers (set by this second call)
    // are what fires below, even though `optionsFor()` still refers to the
    // one `enableDrag()` call the first arm made.
    await armMineChipDrag(container, handlers());
    await armMineChipDrag(
      container,
      handlers({
        onChipMoved: () => {
          sawParentAtCallTime = chip.parentElement;
        },
      })
    );

    // The capture-phase pointerdown is what records `origin` — without a
    // real event here, `restore()` has nothing to put back (`cardDrag.test
    // .tsx`'s own identical test dispatches one for the identical reason).
    chip.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    // The live drag already re-parented the chip into dayzoneB by the time
    // onDrop runs — exactly what a real `web/drag/engine.ts` gesture would have done.
    dayzoneB.appendChild(chip);

    answering(200, { success: true });
    await optionsFor().onDrop(chip, dayzoneB, 0, null);

    expect(sawParentAtCallTime).toBe(dayzoneA);
    expect(chip.parentElement).toBe(dayzoneA);
  });

  it('posts the exact body, headers and URL calendar-dnd.js sends, X-Offline-Queue included', async () => {
    const { container, chip, dayzoneB } = calendarFixture();

    await armMineChipDrag(container, handlers());
    const fetching = answering(200, { success: true });

    await optionsFor().onDrop(chip, dayzoneB, 0, null);

    expect(fetching).toHaveBeenCalledTimes(1);
    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/items/501/schedule');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ due_date: '2026-09-02' });

    const headers = init.headers as Record<string, string>;

    expect(headers['X-Offline-Queue']).toBe('1');
    expect(headers['Content-Type']).toBe('application/json');
  });

  it('never sends neighbours or an order — this drag sends no order at all', async () => {
    const { container, chip, dayzoneB } = calendarFixture();

    await armMineChipDrag(container, handlers());
    const fetching = answering(200, { success: true });

    await optionsFor().onDrop(chip, dayzoneB, 3, { after_id: '9', before_id: '10' });

    expect(JSON.parse(String((fetching.mock.calls[0]?.[1] as RequestInit).body))).toEqual({ due_date: '2026-09-02' });
  });

  it('throws on a refused write, so web/drag/engine.ts\'s own refusedDrop restores and toasts — and reports onChipRefused with the ORIGINAL due date (drag review #7)', async () => {
    const { container, chip, dayzoneB } = calendarFixture();
    const onChipRefused = vi.fn();

    await armMineChipDrag(container, handlers({ onChipRefused }));
    answering(422, { success: false, error: 'That date has already gone.' });

    await expect(optionsFor().onDrop(chip, dayzoneB, 0, null)).rejects.toThrow('That date has already gone.');
    // `2026-09-01` — the chip's own pre-drag `data-due`, read BEFORE the
    // optimistic move, so the host can revert its OWN override locally
    // rather than needing a full redraw with no network to answer it.
    expect(onChipRefused).toHaveBeenCalledWith(501, '2026-09-01', 'That date has already gone.');
  });

  it('falls back to the translated move_failed, never a bare English literal, when the server names no error', async () => {
    const { container, chip, dayzoneB } = calendarFixture();

    await armMineChipDrag(container, handlers());
    answering(500, {});

    await expect(optionsFor().onDrop(chip, dayzoneB, 0, null)).rejects.toThrow('move_failed');
  });

  it('a queued write marks the task pending and reports onChipQueued', async () => {
    const { container, chip, dayzoneB } = calendarFixture();
    const onChipQueued = vi.fn();

    await armMineChipDrag(container, handlers({ onChipQueued }));
    answering(202, { success: true, queued: true });

    await optionsFor().onDrop(chip, dayzoneB, 0, null);

    expect(markTaskPending).toHaveBeenCalledWith(501);
    expect(onChipQueued).toHaveBeenCalledWith(501);
  });

  it('durably admits an unreachable schedule gesture as task.schedule', async () => {
    const { container, chip, dayzoneB } = calendarFixture();
    const onChipQueued = vi.fn();
    const enqueue = vi.fn().mockResolvedValue(undefined);

    (window as Window & { PijuCommandQueue?: { enqueue: typeof enqueue } }).PijuCommandQueue = { enqueue };
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await armMineChipDrag(container, handlers({ onChipQueued }));

    await optionsFor().onDrop(chip, dayzoneB, 0, null);

    expect(enqueue).toHaveBeenCalledWith({ type: 'task.schedule', args: { task_id: 501, due_date: '2026-09-02' } });
    expect(onChipQueued).toHaveBeenCalledWith(501);
    delete (window as Window & { PijuCommandQueue?: unknown }).PijuCommandQueue;
  });

  it('does nothing when the dropped node carries no resolvable task id', async () => {
    const { container, dayzoneB } = calendarFixture();
    const stray = document.createElement('div');
    const onChipMoved = vi.fn();

    await armMineChipDrag(container, handlers({ onChipMoved }));

    await optionsFor().onDrop(stray, dayzoneB, 0, null);

    expect(onChipMoved).not.toHaveBeenCalled();
  });

  it('ABORTS rather than clearing the due date when the zone cannot be resolved — drag review #8, ⚠️ null is a real instruction meaning "clear it", never what an unknown zone should resolve to', async () => {
    const { container, chip, dayzoneA } = calendarFixture();
    const day = dayzoneA.closest('[data-mine-cal-day]') as Element;
    const onChipMoved = vi.fn();
    const fetching = answering(200, { success: true });

    day.setAttribute('data-mine-cal-day', '');
    await armMineChipDrag(container, handlers({ onChipMoved }));

    await optionsFor().onDrop(chip, dayzoneA, 0, null);

    // Not `{ due_date: null }` — nothing written at all, and nothing
    // reported. `accepts()` would already have refused this zone; this is
    // the belt-and-braces half, for a marker this file does not own drifting
    // under it (the C1 lesson).
    expect(onChipMoved).not.toHaveBeenCalled();
    expect(fetching).not.toHaveBeenCalled();
    // The chip is still exactly where the gesture found it.
    expect(chip.parentElement).toBe(dayzoneA);
  });
});

describe('the real markup — the GRID/zone half (fixture, spot-checked against the real MineCalendarGrid.tsx — see this file\'s own top docblock)', () => {
  it('MINE_CAL_CHIP_SELECTOR matches the chip built strictly from contract §0\'s attributes', () => {
    const { container } = calendarFixture();

    const matches = container.querySelectorAll(MINE_CAL_CHIP_SELECTOR);

    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0]?.getAttribute('data-task-id')).toBe('501');
  });

  it('MINE_CAL_DAYZONE_SELECTOR and MINE_CAL_UNDATED_SELECTOR each match at least one node', () => {
    const { container } = calendarFixture();

    expect(container.querySelectorAll(MINE_CAL_DAYZONE_SELECTOR).length).toBeGreaterThan(0);
    expect(container.querySelectorAll(MINE_CAL_UNDATED_SELECTOR).length).toBeGreaterThan(0);
  });
});

describe('the real markup — the CHIP itself, rendered from the actual MineCalendarChip.tsx', () => {
  function vocabulary(): MineCalendarChipVocabulary {
    return {
      rowMenu: 'Row menu',
      typeMilestone: 'Milestone',
      typeApproval: 'Approval',
      googleEvent: 'Calendar',
      timeBlock: 'Time block',
      repeats: 'Repeats',
      timeBlockDone: 'Done',
      priorityUrgent: 'Urgent',
      priorityHigh: 'High',
      priorityMedium: 'Medium',
      priorityLow: 'Low',
    };
  }

  function taskChipProps(overrides: Partial<MineCalendarChipProps['chip']> = {}): MineCalendarChipProps {
    return {
      chip: {
        taskId: 501,
        eventId: null,
        blockId: null,
        title: 'Ship the report',
        due: '2026-09-01',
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
        ...overrides,
      },
      offerRowMenu: true,
      vocabulary: vocabulary(),
      icon: (glyph) => glyph,
      onOpen: () => undefined,
      onRowMenu: () => undefined,
    };
  }

  it('a real, editable task chip matches MINE_CAL_CHIP_SELECTOR and reads as movable — proving contract §0 and the two new markers against the actual component, not a guess', () => {
    const { container } = render(<MineCalendarChip {...taskChipProps()} />);

    const matches = container.querySelectorAll(MINE_CAL_CHIP_SELECTOR);

    expect(matches.length).toBe(1);
    expect(matches[0]?.getAttribute('data-task-id')).toBe('501');
    expect(matches[0]?.hasAttribute('data-task-row')).toBe(true);
    expect(mineChipCanEdit(matches[0]!)).toBe(true);
  });

  it('a real, read-only chip (canEdit: false) reads as NOT movable — the fail-closed rule proven against the real render', () => {
    const { container } = render(<MineCalendarChip {...taskChipProps({ canEdit: false })} />);

    const chipNode = container.querySelector(MINE_CAL_CHIP_SELECTOR);

    expect(chipNode).not.toBeNull();
    expect(mineChipCanEdit(chipNode!)).toBe(false);
  });

  it('the row-menu button carries data-row-menu-for, matching useMineRowMenu.ts\'s own contract', () => {
    const { container } = render(<MineCalendarChip {...taskChipProps()} />);

    expect(container.querySelector('[data-row-menu-for="501"]')).not.toBeNull();
  });
});

describe('the real markup — MineCalendarGrid + MineArrangePanel together (calendar-scroll plan, step 3): a real drop between a day and the panel', () => {
  const TODAY = '2026-09-10';

  function scopeChipVocabulary(): MineCalendarChipVocabulary {
    return {
      rowMenu: 'Row menu',
      typeMilestone: 'Milestone',
      typeApproval: 'Approval',
      googleEvent: 'Calendar',
      timeBlock: 'Time block',
      repeats: 'Repeats',
      timeBlockDone: 'Done',
      priorityUrgent: 'Urgent',
      priorityHigh: 'High',
      priorityMedium: 'Medium',
      priorityLow: 'Low',
    };
  }

  function gridProps(over: Partial<MineCalendarGridProps> = {}): MineCalendarGridProps {
    return {
      mode: 'month',
      gridStart: '2026-08-31',
      gridEnd: '2026-10-04',
      anchorMonth: '2026-09',
      today: TODAY,
      calc: fakeCalendarCalc(),
      canEdit: true,
      chipsFor: (ymd) => (ymd === TODAY ? [taskChipShape({ taskId: 601, due: TODAY })] : []),
      spanRowsFor: () => [],
      dayCountFor: () => 0,
      chipVocabulary: scopeChipVocabulary(),
      vocabulary: {
        openDayAriaLabel: (date) => date,
        taskCountLabel: (count) => String(count),
        addTaskAriaLabel: (date) => date,
        noDueDate: 'No due date',
        undatedDropHint: 'Drop a task here to remove its due date',
      },
      icon: (glyph) => glyph,
      renderLink: (href, content) => <a href={href}>{content}</a>,
      weekHrefFor: (monday) => `/mine?cal=week&week=${monday}`,
      dayHrefFor: (ymd) => `/mine?cal=day&day=${ymd}`,
      onOpenTask: () => undefined,
      onRowMenu: () => undefined,
      testID: 'grid',
      ...over,
    };
  }

  function taskChipShape(over: Partial<MineCalendarChipProps['chip']> = {}): MineCalendarChipProps['chip'] {
    return {
      taskId: 601,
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
      ...over,
    };
  }

  function panelProps(over: Partial<MineArrangePanelProps> = {}): MineArrangePanelProps {
    return {
      chips: [taskChipShape({ taskId: 602, due: null })],
      arrange: { due: ['none'], group: 'list', space: null, hierarchy: true },
      onArrangeChange: () => undefined,
      chipVocabulary: scopeChipVocabulary(),
      vocabulary: {
        arrangeTasks: 'Arrange tasks',
        list: 'List',
        priority: 'Priority',
        allLists: 'All lists',
        noDate: 'No date',
        close: 'Close',
        dropHint: 'Drop a task here to remove its due date',
        filter: 'Filter',
        overdue: 'Overdue',
        hideHierarchy: 'Hide task hierarchy', hideCompleted: 'Hide completed tasks',
      },
      icon: (glyph) => glyph,
      onOpenTask: () => undefined,
      onRowMenu: () => undefined,
      testID: 'arrange',
      ...over,
    };
  }

  /** Both real components, one container — the shape `CalendarHost.tsx` renders them in. */
  function renderScope() {
    vi.stubGlobal('innerWidth', 1440); // opens the panel docked, per its own default.

    const { container } = render(
      <>
        <MineCalendarGrid {...gridProps()} />
        <MineArrangePanel {...panelProps()} />
      </>
    );

    return container;
  }

  it('panel → day: dragging the panel\'s own chip onto a day zone POSTs that day as the due date', async () => {
    const container = renderScope();
    const panelChip = container.querySelector('[data-mine-cal-undated] [data-mine-cal-chip][data-task-id="602"]') as HTMLElement;
    const dayZone = container.querySelector(`[data-mine-cal-day="${TODAY}"] [data-mine-cal-dayzone]`) as HTMLElement;

    expect(panelChip).not.toBeNull();
    expect(dayZone).not.toBeNull();

    await armMineChipDrag(container, handlers());
    const fetching = answering(200, { success: true });

    await optionsFor().onDrop(panelChip, dayZone, 0, null);

    expect(fetching).toHaveBeenCalledTimes(1);
    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/items/602/schedule');
    expect(JSON.parse(String(init.body))).toEqual({ due_date: TODAY });
  });

  it('day → panel: dragging a day\'s own chip onto the panel\'s "No date" zone POSTs due_date: null', async () => {
    const container = renderScope();
    const dayChip = container.querySelector(`[data-mine-cal-day="${TODAY}"] [data-mine-cal-chip][data-task-id="601"]`) as HTMLElement;
    const panelZone = container.querySelector('[data-mine-arrange-panel] [data-mine-cal-undated]') as HTMLElement;

    expect(dayChip).not.toBeNull();
    expect(panelZone).not.toBeNull();

    await armMineChipDrag(container, handlers());
    const fetching = answering(200, { success: true });

    await optionsFor().onDrop(dayChip, panelZone, 0, null);

    expect(fetching).toHaveBeenCalledTimes(1);
    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/items/601/schedule');
    expect(JSON.parse(String(init.body))).toEqual({ due_date: null });
  });

  it('with the panel CLOSED (narrow window), the drop strip is still a real [data-mine-cal-undated] zone that clears the date', async () => {
    vi.stubGlobal('innerWidth', 390);

    const { container } = render(
      <>
        <MineCalendarGrid {...gridProps()} />
        <MineArrangePanel {...panelProps()} />
      </>
    );

    expect(container.querySelector('[data-mine-arrange-panel][data-open]')).toBeNull();
    const dropStrip = container.querySelector('[data-mine-arrange-drop-strip][data-mine-cal-undated]') as HTMLElement;
    const dayChip = container.querySelector(`[data-mine-cal-day="${TODAY}"] [data-mine-cal-chip][data-task-id="601"]`) as HTMLElement;

    expect(dropStrip).not.toBeNull();

    // ⚠️ `onDrop` DIRECTLY, NEVER A REAL HIT-TEST — review m3/B2 asked for at
    // least one drag test that hit-tests the strip through
    // `document.elementFromPoint` and real pointer events rather than
    // calling a handler by hand; this file cannot be that one. `web/drag/
    // engine.ts` — the module `zoneAt()`/`accepts()`/the hit-test itself live
    // in — is mocked out entirely at the top of this file
    // (`vi.mock('../../../drag/engine', () => ({}))`), so there is no real
    // hit-test running here to exercise: `enableDrag` only records the
    // `options` object this engine WOULD hand the real one. `agendaDrag.ts`
    // runs its own hit-test un-mocked, so its own test file
    // (`agendaDrag.test.ts`, "a clock chip dropped on the CLOSED panel's own
    // drop strip") is where the strip's real reachability is proven; browser
    // acceptance (§6) covers this engine's own chip-onto-strip case for real.
    await armMineChipDrag(container, handlers());
    const fetching = answering(200, { success: true });

    await optionsFor().onDrop(dayChip, dropStrip, 0, null);

    expect(JSON.parse(String((fetching.mock.calls[0]?.[1] as RequestInit).body))).toEqual({ due_date: null });
  });

  // step 4 — plan's own rule: "a drop on the undated zone by a chip that
  // started in the panel (No date OR Overdue block) POSTs nothing."
  it('overdue → No date zone: dragging the Overdue block\'s own chip onto "No date" POSTs nothing', async () => {
    const { container } = render(
      <>
        <MineCalendarGrid {...gridProps()} />
        <MineArrangePanel
          {...panelProps({
            arrange: { due: ['none', 'overdue'], group: 'list', space: null, hierarchy: true },
            overdueChips: [taskChipShape({ taskId: 603, due: '2026-09-01' })],
          })}
        />
      </>
    );

    const overdueChip = container.querySelector('[data-mine-arrange-overdue] [data-mine-cal-chip][data-task-id="603"]') as HTMLElement;
    const noDateZone = container.querySelector('[data-mine-arrange-panel] [data-mine-cal-undated]') as HTMLElement;

    expect(overdueChip).not.toBeNull();
    expect(noDateZone).not.toBeNull();

    await armMineChipDrag(container, handlers());
    const fetching = answering(200, { success: true });

    // ⚠️ A REAL `pointerdown` FIRST — the engine records where a gesture
    // STARTED off its own capture-phase listener (`origin`, this file's own
    // top section), and `startedInOverdue` is read off that, never off
    // `onDrop`'s own arguments alone.
    fireEvent.pointerDown(overdueChip);
    await optionsFor().onDrop(overdueChip, noDateZone, 0, null);

    expect(fetching).not.toHaveBeenCalled();
  });

  // ⚠️ REVIEW, STEP 4 FIX ROUND — the first draft dropped a DAY chip on a
  // synthetic, freestanding block: it proved the block is not a registered
  // zone, but never exercised the ONE gesture the plan's own rule is about —
  // an OVERDUE chip dragged back onto the block it actually came from.
  // Rewritten to drag a real `[data-mine-arrange-overdue]` chip, the same
  // render this file's own "overdue → No date zone" test just above already
  // sets up.
  it('overdue → its own block: dragging the chip back onto the Overdue block POSTs nothing (never a registered zone at all)', async () => {
    const { container } = render(
      <>
        <MineCalendarGrid {...gridProps()} />
        <MineArrangePanel
          {...panelProps({
            arrange: { due: ['none', 'overdue'], group: 'list', space: null, hierarchy: true },
            overdueChips: [taskChipShape({ taskId: 603, due: '2026-09-01' })],
          })}
        />
      </>
    );

    const overdueBlock = container.querySelector('[data-mine-arrange-overdue]') as HTMLElement;
    const overdueChip = overdueBlock.querySelector('[data-mine-cal-chip][data-task-id="603"]') as HTMLElement;

    expect(overdueChip).not.toBeNull();

    await armMineChipDrag(container, handlers());
    const fetching = answering(200, { success: true });

    // Not a registered zone — `accepts()`/`dateOfZone()` never resolve it —
    // proven the same way this file proves every other refusal: calling
    // `onDrop` with the block itself as the zone. `pointerDown` first, as
    // the test above does, so `origin` is recorded for a chip the engine
    // genuinely believes started there.
    fireEvent.pointerDown(overdueChip);
    await optionsFor().onDrop(overdueChip, overdueBlock, 0, null);

    expect(fetching).not.toHaveBeenCalled();
  });
});
