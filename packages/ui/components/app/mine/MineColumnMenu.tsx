/**
 * A board column's `⋯` panel — the Tier A twin of `board.blade.php:548-592`'s
 * `div.tasks-picker-panel.tasks-col-panel`. Two groups, never a submenu:
 * **Move** (left/right, gated on `columnMoves`) and **Hide** (unconditional).
 *
 * ⚠️ THE HIDE GROUP IS UNCONDITIONAL, AND THAT IS A SHIPPED-THEN-REVERTED BUG
 * BLADE STILL CARRIES THE SCAR OF. `board.blade.php:513-523`'s own comment:
 * "there used to be one [condition]: `$columnMoves || $canEdit` … it was
 * wrong, because the item BELOW is always in it. Hiding a column asks for no
 * right at all, so the gate took the whole ⋯ away from exactly the two
 * readers who most want it: somebody with view-only access, and anybody at
 * all on a board grouped by assignee, deadline or field." This file draws the
 * Hide row whatever `columnMoves` says, and the caller (`MineBoardColumn.tsx`)
 * draws the `⋯` TRIGGER unconditionally for the identical reason — see that
 * file's own docblock.
 *
 * ⚠️ `hideDisabled` IS READ, NEVER CACHED. `board-lanes.js:80-82,303-308`:
 * "board-lanes.js keeps that in step as columns go away and come back — Blade
 * cannot, because the count changes without a reload." This component asks
 * for nothing more than the CURRENT value of the prop on every render and
 * every press — the caller (`useMineLanes.ts`, batch C) is the one obliged to
 * recompute it fresh each time, which "re-checked on press" actually means:
 * there is no local snapshot in here for it to go stale in.
 *
 * ⚠️ NO SUBMENU SHAPE, UNLIKE `MineSectionMenu.tsx`. That file swaps views
 * because the list's section menu offers Add/WIP/fold submenus with their own
 * rows; a board column's menu is four buttons at most and Blade draws all of
 * them in the one panel with no "Back" row anywhere in `board.blade.php`. Two
 * flat `.tasks-picker-group`s, never a `view` state.
 *
 * ⚠️ KEYBOARD ROVING IS BUILT NOW — SETTLED WITH THE USER 2026-09-10
 * (N16, stage 3 review), REVERSING THIS FILE'S OWN EARLIER "NONE EXISTS TO
 * PORT" CLAIM. `board.blade.php`'s own panel is a plain `uk-dropdown` with
 * ordinary `<button>`s inside it and no vanilla module binds
 * `ArrowUp`/`ArrowDown` inside it — that much is still true — but `role=
 * "menu"`/`"menuitem"` PROMISE arrow-key roving, Home/End and Escape to
 * every screen reader that meets them regardless of what Blade happens to
 * wire up, and this panel wore those roles while answering none of the
 * three. The decision was to keep the roles and BUILD the behaviour, not to
 * weaken them to match Blade. `MineSectionMenu.tsx`'s own `onKeyDown`/
 * `itemRefs` shape is the port copied below, flattened: no `view` to switch,
 * so no submenu-only `ArrowRight`/`ArrowLeft` pair and no letter shortcuts
 * (`list-sections.js`'s own root/submenu split has nothing to flatten FROM
 * here — this panel never had one).
 *
 * ⚠️ ROVING DOES NOT SKIP THE DISABLED HIDE ROW, DELIBERATELY. `hideDisabled`
 * gives `@piju/ui`'s `Pressable` `disabled={true}`, which `packages/ui/
 * primitives.tsx` falls back to `tabIndex: -1` for — out of the natural TAB
 * order, same as a real `<button disabled>` — but `-1` is script-focusable
 * by design (that is the entire point of `-1` over removing the element), so
 * this file's own `.focus()` calls still land on it, and `onPress` is
 * already refused while `disabled` (`Pressable`'s own behaviour, not
 * anything this file adds). Landing on a focused-but-inert row and finding
 * the press do nothing is the same experience a mouse already has, and
 * `MineSectionMenu.tsx` has no disabled row to compare against — this is
 * the one true divergence from that port, kept rather than built around.
 *
 * ⚠️ `tabIndex` IS EXPLICIT ON EVERY ROW — STAGE 6 FIX ROUND, PRE-EXISTING
 * AND SHIPPED. None of the three `Pressable`s below named a `tabIndex`
 * prop, so `@piju/ui`'s own wrapper forwarded `undefined` straight through
 * to react-native-web, which (checked against the installed
 * `node_modules/react-native-web/dist/exports/Pressable/index.js:118-132`,
 * not assumed) fills that gap with `disabled ? -1 : 0` — every
 * non-disabled row a natural Tab stop, so a keyboard reader tabbed through
 * Move left/Move right/Hide one at a time instead of arrowing through them,
 * exactly backwards from what `role="menu"`/`"menuitem"` (and the roving
 * `itemRefs` machinery two paragraphs up) already promise. `MineSortPanel
 * .tsx`'s own "Add sort" menu — ported FROM this file's shape
 * (`MineSortPanel.tsx`'s own comment: "roving flattened from
 * `MineColumnMenu.tsx:155-210`") — already carries the fix
 * (`addActive`/`setAddActive`, `tabIndex={index === addActive ? 0 : -1}`,
 * `onFocus`) and is the precedent this follows, verbatim, rather than
 * inventing a second shape for one rule. `activeIndex` below tracks
 * whichever row last received REAL focus (imperative `.focus()` calls
 * fire a native `focus` event same as any other, so `focusAt()`'s own
 * calls and the mount effect both keep it in sync with no extra wiring);
 * every row not equal to it carries `-1`. Deliberately NOT keyed on
 * `hideDisabled` — this file's own "ROVING DOES NOT SKIP THE DISABLED HIDE
 * ROW" paragraph above already settled that roving must still land on the
 * disabled Hide row, and a `disabled` row that happens to be the active one
 * keeps that promise.
 *
 * ⚠️ POSITIONING IS THE CALLER'S. This component draws the panel's own
 * contents and assumes it is already placed (`position: 'absolute'`, anchored
 * under the `⋯` trigger) — `MineSectionHead.tsx`'s own `menuPanel` style is
 * the precedent `MineBoardColumn.tsx` follows for the wrapping `View`.
 *
 * ⚠️ CLOSING ON AN OUTSIDE PRESS IS NOT THIS FILE'S JOB EITHER, OR
 * `MineBoardColumn.tsx`'s — R5, stage 3's second fix round. Blade's own
 * panel is `uk-dropdown="mode: click"` (`board.blade.php:545-547`), which
 * closes itself on any press outside both the panel and its own toggle;
 * this file and its caller are both under `resources/js/ui/` and may not
 * reach for `document` to reproduce that (AGENTS.md's "Tier A (portable, no
 * DOM)"). The listener lives in `BoardHost.tsx`
 * (`closeOutsideColumnMenus()`, exported there for its own test), which
 * finds an open panel by `[data-mine-column-menu]` and closes it by
 * dispatching a real `.click()` at the sibling `[aria-haspopup="true"]`
 * trigger — the SAME toggle `onPress={() => setMenu(!menuOpen)}` already
 * answers to in `MineBoardColumn.tsx`, not a second path into this
 * component. Nothing in this file changed for that fix, and that is the
 * point: it did not need to.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

/** A focusable handle — never the DOM type itself, matching `MineSectionMenu.tsx`'s own `FocusHandle`. */
type FocusHandle = { focus: () => void };

