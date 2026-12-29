/**
 * `MineBulkBar` — the bar itself, work-surfaces page 11 stage 2. Pure Tier A:
 * every string, option list and disabled/busy computation below is handed in
 * as a prop, never read from `t()` or derived here — `useMineSelection.test.ts`
 * is where that decision-making is proven; this file proves the DRAWING and
 * the WIRING (which callback a press reaches, with what argument).
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MineBulkBar, type MineBulkBarLabels, type MineBulkBarProps, type MineBulkOption } from '../MineBulkBar';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function labels(overrides: Partial<MineBulkBarLabels> = {}): MineBulkBarLabels {
  return {
    regionLabel: 'Actions on the selected tasks',
    selectedWord: 'selected',
    selectAllLabel: 'Select all',
    complete: 'Mark complete',
    reopen: 'Mark incomplete',
    priorityLabel: 'Priority',
    priorityPlaceholder: 'Priority…',
    assigneeLabel: 'Assignee',
    assigneePlaceholder: 'Assignee…',
    sectionsLabel: 'Sections',
    sectionsPlaceholder: 'Sections…',
    deleteLabel: 'Delete',
    clearLabel: 'Clear the selection',
    ...overrides,
  };
}

const PRIORITY_OPTIONS: MineBulkOption[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
];

const ASSIGNEE_OPTIONS: MineBulkOption[] = [
  { value: 'none', label: 'Unassigned' },
  { value: '7', label: 'Ada' },
];

const SECTION_OPTIONS: MineBulkOption[] = [
  { value: 'none', label: 'No section' },
  { value: '10', label: 'Backlog' },
];

function baseProps(overrides: Partial<MineBulkBarProps> = {}): MineBulkBarProps {
  return {
    count: 0,
    busy: false,
    labels: labels(),
    priorityOptions: PRIORITY_OPTIONS,
    assigneeOptions: ASSIGNEE_OPTIONS,
    sectionOptions: SECTION_OPTIONS,
    ownsPickers: true,
    canSelectAll: true,
    onToggleSelectAll: vi.fn(),
    onComplete: vi.fn(),
    onReopen: vi.fn(),
    onPriority: vi.fn(),
    onAssign: vi.fn(),
    onSection: vi.fn(),
    onDelete: vi.fn(),
    onClear: vi.fn(),
    icon,
    testID: 'bulk-bar',
    ...overrides,
  };
}

describe('drawing the count and the region', () => {
  it('draws the count and the word after it', () => {
    render(<MineBulkBar {...baseProps({ count: 3 })} />);

    const count = screen.getByTestId('bulk-bar-count');

    expect(count.textContent).toBe('3 selected');
  });

  it('carries the region\'s own accessible name', () => {
    render(<MineBulkBar {...baseProps()} />);

    expect(screen.getByRole('region', { name: 'Actions on the selected tasks' })).toBeTruthy();
  });
});

describe('the blanket "nothing picked" shut', () => {
  it('every act is disabled at count 0, select-all is not', () => {
    render(<MineBulkBar {...baseProps({ count: 0, canSelectAll: true })} />);

    expect(screen.getByTestId('bulk-bar-complete').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('bulk-bar-reopen').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('bulk-bar-delete').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('bulk-bar-select-all').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('complete/reopen/delete light up once something is picked', () => {
    render(<MineBulkBar {...baseProps({ count: 1 })} />);

    expect(screen.getByTestId('bulk-bar-complete').getAttribute('aria-disabled')).not.toBe('true');
    expect(screen.getByTestId('bulk-bar-reopen').getAttribute('aria-disabled')).not.toBe('true');
    expect(screen.getByTestId('bulk-bar-delete').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('pressing a disabled act never reaches its callback', () => {
    const onComplete = vi.fn();

    render(<MineBulkBar {...baseProps({ count: 0, onComplete })} />);
    fireEvent.click(screen.getByTestId('bulk-bar-complete'));

    expect(onComplete).not.toHaveBeenCalled();
  });
});

describe('assignee/section — shut a second time, after and on top of the blanket shut', () => {
  it('drawn as a real picker (not the disabled look-alike) once something is picked and ownsPickers is true', () => {
    render(<MineBulkBar {...baseProps({ count: 1, ownsPickers: true })} />);

    // The real MineInlinePicker draws a "-control" trigger; the disabled
    // look-alike does not.
    expect(screen.getByTestId('bulk-bar-assignee-control')).toBeTruthy();
    expect(screen.getByTestId('bulk-bar-section-control')).toBeTruthy();
  });

  it('shut when nothing is picked, even though ownsPickers is true', () => {
    render(<MineBulkBar {...baseProps({ count: 0, ownsPickers: true })} />);

    expect(screen.queryByTestId('bulk-bar-assignee-control')).toBeNull();
    expect(screen.queryByTestId('bulk-bar-section-control')).toBeNull();
    expect(screen.getByTestId('bulk-bar-assignee').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('bulk-bar-section').getAttribute('aria-disabled')).toBe('true');
  });

  it('shut the moment the selection spans more than one board, even with rows picked', () => {
    render(<MineBulkBar {...baseProps({ count: 2, ownsPickers: false })} />);

    expect(screen.queryByTestId('bulk-bar-assignee-control')).toBeNull();
    expect(screen.getByTestId('bulk-bar-assignee').getAttribute('aria-disabled')).toBe('true');
    expect(screen.queryByTestId('bulk-bar-section-control')).toBeNull();
    expect(screen.getByTestId('bulk-bar-section').getAttribute('aria-disabled')).toBe('true');

    // Priority and delete carry no board's data and stay live.
    expect(screen.getByTestId('bulk-bar-complete').getAttribute('aria-disabled')).not.toBe('true');
    expect(screen.getByTestId('bulk-bar-delete').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('the disabled look-alike still shows the placeholder text', () => {
    render(<MineBulkBar {...baseProps({ count: 0 })} />);

    expect(screen.getByTestId('bulk-bar-assignee').textContent).toContain('Assignee…');
    expect(screen.getByTestId('bulk-bar-section').textContent).toContain('Sections…');
  });
});

describe('busy shuts every control in the bar, never a row\'s own tick (which this component does not draw)', () => {
  it('shuts select-all, every act and clear', () => {
    render(<MineBulkBar {...baseProps({ count: 2, busy: true })} />);

    expect(screen.getByTestId('bulk-bar-select-all').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('bulk-bar-complete').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('bulk-bar-reopen').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('bulk-bar-delete').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('bulk-bar-clear').getAttribute('aria-disabled')).toBe('true');
  });
});

describe('pressing the acts reaches the right callback', () => {
  it('select all', () => {
    const onToggleSelectAll = vi.fn();

    render(<MineBulkBar {...baseProps({ onToggleSelectAll })} />);
    fireEvent.click(screen.getByTestId('bulk-bar-select-all'));

    expect(onToggleSelectAll).toHaveBeenCalledTimes(1);
  });

  it('complete', () => {
    const onComplete = vi.fn();

    render(<MineBulkBar {...baseProps({ count: 1, onComplete })} />);
    fireEvent.click(screen.getByTestId('bulk-bar-complete'));

    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('reopen', () => {
    const onReopen = vi.fn();

    render(<MineBulkBar {...baseProps({ count: 1, onReopen })} />);
    fireEvent.click(screen.getByTestId('bulk-bar-reopen'));

    expect(onReopen).toHaveBeenCalledTimes(1);
  });

  it('delete', () => {
    const onDelete = vi.fn();

    render(<MineBulkBar {...baseProps({ count: 1, onDelete })} />);
    fireEvent.click(screen.getByTestId('bulk-bar-delete'));

    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('clear', () => {
    const onClear = vi.fn();

    render(<MineBulkBar {...baseProps({ onClear })} />);
    fireEvent.click(screen.getByTestId('bulk-bar-clear'));

    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('picking a priority option calls onPriority with that option\'s own value', () => {
    const onPriority = vi.fn();

    render(<MineBulkBar {...baseProps({ count: 1, onPriority })} />);
    fireEvent.click(screen.getByTestId('bulk-bar-priority-control'));
    fireEvent.click(screen.getByTestId('bulk-bar-priority-option-urgent'));

    expect(onPriority).toHaveBeenCalledWith('urgent');
  });

  it('picking "Unassigned" calls onAssign with the "none" sentinel, never ""', () => {
    const onAssign = vi.fn();

    render(<MineBulkBar {...baseProps({ count: 1, onAssign })} />);
    fireEvent.click(screen.getByTestId('bulk-bar-assignee-control'));
    fireEvent.click(screen.getByTestId('bulk-bar-assignee-option-none'));

    expect(onAssign).toHaveBeenCalledWith('none');
  });

  it('picking a real person calls onAssign with their id as a string', () => {
    const onAssign = vi.fn();

    render(<MineBulkBar {...baseProps({ count: 1, onAssign })} />);
    fireEvent.click(screen.getByTestId('bulk-bar-assignee-control'));
    fireEvent.click(screen.getByTestId('bulk-bar-assignee-option-7'));

    expect(onAssign).toHaveBeenCalledWith('7');
  });

  it('picking "No section" calls onSection with the "none" sentinel', () => {
    const onSection = vi.fn();

    render(<MineBulkBar {...baseProps({ count: 1, onSection })} />);
    fireEvent.click(screen.getByTestId('bulk-bar-section-control'));
    fireEvent.click(screen.getByTestId('bulk-bar-section-option-none'));

    expect(onSection).toHaveBeenCalledWith('none');
  });

  it('picking a real section calls onSection with its id as a string', () => {
    const onSection = vi.fn();

    render(<MineBulkBar {...baseProps({ count: 1, onSection })} />);
    fireEvent.click(screen.getByTestId('bulk-bar-section-control'));
    fireEvent.click(screen.getByTestId('bulk-bar-section-option-10'));

    expect(onSection).toHaveBeenCalledWith('10');
  });
});

describe('glyphs — matched to Blade, never picked on meaning', () => {
  it('complete draws fa-circle-check, reopen draws fa-rotate-left (never the bare fa-rotate repeat glyph), delete draws fa-trash, clear draws fa-xmark', () => {
    render(<MineBulkBar {...baseProps({ count: 1 })} />);

    expect(screen.getByTestId('icon:fas fa-circle-check')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-rotate-left')).toBeTruthy();
    expect(screen.queryByTestId('icon:fas fa-rotate')).toBeNull();
    expect(screen.getByTestId('icon:fas fa-trash')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-xmark')).toBeTruthy();
  });

  it('"Select all"/"Select none" carries no icon, matching bulk-bar.blade.php', () => {
    render(<MineBulkBar {...baseProps()} />);

    const selectAll = screen.getByTestId('bulk-bar-select-all');

    expect(selectAll.textContent).toBe('Select all');
  });
});
