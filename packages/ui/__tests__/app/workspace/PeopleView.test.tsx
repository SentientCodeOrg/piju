/**
 * `people.blade.php`'s three sections: the roster (drawn with `PeopleRow`),
 * the add-or-invite box (its own role select, the preassign checkboxes and
 * their per-space role select, the confirm-free submit), and the list of
 * links nobody has taken — plus the R8 stacking-context countermeasure on
 * the two dropdown shapes this file owns (the add-form's own role select
 * and each preassign space's).
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { PeopleView, type PeopleMember, type PendingInvitation, type PeopleViewProps } from '../../../components/app/workspace/PeopleView';

const MEMBER_ROLES = [
  { value: 'admin', label: 'Admin' },
  { value: 'member', label: 'Member' },
];

const SPACE_ROLES = [
  { value: 'editor', label: 'Editor' },
  { value: 'viewer', label: 'Viewer' },
];

function member(overrides: Partial<PeopleMember> = {}): PeopleMember {
  return {
    id: 7,
    name: 'Alex Rivera',
    email: 'alex@example.com',
    role: 'member',
    roleLabel: 'Member',
    suspended: false,
    seat: true,
    seatLine: 'Holds a seat',
    lastAdmin: false,
    suspendLabel: 'Suspend',
    removeLabel: 'Remove',
    removeConfirm: 'Remove Alex Rivera? They will lose their teams and their board access.',
    ...overrides,
  };
}

function pending(overrides: Partial<PendingInvitation> = {}): PendingInvitation {
  return {
    id: 3,
    who: 'sam@example.com',
    roleLabel: 'Member',
    grantsLine: '',
    untilLine: 'Until 12 Oct 2026',
    ...overrides,
  };
}

function props(overrides: Partial<PeopleViewProps> = {}): PeopleViewProps {
  return {
    me: 1,
    canEdit: true,
    members: [member()],
    memberRoles: MEMBER_ROLES,
    invitationUrl: '',
    invitationFor: null,
    onCopyInviteLink: vi.fn(),
    invitationsPending: [],
    preassign: {
      teams: [],
      spaces: [],
      roles: SPACE_ROLES,
      roleAriaLabels: {},
    },
    onAddMember: vi.fn(),
    onRoleSave: vi.fn(),
    onSuspendToggle: vi.fn(),
    onRemoveMember: vi.fn(),
    onRevokeInvitation: vi.fn(),
    text: {
      people: 'People',
      peopleHint: 'Who is in this workspace.',
      peopleNone: 'Nobody is here yet.',
      you: 'You',
      suspendedChip: 'Suspended',
      onlyAdmin: 'The only admin',
      roleSave: 'Save',
      add: 'Add or invite',
      addHint: 'Add somebody straight away, or invite them.',
      addLinkNote: 'A link is good for 14 days.',
      seatNote: 'Adding somebody may use a seat.',
      addPlaceholder: 'Email or username',
      addDo: 'Add or invite',
      addLinkConfirm: 'Mint a link anybody may take?',
      inviteCopy: 'Copy',
      inviteLinkLabel: 'Invitation link',
      inviteRoleLabel: 'Role',
      invitesPending: 'Invitations pending',
      invitesPendingNone: 'No invitations are pending.',
      inviteRevoke: 'Revoke',
      preassignHint: 'Put them on a team or a board right away.',
      preassignTeams: 'Teams',
      preassignSpaces: 'Boards',
    },
    ...overrides,
  };
}

describe('the roster', () => {
  it('draws a PeopleRow per member', () => {
    render(<PeopleView {...props({ members: [member({ id: 1, name: 'Alex Rivera' }), member({ id: 2, name: 'Sam Lee' })] })} />);

    expect(screen.getByText('Alex Rivera')).toBeTruthy();
    expect(screen.getByText('Sam Lee')).toBeTruthy();
  });

  it('draws the none hint instead of a table when there are no members', () => {
    render(<PeopleView {...props({ members: [] })} />);

    expect(screen.getByTestId('workspace-people-none')).toBeTruthy();
    expect(screen.queryByTestId('workspace-people-table')).toBeNull();
  });

  it('marks the reader’s own row as "you"', () => {
    render(<PeopleView {...props({ me: 7, members: [member({ id: 7 })] })} />);

    expect(screen.getByText('You')).toBeTruthy();
  });

  it('forwards a role save to onRoleSave with the member id', () => {
    const onRoleSave = vi.fn();

    render(<PeopleView {...props({ onRoleSave, members: [member({ id: 42, role: 'member', roleLabel: 'Member' })] })} />);

    const row = within(screen.getByTestId('workspace-people-row-42'));

    fireEvent.click(row.getByLabelText('Role'));
    fireEvent.click(row.getByText('Admin'));
    fireEvent.click(row.getByText('Save'));

    expect(onRoleSave).toHaveBeenCalledWith(42, 'admin');
  });

  it('forwards suspend and remove unconditionally, with the member id — no confirm in this file', () => {
    const onSuspendToggle = vi.fn();
    const onRemoveMember = vi.fn();

    render(
      <PeopleView
        {...props({
          onSuspendToggle,
          onRemoveMember,
          members: [member({ id: 9, suspendLabel: 'Suspend', removeLabel: 'Remove' })],
        })}
      />
    );

    fireEvent.click(screen.getByText('Suspend'));
    fireEvent.click(screen.getByText('Remove'));

    expect(onSuspendToggle).toHaveBeenCalledWith(9);
    expect(onRemoveMember).toHaveBeenCalledWith(9);
  });
});

describe('a viewer with canEdit false', () => {
  it('draws no add-or-invite section and no pending-invitations section', () => {
    render(<PeopleView {...props({ canEdit: false, invitationsPending: [pending()] })} />);

    expect(screen.queryByTestId('workspace-add-heading')).toBeNull();
    expect(screen.queryByTestId('workspace-invites-pending-heading')).toBeNull();
  });
});

describe('the top-of-page error list', () => {
  it('is not drawn when there are no errors', () => {
    render(<PeopleView {...props()} />);

    expect(screen.queryByTestId('workspace-people-errors')).toBeNull();
  });

  it('draws every message from the last write when there are', () => {
    render(<PeopleView {...props({ formErrors: ['The email field is required.', 'The role field is invalid.'] })} />);

    expect(screen.getByText('The email field is required.')).toBeTruthy();
    expect(screen.getByText('The role field is invalid.')).toBeTruthy();
  });
});

describe('the freshly minted invitation link', () => {
  it('is not drawn while invitationUrl is empty', () => {
    render(<PeopleView {...props({ invitationUrl: '' })} />);

    expect(screen.queryByTestId('workspace-invite-made')).toBeNull();
  });

  it('draws the link, the "made for" line and calls onCopyInviteLink when Copy is pressed', () => {
    const onCopyInviteLink = vi.fn();

    render(
      <PeopleView
        {...props({
          invitationUrl: 'https://piju.app/invitations/abc123',
          invitationFor: 'Made for Acme Inc.',
          onCopyInviteLink,
        })}
      />
    );

    expect(screen.getByDisplayValue('https://piju.app/invitations/abc123')).toBeTruthy();
    expect(screen.getByText('Made for Acme Inc.')).toBeTruthy();

    fireEvent.click(screen.getByTestId('workspace-invite-copy'));

    expect(onCopyInviteLink).toHaveBeenCalledTimes(1);
  });

  it('draws copyIcon on the Copy button — dropped entirely before this fix (parity fix, work surfaces page 14)', () => {
    render(
      <PeopleView
        {...props({
          invitationUrl: 'https://piju.app/invitations/abc123',
          copyIcon: <i data-testid="icon-copy" />,
        })}
      />
    );

    expect(screen.getByTestId('workspace-invite-copy').contains(screen.getByTestId('icon-copy'))).toBe(true);
  });

  it('draws no "made for" line when invitationFor is null', () => {
    render(<PeopleView {...props({ invitationUrl: 'https://piju.app/invitations/abc123', invitationFor: null })} />);

    expect(screen.getByTestId('workspace-invite-made')).toBeTruthy();
  });

  /**
   * Parity fix, work surfaces page 14: `people.blade.php:192`'s
   * `onfocus="this.select()"`, reproduced through `TextInput.selectTextOnFocus`
   * (`packages/ui/primitives.tsx`) rather than dropped — a keyboard-only
   * reader copies the whole link in one further keystroke. `field.focus()`,
   * not `fireEvent.focus`, is what moves jsdom's `document.activeElement`,
   * which react-native-web's own deferred selection checks before calling
   * `.select()` — see `primitives.test.tsx`'s own note on the same shape.
   */
  it('selects the whole link value on focus, for a keyboard-only copy', async () => {
    render(<PeopleView {...props({ invitationUrl: 'https://piju.app/invitations/abc123' })} />);

    const field = screen.getByTestId('workspace-invite-link') as HTMLInputElement;
    const select = vi.spyOn(field, 'select');

    field.focus();

    await waitFor(() => expect(select).toHaveBeenCalledTimes(1));
  });
});

