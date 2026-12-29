<?php

/**
 * Stale Write Detector
 *
 * Answers one question about a set of staged blobs: does any of them write an
 * OLD version of a file back over a newer one?
 *
 * ⚠️ THIS EXISTS BECAUSE IT IS THE ONE SHARED-CHECKOUT FAILURE THAT IS
 * INVISIBLE. Several sessions work in this tree at once, so AGENTS.md already
 * forbids `git add -A` and prescribes staging by name — both of which protect
 * against committing somebody else's work. Neither protects against the
 * opposite: reading a file from a checkout that predates their commit,
 * transforming it, and writing it back. That write does not merge with their
 * commit, it REPLACES it. Nothing conflicts, nothing warns, and the reverted
 * work is not in the diff you review — it is in the diff you did not look at.
 *
 * Measured on the organisation → workspace rename, 2026-09-03, which did it
 * four times in one afternoon: a stylesheet staged as a deletion while a layout
 * still `@vite`d it (every page 500), the whole dark-mode layer put back, and
 * the Appearance tab's save shipped broken with its own suite red.
 *
 * ⚠️ IT REPORTS, IT DOES NOT MERGE. There is nothing here that can decide what
 * the file should have said; only the person holding the edit knows that. The
 * finding names the commit being undone so they can read it and redo the edit
 * on top.
 *
 * TWO CHECKS, BOTH EXACT — no heuristic about who edited what:
 *
 *   A. STALE COPY. The staged blob IS a historical version of that path, byte
 *      for byte, while HEAD holds a different one. This is a file restored from
 *      an old checkout, or one an index kept while HEAD moved on underneath it.
 *      51 files were in exactly this state on 2026-09-05 after a reconcile
 *      moved local `main` forward; committing any one of them would have
 *      reverted production with nothing in the diff to say so.
 *
 *   B. REVERTED COMMIT. The staged blob is not an old copy — it has been
 *      edited — but every distinctive line some recent commit ADDED to this
 *      path, and that HEAD still has, is missing from it. That is the sweep
 *      case: old content plus the sweep's own transformation, which check A
 *      cannot see because the blob matches nothing in history.
 *
 * ⚠️ CHECK B IS DELIBERATELY HARD TO TRIGGER, because the alternative is a
 * guard people learn to pass with `--no-verify`. A commit must undo EVERY
 * surviving distinctive line of another commit before it is named, a
 * "distinctive" line is one long enough to mean something, and a commit that
 * added fewer than MIN_EVIDENCE of them is not judged at all. Deliberately
 * deleting a feature still trips it — that is correct, and `--no-verify` is the
 * honest answer there.
 *
 * ⚠️ AND IT NEVER BLOCKS ON ITS OWN CONFUSION. Every git call that fails is
 * treated as "nothing to say about this path". A guard that refuses every
 * commit when it breaks is worse than no guard: the commit you cannot make is
 * the one that fixes it.
 *
 * @package App\Support\Git
 */

namespace App\Support\Git;

final class StaleWrite
{
    /** How far back a path's history is searched for an exact old copy (check A). */
    public const HISTORY_DEPTH = 20;

    /** How many recent commits touching a path are tested for being undone (check B). */
    public const REVERT_DEPTH = 5;

    /** A line shorter than this, once trimmed, says too little to be evidence of anything. */
    public const MIN_LINE = 8;

    /** A commit that added fewer distinctive lines than this is not judged. */
    public const MIN_EVIDENCE = 3;

    /** @var array<string,string|null> blob sha => contents, or null when unreadable */
    private array $blobs = [];

    public function __construct(private readonly string $root)
    {
    }

    /**
     * @param  array<string,string>  $staged  path => the blob sha staged for it
     * @return list<array{path:string,kind:string,commit:string,subject:string,detail:string}>
     */
    public function findings(array $staged, string $ref = 'HEAD'): array
    {
        $found = [];

        foreach ($staged as $path => $blob) {
            $head = $this->blobAt($ref, $path);

            // No version at HEAD is a new file, and an identical one is not a change.
            if ($head === null || $head === $blob) {
                continue;
            }

            if ($hit = $this->staleCopy($path, $blob, $ref)) {
                $found[] = $hit;
                continue;
            }

            if ($hit = $this->revertedCommit($path, $blob, $head, $ref)) {
                $found[] = $hit;
            }
        }

        return $found;
    }

    /**
     * Check A — the staged blob is, byte for byte, a version this path used to have.
     *
     * @return array{path:string,kind:string,commit:string,subject:string,detail:string}|null
     */
    private function staleCopy(string $path, string $blob, string $ref): ?array
    {
        $history = $this->touching($path, self::HISTORY_DEPTH, $ref);

        foreach ($history as $age => $commit) {
            if ($this->blobAt($commit, $path) !== $blob) {
                continue;
            }

            // ⚠️ THE COMMIT NAMED IS THE ONE BEING UNDONE, NOT THE ONE THE COPY
            // CAME FROM. Where the content is FROM is provenance and reads as an
            // accusation about a commit that did nothing wrong; what it would
            // COST is the newest change to this path, and that is what somebody
            // has to go and read before deciding.
            $undone = $history[0];

            return [
                'path' => $path,
                'kind' => 'stale copy',
                'commit' => $undone,
                'subject' => $this->subject($undone),
                'detail' => 'staged content is this path exactly as it was at ' . substr($commit, 0, 7)
                    . ', ' . $age . ' commit(s) back, so committing it puts every change since back',
            ];
        }

        return null;
    }

