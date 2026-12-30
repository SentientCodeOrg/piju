/**
 * The right-hand column of `/…?view=notes` — one note, in one of four
 * kinds. `resources/js/web/screens/App/Notes.tsx` (7d) is the container;
 * this file draws whichever kind `pane.kind` names and fires callbacks. See
 * `<SCRATCH>/notes-props-contract.md` §3.4 for the wire shape both sides
 * build against, and `<SCRATCH>/fix7-props.md` for this round's settled
 * additions (`folderName`/`fromTask`/`workspace`, `stateLine` as
 * `{text, bad}`, `editor.markdown`, `editor.filing`, `compose.locked`) —
 * fix7-props.md wins wherever it disagrees with the contract.
 *
 * ⚠️ TIER A. `@piju/ui` and `resources/js/ui/system/`'s shared vocabulary
 * only — no DOM, no transport, no `__()`. Every sentence, date and href this
 * file draws already arrived finished.
 *
 * ⚠️ THE TITLE FIELD IS UNCONTROLLED, WITH NO CHANGE CALLBACK — contract §8's
 * "port the SET, not the idea" for `notes.js`'s ten `live-save` listeners,
 * which are bound BY ATTRIBUTE (`notes.js:1090-1101`) to whatever the pane
 * draws. The container finds this field with `document.querySelector('[data-
 * note-title]')` inside the same `useEffect` that wires `liveSave.ts`, reads
 * `.value` on every keystroke itself, and writes `.value` back when a save
 * settles a title the reader had cleared — which is exactly why this field
 * cannot be a controlled `onChangeText`/React-state round trip: a controlled
 * input re-renders from its own prop on every keystroke and would fight that
 * write-back. `dataSet={{ noteTitle: '' }}` plus a plain `defaultValue` is
 * the whole of what this file owes it — directly on the `TextInput` now:
 * `TextInputProps` carries `dataSet` (added for this page; `@piju/ui` is 65
 * tests green), so the `[data-note-title-field]` wrapper `View` this file
 * used to need is gone. `named()` in `note-postit.js` searches inside
 * `[data-note-row="{id}"]`, so this field must never sit inside one — it
 * never has, since the pane is not a row.
 *
 * ⚠️ THE EDITOR IS A HOLE, NOT JSX — and Tier A cannot even dig it. §3.4/§8
 * say the pane hosts the `[data-rich-*]` chrome — seven absolutely-positioned
 * popovers around a `contenteditable`, built by `web/rich/chrome.ts` — then
 * wires `window.TasksRichEditor` on it in a `useEffect`. `@piju/ui`'s `View` has a
 * closed prop allowlist with no `dangerouslySetInnerHTML` route at all (a
 * prop it does not destructure type-checks and is silently dropped — the
 * rule this whole port is built around), and a raw `<div>` in a Tier A file
 * would not be portable either. So this file does not render the editor
 * itself: `editor` is a plain `ReactNode` slot the CONTAINER (Tier B)
 * builds and hands down — the same shape `FilesView.tsx`'s own `thumb` render-
 * prop and `Mast.tsx`'s `MastHost` children function solve "a DOM element
 * only Tier B can draw, at a slot only Tier A knows the position of" with.
 * Drawn wherever the box belongs for the current kind, never inspected.
 * `readBody(html)` is the same escape hatch for the note's OWN rendered
 * Markdown (`toHtml()`'s output, drawn by the container from the note's body) when
 * the pane is read-only — kept as a render-prop rather than a plain node
 * because, unlike the editor chrome, this file is the one place that knows
 * WHICH note's html is current.
 *
 * ⚠️ THE FILING ROW'S `<select>` IS THE SAME KIND OF HOLE, FOR THE SAME
 * REASON — this round's biggest fix. `.tasks-note-filing` (a folder
 * `<select data-note-folder>` plus a free-text `<input data-note-folder-new>`)
 * is drawn in BOTH the compose and edit states, on EVERY board, and without
 * it a note cannot be refiled from the pane and a shelf cannot be made from
 * the composer. The free-text half is an ordinary `TextInput` — `dataSet`
 * reaches it directly, same as the title — but there is no `<select>` in
 * `@piju/ui` and `TierAStaysPortableTest` refuses the raw tag outright
 * (`resources/js/ui/…` may draw `View`/`Text`/`Pressable`/`TextInput`/
 * `ScrollView`/`Switch`/`Image` and nothing else with a DOM shape). So
 * `folderSelect` is a `ReactNode` slot exactly like `editor`: the CONTAINER
 * builds the real `<select data-note-folder>` from `pane.editor.filing.
 * folders`/`.value`, and this file only places it, wrapped in the same
 * `styles.filingRow` that carries the folder glyph and the free-text field.
 * ⚠️ NOT IN `fix7-props.md`, REPORTED — the settled vocabulary names
 * `folderSelect` nowhere; it is this file's own addition, grounded in the
 * same reasoning §3.4 already gives `editor`.
 *
 * ⚠️ THE HIDDEN MARKDOWN BOX (`pane.editor.markdown`) IS A `TextInput`, NOT A
 * RAW `<textarea>` — `notes.blade.php:1189`'s `<textarea id="tasks-note-body"
 * hidden>` is `web/rich/editor.ts`'s save target, seeded with the note's own
 * Markdown and kept in sync on every keystroke; `TextInput`'s own `multiline`
 * flag already renders a `<textarea>` on the web (react-native-web's choice,
 * not this file's), so `id={pane.editor.valueId}` plus `multiline` plus
 * `display: 'none'` (the same escape `NoteGroup.tsx`'s folded body already
 * uses — `@piju/ui`'s style list admits it) is the whole of what this needs,
 * with none of the raw-tag problem the folder `<select>` has. Rendered
 * whenever `pane.editor !== null`, compose included — Blade's own composer
 * seeds it empty, not absent.
 *
 * ⚠️ THE "BACK TO LIST" LINK IS NOT DRAWN HERE. `notes.blade.php:811` shows
 * `.tasks-notes-back` in every kind, at `$notesQuery([])` — a value nothing
 * in §3 carries a field for. A real `<a>` with full modifier-click support
 * is buildable in Tier A too (`Pressable href=…`, no `onPress`, the same
 * §4.1 shape everything else on this page's real links uses) — but 7d's own
 * container already draws this link itself, outside this component, reading
 * `web/nav.ts`'s `navigates()` guard directly (the same treatment `Files.
 * tsx` gives its own toolbar anchors). Drawing it a second time here would
 * put two "back to list" links on the page. Reported, not duplicated.
 *
 * ⚠️ `data-note-live` IS DIFFERENT FROM THE REST OF THIS FILE'S DATA, AND IT
 * STAYS. Every other "vanilla module reads a DOM attribute" case in this
 * page (the state line, the title) is either contained inside this one
 * component's own subtree or read by the SAME container that renders it —
 * but `note-postit.js` and `web/noteMenu.ts` (§15 item 2) ask, from a DIFFERENT
 * part of the page (a post-it card, or another pane entirely), "is note 41
 * already open for editing somewhere?" via `document.querySelector('[data-
 * note-live="41"]') !== null`. That crosses this component's own boundary,
 * so it has to be a real attribute — `dataSet` is `@piju/ui`'s one
 * sanctioned door for exactly this ("the one way a Tier A component may
 * wear a `data-*` hook… for reaching a module that already exists",
 * `packages/ui/primitives.tsx`). The live-save STATE LINE has no such
 * cross-component reader in the React port — nothing else on the page
 * queries for it — so it stays plain React state (`stateLine`), which the
 * container updates from `web/liveSave.ts`'s own `onSaved`/`onError` callbacks.
 *
 * ⚠️ `stateLine` CARRIES A TONE NOW — `{ text, bad }`, not a bare string.
 * `notes.js:659` toggled `is-bad` on a failed save (`app.css:15924`:
 * `color: var(--brick-ink); font-style: normal;` against the resting
 * `color: var(--faint); font-style: italic;`); a bare string could not say
 * which, so a failed save used to read exactly like a successful one.
 *
 * ⚠️ `pane.compose.locked` STANDS THE COMPOSER'S BOARD PICKER DOWN, ONCE THE
 * NOTE EXISTS. `notes.js:934` disabled `[data-note-workspace]` the moment the
 * first save answered, because every save after the create goes to
 * `update()`, which ignores the field — moving a note between boards was
 * never a real feature, only a control that kept accepting presses it threw
 * away. This is a DIFFERENT `compose` from the top-level `compose` prop
 * (§3.6, the span's own board list): `pane.compose` is new this round and
 * carries only the lock.
 *
 * ⚠️ THE MOVE LINE NOW CARRIES THREE MORE FACTS. `pane.note.folderName`
 * (only when `!editing` — the editor gets the filing row instead, and
 * stating the shelf twice invites the two to disagree the moment one of
 * them changes), `pane.note.fromTask` and `pane.note.workspace` are drawn
 * with `notes.blade.php:1058-1078`'s own glyphs (folder / arrow-turn-up /
 * building), each behind its own `·` separator, in that order.
 *
 * ⚠️ THE REFUSAL BANNER IS NOT THIS FILE'S TO DRAW. `$errors->first()`
 * prints ABOVE the two-column layout, outside `.tasks-notes`
 * (`notes.blade.php:657-659`) — a validation failure can refuse `body`
 * while the reader is mid-type in the title, so it cannot live inside
 * the pane, which sits INSIDE that layout. This file draws no such
 * banner; it is a container-level (7d) concern, and 7d's own source
 * confirms it draws one from the top-level `refusal` prop.
 *
 * ⚠️ `editedBy` HERE IS A FULL SENTENCE, NOT THE ROW'S BARE NAME — contract
 * §2's own correction. `note-row.blade.php:92` prints a bare `full_name ?:
 * username`; only the PANE says `__('app.note_edited_by', […])`
 * (`notes.blade.php:1042`). `pane.note.editedBy` arrives already composed
 * ("Last edited by Marco") and is printed as-is — composing it again here
 * would double the sentence.
 *
 * ⚠️ `labels.delete`, NOT `labels.deleteLabel` — the wire's own name
 * (`NotesScreen.php`'s `labels()`, `app.note_delete`). This file used to
 * invent its own `deleteLabel` field and the container had to map one onto
 * the other at the call site; renamed here so it does not have to.
 *
 * ⚠️ F13 (review round 2) — `labels.workspaceHint`/`labels.workspaceLabel`,
 * NEW. `NotesScreen.php:1168-1169` already computes both
 * (`__('app.note_workspace_hint')`/`__('app.workspace')`) into the top-level
 * `NotesLabels` bag, and they reached nothing: the board picker below drew
 * bare chips where `notes.blade.php:846-859` puts a
 * `<label>{{ __('app.workspace') }}</label>` ABOVE the `<select>` and a
 * `<span class="tasks-note-where-hint">{{ __('app.note_workspace_hint') }}
 * </span>` (*"It moves the create, not the note"*) below it. NEEDED FROM THE
 * CONTAINER: `Notes.tsx` builds this file's `labels` prop from only four of
 * the top-level bag's keys (`readOnly`/`titleLabel`/`titlePlaceholder`/
 * `delete`) — it needs to forward `workspaceHint`/`workspaceLabel` too. See
 * this round's report.
 *
 * ⚠️ F8 (review round 2) — THE COMPOSER NOW DRAWS ITS OWN BIN, gated on
 * `pane.compose.locked`. `notes.blade.php:1213-1222` drew
 * `.tasks-note-actions[data-note-compose-live]` with a `<form action="" hidden>`
 * that `notes.js:929-932` filled and unhid the moment the first save
 * answered — a note cannot be deleted before it exists. `pane.compose.locked`
 * (§ this file's own docblock on `NotePaneComposeLock`) is already the exact
 * signal for "the note now exists": `Notes.tsx:1281` ORs it with
 * `createdHere`, set from inside `becomeNote()`, the handler that runs the
 * instant the first save's answer carries a `note_id`. So the bin is drawn
 * only once `locked` is true, wired to the SAME `props.onDelete` the read/edit
 * kinds use, with `dataSet={{ noteComposeDelete: '' }}` standing in for
 * Blade's `data-note-compose-delete`. NEEDED FROM THE CONTAINER:
 * `onDeleteNote` (`Notes.tsx:1111`) reads `pane.note.deleteForm.action`/
 * `.confirm`, and `pane.note` stays `null` all through compose —
 * `becomeNote()` re-asks `['list','countChip','totalChip']` only, never
 * `pane` (this file's own docblock, and F8's own finding). `onDelete` as
 * wired today is therefore a no-op the instant `locked` makes this button
 * appear. `pane.editor.deleteUrlTemplate` is shipped and read by nobody
 * (F8's own words) — it is the `noteUrlTemplate`-shaped answer:
 * `pathFor(editor.deleteUrlTemplate, noteId.current)`, the same `pathFor`
 * `becomeNote()` already calls. R1 needs a delete path that works off
 * `noteId.current` when `pane.note` is null, not only off `pane.note`.
 */