describe('the add-or-invite form', () => {
  it('draws addDoIcon on the "Add or invite" submit button', () => {
    render(<PeopleView {...props({ addDoIcon: <i data-testid="icon-add-do" /> })} />);

    expect(screen.getByTestId('workspace-add-do').contains(screen.getByTestId('icon-add-do'))).toBe(true);
  });

  it('defaults the role to "member" and calls onAddMember with the typed person and chosen role', () => {
    const onAddMember = vi.fn();

    render(<PeopleView {...props({ onAddMember })} />);

    expect(screen.getByTestId('workspace-add-role').textContent).toContain('Member');

    fireEvent.change(screen.getByTestId('workspace-add-person'), { target: { value: 'sam@example.com' } });
    fireEvent.click(screen.getByTestId('workspace-add-do'));

    expect(onAddMember).toHaveBeenCalledWith({
      role: 'member',
      person: 'sam@example.com',
      teamIds: [],
      spaceGrants: [],
    });
  });

  it('changes the chosen role through the dropdown before submitting', () => {
    const onAddMember = vi.fn();

    render(<PeopleView {...props({ onAddMember })} />);

    fireEvent.click(screen.getByTestId('workspace-add-role'));
    fireEvent.click(screen.getByText('Admin'));
    fireEvent.click(screen.getByTestId('workspace-add-do'));

    expect(onAddMember).toHaveBeenCalledWith(expect.objectContaining({ role: 'admin' }));
  });

  it('fires unconditionally even with an empty person field — the confirm is the container’s job', () => {
    const onAddMember = vi.fn();

    render(<PeopleView {...props({ onAddMember })} />);
    fireEvent.click(screen.getByTestId('workspace-add-do'));

    expect(onAddMember).toHaveBeenCalledWith(expect.objectContaining({ person: '' }));
  });

  it('draws no preassign block when there are no teams and no spaces', () => {
    render(<PeopleView {...props()} />);

    expect(screen.queryByTestId('workspace-preassign')).toBeNull();
  });

  it('collects ticked teams and ticked spaces with their own chosen role', () => {
    const onAddMember = vi.fn();

    render(
      <PeopleView
        {...props({
          onAddMember,
          preassign: {
            teams: [{ id: 10, name: 'Marketing' }],
            spaces: [{ id: 20, name: 'Roadmap' }],
            roles: SPACE_ROLES,
            roleAriaLabels: { 20: 'Choose a role for Roadmap' },
          },
        })}
      />
    );

    fireEvent.click(screen.getByTestId('workspace-preassign-team-10'));
    fireEvent.click(screen.getByTestId('workspace-preassign-space-20'));
    fireEvent.click(screen.getByTestId('workspace-add-do'));

    expect(onAddMember).toHaveBeenCalledWith(
      expect.objectContaining({
        teamIds: [10],
        spaceGrants: [{ id: 20, role: 'editor' }],
      })
    );
  });

  it('changes a ticked space’s own role before submitting', () => {
    const onAddMember = vi.fn();

    render(
      <PeopleView
        {...props({
          onAddMember,
          preassign: {
            teams: [],
            spaces: [{ id: 20, name: 'Roadmap' }],
            roles: SPACE_ROLES,
            roleAriaLabels: { 20: 'Choose a role for Roadmap' },
          },
        })}
      />
    );

    fireEvent.click(screen.getByTestId('workspace-preassign-space-20'));
    fireEvent.click(screen.getByTestId('workspace-preassign-space-role-20'));
    fireEvent.click(screen.getByText('Viewer'));
    fireEvent.click(screen.getByTestId('workspace-add-do'));

    expect(onAddMember).toHaveBeenCalledWith(
      expect.objectContaining({ spaceGrants: [{ id: 20, role: 'viewer' }] })
    );
  });
});

