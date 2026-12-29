/**
 * The bits of the non-profits screen the server cannot decide: which verb
 * posts what body to what URL, that a file-download link is a real
 * navigation rather than an Inertia visit, and that the flash prop is
 * printed exactly once.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, as `Trash.test.tsx`
 * does — `AppBarPage` portals into them and draws nothing when they are
 * absent, which would make an assertion on the chip vacuously pass.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { captureFlashes, type SaidFlash } from '../../../chrome/__tests__/flashes';
import Nonprofits from '../Nonprofits';
import type { NonprofitsRow } from '@piju/ui/components/system/NonprofitsView';

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { get, post } }));

let said: SaidFlash[];

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';

  said = captureFlashes();
  get.mockClear();
  post.mockClear();

  // ⚠️ `window.location` IS REDEFINED, NOT SPIED ON. jsdom's own `assign` is
  // a non-configurable property on some versions, which `vi.spyOn` cannot
  // touch ("Cannot redefine property"); replacing the whole object with a
  // configurable one sidesteps that.
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, assign: vi.fn() },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const ROW: NonprofitsRow = {
  tenantId: 41,
  workspace: 'Rete Felina APS',
  plan: 'Max',
  organisation: 'Rete Felina APS',
  country: 'IT',
  note: null,
  registry: 'RUNTS',
  number: '123456',
  hasProof: true,
  proofUrl: '/system/non-profits/41/proof',
  proofName: 'estratto.pdf',
  applicant: 'Boss',
  applicantEmail: 'boss@example.test',
  appliedAt: '01/09/2026',
  status: 'pending',
  statusLabel: 'Pending',
  until: null,
  decisionNote: null,
  canGrant: true,
  canRefuse: true,
};

const LABELS = {
  colWorkspace: 'Workspace',
  colOrganisation: 'Organisation',
  colRegistry: 'Registry and number',
  colApplicant: 'Applied by',
  colState: 'State',
  grant: 'Grant',
  refuse: 'Refuse',
  refuseNote: 'Why — the applicant reads this',
  cancel: 'Cancel',
  proofGone: 'Proof deleted after the decision',
  none: 'Nobody has applied yet.',
};

function draw(over: Partial<React.ComponentProps<typeof Nonprofits>> = {}) {
  return render(
    <Nonprofits
      title="Non-profits"
      url="/system/non-profits"
      flash={null}
      rows={[ROW]}
      pending={1}
      pendingChip="1 pending"
      hint="Every workspace that has asked to pay nothing."
      defaultMonths={24}
      labels={LABELS}
      {...over}
    />
  );
}

describe('the masthead', () => {
  it('draws the title and the pending chip through the app-bar portal', () => {
    draw();

    expect(screen.getByText('Non-profits')).toBeTruthy();
    expect(screen.getByText('1 pending')).toBeTruthy();
  });
});

describe('granting', () => {
  it('posts the tenant id and the default months, preserving scroll', () => {
    draw();

    fireEvent.click(screen.getByTestId('system-nonprofit-grant-41'));

    expect(post).toHaveBeenCalledWith(
      '/system/non-profits/41/grant',
      { months: 24 },
      { preserveScroll: true }
    );
  });
});

describe('refusing', () => {
  it('posts the typed note to the refuse endpoint', () => {
    draw();

    fireEvent.click(screen.getByTestId('system-nonprofit-refuse-toggle-41'));

    const panel = within(screen.getByTestId('system-nonprofit-refuse-panel-41'));
    fireEvent.change(panel.getByLabelText('Why — the applicant reads this'), {
      target: { value: 'The registry number does not resolve.' },
    });
    fireEvent.click(panel.getByText('Refuse'));

    expect(post).toHaveBeenCalledWith(
      '/system/non-profits/41/refuse',
      { note: 'The registry number does not resolve.' },
      { preserveScroll: true }
    );
  });

  it('never posts for an empty note', () => {
    draw();

    fireEvent.click(screen.getByTestId('system-nonprofit-refuse-toggle-41'));
    fireEvent.click(within(screen.getByTestId('system-nonprofit-refuse-panel-41')).getByText('Refuse'));

    expect(post).not.toHaveBeenCalled();
  });
});

describe('opening the proof', () => {
  it('is a full navigation, not an Inertia visit', () => {
    draw();
    fireEvent.click(screen.getByText('estratto.pdf'));

    expect(window.location.assign).toHaveBeenCalledWith('/system/non-profits/41/proof');
    expect(get).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });
});

describe('the flash', () => {
  it('is printed through TasksFlash.say when the controller redirected with one', () => {
    draw({ flash: { message: 'Waiver granted.', type: 'success' } });

    expect(said).toEqual([{ message: 'Waiver granted.', status: 'success' }]);
  });

  it('says nothing on a plain load with no flash', () => {
    draw({ flash: null });

    expect(said).toHaveLength(0);
  });
});
