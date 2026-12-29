/**
 * The bits of the AI spend screen the server cannot decide: that the tier
 * `<select>` and the search box both build the same kind of URL the Blade
 * `<form>` used to submit, that the pager follows the URLs the server
 * computed, and that the flash prop is printed exactly once.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, as `Nonprofits.test.tsx`
 * does — `AppBarPage` portals into them and draws nothing when they are
 * absent, which would make an assertion on the chip or the select vacuously
 * pass.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import AiUsage from '../AiUsage';
import type { AiUsageRow, AiUsageStat } from '@piju/ui/components/system/AiUsageView';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { get } }));

let said: SaidFlash[];

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';

  said = captureFlashes();
  get.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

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
  usdAllTime: '$0.09',
  lastUsed: '01 Sep 2026, 10:00',
  idle: false,
};

const LABELS = {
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
};

function draw(over: Partial<React.ComponentProps<typeof AiUsage>> = {}) {
  return render(
    <AiUsage
      title="AI spend"
      url="/system/ai-usage"
      flash={null}
      dateline="What AI assist is costing, workspace by workspace — superadmins only"
      note="The figures above are the whole product."
      totals={TOTALS}
      rows={[ROW]}
      matched={1}
      pager={{
        page: 1,
        first: 1,
        last: 1,
        matched: 1,
        needed: false,
        hasPrevious: false,
        hasNext: false,
        previousUrl: null,
        nextUrl: null,
        showing: 'Showing 1–1 of 1',
      }}
      tier="all"
      tiers={[
        { value: 'all', label: 'Every plan (1)' },
        { value: 'plus', label: 'Plus (0)' },
      ]}
      search=""
      emptyMessage="No workspaces yet."
      labels={LABELS}
      {...over}
    />
  );
}

describe('the masthead', () => {
  it('draws the title and the dateline chip through the app-bar portal', () => {
    draw();

    expect(screen.getByText('AI spend')).toBeTruthy();
    expect(screen.getByText(/What AI assist is costing/)).toBeTruthy();
  });
});

describe('the tier select', () => {
  it('is drawn in the app bar actions slot with every option', () => {
    draw();

    const select = screen.getByLabelText('Plan') as HTMLSelectElement;

    expect(select).toBeTruthy();
    expect(select.value).toBe('all');
    expect(screen.getByText('Every plan (1)')).toBeTruthy();
    expect(screen.getByText('Plus (0)')).toBeTruthy();
  });

  it('re-queries the page carrying the picked plan and the typed search draft, not the last search prop', () => {
    draw();

    fireEvent.change(screen.getByLabelText('Name, address or id'), { target: { value: 'beta' } });
    fireEvent.change(screen.getByLabelText('Plan'), { target: { value: 'plus' } });

    expect(get).toHaveBeenCalledWith('/system/ai-usage?tier=plus&q=beta');
  });
});

describe('the search box', () => {
  it('re-queries the page carrying the current tier and the typed term', () => {
    draw({ tier: 'plus' });

    fireEvent.change(screen.getByLabelText('Name, address or id'), { target: { value: 'alpha' } });
    fireEvent.click(screen.getByText('Show'));

    expect(get).toHaveBeenCalledWith('/system/ai-usage?tier=plus&q=alpha');
  });

  it('still carries the tier and an empty q when the search box is empty, as the native form did', () => {
    draw();

    fireEvent.click(screen.getByText('Show'));

    expect(get).toHaveBeenCalledWith('/system/ai-usage?tier=all&q=');
  });
});

describe('the pager', () => {
  it('follows the previous and next URLs the server computed', () => {
    draw({
      pager: {
        page: 2,
        first: 51,
        last: 100,
        matched: 150,
        needed: true,
        hasPrevious: true,
        hasNext: true,
        previousUrl: '/system/ai-usage?tier=all',
        nextUrl: '/system/ai-usage?tier=all&page=3',
        showing: 'Showing 51–100 of 150',
      },
    });

    fireEvent.click(screen.getByText('Previous'));
    expect(get).toHaveBeenCalledWith('/system/ai-usage?tier=all');

    fireEvent.click(screen.getByText('Next'));
    expect(get).toHaveBeenCalledWith('/system/ai-usage?tier=all&page=3');
  });
});

describe('the flash', () => {
  it('is printed through TasksFlash.say when the controller redirected with one', () => {
    draw({ flash: { message: 'Saved.', type: 'success' } });

    expect(said).toEqual([{ message: 'Saved.', status: 'success' }]);
  });

  it('says nothing on a plain load with no flash', () => {
    draw({ flash: null });

    expect(said).toHaveLength(0);
  });
});
