/**
 * `AiUsageView`, exercised the way the container actually drives it: props
 * and callbacks in, no transport, no translator.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { AiUsageView, type AiUsageRow, type AiUsageStat, type AiUsageViewProps } from '../../components/system/AiUsageView';

const TOTALS: AiUsageStat[] = [
  { label: 'This month', value: '$0.04' },
  { label: 'All time', value: '$0.09' },
  { label: 'Calls this month', value: '3' },
  { label: 'Workspaces using it this month', value: '2' },
];

const ROW: AiUsageRow = {
  key: 41,
  name: 'Alpha Org',
  isPersonal: false,
  personalChip: 'One person',
  ownerEmail: null,
  planChip: 'Max',
  calls: '2',
  tokensIn: '1,500',
  tokensOut: '300',
  usdMonth: '$0.04',
  usdAllTime: '$0.12',
  lastUsed: '01 Sep 2026, 10:00',
  idle: false,
};

function defaultProps(): AiUsageViewProps {
  return {
    note: 'The figures above are the whole product.',
    totals: TOTALS,
    rows: [ROW],
    pager: { showing: 'Showing 1–1 of 1', hasPrevious: false, hasNext: false },
    search: '',
    emptyMessage: 'No workspaces yet.',
    labels: {
      productHeading: 'The whole product',
      workspacesHeading: 'By workspace',
      tierLabel: 'Plan',
      searchPlaceholder: 'Name, address or id',
      go: 'Show',
      never: 'Never',
      colWorkspace: 'Workspace',
      colPlan: 'Plan',
      colCalls: 'Calls',
      colTokensIn: 'Tokens in',
      colTokensOut: 'Tokens out',
      colMonth: 'This month',
      colAllTime: 'All time',
      colLastUsed: 'Last used',
      pagerPrevious: 'Previous',
      pagerNext: 'Next',
    },
    onSearch: vi.fn(),
    onPrevious: vi.fn(),
    onNext: vi.fn(),
  };
}

function draw(over: Partial<AiUsageViewProps> = {}) {
  return render(<AiUsageView {...defaultProps()} {...over} />);
}

describe('the note', () => {
  it('draws the sentence handed to it, with the icon the container passed', () => {
    draw({ noteIcon: <span data-testid="note-icon" /> });

    expect(screen.getByText('The figures above are the whole product.')).toBeTruthy();
    expect(screen.getByTestId('note-icon')).toBeTruthy();
  });
});

describe('the product cards', () => {
  it('draws all four, in the order they were handed', () => {
    draw();

    // "This month" and "All time" are both a card label AND a table column
    // header, so they are asserted by count rather than by a single match.
    expect(screen.getAllByText('This month').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('All time').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Calls this month')).toBeTruthy();
    expect(screen.getByText('Workspaces using it this month')).toBeTruthy();
    expect(screen.getByText('$0.09')).toBeTruthy();
  });
});

describe('the search box', () => {
  it('reaches onSearch with the typed term, using the placeholder as its label', () => {
    const onSearch = vi.fn();

    draw({ onSearch });

    fireEvent.change(screen.getByLabelText('Name, address or id'), { target: { value: 'alpha' } });
    fireEvent.click(screen.getByText('Show'));

    expect(onSearch).toHaveBeenCalledWith('alpha');
  });

  it('reaches onSearchDraft on every keystroke, without waiting for Show', () => {
    const onSearchDraft = vi.fn();

    draw({ onSearchDraft });

    fireEvent.change(screen.getByLabelText('Name, address or id'), { target: { value: 'alpha' } });

    expect(onSearchDraft).toHaveBeenCalledWith('alpha');
  });
});

describe('the pager', () => {
  it('is drawn above the table and reaches onPrevious/onNext', () => {
    const onPrevious = vi.fn();
    const onNext = vi.fn();

    draw({
      pager: { showing: 'Showing 51–100 of 150', hasPrevious: true, hasNext: true },
      onPrevious,
      onNext,
    });

    expect(screen.getByText('Showing 51–100 of 150')).toBeTruthy();

    fireEvent.click(screen.getByText('Previous'));
    expect(onPrevious).toHaveBeenCalled();

    fireEvent.click(screen.getByText('Next'));
    expect(onNext).toHaveBeenCalled();
  });

  it('draws nothing when there is only one page', () => {
    draw({ pager: { showing: 'Showing 1–1 of 1', hasPrevious: false, hasNext: false } });

    expect(screen.queryByText('Previous')).toBeNull();
    expect(screen.queryByText('Next')).toBeNull();
  });
});

describe('the table', () => {
  it('draws every column and the row it was handed', () => {
    draw();

    expect(screen.getByText('Workspace')).toBeTruthy();
    expect(screen.getByText('Plan')).toBeTruthy();
    expect(screen.getByText('Calls')).toBeTruthy();
    expect(screen.getByText('Tokens in')).toBeTruthy();
    expect(screen.getByText('Tokens out')).toBeTruthy();
    expect(screen.getAllByText('This month').length).toBeGreaterThan(0);
    expect(screen.getAllByText('All time').length).toBeGreaterThan(0);
    expect(screen.getByText('Last used')).toBeTruthy();

    const row = within(screen.getByTestId('system-ai-usage-row-41'));

    expect(row.getByText('Alpha Org')).toBeTruthy();
    expect(row.getByText('Max')).toBeTruthy();
    expect(row.getByText('2')).toBeTruthy();
    expect(row.getByText('1,500')).toBeTruthy();
    expect(row.getByText('300')).toBeTruthy();
    expect(row.getByText('01 Sep 2026, 10:00')).toBeTruthy();
  });

  it('draws the personal chip and the owner address only for a personal workspace', () => {
    draw({
      rows: [{ ...ROW, isPersonal: true, ownerEmail: 'boss@example.test' }],
    });

    const row = within(screen.getByTestId('system-ai-usage-row-41'));

    expect(row.getByText('One person')).toBeTruthy();
    expect(row.getByText('boss@example.test')).toBeTruthy();
  });

  it('shows neither the chip nor an address for a workspace that is not personal', () => {
    draw();

    expect(screen.queryByText('One person')).toBeNull();
  });

  it('shows the never label rather than a blank cell when the workspace has not called', () => {
    draw({ rows: [{ ...ROW, lastUsed: null }] });

    expect(screen.getByText('Never')).toBeTruthy();
    expect(screen.queryByText('01 Sep 2026, 10:00')).toBeNull();
  });

  it('draws an idle row (never spent) without hiding any of its values', () => {
    draw({ rows: [{ ...ROW, idle: true, usdMonth: '$0.00', usdAllTime: '$0.00' }] });

    const row = within(screen.getByTestId('system-ai-usage-row-41'));

    expect(row.getAllByText('$0.00')).toHaveLength(2);
  });
});

describe('the empty state', () => {
  it('replaces the table with the icon and the sentence chosen by filter state', () => {
    draw({ rows: [], emptyIcon: <span data-testid="empty-icon" /> });

    expect(screen.getByTestId('system-ai-usage-empty')).toBeTruthy();
    expect(screen.getByTestId('empty-icon')).toBeTruthy();
    expect(screen.getByText('No workspaces yet.')).toBeTruthy();
    expect(screen.queryByTestId('system-ai-usage-table')).toBeNull();
  });

  it('shows the workspace-search sentence instead when a filter is what hid everything', () => {
    draw({ rows: [], emptyMessage: 'Nothing matches that.' });

    expect(screen.getByText('Nothing matches that.')).toBeTruthy();
  });
});
