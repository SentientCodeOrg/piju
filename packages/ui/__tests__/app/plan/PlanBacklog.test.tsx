import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { PlanBacklog, type PlanBacklogLabels, type PlanBacklogProps } from '../../../components/app/plan/PlanBacklog';
import type { PlanBacklogTask, PlanGroupKey } from '../../../components/app/plan/planRow';

// The same convention `MineBoardColumn.test.tsx` uses: a glyph becomes a
// findable, inert marker rather than a real Font Awesome `<i>`.
function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const LABELS: PlanBacklogLabels = {
  heading: 'Waiting',
  all: 'All tasks',
  filterLabel: 'Narrow what is waiting',
  filterPlaceholder: 'Task or space…',
  filterClear: 'Show everything again',
  filterNone: 'Nothing here matches.',
  groupEmpty: 'Nothing in this pile.',
  groups: {
    overdue: 'Overdue',
    today: 'Due today',
    week: 'Next 7 days',
    undated: 'No date',
  },
  rowMenu: 'More actions',
};

function emptyBacklog(): Record<PlanGroupKey, PlanBacklogTask[]> {
  return { overdue: [], today: [], week: [], undated: [] };
}

function defaultProps(overrides: Partial<PlanBacklogProps> = {}): PlanBacklogProps {
  return {
    backlog: emptyBacklog(),
    labels: LABELS,
    estimates: {},
    plannedMinutes: {},
    order: {},
    settled: {},
    openHrefs: {},
    focusHrefs: {},
    durationWords: {
      durationUnitHour: 'h',
      durationUnitMinute: 'm',
      plannedOf: ':planned of :estimate planned',
      plannedOnly: ':planned planned',
    },
    icon,
    onOpenTask: vi.fn(),
    onRowMenu: vi.fn(),
    testID: 'plan-backlog',
    ...overrides,
  };
}

