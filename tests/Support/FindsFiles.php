<?php

namespace Tests\Support;

use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;
use SplFileInfo;

/**
 * Walk a directory for files with one suffix, sorted.
 *
 * ⚠️ ONE COPY, BECAUSE TWO OF THEM DRIFT. `EveryViteEntryExistsTest` and
 * `ThemeTokensTest` each carried this verbatim — the same iterator, the same
 * sort, the same `str_ends_with` — so a fix to either (a directory to skip, a
 * symlink to refuse, an unreadable path to survive) would have landed in one
 * and left the other with the bug.
 *
 * ⚠️ AND THE SORT IS PART OF IT. `RecursiveDirectoryIterator` returns whatever
 * order the filesystem feels like, so a test that reported "the first problem
 * it found" would report a different one on another machine.
 *
 * @package Tests\Support
 */
trait FindsFiles
{
    /**
     * @param string $dir
     * @param string $suffix
     * @return array<int, string>
     */
    protected function filesUnder(string $dir, string $suffix): array
    {
        $found = [];

        if (!is_dir($dir)) {
            return $found;
        }

        /** @var SplFileInfo $file */
        foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir)) as $file) {
            if ($file->isFile() && str_ends_with($file->getFilename(), $suffix)) {
                $found[] = $file->getPathname();
            }
        }

        sort($found);

        return $found;
    }
}
