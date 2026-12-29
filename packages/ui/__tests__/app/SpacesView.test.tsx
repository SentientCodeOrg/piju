import { spaceNavigationLabels } from '../../space-navigation-labels';
/**
 * `SpacesView` — the `/spaces` grid, exercised the way the container
 * actually drives it: props and callbacks in, no transport, no Inertia. See
 * `../SpacesView.tsx`'s own docblock for what this batch draws (five things,
 * in Blade's own order) and what it reports rather than invents (the app
 * bar's own controls, `aria-current`'s missing primitive).
 */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SpacesView, spaceGridMetrics, type SpaceBand, type SpaceRow, type SpacesLabels, type SpaceSortTab, type SpacesViewProps } from '../../components/app/SpacesView';

const measurement = vi.hoisted(() => ({ resize: undefined as undefined | ((event: { nativeEvent: { layout: { width: number; height: number; x: number; y: number } } }) => void) }));
vi.mock('../../index', async original => {
  const real = await original<typeof import('../../index')>();
  return { ...real, View: ({ onLayout, ...props }: React.ComponentProps<typeof real.View>) => {
    if (props.testID === 'space-directory-layout') measurement.resize = onLayout;
    return <real.View {...props} onLayout={props.testID === 'space-directory-layout' ? undefined : onLayout} />;
  } };
});
function contentWidth(width: number) {
  act(() => measurement.resize?.({ nativeEvent: { layout: { width, height: 800, x: 0, y: 0 } } }));
}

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

function sortTabs(current: SpaceSortTab['key'] = 'team'): SpaceSortTab[] {
  return (['name', 'team', 'recent'] as const).map((key) => ({
    key,
    label: key === 'team' ? 'Team' : key === 'name' ? 'Name' : 'Recent',
    href: `/spaces?sort=${key}`,
    current: key === current,
  }));
}

