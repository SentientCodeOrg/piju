<?php

namespace App\Services;

/**
 * One emoji, and the reasons a string is not one.
 *
 * ⚠️ THE CHECK IS "ONE GRAPHEME", NOT "ONE CHARACTER" AND NOT A BYTE COUNT.
 * 👩🏽‍🚀 is four code points joined by zero-width joiners and 15 UTF-8 bytes; a
 * flag is two regional indicators; a couple holding hands runs to ten code
 * points and 35 bytes. `strlen($e) === 4` refuses all of them and
 * `mb_strlen($e) === 1` refuses most, because both ask how the string is
 * ENCODED — what a reader typed is ONE character on their screen, which is
 * what `\X` matches and nothing else does.
 *
 * ⚠️ `mb_strlen` STILL APPEARS BELOW, AND IT IS NOT THAT CHECK. It is the
 * column's width in the unit Postgres measures a varchar in, and it is a
 * backstop against a pathological grapheme rather than the rule.
 *
 * ⚠️ AND IT MUST ACTUALLY BE AN EMOJI, not merely one grapheme. Without the
 * second test the field is a one-character text box: "A" is one grapheme, so is
 * "!", and a board's face would be a letter in a font nobody chose. This is
 * a picker with a text field beside it, not a rename.
 *
 * ⚠️ IT IS PRESENTATION-SAFE BY CONSTRUCTION rather than by escaping. What
 * survives this is a handful of code points from the emoji blocks — no markup
 * can be spelled with them, so the value reaching a Blade `{{ }}` cannot be
 * anything but a picture. Blade escapes it anyway; this is why the column can
 * also be read by the offline cache and the JSON payloads without a second
 * opinion about what is in it.
 *
 * @package App\Services
 */
final class SpaceEmoji
{
    /**
     * What the column can hold, in CHARACTERS. Matches the migration.
     *
     * ⚠️ CHARACTERS, BECAUSE THAT IS WHAT `varchar(32)` COUNTS. Postgres
     * measures a varchar in characters, not bytes — and this constant was
     * spent as a byte cap, which refused emoji the column would have taken
     * happily: 👨🏻‍❤️‍💋‍👨🏻 is one grapheme, ten code points and 35 UTF-8 bytes, so
     * `strlen() > 32` threw it out with a message saying it was not a single
     * emoji. It is one emoji, and it fits.
     *
     * ⚠️ AND `max:32` IN SpaceRequest MEANS THE SAME THING. Laravel measures a
     * string rule with `mb_strlen`, so the form and this agree without either
     * having to say which unit it meant.
     */
    public const MAX_LENGTH = 32;

    /**
     * The blocks a character has to come from for this to be an emoji.
     *
     * Deliberately broad rather than exhaustive: the pictographs, the
     * symbols-and-arrows range that carries ✅ ⚠ ➡, the regional indicators
     * that spell flags, and the variation selector that turns an old symbol
     * into its coloured form. A character outside all of these — a letter, a
     * digit, a punctuation mark, a CJK glyph — is not a face for a board.
     */
    private const EMOJI = '/[\x{1F000}-\x{1FAFF}\x{1F1E6}-\x{1F1FF}\x{2600}-\x{27BF}\x{2B00}-\x{2BFF}\x{2190}-\x{21FF}\x{2300}-\x{23FF}\x{FE0F}\x{00A9}\x{00AE}]/u';

    /**
     * Whether this string is exactly one emoji.
     *
     * @param mixed $value
     * @return bool
     */
    public static function isOne(mixed $value): bool
    {
        if (!is_string($value) || $value === '' || mb_strlen($value) > self::MAX_LENGTH) {
            return false;
        }

        // ⚠️ `\X` IS THE GRAPHEME, and `/u` is what makes it one. Without the
        // modifier PCRE reads the bytes, and a four-byte emoji is four
        // "characters" that fail the anchors.
        if (preg_match('/^\X$/u', $value) !== 1) {
            return false;
        }

        return preg_match(self::EMOJI, $value) === 1;
    }

    /**
     * The value as it should be stored: the emoji, or null for "none".
     *
     * ⚠️ AN EMPTY STRING IS "NONE", NOT A REFUSAL. Clearing the field is how a
     * reader takes the emoji off, and a rule that only accepted emoji would
     * make that impossible — the panel would need a second endpoint to say
     * nothing.
     *
     * @param mixed $value
     * @return string|null
     */
    public static function normalise(mixed $value): ?string
    {
        if (!is_string($value)) {
            return null;
        }

        $trimmed = trim($value);

        return $trimmed === '' ? null : $trimmed;
    }

    /**
     * The emoji the picker offers, in the groups it draws them in.
     *
     * ⚠️ A CURATED GRID, NOT EVERY EMOJI THERE IS. The full set is some 3,700
     * pictures and needs a search box, a keyword index per locale and a virtual
     * list to draw at all — and the field beside this grid already accepts
     * anything a reader can type, including from their own operating system's
     * picker (⌃⌘Space, Win+.). So this is the eighty that answer "what is this
     * board", and the text field is the escape hatch for the other 3,620.
     *
     * The group keys are translation keys, `tasks.emoji_group_<key>`.
     *
     * @return array<string, array<int, string>>
     */
    public static function catalogue(): array
    {
        return [
            'work' => ['📥', '📋', '🗂️', '📁', '📝', '📌', '✅', '🗓️', '⏰', '🎯', '🚀', '🧭'],
            'people' => ['👥', '🤝', '💬', '❤️', '🎓', '📣', '✉️', '🙌', '👋', '🧑‍💻', '🧑‍🎨', '🧑‍🔧'],
            'money' => ['💰', '💳', '🧾', '📈', '📉', '🏦', '🛒', '🎁'],
            'making' => ['💻', '🐛', '⚙️', '🔧', '🧪', '🎨', '📷', '🎬', '🎵', '🖨️', '🛠️', '🧱'],
            'places' => ['🏢', '🏠', '🏪', '🌍', '✈️', '🚚', '📚', '🍽️', '☕', '🌱', '🌳', '☀️'],
            'symbols' => ['⭐', '🔖', '💡', '🛡️', '🏆', '🏷️', '🔔', '🔑', '🧩', '🔥', '⚠️', '♻️'],
        ];
    }
}
