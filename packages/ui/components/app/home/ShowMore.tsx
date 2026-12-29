/**
 * "Show 2 more" — `.tasks-home-showmore` (`home-card-more.blade.php`, and
 * `app.css:19420`). A cap on what is DRAWN, never on what was fetched: the
 * rows past `from` are already in `rows` (§3.1's `ShowMore.from` is
 * `HomeScreen::FOLD_ROWS`), so pressing this reveals rows this component
 * already has rather than asking the server for more.
 *
 * ⚠️ ONE PRESS, AND IT DOES NOT COUNT DOWN. Blade's control disappears once
 * pressed (`home-collapse.js`'s `revealed` is an act, not a toggle) — this
 * component draws nothing once `onReveal` has fired once, which the caller
 * expresses by no longer rendering it (`revealed[name]` becomes true and the
 * card stops passing a `ShowMoreProps.total`/`from` pair through to here).
 * `ShowMore` itself holds no state at all.
 *
 * ⚠️ TIER A. Moved from `resources/js/ui/app/home/ShowMore.tsx` (batch 1 of
 * the web-components-on-the-phone plan) — a dependency of `FilesCardBody`/
 * `MentionsCardBody`, unchanged apart from its own imports.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text } from '../../../index';

import { useTokens } from '../../../tokens';

export interface ShowMoreShape {
  /** trans_choice('app.home_show_more', total - HomeScreen::FOLD_ROWS). */
  text: string;
  /** `HomeScreen::FOLD_ROWS` — informative only; this component reveals everything the caller stops hiding. */
  from: number;
}

export interface ShowMoreProps {
  showMore: ShowMoreShape;
  onPress: () => void;
  testID?: string;
}

export function ShowMore(props: ShowMoreProps): React.ReactElement {
  const tokens = useTokens();
  // `.tasks-home-showmore:hover { background: --surface-2; color:
  // --ink; }` (app.css:20315).
  const [hovered, setHovered] = useState(false);

  const styles = StyleSheet.create({
    // `.tasks-home-showmore` (app.css:19420).
    button: {
      width: '100%',
      marginTop: 4.8,
      paddingVertical: 6.4,
      borderRadius: 10,
    },
    buttonHovered: {
      backgroundColor: tokens['surface-2'],
    },
    text: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      lineHeight: 17.76,
      fontWeight: 600,
      textAlign: 'center',
      color: tokens.muted,
    },
    textHovered: {
      color: tokens.ink,
    },
  });

  return (
    <Pressable
      style={hovered ? [styles.button, styles.buttonHovered] : styles.button}
      onPress={props.onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      testID={props.testID}
    >
      <Text style={hovered ? [styles.text, styles.textHovered] : styles.text}>{props.showMore.text}</Text>
    </Pressable>
  );
}
