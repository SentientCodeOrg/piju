/**
 * Notes — the container half, and the hardest of the six work surfaces.
 *
 * `NotesView`/`NoteGroup`/`NoteListRow` (Tier A, batch 7b) draw the left
 * column; `NotePane`/`NotesToolbar` (Tier A, batch 7c) draw the
 * right one and the pickers. `App\Services\NotesScreen` already
 * built every sentence, count, date, glyph and href — see
 * `<SCRATCH>/notes-props-contract.md` — so this file moves no data of its own.
 * What is left is everything a Tier A view cannot own, and on this page that is
 * a great deal more than usual:
 *
 *   - Inertia, the app bar and the masthead (`MastHost`, as `Files.tsx`);
 *   - every press on every link this screen draws, which is ONE capture-phase
 *     listener on the screen root and not an `onPress` anywhere;
 *   - two vanilla drag engines over markup React reconciles (`web/noteDrag.ts`);
 *   - the fold, which is React state plus `localStorage`;
 *   - the vanilla rich editor injected into the pane (`web/richEditor.ts`) and
 *     the autosave wired around it (`web/liveSave.ts`, through `web/seams.ts`);
 *   - the keyboard note cursor (`web/noteCursor.ts`);
 *   - the three `window.TASKS_NOTE_*` globals `web/noteMenu.ts` reads;
 *   - and every write, through `web/write.ts`.
 *
 * ⚠️ EVERY LINK ON THIS SCREEN IS ONE CAPTURE-PHASE LISTENER ON THE SCREEN
 * ROOT, AND NO TIER A COMPONENT TAKES AN `onVisit`. `@piju/ui`'s
 * `Pressable.onPress` is declared `onPress?: () => void` and invoked as
 * `() => onPress()` (`packages/ui/primitives.tsx:214, 273, 403`) — it takes NO
 * EVENT — so `web/nav.ts`'s guard, which needs one, cannot be wired to it, and
 * the shape a batch reaches for instead (`onPress={() => go(href)}` beside an
 * `href`) is what page 6 measured as a ⌘-click that opened a new tab AND
 * destroyed the page behind it. So every Tier A control here draws an `href`
 * and no handler at all — a `Pressable` with an `href` renders a real `<a>`, so
 * ⌘-click, middle-click, shift-click and "copy link address" are the browser's
 * and cost nothing — and this file takes the plain left click on the way DOWN.
 *
 * ⚠️ THE SCREEN ROOT, NOT THE LIST ROOT, AND THAT IS THE WHOLE DIFFERENCE
 * BETWEEN A SOFT VISIT AND A DOCUMENT LOAD. The contract said the list's own
 * element; bound there, only a note row is a React destination and the toolbar's
 * pickers, the pinned-only toggle, the clear link, the shelf rename's cancel and
 * every page of the pager fall through to the browser — a full reload of an
 * Inertia page on every filter change and every page turn, which throws away the
 * pane's unsaved prose exactly as `notes.js:422`'s reload did. One listener on
 * the element that contains both columns answers all of them with one rule.
 *
 * Capture phase is not a detail: `PressResponder.onClick` calls
 * `stopPropagation()` unconditionally for every non-disabled `Pressable`
 * between the anchor and the root, so a bubble-phase listener here would never
 * fire. Page 6 measured it as capture 1 / bubble 0.
 *
 * ⚠️ AND WHAT THE LISTENER LEAVES ALONE IS AS LOAD-BEARING AS WHAT IT TAKES.
 * The note's own prose and the rich editor's injected chrome are inside the
 * screen root and are full of anchors this screen did not write — a link a
 * reader typed into a note, the editor's own `[data-rich-do]` controls. A soft
 * visit to a reader's link would be page 5's bug again (`@inertiajs/core@3.7.0`
 * answers a plain 200 with no `X-Inertia` header by opening
 * `#inertia-error-dialog` over the page), so both regions are marked and
 * skipped, along with anything carrying `target` or `download` and anything
 * pointing at another origin.
 *
 * ⚠️ AND THE FOLDER SHARE DIALOG IS OUTSIDE THIS LISTENER ENTIRELY, WHICH IS
 * WHAT KEEPS ITS "OPEN" ANCHOR WORKING. `web/app/notes/FolderShareDialogHost`
 * portals that panel to `<body>` so the list column's scroller cannot cut it
 * off, and this listener is bound to the screen's own `<div>` — a DOM event
 * from a node that is not inside it never arrives here at all. The anchor also
 * carries `target="_blank"`, the escape hatch below, so both defences hold
 * independently; `window.open()` was tried on that control before and
 * navigated the tab the reader was already on.
 *
 * ⚠️ AND `web/drag/engine.ts` SWALLOWS THE CLICK AFTER A DROP, so this
 * listener needs no guard of its own for it: `swallowNextClick()`
 * (`web/drag/helpers.ts:696-707`) binds a one-shot `click` listener on the
 * DOCUMENT in the capture phase, which runs BEFORE this one and calls
 * `stopPropagation()`. A row dropped where it started does not also open.
 *
 * ⚠️ THE PANE'S EDITOR IS A VANILLA ISLAND AND NOTHING BETWEEN IT AND THE PAGE
 * ROOT MAY BE A `Pressable`. `web/rich/editor.ts` binds `document` for `mousedown`
 * (`:5347`, `preventDefault` on `KEEPS_FOCUS` so a toolbar press does not blur
 * the selection) and `click` (`:5353`, routing `[data-rich-do]` to `run()`),
 * both BUBBLE phase — and a `Pressable` anywhere in between stops both,
 * whatever the click's original target was. `NotePane` therefore takes the
 * editor as a `ReactNode` slot and must wrap it in plain `View`s only. Not
 * knowable by reading: open the pane, select a word, press Bold.
 *
 * ⚠️ EVERY WRITE IS `web/write.ts`, EXCEPT THE NOTE'S OWN PROSE, WHICH IS
 * `web/liveSave.ts`. The contract keeps that module (§8) and the reason is not
 * sentiment: it owns the pause, the one-request-at-a-time rule, the
 * byte-measured `keepalive`, the refusal to show a JSON parser's message to a
 * reader, and the two headers (`web/liveSave.ts:212`) that keep a
 * validation failure answering JSON rather than redirecting. Re-implementing
 * that through `post()` would be a second copy of all five. Everything else —
 * both reorders, the pin, the note's bin, the note's own three share writes,
 * and the six folder writes (create, rename, delete, and now publish, re-issue
 * and revoke) — goes
 * through `write.ts`, and `WorkSurfacesWriteWithFetchTest` finds no bare
 * transport call in this file at all — the word it greps for does not appear
 * here, not even in a comment, because that guard matches a file's whole text.
 *
 * ⚠️ NO `window.location.reload()` ON A REFUSED DROP, WHICH IS WHAT
 * `notes.js:422` DID. A full reload on an Inertia page throws away the pane's
 * unsaved editor content — the reader's half-typed note — so a refusal flashes
 * the server's own sentence and re-ASKS instead, which shows the same truth
 * without losing the prose. (`notes.js`'s own `refusedDrop` path was dead code:
 * `save()` returned nothing, so the reload was its entire failure handling.)
 *
 * ⚠️ THE THREE GLOBALS ARE WRITTEN AND THEN PUT BACK. `web/seams.ts`'s rule is
 * "read, never write", and this is the one documented exception the contract
 * makes (§3.10): `web/noteMenu.ts` — layout-loaded, on every document, surviving
 * the flip — reads `TASKS_NOTE_LABELS` at `:124`, `TASKS_NOTE_FOLDERS` at
 * `:257` and `TASKS_NOTE_LABEL_FILTER` at `:557`, and `notes.blade.php` was
 * their only producer. Without them the ⋯ opens with an empty "Move to" and an
 * empty label list on every row on every board. `window.TASKS_SPACE_ID` rides
 * in the same object because the fold's storage key is built from it. They are
 * restored on unmount because an Inertia document does not reload: left set,
 * this board's shelves would be the menu's answer on the next screen, and
 * `web/chrome/quickAddStore.ts` (`web/quickAdd/box.ts` until round 4b-ii,
 * 2026-09-18, deleted it) would go on defaulting new tasks to a board the
 * reader has left.
 */

import { router } from '@inertiajs/react';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import {
  LensNote,
  NotePane as NotePaneView,
  NotesToolbar,
  NotesView,
  type ActivityTab,
  type IdentityCatalogue,
  type JournalHeaderProps,
  type NotePaneShare,
  type NotePaneShareLabels,
  type NotesPickerKey,
  type NoteListRowShape,
  type NoteRowSelect,
} from '@piju/ui/components/app/index';
import { MineBulkBar } from '../../../ui/app/mine/MineBulkBar';
import { buildLabels } from '../../app/mine/useMineSelection';
/**
 * ⚠️ A DEEP IMPORT, AND ONLY BECAUSE THE BARREL IS ANOTHER FILE. All three
 * types belong to the folder share control `NoteGroup.tsx` draws;
 * `resources/js/ui/app/index.ts` is not this batch's file, so it does not
 * re-export them yet. `web/app/home/registry.ts` and
 * `web/app/schedule/DateCellHost.tsx` already reach into `ui/app/` this way.
 * Move both to the barrel import above the moment `index.ts` names them.
 */
import type {
  FolderTreeEntry,
  NoteFolderShareLabels,
  NoteGroupShareForm,
  NoteShareDialogFrame,
} from '@piju/ui/components/app/NoteGroup';
import { embedsAttachmentImage } from '@piju/core/prose/attachmentImages';
import type { HtmlHeading, ProseWire } from '@piju/core/prose/html';
import { depthFirst } from '@piju/core/view/notes';
import type { JournalFacts } from '@piju/core/view/journal';
import { deviceClock } from '@piju/core/when/clock';
import { NoteHistory, useNoteHistory, type NoteHistoryPort, type NoteHistoryVersion } from '@piju/ui/components/app/NoteHistory';
import { NoteTemplates } from '@piju/ui/components/app/NoteTemplates';
import { NoteTemplatesDialog, type TemplateFields } from '../../app/notes/NoteTemplatesDialog';
import { TemplateBodyBox } from '../../app/notes/TemplateBodyBox';
import { NotesPageActions } from '../../app/notes/NotesPageActions';
import { NoteAiPanel, noteAiMenu, useNoteAi, type NoteAiPort } from '@piju/ui/components/app/NoteAiPanel';
import { openPlanWithAi } from '../../app/plan/usePlanWithAiOpen';
import { askPrompt } from '../../chrome/promptStore';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import { MastHost, type AccessWire, type MastWire } from '../../app/board/MastHost';
import { FolderShareDialogHost } from '../../app/notes/FolderShareDialogHost';
import { ViewSwitch } from '../../app/ViewSwitch';
import type { AppScreenProps } from '../../app/types';
import { navigates } from '../../nav';
import { isPlain, isTyping } from '../../keyGuards';
import { DIALOG_OVER_PAGE } from '../../chrome/overlayInert';
import { armNoteDrag, type FolderDrop, type NoteDrop } from '../../noteDrag';
import { loadNoteCursor } from '../../noteCursor';
import { contextFor, renderWithHeadings, toHtml } from '../../prose';
import type { RichEditorLabels, RichEditorSpec } from '@piju/ui/components/app/richEditorSpec';
import { mountNoteEditor } from '../../richEditor';
import { uploadPort } from '../../app/task/taskRichEditor';
import { confirmThen, flash as say, liveSave, noteAct, openNoteMenu, richEditor, type LiveSave } from '../../seams';
import type { NotePresence } from '@piju/core/wire/online';
import { useFlash } from '../../system/useFlash';
import { t } from '../../t';
import { reportContent } from '../../reportContent';
import { post, read, upload } from '../../write';

/* -------------------------------------------------------------- the wire */

/** One word a note wears, as the row and the pane both draw it. */
export interface NoteLabelWire {
  id: number;
  name: string;
  color: string | null;
}

/** One note in the left-hand list — props contract §3.3. */
export interface NoteRowWire {
  id: number;
  title: string;
  snippet: string;
  when: string;
  /** ⚠️ THE BARE NAME, never a sentence — §2. Only the PANE says "Edited by …". */
  editedBy: string | null;
  pinned: boolean;
  /** Readable from the open web — its own publication, or a shared folder. Drives the globe on the row. */
  shared: boolean;
  current: boolean;
  /** ⚠️ THE PAGE'S OWN URL carrying every filter, not `/notes/{id}/open` — §3.3. */
  href: string;
  openHref: string;
  workspace: string | null;
  folderId: number | null;
  offers: string | null;
  draggable: boolean;
  labels: NoteLabelWire[];
}

/** One heading in the list and the notes under it — props contract §3.2. */
export interface NoteGroupWire {
  /**
   * The localStorage fold key.
   *
   * ⚠️ `folder-{id}`, `pinned`, `unfiled` — Blade's own `$groupKey`, which is
   * what the server already ships. The contract's `f{id}` was wrong, and the
   * shape matters character for character: this file stores whatever the server
   * sends under `notes.js`'s own storage key, so a spelling of its own would
   * orphan every reader's existing folds.
   */
  key: string;
  folderId: number | null;
  /** `null` draws no heading, and a group with no heading CANNOT be folded — §6.1. */
  name: string | null;
  glyph: string;
  count: number;
  where: string | null;
  folded: boolean;
  emptyText: string | null;
  /**
   * The GRIP rule: a real shelf, and more than one of them.
   *
   * ⚠️ NOT THE DROP RULE — see `zone`. Collapsing the two left the unfiled
   * bucket and every single-shelf board with no drop target at all.
   */
  draggable: boolean;
  /**
   * "Rows may be dropped here" — `data-notes-zone`/`data-zone-folder`, drawn by
   * `NoteGroup`.
   *
   * ⚠️ TRUE FOR THE UNFILED BUCKET TOO, which can never draw a grip. Blade drew
   * the zone from `$groupDrag` (i.e. `$canDrag`) and the grip from
   * `$groupDrag && $groupFolder && count($folders) > 1`; they are two facts and
   * this is the first of them.
   */
  zone: boolean;
  /**
   * ⚠️ NO `renameHref`, AND THAT IS 7b's ANSWER RATHER THAN A MISSING PROP.
   * Blade's pen was a link to `?rename_folder={id}` and `NoteGroup` opens the
   * inline form in its own state instead, so the round trip that put a heading
   * into a form is gone — one fewer navigation and the same control.
   */
  rename: {
    action: string;
    cancelHref: string;
    value: string;
    label: string;
    nameLabel: string;
    saveLabel: string;
    cancelLabel: string;
  } | null;
  /** `costs` is a LIST, which is what `confirm-dialog.js` takes and what the server sends. */
  deleteForm: { action: string; confirm: string; costs: string[]; label: string } | null;
  /**
   * ⚠️ MAY THIS READER PUBLISH THIS SHELF — `canManageSpace` on the FOLDER's
   * OWN board, which under a `/mine` span is not the screen's board. Always
   * false for the unfiled bucket and the pinned strip, which are not shelves.
   * False draws no control at all rather than one that 403s: publishing is not
   * arranging, exactly as `pane.note.canShare` already has it.
   */
  /** Whether this shelf is on the web — the bare fact, sent to everybody. See `NoteGroupShape`. */
  shared: boolean;
  canShare: boolean;
  /**
   * The publication, or null when this shelf is not published — and null for
   * anybody with `canShare === false`, because it carries the ADDRESS.
   *
   * ⚠️ THE SAME OBJECT `pane.note.share` IS, hence the shared type. Whether a
   * shelf is published reaches everybody who can file a note into it (the
   * globe on each row, the filing select's "· Shared"); the token, the
   * passphrase state and "last opened" reach only a reader who may decide.
   */
  share: NotePaneShare | null;
  /**
   * The three endpoints, finished by the server.
   *
   * ⚠️ NOT COMPOSED HERE, AND THAT IS THIS SCREEN'S OLDEST RULE. The last path
   * this file's Blade ancestor assembled in the browser 404'd on every drop for
   * the life of the feature. (The NOTE panel's own three are still spelled out
   * by hand below — `/notes/${id}/share` and friends. That is older code and
   * not this round's to move; do not copy the shape.)
   */
  shareForm: NoteGroupShareForm | null;
  rows: NoteRowWire[];
  /** D4: the indent, the shelf above, and where "New subfolder" posts (null when no level is left). */
  depth?: number;
  parentId?: number | null;
  subfolderAction?: string | null;
  /** "Shared via parent": public through an ancestor — a badge, no share control. */
  sharedVia?: string | null;
  /** The shelf's foot: "Show N more" and the deeper URL, or at the cap a sentence (`href: null`). */
  more?: { label: string; href: string | null } | null;
}

export interface NotesListWire {
  /** ⚠️ A GROUP, NOT AN ARRAY — it has a heading, a thumbtack, a count and a fold under the key `pinned` (§3.1). */
  pinned: NoteGroupWire | null;
  groups: NoteGroupWire[];
  /** Every shelf in scope, depth-first — what a heading's "Move to…" picks from (D4). */
  folderTree?: FolderTreeEntry[];
  empty: { title: string; hint: string | null } | null;
  /**
   * The drag hint (§5.4) — drawn ONCE, in the toolbar row, by this file's own
   * `Hint`, which is where `notes.blade.php:637-643` draws it (`order: 8`,
   * beside the search). `NotesView` no longer draws a second copy under the
   * list.
   *
   * ⚠️ `show`/`hide` ARE BOTH REQUIRED AND `hint.js` CANNOT WORK WITHOUT THEM.
   * `app.partials.hint` puts `__('app.hint_show')`/`__('app.hint_hide')` on the
   * button as `data-hint-show`/`data-hint-hide`, and the module swaps the
   * accessible name between them rather than comparing the text it is showing,
   * "so neither language nor state can strand it". Without the pair the `?` has
   * no name in either state.
   */
  hint: { key: string; text: string; show: string; hide: string } | null;
}

/**
 * The pane's filing row — a shelf `<select>` plus a free-text "or a new shelf"
 * box, drawn by `NotePane` in BOTH the compose and the edit state.
 *
 * ⚠️ NOT `compose.folders`. That is the span's board-scoped list, offered while
 * a composer is still choosing which board to write on; this is the row every
 * board draws, and without it a note cannot be refiled from the pane and a shelf
 * cannot be made from the composer at all.
 *
 * The container never reads it. It rides through `pane` to `NotePane`, which
 * draws the two controls with `data-note-folder`/`data-note-folder-new`, and the
 * autosave below finds them by those attributes.
 */
export interface NoteFilingWire {
  /** `shared` is set on a folder that is published — see `sharedNote` below. */
  folders: Array<{ id: number; name: string; shared?: boolean; depth?: number }>;
  value: number | null;
  newLabel: string;
  selectLabel: string;
  placeholder: string;
  /**
   * ⚠️ THE EMPTY OPTION'S OWN NAME — `__('app.notes_unfiled')`,
   * `notes.blade.php:895`, AND NOTHING ON THE WIRE CARRIES IT. "Unfiled" is a
   * real answer a reader picks on purpose (it is how a note is taken OFF a
   * shelf), and the first row of this `<select>` is the only control that says
   * so. Declared required so the omission shows here rather than only in a
   * browser: absent, the select opens on a blank line that means something.
   * Reported.
   */
  unfiledLabel: string;
  /**
   * ⚠️ THE WORD BESIDE A FOLDER THAT IS PUBLISHED, and the question asked
   * before a note lands in one. A folder shares as a SET — moving a note into
   * a shared folder makes it public with nobody pressing publish — so the
   * screen says so where the choice is made and asks before it happens. See
   * `NotePublication`.
   */
  sharedNote: string;
  sharedConfirm: string;
}

export interface NoteEditorWire {
  /**
   * ⚠️ THE EDITOR CHROME'S OWN ARGUMENTS, not the note's body — §3.4.
   *
   * ⚠️ PROPS NOW, NOT A RENDERED `markup` STRING. `web/rich/chrome.ts` builds
   * the nodes in the browser; `app.partials.rich-editor` used to render them
   * server-side and ship 500 lines of HTML inside `data-page`.
   */
  chrome: RichEditorSpec;
  /**
   * The forty words the chrome is drawn with —
   * `App\Services\RichEditorChrome::labels()`.
   *
   * ⚠️ NOT `t()`able. Every one of them is a ROOT-group key, which `PijuT`
   * cannot reach — see `resources/js/ui/app/richEditorSpec.ts`.
   */
  labels: RichEditorLabels;
  /** What `seededHtml` is drawn from, with `markdown`: the note's names and links. `null` while composing. */
  prose: ProseWire | null;
  /**
   * What is stored — the note's own Markdown.
   *
   * ⚠️ BOTH HALVES, ALWAYS. `fill(boxId, html, markdown, editable)` takes the
   * rendered HTML and the Markdown behind it, and `notes.blade.php` rendered the
   * hidden textarea OUTSIDE the partial (`:1189`) with this in it: `chrome`
   * carries only the chrome and `prose` only what the HTML is drawn from. Without it
   * the field starts empty until `web/rich/editor.ts` serialises the box back into
   * it — and a save that lands before the first keystroke stores nothing.
   */
  markdown: string;
  /** The shelf `<select>` and the "or a new shelf" box — see `NoteFilingWire`. `null` where the reader cannot write. */
  filing: NoteFilingWire | null;
  boxId: string;
  valueId: string;
  saveUrl: string | null;
  /** `POST /notes/{id}/attachments` for a note that exists (A1); null while one is being written. */
  uploadsUrl?: string | null;
  createUrl: string | null;
  peopleUrl: string;
  linksUrl: string;
  noteUrlTemplate: string;
  deleteUrlTemplate: string;
}

export interface NotePaneWire {
  kind: 'read' | 'edit' | 'compose' | 'pick';
  note: {
    id: number;
    title: string;
    /** The note's Markdown and what its mentions and `[[…]]` point at — drawn by `renderNote()`. */
    body: string;
    prose: ProseWire;
    when: string;
    /** `updated_at` as ISO 8601 — what the presence ping (D5) says this pane holds. */
    updatedAt?: string | null;
    /** D6: the note workspace's AI switches and its board — `NotesScreen` `pane.note.ai`. */
    ai?: { notes: boolean; tasks: boolean; spaceId?: number };
    editedBy: string | null;
    /** The shelf this note is filed on, for the meta line, when it is not being edited. */
    folderName: string | null;
    /** "From «task»" — the note a task grew out of. Already a finished sentence. */
    fromTask: string | null;
    /** Whose filing cabinet this note is in, under a `/mine` span. */
    workspace: string | null;
    pinned: boolean;
    canWrite: boolean;
    /** Somebody else is in the note's workspace, so there may be something to report. */
    canReport?: boolean;
    labels: NoteLabelWire[];
    deleteForm: { action: string; confirm: string };
    pinForm: { action: string; label: string };
    /** What points AT this note — `NoteLinkIndex::backlinksFor()`, already scoped to the reader. */
    backlinks: { kind: string; title: string; url: string }[];
    backlinksLabel: string;
    contentsLabel: string;
    /** The board OWNER — publishing is not arranging. See `NotePublication`. */
    canShare: boolean;
    /** `NoteShareController::payload()`, or null when this note is not shared. */
    share: {
      url: string;
      title: string | null;
      showAuthors: boolean;
      followLinks: boolean;
      locked: boolean;
      lastViewedAt: string | null;
      lastSeenSaid: string | null;
    } | null;
    /**
     * Every word the share panel says. Null wherever `canShare` is false.
     *
     * ⚠️ TYPED AS THE PANEL'S OWN SHAPE rather than as a bag of strings: the
     * server sends a fixed set, `NotePane` reads them by name, and a
     * `Record<string, string>` would let a rename on one side pass the
     * typechecker and reach a reader as an empty label.
     */
    shareLabels: NotePaneShareLabels | null;
  } | null;
  editor: NoteEditorWire | null;
  /** D9: the read-only room box's chrome, on a `read` pane whose document runs a live room; else null. */
  viewer?: Pick<NoteEditorWire, 'chrome' | 'labels' | 'boxId' | 'valueId'> | null;
  /** `data-note-live`'s value — §15.2. */
  live: string | null;
  pick: { title: string; hint: string | null } | null;
  /**
   * The composer's own lock — `notes.js:934`.
   *
   * ⚠️ NOT THE TOP-LEVEL `compose` PROP, which is the span's board and shelf
   * lists. This is one fact about the note being written: once it exists the
   * board picker stands down, because every save after the create goes to
   * `update()`, which ignores the field. `null` outside the composer.
   *
   * `journal` is set when the composer is for a day's note (daily-note plan D1): the create then carries
   * `journal_day` and never a shelf.
   */
  compose: { locked: boolean; journal?: { day: string } | null } | null;
  /** The composer's title field starts with this: a day note is named for its day. `''` or absent for every other. */
  titleDefault?: string;
}

