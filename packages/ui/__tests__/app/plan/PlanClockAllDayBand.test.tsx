import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { PlanClockAllDayBand, type PlanClockAllDayBandProps } from '../../../components/app/plan/PlanClockAllDayBand';
import type { MineCalendarChipShape } from '@piju/ui/components/app/mine/MineCalendarChip';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const VOCAB = {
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

function gcalChip(overrides: Partial<MineCalendarChipShape> = {}): MineCalendarChipShape {
  return {
    taskId: null,
    eventId: 'evt-1',
    blockId: null,
    title: 'Standup',
    due: '2026-09-15',
    start: null,
    time: null,
    kind: 'gcal',
    done: false,
    priority: '',
    color: null,
    canEdit: false,
    repeats: false,
    rank: '',
    fields: [],
    labels: [],
    assignee: null,
    context: 'Work calendar',
    eventHidden: false,
    ...overrides,
  };
}

/** A task-kind chip — proves this component draws whatever it is handed and never filters `shown`/`rest` itself (that is `PlannerController::allDayBand()`'s own job now). */
function taskChip(overrides: Partial<MineCalendarChipShape> = {}): MineCalendarChipShape {
  return {
    taskId: 42,
    eventId: null,
    blockId: null,
    title: 'Write the report',
    due: '2026-09-15',
    start: null,
    time: null,
    kind: 'task',
    done: false,
    priority: 'medium',
    color: null,
    canEdit: false,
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

function defaultProps(overrides: Partial<PlanClockAllDayBandProps> = {}): PlanClockAllDayBandProps {
  return {
    allDayLabel: 'All day',
    dayKey: '2026-09-15',
    shown: [],
    rest: [],
    expanded: false,
    onToggleExpanded: vi.fn(),
    showLabel: '+2 more',
    hideLabel: 'Show fewer',
    vocabulary: VOCAB,
    icon,
    onRowMenu: vi.fn(),
    testID: 'band',
    ...overrides,
  };
}

describe('PlanClockAllDayBand', () => {
  it('draws the gutter label and every shown chip', () => {
    render(
      <PlanClockAllDayBand
        {...defaultProps({
          shown: [gcalChip({ eventId: 'a', title: 'Standup' }), gcalChip({ eventId: 'b', title: 'Retro' })],
        })}
      />
    );

    expect(screen.getByText('All day')).toBeTruthy();
    expect(screen.getByText('Standup')).toBeTruthy();
    expect(screen.getByText('Retro')).toBeTruthy();
  });

  it('draws whatever `shown`/`rest` are handed, task chips included — this file trusts the server, it does not filter', () => {
    // ⚠️ THE POSITIVE PROOF the coordinator asked for: a task-typed chip
    // reaches the screen when the CALLER hands it one, because the filter
    // now lives in `PlannerController::allDayBand()`, not here. Whether the
    // real `/plan` response ever actually includes one is that method's own
    // three pinned PHPUnit tests to prove, not this file's.
    render(render1());

    function render1() {
      return (
        <PlanClockAllDayBand
          {...defaultProps({
            shown: [taskChip({ title: 'A task, handed in anyway' })],
          })}
        />
      );
    }

    expect(screen.getByText('A task, handed in anyway')).toBeTruthy();
  });

  it('draws no toggle at all when `rest` is empty', () => {
    render(<PlanClockAllDayBand {...defaultProps({ shown: [gcalChip()], rest: [] })} />);

    expect(screen.queryByTestId('band-more')).toBeNull();
  });

  it('shows the collapsed label and hides the rest chips until expanded', () => {
    const rest = [gcalChip({ eventId: 'r1', title: 'Holiday: half day' })];

    render(<PlanClockAllDayBand {...defaultProps({ shown: [gcalChip({ eventId: 'a' })], rest, showLabel: '+1 more', hideLabel: 'Show fewer' })} />);

    const toggle = screen.getByTestId('band-more');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByText('+1 more')).toBeTruthy();

    const restRow = screen.getByText('Holiday: half day').closest('[data-plan-clock-all-day-rest]') as HTMLElement | null;
    expect(restRow).not.toBeNull();
    expect(restRow?.style.display).toBe('none');
  });

  it('toggling calls back, and the button carries `aria-controls` pointing at the rest container by id', () => {
    const onToggleExpanded = vi.fn();
    const rest = [gcalChip({ eventId: 'r1', title: 'Holiday' })];

    render(<PlanClockAllDayBand {...defaultProps({ shown: [gcalChip({ eventId: 'a' })], rest, onToggleExpanded, dayKey: '2026-09-15' })} />);

    const toggle = screen.getByTestId('band-more');
    expect(toggle.getAttribute('aria-controls')).toBe('tasks-plan-allday-rest-2026-09-15');
    expect(document.getElementById('tasks-plan-allday-rest-2026-09-15')).not.toBeNull();

    fireEvent.click(toggle);
    expect(onToggleExpanded).toHaveBeenCalledTimes(1);
  });

  it('expanded shows the hide label and reveals the rest chips', () => {
    const rest = [gcalChip({ eventId: 'r1', title: 'Holiday' })];

    render(
      <PlanClockAllDayBand
        {...defaultProps({ shown: [gcalChip({ eventId: 'a' })], rest, expanded: true, showLabel: '+1 more', hideLabel: 'Show fewer' })}
      />
    );

    const toggle = screen.getByTestId('band-more');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Show fewer')).toBeTruthy();

    const restRow = screen.getByText('Holiday').closest('[data-plan-clock-all-day-rest]') as HTMLElement | null;
    expect(restRow?.style.display).not.toBe('none');
  });

  it('a gcal chip opens through `onOpenEvent`, keyed by its own event id', () => {
    const onOpenEvent = vi.fn();

    render(<PlanClockAllDayBand {...defaultProps({ shown: [gcalChip({ eventId: 'evt-9', title: 'Board sync' })], onOpenEvent })} />);

    fireEvent.click(screen.getByText('Board sync'));
    expect(onOpenEvent).toHaveBeenCalledWith('evt-9');
  });

  it('the row menu callback is handed the chip that was pressed', () => {
    const onRowMenu = vi.fn();
    const chip = gcalChip({ eventId: 'evt-3', title: 'Sprint review' });

    render(<PlanClockAllDayBand {...defaultProps({ shown: [chip], onRowMenu })} />);

    fireEvent.click(screen.getByTitle('More actions'));
    expect(onRowMenu).toHaveBeenCalledWith(expect.objectContaining({ eventId: 'evt-3' }));
  });
});
