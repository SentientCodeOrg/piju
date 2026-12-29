/**
 * One kanban column — the Tier A twin of `board.blade.php:371-628`'s
 * `<div class="tasks-column">` loop body. Draws a real section, the
 * unsectioned bucket, AND a `?group=`-derived field/assignee/deadline bucket
 * — Blade's own `$boardColumns` array builds all three from ONE shape
 * (`board.blade.php:130-134`: `['id' => string|null, 'name', 'description',
 * 'color', 'hideKey', 'isDone', 'wipLimit', 'tasks']`) for exactly this
 * reason, and this file follows suit rather than drawing two components that
 * would drift. `id === null` is the ONE fact that turns off the dropzone,
 * the grip, the rename field, the `+`, and the foot — see `isSectionColumn`
 * below. The board's OTHER two column shapes — `.tasks-column--assigned`
 * (no tools, no grip, a plain count) and `.tasks-column--new` (the "+ Add
 * section" stub) — are NOT this file's job: `board.blade.php:642-687` draws
 * both directly inside the board, not through this partial, and
 * `MineBoardView.tsx` does the same.
 *
 * ⚠️ THE `⋯` TRIGGER IS UNCONDITIONAL, AND BLADE CARRIES THE SCAR OF GETTING
 * THIS WRONG ONCE. `board.blade.php:513-523`'s own words: "there used to be
 * one [condition]: `$columnMoves || $canEdit` … it was wrong, because the
 * item BELOW is always in it. Hiding a column asks for no right at all, so
 * the gate took the whole ⋯ away from exactly the two readers who most want
 * it: somebody with view-only access, and anybody at all on a board grouped
 * by assignee, deadline or field." This file draws the trigger and the Hide
 * row inside `MineColumnMenu` regardless of `canEdit`/`mayMoveColumns`/
 * `isSectionColumn` — the Move group is the only part of the menu any of
 * those three gate.
 *
 * ⚠️ THE TRIGGER'S OWN ID IS THE LOOP'S POSITION, NEVER A SLUG OF THE KEY —
 * `board.blade.php:479-487`'s own account of a shipped bug: "`Str::slug()`
 * is not injective… Two field choices spelled 'In Review' and 'in-review'
 * slugged the same… pressing ⋯ on the second column opened — and acted on —
 * the first one's menu." `props.index` (the caller's own loop position) is
 * what `testID`/the trigger's own identity are built from here — never
 * `column.hideKey` or `column.id`, both of which a `?group=` bucket can
 * share with another one after slugging.
 *
 * ⚠️ THE SECTION NOTE IS READ-ONLY HERE, ALWAYS — `section-note.blade.php:
 * 94-103`'s own board variant: a bare glyph with a tooltip, `role="img"`,
 * and NO button. "A button would promise an editor this view does not
 * have." This file never draws one, whatever `canEdit` says — the ONE place
 * a description may be written is the space settings screen, outside this
 * page entirely.
 *
 * ⚠️ PUT AWAY IS A STYLE, NEVER AN OMISSION — `app.css:1183`'s
 * `.tasks-column.is-put-away { display: none; }`. The column this reader has
 * hidden STAYS in the tree (`putAway && styles.putAway`, `display: 'none'`
 * on the outer node only), which is what lets the Board-details panel name
 * it and what makes bringing it back free — no re-fetch, just a boolean
 * flipping back off.
 *
 * ⚠️ THE WIP BADGE'S HOVER-REVEAL IS `opacity`, NOT `visibility` —
 * `app.css:403-418` uses `visibility: hidden` / `:hover { visibility:
 * visible }`, and `visibility` is on `packages/ui/style.ts`'s own `REFUSED`
 * list ("render it or do not"). The grip and the `+`/`⋯` cluster ALREADY use
 * `opacity` for the identical reveal-on-hover behaviour
 * (`app.css:246-257`,`:1157-1174`), so the badge is folded into the same
 * `revealed` boolean this file already tracks rather than growing a second
 * mechanism. `opacity: 0` reserves the same layout space `visibility:
 * hidden` does, so nothing shifts either way.
 *
 * ⚠️ THE COLUMN NAME'S TINT IS A REAL `color-mix()` DONE IN JAVASCRIPT, NOT
 * FLATTENED AWAY. `app.css:320-330`'s `.tasks-column-name.is-tinted` mixes
 * the section's own hex 16% into `--surface` for the pill and 55% into
 * `--ink` for the letters — a CSS function `packages/ui/style.ts` has no
 * route to (`LabelChip.tsx`/`MineCard.tsx` both flatten the identical gap to
 * the raw hex). Both tokens are real hex strings already, so `mixHex()`
 * below does the same blend in plain arithmetic rather than dropping the
 * tint to a flat colour on a heading every column wears.
 *
 * ⚠️ RENAME IS TWO FIRE-AND-FORGET CALLBACKS, NOT ONE PROMISE — a DELIBERATE
 * DEPARTURE from `MineSectionHead.tsx`'s own `onRenameCommit: (name) =>
 * Promise<{ok}>`, per the stage 3 contract's own §3.2: "A raises
 * `onRenameCommit(name)` / `onRenameCancel()`." This file therefore does not
 * await a result or revert on a SERVER refusal itself — it reverts locally
 * only for the LOCAL refusal (`board-rename.js:38-47`'s own rule, "an empty
 * name is a slip and is refused, sentinel `null`, no request sent").
 *
 * ⚠️ `committed` IS THE ONE SOURCE OF TRUTH FOR "THE NAME AS SAVED" — R1 and
 * R3, stage 3's SECOND fix round, fixed together on purpose (both below).
 * The first round's own version of this file trusted `column.name` (the
 * PROP) to mean that, matching `board-rename.js:151`'s own comment on
 * `input.defaultValue`: "what an Escape puts back and what the next save
 * compares against". Vanilla's `defaultValue` earns that description
 * because its OWN save path sets it: `.then(() => { input.defaultValue =
 * name; })`. `BoardHost.tsx`'s own `onRenameCommit` does not — this round
 * found `useMineSections.renameSection()` "only posts and reports `{ok}`",
 * and propagating the new name back down is documented THERE as "the
 * caller's job", which `BoardHost` never actually does. So `column.name`
 * can sit on the PAGE-LOAD name indefinitely while a reader renames a
 * column twice: measured, a rename to "Doing Q" then back to "Doing" (the
 * ORIGINAL page-load name) posted nothing at all, because `BoardHost`'s own
 * (now-removed) sentinel check compared the new name against that same
 * stale prop and saw no change. `committed` — state, not a prop — never had
 * that problem: it is set once, synchronously, on every successful LOCAL
 * commit below, and kept in step with the PROP too (the very next
 * paragraph), so a genuine caller-driven change still reaches it.
 * `defaultValue`/Escape/the empty-box revert all read `committed` now,
 * never `column.name` directly — see each below.
 *
 * ⚠️ `committed` IS RESYNCED TO THE PROP DURING RENDER, NOT IN A
 * `useEffect` — so that a remount the SAME RENDER triggers (the `key` below
 * still reacts to `column.name`, for a genuine external change) reads a
 * `committed` this render has ALREADY corrected, never one commit late. An
 * effect only runs after the DOM commits, which would be too late to
 * influence THIS render's own `defaultValue` — invisible whenever the
 * incoming `column.name` is what this file already believed it had saved
 * (the ordinary case, once some UNRELATED redraw eventually confirms an
 * earlier optimistic commit), and a genuinely wrong repaint, for one
 * render, whenever it is not (two edits to the same column racing).
 * `lastPropName` is the "did the PROP itself move since last render" marker
 * this comparison needs — a SEPARATE piece of state from `committed`, which
 * a local commit deliberately moves ahead of the prop and which this
 * comparison must never clobber back. Three `useState` setters called
 * inside one guard, during render, is React's own documented shape for
 * "adjusting state when a prop changes" — not a `useRef`, which the docs
 * warn against mutating during a render that Concurrent React could yet
 * discard before committing.
 *
 * ⚠️ THE `<TextInput>` IS KEYED ON `column.name` **PLUS A LOCAL RESET
 * TOKEN**, NOT ON `column.name` ALONE — CORRECTED DURING THE FIRST FIX
 * ROUND'S OWN TESTING, and `defaultValue` no longer reads `column.name`
 * either (see above — it reads `committed`). The field is uncontrolled
 * (`defaultValue`, no `value`): setting `typed` state back on an empty-box
 * revert changes what this file BELIEVES the box holds, but the mounted
 * `<input>` element itself never repaints from state it was never given as
 * a controlled prop — only a REMOUNT (a changed `key`) reseeds it from
 * `defaultValue`. Keying on `column.name` alone was measured leaving the
 * reader's own emptied whitespace sitting in the box after `onRenameCancel`
 * had already fired, because a LOCAL revert never changes the prop at all —
 * there is nothing for that half of the key to react to. `resetToken`
 * (bumped on every local revert, mirroring `MineSectionHead.tsx`'s own
 * `nameResetToken`) is what forces the remount in exactly that case; the
 * `column.name` half of the key still catches the OTHER case — a caller
 * reflecting a genuine external change — with no separate token needed
 * there, because the prop genuinely does change.
 *
 * ⚠️ "ENTER COMMITS, ESCAPE RESTORES" — AND NOW ESCAPE HAS A ROUTE, R2,
 * stage 3's second fix round, REVERSING THIS FILE'S OWN EARLIER "NO
 * PORTABLE HOOK" CLAIM. `MineSectionHead.tsx`'s own docblock found the same
 * gap for the identical control and this file repeated it: `TextInputProps`
 * exposed `onChangeText`/`onSubmitEditing`/`onFocus`/`onBlur` and nothing
 * that observed a single keystroke. It now also exposes `onKeyDown` — this
 * round's own ADDITIVE change to `packages/ui/primitives.tsx`, typed
 * exactly like `Pressable`'s own — so Escape is ported below
 * (`onNameKeyDown`): `board-rename.js:175-178`'s own two lines
 * (`input.value = input.defaultValue; input.blur();`) restated against
 * `committed` in place of `defaultValue`, since this package's own field
 * has no such DOM property to read. This is not merely a type that
 * compiles: `packages/ui/primitives.tsx`'s own `onKeyDown` docblock records
 * that it had to be wired to react-native-web's `onKeyPress`, never its
 * `onKeyDown`, because the installed package silently overwrites a
 * caller's `onKeyDown` prop — read there for what was actually run to
 * confirm it, not repeated here.
 *
 * ⚠️ `MineBoardColumnChrome` IS A LOCAL, STRUCTURAL COPY OF
 * `MineBoardChrome`, NOT AN IMPORT — stage 3's fix round, L8.
 * `TierAStaysPortableTest.php:199` refuses any relative import containing
 * `/web/` from a Tier A file, `import type` included: the test greps source,
 * and being erased before a byte of JavaScript exists does not help. This
 * file used to import the real `MineBoardChrome` from
 * `web/app/mine/props.ts` and the suite was RED over it. `MineBoardDetails.
 * tsx`'s own three chrome-shaped locals (`Choice`/`Everyone`/`HiddenLane`) and
 * `MineColumnHead.tsx`'s own `MineColumn` are the precedent; this declares
 * the eleven keys this file and `MineBoardView.tsx` between them actually
 * read, no more. `MineBoardView.tsx` imports the type from here rather than
 * declaring a second copy, because the SAME object flows through both: it
 * receives `chrome` as a prop and forwards it unchanged to every
 * `MineBoardColumn` it renders.
 *
 * ⚠️ FOUR NEW MARKERS, ALL FROM THE SAME ROUND (stage 3 fix contract §0):
 *   - `data-mine-board-column` on the column root. `resources/js/web/drag/engine.ts`'s own column
 *     selector is `[data-mine-board-column][data-section-id]:not
 *     ([data-section-id=""])` — the prefix is what stops a bare
 *     `[data-section-id]` selector also matching the foot "+ Add task"
 *     button below, which carries `data-section-id` too
 *     (`board.blade.php:624`); Blade's own `.tasks-column` prefix does the
 *     identical job there.
 *   - `data-mine-column-head` (unconditional) and `data-mine-column-
 *     draggable` (only while `columnMoves`) on the head — Blade's
 *     `.tasks-column-head.is-draggable` (`:394`), split into two attributes
 *     because `resources/js/web/drag/engine.ts`'s `mouseHandle` selector needs the SECOND one alone.
 *   - `data-count` / `data-wip-limit` replace `data-mine-column-count` on the
 *     badge — see the badge's own note below.
 *   - `data-tasks-dropzone` / `data-tasks-column-fixed` moved one `View`
 *     deeper — see the cards area's own note below.
 *
 * ⚠️ `raised` (THE PROP) RAISES THE COLUMN; `menuOpen` (LOCAL, UNCHANGED)
 * RAISES THE HEAD — TWO FIXES FOR ONE BUG, NOT ONE (N5, stage 3 review). The
 * `⋯` panel's `zIndex: 30` was confined to `head`'s own stacking context
 * (every RNW `View` is `position: relative; z-index: 0`), so it painted
 * BEHIND `cardsArea` — a later DOM sibling AT THE SAME z-index, inside this
 * column — and BEHIND THE NEXT COLUMN — a later DOM sibling at the same
 * z-index, one level up. Raising `head` alone fixes the first; raising the
 * column root alone fixes the second; neither fixes both, because z-index
 * only ever resolves among siblings sharing ONE stacking context, and `head`
 * vs `cardsArea` is a different context from this column vs the next one.
 * `menuOpen` already lives here and needs no new plumbing; `raised` does,
 * because a column cannot know whether it is the one THIS BOARD currently
 * has open — `MineListView.tsx:257,463,480,501-504` is the precedent
 * followed: "keeps the open-menu identity in the VIEW." `MineBoardView.tsx`
 * owns `openMenuColumnKey` and threads `raised` back to the one column it
 * names, the same shape `MineListView` raises the one open group with.
 *
 * ⚠️ `onToggleDone` IS THE COMPLETION WRITE, THREADED THROUGH UNCHANGED — see
 * `MineCard.tsx`'s own top docblock for why the box stopped being inert
 * (N15). Not gated here on `canEdit`/`kind`: `MineCard` already decides,
 * per task, whether a box is drawn at all — a column-level gate would be a
 * second, redundant copy of `hasCheck`'s own rule.
 */