export interface MineColumnMenuProps {
  /**
   * `$columnMoves = $mayMoveColumns && $isSectionColumn && $column['id'] !== ''`
   * (`board.blade.php:381`) — computed by the caller, which alone knows
   * whether the board may be rearranged at all, whether this column is a
   * section, and whether it is the unsectioned bucket. `false` draws no Move
   * group at all, not a disabled one — Blade omits the `<div>` entirely
   * (`:550-567`), it does not grey it out.
   */
  columnMoves: boolean;
  canMoveLeft?: boolean;
  canMoveRight?: boolean;
  /** `app.move_column` — the Move group's caption. */
  moveColumnLabel: string;
  /** `app.move_column_left`. */
  moveLeftLabel: string;
  /** `app.move_column_right`. */
  moveRightLabel: string;
  /**
   * `data-lane-move="left"` — `board-columns.js`'s own handler re-reads the
   * WHOLE column order and posts it; this file only reports the press.
   */
  onMoveLeft: () => void;
  onMoveRight: () => void;
  /**
   * `$column['hideKey'] ?? ''` (`board.blade.php:587`) — the unsectioned
   * bucket's own hide key is the empty string, and it is a REAL key, not a
   * missing one: `HiddenLanes::clean()` remembers a put-away column by this
   * value, and a truthiness check anywhere in that path is the one thing that
   * makes the unsectioned column impossible to put away. Written to
   * `dataSet.laneHide` unconditionally, `''` included.
   */
  hideKey: string;
  /** `app.js.hide_lane`. */
  hideLabel: string;
  /**
   * Whether hiding this column would empty the board — re-derived by the
   * caller on every render, never trusted from a stale snapshot. See this
   * file's own docblock.
   */
  hideDisabled: boolean;
  /**
   * `app.js.hide_lane_last` — the disabled button's own `title`. **Blade never
   * draws this string itself**; `board-lanes.js:80-82` sets it at runtime,
   * because the count that decides `hideDisabled` changes without a reload.
   * Read only while `hideDisabled` is true.
   */
  hideDisabledLabel?: string;
  onHide: () => void;
  /**
   * Escape was pressed, anywhere in the panel — N16, stage 3 review, built
   * to match the `role="menu"`/`"menuitem"` roles this panel already wore.
   * The caller (`MineBoardColumn.tsx`) passes its own `closeMenu`, the same
   * function Move/Hide already call before running their own callback.
   */
  onClose: () => void;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

const GLYPH = {
  moveLeft: 'fas fa-arrow-left',
  moveRight: 'fas fa-arrow-right',
  hide: 'fas fa-eye-slash',
};

export function MineColumnMenu(props: MineColumnMenuProps): React.ReactElement {
  const tokens = useTokens();
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  // ---- keyboard roving (N16) — flattened from `MineSectionMenu.tsx`'s own shape: no `view` to switch, so no submenu-only keys ----
  const itemRefs = useRef<Array<FocusHandle | null>>([]);
  // Move-left, Move-right (only while `columnMoves`), then Hide — always
  // last, always present. The SAME order the JSX below draws them in.
  const showMoveLeft = props.columnMoves && props.canMoveLeft !== false;
  const showMoveRight = props.columnMoves && props.canMoveRight !== false;
  const showMoveGroup = showMoveLeft || showMoveRight;
  const leftIndex = showMoveLeft ? 0 : -1;
  const rightIndex = showMoveRight ? (showMoveLeft ? 1 : 0) : -1;
  const rowCount = Number(showMoveLeft) + Number(showMoveRight) + 1;
  const hideIndex = rowCount - 1;

  // Which row is the roving tab stop — see this file's own top docblock
  // ("`tabIndex` IS EXPLICIT ON EVERY ROW"). `0` matches the mount effect
  // below, which always focuses the first row.
  const [activeIndex, setActiveIndex] = useState(0);

  // `MineSectionMenu.tsx`'s own `useEffect(() => { itemRefs.current[0]?.focus(); }, [view])` —
  // this panel has no `view` to key off, but the CALLER mounts it fresh on
  // every open (`MineBoardColumn.tsx`'s own `{menuOpen && (<MineColumnMenu…`),
  // so firing once on mount reproduces the identical "focus the first row
  // when the panel opens" behaviour with no state of its own to track it by.
  useEffect(() => {
    itemRefs.current[0]?.focus();
  }, []);

  function focusAt(index: number): void {
    const next = ((index % rowCount) + rowCount) % rowCount;

    setActiveIndex(next);
    itemRefs.current[next]?.focus();
  }

  function onKeyDown(event: { key: string; preventDefault: () => void }, index: number): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      props.onClose();

      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusAt(index + 1);

      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusAt(index - 1);

      return;
    }

