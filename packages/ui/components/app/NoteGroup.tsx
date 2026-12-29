/**
 * One shelf in the notes list — the pinned strip, the unfiled bucket, or a
 * real folder — the Tier A twin of
 * `resources/views/app/partials/note-group.blade.php`. See
 * `<SCRATCH>/notes-props-contract.md` §3.2, §6 and §6's own item 1 (only a
 * group that CAN be unfolded may be folded).
 *
 * ⚠️ THE PINNED STRIP IS A GROUP, NOT AN ARRAY — contract §3.1/§16. It has a
 * heading, a thumbtack `glyph`, a count badge, `aria-expanded`, and a fold
 * remembered under the key `'pinned'` exactly like any real folder. This
 * file draws whatever `NoteGroupShape` it is handed without caring which of
 * the three kinds it is.
 *
 * ⚠️ FOLD IS THE CONTAINER'S STATE, NOT THIS FILE'S. `notes.js`'s
 * `classList`/`localStorage` toggle is deleted with it (§6); this file reads
 * `folded` as a plain prop and calls `onToggleFold(key)` — the container
 * (Tier B) owns `localStorage` and hands the answer back down. Because
 * `@piju/ui` carries no class, the CSS this replaces
 * (`.tasks-notes-group.is-collapsed .tasks-notes-caret`/`-group-body`,
 * `app.css:15968-15970`) cannot fire on a class-less node either way — both
 * the caret's rotation and the body's hiding are inline styles here, driven
 * directly by `folded`, not by any selector.
 *
 * ⚠️ A GROUP WITH `name === null` CANNOT BE FOLDED — contract §6 item 1. Its
 * heading (Blade's `@if ($groupLabel !== null)`) is not drawn at all: no
 * caret, no toggle, no `aria-expanded`, and the body always shows regardless
 * of what `folded` says (a stored key for a group that cannot fold is
 * ignored, per the container's own rule — this file just never asks).
 *
 * ⚠️ RENAME AND DELETE ARE LOCAL DISCLOSURE UI, NOT A ROUND TRIP — a
 * deliberate departure from Blade's own mechanism (a `rename_folder` query
 * parameter re-render), the same way `Mast.tsx`'s personal-note popover is
 * local state rather than a URL: neither needs viewport measurement, and an
 * inline edit is the ordinary SPA shape for it. `rename !== null` means "this
 * folder MAY be renamed" (replacing a `canRename` boolean the contract says
 * outright is not enough — "Tier A cannot build a URL"); pressing the pencil
 * opens an inline form seeded from `rename.value`, and Save hands the
 * container `(folderId, trimmedName, rename.action)` to post through
 * `write.ts`.
 *
 * ⚠️ NEITHER THE PENCIL NOR CANCEL CARRIES AN `href` — F2/F12, this round's
 * fix. `rename.action` used to switch, server-side, between the update
 * endpoint and the `?rename_folder=` link that starts renaming, keyed off
 * whether THIS render was the one `renaming` names; since opening is local
 * (this file's own `onPress`, never a navigation), `renaming` was false on the
 * wire on the ordinary path and Save posted straight to a page URL — refused,
 * and the shelf was never renamed. `NotesScreen.php` now ships `action` as
 * ALWAYS the update endpoint and the start link as its own field,
 * nothing at all: giving either control an
 * `href` would hand its click to the screen's one capture-phase listener
 * (`Notes.tsx`), which soft-visits ANY `href` unconditionally — turning a
 * local, no-round-trip press back into the very round trip this file exists to
 * avoid, and, for Cancel specifically, dropping `?note=` and closing the note
 * the reader was reading (F12 — reproduced with `rename.cancelHref` kept as a
 * real `href` beside `onPress`). Cancel is a local state change and must
 * navigate nowhere, so it is `onPress={closeRename}` alone, exactly like the
 * pencil. `rename.cancelHref` is still shipped — dropping it would leave
 * `NoteGroupRename` (and `NoteGroup.test.tsx`'s fixtures, out of this file's
 * scope this round) typed for a field that no longer exists — but nothing
 * here reads it any more.
 *
 * ⚠️ `rename.nameLabel`/`saveLabel`/`cancelLabel` AND `deleteForm.label` ARE
 * SETTLED NOW, NOT THIS FILE'S OWN GUESS. v1 of this file added them beyond
 * the contract's own §3.2 (which named only one `rename.label`, for the
 * pencil, and no fourth `deleteForm` string at all) — grounded in Blade's own
 * four rename sentences (`note-group.blade.php:51-60`:
 * `app.note_folder_rename`, `app.note_folder_name`,
 * `app.note_folder_rename_save`, `app.note_cancel`) and the trash button's own
 * accessible name (`app.note_folder_delete`, `:106`). `fix7-props.md` has
 * since confirmed every one of the four names as the wire's own, shipped by
 * `NotesScreen.php` — so this is no longer an addition to flag, only a
 * consumption of settled vocabulary.
 *
 * ⚠️ `group.zone` IS SEPARATE FROM `group.draggable`, AND COLLAPSING THEM WAS
 * THIS ROUND'S BUG. `draggable` is the GRIP rule — a real, shown shelf and
 * more than one of them (`$groupDrag && $groupFolder !== null &&
 * count($noteGroups['folders']) > 1`). `zone` answers a different question,
 * "may a note be DROPPED here", which is true for the unfiled bucket too —
 * Blade's own `zoneSelector: '[data-notes-zone]'` carries no such
 * folder-count gate. Reading `draggable` for both meant the unfiled bucket
 * and every single-shelf board had no drop target at all. `data-notes-zone`/
 * `data-zone-folder` are now drawn from `group.zone` alone.
 *
 * ⚠️ `group.rename.renaming` SEEDS THE INLINE FORM OPEN ON ARRIVAL — the sole
 * signal that does, now that `action` is invariant (F2). The `?rename_folder=`
 * link the old `action` doubled as is gone from the wire entirely — no control
 * on this page navigates to start a rename any more, and a field nothing reads
 * is the `stateLine` smell the same review round named.
 * `?rename_folder={id}` is a real, held-open link (`NotesScreen.php` computes
 * `$isRenaming` from it), and this file's own rename form is local disclosure
 * state instead of a round trip — both are right, and a reader who lands on
 * that URL (a bookmark, a shared link, the back button) should still see the
 * form open, not the plain heading with no sign anything is different.
 * `useState` seeds from `rename.renaming` ONCE, on mount; the pencil opens and
 * Cancel closes the form locally thereafter — for the deep-link arrival
 * exactly as for the ordinary press, since once mounted there is only ever the
 * one, local, `onPress`-driven form.
 *
 * ⚠️ THE ACTUAL CONFIRM DIALOG AND THE WRITE ARE NOT DRAWN HERE. Tier A owns
 * no `window`/`fetch`; this file's trash control only calls
 * `onDeleteFolder(folderId, deleteForm)` and hands the container everything
 * it needs (`confirm`, `costs`, `action`) to ask and then post through
 * `write.ts` itself.
 *
 * ⚠️ `draggable` IS TRUSTED AS THE WHOLE ANSWER for whether the grip shows.
 * Blade's own grip condition is `$groupDrag && $groupFolder !== null &&
 * count($noteGroups['folders']) > 1` — a sibling count this component has no
 * way to know. Read as: `NoteGroupShape.draggable` already carries that
 * server-computed answer for the SHELF itself (distinct from each row's own
 * `draggable`, which governs note-level drag independently), so this file
 * only adds its own `folderId !== null` guard (a pseudo-group is never a
 * folder-drag item, whatever `draggable` says) rather than re-deriving the
 * sibling count itself.
 *
 * ⚠️ NO `data-notes-toggle` / `data-notes-group`. Both were `notes.js`'s own
 * hooks for its now-deleted `classList` fold, and no surviving module
 * (`web/noteMenu.ts`, `note-postit.js`, `note-cursor.js`) reads either —
 * grepped before dropping them. `data-folder-id`, `data-folder-drag`,
 * `data-notes-zone`, `data-zone-folder` and `data-notes-folder-grip` all
 * survive because the drag engine (§5.2) still reads them.
 *
 * ⚠️ THE SHARE CONTROL IS THE FIRST WAY A PERSON HAS EVER HAD TO PUBLISH A
 * SHELF. `routes/app.php` has carried `storeFolder`, `regenerateFolder` and
 * `destroyFolder` since sharing landed, `NoteShareController` has handled all
 * three, and nothing in `resources/js` or `resources/views` called any of them
 * — so a `published_notes` row with a `folder_id` could only be made by a
 * test, `sharedFolderIds()` was always empty, and every "this folder is
 * shared" warning on this screen was dead code guarding a state that could not
 * arise. This heading is where the button goes, because the shelf is the thing
 * being published.
 *
 * ⚠️ AND IT IS DRAWN ONLY WHERE `group.canShare` IS TRUE — the board OWNER on
 * the FOLDER's own board, which under a `/mine` span is not the screen's.
 * Publishing is not arranging: an editor gets no control at all rather than
 * one that 403s, which is the rule `pane.note.canShare` already follows.
 * `group.share` carries the address and is null for everybody else, so nothing
 * here can leak a token it was never handed.
 *
 * ⚠️ THE PANEL IS A MODAL, AND IT ONLY GETS TO BE ONE BECAUSE IT IS HOISTED
 * OUT OF THE LIST COLUMN. `NotePane`'s twin is `position: 'absolute'` over the
 * pane column, which clips nothing; this heading lives inside `NotesView`'s
 * list column, which is `overflow: 'hidden'` with a measured `maxHeight` and is
 * a `ScrollView` above 767px (`NotesView.tsx`'s own `listCap`/`ListColumn`) —
 * a box drawn there is cut off at the column's edge, and react-native-web
 * gives every `View` `z-index: 0`, so raising it would mean raising every
 * ancestor up to the column as well. v1 of this control answered that by
 * drawing the panel IN THE FLOW, between the heading and the rows: correct
 * about the clipping, and not what was wanted. A dialog is — and the only
 * dialog that column cannot cut off is one that does not live in it.
 *
 * ⚠️ SO THE SPLIT IS `SettingsDialog`'s, LINE FOR LINE: TIER A DRAWS THE
 * DIALOG'S CONTENT, THE TIER B HOST OWNS THE DIALOG. `@piju/ui`'s
 * `StyleSheet.create` refuses `position: 'fixed'` outright
 * (`packages/ui/style.ts`) and a portal is `react-dom`, so the backdrop,
 * `role="dialog"` + `aria-modal`, Escape, the backdrop press, the scroll lock,
 * the `inert` page underneath and the focus handling all belong to
 * `resources/js/web/app/notes/FolderShareDialogHost.tsx`. This file hands that
 * host its content through `hostShareDialog` — `TaskDetailView`'s own
 * `hoistPanel` seam, plus the two things a dialog needs that an anchored
 * popover does not: what it is called, and where focus goes back to.
 *
 * ⚠️ `hostShareDialog` ABSENT DRAWS IN THE FLOW, and that is the honest
 * fallback rather than a second design. A phone build has no document to
 * portal into and a bare Tier A render (every test in this file that does not
 * name a host) has no host at all; both get the same content, in the same
 * order, in place. What neither gets is a modal — which is why `Notes.tsx`
 * passes the host in the same commit this prop was added, exactly as
 * `Chrome::REACT` must gain a path in the commit that makes it React.
 *
 * ⚠️ TWO IDS ARE THE WHOLE OF WHAT THE HOST NEEDS FROM THIS FILE, AND THEY ARE
 * IDS RATHER THAN NODES BECAUSE TIER A MAY NOT HOLD A NODE. `titleId` is the
 * heading the host points `aria-labelledby` at — the panel's own visible
 * title, not a second string invented for screen readers, so the name a reader
 * hears is the name they can see. `openerId` is the heading control that
 * opened the dialog, which is where focus must land again on close: reading
 * `document.activeElement` at open time (the settings host's own way) is not
 * enough here, because a press on a react-native-web `Pressable` is a press on
 * a `<div tabindex="0">` and does not reliably focus it — so the control says
 * which node it is instead of hoping it was the active one.
 *
 * ⚠️ AND THE ✕ IS NOT DECORATION — A MODAL COVERS THE CONTROL THAT OPENED IT.
 * The inline panel closed by pressing the heading's share toggle a second
 * time; behind a backdrop that toggle cannot be reached, so the dialog needs a
 * way out of its own. `closeLabel` is `app.js.close_panel`, already on the
 * wire and already the ✕ inside every `NotesToolbar` panel head — no new
 * sentence was written for this.
 *
 * ⚠️ NEITHER THE CONFIRMATION NOR THE WRITE IS HERE, the rule the trash
 * control beside it already follows: every press hands the container the
 * folder id and the WHOLE `shareForm`, and the container asks (`confirmThen`)
 * and posts (`web/write.ts`). Tier A owns no `confirm` and no transport. ⚠️
 * That confirmation is a direct child of `<body>`, which is why the host draws
 * UNDER UIkit's own layer and spares it when it marks the page inert: "New
 * address" and "Stop sharing" both ask, and a question drawn behind — or
 * marked inert by — the panel that asked it is one nobody can answer. It was
 * a UIkit modal spared by `[uk-modal]` when this was written; it is
 * `ConfirmDialogHost.tsx`'s own portalled `[data-piju-confirm]` node now, and
 * round 5 retired the `[uk-modal]` clause once its last subject was deleted —
 * see `web/chrome/overlayInert.ts`'s `isOverlayExempt()`.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from '@piju/ui';

import { FieldInput } from '@piju/ui/components/FieldInput';
import { useTokens } from '@piju/ui/tokens';
import { NoteListRow, type NoteListRowShape, type NoteRowSelect } from './NoteListRow';
import type { NotePaneShare, NotePaneShareLabels } from './NotePane';

export interface NoteGroupRename {
  /** ALWAYS `/notes/folders/{id}/update` — F2. Never switches on `renaming`; see this file's own docblock. */
  action: string;
  /**
   * The `?rename_folder=` link that starts renaming, split out of `action`
   * (F2). Not read by this file — see this file's own docblock on why
   * neither the pencil nor Cancel takes an `href` at all. Optional only so
   * `NoteGroup.test.tsx`'s existing fixtures (out of this file's scope this
   * round) keep type-checking without naming it; `NotesScreen.php` always
   * ships it for a real folder.
   */
  /**
   * Blade's own bail-out link to the base query. No longer applied as a
   * navigable `href` anywhere in this file (F12 — see this file's own
   * docblock); kept on the wire only so this type, and
   * `NoteGroup.test.tsx`'s fixtures, still match what `NotesScreen.php`
   * ships.
   */
  cancelHref: string;
  value: string;
  /** The pencil trigger's own accessible name (`app.note_folder_rename`). */
  label: string;
  /** `app.note_folder_name`, the input's aria-label. Settled — see this file's own docblock. */
  nameLabel: string;
  /** `app.note_folder_rename_save`, the Save control's own text. Settled. */
  saveLabel: string;
  /** `app.note_cancel`, the Cancel control's own text. Settled. */
  cancelLabel: string;
  /**
   * Seeds the inline form open on arrival, for `?rename_folder={id}` — on
   * the wire, shipped by `NotesScreen.php`. See this file's own docblock.
   * Defaults to `false` (the deep link opens no form) when the field is
   * absent, which only a fixture built before this shipped would still do.
   */
  renaming?: boolean;
}

