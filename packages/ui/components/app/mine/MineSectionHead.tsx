/**
 * One heading over a run of rows in `/mine`'s list — the Tier A twin of
 * `list.blade.php:809-899`'s `.tasks-section-head`, drawn for every one of
 * `$listGroups` (the unsectioned bucket, every real section, or a derived
 * bucket) AND for the differently-shaped "Assigned to me" heading
 * (`list.blade.php:1088-1090`).
 *
 * ⚠️ THE GRIP IS HERE, THE STRIP'S OWN DRAG IS NOT. `canDrag` turns the grip
 * gutter into the real `fas fa-grip-vertical` handle, which is a FINGER's only
 * way into a section reorder; a mouse drags the whole strip, and marking the
 * strip is `resources/js/web/app/mine/MineSectionDrag.tsx`'s job because it
 * needs a real element. See `canDrag`'s own docblock below.
 *
 * ⚠️ STAGE 2 ADDS FOLD, RENAME, HIDE/SHOW EMPTY AND THE ⋯ MENU — the
 * capabilities stage 1's own docblock named as deliberately not yet built
 * (see this file's own git history). `MineSectionMenu.tsx` is the ⋯ panel's
 * own contents; this file draws the strip, the fold chevron and the rename
 * field, and owns the ⋯ trigger's position and open state.
 *
 * ⚠️ `canArrange` IS A PROP, NEVER A GLOBAL — `AGENTS.md`'s own instruction
 * for this page. It is `window.TASKS_CAN_ARRANGE` on the Blade twin, which
 * `list-sections.js:322-335`'s own comment explains is NOT
 * `window.TASKS_CAN_EDIT`: "My tasks deliberately declares no page-wide edit
 * right, because it spans every space the reader's work sits on." Rename,
 * Add section, the WIP submenu, the two fold-everything submenus and Delete
 * all disappear when it is false. Fold (this heading's own chevron) and
 * hide/show empty sections never do — see `MineSectionMenu.tsx`'s own
 * docblock for the full argument.
 *
 * ⚠️ THE `+` AND THE ⋯ ARE GATED ON TWO DIFFERENT FACTS, AND THAT IS
 * `list.blade.php:936-957`'s OWN SPLIT. The strip is drawn under `$canEdit &&
 * ($isSectionHeading || $isRealSection)`; inside it the `+` is `$canEdit &&
 * $isSectionHeading` and the ⋯ is `$canEdit && $isRealSection`. Those two are
 * NOT the same question: `$isRealSection` is `$group['isReal']`, one group's
 * own row in `task_sections`, while `$isSectionHeading` is
 * `$grouping->isSection()` — a fact about the WHOLE LIST, true for every group
 * on a list grouped by section (the unsectioned bucket included) and false for
 * every group on one grouped by deadline, assignee or priority. So the `+`
 * appears on the unsectioned bucket, where the ⋯ does not, and on neither under
 * any other grouping. This file cannot ask that question — it is list-wide and
 * this component sees one heading — so the caller answers it by supplying
 * `onAddTask` or withholding it, the same way every other act on this strip is
 * bound.
 *
 * ⚠️ AND IT IS THE SAME CONDITION THE `+ Add task` ROW IS UNDER, WHICH IS THE
 * WHOLE POINT OF THE `+`. `list.blade.php:936-943`'s own words: "THE '+' IS NOT
 * A SECOND WAY TO ADD A TASK. It presses the section's own 'Add task' row — the
 * one at the foot of the table — so there is one composer, one clone-a-row path
 * and one place a new task lands"; and "grouped by deadline or by assignee
 * there is nowhere for the press to go, and a button that finds nothing to
 * click is worse than no button."
 *
 * ⚠️ THE `+` UNFOLDS THIS SECTION BEFORE IT ADDS. `task-create.js:2262-2288`
 * does it in its own delegated handler and says why: "A folded section's body
 * is `display: none`, so the draft row would be typed into something nobody can
 * see — and the reader pressed '+' precisely to put something there." It is
 * done HERE rather than in the host because this component already holds both
 * facts the act needs (`collapsed` and `onToggleCollapse`) and the host holds
 * neither for this heading.
 *
 * ⚠️ THE ⋯ TRIGGER ITSELF IS GATED ON `section.isReal`, A SEPARATE FACT FROM
 * `canArrange` — `list.blade.php:946-956`'s own `$canEdit && $isRealSection`.
 * The unsectioned bucket and every derived bucket fold exactly like a real
 * section but never draw a ⋯ button at all, because nothing that button
 * offers — including hide/show empty sections — acts on a bucket rather than
 * a row in `task_sections`. A list grouped by something other than section
 * therefore offers no way to reach hide/show empty at all, which is
 * `list.blade.php`'s own limit, not a narrower one drawn here.
 *
 * ⚠️ ESCAPE DOES NOT REVERT THE RENAME FIELD — A DISCLOSED GAP, NOT A MISSED
 * ONE. `list-sections.js:500-518` binds `Escape` on the name field itself to
 * revert-then-blur; `@piju/ui`'s `TextInputProps`
 * (`packages/ui/primitives.tsx:726-820`) exposes exactly `onChangeText`,
 * `onSubmitEditing`, `onFocus`, `onBlur` and nothing that observes a single
 * keystroke — no `onKeyDown`, unlike `Pressable`, whose own docblock states
 * why it alone carries one ("the roving grid a month calendar needs"). Enter
 * IS ported, through `onSubmitEditing`. An empty name still reverts (checked
 * at commit time, no network call), and a REFUSED name still reverts (this
 * file's own `nameResetToken`, the same forced-remount technique
 * `MineListRow.tsx`'s `MineEditableText` already uses for the identical
 * "uncontrolled field, forced back to a value the reader did not just type"
 * problem) — only a reader-pressed Escape mid-edit has no portable hook to
 * answer to, and this file does not invent one by reaching past
 * `@piju/ui`'s allowlist.
 *
 * ⚠️ THE TOOLS CLUSTER'S HOVER-REVEAL REUSES `revealCount`, RATHER THAN
 * ASKING FOR A SECOND PROP. `app.css:7561-7566`'s `.tasks-section-tools`
 * reveals on `:hover`/`:focus-within` over the same `.tasks-section-head`
 * `revealCount`'s own docblock already says `MineListView.tsx` tracks per
 * GROUP (heading and every row under it) — the identical hover boundary, so
 * the same boolean answers both. `:focus-within` and `:has([aria-expanded])`
 * — reachable only by the ⋯ button's OWN focus and the menu's own open state
 * — are answered locally instead (`toolsFocused`, `menuOpen`), which needs no
 * prop at all: unlike the count's opacity, an interactive control staying
 * invisible to a sighted keyboard user who has tabbed onto it would be a real
 * regression, not a cosmetic one, so this file closes that gap itself rather
 * than disclosing it.
 *
 * ⚠️ `onFoldSubtasksInSection` HAS NO IMPLEMENTATION BEHIND IT IN THIS
 * BATCH'S OWN FILES. "Expand/collapse every branch in this section" is a
 * ROW-level operation — `list-inline.js`'s territory vanilla-side
 * (`TasksListInline.foldAll()`), already ported to this page under a
 * DIFFERENT batch's ownership (`useMineRowEdit.ts`/`MineListRow.tsx`, both
 * off limits here). This file only draws the menu row and forwards the press
 * — see this file's own props doc and the porting batch's report for what
 * the caller still has to wire it to.
 *
 * ⚠️ THE COUNT PILL DOES NOT STAY PINNED TO THE VISIBLE EDGE WHILE THE TABLE
 * SCROLLS SIDEWAYS — A DISCLOSED GAP, NOT A MISSED ONE. Blade holds it there
 * two ways: `margin-left: auto` (`app.css:7497`) collects the strip's own
 * slack in front of the pill, THEN `position: sticky; right: .25rem` pins it
 * against `.tasks-table-scroll` once the strip itself runs past the visible
 * box (`app.css:7513-7529`; that rule's own measurement: "the count sat
 * 190px beyond the visible box before this"). `count` below carries the
 * first half. It cannot carry the second: `@piju/ui`'s `StyleSheet` refuses
 * `position: 'sticky'` outright (`packages/ui/style.ts:77-81` — "React
 * Native has `relative` and `absolute` only"), and there is no route to it
 * from a Tier A style. Left for the lead: whether Tier B wants a real
 * scroll-pinned element (`resources/css/app.css` and `web/` are both off
 * limits to this batch) for the sticky half, or whether this list's own
 * horizontal scroll makes it moot in practice.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { MineSectionMenu, type MineSectionDuplicateWhere, type MineSectionMenuLabels, type MineSectionMenuWipChoice } from './MineSectionMenu';

export type { MineSectionDuplicateWhere, MineSectionMenuLabels, MineSectionMenuWipChoice };
export { MINE_WIP_CHOICE_VALUES } from './MineSectionMenu';

/** A focusable handle — never the DOM type itself, see `TierAStaysPortableTest`. */
type FocusHandle = { focus: () => void };

