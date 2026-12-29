/**
 * `people.blade.php`'s roster row: identity, chips, the seat line, the
 * role select-then-save (never auto-submit), the last-admin row drawing no
 * controls at all, suspend/remove firing unconditionally (no
 * `window.confirm` — that is the web container's job), and the role
 * dropdown raising the row's own `zIndex` while open (plan §7 R8).
 *
 * ⚠️ THE DROPDOWN'S OPEN STATE IS THE CALLER'S — `PeopleView` owns it so it
 * can raise the roster around this row at the same moment (work surfaces
 * page 14 fix batch; raising a row alone leaves the roster itself competing
 * at z 0 with everything the page draws after it). `RowHarness` below plays
 * that part. What it cannot prove is the paint order: jsdom computes no
 * stacking. See `PeopleView.test.tsx` for the wrappers, and a browser for
 * the truth.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { PeopleRow, type PeopleRowProps } from '../../../components/app/workspace/PeopleRow';

const ROLES = [
  { value: 'admin', label: 'Admin' },
  { value: 'member', label: 'Member' },
];

function props(overrides: Partial<PeopleRowProps> = {}): PeopleRowProps {
  return {
    id: 7,
    name: 'Alex Rivera',
    email: 'alex@example.com',
    role: 'member',
    roleLabel: 'Member',
    roleFieldLabel: 'Role',
    suspended: false,
    seat: true,
    seatLine: 'Holds a seat',
    lastAdmin: false,
    suspendLabel: 'Suspend',
    removeLabel: 'Remove',
    isMe: false,
    youChipLabel: 'You',
    suspendedChipLabel: 'Suspended',
    onlyAdminLabel: 'The only admin',
    canEdit: true,
    memberRoles: ROLES,
    roleSaveLabel: 'Save',
    onRoleSave: vi.fn(),
    onSuspendToggle: vi.fn(),
    onRemove: vi.fn(),
    roleOpen: false,
    onRoleOpenChange: vi.fn(),
    testID: 'row-7',
    ...overrides,
  };
}

/**
 * Plays `PeopleView`'s part: owns "is this row's role list open" and hands it
 * back down. See this file's own docblock.
 */
function RowHarness({ overrides }: { overrides: Partial<PeopleRowProps> }): React.ReactElement {
  const [open, setOpen] = useState(false);

  return <PeopleRow {...props(overrides)} roleOpen={open} onRoleOpenChange={setOpen} />;
}

function renderRow(overrides: Partial<PeopleRowProps> = {}) {
  return render(<RowHarness overrides={overrides} />);
}

describe('identity and chips', () => {
  it('draws the name, the email and the seat line', () => {
    renderRow();

    expect(screen.getByText('Alex Rivera')).toBeTruthy();
    expect(screen.getByText('alex@example.com')).toBeTruthy();
    expect(screen.getByText('Holds a seat')).toBeTruthy();
  });

  it('draws the you chip only for the reader’s own row', () => {
    const { rerender } = renderRow({ isMe: false });

    expect(screen.queryByText('You')).toBeNull();

    rerender(<RowHarness overrides={{ isMe: true }} />);

    expect(screen.getByText('You')).toBeTruthy();
  });

  it('draws the suspended chip only while suspended', () => {
    renderRow({ suspended: true });

    expect(screen.getByText('Suspended')).toBeTruthy();
  });
});

describe('the last admin', () => {
  it('draws no role control, no suspend and no remove', () => {
    renderRow({ lastAdmin: true });

    expect(screen.getByText('The only admin')).toBeTruthy();
    expect(screen.queryByText('Suspend')).toBeNull();
    expect(screen.queryByText('Remove')).toBeNull();
  });
});

describe('a viewer with canEdit false', () => {
  it('draws the role as plain text, and no actions', () => {
    renderRow({ canEdit: false });

    expect(screen.getByText('Member')).toBeTruthy();
    expect(screen.queryByText('Suspend')).toBeNull();
  });
});

