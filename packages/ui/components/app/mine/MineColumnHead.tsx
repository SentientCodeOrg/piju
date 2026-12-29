/**
 * One column heading in `/mine`'s list — the Tier A twin of
 * `resources/views/app/partials/column-head.blade.php`. Stage 1 drew only the
 * word and the width; this is stage 2's own slice — `dev-docs`' stage-2 map,
 * §2 — porting the sort/move/hide menu `column-head.blade.php:41-178` opens
 * off the chevron, and the outer word's own sort-cycle anchor (`:41-58`).
 *
 * ⚠️ `menu` IS THE WHOLE OF STAGE 2, AND ITS ABSENCE IS STAGE 1, BYTE FOR
 * BYTE. A caller that still passes no `menu` gets exactly the plain word this
 * component always drew — no sort anchor, no chevron, no panel — which is
 * what keeps `MineListView.tsx`'s CURRENT call site (`column={column}
 * testID={...}`, no `menu`) compiling and rendering unchanged until whoever
 * owns that file wires the new prop in. See this file's own `MineColumnHeadMenu`
 * doc for exactly what that wiring needs to build.
 *
 * ⚠️ MOVE/HIDE/SHOW ARE BUTTONS; SORT IS A REAL `<a href>` —
 * `column-head.blade.php:150-156`'s own reasoning, restated in the stage-2
 * map: an order lives in the URL and can be sent to somebody; an arrangement
 * is this reader's own and is POSTed, and the CSRF check exempts a GET, which
 * makes a state-changing GET a one-click CSRF by construction. So `onMove`/
 * `onHide` are plain callbacks a `Pressable` calls, while every sort link is
 * built by `menu.renderLink()` — Tier B's real anchor (`web/nav.ts`'s
 * `handleVisit` + `router.visit`), injected the same way `menu.icon` already
 * is, so ⌘-click / ctrl-click / shift-click keep working exactly as they do on
 * every other real link this product ports (`web/nav.ts`'s own docblock names
 * the one page that got this wrong by skipping the injection).
 *
 * ⚠️ THE SORT MENU NEEDS NO SERVER CHANGE. `MineColumn.sort` has been on the
 * wire since stage 1 and nothing read it — this file's own PRIOR docblock said
 * so. `MineScreen.php`'s `columns()` builds `{current, asc:{href,label},
 * desc:{href,label}, clearHref, clearLabel}` per column by the same
 * `sort_dir_field_<type>_<dir>` / `sort_dir_<key>_<dir>` rule
 * `column-head.blade.php:41-131` uses, so the three-state cycle (not sorted →
 * ascending → descending → manual) the outer word presses through is
 * computed here, in `sortCycle()`, purely from that shape.
 *
 * ⚠️ NO `icon` FIELD ON THE WIRE, VERIFIED AGAINST THE CODE, NOT ASSUMED.
 * `MineScreen::columns()`'s own `$entry` closure (`app/Services/Mine/
 * MineScreen.php:446-490`) returns exactly `{key, label, class, cellClass,
 * hidden, locked, sortable, groupable, sort}` — no icon — so `MineColumn`
 * below is unchanged from stage 1. Blade's `+` panel avoids a second
 * vocabulary by reading `data-col-icon` off its own already-rendered `<th>`
 * (`list.blade.php:688-696`, `TaskSort::FIELD_ICON` / `TaskSort::iconFor()`);
 * a React payload has no such attribute to read. `mineColumnIcon()` below is
 * the disclosed alternative: a small, closed, client-side mirror of
 * `TaskSort::ICONS`/`iconFor()`/`FIELD_ICON` (`app/Services/TaskSort.php:
 * 229-246,660-663`) — six fixed keys plus one field fallback, kept in exactly
 * the style `MINE_COLUMN_WEIGHTS` below already keeps a small CSS-derived
 * table client-side, cited back to its source rather than invented. The
 * proper fix is a server-side `icon` field, the same shape `MineColumn.sort`
 * got; flagged in this batch's own report rather than done here, since it
 * reaches outside this batch's owned files.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import type { MineColumnMoveState } from './MineColumnArrange';

/**
 * One entry of `column-head.blade.php:107-131`'s own sort menu, as data —
 * `MineScreen::columns()`'s `$sortInfo`. `null` on a column that is not
 * sortable at all; where it is not null, `clearHref` is non-null only while
 * `current` is not null either (`column-head.blade.php:124-129`'s "the way
 * back", only where there is one to take).
 */
