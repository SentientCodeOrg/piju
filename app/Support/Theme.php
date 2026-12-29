<?php

namespace App\Support;

use RuntimeException;

/**
 * The token block, rendered once and read by everything that needs it.
 *
 * ⚠️ TWO CALLERS, ONE RENDERER, WHICH IS THE WHOLE POINT. `theme:css` writes
 * `resources/css/tokens.css` for the application; `partials.theme-tokens`
 * renders the same declarations inline for the sign-in layout and the error
 * layout, neither of which may depend on a build. Two renderings that agreed
 * by hand would be the third copy of the palette this replaces.
 *
 * ⚠️ EVERY VALUE IS VALIDATED, AND NOT AS A FORMALITY. What comes out of here
 * is interpolated into a `<style>` element with `{!! !!}`. Nothing in
 * `config/theme.php` is user input today, but a token layer is exactly the
 * thing somebody later wires to a workspace's branding, and a `</style>`
 * arriving through a config value would be script injection with a trusted
 * shape. The allowlist below is narrow on purpose: widen it deliberately, with
 * a reason, rather than because a value bounced.
 *
 * @package App\Support
 */
final class Theme
{
    /**
     * What a token value may contain.
     *
     * Hex, `rgb()`/`rgba()`, a font stack with quoted family names, the lengths
     * and negative offsets a shadow needs, and the commas and spaces between
     * them. No `;`, no `{`, no `}`, no `<`, no `>`, no `@`, no backslash — the
     * five characters that would let a value leave its declaration and the two
     * that would let it leave the element.
     */
    private const ALLOWED = "/^[#0-9A-Za-z .,()%\\-'\\/]+$/";

    /** The palette a reader gets when they have not asked for the other one. */
    public const LIGHT = 'light';

    /** The other one. */
    public const DARK = 'dark';

    /**
     * The colours that come out of the DATABASE, and the ink derived from each.
     *
     * ⚠️ A SPACE, A LABEL AND A FIELD CHOICE ALL STORE A HEX SOMEBODY PICKED,
     * and `SpaceColours`' docblock says what those ten were chosen for: to read
     * at 14px ON WHITE. On `#10131a` the slate is nearly invisible and the
     * amber is a flare. The data is not migrated and must not be — it is
     * user-chosen, it is right for the light theme, and a backfill that
     * "fixed" somebody's green is a change nobody asked for on a screen they
     * never opened.
     *
     * ⚠️ SO THE ADJUSTMENT IS A SECOND PROPERTY, NEVER THE SAME ONE. Writing
     * `--label-color: color-mix(.., var(--label-color) ..)` on the element that
     * carries the inline value is a custom property referencing itself, which
     * is invalid at computed-value time — the chip loses its colour entirely
     * rather than lifting it. `--label-ink` is derived from `--label-color`,
     * and in the light theme it IS `--label-color`, so nothing moves.
     *
     * ⚠️ AND `mute_colours` STILL WINS, for free. It sets the SOURCE property
     * with `!important`, so a derived ink made out of it is muted too — where a
     * dark-mode rule that rewrote the same property would have raced it.
     *
     * @var array<int, string>
     */
    public const LIFTED = [
        'choice-color',
        'label-color',
        'lane-color',
        'chip-accent',
        'identity-color',
        'bar-color',
        'answer-color',
    ];

    /**
     * How much of the stored colour survives the lift on a dark ground. The
     * rest is `--ink`, which is nearly white there — so a hue keeps its
     * identity and gains the lightness it needs to be read.
     */
    private const LIFT = '62%';

