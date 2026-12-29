/**
 * "Space overview" — the front page's one card ABOUT A BOARD, and the Tier A
 * twin of `home-card-space.blade.php`'s body. **One file for THREE slots**
 * (`space1`, `space2`, `space3` — `HomeSpaceCards::LIMIT` is 3, not 4); the
 * registry (`resources/js/web/app/home/registry.ts`, batch 8h) resolves
 * every `space{N}` name to this file, exactly as `home-card-space.blade.php`
 * is one partial for three slots (§1.1/§6 of the props contract).
 *
 * ⚠️ THREE STATES, NOT TWO. A slot the payload does not mention at all never
 * reaches this file — `HomeScreen::layout()` drops it before `HomeView`
 * (batch 8b) ever calls `cardFor()` for it (§3 of this batch's brief). What
 * DOES reach this file is only the other two: a populated board
 * (`card.board !== null`) and the "you will see details here" explainer
 * (`card.board === null`, `HomeScreen::spaceCard()`'s own comment: "the card
 * explaining itself to somebody who belongs to no board yet").
 *
 * ⚠️ `SpaceFace.kind` IS `'image' | 'emoji' | 'class'`, IMPORTED FROM
 * `../../Mast`, NEVER REDECLARED — `BoardTile.tsx`'s own docblock (batch 8b)
 * names this file as the other importer. `class` is the DEFAULT case: a
 * board with neither a picture nor an emoji falls through to it, and it must
 * still draw something.
 *
 * ⚠️ THE BOARD'S FACE AND NAME ARE DRAWN HERE, IN THE BODY — A DEVIATION,
 * REPORTED, NOT SILENT. Blade draws them once, in the `<summary>`
 * (`@include('app.partials.space-glyph', ...)` beside `$card['space']->name`)
 * — this file owns no summary; `CardChrome`/`FoldCard` (batch 8b) draw that,
 * from `chrome.glyph`/`chrome.name` alone. Two bugs in `HomeScreen::
 * spaceCard()` (`app/Services/HomeScreen.php:1342,1385`, not this batch's
 * file) mean neither ever reaches the reader if this file stays silent:
 * (1) `chrome()`'s `$name` argument is the LITERAL `__('app.home_space')`
 * ("Space overview") in BOTH branches, never `$space->name` — contradicting
 * that very call's own docblock two lines below it ("THE BOARD'S NAME IS THE
 * HEADING, not 'Space overview'") and Blade's own behaviour. (2) `chrome()`'s
 * `$glyph` argument is `$face['class']` alone — the bare fallback icon
 * class, never the full `SpaceFace` — so even a correct `CardChrome` could
 * only ever draw the icon, never a board's picture or emoji, because
 * `CardChrome.glyph` is a plain string and carries no `kind`/`url`/`emoji` of
 * its own. As written, a populated space card's SUMMARY reads "Space
 * overview" over a generic icon for every one of a reader's (up to three)
 * boards, indistinguishable from one another and from the empty-slot card.
 * `card.board.name`/`.face` carry the real answer and reach this file intact
 * (`HomeScreen::spaceCard()`'s `'board' => [...]` key, not the `chrome()`
 * call), so this file draws them itself, once, at the top of the body,
 * rather than let a board's identity disappear from its own card. **Needs a
 * fix in `HomeScreen::spaceCard()`** (batch 8a's file — send `$space->name`
 * and the class-only glyph, or widen `CardChrome` to take a full `SpaceFace`
 * and update `HomeScreen::chrome()`'s call sites) so the summary carries it
 * and this body-level repetition can come back out.
 *
 * ⚠️ THE SHARE ROWS ARE THE STATS PAGE'S OWN VOCABULARY, drawn locally —
 * `StatsView.tsx`'s own `shareRow`/`shareBarTrack`/`shareBarFill` styles are
 * not exported for reuse, so this file rebuilds the same proportions rather
 * than inventing a third. `share` arrives already computed and clamped
 * server-side (§3.4 of the props contract); this file does no maths of its
 * own, including for `unassigned`, which `HomeScreen::spaceCard()` already
 * folds into `shares[]` as an `elsewhere: true` entry.
 *
 * ⚠️ TIER A.
 *
 * ⚠️ `onOpen`, OPTIONAL AND ADDITIONAL TO `href` — the same dual shape
 * `HomeEventRow.tsx` carries for the same reason: `href` is inert off the
 * web (`primitives.native.tsx` reads it only to pick an accessibility role),
 * so a native container has no door to the board at all without it. The web
 * keeps navigating through `href` and its own document-level link guard
 * (`Home.tsx`'s `doors`), which never passes this prop, so nothing changes
 * there.
 */

