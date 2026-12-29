/**
 * One person (or team), drawn as the disc every screen in this product draws
 * them as — `resources/views/app/partials/person-disc.blade.php` and its
 * sibling `team-disc.blade.php`, as a Tier A component. The first avatar in
 * Tier A: the file cabinet's own rows print the uploader as a plain finished
 * string (`FilesRow.uploader`) and draw no disc at all, so this file exists
 * for the masthead batch (4c) beside it — the audience pile and the roster
 * rows both need exactly this shape. It carries no Files vocabulary for that
 * reason: `{ initials, avatar, team?, size? }` and nothing narrower.
 *
 * ⚠️ TIER A. Draws with `@piju/ui` only. Every string already arrived
 * finished — `initials` is the server's `PersonInitials::of()`, never
 * recomputed here, and a team's letters follow the same rule
 * (`team-disc.blade.php`'s own comment: "the same two-letter rule the faces
 * use — first word and last").
 *
 * ⚠️ SIZE IS A NUMBER, NOT A VARIANT NAME. `person-disc.blade.php`'s own
 * comment is the reason: "the SHAPE is on the bare class, and the SIZE is
 * not… size belongs to the place; shape belongs to the disc." `.tasks-
 * person--sm` (1.25rem = 20px) is the one sized variant either partial this
 * ports ever wears, so 20 is the default — a caller that needs the drawer's
 * wider stack (1.55rem) or any other place's own size passes it.
 *
 * ⚠️ A TEAM IS A SQUARE AND NEVER A PHOTO. `team-disc.blade.php`'s own
 * comment: shape is the one channel that survives being 20px wide,
 * greyscale and half-covered by the disc in front of it — a team has no
 * colour and no picture of its own in this schema, so `team` wins over
 * `avatar` even where a caller passed both.
 *
 * ⚠️ A PHOTO THAT FAILS TO LOAD FALLS BACK TO THE INITIALS, the same rule
 * `assignee-pick.js` states as "the letters are already underneath, so a
 * photo that fails to load leaves the fallback in place" — `Image`'s
 * `onError` (added for this) flips `broken`, which this component resets
 * whenever `avatar` itself changes: a caller handing a NEW url after a
 * broken one is asking this to try again, not to stay failed forever.
 *
 * ⚠️ ONE RECORDED PRIMITIVE GAP, STILL NOT WORKED AROUND SILENTLY:
 *  - Neither `View` nor `Text` exposes an `aria-hidden` route (`ViewProps`
 *    carries only `accessibilityLabel`), so this cannot mark itself
 *    decorative the way `person-disc.blade.php`'s wrapping `<span
 *    aria-hidden="true">` does. `accessibilityLabel` is left unset rather
 *    than reached for as a stand-in — an unset label is not the same DOM
 *    state as `aria-hidden`, and a screen reader may still announce the
 *    bare initials text where Blade announced nothing. The name that makes
 *    the initials redundant is drawn beside this by every caller, exactly
 *    as the Blade partial's own comment states, so the redundant
 *    announcement is the same shape of gap, not a new one.
 */

import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, View, Text } from '../../index';

import { useTokens } from '../../tokens';

export interface AvatarProps {
  initials: string;
  /** A photo URL, or null/undefined for none. Ignored when `team` is true — a team is never a photo. */
  avatar?: string | null;
  /** A square, neutral disc — `team-disc.blade.php`'s own shape. Defaults to false (a person). */
  team?: boolean;
  /** The disc's diameter in px. Defaults to 20 — `.tasks-person--sm`'s own 1.25rem. */
  size?: number;
  testID?: string;
}

const DEFAULT_SIZE = 20;

export function Avatar(props: AvatarProps): React.ReactElement {
  const tokens = useTokens();
  const size = props.size ?? DEFAULT_SIZE;
  const team = props.team === true;

  // ⚠️ RESET ON THE URL, NOT ONCE PER MOUNT. `avatar` changing — a picker row
  // reused for a different person, a photo re-fetched after a first failure —
  // must get its own chance to load rather than staying stuck on whatever the
  // PREVIOUS url last decided.
  const [broken, setBroken] = useState(false);

  useEffect(() => setBroken(false), [props.avatar]);

  const showPhoto = !team && !broken && props.avatar !== null && props.avatar !== undefined && props.avatar !== '';
  // The ratio `.tasks-person--sm`'s own pair keeps: a .55rem face on a 1.25rem
  // disc is 0.44 of its diameter.
  //
  // ⚠️ A STRING, NOT THE BARE NUMBER — the "text size" appearance setting's
  // opt-out. `primitives.tsx`'s `Text` turns a NUMERIC `fontSize`/`lineHeight`
  // into `rem`, which is right for words and wrong here: the disc itself does
  // not grow with the setting, so letters that did would overflow it. A
  // string already carrying its own unit passes `remify()` unchanged.
  const faceSize = size * 0.44;
  const fontSize = `${faceSize}px`;

  const styles = StyleSheet.create({
    disc: {
      position: 'relative',
      overflow: 'hidden',
      width: size,
      height: size,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: team ? 6 : size / 2,
      backgroundColor: team ? tokens.line : tokens['surface-2'],
    },
    photo: {
      position: 'absolute',
      top: 0,
      left: 0,
      width: size,
      height: size,
    },
    letters: {
      fontFamily: tokens['font-sans'],
      fontSize,
      lineHeight: `${faceSize * 1.2}px`,
      fontWeight: 800,
      letterSpacing: faceSize * 0.02,
      textTransform: 'uppercase',
      color: tokens.muted,
    },
  });

  return (
    <View style={styles.disc} testID={props.testID}>
      {showPhoto ? (
        <Image source={{ uri: props.avatar as string }} style={styles.photo} accessibilityLabel="" onError={() => setBroken(true)} />
      ) : (
        <Text style={styles.letters}>{props.initials}</Text>
      )}
    </View>
  );
}
