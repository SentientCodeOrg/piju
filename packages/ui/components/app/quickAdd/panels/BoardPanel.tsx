/**
 * Quick add's destination panel — the Tier A twin of
 * `resources/views/app/partials/quick-add-pick.blade.php`'s `board` branch
 * (`:53-77`) and `web/quickAdd/box.ts`'s `drawBoardRows()` (`:2769`),
 * `panelRow()` (`:2727`) and `nameCollisions()` (`:3820`).
 *
 * ⚠️ TIER A: PROPS AND CALLBACKS, NOTHING ELSE. No DOM, no `window`, no
 * `document`, no transport. `quickAddView.ts`'s `BoardPanelProps` is the
 * contract this file draws from; read it before this one.
 *
 * ⚠️ THIS DRAWS ONLY THE `@if ($name === 'board')` BRANCH — the filter
 * field, the rows and the no-match paragraph. The shared chrome around every
 * one of the five picks (`.tasks-qa-pick-wrap`, the pill, `.tasks-qa-panel`'s
 * own `role="group"` / `aria-label` / floating position / scroll) is that
 * partial's OWN markup, common to all five, and belongs to whatever composes
 * the five panels — not to any one of them.
 *
 * ⚠️ ROUND 4b-ii, FINDING 1, AND THE PART OF IT THAT LANDED HERE: THE FILTER
 * IS OUTSIDE THE SCROLLER, AND THE ROWS ARE INSIDE IT. `QuickAddBox.tsx`'s
 * `styles.panel` gained `overflowY: 'auto'` to match `app-quick-add.css:
 * 552-566` (that file was deleted in round 6, 2026-09-18; the line range is
 * history), which was right on its own — measured against a real 16-board
 * list in a real browser, the last row's bottom edge sat 208px past the
 * panel's own bottom edge, because a `maxHeight` with no `overflow` clips
 * nothing. But the Blade pinned the field over that scroller with
 * `.tasks-qa-panel-filter { position: sticky; top: 0; }` and `position:
 * 'sticky'` is a hard refusal in `@piju/ui`'s `StyleSheet.create`
 * (`REFUSED_VALUES`, `TierAStaysPortableTest`), so the fix for the scroll
 * cost the filter its pinning: the field scrolled away at the eighth board,
 * on exactly the lists it exists for.
 *
 * ⚠️ THE ANSWER IS STRUCTURAL AND THE REFUSAL STAYS. React Native genuinely
 * has no sticky, so lifting the refusal would be trading a real portability
 * statement for one screen's convenience. What a sticky element BUYS here is
 * "in the box, above the rows, not scrolled" — and a field that is not inside
 * the scroller at all has that by construction. So this component is now two
 * regions: the filter in plain flow, and a `ScrollView` under it holding the
 * rows and the no-match line. Only the second one scrolls.
 *
 * ⚠️ AND IT DROPS A SECOND REFUSED PROPERTY ON THE WAY OUT. The Blade's rule
 * carried `box-shadow: 0 -.55rem 0 0 var(--surface)` for one reason, stated
 * in its own comment: sticky at `top: 0` sticks to the PADDING box, so
 * without a painted strip the rows showed through the panel's own half-rem of
 * top padding as they passed under the field. With the field outside the
 * scroller nothing ever passes under it, so there is nothing to paint over —
 * and `boxShadow` is refused in Tier A too (`REFUSED`, "use shadowColor /
 * shadowOffset / …"). One structure answers both.
 *
 * ⚠️ THE SCROLLER SHRINKS, IT DOES NOT SET A HEIGHT. `ScrollView`'s own base
 * style is `flexGrow: 1, flexShrink: 1` (react-native-web's `commonStyle`),
 * which would make a two-board panel as tall as a forty-board one; `flexGrow:
 * 0` with `flexShrink: 1` and `minHeight: 0` instead lets it take its content
 * height and be squeezed by the panel's own `maxHeight` when the content is
 * longer. No number is copied from `QuickAddBox.tsx` into this file — which
 * matters, because the cap there was `min(66vh, 470px)` in the Blade and a
 * hard-coded twin here would be wrong on every short laptop screen.
 *
 * ⚠️ A SCROLL BOX CLIPS AND CAPTURES WHAT IS INSIDE IT, so what went into the
 * new one was checked rather than assumed: there is no `position: 'absolute'`,
 * `'fixed'` or `'sticky'` descendant anywhere in this component's output, and
 * no popup — every row is plain flow.
 *
 * ⚠️ `groups` ARRIVES UNFILTERED. `groupBoards()` takes a `preferred`
 * workspace id this panel is never handed — `BoardPanelProps` carries no
 * such prop — so the caller builds `groups` once from the WHOLE writable
 * list (`groupBoards(state.boards, preferred)`) and this file narrows it on
 * every keystroke with `filterBoards`, applied inside each already-formed
 * group. That produces the identical set and order `drawBoardRows()` got
 * from filtering first and grouping after: filtering never moves a board out
 * of the group its own workspace put it in, and an emptied group simply
 * draws no heading — the same outcome `groupBoards` would recompute from
 * scratch on the narrowed list.
 *
 * ⚠️ THE FILTER FIELD HIDES BELOW `BOARD_FILTER_FROM` BOARDS (`box.ts:316`,
 * = 8), COUNTED BEFORE FILTERING (the reader's own typing narrowing the list
 * to three rows must not make the field that did it vanish).
 *
 * ⚠️ ROUND 4b-ii, FINDING 2, HALF OF IT: THE FIELD FOCUSES ITSELF ON MOUNT,
 * WHICH IS EVERY OPEN. `box.ts:2710`'s own `showPanel()` called
 * `boardFilter.focus()` after painting, guarded on the identical condition
 * this file already draws the field under — visible, i.e. `name === 'board'`
 * AND at or above `BOARD_FILTER_FROM`. `QuickAddBox.tsx` renders this whole
 * component behind `{props.panel === 'board' && (<BoardPanel …/>)}`, so a
 * fresh `BoardPanel` — and a fresh filter field under it — is mounted on
 * every open; `autoFocus` (react-native-web's own, already read from
 * `TextInputProps`) fires on exactly that mount, the same "mount it focused"
 * idiom `ChoiceEditor.tsx`'s own docblock uses rather than an imperative
 * call. No `ref` is needed and none is taken — see `FieldInput`'s own
 * docblock on why one does not leave this file.
 *
 * ⚠️ THE OTHER HALF — THE STALE TERM — WAS NEVER THIS FILE'S TO FIX, AND IT
 * LANDED WHERE IT BELONGED. `filter` arrives as a prop and `boardFilter`/
 * `setBoardFilter` is `QuickAddBox.tsx`'s own state. The field below is
 * UNCONTROLLED (`defaultValue`, per `@piju/ui`'s own `TextInput` — see its
 * "UNCONTROLLED ONLY" docblock), so it reads its start value once, at mount,
 * from whatever `props.filter` already holds; the reset to `''` therefore has
 * to happen in that file, during the render that first shows the panel, or a
 * remount here paints the stale term and then keeps it. It does, now.
 *
 * ⚠️ `nameCollisions()` DID NOT COME ACROSS to `quickAddCalc.ts` — it is
 * `box.ts`'s own private helper, not among the pure functions this round
 * carried forward, so it is ported here verbatim rather than invented:
 * keyed by `name + workspace`, appending `#(spaceId || id)` ONLY where two
 * rows collide on both (`box.ts:3820-3842`).
 *
 * ⚠️ `icon` IS THE CONTRACT'S OWN, AND IT IS REQUIRED — `quickAddView.ts`
 * carries `QuickAddIcon` on this interface, on its four siblings and on
 * `QuickAddBoxProps`. An earlier draft of that file carried no icon channel
 * at all and three batches each invented one, this file among them: an
 * OPTIONAL `icon` with a plain-text `✓` behind it, which is a component that
 * draws a stand-in in production where the reader's only evidence anything is
 * wrong is a tick that looks slightly off. `testID` alone is still this
 * file's own addition.
 */

