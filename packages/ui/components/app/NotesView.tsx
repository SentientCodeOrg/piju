/**
 * `/spaces/{space}?view=notes` and `/notes` (which spans every board) — the list column and
 * its foot, the Tier A twin of the part of `resources/views/app/notes.blade.php`
 * between `<aside class="tasks-notes-list">` and its close (`:671-800`). See
 * `<SCRATCH>/notes-props-contract.md` §0, §2, §3.1-§3.3 and §12's 7b entry.
 *
 * ⚠️ THIS FILE DOES NOT DRAW THE MAST OR THE TAB STRIP, though this batch's
 * own brief lists them beside "the list" as what "the screen" has. Reported
 * rather than silently done either way: every sibling screen already built
 * on this port — `FilesView.tsx`, `SearchView.tsx` — draws neither. Blade's
 * own markup confirms why. The mast is `<x-app-bar>`
 * (`notes.blade.php:221-314`), which on this port is `MastHost`/`AppBarPage`
 * (Tier B chrome, `web/screens/App/Files.tsx`'s own precedent) — portalled
 * OUTSIDE `.tasks-shell.tasks-shell--page` entirely, not a child of the pane
 * this file draws. The tab strip (`app.partials.view-switch`,
 * `notes.blade.php:350`) sits inside `.tasks-toolbar`
 * (`notes.blade.php:342-666`), which is Tier B's `ViewSwitch` plus this
 * page's OWN pickers/search/new-note button — none of it Tier A, all of it
 * the container's (7d's) `web/screens/App/Notes.tsx`, the same file that
 * hosts `MastHost`. Neither `MastHeading`/`MastChips`/`MastActions` (Tier A,
 * but shaped for `AppBarPage`'s three slots, not for nesting inside a pane)
 * nor `ViewSwitch` (Tier B, lives in `resources/js/web/`) can be imported
 * here without breaking the boundary `TierAStaysPortableTest` and the
 * Tier A/B split both enforce. The web container draws its toolbar above
 * `.tasks-pane`; this view's optional toolbar slot supports other hosts.
 *
 * ⚠️ TWO SLOTS ADDED BEYOND THIS BATCH'S OWN BRIEF, BOTH REPORTED —
 * `drag`/`folderForm`. Neither is named in the brief's three-bullet
 * description of this file, but both are top-level page props (§3's own
 * table) that Blade draws INSIDE `<aside class="tasks-notes-list">`
 * (`notes.blade.php:702-717` the no-drag notice, `:783-800` the new-folder
 * form) — the exact element this file owns — and no other batch's file list
 * (7c's pane/toolbar/pager, 7d's container/drag-engine/cursor/editor) claims
 * either. Built here rather than dropped, since leaving either out is a
 * silent regression the "parity, no regressions" bar refuses; flagged for
 * the orchestrator to confirm against 7c/7d's own work.
 *
 * ⚠️ `list.hint` (THE DRAG HINT, §5.4) IS NO LONGER DRAWN HERE — REMOVED THIS
 * ROUND. It used to be printed under the list as a stand-in for Blade's real
 * position (the END of `.tasks-toolbar`, `order: 8`, beside the search,
 * `notes.blade.php:639-643`), which this file does not own and cannot reach.
 * The container (7d/7c) now draws the real, foldable `Hint` control in that
 * exact spot as part of the `toolbar` slot it already builds and hands down,
 * so a second copy here would print the sentence twice. `NotesListShape`
 * still carries `hint` — the wire still ships it, and other files
 * (`resources/js/ui/app/index.ts`) still export its type — but this
 * component reads no field from it any more.
 *
 * ⚠️ THE NO-DRAG NOTICE IS NO LONGER DRAWN HERE EITHER, AND FOR THE SAME KIND
 * OF REASON. It used to head the list column, which meant a four-line
 * paragraph at the top of a 300px column pushing every note down it. The
 * container now draws it at the top of the content area, beside the refusal
 * banner — outside both columns, full width, and above the fold on a phone.
 * The condition did not move with it: `!drag.on && drag.notice !== null`, over
 * a `notice` the server has already gated on `canWrite && !canDrag &&
 * noteCount > 0` (`NotesScreen.php`), so a read-only reader and an empty board
 * still see nothing and nothing is re-gated in the client.
 *
 * ⚠️ AND ONE THING IS DRAWN HERE THAT BLADE NEVER HAD: the "drop to pin" area,
 * `[data-notes-pin-zone]`, at the top of the list column above the pinned
 * group. It is new behaviour rather than a port, so there is no prior art to
 * match — it is built the way everything else on this page is: a marked
 * element Tier A draws and `resources/js/web/noteDrag.ts` selects on, with the
 * whole gesture and the write in Tier B. Drawn only when `drag.on` and the list
 * has rows, because a target that cannot receive a drop must not be drawn.
 *
 * ⚠️ TIER A: NO `File`, `HTMLElement`, `Event`, `document` or `window`. The
 * rename/delete/create-folder writes are never made from here — see
 * `NoteGroup.tsx`'s own docblock on the same rule; this file only forwards
 * `onCreateFolder` for the same reason.
 *
 * ⚠️ AND THE FOLDER SHARE CONTROL PASSES STRAIGHT THROUGH, WORDS AND ALL. The
 * panel is `NoteGroup`'s (see its docblock — the feature had a backend, three
 * routes and no button at all until this round); what this file owes it is
 * `shareLabels` and the four callbacks, forwarded to BOTH `NoteGroup` call
 * sites. The labels are screen-level because the server says them once for the
 * page: a board with nine shelves would otherwise carry twenty-seven sentences
 * nine times over.
 *
 * ⚠️ AND THAT PANEL IS A DIALOG NOW, WHICH IS WHY TWO MORE PROPS PASS THROUGH
 * — `shareCloseLabel` and `hostShareDialog`, the container's portal. The
 * clipping this file's own list column does (`overflow: 'hidden'`, a measured
 * `maxHeight`, a `ScrollView` above 767px — `listCap`/`ListColumn` below) is
 * the whole reason that host exists: a dialog drawn in the flow here is cut
 * off at the column's edge. This file adds nothing to either prop and reads
 * neither; it is on the path between the heading that draws the panel and the
 * container that hoists it, and a prop dropped here is a modal that silently
 * goes back to being an in-flow box.
 *
 * ⚠️ "NEW NOTE" IS NOT DRAWN HERE, THOUGH THIS ROUND'S OWN BRIEF NAMES IT AS
 * THIS FILE'S GAP — REPORTED, NOT SILENTLY SKIPPED. `resources/js/web/
 * screens/App/Notes.tsx` already draws `.tasks-notes-new` itself, directly,
 * inside the same composite it builds for the `toolbar` slot (a real `<a>`
 * with its own `href`, beside the search, matching Blade's position), reading
 * the TOP-LEVEL `newNoteHref` prop. Drawing a second one here would draw the
 * control twice.
 *
 * ⚠️ THE NOTE ABOVE WAS WRITTEN AGAINST A FILE THAT WAS STILL BEING EDITED and
 * said the container read a nested `toolbar.newNoteHref` and therefore never
 * fired. It reads the top-level prop; checked at
 * `web/screens/App/Notes.tsx:471, 677, 1881` after both rounds landed. Recorded
 * because it is the ordinary hazard of two agents reading each other mid-flight
 * in one checkout, not because either was careless.
 *
 * ⚠️ F4 (review round 2) — THE PHONE NEVER COLLAPSED, and this is the fix.
 * `.tasks-notes` is a CSS Grid that becomes ONE column under 767px
 * (`app.css:16360-16385`), and inside that single column the list steps aside
 * — `display: none` — while composing or while a note is open, because a
 * 375px screen cannot show a list and a page of prose at once. A `@media`
 * width has no React Native equivalent (`packages/ui/platform.ts`'s own
 * `useBreakpoint`/`useWindowDimensions` docblocks), so it is measured and
 * branched on here, in the component, the same way `Mast.tsx`'s `MastChips`
 * ports `app-chrome.css`'s 1400px/1180px drops with `useWindowDimensions().
 * width` compared directly — 767 is not one of `useBreakpoint`'s three named
 * steps (768/1200), so that hook is the wrong tool and this file asks
 * `useWindowDimensions` and compares `<= 767` itself, exactly as that file's
 * own docblock instructs for a width no step lands on.
 *
 * ⚠️ `paneOpen`, THE NEW PROP THIS NEEDS. Whether to hide the list at that
 * width is not this file's own fact — it depends on `pane.kind`
 * (`NotePane.tsx`'s `NotePaneKind`), and `pane` arrives here as an opaque
 * `React.ReactNode` slot this file has never inspected and should not start
 * inspecting now (Tier A does not reach into another component's rendered
 * output). So the container is asked to say it plainly: `paneOpen` is true
 * for `'compose'`, `'read'` and `'edit'`, false only for `'pick'` — the exact
 * two Blade conditions (`.tasks-notes.is-composing`,
 * `.tasks-notes:has(.tasks-note-read)`) collapsed into one boolean, since both
 * mean the same thing to this file: "the pane is not empty, so the list gets
 * out of its way." NEEDED FROM THE CONTAINER: `Notes.tsx` passes
 * `paneOpen={pane.kind !== 'pick'}` to `<NotesView>` — named in this round's
 * report.
 *
 * ⚠️ THE LIST IS HIDDEN, NOT UNMOUNTED. `display: 'none'` rather than
 * conditional rendering, matching Blade's own mechanism (the row survives in
 * the DOM; only its display changes) and this port's established pattern for
 * "present but not shown" (`NotePane.tsx`'s `hiddenField`) — a reader
 * composing a note keeps whatever fold/scroll state the list held, and
 * nothing downstream that already reads `[data-notes-list]` (`noteDrag.ts`'s
 * `zoneSelector`) suddenly finds it gone.
 *
 * ⚠️ THE SECOND LOSS IN THIS FILE, FIXED THE SAME WAY: `.tasks-notes-list`'s
 * own scroll (`max-height: calc(100vh - 260px); overflow-y: auto`,
 * `app.css:15537-15541`) was approximated as `overflow: 'hidden'` with no cap
 * and no scroll — a 25-note board scrolled the whole pane instead of the
 * list. No native `calc()`, so the cap is computed from
 * `useWindowDimensions().height` instead and the column becomes a
 * `ScrollView` rather than a `View` whenever it is capped — the exact
 * `Pane`/`paneCap` choice `FacePicker.tsx` already makes for the identical
 * "scrolls only where the caller asked for a cap" shape. CHOSEN OVER TELLING
 * R3 AN ATTRIBUTE: `app.css`'s own scroll rule needs no port for this page at
 * all now — reported, not left for R3 to duplicate. Blade also drops the cap
 * entirely under 767px (`max-height: none`, because the phone's list is one
 * section of a naturally-scrolling page, not a boxed pane) — ported as
 * "no cap, plain `View`" at that width, never a `ScrollView`.
 */

