<?php

namespace Tests\Feature;

use App\Services\QuickAddChrome;
use Tests\TestCase;

/**
 * `QuickAddChrome::labels()`'s seventy-three words, and the twenty-eight
 * parser spellings that ride beside them, pinned against real English rather than
 * against the service comparing itself. `SearchLabelsAgreeTest` is this file's
 * own template — round 4b-i wrote it for the search overlay one commit ago —
 * so read its docblock first; this one states only where quick add differs.
 *
 * ⚠️ AN `assertSame(QuickAddChrome::labels(), …)` WOULD CATCH NONE OF IT. It
 * would compare the service to itself, which is `BlockRepeatLabelsAgreeTest`'s
 * own argument. So the table below states the WORDS, in English, one literal at
 * a time: what fails is somebody pointing `noName` at the wrong lang key, or a
 * key renamed in `lang/en/app.php` so that the value becomes the literal string
 * `app.js.quick_add_no_name` and every locale shows it on screen.
 *
 * ⚠️ AND THE ONE WORD IN THIS TABLE WITH TWO ANSWERS IS DELIBERATE.
 * `repeat_weekdays` is ROOT "Every weekday" and `js` "Every weekday (Mon –
 * Fri)" — one of exactly five keys in the whole file whose two copies disagree
 * — and this bundle takes the `js` one, because that is what
 * `ui/app/quickAdd/panels/DatePanel.tsx` puts on the repeat row today
 * (`props.labels.repeatWeekdays`) — `resources/js/web/quickAdd/box.ts:3322`
 * put it there until round 4b-ii (2026-09-18) deleted that file. The
 * literal below is that spelling, so a later "tidy" that switched the service
 * to `app.repeat_weekdays` fails here rather than shortening a label in
 * production. {@see \App\Services\QuickAddChrome}'s own docblock.
 *
 * ⚠️ `dropLimit` IS THE ONE ENTRY THAT IS NOT A BARE `__()`. It arrives
 * interpolated with `config('tasks.attachment_max_mb')`, exactly as
 * `App\Services\QuickAddChrome` spends it now (`:194-195`) — `quick-add.blade.php:291`
 * did, until round 4b-ii (2026-09-18) deleted that file — so its own case
 * asserts the SUBSTITUTION happened rather than a literal that would drift
 * with the config.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=storebatch php vendor/bin/phpunit tests/Feature/QuickAddLabelsAgreeTest.php
 */
final class QuickAddLabelsAgreeTest extends TestCase
{
    private const VIEW_FILE = 'packages/ui/components/app/quickAdd/quickAddView.ts';

    private const HOST_FILE = 'resources/js/web/chrome/QuickAddHost.tsx';

    private const STORE_FILE = 'resources/js/web/chrome/quickAddStore.ts';

    /**
     * The state machine's own half, split out of STORE_FILE so the Tier A
     * denylist could hold it — see `packages/ui/components/app/quickAdd/quickAddState.ts`'s
     * own docblock. Everything that scans STORE_FILE for a Tier B mistake has
     * to scan this one too, or the half that moved is checked by nothing.
     */
    private const STATE_FILE = 'packages/ui/components/app/quickAdd/quickAddState.ts';

    /** Where the batch beside this one is building the Tier A box. */
    private const DIALOG_DIR = 'packages/ui/components/app/quickAdd';

    /**
     * The one component `QuickAddHost` mounts, and therefore the gate on the
     * two "is it drawn" directions below.
     *
     * ⚠️ THIS FILE, NOT "ANY `.tsx` IN THE DIRECTORY". The box is several
     * components — a menu, five panels, the box that composes them — and they
     * land one at a time; a gate on the first one to appear asks "is every word
     * drawn?" of a screen that is a third built and answers no for sixty-nine
     * words that are simply not written yet. This is the file the host imports
     * by name, so it exists exactly when the box is assembled, and `npx tsc
     * --noEmit` is failing on the same absence until it does.
     */
    private const DIALOG_FILE = 'packages/ui/components/app/quickAdd/QuickAddBox.tsx';

