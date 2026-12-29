/**
 * `PriorityPanel` — quick add's priority panel, driven as the real
 * component. See the batch's report for the mutation table this suite
 * stands guard over.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { PriorityPanel, type PriorityPanelProps } from '../../../../components/app/quickAdd/panels/PriorityPanel';

const LABELS = {
  clearPriority: 'No priority',
  priorityUrgent: 'Urgent',
  priorityHigh: 'High',
  priorityMedium: 'Medium',
  priorityLow: 'Low',
};

/**
 * `SearchOverlay.test.tsx`'s own stub: a glyph is a marked, empty span. The
 * channel is REQUIRED on every view in this family (`QuickAddIcon`'s own
 * docblock), so every suite has to hand one in — which is the point: a test
 * that could leave it out is a test that would not notice a component drawing
 * a Unicode stand-in instead.
 */
function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function drawProps(overrides: Partial<PriorityPanelProps> = {}): PriorityPanelProps {
  return {
    labels: LABELS,
    icon,
    chosen: null,
    onPick: vi.fn(),
    testID: 'priority-panel',
    ...overrides,
  };
}

function draw(overrides: Partial<PriorityPanelProps> = {}) {
  return render(<PriorityPanel {...drawProps(overrides)} />);
}

describe('PriorityPanel', () => {
  it('draws the four ranks urgent-first, with their own words', () => {
    draw();

    const rows = screen.getByTestId('priority-panel-rows').children;

    expect(rows).toHaveLength(4);
    expect(screen.getByTestId('priority-panel-row-urgent').textContent).toContain(LABELS.priorityUrgent);
    expect(screen.getByTestId('priority-panel-row-high').textContent).toContain(LABELS.priorityHigh);
    expect(screen.getByTestId('priority-panel-row-medium').textContent).toContain(LABELS.priorityMedium);
    expect(screen.getByTestId('priority-panel-row-low').textContent).toContain(LABELS.priorityLow);
  });

  /**
   * ⚠️ THE MARKS ARE THE INJECTED ONES, NEVER CHARACTERS THIS FILE PICKED. An
   * earlier draft of this panel declared an OPTIONAL `icon` with a plain-text
   * stand-in behind it, and nothing in this suite noticed — which is how three
   * separate batches each invented one, each a little differently. The channel
   * is required now, and this is the case that says the panel threads it.
   */
  it('draws every rank\'s own mark, the tick and the clear ✕ from the icon channel', () => {
    draw({ chosen: 'urgent' });

    // `RANKS`'s own four, a tick per row (the column is always there — see
    // `ScheduleOption`'s own rule) and the clear button's ✕.
    expect(screen.getAllByTestId('icon:fas fa-check').length).toBe(4);
    expect(screen.getByTestId('icon:fas fa-xmark')).toBeTruthy();
    expect(screen.getAllByTestId(/^icon:fas fa-/).length).toBeGreaterThanOrEqual(6);

    // And nothing on screen is a Unicode stand-in for one of them.
    expect(screen.getByTestId('priority-panel-rows').textContent).not.toContain('\u26a1');
    expect(screen.getByTestId('priority-panel-rows').textContent).not.toContain('\u2713');
  });

  it('ticks nothing when the sentence has not ranked itself, honestly', () => {
    draw({ chosen: null });

    expect(screen.getByTestId('priority-panel-row-urgent').getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByTestId('priority-panel-row-high').getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByTestId('priority-panel-row-medium').getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByTestId('priority-panel-row-low').getAttribute('aria-pressed')).toBe('false');
  });

  it('ticks the chosen rank and calls onPick with its value on a press, never toggling off', () => {
    const onPick = vi.fn();

    draw({ chosen: 'high', onPick });

    expect(screen.getByTestId('priority-panel-row-high').getAttribute('aria-pressed')).toBe('true');

    // Pressing the ALREADY-chosen row still asks for it again — a rank row
    // is not a radio that clears itself, `box.ts`'s own `pickPriority()`.
    fireEvent.click(screen.getByTestId('priority-panel-row-high'));
    expect(onPick).toHaveBeenCalledWith('high');

    fireEvent.click(screen.getByTestId('priority-panel-row-urgent'));
    expect(onPick).toHaveBeenCalledWith('urgent');
  });

  it('hides the clear button while nothing is ranked, and shows it once something is', () => {
    const { rerender } = draw({ chosen: null });

    expect(screen.queryByTestId('priority-panel-clear')).toBeNull();

    rerender(<PriorityPanel {...drawProps({ chosen: 'low' })} />);

    expect(screen.getByTestId('priority-panel-clear').textContent).toContain(LABELS.clearPriority);
  });

  it('calls onPick(null) from the clear button', () => {
    const onPick = vi.fn();

    draw({ chosen: 'medium', onPick });

    fireEvent.click(screen.getByTestId('priority-panel-clear'));

    expect(onPick).toHaveBeenCalledWith(null);
  });
});
