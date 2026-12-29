<?php

namespace App\Services;


/**
 * How dense, how bright and how still one admin's screens are.
 *
 * Sensory load is not a metaphor. A screen that is too dense or too saturated
 * is a screen that gets closed, and a board of coloured space chips is a bright
 * screen by design. None of that was adjustable: the product had settings for
 * what it DOES and none for what it LOOKS like.
 *
 * ⚠️ FOUR ANSWERS AND NOT A PRESET. What this refuses is a NAMED BUNDLE —
 * "calm", "focus", "low" — that decides several things the reader did not ask
 * about. These are four separable complaints: too tight, too bright, too busy,
 * too bright AT NIGHT.
 *
 * ⚠️ AND THE FOURTH ONE ARRIVED LATER, WHICH THIS DOCBLOCK ONCE READ AS A RULE
 * AGAINST IT. It said "three answers and not a theme"; light/dark is a theme in
 * the CSS sense and is not one in the sense that sentence meant. It is one
 * separable complaint of exactly the kind the other three are.
 *
 * ⚠️ THE MOTION SWITCH IS AN OR, NEVER A REPLACEMENT. `prefers-reduced-motion`
 * goes on working for everybody who never opens this screen; this exists
 * because that setting is an OS-level one plenty of readers cannot change on a
 * managed machine, or do not want everywhere. Two ways in, one rule set —
 * see the `.tasks-reduce-motion` block in tasks.css.
 *
 * ⚠️ ONE KEY HOLDING THREE ANSWERS, in `task_preferences` beside the notification
 * matrix and the live-update flag. Not a table: there is no migration to
 * deploy, nothing here is queried across admins, and it is read once per page
 * by a view composer. {@see TaskNotificationPreferences} stores its matrix the
 * same way for the same reasons.
 *
 * ⚠️ AND EVERY DEFAULT IS TODAY'S SCREEN. Nothing is backfilled, nobody is
 * moved, and a stored value nobody can read falls back to the same place — a
 * reader whose board silently went grey with nothing on any screen to explain
 * it is the failure this must not have.
 *
 * @package App\Services
 */
class AppearancePreference
{
    /** These three answers, in `task_preferences`. */
    public const SETTING_KEY = 'appearance';

    /** Row heights as they have always been. */
    public const DENSITY_COMFORTABLE = 'comfortable';

    /** The same rows, closer together. */
    public const DENSITY_COMPACT = 'compact';

    /** The two densities the screen offers and the request validates. */
    public const DENSITIES = [self::DENSITY_COMFORTABLE, self::DENSITY_COMPACT];

    /** Whatever the operating system says, and follow it when it changes. */
    public const THEME_SYSTEM = 'system';

    /** The palette this product has always had. */
    public const THEME_LIGHT = 'light';

    /** The other one. */
    public const THEME_DARK = 'dark';

    /**
     * The three the screen offers and the request validates.
     *
     * ⚠️ THREE ANSWERS, SO IT IS RADIOS AND NOT A SWITCH — the reason the
     * density field already gives for itself. "System" is not "dark: off": it
     * is a third answer that keeps changing its mind, on purpose.
     */
    public const THEMES = [self::THEME_SYSTEM, self::THEME_LIGHT, self::THEME_DARK];

    /**
     * The accents the screen offers, in the order it draws them.
     *
     * ⚠️ READ FROM `config/theme.php` RATHER THAN LISTED HERE, so the swatch
     * the screen draws, the value the request accepts and the CSS block that
     * paints it are one list. A name here with no block generated for it is a
     * reader whose choice does nothing.
     *
     * @return array<int, string>
     */
    public static function accents(): array
    {
        return array_keys(\App\Support\Theme::accents());
    }

    /** The one a reader who has never chosen gets. */
    public static function defaultAccent(): string
    {
        return \App\Support\Theme::defaultAccent();
    }

    /** The screen's own size. */
    public const TEXT_SIZE_DEFAULT = 'default';

    /** A notch down. */
    public const TEXT_SIZE_SMALL = 'small';