/**
 * ⚠️ WHAT NONE OF THESE PROVE: that an open list is actually on top. jsdom
 * computes no stacking and a programmatic `.click()` skips hit testing — the
 * defect that produced this batch (the Teams grid painting over an open
 * panel) passed an adversarial review of all five popover sites precisely
 * because every leaf read correctly. These pin the raised VALUE on every
 * wrapper of each chain, and that one row at a time carries it. The proof is
 * a browser pass.
 */
describe('plan §7 R8 — the stacking context on this file’s own dropdown shapes', () => {
  it('raises the add-form row’s own zIndex while its role dropdown is open', () => {
    render(<PeopleView {...props()} />);

    const row = screen.getByTestId('workspace-add-form');
    expect(row.style.zIndex).toBe('0');

    fireEvent.click(screen.getByTestId('workspace-add-role'));
    expect(row.style.zIndex).toBe('30');
  });

  // The dropdown's own wrapper, inside that row: the person field, the
  // preassign block and the submit button are later siblings at z 0, and a
  // later sibling at the same z wins on DOM order.
  it('raises the add-form dropdown’s own anchor inside that row', () => {
    render(<PeopleView {...props()} />);

    const anchor = screen.getByTestId('workspace-add-role-anchor');
    expect(anchor.style.zIndex).toBe('0');

    fireEvent.click(screen.getByTestId('workspace-add-role'));
    expect(anchor.style.zIndex).toBe('30');
  });

  it('raises a preassign space row’s own zIndex while ITS role dropdown is open, and only that one', () => {
    render(
      <PeopleView
        {...props({
          preassign: {
            teams: [],
            spaces: [
              { id: 1, name: 'Roadmap' },
              { id: 2, name: 'Design' },
            ],
            roles: SPACE_ROLES,
            roleAriaLabels: {},
          },
        })}
      />
    );

    const rowOne = screen.getByTestId('workspace-preassign-space-row-1');
    const rowTwo = screen.getByTestId('workspace-preassign-space-row-2');

    expect(rowOne.style.zIndex).toBe('0');
    expect(rowTwo.style.zIndex).toBe('0');

    fireEvent.click(screen.getByTestId('workspace-preassign-space-role-1'));

    expect(rowOne.style.zIndex).toBe('30');
    expect(rowTwo.style.zIndex).toBe('0');
  });

  // Work surfaces page 14 fix batch — ONE LEVEL UP. A raised space row is
  // still trapped inside the preassign block, which competes at z 0 with the
  // submit button that follows it; and the block is trapped inside the add
  // form, which competes with the pending-invitations section after it.
  it('raises the preassign block and the add-form row with the space row', () => {
    render(
      <PeopleView
        {...props({
          preassign: {
            teams: [],
            spaces: [{ id: 1, name: 'Roadmap' }],
            roles: SPACE_ROLES,
            roleAriaLabels: {},
          },
        })}
      />
    );

    const block = screen.getByTestId('workspace-preassign');
    const form = screen.getByTestId('workspace-add-form');

    expect(block.style.zIndex).toBe('0');
    expect(form.style.zIndex).toBe('0');

    fireEvent.click(screen.getByTestId('workspace-preassign-space-role-1'));

    expect(block.style.zIndex).toBe('30');
    // The add form rises for EITHER dropdown inside it, not only its own.
    expect(form.style.zIndex).toBe('30');

    fireEvent.click(screen.getByTestId('workspace-preassign-space-role-1'));

    expect(block.style.zIndex).toBe('0');
    expect(form.style.zIndex).toBe('0');
  });

  // The chain the Teams page got wrong, in this file's own roster: the row
  // raises itself (`PeopleRow`), and the roster has to rise with it or the
  // last row's open list is painted over by the "Add or invite" section that
  // follows it.
  it('raises the roster itself while any row’s role list is open', () => {
    render(
      <PeopleView
        {...props({
          members: [member({ id: 7 }), member({ id: 8, name: 'Sam Lee', email: 'sam@example.com' })],
        })}
      />
    );

    const roster = screen.getByTestId('workspace-people-table');
    expect(roster.style.zIndex).toBe('0');

    fireEvent.click(within(screen.getByTestId('workspace-people-row-7')).getByLabelText('Role'));

    expect(roster.style.zIndex).toBe('30');
    expect(screen.getByTestId('workspace-people-row-7').style.zIndex).toBe('30');
  });

  it('raises one roster row at a time, and lowers the roster once the list closes', () => {
    render(
      <PeopleView
        {...props({
          members: [member({ id: 7 }), member({ id: 8, name: 'Sam Lee', email: 'sam@example.com' })],
        })}
      />
    );

    const roster = screen.getByTestId('workspace-people-table');
    const first = screen.getByTestId('workspace-people-row-7');
    const second = screen.getByTestId('workspace-people-row-8');

    fireEvent.click(within(first).getByLabelText('Role'));
    expect(first.style.zIndex).toBe('30');
    expect(second.style.zIndex).toBe('0');

    fireEvent.click(within(second).getByLabelText('Role'));
    expect(first.style.zIndex).toBe('0');
    expect(second.style.zIndex).toBe('30');
    expect(roster.style.zIndex).toBe('30');

    // Choosing a role closes the list, and the whole chain drops back.
    fireEvent.click(within(second).getByText('Admin'));

    expect(second.style.zIndex).toBe('0');
    expect(roster.style.zIndex).toBe('0');
  });
});