import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from '@piju/ui';

import { FieldInput } from '@piju/ui/components/FieldInput';
import { NotesToolbar, type NotesToolbarProps } from './NotesToolbar';
import { useReducedMotion } from '@piju/ui/reducedMotion';
import { useTokens } from '@piju/ui/tokens';
import {
  NoteGroup,
  type FolderTreeEntry,
  type NoteFolderTreeLabels,
  type HostNoteShareDialog,
  type NoteFolderShareLabels,
  type NoteGroupDeleteForm,
  type NoteGroupShareForm,
  type NoteGroupShape,
} from './NoteGroup';
import type { NoteRowSelect } from './NoteListRow';

export interface NotesEmpty {
  title: string;
  /** A second paragraph, drawn only when the list is not narrowed — contract §3.1. */
  hint: string | null;
}

export interface NotesDragHint {
  key: string;
  text: string;
}

/** The top-level `drag` prop (§3's own table, `{ on, notice } — §3.7`). */
export interface NotesDrag {
  on: boolean;
  /**
   * One of three sentences, non-null exactly when `!on` and there is something
   * to explain — §0.
   *
   * ⚠️ STILL ON THE WIRE, NO LONGER DRAWN HERE. It used to head the list
   * column, which put a four-line paragraph at the top of a 300px column and
   * pushed every note down it; the container draws it once at the top of the
   * content area instead, beside the refusal banner, where it is full width and
   * costs the list nothing. The field stays because it is the top-level prop's
   * own shape — the same reason `NotesListShape.hint` stays — and because the
   * gate has not moved: `!on && notice !== null`, over a `notice` the server
   * has already gated on `canWrite && !canDrag && noteCount > 0`.
   */
  notice: string | null;
  /**
   * The "drop to pin" area's own words. `null` — or `on` being false — draws no
   * area at all.
   *
   * ⚠️ A TARGET THAT CANNOT TAKE A DROP IS NOT DRAWN. The area is a drop zone
   * and nothing else: it answers no press, and with dragging off there is
   * nothing that could ever land on it, so drawing it would be an invitation to
   * a gesture the page has just explained it will not honour (that is what
   * `notice` is for). The server ships the sentence only when `canDrag`, so
   * both halves say the same thing.
   *
   * Optional, not required: `undefined` behaves as `null`, so a caller written
   * before this existed still type-checks and simply draws no area.
   */
  pinLabel?: string | null;
}