    /** A notch up. */
    public const TEXT_SIZE_LARGE = 'large';

    /** Two notches up. */
    public const TEXT_SIZE_LARGER = 'larger';

    /**
     * The four the screen offers and the request validates, in the order it
     * draws them.
     */
    public const TEXT_SIZES = [
        self::TEXT_SIZE_SMALL,
        self::TEXT_SIZE_DEFAULT,
        self::TEXT_SIZE_LARGE,
        self::TEXT_SIZE_LARGER,
    ];

    /**
     * Every colour a post-it may wear, read the same way {@see accents()} is —
     * one list, so a name here always has a block to draw it.
     *
     * @return array<int, string>
     */
    public static function postitColours(): array
    {
        return \App\Support\Theme::postitColours();
    }

    /** The one a note wears until its reader — or the note itself — says otherwise. */
    public static function defaultPostitColour(): string
    {
        return 'yellow';
    }

    /**
     * The body classes each answer puts on the shell.
     *
     * ⚠️ THE MAP IS HERE AND NOT IN THE BLADE, so the class a stylesheet
     * answers to and the preference that turns it on cannot drift apart in two
     * files. The layout asks this class what to write.
     */
    public const CLASSES = [
        'compact' => 'tasks-compact',
        'mute_colours' => 'tasks-mute-colours',
        'reduce_motion' => 'tasks-reduce-motion',
    ];

    /**
     * Answers already read this request, keyed by admin id.
     *
     * @var array<int, array<string, mixed>>
     */
    private array $cache = [];

    /**
     * One admin's answers, or the product's own.
     *
     * @param int $adminId
     * @return array{density: string, mute_colours: bool, reduce_motion: bool, theme: string, accent: string, high_contrast: bool, postit_colour: string, text_size: string, pure_black: bool, chosen: bool}
     */
    public function forAdmin(int $adminId): array
    {
        if (isset($this->cache[$adminId])) {
            return $this->cache[$adminId];
        }

        // normalize() takes a decoded array as readily as a JSON string, so
        // the store handing back the former changes nothing here.
        return $this->cache[$adminId] = self::normalize(
            app(TaskPreferences::class)->get($adminId, self::SETTING_KEY)
        );
    }

    /**
     * What `<html>` should carry, or null for "let the media query decide".
     *
     * ⚠️ "SYSTEM" IS THE ABSENCE OF THE ATTRIBUTE, NOT A VALUE OF IT. The
     * generated stylesheet resolves an unattributed root with
     * `@media (prefers-color-scheme: dark)`, which the browser applies before
     * first paint — so the commonest answer needs no server round trip, no
     * cookie and, above all, no inline bootstrap script. See
     * {@see \App\Support\Theme::blocks()} for why that last one matters here.
     *
     * @param array{theme?: string} $answers
     * @return string|null
     */
    public static function themeAttribute(array $answers): ?string
    {
        $theme = $answers['theme'] ?? self::THEME_SYSTEM;

        return in_array($theme, [self::THEME_LIGHT, self::THEME_DARK], true) ? $theme : null;
    }

    /**
     * What `<html>` should carry for the accent, or null for the default.
     *
     * ⚠️ NULL FOR THE DEFAULT, and not the default's name. `:root` already
     * declares indigo, so the commonest reader's page carries no attribute and
     * matches no extra block — the same shape as "system" above, for the same
     * reason.
     *
     * @param array{accent?: string} $answers
     * @return string|null
     */
    public static function accentAttribute(array $answers): ?string
    {
        $accent = $answers['accent'] ?? self::defaultAccent();

        if ($accent === self::defaultAccent() || !in_array($accent, self::accents(), true)) {
            return null;
        }

        return $accent;
    }

    /**
     * What `<html>` should carry for contrast, or null for "standard".
     *
     * ⚠️ SAME SHAPE AS {@see themeAttribute()}: absence is the common case and
     * needs no attribute at all, because `:root` already is the standard map
     * and `prefers-contrast: more` is resolved by the generated stylesheet.
     *
     * @param array{high_contrast?: bool} $answers
     * @return string|null
     */
    public static function contrastAttribute(array $answers): ?string
    {
        return !empty($answers['high_contrast']) ? 'high' : null;
    }

