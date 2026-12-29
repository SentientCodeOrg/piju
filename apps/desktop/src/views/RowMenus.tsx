/**
 * The row menus every screen but My Tasks' list opens through one host — the
 * web's `web/menu/row.ts` (a task, a file) and `web/noteMenu.ts` (a note),
 * one open at a time, placed at the pointer for a right-click
 * (`chrome/contextMenu.ts`'s `contextPoint()`) and under the ⋯ for a press.
 *
 * - A task: My Tasks' own `MineRowMenu`, as the drawer's sub-task rows use it.
 * - A note: Open always; Pin/Unpin, Move to and Delete wherever the row's
 *   own `offers` says the reader may write this note's own board ({@link
 *   NoteOffers}) — `note.pin` is a queued command like the other two now, so
 *   nothing here is a session route with no API twin any more. Labels, where
 *   the caller hands them over ({@link NoteOffers.labels}), open as their own
 *   panel of toggles, the way Move to does.
 * - A file: Preview (image, PDF, text, audio, video — {@link previewableKind}) and Open
 *   task always; Download too where the device holds a working token. Preview
 *   draws the web's own in-page lightbox (`filePreviewHost.ts`'s thin host
 *   over `web/filePreview.ts`) with bytes this device fetched itself and
 *   cached as a `blob:` URL — never the native open `platform/attachments.ts`'s
 *   `openAttachment()` runs for Download, which still fetches, caches to disk
 *   and hands the file to the OS. A row's own press previews the same way —
 *   {@link RowMenus.openFile} — matching `row.ts`'s own rule that the row's
 *   click is the menu's top entry; a file this host cannot preview falls back
 *   to opening its task instead, the same fallback `HomeFileRow.tsx`'s own
 *   `href` names for the web.
 *
 * ⚠️ IN A PORTAL ABOVE THE SEARCH MODAL (`z-index: 1015`), whose rows open
 * menus too.
 */

import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from '@piju/ui';
import { createPortal } from 'react-dom';
import type { Card } from '@piju/core/view/cards';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { t } from '../../../../resources/js/lang/store.js';
import { confirmThen } from '../../../../resources/js/web/seams';
import { flash } from '../chrome/FlashHost';
import { DESKTOP_BASE_URL } from '../session/session';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { mineLabels } from '@piju/ui/mine-labels';
import type { RowPort } from '../actions/rowMenuPort';
import type { DesktopCommand } from '../actions/commands';
import { contextPoint } from '../chrome/contextMenu';
import type { OpenLabels } from '../platform/attachments';
import { previewableKind, previewBlob, previewSource, PREVIEW_SIZE_CAP_BYTES } from './filePreviewHost';
import { desktopLocale } from '../screens/workLabels';
import { postItTooNarrow } from './PostIts';
import { MenuPanel, MineRowMenu, RowMenuDialogs, becomeElsewhere, placeFor, useRowMenuDismiss, useRowMenuFacts, type Item, type MadeRef, type RowMenuAnchor, type RowMenuPlace, type RowMenuState } from './MineRowMenu';
import { DeleteConfirmHost, type TaskRef, type WorkLabels } from './shared';

export interface MenuNote { tenantId: number; spaceId: number; id: number; folderId: number | null; pinned: boolean }
export interface MenuFile { tenantId: number; id: number; name: string; taskId: number; sizeBytes: number }
/** `published`: filing a note here publishes it, so the move asks first. */
export interface Shelf { id: number; name: string; published?: boolean }
/** A space the note may move to — `GET /api/v1/notes/{id}/space-options`. */
export interface NoteSpace { id: number; name: string }

/**
 * What a note row offers beyond Open — the web row's `data-note-offers`. Home
 * and search say `'pin postit'` (no Move, no Delete: `noteMenu.ts`'s own
 * reason — a menu off the note's board); Pin is not makeable there, the
 * post-it is (`views/PostIts.ts`). The notes tab offers everything.
 */
