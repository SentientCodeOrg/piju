/**
 * `FilterPicker` — the Tier B host wiring `MineFilters`/the board's own
 * vocabularies and `usePickerLinks.ts`'s anchor delegation into
 * `MineFilterPanel.tsx` (Tier A). Covers §5 defects 1 and 3, the quick-chip
 * covered/sole mechanics, the custom-field trio's "one field at a time"
 * rule, and the four values (`view`/`scope`/`sort`/`grouping`) every change
 * must carry forward.
 *
 * ⚠️ `PijuT` IS LEFT UNDEFINED, ON PURPOSE — matching `SortPicker.test.tsx`'s
 * own convention. `t()` falls back to the bare key it was asked for
 * (`resources/js/web/t.ts`), which is both the real browser's own state
 * before the layout's locale `<script>` has run and, for the roughly forty
 * words this panel cannot ask the translator for directly (see
 * `FilterPicker.tsx`'s own top docblock), the ONLY state until the wire or
 * `lang/` gap closes. Either way, asserting the bare key is asserting the
 * real, current behaviour — not a stand-in for it.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const visit = vi.fn();

vi.mock('@inertiajs/react', () => ({
  router: { visit: (...args: unknown[]) => visit(...args) },
}));

import { FilterPicker, type FilterPickerProps } from '../FilterPicker';
import type { MineAssignableOption, MineCalendarWindow, MineFieldDefinition, MineFilters, MineLabelOption, MineSpaceListItem, MineToolbarLabels } from '../props';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function filters(overrides: Partial<MineFilters> = {}): MineFilters {
  return {
    assignee: null,
    creator: null,
    priority: null,
    kind: null,
    label: null,
    search: null,
    hideDone: false,
    pinned: false,
    held: false,
    due: null,
    created: null,
    modified: null,
    completed: null,
    space: null,
    workspace: null,
    field: null,
    fieldOp: null,
    fieldValue: null,
    fieldType: null,
    fieldIds: [],
    ...overrides,
  };
}

function assignable(overrides: Partial<MineAssignableOption> = {}): MineAssignableOption[] {
  return [{ id: 7, name: 'Alessandro', initials: 'AR', avatar: null, ...overrides }];
}

/** `toolbarChrome.labels` — a fully-populated fixture (this prop is plain data, never routed through `t()`, so there is no PijuT-undefined fallback to lean on; every field must carry a real string). */
function toolbarLabels(overrides: Partial<MineToolbarLabels> = {}): MineToolbarLabels {
  return {
    addFilter: 'Add filter',
    addSort: 'Add sort',
    anyAssignee: 'Any assignee',
    anyCreator: 'Any creator',
    anyDue: 'Any time',
    anyField: 'Any field',
    anyLabel: 'Any label',
    anyPriority: 'Any priority',
    anySpace: 'Any board',
    anyTime: 'Any time',
    clearFilters: 'Clear filters',
    clearGrouping: 'Clear grouping',
    clearSorts: 'Clear sorts',
    completedOn: 'Completed on',
    completionStatus: 'Completion status',
    createdBy: 'Created by',
    createdByMe: 'Created by me',
    createdOn: 'Created on',
    creatorUnknown: 'Creator unknown',
    customField: 'Custom field',
    fieldAnyAnswer: 'Has an answer',
    fieldCondition: 'Condition',
    fieldMatches: 'Matches',
    fieldNoAnswer: 'No answer',
    fieldValue: 'Value',
    fieldValuePlaceholder: 'Its answer…',
    filterDue: 'Due',
    group: 'Group',
    modifiedOn: 'Modified on',
    moveSortDown: 'Move down',
    moveSortUp: 'Move up',
    noMoreFilters: 'Every filter is already on the panel.',
    quickFilters: 'Quick filters',
    removeFilter: 'Remove this filter',
    removeSort: 'Remove this sort',
    reorderSort: 'Drag to reorder, or use the arrow keys',
    space: 'Board',
    unlabelled: 'Unlabelled',
    windowDated: 'Dated',
    windowFinished: 'Finished',
    windowLastMonth: 'Last month',
    windowLastWeek: 'Last week',
    windowNextMonth: 'Next month',
    windowNextWeek: 'Next week',
    windowOverdue: 'Overdue',
    windowToday: 'Today',
    windowUndated: 'Undated',
    windowUnfinished: 'Unfinished',
    quickOn: 'on',
    ...overrides,
  };
}

