/**
 * `/notes` — the spanning notes screen, mounted from the web's own Tier A
 * components (`resources/js/web/screens/App/Notes.tsx`'s own wiring, ported
 * to a host with no Inertia and no server request cycle):
 *
 *   - `NotesView` draws the two columns; `NoteGroup`/`NoteListRow` the list,
 *     `NotesToolbar` the list header (search, Filter, Sort, chips),
 *     `NotesPageActions` (Tier B) the page bar's New note split and ⋯.
 *   - `NotePane` draws the right column — read, edit, compose or "pick a
 *     note" — with the desktop's own `RichBox` as its editor slot, exactly as
 *     the old per-board screen hosted it.
 *
 * ⚠️ THE SHAPING IS NEW, NOT PORTED LINE FOR LINE. `NotesScreen::for()` reads
 * Postgres through `TaskNoteService`, resolves publication, and builds
 * `href`s a browser visits; this host reads SQLite through
 * `allNotes()`/`noteFoldersFor()` (both `packages/core`, shared with the
 * phone) and answers every `href` locally through one capture-phase listener,
 * the pattern the old per-board screen already used. The PORTABLE piece —
 * "which shelves exist, and what a board is called" — is lifted into
 * `packages/core/view/allNotes.ts` (`noteFoldersFor`) rather than written
 * here, so a future TS-based consumer of that package need not rebuild it;
 * the PHP shaping itself has no TypeScript twin to share code with — the two
 * stacks agree on the RULES (§ this file's own inline notes), not on a
 * module.
 *
 * Publication controls are read on demand for the selected note. The list's
 * shared IDs are cached from the server for offline row badges and filtering.
 * A shelf's own share panel, the two drag reorders and a note's labels (the
 * ⋯'s Labels, `web/noteMenu.ts`'s strip) are online only — each is a
 * request, never a queued command.
 *
 * The editor's name, the labels, the backlinks and the contents are all local:
 * `AllNotesRow`/`noteFacts()`, `backlinks()` (`NoteLinkIndex`'s rules on the
 * synced bodies) and `renderWithHeadings()` (`HeadingAnchors`' ids, the same
 * render `readBody` draws, so a contents entry jumps to its heading).
 */

import { SpaceViewTabs } from './SpaceViewTabs';
import type { CalendarMode } from './mineCalendarPlan';
import {
  NoteGroup,
  NotePane,
  NotesToolbar,
  NotesView,
  type NoteGroupShape,
  type NoteListRowShape,
  type NotePaneData,
  type NotePaneLabels,
  type NotePaneNote,
  type NotePaneShare,
  type NotePaneShareLabels,
  type NotesListShape,
  type NotesPickerKey,
  type NotesToolbarPickers,
  type NoteRowSelect,
  type JournalHeaderProps,
} from '@piju/ui/components/app/index';
import { MineBulkBar } from '@piju/ui/components/app/mine/MineBulkBar';
import type { DesktopCommand } from '../actions/commands';
import type { NoteEditor as NotePaneEditor } from '@piju/ui/components/app/NotePane';
import { NoteHistory, useNoteHistory, type NoteHistoryVersion } from '@piju/ui/components/app/NoteHistory';
import { NoteAiPanel, noteAiMenu, useNoteAi, type NoteAiPort } from '@piju/ui/components/app/NoteAiPanel';
import { embedsAttachmentImage } from '@piju/core/prose/attachmentImages';
import { notePresence, post as postOnline, read as readOnline } from '@piju/core/wire/online';
import { MAX_FOLDER_DEPTH, type NoteFolderShareLabels, type NoteGroupShareForm, type NoteShareDialogFrame } from '@piju/ui/components/app/NoteGroup';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { FolderShareDialogHost } from '../../../../resources/js/web/app/notes/FolderShareDialogHost';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IDEMPOTENCY_HEADER, type Transport } from '@piju/core/wire/types';
import type { Pickable } from '@piju/core/wire/attachments';
import type { Db } from '@piju/core/store/db';
import { PRESENCE_EVERY, later, type FreshNote } from '@piju/core/store/freshNote';
import { readMark, storedWorkspaces, writeMark } from '@piju/core/store/store';
import { entries } from '@piju/core/store/queue';
import { reportContent } from '../../../../resources/js/web/reportContent';
import { confirmThen } from '../../../../resources/js/web/seams';
import { flash } from '../chrome/FlashHost';
import { DESKTOP_BASE_URL } from '../session/session';
import { carriesFiles } from '../chrome/dropGuard';
import { covered } from '../chrome/shortcuts';
import { onNoteAdopted } from '@piju/core/store/apply';
import type { AllNotes as AllNotesData, AllNotesRow, EditableBoard, NoteLabelChip, NotesScreenFolder } from '@piju/core/view/allNotes';
import type { NoteBacklink } from '@piju/core/view/backlinks';
import { renderWithHeadings } from '@piju/core/prose/html';
import { fold } from '@piju/core/prose/fold';
import { noteTemplates, snippetAround, type NoteTemplate } from '@piju/core/view/notes';
import { journalFacts, journalLongDate, type JournalFacts } from '@piju/core/view/journal';
import { readCalendarFeed } from '@piju/core/wire/calendarFeed';
import { addDays } from '@piju/core/when/day';
import { journalStrings } from '@piju/ui/generated/journal';
import { useLocalEvents } from '../chrome/localEvents';
import { journalMeetings } from './journalMeetings';
import { NoteTemplates } from '@piju/ui/components/app/NoteTemplates';
import { askPrompt } from '../../../../resources/js/web/chrome/promptStore';
import { bulkBar, bulkOutcome, choice, mineLabels } from '@piju/ui/mine-labels';
import { t } from '../../../../resources/js/lang/store.js';
import { AppBarPage } from '../../../../resources/js/web/chrome/AppBarPage';
import { WAIT } from '../../../../resources/js/web/liveSave';
import { useRowMenus, type NoteOffers } from './RowMenus';
import { notesInWindow } from '../platform/notesInWindow';
import { desktopRoom, outboxDrained, watchesRooms } from '../live/room';
import { DeleteConfirmHost, useWorkStyles, type TaskGestures, type TaskRef, type WorkLabels } from './shared';
import { RichBox, type RichBoxHandle } from '../rich/RichBox';
import { ProseHtml, readContext, type DesktopProse } from '../rich/ProseHtml';
import { desktopLocale } from '../screens/workLabels';
import { useRegion } from '../region';
import { openWeb } from '../screens/SettingsWorkspace';
import { armNoteDrag } from '../../../../resources/js/web/noteDrag';
import { NotesPageActions } from '../../../../resources/js/web/app/notes/NotesPageActions';
import { NoteTemplatesDialog } from '../../../../resources/js/web/app/notes/NoteTemplatesDialog';
import { isPlain, isTyping } from '../../../../resources/js/web/keyGuards';
// ↑/↓ over the list — the web's own note cursor, on `row.ts`'s rules (`views/rowCursor.ts` loads those).
import '../../../../resources/js/web/cursor/note';

export interface DesktopNote {
  tenantId: number;
  spaceId: number;
  id: number;
  title: string;
  body: string | null;
  folderId: number | null;
  folderName: string | null;
  pinned: boolean;
  updatedAt: string | null;
  /** This note's OWN board's role — never the anchor's. Gates the pane: read-only wherever this is false. */
  canEdit: boolean;
  /** `noteFacts()`: the bare name — the pane says the sentence. */
  editorName: string | null;
  labels: NoteLabelChip[];
  backlinks: NoteBacklink[];
  /** `Y-m-d`: this note is the reader's note for that day (daily-note plan D1). Absent or null: an ordinary note. */
  journalDay?: string | null;
}

/** One label a board offers — `labels`, as `readLocal` reads it for the notes route. */
export interface NoteVocabularyLabel { tenant_id: number; space_id: number | null; id: number; name: string; color: string | null }

/**
 * Unsent text, held by `DesktopWork` for the reason `TaskDraft` is: a
 * revision bump unmounts this screen, and offline the coordinator bumps one
 * on a 1–30 s retry ladder. `newNote`/`composeBoardKey` are the composer's;
 * `title`/`body` the open note's own editor; `base` the stored body `body`
 * was started from, so a box seeded from the draft saves against THAT (D3, O1).
 */
export interface NoteDraft { title?: string; body?: string; base?: string; newNote?: string; composeBoardKey?: string }

/** Import's picker's `accept` — `NoteImport::EXTENSIONS`. */
const IMPORTABLE = /\.(md|markdown|txt|docx)$/i;

/** The web's own portal for a heading's share panel — module-level, so its identity never remounts the dialog. */
const hostShareDialog = (frame: NoteShareDialogFrame) => <FolderShareDialogHost {...frame} />;

/** `inReaderZone(updated_at, 'd/m/Y')` — the web row's own date. */
function dayMonthYear(iso: string | null): string {
  const at = iso === null ? null : new Date(iso);
  if (at === null || Number.isNaN(at.getTime())) return '';
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(at.getDate())}/${two(at.getMonth() + 1)}/${at.getFullYear()}`;
}

function boardKey(board: { tenantId: number; spaceId: number }): string {
  return `${board.tenantId}:${board.spaceId}`;
}

type Sort = 'manual' | 'title' | 'updated';

function sorted(rows: readonly AllNotesRow[], sort: Sort): AllNotesRow[] {
  if (sort === 'title') return [...rows].sort((a, b) => a.title.localeCompare(b.title));
  if (sort === 'updated') return [...rows].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  return [...rows]; // 'manual' — `allNotes()`'s own order: board-major, each board's arranged rank.
}

/** `needle` is the query folded once per render; `folded` is the row's title and body folded once per `data.rows`. */
function matches(folded: readonly [string, string] | undefined, needle: string): boolean {
  // Folded, and the whole body — not the preview, which stops at 120 characters (D6).
  return needle === '' || folded === undefined || folded[0].includes(needle) || folded[1].includes(needle);
}

function glyph(name: string) {
  return <i className={name} aria-hidden="true" />;
}

function toRowShape(note: AllNotesRow, selectedId: number | undefined, anchor: { tenantId: number; spaceId: number } | null, canDrag = false, shared = false, snippet = snippetAround(note.body, 140)): NoteListRowShape {
  const isAnchor = anchor !== null && note.tenantId === anchor.tenantId && note.spaceId === anchor.spaceId;
  return {
    id: note.id,
    title: note.title,
    // The web row's own `Note::snippet(140, $q)`: centred on the match while searching.
    snippet,
    when: dayMonthYear(note.updatedAt),
    // `NotesScreen::noteRow()`: the bare name; only the pane says the sentence.
    editedBy: note.editorName,
    pinned: note.pinned,
    shared,
    current: note.id === selectedId,
    href: `#note-${note.id}`,
    openHref: `#note-${note.id}`,
    workspace: note.boardLabel,
    folderId: note.folderId,
    draggable: canDrag && note.canEdit && note.id > 0,
    labels: note.labels,
    // `NotesScreen::for()`'s own rule: post-it only off a board the reader
    // cannot edit; post-it, pin and delete on any other editable one;
    // nothing at all — the full menu — on the anchor board.
    offers: isAnchor ? null : (note.canEdit ? 'postit pin delete' : 'postit'),
  };
}

function boardLabelFor(note: { tenantId: number; spaceId: number }, data: AllNotesData, folders: readonly NotesScreenFolder[]): string | null {
  const row = data.rows.find(one => one.tenantId === note.tenantId && one.spaceId === note.spaceId);
  if (row) return row.boardLabel;
  const folder = folders.find(one => one.tenantId === note.tenantId && one.spaceId === note.spaceId);
  return folder ? folder.boardLabel || null : null;
}

function buildGroup(key: string, folderId: number | null, name: string | null, where: string | null, rows: readonly AllNotesRow[], folded: boolean, selectedId: number | undefined, anchor: { tenantId: number; spaceId: number } | null, canEdit = false, canDrag = false, sharedIds: ReadonlySet<number> = new Set(), snippetOf: (row: AllNotesRow) => string = row => snippetAround(row.body, 140)): NoteGroupShape {
  return {
    key, folderId, name, glyph: folderId === null ? 'fas fa-inbox' : 'fas fa-folder',
    count: rows.length, where, folded, emptyText: rows.length === 0 ? surfaceLabels(desktopLocale()).notes.folderEmpty : null,
    draggable: false, zone: canDrag && (folderId === null || canEdit),
    rename: folderId !== null && canEdit ? { action: `/api/v1/notes/folders/${folderId}/update`, cancelHref: '', value: name ?? '', label: t('desktop_folder_rename'), nameLabel: t('desktop_folder_name'), saveLabel: t('desktop_folder_rename_save'), cancelLabel: t('desktop_folder_cancel') } : null,
    deleteForm: folderId !== null && canEdit ? { action: `/api/v1/notes/folders/${folderId}/delete`, confirm: t('folder_confirm_delete'), costs: [t('folder_confirm_delete_cost')], label: t('desktop_folder_delete') } : null,
    canShare: false, shared: false, share: null, shareForm: null,
    rows: rows.map(row => toRowShape(row, selectedId, anchor, canDrag, sharedIds.has(row.id), snippetOf(row))),
  };
}

/** The tree arithmetic a heading needs (D4): its indent, its parent, and where "New subfolder" posts. */
function treeOf(folder: NotesScreenFolder, canEdit: boolean): Pick<NoteGroupShape, 'depth' | 'parentId' | 'subfolderAction'> {
  return {
    depth: folder.depth,
    parentId: folder.parentId,
    subfolderAction: canEdit && folder.depth + 1 < MAX_FOLDER_DEPTH ? `/api/v1/spaces/${folder.spaceId}/notes/folders` : null,
  };
}

/**
 * The note's own board's shelves, as `NotePaneFiling` — item 14 of the
 * adversarial review. `null` when the board has none to choose between,
 * matching `pane.editor.filing`'s own web rule ("null on a board with no
 * filing row to draw — should not happen in practice; every board has one" —
 * this device's read is closer to the truth: a board really can have zero).
 */
function filingFor(board: { tenantId: number; spaceId: number }, folderId: number | null, folders: readonly NotesScreenFolder[]): NotePaneEditor['filing'] {
  const shelves = folders.filter(f => f.tenantId === board.tenantId && f.spaceId === board.spaceId);
  if (shelves.length === 0) return null;
  const words = surfaceLabels(desktopLocale()).notes;
  return {
    folders: shelves.map(f => ({ id: f.id, name: f.name, shared: f.published, depth: f.depth })),
    value: folderId,
    newLabel: t('note_folder_or_new'),
    selectLabel: t('note_folder'),
    placeholder: t('note_folder_or_new'),
    // `NotesScreen.php`'s filing words: the option's "· Shared", and the question asked before a note lands in one.
    sharedNote: words.folderShared,
    sharedConfirm: words.shareFolderConfirm,
  };
}

/** The minimal, always-valid rich-editor chrome `NotePane` never actually reads (§ this file's own docblock). */
function editorWire(note: DesktopNote, labels: WorkLabels, folders: readonly NotesScreenFolder[]): NotePaneEditor {
  return {
    chrome: { box: `desktop-note-${note.id}`, value: `desktop-note-${note.id}-value`, placeholder: '', label: labels.noteBody },
    labels: richEditorChrome[desktopLocale()]?.labels ?? richEditorChrome.en.labels,
    seededHtml: '',
    // ⚠️ EMPTY, ON PURPOSE — `pane.editor.markdown` seeds the HIDDEN autosave
    // field the web's `liveSave.ts` reads on a pause; this host autosaves
    // through `RichBox`'s own `onSave` instead (`saveEdit()`/`composeSave()`),
    // so a real value here would only be a second, invisible copy of the
    // note's prose sitting in the DOM.
    markdown: '',
    boxId: `desktop-note-${note.id}`,
    valueId: `desktop-note-${note.id}-value`,
    saveUrl: null,
    createUrl: null,
    peopleUrl: '',
    linksUrl: '',
    noteUrlTemplate: '',
    deleteUrlTemplate: '',
    filing: filingFor(note, note.folderId, folders),
  };
}

function paneNoteWire(note: DesktopNote, labels: WorkLabels, boardLabel: string | null, publication: { share: NotePaneShare | null; shareLabels: NotePaneShareLabels } | null, contents: NotePaneNote['contents']): NotePaneNote {
  return {
    id: note.id,
    title: note.title,
    // No `TaskMarkdown` render offline — `readBody` below turns this same
    // Markdown into the read view; `NotePane` never renders `html` itself
    // outside that callback.
    html: note.body ?? '',
    when: dayMonthYear(note.updatedAt),
    editedBy: note.editorName === null ? null : t('note_edited_by', { name: note.editorName }),
    pinned: note.pinned,
    canWrite: note.canEdit,
    labels: note.labels,
    folderName: note.folderName,
    backlinks: note.backlinks,
    backlinksLabel: t('note_linked_from'),
    contents,
    contentsLabel: t('note_contents'),
    canShare: publication !== null,
    share: publication?.share ?? null,
    shareLabels: publication?.shareLabels ?? null,
    fromTask: null,
    // The owning board's own label — never `null` off a span (this file's
    // own docblock: every row on this screen already carries one via
    // `toRowShape()`'s `workspace`). See `paneNoteWire`'s own call site.
    workspace: boardLabel,
    deleteForm: { action: '', confirm: labels.confirmDelete },
    pinForm: { action: '', label: note.pinned ? t('note_unpin') : t('note_pin') },
  };
}

