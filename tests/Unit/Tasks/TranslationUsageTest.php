<?php

namespace SentientOS\Tests\Unit\Tasks;

use App\Services\TasksNavigation;
use PHPUnit\Framework\TestCase;

/**
 * Every `tasks.*` key this product asks for is a key this product has.
 *
 * ⚠️ THE EXISTING COVERAGE TEST DOES NOT ANSWER THIS. `TranslationCoverageTest`
 * checks locale PARITY — that everything in `lang/en/*.php` also exists in `it`
 * and `es`. Nothing checked that a key used in CODE exists at all, and the
 * failure mode of that gap is silent: a missing key returns the key itself,
 * which is a truthy string, so a board renders the literal `app.due_today`
 * and no test notices.
 *
 * ⚠️ WHICH IS HARMLESS TODAY AND DANGEROUS IN PHASE 1. The package move
 * rewrites 2,219 `__('tasks.…')` call sites into the package's translation
 * namespace. A site missed by that rewrite throws nothing and fails nothing —
 * this file is the only thing that would catch it, which is why it is built now,
 * while the keys are still where they have always been.
 *
 * ⚠️ THE LANG ARRAY IS `require`d, NEVER `trans()`ed. AGENTS.md states the rule
 * and it is the only thing that works: `trans()` falls back to the key, so an
 * assertion phrased through it passes on a broken entry. This boots no
 * container, so the helper is not even available.
 *
 * ⚠️ IT SCANS THE JAVASCRIPT TOO, against a different array. `window.t()` reads
 * the map a controller hands over as `$translations`, which every Tasks screen
 * builds from `(array) __('app.js')` — so a key the browser asks for must be
 * in THAT group, not merely somewhere in the file. The failure there is softer
 * than PHP's, because `t()` takes a fallback, but a caller that omits one gets
 * the bare slug on screen exactly as Blade would.
 */
final class TranslationUsageTest extends TestCase
{
    /**
     * Roots scanned for `__('app.…')`.
     *
     * ⚠️ THE PRODUCT'S OWN DIRECTORIES, NOT THE MODULE'S. This list was written
     * in Sentient OS, where every Tasks class sat under a `Tasks/` directory;
     * PiJu's controllers, services, requests, jobs, events and listeners are
     * the top-level ones, and a root that no longer exists is skipped quietly
     * by `usedKeys()` — so for the whole of the extraction this scanner read
     * `resources/views/app` and `app/Support` and nothing else. That hid
     * nothing while every sentence was written in a Blade view; it stopped
     * being harmless the day the work surfaces began to cross (dev-docs/
     * 2026-09-06-pijuapp-work-surfaces.md): a crossed page's strings move from
     * its view into its controller and a presenter under `app/Services`,
     * exactly where the old roots did not look. Page 2 (Activity) took the
     * scan from 1,006 keys to 991 and under the floor below, with every one of
     * the fifteen still asked for — by `ActivityController::labels()` and
     * `ActivityScreen`, unscanned. With the real directories the scan reads
     * ~1,900 keys and the floor means something again.
     */
    private const ROOTS = [
        'app/Services',
        'app/Http/Controllers',
        'app/Http/Requests',
        'app/Jobs',
        'app/Events',
        'app/Listeners',
        // ⚠️ NOT A `Tasks` DIRECTORY, AND THAT IS THE POINT. `Formatter` lives
        // here and asks for `tasks.*` like anything else, but sat outside every
        // root above — so all fifteen of its relative-time keys were absent
        // from all three locales and nothing here said so. A shared helper is
        // where a dead key survives longest: the file name promises formatting,
        // not strings, so nobody thinks to look.
        //
        // ⚠️ IT STILL ONLY SEES THREE OF THOSE FIFTEEN. usedKeys() reads
        // literals, and `Formatter::relativePhrase()` is handed its key through
        // a variable — `__($singularKey)` names nothing this scanner can find.
        // That is the documented limit of the approach, not an oversight here.
        'app/Support',
        'resources/views/app',
    ];

    /**
     * The repository root.
     *
     * @return string
     */
    private function root(): string
    {
        return dirname(__DIR__, 3);
    }

    /**
     * Every key in `lang/en/app.php`, nested ones flattened with dots.
     *
     * @return array<int, string>
     */
    private function declaredKeys(): array
    {
        /** @var array<string, mixed> $lang */
        $lang = require $this->root() . '/lang/en/app.php';

        $flatten = static function (array $arr, string $prefix) use (&$flatten): array {
            $out = [];

            foreach ($arr as $key => $value) {
                $full = $prefix === '' ? (string) $key : $prefix . '.' . $key;
                // ⚠️ THE GROUP ITSELF IS A KEY TOO. Two call sites ask for a
                // whole sub-array — `(array) __('app.js')` and
                // `(array) __('app.quick_add_words')` — so a branch is as
                // real a key as a leaf, and a test that kept only leaves would
                // report both as missing.
                $out[] = $full;

                if (is_array($value)) {
                    $out = array_merge($out, $flatten($value, $full));
                }
            }

            return $out;
        };

        return $flatten($lang, '');
    }