/**
 * The three folder-share endpoints, finished by the server.
 *
 * ⚠️ URLS, NOT AN ID, and it is this screen's oldest rule: Tier A cannot build
 * a path, and the last one this screen assembled in the browser
 * (`notes.js`'s reorder) 404'd on every drop for the life of the feature.
 * `rename.action` and `deleteForm.action` above follow the same rule.
 *
 * Non-null exactly when `canShare` is true AND the group is a real shelf —
 * never for the unfiled bucket or the pinned strip, which are not shelves and
 * cannot be published.
 */
export interface NoteGroupShareForm {
  /** POST — create the publication, or save the settings it already has. */
  action: string;
  /** POST — a new address; the old one dies at once. */
  regenerateUrl: string;
  /** POST — take it off the web. */
  revokeUrl: string;
  /** `app.note_folder_share`, the heading control's own accessible name. */
  label: string;
}

/**
 * Every word the folder share panel says — screen-level, said once, and handed
 * down whole. Null wherever no heading on the page may be shared.
 *
 * ⚠️ IT EXTENDS THE NOTE PANEL'S VOCABULARY RATHER THAN WIDENING IT. A folder
 * needs different words in exactly three places — what a folder publication IS
 * (`setHint`), what the heading's control is called (`shareFolder`), and the
 * word on a heading already out on the web (`sharedBadge`) — and
 * `revokeConfirm` is the note's own key carrying a folder's sentence, because
 * stopping takes every note in the shelf off the web at once. Adding those
 * three to `NotePaneShareLabels` itself would give that panel three keys it
 * never draws; declared here, the note panel gains nothing.
 *
 * ⚠️ AND IT IS DECLARED IN THIS FILE, NOT BESIDE `NotePaneShareLabels`. The
 * folder-share contract asks for it next to its parent in `NotePane.tsx`;
 * that file belongs to another batch this round and is not touched, so the
 * type lives with the component that reads it. Move it if `NotePane.tsx` is
 * ever open for editing again — nothing here depends on where it sits.
 */
