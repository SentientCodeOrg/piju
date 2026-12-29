<?php

namespace Tests\Feature;

use App\Support\Theme;
use Tests\UnitTestCase;

/**
 * The colours that come out of the database, on a dark ground — and the
 * accessibility setting that must still beat them.
 *
 * ⚠️ TEN COLOURS CHOSEN TO READ AT 14px ON WHITE. That is what
 * `SpaceColours`' own docblock says they are for, and it is the whole problem
 * on `#10131a`: the slate goes nearly invisible and the amber flares. The rows
 * are NOT migrated — a backfill that "fixed" somebody's green is a change
 * nobody asked for on a screen they never opened — so the lift happens at
 * paint time.
 *
 * ⚠️ AND IT IS A SECOND PROPERTY, NEVER THE SAME ONE. `--label-color:
 * color-mix(.., var(--label-color) ..)` on the element carrying the inline
 * value is a custom property referencing itself: invalid at computed-value
 * time, so the chip loses its colour instead of lifting it. `--label-color-ink`
 * is derived, and in the light theme it is an identity.
 *
 * ⚠️ THE ORDER IS THE BEHAVIOUR, AND THAT IS WHAT THE LAST TEST IS FOR.
 * `body.tasks-mute-colours` neutralises a row's own colour, and somebody who
 * turned colours off did it because colour was costing them. A dark-mode rule
 * that quietly reinstated a lifted `--label-color` would be the accessibility
 * setting overruled by the appearance setting next to it in the same form.
 */
class MuteBeatsDarkTest extends UnitTestCase
{
    private function tokensCss(): string
    {
        return Theme::css();
    }

    private function tasksCss(): string
    {
        // app.css imports shared/appearance.css (A1b), which now holds the mute rules.
        $css = dirname(__DIR__, 2) . '/resources/css/';

        return file_get_contents($css . 'app.css') . "\n" . file_get_contents($css . 'shared/appearance.css');
    }

    public function test_every_stored_colour_gets_a_derived_ink_in_both_themes(): void
    {
        $css = $this->tokensCss();

        foreach (Theme::LIFTED as $name) {
            // The light pass is an identity, so nothing moves for anybody today.
            $this->assertStringContainsString(
                sprintf('[style*="--%s"] {', $name),
                $css,
                sprintf('--%s has no derived ink at all', $name)
            );
            $this->assertStringContainsString(
                sprintf('--%s-ink: var(--%s);', $name, $name),
                $css,
                sprintf('--%s-ink is not an identity in the light theme', $name)
            );

            // And both dark contexts lift it. One without the other is a
            // reader on "system" seeing something the reader who chose dark
            // does not.
            $lift = sprintf('--%s-ink: color-mix(in srgb, var(--%s) 62%%, var(--ink));', $name, $name);
            $this->assertSame(
                2,
                substr_count($css, $lift),
                sprintf('--%s-ink must be lifted in BOTH dark contexts, system and chosen', $name)
            );
        }
    }

    /**
     * ⚠️ A DERIVED PROPERTY THAT REFERENCED ITSELF WOULD BE INVALID AT
     * COMPUTED-VALUE TIME AND SILENT ABOUT IT — the chip would simply lose its
     * colour. Asserted rather than remembered.
     */
    public function test_no_lift_rewrites_the_property_it_reads(): void
    {
        foreach (Theme::LIFTED as $name) {
            $this->assertStringNotContainsString(
                sprintf('--%s: color-mix(in srgb, var(--%s)', $name, $name),
                $this->tokensCss(),
                sprintf('--%s is defined in terms of itself', $name)
            );
        }
    }

    /**
     * ⚠️ A STORED COLOUR IS SOMETIMES A GROUND WITH A WORD ON IT, and the lift
     * does not reach that case — the lift rewrites what the colour is used as
     * INK for. `.tasks-note-label` paints the label's own hex as its background
     * and prints the label's name on top, so the text has to be dark in BOTH
     * themes, because the ground it sits on is the same pale amber in both.
     *
     * ⚠️ THIS IS THE ASSERTION THAT WOULD HAVE CAUGHT IT. With `--ink` there,
     * #e7ecf5 on #f59e0b measured 1.81:1 — a chip whose word could not be read
     * at all on a dark page, while every test passed. `--on-colour` is 8.65:1
     * on the same chip, and is byte-identical to `--ink` in the light theme, so
     * nothing moved for anybody who never turns the lights off.
     *
     * ⚠️ THE FLOOR IS 3:1 AND SLATE IS WHY. #64748b is the darkest of the ten
     * and comes out at 3.07:1 light, 3.90 dark. Raising the floor means moving
     * a colour somebody chose, which is not this test's business.
     */
    public function test_dark_ink_reads_on_every_colour_a_reader_can_store(): void
    {
        $problems = [];

        foreach ([Theme::LIGHT, Theme::DARK] as $theme) {
            $tokens = Theme::tokens($theme) + Theme::tokens(Theme::LIGHT);

            foreach (\App\Services\SpaceColours::CHOICES as $name => $hex) {
                $ratio = $this->contrast($tokens['on-colour'], $hex);

                if ($ratio < 3.0) {
                    $problems[] = sprintf('%s: --on-colour on %s (%s) is %.2f:1', $theme, $name, $hex, $ratio);
                }
            }
        }

        $this->assertSame([], $problems, "Stored colours nobody can read a word on:\n" . implode("\n", $problems));
    }

