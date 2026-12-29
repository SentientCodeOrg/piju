<?php

namespace Tests\Unit;

use Illuminate\Support\Facades\Storage;
use Tests\UnitTestCase;

/**
 * Where a run writes its files.
 *
 * ⚠️ `tests/bootstrap.php` ISOLATES ONE THING — `storage_path()` — AND
 * EVERYTHING THAT KEEPS A FILE HAS TO BE DOWNSTREAM OF IT. A disk rooted
 * somewhere else, a compiled-view path pointed at a fixed directory, a tree the
 * bootstrap forgets to create: each of those hands two concurrent runs one more
 * path to delete out from under each other, and the symptom is a file-backed
 * test failing in the run that did NOT touch the file — an upload that is not
 * there a line after it was stored, a 404 from an avatar. Nothing about that
 * failure points back here, which is why these five assertions exist.
 *
 * @package Tests\Unit
 */
class StorageIsolationTest extends UnitTestCase
{
    /**
     * ⚠️ BOTH BRANCHES ASSERT, and the second is the one that keeps a single
     * `php artisan test` behaving exactly as it always did: no token, no tree
     * of its own, the checkout's own `storage/`.
     *
     * @return void
     */
    public function test_a_named_or_numbered_run_writes_into_a_tree_of_its_own(): void
    {
        $token = getenv('TEST_TOKEN') ?: getenv('PIJU_TEST_SUFFIX');

        if ($token === false || $token === '') {
            $this->assertSame(base_path('storage'), storage_path());

            return;
        }

        $this->assertStringStartsWith(base_path('storage/test-runs').DIRECTORY_SEPARATOR, storage_path());
    }

    /**
     * ⚠️ A DISK ROOTED OUTSIDE `storage_path()` IS OUTSIDE THE ISOLATION, and
     * it would read as an ordinary line of config — `base_path('uploads')`,
     * an absolute path from an env var. Both `local` and `public` hold real
     * files this suite writes.
     *
     * @return void
     */
    public function test_every_local_disk_roots_inside_that_tree(): void
    {
        $roots = [];

        foreach ((array) config('filesystems.disks') as $name => $disk) {
            if (($disk['driver'] ?? null) === 'local') {
                $roots[$name] = (string) ($disk['root'] ?? '');
            }
        }

        // The premise, asserted: an empty list proves nothing.
        $this->assertNotSame([], $roots);

        foreach ($roots as $name => $root) {
            $this->assertStringStartsWith(
                storage_path().DIRECTORY_SEPARATOR,
                $root,
                'The `'.$name.'` disk keeps its files outside this run\'s storage tree.'
            );
        }
    }

    /**
     * ⚠️ THE FAKE IS THE HALF NO CONFIG OF OURS REACHES. `Storage::fake()`
     * builds its root from `storage_path('framework/testing/disks/..')` inside
     * the framework and CLEANS it before handing it over — which is precisely
     * what makes a shared tree destructive rather than merely crowded, and why
     * pointing `filesystems.disks.*` somewhere per-run would not have been
     * enough. If a framework upgrade ever moves that root, this fails.
     *
     * @return void
     */
    public function test_a_faked_disk_lands_in_that_tree_too(): void
    {
        $this->assertStringStartsWith(
            storage_path().DIRECTORY_SEPARATOR,
            Storage::fake('local')->path('probe.pdf')
        );
    }

    /**
     * ⚠️ THE FRAMEWORK'S DEFAULT FOR THIS KEY IS
     * `realpath(storage_path('framework/views'))`, AND `realpath()` OF A
     * MISSING DIRECTORY IS `false`. A tree the bootstrap did not finish
     * building therefore does not fail — it hands the Blade compiler no path
     * at all, and `assertIsString` is what notices.
     *
     * ⚠️ AND THE VALUE IS NOT THE DIRECTORY THE BOOTSTRAP MADE. Under
     * `--parallel` the framework appends `/test_{token}` to it per worker
     * (`Illuminate\Testing\Concerns\TestViews`) and DELETES that leaf when
     * the process ends — so the directory this asserts the existence of is the
     * parent, which is ours, and the leaf is the framework's business.
     *
     * @return void
     */
    public function test_the_compiled_views_have_a_directory_and_it_is_in_the_tree(): void
    {
        $compiled = config('view.compiled');

        $this->assertIsString($compiled);
        $this->assertDirectoryExists(storage_path('framework/views'));
        $this->assertStringStartsWith((string) realpath(storage_path()), $compiled);
    }

    /**
     * ⚠️ AND THE LOG FILE, which SystemLogTest writes beside under a fixed
     * name and the log page reads back out of `storage_path('logs/..')`.
     *
     * @return void
     */
    public function test_every_log_channel_writes_inside_the_tree(): void
    {
        $paths = [];

        foreach ((array) config('logging.channels') as $name => $channel) {
            if (isset($channel['path'])) {
                $paths[$name] = (string) $channel['path'];
            }
        }

        $this->assertNotSame([], $paths);

        foreach ($paths as $name => $path) {
            $this->assertStringStartsWith(
                storage_path().DIRECTORY_SEPARATOR,
                $path,
                'The `'.$name.'` log channel writes outside this run\'s storage tree.'
            );
        }
    }
}
