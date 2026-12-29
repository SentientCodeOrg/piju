/**
 * A card's own name, glyph and count — `tasks-home-title`'s three leading
 * pieces (`home-card-files.blade.php:23-33` is the pattern; every card's
 * `<summary>` repeats it). Used inside `FoldCard`'s summary, and nowhere
 * else — a card body never draws its own chrome a second time.
 *
 * ⚠️ `count` IS THE BADGE'S SOURCE, NOT ITS VISIBILITY. `HomeScreen::chrome()`
 * always sends a number (or `null` for a slot with no board behind it, the
 * space card's own case); whether the badge is worth SHOWING while a card is
 * open and empty is `FoldCard`'s decision (§7 of the props contract: "always
 * rendered, hidden by Tier A while the card is open if it is nought"), made
 * by handing this component `null` in exactly that case. `CardChrome` itself
 * only ever asks "is this null" — never "is this open".
 *
 * ⚠️ TIER A. `@piju/ui` primitives only, every string arrives finished, the
 * icon arrives as a node through `props.icon`.
 *
 * ⚠️ MOVED FROM `resources/js/ui/app/home/CardChrome.tsx` (batch 2 of the
 * web-components-on-the-phone plan), unchanged apart from its imports —
 * that path now re-exports this file. The one substitution is the face type:
 * the web's `SpaceFace` lives in `resources/js/ui/app/Mast.tsx`, which a
 * shared package cannot import, and `BoardFace` beside `BoardTile` is the
 * SAME four fields (`kind`/`class`/`emoji`/`url`) already in this package —
 * so the web keeps passing its own `SpaceFace` and it still satisfies this.
 */

import React from 'react';
import { Image, StyleSheet, Text, View } from '../../../index';

import { useTokens } from '../../../tokens';
import { faceInitial, inkOn, type BoardFace } from '../boards/BoardTile';

export interface CardChromeShape {
  /** `data-card-name`'s source — the chip's and the drag ghost's words, already translated. */
  name: string;
  glyph: string;
  count: number | null;
  /**
   * ⚠️ THE BOARD CARD'S FACE, AND ONLY ITS. `glyph` is a bare CSS class and
   * cannot carry an uploaded picture or an emoji, so a space card's heading
   * drew a generic icon while the board's real face was repeated as a tile in
   * the card's body — a shape Blade never had (`home-card-space.blade.php`
   * includes `space-glyph` in the `<summary>`, once). `HomeScreen::chrome()`
   * sends this for the space card and `null` for every other, which falls
   * back to `glyph` exactly as before.
   */
  face?: BoardFace | null;
}

export interface CardChromeProps {
  chrome: CardChromeShape;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

export function CardChrome(props: CardChromeProps): React.ReactElement {
  const tokens = useTokens();
  const { chrome } = props;
  const zero = chrome.count === 0;
  const face = chrome.face ?? null;
  const initial = face === null ? null : faceInitial(face, chrome.name);

  const styles = StyleSheet.create({
    // `.tasks-home-glyph` (app.css:19255): 26px disc, `.78rem` icon.
    glyph: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      width: 26,
      height: 26,
      borderRadius: 9,
      backgroundColor: initial !== null ? tokens.accent : tokens['surface-2'],
    },
    glyphInitial: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 13,
      fontWeight: 700,
      color: inkOn(tokens.accent, tokens.surface),
    },
    glyphText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 12.48,
      color: tokens.muted,
    },
    // `.tasks-home-title-text` (app.css:19231): `.86rem`/700, truncates.
    name: {
      flex: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 13.76,
      lineHeight: 20.64,
      fontWeight: 700,
      color: tokens.ink,
    },
    // A picture fills the 26px disc, as `space-glyph`'s own `<img>` does.
    glyphImage: {
      width: 26,
      height: 26,
      borderRadius: 9,
    },
    glyphEmoji: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.5,
      lineHeight: 16,
    },
    // `.tasks-home-count` (app.css:19282).
    count: {
      minWidth: 22.4,
      paddingVertical: 1.6,
      paddingHorizontal: 7.2,
      borderRadius: 999,
      backgroundColor: zero ? 'transparent' : tokens['surface-2'],
    },
    countText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 17.28,
      fontWeight: 700,
      textAlign: 'center',
      color: zero ? tokens.faint : tokens.muted,
    },
  });

  return (
    <>
      <View style={styles.glyph} aria-hidden>
        {face !== null && face.kind === 'image' && face.url !== null ? (
          <Image source={{ uri: face.url }} style={styles.glyphImage} accessibilityLabel="" />
        ) : face !== null && face.kind === 'emoji' && face.emoji !== null ? (
          <Text style={styles.glyphEmoji}>{face.emoji}</Text>
        ) : initial !== null ? (
          <Text style={styles.glyphInitial}>{initial}</Text>
        ) : (
          <Text style={styles.glyphText}>{props.icon(chrome.glyph)}</Text>
        )}
      </View>
      <Text style={styles.name} numberOfLines={1} testID={props.testID}>
        {chrome.name}
      </Text>
      {chrome.count !== null && (
        <View style={styles.count}>
          <Text style={styles.countText}>{chrome.count}</Text>
        </View>
      )}
    </>
  );
}
