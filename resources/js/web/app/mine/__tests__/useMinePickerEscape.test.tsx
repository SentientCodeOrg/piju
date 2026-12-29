/**
 * `useMinePickerEscape` — the coordinator's document-level Escape half.
 * stage6-build-plan.md §1.3 row 5 / §6 Batch 1's own gate: (b) a click on
 * the page closes nothing — this hook binds no click listener at all;
 * (c) Escape inside a text-shaped control is left to the control; (d)
 * Escape elsewhere closes whatever is open and returns focus to its
 * trigger. `MinePickerGroup.test.tsx` proves the coordinator's own
 * open/close rules generically; this file proves the browser-facing half
 * that only a Tier B file may hold.
 *
 * ⚠️ `event.defaultPrevented` — STAGE 6 FIX ROUND, TESTED AGAINST A REAL
 * `MineInlinePicker`, NOT A STAND-IN. `StandInPicker` below draws a plain
 * `<button>` row that never calls `preventDefault()` on its own Escape, so
 * every test above it was blind to the defect: a REAL `MineInlinePicker`'s
 * own Escape branch (`MineInlinePicker.tsx`) closes its open listbox and
 * calls `preventDefault()` but never `stopPropagation()` (Tier A may not
 * reach for that DOM method), so the keydown still bubbles to this hook's
 * `document` listener once the inline picker has already answered it.
 * Before the fix, that bubbled Escape ALSO ran `closeAll()` — closing the
 * whole outer filter panel and yanking focus to ITS trigger, for a press
 * the inline picker already owned. `'a real MineInlinePicker…'` below is
 * the one test suite that can see this at all.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const visit = vi.fn();
const pageUrl = { value: '/mine' };

// ⚠️ COVERS EVERY REAL COMPONENT THIS FILE MOUNTS BELOW — `Toolbar`'s own
// `Link` (the lens note, unused while `lensNote` is null but still imported
// statically), `usePickerLinks.ts`'s `router.visit`, and `ConfirmDialogHost`'s
// `usePage` (it reads only `url`, `ConfirmDialogHost.test.tsx`'s own
// precedent). `chrome/confirmStore` itself is NOT mocked in the describe
// block below that needs a real confirm — see that block's own comment.
vi.mock('@inertiajs/react', () => ({
  Link: ({ href, className, children, ...rest }: { href: string; className?: string; children: React.ReactNode }) => (
    <a href={href} className={className} data-inertia {...rest}>
      {children}
    </a>
  ),
  router: { visit: (...args: unknown[]) => visit(...args) },
  usePage: () => ({ url: pageUrl.value }),
}));

import {
  MinePickerGroupProvider,
  useMinePickerGroup,
  type MinePickerId,
} from '@piju/ui/components/app/mine/MinePickerGroup';
import { MineInlinePicker, type MineOption } from '../../../../ui/app/mine/MineInlinePicker';
import { ConfirmDialogHost } from '../../../chrome/ConfirmDialogHost';
import { forgetPendingConfirm } from '../../../chrome/confirmStore';
import { HoistedPanel } from '../../task/HoistedPanel';
import { GroupPicker, type GroupPickerProps } from '../GroupPicker';
import { SavedViewsPicker, type SavedViewsPickerProps } from '../SavedViewsPicker';
import { Toolbar } from '../Toolbar';
import type { MineSavedView, MineSavedViewChrome, MineToolbarGroupOption, MineToolbarLabels } from '../props';
import { useMinePickerEscape } from '../useMinePickerEscape';

/**
 * A minimal stand-in picker: a real trigger button (registered with the
 * group, exactly as `MineBoardDetails.tsx`/`ViewSwitch.tsx` do) and a real
 * panel carrying `data-picker-panel`, which is the only thing
 * `useMinePickerEscape` reads off the DOM to decide whose trigger to
 * refocus.
 */
function StandInPicker({ id }: { id: MinePickerId }): React.ReactElement {
  const group = useMinePickerGroup();

  return (
    <div>
      <button
        data-testid={`${id}-trigger`}
        ref={(node) => group?.register(id, node)}
        onClick={() => group?.toggle(id)}
      >
        trigger
      </button>

      {group?.isOpen(id) === true && (
        <div data-picker-panel={id} data-testid={`${id}-panel`}>
          <input data-testid={`${id}-search`} type="search" />
          <textarea data-testid={`${id}-textarea`} />
          <button data-testid={`${id}-row`}>a row</button>
        </div>
      )}
    </div>
  );
}

