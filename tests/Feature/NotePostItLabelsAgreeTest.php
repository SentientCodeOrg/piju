<?php

namespace Tests\Feature;

use App\Services\NotePostItChrome;
use Tests\TestCase;

/**
 * `NotePostItChrome::labels()`'s PHP keys and `NotePostItLabels`'s TypeScript
 * fields are one vocabulary, kept in two files by hand — and nothing else in
 * the tree compares them.
 *
 * ⚠️ THIS RISK IS NEW WITH THE POST-IT PORT. Before it,
 * `note-postit.blade.php` called `__()` inline, so there was no name to drift —
 * only a bad lang key, which `ServerTranslationsExistTest` already catches.
 * Now `NotePostItChrome::labels()` produces a plain `array<string, string>`,
 * `resources/js/web/notePostIt/chrome.ts` declares the field names as a
 * TypeScript type, and both that file and `notePostIt/index.ts` read
 * `labels.<name>` — a hand-written mirror on the PHP side that nothing keeps
 * honest. It is the sibling risk `RichEditorLabelsAgreeTest` was written for,
 * and this file follows its shape deliberately.
 *
 * ⚠️ A RENAME ON EITHER SIDE IS NOT A TYPE ERROR, IT IS THE WORD "undefined"
 * ON SCREEN. `tsc` only checks `labels.close` against the interface, which is
 * the TypeScript mirror, not the PHP source of truth — so a key renamed in
 * `labels()` alone type-checks cleanly and renders `title="undefined"` and
 * `aria-label="undefined"` in the real browser. Two of the ten are a
 * `placeholder` and an `aria-label`, which no screenshot sweep can see.
 *
 * ⚠️ AND AN `assertSame(NotePostItChrome::labels(), $payload['labels'])` WOULD
 * CATCH NONE OF IT — it compares the service to itself. `assertCount(10, …)`
 * survives any rename outright. So the third test below asserts the WORDS, in
 * English, one literal at a time: that is what fails when somebody points
 * `titleLabel` at the wrong lang key, or when a key is renamed in
 * `lang/{locale}/app.php` and the value becomes the string `app.note_title`.
 * A word edited on purpose means editing this list on purpose, which is the
 * price of the only assertion here that is not circular.
 *
 * ⚠️ WHAT THIS CANNOT SEE, AND IT IS THE REASON THE TEN ARE PROPS AT ALL: six
 * of the keys live at ROOT level in `lang/{locale}/app.php` and the browser's
 * translator only ever sees the `js` group, so asking for one of those in the
 * browser renders the key. Nothing in this repository can catch that read —
 * `TranslationsAgreeTest` compares locales against each other, not call sites
 * against groups. What this file can do is make sure the props that replaced
 * those reads arrive with the right words in them.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=npostit php vendor/bin/phpunit tests/Feature/NotePostItLabelsAgreeTest.php
 */
final class NotePostItLabelsAgreeTest extends TestCase
{
    private const CHROME_FILE = 'resources/js/web/notePostIt/chrome.ts';

    private const MODULE_FILE = 'resources/js/web/notePostIt/index.ts';

    /**
     * The ten words, in English, as `lang/en/app.php` holds them today.
     *
     * ⚠️ WRITTEN OUT RATHER THAN RESOLVED. Reading them back through `__()`
     * here would compare the service to itself and pass over every rename this
     * test exists to catch.
     */
    private const ENGLISH = [
        'rename' => 'Rename this note',
        'titlePlaceholder' => 'What is this about?',
        'titleLabel' => 'Title',
        'open' => 'Open note',
        'shade' => 'Roll up to the title bar',
        'unshade' => 'Unroll',
        'close' => 'Close this note',
        'bodyPlaceholder' => 'Write what the team needs to know. Type / for headings, lists and more.',
        'bodyLabel' => 'Note',
        'readOnly' => 'You can read this space, so you can read its notes. Writing one needs edit rights on the space.',
        'colourButton' => 'Note colour',
        'colourYellow' => 'Yellow',
        'colourPink' => 'Pink',
        'colourBlue' => 'Blue',
        'colourGreen' => 'Green',
        'colourOrange' => 'Orange',
        'colourLilac' => 'Lilac',
        'colourDefault' => 'Default (Yellow)',
    ];

    public function test_every_label_php_produces_is_declared_in_the_ts_interface(): void
    {
        $phpKeys = array_keys(NotePostItChrome::labels());
        $tsKeys = $this->declaredLabelFields();

        $sortedPhp = $phpKeys;
        $sortedTs = $tsKeys;
        sort($sortedPhp);
        sort($sortedTs);

        $onlyInPhp = array_values(array_diff($phpKeys, $tsKeys));
        $onlyInTs = array_values(array_diff($tsKeys, $phpKeys));

        $this->assertSame($sortedTs, $sortedPhp, sprintf(
            "NotePostItChrome::labels() (%s) and the NotePostItLabels interface (%s) have drifted.\n"
            . "Only in labels(): %s\n"
            . "Only in the TS interface: %s\n"
            . 'Whichever side changed last, bring the other one to match. The builder reads'
            . ' `labels.<name>`, so a name only one side has renders literally as the word'
            . ' "undefined" — including in a `placeholder` and two `aria-label`s, which nothing'
            . ' else here could show you.',
            'app/Services/NotePostItChrome.php',
            self::CHROME_FILE,
            $onlyInPhp === [] ? '(none)' : implode(', ', $onlyInPhp),
            $onlyInTs === [] ? '(none)' : implode(', ', $onlyInTs)
        ));
    }

