/**
 * `PlanBacklogTabs` — roving `tabIndex` plus the arrow-key walk fix batch
 * C's own finding C3 closes: `planner.js:580-629`'s `walkTabs()`, ported.
 * ArrowRight/ArrowDown moves to the next tab, ArrowLeft/ArrowUp to the
 * previous, Home/End to the first/last, every direction wraps, a press
 * selects AND moves focus, and a plain click selects without needing a key
 * at all.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { PlanBacklogTabs } from '../PlanBacklogTabs';
import { PLAN_GROUP_ORDER, type PlanGroupKey } from '@piju/ui/components/app/plan/planRow';

const LABELS: Record<'all' | PlanGroupKey, string> = {
  all: 'All tasks',
  overdue: 'Overdue',
  today: 'Due today',
  week: 'Next 7 days',
  undated: 'No date',
};

function renderTabs(active: 'all' | PlanGroupKey, onSelect = vi.fn()) {
  render(
    <PlanBacklogTabs
      order={['all', ...PLAN_GROUP_ORDER]}
      labels={LABELS}
      active={active}
      onSelect={onSelect}
      icon={glyph => <i className={glyph} />}
      testID="plan-backlog-tabs"
    />
  );

  return onSelect;
}

describe('the five tabs', () => {
  it('render with role="tab" inside a tablist, the active one aria-selected and tabIndex 0, the rest tabIndex -1', () => {
    renderTabs('today');

    expect(screen.getAllByRole('tab')).toHaveLength(5);

    const on = screen.getByTestId('plan-backlog-tabs-today');
    const off = screen.getByTestId('plan-backlog-tabs-overdue');

    expect(on.getAttribute('aria-selected')).toBe('true');
    expect(on.getAttribute('tabIndex') ?? on.tabIndex.toString()).toBe('0');
    expect(off.getAttribute('aria-selected')).toBe('false');
    expect(off.getAttribute('tabIndex') ?? off.tabIndex.toString()).toBe('-1');
    expect(on.getAttribute('data-tip')).toBe('Due today');
    expect(on.getAttribute('aria-label')).toBe('Due today');
    expect(on.textContent).not.toContain('Due today');
  });
});

describe('a mouse click', () => {
  it('selects the pressed tab', () => {
    const onSelect = renderTabs('overdue');

    fireEvent.click(screen.getByTestId('plan-backlog-tabs-week'));

    expect(onSelect).toHaveBeenCalledWith('week');
  });
});

describe('keyboard walking — planner.js\'s own walkTabs(), ported', () => {
  it('ArrowRight from the middle moves to the next tab and focuses it', () => {
    const onSelect = renderTabs('today');

    const from = screen.getByTestId('plan-backlog-tabs-today');

    from.focus();
    fireEvent.keyDown(from, { key: 'ArrowRight' });

    expect(onSelect).toHaveBeenCalledWith('week');
    expect(document.activeElement).toBe(screen.getByTestId('plan-backlog-tabs-week'));
  });

  it('ArrowRight from the last tab wraps to the first', () => {
    const onSelect = renderTabs('undated');

    const last = screen.getByTestId('plan-backlog-tabs-undated');

    last.focus();
    fireEvent.keyDown(last, { key: 'ArrowRight' });

    expect(onSelect).toHaveBeenCalledWith('all');
    expect(document.activeElement).toBe(screen.getByTestId('plan-backlog-tabs-all'));
  });

  it('ArrowLeft from the first tab wraps to the last', () => {
    const onSelect = renderTabs('all');

    const first = screen.getByTestId('plan-backlog-tabs-all');

    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowLeft' });

    expect(onSelect).toHaveBeenCalledWith('undated');
    expect(document.activeElement).toBe(screen.getByTestId('plan-backlog-tabs-undated'));
  });

  it('ArrowDown behaves like ArrowRight, ArrowUp like ArrowLeft', () => {
    const onSelect = renderTabs('today');

    fireEvent.keyDown(screen.getByTestId('plan-backlog-tabs-today'), { key: 'ArrowDown' });
    expect(onSelect).toHaveBeenLastCalledWith('week');

    fireEvent.keyDown(screen.getByTestId('plan-backlog-tabs-today'), { key: 'ArrowUp' });
    expect(onSelect).toHaveBeenLastCalledWith('overdue');
  });

  it('Home jumps to the first tab, End to the last, from wherever focus is', () => {
    const onSelect = renderTabs('week');

    fireEvent.keyDown(screen.getByTestId('plan-backlog-tabs-week'), { key: 'Home' });
    expect(onSelect).toHaveBeenLastCalledWith('all');
    expect(document.activeElement).toBe(screen.getByTestId('plan-backlog-tabs-all'));

    fireEvent.keyDown(screen.getByTestId('plan-backlog-tabs-week'), { key: 'End' });
    expect(onSelect).toHaveBeenLastCalledWith('undated');
    expect(document.activeElement).toBe(screen.getByTestId('plan-backlog-tabs-undated'));
  });

  it('a key with no route (e.g. Tab) selects nothing and is not prevented', () => {
    const onSelect = renderTabs('today');

    const event = fireEvent.keyDown(screen.getByTestId('plan-backlog-tabs-today'), { key: 'Tab' });

    expect(onSelect).not.toHaveBeenCalled();
    // `fireEvent` returns `false` when `preventDefault()` was called.
    expect(event).toBe(true);
  });

  it('prevents the default on a routed key — ArrowDown must not also scroll the backlog column', () => {
    const onSelect = renderTabs('today');

    const event = fireEvent.keyDown(screen.getByTestId('plan-backlog-tabs-today'), { key: 'ArrowDown' });

    expect(onSelect).toHaveBeenCalled();
    expect(event).toBe(false);
  });
});

describe('touch', () => {
  it('gives each tab a 44pt row share on the phone, and leaves the pointer strip as it was', () => {
    const { unmount } = render(
      <PlanBacklogTabs order={['all', ...PLAN_GROUP_ORDER]} labels={LABELS} active="all" onSelect={vi.fn()} icon={glyph => <i className={glyph} />} touch />
    );

    for (const tab of screen.getAllByRole('tab')) {
      expect(getComputedStyle(tab).minHeight).toBe('44px');
    }

    unmount();
    renderTabs('all');

    for (const tab of screen.getAllByRole('tab')) {
      expect(getComputedStyle(tab).minHeight).not.toBe('44px');
    }
  });
});