import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from '@piju/ui';

import { FieldInput } from '@piju/ui/components/FieldInput';
import { useTokens } from '@piju/ui/tokens';
import { filterBoards } from '../quickAddCalc';
import type { Board, Group } from '../quickAddSpec';
import type { BoardPanelProps as BoardPanelSpecProps } from '../quickAddView';

/** `box.ts:316` — below this many writable boards, the filter field stays out of the way. */
const BOARD_FILTER_FROM = 8;

export interface BoardPanelProps extends BoardPanelSpecProps {
  /** Not part of `quickAddView.ts`'s contract, and nothing on screen reads it. */
  testID?: string;
  /** False on a phone chooser, where the keyboard would cover the list it narrows. Default true. */
  autoFocus?: boolean;
}

interface Row {
  board: Board;
  hint: string | null;
}

/**
 * `box.ts`'s own `nameCollisions()`, ported verbatim (`:3820-3842`): a
 * `#id` appended ONLY where two rows share both a name and a workspace.
 * Mutates `rows` in place, exactly as the original did.
 */
function markCollisions(rows: Row[]): void {
  const seen: Record<string, number> = {};
  // ⚠️ `\u0000` AS AN ESCAPE, NEVER AS A LITERAL BYTE. `box.ts:3826` wrote
  // it this way and so must this: a real NUL in a source file makes every
  // tool that reads the tree treat this module as binary — `grep` reports
  // "Binary file … matches" and prints nothing, which is how this one was
  // found rather than by anything failing.
  const keyOf = (row: Row): string => row.board.name + '\u0000' + (row.board.workspace || '');

  rows.forEach((row) => {
    seen[keyOf(row)] = (seen[keyOf(row)] || 0) + 1;
  });

  rows.forEach((row) => {
    const number = row.board.spaceId || row.board.id;

    if (seen[keyOf(row)] > 1 && number) {
      row.hint = row.hint ? row.hint + ' · #' + number : '#' + number;
    }
  });
}

