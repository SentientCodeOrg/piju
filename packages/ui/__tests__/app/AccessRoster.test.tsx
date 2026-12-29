/**
 * `AccessRoster` — the audience popover's body: visibility, members, teams,
 * and the foot. Readable by anyone who can open the board; `canManage` gates
 * the controls only — see the component's own docblock.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { AccessRoster, type AccessRosterProps } from '../../components/app/AccessRoster';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const LABELS: AccessRosterProps['labels'] = {
  whoCanSee: 'Who can see this',
  members: 'Members',
  teams: 'Teams',
  copyLink: 'Copy link',
  publishManage: 'Publish & manage',
  addMember: 'Add someone…',
  addTeam: 'Add a team…',
  role: 'Role',
  add: 'Add',
  removeMember: 'Remove',
  revokeTeam: 'Revoke',
};

function defaultProps(overrides: Partial<AccessRosterProps> = {}): AccessRosterProps {
  return {
    canManage: true,
    visibilityValue: 'private',
    visibilityChoices: [
      { value: 'private', label: 'Private — chosen people only' },
      { value: 'team', label: 'Your team' },
      { value: 'tenant', label: 'Anyone in the workspace' },
    ],
    members: [
      { id: 1, name: 'Alessandro Ricciuti', initials: 'AR', avatar: null, role: 'owner', roleLabel: 'Owner', locked: true },
      { id: 2, name: 'Jamie Chen', initials: 'JC', avatar: null, role: 'editor', roleLabel: 'Editor', locked: false },
    ],
    teams: [{ id: 9, name: 'Marketing', initials: 'MK', role: 'editor', roleLabel: 'Editor' }],
    assignable: [{ id: 3, name: 'Priya Nair', initials: 'PN', avatar: null }],
    grantableTeams: [{ id: 11, name: 'Design', initials: 'DS' }],
    memberRoles: [
      { value: 'owner', label: 'Owner' },
      { value: 'editor', label: 'Editor' },
      { value: 'commenter', label: 'Commenter' },
      { value: 'viewer', label: 'Viewer' },
    ],
    // Deliberately a DIFFERENT order from `memberRoles` above — the add row's
    // own list, `editor` first, exactly as `SpaceMast::access()` builds it.
    addMemberRoles: [
      { value: 'editor', label: 'Editor' },
      { value: 'commenter', label: 'Commenter' },
      { value: 'viewer', label: 'Viewer' },
      { value: 'owner', label: 'Owner' },
    ],
    teamRoles: [
      { value: 'editor', label: 'Editor' },
      { value: 'commenter', label: 'Commenter' },
      { value: 'viewer', label: 'Viewer' },
    ],
    emptyMembers: 'Nobody is named on this board directly.',
    emptyTeams: 'No team has been granted this board.',
    lockedNote: 'That would leave the space with no owner.',
    manageHref: '/spaces/13-marketing-site/settings',
    busy: false,
    error: null,
    labels: LABELS,
    onVisibility: vi.fn(),
    onAddMember: vi.fn(),
    onMemberRole: vi.fn(),
    onRemoveMember: vi.fn(),
    onAddTeam: vi.fn(),
    onTeamRole: vi.fn(),
    onRevokeTeam: vi.fn(),
    onCopyLink: vi.fn(),
    onNavigate: vi.fn(),
    icon,
    ...overrides,
  };
}

function draw(overrides: Partial<AccessRosterProps> = {}) {
  return render(<AccessRoster {...defaultProps(overrides)} />);
}

describe('a viewer — canManage is false', () => {
  it('sees the visibility fact, the members and the teams, and no controls at all', () => {
    draw({ canManage: false });

    expect(screen.getByTestId('access-visibility-fact').textContent).toBe('Private — chosen people only');
    expect(screen.queryByTestId('access-visibility-control')).toBeNull();

    expect(screen.getByTestId('access-member-1').textContent).toContain('Alessandro Ricciuti');
    expect(screen.getByTestId('access-member-1').textContent).toContain('Owner');
    expect(screen.getByTestId('access-member-2').textContent).toContain('Editor');

    expect(screen.getByTestId('access-team-9').textContent).toContain('Marketing');
    expect(screen.getByTestId('access-team-9').textContent).toContain('Editor');

    // No add rows, no role pickers, no remove/revoke buttons anywhere.
    expect(screen.queryByTestId('access-member-add')).toBeNull();
    expect(screen.queryByTestId('access-team-add')).toBeNull();
    expect(screen.queryByTestId('access-member-role-1-control')).toBeNull();
    expect(screen.queryByTestId('access-member-remove-1')).toBeNull();
    expect(screen.queryByTestId('access-member-remove-2')).toBeNull();
    expect(screen.queryByTestId('access-team-revoke-9')).toBeNull();
  });

  it('still draws Copy Link — reading who can see this needs no management right — but not Publish & manage', () => {
    draw({ canManage: false });

    expect(screen.getByTestId('access-copy')).toBeTruthy();
    expect(screen.queryByTestId('access-manage')).toBeNull();
  });
});

describe('a manager', () => {
  it('sees the add rows and the role pickers, and Publish & manage', () => {
    draw();

    expect(screen.getByTestId('access-member-add')).toBeTruthy();
    expect(screen.getByTestId('access-team-add')).toBeTruthy();
    expect(screen.getByTestId('access-member-role-2-control')).toBeTruthy();
    expect(screen.getByTestId('access-manage')).toBeTruthy();
  });

  it('the sole owner\'s row is disabled — presentation only', () => {
    draw();

    // `role="combobox"` renders as a `<div>`, which carries no native `disabled`
    // attribute at all — only a real form control does — so the role picker's
    // disabled state is read off `aria-disabled`, and the plain `role="button"`
    // remove control (a real `<button>`) off the native `disabled` attribute.
    expect(screen.getByTestId('access-member-role-1-control').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('access-member-remove-1').hasAttribute('disabled')).toBe(true);

    // The non-owner row stays enabled — react-native-web omits `aria-disabled`
    // entirely rather than writing `"false"` when `disabled` is falsy.
    expect(screen.getByTestId('access-member-role-2-control').getAttribute('aria-disabled')).toBeNull();
    expect(screen.getByTestId('access-member-remove-2').hasAttribute('disabled')).toBe(false);
  });

  it('adding a member picks the candidate and the chosen role, then resets the picker', () => {
    const onAddMember = vi.fn();

    draw({ onAddMember });

    fireEvent.click(screen.getByTestId('access-member-pick-control'));
    fireEvent.click(screen.getByTestId('access-member-pick-option-3'));
    fireEvent.click(screen.getByTestId('access-member-go'));

    // The role picker was never touched, so this is the ADD ROW'S OWN
    // default — `addMemberRoles[0]`, `editor`. See the regression test below
    // for why this must never be `owner`.
    expect(onAddMember).toHaveBeenCalledWith(3, 'editor');
  });

  it(
    'SECURITY REGRESSION: an untouched add row posts editor, never owner — ' +
      'seeding it from memberRoles[0] once granted a new member ownership of ' +
      'the board on a single unconfirmed press',
    () => {
      const onAddMember = vi.fn();

      draw({ onAddMember });

      // The button shows the add row's OWN default label, not a blank one —
      // proof `addMemberRole` was seeded from `addMemberRoles`, not from an
      // empty/stale value. (The trailing glyph is the disclosure ▼/▲.)
      expect(screen.getByTestId('access-member-role-pick-control').textContent).toBe('Editor▼');

      fireEvent.click(screen.getByTestId('access-member-pick-control'));
      fireEvent.click(screen.getByTestId('access-member-pick-option-3'));
      fireEvent.click(screen.getByTestId('access-member-go'));

      expect(onAddMember).toHaveBeenCalledWith(3, 'editor');
      expect(onAddMember).not.toHaveBeenCalledWith(3, 'owner');
    }
  );

  it('removing a member fires with no confirmation step', () => {
    const onRemoveMember = vi.fn();

    draw({ onRemoveMember });

    fireEvent.click(screen.getByTestId('access-member-remove-2'));

    expect(onRemoveMember).toHaveBeenCalledWith(2);
  });

  it('revoking a team fires with no confirmation step', () => {
    const onRevokeTeam = vi.fn();

    draw({ onRevokeTeam });

    fireEvent.click(screen.getByTestId('access-team-revoke-9'));

    expect(onRevokeTeam).toHaveBeenCalledWith(9);
  });
});

describe('the empty states', () => {
  it('draws the members empty state and the teams empty state independently', () => {
    draw({ members: [], teams: [] });

    expect(screen.getByTestId('access-member-empty').textContent).toBe('Nobody is named on this board directly.');
    expect(screen.getByTestId('access-team-empty').textContent).toBe('No team has been granted this board.');
  });
});

describe('a refusal', () => {
  it('draws the container\'s error line', () => {
    draw({ error: 'That would leave the space with no owner.' });

    expect(screen.getByTestId('access-state').textContent).toBe('That would leave the space with no owner.');
  });
});
