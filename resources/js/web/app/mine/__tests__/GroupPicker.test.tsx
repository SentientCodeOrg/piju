/**
 * `GroupPicker` — the Tier B host wiring `toolbarChrome.groupOptions` and
 * `usePickerLinks.ts`'s anchor delegation into `MineGroupPanel.tsx` (Tier
 * A). See `SortPicker.test.tsx`'s own top docblock for why `PijuT` is left
 * undefined throughout this file.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const visit = vi.fn();

vi.mock('@inertiajs/react', () => ({
  router: { visit: (...args: unknown[]) => visit(...args) },
}));

import { GroupPicker, type GroupPickerProps } from '../GroupPicker';
import type { MineToolbarGroupOption, MineToolbarLabels } from '../props';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

/** The stage 6 fix round's labels object — full 48-field fixture, matching `Mine.test.tsx`'s own `TOOLBAR_LABELS` so the two stay comparable. Only two fields are this picker's own; the rest exist purely to satisfy the (fully-required) type. */
function baseLabels(overrides: Partial<MineToolbarLabels> = {}): MineToolbarLabels {
  return {
    addFilter: 'Add filter',
    addSort: 'Add sort',
    anyAssignee: 'Any assignee',
    anyCreator: 'Any creator',
    anyDue: 'Any time',
    anyField: 'Any field',
    anyLabel: 'Any label',
    anyPriority: 'Any priority',
    anySpace: 'Any space',
    anyTime: 'Any time',
    clearFilters: 'Clear',
    clearGrouping: 'Back to sections',
    clearSorts: 'Clear',
    completedOn: 'Completed on',
    completionStatus: 'Completion status',
    createdBy: 'Created by',
    createdByMe: 'Created by me',
    createdOn: 'Created on',
    creatorUnknown: 'Unknown',
    customField: 'Custom field',
    fieldAnyAnswer: 'Any answer',
    fieldCondition: 'Condition',
    fieldMatches: 'Matches',
    fieldNoAnswer: 'No answer',
    fieldValue: 'Value',
    fieldValuePlaceholder: 'Value…',
    filterDue: 'Due',
    group: 'Group',
    modifiedOn: 'Modified on',
    moveSortDown: 'Move down',
    moveSortUp: 'Move up',
    noMoreFilters: 'Nothing more to add.',
    quickFilters: 'Quick filters',
    removeFilter: 'Remove filter',
    removeSort: 'Remove sort',
    reorderSort: 'Drag to reorder, or use the arrow keys',
    space: 'Space',
    unlabelled: 'No label',
    windowDated: 'Has a date',
    windowFinished: 'Finished',
    windowLastMonth: 'Last month',
    windowLastWeek: 'Last week',
    windowNextMonth: 'Next month',
    windowNextWeek: 'Next week',
    windowOverdue: 'Overdue',
    windowToday: 'Today',
    windowUndated: 'No date',
    windowUnfinished: 'Unfinished',
    quickOn: 'on',
    ...overrides,
  };
}

function groupOption(overrides: Partial<MineToolbarGroupOption> = {}): MineToolbarGroupOption {
  return {
    key: 'due',
    name: 'Deadline',
    icon: 'fas fa-calendar-day',
    href: '/mine?group=due',
    isCurrent: false,
    ...overrides,
  };
}

function baseProps(overrides: Partial<GroupPickerProps> = {}): GroupPickerProps {
  return {
    groupOptions: [],
    view: 'list',
    labels: baseLabels(),
    icon,
    ...overrides,
  };
}

function open(): void {
  fireEvent.click(screen.getByTestId('mine-picker-group-trigger'));
}

afterEach(() => {
  visit.mockReset();
});

