/**
 * A row's labels, and the way to change them without leaving the list — the
 * Tier A twin of `label-cell.blade.php`'s editable branch (`:35-79`).
 *
 * ⚠️ THE WHOLE SET, EVERY PRESS. `POST /items/{id}/labels` takes the row's
 * complete `label_ids` and replaces what is there — there is no add/remove
 * endpoint, and `label-cell.blade.php`'s own docblock says why: "inventing
 * one in the browser would be two writes racing over one row." A caller of
 * this component reads that same rule off `onChange`'s own argument, never a
 * delta.
 *
 * ⚠️ TWO GROUPS, ONE SET, AND THE SPLIT IS NOT THIS FILE'S TO MAKE —
 * dev-docs/2026-09-13-pijuapp-my-tasks-belongs-to-the-person.md §8. The menu
 * now offers the reader's OWN labels (`mineOptions`, written to
 * `mine_label_task` and invisible to everybody else) beside the row's own
 * board's (`options`, unchanged). `onChange` still hands back ONE array — the
 * whole union, in the two groups' own order — because a Tier A component has
 * no transport and must not learn that there are two endpoints behind it.
 * `useMineRowEdit.ts` splits the array by vocabulary and posts twice; that
 * file's docblock is the other half of this one.
 *
 * ⚠️ BOARD LABELS DO NOT GO AWAY, AND THAT IS THE DECISION RATHER THAN A
 * TRANSITIONAL STATE (§8 again: the alternative, "Mine shows only your
 * personal labels", is "a smaller change and a real capability regression").
 * The second group is ADDED; nothing about the first moved.
 *
 * ⚠️ THE HEADINGS APPEAR ONLY WHEN THERE ARE TWO GROUPS. A reader who has
 * made no personal labels sees exactly the menu they saw before — one
 * ungrouped list — rather than a single list under a caption explaining a
 * distinction that has nothing on the other side of it.
 *
 * ⚠️ A PERSONAL CHIP WEARS A HAIRLINE RING, and `LabelChip` itself is
 * untouched. The distinction belongs to this surface — a label chip on a
 * board card, in search or in the drawer is never personal — so the ring is
 * drawn HERE, around the shared chip, rather than added as a variant to a
 * component five other screens draw. {@see MinePersonalChip}.
 *
 * ⚠️ THE VOCABULARY ARRIVES ALREADY FILTERED, NOT FETCHED — a deliberate
 * divergence from `list-fields.js:413-470`, which lazily fetches a row's own
 * board's labels the first time its menu opens (and caches the promise per
 * board for the life of the page, going stale the moment a label is added
 * after load). `props.ts`'s own `MineLabelOption` already carries `space_id`,
 * so `ListHost.tsx` reconstructs the identical per-board set from the page's
 * own `labels` prop with no request at all — `space_id === null ||
 * space_id === row.spaceId`, `label-cell.blade.php:14-17`'s own rule. The
 * lead's call, recorded in the stage-2 map: the wire snapshot IS the port; no
 * fetch is added here to chase a freshness the vanilla menu did not reliably
 * have either.
 *
 * ⚠️ THE MENU STAYS OPEN ACROSS A TOGGLE, unlike `MineInlinePicker`'s
 * single-select. Ticking three labels in one visit is the point of the
 * column — closing after the first would turn "compare and adjust" back into
 * "open the drawer three times," the exact cost the column was built to
 * remove.
 *
 * ⚠️ THE "+" TRIGGER IS ALWAYS VISIBLE, NOT HOVER-REVEALED, WHICH STILL
 * HOLDS — but the reasoning below it predates `Pressable`'s own hover
 * restoration and is now stale on one count, corrected here rather than left
 * to mislead the next reader: `.tasks-label-add`'s ACTUAL rule (app.css:
 * 14887-14905) carries no visibility/opacity reveal at all — it is a plain
 * dashed outline, always drawn, with only a self `:hover { color: var(
 * --ink); border-color: var(--muted); }` on top. There is no ancestor-hover
 * or `:focus-within` gap to reproduce here after all; that concern belonged
 * to a different, since-corrected reading of the rule. The always-on
 * decision itself is unaffected (Blade draws this trigger unconditionally
 * too, gated only on `$canEdit`) — only the self-hover tint was missing, and
 * this batch restores it below.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { LabelChip, type LabelChipShape } from '@piju/ui/components/app/LabelChip';

export interface MineLabelOptionShape {
  id: number;
  name: string;
  color: string | null;
}

export interface MineLabelMenuProps {
  /** The row's own BOARD labels, in the order the wire sent them — chips drawn beside the trigger. */
  labels: LabelChipShape[];
  /**
   * The reader's OWN labels on this row — `mineLabelIds` resolved against
   * `mineLabels`. Drawn after the board chips, each inside a hairline ring.
   * Absent means the reader has put none of their own on this task.
   */
  mineLabels?: LabelChipShape[];
  /** This row's own board's vocabulary, already filtered — see this file's own docblock. */
  options: MineLabelOptionShape[];
  /**
   * The reader's own label vocabulary — `page.mineLabels`, the same set on
   * every row because it belongs to the person rather than to a board.
   * Empty (or absent) draws today's single ungrouped menu.
   */
  mineOptions?: MineLabelOptionShape[];
  /** `app.labels_mine` — the personal group's heading. Only drawn when there are two groups. */
  mineGroupLabel?: string;
  /** `app.labels_board` — the board group's heading. Only drawn when there are two groups. */
  boardGroupLabel?: string;
  /** `app.add_label_short` — the trigger's accessible name. */
  addLabel: string;
  /** The whole new set — BOTH groups, in `options`-then-`mineOptions` order. Never a delta, and never one group alone. */
  onChange: (labelIds: number[]) => void;
  testID?: string;
  /**
   * The panel opened or closed.
   *
   * ⚠️ THE ROW IS RAISED, NOT THE PANEL, and this is how the row is told.
   * Every react-native-web `View` in the list is `position: relative;
   * z-index: 0`, so each row is its own stacking context and a `zIndex: 25`
   * INSIDE one is scoped to it — a later row paints over the panel whatever
   * number it carries. Found in a browser: `elementFromPoint` at the open
   * panel's centre returned the row below it, so the options were not merely
   * hard to read, they could not be clicked. Every suite was green.
   */
  onOpenChange?: (open: boolean) => void;
  /** Text shown when this space offers no labels to pick from. */
  emptyLabel?: string;
}

