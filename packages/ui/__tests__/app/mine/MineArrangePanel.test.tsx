/**
 * `MineArrangePanel` — the Arrange panel that replaces the calendar's inline
 * "No due date" pile (calendar-scroll plan, decision E, steps 3 and 4).
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  arrangeSpaceOptions,
  groupArrangeChips,
  MineArrangePanel,
  orderArrangeHierarchy,
  type MineArrangeFilter,
  type MineArrangePanelVocabulary,
} from '../../../components/app/mine/MineArrangePanel';
import type { MineCalendarChipShape, MineCalendarChipVocabulary } from '../../../components/app/mine/MineCalendarChip';

afterEach(() => vi.unstubAllGlobals());

const icon = (glyph: string): React.ReactNode => glyph;

function chipVocabulary(): MineCalendarChipVocabulary {
  return {
    rowMenu: 'More actions',
    typeMilestone: 'Milestone',
    typeApproval: 'Approval',
    googleEvent: 'Calendar',
    timeBlock: 'Time block',
    repeats: 'Repeat',
    timeBlockDone: 'Completed',
    priorityUrgent: 'Urgent',
    priorityHigh: 'High',
    priorityMedium: 'Medium',
    priorityLow: 'Low',
  };
}

function vocabulary(): MineArrangePanelVocabulary {
  return {
    arrangeTasks: 'Arrange tasks',
    arrange: 'Arrange',
    list: 'List',
    priority: 'Priority',
    allLists: 'All lists',
    noDate: 'No date',
    close: 'Close',
    dropHint: 'Drop a task here to remove its due date',
    filter: 'Filter',
    overdue: 'Overdue',
    hideHierarchy: 'Hide task hierarchy', hideCompleted: 'Hide completed tasks',
  };
}

function arrange(over: Partial<MineArrangeFilter> = {}): MineArrangeFilter {
  return { due: ['none'], group: 'list', space: null, hierarchy: true, ...over };
}

function chip(over: Partial<MineCalendarChipShape> = {}): MineCalendarChipShape {
  return {
    taskId: 1,
    eventId: null,
    blockId: null,
    title: 'Send the receipts',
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

function draw(over: Partial<React.ComponentProps<typeof MineArrangePanel>> = {}) {
  return render(
    <MineArrangePanel
      chips={[]}
      arrange={arrange()}
      onArrangeChange={vi.fn()}
      chipVocabulary={chipVocabulary()}
      vocabulary={vocabulary()}
      icon={icon}
      onOpenTask={vi.fn()}
      onRowMenu={vi.fn()}
      testID="arrange"
      {...over}
    />
  );
}

describe('open/closed — the width-based default (disclosed simplification)', () => {
  it('opens docked at a wide window and draws the "No date" zone with a real data-task-id chip', () => {
    vi.stubGlobal('innerWidth', 1440);
    const { container } = draw({ chips: [chip({ taskId: 9 })] });

    expect(screen.getByTestId('arrange').hasAttribute('data-open')).toBe(true);
    const zone = container.querySelector('[data-mine-cal-undated]');
    expect(zone).not.toBeNull();
    expect(zone?.querySelector('[data-mine-cal-chip][data-task-id="9"]')).not.toBeNull();
  });

  it('closes by default at a narrow window and draws the toggle plus a permanent drop strip carrying the same zone marker', () => {
    vi.stubGlobal('innerWidth', 390);
    const { container } = draw();

    expect(screen.queryByTestId('arrange')?.hasAttribute('data-open')).toBe(false);
    expect(screen.getByTestId('arrange-toggle')).toBeTruthy();
    expect(container.querySelector('[data-mine-cal-undated][data-mine-arrange-drop-strip]')).not.toBeNull();
  });

  it('the toggle opens the panel, and the head\'s close button closes it again', () => {
    vi.stubGlobal('innerWidth', 390);
    draw();

    fireEvent.click(screen.getByTestId('arrange-toggle'));
    expect(screen.getByTestId('arrange').hasAttribute('data-open')).toBe(true);

    fireEvent.click(screen.getByTestId('arrange-close'));
    expect(screen.queryByTestId('arrange')?.hasAttribute('data-open')).toBe(false);
  });

  it('the toggle carries aria-expanded', () => {
    vi.stubGlobal('innerWidth', 390);
    draw();

    expect(screen.getByTestId('arrange-toggle').getAttribute('aria-expanded')).toBe('false');
  });

  it('returns focus to the toggle when a CONTROLLED close lands (the host\'s own Escape listener, not just the ✕)', () => {
    const onToggleOpen = vi.fn();
    const { rerender } = draw({ open: true, onToggleOpen });

    fireEvent.click(screen.getByTestId('arrange-close'));
    expect(onToggleOpen).toHaveBeenCalled();

    rerender(
      <MineArrangePanel
        chips={[]}
        arrange={arrange()}
        onArrangeChange={vi.fn()}
        chipVocabulary={chipVocabulary()}
        vocabulary={vocabulary()}
        icon={icon}
        onOpenTask={vi.fn()}
        onRowMenu={vi.fn()}
        testID="arrange"
        open={false}
        onToggleOpen={onToggleOpen}
      />
    );

    expect(document.activeElement).toBe(screen.getByTestId('arrange-toggle'));
  });
});

describe('the "No date" zone — the same drop-zone marker chipDrag.ts/agendaDrag.ts already target', () => {
  it('parents every chip DIRECTLY on the zone, never through a wrapper (the single-group/flat branch)', () => {
    vi.stubGlobal('innerWidth', 1440);
    const { container } = draw({ chips: [chip({ taskId: 9 }), chip({ taskId: 10 })] });

    const zone = container.querySelector('[data-mine-cal-undated]') as HTMLElement;
    const chips = Array.from(zone.children).filter((node) => node.hasAttribute('data-mine-cal-chip'));
    expect(chips).toHaveLength(2);
  });

  it('parents every chip DIRECTLY on the zone in the MULTI-group branch too, group headings as siblings, never a wrapper around one group', () => {
    vi.stubGlobal('innerWidth', 1440);
    const { container } = draw({
      chips: [chip({ taskId: 9, context: 'Marketing' }), chip({ taskId: 10, context: 'Cotton' }), chip({ taskId: 11, context: 'Cotton' })],
    });

    const zone = container.querySelector('[data-mine-cal-undated]') as HTMLElement;
    const chipChildren = Array.from(zone.children).filter((node) => node.hasAttribute('data-mine-cal-chip'));
    const headingChildren = Array.from(zone.children).filter((node) => node.hasAttribute('data-mine-arrange-group-label'));

    expect(zone.children).toHaveLength(5);
    expect(chipChildren).toHaveLength(3);
    expect(headingChildren).toHaveLength(2);
  });

  it('still renders an empty, markerless zone when "No date" is unticked — a day chip can still be cleared onto it', () => {
    vi.stubGlobal('innerWidth', 1440);
    const { container } = draw({
      arrange: arrange({ due: ['overdue'] }),
      chips: [chip({ taskId: 9 })],
      overdueChips: [chip({ taskId: 20, due: '2026-09-01' })],
    });

    const zone = container.querySelector('[data-mine-cal-undated]') as HTMLElement;
    expect(zone).not.toBeNull();
    // The "No date" chip is not drawn — the filter is off — but the zone
    // itself is present and empty, carrying the same drop-strip marker the
    // closed panel uses.
    expect(zone.querySelector('[data-mine-cal-chip]')).toBeNull();
    expect(zone.hasAttribute('data-mine-arrange-drop-strip')).toBe(true);
  });
});

describe('grouping — groupArrangeChips', () => {
  it('"priority" groups strongest first and drops empty buckets', () => {
    const chips = [chip({ taskId: 1, priority: 'low' }), chip({ taskId: 2, priority: 'urgent' }), chip({ taskId: 3, priority: 'urgent' })];
    const groups = groupArrangeChips(chips, 'priority', chipVocabulary());

    expect(groups.map((g) => g.key)).toEqual(['urgent', 'low']);
    expect(groups[0].chips.map((c) => c.taskId)).toEqual([2, 3]);
  });

  it('"list" groups A→Z by the chip\'s own resolved context, contextless last with no heading', () => {
    const chips = [
      chip({ taskId: 1, context: 'Marketing' }),
      chip({ taskId: 2, context: 'Cotton' }),
      chip({ taskId: 3, context: null }),
    ];
    const groups = groupArrangeChips(chips, 'list', chipVocabulary());

    expect(groups.map((g) => g.label)).toEqual(['Cotton', 'Marketing', null]);
    expect(groups[2].chips.map((c) => c.taskId)).toEqual([3]);
  });

  it('draws a group heading in the DOM for each list when there is more than one', () => {
    vi.stubGlobal('innerWidth', 1440);
    const { container } = draw({ chips: [chip({ taskId: 1, context: 'Marketing' }), chip({ taskId: 2, context: 'Cotton' })] });

    const headings = Array.from(container.querySelectorAll('[data-mine-arrange-group-label]')).map((node) => node.textContent);
    expect(headings).toEqual(['Cotton', 'Marketing']);
  });
});

describe('hierarchy — orderArrangeHierarchy', () => {
  it('nests a child directly after its listed parent, indented, when hierarchy is on', () => {
    const chips = [chip({ taskId: 1, title: 'Parent' }), chip({ taskId: 2, title: 'Child', parentId: 1 })];
    const ordered = orderArrangeHierarchy(chips, true);

    expect(ordered.map((row) => [row.chip.taskId, row.indent])).toEqual([
      [1, false],
      [2, true],
    ]);
  });

  it('draws a chip top-level when its parentId names a task not among the listed chips', () => {
    const chips = [chip({ taskId: 2, title: 'Orphaned subtask', parentId: 999 })];
    const ordered = orderArrangeHierarchy(chips, true);

    expect(ordered).toEqual([{ chip: chips[0], indent: false }]);
  });

  // review — the first draft filed a grandchild under its own immediate
  // parent's `taskId`, which the render loop only ever reads for a TOP-LEVEL
  // chip; a three-level chain therefore drew the grandparent and its child
  // and silently dropped the grandchild. Every level nests one deep under
  // the same, nearest, LISTED ancestor with no listed parent of its own.
  it('nests a grandchild directly under the top-level ancestor, one level deep (never two)', () => {
    const chips = [
      chip({ taskId: 1, title: 'Grandparent' }),
      chip({ taskId: 2, title: 'Parent', parentId: 1 }),
      chip({ taskId: 3, title: 'Grandchild', parentId: 2 }),
    ];
    const ordered = orderArrangeHierarchy(chips, true);

    expect(ordered.map((row) => [row.chip.taskId, row.indent])).toEqual([
      [1, false],
      [2, true],
      [3, true],
    ]);
  });

  // review — a chain a reader's own edits turned into a loop (each names the
  // other as its parent) has no top-level ancestor to nest under at all; the
  // walk must terminate rather than loop forever, and every chip on it is
  // emitted top-level, at the end, rather than dropped.
  it('emits every chip on a parent/child cycle top-level, at the end, rather than looping or dropping either one', () => {
    const chips = [
      chip({ taskId: 1, title: 'Loops to 2', parentId: 2 }),
      chip({ taskId: 2, title: 'Loops to 1', parentId: 1 }),
      chip({ taskId: 3, title: 'Ordinary top-level' }),
    ];
    const ordered = orderArrangeHierarchy(chips, true);

    expect(ordered.map((row) => row.chip.taskId)).toEqual([3, 1, 2]);
    expect(ordered.every((row) => !row.indent)).toBe(true);
  });

  it('flattens every chip top-level when hierarchy is off', () => {
    const chips = [chip({ taskId: 1 }), chip({ taskId: 2, parentId: 1 })];
    const ordered = orderArrangeHierarchy(chips, false);

    expect(ordered.every((row) => !row.indent)).toBe(true);
  });

  it('draws the child chip indented in the DOM', () => {
    vi.stubGlobal('innerWidth', 1440);
    const { container } = draw({
      chips: [chip({ taskId: 1, title: 'Parent' }), chip({ taskId: 2, title: 'Child', parentId: 1 })],
    });

    const zone = container.querySelector('[data-mine-cal-undated]') as HTMLElement;
    const rows = Array.from(zone.children).filter((node) => node.hasAttribute('data-mine-cal-chip'));
    expect(rows).toHaveLength(2);
    // Both remain the zone's own direct children — never wrapped — the
    // indentation is a style on the chip itself.
    expect(rows.every((row) => row.parentElement === zone)).toBe(true);
  });
});

describe('"All lists" — arrangeSpaceOptions and the picker, keyed by spaceId (step 4)', () => {
  it('lists the distinct spaces A→Z by label, keyed by spaceId', () => {
    const chips = [
      chip({ context: 'Marketing', spaceId: 1 }),
      chip({ context: 'Cotton', spaceId: 2 }),
      chip({ context: null, spaceId: 3 }),
      chip({ context: 'Cotton', spaceId: 2 }),
    ];
    expect(arrangeSpaceOptions(chips)).toEqual([{ value: '2', label: 'Cotton' }, { value: '1', label: 'Marketing' }]);
  });

  it('is absent from the DOM when every chip shares one (or no) list', () => {
    vi.stubGlobal('innerWidth', 1440);
    draw({ chips: [chip({ taskId: 1, context: 'Marketing', spaceId: 1 }), chip({ taskId: 2, context: 'Marketing', spaceId: 1 })] });

    expect(screen.queryByTestId('arrange-space')).toBeNull();
  });

  it('filters the zone to the chosen space id, drawn through renderMenu when supplied', () => {
    vi.stubGlobal('innerWidth', 1440);
    const hoisted = vi.fn((node: React.ReactNode) => <div data-testid="hoisted">{node}</div>);
    const onArrangeChange = vi.fn();
    const { container, rerender } = draw({
      chips: [chip({ taskId: 1, context: 'Marketing', spaceId: 1 }), chip({ taskId: 2, context: 'Cotton', spaceId: 2 })],
      renderMenu: hoisted,
      onArrangeChange,
    });

    fireEvent.click(screen.getByTestId('arrange-space-control'));

    expect(hoisted).toHaveBeenCalled();
    expect(screen.getByTestId('hoisted')).toBeTruthy();

    fireEvent.click(screen.getByTestId('arrange-space-option-2'));

    expect(onArrangeChange).toHaveBeenCalledWith(arrange({ space: 2 }));

    rerender(
      <MineArrangePanel
        chips={[chip({ taskId: 1, context: 'Marketing', spaceId: 1 }), chip({ taskId: 2, context: 'Cotton', spaceId: 2 })]}
        arrange={arrange({ space: 2 })}
        onArrangeChange={onArrangeChange}
        chipVocabulary={chipVocabulary()}
        vocabulary={vocabulary()}
        icon={icon}
        onOpenTask={vi.fn()}
        onRowMenu={vi.fn()}
        renderMenu={hoisted}
        testID="arrange"
      />
    );

    const zone = container.querySelector('[data-mine-cal-undated]') as HTMLElement;
    expect(zone.querySelector('[data-task-id="1"]')).toBeNull();
    expect(zone.querySelector('[data-task-id="2"]')).not.toBeNull();
  });

  // review M3 — a stored space id that no longer names a live list (every
  // chip in it got dragged onto a day, or the reader switched boards) reads
  // as "All lists" for DISPLAY, without writing anything back.
  it('reads a stale space id as "All lists" once its own list is gone from the chips', () => {
    vi.stubGlobal('innerWidth', 1440);
    const { container } = draw({
      arrange: arrange({ space: 2 }),
      chips: [chip({ taskId: 1, context: 'Marketing', spaceId: 1 }), chip({ taskId: 3, context: 'Marketing', spaceId: 1 })],
    });

    expect(screen.queryByTestId('arrange-space')).toBeNull();
    const zone = container.querySelector('[data-mine-cal-undated]') as HTMLElement;
    expect(zone.querySelector('[data-task-id="1"]')).not.toBeNull();
    expect(zone.querySelector('[data-task-id="3"]')).not.toBeNull();
  });
});

describe('the funnel menu', () => {
  it('unticking "No date" calls onArrangeChange with due minus "none"', () => {
    vi.stubGlobal('innerWidth', 1440);
    const onArrangeChange = vi.fn();
    draw({ arrange: arrange({ due: ['none', 'overdue'] }), onArrangeChange });

    fireEvent.click(screen.getByTestId('arrange-funnel'));
    fireEvent.click(screen.getByTestId('arrange-funnel-none'));

    expect(onArrangeChange).toHaveBeenCalledWith(arrange({ due: ['overdue'] }));
  });

  it('ticking "Overdue" calls onArrangeChange with due plus "overdue"', () => {
    vi.stubGlobal('innerWidth', 1440);
    const onArrangeChange = vi.fn();
    draw({ onArrangeChange });

    fireEvent.click(screen.getByTestId('arrange-funnel'));
    fireEvent.click(screen.getByTestId('arrange-funnel-overdue'));

    expect(onArrangeChange).toHaveBeenCalledWith(arrange({ due: ['none', 'overdue'] }));
  });

  it('refuses to untick the last of No date/Overdue', () => {
    vi.stubGlobal('innerWidth', 1440);
    const onArrangeChange = vi.fn();
    draw({ arrange: arrange({ due: ['overdue'] }), onArrangeChange });

    fireEvent.click(screen.getByTestId('arrange-funnel'));
    fireEvent.click(screen.getByTestId('arrange-funnel-overdue'));

    expect(onArrangeChange).not.toHaveBeenCalled();
  });

  it('"Hide task hierarchy" is checked when hierarchy is false, and toggles it', () => {
    vi.stubGlobal('innerWidth', 1440);
    const onArrangeChange = vi.fn();
    draw({ arrange: arrange({ hierarchy: false }), onArrangeChange });

    fireEvent.click(screen.getByTestId('arrange-funnel'));
    expect(screen.getByTestId('arrange-funnel-hide-hierarchy').getAttribute('aria-checked')).toBe('true');

    fireEvent.click(screen.getByTestId('arrange-funnel-hide-hierarchy'));
    expect(onArrangeChange).toHaveBeenCalledWith(arrange({ hierarchy: true }));
  });

  it('the funnel is drawn through renderMenu when supplied', () => {
    vi.stubGlobal('innerWidth', 1440);
    const hoisted = vi.fn((node: React.ReactNode) => <div data-testid="hoisted-funnel">{node}</div>);
    draw({ renderMenu: hoisted });

    fireEvent.click(screen.getByTestId('arrange-funnel'));

    expect(hoisted).toHaveBeenCalled();
    expect(screen.getByTestId('hoisted-funnel')).toBeTruthy();
  });

  // review #5 — focus lands on the first row the instant the menu opens,
  // rather than staying on the trigger with nothing announced as active.
  it('focuses the first row the moment the menu opens', () => {
    vi.stubGlobal('innerWidth', 1440);
    draw();

    fireEvent.click(screen.getByTestId('arrange-funnel'));

    expect(document.activeElement).toBe(screen.getByTestId('arrange-funnel-none'));
  });

  // review #5 — Escape must close the FUNNEL alone, never the whole panel:
  // `preventDefault()` (never `stopPropagation()`, which Tier A may not call)
  // is what `useMineArrangeOpen.ts`'s own document Escape listener already
  // stands aside for.
  it('Escape closes the menu, not the whole panel, and returns focus to the funnel toggle', () => {
    vi.stubGlobal('innerWidth', 1440);
    draw();

    fireEvent.click(screen.getByTestId('arrange-funnel'));
    expect(screen.getByTestId('arrange-funnel-menu')).toBeTruthy();

    fireEvent.keyDown(screen.getByTestId('arrange-funnel-none'), { key: 'Escape' });

    expect(screen.queryByTestId('arrange-funnel-menu')).toBeNull();
    // The panel itself is unaffected — `open`/`onToggleOpen` were never
    // touched by this keystroke.
    expect(screen.getByTestId('arrange').hasAttribute('data-open')).toBe(true);
    expect(document.activeElement).toBe(screen.getByTestId('arrange-funnel'));
  });

  it('ArrowDown/ArrowUp rove focus between the funnel rows', () => {
    vi.stubGlobal('innerWidth', 1440);
    draw();

    fireEvent.click(screen.getByTestId('arrange-funnel'));
    fireEvent.keyDown(screen.getByTestId('arrange-funnel-none'), { key: 'ArrowDown' });

    expect(document.activeElement).toBe(screen.getByTestId('arrange-funnel-overdue'));

    fireEvent.keyDown(screen.getByTestId('arrange-funnel-overdue'), { key: 'ArrowUp' });

    expect(document.activeElement).toBe(screen.getByTestId('arrange-funnel-none'));
  });

  // review #5 — a funnel left open when the panel itself closes must not
  // still be open, invisibly, next time it reopens.
  it('resets the funnel closed when the panel itself closes', () => {
    vi.stubGlobal('innerWidth', 1440);
    const onToggleOpen = vi.fn();
    const { rerender } = draw({ open: true, onToggleOpen });

    fireEvent.click(screen.getByTestId('arrange-funnel'));
    expect(screen.getByTestId('arrange-funnel-menu')).toBeTruthy();

    rerender(
      <MineArrangePanel
        chips={[]}
        arrange={arrange()}
        onArrangeChange={vi.fn()}
        chipVocabulary={chipVocabulary()}
        vocabulary={vocabulary()}
        icon={icon}
        onOpenTask={vi.fn()}
        onRowMenu={vi.fn()}
        testID="arrange"
        open={false}
        onToggleOpen={onToggleOpen}
      />
    );
    rerender(
      <MineArrangePanel
        chips={[]}
        arrange={arrange()}
        onArrangeChange={vi.fn()}
        chipVocabulary={chipVocabulary()}
        vocabulary={vocabulary()}
        icon={icon}
        onOpenTask={vi.fn()}
        onRowMenu={vi.fn()}
        testID="arrange"
        open={true}
        onToggleOpen={onToggleOpen}
      />
    );

    // The funnel is not left open — the reader must press it again.
    expect(screen.queryByTestId('arrange-funnel-menu')).toBeNull();
  });
});

describe('the Overdue block — its own zone, outside the undated one', () => {
  it('is absent when arrange.due excludes overdue', () => {
    vi.stubGlobal('innerWidth', 1440);
    const { container } = draw({ overdueChips: [chip({ taskId: 5, due: '2026-09-01' })] });

    expect(container.querySelector('[data-mine-arrange-overdue]')).toBeNull();
  });

  it('draws its own chips, direct children, never inside the undated zone', () => {
    vi.stubGlobal('innerWidth', 1440);
    const { container } = draw({
      arrange: arrange({ due: ['none', 'overdue'] }),
      chips: [chip({ taskId: 1 })],
      overdueChips: [chip({ taskId: 5, due: '2026-09-01' })],
    });

    const undated = container.querySelector('[data-mine-cal-undated]') as HTMLElement;
    const overdue = container.querySelector('[data-mine-arrange-overdue]') as HTMLElement;

    expect(overdue).not.toBeNull();
    expect(undated.querySelector('[data-task-id="5"]')).toBeNull();
    expect(overdue.querySelector('[data-mine-cal-chip][data-task-id="5"]')).not.toBeNull();
    expect(overdue.contains(undated)).toBe(false);
    expect(undated.contains(overdue)).toBe(false);
  });

  it('ignores arrange.due when the prop itself is absent — gated on the filter, never on prop presence', () => {
    vi.stubGlobal('innerWidth', 1440);
    const { container } = draw({ arrange: arrange({ due: ['none', 'overdue'] }), overdueChips: undefined });

    // The block still draws (empty) because the filter asks for it — this
    // just proves the caller need not pass the array when it is empty.
    expect(container.querySelector('[data-mine-arrange-overdue]')).not.toBeNull();
  });
});

describe('the mini month', () => {
  function calc() {
    return {
      monthGrid: () => [{ ymd: '2026-09-01', day: 1, inMonth: true, isToday: false }],
      focusCell: () => '2026-09-01',
      monthAround: () => ({ year: 2026, month: 9 }),
      stepMonth: (year: number, month: number, by: number) => ({ year, month: month + by }),
      shiftYmd: (from: string) => from,
      isoWeekdayOf: () => 2,
      monthName: () => 'September 2026',
      weekdayName: () => 'Tu',
    };
  }

  it('is absent when the host supplies no calc', () => {
    vi.stubGlobal('innerWidth', 1440);
    draw();

    expect(screen.queryByTestId('arrange-month')).toBeNull();
  });

  it('calls onPickDate with the picked day', () => {
    vi.stubGlobal('innerWidth', 1440);
    const onPickDate = vi.fn();
    draw({
      monthCalc: calc(),
      monthToday: '2026-09-27',
      monthAnchor: '2026-09-01',
      monthLabels: { previousMonth: 'Previous', thisMonth: 'This month', nextMonth: 'Next' },
      onPickDate,
    });

    expect(screen.getByTestId('arrange-month')).toBeTruthy();
    fireEvent.click(screen.getByTestId('arrange-month-cal-day-2026-09-01'));

    expect(onPickDate).toHaveBeenCalledWith('2026-09-01');
  });
});

it('hides completed tasks only in Arrange and emits the filter change', () => {
  const onArrangeChange = vi.fn();
  const props = { open: true, chips: [chip({ title: 'Still open' }), chip({ taskId: 2, title: 'Already done', done: true })],
    arrange: arrange({ hideCompleted: true }), onArrangeChange };
  const view = draw(props);
  expect(screen.getByText('Still open')).toBeTruthy();
  expect(screen.queryByText('Already done')).toBeNull();
  fireEvent.click(screen.getByTestId('arrange-funnel'));
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /Hide completed tasks/ }));
  expect(onArrangeChange).toHaveBeenCalledWith(expect.objectContaining({ hideCompleted: false }));
  view.unmount();
  draw({ ...props, arrange: arrange({ hideCompleted: false }) });
  expect(screen.getByText('Already done')).toBeTruthy();
});