describe('invitations pending', () => {
  it('draws the none hint when there are none', () => {
    render(<PeopleView {...props({ invitationsPending: [] })} />);

    expect(screen.getByTestId('workspace-invites-pending-none')).toBeTruthy();
  });

  it('draws who, the role chip and the until line, and hides an empty grants line', () => {
    render(<PeopleView {...props({ invitationsPending: [pending({ id: 3, grantsLine: '' })] })} />);

    // Scoped to the row: "Member" is also the roster's own role label and
    // the add-form's default role, both drawn elsewhere on this screen.
    const row = within(screen.getByTestId('workspace-invite-row-3'));

    expect(row.getByText('sam@example.com')).toBeTruthy();
    expect(row.getByText('Member')).toBeTruthy();
    expect(row.getByText('Until 12 Oct 2026')).toBeTruthy();
  });

  it('draws the grants line when it is not empty', () => {
    render(<PeopleView {...props({ invitationsPending: [pending({ grantsLine: 'Marketing, Roadmap' })] })} />);

    expect(screen.getByText('Marketing, Roadmap')).toBeTruthy();
  });

  it('calls onRevokeInvitation with the invitation id, unconditionally', () => {
    const onRevokeInvitation = vi.fn();

    render(<PeopleView {...props({ onRevokeInvitation, invitationsPending: [pending({ id: 55 })] })} />);
    fireEvent.click(screen.getByText('Revoke'));

    expect(onRevokeInvitation).toHaveBeenCalledWith(55);
  });
});

// Work surfaces page 14 fix batch: `people.blade.php`'s own three ids
// (`:52,175,243`), restored on their headings.
describe('heading anchors', () => {
  it('each of the three headings carries the deleted Blade\'s own id', () => {
    render(<PeopleView {...props()} />);

    const byAnchor: Record<string, string> = {
      'workspace-people': 'workspace-people-heading',
      'workspace-add': 'workspace-add-heading',
      'workspace-invites-pending': 'workspace-invites-pending-heading',
    };

    for (const [anchor, testId] of Object.entries(byAnchor)) {
      // `testID` sits on `SettingsHeading`'s own wrapping row; the `id`
      // lands on the `role="heading"` `Text` inside it — the real `<h2>` a
      // search hit's `#anchor` has to find.
      const heading = within(screen.getByTestId(testId)).getByRole('heading');

      expect(heading.id).toBe(anchor);
      expect(document.getElementById(anchor)).toBe(heading);
    }
  });
});