import React from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from '@piju/ui';

import { FieldInput } from '@piju/ui/components/FieldInput';
import { useTokens } from '@piju/ui/tokens';
import { LabelChip, type LabelChipShape } from '@piju/ui/components/app/LabelChip';
import { NoteBoardPicker } from '@piju/ui/components/app/notes/NoteBoardPicker';
import type { Board } from '@piju/ui/components/app/quickAdd/quickAddSpec';
import { JournalHeader, type JournalHeaderProps } from '@piju/ui/components/app/JournalHeader';
import type { RichEditorLabels, RichEditorSpec } from './richEditorSpec';

export type NotePaneKind = 'read' | 'edit' | 'compose' | 'pick';

export interface NotePaneNote {
  id: number;
  title: string;
  /** `toHtml()`'s rendered output (`@piju/core/prose/html`) — a `readBody` call, never printed as text. */
  html: string;
  /** `inReaderZone($selectedNote->updated_at, 'd/m/Y H:i')` — already formatted. */
  when: string;
  /** `updated_at` as ISO 8601 — what the presence ping (D5) says this pane holds. Absent on desktop. */
  updatedAt?: string | null;
  /** The FULL sentence (`__('app.note_edited_by', …)`), or `null`. See this file's own docblock. */
  editedBy: string | null;
  pinned: boolean;
  canWrite: boolean;
  labels: LabelChipShape[];
  /** The shelf's name, drawn only when `!editing` — see this file's own docblock. */
  folderName: string | null;
  /** What points AT this note — see `NoteLinkIndex::backlinksFor()`. Empty draws nothing. */
  backlinks: { kind: string; title: string; url: string }[];
  /** The heading over them (`app.note_linked_from`). */
  backlinksLabel: string;
  /** This note's own headings, with the ids the renderer gave them. Fewer than two is empty. */
  contents: { level: number; id: string; text: string }[];
  /** The heading over them (`app.note_contents`). */
  contentsLabel: string;
  /**
   * ⚠️ WHETHER THE SHARE CONTROL IS DRAWN AT ALL — the board OWNER, never an
   * editor. Publishing is not arranging (see `NotePublication`), and a control
   * that 403s is worse than no control: it teaches somebody they may do a
   * thing and then refuses them.
   */
  canShare: boolean;
  /** What this note's publication is, or null when it has none. */
  share: NotePaneShare | null;
  /** Every word the panel says. Null wherever `canShare` is false. */
  shareLabels: NotePaneShareLabels | null;
  /** `__('app.note_from_task')`, already composed, or `null`. */
  fromTask: string | null;
  /** The owning workspace's name under a span, or `null` off it. */
  workspace: string | null;
  deleteForm: { action: string; confirm: string };
  /** `label` is already "Pin"/"Unpin", resolved server-side from `pinned`. */
  pinForm: { action: string; label: string };
  /** D6: the note's workspace's AI switches and its board (Make tasks' seed). The pane itself draws `ai` from the host's prop. */
  ai?: { notes: boolean; tasks: boolean; spaceId?: number };
}

/** `NoteShareController::payload()` — what one publication is, minus its token. */
export interface NotePaneShare {
  /** The address a publisher copies. Assembled server-side against the APPLICATION host. */
  url: string;
  title: string | null;
  showAuthors: boolean;
  followLinks: boolean;
  locked: boolean;
  lastViewedAt: string | null;
  /** "Last opened …", already said and already in the reader's zone. Null when nobody has. */
  lastSeenSaid: string | null;
}

/** The share panel's vocabulary, handed in whole — this file holds no sentences. */
export interface NotePaneShareLabels {
  title: string;
  hint: string;
  security: string;
  share: string;
  save: string;
  address: string;
  open: string;
  copy: string;
  copied: string;
  pageTitle: string;
  showAuthors: string;
  showAuthorsHint: string;
  followLinks: string;
  followLinksHint: string;
  passphrase: string;
  passphrasePlaceholder: string;
  passphraseClear: string;
  lockedOn: string;
  lockedOff: string;
  regenerate: string;
  regenerateConfirm: string;
  revoke: string;
  revokeConfirm: string;
  neverSeen: string;
}

/** `pane.editor.filing` — the folder `<select>` plus the free-text box. See this file's own docblock. */
export interface NotePaneFiling {
  folders: { id: number; name: string; shared?: boolean; depth?: number }[];
  value: number | null;
  /** The free-text field's own accessible name (`app.note_folder_or_new`). */
  newLabel: string;
  /** The `<select>`'s own accessible name (`app.note_folder`), for the CONTAINER's own control. */
  selectLabel: string;
  /** Shared by the free-text field's placeholder and its `aria-label` in Blade. */
  placeholder: string;
  /** The word beside a published folder, and the question asked before a note lands in one. */
  sharedNote: string;
  sharedConfirm: string;
}

export interface NoteEditor {
  /**
   * The editor CHROME's own arguments — see this file's own docblock. Never
   * the note's body.
   *
   * ⚠️ THIS FILE NEVER READS IT. The editor is a hole the CONTAINER fills
   * (`props.editor`, a plain `ReactNode`); the pane carries these props
   * through so that the container it hands them back to is reading one
   * object rather than two. The nodes themselves are Tier B's — see
   * `richEditorSpec.ts` for why the SHAPE is portable and the chrome is not.
   */
  chrome: RichEditorSpec;
  /** The forty words the chrome is drawn with, already translated by the server. */
  labels: RichEditorLabels;
  /** The note's own body, seeded into the box the container's `editor` node mounts. */
  seededHtml: string;
  /** The same body as Markdown, for the hidden save target. See this file's own docblock. */
  markdown: string;
  boxId: string;
  valueId: string;
  saveUrl: string | null;
  createUrl: string | null;
  peopleUrl: string;
  linksUrl: string;
  noteUrlTemplate: string;
  deleteUrlTemplate: string;
  /** `null` on a board with no filing row to draw — should not happen in practice; every board has one. */
  filing: NotePaneFiling | null;
}

export interface NotePaneCompose {
  boards: {
    id: number;
    name: string;
    url: string;
    /** The heading a grouped picker draws this board under, or `null` for the ungrouped top group. */
    workspace: string | null;
    /** `groupBoards`' own grouping key — `null` groups with every other `workspace: null` row. */
    tenantId: number | null;
    /** The reader's own personal board — drawn first, under no heading. */
    personal: boolean;
  }[];
}

/** `pane.compose` — NOT the top-level `compose` prop above. See this file's own docblock. */
export interface NotePaneComposeLock {
  locked: boolean;
  /** Set when this composer is for a day's note (daily-note plan D1): the host sends it on the create, and no board or shelf is offered. */
  journal?: { day: string } | null;
}

export interface NotePaneData {
  kind: NotePaneKind;
  note: NotePaneNote | null;
  editor: NoteEditor | null;
  /**
   * D9: a reader who cannot write watches the room. Set (the chrome and its words) only on a `read`
   * pane whose document runs a live room: the body is then the container's `editor` node, a
   * read-only box, in place of `readBody`.
   */
  viewer?: Pick<NoteEditor, 'chrome' | 'labels' | 'boxId' | 'valueId'> | null;
  /** `data-note-live`'s value — the note's own id as a string, or `null`. */
  live: string | null;
  pick: { title: string; hint: string | null } | null;
  /** `null` outside `kind === 'compose'`, or wherever the server has nothing to say about locking. */
  compose: NotePaneComposeLock | null;
}

