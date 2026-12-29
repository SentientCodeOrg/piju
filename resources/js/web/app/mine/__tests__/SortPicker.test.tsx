/**
 * `SortPicker` — the Tier B host wiring `toolbarChrome`'s sort fields and
 * `usePickerLinks.ts`'s anchor delegation into `MineSortPanel.tsx` (Tier A).
 *
 * ⚠️ `@inertiajs/react` IS MOCKED for `router.visit` only — `usePickerLinks`
 * calls it for a plain left press on any row's own anchor, matching
 * `SavedViewsPicker.test.tsx`'s own convention.
 *
 * ⚠️ `PijuT` IS LEFT UNDEFINED, ON PURPOSE. `resources/js/web/t.ts`'s `t()`
 * falls back to the bare key when it is (`typeof PijuT === 'function' ?
 * PijuT(key, params) : key`), which is exactly the environment a real
 * browser is in before the layout's locale `<script>` has run — and it is
 * also what proves `sort`/`sort_manual`/`close_panel` are the three words
 * this host actually asks the translator for, rather than baking them in as
 * literals the way the other five (see `SortPicker.tsx`'s own top docblock)
 * have to be.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const visit = vi.fn();
const enable = vi.fn();

vi.mock('../../../drag/engine', () => ({}));

vi.mock('@inertiajs/react', () => ({
  router: { visit: (...args: unknown[]) => visit(...args) },
}));

import { SortPicker, type SortPickerProps } from '../SortPicker';
import type { MineToolbarLabels, MineToolbarSortAddOption, MineToolbarSortRow } from '../props';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

/** The stage 6 fix round's labels object — full 48-field fixture, matching `Mine.test.tsx`'s own `TOOLBAR_LABELS` so the two stay comparable. Only five fields are this picker's own; the rest exist purely to satisfy the (fully-required) type. */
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
    reorderSort: 'Drag to reorder, or use the arrow keys',
    ...overrides,
  };
}

function sortRow(overrides: Partial<MineToolbarSortRow> = {}): MineToolbarSortRow {
  return {
    key: 'due',
    name: 'Deadline',
    icon: 'fas fa-calendar-day',
    dirLabel: 'Soonest first',
    dirHref: '/mine?sort=due',
    dropHref: '/mine?sort=',
    ...overrides,
  };
}

function addOption(overrides: Partial<MineToolbarSortAddOption> = {}): MineToolbarSortAddOption {
  return {
    key: 'priority',
    name: 'Priority',
    icon: 'fas fa-arrow-down-wide-short',
    href: '/mine?sort=priority',
    ...overrides,
  };
}

function baseProps(overrides: Partial<SortPickerProps> = {}): SortPickerProps {
  return {
    sortRows: [],
    sortAdd: [],
    sortsCountLabel: 'sorts_count',
    labels: baseLabels(),
    icon,
    ...overrides,
  };
}

function open(): void {
  fireEvent.click(screen.getByTestId('mine-picker-sort-trigger'));
}

afterEach(() => {
  visit.mockReset();
  enable.mockReset();
  delete (window as unknown as { TasksDrag?: unknown }).TasksDrag;
});

function installDragEngine(): void {
  (window as unknown as { TasksDrag: { enable: typeof enable } }).TasksDrag = { enable };
}

describe('the wrapper', () => {
  it('renders the picker/sort-menu classes', () => {
    const { container } = render(<SortPicker {...baseProps()} />);

    const wrapper = container.querySelector('.tasks-picker.tasks-sort-menu');

    expect(wrapper).toBeTruthy();
  });

  // Toolbar-popovers plan (dev-docs/2026-09-26-toolbar-popovers.md), decision
  // A, step 2 — `shared/mine.css`'s anchored-popovers block keys its CSS off
  // this attribute, matching `MineSortPanel.tsx`'s own trigger id.
  it('carries data-picker-anchor="tasks-sort-btn"', () => {
    const { container } = render(<SortPicker {...baseProps()} />);

    expect(container.querySelector('.tasks-picker')?.getAttribute('data-picker-anchor')).toBe('tasks-sort-btn');
  });
});