export interface MineColumnSort {
  current: 'asc' | 'desc' | null;
  asc: { href: string; label: string };
  desc: { href: string; label: string };
  clearHref: string | null;
  clearLabel: string;
}

/**
 * One entry of `column-head.blade.php:133-148`'s own group menu, as data —
 * `MineScreen::columns()`'s `$groupInfo`. `null` on a column that is not
 * groupable at all.
 */
export interface MineColumnGroup {
  isGrouped: boolean;
  href: string;
  label: string;
  icon: string;
}

/**
 * `MineScreen::columns()`'s own return — `list.blade.php:345-455`'s
 * `$columnPlan` AND `:476-497`'s separate, locked `$nameColumn`, ported as
 * ONE array rather than two shapes a container would have to reassemble in
 * order.
 *
 * ⚠️ INDEX 0 IS ALWAYS THE LOCKED NAME COLUMN. `MineScreen::columns()`
 * returns `[$name, ...$plan]`: `$name`'s own `key` is `'title'`
 * (`TaskSort::TITLE`), its `label` is `__('app.tasks')` (ALREADY TRANSLATED),
 * and `locked` is `true` only for it. `resources/js/web/app/mine/
 * useMineColumns.ts` is what splits the locked entry off before running any
 * arrangement logic — see `MineColumnArrange.ts`'s own docblock.
 */
export interface MineColumn {
  /** A `TaskSort` key: 'title' | 'label' | 'assignee' | 'due' | 'priority' | 'space' | 'workspace' | `field.${number}`. `'title'` is always index 0. */
  key: string;
  /** The printed word. A custom field is called what the team typed into their own board; the name column's is `__('app.tasks')`. */
  label: string;
  /** The heading's width class — 'tasks-col-due', or 'tasks-field-col' for a field. */
  class: string;
  /** The cell's class — the same, except a field's cells are 'tasks-field-cell'. */
  cellClass: string;
  /** The reader put this column away. Still in the plan, drawn `hidden`. Always `false` on the name column. */
  hidden: boolean;
  /** True ONLY on the name column (index 0) — never movable or hideable. */
  locked: boolean;
  /** Whether this page can sort by it — never assume from the key. */
  sortable: boolean;
  /** Whether this page can group by it. Priority is sortable and NOT groupable. */
  groupable: boolean;
  /** The sort menu, as data — see `MineColumnSort`. `null` whenever `sortable` is `false`. */
  sort: MineColumnSort | null;
  /** The group menu, as data — see `MineColumnGroup`. `null` whenever `groupable` is `false`. */
  group?: MineColumnGroup | null;
  /**
   * The column's own picture, from `MineScreen::columns()`.
   *
   * ⚠️ THE WIRE STATES THIS NOW, and it is why `mineColumnIcon()` below is a
   * FIXTURE FALLBACK rather than a second source of truth. Blade writes the
   * same value into `data-col-icon` and says why in its own words: the `+`
   * menu needs it for a column it is bringing back, and the heading's chevron
   * says nothing about what the column holds — "list-columns.js reads it
   * rather than keeping a second table of icons in JavaScript". Optional only
   * so the many `MineColumn` fixtures in this tree need not all be rewritten;
   * every real response carries it, and `MineColumnIconsAgreeTest` fails if
   * the fallback and `TaskSort` ever disagree.
   */
  icon?: string;
}

/** The name column's share — raised from `list.blade.php:488`'s 46 (owner, 2026-10-12: titles were cut short) — `MineColumn[0]`'s own weight, also reachable through `mineColumnWeight('title')`. */
export const MINE_NAME_COLUMN_WEIGHT = 70;

/** `app.css:7395-7433`, by class — `MineColumn.key` rather than `.class`, which a field shares with no other field. `title` is the name column's own share, not measured in that range (`list.blade.php:488` states it directly) but kept in this same table so the header row and every body row resolve it through the one function below. */
const MINE_COLUMN_WEIGHTS: Record<string, number> = {
  title: MINE_NAME_COLUMN_WEIGHT,
  label: 15,
  assignee: 14,
  collaborators: 14,
  due: 13,
  priority: 12,
  space: 14,
  workspace: 12,
};

/** The table's own floor before any field column — `app.css:7326`. */
export const MINE_TABLE_BASE_WIDTH = 800;

