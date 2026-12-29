<?php

/**
 * Tree Doctor Command
 *
 * Reports what is wrong with a shared working tree, and installs the hook that
 * catches the worst of it.
 *
 * ⚠️ THIS EXISTS BECAUSE `git status` SHOWING THIRTY MODIFIED FILES IS THE
 * NORMAL STATE HERE, so the one listing that matters is invisible inside it.
 * Several sessions work in this checkout at once; three things go wrong and
 * only one of them is silent:
 *
 *   - a broad `git add` sweeps somebody else's work into your commit. AGENTS.md
 *     forbids it and `git show` afterwards shows exactly what happened.
 *   - a bare `git commit` ships whatever the shared index already held. Same:
 *     loud, and visible in the commit.
 *   - a file read from a checkout that predates somebody's commit, edited, and
 *     written back REPLACES that commit. Nothing conflicts and nothing warns.
 *
 * The third is what this reports, in the two shapes it takes:
 *
 *   STALE — a file whose staged and working copies are both, byte for byte, an
 *   older version. Nobody is editing it; it went stale when HEAD moved. It is
 *   safe to restore, and until somebody does, committing it reverts the work.
 *
 *   COLLIDING — a file genuinely edited here that HEAD has ALSO changed since
 *   the edit began. Not safe to touch: only the person holding the edit can
 *   redo it on top. This command names them and stops.
 *
 * ⚠️ IT RESTORES ONLY WITH `--restore`, AND ONLY THE STALE ONES. A working tree
 * in a shared checkout is somebody's unfinished work, and the difference
 * between "nobody has touched this" and "somebody is mid-sentence" is the whole
 * question. Stale means index, working copy and an old commit all agree — which
 * is exactly the case where there is no edit to lose.
 *
 * Usage:
 *   php artisan piju:tree-doctor              report
 *   php artisan piju:tree-doctor --restore    put the purely stale files back to HEAD
 *   php artisan piju:tree-doctor --install    point core.hooksPath at .githooks
 *   php artisan piju:tree-doctor --since=<ref>  compare against a ref other than HEAD@{1}
 *
 * @package App\Console\Commands
 */

namespace App\Console\Commands;

use App\Support\Git\StaleWrite;
use Illuminate\Console\Command;

class TreeDoctor extends Command
{
    /** @var string */
    protected $signature = 'piju:tree-doctor
        {--restore : Put files nobody is editing back to HEAD}
        {--install : Point core.hooksPath at .githooks}
        {--since= : The ref the working tree was based on (default: the previous HEAD)}';

    /** @var string */
    protected $description = 'Report files in this shared checkout that would revert somebody else\'s commit';

    public function handle(): int
    {
        $root = base_path();

        if ($this->option('install')) {
            return $this->install($root);
        }

        $base = $this->base($root);

        if ($base === null) {
            $this->components->error('Could not work out what this tree was based on — pass --since=<ref>.');

            return self::FAILURE;
        }

        $this->components->info('Comparing the working tree against ' . substr($base, 0, 7)
            . ' (' . $this->git($root, ['log', '-1', '--format=%s', $base]) . ')');

        $stale = $this->stale($root, $base);
        $colliding = $this->colliding($root, $base);

        $this->report($stale, $colliding);

        if ($stale !== [] && $this->option('restore')) {
            $this->restore($root, $stale);
        } elseif ($stale !== []) {
            $this->newLine();
            $this->components->warn('Run again with --restore to put the stale files back.');
        }

        $staged = $this->stagedGuardFindings($root);

        if ($staged !== []) {
            $this->newLine();
            $this->components->error('What is staged right now would revert ' . count($staged) . ' commit(s):');

            foreach ($staged as $finding) {
                $this->line('  <fg=red>' . $finding['path'] . '</> — ' . $finding['kind']
                    . ' of ' . substr($finding['commit'], 0, 7) . ' ' . $finding['subject']);
            }
        }

        return ($stale === [] && $colliding === [] && $staged === []) ? self::SUCCESS : self::FAILURE;
    }

    /**
     * Files whose index entry AND working copy are both an exact old version.
     *
     * All three agreeing is what says nobody is editing it: a session with work
     * in the file would have a working copy that matches neither.
     *
     * @return list<string>
     */
    private function stale(string $root, string $base): array
    {
        $stale = [];

        foreach ($this->dirty($root) as $path) {
            $old = $this->git($root, ['rev-parse', '--verify', '--quiet', $base . ':' . $path]);
            $head = $this->git($root, ['rev-parse', '--verify', '--quiet', 'HEAD:' . $path]);

            if ($old === '' || $head === '' || $old === $head) {
                continue;
            }

            $index = $this->indexBlob($root, $path);
            $working = is_file($root . '/' . $path)
                ? $this->git($root, ['hash-object', '--', $path])
                : '';

            if ($index === $old && $working === $old) {
                $stale[] = $path;
            }
        }

        return $stale;
    }

