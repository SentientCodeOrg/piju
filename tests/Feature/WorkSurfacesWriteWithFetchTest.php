<?php

namespace Tests\Feature;

use PHPUnit\Framework\TestCase;
use Tests\Support\FindsFiles;

/**
 * A work-surface screen writes with plain `fetch` through
 * `resources/js/web/write.ts`, never with `useForm` or Inertia's own
 * `router.post|put|patch|delete()` — dev-docs/2026-09-06-pijuapp-work-surfaces.md
 * §3.5.
 *
 * ⚠️ THE OUTBOX FABRICATES A `202 {"queued":true}` FOR EXACTLY TWO PATHS, NOT
 * ELEVEN, AND KNOWS NOTHING OF INERTIA. `grep -rn inertia` over
 * `offline-outbox.js`, `offline-store.js`, `transport-interceptor.js` and the
 * three `offline*.js` modules returns zero hits, so nothing in the outbox
 * would ever translate its fabricated envelope into an Inertia response.
 * `rules()` drops five of `COMMANDS`' eleven entries as `held: false` and
 * `ruleFor()` skips four more carrying `header: OPT_IN` when the caller sets
 * no `X-Offline-Queue` — what is left is `POST /items/{id}/complete` and
 * `POST /items/{id}/reopen`, and Focus (work surfaces page 3) writes both. A
 * caller reading that fabricated `202 {"queued":true}` as if it were a normal
 * Inertia response would misparse it, offline or on; `resources/js/web/write.ts`
 * is what reads `queued` off the answer correctly, `useForm` and
 * `router.post|put|patch|delete()` are not.
 *
 * ⚠️ BOTH DIRECTORIES ARE GOVERNED, AND `web/app/` IS THE ONE THAT MATTERS
 * MOST. §3.8 puts every Tier B leaf under `resources/js/web/app/`, not under
 * `resources/js/web/screens/App/` — `board/Mast.tsx`, `HomeArrange.tsx`,
 * `ShiftDialog.tsx`, `SpaceCreateDialog.tsx`, the four plan modals, and
 * Focus's own `RenderedProse.tsx` / `FocusTimer.ts` all live there. A guard
 * globbed over the screens directory alone would pass every write §4 of the
 * sub-plan names, because none of them is a screen.
 *
 * ⚠️ NO CONTAINER. Extends PHPUnit's TestCase: this reads files, the same
 * posture `EveryViteEntryExistsTest` takes for the same reason.
 *
 * ⚠️ GREEN TODAY, ON PURPOSE. Neither governed directory writes anything yet
 * — every screen built so far (Stats, Activity) is read-only — so this guard
 * exists ahead of the first write it will actually have to catch. Batch 3c,
 * which wires Focus's container to its writes, is what it is held to.
 *
 * ⚠️ EVERY RULE MATCHES THE WHOLE FILE, NEVER ONE LINE AT A TIME. A per-line
 * scan passed
 *     import {
 *       router,
 *       useForm,
 *     } from '@inertiajs/react';
 * because the `useForm` line carries no `@inertiajs/react` and the module
 * line carries no `useForm` — each rule true on every single line Prettier
 * produced. The same escape works on a call Prettier wraps as
 *     router
 *       .post(route(...));
 * `offendersIn()` below reads each governed file's text once and matches
 * every rule against it as one string, so an import spanning lines or a
 * call whose `.post(` lands on the line after `router` is caught exactly
 * like the single-line form.
 */
final class WorkSurfacesWriteWithFetchTest extends TestCase
{
    use FindsFiles;

    /**
     * The two directories every work-surface write must avoid composing its
     * own transport in.
     *
     * @var array<int, string>
     */
    private const GOVERNED_DIRS = [
        'resources/js/web/screens/App',
        'resources/js/web/app',
    ];