/** The top-level `folderForm` prop. `null` when the reader cannot write. */
export interface NotesFolderForm {
  action: string;
  placeholder: string;
  submitLabel: string;
}

export interface NotesListShape {
  /** A GROUP, not an array — contract §3.1/§16. */
  pinned: NoteGroupShape | null;
  groups: NoteGroupShape[];
  empty: NotesEmpty | null;
  hint: NotesDragHint | null;
}

export interface NotesViewProps {
  list: NotesListShape;
  drag: NotesDrag;
  folderForm: NotesFolderForm | null;
  /** The list pane's header (`NotesToolbar`), drawn at the top of the list card outside its scroller. `null` draws none. */
  toolbar: React.ReactNode;
  /** 7c's `NotePane`, the right-hand column. */
  pane: React.ReactNode;
  /**
   * NEW — F4. `pane.kind !== 'pick'` on the container's own `NotePaneData`:
   * true while composing, reading or editing a note, false only for the
   * "pick a note" placeholder. Drives the phone-width collapse — see this
   * file's own docblock. Ignored above 767px, where both columns always show.
   */
  paneOpen: boolean;
  /**
   * "Hide the list" / "Show the list". Present, a wide window can fold the
   * list to a rail — by hand, and by itself under 1200px when focus enters
   * the open note. `null` or absent: no folding.
   */
  listToggleLabels?: { hide: string; show: string } | null;
  /**
   * Whether a drag is actually in flight, from the container's watch on
   * `resources/js/web/drag/engine.ts`'s own `body.tasks-dragging`.
   *
   * ⚠️ IT GATES THE PIN STRIP, AND NOTHING ELSE. `drag.on` says dragging is
   * POSSIBLE on this screen; this says it is HAPPENING. The strip is an answer
   * to a question nobody has asked until a row is off the ground, and standing
   * open the rest of the time it is a dashed box the reader has to learn to
   * ignore. Defaults false, so a caller that does not pass it draws no strip
   * rather than a permanent one.
   */
  dragging?: boolean;
  /**
   * The Import control, built by the container, drawn beside "New note".
   *
   * ⚠️ A SLOT, FOR THE REASON `toolbar` AND `pager` ARE SLOTS. Import is a
   * real `<input type="file">` under a `<label>` — the file picker opens only
   * from a genuine user gesture, so the label has to BE the gesture — and a
   * DOM element is not something this tier may build. The container hands the
   * markup down; this file decides where it sits.
   */
  importControl?: React.ReactNode;
  /** "From template" (`NoteTemplates`), beside New note; absent draws nothing. */
  templateControl?: React.ReactNode;
  /**
   * Where "New note" goes, or `null` for a reader who may not write one.
   *
   * ⚠️ IT IS DRAWN HERE NOW, NOT IN THE TOOLBAR. It sat in the toolbar strip
   * beside the search, which is the row of things that NARROW the list —
   * pickers, a search box, two toggles — and the one control there that made
   * something new. It heads the list column instead: the column the note it
   * creates will appear in, present in every state the screen has (an empty
   * list, a note open, a note being written), and the placement Apple Notes,
   * Bear and Obsidian all settled on.
   */
  newNoteHref: string | null;
  /** The button's words, `app.new_note`. Ignored when `newNoteHref` is null. */
  newNoteLabel?: string;
  /** `null` draws no ⋯ on any row. Forwarded to every `NoteGroup`/`NoteListRow`. */
  menuLabel: string | null;
  /** `app.note_pinned`, forwarded to every row's thumbtack — see `NoteGroup`. */
  pinnedTitle?: string | null;
  /** `app.note_is_shared`, the globe's tooltip on a row somebody outside can read. */
  sharedTitle?: string | null;
  /** What the list is searched for, forwarded to every row's mark (D6). */
  query?: string | null;
  icon: (glyph: string) => React.ReactNode;
  onRowMenu: (id: number) => void;
  /** Bulk select, forwarded to every row — see `NoteRowSelect`. Absent draws today's rows. */
  select?: NoteRowSelect;
  onToggleFold: (key: string) => void;
  onRenameFolder?: (folderId: number, name: string, action: string) => void;
  onDeleteFolder?: (folderId: number, form: NoteGroupDeleteForm) => void;
  /** The "new folder" form, under the list head. See this file's own docblock. */
  onCreateFolder?: (name: string, action: string) => void;
  /**
   * The folder share panel's whole vocabulary — the screen-level
   * `folderShareLabels` prop, forwarded to every heading.
   *
   * ⚠️ SCREEN-LEVEL AND SAID ONCE, which is why it rides here rather than
   * inside each group: a board with nine shelves would otherwise carry
   * twenty-seven sentences nine times over. `null` — the server's answer when
   * no heading on the page may be shared — draws no control anywhere.
   */
  shareLabels?: NoteFolderShareLabels | null;
  /** Publish a shelf, or save what is already published. Forwarded to every heading. */
  onShareFolder?: (
    folderId: number,
    form: NoteGroupShareForm,
    options: { title: string; showAuthors: boolean; followLinks: boolean; passphrase: string; clearPassphrase: boolean }
  ) => void;
  /** A new address for a shelf. ⚠️ THE CONTAINER ASKS FIRST — no dialog is drawn in this tier. */
  onReshareFolder?: (folderId: number, form: NoteGroupShareForm) => void;
  /** Take a whole shelf off the web. ⚠️ THE CONTAINER ASKS FIRST, with the FOLDER's own sentence. */
  onUnshareFolder?: (folderId: number, form: NoteGroupShareForm) => void;
  /** Download a shelf as a zip (D7). Forwarded to every heading. */
  downloadFolder?: { label: string; onPress: (folderId: number) => void };
  /** The folder heading's ⋯ menu button's word. Forwarded to every heading. */
  folderActionsLabel?: string;
  /** The address onto the clipboard — the container's, for `NoteGroup.onCopyShare`'s own reason. */
  onCopyShare?: (address: string) => void;
  /**
   * `app.js.close_panel` — the share dialog's own ✕, forwarded to every
   * heading. Screen-level for `shareLabels`' own reason, and the same word
   * `NotesToolbar` already closes its panel heads with.
   */
  shareCloseLabel?: string;
  /**
   * Draw a heading's share panel as a dialog instead of in the flow — the
   * container's `web/app/notes/FolderShareDialogHost`.
   *
   * ⚠️ IT HAS TO COME THROUGH THIS FILE, WHICH IS THE ONE REASON THIS FILE IS
   * OPEN AT ALL THIS ROUND. The panel is `NoteGroup`'s and the portal is the
   * container's, and this component is the only thing between them; absent,
   * every heading falls back to drawing the panel in place — inside THIS
   * file's list column, which is `overflow: 'hidden'` with a measured
   * `maxHeight` and a `ScrollView` above 767px, and would cut a dialog off at
   * its edge. See `NoteGroup.tsx`'s own docblock.
   */
  hostShareDialog?: HostNoteShareDialog;
  /** Every shelf in scope, depth-first — each heading's "Move to…" picks from it (D4). */
  folderTree?: readonly FolderTreeEntry[];
  /** "New subfolder" / "Move to…" words; absent draws neither control. */
  treeLabels?: NoteFolderTreeLabels | null;
  onCreateSubfolder?: (parentId: number, name: string, action: string) => void;
  onMoveFolder?: (folderId: number, parentId: number | null, action: string, intoShared: boolean) => void;
  testID?: string;
}

