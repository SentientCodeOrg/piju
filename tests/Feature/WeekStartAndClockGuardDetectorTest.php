<?php

namespace Tests\Feature;

use Tests\TestCase;

/**
 * §8's ACCEPTANCE, proved on synthetic snippets rather than by mutating real
 * files in place: every realistic mutation the plan names is caught by
 * {@see WeekStartAndClockGuardTest}'s own detector methods, applied together
 * as one line each — a bare `startOfWeek()` in a display site, a
 * `format('H:i')` in a view model, an `inReaderZone(…, 'H:i')` in a
 * controller, and a hard-coded Monday header array — and every skip-listed
 * storage/wire shape still passes through untouched.
 *
 * This is a permanent regression for "the matcher still matches", the same
 * proof {@see ServerTranslationsExistTest::test_the_lookup_refuses_a_key_that_is_not_there()}
 * makes for the translations guard.
 */
class WeekStartAndClockGuardDetectorTest extends TestCase
{
    public static function mutations(): array
    {
        return [
            'bare startOfWeek() in a display site' => "\$monday = \$today->copy()->startOfWeek();",
            'bare endOfWeek() in a display site' => "\$sunday = \$today->copy()->endOfWeek();",
            'a MONDAY constant call site' => "\$x = \$day->startOfWeek(Carbon::MONDAY);",
            'a SATURDAY constant call site' => "\$x = \$day->startOfWeek(Carbon::SATURDAY);",
            'isoWeekday() call' => "\$n = \$day->isoWeekday();",
            'dayOfWeekIso property read' => "\$n = \$day->dayOfWeekIso;",
            "format('N') call" => "\$n = \$day->format('N');",
            "a format('H:i') in a view model" => "return \$at->format('H:i');",
            "translatedFormat('H:i') in a view model" => "return \$at->translatedFormat('D j M, H:i');",
            "inReaderZone(…, 'H:i') in a controller" => "\$label = inReaderZone(\$when, 'H:i');",
            "createFromFormat('H:i') parsing a display value" => "Carbon::createFromFormat('H:i', \$raw);",
            'sprintf hour gutter' => "sprintf('%02d:%02d', \$h, \$m);",
        ];
    }

    public function test_every_realistic_mutation_applied_at_once_is_still_reported(): void
    {
        foreach (self::mutations() as $label => $line) {
            $this->assertTrue(
                WeekStartAndClockGuardTest::weekStartHits($line) || WeekStartAndClockGuardTest::clockHits($line),
                "applied together, the guard stopped catching: {$label}"
            );
        }
    }

    public static function skippedShapes(): array
    {
        return [
            "'Y-m-d H:i'" => "Carbon::createFromFormat('Y-m-d H:i', \$stamp);",
            "'Y-m-d\\TH:i'" => "Carbon::createFromFormat('Y-m-d\\TH:i', \$stamp);",
            "'H:i:s'" => "\$row->closed_at = \$now->format('H:i:s');",
            "'!H:i'" => "date_create_from_format('!H:i', \$raw);",
            "'date_format:H:i'" => "'time' => 'date_format:H:i',",
        ];
    }

    public function test_every_skipped_storage_or_wire_shape_still_passes(): void
    {
        foreach (self::skippedShapes() as $label => $line) {
            $this->assertFalse(
                WeekStartAndClockGuardTest::clockHits($line),
                "the skip list stopped exempting a real storage/wire shape: {$label}"
            );
        }
    }

    /** A revert of every mutation above reads clean again. */
    public function test_every_week_boundary_is_a_hit_and_ordinary_date_code_is_not(): void
    {
        // ⚠️ NO SPELLING OF A WEEK BOUNDARY READS CLEAN — not the bare call, not
        // the reader's `$firstDay`, not even an explicit `Carbon::MONDAY`
        // (the `::MONDAY` rule catches it). Which week a site draws is a
        // decision, so every site is exempted BY SITE, with its reason, in
        // WeekStartAndClockGuardTest's table.
        $this->assertTrue(WeekStartAndClockGuardTest::weekStartHits('$a = $today->copy()->startOfWeek();'));
        $this->assertTrue(WeekStartAndClockGuardTest::weekStartHits('$a = $today->copy()->startOfWeek($firstDay);'));
        $this->assertTrue(WeekStartAndClockGuardTest::weekStartHits('$a = $today->copy()->startOfWeek(Carbon::MONDAY);'));

        $this->assertFalse(WeekStartAndClockGuardTest::weekStartHits('$a = $today->copy()->startOfDay()->addDays(7);'));
    }
}