    /**
     * Governed files that may use Inertia's own transport, and why each may.
     *
     * ⚠️ AN ALLOWLIST IS A HOLE IN A GUARD, SO THIS ONE IS HELD SHUT FROM THE
     * OTHER END. `test_every_exemption_still_earns_itself` below re-proves the
     * premise of every entry rather than trusting this comment: the rule above
     * exists because `transport-interceptor.js` fabricates a
     * `202 {"queued":true}` for the paths the offline outbox has taken, and an
     * Inertia caller misreads that envelope. An exempt file must therefore
     * write a path the outbox can NEVER take — and the day somebody adds a
     * matching pattern to `resources/js/app/offline-commands.js`, that test
     * fails and this entry has to go, rather than the exemption quietly
     * becoming wrong.
     *
     * ⚠️ AND THE VALUE IS LOAD-BEARING, NOT A NOTE. The two rules above skip
     * only an offending call that NAMES this path; every other write in the
     * same file is still governed. An exemption is for a path, not a licence
     * for a file.
     *
     * @var array<string, string> Governed file => the one path it may reach
     *                            with Inertia's own transport.
     */
    private const MAY_USE_INERTIA = [
        // `POST /join/{token}` — accepting an invitation. It is not a
        // work-surface write and `App/Join` is not a work surface at all
        // (`appShell: false`); it is a FORM, and the only one in either
        // governed directory. `InvitationController::accept()` answers it with
        // a redirect — `/` on success, back to `/join/{token}` with
        // `withErrors()` on refusal — and `web/write.ts` cannot carry that: it
        // is a JSON helper that reads `{success}` off a body, so conforming
        // would mean rewriting a server endpoint's contract to suit a guard
        // whose hazard does not reach it. `app/join.blade.php` posted a real
        // `<form>` here for the life of the product.
        'resources/js/web/screens/App/Join.tsx' => '/join',
    ];

    private function root(): string
    {
        return dirname(__DIR__, 2);
    }

    /**
     * Does the offending call at this line actually write the exempt path?
     *
     * ⚠️ AN EXEMPTION IS FOR A PATH, NOT FOR A FILE, AND THE FIRST CUT OF THIS
     * GUARD FORGOT THE DIFFERENCE. `continue`-ing on the file name discarded
     * every offender in it, so the one screen allowed to reach `/join` with
     * Inertia's transport could also have reached `/items/5/complete` with it
     * — the exact write the outbox fabricates a `202` for, which is the whole
     * hazard the rule exists for. The window is the call itself: from the line
     * the match starts on to two lines past it, which covers the single-line
     * form and the one Prettier wraps.
     */
    private function namesTheExemptPath(string $source, int $line, string $path): bool
    {
        $lines = explode("\n", $source);
        $window = implode("\n", array_slice($lines, max(0, $line - 1), 3));

        return str_contains($window, $path);
    }

    /**
     * Every `.ts`/`.tsx` file under both governed directories, `__tests__`
     * excluded — those run under vitest and import `useForm`/`fetch` freely
     * to build fixtures, never to write for real.
     *
     * @return array<int, string> Absolute paths, sorted.
     */
    private function governedFiles(): array
    {
        $root = $this->root();
        $files = [];

        foreach (self::GOVERNED_DIRS as $dir) {
            $files = array_merge(
                $files,
                $this->filesUnder($root . '/' . $dir, '.ts'),
                $this->filesUnder($root . '/' . $dir, '.tsx')
            );
        }

        $files = array_values(array_filter(
            $files,
            static fn (string $file): bool => !str_contains($file, '/__tests__/')
        ));

        sort($files);

        return $files;
    }