    if (event.key === 'Home') {
      event.preventDefault();
      focusAt(0);

      return;
    }

    if (event.key === 'End') {
      event.preventDefault();
      focusAt(rowCount - 1);
    }
  }

  const styles = StyleSheet.create({
    // `.tasks-picker-panel` (app.css:9173-9181) narrowed by `.tasks-col-panel`
    // (`:6832-6839`) — "NARROWER THAN THE PICKERS IN THE TOOLBAR. Those hold
    // a whole filter vocabulary; this holds four short verbs."
    //
    // ⚠️ `min(210px, 92vw)` READ AS A BARE 210 — `@piju/ui`'s `Style` numbers
    // are pixels with no `calc()`/`min()` route (`StyleError`'s own denylist
    // has no CSS-function escape hatch; `LabelChip.tsx` and
    // `MineSectionHead.tsx` both record the identical simplification for
    // `color-mix()`). A board column's ⋯ never opens within 210px of a
    // viewport edge in practice, so the viewport-relative half of the rule is
    // dropped rather than approximated badly.
    //
    // ⚠️ SHADOW APPROXIMATED, NOT COPIED — `.tasks-picker-panel`'s own
    // `box-shadow` is a `color-mix()` value with no route into
    // `shadowColor`/`shadowOffset`/`shadowOpacity`/`shadowRadius` either;
    // this reuses the same quartet `MineSectionMenu.tsx`'s own `panel` style
    // already approximates a floating panel with.
    panel: {
      minWidth: 210,
      maxWidth: 260,
      padding: 6.4,
      borderRadius: 12,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: 0.14,
      shadowRadius: 30,
    },
    group: {
      flexDirection: 'column',
    },
    // `.tasks-picker-group + .tasks-picker-group` (`app.css:6845-6849`) — a
    // SIBLING-combinator rule, so only the group AFTER the first ever carries
    // it. The Hide group is always last; it wears this whenever the Move
    // group is drawn before it, never otherwise.
    groupWithRule: {
      marginTop: 5.6,
      paddingTop: 5.6,
      borderTopWidth: 1,
      borderStyle: 'solid',
      borderTopColor: tokens.line,
    },
    caption: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.92,
      lineHeight: 14.88,
      fontWeight: 800,
      letterSpacing: 0.69,
      textTransform: 'uppercase',
      color: tokens.faint,
      paddingTop: 1.6,
      paddingBottom: 3.2,
      paddingHorizontal: 5.6,
    },
    action: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      width: '100%',
      paddingVertical: 5.12,
      paddingHorizontal: 5.6,
      borderRadius: 6,
    },
    // `.tasks-col-action:hover`/`:focus-visible` (app.css:7246-7251) share
    // this one background; the roving-focus wiring already drove it from
    // `state.focused` (keyboard), `state.hovered` (mouse) was the missing
    // half.
    actionFocused: {
      backgroundColor: tokens['surface-2'],
    },
    actionDisabled: {
      opacity: 0.4,
    },
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      width: 14,
      textAlign: 'center',
      color: tokens.faint,
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      fontWeight: 600,
      color: tokens.ink,
    },
  });

  return (
    <View role="menu" style={styles.panel} testID={props.testID}>
      {showMoveGroup && (
        <View style={styles.group} testID={part('move-group')}>
          <Text style={styles.caption}>{props.moveColumnLabel}</Text>
          {showMoveLeft && <Pressable
            ref={(node) => {
              itemRefs.current[leftIndex] = node;
            }}
            role="menuitem"
            tabIndex={activeIndex === leftIndex ? 0 : -1}
            onFocus={() => setActiveIndex(leftIndex)}
            onPress={props.onMoveLeft}
            onKeyDown={(event) => onKeyDown(event, leftIndex)}
            dataSet={{ laneMove: 'left' }}
            style={(state) => [styles.action, (state.focused || state.hovered) && styles.actionFocused]}
            testID={part('move-left')}
          >
            <Text style={styles.glyph}>{props.icon(GLYPH.moveLeft)}</Text>
            <Text style={styles.label}>{props.moveLeftLabel}</Text>
          </Pressable>}
          {showMoveRight && <Pressable
            ref={(node) => {
              itemRefs.current[rightIndex] = node;
            }}
            role="menuitem"
            tabIndex={activeIndex === rightIndex ? 0 : -1}
            onFocus={() => setActiveIndex(rightIndex)}
            onPress={props.onMoveRight}
            onKeyDown={(event) => onKeyDown(event, rightIndex)}
            dataSet={{ laneMove: 'right' }}
            style={(state) => [styles.action, (state.focused || state.hovered) && styles.actionFocused]}
            testID={part('move-right')}
          >
            <Text style={styles.glyph}>{props.icon(GLYPH.moveRight)}</Text>
            <Text style={styles.label}>{props.moveRightLabel}</Text>
          </Pressable>}
        </View>
      )}

      {/* ⚠️ UNCONDITIONAL — see this file's own top docblock. */}
      <View style={[styles.group, showMoveGroup && styles.groupWithRule]} testID={part('hide-group')}>
        <Pressable
          ref={(node) => {
            itemRefs.current[hideIndex] = node;
          }}
          role="menuitem"
          tabIndex={activeIndex === hideIndex ? 0 : -1}
          onFocus={() => setActiveIndex(hideIndex)}
          disabled={props.hideDisabled}
          title={props.hideDisabled ? props.hideDisabledLabel : undefined}
          accessibilityState={{ disabled: props.hideDisabled }}
          dataSet={{ laneHide: props.hideKey }}
          onPress={props.onHide}
          onKeyDown={(event) => onKeyDown(event, hideIndex)}
          style={(state) => [
            styles.action,
            // ⚠️ FOCUS STAYS UNCONDITIONAL, DISABLED OR NOT — this file's own
            // top docblock: a script-focusable disabled row keeps its
            // highlight, "the same experience a mouse already has" (which
            // never lands on it at all, since `disabled` refuses hover the
            // way `.tasks-col-action[disabled]:hover { background: none; }`,
            // app.css:7264, asks). Only the HOVER half of `actionFocused` is
            // gated here.
            (state.focused || (state.hovered && !props.hideDisabled)) && styles.actionFocused,
            props.hideDisabled && styles.actionDisabled,
          ]}
          testID={part('hide')}
        >
          <Text style={styles.glyph}>{props.icon(GLYPH.hide)}</Text>
          <Text style={styles.label}>{props.hideLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}