    /**
     * ⚠️ AND NOTHING MAY PUT `--ink` ON ONE OF THOSE GROUNDS AGAIN. The rule is
     * the one thing the ratio above cannot see: a stylesheet is free to pair a
     * stored background with theme-following text and the numbers would still
     * be fine on their own.
     */
    public function test_no_stored_colour_ground_takes_theme_following_ink(): void
    {
        $css = $this->tasksCss();

        // The label chip is the one place a stored colour is a ground with a
        // word on it; if a second appears it belongs on this list.
        $this->assertMatchesRegularExpression(
            '/\.tasks-note-label \{[^}]*background: var\(--label-color[^}]*color: var\(--on-colour\)/s',
            $css,
            '.tasks-note-label must print its name in --on-colour, which does not invert'
        );
    }

    /**
     * @param string $hex
     * @return float
     */
    private function luminance(string $hex): float
    {
        $hex = ltrim($hex, '#');
        $channels = [];

        foreach ([0, 2, 4] as $offset) {
            $value = hexdec(substr($hex, $offset, 2)) / 255;
            $channels[] = $value <= 0.04045 ? $value / 12.92 : (($value + 0.055) / 1.055) ** 2.4;
        }

        return 0.2126 * $channels[0] + 0.7152 * $channels[1] + 0.0722 * $channels[2];
    }

    /**
     * @param string $a
     * @param string $b
     * @return float
     */
    private function contrast(string $a, string $b): float
    {
        $one = $this->luminance($a);
        $two = $this->luminance($b);

        if ($one < $two) {
            [$one, $two] = [$two, $one];
        }

        return ($one + 0.05) / ($two + 0.05);
    }

    /**
     * ⚠️ THE PAGE GROUND IS PAINTED BY A RULE THAT DOES NOT ASK `:has()`.
     * `layouts/admin.blade.php` used to put `uk-background-muted` on <body> and
     * that came off when the theme took the page over — leaving only
     * `body:has(.tasks-shell)`, a gradient that matches a page WITH a shell.
     * Focus has none, so it painted on the browser's own canvas: pure white in
     * the light theme where the grey belongs.
     */
    public function test_the_page_ground_is_painted_without_a_shell(): void
    {
        $shell = (string) file_get_contents(dirname(__DIR__, 2) . '/resources/css/dispatch-shell.css');

        $this->assertMatchesRegularExpression(
            '/body\.app-chrome \{[^}]*background: var\(--paper\)/s',
            $shell,
            'nothing paints the body, so a page with no .tasks-shell has no ground'
        );

        // ⚠️ THE BODY TAG, NOT THE FILE. The comment above it names the class
        // it no longer wears, and a scan of the whole layout would fail on the
        // explanation rather than on the markup.
        //
        // ⚠️ `resources/views/inertia.blade.php`, NOT `layouts/admin.blade.php`.
        // The two-layer layout chain is gone — inertia.blade.php is the only
        // view left writing a `<body>` tag for this product, and its own class
        // list is composed from the same rule `layouts/admin.blade.php` used to
        // apply, minus `uk-background-muted`, which never came back.
        $layout = (string) file_get_contents(dirname(__DIR__, 2) . '/resources/views/inertia.blade.php');

        $this->assertSame(1, preg_match('/<body[^>]*>/', $layout, $tag));
        $this->assertStringNotContainsString(
            'uk-background-muted',
            $tag[0],
            'UIkit\'s own grey must not come back onto the element the theme owns'
        );
    }

    /**
     * ⚠️ MUTE WINS BECAUSE IT SETS THE SOURCE, not because it is later in the
     * file. `body.tasks-mute-colours [style*="--choice-color"]` overrides
     * `--choice-color` itself with `!important`, and every derived ink is made
     * out of that — so muting propagates rather than racing.
     */
    public function test_muting_colours_still_wins_on_a_dark_ground(): void
    {
        $tasks = $this->tasksCss();

        foreach (['--choice-color', '--label-color', '--lane-color', '--identity-color', '--chip-accent'] as $name) {
            $this->assertMatchesRegularExpression(
                '/body\.tasks-mute-colours \[style\*="' . preg_quote($name, '/') . '"\][^\n]*!important/',
                $tasks,
                $name . ' is no longer muted for a reader who turned colours off'
            );
        }

        // ⚠️ AND THE MUTE RULE MUST NOT TARGET THE DERIVED NAME. Muting
        // `--choice-color-ink` instead would leave the SOURCE coloured, so
        // every fill and every border drawn from it would stay bright while
        // only the text went grey.
        $this->assertStringNotContainsString('--choice-color-ink: var(--muted)', $tasks);
    }
}