/** One field's own room past the floor — `app.css:7326`'s `* 110px`. Used as both the min-width term AND the field column's own `flexGrow` weight; see this file's own docblock for why that is not its 10% share. */
export const MINE_FIELD_COLUMN_WIDTH = 110;

/**
 * A column's `flexGrow` weight — see this file's own docblock for why a
 * ratio and not a pixel width.
 *
 * ⚠️ `scale`, ADDED FOR "TEXT SIZE" (FIX ROUND 2) — every column but the
 * locked name column. The table itself stays at `100%` of the pane no
 * matter the root font-size (never wider — a wide screen must not gain a
 * horizontal scrollbar just because the words grew); the only way a
 * metadata column can still hold its now-bigger word is to take a BIGGER
 * SHARE of that same fixed width, at the name column's expense.
 *
 * ⚠️ NOT `textScale` ITSELF — `mineColumnGrowthFactor()`'s OWN CORRECTED
 * FACTOR, BELOW. A first attempt passed the raw root ratio straight in
 * here, measured against a real page, and under-delivered: several
 * metadata columns growing AT ONCE all draw from the same shrinking name
 * column, so multiplying each one's weight by `1.25` grew every one of
 * them by roughly 9%, not 25% — `due`'s `flexGrow` read `16.25` exactly as
 * asked, but its RENDERED width barely moved, because the pool it drew the
 * difference from (the name column) is one thing being asked by several
 * columns at once. `mineColumnGrowthFactor()` solves for the single
 * multiplier that actually delivers `scale`-times-bigger to EVERY metadata
 * column simultaneously, given how many of them there are — see its own
 * docblock for the algebra.
 */
export function mineColumnWeight(key: string, scale = 1): number {
  if (key === 'title') return MINE_NAME_COLUMN_WEIGHT;

  if (key.startsWith('field.')) return MINE_FIELD_COLUMN_WIDTH * scale;

  return (MINE_COLUMN_WEIGHTS[key] ?? MINE_FIELD_COLUMN_WIDTH) * scale;
}

/**
 * The multiplier `mineColumnWeight()`'s own `scale` actually needs, to
 * deliver `textScale`-times-bigger to every VISIBLE metadata column's
 * RENDERED width — not `textScale` itself. See `mineColumnWeight()`'s own
 * docblock for why the naive `scale = textScale` under-delivers.
 *
 * ⚠️ THE ALGEBRA. `title`'s own weight `T` is constant; call the sum of
 * every other VISIBLE column's base weight `S`. At `scale = 1` a column of
 * base weight `w` renders at `w / (T + S)` of the pane. Multiplying every
 * non-title weight by a factor `k` renders that SAME column at
 * `k·w / (T + k·S)`. Solving `k·w / (T + k·S) = textScale · w / (T + S)`
 * for `k` (it cancels `w`, so the same `k` works for every metadata column
 * at once, whatever its own weight) gives:
 *
 *     k = textScale · T / (T + S · (1 − textScale))
 *
 * `textScale = 1` always answers `1` (the identity) whatever `S` is; `S = 0`
 * (every metadata column hidden) answers `textScale` itself, since there is
 * nothing left to dilute it. Pinned by `MineColumnHead.test.tsx`'s own
 * `mineColumnGrowthFactor` cases against exactly this arithmetic, and by
 * `MineListView.test.tsx`'s own rendered-`flexGrow` assertions.
 */
export function mineColumnGrowthFactor(visibleNonTitleKeys: string[], textScale: number): number {
  if (textScale === 1) return 1;

  const title = MINE_NAME_COLUMN_WEIGHT;
  const sum = visibleNonTitleKeys.reduce((total, key) => total + mineColumnWeight(key), 0);

  if (sum === 0) return textScale;

  return (textScale * title) / (title + sum * (1 - textScale));
}

/** `TaskSort::ICONS` (app/Services/TaskSort.php:229-243), the six fixed keys this page can ever offer — see this file's own top docblock on why this table exists client-side at all. */
const MINE_COLUMN_GLYPHS: Record<string, string> = {
  title: 'fas fa-arrow-down-a-z',
  label: 'fas fa-tag',
  assignee: 'fas fa-user',
  collaborators: 'fas fa-user-group',
  due: 'fas fa-calendar-day',
  priority: 'fas fa-arrow-down-wide-short',
  space: 'fas fa-layer-group',
  workspace: 'fas fa-building',
};