export interface MineSectionHeadShape {
  name: string;
  /** A validated `#rrggbb`, or absent/null for none — never re-checked here; see `LabelChip.tsx` for the same rule on the same kind of value. */
  color?: string | null;
  isDone?: boolean;
  /** Absent draws a bare count — see this file's own docblock. */
  wipLimit?: number | null;
  /** `MineSection.description`, trimmed server-side. Absent or empty draws no glyph at all. */
  description?: string | null;
  /** False only for the "Assigned to me" heading. */
  foldable: boolean;
  /**
   * A row in `task_sections` — `MineListGroup.isReal`, carried through
   * unchanged. Gates the rename field (a bucket draws the static name
   * instead) and the ⋯ trigger entirely — see this file's own docblock.
   * Always falsy where `foldable` is false.
   */
  isReal?: boolean;
}

export interface MineSectionHeadProps {
  section: MineSectionHeadShape;
  /**
   * The bucket's real size, or `null` where the response cannot know it —
   * see this file's own docblock. `null` draws no count badge at all.
   */
  count: number | null;
  /**
   * Whether the count badge is currently opaque — `MineListView`'s own hover
   * state over the WHOLE section, never computed here. Also drives the tools
   * cluster's own reveal — see this file's own docblock.
   */
  revealCount: boolean;
  /**
   * The finished accessible-label PREFIX for the description glyph —
   * `section_description` (`app.js.section_description`, one of the few row
   * words this page's wire actually carries — see `ListHost.tsx`). Read only
   * when `section.description` is set; the caller still has to hand it down
   * because Tier A calls no translator of its own.
   */
  descriptionLabel: string;
  /** `app.done_section`'s tooltip on the done-column flag — `list.blade.php:909`. See `ListHost.tsx`'s own docblock on why this reads as the bare key today. */
  doneSectionTooltip: string;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;

  /**
   * `window.TASKS_CAN_ARRANGE`, as a PROP — see this file's own docblock.
   *
   * ⚠️ OPTIONAL, LIKE EVERY NEW PROP BELOW — NOT BECAUSE ANY OF THEM IS
   * TRULY OPTIONAL, BUT BECAUSE `MineListView.tsx` (this batch's own report:
   * off limits, another batch mid-edit) BUILDS `MineSectionHeadProps` WITHOUT
   * THEM TODAY. Absent reads exactly as it does now — `false`/none of the
   * new UI renders — so the existing, unmodified call site keeps compiling
   * and drawing stage 1's own strip until the lead threads these through.
   */
  canArrange?: boolean;

