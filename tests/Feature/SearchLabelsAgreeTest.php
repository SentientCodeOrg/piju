<?php

namespace Tests\Feature;

use App\Services\Chrome;
use App\Services\SearchChrome;
use App\Services\SpaceFilters;
use Tests\TestCase;

/**
 * `SearchChrome::labels()`'s words, and the two facts it ships beside them,
 * pinned against real English rather than against the service comparing
 * itself. `BlockRepeatLabelsAgreeTest` is this file's own template; read its
 * docblock first for the reasoning this file restates rather than repeats.
 *
 * ⚠️ THE DEFERRAL THIS FILE OPENED IS CLOSED. Round 4b-i built this class as
 * the PHP half of the search overlay's contract while a separate, concurrent
 * batch built the React Tier A dialog and its chrome host — so the TS-parity
 * assertions `BlockRepeatLabelsAgreeTest` carries (a declared `SearchLabels`
 * interface, a `labels.<name>` read count both ways, and a "never through
 * `t()`" source scan of the host) were written down here as owed rather than
 * written. {@see SearchOverlay.tsx}, {@see searchSpec.ts} and
 * {@see SearchOverlayHost.tsx} all exist now, and the four tests below are
 * that debt paid, copied from `BlockRepeatLabelsAgreeTest` field for field.
 * Without them a key renamed on either side is the word "undefined" on
 * screen: `tsc` only checks `labels.searchPrompt` against the TypeScript
 * MIRROR, never against the PHP source of truth.
 *
 * ⚠️ AND THE READ SCAN IS OF THE TIER A DIALOG ALONE, not of the host. All
 * twenty-four words are read in `SearchOverlay.tsx`; the host reads exactly
 * one of them (`labels.search`, for the dialog's visually hidden accessible
 * name) and its own local `labels.task`/`labels.note` are `menuLabels()`'s
 * variable rather than this bundle — which is why scanning the host for reads
 * would count two names that are not words at all.
 *
 * ⚠️ AND AN `assertSame(SearchChrome::labels(), …)` WOULD CATCH NONE OF IT —
 * it would compare the service to itself, `BlockRepeatLabelsAgreeTest`'s own
 * argument. So the assertion below states the WORDS, in English, one literal
 * at a time: what fails when somebody points `searchPrompt` at the wrong lang
 * key, or when a key is renamed in `lang/en/app.php` and the value becomes
 * the literal string `app.search_prompt`.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=u4 php vendor/bin/phpunit tests/Feature/SearchLabelsAgreeTest.php
 */
final class SearchLabelsAgreeTest extends TestCase
{
    private const SPEC_FILE = 'packages/ui/components/app/search/searchSpec.ts';

    private const DIALOG_FILE = 'packages/ui/components/app/search/SearchOverlay.tsx';

    private const HOST_FILE = 'resources/js/web/chrome/SearchOverlayHost.tsx';

    /** Names and matches the palette's eight actions, so it reads their words. */
    private const PALETTE_FILE = 'packages/core/view/palette.ts';

    /**
     * The twenty-four words, in English, as `lang/en/app.php` and a dotless
     * `__('Close')` (see below) hold them today.
     *
     * ⚠️ WRITTEN OUT RATHER THAN RESOLVED — resolving them through `__()`
     * here would compare the service to itself and pass over every rename
     * this test exists to catch.
     *
     * ⚠️ `close` IS THE ONE ENTRY WITH NO `lang/en/app.php` COUNTERPART. This
     * repository carries no `lang/en.json` at all, so `__('Close')` falls
     * through to the key itself — which is already the correct English word,
     * and is why the literal below reads `'Close'` rather than pointing at a
     * file that does not exist. `lang/it.json` and `lang/es.json` do
     * translate it; `test_the_lookup_refuses_a_key_that_is_not_there`-style
     * proof that the fallback is real, not assumed, is
     * `ServerTranslationsExistTest`'s own province, not this file's.
     */
    private const ENGLISH = [
        'searchFilters' => 'Narrow the search',
        'searchKindTasks' => 'Tasks',
        'searchKindNotes' => 'Notes',
        'searchKindFiles' => 'Files',
        'searchKindOffPerson' => 'A note and a file have no assignee — clear the person to search them',
        'anyAssignee' => 'Anyone',
        'searchPickMe' => 'Me',
        'searchPickUnassigned' => 'Nobody',
        'searchPickNoPeople' => 'No colleagues to choose from — the spaces you can see have no other members.',
        'space' => 'Space',
        'anySpace' => 'Any space',
        'searchPickNoSpaces' => 'No spaces to choose from.',
        'searchPickFilter' => 'Type to narrow this list…',
        'searchPrompt' => 'Search spaces, tasks, notes and files…',
        'noResults' => 'Nothing matches “:term”.',
        'noResultsNarrowed' => 'Nothing matches “:term” with these filters.',
        'noResultsTrash' => 'It may have been deleted — look in the bin',
        'resultsCapped' => 'showing the first :limit',
        'searchAdvanced' => 'Advanced search',
        'searchAdvancedHint' => 'Filter by space, assignee, priority, dates and more',
        'search' => 'Search',
        'searchPlaceholder' => 'Search spaces, tasks, notes and files…',
        'assignee' => 'Assignee',
        'close' => 'Close',
        'paletteGoTo' => 'Go to',
        'paletteDo' => 'Do',
        'paletteNewTask' => 'New task',
        'paletteNewNote' => 'New note',
        'paletteHome' => 'Home',
        'paletteMine' => 'My tasks',
        'palettePlan' => 'Plan',
        'paletteHeld' => 'Snoozed & someday',
        'paletteSettings' => 'Settings',
        'paletteTheme' => 'Switch theme',
    ];

