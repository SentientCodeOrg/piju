<?php

namespace App\Services;

/**
 * What counts as an emoji when somebody reacts to a comment.
 *
 * ⚠️ A SHAPE TEST, NOT AN ALLOWLIST OF CHARACTERS. The drawer offers a handful
 * of one-press reactions and a grid behind them, but the reader's OWN operating
 * system picker is a keystroke away and whatever it inserts should land here —
 * an allowlist would mean a deploy every time somebody wants a different face.
 *
 * ⚠️ AND IT IS STILL A GATE. The column would otherwise hold any 32 bytes
 * somebody posted: a word, a URL, a fragment of markup. A reaction is drawn
 * as itself in the thread, so what may be stored has to be narrower than
 * "a short string".
 *
 * @package App\Services
 */
class ReactionEmoji
{
    /**
     * The longest sequence accepted, in bytes.
     *
     * ⚠️ THE COLUMN IS 32 AND SO IS THIS. A family-of-four sequence is 25 bytes
     * and is the longest thing Unicode currently composes; anything past that
     * is somebody probing rather than reacting, and letting it through would
     * mean MySQL truncating a reaction into a different one.
     */
    public const MAX_BYTES = 32;

    /**
     * One emoji, with the pieces Unicode lets one be built from.
     *
     * Two shapes, and they are separate branches on purpose.
     *
     * A **keycap** is `0`-`9`, `#` or `*` followed by U+20E3, optionally with
     * the variation selector between them. The suffix is REQUIRED.
     *
     * ⚠️ IT USED TO SHARE THE TAIL BELOW, WHICH MADE `5` AN EMOJI. The keycap
     * base sat in the same alternation as the pictographs and inherited its
     * `*` quantifier, so zero modifiers was a match and `isOne('5')`,
     * `isOne('#')` and `isOne('*')` all returned true — a bare ASCII character
     * stored as a reaction and drawn as a chip in everybody's thread, past the
     * one class that exists to stop exactly that.
     *
     * Everything else is a **pictograph** or a regional indicator, followed by
     * any number of the modifiers that attach to one: the variation selector
     * that asks for the coloured form, a skin tone, a combining mark, a second
     * regional indicator for a flag, and ZWJ-joined pictographs for the
     * composed sequences (a person plus a laptop, a family). No U+20E3 here —
     * a keycap on a pictograph is not a sequence Unicode defines.
     */
    private const PATTERN = '/^(?:'
        . '[0-9#*]\x{FE0F}?\x{20E3}'
        . '|(?:\p{Extended_Pictographic}|\p{Regional_Indicator})'
        . '(?:\x{FE0F}|\p{Mn}|\x{200D}(?:\p{Extended_Pictographic}|\p{Regional_Indicator})'
        . '|\p{Regional_Indicator}|[\x{1F3FB}-\x{1F3FF}])*'
        . ')$/u';

    /**
     * Whether a posted string is one emoji and nothing else.
     *
     * ⚠️ THE BYTE LENGTH FIRST. `preg_match` on a pathological string is work
     * this can decline to do, and the answer for anything longer than the
     * column is "no" regardless of what it is made of.
     *
     * @param string $emoji
     * @return bool
     */
    public static function isOne(string $emoji): bool
    {
        if ($emoji === '' || strlen($emoji) > self::MAX_BYTES) {
            return false;
        }

        return preg_match(self::PATTERN, $emoji) === 1;
    }
}
