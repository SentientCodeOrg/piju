/**
 * `SpaceCreateHost` — the "New space" dialog's Tier B half. See
 * `../SpaceCreateHost.tsx`'s own docblock for the contract this proves: the
 * `createOptions` fetch never fires before the dialog opens; a dialog opened
 * before that fetch resolves is USABLE once the real bundle lands (the
 * keyed-remount fix `MastHost.tsx`'s own docblock names, driven here as an
 * actual transition rather than only ever rendering the loaded state); a
 * create that answers `skipped` flashes the count before it navigates to the
 * new board; and a refused create leaves the dialog open with the server's
 * own message, busy cleared.
 *
 * ⚠️ `SpaceCreate` ITSELF IS **NOT** MOCKED — it is this file's own body, and
 * driving the real component (typing a name, pressing Create) is what proves
 * this host's `onCreate`/`options`/`key` wiring rather than a stand-in that
 * always agrees with whatever this file asserts.
 *
 * ⚠️ FIXER ROUND — TWO BUGS FROM THE ADVERSARIAL REVIEW, BOTH TESTED HERE
 * NOW. (1) The post-create navigation is `window.location.assign()`, never
 * `router.visit()` — `app.show.legacy` answers a plain 301, and Inertia
 * 3.7.0 only falls back to a full navigation on 409 + `X-Inertia-Location`.
 * (2) The workspace picker re-asks `createOptions` with `?tenant_id=`, never
 * `?workspace=` — the latter is read by `RemembersWorkspaceLens` on ANY GET
 * and PERSISTS the session's workspace lens, so switching the dialog's own
 * picker and pressing Cancel used to narrow the reader's whole product to
 * whatever workspace they last glanced at.
 *
 * ⚠️ THE STAGED PICTURE IS THE THIRD CONTRACT THIS FILE PINS, AND ITS
 * IMPORTANT CASE IS THE REFUSAL. A picture posted after the create runs
 * against a board that ALREADY EXISTS, so a refusal must not read as a failed
 * create: the reader is told what happened and still lands on their new
 * board. The two tests below drive exactly that, plus the ordering the whole
 * design turns on — the upload resolves BEFORE `window.location.assign()`,
 * because that call tears the document down and any request still in flight
 * with it.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { visit } = vi.hoisted(() => ({ visit: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { visit } }));

const { post, upload } = vi.hoisted(() => ({ post: vi.fn(), upload: vi.fn() }));

vi.mock('../../../write', () => ({ post, upload }));

const { flash, flashOnNextPage } = vi.hoisted(() => ({ flash: vi.fn(), flashOnNextPage: vi.fn() }));

vi.mock('../../../seams', () => ({ flash, flashOnNextPage }));

import { DIALOG_OVER_PAGE, closeOverlayAround, openOverlay, openOverlayCount } from '../../../chrome/overlayInert';
import { SpaceCreateHost, type SpaceCreateOptionsWire } from '../SpaceCreateHost';

function options(overrides: Partial<SpaceCreateOptionsWire> = {}): SpaceCreateOptionsWire {
  return {
    workspaceId: 1,
    workspaces: [],
    teams: [],
    people: [],
    templates: [],
    visibilities: [
      { value: 'private', label: 'Private' },
      { value: 'team', label: 'Team' },
      { value: 'module', label: 'Everyone' },
    ],
    teamRoles: [
      { value: 'editor', label: 'Editor' },
      { value: 'commenter', label: 'Commenter' },
      { value: 'viewer', label: 'Viewer' },
    ],
    memberRoles: [
      { value: 'owner', label: 'Owner' },
      { value: 'editor', label: 'Editor' },
      { value: 'commenter', label: 'Commenter' },
      { value: 'viewer', label: 'Viewer' },
    ],
    catalogue: {
      colours: [{ key: 'blue', hex: '#667eea', label: 'Blue' }],
      icons: [],
      emoji: [],
      picture: { accept: 'image/*', maxMb: 5, px: 512, hint: 'PNG or JPG, up to 5 MB.' },
    },
    manageTeamsHref: null,
    invitePeopleHref: null,
    iconHref: '/spaces/:space/icon',
    labels: {
      spaceName: 'Name',
      namePlaceholder: 'Name this space',
      spaceDescription: 'Description',
      descriptionPlaceholder: 'Add a description',
      colour: 'Colour',
      colourCustom: 'Custom',
      icon: 'Icon',
      faceIcon: 'Icon',
      faceEmoji: 'Emoji',
      facePicture: 'Picture',
      pictureChoose: 'Choose a picture',
      pictureRemove: 'Remove the picture',
      emojiOwn: 'Your own',
      emojiNone: 'No emoji',
      faceSearch: 'Search',
      faceSearchNone: 'Nothing matches that.',
      picturePostponed: 'The space was made, but its picture was not saved.',
      workspace: 'Workspace',
      whoCanSee: 'Who can see this',
      teams: 'Teams',
      addTeam: 'Add a team…',
      addMember: 'Add a person…',
      role: 'Role',
      add: 'Add',
      noTeamsHere: 'This workspace has no teams yet.',
      members: 'Members',
      noOneToAdd: 'Nobody else is in this workspace yet.',
      manageTeams: 'Manage teams',
      invitePeople: 'Invite people',
      cancel: 'Cancel',
      create: 'Create space',
      nameRequired: 'A space needs a name.',
      removeStaged: 'Take off the list.',
      startFromTemplate: 'Start from template',
      templateNone: 'None — empty board',
    },
    ...overrides,
  };
}

function draw(props: Partial<React.ComponentProps<typeof SpaceCreateHost>> = {}): ReturnType<typeof render> {
  return render(
    <SpaceCreateHost open={true} onClose={vi.fn()} title="New space" createOptions={undefined} createHref="/spaces" {...props} />
  );
}

beforeEach(() => {
  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { ...window.location, href: 'https://piju.test/spaces', assign: vi.fn() },
  });

  visit.mockClear();
  post.mockReset();
  upload.mockReset();
  flash.mockClear();
  flashOnNextPage.mockClear();

  // jsdom has no object-URL implementation of its own.
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn(() => 'blob:staged') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the createOptions fetch', () => {
  it('never fires while the dialog is closed', () => {
    draw({ open: false, createOptions: undefined });

    expect(visit).not.toHaveBeenCalled();
  });

  it('fires the moment the dialog opens, and only once', () => {
    const { rerender } = render(
      <SpaceCreateHost open={false} onClose={vi.fn()} title="New space" createOptions={undefined} createHref="/spaces" />
    );

    expect(visit).not.toHaveBeenCalled();

    rerender(<SpaceCreateHost open={true} onClose={vi.fn()} title="New space" createOptions={undefined} createHref="/spaces" />);

    expect(visit).toHaveBeenCalledTimes(1);
    expect(visit).toHaveBeenCalledWith(window.location.href, {
      only: ['createOptions'],
      preserveUrl: true,
      preserveState: true,
      preserveScroll: true,
    });
  });

  it('does not refetch on a later render once the bundle has already arrived', () => {
    const { rerender } = draw({ createOptions: undefined });

    expect(visit).toHaveBeenCalledTimes(1);

    rerender(<SpaceCreateHost open={true} onClose={vi.fn()} title="New space" createOptions={options()} createHref="/spaces" />);
    rerender(<SpaceCreateHost open={true} onClose={vi.fn()} title="New space" createOptions={options()} createHref="/spaces" />);

    expect(visit).toHaveBeenCalledTimes(1);
  });
});

describe('the first-open transition', () => {
  it('the dialog opened before the fetch resolves draws no colour/visibility/team/member blocks yet', () => {
    draw({ createOptions: undefined });

    expect(screen.queryByTestId('space-create-swatches')).toBeNull();
    expect(screen.queryByTestId('space-create-visibility')).toBeNull();
    expect(screen.getByTestId('space-create-name')).toBeTruthy();
  });

  it('becomes usable the moment createOptions arrives on the SAME open dialog — the keyed-remount fix', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <SpaceCreateHost open={true} onClose={onClose} title="New space" createOptions={undefined} createHref="/spaces" />
    );

    expect(screen.queryByTestId('space-create-swatches')).toBeNull();

    rerender(<SpaceCreateHost open={true} onClose={onClose} title="New space" createOptions={options()} createHref="/spaces" />);

    // The remount (not merely a prop update) is what proves the fix: a
    // `useState` initialiser seeded from `null` before the bundle arrived
    // would otherwise stay frozen at that first render forever.
    expect(screen.getByTestId('space-create-swatches')).toBeTruthy();
    expect(screen.getByTestId('space-create-visibility-control')).toBeTruthy();
  });
});

describe('a successful create', () => {
  it('flashes the skipped count before navigating to the new board', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true, space_id: 42, skipped: { teams: [9], members: [] } } });

    const onClose = vi.fn();

    draw({ createOptions: options(), onClose });

    fireEvent.change(screen.getByTestId('space-create-name'), { target: { value: 'Marketing site' } });

    await act(async () => {
      fireEvent.click(screen.getByTestId('space-create-go'));
    });

    expect(post).toHaveBeenCalledWith('/spaces', expect.objectContaining({ name: 'Marketing site', visibility: 'private' }));

    // `t()` answers a missing key with the key itself (no `PijuT` global in
    // this test environment) — see `web/t.ts`'s own docblock. The count still
    // proves the sum was read off `skipped.teams`/`skipped.members`, and the
    // ORDER proves the flash lands before the navigation, per this batch's
    // brief.
    expect(flash).toHaveBeenCalledWith('space_shared_partly', 'warning');
    // See this file's own docblock — a Blade destination, never `router.visit`.
    expect(window.location.assign).toHaveBeenCalledWith('/42');
    expect(visit).not.toHaveBeenCalledWith('/42');
    expect(flash.mock.invocationCallOrder[0]).toBeLessThan(
      (window.location.assign as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]
    );
    expect(onClose).toHaveBeenCalled();
  });

  it('does not flash when nothing was skipped', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true, space_id: 5, skipped: { teams: [], members: [] } } });

    draw({ createOptions: options() });

    fireEvent.change(screen.getByTestId('space-create-name'), { target: { value: 'Roadmap' } });

    await act(async () => {
      fireEvent.click(screen.getByTestId('space-create-go'));
    });

    expect(flash).not.toHaveBeenCalled();
    expect(window.location.assign).toHaveBeenCalledWith('/5');
  });
});

describe('the workspace picker', () => {
  it('re-asks createOptions with ?tenant_id=, never ?workspace= — queue §H2', () => {
    draw({
      createOptions: options({
        workspaces: [
          { id: 1, name: 'Acme' },
          { id: 9, name: 'Beta' },
        ],
      }),
    });

    fireEvent.click(screen.getByTestId('space-create-workspace-control'));
    fireEvent.click(screen.getByTestId('space-create-workspace-option-9'));

    expect(visit).toHaveBeenCalledWith('/spaces?tenant_id=9', {
      only: ['createOptions'],
      preserveUrl: true,
      preserveState: true,
      preserveScroll: true,
    });

    const [href] = visit.mock.calls[visit.mock.calls.length - 1] as [string];

    expect(href).not.toContain('workspace=');
  });
});

describe('a refused create', () => {
  it('leaves the dialog open with the server\'s own message, and clears busy', async () => {
    post.mockResolvedValue({ kind: 'refused', error: 'That name is already taken.', body: {} });

    const onClose = vi.fn();

    draw({ createOptions: options(), onClose });

    fireEvent.change(screen.getByTestId('space-create-name'), { target: { value: 'Marketing site' } });

    await act(async () => {
      fireEvent.click(screen.getByTestId('space-create-go'));
    });

    expect(screen.getByTestId('space-create-state').textContent).toBe('That name is already taken.');
    expect(onClose).not.toHaveBeenCalled();
    expect(visit).not.toHaveBeenCalled();

    // Busy cleared — the button is pressable again, not stuck disabled.
    fireEvent.click(screen.getByTestId('space-create-go'));
    expect(post).toHaveBeenCalledTimes(2);
  });
});

describe('closing', () => {
  it('renders nothing at all while closed', () => {
    draw({ open: false });

    expect(screen.queryByTestId('space-create-dialog')).toBeNull();
    expect(screen.queryByTestId('space-create-veil')).toBeNull();
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();

    draw({ onClose, createOptions: options() });

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onClose).toHaveBeenCalled();
  });

  it('closes on a veil press', () => {
    const onClose = vi.fn();

    draw({ onClose, createOptions: options() });

    fireEvent.click(screen.getByTestId('space-create-veil'));

    expect(onClose).toHaveBeenCalled();
  });
});

describe('the colour picker slot', () => {
  it('is filled with a native <input type="color">', () => {
    draw({ createOptions: options() });

    const picker = screen.getByTestId('space-create-host-color-picker');

    expect(picker.tagName).toBe('INPUT');
    expect(picker.getAttribute('type')).toBe('color');
  });
});

describe('the staged picture', () => {
  function chooseAFile(): void {
    fireEvent.click(screen.getByTestId('space-create-face-tab-image'));

    const input = screen.getByTestId('space-create-image-input') as HTMLInputElement;
    const file = new File(['x'], 'board.png', { type: 'image/png' });

    fireEvent.change(input, { target: { files: [file] } });
  }

  it('posts nothing extra when no picture was staged', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true, space_id: 7, skipped: { teams: [], members: [] } } });

    draw({ createOptions: options() });

    fireEvent.change(screen.getByTestId('space-create-name'), { target: { value: 'Plain board' } });

    await act(async () => {
      fireEvent.click(screen.getByTestId('space-create-go'));
    });

    expect(upload).not.toHaveBeenCalled();
    expect(window.location.assign).toHaveBeenCalledWith('/7');
  });

  it('uploads the staged file to the board the create just made, then opens it', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true, space_id: 42, skipped: { teams: [], members: [] } } });
    upload.mockResolvedValue({ kind: 'ok', body: { success: true } });

    draw({ createOptions: options() });

    fireEvent.change(screen.getByTestId('space-create-name'), { target: { value: 'Marketing site' } });
    chooseAFile();

    // The tab offers Remove now, and the preview tile draws the staged file.
    expect(screen.getByTestId('space-create-image-off')).toBeTruthy();
    expect(screen.getByTestId('identity-preview-image')).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByTestId('space-create-go'));
    });

    // ⚠️ THE SERVER'S OWN `:space` TEMPLATE, FILLED IN — never a path this
    // file built by hand. See `SpaceCreateHost.tsx`'s own docblock.
    expect(upload).toHaveBeenCalledTimes(1);

    const [href, form] = upload.mock.calls[0] as [string, FormData];

    expect(href).toBe('/spaces/42/icon');
    expect(form.get('icon')).toBeInstanceOf(File);
    expect((form.get('icon') as File).name).toBe('board.png');

    expect(window.location.assign).toHaveBeenCalledWith('/42');

    // The upload resolves BEFORE the navigation tears the document down.
    expect(upload.mock.invocationCallOrder[0]).toBeLessThan(
      (window.location.assign as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]
    );
  });

  it('a refused picture is flashed with the server\'s reason, and the new board is still opened', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true, space_id: 42, skipped: { teams: [], members: [] } } });
    upload.mockResolvedValue({ kind: 'refused', error: 'The picture is too large.', body: {} });

    const onClose = vi.fn();

    draw({ createOptions: options(), onClose });

    fireEvent.change(screen.getByTestId('space-create-name'), { target: { value: 'Marketing site' } });
    chooseAFile();

    await act(async () => {
      fireEvent.click(screen.getByTestId('space-create-go'));
    });

    // ⚠️ `flashOnNextPage`, NOT `flash`, AND THE TEST HAS TO SAY WHICH. `flash()`
    // prefers `TasksFlash.say()`, a toast drawn into the document the very next
    // line tears down — so this sentence was written and destroyed in the same
    // tick and no reader ever saw it, while a test that only asked "was a flash
    // called" went on passing.
    expect(flashOnNextPage).toHaveBeenCalledWith(
      'The space was made, but its picture was not saved. The picture is too large.',
      'warning'
    );
    expect(flash).not.toHaveBeenCalledWith(
      'The space was made, but its picture was not saved. The picture is too large.',
      'warning'
    );
    // ⚠️ THE BOARD EXISTS — it is not rolled back and the dialog does not
    // pretend the create failed.
    expect(onClose).toHaveBeenCalled();
    expect(window.location.assign).toHaveBeenCalledWith('/42');
    expect(screen.queryByTestId('space-create-state')).toBeNull();
  });

  it('says only the standing sentence when the server gave no reason', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true, space_id: 8, skipped: { teams: [], members: [] } } });
    upload.mockResolvedValue({ kind: 'refused', error: null, body: {} });

    draw({ createOptions: options() });

    fireEvent.change(screen.getByTestId('space-create-name'), { target: { value: 'Marketing site' } });
    chooseAFile();

    await act(async () => {
      fireEvent.click(screen.getByTestId('space-create-go'));
    });

    expect(flashOnNextPage).toHaveBeenCalledWith('The space was made, but its picture was not saved.', 'warning');
    expect(window.location.assign).toHaveBeenCalledWith('/8');
  });

  it('Remove takes the staged picture back off, and nothing is uploaded', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true, space_id: 9, skipped: { teams: [], members: [] } } });

    draw({ createOptions: options() });

    fireEvent.change(screen.getByTestId('space-create-name'), { target: { value: 'Marketing site' } });
    chooseAFile();
    fireEvent.click(screen.getByTestId('space-create-image-off'));

    expect(screen.queryByTestId('space-create-image-off')).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:staged');

    await act(async () => {
      fireEvent.click(screen.getByTestId('space-create-go'));
    });

    expect(upload).not.toHaveBeenCalled();
    expect(window.location.assign).toHaveBeenCalledWith('/9');
  });

  /**
   * ⚠️ A SERVER WITH NO `iconHref` OFFERS NO PICTURE TAB — it does not offer one
   * and then quietly drop the file. This test used to stage a picture against
   * such a server, assert that nothing was uploaded, and call that correct;
   * what it was actually pinning was the worst branch in the feature. The
   * reader chose a file, watched it fill the preview, was given a working
   * "Remove the picture" beside it, pressed Create — and landed on a
   * glyph-only board with no upload, no message and no trace of the picture
   * they had chosen. The tab is simply absent now, so there is nothing to
   * stage and nothing to lose.
   */
  it('offers no picture tab at all when the server sent no iconHref', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true, space_id: 3, skipped: { teams: [], members: [] } } });

    draw({ createOptions: options({ iconHref: undefined }) });

    expect(screen.queryByTestId('space-create-face-tab-image')).toBeNull();
    expect(screen.queryByTestId('space-create-image-input')).toBeNull();

    fireEvent.change(screen.getByTestId('space-create-name'), { target: { value: 'Marketing site' } });

    await act(async () => {
      fireEvent.click(screen.getByTestId('space-create-go'));
    });

    expect(upload).not.toHaveBeenCalled();
    expect(window.location.assign).toHaveBeenCalledWith('/3');
  });
});