import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, ScrollView } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { MineCard, type MineCardTask, type MineCardVocabulary } from './MineCard';
import { MineColumnMenu } from './MineColumnMenu';

/**
 * The chrome strings this column (and its parent board) draw — see this
 * file's own top docblock on why this is a LOCAL copy of `MineBoardChrome`
 * (`web/app/mine/props.ts`) rather than an import of it. Narrowed to the
 * eleven keys actually read; `MineBoardView.tsx` reads only `addSection` of
 * these but still declares its own `chrome` prop with the FULL shape, since
 * the one value it holds is forwarded unchanged to every column.
 */
/**
 * The rename field, described by the two members this file actually touches.
 *
 * ⚠️ NOT `HTMLInputElement`. `TierAStaysPortableTest` refuses a DOM type in a
 * Tier A file — the view is meant to run under react-native-web unchanged, and
 * there is no such interface there. Escape needs to put the saved name back and
 * let go of the field; that is `value` and `blur()`, and naming only those two
 * keeps the file portable while staying exactly as type-safe at the call site.
 */
interface MineNameField {
  value: string;
  blur: () => void;
}

export interface MineBoardColumnChrome {
  /** `app.add_section` — `MineBoardView.tsx`'s own "+ Add section" stub; read there, not here. */
  addSection: string;
  /** `app.add_task` — the column FOOT. */
  addTask: string;
  /** `app.js.section_add_task` — the `+` in the column HEAD. A different sentence from `addTask`; Blade draws both. */
  sectionAddTask: string;
  /** `app.js.column_actions` — the `⋯` trigger's tooltip and `aria-label`. */
  columnActions: string;
  /** `app.drag_hint` — the grip's plain `title`. */
  dragHint: string;
  /** `app.section_name` — the rename input's `aria-label`. */
  sectionName: string;
  /** `app.done_section` — the `fa-circle-check` flag's tooltip. */
  doneSection: string;
  /** `app.move_column` — the menu group's caption. */
  moveColumn: string;
  /** `app.move_column_left`. */
  moveLeft: string;
  /** `app.move_column_right`. */
  moveRight: string;
  /** `app.js.hide_lane`. */
  hideLane: string;
  /** `app.js.hide_lane_last` — the `title` on the DISABLED hide button. */
  hideLaneLast: string;
}

