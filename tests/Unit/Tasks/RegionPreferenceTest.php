<?php

namespace Tests\Unit\Tasks;

use App\Services\RegionPreference;
use PHPUnit\Framework\TestCase;

/**
 * The pure half of {@see RegionPreference} — normalisation, the ISO weekday
 * map and `resolveClock()` — with no database and no container. Every rule
 * pinned here is stated in
 * dev-docs/2026-09-25-week-start-and-time-format.md's P1 acceptance.
 *
 * Run with:
 *   php vendor/bin/phpunit tests/Unit/Tasks/RegionPreferenceTest.php
 */
final class RegionPreferenceTest extends TestCase
{
    public function test_rubbish_reads_back_as_the_defaults(): void
    {
        $this->assertSame(
            ['week_start' => 'monday', 'time_format' => 'auto'],
            RegionPreference::normalize(null)
        );

        $this->assertSame(
            ['week_start' => 'monday', 'time_format' => 'auto'],
            RegionPreference::normalize(['week_start' => 'tuesday', 'time_format' => 'noon'])
        );

        $this->assertSame(
            ['week_start' => 'monday', 'time_format' => 'auto'],
            RegionPreference::normalize('not even json')
        );
    }

    public function test_every_real_answer_round_trips(): void
    {
        foreach (RegionPreference::WEEK_STARTS as $weekStart) {
            foreach (RegionPreference::TIME_FORMATS as $timeFormat) {
                $this->assertSame(
                    ['week_start' => $weekStart, 'time_format' => $timeFormat],
                    RegionPreference::normalize(['week_start' => $weekStart, 'time_format' => $timeFormat])
                );
            }
        }
    }

    public function test_the_iso_weekday_each_week_start_answers_with(): void
    {
        $this->assertSame(1, RegionPreference::isoDay(RegionPreference::WEEK_MONDAY));
        $this->assertSame(6, RegionPreference::isoDay(RegionPreference::WEEK_SATURDAY));
        $this->assertSame(7, RegionPreference::isoDay(RegionPreference::WEEK_SUNDAY));
    }

    /** D3: `auto` reads 12h for `en` and 24h for every other shipped locale. */
    public function test_auto_follows_the_language(): void
    {
        $this->assertSame('12h', RegionPreference::resolveClock(RegionPreference::FORMAT_AUTO, 'en'));
        $this->assertSame('24h', RegionPreference::resolveClock(RegionPreference::FORMAT_AUTO, 'it'));
        $this->assertSame('24h', RegionPreference::resolveClock(RegionPreference::FORMAT_AUTO, 'es'));

        // A regional tag still reads by its language, not its country.
        $this->assertSame('12h', RegionPreference::resolveClock(RegionPreference::FORMAT_AUTO, 'en_US'));
    }

    public function test_a_fixed_format_ignores_the_language(): void
    {
        $this->assertSame('24h', RegionPreference::resolveClock(RegionPreference::FORMAT_24H, 'en'));
        $this->assertSame('12h', RegionPreference::resolveClock(RegionPreference::FORMAT_12H, 'it'));
    }
}
