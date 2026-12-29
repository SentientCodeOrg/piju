/**
 * One board's notes.
 *
 * ⚠️ ITS OWN SCREEN, NOT A SECTION OF THE BOARD. A note has no deadline, no
 * assignee and no done — every column that makes a card legible says nothing
 * about one — so mixing them into the section switcher would put two kinds of
 * thing under one set of controls. The web keeps them on a tab for the same
 * reason.
 *
 * ⚠️ WRITABLE (D21). `note.create`/`note.update`/`note.delete`/`note.pin` are
 * queued commands like any other (`TaskCommandRegistry.php:135-137`, wrapped
 * in core as `createNote`/`editNote`/`deleteNote`/`pinNote`). A body save
 * carries the text it started from, and a stale one forks into a copy rather
 * than overwriting (`NoteSheet` follows it; dev-docs/2026-09-30-notes-improvements.md
 * D1, D3) — still no conflict dialog to build. The header's ⋯ makes one with a title; the row's
 * menu, its swipes and the bulk bar pin, file and delete; `NoteSheet` edits
 * the body. Folders and a drag's reorder are online-only bearer routes
 * (`dev-docs/2026-09-30-phone-notes-interactions.md` D1, D4).
 *
 * ⚠️ AND ONE BOARD OR EVERY BOARD, THE SAME COMPONENT — the web's own
 * `/notes` reuses its per-board screen (`dev-docs/2026-09-23-notes-page.md`)
 * rather than a second one, and this mirrors that. `spaceId` given: the
 * per-board mode, folders as groups and drag. `spaceId` omitted: the `notes`
 * tab, spanning every visible board {@link allNotes} narrows by `tenantId` (a
 * workspace lens, or `null` for every workspace) — one flat list, no drag
 * (D3), each row carrying its own board's label and its own `canEdit`, and New
 * note asking which of {@link AllNotes.editableBoards} it lands on.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Alert, Animated, Modal, Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BoardPanel } from '@piju/ui/components/app/quickAdd/panels/BoardPanel';
import { groupBoards } from '@piju/ui/components/app/quickAdd/quickAddCalc';
import type { Board } from '@piju/ui/components/app/quickAdd/quickAddSpec';
import { quickAddChrome } from '@piju/ui/generated/quick-add';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { bulkBar, bulkOutcome, mineLabels } from '@piju/ui/mine-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { focusLabels } from '@piju/ui/focus-labels';
import { SharedTokens } from '../SharedTokens';
import { Chrome, RAIL_CLEARANCE } from '../surface';
import { useReduceMotion } from '../reduceMotion';
import { Glyph, ICON } from '../icons';
import { colour, radius, space, text, themed } from '../theme';
import { CATALOGUE, readDisplay, writeDisplay } from '../nav';
import { useApp, useView } from '../state';
import { LensNote, useWorkspaceLens } from '../workspaceLens';
import { NOTE_SORTS, boardNotes, noteTemplates, orderNotes, type NoteCard, type NoteSort, type NoteTemplate } from '@piju/core/view/notes';
import { MAX_FOLDER_DEPTH, folderMoveTargets } from '@piju/ui/components/app/NoteGroup';
import { allNotes, canEditBoard, noteFoldersFor, type AllNotes, type EditableBoard } from '@piju/core/view/allNotes';
import { board } from '@piju/core/view/boards';
import { createNote, deleteNote, editNote, pinNote } from '@piju/core/actions/write';
import { shareExport, sharePublicly, type Host } from '../noteShare';
import { post, read } from '@piju/core/wire/online';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import type { Transport } from '@piju/core/wire/types';
import { deviceRandomBytes } from '../platform';
import { useSheet } from '../sheets/host';
import type { ChoiceSheetProps } from '../sheets/ChoiceSheet';
import { CORNER, ContextMenu, pointOf, type Anchor, type MenuGroup, type MenuItem } from '../sheets/ContextMenu';
import { useNotice } from '../parts';
import { importNote, pickDocument } from '../attach';
import { AttachmentError } from '@piju/core/wire/attachments';
import { HoldMenu, MoreMenu, headerMenu, selectHeaderItems } from '../MoreMenu';
import { NATIVE_HOLD } from '../TaskHold';
import { ToolButton } from '../BulkToolbar';
import { DropArea, useDragReorder } from '../dragReorder';
import { NoteSwipeRow } from '../NoteSwipeRow';
import { refusal } from './SpaceCreateScreen';

type OpenableNote = NoteCard & { canEdit?: boolean };
type BoardView = Awaited<ReturnType<typeof boardNotes>>;
/** `parentId`/`depth` (D4): folders nest three levels; the list is depth-first. */
type Folder = { id: number; name: string; published: boolean; parentId?: number | null; depth?: number };
/** A drawn note: its own board and whether the reader may write to it. */
type Row = NoteCard & { spaceId: number; canEdit: boolean; boardLabel?: string };
/** `folderNew.then` files notes into the folder once the server has made it (Move to › New folder). */
type Draft = 'note' | { folderNew: { tenantId: number; spaceId: number; parentId?: number; then?: (folderId: number) => void } } | { rename: number };

const keyOf = (note: { tenantId: number; id: number }): string => `${note.tenantId}:${note.id}`;
const laneOf = (folderId: number | null): string => (folderId === null ? 'folder:none' : `folder:${folderId}`);
/** A span's pinned order: `pinned_at desc` across every board (`TaskNoteService::pinnedFor`). */
const pinnedAtOf = (row: object): string => ('pinnedAt' in row && typeof row.pinnedAt === 'string' ? row.pinnedAt : '');
/** A heading's indent (D4): one step per level under the board. */
const INDENT = 16;

/** The names above a shelf, top first — a picker's path line ("Clients › Acme"). */
function pathOf(folders: readonly Folder[], folder: Folder): string {
  const names: string[] = [];

  for (let at = folders.find((one) => one.id === folder.parentId), hops = 0; at && hops < MAX_FOLDER_DEPTH; at = folders.find((one) => one.id === at?.parentId), hops += 1) {
    names.unshift(at.name);
  }

  return names.join(' \u203A ');
}

/** Whether a folded ancestor hides this shelf — a fold closes its whole subtree (D4). */
function underFold(folders: readonly Folder[], parentId: number | null | undefined, folded: (id: number) => boolean): boolean {
  for (let at = parentId ?? null, hops = 0; at !== null && hops < MAX_FOLDER_DEPTH; hops += 1) {
    if (folded(at)) return true;
    at = folders.find((one) => one.id === at)?.parentId ?? null;
  }

  return false;
}