const SORT_OPTIONS: { key: Sort; labelKey: string }[] = [
  { key: 'manual', labelKey: 'note_sort_manual' },
  { key: 'title', labelKey: 'note_sort_name' },
  { key: 'updated', labelKey: 'note_sort_edited' },
];

/** A note the pane writes into: the open one, or the one a compose session minted. */
type NoteTarget = { tenantId: number; id: number };
/**
 * A day's composer (daily-note plan D1), asked for by `DesktopWork.openJournal` when the day has no note: the board it
 * will be made on and the body it starts with. NOTHING IS MADE UNTIL THE READER CHANGES SOMETHING, the web's rule.
 */
export interface JournalCompose { day: string; body: string; tenantId: number; spaceId: number }
/** One compose session — {@link Notes}' `run`. `journal`: it is a day's composer, so its create names the day and never a shelf. */
interface ComposeRun {
  n: number; createdId: NoteTarget | null; creating: Promise<void> | null; journal: JournalCompose | null;
  /** The body last sent for the session's note (the create's, then each update's): the base of the next save, so a note somebody wrote first forks instead of being overwritten. */
  sent: string | null;
  /** The heading last sent, and whether the note is now a fork's copy: the copy keeps the name the server gave it unless the reader changes the heading. */
  titled: string | null; forked: boolean;
}
let runs = 0;
const newRun = (journal: JournalCompose | null = null): ComposeRun => ({ n: ++runs, createdId: null, creating: null, journal, sent: null, titled: null, forked: false });
/** The session's note, once any create in flight has settled; null if none was made. */
async function mintedBy(run: ComposeRun): Promise<NoteTarget | null> {
  while (run.createdId === null && run.creating !== null) await run.creating;
  return run.createdId;
}
/** The pane's heading field, as its autosave binding holds it. */
interface TitleBind { input: HTMLInputElement; baseline: string; owed: string | null }
/** A blank heading is sent as the product's word for it — what the server names an untitled note. */
const named = (title: string): string => (title.trim() === '' ? t('note_untitled') : title);
/**
 * A heading saved blank reads "Untitled note" in the list, so the field says
 * so too — at once if the caret is elsewhere, else when it leaves (the web's
 * `owedTitle`: rewriting a field under the caret moves it).
 */
function oweTitle(bind: TitleBind | null, word = named('')): void {
  if (bind === null) return;
  if (bind.input === document.activeElement) { bind.owed = word; return; }
  if (bind.input.value.trim() === '') { bind.input.value = word; bind.baseline = bind.input.value; }
}

// D5's shared half lives in core (the phone takes fresh text the same way); re-exported for this app's callers.
export { PRESENCE_EVERY, writeFreshNote, type FreshNote } from '@piju/core/store/freshNote';

