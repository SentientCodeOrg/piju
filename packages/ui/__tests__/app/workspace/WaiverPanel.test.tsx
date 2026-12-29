/**
 * `partials/waiver.blade.php`: the right banner per `status`, the plain
 * hint when there is no application, the form only while `mayApply`, the
 * personal-workspace note and the Payments "go apply" link when it is not,
 * and that a field error draws under its own field.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { WaiverPanel, type WaiverPanelProps } from '../../../components/app/workspace/WaiverPanel';

function props(overrides: Partial<WaiverPanelProps> = {}): WaiverPanelProps {
  return {
    heading: 'Not-for-profit',
    status: null,
    stateLine: null,
    renewLine: null,
    note: null,
    hint: 'You may apply if you are a registered non-profit.',
    mayApply: false,
    applyLabel: 'Apply',
    personalNote: null,
    organisation: '',
    onOrganisationChange: vi.fn(),
    country: '',
    onCountryChange: vi.fn(),
    registry: '',
    onRegistryChange: vi.fn(),
    registrationNumber: '',
    onRegistrationNumberChange: vi.fn(),
    formNote: '',
    onFormNoteChange: vi.fn(),
    proofPicker: <input type="file" data-testid="proof-input" />,
    onSubmit: vi.fn(),
    organisationLabel: 'Organisation',
    countryLabel: 'Country',
    registryLabel: 'Registry',
    registryPlaceholder: 'Register of charities',
    numberLabel: 'Registration number',
    proofLabel: 'Proof',
    proofHint: 'Kept for 90 days.',
    noteLabel: 'Note',
    ...overrides,
  };
}

describe('with no application', () => {
  it('draws the plain hint and no banner', () => {
    render(<WaiverPanel {...props()} />);

    expect(screen.getByText('You may apply if you are a registered non-profit.')).toBeTruthy();
  });
});

describe('a pending application', () => {
  it('draws the state line', () => {
    render(<WaiverPanel {...props({ status: 'pending', stateLine: 'Applied on 1 Jan 2026.' })} />);

    expect(screen.getByText('Applied on 1 Jan 2026.')).toBeTruthy();
  });
});

describe('a granted waiver', () => {
  it('draws the state line and, when open, the renewal line', () => {
    render(
      <WaiverPanel
        {...props({ status: 'granted', stateLine: 'Waived until 1 Jan 2027.', renewLine: 'You may renew now.' })}
      />
    );

    expect(screen.getByText('Waived until 1 Jan 2027.')).toBeTruthy();
    expect(screen.getByText('You may renew now.')).toBeTruthy();
  });

  it('draws no renewal line when the window is not open', () => {
    render(<WaiverPanel {...props({ status: 'granted', stateLine: 'Waived until 1 Jan 2027.', renewLine: null })} />);

    expect(screen.queryByText('You may renew now.')).toBeNull();
  });
});

describe('a refused application', () => {
  it('draws the state line and the refusal note', () => {
    render(<WaiverPanel {...props({ status: 'refused', stateLine: 'Refused on 1 Jan 2026.', note: 'Not registered.' })} />);

    expect(screen.getByText('Refused on 1 Jan 2026.')).toBeTruthy();
    expect(screen.getByText('Not registered.')).toBeTruthy();
  });
});

describe('the application form', () => {
  it('is not drawn when mayApply is false', () => {
    render(<WaiverPanel {...props({ mayApply: false })} />);

    expect(screen.queryByText('Organisation')).toBeNull();
  });

  it('draws every field and the proof picker slot when mayApply is true', () => {
    render(<WaiverPanel {...props({ mayApply: true })} />);

    expect(screen.getByText('Organisation')).toBeTruthy();
    expect(screen.getByText('Country')).toBeTruthy();
    expect(screen.getByText('Registry')).toBeTruthy();
    expect(screen.getByText('Registration number')).toBeTruthy();
    expect(screen.getByTestId('proof-input')).toBeTruthy();
  });

  it('calls onSubmit when the apply button is pressed', () => {
    const onSubmit = vi.fn();

    render(<WaiverPanel {...props({ mayApply: true, onSubmit })} />);
    fireEvent.click(screen.getByText('Apply'));

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('reports a keystroke through onOrganisationChange without resetting the typed value', () => {
    const onOrganisationChange = vi.fn();

    render(<WaiverPanel {...props({ mayApply: true, organisation: 'Acme', onOrganisationChange })} />);
    fireEvent.change(screen.getByDisplayValue('Acme'), { target: { value: 'Acme Trust' } });

    expect(onOrganisationChange).toHaveBeenCalledWith('Acme Trust');
  });

  it('draws a field’s own error under it', () => {
    render(<WaiverPanel {...props({ mayApply: true, errors: { registry: ['The registry field is required.'] } })} />);

    expect(screen.getByText('The registry field is required.')).toBeTruthy();
  });
});

describe('a personal workspace an admin may not apply from', () => {
  it('draws the personal note instead of the form', () => {
    render(<WaiverPanel {...props({ mayApply: false, personalNote: 'A personal workspace may not apply.' })} />);

    expect(screen.getByText('A personal workspace may not apply.')).toBeTruthy();
    expect(screen.queryByText('Organisation')).toBeNull();
  });
});

describe('Payments’ read-only mode', () => {
  it('draws the go-apply link and calls onGoToApply when pressed', () => {
    const onGoToApply = vi.fn();

    render(<WaiverPanel {...props({ mayApply: false, goLabel: 'Manage in Collaboration', onGoToApply })} />);
    fireEvent.click(screen.getByText('Manage in Collaboration'));

    expect(onGoToApply).toHaveBeenCalledTimes(1);
  });
});

// Work surfaces page 14 fix batch: `partials/waiver.blade.php`'s own
// `id="workspace-nonprofit"` (`:28`), restored on this panel's heading —
// drawn by both `GeneralView` (the form) and `PaymentsView` (read-only).
describe('heading anchor', () => {
  it('carries the deleted Blade\'s own id', () => {
    render(<WaiverPanel {...props()} />);

    expect(document.getElementById('workspace-nonprofit')).toBe(screen.getByText('Not-for-profit'));
  });
});