    /**
     * The seventy-three words, in English, as `lang/en/app.php` and a dotless
     * `__('Close')` hold them today.
     *
     * ⚠️ WRITTEN OUT RATHER THAN RESOLVED — resolving them through `__()` here
     * would compare the service to itself and pass over every rename this test
     * exists to catch.
     *
     * ⚠️ `close` IS THE ONE ENTRY WITH NO `lang/en/app.php` COUNTERPART. This
     * repository carries no `lang/en.json` at all, so `__('Close')` falls
     * through to the key itself — which is already the correct English word.
     * `lang/it.json` and `lang/es.json` do translate it.
     *
     * ⚠️ `dropLimit` IS THE TEMPLATE, NOT THE FINISHED SENTENCE. See this
     * class's own docblock and `test_the_drop_limit_carries_the_configured_cap`
     * below, which is the case that reads the finished one.
     */
    private const ENGLISH = [
        'title' => 'Add a task',
        'titleMany' => 'Add multiple tasks',
        'removeLine' => 'Remove this task',
        'placeholder' => 'tomorrow 10:30-11:00 @who /space #label >Section',
        'placeholderTasks' => 'Call the dentist|Schedule a meeting|Repair the car|Buy groceries|Water the plants',
        'filesHint' => 'Attach files — or drop them anywhere on this box',
        'moreOptions' => 'More task options',
        'attachment' => 'Attachment',
        'clear' => 'Empty the box',
        'close' => 'Close',
        'notePlaceholder' => 'Add a description…',
        'note' => 'Description',
        'addTask' => 'Add task',
        'addTasks' => 'Add :count tasks',
        'submitKeys' => 'Add the task — ⌘/Ctrl + Enter, from either field',
        'pickDate' => 'Due',
        'pickPriority' => 'Priority',
        'pickLabel' => 'Add label',
        'pickSection' => 'Section',
        'pickBoard' => 'Space',
        'pickAssignee' => 'Assignee',
        'pickFilter' => 'Type to narrow this list…',
        'boardNoMatch' => 'No space by that name.',
        'clearPriority' => 'No priority',
        'noLabels' => 'No labels yet.',
        'noSections' => 'No sections yet. Everything sits in No section until you add one.',
        'quickToday' => 'Today',
        'quickTonight' => 'Tonight',
        'quickTomorrow' => 'Tomorrow',
        'quickInAWeek' => 'In 7 days',
        'previousMonth' => 'Previous month',
        'thisMonth' => 'This month',
        'nextMonth' => 'Next month',
        'dueTime' => 'Time',
        'duration' => 'Duration',
        'repeat' => 'Repeat',
        'clearDate' => 'Clear the date',
        'clearTime' => 'Clear the time',
        'dropLead' => 'Drop files here to attach them',
        'dropLimit' => 'Up to :mb MB each',
        'filesNone' => 'The task was added, but no file could go with it.',
        'saveFailed' => 'Could not save',
        'undo' => 'Undo',
        'undone' => 'Put back. Nothing was filed.',
        'undoFailed' => 'Could not take it back — open it and delete it there.',
        'openTask' => 'Open it',
        'vocabularyFailed' => 'Could not load what that space offers. Keep typing — the name and the date still work.',
        'repeatUnavailable' => 'Could not write that rule.',
        'boardsFailed' => 'Could not load the spaces you can file into.',
        'useNoteLine' => 'Use its first line as the name',
        'noName' => 'Give the task a name — everything typed so far is a date, a person or a label.',
        'nameInNote' => 'That is the description — the task still needs a name.',
        'noWritableSpace' => 'You cannot add tasks to any space yet.',
        'pasteSplit' => 'First line stays the name; the rest becomes the description.',
        'uploading' => 'Uploading…',
        'uploadingCount' => 'Uploading :done of :total…',
        'saved' => 'Added to :board.',
        'uploadPartial' => ':failed of :total could not be added.',
        'remove' => 'Remove :name',
        'createLabel' => 'Create the label ":name"',
        'labels' => ':count labels',
        'sectionDone' => 'completes the task',
        'split' => 'Add as description instead',
        'splitStopped' => 'Filed :count of :total. :error',
        'splitDone' => 'Filed :count tasks in :board.',
        'assigneeDropped' => ':name cannot see :board, so the task is left unassigned.',
        'sectionDropped' => ':board has no column called :name.',
        'labelDropped' => ':board has no label called :name.',
        'repeatDaily' => 'Every day',
        'repeatWeekly' => 'Every week',
        'repeatMonthly' => 'Every month',
        'repeatYearly' => 'Every year',
        // ⚠️ THE `js` SPELLING. See this class's own docblock.
        'repeatWeekdays' => 'Every weekday (Mon – Fri)',
        'repeatNone' => 'Does not repeat',
        'priorityUrgent' => 'Urgent',
        'priorityHigh' => 'High',
        'priorityMedium' => 'Medium',
        'priorityLow' => 'Low',
        // ⚠️ THE TWO WORDS A LENGTH IS SPELT WITH, and English is the one
        // locale where the second is a single letter — `lang/it` and `lang/es`
        // both say `min`. A view that hardcoded `h`/`m` (an earlier draft of
        // `QuickAddBox.tsx` did) reads correctly in exactly one language.
        'durationUnitHour' => 'h',
        'durationUnitMinute' => 'm',
        'suggestionsHeading' => 'From your finished tasks',
        'keepText' => 'Keep as text',
        'reminderChip' => 'Remind :when',
    ];

