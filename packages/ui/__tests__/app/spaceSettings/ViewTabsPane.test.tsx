/**
 * `ViewTabsPane` — a fixed (`SpaceTabs::FLOOR`) row draws a chip and no
 * control at all, never a disabled toggle; an optional row draws an
 * `aria-pressed` icon button (never a switch — Amendment 1's own exemption)
 * that reads on/off from `row.on`.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../../resources/js/tokens';
import { CoarsePointerProvider } from '../../../components/app/spaceSettings/pointer';
import { ViewTabsPane, type ViewTabsPaneProps } from '../../../components/app/spaceSettings/ViewTabsPane';
import type { ViewTabRow } from '../../../components/app/spaceSettings/types';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const TEXT = {
  heading: 'Tabs',
  hint: 'Choose which views this board shows.',
  offHint: 'A tab that is off still opens if someone has the link.',
  alwaysShown: 'Always shown',
  toggle: 'Show or hide this tab',
};

function row(overrides: Partial<ViewTabRow> = {}): ViewTabRow {
  return { key: 'board', label: 'Board', icon: 'fa-table-columns', fixed: true, on: true, ...overrides };
}

function props(overrides: Partial<ViewTabsPaneProps> = {}): ViewTabsPaneProps {
  return {
    rows: [
      row({ key: 'board', label: 'Board', fixed: true, on: true }),
      row({ key: 'list', label: 'List', fixed: true, on: true }),
      row({ key: 'calendar', label: 'Calendar', fixed: true, on: true }),
      row({ key: 'timeline', label: 'Timeline', icon: 'fa-timeline', fixed: false, on: true }),
      row({ key: 'notes', label: 'Notes', icon: 'fa-note-sticky', fixed: false, on: false }),
      row({ key: 'files', label: 'Files', icon: 'fa-folder', fixed: false, on: false }),
      row({ key: 'activity', label: 'Activity', icon: 'fa-clock-rotate-left', fixed: false, on: false }),
    ],
    text: TEXT,
    icon,
    onToggle: vi.fn(),
    testID: 'viewtabs',
    ...overrides,
  };
}

describe('a FLOOR row (fixed: true)', () => {
  it('draws the "always shown" chip and no toggle control', () => {
    render(<ViewTabsPane {...props()} />);

    expect(screen.getAllByText('Always shown')).toHaveLength(3);
    expect(screen.queryByTestId('viewtabs-toggle-board')).toBeNull();
    expect(screen.queryByTestId('viewtabs-toggle-list')).toBeNull();
    expect(screen.queryByTestId('viewtabs-toggle-calendar')).toBeNull();
  });
});

describe('an optional row', () => {
  it('draws an aria-pressed toggle, not a chip', () => {
    render(<ViewTabsPane {...props()} />);

    const toggle = screen.getByTestId('viewtabs-toggle-timeline');

    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByTestId('viewtabs-fixed-timeline')).toBeNull();
  });

  it('an off row reads aria-pressed false', () => {
    render(<ViewTabsPane {...props()} />);

    expect(screen.getByTestId('viewtabs-toggle-notes').getAttribute('aria-pressed')).toBe('false');
  });

  it('pressing it calls onToggle with the row key', () => {
    const onToggle = vi.fn();

    render(<ViewTabsPane {...props({ onToggle })} />);
    fireEvent.click(screen.getByTestId('viewtabs-toggle-notes'));

    expect(onToggle).toHaveBeenCalledWith('notes');
  });

  it('every toggle shares the same accessible name and tooltip', () => {
    render(<ViewTabsPane {...props()} />);

    expect(screen.getAllByLabelText('Show or hide this tab')).toHaveLength(4);
  });
});

describe('the list', () => {
  it('carries the id the board\'s own deep link targets (checklist item 22)', () => {
    const { container } = render(<ViewTabsPane {...props()} />);

    expect(container.querySelector('#tasks-tabs-list')).toBeTruthy();
  });

  it('draws the off-hint below the list', () => {
    render(<ViewTabsPane {...props()} />);

    expect(screen.getByText('A tab that is off still opens if someone has the link.')).toBeTruthy();
  });
});

/** `getComputedStyle`/inline styles normalise a hex colour to `rgb(...)`. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');

  return `rgb(${parseInt(value.slice(0, 2), 16)}, ${parseInt(value.slice(2, 4), 16)}, ${parseInt(value.slice(4, 6), 16)})`;
}

describe('the list is a card (BLOCKING 3)', () => {
  it('reproduces .tasks-settings-list numerically, overflow included', () => {
    const { container } = render(<ViewTabsPane {...props()} />);
    const list = container.querySelector('#tasks-tabs-list') as HTMLElement;

    expect(list.style.borderTopWidth).toBe('1px');
    expect(list.style.borderTopColor).toBe(rgb(light.line));
    expect(list.style.borderTopLeftRadius).toBe('12px');
    expect(list.style.backgroundColor).toBe(rgb(light.surface));
    // ⚠️ `overflow` REACHES THE DOM AS THE TWO LONGHANDS, and jsdom does not
    // synthesise the shorthand back from them — `.style.overflow` reads empty
    // however hidden the box is.
    expect(list.style.overflowX).toBe('hidden');
    expect(list.style.overflowY).toBe('hidden');
  });

  it('rules every row but the last', () => {
    const { container } = render(<ViewTabsPane {...props()} />);
    const rows = [...container.querySelectorAll('[data-tab-key]')] as HTMLElement[];

    expect(rows[0].style.borderBottomWidth).toBe('1px');
    expect(rows.at(-1)?.style.borderBottomWidth).toBe('0px');
  });
});

describe('the fine-pointer density (N1)', () => {
  it('draws the eye button at .tasks-icon-button’s own 26px with no provider', () => {
    render(<ViewTabsPane {...props()} />);

    expect(screen.getByTestId('viewtabs-toggle-notes').style.minHeight).toBe('26px');
  });

  it('grows it to 40 on a coarse pointer', () => {
    render(
      <CoarsePointerProvider coarse>
        <ViewTabsPane {...props()} />
      </CoarsePointerProvider>
    );

    expect(screen.getByTestId('viewtabs-toggle-notes').style.minHeight).toBe('40px');
  });
});