describe('the calendar/timeline case — no groupings offered', () => {
  it('renders nothing at all when groupOptions is empty, matching my-tasks.blade.php:338\'s own @if', () => {
    const { container } = render(<GroupPicker {...baseProps({ groupOptions: [], view: 'list' })} />);

    expect(container.firstChild).toBeNull();
  });

  // ⚠️ DEFECT 2 — THE REAL BUG, MUTATION-RELEVANT. The wire never actually
  // empties `groupOptions` on calendar/timeline: `MyTasksController.php`'s
  // own `groupOptions` is computed once, unconditionally, and `MineWire`'s
  // `COMMON_KEYS`/`commonProps()` plus `MineScreen::toolbarChrome()`'s own
  // `groupRows` loop all forward it with no `view` check anywhere. A
  // component that trusted an empty array alone to gate this would draw the
  // picker on the calendar. `view` is the same test Blade's own
  // `my-tasks.blade.php:338` `@if` uses.
  it('renders nothing on the calendar even when groupOptions is NOT empty — the wire never actually empties it there', () => {
    const { container } = render(<GroupPicker {...baseProps({ groupOptions: [groupOption()], view: 'calendar' })} />);

    expect(container.firstChild).toBeNull();
  });

  it('renders nothing on the timeline either, for the same reason', () => {
    const { container } = render(<GroupPicker {...baseProps({ groupOptions: [groupOption()], view: 'timeline' })} />);

    expect(container.firstChild).toBeNull();
  });

  it('renders on board, same as list', () => {
    const { container } = render(<GroupPicker {...baseProps({ groupOptions: [groupOption()], view: 'board' })} />);

    expect(container.firstChild).not.toBeNull();
  });
});

describe('the wrapper', () => {
  it('renders the picker/group-menu classes, once options exist', () => {
    const { container } = render(<GroupPicker {...baseProps({ groupOptions: [groupOption()] })} />);

    expect(container.querySelector('.tasks-picker.tasks-group-menu')).toBeTruthy();
  });

  // Toolbar-popovers plan (dev-docs/2026-09-26-toolbar-popovers.md), decision
  // A, step 2 — `shared/mine.css`'s anchored-popovers block keys its CSS off
  // this attribute, matching `MineGroupPanel.tsx`'s own trigger id.
  it('carries data-picker-anchor="tasks-group-btn"', () => {
    const { container } = render(<GroupPicker {...baseProps({ groupOptions: [groupOption()] })} />);

    expect(container.querySelector('.tasks-picker')?.getAttribute('data-picker-anchor')).toBe('tasks-group-btn');
  });
});

