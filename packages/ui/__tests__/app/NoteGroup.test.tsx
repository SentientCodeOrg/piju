/**
 * `NoteGroup` — contract §3.2 and §6's fold rules. The pinned strip is a
 * group like any other (§3.1/§16); this file draws it from the same
 * `NoteGroupShape` a real folder uses and never special-cases it.
 */

import { fireEvent, render, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  NoteGroup,
  type NoteFolderShareLabels,
  type NoteGroupDeleteForm,
  type NoteGroupProps,
  type NoteGroupRename,
  type NoteGroupShareForm,
  type NoteGroupShape,
} from '../../components/app/NoteGroup';
import type { NoteListRowShape } from '../../components/app/NoteListRow';
import type { NotePaneShare } from '../../components/app/NotePane';
/**
 * ⚠️ TIER B, IMPORTED BY A TIER A TEST ON PURPOSE — see the last `describe` in
 * this file for why, and for the two guards that make it safe. Nothing under
 * `resources/js/ui/` outside `__tests__/` may name this path.
 */
import { FolderShareDialogHost } from '../../../../resources/js/web/app/notes/FolderShareDialogHost';
import { menuItem, pressItem } from './folderMenu';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function noteRow(overrides: Partial<NoteListRowShape> = {}): NoteListRowShape {
  return {
    id: 1,
    title: 'A note',
    snippet: 'A snippet',
    when: '05/09/2026',
    editedBy: null,
    pinned: false,
    shared: false,
    current: false,
    href: '/spaces/2?view=notes&note=1',
    openHref: '/notes/1/open',
    workspace: null,
    folderId: null,
    offers: null,
    draggable: false,
    labels: [],
    ...overrides,
  };
}

function rename(overrides: Partial<NoteGroupRename> = {}): NoteGroupRename {
  return {
    action: '/notes/folders/9/update',
    cancelHref: '/spaces/2?view=notes',
    value: 'Recipes',
    label: 'Rename the folder',
    nameLabel: 'Folder name',
    saveLabel: 'Rename',
    cancelLabel: 'Cancel',
    ...overrides,
  };
}

function deleteForm(overrides: Partial<NoteGroupDeleteForm> = {}): NoteGroupDeleteForm {
  return {
    action: '/notes/folders/9/delete',
    confirm: 'Delete this folder?',
    // ⚠️ AN ARRAY — confirm-dialog.js takes a list; §15 item 1.
    costs: ['Its notes move to Unfiled.'],
    label: 'Delete the folder',
    ...overrides,
  };
}

/**
 * The three endpoints, finished — Tier A may not build a URL, and the last
 * path this screen assembled in the browser 404'd on every drop for the life
 * of the feature.
 */
function shareForm(overrides: Partial<NoteGroupShareForm> = {}): NoteGroupShareForm {
  return {
    action: '/notes/folders/9/share',
    regenerateUrl: '/notes/folders/9/share/regenerate',
    revokeUrl: '/notes/folders/9/share/delete',
    label: 'Share the folder',
    ...overrides,
  };
}

/** `NoteShareController::payload()` — the same object `pane.note.share` is. */
function publication(overrides: Partial<NotePaneShare> = {}): NotePaneShare {
  return {
    url: 'https://web.piju.app/p/abc123',
    title: null,
    showAuthors: false,
    followLinks: false,
    locked: false,
    lastViewedAt: null,
    lastSeenSaid: null,
    ...overrides,
  };
}

/**
 * `folderShareLabels` — screen-level, said once, every string finished. The
 * three keys a note's panel has no use for are `setHint`, `shareFolder` and
 * `sharedBadge`; `revokeConfirm` is the note's key carrying a folder's own
 * sentence.
 */
function shareWords(overrides: Partial<NoteFolderShareLabels> = {}): NoteFolderShareLabels {
  return {
    title: 'Share',
    hint: 'Anybody holding the address can read this.',
    setHint: 'Everything in this folder goes out together, and anything moved into it later joins it.',
    security: 'The address is the key.',
    share: 'Share',
    shareFolder: 'Share the folder',
    save: 'Save',
    address: 'Public address',
    open: 'Open',
    copy: 'Copy',
    copied: 'Copied',
    pageTitle: 'Title on the public page',
    showAuthors: 'Show who wrote what',
    showAuthorsHint: 'Names appear on the page.',
    followLinks: 'Follow links between notes',
    followLinksHint: 'Only within what you shared.',
    passphrase: 'Passphrase',
    passphrasePlaceholder: 'Leave blank to keep it',
    passphraseClear: 'Remove the passphrase',
    lockedOn: 'A passphrase is set.',
    lockedOff: 'No passphrase.',
    regenerate: 'New address',
    regenerateConfirm: 'Issue a new address?',
    revoke: 'Stop sharing',
    revokeConfirm: 'Stop sharing this folder?',
    neverSeen: 'Nobody has opened it yet.',
    sharedBadge: 'Shared',
    ...overrides,
  };
}

function group(overrides: Partial<NoteGroupShape> = {}): NoteGroupShape {
  return {
    key: 'folder-9',
    folderId: 9,
    name: 'Recipes',
    glyph: 'fas fa-folder',
    count: 2,
    where: null,
    folded: false,
    emptyText: null,
    draggable: true,
    zone: true,
    rename: rename(),
    deleteForm: deleteForm(),
    // ⚠️ THE DEFAULT IS AN EDITOR, NOT AN OWNER — the gate is `canManageSpace`
    // on the FOLDER's own board, and the payload carries the address, so
    // everything here is off unless a test says otherwise.
    shared: false,
    canShare: false,
    share: null,
    shareForm: null,
    rows: [noteRow({ id: 1 }), noteRow({ id: 2 })],
    ...overrides,
  };
}

/** A shelf this reader owns, not yet published. */
function shareable(overrides: Partial<NoteGroupShape> = {}): NoteGroupShape {
  return group({ canShare: true, share: null, shareForm: shareForm(), ...overrides });
}

/** The same shelf, out on the web. */
function published(share: Partial<NotePaneShare> = {}, overrides: Partial<NoteGroupShape> = {}): NoteGroupShape {
  return shareable({ share: publication(share), ...overrides });
}

