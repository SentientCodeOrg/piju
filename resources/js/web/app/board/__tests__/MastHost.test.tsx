/**
 * `MastHost`'s own contract: the update payload omits `icon`/`icon_emoji`
 * unless the reader actually touched that tab (a rename-only save is the
 * most important test on this page — `SpaceFaceTest` pins the same rule
 * server-side, and this is the one place it is easy to get backwards on the
 * client); a successful save closes the popover and re-asks the page for
 * `mast`/`chrome` rather than patching anything locally; a roster refusal
 * (the sole-owner 422) is shown, not swallowed; and the icon upload is a real
 * multipart call with no `Content-Type` header.
 *
 * ⚠️ `@inertiajs/react` AND `../../write` ARE BOTH MOCKED, THE SAME SHAPE
 * `Focus.test.tsx` USES — resolved from THIS file's own path, one directory
 * deeper than `MastHost.tsx`, so the specifier differs but the module is the
 * one the container imports.
 *
 * ⚠️ `ui/app` IS **NOT** MOCKED. `Mast`, `IdentityEditor` and `AccessRoster`
 * render for real, so a test presses the actual controls those components
 * draw rather than a stand-in's idea of them — the same discipline
 * `Focus.test.tsx` keeps for `RenderedProse`.
 */

import { fireEvent, render, screen, act } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { visit } = vi.hoisted(() => ({ visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { visit } }));

const { post, upload } = vi.hoisted(() => ({ post: vi.fn(), upload: vi.fn() }));

vi.mock('../../../write', () => ({ post, upload }));

const { flash } = vi.hoisted(() => ({ flash: vi.fn() }));

vi.mock('../../../seams', () => ({ flash }));

vi.mock('../../../readInertiaPage', () => ({ readInertiaPage: vi.fn(() => new Promise(() => {})) }));

import { MastHost, type AccessWire, type MastWire } from '../MastHost';
import { MastHostCore } from '../MastHostCore';
import type { IdentityCatalogue } from '@piju/ui/components/app/index';

const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;

const MAST: MastWire = {
  spaceId: 3,
  spaceUrl: '/spaces/3-demo',
  name: 'Demo',
  description: 'A board for testing.',
  face: { kind: 'class', class: 'fas fa-table-columns', emoji: null, url: null },
  color: '#667eea',
  personal: false,
  personalMine: false,
  canManage: true,
  // F2 — `SpaceMast::for()`'s two new keys. `null` here is the commonest
  // account (one workspace); the bin is ungated on a real board.
  workspace: null,
  bin: { href: '/spaces/3-demo?view=trash', label: 'Trash', glyph: 'fas fa-trash-can' },
  audience: {
    word: 'Team',
    label: 'Team can see this',
    glyph: 'fas fa-lock',
    count: 2,
    countLabel: '2 people',
    faces: [],
  },
  personalNote: null,
  pin: { on: false, label: 'Pin', endpoint: '/spaces/3/pin' },
  settingsHref: '/spaces/3-demo/settings',
  back: { href: '/spaces', label: 'Spaces' },
  quickAdd: null,
  writes: {
    update: '/spaces/3/update',
    icon: '/spaces/3/icon',
    iconRemove: '/spaces/3/icon/remove',
    visibility: '/spaces/3/visibility',
    members: '/spaces/3/members',
    membersRemove: '/spaces/3/members/remove',
    teams: '/spaces/3/teams',
    teamsRemove: '/spaces/3/teams/remove',
  },
  labels: {
    iconAndColour: 'Icon and colour',
    spaceName: 'Name',
    spaceDescription: 'Description',
    descriptionPlaceholder: 'Add a description',
    colour: 'Colour',
    colourCustom: 'Custom',
    icon: 'Icon',
    faceIcon: 'Icon',
    faceEmoji: 'Emoji',
    facePicture: 'Picture',
    emojiOwn: 'Your own',
    emojiNone: 'No emoji',
    search: 'Search',
    searchNone: 'Nothing matches that.',
    pictureChoose: 'Choose a picture',
    pictureRemove: 'Remove picture',
    save: 'Save',
    access: 'Access',
    whoCanSee: 'Who can see',
    members: 'Members',
    teams: 'Teams',
    copyLink: 'Copy link',
    publishManage: 'Publish & manage',
    settings: 'Settings',
    spaces: 'Spaces',
    pin: 'Pin',
    unpin: 'Unpin',
    saveFailed: 'Something went wrong.',
  },
};

