<?php

/**
 * The pre-commit hook's body.
 *
 * Reads what is staged straight out of `git diff-index --cached`, hands it to
 * App\Support\Git\StaleWrite, and exits non-zero when anything is found.
 *
 * ⚠️ IT LOADS THE ONE CLASS BY PATH, NOT THROUGH THE FRAMEWORK. A pre-commit
 * hook that boots Laravel cannot be used to commit a fix to Laravel's own
 * configuration, and a hook that needs `vendor/` cannot be used during the
 * install that builds it. The detector deliberately depends on nothing.
 *
 * ⚠️ AND EVERY FAILURE HERE EXITS 0. See the hook.
 */

declare(strict_types=1);

$root = trim((string) shell_exec('git rev-parse --show-toplevel 2>/dev/null'));

if ($root === '' || !is_dir($root)) {
    exit(0);
}

$detector = $root . '/app/Support/Git/StaleWrite.php';

if (!is_file($detector)) {
    exit(0);
}

require_once $detector;

// Only modifications can put something back: an addition has nothing to
// overwrite, and a deletion is a thing somebody typed on purpose.
$listing = (string) shell_exec(
    'git -C ' . escapeshellarg($root) . ' diff-index --cached --diff-filter=M -z HEAD 2>/dev/null'
);

if (trim($listing) === '') {
    exit(0);
}

$staged = [];
$fields = explode("\0", $listing);

// diff-index -z alternates ":<mode> <mode> <src> <dst> <status>" and the path.
for ($i = 0; $i + 1 < count($fields); $i += 2) {
    $meta = preg_split('/\s+/', trim($fields[$i]));
    $path = $fields[$i + 1];

    if ($path !== '' && isset($meta[3]) && preg_match('/^[0-9a-f]{40}$/', $meta[3])) {
        $staged[$path] = $meta[3];
    }
}

if ($staged === []) {
    exit(0);
}

try {
    $findings = (new App\Support\Git\StaleWrite($root))->findings($staged);
} catch (Throwable $e) {
    fwrite(STDERR, "stale-write guard could not run (" . $e::class . "), commit allowed\n");
    exit(0);
}

if ($findings === []) {
    exit(0);
}

fwrite(STDERR, "\n  This commit puts earlier work back.\n\n");

foreach ($findings as $finding) {
    fwrite(STDERR, '  ' . $finding['path'] . "\n");
    fwrite(STDERR, '    ' . $finding['kind'] . ' — ' . $finding['detail'] . "\n");
    fwrite(STDERR, '    ' . substr($finding['commit'], 0, 7) . '  ' . $finding['subject'] . "\n\n");
}

fwrite(STDERR, "  Another session committed while your copy of these files was open. Rebuild\n");
fwrite(STDERR, "  the edit on top of what is there now:\n\n");
fwrite(STDERR, "    git checkout HEAD -- <path>     # if you never edited it\n");
fwrite(STDERR, "    git diff HEAD -- <path>         # if you did, and want to see what you would undo\n\n");
fwrite(STDERR, "  If you MEAN to put it back:  git commit --no-verify\n\n");

exit(1);