    /**
     * The light tokens, in the order `config/theme.php` declares them.
     *
     * ⚠️ ORDER IS PART OF THE OUTPUT. Two runs of `theme:css` that emitted the
     * same tokens in different orders would show as a diff on every build, and
     * `--check` would call a current file stale.
     *
     * @return array<string, string>
     */
    public static function tokens(string $theme = self::LIGHT): array
    {
        /** @var mixed $set */
        $set = config('theme.' . $theme);

        // ⚠️ AN ABSENT DARK MAP IS AN ANSWER, NOT AN ERROR, and it used to
        // throw. `config('theme.dark')` is null when the key is not there, so
        // the old `!is_array($set)` guard fired for it — which made the
        // `tokens(DARK) === []` branches in blocks() and accentBlocks()
        // unreachable and turned "ship light only" into a failed `theme:css`
        // and a failed deploy. The LIGHT palette is still required: a product
        // with no colours at all is a bug every time.
        if ($theme !== self::LIGHT && ($set === null || $set === [])) {
            return [];
        }

        if (!is_array($set) || $set === []) {
            throw new RuntimeException(sprintf('config/theme.php declares no %s tokens.', $theme));
        }

        $tokens = [];

        foreach ($set as $name => $value) {
            $name = (string) $name;

            // ⚠️ THE NAME IS AS DANGEROUS AS THE VALUE and gets its own check:
            // it is the left-hand side of a declaration, so a colon or a brace
            // in one escapes just as completely.
            if (preg_match('/^[a-z][a-z0-9-]*$/', $name) !== 1) {
                throw new RuntimeException(sprintf('theme.%s: "%s" is not a usable custom-property name.', $theme, $name));
            }

            if (!is_string($value) || trim($value) === '') {
                throw new RuntimeException(sprintf('theme.%s.%s: a token must be a non-empty string.', $theme, $name));
            }

            if (preg_match(self::ALLOWED, $value) !== 1) {
                throw new RuntimeException(sprintf('theme.%s.%s: "%s" has a character the token allowlist refuses.', $theme, $name, $value));
            }

            $tokens[$name] = trim($value);
        }

        return $tokens;
    }

    /**
     * The declarations alone — no selector, no braces.
     *
     * @param string $indent What each line is prefixed with.
     * @return string Newline-separated, no trailing newline.
     */
    public static function declarations(string $indent = '    ', string $theme = self::LIGHT): string
    {
        $lines = [];

        foreach (self::tokens($theme) as $name => $value) {
            $lines[] = sprintf('%s--%s: %s;', $indent, $name, $value);
        }

        return implode("\n", $lines);
    }

    /**
     * Every accent the reader may pick, as `name => [light => [...], dark => [...]]`.
     *
     * @return array<string, array<string, array<string, string>>>
     */
    public static function accents(): array
    {
        /** @var mixed $accents */
        $accents = config('theme.accents', []);

        return is_array($accents) ? $accents : [];
    }

    /** The one a reader who has never chosen gets, and the one `:root` carries. */
    public static function defaultAccent(): string
    {
        return (string) config('theme.default_accent', 'indigo');
    }

    /**
     * Every colour a post-it may wear, `yellow` first — see `config/theme.php`'s
     * own comment on the list.
     *
     * @return array<int, string>
     */
    public static function postitColours(): array
    {
        /** @var mixed $names */
        $names = config('theme.postit_colours', []);

        return is_array($names) ? $names : [];
    }

    /**
     * The four declarations one accent contributes, in one theme.
     *
     * @param array<string, string> $pair
     * @param string $indent
     * @return string
     */
    private static function accentDeclarations(array $pair): array
    {
        $map = ['accent' => 'accent', 'deep' => 'accent-deep', 'tint' => 'accent-tint', 'on' => 'on-accent'];
        $lines = [];

        foreach ($map as $key => $token) {
            $value = $pair[$key] ?? null;

            if (!is_string($value) || preg_match(self::ALLOWED, $value) !== 1) {
                throw new RuntimeException(sprintf('theme.accents: "%s" is not a usable value for --%s.', (string) $value, $token));
            }

            $lines[] = sprintf('--%s: %s;', $token, $value);
        }

        return $lines;
    }

    /**
     * ⚠️ INDENTATION IS THE ONLY DIFFERENCE BETWEEN THE TWO DARK BLOCKS, so the
     * declarations are built once and laid out twice rather than validated
     * twice at two depths.
     *
     * @param array<int, string> $lines
     * @param string $indent
     * @return string
     */
    private static function indented(array $lines, string $indent): string
    {
        return implode("\n", array_map(static fn (string $line): string => $indent.$line, $lines));
    }

