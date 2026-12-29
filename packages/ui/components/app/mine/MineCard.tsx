/**
 * One task card on the kanban board — the Tier A twin of
 * `resources/views/app/partials/card.blade.php`. Stage 3's board is the first
 * screen this product draws as a kanban rather than a table, and this file is
 * its one row shape: every column (`MineBoardColumn.tsx`) and the assigned
 * arm both draw it, unchanged.
 *
 * ⚠️ EVERY CARD FACT IS ALWAYS IN THE DOM. `card.blade.php:268-282`'s own
 * words: "the reader's own choice of what a card says (`app.partials.board-
 * menu`) is `data-details` on the board's scope and a CSS rule per detail —
 * so ticking a box costs no round trip … And the DRAWER patches these in
 * place." This file therefore draws `data-fact="priority|due|assignee|
 * labels|fields"` on five nodes UNCONDITIONALLY and hides an unanswered one
 * with a per-card `display: 'none'` (the same fact this card would answer
 * `false` to on ANY render, never something the reader's stored preference
 * flips) — and this component carries **no `cardDetails` prop at all**, so it
 * is structurally unable to re-render every card on the board when the
 * reader ticks a box in "Card details". `approval`, `repeat`, `blocked` and
 * `subtasks` carry the identical `data-fact` marker and the identical
 * per-card `.is-empty` rule, but — `card.blade.php:184-187`,`:297`,`:315`,
 * `:324` — none of the five is ever gated by the reader's own choice; only
 * `priority`/`due`/`assignee`/`labels`/`fields` are.
 *
 * ⚠️ THE READER'S OWN TOGGLE ALREADY REACHES THIS CARD — FIXED, R7, STAGE 3'S
 * SECOND FIX ROUND. This paragraph used to report the CSS as missing ("nothing
 * this batch owns can make those two existing rules match… reported rather
 * than silently left for somebody to rediscover as 'the reader's toggle does
 * nothing yet'"); that is no longer true, and the toggle was measured working
 * end to end before this correction was written, not assumed. `app.css:
 * 689-693`/`:702` key the VANILLA card's toggle off the literal classes
 * `.tasks-board-scope`/`.tasks-card`, which — `packages/ui/primitives.tsx`'s
 * `ViewProps`/`PressableProps`/`TextProps` expose no `className` prop of any
 * kind — can never match a node this file, `MineBoardColumn` or
 * `MineBoardView` renders. The attribute-keyed twin the paragraph below used
 * to ask somebody to write already exists, immediately below that class-keyed
 * block, at `app.css:728-733`:
 * `[data-mine-board-scope]:not([data-details~="due"]) [data-fact="due"], …
 * { display: none !important; }` — one selector per detail, `!important`
 * in the rule as shipped (this file does not itself need to know why; that
 * choice lives in `app.css`, not here). Every `data-fact` value this file
 * writes matches Blade's own vocabulary exactly, which is what let that rule
 * need no translation layer once written.
 *
 * ⚠️ THE PRIORITY SPINE IS A REAL NODE, NOT A PSEUDO-ELEMENT — it cannot be
 * one; `packages/ui/style.ts`'s `REFUSED.content`: "no pseudo-elements in
 * React Native — render the thing." `card.blade.php[data-priority]::before`
 * becomes `styles.spine`, an absolutely-positioned `View` down the card's own
 * left edge. Every visible priority now spans the full card height, as
 * requested in the board visual review; the older Blade half-height high
 * and 22%-height low markers no longer apply here. Medium stays transparent;
 * urgent, high and low retain their brick, gold and muted colours. It carries the SAME
 * `data-fact="priority"` value the urgent chip carries, for the reason
 * given two paragraphs up — one future CSS rule keyed on that attribute
 * value can zero out both nodes at once, exactly as `app.css:702`'s own
 * three-selector-deep override reaches the pseudo-element AND the chip today.
 *
 * ⚠️ `data-rank` / `data-due` / `data-assignee` ARE SEPARATE FROM WHAT THIS
 * CARD DRAWS, and card.blade.php:98-106 says why: "NONE OF THE THREE CAN BE
 * READ OFF THE CARD. The spine is a colour, the assignee is two initials in
 * a disc, and the deadline chip says 'Sunday'." `MineCardTask.rank` and
 * `.dueValue` therefore exist purely to be written to `dataSet` — the RAW
 * `Y-m-d`/rank string, never shown — while `due`/`assignee` carry the
 * FINISHED words a reader sees. `data-assignee` is the one exception: Blade
 * writes the identical trimmed name into both the attribute and the chip
 * (`card.blade.php:109,341`), so this file derives it from `assignee.name`
 * rather than asking the caller for a third copy of the same string.
 *
 * ⚠️ THE CARD IS ITS OWN DRAG HANDLE — `card.blade.php:4-9`: "there is no
 * grip … it cost the top-right corner of every card on the board — which is
 * where the ⋯ now sits." This file draws no grip of any kind. Dragging is
 * `resources/js/web/app/mine/cardDrag.ts`'s territory (batch B), reading the
 * DOM this file renders; `.tasks-card.is-draggable`'s own visual (`cursor:
 * grab`) has no route here either — `cursor` is on `packages/ui/style.ts`'s
 * own `REFUSED` list ("a native surface has no cursor — Pressable already
 * sets one on the web"), and the card's outer node is a plain `View`, not a
 * `Pressable`, so it gets no automatic pointer cursor. A minor, disclosed
 * cosmetic gap, not a functional one.
 *
 * ⚠️ `data-repeats` IS ALWAYS WRITTEN, `"0"` INCLUDED — `card.blade.php:87-91`:
 * "As a conditional attribute the drawer could not turn it ON." Same rule
 * `MineListRow.tsx`'s own row-level `dataSet` follows for `done`/`canEdit`.
 *
 * ⚠️ NO NESTED `Pressable`. Same shape `TaskRow.tsx`'s own docblock settles:
 * react-native-web's `PressResponder.onClick` calls `stopPropagation()`
 * unconditionally, and a `<div role="button">` nested inside another one is
 * bad accessibility regardless. This card therefore has FIVE sibling
 * interactive surfaces, never nested: the completion checkbox, the title
 * text (opens the card), an optional injected source link, the `⋯` (row
 * menu), and a second "open" `Pressable` wrapping everything below the
 * title line — so pressing the approval/labels/fields/context/meta rows
 * also opens the card, matching `.tasks-card { cursor: pointer }`'s
 * whole-card affordance, without ever putting one `Pressable` inside
 * another.
 *
 * ⚠️ THE CHECKBOX WRITES NOW — A DELIBERATE DEPARTURE FROM
 * `MineListRow.tsx`'S OWN STAGE 2B DECISION, NOT AN OVERSIGHT THERE (N15,
 * stage 3 review). `card.blade.php:119-124` is a real
 * `<input type="checkbox">` with `@checked($done)`, `title=` AND
 * `aria-label=`; a bare `View` with only `accessibilityLabel` — this file's
 * own shape until this round — is a widget with no state and no role, which
 * a screen reader announces as a label pointing at nothing. `onToggleDone`
 * is REQUIRED, not optional, matching `onRowMenu`'s own rule two paragraphs
 * up: `hasCheck` already decides per-task whether the box draws at all, so
 * an absent handler here would be exactly the "draws and does nothing"
 * defect that rule refuses. `MineListRow.tsx`'s own box stays inert — a
 * DIFFERENT file, out of this batch's ownership, not touched by this round
 * — so the list and the board now genuinely disagree until a later round
 * closes the same gap there.
 *
 * ⚠️ `data-complete="{id}"` IS THE OTHER HALF OF THE SAME FIX, FOUND WHILE
 * WIRING IT: `web/complete.ts`'s own docblock names a `Pressable role=
 * "checkbox"` — a `<div>`, not an `<input>` — as "the door a React screen
 * comes through" for the SHARED write `web/completeToggle.ts` already runs for
 * Blade (the blocked-task confirmation, the optimistic strike-through, the
 * parent count, the flash, the offline outbox, the refusal that puts the
 * tick back). `window.TasksComplete.toggle(node, done)` shims exactly the
 * two properties this box cannot answer itself (`checked`/`disabled`,
 * mirrored onto `aria-checked`/`aria-disabled`) and reads everything else —
 * `data-complete` included — straight off the real node
 * (`web/completeToggle.ts:764,826,995`). Without this attribute the shared
 * write has no id to build `/items/{id}/complete` from; `onToggleDone`
 * alone is not the whole fix.
 *
 * ⚠️ FIVE TYPES THIS FILE WAS TOLD TO REUSE, AND TWO GENUINELY DO NOT FIT.
 * The contract names `MineRowEdit`, `MineVisibilityShape`, `MineAssigneeShape`,
 * `MinePriorityShape` and `MineFieldCellShape` (`MineListRow.tsx:165-579`) as
 * this page's shared vocabulary. `MineAssigneeShape` and `MineFieldCellShape`
 * are imported and used below — they are exactly what the assignee disc and
 * the coloured field chips need. The other three are not used, and each for
 * a stated reason rather than an oversight:
 *   - `MineRowEdit` is the LIST's stage-2b inline-edit write surface (title,
 *     priority, due, assignee, section, labels, paste). `card.blade.php` has
 *     no inline-editable field of any kind — every fact on a card is read-
 *     only except the completion checkbox, which writes through its own
 *     `onToggleDone` rather than through this shape's six field
 *     callbacks — so there is nothing here for `MineRowEdit` to attach to.
 *   - `MineVisibilityShape` is `list-row.blade.php`'s "Task visibility" cell
 *     (`fa-lock`/`fa-users` plus "Only me" or a board's name). No such cell
 *     exists anywhere in `card.blade.php` — grepped, absent — so importing
 *     the shape would be a prop this card never reads.
 *   - `MinePriorityShape` is `{ label, tone: 'urgent'|'high'|'low' }`, built
 *     for a row that prints the priority WORD for three of the four levels.
 *     A card never does: `card.blade.php:288-291`'s own chip is gated on
 *     `priority === 'urgent'` alone, and `medium`/`high`/`low` are drawn
 *     ONLY as the spine's colour and length — a fourth state (`medium`) the
 *     shape's own three-tone union cannot express, and a `label` the spine
 *     never shows. `MineCardTask.priority` is the raw four-way union instead,
 *     driving the spine AND the urgent chip's gate from one field, matching
 *     `data-priority` doing the same job in Blade.
 *
 * ⚠️ `lineHeight` PINNED, `tokens['font-sans']` NAMED, ON EVERY `Text` BELOW —
 * the trap this page's own contract names twice: an unnamed font draws in
 * `-apple-system`, and an unpinned line box comes in 10-14% short of Blade's.
 *
 * ⚠️ A COLOURED FIELD CHIP'S TEXT NO LONGER EQUALS ITS OWN BACKGROUND (N4,
 * stage 3 review). This file used to set `color`, `backgroundColor` AND
 * `borderColor` all to `field.color` — unreadable by construction. Blade's
 * intent (`app.css:10794-10808`) is `color-mix()`, which `packages/ui/
 * style.ts`'s own `REFUSED.content` list has no route for; `MineListRow.tsx:
 * 2532-2534` already flattens the identical gap the same way this file now
 * does: a neutral `surface-2` background, `field.color` on the border AND
 * the text, never on the background.
 *
 * ⚠️ THE FIELD CHIP'S TOOLTIP IS THE FIELD'S NAME, NOT ITS ANSWER
 * (N17). `card.blade.php:258` — `title="{{ $cardField['name'] }}"` — and
 * `$cardField['value']` (this file's own `field.text`) is what the chip
 * DISPLAYS, a different string. `MineFieldCellShape` (`MineListRow.tsx`)
 * carries no `name` — the list draws it as a column HEADER, never a
 * tooltip, so the row cell never needed one — so this file declares
 * `MineCardFieldShape`, a local extension adding exactly that one field,
 * rather than editing a type `MineListRow.tsx` owns (outside this batch's
 * file list).
 *
 * ⚠️ TITLE ALSO RIDES ON THE ICON HALF OF THE BLOCKED/SUBTASKS/DUE CHIPS,
 * NOT ONLY THE LABEL (N17). Blade's `title` sits on the OUTER `<span
 * class="tasks-chip">` (`card.blade.php:315-317,324-325,333-335`), so
 * hovering either half shows it. `ViewProps` carries no `title` route at
 * all — only `Text`/`Pressable` do (`DateChip.tsx`'s own docblock records
 * the identical constraint, and the identical reason a `Text`-flex-row
 * substitute is refused: react-native's `Text` lays out nested `Text`
 * children as inline text runs, not flex items — swapping the chip's outer
 * `View` for a `Text` to gain a `title` route would break the icon/label
 * side-by-side layout on native). The fix here is the OTHER side of that
 * trade: the SAME title string on BOTH the icon `Text` and the label `Text`,
 * so only the bare padding between them — never either glyph or word — stays
 * silent. The assignee chip's icon is `<Avatar>` (`Avatar.tsx`), which has
 * no `title` prop of any kind and is outside this batch's file list; its
 * disc therefore keeps the disclosed gap `DateChip.tsx` already carries for
 * the identical reason, recorded rather than silently treated as fixed.
 *
 * ⚠️ THE STATIC DONE ICON IS UNCONDITIONAL AGAIN, VISIBILITY ASIDE (C9).
 * `card.blade.php:125-127` draws `<i class="… tasks-card-done-icon">`
 * whether or not the task is done — `board-dnd.js:294-297` says why: "the
 * card has to show [completion] without a reload… `is-done` … REVEALS the
 * card's check icon, which is why the icon is rendered on every card rather
 * than only on completed ones." A React re-render from state does not need
 * that trick — but a component with the icon absent from the tree entirely
 * IS a trap for exactly the in-place-patching shape `board-dnd.js` used,
 * before it was deleted, should this card ever be touched that way again.
 * The icon now follows the same
 * always-present, `display: 'none'`-when-answered-no rule every `data-fact`
 * node on this card already follows, rather than being a second, divergent
 * pattern. It carries no label — Blade's own `<i>` here has neither `title`
 * nor `aria-label` either, and a static label that read "Mark incomplete"
 * on an inert, undone card would announce an action nobody can take.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { priorityTick, SUBTASK_TICK_GLYPH } from '../task/priorityTick';
import type { TaskKind } from '../TaskRow';
import type { MineAssigneeShape, MineFieldCellShape } from '../../../../../resources/js/ui/app/mine/MineListRow';
import { LabelChip, type LabelChipShape } from '@piju/ui/components/app/LabelChip';
import { Avatar } from '@piju/ui/components/app/Avatar';

export type MineCardApprovalStatus = 'approved' | 'changes_requested' | 'rejected';

/** `$approved` — `card.blade.php:188-197`. */
export interface MineCardApproval {
  status: MineCardApprovalStatus;
  /** `__('app.approval_' . $approved)` — already translated; this file calls no translator. */
  label: string;
}

