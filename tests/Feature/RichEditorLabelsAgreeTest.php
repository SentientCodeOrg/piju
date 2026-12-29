<?php

namespace Tests\Feature;

use App\Services\RichEditorChrome;
use Tests\TestCase;

/**
 * `RichEditorChrome::labels()`'s PHP keys and `RichEditorLabels`'s TypeScript
 * fields are one vocabulary, kept in two files by hand — and nothing else in
 * the tree compares them.
 *
 * ⚠️ THIS RISK IS NEW WITH `e67ddb8c`. Before that commit
 * `rich-editor.blade.php` called `__()` inline, so there was no name to drift
 * — only a bad lang key, which `ServerTranslationsExistTest` already catches.
 * Now `RichEditorChrome::labels()` (`app/Services/RichEditorChrome.php`)
 * produces a plain `array<string, string>`, `richEditorSpec.ts` declares the
 * field names as a TypeScript type, and `resources/js/web/rich/chrome.ts:459`
 * reads `labels[item.label]` — a hand-written mirror on the PHP side that
 * nothing keeps honest.
 *
 * ⚠️ A RENAME ON EITHER SIDE IS NOT A TYPE ERROR, IT IS THE WORD "undefined"
 * ON SCREEN. `tsc` only checks `labels[item.label]` against the interface,
 * which is the TypeScript mirror, not the PHP source of truth — so a key
 * renamed in `labels()` alone type-checks cleanly and renders
 * `aria-label="undefined"` and `data-insert-label="undefined"` in the real
 * browser. The second one is the sharper failure: the `/` menu matches a
 * typed query against `data-insert-label`, lowercased, so `/task` would then
 * match nothing at all.
 *
 * ⚠️ `DrawerPermissionPayloadTest::test_the_payload_carries_the_editors_words
 * _once_for_every_box()` DOES NOT CATCH THIS. `assertSame(RichEditorChrome::
 * labels(), $payload['rich_editor']['labels'])` compares the service to
 * itself — a tautology, since both sides call the same method. Its
 * `assertCount(40, …)` survives a rename outright (the count does not
 * change), and its per-key loop only proves each VALUE is a non-empty,
 * non-`app.`-prefixed string — a renamed key's value is a perfectly good
 * word. Nothing there reads a key NAME against anything outside the payload.
 *
 * ⚠️ SO THIS READS THE TYPESCRIPT, the way `BrowserTranslationsTest`,
 * `TierAStaysPortableTest` and `MineWirePropsContractTest`/
 * `BoardWirePropsContractTest` all do: it is not a TypeScript parser, only a
 * reader of one interface's property names in a file this repository writes,
 * and it fails loudly rather than silently returning nothing when it cannot
 * find what it was asked for. The brace/segment matching below is copied
 * (not extracted) from `MineWirePropsContractTest::declared()` — that file's
 * own docblock explains why a copy is preferred to a shared helper here.
 *
 * ⚠️ AND IT ALSO CHECKS `chrome.ts`'S OWN TABLES, NOT JUST THE INTERFACE.
 * `FORMATS`/`INSERTS`' `label: 'xxx'` entries are typed `keyof
 * RichEditorLabels`, so `tsc` already refuses one that is not a field of the
 * interface — but the interface can still name a field `labels()` never
 * produces. {@see self::test_every_label_chrome_ts_asks_for_is_produced_by_php()}
 * closes that second gap by checking PHP's OWN key set, not the mirror.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=revfix php vendor/bin/phpunit tests/Feature/RichEditorLabelsAgreeTest.php
 */
final class RichEditorLabelsAgreeTest extends TestCase
{
    private const SPEC_FILE = 'packages/ui/components/app/richEditorSpec.ts';

    private const CHROME_FILE = 'resources/js/web/rich/chrome.ts';

