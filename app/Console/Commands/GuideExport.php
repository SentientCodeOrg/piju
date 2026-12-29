<?php

namespace App\Console\Commands;

use App\Services\TaskMarkdown;
use App\Support\Guide;
use App\Support\Locales;
use Illuminate\Console\Command;

/**
 * Writes the guide as the JSON piju-wp's import-guide.php reads:
 * [{path, locale, title, content, translation_of}].
 *
 * ⚠️ FULL PATHS, PARENTS FIRST: `guide`, `guide/<key>`, `it`, `it/guide`,
 * `it/guide/<key>` (one root per non-English locale in Guide::LOCALES). Language Link roots a language under a top-level page
 * slugged with its prefix, and the importer throws on a parent missing from
 * the same file. An Italian page exists only where an `it` file does.
 * dev-docs/2026-10-08-onboarding-guide-and-demo-account.md §D8
 */
class GuideExport extends Command
{
    protected $signature = 'piju:guide-export
        {path : Where to write guide.json}
        {--app-host= : Host that non-guide links point at (default: APP_HOST, i.e. config piju.hosts.app)}';

    protected $description = 'Export the guide pages as JSON for the WordPress import. '
        . 'Run with APP_HOST=web.piju.app (or --app-host=web.piju.app): links never fall back to APP_URL.';

    public function handle(): int
    {
        $host = (string) ($this->option('app-host') ?: config('piju.hosts.app', ''));

        if ($host === '') {
            $this->error('Set APP_HOST or pass --app-host=web.piju.app: links must name the production host.');

            return self::FAILURE;
        }

        $rows = [];

        foreach (Guide::LOCALES as $locale) {
            $prefix = $locale === 'en' ? '' : $locale . '/';
            $keys = array_values(array_filter(
                Guide::keys(),
                fn (string $key): bool => $locale === 'en' || Guide::translated($key, $locale)
            ));

            // ⚠️ NO TRANSLATED INDEX, NO ROOT: its children would have no parent.
            if (!in_array('index', $keys, true)) {
                continue;
            }

            if ($locale !== 'en') {
                $rows[] = ['path' => $locale, 'locale' => $locale, 'title' => Locales::name($locale), 'content' => '', 'translation_of' => null];
            }

            foreach ($keys as $key) {
                $page = Guide::page($key, $locale);
                $slug = 'guide' . ($key === 'index' ? '' : '/' . $key);

                $rows[] = [
                    'path' => $prefix . $slug,
                    'locale' => $locale,
                    'title' => $page['title'],
                    'content' => $this->links(TaskMarkdown::render($page['markdown']), $locale, $host),
                    'translation_of' => $locale === 'en' ? null : $slug,
                ];
            }
        }

        file_put_contents($this->argument('path'), json_encode($rows, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n");
        $this->info(count($rows) . ' pages written.');

        return self::SUCCESS;
    }

    /** `/guide/<key>` becomes the WordPress page; any other root path the app's. */
    private function links(string $html, string $locale, string $host): string
    {
        $prefix = $locale === 'en' ? '' : '/' . $locale;

        return preg_replace_callback('/href="(\/(?!\/)[^"#]*)(#[^"]*)?"/', function (array $hit) use ($prefix, $host): string {
            [, $path, $fragment] = $hit + [2 => ''];

            if (preg_match('#^/guide(?:/([a-z0-9-]+))?/?$#', $path, $key)) {
                $path = $prefix . '/guide/' . (($key[1] ?? 'index') === 'index' ? '' : $key[1] . '/');
                $target = $path;
            } else {
                $target = 'https://' . $host . $path;
            }

            return 'href="' . $target . $fragment . '"';
        }, $html);
    }
}