    /**
     * Refuse an accent this product could not safely print.
     *
     * ⚠️ ITS OWN METHOD BECAUSE TWO PROJECTIONS NEED IT AND ONLY ONE IS CSS.
     * `typescript()` used to call `accentBlocks()` and throw the stylesheet
     * away — a whole CSS document built, and every accent's declarations
     * escaped, so that a `RuntimeException` could reach the caller. It read as
     * a mistake, so the next person to tidy it would have deleted the line and
     * silently removed the check from the TypeScript projection, where the
     * names become type-literal members and are just as capable of being
     * nonsense. Naming the rule is what makes calling it look deliberate.
     *
     * ⚠️ THE NAME IS THE DANGEROUS HALF HERE, as it is in `tokens()`: an accent
     * name is written into `[data-accent="..."]` and into a JSON key, so a
     * quote or a brace in one escapes the construct it sits in. The VALUES are
     * checked by `accentDeclarations()`, which is the only thing that prints
     * them.
     *
     * @return void
     * @throws RuntimeException
     */
    public static function assertAccentsAreUsable(): void
    {
        foreach (array_keys(self::accents()) as $name) {
            if (preg_match('/^[a-z][a-z0-9-]*$/', (string) $name) !== 1) {
                throw new RuntimeException(sprintf('theme.accents: "%s" is not a usable accent name.', (string) $name));
            }
        }
    }

    /**
     * One block per accent per theme, appended after the palette.
     *
     * ⚠️ THE SPECIFICITY IS LOAD-BEARING, NOT THE FILE ORDER.
     * `:root[data-accent]` is (0,2,0) and so is `:root[data-theme="dark"]`, so
     * the plain accent block sitting after the dark palette would put the LIGHT
     * accent on a dark page. The two dark forms are (0,3,0) —
     * `[data-theme="dark"][data-accent]` and
     * `:not([data-theme="light"])[data-accent]` — which settles it in both
     * directions rather than by where they happen to land in the file.
     *
     * ⚠️ AND THE DEFAULT ACCENT NEEDS NO ATTRIBUTE. `:root` already carries it,
     * so the commonest reader's page has nothing extra on `<html>`.
     *
     * @param string $indent
     * @return string
     */
    public static function accentBlocks(string $indent = '    '): string
    {
        $out = '';
        $hasDark = self::tokens(self::DARK) !== [];

        self::assertAccentsAreUsable();

        foreach (self::accents() as $name => $entry) {
            $light = self::accentDeclarations($entry['light'] ?? []);
            $out .= "\n:root[data-accent=\"{$name}\"] {\n".self::indented($light, $indent)."\n}\n";

            if (!$hasDark) {
                continue;
            }

            $dark = self::accentDeclarations($entry['dark'] ?? []);

            $out .= "\n@media (prefers-color-scheme: dark) {\n";
            $out .= "{$indent}:root:not([data-theme=\"light\"])[data-accent=\"{$name}\"] {\n";
            $out .= self::indented($dark, $indent . $indent)."\n{$indent}}\n}\n";

            $out .= "\n:root[data-theme=\"dark\"][data-accent=\"{$name}\"] {\n";
            $out .= self::indented($dark, $indent)."\n}\n";
        }

        return $out;
    }

    /**
     * The high-contrast overrides: an explicit `data-contrast="high"` choice,
     * and the `prefers-contrast: more` media query as an OR over it — the same
     * principle as the motion switch, so the OS setting keeps working for a
     * reader who never opens this screen.
     *
     * ⚠️ ORDER IS LOAD-BEARING HERE TOO. The OS-query blocks below sit AFTER
     * `blocks()`'s own dark palette, so a tie at equal specificity —
     * `:root:not([data-theme="light"])` and `:root[data-theme="dark"]` are
     * (0,2,0) either way — resolves to high contrast rather than the base
     * dark map.
     *
     * @param string $indent
     * @return string
     */
    public static function contrastBlocks(string $indent = '    '): string
    {
        $hasDark = self::tokens(self::DARK) !== [];

        $out = "\n:root[data-contrast=\"high\"] {\n" . self::declarations($indent, 'light-contrast') . "\n}\n";

        $out .= "\n@media (prefers-contrast: more) {\n";
        $out .= "{$indent}:root {\n";
        $out .= self::declarations($indent . $indent, 'light-contrast') . "\n";
        $out .= "{$indent}}\n}\n";

        if (!$hasDark) {
            return $out;
        }

        $out .= "\n@media (prefers-color-scheme: dark) {\n";
        $out .= "{$indent}:root:not([data-theme=\"light\"])[data-contrast=\"high\"] {\n";
        $out .= self::declarations($indent . $indent, 'dark-contrast') . "\n";
        $out .= "{$indent}}\n}\n";

        $out .= "\n:root[data-theme=\"dark\"][data-contrast=\"high\"] {\n";
        $out .= self::declarations($indent, 'dark-contrast') . "\n}\n";

        $out .= "\n@media (prefers-contrast: more) and (prefers-color-scheme: dark) {\n";
        $out .= "{$indent}:root:not([data-theme=\"light\"]) {\n";
        $out .= self::declarations($indent . $indent, 'dark-contrast') . "\n";
        $out .= "{$indent}}\n}\n";

        $out .= "\n@media (prefers-contrast: more) {\n";
        $out .= "{$indent}:root[data-theme=\"dark\"] {\n";
        $out .= self::declarations($indent . $indent, 'dark-contrast') . "\n";
        $out .= "{$indent}}\n}\n";

        return $out;
    }

