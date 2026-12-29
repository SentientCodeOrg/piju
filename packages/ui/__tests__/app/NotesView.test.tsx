/**
 * `NotesView` — the list column and its foot. See `NotesView.tsx`'s own
 * docblock for what this file deliberately does NOT draw (the mast, the tab
 * strip) and the two slots it adds beyond this batch's own brief
 * (`drag`, `folderForm`), both grounded in the top-level props table and in
 * `notes.blade.php`'s own markup.
 */

import { act, fireEvent, render } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  NoteFolderShareLabels,
  NoteGroupShape,
  NoteGroupShareForm,
  NoteShareDialogFrame,
} from '../../components/app/NoteGroup';
import type { NoteListRowShape } from '../../components/app/NoteListRow';
import { NotesView, type NotesViewProps } from '../../components/app/NotesView';
import { NotesToolbar } from '../../components/app/NotesToolbar';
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

function noteGroup(overrides: Partial<NoteGroupShape> = {}): NoteGroupShape {
  return {
    key: 'unfiled',
    folderId: null,
    name: null,
    glyph: 'fas fa-inbox',
    count: 1,
    where: null,
    folded: false,
    emptyText: null,
    draggable: false,
    zone: false,
    rename: null,
    deleteForm: null,
    // The unfiled bucket's own three: it is not a shelf and cannot be published.
    shared: false,
    canShare: false,
    share: null,
    shareForm: null,
    rows: [noteRow()],
    ...overrides,
  };
}

function shareForm(overrides: Partial<NoteGroupShareForm> = {}): NoteGroupShareForm {
  return {
    action: '/notes/folders/4/share',
    regenerateUrl: '/notes/folders/4/share/regenerate',
    revokeUrl: '/notes/folders/4/share/delete',
    label: 'Share the folder',
    ...overrides,
  };
}

/**
 * `folderShareLabels` — screen-level, said once. Only the handful this file's
 * own assertions read is spelled out honestly; the rest are placeholders,
 * because what `NotesView` owes this prop is forwarding it whole.
 */
function shareWords(): NoteFolderShareLabels {
  return {
    title: 'Share',
    hint: 'Anybody holding the address can read this.',
    setHint: 'Everything in this folder goes out together.',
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
  };
}

function defaultProps(overrides: Partial<NotesViewProps> = {}): NotesViewProps {
  return {
    list: {
      pinned: null,
      groups: [noteGroup()],
      empty: null,
      hint: null,
    },
    drag: { on: true, notice: null },
    folderForm: null,
    toolbar: <div data-testid="slot-toolbar" />,
    pane: <div data-testid="slot-pane" />,
    paneOpen: false,
    // ⚠️ REQUIRED, AND THE FIXTURE NEVER SAID IT — `tsc` sees what vitest
    // cannot. Left out, the spread typed it `string | null | undefined` and
    // the whole object stopped satisfying `NotesViewProps`; worse in the
    // browser, where `props.newNoteHref !== null` is TRUE for `undefined`, so
    // this fixture drew a "New note" link with no address in it. `null` is a
    // reader who may not write, which is what every test below assumes.
    newNoteHref: null,
    menuLabel: 'Actions',
    icon,
    onRowMenu: vi.fn(),
    onToggleFold: vi.fn(),
    onRenameFolder: vi.fn(),
    onDeleteFolder: vi.fn(),
    onCreateFolder: vi.fn(),
    shareLabels: shareWords(),
    onShareFolder: vi.fn(),
    onReshareFolder: vi.fn(),
    onUnshareFolder: vi.fn(),
    onCopyShare: vi.fn(),
    ...overrides,
  };
}

function realToolbar(): React.ReactElement {
  return (
    <NotesToolbar
      pickers={{ folder: null, editor: null, label: null, sort: { glyph: 'fas fa-sort', tooltip: 'Sort', current: '', title: 'SORT', on: false, options: [] } as never }}
      search={{ action: '', value: '', hidden: [], placeholder: 'Search', label: 'Search' }}
      pinnedOnly={{ on: false, href: '#', label: 'Pinned' }}
      sharedOnly={null}
      clearHref={null}
      labels={{ folder: 'Folder', editor: 'Editor', label: 'Label', sort: 'Sort' }}
      clearLabel="Clear"
      icon={() => null}
      openPicker={null}
      onTogglePicker={vi.fn()}
      onSearch={vi.fn()}
      testID="notes-toolbar"
    />
  );
}

