/**
 * `MineAgendaBand` — the all-day lane, one cell per column. Pins the zone
 * rule (`data-mine-agenda-band` sits on the node that DIRECTLY parents that
 * day's chips, with `flexGrow: 1` and a real `minHeight` — never a
 * four-pixel sliver), the empty-day sentence (day mode only), the "+"
 * button gating, and the per-kind press dispatch.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MineAgendaBand, type MineAgendaBandColumn, type MineAgendaBandProps } from '../../../components/app/mine/MineAgendaBand';
import type { MineCalendarChipShape, MineCalendarChipVocabulary } from '@piju/ui/components/app/mine/MineCalendarChip';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function vocabulary(): MineCalendarChipVocabulary {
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

function taskChip(overrides: Partial<MineCalendarChipShape> = {}): MineCalendarChipShape {
  return {
    taskId: 11,
    eventId: null,
    blockId: null,
    title: 'Renew the domain',
    due: '2026-10-20',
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
  };
}

function column(overrides: Partial<MineAgendaBandColumn> = {}): MineAgendaBandColumn {
  return {
    date: '2026-09-11',
    chips: [],
    ...overrides,
  };
}

function defaultProps(overrides: Partial<MineAgendaBandProps> = {}): MineAgendaBandProps {
  return {
    allDayLabel: 'All day',
    columns: [column()],
    vocabulary: vocabulary(),
    icon,
    onOpenTask: vi.fn(),
    onRowMenu: vi.fn(),
    testID: 'band',
    ...overrides,
  };
}

function draw(overrides: Partial<MineAgendaBandProps> = {}) {
  return render(<MineAgendaBand {...defaultProps(overrides)} />);
}

describe('the "All day" gutter', () => {
  it('draws the label once, left of every column', () => {
    draw();
    expect(screen.getByTestId('band-gutter').textContent).toBe('All day');
  });
});

describe('parity review #10 — gutterPx, defaulting to 62, replaces the hardcoded gutter width', () => {
  it('the gutter defaults to 62px when gutterPx is absent', () => {
    draw();
    expect(screen.getByTestId('band-gutter').style.flexBasis).toBe('62px');
  });

  it('a word too long for a narrow gutter shrinks the label instead of breaking', () => {
    draw({ gutterPx: 46, allDayLabel: 'Tutto il giorno' });
    // react-native-web writes a text size in rem.
    expect(parseFloat(screen.getByTestId('band-gutter').style.fontSize) * 16).toBeCloseTo(10.11, 1);
  });

  it('a label that fits keeps its size', () => {
    draw({ gutterPx: 46 });
    expect(parseFloat(screen.getByTestId('band-gutter').style.fontSize) * 16).toBeCloseTo(11.2, 1);
  });

  it('a narrow-screen gutterPx (46, the measured 390px value) reaches the gutter', () => {
    draw({ gutterPx: 46 });
    expect(screen.getByTestId('band-gutter').style.flexBasis).toBe('46px');
  });
});

describe('parity review #6 — a band chip shows its own data-agenda-when too, app.css\'s own .tasks-agenda scope covering the whole partial, band included', () => {
  it('a band chip is rendered with agendaWhen on, not left at MineCalendarGrid\'s own hidden default', () => {
    draw({ columns: [column({ chips: [taskChip({ taskId: 25, time: null })] })] });

    const when = screen.getByTestId('band-2026-09-11-chip-25-when');

    expect(when.style.display).not.toBe('none');
  });
});

describe('the zone rule — data-mine-agenda-band on the DIRECT parent of the chips', () => {
  it('carries data-mine-agenda-slot on the slot container', () => {
    draw({ columns: [column({ date: '2026-09-13' })] });
    expect(screen.getByTestId('band-slot-2026-09-13').getAttribute('data-mine-agenda-slot')).toBe('2026-09-13');
  });

  it('carries the column\'s own date as its value', () => {
    draw({ columns: [column({ date: '2026-09-13' })] });
    expect(screen.getByTestId('band-zone-2026-09-13').getAttribute('data-mine-agenda-band')).toBe('2026-09-13');
  });

  it('a chip is a DIRECT child of the marked node, not a grandchild', () => {
    draw({ columns: [column({ chips: [taskChip({ taskId: 11 })] })] });

    const zone = screen.getByTestId('band-zone-2026-09-11');
    const chip = screen.getByTestId('band-2026-09-11-chip-11');

    expect(chip.parentElement).toBe(zone);
  });

  it('carries flexGrow:1 and a real, non-zero minHeight — never a four-pixel sliver', () => {
    draw({ columns: [column({ chips: [] })] });

    const zone = screen.getByTestId('band-zone-2026-09-11');

    expect(zone.style.flexGrow).toBe('1');
    expect(Number.parseFloat(zone.style.minHeight)).toBeGreaterThan(4);
  });

  it('one cell per column — three columns draw three independent zones', () => {
    draw({
      columns: [column({ date: '2026-09-11' }), column({ date: '2026-09-12' }), column({ date: '2026-09-13' })],
    });

    expect(screen.getByTestId('band-zone-2026-09-11')).toBeTruthy();
    expect(screen.getByTestId('band-zone-2026-09-12')).toBeTruthy();
    expect(screen.getByTestId('band-zone-2026-09-13')).toBeTruthy();
  });
});

describe('the empty-day sentence — day mode only, per column', () => {
  it('draws the resolved sentence when emptyLabel is set and the column has no chips', () => {
    draw({ columns: [column({ chips: [], emptyLabel: 'Nothing due on this day.' })] });

    expect(screen.getByTestId('band-empty-2026-09-11').textContent).toBe('Nothing due on this day.');
  });

  it('draws nothing when emptyLabel is null/absent — the days shape', () => {
    draw({ columns: [column({ chips: [], emptyLabel: null })] });
    expect(screen.queryByTestId('band-empty-2026-09-11')).toBeNull();

    draw({ columns: [column({ chips: [] })], testID: 'band2' });
    expect(screen.queryByTestId('band2-empty-2026-09-11')).toBeNull();
  });

  it('draws nothing once the column has any all-day chip, even with emptyLabel set', () => {
    draw({ columns: [column({ chips: [taskChip()], emptyLabel: 'Nothing due on this day.' })] });
    expect(screen.queryByTestId('band-empty-2026-09-11')).toBeNull();
  });
});

describe('the "+" button — absent unless both addLabel and onAdd are given', () => {
  it('is absent by default', () => {
    draw();
    expect(screen.queryByTestId('band-add-2026-09-11')).toBeNull();
  });

  it('draws once both addLabel and onAdd are supplied, and presses call onAdd', () => {
    const onAdd = vi.fn();

    draw({ columns: [column({ addLabel: 'Add a task on 11/09/2026', onAdd })] });
    const button = screen.getByTestId('band-add-2026-09-11');

    expect(button.getAttribute('aria-label')).toBe('Add a task on 11/09/2026');
    expect(button.getAttribute('data-mine-agenda-add')).toBe('2026-09-11');

    fireEvent.click(button);
    expect(onAdd).toHaveBeenCalledTimes(1);
  });
});

describe('chip press dispatch — task/event/block, and the row menu is always offered', () => {
  it('a task chip calls onOpenTask with its own id', () => {
    const onOpenTask = vi.fn();

    draw({ columns: [column({ chips: [taskChip({ taskId: 25 })] })], onOpenTask });
    fireEvent.click(screen.getByTestId('band-2026-09-11-chip-25'));

    expect(onOpenTask).toHaveBeenCalledWith(25);
  });

  it('a Google event chip calls onOpenEvent with its own id', () => {
    const onOpenEvent = vi.fn();
    const chip = taskChip({ taskId: null, eventId: 'evt-1', kind: 'gcal', priority: '' });

    draw({ columns: [column({ chips: [chip] })], onOpenEvent });
    fireEvent.click(screen.getByTestId('band-2026-09-11-chip-evt-1'));

    expect(onOpenEvent).toHaveBeenCalledWith('evt-1');
  });

  it('a task-linked time block calls onOpenBlock with its own id', () => {
    // `MineCalendarChip`'s own `interactive` gate (`calendar-chip.blade.php`'s
    // Branch C: `role="button"` only `if (chip.block_task !== null)`) means a
    // BARE block draws no press route at all — this file trusts that gate
    // rather than re-deciding it, so the fixture below is linked on purpose.
    const onOpenBlock = vi.fn();
    const chip = taskChip({
      taskId: null,
      blockId: 'blk-2',
      kind: 'time_block',
      priority: '',
      canEdit: false,
      blockLinkedTaskId: 447,
    });

    draw({ columns: [column({ chips: [chip] })], onOpenBlock });
    fireEvent.click(screen.getByTestId('band-2026-09-11-chip-blk-2'));

    expect(onOpenBlock).toHaveBeenCalledWith('blk-2');
  });

  it('a BARE time block (no linked task) draws no press route at all — Blade\'s own Branch C gate', () => {
    const onOpenBlock = vi.fn();
    const chip = taskChip({ taskId: null, blockId: 'blk-3', kind: 'time_block', priority: '', canEdit: false });

    draw({ columns: [column({ chips: [chip] })], onOpenBlock });
    fireEvent.click(screen.getByTestId('band-2026-09-11-chip-blk-3'));

    expect(onOpenBlock).not.toHaveBeenCalled();
  });

  it('every band chip offers a row menu — agenda.blade.php:197\'s own rowMenu=true', () => {
    draw({ columns: [column({ chips: [taskChip({ taskId: 25 })] })] });

    expect(screen.getByTestId('band-2026-09-11-chip-25-menu')).toBeTruthy();
  });

  it('no ⋯ when the host passes no onRowMenu (the phone, whose long press is the menu)', () => {
    draw({ columns: [column({ chips: [taskChip({ taskId: 25 })] })], onRowMenu: undefined });

    expect(screen.queryByTestId('band-2026-09-11-chip-25-menu')).toBeNull();
  });

  it('the ⋯ press hands the whole chip back to onRowMenu', () => {
    const onRowMenu = vi.fn();
    const chip = taskChip({ taskId: 25 });

    draw({ columns: [column({ chips: [chip] })], onRowMenu });
    fireEvent.click(screen.getByTestId('band-2026-09-11-chip-25-menu'));

    expect(onRowMenu).toHaveBeenCalledWith(chip);
  });
});

it('explains why spanning all-day tasks cannot be dragged while keeping task editing available', () => {
  const spanning = taskChip({ start: '2026-09-10', due: '2026-09-12' });
  const { container } = draw({ columns: [column({ date: '2026-09-12', chips: [spanning] })], spanningDragHint: 'Open the task to change its dates.' });
  const chip = container.querySelector('[data-mine-cal-chip]')!;
  expect(chip.hasAttribute('data-agenda-drag-disabled')).toBe(true);
  expect(chip.getAttribute('data-can-edit')).toBe('1');
  expect(chip.getAttribute('data-tip')).toBe('Open the task to change its dates.');
});

/** `compactChips` — opt-in, default unchanged (every test above never sets it and still passes). */
describe('compactChips', () => {
  it('forwards to every chip this band draws, title only', () => {
    draw({ columns: [column({ chips: [taskChip({ taskId: 25, priority: 'urgent' })] })], compactChips: true });

    expect(screen.getByText('Renew the domain')).toBeTruthy();
    expect(screen.queryByText('Urgent')).toBeNull();
  });
});