export function Notes({
  db, data, folders: storedFolders, vocabulary = [], selectedId, selected, embedded = false, alone = false, onSwitchView, calendarMode, noteLoading = false, labels, onCommand, onCreateNoteQuiet, onEditing, onChanged, busy, draft = {}, onDraftChange, prose, online = false, transport, onSelect, onOpenWindow, onOpenTask, importNotes, onMade, saveNote, uploadToNote, pickUploadToNote, onOpenBin, takeFresh, drained, onMakeTasks, today, onOpenJournal, journalRequest, onJournalRequestTaken,
}: TaskGestures & {
  db?: Db;
  embedded?: boolean;
  /** The selected note's pane and nothing around it — a note window (`noteWindow.tsx`). */
  alone?: boolean;
  onSwitchView?(view: string, mode?: CalendarMode): void;
  /** The device's last-used calendar mode — the Calendar tab's word. */
  calendarMode?: CalendarMode;
  data: AllNotesData;
  folders: readonly NotesScreenFolder[];
  /** Every board's labels; the toolbar and a row's ⋯ narrow it. */
  vocabulary?: readonly NoteVocabularyLabel[];
  /** `route.note?.id` — which row the pane is open on, if any. */
  selectedId: number | undefined;
  /** The open note's own full body, or `null` while it is loading / gone. */
  selected: DesktopNote | null;
  /** True while the by-id read for `selectedId` is still in flight — DesktopWork's own `notesReady`. */
  noteLoading?: boolean;
  labels: WorkLabels;
  draft?: NoteDraft;
  onDraftChange?(patch: NoteDraft): void;
  prose?: DesktopProse | null;
  online?: boolean;
  transport?: Transport;
  /** Independent of the list — a caller (Home, search, the ⋯) already knows the note's own board. */
  onSelect(note: { tenantId: number; spaceId: number; id: number } | undefined): void;
  /**
   * A note to its own window (`chrome/noteWindows.ts`) — the pane's tool, the
   * row's ⋯, a double-click, and every pick while Settings says "Open notes
   * in a new window". Absent (a note window, the web): none of those.
   */
  onOpenWindow?(note: { tenantId: number; spaceId: number; id: number }): void;
  /** A task in "Linked from" — opened by its OWN workspace, as `DesktopWork.openTask` does. */
  onOpenTask?(task: TaskRef): void;
  /**
   * The compose pane's own autosave — `DesktopWork.tsx`'s `createNoteQuiet`:
   * admits the `note.create` and hands back its local id without opening
   * it, since the reader is still typing in the box that made it. Absent:
   * the composer never autosaves (a bare host with no writer, as `onCommand`
   * absent already means for every other write here).
   */
  onCreateNoteQuiet?(command: { type: 'note.create'; tenantId: number; spaceId: number; note: { title: string; body: string; folderId?: number | null; journalDay?: string } }): Promise<{ ok: boolean; id: number | null }>;
  /** The note this pane is writing — the open one, or the one the composer minted — so no post-it of it opens beside it. */
  onEditing?(note: NoteTarget | null): void;
  onChanged?(): void;
  /** The bin filtered to notes — the masthead's "Deleted notes"; absent, no button. */
  onOpenBin?(): void;
  /** Notes › Import — `NoteImportController::store` over the API; absent, no Import button. */
  importNotes?(spaceId: number, files: readonly File[]): Promise<{ status: number; body: unknown }>;
  /** DesktopWork's `onMade` — opens a server-made note once a pull has landed it here. */
  onMade?(made: { kind: 'note'; tenantId: number; id: number }): void;
  /** A file into the open note's prose — online, a note the server has (A1). */
  uploadToNote?(tenantId: number, noteId: number, file: Pickable): Promise<{ id: number; original_name: string | null }>;
  /** A note window's box: main picks and uploads into the open note; `null` when nothing was chosen. */
  pickUploadToNote?(image: boolean): Promise<{ id: number; name: string } | null>;
  /**
   * Somebody else's newer save of the open note (D5), answered by the presence
   * ping: the host writes the ONE row, as a pull does (`writeFreshNote`), and
   * resolves false when this note's own edit is still queued. Absent: never taken.
   */
  takeFresh?(note: FreshNote): Promise<boolean>;
  /** A window with no store of its own: whether main's outbox holds nothing of the open note (P5, outbox first, then join). */
  drained?(): Promise<boolean>;
  /** A note's "Make tasks" (D6): Plan with AI, seeded. Absent (a note window) draws no row. */
  onMakeTasks?(seed: { text: string; spaceId: number; tenantId: number }): void;
  /** The reader's day, for a day note's header. Absent with {@link onOpenJournal}: no header. */
  today?: string;
  /** A day's note, found or made (`DesktopWork.openJournal`): the header's arrows. Absent (a note window): no header. */
  onOpenJournal?(day: string): void;
  /** A day with no note, asked for by {@link onOpenJournal}'s host: opens its composer here, then {@link onJournalRequestTaken}. */
  journalRequest?: JournalCompose | null;
  onJournalRequestTaken?(): void;
  /** Notes › Download (D7) — `session/runtime.ts`'s `saveNote`; absent, no Download button. */
  saveNote?(tenantId: number, note: { id: number; title: string; body: string }, words: { name: (id: number) => string | null; unknown: string }, online: boolean, format?: 'md' | 'rtf' | 'docx' | 'odt'): Promise<boolean>;
}) {
  const styles = useWorkStyles();
  const rowMenus = useRowMenus();
  const root = useRef<HTMLDivElement | null>(null);
  const [publication, setPublication] = useState<{ id: number; share: NotePaneShare | null; shareLabels: NotePaneShareLabels } | null>(null);
  const [sharedIds, setSharedIds] = useState<ReadonlySet<number>>(new Set());
  const [sharedKnown, setSharedKnown] = useState(false);
  const [shareRevision, setShareRevision] = useState(0);
  useEffect(() => {
    let live = true;
    void (async () => {
      if (db) {
        const cached = await readMark(db, 'desktop_note_shared_ids');
        if (live && cached !== null) {
          try { setSharedIds(new Set((JSON.parse(cached) as number[]).filter(Number.isInteger))); setSharedKnown(true); }
          catch { /* A damaged cache is replaced by the next online read. */ }
        }
      }
      if (!online || !transport) return;
      const answer = await transport({ method: 'GET', path: '/api/v1/notes/shared', headers: { Accept: 'application/json' } });
      if (!live || answer.status !== 200 || !Array.isArray((answer.body as { ids?: number[] } | null)?.ids)) return;
      const ids = (answer.body as { ids: number[] }).ids.filter(Number.isInteger);
      setSharedIds(new Set(ids));
      setSharedKnown(true);
      if (db) await writeMark(db, 'desktop_note_shared_ids', JSON.stringify(ids));
    })().catch(() => undefined);
    return () => { live = false; };
  }, [db, online, transport, shareRevision]);

  /**
   * The shelves this reader may publish — `GET /api/v1/notes/folders/shares`,
   * boards they OWN only (`NotesScreen`'s `canShare` rule), and the panel's
   * words. Online only, never cached: it carries the addresses.
   */
  const [folderShares, setFolderShares] = useState<{ shares: ReadonlyMap<number, NotePaneShare | null>; labels: NoteFolderShareLabels } | null>(null);
  useEffect(() => {
    if (!online || !transport) { setFolderShares(null); return undefined; }
    let live = true;
    void transport({ method: 'GET', path: '/api/v1/notes/folders/shares', headers: { Accept: 'application/json' } })
      .then(answer => {
        const body = answer.body as { folders?: { id: number; share: NotePaneShare | null }[]; shareLabels?: NoteFolderShareLabels } | null;
        if (!live || answer.status !== 200 || !Array.isArray(body?.folders) || !body?.shareLabels) return;
        setFolderShares({ shares: new Map(body.folders.map(one => [one.id, one.share])), labels: body.shareLabels });
      }).catch(() => undefined);
    return () => { live = false; };
  }, [online, transport, shareRevision]);
  // The synced `published` flag, corrected by the owner's own fresher read until the next pull lands.
  // ⚠️ AND A SHELF UNDER A PUBLISHED ONE IS PUBLISHED (D4) — its own share is
  // null, but its ancestor's page serves it. Depth-first, so a parent comes first.
  const folders = useMemo(() => {
    const own = storedFolders.map(folder => (folderShares?.shares.has(folder.id)
      ? { ...folder, published: folderShares.shares.get(folder.id) != null } : folder));
    const out = new Map<number, NotesScreenFolder>();
    for (const folder of own) {
      const parent = folder.parentId === null ? undefined : out.get(folder.parentId);
      out.set(folder.id, parent?.published && !folder.published ? { ...folder, published: true } : folder);
    }
    return [...out.values()];
  }, [storedFolders, folderShares]);
  const words = surfaceLabels(desktopLocale()).notes;

  // "Report" is for what somebody else wrote: nothing to report in a workspace of one.
  const shared = (prose?.people.length ?? 0) > 1;

  useEffect(() => {
    if (!online || !transport || !selected || selected.id <= 0) return undefined;
    let active = true;
    void transport({ method: 'GET', path: `/api/v1/notes/${selected.id}/share`, headers: { Accept: 'application/json' } })
      .then(answer => {
        if (active && answer.status === 200 && typeof answer.body === 'object' && answer.body !== null) {
          const body = answer.body as { share: NotePaneShare | null; shareLabels: NotePaneShareLabels };
          setPublication({ id: selected.id, share: body.share, shareLabels: body.shareLabels });
        }
      }).catch(() => undefined);
    return () => { active = false; };
  }, [online, transport, selected?.id]);

  const [query, setQuery] = useState('');
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [sharedOnly, setSharedOnly] = useState(false);
  const [folderFilter, setFolderFilter] = useState<number | 'unfiled' | null>(null);
  const [pickedLabel, setLabelFilter] = useState<number | null>(null);
  const [pickedEditor, setEditorFilter] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>('manual');
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const [openPicker, setOpenPicker] = useState<NotesPickerKey | null>(null);
  // `NotePane`'s "shut every open menu", for the document listeners below.
  const paneMenus = useRef<(() => void) | null>(null);
  const [composing, setComposing] = useState(false);
  /**
   * One compose session: what it minted, and the create still in flight.
   * ⚠️ STATE, NOT A REF — "New note" starts a fresh one, and a save from the
   * session being left (its box's unmount, its title's flush) runs on the
   * closure of the render that drew it, so it still reaches ITS note rather
   * than creating a second one under the fresh session (M1). A day's composer
   * keeps its day and board HERE for the same reason.
   */
  const [run, setRun] = useState(newRun);
  const [composeBoardKey, setComposeBoardKey] = useState<string | undefined>(draft.composeBoardKey);
  const [composeFolderId, setComposeFolderId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [pinFailed, setPinFailed] = useState(false);
  // Bulk select — the phone's `NotesScreen` (`selecting`/`picked`/`bulk()`); the web has none.
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);

  // `labelPicker`: the vocabulary of every board the list reads — a board's own words and its workspace's.
  const boardsHere = new Set([...data.rows, ...data.editableBoards].map(boardKey));
  const tenantsHere = new Set([...data.rows, ...data.editableBoards].map(board => board.tenantId));
  const scopeLabels = vocabulary.filter(one => (one.space_id === null ? tenantsHere.has(one.tenant_id) : boardsHere.has(`${one.tenant_id}:${one.space_id}`)));
  // A filter whose option is gone (the last note that editor touched, a label off the list) stops narrowing.
  const labelFilter = pickedLabel !== null && scopeLabels.some(one => one.id === pickedLabel) ? pickedLabel : null;
  const editorFilter = pickedEditor !== null && data.rows.some(row => row.editorName === pickedEditor) ? pickedEditor : null;

  // ⚠️ AN EXTERNAL OPEN WINS OVER A LOCAL COMPOSE — `composing` is this
  // component's own state, never synced from `route.note`; a note opened
  // from OUTSIDE this screen's own click router (Home, search, a
  // `[[link]]` followed mid-compose — `DesktopWork`'s own `openNote()`)
  // only ever changes `selectedId`, and without this the compose form kept
  // drawing over it, `pane`'s own `composing` check winning first no matter
  // what `selectedId` became.
  useEffect(() => { if (selectedId !== undefined) setComposing(false); }, [selectedId]);

  const anchor = data.anchor;
  const searching = query.trim() !== '';
  // Typing stays responsive over every note drawn: the filter and the snippets catch up a render later.
  const listQuery = useDeferredValue(query);
  const canDrag = Boolean(onCommand) && sort === 'manual' && !searching && !pinnedOnly && !sharedOnly && folderFilter === null && labelFilter === null && editorFilter === null;
  // Selecting, a press toggles a pick: the drag engine stays asleep, but the shelves and the notice stay as they were.
  const dragOn = canDrag && !selecting;

  // A folder filter covers its subtree, as the web's `nfolder` does (D4).
  const underFilter = useMemo(() => {
    if (typeof folderFilter !== 'number') return null;
    const ids = new Set<number>([folderFilter]);
    for (const folder of folders) if (folder.parentId !== null && ids.has(folder.parentId)) ids.add(folder.id);
    return ids;
  }, [folders, folderFilter]);
  // Each body folded once per sync, not once per keystroke.
  const foldedRows = useMemo(() => new Map(data.rows.map(row => [row, [fold(row.title), fold(row.body ?? '')] as const])), [data.rows]);
  const filteredRows = useMemo(
    () => { const needle = fold(listQuery.trim()); return data.rows.filter(row => matches(foldedRows.get(row), needle) && (!pinnedOnly || row.pinned) && (!sharedOnly || sharedIds.has(row.id)) && (folderFilter === null || (folderFilter === 'unfiled' ? row.folderId === null || !folders.some(f => f.id === row.folderId) : row.folderId !== null && underFilter?.has(row.folderId) === true))
      && (labelFilter === null || row.labels.some(label => label.id === labelFilter)) && (editorFilter === null || row.editorName === editorFilter)); },
    [data.rows, foldedRows, listQuery, pinnedOnly, sharedOnly, sharedIds, folderFilter, underFilter, labelFilter, editorFilter]
  );
  // The web row's own `Note::snippet(140, $q)`: centred on the match while searching — each worked out once per query.
  const snippets = useMemo(() => new Map<AllNotesRow, string>(), [data.rows, listQuery]);
  const snippetOf = (row: AllNotesRow): string => {
    let snippet = snippets.get(row);
    if (snippet === undefined) { snippet = snippetAround(row.body, 140, listQuery); snippets.set(row, snippet); }
    return snippet;
  };

  // ⚠️ THE PINNED STRIP IS FILTERED BY THE SEARCH, NEVER EMPTIED BY IT — the
  // web's own shape: a search narrows what each column shows, it does not
  // replace the column with a flat result list. Same for the shelves below:
  // grouping never turns off, search only narrows the ROW SET flowing into
  // it. "Pinned only" is the one control that actually EMPTIES the paged
  // half — the strip is the whole answer, and nothing is paged beneath it.
  // ⚠️ SORTED HERE, ACROSS THE SPAN — `allNotes()`'s own rows are board-major
  // (each board's pinned rows are already `pinned_at desc` WITHIN that
  // board), so a span of several boards needs one more pass to read as a
  // single strip ordered by `pinned_at desc` overall, matching
  // `TaskNoteService::pinnedFor()` (item 15 of the adversarial review).
  const pinned = filteredRows
    .filter(row => row.pinned)
    .sort((a, b) => ((a.pinnedAt ?? '') < (b.pinnedAt ?? '') ? 1 : (a.pinnedAt ?? '') > (b.pinnedAt ?? '') ? -1 : b.id - a.id));
  const rest = pinnedOnly ? [] : sorted(filteredRows.filter(row => !row.pinned), sort);

  const groups: NoteGroupShape[] = [];
  const unfiledRows = rest.filter(row => row.folderId === null || !folders.some(f => f.id === row.folderId));
  if (unfiledRows.length > 0 || canDrag) {
    groups.push(buildGroup('unfiled', null, folders.length > 0 ? t('notes_unfiled') : null, null, unfiledRows, folded.unfiled === true, selectedId, anchor, false, canDrag, sharedIds, snippetOf));
  }
  for (const folder of folders) {
    const rows = rest.filter(row => row.folderId === folder.id);
    if (rows.length === 0 && !canDrag) continue;
    const key = `folder-${folder.id}`;
    const canEdit = data.editableBoards.some(board => board.tenantId === folder.tenantId && board.spaceId === folder.spaceId);
    const canShare = online && folderShares?.shares.has(folder.id) === true;
    const base = `/api/v1/notes/folders/${folder.id}/share`;
    groups.push({
      ...buildGroup(key, folder.id, folder.name, folder.boardLabel || null, rows, folded[key] === true, selectedId, anchor, canEdit, canDrag, sharedIds, snippetOf),
      ...treeOf(folder, canEdit),
      // Public through an ancestor (D4): a badge, never a share control of its own.
      sharedVia: folder.parentId !== null && folders.some(one => one.id === folder.parentId && one.published) ? words.folderSharedViaParent : null,
      // `NotesScreen::noteGroup()`'s grip: a real shelf, more than one on its board — and online, the reorder is a request.
      draggable: canDrag && online && canEdit && folders.filter(one => one.tenantId === folder.tenantId && one.spaceId === folder.spaceId).length > 1,
      shared: folder.published,
      canShare,
      share: canShare ? folderShares?.shares.get(folder.id) ?? null : null,
      shareForm: canShare ? { action: base, regenerateUrl: `${base}/regenerate`, revokeUrl: `${base}/delete`, label: folderShares?.labels.shareFolder ?? '' } : null,
    });
  }

  // Narrowed by anything a reader chose (a word typed, pinned-only, shared-
  // only) — `notes_empty_search`, not the "nothing has ever been written"
  // sentence, when THAT is why the list is empty.
  const narrowed = searching || pinnedOnly || sharedOnly || folderFilter !== null || labelFilter !== null || editorFilter !== null;
  const list: NotesListShape = {
    pinned: pinned.length > 0 ? buildGroup('pinned', null, labels.pinned, null, pinned, folded.pinned === true, selectedId, anchor, false, false, sharedIds, snippetOf) : null,
    groups,
    empty: pinned.length === 0 && groups.length === 0 ? { title: narrowed ? t('notes_empty_search') : t('notes_index_empty'), hint: null } : null,
    hint: null,
  };

  // ── bulk select ───────────────────────────────────────────────────────
  // A pick: a row the reader may write, synced (id > 0), and drawn — never a folded group's (the phone's rule).
  const locale = desktopLocale();
  const mine = mineLabels(locale);
  const keyOf = (row: { tenantId: number; id: number }) => `${row.tenantId}:${row.id}`;
  const shelfOf = (row: AllNotesRow) => (row.folderId !== null && folders.some(f => f.id === row.folderId) ? row.folderId : null);
  const laneOf = (row: AllNotesRow) => (row.pinned ? 'pinned' : shelfOf(row) === null ? 'unfiled' : `folder-${row.folderId}`);
  const openRows = [...pinned, ...rest].filter(row => row.canEdit && row.id > 0 && folded[laneOf(row)] !== true);
  const reachable = openRows.map(keyOf);
  const pickedRows = openRows.filter(row => picked.has(keyOf(row)));
  const openById = new Map(openRows.map(row => [row.id, row]));
  // A tick a fold, a page or a sync took off screen goes.
  useEffect(() => {
    const on = new Set(reachable);
    setPicked(was => { const next = new Set([...was].filter(key => on.has(key))); return next.size === was.size ? was : next; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reachable.join(',')]);
  const exitSelecting = () => { setSelecting(false); setPicked(new Set()); };
  const togglePick = (key: string) => setPicked(was => { const next = new Set(was); if (!next.delete(key)) next.add(key); return next; });
  // The bar spans the list's column, not the window (`Mine.tsx`'s `barBox`).
  const [barBox, setBarBox] = useState<{ left: number; width: number } | null>(null);
  useEffect(() => {
    const list = selecting ? root.current?.querySelector('[data-testid="notes-list"]') ?? null : null;
    if (!list) return undefined;
    const measure = (): void => { const box = list.getBoundingClientRect(); setBarBox({ left: box.left, width: box.width }); };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(list);
    window.addEventListener('resize', measure);
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, [selecting]);
  useEffect(() => {
    if (!selecting) return undefined;
    // `Mine.tsx`'s own binding: on `window`, after a panel's own Escape has answered.
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) exitSelecting(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selecting]);
  const rowSelect: NoteRowSelect | undefined = selecting ? {
    picked: shape => { const row = openById.get(shape.id); return row ? picked.has(keyOf(row)) : null; },
    onPick: shape => { const row = openById.get(shape.id); if (row && !bulkBusy) togglePick(keyOf(row)); },
    label: mine.bulkSelectShort,
  } : undefined;

  /** The phone's runner: one command per tick that `changes`, in reading order, one after another; one flash; the mode stays on. */
  async function bulk(command: (row: AllNotesRow) => DesktopCommand, changes: (row: AllNotesRow) => boolean = () => true, deleting = false): Promise<void> {
    if (bulkBusy || !onCommand) return;
    const targets = pickedRows.filter(changes);
    setBulkBusy(true);
    let done = 0;
    let missed = 0;
    let openGone = false;
    for (const row of targets) {
      try {
        if (await onCommand(command(row)) === false) missed += 1;
        else { done += 1; if (deleting && selected !== null && row.tenantId === selected.tenantId && row.id === selected.id) openGone = true; }
      } catch { missed += 1; }
    }
    setPicked(new Set());
    setBulkBusy(false);
    if (openGone) onSelect(undefined);
    flash(bulkOutcome(locale, done, missed, deleting), missed === 0 ? 'success' : done === 0 ? 'danger' : 'warning');
  }
  const allPinned = pickedRows.length > 0 && pickedRows.every(row => row.pinned);
  const allPicked = reachable.length > 0 && pickedRows.length === reachable.length;
  const bar = bulkBar(locale, allPicked);
  // One board between every pick — a shelf belongs to one.
  const bulkMovable = pickedRows.length > 0 && new Set(pickedRows.map(row => `${row.tenantId}:${row.spaceId}`)).size === 1;
  const bulkPin = () => void bulk(row => ({ type: 'note.pin', tenantId: row.tenantId, noteId: row.id, pinned: !allPinned }), row => row.pinned === allPinned);
  // The row menu's own Move to, opened on its shelves; picks in one group tick it, and choosing it writes nothing.
  const bulkMove = () => {
    const first = pickedRows[0];
    const at = new Set(pickedRows.map(shelfOf));
    rowMenus?.note({ tenantId: first.tenantId, spaceId: first.spaceId, id: first.id, folderId: first.folderId, pinned: first.pinned },
      document.querySelector('[data-testid="notes-bulk-bar-move"]') ?? null, {
        shelves: folders.filter(f => f.tenantId === first.tenantId && f.spaceId === first.spaceId).map(f => ({ id: f.id, name: f.name, published: f.published })),
        move: {
          current: at.size === 1 ? [...at][0] : undefined,
          to: folderId => void bulk(row => ({ type: 'note.update', tenantId: row.tenantId, noteId: row.id, edits: { folderId } }), row => shelfOf(row) !== folderId),
        },
      });
  };
  // A delete goes to the bin, still behind the shared confirmation.
  const bulkDelete = () => confirmThen({ title: words.confirmBulkDelete, danger: true, onConfirm: () => void bulk(row => ({ type: 'note.delete', tenantId: row.tenantId, noteId: row.id }), undefined, true) });

  // ── the pane ──────────────────────────────────────────────────────────
  // `HeadingAnchors`' ids under the note's own prefix — `readBody` renders the same, so each entry jumps to its heading.
  const anchorPrefix = selected ? `n${selected.id}-` : undefined;
  const body = selected?.body;
  const contents = useMemo(() => {
    if (!body) return [];
    const { headings } = renderWithHeadings(body, { ...readContext(prose ?? null), anchorPrefix });
    return headings.length < 2 ? [] : headings;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the text and the prefix; `prose` is a fresh object each render
  }, [body, anchorPrefix]);
  const labelsQueue = useRef<Promise<unknown>>(Promise.resolve());
  const labelsIntended = useRef(new Map<number, number[]>());
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const contentsRef = useRef(contents);
  contentsRef.current = contents;

  // ── a day note's header (daily-note plan D1): this device's facts for `selected.journalDay`, so it draws offline.
  // ⚠️ THE MEETINGS ARE THE HOST'S TO READ (`journalFacts`' docblock): the month cache, the disk first and then the
  // network so a stale month never holds the header back, plus the Mac's own calendars.
  // A day's composer shows its day's header too, before and after the note it will make exists.
  const dayCompose = composing ? run.journal : null;
  const journalDay = db && today && onOpenJournal ? (composing ? dayCompose?.day : selected?.journalDay) ?? null : null;
  const dayEvents = useLocalEvents(journalDay ?? '', journalDay ?? '', journalDay !== null);
  const [journalState, setJournalState] = useState<JournalFacts | null>(null);
  useEffect(() => {
    if (!db || !today || journalDay === null) { setJournalState(null); return undefined; }
    let live = true;
    void (async () => {
      for (const asked of online && transport ? [false, true] : [false]) {
        const chips = (await readCalendarFeed(transport, db, journalDay, journalDay, { online: asked })).chips;
        const facts = await journalFacts(db, journalDay, { today, meetings: journalMeetings(journalDay, chips, dayEvents) });
        if (live) setJournalState(facts);
      }
    })().catch(() => undefined);
    return () => { live = false; };
  }, [db, journalDay, today, data, online, transport, dayEvents]);
  const region = useRegion();
  const journalHeader = ((): JournalHeaderProps | null => {
    if (journalDay === null || journalState?.day !== journalDay || !today || !onOpenJournal) return null;
    const locale = desktopLocale();
    const words = journalStrings[locale] ?? journalStrings.en;
    return {
      longDate: journalLongDate(journalDay, locale),
      prev: { label: words.journal_prev_day, onPress: () => onOpenJournal(addDays(journalDay, -1)) },
      next: { label: words.journal_next_day, onPress: () => onOpenJournal(addDays(journalDay, 1)) },
      facts: journalState,
      labels: {
        priority: words.journal_priority, due: words.journal_due, done: words.journal_done, habits: words.journal_habits,
        dayPlan: words.journal_day_plan, emptyPast: words.journal_empty_past, emptyFuture: words.journal_empty_future,
        kept: words.journal_state_kept, missed: words.journal_state_missed, skipped: words.journal_state_skipped,
      },
      past: journalDay < today,
      clock: region.clock,
      // A task has no URL to follow here: its tenant is read off the row, one Postgres identity for every workspace.
      onOpenTask: id => { void db?.get<{ tenant_id: number }>('select tenant_id from tasks where id = ?', [id]).then(row => { if (row) onOpenTask?.({ tenantId: Number(row.tenant_id), taskId: id }); }); },
    };
  })();
  // A day's title already holds the date, and a date typed into a focused field is appended to: the caret belongs in the body
  // (the web's `focusEditable`). The editor draws its box after the first paint, so this waits for a `contenteditable`.
  useEffect(() => {
    const box = root.current;
    if (dayCompose === null || !box) return undefined;
    const editable = () => box.querySelector<HTMLElement>('[data-rich] [contenteditable="true"]');
    const now = editable();
    if (now) { now.focus(); return undefined; }
    const watch = new MutationObserver(() => { const found = editable(); if (found) { watch.disconnect(); found.focus(); } });
    watch.observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ['contenteditable'] });
    return () => watch.disconnect();
  }, [run.n, dayCompose === null]);
  const editableBoards = data.editableBoards;
  const composeBoard: EditableBoard | undefined = composeBoardKey !== undefined
    ? editableBoards.find(board => boardKey(board) === composeBoardKey)
    : (anchor !== null ? editableBoards.find(board => boardKey(board) === boardKey(anchor)) : undefined) ?? editableBoards[0];

  // D9: a reader who may not write watches the note's room in a read-only box, where this device runs one.
  const watches = Boolean(prose && online && transport && (db || drained) && watchesRooms());

  const pane: NotePaneData = composing
    ? {
      kind: 'compose', note: null,
      // A body editor from the first keystroke, matching the web's own
      // compose pane — `pane.editor !== null` is also what makes `NotePane`
      // render `props.editor` at all (§ this file's own docblock on the slot).
      editor: {
        chrome: { box: 'desktop-note-compose', value: 'desktop-note-compose-value', placeholder: '', label: labels.noteBody },
        labels: richEditorChrome[desktopLocale()]?.labels ?? richEditorChrome.en.labels,
        seededHtml: '', markdown: '', boxId: 'desktop-note-compose', valueId: 'desktop-note-compose-value',
        saveUrl: null, createUrl: null, peopleUrl: '', linksUrl: '', noteUrlTemplate: '', deleteUrlTemplate: '',
        // A day's note is filed by the server, so no shelf is offered.
        filing: composeBoard && run.journal === null ? filingFor(composeBoard, composeFolderId, folders) : null,
      },
      live: null, pick: null, compose: { locked: false },
    }
    : selectedId === undefined
      ? { kind: 'pick', note: null, editor: null, live: null, pick: { title: t('note_pick'), hint: t('note_pick_hint') }, compose: null }
      // ⚠️ LOADING, NOT "NOT HERE ANY MORE" — `noteLoading` is true for
      // exactly one render, while the by-id read for the note just pressed
      // is still in flight (`DesktopWork.tsx`'s own `notesReady`); reading
      // `selected === null` here instead would flash the "gone" sentence at
      // a note that is arriving, not missing.
      : noteLoading
        ? { kind: 'pick', note: null, editor: null, live: null, pick: { title: t('loading'), hint: null }, compose: null }
        : selected === null
          ? { kind: 'pick', note: null, editor: null, live: null, pick: { title: labels.missingNote, hint: null }, compose: null }
          : {
            kind: selected.canEdit ? 'edit' : 'read',
            // ⚠️ THE ROW'S OWN LABEL WHEN THE ROW IS STILL IN VIEW, THE
            // SHELF LIST'S OTHERWISE — `data.rows` can be narrowed away from
            // the very note this pane is open on (items 4/5's whole point);
            // `noteFoldersFor`'s own boards are the span, never narrowed.
            note: paneNoteWire(selected, labels, boardLabelFor(selected, data, folders), online && publication?.id === selected.id ? publication : null, contents),
            editor: selected.canEdit ? editorWire(selected, labels, folders) : null,
            viewer: !selected.canEdit && watches && selected.id > 0 ? editorWire(selected, labels, folders) : null,
            // `data-note-live`: a post-it of the note being edited here shuts, flushed (`beingEdited()`).
            live: selected.canEdit ? String(selected.id) : null,
            pick: null,
            compose: null,
          };

  const paneLabels: NotePaneLabels = {
    readOnly: t('note_read_only'),
    titleLabel: t('note_title'),
    titlePlaceholder: t('note_title_placeholder'),
    delete: labels.deleteNote,
    workspaceLabel: t('note_workspace'),
    workspaceHint: t('note_workspace_hint'),
    workspacePickFilter: t('note_board_pick_filter'),
    workspaceNoMatch: t('board_no_match'),
    download: t('note_download_md'),
    downloadRtf: t('note_download_rtf'),
    downloadDocx: t('note_download_docx'),
    downloadOdt: t('note_download_odt'),
    share: t('note_share'),
    sharePublicly: t('note_share_publicly'),
    print: t('note_print'),
    openWindow: t('open_in_new_window'),
    copyLink: t('copy_note_link'),
    history: t('note_history'),
    saveTemplate: t('note_save_as_template'),
    more: t('notes_more'),
    moveToFolder: t('notes_move_to_folder'),
    duplicate: t('note_duplicate'),
    moveToSpace: t('note_move_to_space'),
    toTask: t('note_to_task'),
    report: t('report'),
  };

  /**
   * ⚠️ THE TITLE IS READ OFF THE DOM, NOT REACT STATE — `NotePane`'s own
   * title `TextInput` is uncontrolled and carries no `onChangeText` (the web
   * reads `[data-note-title]` the same way, `Notes.tsx`'s own liveSave
   * wiring). The field the title binding below captured, while there is one:
   * a body saved as its pane unmounts still reads ITS pane's heading, never
   * the next pane's.
   */
  function titleValue(): string {
    // ⚠️ BY TESTID, NOT `[data-note-title]` — `NoteListRow.tsx`'s own title
    // `Text` carries the same dataSet key for a different reason (the
    // rename-tool's own marker), so an unscoped query for it can return one
    // of the visible rows' titles instead of the pane's actual input.
    const input = titleBind.current?.input ?? root.current?.querySelector<HTMLInputElement>('[data-testid="notes-pane-title-input"]');
    return input?.value ?? '';
  }

  /** One `note.update`, its refusal drawn under the pane. `from`: the body the box was edited from (D3); `fork`: a live room's text it never stored (§4.5). */
  async function update(target: NoteTarget, edits: { title?: string; body?: string }, from?: string, keep?: true): Promise<boolean> {
    if (!onCommand) return false;
    setSaveFailed(false);
    // The open note forked (see the listener below): its leaving saves land on the copy —
    // without the heading it still shows, unless the reader changed it: the copy keeps the name the server gave it.
    const fork = forked.current;
    const onCopy = fork !== null && fork.tenantId === target.tenantId && fork.from === target.id;
    if (onCopy && edits.title === fork.title) {
      edits = { ...edits };
      delete edits.title;
    }
    const ok = await onCommand({ type: 'note.update', tenantId: target.tenantId, noteId: onCopy ? fork.to : target.id, edits, ...(from === undefined ? {} : { from: { body: from } }), ...(keep ? { fork: true as const } : {}) });
    if (ok === false) setSaveFailed(true);
    return ok !== false;
  }

  /**
   * The edit pane's body autosave — `RichBox`'s own `onSave`, keyed on its note so an unmount saves into that one.
   *
   * ⚠️ IN A ROOM, THE TITLE ONLY (P5 review 2, §5.6 item 5): the body is the room's, and Node stores it
   * on its debounce; a classic body now is an outside write of the room's own text, folded in twice.
   * Every caller below (Open as post-it, Open in window, Download, the AI) goes through here.
   */
  async function saveEdit(body: string, base?: string, keep?: true): Promise<boolean> {
    if (selected === null) return false;
    const bind = titleBind.current;
    const title = titleValue();
    if (roomBound.current && !keep) {
      const ok = await update({ tenantId: selected.tenantId, id: selected.id }, { title: named(title) });
      if (ok && title.trim() === '') oweTitle(bind);
      return ok;
    }
    const key = `${selected.tenantId}:${selected.id}`;
    const was = lastSaved.current.get(key);
    lastSaved.current.set(key, { body, base: was?.base ?? selected.body ?? '' });
    const ok = await update({ tenantId: selected.tenantId, id: selected.id }, { title: named(title), body }, base, keep);
    if (!ok) { if (was) lastSaved.current.set(key, was); else lastSaved.current.delete(key); }
    if (ok && title.trim() === '') oweTitle(bind);
    return ok;
  }

  async function togglePin() {
    if (selected === null || !onCommand) return;
    setPinFailed(false);
    const ok = await onCommand({ tenantId: selected.tenantId, noteId: selected.id, type: 'note.pin', pinned: !selected.pinned });
    if (ok === false) setPinFailed(true);
  }

  async function confirmDelete() {
    if (selected === null || !onCommand) return;
    const ok = await onCommand({ tenantId: selected.tenantId, noteId: selected.id, type: 'note.delete' });
    setDeleting(false);
    if (ok !== false) onSelect(undefined);
  }

  /**
   * ⚠️ G2: THE BODY LAST SAVED, PER NOTE, until the projection moves off the
   * text it showed then (`base`). A save clears the draft at once, and a box
   * remounted before the screen re-reads would seed from the OLD body — its
   * next save based on it, folding over or forking against this one.
   */
  const lastSaved = useRef(new Map<string, { body: string; base: string }>());
  const savedKey = selected ? `${selected.tenantId}:${selected.id}` : '';
  const pendingSave = lastSaved.current.get(savedKey);
  let storedBody = selected?.body ?? '';
  if (pendingSave?.base === storedBody) storedBody = pendingSave.body;
  else lastSaved.current.delete(savedKey);

  // The rich box's own handle, read at save time — `NoteEditor`'s old pattern.
  const editBox = useRef<RichBoxHandle | null>(null);
  /** The edit box is in its note's live room: the presence ping takes nothing into the row under it (§5.6 item 3). */
  const roomBound = useRef(false);
  const composeBox = useRef<RichBoxHandle | null>(null);

  const liveRun = useRef(run);
  liveRun.current = run;
  /** The minted note, for {@link onEditing} — a render's worth of `run.createdId`. */
  const [minted, setMinted] = useState<NoteTarget | null>(null);
  // A day with no note opens its composer (`DesktopWork.openJournal`): a fresh session, taken once.
  useEffect(() => {
    if (!journalRequest) return;
    setComposing(true); setRun(newRun(journalRequest)); setMinted(null);
    onJournalRequestTaken?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new request, not the host's callback
  }, [journalRequest]);

  /**
   * The open note forked (D3): somebody else's body landed first, the server
   * kept theirs and this reader's text is a copy. THE SAVE TARGET MOVES FIRST,
   * then the copy is selected, so the leaving box's unmount save and its
   * heading's flush land on the copy. Only those: cleared once the switch
   * has committed, so the original stays editable as theirs.
   */
  const forked = useRef<{ tenantId: number; from: number; to: number; title: string } | null>(null);
  const live = useRef({ selected, onSelect, onDraftChange });
  live.current = { selected, onSelect, onDraftChange };
  useEffect(() => onNoteAdopted((tenantId, from, to) => {
    const { selected: open, onSelect, onDraftChange } = live.current;
    // A negative id is an adoption (a note made offline), not a fork.
    if (from < 0 || open === null || open.tenantId !== tenantId || open.id !== from) return;
    forked.current = { tenantId, from, to, title: open.title };
    // The draft was this text: the original is theirs now, never seeded with it.
    onDraftChange?.({ body: undefined, base: undefined });
    onSelect({ tenantId, spaceId: open.spaceId, id: to });
    flash(t('desktop_note_forked'), 'warning');
  }), []);
  // A note made offline takes its server id: every save after that names it.
  useEffect(() => onNoteAdopted((tenantId, local, real) => {
    const at = liveRun.current;
    if (at.createdId?.tenantId !== tenantId || at.createdId.id !== local) return;
    at.createdId = { tenantId, id: real };
    setMinted(at.createdId);
    // A real `local` is a fork (the original's id), not an offline note taking its own: say so, as the open note's does.
    if (local > 0) { at.forked = true; flash(t('desktop_note_forked'), 'warning'); }
  }), []);

  /**
   * The composer's autosave — the first call CREATES the note and every call
   * after it UPDATES the one that made (the web's own `liveSave.ts`
   * `noteId.current`/`becomeNote()`: create once, then update, the SAME box
   * the whole time).
   *
   * ⚠️ THE PANE NEVER SWITCHES. `onCreateNoteQuiet` admits the `note.create`
   * WITHOUT navigating: flipping `selectedId` would close this composer under
   * a reader still typing in it. `run.createdId` remembers the minted note.
   *
   * ⚠️ A SAVE LANDING WHILE THE CREATE IS IN FLIGHT WAITS FOR IT (M3), then
   * updates the minted note — never a second create, never a dropped save.
   *
   * ⚠️ NOT CREATED FROM AN EMPTY COMPOSER — the web's own `written()` gate.
   * A blank heading goes as the product's "Untitled note" and is written back
   * into the field once the caret leaves it (the web's `owedTitle`).
   */
  async function composeSave(body?: string, titleOverride?: string, at: ComposeRun = run): Promise<boolean | void> {
    if (!onCommand) return false;
    const bind = titleBind.current;
    const title = titleOverride ?? titleValue();
    const text = body ?? composeBox.current?.value() ?? '';
    // A day's note with its heading cleared is filed under the day: the server names only a BLANK title that way.
    const filed = title.trim() === '' && at.journal ? at.journal.day : named(title);
    // ⚠️ CHECKED AGAIN AFTER EVERY WAIT, with no `await` between the last
    // check and claiming `creating` below — two saves in one tick make one note.
    while (at.createdId === null && at.creating !== null) await at.creating;
    if (at.createdId !== null) {
      // ⚠️ BASED ON WHAT THIS SESSION LAST SENT, like an open note's save: a create the server answered `existing`
      // left somebody else's body in the note, and an unbased update would overwrite it. Based, it forks.
      const was = at.sent;
      at.sent = text;
      const ok = await update(at.createdId, at.forked && filed === at.titled ? { body: text } : { title: filed, body: text }, was ?? undefined);
      if (ok) at.titled = filed;
      if (!ok && at.sent === text) at.sent = was;
      if (ok && title.trim() === '') oweTitle(bind, filed);
      return ok;
    }
    if (title.trim() === '' && text.trim() === '') return;
    // A day's composer is made on the board it was asked for, naming the day and never a shelf.
    const board = at.journal ?? composeBoard;
    if (!board || !onCreateNoteQuiet) return false;
    let settled!: () => void;
    at.creating = new Promise<void>(done => { settled = done; });
    try {
      const { ok, id } = await onCreateNoteQuiet({ type: 'note.create', tenantId: board.tenantId, spaceId: board.spaceId, note: { title: filed, body: text, ...(at.journal ? { journalDay: at.journal.day } : { folderId: composeFolderId }) } });
      if (ok && id !== null) {
        at.createdId = { tenantId: board.tenantId, id };
        at.sent = text;
        at.titled = filed;
        if (liveRun.current === at) setMinted(at.createdId);
      } else if (!ok && liveRun.current === at) {
        setSaveFailed(true);
      }
      if (ok && title.trim() === '') oweTitle(bind, filed);
      return ok;
    } finally {
      at.creating = null;
      settled();
    }
  }
  // The latest render's composer (its board and shelf), for a heading bound earlier.
  const liveCompose = useRef(composeSave);
  liveCompose.current = composeSave;

  const editorNode = pane.kind === 'edit' && selected !== null && prose ? (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {/* Keyed on the note: an unmount's save runs on ITS OWN last props, so it reaches the note it was typed into. */}
      <RichBox key={`${selected.tenantId}-${selected.id}`} id={`desktop-${selected.tenantId}-${selected.id}-note`} kind="note" stored={storedBody} draft={draft.body} draftBase={draft.base}
        prose={prose} exclude={selected.id} handle={editBox} onDraft={(text, base) => { onDraftChange?.({ body: text, base: text === undefined ? undefined : base }); setSaveFailed(false); }}
        onSave={(markdown, base, keep) => saveEdit(markdown, base, keep ? true : undefined)}
        {...(online && transport && (db || drained) && selected.id > 0 ? {
          // The note's live room (P5): asked whenever the engine is prose, after this device's outbox.
          collab: desktopRoom(transport, () => (db ? outboxDrained(db, selected.tenantId, 'note', selected.id) : drained!()), 'note', selected.id),
          onRoom: (bound: boolean) => { roomBound.current = bound; },
          // A store of the room is what the server holds: the local row takes it, as a presence answer would.
          // ⚠️ THE SERVER'S STAMP (P5 review 9): `writeFreshNote` compares it with later pulls; a server too old to say falls back to this clock.
          onStored: (markdown: string, updatedAt: string | null) => void takeFresh?.({ tenantId: selected.tenantId, id: selected.id, title: selected.title, body: markdown, updatedAt: updatedAt ?? new Date().toISOString() }),
        } : {})}
        onUpload={uploadToNote && online && selected.id > 0
          ? async file => { const row = await uploadToNote(selected.tenantId, selected.id, file); return { id: row.id, name: row.original_name ?? file.name }; }
          : undefined}
        onPickUpload={!uploadToNote && pickUploadToNote && online && selected.id > 0 ? image => pickUploadToNote(image) : undefined} />
    </div>
  ) : pane.viewer && selected !== null && prose && transport ? (
    // ⚠️ ITS OWN KEY: the same note turning editable must remount a box that is `editable: false` for good.
    // No `onRoom`/`onStored`: a viewer's row is the presence ping's (`roomBound` is the editor's), and a stored write carries the heading it has, which may be stale.
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <RichBox key={`${selected.tenantId}-${selected.id}-watch`} id={`desktop-${selected.tenantId}-${selected.id}-note`} kind="note" stored={storedBody} prose={prose} exclude={selected.id} readOnly
        collab={desktopRoom(transport, () => (db ? outboxDrained(db, selected.tenantId, 'note', selected.id) : drained!()), 'note', selected.id)} />
    </div>
  ) : pane.kind === 'compose' && prose ? (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {/* No `draft`: every word typed here is autosaved into the session's own note, so a draft would only seed the NEXT session with this one's text. */}
      <RichBox id="desktop-note-compose" kind="note" stored={run.journal?.body ?? ''} prose={prose} handle={composeBox}
        onDraft={text => onDraftChange?.({ body: text })} onSave={markdown => composeSave(markdown)} />
    </div>
  ) : null;

  /**
   * The heading's own autosave — `RichBox`'s `onSave` only covers the body.
   * The web's `Notes.tsx` shape (its liveSave wiring): a pause in typing
   * saves it (`WAIT`), Enter and blur save it at once, on the uncontrolled
   * field found inside the pane. A `note.update` of the title alone — the
   * body is its own box's to send.
   *
   * ⚠️ WHAT TO SAVE INTO IS DECIDED WHEN THE FIELD IS BOUND, NEVER AT FLUSH
   * TIME (H5). The cleanup flushes too (a route away is a prop change, and
   * WKWebView need not fire `blur` on a removed node), and it runs AFTER the
   * next render: dispatched on that render's pane, an edit's heading flushed
   * by ⌘4 became a brand-new note. An edit binding writes its own note; a
   * compose binding its own session.
   *
   * ⚠️ A BASELINE, THE SAME RULE `RichBox` SAVES BY, and a refused save puts
   * it back so the next pause or blur retries (M2).
   */
  const titleBind = useRef<TitleBind | null>(null);
  useEffect(() => {
    if (pane.kind !== 'edit' && pane.kind !== 'compose') return undefined;
    const input = root.current?.querySelector<HTMLInputElement>('[data-testid="notes-pane-title-input"]');
    if (!input) return undefined;
    const bind: TitleBind = { input, baseline: input.value, owed: null };
    titleBind.current = bind;
    const target = pane.kind === 'edit' && selected !== null ? { tenantId: selected.tenantId, id: selected.id } : null;
    const session = run;
    const save = async (title: string): Promise<boolean | void> => {
      if (target === null) return liveCompose.current(undefined, title, session);
      const ok = await update(target, { title: named(title) });
      if (ok && title.trim() === '') oweTitle(bind);
      return ok;
    };
    let timer: number | undefined;
    const flush = () => {
      window.clearTimeout(timer);
      const saving = input.value;
      if (saving === bind.baseline) return;
      const was = bind.baseline;
      bind.baseline = saving;
      void save(saving).then(ok => { if (ok === false && bind.baseline === saving) bind.baseline = was; });
    };
    const pause = () => { window.clearTimeout(timer); timer = window.setTimeout(flush, WAIT); };
    const enter = (event: KeyboardEvent) => { if (event.key === 'Enter') { event.preventDefault(); flush(); } };
    const blur = () => {
      flush();
      if (bind.owed !== null && input.value.trim() === '') { input.value = bind.owed; bind.baseline = bind.owed; }
      bind.owed = null;
    };
    input.addEventListener('input', pause);
    input.addEventListener('keydown', enter);
    input.addEventListener('blur', blur);
    return () => {
      input.removeEventListener('input', pause);
      input.removeEventListener('keydown', enter);
      input.removeEventListener('blur', blur);
      flush();
      if (titleBind.current === bind) titleBind.current = null;
    };
    // The binding is the pane's, and so is what it saves into — see above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pane.kind, selected?.id, run]);
  // A fork's redirect ends once the copy is open — AFTER the binding above, so its cleanup's flush has already read it.
  useEffect(() => { if (forked.current !== null && selected?.id !== forked.current.from) forked.current = null; }, [selected?.id]);

  // The note this pane is writing, so a post-it of it is never opened beside it (M4).
  const editing = pane.kind === 'edit' && selected !== null ? `${selected.tenantId}:${selected.id}`
    : pane.kind === 'compose' && minted !== null ? `${minted.tenantId}:${minted.id}` : null;
  useEffect(() => {
    if (!onEditing) return undefined;
    const [tenantId, id] = editing === null ? [] : editing.split(':').map(Number);
    onEditing(editing === null ? null : { tenantId, id });
    return () => onEditing(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the note, not the host's callback
  }, [editing]);

  /**
   * "Open as post-it", pressed on the row THIS pane is writing — `RowMenus.tsx`'s
   * own gate says no press reaches it there otherwise (M4's `postItEditing`).
   * This is the one press that closes the pane first, flushed, so the pane and
   * the post-it never hold the note together even for a moment.
   *
   * ⚠️ `saveEdit` ALONE, NOT ALSO THE TITLE EFFECT'S OWN `flush`. `saveEdit`
   * already reads the CURRENT title off the DOM (`titleValue()`) and sends it
   * together with the body — the same one `note.update` the title's own pause
   * or blur would have sent. `RichBox`'s handle marks its own text saved
   * (`saved()`) so its unmount, right after, does not send it again.
   */
  async function closeForPostIt(): Promise<void> {
    if (pane.kind === 'edit' && selected !== null) {
      const box = editBox.current;
      const text = box ? box.value() : (selected.body ?? '');
      const ok = await saveEdit(text, box?.base());
      if (ok && box) box.saved(text);
    }
    onSelect(undefined);
    // Two frames: `onSelect` re-routes, which unmounts this pane on a LATER
    // render — `beingEdited()` (shared with the web, `web/notePostIt/index.ts`)
    // reads `[data-note-live]` off the DOM directly, and a read before that
    // render has painted still finds it, so `show()` would refuse the note as
    // still being edited.
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }

  /** A note to its window: this pane lets go of it first, flushed — one editor per note (`noteWindows.ts`). */
  async function openInWindow(note: { tenantId: number; spaceId: number; id: number }): Promise<void> {
    if (pane.kind === 'compose' && minted?.tenantId === note.tenantId && minted.id === note.id) {
      // The composer's own note: its last words saved, then the composer ends.
      const box = composeBox.current;
      const text = box?.value() ?? '';
      if (await composeSave(text) && box) box.saved(text);
      setComposing(false);
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    } else if (selectedId === note.id) await closeForPostIt();
    onOpenWindow?.(note);
  }
  // The click router's listeners are bound in an effect: this reads the latest render's.
  const toWindow = useRef(openInWindow);
  toWindow.current = openInWindow;

  const readBody = (html: string) => (html ? <ProseHtml markdown={html} prose={prose ?? null} anchorPrefix={anchorPrefix} /> : null);

  /**
   * `.tasks-note-filing`'s `<select data-note-folder>` — item 14's own note
   * that `folderSelect` is "the CONTAINER['s]" to build (`NotePane.tsx`'s own
   * docblock). Edit dispatches `note.update({folderId})` at once, matching
   * the web's own `note-filing.js` — no separate Save step for the shelf.
   */
  function onFolderChange(raw: string) {
    const folderId = raw === '' ? null : Number(raw);
    // ⚠️ A SHARED SHELF ASKS FIRST — filing a note there publishes it (the web's `folderField` change handler).
    const into = folderId === null ? undefined : pane.editor?.filing?.folders.find(one => one.id === folderId);
    if (into?.shared && folderId !== (pane.editor?.filing?.value ?? null)) {
      confirmThen({ title: words.shareFolderConfirm, onConfirm: () => fileInto(folderId) });
      return;
    }
    fileInto(folderId);
  }

  function fileInto(folderId: number | null) {
    // The composer's shelf, and its note once autosave has minted one — after
    // a create still in flight, which carried the shelf as it was (L3).
    if (pane.kind === 'compose') {
      setComposeFolderId(folderId);
      void mintedBy(run).then(made => { if (made !== null) void onCommand?.({ tenantId: made.tenantId, noteId: made.id, type: 'note.update', edits: { folderId } }); });
      return;
    }
    if (pane.kind === 'edit' && selected !== null && onCommand) {
      void onCommand({ tenantId: selected.tenantId, noteId: selected.id, type: 'note.update', edits: { folderId } });
    }
  }

  const filing = pane.editor?.filing ?? null;
  const folderSelectNode = filing ? (
    <select
      className="uk-select"
      data-note-folder=""
      value={filing.value ?? ''}
      onChange={event => onFolderChange(event.target.value)}
      aria-label={filing.selectLabel}
    >
      <option value="">{filing.newLabel}</option>
      {filing.folders.map(f => <option key={f.id} value={f.id} data-shared={f.shared ? '' : undefined}>{'\u00a0\u00a0\u00a0'.repeat(f.depth ?? 0) + (f.shared ? `${f.name} · ${filing.sharedNote}` : f.name)}</option>)}
    </select>
  ) : null;

  // ── the toolbar ───────────────────────────────────────────────────────
  const sortPicker = {
    on: sort !== 'manual',
    glyph: 'fas fa-arrow-down-wide-short',
    tooltip: t('note_sort'),
    current: t((SORT_OPTIONS.find(option => option.key === sort) ?? SORT_OPTIONS[0]).labelKey),
    title: t('note_sort'),
    options: SORT_OPTIONS.map(option => ({ href: `#sort-${option.key}`, label: t(option.labelKey), glyph: null, color: null, current: option.key === sort })),
  };
  // ⚠️ FROM `noteFoldersFor`, NOT A SECOND READ — the same shelves the list
  // groups by, offered as a filter too (item 14). Built only when there is
  // more than one to choose between (a lone shelf narrows to what is already
  // shown).
  const folderPicker = folders.length > 0 ? {
    on: folderFilter !== null,
    clearHref: '#filter-folder-any',
    glyph: 'fas fa-folder',
    tooltip: t('note_move_to'),
    current: folderFilter === 'unfiled' ? t('notes_unfiled') : folders.find(f => f.id === folderFilter)?.name ?? t('note_move_to'),
    title: t('note_move_to'),
    options: [
      { href: '#filter-folder-unfiled', label: t('notes_unfiled'), glyph: null, color: null, current: folderFilter === 'unfiled' },
      ...folders.map(f => ({ href: `#filter-folder-${f.id}`, label: '\u2003'.repeat(f.depth) + f.name, glyph: null, color: null, current: f.id === folderFilter })),
    ],
  } : null;
  // `NotesScreen`'s `editorPicker`: drawn only when more than one person edited
  // something here. ponytail: by name — the row carries no editor id.
  const editors = [...new Set(data.rows.map(row => row.editorName).filter((name): name is string => name !== null))].sort((a, b) => a.localeCompare(b));
  const editorPicker = editors.length > 1 ? {
    on: editorFilter !== null,
    clearHref: '#filter-by-',
    glyph: 'fas fa-user-pen',
    tooltip: t('note_by'),
    current: editorFilter ?? t('note_by_anyone'),
    title: t('note_by'),
    options: [
      { href: '#filter-by-', label: t('note_by_anyone'), glyph: 'fas fa-asterisk', color: null, current: editorFilter === null },
      ...editors.map(name => ({ href: `#filter-by-${encodeURIComponent(name)}`, label: name, glyph: 'fas fa-user', color: null, current: name === editorFilter })),
    ],
  } : null;
  const labelPicker = scopeLabels.length > 0 ? {
    on: labelFilter !== null,
    clearHref: '#filter-label-any',
    glyph: 'fas fa-tag',
    tooltip: t('note_label'),
    current: scopeLabels.find(one => one.id === labelFilter)?.name ?? t('note_label_any'),
    title: t('note_label'),
    options: [
      { href: '#filter-label-any', label: t('note_label_any'), glyph: 'fas fa-asterisk', color: null, current: labelFilter === null },
      ...scopeLabels.map(one => ({ href: `#filter-label-${one.id}`, label: one.name, glyph: null, color: one.color !== null && /^#[0-9a-fA-F]{6}$/.test(one.color) ? one.color : null, current: one.id === labelFilter })),
    ],
  } : null;
  const pickers: NotesToolbarPickers = {
    folder: folderPicker, editor: editorPicker, label: labelPicker, sort: sortPicker,
  };

  // ⚠️ A REF, NOT A DEPENDENCY — the row press handler below needs the
  // CURRENT rows to resolve an id to its own board (this file's own ⚠️ on
  // `onSelect`'s signature), and re-registering the capture listener on
  // every read would be needless churn; the `AllNotes` screen this replaced
  // used the same pattern for its own click router.
  const liveRows = useRef(data.rows);
  liveRows.current = data.rows;

  /** One reorder at a time, in drop order — the phone's `chain`: a second drop never overtakes the first. */
  const reorders = useRef<Promise<unknown>>(Promise.resolve());
  function reorder(path: string, body: Record<string, unknown>): void {
    reorders.current = reorders.current.catch(() => undefined).then(async () => { if (await send(path, body)) onChanged?.(); });
  }

  /**
   * A note dropped on a shelf — the web's `onNoteDropped`. Online it posts the
   * shelf's whole order (`/notes/reorder` refiles AND ranks, one gesture);
   * offline only a change of shelf can be kept, as a queued `note.update`.
   * A published shelf asks first, before anything moves.
   */
  function noteDropped({ noteId, folderId, noteIds }: { noteId: number; folderId: number | null; noteIds: number[] }): void {
    const note = liveRows.current.find(row => row.id === noteId);
    const folder = folderId === null ? null : folders.find(one => one.id === folderId);
    if (!note || !note.canEdit || (folderId !== null &&
      (!folder || folder.tenantId !== note.tenantId || folder.spaceId !== note.spaceId))) return;
    const moving = note.folderId !== folderId;
    const go = () => {
      if (online && transport) {
        // The zone's own order, this board's movable rows only — a span's unfiled bucket holds several boards.
        const ids = noteIds.filter(id => liveRows.current.some(row => row.id === id && row.id > 0 && !row.pinned
          && row.tenantId === note.tenantId && row.spaceId === note.spaceId));
        // A new shelf lands at once, locally; the reorder (folder_id too) is idempotent with it, and ranks the shelf.
        if (moving) void onCommand?.({ type: 'note.update', tenantId: note.tenantId, noteId, edits: { folderId } });
        reorder(`/api/v1/spaces/${note.spaceId}/notes/reorder`, { folder_id: folderId, note_ids: ids });
      } else if (moving) {
        void onCommand?.({ type: 'note.update', tenantId: note.tenantId, noteId, edits: { folderId } });
      } else flash(t('mobile_needs_connection'), 'danger');
    };
    if (moving && folder?.published) confirmThen({ title: words.shareFolderConfirm, onConfirm: go });
    else go();
  }

  /** A shelf dropped — the web's `onFolderDropped`, one post per board whose own order changed. */
  function folderDropped({ folderIds }: { folderIds: number[] }): void {
    for (const board of editableBoards) {
      const mine = folders.filter(one => one.tenantId === board.tenantId && one.spaceId === board.spaceId).map(one => one.id);
      const now = folderIds.filter(id => mine.includes(id));
      if (now.length === mine.length && now.some((id, at) => id !== mine[at])) {
        reorder(`/api/v1/spaces/${board.spaceId}/notes/folders/reorder`, { folder_ids: now });
      }
    }
  }
  const drops = useRef({ note: noteDropped, folder: folderDropped });
  drops.current = { note: noteDropped, folder: folderDropped };

  useEffect(() => {
    if (!dragOn || !root.current) return;
    void armNoteDrag(root.current, {
      onNoteDropped: drop => drops.current.note(drop),
      onFolderDropped: drop => drops.current.folder(drop),
      onNotePinned: noteId => {
        const note = liveRows.current.find(row => row.id === noteId);
        if (note?.canEdit && !note.pinned) void onCommand?.({ type: 'note.pin', tenantId: note.tenantId, noteId, pinned: true });
      },
    });
  }, [dragOn, onCommand]);

  // A fresh session, keyed below: a clean box and heading, and nothing of the last note's text (M1).
  // `#compose` reaches here from the list router and from the page bar's New note (outside `root`).
  const compose = () => { setComposing(true); onSelect(undefined); setRun(newRun()); setMinted(null); };

  // The web's two document listeners (`App/Notes.tsx`): an open Filter/Sort
  // panel shuts on a press outside the list header — Tier A cannot listen to
  // the document; capture, because a `Pressable` stops the press on its way
  // up — and `/` puts the caret in the search field unless the reader is typing.
  // The note pane's menus close the same way, outside their own toggles; and
  // Escape shuts both — WebKit leaves focus on `<body>` after a press, so a
  // panel's own Escape never hears it. `/` stands down under a dialog or when
  // the field is not on screen, and swallows only a key that focused.
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const at = event.target instanceof Element ? event.target : null;
      if (at?.closest('[data-testid="notes-toolbar"]') == null) setOpenPicker(null);
      if (at?.closest('[data-note-pane-menu]') == null) paneMenus.current?.();
    };
    const slash = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) { setOpenPicker(null); paneMenus.current?.(); return; }
      if (event.key !== '/' || event.defaultPrevented || !isPlain(event) || isTyping(event.target)) return;
      const field = root.current?.querySelector<HTMLElement>('[data-testid="notes-toolbar-search"]');
      // ponytail: `checkVisibility` is absent from jsdom and pre-17.4 WebKit; there the field counts as shown.
      if (!field || covered() || field.checkVisibility?.() === false) return;
      event.preventDefault();
      field.focus();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', slash);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', slash);
    };
  }, []);

  // ── the click/href router — one capture-phase listener, the per-board
  // screen's own pattern, now answering the toolbar's hrefs
  // too, none of which navigate anywhere real.
  useEffect(() => {
    const box = root.current;
    if (!box) return undefined;
    // A pick: its own window when Settings says so (and there is one to open), else this pane.
    const pick = (note: { tenantId: number; spaceId: number; id: number }) => {
      if (onOpenWindow && notesInWindow()) void toWindow.current(note);
      else onSelect(note);
    };
    // A double-click on a row: its own window. With the setting on, its clicks already opened it.
    const onDoubleClick = (event: MouseEvent) => {
      if (notesInWindow()) return;
      const id = (event.target instanceof Element ? event.target : null)?.closest('[data-note-row] a[href^="#note-"]')?.getAttribute('href')?.slice('#note-'.length);
      const row = liveRows.current.find(one => String(one.id) === id);
      if (!row || !onOpenWindow) return;
      event.preventDefault();
      void toWindow.current({ tenantId: row.tenantId, spaceId: row.spaceId, id: row.id });
    };
    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[data-note-menu-open]')) return;
      const anchorEl = target?.closest('a[href]');
      if (!anchorEl || !box.contains(anchorEl)) return;
      const href = anchorEl.getAttribute('href') ?? '';
      if (!href.startsWith('#')) {
        // "Linked from" — `/notes/N/open` or `/items/N/open`, opened here as any in-app link is (`rich/links.tsx`).
        // The row's OWN tenant and board: `follow()` would resolve it against the open note's workspace.
        if (anchorEl.closest('[data-testid="notes-pane-backlinks"]')) {
          event.preventDefault();
          const link = selectedRef.current?.backlinks.find(one => one.url === href);
          if (!link) return;
          if (link.kind === 'task') onOpenTask?.({ tenantId: link.tenantId, taskId: link.id });
          else { pick({ tenantId: link.tenantId, spaceId: link.spaceId, id: link.id }); setComposing(false); }
        }
        return;
      }
      event.preventDefault();
      if (href.startsWith('#note-')) {
        const id = Number(href.slice('#note-'.length));
        const row = liveRows.current.find(one => one.id === id);
        if (row) pick({ tenantId: row.tenantId, spaceId: row.spaceId, id: row.id });
        setComposing(false);
        return;
      }
      if (href === '#compose') { compose(); return; }
      if (href === '#pinned-only') { setPinnedOnly(was => !was); return; }
      if (href === '#shared-only') { setSharedOnly(was => !was); return; }
      if (href === '#filter-folder-any') { setFolderFilter(null); return; }
      if (href === '#filter-folder-unfiled') { setFolderFilter(was => (was === 'unfiled' ? null : 'unfiled')); return; }
      if (href.startsWith('#filter-folder-')) {
        const id = Number(href.slice('#filter-folder-'.length));
        setFolderFilter(was => (was === id ? null : id));
        return;
      }
      if (href === '#clear') { setQuery(''); setPinnedOnly(false); setSharedOnly(false); setFolderFilter(null); setLabelFilter(null); setEditorFilter(null); setSort('manual'); return; }
      if (href.startsWith('#sort-')) { setSort(href.slice('#sort-'.length) as Sort); setOpenPicker(null); return; }
      if (href.startsWith('#filter-label-')) { const id = href.slice('#filter-label-'.length); setLabelFilter(id === 'any' ? null : Number(id)); setOpenPicker(null); return; }
      if (href.startsWith('#filter-by-')) { const name = href.slice('#filter-by-'.length); setEditorFilter(name === '' ? null : decodeURIComponent(name)); setOpenPicker(null); return; }
      // A contents entry: its heading in the read view (`anchorPrefix`).
      const heading = document.getElementById(href.slice(1));
      if (heading && box.contains(heading)) { heading.scrollIntoView({ block: 'start' }); return; }
      // Editing, or watching a room: the ids exist only in the read view, so the Nth heading of the editor's own text is the entry's.
      const at = contentsRef.current.findIndex(one => `#${one.id}` === href);
      box.querySelectorAll('[contenteditable] :is(h1,h2,h3,h4,h5,h6)')[at]?.scrollIntoView({ block: 'start' });
    };
    box.addEventListener('click', onClick, true);
    box.addEventListener('auxclick', onClick, true);
    box.addEventListener('dblclick', onDoubleClick, true);
    return () => {
      box.removeEventListener('click', onClick, true);
      box.removeEventListener('auxclick', onClick, true);
      box.removeEventListener('dblclick', onDoubleClick, true);
    };
  }, [onSelect, onOpenWindow]);
  // The cursor follows a row by `location.assign(href)` — `#note-<id>` here —
  // so the hash is answered as a press on that row, then cleared.
  useEffect(() => {
    const clear = () => history.replaceState(null, '', window.location.pathname + window.location.search);
    // One left from a follow that landed after this screen went: not a press on anything now.
    if (window.location.hash.startsWith('#note-')) clear();
    const onHash = () => {
      const href = window.location.hash;
      if (!href.startsWith('#note-')) return;
      clear();
      root.current?.querySelector<HTMLElement>(`[data-note-row] a[href="${href}"]`)?.click();
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const menu = (id: number) => {
    const note = data.rows.find(one => one.id === id);
    if (!note || selecting) return;
    // ⚠️ THE ROW'S OWN `offers`, HONOURED — item 8 of the adversarial review.
    // A read-only board's row draws `offers: 'postit'` (`toRowShape()`'s own
    // rule) and gets Open alone; every other editable row — including the
    // anchor's, `offers: null`, "the full menu" (`NoteListRow.tsx`'s own
    // docblock) — gets Pin, Move to (its OWN board's shelves, item 7) and
    // Delete too.
    const canAct = note.canEdit;
    const shelves = canAct ? folders.filter(f => f.tenantId === note.tenantId && f.spaceId === note.spaceId)
      .map(f => ({ id: f.id, name: f.name, published: f.published })) : undefined;
    // This pane's own row: `RowMenus.tsx`'s gate refuses "Open as post-it"
    // for it outright unless `postItClose` says how to shut this pane first.
    const isEditingThis = pane.kind === 'edit' && selected !== null
      && selected.tenantId === note.tenantId && selected.id === note.id;
    // Labels: `web/noteMenu.ts`'s toggles, the note's own board's words — online only, a request.
    // A toggle still in flight is the truth: a second menu opened before its answer lands starts from it.
    let wornNow = labelsIntended.current.get(note.id) ?? note.labels.map(one => one.id);
    const noteLabels = canAct && online && transport && note.id > 0 ? {
      all: vocabulary.filter(one => one.tenant_id === note.tenantId && (one.space_id === null || one.space_id === note.spaceId)),
      // Live, not the set at open: the menu builds each toggle from it, so a second press sees the first.
      get worn() { return wornNow; },
      set: (ids: number[]) => {
        const before = wornNow;
        wornNow = ids;
        labelsIntended.current.set(note.id, ids);
        // One at a time: answers landing out of order would leave the older set written last.
        labelsQueue.current = labelsQueue.current.then(() => setLabels(note, ids)).then(ok => {
          if (labelsIntended.current.get(note.id) === ids) labelsIntended.current.delete(note.id);
          if (!ok && wornNow === ids) wornNow = before;
        }, () => undefined);
      },
    } : undefined;
    rowMenus?.note({ tenantId: note.tenantId, spaceId: note.spaceId, id: note.id, folderId: note.folderId, pinned: note.pinned },
      root.current?.querySelector(`[data-note-row="${id}"] [data-note-menu-open]`) ?? null,
      { deletes: canAct, pin: canAct, shelves, postit: true, labels: noteLabels, ...(isEditingThis ? { postItClose: closeForPostIt } : {}),
        ...(onOpenWindow ? { window: () => { void openInWindow({ tenantId: note.tenantId, spaceId: note.spaceId, id: note.id }); } } : {}),
        // "Open" with the setting on: the window, this pane letting go first.
        ...(onOpenWindow && notesInWindow() ? { open: () => { void openInWindow({ tenantId: note.tenantId, spaceId: note.spaceId, id: note.id }); } } : {}),
        ...(canAct && note.id > 0 ? { select: () => { setSelecting(true); setPicked(new Set([keyOf(note)])); } } : {}),
        ...(canAct && online && transport && note.id > 0 ? serverActs(note) : {}) });
  };

  /**
   * `web/noteMenu.ts`'s Duplicate / Move to space… / Convert to task — the server's own acts, so online
   * and writers only. Each is one idempotent POST (`send`), refused while an edit of the note is still queued.
   */
  function serverActs(note: { tenantId: number; id: number; journalDay?: string | null }): Pick<NoteOffers, 'duplicate' | 'toTask' | 'spaces'> {
    const here = selected !== null && selected.tenantId === note.tenantId && selected.id === note.id;
    const day = here ? selected?.journalDay : note.journalDay;
    const settled = async (): Promise<boolean> => {
      if (here && selected !== null) return !(await settleEdit(selected, true)).queued;
      return !(db && (await entries(db, note.tenantId)).some(entry => entry.args.note_id === note.id));
    };
    const act = async (verb: string, body: Record<string, unknown>, said: string, leaves: boolean): Promise<void> => {
      // A save that throws is a failed save, said — not an unhandled rejection behind `void`.
      const landed = await settled().catch(() => null);
      if (landed === null) { flash(t('save_failed'), 'danger'); return; }
      if (!landed) { flash(t('desktop_sync_syncing'), 'warning'); return; }
      if (!await send(`/api/v1/notes/${note.id}/${verb}`, body)) return;
      flash(said, 'success');
      // The note leaves the list (a task now, or in another space): the pane lets go of it.
      if (leaves && here) onSelect(undefined);
      onChanged?.();
    };
    return {
      duplicate: () => void act('duplicate', {}, t('note_duplicated'), false),
      toTask: () => void act('to-task', {}, t('note_converted_to_task'), true),
      // A day note stays in the journal: the server refuses its move.
      ...(day ? {} : { spaces: {
        load: async () => {
          try {
            const answer = await transport!({ method: 'GET', path: `/api/v1/notes/${note.id}/space-options`, headers: { Accept: 'application/json' } });
            const said = answer.body as { success?: boolean; error?: string; spaces?: { id: number; name: string }[] } | null;
            if (answer.status < 300 && said?.success === true && Array.isArray(said.spaces)) return said.spaces.map(one => ({ id: one.id, name: one.name }));
            flash(said?.error ?? t('save_failed'), 'danger');
          } catch { flash(t('save_failed'), 'danger'); }
          return null;
        },
        to: spaceId => void act('move', { space_id: spaceId }, t('note_moved'), true),
      } }),
    };
  }

  const toolbar = (
    <NotesToolbar
      pickers={pickers}
      search={{ action: '', value: query, hidden: [], placeholder: t('notes_search'), label: t('notes_search') }}
      pinnedOnly={{ on: pinnedOnly, href: '#pinned-only', label: t('note_pinned_only') }}
      sharedOnly={sharedKnown ? { on: sharedOnly, href: '#shared-only', label: t('note_shared_only') } : null}
      clearHref={query !== '' || pinnedOnly || sharedOnly || sort !== 'manual' || folderFilter !== null || labelFilter !== null || editorFilter !== null ? '#clear' : null}
      labels={{ folder: t('note_move_to'), editor: t('note_by'), label: t('note_label'), sort: t('note_sort'),
        filter: t('filter'), clearAll: t('notes_clear_all'), searchClear: t('search_clear'), removeFilter: t('notes_remove_filter') }}
      clearLabel={t('notes_clear')}
      closePanelLabel={t('close_panel')}
      icon={glyph}
      openPicker={openPicker}
      onTogglePicker={key => setOpenPicker(was => (was === key ? null : key))}
      onSearch={setQuery}
      testID="notes-toolbar"
    />
  );

  async function changeShare(action: '' | '/regenerate' | '/delete', body: Record<string, unknown> = {}): Promise<void> {
    if (!transport || !online || !selected || selected.id <= 0) return;
    try {
      const answer = await transport({ method: 'POST', path: `/api/v1/notes/${selected.id}/share${action}`,
        headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: crypto.randomUUID() }, body });
      if (answer.status >= 300 || typeof answer.body !== 'object' || answer.body === null) {
        flash(t('save_failed'), 'danger');
        return;
      }
      const result = answer.body as { share?: NotePaneShare | null };
      setPublication(was => was?.id === selected.id ? { ...was, share: result.share ?? null } : was);
      setShareRevision(was => was + 1);
    } catch { flash(t('save_failed'), 'danger'); }
  }

  /** One idempotent write over the API: its answer, or null once a refusal is said. */
  async function send(path: string, body: Record<string, unknown> = {}): Promise<Record<string, unknown> | null> {
    if (!transport || !online) return null;
    try {
      const answer = await transport({ method: 'POST', path, headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: crypto.randomUUID() }, body });
      const said = answer.body as { success?: boolean; error?: string } | null;
      if (answer.status < 300 && said?.success === true) return said;
      flash(said?.error ?? t('save_failed'), 'danger');
      return null;
    } catch { /* said below */ }
    flash(t('save_failed'), 'danger');
    return null;
  }

  /**
   * A note's whole label set — `POST /notes/{note}/labels`. The answer is what
   * was WRITTEN (a label off the note's board is dropped), so that set is
   * stored here at once, as the web repaints from it; the next pull sends the
   * same set whole.
   */
  async function setLabels(note: { tenantId: number; id: number }, ids: number[]): Promise<boolean> {
    const answer = await send(`/api/v1/notes/${note.id}/labels`, { label_ids: ids });
    if (!answer || !db || !Array.isArray(answer.labels)) return false;
    // One transaction: a reader never sees the note bare between the delete and the inserts.
    await db.tx(async () => {
      await db.run('delete from note_labels where tenant_id = ? and note_id = ?', [note.tenantId, note.id]);
      for (const one of answer.labels as { id: number }[]) {
        await db.run('insert or ignore into note_labels (tenant_id, note_id, label_id) values (?, ?, ?)', [note.tenantId, note.id, Number(one.id)]);
      }
    });
    onChanged?.();
    return true;
  }

  /** A shelf write — made, renamed, thrown away, published: sync, and read the shares again. */
  async function writeFolder(path: string, body: Record<string, unknown> = {}): Promise<void> {
    if (!await send(path, body)) return;
    onChanged?.();
    setShareRevision(was => was + 1);
  }

  // The web's `onShareFolder`/`onReshareFolder`/`onUnshareFolder` — the heading hands its own `shareForm` back.
  const folderWords = folderShares?.labels ?? null;
  const onShareFolder = (_folderId: number, form: NoteGroupShareForm, options: { title: string; showAuthors: boolean; followLinks: boolean; passphrase: string; clearPassphrase: boolean }) => {
    void writeFolder(form.action, {
      title: options.title, show_authors: options.showAuthors, follow_links: options.followLinks, clear_passphrase: options.clearPassphrase,
      // Absent means "leave the lock alone"; blank would mean nothing.
      ...(options.passphrase === '' ? {} : { passphrase: options.passphrase }),
    });
  };
  const onReshareFolder = (_folderId: number, form: NoteGroupShareForm) => {
    if (folderWords) confirmThen({ title: folderWords.regenerateConfirm, danger: true, icon: 'fa-rotate', onConfirm: () => { void writeFolder(form.regenerateUrl); } });
  };
  const onUnshareFolder = (_folderId: number, form: NoteGroupShareForm) => {
    if (folderWords) confirmThen({ title: folderWords.revokeConfirm, danger: true, icon: 'fa-link-slash', onConfirm: () => { void writeFolder(form.revokeUrl); } });
  };

  /** The web's `onImportFiles`: say the server's sentence, sync, open the first note made. */
  async function importFiles(files: File[], board: EditableBoard): Promise<void> {
    if (files.length === 0 || !importNotes) return;
    try {
      const answer = await importNotes(board.spaceId, files);
      const body = (answer.body ?? {}) as { success?: boolean; said?: unknown; error?: unknown; made?: Array<{ id?: unknown }> };
      if (answer.status >= 300 || body.success !== true) {
        flash(typeof body.error === 'string' && body.error !== '' ? body.error : t('save_failed'), 'danger');
        return;
      }
      if (typeof body.said === 'string' && body.said !== '') flash(body.said, 'success');
      onChanged?.();
      const first = Number(body.made?.[0]?.id);
      if (Number.isInteger(first) && first > 0) onMade?.({ kind: 'note', tenantId: board.tenantId, id: first });
    } catch (error) {
      // PiJu Dev says what went wrong; a release build keeps the one sentence.
      flash(import.meta.env.VITE_PIJU_DESKTOP_DEV === '1' ? `${t('save_failed')} (${error instanceof Error ? `${error.name}: ${error.message}` : String(error)})` : t('save_failed'), 'danger');
    }
  }

  // The web's rule: the board the screen stands on, else `/notes`'s own default — never the composer's last pick.
  const importBoard = anchor !== null ? editableBoards.find(board => boardKey(board) === boardKey(anchor)) : editableBoards[0];

  /**
   * Files dropped on the list: Import's own request into Import's own board.
   * Only the extensions Import's picker accepts are sent; offline it says so.
   */
  const dropRef = useRef({ online, drop: (_files: File[]) => {} });
  dropRef.current = { online, drop: files => {
    if (!online) { flash(t('mobile_needs_connection'), 'danger'); return; }
    const readable = files.filter(file => IMPORTABLE.test(file.name));
    if (readable.length === 0) { flash(t('desktop_note_import_nothing'), 'danger'); return; }
    if (importBoard) void importFiles(readable, importBoard);
  } };
  const [dropRing, setDropRing] = useState<DOMRect | null>(null);
  const canDropImport = !alone && importNotes !== undefined && importBoard !== undefined;
  useEffect(() => {
    const box = root.current;
    if (!canDropImport || box === null) return undefined;
    let depth = 0;
    // An open note's (or the composer's) own editor keeps its drop: never taken here.
    const onEditor = (event: DragEvent): boolean => event.target instanceof Element && event.target.closest('[data-notes-editor]') !== null;
    const onEnter = (event: DragEvent): void => { if (carriesFiles(event)) depth += 1; };
    const onLeave = (event: DragEvent): void => { if (carriesFiles(event) && (depth = Math.max(0, depth - 1)) === 0) setDropRing(null); };
    const onOver = (event: DragEvent): void => {
      if (!carriesFiles(event)) return;
      const here = !onEditor(event);
      if (here) { event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'; }
      const ring = here && dropRef.current.online ? box.getBoundingClientRect() : null;
      setDropRing(was => (ring === null ? null : was ?? ring));
    };
    const onDrop = (event: DragEvent): void => {
      if (!carriesFiles(event)) return;
      depth = 0;
      setDropRing(null);
      if (onEditor(event)) return;
      event.preventDefault();
      dropRef.current.drop(Array.from(event.dataTransfer?.files ?? []));
    };
    box.addEventListener('dragenter', onEnter);
    box.addEventListener('dragleave', onLeave);
    box.addEventListener('dragover', onOver);
    box.addEventListener('drop', onDrop);
    return () => {
      setDropRing(null);
      box.removeEventListener('dragenter', onEnter);
      box.removeEventListener('dragleave', onLeave);
      box.removeEventListener('dragover', onOver);
      box.removeEventListener('drop', onDrop);
    };
  }, [canDropImport]);

  // `NotesScreen::for()`'s `dragNotice`: a writer, rows to move, and no drag — say why.
  const dragNotice = onCommand && editableBoards.length > 0 && !canDrag && filteredRows.length > 0
    ? (sort === 'manual' ? words.filteredNoDrag : words.sortedNoDrag(t((SORT_OPTIONS.find(option => option.key === sort) ?? SORT_OPTIONS[0]).labelKey)))
    : null;

  const folderBoard = anchor && editableBoards.find(board => board.tenantId === anchor.tenantId && board.spaceId === anchor.spaceId)
    || (editableBoards.length === 1 ? editableBoards[0] : undefined);

  // D7: the API twin online, the stored body as a local `.md` otherwise; Rust runs the save dialog.
  // G3: the box's own text, saved first; and the API only with nothing of this note (an edit, a pin, a folder) still queued.
  // The box's own text saved first; `wait`: wake the push and wait (≤ 5 s) for this note's edit to land.
  const settleEdit = async (note: DesktopNote, wait: boolean): Promise<{ body: string; queued: boolean }> => {
    const box = pane.kind === 'edit' ? editBox.current : null;
    const body = box ? box.value() : storedBody;
    // In a room the box's text is the room's: nothing to save first (P5 review 2).
    const dirty = box !== null && body !== box.base() && !roomBound.current;
    if (dirty && await saveEdit(body, box.base())) box.saved(body);
    const pending = async () => db ? (await entries(db, note.tenantId)).some(entry => entry.args.note_id === note.id) : dirty;
    let queued = await pending();
    if (wait && queued) {
      onChanged?.();
      for (let waited = 0; queued && waited < 5000; waited += 250) {
        await new Promise(resolve => setTimeout(resolve, 250));
        queued = await pending();
      }
    }
    return { body, queued };
  };

  const download = saveNote && selected && (pane.kind === 'read' || pane.kind === 'edit') ? (format: 'md' | 'rtf' | 'docx' | 'odt') => () => void (async () => {
    const box = pane.kind === 'edit' ? editBox.current : null;
    // RTF, Word and OpenDocument only the server writes: wait for the edit to land, not a false `save_failed`.
    const { body, queued } = await settleEdit(selected, format !== 'md');
    if (format !== 'md' && queued) { flash(t('note_download_pending'), 'warning'); return; }
    const words = readContext(prose ?? null);
    await saveNote(selected.tenantId, { id: selected.id, title: box ? titleValue() : selected.title, body }, { name: words.mention, unknown: words.unknown }, online && !queued, format);
  })().catch(() => flash(t('save_failed'), 'danger')) : undefined;

  // History (D2): online reads; a restore lands this note's queued edit first, then pulls.
  const noteHistory = useNoteHistory<string>({
    list: async id => transport ? (await readOnline<{ versions: NoteHistoryVersion[] }>(transport, `notes/${id}/versions`)).versions : [],
    show: async (id, version) => {
      if (!transport) throw new Error('offline');
      return (await readOnline<{ body: string }>(transport, `notes/${id}/versions/${version}`)).body;
    },
    restore: async (id, version) => {
      if (!transport || !selected || selected.id !== id) return false;
      if ((await settleEdit(selected, true)).queued) { flash(t('desktop_sync_syncing'), 'warning'); return false; }
      try {
        await postOnline(transport, null, `notes/${id}/versions/${version}/restore`, {}, crypto.randomUUID());
      } catch (error) {
        flash(error instanceof Error && error.message ? error.message : t('save_failed'), 'danger');
        return false;
      }
      flash(t('note_version_restored'), 'success');
      onChanged?.();
      return true;
    },
  });
  /**
   * Presence and fresh text (D5 of the notes bigger-items plan): every 10 s
   * while a note is open and the window visible, say whether its box has
   * focus and ask whether it was saved since. Text the pane already holds is
   * adopted; other text is taken (the one row, never a sync) only into a
   * clean, unfocused box with nothing queued; otherwise the box keeps its
   * text and says so — a typed one's save forks.
   */
  const [presenceEditors, setEditors] = useState<string[]>([]);
  const [heldLine, setHeldLine] = useState<{ text: string; bad: boolean } | undefined>(undefined);
  const presenceId = online && transport && selected !== null && selected.id > 0 && (pane.kind === 'read' || pane.kind === 'edit') ? selected.id : null;
  const presenceNow = useRef({ selected, draft, writing: pane.kind === 'edit', takeFresh });
  presenceNow.current = { selected, draft, writing: pane.kind === 'edit', takeFresh };
  useEffect(() => {
    if (presenceId === null || !transport) return undefined;
    let gone = false;
    let last = 0;
    let seen: string | null = null;
    // The `updated_at` a held box was told about: asked from while it stays held, so the text is fetched once, when it can be taken.
    let heldAt: string | null = null;
    /** The pane as it stands — asked again after every wait. */
    const look = () => {
      const now = presenceNow.current;
      const bind = titleBind.current;
      const open = now.selected;
      const box = open === null ? null : document.getElementById(`desktop-${open.tenantId}-${open.id}-note-box`);
      const active = document.activeElement;
      const focused = active !== null && (active === bind?.input || (box?.contains(active) ?? false));
      const handle = now.writing ? editBox.current : null;
      const dirty = now.draft.body !== undefined || now.draft.title !== undefined || (handle !== null && handle.value() !== handle.base())
        || (bind !== null && bind.input.value !== bind.baseline);
      return { ...now, open, bind, focused, handle, dirty };
    };
    const ping = async () => {
      const before = look();
      const open = before.open;
      // A note window pauses while it is not the window in front, as main pauses while hidden.
      if (document.visibilityState !== 'visible' || (alone && !document.hasFocus()) || open === null || open.id !== presenceId) return;
      last = Date.now();
      const since = heldAt !== null && (before.focused || before.dirty) ? heldAt : later(seen, open.updatedAt);
      const answer = await notePresence(transport, open.id, before.focused, since);
      if (gone) return;
      setEditors(answer.editors.map(one => t('note_editing_now', { name: one.name })));
      if (typeof answer.body !== 'string') { if (heldAt === null) seen = later(seen, answer.updated_at); return; }
      const now = look();
      const title = answer.title ?? open.title;
      // Already what this pane holds — its own save, here or on another device: adopt it, reload nothing.
      const body = now.handle === null ? [now.open?.body ?? ''] : [now.handle.value(), now.handle.base()];
      if (body.includes(answer.body) && (title === now.open?.title || title === now.bind?.input.value)) {
        seen = later(seen, answer.updated_at);
        heldAt = null;
        setHeldLine(undefined);
        return;
      }
      // ⚠️ A BOUND BOX'S ROW IS WRITTEN BY THE ROOM'S STORES (`onStored`), never by this ping.
      if (roomBound.current) { seen = later(seen, answer.updated_at); return; }
      const took = !now.focused && !now.dirty && now.takeFresh !== undefined
        && await now.takeFresh({ tenantId: open.tenantId, id: open.id, title, body: answer.body, updatedAt: answer.updated_at, updatedBy: answer.updated_by });
      if (gone) return;
      if (!took) {
        heldAt = answer.updated_at;
        // Typed (or queued): the save forks into a copy. Only in the box: it simply updates on leaving.
        const forks = now.dirty || !now.focused;
        setHeldLine({
          text: !forks ? t('note_changed_idle')
            : answer.updated_by_name ? t('note_changed_elsewhere', { name: answer.updated_by_name }) : t('note_changed_elsewhere_anon'),
          bad: forks,
        });
        return;
      }
      seen = later(seen, answer.updated_at);
      heldAt = null;
      setHeldLine(undefined);
      // The heading is uncontrolled: written while nobody is in it, as the box is (`RichBox`'s catch-up).
      const bind = now.bind;
      if (bind !== null && bind.input !== document.activeElement && bind.input.value === bind.baseline) { bind.input.value = title; bind.baseline = title; }
    };
    // A failed ping is a missed beat, never an error the reader sees.
    const beat = () => void ping().catch(() => undefined);
    const timer = window.setInterval(beat, PRESENCE_EVERY);
    const onVisible = () => { if (document.visibilityState === 'visible') beat(); };
    // Starting to write says so at once, so the others' chip is never a beat late.
    const onFocus = () => { if (Date.now() - last > 3000) beat(); };
    const node = root.current;
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    node?.addEventListener('focusin', onFocus);
    return () => {
      gone = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      node?.removeEventListener('focusin', onFocus);
      setEditors([]);
      setHeldLine(undefined);
    };
    // The pane's note alone: what it holds is read through `presenceNow` at each beat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presenceId, transport, alone]);

  const historyOpen = online && selected !== null && noteHistory.noteId === selected.id && (pane.kind === 'read' || pane.kind === 'edit');

  /**
   * AI on the note (D6): online only. The note's workspace says which actions
   * draw; a queued edit lands before the server reads the body; every answer
   * is a proposal, and Insert / Replace are the ordinary `note.update` with the
   * answer's base, so a newer write forks and History is the undo.
   */
  const [aiOn, setAiOn] = useState<{ id: number; notes: boolean; tasks: boolean } | null>(null);
  useEffect(() => {
    if (!online || !transport || !selected || selected.id <= 0) return undefined;
    let active = true;
    const id = selected.id;
    void transport({ method: 'GET', path: `/api/v1/notes/${id}/ai`, headers: { Accept: 'application/json' } })
      .then(answer => {
        const body = answer.body as { notes?: unknown; tasks?: unknown } | null;
        if (active && answer.status === 200 && body !== null) setAiOn({ id, notes: body.notes === true, tasks: body.tasks === true });
      }).catch(() => undefined);
    return () => { active = false; };
  }, [online, transport, selected?.id]);
  const aiPort = useMemo<NoteAiPort>(() => ({
    ask: async (id, kind, mode) => {
      if (!transport) throw new Error(t('mobile_needs_connection'));
      try {
        const answer = await postOnline(transport, null, `notes/${id}/ai/${kind}`, kind === 'rewrite' ? { mode: mode ?? 'improve' } : {}, crypto.randomUUID());
        return { text: String(answer.text ?? ''), base: String(answer.base ?? '') };
      } catch (error) {
        const body = (error as { body?: { message?: unknown } }).body;
        throw new Error(typeof body?.message === 'string' && body.message !== '' ? body.message : t('save_failed'));
      }
    },
  }), [transport]);
  const noteAi = useNoteAi(aiPort);
  const aiAsk = (note: DesktopNote, run: (body: string) => void) => void settleEdit(note, true).then(({ body, queued }) => {
    if (queued) { flash(t('desktop_sync_syncing'), 'warning'); return; }
    run(body);
  });
  const aiSave = async (note: DesktopNote, text: string, base: string, at: 'top' | 'all'): Promise<boolean> => {
    if (roomBound.current && pane.kind === 'edit') {
      // ⚠️ IN A ROOM, ONE LOCAL TRANSACTION (§5.5, P5 review 8): it merges with the others' typing and ⌘Z takes it back.
      const detail: { markdown: string; at: 'top' | 'all'; done?: boolean } = { markdown: text, at };
      document.getElementById(`desktop-${note.tenantId}-${note.id}-note-box`)?.dispatchEvent(new CustomEvent('prose:write', { detail }));
      // A frozen or demoted box takes no write (collab P8 review N1): not done, said as a failed save.
      if (detail.done !== true) flash(t('desktop_change_save_failed'), 'danger');
      return detail.done === true;
    }
    if ((await settleEdit(note, true)).queued) { flash(t('desktop_sync_syncing'), 'warning'); return false; }
    const body = at === 'top' ? text + '\n\n' + base : text;
    const ok = await update({ tenantId: note.tenantId, id: note.id }, { body }, base);
    if (ok) onChanged?.();
    return ok;
  };
  const aiOpen = online && selected !== null && noteAi.state?.noteId === selected.id && (pane.kind === 'read' || pane.kind === 'edit');
  const aiMenu = online && transport && selected && selected.id > 0 && aiOn?.id === selected.id && (pane.kind === 'read' || pane.kind === 'edit')
    ? noteAiMenu(onMakeTasks ? aiOn : { ...aiOn, tasks: false }, selected.canEdit, t, {
      summarise: () => aiAsk(selected, () => noteAi.start(selected.id, 'summary')),
      rewrite: mode => aiAsk(selected, () => noteAi.start(selected.id, 'rewrite', mode)),
      makeTasks: () => aiAsk(selected, body => onMakeTasks?.({ text: body, spaceId: selected.spaceId, tenantId: selected.tenantId })),
    })
    : undefined;

  /**
   * Note templates (D3): the synced table, so "From template" works offline —
   * a pick is the ordinary `note.create` with its title and body, into the
   * board the screen stands on when that is the template's workspace, else
   * that workspace's first. Save, rename and delete are online.
   */
  const [templates, setTemplates] = useState<NoteTemplate[]>([]);
  const [workspaceNames, setWorkspaceNames] = useState<Map<number, string>>(new Map());
  useEffect(() => {
    let live = true;
    if (db) void noteTemplates(db).then(rows => { if (live) setTemplates(rows); }, () => undefined);
    if (db) void storedWorkspaces(db).then(rows => { if (live) setWorkspaceNames(new Map(rows.map(one => [one.tenantId, one.name]))); }, () => undefined);
    return () => { live = false; };
  }, [db, data]);
  const templateBoard = (tenantId: number): EditableBoard | undefined =>
    (anchor !== null && anchor.tenantId === tenantId ? editableBoards.find(board => boardKey(board) === boardKey(anchor)) : undefined)
    ?? editableBoards.find(board => board.tenantId === tenantId);
  const usable = templates.filter(one => templateBoard(one.tenantId) !== undefined);
  // Every template this device holds, not just the usable: managing one needs no board.
  const templateAt = (key: string) => templates.find(one => `${one.tenantId}:${one.id}` === key);
  const [managing, setManaging] = useState(false);
  const fromTemplate = (key: string) => void (async () => {
    const one = templateAt(key);
    const board = one && templateBoard(one.tenantId);
    if (!one || !board || !onCreateNoteQuiet) return;
    const { ok, id } = await onCreateNoteQuiet({ type: 'note.create', tenantId: board.tenantId, spaceId: board.spaceId, note: { title: one.title, body: one.body, folderId: null } });
    if (!ok || id === null) { flash(t('save_failed'), 'danger'); return; }
    setComposing(false);
    onSelect({ tenantId: board.tenantId, spaceId: board.spaceId, id });
    onChanged?.();
  })();
  const templateWrite = async (path: string, body: Record<string, unknown>): Promise<boolean> => {
    if (!online || !transport) { flash(t('mobile_needs_connection'), 'danger'); return false; }
    try {
      await postOnline(transport, null, path, body, crypto.randomUUID());
    } catch (error) {
      flash(error instanceof Error && error.message ? error.message : t('save_failed'), 'danger');
      return false;
    }
    onChanged?.();
    return true;
  };
  const renameTemplate = (key: string) => {
    const one = templateAt(key);
    if (!one) return;
    void askPrompt({ title: t('note_template_rename'), label: t('note_template_name'), value: one.name, confirm: t('rename'), maxlength: 120, icon: 'fa-pen' })
      .then(name => { if (typeof name === 'string' && name !== '') void templateWrite(`notes/templates/${one.id}/update`, { name }); });
  };
  const deleteTemplate = (key: string) => {
    const one = templateAt(key);
    if (!one) return;
    confirmThen({ title: t('note_template_confirm_delete'), confirm: t('delete'), icon: 'fa-trash', danger: true, onConfirm: () => { void templateWrite(`notes/templates/${one.id}/delete`, {}); } });
  };
  // "Save as template…": this note's queued edit lands first, so the server copies what is on screen.
  const saveAsTemplate = (note: DesktopNote) => void askPrompt({ title: t('note_save_as_template'), body: t('note_template_visible_hint'), label: t('note_template_name'), value: note.title, confirm: t('prompt_go'), maxlength: 120, icon: 'fa-copy' })
    .then(async name => {
      if (typeof name !== 'string' || name === '') return;
      if ((await settleEdit(note, true)).queued) { flash(t('desktop_sync_syncing'), 'warning'); return; }
      if (await templateWrite('notes/templates', { note_id: note.id, name })) flash(t('note_template_saved'), 'success');
    });

  /** The note pane's ⋯ twins of the row menu's three server acts: the same `serverActs`, the space picker opened under the ⋯. */
  const paneActs = (note: DesktopNote) => {
    const { duplicate, toTask, spaces } = serverActs(note);
    return {
      onDuplicate: duplicate,
      onToTask: toTask,
      ...(spaces ? { onMoveToSpace: () => rowMenus?.note({ tenantId: note.tenantId, spaceId: note.spaceId, id: note.id, folderId: note.folderId, pinned: note.pinned },
        document.querySelector('[data-testid="notes-pane-more-toggle"]'), { spaces, start: 'spaces' }) } : {}),
    };
  };

  const paneNode = (
    // `data-note-read` tells the cursor a note is open, so a row it lands on follows — the web's own wrapper.
    <div {...(pane.kind === 'read' || pane.kind === 'edit' ? { 'data-note-read': '' } : {})} {...(pane.kind !== 'pick' ? { 'data-notes-editor': '' } : {})}>
    {/* ⚠️ ABOVE THE PANE, NEVER INSTEAD OF IT: the RichBox stays mounted. */}
    {aiOpen && selected && noteAi.state && <NoteAiPanel
      title={noteAi.state.kind === 'summary' ? t('note_ai_summarise') : t('note_ai_rewrite')}
      state={noteAi.state}
      busy={noteAi.busy}
      working={t('note_ai_working')}
      actions={noteAi.state.kind === 'summary'
        ? [
          ...(selected.canEdit ? [{ label: t('note_ai_insert_top'), onPress: () => noteAi.act(({ answer }) => aiSave(selected, answer.text, answer.base, 'top')) }] : []),
          { label: t('note_ai_copy'), tone: 'ghost' as const, onPress: () => { void navigator.clipboard?.writeText(noteAi.state?.answer?.text ?? '').then(() => flash(t('note_ai_copied'), 'success'), () => undefined); } },
        ]
        : selected.canEdit ? [{ label: t('note_ai_replace'), onPress: () => noteAi.act(({ answer }) => aiSave(selected, answer.text, answer.base, 'all')) }] : []}
      closeLabel={t('close')}
      onClose={noteAi.close}
      testID="notes-ai"
    />}
    {historyOpen && selected && <NoteHistory
      versions={noteHistory.versions}
      selectedId={noteHistory.selected?.id ?? null}
      selected={noteHistory.selected?.shown == null ? null : readBody(noteHistory.selected.shown)}
      canRestore={selected.canEdit}
      busy={noteHistory.busy}
      labels={{ title: t('note_history'), empty: t('note_history_empty'), restore: t('note_version_restore'), close: t('close') }}
      onSelect={noteHistory.select}
      onRestore={noteHistory.restore}
      onClose={noteHistory.close}
      testID="notes-history"
    />}
    <NotePane
      closeMenus={paneMenus}
      key={pane.kind === 'compose' ? `compose-${run.n}` : 'note'}
      pane={pane}
      titleDefault={dayCompose?.day}
      compose={editableBoards.length > 1 && dayCompose === null ? {
        // ⚠️ `board.name` — THE BARE NAME — NOT `boardLabel`. The
        // grouped picker draws the workspace as a HEADING now, the
        // same "Workspace · Space" info `boardLabel` used to join into
        // one string; joining it again here would say it twice.
        boards: editableBoards.map(board => ({
          id: board.spaceId,
          name: board.name,
          url: '',
          workspace: board.workspace,
          tenantId: board.personal ? null : board.tenantId,
          personal: board.personal,
        })),
      } : null}
      selectedBoardId={composeBoard?.spaceId ?? null}
      labels={paneLabels}
      icon={glyph}
      onSelectBoard={id => { const board = editableBoards.find(one => one.spaceId === id); if (board) { setComposeBoardKey(boardKey(board)); setComposeFolderId(null); onDraftChange?.({ composeBoardKey: boardKey(board) }); } }}
      onPin={() => { void togglePin(); }}
      onDelete={() => setDeleting(true)}
      onShare={options => { void changeShare('', {
        title: options.title, show_authors: options.showAuthors, follow_links: options.followLinks,
        passphrase: options.passphrase, clear_passphrase: options.clearPassphrase,
      }); }}
      onCopy={address => { void navigator.clipboard.writeText(address)
        .then(() => flash(publication?.shareLabels.copied ?? '', 'success'))
        .catch(() => flash(t('save_failed'), 'danger')); }}
      onOpenShare={openWeb}
      onDownload={download?.('md')}
      // RTF, Word and OpenDocument only the server writes: online only, and refused (flashed) while an edit of the note is queued.
      onDownloadRtf={online ? download?.('rtf') : undefined}
      onDownloadDocx={online ? download?.('docx') : undefined}
      onDownloadOdt={online ? download?.('odt') : undefined}
      rtfLosesImages={() => embedsAttachmentImage(pane.kind === 'edit' && editBox.current ? editBox.current.value() : storedBody)}
      // Tauri routes `window.print()` to the webview's own print on macOS (`core:webview:allow-print`).
      onPrint={selected && (pane.kind === 'read' || pane.kind === 'edit') ? () => window.print() : undefined}
      onOpenWindow={onOpenWindow && selected && (pane.kind === 'read' || pane.kind === 'edit') ? () => { void openInWindow(selected); } : undefined}
      ai={aiMenu}
      onCopyLink={selected && selected.id > 0 && (pane.kind === 'read' || pane.kind === 'edit')
        ? () => { void navigator.clipboard?.writeText(`${DESKTOP_BASE_URL}/notes/${selected.id}/open`).then(() => flash(t('link_copied'), 'success')).catch(() => {}); }
        : undefined}
      onReport={online && transport && shared && selected && selected.id > 0 && (pane.kind === 'read' || pane.kind === 'edit')
        ? () => reportContent({ kind: 'note', id: selected.id }, body => send('/api/v1/content-reports', { ...body })) : undefined}
      onHistory={online && transport && selected && selected.id > 0 && (pane.kind === 'read' || pane.kind === 'edit') ? () => noteHistory.open(selected.id) : undefined}
      onSaveTemplate={online && transport && selected && selected.id > 0 && selected.canEdit && (pane.kind === 'read' || pane.kind === 'edit') ? () => saveAsTemplate(selected) : undefined}
      {...(online && transport && selected && selected.id > 0 && selected.canEdit && (pane.kind === 'read' || pane.kind === 'edit') ? paneActs(selected) : {})}
      onReshare={() => { if (!publication) return; confirmThen({
        title: publication.shareLabels.regenerateConfirm, confirm: publication.shareLabels.regenerate,
        onConfirm: () => { void changeShare('/regenerate'); },
      }); }}
      onUnshare={() => { if (!publication) return; confirmThen({
        title: publication.shareLabels.revokeConfirm, confirm: publication.shareLabels.revoke,
        onConfirm: () => { void changeShare('/delete'); },
      }); }}
      editor={editorNode}
      folderSelect={folderSelectNode}
      readBody={readBody}
      journal={journalHeader}
      editors={presenceEditors}
      stateLine={heldLine}
      testID="notes-pane"
    /></div>
  );
  // The page bar's New note split and ⋯ (`App/Notes.tsx`'s own `pageActions`).
  const pageActions = (
    <NotesPageActions
      newNoteHref={editableBoards.length > 0 ? '#compose' : null}
      labels={{ newNote: t('notes_new_note'), blankNote: t('notes_blank_note'), importFile: t('notes_import_file'), more: t('notes_more'), deleted: t('trash_deleted_notes'), select: mine.bulkSelect, manageTemplates: t('note_templates_manage') }}
      // Outside `root` (portalled into the app bar), so the list's router never sees this press.
      onVisit={href => { if (href === '#compose') compose(); }}
      templates={onCreateNoteQuiet && editableBoards.length > 0 ? close => (
        <NoteTemplates
          templates={usable.map(one => ({ key: `${one.tenantId}:${one.id}`, name: one.name, canManage: one.canManage }))}
          labels={{ open: t('note_from_template_menu'), empty: t('note_templates_empty'), rename: t('note_template_rename'), delete: t('note_template_delete'), manage: t('note_templates_manage') }}
          icon={glyph}
          onUse={key => { close(); fromTemplate(key); }}
          onRename={renameTemplate}
          onDelete={deleteTemplate}
          onManage={() => { close(); setManaging(true); }}
          testID="notes-templates"
        />
      ) : null}
      onImportFiles={online && importNotes && importBoard ? event => {
        const input = event.currentTarget;
        // Choosing the same file twice fires no `change` unless the value is cleared.
        void importFiles(Array.from(input.files ?? []), importBoard).finally(() => { input.value = ''; });
      } : null}
      importAccept=".md,.markdown,.txt,.docx"
      importHint={t('desktop_note_import_hint')}
      onOpenDeleted={onOpenBin}
      onSelect={onCommand && editableBoards.length > 0 ? () => setSelecting(true) : undefined}
      onManageTemplates={templates.length > 0 ? () => setManaging(true) : undefined}
    />
  );
  const failures = <>
    {managing && <NoteTemplatesDialog
      // Workspace first, then name (the store's order is by name alone), so a heading never repeats.
      rows={templates.map(one => ({ key: `${one.tenantId}:${one.id}`, workspace: workspaceNames.get(one.tenantId) ?? null, name: one.name, title: one.title, body: one.body, canManage: one.canManage }))
        .sort((a, b) => (a.workspace ?? '').localeCompare(b.workspace ?? '') || a.name.localeCompare(b.name))}
      labels={{ title: t('note_templates_title'), empty: t('note_templates_empty'), edit: t('note_template_edit'), rename: t('note_template_rename'), delete: t('note_template_delete'), name: t('note_template_name'), titleField: t('note_template_title_label'), body: t('note_template_body_label'), save: t('prompt_go'), cancel: t('confirm_cancel'), close: t('close') }}
      canWrite={online && Boolean(transport)}
      editor={prose ? (row, onChange) => (
        <RichBox id={`desktop-template-${row.key.replace(':', '-')}`} kind="note" stored={row.body} prose={prose} onDraft={text => onChange(text ?? row.body)} />
      ) : null}
      onSave={(row, fields) => templateWrite(`notes/templates/${row.key.split(':')[1]}/update`, { ...fields }).then(ok => { if (ok) flash(t('note_template_updated'), 'success'); return ok; })}
      onRename={renameTemplate}
      onDelete={deleteTemplate}
      onClose={() => setManaging(false)}
      openerId="notes-more-toggle"
    />}
    {saveFailed && <p role="alert">{labels.noteFailed}</p>}
    {pinFailed && <p role="alert">{labels.noteFailed}</p>}
    {deleting && selected !== null && <DeleteConfirmHost labels={labels} busy={Boolean(busy)}
      title={labels.deleteNote} titleId="desktop-delete-note-title"
      onConfirm={() => { void confirmDelete(); }} onCancel={() => setDeleting(false)} />}
  </>;
  if (alone) return <div ref={root} className="tasks-shell tasks-shell--page">{paneNode}{failures}</div>;

  return (
    <div ref={root} className="tasks-shell tasks-shell--page">
      {/* ⚠️ `{kind:'notes', title}` — item 11 of the adversarial review.
          `NotesScreen::for()`'s own mast is genuinely this minimal for a
          span with no board identity (its own docblock: "no identity chips,
          no access popover, no chevron back to a board, no view switcher");
          `MastHeading`/`MastChips` are built for a BOARD's face (`SpaceFace`,
          settings, audience) and would draw nothing true here, so this reads
          `AppBarPage`'s own `title`/`chips` slots directly, the same minimal
          shape `Home.tsx`'s unlensed masthead and `Mine.tsx`'s own `!spaceMast`
          branch already use for a page with no board underneath it. */}
      {!embedded && <AppBarPage title={t('notes_index_title')} heading={null} chips={<span>{choice(t('notes_count'), data.count)}</span>} actions={pageActions} />}
      {/* A board's Notes tab has no page bar: its view tabs and the same actions share one row. */}
      {embedded && <div className="tasks-toolbar" data-print="hide"><SpaceViewTabs current="notes" calendarMode={calendarMode} onView={(view, mode) => onSwitchView?.(view, mode)} /><span className="tasks-toolbar-break" aria-hidden="true" />{pageActions}</div>}
      {/* The web container's own slot for it, above both columns (`App/Notes.tsx`). */}
      {dragNotice !== null && <p className="tasks-notes-nodrag" data-testid="notes-nodrag" style={{ marginTop: '.8rem' }}>{dragNotice}</p>}
      {dropRing !== null && <>
        <p className="tasks-notes-nodrag" data-testid="notes-drop-hint" style={{ marginTop: '.8rem' }}><i className="fas fa-file-arrow-up" aria-hidden="true" />{t('desktop_note_drop_hint')}</p>
        {createPortal(<div className="piju-task-drop-ring" data-testid="notes-drop-ring" aria-hidden="true"
          style={{ top: dropRing.top, left: dropRing.left, width: dropRing.width, height: dropRing.height }} />, document.body)}
      </>}
      <div className="tasks-pane tasks-pane--stack"><NotesView
        list={list}
        query={query}
        drag={{ on: dragOn, notice: dragNotice }}
        folderForm={online && folderBoard ? { action: `/api/v1/spaces/${folderBoard.spaceId}/notes/folders`, placeholder: t('desktop_folder_new'), submitLabel: t('desktop_folder_add') } : null}
        toolbar={toolbar}
        pane={paneNode}
        paneOpen={pane.kind !== 'pick'}
        listToggleLabels={{ hide: t('notes_hide_list'), show: t('notes_show_list') }}
        /* New note, Import and From template live in the page bar (`NotesPageActions`). */
        newNoteHref={null}
        menuLabel={onCommand && rowMenus ? t('note_menu') : null}
        pinnedTitle={labels.pinned}
        icon={glyph}
        onRowMenu={menu}
        select={rowSelect}
        onCreateFolder={(name, action) => { void writeFolder(action, { name }); }}
        onRenameFolder={(_folderId, name, action) => { void writeFolder(action, { name }); }}
        /* D4: nested folders — online writes, like every folder write here. */
        folderTree={online ? folders.map(f => ({ id: f.id, parentId: f.parentId, spaceId: f.spaceId, name: f.name, depth: f.depth, shared: f.published })) : undefined}
        folderActionsLabel={t('note_folder_actions')}
        treeLabels={online ? { newSub: t('folder_new_sub'), moveTo: t('folder_move_to'), topLevel: words.folderTopLevel, nameLabel: t('folder_new_sub') } : null}
        onCreateSubfolder={(parentId, name, action) => { void writeFolder(action, { name, parent_id: parentId }); }}
        onMoveFolder={(_folderId, parentId, action, intoShared) => {
          const go = () => { void writeFolder(action, { parent_id: parentId }); };
          // A published folder publishes its subtree: moving one under it asks first, as filing a note does.
          if (intoShared) confirmThen({ title: words.folderMoveConfirm, onConfirm: go }); else go();
        }}
        onDeleteFolder={(_folderId, form) => { confirmThen({ title: form.confirm, costs: Array.isArray(form.costs) ? form.costs : [form.costs], danger: true, onConfirm: () => { void writeFolder(form.action); } }); }}
        onToggleFold={key => setFolded(was => ({ ...was, [key]: !was[key] }))}
        shareLabels={online ? folderWords : null}
        onShareFolder={onShareFolder}
        onReshareFolder={onReshareFolder}
        onUnshareFolder={onUnshareFolder}
        onCopyShare={address => { void navigator.clipboard?.writeText(address).catch(() => undefined); }}
        shareCloseLabel={t('close_panel')}
        hostShareDialog={hostShareDialog}
        testID="notes-surface"
      /></div>
      {/* Pinned to the window's foot, as `Mine.tsx` pins its own. */}
      {selecting && <div style={{ position: 'fixed', left: barBox?.left ?? 0, width: barBox?.width ?? '100%', bottom: 0, zIndex: 20000, display: 'flex', justifyContent: 'center', pointerEvents: 'none' }}>
        <div style={{ pointerEvents: 'auto' }}><MineBulkBar
          count={pickedRows.length}
          busy={Boolean(busy) || bulkBusy}
          labels={bar}
          canSelectAll={reachable.length > 0}
          onToggleSelectAll={() => setPicked(allPicked ? new Set() : new Set(reachable))}
          acts={[
            { key: 'pin', label: allPinned ? t('note_unpin') : t('note_pin'), glyph: 'fas fa-thumbtack', onPress: bulkPin },
            { key: 'move', label: t('note_move_to'), glyph: 'fas fa-folder-open', disabled: !bulkMovable || !rowMenus, onPress: bulkMove },
            { key: 'delete', label: bar.deleteLabel, glyph: 'fas fa-trash', danger: true, onPress: bulkDelete },
          ]}
          onClear={exitSelecting}
          icon={glyph}
          testID="notes-bulk-bar"
        /></div>
      </div>}
      {failures}
    </div>
  );
}