    public function test_every_label_the_browser_asks_for_is_produced_by_php(): void
    {
        $phpKeys = array_keys(NotePostItChrome::labels());
        $used = $this->labelsReadInTheBrowser();

        $missing = array_values(array_diff($used, $phpKeys));

        $this->assertSame([], $missing, sprintf(
            '%s and %s read labels.%s, which NotePostItChrome::labels() (%s) does not produce.'
            . ' Add the key there (and to the NotePostItLabels interface), or fix the typo — a'
            . ' missing key renders as the literal word "undefined".',
            self::CHROME_FILE,
            self::MODULE_FILE,
            implode(', labels.', $missing),
            'app/Services/NotePostItChrome.php'
        ));
    }

    /**
     * ⚠️ THE OTHER DIRECTION, WHICH IS NOT THE SAME QUESTION. A word the server
     * resolves and ships that nothing in the browser ever reads is a control
     * that quietly stopped being drawn — the read-only sentence, or the word the
     * shade button takes once it has been pressed. Both of those are invisible
     * in a screenshot of a fresh panel.
     */
    public function test_every_word_php_ships_is_actually_drawn(): void
    {
        $phpKeys = array_keys(NotePostItChrome::labels());
        $used = $this->labelsReadInTheBrowser();

        $unread = array_values(array_diff($phpKeys, $used));

        $this->assertSame([], $unread, sprintf(
            'NotePostItChrome::labels() ships %s, which neither %s nor %s reads. Either the'
            . ' control that said it stopped being drawn, or the word is dead and should go'
            . ' from the service and the interface together.',
            implode(', ', $unread),
            self::CHROME_FILE,
            self::MODULE_FILE
        ));
    }

    /**
     * ⚠️ THE ONE ASSERTION HERE THAT IS NOT CIRCULAR. See this class's docblock.
     */
    public function test_each_label_carries_the_word_and_not_the_key(): void
    {
        $this->app->setLocale('en');

        $labels = NotePostItChrome::labels();

        foreach (self::ENGLISH as $name => $word) {
            $this->assertArrayHasKey($name, $labels, sprintf(
                'NotePostItChrome::labels() no longer produces `%s`.',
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
            'NotePostItChrome::labels() and this test\'s English table name different words, or'
            . ' name them in a different order. A word added to the service belongs here too, or'
            . ' it is the one word in the bundle nothing ever checked.'
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // Reading the TypeScript. Not a parser — a reader of one interface's
    // property names and of one property-access shape, in files this
    // repository writes. Copied from RichEditorLabelsAgreeTest, which copied
    // it from MineWirePropsContractTest; that file's own docblock explains why
    // a copy is preferred to a shared helper here.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * @return array<int, string>
     */
    private function declaredLabelFields(): array
    {
        $source = $this->sourceWithoutComments(self::CHROME_FILE);

        $found = preg_match(
            '/\bexport\s+interface\s+NotePostItLabels\s*\{/',
            $source,
            $match,
            PREG_OFFSET_CAPTURE
        );

        $this->assertSame(
            1,
            $found,
            '`export interface NotePostItLabels` is not in ' . self::CHROME_FILE . '. This test'
            . ' names it, so either it was renamed there and not here, or it was deleted while'
            . ' NotePostItChrome still carries the shape.'
        );

        $open = $match[0][1] + strlen($match[0][0]) - 1;
        $body = $this->braced($source, $open);

        $fields = [];

        foreach ($this->topLevelSegments($body) as $segment) {
            // ⚠️ `\??` BEFORE THE COLON — the eight colour-picker fields are
            // OPTIONAL on the TS side for the desktop's sake (`NotePostItLabels`'s
            // own docblock), and an optional field's `?` sat between the name
            // and the colon this pattern used to require immediately.
            if (preg_match('/^\s*([A-Za-z_][A-Za-z0-9_]*)\??\s*:/', $segment, $property) === 1) {
                $fields[] = $property[1];
            }
        }

        $fields = array_values(array_unique($fields));

        $this->assertNotSame(
            [],
            $fields,
            '`NotePostItLabels` in ' . self::CHROME_FILE . ' parsed to no fields at all, which'
            . ' would make the comparison above pass for the wrong reason.'
        );

        return $fields;
    }

    /**
     * Every `labels.<name>` the two browser files read.
     *
     * ⚠️ A SOURCE SCAN, AND THE SPELLING IS WHY IT IS SAFE. The only other
     * things named `labels` in those files are `card.labels`, `answer.labels`
     * and `rich.labels`, none of which is followed by a property access, and
     * `richLabels`/`NotePostItLabels`/`RichEditorLabels`, which the lowercase
     * `l` and the word boundary below both refuse.
     *
     * @return array<int, string>
     */
    private function labelsReadInTheBrowser(): array
    {
        $names = [];

        foreach ([self::CHROME_FILE, self::MODULE_FILE] as $file) {
            $source = $this->sourceWithoutComments($file);

            if (preg_match_all('/(?<![A-Za-z0-9_$])labels\.([A-Za-z0-9_]+)/', $source, $matches) > 0) {
                foreach ($matches[1] as $name) {
                    $names[] = $name;
                }
            }
        }

        $names = array_values(array_unique($names));

        $this->assertNotSame(
            [],
            $names,
            self::CHROME_FILE . ' and ' . self::MODULE_FILE . " read no `labels.<name>` at all,"
            . ' which would make both comparisons above pass over a panel drawn with nothing.'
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

        $this->fail('`NotePostItLabels` in ' . self::CHROME_FILE . ' has an unbalanced body.');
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