export interface NoteFolderShareLabels extends NotePaneShareLabels {
  /**
   * ⚠️ THE ONE SENTENCE A NOTE'S PANEL HAS NO USE FOR, and the reason this
   * control needed its own vocabulary at all: *a folder shares as a set.*
   * Everything in it goes out together, and anything moved into it later
   * joins it — so somebody who read only `hint` has not been told that a note
   * dropped on this shelf next week is published too.
   */
  setHint: string;
  /** `app.note_folder_share` — the same string `shareForm.label` carries. */
  shareFolder: string;
  /** `app.share_folder_is_shared` — the word on a heading already published. */
  sharedBadge: string;
}

/**
 * Everything the Tier B host is told about the dialog it is being asked to
 * draw — see this file's own docblock on the split.
 *
 * ⚠️ STRINGS AND A NODE, NEVER A HANDLE. Tier A may not name an `HTMLElement`
 * (`TierAStaysPortableTest` refuses the word outright), so the two elements
 * the host has to reach — the title it names the dialog after, and the control
 * focus returns to — are named by id and looked up on the host's side.
 */
export interface NoteShareDialogFrame {
  /** The Tier A content: the panel, whole, exactly as it draws in the flow. */
  children: React.ReactNode;
  /** The dialog's visible heading, for `aria-labelledby`. */
  titleId: string;
  /** The heading's own share control — where focus goes back on close. */
  openerId: string;
  /** Escape, a backdrop press, the dialog's ✕. All three are the same act. */
  onClose: () => void;
}

/**
 * ⚠️ DRAW THIS PANEL AS A DIALOG INSTEAD OF IN THE FLOW — the frame's own
 * answer to "my column would cut this off". `TaskDetailView`'s `HoistPanel` is
 * the same seam for the same reason; this one carries a frame rather than a
 * bare node because a dialog, unlike a popover, has a name and an opener.
 *
 * `undefined` draws in the flow, which is what a caller with no document to
 * portal into wants — see this file's own docblock.
 */
export type HostNoteShareDialog = (frame: NoteShareDialogFrame) => React.ReactNode;

/** The fallback `hostShareDialog` stands in for: the content, where it was written. */
const inFlow: HostNoteShareDialog = (frame) => frame.children;

export interface NoteGroupDeleteForm {
  action: string;
  /** The dialog's own question — `folder_confirm_delete`. */
  confirm: string;
  /** What goes with the shelf — `folder_confirm_delete_cost`. `confirm-dialog.js` takes a list; §15 item 1. */
  costs: string[];
  /** `app.note_folder_delete`, the trash button's own accessible name. Settled — see this file's own docblock. */
  label: string;
}

export interface NoteGroupShape {
  /** The localStorage fold key: `'pinned'`, `'unfiled'` or `'folder-{id}'` — Blade's own `$groupKey`, byte-identical. */
  key: string;
  /** `null` for the pinned strip and the unfiled bucket. */
  folderId: number | null;
  /** `null` draws no heading at all, and this group cannot be folded — §6 item 1. */
  name: string | null;
  /** `'fas fa-thumbtack'` | `'fas fa-inbox'` | `'fas fa-folder'`. */
  glyph: string;
  count: number;
  /** The shelf's own workspace caption, drawn only on `/mine` reading more than one board. */
  where: string | null;
  /** The container's own state, handed back down. Ignored when `name === null`. */
  folded: boolean;
  /** `note_folder_empty`, drawn when this shelf has no rows. */
  emptyText: string | null;
  /** Whether the SHELF ITSELF can be picked up and reordered. See this file's own docblock on the grip. */
  draggable: boolean;
  /** Whether a note may be DROPPED here — SEPARATE from `draggable`. True for the unfiled bucket too. See this file's own docblock. */
  zone: boolean;
  rename: NoteGroupRename | null;
  deleteForm: NoteGroupDeleteForm | null;
  /**
   * ⚠️ MAY THIS READER PUBLISH THIS SHELF — `canManageSpace` on the FOLDER's
   * own board, which under a `/mine` span is not the screen's board. Always
   * false for the unfiled bucket and the pinned strip. See this file's own
   * docblock: false draws no control at all, never one that refuses.
   */
  /**
   * Whether this shelf is on the web — the bare fact, drawn for everybody.
   *
   * ⚠️ NOT `share !== null`. The publication below is withheld from anybody
   * who may not decide about it, because it carries the address; this is
   * what an EDITOR reads, and they need it because dragging a note into a
   * published shelf is what makes that note public.
   */
  shared: boolean;
  canShare: boolean;
  /**
   * The publication itself, or null when this shelf is not published — the
   * same object `pane.note.share` is.
   *
   * ⚠️ ALSO NULL FOR ANYBODY WITH `canShare === false`, because it carries the
   * address, and the address is a bearer credential. Whether a shelf is
   * published reaches everybody who can file a note into it (that is what the
   * globe on each row and the filing select's own "· Shared" are); the token,
   * the passphrase state and "last opened" reach only a reader who may decide
   * about it.
   */
  share: NotePaneShare | null;
  /** The three endpoints — see `NoteGroupShareForm`. Null wherever `canShare` is false. */
  shareForm: NoteGroupShareForm | null;
  rows: NoteListRowShape[];
  /** 0 at the top; the heading and its rows indent by it (D4). Absent = 0. */
  depth?: number;
  /** The shelf this one sits in, null at the top. */
  parentId?: number | null;
  /** Where "New subfolder" posts (the shelf's own board), or null when there is no level left or no right. */
  subfolderAction?: string | null;
  /**
   * "Shared via parent" — public because a folder above it is published (D4).
   * Drawn as a badge for everybody; the shelf then offers no share control of
   * its own, so it never looks private nor mints a second address.
   */
  sharedVia?: string | null;
  /**
   * The shelf's foot when it holds more than it loaded: "Show N more" with
   * the deeper URL, or at the cap a sentence with `href: null`. Absent on the
   * desktop and the phone, which hold every row.
   */
  more?: { label: string; href: string | null } | null;
}

/** Levels a shelf may sit at — `NoteFolder::MAX_DEPTH`. */
export const MAX_FOLDER_DEPTH = 3;

/** One shelf of the reading scope, as a "Move to…" picker needs it (D4). */
export interface FolderTreeEntry {
  id: number;
  parentId: number | null;
  /** Absent on a one-board screen; a move never leaves its board. */
  spaceId?: number;
  name: string;
  depth: number;
  /** Public — moving a folder under it publishes the moved subtree. */
  shared: boolean;
}

/** One place a shelf may move to: `id` null is the top level. */
export interface FolderMoveTarget {
  id: number | null;
  name: string;
  depth: number;
  shared: boolean;
  /** Where it already is — drawn, not pressable. */
  current: boolean;
}

/**
 * Where a shelf may go: the top level, then every shelf on its board except
 * its own subtree and any that would take the subtree past
 * {@link MAX_FOLDER_DEPTH} — the server's `moveFolder()` rule, said first so
 * the picker never offers a refusal.
 */
export function folderMoveTargets(tree: readonly FolderTreeEntry[], folderId: number, topLabel: string): FolderMoveTarget[] {
  const self = tree.find((one) => one.id === folderId);
  if (self === undefined) return [];

  let deepest = self.depth;
  // Depth-first, so a subtree is the run of deeper rows right after it.
  for (const one of tree.slice(tree.indexOf(self) + 1)) {
    if (one.depth <= self.depth) break;
    deepest = Math.max(deepest, one.depth);
  }
  const height = deepest - self.depth + 1;

  return [
    { id: null, name: topLabel, depth: 0, shared: false, current: self.parentId === null },
    ...tree
      // Its own subtree never fits (a descendant is deeper than the subtree allows), so only itself is named.
      .filter((one) => one.id !== folderId && (self.spaceId === undefined || one.spaceId === self.spaceId) && one.depth + 1 + height <= MAX_FOLDER_DEPTH)
      .map((one) => ({ id: one.id, name: one.name, depth: one.depth + 1, shared: one.shared, current: one.id === self.parentId })),
  ];
}