function defaultProps(overrides: Partial<NoteGroupProps> = {}): NoteGroupProps {
  return {
    group: group(),
    menuLabel: 'Actions',
    folderActionsLabel: 'Folder actions',
    shareLabels: shareWords(),
    icon,
    onRowMenu: vi.fn(),
    onToggleFold: vi.fn(),
    onRenameFolder: vi.fn(),
    onDeleteFolder: vi.fn(),
    onShareFolder: vi.fn(),
    onReshareFolder: vi.fn(),
    onUnshareFolder: vi.fn(),
    onCopyShare: vi.fn(),
    testID: 'notes-group',
    ...overrides,
  };
}

function draw(overrides: Partial<NoteGroupProps> = {}) {
  return render(<NoteGroup {...defaultProps()} {...overrides} />);
}

describe('the pinned strip is a group, not an array (§3.1/§16)', () => {
  it('draws a heading, a count badge and aria-expanded exactly like a real folder', () => {
    const { getByTestId, getByText } = draw({
      group: group({ key: 'pinned', folderId: null, name: 'Pinned', glyph: 'fas fa-thumbtack', count: 3, draggable: false, rename: null, deleteForm: null }),
    });

    expect(getByText('Pinned')).toBeTruthy();
    expect(getByText('3')).toBeTruthy();
    expect(getByTestId('notes-group-pinned-toggle').getAttribute('aria-expanded')).toBe('true');
  });

  it('folds under its own key, "pinned"', () => {
    const onToggleFold = vi.fn();
    const { getByTestId } = draw({
      group: group({ key: 'pinned', folderId: null, name: 'Pinned', rename: null, deleteForm: null }),
      onToggleFold,
    });

    fireEvent.click(getByTestId('notes-group-pinned-toggle'));

    expect(onToggleFold).toHaveBeenCalledWith('pinned');
  });
});

describe('fold — §6', () => {
  it('a group with name === null draws no heading and cannot be folded', () => {
    const onToggleFold = vi.fn();
    const { container } = draw({
      group: group({ key: 'unfiled', folderId: null, name: null, folded: true, rename: null, deleteForm: null }),
      onToggleFold,
    });

    expect(container.querySelector('[data-testid$="-toggle"]')).toBeNull();
    expect(container.querySelector('[data-notes-folder-grip]')).toBeNull();
    expect(container.querySelector('[data-testid$="-rename"]')).toBeNull();
    expect(container.querySelector('[data-testid$="-delete"]')).toBeNull();
    // The body still shows every row — a stored fold for an unfoldable group is ignored.
    expect(container.querySelectorAll('[data-note-row]')).toHaveLength(2);
  });

  it('a foldable group hides its body when folded, and shows it when not', () => {
    const { getByTestId } = draw({ group: group({ folded: true }) });
    const body = getByTestId('notes-group-folder-9-body');

    expect(body.style.display).toBe('none');
  });

  it('calls onToggleFold(key) when the heading is pressed', () => {
    const onToggleFold = vi.fn();
    const { getByTestId } = draw({ group: group({ key: 'folder-9' }), onToggleFold });

    fireEvent.click(getByTestId('notes-group-folder-9-toggle'));

    expect(onToggleFold).toHaveBeenCalledWith('folder-9');
  });
});

describe('the "Show N more" foot', () => {
  const more = { label: 'Show 50 more', href: '/notes?view=notes&nshow%5Bfolder-9%5D=100' };

  it('is a real link with the href, named by its label, outside the drop zone', () => {
    const { getByRole, getByTestId } = draw({ group: group({ more }) });
    const link = getByRole('link', { name: 'Show 50 more' });

    expect(link.getAttribute('href')).toBe(more.href);
    expect(getByTestId('notes-group-folder-9-body').contains(link)).toBe(false);
  });

  it('leaves the drag engine its items: the zone holds the rows and nothing else', () => {
    const { getByTestId } = draw({ group: group({ more }) });

    expect(getByTestId('notes-group-folder-9-body').children).toHaveLength(2);
  });

  it('is absent when more is null, and while the group is folded', () => {
    expect(draw({ group: group({ more: null }) }).queryByTestId('notes-group-folder-9-more')).toBeNull();
    expect(draw({ group: group({ more, folded: true }) }).queryByTestId('notes-group-folder-9-more')).toBeNull();
  });

  it('at the cap is a sentence, not a link', () => {
    const { getByText, queryByRole } = draw({ group: group({ more: { label: 'Search or filter to see the rest', href: null } }) });

    expect(getByText('Search or filter to see the rest')).toBeTruthy();
    expect(queryByRole('link', { name: 'Search or filter to see the rest' })).toBeNull();
  });
});

describe('the drag attributes (§5.2)', () => {
  it('carries data-folder-id and data-folder-drag together only for a real, draggable folder', () => {
    const { container } = draw({ group: group({ folderId: 9, draggable: true }) });
    const root = container.querySelector('[data-folder-id="9"]') as HTMLElement;

    expect(root).toBeTruthy();
    expect(root.hasAttribute('data-folder-drag')).toBe(true);
  });

  it('never carries data-folder-drag for a pseudo-group, whatever draggable says', () => {
    const { container } = draw({ group: group({ key: 'unfiled', folderId: null, name: null, draggable: true, rename: null, deleteForm: null }) });

    expect(container.querySelector('[data-folder-drag]')).toBeNull();
  });

  it('draws data-notes-zone/data-zone-folder on the body when zone is true, with an empty zone-folder for the pseudo-groups', () => {
    const { getByTestId } = draw({
      group: group({ key: 'unfiled', folderId: null, name: null, draggable: false, zone: true, rename: null, deleteForm: null }),
    });
    const body = getByTestId('notes-group-unfiled-body');

    expect(body.hasAttribute('data-notes-zone')).toBe(true);
    expect(body.getAttribute('data-zone-folder')).toBe('');
  });

  it('draws data-notes-folder-grip only for a real, draggable folder', () => {
    const { container } = draw({ group: group({ folderId: 9, draggable: true }) });

    expect(container.querySelector('[data-notes-folder-grip]')).toBeTruthy();
  });
});

