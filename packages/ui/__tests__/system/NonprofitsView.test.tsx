/**
 * `NonprofitsView`, exercised the way the container actually drives it: props
 * and callbacks in, no transport, no translator.
 *
 * ⚠️ THE REFUSE PANEL IS THE DESTRUCTIVE PATH AND IS TESTED FIRST — see the
 * component's own docblock for why it is not `ConfirmPanel`. Two of these
 * cases were run red on purpose before the guard/reset they check for
 * existed: "does not call onRefuse when the note is blank" failed against a
 * version of `submitRefuse` with the `note === ''` guard removed (it called
 * `onRefuse` with an empty string), and "does not carry a draft from one
 * row's panel into another's" failed against a version of `openRefuse` that
 * did not reset `draft.current` (the second row's panel opened pre-filled
 * with the first row's text). Both went green once the guard/reset in
 * `NonprofitsView.tsx` were restored.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { NonprofitsView, type NonprofitsRow, type NonprofitsViewProps } from '../../components/system/NonprofitsView';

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

function defaultProps(): NonprofitsViewProps {
  return {
    rows: [ROW],
    hint: 'Every workspace that has asked to pay nothing.',
    labels: {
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
    },
    onGrant: vi.fn(),
    onRefuse: vi.fn(),
    onOpenProof: vi.fn(),
  };
}

function draw(over: Partial<NonprofitsViewProps> = {}) {
  return render(<NonprofitsView {...defaultProps()} {...over} />);
}

describe('the empty state', () => {
  it('draws the none message when there is nothing to list', () => {
    draw({ rows: [] });

    expect(screen.getByText('Nobody has applied yet.')).toBeTruthy();
  });
});

describe('the grant button', () => {
  it('is offered while the row is not already granted, and reaches onGrant with the tenant id', () => {
    const onGrant = vi.fn();

    draw({ onGrant });

    fireEvent.click(screen.getByTestId('system-nonprofit-grant-41'));

    expect(onGrant).toHaveBeenCalledWith(41);
  });

  it('is withheld once the waiver is already granted', () => {
    draw({ rows: [{ ...ROW, canGrant: false }] });

    expect(screen.queryByTestId('system-nonprofit-grant-41')).toBeNull();
  });
});

describe('the refuse button', () => {
  it('is withheld once the waiver is already refused or expired', () => {
    draw({ rows: [{ ...ROW, canRefuse: false }] });

    expect(screen.queryByTestId('system-nonprofit-refuse-toggle-41')).toBeNull();
  });

  it('opens the inline panel rather than calling onRefuse straight away', () => {
    const onRefuse = vi.fn();

    draw({ onRefuse });
    fireEvent.click(screen.getByTestId('system-nonprofit-refuse-toggle-41'));

    expect(onRefuse).not.toHaveBeenCalled();
    expect(screen.getByTestId('system-nonprofit-refuse-panel-41')).toBeTruthy();
    // The toggle itself is gone while its own panel is open — see the
    // component's own docblock on why there are not two "Refuse" buttons.
    expect(screen.queryByTestId('system-nonprofit-refuse-toggle-41')).toBeNull();
  });

  it('cancelling closes the panel without calling onRefuse', () => {
    const onRefuse = vi.fn();

    draw({ onRefuse });
    fireEvent.click(screen.getByTestId('system-nonprofit-refuse-toggle-41'));
    fireEvent.click(screen.getByText('Cancel'));

    expect(onRefuse).not.toHaveBeenCalled();
    expect(screen.queryByTestId('system-nonprofit-refuse-panel-41')).toBeNull();
    expect(screen.getByTestId('system-nonprofit-refuse-toggle-41')).toBeTruthy();
  });

  it('submits the typed note, trimmed, and closes the panel', () => {
    const onRefuse = vi.fn();

    draw({ onRefuse });
    fireEvent.click(screen.getByTestId('system-nonprofit-refuse-toggle-41'));

    const panel = within(screen.getByTestId('system-nonprofit-refuse-panel-41'));
    fireEvent.change(panel.getByLabelText('Why — the applicant reads this'), {
      target: { value: '  The registry number does not resolve.  ' },
    });
    fireEvent.click(panel.getByText('Refuse'));

    expect(onRefuse).toHaveBeenCalledWith(41, 'The registry number does not resolve.');
    expect(screen.queryByTestId('system-nonprofit-refuse-panel-41')).toBeNull();
  });

  /**
   * ⚠️ THE BLADE FIELD WAS `required`. Submitting with nothing typed — or
   * only whitespace — must not reach the server with an empty reason.
   */
  it('does not call onRefuse when the note is blank', () => {
    const onRefuse = vi.fn();

    draw({ onRefuse });
    fireEvent.click(screen.getByTestId('system-nonprofit-refuse-toggle-41'));

    const panel = within(screen.getByTestId('system-nonprofit-refuse-panel-41'));
    fireEvent.change(panel.getByLabelText('Why — the applicant reads this'), { target: { value: '   ' } });
    fireEvent.click(panel.getByText('Refuse'));

    expect(onRefuse).not.toHaveBeenCalled();
    // Left open, so the reader can try again rather than losing their place.
    expect(screen.getByTestId('system-nonprofit-refuse-panel-41')).toBeTruthy();
  });

  /**
   * ⚠️ THE TRAP `ConfirmPanel`'s OWN DOCBLOCK NAMES: a draft must not survive
   * into a different row's panel.
   */
  it('does not carry a draft from one row into another row', () => {
    const onRefuse = vi.fn();
    const second: NonprofitsRow = { ...ROW, tenantId: 42, workspace: 'Second Org' };

    draw({ rows: [ROW, second], onRefuse });

    fireEvent.click(screen.getByTestId('system-nonprofit-refuse-toggle-41'));
    fireEvent.change(within(screen.getByTestId('system-nonprofit-refuse-panel-41')).getByLabelText('Why — the applicant reads this'), {
      target: { value: 'A note meant for the first workspace.' },
    });
    fireEvent.click(within(screen.getByTestId('system-nonprofit-refuse-panel-41')).getByText('Cancel'));

    fireEvent.click(screen.getByTestId('system-nonprofit-refuse-toggle-42'));
    fireEvent.click(within(screen.getByTestId('system-nonprofit-refuse-panel-42')).getByText('Refuse'));

    expect(onRefuse).not.toHaveBeenCalled();
  });
});

