<?php

namespace Tests\Unit\Tasks;

use App\Services\SpaceEmoji;
use App\Services\SpaceGlyph;
use App\Services\SpaceIcons;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * The catalogue a board picks its face from, and what counts as an emoji.
 *
 * ⚠️ NO CONTAINER AND NO SCHEMA. Every one of these is a pure function over
 * constants, so this extends PHPUnit's own TestCase — the rule AGENTS.md states
 * for `tests/Unit`, and the difference between a tenth of a second and ten.
 *
 * @package Tests\Unit\Tasks
 */
final class SpaceFaceCatalogueTest extends TestCase
{
    /**
     * ⚠️ THE FAILURE THIS CATCHES IS AN ICON THAT QUIETLY STOPS BEING OFFERED.
     * The picker draws {@see SpaceIcons::grouped()}, so a choice nobody listed
     * in a group is in the catalogue, passes `offers()`, and is on no screen.
     */
    public function test_every_choice_is_in_exactly_one_group(): void
    {
        $seen = [];

        foreach (SpaceIcons::GROUPS as $group => $keys) {
            foreach ($keys as $key) {
                $this->assertArrayHasKey($key, SpaceIcons::CHOICES, "{$group} names an icon that does not exist: {$key}");
                $seen[$key] = ($seen[$key] ?? 0) + 1;
            }
        }

        foreach (array_keys(SpaceIcons::CHOICES) as $key) {
            $this->assertSame(1, $seen[$key] ?? 0, "Icon {$key} is in " . ($seen[$key] ?? 0) . ' groups, not one.');
        }
    }

    /** The picker is built from the groups, so it must hold all of them. */
    public function test_the_grouped_catalogue_draws_every_choice(): void
    {
        $drawn = 0;

        foreach (SpaceIcons::grouped() as $choices) {
            $drawn += count($choices);
        }

        $this->assertSame(count(SpaceIcons::CHOICES), $drawn);
        $this->assertGreaterThan(16, $drawn, 'The catalogue was expanded; it should stay expanded.');
    }

    /**
     * ⚠️ THE CLASS IS WHAT IS STORED ON THE ROW. Two keys sharing one class
     * would make `offers()` answer for a board whose icon the picker draws
     * twice, lit in two places at once.
     */
    public function test_no_two_choices_share_a_class(): void
    {
        $this->assertSame(
            count(SpaceIcons::CHOICES),
            count(array_unique(array_values(SpaceIcons::CHOICES)))
        );
    }

    /** A class name and nothing that could carry a second attribute. */
    public function test_every_class_is_a_plain_font_awesome_class(): void
    {
        foreach (SpaceIcons::CHOICES as $key => $class) {
            $this->assertMatchesRegularExpression('/^fas fa-[a-z0-9-]+$/', $class, "Icon {$key}");
        }
    }

    // ------------------------------------------------------------ the emoji

    /**
     * ⚠️ GRAPHEMES, NOT BYTES OR CHARACTERS. Every one of these is ONE picture
     * on a reader's screen and more than one code point underneath, which is
     * exactly what a naive length check refuses.
     *
     */
    #[DataProvider('oneEmoji')]
    public function test_a_single_emoji_is_accepted(string $emoji): void
    {
        $this->assertTrue(SpaceEmoji::isOne($emoji), $emoji . ' should be one emoji');
        // ⚠️ CHARACTERS, WHICH IS WHAT `varchar(32)` COUNTS. Asserted in bytes,
        // this passed while the rule itself refused 👨🏻‍❤️‍💋‍👨🏻 — one grapheme, ten
        // code points, 35 bytes — for being too long for a column that would
        // have taken it.
        $this->assertLessThanOrEqual(SpaceEmoji::MAX_LENGTH, mb_strlen($emoji), $emoji . ' must fit the column');
    }

    /** @return array<int, array{0: string}> */
    public static function oneEmoji(): array
    {
        return [
            ['🌱'],
            ['⭐'],
            ['⚠️'],
            ['🇮🇹'],
            ['👩🏽‍🚀'],
            ['🧑‍💻'],
            ['♻️'],
            // Ten code points and 35 UTF-8 bytes — one picture, and the one a
            // byte cap threw out.
            ['👨🏻‍❤️‍💋‍👨🏻'],
        ];
    }