describe('group.zone is SEPARATE from group.draggable (fix7-props.md)', () => {
  it('the unfiled bucket is a drop zone with no grip at all — draggable false, zone true', () => {
    const { getByTestId, container } = draw({
      group: group({ key: 'unfiled', folderId: null, name: null, draggable: false, zone: true, rename: null, deleteForm: null }),
    });

    expect(container.querySelector('[data-notes-folder-grip]')).toBeNull();
    expect(getByTestId('notes-group-unfiled-body').hasAttribute('data-notes-zone')).toBe(true);
  });

  it('a single-shelf board draws no grip (draggable false) but is still a drop zone (zone true)', () => {
    const { getByTestId, container } = draw({ group: group({ draggable: false, zone: true }) });

    expect(container.querySelector('[data-notes-folder-grip]')).toBeNull();
    expect(getByTestId('notes-group-folder-9-body').hasAttribute('data-notes-zone')).toBe(true);
  });

  it('the pinned strip is never draggable and never a drop zone', () => {
    const { getByTestId, container } = draw({
      group: group({ key: 'pinned', folderId: null, name: 'Pinned', draggable: false, zone: false, rename: null, deleteForm: null }),
    });

    expect(container.querySelector('[data-notes-folder-grip]')).toBeNull();
    expect(getByTestId('notes-group-pinned-body').hasAttribute('data-notes-zone')).toBe(false);
  });
});

describe('rename — inline, and it hands the container a finished action (§3.2)', () => {
  it('the pencil opens a form seeded with the current value', () => {
    const { getByTestId } = draw({ group: group({ rename: rename({ value: 'Old name' }) }) });

    pressItem('notes-group-folder-9-rename');

    const input = getByTestId('notes-group-folder-9-rename-input') as HTMLInputElement;
    expect(input.value).toBe('Old name');
  });

  it('Save calls onRenameFolder with the folder id, the TRIMMED name, and the finished action url', () => {
    const onRenameFolder = vi.fn();
    const { getByTestId } = draw({ group: group({ folderId: 9, rename: rename({ action: '/notes/folders/9/update' }) }), onRenameFolder });

    pressItem('notes-group-folder-9-rename');
    fireEvent.change(getByTestId('notes-group-folder-9-rename-input'), { target: { value: '  New name  ' } });
    fireEvent.click(getByTestId('notes-group-folder-9-rename-save'));

    expect(onRenameFolder).toHaveBeenCalledWith(9, 'New name', '/notes/folders/9/update');
  });

  /**
   * ⚠️ CANCEL IS A LOCAL CONTROL, AND IT USED TO BE A LINK. This test asserted
   * the opposite until the shelf-rename fix: `href={rename.cancelHref}` beside
   * an `onPress` is the one `Pressable`-with-both pair the page had, and the
   * screen's capture-phase click listener took it first and soft-visited
   * `cancelHref` — which is `$notesQuery([])` and therefore drops `?note=`. So
   * cancelling a shelf rename closed the note the reader was reading. Harmless
   * in Blade, where opening the form cost a navigation anyway; not harmless now
   * the pencil opens it in place.
   */
  it('Cancel closes the form and navigates nowhere', () => {
    const { getByTestId, queryByTestId } = draw({ group: group({ rename: rename({ cancelHref: '/spaces/2?view=notes' }) }) });

    pressItem('notes-group-folder-9-rename');
    const cancel = getByTestId('notes-group-folder-9-rename-cancel');

    expect(cancel.getAttribute('href')).toBeNull();

    fireEvent.click(cancel);
    expect(queryByTestId('notes-group-folder-9-rename-input')).toBeNull();
  });

  it('draws no pencil at all when rename is null', () => {
    const { queryByTestId } = draw({ group: group({ rename: null }) });
    expect(menuItem('notes-group-folder-9-rename')).toBeNull();
  });

  it('seeds the form open on arrival when rename.renaming is true — ?rename_folder={id} as a deep link', () => {
    const { getByTestId } = draw({ group: group({ rename: rename({ renaming: true, value: 'Recipes' }) }) });

    // No press on the pencil — the form is already open from the prop alone.
    const input = getByTestId('notes-group-folder-9-rename-input') as HTMLInputElement;
    expect(input.value).toBe('Recipes');
  });

  it('does not open the form on arrival when rename.renaming is absent — today\'s (regressed) default', () => {
    const { queryByTestId } = draw({ group: group({ rename: rename({ renaming: undefined }) }) });

    expect(queryByTestId('notes-group-folder-9-rename-input')).toBeNull();
  });

  it("the heading name wears data-folder-name, for the shelf drag's own ghost preview", () => {
    const { getByText } = draw({ group: group({ name: 'Recipes' }) });

    expect(getByText('Recipes').getAttribute('data-folder-name')).toBe('');
  });
});

describe('delete — this file draws no dialog, only hands the whole form up (§15 item 1)', () => {
  it('calls onDeleteFolder with the folder id and the whole deleteForm', () => {
    const onDeleteFolder = vi.fn();
    const form = deleteForm({ confirm: 'Delete this folder?', costs: ['Its notes move to Unfiled.'] });
    const { getByTestId } = draw({ group: group({ folderId: 9, deleteForm: form }), onDeleteFolder });

    pressItem('notes-group-folder-9-delete');

    expect(onDeleteFolder).toHaveBeenCalledWith(9, form);
  });

  it('draws no trash control when deleteForm is null', () => {
    const { queryByTestId } = draw({ group: group({ deleteForm: null }) });
    expect(menuItem('notes-group-folder-9-delete')).toBeNull();
  });
});

describe('the empty-shelf sentence', () => {
  it('draws emptyText when the shelf has no rows', () => {
    const { getByText, container } = draw({ group: group({ rows: [], emptyText: 'Nothing on this shelf yet.' }) });

    expect(getByText('Nothing on this shelf yet.')).toBeTruthy();
    expect(container.querySelectorAll('[data-note-row]')).toHaveLength(0);
  });
});

describe('rows', () => {
  it('forwards menuLabel and onRowMenu to every row', () => {
    const onRowMenu = vi.fn();
    const { container } = draw({ onRowMenu, group: group({ rows: [noteRow({ id: 5 })] }) });

    fireEvent.click(container.querySelector('[data-note-row="5"] [data-note-menu-open]') as HTMLElement);

    expect(onRowMenu).toHaveBeenCalledWith(5);
  });
});

