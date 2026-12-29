<?php

namespace Tests\Unit;

use App\Support\TestRunStorage;
use PHPUnit\Framework\TestCase;

/**
 * The deleting half of `piju:test-db prune`.
 *
 * ⚠️ EVERY TEST HERE RUNS AGAINST A TEMPORARY DIRECTORY, WHICH IS THE WHOLE
 * REASON {@see TestRunStorage} takes its root as an argument. What is under
 * test is a recursive delete driven by a name that came out of a database, and
 * the first place that runs should not be somebody's checkout.
 *
 * @package Tests\Unit
 */
class TestRunStorageTest extends TestCase
{
    private string $root = '';

    protected function setUp(): void
    {
        parent::setUp();

        $this->root = sys_get_temp_dir().'/piju-trees-'.bin2hex(random_bytes(6));
        mkdir($this->root, 0777, true);
    }

    protected function tearDown(): void
    {
        $this->rmrf($this->root);

        parent::tearDown();
    }

    private function rmrf(string $path): void
    {
        if (!is_dir($path) || is_link($path)) {
            @unlink($path);

            return;
        }

        foreach ((array) scandir($path) as $entry) {
            if ($entry === '.' || $entry === '..') {
                continue;
            }

            $this->rmrf($path.'/'.$entry);
        }

        @rmdir($path);
    }

    private function tree(string $name, string $contents = 'bytes'): string
    {
        $path = $this->root.'/'.$name;
        mkdir($path.'/framework/views', 0777, true);
        mkdir($path.'/logs', 0777, true);
        file_put_contents($path.'/logs/laravel.log', $contents);

        return $path;
    }

    /**
     * ⚠️ `piju_testing_notes` IS THE ONE THAT MATTERS. `piju_test*` as a
     * prefix match takes it; the pattern is anchored and demands an underscore
     * before the token, which is the same boringness the command applies to
     * database names and for a worse consequence — these are files.
     *
     * @return void
     */
    public function test_it_names_this_suites_trees_and_nothing_else(): void
    {
        $this->tree('piju_test');
        $this->tree('piju_test_7');
        $this->tree('piju_test_second_7');
        $this->tree('piju_testing_notes');
        $this->tree('somebody_elses_thing');
        file_put_contents($this->root.'/piju_test_9', 'a file, not a tree');

        $this->assertSame(
            ['piju_test', 'piju_test_7', 'piju_test_second_7'],
            array_keys((new TestRunStorage($this->root))->trees('piju_test'))
        );
    }

    public function test_it_removes_a_tree_and_everything_under_it(): void
    {
        $path = $this->tree('piju_test_3');
        $storage = new TestRunStorage($this->root);

        $this->assertTrue($storage->remove('piju_test', 'piju_test_3'));
        $this->assertDirectoryDoesNotExist($path);
    }

    /**
     * ⚠️ THE NAME COMES FROM A DATABASE LISTING, so the refusals are what
     * stands between a typo'd `--base` and somebody's work.
     *
     * @return void
     */
    public function test_it_refuses_a_name_that_is_not_one_of_this_bases_runs(): void
    {
        $keep = $this->tree('piju_testing_notes');
        $storage = new TestRunStorage($this->root);

        $this->assertFalse($storage->remove('piju_test', 'piju_testing_notes'));
        $this->assertFalse($storage->remove('piju_test', '..'));
        $this->assertFalse($storage->remove('piju_test', 'piju_test_1/../../etc'));
        $this->assertFalse($storage->remove('piju_test', $this->root.'/piju_testing_notes'));
        $this->assertDirectoryExists($keep);
    }

    /**
     * ⚠️ A SYMLINK IS HOW A DELETE INSIDE THE ROOT REACHES OUTSIDE IT, so it
     * is neither listed nor followed — and the thing it pointed at is still
     * there afterwards.
     *
     * @return void
     */
    public function test_it_neither_lists_nor_follows_a_link(): void
    {
        $elsewhere = $this->tree('somebody_elses_thing');
        symlink($elsewhere, $this->root.'/piju_test_4');

        $storage = new TestRunStorage($this->root);

        $this->assertSame([], array_keys($storage->trees('piju_test')));
        $this->assertFalse($storage->remove('piju_test', 'piju_test_4'));
        $this->assertFileExists($elsewhere.'/logs/laravel.log');
    }

    public function test_it_measures_what_a_tree_holds(): void
    {
        $this->tree('piju_test_5', str_repeat('x', 100));

        $storage = new TestRunStorage($this->root);

        $this->assertSame(100, $storage->bytes('piju_test_5'));
        $this->assertSame(0, $storage->bytes('piju_test_6'));
    }

    /**
     * ⚠️ THE AGE IS WHAT SEPARATES LITTER FROM A RUN THAT HAS ONLY JUST
     * STARTED, because the bootstrap makes the tree BEFORE the database and
     * may spend 14.7 seconds building the schema template in between. A fresh
     * tree therefore has to date from now, not from whenever anything inside
     * it was last written.
     *
     * A name with no tree answers 0 — "there is nothing to date" rather than
     * "very old". The command never asks about one: what it dates is the list
     * `trees()` just gave it.
     *
     * @return void
     */
    public function test_it_dates_a_tree_and_says_nothing_about_one_that_is_not_there(): void
    {
        $this->tree('piju_test_8');

        $storage = new TestRunStorage($this->root);

        $this->assertEqualsWithDelta(time(), $storage->modifiedAt('piju_test_8'), 5);
        $this->assertSame(0, $storage->modifiedAt('piju_test_9'));
    }
}
