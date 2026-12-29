<?php

namespace Tests\Unit\Tasks;

use App\Services\RailLayout;
use PHPUnit\Framework\TestCase;

/**
 * `tests/fixtures/rail-layout-cases.json` read by BOTH implementations of the
 * one rule that turns a saved sidebar layout into what the rail draws —
 * `packages/core`'s `view/__tests__/railLayout.test.ts` reads the same file for
 * TypeScript. Agreement case by case is the parity proof.
 *
 * ⚠️ NO CONTAINER: {@see RailLayout::arrange()} is pure, and so is
 * {@see RailLayout::movable()} (it reads `TasksNavigation`'s static table).
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Unit/Tasks/RailLayoutFixtureTest.php
 */
final class RailLayoutFixtureTest extends TestCase
{
    /** @return array<string, array{0: array<string, mixed>}> */
    public static function cases(): array
    {
        $decoded = json_decode((string) file_get_contents(dirname(__DIR__, 3) . '/tests/fixtures/rail-layout-cases.json'), true);
        $cases = [];

        foreach (is_array($decoded) ? $decoded : [] as $case) {
            $cases[$case['name']] = [$case];
        }

        return $cases;
    }

    /** @param array<string, mixed> $case */
    #[\PHPUnit\Framework\Attributes\DataProvider('cases')]
    public function test_arrange_agrees_with_the_fixture(array $case): void
    {
        $this->assertSame(
            ['top' => $case['top'], 'more' => $case['more']],
            RailLayout::arrange($case['saved'], $case['present'])
        );
    }

    public function test_the_fixture_is_not_empty(): void
    {
        $this->assertGreaterThanOrEqual(10, count(self::cases()));
    }

    public function test_the_movable_rows_are_the_primary_ones_less_the_fixed_three_in_table_order(): void
    {
        $this->assertSame(['notes', 'spaces', 'plan', 'focus', 'habits', 'trash'], RailLayout::movable());
        $this->assertSame(['search', 'home', 'mine'], RailLayout::FIXED);
    }
}