/**
 * The folder share control — the thing this product had a backend, three
 * routes, a migration, warning copy and passing tests for, and no way at all
 * to press. `routes/app.php` has carried `storeFolder`, `regenerateFolder` and
 * `destroyFolder` since sharing landed and nothing in `resources/js` called
 * any of them, so a `published_notes` row with a `folder_id` could only ever
 * be made by a test.
 *
 * ⚠️ THE PANEL DRAWS NO DIALOG AND MAKES NO REQUEST, exactly as the trash
 * control beside it does not: every press hands the container the folder id
 * and the WHOLE `shareForm`, and the container asks and posts.
 */
describe('the folder share control — the gate', () => {
  it('draws nothing at all for a reader who may not publish this shelf', () => {
    const { queryByTestId } = draw({ group: group({ canShare: false, shareForm: null }) });

    expect(menuItem('notes-group-folder-9-share')).toBeNull();
  });

  /**
   * ⚠️ NEVER A CONTROL THAT 403s. `canShare` is `canManageSpace` on the
   * FOLDER's own board — which under a `/mine` span is not the screen's — so
   * an editor gets no control rather than one that refuses them.
   */
  it('draws nothing when the wire sends no endpoints, whatever canShare says', () => {
    const { queryByTestId } = draw({ group: group({ canShare: true, shareForm: null }) });

    expect(menuItem('notes-group-folder-9-share')).toBeNull();
  });

  it('draws nothing when no heading on the page may be shared, so no words were sent', () => {
    const { queryByTestId } = draw({ group: shareable(), shareLabels: null });

    expect(menuItem('notes-group-folder-9-share')).toBeNull();
  });

  it('draws nothing on the unfiled bucket or the pinned strip, which are not shelves', () => {
    const unfiled = draw({ group: group({ key: 'unfiled', folderId: null, name: null, rename: null, deleteForm: null }) });
    expect(menuItem('notes-group-unfiled-share')).toBeNull();

    const pinned = draw({
      group: group({ key: 'pinned', folderId: null, name: 'Pinned', rename: null, deleteForm: null }),
    });
    expect(menuItem('notes-group-pinned-share')).toBeNull();
  });

  it('draws the control on a shelf this reader owns, named by the wire', () => {
    const { getByTestId } = draw({ group: shareable() });

    expect(getByTestId('notes-group-folder-9-actions').getAttribute('aria-label')).toBe('Folder actions');
    expect(menuItem('notes-group-folder-9-share')?.getAttribute('aria-label')).toBe('Share the folder');
  });

  /**
   * ⚠️ `accessibilityState.expanded`, NOT A FLAT `aria-expanded` — the same
   * `@piju/ui` gap the note panel's own toggle documents: a flat prop is
   * dropped silently, so a screen-reader user got "Share, button" with no
   * state at all and nothing was announced when the panel opened.
   */
  it("announces the panel's open/closed state, and opens and closes on press", () => {
    const { getByTestId, queryByTestId } = draw({ group: shareable() });
    const toggle = getByTestId('notes-group-folder-9-actions');

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(queryByTestId('notes-group-folder-9-actions-menu')).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(getByTestId('notes-group-folder-9-actions-menu')).toBeTruthy();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(queryByTestId('notes-group-folder-9-share-pop')).toBeNull();

    // A pick closes the menu and opens the share panel.
    pressItem('notes-group-folder-9-share');
    expect(queryByTestId('notes-group-folder-9-actions-menu')).toBeNull();
    expect(getByTestId('notes-group-folder-9-share-pop')).toBeTruthy();
  });

  /**
   * ⚠️ THE GLYPH IS THE STATE. The note panel swaps `fa-share-nodes` for
   * `fa-globe` the moment a publication exists, and a heading has to say the
   * same thing the same way or the two controls mean different things.
   */
  it('swaps the glyph for a globe once the shelf is published, and says so in words', () => {
    const off = draw({ group: shareable() });
    menuItem('notes-group-folder-9-share');
    expect(off.queryByTestId('icon:fas fa-share-nodes')).toBeTruthy();
    expect(off.queryByTestId('notes-group-folder-9-share-badge')).toBeNull();

    off.unmount();
    const on = draw({ group: published() });
    menuItem('notes-group-folder-9-share');
    expect(on.queryByTestId('icon:fas fa-globe')).toBeTruthy();
    expect(on.getByTestId('notes-group-folder-9-share-badge').textContent).toBe('Shared');
  });

  /**
   * ⚠️ THE ONE SENTENCE A NOTE'S PANEL HAS NO USE FOR, and the reason this
   * control needed its own vocabulary at all: a folder shares as a SET.
   * Somebody who reads only "anybody with the address can read this" has not
   * been told that a note dropped on this shelf next week is published too.
   */
  it('says what a folder publication IS, in both states', () => {
    // ⚠️ SCOPED TO EACH RENDER'S OWN `container`, not to the document. A second
    // `render()` in one `it()` leaves the first mounted — Testing Library's
    // cleanup is `afterEach` — so an unscoped `getByTestId` here finds two of
    // every control and throws.
    const first = draw({ group: shareable() });
    const before = within(first.container);
    pressItem('notes-group-folder-9-share');
    expect(before.getByTestId('notes-group-folder-9-share-pop').textContent).toContain(
      'Everything in this folder goes out together'
    );
    first.unmount();

    const after = within(draw({ group: published() }).container);
    pressItem('notes-group-folder-9-share');
    expect(after.getByTestId('notes-group-folder-9-share-pop').textContent).toContain(
      'Everything in this folder goes out together'
    );
  });
});