function space(overrides: Partial<SpaceRow> = {}): SpaceRow {
  return {
    id: 1,
    name: 'Marketing site',
    description: '',
    href: '/spaces/1-marketing-site',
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

function defaultProps(overrides: Partial<SpacesViewProps> = {}): SpacesViewProps {
  return {
    navigationLabels: spaceNavigationLabels('en'),
    spaces: [space()],
    bands: null,
    sort: 'team',
    sortTabs: sortTabs(),
    search: '',
    clearHref: null,
    lens: null,
    empty: null,
    intro: 'A space is a board your team works from.',
    archivedNote: null,
    labels: labels(),
    icon,
    onOpen: vi.fn(),
    onSearch: vi.fn(),
    onSort: vi.fn(),
    onClearSearch: vi.fn(),
    onToggleArchive: vi.fn(),
    onRevokeTeam: vi.fn(),
    onAddToTeam: vi.fn(),
    onOpenIdentity: vi.fn(),
    onOpenSettings: vi.fn(),
    onOpenAccess: vi.fn(),
    onNewSpace: vi.fn(),
    onClearLens: vi.fn(),
    ...overrides,
  };
}

function draw(overrides: Partial<SpacesViewProps> = {}) {
  return render(<SpacesView {...defaultProps(overrides)} />);
}

describe('spaceGridMetrics', () => {
  it('one column, the full width, at exactly the floor', () => {
    expect(spaceGridMetrics(268)).toEqual({ columns: 1, tile: 268 });
  });

  it('two columns once two floors and the gap between them fit', () => {
    expect(spaceGridMetrics(550.4)).toEqual({ columns: 2, tile: 268 });
  });
});

describe('the intro', () => {
  it('is drawn when there are spaces', () => {
    draw({ spaces: [space()], intro: 'A space is a board your team works from.' });

    expect(screen.getByTestId('spaces-intro')).toBeTruthy();
    expect(screen.getByText('A space is a board your team works from.')).toBeTruthy();
  });

  it('is not drawn when spaces is empty', () => {
    draw({ spaces: [], empty: { title: 'No spaces yet.', hint: 'Make your first board.' } });

    expect(screen.queryByTestId('spaces-intro')).toBeNull();
  });
});

describe('the two empty states', () => {
  it('draws the blank-slate sentence, with its hint, when the account has none', () => {
    draw({ spaces: [], empty: { title: 'No spaces yet.', hint: 'Make your first board.' } });

    expect(screen.getByTestId('spaces-empty-title').textContent).toBe('No spaces yet.');
    expect(screen.getByTestId('spaces-empty-hint').textContent).toBe('Make your first board.');
  });

  it('draws a different sentence, with no hint, when a search matches nothing', () => {
    draw({ spaces: [], search: 'zzz', empty: { title: 'Nothing matches your search.', hint: null } });

    expect(screen.getByTestId('spaces-empty-title').textContent).toBe('Nothing matches your search.');
    expect(screen.queryByTestId('spaces-empty-hint')).toBeNull();
  });

  it('the two empty sentences are not the same text', () => {
    const { unmount } = draw({ spaces: [], empty: { title: 'No spaces yet.', hint: 'Make your first board.' } });
    const blank = screen.getByTestId('spaces-empty-title').textContent;

    unmount();

    draw({ spaces: [], search: 'zzz', empty: { title: 'Nothing matches your search.', hint: null } });
    const narrowed = screen.getByTestId('spaces-empty-title').textContent;

    expect(blank).not.toBe(narrowed);
  });
});

describe('compact directory', () => {
  it('lists each space once with its workspace, count, pin and settings', () => {
    const onOpen = vi.fn(), onPin = vi.fn(), onOpenSettings = vi.fn();
    draw({ spaces: [space({ workspace: 'Studio', taskCount: 3, pinned: true })], onOpen, onPin, onOpenSettings });
    expect(screen.getByText('Studio')).toBeTruthy();
    expect(screen.getByText('3 open')).toBeTruthy();
    fireEvent.click(screen.getByText('Marketing site'));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    fireEvent.click(screen.getByRole('button', { name: /Take this space/ }));
    expect(onPin).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    fireEvent.click(screen.getByRole('button', { name: /Settings: Marketing/ }));
    expect(onOpenSettings).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    expect(screen.queryByText('Private — chosen people only')).toBeNull();
  });
  it('does not offer settings to a viewer', () => {
    draw({ spaces: [space({ canManage: false })] });
    expect(screen.queryByRole('button', { name: /Settings:/ })).toBeNull();
  });
});

describe('the toolbar search', () => {
  it('calls onSearch with what was typed, on Enter', () => {
    const onSearch = vi.fn();

    draw({ onSearch });

    const field = screen.getByTestId('spaces-search-input');

    fireEvent.change(field, { target: { value: 'launch' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(onSearch).toHaveBeenCalledWith('launch');
  });

  it('draws no clear link when clearHref is null', () => {
    draw({ clearHref: null });

    expect(screen.queryByTestId('spaces-search-clear')).toBeNull();
  });

  it('draws the clear link and calls onClearSearch when pressed', () => {
    const onClearSearch = vi.fn();

    draw({ clearHref: '/spaces', onClearSearch });

    fireEvent.click(screen.getByTestId('spaces-search-clear'));

    expect(onClearSearch).toHaveBeenCalled();
  });

  // Fixer round — a remount that clears the NATIVE input without resetting
  // `SearchField`'s own `draft` state used to leave a stale value behind. This
  // deliberately never types into the box — typing first is what repaired
  // `draft` and hid the bug in every other test in this file.
  it('a search that narrows then clears does not come back on an untouched Enter', () => {
    const onSearch = vi.fn();

    const { rerender } = draw({ search: 'roadmap', clearHref: '/spaces', onSearch });

    // The container's own round trip after the ✕ is pressed: a fresh
    // `search` prop, no typing involved.
    rerender(<SpacesView {...defaultProps({ search: '', clearHref: null, onSearch })} />);

    expect((screen.getByTestId('spaces-search-input') as HTMLInputElement).value).toBe('');

    fireEvent.keyDown(screen.getByTestId('spaces-search-input'), { key: 'Enter' });

    expect(onSearch).toHaveBeenCalledWith('');
    expect(onSearch).not.toHaveBeenCalledWith('roadmap');
  });
});

describe('the sort tabs', () => {
  it('marks the current tab selected and aria-current="page" (packages/ui now ports it — see the component docblock) and calls onSort with the whole tab', () => {
    const onSort = vi.fn();

    draw({ sortTabs: sortTabs('name'), onSort });

    expect(screen.getByTestId('spaces-sort-tab-name').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('spaces-sort-tab-name').getAttribute('aria-current')).toBe('page');
    expect(screen.getByTestId('spaces-sort-tab-team').getAttribute('aria-selected')).toBe('false');
    expect(screen.getByTestId('spaces-sort-tab-team').getAttribute('aria-current')).toBeNull();

    fireEvent.click(screen.getByTestId('spaces-sort-tab-recent'));

    expect(onSort).toHaveBeenCalledWith(sortTabs('name')[2]);
  });
});

describe('the archived note', () => {
  it('is not drawn when null', () => {
    draw({ archivedNote: null });

    expect(screen.queryByTestId('spaces-archived-note')).toBeNull();
  });

  it('is drawn when the server sent one', () => {
    draw({ archivedNote: '3 archived spaces' });

    expect(screen.getByText('3 archived spaces')).toBeTruthy();
  });
});

describe('the lens note', () => {
  it('is not drawn when null', () => {
    draw({ lens: null });

    expect(screen.queryByTestId('spaces-lens-note')).toBeNull();
  });

  it('is drawn and its clear link calls onClearLens', () => {
    const onClearLens = vi.fn();

    draw({ lens: { note: 'Looking at Northwind only.', clearLabel: 'Show every workspace', clearHref: '/spaces?workspace=all' }, onClearLens });

    expect(screen.getByText('Looking at Northwind only.')).toBeTruthy();

    fireEvent.click(screen.getByTestId('lens-note-clear'));

    expect(onClearLens).toHaveBeenCalled();
  });
});

it('restores team headings and intersects each group with inline filters', () => {
  draw({ sort: 'team', spaces: [space({ id: 1, name: 'Launch', pinned: true }), space({ id: 2, name: 'Docs' })],
    recentKeys: ['3:2', 'missing:9'], bands: [
      { key: '10', title: 'Engineering', workspace: 'North', spaceIds: [1] },
      { key: '11', title: 'Design', workspace: 'South', spaceIds: [2] },
    ] });
  expect(screen.getAllByRole('heading').map(node => node.textContent)).toEqual(['Engineering', 'Design']);
  fireEvent.click(screen.getByRole('tab', { name: 'Pinned' }));
  expect(screen.getByRole('heading', { name: 'Engineering' })).toBeTruthy();
  expect(screen.queryByText('Docs')).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Design' })).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Recently visited' }));
  expect(screen.getByRole('heading', { name: 'Design' })).toBeTruthy();
  expect(screen.queryByText('Launch')).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'All spaces' }));
  expect(screen.getAllByRole('heading')).toHaveLength(2);
});