function draw(overrides: Partial<NotesViewProps> = {}) {
  return render(<NotesView {...defaultProps()} {...overrides} />);
}

/**
 * ⚠️ THE WINDOW HAS TO MOVE FOR THE PHONE LAYOUT TO DRAW AT ALL — F4.
 * `useWindowDimensions` measures in an effect and listens for `resize`
 * (`Mast.test.tsx`'s own `widen()`, ported here); jsdom's own 1024 is
 * correctly "desktop" without saying so.
 */
function widen(to: number): void {
  (window as unknown as { innerWidth: number }).innerWidth = to;
  fireEvent(window, new Event('resize'));
}

afterEach(() => {
  (window as unknown as { innerWidth: number }).innerWidth = 1024;
});

describe('the three slots', () => {
  it('places the toolbar, the list and the pane', () => {
    const { getByTestId } = draw();

    expect(getByTestId('slot-toolbar')).toBeTruthy();
    expect(getByTestId('slot-pane')).toBeTruthy();
    expect(getByTestId('notes-list')).toBeTruthy();
  });

  it('heads the list card with the toolbar, OUTSIDE the clipping scroller, in a raised unclipped wrapper', () => {
    const { getByTestId } = draw();
    const toolbar = getByTestId('slot-toolbar');
    const list = getByTestId('notes-list');

    expect(list.contains(toolbar)).toBe(false);
    expect(toolbar.parentElement).toBe(list.parentElement);
    expect(toolbar.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(getComputedStyle(toolbar.parentElement as HTMLElement).overflow).not.toBe('hidden');
  });

  it('draws no create row when New note, Import and Template are all absent', () => {
    const { queryByTestId } = draw({ newNoteHref: null, importControl: null, templateControl: null });

    expect(queryByTestId('notes-list-head')).toBeNull();
  });

  it('stamps data-notes-list on the list column itself, one frame earlier than a layout effect could', () => {
    const { getByTestId } = draw();

    expect(getByTestId('notes-list').getAttribute('data-notes-list')).toBe('');
  });
});

describe('the pinned strip is a group, drawn beside the others', () => {
  it('draws list.pinned before list.groups', () => {
    const { container } = draw({
      list: {
        pinned: noteGroup({ key: 'pinned', name: 'Pinned', glyph: 'fas fa-thumbtack', rows: [noteRow({ id: 9 })] }),
        groups: [noteGroup({ key: 'folder-1', name: 'Recipes', rows: [noteRow({ id: 1 })] })],
        empty: null,
        hint: null,
      },
    });

    const order = Array.from(container.querySelectorAll('[data-note-row]')).map((node) => node.getAttribute('data-note-row'));
    expect(order).toEqual(['9', '1']);
  });
});

describe('the empty state', () => {
  it('shows list.empty only when there is truly no content', () => {
    const { getByTestId, getByText } = draw({
      list: { pinned: null, groups: [], empty: { title: 'No notes in this space yet.', hint: 'Start one.' }, hint: null },
    });

    expect(getByTestId('notes-empty')).toBeTruthy();
    expect(getByText('No notes in this space yet.')).toBeTruthy();
    expect(getByText('Start one.')).toBeTruthy();
  });

  it('prefers the real content over empty, defensively, when both are somehow present', () => {
    const { queryByTestId } = draw({
      list: { pinned: null, groups: [noteGroup()], empty: { title: 'No notes in this space yet.', hint: null }, hint: null },
    });

    expect(queryByTestId('notes-empty')).toBeNull();
  });
});

describe("the no-drag notice — moved out of this file, and it is the container's now", () => {
  it('draws nothing of its own for drag.notice, at the top of the column or anywhere else', () => {
    const { queryByTestId, queryByText } = draw({
      drag: { on: false, notice: 'Clear the filters to arrange this list.' },
    });

    expect(queryByTestId('notes-nodrag')).toBeNull();
    expect(queryByText('Clear the filters to arrange this list.')).toBeNull();
  });
});

/**
 * The "drop to pin" area — new behaviour, no Blade twin. It is a drop target
 * and nothing else: the gesture, the guard on an already-pinned note and the
 * write all live in `resources/js/web/noteDrag.ts` and the container. What this
 * file owes it is the marked element, in the right place, and only when a drop
 * could actually land on it.
 */
describe('the drop-to-pin area', () => {
  it('is drawn with the attribute the drag engine selects on', () => {
    const { getByTestId } = draw({ dragging: true, drag: { on: true, notice: null, pinLabel: 'Drop here to pin' } });
    const zone = getByTestId('notes-pin-zone');

    expect(zone.getAttribute('data-notes-pin-zone')).toBe('');
    expect(zone.textContent).toBe('Drop here to pin');
  });

  /**
   * ⚠️ THE POINT OF THE `dragging` PROP. The strip used to stand open for the
   * whole visit on any board where dragging was allowed — a dashed box asking
   * for a gesture nobody had started, which a reader has to learn to ignore.
   * `drag.on` says a drop is POSSIBLE; this says one is in flight.
   */
  it('is not drawn until a row is actually off the ground', () => {
    const off = draw({ drag: { on: true, notice: null, pinLabel: 'Drop here to pin' } });

    expect(off.queryByTestId('notes-pin-zone')).toBeNull();

    const held = draw({ dragging: true, drag: { on: true, notice: null, pinLabel: 'Drop here to pin' } });

    expect(held.queryByTestId('notes-pin-zone')).not.toBeNull();
  });

  it('is not drawn while dragging is off — a target that cannot take a drop is not offered', () => {
    const { queryByTestId } = draw({ dragging: true, drag: { on: false, notice: null, pinLabel: 'Drop here to pin' } });

    expect(queryByTestId('notes-pin-zone')).toBeNull();
  });

  it('is not drawn without a label from the wire, undefined or null alike', () => {
    expect(draw({ dragging: true, drag: { on: true, notice: null } }).queryByTestId('notes-pin-zone')).toBeNull();
    expect(draw({ dragging: true, drag: { on: true, notice: null, pinLabel: null } }).queryByTestId('notes-pin-zone')).toBeNull();
  });

  it('is not drawn over an empty board — there is nothing that could land on it', () => {
    const { queryByTestId, getByTestId } = draw({
      dragging: true,
      drag: { on: true, notice: null, pinLabel: 'Drop here to pin' },
      list: { pinned: null, groups: [], empty: { title: 'No notes in this space yet.', hint: null }, hint: null },
    });

    expect(getByTestId('notes-empty')).toBeTruthy();
    expect(queryByTestId('notes-pin-zone')).toBeNull();
  });

  it('sits above the pinned group, not below it', () => {
    const { getByTestId, container } = draw({
      dragging: true,
      drag: { on: true, notice: null, pinLabel: 'Drop here to pin' },
      list: {
        pinned: noteGroup({ key: 'pinned', name: 'Pinned', rows: [noteRow({ id: 9, pinned: true })] }),
        groups: [noteGroup()],
        empty: null,
        hint: null,
      },
    });

    const zone = getByTestId('notes-pin-zone');
    const pinnedRow = getByTestId('notes-group-row-9');

    // `DOCUMENT_POSITION_FOLLOWING` — the pinned strip comes AFTER the area.
    expect(zone.compareDocumentPosition(pinnedRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelectorAll('[data-notes-pin-zone]')).toHaveLength(1);
  });
});

describe('the drag hint (§5.4) — removed this round, see this file\'s own docblock', () => {
  it('draws nothing of its own for list.hint any more — Blade\'s position wins, and the container draws it once', () => {
    const { queryByTestId } = draw({
      list: { pinned: null, groups: [noteGroup()], empty: null, hint: { key: 'notes', text: 'Drag a note to reorder it.' } },
    });

    expect(queryByTestId('notes-drag-hint')).toBeNull();
  });
});

describe('the new-folder form under the list head (top-level folderForm prop)', () => {
  it('draws nothing when folderForm is null', () => {
    const { queryByTestId } = draw({ folderForm: null });
    expect(queryByTestId('notes-folder-new')).toBeNull();
  });

  it('sits above the notes, not after the last one', () => {
    const { getByTestId, getAllByTestId } = draw({
      folderForm: { action: '/notes/folders', placeholder: 'New folder', submitLabel: 'Add folder' },
    });
    const form = getByTestId('notes-folder-new');
    const first = getAllByTestId(/^notes-group/)[0];
    expect(form.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('behind the real toolbar, stays closed until its New folder button opens it, and closes on save and Escape', () => {
    const onCreateFolder = vi.fn();
    const toolbar = realToolbar();
    const { getByTestId, queryByTestId } = draw({
      toolbar,
      folderForm: { action: '/notes/folders', placeholder: 'New folder', submitLabel: 'Add folder' },
      onCreateFolder,
    });

    expect(queryByTestId('notes-folder-new')).toBeNull();
    fireEvent.click(getByTestId('notes-toolbar-new-folder-btn'));
    fireEvent.change(getByTestId('notes-folder-new-input'), { target: { value: 'Groceries' } });
    fireEvent.click(getByTestId('notes-folder-new-submit'));
    expect(onCreateFolder).toHaveBeenCalledWith('Groceries', '/notes/folders');
    expect(queryByTestId('notes-folder-new')).toBeNull();

    fireEvent.click(getByTestId('notes-toolbar-new-folder-btn'));
    fireEvent.keyDown(getByTestId('notes-folder-new-input'), { key: 'Escape' });
    expect(queryByTestId('notes-folder-new')).toBeNull();
  });

  it('calls onCreateFolder with the trimmed name and the finished action', () => {
    const onCreateFolder = vi.fn();
    const { getByTestId } = draw({
      folderForm: { action: '/notes/folders', placeholder: 'New folder', submitLabel: 'Add folder' },
      onCreateFolder,
    });

    fireEvent.change(getByTestId('notes-folder-new-input'), { target: { value: '  Groceries  ' } });
    fireEvent.click(getByTestId('notes-folder-new-submit'));

    expect(onCreateFolder).toHaveBeenCalledWith('Groceries', '/notes/folders');
  });

  it('does not call onCreateFolder for a blank name', () => {
    const onCreateFolder = vi.fn();
    const { getByTestId } = draw({
      folderForm: { action: '/notes/folders', placeholder: 'New folder', submitLabel: 'Add folder' },
      onCreateFolder,
    });

    fireEvent.click(getByTestId('notes-folder-new-submit'));

    expect(onCreateFolder).not.toHaveBeenCalled();
  });
});

describe('the row menu wires through to the container', () => {
  it('forwards onRowMenu from a row inside a rendered group', () => {
    const onRowMenu = vi.fn();
    const { container } = draw({
      onRowMenu,
      list: { pinned: null, groups: [noteGroup({ rows: [noteRow({ id: 3 })] })], empty: null, hint: null },
    });

    fireEvent.click(container.querySelector('[data-note-row="3"] [data-note-menu-open]') as HTMLElement);

    expect(onRowMenu).toHaveBeenCalledWith(3);
  });
});

describe('F4 — the phone collapse', () => {
  it('stays a row above 767px, whatever paneOpen says', () => {
    const { getByTestId } = draw({ paneOpen: true });

    expect(getByTestId('notes-columns').style.flexDirection).toBe('row');
    expect(getByTestId('notes-list').style.display).not.toBe('none');
  });

  it('stacks into a column at 767px and below, list first', () => {
    widen(767);
    const { getByTestId } = draw();

    expect(getByTestId('notes-columns').style.flexDirection).toBe('column');
  });

  it('does not stack at 768px — one pixel above Blade\'s own breakpoint', () => {
    widen(768);
    const { getByTestId } = draw();

    expect(getByTestId('notes-columns').style.flexDirection).toBe('row');
  });

  it('hides the list (display: none, not unmounted) at phone width exactly when paneOpen is true', () => {
    widen(375);

    const { getByTestId, rerender } = render(<NotesView {...defaultProps({ paneOpen: false })} />);
    expect(getByTestId('notes-list').style.display).not.toBe('none');
    // Still in the DOM either way — see this file's own docblock.
    expect(getByTestId('notes-list')).toBeTruthy();

    rerender(<NotesView {...defaultProps({ paneOpen: true })} />);
    expect(getByTestId('notes-list').style.display).toBe('none');
    expect(getByTestId('notes-list')).toBeTruthy();
  });

  it('never hides the list above 767px, even while paneOpen', () => {
    widen(1024);
    const { getByTestId } = draw({ paneOpen: true });

    expect(getByTestId('notes-list').style.display).not.toBe('none');
  });

  it('caps the list column\'s own height and scrolls it above 767px — the lost app.css:15537 rule', () => {
    const { getByTestId } = draw();

    expect(getByTestId('notes-list').style.maxHeight).not.toBe('');
    // A cap with `overflow: hidden` clips instead of scrolling — "New folder" sat below it.
    expect(getComputedStyle(getByTestId('notes-list')).overflowY).toBe('auto');
  });

  it('drops the height cap entirely at phone width, matching app.css\'s own max-height: none', () => {
    widen(375);
    const { getByTestId } = draw();

    expect(getByTestId('notes-list').style.maxHeight).toBe('');
  });
});

/**
 * The folder share control reaches every heading through this file, and every
 * one of these presses is a write the container makes — the same forwarding
 * `onRenameFolder`/`onDeleteFolder` already get, for a control that until now
 * had no way of being drawn at all.
 */
describe('the folder share control reaches the headings', () => {
  const shelf = (overrides: Partial<NoteGroupShape> = {}): NoteGroupShape =>
    noteGroup({
      key: 'folder-4',
      folderId: 4,
      name: 'Recipes',
      glyph: 'fas fa-folder',
      canShare: true,
      shareForm: shareForm(),
      ...overrides,
    });

  it('forwards the screen-level words, so a heading can draw the control at all', () => {
    const { getByTestId } = draw({ list: { pinned: null, groups: [shelf()], empty: null, hint: null } });

    expect(menuItem('notes-group-folder-4-share')?.getAttribute('aria-label')).toBe('Share the folder');
  });

  /**
   * ⚠️ THE WHOLE POINT OF THE PROP BEING SCREEN-LEVEL. `folderShareLabels` is
   * null when no heading on the page may be shared; dropped on the floor here,
   * every heading would silently lose its control while `canShare` still said
   * true.
   */
  it('draws no control anywhere when the screen sent no words', () => {
    const { queryByTestId } = draw({
      shareLabels: null,
      list: { pinned: null, groups: [shelf()], empty: null, hint: null },
    });

    expect(menuItem('notes-group-folder-4-share')).toBeNull();
  });

  it('forwards the publish press with the folder id, the finished endpoints and the whole form', () => {
    const onShareFolder = vi.fn();
    const form = shareForm();
    const { getByTestId } = draw({
      onShareFolder,
      list: { pinned: null, groups: [shelf({ shareForm: form })], empty: null, hint: null },
    });

    pressItem('notes-group-folder-4-share');
    fireEvent.click(getByTestId('notes-group-folder-4-share-do'));

    expect(onShareFolder).toHaveBeenCalledWith(4, form, {
      title: '',
      showAuthors: false,
      followLinks: false,
      passphrase: '',
      clearPassphrase: false,
    });
  });

  it('forwards the regenerate, revoke and copy presses of a published shelf', () => {
    const onReshareFolder = vi.fn();
    const onUnshareFolder = vi.fn();
    const onCopyShare = vi.fn();
    const form = shareForm();
    const { getByTestId } = draw({
      onReshareFolder,
      onUnshareFolder,
      onCopyShare,
      list: {
        pinned: null,
        groups: [
          shelf({
            shareForm: form,
            share: {
              url: 'https://web.piju.app/p/xyz',
              title: null,
              showAuthors: false,
              followLinks: false,
              locked: false,
              lastViewedAt: null,
              lastSeenSaid: null,
            },
          }),
        ],
        empty: null,
        hint: null,
      },
    });

    pressItem('notes-group-folder-4-share');

    fireEvent.click(getByTestId('notes-group-folder-4-share-copy'));
    expect(onCopyShare).toHaveBeenCalledWith('https://web.piju.app/p/xyz');

    fireEvent.click(getByTestId('notes-group-folder-4-share-reshare'));
    expect(onReshareFolder).toHaveBeenCalledWith(4, form);

    fireEvent.click(getByTestId('notes-group-folder-4-share-revoke'));
    expect(onUnshareFolder).toHaveBeenCalledWith(4, form);
  });

  /**
   * ⚠️ THE PINNED STRIP IS A GROUP AND TAKES THE SAME PROPS. It is not a shelf
   * — the server sends it `canShare: false` and no endpoints — but this file
   * builds its `NoteGroup` from a separate call site, so a forwarding that
   * covered only `list.groups` would be invisible until somebody published the
   * pinned strip, which they cannot.
   */
  it('forwards the same words and callbacks to the pinned strip, which draws no control', () => {
    const { queryByTestId } = draw({
      list: {
        pinned: noteGroup({ key: 'pinned', name: 'Pinned', glyph: 'fas fa-thumbtack' }),
        groups: [shelf()],
        empty: null,
        hint: null,
      },
    });

    expect(menuItem('notes-group-pinned-share')).toBeNull();
    expect(menuItem('notes-group-folder-4-share')).not.toBeNull();
  });
});

/**
 * The two props the folder share DIALOG needs, which this file is on the path
 * of and adds nothing to.
 *
 * ⚠️ A PROP DROPPED HERE IS A MODAL THAT SILENTLY BECOMES AN IN-FLOW BOX
 * AGAIN, clipped by this file's own list column — which is exactly the state
 * the dialog was built to leave. Nothing else in the tree would notice: the
 * panel still opens, still says everything it says, and still posts.
 */
describe('the folder share dialog reaches every heading', () => {
  const shelf = (overrides: Partial<NoteGroupShape> = {}): NoteGroupShape =>
    noteGroup({
      key: 'folder-4',
      folderId: 4,
      name: 'Recipes',
      glyph: 'fas fa-folder',
      canShare: true,
      shareForm: shareForm(),
      ...overrides,
    });

  it('forwards the host, with the frame the dialog is built from', () => {
    const frames: NoteShareDialogFrame[] = [];
    const { getByTestId } = draw({
      hostShareDialog: (frame) => {
        frames.push(frame);

        return <div data-testid="stub-share-dialog">{frame.children}</div>;
      },
      list: { pinned: null, groups: [shelf()], empty: null, hint: null },
    });

    pressItem('notes-group-folder-4-share');

    expect(getByTestId('stub-share-dialog')).toBeTruthy();
    expect(frames).toHaveLength(1);
    expect(frames[0]?.titleId).toBe('notes-share-title-folder-4');
    expect(frames[0]?.openerId).toBe('notes-share-folder-4');

    // ⚠️ THE CALLBACK, NOT ONLY THE IDS. A frame whose `onClose` did nothing
    // would render identically and leave a dialog nobody can shut. Wrapped in
    // `act` because this is the one call here that is not a `fireEvent`: the
    // host calls it out of React's own event handling (a `document` keydown, a
    // backdrop press) and so does this.
    act(() => frames[0]?.onClose());
    expect(getByTestId('notes-group-folder-4-actions').getAttribute('aria-expanded')).toBe('false');
  });

  it('forwards the ✕ the screen names', () => {
    const { getByTestId } = draw({
      shareCloseLabel: 'Close',
      list: { pinned: null, groups: [shelf()], empty: null, hint: null },
    });

    pressItem('notes-group-folder-4-share');

    expect(getByTestId('notes-group-folder-4-share-close').getAttribute('aria-label')).toBe('Close');
  });

  /**
   * ⚠️ THE PINNED STRIP IS A SECOND CALL SITE — the same gap the share
   * callbacks' own test above guards. It draws no share control of its own, so
   * what is asserted is that the shelf beside it still gets both props from a
   * render that also has a pinned strip in it.
   */
  it('forwards both to the shelf call site when a pinned strip is drawn too', () => {
    const frames: NoteShareDialogFrame[] = [];
    const { getByTestId, queryByTestId } = draw({
      shareCloseLabel: 'Close',
      hostShareDialog: (frame) => {
        frames.push(frame);

        return <div data-testid="stub-share-dialog">{frame.children}</div>;
      },
      list: {
        pinned: noteGroup({ key: 'pinned', name: 'Pinned', glyph: 'fas fa-thumbtack' }),
        groups: [shelf()],
        empty: null,
        hint: null,
      },
    });

    pressItem('notes-group-folder-4-share');

    expect(menuItem('notes-group-pinned-share')).toBeNull();
    expect(getByTestId('stub-share-dialog')).toBeTruthy();
    expect(getByTestId('notes-group-folder-4-share-close')).toBeTruthy();
  });
});

describe('From template (D3)', () => {
  it('draws the control on a row of its own under New note and Import', () => {
    const { getByTestId } = draw({ newNoteHref: '#new', importControl: <span data-testid="stub-import" />, templateControl: <span data-testid="stub-templates" /> });
    const row = getByTestId('notes-template-row');

    expect(row.contains(getByTestId('stub-templates'))).toBe(true);
    expect(row.contains(getByTestId('stub-import'))).toBe(false);
    expect(row.style.flexBasis).toBe('100%');
  });

  it('draws no row without the control', () => {
    expect(draw({ newNoteHref: '#new' }).queryByTestId('notes-template-row')).toBeNull();
  });
});

describe('the list folds to a rail beside an open note', () => {
  const labels = { hide: 'Hide the list', show: 'Show the list' };

  it('folds by its toolbar button and unfolds from the rail', () => {
    const { getByTestId, queryByTestId } = draw({ toolbar: realToolbar(), paneOpen: true, listToggleLabels: labels });

    fireEvent.click(getByTestId('notes-toolbar-collapse-btn'));
    expect(queryByTestId('notes-toolbar')).toBeNull();
    expect(getByTestId('notes-list').style.display === 'none' || getComputedStyle(getByTestId('notes-list')).display === 'none').toBe(true);

    fireEvent.click(getByTestId('notes-list-show'));
    expect(getByTestId('notes-toolbar')).toBeTruthy();
  });

  it('folds by itself when focus enters the note under 1200px, and not at 1200', () => {
    const pane = <input data-testid="slot-note-field" />;
    const { getByTestId, queryByTestId, unmount } = draw({ toolbar: realToolbar(), paneOpen: true, listToggleLabels: labels, pane });

    fireEvent.focus(getByTestId('slot-note-field'));
    expect(queryByTestId('notes-list-show')).not.toBeNull();
    unmount();

    widen(1200);
    const wide = draw({ toolbar: realToolbar(), paneOpen: true, listToggleLabels: labels, pane });
    fireEvent.focus(wide.getByTestId('slot-note-field'));
    expect(wide.queryByTestId('notes-list-show')).toBeNull();
  });

  it('slides the fold, and does not under less motion', () => {
    const open = { toolbar: realToolbar(), paneOpen: true, listToggleLabels: labels };
    const card = (): HTMLElement => document.querySelector('[data-testid="notes-list"]')!.parentElement as HTMLElement;

    const first = draw(open);
    expect(getComputedStyle(card()).transitionDuration).toBe('220ms');
    first.unmount();

    document.body.classList.add('tasks-reduce-motion');
    draw(open);
    expect(getComputedStyle(card()).transitionDuration).not.toBe('220ms');
    document.body.classList.remove('tasks-reduce-motion');
  });

  it('offers no fold with no note open, nor on a phone', () => {
    expect(draw({ toolbar: realToolbar(), paneOpen: false, listToggleLabels: labels }).queryByTestId('notes-toolbar-collapse-btn')).toBeNull();
    widen(375);
    expect(draw({ toolbar: realToolbar(), paneOpen: true, listToggleLabels: labels }).queryByTestId('notes-toolbar-collapse-btn')).toBeNull();
  });
});