/**
 * The due chip's finished words — `DueLabel::forDate()` plus the time suffix,
 * the full date for the tooltip, and which of the two brick-adjacent tones it
 * draws in. See this file's own top docblock: `MineCardTask.dueValue` is the
 * SEPARATE raw `Y-m-d` the chip cannot be reverse-engineered into.
 */
export interface MineCardDue {
  /** `$dueSaid` — "Saturday", "Tomorrow 14:30". */
  text: string;
  /** `$task->due_date->format('d/m/Y')` — the tooltip. */
  title: string;
  /** `tasks-chip--overdue` when true, `tasks-chip--due-soon` when false — `card.blade.php:333`. */
  overdue: boolean;
}

/**
 * `MineFieldCellShape` (`MineListRow.tsx`) plus the one fact the card's own
 * chip needs that the list's cell never did — see this file's own top
 * docblock (N17). An EXTENSION, not an edit of `MineFieldCellShape` itself:
 * that type belongs to `MineListRow.tsx`, outside this batch's file list.
 */
export interface MineCardFieldShape extends MineFieldCellShape {
  /** `$cardField['name']` — the field's own name, `card.blade.php:258`'s tooltip. A DIFFERENT string from `text`, which is the ANSWER (`$cardField['value']`). */
  name: string;
}

