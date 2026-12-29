/**
 * `PlanBacklogRow` in isolation — `PlanBacklog.test.tsx` already covers the
 * estimate/sliver/"planned of" sentence and the settle sort end to end
 * (fix batch C's own finding C4); this file adds the row's own settled-dim
 * opacity, which needs pointer/focus events this file can fire directly.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PlanBacklogRow, type PlanBacklogRowProps } from '../../../components/app/plan/PlanBacklogRow';
import type { PlanRowDurationWords } from '../../../components/app/plan/planRow';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const WORDS: PlanRowDurationWords = {
  durationUnitHour: 'h',
  durationUnitMinute: 'm',
  plannedOf: ':planned of :estimate planned',
  plannedOnly: ':planned planned',
};

function defaultProps(overrides: Partial<PlanBacklogRowProps> = {}): PlanBacklogRowProps {
  return {
    task: { id: 1, title: 'Write the funder report', spaceId: 1 },
    rowMenuLabel: 'More actions',
    estimateMinutes: 0,
    plannedMinutes: 0,
    settled: false,
    openHref: null,
    focusHref: null,
    durationWords: WORDS,
    icon,
    onOpenTask: vi.fn(),
    onRowMenu: vi.fn(),
    testID: 'row',
    ...overrides,
  };
}

describe('estimate and sliver', () => {
  it('draws neither when there is no estimate, whatever is planned', () => {
    render(<PlanBacklogRow {...defaultProps({ estimateMinutes: 0, plannedMinutes: 45 })} />);

    expect(screen.queryByTestId('row-estimate')).toBeNull();
    expect(screen.queryByTestId('row-sliver')).toBeNull();
    // The sentence still draws — "planned alone" branch.
    expect(screen.getByTestId('row-said').textContent).toBe('45m planned');
  });

  it('draws the hourglass figure and the sliver track+fill when there is an estimate', () => {
    render(<PlanBacklogRow {...defaultProps({ estimateMinutes: 90, plannedMinutes: 30 })} />);

    expect(screen.getByTestId('row-estimate').textContent).toContain('1h 30m');
    expect(screen.getByTestId('row-sliver')).toBeTruthy();

    const fill = screen.getByTestId('row-sliver-fill') as HTMLElement;

    expect(fill.style.width).toBe('33%');
  });
});

describe('is-settled dimming', () => {
  it('dims a settled row at rest', () => {
    render(<PlanBacklogRow {...defaultProps({ settled: true })} />);

    expect(getComputedStyle(screen.getByTestId('row')).opacity).toBe('0.75');
  });

  it('restores full opacity on pointer hover, and dims again on leave', () => {
    render(<PlanBacklogRow {...defaultProps({ settled: true })} />);

    const row = screen.getByTestId('row');

    fireEvent.pointerEnter(row);
    expect(getComputedStyle(row).opacity).toBe('1');

    fireEvent.pointerLeave(row);
    expect(getComputedStyle(row).opacity).toBe('0.75');
  });

  it('never dims an unsettled row, hovered or not', () => {
    render(<PlanBacklogRow {...defaultProps({ settled: false })} />);

    expect(getComputedStyle(screen.getByTestId('row')).opacity).toBe('1');
  });
});

/**
 * ⚠️ THE ROW'S MARKERS ARE THE WHOLE OF ITS CONTRIBUTION TO THE ⋯ MENU.
 * `web/menu/row.ts`'s `planStateOf()` gates "Open task" on `data-plan-open` (or
 * a Blade anchor, which a Tier A view may not draw) and "Open in focus" on
 * `data-plan-focus`; nothing here renders either URL, so a test that only
 * looked at the screen would see no difference at all. See this file's own
 * subject file, and `web/app/plan/__tests__/planRowMenuEndToEnd.test.tsx` for
 * the same two facts driven through the real module.
 */
describe('the data-* markers the backlog menu is gated on', () => {
  it('stamps both server-built URLs beside the row identity', () => {
    render(
      <PlanBacklogRow
        {...defaultProps({ openHref: '/tasks/items/1/open', focusHref: '/focus?task=1' })}
      />
    );

    const row = screen.getByTestId('row');

    expect(row.getAttribute('data-plan-task')).toBe('1');
    expect(row.getAttribute('data-plan-open')).toBe('/tasks/items/1/open');
    expect(row.getAttribute('data-plan-focus')).toBe('/focus?task=1');
  });

  it('omits the attribute the page sent no URL for, rather than writing an empty one', () => {
    render(<PlanBacklogRow {...defaultProps({ openHref: '/tasks/items/1/open', focusHref: null })} />);

    const row = screen.getByTestId('row');

    expect(row.getAttribute('data-plan-open')).toBe('/tasks/items/1/open');
    expect(row.hasAttribute('data-plan-focus')).toBe(false);
  });

  it('keeps the identity marker on a row with neither URL', () => {
    render(<PlanBacklogRow {...defaultProps()} />);

    const row = screen.getByTestId('row');

    expect(row.getAttribute('data-plan-task')).toBe('1');
    expect(row.hasAttribute('data-plan-open')).toBe(false);
    expect(row.hasAttribute('data-plan-focus')).toBe(false);
  });
});

describe('onOpenTask / onRowMenu', () => {
  it('still fire on the title press and the ⋯ press, unaffected by the new props', () => {
    const onOpenTask = vi.fn();
    const onRowMenu = vi.fn();

    render(<PlanBacklogRow {...defaultProps({ onOpenTask, onRowMenu })} />);

    fireEvent.click(screen.getByTestId('row-title'));
    expect(onOpenTask).toHaveBeenCalledWith(1);

    fireEvent.click(screen.getByTestId('row-menu'));
    expect(onRowMenu).toHaveBeenCalledWith(1);
  });
});

describe('onPressRow (a touch host)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('presses to onPressRow from the title or the body, and draws no ⋯', () => {
    const onPressRow = vi.fn();
    const onOpenTask = vi.fn();

    render(<PlanBacklogRow {...defaultProps({ onPressRow, onOpenTask })} />);

    expect(screen.queryByTestId('row-menu')).toBeNull();

    fireEvent.click(screen.getByTestId('row-title'));
    fireEvent.click(screen.getByTestId('row-said'));

    expect(onPressRow).toHaveBeenCalledTimes(2);
    expect(onPressRow).toHaveBeenCalledWith(1);
    expect(onOpenTask).not.toHaveBeenCalled();
  });

  it('a long press calls onRowMenu', () => {
    vi.useFakeTimers();

    const onRowMenu = vi.fn();
    const onPressRow = vi.fn();

    render(<PlanBacklogRow {...defaultProps({ onPressRow, onRowMenu })} />);

    const title = screen.getByTestId('row-title');

    fireEvent.mouseDown(title);
    act(() => {
      vi.advanceTimersByTime(800);
    });
    fireEvent.mouseUp(title);

    expect(onRowMenu).toHaveBeenCalledWith(1);
  });

  it('without it the row is unchanged: the ⋯ is drawn and the title opens the task', () => {
    const onOpenTask = vi.fn();

    render(<PlanBacklogRow {...defaultProps({ onOpenTask })} />);
    fireEvent.click(screen.getByTestId('row-title'));

    expect(screen.getByTestId('row-menu')).toBeTruthy();
    expect(screen.queryByTestId('row-press')).toBeNull();
    expect(onOpenTask).toHaveBeenCalledWith(1);
  });
});