    /**
     * ⚠️ THE ONE ASSERTION HERE THAT IS NOT CIRCULAR. See this class's own
     * docblock.
     */
    public function test_each_label_carries_the_word_and_not_the_key(): void
    {
        $this->app->setLocale('en');

        $labels = SearchChrome::labels();

        foreach (self::ENGLISH as $name => $word) {
            $this->assertArrayHasKey($name, $labels, sprintf(
                'SearchChrome::labels() no longer produces `%s`.',
                $name
            ));
            $this->assertSame($word, $labels[$name], sprintf(
                '`%s` should resolve to "%s" and resolves to "%s". Either it now points at a'
                . ' different lang key, or the key it points at was renamed in lang/en/app.php'
                . ' (or lang/en.json, for `close`) — in which case the value above is the key'
                . ' itself and every locale shows it on screen — or the English wording changed'
                . ' on purpose, in which case change it here too.',
                $name,
                $word,
                $labels[$name]
            ));
        }

        $this->assertSame(
            array_keys(self::ENGLISH),
            array_keys($labels),
            'SearchChrome::labels() and this test\'s English table name different words, or name'
            . ' them in a different order. A word added to the service belongs here too, or it is'
            . ' the one word in the bundle nothing ever checked.'
        );

        $this->assertCount(
            34,
            $labels,
            'SearchChrome::labels() should carry exactly the thirty-four words this class\'s own'
            . ' docblock names: twenty root-only, three in both lang groups, `close` from'
            . ' lang/{locale}.json, and the ten palette words from the `js` group.'
        );
    }

    /**
     * ⚠️ A FACT, NOT A WORD — asserted against the same constant the server
     * applies the cap with, not against a hand-typed number that could drift
     * from it independently.
     */
    public function test_the_max_length_is_the_servers_own_search_cap(): void
    {
        $this->assertSame(SpaceFilters::MAX_SEARCH, SearchChrome::maxSearchLength());
    }

    /**
     * ⚠️ THE TWO HREFS, BUILT THE SAME WAY `Chrome`'S OWN LINKS ARE — through
     * `route()`, never hand-typed, so a path renamed in `routes/app.php`
     * breaks this loudly instead of the overlay's foot quietly pointing at a
     * 404.
     */
    public function test_the_urls_point_at_search_and_trash(): void
    {
        $urls = SearchChrome::urls();

        $this->assertSame(route('app.trash', absolute: false), $urls['trash']);
        $this->assertSame(route('app.search', absolute: false), $urls['search']);
        $this->assertSame(['trash', 'search', 'go'], array_keys($urls));
    }