const CATALOGUE: IdentityCatalogue = {
  colours: [{ key: 'indigo', hex: '#667eea', label: 'Indigo' }],
  icons: [{ group: 'basic', label: 'Basic', choices: [{ key: 'rocket', class: 'fas fa-rocket', label: 'Rocket' }] }],
  emoji: [{ group: 'faces', label: 'Faces', choices: ['🚀'] }],
  picture: { accept: 'image/png,image/jpeg', maxMb: 1, px: 256, hint: 'PNG or JPEG, up to 1 MB.' },
};

const ACCESS: AccessWire = {
  canManage: true,
  visibility: { value: 'team', choices: [{ value: 'team', label: 'Team' }] },
  members: [
    {
      id: 9,
      name: 'The Sole Owner',
      initials: 'SO',
      avatar: null,
      role: 'owner',
      roleLabel: 'Owner',
      locked: true,
    },
    {
      id: 10,
      name: 'A Regular Member',
      initials: 'RM',
      avatar: null,
      role: 'editor',
      roleLabel: 'Editor',
      locked: false,
    },
  ],
  teams: [],
  assignable: [{ id: 11, name: 'A Candidate', initials: 'AC', avatar: null }],
  grantableTeams: [],
  memberRoles: [{ value: 'owner', label: 'Owner' }],
  // Deliberately a DIFFERENT order from `memberRoles` — see `SpaceMast::access()`'s
  // own note and `AccessRoster.tsx`'s docblock: the add row's own list,
  // `editor` first, never `owner` first.
  addMemberRoles: [{ value: 'editor', label: 'Editor' }, { value: 'owner', label: 'Owner' }],
  teamRoles: [{ value: 'editor', label: 'Editor' }],
  empty: { members: 'No members yet.', teams: 'No teams yet.' },
  lockedNote: 'That would leave the space with no owner.',
  labels: {
    addMember: 'Add someone…',
    addTeam: 'Add a team…',
    role: 'Role',
    add: 'Add',
    removeMember: 'Remove from team',
    revokeTeam: "Revoke this team's access",
  },
};

/**
 * `MastHost`'s own contract is a render prop (`children`) handing back the
 * three finished nodes `Files.tsx` gives `AppBarPage` separately — see
 * `MastHost.tsx`'s own docblock. This file is not testing `AppBarPage`'s own
 * wiring (that lives in `AppBarPage.test.tsx`), so every test here renders
 * all three flat, in one fragment, exactly as the single `<Mast/>` this
 * component used to render did — every testID below is still reachable the
 * same way.
 */
function renderParts(parts: { heading: React.ReactNode; chips: React.ReactNode; actions: React.ReactNode }): React.ReactNode {
  return (
    <>
      {parts.heading}
      {parts.chips}
      {parts.actions}
    </>
  );
}

function draw(overrides: Partial<React.ComponentProps<typeof MastHost>> = {}): void {
  render(
    <MastHost
      mast={MAST}
      identityCatalogue={CATALOGUE}
      access={ACCESS}
      countChip="18 files"
      totalChip="24.6 MB"
      icon={icon}
      onNavigate={vi.fn()}
      {...overrides}
    >
      {overrides.children ?? renderParts}
    </MastHost>
  );
}

beforeEach(() => {
  visit.mockClear();
  post.mockClear();
  upload.mockClear();
  flash.mockClear();
});

afterEach(() => {
  vi.clearAllMocks();
});

/**
 * WHERE EACH MASTHEAD DESTINATION GOES — `navigate()`'s three answers, each
 * checked against the controller that answers it rather than guessed from the
 * URL. See that function's own docblock in `MastHost.tsx`.
 *
 * ⚠️ EVERY ONE OF THESE NEEDS ITS NEGATIVE HALF. "Something navigated" passes
 * on all three broken versions: a bin that full-loads, a gear that visits
 * instead of opening the modal, and a roster link that bypasses the router
 * entirely all *navigate*.
 */
