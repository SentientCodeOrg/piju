/**
 * The "Add to team" picker, on its own.
 *
 * ⚠️ THE ROLE DEFAULT IS THE TEST WORTH HAVING. Twice now in this product a
 * roster's add row seeded its role from a constant rather than from the list
 * the server sent, and both times the row posted a role nobody chose —
 * `AccessRoster`'s add row defaulted to OWNER, and the Files roster did the
 * same a page earlier. This component takes the first role the server sends
 * and this pins that it does.
 *
 * ⚠️ AND THE TWO EMPTY MENUS ARE NOT ONE. "This workspace has no teams yet" is
 * a state the reader can fix, one page away, which is why the link out lives
 * in this panel; "already under every team" is not a state to fix at all.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { TeamFiler, type TeamFilerLabels, type TeamFilerProps } from '../../components/app/TeamFiler';

const LABELS: TeamFilerLabels = {
  title: 'Add to team',
  teams: 'Teams',
  addTeam: 'Add a team',
  role: 'Role',
  add: 'Add',
  manageTeams: 'Manage teams',
  noTeamsHere: 'This workspace has no teams yet.',
  everyTeamAlready: 'This board is already under every team.',
};

function draw(overrides: Partial<TeamFilerProps> = {}): TeamFilerProps {
  const props: TeamFilerProps = {
    teams: [
      { id: 8, name: 'Support' },
      { id: 9, name: 'Design' },
    ],
    roles: [
      { value: 'editor', label: 'Editor' },
      { value: 'commenter', label: 'Commenter' },
      { value: 'viewer', label: 'Viewer' },
    ],
    labels: LABELS,
    workspaceHasTeams: true,
    manageTeamsHref: '/workspace/teams?workspace=3',
    busy: false,
    error: null,
    onAdd: vi.fn(),
    onManageTeams: vi.fn(),
    icon: (glyph: string) => <i className={glyph} aria-hidden="true" />,
    ...overrides,
  };

  render(<TeamFiler {...props} />);

  return props;
}

describe('TeamFiler', () => {
  it("adds the first team under the server's first role", () => {
    const props = draw();

    fireEvent.click(screen.getByTestId('team-filer-add'));

    expect(props.onAdd).toHaveBeenCalledWith(8, 'editor');
  });

  it('says the workspace has none where it has none', () => {
    draw({ teams: [], workspaceHasTeams: false });

    expect(screen.getByTestId('team-filer-empty').textContent).toBe(LABELS.noTeamsHere);
    // Nothing to press: an Add over an empty menu is a control that cannot work.
    expect(screen.queryByTestId('team-filer-add')).toBeNull();
  });

  it('says the board is under all of them where the workspace has some', () => {
    draw({ teams: [], workspaceHasTeams: true });

    expect(screen.getByTestId('team-filer-empty').textContent).toBe(LABELS.everyTeamAlready);
  });

  it('draws no way out where the reader cannot manage teams', () => {
    draw({ manageTeamsHref: null });

    expect(screen.queryByTestId('team-filer-manage')).toBeNull();
  });

  it("shows the container's error", () => {
    draw({ error: 'That team is not in this workspace.' });

    expect(screen.getByTestId('team-filer-error').textContent).toBe(
      'That team is not in this workspace.'
    );
  });

  it('does not post twice while one write is in flight', () => {
    const props = draw({ busy: true });

    fireEvent.click(screen.getByTestId('team-filer-add'));

    expect(props.onAdd).not.toHaveBeenCalled();
  });
});
