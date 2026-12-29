<?php

namespace Tests\Feature;

use PHPUnit\Framework\TestCase;
use Tests\Support\FindsFiles;

/**
 * Every `@vite(...)` names a real entry, and every module is reachable from one.
 *
 * ⚠️ THE SUITE RENDERS VIEWS WITH `withoutVite()`, WHICH IS WHY THIS EXISTS.
 * Without it `@vite` throws when there is no build, so every Feature test that
 * renders a page would fail for a reason that has nothing to do with the page.
 * With it, `@vite` emits nothing — and an argument naming a file that does not
 * exist, or a file Vite was never told to build, emits nothing just as quietly.
 * The tests would stay green and the built page would throw on the first
 * request. So the fake has to be paid for by checking the real thing here.
 *
 * ⚠️ EXISTING IS NOT ENOUGH; IT HAS TO BE AN ENTRY. `@vite` resolves its
 * argument against the manifest, and only the paths listed as inputs in
 * vite.config.js are in it. A module under resources/js/app/ is a real file
 * and would still raise "Unable to locate file in Vite manifest" — so this
 * asserts membership of the two globbed input directories, which is what the
 * config actually builds.
 *
 * ⚠️ AND THE OTHER DIRECTION, WHICH IS THE ONE THE MOVE COULD BREAK. 108 files
 * became modules that nothing loads by name any more; they run only because
 * some entry imports them. A `<script src>` the rewrite failed to convert would
 * leave its module orphaned — present, correct, and never executed on any page.
 * Nothing errors. So the last test walks the import graph from the entries and
 * asserts it reaches every module.
 *
 * ⚠️ NO CONTAINER. Extends PHPUnit's TestCase: this reads files.
 */
class EveryViteEntryExistsTest extends TestCase
{
    use FindsFiles;

    /**
     * The guest vocabulary, written before the screens that will import it.
     *
     * ⚠️ A LIST WITH AN EXPIRY DATE, NOT AN EXCLUSION. Phase 7 lands the
     * sign-in host's vocabulary (`ui/auth/`, `web/guest/`) in step 0b and the
     * eight screens that import it in batches 1–3, which is one commit's worth
     * of "present and never executed" held open on purpose across several
     * commits — the exact state the walk below exists to report. Every name
     * here is a promise that a screen is coming.
     *
     * ⚠️ AND IT EMPTIES ITSELF. `test_the_guest_vocabulary_is_still_waiting()`
     * asserts each name is STILL unreached, so the first screen to import one
     * turns this file red with the line to delete. A plain exclusion list would
     * have silently outlived the reason for it, which is how every such list
     * ends up permanent.
     *
     * @var array<int, string>
     */
    private const AWAITING_A_CALLER = [
        // ⚠️ IT IS EMPTY AGAIN, AND IT EMPTIED ITSELF FOR THE SECOND TIME
        // EXACTLY AS DESIGNED. It held the React quick-add box's ten files —
        // `ui/app/quickAdd/QuickAddBox.tsx`, `QuickAddMenu.tsx`, the five
        // `panels/*.tsx`, `quickAddCalc.ts`, `web/chrome/QuickAddHost.tsx` and
        // `quickAddStore.ts` — through round 4b-ii, which was split in two on
        // purpose: commit A built the box and mounted it nowhere, because it
        // and `web/quickAdd/box.ts` both assign `window.TasksQuickAdd` bare and
        // a document running both keeps whichever it evaluated last (round 4a's
        // own defect, on four dialogs at once). The flip landed 2026-09-18:
        // `Shell.tsx` mounts `<QuickAddHost />` and `inertia.blade.php` no
        // longer includes `app.partials.quick-add`, so this test went red
        // naming the ten lines to delete, and deleting them was part of the
        // switch-on rather than a chore afterwards.
        //
        // ⚠️ AND IT HELD THE React TASK PANEL'S FOUR BEFORE THEM. It held the
        // React task panel's four files — `app/task/TaskPanelHost.tsx`,
        // `panel.ts`, `place.ts`, `taskPanelStore.ts` — while work-surfaces
        // page 10 stage 2 was built and held. The flip landed on 2026-09-08:
        // `Shell.tsx` mounts `<TaskPanelHost />` and `inertia.blade.php` no
        // longer `@include`s the vanilla drawer, so this test went red naming
        // the four lines to delete, and deleting them was part of the
        // switch-on rather than a separate chore.
        //
        // Leave it empty rather than deleting the constant: the mechanism —
        // a list that asserts its own entries are STILL unreached — is the
        // reusable half, and the next screen built ahead of its caller wants
        // it here rather than reinvented.

        // The new editor, built in P0 of
        // `dev-docs/2026-10-05-collaborative-editing-build-plan.md` ahead of
        // its hosts. P2 moved the web hosts to `editorBox.ts` and 18 of its
        // 19 modules left this list; `content.ts` stays, read only by the
        // fidelity test and (P4) Node's seed, until a client module imports it.
        'resources/js/web/proseEditor/content.ts',
    ];