/** `TaskSort::iconFor()` (`:660-663`), ported: a fixed column's own glyph, or `TaskSort::FIELD_ICON` (`fa-list-check`) for a field and for anything this table does not name. */
/**
 * A column's glyph when the caller has none — **a fixture fallback, not a
 * second source of truth.**
 *
 * ⚠️ EVERY REAL RESPONSE CARRIES `MineColumn.icon` NOW, straight from
 * `TaskSort::iconFor()`/`FIELD_ICON`, which is what Blade draws from too. This
 * exists so the `MineColumn` fixtures scattered across this tree keep working
 * without all being rewritten, and `MineColumnIconsAgreeTest` reads this table
 * out of this file and fails if it and `TaskSort` ever drift apart.
 */
export function mineColumnIcon(key: string): string {
  return MINE_COLUMN_GLYPHS[key] ?? 'fas fa-list-check';
}

/** The move/hide group's captions — `column-head.blade.php:107-178`'s own words, shared across every column so a caller states them once. */
export interface MineColumnMenuVocabulary {
  /** `app.sort` — the sort group's caption. */
  sort: string;
  /** `app.group` — the group group's caption. */
  group: string;
  /** `app.move_column` — the move/hide group's caption. */
  moveColumn: string;
  /** `app.move_column_left`. */
  moveLeft: string;
  /** `app.move_column_right`. */
  moveRight: string;
  /** `app.hide_column`. */
  hideColumn: string;
}

/**
 * Everything one heading's stage-2 menu needs past `column` itself. Absent
 * (`MineColumnHeadProps.menu === undefined`) draws stage 1's plain word —
 * see this file's own top docblock.
 */
export interface MineColumnHeadMenu {
  /** A glyph, from Tier B — the same injection `MineListRow`/`MineSectionHead` already take. */
  icon: (glyph: string) => React.ReactNode;
  /**
   * Wraps `content` in a real `<a href>` — Tier B's `web/nav.ts` `handleVisit`
   * + `router.visit`, injected the same way `icon` is. Every sort link goes
   * through this; move/hide/show never do — see this file's own top docblock.
   *
   * `onFocus`/`onBlur` exist so this file can hear the anchor's own focus —
   * `sortLinkFocused` above, the `:focus-within` half of `triggerRevealed`
   * a plain Tier A `View` cannot answer for a node it does not itself own.
   */
  renderLink: (
    href: string,
    content: React.ReactNode,
    options?: { title?: string; testID?: string; onFocus?: () => void; onBlur?: () => void }
  ) => React.ReactNode;
  vocabulary: MineColumnMenuVocabulary;
  /** `app.column_options` interpolated with THIS column's own label (`:name`) — Tier B's job, since Tier A calls no translator. The chevron trigger's accessible name and tooltip. */
  columnOptionsLabel: string;
  /**
   * This column's own move/hide disabled flags — `MineColumnArrange.ts`'s
   * `mineColumnMoveStates()`, looked up by `column.key`. Absent on the locked
   * name column, which never draws this group regardless.
   */
  moveState?: MineColumnMoveState;
  /** Absent on the locked name column. */
  onMove?: (direction: 'left' | 'right') => void;
  /** Absent on the locked name column. */
  onHide?: () => void;
}

export interface MineColumnHeadProps {
  column: MineColumn;
  menu?: MineColumnHeadMenu;
  /** `mineColumnWeight()`'s own `scale` — see that function's docblock. Absent is `1`, the identity. */
  textScale?: number;
  testID?: string;
}

/** One step of `column-head.blade.php:41-58`'s three-state cycle — not sorted → ascending → descending → manual — read purely off `MineColumn.sort`, no server round trip. */
function sortCycle(sort: MineColumnSort): { href: string; label: string; icon: string } | null {
  if (sort.current === 'asc') {
    // Currently ascending: pressing goes to descending. The glyph shows the
    // CURRENT direction (ascending's own arrow); the label/href describe
    // what pressing does next — column-head.blade.php's own split between
    // its <i> and its title attribute.
    return { href: sort.desc.href, label: sort.desc.label, icon: 'fas fa-arrow-down-short-wide' };
  }

  if (sort.current === 'desc') {
    // The way back to manual order — only where there is one to take.
    if (sort.clearHref === null) return null;

    return { href: sort.clearHref, label: sort.clearLabel, icon: 'fas fa-arrow-up-short-wide' };
  }

  return { href: sort.asc.href, label: sort.asc.label, icon: 'fas fa-sort' };
}