export interface MineCardTask {
  id: number;
  title: string;
  kind: TaskKind;
  /** The kind glyph's accessible name/tooltip; `null` for an ordinary task, which draws neither glyph nor chip. */
  kindLabel: string | null;
  done: boolean;
  /** `$hasCheck = $canEdit && !$task->isApproval()`'s other half; this file computes `hasCheck` itself from `canEdit` and `kind`. */
  canEdit: boolean;
  /** `data-priority` verbatim — drives the spine AND the urgent chip's gate. See this file's own top docblock on why `MinePriorityShape` does not fit here. */
  priority: 'urgent' | 'high' | 'medium' | 'low';
  /** `data-rank` — `$task->rankOnBoard()`. Never shown; written only for `resort.js`'s twin on this page to read from — resort.js itself is gone now (with the /mine React cutover), and no such twin has been built here either, the same open question `MineCalendarChip.tsx`'s own `data-rank` note names for the calendar side. */
  rank: string;
  /** `data-due` — `Y-m-d`, or `''` for no date. Separate from `due` below; see this file's own top docblock. */
  dueValue: string;
  due: MineCardDue | null;
  /** `null` means unassigned — never a pre-filled "Unassigned" string, matching `TaskRowPerson`'s own rule. */
  assignee: MineAssigneeShape | null;
  labels: LabelChipShape[];
  /** Coloured custom-field answers only — `TaskFieldService::colouredAnswers()`, `card.blade.php:224-260`. */
  fields: MineCardFieldShape[];
  /**
   * `$ownsFieldPalette` — `card.blade.php:249-251`: whose colour PALETTE
   * `fields` above is drawn in. Always true on a single board's own page;
   * on a page spanning boards (My tasks), true only when this task's own
   * board is the reader's picker board — a chip off a colleague's board
   * still draws in the reader's own colours, so a drawer that repainted it
   * from a payload keyed by this flag would swap in the wrong palette.
   * Written to `data-fields-owned` (C12) for `task-drawer.js` to read; that
   * file is gone now (round 5, 2026-09-18), and no live module reads this
   * attribute off the DOM any more — the `fieldsOwned` prop above is what
   * every current caller of this component reads instead.
   */
  fieldsOwned: boolean;
  /** `null` means unanswered — `approval` carries no `is-empty` class at all in Blade; it is drawn by a plain `@if`, matched here by a plain conditional. */
  approval: MineCardApproval | null;
  repeats: boolean;
  /** Open blockers only — `card.blade.php:312-313`'s own rule: "A task whose blockers are all finished is not blocked." */
  blockedCount: number;
  /** `trans_choice('app.blocked_flag', blockedCount)` — already resolved; Tier A calls no translator. */
  blockedTooltip: string;
  subtasksCount: number;
  completedSubtasksCount: number;
  /** Open, non-trashed direct children, UNFILTERED — absent derives `subtasksCount - completedSubtasksCount`. Distinct from the `subtasksCount`/`completedSubtasksCount` pair below, which stays whatever the board's own filters left (the `2/5` chip). */
  openSubtasks?: number;
  /** Absent/1 means one board only — no shared badge. `on_boards` — `SpaceController`'s own query, never a relation read per card. */
  boardCount: number;
  /** `trans_choice('app.on_boards', boardCount)`. Present only when `boardCount > 1`; read only then. */
  sharedTooltip?: string | null;
  /** The board this card came off, when the page spans more than one — `card.blade.php:262-266`. `null` draws no row at all (a plain `@if`, not an `is-empty` fact). */
  context: string | null;
  /** `Task::sourceLink()` — an `http(s)` URL, already validated server-side. `null`/absent draws no glyph. */
  sourceLink?: string | null;
  /**
   * R13, stage 3's second fix round. A queued write for this card has not
   * left the machine — `board-dnd.js:283-285`'s own `window.TasksOffline.
   * markPending(card)`, on a drag the offline queue is holding. `.is-outbox-
   * pending` (`app-offline.css:99-103`) is the vanilla marker; drawn here as
   * `styles.pending`, matching `MineListRow.tsx:736`'s own identical field —
   * same name, same type, so a caller wiring both from one `pendingIds` set
   * (`BoardHost.tsx`) needs no second convention.
   *
   * ⚠️ THE HOST'S FACT, NOT THE CARD'S — `MineListRow.tsx`'s own docblock on
   * its twin says why: the marker comes off when the queue empties, one
   * moment for every marked card at once, which a card holding its own
   * boolean could never hear and a card the board has unmounted (moved to
   * another column, or off screen) could not keep.
   */
  pending?: boolean;
}

