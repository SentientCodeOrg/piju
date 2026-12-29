/**
 * `App/Workspace/Payments`: the container wiring for `PaymentsView`. No
 * write route exists at all — this file is Inertia and two same-app
 * navigations (`onChangePlan`/`onGoToApply`), never an `<a href>`.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { visit } = vi.hoisted(() => ({ visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({
  router: { visit },
  usePage: () => ({ props: { chrome: chromeFixtureValue.value } }),
}));

import { chromeFixture } from '../../../../chrome/__tests__/fixture';
import type { ChromeProps } from '../../../../chrome/types';
import Payments from '../Payments';

const chromeFixtureValue: { value: ChromeProps } = { value: chromeFixture() };

function baseProps() {
  return {
    title: 'Payments',
    url: '/workspace/payments',
    bodyClass: 'tasks-page',
    flash: null,
    workspaceId: 7,
    workspaceQuery: '',
    canEdit: true,
    workspaceName: 'Alpha Org',
    planLabel: 'Plus',
    rows: {
      planRowLabel: 'Plan',
      planRowValue: 'Plus',
      priceRowLabel: 'Price',
      priceRowValue: '€10/seat/month',
      seatsRowLabel: 'Seats',
      seatsRowValue: '4',
      totalRowLabel: 'Total',
      totalRowValue: '€40/month',
    },
    noneNotice: 'Nothing is charged today.',
    billingFromLine: 'Billing starts in March 2027, with 30 days notice.',
    seatMeaning: 'A seat is a person on a team.',
    changePlanHref: '/workspace?workspace=7',
    changePlanLabel: 'Change plan',
    waiver: {
      status: null,
      stateLine: null,
      renewLine: null,
      note: null,
      hint: 'A registered non-profit may apply.',
      goHref: '/workspace?workspace=7#workspace-nonprofit',
      goLabel: 'Go apply',
    },
    text: { payments: 'Payments', plan: 'Plan', waiverHeading: 'Not for profit?' },
  };
}

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page"></span></div>' + '<div id="app-bar-page-actions"></div>';
  chromeFixtureValue.value = chromeFixture();
  visit.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('draws the table and the disclaimer', () => {
  render(<Payments {...baseProps()} />);

  expect(screen.getByText('€40/month')).toBeTruthy();
  expect(screen.getByText('Nothing is charged today.')).toBeTruthy();
});

it('"Change plan" is a callback, not an <a href>', () => {
  render(<Payments {...baseProps()} />);

  const link = screen.getByTestId('workspace-payments-change-plan');

  expect(link.tagName).not.toBe('A');

  fireEvent.click(link);

  expect(visit).toHaveBeenCalledWith('/workspace?workspace=7');
});

it('"Go apply" visits the waiver goHref', () => {
  render(<Payments {...baseProps()} />);

  fireEvent.click(screen.getByText('Go apply'));

  expect(visit).toHaveBeenCalledWith('/workspace?workspace=7#workspace-nonprofit');
});