  // ---- reorder — the grip only; the strip's own drag is `web/app/mine/MineSectionDrag.tsx`'s ----
  /**
   * Draw the real handle instead of the gutter that stands in for it —
   * `list.blade.php:836-865`'s own `$canEdit && $isRealSection`, and its own
   * reason for the split: "NOT `tasks-section-grip`, which is the handle
   * list-sections.js gives the drag engine. An inert one wearing it would be a
   * dead handle on every heading nobody may rearrange."
   *
   * ⚠️ THE GRIP IS A FINGER'S ONLY WAY IN, and that is the whole reason it
   * exists here rather than only in Tier B. `list-sections.js:2284-2294`: with
   * a mouse the whole strip drags, but "a finger still gets the grip only: see
   * `resources/js/web/drag/helpers.ts`, where the strip cannot carry `touch-action: none` without stopping
   * the page scrolling from its own headings". The strip is Tier B's to mark;
   * the handle has to sit in the heading's own gutter, in front of the
   * chevron, so that the section handles and the row handles line up down one
   * column — `list.blade.php:838-846`'s own argument.
   *
   * ⚠️ AND IT CARRIES NO `touch-action`, WHERE `app.css:7080-7091` PUTS `none`
   * ON THE BLADE ONE. A React grip wears no class, `cursor` and `touchAction`
   * are not Tier A style properties, and `resources/js/web/drag/helpers.ts` does not need the CSS: a
   * finger has to HOLD a handle for 300ms before the gesture is taken
   * (`needsHold()`), and from that moment the engine refuses the pan itself
   * (`refuseTouchScroll()`, bound at `resources/js/web/drag/engine.ts:1095`). That is exactly how the
   * ROW grips already behave on this list — `touch-action: manipulation`, "so
   * the page keeps its scroll until the hold is served". Stated rather than
   * left to be discovered.
   */
  canDrag?: boolean;
  /** `js.section_drag_hint` — the grip's tooltip. See the porting batch's report: Blade's heading says `app.drag_hint` ("Drag to move"), the `js` group's own key reads "Drag to reorder". */
  dragHint?: string;
  /**
   * No hover on this pointer, so the grip is permanently shown and sized for a
   * thumb — `app.css:7124-7135`'s own coarse-pointer block, threaded in as a
   * prop for the reason `MineListView.tsx` already states about
   * `@media (hover: none)`: there is no route to it through `ViewProps`.
   * `TaskDetailView.tsx`'s sub-task grip takes the identical prop.
   */
  pointerIsCoarse?: boolean;

  // ---- fold — ungated, works for every `foldable` heading regardless of `canArrange`/`isReal` ----
  /** Absent reads as `false` — an unwired heading opens expanded, matching what the page already draws with no fold at all. */
  collapsed?: boolean;
  /** Bound to THIS section by the caller — this file carries no id. Absent leaves the chevron inert rather than throwing. */
  onToggleCollapse?: () => void;
  /** `js.collapse_section` — the toggle's `aria-label` AND `title`, unchanged by state (Blade's own `apply()` never rewrites it either). Read only when `section.foldable`. */
  collapseToggleLabel?: string;

  // ---- rename — `canArrange && section.isReal` only; a static label otherwise ----
  /** `js.section_name_label` standing in for the root-only `app.section_name` — see the porting batch's own report for why. */
  renameFieldLabel?: string;
  /**
   * Resolves once the write settles. `{ok:false}` reverts the field to
   * `section.name` and says nothing further — the WARNING is the caller's
   * (`flash()`, already raised before this resolves), and so is threading the
   * new name into every row's section picker on `{ok:true}` — this file has
   * no reach into either. Bound to THIS section by the caller. Unreachable
   * while `canArrange` is absent/false, since the field itself does not
   * mount then.
   */
  onRenameCommit?: (name: string) => Promise<{ ok: boolean }>;

  // ---- hide/show empty sections — list-wide state, survives the `canArrange` gate ----
  hideEmpty?: boolean;
  onToggleHideEmpty?: () => void;

  // ---- add a task — the `+`, drawn on ANY heading a task can honestly be added under, real section or not ----
  /**
   * Press the section's own "Add task" row — `list.blade.php:936-943`'s
   * `data-section-add`, bound to THIS heading by the caller, which is also how
   * it answers the list-wide `$isSectionHeading` question this file cannot ask.
   * See this file's own docblock. Absent draws no `+` at all.
   *
   * ⚠️ THE UNFOLD IS THIS FILE'S, NOT THE CALLER'S — a collapsed heading
   * toggles itself open through `onToggleCollapse` before this runs. See the
   * docblock.
   */
  onAddTask?: () => void;
  /** `js.section_add_task` ("Add a task to this section") — the `+`'s own `aria-label` AND `title`, exactly as Blade draws both. */
  addTaskLabel?: string;

  // ---- the ⋯ menu — trigger gated on `section.isReal`; see `MineSectionMenu.tsx` for what `canArrange` alone still gates inside it ----
  /** `js.section_actions` — the ⋯ trigger's own accessible name and tooltip. */
  menuButtonLabel?: string;
  menuLabels?: MineSectionMenuLabels;
  /** Already translated, in display order, "No limit" first — see `MineSectionMenu.tsx`'s own `MINE_WIP_CHOICE_VALUES`. */
  wipChoices?: MineSectionMenuWipChoice[];
  onAddSection?: (before: boolean) => void;
  /**
   * Whether this page draws a "Duplicate section" dialog at all — the wire's
   * `duplicateSpaces !== null`, never its length. Default `false`, which is
   * `/mine` and every caller written before this prop existed: the ⋯ menu
   * then offers no duplicate row, exactly as `list-sections.js` offers none
   * where `#tasks-duplicate-section` is absent.
   */
  canDuplicate?: boolean;
  /** Whether a board OTHER than the one being read may be copied into — gates the "In another space…" row alone. See `MineSectionMenu.tsx`. */
  hasOtherSpace?: boolean;
  /** A destination row was pressed — the caller opens the dialog already answering it. */
  onDuplicate?: (where: MineSectionDuplicateWhere) => void;
  /** `limit` on success is what the SERVER stored, never the ask — the caller must repaint `section.wipLimit` from THIS, not from what it sent. */
  onSetWipLimit?: (limit: number | null) => Promise<{ ok: boolean; limit?: number | null }>;
  /** No implementation behind it in this batch's own files — see this file's own docblock. */
  onFoldSubtasksInSection?: (open: boolean) => void;
  /** Needs every section id on screen, which this file does not carry — bound by the caller over its own full list. */
  onFoldAllSections?: (open: boolean) => void;
  onDeleteSection?: () => void;
  /**
   * The ⋯ menu opened or closed — `MineLabelMenu.tsx`'s own `onOpenChange`
   * precedent, for the identical reason: every `View` in this list is
   * `position: relative; z-index: 0`, so a later section's row paints over
   * an open panel however high its own `zIndex`. The caller must raise this
   * heading's own section (or at least its strip) while `open` is true.
   */
  onMenuOpenChange?: (open: boolean) => void;
}