    /**
     * The three governed-directory rules, each run against one file's WHOLE
     * text rather than one line at a time — see the class docblock for why a
     * per-line scan misses a Prettier-wrapped import or a call split across
     * `router` and `.post(`.
     *
     * `useForm` is checked inside each `import … from '@inertiajs/react'`
     * statement specifically (found by reading from `import` to the `;` that
     * ends it, so a named, default, namespace or combined import all match
     * the same way) rather than anywhere in the file, so a screen naming an
     * unrelated `useForm` — a local hook, say — is not what this flags.
     * `router.post|put|patch|delete(` and `fetch(` are checked anywhere in
     * the file, `\s*` free to span the newline either call may be split on.
     *
     * The reported line is the 1-based line of the FIRST CHARACTER of the
     * offending match itself (`useForm`, `router`, or `fetch`), not of the
     * import statement or file it was found in.
     *
     * ⚠️ COMMENTS ARE BLANKED BEFORE ANY OF THE THREE RUN, AND THIS GUARD HAS
     * ALREADY CRIED WOLF ONCE WITHOUT IT. On 2026-09-08 it failed on
     * `TaskSurface.tsx`, on a docblock saying a second loader call is "not a
     * second fetch (`web/app/schedule/load.ts`'s own docblock)" — prose about
     * NOT fetching, read as a fetch. That is not a freak sentence: the
     * convention in `resources/js/web/` is long ⚠️ docblocks that discuss the
     * transport a file is forbidden to touch, so a scan that cannot tell
     * prose from code will keep firing, and each firing costs a full suite
     * run to diagnose. Rewording the one comment would have left the trap
     * armed.
     *
     * @param string $source A governed file's full contents.
     * @return array<int, array{0: string, 1: int}> ('useForm'|'router'|'fetch'), 1-based line number.
     */
    private function offendersIn(string $source): array
    {
        $offenders = [];
        $source = $this->withoutComments($source);

        if (preg_match_all('/\bimport\b[^;]*;/s', $source, $statements, PREG_OFFSET_CAPTURE) > 0) {
            foreach ($statements[0] as [$statement, $statementOffset]) {
                if (preg_match('/from\s*[\'"]@inertiajs\/react[\'"]/', $statement) !== 1) {
                    continue;
                }

                if (preg_match('/\buseForm\b/', $statement, $useForm, PREG_OFFSET_CAPTURE) === 1) {
                    $offenders[] = ['useForm', $this->lineAt($source, $statementOffset + $useForm[0][1])];
                }
            }
        }

        if (preg_match_all('/\brouter\s*\.\s*(post|put|patch|delete)\s*\(/', $source, $routerCalls, PREG_OFFSET_CAPTURE) > 0) {
            foreach ($routerCalls[0] as [, $offset]) {
                $offenders[] = ['router', $this->lineAt($source, $offset)];
            }
        }

        if (preg_match_all('/\bfetch\s*\(/', $source, $fetchCalls, PREG_OFFSET_CAPTURE) > 0) {
            foreach ($fetchCalls[0] as [, $offset]) {
                $offenders[] = ['fetch', $this->lineAt($source, $offset)];
            }
        }

        return $offenders;
    }

    /**
     * The same source with every `//` and every `/* … *\/` replaced by spaces.
     *
     * ⚠️ SPACES, NOT REMOVAL, AND EVERY NEWLINE KEPT. `offendersIn()` reports
     * a line by counting newlines before a byte offset, so the blanked text
     * has to stay byte-for-byte the same length as what it replaces or every
     * line number this class prints would be wrong — which is worse than the
     * false positive being fixed, because a wrong line number sends a reader
     * to innocent code.
     *
     * ⚠️ STRINGS ARE NOT STRIPPED, deliberately. A governed file with the
     * literal `'fetch('` in it is not a case that has come up, and a scanner
     * that tried to track quote state would need to know about template
     * literals, escapes and regex literals to do it correctly — a parser, for
     * a guard whose whole value is being simple enough to trust. If it ever
     * does come up, the honest fix is an explicit allow-list here, not more
     * cleverness.
     */
    private function withoutComments(string $source): string
    {
        return (string) preg_replace_callback(
            '#/\*.*?\*/|//[^\n]*#s',
            static fn (array $match): string => preg_replace('/[^\n]/', ' ', $match[0]) ?? '',
            $source
        );
    }

    /**
     * The 1-based line number a byte offset into $source falls on.
     */
    private function lineAt(string $source, int $offset): int
    {
        return substr_count(substr($source, 0, $offset), "\n") + 1;
    }

    /**
     * ⚠️ THE PREMISE. A scan that finds no files at all would pass every rule
     * below over a tree with nothing in it to check.
     */
    public function test_the_scan_finds_files_to_check(): void
    {
        $this->assertGreaterThan(
            0,
            count($this->governedFiles()),
            'no .ts/.tsx files found under ' . implode(' or ', self::GOVERNED_DIRS)
                . ' -- the walks below would prove nothing'
        );
    }

    /**
     * `useForm` submits through Inertia's own transport, which the outbox
     * knows nothing about — see the class docblock.
     */
    public function test_no_governed_file_imports_useform_from_inertia(): void
    {
        $problems = [];

        foreach ($this->governedFiles() as $file) {
            $relative = str_replace($this->root() . '/', '', $file);

            $source = (string) file_get_contents($file);
            $exempt = self::MAY_USE_INERTIA[$relative] ?? null;

            foreach ($this->offendersIn($source) as [$kind, $line]) {
                if ($exempt !== null && $this->namesTheExemptPath($source, $line, $exempt)) {
                    continue;
                }

                if ($kind === 'useForm') {
                    $problems[] = sprintf('%s:%d imports useForm from @inertiajs/react', $relative, $line);
                }
            }
        }

        sort($problems);

        $this->assertSame(
            [],
            $problems,
            "A work-surface write goes through resources/js/web/write.ts, never useForm:\n"
                . implode("\n", $problems)
        );
    }