    private function root(): string
    {
        return dirname(__DIR__, 2);
    }


    /**
     * The locales that have a lang directory.
     *
     * @return array<int, string>
     */
    private function locales(): array
    {
        $found = [];

        foreach (glob($this->root() . '/lang/*', GLOB_ONLYDIR) ?: [] as $dir) {
            $found[] = basename($dir);
        }

        sort($found);

        return $found;
    }

    /**
     * Every path named inside a `@vite(...)` in any Blade file, with its line.
     *
     * Both spellings: `@vite('one')` and `@vite(['a', 'b'])`.
     *
     * @return array<int, array{0: string, 1: string, 2: int}> path, file, line.
     */
    private function viteArguments(): array
    {
        $found = [];

        foreach ($this->filesUnder($this->root() . '/resources/views', '.blade.php') as $file) {
            $lines = explode("\n", (string) file_get_contents($file));

            foreach ($lines as $number => $line) {
                if (preg_match('/@vite\((.*)\)/', $line, $call) !== 1) {
                    continue;
                }

                $where = str_replace($this->root() . '/', '', $file);

                // ⚠️ ONE ARGUMENT IS COMPUTED, and skipping it would be worse
                // than failing on it. The layout loads the reader's own strings
                // with `@vite('resources/js/lang/' . app()->getLocale() . '.js')`;
                // a scanner that pulled the quoted fragments out of that would
                // check two paths that do not exist, and one that ignored the
                // line would leave every locale module unchecked. Expanded over
                // the locales that actually have a lang directory, so all three
                // are asserted.
                if (str_contains($call[1], 'app()->getLocale()')) {
                    foreach ($this->locales() as $locale) {
                        $found[] = ['resources/js/lang/' . $locale . '.js', $where, $number + 1];
                    }

                    continue;
                }

                if (preg_match_all("/'([^']+)'/", $call[1], $paths) === 0) {
                    continue;
                }

                foreach ($paths[1] as $path) {
                    $found[] = [$path, $where, $number + 1];
                }
            }
        }

        return $found;
    }

    /**
     * ⚠️ THE PREMISE. A scan matching nothing would make both tests below pass
     * over a tree in which every `@vite` call had been deleted.
     */
    public function test_the_scan_finds_the_entries_the_views_name(): void
    {
        $paths = array_column($this->viteArguments(), 0);

        // ⚠️ 40 UNTIL ROUND 6 (2026-09-18). The premise is the paragraph
        // above: a scan matching NOTHING would make both tests below pass
        // over a tree whose `@vite` calls had all been deleted. That premise
        // alone would be satisfied by `assertGreaterThan(0, …)` — it is not
        // what sets this number. What sets it is the file's own older
        // discipline (see the crossings recorded below this method, in
        // `orphans()`): the floor is kept CLOSE to the real count, with the
        // same two-to-three slack every earlier crossing held, so that it
        // stays a live ratchet instead of a number nobody has to think about
        // again. The real count is 39; the floor is 36, three of slack, the
        // same width the 43 -> 40 crossing held before it.
        //
        // The count fell 43 -> 39 that day because four entries stopped
        // existing, each measured dead before it went: `app-quick-add.css`
        // (no `tasks-qa-*` class is emitted anywhere), `person-select.css`
        // (every rule in it was Tom Select's skin or the deleted picker's
        // markup — `.tasks-usage-pick`'s real rules are `app.css:24577`),
        // `pages/layouts-admin.js` and `pages/app-layouts-admin-1.js` (both
        // left with zero imports once `person-select.js`, `user-menu.js` and
        // `space-pin.js` went). Measured by running this test, never by
        // subtracting from the last number.
        //
        // ⚠️ THE TEETH ARE THE FOUR `assertContains` BELOW, NOT THIS LINE.
        // They name `app.css`, `head-transport.js`, `inertia-auth.tsx` and
        // `pages/inertia.tsx` individually, which is what actually catches a
        // rewrite that drops an entry that matters — the same discipline
        // `EveryLinkedAssetExistsTest` uses for the vendor assets, where
        // naming them is called "a stronger premise than a threshold".
        $this->assertGreaterThan(36, count($paths), 'the views name dozens of entries; the scan found almost none');
        $this->assertContains('resources/css/app.css', $paths, "the module's own stylesheet must be loaded");
        $this->assertContains(
            'resources/js/pages/head-transport.js',
            $paths,
            'the interceptor must be loaded, and first'
        );
        // ⚠️ THE SECOND CLIENT ENTRY, NAMED BY THE SECOND ROOT VIEW. The
        // sign-in host renders through `inertia-auth.blade.php`, which is the
        // only view that names it — so a rewrite that dropped that `@vite`
        // would leave eight guest pages with no JavaScript at all, and
        // `test_every_built_entry_is_named_by_some_view` below would call the
        // entry an orphan rather than call the page broken.
        $this->assertContains(
            'resources/js/pages/inertia-auth.tsx',
            $paths,
            'the guest entry must be named by resources/views/inertia-auth.blade.php'
        );
        // ⚠️ THE APP ENTRY ITSELF, NAMED BY NONE OF THE OTHER THREE. It is
        // the one that mounts the whole React tree — `inertia.blade.php`'s
        // `@vite('resources/js/pages/inertia.tsx')` — and none of the checks
        // above would notice if a rewrite dropped it: `app.css` and
        // `head-transport.js` are named alongside it from the same view, not
        // by it, and `inertia-auth.tsx` is named from the other one.
        $this->assertContains(
            'resources/js/pages/inertia.tsx',
            $paths,
            'the app entry must be named by resources/views/inertia.blade.php'
        );
    }

