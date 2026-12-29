/**
 * `SpaceCard` — one board on the `/spaces` grid, exercised the way the
 * container actually drives it: props and callbacks in, no transport. See
 * `../SpaceCard.tsx`'s own docblock for what this batch reports rather than
 * builds (the icon/audience-chip affordances, the flat top hairline).
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SpaceCard, type SpaceCardProps } from '../../components/app/SpaceCard';
import type { SpaceRow, SpacesLabels, SpaceTeamChip } from '../../components/app/SpacesView';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function labels(): SpacesLabels {
  return {
    searchPlaceholder: 'Search spaces',
    searchGo: 'Search',
    clear: 'Clear',
    sort: 'Sort',
    newSpace: 'New space',
    manageTeams: 'Manage teams',
    addToTeam: 'Add to team',
    revokeTeam: 'Remove from team',
    access: 'Access',
    workspace: 'Workspace',
    editSpace: 'Edit space',
    settings: 'Settings',
    templates: 'Templates',
    useTemplate: 'Use template',
    renameTemplate: 'Rename',
    deleteTemplate: 'Delete',
    deleteTemplateConfirm: 'Delete this template?',
    templateDeleted: 'Template deleted.',
    saveFailed: 'The change could not be saved.',
  };
}

function team(overrides: Partial<SpaceTeamChip> = {}): SpaceTeamChip {
  return {
    teamId: 1,
    name: 'Marketing',
    roleLabel: 'Editor',
    ...overrides,
  };
}

function space(overrides: Partial<SpaceRow> = {}): SpaceRow {
  return {
    id: 7,
    name: 'Marketing site',
    description: '',
    href: '/spaces/7-marketing-site',
    face: { kind: 'class', class: 'fas fa-table-columns', emoji: null, url: null },
    color: null,
    visibilityLabel: 'Private — chosen people only',
    visibilityGlyph: 'fas fa-lock',
    workspace: null,
    workspaceId: 3,
    teams: [],
    canManage: true,
    archived: false,
    archivedLabel: null,
    canFile: true,
    ...overrides,
  };
}

function defaultProps(overrides: Partial<SpaceCardProps> = {}): SpaceCardProps {
  return {
    space: space(),
    labels: labels(),
    icon,
    onOpen: vi.fn(),
    onRevokeTeam: vi.fn(),
    onAddToTeam: vi.fn(),
    onOpenIdentity: vi.fn(),
    onOpenSettings: vi.fn(),
    onOpenAccess: vi.fn(),
    ...overrides,
  };
}

function draw(overrides: Partial<SpaceCardProps> = {}) {
  return render(<SpaceCard {...defaultProps(overrides)} />);
}

describe('the name', () => {
  it('draws the board name and calls onOpen with the whole row when pressed', () => {
    const onOpen = vi.fn();
    const row = space({ id: 42, name: 'Launch plan' });

    draw({ space: row, onOpen });

    fireEvent.click(screen.getByTestId('space-card-name'));

    expect(onOpen).toHaveBeenCalledWith(row);
  });

  it('carries a stable per-space testID', () => {
    draw({ space: space({ id: 99 }) });

    expect(screen.getByTestId('space-card-99')).toBeTruthy();
  });
});

describe('the face', () => {
  it('draws the glyph via icon() for a class-kind face', () => {
    draw({ space: space({ face: { kind: 'class', class: 'fas fa-rocket', emoji: null, url: null } }) });

    expect(screen.getByTestId('icon:fas fa-rocket')).toBeTruthy();
  });

  it('draws the emoji directly for an emoji-kind face', () => {
    draw({ space: space({ face: { kind: 'emoji', class: 'fas fa-table-columns', emoji: '🚀', url: null } }) });

    expect(screen.getByText('🚀')).toBeTruthy();
  });

  it('draws an <Image> for a picture-kind face', () => {
    draw({ space: space({ face: { kind: 'image', class: 'fas fa-table-columns', emoji: null, url: 'https://cdn.test/logo.png' } }) });

    expect(screen.getByTestId('space-card-face-image')).toBeTruthy();
  });
});

describe('visibility and workspace', () => {
  it('draws the visibility label as plain text, not a button', () => {
    draw({ space: space({ visibilityLabel: 'Everyone in the workspace' }) });

    expect(screen.getByText('Everyone in the workspace')).toBeTruthy();
  });

  it('draws no workspace chip when the reader is in one workspace', () => {
    draw({ space: space({ workspace: null }) });

    expect(screen.queryByTestId('space-card-workspace-chip')).toBeNull();
  });

  it('draws the workspace chip when named', () => {
    draw({ space: space({ workspace: 'Northwind' }) });

    expect(screen.getByTestId('space-card-workspace-chip')).toBeTruthy();
    expect(screen.getByText('Northwind')).toBeTruthy();
  });
});

describe('archived', () => {
  it('draws no archived chip on a live board', () => {
    draw({ space: space({ archived: false, archivedLabel: null }) });

    expect(screen.queryByTestId('space-card-archived-chip')).toBeNull();
  });

  it('draws its chip when archived', () => {
    draw({ space: space({ archived: true, archivedLabel: 'Archived' }) });

    expect(screen.getByTestId('space-card-archived-chip')).toBeTruthy();
    expect(screen.getByText('Archived')).toBeTruthy();
  });
});

describe('team chips', () => {
  /**
   * ⚠️ THE ROLE MOVED FROM `title` INTO THE UIKIT TIP, WITH THE NAME. The chip
   * truncates now — this product has a team called "Operations, facilities and
   * the people who keep the lights on" — so the full name has to be reachable
   * on hover, and UIkit takes over the `title` attribute of anything it
   * decorates. One tip carries both rather than losing either.
   */
  it('draws one chip per team, naming the team and its role on hover', () => {
    draw({
      space: space({
        teams: [team({ teamId: 1, name: 'Marketing' }), team({ teamId: 2, name: 'Design', roleLabel: 'Viewer' })],
      }),
    });

    expect(screen.getByTestId('space-card-team-chip-1')).toBeTruthy();

    expect(screen.getByTestId('space-card-team-chip-2').getAttribute('data-tip')).toBe('Design · Viewer');
  });

  /**
   * The reported defect: a long board name ran off the card and drew over the
   * card beside it. `numberOfLines` was always on the text — what was missing
   * is that its wrapper is a `View`, and a `View` is `flex-shrink: 0`.
   */
  it('cuts a long name and offers it in full on hover', () => {
    const long = 'Facilities, the Zürich office and everything that keeps it running';

    draw({ space: space({ name: long }) });

    const box = screen.getByTestId('space-card-name');

    expect(box.getAttribute('data-tip')).toBe(long);
    expect(box.style.flexShrink).toBe('1');
    expect(box.style.minWidth).toBe('0px');
  });

  it('the revoke ✕ calls back with the space and the right team id', () => {
    const onRevokeTeam = vi.fn();
    const row = space({ canFile: true, teams: [team({ teamId: 1 }), team({ teamId: 2 })] });

    draw({ space: row, onRevokeTeam });

    fireEvent.click(screen.getByTestId('space-card-revoke-team-2'));

    expect(onRevokeTeam).toHaveBeenCalledWith(row, 2);
  });

  it('draws no revoke ✕ when the reader may not file this board', () => {
    draw({ space: space({ canFile: false, teams: [team({ teamId: 1 })] }) });

    expect(screen.queryByTestId('space-card-revoke-team-1')).toBeNull();
  });
});