describe('PlanBacklog', () => {
  it('draws five icon tabs and the selected view with its unfiltered count', () => {
    const backlog = {
      overdue: [{ id: 1, title: 'Overdue task', spaceId: 1 }],
      today: [
        { id: 2, title: 'Today task A', spaceId: 1 },
        { id: 3, title: 'Today task B', spaceId: 1 },
      ],
      week: [],
      undated: [{ id: 4, title: 'Someday task', spaceId: 1 }],
    };

    render(<PlanBacklog {...defaultProps({ backlog })} />);

    expect(screen.getByText('Waiting')).toBeTruthy();
    expect(screen.queryByTestId('plan-backlog-hint')).toBeNull();
    expect(screen.getByRole('tab', { name: 'All tasks' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Overdue' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Due today' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Next 7 days' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'No date' })).toBeTruthy();

    for (const [key, label, count] of [['all', 'All tasks', 4], ['overdue', 'Overdue', 1], ['today', 'Due today', 2], ['week', 'Next 7 days', 0], ['undated', 'No date', 1]] as const) {
      fireEvent.click(screen.getByTestId(`plan-backlog-tabs-${key}`));
      expect(screen.getByRole('heading', { name: `${label} · ${count}` })).toBeTruthy();
    }
  });

  it('opens on the first non-empty pile, in overdue/today/week/undated order, and shows that pile’s task', () => {
    const backlog = {
      ...emptyBacklog(),
      week: [{ id: 5, title: 'Later this week', spaceId: 1 }],
      undated: [{ id: 6, title: 'No date task', spaceId: 1 }],
    };

    render(<PlanBacklog {...defaultProps({ backlog })} />);

    expect(screen.getByTestId('plan-backlog-tabs-week').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('Later this week')).toBeTruthy();
    expect(screen.queryByText('No date task')).toBeNull();
  });

  it('draws a task in each of the four piles, one at a time, as its own tab is selected', () => {
    const backlog: Record<PlanGroupKey, PlanBacklogTask[]> = {
      overdue: [{ id: 1, title: 'Overdue task', spaceId: 1 }],
      today: [{ id: 2, title: 'Today task', spaceId: 1 }],
      week: [{ id: 3, title: 'Week task', spaceId: 1 }],
      undated: [{ id: 4, title: 'Undated task', spaceId: 1 }],
    };

    render(<PlanBacklog {...defaultProps({ backlog })} />);

    const titles: Record<PlanGroupKey, string> = {
      overdue: 'Overdue task',
      today: 'Today task',
      week: 'Week task',
      undated: 'Undated task',
    };

    (['overdue', 'today', 'week', 'undated'] as PlanGroupKey[]).forEach((key) => {
      fireEvent.click(screen.getByTestId(`plan-backlog-tabs-${key}`));

      expect(screen.getByText(titles[key])).toBeTruthy();

      // The other three piles' tasks are not merely hidden — they are not
      // mounted while their own tab is not the active one.
      (['overdue', 'today', 'week', 'undated'] as PlanGroupKey[])
        .filter((other) => other !== key)
        .forEach((other) => expect(screen.queryByText(titles[other])).toBeNull());
    });
  });

  it('shows all four piles together in All and searches across them', () => {
    const backlog = {
      overdue: [{ id: 1, title: 'Late report', spaceId: 1 }],
      today: [{ id: 2, title: 'Today report', spaceId: 1 }],
      week: [{ id: 3, title: 'Next week', spaceId: 1 }],
      undated: [{ id: 4, title: 'Someday report', spaceId: 1 }],
    };
    render(<PlanBacklog {...defaultProps({ backlog })} />);
    fireEvent.click(screen.getByTestId('plan-backlog-tabs-all'));
    expect(screen.getByRole('heading', { name: 'All tasks · 4' })).toBeTruthy();
    for (const row of Object.values(backlog).flat()) expect(screen.getByText(row.title)).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Narrow what is waiting' }), { target: { value: 'report' } });
    expect(screen.getByText('Late report')).toBeTruthy();
    expect(screen.getByText('Today report')).toBeTruthy();
    expect(screen.getByText('Someday report')).toBeTruthy();
    expect(screen.queryByText('Next week')).toBeNull();
  });

  it('draws the pile-empty sentence for a pile the server sent with nothing in it', () => {
    const backlog = { ...emptyBacklog(), today: [{ id: 1, title: 'Only today task', spaceId: 1 }] };

    render(<PlanBacklog {...defaultProps({ backlog })} />);
    fireEvent.click(screen.getByTestId('plan-backlog-tabs-week'));

    expect(screen.getByText('Nothing in this pile.')).toBeTruthy();
    expect(screen.queryByText('Nothing here matches.')).toBeNull();
  });

  it('never draws a task absent from every pile — no built-in fallback list', () => {
    const backlog = {
      ...emptyBacklog(),
      overdue: [{ id: 1, title: 'The only real task', spaceId: 1 }],
    };

    render(<PlanBacklog {...defaultProps({ backlog })} />);

    expect(screen.getByText('The only real task')).toBeTruthy();
    // A title never present in `backlog` at all must never appear, on any
    // pile — this component draws only what it is handed.
    expect(screen.queryByText('A task nobody sent')).toBeNull();
    expect(screen.queryByTestId('plan-backlog-row-999-title')).toBeNull();
  });

  it('draws a row with no context as a bare title, and a row with one as title plus space badge', () => {
    const backlog = {
      ...emptyBacklog(),
      overdue: [
        { id: 1, title: 'No board context', spaceId: 1 },
        { id: 2, title: 'Has board context', spaceId: 1, context: 'Personal task' },
      ],
    };

    render(<PlanBacklog {...defaultProps({ backlog })} />);

    expect(screen.getByText('No board context')).toBeTruthy();
    expect(screen.getByText('Has board context')).toBeTruthy();
    expect(screen.getByText('Personal task')).toBeTruthy();
  });

  it('decodes a row with no priority key as medium rather than dropping or misreading it — drawn without error, title intact', () => {
    // `TaskWireRow::toArray()` omits `priority` on the ordinary, medium
    // case; `plan.blade.php`'s own backlog row draws no priority glyph of
    // any kind (grepped, confirmed absent from both the markup and
    // `.tasks-plan-row*` in app.css — see `PlanBacklogRow.tsx`'s own top
    // docblock), so the DECODE is proven directly against `normalizePlanRow`
    // in `planRow.test.ts`; what this assertion adds is that a row shaped
    // exactly like the wire's ordinary case — no `priority` key at all —
    // still draws correctly end to end, rather than being silently dropped
    // by a component that expected the key to be present.
    const backlog = { ...emptyBacklog(), overdue: [{ id: 1, title: 'Ordinary priority task', spaceId: 1 }] };

    render(<PlanBacklog {...defaultProps({ backlog })} />);

    expect(screen.getByText('Ordinary priority task')).toBeTruthy();
  });

  it('calls onOpenTask with the row id when its title is pressed', () => {
    const onOpenTask = vi.fn();
    const backlog = { ...emptyBacklog(), overdue: [{ id: 77, title: 'Press me', spaceId: 1 }] };

    render(<PlanBacklog {...defaultProps({ backlog, onOpenTask })} />);
    fireEvent.click(screen.getByTestId('plan-backlog-row-77-title'));

    expect(onOpenTask).toHaveBeenCalledTimes(1);
    expect(onOpenTask).toHaveBeenCalledWith(77);
  });

  it('calls onRowMenu with the row id when its ⋯ is pressed, and never opens the task', () => {
    const onOpenTask = vi.fn();
    const onRowMenu = vi.fn();
    const backlog = { ...emptyBacklog(), overdue: [{ id: 88, title: 'Menu me', spaceId: 1 }] };

    render(<PlanBacklog {...defaultProps({ backlog, onOpenTask, onRowMenu })} />);
    fireEvent.click(screen.getByTestId('plan-backlog-row-88-menu'));

    expect(onRowMenu).toHaveBeenCalledTimes(1);
    expect(onRowMenu).toHaveBeenCalledWith(88);
    expect(onOpenTask).not.toHaveBeenCalled();
  });

  it('narrows the open pile by title as the filter is typed, and clears back to the full pile', () => {
    const backlog = {
      ...emptyBacklog(),
      overdue: [
        { id: 1, title: 'Write the funder report', spaceId: 1 },
        { id: 2, title: 'Call the accountant', spaceId: 1 },
      ],
    };

    render(<PlanBacklog {...defaultProps({ backlog })} />);

    const filterBox = screen.getByPlaceholderText('Task or space…');
    fireEvent.change(filterBox, { target: { value: 'funder' } });

    expect(screen.getByText('Write the funder report')).toBeTruthy();
    expect(screen.queryByText('Call the accountant')).toBeNull();
    // The selected count stays the pile's full size after search narrows its rows.
    expect(screen.getByRole('heading', { name: 'Overdue · 2' })).toBeTruthy();

    fireEvent.click(screen.getByTestId('plan-backlog-filter-clear'));

    expect(screen.getByText('Write the funder report')).toBeTruthy();
    expect(screen.getByText('Call the accountant')).toBeTruthy();
  });

  it('matches a space/context label as well as the title, the same two fields the server folds into data-plan-find', () => {
    const backlog = {
      ...emptyBacklog(),
      overdue: [
        { id: 1, title: 'Draft the newsletter', spaceId: 1, context: 'Marketing' },
        { id: 2, title: 'File the receipts', spaceId: 1, context: 'Finance' },
      ],
    };

    render(<PlanBacklog {...defaultProps({ backlog })} />);
    fireEvent.change(screen.getByPlaceholderText('Task or space…'), { target: { value: 'marketing' } });

    expect(screen.getByText('Draft the newsletter')).toBeTruthy();
    expect(screen.queryByText('File the receipts')).toBeNull();
  });

  it('draws the no-results sentence when a filter matches nothing in the open, non-empty pile', () => {
    const backlog = { ...emptyBacklog(), overdue: [{ id: 1, title: 'Write the funder report', spaceId: 1 }] };

    render(<PlanBacklog {...defaultProps({ backlog })} />);
    fireEvent.change(screen.getByPlaceholderText('Task or space…'), { target: { value: 'nonexistent query' } });

    expect(screen.getByText('Nothing here matches.')).toBeTruthy();
    expect(screen.queryByText('Write the funder report')).toBeNull();
    // Distinct from the pile-level empty sentence.
    expect(screen.queryByText('Nothing in this pile.')).toBeNull();
  });

  // ⚠️ THE TWO URLS ARE LOOKED UP PER ROW AND DRAWN NOWHERE — `planOpenHrefs`/
  // `planFocusHrefs`, keyed by task id like every other map above, spent as
  // the `data-plan-open`/`data-plan-focus` markers `web/menu/row.ts`'s own
  // `planStateOf()` gates the backlog ⋯'s top two rows on. A row the page
  // sent no URL for gets `null` and stamps nothing, which is how a row loses
  // exactly the menu row it cannot answer for.
  describe('the two server-built URLs, keyed by task id', () => {
    it('reaches each row by its own id, and leaves a row the page sent nothing for unmarked', () => {
      const backlog = {
        ...emptyBacklog(),
        overdue: [
          { id: 1, title: 'Addressed', spaceId: 1 },
          { id: 2, title: 'Unaddressed', spaceId: 1 },
        ],
      };

      render(
        <PlanBacklog
          {...defaultProps({
            backlog,
            openHrefs: { 1: '/tasks/items/1/open' },
            focusHrefs: { 1: '/focus?task=1' },
          })}
        />
      );

      const first = screen.getByTestId('plan-backlog-row-1');
      const second = screen.getByTestId('plan-backlog-row-2');

      expect(first.getAttribute('data-plan-open')).toBe('/tasks/items/1/open');
      expect(first.getAttribute('data-plan-focus')).toBe('/focus?task=1');
      expect(second.getAttribute('data-plan-task')).toBe('2');
      expect(second.hasAttribute('data-plan-open')).toBe(false);
      expect(second.hasAttribute('data-plan-focus')).toBe(false);
    });
  });

  // Fix batch C — finding C4: `planEstimates`/`plannedMinutes`/`planOrder`/
  // `planSettled` are on the wire (`PlannerController::show()`) and nothing
  // read them before this batch.
  describe('estimate, sliver, "planned of" sentence and the settle sort (C4)', () => {
    it('draws the hourglass estimate and the sliver only where there is an estimate, keyed by task id', () => {
      const backlog = {
        ...emptyBacklog(),
        overdue: [
          { id: 1, title: 'Estimated task', spaceId: 1 },
          { id: 2, title: 'Unestimated task', spaceId: 1 },
        ],
      };

      render(<PlanBacklog {...defaultProps({ backlog, estimates: { 1: 90 } })} />);

      expect(screen.getByTestId('plan-backlog-row-1-estimate').textContent).toContain('1h 30m');
      expect(screen.getByTestId('plan-backlog-row-1-sliver')).toBeTruthy();
      expect(screen.queryByTestId('plan-backlog-row-2-estimate')).toBeNull();
      expect(screen.queryByTestId('plan-backlog-row-2-sliver')).toBeNull();
    });

    it('fills the sliver to the planned share of the estimate, capped at 100%', () => {
      const backlog = { ...emptyBacklog(), overdue: [{ id: 1, title: 'Half planned', spaceId: 1 }] };

      render(<PlanBacklog {...defaultProps({ backlog, estimates: { 1: 60 }, plannedMinutes: { 1: 90 } })} />);

      const fill = screen.getByTestId('plan-backlog-row-1-sliver-fill') as HTMLElement;

      expect(fill.style.width).toBe('100%');
    });

    it('composes "planned X of Y" with an estimate, "X planned" with none, and nothing when neither', () => {
      const backlog = {
        ...emptyBacklog(),
        overdue: [
          { id: 1, title: 'Estimated, half planned', spaceId: 1 },
          { id: 2, title: 'No estimate, something planned', spaceId: 1 },
          { id: 3, title: 'Nothing at all', spaceId: 1 },
        ],
      };

      render(
        <PlanBacklog
          {...defaultProps({
            backlog,
            estimates: { 1: 90 },
            plannedMinutes: { 1: 30, 2: 45 },
          })}
        />
      );

      expect(screen.getByTestId('plan-backlog-row-1-said').textContent).toBe('30m of 1h 30m planned');
      expect(screen.getByTestId('plan-backlog-row-2-said').textContent).toBe('45m planned');
      expect(screen.getByTestId('plan-backlog-row-3-said').textContent).toBe('');
    });

    it('sinks settled rows to the foot of the pile, unsettled rows keeping their own order', () => {
      const backlog = {
        ...emptyBacklog(),
        overdue: [
          { id: 1, title: 'First, settled', spaceId: 1 },
          { id: 2, title: 'Second, unsettled', spaceId: 1 },
          { id: 3, title: 'Third, unsettled', spaceId: 1 },
        ],
      };

      render(
        <PlanBacklog
          {...defaultProps({
            backlog,
            order: { 1: 0, 2: 1, 3: 2 },
            settled: { 1: true },
          })}
        />
      );

      const group = screen.getByTestId('plan-backlog-group');
      const titles = Array.from(group.querySelectorAll('[data-testid$="-title"]')).map((el) => el.textContent);

      expect(titles).toEqual(['Second, unsettled', 'Third, unsettled', 'First, settled']);
    });

    it('restores a row to its own planOrder position among the unsettled, never merely to the top', () => {
      const backlog = {
        ...emptyBacklog(),
        overdue: [
          { id: 1, title: 'Position 0', spaceId: 1 },
          { id: 2, title: 'Position 1, settled', spaceId: 1 },
          { id: 3, title: 'Position 2', spaceId: 1 },
        ],
      };

      render(
        <PlanBacklog
          {...defaultProps({
            backlog,
            order: { 1: 0, 2: 1, 3: 2 },
            settled: { 2: true },
          })}
        />
      );

      const group = screen.getByTestId('plan-backlog-group');
      const titles = Array.from(group.querySelectorAll('[data-testid$="-title"]')).map((el) => el.textContent);

      expect(titles).toEqual(['Position 0', 'Position 2', 'Position 1, settled']);
    });
  });

  /**
   * The reader's report the two rules below answer: on `/plan` the left-hand
   * column held still while the page scrolled, but it was the WHOLE column
   * standing where it stood rather than a capped box under the head — and a
   * pile longer than the cap simply overflowed it, drawing rows over the
   * clock. `.tasks-plan-backlog` (the container's `<aside>`) has always
   * carried the cap; what was missing on the React page was anything inside
   * it that could shrink or scroll, because `.tasks-plan-piles`'s own
   * `flex: 1 1 auto; min-height: 0; overflow-y: auto` is keyed on a class
   * and Tier A's primitives expose none.
   */
  describe('the column shrinks and the piles scroll', () => {
    it('lets its root shrink, so the container\'s `max-height` on the column can bite', () => {
      render(<PlanBacklog {...defaultProps()} />);

      // ⚠️ AN `@piju/ui` `View` IS `flexShrink: 0` — react-native-web's own
      // base style, React Native's default — so this is a declaration and
      // not a restatement of a default. Without it the root stands at its
      // full content height inside a capped column and the cap does nothing.
      expect(getComputedStyle(screen.getByTestId('plan-backlog')).flexShrink).toBe('1');
    });

    it('draws the piles as a scroller that grows and shrinks from its own content height', () => {
      const piles = screen.queryByTestId('plan-backlog-piles');

      expect(piles).toBeNull();

      render(<PlanBacklog {...defaultProps()} />);

      const box = screen.getByTestId('plan-backlog-piles');
      const style = getComputedStyle(box);

      // react-native-web writes `overflow-x`/`overflow-y` and never the
      // shorthand, and jsdom does not synthesise one back — the same note
      // `MineColumnHead.test.tsx` carries.
      expect(style.overflowY).toBe('auto');
      expect(style.flexGrow).toBe('1');
      expect(style.flexShrink).toBe('1');
      // ⚠️ `auto`, NEVER `0`. The container sizes the column from its content
      // (`align-items: start`, `max-height` rather than `height`), so a zero
      // basis here would leave the piles contributing nothing to that content
      // and collapse the column to its heading on a quiet day.
      expect(style.flexBasis).toBe('auto');
    });

    it('keeps the rows in the scroller\'s content box, which is what scrolls', () => {
      const backlog = {
        ...emptyBacklog(),
        overdue: [{ id: 1, title: 'Overdue and waiting', spaceId: 1 }],
      };

      render(<PlanBacklog {...defaultProps({ backlog })} />);

      const box = screen.getByTestId('plan-backlog-piles');
      const group = screen.getByTestId('plan-backlog-group');

      expect(box.contains(group)).toBe(true);
      expect(group.parentElement).not.toBe(box);
      expect(screen.getByText('Overdue and waiting')).not.toBeNull();
    });
  });

  describe('a touch host (onPressRow)', () => {
    const backlog = { ...emptyBacklog(), overdue: [{ id: 91, title: 'Book me', spaceId: 1 }] };

    it('presses a row to onPressRow, draws no ⋯, and never opens the task', () => {
      const onPressRow = vi.fn();
      const onOpenTask = vi.fn();

      render(<PlanBacklog {...defaultProps({ backlog, onPressRow, onOpenTask })} />);
      fireEvent.click(screen.getByTestId('plan-backlog-row-91-title'));

      expect(onPressRow).toHaveBeenCalledWith(91);
      expect(onOpenTask).not.toHaveBeenCalled();
      expect(screen.queryByTestId('plan-backlog-row-91-menu')).toBeNull();
    });

    it('draws the heading only when it is non-empty', () => {
      const { rerender } = render(<PlanBacklog {...defaultProps({ backlog })} />);

      expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);

      rerender(<PlanBacklog {...defaultProps({ backlog, labels: { ...LABELS, heading: '' } })} />);

      expect(screen.queryAllByRole('heading', { level: 2 })).toHaveLength(0);
    });
  });
});