export interface NotePaneLabels {
  /** `app.note_read_only`, under a read-only note's body. */
  readOnly: string;
  /** `app.note_title` — NOT in §3.11; see this file's own docblock, gap 1. */
  titleLabel: string;
  /** `app.note_title_placeholder` — same gap. */
  titlePlaceholder: string;
  /** `app.note_delete`, the wire's own name (`labels.delete`) — see this file's own docblock. */
  delete: string;
  /** `app.workspace` — the composer's board picker's own heading. F13, this file's own docblock. */
  workspaceLabel: string;
  /** `app.note_workspace_hint` — "it moves the create, not the note." F13, this file's own docblock. */
  workspaceHint: string;
  /** `app.search_pick_filter` — `BoardPanel`'s own filter field, drawn past eight boards. Quick add's own `pickFilter`. */
  workspacePickFilter: string;
  /** `app.js.board_no_match` — `BoardPanel`'s own no-match line. Quick add's own `boardNoMatch`. */
  workspaceNoMatch: string;
  /** `app.js.note_download_md` — drawn only with `onDownload`. */
  download?: string;
  /** `app.js.note_download_rtf` — drawn only with `onDownloadRtf`. */
  downloadRtf?: string;
  /** `app.js.note_download_docx` — drawn only with `onDownloadDocx`. */
  downloadDocx?: string;
  /** `app.js.note_download_odt` — drawn only with `onDownloadOdt`. */
  downloadOdt?: string;
  /** `app.js.note_share` — the Share menu button's own word. */
  share?: string;
  /** `app.js.note_share_publicly` — the menu row that opens the publish panel. */
  sharePublicly?: string;
  /** `app.js.note_print` — drawn only with `onPrint`. */
  print?: string;
  /** `app.js.open_in_new_window` — drawn only with `onOpenWindow`. */
  openWindow?: string;
  /** `app.js.copy_note_link` — drawn only with `onCopyLink`. */
  copyLink?: string;
  /** `app.js.note_history` — drawn only with `onHistory`. */
  history?: string;
  /** `app.js.note_save_as_template` — drawn only with `onSaveTemplate`. */
  saveTemplate?: string;
  /** `app.js.note_more` — the ⋯ toggle's own word. Falls back to nothing spoken but the glyph. */
  more?: string;
  /** `app.js.notes_move_to_folder` — the ⋯ menu's Move row; absent, the filing select's own label. */
  moveToFolder?: string;
  /** `app.js.note_duplicate` — drawn only with `onDuplicate`. */
  duplicate?: string;
  /** `app.js.note_move_to_space` — drawn only with `onMoveToSpace`. */
  moveToSpace?: string;
  /** `app.js.note_to_task` — drawn only with `onToTask`. */
  toTask?: string;
  /** `app.js.report` — drawn only with `onReport`. */
  report?: string;
}

/**
 * The note's AI group (D6): a ✨ tool opening a short menu. The host builds it
 * only when the note's workspace has the switches on, online, and leaves out
 * each action the reader may not take.
 */
export interface NotePaneAi {
  label: string;
  summarise?: { label: string; onPress: () => void };
  rewrite?: { label: string; modes: Array<{ key: string; label: string }>; onPick: (mode: string) => void };
  makeTasks?: { label: string; onPress: () => void };
}

export interface NotePaneProps {
  pane: NotePaneData;
  /** Non-null only under a `/mine` span with 2+ workspaces — §3.6. */
  compose: NotePaneCompose | null;
  /** Which of `compose.boards` is selected, while composing under a span. Ignored otherwise. */
  selectedBoardId: number | null;
  /** The live-save state sentence and its tone. `undefined` for none. See this file's own docblock. */
  stateLine?: { text: string; bad: boolean };
  labels: NotePaneLabels;
  icon: (glyph: string) => React.ReactNode;
  onSelectBoard: (boardId: number) => void;
  onPin: () => void;
  /** The container asks first, using `pane.note.deleteForm.confirm` — this file has no `window.confirm`. */
  onDelete: () => void;
  /**
   * Share this note, or save the settings it already has.
   *
   * ⚠️ NO TRANSPORT HERE, the rule every callback on this file follows: the
   * container knows the endpoint, the CSRF token and what to do with the
   * answer. This view knows which boxes are ticked.
   */
  onShare: (options: { title: string; showAuthors: boolean; followLinks: boolean; passphrase: string; clearPassphrase: boolean }) => void;
  /**
   * Put the address on the clipboard and say so.
   *
   * ⚠️ THE CONTAINER'S JOB. `navigator.clipboard` is a DOM API and this file
   * has no DOM — and the write fails silently in more browsers than it works
   * in, so what to do when it does is a decision about the page rather than
   * about this panel.
   */
  onCopy: (address: string) => void;
  /** Desktop opens the published page in the system browser; web uses the anchor. */
  onOpenShare?: (address: string) => void;
  /** Download the note (D7): a `.md`, or a zip with its attachments. The container knows how. Any reader. */
  onDownload?: () => void;
  /** Download the note as RTF (the server's `?format=rtf`). The container knows how. Any reader. */
  onDownloadRtf?: () => void;
  /**
   * Whether the note's LIVE body embeds an attached image, which an RTF cannot
   * carry (the Share menu then leaves RTF out). A getter, asked as the menu
   * draws: `editor.markdown` is only a seed, and desktop leaves it empty.
   */
  rtfLosesImages?: () => boolean;
  /** Download the note as Word (the server's `?format=docx`). Any reader. */
  onDownloadDocx?: () => void;
  /** Download the note as OpenDocument text (the server's `?format=odt`). Any reader. */
  onDownloadOdt?: () => void;
  /** Print the note (D7): the container prints; its `@media print` hides all but the note. Any reader. */
  onPrint?: () => void;
  /** Open the note in a window of its own (desktop). Absent (the web) draws nothing. */
  onOpenWindow?: () => void;
  /** Copy the note's internal link (`/notes/{id}/open`), for sharing with members. Absent for an unsaved note. */
  onCopyLink?: () => void;
  /** Open the note's History (D2). Online-only: the container omits it offline. Any reader. */
  onHistory?: () => void;
  /** Save the note's title and body as a workspace template (D3). Online-only; the container asks the name. */
  onSaveTemplate?: () => void;
  /** A copy of the note beside it. Writers only, online-only: the container offers it or does not. */
  onDuplicate?: () => void;
  /** Pick another space to move the note to — the container draws the picker. Writers only, online-only. */
  onMoveToSpace?: () => void;
  /** Turn the note into a task (the note goes to the bin). Writers only, online-only. */
  onToTask?: () => void;
  /** Report the note to the workspace's admins or the product's team — absent draws no such row. */
  onReport?: () => void;
  /** AI on the note (D6). Absent draws nothing. */
  ai?: NotePaneAi;
  /** A new address, killing the old one. The container asks first. */
  onReshare: () => void;
  /** Take it off the web. The container asks first. */
  onUnshare: () => void;
  /** The rich editor's mount point, built by the container. `null` unless `pane.editor` or `pane.viewer` is non-null. See this file's own docblock. */
  editor: React.ReactNode | null;
  /** The filing row's `<select data-note-folder>`, built by the container. See this file's own docblock. */
  folderSelect: React.ReactNode | null;
  readBody: (html: string) => React.ReactNode;
  /** Other people editing this note now (D5), each already a sentence ("Ana is editing"). Empty or absent draws nothing. */
  editors?: readonly string[];
  /**
   * The day's facts and arrows, for a day note (daily-note plan D1). Drawn after the title and before the contents
   * and body in all three states. Absent or `null`: an ordinary note, nothing drawn.
   */
  journal?: JournalHeaderProps | null;
  /**
   * The composer's title field starts with this (a day note is named for its day). Set, the BODY takes the caret
   * instead of the title: a date typed into a focused field is appended to, never replaced. The body is the host's
   * island, so the host moves the focus there once it has drawn (`Notes.tsx`).
   */
  titleDefault?: string;
  /**
   * Filled with "shut every open menu" (Share, AI, ⋯, filing) for the host to
   * call on Escape and on a press outside `[data-note-pane-menu]` — Tier A
   * cannot listen to the document.
   */
  closeMenus?: { current: (() => void) | null };
  testID?: string;
}

