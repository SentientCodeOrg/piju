/**
 * The bits of the Spaces screen the server cannot decide: that a sort tab,
 * the archive toggle, the search box's own Enter and the lens's clear link
 * are all `router.visit(href, { preserveState: true, preserveScroll: true })`
 * — never `router.reload()`; that the search field's Enter is intercepted
 * into that same visit rather than a native GET (there is no `<form>` at all
 * — `SpacesView`'s `SearchField` is a bare `TextInput`, so this is proved by
 * driving `onSubmitEditing` rather than a submit event); that a team chip's
 * ✕ posts `{team_id}` to the card's OWN url (`:space` substituted); and that
 * the create dialog's host is wired with `writes.create`/`createOptions` and
 * opened by "New space".
 *
 * ⚠️ FIXER ROUND — "opening a board" IS THE ONE TEST THAT DID NOT EXIST.
 * `space.href` is a Blade destination (`SpaceController::show()`), and this
 * asserts `onOpen` is `window.location.assign()`, never `router.visit()` —
 * the bug that opened Inertia's own error dialog instead of the board. See
 * `Spaces.tsx`'s own docblock.
 *
 * ⚠️ THE BAR'S ANCHORS ARE PUT IN THE DOCUMENT BY HAND, as `Files.test.tsx`
 * does — `AppBarPage` portals into them.
 *
 * ⚠️ `SpaceCreateHost` IS MOCKED. Its own contract — the `createOptions`
 * fetch, the keyed remount, the create POST and its `skipped`/refusal
 * handling — has its own test file
 * (`web/app/spaces/__tests__/SpaceCreateHost.test.tsx`); here it is a stand-in
 * this file drives directly, so a test can assert it was wired with this
 * container's `createHref`/`createOptions`/`title`/`open` without dragging
 * that whole async subtree into every test in this file — the same trade
 * `Files.test.tsx` makes for `MastHost`.
 *
 * ⚠️ `SpacesView`/`SpaceCard` ARE **NOT** MOCKED — the sort/search/archive/
 * revoke wiring goes through the real tree so what is actually proved is the
 * wiring between `SpaceCard`'s own `onRevokeTeam`/`SpacesView`'s own
 * `onSearch`/`onSort` and this container's callbacks.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { visit } = vi.hoisted(() => ({ visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { visit }, usePage: () => ({ props: {} }) }));

// ⚠️ `upload` AS WELL AS `post` — the identity popover's picture half imports
// it, and a mock factory that omits an export leaves the real module's name
// bound to `undefined` rather than failing loudly at import.
const { post, upload } = vi.hoisted(() => ({ post: vi.fn(), upload: vi.fn() }));

vi.mock('../../../write', () => ({ post, upload }));

const { flash } = vi.hoisted(() => ({ flash: vi.fn() }));

vi.mock('../../../seams', () => ({ flash }));

vi.mock('../../../app/spaces/SpaceCreateHost', () => ({
  SpaceCreateHost: (props: {
    open: boolean;
    title: string;
    createHref: string;
    createOptions: unknown;
    initialTemplateId?: number | null;
  }) => (
    <div
      data-testid="space-create-host-stub"
      data-open={props.open ? '1' : '0'}
      data-title={props.title}
      data-create-href={props.createHref}
      data-options={props.createOptions === undefined ? 'undefined' : 'defined'}
      data-template-id={props.initialTemplateId == null ? '' : String(props.initialTemplateId)}
    />
  ),
}));

import Spaces from '../Spaces';
import type { SpaceBand, SpaceRow, SpacesArchive, SpacesEmpty, SpacesLabels, SpacesLens, SpaceSort, SpaceSortTab, SpacesWrites } from '@piju/ui/components/app/index';

const LABELS: SpacesLabels = {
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

const WRITES: SpacesWrites = {
  create: '/spaces',
  createOptions: '/spaces/new',
  grantTeam: '/spaces/:space/teams',
  revokeTeam: '/spaces/:space/teams/remove',
  updateSpace: '/spaces/:space/update',
  spaceIcon: '/spaces/:space/icon',
  spaceIconRemove: '/spaces/:space/icon/remove',
  visibility: '/spaces/:space/visibility',
  members: '/spaces/:space/members',
  membersRemove: '/spaces/:space/members/remove',
  updateTemplate: '/workspace/templates/:id/update',
  deleteTemplate: '/workspace/templates/:id/delete',
};

/** `SpaceMast::labels()` — only the keys `IdentityEditor` reads are asserted on. */
const IDENTITY_LABELS = {
  iconAndColour: 'Icon and colour',
  spaceName: 'Name',
  spaceDescription: 'Description',
  descriptionPlaceholder: 'What is this board for?',
  colour: 'Colour',
  colourCustom: 'Custom',
  icon: 'Icon',
  faceIcon: 'Icon',
  faceEmoji: 'Emoji',
  facePicture: 'Picture',
  emojiOwn: 'Your own',
  emojiNone: 'None',
  search: 'Search',
  searchNone: 'Nothing matches',
  pictureChoose: 'Choose a picture',
  pictureRemove: 'Remove',
  save: 'Save',
  saveFailed: 'The change could not be saved.',
} as unknown as React.ComponentProps<typeof Spaces>['identityLabels'];