/** Words that do not vary per card. Tier A calls no translator of its own. */
export interface MineCardVocabulary {
  /** `app.mark_complete`. */
  markComplete: string;
  /** `app.mark_incomplete` — the checkbox's own label/title once checked. NOT the static done-icon's label: that element carries none, matching Blade's own bare `<i>` — see this file's own top docblock (C9). */
  markIncomplete: string;
  /** `app.row_menu` — the `⋯`'s tooltip and accessible name. */
  rowMenu: string;
  /** `app.priority_urgent` — the urgent chip's own word. */
  priorityUrgent: string;
  /** `app.repeat` — the repeat chip's tooltip. Named `repeats` to match `MineRowVocabulary`'s own field for the identical key. */
  repeats: string;
  /** `app.subtasks` — the sub-task chip's tooltip. */
  subtasks: string;
  /** `app.source_open` — the source link's accessible name. Read only when `renderSourceLink` is supplied. */
  sourceOpen?: string;
  /**
   * `app.js.open_subtasks_tick`, count-taking. Optional: this key is not in
   * `generated/mine.ts`'s projection (only `generated/task-row.ts` and
   * `generated/task-detail.ts` carry it), so `mineLabels()` cannot build it
   * today — a caller passing this word supplies its own translation.
   */
  openSubtasks?: (count: number) => string;
}

export interface MineCardProps {
  task: MineCardTask;
  vocabulary: MineCardVocabulary;
  icon: (glyph: string) => React.ReactNode;
  /** The card was pressed anywhere outside an interactive child — opens the drawer. Required: Blade's whole card is `cursor: pointer` for every reader, editor or viewer alike. */
  onOpen: (id: number) => void;
  /**
   * The `⋯` was pressed. Required, not optional — the button itself is
   * UNCONDITIONAL in Blade (`card.blade.php:175-178`, no `@if` around it),
   * so an optional callback here would be a button that draws and does
   * nothing, the exact defect `TaskRow.tsx`'s own docblock warns against.
   */
  onRowMenu: (id: number) => void;
  /**
   * The completion checkbox was pressed. Required, not optional, the same
   * rule `onRowMenu` just above states for the identical reason (N15, stage
   * 3 review): whether the BOX draws is `hasCheck`'s own business
   * (`task.canEdit && task.kind !== 'approval'`), computed inside this
   * component — an optional callback here would let a caller draw a live,
   * checked-state-bearing checkbox that silently no-ops on every press.
   */
  onToggleDone: (id: number) => void;
  /**
   * The source glyph as a real link — `card.blade.php:157`'s own
   * `<a target="_blank" rel="noopener noreferrer">`. Tier A has no anchor;
   * see `MineListRow.tsx`'s identical seam. Optional — absent draws no
   * glyph, which is what a fixture predating the paste-a-link feature gets.
   */
  renderSourceLink?: (url: string) => React.ReactNode;
  testID?: string;
}