export function NotePane(props: NotePaneProps): React.ReactElement {
  const tokens = useTokens();

  // ⚠️ THE ONLY STATE IN THIS FILE, and it is presentation: whether the
  // folder dropdown is showing. Nothing about the note is held here — the
  // fields inside it are uncontrolled, read by `note-filing.js` on save,
  // exactly as they were when they sat in a row.
  const [filingOpen, setFilingOpen] = React.useState(false);
  // ⚠️ OPEN BY DEFAULT, and not remembered. A contents list is only drawn at
  // all from two headings up, so the common case is a reader who wants it;
  // remembering the choice would mean per-viewer storage, which is a DOM this
  // Tier A file does not have and a preference the server was not asked for.
  const [contentsOpen, setContentsOpen] = React.useState(true);
  const [shareOpen, setShareOpen] = React.useState(false);
  // The AI menu, and whether its Rewrite row shows the modes.
  const [shareMenuOpen, setShareMenuOpen] = React.useState(false);
  const [aiOpen, setAiOpen] = React.useState<false | 'menu' | 'rewrite'>(false);
  // The ⋯ menu: Move to folder, Open in its own window, History, Save as template, Delete.
  const [moreOpen, setMoreOpen] = React.useState(false);
  if (props.closeMenus !== undefined) {
    props.closeMenus.current = () => { setShareMenuOpen(false); setAiOpen(false); setMoreOpen(false); setFilingOpen(false); };
  }
  const moreToggle = React.useRef<{ focus(): void } | null>(null);
  // Focus goes back to the Share toggle after a row, and onto the publish panel's first button when it opens.
  const shareToggle = React.useRef<{ focus(): void } | null>(null);
  const sharePanelFirst = React.useRef<{ focus(): void } | null>(null);
  React.useEffect(() => { if (shareOpen) sharePanelFirst.current?.focus(); }, [shareOpen]);
  const [copied, setCopied] = React.useState(false);
  // ⚠️ CONTROLLED, unlike the filing fields beside them, and for the opposite
  // reason: nothing outside this component reads them on save. `note-filing.js`
  // reads the folder `<select>` out of the DOM, which is why that one has to
  // stay uncontrolled and mounted; these two are sent by a callback this file
  // calls itself, so they can simply be state — and Tier A never touches a DOM.
  const [shareTitle, setShareTitle] = React.useState<string>(() => props.pane.note?.share?.title ?? '');
  const [sharePass, setSharePass] = React.useState('');
  const shareUrl = props.pane.note?.share?.url ?? null;

  // ⚠️ `shareTitle` IS CORRECTED DURING RENDER, NOT IN AN EFFECT — the share
  // panel used to show the PREVIOUS note's title, permanently, the moment the
  // reader switched notes with the panel open. The title field below is
  // `key={`title-${shareUrl}`}`, so a switch to a different shared note
  // remounts it; `@piju/ui`'s `TextInput` has no `value` prop AT ALL
  // (`primitives.tsx`'s own "UNCONTROLLED ONLY" docblock — a controlled
  // field is not this package's to add), so `defaultValue` is the only door
  // onto what a freshly-mounted field shows, and an uncontrolled field
  // ignores every `defaultValue` that arrives after that first mount. An
  // effect ALSO corrected `shareTitle`, but an effect runs AFTER this render
  // commits — one render too late: the remount had already happened, with
  // `shareTitle` still holding the note this panel used to be open on, and
  // the freshly-mounted field never saw the correction the effect went on to
  // make. Comparing `shareUrl` against its own last-seen value HERE, before
  // the `return` below, corrects the state in the SAME render that changes
  // the key — the identical variable the key itself reacts to, so the two
  // can never fall out of step. (The lazy initializer above covers the first
  // mount, when there is no "previous" render to have been one late.)
  const [seenShareUrl, setSeenShareUrl] = React.useState(shareUrl);
  if (seenShareUrl !== shareUrl) {
    setSeenShareUrl(shareUrl);
    setShareTitle(props.pane.note?.share?.title ?? '');
  }

  // ⚠️ THE POPOVER CLOSES ON A SWITCH TO A DIFFERENT NOTE, DELIBERATELY — left
  // open across one before this round. The panel says, every time it is
  // open, that the address is a bearer credential (see renderShare's own
  // docblock below); carried open across an unrelated switch, it would pop
  // back up already-expanded on a note nobody asked to share, the instant
  // that note also happened to be shared. Keyed on the note's OWN id, never
  // on `shareUrl` — reshare and unshare change `shareUrl` too, for the SAME
  // note, and slamming the panel shut on the reader who just pressed one of
  // those buttons would be its own bug.
  React.useLayoutEffect(() => {
    setShareOpen(false);
    setShareMenuOpen(false);
  }, [props.pane.note?.id]);

  // Re-seed when a different publication is on screen — a new note, or the
  // same note re-shared. `useLayoutEffect` so the passphrase box never paints
  // with a leftover, unsaved character in it. `shareTitle` no longer resets
  // here — see the render-time correction above, which exists precisely
  // because this effect fires one render too late for a KEYED field.
  React.useLayoutEffect(() => {
    setSharePass('');
    setCopied(false);
  }, [shareUrl, props.pane.note?.id]);
  const { pane, labels, icon } = props;
  const rootTestID = props.testID ?? 'note-pane';

  const styles = StyleSheet.create({
    root: {
      flex: 1,
      minWidth: 0,
      gap: 12.8,
      padding: 16,
    },
    emptyWrap: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6.4,
      paddingVertical: 32,
    },
    emptyGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 22.4,
      lineHeight: 28,
      color: tokens.faint,
    },
    emptyTitle: {
      fontFamily: tokens['font-sans'],
      fontSize: 14.4,
      lineHeight: 21.6,
      color: tokens.ink,
      textAlign: 'center',
    },
    emptyHint: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.muted,
      textAlign: 'center',
    },
    form: {
      flex: 1,
      minWidth: 0,
      gap: 9.6,
    },
    titleInput: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 16.8,
      lineHeight: 25.2,
      fontWeight: 700,
      color: tokens.ink,
      paddingVertical: 4.8,
    },
    titleRead: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 16.8,
      lineHeight: 25.2,
      fontWeight: 700,
      color: tokens.ink,
    },
    // `.tasks-note-filing.tasks-note-where` (`notes.blade.php:846-864`) —
    // F13. The label/hint wrapper around the board picker, matching the same
    // family of small captions `.tasks-note-filing-label`/`.tasks-note-
    // where-hint` already are elsewhere on this pane.
    whereWrap: {
      gap: 6.4,
      // Every RNW View is z-index 0: the picker's open list overflows into
      // the filing row and the editor below, so the row itself is raised.
      zIndex: 2,
    },
    whereLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4.8,
    },
    whereLabelIcon: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      color: tokens.muted,
    },
    whereLabelText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      fontWeight: 600,
      color: tokens.muted,
    },
    whereHint: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 17.28,
      color: tokens.faint,
    },
    filingRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6.4,
    },
    filingIcon: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      color: tokens.muted,
    },
    filingSelectHost: {
      minWidth: 96,
    },
    filingNewInput: {
      flexGrow: 1,
      minWidth: 120,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.ink,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderColor: tokens.line,
      borderRadius: 7,
      paddingVertical: 4.8,
      paddingHorizontal: 8,
    },
    hiddenField: {
      display: 'none',
    },
    // `.tasks-note-actions[data-note-compose-live]` (`notes.blade.php:1213-1222`)
    // — F8. The state line plus, once `pane.compose.locked`, the bin.
    composeActions: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 9.6,
    },
    // `.tasks-note-delete-btn` (`nl-btn nl-btn-ghost nl-btn-sm`): icon + label.
    composeDeleteBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4.8,
      paddingVertical: 4.8,
      paddingHorizontal: 8,
      borderRadius: 8,
    },
    // See `toolBtnHovered` above — same `nl-btn-ghost` origin, same
    // borderless redraw, same tint standing in for it.
    composeDeleteBtnHovered: {
      backgroundColor: tokens.hover,
    },
    composeDeleteText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens.muted,
    },
    article: {
      flex: 1,
      minWidth: 0,
      gap: 9.6,
    },
    head: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 12,
      // ⚠️ THE HEAD ROW IS RAISED, NOT THE POPUP AND NOT THE TOOL ROW INSIDE
      // IT. Every View here paints at z-index 0, so later siblings win on
      // document order alone — and the prose is a later sibling of this row.
      // A z-index on the dropdown, or on the tools around it, only reorders
      // things WITHIN this row, so the dropdown opened underneath the
      // paragraph it was covering. Measured in the browser; it is the rule
      // this file's neighbours already record about raising the row.
      zIndex: 2,
    },
    tools: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    filingHost: {
      position: 'relative',
    },
    contents: {
      marginBottom: 12,
      paddingLeft: 10,
      borderLeftWidth: 2,
      borderLeftColor: tokens.line,
      gap: 2,
    },
    contentsHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      // The row is the target, so the caret and the word are one thing to
      // press rather than two.
      alignSelf: 'flex-start',
    },
    contentsCaret: {
      fontFamily: tokens['font-sans'],
      fontSize: 9,
      lineHeight: 16.8,
      color: tokens.muted,
    },
    contentsRow: {
      // ⚠️ THE INDENT IS PADDING ON THE ROW, not a margin on the text. A
      // margin on a Text inside a flex column is measured against the text
      // box rather than the row, so the deeper levels drifted by a pixel or
      // two per level instead of stepping evenly.
      paddingLeft: 0,
    },
    contentsText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens['accent-deep'],
    },
    sharePop: {
      position: 'absolute',
      top: 34,
      right: 0,
      width: 320,
      maxWidth: '86vw',
      padding: 12,
      gap: 10,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderColor: tokens.line,
      borderRadius: 10,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.12,
      shadowRadius: 16,
    },
    shareHint: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      color: tokens.muted,
    },
    shareWarn: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      color: tokens['brick-ink'],
    },
    shareField: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.ink,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderColor: tokens.line,
      borderRadius: 7,
      paddingVertical: 5,
      paddingHorizontal: 8,
    },
    shareRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    shareCheckLabel: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.ink,
    },
    shareBtn: {
      alignSelf: 'flex-start',
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: 7,
      backgroundColor: tokens.accent,
    },
    shareBtnText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      fontWeight: 600,
      color: tokens['on-accent'],
    },
    shareEnd: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 8,
      marginTop: 4,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: tokens.line,
    },
    shareBtnQuiet: {
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: 7,
      borderWidth: 1,
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    shareBtnQuietText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      fontWeight: 600,
      color: tokens.ink,
    },
    shareBtnDanger: {
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: 7,
      borderWidth: 1,
      // ⚠️ `brick-tint` FOR BOTH, and no `brick-line` — there is no such token.
      // `TrashRow` and `DateChip` already dress a destructive control this
      // way: the tint carries it and the border simply matches, rather than
      // inventing a colour the theme does not have.
      borderColor: tokens['brick-tint'],
      backgroundColor: tokens['brick-tint'],
    },
    shareBtnDangerText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      fontWeight: 600,
      color: tokens['brick-ink'],
    },
    shareQuiet: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      color: tokens.muted,
      textDecorationLine: 'underline',
    },
    backlinks: {
      marginTop: 12,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: tokens.line,
      gap: 4,
    },
    backlinksLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      fontWeight: 700,
      letterSpacing: 0.4,
      textTransform: 'uppercase',
      color: tokens.muted,
    },
    backlinkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
    },
    backlinkGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 18,
      color: tokens.faint,
    },
    backlinkText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      // ⚠️ 1.5, the body's own. A Text with no lineHeight draws 10-14% short
      // and the rows read as a denser list than the prose above them.
      lineHeight: 19.2,
      color: tokens['accent-deep'],
    },
    aiPop: {
      minWidth: 200,
      gap: 0,
      padding: 4,
    },
    aiRow: {
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: 6,
    },
    menuRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    menuRowIcon: {
      width: 16,
      textAlign: 'center',
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.muted,
    },
    aiRowSub: {
      paddingLeft: 24,
    },
    menuRowDanger: {
      color: tokens['brick-ink'],
    },
    menuSep: {
      height: 1,
      marginVertical: 4,
      backgroundColor: tokens.line,
    },
    aiRowText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.ink,
    },
    filingPop: {
      position: 'absolute',
      top: 34,
      right: 0,
      minWidth: 240,
      padding: 8,
      gap: 6.4,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderColor: tokens.line,
      borderRadius: 10,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.12,
      shadowRadius: 16,
      // A popup over prose needs to read as a layer rather than as a box that
      // happens to be there. Four properties, not `boxShadow`: `@piju/ui`
      // refuses the CSS shorthand outright, and `shade-deep` is a *-tint token
      // — a `var()` colour here drops `shadowOpacity` and draws at full
      // strength. The idiom FocusView's own card records.
    },
    filingPopLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      fontWeight: 700,
      letterSpacing: 0.4,
      textTransform: 'uppercase',
      color: tokens.muted,
    },
    toolBtn: {
      width: 30,
      height: 30,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
    },
    toolBtnOn: {
      backgroundColor: tokens['accent-tint'],
    },
    // ⚠️ `.tasks-note-pin-btn`/`.tasks-note-delete-btn` wore `nl-btn nl-btn-
    // ghost nl-btn-sm` in the deleted `notes.blade.php` (`:1016`/`:1034` —
    // preserved at `git show 8539b060474e^:resources/views/app/notes.blade.php`),
    // whose `.nl-btn-ghost:hover` (`dispatch-shell.css:249`) darkened the
    // button's border and text. This port redrew the tool row as borderless
    // icon squares, so there is no border left to darken — the nearest
    // restatement of "this button reads as active" is the product's own
    // neutral tint.
    toolBtnHovered: {
      backgroundColor: tokens.hover,
    },
    toolGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.muted,
    },
    toolGlyphOn: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19.5,
      color: tokens.accent,
    },
    meta: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6.4,
    },
    metaText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      color: tokens.muted,
    },
    metaDot: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      color: tokens.faint,
    },
    metaItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3.2,
    },
    metaIcon: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 16.5,
      color: tokens.muted,
    },
    labelsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 4.8,
    },
    stateLine: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      color: tokens.faint,
      fontStyle: 'italic',
    },
    stateLineBad: {
      color: tokens['brick-ink'],
      fontStyle: 'normal',
    },
    readOnly: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      color: tokens.faint,
    },
  });

  /**
   * The two controls that file a note: the folder `<select>` the CONTAINER
   * builds, and the free-text box for a folder that does not exist yet.
   *
   * ⚠️ THE SAME TWO CONTROLS IN BOTH PLACES, and it has to be the same
   * markup: `note-filing.js` binds by `[data-note-folder]` and
   * `[data-note-folder-new]`, so a second copy of the fields would be a
   * second thing for that module to find and the save would read whichever
   * it met first.
   */
  function renderFilingFields(filing: NotePaneFiling): React.ReactNode {
    return (
      <>
        <View style={styles.filingSelectHost} testID={`${rootTestID}-filing-select`}>
          {props.folderSelect}
        </View>
        <FieldInput
          dataSet={{ noteFolderNew: '' }}
          placeholder={filing.placeholder}
          // ⚠️ `--faint`, NOT THE BROWSER'S DEFAULT derived from `color`
          // (`--ink` here) — Blade draws every placeholder in `--faint`
          // (`app-drawer.css:3160` and its two neighbours).
          placeholderTextColor={tokens.faint}
          accessibilityLabel={filing.newLabel}
          maxLength={120}
          style={styles.filingNewInput}
          testID={`${rootTestID}-filing-new`}
        />
      </>
    );
  }

  /**
   * `.tasks-note-filing` as a ROW — the composer's form.
   *
   * ⚠️ THE COMPOSER KEEPS THE ROW while the open note gets a dropdown, and
   * that is not an inconsistency. A new note has no tool row to hang an icon
   * off — no pin, no bin, nothing to delete yet — and filing is one of the
   * three decisions somebody is making as they write it, beside the board and
   * the title. On a note that already exists it is a thing you change once in
   * a while, and it was costing a whole line above the prose every time it was
   * not being changed.
   */
  function renderFiling(): React.ReactNode {
    const filing = pane.editor?.filing ?? null;

    if (filing === null) {
      return null;
    }

    return (
      <View style={styles.filingRow} testID={`${rootTestID}-filing`}>
        <Text style={styles.filingIcon}>{icon('fas fa-folder')}</Text>
        {renderFilingFields(filing)}
      </View>
    );
  }

  /**
   * The same two controls behind the folder icon in the tool row.
   *
   * ⚠️ IT IS RENDERED WHETHER OR NOT IT IS OPEN, and hidden with `display`
   * rather than by returning null. `note-filing.js` reads the `<select>`'s
   * value on save; a dropdown that only existed while open would mean a note
   * saved with the panel shut had no folder field to read, and every save
   * would file the note nowhere.
   */
  function renderFilingPop(filing: NotePaneFiling): React.ReactNode {
    return (
      <View
        style={[styles.filingPop, filingOpen ? null : styles.hiddenField]}
        testID={`${rootTestID}-filing-pop`}
      >
        <Text style={styles.filingPopLabel}>{filing.selectLabel}</Text>
        {renderFilingFields(filing)}
      </View>
    );
  }

  /** The ✨ menu (D6): each row closes it and hands the host one act. */
  function renderAi(ai: NotePaneAi): React.ReactNode {
    const row = (label: string, onPress: () => void, testID: string, depth = 0) => (
      <Pressable
        key={testID}
        role="menuitem"
        accessibilityLabel={label}
        onPress={onPress}
        style={({ hovered }) => [styles.aiRow, depth > 0 && styles.aiRowSub, hovered && styles.toolBtnHovered]}
        testID={`${rootTestID}-ai-${testID}`}
      >
        <Text style={styles.aiRowText}>{label}</Text>
      </Pressable>
    );
    const pick = (run: () => void) => () => { setAiOpen(false); run(); };

    return (
      <View style={styles.filingHost} dataSet={{ notePaneMenu: '' }}>
        <Pressable
          role="button"
          accessibilityLabel={ai.label}
          dataSet={{ tip: ai.label }}
          onPress={() => { setShareMenuOpen(false); setFilingOpen(false); setMoreOpen(false); setAiOpen((open) => (open === false ? 'menu' : false)); }}
          accessibilityState={{ expanded: aiOpen !== false }}
          style={({ hovered }) => [styles.toolBtn, hovered && styles.toolBtnHovered, aiOpen !== false && styles.toolBtnOn]}
          testID={`${rootTestID}-ai`}
        >
          <Text style={aiOpen !== false ? styles.toolGlyphOn : styles.toolGlyph}>{icon('fas fa-wand-magic-sparkles')}</Text>
        </Pressable>
        {aiOpen !== false && (
          <View style={[styles.filingPop, styles.aiPop]} role="menu" testID={`${rootTestID}-ai-menu`}>
            {ai.summarise !== undefined && row(ai.summarise.label, pick(ai.summarise.onPress), 'summarise')}
            {ai.rewrite !== undefined && row(ai.rewrite.label, () => setAiOpen((open) => (open === 'rewrite' ? 'menu' : 'rewrite')), 'rewrite')}
            {ai.rewrite !== undefined && aiOpen === 'rewrite' && ai.rewrite.modes.map((mode) => row(mode.label, pick(() => ai.rewrite?.onPick(mode.key)), `mode-${mode.key}`, 1))}
            {ai.makeTasks !== undefined && row(ai.makeTasks.label, pick(ai.makeTasks.onPress), 'make-tasks')}
          </View>
        )}
      </View>
    );
  }

  /** Move to folder — today's filing gate, shared by the ⋯ row and the byline folder. */
  function movableFiling(): NotePaneFiling | null {
    return note.canWrite && editing ? pane.editor?.filing ?? null : null;
  }

  /** Close the ⋯ menu and open the filing dropdown, which hangs off the same host. */
  function openFiling(): void {
    setMoreOpen(false); setAiOpen(false); setShareMenuOpen(false); setFilingOpen((open) => !open);
  }

  /**
   * The ⋯ menu: the acts taken once in a while. Delete is last, after a rule,
   * in the danger colour. Each row closes the menu, then hands the host its act.
   *
   * ⚠️ THE FILING DROPDOWN LIVES IN THIS HOST, mounted whether or not either
   * is open — see renderFilingPop(): `note-filing.js` reads its `<select>` on save.
   */
  function renderMore(): React.ReactNode {
    const filing = movableFiling();
    const rows: Array<{ key: string; icon: string; label: string; run: () => void; danger?: boolean }> = [];

    if (filing !== null) {
      rows.push({ key: 'filing-toggle', icon: 'fas fa-folder', label: labels.moveToFolder ?? filing.selectLabel, run: openFiling });
    }
    if (props.onDuplicate !== undefined) {
      rows.push({ key: 'duplicate', icon: 'fas fa-clone', label: labels.duplicate ?? '', run: props.onDuplicate });
    }
    if (props.onMoveToSpace !== undefined) {
      rows.push({ key: 'move-space', icon: 'fas fa-layer-group', label: labels.moveToSpace ?? '', run: props.onMoveToSpace });
    }
    if (props.onToTask !== undefined) {
      rows.push({ key: 'to-task', icon: 'fas fa-list-check', label: labels.toTask ?? '', run: props.onToTask });
    }
    if (props.onOpenWindow !== undefined) {
      rows.push({ key: 'open-window', icon: 'fas fa-window-restore', label: labels.openWindow ?? '', run: props.onOpenWindow });
    }
    if (props.onCopyLink !== undefined) {
      rows.push({ key: 'copy-link', icon: 'fas fa-link', label: labels.copyLink ?? '', run: props.onCopyLink });
    }
    if (props.onHistory !== undefined) {
      rows.push({ key: 'history', icon: 'fas fa-clock-rotate-left', label: labels.history ?? '', run: props.onHistory });
    }
    if (props.onSaveTemplate !== undefined) {
      rows.push({ key: 'save-template', icon: 'fas fa-copy', label: labels.saveTemplate ?? '', run: props.onSaveTemplate });
    }
    if (props.onReport !== undefined) {
      rows.push({ key: 'report', icon: 'fas fa-flag', label: labels.report ?? '', run: props.onReport });
    }
    if (note.canWrite) {
      rows.push({ key: 'delete', icon: 'fas fa-trash-can', label: labels.delete, run: props.onDelete, danger: true });
    }

    if (rows.length === 0) {
      return null;
    }

    const closeOnEscape = (event: { key: string }): void => {
      if (event.key === 'Escape' && (moreOpen || filingOpen)) { setMoreOpen(false); setFilingOpen(false); moreToggle.current?.focus(); }
    };

    return (
      <View style={styles.filingHost} dataSet={{ notePaneMenu: '' }}>
        <Pressable
          role="button"
          accessibilityLabel={labels.more}
          dataSet={labels.more !== undefined ? { tip: labels.more } : undefined}
          ref={(node) => { moreToggle.current = node; }}
          onPress={() => { setShareMenuOpen(false); setAiOpen(false); setFilingOpen(false); setMoreOpen((open) => !open); }}
          onKeyDown={closeOnEscape}
          accessibilityState={{ expanded: moreOpen }}
          style={({ hovered }) => [styles.toolBtn, hovered && styles.toolBtnHovered, (moreOpen || filingOpen) && styles.toolBtnOn]}
          testID={`${rootTestID}-more-toggle`}
        >
          <Text style={moreOpen || filingOpen ? styles.toolGlyphOn : styles.toolGlyph}>{icon('fas fa-ellipsis')}</Text>
        </Pressable>

        {moreOpen && (
          <View style={[styles.filingPop, styles.aiPop]} role="menu" testID={`${rootTestID}-more-menu`}>
            {rows.map((row) => (
              <React.Fragment key={row.key}>
                {row.danger === true && rows.length > 1 && <View style={styles.menuSep} />}
                <Pressable
                  role="menuitem"
                  accessibilityLabel={row.label}
                  onPress={() => { setMoreOpen(false); row.run(); moreToggle.current?.focus(); }}
                  onKeyDown={closeOnEscape}
                  style={({ hovered }) => [styles.aiRow, styles.menuRow, hovered && styles.toolBtnHovered]}
                  testID={`${rootTestID}-${row.key}`}
                >
                  <Text style={row.danger === true ? [styles.menuRowIcon, styles.menuRowDanger] : styles.menuRowIcon}>{icon(row.icon)}</Text>
                  <Text style={row.danger === true ? [styles.aiRowText, styles.menuRowDanger] : styles.aiRowText}>{row.label}</Text>
                </Pressable>
              </React.Fragment>
            ))}
          </View>
        )}

        {filing !== null && renderFilingPop(filing)}
      </View>
    );
  }

  /**
   * The share panel: what the address is, who may read it, and how to stop.
   *
   * ⚠️ THE FIELDS ARE UNCONTROLLED AND READ ON SAVE, the same shape the filing
   * controls have. A controlled form here would need the panel to own a copy
   * of the publication and reconcile it with every answer the container gets
   * back — two descriptions of one row, and the one that drifts is the one on
   * screen.
   *
   * ⚠️ THE PASSPHRASE BOX IS EMPTY AND MEANS "UNCHANGED". It is never seeded
   * with anything, because there is nothing to seed it with — the server keeps
   * a digest — and a box that looked full would invite somebody to clear it
   * thinking they were clearing the lock. Taking the lock off is its own
   * checkbox, which is what `clear_passphrase` is for.
   *
   * ⚠️ AND THE ADDRESS IS SELECTABLE TEXT AS WELL AS A COPY BUTTON. Clipboard
   * writes fail silently in more browsers than they work in — a permissions
   * prompt, an insecure origin, a webview — and somebody who cannot copy the
   * one thing this panel exists to give them has nothing.
   */
  function renderShare(): React.ReactNode {
    const words = note.shareLabels;
    const canPublish = note.canShare && words !== null;
    // ⚠️ RTF IS LEFT OUT WHEN THE BODY HOLDS AN ATTACHED IMAGE: Apple's apps
    // draw none of an RTF's pictures. The container knows the LIVE body, so it
    // answers — asked once per render of the open menu, never from a seed.
    const rtfOk = !(shareMenuOpen && props.rtfLosesImages?.() === true);
    const rows: Array<{ key: string; icon: string; label: string; run: () => void }> = [];

    if (canPublish) {
      rows.push({ key: 'publish', icon: 'fas fa-globe', label: labels.sharePublicly ?? words.title, run: () => setShareOpen(true) });
    }
    if (props.onDownload !== undefined) {
      rows.push({ key: 'download', icon: 'fas fa-download', label: labels.download ?? '', run: props.onDownload });
    }
    if (props.onDownloadDocx !== undefined) {
      rows.push({ key: 'download-docx', icon: 'fas fa-file-word', label: labels.downloadDocx ?? '', run: props.onDownloadDocx });
    }
    if (props.onDownloadOdt !== undefined) {
      rows.push({ key: 'download-odt', icon: 'fas fa-file-lines', label: labels.downloadOdt ?? '', run: props.onDownloadOdt });
    }
    if (props.onDownloadRtf !== undefined && rtfOk) {
      rows.push({ key: 'download-rtf', icon: 'fas fa-file-pen', label: labels.downloadRtf ?? '', run: props.onDownloadRtf });
    }
    if (props.onPrint !== undefined) {
      rows.push({ key: 'print', icon: 'fas fa-print', label: labels.print ?? '', run: props.onPrint });
    }

    if (rows.length === 0) {
      return null;
    }

    const live = note.share;
    const on = live !== null || shareOpen || shareMenuOpen;
    const closeOnEscape = (event: { key: string }): void => {
      if (event.key === 'Escape' && shareMenuOpen) { setShareMenuOpen(false); shareToggle.current?.focus(); }
    };
    const word = labels.share ?? words?.title ?? '';

    return (
      <View style={styles.filingHost} dataSet={{ notePaneMenu: '' }}>
        <Pressable
          role="button"
          accessibilityLabel={word}
          // ⚠️ `data-tip`, NOT THE BROWSER'S `title`: its bubble is the one
          // the rest of the product draws.
          dataSet={{ tip: word }}
          ref={(node) => { shareToggle.current = node; }}
          onPress={() => {
            if (shareOpen) { setShareOpen(false); return; }
            setAiOpen(false); setFilingOpen(false); setMoreOpen(false); setShareMenuOpen((open) => !open);
          }}
          onKeyDown={closeOnEscape}
          // ⚠️ `accessibilityState.expanded`, NOT A FLAT `aria-expanded` — a
          // flat prop is dropped by `@piju/ui`.
          accessibilityState={{ expanded: shareOpen || shareMenuOpen }}
          style={({ hovered }) => [styles.toolBtn, hovered && styles.toolBtnHovered, on && styles.toolBtnOn]}
          testID={`${rootTestID}-share-toggle`}
        >
          <Text style={on ? styles.toolGlyphOn : styles.toolGlyph}>{icon(live !== null ? 'fas fa-globe' : 'fas fa-arrow-up-from-bracket')}</Text>
        </Pressable>

        {shareMenuOpen && (
          <View style={[styles.filingPop, styles.aiPop]} role="menu" testID={`${rootTestID}-share-menu`}>
            {rows.map((row) => (
              <Pressable
                key={row.key}
                role="menuitem"
                accessibilityLabel={row.label}
                onPress={() => { setShareMenuOpen(false); row.run(); if (row.key !== 'publish') shareToggle.current?.focus(); }}
                onKeyDown={closeOnEscape}
                style={({ hovered }) => [styles.aiRow, styles.menuRow, hovered && styles.toolBtnHovered]}
                testID={`${rootTestID}-share-${row.key}`}
              >
                <Text style={styles.menuRowIcon}>{icon(row.icon)}</Text>
                <Text style={styles.aiRowText}>{row.label}</Text>
              </Pressable>
            ))}
          </View>
        )}

        {shareOpen && words !== null && (
          <View style={styles.sharePop} testID={`${rootTestID}-share-pop`}>
            <Text style={styles.backlinksLabel}>{words.title}</Text>

            {live === null ? (
              <>
                <Text style={styles.shareHint}>{words.hint}</Text>
                <Pressable
                  role="button"
                  onPress={() =>
                    props.onShare({
                      title: '',
                      showAuthors: false,
                      followLinks: false,
                      passphrase: '',
                      clearPassphrase: false,
                    })
                  }
                  ref={(node) => { sharePanelFirst.current = node; }}
                  style={styles.shareBtn}
                  testID={`${rootTestID}-share-do`}
                >
                  <Text style={styles.shareBtnText}>{words.share}</Text>
                </Pressable>
              </>
            ) : (
              <>
                {/* ⚠️ THE ADDRESS IS A BEARER CREDENTIAL, and the panel says so
                    every time it is open rather than once when it was minted. */}
                <Text style={styles.shareWarn}>{words.security}</Text>

                {/* ⚠️ SELECTABLE TEXT, NOT A DISABLED FIELD. `@piju/ui`'s
                    TextInput has no `editable` — it is a closed prop list —
                    and a real input here would be a box somebody edits to no
                    effect. The address is the one thing on this panel that
                    has to be gettable by hand when the clipboard refuses. */}
                <Text
                  accessibilityLabel={words.address}
                  style={styles.shareField}
                  testID={`${rootTestID}-share-url`}
                >
                  {live.url}
                </Text>

                <View style={styles.shareRow}>
                  <Pressable
                    role="button"
                    onPress={() => {
                      props.onCopy(live.url);
                      setCopied(true);
                    }}
                    ref={(node) => { sharePanelFirst.current = node; }}
                    style={styles.shareBtn}
                    testID={`${rootTestID}-share-copy`}
                  >
                    <Text style={styles.shareBtnText}>{copied ? words.copied : words.copy}</Text>
                  </Pressable>

                  {/* ⚠️ A REAL ANCHOR WITH `target`, and that attribute is
                      what makes it work rather than decoration on it. The
                      container's capture-phase click listener turns every
                      same-origin `<a href>` into an Inertia VISIT — which is
                      how this first drew the published page inside Inertia's
                      error modal, unstyled — and its own escape hatch is
                      `anchor.hasAttribute('target')`. Opening a second tab
                      from script was the second attempt and was worse: it
                      navigated the tab the reader was already on.

                      ⚠️ AND THE WORDING OF THIS COMMENT IS LOAD-BEARING.
                      `TierAStaysPortableTest` scans this file for a DOM
                      global textually — it strips docblocks, not JSX
                      comments — so naming that API here failed the build for
                      a sentence rather than for a line of code.

                      A real anchor also restores ⌘-click, middle-click and
                      "copy link address", which is most of how somebody
                      actually takes an address out of a page. */}
                  <Text
                    href={live.url}
                    hrefAttrs={{ target: '_blank', rel: 'noopener noreferrer' }}
                    onPress={props.onOpenShare ? () => props.onOpenShare?.(live.url) : undefined}
                    style={styles.shareQuiet}
                    testID={`${rootTestID}-share-open`}
                  >
                    {words.open}
                  </Text>
                </View>

                <FieldInput
                  key={`title-${shareUrl ?? ''}`}
                  defaultValue={shareTitle}
                  onChangeText={setShareTitle}
                  placeholder={words.pageTitle}
                  placeholderTextColor={tokens.faint}
                  accessibilityLabel={words.pageTitle}
                  maxLength={160}
                  style={styles.shareField}
                  testID={`${rootTestID}-share-title`}
                />

                <View style={styles.shareRow}>
                  <Switch
                    value={live.showAuthors}
                    onValueChange={(on) => save({ showAuthors: on })}
                    accessibilityLabel={words.showAuthors}
                    testID={`${rootTestID}-share-authors`}
                  />
                  <Text style={styles.shareCheckLabel}>{words.showAuthors}</Text>
                </View>
                <Text style={styles.shareHint}>{words.showAuthorsHint}</Text>

                <View style={styles.shareRow}>
                  <Switch
                    value={live.followLinks}
                    onValueChange={(on) => save({ followLinks: on })}
                    accessibilityLabel={words.followLinks}
                    testID={`${rootTestID}-share-links`}
                  />
                  <Text style={styles.shareCheckLabel}>{words.followLinks}</Text>
                </View>
                <Text style={styles.shareHint}>{words.followLinksHint}</Text>

                <FieldInput
                  key={`pass-${shareUrl ?? ''}`}
                  defaultValue=""
                  onChangeText={setSharePass}
                  placeholder={words.passphrasePlaceholder}
                  placeholderTextColor={tokens.faint}
                  accessibilityLabel={words.passphrase}
                  secureTextEntry
                  style={styles.shareField}
                  testID={`${rootTestID}-share-passphrase`}
                />
                <Text style={styles.shareHint}>{live.locked ? words.lockedOn : words.lockedOff}</Text>

                <View style={styles.shareRow}>
                  <Pressable role="button" onPress={() => save({})} style={styles.shareBtn} testID={`${rootTestID}-share-save`}>
                    <Text style={styles.shareBtnText}>{words.save}</Text>
                  </Pressable>

                  {live.locked && (
                    <Pressable
                      role="button"
                      onPress={() => save({ clearPassphrase: true })}
                      testID={`${rootTestID}-share-unlock`}
                    >
                      <Text style={styles.shareQuiet}>{words.passphraseClear}</Text>
                    </Pressable>
                  )}
                </View>

                <Text style={styles.shareHint}>
                  {live.lastSeenSaid ?? words.neverSeen}
                </Text>

                {/* ⚠️ BUTTONS, NOT UNDERLINED WORDS. These are the two acts on
                    this panel that take something away from people who already
                    have the address — the ones somebody comes back to the
                    panel specifically to perform — and they were the quietest
                    things on it. Set apart above a rule so they read as the
                    end of the panel rather than as more settings. */}
                <View style={styles.shareEnd}>
                  <Pressable
                    role="button"
                    onPress={props.onReshare}
                    style={styles.shareBtnQuiet}
                    testID={`${rootTestID}-share-reshare`}
                  >
                    <Text style={styles.shareBtnQuietText}>{words.regenerate}</Text>
                  </Pressable>
                  <Pressable
                    role="button"
                    onPress={props.onUnshare}
                    style={styles.shareBtnDanger}
                    testID={`${rootTestID}-share-revoke`}
                  >
                    <Text style={styles.shareBtnDangerText}>{words.revoke}</Text>
                  </Pressable>
                </View>
              </>
            )}
          </View>
        )}
      </View>
    );
  }

  /**
   * Send the panel's fields, with whatever the caller is changing on top.
   *
   * ⚠️ THE WHOLE FORM EVERY TIME, because the endpoint takes the whole form.
   * A switch that posted only itself would silently revert the title somebody
   * had typed and not yet saved.
   *
   * @param over What this press is changing.
   */
  function save(over: {
    showAuthors?: boolean;
    followLinks?: boolean;
    clearPassphrase?: boolean;
  }): void {
    const live = note.share;

    props.onShare({
      title: shareTitle,
      showAuthors: over.showAuthors ?? live?.showAuthors ?? false,
      followLinks: over.followLinks ?? live?.followLinks ?? false,
      passphrase: sharePass,
      clearPassphrase: over.clearPassphrase ?? false,
    });

    setCopied(false);
  }

  /**
   * A note's own headings, as jumps into it.
   *
   * ⚠️ EMPTY UNLESS THERE ARE TWO. The server decides that — a contents list
   * over one heading says less than the heading it names — so this file only
   * has to draw what it is given.
   *
   * ⚠️ THE INDENT IS RELATIVE TO THE SHALLOWEST HEADING PRESENT, not to `h1`.
   * A note that starts at `##`, which is how most people write one, would
   * otherwise be drawn indented for a level it never uses.
   *
   * ⚠️ AND THE HREF IS A BARE FRAGMENT. Inertia leaves `#id` alone — it is not
   * a visit — so the browser's own anchor behaviour does the scrolling, which
   * is the version that also works for somebody who copies the link.
   */
  function renderContents(rows: NotePaneNote['contents'], label: string): React.ReactNode {
    if (rows.length === 0) {
      return null;
    }

    const top = Math.min(...rows.map((row) => row.level));

    return (
      <View style={styles.contents} testID={`${rootTestID}-contents`}>
        <Pressable
          role="button"
          onPress={() => setContentsOpen((open) => !open)}
          accessibilityLabel={label}
          title={label}
          // ⚠️ `accessibilityState.expanded`, NOT A FLAT `aria-expanded`.
          // `@piju/ui` forwards the ARIA props that react-native-web's own
          // table lists, and this disclosure's state is one it maps from
          // `accessibilityState` — a flat prop is dropped silently, which is
          // how it reached the test as `null`.
          accessibilityState={{ expanded: contentsOpen }}
          style={styles.contentsHead}
          testID={`${rootTestID}-contents-toggle`}
        >
          <Text style={styles.contentsCaret}>
            {icon(contentsOpen ? 'fas fa-chevron-down' : 'fas fa-chevron-right')}
          </Text>
          <Text style={styles.backlinksLabel}>{label}</Text>
        </Pressable>
        {contentsOpen && rows.map((row, at) => (
          <View
            key={`${row.id}-${at}`}
            style={[styles.contentsRow, { paddingLeft: Math.min(row.level - top, 3) * 10 }]}
          >
            <Pressable href={`#${row.id}`} testID={`${rootTestID}-contents-${at}`}>
              <Text style={styles.contentsText} numberOfLines={1} title={row.text}>
                {row.text}
              </Text>
            </Pressable>
          </View>
        ))}
      </View>
    );
  }

  /**
   * "Linked from" — what points AT this note.
   *
   * ⚠️ DRAWN ONLY WHERE THERE IS SOMETHING, with no empty state. A heading
   * over nothing on every note that nobody has linked yet would be a
   * permanent apology; the panel appearing the first time somebody points at
   * a note is the whole of the feature announcing itself.
   *
   * ⚠️ `Pressable href=…` WITH NO `onPress`, the idiom `NoteListRow` states.
   * A backlink is a navigation to another page, so the anchor does the work
   * and this file wires nothing: a `Pressable` with an `onPress` would eat
   * the click and the Enter before any document listener saw them, which is a
   * trap this codebase has already paid for once.
   */
  function renderBacklinks(rows: NotePaneNote['backlinks'], label: string): React.ReactNode {
    if (rows.length === 0) {
      return null;
    }

    return (
      <View style={styles.backlinks} testID={`${rootTestID}-backlinks`}>
        <Text style={styles.backlinksLabel}>{label}</Text>
        {rows.map((row, at) => (
          <View key={`${row.kind}-${row.url}-${at}`} style={styles.backlinkRow}>
            <Text style={styles.backlinkGlyph}>
              {icon(row.kind === 'task' ? 'fas fa-list-check' : 'fas fa-note-sticky')}
            </Text>
            <Pressable href={row.url} testID={`${rootTestID}-backlink-${at}`}>
              <Text style={styles.backlinkText} numberOfLines={1} title={row.title}>
                {row.title}
              </Text>
            </Pressable>
          </View>
        ))}
      </View>
    );
  }

  /** The hidden Markdown save target — see this file's own docblock. */
  function renderMarkdownSeed(): React.ReactNode {
    if (pane.editor === null) {
      return null;
    }

    return (
      <TextInput
        id={pane.editor.valueId}
        defaultValue={pane.editor.markdown}
        multiline
        style={styles.hiddenField}
        testID={`${rootTestID}-markdown-seed`}
      />
    );
  }

  if (pane.kind === 'pick') {
    return (
      <View style={styles.root} testID={rootTestID}>
        <View style={styles.emptyWrap} testID={`${rootTestID}-pick`}>
          <Text style={styles.emptyGlyph}>{icon('fas fa-note-sticky')}</Text>
          <Text style={styles.emptyTitle} testID={`${rootTestID}-pick-title`}>
            {pane.pick?.title ?? ''}
          </Text>
          {pane.pick?.hint != null && (
            <Text style={styles.emptyHint} testID={`${rootTestID}-pick-hint`}>
              {pane.pick.hint}
            </Text>
          )}
        </View>
      </View>
    );
  }

  if (pane.kind === 'compose') {
    const locked = pane.compose?.locked ?? false;

    return (
      <View style={styles.root} testID={rootTestID}>
        <View style={styles.form} dataSet={{ noteCompose: '' }} testID={`${rootTestID}-compose`}>
          <TextInput
            dataSet={{ noteTitle: '' }}
            defaultValue={props.titleDefault ?? ''}
            placeholder={labels.titlePlaceholder}
            placeholderTextColor={tokens.faint}
            accessibilityLabel={labels.titleLabel}
            maxLength={200}
            autoFocus={(props.titleDefault ?? '') === ''}
            style={styles.titleInput}
            testID={`${rootTestID}-title-input`}
          />

          {props.journal != null && <JournalHeader testID={`${rootTestID}-journal`} {...props.journal} />}

          {props.compose !== null && (
            // ⚠️ F13 — THE LABEL AND THE HINT, both previously unread. See
            // this file's own docblock: `notes.blade.php:846-859` puts
            // "Workspace" above the picker and "it moves the create, not the
            // note" below it.
            <View style={styles.whereWrap} testID={`${rootTestID}-where`}>
              <View style={styles.whereLabelRow}>
                <Text style={styles.whereLabelIcon}>{icon('fas fa-building')}</Text>
                <Text style={styles.whereLabelText}>{labels.workspaceLabel}</Text>
              </View>

              <NoteBoardPicker
                value={props.selectedBoardId}
                boards={props.compose.boards.map(
                  (board): Board => ({
                    id: board.id,
                    name: board.name,
                    spaceId: board.id,
                    workspace: board.workspace ?? '',
                    tenantId: board.personal ? null : board.tenantId,
                  })
                )}
                accessibilityLabel={labels.workspaceLabel}
                labels={{ pickFilter: labels.workspacePickFilter, boardNoMatch: labels.workspaceNoMatch }}
                onChange={(board) => props.onSelectBoard(Number(board.id))}
                disabled={locked}
                icon={icon}
                testID={`${rootTestID}-boards`}
              />

              <Text style={styles.whereHint}>{labels.workspaceHint}</Text>
            </View>
          )}

          {renderFiling()}

          {pane.editor !== null && <View testID={`${rootTestID}-editor-host`}>{props.editor}</View>}
          {renderMarkdownSeed()}

          {/* ⚠️ F8 — THE COMPOSER'S OWN BIN, drawn only once `locked`, which
              is Blade's "unhide on the first save" the instant a note exists
              to delete. See this file's own docblock: `props.onDelete` as
              wired today reads `pane.note`, which stays `null` through
              compose, so the container needs a delete path keyed off
              `noteId.current`/`pane.editor.deleteUrlTemplate` instead —
              reported, not silently assumed to work. */}
          <View style={styles.composeActions} dataSet={{ noteComposeLive: '' }} testID={`${rootTestID}-compose-actions`}>
            <Text
              role="status"
              style={[styles.stateLine, props.stateLine?.bad ? styles.stateLineBad : null]}
              testID={`${rootTestID}-state`}
              dataSet={{ print: 'hide' }}
            >
              {props.stateLine?.text ?? ''}
            </Text>

            {locked && (
              <Pressable
                role="button"
                accessibilityLabel={labels.delete}
                onPress={props.onDelete}
                dataSet={{ noteComposeDelete: '', tip: labels.delete }}
                style={({ hovered }) => [styles.composeDeleteBtn, hovered && styles.composeDeleteBtnHovered]}
                testID={`${rootTestID}-compose-delete`}
              >
                <Text style={styles.toolGlyph}>{icon('fas fa-trash-can')}</Text>
                <Text style={styles.composeDeleteText}>{labels.delete}</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    );
  }

  // 'read' | 'edit'
  if (pane.note === null) {
    return <View style={styles.root} testID={rootTestID} />;
  }

  const note = pane.note;
  const editing = pane.kind === 'edit';

  return (
    <View style={styles.root} testID={rootTestID}>
      <View
        style={styles.article}
        dataSet={pane.live !== null ? { noteLive: pane.live } : undefined}
        testID={`${rootTestID}-article`}
      >
        <View style={styles.head}>
          {editing ? (
            <TextInput
              dataSet={{ noteTitle: '' }}
              defaultValue={note.title}
              placeholder={labels.titlePlaceholder}
              placeholderTextColor={tokens.faint}
              accessibilityLabel={labels.titleLabel}
              maxLength={200}
              style={styles.titleInput}
              testID={`${rootTestID}-title-input`}
            />
          ) : (
            <Text style={styles.titleRead} testID={`${rootTestID}-title-read`}>
              {note.title}
            </Text>
          )}

          {/* ⚠️ THE ROW APPEARS FOR EITHER RIGHT, and each control keeps its
              own gate. Sharing and writing are different questions — an owner
              can do both today, but conflating them here would mean the day
              one of those rules moves, the other silently moves with it. */}
          {(note.canWrite || note.canShare || props.onDownload !== undefined || props.onDownloadDocx !== undefined || props.onDownloadOdt !== undefined || props.onDownloadRtf !== undefined || props.onPrint !== undefined || props.onOpenWindow !== undefined || props.onHistory !== undefined || props.onCopyLink !== undefined || props.onSaveTemplate !== undefined || props.onDuplicate !== undefined || props.onMoveToSpace !== undefined || props.onToTask !== undefined || props.onReport !== undefined || props.ai !== undefined) && (
            // ⚠️ `data-print="hide"`: the notes print stylesheet's hook — a
            // real attribute in production, never a testID.
            <View style={styles.tools} dataSet={{ print: 'hide' }}>
              {/* ⚠️ SHARING IS FIRST, and it is the only control in this row
                  that reaches outside the workspace — which is the argument
                  for its position rather than against it: the act with the
                  widest consequence should not be the one tucked between two
                  familiar ones. It is drawn only for somebody who may do it. */}
              {renderShare()}

              {props.ai !== undefined && renderAi(props.ai)}

              {note.canWrite && (
                <Pressable
                  role="button"
                  accessibilityLabel={note.pinForm.label}
                  dataSet={{ tip: note.pinForm.label }}
                  onPress={props.onPin}
                  style={({ hovered }) => [styles.toolBtn, hovered && styles.toolBtnHovered, note.pinned && styles.toolBtnOn]}
                  testID={`${rootTestID}-pin`}
                >
                  <Text style={note.pinned ? styles.toolGlyphOn : styles.toolGlyph}>{icon('fas fa-thumbtack')}</Text>
                </Pressable>
              )}

              {renderMore()}
            </View>
          )}
        </View>

        <View style={styles.meta} testID={`${rootTestID}-meta`}>
          {note.editedBy !== null && (
            <>
              <Text style={styles.metaText} testID={`${rootTestID}-edited-by`}>
                {note.editedBy}
              </Text>
              {/* ⚠️ NO `aria-hidden` HERE — `@piju/ui`'s `Text` has no such prop (not `ViewProps`, not `TextProps`); a decorative "·" is simply left in the reading order, the same trade-off `StatsView.tsx`'s own "·" separator makes. */}
              <Text style={styles.metaDot}>·</Text>
            </>
          )}

          <Text style={styles.metaText} testID={`${rootTestID}-when`}>
            {note.when}
          </Text>

          {/* ⚠️ PRESSABLE UNDER THE ⋯ MENU'S OWN MOVE-TO-FOLDER GATE, and then
              drawn while editing too: it opens the same filing dropdown. */}
          {note.folderName !== null && (!editing || movableFiling() !== null) && (
            <>
              <Text style={styles.metaDot}>·</Text>
              {movableFiling() !== null ? (
                <Pressable
                  role="button"
                  dataSet={{ tip: movableFiling()?.selectLabel ?? '', notePaneMenu: '' }}
                  accessibilityState={{ expanded: filingOpen }}
                  onPress={openFiling}
                  style={({ hovered }) => [styles.metaItem, hovered && styles.toolBtnHovered]}
                  testID={`${rootTestID}-folder`}
                >
                  <Text style={styles.metaIcon}>{icon('fas fa-folder')}</Text>
                  <Text style={styles.metaText}>{note.folderName}</Text>
                </Pressable>
              ) : (
                <View style={styles.metaItem} testID={`${rootTestID}-folder`}>
                  <Text style={styles.metaIcon}>{icon('fas fa-folder')}</Text>
                  <Text style={styles.metaText}>{note.folderName}</Text>
                </View>
              )}
            </>
          )}

          {note.fromTask !== null && (
            <>
              <Text style={styles.metaDot}>·</Text>
              <View style={styles.metaItem} testID={`${rootTestID}-from-task`}>
                <Text style={styles.metaIcon}>{icon('fas fa-arrow-turn-up')}</Text>
                <Text style={styles.metaText}>{note.fromTask}</Text>
              </View>
            </>
          )}

          {note.workspace !== null && (
            <>
              <Text style={styles.metaDot}>·</Text>
              <View style={styles.metaItem} testID={`${rootTestID}-workspace`}>
                <Text style={styles.metaIcon}>{icon('fas fa-building')}</Text>
                <Text style={styles.metaText}>{note.workspace}</Text>
              </View>
            </>
          )}

          {(props.editors ?? []).map((sentence, at) => (
            <React.Fragment key={`editor-${at}`}>
              <Text style={styles.metaDot}>·</Text>
              <View style={styles.metaItem} testID={`${rootTestID}-editor-${at}`} dataSet={{ print: 'hide' }}>
                <Text style={styles.metaIcon}>{icon('fas fa-pen')}</Text>
                <Text style={styles.metaText}>{sentence}</Text>
              </View>
            </React.Fragment>
          ))}

          {/* ⚠️ F7 — ALWAYS DRAWN, EVEN WITH ZERO LABELS. `web/noteMenu.ts:359-
              367`'s `repaint()` fills THIS strip in place after a ⋯ label
              change and finds it by `[data-note-labels-for="{id}"]` — an
              element gated on `length > 0` is one `repaint()` cannot find the
              moment a labelless note gains its first label, exactly the
              `NoteListRow.tsx` rule this file's own docblock already cites
              for the row's identical strip. `data-note-labels-for` is new
              this round; `data-note-labels` alone (what this file shipped
              before) is what `wornBy()` reads but not what `repaint()`
              queries by. */}
          <View
            style={styles.labelsRow}
            dataSet={{ noteLabels: '', noteLabelsFor: String(note.id) }}
            testID={`${rootTestID}-labels`}
          >
            {note.labels.map((label) => (
              <LabelChip key={label.id} label={label} testID={`${rootTestID}-label-${label.id}`} />
            ))}
          </View>

          {editing && (
            <Text
              role="status"
              style={[styles.stateLine, props.stateLine?.bad ? styles.stateLineBad : null]}
              testID={`${rootTestID}-state`}
              dataSet={{ print: 'hide' }}
            >
              {props.stateLine?.text ?? ''}
            </Text>
          )}
        </View>

        {editing ? (
          <>
            {/* ⚠️ NO FILING ROW HERE ANY MORE. It is the folder icon in the
                tool row above, beside the pin — the fields themselves are the
                same ones, rendered inside that dropdown. */}
            {props.journal != null && <JournalHeader testID={`${rootTestID}-journal`} {...props.journal} />}
            {renderContents(note.contents, note.contentsLabel)}
            {pane.editor !== null && <View testID={`${rootTestID}-editor-host`}>{props.editor}</View>}
            {renderMarkdownSeed()}
            {/* ⚠️ UNDER THE EDITOR TOO, not only under the read body. On a
                board somebody can write on, an open note is ALWAYS in the edit
                branch — the read branch is what a reader without write access
                gets — so a panel drawn only there would have been invisible to
                everybody who could have used it. Found in the browser; no
                suite would have said so, because both branches were tested
                and only one of them is what a writer sees. */}
            {renderBacklinks(note.backlinks, note.backlinksLabel)}
          </>
        ) : (
          <>
            {props.journal != null && <JournalHeader testID={`${rootTestID}-journal`} {...props.journal} />}
            {renderContents(note.contents, note.contentsLabel)}
            <View testID={`${rootTestID}-body`}>{pane.viewer != null ? props.editor : props.readBody(note.html)}</View>
            {renderBacklinks(note.backlinks, note.backlinksLabel)}
            <Text style={styles.readOnly} testID={`${rootTestID}-readonly`} dataSet={{ print: 'hide' }}>
              {labels.readOnly}
            </Text>
          </>
        )}
      </View>
    </View>
  );
}