    /**
     * Check B — every distinctive line a recent commit added, and HEAD still has, is gone.
     *
     * @return array{path:string,kind:string,commit:string,subject:string,detail:string}|null
     */
    private function revertedCommit(string $path, string $blob, string $head, string $ref): ?array
    {
        $staged = $this->contents($blob);
        $current = $this->contents($head);

        if ($staged === null || $current === null) {
            return null;
        }

        // A change that removes nothing cannot be undoing anything.
        if (!$this->removesLines($current, $staged)) {
            return null;
        }

        foreach ($this->touching($path, self::REVERT_DEPTH, $ref) as $commit) {
            $added = $this->addedLines($commit, $path);

            if (count($added) < self::MIN_EVIDENCE) {
                continue;
            }

            // Only lines the commit added that HEAD still carries are evidence:
            // one a later commit already removed says nothing about this staging.
            $surviving = array_values(array_filter(
                $added,
                fn (string $line): bool => str_contains($current, $line)
            ));

            if (count($surviving) < self::MIN_EVIDENCE) {
                continue;
            }

            $kept = array_filter($surviving, fn (string $line): bool => str_contains($staged, $line));

            if ($kept !== []) {
                continue;
            }

            return [
                'path' => $path,
                'kind' => 'reverts a commit',
                'commit' => $commit,
                'subject' => $this->subject($commit),
                'detail' => 'none of the ' . count($surviving) . ' distinctive lines ' . substr($commit, 0, 7)
                    . ' added to this path survive in the staged version',
            ];
        }

        return null;
    }

    /**
     * The distinctive lines a commit added to one path, trimmed and de-duplicated.
     *
     * @return list<string>
     */
    private function addedLines(string $commit, string $path): array
    {
        $diff = $this->git(['diff', '--unified=0', '--no-color', $commit . '^', $commit, '--', $path]);

        if ($diff === null) {
            return [];
        }

        $lines = [];

        foreach (explode("\n", $diff) as $line) {
            if (!str_starts_with($line, '+') || str_starts_with($line, '+++')) {
                continue;
            }

            $text = trim(substr($line, 1));

            // Short lines, and lines that are only punctuation, appear in every
            // file in the repository and would name innocent commits.
            if (strlen($text) < self::MIN_LINE || preg_match('/^[\p{P}\s]+$/u', $text)) {
                continue;
            }

            $lines[$text] = true;
        }

        return array_keys($lines);
    }

    /** Does the staged version drop any line the current one has? */
    private function removesLines(string $current, string $staged): bool
    {
        $have = array_flip(array_map('trim', explode("\n", $staged)));

        foreach (explode("\n", $current) as $line) {
            $line = trim($line);

            if ($line !== '' && !isset($have[$line])) {
                return true;
            }
        }

        return false;
    }

    /**
     * The commits that touched a path, newest first.
     *
     * @return list<string>
     */
    private function touching(string $path, int $depth, string $ref): array
    {
        $out = $this->git(['rev-list', '--max-count=' . $depth, $ref, '--', $path]);

        if ($out === null || trim($out) === '') {
            return [];
        }

        return array_values(array_filter(explode("\n", trim($out))));
    }

    private function subject(string $commit): string
    {
        return trim((string) $this->git(['log', '-1', '--format=%s', $commit]));
    }

    private function blobAt(string $commit, string $path): ?string
    {
        $sha = $this->git(['rev-parse', '--verify', '--quiet', $commit . ':' . $path]);

        return ($sha === null || trim($sha) === '') ? null : trim($sha);
    }

    private function contents(string $blob): ?string
    {
        return $this->blobs[$blob] ??= $this->git(['cat-file', 'blob', $blob]);
    }

    /**
     * ⚠️ A FAILED CALL IS `null`, NEVER AN EXCEPTION. Everything above treats
     * that as "nothing to say", which is what keeps a confused guard from
     * standing between somebody and the commit that would fix it.
     */
    private function git(array $args): ?string
    {
        $command = 'git -C ' . escapeshellarg($this->root);

        foreach ($args as $arg) {
            $command .= ' ' . escapeshellarg($arg);
        }

        $handle = proc_open($command . ' 2>/dev/null', [1 => ['pipe', 'w']], $pipes);

        if (!is_resource($handle)) {
            return null;
        }

        $out = stream_get_contents($pipes[1]);
        fclose($pipes[1]);

        return proc_close($handle) === 0 ? $out : null;
    }
}