describe('where a masthead destination goes', () => {
  // ⚠️ jsdom IMPLEMENTS NO `showModal()`. `SpaceSettingsModal` calls it in a
  // mount effect, so without this the two modal tests below die inside React's
  // commit phase rather than asserting anything. `Mine.test.tsx` stubs it the
  // same way, including the `open` attribute a real one sets — which is what
  // puts the dialog in the accessibility tree.
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
  });

  it('visits the bin with Inertia and never hands it to the caller for a document load', () => {
    const onNavigate = vi.fn();

    draw({ onNavigate });

    fireEvent.click(screen.getByTestId('mast-bin'));

    // `TrashController::forSpace()` answers `Inertia::render('Trash', …)`
    // (`TrashController.php:84`, `:116`), so the shell is swapped, not rebuilt.
    expect(visit).toHaveBeenCalledWith('/spaces/3-demo?view=trash');
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('opens the settings gear OVER the board, never as a visit and never through the caller', () => {
    const onNavigate = vi.fn();

    draw({ onNavigate });

    fireEvent.click(screen.getByTestId('mast-settings'));

    expect(document.querySelector('.piju-space-settings-modal')).not.toBeNull();
    expect(visit).not.toHaveBeenCalled();
    expect(onNavigate).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ THE ROSTER'S "Publish & manage" IS THE GEAR'S PATH ON THE SHARE TAB.
   * `manageHref` is `settingsHref#tasks-publish-url`; wired to the raw
   * `props.onNavigate` it skipped `navigate()` altogether, so Files and Notes
   * did `window.location.assign()` on an Inertia page — a full tear-down, and
   * a different behaviour from the gear two pixels away. The fragment must
   * still open the modal (path match, not exact href), and the modal receives
   * it so Share is the active tab.
   */
  it('opens the roster\'s "Publish & manage" in the same modal the gear opens, on the Share fragment', () => {
    const onNavigate = vi.fn();

    draw({ onNavigate });

    fireEvent.click(screen.getByTestId('mast-audience'));
    fireEvent.click(screen.getByTestId('access-manage'));

    // ⚠️ BY CLASS, NOT BY ROLE — the audience popover this press came out of
    // is itself `role="dialog"`, so `getByRole('dialog')` finds two.
    const modal = document.querySelector('.piju-space-settings-modal');
    expect(modal).not.toBeNull();
    // The open-in-page control keeps the fragment the roster asked for.
    expect(modal?.querySelector('a')?.getAttribute('href')).toBe('/spaces/3-demo/settings#tasks-publish-url');
    expect(onNavigate).not.toHaveBeenCalled();
    // ⚠️ `visit` IS CALLED ON THIS PATH — `openPopover('access')` re-asks the
    // page for the roster — so the assertion is that no visit went to the
    // DESTINATION, not that none happened at all.
    expect(visit).not.toHaveBeenCalledWith('/spaces/3-demo/settings');
    expect(visit).not.toHaveBeenCalledWith('/spaces/3-demo/settings#tasks-publish-url');
  });
});

describe('the identity save — omitting a key is not sending null', () => {
  it('sends no icon and no icon_emoji on a rename-only save', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true, icon: MAST.face.class, icon_emoji: null, icon_url: null } });

    draw();

    fireEvent.click(screen.getByTestId('mast-identity-icon'));
    fireEvent.change(screen.getByTestId('identity-name'), { target: { value: 'Renamed board' } });

    await act(async () => {
      fireEvent.click(screen.getByTestId('identity-save'));
    });

    expect(post).toHaveBeenCalledTimes(1);

    const [url, body] = post.mock.calls[0] as [string, Record<string, unknown>];

    expect(url).toBe(MAST.writes.update);
    expect(body).toEqual({ name: 'Renamed board', description: MAST.description, color: MAST.color });
    expect(body).not.toHaveProperty('icon');
    expect(body).not.toHaveProperty('icon_emoji');
  });

  it('sends icon when the reader lights a glyph on the icon tab', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true, icon: 'fas fa-rocket', icon_emoji: null, icon_url: null } });

    draw();

    fireEvent.click(screen.getByTestId('mast-identity-icon'));
    fireEvent.click(screen.getByTestId('identity-face-tab-icon'));
    fireEvent.click(screen.getByTestId('identity-icon-rocket'));

    await act(async () => {
      fireEvent.click(screen.getByTestId('identity-save'));
    });

    const [, body] = post.mock.calls[0] as [string, Record<string, unknown>];

    expect(body.icon).toBe('fas fa-rocket');
    expect(body).not.toHaveProperty('icon_emoji');
  });

  it('sends icon_emoji: null — not omitted — when the reader clears the emoji on the emoji tab', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true, icon: null, icon_emoji: null, icon_url: null } });

    draw();

    fireEvent.click(screen.getByTestId('mast-identity-icon'));
    fireEvent.click(screen.getByTestId('identity-face-tab-emoji'));
    fireEvent.click(screen.getByTestId('identity-emoji-off'));

    await act(async () => {
      fireEvent.click(screen.getByTestId('identity-save'));
    });

    const [, body] = post.mock.calls[0] as [string, Record<string, unknown>];

    expect(body.icon_emoji).toBeNull();
    expect(body).not.toHaveProperty('icon');
  });

  it('takes the face from the RESPONSE by closing the popover and re-asking only mast/chrome, never patching locally', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true, icon: '', icon_emoji: '🚀', icon_url: null } });

    draw();

    fireEvent.click(screen.getByTestId('mast-identity-icon'));

    await act(async () => {
      fireEvent.click(screen.getByTestId('identity-save'));
    });

    expect(visit).toHaveBeenCalledTimes(1);
    expect(visit).toHaveBeenCalledWith(
      window.location.href,
      expect.objectContaining({ only: ['mast', 'chrome'], preserveUrl: true, preserveState: true, preserveScroll: true })
    );

    // The popover closes on a successful save — the vanilla page's own
    // `close(true)` after `save()` resolves.
    expect(screen.queryByTestId('identity-editor')).toBeNull();
  });

  it('flashes the refusal and keeps the popover open on a refused save', async () => {
    post.mockResolvedValue({ kind: 'refused', error: 'That name is already taken.', body: {} });

    draw();

    fireEvent.click(screen.getByTestId('mast-identity-icon'));

    await act(async () => {
      fireEvent.click(screen.getByTestId('identity-save'));
    });

    expect(visit).not.toHaveBeenCalled();
    expect(screen.getByTestId('identity-state').textContent).toBe('That name is already taken.');
  });
});