/** The words for "New subfolder" and "Move to…", screen-level like `shareLabels`. */
export interface NoteFolderTreeLabels {
  newSub: string;
  moveTo: string;
  topLevel: string;
  /** The rename form's Save/Cancel words are reused; this names the new box. */
  nameLabel: string;
}

export interface NoteGroupProps {
  group: NoteGroupShape;
  /** `null` draws no ⋯ on any row in this group. Forwarded straight to `NoteListRow`. */
  menuLabel: string | null;
  /**
   * `app.note_pinned` — the `title=` on a pinned row's thumbtack
   * (`note-row.blade.php:83`). Optional and forwarded, exactly as `menuLabel`
   * is: it belongs to no row of its own and every row of every group wants the
   * same word.
   */
  pinnedTitle?: string | null;
  /** `app.note_is_shared`, the globe's tooltip on a row somebody outside can read. */
  sharedTitle?: string | null;
  /** What the list is searched for, forwarded to every row's mark (D6). */
  query?: string | null;
  /**
   * The whole folder share panel's vocabulary, from the screen-level
   * `folderShareLabels` prop. `null` — or absent — draws no share control on
   * any heading, whatever a group's own `canShare` says: the server sends
   * these words only when at least one heading on the page may be shared, so
   * their absence and `canShare === false` everywhere are the same fact said
   * twice.
   */
  shareLabels?: NoteFolderShareLabels | null;
  /**
   * `app.js.close_panel` — the share dialog's own ✕.
   *
   * ⚠️ THE SCREEN'S WORD, NOT THE SHARE VOCABULARY'S, and that is why it is a
   * prop of its own rather than a twenty-eighth key on
   * `NoteFolderShareLabels`. `NotesToolbar` already draws its panel heads' ✕
   * from the same `labels.closePanel`, so the same sentence says the same
   * thing in both places and nothing new was added to `lang/{locale}/app.php`.
   *
   * Absent draws no ✕ at all — the in-flow fallback closes by pressing the
   * heading's toggle again, exactly as it always did, and only a modal needs a
   * way out of its own. See this file's own docblock.
   */
  closeLabel?: string;
  /**
   * Draw the share panel as a dialog rather than in the flow — see
   * `HostNoteShareDialog` and this file's own docblock. `Notes.tsx` supplies
   * `web/app/notes/FolderShareDialogHost`; a bare Tier A render supplies
   * nothing and gets the panel in place.
   */
  hostShareDialog?: HostNoteShareDialog;
  icon: (glyph: string) => React.ReactNode;
  onRowMenu: (id: number) => void;
  /** Bulk select, forwarded to every row — see `NoteRowSelect`. */
  select?: NoteRowSelect;
  /** Only called for a group whose `name !== null` — there is no control to fire it otherwise. */
  onToggleFold: (key: string) => void;
  /**
   * Save, on the inline rename form. `action` is handed back so the
   * container need not re-look-up this group's own `rename.action`.
   * Optional: a group with `rename === null` never draws the control that
   * would call it.
   */
  onRenameFolder?: (folderId: number, name: string, action: string) => void;
  /**
   * The trash press. Hands the WHOLE `deleteForm` up so the container can
   * ask `confirm`/`costs` and then post to `action` — this file draws no
   * dialog and makes no request of its own. Optional, for the same reason
   * `onRenameFolder` is.
   */
  onDeleteFolder?: (folderId: number, form: NoteGroupDeleteForm) => void;
  /**
   * Publish this shelf, or save the settings it already has.
   *
   * ⚠️ THE WHOLE FORM EVERY TIME, because the endpoint takes the whole form: a
   * switch that posted only itself would silently revert a title somebody had
   * typed and not yet saved. The container turns `options` into the request
   * body — `title`, `show_authors`, `follow_links`, `clear_passphrase`, and
   * `passphrase` only when it is not empty, because an ABSENT passphrase means
   * "leave it alone" and an empty one would take the lock off a page somebody
   * has already sent out.
   *
   * ⚠️ AND `form` COMES BACK UP WITH THE PRESS, exactly as `onDeleteFolder`'s
   * does: the container need not look this group up again, and the two cannot
   * disagree about which shelf was pressed.
   */
  onShareFolder?: (
    folderId: number,
    form: NoteGroupShareForm,
    options: { title: string; showAuthors: boolean; followLinks: boolean; passphrase: string; clearPassphrase: boolean }
  ) => void;
  /** A new address, killing the one that leaked. ⚠️ THE CONTAINER ASKS FIRST — this file draws no dialog. */
  onReshareFolder?: (folderId: number, form: NoteGroupShareForm) => void;
  /** Take the whole shelf off the web. ⚠️ THE CONTAINER ASKS FIRST, and with the FOLDER's own sentence. */
  onUnshareFolder?: (folderId: number, form: NoteGroupShareForm) => void;
  /** Download the shelf as a zip (D7) — any reader of a real folder; the container knows the endpoint. */
  downloadFolder?: { label: string; onPress: (folderId: number) => void };
  /** `app.js.note_folder_actions` — the heading's one ⋯ menu button's own word. */
  folderActionsLabel?: string;
  /**
   * Put the address on the clipboard and say so.
   *
   * ⚠️ THE CONTAINER'S JOB, for `NotePane.onCopy`'s own reason: the clipboard
   * is a browser API this tier does not have, and the write fails silently in
   * more browsers than it works in — which is why the address is also drawn as
   * selectable text beside the button.
   */
  onCopyShare?: (address: string) => void;
  /**
   * Every shelf in the reading scope, depth-first — what "Move to…" picks
   * from (D4). Absent draws no Move control.
   */
  folderTree?: readonly FolderTreeEntry[];
  /** "New subfolder" / "Move to…" words. Absent draws neither control. */
  treeLabels?: NoteFolderTreeLabels | null;
  /** Save on the inline "New subfolder" box; `action` is `group.subfolderAction` handed back. */
  onCreateSubfolder?: (parentId: number, name: string, action: string) => void;
  /**
   * A pick in "Move to…". `action` is `rename.action` (the update endpoint
   * takes `parent_id`); `intoShared` says the target is public, so the
   * container asks first — moving a folder there publishes its subtree.
   */
  onMoveFolder?: (folderId: number, parentId: number | null, action: string, intoShared: boolean) => void;
  /** A PREFIX. See `NoteListRow.tsx`'s own convention; rows get `{testID}-row-{id}`. */
  testID?: string;
}

