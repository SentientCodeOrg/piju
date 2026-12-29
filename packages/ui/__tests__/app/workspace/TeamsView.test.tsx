/**
 * `settings/partials/teams-body.blade.php`'s content: the tier line or the
 * locked notice (never both), the team grid built from `TeamCard`, the
 * empty state, and that every card's callback is bound to its own team id.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { TeamsView, type TeamsViewProps, type TeamsViewTeam } from '../../../components/app/workspace/TeamsView';

// Same test double `TeamCard.test.tsx` uses for its own `icon` factory prop.
function icon(glyph: string): React.ReactElement {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const TEXT: TeamsViewProps['text'] = {
  noTeams: 'No teams yet.',
  noMembers: 'No members yet.',
  teamName: 'Team name',
  addMember: 'Add member',
  removeMember: 'Remove member',
  memberSearch: 'Search members…',
  memberNoMatches: 'No matches.',
  archive: 'Archive',
  restore: 'Restore',
  deleteTeam: 'Delete',
  deleteTeamHint: 'Takes the roster and the board access with it.',
  archived: 'Archived',
  tierChangeLabel: 'Change plan',
  lockedGoLabel: 'Upgrade',
};

const TEAMS: TeamsViewTeam[] = [
  {
    id: 3,
    name: 'Marketing',
    description: 'The launch crew.',
    archived: false,
    memberCountLine: '2 members',
    spaceCountLine: '5 boards',
    members: [{ id: 1, name: 'Alex Rivera' }],
    assignable: [{ id: 9, name: 'Jo Park' }],
  },
  {
    id: 4,
    name: 'Support',
    description: null,
    archived: true,
    memberCountLine: '1 member',
    spaceCountLine: '2 boards',
    members: [],
    assignable: [{ id: 9, name: 'Jo Park' }],
  },
];

function props(overrides: Partial<TeamsViewProps> = {}): TeamsViewProps {
  return {
    canEditTeams: true,
    tierLine: '2 of 5 teams made on Plus',
    lockedHeading: null,
    lockedLines: [],
    teams: TEAMS,
    text: TEXT,
    onRenameTeam: vi.fn(),
    onArchiveTeam: vi.fn(),
    onRestoreTeam: vi.fn(),
    onDeleteTeam: vi.fn(),
    onAddMember: vi.fn(),
    onRemoveMember: vi.fn(),
    onGoToPlan: vi.fn(),
    icon,
    addMemberSearchPlaceholder: 'Search members…',
    addMemberNoMatches: 'No matches.',
    testID: 'teams-view',
    ...overrides,
  };
}

describe('the tier line', () => {
  it('draws it, with the change-plan link, when the plan allows teams', () => {
    render(<TeamsView {...props()} />);

    expect(screen.getByText(/2 of 5 teams made on Plus/)).toBeTruthy();
    expect(screen.getByText('Change plan')).toBeTruthy();
    expect(screen.queryByTestId('teams-locked')).toBeNull();
  });

  it('calls onGoToPlan when the change-plan link is pressed', () => {
    const onGoToPlan = vi.fn();

    render(<TeamsView {...props({ onGoToPlan })} />);
    fireEvent.click(screen.getByText('Change plan'));

    expect(onGoToPlan).toHaveBeenCalledTimes(1);
  });
});

describe('the locked notice', () => {
  it('draws the heading and every line instead of the tier line, when the plan does not allow teams', () => {
    render(
      <TeamsView
        {...props({
          lockedHeading: 'Teams are locked',
          lockedLines: ['You are on Individual.', 'Teams come with Plus.'],
        })}
      />
    );

    expect(screen.getByTestId('teams-locked')).toBeTruthy();
    expect(screen.getByText('Teams are locked')).toBeTruthy();
    expect(screen.getByText('You are on Individual.')).toBeTruthy();
    expect(screen.getByText('Teams come with Plus.')).toBeTruthy();
    expect(screen.queryByTestId('teams-tier')).toBeNull();
  });

  // Work surfaces page 14 fix batch: `teams-body.blade.php`'s own `id="teams"`
  // (`:22`), restored on the one heading this screen draws.
  it('carries the deleted Blade\'s own id on the heading', () => {
    render(
      <TeamsView
        {...props({
          lockedHeading: 'Teams are locked',
          lockedLines: ['You are on Individual.'],
        })}
      />
    );

    expect(document.getElementById('teams')).toBe(screen.getByText('Teams are locked'));
  });

  it('calls onGoToPlan when its own button is pressed', () => {
    const onGoToPlan = vi.fn();

    render(
      <TeamsView
        {...props({
          lockedHeading: 'Teams are locked',
          lockedLines: ['You are on Individual.'],
          onGoToPlan,
        })}
      />
    );
    fireEvent.click(screen.getByText('Upgrade'));

    expect(onGoToPlan).toHaveBeenCalledTimes(1);
  });

  it('still draws the team grid underneath — existing teams outlive a downgrade', () => {
    render(
      <TeamsView
        {...props({
          lockedHeading: 'Teams are locked',
          lockedLines: ['You are on Individual.'],
        })}
      />
    );

    expect(screen.getByDisplayValue('Marketing')).toBeTruthy();
  });
});

describe('the empty state', () => {
  it('draws the no-teams hint instead of a grid when there are none', () => {
    render(<TeamsView {...props({ teams: [] })} />);

    expect(screen.getByText('No teams yet.')).toBeTruthy();
  });
});

describe('the grid', () => {
  it('draws one card per team, with the workspace-role gate, not the tenant-admin one', () => {
    render(<TeamsView {...props({ canEditTeams: false })} />);

    expect(screen.getByText('Marketing')).toBeTruthy();
    expect(screen.getByText('Support')).toBeTruthy();
    // canEditTeams: false — TeamCard draws no actions.
    expect(screen.queryByLabelText('Archive')).toBeNull();
  });

  it('binds onRenameTeam to the team whose field changed', () => {
    const onRenameTeam = vi.fn();

    render(<TeamsView {...props({ onRenameTeam })} />);
    const field = screen.getByDisplayValue('Marketing');
    fireEvent.change(field, { target: { value: 'Growth' } });
    fireEvent.blur(field);

    expect(onRenameTeam).toHaveBeenCalledWith(3, 'Growth');
  });

  it('binds onArchiveTeam/onRestoreTeam to the pressed card', () => {
    const onArchiveTeam = vi.fn();
    const onRestoreTeam = vi.fn();

    render(<TeamsView {...props({ onArchiveTeam, onRestoreTeam })} />);
    fireEvent.click(screen.getByLabelText('Archive'));
    fireEvent.click(screen.getByLabelText('Restore'));

    expect(onArchiveTeam).toHaveBeenCalledWith(3);
    expect(onRestoreTeam).toHaveBeenCalledWith(4);
  });

  it('binds onDeleteTeam unconditionally, with no confirm in this tree', () => {
    const onDeleteTeam = vi.fn();

    render(<TeamsView {...props({ onDeleteTeam })} />);
    fireEvent.click(screen.getAllByLabelText('Delete')[0]);

    expect(onDeleteTeam).toHaveBeenCalledWith(3);
  });

  it('binds onRemoveMember to the team and the member', () => {
    const onRemoveMember = vi.fn();

    render(<TeamsView {...props({ onRemoveMember })} />);
    fireEvent.click(screen.getByLabelText('Remove member'));

    expect(onRemoveMember).toHaveBeenCalledWith(3, 1);
  });

  it('binds onAddMember to the team and the chosen user', () => {
    const onAddMember = vi.fn();

    render(<TeamsView {...props({ onAddMember })} />);
    fireEvent.click(screen.getAllByLabelText('Add member')[0]);
    fireEvent.click(screen.getByText('Jo Park'));

    expect(onAddMember).toHaveBeenCalledWith(3, 9);
  });

  it('forwards icon and the add-member search strings to every card', () => {
    render(<TeamsView {...props()} />);

    // The archive glyph, drawn through the forwarded `icon` factory.
    expect(screen.getAllByTestId('icon:fas fa-box-archive').length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByLabelText('Add member')[0]);

    expect(screen.getByPlaceholderText('Search members…')).toBeTruthy();
  });
});

/**
 * Work surfaces page 14 fix batch — the defect the user found in a browser:
 * `TeamCard` raised its own `zIndex` correctly and the panel was STILL
 * painted over by the next card, because the grid item around the card is a
 * react-native-web `View` (`position: relative; z-index: 0`), a stacking
 * context that trapped it. The open state lives here now, and this view
 * raises the grid item with the card.
 *
 * ⚠️ WHAT THESE CANNOT PROVE: that the panel is actually on top. jsdom
 * computes no stacking and a programmatic `.click()` skips hit testing —
 * these pin the raised VALUE on the wrapper and that only one wrapper
 * carries it. The proof is a browser pass.
 */