describe('the trigger label and icon', () => {
  it('is labels.group while sections are in force', () => {
    render(
      <GroupPicker
        {...baseProps({
          groupOptions: [groupOption({ key: 'section', name: 'Sections', isCurrent: true, href: undefined, icon: 'fas fa-table-columns' })],
        })}
      />
    );

    expect(screen.getByText('Group')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-table-columns')).toBeTruthy();
  });

  it('is the current option\'s own already-resolved name once grouped by something else', () => {
    render(
      <GroupPicker
        {...baseProps({
          groupOptions: [
            groupOption({ key: 'section', name: 'Sections', href: undefined }),
            groupOption({ key: 'due', name: 'Deadline', isCurrent: true, href: undefined, icon: 'fas fa-calendar-day' }),
          ],
          // `groupClearHref`'s own PRESENCE is what the host reads to decide
          // `isSection` (`MineScreen.php:1099-1101`: present exactly when
          // NOT sections) — not a second look at `isCurrent`. Omitting it
          // here is what made this test's first draft pass for the wrong
          // reason (a bug this file's own report caught): the component
          // correctly fell back to the generic "Group" label, because as
          // far as it could tell sections WERE still in force.
          groupClearHref: '/mine?group=',
        })}
      />
    );

    expect(screen.getByText('Deadline')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-calendar-day')).toBeTruthy();
    // "Group" (the panel's own always-on title) is drawn once the panel is
    // open; the trigger's own word must not ALSO be the generic one here.
    expect(screen.queryByText('Group')).toBeNull();
  });

  // ⚠️ MUTATION-RELEVANT — proves `group` is read off `props.labels`, never
  // a hardcoded literal: a string no literal in this file could produce by
  // accident.
  it('reads the generic word off labels.group, not a literal', () => {
    render(
      <GroupPicker
        {...baseProps({
          groupOptions: [groupOption({ key: 'section', isCurrent: true, href: undefined })],
          labels: baseLabels({ group: 'zzz-group-marker' }),
        })}
      />
    );

    expect(screen.getByText('zzz-group-marker')).toBeTruthy();
  });
});

describe('mapping toolbarChrome into the panel, verbatim', () => {
  it('isCurrent/href/name/icon all cross unchanged', () => {
    render(
      <GroupPicker
        {...baseProps({
          groupOptions: [
            groupOption({ key: 'section', name: 'Sections', isCurrent: true, href: undefined }),
            groupOption({ key: 'due', name: 'Deadline', href: '/mine?group=due' }),
          ],
        })}
      />
    );
    open();

    const current = screen.getByTestId('mine-picker-group-option-section');
    const due = screen.getByTestId('mine-picker-group-option-due');

    expect(current.getAttribute('aria-current')).toBe('true');
    expect(current.hasAttribute('href')).toBe(false);
    expect(due.getAttribute('href')).toBe('/mine?group=due');
  });

  it('groupClearHref absent draws no clear controls; present draws both', () => {
    const { rerender } = render(<GroupPicker {...baseProps({ groupOptions: [groupOption({ isCurrent: true, href: undefined })] })} />);
    open();
    expect(screen.queryByTestId('mine-picker-group-off')).toBeNull();

    rerender(
      <GroupPicker
        {...baseProps({ groupOptions: [groupOption({ isCurrent: true, href: undefined })], groupClearHref: '/mine?group=' })}
      />
    );
    expect(screen.getByTestId('mine-picker-group-off').getAttribute('href')).toBe('/mine?group=');
  });

  // ⚠️ MUTATION-RELEVANT — proves `clearGrouping` is read off `props.labels`.
  it('reads the clear ✕/link word off labels.clearGrouping, not a literal', () => {
    render(
      <GroupPicker
        {...baseProps({
          groupOptions: [groupOption({ isCurrent: true, href: undefined })],
          groupClearHref: '/mine?group=',
          labels: baseLabels({ clearGrouping: 'zzz-clear-grouping' }),
        })}
      />
    );
    open();

    expect(screen.getAllByText('zzz-clear-grouping').length).toBeGreaterThan(0);
  });
});

describe('opening a link inside the panel — the delegated visit, not a second listener', () => {
  it('a plain left click on an option is an Inertia visit with preserveState/preserveScroll', () => {
    render(<GroupPicker {...baseProps({ groupOptions: [groupOption({ key: 'due', href: '/mine?group=due' })] })} />);
    open();

    fireEvent.click(screen.getByTestId('mine-picker-group-option-due'));

    expect(visit).toHaveBeenCalledWith('/mine?group=due', { preserveState: true, preserveScroll: true });
  });

  it('clicking the CURRENT option visits nothing — it carries no href to delegate', () => {
    render(<GroupPicker {...baseProps({ groupOptions: [groupOption({ key: 'due', isCurrent: true, href: undefined })] })} />);
    open();

    fireEvent.click(screen.getByTestId('mine-picker-group-option-due'));

    expect(visit).not.toHaveBeenCalled();
  });

  it('a ctrl-click is left to the browser, not turned into a visit', () => {
    render(<GroupPicker {...baseProps({ groupOptions: [groupOption({ key: 'due', href: '/mine?group=due' })] })} />);
    open();

    fireEvent.click(screen.getByTestId('mine-picker-group-option-due'), { ctrlKey: true });

    expect(visit).not.toHaveBeenCalled();
  });
});
