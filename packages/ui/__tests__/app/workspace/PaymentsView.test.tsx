/**
 * `payments.blade.php`: the disclaimer that nothing is charged, the
 * plan/price/seats/total table, the "change plan" link as a callback (never
 * an href), and the not-for-profit waiver forwarded to `WaiverPanel` with
 * `mayApply` always false and the read-only "go apply" link wired through
 * `onGoToApply`.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { PaymentsView, type PaymentsViewProps } from '../../../components/app/workspace/PaymentsView';

function props(overrides: Partial<PaymentsViewProps> = {}): PaymentsViewProps {
  return {
    rows: {
      planRowLabel: 'Plan row',
      planRowValue: 'Team',
      priceRowLabel: 'Price row',
      priceRowValue: 'Free',
      seatsRowLabel: 'Seats row',
      seatsRowValue: '4',
      totalRowLabel: 'Total row',
      totalRowValue: 'Nothing, until January 2027',
    },
    noneNotice: 'Nothing is being charged.',
    billingFromLine: 'Billing begins in January 2027, with 30 days notice.',
    seatMeaning: 'A seat is a person on at least one team.',
    changePlanLabel: 'Change plan',
    onChangePlan: vi.fn(),
    waiver: {
      status: null,
      stateLine: null,
      renewLine: null,
      note: null,
      hint: 'You may apply if you are a registered non-profit.',
    },
    text: {
      payments: 'Payments',
      plan: 'Plan',
      waiverHeading: 'Not-for-profit',
    },
    ...overrides,
  };
}

describe('the disclaimer', () => {
  it('draws both lines of the "nothing is charged" notice', () => {
    render(<PaymentsView {...props()} />);

    expect(screen.getByText('Nothing is being charged.')).toBeTruthy();
    expect(screen.getByText('Billing begins in January 2027, with 30 days notice.')).toBeTruthy();
  });
});

describe('the plan table', () => {
  it('draws every row’s label and finished value', () => {
    render(<PaymentsView {...props()} />);

    expect(screen.getByText('Plan row')).toBeTruthy();
    expect(screen.getByText('Team')).toBeTruthy();
    expect(screen.getByText('Price row')).toBeTruthy();
    expect(screen.getByText('Free')).toBeTruthy();
    expect(screen.getByText('Seats row')).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();
    expect(screen.getByText('Total row')).toBeTruthy();
    expect(screen.getByText('Nothing, until January 2027')).toBeTruthy();
  });

  it('draws the seat-meaning hint', () => {
    render(<PaymentsView {...props()} />);

    expect(screen.getByText('A seat is a person on at least one team.')).toBeTruthy();
  });
});

describe('changing plan', () => {
  it('calls onChangePlan when the link is pressed — never an href', () => {
    const onChangePlan = vi.fn();

    render(<PaymentsView {...props({ onChangePlan })} />);
    fireEvent.click(screen.getByTestId('workspace-payments-change-plan'));

    expect(onChangePlan).toHaveBeenCalledTimes(1);
  });
});

describe('the waiver, forwarded to WaiverPanel', () => {
  it('draws the plain hint when there is no application, and no form (mayApply is always false)', () => {
    render(<PaymentsView {...props()} />);

    expect(screen.getByText('You may apply if you are a registered non-profit.')).toBeTruthy();
    expect(screen.queryByText('Organisation')).toBeNull();
  });

  it('draws the granted state line and the renewal line when the waiver forwards one', () => {
    render(
      <PaymentsView
        {...props({
          waiver: {
            status: 'granted',
            stateLine: 'Waived until 1 Jan 2027.',
            renewLine: 'You may renew now.',
            note: null,
            hint: 'unused',
          },
        })}
      />
    );

    expect(screen.getByText('Waived until 1 Jan 2027.')).toBeTruthy();
    expect(screen.getByText('You may renew now.')).toBeTruthy();
  });

  it('draws the refusal note under the refused state line', () => {
    render(
      <PaymentsView
        {...props({
          waiver: {
            status: 'refused',
            stateLine: 'Refused on 1 Jan 2026.',
            renewLine: null,
            note: 'Not registered.',
            hint: 'unused',
          },
        })}
      />
    );

    expect(screen.getByText('Refused on 1 Jan 2026.')).toBeTruthy();
    expect(screen.getByText('Not registered.')).toBeTruthy();
  });

  it('draws no "go apply" link when the container sent none (not canEdit)', () => {
    render(<PaymentsView {...props({ waiver: { status: null, stateLine: null, renewLine: null, note: null, hint: 'Apply if eligible.' } })} />);

    expect(screen.queryByText('Manage in Collaboration')).toBeNull();
  });

  it('draws the "go apply" link and calls onGoToApply when the container sent one (canEdit)', () => {
    const onGoToApply = vi.fn();

    render(
      <PaymentsView
        {...props({
          waiver: {
            status: null,
            stateLine: null,
            renewLine: null,
            note: null,
            hint: 'unused',
            goLabel: 'Manage in Collaboration',
            onGoToApply,
          },
        })}
      />
    );

    fireEvent.click(screen.getByText('Manage in Collaboration'));

    expect(onGoToApply).toHaveBeenCalledTimes(1);
  });

  it('passes the waiver heading through to WaiverPanel', () => {
    render(<PaymentsView {...props({ text: { payments: 'Payments', plan: 'Plan', waiverHeading: 'Not-for-profit status' } })} />);

    expect(screen.getByText('Not-for-profit status')).toBeTruthy();
  });
});

// Work surfaces page 14 fix batch: `payments.blade.php`'s own
// `id="workspace-payments-plan"` (`:37`), restored on this screen's own
// heading. `WaiverPanel`'s nested `workspace-nonprofit` is that component's
// own test's subject, not this one's.
describe('heading anchor', () => {
  it('carries the deleted Blade\'s own id', () => {
    render(<PaymentsView {...props()} />);

    expect(document.getElementById('workspace-payments-plan')).toBe(screen.getByText('Plan'));
  });
});
