/**
 * The emoji the reaction picker and the editor's grid offer — one list, two
 * readers (`resources/js/web/rich/editor.ts` re-exports it; the phone's
 * `ReactionPicker` is fed from here).
 *
 * ⚠️ A SHORT, FIXED LIST AND NO SEARCH. The full set is two thousand
 * characters and a search box of its own; what a task comment actually uses
 * is a nod, a tick and a warning sign. Anybody who wants a different one
 * has their operating system's own picker a keystroke away, and what they
 * type lands here as ordinary text.
 *
 * ⚠️ WRITTEN AS `\uXXXX` ESCAPES, AND THAT IS A CONTRACT WITH A PHP TEST.
 * `tests/Unit/Tasks/ReactionEmojiTest.php` reads THIS DECLARATION as text,
 * pulls the faces out with `'((?:\\uXXXX)+)'` and decodes them through
 * `json_decode` to check every one against what `ReactionEmoji::isOne()` will
 * accept. Spelt as literal characters the pattern matches nothing and that
 * test fails on its own "no escapes found" assertion.
 *
 * ⚠️ EACH FACE ONCE. `\uD83D\uDE05` sat in the second row twice until the
 * move here; a duplicate is two cells with one meaning and a key React warns
 * about.
 */
export const EMOJI = [
  '\uD83D\uDC4D', '\uD83D\uDC4F', '\uD83D\uDE4C', '\uD83D\uDCAA', '\uD83C\uDF89', '\uD83D\uDD25', '\u2B50', '\u2764\uFE0F',
  '\uD83D\uDE00', '\uD83D\uDE04', '\uD83D\uDE05', '\uD83D\uDE09', '\uD83D\uDE0A', '\uD83D\uDE0D', '\uD83E\uDD14',
  '\uD83D\uDE41', '\uD83D\uDE22', '\uD83D\uDE21', '\uD83D\uDE31', '\uD83E\uDD2F', '\uD83D\uDE34', '\uD83E\uDD79', '\uD83D\uDE4F',
  '\u2705', '\u274C', '\u26A0\uFE0F', '\u2757', '\u2753', '\uD83D\uDCCC', '\uD83D\uDCCE', '\uD83D\uDD17',
  '\uD83D\uDCC5', '\u23F0', '\u23F3', '\uD83D\uDCC8', '\uD83D\uDCC9', '\uD83D\uDCCA', '\uD83D\uDCB6', '\uD83E\uDDFE',
  '\uD83D\uDCE7', '\uD83D\uDCAC', '\uD83D\uDCDD', '\uD83D\uDCC1', '\uD83D\uDDD3\uFE0F', '\uD83D\uDEA7', '\uD83D\uDE80', '\uD83C\uDFAF'
];