export function MineColumnHead(props: MineColumnHeadProps): React.ReactElement | null {
  const tokens = useTokens();
  const { column, menu } = props;
  const testID = props.testID;
  // Hooks run every render, in the same order, whatever `column.hidden`/`menu`
  // turn out to be below — see this file's own top docblock on why the two
  // early returns come after every hook rather than before.
  const [open, setOpen] = useState(false);
  // `.tasks-col-menu-btn` (app.css:7146-7176): `visibility: hidden` at rest —
  // REFUSED in Tier A ("render it or do not", `packages/ui/style.ts`), so
  // `opacity: 0` is the accepted substitute (`MineBoardColumn.tsx`'s own
  // identical note). Revealed by `.tasks-list-headings th:hover`/
  // `:focus-within` OR `[aria-expanded="true"]` — `headHovered` answers the
  // ancestor half (the `<th>` is `styles.head` below, a plain `View`, so
  // tracked the way `ViewProps` documents for exactly this), `open` the
  // third. `:focus-within` (app.css:7168-7170) fires for ANY focusable node
  // inside the `<th>`, not only the trigger itself — this cell holds two:
  // the trigger button (`triggerFocused`, its own `onFocus`/`onBlur`) and,
  // when the column is sortable, the sort-cycle anchor `label` builds below
  // with `menu.renderLink` (`sortLinkFocused`, fed the same way through that
  // call's own `onFocus`/`onBlur` options — `View` carries neither prop, so
  // the anchor is the only piece of this cell that can report its own focus
  // at all). Tabbing onto that anchor without either of the other two would
  // otherwise leave the chevron at `opacity: 0` while it sits inside a
  // `:focus-within` `<th>` in Blade. `background`/`color` are a SEPARATE,
  // narrower pair (`:hover`/`:focus-visible` only, not `[aria-expanded]`) —
  // `triggerHovered` plus that same `triggerFocused`.
  const [headHovered, setHeadHovered] = useState(false);
  const [triggerHovered, setTriggerHovered] = useState(false);
  const [triggerFocused, setTriggerFocused] = useState(false);
  const [sortLinkFocused, setSortLinkFocused] = useState(false);
  const triggerRevealed = headHovered || open || triggerFocused || sortLinkFocused;
  const triggerSelfActive = triggerHovered || triggerFocused;
  // `.tasks-col-action:hover` (app.css:7246-7251) for the panel's sort rows
  // (`sortActionRow` below) — keyed the way `MineLabelMenu.tsx`'s own
  // `hoveredItemId` is, since the three rows share one helper and only one
  // can be under the pointer at a time.
  const [hoveredSortAction, setHoveredSortAction] = useState<'asc' | 'desc' | 'clear' | 'group' | null>(null);

  const styles = StyleSheet.create({
    // `column-head.blade.php:40`'s `.tasks-col-head`.
    head: {
      flexGrow: mineColumnWeight(column.key, props.textScale ?? 1),
      flexBasis: 0,
      minWidth: 0,
      paddingHorizontal: 8,
    },
    // `app.css:6753-6764`'s own `.tasks-list-headings .tasks-col-head`, both
    // declarations included — and BOTH were missing here.
    //
    // ⚠️ `justifyContent: 'space-between'` PUTS THE CHEVRON AT THE COLUMN'S
    // RIGHT EDGE, not immediately after a short word. Blade states the reason
    // where it does the same (`:6757-6759`); with `gap: 4` alone, "DUE ⌄" drew
    // its control in the middle of an empty column.
    //
    // ⚠️ `overflow: 'hidden'` IS THE FIX FOR A REPORTED DEFECT, 2026-09-10 —
    // "at small screen sizes the arrow with column options is not clickable".
    // It is the belt to the `minWidth: 0` on the link below; Blade's own
    // comment calls it exactly that ("The belt to the rule below's braces:
    // whatever else ends up in here must not be drawn over the column rule").
    // Without it the heading's words overflowed this box into the NEXT
    // column's, and the next heading — later in the flow and so painted over
    // this one — covered the chevron, which is why the press landed on
    // nothing.
    //
    // ⚠️ ON THE ROW AND NOT ON `head`, WHICH WOULD BREAK THE MENU. `panel`
    // below is `position: 'absolute'` inside `head`; clipping there would clip
    // the open menu to a 17px strip. Blade never faces the choice — its menu
    // is a UIkit dropdown reparented to `<body>`.
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      overflow: 'hidden',
      gap: 4,
    },
    text: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      lineHeight: 17.25,
      fontWeight: 700,
      letterSpacing: 0.2,
      textTransform: 'uppercase',
      color: tokens.muted,
      flexShrink: 1,
      minWidth: 0,
    },
    textActive: {
      color: tokens.accent,
    },
    linkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      flexShrink: 1,
      minWidth: 0,
    },
    sortGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 9,
      color: tokens.faint,
      flexShrink: 0,
      opacity: 0,
    },
    sortGlyphVisible: {
      opacity: 1,
    },
    sortGlyphSorted: {
      opacity: 1,
      color: tokens.accent,
    },
    groupGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 9,
      color: tokens.accent,
      flexShrink: 0,
    },
    trigger: {
      flexShrink: 0,
      width: 16,
      height: 16,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 4,
      opacity: 0,
    },
    triggerRevealed: {
      opacity: 1,
    },
    // Pre-existing — applied while `open`, which is this file's own reading
    // rather than a Blade rule (`.tasks-col-menu-btn[aria-expanded="true"]`
    // only ever moves opacity, never background — see `triggerRevealed`
    // above); left as it was found, not this pass's to relitigate.
    triggerOpen: {
      backgroundColor: tokens['surface-2'],
    },
    // `.tasks-col-menu-btn:hover, :focus-visible` (app.css:7172-7176) — the
    // rule this pass actually restores, kept apart from `triggerOpen` above.
    triggerHover: {
      backgroundColor: tokens['surface-2'],
    },
    triggerGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 9,
      color: tokens.faint,
    },
    triggerGlyphActive: {
      color: tokens.ink,
    },
    // `.tasks-picker-panel.tasks-col-panel` — positioned exactly as
    // `MineInlinePicker`'s/`MineLabelMenu`'s own panels are; see those files'
    // own docblocks on the stacking-context gap every one of these shares
    // (`MineColumnHead`'s own report names what `MineListView.tsx` still has
    // to do about it for THIS panel specifically).
    panel: {
      position: 'absolute',
      top: '100%',
      left: 0,
      marginTop: 2,
      zIndex: 25,
      minWidth: 200,
      maxWidth: 260,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      paddingVertical: 6,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.14,
      shadowRadius: 16,
    },
    group: {
      paddingVertical: 4,
    },
    caption: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.5,
      fontWeight: 700,
      letterSpacing: 0.3,
      textTransform: 'uppercase',
      color: tokens.faint,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    action: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 6,
      paddingHorizontal: 10,
    },
    actionCurrent: {
      backgroundColor: tokens['accent-tint'],
    },
    actionDisabled: {
      opacity: 0.4,
    },
    actionGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      color: tokens.faint,
      width: 14,
      textAlign: 'center',
    },
    actionText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 17,
      color: tokens.ink,
    },
    // `.tasks-col-action:hover` (app.css:7246-7251) — background only;
    // `color: var(--ink)` is already this row's own resting colour.
    actionHover: {
      backgroundColor: tokens['surface-2'],
    },
  });

  // See this file's own docblock: a hidden column draws nothing, and the full
  // `columns` array a caller was handed is untouched by that.
  if (column.hidden) return null;

  const isSorted = column.sortable && column.sort !== null && column.sort.current !== null;
  const isGrouped = column.groupable && Boolean(column.group?.isGrouped);
  const isActive = isSorted || isGrouped;

  const plainLabel = (
    <Text
      style={[styles.text, isActive && styles.textActive]}
      numberOfLines={1}
      // A narrow column cuts its heading short; the product tooltip says it whole.
      dataSet={{ tip: column.label, tipDelay: 500 }}
      testID={testID === undefined ? undefined : `${testID}-label`}
    >
      {column.label}
    </Text>
  );

  // Stage 1, byte for byte — see this file's own top docblock.
  if (menu === undefined) {
    return (
      <View dataSet={{ mineListColumn: column.key }} style={styles.head} testID={testID}>
        {plainLabel}
      </View>
    );
  }

  function onKeyDown(event: { key: string }): void {
    if (event.key === 'Escape' && open) {
      setOpen(false);
    }
  }

  const cycle = column.sortable && column.sort !== null ? sortCycle(column.sort) : null;
  const glyphVisible = isSorted || headHovered || sortLinkFocused;

  const headingContent = (
    <View style={styles.linkRow}>
      {plainLabel}
      {isGrouped && (
        <Text style={styles.groupGlyph} testID={testID === undefined ? undefined : `${testID}-grouped-icon`}>
          {menu.icon('fas fa-layer-group')}
        </Text>
      )}
      {cycle !== null && (
        <Text
          style={[styles.sortGlyph, glyphVisible && styles.sortGlyphVisible, isSorted && styles.sortGlyphSorted]}
          testID={testID === undefined ? undefined : `${testID}-sort-glyph`}
        >
          {menu.icon(cycle.icon)}
        </Text>
      )}
    </View>
  );

  const label =
    cycle !== null
      ? menu.renderLink(cycle.href, headingContent, {
          title: cycle.label,
          testID: testID === undefined ? undefined : `${testID}-sort-cycle`,
          // `:focus-within` on the cell — see `sortLinkFocused` above.
          onFocus: () => setSortLinkFocused(true),
          onBlur: () => setSortLinkFocused(false),
        })
      : isGrouped
      ? (
        <View style={styles.linkRow}>
          {plainLabel}
          <Text style={styles.groupGlyph} testID={testID === undefined ? undefined : `${testID}-grouped-icon`}>
            {menu.icon('fas fa-layer-group')}
          </Text>
        </View>
      )
      : plainLabel;

  // ⚠️ TAKES THE ICON ALREADY RESOLVED, not the bare glyph — a nested
  // `function` declaration does not keep TypeScript's `menu !== undefined`
  // narrowing from the outer scope (only inline closures reliably do), so
  // `menu.icon(...)` is called at each OUTER call site below, where `menu` is
  // still narrowed, and only the finished node crosses into this helper.
  //
  // `.tasks-col-action:hover` (app.css:7246-7251) — background only, the
  // identical rule the move/hide `Pressable`s below restate with their own
  // `actionHover`. This row is a plain `<View>` (the anchor around it is
  // `menu.renderLink`'s, drawn outside this helper), so its own hover is
  // tracked the way `styles.head`'s ancestor hover is, ten lines above:
  // `onPointerEnter`/`onPointerLeave` and a piece of state, here keyed by
  // which of the three rows it is. Gated on `!current` — `actionCurrent`
  // already paints this same `backgroundColor` for the active sort
  // direction, and letting `actionHover` win over it would read as that
  // mark disappearing under the pointer, the shape of bug this file's own
  // `MineLabelMenu.tsx` sibling fixed for its label list (`itemHover`
  // ordered against `itemOn`).
  function sortActionRow(key: 'asc' | 'desc' | 'clear' | 'group', iconNode: React.ReactNode, text: string, current: boolean): React.ReactNode {
    return (
      <View
        style={[styles.action, !current && hoveredSortAction === key && styles.actionHover, current && styles.actionCurrent]}
        onPointerEnter={() => setHoveredSortAction(key)}
        onPointerLeave={() => setHoveredSortAction((was) => (was === key ? null : was))}
      >
        <Text style={styles.actionGlyph}>{iconNode}</Text>
        <Text style={styles.actionText}>{text}</Text>
      </View>
    );
  }

  const sort = column.sort;
  const showSortGroup = column.sortable && sort !== null;
  const showMoveGroup = !column.locked && menu.moveState !== undefined;

  return (
    <View
      dataSet={{ mineListColumn: column.key }}
      style={styles.head}
      onPointerEnter={() => setHeadHovered(true)}
      onPointerLeave={() => setHeadHovered(false)}
      testID={testID}
    >
      {/* ⚠️ NAMED, because the clip that keeps a heading out of the next
          column lives HERE and not on the head — see `styles.row`. A test
          that cannot address this node cannot prove the fix. */}
      <View style={styles.row} testID={testID === undefined ? undefined : `${testID}-line`}>
        {label}

        <Pressable
          role="button"
          accessibilityLabel={menu.columnOptionsLabel}
          accessibilityState={{ expanded: open }}
          aria-haspopup="menu"
          dataSet={{ tip: menu.columnOptionsLabel }}
          onPress={() => setOpen((was) => !was)}
          onKeyDown={onKeyDown}
          onHoverIn={() => setTriggerHovered(true)}
          onHoverOut={() => setTriggerHovered(false)}
          onFocus={() => setTriggerFocused(true)}
          onBlur={() => setTriggerFocused(false)}
          style={[styles.trigger, triggerRevealed && styles.triggerRevealed, open && styles.triggerOpen, triggerSelfActive && styles.triggerHover]}
          testID={testID === undefined ? undefined : `${testID}-trigger`}
        >
          <Text style={[styles.triggerGlyph, triggerSelfActive && styles.triggerGlyphActive]}>{menu.icon('fas fa-chevron-down')}</Text>
        </Pressable>
      </View>

      {open && (
        <View
          dataSet={{ mineListColumnMenu: '' }}
          role="menu"
          accessibilityLabel={menu.columnOptionsLabel}
          style={styles.panel}
          testID={testID === undefined ? undefined : `${testID}-panel`}
        >
          {showSortGroup && sort !== null && (
            <View style={styles.group} testID={testID === undefined ? undefined : `${testID}-sort-group`}>
              <Text style={styles.caption}>{menu.vocabulary.sort}</Text>

              {menu.renderLink(
                sort.asc.href,
                sortActionRow('asc', menu.icon('fas fa-arrow-down-short-wide'), sort.asc.label, sort.current === 'asc'),
                { testID: testID === undefined ? undefined : `${testID}-sort-asc` }
              )}

              {menu.renderLink(
                sort.desc.href,
                sortActionRow('desc', menu.icon('fas fa-arrow-up-short-wide'), sort.desc.label, sort.current === 'desc'),
                { testID: testID === undefined ? undefined : `${testID}-sort-desc` }
              )}

              {sort.current !== null &&
                sort.clearHref !== null &&
                menu.renderLink(sort.clearHref, sortActionRow('clear', menu.icon('fas fa-xmark'), sort.clearLabel, false), {
                  testID: testID === undefined ? undefined : `${testID}-sort-clear`,
                })}
            </View>
          )}

          {column.groupable && column.group !== null && column.group !== undefined && (
            <View style={styles.group} testID={testID === undefined ? undefined : `${testID}-group-group`}>
              <Text style={styles.caption}>{menu.vocabulary.group}</Text>

              {menu.renderLink(
                column.group.href,
                sortActionRow('group', menu.icon(column.group.icon), column.group.label, false),
                { testID: testID === undefined ? undefined : `${testID}-group-action` }
              )}
            </View>
          )}

          {showMoveGroup && menu.moveState !== undefined && (
            <View style={styles.group} testID={testID === undefined ? undefined : `${testID}-move-group`}>
              <Text style={styles.caption}>{menu.vocabulary.moveColumn}</Text>

              <Pressable
                role="menuitem"
                accessibilityLabel={menu.vocabulary.moveLeft}
                disabled={menu.moveState.disabledLeft}
                onPress={() => menu.onMove?.('left')}
                style={(state) => [
                  styles.action,
                  menu.moveState?.disabledLeft && styles.actionDisabled,
                  !menu.moveState?.disabledLeft && state.hovered && styles.actionHover,
                ]}
                testID={testID === undefined ? undefined : `${testID}-move-left`}
              >
                <Text style={styles.actionGlyph}>{menu.icon('fas fa-arrow-left')}</Text>
                <Text style={styles.actionText}>{menu.vocabulary.moveLeft}</Text>
              </Pressable>

              <Pressable
                role="menuitem"
                accessibilityLabel={menu.vocabulary.moveRight}
                disabled={menu.moveState.disabledRight}
                onPress={() => menu.onMove?.('right')}
                style={(state) => [
                  styles.action,
                  menu.moveState?.disabledRight && styles.actionDisabled,
                  !menu.moveState?.disabledRight && state.hovered && styles.actionHover,
                ]}
                testID={testID === undefined ? undefined : `${testID}-move-right`}
              >
                <Text style={styles.actionGlyph}>{menu.icon('fas fa-arrow-right')}</Text>
                <Text style={styles.actionText}>{menu.vocabulary.moveRight}</Text>
              </Pressable>

              <Pressable
                role="menuitem"
                accessibilityLabel={menu.vocabulary.hideColumn}
                disabled={menu.moveState.hideDisabled}
                onPress={() => menu.onHide?.()}
                style={(state) => [
                  styles.action,
                  menu.moveState?.hideDisabled && styles.actionDisabled,
                  !menu.moveState?.hideDisabled && state.hovered && styles.actionHover,
                ]}
                testID={testID === undefined ? undefined : `${testID}-hide`}
              >
                <Text style={styles.actionGlyph}>{menu.icon('fas fa-eye-slash')}</Text>
                <Text style={styles.actionText}>{menu.vocabulary.hideColumn}</Text>
              </Pressable>
            </View>
          )}
        </View>
      )}
    </View>
  );
}
