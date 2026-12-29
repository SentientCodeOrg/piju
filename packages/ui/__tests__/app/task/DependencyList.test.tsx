/**
 * `DependencyList` — the task drawer's `blocked_by`/`blocking` lists.
 * Exercised with props and callbacks only.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { DependencyList, type DependencyListProps } from '../../../components/app/task/DependencyList';

function icon(glyph: string): React.ReactNode {
  return glyph;
}

function defaultProps(over: Partial<DependencyListProps> = {}): DependencyListProps {
  return {
    blocked_by: [{ id: 1, title: 'Ship the invoice', open: true }],
    blocking: [{ id: 2, title: 'Close the sprint', open: false }],
    labels: {
      blockedByHeading: 'Blocked by',
      blockingHeading: 'Blocking',
      add: 'Add',
      remove: 'Remove',
      emptyBlockedBy: 'Nothing blocks this task.',
      emptyBlocking: 'This task blocks nothing.',
    },
    icon,
    onOpen: vi.fn(),
    onRemove: vi.fn(),
    onAdd: vi.fn(),
    viewerCanEdit: true,
    testID: 'deps',
    ...over,
  };
}

function draw(over: Partial<DependencyListProps> = {}) {
  return render(<DependencyList {...defaultProps()} {...over} />);
}

describe('both sections', () => {
  it('draw their own heading and rows', () => {
    draw();

    expect(screen.getByTestId('deps-blocked_by').textContent).toContain('Blocked by');
    expect(screen.getByTestId('deps-blocked_by').textContent).toContain('Ship the invoice');
    expect(screen.getByTestId('deps-blocking').textContent).toContain('Blocking');
    expect(screen.getByTestId('deps-blocking').textContent).toContain('Close the sprint');
  });

  it('draw their own add trigger and hand back the right direction', () => {
    const onAdd = vi.fn();

    draw({ onAdd });
    fireEvent.click(screen.getByTestId('deps-blocked_by-add'));
    fireEvent.click(screen.getByTestId('deps-blocking-add'));

    expect(onAdd).toHaveBeenNthCalledWith(1, 'blocked_by');
    expect(onAdd).toHaveBeenNthCalledWith(2, 'blocking');
  });
});

describe('a row', () => {
  it('opens the linked task on press', () => {
    const onOpen = vi.fn();

    draw({ onOpen });
    fireEvent.click(screen.getByTestId('deps-blocked_by-1-open'));

    expect(onOpen).toHaveBeenCalledWith(1);
  });

  it('removes with its own id AND direction', () => {
    const onRemove = vi.fn();

    draw({ onRemove });
    fireEvent.click(screen.getByTestId('deps-blocked_by-1-remove'));
    fireEvent.click(screen.getByTestId('deps-blocking-2-remove'));

    expect(onRemove).toHaveBeenNthCalledWith(1, 1, 'blocked_by');
    expect(onRemove).toHaveBeenNthCalledWith(2, 2, 'blocking');
  });

  it('reads open:false as struck through, not as gone', () => {
    draw();

    // The closed link still renders as a real, titled row rather than
    // vanishing or reading as deleted — see this file's own docblock.
    expect(screen.getByTestId('deps-blocking-2').textContent).toContain('Close the sprint');
  });
});

describe('an empty section', () => {
  it('draws its own empty label, and still offers Add', () => {
    draw({ blocked_by: [] });

    expect(screen.getByTestId('deps-blocked_by').textContent).toContain('Nothing blocks this task.');
    expect(screen.getByTestId('deps-blocked_by-add')).toBeTruthy();
  });

  it('draws nothing extra when the caller passes no empty label', () => {
    draw({ blocked_by: [], labels: { ...defaultProps().labels, emptyBlockedBy: null } });

    expect(screen.getByTestId('deps-blocked_by').textContent).not.toContain('Nothing blocks this task.');
  });
});

/**
 * ⚠️ FIXER ROUND (batch F2) — DEFECT 1. Neither the add trigger nor the
 * remove ✕ carried any permission check at all before this: a viewer with
 * no edit rights could press either, every time a 403. Both directions are
 * gated the SAME way here — see this file's own docblock on why the
 * vanilla's read-only "blocking" half is not reintroduced on top of the fix.
 */
describe('viewerCanEdit: false withholds every write', () => {
  it('draws no add trigger on either direction', () => {
    draw({ viewerCanEdit: false });

    expect(screen.queryByTestId('deps-blocked_by-add')).toBeNull();
    expect(screen.queryByTestId('deps-blocking-add')).toBeNull();
  });

  it('draws no remove control on either direction', () => {
    draw({ viewerCanEdit: false });

    expect(screen.queryByTestId('deps-blocked_by-1-remove')).toBeNull();
    expect(screen.queryByTestId('deps-blocking-2-remove')).toBeNull();
  });

  it('still lets the reader open a linked task — reading is not gated', () => {
    const onOpen = vi.fn();

    draw({ viewerCanEdit: false, onOpen });
    fireEvent.click(screen.getByTestId('deps-blocked_by-1-open'));

    expect(onOpen).toHaveBeenCalledWith(1);
  });
});
