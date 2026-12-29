/**
 * The kanban board itself — the Tier A twin of `board.blade.php:331-690`'s
 * `<div class="tasks-board-scroll tasks-board-scope">` wrapping
 * `<div id="tasks-board" class="tasks-board">`. Composes every
 * `MineBoardColumn.tsx`, the optional "Assigned to me" column, and the
 * optional "+ Add section" column, in Blade's own order
 * (`board.blade.php:357-688`): sections/buckets first, the assigned arm
 * second, the add-section stub last.
 *
 * ⚠️ PROPS AND CALLBACKS ONLY — NO TRANSPORT, NO `window`, NO INERTIA. Every
 * string this file draws arrives pre-resolved (`chrome: MineBoardChrome`,
 * per-column `wipTooltip`); every column's own data (`columns`, `assigned`)
 * arrives already composed from the wire — `resources/js/web/app/mine/
 * BoardHost.tsx` (batch B) is where `byArea`/`laneOrder`/`sections` become
 * the array this file maps over. This file never reads `MineBoardProps`
 * directly.
 *
 * ⚠️ THE BOARD IS THE ONE THING ON THE PAGE THAT SCROLLS SIDEWAYS —
 * `app-shell.css:145-149`: "A kanban whose columns scroll vertically inside
 * a pane that ALSO scrolls vertically is two nested scrollbars answering the
 * same gesture. So on the board the pane stops scrolling and hands both axes
 * to the board: horizontal on the strip, vertical inside each column."
 * `.tasks-board-scroll` therefore becomes a HORIZONTAL `<ScrollView>` —
 * `MineListView.tsx`'s own precedent for the identical shape
 * (`<ScrollView horizontal>` over its own `.tasks-table-scroll`) — rather
 * than a `View` with an `overflowX` style RN has no route to at all. Each
 * column's OWN vertical scroll (`.tasks-dropzone`/`.tasks-column-fixed`) is
 * `MineBoardColumn.tsx`'s job, a second, nested `<ScrollView>` there.
 *
 * ⚠️ `.tasks-column`, THE COLUMN WIDTH, NEVER REFLOWS — `app.css:207-209`,
 * no `@media` override anywhere, confirmed against the stage 3 markup
 * explorer's own reading: "the board scrolls sideways at every width, phone
 * included — there is no responsive reflow." This file draws one shape
 * regardless of `pointerIsCoarse`; only the grip/tools/count REVEAL differs
 * by pointer, inside `MineBoardColumn.tsx`.
 *
 * ⚠️ A FULLY EMPTY `#tasks-board` IS A REAL STATE, NOT A BUG TO PAPER OVER —
 * the markup explorer's own finding: a NON-section `?group=` with zero
 * matching tasks draws `columns: []`, no assigned arm (gated on section
 * grouping) and no add-section stub (same gate) — "a blank area, no
 * message, no call to action." This file invents no fallback text for it;
 * `columns.map(...)` over an empty array, with both trailing columns gated
 * off, already produces exactly that.
 *
 * ⚠️ `data-details` / `data-details-other` / `data-menu-offers` LIVE ON THE
 * SCROLL CONTAINER, NOT ON THE INNER `#tasks-board` — `board.blade.php:
 * 331-333`: "`.tasks-board-scope` IS WHAT A CARD'S FACTS ARE GATED ON, and it
 * is the scroller itself rather than a wrapper of its own: an extra box
 * between the shell and the columns is an extra thing that can scroll."
 * `data-menu-offers` copies `:353`'s own rule verbatim: `'ranks'`, plus a
 * trailing `' place'` only when the caller says cards may be manually
 * reordered right now (`menuOffersPlace`, the caller's own `$mayDrag &&
 * $canEdit`).
 *
 * ⚠️ THE READER'S OWN "CARD DETAILS" TOGGLE STILL HAS NO STYLESHEET TO LAND
 * ON — see `MineCard.tsx`'s own top docblock for the full account: Tier A's
 * primitives expose no `className`, so the existing `app.css` rules (keyed
 * on `.tasks-board-scope`/`.tasks-card`) cannot reach anything this batch
 * renders. `data-details`/`data-details-other` are written here regardless,
 * exactly as Blade writes them, so a future attribute-only CSS rule needs no
 * change on this side to start working.
 *
 * ⚠️ `chrome`'S TYPE IS IMPORTED FROM `./MineBoardColumn`, NOT FROM
 * `web/app/mine/props.ts` — stage 3's fix round, L8.
 * `TierAStaysPortableTest.php:199` refuses any relative import containing
 * `/web/` from a Tier A file, `import type` included: the test greps
 * source, and being erased before a byte of JavaScript exists does not
 * help. This file used to import the real `MineBoardChrome` and the suite
 * was RED over it. `MineBoardColumnChrome` (declared in `MineBoardColumn.
 * tsx`, this file's own sibling) is the fix — a LOCAL, structural copy of
 * the eleven keys these two files between them actually read, following
 * `MineBoardDetails.tsx`'s own three chrome-shaped locals and
 * `MineColumnHead.tsx`'s own `MineColumn`. Imported from `MineBoardColumn`
 * rather than declared a second time here, because the SAME value flows
 * through both: this file reads only `addSection` of it directly but
 * forwards the whole object, unchanged, to every column it renders.
 *
 * ⚠️ `openMenuColumnKey` IS THE FIX FOR N5 — the column ⋯ menu painting
 * behind its own cards and behind the next column. See `MineBoardColumn.
 * tsx`'s own top docblock for the full mechanics (two separate z-index
 * raises, one local to the column and one owned here) and
 * `MineListView.tsx:257,463,480,501-504` for the precedent this copies:
 * "keeps the open-menu identity in the VIEW." Composed with, never
 * replacing, the caller's own `onMenuOpenChange` — a host that also wants
 * to hear the open/close (there is none as of this round, but the prop
 * predates it and costs nothing to keep answering) still can.
 *
 * ⚠️ `onToggleDone` IS REQUIRED, MATCHING `onOpenTask`/`onRowMenu` — an
 * absent callback on an unconditionally-wired control is a control that
 * silently no-ops, the exact defect this round's C7 and N15 both name.
 * Threaded to every column AND to the assigned arm's own cards, which draw
 * through `MineCard` directly here rather than through `MineBoardColumn`.
 */

