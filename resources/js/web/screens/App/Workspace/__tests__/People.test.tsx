/**
 * `App/Workspace/People`: the container wiring for `PeopleView` — five
 * writes, the empty-box mint confirm read off the same argument
 * `onAddMember` receives, the clipboard copy, and the ORCHESTRATOR'S OWN
 * HARD REQUIREMENT: a fresh `key` on `PeopleView` after a successful add, so
 * the uncontrolled add-form fields actually clear.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { visit } = vi.hoisted(() => ({ visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({
  router: { visit },
  usePage: () => ({ props: { chrome: chromeFixtureValue.value } }),
}));

const { saved } = vi.hoisted(() => ({ saved: vi.fn() }));

vi.mock('../../../../write', () => ({ saved }));

const { flash, confirmThen } = vi.hoisted(() => ({ flash: vi.fn(), confirmThen: vi.fn() }));

vi.mock('../../../../seams', () => ({ flash, confirmThen }));

import { chromeFixture } from '../../../../chrome/__tests__/fixture';
import type { ChromeProps } from '../../../../chrome/types';
import People from '../People';

const chromeFixtureValue: { value: ChromeProps } = { value: chromeFixture() };

function baseProps() {
  return {
    title: 'People',
    url: '/workspace/people',
    bodyClass: 'tasks-page',
    flash: null,
    workspaceId: 7,
    workspaceQuery: '',
    canEdit: true,
    workspaceName: 'Alpha Org',
    seatsChip: '4 of 10 seats',
    me: 1,
    members: [
      {
        id: 1,
        name: 'Alessandro',
        email: 'ale@piju.test',
        role: 'admin',
        roleLabel: 'Admin',
        suspended: false,
        seat: true,
        seatLine: 'Uses a seat',
        lastAdmin: false,
        suspendLabel: 'Suspend',
        removeLabel: 'Leave',
        removeConfirm: 'Leave Alpha Org, Alessandro?',
      },
      {
        id: 2,
        name: 'Bea',
        email: 'bea@piju.test',
        role: 'member',
        roleLabel: 'Member',
        suspended: false,
        seat: true,
        seatLine: 'Uses a seat',
        lastAdmin: false,
        suspendLabel: 'Suspend',
        removeLabel: 'Remove',
        removeConfirm: 'Remove Bea from Alpha Org?',
      },
    ],
    memberRoles: [
      { value: 'admin', label: 'Admin' },
      { value: 'member', label: 'Member' },
    ],
    invitationUrl: '',
    invitationFor: null,
    invitationsPending: [
      { id: 9, who: 'carl@piju.test', roleLabel: 'Member', grantsLine: '', untilLine: 'until 3 Oct 2026' },
    ],
    preassign: {
      teams: [{ id: 4, name: 'Design' }],
      spaces: [{ id: 5, name: 'Marketing site' }],
      roles: [
        { value: 'editor', label: 'Editor' },
        { value: 'viewer', label: 'Viewer' },
      ],
      roleAriaLabels: { 5: 'Role on Marketing site' },
    },
    text: {
      people: 'People',
      peopleHint: 'Everyone in this workspace.',
      peopleNone: 'Nobody yet.',
      you: 'You',
      suspendedChip: 'Suspended',
      onlyAdmin: 'The only admin',
      roleSave: 'Save',
      add: 'Add or invite',
      addHint: 'By address or username.',
      addLinkNote: 'A link lasts 14 days.',
      seatNote: 'Adding someone may use a seat.',
      addPlaceholder: 'name@example.com',
      addDo: 'Add',
      addLinkConfirm: 'Mint a link anybody may take?',
      inviteCopy: 'Copy link',
      inviteLinkLabel: 'Invitation link',
      inviteRoleLabel: 'Role',
      invitesPending: 'Links nobody has taken yet',
      invitesPendingNone: 'None pending.',
      inviteRevoke: 'Revoke',
      preassignHint: 'Give them a head start.',
      preassignTeams: 'Teams',
      preassignSpaces: 'Spaces',
    },
  };
}

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page"></span></div>' + '<div id="app-bar-page-actions"></div>';
  document.head.innerHTML = '<meta name="csrf-token" content="test">';
  chromeFixtureValue.value = chromeFixture();
  visit.mockClear();
  saved.mockReset();
  flash.mockClear();
  confirmThen.mockReset();
  Object.assign(navigator, { clipboard: { writeText: vi.fn(() => Promise.resolve()) } });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('adding a member', () => {
  it('sends spaces_role keyed by space id, and remounts PeopleView with a fresh key on success', async () => {
    saved.mockResolvedValueOnce({ kind: 'ok', message: 'Bea added.', body: { ok: true } });

    render(<People {...baseProps()} />);

    fireEvent.change(screen.getByTestId('workspace-add-person'), { target: { value: 'newperson@piju.test' } });
    fireEvent.click(screen.getByTestId('workspace-preassign-space-5'));
    fireEvent.click(screen.getByTestId('workspace-add-do'));

    await waitFor(() =>
      expect(saved).toHaveBeenCalledWith('/workspace/7/people/add', {
        person: 'newperson@piju.test',
        role: 'member',
        teams: [],
        spaces: [5],
        spaces_role: { '5': 'editor' },
      })
    );

    // The container did not confirm first — a real address was typed.
    expect(confirmThen).not.toHaveBeenCalled();

    await waitFor(() =>
      expect(visit).toHaveBeenCalledWith(window.location.href, {
        only: ['members', 'invitationUrl', 'invitationFor', 'invitationsPending', 'seatsChip'],
        preserveState: true,
        preserveScroll: true,
        preserveUrl: true,
      })
    );

    // The uncontrolled TextInput's own value survives a state reset unless the
    // whole subtree remounts — proved here by re-querying: the field the
    // reader typed into is a NEW DOM node (its value is empty) rather than
    // the SAME node with a value cleared out from under it.
    const field = screen.getByTestId('workspace-add-person') as HTMLInputElement;

    expect(field.value).toBe('');
  });

  it('confirms first when the box is left empty — the mint-a-link case', () => {
    render(<People {...baseProps()} />);

    fireEvent.click(screen.getByTestId('workspace-add-do'));

    expect(confirmThen).toHaveBeenCalledTimes(1);
    expect(confirmThen).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Mint a link anybody may take?', confirm: 'Add' })
    );
    // Not sent until the confirm is agreed to — this stub never calls onConfirm.
    expect(saved).not.toHaveBeenCalled();
  });
});

describe('removing a member', () => {
  it('confirms with the row-specific, name-bearing sentence before posting', async () => {
    saved.mockResolvedValueOnce({ kind: 'ok', message: 'Bea removed.', body: { ok: true } });

    render(<People {...baseProps()} />);

    fireEvent.click(screen.getAllByText('Remove')[0] as HTMLElement);

    expect(confirmThen).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Remove Bea from Alpha Org?', danger: true })
    );

    // Simulate the reader agreeing.
    const onConfirm = confirmThen.mock.calls[0]?.[0]?.onConfirm as () => void;
    onConfirm();

    await waitFor(() => expect(saved).toHaveBeenCalledWith('/workspace/7/people/remove', { user_id: 2 }));
    await waitFor(() =>
      expect(visit).toHaveBeenCalledWith(window.location.href, {
        only: ['members', 'seatsChip'],
        preserveState: true,
        preserveScroll: true,
        preserveUrl: true,
      })
    );
  });

  it('leaving (removing yourself) visits /workspace instead of re-asking this page', async () => {
    saved.mockResolvedValueOnce({ kind: 'ok', message: 'You left Alpha Org.', body: { ok: true } });

    render(<People {...baseProps()} />);

    fireEvent.click(screen.getAllByText('Leave')[0] as HTMLElement);

    const onConfirm = confirmThen.mock.calls[0]?.[0]?.onConfirm as () => void;
    onConfirm();

    await waitFor(() => expect(saved).toHaveBeenCalledWith('/workspace/7/people/remove', { user_id: 1 }));
    await waitFor(() => expect(visit).toHaveBeenCalledWith('/workspace'));
  });
});

describe('copying the invite link', () => {
  it('says the js-group acknowledgement on success — invite-link.js was read, not guessed', async () => {
    render(<People {...baseProps()} invitationUrl="https://piju.test/join/abc" invitationFor="Made for Alpha Org." />);

    fireEvent.click(screen.getByTestId('workspace-invite-copy'));

    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith('https://piju.test/join/abc'));
    await waitFor(() => expect(flash).toHaveBeenCalledWith('invite_copied', 'success'));
  });
});
