<?php

namespace Tests\Feature;

use Tests\UnitTestCase;

/**
 * The confirm-email strip and the time zone consent bar draw in the
 * product's own face, buttons included.
 *
 * ⚠️ NEITHER STRIP NAMED `var(--font-sans)`. `.piju-confirm` and
 * `.piju-timezone` are full-bleed bars above `.app-shell`
 * (resources/css/app.css), and neither set a `font-family` of its own —
 * uikit.min.css's `html { font-family: -apple-system, ... }` is what a
 * descendant with nothing more specific falls back to, so the whole strip
 * drew in the platform stack while every other sentence on the page drew in
 * `--font-sans` ('Hanken Grotesk', resources/css/tokens.css).
 *
 * ⚠️ AND THE TWO BARE `<button>` ELEMENTS NEEDED A SECOND FIX, NOT JUST THE
 * FIRST ONE. `.piju-timezone-act` and `.piju-timezone-dismiss`
 * (`TimezoneBanner.tsx`) are real `<button type="button">`s, and a `<button>`
 * does not inherit `font-family` from its ancestor on its own — that is
 * exactly what `.uk-button` and `.uk-icon` exist to override with their own
 * `font: inherit` in uikit.min.css, and nothing anywhere resets a BARE
 * `button`. So setting `font-family` on `.piju-timezone` alone would have
 * fixed the sentence beside the buttons and left the buttons themselves
 * drawing in the platform's control font. `.piju-confirm` has no button of
 * its own to match: its one act, `.piju-confirm-act`, is an `<a>`
 * (both `ConfirmEmailBanner.tsx` and `confirm-email-banner.blade.php` render
 * it as one), and an anchor already inherits with no UA rule fighting it.
 *
 * ⚠️ A GREP, DELIBERATELY, in the spirit of
 * {@see \SentientOS\Tests\Tasks\ReaderClockTest}: nothing in the PHP suite
 * renders this stylesheet or asks a browser what it computed, so the only
 * claim testable here is textual — that the three declarations exist, in the
 * right rules.
 */
final class BannerFontTest extends UnitTestCase
{
    private function css(): string
    {
        return (string) file_get_contents(base_path('resources/css/app.css'));
    }

    /**
     * `.piju-confirm-title`, `-detail` and the `-act` link set no
     * `font-family` of their own, so they all inherit whatever this rule
     * names.
     */
    public function test_the_confirm_email_strip_names_the_product_face(): void
    {
        // ⚠️ `^\s*font-family:`, NOT A BARE SUBSTRING SEARCH. A plain
        // `font-family:` needle also matches inside `x-font-family:` or a
        // comment that merely mentions the property — anchoring the
        // declaration to its own line is what makes this a real assertion
        // about a DECLARATION rather than about five characters appearing
        // anywhere in the block.
        $this->assertMatchesRegularExpression(
            '/^\.piju-confirm\s*\{[^}]*^\s*font-family:\s*var\(--font-sans\)/m',
            $this->css(),
            '.piju-confirm does not name var(--font-sans) — it draws in whatever '
                . "uikit.min.css's html rule leaves behind."
        );
    }

    /**
     * Same rule, same reason, for the consent bar's own words and mark.
     */
    public function test_the_timezone_strip_names_the_product_face(): void
    {
        $this->assertMatchesRegularExpression(
            '/^\.piju-timezone\s*\{[^}]*^\s*font-family:\s*var\(--font-sans\)/m',
            $this->css(),
            '.piju-timezone does not name var(--font-sans) — it draws in whatever '
                . "uikit.min.css's html rule leaves behind."
        );
    }

    /**
     * The one pair of bare `<button>`s in this family must inherit the
     * family their strip sets — a `<button>` does not do that by itself.
     */
    public function test_the_timezone_buttons_inherit_their_strips_font(): void
    {
        $this->assertMatchesRegularExpression(
            '/^\.piju-timezone-act,\n\.piju-timezone-dismiss\s*\{[^}]*^\s*font-family:\s*inherit/m',
            $this->css(),
            '.piju-timezone-act/.piju-timezone-dismiss do not inherit font-family — '
                . 'a bare <button> keeps drawing in the platform control font.'
        );
    }
}