export interface NoteOffers {
  shelves?: readonly Shelf[]; deletes?: boolean; pin?: boolean; postit?: boolean;
  /**
   * Supplied only for the row the Notes pane is CURRENTLY editing — flushes
   * the pane's pending edits and closes it; the menu opens the post-it once
   * it resolves. Where `postItEditing` names this note and this is absent,
   * "Open as post-it" is refused exactly as before — `views/Notes.tsx` is
   * the one caller that wires it, for its own list rows only.
   */
  postItClose?(): Promise<void>;
  /**
   * `web/noteMenu.ts`'s label toggles: the note's board's words, those it
   * wears, and where the WHOLE next set goes. Absent (offline, read-only)
   * draws no Labels row.
   */
  labels?: { all: readonly { id: number; name: string }[]; worn: readonly number[]; set(ids: number[]): void };
  /** "Select" — starts the Notes list's bulk select on this row. Absent draws no such row. */
  select?(): void;
  /** "Open in new window", the Notes list's own: its pane lets the note go first. Absent: the host's `onOpenNoteWindow`. */
  window?(): void;
  /** "Open", the Notes list's own when its picks go to a window. Absent: the host's `onOpenNote`. */
  open?(): void;
  /**
   * A bulk Move: the menu opens straight on its shelves, `current` ticked
   * (`undefined` when the picks sit on different ones), and the choice goes
   * to `to` — after the published-shelf question — instead of filing `note`.
   */
  move?: { current: number | null | undefined; to(folderId: number | null): void };
  /**
   * `web/noteMenu.ts`'s three server-side acts, the Notes screen's own (online, writer only — it
   * refuses while an edit of the note is queued). Absent draws no such row.
   */
  duplicate?(): void;
  toTask?(): void;
  /** `load` lists the spaces the note may move to (null once a refusal is said); `to` moves it. */
  spaces?: { load(): Promise<readonly NoteSpace[] | null>; to(spaceId: number): void };
  /** Open straight on the space picker, as the note pane's ⋯ does — the menu appears once the list has. */
  start?: 'spaces';
}

/** What the screen a task row sits on adds to its menu — `data-menu-offers` and the clock `row.ts` asks after. */
export interface TaskScreen {
  offers?: { dates: boolean; ranks: boolean; today: string };
  onPlanTime?(): void;
}

export interface RowMenus {
  /** False while writes are locked: a task's menu has nothing to offer, so no ⋯ is drawn. */
  writes: boolean;
  /** `onLeave` runs after Open task — a modal the row sat in closes, as its own press does. */
  task(card: Card, dots: Element | null, onLeave?: () => void, screen?: TaskScreen): void;
  note(note: MenuNote, dots: Element | null, offers?: NoteOffers, onLeave?: () => void): void;
  file(file: MenuFile, dots: Element | null): void;
  /** The row's own press — the same in-page preview the menu's Preview entry runs, with no panel in between; falls back to the task where the file cannot be previewed. */
  openFile(file: MenuFile): void;
  /** {@link RowPort.openChildren} — Home's own way to the "still open" toast's read, with no `rowPort` prop of its own. Empty where this host has no port. */
  openChildren(card: Card): Promise<number[]>;
}

const Context = createContext<RowMenus | null>(null);

/** Null outside a host (a screen rendered alone): the screen draws no ⋯. */
export function useRowMenus(): RowMenus | null {
  return useContext(Context);
}

type Open =
  | { kind: 'task'; card: Card; state: RowMenuState; onLeave?: () => void; screen?: TaskScreen }
  | { kind: 'note'; note: MenuNote; offers: NoteOffers; onLeave?: () => void; stage: 'menu' | 'move' | 'labels' | 'delete' | 'spaces'; spaceList?: readonly NoteSpace[]; place: RowMenuPlace; anchor: RowMenuAnchor }
  | { kind: 'file'; file: MenuFile; place: RowMenuPlace; anchor: RowMenuAnchor };

function anchorOf(dots: Element | null): RowMenuAnchor {
  const at = contextPoint();
  if (at) return { left: at.x, right: at.x, top: at.y, bottom: at.y, pointer: true };
  const rect = dots?.getBoundingClientRect();
  return rect ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, pointer: false }
    : { left: 0, right: document.documentElement.clientWidth, top: 0, bottom: 0, pointer: false };
}