    /**
     * Every exemption re-proves its own premise, here, on every run.
     *
     * ⚠️ THIS IS THE WHOLE REASON `MAY_USE_INERTIA` IS ALLOWED TO EXIST. The
     * rule it punches through is not "Inertia is bad": it is that
     * `transport-interceptor.js` fabricates a `202 {"success":true,
     * "queued":true}` for a write the offline outbox has taken, none of the
     * outbox knows Inertia exists, and an Inertia caller reads that envelope as
     * a redirect and blanks the page over a write that was actually accepted.
     * So an exempt file is only safe while the path it writes is one the outbox
     * can never take.
     *
     * Two sources decide that, and both are checked: the server's
     * `TaskCommandRegistry::COMMANDS`, and the browser's own vocabulary in
     * `resources/js/app/offline-commands.js`. Add `/join` to either and this
     * test fails — which is the point. An allowlist nobody re-checks is how a
     * guard becomes a comment.
     */
    public function test_every_exemption_still_earns_itself(): void
    {
        $vocabulary = (string) file_get_contents($this->root() . '/resources/js/web/offline/commands.ts');
        $rules = $this->queueablePathPatterns($vocabulary);

        // ⚠️ DISTRUST A ZERO, AND PROVE THE EXTRACTION BEFORE READING ONE OUT
        // OF IT. A regex that stopped finding `paths:` would leave `$rules`
        // empty and every assertion below would pass for the wrong reason.
        $this->assertNotEmpty($rules, 'No queueable paths were extracted, so this test is proving nothing.');
        // ⚠️ AND DISTRUST A NUMBER THAT IS MERELY NON-ZERO. "Some patterns
        // came back" is what the extractor said while it was dropping one
        // entry in nineteen; only a count taken WITHOUT the extractor's own
        // regexes can catch that. Every path literal in the file opens `/^\/`.
        $this->assertCount(
            substr_count($vocabulary, '/^\\/'),
            $rules,
            'The extractor produced fewer patterns than the vocabulary holds path literals, so some path is no '
                . 'longer being checked and nothing said so.'
        );
        $this->assertTrue(
            $this->anyMatches($rules, '/items/5/complete'),
            'The extracted patterns do not match a path the outbox demonstrably queues, so the extraction is broken.'
        );
        $this->assertFalse(
            $this->anyMatches($rules, '/items/5/complete-all'),
            'The extracted patterns are unanchored, so they would answer yes for paths the outbox never takes.'
        );

        foreach (self::MAY_USE_INERTIA as $file => $path) {
            $this->assertFileExists(
                $this->root() . '/' . $file,
                $file . ' is exempt from a rule it no longer needs to be exempt from — delete the entry.'
            );

            // ⚠️ THE BARE PREFIX AND A CONCRETE CHILD, BECAUSE THE VALUE IS A
            // PREFIX AND THE REAL PATHS ARE NOT. `/join` is what the source
            // names; what the browser actually posts is `/join/{token}`, and a
            // rule added as `^\/join\/.+$` matches the second and not the
            // first. Probed with only the prefix, this assertion passed while
            // `/join/abc` was demonstrably queueable — measured, by adding
            // exactly that rule and watching this test stay green.
            foreach ([$path, $path . '/EXAMPLE', $path . '/1'] as $probe) {
                $this->assertFalse(
                    $this->anyMatches($rules, $probe),
                    $probe . " is a queueable path now, so {$file} can no longer use Inertia's transport: the outbox "
                        . 'fabricates a 202 {"queued":true} for it and Inertia misreads that envelope. Move the write to '
                        . 'resources/js/web/write.ts and drop its MAY_USE_INERTIA entry.'
                );
            }
        }
    }

    /**
     * ⚠️ THE EXTRACTOR, OVER A PATTERN THE REAL FILE DELIBERATELY NO LONGER
     * HOLDS. Every literal in the vocabulary today is free of character
     * classes — which is exactly why the assertion above cannot prove the
     * extractor survives one, and why it read 18 of 19 entries for a whole
     * review round without a word. The next person to need
     * `/spaces/{space}` as a slug, or any other class, writes it and finds
     * this already green.
     */
    public function test_the_extractor_reads_a_path_pattern_that_contains_a_character_class(): void
    {
        $patterns = $this->queueablePathPatterns(
            "    paths: [/^\\/spaces\\/\\d+(?:-[^\\/]*)?\\/notes\$/]\n"
                . "    paths: [/^\\/items\\/\\d+\\/complete\$/]\n"
        );

        $this->assertCount(2, $patterns, 'A path pattern carrying a character class was dropped in silence.');
        $this->assertTrue($this->anyMatches($patterns, '/spaces/13-marketing-site/notes'));
        $this->assertTrue($this->anyMatches($patterns, '/spaces/13/notes'));
        $this->assertTrue($this->anyMatches($patterns, '/items/5/complete'));
        $this->assertFalse($this->anyMatches($patterns, '/spaces/13/notes/folders'));
    }