describe('plan §7 R8, one level up — the grid item rises with the card', () => {
  it('raises the open card’s own grid item, not just the card', () => {
    render(<TeamsView {...props()} />);

    const cell = screen.getByTestId('team-3-cell');
    const card = screen.getByTestId('team-3');

    expect(cell.style.zIndex).toBe('0');
    expect(card.style.zIndex).toBe('0');

    fireEvent.click(screen.getAllByLabelText('Add member')[0]);

    expect(cell.style.zIndex).toBe('30');
    expect(card.style.zIndex).toBe('30');
  });

  it('raises one grid item at a time — opening another card lowers the first', () => {
    render(<TeamsView {...props()} />);

    const first = screen.getByTestId('team-3-cell');
    const second = screen.getByTestId('team-4-cell');

    fireEvent.click(screen.getAllByLabelText('Add member')[0]);

    expect(first.style.zIndex).toBe('30');
    expect(second.style.zIndex).toBe('0');

    fireEvent.click(screen.getAllByLabelText('Add member')[1]);

    expect(first.style.zIndex).toBe('0');
    expect(second.style.zIndex).toBe('30');
    // And the first card's picker is closed, the way one native `<select>`
    // closes when another opens.
    expect(screen.getAllByPlaceholderText('Search members…')).toHaveLength(1);
  });

  it('lowers the grid item again when the picker closes', () => {
    render(<TeamsView {...props()} />);

    const cell = screen.getByTestId('team-3-cell');

    fireEvent.click(screen.getAllByLabelText('Add member')[0]);
    expect(cell.style.zIndex).toBe('30');

    fireEvent.click(screen.getAllByLabelText('Add member')[0]);

    expect(cell.style.zIndex).toBe('0');
  });

  it('lowers it after a member is chosen, too', () => {
    render(<TeamsView {...props()} />);

    fireEvent.click(screen.getAllByLabelText('Add member')[0]);
    fireEvent.click(screen.getByText('Jo Park'));

    expect(screen.getByTestId('team-3-cell').style.zIndex).toBe('0');
  });
});

describe('testID', () => {
  it('carries through to the root', () => {
    render(<TeamsView {...props()} />);

    expect(screen.getByTestId('teams-view')).toBeTruthy();
  });

  /**
   * ⚠️ THE ANCHOR THE SETTINGS SEARCH LANDS ON, ON BOTH BRANCHES. The settings
   * dialog's page hit is `/workspace/teams#teams`. Blade carried `id="teams"`
   * on the locked heading AND on the page container, because the heading is
   * drawn only for a plan with no teams — `5122430` fixed exactly that, and the
   * React port had reinstated the bug by keeping only the heading's copy.
   */
  describe('the #teams anchor', () => {
    it('puts it on the root when the plan is not locked', () => {
      const { container } = render(<TeamsView {...props({ lockedHeading: null })} />);

      expect(container.querySelectorAll('#teams')).toHaveLength(1);
    });

    it('puts it on the locked heading instead when the plan is locked, never twice', () => {
      const { container } = render(
        <TeamsView {...props({ lockedHeading: 'Teams are locked', lockedLines: ['a', 'b'] })} />
      );

      expect(container.querySelectorAll('#teams')).toHaveLength(1);
    });
  });

});