describe('the inline name field — restored from Blade, not routed through the full editor', () => {
  it('commits through writes.update with no face keys, converting an empty description to null', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true, icon: MAST.face.class, icon_emoji: null, icon_url: null } });

    draw({ mast: { ...MAST, description: '' } });

    const field = screen.getByTestId('mast-name');

    fireEvent.change(field, { target: { value: 'Renamed board' } });

    await act(async () => {
      fireEvent.blur(field);
    });

    expect(post).toHaveBeenCalledWith(MAST.writes.update, { name: 'Renamed board', description: null, color: MAST.color });
    expect(visit).toHaveBeenCalledWith(
      window.location.href,
      expect.objectContaining({ only: ['mast', 'chrome'], preserveUrl: true, preserveState: true, preserveScroll: true })
    );
  });

  it('flashes a refusal through seams.flash() — there is no popover open for this write to show its own error in', async () => {
    post.mockResolvedValue({ kind: 'refused', error: 'That name is already taken.', body: {} });

    draw();

    const field = screen.getByTestId('mast-name');

    fireEvent.change(field, { target: { value: 'Renamed board' } });

    await act(async () => {
      fireEvent.blur(field);
    });

    expect(flash).toHaveBeenCalledWith('That name is already taken.', 'danger');
    expect(visit).not.toHaveBeenCalled();
  });

  it('reports nothing when the field is emptied — it reverts instead', async () => {
    draw();

    const field = screen.getByTestId('mast-name') as HTMLInputElement;

    fireEvent.change(field, { target: { value: '   ' } });

    await act(async () => {
      fireEvent.blur(field);
    });

    expect(post).not.toHaveBeenCalled();
    // Re-queried on purpose — the revert remounts the field, so the node
    // captured above is detached. `Mast.test.tsx`'s twin carries the reason.
    expect((screen.getByTestId('mast-name') as HTMLInputElement).value).toBe(MAST.name);
  });
});

describe('the icon upload — the one multipart call in the product', () => {
  it('uploads through upload(), not post(), with the file under the "icon" field and no Content-Type override', async () => {
    upload.mockResolvedValue({ kind: 'ok', body: { success: true, icon: '', icon_emoji: null, icon_url: '/attachments/9/preview' } });

    draw();

    fireEvent.click(screen.getByTestId('mast-identity-icon'));
    fireEvent.click(screen.getByTestId('identity-face-tab-image'));

    const file = new File(['x'], 'board.png', { type: 'image/png' });
    const input = screen.getByTestId('identity-image-input') as HTMLInputElement;

    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });

    expect(upload).toHaveBeenCalledTimes(1);
    expect(post).not.toHaveBeenCalled();

    const [url, form] = upload.mock.calls[0] as [string, FormData];

    expect(url).toBe(MAST.writes.icon);
    expect(form.get('icon')).toBe(file);
    expect(visit).toHaveBeenCalledWith(window.location.href, expect.objectContaining({ only: ['mast', 'chrome'] }));
  });
});

