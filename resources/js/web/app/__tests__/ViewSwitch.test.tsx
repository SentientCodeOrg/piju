/**
 * `ViewSwitch` — the board's view strip, the only shape at every width (no
 * "View ▾" dropdown since 2026-09-29): which of `<Link>`/`<a>` a tab renders
 * as, which tab is current, and the Calendar tab's own mode dropdown off the
 * calendar.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@inertiajs/react', () => ({
  // The same shape `Activity.test.tsx` mocks `Link` as: a plain anchor
  // carrying `data-inertia` and forwarding every other prop, so this file can
  // tell a React tab from a Blade one without a real Inertia context.
  Link: ({
    href,
    className,
    children,
    onClick,
    ...rest
  }: {
    href: string;
    className?: string;
    children: React.ReactNode;
    onClick?: () => void;
  }) => (
    <a href={href} className={className} data-inertia onClick={onClick} {...rest}>
      {children}
    </a>
  ),
}));

const post = vi.fn(async () => ({ ok: true }));
vi.mock('../../write', () => ({ post: (...args: unknown[]) => post(...(args as [])) }));

import { ViewSwitch, type ViewSwitchProps } from '../ViewSwitch';
import { ViewSwitchTabs } from '../ViewSwitchTabs';
import {
  MinePickerGroupProvider,
  useMinePickerGroup,
  type MinePickerId,
} from '@piju/ui/components/app/mine/MinePickerGroup';
import type { ActivityTab } from '@piju/ui/components/app/index';

function tab(overrides: Partial<ActivityTab> = {}): ActivityTab {
  return {
    key: 'board',
    glyph: 'fas fa-table-columns',
    label: 'Board',
    href: '/spaces/1-marketing',
    current: false,
    inertia: false,
    ...overrides,
  };
}

function draw(over: Partial<ViewSwitchProps> = {}) {
  const tabs = over.tabs ?? {
    label: 'View',
    items: [
      tab({ key: 'board', label: 'Board', href: '/spaces/1-marketing', current: false, inertia: false }),
      tab({
        key: 'activity',
        label: 'Activity',
        glyph: 'fas fa-wave-square',
        href: '/spaces/1-marketing?view=activity',
        current: true,
        inertia: true,
      }),
    ],
  };

  return render(<ViewSwitch {...over} tabs={tabs} />);
}

describe('the strip', () => {
  it('renders a Blade tab as a plain anchor and a React tab as the mocked Link', () => {
    draw();

    const board = screen.getByTestId('view-switch-board');
    const activity = screen.getByTestId('view-switch-activity');

    expect(board.tagName).toBe('A');
    expect(board.hasAttribute('data-inertia')).toBe(false);

    expect(activity.tagName).toBe('A');
    expect(activity.hasAttribute('data-inertia')).toBe(true);
  });

  it('draws every tab as a plain anchor with no link given — the desktop, which has no Inertia', () => {
    render(<ViewSwitchTabs tabs={{ label: 'View', items: [tab({ key: 'activity', label: 'Activity', href: '/a', current: true, inertia: true })] }} />);

    const activity = screen.getByTestId('view-switch-activity');
    expect(activity.tagName).toBe('A');
    expect(activity.hasAttribute('data-inertia')).toBe(false);
    expect(activity.getAttribute('href')).toBe('/a');
  });

  it('marks the current tab active and leaves the others without the class', () => {
    draw();

    expect(screen.getByTestId('view-switch-activity').className).toBe('active');
    expect(screen.getByTestId('view-switch-board').className).toBe('');
  });
});

describe('never a "View" dropdown', () => {
  it('draws no view picker, only the strip, and titles each tab with its word', () => {
    const { container } = draw();

    expect(container.querySelector('.tasks-view-menu, .tasks-view-btn')).toBeNull();
    expect(screen.getByTestId('view-switch-board').getAttribute('title')).toBe('Board');
    expect(screen.getByTestId('view-switch-board').querySelector('.tasks-segmented-label')?.textContent).toBe('Board');
  });

  it('still draws the strip — empty — when a board hides every tab', () => {
    draw({ tabs: { label: 'View', items: [] } });

    expect(screen.getByTestId('view-switch')).toBeTruthy();
  });
});

// ── The Calendar tab is always a dropdown ────────────────────────────────

const MODES = ['year', 'month', 'week', 'days', 'day', 'schedule'] as const;

function calendar(overrides: Partial<ActivityTab> = {}): ActivityTab {
  const href = '/spaces/1-marketing?view=calendar';

  return tab({
    key: 'calendar',
    label: 'Calendar',
    glyph: 'fas fa-calendar-days',
    href,
    inertia: true,
    modesLabel: 'View',
    modes: MODES.map((mode) => ({ mode, label: mode.toUpperCase(), glyph: `fas fa-${mode}`, href: `${href}&cal=${mode}` })),
    ...overrides,
  });
}

function drawCalendar(item: ActivityTab, children: React.ReactNode = null) {
  return render(
    <MinePickerGroupProvider>
      <ViewSwitch tabs={{ label: 'View', items: [tab({ current: true }), item] }} />
      {children}
    </MinePickerGroupProvider>
  );
}

function OtherPicker({ id }: { id: MinePickerId }): React.ReactElement {
  const group = useMinePickerGroup();

  return (
    <button data-testid={`other-${id}`} onClick={() => group?.toggle(id)}>
      other
    </button>
  );
}

function FocusCaller({ id }: { id: MinePickerId }): React.ReactElement {
  const group = useMinePickerGroup();

  return (
    <button data-testid={`focus-caller-${id}`} onClick={() => group?.focusTrigger(id)}>
      focus it
    </button>
  );
}

describe('the Calendar tab off the calendar', () => {
  it('keeps the tab link and adds a caret that opens every mode, each the tab href plus cal=', () => {
    drawCalendar(calendar());

    expect(screen.getByTestId('view-switch-calendar').getAttribute('href')).toBe('/spaces/1-marketing?view=calendar');

    const caret = screen.getByTestId('mine-calendar-modes-trigger');
    expect(caret.getAttribute('aria-expanded')).toBe('false');
    expect(caret.getAttribute('aria-label')).toBe('View');

    fireEvent.click(caret);
    expect(caret.getAttribute('aria-expanded')).toBe('true');

    for (const mode of MODES) {
      const link = screen.getByTestId(`view-switch-calendar-modes-mode-link-${mode}`);
      expect(link.getAttribute('href')).toBe(`/spaces/1-marketing?view=calendar&cal=${mode}`);
      expect(link.getAttribute('data-calendar-mode')).toBe(mode);
      // An Inertia tab's modes visit the same way the tab does.
      expect(link.hasAttribute('data-inertia')).toBe(true);
    }
  });

  it('closes when a mode is picked, and remembers the mode alone, keepalive', () => {
    post.mockClear();
    drawCalendar(calendar());

    fireEvent.click(screen.getByTestId('mine-calendar-modes-trigger'));
    fireEvent.click(screen.getByTestId('view-switch-calendar-modes-mode-link-week'));

    expect(screen.getByTestId('mine-calendar-modes-trigger').getAttribute('aria-expanded')).toBe('false');
    expect(post).toHaveBeenCalledWith('/preferences/calendar', { mode: 'week' }, undefined, true);
  });

  it('closes on Escape with focus still on the caret, with no coordinator (Activity, Files, Notes)', () => {
    render(<ViewSwitch tabs={{ label: 'View', items: [tab({ current: true }), calendar()] }} />);

    const caret = screen.getByTestId('mine-calendar-modes-trigger');
    fireEvent.click(caret);
    expect(caret.getAttribute('aria-expanded')).toBe('true');

    fireEvent.keyDown(caret, { key: 'Escape' });
    expect(caret.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(caret);
  });

  it('a plain tab press remembers nothing', () => {
    post.mockClear();
    drawCalendar(calendar());

    fireEvent.click(screen.getByTestId('view-switch-calendar'));

    expect(post).not.toHaveBeenCalled();
  });

  it('is one coordinator member: another picker opening closes it, and focusTrigger reaches its caret', () => {
    drawCalendar(calendar(), <><OtherPicker id="tasks-filters-btn" /><FocusCaller id="tasks-calendar-modes" /></>);

    const caret = screen.getByTestId('mine-calendar-modes-trigger');
    fireEvent.click(caret);
    fireEvent.click(screen.getByTestId('other-tasks-filters-btn'));
    expect(caret.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(screen.getByTestId('focus-caller-tasks-calendar-modes'));
    expect(document.activeElement).toBe(caret);
  });

  it('draws a plain tab when no modes are given', () => {
    drawCalendar(calendar({ modes: undefined }));

    expect(screen.getByTestId('view-switch-calendar')).toBeTruthy();
    expect(screen.queryByTestId('mine-calendar-modes-trigger')).toBeNull();
  });

  it('on the calendar leaves the slot for the host\'s own menu and draws no caret of its own', () => {
    const { container } = drawCalendar(calendar({ current: true }));

    expect(container.querySelector('[data-mine-calendar-tab-slot]')).not.toBeNull();
    expect(screen.queryByTestId('mine-calendar-modes-trigger')).toBeNull();
  });

  it('routes through the desktop\'s own link when one is given', () => {
    const visited: string[] = [];
    const Link = ({ href, onClick, ...props }: React.ComponentProps<'a'> & { href: string; onClick?: () => void }) => (
      <a {...props} href={href} onClick={(event) => { event.preventDefault(); onClick?.(); visited.push(href); }} />
    );
    render(<ViewSwitchTabs link={Link} tabs={{ label: 'View', items: [calendar({ href: 'view:calendar', modes: [{ mode: 'week', label: 'Week', glyph: 'g', href: 'view:calendar:week' }] })] }} />);

    fireEvent.click(screen.getByTestId('mine-calendar-modes-trigger'));
    fireEvent.click(within(screen.getByTestId('view-switch-calendar-modes')).getByText('Week'));

    expect(visited).toEqual(['view:calendar:week']);
  });
});
