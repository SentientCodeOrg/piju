/**
 * "Your spaces" — the front page's strip of board tiles behind an optional
 * Recent/Pinned tab pair. The Tier A twin of `mine.blade.php:134-203`.
 *
 * ⚠️ `tabs === null` DRAWS NO FILTER AT ALL — `HomeScreen::boards()`'s own
 * rule: a reader with nothing pinned would get a pair of chips one of which
 * leads to an empty strip, so with no pins there are none.
 *
 * ⚠️ WHICH TAB IS SHOWING IS THIS COMPONENT'S OWN STATE, not the container's.
 * Both strips are already on the wire — `recent`/`pinned` — and swapping
 * between two lists that already arrived correct is exactly the kind of fact
 * that does not need to survive a re-render, let alone a reload; `home-
 * boards.js`'s vanilla twin holds the same choice in the DOM alone, with
 * nothing server-side remembering it either.
 *
 * ⚠️ BOTH ROWS ARE RENDERED, ONE HIDDEN — never fetched on demand, matching
 * Blade: six links each, and a spinner over something already on the page is
 * the wrong trade for a reader on a slow connection.
 *
 * ⚠️ TIER A.
 */

import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type LayoutEvent } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { BoardTile, type BoardTileShape } from './BoardTile';
import { TabStrip } from './TabStrip';

export interface HomeBoardsShape {
  heading: string;
  headingId: string;
  allHref: string;
  allLabel: string;
  tabs: { recent: string; pinned: string; label: string } | null;
  recent: BoardTileShape[];
  recentEmpty?: string;
  pinned: BoardTileShape[];
}

export interface BoardsStripProps {
  clearRecentLabel?: string;
  onClearRecent?(): void;
  renderRecentBoard?(board: BoardTileShape, tile: React.ReactElement): React.ReactElement;
  boards: HomeBoardsShape;
  icon: (glyph: string) => React.ReactNode;
  /**
   * The tab this reader last chose here, and where a press is remembered.
   *
   * ⚠️ THE STORE IS THE CONTAINER'S, NOT THIS FILE'S. `home-boards.js` keeps
   * the same answer in `localStorage` under `app.home.boards`; a Tier A view
   * cannot reach that, so the container reads it in and hears the press back
   * (`web/app/home/tabs.ts`). Absent means "open on `recent` and remember
   * nothing", which is what this file did before it was wired.
   */
  initialTab?: string | null;
  onTabChange?: (name: string) => void;
  /**
   * Present only on a host with no real link to navigate — a tile presses
   * instead of following `board.href`, and "All spaces" presses `onAllBoards`
   * instead of following `allHref`. Absent on the web, which is unchanged.
   */
  onOpenBoard?: (id: number) => void;
  onAllBoards?: () => void;
  /**
   * Drawn beside a pinned board's name — the web draws none here (the strip
   * has no pinned marker of its own; a pinned board is only ever reached via
   * the Pinned tab), so this stays absent there. A host that mixes recent and
   * pinned boards in one list, like the desktop, passes one to tell them
   * apart without a tab to rely on.
   */
  pinnedIcon?: React.ReactNode;
  /** A board's accessible name, when the plain visible name isn't enough — e.g. the desktop's `labels.openBoard(name, workspace)`. Absent leaves the tile's default (no explicit label). */
  boardLabel?: (board: BoardTileShape) => string;
  /** Optional per-tab empty messages, overriding the recent list's message. */
  empty?: { recent: string; pinned: string } | null;
  /**
   * The day sheet's "Your spaces": tiles state open, late and done under these
   * words (a tile needs `board.figures`), wrap into a grid instead of one
   * scrolling row, and the heading is a section heading. Absent draws the strip
   * exactly as before.
   */
  figureLabels?: { open: string; late: string; done: string };
  /** Dashed placeholder tiles after the real ones (a slot whose space is gone). Day-sheet mode only. */
  placeholders?: string[];
  /** A control laid over a tile's top-right corner (the hide ✕). Day-sheet mode only. */
  tileCorner?: (board: BoardTileShape) => React.ReactNode;
  testID?: string;
}

