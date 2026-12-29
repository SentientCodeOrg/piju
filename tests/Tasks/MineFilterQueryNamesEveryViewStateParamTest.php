<?php

namespace Tests\Tasks;

use App\Services\ViewState;
use Tests\TestCase;

/**
 * `resources/js/web/app/mine/mineFilterQuery.ts`'s own `VIEW_STATE_PARAMS`
 * against `App\Services\ViewState::PARAMS` — the same pairing
 * {@see \Tests\Tasks\ViewStateTest::test_every_filter_spacefilters_carries_is_one_this_class_remembers()}
 * keeps between `ViewState` and `SpaceFilters`, one layer further out: the
 * TypeScript module that decides `reset=1` for a picker-owned press has to
 * know the identical 17 names PHP does, or the two silently drift the way
 * `ViewState.php`'s own class docblock warns a forgotten one would — "a
 * filter added there and not here is one that is silently never remembered".
 *
 * ⚠️ NOT A TYPESCRIPT PARSER — `MineWirePropsContractTest`'s own note,
 * restated for a flat array rather than an interface: this reads the
 * declared literal out of a file this repository writes, by a regex tied to
 * the exact shape `mineFilterQuery.ts` declares it in
 * (`export const VIEW_STATE_PARAMS: readonly string[] = […]`), and fails
 * loudly — never silently checking nothing — if that shape moves.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/MineFilterQueryNamesEveryViewStateParamTest.php
 */
final class MineFilterQueryNamesEveryViewStateParamTest extends TestCase
{
    private const TS_FILE = 'resources/js/web/app/mine/mineFilterQuery.ts';

    public function test_the_ts_module_names_exactly_viewstate_params(): void
    {
        $declared = $this->declaredParams();

        $this->assertNotEmpty(
            $declared,
            self::TS_FILE . ' does not declare a readable `VIEW_STATE_PARAMS` array — '
            . 'either the export was renamed, or its shape no longer matches this test\'s own regex.'
        );

        $missing = array_values(array_diff(ViewState::PARAMS, $declared));
        $extra = array_values(array_diff($declared, ViewState::PARAMS));

        $this->assertSame(
            [],
            $missing,
            'ViewState::PARAMS names ' . implode(', ', $missing) . ' that '
            . self::TS_FILE . "'s own VIEW_STATE_PARAMS does not — add it there, or a filter clear built from "
            . 'that list will never say `reset=1` when it should.'
        );

        $this->assertSame(
            [],
            $extra,
            self::TS_FILE . "'s own VIEW_STATE_PARAMS names " . implode(', ', $extra)
            . ' that ViewState::PARAMS does not — either ViewState.php is missing a param, or the TS list is stale.'
        );
    }

    /**
     * Order matters to neither side (`ViewState::isExplicit()` only tests
     * membership), so this test compares as sets — but the exact SPELLING
     * has to round-trip, which is what a plain `array_diff` over the parsed
     * strings proves.
     *
     * @return array<int, string>
     */
    private function declaredParams(): array
    {
        $path = base_path(self::TS_FILE);

        $this->assertFileExists($path, self::TS_FILE . ' is missing — Batch 0 was meant to write it.');

        $source = (string) file_get_contents($path);

        $found = preg_match(
            '/export\s+const\s+VIEW_STATE_PARAMS\s*:\s*readonly\s+string\[\]\s*=\s*\[(.*?)\];/s',
            $source,
            $match
        );

        if ($found !== 1) {
            return [];
        }

        preg_match_all('/[\'"]([a-zA-Z0-9_]+)[\'"]/', $match[1], $names);

        return $names[1];
    }
}