/**
 * `JournalFacts::header()`: a day note's date, arrows, words and facts, finished by the server.
 *
 * ⚠️ A TOP-LEVEL PROP, NOT UNDER `pane`: the server builds it on a first visit and on a partial reload that names
 * it, so the typing pause's `only: ['list', 'pane.note']` never recomputes the day. `null` for every other note.
 */
export interface JournalHeaderWire {
  day: string;
  /** The account's day, `Y-m-d`: what `past` is measured against. Absent on an older server. */
  today?: string;
  longDate: string;
  /** The path of the previous day's door, `/notes/day/Y-m-d`: a redirect to its note or its composer. */
  prev: string;
  next: string;
  labels: {
    prevDay: string;
    nextDay: string;
    priority: string;
    due: string;
    done: string;
    habits: string;
    dayPlan: string;
    emptyPast: string;
    emptyFuture: string;
    /** A habit's state words. Absent on an older server. */
    kept?: string;
    missed?: string;
    skipped?: string;
  };
  facts: JournalFacts;
}

export interface NotesPicker {
  on: boolean;
  glyph: string;
  tooltip: string;
  current: string;
  title: string;
  options: Array<{ href: string; label: string; glyph: string | null; color: string | null; current: boolean }>;
  /** Drops this narrowing alone — the chip's ✕. Absent on the sort picker. */
  clearHref?: string | null;
}

export interface NotesToolbarWire {
  pickers: {
    folder: NotesPicker | null;
    editor: NotesPicker | null;
    label: NotesPicker | null;
    sort: NotesPicker;
  };
  search: {
    action: string;
    value: string;
    hidden: Array<{ name: string; value: string }>;
    placeholder: string;
    label: string;
  };
  pinnedOnly: { on: boolean; href: string; label: string };
  sharedOnly: { on: boolean; href: string; label: string };
  clearHref: string | null;
  labels: { folder: string; editor: string; label: string; sort: string };
}

export interface NotesLabelsWire {
  countChipTitle: string;
  newNote: string;
  /** The import control's own word, and the sentence under it. */
  importNote: string;
  importHint: string;
  newFolder: string;
  folderNamePrompt: string;
  searchPlaceholder: string;
  searchLabel: string;
  clear: string;
  pinnedOnly: string;
  backToList: string;
  readOnly: string;
  pickHint: string;
  refused: string;
  /** `app.note_title` — the heading field's aria-label. */
  titleLabel: string;
  /** `app.note_title_placeholder`. */
  titlePlaceholder: string;
  /**
   * `app.note_delete` — the bin button's own text.
   *
   * ⚠️ `delete` ON BOTH SIDES NOW. The wire's name won and `NotePaneLabels`
   * took it, so nothing is renamed at the call site any more.
   */
  delete: string;
  /** `app.note_menu` — the ⋯'s accessible name. A `null` menuLabel draws no ⋯ at all. */
  noteMenu: string;
  /**
   * `app.note_pinned` — the `title=` a pinned row's thumbtack wears
   * (`note-row.blade.php:83`). The one string of this page's sixty that
   * reached nothing until the round-2 review found it.
   */
  pinnedTitle: string;
  /** `app.note_is_shared` — the globe's tooltip on a row somebody outside can read. */
  sharedTitle: string;
  /** `app.share_folder_confirm` — asked before a drop files a note into a published shelf. */
  sharedConfirm: string;
  /** D4: "Move to…"'s top level, and the question before a folder moves under a published one. */
  folderTopLevel?: string;
  folderMoveConfirm?: string;
  /** `app.js.close_panel` — a picker panel's own ✕, which `toolbar-picker.js` used to inject. */
  closePanel: string;
  /**
   * `app.workspace` — the `<label>` over the composer's board picker, and
   * `app.note_workspace_hint` — the line under it, *"It moves the create, not
   * the note"*.
   *
   * ⚠️ BOTH WERE ON THE WIRE AND REACHED NOTHING (F13). `NotePane` drew bare
   * chips where `notes.blade.php:846-859` names the choice and explains what it
   * does; this file built the pane's `labels` bag out of four keys and dropped
   * these two on the floor.
   */
  workspaceLabel: string;
  workspaceHint: string;
  /** `app.search_pick_filter` / `app.js.board_no_match` — the board picker's own `BoardPanel`, drawn now instead of a flat chip list. */
  workspacePickFilter: string;
  workspaceNoMatch: string;
}

export interface NotesGlobalsWire {
  spaceId: number;
  labels: NoteLabelWire[];
  folders: Array<{ id: number; name: string; depth?: number; shared?: boolean }>;
  labelFilter: boolean;
}

/**
 * `/notes`' own masthead — `NotesScreen::for()`'s `kind: 'notes'` arm. No
 * board identity, no chevron back to a board: `/notes` is a top-level page,
 * the same reasoning `MineMastWire` (`../../app/mine/MineMast` — well,
 * `packages/ui/components/app/mine/MineMast.tsx`) states for `/mine`'s own
 * `kind: 'mine'`.
 */
export interface NotesIndexMastWire {
  kind: 'notes';
  title: string;
}

/** `SpaceMast::for()`'s own `kind: 'board'` — `Mine.tsx`'s identical local alias. */
type BoardMastWire = MastWire & { kind: 'board' };

interface Props extends AppScreenProps {
  /** ⚠️ A UNION, DISCRIMINATED BY `kind` — see `NotesIndexMastWire`'s own docblock. Branch on `mast.kind`, never on whether some key is present. */
  mast: BoardMastWire | NotesIndexMastWire;
  countChip: string;
  totalChip: string | null;
  /**
   * `SpaceTabStrip::for(…, 'notes', …)`. ⚠️ `inertia` is TRUE for 'notes' only once `SpaceTabs::REACT_VIEWS` gains it (7a, contract §9) — flipped without it, every arrival here from Activity or Files full-reloads for ever, silently.
   *
   * ⚠️ `null` UNDER `/notes`. A span has no board views to switch to — no
   * `NotesScreen::for()` call builds a strip for it — so this page draws no
   * `<ViewSwitch>` at all rather than one with nothing worth pressing.
   */
  tabs: { label: string; items: ActivityTab[] } | null;
  lensNote: { text: string; clear: { href: string; label: string } } | null;
  list: NotesListWire;
  pane: NotePaneWire;
  /** A day note's header; absent on an older server and `null` for an ordinary note. */
  journal?: JournalHeaderWire | null;
  /** The shared `reader` prop (`HandleInertiaRequests`): `region.clock` is the RESOLVED `24h|12h`, as `Home.tsx` reads it. */
  reader?: { region?: { clock?: '24h' | '12h' } } | null;
  toolbar: NotesToolbarWire;
  /**
   * ⚠️ `boards[].url` IS THE FINISHED CREATE ENDPOINT for that board
   * (`NotesScreen:344-348`), which is what the composer's first save posts to
   * once a board is chosen — so nothing here composes `/spaces/{id}/notes` the
   * way `notes.js:1000` did.
   *
   * ⚠️ AND `folders` IS THE SPAN'S LIST, `spaceId` AND ALL, which is what makes
   * the pane's shelf `<select>` follow the board picker without a reload:
   * `notes.js:857` HID the options that were not the chosen board's rather than
   * removing them, "because the choice can change without the page reloading",
   * and `pane.editor.filing.folders` is one board's list frozen at render time.
   * The lock itself is `pane.compose.locked`, not a field here.
   */
  compose: {
    boards: Array<{
      id: number;
      name: string;
      url: string;
      /** The heading a grouped picker draws this board under, or `null` for the ungrouped top group. */
      workspace: string | null;
      /** `groupBoards`' own grouping key — `null` groups with every other `workspace: null` row. */
      tenantId: number | null;
      /** The reader's own personal board — drawn first, under no heading. */
      personal: boolean;
    }>;
    /**
     * ⚠️ `shared` IS THE FLAG `pane.editor.filing.folders[]` ALREADY CARRIES,
     * in the same shape, and its absence here was a hole in a warning. A
     * folder shares as a SET, so filing a note into a published shelf is a
     * publication with nobody pressing publish: the pane's own select says
     * "· Shared" beside such a folder and asks before the note lands in one,
     * and the COMPOSER's picker — built from this list under a span — did the
     * same thing in silence. The select below reads `folder.shared` for both
     * lists; without this field TypeScript would let a rename on the server
     * drop it and nothing here would notice.
     */
    folders: Array<{ id: number; name: string; spaceId: number; shared: boolean; depth?: number }>;
  } | null;
  folderForm: { action: string; placeholder: string; submitLabel: string } | null;
  /**
   * The two reorder endpoints and the pin template, said once by the server
   * like every other address on this page.
   *
   * ⚠️ THESE ARE NOT A TIDY-UP: THEY ARE WHAT MAKES DRAG-REORDER WORK FOR THE
   * FIRST TIME. `notes.js:387` built `'/' + window.TASKS_SPACE_ID + '/notes'`
   * and posted `/3/notes/reorder`; the registered routes are
   * `/spaces/{space}/notes/reorder` and `/spaces/{space}/notes/folders/reorder`
   * (`routes/app.php:2349, 2352`) and nothing matches the former. Every drop
   * this product has ever made 404'd and was answered by `notes.js`'s catch-all
   * `window.location.reload()`, which is why a dragged note always sprang back.
   * Neither is optional and neither has a fallback: a path this file composed
   * would be the same guess that has never once saved.
   */
  drag: {
    on: boolean;
    notice: string | null;
    reorderUrl: string;
    folderReorderUrl: string;
  /** `POST` for one note per dropped file — see `NoteImportController`. */
  importUrl: string;
    /**
     * `/notes/__NOTE__/pin` — the "drop to pin" area's write, in
     * `pane.editor.deleteUrlTemplate`'s own `__NOTE__` shape, because the id is
     * not known until a row is dropped. Board-less on purpose: the route is
     * `/notes/{note}/pin` and a note names its own board, which matters under a
     * span where the row dropped may not belong to the board this screen is
     * rooted at.
     */
    pinUrlTemplate: string;
    /** The drop area's own sentence. `null` when the reader cannot drag, and then no area is drawn. */
    pinLabel: string | null;
  };
  globals: NotesGlobalsWire;
  canWrite: boolean;
  spansWorkspaces: boolean;
  labels: NotesLabelsWire;
  /**
   * Every word the folder share panel says, said ONCE for the whole screen.
   *
   * ⚠️ TOP LEVEL ON PURPOSE, and not inside each group: Inertia's `only` names
   * top-level keys, and a board with nine shelves would otherwise carry
   * twenty-seven sentences nine times over. `null` when no heading on this page
   * may be shared — the same rule `pane.note.shareLabels` follows for a reader
   * who may not decide about the open note — and then no heading draws a
   * control.
   *
   * ⚠️ TYPED AS THE PANEL'S OWN SHAPE rather than a bag of strings, for
   * `shareLabels`' own reason: a `Record<string, string>` would let a rename on
   * one side pass the typechecker and reach a reader as an empty label.
   */
  folderShareLabels: NoteFolderShareLabels | null;
  /**
   * "New note" — `$notesQuery(['new' => 1])`, and `null` where the reader cannot
   * write.
   *
   * ⚠️ A LINK AND NOT A BUTTON, WHICH IS WHY IT IS AN ADDRESS AND NOT A
   * CALLBACK. Starting a note is a state of this page with a URL of its own, so
   * it can be sent, opened in a tab and reached with JavaScript switched off —
   * and a URL is the server's to build. ⚠️ AND TOP LEVEL, NOT UNDER `toolbar`:
   * the settled vocabulary puts it beside `backHref`, which is the same kind of
   * fact about the page rather than about the toolbar.
   */
  newNoteHref: string | null;
  /** "From template" (D3): each writable workspace and the create its templates fill. Null where the reader cannot write; absent on an old page. */
  noteTemplates?: Array<{ tenantId: number; createUrl: string; name?: string | null }> | null;
  /**
   * The page without `?note=` — `$notesQuery([])`, the phone's way off an open
   * note.
   *
   * ⚠️ NOT A SHELF'S `rename.cancelHref`. The two are the same string today and
   * are the same string for different reasons; borrowing one meant a board with
   * no shelf to rename had no way back at all.
   */
  backHref: string;
  /**
   * The first thing the server refused, whichever field it was about.
   *
   * ⚠️ EVERY ERROR, NOT ONLY THE `note` KEY — `notes.blade.php:663`'s own
   * correction, now made once on the server as `$errors->first()`. A form
   * request that refuses `body` for being too long puts the message under THAT
   * name, and a page printing one key drew nothing at all: the reader pressed
   * Save on a pasted document, landed back with their text intact and no reason
   * given, and pressing Save again did the same for ever.
   */
  refusal: string | null;
  access?: AccessWire;
  identityCatalogue?: IdentityCatalogue;
}

/* --------------------------------------------------------------- the fold */

/**
 * Where a reader's folded headings are kept.
 *
 * ⚠️ CHARACTER FOR CHARACTER `notes.js:132-134`'s KEY, and that is the whole
 * point of porting it rather than inventing one: every reader already has folds
 * stored under this string, and a key that differs by a dot orphans all of them
 * silently. The board's id comes from `globals.spaceId` because an Inertia page
 * has no Blade tag to write `window.TASKS_SPACE_ID` before this runs.
 */
function storageKey(spaceId: number | string): string {
  return 'app.notes.folded.' + spaceId;
}

/**
 * The group keys a reader has folded, from whatever is in storage.
 *
 * ⚠️ DEFENSIVE, `notes.js:145-158`'s OWN READING. Storage is a string another
 * tab could have written or a reader could have edited; the list must not fail
 * to draw over a fold that could not be read.
 */
function parseFolded(raw: string | null): string[] {
  if (raw === null || raw === '') {
    return [];
  }

  try {
    const parsed: unknown = JSON.parse(raw);

    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

/** The same list with one key added or removed — `notes.js:166-170`. */
function toggled(current: readonly string[], key: string, folded: boolean): string[] {
  const without = current.filter((one) => String(one) !== String(key));

  return folded ? without.concat([String(key)]) : without;
}

/** ⚠️ EVERY READ IN A `try`: a private window throws, and the fold must still work for the session. */
function readFolded(spaceId: number | string): string[] {
  try {
    return parseFolded(window.localStorage.getItem(storageKey(spaceId)));
  } catch {
    // No storage, no memory. Every group stays open, which is the page as it
    // ships.
    return [];
  }
}

/** ⚠️ AND EVERY WRITE: the fold still happened, it just will not survive the reload. */
function writeFolded(spaceId: number | string, keys: readonly string[]): void {
  try {
    window.localStorage.setItem(storageKey(spaceId), JSON.stringify(keys));
  } catch {
    // See above.
  }
}

/**
 * Whether a group is one a reader may fold at all.
 *
 * ⚠️ `notes.js:314-316`'s GUARD, AND IT IS NOT DEFENSIVE PROGRAMMING. The
 * unfiled bucket draws no heading — and therefore no toggle — on a board with
 * no folders, so a fold stored while the board HAD folders once hid every note
 * behind a control that no longer existed, and "the reader's only way out was
 * clearing localStorage".
 */
function canFold(group: NoteGroupWire): boolean {
  return group.name !== null;
}

/* ------------------------------------------------------- the optimistic order */

/**
 * The groups as they stand once a note has been carried to a new place.
 *
 * ⚠️ THE ZONE'S WHOLE ORDER IS THE ANSWER, not an index — `noteIds` is what the
 * destination is drawing, read from the DOM at drop time, and it is also
 * exactly what the POST carries. Reading the two from one array is what stops
 * the screen and the server disagreeing about what just happened.
 *
 * ⚠️ AND THE ROW'S OWN `folderId` MOVES WITH IT, because `web/noteMenu.ts` reads
 * `data-note-shelf` off the row to tick the shelf it is already on.
 */
function applyNoteDrop(groups: NoteGroupWire[], drop: NoteDrop): NoteGroupWire[] {
  const moved = groups.flatMap((group) => group.rows).find((row) => row.id === drop.noteId);

  if (moved === undefined) {
    return groups;
  }

  const landed: NoteRowWire = { ...moved, folderId: drop.folderId };

  return groups.map((group) => {
    const isTarget = group.folderId === drop.folderId;
    const without = group.rows.filter((row) => row.id !== drop.noteId);

    if (!isTarget) {
      return without.length === group.rows.length
        ? group
        : { ...group, rows: without, count: without.length };
    }

    const byId = new Map<number, NoteRowWire>(without.map((row) => [row.id, row]));

    byId.set(landed.id, landed);

    const rows = drop.noteIds
      .map((id) => byId.get(id))
      .filter((row): row is NoteRowWire => row !== undefined);

    // Anything the DOM did not name — a row hidden by a fold, a row another
    // reader's write has just added — keeps its place rather than vanishing.
    const named = new Set(rows.map((row) => row.id));
    const rest = without.filter((row) => !named.has(row.id));

    return { ...group, rows: rows.concat(rest), count: rows.length + rest.length };
  });
}

/** The groups as they stand once a shelf has been carried to a new place. */
export function applyFolderDrop(groups: NoteGroupWire[], drop: FolderDrop): NoteGroupWire[] {
  const shelves = groups.filter((group) => group.folderId !== null);
  const byId = new Map<number, NoteGroupWire>(shelves.map((group) => [group.folderId as number, group]));
  const ordered = drop.folderIds
    .map((id) => byId.get(id))
    .filter((group): group is NoteGroupWire => group !== undefined);

  const named = new Set(ordered.map((group) => group.folderId));
  // ⚠️ SIBLINGS ONLY (D4): a heading dropped among another level's shelves
  // stays under its own parent — the server's rule — so the subtree is
  // re-walked depth-first in the dropped relative order.
  const queue = depthFirst(
    ordered
      .concat(shelves.filter((group) => !named.has(group.folderId)))
      .map((group) => ({ ...group, id: group.folderId as number, parentId: group.parentId ?? null }))
  );

  // ⚠️ THE SHELVES CHANGE PLACES AND NOTHING ELSE DOES. The unfiled bucket is
  // not one of them and keeps the slot the server drew it in.
  let next = 0;

  return groups.map((group) => (group.folderId === null ? group : (queue[next++] ?? group)));
}

/**
 * An array of `{name, value}` as the bag a visit's `data` takes.
 *
 * ⚠️ A REPEATED `name[]` IS AN ARRAY, NOT THE LAST ONE OF THEM.
 * `NotesScreen::searchHidden()` reproduces Blade's own hidden-input loop, which
 * writes ONE INPUT PER VALUE and names each `assignee[]` — and that loop
 * carries a comment naming this exact failure: "a control that loses one is the
 * control that quietly clears a filter" (`notes.blade.php:579-583`). Folded key
 * by key into an object, a board filtered to two assignees came back from a
 * search with one, because the second write to `bag['assignee[]']` overwrote
 * the first.
 *
 * ⚠️ AND THE BRACKETS COME OFF THE KEY WHEN THE VALUE BECOMES AN ARRAY.
 * `@inertiajs/core@3.7.0` serialises an array with its `brackets` default —
 * `key[]=3&key[]=7`, byte for byte what the browser sent for Blade's GET form —
 * so a key that KEPT its own brackets would go out as `key[][]=3` and reach the
 * server under a name nothing reads.
 */
function kept(fields: Array<{ name: string; value: string }>): Record<string, string | string[]> {
  const bag: Record<string, string | string[]> = {};

  for (const field of fields) {
    if (field.name.endsWith('[]')) {
      const name = field.name.slice(0, -2);
      const had = bag[name];

      bag[name] = Array.isArray(had) ? had.concat(field.value) : [field.value];

      continue;
    }

    bag[field.name] = field.value;
  }

  return bag;
}

/** A group with nothing in it the drag engine will lift — `data-note-drag` is drawn off `draggable`. */
function undrag<G extends { draggable: boolean; rows: Array<{ draggable: boolean }> }>(group: G): G {
  return { ...group, draggable: false, rows: group.rows.map((row) => ({ ...row, draggable: false })) };
}

/** A note's own path, out of the server's template. `notes.js:895` — the id is substituted and nothing else is. */
/**
 * The read pane's HTML and its contents list, from the note's Markdown.
 *
 * ⚠️ ONE PASS, THE SERVER'S OLD ONE: the ids the contents list names are the
 * ids the document has, and the prefix is the note's own, so two bodies on one
 * page cannot mint the same id. TWO HEADINGS OR NOTHING — a list over one
 * heading says less than the heading it names.
 */
function renderNote(note: { id: number; body: string; prose: ProseWire }): { html: string; contents: HtmlHeading[] } {
  const { html, headings } = renderWithHeadings(note.body, contextFor(note.prose, { wiki: true, anchorPrefix: 'n' + note.id + '-' }));

  return { html, contents: headings.length < 2 ? [] : headings };
}

function pathFor(template: string, id: number): string {
  return String(template).replace('__NOTE__', String(id));
}

/**
 * An element by id, and ONLY where the pane is the one holding it.
 *
 * ⚠️ THE CONTAINMENT TEST IS NOT BELT AND BRACES. `getElementById` answers with
 * whichever element the document reaches first, and this screen is not the only
 * thing on the page that renders a rich editor: `note-postit.js` opens the same
 * chrome in a floating card. Its ids are per-note today
 * (`tasks-postit-box-{id}`), so nothing collides — but the day one of them is
 * spelled the pane's way, a save would read a box nobody is typing into and
 * store it over the note. Asking the pane instead makes that impossible rather
 * than unlikely.
 */
/** D5's ping: every 10 s while a note is open and the tab visible. */
export const PRESENCE_EVERY = 10000;

/** The later of two ISO instants; null counts as never. */
function later(a: string | null, b: string | null): string | null {
  return a === null || (b !== null && Date.parse(b) > Date.parse(a)) ? b : a;
}

function idIn<T extends HTMLElement>(root: HTMLElement, id: string): T | null {
  const found = document.getElementById(id);

  return found !== null && root.contains(found) ? (found as T) : null;
}

/**
 * Put the caret in a box's editable once the editor has drawn it, and let go of the wait on cleanup.
 *
 * ⚠️ A DAY COMPOSER'S TITLE ALREADY HOLDS THE DATE, and a date typed into a focused field is appended to, so
 * the caret belongs in the body. The box is the editor island's (`mountNoteEditor`), which draws its input
 * synchronously and its engine later, so this watches for a `contenteditable` rather than guessing a moment.
 */
function focusEditable(box: HTMLElement | null): () => void {
  const editable = (): HTMLElement | null => box?.querySelector<HTMLElement>('[contenteditable="true"]') ?? null;

  if (box === null) {
    return () => {};
  }

  const now = editable();

  if (now !== null) {
    now.focus();

    return () => {};
  }

  const watch = new MutationObserver(() => {
    const found = editable();

    if (found !== null) {
      watch.disconnect();
      found.focus();
    }
  });

  watch.observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ['contenteditable'] });

  return () => watch.disconnect();
}

