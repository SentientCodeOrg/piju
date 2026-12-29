/**
 * `settings/partials/teams-body.blade.php`'s team card: the rename field
 * saving on blur (not on every keystroke), the archive/restore/delete
 * actions, the chips, the roster with a remove per member, the add-member
 * picker firing on choice (no separate Save, unlike `PeopleRow`'s role
 * select), and its own `zIndex` rising while that picker is open (plan §7
 * R8).
 *
 * ⚠️ THE PICKER'S OPEN STATE IS THE CALLER'S — `TeamsView` owns it so it can
 * raise the grid item around this card at the same moment (work surfaces
 * page 14 fix batch; the next card in the grid painted over the open panel).
 * `CardHarness` below plays that part, so every test here still drives the
 * card the way a reader does. What the harness cannot prove is the paint
 * order itself: jsdom computes no stacking. See `TeamsView.test.tsx` for the
 * wrapper's own raise, and a browser for the truth.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { TeamCard, type TeamCardProps } from '../../../components/app/workspace/TeamCard';

// Same test double every other Tier A suite uses for an `icon` factory prop
// (`AccessRoster.test.tsx`, `FacePicker.test.tsx`, …) — a stand-in that
// proves which glyph was asked for without pulling in Font Awesome.
function icon(glyph: string): React.ReactElement {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function props(overrides: Partial<TeamCardProps> = {}): TeamCardProps {
  return {
    id: 3,
    name: 'Marketing',
    description: 'The launch crew.',
    archived: false,
    memberCountLine: '2 members',
    spaceCountLine: '5 boards',
    archivedLabel: 'Archived',
    members: [
      { id: 1, name: 'Alex Rivera' },
      { id: 2, name: 'Sam Lee' },
    ],
    assignable: [{ id: 9, name: 'Jo Park' }],
    canEdit: true,
    teamNameLabel: 'Team name',
    addMemberLabel: 'Add member',
    removeMemberLabel: 'Remove member',
    noMembersLabel: 'No members yet.',
    archiveLabel: 'Archive',
    restoreLabel: 'Restore',
    deleteLabel: 'Delete',
    deleteHint: 'Takes the roster and the board access with it.',
    addMemberSearchPlaceholder: 'Search members…',
    addMemberNoMatches: 'No matches.',
    onRename: vi.fn(),
    onArchive: vi.fn(),
    onRestore: vi.fn(),
    onDelete: vi.fn(),
    onAddMember: vi.fn(),
    onRemoveMember: vi.fn(),
    icon,
    addOpen: false,
    onAddOpenChange: vi.fn(),
    testID: 'team-3',
    ...overrides,
  };
}

/**
 * Plays `TeamsView`'s part: owns "is this card's picker open" and hands it
 * back down. See this file's own docblock.
 */
function CardHarness({ overrides }: { overrides: Partial<TeamCardProps> }): React.ReactElement {
  const [open, setOpen] = useState(false);

  return <TeamCard {...props(overrides)} addOpen={open} onAddOpenChange={setOpen} />;
}

function renderCard(overrides: Partial<TeamCardProps> = {}) {
  return render(<CardHarness overrides={overrides} />);
}

describe('the card', () => {
  it('draws the chips, the description and every member', () => {
    renderCard();

    expect(screen.getByText('2 members')).toBeTruthy();
    expect(screen.getByText('5 boards')).toBeTruthy();
    expect(screen.getByText('The launch crew.')).toBeTruthy();
    expect(screen.getByText('Alex Rivera')).toBeTruthy();
    expect(screen.getByText('Sam Lee')).toBeTruthy();
  });

  it('draws the archived chip only while archived', () => {
    const { rerender } = renderCard({ archived: false });

    expect(screen.queryByText('Archived')).toBeNull();

    rerender(<CardHarness overrides={{ archived: true }} />);

    expect(screen.getByText('Archived')).toBeTruthy();
  });

  it('draws the empty hint when there are no members', () => {
    renderCard({ members: [] });

    expect(screen.getByText('No members yet.')).toBeTruthy();
  });
});

describe('a viewer with canEdit false', () => {
  it('draws the name as plain text and no actions, no add-member and no per-member remove', () => {
    renderCard({ canEdit: false });

    expect(screen.getByText('Marketing')).toBeTruthy();
    expect(screen.queryByText('Archive')).toBeNull();
    expect(screen.queryByText('Add member')).toBeNull();
  });
});