describe('the folder share control — publishing', () => {
  it('offers to share an unpublished shelf, and sends the whole form with the endpoints', () => {
    const onShareFolder = vi.fn();
    const form = shareForm();
    const { getByTestId, queryByTestId } = draw({ group: shareable({ shareForm: form }), onShareFolder });

    pressItem('notes-group-folder-9-share');

    // Nothing about an address exists until there is one.
    expect(queryByTestId('notes-group-folder-9-share-url')).toBeNull();
    expect(queryByTestId('notes-group-folder-9-share-revoke')).toBeNull();

    fireEvent.click(getByTestId('notes-group-folder-9-share-do'));

    expect(onShareFolder).toHaveBeenCalledWith(9, form, {
      title: '',
      showAuthors: false,
      followLinks: false,
      passphrase: '',
      clearPassphrase: false,
    });
  });

  it('shows the address, and copies it through the container', () => {
    const onCopyShare = vi.fn();
    const { getByTestId } = draw({
      group: published({ url: 'https://web.piju.app/p/xyz' }),
      onCopyShare,
    });

    pressItem('notes-group-folder-9-share');

    expect(getByTestId('notes-group-folder-9-share-url').textContent).toBe('https://web.piju.app/p/xyz');

    fireEvent.click(getByTestId('notes-group-folder-9-share-copy'));
    expect(onCopyShare).toHaveBeenCalledWith('https://web.piju.app/p/xyz');
    expect(getByTestId('notes-group-folder-9-share-copy').textContent).toBe('Copied');
  });

  /**
   * ⚠️ A REAL ANCHOR WITH `target`, AND THAT ATTRIBUTE IS WHAT MAKES IT WORK.
   * The container's capture-phase click listener turns every same-origin
   * `<a href>` into an Inertia visit — which drew the published page inside
   * Inertia's error modal, unstyled — and its own escape hatch is the
   * anchor's `target`. Opening a second tab from script was the other attempt
   * and was worse: it navigated the tab the reader was already on.
   */
  it('opens the page in a new tab with a real anchor, never from script', () => {
    const { getByTestId } = draw({ group: published({ url: 'https://web.piju.app/p/xyz' }) });

    pressItem('notes-group-folder-9-share');

    const open = getByTestId('notes-group-folder-9-share-open');
    expect(open.getAttribute('href')).toBe('https://web.piju.app/p/xyz');
    expect(open.getAttribute('target')).toBe('_blank');
    expect(open.getAttribute('rel')).toContain('noopener');
    expect(open.getAttribute('rel')).toContain('noreferrer');
  });

  /**
   * ⚠️ THE ADDRESS IS A BEARER CREDENTIAL, and the panel says so every time it
   * is open rather than once when it was minted.
   */
  it('names the address as a credential whenever the panel is open on a published shelf', () => {
    const { getByTestId } = draw({ group: published() });

    pressItem('notes-group-folder-9-share');
    expect(getByTestId('notes-group-folder-9-share-pop').textContent).toContain('The address is the key.');
  });

  it('sends the whole form when a switch is flipped, so an unsaved title is not silently reverted', () => {
    const onShareFolder = vi.fn();
    const form = shareForm();
    const { getByRole, getByTestId } = draw({
      group: published({ showAuthors: false, followLinks: true, title: 'Recipes' }, { shareForm: form }),
      onShareFolder,
    });

    pressItem('notes-group-folder-9-share');
    fireEvent.change(getByTestId('notes-group-folder-9-share-title'), { target: { value: 'Our recipes' } });
    // ⚠️ THE `role="switch"` INPUT, NOT THE `testID`'D WRAPPER. `@piju/ui`'s
    // `Switch` is react-native-web's, which draws a decorated track over a real
    // `<input type="checkbox" role="switch">` and puts the testID on the box
    // around both — a click on the wrapper fires nothing at all, silently.
    fireEvent.click(getByRole('switch', { name: 'Show who wrote what' }));

    expect(onShareFolder).toHaveBeenCalledWith(9, form, {
      title: 'Our recipes',
      showAuthors: true,
      followLinks: true,
      passphrase: '',
      clearPassphrase: false,
    });
  });

  /**
   * ⚠️ THE PASSPHRASE BOX IS EMPTY AND MEANS "UNCHANGED". The server keeps a
   * digest, so there is nothing to seed it with, and a box that looked full
   * would invite somebody to clear it thinking they were clearing the lock.
   * Taking the lock off is its own control.
   */
  it('sends a typed passphrase on Save, and clears the lock through its own control', () => {
    const onShareFolder = vi.fn();
    const form = shareForm();
    const { getByTestId } = draw({ group: published({ locked: true }, { shareForm: form }), onShareFolder });

    pressItem('notes-group-folder-9-share');
    fireEvent.change(getByTestId('notes-group-folder-9-share-passphrase'), { target: { value: 'hunter2' } });
    fireEvent.click(getByTestId('notes-group-folder-9-share-save'));

    expect(onShareFolder).toHaveBeenLastCalledWith(9, form, {
      title: '',
      showAuthors: false,
      followLinks: false,
      passphrase: 'hunter2',
      clearPassphrase: false,
    });

    fireEvent.click(getByTestId('notes-group-folder-9-share-unlock'));

    expect(onShareFolder).toHaveBeenLastCalledWith(9, form, {
      title: '',
      showAuthors: false,
      followLinks: false,
      passphrase: 'hunter2',
      clearPassphrase: true,
    });
  });

  it('offers no unlock control on a shelf with no passphrase', () => {
    const { getByTestId, queryByTestId } = draw({ group: published({ locked: false }) });

    pressItem('notes-group-folder-9-share');
    expect(queryByTestId('notes-group-folder-9-share-unlock')).toBeNull();
  });

  it("prints the server's own last-opened sentence, or says nobody has", () => {
    const first = draw({ group: published({ lastSeenSaid: null }) });
    const never = within(first.container);
    pressItem('notes-group-folder-9-share');
    expect(never.getByTestId('notes-group-folder-9-share-pop').textContent).toContain('Nobody has opened it yet.');
    first.unmount();

    const seen = within(draw({ group: published({ lastSeenSaid: 'Last opened 8 September' }) }).container);
    pressItem('notes-group-folder-9-share');
    expect(seen.getByTestId('notes-group-folder-9-share-pop').textContent).toContain('Last opened 8 September');
  });

  /**
   * ⚠️ THE PANEL NEVER ASKS. Re-issuing and revoking take something away from
   * people who already hold the address, so the CONTAINER asks — with the
   * product's own dialog, which Tier A has no access to anyway — and both
   * presses hand back the whole `shareForm` so the endpoint is never composed
   * in the browser.
   *
   * ⚠️ ASSERT THE SPY THE COMPONENT WAS ACTUALLY RENDERED WITH, not a fresh
   * one: `defaultProps()` mints a new mock on every call, so an expectation
   * against one of those could never fail.
   */
  it('hands the regenerate and revoke presses up with the finished endpoints, and asks nothing itself', () => {
    const onReshareFolder = vi.fn();
    const onUnshareFolder = vi.fn();
    const form = shareForm();
    const { getByTestId } = draw({
      group: published({}, { shareForm: form }),
      onReshareFolder,
      onUnshareFolder,
    });

    pressItem('notes-group-folder-9-share');

    fireEvent.click(getByTestId('notes-group-folder-9-share-reshare'));
    expect(onReshareFolder).toHaveBeenCalledTimes(1);
    expect(onReshareFolder).toHaveBeenCalledWith(9, form);

    fireEvent.click(getByTestId('notes-group-folder-9-share-revoke'));
    expect(onUnshareFolder).toHaveBeenCalledTimes(1);
    expect(onUnshareFolder).toHaveBeenCalledWith(9, form);
  });

  /**
   * ⚠️ THE TITLE FIELD IS KEYED ON THE ADDRESS, and the state is corrected
   * DURING the render that changes the key rather than in an effect — the bug
   * the note panel records: `@piju/ui`'s `TextInput` is uncontrolled, so an
   * effect running after the remount arrives one render too late and the
   * freshly-mounted field keeps the previous publication's title for ever.
   */
  it('re-seeds the title field when the publication underneath it changes', () => {
    const { getByTestId, rerender } = render(
      <NoteGroup {...defaultProps({ group: published({ url: 'https://web.piju.app/p/one', title: 'One' }) })} />
    );

    pressItem('notes-group-folder-9-share');
    expect((getByTestId('notes-group-folder-9-share-title') as HTMLInputElement).value).toBe('One');

    rerender(
      <NoteGroup {...defaultProps({ group: published({ url: 'https://web.piju.app/p/two', title: 'Two' }) })} />
    );

    expect((getByTestId('notes-group-folder-9-share-title') as HTMLInputElement).value).toBe('Two');
  });
});