describe('the role control', () => {
  it('opens the option list on press, closes it on choosing one', () => {
    renderRow();

    fireEvent.click(screen.getByLabelText('Role'));
    expect(screen.getByText('Admin')).toBeTruthy();

    fireEvent.click(screen.getByText('Admin'));
    expect(screen.queryByText('Member')).toBeNull();
  });

  it('draws no Save link until the pending choice differs from the current role', () => {
    renderRow();

    expect(screen.queryByText('Save')).toBeNull();

    fireEvent.click(screen.getByLabelText('Role'));
    fireEvent.click(screen.getByText('Admin'));

    expect(screen.getByText('Save')).toBeTruthy();
  });

  it('calls onRoleSave with the pending role only when Save is pressed', () => {
    const onRoleSave = vi.fn();

    renderRow({ onRoleSave });
    fireEvent.click(screen.getByLabelText('Role'));
    fireEvent.click(screen.getByText('Admin'));

    expect(onRoleSave).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('Save'));

    expect(onRoleSave).toHaveBeenCalledWith('admin');
    expect(onRoleSave).toHaveBeenCalledTimes(1);
  });

  // Work surfaces page 14 fix batch, finding 9 — a screen reader announced
  // every roster row's role control by its current VALUE ("Admin"), never
  // by what the control was for.
  it('names the combobox by the field caption (roleFieldLabel), not the current role value', () => {
    renderRow({ roleLabel: 'Admin', roleFieldLabel: 'Role' });

    expect(screen.getByLabelText('Role')).toBeTruthy();
    expect(screen.queryByLabelText('Admin')).toBeNull();
  });

  it('falls back to roleLabel when the caller has not wired roleFieldLabel through yet', () => {
    const withoutFieldLabel = props();
    delete (withoutFieldLabel as Partial<PeopleRowProps>).roleFieldLabel;

    render(<PeopleRow {...withoutFieldLabel} />);

    expect(screen.getByLabelText('Member')).toBeTruthy();
  });

  // Work surfaces page 14 fix batch — the open state moved out of this file
  // so `PeopleView` can raise the roster around this row at the same moment.
  it('reports the open state to the caller instead of keeping its own', () => {
    const onRoleOpenChange = vi.fn();

    render(<PeopleRow {...props({ roleOpen: false, onRoleOpenChange })} />);
    fireEvent.click(screen.getByLabelText('Role'));

    expect(onRoleOpenChange).toHaveBeenCalledWith(true);
    // Told it is closed, it stays closed — no state of its own to disagree with.
    expect(screen.queryByText('Admin')).toBeNull();
  });

  it('draws the option list because the caller says it is open', () => {
    render(<PeopleRow {...props({ roleOpen: true })} />);

    expect(screen.getByText('Admin')).toBeTruthy();
  });

  it('raises the row’s own zIndex while the option list is open', () => {
    renderRow();

    const row = screen.getByTestId('row-7');

    expect(row.style.zIndex).toBe('0');

    fireEvent.click(screen.getByLabelText('Role'));

    expect(row.style.zIndex).toBe('30');
  });

  // ⚠️ Every link between the popover and the roster, not just the row —
  // `roleCell` because the row wraps and drops the suspend/remove cell right
  // under the open list, `anchor` because the Save link is a later sibling
  // inside `roleRow`. jsdom cannot prove the paint order; this proves the
  // values reach the wrappers. The roster's own raise is `PeopleView`'s.
  it('raises the role cell and the trigger’s own wrapper with it — every link of the chain', () => {
    renderRow();

    const cell = screen.getByTestId('row-7-role-cell');
    const anchor = screen.getByTestId('row-7-role-anchor');

    expect(cell.style.zIndex).toBe('0');
    expect(anchor.style.zIndex).toBe('0');

    fireEvent.click(screen.getByLabelText('Role'));

    expect(cell.style.zIndex).toBe('30');
    expect(anchor.style.zIndex).toBe('30');
  });
});

describe('suspend and remove', () => {
  it('calls onSuspendToggle unconditionally on press', () => {
    const onSuspendToggle = vi.fn();

    renderRow({ onSuspendToggle });
    fireEvent.click(screen.getByText('Suspend'));

    expect(onSuspendToggle).toHaveBeenCalledTimes(1);
  });

  it('calls onRemove unconditionally on press — no confirm inside this component', () => {
    const onRemove = vi.fn();

    renderRow({ onRemove });
    fireEvent.click(screen.getByText('Remove'));

    expect(onRemove).toHaveBeenCalledTimes(1);
  });
});