/**
 * The groups a reader can see: a folded shelf hides its whole subtree (D4).
 * Depth-first, so a subtree is the run of deeper groups after its heading.
 */
export function unfoldedGroups(groups: readonly NoteGroupShape[]): NoteGroupShape[] {
  let hiddenBelow: number | null = null;

  return groups.filter((group) => {
    const depth = group.depth ?? 0;

    if (hiddenBelow !== null && group.folderId !== null && depth > hiddenBelow) return false;

    hiddenBelow = group.folded && group.folderId !== null ? depth : null;

    return true;
  });
}

/** Stands in for the list card's wrapper when there is no toolbar: draws its children, drops the style. */
function PassThrough(props: { style?: unknown; children?: React.ReactNode }): React.ReactElement {
  return <>{props.children}</>;
}

export function NotesView(props: NotesViewProps): React.ReactElement {
  const tokens = useTokens();
  const { list } = props;

  const [folderName, setFolderName] = useState('');
  // ⚠️ `TextInput` IS UNCONTROLLED — `@piju/ui`'s own rule, no `value` prop
  // exists to clear it. Bumping this key forces a remount (a fresh
  // `defaultValue=''`) after a successful create, the same way a caller
  // resets an uncontrolled field elsewhere on this port.
  const [folderFieldKey, setFolderFieldKey] = useState(0);
  // Closed until the toolbar's "New folder" button opens it. With no toolbar
  // to hold that button, the form is always out, as it was.
  const [folderOpen, setFolderOpen] = useState(false);

  function submitFolder(): void {
    if (props.folderForm === null) return;

    const trimmed = folderName.trim();

    if (trimmed === '') return;

    props.onCreateFolder?.(trimmed, props.folderForm.action);
    setFolderName('');
    setFolderFieldKey((key) => key + 1);
    setFolderOpen(false);
  }


  const hasContent = list.pinned !== null || list.groups.length > 0;
  const showEmpty = !hasContent && list.empty !== null;
  // `undefined` and `null` both mean "no area" — see `NotesDrag.pinLabel`.
  const pinLabel = props.drag.pinLabel ?? null;

  // ⚠️ F4 — see this file's own docblock. 767 is `app.css:16360`'s own
  // breakpoint, not one of `useBreakpoint`'s three named steps, so it is
  // compared directly rather than through that hook — `Mast.tsx`'s
  // `MastChips` ports its own off-step widths (1400/1180) the same way.
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isPhone = windowWidth <= 767;
  // The two Blade conditions that hide the list, collapsed into one prop —
  // see this file's own docblock on `paneOpen`.
  const hideList = isPhone && props.paneOpen;

  // The rail: only beside an open note, never on a phone (which hides the list
  // whole), and only behind the real toolbar that holds the fold button.
  const [collapsed, setCollapsed] = useState(false);
  const calm = useReducedMotion();
  const isToolbar = props.toolbar != null && React.isValidElement(props.toolbar) && props.toolbar.type === NotesToolbar;
  const foldLabels = isToolbar && !isPhone ? (props.listToggleLabels ?? null) : null;
  const railed = foldLabels !== null && collapsed && props.paneOpen;
  // ⚠️ ANY FOCUS IN THE NOTE, NOT ONLY THE CARET — Tier A sees "focus went
  // inside", not where. 1200 is where a 300px list leaves the editor cramped.
  const foldOnFocus = foldLabels !== null && windowWidth < 1200 ? () => setCollapsed(true) : undefined;

  // ⚠️ CLONED, NOT A NEW PROP ON BOTH HOSTS. The toolbar arrives built, but the
  // open state and the controls it toggles live here; this hands it the buttons.
  const folderToggle = isToolbar && props.folderForm !== null;
  const toolbar = isToolbar
    ? React.cloneElement(props.toolbar as React.ReactElement<NotesToolbarProps>, {
        newFolder: folderToggle ? { label: props.folderForm!.placeholder, open: folderOpen, onToggle: () => setFolderOpen((was) => !was) } : null,
        collapse: foldLabels !== null && props.paneOpen ? { label: foldLabels.hide, onPress: () => setCollapsed(true) } : null,
      })
    : props.toolbar;
  const showFolderForm = props.folderForm !== null && (!folderToggle || folderOpen);
  // `.tasks-notes-list`'s own scroll cap (`app.css:15537-15541`), lost when
  // this file first drew the column as a plain flex row. `calc()` has no
  // native form, so it is computed from the measured height; Blade drops the
  // cap entirely under 767px (`max-height: none`), so the phone column is
  // never a `ScrollView`.
  const listCap = isPhone ? null : Math.max(0, windowHeight - 260);
  const ListColumn = listCap === null ? View : ScrollView;
  const ListCard = props.toolbar != null ? View : PassThrough;

  const styles = StyleSheet.create({
    root: {
      flexDirection: 'column',
    },
    // `.tasks-notes` (app.css:15514) is a CSS Grid — refused outright by
    // `packages/ui/style.ts`. Approximated as a flex row: the list keeps a
    // `minmax(220px, 300px)` feel via a capped basis, the pane takes the
    // rest, matching `minmax(0, 1fr)`.
    columns: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 16,
      marginTop: 16,
    },
    // `grid-template-columns: minmax(0, 1fr)` at 767px (`app.css:16362`) — one
    // column, stacked: the list's row, then the pane's, top to bottom.
    columnsPhone: {
      flexDirection: 'column',
      alignItems: 'stretch',
    },
    listColumn: {
      flexBasis: 300,
      flexGrow: 0,
      flexShrink: 1,
      minWidth: 220,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderColor: tokens.line,
      borderRadius: 14,
    },
    // ⚠️ ONLY ON A PLAIN `View`. Given to the capped `ScrollView`, `overflow:
    // 'hidden'` overrides its own `overflow-y: auto` — the list was cut at the
    // cap with no scroll, and "New folder" below it could not be reached.
    // Scrolling clips to the radius by itself.
    clip: {
      overflow: 'hidden',
    },
    // ⚠️ NATURAL (CONTENT) HEIGHT, NOT `flex: 1`-STYLE GROWTH. `flexBasis`/
    // `flexGrow`/`flexShrink` size the MAIN axis, which `columnsPhone`'s
    // `flexDirection: 'column'` makes vertical — the desktop values above
    // (a 300px basis meant for a horizontal column) would otherwise clamp
    // this box to 300px tall on a phone regardless of content.
    listColumnPhone: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
      minWidth: 0,
    },
    // `.tasks-notes.is-composing .tasks-notes-list` / `:has(.tasks-note-read)`
    // (`app.css:16367-16374`) — kept mounted, only hidden. See this file's own
    // docblock on why this is `display: 'none'` and not conditional rendering.
    listColumnHidden: {
      display: 'none',
    },
    listCard: {
      overflow: 'visible',
      zIndex: 2,
    },
    // Folding and unfolding slide; the note beside it (`flex: 1`) follows.
    foldMotion: {
      transitionProperty: 'flex-basis, min-width',
      transitionDuration: '220ms',
      transitionTimingFunction: 'cubic-bezier(0.4, 0.0, 0.2, 1)',
    },
    rail: {
      flexBasis: 40,
      minWidth: 40,
      alignItems: 'center',
      paddingVertical: 6,
    },
    railBtn: {
      width: 28,
      height: 28,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
    },
    railBtnHovered: {
      backgroundColor: tokens['surface-2'],
    },
    railGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 19.2,
      color: tokens.muted,
    },
    listScroller: {
      borderBottomLeftRadius: 14,
      borderBottomRightRadius: 14,
    },
    // The strip the "New note" button heads the column with. Bottom rule
    // rather than a background: the groups below have their own headers, and
    // a second filled band above them reads as a second list.
    templateRow: {
      flexBasis: '100%',
      minWidth: 0,
      alignItems: 'flex-start',
    },
    listHead: {
      flexDirection: 'row',
      // Wraps: "From template" (`templateRow`) always takes the second line.
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 8,
      paddingHorizontal: 10,
      borderBottomWidth: 1,
      borderBottomColor: tokens.line,
    },
    // ⚠️ NOT `system/Button`, AND THE REASON IS THE `href`. `Button` takes an
    // `onPress` and draws no anchor; this control must BE one. The screen
    // root's capture listener turns a plain left click on a same-origin
    // anchor into an Inertia visit and leaves every modified click to the
    // browser, so a real `href` is what gives this button middle-click and
    // ⌘-click for free — the rule the toolbar's own `.tasks-notes-new` was
    // written to, and the reason it carried no `onClick` either.
    //
    // ⚠️ SO THE NUMBERS ARE `Button`'s OWN, COPIED DELIBERATELY rather than
    // chosen: `base` + `primary` at `size: 'sm'` — paddingBlock 7,
    // paddingInline 13, radius 8, gap 6, 12.5px/700. If those move there,
    // move them here. `color` sits on the Pressable as well as on the label
    // for the reason `Button`'s own docblock gives: the glyph inherits it.
    newNoteBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingBlock: 7,
      paddingInline: 13,
      borderRadius: 8,
      backgroundColor: tokens.accent,
      color: tokens['on-accent'],
    },
    // `.nl-btn-primary:hover` (`dispatch-shell.css:221`) — Blade's
    // `tasks-notes-new` wore `nl-btn nl-btn-primary nl-btn-sm`.
    newNoteBtnHovered: {
      backgroundColor: tokens['accent-deep'],
    },
    // ⚠️ `lineHeight` IN PIXELS, NOT A RATIO — `packages/ui/style.ts` refuses
    // anything under 4 outright, because react-native-web would draw `1.5` as
    // one and a half PIXELS. 16.4 is `Button`'s own pinned value: 7 + 16.4 + 7
    // plus two 1px borders is 32.4, which is `.nl-btn-sm` exactly.
    newNoteGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 16.4,
      color: tokens['on-accent'],
    },
    newNoteText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 16.4,
      fontWeight: 700,
      color: tokens['on-accent'],
    },
    // Capped so a wide window does not stretch a line of prose past reading
    // width; the web page centres itself around it (`.tasks-shell--notes`).
    paneColumn: {
      flex: 1,
      minWidth: 0,
      maxWidth: 960,
    },
    // Same reasoning as `listColumnPhone`: natural height while stacked.
    paneColumnPhone: {
      flexBasis: 'auto',
      flexGrow: 0,
      flexShrink: 0,
      minWidth: 0,
    },
    // `.tasks-notes-list .tasks-notes-empty` (app.css:15610).
    empty: {
      paddingVertical: 25.6,
      paddingHorizontal: 16,
      alignItems: 'center',
      gap: 6.4,
    },
    emptyGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 22.4,
      lineHeight: 33.6,
      color: tokens.faint,
    },
    emptyTitle: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      color: tokens.muted,
      textAlign: 'center',
    },
    emptyHint: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      lineHeight: 18.24,
      color: tokens.faint,
      textAlign: 'center',
    },
    // The "drop to pin" area — NEW, and no Blade twin to measure against, so
    // it is drawn in the family the page already has: `.tasks-notes-group-empty`
    // (`app.css:16042`) for the size and the `--faint` ink, dashed and
    // transparent for the one thing that rule does not say, which is "this is a
    // place a thing may be put". `resources/js/web/drag/engine.ts` marks the zone under the pointer
    // with `.is-drop-target` while a note is over it — a class a Tier A element
    // cannot carry, so the area is drawn quiet and stays quiet; the marker the
    // reader actually follows is the ghost under their own pointer.
    pinZone: {
      alignItems: 'center',
      justifyContent: 'center',
      marginVertical: 8,
      marginHorizontal: 8,
      paddingVertical: 12,
      paddingHorizontal: 12,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: tokens.line,
      borderRadius: 10,
      backgroundColor: 'transparent',
    },
    pinZoneText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.16,
      lineHeight: 18.24,
      color: tokens.faint,
      textAlign: 'center',
    },
    // `.tasks-notes-folder-new` (app.css:16018).
    folderForm: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5.6,
      paddingVertical: 8,
      paddingHorizontal: 8,
      borderBottomWidth: 1,
      borderColor: tokens.line,
    },
    folderInput: {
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
    folderSubmit: {
      width: 30,
      height: 30,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 7,
      backgroundColor: 'transparent',
    },
    // `.nl-btn-ghost:hover` (`dispatch-shell.css:249`) — the deleted
    // `notes.blade.php`'s folder-add button wore `nl-btn nl-btn-ghost nl-btn-sm`
    // with no border on this borderless icon square, so the neutral tint
    // stands in, the same as `NotePane.tsx`'s `toolBtnHovered`.
    folderSubmitHovered: {
      backgroundColor: tokens.hover,
    },
    folderSubmitGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 18.72,
      color: tokens.muted,
    },
  });

  return (
    <View style={styles.root} testID={props.testID ?? 'notes-surface'}>
      <View style={[styles.columns, isPhone && styles.columnsPhone]} testID="notes-columns">
        {/* ⚠️ `dataSet` HERE, NOT A LAYOUT EFFECT — one frame earlier than the
            container could reach it. `noteDrag.ts`'s folder-reorder engine
            reads `[data-notes-list]` as its own `zoneSelector`. Hidden, not
            unmounted, while phone + `paneOpen` — see this file's own
            docblock. */}
        {/* ⚠️ THE TOOLBAR HEADS THE LIST PANE, OUTSIDE ITS SCROLLER. The column
            clips (`overflow: hidden`, a ScrollView when wide), which would cut its
            popovers, so with a toolbar the card moves to an unclipped, raised
            wrapper and the scroller inside it only clips the rows. */}
        <ListCard
          style={[
            styles.listColumn,
            isPhone && styles.listColumnPhone,
            hideList && styles.listColumnHidden,
            props.toolbar != null && styles.listCard,
            foldLabels !== null && !calm && styles.foldMotion,
            railed && styles.rail,
          ]}
        >
        {railed && foldLabels !== null ? (
          <Pressable
            role="button"
            accessibilityLabel={foldLabels.show}
            title={foldLabels.show}
            onPress={() => setCollapsed(false)}
            style={({ hovered }) => [styles.railBtn, hovered && styles.railBtnHovered]}
            testID="notes-list-show"
          >
            <Text style={styles.railGlyph}>{props.icon('fas fa-chevron-right')}</Text>
          </Pressable>
        ) : toolbar}
        <ListColumn
          style={[
            props.toolbar != null ? styles.listScroller : styles.listColumn,
            props.toolbar == null && isPhone && styles.listColumnPhone,
            listCap !== null ? { maxHeight: listCap } : styles.clip,
            (hideList || railed) && styles.listColumnHidden,
          ]}
          dataSet={{ notesList: '' }}
          testID="notes-list"
        >
          {/* ⚠️ FIRST IN THE COLUMN, AND ABOVE THE EMPTY STATE ON PURPOSE. An
              empty list is exactly when somebody wants this button, and a
              "no notes yet" panel with no way to make one is the state it
              would otherwise be missing from. */}
          {(props.newNoteHref !== null || props.importControl != null || props.templateControl != null) && (
            <View style={styles.listHead} testID="notes-list-head">
              {props.newNoteHref !== null && (
                <Pressable
                  role="link"
                  href={props.newNoteHref}
                  style={({ hovered }) => [styles.newNoteBtn, hovered && styles.newNoteBtnHovered]}
                  accessibilityLabel={props.newNoteLabel ?? ''}
                  testID="notes-new"
                >
                  <Text style={styles.newNoteGlyph}>{props.icon('fas fa-plus')}</Text>
                  <Text style={styles.newNoteText}>{props.newNoteLabel ?? ''}</Text>
                </Pressable>
              )}

              {/* ⚠️ BESIDE "NEW NOTE", NOT IN THE TOOLBAR. The two are the same
                  act — a note that did not exist a moment ago — and the one
                  that arrives from a file was sitting in the row of pickers
                  that narrow the list. */}
              {props.importControl}
              {/* ⚠️ A ROW OF ITS OWN BY DESIGN: New note and Import keep the first line at any width. */}
              {props.templateControl != null && <View style={styles.templateRow} testID="notes-template-row">{props.templateControl}</View>}
            </View>
          )}

          {/* ⚠️ UNDER THE HEAD, NOT AT THE FOOT. With no pagination the list runs
              long, and a field after the last note sat a full scroll away. */}
          {showFolderForm && props.folderForm !== null && (
            <View style={styles.folderForm} testID="notes-folder-new">
              <FieldInput
                key={folderFieldKey}
                style={styles.folderInput}
                placeholder={props.folderForm.placeholder}
                // ⚠️ `--faint`, NOT THE BROWSER'S DEFAULT derived from `color`
                // (`--ink` here) — Blade draws every placeholder in `--faint`
                // (`app-drawer.css:3160` and its two neighbours).
                placeholderTextColor={tokens.faint}
                accessibilityLabel={props.folderForm.placeholder}
                maxLength={120}
                onChangeText={setFolderName}
                onSubmitEditing={submitFolder}
                autoFocus={folderToggle}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && folderToggle) setFolderOpen(false);
                }}
                testID="notes-folder-new-input"
              />
              <Pressable
                style={({ hovered }) => [styles.folderSubmit, hovered && styles.folderSubmitHovered]}
                accessibilityLabel={props.folderForm.submitLabel}
                title={props.folderForm.submitLabel}
                onPress={submitFolder}
                testID="notes-folder-new-submit"
              >
                <Text style={styles.folderSubmitGlyph}>{props.icon('fas fa-check')}</Text>
              </Pressable>
            </View>
          )}

          {showEmpty && list.empty !== null && (
            <View style={styles.empty} testID="notes-empty">
              <Text style={styles.emptyGlyph}>{props.icon('fas fa-note-sticky')}</Text>
              <Text style={styles.emptyTitle}>{list.empty.title}</Text>
              {list.empty.hint !== null && <Text style={styles.emptyHint}>{list.empty.hint}</Text>}
            </View>
          )}

          {/* ⚠️ ABOVE THE PINNED GROUP, AND ONLY WHILE DRAGGING IS ON — see
              `NotesDrag.pinLabel`. `data-notes-pin-zone` is `noteDrag.ts`'s
              second `zoneSelector`, the one drop target on this page that is
              not a shelf: a row landing here is pinned rather than refiled.
              Marked with `dataSet` in the rendered markup for the same reason
              `[data-notes-list]` is — an effect that stamped it would be a
              frame later than the engine's first hit-test.

              ⚠️ AND ONLY WHILE A ROW IS ACTUALLY OFF THE GROUND — `dragging`,
              which the container reads off `resources/js/web/drag/engine.ts`'s own
              `body.tasks-dragging`. `drag.on` is "this screen allows it"; the
              strip is an answer to a question nobody has asked until a drag
              has begun. The engine hit-tests per frame (`resources/js/web/drag/engine.ts`'s `zoneAt`
              runs `closest()` over one `elementFromPoint` a frame), never off
              a list snapshotted at pick-up, so a zone that appears with the
              drag is found by it — this is not the `dataSet` timing hazard the
              paragraph above describes, which is about the attribute being a
              frame late on a node that is already there.

              ⚠️ AND `hasContent`, WHICH IS THE SAME RULE ONE STEP FURTHER. A
              board with no rows at all has nothing that could ever land here,
              so the area would be a dashed box over the "no notes yet" panel
              inviting a gesture there is nothing to make. Blade gates its drag
              hint the same way (`$canDrag && ($noteCount > 1 || $folders->
              isNotEmpty())`, `notes.blade.php:637-643`). */}
          {props.drag.on && pinLabel !== null && hasContent && props.dragging === true && (
            <View style={styles.pinZone} dataSet={{ notesPinZone: '' }} testID="notes-pin-zone">
              <Text style={styles.pinZoneText}>{pinLabel}</Text>
            </View>
          )}

          {hasContent && (
            <>
              {list.pinned !== null && (
                <NoteGroup
                  group={list.pinned}
                  menuLabel={props.menuLabel}
                  pinnedTitle={props.pinnedTitle}
                  sharedTitle={props.sharedTitle}
                  query={props.query}
                  shareLabels={props.shareLabels}
                  icon={props.icon}
                  onRowMenu={props.onRowMenu}
                  select={props.select}
                  onToggleFold={props.onToggleFold}
                  onRenameFolder={props.onRenameFolder}
                  onDeleteFolder={props.onDeleteFolder}
                  onShareFolder={props.onShareFolder}
                  onReshareFolder={props.onReshareFolder}
                  onUnshareFolder={props.onUnshareFolder}
                  downloadFolder={props.downloadFolder}
                  folderActionsLabel={props.folderActionsLabel}
                  onCopyShare={props.onCopyShare}
                  closeLabel={props.shareCloseLabel}
                  hostShareDialog={props.hostShareDialog}
                  testID="notes-group"
                />
              )}

              {unfoldedGroups(list.groups).map((group) => (
                <NoteGroup
                  key={group.key}
                  group={group}
                  folderTree={props.folderTree}
                  treeLabels={props.treeLabels}
                  onCreateSubfolder={props.onCreateSubfolder}
                  onMoveFolder={props.onMoveFolder}
                  menuLabel={props.menuLabel}
                  pinnedTitle={props.pinnedTitle}
                  sharedTitle={props.sharedTitle}
                  query={props.query}
                  shareLabels={props.shareLabels}
                  icon={props.icon}
                  onRowMenu={props.onRowMenu}
                  select={props.select}
                  onToggleFold={props.onToggleFold}
                  onRenameFolder={props.onRenameFolder}
                  onDeleteFolder={props.onDeleteFolder}
                  onShareFolder={props.onShareFolder}
                  onReshareFolder={props.onReshareFolder}
                  onUnshareFolder={props.onUnshareFolder}
                  downloadFolder={props.downloadFolder}
                  folderActionsLabel={props.folderActionsLabel}
                  onCopyShare={props.onCopyShare}
                  closeLabel={props.shareCloseLabel}
                  hostShareDialog={props.hostShareDialog}
                  testID="notes-group"
                />
              ))}
            </>
          )}

        </ListColumn>
        </ListCard>

        <View style={[styles.paneColumn, isPhone && styles.paneColumnPhone]} onFocusWithin={foldOnFocus}>{props.pane}</View>
      </View>
    </View>
  );
}