export function NotesScreen({ tenantId, spaceId, onOpen, onOpenBin, onOpenTemplates, composeAsk }: {
  /** The lens under `spaceId === undefined`; the board's own workspace otherwise. */
  tenantId: number | null;
  /** Omit for the `notes` tab's span — every visible board, this workspace or every one. */
  spaceId?: number;
  onOpen: (note: OpenableNote) => void;
  /** The bin, notes only — the ⋯'s last row; online only, like the My tasks one. */
  onOpenBin?: () => void;
  /** Manage templates: rename, edit, delete — a pushed screen. */
  onOpenTemplates?: () => void;
  /** Bumped by the palette's "New note": opens the ⋯'s own New once per bump. */
  composeAsk?: number;
}): React.ReactElement {
  const app = useApp();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const labels = surfaceLabels(app.locale);
  const words = labels.notes;
  const phone = mobileLabels(app.locale);
  const mine = mineLabels(app.locale);
  const detail = taskDetailLabels(app.locale);
  const quiet = useReduceMotion();
  const spanning = spaceId === undefined;
  // O14: the tab's span follows the device-wide workspace lens; a board's own screen keeps its own workspace.
  const lens = useWorkspaceLens();
  const spanTenant = tenantId ?? lens;
  const view = useView<BoardView | AllNotes>(
    spanning
      ? (held) => allNotes(held.db, { tenantId: spanTenant })
      : (held) => boardNotes(held.db, tenantId as number, spaceId as number),
    [tenantId, spanTenant, spaceId]
  );
  // D3: Move to… under a span lists the note's OWN board's folders, off one read of every folder in the span.
  const spanFolders = useView(
    (held) => (spanning ? noteFoldersFor(held.db, { tenantId: spanTenant }) : Promise.resolve(null)),
    [spanning, spanTenant]
  );
  const board_ = useView(
    (held) => (spanning ? Promise.resolve(null) : board(held.db, tenantId as number, spaceId as number, held.today)),
    [tenantId, spaceId]
  );
  // ⚠️ THE SAME `canEditBoard` A SEARCH HIT'S NOTE CARRIES (finding #5) —
  // one board's own answer, so a note opened from this screen and one opened
  // from Search agree about whether NoteSheet may write to it. `null` while
  // loading reads as "cannot say yet" the same way `NoteSheet`'s own
  // `canEdit !== false` treats `undefined`.
  const boardCanEdit = useView<boolean | null>(
    (held) => (spanning ? Promise.resolve(null) : canEditBoard(held.db, tenantId as number, spaceId as number)),
    [tenantId, spaceId]
  );

  // D3: the workspace's note templates, synced — "From template" works offline.
  const templates = useView((held) => noteTemplates(held.db), []) ?? [];

  // The web's `?nsort=` (`TaskNoteSort`): one choice per board, kept as a device mark like the board's own display; the tab's span has one of its own.
  const [sort, setSort] = useState<NoteSort>('');
  const sortKey = spanning ? 'notes:span' : `notes:${tenantId}:${spaceId}`;
  const manual = sort === '';
  useEffect(() => {
    let alive = true;

    void readDisplay(app.db, sortKey).then((saved) => {
      const kept = saved?.sort;

      if (alive) setSort(NOTE_SORTS.includes(kept as NoteSort) ? kept as NoteSort : '');
    });

    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortKey]);
  const boardView = spanning ? null : (view as BoardView | null);
  const spanView = spanning ? (view as AllNotes | null) : null;
  const editableBoards = spanView?.editableBoards ?? [];
  // In the order on screen, so the bulk bar's "reading order" is the one the reader sees.
  const rows: Row[] = boardView
    ? boardView.groups.flatMap((group) => orderNotes(group.notes, sort).map((note) => ({ ...note, spaceId: spaceId as number, canEdit: boardCanEdit === true })))
    : orderNotes(spanView?.rows ?? [], sort);
  const foldersOf = (row: Row): Folder[] => (boardView
    ? boardView.folders ?? []
    : (spanFolders ?? []).filter((one) => one.tenantId === row.tenantId && one.spaceId === row.spaceId));
  /** The group a note is DRAWN in — a folder this device has never heard of is Unfiled (D2). */
  const drawnIn = (row: Row): number | null =>
    (row.folderId !== null && foldersOf(row).some((one) => one.id === row.folderId) ? row.folderId : null);

  const [drafting, setDrafting] = useState<Draft | null>(null);
  /** The note to open once the title box has left the screen (iOS). */
  const afterDraft = useRef<(() => void) | null>(null);
  /** What the title box opens on — a rename's old name; the box owns the text after that (`DraftBox`). */
  const [draftStart, setDraftStart] = useState('');
  const [creating, setCreating] = useState(false);
  // ⚠️ WHICH BOARD A SPANNING DRAFT LANDS ON — picked before the title is
  // asked for, either straight off the one editable board there is or off
  // {@link openChoice}'s answer. Unused, and never read, under one board.
  const [draftBoard, setDraftBoard] = useState<{ tenantId: number; spaceId: number } | null>(null);
  const openChoice = useSheet<ChoiceSheetProps<string>>('choiceSheet');
  // The space chooser: quick add's own BoardPanel in a Modal (personal first, a heading per workspace, a filter past eight).
  const [choosing, setChoosing] = useState<{ boards: readonly EditableBoard[]; then: (onto: { tenantId: number; spaceId: number }) => void } | null>(null);
  const tall = useWindowDimensions().height * 0.7;
  // A JS long press's menu (Android, or a build without `drag-menu`), and a folder heading's.
  const [acting, setActing] = useState<{ row: Row; at?: Anchor } | null>(null);
  const [heading, setHeading] = useState<{ folder: Folder; at: Anchor } | null>(null);
  // Select mode, keyed `${tenantId}:${id}` — the span holds several workspaces' id spaces.
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkBarHeight, setBulkBarHeight] = useState(0);
  // ponytail: session-only fold state; persist like `readCollapsedSections` if asked.
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  // D1: drops reach the server one after another, in the order they were made.
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  const notice = useNotice();
  const [importing, setImporting] = useState(false);
  // A slow upload and sync can outlive the screen; the note then must not open over wherever the reader went.
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const startDraft = (onto: { tenantId: number; spaceId: number }) => {
    setDraftBoard(onto);
    setDraftStart('');
    setDrafting('note');
  };

  // The palette's "New note": the ⋯'s New, once the boards it may land on are known.
  const composedFor = useRef(0);
  useEffect(() => {
    if (!composeAsk || composedFor.current === composeAsk) return;
    if (spanning ? editableBoards.length === 0 : boardCanEdit !== true) return;

    composedFor.current = composeAsk;
    if (spanning) chooseBoard(editableBoards, startDraft);
    else startDraft({ tenantId: tenantId as number, spaceId: spaceId as number });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composeAsk, editableBoards.length, boardCanEdit]);

  /**
   * New note under a span (D21 extended): one editable board is no picker at
   * all — {@see \App\Http\Controllers\NoteController::composeBoardsForIndex}'s
   * own rule — several open the space chooser, and none leaves the item out
   * of the ⋯ rather than opening a draft with nowhere to land.
   */
  const chooseBoard = (boards: readonly EditableBoard[], then: (onto: { tenantId: number; spaceId: number }) => void): void => {
    if (boards.length === 0) return;

    if (boards.length === 1) {
      then({ tenantId: boards[0].tenantId, spaceId: boards[0].spaceId });

      return;
    }

    setChoosing({ boards, then });
  };

  /**
   * Notes' Import (the web's and desktop's): one picked file becomes a note on
   * the board, the server says so, and the note opens once a pull has landed it.
   */
  const importInto = async (onto: { tenantId: number; spaceId: number }): Promise<void> => {
    if (importing) return;

    // Before the pick: a second tap while the picker is open would open another, which the OS refuses.
    setImporting(true);

    try {
      const file = await pickDocument();

      if (file === null) return;

      const made = await importNote(app, onto.spaceId, file, labels.saveFailed);

      if (made.said !== '') notice(made.said);
      await app.syncAfter();

      const note = made.id === null ? null
        : await app.db.get<{ title: string }>('select title from notes where tenant_id = ? and id = ?', [onto.tenantId, made.id]);

      if (note && made.id !== null && mounted.current) {
        onOpen({
          tenantId: onto.tenantId, id: made.id, title: note.title, preview: null, pinned: false, updatedAt: null,
          folderId: null, folderName: null, canEdit: true,
        });
      }
    } catch (error) {
      notice(error instanceof AttachmentError ? error.message : labels.saveFailed);
    } finally {
      setImporting(false);
    }
  };

  const createDraft = async (typed: string): Promise<void> => {
    const onto = spanning ? draftBoard : { tenantId: tenantId as number, spaceId: spaceId as number };
    const title = typed.trim();

    if (onto === null || title === '' || creating) return;

    setCreating(true);

    try {
      const made = await createNote(app.db, onto.tenantId, { spaceId: onto.spaceId, title }, Date.now(), deviceRandomBytes);

      app.touch();
      setDrafting(null);

      // ⚠️ `-seq`, NOT `made.mintedLocalId`: `append()` mints that for
      // `task.create` alone, and a note's local id is `apply.ts`'s `-seq`
      // (desktop's `DesktopWork` derives it the same way).
      const note = {
        tenantId: onto.tenantId, id: -made.seq, title, preview: null, pinned: false, updatedAt: null,
        folderId: null, folderName: null,
        canEdit: spanning ? true : (boardCanEdit ?? undefined),
      };

      // ⚠️ iOS DROPS A PRESENTATION MADE WHILE THE TITLE `Modal` IS FADING
      // OUT: the sheet opens from `onDismiss`. A timer stands in if that
      // never fires (`ContextMenu`'s own rule); Android has nothing to wait for.
      if (Platform.OS === 'ios') {
        let done = false;
        const once = (): void => { if (!done) { done = true; afterDraft.current = null; onOpen(note); } };

        afterDraft.current = once;
        setTimeout(once, 600);
      } else {
        onOpen(note);
      }
    } finally {
      setCreating(false);
    }
  };

  /**
   * Folders are online-only bearer routes (`routes/api.php`), as
   * `SpaceSettingsScreen`'s own writes: a refusal — a duplicate name's 422 —
   * is said in the server's own sentence, and offline says so without trying.
   */
  const folderWrite = (path: string, body: Record<string, unknown>, then?: (answer: Record<string, unknown>) => void, onTenant = tenantId): void => {
    if (app.offline || app.transport === null) {
      notice(phone.needsConnection);

      return;
    }

    void post(app.transport, onTenant ?? null, path, body, mintIdempotencyKey(deviceRandomBytes))
      .then((answer) => { then?.(answer); return app.syncAfter(); })
      .catch((failure: unknown) => notice(refusal(failure, phone.needsConnection)));
  };

  const saveDraft = (typed: string): void => {
    const name = typed.trim();

    if (drafting === 'note') {
      void createDraft(typed);

      return;
    }

    if (drafting === null || name === '') return;
    setDrafting(null);
    if ('folderNew' in drafting) {
      const { tenantId: onTenant, spaceId: onSpace, parentId, then } = drafting.folderNew;

      folderWrite(`spaces/${onSpace}/notes/folders`, { name, ...(parentId !== undefined ? { parent_id: parentId } : {}) },
        (answer) => { if (then && typeof answer.folder_id === 'number') then(answer.folder_id); }, onTenant);
    } else folderWrite(`notes/folders/${drafting.rename}/update`, { name });
  };

  const renameFolder = (folder: Folder): void => {
    if (app.offline) {
      notice(phone.needsConnection);

      return;
    }

    setDraftStart(folder.name);
    setDrafting({ rename: folder.id });
  };

  const deleteFolder = (folder: Folder): void => {
    if (app.offline) {
      notice(phone.needsConnection);

      return;
    }

    Alert.alert(words.confirmFolderDelete, words.folderDeleteCost, [
      { text: detail.confirmCancel, style: 'cancel' },
      { text: detail.deleteGo, style: 'destructive', onPress: () => folderWrite(`notes/folders/${folder.id}/delete`, {}) },
    ]);
  };

  /** D7: filing into a published folder publishes the note — asked first, as the web does. */
  const confirmPublish = (): Promise<boolean> => new Promise((resolve) => {
    Alert.alert(words.shareFolderConfirm, undefined, [
      { text: detail.confirmCancel, style: 'cancel', onPress: () => resolve(false) },
      { text: phone.swipeMove, onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });

  /**
   * Move to… — the menu's, the swipe's and the bulk bar's one picker: Unfiled,
   * then the board's folders, the note's drawn group ticked, then New folder
   * (the web filing row's "or new folder") — so a board with no folders still
   * has somewhere to move to. The current group writes nothing; a published
   * one asks first (D7). `current` undefined is a bulk move whose notes sit in
   * different groups.
   */
  const chooseFolder = (onto: { tenantId: number; spaceId: number }, folders: readonly Folder[], current: number | null | undefined, then: (folderId: number | null) => void): void => {
    openChoice({
      title: detail.moveTo,
      choices: [
        { value: 'none', label: words.unfiled },
        // D4: indented by level, the path above it said under the name.
        ...folders.map((one) => ({ value: String(one.id), label: '\u2003'.repeat(one.depth ?? 0) + one.name, detail: pathOf(folders, one) || undefined })),
        ...(app.offline ? [] : [{ value: 'new', label: words.folderNew }]),
      ],
      chosen: current === undefined ? undefined : current === null ? 'none' : String(current),
      onChoose: (value) => {
        if (value === 'new') {
          // iOS drops the name box while the picker is still leaving.
          const ask = () => { setDraftStart(''); setDrafting({ folderNew: { ...onto, then } }); };

          if (Platform.OS === 'ios') setTimeout(ask, 600); else ask();

          return;
        }

        const target = value === 'none' ? null : Number(value);

        if (target === current) return;
        if (!folders.find((one) => one.id === target)?.published) {
          then(target);

          return;
        }

        void confirmPublish().then((yes) => { if (yes) then(target); });
      },
      onClose: () => {},
    });
  };

  /**
   * From template (D3): the workspace's templates, then the ordinary
   * `note.create` with the template's title and body — the board this screen
   * stands on, or (spanning) one of that workspace's editable boards.
   */
  const fromTemplate = (): void => {
    const boardsOf = (one: NoteTemplate): readonly EditableBoard[] => (spanning
      ? editableBoards.filter((board) => board.tenantId === one.tenantId)
      : one.tenantId === tenantId ? [{ tenantId: one.tenantId, spaceId: spaceId as number } as EditableBoard] : []);
    const usable = templates.filter((one) => boardsOf(one).length > 0);

    if (usable.length === 0) {
      notice(phone.noteTemplatesEmpty);

      return;
    }

    const manage = 'manage';

    openChoice({
      title: phone.noteFromTemplate,
      choices: [
        ...usable.map((one) => ({ value: `${one.tenantId}:${one.id}`, label: one.name, detail: one.title !== one.name ? one.title : undefined })),
        ...(onOpenTemplates ? [{ value: manage, label: phone.noteTemplatesManage }] : []),
      ],
      onChoose: (value) => {
        if (value === manage) {
          // iOS drops a presentation made while the picker is still leaving.
          if (Platform.OS === 'ios') setTimeout(() => onOpenTemplates?.(), 600); else onOpenTemplates?.();

          return;
        }

        const one = usable.find((each) => `${each.tenantId}:${each.id}` === value);

        if (!one) return;
        // iOS drops a presentation made while the picker is still leaving.
        const next = () => chooseBoard(boardsOf(one), (onto) => void createFrom(onto, one));

        if (Platform.OS === 'ios') setTimeout(next, 600); else next();
      },
      onClose: () => {},
    });
  };

  const createFrom = async (onto: { tenantId: number; spaceId: number }, one: NoteTemplate): Promise<void> => {
    const made = await createNote(app.db, onto.tenantId, { spaceId: onto.spaceId, title: one.title, body: one.body }, Date.now(), deviceRandomBytes);

    app.touch();
    // `-seq`: a note's local id (see `createDraft`).
    onOpen({
      tenantId: onto.tenantId, id: -made.seq, title: one.title, preview: null, pinned: false, updatedAt: null,
      folderId: null, folderName: null, canEdit: spanning ? true : (boardCanEdit ?? undefined),
    });
  };

  const pin = (row: Row, pinned: boolean): void => {
    void pinNote(app.db, row.tenantId, row.id, pinned).then(() => app.touch());
  };

  const move = (row: Row): void => chooseFolder(row, foldersOf(row), drawnIn(row), (folderId) => {
    void editNote(app.db, row.tenantId, row.id, { folderId }).then(() => app.touch());
  });

  // Notes have no bin: a delete is final, so it is asked every way in.
  const remove = (row: Row): void => {
    Alert.alert(words.confirmDelete, undefined, [
      { text: detail.confirmCancel, style: 'cancel' },
      { text: detail.deleteGo, style: 'destructive', onPress: () => void deleteNote(app.db, row.tenantId, row.id).then(() => app.touch()) },
    ]);
  };

  // Select mode: only a row the reader may write to AND can see — never a
  // folded folder's (`MyTasksScreen`'s own fix-round finding 4).
  // A span folds Pinned and each workspace's folder on their own (a folder id is per workspace).
  const laneFor = (row: Row): string => {
    if (!spanning) return laneOf(drawnIn(row));
    if (row.pinned) return 'pinned';
    const at = drawnIn(row);

    return at === null ? laneOf(null) : `${laneOf(at)}:${row.tenantId}`;
  };
  const openRows = rows.filter((row) => row.canEdit && !folded.has(laneFor(row)));
  const reachable = openRows.map(keyOf);
  const pickedRows = openRows.filter((row) => picked.has(keyOf(row)));
  // A tick a fold or a pull took off screen goes (`MyTasksScreen`'s prune).
  useEffect(() => {
    const reachableSet = new Set(reachable);

    setPicked((was) => {
      const next = new Set([...was].filter((key) => reachableSet.has(key)));

      return next.size === was.size ? was : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reachable.join(',')]);
  const exitSelecting = (): void => { setSelecting(false); setPicked(new Set()); };
  const togglePick = (row: Row): void => setPicked((was) => {
    const next = new Set(was);

    if (next.has(keyOf(row))) next.delete(keyOf(row)); else next.add(keyOf(row));

    return next;
  });

  /**
   * `MyTasksScreen`'s runner: one write per ticked note that `changes`,
   * SEQUENTIALLY and in reading order, a tally of the writes at the end; the
   * ticks clear, the mode stays on.
   */
  const bulk = async (run: (row: Row) => Promise<unknown>, changes: (row: Row) => boolean = () => true, deleting = false): Promise<void> => {
    if (bulkBusy) return;

    const targets = pickedRows.filter(changes);

    setBulkBusy(true);
    let done = 0;
    let missed = 0;

    for (const row of targets) {
      try {
        await run(row);
        done += 1;
      } catch {
        missed += 1;
      }
    }

    app.touch();
    setPicked(new Set());
    setBulkBusy(false);
    notice(bulkOutcome(app.locale, done, missed, deleting));
  };

  const allPinned = pickedRows.length > 0 && pickedRows.every((row) => row.pinned);
  // D3: one board between every pick.
  const bulkMovable = pickedRows.length > 0
    && new Set(pickedRows.map((row) => `${row.tenantId}:${row.spaceId}`)).size === 1;

  const bulkPin = (): void => void bulk((row) => pinNote(app.db, row.tenantId, row.id, !allPinned), (row) => row.pinned !== !allPinned);
  // Every pick in one group: that group is the current one, so choosing it writes — and asks — nothing.
  const bulkMove = (): void => {
    const at = new Set(pickedRows.map(drawnIn));

    chooseFolder(pickedRows[0], foldersOf(pickedRows[0]), at.size === 1 ? [...at][0] : undefined, (folderId) => void bulk(
      (row) => editNote(app.db, row.tenantId, row.id, { folderId }),
      (row) => drawnIn(row) !== folderId
    ));
  };
  const bulkDelete = (): void => Alert.alert(words.confirmBulkDelete, undefined, [
    { text: detail.confirmCancel, style: 'cancel' },
    { text: detail.deleteGo, style: 'destructive', onPress: () => void bulk((row) => deleteNote(app.db, row.tenantId, row.id), undefined, true) },
  ]);

  /** The long press's rows, mirroring the web's row: Open, Pin/Unpin, Move to…, Select, Delete. */
  const rowMenu = (row: Row): MenuGroup[] => [{
    key: 'note',
    items: [
      { key: 'open', label: words.open, glyph: 'forward', onPress: () => onOpen(openable(row)) },
      ...(row.canEdit ? [
        row.pinned
          ? { key: 'unpin', label: words.unpin, glyph: 'unpin' as const, onPress: () => pin(row, false) }
          : { key: 'pin', label: words.pin, glyph: 'pin' as const, onPress: () => pin(row, true) },
        { key: 'move', label: detail.moveTo, glyph: 'folder' as const, onPress: () => move(row) },
        { key: 'select', label: mine.bulkSelectShort, glyph: 'checklist' as const, onPress: () => { setSelecting(true); togglePick(row); } },
        { key: 'delete', label: words.delete, glyph: 'bin' as const, danger: true, onPress: () => remove(row) },
      ] : []),
    ],
  }];

  const openable = (row: Row): OpenableNote => ({ ...row, canEdit: spanning ? row.canEdit : (boardCanEdit ?? undefined) });

  /** The ⋯'s Order: `TaskNoteSort::OPTIONS` by name, the current one ticked; '' travels as 'manual', a sheet value that is never empty. */
  const chooseSort = (): void => void openChoice({
    title: phone.noteSort,
    choices: NOTE_SORTS.map((key) => ({ value: key === '' ? 'manual' : key, label: phone.noteSortName(key) })),
    chosen: manual ? 'manual' : sort,
    onChoose: (value) => {
      const next = (value === 'manual' ? '' : value) as NoteSort;

      setSort(next);
      void writeDisplay(app.db, sortKey, { sort: next });
    },
    onClose: () => {},
  });

  /**
   * D1: long-press, then move — reorder inside a folder, or drop into
   * another. Off offline, off the span, off a board the reader cannot edit
   * and while selecting. A lane holds only what may move: a pinned note stays
   * put (owner decision 8) and an unsynced one has no id the server knows;
   * both are drawn in the lane's head, above the draggable rows.
   */
  // D4: a folded shelf closes its subtree — those groups are neither drawn nor drop lanes.
  const shelvesHere: Folder[] = boardView?.folders ?? [];
  const groups = (boardView?.groups ?? [])
    .filter((group) => !underFold(shelvesHere, group.parentId, (id) => folded.has(laneOf(id))))
    .map((group) => ({ ...group, notes: orderNotes(group.notes, sort) }));
  const pool = new Map(rows.map((row) => [keyOf(row), row]));
  // `TaskNoteSort`'s rule: a named order is a VIEW of the arrangement, so dragging is off while one is in force.
  const draggable = (row: Row): boolean => manual && !row.pinned && row.id > 0;
  const drag = useDragReorder({
    enabled: manual && !spanning && !app.offline && boardCanEdit === true && !selecting,
    lanes: groups.map((group) => {
      const key = laneOf(group.folderId);
      const shut = folded.has(key);

      return {
        key,
        head: true,
        locked: shut,
        name: group.name ?? words.unfiled,
        ids: shut ? [] : group.notes.map((note) => pool.get(keyOf(note))).filter((row): row is Row => !!row && draggable(row)).map(keyOf),
      };
    }),
    version: view,
    words: mine,
    edgeBottom: RAIL_CLEARANCE,
    onDrop: async ({ from, to, ids }) => {
      const folderId = to === 'folder:none' ? null : Number(to.slice('folder:'.length));

      // A reorder inside a published folder publishes nothing new; a note arriving in one does.
      if (from !== to && boardView?.folders?.find((one) => one.id === folderId)?.published && !(await confirmPublish())) {
        throw new Error('declined');
      }

      const noteIds = ids.map((one) => Number(one.split(':')[1])).filter((id) => id > 0);
      const sent = chain.current.catch(() => {}).then(() => post(app.transport as Transport, tenantId, `spaces/${spaceId}/notes/reorder`,
        { folder_id: folderId, note_ids: noteIds }, mintIdempotencyKey(deviceRandomBytes)));

      chain.current = sent;

      try {
        await sent;
      } catch (failure) {
        notice(refusal(failure, mine.moveFailed));
        throw failure;
      }

      // The drawn order holds until the ranks land; a failed pull says nothing and never undoes a saved drop.
      await app.syncAfter().catch(() => {});
    },
  });

  /**
   * ⚠️ ONE HEADER EFFECT, SELECTING OR NOT (§8 item 2): `headerRight` and
   * `unstable_headerRightItems` each REPLACE the last call's, so both states
   * are written here and every leaving state is undone — the title back to
   * the board's name, the Select-all gone, the ⋯ back.
   */
  useEffect(() => {
    if (selecting) {
      const allPicked = reachable.length > 0 && pickedRows.length === reachable.length;
      const bar = bulkBar(app.locale, allPicked);

      navigation.setOptions({
        title: `${pickedRows.length} ${bar.selectedWord}`,
        headerLeft: () => (
          <Pressable onPress={() => setPicked(allPicked ? new Set() : new Set(reachable))} hitSlop={12} accessibilityRole="button" testID="notes-select-all">
            <Text style={text.body}>{bar.selectAllLabel}</Text>
          </Pressable>
        ),
        headerRight: () => (
          <Pressable onPress={exitSelecting} hitSlop={12} accessibilityRole="button" testID="notes-select-done">
            <Text style={[text.body, styles.doneWord]}>{focusLabels(app.locale).focusDone}</Text>
          </Pressable>
        ),
        unstable_headerRightItems: undefined,
        ...selectHeaderItems(bar.selectAllLabel, () => setPicked(allPicked ? new Set() : new Set(reachable)), focusLabels(app.locale).focusDone, exitSelecting),
      });

      return;
    }

    const toBoard = spanning ? (then: (onto: { tenantId: number; spaceId: number }) => void) => chooseBoard(editableBoards, then)
      : (then: (onto: { tenantId: number; spaceId: number }) => void) => then({ tenantId: tenantId as number, spaceId: spaceId as number });
    const writable = spanning ? editableBoards.length > 0 : boardCanEdit === true;
    const items: MenuItem[] = [
      ...(writable ? [{ key: 'new', label: words.new, glyph: 'add' as const, onPress: () => toBoard(startDraft) }] : []),
      ...(writable ? [{ key: 'template', label: phone.noteFromTemplate, glyph: 'copy' as const, onPress: fromTemplate }] : []),
      ...(onOpenTemplates && (writable || templates.length > 0) ? [{ key: 'templates', label: phone.noteTemplatesManage, glyph: 'copy' as const, onPress: onOpenTemplates }] : []),
      // Import and folders need the server: gone offline.
      ...(writable && !app.offline && !importing
        ? [{ key: 'import', label: labels.noteImport, glyph: 'upload' as const, onPress: () => toBoard((onto) => void importInto(onto)) }] : []),
      ...(!spanning && writable && !app.offline
        ? [{ key: 'folder', label: words.folderNew, glyph: 'folder' as const, onPress: () => { setDraftStart(''); setDrafting({ folderNew: { tenantId: tenantId as number, spaceId: spaceId as number } }); } }] : []),
      // One note has no order to pick; the row says what the order is, as `MenuItem.detail` asks.
      ...(rows.length > 1 ? [{ key: 'order', label: phone.noteSort, glyph: 'filter' as const, detail: phone.noteSortName(sort), onPress: chooseSort }] : []),
      ...(reachable.length > 0 ? [{ key: 'select', label: mine.bulkSelectShort, glyph: 'checklist' as const, onPress: () => setSelecting(true) }] : []),
      ...(onOpenBin ? [{
        key: 'bin', label: phone.deletedNotes, glyph: 'bin' as const,
        detail: app.offline ? detail.needsConnection : undefined, disabled: app.offline, onPress: app.offline ? () => {} : onOpenBin,
      }] : []),
    ];
    const menu: MenuGroup[] = [{ key: 'notes', items }];

    navigation.setOptions({
      // ⚠️ THE REAL STRING, NEVER `undefined` — see `MyTasksScreen`'s own header.
      title: spanning ? CATALOGUE.notes.label(app.locale) : board_?.name ?? '',
      headerLeft: undefined,
      unstable_headerLeftItems: undefined,
      headerRight: items.length === 0 ? undefined : () => <MoreMenu groups={menu} accessibilityLabel={detail.moreActions} testID="notes-menu-open" />,
      unstable_headerRightItems: items.length === 0 || Platform.OS !== 'ios' ? undefined : () => [headerMenu(menu, detail.moreActions)],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation, selecting, picked.size, reachable.join(','), app.offline, app.locale, importing, view, boardCanEdit, board_?.name, templates, sort, rows.length]);

  // `MyTasksScreen`'s tab bar: hidden while selecting, back on Done, a pop and a tab switch — and hidden again on return.
  useEffect(() => {
    const tabs = navigation.getParent();

    if (!selecting) return undefined;

    const hide = () => tabs?.setOptions({ tabBarStyle: { display: 'none' } });

    hide();
    const unsubBlur = navigation.addListener('blur', () => tabs?.setOptions({ tabBarStyle: undefined }));
    const unsubFocus = navigation.addListener('focus', hide);

    return () => {
      tabs?.setOptions({ tabBarStyle: undefined });
      unsubBlur();
      unsubFocus();
    };
  }, [navigation, selecting]);

  // A back swipe or Android's back leaves select mode, not the screen.
  useEffect(() => navigation.addListener('beforeRemove', (event: { preventDefault: () => void }) => {
    if (!selecting) return;

    event.preventDefault();
    exitSelecting();
  }), [navigation, selecting]);

  const toggleFold = (key: string): void => setFolded((was) => {
    const next = new Set(was);

    if (next.has(key)) next.delete(key); else next.add(key);

    return next;
  });

  const noteRow = (row: Row): React.ReactElement => {
    const key = keyOf(row);
    const open = (at?: Anchor): void => setActing({ row, at });
    const lifts = !spanning && draggable(row);
    const drawn = (
      <NoteSwipeRow
        note={row}
        board={spanning ? row.boardLabel : undefined}
        canEdit={row.canEdit}
        selecting={selecting}
        selected={picked.has(key)}
        onOpen={() => onOpen(openable(row))}
        onToggleSelect={row.canEdit ? () => togglePick(row) : undefined}
        onPin={(pinned) => pin(row, pinned)}
        onMove={() => move(row)}
        onDelete={() => remove(row)}
        pinnedLabel={labels.pinned}
        // iOS: the native menu below, and no JS long press to race it.
        {...(NATIVE_HOLD ? {} : lifts ? drag.press(key, open) : { onLongPress: open })}
      />
    );

    return NATIVE_HOLD
      ? <HoldMenu groups={selecting ? [] : rowMenu(row)} drag={lifts ? drag.hold(key) : undefined}>{drawn}</HoldMenu>
      : drawn;
  };

  const folderOf = (folderId: number | null): Folder | undefined => boardView?.folders?.find((one) => one.id === folderId);
  // The folders this reader may publish (a board they own), asked once online — the rest are not offered Share.
  const [shareable, setShareable] = useState<ReadonlySet<number>>(new Set());
  const refreshShareable = (): void => {
    if (app.offline || app.transport === null) return;
    void read<{ folders: { id: number }[] }>(app.transport, 'notes/folders/shares')
      .then((answer) => { if (mounted.current) setShareable(new Set(answer.folders.map((one) => one.id))); })
      .catch(() => undefined);
  };
  // Read again whenever the folders change (a publish, a new shelf, a move) — not only on opening.
  const foldersKey = (boardView?.folders ?? []).map((one) => `${one.id}:${one.parentId}:${one.published}`).join();
  useEffect(refreshShareable, [app.offline, app.transport, tenantId, spaceId, foldersKey]);
  // An ancestor that is published already covers this shelf (the web's `sharedVia`): no second address.
  const coveredByParent = (folder: Folder): boolean => {
    let parent = folderOf(folder.parentId ?? null);

    for (let hop = 0; parent && hop < MAX_FOLDER_DEPTH; hop += 1) {
      if (parent.published) return true;
      parent = folderOf(parent.parentId ?? null);
    }

    return false;
  };
  const folderHost = (): Host => ({
    transport: app.transport as Transport,
    serverUrl: app.serverUrl,
    token: app.pairing?.token ?? null,
    tenantId: tenantId as number,
    tell: notice,
    fail: notice,
    cancel: detail.confirmCancel,
    failed: detail.openFileFailed,
    offline: phone.needsConnection,
    busy: detail.openingFile,
    revoked: phone.noteShareRevoked,
    changed: () => { refreshShareable(); void app.syncAfter().catch(() => undefined); },
    labels: { unpaired: detail.openFileUnpaired, refused: detail.openFileRefused, gone: detail.fileGone, failed: detail.openFileFailed },
  });
  const folderActs = (folder: Folder) => [
    ...(shareable.has(folder.id) && !coveredByParent(folder) ? [{ name: 'share', label: phone.noteSharePublicly, offline: true, run: () => void sharePublicly(folderHost(), 'folder', folder.id) }] : []),
    { name: 'download', label: phone.folderDownload, offline: true, run: () => void shareExport(folderHost(), `notes/folders/${folder.id}/download`, folder.name, 'zip') },
    // Rename, subfolder, Move and Delete only where the reader may write, as every other write control.
    ...(boardCanEdit === true ? [
      // D4: a subfolder below the third level is refused by the server; the row is not offered.
      ...((folder.depth ?? 0) + 1 < MAX_FOLDER_DEPTH ? [{ name: 'subfolder', label: phone.folderNewSub, run: () => newSubfolder(folder) }] : []),
      { name: 'move', label: phone.folderMoveTo, run: () => moveFolder(folder) },
      { name: 'rename', label: phone.rename, run: () => renameFolder(folder) },
      { name: 'delete', label: phone.delete, run: () => deleteFolder(folder) },
    ] : []),
  ];

  const newSubfolder = (folder: Folder): void => {
    if (app.offline) {
      notice(phone.needsConnection);

      return;
    }

    setDraftStart('');
    setDrafting({ folderNew: { tenantId: tenantId as number, spaceId: spaceId as number, parentId: folder.id } });
  };

  /**
   * Move to… for a shelf (D4): the top level, then every shelf it may sit
   * under (`folderMoveTargets`: never its own subtree, never past three
   * levels). Under a published one the moved subtree is published — asked
   * first, as filing a note is.
   */
  const moveFolder = (folder: Folder): void => {
    if (app.offline) {
      notice(phone.needsConnection);

      return;
    }

    const shelves = boardView?.folders ?? [];
    const targets = folderMoveTargets(
      shelves.map((one) => ({ id: one.id, parentId: one.parentId ?? null, name: one.name, depth: one.depth ?? 0, shared: one.published })),
      folder.id,
      words.folderTopLevel,
    );
    const go = (parentId: number | null) => folderWrite(`notes/folders/${folder.id}/update`, { parent_id: parentId });

    openChoice({
      title: phone.folderMoveTo,
      choices: targets.map((one) => ({ value: one.id === null ? 'top' : String(one.id), label: '\u2003'.repeat(one.depth) + one.name })),
      chosen: folder.parentId == null ? 'top' : String(folder.parentId),
      onChoose: (value) => {
        const target = targets.find((one) => (one.id === null ? 'top' : String(one.id)) === value);

        if (!target || target.current) return;
        if (!target.shared) {
          go(target.id);

          return;
        }

        const ask = () => Alert.alert(words.folderMoveConfirm, undefined, [
          { text: detail.confirmCancel, style: 'cancel' },
          { text: phone.swipeMove, onPress: () => go(target.id) },
        ]);

        if (Platform.OS === 'ios') setTimeout(ask, 600); else ask();
      },
      onClose: () => {},
    });
  };

  const body = (): React.ReactNode => {
    if (view === null) return <Text style={[text.small, styles.message]}>{labels.loading}</Text>;
    if (spanning) {
      if (rows.length === 0) return <Text style={[text.small, styles.message]}>{labels.notesEmpty}</Text>;

      // The web's and desktop's span: Pinned, then Unfiled, then each folder
      // holding a note, captioned with its space. Folding only — drag and a
      // heading's Rename/Delete stay on one space's own screen.
      const spanShelves = spanFolders ?? [];
      const pinnedRows = rows.filter((row) => row.pinned)
        .sort((a, b) => pinnedAtOf(b).localeCompare(pinnedAtOf(a)) || b.id - a.id);
      const loose = rows.filter((row) => !row.pinned);
      // D4: a shelf holding nothing itself is still drawn above a subfolder that holds notes — never children under nothing.
      const holding = new Set<string>();
      for (const row of loose) {
        const mine = spanShelves.filter((one) => one.tenantId === row.tenantId);

        for (let at = drawnIn(row), hops = 0; at !== null && hops < MAX_FOLDER_DEPTH; hops += 1) {
          holding.add(`${row.tenantId}:${at}`);
          at = mine.find((one) => one.id === at)?.parentId ?? null;
        }
      }
      const shelves = [
        { lane: 'pinned', name: pinnedRows.length > 0 ? labels.pinned : null, where: null, notes: pinnedRows },
        { lane: laneOf(null), name: spanShelves.length > 0 ? words.unfiled : null, where: null, notes: loose.filter((row) => drawnIn(row) === null) },
        ...spanShelves
          .filter((one) => !underFold(spanShelves.filter((other) => other.tenantId === one.tenantId), one.parentId, (id) => folded.has(`${laneOf(id)}:${one.tenantId}`)))
          .map((one) => ({
            lane: `${laneOf(one.id)}:${one.tenantId}`, name: one.name, where: one.boardLabel || null, depth: one.depth,
            notes: loose.filter((row) => row.tenantId === one.tenantId && drawnIn(row) === one.id),
            holds: holding.has(`${one.tenantId}:${one.id}`),
          })),
      ].filter((one) => one.notes.length > 0 || ('holds' in one && one.holds));

      return shelves.map((one) => {
        const shut = folded.has(one.lane);

        return (
          <React.Fragment key={one.lane}>
            {one.name !== null ? (
              <Pressable onPress={() => toggleFold(one.lane)} style={[styles.head, 'depth' in one && one.depth > 0 ? { paddingLeft: space.lg + one.depth * INDENT } : null]} accessibilityRole="button" accessibilityState={{ expanded: !shut }} testID={`notes-folder-${one.lane}`}>
                <Glyph name={shut ? 'forward' : 'expand'} size={ICON.inline} color={colour.faint} />
                <Text style={[text.body, styles.headName]} numberOfLines={1}>{one.name}</Text>
                {one.where !== null ? <Text style={[text.small, styles.headWhere]} numberOfLines={1}>{one.where}</Text> : null}
                <Text style={text.small}>{one.notes.length}</Text>
              </Pressable>
            ) : null}
            {shut ? null : one.notes.map((row) => <React.Fragment key={keyOf(row)}>{noteRow(row)}</React.Fragment>)}
          </React.Fragment>
        );
      });
    }
    if (groups.length === 0) return <Text style={[text.small, styles.message]}>{labels.notesEmpty}</Text>;

    const hasFolders = (boardView?.folders ?? []).length > 0;

    // ⚠️ HEADS AND ROWS ARE SIBLINGS UNDER ONE PARENT (`GroupedList`'s shape):
    // a per-group wrapper would make every row's measured y its group's, and
    // every drop slot wrong.
    return (
      <DropArea zone={drag.zone}>
        {groups.map((group) => {
          const lane = laneOf(group.folderId);
          const shut = folded.has(lane);
          const folder = folderOf(group.folderId);
          const acts = folder ? folderActs(folder) : [];
          const held = group.notes.map((note) => pool.get(keyOf(note))).filter((row): row is Row => !!row);
          const moving = held.filter(draggable);

          return (
            <React.Fragment key={lane}>
              <Animated.View {...drag.head(lane)}>
                {folder || hasFolders ? (
                  <Pressable
                    onPress={() => toggleFold(lane)}
                    onLongPress={folder && acts.length > 0 ? (event) => setHeading({ folder, at: pointOf(event) ?? CORNER }) : undefined}
                    delayLongPress={600}
                    style={[styles.head, group.depth > 0 ? { paddingLeft: space.lg + group.depth * INDENT } : null]}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: !shut }}
                    accessibilityActions={acts.map(({ name, label }) => ({ name, label }))}
                    onAccessibilityAction={(event) => acts.find((one) => one.name === event.nativeEvent.actionName)?.run()}
                    testID={`notes-folder-${lane}`}
                  >
                    <Glyph name={shut ? 'forward' : 'expand'} size={ICON.inline} color={colour.faint} />
                    <Text style={[text.body, styles.headName]} numberOfLines={1}>{group.name ?? words.unfiled}</Text>
                    {/* D4: public through an ancestor — its own share is the ancestor's. */}
                    {folder && folderOf(group.parentId)?.published ? <Text style={[text.small, styles.headWhere]} testID={`notes-folder-via-${lane}`}>{words.folderSharedViaParent}</Text> : null}
                    <Text style={text.small}>{group.notes.length}</Text>
                  </Pressable>
                ) : null}
                {shut ? null : held.filter((row) => !draggable(row)).map((row) => <React.Fragment key={keyOf(row)}>{noteRow(row)}</React.Fragment>)}
                {!shut && folder && group.notes.length === 0 ? <Text style={[text.small, styles.emptyShelf]}>{words.folderEmpty}</Text> : null}
              </Animated.View>
              {shut ? null : drag.arrange(lane, moving, pool as ReadonlyMap<string, Row>).map((row) => (
                <Animated.View key={keyOf(row)} {...drag.row(keyOf(row))}>{noteRow(row)}</Animated.View>
              ))}
            </React.Fragment>
          );
        })}
      </DropArea>
    );
  };

  return (
    <>
      <SharedTokens><View style={styles.screen} collapsable={false} {...drag.handlers}>
        <ScrollView
          style={styles.screen}
          contentContainerStyle={{ paddingBottom: RAIL_CLEARANCE + (selecting ? bulkBarHeight : 0) }}
          contentInsetAdjustmentBehavior="automatic"
          {...drag.scroll}
        >
          {spanning ? <LensNote /> : null}
          <View style={styles.bar}>
            {!spanning && app.manyWorkspaces && board_?.workspaceName ? (
              <Text style={text.small}>{board_.workspaceName}</Text>
            ) : null}
            <Text style={text.small}>{view ? words.count(view.count) : ''}</Text>
          </View>
          {body()}
        </ScrollView>

        {selecting ? (
          <View testID="notes-bulk-bar" style={[styles.bulkBar, { bottom: insets.bottom }]} onLayout={(event) => setBulkBarHeight(event.nativeEvent.layout.height)}>
            <Chrome style={styles.bulkRow} isInteractive>
              <ToolButton icon={allPinned ? 'unpin' : 'pin'} label={allPinned ? phone.swipeUnpin : phone.swipePin} disabled={pickedRows.length === 0} onPress={bulkPin} testID="notes-bulk-pin" />
              <ToolButton icon="folder" label={phone.swipeMove} disabled={!bulkMovable} onPress={bulkMove} testID="notes-bulk-move" />
              <ToolButton icon="bin" label={phone.delete} disabled={pickedRows.length === 0} onPress={bulkDelete} testID="notes-bulk-delete" danger />
            </Chrome>
          </View>
        ) : null}
      </View></SharedTokens>

      {acting ? (
        <ContextMenu at={acting.at ?? CORNER} closeLabel={detail.confirmCancel} groups={rowMenu(acting.row)} onClose={() => setActing(null)} />
      ) : null}
      {heading ? (
        <ContextMenu
          at={heading.at}
          closeLabel={detail.confirmCancel}
          groups={[{ key: 'folder', items: folderActs(heading.folder).map(({ name, label, run, ...rest }) => ({ key: name, label, glyph: name === 'delete' ? 'bin' as const : undefined, danger: name === 'delete', ...('offline' in rest && app.offline ? { disabled: true, detail: phone.needsConnection } : {}), onPress: run })) }]}
          onClose={() => setHeading(null)}
        />
      ) : null}

      {/* ⚠️ `then` waits 600 ms on iOS: it opens the title box or the file picker, which iOS drops while this Modal is still leaving. */}
      <Modal visible={choosing !== null} transparent animationType={quiet ? 'none' : 'fade'} onRequestClose={() => setChoosing(null)}>
        {choosing !== null ? (
          <Pressable style={styles.scrim} accessibilityRole="button" accessibilityLabel={detail.confirmCancel} onPress={() => setChoosing(null)}>
            <Pressable style={[styles.draft, { maxHeight: tall }]} onPress={(event) => event?.stopPropagation?.()}>
              <Text style={text.heading}>{words.pickSpace}</Text>
              <SpacePanel boards={choosing.boards} locale={app.locale} onPick={(onto) => {
                const then = choosing.then;

                setChoosing(null);
                if (Platform.OS === 'ios') setTimeout(() => then(onto), 600);
                else then(onto);
              }} />
            </Pressable>
          </Pressable>
        ) : null}
      </Modal>

      {/* D21: a title only — the body opens in `NoteSheet` right after. The
          same box names a new folder or renames one (D4). */}
      <Modal visible={drafting !== null} transparent animationType={quiet ? 'none' : 'fade'} onRequestClose={() => setDrafting(null)} onDismiss={() => afterDraft.current?.()}>
        {drafting !== null ? (
          <Pressable style={styles.scrim} accessibilityRole="button" accessibilityLabel={detail.confirmCancel} onPress={() => !creating && setDrafting(null)}>
            <Pressable style={styles.draft} onPress={(event) => event?.stopPropagation?.()}>
              <DraftBox
                start={draftStart}
                busy={creating}
                placeholder={drafting === 'note' ? words.titleLabel : words.folderName}
                cancel={detail.confirmCancel}
                save={words.save}
                onCancel={() => setDrafting(null)}
                onSave={saveDraft}
              />
            </Pressable>
          </Pressable>
        ) : null}
      </Modal>
    </>
  );
}

/** One row per editable space: the personal one first under no heading, then a heading per workspace. */
function SpacePanel({ boards, locale, onPick }: {
  boards: readonly EditableBoard[]; locale: string; onPick: (onto: { tenantId: number; spaceId: number }) => void;
}): React.ReactElement {
  const [filter, setFilter] = useState('');
  const labels = (quickAddChrome[locale] ?? quickAddChrome.en).labels;
  const rows: Board[] = boards.map((one) => ({
    id: `${one.tenantId}:${one.spaceId}`, name: one.name, spaceId: one.spaceId,
    workspace: one.personal ? '' : one.workspace ?? '', tenantId: one.personal ? null : one.tenantId,
  }));
  const groups = React.useMemo(() => groupBoards(rows, null), [boards]);

  return (
    <BoardPanel
      groups={groups}
      chosen={null}
      filter={filter}
      onChangeFilter={setFilter}
      onPick={(picked) => {
        const one = boards.find((each) => `${each.tenantId}:${each.spaceId}` === picked.id);

        if (one) onPick({ tenantId: one.tenantId, spaceId: one.spaceId });
      }}
      labels={labels}
      icon={() => <Glyph name="tick" size={ICON.tick} color={colour.accentDeep} />}
      testID="notes-screen-spaces"
      autoFocus={false}
    />
  );
}

/**
 * The title box, owning its own text. ⚠️ UNCONTROLLED, AND NOT THE SCREEN'S
 * STATE: a `value` bound to `NotesScreen` redrew every row per keystroke, and
 * on iOS a stale `value` landing behind fast typing overwrote the native text
 * ("Open test" saved as "Open t"). Return saves what the field HOLDS
 * (`nativeEvent.text`), not what the last change reported.
 */
function DraftBox({ start, busy, placeholder, cancel, save, onCancel, onSave }: {
  start: string; busy: boolean; placeholder: string; cancel: string; save: string;
  onCancel: () => void; onSave: (typed: string) => void;
}): React.ReactElement {
  const [typed, setTyped] = useState(start);

  return (
    <>
      <TextInput
        testID="notes-screen-draft-title"
        autoFocus
        editable={!busy}
        defaultValue={start}
        onChangeText={setTyped}
        placeholder={placeholder}
        placeholderTextColor={colour.faint}
        style={[text.body, styles.draftInput]}
        onSubmitEditing={(event) => onSave(event?.nativeEvent?.text ?? typed)}
      />
      <View style={styles.draftActs}>
        <Pressable testID="notes-screen-draft-cancel" accessibilityRole="button" disabled={busy} onPress={onCancel}>
          <Text style={[text.body, styles.draftCancel]}>{cancel}</Text>
        </Pressable>
        <Pressable testID="notes-screen-draft-create" accessibilityRole="button" disabled={busy || typed.trim() === ''} onPress={() => onSave(typed)}>
          <Text style={[text.body, styles.draftCreate]}>{save}</Text>
        </Pressable>
      </View>
    </>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  bar: { paddingLeft: space.lg, paddingRight: space.md, paddingBottom: space.sm, gap: 2 },
  message: { padding: space.lg },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingLeft: space.lg, paddingRight: space.lg, paddingVertical: space.sm },
  headName: { flex: 1, fontWeight: '600' },
  headWhere: { flexShrink: 1, color: colour.faint },
  emptyShelf: { paddingHorizontal: space.lg, paddingBottom: space.sm, color: colour.faint },
  doneWord: { color: colour.accentDeep, fontWeight: '600' },
  bulkBar: { position: 'absolute', left: 0, right: 0 },
  bulkRow: { flexDirection: 'row', alignItems: 'stretch', justifyContent: 'space-around', paddingVertical: space.sm },
  scrim: { flex: 1, backgroundColor: 'rgba(15,23,42,0.28)', alignItems: 'center', justifyContent: 'center', padding: space.lg },
  draft: { width: '100%', maxWidth: 420, backgroundColor: colour.surface, borderRadius: radius.md, padding: space.lg, gap: space.md },
  draftInput: { borderWidth: 1, borderColor: colour.lineStrong, borderRadius: radius.sm, paddingHorizontal: space.md, paddingVertical: space.sm, color: colour.ink },
  draftActs: { flexDirection: 'row', justifyContent: 'flex-end', gap: space.lg },
  draftCancel: { color: colour.faint },
  draftCreate: { color: colour.accentDeep, fontWeight: '700' },
}));