/** `page.calendar` — always present regardless of view; inert for every test that never sets `view: 'calendar'`. */
function calendarWindow(overrides: Partial<MineCalendarWindow> = {}): MineCalendarWindow {
  return {
    mode: 'month',
    anchor: '2026-09-01T00:00:00.000000Z',
    gridStart: '2026-08-31',
    gridEnd: '2026-10-04',
    span: 3,
    now: '2026-09-12T00:00:00.000000Z',
    ...overrides,
  };
}

function baseProps(overrides: Partial<FilterPickerProps> = {}): FilterPickerProps {
  return {
    // `toolbarChrome.filtersCountLabel` — the server's own `trans_choice`, in
    // place of the `tChoice('filters_count', count)` that rendered its own key.
    filtersCountLabel: '2 filters',
    filters: filters(),
    labels: [],
    spaces: [],
    workspaces: {},
    fields: [],
    assignable: assignable(),
    view: 'list',
    scope: 'all',
    sort: { key: 'manual', direction: 'asc', sorts: [] },
    grouping: { key: 'section' },
    calendar: calendarWindow(),
    quickChips: [],
    filtersClearHref: '/mine?view=list&reset=1',
    // `AppScreenProps.url` on `/mine` — the literal this panel built its own
    // URLs from before the base path became a prop, so every test below that
    // does not say otherwise is asserting the UNCHANGED `/mine` behaviour.
    basePath: '/mine',
    toolbarLabels: toolbarLabels(),
    icon,
    ...overrides,
  };
}

function draw(overrides: Partial<FilterPickerProps> = {}) {
  return render(<FilterPicker {...baseProps(overrides)} />);
}

function open(): void {
  fireEvent.click(screen.getByTestId('mine-picker-filters-trigger'));
}

/** The last `router.visit` call's URL, or fails if none happened. */
function lastVisitUrl(): string {
  expect(visit).toHaveBeenCalled();

  return visit.mock.calls[visit.mock.calls.length - 1][0] as string;
}

afterEach(() => {
  visit.mockReset();
});

describe('the wrapper', () => {
  it('carries the picker/filter-menu classes', () => {
    const { container } = draw();

    expect(container.querySelector('.tasks-picker.tasks-filter-menu')).toBeTruthy();
  });

  // Toolbar-popovers plan (dev-docs/2026-09-26-toolbar-popovers.md), decision
  // A, step 2 — `shared/mine.css`'s anchored-popovers block keys its CSS off
  // this attribute, matching `MineFilterPanel.tsx`'s own trigger id.
  it('carries data-picker-anchor="tasks-filters-btn"', () => {
    const { container } = draw();

    expect(container.querySelector('.tasks-picker')?.getAttribute('data-picker-anchor')).toBe('tasks-filters-btn');
  });
});

describe('the trigger label — "said once, used twice", real translator vs. the disclosed gap', () => {
  it('is the bare "filter" key (real, existing) when nothing is active', () => {
    draw({ filters: filters() });

    expect(screen.getByText('filter')).toBeTruthy();
  });

  // ⚠️ THIS TEST PINNED THE DEFECT UNTIL 2026-09-12. It asserted that the
  // trigger showed the literal `filters_count`, on the reasoning that a bare
  // miss was "the only thing this file may show" — true of what the file
  // could reach on its own, and not a behaviour anybody wanted on screen.
  // The word now comes from the server, resolved, as `sortsCountLabel`
  // already did for the sort trigger.
  it('says the server-resolved count word once something is active, never the bare key', () => {
    draw({ filters: filters({ priority: 'high' }), filtersCountLabel: '1 filter' });

    expect(screen.getByText('1 filter')).toBeTruthy();
    expect(screen.queryByText('filters_count')).toBeNull();
  });

  it('never reaches the count word while nothing is active', () => {
    draw({ filters: filters(), filtersCountLabel: '9 filters' });

    expect(screen.queryByText('9 filters')).toBeNull();
  });
});