describe('renaming', () => {
  it('does not call onRename on every keystroke', () => {
    const onRename = vi.fn();

    renderCard({ onRename });
    fireEvent.change(screen.getByDisplayValue('Marketing'), { target: { value: 'Marketing Team' } });

    expect(onRename).not.toHaveBeenCalled();
  });

  it('calls onRename with the typed text on blur', () => {
    const onRename = vi.fn();

    renderCard({ onRename });
    const field = screen.getByDisplayValue('Marketing');
    fireEvent.change(field, { target: { value: 'Marketing Team' } });
    fireEvent.blur(field);

    expect(onRename).toHaveBeenCalledWith('Marketing Team');
  });

  // Work surfaces page 14 fix batch, finding 2 — `team-admin.js`'s own
  // `renamed()`: "An empty name is not a rename, it is a slip. The old one
  // goes back." and "The unchanged name is not a write."
  it('posts nothing when the field is cleared to empty, and restores the old name on screen', () => {
    const onRename = vi.fn();

    renderCard({ name: 'Marketing', onRename });
    const field = screen.getByDisplayValue('Marketing');
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.blur(field);

    expect(onRename).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('Marketing')).toBeTruthy();
  });

  it('posts nothing when the field is blurred unchanged — a reader who tabbed through without editing', () => {
    const onRename = vi.fn();

    renderCard({ name: 'Marketing', onRename });
    const field = screen.getByDisplayValue('Marketing');
    fireEvent.focus(field);
    fireEvent.blur(field);

    expect(onRename).not.toHaveBeenCalled();
  });

  it('posts nothing a second time when Enter (onSubmitEditing) is immediately followed by blur', () => {
    const onRename = vi.fn();

    renderCard({ name: 'Marketing', onRename });
    const field = screen.getByDisplayValue('Marketing');
    fireEvent.change(field, { target: { value: 'Marketing Team' } });
    fireEvent.submit(field);
    fireEvent.blur(field);

    expect(onRename).toHaveBeenCalledTimes(1);
    expect(onRename).toHaveBeenCalledWith('Marketing Team');
  });

  it('an empty name typed after a successful quiet rename restores the LAST SAVED name, not the original prop', () => {
    const onRename = vi.fn();

    renderCard({ name: 'Marketing', onRename });
    const field = screen.getByDisplayValue('Marketing');

    // First rename succeeds — Teams.tsx is quiet on success, so `props.name`
    // never changes; this card's own last-committed name has to be what a
    // later empty revert lands on.
    fireEvent.change(field, { target: { value: 'Growth' } });
    fireEvent.blur(field);
    expect(onRename).toHaveBeenCalledWith('Growth');
    expect(screen.getByDisplayValue('Growth')).toBe(field);

    fireEvent.change(field, { target: { value: '' } });
    fireEvent.blur(field);

    expect(screen.getByDisplayValue('Growth')).toBeTruthy();
    expect(onRename).toHaveBeenCalledTimes(1);
  });
});