describe('the proof link', () => {
  it('is drawn as a link naming the file, and reaches onOpenProof with the URL', () => {
    const onOpenProof = vi.fn();

    draw({ onOpenProof });
    fireEvent.click(screen.getByText('estratto.pdf'));

    expect(onOpenProof).toHaveBeenCalledWith('/system/non-profits/41/proof');
  });

  it('says the proof is gone rather than drawing a dead link', () => {
    draw({ rows: [{ ...ROW, hasProof: false }] });

    expect(screen.queryByText('estratto.pdf')).toBeNull();
    expect(screen.getByText('Proof deleted after the decision')).toBeTruthy();
  });
});

describe('the state cell', () => {
  it('shows the until sentence for a granted waiver', () => {
    draw({
      rows: [{ ...ROW, status: 'granted', statusLabel: 'Granted', until: 'until 01/09/2028' }],
    });

    expect(screen.getByText('until 01/09/2028')).toBeTruthy();
  });

  it('shows the decision note for a refused waiver', () => {
    draw({
      rows: [
        {
          ...ROW,
          status: 'refused',
          statusLabel: 'Refused',
          canGrant: true,
          canRefuse: false,
          decisionNote: 'The registry number does not resolve.',
        },
      ],
    });

    expect(screen.getByText('The registry number does not resolve.')).toBeTruthy();
  });
});