import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import type { SpaceFace } from '../../Mast';
import type { HomeCard, HomeCardComponentProps } from '../../HomeView';

export interface SpaceCardShape extends HomeCard {
  board: { id: number; name: string; href: string; face: SpaceFace } | null;
  noneText: string | null;
  figures: Array<{ value: number; label: string; tone: 'plain' | 'late' | 'done' }>;
  quiet: string | null;
  loadHeading: string | null;
  shares: Array<{ name: string; open: number; share: number; elsewhere: boolean }>;
  others: string | null;
  more: { href: string; label: string } | null;
}

export default function SpaceCardBody(props: HomeCardComponentProps & { onOpen?: () => void }): React.ReactElement {
  // ⚠️ THE ARROW LEANS IN, and the words go accent — `.tasks-home-more:hover`
  // and `.tasks-home-more:hover i` (app.css:19342, 19347), which app.css calls
  // "the one flourish on the page… on the control whose whole meaning is
  // 'there is more this way'". `BoardsStrip.tsx` carries the same three lines;
  // a Tier A control could not say any of it until `Pressable` took a style
  // function of `{hovered, pressed, focused}`.
  const [moreOn, setMoreOn] = useState(false);
  const tokens = useTokens();
  const card = props.card as SpaceCardShape;
  const board = card.board;

  const styles = StyleSheet.create({
    none: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 17.92,
      color: tokens.faint,
    },
    identity: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 9.6,
    },
    faceTile: {
      width: 26,
      height: 26,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: tokens['surface-2'],
    },
    faceImage: {
      width: 26,
      height: 26,
      borderRadius: 9,
    },
    faceEmoji: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.6,
      lineHeight: 13.6,
      color: tokens.ink,
    },
    faceGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 11.52,
      color: tokens.muted,
    },
    identityName: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.44,
      lineHeight: 20.16,
      fontWeight: 700,
      color: tokens.ink,
    },
    figures: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12.8,
      marginBottom: 8,
    },
    figure: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 3.2,
    },
    figureValue: {
      fontFamily: tokens['font-sans'],
      fontSize: 15.36,
      lineHeight: 20.48,
      fontWeight: 700,
      color: tokens.ink,
    },
    figureValueLate: {
      color: tokens.brick,
    },
    figureValueDone: {
      color: tokens.forest,
    },
    figureLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 16.128,
      color: tokens.muted,
    },
    loadHeading: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 16.576,
      fontWeight: 700,
      color: tokens.muted,
      marginBottom: 4.8,
    },
    shareRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 3.2,
    },
    shareName: {
      minWidth: 88,
      maxWidth: 140,
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 16.8,
      fontWeight: 600,
      color: tokens.ink,
    },
    shareNameElsewhere: {
      color: tokens.faint,
      fontWeight: 500,
    },
    shareBarTrack: {
      flex: 1,
      height: 7,
      backgroundColor: tokens['surface-2'],
      borderRadius: 999,
      overflow: 'hidden',
    },
    shareBarFill: {
      height: '100%',
      borderRadius: 999,
      backgroundColor: tokens.accent,
    },
    shareBarFillElsewhere: {
      backgroundColor: tokens['line-strong'],
    },
    shareTally: {
      minWidth: 20,
      textAlign: 'right',
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 16.8,
      fontWeight: 700,
      color: tokens.muted,
    },
    others: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 16.576,
      color: tokens.faint,
      marginTop: 6.4,
    },
    more: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4.8,
      marginTop: 9.6,
    },
    moreText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17.76,
      fontWeight: 600,
      color: tokens.muted,
    },
    onAccent: {
      color: tokens.accent,
    },
    moreGlyphOn: {
      color: tokens.accent,
      transform: 'translateX(2px)',
    },
    moreGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.24,
      lineHeight: 10.24,
      color: tokens.muted,
    },
  });

  if (board === null) {
    return (
      <View testID={props.testID}>
        {card.noneText !== null && (
          <Text style={styles.none} testID={props.testID === undefined ? undefined : `${props.testID}-none`}>
            {card.noneText}
          </Text>
        )}
      </View>
    );
  }

  const { face } = board;

  return (
    <View testID={props.testID}>
      {/* ⚠️ NO IDENTITY BLOCK HERE AT ALL — the board's name AND its face are
          the fold's heading, which is where Blade draws them
          (`home-card-space.blade.php:42-52`, one `space-glyph` include beside
          `$card['space']->name`, both inside the `<summary>`). Both halves of
          that were server-side bugs and both are now fixed in
          `HomeScreen::spaceCard()`/`chrome()`: the name stopped being the
          literal `__('app.home_space')`, and `chrome()` gained a `face` key so
          `CardChrome` can draw an uploaded picture or an emoji rather than
          only the fallback icon class. The tile this file drew in the meantime
          was a SECOND face under a heading that already had one — a shape the
          Blade card never had — so it comes out with the gap it covered. */}
      <View style={styles.figures}>
        {card.figures.map((figure, index) => (
          <View key={index} style={styles.figure}>
            <Text style={[styles.figureValue, figure.tone === 'late' && styles.figureValueLate, figure.tone === 'done' && styles.figureValueDone]}>{figure.value}</Text>
            <Text style={styles.figureLabel}>{figure.label}</Text>
          </View>
        ))}
      </View>

      {card.quiet !== null ? (
        <Text style={styles.none} testID={props.testID === undefined ? undefined : `${props.testID}-quiet`}>
          {card.quiet}
        </Text>
      ) : (
        <>
          {card.loadHeading !== null && (
            <Text role="heading" aria-level={3} style={styles.loadHeading}>
              {card.loadHeading}
            </Text>
          )}

          {card.shares.map((share, index) => (
            <View key={index} style={styles.shareRow}>
              <Text style={[styles.shareName, share.elsewhere && styles.shareNameElsewhere]} numberOfLines={1}>
                {share.name}
              </Text>
              <View style={styles.shareBarTrack} role="presentation">
                <View style={[styles.shareBarFill, share.elsewhere && styles.shareBarFillElsewhere, { width: `${share.share}%` }]} />
              </View>
              <Text style={styles.shareTally}>{share.open}</Text>
            </View>
          ))}

          {card.others !== null && <Text style={styles.others}>{card.others}</Text>}
        </>
      )}

      {card.more !== null && (
        <Pressable
        style={styles.more}
        onHoverIn={() => setMoreOn(true)}
        onHoverOut={() => setMoreOn(false)} href={card.more.href} onPress={props.onOpen} testID={props.testID === undefined ? undefined : `${props.testID}-more`}>
          <Text style={moreOn ? [styles.moreText, styles.onAccent] : styles.moreText}>{card.more.label}</Text>
          <Text style={moreOn ? [styles.moreGlyph, styles.moreGlyphOn] : styles.moreGlyph} aria-hidden>
            {props.icon('fas fa-arrow-right')}
          </Text>
        </Pressable>
      )}
    </View>
  );
}