    public function test_every_label_php_produces_is_declared_in_the_ts_interface(): void
    {
        $phpKeys = array_keys(RichEditorChrome::labels());
        $tsKeys = $this->declaredLabelFields();

        $sortedPhp = $phpKeys;
        $sortedTs = $tsKeys;
        sort($sortedPhp);
        sort($sortedTs);

        $onlyInPhp = array_values(array_diff($phpKeys, $tsKeys));
        $onlyInTs = array_values(array_diff($tsKeys, $phpKeys));

        $this->assertSame($sortedTs, $sortedPhp, sprintf(
            "RichEditorChrome::labels() (%s) and the RichEditorLabels interface (%s) have drifted.\n"
            . "Only in labels(): %s\n"
            . "Only in the TS interface: %s\n"
            . 'Whichever side changed last, bring the other one to match. chrome.ts reads'
            . ' `labels[item.label]`, so a name only one side has renders literally as the word'
            . ' "undefined" — including in `data-insert-label`, which a typed `/query` is matched'
            . ' against.',
            'app/Services/RichEditorChrome.php',
            self::SPEC_FILE,
            $onlyInPhp === [] ? '(none)' : implode(', ', $onlyInPhp),
            $onlyInTs === [] ? '(none)' : implode(', ', $onlyInTs)
        ));
    }

    public function test_every_label_chrome_ts_asks_for_is_produced_by_php(): void
    {
        $phpKeys = array_keys(RichEditorChrome::labels());
        $used = $this->labelsReferencedInChrome();

        $missing = array_values(array_diff($used, $phpKeys));

        $this->assertSame([], $missing, sprintf(
            "%s's FORMATS/INSERTS tables ask labels[…] for %s, which RichEditorChrome::labels() (%s)"
            . ' does not produce. Add the key there (and to the RichEditorLabels interface in %s), or'
            . ' fix the typo in chrome.ts — a missing key renders as the literal word "undefined".',
            self::CHROME_FILE,
            implode(', ', $missing),
            'app/Services/RichEditorChrome.php',
            self::SPEC_FILE
        ));
    }

    // ─────────────────────────────────────────────────────────────────────
    // Reading richEditorSpec.ts. Not a TypeScript parser — it reads the
    // property NAMES of one interface, in a file this repository writes.
    // Copied from MineWirePropsContractTest::declared()/braced()/
    // topLevelSegments(), simplified for an interface with no `extends` and
    // no optional (`?`) fields — RichEditorLabels has neither.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * @return array<int, string>
     */
    private function declaredLabelFields(): array
    {
        $path = base_path(self::SPEC_FILE);
        $this->assertFileExists($path, self::SPEC_FILE . ' is what this test compares RichEditorChrome::labels() against.');

        $source = (string) file_get_contents($path);
        $source = (string) preg_replace('#/\*.*?\*/#s', '', $source);
        $source = (string) preg_replace('#//[^\n]*#', '', $source);

        $found = preg_match(
            '/\bexport\s+interface\s+RichEditorLabels\s*\{/',
            $source,
            $match,
            PREG_OFFSET_CAPTURE
        );

        $this->assertSame(
            1,
            $found,
            '`export interface RichEditorLabels` is not in ' . self::SPEC_FILE . '. This test names it,'
            . ' so either it was renamed there and not here, or it was deleted while RichEditorChrome'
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
            '`RichEditorLabels` in ' . self::SPEC_FILE . ' parsed to no fields at all, which would'
            . ' make the comparison above pass for the wrong reason.'
        );

        return $fields;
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

        $this->fail('`RichEditorLabels` in ' . self::SPEC_FILE . ' has an unbalanced body.');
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

    // ─────────────────────────────────────────────────────────────────────
    // Reading chrome.ts's FORMATS/INSERTS tables.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * Every `label: 'xxx'` value `chrome.ts` writes — deliberately a source
     * scan over the whole file rather than isolated to `FORMATS`/`INSERTS`,
     * because the pattern (a quoted string literal after `label:`) matches
     * nowhere else in the file: `RichFormat`/`RichInsert`'s own field is
     * `label: keyof RichEditorLabels`, unquoted, and `named()`'s parameter is
     * `label: string`, also unquoted.
     *
     * @return array<int, string>
     */
    private function labelsReferencedInChrome(): array
    {
        $path = base_path(self::CHROME_FILE);
        $this->assertFileExists($path, self::CHROME_FILE . ' is what this test reads FORMATS/INSERTS from.');

        $source = (string) file_get_contents($path);
        $source = (string) preg_replace('#/\*.*?\*/#s', '', $source);
        $source = (string) preg_replace('#//[^\n]*#', '', $source);

        $found = preg_match_all("/label:\\s*'([a-zA-Z0-9]+)'/", $source, $matches);

        $this->assertNotSame(
            0,
            $found,
            self::CHROME_FILE . " has no `label: '…'` entries at all, which would make the check above"
            . ' pass for the wrong reason.'
        );

        return array_values(array_unique($matches[1]));
    }
}
