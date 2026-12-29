/**
 * iOS's own search field (UISearchBar in Mail/Notes/Settings), shared by Home's
 * door and Search's real field so the two cannot drift. Android keeps its
 * bordered field; callers branch on `Platform.OS === 'ios'`.
 *
 * ⚠️ THE FILL IS PICKED BY THE APP'S SCHEME, NOT THE OS'S. `PlatformColor` would
 * follow the phone while the app has its own appearance setting.
 * tertiarySystemFill is rgba(118,118,128) at .12 (light) / .24 (dark).
 */
import { StyleSheet } from 'react-native';

import { activeScheme, colour, space, text, textFactor, themed } from './theme';

/** The field's height, in points. */
export const APPLE_SEARCH_HEIGHT = 36;

export const appleSearch = themed(() => ({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: APPLE_SEARCH_HEIGHT,
    // iOS 26 draws the search field as a capsule (Mail, Settings); earlier iOS used 10.
    borderRadius: 18,
    borderWidth: 0,
    paddingHorizontal: space.sm,
    backgroundColor: activeScheme() === 'dark' ? 'rgba(118,118,128,0.24)' : 'rgba(118,118,128,0.12)',
  },
  // The words (or the TextInput): 17pt, scaled like every other text style.
  text: { ...text.body, flex: 1, padding: 0, fontSize: 17 * textFactor(), color: colour.ink },
}));

/** The glyph's size, in points. */
export const APPLE_SEARCH_GLYPH = 17;