    /**
     * The pure-black (OLED) override: `<html data-black>`, dark theme only.
     *
     * ⚠️ NO OS SIGNAL EXISTS FOR THIS, unlike {@see contrastBlocks()}'s
     * `prefers-contrast: more` — so there is no media-query OR here, only the
     * explicit attribute, in both the system-dark and chosen-dark forms.
     *
     * @param string $indent
     * @return string
     */
    public static function blackBlocks(string $indent = '    '): string
    {
        if (self::tokens(self::DARK) === [] || self::tokens('dark-black') === []) {
            return '';
        }

        $out = "\n@media (prefers-color-scheme: dark) {\n";
        $out .= "{$indent}:root:not([data-theme=\"light\"])[data-black] {\n";
        $out .= self::declarations($indent . $indent, 'dark-black') . "\n";
        $out .= "{$indent}}\n}\n";

        $out .= "\n:root[data-theme=\"dark\"][data-black] {\n";
        $out .= self::declarations($indent, 'dark-black') . "\n}\n";

        return $out;
    }

    /**
     * The three `data-text-size` overrides, percent rather than a fixed size
     * so the browser's own default keeps applying on top — an OR with the
     * reader's OS/browser zoom level, for free, the same principle as
     * {@see contrastBlocks()}'s `prefers-contrast: more`.
     *
     * ⚠️ NO CONFIG, NO PER-THEME MAP. Unlike every other block in this file,
     * these four numbers are not colours and are not going to vary by light
     * or dark, so they are not routed through `config/theme.php` — there is
     * nothing there for them to share.
     *
     * @param string $indent
     * @return string
     */
    public static function textSizeBlocks(string $indent = '    '): string
    {
        $sizes = ['small' => '87.5%', 'large' => '112.5%', 'larger' => '125%'];
        $out = '';

        foreach ($sizes as $name => $percent) {
            $out .= "\n:root[data-text-size=\"{$name}\"] {\n{$indent}font-size: {$percent};\n}\n";
        }

        return $out;
    }

    /**
     * The derived-ink rules for the database's own colours, one per variable.
     *
     * @param string $scope Selector prefix, or '' for the unscoped light pass.
     * @param string $value The declaration value, with `{name}` for the source
     *                       variable. Not a sprintf template: the percentage in
     *                       the dark one is a `%` sprintf would try to read.
     * @param string $indent
     * @param string $outdent Extra indent when the rules sit inside `@media`.
     * @return string
     */
    private static function lifts(string $scope, string $value, string $indent, string $outdent = ''): string
    {
        $out = '';

        foreach (self::LIFTED as $name) {
            $out .= sprintf(
                "%s%s[style*=\"--%s\"] {\n%s%s--%s-ink: %s;\n%s}\n",
                $outdent,
                $scope,
                $name,
                $outdent,
                $indent,
                $name,
                str_replace('{name}', $name, $value),
                $outdent
            );
        }

        return $out;
    }

