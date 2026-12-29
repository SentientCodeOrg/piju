<?php

/**
 * Generate JS Translations Command
 *
 * Writes `resources/js/lang/{locale}.js` from the `js` group of
 * `lang/{locale}/app.php`, so that the browser reads the same array PHP does.
 *
 * ⚠️ THE LANG FILE STAYS THE ONLY SOURCE. Nothing is authored here and nothing
 * is authored in the output; this is a projection of one group of one file into
 * a shape Vite can bundle. Edit the string in `lang/`, run the build, done.
 *
 * ⚠️ THE OUTPUT IS GENERATED AND GITIGNORED, and the build runs this before
 * Vite (see package.json's `build` and `dev` scripts). Committing it would make
 * a second place where the strings live and a second thing to forget to update
 * — the precise fault this command exists to remove.
 *
 * ⚠️ IT REPLACES `window.t`, WHICH THIS APPLICATION NEVER DEFINED. Sentient OS
 * built a `window.translations` map in the host layout, populated only when a
 * controller passed a `$translations` array. That layout did not come across, so
 * every one of the 489 browser call sites had been returning its English
 * fallback to Italian and Spanish readers, in every locale, with nothing
 * failing. See dev-docs/2026-09-01-pijuapp-separation-design.md §9a.
 *
 * Usage:
 *   php artisan lang:js
 *   php artisan lang:js --check    (write nothing; exit 1 if anything is stale)
 *
 * @package App\Console\Commands
 */

namespace App\Console\Commands;

use Illuminate\Console\Command;

class GenerateJsTranslations extends Command
{
    /** @var string */
    protected $signature = 'lang:js {--check : Verify the generated files are current without writing them}';

    /** @var string */
    protected $description = 'Write resources/js/lang/{locale}.js from the js group of lang/{locale}/app.php';

    /**
     * The group inside `app.php` that belongs to the browser.
     */
    private const GROUP = 'js';

    /**
     * Generate one module per locale.
     *
     * @return int
     */
    public function handle(): int
    {
        $out = resource_path('js/lang');

        if (!is_dir($out) && !mkdir($out, 0755, true) && !is_dir($out)) {
            $this->error('Could not create ' . $out);

            return self::FAILURE;
        }

        $locales = $this->locales();

        if ($locales === []) {
            $this->error('No locale directories under ' . base_path('lang'));

            return self::FAILURE;
        }

        $stale = [];

        foreach ($locales as $locale) {
            $strings = $this->stringsFor($locale);

            if ($strings === null) {
                // ⚠️ LOUD. A locale whose app.php has no `js` group would
                // otherwise emit an empty map, and an empty map is exactly the
                // state this whole change exists to end: every key resolving to
                // itself, on every page, with nothing failing.
                $this->error(sprintf('lang/%s/app.php has no "%s" group', $locale, self::GROUP));

                return self::FAILURE;
            }

            $path = $out . '/' . $locale . '.js';
            $body = $this->render($locale, $strings);

            if ($this->option('check')) {
                if (!is_file($path) || file_get_contents($path) !== $body) {
                    $stale[] = 'resources/js/lang/' . $locale . '.js';
                }

                continue;
            }

            file_put_contents($path, $body);
            $this->line(sprintf('  %s.js  %d strings', $locale, count($strings)));
        }

        if ($this->option('check')) {
            if ($stale !== []) {
                $this->error('Stale or missing: ' . implode(', ', $stale));
                $this->line('Run: php artisan lang:js');

                return self::FAILURE;
            }

            $this->info('Generated translations are current.');

            return self::SUCCESS;
        }

        $this->info(sprintf('Wrote %d locale modules to resources/js/lang/.', count($locales)));

        return self::SUCCESS;
    }

    /**
     * Every locale directory that has a app.php.
     *
     * @return array<int, string>
     */
    private function locales(): array
    {
        $found = [];

        foreach (glob(base_path('lang/*'), GLOB_ONLYDIR) ?: [] as $dir) {
            if (is_file($dir . '/app.php')) {
                $found[] = basename($dir);
            }
        }

        sort($found);

        return $found;
    }

    /**
     * The `js` group for one locale, or null when the file does not carry one.
     *
     * @param string $locale
     * @return array<string, string>|null
     */
    private function stringsFor(string $locale): ?array
    {
        /** @var array<string, mixed> $tasks */
        $tasks = require base_path('lang/' . $locale . '/app.php');

        if (!isset($tasks[self::GROUP]) || !is_array($tasks[self::GROUP])) {
            return null;
        }

        $strings = [];

        foreach ($tasks[self::GROUP] as $key => $value) {
            // ⚠️ SCALARS ONLY. A nested array under `js` would encode as an
            // object the browser's `t()` cannot render, and would reach a reader
            // as "[object Object]" rather than as an error.
            if (is_string($value) || is_int($value) || is_float($value)) {
                $strings[(string) $key] = (string) $value;
            }
        }

        ksort($strings);

        return $strings;
    }

    /**
     * The module text for one locale.
     *
     * @param string $locale
     * @param array<string, string> $strings
     * @return string
     */
    private function render(string $locale, array $strings): string
    {
        $json = json_encode($strings, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        return <<<JS
        /**
         * GENERATED by `php artisan lang:js` — do not edit, and do not commit.
         *
         * Source: lang/{$locale}/app.php, the `js` group.
         */

        import { load } from './store.js';

        const strings = {$json};

        load('{$locale}', strings);

        export default strings;

        JS;
    }
}