export function NoteGroup(props: NoteGroupProps): React.ReactElement {
  const tokens = useTokens();
  const { group } = props;
  const canFold = group.name !== null;
  const isFolded = canFold && group.folded;
  const canRename = group.rename !== null && group.folderId !== null;
  const canDelete = group.deleteForm !== null && group.folderId !== null;
  const showGrip = group.draggable && group.folderId !== null;
  const shareWords = props.shareLabels ?? null;
  // ⚠️ ALL FOUR, AND `folderId` IS NOT REDUNDANT. `shareForm` is already gated
  // on a real shelf server-side; asserting it here is what lets every press
  // below hand a plain `number` up instead of a `number | null` the container
  // would have to re-check.
  const sharedVia = typeof group.sharedVia === 'string' && group.sharedVia !== '' ? group.sharedVia : null;
  const canShare =
    group.canShare && group.shareForm !== null && shareWords !== null && group.folderId !== null && sharedVia === null;

  // ⚠️ SEEDED ONCE, FROM THE WIRE — `?rename_folder={id}` is a real, held-open
  // link; see this file's own docblock. The pencil and Cancel own the form's
  // openness after mount; this initial value is never re-synced from a later
  // prop change.
  const [renaming, setRenaming] = useState(group.rename?.renaming ?? false);
  const [nameValue, setNameValue] = useState(group.rename?.value ?? '');
  // D4: the inline "New subfolder" box and the "Move to…" list, one at a time.
  const [tool, setTool] = useState<'sub' | 'move' | null>(null);
  const [subName, setSubName] = useState('');
  const depth = group.depth ?? 0;
  const words = props.treeLabels ?? null;
  const canAddSub = canRename && words !== null && props.onCreateSubfolder !== undefined
    && typeof group.subfolderAction === 'string' && depth + 1 < MAX_FOLDER_DEPTH;
  const canMove = canRename && words !== null && props.onMoveFolder !== undefined && props.folderTree !== undefined;
  const indent = depth * 16;

  const [shareOpen, setShareOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuToggle = React.useRef<{ focus(): void } | null>(null);
  const closeOnEscape = (event: { key: string }): void => {
    if (event.key === 'Escape' && menuOpen) { setMenuOpen(false); menuToggle.current?.focus(); }
  };
  const [copied, setCopied] = useState(false);
  // ⚠️ FOR THE HOVER STYLE FUNCTION CANNOT REACH: `.tasks-notes-heading-act`'s
  // icon (`packages/ui/primitives.tsx`'s own docblock on `onHoverIn`/
  // `onHoverOut`) — `Pressable`'s `style` callback reaches its OWN node, never
  // a child `Text`, so the glyph's colour needs the separate state
  // `HomeTaskRow.tsx:331`'s parent-link idiom already tracks the same way.
  // ⚠️ CONTROLLED, unlike the rename field above, and for the opposite reason:
  // nothing outside this component reads them on save. They are sent by a
  // callback this file calls itself, so they can simply be state.
  const [shareTitle, setShareTitle] = useState<string>(() => group.share?.title ?? '');
  const [sharePass, setSharePass] = useState('');
  const shareUrl = group.share?.url ?? null;

  // ⚠️ CORRECTED DURING RENDER, NOT IN AN EFFECT — `NotePane`'s own scar, and
  // it would be the same scar here. The title field below is
  // `key={`title-${shareUrl}`}`, so a new publication remounts it; `@piju/ui`'s
  // `TextInput` has no `value` prop at all (its own "UNCONTROLLED ONLY" rule),
  // so `defaultValue` is the only door onto what a freshly-mounted field shows
  // — and an uncontrolled field ignores every `defaultValue` that arrives after
  // that first mount. An effect correcting `shareTitle` runs AFTER this render
  // commits, one render too late: the remount has already happened with the
  // PREVIOUS publication's title, and the new field never sees the correction.
  // Comparing `shareUrl` against its own last-seen value HERE fixes the state
  // in the same render that changes the key, off the identical variable, so the
  // two can never fall out of step.
  const [seenShareUrl, setSeenShareUrl] = useState(shareUrl);

  if (seenShareUrl !== shareUrl) {
    setSeenShareUrl(shareUrl);
    setShareTitle(group.share?.title ?? '');
    setSharePass('');
    setCopied(false);
  }

  const rootTestID = props.testID === undefined ? undefined : `${props.testID}-${group.key}`;

  // ⚠️ ONE MENU, NOT SIX BUTTONS: each row hands off to the same panel, form or
  // act its own icon button used to.
  const actionRows: Array<{ key: string; icon: string; label: string; run: () => void }> = [];

  if (canShare && group.shareForm !== null && shareWords !== null) {
    actionRows.push({ key: 'share', icon: group.share === null ? 'fas fa-share-nodes' : 'fas fa-globe', label: group.shareForm.label, run: () => setShareOpen(true) });
  }
  if (props.downloadFolder !== undefined && group.folderId !== null) {
    const download = props.downloadFolder;
    actionRows.push({ key: 'download', icon: 'fas fa-download', label: download.label, run: () => { if (group.folderId !== null) download.onPress(group.folderId); } });
  }
  if (canAddSub && words !== null) {
    actionRows.push({ key: 'subfolder', icon: 'fas fa-folder-plus', label: words.newSub, run: () => setTool((was) => (was === 'sub' ? null : 'sub')) });
  }
  if (canMove && words !== null) {
    actionRows.push({ key: 'move', icon: 'fas fa-folder-tree', label: words.moveTo, run: () => setTool((was) => (was === 'move' ? null : 'move')) });
  }
  if (canRename) {
    actionRows.push({ key: 'rename', icon: 'fas fa-pen', label: group.rename?.label ?? '', run: openRename });
  }
  if (canDelete) {
    actionRows.push({ key: 'delete', icon: 'fas fa-trash-can', label: group.deleteForm?.label ?? '', run: handleDelete });
  }
  const rowTestID = props.testID === undefined ? undefined : `${props.testID}-row`;

  // ⚠️ BUILT FROM `group.key`, NOT FROM `testID`, AND THAT IS DELIBERATE.
  // These two ids are read by the Tier B host at runtime — `aria-labelledby`
  // and the focus restore — so they must exist on a page nobody is testing,
  // where `testID` is `undefined`. `group.key` is Blade's own `$groupKey`
  // (`'folder-9'`, `'unfiled'`, `'pinned'`), unique on the page by
  // construction, which is the same guarantee the fold's storage key already
  // rests on.
  const shareTitleId = `notes-share-title-${group.key}`;
  const shareOpenerId = `notes-share-${group.key}`;

  function openRename(): void {
    if (group.rename === null) return;
    setNameValue(group.rename.value);
    setRenaming(true);
    // ⚠️ AND THE SHARE DIALOG SHUTS. The rename form REPLACES the heading —
    // the share control included — so a dialog left open over it would be
    // named by, and would give focus back to, a control that no longer
    // exists: `openerId` would find nothing and the reader would land on
    // `<body>`. A modal covers the pencil while it is up, so with the host in
    // place a reader cannot reach this line with the dialog open — it is a
    // guard now rather than a path anybody takes. It stays because the in-flow
    // fallback CAN still reach it (nothing covers the pencil there), and
    // because one disclosure per heading is still the rule either way.
    setShareOpen(false);
  }

  function closeRename(): void {
    setRenaming(false);
  }

  function submitSub(): void {
    const trimmed = subName.trim();
    if (trimmed === '' || group.folderId === null || typeof group.subfolderAction !== 'string') return;
    props.onCreateSubfolder?.(group.folderId, trimmed, group.subfolderAction);
    setSubName('');
    setTool(null);
  }

  function moveTo(target: FolderMoveTarget): void {
    if (target.current || group.folderId === null || group.rename === null) return;
    props.onMoveFolder?.(group.folderId, target.id, group.rename.action, target.shared);
    setTool(null);
  }

  /**
   * Shut the dialog. One function, because Escape, the backdrop and the ✕ are
   * one act — and because the host closes by calling this rather than by
   * unmounting itself, so this component stays the only thing that knows
   * whether the panel is open.
   */
  function closeShare(): void {
    setShareOpen(false);
  }

  function submitRename(): void {
    if (group.rename === null || group.folderId === null) return;

    const trimmed = nameValue.trim();

    if (trimmed === '') return;

    props.onRenameFolder?.(group.folderId, trimmed, group.rename.action);
    setRenaming(false);
  }

  function handleDelete(): void {
    if (group.deleteForm === null || group.folderId === null) return;

    props.onDeleteFolder?.(group.folderId, group.deleteForm);
  }

  /**
   * Send the panel's fields, with whatever this press is changing on top.
   *
   * ⚠️ THE WHOLE FORM EVERY TIME, because the endpoint takes the whole form —
   * `NotePane`'s own `save()`, for the same reason: a switch that posted only
   * itself would silently revert a title somebody had typed and not saved.
   *
   * @param over What this press is changing.
   */
  function saveShare(over: { showAuthors?: boolean; followLinks?: boolean; clearPassphrase?: boolean }): void {
    if (group.shareForm === null || group.folderId === null) return;

    props.onShareFolder?.(group.folderId, group.shareForm, {
      title: shareTitle,
      showAuthors: over.showAuthors ?? group.share?.showAuthors ?? false,
      followLinks: over.followLinks ?? group.share?.followLinks ?? false,
      passphrase: sharePass,
      clearPassphrase: over.clearPassphrase ?? false,
    });

    setCopied(false);
  }

  const styles = StyleSheet.create({
    root: {
      flexDirection: 'column',
    },
    // `.tasks-notes-heading` (app.css:15907).
    heading: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2.4,
      paddingVertical: 5.6,
      paddingHorizontal: 8,
      backgroundColor: tokens['surface-2'],
    },
    grip: {
      width: 20,
      height: 20,
      alignItems: 'center',
      justifyContent: 'center',
    },
    gripGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      color: tokens.faint,
    },
    // `.tasks-notes-heading-toggle` (app.css:15915): `.74rem`/700, uppercase, muted.
    toggle: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      minWidth: 0,
      paddingVertical: 1.6,
      paddingHorizontal: 3.2,
    },
    caret: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      color: tokens.muted,
    },
    headingIcon: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17.76,
      color: tokens.muted,
    },
    headingName: {
      flexShrink: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17.76,
      fontWeight: 700,
      letterSpacing: 0.47,
      textTransform: 'uppercase',
      color: tokens.muted,
    },
    // `.tasks-notes-heading-where` (app.css:15951).
    headingWhere: {
      flexShrink: 3,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17.76,
      fontWeight: 700,
      color: tokens.faint,
    },
    // `.tasks-notes-heading-count` (app.css:15940).
    headingCount: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17.76,
      fontWeight: 600,
      color: tokens.faint,
    },
    // `.tasks-notes-heading-act` (app.css:15975): 24px square, faint.
    act: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 6,
      backgroundColor: 'transparent',
    },
    actGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 17.28,
      color: tokens.faint,
    },
    // `.tasks-notes-heading-act:hover` (`app.css:16605`): `background: var(--line);
    // color: var(--ink);` — restated whole, since this button has no border to
    // shift the way `nl-btn-ghost` did elsewhere.
    actHovered: {
      backgroundColor: tokens.line,
    },
    // `.tasks-notes-rename` (app.css:16001).
    renameForm: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      paddingVertical: 5.6,
      paddingHorizontal: 5.6,
      backgroundColor: tokens['surface-2'],
    },
    renameInput: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      color: tokens.ink,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderColor: tokens.line,
      borderRadius: 7,
      paddingVertical: 4.8,
      paddingHorizontal: 8,
    },
    renameSave: {
      paddingVertical: 4.8,
      paddingHorizontal: 9.6,
      borderRadius: 7,
      backgroundColor: tokens.accent,
    },
    // `.nl-btn-primary:hover` (`dispatch-shell.css:221`) — the deleted
    // `note-group.blade.php:56`'s Save wore `nl-btn nl-btn-primary nl-btn-sm`.
    // Only the background moves; the label's own colour (`on-accent`) does not.
    renameSaveHovered: {
      backgroundColor: tokens['accent-deep'],
    },
    renameSaveText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      fontWeight: 600,
      color: tokens['on-accent'],
    },
    renameCancelText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens.muted,
    },
    // ⚠️ THE BADGE ON A HEADING ALREADY OUT ON THE WEB. Drawn OUTSIDE the fold
    // toggle rather than inside it: it is a fact about the shelf, not part of
    // the control that folds it, and a word inside the press target reads as
    // something to press.
    sharedBadge: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.4,
      lineHeight: 15.6,
      fontWeight: 700,
      letterSpacing: 0.4,
      textTransform: 'uppercase',
      color: tokens['accent-deep'],
    },
    // ⚠️ THE DIALOG'S BODY, NOT A BOX — the host draws the box (the backdrop,
    // the radius, the shadow, the width cap), exactly as
    // `settings-dialog.css`'s `.piju-settings-overlay` does around
    // `SettingsDialog`. This is `NotePane`'s `sharePop` with the position, the
    // width and the shadow taken off; the rule the inline version drew under
    // the heading is gone with it, because inside a dialog it was a line
    // across the middle of nothing.
    sharePop: {
      padding: 12,
      gap: 10,
      backgroundColor: tokens.surface,
    },
    // The dialog's own head: the title it is named after, and the way out.
    shareHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    shareClose: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 6,
      backgroundColor: 'transparent',
    },
    shareCloseGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.muted,
    },
    shareTitleLine: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      fontWeight: 700,
      letterSpacing: 0.47,
      textTransform: 'uppercase',
      color: tokens.muted,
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
    // ⚠️ THE TWO ACTS THAT TAKE SOMETHING AWAY from people who already hold the
    // address, set apart above a rule so they read as the end of the panel
    // rather than as more settings — `NotePane`'s own arrangement.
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
    // `.tasks-notes-group-body` — undecorated in `app.css`, drawn as a plain column.
    body: {
      flexDirection: 'column',
    },
    bodyFolded: {
      display: 'none',
    },
    // D4's "Move to…" list: in the flow under the heading, like the rename form.
    movePop: {
      flexDirection: 'column',
      paddingVertical: 4,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderColor: tokens.line,
      borderRadius: 7,
    },
    moveItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 4,
      paddingRight: 8,
    },
    moveText: {
      flexShrink: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.ink,
    },
    moveCurrent: {
      flexShrink: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      fontWeight: 700,
      color: tokens.muted,
    },
    // `.tasks-notes-group-empty` (app.css:15993).
    empty: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      lineHeight: 18.24,
      color: tokens.faint,
      paddingVertical: 8,
      paddingHorizontal: 12,
    },
    more: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      lineHeight: 18.24,
      color: tokens.faint,
      paddingVertical: 8,
      paddingHorizontal: 12,
    },
    moreLink: {
      color: tokens.muted,
      fontWeight: 600,
      textDecorationLine: 'underline',
    },
  });

  const rootDataSet: Record<string, string> = {
    ...(group.folderId !== null ? { folderId: String(group.folderId) } : {}),
    ...(group.draggable && group.folderId !== null ? { folderDrag: '' } : {}),
  };

  // ⚠️ `group.zone`, NOT `group.draggable` — see this file's own docblock.
  // The unfiled bucket and every single-shelf board are a drop zone with no
  // grip at all.
  const zoneDataSet: Record<string, string> | undefined = group.zone
    ? { notesZone: '', zoneFolder: group.folderId !== null ? String(group.folderId) : '' }
    : undefined;

  /**
   * The share panel: what a folder publication is, what the address is, who
   * may read it, and how to stop.
   *
   * ⚠️ THE FIELDS OTHER THAN THE TWO SWITCHES ARE READ ON SAVE, not on every
   * keystroke. A controlled form here would need this heading to own a copy of
   * the publication and reconcile it with every answer the container gets back
   * — two descriptions of one row, and the one that drifts is the one on
   * screen.
   *
   * ⚠️ THE PASSPHRASE BOX IS EMPTY AND MEANS "UNCHANGED". The server keeps a
   * digest, so there is nothing to seed it with, and a box that looked full
   * would invite somebody to clear it thinking they were clearing the lock.
   * Taking the lock off is its own control, which is what `clear_passphrase`
   * is for.
   *
   * ⚠️ AND THE ADDRESS IS SELECTABLE TEXT AS WELL AS A COPY BUTTON. Clipboard
   * writes fail silently in more browsers than they work in — a permissions
   * prompt, an insecure origin, a webview — and somebody who cannot copy the
   * one thing this panel exists to give them has nothing.
   */
  function renderSharePanel(words: NoteFolderShareLabels, form: NoteGroupShareForm, folderId: number): React.ReactNode {
    const live = group.share;
    const panelTestID = rootTestID === undefined ? undefined : `${rootTestID}-share`;
    const at = (suffix: string): string | undefined =>
      panelTestID === undefined ? undefined : `${panelTestID}-${suffix}`;

    return (
      <View style={styles.sharePop} testID={at('pop')}>
        {/* ⚠️ A REAL HEADING WITH AN ID, WHICH IS HOW THE DIALOG GETS ITS
            NAME. The host points `aria-labelledby` here rather than repeating
            the word in an `aria-label`, so what a screen reader announces and
            what a reader can see are one string that cannot drift. */}
        <View style={styles.shareHead}>
          <Text id={shareTitleId} role="heading" aria-level={2} style={styles.shareTitleLine}>
            {words.title}
          </Text>

          {/* ⚠️ ONLY WHEN THE SCREEN SENT THE WORD. Absent, this is the
              in-flow panel it always was and the heading's own toggle is
              still the way out; a modal always has it, because behind a
              backdrop that toggle cannot be pressed. */}
          {props.closeLabel !== undefined && (
            <Pressable
              role="button"
              accessibilityLabel={props.closeLabel}
              title={props.closeLabel}
              onPress={closeShare}
              style={styles.shareClose}
              testID={at('close')}
            >
              <Text style={styles.shareCloseGlyph}>{props.icon('fas fa-xmark')}</Text>
            </Pressable>
          )}
        </View>

        {/* ⚠️ SAID IN BOTH STATES, AND IT IS THE WHOLE DIFFERENCE FROM A
            NOTE'S PANEL. A folder shares as a SET: everything in it goes out
            together, and anything moved into it later joins it. That is as
            true a week after publishing as it is on the press, so it is not
            tucked into the "not yet shared" branch. */}
        <Text style={styles.shareHint}>{words.setHint}</Text>

        {live === null ? (
          <>
            <Text style={styles.shareHint}>{words.hint}</Text>
            <Pressable
              role="button"
              onPress={() =>
                props.onShareFolder?.(folderId, form, {
                  title: '',
                  showAuthors: false,
                  followLinks: false,
                  passphrase: '',
                  clearPassphrase: false,
                })
              }
              style={styles.shareBtn}
              testID={at('do')}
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
                TextInput has no `editable` — it is a closed prop list — and a
                real input here would be a box somebody edits to no effect. */}
            <Text accessibilityLabel={words.address} style={styles.shareField} testID={at('url')}>
              {live.url}
            </Text>

            <View style={styles.shareRow}>
              <Pressable
                role="button"
                onPress={() => {
                  props.onCopyShare?.(live.url);
                  setCopied(true);
                }}
                style={styles.shareBtn}
                testID={at('copy')}
              >
                <Text style={styles.shareBtnText}>{copied ? words.copied : words.copy}</Text>
              </Pressable>

              {/* ⚠️ A REAL ANCHOR WITH `target`, and that attribute is what
                  makes it work rather than decoration on it. The container's
                  capture-phase click listener turns every same-origin
                  `<a href>` into an Inertia visit — which is how the note
                  panel's own Open first drew a published page inside Inertia's
                  error modal, unstyled — and its escape hatch is the anchor's
                  own `target`. Opening a second tab from script was the other
                  attempt and was worse: it navigated the tab the reader was
                  already on.

                  A real anchor also restores the modified clicks and "copy
                  link address", which is most of how somebody actually takes
                  an address out of a page. */}
              <Pressable
                href={live.url}
                hrefAttrs={{ target: '_blank', rel: 'noopener noreferrer' }}
                testID={at('open')}
              >
                <Text style={styles.shareQuiet}>{words.open}</Text>
              </Pressable>
            </View>

            <FieldInput
              key={`title-${shareUrl ?? ''}`}
              defaultValue={shareTitle}
              onChangeText={setShareTitle}
              placeholder={words.pageTitle}
              // ⚠️ `--faint`, NOT THE BROWSER'S DEFAULT derived from `color`
              // (`--ink` here) — Blade draws every placeholder in `--faint`
              // (`app-drawer.css:3160` and its two neighbours).
              placeholderTextColor={tokens.faint}
              accessibilityLabel={words.pageTitle}
              maxLength={160}
              style={styles.shareField}
              testID={at('title')}
            />

            <View style={styles.shareRow}>
              <Switch
                value={live.showAuthors}
                onValueChange={(on) => saveShare({ showAuthors: on })}
                accessibilityLabel={words.showAuthors}
                testID={at('authors')}
              />
              <Text style={styles.shareCheckLabel}>{words.showAuthors}</Text>
            </View>
            <Text style={styles.shareHint}>{words.showAuthorsHint}</Text>

            <View style={styles.shareRow}>
              <Switch
                value={live.followLinks}
                onValueChange={(on) => saveShare({ followLinks: on })}
                accessibilityLabel={words.followLinks}
                testID={at('links')}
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
              testID={at('passphrase')}
            />
            <Text style={styles.shareHint}>{live.locked ? words.lockedOn : words.lockedOff}</Text>

            <View style={styles.shareRow}>
              <Pressable role="button" onPress={() => saveShare({})} style={styles.shareBtn} testID={at('save')}>
                <Text style={styles.shareBtnText}>{words.save}</Text>
              </Pressable>

              {live.locked && (
                <Pressable role="button" onPress={() => saveShare({ clearPassphrase: true })} testID={at('unlock')}>
                  <Text style={styles.shareQuiet}>{words.passphraseClear}</Text>
                </Pressable>
              )}
            </View>

            <Text style={styles.shareHint}>{live.lastSeenSaid ?? words.neverSeen}</Text>

            {/* ⚠️ BUTTONS, NOT UNDERLINED WORDS — the two acts on this panel
                that take something away from people who already hold the
                address. The container asks before either. */}
            <View style={styles.shareEnd}>
              <Pressable
                role="button"
                onPress={() => props.onReshareFolder?.(folderId, form)}
                style={styles.shareBtnQuiet}
                testID={at('reshare')}
              >
                <Text style={styles.shareBtnQuietText}>{words.regenerate}</Text>
              </Pressable>
              <Pressable
                role="button"
                onPress={() => props.onUnshareFolder?.(folderId, form)}
                style={styles.shareBtnDanger}
                testID={at('revoke')}
              >
                <Text style={styles.shareBtnDangerText}>{words.revoke}</Text>
              </Pressable>
            </View>
          </>
        )}
      </View>
    );
  }

  return (
    <View style={styles.root} dataSet={rootDataSet} testID={rootTestID}>
      {canFold && group.rename !== null && renaming ? (
        <View style={[styles.renameForm, { paddingLeft: 5.6 + indent }]} testID={rootTestID === undefined ? undefined : `${rootTestID}-rename-form`}>
          <FieldInput
            style={styles.renameInput}
            defaultValue={group.rename.value}
            accessibilityLabel={group.rename.nameLabel}
            maxLength={120}
            autoFocus
            onChangeText={setNameValue}
            onSubmitEditing={submitRename}
            testID={rootTestID === undefined ? undefined : `${rootTestID}-rename-input`}
          />
          <Pressable
            style={({ hovered }) => [styles.renameSave, hovered && styles.renameSaveHovered]}
            disabled={nameValue.trim() === ''}
            onPress={submitRename}
            testID={rootTestID === undefined ? undefined : `${rootTestID}-rename-save`}
          >
            <Text style={styles.renameSaveText}>{group.rename.saveLabel}</Text>
          </Pressable>
          {/*
            ⚠️ NO `href` — F12. Cancel is a local state change (it only calls
            `closeRename`, undoing what the pencil's `onPress` did) and must
            navigate nowhere: the screen's one capture-phase click listener
            soft-visits ANY `href` unconditionally, which is exactly how this
            used to drop `?note=` and close the note the reader was reading.
            See this file's own docblock.
          */}
          <Pressable
            onPress={closeRename}
            testID={rootTestID === undefined ? undefined : `${rootTestID}-rename-cancel`}
          >
            <Text style={styles.renameCancelText}>{group.rename.cancelLabel}</Text>
          </Pressable>
        </View>
      ) : (
        canFold && (
          <View style={[styles.heading, { paddingLeft: 8 + indent }]}>
            {showGrip && (
              <View style={styles.grip} dataSet={{ notesFolderGrip: '' }}>
                <Text style={styles.gripGlyph}>{props.icon('fas fa-grip-vertical')}</Text>
              </View>
            )}

            <Pressable
              style={styles.toggle}
              accessibilityState={{ expanded: !isFolded }}
              onPress={() => props.onToggleFold(group.key)}
              testID={rootTestID === undefined ? undefined : `${rootTestID}-toggle`}
            >
              {/*
                ⚠️ AN ICON SWAP, NOT A ROTATION. `app.css:15968-15969` rotates
                `.tasks-notes-caret` -90deg via CSS transform under
                `.is-collapsed` — a class this row cannot carry. `@piju/ui`'s
                own `Style` type (`packages/ui/style.ts`) admits only
                `string | number | ShadowOffset`, so an RN-style
                `transform: [{ rotate }]` array does not type-check here
                either way. Swapping the glyph reaches the same reading (open
                = pointing down, folded = pointing at the row) with no style
                escape hatch needed.
              */}
              <Text style={styles.caret}>{props.icon(isFolded ? 'fas fa-chevron-right' : 'fas fa-chevron-down')}</Text>
              <Text style={styles.headingIcon}>{props.icon(group.glyph)}</Text>
              {/* ⚠️ `data-folder-name` — the shelf drag's own ghost preview reads `[data-folder-name]` (§5.2's `preview:` translation); without it the dragged ghost shows blank. */}
              <Text style={styles.headingName} dataSet={{ folderName: '' }} numberOfLines={1}>
                {group.name}
              </Text>
              {group.where !== null && (
                <Text style={styles.headingWhere} numberOfLines={1}>
                  {' · '}
                  {group.where}
                </Text>
              )}
              <Text style={styles.headingCount}>{group.count}</Text>
            </Pressable>

            {/* ⚠️ THE WORD, NOT ONLY THE GLYPH. A heading is a wide, quiet row
                and the globe below is 11px of it; the badge is what a reader
                scanning nine shelves for the public one actually sees. Drawn
                only from `group.share`, which is null for anybody who may not
                decide about this shelf — an editor is told a folder is shared
                by the globe on each of its rows, never by a badge on a control
                they do not have. */}
            {canShare && group.share !== null && shareWords !== null && (
              <Text
                style={styles.sharedBadge}
                testID={rootTestID === undefined ? undefined : `${rootTestID}-share-badge`}
              >
                {shareWords.sharedBadge}
              </Text>
            )}

            {sharedVia !== null && (
              <Text
                style={styles.sharedBadge}
                title={sharedVia}
                testID={rootTestID === undefined ? undefined : `${rootTestID}-shared-via`}
              >
                {props.icon('fas fa-globe')} {sharedVia}
              </Text>
            )}

            {actionRows.length > 0 && (
              <Pressable
                style={({ hovered }) => [styles.act, (hovered || menuOpen) && styles.actHovered]}
                // ⚠️ THE ID IS LOAD-BEARING, NOT A TEST HOOK. The Tier B host
                // looks this element up by it to put focus back where the
                // reader left it when the share dialog closes — see this
                // file's own docblock. The menu shuts on every pick, so the
                // button is on screen when the dialog goes.
                id={shareOpenerId}
                ref={(node) => { menuToggle.current = node; }}
                onKeyDown={closeOnEscape}
                aria-haspopup="menu"
                accessibilityLabel={props.folderActionsLabel}
                title={props.folderActionsLabel}
                accessibilityState={{ expanded: menuOpen }}
                onPress={() => setMenuOpen((open) => !open)}
                testID={rootTestID === undefined ? undefined : `${rootTestID}-actions`}
              >
                <Text style={styles.actGlyph}>{props.icon('fas fa-ellipsis')}</Text>
              </Pressable>
            )}
          </View>
        )
      )}

      {/* ⚠️ IN THE FLOW, UNDER THE HEADING, like "Move to…" below: the list
          column clips an absolute popup and every View is its own stacking
          context — see handbook/frontend/popovers. */}
      {menuOpen && actionRows.length > 0 && (
        <View role="menu" aria-label={props.folderActionsLabel} style={[styles.movePop, { marginLeft: indent }]} testID={rootTestID === undefined ? undefined : `${rootTestID}-actions-menu`}>
          {actionRows.map((row) => (
            <Pressable
              key={row.key}
              role="menuitem"
              accessibilityLabel={row.label}
              accessibilityState={row.key === 'subfolder' || row.key === 'move' ? { expanded: tool === (row.key === 'move' ? 'move' : 'sub') } : undefined}
              onKeyDown={closeOnEscape}
              onPress={() => { setMenuOpen(false); row.run(); }}
              style={({ hovered }) => [styles.moveItem, { paddingLeft: 8 }, hovered && styles.actHovered]}
              testID={rootTestID === undefined ? undefined : `${rootTestID}-${row.key}`}
            >
              <Text style={styles.actGlyph}>{props.icon(row.icon)}</Text>
              <Text style={styles.moveText} numberOfLines={1}>{row.label}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {/* ⚠️ THROUGH THE FRAME, WHICH TAKES IT OUT OF THIS COLUMN — see
          `HostNoteShareDialog` and this file's own docblock. The element sits
          here, between the heading and the rows, because that is where the
          fallback draws and because the panel is about the SHELF rather than
          about what is on it: folding the notes away is not a reason to take
          away the address of the page they are published at, and neither is
          moving the box to the document's own root. */}
      {shareOpen && canShare && group.shareForm !== null && shareWords !== null && group.folderId !== null
        ? (props.hostShareDialog ?? inFlow)({
            children: renderSharePanel(shareWords, group.shareForm, group.folderId),
            titleId: shareTitleId,
            openerId: shareOpenerId,
            onClose: closeShare,
          })
        : null}

      {tool === 'sub' && canAddSub && words !== null && group.rename !== null && (
        <View style={[styles.renameForm, { paddingLeft: 5.6 + indent + 16 }]} testID={rootTestID === undefined ? undefined : `${rootTestID}-subfolder-form`}>
          <FieldInput
            style={styles.renameInput}
            defaultValue=""
            placeholder={words.newSub}
            placeholderTextColor={tokens.faint}
            accessibilityLabel={words.nameLabel}
            maxLength={120}
            autoFocus
            onChangeText={setSubName}
            onSubmitEditing={submitSub}
            testID={rootTestID === undefined ? undefined : `${rootTestID}-subfolder-input`}
          />
          <Pressable
            style={({ hovered }) => [styles.renameSave, hovered && styles.renameSaveHovered]}
            disabled={subName.trim() === ''}
            onPress={submitSub}
            testID={rootTestID === undefined ? undefined : `${rootTestID}-subfolder-save`}
          >
            <Text style={styles.renameSaveText}>{words.newSub}</Text>
          </Pressable>
          <Pressable onPress={() => setTool(null)} testID={rootTestID === undefined ? undefined : `${rootTestID}-subfolder-cancel`}>
            <Text style={styles.renameCancelText}>{group.rename.cancelLabel}</Text>
          </Pressable>
        </View>
      )}

      {tool === 'move' && canMove && words !== null && group.folderId !== null && (
        <View role="menu" aria-label={words.moveTo} style={[styles.movePop, { marginLeft: indent }]} testID={rootTestID === undefined ? undefined : `${rootTestID}-move-list`}>
          {folderMoveTargets(props.folderTree ?? [], group.folderId, words.topLevel).map((target) => (
            <Pressable
              key={target.id ?? 'top'}
              role="menuitem"
              disabled={target.current}
              accessibilityState={{ selected: target.current }}
              onPress={() => moveTo(target)}
              style={({ hovered }) => [styles.moveItem, { paddingLeft: 8 + target.depth * 14 }, hovered && !target.current && styles.actHovered]}
              testID={rootTestID === undefined ? undefined : `${rootTestID}-move-${target.id ?? 'top'}`}
            >
              <Text style={styles.actGlyph}>{props.icon(target.id === null ? 'fas fa-layer-group' : 'fas fa-folder')}</Text>
              <Text style={target.current ? styles.moveCurrent : styles.moveText} numberOfLines={1}>{target.name}</Text>
              {target.shared && <Text style={styles.actGlyph}>{props.icon('fas fa-globe')}</Text>}
            </Pressable>
          ))}
        </View>
      )}

      <View style={[styles.body, isFolded ? styles.bodyFolded : undefined, indent > 0 ? { paddingLeft: indent } : undefined]} dataSet={zoneDataSet} testID={rootTestID === undefined ? undefined : `${rootTestID}-body`}>
        {group.rows.length === 0
          ? group.emptyText !== null && <Text style={styles.empty}>{group.emptyText}</Text>
          : group.rows.map((row) => (
              <NoteListRow key={row.id} row={row} menuLabel={props.menuLabel} pinnedTitle={props.pinnedTitle} sharedTitle={props.sharedTitle} query={props.query} icon={props.icon} onRowMenu={props.onRowMenu} select={props.select} testID={rowTestID} />
            ))}
      </View>
      {/* ⚠️ A SIBLING OF THE ZONE, NEVER INSIDE IT: every direct child of the
          zone is a drag item, and an `<a>` there would block a drag. A real
          link, like every other on this screen; the container soft-visits it. */}
      {group.more != null && !isFolded && (
        group.more.href === null
          ? <Text style={[styles.more, { paddingLeft: 12 + indent }]} testID={rootTestID === undefined ? undefined : `${rootTestID}-more`}>{group.more.label}</Text>
          : (
            <Pressable href={group.more.href} style={{ paddingLeft: indent }} testID={rootTestID === undefined ? undefined : `${rootTestID}-more`}>
              <Text style={[styles.more, styles.moreLink]}>{group.more.label}</Text>
            </Pressable>
          )
      )}
    </View>
  );
}
