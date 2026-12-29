/**
 * `MineAgendaGrid` — the ruler and the columns. Pins: all 24 hour rows
 * always render regardless of the fold (the window CLIPS, it does not
 * decide which rows exist), the three `data-band` values, one column per
 * day (`cal=day` is one, `cal=days` is N), and the now-line drawn only for
 * an `isToday` column, never ticking on its own.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MineAgendaGrid, MineAgendaRuler, type MineAgendaColumn, type MineAgendaGridProps, type MineAgendaTimedBlock } from '../../../components/app/mine/MineAgendaGrid';
import type { AgendaBand } from '@piju/ui/components/app/mine/agendaCalc';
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

/** Hours 0-7 early, 8-19 open, 20-23 late — a realistic three-band split. */
function bands(): AgendaBand[] {
  const hours: AgendaBand[] = [];

  for (let hour = 0; hour < 24; hour++) {
    hours.push(hour < 8 ? 'early' : hour < 20 ? 'open' : 'late');
  }

  return hours;
}

function taskChip(overrides: Partial<MineCalendarChipShape> = {}): MineCalendarChipShape {
  return {
    taskId: 25,
    eventId: null,
    blockId: null,
    title: 'Book the hall',
    due: '2026-09-11',
    start: '2026-09-11',
    time: '09:00',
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

function block(overrides: Partial<MineAgendaTimedBlock> = {}): MineAgendaTimedBlock {
  return {
    key: '25',
    start: 540,
    minutes: 90,
    lane: 0,
    lanes: 1,
    chip: taskChip(),
    ...overrides,
  };
}

function column(overrides: Partial<MineAgendaColumn> = {}): MineAgendaColumn {
  return {
    key: '2026-09-11',
    isToday: false,
    blocks: [],
    ...overrides,
  };
}

function defaultProps(overrides: Partial<MineAgendaGridProps> = {}): MineAgendaGridProps {
  return {
    hours: bands(),
    windowStart: 480,
    earlyOpen: false,
    lateOpen: false,
    hourHeightPx: 96,
    nowMinutes: 750,
    columns: [column()],
    vocabulary: vocabulary(),
    icon,
    onOpenTask: vi.fn(),
    onRowMenu: vi.fn(),
    testID: 'grid',
    ...overrides,
  };
}

function draw(overrides: Partial<MineAgendaGridProps> = {}) {
  return render(<MineAgendaGrid {...defaultProps(overrides)} />);
}

describe('all 24 hour rows are always rendered — the window clips, it does not decide which rows exist', () => {
  it('every hour 0-23 is present in the ruler, folded or not', () => {
    draw({ earlyOpen: false, lateOpen: false });

    for (let hour = 0; hour < 24; hour++) {
      expect(screen.getByTestId(`grid-hour-${hour}`)).toBeTruthy();
    }
  });

  it('the first row reads 00:00 even on a folded day', () => {
    draw({ earlyOpen: false });
    const first = screen.getByTestId('grid-hour-0');

    expect(first.getAttribute('data-mine-agenda-hour')).toBe('0');
    expect(first.textContent).toBe('00:00');
  });

  it('a folded early row measures exactly zero height; unfolding restores the hour height', () => {
    draw({ earlyOpen: false, hourHeightPx: 96 });
    expect(screen.getByTestId('grid-hour-3').style.height).toBe('0px');

    draw({ earlyOpen: true, hourHeightPx: 96, testID: 'grid2' });
    expect(screen.getByTestId('grid2-hour-3').style.height).toBe('96px');
  });

  it('a folded late row measures exactly zero height; unfolding restores it', () => {
    draw({ lateOpen: false, hourHeightPx: 96 });
    expect(screen.getByTestId('grid-hour-22').style.height).toBe('0px');

    draw({ lateOpen: true, hourHeightPx: 96, testID: 'grid2' });
    expect(screen.getByTestId('grid2-hour-22').style.height).toBe('96px');
  });

  it('an open-band row is never folded, whatever earlyOpen/lateOpen say', () => {
    draw({ earlyOpen: false, lateOpen: false, hourHeightPx: 96 });
    expect(screen.getByTestId('grid-hour-12').style.height).toBe('96px');
  });

  it('a missing hours entry falls back to the open band rather than folding a row nobody named', () => {
    draw({ hours: [], earlyOpen: false, lateOpen: false, hourHeightPx: 96 });
    expect(screen.getByTestId('grid-hour-3').getAttribute('data-band')).toBe('open');
    expect(screen.getByTestId('grid-hour-3').style.height).toBe('96px');
  });
});

describe('data-band has three values, not two', () => {
  it('draws early, open and late on the ruler', () => {
    draw();

    expect(screen.getByTestId('grid-hour-0').getAttribute('data-band')).toBe('early');
    expect(screen.getByTestId('grid-hour-12').getAttribute('data-band')).toBe('open');
    expect(screen.getByTestId('grid-hour-22').getAttribute('data-band')).toBe('late');
  });

  it('the canvas gridlines carry the same three values', () => {
    draw();

    expect(screen.getByTestId('grid-canvas-2026-09-11-gridline-0').getAttribute('data-band')).toBe('early');
    expect(screen.getByTestId('grid-canvas-2026-09-11-gridline-12').getAttribute('data-band')).toBe('open');
    expect(screen.getByTestId('grid-canvas-2026-09-11-gridline-22').getAttribute('data-band')).toBe('late');
  });
});

describe('parity review #7 — the gridline carries data-mine-agenda-hour too, so the fold transition reaches it', () => {
  it('every gridline carries its own hour, matching the ruler row beside it — app.css\'s own [data-mine-agenda-folding] [data-mine-agenda-hour] transition selects both or the ruler animates alone', () => {
    draw();

    for (let hour = 0; hour < 24; hour++) {
      expect(screen.getByTestId(`grid-canvas-2026-09-11-gridline-${hour}`).getAttribute('data-mine-agenda-hour')).toBe(String(hour));
    }
  });

  it('a gridline keeps its own data-band alongside the new marker — not a replacement', () => {
    draw();

    const gridline = screen.getByTestId('grid-canvas-2026-09-11-gridline-0');

    expect(gridline.getAttribute('data-band')).toBe('early');
    expect(gridline.getAttribute('data-mine-agenda-hour')).toBe('0');
  });
});

describe('parity review #10 — gutterPx, defaulting to 62, replaces the hardcoded ruler width', () => {
  it('the ruler defaults to a 62px gutter when gutterPx is absent', () => {
    draw();
    expect(screen.getByTestId('grid-ruler').style.flexBasis).toBe('62px');
  });

  it('a narrow-screen gutterPx (46, the measured 390px value) reaches the ruler', () => {
    draw({ gutterPx: 46 });
    expect(screen.getByTestId('grid-ruler').style.flexBasis).toBe('46px');
  });
});

describe('ruler={false} and MineAgendaRuler — calendar-scroll plan, C (step 8)', () => {
  it('draws the ruler by default, and none with ruler={false}', () => {
    const { unmount } = draw();

    expect(screen.getByTestId('grid-ruler')).toBeTruthy();
    unmount();

    draw({ ruler: false });
    expect(screen.queryByTestId('grid-ruler')).toBeNull();
    expect(document.querySelectorAll('[data-mine-agenda-hour]').length).toBe(24);
    expect(screen.getByTestId('grid-canvas-2026-09-11')).toBeTruthy();
  });

  it('MineAgendaRuler alone draws the grid\'s own ruler: 24 rows, folded heights, the gutter', () => {
    render(<MineAgendaRuler hours={bands()} earlyOpen={false} lateOpen hourHeightPx={96} gutterPx={46} testID="grid" />);

    expect(screen.getByTestId('grid-ruler').style.flexBasis).toBe('46px');
    expect(screen.getByTestId('grid-hour-7').style.height).toBe('0px');
    expect(screen.getByTestId('grid-hour-8').style.height).toBe('96px');
    expect(screen.getByTestId('grid-hour-22').style.height).toBe('96px');
    expect(document.querySelectorAll('[data-mine-agenda-hour]').length).toBe(24);
  });
});

describe('one column per day — cal=day is one, cal=days is N', () => {
  it('a single column draws one canvas', () => {
    draw({ columns: [column({ key: '2026-09-11' })] });

    expect(screen.getByTestId('grid-canvas-2026-09-11')).toBeTruthy();
    expect(screen.getByTestId('grid-canvas-2026-09-11').getAttribute('data-mine-agenda-canvas')).toBe('2026-09-11');
  });

  it('N columns draw N independent canvases, never emitting the bare data-agenda-canvas vanilla marker', () => {
    draw({
      columns: [column({ key: '2026-09-11' }), column({ key: '2026-09-12' }), column({ key: '2026-09-13' })],
    });

    expect(screen.getByTestId('grid-canvas-2026-09-11')).toBeTruthy();
    expect(screen.getByTestId('grid-canvas-2026-09-12')).toBeTruthy();
    expect(screen.getByTestId('grid-canvas-2026-09-13')).toBeTruthy();
    // The one rule that outranks the rest — contract §0.
    expect(screen.getByTestId('grid-canvas-2026-09-11').hasAttribute('data-agenda-canvas')).toBe(false);
  });
});

describe('the now-line — a node drawn when a column isToday, never ticking on its own', () => {
  it('is absent for a column that is not today', () => {
    draw({ columns: [column({ key: '2026-09-11', isToday: false })] });
    expect(screen.queryByTestId('grid-canvas-2026-09-11-now')).toBeNull();
  });

  it('is present for the isToday column, positioned from nowMinutes/windowStart/hourHeightPx', () => {
    draw({ columns: [column({ key: '2026-09-11', isToday: true })], nowMinutes: 750, windowStart: 480, hourHeightPx: 96 });

    const now = screen.getByTestId('grid-canvas-2026-09-11-now');

    expect(now.hasAttribute('data-mine-agenda-now')).toBe(true);
    // (750 - 480) * 96 / 60 = 432.
    expect(now.style.top).toBe('432px');
  });

  it('in a days strip, only the matching column draws the line', () => {
    draw({
      columns: [column({ key: '2026-09-11', isToday: false }), column({ key: '2026-09-12', isToday: true })],
    });

    expect(screen.queryByTestId('grid-canvas-2026-09-11-now')).toBeNull();
    expect(screen.getByTestId('grid-canvas-2026-09-12-now')).toBeTruthy();
  });
});

describe('blocks — lane/lanes consumed, never recomputed, and rendered inside their own column', () => {
  it('a block renders inside its own canvas, carrying the wire\'s own lane/lanes', () => {
    draw({
      columns: [column({ key: '2026-09-11', blocks: [block({ key: '25', lane: 1, lanes: 2 })] })],
    });

    const wrapper = screen.getByTestId('grid-canvas-2026-09-11-block-25');

    expect(wrapper.style.left).toBe('50%');
    expect(wrapper.style.width).toBe('50%');
  });

  it('pressing a block\'s chip calls onOpenTask with its own id', () => {
    const onOpenTask = vi.fn();

    draw({
      columns: [column({ key: '2026-09-11', blocks: [block({ chip: taskChip({ taskId: 25 }) })] })],
      onOpenTask,
    });

    screen.getByTestId('grid-canvas-2026-09-11-block-25-chip').click();
    expect(onOpenTask).toHaveBeenCalledWith(25);
  });
});