describe('the audience roster', () => {
  it("presents the sole owner's row locked, disabling its remove control", () => {
    draw();

    fireEvent.click(screen.getByTestId('mast-audience'));

    expect(screen.getByTestId('access-member-remove-9')).toHaveProperty('disabled', true);
  });

  it('flashes the sole-owner 422 rather than swallowing it — the presentation-only lock is not the only guard', async () => {
    // The service refuses regardless of what the row's own `locked` flag
    // says — this member is NOT presentation-locked, so its remove control
    // is a plain, unblocked press, and the refusal below is what the
    // sole-owner rule actually reaching the client looks like.
    post.mockResolvedValue({ kind: 'refused', error: 'That would leave the space with no owner.', body: {} });

    draw();

    fireEvent.click(screen.getByTestId('mast-audience'));

    await act(async () => {
      fireEvent.click(screen.getByTestId('access-member-remove-10'));
    });

    expect(post).toHaveBeenCalledWith(MAST.writes.membersRemove, { admin_id: 10 });
    expect(screen.getByTestId('access-state').textContent).toBe('That would leave the space with no owner.');
    expect(visit).not.toHaveBeenCalled();
  });

  it('re-asks only mast/access after a successful roster write — a role change, both add AND change going through the same upsert endpoint', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true } });

    draw();

    fireEvent.click(screen.getByTestId('mast-audience'));
    fireEvent.click(screen.getByTestId('access-member-role-10-control'));

    await act(async () => {
      fireEvent.click(screen.getByTestId('access-member-role-10-option-owner'));
    });

    expect(post).toHaveBeenCalledWith(MAST.writes.members, { admin_id: 10, role: 'owner' });
    expect(visit).toHaveBeenCalledWith(
      window.location.href,
      expect.objectContaining({ only: ['mast', 'access'], preserveUrl: true, preserveState: true, preserveScroll: true })
    );
  });

  it('Copy Link writes nothing — it only copies spaceUrl, never window.location.href', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    draw();

    fireEvent.click(screen.getByTestId('mast-audience'));

    await act(async () => {
      fireEvent.click(screen.getByTestId('access-copy'));
    });

    expect(post).not.toHaveBeenCalled();
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}${MAST.spaceUrl}`);
  });

  // Item 5e — the desktop's own `linkFor` (`SpaceMastHost.tsx`'s `webUrl(…)
  // ?? ''`) answers '' when it has nothing to build a link from; Copy must
  // not hand the clipboard an empty string.
  it("does not copy, when the host's linkFor answers ''", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    render(
      <MastHostCore
        mast={MAST}
        identityCatalogue={CATALOGUE}
        access={ACCESS}
        countChip="18 files"
        totalChip="24.6 MB"
        icon={icon}
        onNavigate={vi.fn()}
        send={post}
        upload={upload}
        reask={vi.fn()}
        onOpenSettings={vi.fn()}
        onOpenBin={vi.fn()}
        linkFor={() => ''}
      >
        {renderParts}
      </MastHostCore>
    );

    fireEvent.click(screen.getByTestId('mast-audience'));

    await act(async () => {
      fireEvent.click(screen.getByTestId('access-copy'));
    });

    expect(writeText).not.toHaveBeenCalled();
  });
});

