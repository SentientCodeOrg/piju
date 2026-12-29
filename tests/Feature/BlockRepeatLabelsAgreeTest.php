<?php

namespace Tests\Feature;

use App\Services\BlockRepeatChrome;
use Tests\TestCase;

/**
 * `BlockRepeatChrome::labels()`'s PHP keys and `BlockRepeatLabels`'s
 * TypeScript fields are one vocabulary, kept in two files by hand — and
 * nothing else in the tree compares them. `NotePostItLabelsAgreeTest` is
 * this file's own template, copied field for field; read its docblock first
 * for the reasoning this file restates rather than repeats.
 *
 * ⚠️ A RENAME ON EITHER SIDE IS NOT A TYPE ERROR, IT IS THE WORD "undefined"
 * ON SCREEN. `tsc` only checks `props.labels.repeatEvery` against the
 * `BlockRepeatLabels` interface, which is the TypeScript mirror, not the PHP
 * source of truth — so a key renamed in `labels()` alone type-checks cleanly
 * and renders `undefined` as the frequency `<select>`'s own caption, or as
 * the interval field's label, in the real browser.
 *
 * ⚠️ AND AN `assertSame(BlockRepeatChrome::labels(), …)` WOULD CATCH NONE OF
 * IT — it would compare the service to itself. `assertCount(9, …)` survives
 * any rename outright. So the third test below asserts the WORDS, in
 * English, one literal at a time — `NotePostItLabelsAgreeTest`'s own
 * argument, restated: that is what fails when somebody points `repeatEvery`
 * at the wrong lang key, or when a key is renamed in `lang/en/app.php` and
 * the value becomes the literal string `app.repeat_every`.
 *
 * ⚠️ WHAT THIS CANNOT SEE, AND IT IS THE REASON FOUR OF THE NINE ARE PROPS
 * AT ALL: `repeat_every`, `repeat_on_days`, `repeat_ends_on` and
 * `repeat_ends_never` live at ROOT level in `lang/{locale}/app.php`, and the
 * browser's translator only ever sees the `js` group, so asking for one of
 * those in the browser renders the key. Nothing in this repository can catch
 * that read — `TranslationsAgreeTest` compares locales against each other,
 * not call sites against groups. What this file can do is make sure the
 * props that replaced those reads arrive with the right words in them.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=u3 php vendor/bin/phpunit tests/Feature/BlockRepeatLabelsAgreeTest.php
 */
final class BlockRepeatLabelsAgreeTest extends TestCase
{
    private const SPEC_FILE = 'packages/ui/components/app/blockRepeatSpec.ts';

    private const DIALOG_FILE = 'packages/ui/components/app/BlockRepeatDialog.tsx';

    private const HOST_FILE = 'resources/js/web/chrome/BlockRepeatDialogHost.tsx';

    /**
     * The nine words, in English, as `lang/en/app.php` holds them today.
     *
     * ⚠️ WRITTEN OUT RATHER THAN RESOLVED. Reading them back through `__()`
     * here would compare the service to itself and pass over every rename
     * this test exists to catch.
     */
    private const ENGLISH = [
        'repeat' => 'Repeat',
        'repeatDaily' => 'Every day',
        'repeatWeekly' => 'Every week',
        'repeatMonthly' => 'Every month',
        'repeatYearly' => 'Every year',
        'repeatEvery' => 'Every',
        'repeatOnDays' => 'On these days',
        'repeatEndsOn' => 'Until',
        'repeatEndsNever' => 'Never',
    ];

    public function test_every_label_php_produces_is_declared_in_the_ts_interface(): void
    {
        $phpKeys = array_keys(BlockRepeatChrome::labels());
        $tsKeys = $this->declaredLabelFields();

        $sortedPhp = $phpKeys;
        $sortedTs = $tsKeys;
        sort($sortedPhp);
        sort($sortedTs);

        $onlyInPhp = array_values(array_diff($phpKeys, $tsKeys));
        $onlyInTs = array_values(array_diff($tsKeys, $phpKeys));

        $this->assertSame($sortedTs, $sortedPhp, sprintf(
            "BlockRepeatChrome::labels() (%s) and the BlockRepeatLabels interface (%s) have drifted.\n"
            . "Only in labels(): %s\n"
            . "Only in the TS interface: %s\n"
            . 'Whichever side changed last, bring the other one to match. BlockRepeatDialog.tsx reads'
            . ' `labels.<name>`, so a name only one side has renders literally as the word'
            . ' "undefined" on the frequency, interval and date fields.',
            'app/Services/BlockRepeatChrome.php',
            self::SPEC_FILE,
            $onlyInPhp === [] ? '(none)' : implode(', ', $onlyInPhp),
            $onlyInTs === [] ? '(none)' : implode(', ', $onlyInTs)
        ));
    }

    public function test_every_label_the_dialog_reads_is_produced_by_php(): void
    {
        $phpKeys = array_keys(BlockRepeatChrome::labels());
        $used = $this->labelsReadInTheDialog();

        $missing = array_values(array_diff($used, $phpKeys));

        $this->assertSame([], $missing, sprintf(
            '%s reads labels.%s, which BlockRepeatChrome::labels() (%s) does not produce. Add the'
            . ' key there (and to the BlockRepeatLabels interface in %s), or fix the typo — a missing'
            . ' key renders as the literal word "undefined".',
            self::DIALOG_FILE,
            implode(', labels.', $missing),
            'app/Services/BlockRepeatChrome.php',
            self::SPEC_FILE
        ));
    }