/** A focusable handle — never the DOM type itself, matching `MineSectionHead.tsx`'s own `FocusHandle`. */
type FocusHandle = { focus: () => void };

/**
 * `$boardColumns[]`'s own one shape (`board.blade.php:130-134`) — a real
 * section, the unsectioned bucket, or a derived bucket, told apart by `id`
 * alone. `id === null` is a derived bucket; `id === ''` is the unsectioned
 * one; anything else is a real section id as a string. Never conflate `null`
 * and `''` — see `board.blade.php:359-362`'s own three-value warning.
 */
export interface MineBoardColumnShape {
  id: string | null;
  name: string;
  /** A real section only. Absent/null on the unsectioned bucket and on every derived bucket. */
  description?: string | null;
  /** A section's own colour, or a derived bucket's field-choice colour — validated `#rrggbb`, never re-checked here. */
  color?: string | null;
  /** What putting this column away is remembered by — NEVER `id`. `''` for the unsectioned bucket, a real value everywhere else. */
  hideKey: string;
  isDone: boolean;
  /** Absent/null on the unsectioned bucket (no row to hold one) and on every derived bucket (not a place a limit means anything). */
  wipLimit?: number | null;
}

export interface MineBoardColumnProps {
  column: MineBoardColumnShape;
  tasks: MineCardTask[];
  /** The loop's own position — used for the `⋯` trigger's id. See this file's own top docblock; never derive this from `column.id`/`hideKey`. */
  index: number;
  /** `$lanePutAway` — the column stays mounted and takes a `display: none` style; see this file's own top docblock. */
  putAway: boolean;
  /** `$canEdit` — the page-wide fallback for a board-level affordance no row can answer. */
  canEdit: boolean;
  /** `$mayMoveColumns` — computed by the caller, which alone knows whether the board is narrowed by a filter. */
  mayMoveColumns: boolean;
  /** `MineBoardViewProps.columnTools` — false draws no rename field and no ⋯ menu. */
  columnTools?: boolean;
  /** `MineBoardViewColumn.canAdd` — false draws no add controls. */
  canAdd?: boolean;
  /** No route to `@media (hover: none), (pointer: coarse)` in Tier A — threaded down like every sibling in this page's own convention. */
  pointerIsCoarse?: boolean;
  /** `MineScreen::boardChrome()` — every string this column draws besides the WIP tooltip and the description label below. See this file's own top docblock on why the TYPE is a local copy, not an import. */
  chrome: MineBoardColumnChrome;
  /**
   * This column's own `⋯` menu is the one `MineBoardView` currently has
   * open — raise the column ROOT above its sibling columns. `false`/absent
   * for every column but the open one. See this file's own top docblock on
   * why this is a SEPARATE fix from `menuOpen` (local, raises `head` above
   * this column's OWN cards) rather than the same one twice.
   */
  raised?: boolean;
  /** `app.js.section_description` — the note glyph's accessible-label PREFIX; not part of `chrome` (see `MineSectionHead.tsx`'s identical standalone prop for the same key). Read only when `column.description` is set. */
  descriptionLabel: string;
  /**
   * `wip_within`/`wip_over`, ALREADY FORMATTED with `:count`/`:limit` —
   * `null` when `column.wipLimit` is null. **Not part of `chrome`** — the
   * contract's own §2.3: "the count changes as cards move… React formats
   * them with `tChoice`/`t` from the `js` group at draw time."
   */
  wipTooltip: string | null;
  cardVocabulary: MineCardVocabulary;
  icon: (glyph: string) => React.ReactNode;