    /**
     * ⚠️ AND THE FIELD IS NOT A ONE-CHARACTER TEXT BOX. "A" is one grapheme;
     * so is "!". Without the second half of the check a board's face would be
     * a letter in whatever font the page happens to be using.
     *
     */
    #[DataProvider('notOneEmoji')]
    public function test_anything_else_is_refused(mixed $value): void
    {
        $this->assertFalse(SpaceEmoji::isOne($value));
    }

    /** @return array<int, array{0: mixed}> */
    public static function notOneEmoji(): array
    {
        return [
            [''],
            ['A'],
            ['!'],
            ['7'],
            ['🌱🌱'],
            ['🌱 '],
            ['<script>'],
            ['字'],
            [null],
            [42],
            [str_repeat('🌱', 12)],
        ];
    }

    /** Clearing the field is how a face comes off, so empty is a value. */
    public function test_normalise_reads_blank_as_none(): void
    {
        $this->assertNull(SpaceEmoji::normalise(''));
        $this->assertNull(SpaceEmoji::normalise('   '));
        $this->assertNull(SpaceEmoji::normalise(null));
        $this->assertSame('🌱', SpaceEmoji::normalise(' 🌱 '));
    }

    /** Every emoji the picker offers has to pass the rule the field applies. */
    public function test_every_offered_emoji_is_one_the_field_would_accept(): void
    {
        foreach (SpaceEmoji::catalogue() as $group => $emoji) {
            foreach ($emoji as $one) {
                $this->assertTrue(SpaceEmoji::isOne($one), "{$group} offers {$one}, which the field would refuse");
            }
        }
    }

    // ----------------------------------------------------------- precedence

    /**
     * ⚠️ PICTURE, THEN EMOJI, THEN GLYPH — the order five views and the rail
     * all draw by. The failure this catches is a board that shows its logo on
     * one screen and a grey rectangle on the next.
     */
    public function test_the_face_is_the_most_deliberate_thing_the_board_wears(): void
    {
        $board = (object) [
            'id' => 7,
            'icon' => 'fas fa-star',
            'icon_emoji' => '🌱',
            'icon_path' => null,
        ];

        $this->assertSame('emoji', SpaceGlyph::of($board)['kind']);
        $this->assertSame('🌱', SpaceGlyph::of($board)['emoji']);

        $board->icon_emoji = null;
        $this->assertSame('class', SpaceGlyph::of($board)['kind']);
        $this->assertSame('fas fa-star', SpaceGlyph::of($board)['class']);
    }

    /** A board with nothing at all is still drawn. */
    public function test_a_board_with_no_face_falls_back_rather_than_drawing_a_hole(): void
    {
        $face = SpaceGlyph::of((object) ['id' => 1, 'icon' => null, 'icon_emoji' => null, 'icon_path' => null]);

        $this->assertSame('class', $face['kind']);
        $this->assertSame(SpaceGlyph::DEFAULT_CLASS, $face['class']);
        $this->assertNull($face['emoji']);
        $this->assertNull($face['url']);
    }

    /**
     * ⚠️ THE COLUMN IS RE-CHECKED ON THE WAY OUT. A row can predate the rule
     * that now guards the field — the same argument the space card makes about
     * a colour that is not a hex — and what a bad row must not do is reach a
     * screen.
     */
    public function test_a_stored_value_that_is_not_an_emoji_is_ignored(): void
    {
        $face = SpaceGlyph::of((object) [
            'id' => 3,
            'icon' => 'fas fa-star',
            'icon_emoji' => '<b>x</b>',
            'icon_path' => null,
        ]);

        $this->assertSame('class', $face['kind']);
        $this->assertNull($face['emoji']);
    }

    /** A bare `fa-rocket` (dev-seed data) draws nothing; every other spelling is kept as stored. */
    public function test_a_class_with_no_style_prefix_gets_one(): void
    {
        $class = fn (?string $icon) => SpaceGlyph::of((object) ['id' => 1, 'icon' => $icon, 'icon_emoji' => null, 'icon_path' => null])['class'];

        $this->assertSame('fas fa-rocket', $class('fa-rocket'));
        $this->assertSame('fas fa-rocket', $class(' fa-rocket '));
        $this->assertSame('fas fa-rocket', $class('fas fa-rocket'));
        $this->assertSame('fa-solid fa-rocket', $class('fa-solid fa-rocket'));
        $this->assertSame('far fa-star', $class('far fa-star'));
        $this->assertSame(SpaceGlyph::DEFAULT_CLASS, $class(''));
    }
}
