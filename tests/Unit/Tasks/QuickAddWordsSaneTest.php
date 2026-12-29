<?php

namespace Tests\Unit\Tasks;

use PHPUnit\Framework\TestCase;

/**
 * Every locale's `quick_add_words`, read off the lang files themselves.
 *
 * ⚠️ NO OTHER SUITE LOOKS INSIDE THE TABLE. `TasksTranslationsTest` compares
 * key sets, and a machine translation passed it for months with Japanese
 * "today" spelt "updated today" — a word the parser then cut out of titles.
 * So: every locale carries every key; the twelve locales whose grammar defeats
 * a word-boundary phrase table (decision 17) carry only `''`; and no spelling
 * answers to two keys in one locale, because parse.ts reads the first rule to
 * claim it and the other silently never fires.
 *
 * Case is not compared: the parser lower-cases (`spellings()` in parse.ts).
 *
 * Boots nothing: the question is what the files say.
 */
class QuickAddWordsSaneTest extends TestCase
{
    /** parse.ts's own key list, in its order. */
    private const KEYS = [
        'today', 'tomorrow', 'yesterday', 'tonight', 'weekend', 'next', 'this', 'in',
        'article', 'day', 'week', 'month', 'year', 'at', 'every', 'weekday', 'and',
        'after_tomorrow', 'hour', 'minute', 'for', 'morning', 'noon', 'afternoon',
        'evening', 'end_of_month', 'remind', 'before',
    ];

    /** Case endings, agglutination or no spaces: Intl names, clocks and sigils only. */
    private const EMPTIED = ['pl', 'el', 'bg', 'fi', 'cs', 'sk', 'hu', 'uk', 'tr', 'ja', 'ko', 'zh-Hans'];

    /**
     * Spellings allowed to serve two keys, and which two.
     *
     * ⚠️ ITALIAN `ore` IS BOTH: "ore 10" is a clock and "tra 2 ore" a count of
     * hours. parse.ts reads the count first (`soonAt()`), so both parse — the
     * case is pinned in tests/js/tasks-quick-add-parse.test.mjs.
     */
    private const ALLOWED = ['it' => ['ore' => ['at', 'hour']]];

    /** @return array<string, array<string, string>> */
    private function tables(): array
    {
        $tables = [];

        foreach (glob(dirname(__DIR__, 3) . '/lang/*/app.php') as $file) {
            $tables[basename(dirname($file))] = (require $file)['quick_add_words'] ?? [];
        }

        $this->assertCount(25, $tables, 'A locale was added or lost: decide which kind it is.');

        return $tables;
    }

    public function test_every_locale_carries_every_key_as_a_string(): void
    {
        foreach ($this->tables() as $locale => $words) {
            $this->assertSame(self::KEYS, array_keys($words), $locale . ' does not carry parse.ts\'s keys in order.');

            foreach ($words as $key => $spelling) {
                $this->assertIsString($spelling, "{$locale}.{$key}");
            }
        }
    }

    public function test_the_emptied_locales_carry_only_empty_strings(): void
    {
        $tables = $this->tables();

        foreach (self::EMPTIED as $locale) {
            $this->assertArrayHasKey($locale, $tables);
            $this->assertSame(array_fill_keys(self::KEYS, ''), $tables[$locale], $locale . ' must stay emptied, never absent.');
        }

        foreach (array_diff(array_keys($tables), self::EMPTIED) as $locale) {
            $this->assertNotSame('', $tables[$locale]['today'], $locale . ' is hand-written: it may not be empty.');
        }
    }

    public function test_no_spelling_serves_two_keys_beyond_the_allowed_list(): void
    {
        foreach ($this->tables() as $locale => $words) {
            $owners = [];

            foreach ($words as $key => $spelling) {
                foreach (explode('|', $spelling) as $one) {
                    $one = mb_strtolower(trim($one));

                    if ($one !== '') {
                        $owners[$one][$key] = true;
                    }
                }
            }

            foreach ($owners as $one => $keys) {
                $keys = array_keys($keys);

                if (count($keys) > 1) {
                    $this->assertSame(
                        self::ALLOWED[$locale][$one] ?? null,
                        $keys,
                        sprintf('%s: "%s" answers to %s.', $locale, $one, implode(' and ', $keys))
                    );
                }
            }
        }
    }
}