    /**
     * ⚠️ THE ONE ASSERTION HERE THAT IS NOT CIRCULAR. See this class's own
     * docblock.
     */
    public function test_each_label_carries_the_word_and_not_the_key(): void
    {
        $this->app->setLocale('en');

        $labels = QuickAddChrome::labels();

        foreach (self::ENGLISH as $name => $word) {
            $this->assertArrayHasKey($name, $labels, sprintf(
                'QuickAddChrome::labels() no longer produces `%s`.',
                $name
            ));

            // `dropLimit` has its own case below: it is the one word the
            // service finishes rather than passes through.
            if ($name === 'dropLimit') {
                continue;
            }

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
            'QuickAddChrome::labels() and this test\'s English table name different words, or name'
            . ' them in a different order. A word added to the service belongs here too, or it is'
            . ' the one word in the bundle nothing ever checked.'
        );

        $this->assertCount(
            83,
            $labels,
            'QuickAddChrome::labels() should carry exactly the eighty-three words QuickAddLabels declares.'
        );
    }

    /**
     * ⚠️ THE SUBSTITUTION, NOT THE TEMPLATE. `attachment_drop_limit` reads
     * "Up to :mb MB each" and the megabyte number is a server fact settled
     * before the page renders — `App\Services\QuickAddChrome` spends
     * `config('tasks.attachment_max_mb')` on it now (`quick-add.blade.php:291`
     * did, until round 4b-ii, 2026-09-18, deleted that file), and so must
     * this. A bundle
     * that shipped the raw `:mb` would put a literal colon-m-b on the drop
     * overlay, because the view is told never to substitute one.
     */
    public function test_the_drop_limit_carries_the_configured_cap(): void
    {
        $this->app->setLocale('en');

        $mb = (int) config('tasks.attachment_max_mb', 25);
        $said = QuickAddChrome::labels()['dropLimit'];

        $this->assertStringNotContainsString(':mb', $said, sprintf(
            '`dropLimit` still carries a literal `:mb` ("%s"). The view never substitutes one —'
            . ' see QuickAddLabels::dropLimit\'s own docblock — so the number has to be spent here.',
            $said
        ));
        $this->assertSame('Up to ' . $mb . ' MB each', $said);
    }

