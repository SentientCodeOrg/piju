/**
 * `App/Workspace/Teams`: the container wiring for `TeamsView` — seven
 * writes, all outside `/workspace`, all `write.ts::post()` (envelope D,
 * `ResolvesTaskAccess`), never `saved()`. Rename is optimistic and quiet;
 * archive/restore/delete/add-member/remove-member re-ask `teams`; and the
 * create-team panel — `TeamsView` draws none of its own — is this file's.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { visit } = vi.hoisted(() => ({ visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({
  router: { visit },
  usePage: () => ({ props: { chrome: chromeFixtureValue.value } }),
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-inertia {...rest}>
      {children}
    </a>
  ),
}));

const { post } = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock('../../../../write', () => ({ post }));

const { flash, confirmThen } = vi.hoisted(() => ({ flash: vi.fn(), confirmThen: vi.fn() }));

vi.mock('../../../../seams', () => ({ flash, confirmThen }));

import { chromeFixture } from '../../../../chrome/__tests__/fixture';
import type { ChromeProps } from '../../../../chrome/types';
import Teams from '../Teams';

const chromeFixtureValue: { value: ChromeProps } = { value: chromeFixture() };

function baseProps() {
  return {
    title: 'Teams',
    url: '/workspace/teams',
    bodyClass: 'tasks-page',
    flash: null,
    workspaceId: 7,
    workspaceQuery: '',
    canEdit: true,
    canEditTeams: true,
    showArchived: false,
    planAllowsTeams: true,
    tierLine: 'You are on the Plus plan. 1 of 5 teams made.',
    tierChangeHref: '/workspace#workspace-plan',
    lockedHeading: null,
    lockedLines: [] as string[],
    lockedGoHref: '/workspace#workspace-plan',
    teams: [
      {
        id: 4,
        name: 'Design',
        description: null,
        archived: false,
        memberCountLine: '2 members',
        spaceCountLine: '1 space',
        members: [{ id: 1, name: 'Alessandro' }],
      },
    ],
    // One pool for the page, spread into each card by the container — see
    // `Teams.tsx`'s own docblock.
    assignable: [{ id: 2, name: 'Bea' }],
    countChip: '1 team',
    archiveToggleHref: '/workspace/teams?archived=1',
    archiveToggleLabel: 'Show archived',
    text: {
      teams: 'Teams',
      newTeam: 'New team',
      noTeams: 'No teams yet.',
      noMembers: 'Nobody on this team yet.',
      teamName: 'Team name',
      addMember: 'Add someone…',
      removeMember: 'Remove',
      memberSearch: 'Search members…',
      memberNoMatches: 'No matches.',
      archive: 'Archive',
      restore: 'Restore',
      deleteTeam: 'Delete',
      deleteTeamHint: 'Removes every grant this team holds.',
      archived: 'Archived',
      tierChangeLabel: 'Change the plan',
      lockedGoLabel: 'Change the plan',
    },
  };
}

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page"></span></div>' + '<div id="app-bar-page-actions"></div>';
  chromeFixtureValue.value = chromeFixture();
  visit.mockClear();
  post.mockReset();
  flash.mockClear();
  confirmThen.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('creating a team', () => {
  it('opens a panel behind "New team", posts tenant_id, and re-asks teams+countChip on success', async () => {
    post.mockResolvedValueOnce({ kind: 'ok', body: { success: true, team_id: 9 } });

    render(<Teams {...baseProps()} />);

    fireEvent.click(document.querySelector('#tasks-new-team') as HTMLButtonElement);

    const nameField = document.querySelector('#new-team-name') as HTMLInputElement;
    fireEvent.change(nameField, { target: { value: 'Marketing' } });

    fireEvent.click(
      document.querySelector('[data-testid="workspace-new-team-panel"] button.nl-btn-primary') as HTMLButtonElement
    );

    await waitFor(() => expect(post).toHaveBeenCalledWith('/teams', { name: 'Marketing', tenant_id: 7 }));
    await waitFor(() =>
      expect(visit).toHaveBeenCalledWith(window.location.href, {
        only: ['teams', 'countChip'],
        preserveState: true,
        preserveScroll: true,
        preserveUrl: true,
      })
    );
  });

  it('is not offered when the plan does not allow teams', () => {
    render(<Teams {...baseProps()} planAllowsTeams={false} lockedHeading="Your plan has no teams." />);

    expect(document.querySelector('#tasks-new-team')).toBeNull();
  });
});

describe('rename — optimistic and quiet', () => {
  it('posts the new name and does NOT re-ask the page on success', async () => {
    post.mockResolvedValueOnce({ kind: 'ok', body: { success: true } });

    render(<Teams {...baseProps()} />);

    const nameField = screen.getByDisplayValue('Design');
    fireEvent.change(nameField, { target: { value: 'Design & Brand' } });
    fireEvent.blur(nameField);

    await waitFor(() => expect(post).toHaveBeenCalledWith('/teams/4/update', { name: 'Design & Brand' }));
    expect(visit).not.toHaveBeenCalled();
    expect(flash).not.toHaveBeenCalled();
  });

  it('says js.settings_save_failed on a refusal', async () => {
    post.mockResolvedValueOnce({ kind: 'refused', error: 'Nope.', body: {} });

    render(<Teams {...baseProps()} />);

    const nameField = screen.getByDisplayValue('Design');
    fireEvent.change(nameField, { target: { value: 'Broken' } });
    fireEvent.blur(nameField);

    await waitFor(() => expect(flash).toHaveBeenCalledWith('Nope.', 'danger'));
  });
});

describe('delete — confirmed through web/seams.ts', () => {
  it('confirms with the team-delete hint before posting, and posts only once agreed to', async () => {
    post.mockResolvedValueOnce({ kind: 'ok', body: { success: true } });

    render(<Teams {...baseProps()} />);

    fireEvent.click(screen.getByLabelText('Delete'));

    expect(confirmThen).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Delete', body: 'Removes every grant this team holds.', danger: true })
    );
    expect(post).not.toHaveBeenCalled();

    const onConfirm = confirmThen.mock.calls[0]?.[0]?.onConfirm as () => void;
    onConfirm();

    await waitFor(() => expect(post).toHaveBeenCalledWith('/teams/4/delete', {}));
    await waitFor(() =>
      expect(visit).toHaveBeenCalledWith(window.location.href, {
        only: ['teams', 'countChip'],
        preserveState: true,
        preserveScroll: true,
        preserveUrl: true,
      })
    );
  });
});

describe('archive/restore/members re-ask teams', () => {
  it('adding a member posts admin_id and re-asks teams', async () => {
    post.mockResolvedValueOnce({ kind: 'ok', body: { success: true } });

    render(<Teams {...baseProps()} />);

    fireEvent.click(screen.getByText('Add someone…'));
    fireEvent.click(screen.getByText('Bea'));

    await waitFor(() => expect(post).toHaveBeenCalledWith('/teams/4/members', { admin_id: 2 }));
    await waitFor(() =>
      expect(visit).toHaveBeenCalledWith(window.location.href, {
        only: ['teams'],
        preserveState: true,
        preserveScroll: true,
        preserveUrl: true,
      })
    );
  });
});