    /**
     * Source with its comments removed.
     *
     * ⚠️ COMMENTS ARE STRIPPED FOR A REASON THAT ALREADY BIT. This product
     * discusses its own keys in prose — `MyTasksController` has a docblock
     * whose whole point is that `tasks.home_space1` is NOT a translation key —
     * and a scanner reading comments reports that sentence as a broken key.
     *
     * @param string $path
     * @return string
     */
    private function stripped(string $path): string
    {
        $src = (string) file_get_contents($path);

        if (str_ends_with($path, '.blade.php')) {
            $src = (string) preg_replace('/\{\{--.*?--\}\}/s', '', $src);
            $src = (string) preg_replace('~^\s*//.*$~m', '', $src);
            $src = (string) preg_replace('~/\*.*?\*/~s', '', $src);

            return $src;
        }

        $kept = '';

        foreach (token_get_all($src) as $token) {
            if (is_array($token) && in_array($token[0], [T_COMMENT, T_DOC_COMMENT], true)) {
                continue;
            }

            $kept .= is_array($token) ? $token[1] : $token;
        }

        return $kept;
    }

    /**
     * Every literal `tasks.*` key the product asks for, and where.
     *
     * ⚠️ ONLY LITERALS, AND ONLY WHERE THE ARGUMENT ENDS THERE. Several sites
     * build a key — `__('app.activity_kind_' . $kind)` — and the prefix is
     * not itself a key. The trailing `[,)]` is what tells the two apart; without
     * it every one of those prefixes is reported missing.
     *
     * @return array<string, string> Key => first file that asks for it.
     */
    private function usedKeys(): array
    {
        $pattern = '/(?:__|trans|@lang)\(\s*([\'"])app\.([A-Za-z0-9_.]+)\1\s*[,)]/';
        $used = [];

        foreach (self::ROOTS as $relative) {
            $root = $this->root() . '/' . $relative;

            if (!is_dir($root)) {
                continue;
            }

            $files = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($root));

            foreach ($files as $file) {
                if (!$file->isFile() || !str_ends_with($file->getFilename(), '.php')) {
                    continue;
                }

                preg_match_all($pattern, $this->stripped($file->getPathname()), $matches, PREG_SET_ORDER);

                foreach ($matches as $match) {
                    $used[$match[2]] ??= str_replace($this->root() . '/', '', $file->getPathname());
                }
            }
        }

