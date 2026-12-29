/**
 * Nested folders on the shared Tier A list — phase F of
 * dev-docs/2026-10-02-notes-bigger-items.md (D4): a heading indents by depth,
 * a folded parent hides its subtree, "New subfolder" while a level is left,
 * and "Move to…" offers only the moves the server allows.
 */

import { fireEvent, render, within } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  NoteGroup,
  folderMoveTargets,
  type FolderTreeEntry,
  type NoteFolderTreeLabels,
  type NoteGroupProps,
  type NoteGroupShape,
} from '../../components/app/NoteGroup';
import { NotesView, unfoldedGroups, type NotesViewProps } from '../../components/app/NotesView';
import { menuItem, pressItem } from './folderMenu';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

const words: NoteFolderTreeLabels = { newSub: 'New subfolder', moveTo: 'Move to…', topLevel: 'Top level', nameLabel: 'New subfolder' };

// A (0) › A1 (1) › A1a (2); B (0) — public.
const tree: FolderTreeEntry[] = [
  { id: 1, parentId: null, spaceId: 5, name: 'A', depth: 0, shared: false },
  { id: 2, parentId: 1, spaceId: 5, name: 'A1', depth: 1, shared: false },
  { id: 3, parentId: 2, spaceId: 5, name: 'A1a', depth: 2, shared: false },
  { id: 4, parentId: null, spaceId: 5, name: 'B', depth: 0, shared: true },
  { id: 9, parentId: null, spaceId: 6, name: 'Elsewhere', depth: 0, shared: false },
];

function shelf(id: number, depth: number, overrides: Partial<NoteGroupShape> = {}): NoteGroupShape {
  const entry = tree.find((one) => one.id === id);

  return {
    key: `folder-${id}`,
    folderId: id,
    name: entry?.name ?? `F${id}`,
    glyph: 'fas fa-folder',
    count: 0,
    where: null,
    folded: false,
    emptyText: null,
    draggable: false,
    zone: true,
    rename: { action: `/notes/folders/${id}/update`, cancelHref: '', value: entry?.name ?? '', label: 'Rename', nameLabel: 'Name', saveLabel: 'Save', cancelLabel: 'Cancel' },
    deleteForm: null,
    shared: false,
    canShare: false,
    share: null,
    shareForm: null,
    rows: [],
    depth,
    parentId: entry?.parentId ?? null,
    subfolderAction: depth < 2 ? '/spaces/5/notes/folders' : null,
    ...overrides,
  };
}

function drawGroup(overrides: Partial<NoteGroupProps> = {}) {
  const props: NoteGroupProps = {
    group: shelf(2, 1),
    menuLabel: null,
    icon,
    onRowMenu: vi.fn(),
    onToggleFold: vi.fn(),
    folderTree: tree,
    treeLabels: words,
    onCreateSubfolder: vi.fn(),
    onMoveFolder: vi.fn(),
    testID: 'g',
    ...overrides,
  };

  return { props, ...render(<NoteGroup {...props} />) };
}

describe('folderMoveTargets', () => {
  it('offers the top level and every shelf outside its subtree that keeps the subtree within three levels', () => {
    // A1 has a child, so its subtree is two levels: it fits only under a top-level shelf.
    const targets = folderMoveTargets(tree, 2, 'Top level');

    expect(targets.map((one) => [one.id, one.depth, one.current])).toEqual([[null, 0, false], [1, 1, true], [4, 1, false]]);
    expect(targets.find((one) => one.id === 4)?.shared).toBe(true);
  });

  it('a leaf may go two levels down, never into itself, never onto another board', () => {
    expect(folderMoveTargets(tree, 3, 'Top level').map((one) => one.id)).toEqual([null, 1, 2, 4]);
    expect(folderMoveTargets(tree, 1, 'Top level').map((one) => one.id)).toEqual([null]);
    // A top-level leaf is never offered itself.
    expect(folderMoveTargets(tree, 4, 'Top level').map((one) => one.id)).toEqual([null, 1, 2]);
  });
});