it('keeps recent shortcuts independent of directory search, includes pins, and limits the initial list to eight', () => {
  const recent = Array.from({ length: 10 }, (_, i) => ({ key: `3:${20 - i}`, id: 20 - i, tenantId: 3,
    name: `Recent ${20 - i}`, workspace: 'Studio', pinned: i === 0, taskCount: 4,
    face: { kind: 'emoji' as const, emoji: '🌱', class: 'fas fa-leaf', url: null } }));
  const onOpenRecent = vi.fn();
  const props = defaultProps({ recentSpaces: recent, onOpenRecent, spaces: [space({ name: 'Found result' })], search: 'Found' });
  const { rerender } = render(<SpacesView {...props} />);
  contentWidth(1100);
  const left = within(screen.getByTestId('spaces-recent-column'));
  const right = within(screen.getByTestId('spaces-directory-column'));
  expect(left.getAllByTestId(/^space-shortcut-/).map(row => within(row).getByText(/^Recent/).textContent)).toEqual(recent.slice(0, 8).map(row => row.name));
  expect(left.queryByText('4 open')).toBeNull();
  expect(left.queryByRole('button', { name: /Settings|Access/ })).toBeNull();
  expect(right.getByText('Found result')).toBeTruthy();
  expect(right.getByRole('searchbox', { name: 'Search all spaces…' })).toBeTruthy();
  expect(screen.queryByRole('tab', { name: 'Pinned' })).toBeNull();
  fireEvent.click(left.getByRole('button', { name: 'Recent 20 · Studio' }));
  expect(onOpenRecent).toHaveBeenCalledWith(recent[0]);
  fireEvent.click(left.getByRole('button', { name: 'Show 2 more' }));
  expect(left.getAllByTestId(/^space-shortcut-/)).toHaveLength(10);
  rerender(<SpacesView {...props} search="no result" spaces={[]} empty={{ title: 'Nothing matches', hint: null }} />);
  expect(left.getByText('Recent 20')).toBeTruthy();
  expect(right.getByText('Nothing matches')).toBeTruthy();
  contentWidth(900);
  expect(screen.queryByTestId('spaces-recent-column')).toBeNull();
  expect(screen.getByRole('tab', { name: 'Recently visited' })).toBeTruthy();
});

it('shows a helpful empty history and always draws all results when switching from narrow filters to the wide directory', () => {
  draw({ spaces: [space({ pinned: false })], recentSpaces: [] });
  fireEvent.click(screen.getByRole('tab', { name: 'Pinned' }));
  expect(screen.queryByText('Marketing site')).toBeNull();
  contentWidth(960);
  expect(screen.getByText('Spaces you open will appear here.')).toBeTruthy();
  expect(screen.getByText('Marketing site')).toBeTruthy();
});
