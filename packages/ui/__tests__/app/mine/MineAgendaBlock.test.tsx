/**
 * `MineAgendaBlock` — one positioned block plus its two grips. Pins: the
 * split (geometry on the wrapper, identity on the chip, on TWO DIFFERENT
 * nodes), the measured height table at `--agenda-hour: 96px`, the
 * two-lane `--left`/`--width` fixture, grips present at every length, and
 * the row-menu flavour (task/block/neither).
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MineAgendaBlock, type MineAgendaBlockProps } from '../../../components/app/mine/MineAgendaBlock';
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
    taskId: 25,
    eventId: null,
    blockId: null,
    title: 'Book the hall',
    due: '2026-09-11',
    start: null,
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

function blockChip(overrides: Partial<MineCalendarChipShape> = {}): MineCalendarChipShape {
  return taskChip({
    taskId: null,
    blockId: 'blk-4',
    kind: 'time_block',
    priority: '',
    canEdit: false,
    title: 'Tidy the inbox before standup',
    time: '09:00',
    ...overrides,
  });
}

function eventChip(overrides: Partial<MineCalendarChipShape> = {}): MineCalendarChipShape {
  return taskChip({
    taskId: null,
    eventId: 'evt-1',
    kind: 'gcal',
    priority: '',
    canEdit: false,
    title: 'Sync with the vendor',
    ...overrides,
  });
}

function defaultProps(overrides: Partial<MineAgendaBlockProps> = {}): MineAgendaBlockProps {
  return {
    start: 600,
    minutes: 60,
    lane: 0,
    lanes: 1,
    windowStart: 480,
    hourHeightPx: 96,
    chip: taskChip(),
    vocabulary: vocabulary(),
    icon,
    testID: 'block',
    ...overrides,
  };
}

function draw(overrides: Partial<MineAgendaBlockProps> = {}) {
  return render(<MineAgendaBlock {...defaultProps(overrides)} />);
}

describe('geometry on the wrapper, identity on the chip — two different nodes', () => {
  it('the wrapper carries data-mine-agenda-block/data-start/data-minutes, never a task/block id', () => {
    draw();
    const wrapper = screen.getByTestId('block');

    expect(wrapper.hasAttribute('data-mine-agenda-block')).toBe(true);
    expect(wrapper.getAttribute('data-start')).toBe('600');
    expect(wrapper.getAttribute('data-minutes')).toBe('60');
    expect(wrapper.hasAttribute('data-task-id')).toBe(false);
    expect(wrapper.hasAttribute('data-block-id')).toBe(false);
    expect(wrapper.hasAttribute('data-mine-cal-chip')).toBe(false);
  });

  it('the chip inside carries data-mine-cal-chip and data-task-id for a task', () => {
    draw({ chip: taskChip({ taskId: 25 }) });
    const chip = screen.getByTestId('block-chip');

    expect(chip.hasAttribute('data-mine-cal-chip')).toBe(true);
    expect(chip.getAttribute('data-task-id')).toBe('25');
    expect(chip.hasAttribute('data-block-id')).toBe(false);
  });

  it('the chip inside carries data-block-id, never data-task-id, for a time block', () => {
    draw({ chip: blockChip({ blockId: 'blk-9' }) });
    const chip = screen.getByTestId('block-chip');

    expect(chip.getAttribute('data-block-id')).toBe('blk-9');
    expect(chip.hasAttribute('data-task-id')).toBe(false);
  });

  it('the chip never draws its own row menu inside a block (offerRowMenu is forced false)', () => {
    draw({ chip: taskChip({ taskId: 25 }) });

    expect(screen.queryByTestId('block-chip-menu')).toBeNull();
  });
});

describe('the measured height table at --agenda-hour: 96px', () => {
  it.each([
    [15, 24],
    [30, 48],
    [45, 72],
    [60, 96],
    [120, 192],
  ])('%i minutes draws a %ipx-tall wrapper', (minutes, px) => {
    draw({ minutes, hourHeightPx: 96 });
    expect(screen.getByTestId('block').style.height).toBe(`${px}px`);
  });

  it.each([taskChip(), blockChip(), eventChip()])('fills the scheduled duration with the chip background, including noninteractive chips', (chip) => {
    const { rerender } = draw({ minutes: 120, chip });
    const face = screen.getByTestId('block-chip');
    expect(face.style.height).toBe('100%');
    expect(face.style.overflowX).toBe('hidden');
    expect(face.style.overflowY).toBe('hidden');
    fireEvent.pointerEnter(screen.getByTestId('block'));
    expect(face.style.height).toBe('100%');
    rerender(<MineAgendaBlock {...defaultProps({ minutes: 15, hourHeightPx: 130, chip })} />);
    expect(screen.getByTestId('block').style.height).toBe('32.5px');
    expect(face.style.height).toBe('100%');
  });

  it('top follows (start - windowStart) * hourHeightPx / 60', () => {
    draw({ start: 600, windowStart: 480, hourHeightPx: 96 });
    // (600 - 480) * 96 / 60 = 192.
    expect(screen.getByTestId('block').style.top).toBe('192px');
  });
});

describe('the two-lane fixture — --left/--width as percentages', () => {
  it('lane 0 of 2 draws left:0% width:50%', () => {
    draw({ lane: 0, lanes: 2 });
    const wrapper = screen.getByTestId('block');

    expect(wrapper.style.left).toBe('0%');
    expect(wrapper.style.width).toBe('50%');
  });

  it('lane 1 of 2 draws left:50% width:50%', () => {
    draw({ lane: 1, lanes: 2 });
    const wrapper = screen.getByTestId('block');

    expect(wrapper.style.left).toBe('50%');
    expect(wrapper.style.width).toBe('50%');
  });

  it('a single lane draws the full width', () => {
    draw({ lane: 0, lanes: 1 });
    const wrapper = screen.getByTestId('block');

    expect(wrapper.style.left).toBe('0%');
    expect(wrapper.style.width).toBe('100%');
  });
});

describe('data-mine-agenda-brief / data-mine-agenda-snug', () => {
  it('a 15-minute block at 96px/hour is both brief and snug', () => {
    draw({ minutes: 15, hourHeightPx: 96 });
    const wrapper = screen.getByTestId('block');

    expect(wrapper.hasAttribute('data-mine-agenda-brief')).toBe(true);
    expect(wrapper.hasAttribute('data-mine-agenda-snug')).toBe(true);
  });

  it('a 30-minute block at 96px/hour is snug only', () => {
    draw({ minutes: 30, hourHeightPx: 96 });
    const wrapper = screen.getByTestId('block');

    expect(wrapper.hasAttribute('data-mine-agenda-brief')).toBe(false);
    expect(wrapper.hasAttribute('data-mine-agenda-snug')).toBe(true);
  });

  it('a 60-minute block at 96px/hour is neither', () => {
    draw({ minutes: 60, hourHeightPx: 96 });
    const wrapper = screen.getByTestId('block');

    expect(wrapper.hasAttribute('data-mine-agenda-brief')).toBe(false);
    expect(wrapper.hasAttribute('data-mine-agenda-snug')).toBe(false);
  });
});

describe('both grips, at every length, gated on editability', () => {
  it('a task block with canEdit draws both grips, top then bottom', () => {
    draw({ chip: taskChip({ canEdit: true }) });

    const top = screen.getByTestId('block-grip-top');
    const bottom = screen.getByTestId('block-grip-bottom');

    expect(top.getAttribute('data-mine-agenda-grip')).toBe('top');
    expect(bottom.getAttribute('data-mine-agenda-grip')).toBe('bottom');
  });

  it('a 15-minute, brief-and-snug block still carries both grips', () => {
    draw({ chip: taskChip({ canEdit: true }), minutes: 15 });

    expect(screen.getByTestId('block-grip-top')).toBeTruthy();
    expect(screen.getByTestId('block-grip-bottom')).toBeTruthy();
  });

  it('a read-only task chip draws no grips at all', () => {
    draw({ chip: taskChip({ canEdit: false }) });

    expect(screen.queryByTestId('block-grip-top')).toBeNull();
    expect(screen.queryByTestId('block-grip-bottom')).toBeNull();
  });

  it('a time block draws both grips even though it carries no can_edit of its own', () => {
    draw({ chip: blockChip() });

    expect(screen.getByTestId('block-grip-top')).toBeTruthy();
    expect(screen.getByTestId('block-grip-bottom')).toBeTruthy();
  });
});

describe('the wrapper\'s own row-menu button — task-flavoured, block-flavoured, or absent', () => {
  it('a task chip draws data-row-menu-for, and presses call onRowMenu', () => {
    const onRowMenu = vi.fn();

    draw({ chip: taskChip({ taskId: 42 }), onRowMenu });
    const menu = screen.getByTestId('block-menu');

    expect(menu.getAttribute('data-row-menu-for')).toBe('42');
    expect(menu.hasAttribute('data-row-menu-block')).toBe(false);

    fireEvent.click(menu);
    expect(onRowMenu).toHaveBeenCalledTimes(1);
  });

  it('a block chip draws data-row-menu-block', () => {
    draw({ chip: blockChip({ blockId: 'blk-7' }), onRowMenu: vi.fn() });
    const menu = screen.getByTestId('block-menu');

    expect(menu.getAttribute('data-row-menu-block')).toBe('blk-7');
    expect(menu.hasAttribute('data-row-menu-for')).toBe(false);
  });

  it('a host that passes no onRowMenu (the phone, whose long press is the menu) gets no ⋯', () => {
    draw({ chip: taskChip({ taskId: 42 }) });

    expect(screen.queryByTestId('block-menu')).toBeNull();
  });

  it('a Google event drawn as a timed block gets no row-menu at all', () => {
    draw({ chip: eventChip() });

    expect(screen.queryByTestId('block-menu')).toBeNull();
  });
});

describe('parity review #6 — every block shows its duration, a brief one its clock too', () => {
  // `chip.minutes` is a SEPARATE, optional field from this file's own
  // `props.minutes` (the wrapper's geometry/brief input) — `AgendaHost.tsx`'s
  // own `resolveMineCalendarChip()` (batch H) is documented to set both from
  // the same wire number, so both are set identically here too, matching a
  // real caller rather than a fixture this file's own render could not
  // actually produce.
  it('a 45-minute (non-brief) block shows data-agenda-when, never data-agenda-at', () => {
    draw({
      chip: blockChip({ time: '13:00', minutes: 45 }),
      minutes: 45,
      hourHeightPx: 96,
      vocabulary: { ...vocabulary(), durationUnitHour: 'h', durationUnitMinute: 'm' },
    });

    const at = screen.getByTestId('block-chip-at');
    const when = screen.getByTestId('block-chip-when');

    expect(at.style.display).toBe('none');
    expect(when.style.display).not.toBe('none');
    expect(when.textContent).toBe('45m');
  });

  it('a 15-minute (brief) block shows both — "13:00 ⧗ Stand-up 15m"', () => {
    draw({
      chip: blockChip({ time: '13:00', title: 'Stand-up', minutes: 15 }),
      minutes: 15,
      hourHeightPx: 96,
      vocabulary: { ...vocabulary(), durationUnitHour: 'h', durationUnitMinute: 'm' },
    });

    const at = screen.getByTestId('block-chip-at');
    const title = screen.getByTestId('block-chip-title');
    const when = screen.getByTestId('block-chip-when');

    expect(at.style.display).not.toBe('none');
    expect(at.textContent).toBe('13:00');
    expect(screen.getByTestId('icon:fas fa-hourglass-half')).toBeTruthy();
    expect(title.textContent).toBe('Stand-up');
    expect(when.style.display).not.toBe('none');
    expect(when.textContent).toBe('15m');
  });

  it('a 60-minute (neither brief nor snug) block still shows its duration — "every block", not only a short one', () => {
    draw({
      chip: taskChip({ time: '09:00', minutes: 60 }),
      minutes: 60,
      hourHeightPx: 96,
      vocabulary: { ...vocabulary(), durationUnitHour: 'h', durationUnitMinute: 'm' },
    });

    const when = screen.getByTestId('block-chip-when');

    expect(when.style.display).not.toBe('none');
    expect(when.textContent).toBe('1h');
  });
});

describe('D4 — the grips are invisible at rest, .55 only while the block is hovered (app.css:1942-1944)', () => {
  it('both grips sit at opacity 0 with no hover at all', () => {
    draw({ chip: taskChip({ canEdit: true }) });

    expect(screen.getByTestId('block-grip-top').style.opacity).toBe('0');
    expect(screen.getByTestId('block-grip-bottom').style.opacity).toBe('0');
  });

  it('hovering the block lifts both grips to .55, and leaving drops them back to 0', () => {
    draw({ chip: taskChip({ canEdit: true }) });

    // ⚠️ `pointerEnter`, NOT `mouseEnter` — react-native-web's hover
    // responder listens on pointer events only (`SettingsTabStrip.test.tsx`'s
    // own identical, measured note).
    fireEvent.pointerEnter(screen.getByTestId('block'));

    expect(screen.getByTestId('block-grip-top').style.opacity).toBe('0.55');
    expect(screen.getByTestId('block-grip-bottom').style.opacity).toBe('0.55');

    fireEvent.pointerLeave(screen.getByTestId('block'));

    expect(screen.getByTestId('block-grip-top').style.opacity).toBe('0');
    expect(screen.getByTestId('block-grip-bottom').style.opacity).toBe('0');
  });

  it('hovering a block with no grips at all (read-only task) draws nothing to reveal', () => {
    draw({ chip: taskChip({ canEdit: false }) });

    fireEvent.pointerEnter(screen.getByTestId('block'));

    expect(screen.queryByTestId('block-grip-top')).toBeNull();
    expect(screen.queryByTestId('block-grip-bottom')).toBeNull();
  });
});

describe('the run cluster — supported, never gated by this file', () => {
  it('draws nothing when no run prop is given', () => {
    draw({ chip: blockChip() });
    expect(screen.queryByTestId('block-run')).toBeNull();
  });

  it('renders the given RunChip when the caller supplies one, whatever its state', () => {
    draw({
      chip: blockChip({ blockId: 'blk-4' }),
      run: {
        taskId: 447,
        blockId: 4,
        title: 'Tidy the inbox',
        face: '4:11',
        state: 'running',
        labels: { runStart: 'Start the clock on this', runStop: 'Stop the clock', runDiscard: 'Throw the clock away' },
        icon,
        onStart: vi.fn(),
        onStop: vi.fn(),
        onDiscard: vi.fn(),
      },
    });

    expect(screen.getByTestId('block-run')).toBeTruthy();
  });
});