export function BoardsStrip(props: BoardsStripProps): React.ReactElement {
  const tokens = useTokens();
  const { boards } = props;
  const [tab, setTab] = useState<'recent' | 'pinned'>(props.initialTab === 'pinned' ? 'pinned' : 'recent');
  // ⚠️ THE ARROW LEANS IN — `.tasks-home-more:hover i { transform:
  // translateX(2px) }` (app.css:19347), described there as "the one flourish on
  // the page, and it is on the control whose whole meaning is 'there is more
  // this way'". The port had neither the lean nor the accent.
  const [moreOn, setMoreOn] = useState(false);
  // ⚠️ A CSS STRING, NOT React Native's array form — `FocusView.tsx:90` records
  // the same finding: this package's `Style` types `transform` as the web's.
  const showing = boards.tabs !== null && tab === 'pinned' ? boards.pinned : boards.recent;
  const empty = boards.tabs !== null && tab === 'pinned' ? props.empty?.pinned : props.empty?.recent ?? boards.recentEmpty;

  const sheet = props.figureLabels !== undefined;
  // ⚠️ TWO COLUMNS AT 640px OF THE STRIP'S OWN WIDTH, never the window's: a lone tile stays half a row rather than stretching across it.
  const [stripWidth, setStripWidth] = useState<number | null>(null);
  const twoUp = stripWidth !== null && stripWidth >= 640;
  const styles = StyleSheet.create({
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
    cell: { position: 'relative', width: twoUp && stripWidth !== null ? (stripWidth - 14) / 2 : '100%', minWidth: 0 },
    placeholder: { width: twoUp && stripWidth !== null ? (stripWidth - 14) / 2 : '100%', minWidth: 0, minHeight: 100, justifyContent: 'center', padding: 18, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: tokens['line-strong'] },
    sheetHeading: { fontSize: 20, lineHeight: 26, letterSpacing: -0.2 },
    sheetMore: { minHeight: 44, justifyContent: 'center' },
    sheetMoreText: { fontSize: 14, lineHeight: 21, color: tokens['accent-deep'] },
    section: {
      marginBottom: 19.2,
    },
    heading: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8.8,
      marginBottom: 8,
    },
    /*
      ⚠️ IT SHRINKS, IT DOES NOT GROW, and that is what puts the chips beside
      the name. `.tasks-home-title-text` is not a `flex: 1` item in Blade —
      `.tasks-home-title-actions` is `display: contents` (app.css:19194), so the
      tabs and the link are direct flex children of the heading, the tabs carry
      `margin-left: .6rem` and only `.tasks-home-more` carries `margin-left:
      auto`. Growing this text to fill the line pushed BOTH controls to the
      right edge, so "Recent | Pinned" read as a pair of page-level buttons
      rather than as the qualifier on the heading they belong to — app.css:19585
      says so in its own words: "They sit next to the name because that is what
      they qualify: this is 'Your spaces, recent' and 'Your spaces, pinned'."
      `flexShrink` with `minWidth: 0` keeps the truncation `numberOfLines`
      needs.
    */
    headingText: {
      flexShrink: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.76,
      lineHeight: 20.64,
      fontWeight: 700,
      color: tokens.ink,
    },
    // `margin-left: auto` — the door to `/spaces` sits at the far right of the
    // line, away from the chips, on both arms.
    more: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4.8,
      flexShrink: 0,
      marginLeft: 'auto',
    },
    // The leaning arrow `.tasks-home-more i` draws — every other "more" door on
    // this page carries it (`cards/badges.tsx`, `notes.tsx`, `space.tsx`), and
    // this one is the door the strip's own heading offers.
    moreGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.24,
      lineHeight: 9.24,
      color: tokens.muted,
    },
    onAccent: {
      color: tokens.accent,
    },
    moreGlyphOn: {
      color: tokens.accent,
      transform: 'translateX(2px)',
    },
    moreText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17.76,
      fontWeight: 600,
      color: tokens.muted,
    },
    row: {
      flexDirection: 'row',
      gap: 9.6,
    },
    emptyText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 17.92,
      color: tokens.muted,
    },
  });

  return (
    <View style={styles.section} onLayout={sheet ? (event: LayoutEvent) => { const measured = event.nativeEvent.layout.width; if (measured > 0) setStripWidth(measured); } : undefined} testID={props.testID}>
      <View style={[styles.heading, sheet && { marginBottom: 14 }]}>
        {/* `role="heading"`/`aria-level` is a `Text`-only route (`ViewProps` carries neither) — `SpacesView.tsx`'s own band heading uses the same shape. */}
        <Text role="heading" aria-level={2} id={boards.headingId} style={sheet ? [styles.headingText, styles.sheetHeading] : styles.headingText} numberOfLines={1}>
          {boards.heading}
        </Text>

        {boards.tabs !== null && (
          <TabStrip
            items={[
              { key: 'recent', label: boards.tabs.recent, id: `${boards.headingId}-tab-recent`, controls: `${boards.headingId}-recent` },
              { key: 'pinned', label: boards.tabs.pinned, id: `${boards.headingId}-tab-pinned`, controls: `${boards.headingId}-pinned` },
            ]}
            active={tab}
            onSelect={(key) => {
              setTab(key as 'recent' | 'pinned');
              props.onTabChange?.(key);
            }}
            ariaLabel={boards.tabs.label}
            testID={props.testID === undefined ? undefined : `${props.testID}-tabs`}
          />
        )}

        {showing.length > 0 && (boards.tabs === null || tab !== 'pinned') && props.onClearRecent && <Pressable role="button" onPress={props.onClearRecent}>
          <Text style={styles.moreText}>{props.clearRecentLabel}</Text>
        </Pressable>}
        <Pressable
          style={sheet ? [styles.more, styles.sheetMore] : styles.more}
          onHoverIn={() => setMoreOn(true)}
          onHoverOut={() => setMoreOn(false)}
          {...(props.onAllBoards === undefined ? { href: boards.allHref } : { onPress: props.onAllBoards })}
          testID={props.testID === undefined ? undefined : `${props.testID}-all`}>
          <Text style={sheet ? [styles.moreText, styles.sheetMoreText] : moreOn ? [styles.moreText, styles.onAccent] : styles.moreText}>{boards.allLabel}</Text>
          {!sheet && (
            <Text style={moreOn ? [styles.moreGlyph, styles.moreGlyphOn] : styles.moreGlyph} aria-hidden>
              {props.icon('fas fa-arrow-right')}
            </Text>
          )}
        </Pressable>
      </View>

      {showing.length === 0 && empty != null && !(sheet && (props.placeholders?.length ?? 0) > 0) ? (
        <Text style={styles.emptyText} testID={props.testID === undefined ? undefined : `${props.testID}-empty`}>
          {empty}
        </Text>
      ) : (
        <Wrap sheet={sheet}>
          <View style={sheet ? styles.grid : styles.row} id={boards.tabs === null ? undefined : `${boards.headingId}-${tab}`} role={boards.tabs === null ? undefined : 'tabpanel'} testID={props.testID === undefined ? undefined : `${props.testID}-row`}>
            {showing.map((board) => {
              const tile = <BoardTile
                key={board.id}
                board={board}
                icon={props.icon}
                onPress={props.onOpenBoard === undefined ? undefined : () => props.onOpenBoard?.(board.id)}
                pinnedIcon={props.pinnedIcon}
                accessibilityLabel={props.boardLabel?.(board)}
                figureLabels={props.figureLabels}
                wide={sheet}
                testID={props.testID === undefined ? undefined : `${props.testID}-tile`}
              />;
              const drawn = (boards.tabs === null || tab !== 'pinned') && props.renderRecentBoard ? props.renderRecentBoard(board, tile) : tile;

              return sheet
                ? <View key={board.id} style={styles.cell}>{drawn}{props.tileCorner?.(board)}</View>
                : <React.Fragment key={board.id}>{drawn}</React.Fragment>;
            })}
            {sheet && props.placeholders?.map((text, index) => (
              <View key={`none-${index}`} style={styles.placeholder} dataSet={{ boardNone: '' }}>
                <Text style={styles.emptyText}>{text}</Text>
              </View>
            ))}
          </View>
        </Wrap>
      )}
    </View>
  );
}

/** The strip scrolls sideways; the day sheet's grid wraps instead and needs no scroller. */
function Wrap(props: { sheet: boolean; children: React.ReactElement }): React.ReactElement {
  return props.sheet ? props.children : <ScrollView horizontal>{props.children}</ScrollView>;
}