describe('archive, restore and delete', () => {
  it('offers archive on a live team and calls onArchive', () => {
    const onArchive = vi.fn();

    renderCard({ archived: false, onArchive });
    fireEvent.click(screen.getByLabelText('Archive'));

    expect(onArchive).toHaveBeenCalledTimes(1);
  });

  it('offers restore instead of archive on an archived team, and calls onRestore', () => {
    const onRestore = vi.fn();

    renderCard({ archived: true, onRestore });

    expect(screen.queryByLabelText('Archive')).toBeNull();
    fireEvent.click(screen.getByLabelText('Restore'));

    expect(onRestore).toHaveBeenCalledTimes(1);
  });

  it('calls onDelete unconditionally on press — no confirm inside this component', () => {
    const onDelete = vi.fn();

    renderCard({ onDelete });
    fireEvent.click(screen.getByLabelText('Delete'));

    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('draws real Font Awesome glyphs, not bare unicode — the archived-state twin swaps the glyph', () => {
    const { rerender } = renderCard({ archived: false });

    expect(screen.getByTestId('icon:fas fa-box-archive')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-trash')).toBeTruthy();
    expect(screen.queryByTestId('icon:fas fa-box-open')).toBeNull();

    rerender(<CardHarness overrides={{ archived: true }} />);

    expect(screen.getByTestId('icon:fas fa-box-open')).toBeTruthy();
    expect(screen.queryByTestId('icon:fas fa-box-archive')).toBeNull();
  });

  it('carries a tooltip via data-tip, not a native title', () => {
    renderCard();

    const archiveButton = screen.getByLabelText('Archive');

    expect(archiveButton.getAttribute('data-tip')).toBe('Archive');
    expect(archiveButton.getAttribute('title')).toBeNull();
  });

  it('keeps the delete tooltip (the full hint) different from the accessible name (the short verb)', () => {
    renderCard();

    const deleteButton = screen.getByLabelText('Delete');

    expect(deleteButton.getAttribute('data-tip')).toBe('Takes the roster and the board access with it.');
  });
});

describe('the roster', () => {
  it('calls onRemoveMember with the member id', () => {
    const onRemoveMember = vi.fn();

    renderCard({ onRemoveMember });
    fireEvent.click(screen.getAllByLabelText('Remove member')[0]);

    expect(onRemoveMember).toHaveBeenCalledWith(1);
  });

  // Work surfaces page 14 fix batch, finding 11 — `teams-body.blade.php:206`'s
  // `fas fa-xmark`, not a bare unicode ✕.
  it('draws a real Font Awesome glyph on the remove control, not a bare ✕', () => {
    renderCard();

    expect(screen.getAllByTestId('icon:fas fa-xmark').length).toBeGreaterThan(0);
    expect(screen.queryByText('✕')).toBeNull();
  });
});

// Work surfaces page 14 fix batch, finding 11 — `teams-body.blade.php:183,188`'s
// `fas fa-user`/`fas fa-table-columns` on the member/space chips.
describe('the count chips', () => {
  it('draws a person glyph on the member chip and a columns glyph on the space chip', () => {
    renderCard();

    expect(screen.getByTestId('icon:fas fa-user')).toBeTruthy();
    expect(screen.getByTestId('icon:fas fa-table-columns')).toBeTruthy();
  });
});

describe('the add-member picker', () => {
  it('opens on press and lists the assignable pool', () => {
    renderCard();

    fireEvent.click(screen.getByLabelText('Add member'));

    expect(screen.getByText('Jo Park')).toBeTruthy();
  });

  it('calls onAddMember on choice, with no separate save', () => {
    const onAddMember = vi.fn();

    renderCard({ onAddMember });
    fireEvent.click(screen.getByLabelText('Add member'));
    fireEvent.click(screen.getByText('Jo Park'));

    expect(onAddMember).toHaveBeenCalledWith(9);
    expect(screen.queryByText('Jo Park')).toBeNull();
  });

  // Work surfaces page 14 fix batch — the open state moved out of this file
  // so `TeamsView` can raise the grid item around the card at the same
  // moment. These two pin the contract that move created.
  it('reports the open state to the caller instead of keeping its own', () => {
    const onAddOpenChange = vi.fn();

    render(<TeamCard {...props({ addOpen: false, onAddOpenChange })} />);
    fireEvent.click(screen.getByLabelText('Add member'));

    expect(onAddOpenChange).toHaveBeenCalledWith(true);
    // Told it is closed, it stays closed — no state of its own to disagree with.
    expect(screen.queryByText('Jo Park')).toBeNull();
  });

  it('draws the list because the caller says it is open, with no press of its own', () => {
    render(<TeamCard {...props({ addOpen: true })} />);

    expect(screen.getByText('Jo Park')).toBeTruthy();
  });

  it('clears a stale search when the caller closes it — a close this card did not make', () => {
    const { rerender } = render(<TeamCard {...props({ addOpen: true })} />);
    fireEvent.change(screen.getByPlaceholderText('Search members…'), { target: { value: 'zzz' } });
    expect(screen.getByText('No matches.')).toBeTruthy();

    // `TeamsView` closes this card because another card's picker opened.
    rerender(<TeamCard {...props({ addOpen: false })} />);
    rerender(<TeamCard {...props({ addOpen: true })} />);

    expect(screen.getByText('Jo Park')).toBeTruthy();
    expect(screen.queryByText('No matches.')).toBeNull();
  });

  it('raises the card’s own zIndex while open — kept, and not sufficient alone (see TeamsView)', () => {
    renderCard();

    const card = screen.getByTestId('team-3');

    expect(card.style.zIndex).toBe('0');

    fireEvent.click(screen.getByLabelText('Add member'));

    expect(card.style.zIndex).toBe('30');
  });

  it('filters the assignable pool as the reader types', () => {
    renderCard({
          assignable: [
            { id: 9, name: 'Jo Park' },
            { id: 10, name: 'Priya Singh' },
          ],
        });

    fireEvent.click(screen.getByLabelText('Add member'));

    expect(screen.getByText('Jo Park')).toBeTruthy();
    expect(screen.getByText('Priya Singh')).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText('Search members…'), { target: { value: 'pri' } });

    expect(screen.queryByText('Jo Park')).toBeNull();
    expect(screen.getByText('Priya Singh')).toBeTruthy();
  });

  it('matches case-insensitively', () => {
    renderCard();

    fireEvent.click(screen.getByLabelText('Add member'));
    fireEvent.change(screen.getByPlaceholderText('Search members…'), { target: { value: 'JO' } });

    expect(screen.getByText('Jo Park')).toBeTruthy();
  });

  it('draws the no-matches line, and no rows, when nothing matches', () => {
    renderCard();

    fireEvent.click(screen.getByLabelText('Add member'));
    fireEvent.change(screen.getByPlaceholderText('Search members…'), { target: { value: 'zzz' } });

    expect(screen.getByText('No matches.')).toBeTruthy();
    expect(screen.queryByText('Jo Park')).toBeNull();
  });

  it('resets the search text once the popover closes, so reopening shows the full pool again', () => {
    renderCard();

    fireEvent.click(screen.getByLabelText('Add member'));
    fireEvent.change(screen.getByPlaceholderText('Search members…'), { target: { value: 'zzz' } });
    expect(screen.getByText('No matches.')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Add member')); // closes
    fireEvent.click(screen.getByLabelText('Add member')); // reopens

    expect(screen.getByText('Jo Park')).toBeTruthy();
    expect(screen.queryByText('No matches.')).toBeNull();
  });
});