import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { MineBoardColumn, type MineBoardColumnChrome, type MineBoardColumnShape } from './MineBoardColumn';
import { MineCard, type MineCardTask, type MineCardVocabulary } from './MineCard';

/** One entry of `columns` — a column's own shape plus what only the caller (fed by the wire) can resolve. */
export interface MineBoardViewColumn {
  column: MineBoardColumnShape;
  tasks: MineCardTask[];
  /** `$lanePutAway` — see `MineBoardColumn.tsx`'s own docblock: the column stays mounted regardless. */
  putAway: boolean;
  /** Re-derived by the caller on every render — see `MineColumnMenu.tsx`'s own docblock. */
  hideDisabled: boolean;
  /** `wip_within`/`wip_over`, already formatted, or `null` with no limit. Not part of `chrome` — see `MineBoardColumn.tsx`'s own docblock. */
  wipTooltip: string | null;
  /** False: no add controls on this column — a host that cannot create here. Absent is true. */
  canAdd?: boolean;
}

/** `$assignedGroup` — `board.blade.php:642-671`. Work assigned to the reader on boards they do not arrange from here. */
export interface MineBoardAssigned {
  /** `assignedSummary.label`, NOT `assignedGroup.label` — that key does not exist on the wire; see `props.ts`'s own docblock on `MineAssignedSummary`. */
  label: string;
  tasks: MineCardTask[];
}

export interface MineBoardViewProps {
  /** In `sections` order under section grouping, or `laneOrder` under any other — see the stage 3 contract's own §2.4/§4.2. This file draws them in array order and asks no question about how that order was decided. */
  columns: MineBoardViewColumn[];
  /**
   * `null` draws no assigned column at all. Gated a SECOND time inside this
   * file (`isSectionGrouping && assigned.tasks.length > 0`) rather than
   * trusted from the caller alone, so a gate test can flip one fixture field
   * and assert absence without also having to remember to null out this prop
   * — see `board.blade.php:642`'s own two-part `@if`.
   */
  assigned: MineBoardAssigned | null;
  /** The `?group=` key; a card does not repeat the fact its lane already names. */
  groupedBy?: string;
  /** `$grouping->isSection()` — gates the assigned column AND the add-section stub. */
  isSectionGrouping: boolean;
  /** `$canEdit` — the page-wide fallback; gates the add-section stub together with `isSectionGrouping`. */
  canEdit: boolean;
  /** `$mayMoveColumns` — passed straight through to every `MineBoardColumn`. */
  mayMoveColumns: boolean;
  pointerIsCoarse?: boolean;
  /**
   * False: no rename field, no column ⋯ menu and no "+ Add section" — a host
   * that cannot write sections or lane preferences yet (the desktop). Absent
   * is true.
   */
  columnTools?: boolean;