    /**
     * Every path pattern the browser's offline vocabulary can queue.
     *
     * ⚠️ THE VOCABULARY IS THE DECIDER, NOT `TaskCommandRegistry::COMMANDS`,
     * AND THE FIRST CUT OF THIS TEST CHECKED THE WRONG FILE. That constant is
     * keyed by command TYPE — `task.create`, `task.complete`, `space.pin` — and
     * holds no URL at all, so a grep of it could only ever fire on a command
     * NAMED after the path. What `transport-interceptor.js` fabricates a `202`
     * for is decided by these `paths` regexes.
     *
     * ⚠️ AND IT MATCHES THE PATTERNS, NEVER THE FILE'S TEXT. The first cut did
     * `str_contains($source, ltrim($path, '/'))` — a bare four-letter word,
     * `join`, matched against two whole files INCLUDING their prose. One
     * `['a','b'].join(',')` added to this vocabulary, or the word "join" in a
     * docblock, and the guard would have failed with a message telling the
     * reader to go and rewrite a controller. A time bomb, not a guard.
     *
     * @return array<int, string> PCRE patterns, converted from the JS literals.
     */
    private function queueablePathPatterns(string $vocabulary): array
    {
        $patterns = [];

        // ⚠️ `[^\]]*` WAS THE TRUNCATION, AND IT TOOK A WHOLE ENTRY WITH IT.
        // A body is not "everything up to the next `]`": a path pattern may
        // contain a character class, and `[^\]]*` stops at the `]` that CLOSES
        // that class — escaping the slash inside it changes nothing. Measured:
        // against a vocabulary whose note-create path carried `(?:-[^\/]*)?`,
        // this read 18 array bodies and produced 18 patterns from 19 literals,
        // dropping `/spaces/{id}/notes` in silence. One nested class is now
        // part of a body, and a body that yields nothing is a failure rather
        // than a `continue` — the silence is the defect, not the regex.
        if (preg_match_all('/paths\s*:\s*\[((?:[^[\]]|\[[^\]]*\])*)\]/', $vocabulary, $arrays) === 0) {
            return [];
        }

        foreach ($arrays[1] as $body) {
            // A literal `paths: []` is a command the web never posts (section.done:
            // only the phone and desktop queue it) — declared empty, not truncated.
            if (trim($body) === '') {
                continue;
            }

            // Each entry is a JS regex literal, e.g. `/^\/items\/\d+\/complete$/`.
            if (preg_match_all('#/((?:\\\\.|[^/\\\\])+)/[a-z]*#', $body, $literals) === 0) {
                $this->fail(
                    'A `paths:` array in the offline vocabulary yielded no pattern, so this guard is reading fewer '
                        . 'entries than the file holds: ' . var_export($body, true)
                );
            }

            foreach ($literals[1] as $source) {
                $pattern = '#' . str_replace('#', '\\#', $source) . '#';

                // ⚠️ A PATTERN THAT WILL NOT COMPILE IS THIS GUARD GOING
                // BLIND, NOT A DETAIL. The extraction above ends a literal at
                // the first UNESCAPED `/`, so a bare slash inside a character
                // class — `[^/]`, which is how one would naturally write the
                // board-slug segment — hands back a truncated fragment.
                // `preg_match` then emits a warning and answers `false`, which
                // `anyMatches()` reads as "this path is not queueable" for
                // every probe, for ever. Caught here, loudly, with the
                // one-character fix named.
                $this->assertNotFalse(
                    @preg_match($pattern, ''),
                    'A path pattern in the offline vocabulary did not survive extraction: ' . $pattern
                        . '. A literal `/` inside a character class ends the literal early — write `[^\\/]`.'
                );

                $patterns[] = $pattern;
            }
        }

        return $patterns;
    }

    /**
     * @param array<int, string> $patterns
     */
    private function anyMatches(array $patterns, string $path): bool
    {
        foreach ($patterns as $pattern) {
            if (preg_match($pattern, $path) === 1) {
                return true;
            }
        }

        return false;
    }

