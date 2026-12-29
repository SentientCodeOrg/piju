<?php

namespace Tests\Feature;

use Tests\Concerns\ReadsSourceWithoutComments;
use Tests\TestCase;

/**
 * Every `__('group.key')` the SERVER writes resolves in every locale.
 *
 * ⚠️ THE THIRD GUARD, AND THE ONE THAT WAS MISSING. Its two siblings cannot
 * see this class of defect, by construction:
 *
 *   - `TranslationsAgreeTest` compares the locales against EACH OTHER, so a key
 *     absent from all three agrees perfectly and passes.
 *   - `BrowserTranslationsTest` scans `resources/js` — the `js` group that
 *     `PijuT`/`t()` read — and never looks at a Blade view or a PHP class.
 *
 * Between them sat every `__()` the server writes. On 2026-09-16 that gap held
 * NINE keys that existed in no locale at all, each one printed to every reader
 * in every language as its own name:
 *
 *   - the five `auth.interim_*` of `components/auth-modal.blade.php`, which
 *     `layouts/admin.blade.php` includes unconditionally — so the modal that
 *     covers a page whose session has lapsed said `auth.interim_modal_title`
 *     to everybody, on every page in the product;
 *   - `profile.administrator`, the reader's own name in their own account menu,
 *     from BOTH `components/user-menu.blade.php` and `App\Services\Chrome`, so
 *     the React chrome carried it too;
 *   - the three `profile.avatar_*` refusals in `App\Services\Admin\AvatarService`.
 *
 * ⚠️ STATIC LITERALS ONLY, AND THAT IS THE WHOLE OF WHAT IT CLAIMS. A key built
 * by concatenation — `__('profile.role_' . $role)` — is not checked here, and
 * pretending otherwise would mean guessing the suffixes. `BrowserTranslations
 * Test::test_the_dynamically_built_keys_are_answered_too` is where that half is
 * argued, key family by key family.
 *
 * ⚠️ AND THE COMMENTS ARE REMOVED WITH A TOKENISER, NEVER A REGEX. This
 * codebase's docblocks discuss keys at length, including keys that deliberately
 * do NOT exist — `HomeScreen.php:836` says in as many words that
 * `__('app.home_space1')` "is not a string that exists" — so a scan that reads
 * comments reports that sentence as a defect. And a `/\*...\*\/` regex is worse
 * than useless on this tree: it eats the middle of the real glob string
 * `'../web/screens/**\/*.tsx'`. `token_get_all()` knows a comment from a
 * string; nothing shorter does.
 */
class ServerTranslationsExistTest extends TestCase
{
    use ReadsSourceWithoutComments;

    /** @var array<string, array<string, mixed>|null> */
    private array $groups = [];

    /**
     * The locales this product ships, as directories under lang/.
     *
     * @return array<int, string>
     */
    private function locales(): array
    {
        return array_values(array_map(
            'basename',
            glob(dirname(__DIR__, 2) . '/lang/*', GLOB_ONLYDIR) ?: []
        ));
    }

    private function resolves(string $locale, string $group, string $key): bool
    {
        $handle = $locale . '/' . $group;

        if (!array_key_exists($handle, $this->groups)) {
            $path = dirname(__DIR__, 2) . '/lang/' . $handle . '.php';
            $this->groups[$handle] = is_file($path) ? (array) include $path : null;
        }

        $node = $this->groups[$handle];

        // A dotted key walks into nested arrays, exactly as the translator does.
        foreach (explode('.', $key) as $segment) {
            if (!is_array($node) || !array_key_exists($segment, $node)) {
                return false;
            }

            $node = $node[$segment];
        }

        return true;
    }

    // `withoutComments()` and `phpFilesUnder()` live in
    // Tests\Concerns\ReadsSourceWithoutComments now — shared with the
    // week-start/clock guard, which needs the identical comment-stripping
    // rule (P3 of dev-docs/2026-09-25-week-start-and-time-format.md §8).