export function RowMenuHost({ children, labels, locale = desktopLocale(), today, rowPort, online, onMade, onCommand, onOpenTask, onOpenFocus, onOpenNote, onOpenNoteWindow, onOpenPostIt, postItEditing, onOpenAttachment, onPreviewAttachment, onCachePreviewAsset }: {
  children: React.ReactNode; labels: WorkLabels; locale?: string;
  /** The app's own day, which the menu's "Make today's top priority" writes to: the day Home reads. */
  today?: string;
  rowPort?: RowPort; online: boolean; onMade?(made: MadeRef): void;
  onCommand?(command: DesktopCommand): void | Promise<boolean>;
  onOpenTask(task: TaskRef): void;
  /** "Open in focus" — absent draws no such row. */
  onOpenFocus?(task: TaskRef): void;
  onOpenNote(note: { tenantId: number; spaceId: number; id: number }): void;
  /** "Open in new window" — `chrome/noteWindows.ts`'s `openNoteWindow`. Absent draws no such row. */
  onOpenNoteWindow?(note: MenuNote): void;
  /** "Open as post-it" (`web/noteMenu.ts`'s own entry) — `views/PostIts.ts`'s `openPostIt`. Absent draws no such row. */
  onOpenPostIt?(note: MenuNote): void;
  /**
   * The note the Notes pane is editing right now, if any — `noteMenu.ts`'s
   * `beingEdited()` gate, ported: never offer "Open as post-it" for that one
   * note, since a post-it and the pane editing the same row is two writers
   * racing over it. `usePostIts`' own `editing` option already shuts an
   * ALREADY-OPEN post-it the instant editing starts; this is its twin for
   * the menu, which must not offer to open a NEW one.
   */
  postItEditing?: { tenantId: number; id: number } | null;
  /** Download — fetches, caches to disk and hands the file to the OS. */
  onOpenAttachment?(tenantId: number, attachment: { id: number; name: string }, labels: OpenLabels): Promise<void>;
  /** Preview's own bytes — null on any failure, already flashed by the caller. Absent draws no Preview control. */
  onPreviewAttachment?(tenantId: number, attachment: { id: number; name: string }, labels: OpenLabels): Promise<Blob | null>;
  /** A previewed PDF, sound or film written to disk, read back as `asset://` — null falls back to a `blob:` URL (H4 CSP still allows it, just not WKWebView-reliable). */
  onCachePreviewAsset?(attachmentId: number, name: string, blob: Blob): Promise<string | null>;
}) {
  const words = taskDetailLabels(locale);
  const openLabels: OpenLabels = {
    unpaired: words.openFileUnpaired, refused: words.openFileRefused, gone: words.fileGone, failed: words.openFileFailed,
  };
  // Download's native open, shared by the row's own fallback (a file this
  // host cannot preview) and the menu's own Download entry.
  const openAttachmentFile = (file: MenuFile) => { void onOpenAttachment?.(file.tenantId, { id: file.id, name: file.name }, openLabels); };
  // A row's own preview key — `sizeBytes` too (L7 of the review), so a file
  // replaced under the same id (a different upload, the same attachment row)
  // is not drawn from a stale cache entry it never fetched.
  const previewKey = (file: MenuFile) => `${file.tenantId}:${file.id}:${file.sizeBytes}`;
  // Preview's own bytes, LRU-kept for the life of this host — an offline
  // re-open of a file already previewed once needs no connection. Capped
  // (M1 of the review): each `blob:` URL a tab never navigates away from
  // stays alive until explicitly revoked, so an unbounded cache is a real
  // leak, not a theoretical one.
  const previewCache = useRef(new Map<string, string>()).current;
  const PREVIEW_CACHE_CAPACITY = 8;
  const cachePreview = (key: string, url: string) => {
    previewCache.delete(key);
    previewCache.set(key, url);
    while (previewCache.size > PREVIEW_CACHE_CAPACITY) {
      const oldest = previewCache.keys().next().value;
      if (oldest === undefined) break;
      const evicted = previewCache.get(oldest);
      previewCache.delete(oldest);
      if (evicted !== undefined) URL.revokeObjectURL(evicted);
    }
  };
  // Every URL this host ever created dies with it — the tab-level twin of `cachePreview`'s own eviction.
  useEffect(() => () => { for (const url of previewCache.values()) URL.revokeObjectURL(url); previewCache.clear(); }, [previewCache]);
  // One fetch per attachment at a time — a second press while the first is
  // still in flight is a duplicate request, not a second lightbox.
  const previewInFlight = useRef(new Set<string>()).current;
  // Preview: the row's own press and the menu's Preview entry both run this
  // — cached bytes if this host already fetched them, else a fresh fetch,
  // drawn through the web's own lightbox (`filePreviewHost.ts`) with the
  // blob's type FORCED from the name, never the server's `Content-Type`
  // (`forceBlobType`'s own docblock). A file this host cannot preview at all
  // falls back to its task; one that can but is too large, or that this
  // device cannot fetch right now with nothing cached, falls back the same
  // way Download already does — never a silent no-op (M2 of the review).
  const previewFile = async (file: MenuFile) => {
    const kind = previewableKind(file.name);
    const toTask = () => onOpenTask({ tenantId: file.tenantId, taskId: file.taskId });
    if (kind === null) { toTask(); return; }
    if (file.sizeBytes > PREVIEW_SIZE_CAP_BYTES) { if (onOpenAttachment) openAttachmentFile(file); else toTask(); return; }
    const key = previewKey(file);
    const download = onOpenAttachment ? () => openAttachmentFile(file) : undefined;
    const cached = previewCache.get(key);
    if (cached !== undefined) { cachePreview(key, cached); previewBlob(file, kind, cached, download); return; }
    if (!online || !onPreviewAttachment) { toTask(); return; }
    if (previewInFlight.has(key)) return;
    previewInFlight.add(key);
    try {
      const blob = await onPreviewAttachment(file.tenantId, { id: file.id, name: file.name }, openLabels);
      if (!blob) return; // A live fetch failed — already flashed by the caller.
      // ⚠️ A PDF (AND A SOUND OR FILM — `drawsFromDisk`) GOES TO DISK AND DRAWS THROUGH `asset://` —
      // WKWebView does not reliably render a PDF `<iframe src="blob:…">`
      // (blank white); `convertFileSrc()`'s file-backed protocol is what its
      // own docs point at for exactly this. An image has no such bug inside
      // an `<img>` tag, so it keeps the cheaper `blob:` URL. Bytes that do
      // not match their name are refused (`previewSource`) and download instead.
      const url = await previewSource(blob, file.name, onCachePreviewAsset && (forced => onCachePreviewAsset(file.id, file.name, forced)));
      if (url === null) { if (download) download(); else toTask(); return; }
      cachePreview(key, url);
      previewBlob(file, kind, url, download);
    } finally {
      previewInFlight.delete(key);
    }
  };
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const taskCard = open?.kind === 'task' ? open.card : undefined;
  const facts = useRowMenuFacts(open?.kind === 'task' ? open.state.key : null, taskCard, rowPort, close, taskCard);
  const panelUp = open !== null && (open.kind === 'task' ? ['menu', 'convert', 'parent', 'spaces'].includes(open.state.stage) : open.kind === 'file' || open.stage !== 'delete');
  useRowMenuDismiss(panelUp, close);

  // A press on the ⋯ of the row already open shuts it; a right-click reopens where it landed.
  const same = (key: string) => contextPoint() === null && open !== null
    && (open.kind === 'task' ? open.state.key : open.kind === 'note' ? `n${open.note.tenantId}:${open.note.id}` : `f${open.file.tenantId}:${open.file.id}`) === key;
  const menus: RowMenus = {
    writes: onCommand !== undefined,
    task(card, dots, onLeave, screen) {
      const key = `${card.tenantId}:${card.id}`;
      if (same(key)) { close(); return; }
      const anchor = anchorOf(dots);
      setOpen({ kind: 'task', card, onLeave, screen, state: { key, stage: 'menu', place: placeFor(anchor, 380), anchor } });
    },
    note(note, dots, offers = {}, onLeave) {
      if (same(`n${note.tenantId}:${note.id}`)) { close(); return; }
      const anchor = anchorOf(dots);
      const opened = { kind: 'note' as const, note, offers, onLeave, place: placeFor(anchor, 160), anchor };
      if (offers.start === 'spaces' && offers.spaces) {
        void offers.spaces.load().then(spaceList => { if (spaceList) setOpen({ ...opened, stage: 'spaces', spaceList }); });
        return;
      }
      setOpen({ ...opened, stage: offers.move ? 'move' : 'menu' });
    },
    file(file, dots) {
      if (same(`f${file.tenantId}:${file.id}`)) { close(); return; }
      const anchor = anchorOf(dots);
      setOpen({ kind: 'file', file, place: placeFor(anchor, 100), anchor });
    },
    openFile: file => void previewFile(file),
    openChildren: card => (rowPort ? rowPort.openChildren(card) : Promise.resolve([])),
  };
  const measured = (height: number) => setOpen(was => {
    if (was === null) return was;
    if (was.kind === 'task') return was.state.anchor ? { ...was, state: { ...was.state, place: placeFor(was.state.anchor, height) } } : was;
    return { ...was, place: placeFor(was.anchor, height) };
  });
  const glyph = (name: string) => <i className={`fas ${name}`} aria-hidden="true" />;

  let drawn: React.ReactNode = null;
  if (open?.kind === 'task' && onCommand) {
    const card = open.card;
    const leave = open.onLeave;
    drawn = <>
      <MineRowMenu bare card={card} labels={labels} locale={locale} today={today} state={open.state} facts={facts}
        online={online && rowPort !== undefined}
        loadParents={() => (rowPort ? rowPort.parents(card) : Promise.resolve([]))}
        onOpen={() => undefined}
        onStage={stage => setOpen(was => (was?.kind === 'task' ? { ...was, state: { ...was.state, stage } } : was))}
        onMeasure={measured}
        onClose={close}
        onOpenTask={() => { onOpenTask({ tenantId: card.tenantId, taskId: card.id }); leave?.(); }}
        onOpenFocus={onOpenFocus ? () => { onOpenFocus({ tenantId: card.tenantId, taskId: card.id }); leave?.(); } : undefined}
        offers={open.screen?.offers}
        onPlanTime={open.screen?.onPlanTime}
        onCommand={command => onCommand(command)}
        openChildren={rowPort && (c => rowPort.openChildren(c))}
        onOnline={(verb, body) => rowPort?.online(card, verb, body)}
        onMade={onMade}
        testID="row-menu" />
      <RowMenuDialogs stage={open.state.stage} card={card} facts={facts} labels={labels} locale={locale}
        onCommand={onCommand} onOnline={verb => { if (rowPort) becomeElsewhere(rowPort.online, card, verb, onMade, locale); }}
        onDone={close} onCancel={close} />
    </>;
  } else if (open?.kind === 'note') {
    const { note, offers } = open;
    const shelves = offers.shelves;
    const act = (run: () => void) => () => { close(); run(); };
    // The shelf it is already on closes and writes nothing — `openSub()`'s own rule.
    const current = offers.move ? offers.move.current : note.folderId;
    const move = (folderId: number | null) => act(() => {
      if (folderId === current) return;
      const file = offers.move ? () => offers.move!.to(folderId)
        : () => void onCommand?.({ type: 'note.update', tenantId: note.tenantId, noteId: note.id, edits: { folderId } });
      if (shelves?.find(shelf => shelf.id === folderId)?.published) confirmThen({ title: surfaceLabels(locale).notes.shareFolderConfirm, onConfirm: file });
      else file();
    });
    // `web/noteMenu.ts`'s `build()` and `openSub()`, in their order, words and glyphs.
    const labelSet = offers.labels;
    const spaceOffer = offers.spaces;
    const items: Item[] = open.stage === 'spaces' && spaceOffer
      ? ((open.spaceList ?? []).length === 0 ? [{ key: 'spaces-none', label: t('note_no_other_spaces'), disabled: true }]
        : (open.spaceList ?? []).map(space => ({ key: `space-${space.id}`, label: space.name, icon: 'fa-layer-group', onPress: act(() => spaceOffer.to(space.id)) })))
      : open.stage === 'labels' && labelSet
      ? (labelSet.all.length === 0 ? [{ key: 'labels-none', label: t('note_labels_none'), disabled: true }]
        : labelSet.all.map(label => ({
          key: `label-${label.id}`, label: label.name, icon: 'fa-tag', role: 'menuitemcheckbox' as const, checked: labelSet.worn.includes(label.id),
          onPress: act(() => labelSet.set(labelSet.worn.includes(label.id) ? labelSet.worn.filter(id => id !== label.id) : [...labelSet.worn, label.id])),
        })))
      : open.stage === 'move' && shelves
      ? [{ id: null, name: t('notes_unfiled') }, ...shelves].map(shelf => ({
        key: `shelf-${shelf.id ?? 'none'}`, label: shelf.name, icon: shelf.id === null ? 'fa-inbox' : 'fa-folder',
        role: 'menuitemradio' as const, checked: shelf.id === current, onPress: move(shelf.id),
      }))
      : [
        { key: 'open', label: t('note_open'), icon: 'fa-up-right-from-square', onPress: act(() => { if (offers.open) offers.open(); else onOpenNote(note); open.onLeave?.(); }) },
        // The Notes list's own (`offers.window`) lets its pane go first — one editor per note.
        ...((offers.window ?? onOpenNoteWindow) ? [{
          key: 'window', label: t('open_in_new_window'), icon: 'fa-window-restore',
          onPress: act(() => { if (offers.window) offers.window(); else onOpenNoteWindow?.(note); open.onLeave?.(); }),
        }] : []),
        // `noteMenu.ts`'s "Copy note link": the server's open address, any reader.
        ...(note.id > 0 ? [{
          key: 'copy-link', label: t('copy_note_link'), icon: 'fa-link',
          onPress: act(() => { void navigator.clipboard?.writeText(`${DESKTOP_BASE_URL}/notes/${note.id}/open`).then(() => flash(t('link_copied'), 'success')).catch(() => undefined); }),
        }] : []),
        // `noteMenu.ts`'s own gate: never a temp id, a window too narrow, or
        // the note the pane is writing — UNLESS the pane offers its own way
        // to close first (`offers.postItClose`, `views/Notes.tsx`'s own
        // door), the one row `web/noteMenu.ts:667-679`'s port also lets
        // through now (owner decision 2026-09-25).
        ...(offers.postit && note.id > 0 && onOpenPostIt && !postItTooNarrow()
          && (!(postItEditing?.tenantId === note.tenantId && postItEditing.id === note.id) || offers.postItClose) ? [{
          key: 'postit', label: t('note_postit'), icon: 'fa-note-sticky',
          onPress: act(() => {
            if (offers.postItClose) void offers.postItClose().then(() => onOpenPostIt(note));
            else onOpenPostIt(note);
            open.onLeave?.();
          }),
        }] : []),
        ...(labelSet ? [{ key: 'labels', label: t('note_labels'), icon: 'fa-tag', submenu: true, onPress: () => setOpen({ ...open, stage: 'labels' }) }] : []),
        ...(onCommand && offers.pin ? [{
          key: 'pin', label: note.pinned ? t('note_unpin') : t('note_pin'), icon: 'fa-thumbtack',
          onPress: act(() => void onCommand({ type: 'note.pin', tenantId: note.tenantId, noteId: note.id, pinned: !note.pinned })),
        }] : []),
        ...(onCommand && shelves ? [
          { key: 'sep-move', separator: true as const },
          { key: 'move', label: t('note_move_to'), icon: 'fa-folder-open', submenu: true, onPress: () => setOpen({ ...open, stage: 'move' }) },
        ] : []),
        // `noteMenu.ts`'s Duplicate / Move to space… / Convert to task, after Pin and Move to, before Select.
        ...(offers.duplicate ? [{ key: 'duplicate', label: t('note_duplicate'), icon: 'fa-clone', onPress: act(offers.duplicate) }] : []),
        ...(spaceOffer ? [{
          key: 'space', label: t('note_move_to_space'), icon: 'fa-layer-group', submenu: true,
          onPress: () => void spaceOffer.load().then(spaceList => { if (spaceList) setOpen(was => (was?.kind === 'note' ? { ...was, stage: 'spaces', spaceList } : was)); }),
        }] : []),
        ...(offers.toTask ? [{ key: 'to-task', label: t('note_to_task'), icon: 'fa-list-check', onPress: act(offers.toTask) }] : []),
        ...(offers.select ? [{ key: 'select', label: mineLabels(locale).bulkSelectShort, icon: 'fa-square-check', onPress: act(offers.select) }] : []),
        ...(onCommand && offers.deletes ? [{ key: 'delete', label: t('note_delete'), icon: 'fa-trash-can', danger: true, onPress: () => setOpen({ ...open, stage: 'delete' }) }] : []),
      ];
    drawn = open.stage === 'delete'
      ? <DeleteConfirmHost labels={labels} busy={false} title={t('note_confirm_delete')} titleId="row-menu-note-delete-title"
        confirmLabel={t('delete_go')} icon={glyph('fa-trash')}
        onConfirm={act(() => void onCommand?.({ type: 'note.delete', tenantId: note.tenantId, noteId: note.id }))} onCancel={close} />
      : <MenuPanel bare label={open.stage === 'move' ? t('note_move_to') : open.stage === 'labels' ? t('note_labels') : open.stage === 'spaces' ? t('note_move_to_space_title') : t('note_menu')} items={items} place={open.place}
        onClose={close} onMeasure={measured} testID="note-menu" />;
  } else if (open?.kind === 'file') {
    const { file } = open;
    const act = (run: () => void) => () => { close(); run(); };
    const kind = previewableKind(file.name);
    const cachedPreview = previewCache.has(previewKey(file));
    // Cached bytes need no connection; a fresh fetch does — the menu says so, same as Download's own reason.
    const previewCannot = cachedPreview ? undefined : (!online || !onPreviewAttachment) ? words.needsConnection : undefined;
    const cannot = !online || !onOpenAttachment ? words.needsConnection : undefined;
    // `row.ts`'s `fileItemsFor()`: Preview (what `previewableKind` admits —
    // no doc/sheet/archive), Download, then Open task.
    const items: Item[] = [
      ...(kind !== null ? [{ key: 'preview', label: t('preview_file'), icon: 'fa-eye', disabled: previewCannot !== undefined, detail: previewCannot,
        onPress: act(() => void previewFile(file)) }] : []),
      { key: 'download', label: t('download_file'), icon: 'fa-download', disabled: cannot !== undefined, detail: cannot,
        onPress: act(() => openAttachmentFile(file)) },
      { key: 'task', label: t('time_block_open_task'), icon: 'fa-list-check', onPress: act(() => onOpenTask({ tenantId: file.tenantId, taskId: file.taskId })) },
    ];
    drawn = <MenuPanel bare label={file.name} items={items} place={open.place} onClose={close} onMeasure={measured} testID="file-menu" />;
  }

  return <Context.Provider value={menus}>
    {children}
    {drawn && createPortal(<div style={{ position: 'relative', zIndex: 1030 }}>{drawn}</div>, document.body)}
  </Context.Provider>;
}