    /**
     * The whole palette as three blocks: light, system-dark, chosen-dark.
     *
     * ⚠️ THREE STATES AND NO BOOTSTRAP SCRIPT. An explicit choice arrives as
     * `data-theme` on `<html>`, rendered by the server; "system" arrives as NO
     * attribute at all and is resolved by the media query below, before first
     * paint, with no JavaScript anywhere near it. Every other product solves
     * the flash of the wrong theme with a synchronous inline `<script>`, which
     * this application cannot have: `@vite` emits `type="module"` and therefore
     * defers, so an inline script would run BEFORE transport-interceptor.js has
     * attached the CSRF token and the offline outbox. See AGENTS.md.
     *
     * ⚠️ THE MEDIA BLOCK IS GUARDED BY `:not([data-theme="light"])`, which is
     * what makes "light" a CHOICE rather than the absence of one. Without it a
     * reader who picked light on a dark laptop would get dark anyway, and the
     * control would look broken in exactly the case somebody uses it.
     *
     * ⚠️ AND `color-scheme` GOES WITH THEM. It is the line that darkens the
     * scrollbars, the native form controls, `<input type="color">` and the
     * canvas behind an over-scroll — none of which any stylesheet of ours
     * reaches. A dark page with a white scrollbar down the side is the tell
     * that somebody themed the body and not the root.
     *
     * @param string $indent
     * @return string
     */
    public static function blocks(string $indent = '    '): string
    {
        $out = self::palette($indent);
        $out .= "\n" . self::lifts('', 'var(--{name})', $indent);

        if (self::tokens(self::DARK) === []) {
            return $out . self::accentBlocks($indent);
        }

        $lift = 'color-mix(in srgb, var(--{name}) ' . self::LIFT . ', var(--ink))';

        // ⚠️ THE MEDIA BLOCK IS REOPENED RATHER THAN SHARED WITH THE PALETTE'S.
        // These are descendant rules and the palette's is a `:root` rule; one
        // block holding both would nest a selector inside a selector.
        $out .= "\n@media (prefers-color-scheme: dark) {\n";
        $out .= self::lifts(':root:not([data-theme="light"]) ', $lift, $indent, $indent);
        $out .= "}\n";

        $out .= "\n" . self::lifts(':root[data-theme="dark"] ', $lift, $indent);

        return $out . self::accentBlocks($indent);
    }

    /**
     * The three token blocks alone: light, system-dark, chosen-dark.
     *
     * ⚠️ THIS IS WHAT THE SIGN-IN AND ERROR LAYOUTS INLINE, AND THE REST WOULD
     * BE DEAD WEIGHT THERE. `blocks()` also carries the eight per-accent blocks
     * and the twenty-one derived-ink rules — measured, 4,148 bytes of accent
     * and a rule per stored-colour variable, out of 9,595. Neither can ever
     * match on those two pages: `data-accent` is written by the composer on
     * `app.layouts.admin`, which neither layout uses, and no element on a
     * sign-in page or a 500 page carries a `--label-color` style attribute. It
     * was 43% of an inline block re-sent on every sign-in attempt.
     *
     * @param string $indent
     * @return string
     */
    public static function palette(string $indent = '    '): string
    {
        $out = ":root {\n{$indent}color-scheme: light;\n\n".self::declarations($indent)."\n}\n";

        if (self::tokens(self::DARK) === []) {
            return $out . self::contrastBlocks($indent) . self::textSizeBlocks($indent);
        }

        $out .= "\n@media (prefers-color-scheme: dark) {\n";
        $out .= "{$indent}:root:not([data-theme=\"light\"]) {\n";
        $out .= "{$indent}{$indent}color-scheme: dark;\n\n";
        $out .= self::declarations($indent . $indent, self::DARK) . "\n";
        $out .= "{$indent}}\n}\n";

        $out .= "\n:root[data-theme=\"dark\"] {\n{$indent}color-scheme: dark;\n\n";
        $out .= self::declarations($indent, self::DARK) . "\n}\n";

        $out .= self::blackBlocks($indent);

        return $out . self::contrastBlocks($indent) . self::textSizeBlocks($indent);
    }

    /**
     * The whole `:root` rule, as `resources/css/tokens.css` holds it.
     *
     * ⚠️ ON `:root`, WHICH IS THE CHANGE. `dispatch-shell.css` declares these
     * on four wrapper selectors — `body.app-chrome`, `.nl-shell`,
     * `.nl-dash-masthead`, `.tasks-shell`, `.app-bar` — so anything
     * drawn outside all of them resolved every `var()` to nothing and silently
     * did half its job. Its own header records that happening. A wrapper still
     * wins the cascade over `:root` while its block is there, so this is
     * additive until phase 2 deletes it.
     *
     * @return string
     */
    public static function css(): string
    {
        return "/**\n"
            . " * GENERATED by `php artisan theme:css` -- do not edit, and do not commit.\n"
            . " *\n"
            . " * Source: config/theme.php. The sign-in layout and the error layout render\n"
            . " * the same declarations inline through partials.theme-tokens, because\n"
            . " * neither may depend on a build.\n"
            . " */\n"
            . "\n"
            . self::blocks();
    }