    /**
     * `router.post|put|patch|delete()` is Inertia's own transport too, and
     * the same outbox blindness applies to it.
     */
    public function test_no_governed_file_calls_routers_write_verbs(): void
    {
        $problems = [];

        foreach ($this->governedFiles() as $file) {
            $relative = str_replace($this->root() . '/', '', $file);

            $source = (string) file_get_contents($file);
            $exempt = self::MAY_USE_INERTIA[$relative] ?? null;

            foreach ($this->offendersIn($source) as [$kind, $line]) {
                if ($exempt !== null && $this->namesTheExemptPath($source, $line, $exempt)) {
                    continue;
                }

                if ($kind === 'router') {
                    $problems[] = sprintf('%s:%d calls router.post|put|patch|delete()', $relative, $line);
                }
            }
        }

        sort($problems);

        $this->assertSame(
            [],
            $problems,
            "A work-surface write goes through resources/js/web/write.ts, never router.post|put|patch|delete():\n"
                . implode("\n", $problems)
        );
    }

    /**
     * A bare `fetch()` skips `write.ts`'s CSRF header, its `Accept` header and
     * its `{ok:false}`-on-200 refusal check alike — the one place all three
     * are made once rather than once per screen.
     */
    public function test_no_governed_file_calls_fetch_directly(): void
    {
        $problems = [];

        foreach ($this->governedFiles() as $file) {
            $relative = str_replace($this->root() . '/', '', $file);

            foreach ($this->offendersIn((string) file_get_contents($file)) as [$kind, $line]) {
                if ($kind === 'fetch') {
                    $problems[] = sprintf('%s:%d calls fetch() directly', $relative, $line);
                }
            }
        }

        sort($problems);

        $this->assertSame(
            [],
            $problems,
            "A work-surface write goes through resources/js/web/write.ts, not a direct fetch():\n"
                . implode("\n", $problems)
        );
    }

    /**
     * ⚠️ THE REGRESSION THIS GUARDS. A per-line scan let both constructs below
     * through: the `useForm` line of a Prettier-wrapped import carries no
     * `@inertiajs/react`, and the module line carries no `useForm`; a
     * `router.post(` split across two lines has no line reading
     * `router.post(` in full. `offendersIn()` is exercised directly, on
     * in-memory strings, so proving the fix needs no temp file or directory
     * walk — see the class docblock.
     */
    public function test_offenders_in_catches_constructs_split_across_lines(): void
    {
        $offending = <<<'TS'
import {
  router,
  useForm,
} from '@inertiajs/react';

export function submit() {
  router
    .post('/items/1/complete');
}
TS;

        $offenders = $this->offendersIn($offending);

        $this->assertContains(['useForm', 3], $offenders, 'useForm on its own line, inside a multi-line import');
        $this->assertContains(['router', 7], $offenders, 'router.post( split across router and .post(');

        $clean = <<<'TS'
import { Link } from '@inertiajs/react';
import { write } from '../write';

export function submit() {
  write.post('/items/1/complete');
  fetchSomethingElse();
}
TS;

        $this->assertSame([], $this->offendersIn($clean));
    }

    /**
     * ⚠️ THE TWO HALVES OF THE COMMENT RULE, PINNED TOGETHER ON PURPOSE. A
     * scanner that stopped reporting prose by no longer finding anything
     * would pass the first of these and fail the product; one that kept
     * reporting prose would pass the second and cry wolf. Neither is useful
     * alone. See `withoutComments()` for the firing that prompted this.
     */
    public function test_offenders_in_reads_code_and_not_the_prose_about_it(): void
    {
        $inProse = <<<'TS'
/**
 * ⚠️ A second loader call into the SAME memoised promise, not a second
 * fetch (`web/app/schedule/load.ts`'s own docblock).
 */
export function words() {
  // Nothing here calls fetch( either.
  return loadDueLabel();
}
TS;

        $this->assertSame([], $this->offendersIn($inProse), 'a docblock ABOUT fetching is not a fetch');

        $inCode = <<<'TS'
/** Writes go through write.ts. */
export async function submit() {
  await fetch('/items/1/complete', { method: 'POST' });
}
TS;

        $this->assertSame(
            [['fetch', 3]],
            $this->offendersIn($inCode),
            'a real fetch() is still caught, on its own line, with the comment above it blanked rather than removed'
        );
    }
}
