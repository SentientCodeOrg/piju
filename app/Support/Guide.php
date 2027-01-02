<?php

namespace App\Support;

/**
 * The guide's one reader: `resources/guide/pages.php` (ordered keys) and
 * `resources/guide/{en,it}/<key>.md`. The in-app screen and the WordPress
 * exporter both go through here, and both render with TaskMarkdown::renderWithHeadings().
 *
 * ⚠️ A MISSING `it` FILE READS `en`, and every other locale reads `en`.
 * ⚠️ `publicUrl()` ANSWERS THE ENGLISH PAGE UNLESS THE LOCALE IS IN
 * `config('piju.guide_locales')`, so an app never links a 404.
 * dev-docs/2026-10-08-onboarding-guide-and-demo-account.md §D8
 */
final class Guide
{
    public const LOCALES = ['en', 'it'];

    /** @return list<string> */
    public static function keys(): array
    {
        return require resource_path('guide/pages.php');
    }

    /** The language the guide is written in for a UI locale. */
    public static function locale(string $locale): string
    {
        return in_array($locale, self::LOCALES, true) ? $locale : 'en';
    }

    /** The in-app path: `/guide`, `/guide/tasks`. */
    public static function path(string $key): string
    {
        return $key === 'index' ? '/guide' : '/guide/' . $key;
    }

    /** @return list<array{key: string, title: string, href: string}> */
    public static function pages(string $locale): array
    {
        return array_map(fn (string $key): array => [
            'key' => $key,
            'title' => self::split($key, $locale)[0],
            'href' => self::path($key),
        ], self::keys());
    }

    /** @return array{key: string, title: string, markdown: string}|null */
    public static function page(string $key, string $locale): ?array
    {
        if (!in_array($key, self::keys(), true)) {
            return null;
        }

        [$title, $markdown] = self::split($key, $locale);

        return ['key' => $key, 'title' => $title, 'markdown' => $markdown];
    }

    /** Whether `$locale` has its own file for `$key` (not the English fallback). */
    public static function translated(string $key, string $locale): bool
    {
        return is_file(resource_path("guide/{$locale}/{$key}.md"));
    }

    /** The page on piju.app (WordPress). */
    public static function publicUrl(string $key, string $locale): string
    {
        return self::publicHome($locale) . 'guide/' . ($key === 'index' ? '' : $key . '/');
    }

    /** The front page of piju.app in `$locale`, or in English where it has none. */
    public static function publicHome(string $locale): string
    {
        $prefix = in_array($locale, (array) config('piju.guide_locales', ['en']), true) && $locale !== 'en'
            ? '/' . $locale
            : '';

        return rtrim((string) config('app.website'), '/') . $prefix . '/';
    }

    /** @return array{0: string, 1: string} title, body */
    private static function split(string $key, string $locale): array
    {
        $locale = self::locale($locale);
        $file = resource_path("guide/{$locale}/{$key}.md");

        if (!is_file($file)) {
            $file = resource_path("guide/en/{$key}.md");
        }

        $text = is_file($file) ? trim((string) file_get_contents($file)) : '';

        if (preg_match('/\A# (.+?)\R/', $text . "\n", $hit)) {
            return [trim($hit[1]), ltrim(substr($text, strlen($hit[0])))];
        }

        return [$key, $text];
    }
}