        return $used;
    }

    public function testTheScanFindsTheKeysItIsSupposedTo(): void
    {
        $used = $this->usedKeys();

        // A guard on the guard: a regex that silently stopped matching would
        // make every assertion below pass by finding nothing at all.
        $this->assertGreaterThan(1000, count($used), 'The scanner found almost nothing.');
    }

    public function testEveryKeyTheModuleAsksForExists(): void
    {
        $declared = array_flip($this->declaredKeys());
        $missing = [];

        foreach ($this->usedKeys() as $key => $where) {
            if (!isset($declared[$key])) {
                $missing[] = 'app.' . $key . '  (' . $where . ')';
            }
        }

        sort($missing);

        $this->assertSame(
            [],
            $missing,
            "These keys are asked for and do not exist. A missing key returns "
            . "ITSELF, which is truthy, so the reader sees the slug and nothing "
            . "fails:\n  " . implode("\n  ", $missing)
        );
    }

    /**
     * ⚠️ AND THE RAIL'S LABELS, which are keys resolved somewhere else entirely.
     * `TasksNavigation` is pure PHP by design — no container, no `__()` — so
     * its `label` values are strings nobody translates until a Blade draws
     * them. `TasksNavigationTest` checks where each item POINTS, never what it
     * is called, so a renamed key there survives every other test in the suite.
     */
    public function testEveryRailAndTabLabelExists(): void
    {
        $declared = array_flip($this->declaredKeys());
        $labels = array_column(TasksNavigation::items(), 'label');

        foreach (TasksNavigation::groups() as $group) {
            foreach ($group as $entry) {
                if (isset($entry['label'])) {
                    $labels[] = $entry['label'];
                }
            }
        }

        $missing = [];

        foreach (array_unique($labels) as $label) {
            if (!str_starts_with((string) $label, 'app.')) {
                continue;
            }

            if (!isset($declared[substr((string) $label, strlen('app.'))])) {
                $missing[] = $label;
            }
        }

        sort($missing);

        $this->assertSame([], $missing, 'Rail or tab labels naming keys that do not exist.');
    }
    /**
     * Every `t('…')` the browser asks for is in the group the page is given.
     *
     * ⚠️ A DIFFERENT ARRAY FROM EVERY OTHER ASSERTION HERE. The rest of this
     * file checks `lang/en/app.php` as a whole; the browser only ever sees
     * the `js` sub-array, so a key that exists at the top level and not in
     * `js` is missing as far as a script is concerned.
     *
     * @return void
     */
    public function testEveryKeyTheBrowserAsksForIsInTheJsGroup(): void
    {
        /** @var array<string, mixed> $lang */
        $lang = require $this->root() . '/lang/en/app.php';
        $group = array_flip(array_keys((array) ($lang['js'] ?? [])));

        $used = [];

        foreach ($this->browserSources() as $path) {
            $src = (string) file_get_contents($path);
            $src = (string) preg_replace('~/\*.*?\*/~s', '', $src);
            $src = (string) preg_replace('~^\s*//.*$~m', '', $src);

            // ⚠️ THE TRAILING `[,)]` AGAIN, for the reason usedKeys() gives:
            // `t('priority_' + p)` names no key, and four such prefixes are
            // reported missing without it.
            //
            // ⚠️ `PijuT(` TOO — the desktop's own alias for the same global
            // (`store.js`'s bare `PijuT`, read directly by the 118 files under
            // `new Function(source)` and by several desktop modules that
            // never import `t` from `web/t.ts`).
            //
            // ⚠️ AND `tChoice(` — the desktop's plural helper (`web/t.ts`)
            // reads the same `js` group key as `t()`, just picks a branch of
            // it; a key used only through `tChoice()` (`workLabels.ts`'s
            // `mineRowOnBoards`) is still a real browser use.
            preg_match_all("~(?<![\\w.])(?:t|tChoice|PijuT)\\(\\s*'([A-Za-z0-9_]+)'\\s*[,)]~", $src, $matches, PREG_SET_ORDER);

            foreach ($matches as $match) {
                $used[$match[1]] ??= basename($path);
            }
        }

        // ⚠️ THE FLOOR MOVED WITH THE SCAN. 300 was right while this read 48
        // `.js` files and found ~310 keys; it reads 315 files and finds ~696
        // now, and a floor at less than half the real number would sit quietly
        // through a regex that had stopped matching most of the tree.
        $this->assertGreaterThan(600, count($used), 'The browser scanner found almost nothing.');

        $missing = [];

        foreach ($used as $key => $file) {
            if (!isset($group[$key])) {
                $missing[] = $key . '  (' . $file . ')';
            }
        }

        sort($missing);

        $this->assertSame(
            [],
            $missing,
            "These keys are asked for by scripts and are not in the `js` group "
            . "the page is handed:\n  " . implode("\n  ", $missing)
        );
    }

    /**
     * Every browser file that can call `t('…')`.
     *
     * ⚠️ `.ts`/`.tsx` TOO, AND THEY WERE MISSING. This scan globbed
     * `resources/js/app/*.js` alone, which was the whole browser tree when it
     * was written and is now the half of it that is shrinking: `web/t.ts`
     * exports the same `t()` over the same `js` group, and every module Phase 8
     * ports takes its call sites out of this scan's sight. `note-menu.js`
     * leaving took the count from 310 to 297 and tripped the floor below, with
     * all thirteen of its keys still asked for — by `web/noteMenu.ts`, which
     * this scan could not see. `__tests__` is excluded: a fixture naming a key
     * is not a sentence anybody reads.
     *
     * @return array<int, string>
     */
    private function browserSources(): array
    {
        $found = glob($this->root() . '/resources/js/app/*.js') ?: [];

        // ⚠️ AND `apps/desktop/src` (B1, `dev-docs/2026-09-24-desktop-settings-and-language.md`)
        // — the desktop draws no English literal of its own either, and its
        // `.ts`/`.tsx` files call the very same `t()`/`PijuT()`.
        foreach ([$this->root() . '/resources/js/web', $this->root() . '/apps/desktop/src'] as $dir) {
            $tree = new \RecursiveIteratorIterator(
                new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS)
            );

            foreach ($tree as $entry) {
                /** @var \SplFileInfo $entry */
                $path = $entry->getPathname();

                if (!preg_match('~\.tsx?$~', $path) || str_contains($path, '/__tests__/')) {
                    continue;
                }

                $found[] = $path;
            }
        }

        sort($found);

        return $found;
    }
}