export default function Notes(props: Props): React.ReactElement {
  const {
    title,
    url,
    flash,
    appShell,
    bodyClass,
    mast,
    countChip,
    totalChip,
    tabs,
    lensNote,
    list,
    pane,
    journal = null,
    toolbar,
    compose,
    folderForm,
    drag,
    globals,
    canWrite,
    spansWorkspaces,
    labels,
    folderShareLabels,
    newNoteHref,
    noteTemplates = null,
    backHref,
    refusal,
    access,
    identityCatalogue,
  } = props;

  // These ride through the props object untouched — `inertia.blade.php` and
  // `Shell.tsx` read them, no container does.
  void appShell;
  void bodyClass;
  void spansWorkspaces;

  // ⚠️ `null` ON AN ORDINARY BOARD TAB, NOT A RAIL KEY. Naming nothing lets
  // `chrome/lights.ts`'s path rule light the board's own pin from `url` —
  // `here.keys === null` means "guess from the path", and an explicit `[]`
  // would mean "light nothing", which is not this page's rule. `/mine?view=notes`
  // takes the same answer, exactly as Trash's board tab does — the path rule
  // already reads `/mine` correctly.
  //
  // ⚠️ EXCEPT ON THE READER'S OWN PERSONAL BOARD REACHED BY ITS NUMBERED URL.
  // `?view=notes` reaches this screen from `SpaceController::show()` BEFORE
  // that method's own redirect to `/mine` runs, so `url` stays `/spaces/{id}`
  // — a path the prefix table can only read as Spaces, having no request, no
  // auth and no database to tell one admin's own board from anybody else's.
  // `mast.personalMine` ({@see \App\Models\Space::isPersonalMineTo()}) is the
  // strictly-scoped answer — compared by id against the signed-in reader,
  // never merely `mast.personal` — so this is the one case that DOES name a
  // key, and naming it here is harmless on `/mine?view=notes` too: it is the
  // same answer the path rule already gave there.
  useChrome(url, title, mast.kind === 'board' && mast.personalMine ? 'mine' : null);
  useFlash(flash);

  const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden="true" />;

  /** A React destination — a picker choice, the clear, a page, a row. */
  const visit = useCallback((href: string): void => {
    router.visit(href, { preserveState: true, preserveScroll: true });
  }, []);

  /**
   * A Blade destination.
   *
   * ⚠️ NEVER `router.visit()` FOR ONE, and page 5 shipped the bug that proves
   * it: `@inertiajs/core@3.7.0` answers a plain 200 with no `X-Inertia` header
   * by opening `#inertia-error-dialog` — the destination rendered inside a
   * sandboxed iframe over the page the reader was on.
   */
  const leave = useCallback((href: string): void => {
    window.location.assign(href);
  }, []);

  /**
   * Ask the server for this page again, after a write it answered with JSON.
   *
   * ⚠️ `router.visit`, NEVER `router.reload`. `reload()` forces `async: true`,
   * is uninterruptible, and its `shouldSetPage()` ignores the query string —
   * which on a page whose entire state IS the query is exactly wrong. The
   * repository's own note records this and page 5's contract pinned the shape.
   *
   * ⚠️ AND `preserveUrl`, so a re-ask after a delete does not move the address
   * bar. The server answers a `?note=` that no longer resolves with the pick
   * pane, which is the same thing `note-cursor.js`'s own `reading()` docblock
   * describes and the honest thing to show.
   */
  // A typed search outranks a re-ask: one still waiting will itself fetch the
  // whole page, and one in flight would be interrupted by this visit (and the
  // re-ask carries no `nq`) — so the re-ask waits for it and goes after.
  const pendingSearch = useRef<{ value: string; timer: number } | null>(null);
  const searchFlight = useRef<{ owed: boolean } | null>(null);
  const askAgain = useCallback((only?: string[]): void => {
    if (pendingSearch.current !== null) return;
    if (searchFlight.current !== null) {
      searchFlight.current.owed = true;
      return;
    }

    router.visit(window.location.href, {
      ...(only === undefined ? {} : { only }),
      preserveState: true,
      preserveScroll: true,
      preserveUrl: true,
    });
  }, []);

  /* ------------------------------------------------------------- globals */

  useLayoutEffect(() => {
    const holder = window as unknown as Record<string, unknown>;
    const was = {
      space: holder.TASKS_SPACE_ID,
      labels: holder.TASKS_NOTE_LABELS,
      folders: holder.TASKS_NOTE_FOLDERS,
      filter: holder.TASKS_NOTE_LABEL_FILTER,
    };

    holder.TASKS_SPACE_ID = globals.spaceId;
    holder.TASKS_NOTE_LABELS = globals.labels;
    holder.TASKS_NOTE_FOLDERS = globals.folders;
    holder.TASKS_NOTE_LABEL_FILTER = globals.labelFilter;

    return () => {
      holder.TASKS_SPACE_ID = was.space;
      holder.TASKS_NOTE_LABELS = was.labels;
      holder.TASKS_NOTE_FOLDERS = was.folders;
      holder.TASKS_NOTE_LABEL_FILTER = was.filter;
    };
  }, [globals]);

  /* ---------------------------------------------------------- the cursor */

  // ⚠️ ON MOUNT, NOT ON THE FIRST ARROW. `note-cursor.js` binds `keydown`
  // itself and there is nothing for it to fetch afterwards — the cursor has to
  // be live before the first press, not after it. Neither a write nor a
  // `fetch`, so `WorkSurfacesWriteWithFetchTest` sees no new entry.
  useEffect(() => {
    void loadNoteCursor();
  }, []);

  /* ------------------------------------------------------------ the fold */

  const [folded, setFolded] = useState<string[]>([]);

  // ⚠️ READ IN AN EFFECT, NOT IN `useState`'s INITIALISER. This screen is
  // server-rendered too, and `localStorage` does not exist there; reading it
  // during render would also make the first client render disagree with the
  // markup Inertia's SSR produced. The board's id is a dependency because a
  // visit to another board keeps this container mounted (`preserveState`).
  useEffect(() => {
    setFolded(readFolded(globals.spaceId));
  }, [globals.spaceId]);

  const toggleFold = useCallback(
    (key: string): void => {
      setFolded((was) => {
        const next = toggled(was, key, !was.includes(key));

        writeFolded(globals.spaceId, next);

        return next;
      });
    },
    [globals.spaceId]
  );

  /* ------------------------------------------------- the optimistic order */

  /**
   * The groups as a drop left them, until the server says otherwise.
   *
   * ⚠️ CLEARED BY THE SERVER'S OWN ANSWER. Inertia replaces the props object on
   * every visit, so `list` is a new reference whenever anything has been
   * re-asked for — which is exactly when this optimism has been settled or
   * overruled.
   */
  const [order, setOrder] = useState<NoteGroupWire[] | null>(null);

  useEffect(() => {
    setOrder(null);
  }, [list]);

  const groups = useMemo(
    () =>
      (order ?? list.groups).map((group) => ({
        ...group,
        // ⚠️ AND A STORED KEY FOR A HEADING-LESS GROUP IS IGNORED, not honoured
        // — see `canFold`.
        folded: canFold(group) && folded.includes(group.key),
      })),
    [order, list, folded]
  );

  const pinned = useMemo(
    () =>
      list.pinned === null
        ? null
        : { ...list.pinned, folded: canFold(list.pinned) && folded.includes(list.pinned.key) },
    [list, folded]
  );

  /* ---------------------------------------------------------- the writes */

  /**
   * One write, read honestly, with the server's own sentence on a refusal.
   *
   * ⚠️ `queued` IS A SUCCESS HERE. The outbox fabricates a `202
   * {queued:true}` for two paths only and neither is this screen's, so it
   * cannot arise — but reading it as a refusal would be the one shape that
   * tells a reader their write failed when it is sitting safely in the outbox.
   */
  const write = useCallback(
    async (endpoint: string, body: Record<string, unknown>): Promise<boolean> => {
      const result = await post(endpoint, body);

      if (result.kind === 'ok' || result.kind === 'queued') {
        return true;
      }

      // ⚠️ `labels.refused` IS `app.js.save_failed` ON THE WIRE — `NotesScreen::labels()`
      // maps it to exactly the sentence `notes.js` reached for as `t('save_failed')`,
      // so this is that fallback and not a second string saying the same words.
      say(result.error ?? labels.refused, 'danger');

      return false;
    },
    [labels.refused]
  );

  /**
   * Whether a drag is in flight anywhere on the page.
   *
   * ⚠️ READ OFF `document.body`, NOT PLUMBED THROUGH THE ENGINE.
   * `web/drag/engine.ts` puts `tasks-dragging` on the body when a press
   * becomes a drag (`:1048`) and takes it off when the drag ends (`:767`) —
   * one flag, already maintained for every engine on the page, and the exact
   * fact the pin strip needs. Adding an `onStart`/`onEnd` pair to
   * `web/drag/engine.ts` for this would be a new contract on a module four
   * other surfaces share, to learn something it already publishes.
   *
   * ⚠️ AND IT IS AN OBSERVER RATHER THAN A POINTER LISTENER, because "a press
   * happened" is not "a drag started": `web/drag/helpers.ts` has a movement
   * threshold and a hold timer between the two, and a strip that appeared on
   * every click of a note would be worse than one that never went away.
   */
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const body = document.body;
    const read = (): void => setDragging(body.classList.contains('tasks-dragging'));

    read();

    const watch = new MutationObserver(read);

    watch.observe(body, { attributes: true, attributeFilter: ['class'] });

    return () => watch.disconnect();
  }, []);

  /* ------------------------------------------------------------ the drag */

  /**
   * The list column's own element — the drag engines' container and the shelf
   * engine's zone.
   *
   * ⚠️ FOUND IN THE DOCUMENT, NOT HELD IN A REF, AND THAT IS `NotesView`'s
   * SHAPE RATHER THAN A CHOICE. That component owns the whole two-column
   * layout: the list column is a `@piju/ui` `View` it renders itself, Tier A
   * forwards no refs, and `@piju/ui`'s allowlist has no `ref` to forward. What
   * it carries instead is `dataSet={{ notesList: '' }}` — the attribute three
   * other things need and none of them can take a testID for: the shelf
   * engine's `zoneSelector` (contract §5.2), `note-cursor.js`'s class-less
   * `ROWS`, and `app.css`'s two `[data-note-row]` rules — written into the
   * server-rendered markup, a frame earlier than any effect here could stamp it.
   *
   * ⚠️ AND NOTHING IS STAMPED FROM HERE ANY MORE. `data-notes-list` is
   * `NotesView`'s, `data-notes-zone`/`data-zone-folder` are `NoteGroup`'s, drawn
   * from `group.zone` — the separate fact that says "rows may be dropped here",
   * which is true of the unfiled bucket and of a single-shelf board, neither of
   * which may draw a grip.
   *
   * ⚠️ NO DEPENDENCY ARRAY, ON PURPOSE. The node changes whenever `NotesView`
   * remounts (a visit to another board, an empty list becoming a full one), and
   * there is no prop that reliably says when. The body is one `querySelector`
   * and an identity test, and the `setState` is skipped unless the node actually
   * changed, so this settles in one pass rather than looping.
   */
  const [listRoot, setListRoot] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const found = document.querySelector<HTMLElement>('[data-notes-list]');

    setListRoot((was) => (was === found ? was : found));
  });

  /**
   * Which folders drawn on this page are published, as a set.
   *
   * ⚠️ READ OFF THE HEADINGS, AND IT USED TO BE READ OFF `pane.editor`, WHICH
   * IS WHY THE WARNING BELOW COULD NOT FIRE. The server builds `editor` only
   * while a note is being written or edited (`NotesScreen::pane()`), so with no
   * note open — the ordinary state of this screen, and exactly the state in
   * which somebody drags rows about — `pane.editor` is null, this set was
   * empty, and dragging a note into a published folder asked NOTHING. The
   * filing select's own question was asked and the drag's was not, on the same
   * board, in the same second. `list.groups` is on the wire in every state and
   * carries a share fact for every folder on the page, so the set is derived
   * from the headings the reader is actually dropping onto.
   *
   * ⚠️ `group.share`, AND EXPLICITLY NOT `group.rows[].shared`. A row's own
   * `shared` is true for a note published BY ITSELF as well as for one carried
   * by its shelf (`NotePublication::publicNoteIds()` unions the two), so a
   * folder holding one individually-published note would be read as a
   * published FOLDER and every drop onto it would ask a question that is not
   * true. A warning that fires when nothing is happening is how people learn to
   * click through the one that matters.
   *
   * ⚠️ AND IT READS `group.shared`, NOT `group.share`. The publication object
   * is null for anybody with `canShare === false`, because it carries the
   * address — so a set built from it asked the question of the board's OWNER,
   * who is the one person who already knew, and stayed silent for the editor
   * who may drag a note in without being able to see where it lands. `shared`
   * beside it is the bare fact, sent to everybody, and it is what this reads.
   *
   * ⚠️ `list.groups`, NOT THE OPTIMISTIC `groups` BELOW. The optimistic copy
   * moves rows between shelves after a drop, and this set has to answer the
   * question asked BEFORE the drop is applied.
   */
  const sharedFolders = useMemo((): Set<number> => {
    const shared = new Set<number>();

    list.groups.forEach((group) => {
      if (group.folderId !== null && group.shared) {
        shared.add(group.folderId);
      }
    });

    // ⚠️ THE FILING OPTIONS ARE STILL READ, as a second source and no longer
    // the only one. They are ungated — an editor gets them too — and they name
    // every shelf on the board rather than only the ones this page of the list
    // happens to draw, which under a filter or on page two is not the same set.
    (pane.editor?.filing?.folders ?? []).forEach((folder) => {
      if (folder.shared) {
        shared.add(folder.id);
      }
    });

    return shared;
  }, [list.groups, pane.editor]);

  const onNoteDropped = useCallback(
    (drop: NoteDrop): void => {
      // ⚠️ THE SECOND ROUTE INTO A SHARED FOLDER, and it asks the same
      // question the filing select does. A warning on one of two ways in is a
      // warning somebody routes around without knowing they did — and this is
      // the way that takes one gesture and no reading at all.
      //
      // ⚠️ ASKED BEFORE THE STATE MOVES. `noteDrag.ts` has already put the
      // node back, so declining here means nothing has happened anywhere:
      // no reorder, no request, no row to put back.
      const into = drop.folderId === null ? null : Number(drop.folderId);

      if (into !== null && sharedFolders.has(into)) {
        // ⚠️ AND THE QUESTION HAS TO EXIST, WHICH WAS THE OTHER HALF OF THE
        // SAME BUG. `sharedConfirm` used to reach the browser only inside
        // `pane.editor.filing`, which the server builds only while a note is
        // being written or edited — so the moment this warning began firing
        // with no note open it would have asked with an EMPTY string, and an
        // empty confirm is a dialog with no question in it. It is said at
        // screen level now, ungated, because it is not a fact about the open
        // note: it is what this page says before a drop makes somebody's note
        // public. The filing copy is still read as a fallback, for a payload
        // rendered before that field existed.
        const question = labels.sharedConfirm || pane.editor?.filing?.sharedConfirm || '';

        if (question !== '' && !window.confirm(question)) {
          return;
        }
      }

      // ⚠️ THE NODE IS ALREADY BACK WHERE IT CAME FROM — `web/noteDrag.ts`
      // restored it before calling this, so React's DOM matches React's model
      // and this state change is an ordinary reconciliation rather than a
      // `removeChild` against a node that has left the parent.
      setOrder((was) => applyNoteDrop(was ?? list.groups, drop));

      void write(drag.reorderUrl, { folder_id: drop.folderId, note_ids: drop.noteIds }).then((ok) => {
        if (!ok) {
          askAgain();
        }
      });
    },
    [askAgain, drag.reorderUrl, folderShareLabels, pane.editor, list.groups, sharedFolders, write]
  );


  const onFolderDropped = useCallback(
    (drop: FolderDrop): void => {
      setOrder((was) => applyFolderDrop(was ?? list.groups, drop));

      // ⚠️ RE-ASKED EITHER WAY (D4): the server ranks each shelf among its
      // own siblings, and its answer is the order to draw.
      void write(drag.folderReorderUrl, { folder_ids: drop.folderIds }).then(() => {
        askAgain();
      });
    },
    [askAgain, drag.folderReorderUrl, list.groups, write]
  );

  /**
   * A note dropped on the "drop to pin" area.
   *
   * ⚠️ NO OPTIMISTIC MOVE, AND THAT IS THE DIFFERENCE FROM THE TWO REORDERS
   * ABOVE. Those know where the row landed — the engine reported the whole
   * destination order — so the list can be set straight away and the POST only
   * confirms it. Pinning does not: where a pinned note sits in the strip is the
   * server's own ordering, and the shelf it leaves has to close up behind it.
   * So the write goes first and the answer is asked for, exactly as `onSaved`
   * does after an editor save.
   *
   * ⚠️ `pinned: '1'`, EXPLICITLY, THOUGH THE DEFAULT WOULD DO. `NoteController::
   * pin()` reads `input('pinned', '1')` and writes the state it is given rather
   * than toggling — its own docblock says why — and saying so here is what keeps
   * this call correct on the day somebody adds a "drag out to unpin" area beside
   * it. `noteDrag.ts` has already refused to call this for a row whose
   * `data-pinned` reads `"1"`, so a drop on the strip never costs a round trip
   * for a note that is already at the top.
   */
  const onNotePinned = useCallback(
    (noteId: number): void => {
      void write(pathFor(drag.pinUrlTemplate, noteId), { pinned: '1' }).then((ok) => {
        if (ok) {
          askAgain();
        }
      });
    },
    [askAgain, drag.pinUrlTemplate, write]
  );

  /* -------------------------------------------------------- bulk select */

  // The desktop's `selecting`/`picked`/`bulk()` (`apps/desktop/src/views/Notes.tsx`),
  // looped over the single-note routes `web/noteMenu.ts` posts — each resolves its
  // own row, so tenancy and the write check stay the server's, per note.
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<number>>(() => new Set<number>());
  const [bulkBusy, setBulkBusy] = useState(false);
  // `noteMenu.ts`'s `offers()`: silence is every act, on the board a write lands on — so only where this reader writes.
  const offers = (row: NoteListRowShape, act: string): boolean => (row.offers === null ? canWrite : ` ${row.offers} `.includes(` ${act} `));
  // A pick: a row the reader may delete, drawn — never a folded group's (the desktop's rule).
  const openRows = [pinned, ...groups].flatMap((group) => (group === null || group.folded ? [] : group.rows)).filter((row) => offers(row, 'delete'));
  const reachable = openRows.map((row) => row.id);
  const reachableIds = new Set(reachable);
  // Offered at all only where the reader writes some note — the desktop's `editableBoards.length > 0`.
  const mayPick = canWrite || [pinned, ...groups].some((group) => group?.rows.some((row) => offers(row, 'delete')) === true);
  const pickedRows = openRows.filter((row) => picked.has(row.id));
  // A tick a fold, a page or a re-ask took off screen goes; the mode stays.
  useEffect(() => {
    const on = new Set(reachable);
    setPicked((was) => { const next = new Set([...was].filter((id) => on.has(id))); return next.size === was.size ? was : next; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reachable.join(',')]);
  const exitSelecting = (): void => { setSelecting(false); setPicked(new Set()); };
  // The mode ending hands focus back to the ⋯ it was entered from.
  const wasSelecting = useRef(false);
  useEffect(() => {
    if (wasSelecting.current && !selecting) document.querySelector<HTMLElement>('[data-testid="notes-more-toggle"]')?.focus();
    wasSelecting.current = selecting;
  }, [selecting]);
  const rowSelect: NoteRowSelect | undefined = selecting ? {
    picked: (row) => (reachableIds.has(row.id) ? picked.has(row.id) : null),
    onPick: (row) => {
      if (bulkBusy || !reachableIds.has(row.id)) return;
      setPicked((was) => { const next = new Set(was); if (!next.delete(row.id)) next.add(row.id); return next; });
    },
    label: t('bulk_select_short'),
  } : undefined;

  /** One POST per target, one after another; one sentence, one re-ask; the mode stays on. */
  async function bulk(targets: NoteListRowShape[], send: (row: NoteListRowShape) => [string, Record<string, unknown>], deleting = false): Promise<void> {
    if (bulkBusy || targets.length === 0) return;
    setBulkBusy(true);
    // The pane's pending save lands BEFORE its note is binned, so no later flush writes to it.
    if (deleting && targets.some((row) => row.id === noteId.current)) await live.current?.flush();
    let done = 0;
    let missed = 0;
    let openGone = false;
    const open = Number(new URL(window.location.href).searchParams.get('note'));
    for (const row of targets) {
      const result = await post(...send(row));
      if (result.kind === 'ok' || result.kind === 'queued') { done += 1; if (deleting && row.id === open) openGone = true; }
      else missed += 1;
    }
    setPicked(new Set());
    setBulkBusy(false);
    say(
      missed === 0 ? (deleting ? t('bulk_deleted') : t('bulk_done')).replace(':count', String(done))
        : done === 0 ? t('bulk_none')
          : (deleting ? t('bulk_deleted_partial') : t('bulk_partial')).replace(':done', String(done)).replace(':missed', String(missed)),
      missed === 0 ? 'success' : done === 0 ? 'danger' : 'warning'
    );
    if (!openGone) return askAgain();
    // `noteMenu.ts`'s `leaveDeleted()`: the list without `?note=` naming the note just binned.
    const at = new URL(window.location.href);
    at.searchParams.delete('note');
    router.visit(at.toString(), { preserveState: true, preserveScroll: true });
  }
  const allPinned = pickedRows.length > 0 && pickedRows.every((row) => row.pinned);
  const allPicked = reachable.length > 0 && pickedRows.length === reachable.length;
  const bulkPin = (): void => void bulk(pickedRows.filter((row) => row.pinned === allPinned && offers(row, 'pin')), (row) => [`/notes/${row.id}/pin`, { pinned: allPinned ? '0' : '1' }]);
  // "Move to" offers the write board's shelves (`globals.folders`, the row menu's own list), so every pick must be on it.
  const bulkMovable = pickedRows.length > 0 && pickedRows.every((row) => offers(row, 'move'));
  // Unfiled is `'none'`, not `''`: the bar's picker shows `''` and ignores a pick of what it shows.
  const shelfOptions = [{ value: 'none', label: t('notes_unfiled') }, ...globals.folders.map((one) => ({ value: String(one.id), label: '\u00a0\u00a0\u00a0'.repeat(one.depth ?? 0) + one.name }))];
  const bulkMove = (value: string): void => {
    const into = value === 'none' ? null : Number(value);
    // A public shelf asks first, once — `onNoteDropped`'s own question, off every shelf Move offers, drawn or not.
    if (globals.folders.some((one) => one.id === into && one.shared === true) && labels.sharedConfirm !== '' && !window.confirm(labels.sharedConfirm)) return;
    void bulk(pickedRows.filter((row) => row.folderId !== into), (row) => [`/notes/${row.id}/update`, { folder_id: into }]);
  };
  // To the bin, behind ONE confirmation for the batch.
  const bulkDelete = (): void => confirmThen({
    title: t('notes_bulk_delete_confirm'), danger: true, icon: 'fa-trash',
    onConfirm: () => void bulk(pickedRows, (row) => [`/notes/${row.id}/delete`, {}], true),
  });

  useEffect(() => {
    const root = listRoot;

    if (root === null || !drag.on) {
      return undefined;
    }

    void armNoteDrag(root, { onNoteDropped, onFolderDropped, onNotePinned });

    // ⚠️ NOTHING TO UNBIND, AND THAT IS NOT AN OVERSIGHT. `web/drag/engine.ts`'s
    // `enable()` returns `void` and its five container listeners are anonymous
    // closures it never removes — there is no `disable()` to call. They belong
    // to a DOM node React is about to throw away, and `web/noteDrag.ts` arms one
    // element once through a module-level `WeakSet` precisely so this effect can
    // run again (StrictMode's double invoke, a changed callback) without binding
    // a second engine and posting every drop twice.
    return undefined;
  }, [listRoot, drag.on, onNoteDropped, onFolderDropped, onNotePinned]);

  /* -------------------------------------- every press on every link, and the ⋯ */

  /**
   * Which toolbar panel is open.
   *
   * ⚠️ DECLARED HERE, ABOVE THE LISTENER THAT CLOSES IT, rather than beside
   * the search it belongs to: choosing a picker option is a link press and the
   * one rule below is what answers it, so the state has to exist before the
   * effect that reads it.
   */
  const [openPicker, setOpenPicker] = useState<NotesPickerKey | null>(null);
  const pickerOpen = useRef(false);
  pickerOpen.current = openPicker !== null;


  /**
   * The screen's own root — the element every link this page draws is inside.
   *
   * ⚠️ A REAL REF, WHICH THE LIST ROOT COULD NOT BE. This `<div>` is drawn by
   * this file, not by `@piju/ui`, so there is a node to hold rather than one to
   * go looking for; and it contains the toolbar, the list and the
   * pane alike, which is exactly the difference between one rule for every link
   * and one rule for the rows only.
   */
  const screenRef = useRef<HTMLDivElement | null>(null);

  // `NotePane`'s "shut every open menu" — Share, AI, ⋯ — for the listeners below.
  const paneMenus = useRef<(() => void) | null>(null);

  /**
   * Which shelf's "Show N more" was pressed, and how many rows it drew then:
   * once the deeper answer draws, focus lands on the first new row. A ref the
   * answer reads, because the visit itself is the listener's ordinary one.
   */
  const moreFocus = useRef<{ key: string; firstNew: number; lagging?: boolean; finished?: boolean } | null>(null);

  // ⚠️ EVERY RENDER, NOT ON `list.groups`: the list draws through `order`,
  // which catches up a render later, so the row may not exist yet on the
  // render the answer arrives in. Pending until it does.
  useEffect(() => {
    const want = moreFocus.current;
    const row = want === null ? undefined : list.groups.find((group) => group.key === want.key)?.rows[want.firstNew];
    const target = row === undefined ? null : document.querySelector(`[data-testid="notes-group-row-${row.id}"]`)?.querySelector<HTMLElement>('a[href], [role="checkbox"]');

    if (target == null) {
      // ⚠️ ONE TRY ON THE DRAWN ANSWER, THEN DROPPED, or a later Back or
      // search with a long enough shelf takes the focus. `lagging`: `order`
      // has not caught up, so the try is the next render's.
      if (want !== null) {
        want.lagging = order !== null;
        if (want.finished === true && !want.lagging) moreFocus.current = null;
      }
      return;
    }

    moreFocus.current = null;
    target.focus();
  });

  useEffect(() => {
    const root = screenRef.current;

    if (root === null) {
      return undefined;
    }

    function pressed(event: MouseEvent): void {
      const target = event.target;

      if (!(target instanceof Element)) {
        return;
      }

      // ⚠️ THE ⋯ IS NOT A NAVIGATION. It sits inside the row beside the row's
      // own anchor, and a press on it means "show me what I can do with this
      // note", never "open it".
      if (target.closest('[data-note-menu-open]') !== null) {
        return;
      }

      const anchor = target.closest<HTMLAnchorElement>('a[href]');

      if (anchor === null) {
        return;
      }

      // ⚠️ NOT EVERY ANCHOR UNDER THIS ROOT IS THIS SCREEN'S, AND THE THREE
      // THAT ARE NOT ARE EACH A DIFFERENT KIND OF WRONG TO TAKE.
      //
      // `[data-note-prose]` is the note's own body — whatever a reader typed,
      // pointing anywhere on the web. `[data-testid="notes-editor-host"]` is the
      // rich editor's server-rendered chrome, bound by a vanilla module that
      // reads its own clicks off the document.
      //
      // `[data-view-switch]` is the tab strip, and it is the one that would have
      // broken something real: `ViewSwitch` draws an Inertia `<Link>` for a view
      // that is React and a PLAIN `<a>` for one that is still Blade, precisely
      // because they are not the same journey. Soft-visiting the Blade half is
      // page 5's bug — `@inertiajs/core@3.7.0` answers a 200 with no `X-Inertia`
      // header by opening `#inertia-error-dialog` in a sandboxed iframe over the
      // page the reader was on. The strip carries the attribute, so one
      // selector stands it down and leaves each tab to the rule its own half
      // already applies.
      // ⚠️ EXCEPT A WIKI LINK, WHICH IS OURS AND NOT A READER'S. The region
      // skip below stands down over the whole prose block because the links a
      // reader wrote point anywhere on the web — but `[[Title]]` is minted by
      // `WikiLinkRenderer`, which stamps `class="tasks-wiki"` and
      // `data-wiki-title` on every one, and `TaskMarkdown::SAFE` renders with
      // `html_input: strip`, so a reader cannot write that class by hand. It
      // is the one link in the prose whose destination is this very screen,
      // and letting it full-load threw away the Inertia page, the fold state,
      // the scroll position and any save still in flight — on the navigation
      // this whole feature was built for.
      const wiki = anchor.classList.contains('tasks-wiki') && anchor.hasAttribute('data-wiki-title');

      if (
        !wiki &&
        anchor.closest('[data-note-prose], [data-testid="notes-editor-host"], [data-view-switch]') !== null
      ) {
        return;
      }

      // ⚠️ NO `target`, NO `download` — either one means the reader asked for
      // something other than "replace this page" — and nothing off this origin.
      // `.origin` is the parsed URL resolved against the link's own document, so
      // a relative `href` compares correctly without being resolved by hand.
      if (
        anchor.hasAttribute('target') ||
        anchor.hasAttribute('download') ||
        anchor.origin !== window.location.origin
      ) {
        return;
      }

      // `nav.ts`'s guard, which is `toolbar-picker.js:438`'s own `navigates()`:
      // ⌘/ctrl-click, shift-click, alt-click and a non-primary button are the
      // browser's, and a press somebody has already answered is nobody's.
      if (navigates(event)) {
        return;
      }

      const href = anchor.getAttribute('href');

      if (href === null || href === '' || href.startsWith('#')) {
        return;
      }

      event.preventDefault();

      // ⚠️ WHOEVER STEALS THE CLICK OWNS THE TIDYING. A picker option is an
      // `<a href>` with no press handler of its own, and until this listener
      // existed choosing one was a full document load, which closed the panel by
      // destroying it. A soft visit does not, so the panel would stand open over
      // the answer the reader just asked for — `toolbar-picker.js`'s own rule,
      // which closes on a choice, done here because there is no longer anywhere
      // else it could happen.
      setOpenPicker(null);

      const more = /^notes-group-(.+)-more$/.exec(anchor.getAttribute('data-testid') ?? '');

      if (more !== null) {
        const want = { key: more[1], firstNew: document.querySelector(`[data-testid="notes-group-${more[1]}-body"]`)?.children.length ?? 0 } as NonNullable<typeof moreFocus.current>;
        moreFocus.current = want;
        // Inertia draws the answer (`flushSync`) before `onFinish`, so the
        // effect above has had its try by now — unless `order` still lags.
        router.visit(href, {
          preserveState: true,
          preserveScroll: true,
          onFinish: (answer) => {
            if (moreFocus.current !== want) return;
            if (answer.completed && want.lagging === true) want.finished = true;
            else moreFocus.current = null;
          },
        });
        return;
      }

      visit(href);
    }

    // ⚠️ CAPTURE. See this file's docblock: `PressResponder.onClick` stops
    // propagation for every non-disabled `Pressable` in the path, so the bubble
    // phase never reaches here at all.
    root.addEventListener('click', pressed, true);

    // An open Filter or Sort panel closes on a press anywhere outside the
    // toolbar — Tier A cannot listen to the document. Capture, for the same
    // reason as above: a `Pressable` stops the press on its way up.
    // The note pane's own menus close the same way, outside their toggles.
    function outside(event: PointerEvent): void {
      const at = event.target instanceof Element ? event.target : null;

      if (at?.closest('[data-testid="notes-pickers"]') == null) setOpenPicker(null);
      if (at?.closest('[data-note-pane-menu]') == null) paneMenus.current?.();
    }

    // `/` puts the caret in the search field, unless the reader is typing, a
    // dialog is over the page, or the field is not on screen (a phone's list
    // hides behind an open note) — and only a key that focused is swallowed.
    // Escape shuts an open Filter or Sort panel: WebKit leaves focus on
    // `<body>` after a press, so the panel's own Escape never hears it. An
    // overlay's Escape (`openOverlay`, window capture) has already answered.
    function slash(event: KeyboardEvent): void {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        // One thing per press: an open panel or menu shuts first; bulk select ends only when none was, and never from a field.
        const shut = pickerOpen.current || document.querySelector('[role="menu"]') !== null;
        setOpenPicker(null);
        paneMenus.current?.();
        if (!shut && !isTyping(event.target)) {
          setSelecting(false);
          setPicked(new Set());
        }
        return;
      }

      if (event.key !== '/' || event.defaultPrevented || !isPlain(event) || isTyping(event.target)) {
        return;
      }

      const field = document.querySelector<HTMLElement>('[data-testid="notes-pickers-search"]');

      // ponytail: `checkVisibility` is absent from jsdom and pre-17.4 Safari; there the field counts as shown.
      if (field === null || document.querySelector(DIALOG_OVER_PAGE) !== null || field.checkVisibility?.() === false) {
        return;
      }

      event.preventDefault();
      field.focus();
    }

    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', slash);

    return () => {
      root.removeEventListener('click', pressed, true);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', slash);
    };
  }, [visit]);

  /**
   * A row's ⋯ — page 6's inversion, because a `Pressable` eats its own click.
   *
   * ⚠️ THE ROW HANDS UP AN ID AND NOTHING ELSE, ON PURPOSE: a Tier A row may not
   * measure a DOM node (`TierAStaysPortableTest` refuses the word `HTMLElement`
   * under `ui/`), and `web/noteMenu.ts` wants an element plus a point. The numbers
   * are the module's own — `web/noteMenu.ts:1056` opens at the ⋯'s
   * `getBoundingClientRect()`, `left` and `bottom + 4` — rather than a second
   * opinion about where a menu belongs.
   *
   * ⚠️ AND `openNoteMenu` TAKES THREE ARGUMENTS, not a point object: the two
   * vanilla menus spell the same idea differently and `web/seams.ts` does not
   * tidy that up.
   */
  const onRowMenu = useCallback((id: number): void => {
    // ⚠️ THE LIST, NOT THE DOCUMENT. `data-note-row` is not the list's alone:
    // the quick-search overlay stamps it on its own result items and `NoteRow`
    // draws it for Search, so the document's first match for an id is not
    // necessarily the row that was pressed. Scoped, the answer can only be a row
    // in this list.
    const list = document.querySelector('[data-notes-list]');
    const row = (list ?? document).querySelector(`[data-note-row="${id}"]`);
    const dots = row?.querySelector('[data-note-menu-open]') ?? null;

    if (row === null || dots === null) {
      return;
    }

    const box = dots.getBoundingClientRect();

    openNoteMenu(row, box.left, box.bottom + 4);
  }, []);

  /* ------------------------------------------------ the note's own writes */

  const onPin = useCallback((): void => {
    if (pane.note === null) {
      return;
    }

    // ⚠️ IT POSTS THE STATE IT WANTS, not "the other one": two readers pressing
    // pin at the same moment both mean pinned, and a toggle would make the
    // second an unpin.
    void write(pane.note.pinForm.action, { pinned: pane.note.pinned ? 0 : 1 }).then((ok) => {
      if (ok) {
        askAgain();
      }
    });
  }, [askAgain, pane.note, write]);

  /**
   * The bin, for the note in the pane AND for the note the composer has just
   * brought into existence.
   *
   * ⚠️ THE COMPOSER HAS A BIN TOO, AND IT IS FILLED FROM `deleteUrlTemplate`.
   * `notes.blade.php:960` drew a hidden `<form action="">` and
   * `notes.js:929-932` put the path in and unhid it the moment the create
   * answered — "so a note written by accident can be thrown away without
   * leaving the page". `pane.note` is `null` for the whole composing session
   * (the pane stays `kind: 'compose'`; only `pane.note` is re-asked), so the
   * address comes from the template and the id the create answered with, which
   * is the only place either of them exists.
   *
   * ⚠️ AND THE QUESTION IS THE PANE'S OWN WHEREVER THERE IS ONE. Nothing on the
   * wire carries a delete-confirm sentence for the compose state — reported —
   * so an empty title falls through to `confirm-dialog.js`'s own
   * `t('confirm_title')` rather than asking nothing. In practice the create's
   * re-ask brings `pane.note` back within the same beat, sentence and all.
   */
  const onDeleteNote = useCallback((): void => {
    const note = pane.note;
    // ⚠️ `pane.editor` AND NOT THE `editor` CONST BELOW: this callback is
    // declared above it, and a dependency array is read while the component
    // renders rather than when the callback runs.
    const writing = pane.editor;
    const composed =
      noteId.current === null || writing === null || writing.deleteUrlTemplate === ''
        ? null
        : pathFor(writing.deleteUrlTemplate, noteId.current);
    const action = note?.deleteForm.action ?? composed;

    if (action === null) {
      return;
    }

    confirmThen({
      title: note?.deleteForm.confirm ?? '',
      danger: true,
      icon: 'fa-trash',
      onConfirm: () => {
        void write(action, {}).then((ok) => {
          if (ok) {
            askAgain();
          }
        });
      },
    });
  }, [askAgain, pane.editor, pane.note, write]);

  /**
   * Files chosen for import, as notes.
   *
   * ⚠️ MULTIPART, SO `upload()` RATHER THAN `post()` — and NOT a bare
   * `fetch()`, which is what this reached for first and what
   * `WorkSurfacesWriteWithFetchTest` exists to refuse. Every write on a work
   * surface goes through `web/write.ts`, which is where the CSRF header, the
   * `X-Requested-With` and the queued/offline answers are decided once. The
   * multipart case was already there for the board's icon.
   *
   * ⚠️ AND THE INPUT IS CLEARED AFTERWARDS. Without it, choosing the same file
   * twice in a row fires no `change` at all — the value has not changed — and
   * the second import silently does nothing.
   */
  const onImportFiles = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>): void => {
      const input = event.currentTarget;
      const chosen = Array.from(input.files ?? []);

      if (chosen.length === 0) {
        return;
      }

      const body = new FormData();
      chosen.forEach((file) => body.append('files[]', file));

      // ⚠️ THE ANSWER IS READ, NOT DISCARDED. This used to be
      // `.then(() => askAgain())`: `send()` in `web/write.ts` never rejects —
      // it RESOLVES `{kind:'refused', error}` for a 422 — so dropping a
      // `.png` on the picker reloaded an identical page and told the reader
      // nothing at all, and the file simply appeared not to import. The
      // success sentence went the same way: `NoteImportController::store()`
      // composes it with `trans_choice` precisely so the count is said by the
      // server, per locale, and nothing was drawing it.
      void upload(drag.importUrl, body)
        .then((result) => {
          if (result.kind !== 'ok' && result.kind !== 'queued') {
            say(result.error ?? labels.refused, 'danger');

            return;
          }

          const answer = result.kind === 'ok' ? (result.body as { said?: unknown; made?: unknown } | null) : null;
          const said = answer?.said;

          if (typeof said === 'string' && said !== '') {
            say(said, 'success');
          }

          // ⚠️ THE IMPORTED NOTE OPENS, RATHER THAN THE LIST MERELY RELOADING.
          // Somebody who has just dropped a document in wants to see what
          // arrived — the conversion is the part they cannot predict — and a
          // reload dropped them on the same list with one more row somewhere
          // in it, sorted wherever the current order puts it. With several
          // files it opens the FIRST: the count is already said in the flash,
          // and opening one of them is a better answer than opening none.
          const made = Array.isArray(answer?.made) ? (answer?.made as Array<{ id?: unknown }>) : [];
          const first = made.length === 0 ? null : Number(made[0]?.id);

          if (first !== null && Number.isFinite(first) && first > 0 && backHref !== '') {
            const target = new URL(backHref, window.location.origin);

            target.searchParams.set('note', String(first));
            visit(target.pathname + target.search);

            return;
          }

          askAgain();
        })
        .finally(() => {
          input.value = '';
        });
    },
    [askAgain, backHref, drag.importUrl, labels.refused, visit]
  );

  /* ----------------------------------------------------- sharing a note */

  /**
   * Share this note, or save what is already shared.
   *
   * ⚠️ THE PANEL SENDS THE WHOLE FORM AND THIS SENDS THE WHOLE FORM ON. The
   * endpoint treats an ABSENT passphrase as "leave it alone" and an empty one
   * as nothing — so the key is omitted rather than sent blank, which is the
   * difference between changing a title and silently taking the lock off a
   * page somebody has already sent out.
   */
  const onShareNote = useCallback(
    (options: {
      title: string;
      showAuthors: boolean;
      followLinks: boolean;
      passphrase: string;
      clearPassphrase: boolean;
    }): void => {
      const id = pane.note?.id ?? null;

      if (id === null) {
        return;
      }

      void write(`/notes/${id}/share`, {
        title: options.title,
        show_authors: options.showAuthors,
        follow_links: options.followLinks,
        clear_passphrase: options.clearPassphrase,
        ...(options.passphrase === '' ? {} : { passphrase: options.passphrase }),
      }).then((ok) => {
        if (ok) {
          askAgain();
        }
      });
    },
    [askAgain, pane.note, write]
  );

  /**
   * A new address, killing the one that leaked. Asked about first — it is the
   * only act on the panel that takes something away from people who already
   * have it.
   */
  const onReshareNote = useCallback((): void => {
    const id = pane.note?.id ?? null;
    const words = pane.note?.shareLabels ?? null;

    if (id === null || words === null) {
      return;
    }

    confirmThen({
      title: words.regenerateConfirm ?? '',
      danger: true,
      icon: 'fa-rotate',
      onConfirm: () => {
        void write(`/notes/${id}/share/regenerate`, {}).then((ok) => {
          if (ok) {
            askAgain();
          }
        });
      },
    });
  }, [askAgain, confirmThen, pane.note, write]);

  /** Take it off the web. */
  const onUnshareNote = useCallback((): void => {
    const id = pane.note?.id ?? null;
    const words = pane.note?.shareLabels ?? null;

    if (id === null || words === null) {
      return;
    }

    confirmThen({
      title: words.revokeConfirm ?? '',
      danger: true,
      icon: 'fa-link-slash',
      onConfirm: () => {
        void write(`/notes/${id}/share/delete`, {}).then((ok) => {
          if (ok) {
            askAgain();
          }
        });
      },
    });
  }, [askAgain, confirmThen, pane.note, write]);

  /**
   * The address on the clipboard.
   *
   * ⚠️ IT FAILS SILENTLY AND THAT IS ACCEPTED HERE, because the panel prints
   * the address as selectable text beside this button for exactly that case —
   * an insecure origin, a denied permission, a webview. A thrown promise would
   * be a console error nobody reads about a fallback that already worked.
   */
  const onCopyShare = useCallback((address: string): void => {
    void navigator.clipboard?.writeText(address).catch(() => undefined);
  }, []);


  /* ---------------------------------------------------- the folder writes */

  /**
   * ⚠️ THE ACTION COMES BACK UP WITH THE PRESS, and that is `NoteGroup`'s own
   * arrangement rather than this file's preference: a Tier A heading already
   * holds its group's `rename`/`deleteForm`, so handing the finished URL back
   * saves the container looking the group up again and — more to the point —
   * makes it impossible for the two to disagree about which shelf was pressed.
   */
  const onCreateFolder = useCallback(
    (name: string, action: string): void => {
      if (name.trim() === '') {
        return;
      }

      void write(action, { name: name.trim() }).then((ok) => {
        if (ok) {
          askAgain();
        }
      });
    },
    [askAgain, write]
  );

  /** "New subfolder" (D4): the shelf's own board's create endpoint, with `parent_id`. */
  const onCreateSubfolder = useCallback(
    (parentId: number, name: string, action: string): void => {
      void write(action, { name: name.trim(), parent_id: parentId }).then((ok) => {
        if (ok) {
          askAgain();
        }
      });
    },
    [askAgain, write]
  );

  /**
   * "Move to…" (D4): the update endpoint with `parent_id` (null is the top).
   *
   * ⚠️ A PUBLIC TARGET ASKS FIRST, as filing a note into a shared shelf does:
   * a published folder publishes its subtree, so this move publishes
   * everything under the moved shelf.
   */
  const onMoveFolder = useCallback(
    (folderId: number, parentId: number | null, action: string, intoShared: boolean): void => {
      const go = (): void => {
        void write(action, { parent_id: parentId }).then((ok) => {
          if (ok) {
            askAgain();
          }
        });
      };

      if (intoShared) {
        confirmThen({ title: labels.folderMoveConfirm ?? '', icon: 'fa-globe', onConfirm: go });

        return;
      }

      go();
    },
    [askAgain, labels.folderMoveConfirm, write]
  );

  const onRenameFolder = useCallback(
    (folderId: number, name: string, action: string): void => {
      if (name.trim() === '') {
        return;
      }

      void write(action, { name: name.trim() }).then((ok) => {
        if (ok) {
          askAgain();
        }
      });
    },
    [askAgain, write]
  );

  /* ------------------------------------------------- sharing a whole shelf */

  /**
   * Publish a shelf, or save the settings the publication already has.
   *
   * ⚠️ THE ENDPOINT COMES BACK UP WITH THE PRESS, and this is the one place
   * this file must NOT copy the note handlers above: those still compose
   * `/notes/${id}/share` by hand, which is older code and the shape this
   * screen's oldest rule refuses. `NotesScreen::noteGroup()` ships all three
   * folder addresses finished, `NoteGroup` hands the whole `shareForm` back,
   * and nothing here builds a path.
   *
   * ⚠️ AN ABSENT PASSPHRASE MEANS "LEAVE IT ALONE" AND AN EMPTY ONE MEANS
   * NOTHING — `NoteShareController::store()`'s own `$request->has('passphrase')`
   * branch. The key is omitted rather than sent blank, which is the difference
   * between changing a title and silently taking the lock off a page somebody
   * has already sent out.
   *
   * ⚠️ AND THE ANSWER IS RE-ASKED FOR, `['list']` AND NOT THE WHOLE PAGE. The
   * write answers with the publication, so the heading could update itself —
   * but publishing a SHELF also flips `shared` on every row inside it, which is
   * the globe the list draws, and re-asking is the only thing that keeps the
   * two in step. `folderShareLabels` never changes within a page, so the
   * partial reload is the whole cost.
   */
  const onShareFolder = useCallback(
    (
      folderId: number,
      form: NoteGroupShareForm,
      options: {
        title: string;
        showAuthors: boolean;
        followLinks: boolean;
        passphrase: string;
        clearPassphrase: boolean;
      }
    ): void => {
      void write(form.action, {
        title: options.title,
        show_authors: options.showAuthors,
        follow_links: options.followLinks,
        clear_passphrase: options.clearPassphrase,
        ...(options.passphrase === '' ? {} : { passphrase: options.passphrase }),
      }).then((ok) => {
        if (ok) {
          askAgain(['list']);
        }
      });
    },
    [askAgain, write]
  );

  /**
   * A new address for a shelf, killing the one that leaked.
   *
   * ⚠️ ASKED ABOUT FIRST, with the product's own dialog rather than the
   * browser's — `confirmThen`, exactly as the note's own reshare does. It is
   * one of the two acts on the panel that take something away from people who
   * already hold the address.
   */
  const onReshareFolder = useCallback(
    (folderId: number, form: NoteGroupShareForm): void => {
      const words = folderShareLabels;

      if (words === null) {
        return;
      }

      confirmThen({
        title: words.regenerateConfirm,
        danger: true,
        icon: 'fa-rotate',
        onConfirm: () => {
          void write(form.regenerateUrl, {}).then((ok) => {
            if (ok) {
              askAgain(['list']);
            }
          });
        },
      });
    },
    [askAgain, folderShareLabels, write]
  );

  /**
   * Take a whole shelf off the web.
   *
   * ⚠️ AND THE QUESTION IS THE FOLDER'S OWN, NOT THE NOTE'S.
   * `app.share_folder_revoke_confirm` says what a note's sentence cannot:
   * every note in the shelf comes off the web at once. Sending the note's
   * wording here would understate the act by an entire folder.
   */
  const onUnshareFolder = useCallback(
    (folderId: number, form: NoteGroupShareForm): void => {
      const words = folderShareLabels;

      if (words === null) {
        return;
      }

      confirmThen({
        title: words.revokeConfirm,
        danger: true,
        icon: 'fa-link-slash',
        onConfirm: () => {
          void write(form.revokeUrl, {}).then((ok) => {
            if (ok) {
              askAgain(['list']);
            }
          });
        },
      });
    },
    [askAgain, folderShareLabels, write]
  );

  /**
   * The folder share panel is a DIALOG, and this is the half of it Tier A may
   * not own.
   *
   * ⚠️ IT IS DRAWN OVER THE DOCUMENT BECAUSE THE LIST COLUMN WOULD CUT IT OFF.
   * `NotesView`'s column is `overflow: 'hidden'` with a measured `maxHeight`
   * and is a `ScrollView` above 767px, and react-native-web gives every `View`
   * `z-index: 0` — so a box drawn on a heading in that column is clipped at its
   * edge whatever it is told about layers. `FolderShareDialogHost` portals it
   * to `<body>` with the backdrop, `role="dialog"`, Escape and the focus
   * handling; `NoteGroup` draws only what is inside. Its own docblock has the
   * whole split, and `web/app/task/HoistedPanel.tsx` is the same escape from a
   * different scroller.
   *
   * ⚠️ AND IT IS `useCallback([])`, WHICH IS NOT A MICRO-OPTIMISATION HERE.
   * `NoteGroup` calls this during render; an identity that changed every render
   * would remount the whole dialog on every keystroke in its own title field,
   * losing the caret, the focus and the uncontrolled fields' contents. Nothing
   * from this render is closed over, so `[]` is honest.
   */
  const hostShareDialog = useCallback(
    (frame: NoteShareDialogFrame): React.ReactNode => <FolderShareDialogHost {...frame} />,
    []
  );

  const onDeleteFolder = useCallback(
    (folderId: number, form: { action: string; confirm: string; costs: string | string[] }): void => {
      // ⚠️ A DIFFERENT SENTENCE FROM THE NOTE'S, because it is a different act:
      // throwing a shelf away KEEPS the books. `costs` is the line that says so
      // — a reader who read "delete" and expected the notes to go with it would
      // put them back one at a time.
      confirmThen({
        title: form.confirm,
        // ⚠️ A LIST, WHICH IS WHAT THE SERVER SENDS AND WHAT `confirm-dialog.js`
        // TAKES. The single string is still accepted on the way in because the
        // parameter is what a Tier A component hands over, and a lone sentence
        // wrapped is a dialog that reads correctly rather than one that prints
        // its characters one to a line.
        costs: Array.isArray(form.costs) ? form.costs : [form.costs],
        danger: true,
        icon: 'fa-trash',
        onConfirm: () => {
          void write(form.action, {}).then((ok) => {
            if (ok) {
              askAgain();
            }
          });
        },
      });
    },
    [askAgain, write]
  );

  /* ------------------------------------------------- the search and the pickers */

  const onSearch = useCallback(
    (value: string): void => {
      // ⚠️ THE BROWSER COMPOSES NO URL. `action` is the server's own address and
      // `hidden` is every parameter a typed word must not drop — the board's
      // query, this page's filters, the sort — flattened by the controller
      // exactly as `notes.blade.php` flattened them into hidden inputs.
      // `npage` is deliberately absent from that list: a new search starts at
      // page one.
      //
      // ⚠️ LIVE, SO DEBOUNCED. `NotesToolbar` calls this on every keystroke and
      // again on Enter with the SAME value — a keystroke always changes it — so
      // a repeat of the pending value is the submit, and goes at once.
      // `replace` keeps one history entry per search, not one per letter.
      const go = (): void => {
        pendingSearch.current = null;
        const flight = { owed: false };
        searchFlight.current = flight;
        router.visit(toolbar.search.action, {
          data: { ...kept(toolbar.search.hidden), nq: value },
          preserveState: true,
          preserveScroll: true,
          replace: true,
          onFinish: (visit) => {
            if (searchFlight.current === flight) searchFlight.current = null;
            if (flight.owed && !visit.cancelled && !visit.interrupted) askAgain();
          },
        });
      };
      const pending = pendingSearch.current;

      if (pending !== null) {
        window.clearTimeout(pending.timer);
      }

      if (pending?.value === value) {
        go();
        return;
      }

      pendingSearch.current = { value, timer: window.setTimeout(go, 300) };
    },
    [askAgain, toolbar.search.action, toolbar.search.hidden]
  );

  // A search still waiting when the reader navigates elsewhere, or the screen
  // leaves, is dropped — sent after, it would carry the old filters back over
  // the new ones. A visit that keeps the address (`askAgain`'s re-ask) is not
  // a navigation and leaves it be.
  useEffect(() => {
    const drop = (): void => {
      if (pendingSearch.current !== null) window.clearTimeout(pendingSearch.current.timer);
      pendingSearch.current = null;
    };
    const off = router.on('before', (event) => {
      if (!event.detail.visit.preserveUrl) drop();
    });

    return () => {
      off();
      drop();
    };
  }, []);

  /* ------------------------------------------------- the editor and its autosave */

  const editorHostRef = useRef<HTMLDivElement | null>(null);

  /**
   * The PANE's own element, and every control the autosave binds is inside it.
   *
   * ⚠️ THIS REF IS THE WHOLE OF F1, AND F1 WAS "RENAMING A NOTE DOES NOTHING".
   * `[data-note-title]` is worn by the pane's heading field AND by every list
   * row's title `<Text>` (`NoteListRow:288`, rightly — `note-postit.js`'s
   * `ROW_TITLES` needs it and scopes its own lookup inside `[data-note-row]`),
   * and `NotesView` draws the list column BEFORE the pane. An unscoped
   * `document.querySelector` therefore answered with a row's `<div>` on every
   * board that had a row — measured at 29 of them on `/spaces/3?view=notes` —
   * so `reading()` returned an empty title, the title never differed from
   * `kept`, and no rename was ever posted. In the composer the same `''` left
   * `written()` false and a heading-only note was never created at all. It
   * worked on an empty board, which is what a smoke test opens.
   *
   * ⚠️ A REF AND NOT A `document.querySelector` FOR THE PANE EITHER: the pane's
   * container is a plain `<div>` this file renders itself (Tier A forwards no
   * refs and `@piju/ui`'s allowlist has no `ref` to forward, which is why the
   * LIST is found by attribute above), so there is a node to hold and no reason
   * to look one up. Refs are attached in the commit phase, before any effect
   * here runs.
   */
  const paneRef = useRef<HTMLDivElement | null>(null);

  // ⚠️ KEYED ON `pane.editor` ALONE: a save re-asks `pane.note`, never this, and a
  // new object would re-mount the island under the reader's caret.
  const editor = useMemo(
    () => pane.editor === null ? null : {
      ...pane.editor,
      // ⚠️ THE READ PANE'S OWN PASS (`renderNote`): the contents list is drawn in the
      // edit branch too, and its `#n<id>-slug` links need these ids in the editor.
      // ⚠️ A DAY COMPOSER HAS NO `prose` AND A SEED: the template's body is `markdown`, and an empty
      // `seededHtml` would draw an empty box over a hidden field that holds the template, which the
      // first keystroke would then overwrite. `wiki: {}` is a resolver that resolves nothing, so a
      // `[[…]]` in the template stays a link to a note nobody has written and serialises back as written.
      // A mention in it draws as "@someone" (`unknown`), the composer holding no names; its id round-trips.
      seededHtml: pane.editor.prose === null
        ? pane.editor.markdown === '' ? '' : toHtml(pane.editor.markdown, contextFor({ people: {}, wiki: {}, unknown: t('mention_unknown') }, { wiki: true }))
        : pane.note === null
          ? toHtml(pane.editor.markdown, contextFor(pane.editor.prose, { wiki: true }))
          : renderNote({ id: pane.note.id, body: pane.editor.markdown, prose: pane.editor.prose }).html,
    },
    [pane.editor]
  );

  // D9: a reader who cannot write watches the room in a read-only box. Keyed on `pane.viewer` alone, as `editor` is.
  const viewer = useMemo(
    () => pane.viewer == null || pane.note === null ? null : {
      ...pane.viewer,
      noteId: pane.note.id,
      seededHtml: renderNote(pane.note).html,
      markdown: pane.note.body,
    },
    [pane.viewer]
  );

  /**
   * What the autosave is doing, in the line that says when the note was last
   * touched.
   *
   * ⚠️ REACT STATE, NOT A DOM WRITE. `notes.js:659` wrote `textContent` into
   * `[data-note-state]` because Blade had no other way; `NotePane` takes the
   * sentence as a prop and re-renders, which is what that mutation existed to
   * fake.
   *
   * ⚠️ AND THE TONE TRAVELS WITH IT. `notes.js:659` toggled `is-bad` on the same
   * element in the same breath, and a state line carrying only the words made a
   * failed save read exactly like a saved one — the single worst thing this
   * surface can say. `liveSave.ts` hands `say(message, bad)` both halves; both
   * halves go to `NotePane`.
   */
  const [stateLine, setStateLine] = useState<{ text: string; bad: boolean }>({ text: '', bad: false });

  /**
   * The note this surface is writing, once there is one.
   *
   * ⚠️ A REF AND NOT STATE, because `liveSave.ts` asks for it through closures
   * built once — `url()` is asked on every save precisely because the answer
   * moves exactly once, from `createUrl` to `saveUrl`, and a state read captured
   * at wire time would send the second save to the create and make a second note.
   */
  const noteId = useRef<number | null>(null);

  /** The live-save handle, so a Tier A callback outside the effect can pause on it. */
  const live = useRef<LiveSave | undefined>(undefined);

  /**
   * The box's live room (collaborative-editing plan §4.5, §5.6, P5): while it
   * is `bound`, the autosave sends no body (the room's store writes it), the
   * presence refill writes nothing, and the AI writes into the doc. `fork`: the
   * box left a room holding text the server never had — the next save keeps
   * it as a copy (`fork: true`).
   */
  const room = useRef({ bound: false, fork: false });
  /** The note the pane was drawn for, read when the editor mounts (its effect is keyed on `editor` alone). */
  const paneLive = useRef(pane.live);

  paneLive.current = pane.live;

  /**
   * `window.TasksNotesPane` — the door `web/noteMenu.ts`'s "Open as post-it"
   * comes through for the ONE row its usual gate refuses: the note this pane
   * is editing right now (`TasksNotePostIt.beingEdited()`). Flush what is
   * typed, close the pane (`backHref` is the URL the phone's own "back" link
   * visits — `$notesQuery([])`, this page minus `?note=`), then open it.
   *
   * ⚠️ THE VISIT, NOT A LOCAL STATE FLIP. The pane is `pane.live`, a prop the
   * server sends; nothing here may fabricate "closed" without asking for it.
   *
   * ⚠️ `onSuccess`, THEN TWO ANIMATION FRAMES, before `show()` runs.
   * `beingEdited()` reads `[data-note-live]` off the DOM directly, and a read
   * before React has painted the swapped page still finds the attribute —
   * `show()` would then read the note as still being edited and refuse to
   * open it (its own guard, meant for the opposite order: a post-it already up
   * when the pane opens over it).
   */
  useEffect(() => {
    window.TasksNotesPane = {
      closeThenOpenPostIt(id: number): void {
        const postIt = window.TasksNotePostIt;

        if (postIt === undefined) {
          return;
        }

        if (noteId.current !== id || live.current === undefined) {
          postIt.show(id);

          return;
        }

        void live.current.flush().then(() => {
          router.visit(backHref, {
            preserveState: true,
            preserveScroll: true,
            onSuccess: () => {
              requestAnimationFrame(() => requestAnimationFrame(() => postIt.show(id)));
            },
          });
        });
      },
      // `noteMenu.ts`'s "Select": the mode, with this note picked.
      ...(mayPick ? { select(id: number): void { setSelecting(true); setPicked(new Set([id])); } } : {}),
    };

    return () => { delete window.TasksNotesPane; };
  }, [backHref, mayPick]);

  /**
   * Whether the composer's first save has already happened, on this mount.
   *
   * ⚠️ STATE AND NOT THE REF ABOVE, because the board picker has to be REDRAWN
   * standing down and a ref moves nothing. `compose.locked` is the server's half
   * of the same fact — true for a note that already existed on arrival — and this
   * is the half only the browser can know: a create re-asks for the list, the
   * chips and `pane.note`, and deliberately not for `pane.compose` — a fresh
   * `pane` would re-inject the editor under the caret — so nothing would
   * otherwise tell the picker that the create it just watched has happened.
   *
   * ⚠️ AND IT IS THE GATE ON THE COMPOSER'S BIN TOO. `locked` is true exactly
   * when the note exists — the server's `$selected !== null` on arrival, this
   * flag from the moment the create answers — which is the fact
   * `notes.js:929-932` unhid the hidden delete form on. See `onDeleteNote`.
   */
  const [createdHere, setCreatedHere] = useState(false);

  /**
   * A shelf the server made from the "or a new shelf" box, until a prop carries
   * it — `notes.js:857-878`'s `tookShelf`, which appended an `<option>` by hand
   * and then chose it.
   *
   * ⚠️ THE SELECT IS REACT'S NOW, SO THE OPTION IS STATE AND NOT A `createElement`.
   * Off a `/mine` span the options come from `pane.editor.filing.folders`, and
   * `pane` is the one prop a save may not re-ask for (see the autosave effect),
   * so a shelf just made reaches the control no other way. Under a span
   * `compose.folders` DOES come back — the id is de-duplicated against whatever
   * the props already carry, so the option is never drawn twice.
   */
  const [madeFolders, setMadeFolders] = useState<Array<{ id: number; name: string }>>([]);

  /**
   * The shelf the pane should be holding, once its `<option>` is on the page.
   *
   * ⚠️ TWO STEPS, BECAUSE AN UNCONTROLLED `<select>` CANNOT BE GIVEN A VALUE IT
   * HAS NO OPTION FOR — `select.value = '9'` with no `option[value="9"]` sets
   * `selectedIndex` to −1 and the control goes blank. So the option is put in
   * through React first and the value applied in the effect that follows the
   * render.
   */
  const [folderWanted, setFolderWanted] = useState<string | null>(null);

  /** The id a create or a fork moved this pane onto — `paneForView.live`. */
  const [movedLive, setMovedLive] = useState<string | null>(null);

  /** The read view drawn over the editor while the print dialog is up (D7). */
  const [printing, setPrinting] = useState(false);

  /**
   * History (D2): online reads, a restore after the live save has landed,
   * then a fresh visit so the editor seeds from the restored body and base.
   */
  const historyPort = useMemo<NoteHistoryPort<string>>(() => ({
    list: async (id) => {
      const answer = await read(`/notes/${id}/versions`);

      return answer.kind === 'ok' ? (answer.body.versions as NoteHistoryVersion[]) : [];
    },
    show: async (id, version) => {
      const answer = await read(`/notes/${id}/versions/${version}?prose=1`);

      if (answer.kind !== 'ok') throw new Error('unreadable');

      return toHtml(String(answer.body.body ?? ''), contextFor(answer.body.prose as unknown as ProseWire, { wiki: true }));
    },
    restore: async (id, version) => {
      await live.current?.flush();
      const answer = await post(`/notes/${id}/versions/${version}/restore`, {});

      if (answer.kind !== 'ok') {
        say((answer.kind === 'refused' ? answer.error : null) ?? t('save_failed'), 'danger');

        return false;
      }

      say(t('note_version_restored'), 'success');
      router.visit(window.location.href, { preserveScroll: true });

      return true;
    },
  }), []);
  const noteHistory = useNoteHistory(historyPort);

  /**
   * AI on the note (D6): ask after the live save lands, so the server reads
   * what is on screen. Every answer is a proposal; Insert and Replace are an
   * ordinary body save with the answer's `base`, so a newer write forks and
   * History is the undo.
   */
  const aiPort = useMemo<NoteAiPort>(() => ({
    ask: async (id, kind, mode) => {
      await live.current?.flush();
      const answer = await post(`/notes/${id}/ai/${kind}`, kind === 'rewrite' ? { mode: mode ?? 'improve' } : {});

      if (answer.kind !== 'ok') {
        const said = answer.kind === 'refused' ? answer.body.message : null;

        throw new Error(typeof said === 'string' && said !== '' ? said : t('save_failed'));
      }

      return { text: String(answer.body.text ?? ''), base: String(answer.body.base ?? '') };
    },
  }), []);
  const noteAi = useNoteAi(aiPort);
  const aiSave = async (id: number, text: string, base: string, at: 'top' | 'all'): Promise<boolean> => {
    if (room.current.bound) {
      // ⚠️ IN A ROOM, A LOCAL TRANSACTION (§5.5): it merges with the others' typing and ⌘Z takes it back.
      const detail: { markdown: string; at: 'top' | 'all'; done?: boolean } = { markdown: text, at };

      document.getElementById(editor?.boxId ?? '')?.dispatchEvent(new CustomEvent('prose:write', { detail }));

      // A frozen or demoted box takes no write (collab P8 review N1): not done, said as a failed save.
      if (detail.done !== true) say(t('save_failed'), 'danger');

      return detail.done === true;
    }

    const body = at === 'top' ? text + '\n\n' + base : text;

    await live.current?.flush();
    const answer = await post(`/notes/${id}/update`, { body, base: { body: base } });

    if (answer.kind !== 'ok') {
      say((answer.kind === 'refused' ? answer.error : null) ?? t('save_failed'), 'danger');

      return false;
    }

    if (typeof answer.body.forked_from === 'number' && typeof answer.body.notice === 'string') say(answer.body.notice, 'warning');
    router.visit(window.location.href, { preserveScroll: true });

    return true;
  };
  const aiCopy = (text: string): void => {
    void navigator.clipboard?.writeText(text).then(() => say(t('note_ai_copied'), 'success'), () => undefined);
  };
  /**
   * Plan with AI, seeded with the note's text and its board (needs BOTH switches:
   * it sends the body). An editing pane's own Markdown field, read after the
   * live save — the server's `html` is as old as the last visit; a read pane
   * has no field, and its `html` is the server's current text.
   */
  const aiMakeTasks = async (valueId: string | null, html: string, spaceId: number | undefined): Promise<void> => {
    await live.current?.flush();
    const field = valueId === null ? null : document.getElementById(valueId);
    const text = field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement
      ? field.value
      : new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '';
    openPlanWithAi(spaceId, { text: text.trim(), spaceId });
  };

  /**
   * Note templates (D3): read online when "From template" opens; a pick is the
   * ordinary create with the template's title and body, then the note opens.
   */
  type TemplateRow = { tenantId: number; id: number; name: string; title: string; body: string; html?: string; viewer_can_manage: boolean };
  const [templateRows, setTemplateRows] = useState<TemplateRow[] | null>(null);
  /** The manage modal (`?rich=1`: each body rendered, and the editor's words). */
  const [managing, setManaging] = useState(false);
  const managingRef = useRef(false);
  managingRef.current = managing;
  const [richLabels, setRichLabels] = useState<RichEditorLabels | null>(null);
  const loadTemplates = useCallback((asked = false): void => {
    if (noteTemplates === null) return;
    const rich = asked || managingRef.current;
    void Promise.all(noteTemplates.map(async ({ tenantId }) => {
      const answer = await read(`/notes/templates?tenant_id=${tenantId}${rich ? '&rich=1' : ''}`);
      const rows = answer.kind === 'ok' && Array.isArray(answer.body.templates) ? (answer.body.templates as Omit<TemplateRow, 'tenantId'>[]) : [];
      const labels = answer.kind === 'ok' ? (answer.body.rich as { labels?: RichEditorLabels } | undefined)?.labels : undefined;
      return { labels, rows: rows.map((row) => ({ ...row, tenantId })) };
    })).then((all) => {
      setTemplateRows(all.flatMap((one) => one.rows));
      const labels = all.find((one) => one.labels !== undefined)?.labels;
      if (labels !== undefined) setRichLabels(labels);
    });
  }, [noteTemplates]);
  const manageTemplates = (): void => { setManaging(true); loadTemplates(true); };
  const saveTemplate = async (row: { key: string }, fields: Partial<TemplateFields>): Promise<boolean> => {
    const one = templateAt(row.key);
    if (one === undefined) return false;
    const answer = await post(`/notes/templates/${one.id}/update`, { ...fields });
    // A held write (`queued`) is taken, not refused: the dialog goes back to the list.
    if (answer.kind !== 'queued' && refused(answer)) return false;
    say(t('note_template_updated'), 'success');
    loadTemplates();
    return true;
  };
  const refused = (answer: { kind: string; error?: string | null }): boolean => {
    if (answer.kind === 'ok') return false;
    say((answer.kind === 'refused' ? answer.error : null) ?? t('save_failed'), 'danger');
    return true;
  };
  const templateAt = (key: string): TemplateRow | undefined => templateRows?.find((row) => `${row.tenantId}:${row.id}` === key);
  const fromTemplate = (key: string): void => {
    const one = templateAt(key);
    const target = noteTemplates?.find((where) => where.tenantId === one?.tenantId);
    if (one === undefined || target === undefined) return;
    void post(target.createUrl, { title: one.title, body: one.body, client_token: crypto.randomUUID() }).then((answer) => {
      if (refused(answer) || answer.kind !== 'ok') return;
      const made = Number(answer.body.note_id);
      if (!Number.isInteger(made) || made <= 0 || backHref === '') return askAgain();
      const at = new URL(backHref, window.location.origin);
      at.searchParams.set('note', String(made));
      visit(at.pathname + at.search);
    });
  };
  const renameTemplate = (key: string): void => {
    const one = templateAt(key);
    if (one === undefined) return;
    void askPrompt({ title: t('note_template_rename'), label: t('note_template_name'), value: one.name, confirm: t('rename'), maxlength: 120, icon: 'fa-pen' }).then(async (name) => {
      if (typeof name !== 'string' || name === '' || refused(await post(`/notes/templates/${one.id}/update`, { name }))) return;
      loadTemplates();
    });
  };
  const deleteTemplate = (key: string): void => {
    const one = templateAt(key);
    if (one === undefined) return;
    confirmThen({
      title: t('note_template_confirm_delete'), confirm: t('delete'), icon: 'fa-trash', danger: true,
      onConfirm: () => { void post(`/notes/templates/${one.id}/delete`, {}).then((answer) => { if (!refused(answer)) loadTemplates(); }); },
    });
  };
  /** "Save as template…": the live save lands first, so the server copies what is on screen. */
  const saveAsTemplate = (noteId: number, title: string): void => {
    void askPrompt({ title: t('note_save_as_template'), body: t('note_template_visible_hint'), label: t('note_template_name'), value: title, confirm: t('prompt_go'), maxlength: 120, icon: 'fa-copy' }).then(async (name) => {
      if (typeof name !== 'string' || name === '') return;
      // A save that did not land is said, and the template is not cut from text the server never got.
      try { await live.current?.flush(); } catch { say(t('save_failed'), 'danger'); return; }
      if (refused(await post('/notes/templates', { note_id: noteId, name }))) return;
      say(t('note_template_saved'), 'success');
      loadTemplates();
    });
  };

  /**
   * Duplicate, move to another space, or convert to a task — `web/noteMenu.ts`'s
   * own three, so the row menu and the editor's ⋯ are one implementation. The
   * live save lands first, as it does for a template, so the server copies or
   * converts what is on screen; the space picker opens under the ⋯.
   */
  const noteActFlushed = (verb: 'duplicate' | 'space' | 'task', id: number): void => {
    const toggle = document.querySelector('[data-testid="note-pane-more-toggle"]')?.getBoundingClientRect();
    // A save that did not land is said, and the act does not run on text the server never got.
    void (live.current?.flush() ?? Promise.resolve()).then(
      () => noteAct(verb, id, toggle?.left ?? 0, (toggle?.bottom ?? 0) + 4),
      () => say(t('save_failed'), 'danger'),
    );
  };

  /** Which board a create lands on, under a `/mine` span. */
  const boards = useMemo(() => compose?.boards ?? [], [compose]);

  /**
   * The same list, where `createsAt()` reads it.
   *
   * ⚠️ A REF SO THE AUTOSAVE EFFECT DOES NOT DEPEND ON IT, AND THAT IS NOT
   * TIDINESS. `boards` is derived from `compose`, and `compose` is one of the
   * props a save RE-ASKS for the moment the reader makes a shelf from the "or a
   * new shelf" box. Named as a dependency, that re-ask tore the live-save down
   * and wired a fresh one — which re-reads `noteId` from `pane.live`, still
   * `null` in a composer, and mints a new `client_token`. The next pause would
   * then post a CREATE for a note that already existed and leave the reader
   * with two. The effect must re-run for a genuinely different editor and for
   * nothing else.
   */
  const boardsRef = useRef(boards);

  useEffect(() => {
    boardsRef.current = boards;
  }, [boards]);

  /**
   * The pane as `NotePane` reads it, with the two halves of `compose.locked`
   * joined.
   *
   * ⚠️ THE SERVER'S ANSWER IS ONLY EVER THE ARRIVAL. It says "this note already
   * exists"; it cannot say "and one has just been created under your hand", and
   * that is exactly the moment the board picker has to stand down — a create
   * re-asks for `pane.note` and never for `pane.compose`, so nothing else on
   * this page would ever tell it.
   */
  const paneForView = useMemo(
    () => ({
      ...pane,
      editor,
      viewer: printing ? null : pane.viewer,
      note: pane.note === null ? null : { ...pane.note, ...renderNote(pane.note) },
      // ⚠️ PRINT DRAWS THE READ VIEW (D7) — see `onPrint`.
      kind: printing ? ('read' as const) : pane.kind,
      // ⚠️ THE NOTE THIS PANE NOW WRITES TO. A create or a fork moves `noteId`
      // and re-asks only `list` and `pane.note`, so `pane.live` still names the
      // original — and `[data-note-live]` is what `TasksNotePostIt.beingEdited()`
      // reads to keep a post-it from opening beside the pane.
      live: movedLive ?? pane.live,
      compose: pane.compose === null ? null : { ...pane.compose, locked: pane.compose.locked || createdHere },
    }),
    [pane, editor, createdHere, movedLive, printing]
  );

  /**
   * The server's header as the pane draws it.
   *
   * ⚠️ `past` IS THE ACCOUNT'S DAY (`journal.today`), the browser's only for a server that sends none: the
   * device's zone can differ from the one the day was cut in. The arrows are plain links to the server's
   * redirects (`/notes/day/…`), which the screen's own click rule takes as soft visits.
   */
  const journalHeader = useMemo((): JournalHeaderProps | null => journal === null ? null : {
    longDate: journal.longDate,
    prev: { label: journal.labels.prevDay, href: journal.prev },
    next: { label: journal.labels.nextDay, href: journal.next },
    facts: journal.facts,
    labels: {
      priority: journal.labels.priority,
      due: journal.labels.due,
      done: journal.labels.done,
      habits: journal.labels.habits,
      dayPlan: journal.labels.dayPlan,
      emptyPast: journal.labels.emptyPast,
      emptyFuture: journal.labels.emptyFuture,
      kept: journal.labels.kept ?? '',
      missed: journal.labels.missed ?? '',
      skipped: journal.labels.skipped ?? '',
    },
    past: journal.day < (journal.today ?? deviceClock().today()),
    clock: props.reader?.region?.clock ?? '24h',
  }, [journal, props.reader?.region?.clock]);

  // D9: a watching box that never joined a room (no ticket) is the classic read pane: the ~10 s refresh
  // hands it the new text. In a room `fill` leaves the document alone (C3).
  useEffect(() => {
    if (viewer !== null && !printing && pane.note !== null) {
      richEditor()?.fill(viewer.boxId, paneForView.note?.html ?? '', pane.note.body, false);
    }
  }, [viewer, printing, pane.note?.body]);

  const [board, setBoard] = useState<number | null>(boards[0]?.id ?? null);
  const boardRef = useRef<number | null>(board);

  /**
   * Where the `/` picker asks, which the composer's board picker moves.
   *
   * ⚠️ A COMPOSED PATH, AND IT IS `notes.js:986`'s OWN LINE PORTED. The `/` menu
   * offers ONE board's tasks and notes; left alone it would go on offering the
   * board the page opened on, and a link to a task nobody on the new board can
   * see reads as broken. `compose.boards[].url` is not used for it because §3.6
   * never says what that URL is — see the report.
   *
   * ⚠️ A REF, SO THE ISLAND READS IT AT LOOKUP TIME. `mountNoteEditor` binds once
   * per note; the board can change between that binding and the keystroke.
   */
  const linksUrl = useRef<string>(editor?.linksUrl ?? '');

  useEffect(() => {
    linksUrl.current = editor?.linksUrl ?? '';
  }, [editor]);

  const onSelectBoard = useCallback(
    (boardId: number): void => {
      setBoard(boardId);
      boardRef.current = boardId;

      // ⚠️ AND THE `/` PICKER, which offers ONE board's tasks and notes: left
      // alone it would go on offering the board the page opened on, and a link
      // to a task nobody on the new board can see is a link that reads as
      // broken. The `@` list is not moved — it is the reader's own personal
      // board in every workspace this picker offers.
      //
      // ⚠️ THE ONE PATH THIS FILE COMPOSES, AND IT IS `notes.js:986`'s OWN LINE.
      // `compose.boards[].url` is the CREATE endpoint, not the lookup one, and
      // nothing on the wire carries a per-board `linksUrl`. Reported.
      linksUrl.current = '/spaces/' + boardId + '/notes/link-options';
    },
    []
  );

  /**
   * The editor island: the server's own chrome, injected and bound.
   *
   * ⚠️ A LAYOUT EFFECT AND A RENDER PROP, because `NotePane` draws a HOLE
   * (`editorHost`) rather than the editor: Tier A may not name `document`. This
   * host is a plain `<div>` and every ancestor of it up to the page root is a
   * `View` — see this file's own docblock on `web/rich/editor.ts`'s two
   * bubble-phase document listeners.
   */
  useLayoutEffect(() => {
    const host = editorHostRef.current;

    if (host === null) {
      return undefined;
    }

    if (editor === null) {
      // D9: nothing to write, so a read-only box on the room, unless the read view is being printed.
      room.current = { bound: false, fork: false };

      return viewer === null || printing ? undefined : mountNoteEditor(host, { ...viewer, editable: false });
    }

    // ⚠️ THE ISLAND OWNS ITS OWN INJECTION — see `web/richEditor.ts`. React never
    // touches these children, so the cleanup unwires the markup it actually
    // wired rather than a fresh copy React has already swapped in.
    const roomId = paneLive.current === null ? null : Number(paneLive.current);

    room.current = { bound: false, fork: false };

    return mountNoteEditor(host, {
      chrome: editor.chrome,
      labels: editor.labels,
      seededHtml: editor.seededHtml,
      markdown: editor.markdown,
      boxId: editor.boxId,
      valueId: editor.valueId,
      peopleUrl: editor.peopleUrl,
      linksUrl: () => linksUrl.current,
      upload: editor.uploadsUrl ? uploadPort(editor.uploadsUrl, (message) => say(message, 'danger')) : undefined,
      ...(roomId === null || !(roomId > 0) ? {} : { noteId: roomId }),
    });
    // `printing` unmounts the host and draws it again: mount into the new one.
  }, [editor, viewer, printing]);

  /**
   * The autosave, and the ten listeners `notes.js` hung around it.
   *
   * ⚠️ THE SET, NOT THE IDEA (contract §8). Two of them are Enter handlers that
   * `preventDefault()` — there is no form here, so Enter is free to mean "done
   * with the heading" — and the folder-name field's `input → schedule` is the
   * one without which a typed shelf name survives no unload.
   *
   * ⚠️ THE CONTROLS ARE FOUND IN THE PANE, NOT HANDED DOWN, AND THAT IS THE
   * ONE PLACE THIS FILE REACHES INTO ANOTHER BATCH'S MARKUP — deliberately, and
   * by ATTRIBUTE rather than by testID wherever the vanilla had one. `NotePane`
   * draws the heading as a `@piju/ui` `TextInput` wearing `data-note-title` and
   * the filing row's two controls wearing `data-note-folder` and
   * `data-note-folder-new`: the same three names `notes.js` bound, so this is a
   * port of its listener set rather than a fresh set of selectors. An
   * uncontrolled input can be read and written through the node
   * react-native-web renders, which is what makes the heading's `blur`
   * write-back possible at all.
   *
   * ⚠️ IN THE PANE — `document` IS NOT A SCOPE ON THIS SCREEN. `notes.js` could
   * ask the document because Blade's list row drew its title with a CLASS
   * (`.tasks-notes-row-title`) and only the pane's field wore the attribute.
   * The React row wears the attribute too, so the document's first
   * `[data-note-title]` is a row's — see `paneRef`, and see F1. Every selector
   * below is asked of the pane's own subtree for that reason, and the two ids
   * go through `idIn()`, which answers only for a node the pane contains.
   */
  useEffect(() => {
    // ⚠️ WHILE PRINTING THE PANE IS THE READ VIEW: nothing to wire, and the
    // controls drawn again afterwards are new nodes, wired by the re-run.
    if (editor === null || printing) {
      return undefined;
    }

    // ⚠️ A FRESH EDITOR IS A FRESH COMPOSER. This effect re-runs only when
    // `pane.editor` or `pane.live` actually change — no save re-asks for `pane`
    // and `boards` is read through a ref rather than named here — so resetting
    // stands the board picker back up for a genuinely new note and never for the
    // one that has just been made.
    // ⚠️ AND THE SHELF THE LAST NOTE MADE GOES WITH IT — an option carried over
    // would offer this note a shelf from a board it may not be on. The
    // functional form so an already-empty list is the SAME array and this does
    // not cost a render on every editor.
    setCreatedHere(false);
    setMovedLive(null);
    setMadeFolders((was) => (was.length === 0 ? was : []));
    setFolderWanted(null);

    const paneNode = paneRef.current;

    if (paneNode === null) {
      return undefined;
    }

    // ⚠️ THE ATTRIBUTE, NOT A testID, AND THE PANE, NOT THE DOCUMENT.
    // `TextInput` forwards `dataSet`, so the heading wears `data-note-title`
    // itself — `notes.js`'s own selector, unchanged across the flip — but so
    // does every row's title, so the subtree is what makes it the right one.
    const titleField = paneNode.querySelector<HTMLInputElement>('[data-note-title]');
    const bodyField = idIn<HTMLTextAreaElement>(paneNode, editor.valueId);
    // The filing row — `.tasks-note-filing`, drawn by `NotePane` from
    // `pane.editor.filing` in both the compose and the edit state. Both controls
    // are found by the attributes `notes.js` bound, inside the pane for the
    // reason the heading is.
    //
    // ⚠️ A DAY NOTE IS FILED BY THE SERVER, so its composer binds neither control: `folder_id` and `folder_new`
    // are never sent, whatever else might be on the page.
    const journalDay = pane.compose?.journal?.day ?? null;
    const folderField = journalDay !== null ? null : paneNode.querySelector<HTMLSelectElement>('[data-note-folder]');
    const folderNew = journalDay !== null ? null : paneNode.querySelector<HTMLInputElement>('[data-note-folder-new]');

    noteId.current = pane.live === null ? null : Number(pane.live);

    // ⚠️ NaN IS NOT null, AND EVERY TEST BELOW ASKS `=== null`. A pane whose id
    // will not parse would take the UPDATE branch for a note it cannot name:
    // `becomeNote()` could never run and the URL would read `/notes/NaN/update`.
    if (pane.live !== null && !(Number.isInteger(noteId.current) && (noteId.current ?? 0) > 0)) {
      return undefined;
    }

    /**
     * The note THIS run writes, and whether this run has been let go.
     *
     * ⚠️ `noteId` IS THE PAGE'S, `current` IS THE RUN'S. An arrow is a soft visit that re-runs this effect; the
     * cleanup flushes and stops, but a save already in the air answers later, and its `onSaved` must not
     * move the NEW page's `noteId`, its address or its data. A retired run keeps its own id (a follow-up it
     * queued still belongs to the note it created) and touches nothing else.
     */
    let current = noteId.current;
    let retired = false;

    /**
     * A key identifying ONE create attempt.
     *
     * ⚠️ MINTED HERE AND NOT IN THE MARKUP. A token rendered by the server is
     * re-used by the Back button and by a bfcache restore, which would answer a
     * genuinely new note with the one written before it.
     */
    const token =
      pane.live !== null
        ? null
        : typeof window.crypto?.randomUUID === 'function'
          ? window.crypto.randomUUID()
          : 'n-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);

    /**
     * A reconciliation that is OWED, not "the last title the server sent" —
     * `notes.js:633`. The only way the field and the database can disagree is a
     * heading CLEARED to nothing, which the service stores as the product's word
     * for an untitled note, and which cannot be written back while the caret is
     * in the field.
     */
    let owedTitle: string | null = null;

    /**
     * What the controls say right now.
     *
     * ⚠️ `folder_id` IS OMITTED WHERE THERE IS NO CONTROL, NOT SENT EMPTY. An
     * empty select means "Unfiled" and `shape()` turns it into `null` — the
     * right answer where the reader can see the control and chose it, and a
     * silent unfiling on the first keystroke where they cannot. The row is drawn
     * whenever `pane.editor.filing` is non-null, so the two states line up; the
     * guard stays because they are two facts and not one.
     */
    const reading = (): Record<string, unknown> => ({
      title: titleField?.value ?? '',
      // ⚠️ NO BODY WHILE THE BOX IS IN A ROOM (§5.6 item 5): the room's store writes it; the title still saves.
      ...(room.current.bound ? {} : { body: bodyField?.value ?? '' }),
      ...(folderField === null ? {} : { folder_id: folderField.value }),
    });

    const written = (): boolean => {
      const now = reading();

      return String(now.title ?? '').trim() !== '' || String(now.body ?? '').trim() !== '';
    };

    /**
     * The shape the endpoint wants — `notes.js:192`'s `wireShape`.
     *
     * ⚠️ THE EMPTY SELECT IS `null`, NOT `''`. "Unfiled" is a real answer and has
     * to survive as one; an empty string would reach an `integer` rule and lean
     * on `ConvertEmptyStringsToNull` to mean the same thing, which is a
     * middleware away from silently becoming a validation failure.
     */
    const shape = (moved: Record<string, unknown>): Record<string, unknown> => {
      const payload: Record<string, unknown> = {};

      for (const key of Object.keys(moved)) {
        if (key === 'folder_id') {
          payload.folder_id = moved.folder_id === '' ? null : Number(moved.folder_id);

          continue;
        }

        payload[key] = moved[key];
      }

      return payload;
    };

    /**
     * Where a note that does not exist yet is created — asked at save time, never
     * captured, because the picker may be moved after the page loaded and before
     * anything is typed, which is the whole point of it.
     *
     * ⚠️ THE BOARD'S OWN `url`, NOT A PATH BUILT HERE. `notes.js:1000` composed
     * `'/spaces/' + chosen + '/notes'`; `compose.boards[].url` is that endpoint
     * already finished by the server (`NotesScreen:344-348`), so nothing under
     * `resources/js/` builds it.
     */
    const createsAt = (): string =>
      boardsRef.current.find((one) => one.id === boardRef.current)?.url ?? editor.createUrl ?? '';

    /**
     * Take on the note the first save brought into existence — `notes.js:911`.
     *
     * ⚠️ `replaceState`, NOT `pushState`, AND NOT AN INERTIA VISIT. Arriving at
     * "write a note" and pressing Back should return where the reader came FROM,
     * not to an empty composer whose token is spent — `?new=1` in the history is
     * exactly the entry that would re-open one. And a visit would take the caret,
     * the undo history and whatever was typed while the request was in the air.
     *
     * ⚠️ THE EXISTING `history.state` IS CARRIED OVER, which `notes.js` had no
     * reason to do and this page does: Inertia keeps the page object in it, and
     * replacing it with `{}` would leave the Back button with nothing to restore.
     */
    const becomeNote = (answer: Record<string, unknown>): void => {
      const id = Number(answer.note_id);

      current = id;

      if (retired) {
        return;
      }

      noteId.current = id;
      setMovedLive(String(id));

      // ⚠️ AND THE BOARD PICKER STANDS DOWN — `notes.js:934`. Every save after
      // this one goes to `update()`, which ignores the board field, so a picker
      // that still moves is a control that silently does nothing.
      setCreatedHere(true);

      // ⚠️ AND THE ADDRESS BAR MOVES FIRST, BEFORE THE RE-ASK BELOW READS IT.
      // `askAgain()` visits `window.location.href`, so the order is what makes
      // the server answer about the note that now exists rather than about the
      // empty composer it was a moment ago.
      if (editor.noteUrlTemplate !== '') {
        window.history.replaceState(window.history.state, '', pathFor(editor.noteUrlTemplate, id));
      }
    };

    /**
     * Take on a shelf the server has just made — `notes.js:857-878`'s `tookShelf`.
     *
     * ⚠️ THE NEW ID, NOT THE ONE THE SELECT IS STILL SHOWING. `settle()` records
     * what the server is known to hold, and settling the OLD value left the pane
     * believing the note was still on the shelf it had been moved off: the next
     * pause would read no change, and a reader who moved it again would post the
     * stale id and put it back. The select is then given the same value, which is
     * `tookShelf`'s own last line.
     */
    const tookShelf = (answer: Record<string, unknown>): void => {
      const id = typeof answer.folder_id === 'number' ? answer.folder_id : null;

      if (id === null) {
        // The box named nothing the server could file this on. Settle what the
        // control is actually holding, which is what it held before.
        live.current?.settle('folder_id', folderField?.value ?? '');

        return;
      }

      const name = typeof answer.folder_name === 'string' ? answer.folder_name : String(id);

      setMadeFolders((was) => (was.some((one) => one.id === id) ? was : was.concat({ id, name })));
      setFolderWanted(String(id));
    };

    const wired = liveSave({
      // ⚠️ THE SERVER'S `saveUrl` ONLY WHILE THIS IS STILL THE NOTE IT WAS
      // DRAWN FOR — a fork moves `noteId` to the copy, and the next save goes there.
      url: () =>
        current === null
          ? createsAt()
          : editor.saveUrl !== null && String(current) === pane.live
            ? editor.saveUrl
            : '/notes/' + current + '/update',
      reading,
      shape,
      // ⚠️ THE BODY THIS EDITOR LAST KNEW THE SERVER HELD — a stale one forks
      // the writer's text into a copy rather than overwriting (D2).
      baseOf: ['body'],
      gone: 'note_gone_kept',
      // ⚠️ `words` OR THE LINE UNDER THE NOTE READS `saving`. The option's own
      // default returns the key it was given (`liveSave.ts:324`), which is the
      // right default for a module that must never invent English — but it means
      // a caller that leaves it out prints `saving`, `saved`, `save_failed` at
      // the reader, in every locale including this one. The vanilla post-it path
      // has always passed `PijuT` here (`web/notePostIt/index.ts:1352`); this screen was
      // ported without it, so the state line has been showing keys since the
      // flip. All three are in the `js` group of all three locales.
      words: t,
      say: (message: string, bad: boolean) => {
        if (!retired) {
          setStateLine({ text: message, bad });
        }
      },
      intent: () => {
        // ⚠️ A ROOM LEFT WITH TEXT THE SERVER NEVER HAD (§4.5): it goes as a copy, whatever the base says.
        const keep = room.current.fork ? { fork: true } : null;
        // ⚠️ A NEW SHELF IS NOT A CHANGED FIELD, it is a thing to MAKE, so it is
        // asked for whenever the box holds anything — but never out of an empty
        // composer, which would post a CREATE carrying no title and no prose and
        // leave an untitled empty note behind it.
        const naming = folderNew?.value.trim() ?? '';

        if (naming === '' || (current === null && !written())) {
          return keep;
        }

        return { ...keep, folder_new: naming };
      },
      // ⚠️ A RIDER AND NOT AN INTENT: the token has to reach the create, but it is
      // never itself a reason to save.
      // `journal_day` rides the create only, like the token: the server files the note on that day.
      rider: () => (current !== null || token === null ? null : { client_token: token, ...(journalDay === null ? {} : { journal_day: journalDay }) }),
      onSaved: (answer, sent) => {
        /**
         * What this save has made stale, as one visit.
         *
         * ⚠️ THE LIST, ON EVERY SAVE AND NOT ONLY ON A CREATE. `notes.js:693`'s
         * `relabel()` rewrote every current row's heading, snippet, date and
         * editor on every pause, and its own comment says why: a row whose
         * title is today's and whose date is last week's is "the page
         * disagreeing with itself". The list is React's now, so the honest
         * spelling of that repaint is to ask the server for it.
         *
         * ⚠️ AND `pane.note`, WHICH IS THE NARROW HALF OF `pane` AND NOT `pane`.
         * `notes.js:1085-1093` wrote `edited_by`/`edited_when` into the meta
         * line by hand, and without it Marco edits a note Anna last touched, the
         * save succeeds, and the line goes on reading "Last edited by Anna" over
         * Marco's prose. `pane` ITSELF may never be re-asked while somebody is
         * typing — a fresh `pane.editor.chrome` re-builds the editor under the
         * caret and a fresh `pane.editor.markdown` re-seeds the hidden field —
         * so the path is named down to the one branch that has gone stale.
         * Inertia deep-merges a dotted `only` (`@inertiajs/core@3.7.0`'s
         * `nestedTopKeys`, `inertiajs/inertia-laravel@v3.3.3`'s
         * `PropsResolver::leadsToOnly()`), so `pane.editor` and `pane.live` come
         * back as the very same objects and this effect does not re-run.
         */
        const wanted = new Set<string>(['list', 'pane.note']);

        // ⚠️ FIRST, BEFORE ANYTHING ELSE READS `current`. A create, or a fork:
        // somebody else's save landed first, the note kept theirs and this text
        // is now a copy (`forked_from`), which the editor follows.
        const forked = typeof answer.forked_from === 'number';

        if ((current === null || forked) && typeof answer.note_id === 'number' && answer.note_id > 0) {
          becomeNote(answer);

          // The board is one note fuller than it was when the chips were drawn.
          wanted.add('countChip');
          wanted.add('totalChip');
        }

        // ⚠️ A LATE ANSWER TO A RUN THAT HAS BEEN LET GO: the page it was drawn for is gone, and what follows
        // would rewrite the new page's address and re-ask it about the old note.
        if (retired) {
          return;
        }

        room.current.fork = false;

        // ⚠️ A DAY NOTE THAT ALREADY EXISTED: the server answered the live note and wrote none of what was
        // posted, yet `liveSave` has recorded it as saved, so nothing would be outstanding. What the server
        // holds is unknown, so the baseline goes back to the seed and the typed text is sent again as a
        // `base`d update of that note, which forks to "(x's version)" if it differs.
        if (answer.existing === true) {
          live.current?.settle('body', editor.markdown);
          void live.current?.flush();
        }

        if (forked && typeof answer.notice === 'string') {
          say(answer.notice, 'warning');
        }

        // ⚠️ A FORK IS NAMED AS THE COPY, under the caret or not —
        // `web/notePostIt/index.ts`'s own fork branch. The heading and what the
        // wire believes the server holds both move, or the next pause re-sends
        // the original's name over the copy's.
        if (forked && typeof answer.title === 'string' && titleField !== null) {
          titleField.value = answer.title;
          live.current?.settle('title', answer.title);
          owedTitle = null;
        }

        if (folderNew !== null && folderNew.value.trim() !== '') {
          folderNew.value = '';
          tookShelf(answer);
          // Under a `/mine` span the shelf list the composer offers is
          // `compose.folders`, which the server can now name properly — the
          // option `tookShelf` put in stands until it arrives and is then
          // de-duplicated against it.
          wanted.add('compose');
        }

        if (typeof answer.title === 'string' && titleField !== null) {
          if (titleField !== document.activeElement && titleField.value !== answer.title) {
            // ⚠️ THE FIELD IS ONLY CORRECTED WHEN NOBODY IS IN IT — rewriting a
            // heading under somebody's caret moves it.
            titleField.value = answer.title;
            live.current?.settle('title', answer.title);
            owedTitle = null;
          } else if (
            titleField === document.activeElement &&
            String(sent.title ?? '').trim() === '' &&
            Object.prototype.hasOwnProperty.call(sent, 'title') &&
            answer.title !== ''
          ) {
            // Cleared to nothing, and the server named it. The caret is still
            // here, so the correction waits for it to leave.
            owedTitle = answer.title;
          }
        }

        // ⚠️ ONE VISIT, LAST, AND AFTER `becomeNote()` HAS MOVED THE ADDRESS.
        // `askAgain()` asks about `window.location.href`, and a create rewrites
        // it; asked before, the server would answer about the composer that has
        // just stopped existing.
        askAgain([...wanted]);
      },
    });

    live.current = wired;

    if (wired === undefined) {
      // ⚠️ NO HELPER, NO AUTOSAVE — and the surface still works. The pane is
      // server-rendered prose in a box, which stays perfectly readable. A page
      // that does less, never a page that lies about having saved.
      return undefined;
    }

    const off: Array<() => void> = [];
    const on = (node: EventTarget | null, name: string, handler: EventListener): void => {
      if (node === null) {
        return;
      }

      node.addEventListener(name, handler);
      off.push(() => node.removeEventListener(name, handler));
    };

    // The rich editor's own box, which `richEditor.ts` injected into the host
    // inside this pane. Asked of the pane for the reason every lookup above is.
    const box = idIn(paneNode, editor.boxId);

    // A day composer opens with the date in its title: the first keystroke belongs in the body.
    if (pane.kind === 'compose' && (pane.titleDefault ?? '') !== '') {
      off.push(focusEditable(box));
    }

    // The prose. ⚠️ TWO SIGNALS, AND THEY DO DIFFERENT WORK. `web/rich/editor.ts`
    // mirrors the box into the textarea on every keystroke and fires `change`
    // when the caret leaves it — so `change` is "saved because you left" and the
    // debounce is "saved because you paused". Without the second, a long note is
    // one browser crash away from nothing.
    on(bodyField, 'change', () => wired.flush());
    on(box, 'input', () => wired.schedule());
    // The live room (P5, `proseEditor/types.ts` `RoomPort`): bound, the body is the room's;
    // left, the server's last word is the base and text it never had goes as a copy.
    on(box, 'prose:room', (event) => {
      const { bound, stored, keep, unloading } = (event as CustomEvent<{ bound: boolean; stored?: string; keep?: boolean; unloading?: boolean }>).detail;

      room.current = { bound, fork: keep === true };

      if (!bound) {
        // ⚠️ NOTHING TO KEEP, NO BODY (P5 review 2): the field says the room's text, which Node has and
        // stores on its own debounce; sent from here it lands as an outside write ahead of the room.
        wired.settle('body', keep === true ? stored ?? '' : bodyField?.value ?? stored ?? '');

        if (keep === true) {
          // At unload, as the unload write: `keepalive` where it fits (§4.5).
          void wired.flush(unloading === true);
        }
      }
    });
    // What the room stored is what the server holds: the presence ping adopts it.
    on(box, 'prose:stored', (event) => wired.settle('body', (event as CustomEvent<{ markdown: string }>).detail.markdown));

    on(titleField, 'change', () => wired.flush());
    on(titleField, 'input', () => wired.schedule());
    on(titleField, 'blur', () => {
      // ⚠️ THE OTHER HALF OF THE WRITE-BACK, and it only ever fires on a field
      // that is still blank. Without the correction the heading read as empty
      // while the list beside it said "Untitled note".
      if (owedTitle !== null && titleField !== null && titleField.value.trim() === '') {
        titleField.value = owedTitle;
        wired.settle('title', owedTitle);
      }

      owedTitle = null;
    });
    on(titleField, 'keydown', (event) => {
      // ⚠️ ENTER DOES NOT SUBMIT ANYTHING — there is no form here — so it is free
      // to mean what it looks like it means: done with the heading.
      if ((event as KeyboardEvent).key === 'Enter') {
        event.preventDefault();
        wired.flush();
      }
    });

    // The shelf. Picking one is a decision, not a pause: it saves at once.
    //
    // ⚠️ AND A SHARED FOLDER ASKS FIRST. Filing a note into a published folder
    // publishes the note — a folder shares as a SET — so this is the one
    // filing choice that has a consequence outside the workspace, and it is
    // confirmed before the save rather than announced after it. Declining puts
    // the select back where it was and saves nothing, which is why the old
    // value is captured before the question is asked: `confirm()` is
    // synchronous, but the select has ALREADY changed by the time `change`
    // fires, so there is nothing to read afterwards.
    let filedIn = folderField?.value ?? '';

    on(folderField, 'change', () => {
      const chosen = folderField?.value ?? '';
      const option = folderField?.selectedOptions?.[0] ?? null;

      if (option !== null && option.hasAttribute('data-shared') && chosen !== filedIn) {
        if (!window.confirm(labels.sharedConfirm || editor.filing?.sharedConfirm || '')) {
          if (folderField !== null) {
            folderField.value = filedIn;
          }

          return;
        }
      }

      filedIn = chosen;
      wired.flush();
    });

    on(folderNew, 'change', () => wired.flush());
    // ⚠️ AND ON EVERY KEYSTROKE TOO, which the other controls get from the box's
    // own `input`. Without it a folder name typed and never committed was the one
    // thing on this pane that no pause and no unload flush could see.
    on(folderNew, 'input', () => wired.schedule());
    on(folderNew, 'keydown', (event) => {
      if ((event as KeyboardEvent).key === 'Enter') {
        event.preventDefault();
        wired.flush();
      }
    });

    return () => {
      retired = true;

      for (const remove of off) {
        remove();
      }

      // ⚠️ FLUSH, THEN LET GO — `web/notePostIt/index.ts:1399-1405`'s own order. `wire()`
      // hangs a `beforeunload` listener off the window that nothing else can take
      // back, and on an Inertia page the composer is opened and left over and over
      // without the document ever loading again.
      wired.flush();
      wired.stop();
      live.current = undefined;
    };
    // ⚠️ `boards` IS NOT NAMED HERE, AND THAT IS DELIBERATE — see `boardsRef`.
    // It is derived from `compose`, which a shelf's own save re-asks for; named,
    // the re-ask would tear this wire down, re-read `noteId` from `pane.live`
    // (still `null` in a composer) and mint a second `client_token`, so the
    // pause after making a shelf would create the note a second time.
  }, [askAgain, editor, pane.live, printing]);

  /**
   * The shelf the server just made, taken on by the `<select>` — `tookShelf`'s
   * second step.
   *
   * ⚠️ AFTER THE RENDER THAT DREW THE OPTION, WHICH IS WHY THIS IS AN EFFECT AND
   * NOT TWO LINES INSIDE `onSaved`. `select.value = '9'` with no
   * `option[value="9"]` blanks the control, and the option arrives through
   * `madeFolders`, which is React state.
   *
   * ⚠️ AND THE NODE IS FOUND AGAIN RATHER THAN CLOSED OVER, because this runs on
   * a render the autosave effect did not: the select is the same element (React
   * reconciles it in place — nothing here changes its `key`), so `liveSave.ts`'s
   * captured `folderField` and this one are one node, which is what makes
   * `settle()` and the `change` listener agree about what is on screen.
   */
  useEffect(() => {
    if (folderWanted === null) {
      return;
    }

    const select = paneRef.current?.querySelector<HTMLSelectElement>('[data-note-folder]') ?? null;

    if (select === null) {
      setFolderWanted(null);

      return;
    }

    if (select.querySelector(`option[value="${folderWanted}"]`) === null) {
      // Not drawn yet. `madeFolders` is a dependency, so the render that brings
      // the option runs this again.
      return;
    }

    select.value = folderWanted;
    live.current?.settle('folder_id', folderWanted);
    setFolderWanted(null);
  }, [folderWanted, madeFolders]);

  /**
   * Presence and fresh text (D5 of the notes bigger-items plan): every 10 s
   * while a note is open and the tab visible, say whether its box has focus
   * and ask whether it was saved since. A box already holding that text (its
   * own save, here or on another device) adopts `updated_at`; a clean,
   * unfocused one takes the text in place; a focused or dirty one keeps what
   * it holds and says so — a dirty one's next save forks, losing nothing.
   */
  const [editors, setEditors] = useState<string[]>([]);
  const presenceNote = (pane.kind === 'read' || pane.kind === 'edit') && pane.note !== null && pane.note.id > 0 ? pane.note.id : null;
  const editorNow = useRef(editor);
  editorNow.current = editor;
  // The newest `updated_at` this pane holds: the page's own, or one adopted from a ping.
  const seen = useRef<{ id: number | null; at: string | null }>({ id: null, at: null });
  if (seen.current.id !== presenceNote) seen.current = { id: presenceNote, at: null };
  seen.current.at = later(seen.current.at, pane.note?.updatedAt ?? null);

  useEffect(() => {
    if (presenceNote === null) {
      return undefined;
    }

    let gone = false;
    let last = 0;
    // The `updated_at` a held box was told about: asked from while it stays held, so the text is fetched once, when it can be taken.
    let heldAt: string | null = null;
    let said = false;

    /** The box as it stands — asked again after every wait. */
    const look = () => {
      const paneNode = paneRef.current;
      const writing = editorNow.current;
      const titleField = paneNode?.querySelector<HTMLInputElement>('[data-note-title]') ?? null;
      const bodyField = paneNode != null && writing !== null ? idIn<HTMLTextAreaElement>(paneNode, writing.valueId) : null;
      const box = paneNode != null && writing !== null ? idIn(paneNode, writing.boxId) : null;
      const focused = document.activeElement !== null && (document.activeElement === titleField || (box?.contains(document.activeElement) ?? false));
      // What the autosave has not yet seen land: typed and waiting, or in flight.
      const wired = live.current;
      const dirty = wired !== undefined && titleField !== null && bodyField !== null
        && (String(wired.kept.title) !== titleField.value || String(wired.kept.body) !== bodyField.value);

      return { writing, titleField, bodyField, focused, dirty, wired };
    };

    const quiet = (): void => {
      heldAt = null;
      if (said) {
        said = false;
        setStateLine({ text: '', bad: false });
      }
    };

    const ping = async (): Promise<void> => {
      if (document.visibilityState !== 'visible') {
        return;
      }

      last = Date.now();
      const before = look();
      const since = heldAt !== null && (before.focused || before.dirty) ? heldAt : seen.current.at;
      const result = await post(`/notes/${presenceNote}/presence?prose=1`, { editing: before.focused, since });

      if (gone || result.kind !== 'ok') {
        return;
      }

      const answer = result.body as unknown as NotePresence & { prose?: ProseWire };

      setEditors(answer.editors.map((one) => t('note_editing_now', { name: one.name })));

      // ⚠️ A BOUND BOX TAKES NOTHING FROM HERE (§5.6 item 2): the room is the text. The ping stays for the chip.
      if (room.current.bound) {
        seen.current.at = later(seen.current.at, answer.updated_at);

        return;
      }

      if (typeof answer.body !== 'string') {
        if (heldAt === null) {
          seen.current.at = later(seen.current.at, answer.updated_at);
        }

        return;
      }

      const { writing, titleField, bodyField, focused, dirty, wired } = look();

      // Already what this box holds — this reader's own save, here or on another device: adopt it, reload nothing.
      const holds = writing !== null && bodyField !== null
        && (answer.body === bodyField.value || answer.body === String(wired?.kept.body))
        && (titleField === null || answer.title === undefined || answer.title === titleField.value || answer.title === String(wired?.kept.title));

      if (holds) {
        seen.current.at = later(seen.current.at, answer.updated_at);
        quiet();

        return;
      }

      const rich = richEditor();

      if (focused || dirty || (writing !== null && (rich === undefined || bodyField === null))) {
        heldAt = answer.updated_at;
        said = true;
        // Typed: the save forks into a copy. Only in the box: it simply updates on leaving.
        setStateLine({
          text: !dirty ? t('note_changed_idle')
            : answer.updated_by_name ? t('note_changed_elsewhere', { name: answer.updated_by_name }) : t('note_changed_elsewhere_anon'),
          bad: dirty,
        });

        return;
      }

      // ⚠️ NO `prose`, NO FILL: an emptied box over a field that keeps the body would
      // save the empty note over the real one on the next keystroke.
      if (writing !== null && bodyField !== null && answer.prose !== undefined) {
        rich?.fill(writing.boxId, toHtml(answer.body, contextFor(answer.prose, { wiki: true })), answer.body, true);
        wired?.settle('body', answer.body);
      }

      if (titleField !== null && typeof answer.title === 'string') {
        titleField.value = answer.title;
        wired?.settle('title', answer.title);
      }

      seen.current.at = later(seen.current.at, answer.updated_at);
      quiet();
      askAgain(['list', 'pane.note']);
    };

    // A failed ping is a missed beat, never an error the reader sees.
    const beat = (): void => void ping().catch(() => undefined);
    const timer = window.setInterval(beat, PRESENCE_EVERY);
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') {
        beat();
      }
    };
    // Starting to write says so at once, so the others' chip is never a beat late.
    const onFocus = (): void => {
      if (Date.now() - last > 3000) {
        beat();
      }
    };
    const paneNode = paneRef.current;

    document.addEventListener('visibilitychange', onVisible);
    paneNode?.addEventListener('focusin', onFocus);

    return () => {
      gone = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      paneNode?.removeEventListener('focusin', onFocus);
      setEditors([]);
    };
  }, [askAgain, presenceNote]);

  /* ------------------------------------------------------------- drawing */

  const editorIsland = useMemo(
    (): React.ReactNode => (
      /*
        ⚠️ EVERY ANCESTOR OF THIS NODE MUST BE A PLAIN `View`.
        `web/rich/editor.ts` binds `document` for `mousedown` (:5347) and `click`
        (:5353), both BUBBLE phase, and a `Pressable` anywhere between here and
        the page root stops both — the bubble bar, the `+`, the `/` menu and the
        link panel all stop working, whatever the click's original target was.

        ⚠️ AND THE HIDDEN SAVE TARGET IS NO LONGER DRAWN HERE. `NotePane` renders
        it — a `TextInput` with `multiline` and `id={pane.editor.valueId}`, which
        react-native-web writes out as the `<textarea>` `notes.blade.php:1189`
        had — seeded from `pane.editor.markdown`. Two elements carrying one id is
        one element too many: `getElementById` answers with whichever the
        document happens to reach first, and the save would read a box nothing
        was typing into.
      */
      <div ref={editorHostRef} data-testid="notes-editor-host" />
    ),
    []
  );

  /**
   * The filing row's shelf `<select>` — the one hole `NotePane` cannot fill.
   *
   * ⚠️ A RAW `<select>`, BUILT HERE, BECAUSE TIER A MAY NOT DRAW ONE. `@piju/ui`
   * has no select primitive and `TierAStaysPortableTest` refuses the raw tag, so
   * `NotePane` takes it as a slot exactly the way it takes the editor, and
   * places it inside `.tasks-note-filing` between the folder glyph and the "or a
   * new shelf" box.
   *
   * ⚠️ THE OPTIONS FOLLOW THE BOARD PICKER, AND THEY ARE HIDDEN RATHER THAN
   * REMOVED — `notes.blade.php:889-892`'s own words: "hidden rather than absent,
   * because the choice can change without the page reloading". Under a `/mine`
   * span the composer picks its board AFTER the page has rendered, and a create
   * carrying another board's shelf is refused outright
   * (`TaskNoteService::folderFor()`); removing the options instead would let the
   * browser silently reset a chosen shelf to Unfiled the moment the reader
   * looked at another board and back. Off a span there is one board and
   * `filing.folders` is already it.
   *
   * ⚠️ UNCONTROLLED, AND KEYED ON THE NOTE. `web/liveSave.ts` reads
   * `[data-note-folder]`'s `value` at save time and `settle()`s it back after an
   * answer; a controlled select would fight both. The key re-seeds it when a
   * different note is opened, which is the only moment `defaultValue` may move.
   *
   * ⚠️ AND `shared` NOW REACHES BOTH LISTS, WHICH IS WHAT MAKES THE
   * CONFIRMATION BELOW FIRE UNDER A SPAN. The "· Shared" suffix and the
   * `data-shared` attribute have always been drawn from `folder.shared`, and
   * `filing.folders` has always carried it — but under a `/mine` span the
   * options come from `compose.folders`, which did NOT, so an option from that
   * list carried neither the word nor the attribute and the `change` handler's
   * `hasAttribute('data-shared')` was false for every one of them. Filing a
   * note into a published shelf from the pane asked; doing exactly the same
   * thing from the composer published somebody's prose in silence.
   * `NotesScreen.php` ships the flag on both lists now and the type above
   * requires it, so a rename on the server cannot drop it again unnoticed.
   */
  const folderSelect = useMemo((): React.ReactNode => {
    const filing = editor?.filing ?? null;

    if (filing === null) {
      return null;
    }

    const options: Array<{ id: number; name: string; spaceId: number | null; shared?: boolean; depth?: number }> =
      compose === null
        ? filing.folders.map((folder) => ({ ...folder, spaceId: null as number | null }))
        : compose.folders;

    // ⚠️ AND THE SHELF THE READER HAS JUST MADE, WHICH NO PROP CARRIES YET —
    // `notes.js:857`'s appended `<option>`, as state. `spaceId` is the board the
    // create went to, in the spelling the `hidden` rule below reads back: a
    // shelf made by a create belongs to the board that create went to. Skipped
    // the moment `compose.folders` comes back naming it, so it is never twice.
    const known = new Set(options.map((one) => one.id));
    const shown = options.concat(
      madeFolders
        .filter((one) => !known.has(one.id))
        .map((one) => ({ id: one.id, name: one.name, spaceId: compose === null ? null : board }))
    );

    return (
      <select
        key={pane.live ?? 'compose'}
        id="tasks-note-folder"
        className="uk-select uk-form-small"
        defaultValue={filing.value === null ? '' : String(filing.value)}
        aria-label={filing.selectLabel}
        data-note-folder=""
      >
        {/* ⚠️ "UNFILED" IS A REAL ANSWER, not the absence of one — it is how a
            note is taken off a shelf, and the empty value is what `shape()`
            turns into `null`. */}
        <option value="">{filing.unfiledLabel}</option>
        {shown.map((folder) => (
          <option
            key={folder.id}
            value={String(folder.id)}
            data-space={folder.spaceId === null ? undefined : String(folder.spaceId)}
            data-shared={folder.shared ? '' : undefined}
            hidden={folder.spaceId !== null && folder.spaceId !== board}
          >
            {/* ⚠️ THE WORD IS IN THE OPTION'S TEXT, not beside the select. An
                `<option>` cannot carry a badge — the browser draws its own
                menu — and the one moment somebody needs to know a folder is
                public is while they are reading the list of folders. */}
            {'\u00a0\u00a0\u00a0'.repeat(folder.depth ?? 0) + (folder.shared ? `${folder.name} · ${filing.sharedNote}` : folder.name)}
          </option>
        ))}
      </select>
    );
  }, [editor, compose, board, pane.live, madeFolders]);

  /**
   * The note's own prose, where it is only being read.
   *
   * ⚠️ THE ONE RAW-HTML EXCEPTION THIS PAGE MAKES, and it is the drawer's own:
   * `toHtml()`'s output (`@piju/core/prose/html`), an allow-list builder with
   * raw HTML as text and hrefs through `serverHref`. Nothing a reader typed is ever printed here
   * unescaped, and Tier A cannot draw it at all — `dangerouslySetInnerHTML` is a
   * DOM idea.
   *
   * ⚠️ `data-note-prose` IS WHAT KEEPS THE SCREEN'S LINK RULE OFF IT. The links
   * in here are a reader's, not this screen's: a soft Inertia visit to one would
   * answer a Blade page — or somebody else's site — with `#inertia-error-dialog`
   * over the note they were reading. The delegated listener skips this subtree
   * and lets the browser do what the anchor says.
   */
  /**
   * The id the pane's note has NOW — a fork during the flush moves it.
   * ⚠️ `noteId` ONLY WHILE WIRED: with no editor the effect never set it.
   */
  const currentNoteId = (fallback: number): number =>
    live.current !== undefined && noteId.current !== null ? noteId.current : fallback;

  /**
   * D7's download, AFTER the live save has landed — a navigation's own
   * `beforeunload` keepalive save races the download and loses the last typing.
   */
  const onDownloadNote = (query = ''): void => {
    const fallback = paneForView.note?.id ?? 0;

    void (live.current?.flush() ?? Promise.resolve()).then(() => {
      window.location.assign(`/notes/${currentNoteId(fallback)}/download${query}`);
    });
  };

  /**
   * D7's print: the READ view, then `window.print()`. From the editor: flush,
   * re-ask the page (the rendered body, and a fresh editor to mount again once
   * the read view goes), draw the read view, print — see the effect below.
   */
  const onPrintNote = (): void => {
    if (pane.kind !== 'edit' || live.current === undefined) {
      window.print();

      return;
    }

    void live.current.flush().then(() => {
      router.visit(window.location.href, {
        preserveState: true,
        preserveScroll: true,
        preserveUrl: true,
        onSuccess: () => setPrinting(true),
      });
    });
  };

  // ⚠️ TWO FRAMES, so the read view is painted before the dialog snapshots it.
  // `print()` blocks until the dialog closes; the editor then comes back.
  useEffect(() => {
    if (!printing) {
      return undefined;
    }

    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        window.print();
        setPrinting(false);
      });
    });

    return () => cancelAnimationFrame(frame);
  }, [printing]);

  const readBody = useCallback(
    (html: string): React.ReactNode => (
      <div
        className="tasks-markdown tasks-note-body"
        data-note-prose=""
        dangerouslySetInnerHTML={{ __html: html }}
      />
    ),
    []
  );

  /* The page bar's New note split and ⋯ — Import and From template moved there from the list column. */
  const pageActions = (
    <NotesPageActions
      newNoteHref={newNoteHref}
      labels={{
        newNote: labels.newNote,
        blankNote: t('notes_blank_note'),
        importFile: t('notes_import_file'),
        more: t('notes_more'),
        deleted: t('trash_deleted_notes'),
        select: t('bulk_select'),
        manageTemplates: t('note_templates_manage'),
      }}
      onSelect={mayPick ? () => setSelecting(true) : undefined}
      onManageTemplates={noteTemplates === null || noteTemplates.length === 0 ? undefined : manageTemplates}
      onVisit={visit}
      templates={noteTemplates === null || noteTemplates.length === 0 ? null : (close) => (
        <NoteTemplates
          templates={templateRows === null ? null : templateRows.map((row) => ({ key: `${row.tenantId}:${row.id}`, name: row.name, canManage: row.viewer_can_manage }))}
          labels={{ open: t('note_from_template_menu'), empty: t('note_templates_empty'), rename: t('note_template_rename'), delete: t('note_template_delete'), manage: t('note_templates_manage') }}
          icon={icon}
          onOpen={() => loadTemplates()}
          onManage={() => { close(); manageTemplates(); }}
          onUse={(key) => { close(); fromTemplate(key); }}
          onRename={renameTemplate}
          onDelete={deleteTemplate}
          testID="notes-templates"
        />
      )}
      onImportFiles={onImportFiles}
      importAccept=".md,.markdown,.txt,.docx"
      importHint={labels.importHint}
      deletedHref="/trash?kind=note"
    />
  );

  return (
    <>
      {/*
        ⚠️ TWO MASTHEADS, CHOSEN ON `mast.kind` AND ON NOTHING ELSE — the same
        branch `Mine.tsx` makes for its own `'mine'` arm. `/notes` is a
        top-level page, not a board: no identity, no audience, no chevron out
        — so it draws nothing but `AppBarPage`'s own plain title, the same
        "no heading, no back" rule `Mine.tsx`'s docblock states for `/mine`.
      */}
      {mast.kind === 'board' ? (
        <MastHost
          mast={mast}
          identityCatalogue={identityCatalogue}
          access={access}
          countChip={countChip}
          totalChip={totalChip}
          icon={icon}
          onNavigate={leave}
        >
          {({ heading, chips, actions }) => (
            <AppBarPage
              title={title}
              heading={heading}
              chips={chips}
              actions={<>{actions}{pageActions}</>}
              back={
                <a className="app-bar-back" href={mast.back.href} aria-label={mast.back.label} title={mast.back.label}>
                  <i className="fas fa-chevron-left" aria-hidden="true" />
                </a>
              }
            />
          )}
        </MastHost>
      ) : (
        <AppBarPage title={title} actions={pageActions} />
      )}

      {managing && (
        <NoteTemplatesDialog
          rows={templateRows === null ? null : templateRows.map((row) => ({
            key: `${row.tenantId}:${row.id}`,
            workspace: noteTemplates?.find((where) => where.tenantId === row.tenantId)?.name ?? null,
            name: row.name, title: row.title, body: row.body, html: row.html, canManage: row.viewer_can_manage,
          }))}
          labels={{
            title: t('note_templates_title'), empty: t('note_templates_empty'), edit: t('note_template_edit'), rename: t('note_template_rename'),
            delete: t('note_template_delete'), name: t('note_template_name'), titleField: t('note_template_title_label'), body: t('note_template_body_label'),
            save: t('prompt_go'), cancel: t('confirm_cancel'), close: t('close'),
          }}
          // No `html` yet = the plain list's row, the `rich=1` reload still in flight: a box seeded with nothing would save an empty body.
          editor={richLabels === null ? null : (row, onChange) => row.html === undefined ? null : (
            <TemplateBodyBox id={`note-template-${row.key.replace(':', '-')}`} label={t('note_template_body_label')} markdown={row.body} html={row.html} labels={richLabels} onChange={onChange} />
          )}
          onSave={saveTemplate}
          onRename={renameTemplate}
          onDelete={deleteTemplate}
          onClose={() => setManaging(false)}
          openerId="notes-more-toggle"
        />
      )}

      {/* ⚠️ THE SCREEN ROOT, AND THE ONE ELEMENT EVERY LINK ON THIS PAGE IS
          INSIDE — see this file's docblock and the effect that binds it. */}
      <div ref={screenRef} className="tasks-shell tasks-shell--page tasks-shell--notes" data-testid="notes-shell">
        {lensNote !== null && (
          <LensNote
            text={lensNote.text}
            clearLabel={lensNote.clear.label}
            icon={icon('fas fa-building')}
            clearIcon={icon('fas fa-xmark')}
            onClear={() => visit(lensNote.clear.href)}
          />
        )}

        {/* Chrome stays outside the scrolling/padded content pane, matching
            the other work surfaces and the shared chrome-height measurement
            (`AppBar.tsx`'s `bands()` reads `.tasks-toolbar` when there is one).
            The pickers and search moved into the list column (`NotesView`'s
            `toolbar` slot), so the row is drawn only while it still holds
            something: the board's view switch, or the drag hint. */}
        {(tabs !== null || list.hint !== null) && (
          <div className="tasks-toolbar" data-testid="notes-toolbar" data-print="hide">
            {/* ⚠️ NO SWITCHER UNDER `/notes` — a span has no board views to
                switch to. `tabs` is `null` there and nothing else on this page
                may assume it is not. */}
            {tabs !== null && <ViewSwitch tabs={tabs} />}

            {/* The `?` — `hint.ts` is document-delegated, so it works wherever it is drawn. */}
            {list.hint !== null && <Hint hint={list.hint} />}
          </div>
        )}

        {/* ⚠️ `--fill` FOR THE SAME REASON THE BOARD TAKES `--board`: Notes is two
            columns that each scroll themselves, so a pane scrolling underneath
            them would be a third scrollbar answering one gesture. */}
        <div className="tasks-pane tasks-pane--fill">
          {/* ⚠️ ABOVE THE TWO COLUMNS AND OUTSIDE `.tasks-notes`, deliberately —
              a refusal can arrive while the reader is mid-type in the title, and
              a banner inside a scrolling column is a banner they may never see.
              `notes.blade.php:657-659`'s own position. */}
          {/* ⚠️ THE SERVER'S SENTENCE ALONE — `notes.blade.php:664` printed
              `$errors->first()` and nothing else. `labels.refused` is
              `app.js.save_failed`, the fallback this file uses when a write
              comes back with no sentence of its own, and printed in front of one
              it ran two sentences together with no space, no stop and no reason:
              "Couldn't save.The heading may not be longer than 200 characters."
              It is not a heading and it is not a label, so it is not drawn. */}
          {refusal !== null && (
            <p className="tasks-notes-refused" data-testid="notes-refused" data-print="hide">
              {refusal}
            </p>
          )}

          {/* ⚠️ HERE, NOT IN THE LIST COLUMN, AND THAT IS THE WHOLE POINT OF THE
              MOVE. `NotesView` used to head the column with it, which put a
              four-line paragraph at the top of a 300px box and pushed every
              note below the fold; here it is the same width as the page, above
              both columns, in the slot the refusal banner already holds.

              ⚠️ MUTED AND NOT ALARMING — `.tasks-notes-nodrag` (`app.css:16174`,
              `--faint`), never `.tasks-notes-refused`'s brick border. Nothing
              was refused: the reader is being told why the rows will not move,
              which is a fact about the filter or the sort they chose.

              ⚠️ THE CONDITION DID NOT MOVE WITH IT. `!drag.on && notice !== null`,
              exactly as it stood, over a `notice` the server has already gated
              on `canWrite && !canDrag && noteCount > 0` (`NotesScreen.php`) —
              so a read-only reader and an empty board still see nothing, and
              this file re-gates none of it.

              ⚠️ THE ONE INLINE DECLARATION, AND IT IS THE MOVE'S OWN DEBT.
              `.tasks-notes-nodrag` carries `margin: 0 0 .5rem` because its own
              rule was written for the top of a column, where the box above it
              supplied the air; the top of the pane supplies none, and without
              this the sentence sits flush against the chrome. `.8rem` is the
              refusal banner's own top margin, so the two read as one slot
              whichever of them is showing. It belongs in `app.css` beside that
              rule — `resources/css/app.css` is another session's file this
              round and is not touched here (the same reason `Activity.tsx`
              states its `--stack-gap` inline). */}
          {!drag.on && drag.notice !== null && (
            <p className="tasks-notes-nodrag" data-testid="notes-nodrag" data-print="hide" style={{ marginTop: '.8rem' }}>
              {drag.notice}
            </p>
          )}

          <NotesView
            list={{
              // Selecting, a press toggles a pick: no row or shelf offers itself to the drag engine.
              pinned: selecting && pinned !== null ? undrag(pinned) : pinned,
              groups: selecting ? groups.map(undrag) : groups,
              empty: list.empty,
              // ⚠️ `null`, AND THE SENTENCE IS NOT DROPPED — IT IS DRAWN ONCE,
              // WHERE BLADE DRAWS IT. `notes.blade.php:637-643` puts the `?` at
              // the END of the toolbar row (`order: 8`, beside the search), so
              // it is `Hint` below, in the partial's own markup, where `hint.js`
              // finds it and keeps the fold. `NotesView` no longer draws a copy
              // under the list; handing it one here would print it twice.
              hint: null,
            }}
            /* ⚠️ THE PHONE'S ONE FACT, SAID PLAINLY (F4). Under 767px the list
               steps aside for whatever is open — `.tasks-notes.is-composing` and
               `.tasks-notes:has(.tasks-note-read)` in `app.css`, which the React
               screen draws neither of — and `NotesView` may not read `pane.kind`
               off a `ReactNode` slot it was handed. `'pick'` is the empty pane
               and the only state where the list keeps the width. */
            paneOpen={pane.kind !== 'pick'}
            listToggleLabels={{ hide: t('notes_hide_list'), show: t('notes_show_list') }}
            /* New note, Import and From template live in the page bar now (`NotesPageActions`). */
            newNoteHref={null}
            dragging={dragging}
            drag={drag}
            folderForm={folderForm}
            toolbar={
              <NotesToolbar
                pickers={toolbar.pickers}
                search={toolbar.search}
                pinnedOnly={toolbar.pinnedOnly}
                sharedOnly={toolbar.sharedOnly}
                clearHref={toolbar.clearHref}
                labels={{
                  ...toolbar.labels,
                  filter: t('filter'),
                  clearAll: t('notes_clear_all'),
                  searchClear: t('search_clear'),
                  removeFilter: t('notes_remove_filter'),
                }}
                clearLabel={labels.clear}
                icon={icon}
                openPicker={openPicker}
                onTogglePicker={(key: NotesPickerKey) => setOpenPicker((was) => (was === key ? null : key))}
                onSearch={onSearch}
                testID="notes-pickers"
              />
            }
            pane={
              /*
                ⚠️ `data-note-read` IS WHAT TELLS THE CURSOR A NOTE IS OPEN.
                `note-cursor.js`'s `reading()` asked
                `document.querySelector('.tasks-note-read')` — a class a Tier A
                pane cannot carry — and it is what gates the 320 ms follow:
                without it, arrowing down the list lights rows and never opens
                one. The attribute is the class-less spelling of the same fact,
                and the module now reads both. A plain `<div>`, never a
                `Pressable`, for the editor's sake.
              */
              <div
                ref={paneRef}
                {...(pane.kind === 'read' || pane.kind === 'edit' ? { 'data-note-read': '' } : {})}
              >
                {/*
                  ⚠️ THE WAY BACK, AND ONLY A PHONE EVER SEES IT. At 767px
                  (`app.css:16321`) the list steps aside for whatever is open, so
                  without this the only route back is the browser's own Back
                  button — which, after a save, goes to the form just submitted.
                  `NotePane` draws none, so that there is one link and not two.
                  `backHref` is `$notesQuery([])`: the page the reader was on with
                  every filter they had set, minus the note.
                */}
                <a className="tasks-notes-back" href={backHref} data-testid="notes-back" data-print="hide">
                  <i className="fas fa-arrow-left" aria-hidden="true" />
                  {labels.backToList}
                </a>

                {/* ⚠️ ABOVE THE PANE, NEVER INSTEAD OF IT: the editor island stays mounted. */}
                {paneForView.note !== null && noteAi.state !== null && noteAi.state.noteId === currentNoteId(paneForView.note.id) && (
                  <NoteAiPanel
                    title={noteAi.state.kind === 'summary' ? t('note_ai_summarise') : t('note_ai_rewrite')}
                    state={noteAi.state}
                    busy={noteAi.busy}
                    working={t('note_ai_working')}
                    actions={noteAi.state.kind === 'summary'
                      ? [
                          ...(paneForView.note.canWrite ? [{ label: t('note_ai_insert_top'), onPress: () => noteAi.act(({ noteId, answer }) => aiSave(noteId, answer.text, answer.base, 'top')) }] : []),
                          { label: t('note_ai_copy'), tone: 'ghost' as const, onPress: () => aiCopy(noteAi.state?.answer?.text ?? '') },
                        ]
                      : paneForView.note.canWrite ? [{ label: t('note_ai_replace'), onPress: () => noteAi.act(({ noteId, answer }) => aiSave(noteId, answer.text, answer.base, 'all')) }] : []}
                    closeLabel={t('close')}
                    onClose={noteAi.close}
                    testID="note-ai"
                  />
                )}
                {paneForView.note !== null && noteHistory.noteId === currentNoteId(paneForView.note.id) && (
                  <NoteHistory
                    versions={noteHistory.versions}
                    selectedId={noteHistory.selected?.id ?? null}
                    selected={noteHistory.selected?.shown == null ? null : readBody(noteHistory.selected.shown)}
                    canRestore={paneForView.note.canWrite}
                    busy={noteHistory.busy}
                    labels={{ title: t('note_history'), empty: t('note_history_empty'), restore: t('note_version_restore'), close: t('close') }}
                    onSelect={noteHistory.select}
                    onRestore={noteHistory.restore}
                    onClose={noteHistory.close}
                    testID="note-history"
                  />
                )}
                <NotePaneView
                  closeMenus={paneMenus}
                  pane={paneForView}
                  journal={journalHeader}
                  titleDefault={pane.titleDefault}
                  compose={compose}
                  selectedBoardId={board}
                  stateLine={stateLine}
                  /* ⚠️ ONE NAME ON BOTH SIDES NOW. The wire says `delete` and
                     `NotePaneLabels` took the wire's word, so nothing is
                     re-spelled in passing here. */
                  labels={{
                    readOnly: labels.readOnly,
                    titleLabel: labels.titleLabel,
                    titlePlaceholder: labels.titlePlaceholder,
                    delete: labels.delete,
                    /* ⚠️ AND THE TWO THE BOARD PICKER LOST (F13). Both have been
                       on the wire all along; this bag was built out of four keys
                       and they never reached the pane. */
                    workspaceLabel: labels.workspaceLabel,
                    workspaceHint: labels.workspaceHint,
                    workspacePickFilter: labels.workspacePickFilter,
                    workspaceNoMatch: labels.workspaceNoMatch,
                    download: t('note_download_md'),
                    downloadRtf: t('note_download_rtf'),
                    downloadDocx: t('note_download_docx'),
                    downloadOdt: t('note_download_odt'),
                    share: t('note_share'),
                    sharePublicly: t('note_share_publicly'),
                    print: t('note_print'),
                    copyLink: t('copy_note_link'),
                    history: t('note_history'),
                    saveTemplate: t('note_save_as_template'),
                    more: t('notes_more'),
                    moveToFolder: t('notes_move_to_folder'),
                    duplicate: t('note_duplicate'),
                    moveToSpace: t('note_move_to_space'),
                    toTask: t('note_to_task'),
                    report: t('report'),
                  }}
                  icon={icon}
                  onSelectBoard={onSelectBoard}
                  onPin={onPin}
                  onDelete={onDeleteNote}
                  onShare={onShareNote}
                  onCopy={onCopyShare}
                  onReshare={onReshareNote}
                  onUnshare={onUnshareNote}
                  /* D7: plain downloads (a `.md` or a zip), never an Inertia visit; print through the notes `@media print`. */
                  onDownload={paneForView.note !== null && paneForView.note.id > 0 ? () => onDownloadNote() : undefined}
                  onDownloadRtf={paneForView.note !== null && paneForView.note.id > 0 ? () => onDownloadNote('?format=rtf') : undefined}
                  onDownloadDocx={paneForView.note !== null && paneForView.note.id > 0 ? () => onDownloadNote('?format=docx') : undefined}
                  onDownloadOdt={paneForView.note !== null && paneForView.note.id > 0 ? () => onDownloadNote('?format=odt') : undefined}
                  rtfLosesImages={() => {
                    const field = paneForView.editor ? document.getElementById(paneForView.editor.valueId) : null;
                    return embedsAttachmentImage(field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement
                      ? field.value
                      : paneForView.note?.body ?? '');
                  }}
                  onPrint={paneForView.note !== null ? onPrintNote : undefined}
                  onCopyLink={paneForView.note !== null && paneForView.note.id > 0 ? () => {
                    const url = window.location.origin + '/notes/' + String(currentNoteId(paneForView.note?.id ?? 0)) + '/open';
                    void navigator.clipboard?.writeText(url).then(() => say(t('link_copied'), 'success')).catch(() => undefined);
                  } : undefined}
                  onHistory={paneForView.note !== null && paneForView.note.id > 0 ? () => noteHistory.open(currentNoteId(paneForView.note?.id ?? 0)) : undefined}
                  onSaveTemplate={paneForView.note !== null && paneForView.note.id > 0 && paneForView.note.canWrite
                    ? () => saveAsTemplate(currentNoteId(paneForView.note?.id ?? 0), paneForView.note?.title ?? '') : undefined}
                  onDuplicate={paneForView.note !== null && paneForView.note.id > 0 && paneForView.note.canWrite
                    ? () => noteActFlushed('duplicate', currentNoteId(paneForView.note?.id ?? 0)) : undefined}
                  // A day note stays in the journal: the server refuses its move, so the row is not offered.
                  onMoveToSpace={paneForView.note !== null && paneForView.note.id > 0 && paneForView.note.canWrite && journal === null
                    ? () => noteActFlushed('space', currentNoteId(paneForView.note?.id ?? 0)) : undefined}
                  onToTask={paneForView.note !== null && paneForView.note.id > 0 && paneForView.note.canWrite
                    ? () => noteActFlushed('task', currentNoteId(paneForView.note?.id ?? 0)) : undefined}
                  onReport={paneForView.note !== null && paneForView.note.id > 0 && paneForView.note.canReport === true
                    ? () => reportContent({ kind: 'note', id: currentNoteId(paneForView.note?.id ?? 0) }) : undefined}
                  ai={paneForView.note !== null && paneForView.note.id > 0 ? noteAiMenu(paneForView.note.ai, paneForView.note.canWrite, t, {
                    summarise: () => noteAi.start(currentNoteId(paneForView.note?.id ?? 0), 'summary'),
                    rewrite: (mode) => noteAi.start(currentNoteId(paneForView.note?.id ?? 0), 'rewrite', mode),
                    makeTasks: () => void aiMakeTasks(paneForView.editor?.valueId ?? null, paneForView.note?.html ?? '', paneForView.note?.ai?.spaceId),
                  }) : undefined}
                  editor={editor === null && paneForView.viewer == null ? null : editorIsland}
                  folderSelect={folderSelect}
                  readBody={readBody}
                  editors={editors}
                  testID="note-pane"
                />
              </div>
            }
            // Selecting, no row ⋯ (and so no right-click menu) — the desktop's `menu()` stands down too.
            menuLabel={canWrite && !selecting ? labels.noteMenu : null}
            pinnedTitle={labels.pinnedTitle}
            sharedTitle={labels.sharedTitle}
            query={toolbar.search.value}
            icon={icon}
            onRowMenu={onRowMenu}
            select={rowSelect}
            onToggleFold={toggleFold}
            onRenameFolder={onRenameFolder}
            onDeleteFolder={onDeleteFolder}
            onCreateFolder={onCreateFolder}
            /* D4: nested folders — the tree "Move to…" picks from, and its words. */
            folderTree={list.folderTree}
            treeLabels={canWrite ? { newSub: t('folder_new_sub'), moveTo: t('folder_move_to'), topLevel: labels.folderTopLevel ?? '', nameLabel: t('folder_new_sub') } : null}
            onCreateSubfolder={onCreateSubfolder}
            onMoveFolder={onMoveFolder}
            /* ⚠️ SAID ONCE FOR THE SCREEN AND FORWARDED WHOLE — see the prop's
               own note above. `null` (no heading on this page may be shared)
               draws no control anywhere, which is the same fact `canShare`
               says group by group. */
            shareLabels={folderShareLabels}
            onShareFolder={onShareFolder}
            onReshareFolder={onReshareFolder}
            onUnshareFolder={onUnshareFolder}
            folderActionsLabel={t('note_folder_actions')}
            downloadFolder={{ label: t('folder_download'), onPress: (folderId) => window.location.assign(`/notes/folders/${folderId}/download`) }}
            /* The same clipboard handler the note panel uses — one address is
               like another, and the fallback (selectable text) is drawn beside
               both buttons for the same reason. */
            onCopyShare={onCopyShare}
            /* ⚠️ THE ✕ INSIDE THE DIALOG, AND IT IS THE SAME WORD THE TOOLBAR'S
               OWN PANEL HEADS CLOSE WITH (`labels.closePanel`,
               `app.js.close_panel`) — already on the wire, so the modal cost no
               new sentence in three locales. A modal covers the control that
               opened it, so pressing that toggle again is not a way out any
               more. */
            shareCloseLabel={labels.closePanel}
            /* ⚠️ WITHOUT THIS THE PANEL DRAWS IN THE FLOW, inside a column that
               clips it — see the callback's own docblock above. */
            hostShareDialog={hostShareDialog}
            testID="notes-view"
          />
        </div>
      </div>
      {/* Pinned to the window's foot — `ListHost.tsx`'s own Tier B strip; Tier A cannot draw `fixed`. */}
      {selecting && (
        <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 20000, display: 'flex', justifyContent: 'center', pointerEvents: 'none' }}>
          <div style={{ pointerEvents: 'auto' }}>
            <MineBulkBar
              count={pickedRows.length}
              busy={bulkBusy}
              labels={buildLabels(allPicked ? t('bulk_select_none') : t('bulk_select_all'))}
              canSelectAll={reachable.length > 0}
              onToggleSelectAll={() => setPicked(allPicked ? new Set() : new Set(reachable))}
              acts={[
                { key: 'pin', label: allPinned ? t('note_unpin') : t('note_pin'), glyph: 'fas fa-thumbtack', onPress: bulkPin },
                { key: 'move', label: t('note_move_to'), glyph: 'fas fa-folder-open', disabled: !bulkMovable, options: shelfOptions, onChoose: bulkMove },
                { key: 'delete', label: t('delete'), glyph: 'fas fa-trash', danger: true, onPress: bulkDelete },
              ]}
              onClear={exitSelecting}
              icon={icon}
              testID="notes-bulk-bar"
            />
          </div>
        </div>
      )}
    </>
  );
}