    /**
     * ⚠️ THE APP ENTRY MUST REFUSE THE GUEST SCREENS, AND THE COST OF FORGETTING
     * IS INVISIBLE. `pages/inertia.tsx`'s glob is EAGER and `**` matches
     * `web/screens/Auth/`, so without this pattern every application page's
     * static graph grows by the eight sign-in screens, `ui/auth/` and whatever
     * `web/guest/` they reach — none of which a signed-in visit ever needs.
     * Nothing fails; the bundle simply gets bigger, which is exactly the shape
     * of the `__tests__` bug `TheBundleKeepsTheTestsOutTest` exists for.
     */
    public function test_the_app_entry_refuses_the_guest_screens(): void
    {
        $this->assertStringContainsString(
            "'!../web/screens/Auth/**'",
            (string) file_get_contents($this->root() . '/resources/js/pages/inertia.tsx'),
            'resources/js/pages/inertia.tsx must exclude the guest screens; '
                . 'resources/js/pages/inertia-auth.tsx is the entry that reaches them'
        );
    }

    public function test_every_named_entry_is_a_file_vite_was_told_to_build(): void
    {
        $root = $this->root();
        $problems = [];

        foreach ($this->viteArguments() as [$path, $file, $line]) {
            if (!is_file($root . '/' . $path)) {
                $problems[] = sprintf('%s:%d names %s, which is not a file', $file, $line, $path);
                continue;
            }

            // The three directories vite.config.js globs, non-recursively. The
            // lang one excludes store.js there, and so does this: store.js is
            // imported by the locale modules and by every module that calls
            // t(), never named.
            //
            // ⚠️ `pages/` IS GLOBBED TWICE THERE — once for `.js` and once for
            // `.tsx` — and a `.ts` in that directory is deliberately NOT an
            // entry. The React tree is ONE entry that mounts every screen it
            // knows; a bare TypeScript module beside it is something imported.
            $isEntry = preg_match('#^resources/css/[^/]+\.css$#', $path) === 1
                || preg_match('#^resources/js/pages/[^/]+\.(js|tsx)$#', $path) === 1
                || (preg_match('#^resources/js/lang/[^/]+\.js$#', $path) === 1
                    && !str_ends_with($path, '/store.js'));

            if (!$isEntry) {
                $problems[] = sprintf(
                    '%s:%d names %s, which exists but is not an input in vite.config.js',
                    $file,
                    $line,
                    $path
                );
            }
        }

        sort($problems);

        $this->assertSame([], $problems, "Vite entries named from Blade that will not resolve:\n" . implode("\n", $problems));
    }

    /**
     * ⚠️ THE REVERSE ORPHAN, which costs build time rather than correctness.
     * vite.config.js globs its inputs, so an entry file is built the moment it
     * exists -- whether or not any view names it. A view that stops naming one
     * leaves it building forever, and nothing anywhere reports that: the page
     * is right, the build is green, and the only symptom is a chunk nobody
     * fetches. The forward test below catches a module no entry reaches; this
     * one catches an entry no view reaches.
     */
    public function test_every_built_entry_is_named_by_some_view(): void
    {
        $root = $this->root();

        $named = [];
        foreach ($this->viteArguments() as [$path]) {
            $named[$path] = true;
        }

        $this->assertNotSame([], $named, 'no view names an entry; the check below would prove nothing');

        // ⚠️ `.tsx` IS AN ENTRY DIRECTORY MEMBER TOO, and `vite.config.js` globs
        // it with a second call rather than a widened filter — so a `.ts` file
        // dropped into `pages/` is NOT an entry, and this list must agree with
        // that or the two checks below start disagreeing about the same file.
        // ⚠️ `resources/css` IS GLOBBED FLAT, NOT RECURSIVELY — `vite.config.js`'s
        // own `dirEntries()` is a plain `readdirSync`, and `resources/css/shared/`
        // (the rich editor's CSS, `@import`ed by `app.css`) is not an entry: it
        // would report as a built-but-unnamed orphan on every run otherwise.
        $cssTopLevel = array_values(array_filter(
            glob($root . '/resources/css/*.css') ?: [],
            'is_file'
        ));
        sort($cssTopLevel);

        $built = array_merge(
            $this->filesUnder($root . '/resources/js/pages', '.js'),
            $this->filesUnder($root . '/resources/js/pages', '.tsx'),
            $cssTopLevel
        );

        $orphans = [];
        foreach ($built as $file) {
            $relative = str_replace($root . '/', '', $file);

            if (!isset($named[$relative])) {
                $orphans[] = $relative;
            }
        }

        sort($orphans);

        $this->assertSame(
            [],
            $orphans,
            "Entries Vite builds that no view names:\n" . implode("\n", $orphans)
        );
    }