/**
 * A row the shared component draws with no identity and no ⋯ — Home's Today
 * card, the search page's results — wrapped with both: the web row's own
 * mark (`mark`, e.g. `{ todayRow: '', taskId }`) so a right-click finds it,
 * and a ⋯ that hands the host its own box.
 */
export function MenuRow({ mark, label, note = false, onMenu, testID, children }: {
  mark: Record<string, string>; label: string | null; note?: boolean;
  onMenu(dots: Element | null): void; testID?: string; children: React.ReactNode;
}) {
  const dots = useRef<Element | null>(null);
  // ⚠️ THE MARKED WRAPPER STAYS EVEN WITH NO ⋯. `mark` is `taskRow`'s own
  // `[data-task-row][data-task-id]` opt-in — the row cursor's `ROWS` walk
  // (`web/cursor/row.ts`) finds a Tier A row by nothing else — so returning
  // bare `children` while writes are locked (`label === null`) dropped a
  // search row out of that walk entirely. Only the ⋯ button itself is
  // conditional on there being a label to press it for.
  return <View style={{ flexDirection: 'row', alignItems: 'center' } as const} dataSet={mark}>
    <View style={{ flex: 1, minWidth: 0 } as const}>{children}</View>
    {label !== null && <Pressable ref={dots as never} role="button" accessibilityLabel={label} title={label} aria-haspopup="true"
      dataSet={note ? { noteMenuOpen: '' } : { rowMenu: '' }} testID={testID}
      style={{ width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: 7 } as const}
      onPress={() => onMenu(dots.current)}>
      <Text><i className="fas fa-ellipsis" aria-hidden="true" /></Text>
    </Pressable>}
  </View>;
}