    /**
     * ⚠️ THE OTHER DIRECTION, WHICH IS NOT THE SAME QUESTION. A word the
     * server resolves and ships that the dialog never reads is a field that
     * quietly stopped being drawn — invisible in a screenshot of a freshly
     * opened window if the field itself still renders something, just not
     * this word.
     */
    public function test_every_word_php_ships_is_actually_drawn(): void
    {
        $phpKeys = array_keys(BlockRepeatChrome::labels());
        $used = $this->labelsReadInTheDialog();

        $unread = array_values(array_diff($phpKeys, $used));

        $this->assertSame([], $unread, sprintf(
            'BlockRepeatChrome::labels() ships %s, which %s never reads. Either the field that said'
            . ' it stopped being drawn, or the word is dead and should go from the service and the'
            . ' interface together.',
            implode(', ', $unread),
            self::DIALOG_FILE
        ));
    }

    /**
     * ⚠️ THE ONE ASSERTION HERE THAT IS NOT CIRCULAR. See this class's own
     * docblock.
     */
    public function test_each_label_carries_the_word_and_not_the_key(): void
    {
        $this->app->setLocale('en');

        $labels = BlockRepeatChrome::labels();

        foreach (self::ENGLISH as $name => $word) {
            $this->assertArrayHasKey($name, $labels, sprintf(
                'BlockRepeatChrome::labels() no longer produces `%s`.',
                $name
            ));
            $this->assertSame($word, $labels[$name], sprintf(
                '`%s` should resolve to "%s" and resolves to "%s". Either it now points at a'
                . ' different lang key, or the key it points at was renamed in lang/en/app.php'
                . ' (in which case the value above is the key itself and every locale shows it'
                . ' on screen), or the English wording changed on purpose — in which case change'
                . ' it here too.',
                $name,
                $word,
                $labels[$name]
            ));
        }

        $this->assertSame(
            array_keys(self::ENGLISH),
            array_keys($labels),
            'BlockRepeatChrome::labels() and this test\'s English table name different words, or'
            . ' name them in a different order. A word added to the service belongs here too, or'
            . ' it is the one word in the bundle nothing ever checked.'
        );

        $this->assertCount(9, $labels, 'BlockRepeatChrome::labels() should carry exactly the nine words this class\'s own docblock names.');
    }

    /**
     * ⚠️ THE THIRD LEG OF THE STRINGS ARGUMENT — a raw source scan, deliberately,
     * of the HOST rather than the dialog. `BlockRepeatDialog.tsx` (Tier A) has
     * no translator to call in the first place; what this catches is
     * `BlockRepeatDialogHost.tsx` reaching for `t('repeat_ends_never')` (or
     * any of the other eight) INSTEAD OF passing the `labels` prop through.
     * Four of the nine are root-only — a `t()` call for one of those would
     * render the literal lang key in the browser, in every locale, which is
     * exactly what this class's own docblock refuses.
     */
    public function test_the_host_never_reads_any_of_the_nine_labels_through_t(): void
    {
        $path = base_path(self::HOST_FILE);
        $this->assertFileExists($path, self::HOST_FILE . ' is the one file this test reads.');

        $source = (string) file_get_contents($path);

        foreach (array_keys(BlockRepeatChrome::labels()) as $name) {
            // The lang key each label is named after — `repeatOnDays` ->
            // `repeat_on_days` — is the string a `t()` call would actually
            // carry; the PHP key itself never appears as a t() argument.
            $langKey = strtolower((string) preg_replace('/(?<!^)[A-Z]/', '_$0', $name));

            $this->assertDoesNotMatchRegularExpression(
                '/\bt\(\s*[\'"]' . preg_quote($langKey, '/') . '[\'"]/',
                $source,
                sprintf(
                    '%s calls t(\'%s\'). All nine of BlockRepeatChrome::labels() must arrive as the'
                    . ' `labels` prop, never through the browser translator — four of the nine are'
                    . ' ROOT-ONLY keys `PijuT` cannot reach at all, and the other five would drift the'
                    . ' moment one of the two copies changes without the other.',
                    self::HOST_FILE,
                    $langKey
                )
            );
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    // Reading the TypeScript. Not a parser — a reader of one interface's
    // property names and of one property-access shape, in files this
    // repository writes. Copied from NotePostItLabelsAgreeTest, which
    // copied it from RichEditorLabelsAgreeTest/MineWirePropsContractTest;
    // those files' own docblocks explain why a copy is preferred to a
    // shared helper here.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * @return array<int, string>
     */
    private function declaredLabelFields(): array
    {
        $source = $this->sourceWithoutComments(self::SPEC_FILE);

        $found = preg_match(
            '/\bexport\s+interface\s+BlockRepeatLabels\s*\{/',
            $source,
            $match,
            PREG_OFFSET_CAPTURE
        );

        $this->assertSame(
            1,
            $found,
            '`export interface BlockRepeatLabels` is not in ' . self::SPEC_FILE . '. This test names'
            . ' it, so either it was renamed there and not here, or it was deleted while'
            . ' BlockRepeatChrome still carries the shape.'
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
            '`BlockRepeatLabels` in ' . self::SPEC_FILE . ' parsed to no fields at all, which would'
            . ' make the comparison above pass for the wrong reason.'
        );

        return $fields;
    }

    /**
     * Every `labels.<name>` (or `props.labels.<name>`) `BlockRepeatDialog.tsx` reads.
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

        $names = array_values(array_unique($names));

        $this->assertNotSame(
            [],
            $names,
            self::DIALOG_FILE . " reads no `labels.<name>` at all, which would make both comparisons"
            . ' above pass over a dialog drawn with nothing.'
        );

        return $names;
    }

    private function sourceWithoutComments(string $file): string
    {
        $path = base_path($file);
        $this->assertFileExists($path, $file . ' is one of the two files this test reads.');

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

        $this->fail('`BlockRepeatLabels` in ' . self::SPEC_FILE . ' has an unbalanced body.');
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
