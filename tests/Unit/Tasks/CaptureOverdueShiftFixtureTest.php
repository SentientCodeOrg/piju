<?php

namespace Tests\Unit\Tasks;

use App\Services\OverdueShift;
use PHPUnit\Framework\TestCase;

/**
 * Records what {@see OverdueShift} answers, for the phone's port to replay.
 *
 * ⚠️ SAME ARRANGEMENT AS {@see \Tests\Feature\CaptureWireFixturesTest}, AND FOR
 * THE SAME REASON. `packages/core/when/shift.ts` is a port of a class whose
 * rules are subtle and already argued out here — the anchor is the earliest
 * date rather than the first row, a task already past the start day is left
 * alone, an unreadable date is dropped rather than guessed at. A port checked
 * against hand-written expectations is checked against what somebody BELIEVED
 * this class does; generating the fixture from the class itself is what caught
 * the rank bugs before a phone ever ran them.
 *
 * ⚠️ IT SKIPS UNLESS ASKED, so it costs the suite one skipped test and never
 * writes into a sibling checkout during an ordinary run.
 *
 * ```bash
 * PIJU_WIRE_FIXTURES=packages/core/when/fixtures \
 *   php vendor/bin/phpunit tests/Unit/Tasks/CaptureOverdueShiftFixtureTest.php
 * ```
 */
final class CaptureOverdueShiftFixtureTest extends TestCase
{
    /**
     * The cases, named for the rule each of them pins.
     *
     * @return array<string, array{due: array<int, string>, start: string}>
     */
    private function cases(): array
    {
        return [
            'the gaps are kept' => [
                'due' => [1 => '2026-08-26', 2 => '2026-08-29', 3 => '2026-08-31'],
                'start' => '2026-09-05',
            ],
            'two on the same day stay on the same day' => [
                'due' => [1 => '2026-08-26', 2 => '2026-08-26', 3 => '2026-09-01'],
                'start' => '2026-09-05',
            ],
            'the anchor is the earliest, not the first' => [
                'due' => [9 => '2026-09-01', 4 => '2026-08-20', 7 => '2026-08-25'],
                'start' => '2026-09-05',
            ],
            'a task already past the start is left alone' => [
                'due' => [1 => '2026-09-05', 2 => '2026-09-20'],
                'start' => '2026-09-05',
            ],
            'a task landing where it already is does not move' => [
                'due' => [1 => '2026-09-05', 2 => '2026-09-08'],
                'start' => '2026-09-05',
            ],
            'the span is preserved, not compressed' => [
                'due' => [1 => '2026-07-25', 2 => '2026-08-15', 3 => '2026-09-04'],
                'start' => '2026-09-05',
            ],
            'one task is the anchor and moves to the start' => [
                'due' => [1 => '2026-08-01'],
                'start' => '2026-09-05',
            ],
            'an unreadable date is dropped' => [
                'due' => [1 => '2026-08-26', 2 => 'not a date', 3 => ''],
                'start' => '2026-09-05',
            ],
            'nothing at all' => [
                'due' => [],
                'start' => '2026-09-05',
            ],
            'across a month end' => [
                'due' => [1 => '2026-02-27', 2 => '2026-03-02'],
                'start' => '2026-03-01',
            ],
            'across a leap day' => [
                'due' => [1 => '2028-02-27', 2 => '2028-03-02'],
                'start' => '2028-02-28',
            ],
            'across a DST boundary in Europe' => [
                'due' => [1 => '2026-03-27', 2 => '2026-03-31'],
                'start' => '2026-03-28',
            ],
        ];
    }

    public function test_it_records_what_the_shift_answers(): void
    {
        $dir = (string) env('PIJU_WIRE_FIXTURES', '');

        if ($dir === '') {
            $this->markTestSkipped('Set PIJU_WIRE_FIXTURES to record the fixture.');
        }

        $cases = [];

        foreach ($this->cases() as $name => $case) {
            $plan = OverdueShift::plan($case['due'], $case['start']);

            $cases[] = [
                'name' => $name,
                'due' => $case['due'],
                'start' => $case['start'],
                // ⚠️ AN OBJECT, NOT AN ARRAY, EVEN WHEN IT IS EMPTY. `[]`
                // encodes as `[]` and the port reads a map — a fixture whose
                // empty case arrives as a list is one the client has to
                // special-case, which is a difference invented by the encoder.
                'plan' => (object) $plan,
                'last_day' => OverdueShift::lastDay($case['due'], $case['start']),
            ];
        }

        if (!is_dir($dir)) {
            mkdir($dir, 0755, true);
        }

        $body = json_encode([
            'generated_by' => 'App\\Services\\OverdueShift, piju',
            'regenerate' => 'PIJU_WIRE_FIXTURES=packages/core/when/fixtures '
                . 'php vendor/bin/phpunit tests/Unit/Tasks/CaptureOverdueShiftFixtureTest.php',
            'cases' => $cases,
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";

        $this->assertNotFalse(file_put_contents($dir . '/overdue-shift.json', $body));
    }
}