describe('pointer sort reordering', () => {
  it('registers the real mounted panel markers with web/drag/engine.ts', async () => {
    installDragEngine();
    render(
      <SortPicker
        {...baseProps({
          sortRows: [
            sortRow({ key: 'due', downHref: '/mine?sort=priority,due' }),
            sortRow({ key: 'priority', upHref: '/mine?sort=priority,due' }),
          ],
        })}
      />
    );
    open();

    await waitFor(() => expect(enable).toHaveBeenCalledTimes(1));
    const options = enable.mock.calls[0][0];

    expect(options.container.querySelector('[data-sort-rows]')).toBeTruthy();
    expect(options.itemSelector).toBe('[data-sort-row]');
    expect(options.zoneSelector).toBe('[data-sort-rows]');
    expect(options.handleSelector).toBe('[data-sort-grip]');
    expect(options.requireHandle).toBe(true);
  });

  it('restores React row order before visiting the exact destination URL', async () => {
    installDragEngine();
    render(
      <SortPicker
        {...baseProps({
          sortRows: [
            sortRow({
              key: 'due',
              dirHref: '/mine?view=list&sort=due:desc,priority&filter=open',
              downHref: '/mine?view=list&sort=priority,due&filter=open',
            }),
            sortRow({
              key: 'priority',
              dirHref: '/mine?view=list&sort=due,priority:desc&filter=open',
              upHref: '/mine?view=list&sort=priority,due&filter=open',
            }),
          ],
        })}
      />
    );
    open();
    await waitFor(() => expect(enable).toHaveBeenCalledTimes(1));

    const zone = screen.getByTestId('mine-picker-sort-rows');
    const due = screen.getByTestId('mine-picker-sort-row-due');
    const priority = screen.getByTestId('mine-picker-sort-row-priority');
    fireEvent.pointerDown(screen.getByTestId('mine-picker-sort-grip-priority'));
    zone.insertBefore(priority, due);
    const swallow = (event: Event): void => event.stopImmediatePropagation();
    document.addEventListener('click', swallow, true);
    enable.mock.calls[0][0].onDrop(priority, zone, 0);
    document.removeEventListener('click', swallow, true);

    expect(Array.from(zone.children)).toEqual([due, priority]);
    expect(visit).toHaveBeenCalledWith('/mine?view=list&sort=priority,due&filter=open', {
      preserveState: true,
      preserveScroll: true,
    });
  });

  it('restores a no-op drop without visiting', async () => {
    installDragEngine();
    render(
      <SortPicker
        {...baseProps({
          sortRows: [
            sortRow({ key: 'due', downHref: '/mine?sort=priority,due' }),
            sortRow({ key: 'priority', upHref: '/mine?sort=priority,due' }),
          ],
        })}
      />
    );
    open();
    await waitFor(() => expect(enable).toHaveBeenCalledTimes(1));

    const zone = screen.getByTestId('mine-picker-sort-rows');
    const due = screen.getByTestId('mine-picker-sort-row-due');
    fireEvent.pointerDown(screen.getByTestId('mine-picker-sort-grip-due'));
    enable.mock.calls[0][0].onDrop(due, zone, 0);

    expect(visit).not.toHaveBeenCalled();
  });

  it('keeps the grip keyboard move on the server-provided chevron href', async () => {
    installDragEngine();
    render(
      <SortPicker
        {...baseProps({
          sortRows: [
            sortRow({ key: 'due', downHref: '/mine?view=list&sort=priority,due&filter=open' }),
            sortRow({ key: 'priority', upHref: '/mine?view=list&sort=priority,due&filter=open' }),
          ],
        })}
      />
    );
    open();
    await waitFor(() => expect(enable).toHaveBeenCalledTimes(1));

    fireEvent.keyDown(screen.getByTestId('mine-picker-sort-grip-due'), { key: 'ArrowDown' });

    expect(visit).toHaveBeenCalledWith('/mine?view=list&sort=priority,due&filter=open', {
      preserveState: true,
      preserveScroll: true,
    });
  });

  it('gives every grip the translated reorder instruction as its accessible name', async () => {
    installDragEngine();
    render(
      <SortPicker
        {...baseProps({
          sortRows: [sortRow({ key: 'due' }), sortRow({ key: 'priority' })],
          labels: baseLabels({ reorderSort: 'zzz-reorder-sort' }),
        })}
      />
    );
    open();

    expect(screen.getAllByRole('button', { name: 'zzz-reorder-sort' })).toHaveLength(2);
  });
});