    public function test_every_static_key_the_server_writes_exists_in_every_locale(): void
    {
        $root = dirname(__DIR__, 2);
        $locales = $this->locales();

        $this->assertGreaterThanOrEqual(2, count($locales), 'A one-locale product cannot disagree with itself.');

        // ⚠️ COUNTED PER DIRECTORY, BECAUSE ONE FLOOR OVER BOTH PROTECTS
        // NEITHER FOR LONG. The single `> 3000` this started with was measured
        // against 3,624 call sites — but 2,988 of those are under `app/` alone,
        // so the margin protecting `resources/views` from silently dropping out
        // of the scan entirely was TWELVE call sites. A dozen new `__()` calls
        // in `app/`, which this tree adds routinely, and the Blade half could
        // have vanished with the total still over the line.
        //
        // ⚠️ AND `resources/views` CAME DOWN FROM 400 BECAUSE BLADE IS
        // SHRINKING, WHICH IS THE POINT OF PHASE 8 RATHER THAN A DEFECT.
        // Measured on 2026-09-16, at the commit that deleted
        // `app/partials/note-postit.blade.php` and
        // `app/partials/rich-editor.blade.php`: that directory went from 439
        // call sites to 358, because those two carried 81 between them. The
        // keys did not disappear — a panel built in the browser cannot ask for
        // a translation, so 50 of the 81 are `App\Services\RichEditorChrome`
        // and `App\Services\NotePostItChrome` now, counted under `app` below.
        // The floor stayed at 320 rather than following the count down to
        // just under 358 — pinning it to today's number would fail on the
        // very next `__()` added anywhere under `resources/views`. But read
        // the resulting headroom honestly: it was 38 call sites (358 − 320),
        // not 39, and 38 was not a margin that survives a port this tree's own
        // size — that round alone moved 81 sites out of `resources/views`, and
        // round 4a (dialog-sizing) spent 12 more of the 38 afterwards, which
        // is why the count measured 2026-09-17, immediately ahead of round
        // 4b-i, was already down to 346 rather than 358 — replicate the
        // measurement with this test's own tokeniser+regex and it agrees.
        //
        // ⚠️ AND THE SENTENCE THAT USED TO STAND HERE — "porting search-modal
        // .blade.php (27 sites) on its own still lands green" — WAS TRUE
        // AGAINST 358 AND IS FALSE AGAINST 346, WHICH IS WHY IT NO LONGER
        // READS THAT WAY. Round 4b-i ported `search-modal.blade.php`
        // (`App\Services\SearchChrome` now carries the twenty-three `app.php`
        // keys it used, plus one more read through `lang/{locale}.json`); that
        // partial carried exactly 27 call sites over twenty-three unique keys
        // (four were read twice). 346 − 27 = 319 — ONE BELOW THE OLD FLOOR OF
        // 320 — so landing the port against an unmoved floor would have failed
        // on the floor itself, not on a missing key.
        //
        // The floor came down to 300 in that commit: 19 call sites of
        // headroom (319 − 300), enough for the one-or-two-key churn this
        // directory absorbs between rounds, not enough to hide another
        // partial-sized port arriving without its own floor change. The next
        // one was named there rather than left hypothetical — quick add,
        // "roughly 37 more call sites, which would take the directory to
        // roughly 282" — and the prediction was exact.
        //
        // ⚠️ AND IT LANDED: THE FLOOR COMES DOWN TO 262 IN ROUND 4b-ii's FLIP
        // (2026-09-18). `app/partials/quick-add.blade.php` carried 18 call
        // sites and `quick-add-pick.blade.php` 19 — 37, measured with the
        // matcher below rather than counted by eye — and both are deleted, so
        // `resources/views` goes 319 → 282. The keys are not lost: they are
        // `App\Services\QuickAddChrome` now, counted under `app` below, which
        // is the same move `SearchChrome` and `RichEditorChrome` made.
        //
        // 20 call sites of headroom (282 − 262), and this time the number is
        // sized against what is actually left rather than against a round
        // number. Re-measure before trusting this: `resources/views/app` holds
        // just 30 call sites after this commit, and 24 of them are the five
        // mail templates, which never cross to React. The ONE partial round 5
        // could still delete is `app/partials/task-dialogs.blade.php`, at SIX
        // call sites — so no remaining React port can walk this directory
        // through the floor, and the successor to "the next one is already
        // known" is "there is no next one of that size". The other 252 sites
        // are the landing, public and auth pages; those leave for WordPress
        // rather than for React, and the smallest of them
        // (`landing/vignettes.blade.php`, 33 sites) is larger than this
        // headroom on its own — which is the point. A drop of 21 or more is a
        // deletion somebody owes this comment a paragraph for, or a matcher
        // that has stopped matching.
        //
        // ⚠️ AND THAT PARAGRAPH IS OWED: adcdcd32 (2026-09-28) retired the
        // landing and public pages for WordPress — 24 Blade views — and
        // `resources/views` went 282 → 79. What is left is auth, mail and the
        // few app partials; the floor is 65, 14 sites of headroom.
        $directories = [
            'resources/views' => 65,
            'app' => 2000,
        ];

        $seen = [];
        $missing = [];

        foreach ($directories as $directory => $floor) {
            $seen[$directory] = 0;

            foreach ($this->phpFilesUnder($root . '/' . $directory) as $path) {
                $source = $this->withoutComments($path);

                foreach (explode("\n", $source) as $index => $line) {
                    // ⚠️ A CLOSED LITERAL ONLY — `__('a.b')` or `__('a.b', [...])`.
                    // The trailing `[,)]` is what refuses `__('profile.role_' . $x)`:
                    // a concatenation has a `.` after the quote, never a comma or a
                    // bracket, so it never reaches the lookup below.
                    // ⚠️ `trans_choice` IS NAMED SEPARATELY AND NOT AS `trans`'s
                    // SUFFIX. The alternation is followed by a literal `(`, and
                    // `trans_choice(` has an underscore there, so `trans` never
                    // matched it — 66 plural call sites in the governed tree were
                    // invisible to this guard, and a plural is exactly the kind of
                    // key that gets half-added. Longest alternative first, or
                    // `trans` wins and the `_choice` never matches.
                    if (!preg_match_all("/(?:__|@lang|trans_choice|trans)\(\s*'([a-z0-9_]+)\.([a-z0-9_.]+)'\s*[,)]/i", $line, $hits, PREG_SET_ORDER)) {
                        continue;
                    }

                    foreach ($hits as [, $group, $key]) {
                        $seen[$directory]++;

                        $absent = array_values(array_filter(
                            $locales,
                            fn (string $locale): bool => !$this->resolves($locale, $group, $key)
                        ));

                        if ($absent === []) {
                            continue;
                        }

                        // ⚠️ SOME IS A DEFECT TOO, AND IT IS THE LIKELIER ONE.
                        // This guard used to report only keys absent from EVERY
                        // locale, on the reading that `TranslationsAgreeTest`
                        // covered the rest. It does not: that file is one method,
                        // it opens only `lang/{locale}/app.php`, and it compares 22
                        // allow-listed key names between that one file's two
                        // groups. It never opens `auth.php` or `profile.php` and it
                        // never compares one locale's key SET against another's. So
                        // a key added to English and forgotten in Spanish and
                        // Italian — far likelier than forgetting all three — was
                        // caught by nothing at all.
                        $missing[] = sprintf(
                            '%s:%d  %s.%s  (missing in: %s)',
                            str_replace($root . '/', '', $path),
                            $index + 1,
                            $group,
                            $key,
                            implode(', ', $absent)
                        );
                    }
                }
            }
        }

        // ⚠️ A FLOOR PER DIRECTORY, SO THE SCAN CANNOT PASS BY FINDING
        // NOTHING. Distrust a zero: every negative sweep in this phase produced
        // at least one false clean, and a guard whose matcher has quietly
        // stopped matching reports exactly the same green as a product with no
        // missing keys. The floors sit under what this scan finds today — 282
        // call sites under `resources/views`, 3,205 under `app` — so ordinary
        // churn does not trip them, and far above zero so a half that stops
        // being scanned does.
        //
        // ⚠️ BOTH NUMBERS WERE RE-MEASURED ON 2026-09-18 RATHER THAN CARRIED
        // FORWARD. They read "358" and "3,100"; 358 had been wrong since round
        // 4a and wrong twice over since round 4b-i, which is exactly the drift
        // the note above `$directories` now insists on re-deriving. (`636` was
        // the count the very first version of this floor was measured against.
        // That note carries the live arithmetic and is the only place in this
        // file that should.)
        foreach ($directories as $directory => $floor) {
            $this->assertGreaterThan(
                $floor,
                $seen[$directory],
                "This guard found almost no keys under {$directory}, which means its matcher is broken there, "
                    . 'not that the product is clean.'
            );
        }

        $this->assertSame(
            [],
            array_values(array_unique($missing)),
            "These keys are written by the server and exist in NO locale, so each one renders as its own name:\n  "
                . implode("\n  ", array_unique($missing))
        );
    }

