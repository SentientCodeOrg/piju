import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SpaceAccess } from '../SpaceAccess';
import type { MastLabels, SpaceRow, SpacesWrites } from '@piju/ui/components/app/index';
import type { AccessWire } from '../../../../../resources/js/web/app/board/MastHostCore';
import type { Transport } from '@piju/core/wire/types';

it('loads the separate access roster and adds a person as editor through the board mirror', async () => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value() { this.setAttribute('open', ''); } });
  const access: AccessWire = {
    canManage: true, visibility: { value: 'private', choices: [{ value: 'private', label: 'Private' }] },
    members: [], teams: [], assignable: [{ id: 3, name: 'Priya', initials: 'PN', avatar: null }], grantableTeams: [],
    memberRoles: [{ value: 'owner', label: 'Owner' }, { value: 'editor', label: 'Editor' }],
    addMemberRoles: [{ value: 'editor', label: 'Editor' }], teamRoles: [{ value: 'editor', label: 'Editor' }],
    empty: { members: 'No members', teams: 'No teams' }, lockedNote: 'Keep an owner',
    labels: { addMember: 'Add someone', addTeam: 'Add a team', role: 'Role', add: 'Add', removeMember: 'Remove', revokeTeam: 'Revoke' },
  };
  const transport = vi.fn<Transport>(async request => ({ status: 200, headers: {}, body: request.method === 'GET' ? access : { success: true } }));
  const onSaved = vi.fn();
  render(<SpaceAccess space={{ id: 10, href: '/spaces/10-launch' } as SpaceRow} transport={transport}
    labels={{ whoCanSee: 'Who can see this', members: 'Members', teams: 'Teams', copyLink: 'Copy link', publishManage: 'Publish & manage', saveFailed: 'Could not save' } as MastLabels}
    writes={{ members: '/spaces/:space/members' } as SpacesWrites} onClose={() => {}} onSaved={onSaved} onSettings={() => {}} />);
  await screen.findByText('No members');
  expect(transport).toHaveBeenCalledWith(expect.objectContaining({ method: 'GET', path: '/api/v1/spaces/10/access' }));
  fireEvent.click(screen.getByTestId('access-member-pick-control'));
  fireEvent.click(screen.getByTestId('access-member-pick-option-3'));
  fireEvent.click(screen.getByTestId('access-member-go'));
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(transport).toHaveBeenCalledWith(expect.objectContaining({ method: 'POST', path: '/api/v1/spaces/10/members', body: { admin_id: 3, role: 'editor' } }));
});