    /**
     * Files edited here that HEAD has also changed since the base.
     *
     * @return list<string>
     */
    private function colliding(string $root, string $base): array
    {
        $moved = array_flip($this->lines($this->git($root, ['diff', '--name-only', $base, 'HEAD'])));
        $stale = array_flip($this->stale($root, $base));

        return array_values(array_filter(
            $this->dirty($root),
            fn (string $path): bool => isset($moved[$path]) && !isset($stale[$path])
        ));
    }

    /** Everything the working tree or the index has changed against HEAD. @return list<string> */
    private function dirty(string $root): array
    {
        $paths = array_merge(
            $this->lines($this->git($root, ['diff', '--name-only', 'HEAD'])),
            $this->lines($this->git($root, ['diff', '--cached', '--name-only'])),
        );

        $paths = array_values(array_unique($paths));
        sort($paths);

        return $paths;
    }

    /** @return list<array{path:string,kind:string,commit:string,subject:string,detail:string}> */
    private function stagedGuardFindings(string $root): array
    {
        $staged = [];

        foreach ($this->lines($this->git($root, ['diff', '--cached', '--name-only', '--diff-filter=M'])) as $path) {
            $blob = $this->indexBlob($root, $path);

            if ($blob !== '') {
                $staged[$path] = $blob;
            }
        }

        return $staged === [] ? [] : (new StaleWrite($root))->findings($staged);
    }

    /**
     * @param  list<string>  $stale
     * @param  list<string>  $colliding
     */
    private function report(array $stale, array $colliding): void
    {
        $this->newLine();

        if ($stale === [] && $colliding === []) {
            $this->components->info('Nothing in this tree is based on an older HEAD.');

            return;
        }

        if ($stale !== []) {
            $this->components->warn(count($stale) . ' file(s) nobody is editing are an older version — '
                . 'committing one reverts the work that replaced it:');

            foreach ($stale as $path) {
                $this->line('  <fg=yellow>' . $path . '</>');
            }

            $this->newLine();
        }

        if ($colliding !== []) {
            $this->components->warn(count($colliding) . ' file(s) are edited here AND changed at HEAD — '
                . 'only whoever holds the edit can redo it on top:');

            foreach ($colliding as $path) {
                $this->line('  <fg=red>' . $path . '</>');
            }
        }
    }

    /** @param list<string> $stale */
    private function restore(string $root, array $stale): void
    {
        $this->newLine();

        if (!$this->confirm('Restore ' . count($stale) . ' stale file(s) to HEAD?', false)) {
            $this->components->info('Left alone.');

            return;
        }

        $this->git($root, array_merge(['checkout', 'HEAD', '--'], $stale));
        $this->components->info('Restored ' . count($stale) . ' file(s).');
    }

    private function install(string $root): int
    {
        if (!is_file($root . '/.githooks/pre-commit')) {
            $this->components->error('.githooks/pre-commit is not there.');

            return self::FAILURE;
        }

        $this->git($root, ['config', 'core.hooksPath', '.githooks']);
        $this->components->info('core.hooksPath is .githooks — the stale-write guard runs on every commit here.');

        return self::SUCCESS;
    }

    /**
     * What this tree was based on: whatever HEAD was before it last moved.
     *
     * ⚠️ THE REFLOG IS THE ONLY RECORD OF IT. Nothing writes down which commit a
     * session started editing against, and HEAD@{1} is the closest honest guess —
     * it is exactly right when HEAD moved once under a tree somebody was working
     * in, which is the case this command exists for. Pass --since when it is not.
     */
    private function base(string $root): ?string
    {
        if ($since = $this->option('since')) {
            $resolved = $this->git($root, ['rev-parse', '--verify', '--quiet', $since]);

            return $resolved === '' ? null : $resolved;
        }

        $previous = $this->git($root, ['rev-parse', '--verify', '--quiet', 'HEAD@{1}']);

        return $previous === '' ? null : $previous;
    }

    private function indexBlob(string $root, string $path): string
    {
        $entry = $this->git($root, ['ls-files', '-s', '--', $path]);

        return preg_match('/^\d+ ([0-9a-f]{40})/', $entry, $m) === 1 ? $m[1] : '';
    }

    /** @return list<string> */
    private function lines(string $output): array
    {
        return $output === '' ? [] : array_values(array_filter(explode("\n", trim($output))));
    }

    private function git(string $root, array $args): string
    {
        $command = 'git -C ' . escapeshellarg($root);

        foreach ($args as $arg) {
            $command .= ' ' . escapeshellarg($arg);
        }

        return trim((string) shell_exec($command . ' 2>/dev/null'));
    }
}