    /**
     * The guard catches a key that is missing — proved, not assumed.
     *
     * ⚠️ WITHOUT THIS, THE TEST ABOVE IS A GREEN THAT MEANS NOTHING. Its floor
     * proves the matcher still matches; this proves the LOOKUP still refuses.
     * A `resolves()` that answered true for everything would satisfy both the
     * floor and the empty-array assertion.
     */
    public function test_the_lookup_refuses_a_key_that_is_not_there(): void
    {
        foreach ($this->locales() as $locale) {
            $this->assertFalse(
                $this->resolves($locale, 'profile', 'no_such_key_written_by_nobody'),
                $locale . ' answered a key that does not exist.'
            );
            $this->assertTrue(
                $this->resolves($locale, 'profile', 'role_admin'),
                $locale . ' cannot find a key that does exist, so the lookup is broken.'
            );
        }
    }

    /**
     * A comment is not a call site.
     *
     * ⚠️ THE ONE FALSE POSITIVE THIS GUARD HAD BEFORE IT TOKENISED.
     * `App\Services\HomeScreen`'s docblock says `__('app.home_space1')` "is not
     * a string that exists" — which is true, and is the reason the code does
     * not call it. A scan that reads comments reports the sentence explaining
     * the absence as the absence.
     */
    public function test_a_key_named_only_inside_a_comment_is_not_reported(): void
    {
        $source = $this->withoutComments(dirname(__DIR__, 2) . '/app/Services/HomeScreen.php');

        $this->assertStringNotContainsString(
            'home_space1',
            $source,
            'The comment stripper let a docblock through, so the guard will report prose as a defect.'
        );
        $this->assertStringContainsString(
            'class HomeScreen',
            $source,
            'The comment stripper removed the code as well as the comments.'
        );
    }
}
