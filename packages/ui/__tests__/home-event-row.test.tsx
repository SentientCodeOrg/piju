/**
 * `HomeEventRow` — mentions, and both halves of the assigned card.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { HomeEventRow, type HomeEventRowProps, type HomeEventRowShape } from '../components/app/home/HomeEventRow';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function row(overrides: Partial<HomeEventRowShape> = {}): HomeEventRowShape {
  return {
    taskId: 21,
    title: 'You were mentioned',
    done: false,
    kind: 'task',
    canEdit: true,
    priority: '',
    href: '/items/21/open',
    where: 'Marketing',
    when: '3 hours ago',
    snippet: null,
    ...overrides,
  };
}

function defaultProps(overrides: Partial<HomeEventRowProps> = {}): HomeEventRowProps {
  return {
    row: row(),
    menuLabel: 'Row menu',
    icon,
    onOpen: vi.fn(),
    onRowMenu: vi.fn(),
    testID: 'event',
    ...overrides,
  };
}

function draw(overrides: Partial<HomeEventRowProps> = {}) {
  return render(<HomeEventRow {...defaultProps(overrides)} />);
}

describe('§10.2 — the attributes', () => {
  it('the wrapper carries data-event-row (bare), data-task-row (bare), data-task-id, data-task-type, data-can-edit, data-priority', () => {
    const { container } = draw({ row: row({ taskId: 8, kind: 'approval', canEdit: false, priority: 'urgent' }) });

    const wrapper = container.querySelector('[data-task-id="8"]') as HTMLElement;

    expect(wrapper.hasAttribute('data-event-row')).toBe(true);
    expect(wrapper.hasAttribute('data-task-row')).toBe(true);
    expect(wrapper.getAttribute('data-task-type')).toBe('approval');
    expect(wrapper.getAttribute('data-can-edit')).toBe('0');
    expect(wrapper.getAttribute('data-priority')).toBe('urgent');
  });

  it('the anchor keeps a real href and carries data-menu-through and data-event-open', () => {
    const { container } = draw({ row: row({ href: '/items/21/open' }) });

    const anchor = container.querySelector('a[href="/items/21/open"]') as HTMLAnchorElement;

    expect(anchor).toBeTruthy();
    expect(anchor.hasAttribute('data-menu-through')).toBe(true);
    expect(anchor.hasAttribute('data-event-open')).toBe(true);
  });

  it('the ⋯ carries data-row-menu and fires onRowMenu with the task id AND the row key', () => {
    const onRowMenu = vi.fn();

    draw({ row: row({ taskId: 21, rowKey: '7:21' }), onRowMenu });

    const menu = document.querySelector('[data-row-menu]') as HTMLElement;

    fireEvent.click(menu);
    expect(onRowMenu).toHaveBeenCalledWith(21, '7:21');
    // The row names its key in the DOM, so a host can anchor the menu under THIS row among same-numbered ones.
    expect(document.querySelector('[data-event-row]')?.getAttribute('data-row-key')).toBe('7:21');
  });

  it('draws no menu button when menuLabel is null', () => {
    const { container } = draw({ menuLabel: null });

    expect(container.querySelector('[data-row-menu]')).toBeNull();
  });
});

describe('the row menu, hovered directly rather than through the row', () => {
  /**
   * ⚠️ `.tasks-rowmenu:hover`'s OWN `opacity: 1` (app.css:12681), restated on
   * `menuHoveredSelf` even though the row's own `onPointerEnter` normally
   * guarantees it first (the menu sits inside that box, so a real cursor has
   * to cross the row to reach it). Firing the pointer event straight at the
   * menu, skipping the row, is the case this restatement actually catches:
   * without it the menu tints its background but stays at the row's own dim
   * 0.45, a still-faded button that has nonetheless changed colour.
   */
  it('reveals and tints the menu even when only it, not the row, is hovered', () => {
    draw({ row: row({ taskId: 21 }) });

    const menu = screen.getByTestId('event-menu-21');
    const restingOpacity = getComputedStyle(menu).opacity;
    const restingBackground = getComputedStyle(menu).backgroundColor;

    fireEvent.pointerEnter(menu);

    expect(getComputedStyle(menu).opacity).toBe('1');
    expect(getComputedStyle(menu).opacity).not.toBe(restingOpacity);
    expect(getComputedStyle(menu).backgroundColor).not.toBe(restingBackground);

    fireEvent.pointerLeave(menu);
    expect(getComputedStyle(menu).opacity).toBe(restingOpacity);
  });
});

describe('the open press', () => {
  it('calls onOpen with the task id on a plain click', () => {
    const onOpen = vi.fn();

    draw({ row: row({ taskId: 21 }), onOpen });

    fireEvent.click(screen.getByText('You were mentioned'));
    expect(onOpen).toHaveBeenCalledWith(21, '21');
  });
});

describe('the sentence', () => {
  it('draws the snippet where there is one', () => {
    draw({ row: row({ snippet: 'left a comment about the deadline' }) });

    expect(screen.getByText('left a comment about the deadline')).toBeTruthy();
  });

  it('draws no snippet where there is none — a hand-over has no sentence', () => {
    draw({ row: row({ snippet: null }) });

    expect(screen.queryByText(/comment/)).toBeNull();
  });
});

describe('rowKey — the identity a multi-workspace client fills', () => {
  it('builds the testIDs from it, and hands it back with the press', () => {
    const onOpen = vi.fn();

    draw({ row: row({ taskId: 6, rowKey: '8:6' }), onOpen });

    expect(screen.getByTestId('event-row-8:6')).toBeTruthy();
    fireEvent.click(screen.getByText('You were mentioned'));
    expect(onOpen).toHaveBeenCalledWith(6, '8:6');
  });
});

describe('the workspace mark', () => {
  const workspaceMark = { glyph: <span data-testid="ws-glyph" />, label: 'Workspace' };

  it('draws the glyph and the name, spoken as the workspace, and never the text diamond', () => {
    draw({ row: row({ workspace: 'Gala' }), workspaceMark });

    expect(screen.getByTestId('ws-glyph')).toBeTruthy();
    expect(screen.getByLabelText('Workspace: Gala')).toBeTruthy();
    expect(screen.queryByText(/◇/)).toBeNull();
  });

  it('without a mark it draws the shared building icon and the bare name', () => {
    draw({ row: row({ workspace: 'Gala' }) });

    expect(screen.getByTestId('icon:fas fa-building')).toBeTruthy();
    expect(screen.getByText('Gala')).toBeTruthy();
    expect(screen.queryByText(/◇/)).toBeNull();
  });
});