function Harness({ id }: { id: MinePickerId }): React.ReactElement {
  useMinePickerEscape();

  return <StandInPicker id={id} />;
}

function draw(id: MinePickerId = 'tasks-filters-btn') {
  return render(
    <MinePickerGroupProvider>
      <Harness id={id} />
    </MinePickerGroupProvider>
  );
}

function inlineIcon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const PRIORITY_OPTIONS: MineOption[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

/**
 * The real shape `StandInPicker` cannot stand in for: an open filter panel
 * (`data-picker-panel`, exactly as `StandInPicker` draws) wrapping a REAL
 * `MineInlinePicker` row, the same nesting `FilterPicker.tsx` builds for its
 * priority/assignee/section dimensions. See this file's own top docblock.
 */
function RealFilterPanel({ id }: { id: MinePickerId }): React.ReactElement {
  const group = useMinePickerGroup();
  const [value, setValue] = useState('low');

  return (
    <div>
      <button
        data-testid={`${id}-trigger`}
        ref={(node) => group?.register(id, node)}
        onClick={() => group?.toggle(id)}
      >
        trigger
      </button>

      {group?.isOpen(id) === true && (
        <div data-picker-panel={id} data-testid={`${id}-panel`}>
          <MineInlinePicker
            icon={inlineIcon}
            value={value}
            options={PRIORITY_OPTIONS}
            accessibilityLabel="Priority"
            onChange={setValue}
            testID="inline"
          />
        </div>
      )}
    </div>
  );
}

function RealHarness({ id }: { id: MinePickerId }): React.ReactElement {
  useMinePickerEscape();

  return <RealFilterPanel id={id} />;
}

function drawReal(id: MinePickerId = 'tasks-filters-btn') {
  return render(
    <MinePickerGroupProvider>
      <RealHarness id={id} />
    </MinePickerGroupProvider>
  );
}

describe('gate (b) — no click or mousedown listener at all', () => {
  it('a click on document.body leaves an open panel open', () => {
    draw();

    fireEvent.click(screen.getByTestId('tasks-filters-btn-trigger'));
    expect(screen.getByTestId('tasks-filters-btn-panel')).toBeTruthy();

    fireEvent.click(document.body);
    fireEvent.mouseDown(document.body);

    expect(screen.getByTestId('tasks-filters-btn-panel')).toBeTruthy();
  });
});

describe('gate (c) — Escape while typing is left to the control', () => {
  it('Escape inside an <input type="search"> closes nothing', () => {
    draw();
    fireEvent.click(screen.getByTestId('tasks-filters-btn-trigger'));

    const search = screen.getByTestId('tasks-filters-btn-search');

    search.focus();
    fireEvent.keyDown(search, { key: 'Escape' });

    expect(screen.getByTestId('tasks-filters-btn-panel')).toBeTruthy();
  });

  it('Escape inside a <textarea> closes nothing', () => {
    draw();
    fireEvent.click(screen.getByTestId('tasks-filters-btn-trigger'));

    const textarea = screen.getByTestId('tasks-filters-btn-textarea');

    textarea.focus();
    fireEvent.keyDown(textarea, { key: 'Escape' });

    expect(screen.getByTestId('tasks-filters-btn-panel')).toBeTruthy();
  });
});

describe('gate (d) — Escape outside a typing control closes and refocuses', () => {
  it('closes the open panel and returns focus to its own trigger', () => {
    draw();

    const trigger = screen.getByTestId('tasks-filters-btn-trigger');

    fireEvent.click(trigger);

    const row = screen.getByTestId('tasks-filters-btn-row');

    row.focus();
    fireEvent.keyDown(row, { key: 'Escape' });

    expect(screen.queryByTestId('tasks-filters-btn-panel')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('closes an open panel even when focus never entered it, without throwing or moving focus anywhere odd', () => {
    draw();

    const trigger = screen.getByTestId('tasks-filters-btn-trigger');

    fireEvent.click(trigger);
    // The click itself already focused the trigger in jsdom, which is
    // OUTSIDE `[data-picker-panel]` — the same situation as pressing Escape
    // right after opening, before tabbing into the panel at all.
    fireEvent.keyDown(trigger, { key: 'Escape' });

    expect(screen.queryByTestId('tasks-filters-btn-panel')).toBeNull();
  });

  it('does nothing when nothing is open', () => {
    draw();

    expect(() => fireEvent.keyDown(document.body, { key: 'Escape' })).not.toThrow();
    expect(screen.queryByTestId('tasks-filters-btn-panel')).toBeNull();
  });

  it('a different key does not close the panel', () => {
    draw();
    fireEvent.click(screen.getByTestId('tasks-filters-btn-trigger'));

    fireEvent.keyDown(screen.getByTestId('tasks-filters-btn-row'), { key: 'Enter' });

    expect(screen.getByTestId('tasks-filters-btn-panel')).toBeTruthy();
  });
});

describe('the typing guard reads an absent type as text', () => {
  it('a bare <input> with no type attribute counts as text — Escape closes nothing', () => {
    draw();
    fireEvent.click(screen.getByTestId('tasks-filters-btn-trigger'));

    const bareInput = document.createElement('input');

    screen.getByTestId('tasks-filters-btn-panel').appendChild(bareInput);
    bareInput.focus();
    fireEvent.keyDown(bareInput, { key: 'Escape' });

    expect(screen.getByTestId('tasks-filters-btn-panel')).toBeTruthy();
  });

  it('a checkbox input is NOT typing — Escape closes the panel', () => {
    draw();
    fireEvent.click(screen.getByTestId('tasks-filters-btn-trigger'));

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';

    screen.getByTestId('tasks-filters-btn-panel').appendChild(checkbox);
    checkbox.focus();
    fireEvent.keyDown(checkbox, { key: 'Escape' });

    expect(screen.queryByTestId('tasks-filters-btn-panel')).toBeNull();
  });
});

describe('outside a provider', () => {
  it('attaches no listener and never throws', () => {
    function Lone(): React.ReactElement {
      useMinePickerEscape();

      return <div data-testid="lone" />;
    }

    expect(() => render(<Lone />)).not.toThrow();
    expect(() => fireEvent.keyDown(document.body, { key: 'Escape' })).not.toThrow();
  });
});

describe('a real MineInlinePicker inside an open panel — the stand-in above cannot reproduce this', () => {
  it('Escape closes only the inline picker\'s own listbox, leaving the outer filter panel open', () => {
    drawReal();

    fireEvent.click(screen.getByTestId('tasks-filters-btn-trigger'));
    expect(screen.getByTestId('tasks-filters-btn-panel')).toBeTruthy();

    fireEvent.click(screen.getByTestId('inline-control'));
    expect(screen.getByTestId('inline-list')).toBeTruthy();

    fireEvent.keyDown(screen.getByTestId('inline-control'), { key: 'Escape' });

    // The inline picker's own listbox closed...
    expect(screen.queryByTestId('inline-list')).toBeNull();
    // ...but the surrounding filter panel is UNTOUCHED. Before the
    // `event.defaultPrevented` guard, the bubbled Escape also ran
    // `closeAll()` here, and this assertion is what would have failed.
    expect(screen.getByTestId('tasks-filters-btn-panel')).toBeTruthy();
  });

  it('does not refocus the outer trigger either — nothing here was this hook\'s to close', () => {
    drawReal();

    fireEvent.click(screen.getByTestId('tasks-filters-btn-trigger'));
    fireEvent.click(screen.getByTestId('inline-control'));

    const control = screen.getByTestId('inline-control');

    control.focus();
    fireEvent.keyDown(control, { key: 'Escape' });

    // Focus stays exactly where the inline picker itself puts it — its own
    // trigger — never yanked to the outer panel's trigger the way gate (d)
    // moves it for a press this hook DOES own.
    expect(document.activeElement).toBe(control);
  });

  it('a SECOND Escape — now that the inline picker is already closed — closes the outer panel normally', () => {
    drawReal();

    fireEvent.click(screen.getByTestId('tasks-filters-btn-trigger'));
    fireEvent.click(screen.getByTestId('inline-control'));
    fireEvent.keyDown(screen.getByTestId('inline-control'), { key: 'Escape' });
    expect(screen.getByTestId('tasks-filters-btn-panel')).toBeTruthy();

    // The inline picker is closed now, so ITS OWN Escape branch does
    // nothing and calls no `preventDefault()` — this hook is free to act,
    // exactly as gate (d) already proves for the plain stand-in above.
    fireEvent.keyDown(screen.getByTestId('inline-control'), { key: 'Escape' });
    expect(screen.queryByTestId('tasks-filters-btn-panel')).toBeNull();
  });
});

// ── `useMinePickerOutsidePress` — 2026-09-26 toolbar-popovers plan, decision
// B. `Toolbar.tsx` wires it up beside `useMinePickerEscape`, so a real
// `Toolbar` around real pickers is what proves the wiring, not a stand-in —
// `Toolbar.test.tsx` already covers Escape's wiring the same way. ─────────

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

/** Copied verbatim from `GroupPicker.test.tsx` — the fully-required 48-field fixture. */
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

function groupProps(overrides: Partial<GroupPickerProps> = {}): GroupPickerProps {
  return {
    groupOptions: [{ key: 'due', name: 'Deadline', icon: 'fas fa-calendar-day', href: '/mine?group=due', isCurrent: false }],
    view: 'list',
    labels: baseLabels(),
    icon,
    ...overrides,
  };
}

/** Copied from `SavedViewsPicker.test.tsx`'s own `chrome()` fixture. */
function savedChrome(overrides: Partial<MineSavedViewChrome> = {}): MineSavedViewChrome {
  return {
    presets: [{ key: 'overdue', icon: 'fas fa-triangle-exclamation', name: 'Overdue', state: 'due=overdue', href: '/mine?due=overdue', isOn: false }],
    rows: [{ id: 1, href: '/mine?assignee=me', unavailable: false }],
    nameMax: 120,
    kinds: {
      board: { icon: 'fas fa-table-columns', label: 'Board' },
      list: { icon: 'fas fa-list', label: 'List' },
      calendar: { icon: 'fas fa-calendar-days', label: 'Calendar' },
      timeline: { icon: 'fas fa-chart-gantt', label: 'Timeline' },
    },
    title: 'Saved views',
    saveThis: 'Save this as',
    nameHint: 'Name this view',
    how: 'Change a filter, then save it.',
    stockHow: 'This already matches a stock view.',
    rename: 'Rename',
    update: 'Update',
    delete: 'Delete',
    setDefault: 'Make default',
    unsetDefault: 'Unset default',
    unavailable: 'That screen is off for this board',
    save: 'Save',
    failed: 'Could not save',
    deleteTitle: 'Delete ":name"?',
    deleteBody: 'This cannot be undone.',
    deleteConfirm: 'Delete',
    overwriteTitle: 'Overwrite ":name"?',
    overwriteBody: 'This replaces what the view held.',
    overwriteConfirm: 'Overwrite',
    ...overrides,
  } as MineSavedViewChrome;
}

function savedView(overrides: Partial<MineSavedView> = {}): MineSavedView {
  return {
    id: 1,
    tenant_id: 1,
    space_id: 1,
    user_id: 1,
    created_by: 1,
    visibility: 'private',
    name: 'My week',
    view: 'list',
    scope: 'all',
    state: 'assignee=me',
    is_default: false,
    mode: null,
    created_at: null,
    updated_at: null,
    ...overrides,
  };
}

function savedProps(overrides: Partial<SavedViewsPickerProps> = {}): SavedViewsPickerProps {
  return {
    view: 'list',
    scope: 'all',
    savedViews: [savedView()],
    savedViewCurrent: null,
    savedViewState: 'assignee=me',
    calendarMode: null,
    chrome: savedChrome(),
    icon,
    ...overrides,
  };
}

function tabs(): { label: string; items: { key: string; glyph: string; label: string; href: string; current: boolean; inertia: boolean }[] } {
  return {
    label: 'View',
    items: [{ key: 'list', glyph: 'fas fa-list', label: 'List', href: '/mine', current: true, inertia: true }],
  };
}

/** A real pointer press: `pointerdown` then `click`, the order a real one arrives in. */
function press(el: Element): void {
  fireEvent.pointerDown(el);
  fireEvent.click(el);
}

function renderRealToolbar() {
  return render(
    <MinePickerGroupProvider>
      <Toolbar
        tabs={tabs()}
        lensNote={null}
        pickers={
          <>
            <SavedViewsPicker {...savedProps()} />
            <GroupPicker {...groupProps()} />
          </>
        }
      />
      <ConfirmDialogHost />
    </MinePickerGroupProvider>
  );
}

beforeEach(() => {
  document.body.innerHTML = '';
  forgetPendingConfirm();
  pageUrl.value = '/mine';
});

afterEach(() => {
  visit.mockReset();
  forgetPendingConfirm();
});

describe('useMinePickerOutsidePress — wired into the real Toolbar', () => {
  it('a pointerdown on document.body closes the open panel', () => {
    renderRealToolbar();

    press(screen.getByTestId('mine-picker-group-trigger'));
    expect(screen.getByTestId('mine-picker-group-panel')).toBeTruthy();

    fireEvent.pointerDown(document.body);

    expect(screen.queryByTestId('mine-picker-group-panel')).toBeNull();
  });

  it('a press inside the panel leaves it open', () => {
    renderRealToolbar();

    press(screen.getByTestId('mine-picker-group-trigger'));
    press(screen.getByTestId('mine-picker-group-panel'));

    expect(screen.getByTestId('mine-picker-group-panel')).toBeTruthy();
  });

  it("a press on the open panel's own trigger closes it once, and does not reopen it", () => {
    renderRealToolbar();

    const trigger = screen.getByTestId('mine-picker-group-trigger');

    press(trigger);
    expect(screen.getByTestId('mine-picker-group-panel')).toBeTruthy();

    press(trigger);
    expect(screen.queryByTestId('mine-picker-group-panel')).toBeNull();
  });

  it('a press on another trigger switches panels', () => {
    renderRealToolbar();

    press(screen.getByTestId('mine-picker-group-trigger'));
    expect(screen.getByTestId('mine-picker-group-panel')).toBeTruthy();

    press(screen.getByTestId('mine-picker-saved-trigger'));

    expect(screen.queryByTestId('mine-picker-group-panel')).toBeNull();
    expect(screen.getByTestId('mine-picker-saved-panel')).toBeTruthy();
  });

  it('after an outside close, document.activeElement is not the trigger', () => {
    renderRealToolbar();

    const trigger = screen.getByTestId('mine-picker-group-trigger');

    press(trigger);
    fireEvent.pointerDown(document.body);

    expect(document.activeElement).not.toBe(trigger);
  });

  it('Escape still closes the panel and returns focus to its trigger', () => {
    renderRealToolbar();

    const trigger = screen.getByTestId('mine-picker-group-trigger');

    press(trigger);
    fireEvent.keyDown(screen.getByTestId('mine-picker-group-panel'), { key: 'Escape' });

    expect(screen.queryByTestId('mine-picker-group-panel')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  describe('a confirm pending through the real confirmThen and a mounted ConfirmDialogHost', () => {
    it('pressing Cancel leaves the Saved panel open', async () => {
      renderRealToolbar();

      press(screen.getByTestId('mine-picker-saved-trigger'));
      expect(screen.getByTestId('mine-picker-saved-panel')).toBeTruthy();

      press(screen.getByTestId('mine-picker-saved-delete-1'));

      const cancel = await screen.findByTestId('piju-confirm-cancel');

      press(cancel);

      expect(screen.queryByTestId('piju-confirm-dialog')).toBeNull();
      expect(screen.getByTestId('mine-picker-saved-panel')).toBeTruthy();
    });

    it('pressing the backdrop leaves the Saved panel open', async () => {
      renderRealToolbar();

      press(screen.getByTestId('mine-picker-saved-trigger'));
      press(screen.getByTestId('mine-picker-saved-delete-1'));

      const backdrop = await screen.findByTestId('piju-confirm-backdrop');

      fireEvent.pointerDown(backdrop);
      fireEvent.mouseDown(backdrop, { target: backdrop, currentTarget: backdrop });

      expect(screen.queryByTestId('piju-confirm-dialog')).toBeNull();
      expect(screen.getByTestId('mine-picker-saved-panel')).toBeTruthy();
    });
  });

  describe('tasks-search-box is exempt', () => {
    function SearchBoxStandIn(): React.ReactElement {
      const group = useMinePickerGroup();

      return (
        <button data-testid="search-box-open-btn" onClick={() => group?.open('tasks-search-box')}>
          open search
        </button>
      );
    }

    function OpenIdProbe(): React.ReactElement {
      const group = useMinePickerGroup();

      return <div data-testid="open-id-probe">{group?.openId ?? 'none'}</div>;
    }

    it('with the search box open, an outside press does nothing new', () => {
      render(
        <MinePickerGroupProvider>
          <Toolbar tabs={tabs()} lensNote={null} pickers={<GroupPicker {...groupProps()} />} />
          <SearchBoxStandIn />
          <OpenIdProbe />
        </MinePickerGroupProvider>
      );

      fireEvent.click(screen.getByTestId('search-box-open-btn'));
      expect(screen.getByTestId('open-id-probe').textContent).toBe('tasks-search-box');

      fireEvent.pointerDown(document.body);

      expect(screen.getByTestId('open-id-probe').textContent).toBe('tasks-search-box');
    });
  });

  // Step 9 (toolbar-popovers plan): Filter's Add-filter menu and every field's
  // inline listbox now draw through `HoistedPanel` (`FilterPicker.tsx`'s
  // `renderFloating`), a portal to `<body>` — outside `.tasks-picker`
  // entirely. Without this exemption a press inside one would read as an
  // OUTSIDE press and close the whole Filter panel before its own `onPress`
  // (a listbox option, the Add-filter menu's own row) ever fired.
  //
  // ⚠️ THE MARKER IS `[data-mine-floating]`, NOT `HoistedPanel`'s OWN
  // `[data-popover-open]` — review round. `HoistedPanel` is shared with the
  // task panel's own popovers, so a bare `[data-popover-open]` check here
  // exempted every open task-panel popover from this hook too, not only
  // Filter's hoist. `FilterPicker.tsx`'s `hoistFloating` wraps its node in an
  // inner `data-mine-floating` div — reproduced here rather than reading
  // `HoistedPanel`'s own marker, matching what the real caller renders.
  describe('a hoisted floating panel counts as inside, not outside (step 9)', () => {
    it('a press inside a HoistedPanel-wrapped node marked data-mine-floating does not close the open picker', () => {
      renderRealToolbar();
      press(screen.getByTestId('mine-picker-group-trigger'));
      expect(screen.getByTestId('mine-picker-group-panel')).toBeTruthy();

      const { getByTestId } = render(
        <HoistedPanel>
          <div data-mine-floating>
            <button data-testid="hoisted-btn">Pick</button>
          </div>
        </HoistedPanel>
      );

      // ⚠️ THE MUTATION THIS CATCHES — dropping the `[data-mine-floating]` arm
      // from `insideAnyPicker` in `useMinePickerEscape.ts` closes the panel
      // here, since the hoisted button is not a descendant of any
      // `.tasks-picker`.
      press(getByTestId('hoisted-btn'));

      expect(screen.getByTestId('mine-picker-group-panel')).toBeTruthy();
    });

    it('a HoistedPanel with no data-mine-floating marker (a task-panel popover, not Filter\'s) does not count as inside', () => {
      renderRealToolbar();
      press(screen.getByTestId('mine-picker-group-trigger'));
      expect(screen.getByTestId('mine-picker-group-panel')).toBeTruthy();

      const { getByTestId } = render(
        <HoistedPanel>
          <button data-testid="unmarked-hoisted-btn">Pick</button>
        </HoistedPanel>
      );

      press(getByTestId('unmarked-hoisted-btn'));

      expect(screen.queryByTestId('mine-picker-group-panel')).toBeNull();
    });

    it('a press outside both the panel and any hoisted node still closes it', () => {
      renderRealToolbar();
      press(screen.getByTestId('mine-picker-group-trigger'));
      expect(screen.getByTestId('mine-picker-group-panel')).toBeTruthy();

      press(document.body);

      expect(screen.queryByTestId('mine-picker-group-panel')).toBeNull();
    });
  });
});