const GLYPH = {
  grip: 'fas fa-grip-vertical',
  chevronDown: 'fas fa-chevron-down',
  chevronRight: 'fas fa-chevron-right',
  done: 'fas fa-circle-check',
  info: 'fas fa-circle-info',
  ellipsis: 'fas fa-ellipsis',
  plus: 'fas fa-plus',
};

/** A `MenuLabels` that draws no text at all — the fallback for an unwired caller; see `MineSectionHeadProps.canArrange`'s own docblock. Never reached with a real label missing once the lead has threaded `menuLabels` through, because the ⋯ trigger itself only ever mounts alongside it. */
const EMPTY_MENU_LABELS: MineSectionMenuLabels = {
  menu: '',
  rename: '',
  addSection: '',
  addBefore: '',
  addAfter: '',
  duplicateSection: '',
  duplicateHere: '',
  duplicateToSpace: '',
  duplicateToNew: '',
  wip: '',
  subtasks: '',
  sections: '',
  expandAll: '',
  collapseAll: '',
  hideEmptySections: '',
  showEmptySections: '',
  deleteSection: '',
  back: '',
};

function noop(): void {
  // The fallback for an optional callback prop the lead has not wired yet —
  // see `MineSectionHeadProps.canArrange`'s own docblock.
}

/** Shared fallback for `onRenameCommit`/`onSetWipLimit` — both resolve `{ok: boolean, …}`, and an absent write always reads as refused. */
async function noAsyncOk(): Promise<{ ok: boolean }> {
  return { ok: false };
}