    /**
     * The same palette, as a TypeScript module the React tree imports.
     *
     * ⚠️ A THIRD PROJECTION OF ONE SOURCE, AND IT EXISTS BECAUSE TIER A GAVE UP
     * THE CASCADE. `resources/css/tokens.css` dresses the shell, the pages and
     * every Tier B component through `var()`; the sign-in and error layouts
     * inline the same declarations because neither may depend on a build. None
     * of that reaches a component built on `@piju/ui` primitives, which have no
     * stylesheet and no inheritance — so those read the values instead. Same
     * array, three outputs, no second place a colour is decided. See
     * dev-docs/2026-09-05-pijuapp-react-frontend.md §13.
     *
     * ⚠️ THE KEYS STAY KEBAB-CASE, so `tokens['on-accent']` reads awkwardly and
     * is right. A camelCase projection would be a fourth spelling of every
     * token — `--on-accent` in CSS, `'on-accent'` in config, `onAccent` in TS —
     * and the map between them would be a thing to maintain and get wrong.
     *
     * ⚠️ THE DARK MAP IS A PARTIAL OVERRIDE, exactly as the stylesheet's
     * `@media` block is: 34 of the 40 names. `palette()` merges it over light
     * rather than expecting it to be complete, because a token absent from dark
     * means "unchanged", never "empty".
     *
     * @return string
     */
    public static function typescript(): string
    {
        $light = self::tokens(self::LIGHT);
        $dark = self::tokens(self::DARK);
        $darkBlack = self::tokens('dark-black');
        $lightContrast = self::tokens('light-contrast');
        $darkContrast = self::tokens('dark-contrast');
        $accents = self::accents();

        // ⚠️ VALIDATED BY GETTING HERE. tokens() has already refused any name
        // or value the allowlist rejects, and this does the same for the accent
        // names — which is why this method reads them through the same
        // accessors rather than touching config() itself.
        self::assertAccentsAreUsable();

        $names = implode(" | ", array_map(
            static fn (string $name): string => json_encode($name, JSON_THROW_ON_ERROR),
            array_keys($light)
        ));

        $accentNames = implode(" | ", array_map(
            static fn (string $name): string => json_encode($name, JSON_THROW_ON_ERROR),
            array_keys($accents)
        ));

        $out = "/**\n"
            . " * GENERATED by `php artisan theme:css` -- do not edit, and do not commit.\n"
            . " *\n"
            . " * Source: config/theme.php, the one place a colour is decided. The stylesheet\n"
            . " * projection is resources/css/tokens.css; this one is for Tier A components,\n"
            . " * which draw with @piju/ui primitives and therefore cannot read a var().\n"
            . " */\n\n";

        $out .= "export type TokenName = {$names};\n\n";
        $out .= "export type Tokens = Record<TokenName, string>;\n\n";
        $out .= "export type AccentName = {$accentNames};\n\n";
        $out .= "export type ThemeName = 'light' | 'dark';\n\n";
        $out .= "export type ContrastName = 'standard' | 'high';\n\n";

        $out .= "export const light: Tokens = " . self::literal($light, 0) . ";\n\n";
        $out .= "/** A partial override of `light`, name for name. */\n";
        $out .= "export const dark: Partial<Tokens> = " . self::literal($dark, 0) . ";\n\n";

        $out .= "/** A partial override of `dark` — grounds only — for `black: true` (OLED). */\n";
        $out .= "export const darkBlack: Partial<Tokens> = " . self::literal($darkBlack, 0) . ";\n\n";

        $out .= "/** A partial override applied over the base theme for `contrast: 'high'`. */\n";
        $out .= "export const lightContrast: Partial<Tokens> = " . self::literal($lightContrast, 0) . ";\n\n";
        $out .= "/** The same, over `dark`. */\n";
        $out .= "export const darkContrast: Partial<Tokens> = " . self::literal($darkContrast, 0) . ";\n\n";

        $out .= "export const defaultAccent: AccentName = "
            . json_encode(self::defaultAccent(), JSON_THROW_ON_ERROR) . ";\n\n";

        $out .= "export interface AccentPair {\n"
            . "  accent: string;\n"
            . "  deep: string;\n"
            . "  tint: string;\n"
            . "  on: string;\n"
            . "}\n\n";

        $out .= "export const accents: Record<AccentName, Record<ThemeName, AccentPair>> = "
            . self::accentLiteral($accents) . ";\n\n";

        $out .= <<<'TS'
/**
 * The tokens in force, for one theme, one accent, one contrast level and
 * whether pure black (OLED) is on.
 *
 * ⚠️ `black` MERGES AFTER `dark` AND BEFORE CONTRAST/ACCENT — it is a partial
 * over `dark`'s own grounds, so it must sit on top of `dark` to have anything
 * to override; and it names only `paper`/`paper-deep`/`surface`/`surface-2`,
 * disjoint from what the contrast maps touch, so which of the two goes on
 * last never matters in practice, but a fixed order is one fewer thing to
 * reason about than "it happens not to collide".
 *
 * ⚠️ THE CONTRAST MAP MERGES BEFORE THE ACCENT PAIR. `light-contrast`/
 * `dark-contrast` touch text and border tokens only — never `accent`,
 * `accent-deep`, `accent-tint` or `on-accent` — so the merge order between
 * the two never matters in practice, but the accent still goes on last, the
 * same rule stated below for the base theme merge.
 *
 * ⚠️ THE ACCENT IS APPLIED LAST AND OVERWRITES FOUR NAMES. `--accent`,
 * `--accent-deep`, `--accent-tint` and `--on-accent` are in the base palette
 * too, carrying the default accent's values, which is what `:root` does in the
 * stylesheet. A reader who has chosen green must not get indigo from the base
 * map because the merge happened the other way round.
 */
export function palette(
  theme: ThemeName = 'light',
  accent: AccentName = defaultAccent,
  contrast: ContrastName = 'standard',
  black: boolean = false
): Tokens {
  const base: Tokens = theme === 'dark' ? { ...light, ...dark } : { ...light };
  const withBlack: Tokens = theme === 'dark' && black ? { ...base, ...darkBlack } : base;
  const withContrast: Tokens = contrast === 'high'
    ? { ...withBlack, ...(theme === 'dark' ? darkContrast : lightContrast) }
    : withBlack;
  const pair = accents[accent]?.[theme];

  if (pair === undefined) return withContrast;

  return {
    ...withContrast,
    accent: pair.accent,
    'accent-deep': pair.deep,
    'accent-tint': pair.tint,
    'on-accent': pair.on,
  };
}
TS;

        return $out . "\n";
    }