export function BoardPanel(props: BoardPanelProps): React.ReactElement {
  const tokens = useTokens();
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);

  const id = (suffix: string): string | undefined =>
    props.testID === undefined ? undefined : `${props.testID}-${suffix}`;

  const styles = StyleSheet.create({
    // ⚠️ IT SHRINKS, SO THE SCROLLER BELOW CAN. `QuickAddBox.tsx`'s
    // `styles.panel` caps the whole panel's height; a `View` is `flexShrink:
    // 0` by default (react-native-web's own reset, and React Native's), so
    // without this the root would hold its full content height, the cap would
    // have nothing to squeeze, and the scroller inside it would never be
    // shorter than its own rows.
    //
    // ⚠️ AND THE FAILURE IS NOT "THE ROWS OVERFLOW AGAIN" — IT IS THE WHOLE
    // FIX INVERTED, measured in real Chrome on 2026-09-18 with these two
    // properties taken out. The cap above carries `overflowY: 'auto'`, so an
    // unsqueezable root does not spill: it makes the PANEL the scroller
    // (`scrollHeight` 1493 over a 468 client at 40 boards, `scrollTop` 1025
    // under the wheel) while this file's own `ScrollView` never scrolls at
    // all — and the field, which is inside that panel, rides up out of it
    // with everything else (top 180.3px → -844.8px). Intact, the panel's
    // `scrollHeight` equals its `clientHeight` and its `scrollTop` never
    // leaves 0. Both suites are green either way; `BoardPanel.test.tsx`'s
    // "lets the cap above squeeze it" is the guard that is not.
    root: {
      flexShrink: 1,
      minHeight: 0,
    },
    filter: {
      width: '100%',
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 9,
      backgroundColor: tokens.surface,
      color: tokens.ink,
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 15,
      paddingBlock: 5.6,
      paddingInline: 9.6,
      marginBottom: 5.6,
    },
    // ⚠️ `flexGrow: 0` UNDOES `ScrollView`'s OWN BASE STYLE, which is
    // `flexGrow: 1, flexShrink: 1` — see this file's top docblock. Left alone
    // it would stretch a two-board panel to the full cap, a tall empty box
    // under two rows.
    scroll: {
      flexGrow: 0,
      flexShrink: 1,
      minHeight: 0,
    },
    rows: {
      flexDirection: 'column',
      gap: 1.6,
    },
    group: {
      paddingTop: 6.4,
      paddingInline: 8,
      paddingBottom: 2.4,
      fontFamily: tokens['font-sans'],
      fontSize: 10.56,
      fontWeight: 700,
      letterSpacing: 0.42,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    groupFirst: {
      paddingTop: 1.6,
    },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8.8,
      width: '100%',
      paddingBlock: 7.2,
      paddingInline: 8.8,
      borderRadius: 9,
    },
    optionHovered: {
      backgroundColor: tokens['accent-tint'],
    },
    optionText: {
      flexShrink: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      color: tokens['ink-soft'],
    },
    optionTextLit: {
      color: tokens.ink,
    },
    optionTextOn: {
      color: tokens.ink,
      fontWeight: 600,
    },
    hint: {
      marginLeft: 'auto',
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17.76,
      fontWeight: 600,
      color: tokens.faint,
    },
    check: {
      marginLeft: 8,
      fontFamily: tokens['font-sans'],
      fontSize: 10.75,
      color: tokens.forest,
      opacity: 0,
    },
    checkOn: {
      opacity: 1,
    },
    empty: {
      margin: 0,
      paddingBlock: 4.8,
      paddingInline: 6.4,
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      color: tokens.muted,
    },
  });

  const totalBoards = props.groups.reduce((sum, group) => sum + group.boards.length, 0);

  const visibleGroups: Array<{ group: Group<Board>; rows: Row[] }> = props.groups.map((group) => ({
    group,
    rows: filterBoards(group.boards, props.filter).map((board) => ({ board, hint: null })),
  }));

  const allRows = visibleGroups.reduce<Row[]>((flat, entry) => flat.concat(entry.rows), []);

  markCollisions(allRows);

  // `markCollisions` mutated the flat list; the per-group `rows` arrays
  // above hold the same `Row` objects, so the hints are already in place.
  const shownCount = allRows.length;
  let firstGroupDrawn = false;

  return (
    <View testID={props.testID} style={styles.root}>
      {/* ⚠️ OUTSIDE THE SCROLLER, IN PLAIN FLOW — this file's own top
          docblock, "FINDING 1". The Blade pinned this field over a scrolling
          panel with `position: sticky`, which Tier A refuses and React Native
          does not have; a field that is not in the scroller needs no pinning.
          Everything that scrolls is below. */}
      {totalBoards >= BOARD_FILTER_FROM && (
        <FieldInput
          style={styles.filter}
          accessibilityLabel={props.labels.pickFilter}
          placeholder={props.labels.pickFilter}
          placeholderTextColor={tokens.faint}
          defaultValue={props.filter}
          autoComplete="off"
          spellCheck={false}
          // `box.ts:2710` — focused after the paint that shows this field,
          // and only then; see this file's own top docblock, "FINDING 2".
          autoFocus={props.autoFocus ?? true}
          onChangeText={props.onChangeFilter}
          testID={id('filter')}
        />
      )}

      <ScrollView style={styles.scroll} testID={id('scroll')}>
        <View style={styles.rows} testID={id('rows')}>
          {visibleGroups.map(({ group, rows }) => {
            if (rows.length === 0) {
              return null;
            }

            const isFirst = !firstGroupDrawn;

            firstGroupDrawn = true;

            return (
              <React.Fragment key={group.key}>
                {group.name !== '' && (
                  <Text
                    style={[styles.group, isFirst && styles.groupFirst]}
                    testID={id(`group-${group.key === '' ? 'personal' : group.key}`)}
                  >
                    {group.name}
                  </Text>
                )}

                {rows.map(({ board, hint }) => {
                  const on = props.chosen !== null && String(props.chosen.id) === String(board.id);
                  const key = String(board.id);
                  const hovered = hoveredId === key;

                  return (
                    <Pressable
                      key={key}
                      role="button"
                      aria-pressed={on}
                      onPress={() => props.onPick(board)}
                      onHoverIn={() => setHoveredId(key)}
                      onHoverOut={() => setHoveredId((current) => (current === key ? null : current))}
                      style={[styles.option, hovered && styles.optionHovered]}
                      testID={id(`row-${key}`)}
                    >
                      <Text
                        numberOfLines={1}
                        style={[styles.optionText, hovered && styles.optionTextLit, on && styles.optionTextOn]}
                      >
                        {board.name}
                      </Text>

                      {hint !== null && (
                        <Text style={styles.hint} testID={id(`row-${key}-hint`)}>
                          {hint}
                        </Text>
                      )}

                      <Text style={[styles.check, on && styles.checkOn]} aria-hidden>
                        {props.icon('fas fa-check')}
                      </Text>
                    </Pressable>
                  );
                })}
              </React.Fragment>
            );
          })}
        </View>

        {/* ⚠️ INSIDE THE SCROLLER TOO, THOUGH IT NEVER NEEDS TO SCROLL. It is
            what the rows become when the filter matches nothing, so it sits
            where they sat: below the field, in the region the field does not
            move with. */}
        {shownCount === 0 && (
          <Text style={styles.empty} testID={id('empty')}>
            {props.labels.boardNoMatch}
          </Text>
        )}
      </ScrollView>
    </View>
  );
}