    /**
     * Whether `<html>` should carry `data-black` — pure black (OLED), dark
     * theme only.
     *
     * ⚠️ `true` OR `null`, NOT A STRING LIKE ITS SIBLINGS ABOVE. `data-black`
     * carries no value to choose between — CSS reads it as present or absent,
     * the same boolean-attribute shape `<input disabled>` uses — so there is
     * nothing here for a string to distinguish.
     *
     * @param array{pure_black?: bool} $answers
     * @return true|null
     */
    public static function blackAttribute(array $answers): ?bool
    {
        return !empty($answers['pure_black']) ? true : null;
    }

    /**
     * What `<html>` should carry for text size, or null for "standard".
     *
     * ⚠️ SAME SHAPE AS {@see contrastAttribute()}: `default` is the absence of
     * the attribute, because `:root` is already the standard size and
     * `Theme::textSizeBlocks()` carries the other three as `[data-text-size]`
     * overrides.
     *
     * @param array{text_size?: string} $answers
     * @return string|null
     */
    public static function textSizeAttribute(array $answers): ?string
    {
        $size = $answers['text_size'] ?? self::TEXT_SIZE_DEFAULT;

        return in_array($size, [self::TEXT_SIZE_SMALL, self::TEXT_SIZE_LARGE, self::TEXT_SIZE_LARGER], true)
            ? $size
            : null;
    }

    /**
     * Remember all seven, together.
     *
     * ⚠️ ALL SIX, EVERY TIME — the rule every preference in this product
     * follows. The row is the whole set, and a partial write would have to
     * invent whatever it was not given.
     *
     * @param int $adminId
     * @param string $density
     * @param bool $muteColours
     * @param bool $reduceMotion
     * @param string $theme
     * @param string|null $accent
     * @param bool $highContrast
     * @param string|null $postitColour
     * @param string|null $textSize
     * @param bool $pureBlack
     * @return bool Whether the write landed. A caller that flashes "saved"
     *         without reading this is flashing over a write that never happened.
     */
    public function remember(
        int $adminId,
        string $density,
        bool $muteColours,
        bool $reduceMotion,
        string $theme = self::THEME_SYSTEM,
        ?string $accent = null,
        bool $highContrast = false,
        ?string $postitColour = null,
        ?string $textSize = null,
        bool $pureBlack = false
    ): bool {
        $answers = self::normalize([
            'density' => $density,
            'mute_colours' => $muteColours,
            'reduce_motion' => $reduceMotion,
            'theme' => $theme,
            'accent' => $accent ?? self::defaultAccent(),
            'high_contrast' => $highContrast,
            'postit_colour' => $postitColour ?? self::defaultPostitColour(),
            'text_size' => $textSize ?? self::TEXT_SIZE_DEFAULT,
            'pure_black' => $pureBlack,
        ]);

        $written = app(TaskPreferences::class)->put($adminId, self::SETTING_KEY, [
            'density' => $answers['density'],
            'mute_colours' => $answers['mute_colours'],
            'reduce_motion' => $answers['reduce_motion'],
            'theme' => $answers['theme'],
            'accent' => $answers['accent'],
            'high_contrast' => $answers['high_contrast'],
            'postit_colour' => $answers['postit_colour'],
            'text_size' => $answers['text_size'],
            'pure_black' => $answers['pure_black'],
        ]);

        if (!$written) {
            return false;
        }

        $this->cache[$adminId] = $answers;

        return true;
    }

    /**
     * Put this reader back on the product's own look.
     *
     * @param int $adminId
     * @return bool
     */
    public function forget(int $adminId): bool
    {
        if (!app(TaskPreferences::class)->forget($adminId, self::SETTING_KEY)) {
            return false;
        }

        $this->cache[$adminId] = self::normalize(null);

        return true;
    }

