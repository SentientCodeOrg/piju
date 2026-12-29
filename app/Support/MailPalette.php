<?php

namespace App\Support;

use RuntimeException;

/**
 * The palette an email may use — the product's own tokens, minus the ones no
 * mail client can read.
 *
 * ⚠️ EMAIL CANNOT HAVE THE CUSTOM PROPERTIES. `var(--accent)` resolves in a
 * browser and in nothing else: Gmail, Outlook and every webmail rewrite the
 * body they are given, and a declaration whose value they cannot resolve is
 * dropped rather than guessed at — which paints black text on a black ground
 * rather than erroring. So a mail carries LITERALS, and this class is where
 * they come from, so that `config/theme.php` stays the one place a colour is
 * decided (the rule that file's own header states).
 *
 * ⚠️ AND NOT EVERY TOKEN IS A LITERAL. `--hover` and the two shadows are
 * `color-mix()` calls, which is the same problem one layer down — a mail that
 * inlined one would ship `background: color-mix(in srgb, #1e293b 6%, transparent)`
 * to Outlook. {@see swatch()} refuses anything that is not a plain `#rrggbb`,
 * so a token that becomes a function is a thrown exception at render rather
 * than an invisible row in somebody's inbox.
 *
 * @package App\Support
 */
final class MailPalette
{
    /**
     * One theme's literal colours, keyed by token name without the `--`.
     *
     * @param string $theme {@see Theme::LIGHT} or {@see Theme::DARK}
     * @return array<string, string>
     */
    public static function literals(string $theme = Theme::LIGHT): array
    {
        return array_filter(
            Theme::tokens($theme),
            static fn (string $value): bool => self::isLiteral($value)
        );
    }

    /**
     * One colour, or a thrown exception.
     *
     * @param string $token Token name without the `--`.
     * @param string $theme
     * @return string
     */
    public static function swatch(string $token, string $theme = Theme::LIGHT): string
    {
        $literals = self::literals($theme);

        if (!isset($literals[$token])) {
            throw new RuntimeException(sprintf(
                'theme.%s.%s is not a literal colour an email can carry.',
                $theme,
                $token
            ));
        }

        return $literals[$token];
    }

    /**
     * Every colour a mail template asks for, both themes, ready to interpolate.
     *
     * ⚠️ THE DARK MAP FALLS BACK TO LIGHT RATHER THAN TO NOTHING.
     * {@see Theme::tokens()} answers `[]` for a theme `config/theme.php` does
     * not declare — a deliberate answer rather than an error, because the
     * product shipped light-only for a while. A mail whose dark block was
     * built from that empty map would emit `background: !important` into a
     * `@media (prefers-color-scheme: dark)` block, so the dark half is simply
     * the light half until there is a dark map to differ from.
     *
     * @param string[] $tokens
     * @return array{light: array<string, string>, dark: array<string, string>}
     */
    public static function pair(array $tokens): array
    {
        $light = [];
        $dark = [];

        $darkLiterals = self::literals(Theme::DARK);

        foreach ($tokens as $token) {
            $light[$token] = self::swatch($token, Theme::LIGHT);
            $dark[$token] = $darkLiterals[$token] ?? $light[$token];
        }

        return ['light' => $light, 'dark' => $dark];
    }

    /**
     * @param string $value
     * @return bool
     */
    private static function isLiteral(string $value): bool
    {
        return preg_match('/^#[0-9A-Fa-f]{3,8}$/', $value) === 1;
    }
}