/**
 * A personal label chip — the shared `LabelChip` inside a hairline ring.
 *
 * ⚠️ EXPORTED, BECAUSE TWO SURFACES DRAW ONE. The editable row draws its
 * personal chips through this menu; a row the reader may NOT edit draws them
 * itself (`MineListRow.tsx`'s read-only label cell), and the two must not be
 * distinguishable by a different ring.
 *
 * ⚠️ A RING AROUND THE CHIP, NOT A SECOND BORDER ON IT. `LabelChip` already
 * draws a 1px border in the label's own colour, and thickening or recolouring
 * it would read as a different LABEL rather than a different OWNER. A dashed
 * outline one pixel out says "this one is yours" without touching the colour
 * the reader chose.
 */
export function MinePersonalChip(props: { label: LabelChipShape; testID?: string }): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    ring: {
      borderRadius: 999,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: tokens.line,
      padding: 1,
    },
  });

  return (
    <View style={styles.ring} testID={props.testID}>
      <LabelChip label={props.label} />
    </View>
  );
}

export function MineLabelMenu(props: MineLabelMenuProps): React.ReactElement {
  const tokens = useTokens();
  const [open, setOpen] = useState(false);
  const mineLabels = props.mineLabels ?? [];
  const mineOptions = props.mineOptions ?? [];
  // ⚠️ BOTH GROUPS, IN ONE SET. A press computes the next whole union off
  // this, so a board label and a personal one toggle through exactly the same
  // arithmetic — which is what lets `onChange` stay one array.
  const onIds = new Set([...props.labels, ...mineLabels].map((label) => label.id));
  // See this file's own docblock: one group draws today's menu unchanged.
  const grouped = mineOptions.length > 0 && props.options.length > 0;
  // `.tasks-label-add:hover` (app.css:14902-14905) — self-only; a Tier A
  // `Text`'s `color` cannot inherit from a hovered ancestor the way the DOM
  // glyph does.
  const [triggerHovered, setTriggerHovered] = useState(false);
  // `.tasks-label-item:hover, :focus-visible` (app.css:6796-6797) — keyed by
  // option, each its own `Pressable` in a `.map()`.
  //
  // ⚠️ GATED ON `!on`, NOT LAYERED AFTER `itemOn`. `.tasks-label-item`
  // carries no `.is-on` background of its own to compete with (only the
  // chosen mark's visibility toggles), so hovering an "on" row shows plain
  // `surface-2` in Blade too — true, but irrelevant to this port, which
  // paints `itemOn` a real `accent-tint` background BEFORE the row is ever
  // hovered. Restating the raw cascade (`itemHover` after `itemOn`, so
  // hover wins) would replace that tint with grey the moment the pointer
  // arrived — a chosen label reading as deselected. Gated the way
  // `FacePicker.tsx`'s `choiceHoveredIcon`/`choiceOn` and `Mast.tsx`'s
  // `iconOnlyBtnHovered`/`actionBtnOn` already are for the identical shape:
  // hover only where there is no "on" tint to lose.
  const [hoveredItemId, setHoveredItemId] = useState<number | null>(null);

  const styles = StyleSheet.create({
    root: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 4,
      position: 'relative',
    },
    trigger: {
      width: 18,
      height: 18,
      borderRadius: 9,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      alignItems: 'center',
      justifyContent: 'center',
    },
    triggerOpen: {
      borderColor: tokens.accent,
      backgroundColor: tokens['accent-tint'],
    },
    triggerGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      color: tokens.faint,
    },
    triggerHover: {
      borderColor: tokens.muted,
    },
    triggerGlyphHover: {
      color: tokens.ink,
    },
    panel: {
      position: 'absolute',
      top: '100%',
      left: 0,
      marginTop: 2,
      zIndex: 25,
      minWidth: 180,
      maxWidth: 260,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      paddingVertical: 4,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.14,
      shadowRadius: 16,
    },
    item: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      paddingVertical: 6,
      paddingHorizontal: 10,
    },
    itemOn: {
      backgroundColor: tokens['accent-tint'],
    },
    itemHover: {
      backgroundColor: tokens['surface-2'],
    },
    checkGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      color: tokens.accent,
    },
    empty: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      color: tokens.muted,
      paddingVertical: 6,
      paddingHorizontal: 10,
    },
    // The two group captions — `.tasks-picker-group` in Blade's own grouped
    // pickers: the words are a heading over the rows beneath, not an option.
    groupHead: {
      fontFamily: tokens['font-sans'],
      fontSize: 10,
      lineHeight: 16,
      fontWeight: 700,
      letterSpacing: 0.4,
      textTransform: 'uppercase',
      color: tokens.faint,
      paddingTop: 6,
      paddingBottom: 2,
      paddingHorizontal: 10,
    },
  });

  const onKeyDown = (event: { key: string }): void => {
    if (event.key === 'Escape' && open) {
      setOpen(false);
      props.onOpenChange?.(false);
    }
  };

  /**
   * One group's rows. The whole-set arithmetic is unchanged from the single
   * list it replaces — see the inline comment inside — except that it is now
   * read off BOTH vocabularies, so toggling a board label cannot drop the
   * reader's personal ones from the set that is sent back.
   */
  const optionRows = (options: MineLabelOptionShape[], personal: boolean): React.ReactElement[] =>
    options.map((option) => {
      const on = onIds.has(option.id);

      return (
        <Pressable
          key={option.id}
          role="menuitemcheckbox"
          accessibilityLabel={option.name}
          accessibilityState={{ checked: on }}
          onKeyDown={onKeyDown}
          onPress={() => {
            // ⚠️ COMPUTED FROM THE VOCABULARIES' OWN ORDER, NOT FROM
            // WHATEVER ORDER THE ROW HAPPENED TO CARRY THEM IN — matching
            // `chosenLabels()`'s own read of the menu it is built from
            // (`list-fields.js:46-54`) rather than the cell's chips.
            const nextIds = new Set(onIds);

            if (on) nextIds.delete(option.id);
            else nextIds.add(option.id);

            // ⚠️ BOTH GROUPS, ALWAYS. `onChange` is the whole union and the
            // caller splits it; sending one group's half would read as
            // "clear every label of the other kind".
            const next = [...props.options, ...mineOptions].filter((each) => nextIds.has(each.id)).map((each) => each.id);

            props.onChange(next);
          }}
          onHoverIn={() => setHoveredItemId(option.id)}
          onHoverOut={() => setHoveredItemId((was) => (was === option.id ? null : was))}
          style={[styles.item, hoveredItemId === option.id && !on && styles.itemHover, on && styles.itemOn]}
          testID={props.testID === undefined ? undefined : `${props.testID}-option-${option.id}`}
        >
          {personal ? <MinePersonalChip label={option} /> : <LabelChip label={option} />}
          {on && <Text style={styles.checkGlyph}>✓</Text>}
        </Pressable>
      );
    });

  return (
    <View style={styles.root} testID={props.testID}>
      {props.labels.map((label) => (
        <LabelChip key={label.id} label={label} testID={props.testID === undefined ? undefined : `${props.testID}-chip-${label.id}`} />
      ))}

      {/* ⚠️ AFTER THE BOARD CHIPS, NOT INTERLEAVED. The reader's own labels
          are a second fact about the row, and keeping them in their own run
          is what makes the ring read as a group rather than as a per-chip
          state. */}
      {mineLabels.map((label) => (
        <MinePersonalChip key={label.id} label={label} testID={props.testID === undefined ? undefined : `${props.testID}-mine-chip-${label.id}`} />
      ))}

      <Pressable
        role="button"
        accessibilityLabel={props.addLabel}
        accessibilityState={{ expanded: open }}
        onPress={() =>
          setOpen((was) => {
            props.onOpenChange?.(!was);

            return !was;
          })
        }
        onKeyDown={onKeyDown}
        onHoverIn={() => setTriggerHovered(true)}
        onHoverOut={() => setTriggerHovered(false)}
        style={[styles.trigger, open && styles.triggerOpen, triggerHovered && styles.triggerHover]}
        testID={props.testID === undefined ? undefined : `${props.testID}-trigger`}
      >
        <Text style={[styles.triggerGlyph, triggerHovered && styles.triggerGlyphHover]}>+</Text>
      </Pressable>

      {open && (
        <View role="menu" accessibilityLabel={props.addLabel} style={styles.panel} testID={props.testID === undefined ? undefined : `${props.testID}-panel`}>
          {props.options.length === 0 && mineOptions.length === 0 ? (
            <Text style={styles.empty} testID={props.testID === undefined ? undefined : `${props.testID}-empty`}>
              {props.emptyLabel ?? 'No labels available in this space'}
            </Text>
          ) : (
            <>
              {grouped && props.boardGroupLabel !== undefined && (
                <Text style={styles.groupHead} testID={props.testID === undefined ? undefined : `${props.testID}-group-board`}>
                  {props.boardGroupLabel}
                </Text>
              )}
              {optionRows(props.options, false)}
              {grouped && props.mineGroupLabel !== undefined && (
                <Text style={styles.groupHead} testID={props.testID === undefined ? undefined : `${props.testID}-group-mine`}>
                  {props.mineGroupLabel}
                </Text>
              )}
              {optionRows(mineOptions, true)}
            </>
          )}
        </View>
      )}
    </View>
  );
}