/** `SpaceMast::identityCatalogue()` — the one bundle every card's editor shares. */
const CATALOGUE: React.ComponentProps<typeof Spaces>['identityCatalogue'] = {
  colours: [{ key: 'indigo', hex: '#667eea', label: 'Indigo' }],
  icons: [{ group: 'basic', label: 'Basic', choices: [{ key: 'rocket', class: 'fas fa-rocket', label: 'Rocket' }] }],
  emoji: [{ group: 'faces', label: 'Faces', choices: ['🚀'] }],
  picture: { accept: 'image/png,image/jpeg', maxMb: 1, px: 256, hint: 'PNG or JPEG, up to 1 MB.' },
};

/**
 * One card's roster, as `SpacesScreen::accessFor()` answers it.
 *
 * ⚠️ `addMemberRoles` IS DELIBERATELY A DIFFERENT ORDER FROM `memberRoles` —
 * editor first against owner first. That is not tidiness: seeding the add row
 * from the owner-first list is how this product once granted OWNERSHIP of a
 * board to anyone added with an untouched picker.
 */
const ACCESS: NonNullable<React.ComponentProps<typeof Spaces>['access']> = {
  spaceId: 7,
  spaceUrl: '/spaces/7-marketing-site',
  manageHref: '/spaces/7-marketing-site/settings#tasks-publish-url',
  canManage: true,
  visibility: {
    value: 'private',
    choices: [
      { value: 'private', label: 'Private' },
      { value: 'team', label: 'Team' },
    ],
  },
  members: [
    { id: 9, name: 'Ada Owner', initials: 'AO', avatar: null, role: 'owner', roleLabel: 'Owner', locked: true },
  ],
  teams: [{ id: 3, name: 'Design', initials: 'D', role: 'editor', roleLabel: 'Editor' }],
  assignable: [{ id: 12, name: 'Grace Viewer', initials: 'GV', avatar: null }],
  grantableTeams: [{ id: 8, name: 'Support', initials: 'S' }],
  memberRoles: [
    { value: 'owner', label: 'Owner' },
    { value: 'editor', label: 'Editor' },
  ],
  addMemberRoles: [
    { value: 'editor', label: 'Editor' },
    { value: 'owner', label: 'Owner' },
  ],
  teamRoles: [{ value: 'editor', label: 'Editor' }],
  empty: { members: 'Nobody yet.', teams: 'No teams yet.' },
  lockedNote: 'The last owner cannot be removed.',
  labels: {
    addMember: 'Add a person',
    addTeam: 'Add a team',
    role: 'Role',
    add: 'Add',
    removeMember: 'Remove',
    revokeTeam: 'Remove from team',
  },
};

const FILING: React.ComponentProps<typeof Spaces>['filing'] = {
  roles: [
    { value: 'editor', label: 'Editor' },
    { value: 'commenter', label: 'Commenter' },
    { value: 'viewer', label: 'Viewer' },
  ],
  labels: {
    title: 'Add to team',
    teams: 'Teams',
    addTeam: 'Add a team',
    role: 'Role',
    add: 'Add',
    manageTeams: 'Manage teams',
    noTeamsHere: 'This workspace has no teams yet.',
    everyTeamAlready: 'This board is already under every team.',
  },
  manageTeamsHref: { '3': '/workspace/teams?workspace=3' },
};

function sortTabs(current: SpaceSort = 'team'): SpaceSortTab[] {
  return (['team', 'name', 'recent'] as const).map((key) => ({
    key,
    label: key === 'team' ? 'Team' : key === 'name' ? 'Name' : 'Recent',
    href: `/spaces?sort=${key}`,
    current: key === current,
  }));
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
    teams: [{ teamId: 3, name: 'Design', roleLabel: 'Editor' }],
    canManage: true,
    archived: false,
    archivedLabel: null,
    canFile: true,
    ...overrides,
  };
}

