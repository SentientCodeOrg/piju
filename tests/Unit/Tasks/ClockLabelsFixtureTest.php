<?php

namespace Tests\Unit\Tasks;

use App\Services\RegionPreference;
use App\Support\Formatter;
use PHPUnit\Framework\TestCase;
use ReflectionMethod;

/**
 * `tests/fixtures/clock-labels.json` read by BOTH implementations —
 * `packages/core`'s `when/__tests__/format.test.ts` reads the same file for
 * TS. This is the PHP half P3 of
 * dev-docs/2026-09-25-week-start-and-time-format.md adds: proof that
 * {@see RegionPreference::resolveClock()} and {@see Formatter}'s clock
 * drawing agree with the fixture case by case, rather than each side simply
 * asserting its own behaviour is its own behaviour.
 *
 * ⚠️ NO CONTAINER, DELIBERATELY. `Formatter::clock()`/`clockFor()` resolve a
 * reader or a locale through `auth()`/`app()`, which this bare
 * `PHPUnit\Framework\TestCase` has neither of. The fixture's `labels` and
 * `hours` cases are already resolved to a bare `clock` (`24h`/`12h`), not a
 * `format`/`locale` pair, so this reaches the PURE half of each drawing
 * directly: `Formatter::hourWith()` (public) and `Formatter`'s private
 * `formatClock()`, reflected into for the same reason
 * {@see \Tests\Tasks\ReaderZoneStampsTest} reflects into a protected trait
 * method rather than duplicating its body.
 *
 * Run with:
 *   php vendor/bin/phpunit tests/Unit/Tasks/ClockLabelsFixtureTest.php
 */
final class ClockLabelsFixtureTest extends TestCase
{
    /** @return array<string, mixed> */
    private static function fixture(): array
    {
        $path = dirname(__DIR__, 3) . '/tests/fixtures/clock-labels.json';
        $decoded = json_decode((string) file_get_contents($path), true);

        return is_array($decoded) ? $decoded : [];
    }

    private static function formatClock(?string $hhmm, string $clock): string
    {
        $method = new ReflectionMethod(Formatter::class, 'formatClock');

        return (string) $method->invoke(null, $hhmm, $clock);
    }

    public function test_the_fixture_itself_is_not_empty(): void
    {
        $fixture = self::fixture();

        $this->assertNotEmpty($fixture['resolutions'] ?? [], 'the fixture has nothing to prove agreement against');
        $this->assertNotEmpty($fixture['labels'] ?? []);
        $this->assertNotEmpty($fixture['hours'] ?? []);
    }

    public function test_region_preference_resolve_clock_agrees_with_the_fixture(): void
    {
        foreach (self::fixture()['resolutions'] as $case) {
            $this->assertSame(
                $case['clock'],
                RegionPreference::resolveClock($case['format'], $case['locale']),
                sprintf('format=%s locale=%s', $case['format'], $case['locale'])
            );
        }
    }

    public function test_formatters_clock_label_agrees_with_the_fixture(): void
    {
        foreach (self::fixture()['labels'] as $case) {
            $this->assertSame(
                $case['label'],
                self::formatClock($case['hhmm'], $case['clock']),
                sprintf('hhmm=%s clock=%s', var_export($case['hhmm'], true), $case['clock'])
            );
        }
    }

    public function test_formatters_hour_label_agrees_with_the_fixture(): void
    {
        foreach (self::fixture()['hours'] as $case) {
            $this->assertSame(
                $case['label'],
                Formatter::hourWith((int) $case['h'], $case['clock']),
                sprintf('h=%d clock=%s', $case['h'], $case['clock'])
            );
        }
    }
}