    /**
     * What the shell wears for these answers.
     *
     * ⚠️ A STRING RATHER THAN AN ARRAY, because the one caller appends it to a
     * `$bodyClass` that is already a string. Empty for a reader who has chosen
     * nothing, which is nearly everybody.
     *
     * ⚠️ THE THEME IS NOT ONE OF THESE, and could not be. It goes on `<html>`
     * rather than on `<body>`, because `color-scheme` counts only on the root
     * and because the root's background is painted before `<body>` exists —
     * a body-level theme is a white flash on a slow first paint.
     * {@see themeAttribute()}.
     *
     * @param array{density: string, mute_colours: bool, reduce_motion: bool} $answers
     * @return string
     */
    public static function bodyClasses(array $answers): string
    {
        $classes = [];

        if (($answers['density'] ?? self::DENSITY_COMFORTABLE) === self::DENSITY_COMPACT) {
            $classes[] = self::CLASSES['compact'];
        }

        if (!empty($answers['mute_colours'])) {
            $classes[] = self::CLASSES['mute_colours'];
        }

        if (!empty($answers['reduce_motion'])) {
            $classes[] = self::CLASSES['reduce_motion'];
        }

        return implode(' ', $classes);
    }

    /**
     * Coerce anything at all into three answers.
     *
     * Pure, and public because it is the part worth testing: a stored value can
     * be a truncated JSON string, an array from an older shape, or a row a
     * console put there by hand.
     *
     * @param mixed $stored
     * @return array{density: string, mute_colours: bool, reduce_motion: bool, theme: string, accent: string, high_contrast: bool, postit_colour: string, text_size: string, pure_black: bool, chosen: bool}
     */
    public static function normalize($stored): array
    {
        $chosen = $stored !== null;

        if (is_string($stored)) {
            $stored = json_decode($stored, true);
        }

        if (!is_array($stored)) {
            $stored = [];
            // ⚠️ A VALUE THAT WOULD NOT PARSE IS "NEVER CHOSEN", not "chosen
            // and empty". The settings tab draws a different sentence for the
            // two, and telling somebody they picked this look when the row was
            // rubbish would send them hunting for a control they never touched.
            $chosen = false;
        }

        $density = $stored['density'] ?? null;
        $theme = $stored['theme'] ?? null;
        $accent = $stored['accent'] ?? null;

        return [
            'density' => in_array($density, self::DENSITIES, true) ? $density : self::DENSITY_COMFORTABLE,
            'mute_colours' => !empty($stored['mute_colours']),
            'reduce_motion' => !empty($stored['reduce_motion']),
            // ⚠️ `system` FOR EVERYBODY WITH NO STORED ANSWER, AND THAT INCLUDES
            // EVERY ACCOUNT THAT PREDATES THE CONTROL. Reading an old row as
            // "chose light" would be inventing an answer on their behalf about
            // a control that did not exist; nobody is grandfathered and nothing
            // is backfilled. A reader who wants light picks light, once.
            'theme' => in_array($theme, self::THEMES, true) ? $theme : self::THEME_SYSTEM,
            // ⚠️ A NAME, NOT A HEX, and an unknown one falls back rather than
            // reaching the page. An accent is a background WITH TEXT ON IT, so
            // its contrast is a promise; a stored hex nothing has a pair for
            // would be a promise nothing could keep.
            'accent' => in_array($accent, self::accents(), true) ? $accent : self::defaultAccent(),
            'high_contrast' => !empty($stored['high_contrast']),
            // Same shape as `accent` above: a name off the list falls back
            // rather than reaching a note nothing has a palette for.
            'postit_colour' => in_array($stored['postit_colour'] ?? null, self::postitColours(), true)
                ? $stored['postit_colour']
                : self::defaultPostitColour(),
            // Same shape again: an unrecognised size falls back to the
            // product's own rather than reaching the page as a raw string.
            'text_size' => in_array($stored['text_size'] ?? null, self::TEXT_SIZES, true)
                ? $stored['text_size']
                : self::TEXT_SIZE_DEFAULT,
            'pure_black' => !empty($stored['pure_black']),
            'chosen' => $chosen,
        ];
    }
}