    public function test_the_palette_goes_to_the_pages_the_rail_does(): void
    {
        $go = SearchChrome::urls()['go'];

        $this->assertSame(['home', 'mine', 'plan', 'held', 'settings', 'newNote'], array_keys($go));
        $this->assertSame(route('app.plan', absolute: false), $go['plan']['href']);
        $this->assertSame(route('app.mine', absolute: false) . '?held=only', $go['held']['href']);
        $this->assertTrue($go['plan']['inertia'], '/plan is an Inertia screen; a visit, not a full load.');
        $this->assertTrue($go['settings']['inertia']);
        $this->assertSame(
            Chrome::isReact($go['newNote']['href']),
            $go['newNote']['inertia'],
            'inertia is Chrome::isReact(), not a guess.'
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // The TypeScript half — the deferral this class opened, paid. See the
    // class docblock.
    // ─────────────────────────────────────────────────────────────────────

    public function test_every_label_php_produces_is_declared_in_the_ts_interface(): void
    {
        $phpKeys = array_keys(SearchChrome::labels());
        $tsKeys = $this->declaredLabelFields();

        $sortedPhp = $phpKeys;
        $sortedTs = $tsKeys;
        sort($sortedPhp);
        sort($sortedTs);

        $onlyInPhp = array_values(array_diff($phpKeys, $tsKeys));
        $onlyInTs = array_values(array_diff($tsKeys, $phpKeys));

        $this->assertSame($sortedTs, $sortedPhp, sprintf(
            "SearchChrome::labels() (%s) and the SearchLabels interface (%s) have drifted.\n"
            . "Only in labels(): %s\n"
            . "Only in the TS interface: %s\n"
            . 'Whichever side changed last, bring the other one to match. SearchOverlay.tsx reads'
            . ' `labels.<name>`, so a name only one side has renders literally as the word'
            . ' "undefined" — on the idle hint, on a pill, or as the field\'s own accessible name.',
            'app/Services/SearchChrome.php',
            self::SPEC_FILE,
            $onlyInPhp === [] ? '(none)' : implode(', ', $onlyInPhp),
            $onlyInTs === [] ? '(none)' : implode(', ', $onlyInTs)
        ));
    }

    public function test_every_label_the_dialog_reads_is_produced_by_php(): void
    {
        $phpKeys = array_keys(SearchChrome::labels());
        $used = $this->labelsReadInTheDialog();

        $missing = array_values(array_diff($used, $phpKeys));

        $this->assertSame([], $missing, sprintf(
            '%s reads labels.%s, which SearchChrome::labels() (%s) does not produce. Add the key'
            . ' there (and to the SearchLabels interface in %s), or fix the typo — a missing key'
            . ' renders as the literal word "undefined".',
            self::DIALOG_FILE,
            implode(', labels.', $missing),
            'app/Services/SearchChrome.php',
            self::SPEC_FILE
        ));
    }

    /**
     * ⚠️ THE OTHER DIRECTION, WHICH IS NOT THE SAME QUESTION. A word the
     * server resolves and ships that the dialog never reads is a control that
     * quietly stopped being drawn — invisible in a screenshot of a freshly
     * opened box if something still renders in its place, just not this word.
     */
    public function test_every_word_php_ships_is_actually_drawn(): void
    {
        $phpKeys = array_keys(SearchChrome::labels());
        $used = $this->labelsReadInTheDialog();

        $unread = array_values(array_diff($phpKeys, $used));

        $this->assertSame([], $unread, sprintf(
            'SearchChrome::labels() ships %s, which %s never reads. Either the control that said'
            . ' it stopped being drawn, or the word is dead and should go from the service and the'
            . ' interface together.',
            implode(', ', $unread),
            self::DIALOG_FILE
        ));
    }

    /**
     * ⚠️ THE THIRD LEG, AND IT SCANS THE HOST RATHER THAN THE DIALOG.
     * `SearchOverlay.tsx` is Tier A and has no translator to call in the first
     * place; what this catches is `SearchOverlayHost.tsx` reaching for
     * `t('search_prompt')` (or any of the other twenty-three) INSTEAD of
     * passing the `search` bundle through. Twenty of the twenty-four are
     * ROOT-only keys `PijuT` cannot reach at all, so such a call renders the
     * literal lang key on screen in every locale — which is exactly what
     * {@see \App\Services\SearchChrome}'s own docblock refuses.
     *
     * ⚠️ AND THE THREE WORDS THE HOST *DOES* COMPOSE ARE NOT IN THIS BUNDLE —
     * `result_kind_note`, `result_kind_file` and `row_menu`, all three in the
     * `js` group in every locale and all three needed only once an answer has
     * arrived. None of them is a label below, so this scan leaves them alone.
     */
    public function test_the_host_never_reads_any_of_the_twenty_four_labels_through_t(): void
    {
        $path = base_path(self::HOST_FILE);
        $this->assertFileExists($path, self::HOST_FILE . ' is the one file this test reads.');

        $source = (string) file_get_contents($path);

        foreach (array_keys(SearchChrome::labels()) as $name) {
            // The lang key each label is named after — `searchPickNoPeople` ->
            // `search_pick_no_people` — is the string a `t()` call would
            // actually carry; the PHP key itself never appears as a t()
            // argument.
            $langKey = strtolower((string) preg_replace('/(?<!^)[A-Z]/', '_$0', $name));

            $this->assertDoesNotMatchRegularExpression(
                '/\bt\(\s*[\'"]' . preg_quote($langKey, '/') . '[\'"]/',
                $source,
                sprintf(
                    '%s calls t(\'%s\'). All twenty-four of SearchChrome::labels() must arrive on the'
                    . ' `search` bundle, never through the browser translator — twenty of them are'
                    . ' ROOT-ONLY keys `PijuT` cannot reach at all, `close` is not in lang/{locale}/app.php'
                    . ' in the first place, and the other three would drift the moment one of the two'
                    . ' copies changes without the other.',
                    self::HOST_FILE,
                    $langKey
                )
            );
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // Reading the TypeScript. Not a parser — a reader of one interface's
    // property names and of one property-access shape, in files this
    // repository writes. Copied from BlockRepeatLabelsAgreeTest, whose own
    // docblock explains why a copy is preferred to a shared helper here.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * @return array<int, string>
     */
    private function declaredLabelFields(): array
    {
        $source = $this->sourceWithoutComments(self::SPEC_FILE);

        $found = preg_match(
            '/\bexport\s+interface\s+SearchLabels\s*\{/',
            $source,
            $match,
            PREG_OFFSET_CAPTURE
        );

        $this->assertSame(
            1,
            $found,
            '`export interface SearchLabels` is not in ' . self::SPEC_FILE . '. This test names it,'
            . ' so either it was renamed there and not here, or it was deleted while SearchChrome'
            . ' still carries the shape.'
        );

        $open = $match[0][1] + strlen($match[0][0]) - 1;
        $body = $this->braced($source, $open);

        $fields = [];

        foreach ($this->topLevelSegments($body) as $segment) {
            if (preg_match('/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/', $segment, $property) === 1) {
                $fields[] = $property[1];
            }
        }

        $fields = array_values(array_unique($fields));

        $this->assertNotSame(
            [],
            $fields,
            '`SearchLabels` in ' . self::SPEC_FILE . ' parsed to no fields at all, which would make'
            . ' the comparison above pass for the wrong reason.'
        );

        return $fields;
    }

    /**
     * Every `labels.<name>` (or `props.labels.<name>`) `SearchOverlay.tsx` reads.
     *
     * @return array<int, string>
     */
    private function labelsReadInTheDialog(): array
    {
        $names = [];
        $source = $this->sourceWithoutComments(self::DIALOG_FILE);

        if (preg_match_all('/(?<![A-Za-z0-9_$])labels\.([A-Za-z0-9_]+)/', $source, $matches) > 0) {
            foreach ($matches[1] as $name) {
                $names[] = $name;
            }
        }

        // The ten palette words: two heads here, eight actions named in core.
        $palette = $this->sourceWithoutComments(self::PALETTE_FILE);

        if (preg_match_all('/\bword:\s*\'([A-Za-z0-9_]+)\'/', $palette, $matches) > 0) {
            foreach ($matches[1] as $name) {
                $names[] = $name;
            }
        }

        $names = array_values(array_unique($names));

        $this->assertNotSame(
            [],
            $names,
            self::DIALOG_FILE . ' reads no `labels.<name>` at all, which would make both comparisons'
            . ' above pass over a box drawn with nothing.'
        );

        return $names;
    }

    private function sourceWithoutComments(string $file): string
    {
        $path = base_path($file);
        $this->assertFileExists($path, $file . ' is one of the three files this test reads.');

        $source = (string) file_get_contents($path);
        $source = (string) preg_replace('#/\*.*?\*/#s', '', $source);

        return (string) preg_replace('#//[^\n]*#', '', $source);
    }

    /**
     * The text between `$open`'s `{` and its matching `}`.
     */
    private function braced(string $source, int $open): string
    {
        $depth = 0;
        $length = strlen($source);

        for ($i = $open; $i < $length; $i++) {
            if ($source[$i] === '{') {
                $depth++;
            } elseif ($source[$i] === '}') {
                $depth--;

                if ($depth === 0) {
                    return substr($source, $open + 1, $i - $open - 1);
                }
            }
        }

        $this->fail('`SearchLabels` in ' . self::SPEC_FILE . ' has an unbalanced body.');
    }

    /**
     * An interface body split on the `;` that end its own fields — never one
     * inside a nested type.
     *
     * @return string[]
     */
    private function topLevelSegments(string $body): array
    {
        $segments = [];
        $buffer = '';
        $depth = 0;
        $length = strlen($body);

        for ($i = 0; $i < $length; $i++) {
            $char = $body[$i];

            if ($char === '{' || $char === '(' || $char === '[') {
                $depth++;
            } elseif ($char === '}' || $char === ')' || $char === ']') {
                $depth--;
            } elseif ($char === ';' && $depth === 0) {
                $segments[] = $buffer;
                $buffer = '';

                continue;
            }

            $buffer .= $char;
        }

        $segments[] = $buffer;

        return $segments;
    }
}
