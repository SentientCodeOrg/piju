<?php

namespace Tests\Feature;

use PHPUnit\Framework\TestCase;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;

/**
 * Every stylesheet and script a Blade file links is a file that is there.
 *
 * ⚠️ `versionedAsset()` FAILS SILENTLY BY DESIGN, which is right and is exactly
 * why this exists. A missing file makes it return the bare path — no exception,
 * no log line — because a 404 on one stylesheet is a page that looks wrong,
 * where a throw is a page that is not there at all. The browser's own error is
 * the better diagnostic for a reader. It is no diagnostic at all for us.
 *
 * ⚠️ AND THE PORT LOST SIX AT ONCE. UIkit's stylesheet and script, Font
 * Awesome, jQuery, the DataTables bundle, flatpickr and Tom Select were absent
 * from this repository — not relocated, never copied — while every `uk-*`
 * attribute and `fas fa-*` class in the product went on assuming them. Every
 * page still rendered and every test still passed; the icons were simply blank
 * and the dropdowns simply open. Kind C in
 * dev-docs/2026-09-01-pijuapp-defects-nothing-observes.md: nothing errored,
 * nothing fired, and the degraded answer was the designed one.
 *
 * ⚠️ WHAT IS LEFT HERE IS VENDOR ONLY, and that is the whole remaining scope.
 * Everything this application wrote moved to resources/ and is served by Vite,
 * which fingerprints its own output and fails loudly on a name it cannot find.
 * These few stayed in public/ on plain tags because Vite cannot express what
 * they need: UIkit has to lose every tie to a rule of ours, so it has to be
 * linked first and not placed by Rollup. EveryViteEntryExistsTest is the other
 * half of this test, and covers the ones that moved.
 *
 * ⚠️ NO CONTAINER. Extends PHPUnit's TestCase, not the application's: this
 * reads files and asks the filesystem, which needs no database and no tenant
 * context. It runs in well under a second.
 */
class EveryLinkedAssetExistsTest extends TestCase
{
    /**
     * @return array<int, string>
     */
    private function bladeFiles(): array
    {
        $root = dirname(__DIR__, 2) . '/resources/views';
        $files = [];

        /** @var \SplFileInfo $file */
        foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root)) as $file) {
            if ($file->isFile() && str_ends_with($file->getFilename(), '.blade.php')) {
                $files[] = $file->getPathname();
            }
        }

        sort($files);

        return $files;
    }

    /**
     * Every public-relative asset path a Blade file names.
     *
     * Both spellings: `versionedAsset('/assets/…')`, which is the convention,
     * and a bare `href`/`src` of `/assets/…`, which predates it and still
     * appears. A path built from a variable is not matched and cannot be —
     * those are the ones a render test has to catch.
     *
     * @param string $blade
     * @return array<int, array{0: string, 1: int}> path, line.
     */
    private function assetPathsIn(string $blade): array
    {
        $found = [];

        foreach (explode("\n", $blade) as $number => $line) {
            $patterns = [
                "/versionedAsset\(\s*'(\/[^']+)'/",
                "/(?:href|src)=\"(\/assets\/[^\"?]+)\"/",
            ];

            foreach ($patterns as $pattern) {
                if (preg_match_all($pattern, $line, $matches) === 0) {
                    continue;
                }

                foreach ($matches[1] as $path) {
                    $found[] = [$path, $number + 1];
                }
            }
        }

        return $found;
    }

    /**
     * ⚠️ THE PREMISE. A scan that quietly matched nothing would make the test
     * below pass over a layout linking nothing at all.
     */
    public function test_the_scan_finds_the_assets_the_layout_links(): void
    {
        $paths = [];

        foreach ($this->bladeFiles() as $file) {
            foreach ($this->assetPathsIn((string) file_get_contents($file)) as [$path, $line]) {
                $paths[] = $path;
            }
        }

        // Vendor only now, so the count is small on purpose — naming them is a
        // stronger premise than a threshold, and it fails if one is dropped.
        //
        // ⚠️ TOM SELECT WAS TWO MORE NAMES HERE, AND THIS TEST IS HOW ITS
        // REMOVAL WAS NOTICED. Round 6 (2026-09-18) took the `<link>` and
        // `<script>` out of `inertia.blade.php` and this line went red for both
        // paths, exactly as the paragraph above promises — the names came out
        // only once the library had gone with them, never to quiet the red.
        // The library was dead weight: `resources/js/person-select.js` held the
        // only `new TomSelect(...)` in the tree and enhanced
        // `select[data-person-select]`, an attribute nothing in this product
        // has ever emitted — it came from Sentient OS for modules PiJu does not
        // have. 60 KB parsed on every page to enhance nothing — 51,804 bytes
        // of script and 9,913 of stylesheet, measured at `39da4fac` rather than
        // estimated, because two earlier drafts of this paragraph and the one in
        // `inertia.blade.php` gave three different figures for one measurement.
        // The two files under `public/assets/{css,js}/vendor/` are deleted too,
        // which is what
        // `test_every_linked_asset_is_a_file_that_exists` below would otherwise
        // have gone on checking for ever.
        foreach ([
            '/assets/css/uikit.min.css',
            '/assets/js/uikit.min.js',
            '/assets/fontawesome/css/all.min.css',
        ] as $vendor) {
            $this->assertContains($vendor, $paths, $vendor . ' is linked from a layout and the scan missed it');
        }
    }

    public function test_every_linked_asset_is_a_file_that_exists(): void
    {
        $root = dirname(__DIR__, 2);
        $missing = [];

        foreach ($this->bladeFiles() as $file) {
            foreach ($this->assetPathsIn((string) file_get_contents($file)) as [$path, $line]) {
                if (!is_file($root . '/public' . $path)) {
                    $missing[] = sprintf('%s:%d links %s', str_replace($root . '/', '', $file), $line, $path);
                }
            }
        }

        sort($missing);

        $this->assertSame(
            [],
            $missing,
            "Assets linked from Blade that are not in public/:\n" . implode("\n", $missing)
        );
    }
}