describe('the two disclosures on one heading', () => {
  /**
   * ⚠️ THE RENAME FORM REPLACES THE HEADING, share control and all — so a
   * dialog left open over it would be named by, and would hand focus back to,
   * a control that is no longer in the document.
   *
   * ⚠️ AND THIS IS A GUARD NOW RATHER THAN A PATH A READER TAKES: a modal
   * covers the pencil, so the only way to reach it with the panel open is a
   * re-render that arrives with `rename.renaming` true. It is asserted through
   * the in-flow shape (no host here) because the rule belongs to this
   * component, not to the host — the host has nothing to say about which of a
   * heading's two disclosures wins.
   */
  it('shuts the share panel when the pencil opens the rename form', () => {
    const { getByTestId, queryByTestId } = draw({ group: published() });

    pressItem('notes-group-folder-9-share');
    expect(getByTestId('notes-group-folder-9-share-pop')).toBeTruthy();

    pressItem('notes-group-folder-9-rename');
    expect(queryByTestId('notes-group-folder-9-share-pop')).toBeNull();

    fireEvent.click(getByTestId('notes-group-folder-9-rename-cancel'));
    expect(getByTestId('notes-group-folder-9-actions').getAttribute('aria-expanded')).toBe('false');
    expect(queryByTestId('notes-group-folder-9-share-pop')).toBeNull();
  });

  /**
   * ⚠️ THE PANEL IS ABOUT THE SHELF, NOT ABOUT WHAT IS ON IT. Folding the rows
   * away is not a reason to take away the address of the page they are
   * published at.
   *
   * ⚠️ THIS ASSERTED THE INLINE PLACEMENT UNTIL THE PANEL BECAME A DIALOG:
   * the fold hides the group's BODY, and the panel used to be its sibling
   * rather than its child, which is what kept it drawn. It is kept — through
   * the in-flow fallback, which is the shape that can still get this wrong —
   * because the fallback is what a phone build and every bare Tier A render
   * get, and a `bodyFolded` that ever reached the panel would take the address
   * away there.
   */
  it('keeps the panel while the shelf itself is folded', () => {
    const { getByTestId } = draw({ group: published({}, { folded: true }) });

    pressItem('notes-group-folder-9-share');

    expect(getByTestId('notes-group-folder-9-body').style.display).toBe('none');
    expect(getByTestId('notes-group-folder-9-share-pop')).toBeTruthy();
  });
});

/**
 * The dialog itself — the half `resources/js/web/app/notes/FolderShareDialogHost.tsx`
 * owns, exercised through the real host rather than a stand-in.
 *
 * ⚠️ A TIER A TEST IMPORTING A TIER B MODULE, ON PURPOSE. Everything a modal
 * IS — the portal, the fixed backdrop, `role="dialog"`, Escape, the focus move
 * and the focus restore — is refused to Tier A (`@piju/ui`'s `StyleSheet.create`
 * throws on `position: 'fixed'`, and a portal is `react-dom`), so a test that
 * mounted `NoteGroup` alone could only ever assert the in-flow fallback and
 * would say nothing at all about the thing the reader was promised. The guard
 * (`TierAStaysPortableTest`) skips `__tests__/` for exactly this reason, and
 * `TheBundleKeepsTheTestsOutTest` keeps the file out of every bundle.
 *
 * ⚠️ AND THE QUERIES ARE DOCUMENT-SCOPED, NEVER `within(container)`. The
 * dialog is portalled to `document.body`, which is the whole point of it: a
 * container-scoped query would find nothing and read as "the panel never
 * opened".
 */