describe('"Add to team"', () => {
  it('is drawn and calls back with the row when canFile is true', () => {
    const onAddToTeam = vi.fn();
    const row = space({ canFile: true });

    draw({ space: row, onAddToTeam });

    fireEvent.click(screen.getByTestId('space-card-add-to-team'));

    expect(onAddToTeam).toHaveBeenCalledWith(row);
  });

  it('draws nothing when canFile is false', () => {
    draw({ space: space({ canFile: false }) });

    expect(screen.queryByTestId('space-card-add-to-team')).toBeNull();
  });
});

// Fixer round — queue §B1. The face tile and the visibility chip lost the
// button Blade drew wherever the reader may manage the board; both are back.
describe('the face tile', () => {
  it('is a button that calls onOpenIdentity with the row when canManage is true', () => {
    const onOpenIdentity = vi.fn();
    const row = space({ canManage: true });

    draw({ space: row, onOpenIdentity });

    fireEvent.click(screen.getByTestId('space-card-face'));

    expect(onOpenIdentity).toHaveBeenCalledWith(row);
  });

  it('is a plain, non-interactive tile when canManage is false', () => {
    const onOpenIdentity = vi.fn();

    draw({ space: space({ canManage: false }), onOpenIdentity });

    fireEvent.click(screen.getByTestId('space-card-face'));

    expect(onOpenIdentity).not.toHaveBeenCalled();
  });
});

it('opens space settings separately from the identity editor', () => {
  const row = space();
  const onOpenIdentity = vi.fn();
  const onOpenSettings = vi.fn();
  draw({ space: row, onOpenIdentity, onOpenSettings });

  fireEvent.click(screen.getByTestId('space-card-settings'));
  expect(onOpenSettings).toHaveBeenCalledWith(row);
  expect(onOpenIdentity).not.toHaveBeenCalled();

  fireEvent.click(screen.getByTestId('space-card-face'));
  expect(onOpenIdentity).toHaveBeenCalledWith(row);
});

describe('the visibility chip', () => {
  it('is a button that calls onOpenAccess with the row when canFile is true', () => {
    const onOpenAccess = vi.fn();
    const row = space({ canFile: true });

    draw({ space: row, onOpenAccess });

    fireEvent.click(screen.getByTestId('space-card-visibility'));

    expect(onOpenAccess).toHaveBeenCalledWith(row);
  });

  it('is a plain, non-interactive chip when canFile is false', () => {
    const onOpenAccess = vi.fn();

    draw({ space: space({ canFile: false }), onOpenAccess });

    fireEvent.click(screen.getByTestId('space-card-visibility'));

    expect(onOpenAccess).not.toHaveBeenCalled();
  });
});

describe('the description', () => {
  it('is drawn when present', () => {
    draw({ space: space({ description: 'Where the launch work lives.' }) });

    expect(screen.getByTestId('space-card-description')).toBeTruthy();
  });

  it('is not drawn when empty', () => {
    draw({ space: space({ description: '' }) });

    expect(screen.queryByTestId('space-card-description')).toBeNull();
  });
});
