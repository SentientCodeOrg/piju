<?php

namespace App\Services;

use App\Models\Space;

/**
 * What a board's face IS, asked in one place.
 *
 * A board can wear three things now — a picture somebody uploaded, an emoji, or
 * one of {@see SpaceIcons}'s glyphs — and five Blade files, the rail, four JSON
 * payloads and the offline cache all draw it. Precedence written out in each of
 * them is nine chances to disagree, and the way that disagreement shows is a
 * board with a logo on the boards page and a grey rectangle in the rail.
 *
 * ⚠️ PICTURE, THEN EMOJI, THEN GLYPH, and the order is not arbitrary: it is
 * most-deliberate first. Nobody uploads a picture by accident, an emoji is
 * chosen, and the glyph is the one every board has whether or not anybody
 * looked at it. It is also what makes REMOVING a face work as a reader expects
 * — take the picture off and the emoji underneath comes back, take that off and
 * the board is a glyph again, which is where it started.
 *
 * ⚠️ AND IT NEVER RETURNS "NOTHING". A board with no icon at all is a hole in a
 * heading, so the glyph falls back to {@see SpaceIcons::FALLBACK}'s stand-in —
 * the same `fas fa-table-columns` every view here spelled out by hand.
 *
 * @package App\Services
 */
final class SpaceGlyph
{
    /**
     * The glyph a board with nothing chosen is drawn as.
     *
     * ⚠️ NOT `SpaceIcons::FALLBACK`, WHICH IS THE INBOX. That constant answers
     * "what does a NEW board get" and this one answers "what do we draw for a
     * board that has nothing" — the five views this replaces all said
     * `fas fa-table-columns`, and changing what they draw was not part of
     * giving them a picture.
     */
    public const DEFAULT_CLASS = 'fas fa-table-columns';

    /**
     * The face of one board.
     *
     * @param Space|object|null $space Anything carrying icon, icon_emoji and
     *        icon_path — the payload rows in TaskSpacePins and TaskStatsReport
     *        are `stdClass` selected straight out of the table.
     * @return array{kind: string, class: string, emoji: ?string, url: ?string}
     */
    public static function of(mixed $space): array
    {
        $class = self::classOf($space);
        $emoji = self::emojiOf($space);
        $url = self::urlOf($space);

        return [
            'kind' => $url !== null ? 'image' : ($emoji !== null ? 'emoji' : 'class'),
            // ⚠️ THE CLASS RIDES ALONG WHATEVER THE KIND IS. It is what the
            // face falls back to when the picture is taken off, and what an
            // older client that knows only `icon` will draw.
            'class' => $class,
            'emoji' => $emoji,
            'url' => $url,
        ];
    }

    /**
     * The three fields as a JSON payload names them.
     *
     * Used by the rail, the sync feed and the board pickers, so a client draws
     * the same face the server would.
     *
     * @param Space|object|null $space
     * @return array{icon: string, icon_emoji: ?string, icon_url: ?string}
     */
    public static function payload(mixed $space): array
    {
        $face = self::of($space);

        return [
            'icon' => $face['class'],
            'icon_emoji' => $face['emoji'],
            'icon_url' => $face['url'],
        ];
    }

    /**
     * @param Space|object|null $space
     * @return string
     */
    private static function classOf(mixed $space): string
    {
        $icon = is_object($space) ? ($space->icon ?? null) : null;

        if (!is_string($icon) || trim($icon) === '') {
            return self::DEFAULT_CLASS;
        }

        // ⚠️ A BARE `fa-rocket` DRAWS NOTHING — Font Awesome needs a style class beside it.
        if (preg_match('/(^|\s)fa-[a-z0-9-]+/', $icon) && !preg_match('/(^|\s)(fa|fas|far|fal|fab|fad|fat|fa-(solid|regular|light|thin|duotone|brands))(\s|$)/', $icon)) {
            return 'fas ' . trim($icon);
        }

        return $icon;
    }

    /**
     * @param Space|object|null $space
     * @return string|null
     */
    private static function emojiOf(mixed $space): ?string
    {
        $emoji = is_object($space) ? ($space->icon_emoji ?? null) : null;

        // ⚠️ RE-CHECKED ON THE WAY OUT, NOT TRUSTED BECAUSE IT IS IN A COLUMN.
        // The rule that put it there is SpaceEmoji's, and a row can predate a
        // rule — the same argument the space card makes about a colour that is
        // not a hex.
        return SpaceEmoji::isOne($emoji) ? (string) $emoji : null;
    }

    /**
     * @param Space|object|null $space
     * @return string|null
     */
    private static function urlOf(mixed $space): ?string
    {
        if (!is_object($space)) {
            return null;
        }

        $path = $space->icon_path ?? null;
        $id = (int) ($space->id ?? 0);

        if ($id === 0 || !is_string($path) || trim($path) === '') {
            return null;
        }

        return SpaceImage::urlFor($id, $path);
    }
}