    // ⚠️ `test_every_settings_tab_script_is_loaded_by_the_layout` WENT WITH
    // THE FLIP. It pinned a vanilla-modal-only hazard: a settings tab's own
    // script was needed by the layout because the modal injected a tab's
    // markup with `innerHTML`, which executes no `<script>` it is handed —
    // `security-passkeys.js` shipping its "add a passkey" block `hidden` and
    // never revealed is how that came to be tested at all. React never
    // injects markup that way, so the hazard cannot recur regardless of how
    // the dialog is drawn.
    //
    // ⚠️ AND THE SENTENCE THIS PARAGRAPH USED TO CARRY ABOUT *HOW* IT IS
    // DRAWN IS ITSELF GONE. `resources/js/pages/settings-dialog.tsx` — the
    // Blade island's own entry, once a second bundle mounted whole on every
    // Blade page — was deleted with the rest of the chrome: `inertia.blade
    // .php`'s `#app` is an empty skeleton now, every page is the one Inertia
    // tree, and `Shell.tsx` renders `resources/js/web/settings/Host.tsx`
    // (`host="inertia"`) directly, the same as `ConfirmEmailBanner` and
    // `BugReportHost`. There is only the one host left, and nothing named by
    // a `@vite(...)` call for this test to check.



    /**
     * Does one of `import.meta.glob`'s `!` patterns exclude this file?
     *
     * @param array<int, string> $refused
     * @param string $from
     * @param string $file
     * @return bool
     */
    private function refusedBy(array $refused, string $from, string $file): bool
    {
        foreach ($refused as $pattern) {
            if (in_array($file, $this->glob($from, $pattern), true)) {
                return true;
            }
        }

        return false;
    }

    /**
     * The files a specifier could mean, in the order a bundler tries them.
     *
     * ⚠️ TYPESCRIPT IMPORTS CARRY NO EXTENSION AND THE TARGET IS NOT A `.js`.
     * `import { t } from '../t'` is `../t.ts`; `from './appearance'` is
     * `./appearance.tsx`. Resolving only the literal string finds neither, and
     * the module then reads as unreachable from any entry — which is this
     * test's own failure mode rather than the application's.
     *
     * ⚠️ `resources/js/tokens.ts` IS GENERATED AND MAY NOT EXIST. `realpath`
     * answers false for it in a clone that has never run `php artisan
     * theme:css`, and the caller drops it — the same treatment `lang/` gets and
     * for the same reason.
     *
     * ⚠️ A SPECIFIER THAT NAMES A DIRECTORY NEVER OFFERS ITSELF AS A
     * CANDIDATE. `import { LoginCard } from '../../../ui/auth'` resolves
     * `realpath()` against `ui/auth` just as happily as it does against a
     * file — a directory has a real path too — and the caller below enqueues
     * every candidate that resolves, not only the first, so the bare
     * directory landed in the walk alongside `ui/auth/index.ts` and
     * `file_get_contents()` raised "Is a directory" the moment it was
     * dequeued. Checking `is_dir()` here, against the SAME base `$from` the
     * caller resolves every candidate from, is what lets this return only the
     * index files for a directory specifier — the walk still reaches
     * `ui/auth/index.ts` exactly as before, and nothing else changes, because
     * a directory contributes no imports of its own for the walk to miss.
     *
     * @param string $specifier
     * @param string $from The directory the specifier is resolved against — the importing file's own directory.
     * @return array<int, string>
     */
    private function candidates(string $specifier, string $from): array
    {
        if (!str_starts_with($specifier, '.')) {
            return [];
        }

        if (is_dir($from . '/' . $specifier)) {
            return [
                $specifier . '/index.ts',
                $specifier . '/index.tsx',
                $specifier . '/index.js',
            ];
        }

        return [
            $specifier,
            $specifier . '.ts',
            $specifier . '.tsx',
            $specifier . '.js',
            $specifier . '/index.ts',
            $specifier . '/index.tsx',
            $specifier . '/index.js',
        ];
    }