  /** Presses the column's OWN composer — the same one the head `+` and the foot button both reach; see `board.blade.php:492-503`'s own "one composer per column" rule. Rendered only when `canEdit && isSectionColumn`; not required for a fixture that never presses it. */
  onAddTask?: () => void;
  composer?: React.ReactNode;
  composerBeforeId?: number | null;

  /** `board-rename.js:38-47`'s local refusal — an empty box. See this file's own top docblock. */
  onRenameCancel?: () => void;
  /** A meaningful, changed name was committed. See this file's own top docblock. */
  onRenameCommit?: (name: string) => void;

  /** Rendered only inside the Move group, which only exists when `mayMoveColumns && isSectionColumn && id !== ''`. */
  onMoveLeft?: () => void;
  onMoveRight?: () => void;
  canMoveLeft?: boolean;
  canMoveRight?: boolean;

  /** Re-derived by the caller on every render — see `MineColumnMenu.tsx`'s own docblock on why this file trusts the prop rather than caching it. */
  hideDisabled: boolean;
  onHide: () => void;
  /** The `⋯` panel opened or closed — `MineSectionHead.tsx`'s own `onMenuOpenChange` precedent: every `View` on this board is `position: relative; z-index: 0`, so an open panel needs its column raised above the next one. */
  onMenuOpenChange?: (open: boolean) => void;

  onOpenTask: (id: number) => void;
  onRowMenu: (id: number) => void;
  /** The completion checkbox was pressed — required, not optional; see this file's own top docblock and `MineCard.tsx`'s (N15). */
  onToggleDone: (id: number) => void;
  renderSourceLink?: (url: string) => React.ReactNode;

  testID?: string;
}

const GLYPH = {
  grip: 'fas fa-grip-vertical',
  done: 'fas fa-circle-check',
  info: 'fas fa-circle-info',
  plus: 'fas fa-plus',
  ellipsis: 'fas fa-ellipsis',
};

function noop(): void {
  // The fallback for an optional callback a fixture or an unwired caller has
  // not supplied — matches `MineSectionHead.tsx`'s own `noop()`.
}

/**
 * `color-mix(in srgb, hex ratio%, base)`, done in plain arithmetic — see
 * this file's own top docblock on why this is a real blend rather than a
 * flattened approximation. Not a general-purpose colour library: both inputs
 * are already-validated `#rrggbb` strings, and nothing here handles alpha,
 * `hsl()`, or a three-digit short hex.
 */
function mixHex(hex: string, base: string, ratio: number): string {
  const a = Number.parseInt(hex.replace('#', ''), 16);
  const b = Number.parseInt(base.replace('#', ''), 16);
  const channel = (shift: number): number => {
    const av = (a >> shift) & 255;
    const bv = (b >> shift) & 255;

    return Math.round(av * ratio + bv * (1 - ratio));
  };
  const hex2 = (value: number): string => value.toString(16).padStart(2, '0');

  return `#${hex2(channel(16))}${hex2(channel(8))}${hex2(channel(0))}`;
}