export function MineSectionHead(props: MineSectionHeadProps): React.ReactElement {
  const tokens = useTokens();
  const { section } = props;
  const wipOver = section.wipLimit != null && props.count != null && props.count > section.wipLimit;
  const description = (section.description ?? '').trim();
  const canArrange = props.canArrange === true;
  const collapsed = props.collapsed === true;
  const hideEmpty = props.hideEmpty === true;
  const canRename = canArrange && section.isReal === true;

  // ---- rename field: uncontrolled TextInput, forced-remount revert ----
  // See this file's own docblock: the same technique `MineListRow.tsx`'s
  // `MineEditableText` already uses, because `TextInput` takes no `value`.
  const [nameTyped, setNameTyped] = useState(section.name);
  const [nameResetToken, setNameResetToken] = useState(0);
  const nameCommittedRef = useRef(section.name);
  const nameFieldRef = useRef<FocusHandle | null>(null);

  useEffect(() => {
    setNameTyped(section.name);
    nameCommittedRef.current = section.name;
  }, [section.name]);

  function commitName(): void {
    const trimmed = nameTyped.trim();

    // An empty name is not a rename, it is a slip — `list-sections.js:447-452`'s own rule. The old one goes back, no request sent.
    if (trimmed === '') {
      setNameTyped(section.name);
      setNameResetToken((count) => count + 1);

      return;
    }

    // Nothing changed since the last commit — matches vanilla's own `change`
    // event, which fires only on an actual difference.
    if (trimmed === nameCommittedRef.current) {
      return;
    }

    nameCommittedRef.current = trimmed;

    const commit = props.onRenameCommit ?? noAsyncOk;

    void commit(trimmed).then((result) => {
      if (!result.ok) {
        setNameTyped(section.name);
        nameCommittedRef.current = section.name;
        setNameResetToken((count) => count + 1);
      }
    });
  }

  // ---- the ⋯ menu ----
  const [menuOpen, setMenuOpen] = useState(false);
  const [toolsFocused, setToolsFocused] = useState(false);
  // `.tasks-section-toggle:hover` (app.css:7421) — self-only; a Tier A
  // `Text`'s `color` cannot inherit from a hovered ancestor.
  const [chevronHovered, setChevronHovered] = useState(false);
  const menuButtonRef = useRef<FocusHandle | null>(null);

  function setMenu(open: boolean): void {
    setMenuOpen(open);
    props.onMenuOpenChange?.(open);
  }

  function closeMenu(): void {
    setMenu(false);
    // `list-sections.js`'s own `closeMenu()` refocuses the button that opened
    // it — the same reason `Escape` at the top level does on the Blade twin.
    menuButtonRef.current?.focus();
  }

  /**
   * The heading's `+` — `task-create.js:2268-2288`'s own delegated branch,
   * both halves of it.
   *
   * ⚠️ THE FOLD IS OPENED FIRST, AND ONLY WHEN IT IS SHUT. That branch reads
   * `headSection.classList.contains('is-collapsed')` before clicking the
   * toggle, because clicking it unconditionally would FOLD a section that was
   * already open — and then type the draft into something nobody can see, which
   * is the very thing the unfold exists to prevent.
   */
  function addTask(): void {
    if (collapsed && props.onToggleCollapse !== undefined) props.onToggleCollapse();

    props.onAddTask?.();
  }

  function openRenameFromMenu(): void {
    // `runRow()`'s own `action === 'rename'` branch: `name.focus();
    // name.select();`. `selectTextOnFocus` below does the second half of
    // that for free the moment this does the first.
    nameFieldRef.current?.focus();
  }

  // See this file's own docblock: hover, this control's own focus, or the
  // menu being open — the same three conditions `.tasks-section-tools`'s CSS
  // answers to, `:hover`/`:focus-within` and `:has([aria-expanded="true"])`.
  //
  // ⚠️ AND ALWAYS ON A COARSE POINTER, which is the same answer the grip
  // already gives. A finger cannot hover, so hover-gated tools are tools that
  // do not exist on a phone: measured at 375px against the Blade page on
  // 2026-09-10, where the `+`, the ⋯ and the count are all drawn permanently
  // at that width and React drew none of the three. `app.css:16949-16953`
  // widens this strip's own gutter on a narrow viewport for exactly that
  // reason — the controls are expected to be there.
  const revealTools = props.revealCount || toolsFocused || menuOpen || props.pointerIsCoarse === true;

  const styles = StyleSheet.create({
    // `.tasks-section-head` (app.css) — a row of controls above the section's
    // own table.
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 6,
      minHeight: 32,
    },
    // ⚠️ 17.6, WHICH IS `1.1rem` — the width `app.css:8102-8105` gives
    // `.tasks-section-grip-gap`, `:7084` gives `.tasks-section-grip` and
    // `:8087` gives the ROW's `.tasks-grip`. All three are the same gutter on
    // purpose: the twisty, the tick and the name of a heading have to start at
    // the same x as the twisty, the tick and the title of every row beneath
    // it. React had 16 here and 14 on the row, so the two columns were three
    // pixels apart from each other and both a pixel and a half off Blade —
    // visible as a heading whose chevron does not line up with its rows'.
    gripGap: {
      width: 17.6,
    },
    // `.tasks-section-grip` (`app.css:7080-7091`) — the same box as the gutter
    // it replaces, so a heading does not shift when a reader gains the right to
    // move it.
    grip: {
      width: 17.6,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // ⚠️ `opacity`, NEVER `display` — the grip has to stay hit-testable while
    // it is invisible, because a finger arrives without ever having hovered.
    // The count pill beside it is hidden the same way and for a related
    // reason (`countHidden` holds the pill's width).
    gripHidden: {
      opacity: 0,
    },
    // `app.css:7124-7135` — "There is no hover on a touch screen, and there the
    // grip is the ONLY way to reorder a section. Permanently shown, at a size a
    // thumb can hit."
    gripCoarse: {
      minWidth: 32,
      minHeight: 32,
    },
    gripGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.faint,
      textAlign: 'center',
    },
    chevron: {
      width: 16,
      height: 16,
      alignItems: 'center',
      justifyContent: 'center',
    },
    chevronGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      color: tokens.faint,
      textAlign: 'center',
    },
    // `.tasks-section-toggle:hover` (app.css:7421).
    chevronGlyphHover: {
      color: tokens.accent,
    },
    dot: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    // `app.css:7141-7154`'s `.tasks-section-name` — see this file's own
    // docblock: `.72rem` (16 × .72), `800`, `.06em` of that same size
    // (11.52 × .06), uppercase, `--muted`.
    name: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      fontWeight: 800,
      letterSpacing: 0.69,
      textTransform: 'uppercase',
      color: tokens.muted,
      flexShrink: 1,
    },
    // `input.tasks-section-name` (app.css:7141-7154 for the shared face,
    // :7159-7183 for the box) — the same face as the static name, plus a
    // bottom hairline that tints on focus.
    //
    // ⚠️ SIZED TO CONTENT, NOT A FIXED RANGE — THE USER ASKED FOR THIS BY
    // NAME. Blade: `field-sizing: content; width: auto; flex: 0 1 auto;
    // min-width: 3rem` (`app.css:7159-7183`) — "the dead space beside it is
    // the heading again … the whole head is the section's drag handle now,
    // so the dead space it leaves is what the reader grabs." This carried
    // only `minWidth: 48, maxWidth: 260` and no content-sizing route at all,
    // which left an `<input>`'s own 20-character default (~231px) as the
    // rendered width, merely clamped between the two — neither shrinks to
    // the name the way Blade's does nor fills the line.
    //
    // `sizesToContent` (`packages/ui/primitives.tsx:823-844`) is `@piju/ui`'s
    // own route to `field-sizing: content` — set on the `<TextInput>` below,
    // the same idiom `TaskDetailView.tsx:6814-6822` already uses for a
    // sub-task's rename field, right down to pairing it with a `maxWidth`
    // because that prop's own docblock is explicit: "IT DOES NOT CAP THE
    // WIDTH." `flexGrow: 0, flexShrink: 1, flexBasis: 'auto'` is Blade's
    // `flex: 0 1 auto` read as RN's three longhands — the same three that
    // file's own `title` style spells out beside the identical prop — so a
    // strip too narrow for the full name can still take width back from it,
    // the same safety Blade's `1` (shrink) gives it. `minWidth: 48` is
    // Blade's `3rem` exactly, kept as the floor rather than left as one end
    // of the old fixed range. `maxWidth: 260` is unchanged from before this
    // pass — Blade has no cap of its own here (it relies on flex-shrink
    // alone), but `sizesToContent` will not stop a very long name from
    // reaching for the tools cluster on its own, so the existing cap stays
    // as that guard rather than being removed as part of "matching Blade
    // exactly."
    nameInput: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      fontWeight: 800,
      letterSpacing: 0.69,
      textTransform: 'uppercase',
      color: tokens.muted,
      paddingVertical: 1,
      paddingHorizontal: 3,
      flexGrow: 0,
      flexShrink: 1,
      flexBasis: 'auto',
      minWidth: 48,
      maxWidth: 260,
      borderWidth: 0,
      borderBottomWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
    },
    doneFlag: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.forest,
    },
    infoGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      color: tokens.faint,
    },
    // `.tasks-section-tools` (`app.css:7551-7566`).
    //
    // ⚠️ FINDING 5 — `gap` WAS MISSING AND `marginLeft` WAS SHORT. Neither
    // named by the batch's own audit; found walking `list.blade.php:836-995`
    // against this file property by property, the same "a gap width" the
    // task's own examples name. Blade: `gap: .1rem` between the `+` and the
    // ⋯ (`app.css:7554`, nothing here before this pass — the two buttons sat
    // touching), `margin-left: .35rem` off the name/done-flag before it
    // (`:7555`; this carried `3`, Blade's is `5.6`).
    tools: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 1.6,
      marginLeft: 5.6,
      position: 'relative',
    },
    toolsHidden: {
      opacity: 0,
    },
    // `.tasks-section-tool` (`app.css:7568-7589`). The `+` and the ⋯ are the
    // same button in Blade — one class, two glyphs — so they are one style
    // here too.
    //
    // ⚠️ FINDING 5, CONTINUED — `1.35rem` (21.6px), NOT 19. Measured against
    // the CSS this ports (`app.css:7568-7569`) in the same walk as `tools`
    // above.
    menuButton: {
      width: 21.6,
      height: 21.6,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 5,
    },
    menuButtonOpen: {
      backgroundColor: tokens['surface-2'],
    },
    // ⚠️ FINDING 6 — NO COARSE-POINTER MINIMUM AT ALL, WHERE THE GRIP ABOVE
    // (`gripCoarse`) ALREADY HAS ONE. Blade's own `@media (hover: none),
    // (pointer: coarse)` block bumps `.tasks-section-tool` to a 40×40 tap
    // target (`app.css:7592-7598`) — the same reasoning `gripCoarse`'s own
    // comment gives for the grip, and the count's `revealTools`/`revealCount`
    // already draw the `+`/⋯ permanently on a coarse pointer; without this
    // they were permanently drawn AND permanently too small to reliably tap.
    menuButtonCoarse: {
      minWidth: 40,
      minHeight: 40,
    },
    menuButtonGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.5,
      color: tokens.muted,
    },
    // Anchors `MineSectionMenu` under the trigger.
    //
    // ⚠️ `left`, NOT `right` — MEASURED AGAINST BLADE, 2026-09-10. This was
    // `right: 0` (copied from `MineLabelMenu.tsx`, where it is correct because
    // the Labels column sits far enough right that a panel opening leftward
    // still lands inside the pane). A section heading's ⋯ sits near the LEFT of
    // the list, so a 258px panel hung off its right edge started 25px outside
    // `.tasks-pane` and was clipped — "Rename section" read "ename section" on
    // screen. Blade opens it rightward from the trigger's own left edge:
    // measured on the live page, the trigger's `left` and the menu's `left` are
    // the same 390, and the panel's `top` is the trigger's `bottom` + 4.
    menuPanel: {
      position: 'absolute',
      top: '100%',
      left: 0,
      marginTop: 4,
      zIndex: 25,
    },
    // `wip-count.blade.php`'s own badge — `tasks-list-group-count`
    // (`app.css:7453-7471` for the pill's own face, `:7497` for the push).
    //
    // ⚠️ `marginLeft: 'auto'` IS THE WHOLE PUSH — THE USER ASKED FOR THIS BY
    // NAME. Blade's one rule, `.tasks-section-head > .tasks-list-group-count
    // { margin-left: auto; }` (`app.css:7497`), collects every pixel of the
    // strip's own slack in front of the pill. Reasoned through the WHOLE flex
    // line before adding it, not just this one child: `head` sets no
    // `justifyContent`, and nothing ELSE in the row carries `flexGrow` — the
    // grip/gripGap and chevron are fixed boxes, the colour dot is fixed
    // 8×8, the static `name` is `flexShrink: 1` with no `flexGrow`, the
    // editable `nameInput` is now `flexGrow: 0` explicitly (see its own
    // docblock above), the done flag and the description glyph size to one
    // glyph each, and `tools` sizes to its own buttons. So `auto` on the
    // count alone has nothing to compete with: it claims the row's entire
    // leftover width and nothing upstream of it stretches or gets stranded
    // — matching Blade's own "one column of counts down the page, the way
    // the rows below hold one column of grips" (`app.css:7502-7503`).
    //
    // ⚠️ THAT PUSH IS ONLY HALF OF BLADE'S OWN MECHANISM — see this file's
    // top docblock for the `position: sticky` half `@piju/ui`'s `StyleSheet`
    // refuses outright, disclosed there rather than attempted here.
    //
    // ⚠️ FILL AND BORDER, NOT `surface-2` AND BORDERLESS. Blade:
    // `background: var(--surface); border: 1px solid var(--line)`
    // (`app.css:7465-7466`); this drew `surface-2` and no border at all
    // until this pass.
    //
    // ⚠️ `font-weight: 800`, NOT 700 (`app.css:7460`) — a second, smaller
    // finding from the same line-by-line walk against the CSS this ports,
    // not one the porting batch's own audit named.
    //
    // ⚠️ TABULAR NUMERALS, AS THE STRING — NOT THE ARRAY, WHICH DOES NOT
    // REACH REACT NATIVE-WEB FROM A TIER A STYLE. Blade:
    // `font-variant-numeric: tabular-nums` (`app.css:7463`), "so the pill
    // does not change width between 9 and 10 as rows are dragged in and out
    // of the section." React Native's own property is the ARRAY form,
    // `fontVariant: ['tabular-nums']`, but `@piju/ui`'s `Style` type
    // (`packages/ui/style.ts:35`) is `Record<string, string | number |
    // ShadowOffset | undefined>` — no array in that union — so the array
    // form fails `npx tsc` before the runtime denylist is ever read, the
    // same wall `FocusView.tsx:81-89` and `ActivityRow.tsx:85-93` hit and
    // both declined to climb ("the digits may shift width by a hair").
    // `RunChip.tsx:50-63` already climbed it and verified the other side:
    // `REFUSED`/`REFUSED_VALUES` (`packages/ui/style.ts`) name neither
    // `fontVariant` nor any of its values, a bare STRING typechecks against
    // `Style` like any other property, and react-native-web's own
    // preprocessor only `.join(' ')`s an ARRAY — a string reaches
    // `nextStyle.fontVariant` untouched and becomes the CSS `font-variant`
    // shorthand, which takes `tabular-nums` exactly as the longhand
    // `font-variant-numeric` does (verified there with
    // `react-native-web/dist/cjs/exports/StyleSheet/preprocess.js`). Reused
    // here rather than re-verified.
    //
    // ⚠️ OVER IS GOLD, NOT BRICK, and `app.css:20988-21008` says why in its own
    // words rather than leaving it to be inferred: "Brick is what this product
    // paints an overdue task and a destructive act — a verdict. Being over a
    // limit is neither… A column head that went red would teach the reader to
    // avoid the column rather than to finish what is in it." This drew
    // `tokens.brick` from the day it was written until 2026-09-09 — the one
    // thing that stylesheet warns against by name.
    count: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      fontWeight: 800,
      color: wipOver ? tokens.gold : tokens.muted,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 999,
      paddingHorizontal: 7,
      paddingVertical: 1,
      marginLeft: 'auto',
      fontVariant: 'tabular-nums',
      overflow: 'hidden',
    },
    // ⚠️ THE LIMIT IS QUIETER THAN THE COUNT — `.tasks-wip-limit`
    // (`app.css:20999-21002`, and `:21010-21011` for the over state). That
    // rule's own comment: "What is in the column now is the fact; what it is
    // meant to hold is the note beside it. A '/5' as loud as the number in
    // front of it would read as a fraction rather than as a target." This file
    // drew "12/5" as one flat string until 2026-09-09, so the target read as a
    // denominator. Blade splits the two into their own spans with no
    // whitespace between them (`wip-count.blade.php:46`, whose comment is
    // about exactly that); a nested `Text` is how RNW says the same thing.
    wipLimit: {
      opacity: wipOver ? 0.85 : 0.6,
      fontWeight: '500',
    },
    // `app.css:7513-7538`'s own `opacity: 0` resting state — see this file's
    // own docblock on why opacity (holding the pill's width) and not
    // `display`.
    countHidden: {
      opacity: 0,
    },
  });

  return (
    <View style={styles.head} testID={props.testID}>
      {section.foldable && (
        <>
          {/* The handle, or the gutter that stands in for it —
              `list.blade.php:837-866`. `aria-hidden` on both: neither is a
              control a reader is offered, and the drag is the mouse's and the
              finger's alone (`TaskDetailView.tsx`'s sub-task grip says the
              same thing about the same pair). */}
          {props.canDrag === true ? (
            <View
              style={[
                styles.grip,
                props.pointerIsCoarse === true ? styles.gripCoarse : !props.revealCount && styles.gripHidden,
              ]}
              dataSet={{ mineSectionGrip: '' }}
              aria-hidden
              testID={props.testID === undefined ? undefined : `${props.testID}-grip`}
            >
              {/* ⚠️ THE TOOLTIP SITS ON THE GLYPH, not on the box around it,
                  and only because `ViewProps` carries no `title` while
                  `TextProps` does — `TaskDetailView.tsx`'s own note on the
                  identical pair. Blade puts it on the aria-hidden span itself
                  (`list.blade.php:848-849`); the words are the same and so is
                  the aria-hidden subtree they live in. */}
              <Text style={styles.gripGlyph} title={props.dragHint}>
                {props.icon(GLYPH.grip)}
              </Text>
            </View>
          ) : (
            <View style={styles.gripGap} testID={props.testID === undefined ? undefined : `${props.testID}-grip-gap`} />
          )}
          <Pressable
            role="button"
            accessibilityLabel={props.collapseToggleLabel}
            title={props.collapseToggleLabel}
            accessibilityState={{ expanded: !collapsed }}
            onPress={props.onToggleCollapse ?? noop}
            onHoverIn={() => setChevronHovered(true)}
            onHoverOut={() => setChevronHovered(false)}
            style={styles.chevron}
            testID={props.testID === undefined ? undefined : `${props.testID}-toggle`}
          >
            <Text style={[styles.chevronGlyph, chevronHovered && styles.chevronGlyphHover]}>
              {props.icon(collapsed ? GLYPH.chevronRight : GLYPH.chevronDown)}
            </Text>
          </Pressable>
        </>
      )}

      {section.color != null && section.color !== '' && (
        <View style={[styles.dot, { backgroundColor: section.color }]} testID={props.testID === undefined ? undefined : `${props.testID}-dot`} />
      )}

      {canRename ? (
        <TextInput
          key={`${section.name}:${nameResetToken}`}
          ref={(node) => {
            nameFieldRef.current = node;
          }}
          defaultValue={section.name}
          onChangeText={setNameTyped}
          onBlur={commitName}
          onSubmitEditing={commitName}
          selectTextOnFocus
          // ⚠️ AS WIDE AS THE NAME, NOT A FIXED RANGE — see `styles.nameInput`'s
          // own docblock for the measurement and the reason.
          sizesToContent
          maxLength={120}
          accessibilityLabel={props.renameFieldLabel}
          style={styles.nameInput}
          testID={props.testID === undefined ? undefined : `${props.testID}-name-field`}
        />
      ) : (
        <Text style={styles.name} numberOfLines={1}>
          {section.name}
        </Text>
      )}

      {section.isDone === true && (
        <Text
          style={styles.doneFlag}
          accessibilityLabel={props.doneSectionTooltip}
          title={props.doneSectionTooltip}
        >
          {props.icon(GLYPH.done)}
        </Text>
      )}

      {/* `list.blade.php:934-957`'s own `@if ($canEdit && ($isSectionHeading ||
          $isRealSection))` — the strip appears for EITHER control, and each is
          gated separately inside it. See this file's own docblock on why those
          two conditions are different questions and why only one of them can be
          asked here. */}
      {(section.isReal === true || props.onAddTask !== undefined) && (
        <View style={[styles.tools, !revealTools && styles.toolsHidden]} testID={props.testID === undefined ? undefined : `${props.testID}-tools`}>
          {/* ⚠️ FIRST, BEFORE THE ⋯ — Blade's own order (`:938-945` then
              `:947-956`), and the `+` is the one a reader reaches for far more
              often. */}
          {props.onAddTask !== undefined && (
            <Pressable
              role="button"
              accessibilityLabel={props.addTaskLabel}
              title={props.addTaskLabel}
              onFocus={() => setToolsFocused(true)}
              onBlur={() => setToolsFocused(false)}
              onPress={addTask}
              style={(state) => [styles.menuButton, props.pointerIsCoarse === true && styles.menuButtonCoarse, state.hovered && styles.menuButtonOpen]}
              testID={props.testID === undefined ? undefined : `${props.testID}-add-button`}
            >
              <Text style={styles.menuButtonGlyph}>{props.icon(GLYPH.plus)}</Text>
            </Pressable>
          )}

          {section.isReal === true && (
            <Pressable
              ref={(node) => {
                menuButtonRef.current = node;
              }}
              role="button"
              accessibilityLabel={props.menuButtonLabel}
              title={props.menuButtonLabel}
              accessibilityState={{ expanded: menuOpen }}
              aria-haspopup="true"
              onFocus={() => setToolsFocused(true)}
              onBlur={() => setToolsFocused(false)}
              onPress={() => setMenu(!menuOpen)}
              style={(state) => [
                styles.menuButton,
                props.pointerIsCoarse === true && styles.menuButtonCoarse,
                (menuOpen || state.hovered) && styles.menuButtonOpen,
              ]}
              testID={props.testID === undefined ? undefined : `${props.testID}-menu-button`}
            >
              <Text style={styles.menuButtonGlyph}>{props.icon(GLYPH.ellipsis)}</Text>
            </Pressable>
          )}

          {menuOpen && (
            // ⚠️ MARKED SO THE DRAG ENGINE CAN REFUSE IT. With a mouse the
            // whole heading strip is the handle, and this panel is drawn
            // INSIDE that strip — `resources/js/web/drag/engine.ts` steps over the menu's buttons and
            // its WIP box (they are `INTERACTIVE`), but not over the panel's
            // own padding, so a press between two rows of the menu began
            // dragging the section. Tier A cannot ask about a pointer; it can
            // put a name on this box and let `sectionDrag.ts` look for it.
            // Found by review, 2026-09-10.
            <View style={styles.menuPanel} dataSet={{ mineSectionMenu: '' }}>
              <MineSectionMenu
                canArrange={canArrange}
                hideEmpty={hideEmpty}
                canDuplicate={props.canDuplicate ?? false}
                hasOtherSpace={props.hasOtherSpace ?? false}
                onDuplicate={props.onDuplicate ?? noop}
                wipChoices={props.wipChoices ?? []}
                labels={props.menuLabels ?? EMPTY_MENU_LABELS}
                icon={props.icon}
                onClose={closeMenu}
                onRename={openRenameFromMenu}
                onAddSection={props.onAddSection ?? noop}
                onSetWipLimit={props.onSetWipLimit ?? noAsyncOk}
                onFoldSubtasksInSection={props.onFoldSubtasksInSection ?? noop}
                onFoldAllSections={props.onFoldAllSections ?? noop}
                onToggleHideEmpty={props.onToggleHideEmpty ?? noop}
                onDeleteSection={props.onDeleteSection ?? noop}
                testID={props.testID === undefined ? undefined : `${props.testID}-menu`}
              />
            </View>
          )}
        </View>
      )}

      {/* ⚠️ AFTER THE TOOLS, NOT BEFORE — a markup-order swap found by the
          batch's own audit walking `list.blade.php:836-995` top to bottom
          against this file. Blade draws the `+`/⋯ strip first
          (`:934-956`) and this glyph after it (`:984`, via `@include(
          'app.partials.section-note', …)`); this file drew it first until
          this pass.

          ⚠️ AND `list.blade.php:961-969`'s OWN COMMENT IS STALE — THE CODE
          WINS. It claims "`order` in app.css is what lets one include serve
          both shapes" (a full-width row in the settings variant, or this
          glyph beside the ⋯ in the list variant). There is no `order`
          property anywhere on `.tasks-section-note-info`
          (`app.css:1199-1211`, read in full — `display: inline-flex` and a
          fixed 1.1rem box, nothing else). What actually places this glyph
          after the tools, in the LIST variant, is plain flex SOURCE ORDER —
          this JSX order, now matching Blade's markup order — plus the
          count's own `margin-left: auto` (`app.css:7497`, ported on `count`
          below) carrying the pill on past it to the strip's own end. */}
      {description !== '' && (
        // ⚠️ A `Text`, NOT A `Pressable` — `section-note.blade.php:94-97`'s own
        // rule for this variant: "there is nothing to press here… a button
        // would promise an editor this view does not have." No `role="img"`
        // here regardless — REVISED, this used to say the prop had no route
        // on `@piju/ui`'s primitives at all; `Text` forwards it fine (proven
        // in `MineListRow.tsx`'s own static section-pick chip, which sets
        // it). Simply not asked for on THIS glyph; the accessible name below
        // already carries the whole of what the Blade `aria-label` states.
        <Text
          style={styles.infoGlyph}
          dataSet={{ tip: description }}
          accessibilityLabel={`${props.descriptionLabel}: ${description}`}
          testID={props.testID === undefined ? undefined : `${props.testID}-description`}
        >
          {props.icon(GLYPH.info)}
        </Text>
      )}

      {props.count !== null && (
        <Text
          // ⚠️ AND OPAQUE ON A COARSE POINTER — the grip and the tools above
          // make the same exception, for the same reason: a finger cannot
          // hover, and Blade draws this badge permanently at a phone's width.
          style={[styles.count, !props.revealCount && props.pointerIsCoarse !== true && styles.countHidden]}
          // ⚠️ THE OTHER HALF OF `margin-left: auto` LIVES IN THE STYLESHEET,
          // and this is what it hangs off. `app.css:7513-7529` also makes the
          // Blade badge `position: sticky; right: .25rem` so it stays at the
          // VISIBLE right edge while the table scrolls sideways — measured
          // there, "the count sat 190px beyond the visible box before this" —
          // and `packages/ui/style.ts:76-80` refuses `position: 'sticky'`
          // outright. So Tier A pushes it right and `.tasks-mine-list
          // [data-mine-section-count]` pins it. An attribute rather than a
          // `testID` suffix: a stylesheet keyed on a test hook breaks when
          // somebody renames a test.
          dataSet={{ mineSectionCount: '' }}
          testID={props.testID === undefined ? undefined : `${props.testID}-count`}
        >
          {String(props.count)}
          {section.wipLimit != null && <Text style={styles.wipLimit}>/{section.wipLimit}</Text>}
        </Text>
      )}
    </View>
  );
}