    /**
     * One token map as a TypeScript object literal.
     *
     * @param array<string, string> $map
     * @param int $depth
     * @return string
     */
    private static function literal(array $map, int $depth): string
    {
        if ($map === []) {
            return '{}';
        }

        $pad = str_repeat('  ', $depth + 1);
        $lines = [];

        foreach ($map as $name => $value) {
            $lines[] = $pad
                . json_encode((string) $name, JSON_THROW_ON_ERROR)
                . ': '
                . json_encode((string) $value, JSON_THROW_ON_ERROR)
                . ',';
        }

        return "{\n" . implode("\n", $lines) . "\n" . str_repeat('  ', $depth) . '}';
    }

    /**
     * The accent table as a TypeScript object literal.
     *
     * @param array<string, array<string, array<string, string>>> $accents
     * @return string
     */
    private static function accentLiteral(array $accents): string
    {
        $lines = [];

        foreach ($accents as $name => $themes) {
            $pairs = [];

            foreach ([self::LIGHT, self::DARK] as $theme) {
                /** @var array<string, string> $pair */
                $pair = is_array($themes[$theme] ?? null) ? $themes[$theme] : [];
                $inner = [];

                foreach (['accent', 'deep', 'tint', 'on'] as $key) {
                    $inner[] = '      ' . $key . ': '
                        . json_encode((string) ($pair[$key] ?? ''), JSON_THROW_ON_ERROR) . ',';
                }

                $pairs[] = '    ' . $theme . ": {\n" . implode("\n", $inner) . "\n    },";
            }

            $lines[] = '  ' . json_encode((string) $name, JSON_THROW_ON_ERROR) . ": {\n"
                . implode("\n", $pairs) . "\n  },";
        }

        return "{\n" . implode("\n", $lines) . "\n}";
    }
}