describe('the audience roster — the FIRST open, before the paging visit resolves', () => {
  it(
    'REGRESSION: does not crash while access is still loading, and once it arrives remounts a ' +
      "fresh roster whose add row seeds a real role — never the empty value the first open used to freeze forever",
    () => {
      const onNavigate = vi.fn();

      // `draw()` always passed `access={ACCESS}` before this fix, so the
      // real first open — `access` absent until the `only: ['access']` visit
      // returns — went untested. This is that first open.
      const { rerender } = render(
        <MastHost
          mast={MAST}
          identityCatalogue={CATALOGUE}
          access={undefined}
          countChip="18 files"
          totalChip="24.6 MB"
          icon={icon}
          onNavigate={onNavigate}
        >
          {renderParts}
        </MastHost>
      );

      fireEvent.click(screen.getByTestId('mast-audience'));

      // `access` is still absent — `canManage` defaults to false, so there is
      // no add row, no role select, nothing broken to press yet. This is the
      // mount the real first open sees; asking for `access.canManage` here
      // must not throw.
      expect(screen.getByTestId('access-roster')).toBeTruthy();
      expect(screen.queryByTestId('access-member-add')).toBeNull();

      // The paging visit resolves — the real container hands this component
      // fresh props, exactly as `router.visit`'s `only: ['access']` would.
      rerender(
        <MastHost
          mast={MAST}
          identityCatalogue={CATALOGUE}
          access={ACCESS}
          countChip="18 files"
          totalChip="24.6 MB"
          icon={icon}
          onNavigate={onNavigate}
        >
          {renderParts}
        </MastHost>
      );

      // The add row's role button shows a REAL label, never blank — proof the
      // remount re-ran `AccessRoster`'s `useState` initialiser against the
      // real `addMemberRoles`, not a value frozen from the empty pre-fetch
      // mount.
      expect(screen.getByTestId('access-member-role-pick-control').textContent).toBe('Editor▼');

      fireEvent.click(screen.getByTestId('access-member-pick-control'));
      fireEvent.click(screen.getByTestId('access-member-pick-option-11'));
      fireEvent.click(screen.getByTestId('access-member-go'));

      // Never `role: ''` — the bug the un-remounted, frozen-empty state used
      // to produce, which `MemberRequest` 422s.
      expect(post).toHaveBeenCalledWith(MAST.writes.members, { admin_id: 11, role: 'editor' });
    }
  );
});

describe('the identity editor — the FIRST open, before the paging visit resolves', () => {
  it('REGRESSION: remounts once the catalogue arrives, so the board\'s current icon lights correctly', () => {
    const rocketFace: MastWire = { ...MAST, face: { kind: 'class', class: 'fas fa-rocket', emoji: null, url: null } };

    const { rerender } = render(
      <MastHost mast={rocketFace} identityCatalogue={undefined} access={ACCESS} countChip="18 files" totalChip="24.6 MB" icon={icon} onNavigate={vi.fn()}>
        {renderParts}
      </MastHost>
    );

    fireEvent.click(screen.getByTestId('mast-identity-icon'));

    // `identityCatalogue` is still absent — `IdentityEditor`'s own `chosenIcon`
    // initialiser had nothing to match `face.class` against, so its icon tab
    // draws with no group at all yet. Opening it must not throw.
    expect(screen.getByTestId('identity-editor')).toBeTruthy();

    rerender(
      <MastHost mast={rocketFace} identityCatalogue={CATALOGUE} access={ACCESS} countChip="18 files" totalChip="24.6 MB" icon={icon} onNavigate={vi.fn()}>
        {renderParts}
      </MastHost>
    );

    fireEvent.click(screen.getByTestId('identity-face-tab-icon'));

    // Lit, because the remount re-ran `chosenIcon`'s initialiser against the
    // REAL catalogue, which does carry `fas fa-rocket` (`CATALOGUE`'s own
    // `icons` list) — before this fix it stayed frozen at "nothing lit" from
    // the pre-fetch mount, presentation-only but still wrong every time.
    expect(screen.getByTestId('identity-icon-rocket').getAttribute('aria-checked')).toBe('true');
  });
});

describe('the pin', () => {
  it('flashes through seams.flash() rather than a local error, since the pin has no popover to show one in', async () => {
    post.mockResolvedValue({ kind: 'refused', error: 'Could not pin this board.', body: {} });

    draw();

    await act(async () => {
      fireEvent.click(screen.getByTestId('mast-pin'));
    });

    expect(flash).toHaveBeenCalledWith('Could not pin this board.', 'danger');
    expect(visit).not.toHaveBeenCalled();
  });
});

it('opens settings over the Notes and Files mast without navigating away', () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  const onNavigate = vi.fn();
  draw({ onNavigate });

  fireEvent.click(screen.getByTestId('mast-settings'));

  const dialog = screen.getByRole('dialog', { name: 'Settings' });
  expect(dialog.querySelector('a')?.getAttribute('href')).toBe(MAST.settingsHref);
  expect(onNavigate).not.toHaveBeenCalled();
  fireEvent(dialog, new Event('cancel', { bubbles: true }));
  expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull();
});
