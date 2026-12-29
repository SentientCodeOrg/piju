/**
 * The grid behind a comment's "Add reaction" control — fix batch V3's own
 * leaf, split out of `CommentThread.tsx` because it is independently
 * testable ("does it draw every face it is handed, and does picking one post
 * that exact character") without a whole comment row around it.
 *
 * ⚠️ TIER A. `@piju/ui` only, same as `CommentThread.tsx` — no DOM, every
 * `<Text>` names a token colour and `tokens['font-sans']`, `lineHeight` in
 * pixels.
 *
 * ⚠️ THIS FILE OWNS NO VOCABULARY OF ITS OWN. `emoji` arrives as a prop —
 * see `CommentThread.tsx`'s own docblock for where the caller reads it from
 * (`window.TasksRichEditor.EMOJI`, the vanilla comment box's own picker,
 * `resources/js/web/rich/editor.ts:2796-2803`) and why: `tests/Unit/Tasks/
 * ReactionEmojiTest.php` is the one gate on what the server will store, and
 * a second hand-typed list here is exactly the defect that class exists to
 * catch, moved into a new file. If `emoji` is empty (the vanilla module has
 * not finished loading yet — see `TaskSurface.tsx`'s own note), this draws
 * an empty box rather than refusing to render; the caller re-renders it once
 * the fetch resolves.
 *
 * ⚠️ NO DISMISS ON AN OUTSIDE PRESS OR ESCAPE. `task-drawer.js`'s own
 * `openReactionPicker` gets both for free from a DOCUMENT listener
 * (`:12639-12659`) — a route `TierAStaysPortableTest` refuses this directory
 * outright ("no DOM in Tier A — take a prop or a callback"). `CommentThread.tsx`
 * closes this on a pick (mirroring the vanilla's own `closeCommentPops()`
 * before `reactTo()`) and on a second press of "Add reaction"; there is no
 * third way to put it away. Reported rather than worked around.
 *
 * ⚠️ NO SEARCH, MATCHING THE VANILLA GRID IT MIRRORS. `web/rich/editor.ts`'s own
 * docblock for the identical grid: "a short, fixed list and no search... what
 * a task comment actually uses is a nod, a tick and a warning sign."
 *
 * ⚠️ `size` DEFAULTS TO THE WEB'S OWN 26px TARGET, UNCHANGED. A mouse pointer
 * does not need Apple's/Google's ~44pt touch-target minimum; a finger does.
 * `TaskComments.tsx` passes a larger one so the grid stays usable on a phone —
 * every other measurement here (`glyph`'s font size, its own `option`'s
 * radius) scales with it, off the same 26px:14px:21px:6px ratios this file
 * always drew, so the default render is pixel-identical to before this prop
 * existed.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

/** The web's own, unscaled target — every other measurement here is a ratio of it. */
const BASE_SIZE = 26;

export interface ReactionPickerProps {
  /** The full face grid, in the order it is drawn — see this file's own docblock for where it comes from. */
  emoji: string[];
  onPick: (emoji: string) => void;
  testID?: string;
  /** Each face's touch target, in px. Default 26 — the web's own, unchanged. */
  size?: number;
}

export function ReactionPicker(props: ReactionPickerProps): React.ReactElement {
  const tokens = useTokens();
  const size = props.size ?? BASE_SIZE;
  const scale = size / BASE_SIZE;

  const styles = StyleSheet.create({
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 2,
      padding: 6,
      // ⚠️ 232 IS THE DEFAULT SIZE'S OWN GRID (8 columns of 26px), kept
      // literal so a caller that never passes `size` gets the exact width
      // it always did; a caller that does gets the same 8-column shape,
      // scaled — the alternative (a fixed 232 regardless of `size`) would
      // squeeze a 44px grid down to four or five columns and make it taller
      // than it needs to be.
      maxWidth: size === BASE_SIZE ? 232 : size * 8 + 2 * 7 + 6 * 2,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    option: {
      width: size,
      height: size,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 6 * scale,
    },
    optionOn: {
      backgroundColor: tokens['surface-2'],
    },
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 14 * scale,
      lineHeight: 21 * scale,
      color: tokens.ink,
    },
  });

  return (
    <View style={styles.grid} testID={props.testID}>
      {props.emoji.map((character, index) => (
        <Pressable
          // ⚠️ INDEXED, NOT JUST THE CHARACTER. `web/rich/editor.ts`'s own EMOJI
          // array repeats one face (a grinning-with-sweat 😅 sits at both
          // index 2 and index 7 of its second row) — read, not designed —
          // so the character alone is not a unique key.
          key={`${character}-${index}`}
          role="button"
          accessibilityLabel={character}
          onPress={() => props.onPick(character)}
          style={({ hovered, focused }) => (hovered || focused ? [styles.option, styles.optionOn] : styles.option)}
          testID={props.testID !== undefined ? `${props.testID}-${index}` : undefined}
        >
          <Text style={styles.glyph}>{character}</Text>
        </Pressable>
      ))}
    </View>
  );
}