/**
 * The list's `?` — `app.partials.hint` as plain DOM, so the layout's own
 * `hint.js` binds it.
 *
 * ⚠️ THE MARKUP IS THE PARTIAL'S, ATTRIBUTE FOR ATTRIBUTE. `hint.js` finds the
 * sentence through `aria-controls` ("the id is already on the button because a
 * disclosure has to name what it opens; reading it back is one fact rather than
 * two that can drift") and swaps the label out of `data-hint-show`/
 * `data-hint-hide` rather than by comparing the text it is showing, "so neither
 * language nor state can strand it". Both of those and `hidden` — never a
 * `display` of ours, which `uikit.min.css`'s `[hidden]{display:none!important}`
 * would beat anyway.
 */
function Hint({ hint }: { hint: { key: string; text: string; show: string; hide: string } }): React.ReactElement {
  return (
    <div className="tasks-hint tasks-hint--inline">
      {/* ⚠️ BEFORE THE BUTTON IN THE MARKUP, so a screen reader meets the answer
          where the question was asked; the button is pinned to the corner by the
          flex row rather than by an order the reader cannot see. */}
      <p className="tasks-hint-text" id={`tasks-hint-${hint.key}`} hidden>
        <i className="fas fa-up-down-left-right" aria-hidden="true" />
        {hint.text}
      </p>

      <button
        type="button"
        className="tasks-hint-toggle"
        data-hint-toggle={hint.key}
        aria-expanded="false"
        aria-controls={`tasks-hint-${hint.key}`}
        data-hint-show={hint.show}
        data-hint-hide={hint.hide}
        aria-label={hint.show}
        title={hint.show}
      >
        <i className="fas fa-circle-question" aria-hidden="true" />
      </button>
    </div>
  );
}