    /**
     * ⚠️ THE TABLE THE PARSER MATCHES AGAINST, AND NOTHING IN THIS REPOSITORY
     * WOULD REPORT ITS ABSENCE. It travels to the browser now as a prop, off
     * `QuickAddChrome::quickWords()` (below) — until round 4b-ii (2026-09-18),
     * it reached the browser as `window.TASKS_QUICK_WORDS`, stamped by a
     * `<script>` at the foot of `resources/views/app/partials/quick-add.blade.php`,
     * a writer that died with the partial. Every sigil spelling would simply
     * stop matching, with no error anywhere, if this table ever went missing.
     *
     * ⚠️ AND A MISSING KEY IS A ONE-ENTRY TABLE, NOT AN EMPTY ONE. `__()`
     * answers a missing key with the key itself, which `(array)` turns into
     * `['app.quick_add_words']` — so the count is what catches it.
     */
    public function test_the_word_table_is_the_parsers_own_twenty_eight_spellings(): void
    {
        $this->app->setLocale('en');

        $words = QuickAddChrome::quickWords();

        $this->assertCount(28, $words, 'app.quick_add_words is no longer twenty-eight spellings.');
        $this->assertSame([
            'today', 'tomorrow', 'yesterday', 'tonight', 'weekend', 'next', 'this', 'in',
            'article', 'day', 'week', 'month', 'year', 'at', 'every', 'weekday', 'and',
            'after_tomorrow', 'hour', 'minute', 'for', 'morning', 'noon', 'afternoon',
            'evening', 'end_of_month', 'remind', 'before',
        ], array_keys($words));

        // ⚠️ THE PIPE IS THE WHOLE POINT OF THE SHAPE. A locale offers several
        // spellings per word and the parser sorts them by length to match;
        // `defaultSentence()` and `pickDay()` write the FIRST.
        $this->assertSame('tomorrow|tmrw', $words['tomorrow']);
        $this->assertSame('every|each', $words['every']);
        $this->assertSame('weekday|weekdays', $words['weekday']);
        $this->assertSame('hour|hours|hr|hrs', $words['hour']);
        $this->assertSame('remind|remind me', $words['remind']);

        foreach ($words as $key => $spelling) {
            $this->assertIsString($spelling, sprintf('app.quick_add_words.%s is not a string.', $key));
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // The TypeScript half.
    // ─────────────────────────────────────────────────────────────────────

    public function test_every_label_php_produces_is_declared_in_the_ts_interface(): void
    {
        $phpKeys = array_keys(QuickAddChrome::labels());
        $tsKeys = $this->declaredLabelFields();

        $sortedPhp = $phpKeys;
        $sortedTs = $tsKeys;
        sort($sortedPhp);
        sort($sortedTs);

        $onlyInPhp = array_values(array_diff($phpKeys, $tsKeys));
        $onlyInTs = array_values(array_diff($tsKeys, $phpKeys));

        $this->assertSame($sortedTs, $sortedPhp, sprintf(
            "QuickAddChrome::labels() (%s) and the QuickAddLabels interface (%s) have drifted.\n"
            . "Only in labels(): %s\n"
            . "Only in the TS interface: %s\n"
            . 'Whichever side changed last, bring the other one to match. The box reads'
            . ' `labels.<name>`, so a name only one side has renders literally as the word'
            . ' "undefined" — on a pill, on the status line, or as the field\'s own accessible name.',
            'app/Services/QuickAddChrome.php',
            self::VIEW_FILE,
            $onlyInPhp === [] ? '(none)' : implode(', ', $onlyInPhp),
            $onlyInTs === [] ? '(none)' : implode(', ', $onlyInTs)
        ));
    }

    /**
     * ⚠️ THE SCAN IS OF THE TIER A BOX, WHICH THE BATCH BESIDE THIS ONE IS
     * BUILDING IN THE SAME ROUND. `SearchLabelsAgreeTest` names one file
     * (`SearchOverlay.tsx`); quick add's screen is several components under
     * `panels/`, so this reads every `.tsx` in the directory. Until the first
     * one lands there is nothing to scan, and this says so out loud rather than
     * passing over a box drawn with nothing — an incomplete test is a line in
     * every run's output, where a silent skip is a check that quietly stopped
     * existing.
     */
    public function test_every_label_the_box_reads_is_produced_by_php(): void
    {
        // ⚠️ THE EXACT SHAPE ALONE, NOT `labelsReadInTheBox()`. That reader is
        // deliberately generous about lookup tables — see its own docblock —
        // and a generous reader cannot answer "is this a typo?", because every
        // name it invents by being generous is one it took from a known key.
        $used = $this->labelsDrawnStraight();
        $phpKeys = array_keys(QuickAddChrome::labels());

        $missing = array_values(array_diff($used, $phpKeys));

        $this->assertSame([], $missing, sprintf(
            '%s reads labels.%s, which QuickAddChrome::labels() does not produce. Add the key'
            . ' there (and to the QuickAddLabels interface in %s), or fix the typo — a missing'
            . ' key renders as the literal word "undefined".',
            self::DIALOG_DIR,
            implode(', labels.', $missing),
            self::VIEW_FILE
        ));
    }

    /**
     * ⚠️ THE OTHER DIRECTION, WHICH IS NOT THE SAME QUESTION. A word the server
     * resolves and ships that the box never reads is a control that quietly
     * stopped being drawn.
     */
    public function test_every_word_php_ships_is_actually_drawn(): void
    {
        $used = $this->labelsReadInTheBox();
        $phpKeys = array_keys(QuickAddChrome::labels());

        $unread = array_values(array_diff($phpKeys, $used));

        $this->assertSame([], $unread, sprintf(
            'QuickAddChrome::labels() ships %s, which nothing under %s (or %s) ever reads. Either'
            . ' the control that said it stopped being drawn, or the word is dead and should go'
            . ' from the service and the interface together.',
            implode(', ', $unread),
            self::DIALOG_DIR,
            self::HOST_FILE
        ));
    }

    /**
     * ⚠️ THE THIRD LEG, AND IT SCANS THE TIER B HALF RATHER THAN THE BOX. The
     * box is Tier A and has no translator to call in the first place; what this
     * catches is `QuickAddHost.tsx` or `quickAddStore.ts` reaching for
     * `t('quick_add_no_name')` INSTEAD of passing the bundle through. Fourteen
     * of these keys exist at ROOT level ALONE, so such a call renders the
     * literal lang key on screen in every locale.
     *
     * ⚠️ AND `duration_unit_hour`/`duration_unit_minute` ARE ON THE LIST NOW,
     * which is the point. An earlier draft of the store composed those two
     * through `t()` on the argument that both are `js`-group keys in every
     * locale — true, and beside the point: the date panel is Tier A and cannot
     * call `t()` at all, so they have to travel as props like every other word,
     * and `durationLabel()`'s required `units` parameter exists to stop a view
     * inventing them. They are members of `QuickAddLabels` now, so this scan
     * holds them to the same rule as the other seventy-one.
     */
    public function test_the_tier_b_half_never_reads_any_label_through_t(): void
    {
        foreach ([self::HOST_FILE, self::STORE_FILE, self::STATE_FILE] as $file) {
            $path = base_path($file);
            $this->assertFileExists($path, $file . ' is one of the two files this test reads.');

            // ⚠️ THROUGH `withoutComments()`, NOT THE RAW FILE. Both files
            // NAME these keys in their own docblocks — that is what a docblock
            // is for — and a guard that scanned the prose would fail on the
            // sentence explaining why the call must not be made.
            $source = $this->withoutComments((string) file_get_contents($path));

            foreach (array_keys(QuickAddChrome::labels()) as $name) {
                // The lang key each label is named after — `noWritableSpace` ->
                // `no_writable_space` — is the string a `t()` call would carry.
                $langKey = strtolower((string) preg_replace('/(?<!^)[A-Z]/', '_$0', $name));

                $this->assertDoesNotMatchRegularExpression(
                    '/\bt\(\s*[\'"]' . preg_quote($langKey, '/') . '[\'"]/',
                    $source,
                    sprintf(
                        '%s calls t(\'%s\'). All seventy-three of QuickAddChrome::labels() must arrive'
                        . ' on the `quickAdd` bundle, never through the browser translator —'
                        . ' fourteen of them are ROOT-ONLY keys `PijuT` cannot reach at all,'
                        . ' `close` is not in lang/{locale}/app.php in the first place, and'
                        . ' `repeat_weekdays` disagrees between the two groups.',
                        $file,
                        $langKey
                    )
                );
            }
        }
    }

    /**
     * ⚠️ AND THE WORD TABLE MUST NOT COME OFF THE WINDOW EITHER. `box.ts` read
     * `win.TASKS_QUICK_WORDS`, published by a `<script>` in the partial that
     * this port deleted, along with `box.ts` itself, in round 4b-ii
     * (2026-09-18); a Tier B file still reaching for that global would
     * read `undefined` now that the partial is gone, and every sigil spelling
     * would stop matching with no error.
     */
    public function test_the_tier_b_half_never_reads_the_word_table_off_the_window(): void
    {
        foreach ([self::HOST_FILE, self::STORE_FILE, self::STATE_FILE] as $file) {
            // Comments stripped, for the reason the case above states: both
            // files explain in prose that this global is the thing that died
            // with the partial.
            $source = $this->withoutComments((string) file_get_contents(base_path($file)));

            $this->assertStringNotContainsString(
                'TASKS_QUICK_WORDS',
                $source,
                $file . ' reads TASKS_QUICK_WORDS, a global that died with'
                . ' resources/views/app/partials/quick-add.blade.php in round 4b-ii —'
                . ' the table travels on QuickAddChrome::quickWords() instead.'
            );
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // Reading the TypeScript. Not a parser — a reader of one interface's
    // property names and of one property-access shape, in files this
    // repository writes. Copied from SearchLabelsAgreeTest, whose own docblock
    // explains why a copy is preferred to a shared helper here.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * @return array<int, string>
     */
    private function declaredLabelFields(): array
    {
        $source = $this->sourceWithoutComments(self::VIEW_FILE);

        $found = preg_match(
            '/\bexport\s+interface\s+QuickAddLabels\s*\{/',
            $source,
            $match,
            PREG_OFFSET_CAPTURE
        );

        $this->assertSame(
            1,
            $found,
            '`export interface QuickAddLabels` is not in ' . self::VIEW_FILE . '. This test names'
            . ' it, so either it was renamed there and not here, or it was deleted while'
            . ' QuickAddChrome still carries the shape.'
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
            '`QuickAddLabels` in ' . self::VIEW_FILE . ' parsed to no fields at all, which would'
            . ' make the comparison above pass for the wrong reason.'
        );

        return $fields;
    }

    /**
     * Every word the Tier A box, the host and the store between them read.
     *
     * ⚠️ FOUR SHAPES, NOT ONE, AND THE FIRST ONE ALONE ANSWERED FOR A THIRD OF
     * THE BUNDLE. A scan for `labels.<name>` finds what a view draws straight
     * — and misses two whole families:
     *
     *   - the twenty-four sentences the STORE puts on the status line. Those
     *     are never props of a view at all: `quickAddStore.ts` reads them
     *     through its own `word('saveFailed')`, and the store was not in the
     *     scanned set. Every one of them read as a dead word.
     *   - the twelve words reached through a LOOKUP TABLE — `PRIORITY_LABEL_
     *     KEY`, `RANK_LABEL_KEY`, `QUICKS` — where the name is a quoted string
     *     in a map and the read is `labels[key]`. A pill that says "Urgent"
     *     read as a pill drawing nothing.
     *
     * ⚠️ AND THE LAST SHAPE IS THE GENEROUS ONE, DELIBERATELY. A quoted
     * literal that happens to equal a label name is counted as a read, which
     * can only ever make the "is this word dead?" direction MISS a dead word —
     * never invent one. The strict direction, "is every word the box draws one
     * the server ships", is answered by `labels.<name>` alone and stays exact:
     * a typo there is not a known key and is still reported.
     *
     * @return array<int, string>
     */
    private function labelsReadInTheBox(): array
    {
        if (! is_file(base_path(self::DIALOG_FILE))) {
            $this->markTestIncomplete(sprintf(
                '%s is not there yet — the batch building the Tier A box has landed some of its'
                . ' components (%s) but not the one that composes them, which is the one'
                . ' %s imports. This check is owed to round 4b-ii and starts running by itself the'
                . ' moment that file appears; it is deliberately NOT skipped silently, and `npx tsc'
                . ' --noEmit` is failing on the same absence meanwhile. The PHP bundle and the'
                . ' QuickAddLabels interface are still held to each other by'
                . ' test_every_label_php_produces_is_declared_in_the_ts_interface above.',
                self::DIALOG_FILE,
                implode(', ', array_map(
                    'basename',
                    glob(base_path(self::DIALOG_DIR) . '/*.tsx') ?: ['none']
                )),
                self::HOST_FILE
            ));
        }

        $files = glob(base_path(self::DIALOG_DIR) . '/*.tsx') ?: [];
        $files = array_merge($files, glob(base_path(self::DIALOG_DIR) . '/*/*.tsx') ?: []);
        $files[] = base_path(self::HOST_FILE);
        $files[] = base_path(self::STORE_FILE);
        $files[] = base_path(self::STATE_FILE);

        $known = array_keys(QuickAddChrome::labels());
        $names = [];

        foreach ($files as $path) {
            $source = $this->withoutComments((string) file_get_contents($path));

            // 1. `labels.<name>` — a view drawing a word straight.
            // 2. `labels['<name>']` — the same read, written with a literal.
            // 3. `word('<name>')` — the store's own reader off the bundle.
            foreach ([
                '/(?<![A-Za-z0-9_$])labels\.([A-Za-z0-9_]+)/',
                '/(?<![A-Za-z0-9_$])labels\[\s*\'([A-Za-z0-9_]+)\'\s*\]/',
                '/(?<![A-Za-z0-9_$])word\(\s*\'([A-Za-z0-9_]+)\'/',
            ] as $pattern) {
                if (preg_match_all($pattern, $source, $matches) > 0) {
                    foreach ($matches[1] as $name) {
                        $names[] = $name;
                    }
                }
            }

            // 4. A quoted literal that IS a label name — a lookup table's own
            // value. See this method's docblock on why this half is generous.
            if (preg_match_all('/\'([A-Za-z0-9_]+)\'/', $source, $matches) > 0) {
                foreach ($matches[1] as $name) {
                    if (in_array($name, $known, true)) {
                        $names[] = $name;
                    }
                }
            }
        }

        $names = array_values(array_unique($names));

        $this->assertNotSame(
            [],
            $names,
            self::DIALOG_DIR . ' reads no `labels.<name>` at all, which would make both comparisons'
            . ' above pass over a box drawn with nothing.'
        );

        return $names;
    }

    /**
     * Only `labels.<name>`, and only in the box itself — the shape a TYPO
     * takes. {@see labelsReadInTheBox} for the other three and for why they
     * cannot answer this question.
     *
     * @return array<int, string>
     */
    private function labelsDrawnStraight(): array
    {
        // For its gate and its own "the box reads nothing at all" assertion —
        // this method must not pass over a directory that is not built yet.
        $this->labelsReadInTheBox();

        $files = glob(base_path(self::DIALOG_DIR) . '/*.tsx') ?: [];
        $files = array_merge($files, glob(base_path(self::DIALOG_DIR) . '/*/*.tsx') ?: []);
        $files[] = base_path(self::HOST_FILE);

        $names = [];

        foreach ($files as $path) {
            $source = $this->withoutComments((string) file_get_contents($path));

            if (preg_match_all('/(?<![A-Za-z0-9_$])labels\.([A-Za-z0-9_]+)/', $source, $matches) > 0) {
                foreach ($matches[1] as $name) {
                    $names[] = $name;
                }
            }
        }

        return array_values(array_unique($names));
    }

    private function sourceWithoutComments(string $file): string
    {
        $path = base_path($file);
        $this->assertFileExists($path, $file . ' is one of the files this test reads.');

        return $this->withoutComments((string) file_get_contents($path));
    }

    private function withoutComments(string $source): string
    {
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

        $this->fail('`QuickAddLabels` in ' . self::VIEW_FILE . ' has an unbalanced body.');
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