/**
 * `collapse` — opt-in, per column, default unchanged (every test above
 * never sets it, and an uncapped list still renders). The phone's all-day
 * band is the first caller: at most `maxVisible` chips, then a "+N more"
 * that expands — never a collapse back.
 */
describe('collapse', () => {
  const chips = Array.from({ length: 5 }, (_unused, at) => taskChip({ taskId: at + 1, title: `Task ${at + 1}` }));

  it('draws only maxVisible chips, then a "+N more" naming the hidden count', () => {
    draw({ columns: [column({ chips, collapse: { maxVisible: 3, expanded: false, onToggleMore: vi.fn(), moreLabel: (hidden) => `+${hidden} more` } })] });

    expect(screen.getByText('Task 1')).toBeTruthy();
    expect(screen.getByText('Task 3')).toBeTruthy();
    expect(screen.queryByText('Task 4')).toBeNull();
    expect(screen.getByTestId('band-more-2026-09-11').textContent).toBe('+2 more');
  });

  it('the "+N more" press calls onToggleMore, never collapsing anything itself', () => {
    const onToggleMore = vi.fn();

    draw({ columns: [column({ chips, collapse: { maxVisible: 3, expanded: false, onToggleMore, moreLabel: (hidden) => `+${hidden} more` } })] });
    fireEvent.click(screen.getByTestId('band-more-2026-09-11'));

    expect(onToggleMore).toHaveBeenCalledOnce();
  });

  it('expanded draws every chip and no "+N more" control', () => {
    draw({ columns: [column({ chips, collapse: { maxVisible: 3, expanded: true, onToggleMore: vi.fn(), moreLabel: (hidden) => `+${hidden} more` } })] });

    expect(screen.getByText('Task 4')).toBeTruthy();
    expect(screen.getByText('Task 5')).toBeTruthy();
    expect(screen.queryByTestId('band-more-2026-09-11')).toBeNull();
  });

  it('no collapse prop at all still draws an uncapped, scrollable list — the default', () => {
    draw({ columns: [column({ chips })] });

    expect(screen.getByText('Task 5')).toBeTruthy();
    expect(screen.queryByTestId('band-more-2026-09-11')).toBeNull();
  });
});