describe('the trigger label', () => {
  it('is the bare "sort" key with nothing sorted — t(\'sort\') with no PijuT installed', () => {
    render(<SortPicker {...baseProps({ sortRows: [] })} />);

    expect(screen.getByText('sort')).toBeTruthy();
  });

  // ⚠️ DEFECT 1(a) — FIXED. This used to route through `tChoice('sorts_count',
  // count)`, which surfaced the bare "sorts_count" key because that lang key
  // is root-scope, invisible to the browser translator. `sortsCountLabel` is
  // a string no client-side pluralisation could produce by accident — proves
  // this is the SERVER's own resolved value, verbatim, never re-derived.
  it('reads the trigger word off toolbarChrome.sortsCountLabel once something is sorted, never re-deriving the plural client-side', () => {
    render(
      <SortPicker
        {...baseProps({
          sortRows: [sortRow({ key: 'due' }), sortRow({ key: 'priority' })],
          sortsCountLabel: 'zzz-count-marker',
        })}
      />
    );

    expect(screen.getByText('zzz-count-marker')).toBeTruthy();
    expect(screen.queryByText('sorts_count')).toBeNull();
  });
});

describe('the panel head\'s own title — DEFECT 1(b)', () => {
  // sort-menu.blade.php:139 draws the head's own title as the UNCONDITIONAL
  // `__('app.sort')`, never the count-bearing label the trigger reads.
  it('is always t(\'sort\'), never sortsCountLabel', () => {
    render(
      <SortPicker
        {...baseProps({
          sortRows: [sortRow({ key: 'due' }), sortRow({ key: 'priority' })],
          sortsCountLabel: '2 sorts',
        })}
      />
    );
    open();

    expect(screen.getByText('2 sorts')).toBeTruthy(); // the trigger's own word
    expect(screen.getByText('sort')).toBeTruthy(); // the panel head's fixed title (t('sort'), no PijuT)
  });
});

describe('the labels object', () => {
  // ⚠️ MUTATION-RELEVANT: values below are strings no hardcoded literal in
  // this file could have produced by accident.
  it('reads clearSorts/addSort/removeSort/moveSortUp/moveSortDown off toolbarChrome.labels, never a bare literal', () => {
    render(
      <SortPicker
        {...baseProps({
          sortRows: [sortRow({ key: 'due', upHref: '/mine?sort=up', downHref: '/mine?sort=down' })],
          sortAdd: [addOption({ key: 'priority' })],
          sortClearHref: '/mine?sort=',
          labels: baseLabels({
            clearSorts: 'zzz-clear-sorts',
            addSort: 'zzz-add-sort',
            removeSort: 'zzz-remove-sort',
            moveSortUp: 'zzz-move-up',
            moveSortDown: 'zzz-move-down',
          }),
        })}
      />
    );
    open();

    expect(screen.getAllByText('zzz-clear-sorts').length).toBeGreaterThan(0);
    expect(screen.getByText('zzz-add-sort')).toBeTruthy();
    expect(screen.getByTestId('mine-picker-sort-drop-due').getAttribute('aria-label')).toBe('zzz-remove-sort');
    expect(screen.getByTestId('mine-picker-sort-up-due').getAttribute('aria-label')).toBe('zzz-move-up');
    expect(screen.getByTestId('mine-picker-sort-down-due').getAttribute('aria-label')).toBe('zzz-move-down');
  });
});