    /**
     * Every file an `import.meta.glob` pattern reaches, from one directory.
     *
     * Only the two wildcards Vite's own patterns use here — `**` for any depth
     * and `*` for one segment — because a test that reimplemented the whole of
     * fast-glob would be a second thing to be wrong.
     *
     * @param string $from
     * @param string $pattern
     * @return array<int, string>
     */
    private function glob(string $from, string $pattern): array
    {
        $quoted = preg_quote($pattern, '#');
        $regex = '#^' . str_replace(
            ['\*\*/', '\*\*', '\*'],
            ['(?:.*/)?', '.*', '[^/]*'],
            $quoted
        ) . '$#';

        $base = $from;
        $prefix = '';

        while (str_starts_with($prefix . $pattern, '../') || str_starts_with(ltrim($pattern, './'), '')) {
            break;
        }

        $found = [];
        $root = realpath($from . '/' . rtrim(explode('*', $pattern)[0], '/'));

        if ($root === false || !is_dir($root)) {
            return [];
        }

        foreach (['.ts', '.tsx', '.js'] as $extension) {
            foreach ($this->filesUnder($root, $extension) as $file) {
                $relative = $this->relativeTo($from, $file);

                if (preg_match($regex, $relative) === 1) {
                    $found[] = $file;
                }
            }
        }

        return $found;
    }

    /**
     * `$file` as a specifier would spell it from `$from`, dots and all.
     *
     * @param string $from
     * @param string $file
     * @return string
     */
    private function relativeTo(string $from, string $file): string
    {
        $fromParts = explode('/', trim((string) realpath($from), '/'));
        $fileParts = explode('/', trim((string) realpath($file), '/'));

        while ($fromParts !== [] && $fileParts !== [] && $fromParts[0] === $fileParts[0]) {
            array_shift($fromParts);
            array_shift($fileParts);
        }

        // ⚠️ `./` WHEN THE FILE IS AT OR BELOW `$from`, AND WITHOUT IT ONE
        // ENTRY'S GLOB SILENTLY MATCHES NOTHING. Every pattern under
        // `resources/js/pages/` starts `../`, so this only ever produced the
        // `../` form — but `resources/js/ssr.tsx` sits beside `web/`, its
        // patterns start `./`, and a path with no prefix cannot match a regex
        // built from one that has. The walk from that root would then follow
        // no screens at all, and would report the failure as somebody else's.
        if ($fromParts === []) {
            return './' . implode('/', $fileParts);
        }

        return str_repeat('../', count($fromParts)) . implode('/', $fileParts);
    }