export function MineBoardColumn(props: MineBoardColumnProps): React.ReactElement {
  const tokens = useTokens();
  const { column } = props;
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  // `$isSectionColumn = $column['id'] !== null` — `board.blade.php:363`.
  const isSectionColumn = column.id !== null;
  // `$columnMoves` / `$columnRenames` — `board.blade.php:381,391`.
  const columnMoves = props.mayMoveColumns && isSectionColumn && column.id !== '';
  const columnRenames = props.canEdit && isSectionColumn && column.id !== '' && props.columnTools !== false;
  const showAddControls = props.canEdit && isSectionColumn && props.canAdd !== false;
  const wipOver = column.wipLimit != null && props.tasks.length > column.wipLimit;
  const triggerId = `tasks-lane-btn-${props.index}`;

  // ---- hover / focus reveal, shared by the grip, the tools cluster and the count ----
  const [headHovered, setHeadHovered] = useState(false);
  // `.tasks-add-task:hover` (app.css:798-802) — its own `color`/`background`
  // swap; this file's own `addTask` never carried the base rule's dashed
  // border to begin with (a pre-existing gap this pass leaves alone, out of
  // scope for a hover-only restore), so only the two properties that DO
  // apply at rest are restated.
  const [footAddHovered, setFootAddHovered] = useState(false);
  const [toolsFocused, setToolsFocused] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const revealed = headHovered || toolsFocused || menuOpen || props.pointerIsCoarse === true;

  function setMenu(open: boolean): void {
    setMenuOpen(open);
    props.onMenuOpenChange?.(open);
  }

  const menuButtonRef = useRef<FocusHandle | null>(null);

  function closeMenu(): void {
    setMenu(false);
    menuButtonRef.current?.focus();
  }

  // ---- rename: uncontrolled, keyed on the prop AND a local reset token — see this file's own top docblock ----
  const [typed, setTyped] = useState(column.name);
  const [resetToken, setResetToken] = useState(0);
  // R1+R3 — the one source of truth for "the name as saved"; see this
  // file's own top docblock on why this is state, resynced during render,
  // rather than a ref updated in a `useEffect` (the first fix round's own
  // shape).
  const [committed, setCommitted] = useState(column.name);
  const [lastPropName, setLastPropName] = useState(column.name);
  // R2 — set the instant Escape fires, read and cleared at the very top of
  // `commitRename`; see `onNameKeyDown`'s own docblock on why this ONE
  // piece of bookkeeping stays a ref while the others above do not.
  const canceledByEscapeRef = useRef(false);

  if (lastPropName !== column.name) {
    setLastPropName(column.name);
    setCommitted(column.name);
    setTyped(column.name);
  }

  function commitRename(): void {
    if (canceledByEscapeRef.current) {
      // R2 — Escape already restored the box and decided this edit is
      // abandoned; the blur it also triggers (`onNameKeyDown` calls
      // `input.blur()` itself) must not re-litigate that decision against
      // whatever `typed` happens to hold.
      canceledByEscapeRef.current = false;

      return;
    }

    const trimmed = typed.trim();

    if (trimmed === '') {
      // A LOCAL revert — restores to the last SAVED name, `committed`,
      // NEVER `column.name` (R3: the two are not the same thing once a
      // caller stops reflecting a rename back into the prop — see this
      // file's own top docblock). `column.name` does not change either
      // way, so the `key` below needs its OWN token bumped to force the
      // remount that actually repaints the uncontrolled field; `setTyped`
      // alone updates only what this file believes the box holds, never
      // the mounted DOM node.
      setTyped(committed);
      setResetToken((count) => count + 1);
      props.onRenameCancel?.();

      return;
    }

    if (trimmed === committed) return;

    setCommitted(trimmed);
    props.onRenameCommit?.(trimmed);
  }

  /**
   * R2, stage 3's second fix round — `board-rename.js:175-178`'s own
   * Escape, ported: `if (event.key === 'Escape') { input.value =
   * input.defaultValue; input.blur(); }`. `event.currentTarget` is the real
   * `<input>` node — this package's own `onKeyDown`, new this round, is
   * never a zero-argument wrapper, unlike `onFocus`/`onBlur` above — so the
   * box repaints the SAME way vanilla's does: synchronously, in place, no
   * remount needed (unlike the empty-box revert above, which runs from a
   * ZERO-ARGUMENT `onBlur`/`onSubmitEditing` with no DOM node of its own to
   * reach for).
   *
   * ⚠️ `canceledByEscapeRef`, NOT A COMPARISON AGAINST STATE, IS WHAT STOPS
   * THE BLUR THIS ALSO TRIGGERS FROM SAVING THE ABANDONED EDIT. `.blur()`
   * fires a REAL blur event, synchronously, nested inside this keydown
   * handler — before React has re-rendered with the `setTyped`/`setCommitted`
   * calls a few lines up, since a state update inside an event handler is
   * batched to the END of the handler, not applied mid-handler. `commitRename`,
   * invoked from that nested blur, is still the CURRENT render's closure at
   * that point, so a check against `typed` there would read whatever the
   * reader had typed BEFORE Escape, not what this function is busy
   * reverting it to — silently re-saving the abandoned edit, which is
   * exactly R2's own bug. A ref has no such delay: it is true the instant
   * this function returns, `commitRename` checks it FIRST (above) and
   * clears it, and `typed`/`committed` are still corrected below for
   * whatever the NEXT, unrelated blur needs to compare against.
   */
  // ⚠️ THE HANDLE IS DESCRIBED BY THE MEMBERS IT USES, NOT BY A DOM TYPE —
  // `TierAStaysPortableTest::test_no_tier_a_file_reaches_for_the_dom` refuses
  // `HTMLElement`/`HTMLInputElement` in a Tier A file, and it is right to: this
  // view is meant to run under react-native-web unchanged, where neither type
  // exists. All this handler needs of its target is a writable `value` and a
  // `blur()`, which is exactly what the structural type below names. The test
  // greps SOURCE, so the same rule catches a type in a comment too.
  // ⚠️ `currentTarget: unknown`, NARROWED AT THE READ — and the shape of this
  // signature is forced, not chosen. `TextInputProps.onKeyDown` is declared in
  // `packages/ui` with react's own DOM event type, and a callback's parameter
  // is checked CONTRAVARIANTLY, so this handler's parameter has to be a
  // SUPERtype of it. `{ key: string; currentTarget: MineNameField }` is not one
  // — `HTMLElement` carries no `value` — while `unknown` is, and the assertion
  // below is where the two members this file actually uses get named.
  function onNameKeyDown(event: { key: string; currentTarget: unknown }): void {
    if (event.key !== 'Escape') return;

    canceledByEscapeRef.current = true;

    const input = event.currentTarget as MineNameField;

    input.value = committed;
    setTyped(committed);
    input.blur();
  }

  const tint = column.color ?? null;
  const tintBackground = tint === null ? undefined : mixHex(tint, tokens.surface, 0.16);
  const tintColor = tint === null ? undefined : mixHex(tint, tokens.ink, 0.55);

  const styles = StyleSheet.create({
    // `.tasks-column` (app.css:207-216).
    column: {
      width: 300,
      flexShrink: 0,
      flexGrow: 0,
      flexDirection: 'column',
      backgroundColor: tokens['surface-2'],
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 14,
    },
    columnDone: {
      backgroundColor: tokens['forest-tint'],
    },
    putAway: {
      display: 'none',
    },
    // N5 — raises this column above its sibling columns while `raised` (the
    // caller's own "is this column's menu the open one" answer) is true. See
    // this file's own top docblock: a SEPARATE fix from `headRaised` below,
    // not the same one applied twice.
    raised: {
      zIndex: 9999,
    },
    // `.tasks-column-head` (app.css:220-227).
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 7.2,
      paddingTop: 12.8,
      paddingRight: 14.4,
      paddingBottom: 8.8,
      paddingLeft: 14.4,
    },
    // N5 — raises the head above `cardsArea` (a later DOM sibling at the
    // SAME implicit z-index) while this column's own menu is open. Only has
    // to clear `cardsArea`'s `0`, so it does not need `raised`'s `9999`.
    headRaised: {
      zIndex: 1,
    },
    // `.tasks-column-grip` (app.css:240-257).
    grip: {
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    gripHidden: {
      opacity: 0,
    },
    // `@media (hover: none), (pointer: coarse)` (app.css:284-295).
    gripCoarse: {
      minWidth: 32,
      minHeight: 32,
    },
    gripGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 16.13,
      color: tokens.faint,
    },
    // `.tasks-column-name` (app.css:297-307).
    name: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.68,
      lineHeight: 17.52,
      fontWeight: 800,
      letterSpacing: 1.05,
      textTransform: 'uppercase',
      color: tokens.muted,
      flexShrink: 1,
      minWidth: 0,
    },
    // `.tasks-column-name.is-tinted` (app.css:320-330).
    nameTinted: {
      paddingVertical: 1.92,
      paddingHorizontal: 6.4,
      borderRadius: 4.8,
    },
    // `input.tasks-column-name` (app.css:358-380).
    nameInput: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.68,
      lineHeight: 17.52,
      fontWeight: 800,
      letterSpacing: 1.05,
      textTransform: 'uppercase',
      color: tokens.muted,
      paddingVertical: 1.6,
      paddingHorizontal: 4.8,
      flexGrow: 0,
      flexShrink: 1,
      minWidth: 48,
      maxWidth: 220,
      borderWidth: 0,
      borderBottomWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
    },
    doneFlag: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 16.13,
      color: tokens.forest,
    },
    // `.tasks-section-note-info` (app.css:1199-1211).
    infoGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 16.13,
      color: tokens.faint,
    },
    // `.tasks-column-count` (app.css:403-416) / `.is-over-wip` (app.css:
    // 21034-21038) — C8: over-WIP is `font-weight: 700`, LIGHTER than the
    // base 800, never heavier; `min-width`/`text-align` were both missing
    // from the port entirely.
    count: {
      marginLeft: 'auto',
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 15.23,
      fontWeight: wipOver ? 700 : 800,
      minWidth: 21.6,
      textAlign: 'center',
      color: wipOver ? tokens.gold : tokens.muted,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 999,
      paddingVertical: 0.8,
      paddingHorizontal: 5.6,
    },
    countHidden: {
      opacity: 0,
    },
    wipLimit: {
      opacity: wipOver ? 0.85 : 0.6,
      fontWeight: '500',
    },
    // `.tasks-column-tools` (app.css:1129-1135).
    tools: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 1.6,
    },
    // `.tasks-column-tool` (app.css:1140-1156,1166-1174).
    tool: {
      width: 19.2,
      height: 19.2,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 4,
    },
    toolHidden: {
      opacity: 0,
    },
    toolCoarse: {
      minWidth: 27.2,
      minHeight: 27.2,
    },
    toolHovered: {
      backgroundColor: tokens['accent-tint'],
    },
    toolGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 16.13,
      color: tokens.faint,
    },
    menuAnchor: {
      position: 'relative',
    },
    menuPanel: {
      position: 'absolute',
      top: '100%',
      right: 0,
      marginTop: 4,
      zIndex: 30,
    },
    // `.tasks-dropzone` (app.css:420-428) / `.tasks-column-fixed` (app.css:4341-4353).
    cardsArea: {
      flexGrow: 1,
      flexShrink: 1,
      paddingHorizontal: 9.6,
      paddingBottom: 4,
    },
    /** The ScrollView's own content container — see the note at its call site. */
    cardsGrow: {
      flexGrow: 1,
    },
    // `.tasks-dropzone` (app.css:420-428) — and BOTH halves of that rule
    // matter, which is what a first port missed.
    //
    // ⚠️ THIS NODE IS THE DROP TARGET, SO IT HAS TO FILL THE COLUMN. Blade's
    // `.tasks-dropzone` is ONE element doing two jobs: `flex: 1 1 auto;
    // overflow-y: auto` makes it the column's scroller, and being the cards'
    // own parent makes it what `resources/js/web/drag/engine.ts` drops into. react-native-web cannot
    // put both on one node — a `ScrollView` renders an outer View plus a
    // separate content container — so the scrolling half is `cardsArea` above
    // and the marker had to move down here, onto the node that DIRECTLY parents
    // the cards, because `resources/js/web/drag/engine.ts` calls `zone.insertBefore(item, before)`.
    //
    // ⚠️ AND THAT MOVE IS WHAT BROKE DROPPING INTO AN EMPTY COLUMN. Measured in
    // a real browser with a real drag: without `flexGrow` this node hugs its
    // children, so a column holding no cards offered a drop target FOUR PIXELS
    // TALL at the very top of the column. Everything below it hit the
    // ScrollView, which is not a zone — `document.elementFromPoint()` at the
    // obvious drop point had no `[data-tasks-dropzone]` ancestor at all, so
    // `resources/js/web/drag/engine.ts` marked no zone, `settle()` never found a target, and the drop
    // fell back to the card's ORIGIN section: the write went out with the
    // source's own `section_id` and the card never moved. Nothing in any suite
    // could see it; the selector matched, the engine armed, and the gesture ran.
    //
    // `minHeight` is `2.5rem` from the same Blade rule, for the same reason:
    // a column with nothing in it is still somewhere you can put a card.
    cardsContent: {
      flexGrow: 1,
      minHeight: 40,
      gap: 8,
      paddingBottom: 4,
    },
    // `.tasks-column-foot` (app.css:430).
    foot: {
      paddingTop: 8,
      paddingRight: 9.6,
      paddingBottom: 9.6,
      paddingLeft: 9.6,
    },
    // `.tasks-add-task` (app.css:750-768).
    addTask: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6.4,
      paddingVertical: 6,
      borderRadius: 8,
    },
    addTaskHover: {
      backgroundColor: tokens['accent-tint'],
    },
    addTaskGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.32,
      lineHeight: 17.25,
      color: tokens.muted,
    },
    addTaskGlyphHover: {
      color: tokens['accent-deep'],
    },
    addTaskLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.32,
      lineHeight: 17.25,
      fontWeight: 700,
      color: tokens.muted,
    },
    addTaskLabelHover: {
      color: tokens['accent-deep'],
    },
  });

  return (
    <View
      style={[styles.column, column.isDone && styles.columnDone, props.putAway && styles.putAway, props.raised === true && styles.raised]}
      dataSet={{
        mineBoardColumn: '',
        laneKey: column.hideKey,
        laneName: column.name,
        ...(isSectionColumn ? { sectionId: column.id as string } : {}),
      }}
      testID={props.testID}
    >
      <View
        style={[styles.head, menuOpen && styles.headRaised]}
        dataSet={{ mineColumnHead: '', ...(columnMoves ? { mineColumnDraggable: '' } : {}) }}
        onPointerEnter={() => setHeadHovered(true)}
        onPointerLeave={() => setHeadHovered(false)}
        testID={part('head')}
      >
        {columnMoves ? (
          <View
            style={[styles.grip, !revealed && styles.gripHidden, props.pointerIsCoarse === true && styles.gripCoarse]}
            dataSet={{ mineColumnGrip: '' }}
            aria-hidden
            testID={part('grip')}
          >
            <Text style={styles.gripGlyph} title={props.chrome.dragHint}>
              {props.icon(GLYPH.grip)}
            </Text>
          </View>
        ) : null}

        {columnRenames ? (
          <TextInput
            key={`${column.name}:${resetToken}`}
            defaultValue={committed}
            onChangeText={setTyped}
            onBlur={commitRename}
            onSubmitEditing={commitRename}
            onKeyDown={onNameKeyDown}
            selectTextOnFocus
            sizesToContent
            maxLength={120}
            accessibilityLabel={props.chrome.sectionName}
            dataSet={{ sectionName: '' }}
            style={[styles.nameInput, tint !== null && { backgroundColor: tintBackground, color: tintColor }]}
            testID={part('name-field')}
          />
        ) : (
          <Text
            style={[styles.name, tint !== null && [styles.nameTinted, { backgroundColor: tintBackground, color: tintColor }]]}
            numberOfLines={1}
            testID={part('name')}
          >
            {column.name}
          </Text>
        )}

        {column.isDone && (
          <Text style={styles.doneFlag} title={props.chrome.doneSection} testID={part('done-flag')}>
            {props.icon(GLYPH.done)}
          </Text>
        )}

        {(column.description ?? '').trim() !== '' && (
          <Text
            style={styles.infoGlyph}
            role="img"
            accessibilityLabel={`${props.descriptionLabel}: ${(column.description ?? '').trim()}`}
            dataSet={{ tip: column.description ?? '' }}
            testID={part('description')}
          >
            {props.icon(GLYPH.info)}
          </Text>
        )}

        <View style={styles.tools} testID={part('tools')}>
          {showAddControls && (
            <Pressable
              role="button"
              accessibilityLabel={props.chrome.sectionAddTask}
              title={props.chrome.sectionAddTask}
              onFocus={() => setToolsFocused(true)}
              onBlur={() => setToolsFocused(false)}
              onPress={() => props.onAddTask?.()}
              dataSet={{ laneAdd: '' }}
              style={(state) => [
                styles.tool,
                !revealed && styles.toolHidden,
                props.pointerIsCoarse === true && styles.toolCoarse,
                state.hovered && styles.toolHovered,
              ]}
              testID={part('add-button')}
            >
              <Text style={styles.toolGlyph}>{props.icon(GLYPH.plus)}</Text>
            </Pressable>
          )}

          {/* R5, stage 3's second fix round — `styles.menuAnchor` is the
              node `BoardHost.tsx`'s own `closeOutsideColumnMenus()` looks
              for `[aria-haspopup="true"]` inside of, sibling to the panel
              below. Renamed neither element's own marker for that fix; see
              `MineColumnMenu.tsx`'s own top docblock for the reasoning. */}
          {props.columnTools !== false && (
          <View style={styles.menuAnchor}>
            <Pressable
              ref={(node) => {
                menuButtonRef.current = node;
              }}
              role="button"
              id={triggerId}
              accessibilityLabel={props.chrome.columnActions}
              title={props.chrome.columnActions}
              accessibilityState={{ expanded: menuOpen }}
              aria-haspopup="true"
              onFocus={() => setToolsFocused(true)}
              onBlur={() => setToolsFocused(false)}
              onPress={() => setMenu(!menuOpen)}
              style={(state) => [
                styles.tool,
                !revealed && styles.toolHidden,
                props.pointerIsCoarse === true && styles.toolCoarse,
                (menuOpen || state.hovered) && styles.toolHovered,
              ]}
              testID={part('menu-button')}
            >
              <Text style={styles.toolGlyph}>{props.icon(GLYPH.ellipsis)}</Text>
            </Pressable>

            {menuOpen && (
              <View style={styles.menuPanel} dataSet={{ mineColumnMenu: '' }}>
                <MineColumnMenu
                  columnMoves={columnMoves}
                  canMoveLeft={props.canMoveLeft}
                  canMoveRight={props.canMoveRight}
                  moveColumnLabel={props.chrome.moveColumn}
                  moveLeftLabel={props.chrome.moveLeft}
                  moveRightLabel={props.chrome.moveRight}
                  onMoveLeft={() => {
                    closeMenu();
                    (props.onMoveLeft ?? noop)();
                  }}
                  onMoveRight={() => {
                    closeMenu();
                    (props.onMoveRight ?? noop)();
                  }}
                  hideKey={column.hideKey}
                  hideLabel={props.chrome.hideLane}
                  hideDisabled={props.hideDisabled}
                  hideDisabledLabel={props.chrome.hideLaneLast}
                  onHide={() => {
                    closeMenu();
                    props.onHide();
                  }}
                  onClose={closeMenu}
                  icon={props.icon}
                  testID={part('menu')}
                />
              </View>
            )}
          </View>
          )}
        </View>

        {/* C8 — `data-count` is on the NUMBER alone, `data-wip-limit` (the
            limit's own value, not a bare flag) on the WRAPPER, exactly
            `wip-count.blade.php:30-45`'s own two-node split. `data-mine-
            column-count` (nothing this vocabulary named) is gone; nothing
            read it. */}
        <Text
          style={[styles.count, !revealed && props.pointerIsCoarse !== true && styles.countHidden]}
          dataSet={column.wipLimit != null ? { wipLimit: column.wipLimit } : {}}
          title={props.wipTooltip ?? undefined}
          testID={part('count')}
        >
          <Text dataSet={{ count: '' }} testID={part('count-number')}>
            {String(props.tasks.length)}
          </Text>
          {column.wipLimit != null && <Text style={styles.wipLimit}>/{column.wipLimit}</Text>}
        </Text>
      </View>

      {/* C1 — the zone marker sits on a plain `View` wrapping the cards,
          nested INSIDE the `ScrollView`, never on the `ScrollView` itself —
          see this file's own top docblock. `cardsContent`'s gap/padding
          moved here with it: `contentContainerStyle` is left to whatever
          react-native-web's own default already was, since nothing else
          needs it once this `View` carries the layout instead. */}
      {/* ⚠️ `contentContainerStyle`, NOT `style`, FOR THE GROW — react-native-web's
          `ScrollView` renders an outer View (which takes `style`) wrapping a
          separate content container (which takes this), and a child's own
          `flexGrow` is only worth anything if the box it sits in stretches
          too. Without it the zone below still hugs its cards and an empty
          column is undroppable — the same shape of trap as `minWidth: '100%'`
          belonging here rather than on the child. */}
      <ScrollView style={styles.cardsArea} contentContainerStyle={styles.cardsGrow} testID={part('cards')}>
        <View style={styles.cardsContent} dataSet={isSectionColumn ? { tasksDropzone: '' } : { tasksColumnFixed: '' }} testID={part('zone')}>
          {props.tasks.map((task) => (
            <React.Fragment key={task.id}>
              {task.id === props.composerBeforeId && props.composer}
              <MineCard
                task={task}
                vocabulary={props.cardVocabulary}
                icon={props.icon}
                onOpen={props.onOpenTask}
                onRowMenu={props.onRowMenu}
                onToggleDone={props.onToggleDone}
                renderSourceLink={props.renderSourceLink}
                testID={part(`card-${task.id}`)}
              />
            </React.Fragment>
          ))}
          {!props.tasks.some(task => task.id === props.composerBeforeId) && props.composer}
        </View>
      </ScrollView>

      {showAddControls && (
        <View style={styles.foot} testID={part('foot')}>
          <Pressable
            role="button"
            onPress={() => props.onAddTask?.()}
            onHoverIn={() => setFootAddHovered(true)}
            onHoverOut={() => setFootAddHovered(false)}
            // ⚠️ `mineAddTask` — ADDED ROUND 3, alongside `MineComposerRow.
            // tsx`'s own `MineAddTaskRow`. offline-commands.js's
            // `task.create` entry names `[data-mine-add-task]` as the one
            // control that opens a composer on either screen; this button
            // carried no such hook until now.
            dataSet={{ sectionId: column.id ?? '', mineAddTask: '' }}
            style={[styles.addTask, footAddHovered && styles.addTaskHover]}
            testID={part('foot-add')}
          >
            <Text style={[styles.addTaskGlyph, footAddHovered && styles.addTaskGlyphHover]}>{props.icon(GLYPH.plus)}</Text>
            <Text style={[styles.addTaskLabel, footAddHovered && styles.addTaskLabelHover]}>{props.chrome.addTask}</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