function screenProps(overrides: Partial<React.ComponentProps<typeof Spaces>> = {}): React.ComponentProps<typeof Spaces> {
  return {
    title: 'Spaces',
    url: '/spaces',
    flash: null,
    appShell: true,
    bodyClass: 'tasks-page',
    spaces: [space()],
    bands: null as SpaceBand[] | null,
    countChip: '1 space',
    sort: 'team',
    sortTabs: sortTabs(),
    search: '',
    clearHref: null,
    archive: { showing: false, label: 'Show archived', href: '/spaces?archived=1', count: 0 } as SpacesArchive,
    lens: null as SpacesLens | null,
    canCreate: true,
    manageTeamsHref: '/workspace/teams',
    empty: null as SpacesEmpty | null,
    intro: 'A space is a board your team works from.',
    archivedNote: null,
    writes: WRITES,
    labels: LABELS,
    grantableTeams: { '3': [{ id: 3, name: 'Design' }, { id: 8, name: 'Support' }] },
    identityLabels: IDENTITY_LABELS,
    filing: FILING,
    createOptions: undefined,
    ...overrides,
  };
}

function draw(overrides: Partial<React.ComponentProps<typeof Spaces>> = {}): ReturnType<typeof render> {
  return render(<Spaces {...screenProps(overrides)} />);
}

beforeEach(() => {
  document.body.innerHTML =
    '<div class="app-bar-lead"><span id="app-bar-page" data-app-bar-page></span></div>' +
    '<div id="app-bar-page-actions" data-app-bar-page-actions></div>';

  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { ...window.location, href: 'https://piju.test/spaces', assign: vi.fn() },
  });

  visit.mockClear();
  post.mockReset();
  upload.mockReset();
  flash.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the page shell', () => {
  // Fixer round — queue §G1. `body.app .tasks-shell--page` zeroes its own
  // padding on purpose; the real gutter is `.tasks-pane`'s, the same wrapper
  // `Files.tsx`/`Activity.tsx` already use. No `.tasks-pane` here left every
  // block flush against the rail and 20px too high.
  it('wraps SpacesView in .tasks-pane.tasks-pane--stack, inside .tasks-shell.tasks-shell--page', () => {
    const { container } = draw();

    const surface = screen.getByTestId('spaces-surface');

    expect(surface.className).toContain('tasks-shell');
    expect(surface.className).toContain('tasks-shell--page');

    const pane = container.querySelector('.tasks-pane');

    expect(pane).not.toBeNull();
    expect(pane?.className).toContain('tasks-pane--stack');
    expect(pane?.contains(screen.getByTestId('spaces-view'))).toBe(true);
  });
});

describe('opening a board', () => {
  it('pressing the card\'s own name is window.location.assign(space.href), never a router.visit — space.href is a Blade destination', () => {
    draw();

    fireEvent.click(screen.getByText('Marketing site'));

    expect(window.location.assign).toHaveBeenCalledWith('/spaces/7-marketing-site');
    expect(visit).not.toHaveBeenCalled();
  });
});

describe('the sort tabs', () => {
  it('visits the tab\'s own href, preserving state and scroll', () => {
    draw();

    fireEvent.click(screen.getByTestId('spaces-sort-tab-name'));

    expect(visit).toHaveBeenCalledWith('/spaces?sort=name', { preserveState: true, preserveScroll: true });
  });
});

describe('the search field', () => {
  it('intercepts Enter into a preserveState visit rather than a native GET — there is no <form> to submit', () => {
    draw();

    fireEvent.change(screen.getByTestId('spaces-search-input'), { target: { value: 'launch' } });
    fireEvent.keyDown(screen.getByTestId('spaces-search-input'), { key: 'Enter' });

    expect(visit).toHaveBeenCalledWith('/spaces?q=launch', { preserveState: true, preserveScroll: true });
  });

  it('preserves whatever is already in the address bar\'s own query besides q', () => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { ...window.location, href: 'https://piju.test/spaces?sort=name&archived=1' },
    });

    draw({ sort: 'name', search: '' });

    fireEvent.change(screen.getByTestId('spaces-search-input'), { target: { value: 'contract' } });
    fireEvent.keyDown(screen.getByTestId('spaces-search-input'), { key: 'Enter' });

    const [href] = visit.mock.calls[0] as [string];
    const params = new URLSearchParams(href.split('?')[1]);

    expect(params.get('q')).toBe('contract');
    expect(params.get('sort')).toBe('name');
    expect(params.get('archived')).toBe('1');
  });
});