describe('mapping toolbarChrome into the panel, verbatim', () => {
  it('every row\'s name/icon/dirLabel/dirHref/dropHref cross unchanged', () => {
    render(
      <SortPicker
        {...baseProps({
          sortRows: [sortRow({ key: 'due', name: 'Deadline', dirHref: '/mine?sort=due', dropHref: '/mine?sort=' })],
        })}
      />
    );
    open();

    expect(screen.getByText('Deadline')).toBeTruthy();
    expect(screen.getByTestId('mine-picker-sort-dir-due').getAttribute('href')).toBe('/mine?sort=due');
    expect(screen.getByTestId('mine-picker-sort-drop-due').getAttribute('href')).toBe('/mine?sort=');
  });

  it('upHref/downHref cross through undefined when the wire omits them — no chevron invented', () => {
    render(<SortPicker {...baseProps({ sortRows: [sortRow({ key: 'due' })] })} />);
    open();

    expect(screen.queryByTestId('mine-picker-sort-up-due')).toBeNull();
    expect(screen.queryByTestId('mine-picker-sort-down-due')).toBeNull();
  });

  it('upHref/downHref cross through unchanged when the wire sends them', () => {
    render(
      <SortPicker
        {...baseProps({
          sortRows: [sortRow({ key: 'due', upHref: '/mine?sort=priority,due', downHref: '/mine?sort=due:desc' })],
        })}
      />
    );
    open();

    expect(screen.getByTestId('mine-picker-sort-up-due').getAttribute('href')).toBe('/mine?sort=priority,due');
    expect(screen.getByTestId('mine-picker-sort-down-due').getAttribute('href')).toBe('/mine?sort=due:desc');
  });

  it('sortAdd options cross through into "Add sort"', () => {
    render(<SortPicker {...baseProps({ sortAdd: [addOption({ key: 'priority', name: 'Priority' })] })} />);
    open();

    expect(screen.getByTestId('mine-picker-sort-add-priority').getAttribute('href')).toBe('/mine?sort=priority');
  });

  it('sortClearHref absent draws no clear controls; present draws both', () => {
    const { rerender } = render(<SortPicker {...baseProps({ sortRows: [sortRow()] })} />);
    open();
    expect(screen.queryByTestId('mine-picker-sort-off')).toBeNull();

    rerender(<SortPicker {...baseProps({ sortRows: [sortRow()], sortClearHref: '/mine?sort=' })} />);
    expect(screen.getByTestId('mine-picker-sort-off').getAttribute('href')).toBe('/mine?sort=');
  });
});

describe('opening a link inside the panel — the delegated visit, not a second listener', () => {
  it('a plain left click on the direction toggle is an Inertia visit with preserveState/preserveScroll', () => {
    render(<SortPicker {...baseProps({ sortRows: [sortRow({ key: 'due', dirHref: '/mine?sort=due:desc' })] })} />);
    open();

    fireEvent.click(screen.getByTestId('mine-picker-sort-dir-due'));

    expect(visit).toHaveBeenCalledWith('/mine?sort=due:desc', { preserveState: true, preserveScroll: true });
  });

  it('a plain left click on an "Add sort" option is the same kind of visit', () => {
    render(<SortPicker {...baseProps({ sortAdd: [addOption({ key: 'priority', href: '/mine?sort=priority' })] })} />);
    open();

    fireEvent.click(screen.getByTestId('mine-picker-sort-add-priority'));

    expect(visit).toHaveBeenCalledWith('/mine?sort=priority', { preserveState: true, preserveScroll: true });
  });

  it('a ctrl-click is left to the browser, not turned into a visit', () => {
    render(<SortPicker {...baseProps({ sortRows: [sortRow({ key: 'due' })] })} />);
    open();

    fireEvent.click(screen.getByTestId('mine-picker-sort-dir-due'), { ctrlKey: true });

    expect(visit).not.toHaveBeenCalled();
  });
});
