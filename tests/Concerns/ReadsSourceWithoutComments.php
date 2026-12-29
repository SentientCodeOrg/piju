<?php

namespace Tests\Concerns;

use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;

/**
 * A file's source with every comment taken out of it — shared by every guard
 * that scans PHP/Blade source for a textual pattern and must not mistake a
 * docblock's PROSE about that pattern for the pattern itself.
 *
 * ⚠️ MOVED HERE FROM `ServerTranslationsExistTest` (P3 of
 * dev-docs/2026-09-25-week-start-and-time-format.md §8), which owned it
 * alone until the week-start/clock guard needed the identical rule: a
 * `.blade.php` file is not valid PHP, so its `{{-- --}}` comments go by
 * string replacement and the rest of it is left alone; a plain `.php` file is
 * tokenised, which is the only way to tell a comment from a string that looks
 * like one. See that test's own docblock for why a regex is worse than
 * useless on this tree (it eats the middle of a real glob string).
 */
trait ReadsSourceWithoutComments
{
    private function withoutComments(string $path): string
    {
        $source = (string) file_get_contents($path);

        if (str_ends_with($path, '.blade.php')) {
            // ⚠️ THE NEWLINES ARE KEPT, like the tokenised branch below. Cut
            // whole, a 26-line docblock moves every call site under it 26 lines
            // up, and this guard's whole output is a file:line somebody has to
            // open — it named `user-menu.blade.php:15` for a call on :41 until
            // this line was written.
            return (string) preg_replace_callback(
                '/\{\{--.*?--\}\}/s',
                static fn (array $m): string => str_repeat("\n", substr_count($m[0], "\n")),
                $source
            );
        }

        $out = '';

        foreach (token_get_all($source) as $token) {
            if (is_array($token)) {
                if ($token[0] === T_COMMENT || $token[0] === T_DOC_COMMENT) {
                    // Keep the newlines so a reported line number is the real one.
                    $out .= str_repeat("\n", substr_count($token[1], "\n"));

                    continue;
                }

                $out .= $token[1];

                continue;
            }

            $out .= $token;
        }

        return $out;
    }

    /**
     * Every `.php` file under a directory, sorted — the walk both guards
     * that use this trait need before they can strip and scan each one.
     *
     * @return array<int, string>
     */
    private function phpFilesUnder(string $directory): array
    {
        $found = [];

        /** @var \SplFileInfo $file */
        foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($directory)) as $file) {
            if ($file->isFile() && str_ends_with($file->getFilename(), '.php')) {
                $found[] = $file->getPathname();
            }
        }

        sort($found);

        return $found;
    }
}