describe('the templates drawer', () => {
  const TEMPLATES = [{ id: 4, name: 'Sprint board', description: 'Three lists', can_manage: true, parts: [] }];

  it('draws no shelf and no toggle when the workspace has no templates', () => {
    draw();

    expect(screen.queryByTestId('spaces-templates')).toBeNull();
    expect(screen.queryByTestId('spaces-templates-toggle')).toBeNull();
  });

  it('keeps the shelf closed until the header toggle is pressed, and closes it again', () => {
    draw({ templates: TEMPLATES });

    const toggle = screen.getByTestId('spaces-templates-toggle');

    expect(screen.queryByTestId('spaces-templates')).toBeNull();
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(toggle);

    expect(screen.getByTestId('spaces-template-4')).toBeTruthy();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(toggle);

    expect(screen.queryByTestId('spaces-templates')).toBeNull();
  });

  it('opens the create dialog with the row\'s id when Use template is pressed', () => {
    draw({ templates: TEMPLATES });

    fireEvent.click(screen.getByTestId('spaces-templates-toggle'));
    fireEvent.click(screen.getByTestId('spaces-template-use-4'));

    const stub = screen.getByTestId('space-create-host-stub');

    expect(stub.getAttribute('data-open')).toBe('1');
    expect(stub.getAttribute('data-template-id')).toBe('4');
  });

  it('groups by workspace title when rows carry workspace labels', () => {
    draw({
      templates: [
        { id: 1, name: 'A', description: null, can_manage: false, parts: [], workspace_id: 10, workspace: 'Acme' },
        { id: 2, name: 'B', description: null, can_manage: false, parts: [], workspace_id: 10, workspace: 'Acme' },
        { id: 3, name: 'C', description: null, can_manage: false, parts: [], workspace_id: 20, workspace: 'Beta' },
      ],
    });

    fireEvent.click(screen.getByTestId('spaces-templates-toggle'));

    expect(screen.getByTestId('spaces-templates-workspace-10').textContent).toContain('Acme');
    expect(screen.getByTestId('spaces-templates-workspace-20').textContent).toContain('Beta');
    expect(screen.getByTestId('spaces-template-1')).toBeTruthy();
    expect(screen.getByTestId('spaces-template-3')).toBeTruthy();
  });

  it('draws no workspace titles when rows omit workspace labels', () => {
    draw({ templates: TEMPLATES });

    fireEvent.click(screen.getByTestId('spaces-templates-toggle'));

    expect(screen.queryByTestId('spaces-templates-workspace-1')).toBeNull();
    expect(screen.getByTestId('spaces-templates').querySelector('.tasks-spaces-templates__workspace')).toBeNull();
  });
});

describe('the archive toggle', () => {
  it('visits archive.href, preserving state and scroll', () => {
    draw();

    fireEvent.click(screen.getByTestId('spaces-archive-toggle'));

    expect(visit).toHaveBeenCalledWith('/spaces?archived=1', { preserveState: true, preserveScroll: true });
  });
});

describe('the lens clear link', () => {
  it('visits lens.clearHref when a lens is narrowing the list', () => {
    draw({ lens: { note: 'Narrowed to Marketing', clearLabel: 'Clear', clearHref: '/spaces?nolens=1' } });

    fireEvent.click(screen.getByTestId('lens-note-clear'));

    expect(visit).toHaveBeenCalledWith('/spaces?nolens=1', { preserveState: true, preserveScroll: true });
  });
});

describe('the create dialog\'s host', () => {
  it('is closed on first paint and opens on "New space"', () => {
    draw();

    const stub = screen.getByTestId('space-create-host-stub');

    expect(stub.getAttribute('data-open')).toBe('0');

    fireEvent.click(screen.getByTestId('spaces-new-space'));

    expect(screen.getByTestId('space-create-host-stub').getAttribute('data-open')).toBe('1');
  });

  it('is wired with writes.create and the newSpace label, and createOptions rides through untouched', () => {
    draw({ createOptions: { workspaceId: 1 } as never });

    const stub = screen.getByTestId('space-create-host-stub');

    expect(stub.getAttribute('data-create-href')).toBe('/spaces');
    expect(stub.getAttribute('data-title')).toBe('New space');
    expect(stub.getAttribute('data-options')).toBe('defined');
  });

  it('draws no "New space" action at all when canCreate is false', () => {
    draw({ canCreate: false });

    expect(screen.queryByTestId('spaces-new-space')).toBeNull();
  });
});

describe('compact navigation', () => {
  it('offers separate identity, access and settings controls', () => {
    draw();
    expect(screen.queryByTestId('space-card-visibility')).toBeNull();
    expect(screen.queryByTestId('space-card-add-to-team')).toBeNull();
    expect(screen.queryByTestId('spaces-manage-teams')).toBeNull();
    expect(screen.getByRole('button', { name: /Settings: Marketing site/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Access: Marketing site/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Edit space: Marketing site/ })).toBeTruthy();
  });
});