    /**
     * Every module under `resources/js` that no entry's import graph reaches.
     *
     * @return array<int, string>
     */
    private function orphans(): array
    {
        $root = $this->root();
        $jsRoot = $root . '/resources/js';

        $queue = array_merge(
            $this->filesUnder($jsRoot . '/pages', '.js'),
            $this->filesUnder($jsRoot . '/pages', '.tsx'),
            // ⚠️ A SECOND ROOT, AND A REAL ENTRY THAT IS NOT A VITE `input`.
            // `resources/js/ssr.tsx` reaches this build through
            // `laravel({ ssr: … })`; it is deliberately NOT under `pages/`,
            // because that directory is globbed into the CLIENT input array
            // and an SSR entry there would ship `@inertiajs/react/server` —
            // and node's `http`, `node:cluster`, `node:os` — to a browser.
            // Being outside `pages/` makes it invisible to the two checks
            // above and NOT to this one, which seeds from `pages/` and then
            // reports every module under `resources/js` that nothing reached.
            // Without this line it is an orphan from the commit that creates
            // it, and so is everything only it imports. See
            // dev-docs/2026-09-06-pijuapp-phase7-sign-in-host-and-public-pages.md
            // §3.3.
            [$jsRoot . '/ssr.tsx']
        );
        // ⚠️ A FLOOR, NOT A CENSUS, AND IT FALLS AS THE MIGRATION RUNS. This
        // guards one thing: that the seed found entries at all, so the orphan
        // walk below is walking something. It is NOT a count of the entries
        // that ought to exist -- every page of the React migration retires
        // Blade entries on purpose (work surfaces page 10 deleted
        // `app-task.js` and took the seed from 41 to exactly 40, which is how
        // this number was found to be ratcheted against its own purpose), and
        // 12 and 13 retire many more. Lower it deliberately when a crossing
        // takes it below; never raise it to the current count. It is kept
        // CLOSE to the real number on purpose -- a floor with fifteen entries
        // of slack stops being a live ratchet and stops making anybody think.
        //
        // ⚠️ 35 -> 26, AND PAGE 12 IS THE CROSSING THAT DID IT. Deleting
        // `space.blade.php` took its nine entries (`app-space-1.js` ..
        // `app-space-9.js`) with it, 38 -> 29, and this line failed exactly as
        // its own paragraph says it should. The slack is three, the same as
        // the number it replaces had.
        //
        // ⚠️ 29 -> 28, AND PAGE 13 IS THE CROSSING THAT DID IT. Deleting
        // `plan.blade.php` took its one entry (`app-plan.js`) with it. The
        // seed did not cross the old floor of 26 on its own, but the floor is
        // kept CLOSE to the real number on purpose, so it moves with the
        // count regardless. The slack is three, same as before.
        //
        // ⚠️ 28 -> 22, AND RETIRING `/mine`'s BLADE FALLBACK IS THE CROSSING
        // THAT DID IT. Deleting `my-tasks.blade.php` and `config('tasks.react_mine')`
        // took the six `app-my-tasks-*.js` entries it was the last caller of
        // with it (`/mine` answers Inertia unconditionally now — see
        // `MyTasksController::rendersReact()`'s own docblock), 28 -> 22, and
        // this line failed exactly as its own paragraph says it should. The
        // slack is three, same as before.
        //
        // ⚠️ 20 -> 17, AND THE LAYOUT-CHAIN DELETION IS THE CROSSING THAT DID
        // IT. THREE entries went, not two: `settings-dialog.tsx` as well, whose
        // sole caller `app/partials/settings-dialog.blade.php` stood behind a
        // guard (`empty($reactShell ?? false)`) that the one remaining extender
        // could never satisfy, and whose own `script[data-page]` self-check
        // would have refused anyway. `Shell.tsx` renders
        // `resources/js/web/settings/Host.tsx` with `host="inertia"` directly.
        // The other two: `components-bug-report-widget.js` (its sole caller,
        // `components/bug-report-widget.blade.php`, is deleted — the React
        // `BugReportHost.tsx` `Shell.tsx` mounts now draws the widget, off
        // the same `bug-report.css`) and `confirm-email-dialog.tsx` (its sole
        // caller, `app/partials/confirm-email-banner.blade.php`, is deleted
        // too — `Shell.tsx` already renders `ConfirmEmailBanner` and
        // `ConfirmEmailDialogHost` with `host="inertia"` directly, on every
        // page, since every page is the Inertia tree now) both went. The seed
        // is 17 and the floor is 15, so the slack is two rather than the usual
        // three — deliberately, because this crossing is the one that ends the
        // Blade era and the next deletion here should have to think.
        //
        // ⚠️ 18 -> 14, AND THE FOUR DIALOG WINDOWS ARE THE CROSSING THAT DID
        // IT — phase 8 part 2b round 4a, 2026-09-17. Four entries went, each a
        // docblock over a single side-effect import of the one vanilla module
        // its Blade partial shipped beside its markup, and all four of those
        // modules went with them:
        //   `app-partials-prompt-dialog.js` -> `app/prompt-dialog.js`. Drawn
        //     now by `web/chrome/PromptDialogHost.tsx`, mounted once from
        //     `web/chrome/Shell.tsx`; `web/chrome/promptStore.ts` publishes
        //     `window.TasksPrompt` at import time for the vanilla callers.
        //   `app-partials-task-dialogs.js` -> `app/delete-dialog.js`. Drawn now
        //     by `web/chrome/DeleteDialogHost.tsx`; `deleteDialogStore.ts`
        //     publishes `window.TasksDeleteDialog`. Its partial SURVIVES, for
        //     the merge dialog alone, and carries no `@vite` any more — read
        //     that file's own head comment.
        //   `app-partials-block-repeat.js` -> `app/block-repeat.js`. Drawn now
        //     by `web/chrome/BlockRepeatDialogHost.tsx`, whose nine field names
        //     arrive from `App\Services\BlockRepeatChrome` through
        //     `Chrome::dialogs()` because four of them are root-only lang keys
        //     the browser translator cannot reach.
        //   `app-partials-event-detail.js` -> `app/event-detail.js`. Drawn now
        //     by `web/chrome/EventDetailDialogHost.tsx`;
        //     `eventDetailStore.ts` publishes the write half of
        //     `window.TasksEventDetail` and the host assigns `open`.
        // This line failed exactly as its own paragraph says it should.
        //
        // ⚠️ AND THE PARAGRAPH ABOVE MISCOUNTED ITS OWN SEED, WHICH IS WHY
        // THESE NUMBERS DO NOT CONTINUE ITS ARITHMETIC. It says "the seed is
        // 17 and the floor is 15, so the slack is two"; `count($queue)` at that
        // commit was 18, because the queue is `pages/*.js` + `pages/*.tsx` PLUS
        // `resources/js/ssr.tsx`, appended above by the second-root note, and
        // that one is easy to count past. The real slack was three, not two.
        // Measured rather than derived this time: the seed is 14 and the floor
        // below is 12, so the slack is genuinely two — the deliberate tightness
        // the paragraph above was reaching for. Count this line by running the
        // walk, never by subtracting from the last number.
        // ⚠️ 12 UNTIL ROUND 6 (2026-09-18), WHEN THE SEED ITSELF BECAME 12.
        // Lowered from this line's own premise — "the entry directory is
        // empty" — and not to clear a red. Two entry FILES were deleted that
        // day, `pages/layouts-admin.js` and `pages/app-layouts-admin-1.js`,
        // each left with zero imports once the modules it loaded
        // (`person-select.js`, `user-menu.js`, `space-pin.js`) were measured
        // dead and removed. Seed 14 -> 12.
        //
        // ⚠️ AND THE WALK STILL PROVES WHAT IT IS FOR. Its job is to reach
        // every module under `resources/js` from some entry; the two that went
        // reached three modules between them, all deleted with them. The seed
        // that matters is `pages/inertia.tsx`, whose `import.meta.glob` pulls
        // in every screen. That is why this line is not the check that
        // catches a dropped seed — the two `assertContains` below it are —
        // and it is NOT a licence to drop this floor toward zero: the same
        // discipline as the test above keeps it close to the real seed, with
        // the same "genuinely two" slack this comment already settled on.
        // Seed 12, floor 10. Count this line by RUNNING the walk, never by
        // subtracting from the last number; the comment above this method
        // records two earlier occasions when somebody did the latter and got
        // it wrong.
        $this->assertGreaterThan(10, count($queue), 'the entry directory is empty; the walk below would prove nothing');
        // ⚠️ THE TWO SEEDS THE ARGUMENT ABOVE NAMES, CHECKED BY NAME. The
        // count above only proves the seed is non-trivial; it says nothing
        // about WHICH files are in it. A rewrite that dropped `pages/
        // inertia.tsx` from the glob below (or renamed `ssr.tsx` without
        // updating the second-root note above) would still pass the count —
        // the queue would just be twelve other files — and every module only
        // that one seed reaches would read as orphaned for a reason that has
        // nothing to do with the module itself.
        $this->assertContains(
            $jsRoot . '/pages/inertia.tsx',
            $queue,
            'the app entry must seed the walk; its import.meta.glob pulls in every screen'
        );
        $this->assertContains(
            $jsRoot . '/ssr.tsx',
            $queue,
            'the second root must seed the walk too — see the comment above about why it is appended here'
        );

        $seen = [];

        while ($queue !== []) {
            $file = array_pop($queue);
            $real = realpath($file);

            if ($real === false || isset($seen[$real])) {
                continue;
            }

            $seen[$real] = true;
            $source = (string) file_get_contents($real);

            // Static and dynamic alike: both are edges in the graph Rollup walks.
            // ⚠️ THE `from` FORM IS A THIRD EDGE AND TYPESCRIPT ONLY HAS THAT ONE.
            // `import x from './y'` never matches an anchored `^import '...'`,
            // so before this line every `.tsx` module read as importing nothing
            // and its whole subtree read as orphaned.
            preg_match_all(
                "/(?:^(?:import|export)\s+[^';]*?from\s*|^import\s*|\bimport\()\s*'([^']+)'/m",
                $source,
                $imports
            );

            foreach ($imports[1] as $specifier) {
                // ⚠️ `@piju/ui/...` IS AN EDGE TOO, SINCE THE 2026-09-22
                // PROMOTION SWEEP. Before it, nothing under `packages/ui`
                // ever pointed back at `resources/js/ui`, so a bare
                // `@piju/ui/...` specifier was safe to treat the way
                // `candidates()` already does for every other package
                // import — not followed, because it names an npm dependency
                // this walk has no business entering. That stopped being
                // true the day 218 files promoted out of `resources/js/ui`
                // started importing their still-there siblings (a handful
                // of files with a real portability finding, kept back
                // deliberately) by a real path back into it. Left
                // unfollowed, every one of those siblings reads as an
                // orphan: the walk never enters `packages/ui` at all, so it
                // never reaches the edge leading back out. `candidates()`
                // itself stays relative-only — it resolves against `$from`,
                // which means nothing for a package import — so this is
                // resolved here instead, against the repo root directly.
                if (str_starts_with($specifier, '@piju/ui/')) {
                    $piju = $this->root() . '/packages/ui/' . substr($specifier, strlen('@piju/ui/'));

                    foreach ([$piju, $piju . '.ts', $piju . '.tsx', $piju . '/index.ts', $piju . '/index.tsx'] as $candidate) {
                        $target = realpath($candidate);

                        if ($target !== false) {
                            $queue[] = $target;
                        }
                    }

                    continue;
                }

                foreach ($this->candidates($specifier, dirname($real)) as $candidate) {
                    $target = realpath(dirname($real) . '/' . $candidate);

                    if ($target !== false) {
                        $queue[] = $target;
                    }
                }
            }

            // A module worker is another Rollup edge, but it is named inside
            // `new Worker(new URL(..., import.meta.url))`, not an import
            // declaration. The command queue's SQLite worker is the first
            // such entry: Vite emits and executes it as a separate module,
            // so leaving it out of this walk would call a shipped worker an
            // orphan solely because this parser did not speak Vite's syntax.
            preg_match_all(
                "/new\\s+Worker\\(\\s*new\\s+URL\\(\\s*'([^']+)'\\s*,\\s*import\\.meta\\.url\\s*\\)/m",
                $source,
                $workers
            );

            foreach ($workers[1] as $specifier) {
                foreach ($this->candidates($specifier, dirname($real)) as $candidate) {
                    $target = realpath(dirname($real) . '/' . $candidate);

                    if ($target !== false) {
                        $queue[] = $target;
                    }
                }
            }

            // ⚠️ `import.meta.glob` IS AN EDGE ROLLUP WALKS AND A REGEX DOES NOT.
            // `resources/js/pages/inertia.tsx` reaches every screen through one,
            // which is exactly what makes adding a screen a one-file change —
            // and would make every screen read as an orphan here.
            // ⚠️ THE CALL TAKES A STRING **OR** AN ARRAY, AND READING ONLY THE
            // FIRST STRING IS WORSE THAN READING NEITHER. When the entry grew a
            // second, negative pattern to keep the test suite out of the
            // production bundle, a one-string reader stopped matching the call
            // at all — and every screen it should have reached read as an
            // orphan. Both forms, and a leading `!` means not.
            preg_match_all(
                "/import\.meta\.glob<?[^>]*>?\(\s*(\[[^\]]*\]|'[^']+')/",
                $source,
                $calls
            );

            foreach ($calls[1] as $argument) {
                preg_match_all("/'([^']+)'/", $argument, $patterns);

                $wanted = [];
                $refused = [];

                foreach ($patterns[1] as $pattern) {
                    if (str_starts_with($pattern, '!')) {
                        $refused[] = substr($pattern, 1);
                    } else {
                        $wanted[] = $pattern;
                    }
                }

                foreach ($wanted as $pattern) {
                    foreach ($this->glob(dirname($real), $pattern) as $target) {
                        if (!$this->refusedBy($refused, dirname($real), $target)) {
                            $queue[] = $target;
                        }
                    }
                }
            }
        }

        $orphans = [];

        $modules = array_merge(
            $this->filesUnder($jsRoot, '.js'),
            $this->filesUnder($jsRoot, '.ts'),
            $this->filesUnder($jsRoot, '.tsx')
        );

        foreach ($modules as $module) {
            $real = realpath($module);

            // ⚠️ resources/js/lang/ IS NOT WALKED, and not because it is
            // awkward. It holds one entry per locale -- GENERATED by
            // `php artisan lang:js`, gitignored, absent in a clone that has
            // never built -- plus store.js, which those entries import. Seeding
            // the walk from them would make this test pass or fail on whether a
            // build had run, and skipping them while still scanning for modules
            // would report store.js as unreachable every time. Both halves are
            // covered elsewhere: the entry check above asserts the locale
            // modules are named and buildable, and BrowserTranslationsTest
            // runs the generator and asserts what the store receives.
            if (str_starts_with((string) $real, $jsRoot . '/lang/')) {
                continue;
            }

            // ⚠️ A TEST IS NOT A MODULE THE APPLICATION LOADS, and it never
            // should be. `resources/js/**/__tests__/` runs under vitest
            // (`npm run test:web`); an entry reaching one would put the test
            // suite in the browser bundle.
            if (str_contains((string) $real, '/__tests__/')) {
                continue;
            }

            // ⚠️ AN AMBIENT `.d.ts` IS NOT AN IMPORT EDGE, BY DESIGN — the same
            // reason `resources/js/lang/`'s generated modules are skipped
            // above, restated for a file `.ts`'s own suffix match here still
            // picks up. TypeScript enters a `declare global` (or a `declare
            // module`) file through `tsconfig.json`'s `include`, never
            // through an `import`, so no source line this walk could parse
            // will ever point at one — `resources/js/web/rich/globals.d.ts`
            // (phase 2 of `dev-docs/2026-09-23-rich-editor-on-every-client.md`)
            // is the first one under `resources/js/web`, and every `.d.ts`
            // under `resources/js/lang/` was already unreachable for the
            // identical reason before that path prefix carried it out of this
            // loop first.
            if (str_ends_with((string) $real, '.d.ts')) {
                continue;
            }

            if ($real !== false && !isset($seen[$real])) {
                $orphans[] = str_replace($root . '/', '', $module);
            }
        }

        sort($orphans);

        return $orphans;
    }

    public function test_every_module_is_reached_by_some_entry(): void
    {
        $orphans = array_values(array_diff($this->orphans(), self::AWAITING_A_CALLER));

        $this->assertSame(
            [],
            $orphans,
            "Modules no entry reaches -- present, and never executed on any page:\n" . implode("\n", $orphans)
        );
    }

    /**
     * ⚠️ THE OTHER DIRECTION OF THE SAME LIST, AND IT IS WHAT MAKES THE LIST
     * SAFE. A name that IS now reached has done its job, and leaving it here
     * would quietly exempt a real orphan the day somebody deletes the screen
     * that imports it. Delete the line this failure names.
     */
    public function test_the_guest_vocabulary_is_still_waiting(): void
    {
        $arrived = array_values(array_diff(self::AWAITING_A_CALLER, $this->orphans()));

        $this->assertSame(
            [],
            $arrived,
            "A screen now imports these, so they are no longer waiting for a caller.\n"
                . "Delete each of these lines from EveryViteEntryExistsTest::AWAITING_A_CALLER:\n"
                . implode("\n", $arrived)
        );
    }
}