describe('a nested heading', () => {
  it('indents by its depth, heading and rows alike', () => {
    const { getByTestId } = drawGroup({ group: shelf(3, 2, { rows: [], emptyText: 'Empty' }) });

    expect(getByTestId('g-folder-3-toggle').parentElement?.style.paddingLeft).toBe('40px');
    expect(getByTestId('g-folder-3-body').style.paddingLeft).toBe('32px');
  });

  it('"New subfolder" posts the name under this shelf, and is gone at the third level', () => {
    const { props, getByTestId } = drawGroup();

    pressItem('g-folder-2-subfolder');
    fireEvent.change(getByTestId('g-folder-2-subfolder-input'), { target: { value: '  Receipts ' } });
    fireEvent.click(getByTestId('g-folder-2-subfolder-save'));

    expect(props.onCreateSubfolder).toHaveBeenCalledWith(2, 'Receipts', '/spaces/5/notes/folders');
    // Tier A gates on depth too, whatever endpoint it was handed.
    drawGroup({ group: shelf(3, 2, { subfolderAction: '/spaces/5/notes/folders' }) });
    expect(menuItem('g-folder-3-subfolder')).toBeNull();
  });

  it('"Move to…" lists the allowed places and says when the target is public', () => {
    const { props, getByTestId, queryByTestId } = drawGroup();

    pressItem('g-folder-2-move');
    const list = getByTestId('g-folder-2-move-list');
    expect(within(list).getByText('Top level')).toBeTruthy();
    expect(queryByTestId('g-folder-2-move-3')).toBeNull();

    fireEvent.click(getByTestId('g-folder-2-move-4'));
    expect(props.onMoveFolder).toHaveBeenCalledWith(2, 4, '/notes/folders/2/update', true);

    pressItem('g-folder-2-move');
    fireEvent.click(getByTestId('g-folder-2-move-top'));
    expect(props.onMoveFolder).toHaveBeenLastCalledWith(2, null, '/notes/folders/2/update', false);
  });

  it('a shelf public through its parent says so and offers no share control of its own', () => {
    const shareForm = { action: '/s', regenerateUrl: '/r', revokeUrl: '/d', label: 'Share the folder' };
    const words = { sharedBadge: 'Shared' } as never;
    const own = drawGroup({ group: shelf(2, 1, { canShare: true, shareForm }), shareLabels: words });
    expect(menuItem('g-folder-2-share')).toBeTruthy();
    own.unmount();

    const { getByTestId, queryByTestId } = drawGroup({ group: shelf(2, 1, { canShare: true, shareForm, shared: true, sharedVia: 'Shared via parent' }), shareLabels: words });
    expect(getByTestId('g-folder-2-shared-via').textContent).toContain('Shared via parent');
    expect(menuItem('g-folder-2-share')).toBeNull();
  });

  it('a reader who may not rename gets neither control', () => {
    const { queryByTestId } = drawGroup({ group: shelf(2, 1, { rename: null }) });

    expect(menuItem('g-folder-2-move')).toBeNull();
    expect(menuItem('g-folder-2-subfolder')).toBeNull();
  });
});

describe('the list', () => {
  it('a folded parent hides its whole subtree and nothing after it', () => {
    const groups = [shelf(1, 0, { folded: true }), shelf(2, 1), shelf(3, 2), shelf(4, 0)];

    expect(unfoldedGroups(groups).map((one) => one.folderId)).toEqual([1, 4]);
    expect(unfoldedGroups([shelf(1, 0), shelf(2, 1, { folded: true }), shelf(3, 2), shelf(4, 0)]).map((one) => one.folderId)).toEqual([1, 2, 4]);
  });

  it('NotesView draws only the unfolded headings, and forwards the tree to each', () => {
    const onMoveFolder = vi.fn();
    const props: NotesViewProps = {
      list: { pinned: null, groups: [shelf(1, 0, { folded: true }), shelf(2, 1), shelf(4, 0)], empty: null, hint: null },
      drag: { on: false, notice: null },
      folderForm: null,
      toolbar: null,
      pane: null,
      paneOpen: false,
      newNoteHref: null,
      menuLabel: null,
      icon,
      onRowMenu: vi.fn(),
      onToggleFold: vi.fn(),
      folderTree: tree,
      treeLabels: words,
      onMoveFolder,
    };
    const { queryByTestId, getByTestId } = render(<NotesView {...props} />);

    expect(queryByTestId('notes-group-folder-2')).toBeNull();
    pressItem('notes-group-folder-4-move');
    fireEvent.click(getByTestId('notes-group-folder-4-move-1'));
    expect(onMoveFolder).toHaveBeenCalledWith(4, 1, '/notes/folders/4/update', false);
  });
});