/**
 * ⚠️ THE SIXTH OVERLAY PRODUCER, FOUND AFTER THE OTHER FIVE WERE REPAIRED.
 * This dialog is `position: fixed` at `z-index` 991 over a full-viewport veil
 * at 990 and carries `aria-modal="true"`, and until round 5 it wore no
 * `data-piju-overlay` and bound its own bubble-phase `document` listener —
 * so six modules went on answering keys and presses on the page underneath
 * it, and Escape with a second overlay open was answered by both.
 *
 * These cases pin the repair from the side that can regress silently. The
 * mark is asserted through `DIALOG_OVER_PAGE` itself rather than by the
 * attribute's spelling, because the fences are what the mark is FOR and a
 * renamed constant must fail here, not pass.
 */
describe('the overlay fence', () => {
  it('answers DIALOG_OVER_PAGE while it is open, and nothing does while it is shut', () => {
    const { rerender } = render(
      <SpaceCreateHost open={false} onClose={vi.fn()} title="New space" createOptions={options()} createHref="/spaces" />,
    );

    expect(document.querySelector(DIALOG_OVER_PAGE)).toBeNull();

    rerender(<SpaceCreateHost open={true} onClose={vi.fn()} title="New space" createOptions={options()} createHref="/spaces" />);

    expect(document.querySelector(DIALOG_OVER_PAGE)).toBe(screen.getByTestId('space-create-dialog'));
  });

  it('stands down on Escape while something is open OVER it', () => {
    const onClose = vi.fn();
    const above = vi.fn();

    draw({ onClose, createOptions: options() });

    // Pushed after the dialog, so it is the top of the stack — a row menu, a
    // confirm, anything a host opens from inside this one.
    const release = openOverlay(above);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(above).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    release();

    // And it answers again once the thing above it has gone.
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('answers with the CURRENT onClose after a re-render, and pushes only one entry', () => {
    const first = vi.fn();
    const second = vi.fn();

    const { rerender } = render(
      <SpaceCreateHost open={true} onClose={first} title="New space" createOptions={options()} createHref="/spaces" />,
    );

    const afterMount = openOverlayCount();

    rerender(<SpaceCreateHost open={true} onClose={second} title="New space" createOptions={options()} createHref="/spaces" />);
    rerender(<SpaceCreateHost open={true} onClose={second} title="New space" createOptions={options()} createHref="/spaces" />);

    // `Spaces.tsx:347` hands down an inline arrow, so this is every render.
    expect(openOverlayCount()).toBe(afterMount);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ THE CASE THE OBVIOUS ONE ABOVE CANNOT SEE. Binding `props.onClose`
   * straight into the effect's deps also answers with the current callback
   * and also keeps the count at one — release plus re-push is net zero — so
   * the test above passes either way. What it does NOT keep is the entry's
   * PLACE: a re-push goes on the TOP of the stack, so a dialog that happens
   * to re-render while something is open over it silently takes that
   * overlay's Escape. `Spaces.tsx:347` re-renders this host on every state
   * change of the screen, so the window is not a narrow one.
   */
  it('keeps its PLACE in the stack across a re-render, and does not steal the top', () => {
    const onClose = vi.fn();
    const above = vi.fn();

    const { rerender } = render(
      <SpaceCreateHost open={true} onClose={onClose} title="New space" createOptions={options()} createHref="/spaces" />,
    );

    const release = openOverlay(above);

    rerender(<SpaceCreateHost open={true} onClose={vi.fn()} title="New space" createOptions={options()} createHref="/spaces" />);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(above).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    release();
  });

  it('releases its stack entry when the dialog shuts', () => {
    const onClose = vi.fn();

    const { rerender } = render(
      <SpaceCreateHost open={true} onClose={onClose} title="New space" createOptions={options()} createHref="/spaces" />,
    );

    const open = openOverlayCount();

    rerender(<SpaceCreateHost open={false} onClose={onClose} title="New space" createOptions={options()} createHref="/spaces" />);

    expect(openOverlayCount()).toBe(open - 1);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onClose).not.toHaveBeenCalled();
  });

  it('is reachable by closeOverlayAround() from a node drawn inside it', () => {
    const onClose = vi.fn();

    draw({ onClose, createOptions: options() });

    expect(closeOverlayAround(screen.getByTestId('space-create-go'))).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
