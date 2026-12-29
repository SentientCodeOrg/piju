<?php

/**
 * The per-run storage trees `tests/bootstrap.php` leaves in the checkout.
 *
 * ⚠️ THIS EXISTS SO THE DELETING HALF CAN BE TESTED AGAINST A DIRECTORY THAT
 * IS NOT THE REAL ONE. `piju:test-db prune` removes a tree per database it
 * drops, and a recursive delete driven by a name out of a database is exactly
 * the code that should not first run for real on somebody's checkout. The root
 * is a constructor argument for that reason and for no other: the command
 * passes `storage/test-runs`, the test passes a temporary directory.
 *
 * ⚠️ AND IT ONLY EVER TOUCHES A NAME IT RECOGNISES — `piju_test` or
 * `piju_test_<token>`, matched in full, no separators, never a path. The same
 * rule the command applies to database names, applied to directories, because
 * the consequence here is somebody's files rather than a database whose whole
 * contents the next run rebuilds.
 *
 * @package App\Support
 */

namespace App\Support;

use FilesystemIterator;
use Illuminate\Filesystem\Filesystem;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;

class TestRunStorage
{
    /**
     * @param string $root The directory holding one tree per run.
     */
    public function __construct(private readonly string $root)
    {
    }

    /**
     * The trees of this checkout, where `tests/bootstrap.php` writes them.
     *
     * @return self
     */
    public static function inCheckout(): self
    {
        return new self(base_path('storage/test-runs'));
    }

    /**
     * Every tree this suite could have made, and nothing else.
     *
     * @param string $base The database name the suite builds its own from.
     * @return array<string, string> Tree name to absolute path, sorted by name.
     */
    public function trees(string $base): array
    {
        if (!is_dir($this->root)) {
            return [];
        }

        $found = [];

        foreach ((array) scandir($this->root) as $entry) {
            $name = (string) $entry;

            if (!$this->names($base, $name)) {
                continue;
            }

            $path = $this->root.DIRECTORY_SEPARATOR.$name;

            // ⚠️ A DIRECTORY, AND NOT A LINK TO ONE. A symlink here would make
            // the delete below reach outside the root it just checked.
            if (is_dir($path) && !is_link($path)) {
                $found[$name] = $path;
            }
        }

        ksort($found);

        return $found;
    }

    /**
     * What one tree occupies, in bytes.
     *
     * @param string $name
     * @return int
     */
    public function bytes(string $name): int
    {
        $path = $this->root.DIRECTORY_SEPARATOR.$name;

        if (!is_dir($path)) {
            return 0;
        }

        $total = 0;

        $files = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($path, FilesystemIterator::SKIP_DOTS)
        );

        foreach ($files as $file) {
            if ($file->isFile() && !$file->isLink()) {
                $total += (int) $file->getSize();
            }
        }

        return $total;
    }

    /**
     * When one tree's own directory was last written to.
     *
     * ⚠️ THE ROOT'S MTIME, NOT THE NEWEST FILE UNDER IT, and that is the
     * question worth asking: the root changes when `tests/bootstrap.php`
     * creates the skeleton and not again, so it dates the RUN rather than its
     * last upload. A suite takes two minutes; the age the command refuses to
     * sweep under is half an hour.
     *
     * @param string $name
     * @return int A unix timestamp, or 0 when there is no such tree.
     */
    public function modifiedAt(string $name): int
    {
        $path = $this->root.DIRECTORY_SEPARATOR.$name;

        return is_dir($path) ? (int) filemtime($path) : 0;
    }

    /**
     * Delete one tree, or say why not.
     *
     * @param string $base
     * @param string $name
     * @return bool Whether the tree is gone.
     */
    public function remove(string $base, string $name): bool
    {
        if (!$this->names($base, $name)) {
            return false;
        }

        $path = $this->root.DIRECTORY_SEPARATOR.$name;

        if (!is_dir($path) || is_link($path)) {
            return false;
        }

        // ⚠️ THE CONTAINMENT CHECK IS RESOLVED, NOT SPELLED. The name cannot
        // carry a separator and cannot be `..` — the pattern above sees to that
        // — but a root reached through a symlink would still put the delete
        // somewhere else, so what is compared is what the filesystem says the
        // two paths ARE.
        $inside = realpath($path);
        $root = realpath($this->root);

        if ($inside === false || $root === false || !str_starts_with($inside, $root.DIRECTORY_SEPARATOR)) {
            return false;
        }

        return (new Filesystem())->deleteDirectory($inside);
    }

    /**
     * Whether a directory name is one of this base's runs.
     *
     * @param string $base
     * @param string $name
     * @return bool
     */
    private function names(string $base, string $name): bool
    {
        if (preg_match('/^[a-z][a-z0-9_]*$/', $base) !== 1) {
            return false;
        }

        return preg_match('/^'.preg_quote($base, '/').'(_[A-Za-z0-9_]+)?$/', $name) === 1;
    }
}