const GLYPH = {
  done: 'fas fa-circle-check',
  milestone: 'fas fa-diamond',
  approval: 'fas fa-stamp',
  shared: 'fas fa-clone',
  rowMenu: 'fas fa-ellipsis',
  checkTick: 'fas fa-check',
  urgent: 'fas fa-bolt',
  repeat: 'fas fa-rotate',
  blocked: 'fas fa-hourglass-half',
  subtasks: 'fas fa-list-check',
  dueOverdue: 'fas fa-triangle-exclamation',
  dueSoon: 'fas fa-calendar-day',
  context: 'fas fa-table-columns',
};

const TITLE_SIZE = 13.68;

export function MineCard(props: MineCardProps): React.ReactElement {
  const tokens = useTokens();
  const { task, vocabulary, icon } = props;
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  // `.tasks-card:hover` (app.css:446-450) — the card is a plain `View`, not a
  // `Pressable` (its two clickable pieces are `titlePress`/`body` below), so
  // its own hover is answered the way `ViewProps` documents for exactly this
  // case: `onPointerEnter`/`onPointerLeave` on the box itself, non-bubbling
  // like the CSS pseudo-class they restate.
  const [hovered, setHovered] = useState(false);

  // `$hasCheck = $canEdit && !$task->isApproval()` — `card.blade.php:30`.
  const hasCheck = task.canEdit && task.kind !== 'approval';
  const assigneeValue = task.assignee?.name ?? '';
  const openSubtasks = task.openSubtasks ?? task.subtasksCount - task.completedSubtasksCount;
  const showOpenSubtasks = !task.done && openSubtasks > 0;
  const openSubtasksWords = showOpenSubtasks ? vocabulary.openSubtasks?.(openSubtasks) : undefined;

  // The spine — `app.css:456-507`. See this file's own top docblock on why a
  // real node stands in for `::before`.
  const spineColor =
    task.priority === 'urgent' ? tokens.brick : task.priority === 'high' ? tokens.gold : task.priority === 'low' ? tokens.muted : 'transparent';

  const styles = StyleSheet.create({
    // `.tasks-card` (app.css:434-445). Shadow approximated — see
    // `MineColumnMenu.tsx`'s own note on `--shadow-sm`'s `color-mix()` having
    // no route into the `shadowColor`/`shadowOffset`/`shadowOpacity`/
    // `shadowRadius` quartet.
    card: {
      position: 'relative',
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 11,
      paddingTop: 9.6,
      paddingRight: 11.2,
      paddingBottom: 8.8,
      paddingLeft: 12.8,
      overflow: 'hidden',
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.08,
      shadowRadius: 6,
    },
    // `.tasks-card:hover` (app.css:446-450) — `border-color`/`box-shadow`
    // only; `transform: translateY(-1px)` is left off, matching this
    // codebase's own precedent (`Mast.tsx`'s `iconTileHovered` docblock: "no
    // lift idiom exists elsewhere in this Tier A tree"). `--shadow-md`'s own
    // `color-mix()` has no route into the quartet below any more than
    // `--shadow-sm` does (this file's own note on `card` above); the same
    // approximation `MineColumnMenu.tsx`'s own `panel` style already uses for
    // the identical token, reused here rather than a third guess at it.
    cardHover: {
      borderColor: tokens['line-strong'],
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: 0.14,
      shadowRadius: 30,
    },
    // `.tasks-card.is-done` (app.css:654).
    cardDone: {
      opacity: 0.68,
    },
    // `.is-outbox-pending` (`app-offline.css:99-103`) — 1px dashed `--faint`,
    // offset inward, `.25rem` radius. R13, stage 3's second fix round; the
    // identical style `MineListRow.tsx` already ships for the list's own
    // row, including its own note on why an outline and not a border:
    // "survives on a card, a list row and a sub-task row alike, none of
    // which share a background." `outline` (the shorthand) is a REFUSED
    // `packages/ui/style.ts` property ("use borderColor, or leave focus to
    // the platform"); the four long hands are not.
    pending: {
      outlineStyle: 'dashed',
      outlineWidth: 1,
      outlineColor: tokens.faint,
      outlineOffset: -1,
      borderRadius: 4,
    },
    // `.tasks-card::before` (app.css:456-507).
    spine: {
      position: 'absolute',
      left: 0,
      width: 3,
      backgroundColor: spineColor,
      top: 0,
      bottom: 0,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      // Shrink the title beside its checkbox; only the words may wrap.
      flexWrap: 'nowrap',
      gap: 6.4,
    },
    checkbox: {
      width: 18,
      height: 18,
      borderRadius: 6,
      borderWidth: 1.5,
      borderStyle: 'solid',
      borderColor: tokens['line-strong'],
      backgroundColor: tokens.surface,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    checkboxChecked: {
      borderColor: tokens.forest,
      backgroundColor: tokens.forest,
    },
    checkboxTick: {
      fontFamily: tokens['font-sans'],
      fontSize: 9,
      lineHeight: 12.6,
      color: tokens.surface,
    },
    checkboxGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      lineHeight: 12,
      color: priorityTick(tokens, task.priority)?.borderColor ?? tokens.muted,
    },
    doneIcon: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 19.6,
      color: tokens.forest,
    },
    // `.tasks-kind-icon` (app.css:12740-12747).
    kindIcon: {
      fontFamily: tokens['font-sans'],
      fontSize: TITLE_SIZE * 0.72,
      lineHeight: TITLE_SIZE * 0.72 * 1.4,
    },
    kindMilestone: { color: tokens.gold },
    kindApproval: { color: tokens['accent-deep'] },
    // `.tasks-card-shared` — faint, AFTER the title (see app.css).
    shared: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 16.13,
      color: tokens.faint,
      marginLeft: 4.8,
    },
    // The title press covers only the title text — see this file's own top
    // docblock on the sibling-Pressable shape.
    titlePress: {
      flexShrink: 1,
      minWidth: 0,
    },
    // `.tasks-card-title` (app.css:508-524).
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: TITLE_SIZE,
      lineHeight: TITLE_SIZE * 1.38,
      fontWeight: 600,
      color: tokens.ink,
      overflowWrap: 'anywhere',
    },
    titleDone: {
      color: tokens.faint,
      textDecorationLine: 'line-through',
    },
    // `.tasks-card-title > .tasks-rowmenu` (app.css:534-538) — pushed to the
    // strip's own end. `.tasks-rowmenu` itself (app.css:12651-12667) rests at
    // `opacity: .45`.
    rowMenu: {
      marginLeft: 'auto',
      width: 22,
      height: 22,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 6,
      flexShrink: 0,
      opacity: 0.45,
    },
    // `.tasks-card:hover .tasks-rowmenu` (app.css:12674) lifts it on the
    // card's own ancestor hover (`hovered`, tracked above for `cardHover`);
    // `.tasks-rowmenu:hover` (app.css:12681) does the same on the button's
    // own hover — `MineAgendaBlock.tsx`'s `rowMenuButtonOn` is the identical
    // pair for the same class.
    rowMenuOn: {
      opacity: 1,
    },
    // `.tasks-rowmenu:hover` (app.css:12681-12685) — background only, the
    // same call as `MineListRow.tsx`'s own `toolButtonHot` for the identical
    // shared class.
    rowMenuHover: {
      backgroundColor: tokens['surface-2'],
    },
    rowMenuGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 16.8,
      color: tokens.faint,
    },
    // Every `data-fact` wrapper below shares this rule when its card has no
    // answer for it — the per-card half of `.is-empty`; see this file's own
    // top docblock for the reader-preference half this cannot reach.
    hidden: {
      display: 'none',
    },
    // `.tasks-card-labels` (app.css:8391-8399) — used for BOTH the approval
    // row and the labels row, exactly as Blade reuses one class for both.
    labelsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 4,
      marginTop: 5.6,
    },
    // `.tasks-chip--approval-*` (app.css:14241-14243) over the base
    // `.tasks-chip` face (app.css:706-720).
    approvalChip: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.04,
      lineHeight: 17.664,
      fontWeight: 700,
      paddingVertical: 0.8,
      paddingHorizontal: 6.72,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      backgroundColor: tokens['surface-2'],
    },
    // `.tasks-card-fields` (app.css:10813-10820).
    fieldsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 3.2,
      marginTop: 3.2,
    },
    // `.tasks-choice-chip` (app.css:10764-10779). `color-mix()` flattened to
    // the flat validated hex — `LabelChip.tsx`'s own precedent for the
    // identical CSS-function gap.
    choiceChip: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 16.32,
      fontWeight: 700,
      paddingVertical: 0.8,
      paddingHorizontal: 6.4,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
    },
    // `.tasks-card-context` (app.css:4360-4372).
    contextRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4.8,
      marginTop: 4.8,
    },
    contextGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 15.23,
      color: tokens.faint,
    },
    contextText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 15.23,
      fontWeight: 700,
      color: tokens.faint,
      flexShrink: 1,
      minWidth: 0,
    },
    // `.tasks-card-meta` (app.css:658-665).
    metaRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      columnGap: 4.8,
      marginTop: 8,
    },
    // `.tasks-chip` base (app.css:706-720).
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      maxWidth: '100%',
      paddingVertical: 0.8,
      paddingHorizontal: 6.72,
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
    },
    chipText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.04,
      lineHeight: 17.664,
      fontWeight: 700,
      color: tokens.muted,
    },
    // `.tasks-chip--urgent` (app.css:728).
    chipUrgent: {
      borderColor: 'transparent',
      backgroundColor: tokens['brick-tint'],
    },
    chipUrgentText: {
      color: tokens.brick,
    },
    // `.tasks-chip--blocked` (app.css:7488-7495).
    chipBlocked: {
      borderColor: tokens['brick-tint'],
      backgroundColor: tokens['brick-tint'],
      gap: 3.2,
    },
    chipBlockedText: {
      color: tokens.brick,
    },
    // `.tasks-chip--overdue` (app.css:731) and `.tasks-chip--due-soon` (app.css:730).
    chipOverdue: {
      borderColor: 'transparent',
      backgroundColor: tokens['brick-tint'],
    },
    chipOverdueText: {
      color: tokens.brick,
    },
    chipDueSoonText: {
      color: tokens['ink-soft'],
    },
    // `.tasks-chip:has(.tasks-avatar) { padding-left: .1rem; }` (app.css:726)
    // — "an avatar is 20px against a chip's ~19px text line, so the chip
    // gives back its left padding rather than growing taller than its
    // neighbours." `:has()` has no route in Tier A; applied as a conditional
    // style on the chip itself instead of a selector.
    chipWithAvatar: {
      paddingLeft: 1.6,
    },
  });

  return (
    <View
      style={[styles.card, hovered && styles.cardHover, task.done && styles.cardDone, task.pending === true && styles.pending]}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      dataSet={{
        taskRow: '',
        taskId: String(task.id),
        taskType: task.kind,
        canEdit: task.canEdit ? '1' : '0',
        done: task.done ? '1' : '0',
        repeats: task.repeats ? '1' : '0',
        rank: task.rank,
        due: task.dueValue,
        assignee: assigneeValue,
        priority: task.priority,
      }}
      testID={props.testID}
    >
      <View style={styles.spine} dataSet={{ fact: 'priority' }} aria-hidden testID={part('spine')} />

      <View style={styles.titleRow} testID={part('title-row')}>
        {hasCheck ? (
          <Pressable
            role="checkbox"
            accessibilityState={{ checked: task.done }}
            accessibilityLabel={
              openSubtasksWords
                ? `${vocabulary.markComplete}, ${openSubtasksWords}`
                : task.done
                  ? vocabulary.markIncomplete
                  : vocabulary.markComplete
            }
            title={task.done ? vocabulary.markIncomplete : vocabulary.markComplete}
            onPress={() => props.onToggleDone(task.id)}
            // ⚠️ `data-complete` IS NOT DECORATIVE — `card.blade.php:121`'s own
            // attribute, read by `web/completeToggle.ts:764,826,995` to build the
            // write's own URL (`/items/{data-complete}/...`) and to find the
            // control from a `change`/click target. `web/complete.ts`'s own
            // docblock names this exact node "the door a React screen comes
            // through": `window.TasksComplete.toggle(node, done)` shims the two
            // properties a `Pressable role="checkbox"` cannot answer
            // (`checked`/`disabled` — a `<div>`, not an `<input>`) and forwards
            // everything else, `data-complete` included, straight off this
            // node. Without it the shared write has nowhere to POST to.
            dataSet={{ complete: String(task.id) }}
            style={[styles.checkbox, task.done ? styles.checkboxChecked : priorityTick(tokens, task.priority)]}
            testID={part('checkbox')}
          >
            {task.done && <Text style={styles.checkboxTick}>{icon(GLYPH.checkTick)}</Text>}
            {showOpenSubtasks && <Text style={styles.checkboxGlyph}>{icon(SUBTASK_TICK_GLYPH)}</Text>}
          </Pressable>
        ) : (
          // C9 — unconditional, `display: 'none'` when not done, matching
          // every other `data-fact` node on this card; see this file's own
          // top docblock on why an always-mounted node is the correct port
          // of Blade's own "rendered on every card" rule, and why it carries
          // no label. `!hasCheck` (canEdit false, or an approval) is the
          // sibling of the checkbox branch, never rendered alongside it.
          <Text style={[styles.doneIcon, !task.done && styles.hidden]} aria-hidden testID={part('done-icon')}>
            {icon(GLYPH.done)}
          </Text>
        )}

        {task.kindLabel !== null && (
          <Text
            style={[styles.kindIcon, task.kind === 'milestone' ? styles.kindMilestone : styles.kindApproval]}
            accessibilityLabel={task.kindLabel}
            title={task.kindLabel}
            testID={part('kind')}
          >
            {icon(task.kind === 'milestone' ? GLYPH.milestone : GLYPH.approval)}
          </Text>
        )}

        {/* ⚠️ `role="presentation"`, NOT THE DEFAULT `'button'` — THE CARD IS
            ITS OWN DRAG HANDLE AND A `<button>` OVER IT IS NOT DRAGGABLE.
            `Pressable`'s default role renders a real `<button>`
            (`packages/ui/primitives.tsx`'s own docblock: "the role picks the
            element"), and `web/drag/engine.ts:904-930` refuses a press that
            lands on an `INTERACTIVE` element (`helpers.ts:682` — `button` is
            in that list) INSIDE the drag item. This surface and `body` below
            cover most of the card, so with button semantics a reader could
            only drag a card by its 14px padding: measured on the real board,
            58% of the card's pixels were refused. `card.blade.php:91-193` is
            the parity this restores — the only focusable things on a card
            were the checkbox, the source `<a>` and the ⋯, and the ⋯ menu's
            own `open` item (`web/menu/row.ts:1271`) is the keyboard way in,
            which is why `tabIndex={-1}` here costs no reach. `Flash.tsx`/
            `TodayRow.tsx` are the same pair, for the same reason. */}
        <Pressable
          role="presentation"
          tabIndex={-1}
          style={styles.titlePress}
          onPress={() => props.onOpen(task.id)}
          testID={part('open')}
        >
          <Text style={[styles.title, task.done && styles.titleDone]} dataSet={{ taskTitle: '' }}>
            {task.title}
          </Text>
        </Pressable>

        {task.boardCount > 1 && (
          <Text
            style={styles.shared}
            accessibilityLabel={task.sharedTooltip ?? undefined}
            dataSet={{ tip: task.sharedTooltip ?? '' }}
            testID={part('shared')}
          >
            {icon(GLYPH.shared)}
          </Text>
        )}

        {task.sourceLink != null && task.sourceLink !== '' && props.renderSourceLink !== undefined && props.renderSourceLink(task.sourceLink)}

        <Pressable
          role="button"
          accessibilityLabel={vocabulary.rowMenu}
          title={vocabulary.rowMenu}
          aria-haspopup="true"
          dataSet={{ rowMenu: '', rowMenuFor: String(task.id) }}
          onPress={() => props.onRowMenu(task.id)}
          style={(state) => [styles.rowMenu, (hovered || state.hovered) && styles.rowMenuOn, state.hovered && styles.rowMenuHover]}
          testID={part('menu')}
        >
          <Text style={styles.rowMenuGlyph}>{icon(GLYPH.rowMenu)}</Text>
        </Pressable>
      </View>

      {/* ⚠️ `role="presentation"` + `tabIndex={-1}` — see the title's own
          comment above: the card's lower half is the card, not a control on
          it, and a `<button>` here is a button the drag engine will not let
          go of. */}
      <Pressable role="presentation" tabIndex={-1} onPress={() => props.onOpen(task.id)} testID={part('body')}>
        <View style={[styles.labelsRow, task.approval === null && styles.hidden]} dataSet={{ fact: 'approval' }} testID={part('approval')}>
          {task.approval !== null && (
            <Text
              style={[
                styles.approvalChip,
                task.approval.status === 'approved'
                  ? { color: tokens.forest, borderColor: tokens.forest }
                  : task.approval.status === 'changes_requested'
                    ? { color: tokens.gold, borderColor: tokens.gold }
                    : { color: tokens.brick, borderColor: tokens.brick },
              ]}
            >
              {task.approval.label}
            </Text>
          )}
        </View>

        <View style={[styles.labelsRow, task.labels.length === 0 && styles.hidden]} dataSet={{ fact: 'labels' }} testID={part('labels')}>
          {task.labels.map((label) => (
            <LabelChip key={label.id} label={label} />
          ))}
        </View>

        <View
          style={[styles.fieldsRow, task.fields.length === 0 && styles.hidden]}
          dataSet={{ fact: 'fields', cardFields: '', ...(task.fieldsOwned ? { fieldsOwned: '1' } : {}) }}
          testID={part('fields')}
        >
          {task.fields.map((field) => (
            <Text
              key={field.key}
              dataSet={{ factField: field.key }}
              style={[
                styles.choiceChip,
                // N4 — the background is a NEUTRAL surface, never the field's
                // own colour: text-on-itself was unreadable. See this file's
                // own top docblock; `MineListRow.tsx:2532-2534` is the port
                // this matches.
                field.color != null
                  ? { color: field.color, backgroundColor: tokens['surface-2'], borderColor: field.color }
                  : { color: tokens['ink-soft'], backgroundColor: tokens.line, borderColor: tokens.line },
              ]}
              // N17 — the field's NAME, not its answer. `field.text` (the
              // answer) is what the chip DISPLAYS, two lines down.
              title={field.name}
            >
              {field.text}
            </Text>
          ))}
        </View>

        {task.context !== null && (
          <View style={styles.contextRow} testID={part('context')}>
            <Text style={styles.contextGlyph}>{icon(GLYPH.context)}</Text>
            <Text style={styles.contextText} numberOfLines={1}>
              {task.context}
            </Text>
          </View>
        )}

        <View style={styles.metaRow} testID={part('meta')}>
          <View style={[styles.chip, styles.chipUrgent, task.priority !== 'urgent' && styles.hidden]} dataSet={{ fact: 'priority' }} testID={part('priority')}>
            <Text style={[styles.chipText, styles.chipUrgentText]}>{icon(GLYPH.urgent)}</Text>
            <Text style={[styles.chipText, styles.chipUrgentText]}>{vocabulary.priorityUrgent}</Text>
          </View>

          <View style={[styles.chip, !task.repeats && styles.hidden]} dataSet={{ fact: 'repeat' }} testID={part('repeat')}>
            <Text style={styles.chipText} title={vocabulary.repeats} accessibilityLabel={vocabulary.repeats}>
              {icon(GLYPH.repeat)}
            </Text>
          </View>

          {/* ⚠️ `title` IS ON BOTH THE ICON `Text` AND THE LABEL `Text`, NOT
              THE CHIP `View` — `ViewProps` carries no `title` route at all
              (only `Text`/`Pressable` do), and swapping the chip's outer
              `View` for a `Text` to gain one would break icon/label
              side-by-side layout on native (`Text` lays out nested `Text`
              children as inline runs, not flex items). Blade's own `title`
              sits on the OUTER `<span>`, so hovering EITHER half shows it
              (N17); duplicating the same string onto both `Text` siblings is
              the nearest portable equivalent — see this file's own top
              docblock. */}
          <View
            style={[styles.chip, styles.chipBlocked, task.blockedCount === 0 && styles.hidden]}
            dataSet={{ fact: 'blocked', blockedChip: '' }}
            testID={part('blocked')}
          >
            <Text style={[styles.chipText, styles.chipBlockedText]} title={task.blockedTooltip}>
              {icon(GLYPH.blocked)}
            </Text>
            <Text style={[styles.chipText, styles.chipBlockedText]} title={task.blockedTooltip} dataSet={{ blockedCount: '' }}>
              {String(task.blockedCount)}
            </Text>
          </View>

          <View style={[styles.chip, task.subtasksCount === 0 && styles.hidden]} dataSet={{ fact: 'subtasks' }} testID={part('subtasks')}>
            <Text style={styles.chipText} title={vocabulary.subtasks}>
              {icon(GLYPH.subtasks)}
            </Text>
            <Text style={styles.chipText} title={vocabulary.subtasks}>
              {task.completedSubtasksCount}/{task.subtasksCount}
            </Text>
          </View>

          <View
            style={[styles.chip, task.due === null && styles.hidden, task.due?.overdue === true && styles.chipOverdue]}
            dataSet={{ fact: 'due' }}
            testID={part('due')}
          >
            <Text style={[styles.chipText, task.due?.overdue === true ? styles.chipOverdueText : styles.chipDueSoonText]} title={task.due?.title}>
              {icon(task.due?.overdue === true ? GLYPH.dueOverdue : GLYPH.dueSoon)}
            </Text>
            <Text style={[styles.chipText, task.due?.overdue === true ? styles.chipOverdueText : styles.chipDueSoonText]} title={task.due?.title}>
              {task.due?.text}
            </Text>
          </View>

          {/* ⚠️ THE ICON HALF STAYS SILENT HERE, DISCLOSED RATHER THAN
              SILENTLY LEFT — `Avatar.tsx` has no `title` prop of any kind,
              and is outside this batch's file list; see this file's own top
              docblock. */}
          <View
            style={[styles.chip, task.assignee !== null && styles.chipWithAvatar, task.assignee === null && styles.hidden]}
            dataSet={{ fact: 'assignee' }}
            testID={part('assignee')}
          >
            {task.assignee !== null && <Avatar {...task.assignee.avatar} size={20} />}
            <Text style={styles.chipText} title={task.assignee?.name}>
              {task.assignee?.name}
            </Text>
          </View>
        </View>
      </Pressable>
    </View>
  );
}