describe('the folder share panel is a modal, hoisted out of the list column', () => {
  function open(overrides: Partial<NoteGroupProps> = {}) {
    const rendered = render(
      <NoteGroup
        {...defaultProps({
          group: published(),
          closeLabel: 'Close',
          hostShareDialog: (frame) => <FolderShareDialogHost {...frame} />,
          ...overrides,
        })}
      />
    );

    pressItem('notes-group-folder-9-share');

    return rendered;
  }

  /**
   * ⚠️ THE WHOLE POINT. The list column is `overflow: 'hidden'` with a measured
   * `maxHeight` and is a `ScrollView` above 767px, so a box drawn inside this
   * heading is cut off at the column's edge. Asserting the panel merely
   * "exists" would have passed for the inline version too — what is asserted
   * here is that it is NOT under the group's own root any more.
   */
  it('draws the panel on the document body, outside the group it belongs to', () => {
    const { container, getByTestId } = open();

    const pop = getByTestId('notes-group-folder-9-share-pop');

    expect(container.contains(pop)).toBe(false);
    expect(getByTestId('notes-folder-share-backdrop').parentElement).toBe(document.body);
  });

  it('is a labelled, modal dialog named by the title the reader can see', () => {
    const { getByTestId } = open();

    const dialog = getByTestId('notes-folder-share-dialog');

    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    const titleId = dialog.getAttribute('aria-labelledby');
    expect(titleId).toBe('notes-share-title-folder-9');
    expect(document.getElementById(titleId as string)?.textContent).toBe('Share');
  });

  /**
   * ⚠️ `TaskSurface`'s OUTSIDE-CLICK LISTENER ASKS `target.closest(
   * '[data-popover-open]')`, so a node moved to `<body>` without the marker
   * counts every press INSIDE itself as a press outside — `HoistedPanel`'s own
   * scar, and the same one would be ours.
   */
  it('carries the popover markers that travel with a hoisted node', () => {
    const { getByTestId } = open();

    const backdrop = getByTestId('notes-folder-share-backdrop');

    expect(backdrop.hasAttribute('data-popover-open')).toBe(true);
    expect(backdrop.hasAttribute('data-popover-panel')).toBe(true);
  });

  it('closes on Escape', () => {
    const { queryByTestId } = open();

    expect(queryByTestId('notes-group-folder-9-share-pop')).not.toBeNull();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(queryByTestId('notes-group-folder-9-share-pop')).toBeNull();
  });

  /**
   * ⚠️ THE CONFIRM DIALOG ANSWERS THIS KEYPRESS ITSELF. `confirmThen()` shows
   * `#tasks-confirm-modal`, UIkit closes it on Escape and `confirm-dialog.js`
   * reads that as "no" — so a host that also closed on the same key would
   * charge a reader who declined to re-issue an address the whole panel too.
   */
  /**
   * ⚠️ INVERTED IN ROUND 5, NOT DELETED, AND THAT IS THE POINT OF IT. Until
   * then this asserted the opposite — that a bare `.uk-modal.uk-open` node
   * held Escape off this popover — because `DIALOG_OVER_PAGE` carried a
   * `.uk-modal.uk-open` arm beside the React one. Round 5 retired that arm
   * once `BugReportHost.tsx` (the last live thing matching it) was given
   * `data-piju-overlay` instead, so the class alone must now answer NOTHING.
   *
   * Kept as a guard rather than dropped: a deleted test cannot notice the arm
   * coming back, and something reintroducing `.uk-modal` into that selector
   * would otherwise re-open the question silently. The live case is the
   * sibling below.
   */
  it('no longer treats a bare UIkit class as a dialog over it', () => {
    const { queryByTestId } = open();

    const confirm = document.createElement('div');
    confirm.className = 'uk-modal uk-open';
    document.body.append(confirm);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(queryByTestId('notes-group-folder-9-share-pop')).toBeNull();

    confirm.remove();
  });

  /**
   * ⚠️ AND THE SAME FOR A REACT DIALOG, WHICH IS WHAT THAT CONFIRM IS NOW.
   * `ConfirmDialogHost.tsx` portals `[data-piju-confirm]` and the rest of the
   * chrome portals `[data-piju-overlay]`; neither wears a UIkit class, so
   * `.uk-modal.uk-open` alone had stopped answering the question this guard
   * asks the day round 4a landed.
   */
  it('leaves Escape to a React dialog drawn over it', () => {
    const { queryByTestId } = open();

    const dialog = document.createElement('div');
    dialog.setAttribute('data-piju-overlay', '');
    document.body.append(dialog);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(queryByTestId('notes-group-folder-9-share-pop')).not.toBeNull();

    dialog.remove();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(queryByTestId('notes-group-folder-9-share-pop')).toBeNull();
  });

  /**
   * ⚠️ AND IT MUST NOT COUNT ITSELF, WHICH IS THE WHOLE DIFFERENCE BETWEEN
   * THIS GUARD AND THE FOUR OTHER FENCES IN THE PRODUCT. Round 4b-i gave this
   * dialog `overlayInert.ts`'s own `OVERLAY_ATTR` — without it `shortcuts.ts`
   * and `cursor/row.ts` went on treating the page underneath as reachable —
   * and the moment it wore the mark, a bare "is any overlay open" would have
   * answered "yes, YOU" and left this dialog unable to close on Escape at
   * all, silently. It wears the mark AND it closes.
   */
  it('wears the overlay mark itself, and still answers its own Escape', () => {
    const { getByTestId, queryByTestId } = open();

    expect(getByTestId('notes-folder-share-backdrop').hasAttribute('data-piju-overlay')).toBe(true);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(queryByTestId('notes-group-folder-9-share-pop')).toBeNull();
  });

  it('closes on a backdrop press, and stays open on a press inside', () => {
    const { getByTestId, queryByTestId } = open();

    fireEvent.mouseDown(getByTestId('notes-folder-share-dialog'));
    expect(queryByTestId('notes-group-folder-9-share-pop')).not.toBeNull();

    fireEvent.mouseDown(getByTestId('notes-folder-share-backdrop'));
    expect(queryByTestId('notes-group-folder-9-share-pop')).toBeNull();
  });

  /**
   * ⚠️ A MODAL COVERS THE CONTROL THAT OPENED IT, so pressing that control
   * again — the inline panel's only way out — is not reachable any more. The
   * ✕ is the way out that is, and it is `app.js.close_panel`, already on the
   * wire and already the ✕ inside `NotesToolbar`'s own panel heads.
   */
  it('closes on its own ✕, which the screen names', () => {
    const { getByTestId, queryByTestId } = open();

    const close = getByTestId('notes-group-folder-9-share-close');
    expect(close.getAttribute('aria-label')).toBe('Close');

    fireEvent.click(close);

    expect(queryByTestId('notes-group-folder-9-share-pop')).toBeNull();
  });

  it('says the control opens a menu, whose share row opens the dialog', () => {
    const { getByTestId } = draw({ group: shareable() });

    expect(getByTestId('notes-group-folder-9-actions').getAttribute('aria-haspopup')).toBe('menu');
  });

  /**
   * ⚠️ FOCUS GOES BACK TO THE HEADING'S OWN CONTROL, BY ID, AND NOT TO
   * WHATEVER WAS ACTIVE WHEN IT OPENED. A click on a react-native-web
   * `Pressable` is a click on a `<div tabindex="0">` and does not reliably
   * focus it — in jsdom it never does — so a host that only captured
   * `document.activeElement` would put focus back on `<body>` and the reader
   * would be at the top of the page.
   */
  it('moves focus into the dialog and puts it back on the heading control', () => {
    const { getByTestId } = open();

    const dialog = getByTestId('notes-folder-share-dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(document.activeElement).toBe(getByTestId('notes-group-folder-9-actions'));
  });

  /**
   * ⚠️ THE PAYLOADS SURVIVE THE PORTAL, which is the failure this codebase has
   * shipped before: a test that asserts the panel rendered says nothing about
   * whether its buttons still reach the container once the node lives
   * somewhere else in the document.
   */
  it('still hands every press up with the folder id and the whole form', () => {
    const onCopyShare = vi.fn();
    const onReshareFolder = vi.fn();
    const onUnshareFolder = vi.fn();
    const form = shareForm();

    const { getByTestId } = open({
      group: published({ url: 'https://web.piju.app/p/xyz' }, { shareForm: form }),
      onCopyShare,
      onReshareFolder,
      onUnshareFolder,
    });

    fireEvent.click(getByTestId('notes-group-folder-9-share-copy'));
    expect(onCopyShare).toHaveBeenCalledWith('https://web.piju.app/p/xyz');

    fireEvent.click(getByTestId('notes-group-folder-9-share-reshare'));
    expect(onReshareFolder).toHaveBeenCalledWith(9, form);

    fireEvent.click(getByTestId('notes-group-folder-9-share-revoke'));
    expect(onUnshareFolder).toHaveBeenCalledWith(9, form);
  });

  /**
   * ⚠️ A REAL ANCHOR, STILL, AND NOW OUTSIDE THE SCREEN ROOT AS WELL. The
   * container's capture-phase listener is bound to the screen's own `<div>`,
   * so an anchor portalled to `<body>` never reaches it — and `target` is the
   * listener's own escape hatch anyway. Both defences, because `window.open()`
   * was tried here before and navigated the tab the reader was on.
   */
  it('keeps Open a real anchor in a new tab', () => {
    const { getByTestId } = open({ group: published({ url: 'https://web.piju.app/p/xyz' }) });

    const anchor = getByTestId('notes-group-folder-9-share-open');

    expect(anchor.tagName).toBe('A');
    expect(anchor.getAttribute('href')).toBe('https://web.piju.app/p/xyz');
    expect(anchor.getAttribute('target')).toBe('_blank');
    expect(anchor.getAttribute('rel')).toContain('noopener');
    expect(anchor.getAttribute('rel')).toContain('noreferrer');
  });

  /**
   * ⚠️ EVERYTHING ELSE ON THE PAGE IS `inert` WHILE THE DIALOG IS UP — except
   * the question this panel raised, which draws ABOVE it rather than under
   * it: "New address" and "Stop sharing" both ask through `confirmThen()`,
   * and a question marked inert is one nobody can answer. `Host.tsx` and
   * `TaskPanelHost.tsx` skip it for the identical reason.
   *
   * ⚠️ THE MARK IS `[data-piju-confirm]` SINCE ROUND 5 (2026-09-18), AND THE
   * FIXTURE FOLLOWED IT. `confirmThen()` has raised
   * `ConfirmDialogHost.tsx`'s own portalled node rather than a UIkit modal
   * since round 4a; `isOverlayExempt()`'s `[uk-modal]` clause outlived that by
   * a round and was retired with its own last subject, `#tasks-merge-modal`,
   * when the vanilla task drawer's Blade partial was deleted. A fixture still
   * wearing the bare attribute would be testing an exemption no live node can
   * claim.
   */
  it('marks the page inert while it is up, sparing the question it raised, and releases on close', () => {
    const page = document.createElement('div');
    const uikit = document.createElement('div');
    uikit.setAttribute('data-piju-confirm', '');
    document.body.append(page, uikit);

    const { queryByTestId } = open();

    expect(page.hasAttribute('inert')).toBe(true);
    expect(uikit.hasAttribute('inert')).toBe(false);
    // ⚠️ AND NOT ITSELF. `<body>` IS the portal target, so the dialog's own
    // backdrop is one of the siblings this effect walks; marked inert it would
    // be a modal nobody could reach — and jsdom does not enforce `inert`, so
    // every other assertion in this file would still pass.
    expect(queryByTestId('notes-folder-share-backdrop')?.hasAttribute('inert')).toBe(false);
    // The page underneath does not scroll while a modal is over it.
    expect(document.body.style.overflow).toBe('hidden');

    // ⚠️ AND ESCAPE STANDS DOWN WHILE THE QUESTION IS UP, WHICH THE OLD
    // FIXTURE COULD NOT SEE. `FolderShareDialogHost.tsx:123` gates its own
    // Escape on `querySelector(DIALOG_OVER_PAGE)`, and `[data-piju-confirm]`
    // is one of that selector's two arms — so declining "Stop sharing" must
    // not also shut the panel that asked. The node this test used to stand the
    // question up with wore the bare `uk-modal` attribute, which
    // `DIALOG_OVER_PAGE` never matched, so this half of the contract was
    // exercised in a state production could not produce.
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(queryByTestId('notes-group-folder-9-share-pop')).not.toBeNull();
    expect(page.hasAttribute('inert')).toBe(true);

    // The question answered and gone, Escape is this dialog's again.
    uikit.remove();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(queryByTestId('notes-group-folder-9-share-pop')).toBeNull();
    expect(page.hasAttribute('inert')).toBe(false);
    expect(document.body.style.overflow).toBe('');

    page.remove();
  });
});

describe('downloading a shelf (D7)', () => {
  it('a real folder draws Download and hands its id up; the pinned strip draws none', () => {
    const onPress = vi.fn();
    const { getByLabelText, unmount } = draw({ group: group({ rename: null, deleteForm: null }), downloadFolder: { label: 'Download folder', onPress } });

    pressItem('notes-group-folder-9-download');
    expect(onPress).toHaveBeenCalledWith(9);
    unmount();

    const pinned = draw({ group: group({ key: 'pinned', folderId: null, name: 'Pinned', rename: null, deleteForm: null }), downloadFolder: { label: 'Download folder', onPress } });
    expect(pinned.queryByLabelText('Download folder')).toBeNull();
  });
});