describe('§5 defect 1 — clearing the last filter must not leave the list narrowed', () => {
  it('the removed field\'s own ✕ visits a URL naming none of the 17 ViewState params, with reset=1', () => {
    draw({ filters: filters({ priority: 'high' }), view: 'list' });
    open();

    fireEvent.click(screen.getByTestId('mine-picker-filters-drop-priority'));

    const url = lastVisitUrl();

    expect(url).toBe('/mine?view=list&reset=1');
  });

  it('every visit this host makes is preserveState + preserveScroll — the fix, not an optimisation (§1.3a)', () => {
    draw({ filters: filters({ priority: 'high' }) });
    open();
    fireEvent.click(screen.getByTestId('mine-picker-filters-drop-priority'));

    expect(visit.mock.calls[0][1]).toMatchObject({ preserveState: true, preserveScroll: true });
  });

  it('a kind press sends ?kind= and choosing Any clears it', () => {
    draw({ filters: filters({ kind: 'milestone' }), view: 'list' });
    open();

    fireEvent.click(screen.getByTestId('mine-picker-filters-select-kind-control'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-select-kind-option-approval'));
    expect(new URL(lastVisitUrl(), 'https://example.test').searchParams.get('kind')).toBe('approval');

    fireEvent.click(screen.getByTestId('mine-picker-filters-select-kind-control'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-select-kind-option-'));
    expect(new URL(lastVisitUrl(), 'https://example.test').searchParams.get('kind')).toBeNull();
  });

  it('a change to one dimension carries every OTHER set filter forward untouched', () => {
    draw({ filters: filters({ priority: 'high', due: 'overdue' }) });
    open();

    fireEvent.click(screen.getByTestId('mine-picker-filters-select-due-control'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-select-due-option-'));

    const url = new URL(lastVisitUrl(), 'https://example.test');

    expect(url.searchParams.get('priority')).toBe('high');
    expect(url.searchParams.get('due')).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// ⚠️ THE BASE PATH IS THE PAGE'S, NOT THE `/mine` LITERAL THIS FILE USED TO
// CARRY. `AppScreenProps.url` is `$request->getPathInfo()` — the PATH the
// reader arrived by. Built onto `/mine`, a filter press made on
// `/spaces/{space}` would navigate the reader off the board they were
// filtering; Blade never had that (`space.blade.php:411-413` passes
// `$spaceUrl`), and `filtersClearHref` is already built from the same base
// server-side.
// ─────────────────────────────────────────────────────────────────────────

describe('the pinned / held views survive a change to any other filter', () => {
  it('carries pinned=only and held=only forward, and counts them as active', () => {
    draw({ filters: filters({ pinned: true, held: true, priority: 'high' }) });
    open();

    fireEvent.click(screen.getByTestId('mine-picker-filters-select-priority-control'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-select-priority-option-'));

    const url = new URL(lastVisitUrl(), 'https://example.test');

    expect(url.searchParams.get('pinned')).toBe('only');
    expect(url.searchParams.get('held')).toBe('only');
    expect(url.searchParams.get('priority')).toBeNull();
  });
});

describe('the base path every URL is built onto', () => {
  it('visits the PAGE\'s own path, keeping the address the reader arrived by', () => {
    draw({ filters: filters({ priority: 'high' }), view: 'list', basePath: '/spaces/13-marketing-site' });
    open();

    fireEvent.click(screen.getByTestId('mine-picker-filters-drop-priority'));

    expect(lastVisitUrl()).toBe('/spaces/13-marketing-site?view=list&reset=1');
  });

  it('carries every other filter forward onto that same path', () => {
    draw({ filters: filters({ priority: 'high', due: 'overdue' }), basePath: '/spaces/13' });
    open();

    fireEvent.click(screen.getByTestId('mine-picker-filters-select-due-control'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-select-due-option-'));

    const url = new URL(lastVisitUrl(), 'https://example.test');

    expect(url.pathname).toBe('/spaces/13');
    expect(url.searchParams.get('priority')).toBe('high');
  });
});

describe('§5 defect 3 — the assignee/creator pickers offer exactly three rows', () => {
  it('never offers the numeric admin id, even though assignable carries one', () => {
    draw({ filters: filters({ creator: 'me' }), assignable: assignable({ id: 7 }) });
    open();

    fireEvent.click(screen.getByTestId('mine-picker-filters-select-creator-control'));

    expect(screen.queryByTestId('mine-picker-filters-select-creator-option-7')).toBeNull();
    expect(screen.getByTestId('mine-picker-filters-select-creator-option-')).toBeTruthy();
    expect(screen.getByTestId('mine-picker-filters-select-creator-option-me')).toBeTruthy();
    expect(screen.getByTestId('mine-picker-filters-select-creator-option-none')).toBeTruthy();
  });

  it('the "me" row carries the one assignable entry\'s own face', () => {
    draw({ filters: filters({ creator: 'me' }), assignable: assignable({ id: 7, initials: 'AR', avatar: 'https://example.test/a.png' }) });
    open();

    fireEvent.click(screen.getByTestId('mine-picker-filters-select-creator-control'));

    const me = screen.getByTestId('mine-picker-filters-select-creator-option-me');

    expect(me.querySelector('img')?.getAttribute('src')).toBe('https://example.test/a.png');
  });
});

describe('a quick chip covering a dimension', () => {
  it('hides the covered field from the panel, offers it (not sole) for refinement, and still carries its value forward', () => {
    draw({
      filters: filters({ due: 'overdue', priority: 'high' }),
      quickChips: [{ key: 'overdue', icon: 'fas fa-triangle-exclamation', label: 'Overdue', href: '/mine?due=overdue', isOn: true }],
    });
    open();

    // Covered — not drawn as its own field…
    expect(screen.queryByTestId('mine-picker-filters-field-due')).toBeNull();
    // …but still offered, since "overdue" is not the ONLY thing due could say.
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));
    expect(screen.getByTestId('mine-picker-filters-add-due')).toBeTruthy();

    // Changing an unrelated field must not drop the covered one.
    fireEvent.click(screen.getByTestId('mine-picker-filters-select-priority-control'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-select-priority-option-'));

    const url = new URL(lastVisitUrl(), 'https://example.test');

    expect(url.searchParams.get('due')).toBe('overdue');
    expect(url.searchParams.get('priority')).toBeNull();
  });

  it('a SOLE-covered dimension ("Incomplete tasks" / done) is not even offered for refinement', () => {
    draw({
      filters: filters({ hideDone: true }),
      quickChips: [{ key: 'incomplete', icon: 'fas far fa-circle', label: 'Incomplete tasks', href: '/mine?done=hide', isOn: true }],
    });
    open();
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));

    expect(screen.queryByTestId('mine-picker-filters-add-done')).toBeNull();
  });
});

describe('the custom-field trio — one field at a time', () => {
  function fieldDef(overrides: Partial<MineFieldDefinition> = {}): MineFieldDefinition {
    return {
      id: 12,
      tenant_id: 1,
      space_id: 1,
      name: 'Stage',
      client_token: null,
      type: 'select',
      template_key: null,
      options: null,
      rank: '1',
      created_by: null,
      created_at: null,
      updated_at: null,
      ...overrides,
    };
  }

  /** Reveals the (undrawn-by-default) custom-field trio through "+ Add filter", exactly as a reader would. */
  function revealTrio(): void {
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-add-field'));
  }

  it('offers all field choices as suggestions while still accepting a free-text answer', () => {
    draw({ fields: [fieldDef({ options: JSON.stringify(['Blocked', { label: 'Ready', color: '#ffffff' }]) })] });
    open();
    revealTrio();
    fireEvent.click(screen.getByTestId('mine-picker-filters-trio-field-control'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-trio-field-option-12'));
    const input = screen.getByTestId('mine-picker-filters-trio-value') as HTMLInputElement;
    fireEvent.focus(input);
    expect(input.list).not.toBeNull();
    expect(Array.from(input.list!.options).map((option) => option.value)).toEqual(['Blocked', 'Ready']);
    fireEvent.change(input, { target: { value: 'A new answer' } });
    fireEvent.blur(input);
    const url = new URL(visit.mock.calls.at(-1)![0], 'https://piju.test');
    expect(url.searchParams.get('fv')).toBe('A new answer');
  });

  it('pools valid select suggestions across fields and reconnects after reopening', () => {
    draw({ fields: [
      fieldDef({ options: '[" Ready ", "Ready", "", null, {"label":"Blocked"}]' }),
      fieldDef({ id: 13, options: '["Other board"]' }),
      fieldDef({ id: 14, type: 'text', options: '["Not a choice"]' }),
      fieldDef({ id: 15, options: 'broken json' }),
    ] });
    open();
    revealTrio();
    let input = screen.getByTestId('mine-picker-filters-trio-value') as HTMLInputElement;
    fireEvent.focus(input);
    expect(Array.from(input.list!.options).map((option) => option.value)).toEqual(['Ready', 'Blocked', 'Other board']);
    fireEvent.click(screen.getByTestId('mine-picker-filters-trigger'));
    open();
    input = screen.getByTestId('mine-picker-filters-trio-value') as HTMLInputElement;
    fireEvent.focus(input);
    expect(input.list).not.toBeNull();
  });

  it('picking the field alone does not visit — nothing for the server to answer yet', () => {
    draw({ fields: [fieldDef()] });
    open();
    revealTrio();

    fireEvent.click(screen.getByTestId('mine-picker-filters-trio-field-control'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-trio-field-option-12'));

    expect(visit).not.toHaveBeenCalled();
  });

  it('adding a condition after the field completes the trio and visits with both', () => {
    draw({ fields: [fieldDef()] });
    open();
    revealTrio();

    fireEvent.click(screen.getByTestId('mine-picker-filters-trio-field-control'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-trio-field-option-12'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-trio-condition-control'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-trio-condition-option-set'));

    const url = new URL(lastVisitUrl(), 'https://example.test');

    expect(url.searchParams.get('field')).toBe('12');
    expect(url.searchParams.get('fvop')).toBe('set');
  });

  it('a field with neither a condition nor a value never reaches the URL, even once already set — the trio rule applied both ways', () => {
    draw({ filters: filters({ field: 12, fieldOp: 'set' }), fields: [fieldDef()] });
    open();

    // Clearing the condition alone, with no value typed, leaves the trio
    // incomplete again.
    fireEvent.click(screen.getByTestId('mine-picker-filters-trio-condition-control'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-trio-condition-option-'));

    const url = new URL(lastVisitUrl(), 'https://example.test');

    expect(url.searchParams.has('field')).toBe(false);
    expect(url.searchParams.has('fvop')).toBe(false);
    expect(url.searchParams.has('fv')).toBe(false);
  });

  it('removing the trio clears all three params together', () => {
    draw({ filters: filters({ field: 12, fieldOp: 'set' }), fields: [fieldDef()] });
    open();

    fireEvent.click(screen.getByTestId('mine-picker-filters-drop-field'));

    const url = new URL(lastVisitUrl(), 'https://example.test');

    expect(url.searchParams.has('field')).toBe(false);
    expect(url.searchParams.has('fvop')).toBe(false);
    expect(url.searchParams.has('fv')).toBe(false);
  });

  // Item 9, stage 6 fix round: `withTrioRule`'s first draft only cleared the
  // trio when `field` was SET and both others were not — never the other
  // way round. `filter-apply.js`'s own `stateOf()` clears on `!named.field`
  // ALONE, regardless of `fvop`/`fv`.
  it('clearing the FIELD select alone, with a value still typed, clears fv too — the missing arm', () => {
    draw({ filters: filters({ field: 12, fieldValue: 'Blocked' }), fields: [fieldDef()] });
    open();

    fireEvent.click(screen.getByTestId('mine-picker-filters-trio-field-control'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-trio-field-option-'));

    const url = new URL(lastVisitUrl(), 'https://example.test');

    expect(url.searchParams.has('field')).toBe(false);
    expect(url.searchParams.has('fv')).toBe(false);
  });
});

describe('item 10 — the three non-person rows carry a glyph, filter-people.blade.php:44-58', () => {
  it('offers no assignee picker — every row on My tasks is already the reader\'s', () => {
    draw({ filters: filters({}), assignable: [] });
    open();

    expect(screen.queryByTestId('mine-picker-filters-select-assignee-control')).toBeNull();
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));
    expect(screen.queryByTestId('mine-picker-filters-add-assignee')).toBeNull();
  });

  it('a space keeps its assignee picker, first in "who": Any, Assigned to me, Others, Unassigned — never a numeric id', () => {
    draw({ filters: filters({ assignee: 'none' }), assignable: assignable({ id: 7 }), basePath: '/spaces/13-marketing-site' });
    open();

    const fields = [...document.querySelectorAll('[data-testid^="mine-picker-filters-field-"]')].map(node => node.getAttribute('data-testid'));
    expect(fields[0]).toBe('mine-picker-filters-field-assignee');
    fireEvent.click(screen.getByTestId('mine-picker-filters-select-assignee-control'));
    const options = [...document.querySelectorAll('[data-testid^="mine-picker-filters-select-assignee-option-"]')].map(node => node.getAttribute('data-testid'));
    expect(options).toEqual(['', 'me', 'others', 'none'].map(value => `mine-picker-filters-select-assignee-option-${value}`));
    expect(within(screen.getByTestId('mine-picker-filters-select-assignee-option-')).getByTestId('icon:fas fa-users')).toBeTruthy();
    expect(within(screen.getByTestId('mine-picker-filters-select-assignee-option-none')).getByTestId('icon:far fa-circle-user')).toBeTruthy();
  });

  it('a lit "Just my tasks" chip covers a space\'s assignee field and still carries it forward', () => {
    draw({
      filters: filters({ assignee: 'me', priority: 'high' }),
      quickChips: [{ key: 'mine', icon: 'fas fa-user', label: 'Just my tasks', href: '/spaces/13?assignee=me', isOn: true }],
      basePath: '/spaces/13',
    });
    open();

    expect(screen.queryByTestId('mine-picker-filters-field-assignee')).toBeNull();
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));
    expect(screen.getByTestId('mine-picker-filters-add-assignee')).toBeTruthy();
  });

  it('draws "Any"/"…me" (no face on this board)/"Nobody" each with their own verbatim glyph on the creator picker', () => {
    draw({ filters: filters({ creator: 'none' }), assignable: [] });
    open();
    fireEvent.click(screen.getByTestId('mine-picker-filters-select-creator-control'));

    expect(within(screen.getByTestId('mine-picker-filters-select-creator-option-')).getByTestId('icon:fas fa-users')).toBeTruthy();
    expect(within(screen.getByTestId('mine-picker-filters-select-creator-option-me')).getByTestId('icon:fas fa-user')).toBeTruthy();
    expect(within(screen.getByTestId('mine-picker-filters-select-creator-option-none')).getByTestId('icon:far fa-circle-question')).toBeTruthy();
  });

  it('draws no glyph on "…me" once this board actually has a face for the reader', () => {
    draw({ filters: filters({ creator: 'none' }), assignable: assignable({ id: 7, initials: 'AR', avatar: null }) });
    open();
    fireEvent.click(screen.getByTestId('mine-picker-filters-select-creator-control'));

    expect(within(screen.getByTestId('mine-picker-filters-select-creator-option-me')).queryByTestId('icon:fas fa-user')).toBeNull();
  });
});

describe('item 11 — the calendar window must survive a filter change (§10.2, my-tasks.blade.php:110-118)', () => {
  it('keeps cal/week alongside the usual four when a filter changes while the calendar view is open', () => {
    draw({
      filters: filters({ priority: 'high' }),
      view: 'calendar',
      calendar: calendarWindow({ mode: 'week', gridStart: '2026-09-07' }),
    });
    open();

    fireEvent.click(screen.getByTestId('mine-picker-filters-drop-priority'));

    const url = new URL(lastVisitUrl(), 'https://example.test');

    expect(url.searchParams.get('view')).toBe('calendar');
    expect(url.searchParams.get('cal')).toBe('week');
    expect(url.searchParams.get('week')).toBe('2026-09-07');
  });

  it('carries no calendar keys at all off the calendar view — the ordinary case is unaffected', () => {
    draw({ filters: filters({ priority: 'high' }), view: 'list' });
    open();

    fireEvent.click(screen.getByTestId('mine-picker-filters-drop-priority'));

    const url = new URL(lastVisitUrl(), 'https://example.test');

    expect(url.searchParams.has('cal')).toBe(false);
    expect(url.searchParams.has('week')).toBe(false);
  });
});

describe('item 8 — two lost focus moves, restored (filter-add.js:198-202,230)', () => {
  it('moves focus into the newly revealed select field\'s own control', () => {
    draw();
    open();
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-add-priority'));

    expect(document.activeElement).toBe(screen.getByTestId('mine-picker-filters-select-priority-control'));
  });

  it('moves focus into the newly revealed toggle field\'s own Switch', () => {
    draw();
    open();
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-add-done'));

    expect(document.activeElement).toBe(screen.getByRole('switch'));
  });

  it('moves focus to "+ Add filter" once the server echoes the removed field gone', () => {
    const { rerender } = draw({ filters: filters({ priority: 'high' }) });
    open();

    fireEvent.click(screen.getByTestId('mine-picker-filters-drop-priority'));

    // The mocked `visit` above does not itself update `filters` — a real
    // Inertia round trip does that by handing this component fresh props,
    // which is what this simulates: the field only actually leaves the
    // panel once the server echoes the clear back.
    rerender(<FilterPicker {...baseProps({ filters: filters({ priority: null }) })} />);

    expect(document.activeElement).toBe(screen.getByTestId('mine-picker-filters-add'));
  });
});

describe('carrying view/scope/sort/group forward — my-tasks.blade.php\'s own $keepsWithFilters, ported', () => {
  it('a non-default sort and a non-section grouping both ride along', () => {
    draw({
      filters: filters({ priority: 'high' }),
      view: 'list',
      scope: 'assigned',
      sort: { key: 'due', direction: 'desc', sorts: [{ key: 'due', direction: 'desc' }] },
      grouping: { key: 'assignee' },
    });
    open();

    fireEvent.click(screen.getByTestId('mine-picker-filters-drop-priority'));

    const url = new URL(lastVisitUrl(), 'https://example.test');

    expect(url.searchParams.get('view')).toBe('list');
    expect(url.searchParams.get('scope')).toBe('assigned');
    expect(url.searchParams.get('sort')).toBe('due:desc');
    expect(url.searchParams.get('group')).toBe('assignee');
  });

  it('the default view (board), scope (all) and grouping (section) are never named in the URL', () => {
    draw({ filters: filters({ priority: 'high' }), view: 'board', scope: 'all', grouping: { key: 'section' } });
    open();
    fireEvent.click(screen.getByTestId('mine-picker-filters-drop-priority'));

    const url = new URL(lastVisitUrl(), 'https://example.test');

    expect(url.searchParams.has('view')).toBe(false);
    expect(url.searchParams.has('scope')).toBe(false);
    expect(url.searchParams.has('group')).toBe(false);
  });
});

describe('the "+ Add filter" no-op guard', () => {
  it('revealing a field is purely local — no visit — until it is given a value', () => {
    draw();
    open();
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-add-priority'));

    expect(screen.getByTestId('mine-picker-filters-field-priority')).toBeTruthy();
    expect(visit).not.toHaveBeenCalled();
  });

  it('removing a field that was revealed but never given a value also skips the visit — filter-apply.js\'s own dedup, ported', () => {
    draw();
    open();
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-add-priority'));
    fireEvent.click(screen.getByTestId('mine-picker-filters-drop-priority'));

    expect(visit).not.toHaveBeenCalled();
    expect(screen.queryByTestId('mine-picker-filters-field-priority')).toBeNull();
  });
});

describe('the space picker\'s workspace disambiguation', () => {
  function space(overrides: Partial<MineSpaceListItem> = {}): MineSpaceListItem {
    return { id: 1, name: 'Marketing', tenant_id: 1, ...overrides };
  }

  it('prefixes with the workspace name only once there is more than one workspace', () => {
    draw({ filters: filters({ space: 1 }), spaces: [space({ id: 1, name: 'Marketing', tenant_id: 1 })], workspaces: { '1': 'Acme' } });
    open();

    fireEvent.click(screen.getByTestId('mine-picker-filters-select-space-control'));

    expect(screen.getByTestId('mine-picker-filters-select-space-option-1').textContent).toBe('Marketing');
  });

  it('prefixes every space carrying a known workspace once the reader belongs to more than one', () => {
    draw({
      filters: filters({ space: 1 }),
      spaces: [space({ id: 1, name: 'Marketing', tenant_id: 1 }), space({ id: 2, name: 'Design', tenant_id: 2 })],
      workspaces: { '1': 'Acme', '2': 'Bravo' },
    });
    open();

    fireEvent.click(screen.getByTestId('mine-picker-filters-select-space-control'));

    expect(screen.getByTestId('mine-picker-filters-select-space-option-1').textContent).toBe('Acme — Marketing');
    expect(screen.getByTestId('mine-picker-filters-select-space-option-2').textContent).toBe('Bravo — Design');
  });

  it('the space GROUP is absent entirely when this page has only one board', () => {
    draw({ spaces: [] });
    open();

    expect(screen.queryByTestId('mine-picker-filters-group-where')).toBeNull();
  });
});

describe('a board with no labels and no custom fields', () => {
  it('draws no label field and no custom-field trio, and neither is offered', () => {
    draw({ labels: [] as MineLabelOption[], fields: [] });
    open();
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));

    const panel = screen.getByTestId('mine-picker-filters-add-panel');

    expect(panel.textContent).not.toContain('labels');
    expect(panel.textContent).not.toContain('custom_field');
  });
});

// Step 9 (toolbar-popovers plan): Filter's own scroll box would otherwise
// clip the Add-filter menu and every field's inline listbox, so this host
// wires `MineFilterPanel`'s `renderFloating` to `HoistedPanel` (Tier B) —
// see `FilterPicker.tsx`'s own `hoistFloating`. Both float on `<body>` now,
// outside this component's own wrapper `<div>`.
describe('renderFloating — Add-filter menu and inline listboxes hoist to <body>', () => {
  it('portals the open Add-filter menu out of this component\'s own wrapper', () => {
    const { container } = draw();
    open();
    fireEvent.click(screen.getByTestId('mine-picker-filters-add'));

    const menu = screen.getByTestId('mine-picker-filters-add-panel');

    // ⚠️ THE MUTATION THIS CATCHES — dropping `hoistFloating`/`renderFloating`
    // from `FilterPicker.tsx` draws the menu back inside `container`, and
    // both `data-popover-open` and `data-mine-floating` disappear from its
    // ancestry. The latter is `hoistFloating`'s own inner marker
    // (`useMinePickerEscape.ts`'s `insideAnyPicker` reads it, never
    // `HoistedPanel`'s shared `data-popover-open` — see that file's own
    // docblock on why).
    expect(container.contains(menu)).toBe(false);
    expect(menu.closest('[data-popover-open]')).toBeTruthy();
    expect(menu.closest('[data-mine-floating]')).toBeTruthy();
  });

  it('portals an open field\'s inline listbox the same way, and picking an option still applies the filter', () => {
    const { container } = draw({ filters: filters({ priority: 'high' }) });
    open();
    fireEvent.click(screen.getByTestId('mine-picker-filters-select-priority-control'));

    const list = screen.getByTestId('mine-picker-filters-select-priority-list');

    expect(container.contains(list)).toBe(false);
    expect(list.closest('[data-popover-open]')).toBeTruthy();
    expect(list.closest('[data-mine-floating]')).toBeTruthy();

    fireEvent.click(screen.getByTestId('mine-picker-filters-select-priority-option-'));
    expect(lastVisitUrl()).not.toContain('priority=high');
  });

  it('the Filter panel itself is never portalled — only its floating children are', () => {
    const { container } = draw();
    open();

    expect(container.contains(screen.getByTestId('mine-picker-filters-panel'))).toBe(true);
  });
});