  /** `$boardDetails` — the reader's own chosen details, for `data-details`. */
  details: string[];
  /** `array_diff($boardDetails, $boardDetailChoices)` — for `data-details-other`. */
  detailsOther: string[];
  /** `$mayDrag && $canEdit` — `board.blade.php:353`'s own rule for whether `data-menu-offers` carries `' place'`. */
  menuOffersPlace: boolean;

  /** `MineScreen::boardChrome()` — see this file's own top docblock on why the TYPE is imported from `./MineBoardColumn` rather than from `web/app/mine/props.ts`. */
  chrome: MineBoardColumnChrome;
  /** `app.js.section_description` — see `MineBoardColumn.tsx`'s own identical prop. */
  descriptionLabel: string;
  cardVocabulary: MineCardVocabulary;
  icon: (glyph: string) => React.ReactNode;

  /** Presses a column's own composer — the head `+` or the foot button, whichever was pressed; both name the same column. */
  onAddTask: (column: MineBoardColumnShape) => void;
  onRenameCommit: (column: MineBoardColumnShape, name: string) => void;
  onRenameCancel: (column: MineBoardColumnShape) => void;
  onMoveLeft: (column: MineBoardColumnShape) => void;
  onMoveRight: (column: MineBoardColumnShape) => void;
  /** Keyed by `hideKey`, never by `column.id` — see `MineColumnMenu.tsx`'s own docblock on why `''` (the unsectioned bucket) is a real key here. */
  onHide: (hideKey: string) => void;
  /** A host that also wants to hear a column's menu open/close — composed with, never replacing, this file's OWN `openMenuColumnKey` bookkeeping (see this file's own top docblock on N5). */
  onMenuOpenChange?: (hideKey: string, open: boolean) => void;
  /**
   * `canEdit && isSectionGrouping` gates the BUTTON (`board.blade.php:682`),
   * and that gate has nothing to do with whether a handler exists — Blade
   * has no such concept. Required, not optional, matching `onOpenTask`/
   * `onRowMenu`: C7 found the previous optional shape drawing a live button
   * that silently no-opped whenever a caller forgot to wire it, exactly the
   * failure `onRowMenu`'s own docblock on `MineCard.tsx` already refuses.
   */
  onAddSection: () => void;
  renderComposer?: (column: MineBoardColumnShape) => React.ReactNode;
  composerBeforeId?: number | null;
  sectionComposer?: React.ReactNode;
  /** An `EmptyState`, drawn above the columns while no column holds a card. */
  empty?: React.ReactNode;

  onOpenTask: (id: number) => void;
  onRowMenu: (id: number) => void;
  /** The completion checkbox was pressed — required; see `MineCard.tsx`'s own top docblock (N15). Reaches both the columns' own cards (via `MineBoardColumn`) and the assigned arm's, which this file draws directly. */
  onToggleDone: (id: number) => void;
  renderSourceLink?: (url: string) => React.ReactNode;

  testID?: string;
}

const GLYPH = {
  plus: 'fas fa-plus',
};

export function MineBoardView(props: MineBoardViewProps): React.ReactElement {
  const tokens = useTokens();
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  const showAssigned = props.isSectionGrouping && props.assigned !== null && props.assigned.tasks.length > 0;
  const showAddSection = props.canEdit && props.isSectionGrouping && props.columnTools !== false;

  const [assignedHovered, setAssignedHovered] = useState(false);
  // `.tasks-add-section:hover` (app.css:14997-15001) — the button's `color`
  // is real-DOM-inherited onto its icon and label in Blade; local state
  // (rather than only the `Pressable`'s own callback) so both `Text`
  // children can restate it too.
  const [addSectionHovered, setAddSectionHovered] = useState(false);
  /** N5 — which column's `⋯` menu is open, if any. See this file's own top docblock and `MineBoardColumn.tsx`'s. */
  const [openMenuColumnKey, setOpenMenuColumnKey] = useState<string | null>(null);
  const movableKeys = props.columns
    .filter((entry) => !entry.putAway && entry.column.id !== null && entry.column.id !== '')
    .map((entry) => entry.column.hideKey);

  const styles = StyleSheet.create({
    // `.tasks-board-scroll` (app.css:190-195, overridden `body.app`-scoped at
    // app-shell.css:150-186 for the actual page chrome — outside this file's
    // own scope, which draws only the scroller and its children).
    scroll: {
      flexGrow: 1,
      flexShrink: 1,
    },
    // `.tasks-board` (app.css:197-203).
    board: {
      flexDirection: 'row',
      alignItems: 'stretch',
      gap: 13.6,
      paddingTop: 16,
    },
    // `.tasks-column--assigned` (app.css:4325-4330).
    assignedColumn: {
      width: 300,
      flexShrink: 0,
      flexDirection: 'column',
      backgroundColor: tokens['surface-2'],
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: tokens['line-strong'],
      borderRadius: 14,
    },
    assignedHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7.2,
      paddingTop: 12.8,
      paddingRight: 14.4,
      paddingBottom: 8.8,
      paddingLeft: 14.4,
    },
    assignedName: {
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
    assignedCount: {
      marginLeft: 'auto',
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 15.23,
      fontWeight: 800,
      color: tokens.muted,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 999,
      paddingVertical: 0.8,
      paddingHorizontal: 5.6,
    },
    assignedCountHidden: {
      opacity: 0,
    },
    // `.tasks-column-fixed` (app.css:4341-4353).
    assignedCards: {
      flexGrow: 1,
      flexShrink: 1,
      paddingHorizontal: 8,
      paddingBottom: 4,
    },
    assignedCardsContent: {
      gap: 8,
      paddingBottom: 4,
    },
    // `.tasks-column--new` (app.css:14514-14523).
    newColumn: {
      width: 190,
      flexShrink: 0,
      alignSelf: 'flex-start',
    },
    // `.tasks-add-section` (app.css:14490-14507).
    addSection: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6.4,
      paddingVertical: 7.2,
      paddingHorizontal: 12.8,
      borderRadius: 9,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: tokens['line-strong'],
    },
    addSectionHover: {
      borderColor: tokens.accent,
      backgroundColor: tokens['accent-tint'],
    },
    addSectionGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.32,
      lineHeight: 17.25,
      color: tokens.muted,
    },
    addSectionGlyphHover: {
      color: tokens['accent-deep'],
    },
    addSectionLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.32,
      lineHeight: 17.25,
      fontWeight: 700,
      color: tokens.muted,
    },
    addSectionLabelHover: {
      color: tokens['accent-deep'],
    },
  });

  const scroller = (
    <ScrollView
      horizontal
      style={styles.scroll}
      dataSet={{
        mineBoardScope: '',
        details: props.details.join(' '),
        // The lane already says it — `shared/mine.css` hides that fact on every card.
        groupedBy: props.groupedBy ?? '',
        detailsOther: props.detailsOther.join(' '),
        menuOffers: props.menuOffersPlace ? 'ranks place' : 'ranks',
      }}
      testID={props.testID}
    >
      <View id="tasks-board" style={styles.board} testID={part('board')}>
        {props.columns.map((entry, index) => (
          <MineBoardColumn
            key={entry.column.hideKey}
            column={entry.column}
            tasks={entry.tasks}
            index={index}
            putAway={entry.putAway}
            canEdit={props.canEdit}
            mayMoveColumns={props.mayMoveColumns}
            columnTools={props.columnTools}
            canAdd={entry.canAdd}
            pointerIsCoarse={props.pointerIsCoarse}
            chrome={props.chrome}
            descriptionLabel={props.descriptionLabel}
            wipTooltip={entry.wipTooltip}
            cardVocabulary={props.cardVocabulary}
            icon={props.icon}
            onAddTask={() => props.onAddTask(entry.column)}
            composer={props.renderComposer?.(entry.column)}
            composerBeforeId={props.composerBeforeId}
            onRenameCommit={(name) => props.onRenameCommit(entry.column, name)}
            onRenameCancel={() => props.onRenameCancel(entry.column)}
            onMoveLeft={() => props.onMoveLeft(entry.column)}
            onMoveRight={() => props.onMoveRight(entry.column)}
            canMoveLeft={movableKeys.indexOf(entry.column.hideKey) > 0}
            canMoveRight={movableKeys.indexOf(entry.column.hideKey) >= 0 && movableKeys.indexOf(entry.column.hideKey) < movableKeys.length - 1}
            hideDisabled={entry.hideDisabled}
            onHide={() => props.onHide(entry.column.hideKey)}
            // N5 — this file owns which column is raised, composing with
            // (never replacing) whatever the caller also wants to hear. See
            // this file's own top docblock.
            raised={openMenuColumnKey === entry.column.hideKey}
            onMenuOpenChange={(open) => {
              setOpenMenuColumnKey((was) => (open ? entry.column.hideKey : was === entry.column.hideKey ? null : was));
              props.onMenuOpenChange?.(entry.column.hideKey, open);
            }}
            onOpenTask={props.onOpenTask}
            onRowMenu={props.onRowMenu}
            onToggleDone={props.onToggleDone}
            renderSourceLink={props.renderSourceLink}
            testID={part(`column-${entry.column.hideKey}`)}
          />
        ))}

        {/* ⚠️ NOT A SECTION, AND NOT A DROP TARGET — `board.blade.php:632-637`:
            "no `.tasks-dropzone`... no add button, because the thing you
            would be adding to is somebody else's board. Absent when it is
            empty — a permanent column reading 'nothing' is a column that
            teaches the reader to stop looking at it." */}
        {showAssigned && props.assigned !== null && (
          <View style={styles.assignedColumn} dataSet={{ mineBoardColumn: '', mineAssigned: '' }} testID={part('assigned')}>
            <View
              style={styles.assignedHead}
              onPointerEnter={() => setAssignedHovered(true)}
              onPointerLeave={() => setAssignedHovered(false)}
              testID={part('assigned-head')}
            >
              <Text style={styles.assignedName} numberOfLines={1}>
                {props.assigned.label}
              </Text>
              <Text style={[styles.assignedCount, !assignedHovered && props.pointerIsCoarse !== true && styles.assignedCountHidden]} testID={part('assigned-count')}>
                {String(props.assigned.tasks.length)}
              </Text>
            </View>

            {/* ⚠️ R11, STAGE 3'S SECOND FIX ROUND — CORRECTED: ONLY THE
                MARKER IS SHARED WITH `MineBoardColumn.tsx`'s CARDS AREA, NOT
                ITS LAYOUT FIX. The previous version of this comment claimed
                C1's fix ("`flexGrow`/`minHeight` on the zone,
                `contentContainerStyle` on the scroller — required because a
                zone with no height offers a four-pixel drop target and a
                drag lands back where it started") was "applied here for the
                identical reason", which overclaims: `styles.assignedCards`
                carries no `contentContainerStyle` and `styles.
                assignedCardsContent` has neither `flexGrow` nor `minHeight`
                — that fix was never ported here. Harmless today, because
                `[data-tasks-column-fixed]` is never a drop target
                (`board.blade.php:632-637`: "no `.tasks-dropzone`… ever" —
                see this file's own top docblock, "NOT A SECTION, AND NOT A
                DROP TARGET"), so the empty-zone hit-testing problem C1 fixed
                cannot arise on this column at all; adding the same styles
                here would be dead weight solving nothing. What IS shared,
                correctly, is the DOM vocabulary: `data-tasks-column-fixed`
                on the node that directly parents the cards is `MineBoardColumn
                .tsx`'s own "the same placement, the other branch" (stage 3's
                DOM marker table, §0) for the non-droppable case — a naming
                consistency, not a layout one. */}
            <ScrollView style={styles.assignedCards} testID={part('assigned-cards')}>
              <View style={styles.assignedCardsContent} dataSet={{ tasksColumnFixed: '' }} testID={part('assigned-zone')}>
                {props.assigned.tasks.map((task) => (
                  <MineCard
                    key={task.id}
                    task={task}
                    vocabulary={props.cardVocabulary}
                    icon={props.icon}
                    onOpen={props.onOpenTask}
                    onRowMenu={props.onRowMenu}
                    onToggleDone={props.onToggleDone}
                    renderSourceLink={props.renderSourceLink}
                    testID={part(`assigned-card-${task.id}`)}
                  />
                ))}
              </View>
            </ScrollView>
          </View>
        )}

        {/* ⚠️ ABSENT WHILE THE BOARD IS GROUPED BY SOMETHING ELSE —
            `board.blade.php:678-681`: "the button would still work — but it
            would add a column to a board that is not showing columns of that
            kind, so the only visible result of pressing it is nothing at
            all." */}
        {showAddSection && (
          <View style={styles.newColumn} testID={part('add-section')}>
            {props.sectionComposer ?? <Pressable
              role="button"
              onPress={() => props.onAddSection()}
              onHoverIn={() => setAddSectionHovered(true)}
              onHoverOut={() => setAddSectionHovered(false)}
              style={[styles.addSection, addSectionHovered && styles.addSectionHover]}
              testID={part('add-section-button')}
            >
              <Text style={[styles.addSectionGlyph, addSectionHovered && styles.addSectionGlyphHover]}>{props.icon(GLYPH.plus)}</Text>
              <Text style={[styles.addSectionLabel, addSectionHovered && styles.addSectionLabelHover]}>{props.chrome.addSection}</Text>
            </Pressable>}
          </View>
        )}
      </View>
    </ScrollView>
  );

  const bare = props.columns.every((entry) => entry.tasks.length === 0) && !showAssigned;

  return props.empty != null && bare ? (
    <View style={styles.scroll}>
      {props.empty}
      {scroller}
    </View>
  ) : (
    scroller
  );
}
