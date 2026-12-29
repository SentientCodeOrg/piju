<?php

namespace Tests\Tasks;

use App\Services\TimelineWindow;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\TestCase;

/**
 * `TimelineWindow::from()` and its TypeScript twin, `mineTimelineWindow()`
 * (`resources/js/web/app/mine/timelineChart.ts`), over one fixture — the
 * desktop has no server to ask for the chart's span, so it computes it, and
 * this is what catches the two drifting. `GanttLayoutAgreesTest`'s shape: the
 * fixture holds the PHP's own answers, this checks they are still the PHP's,
 * and `timelineWindow.test.ts` checks the twin gives the same.
 */
class TimelineWindowAgreesTest extends TestCase
{
    public function test_every_fixture_case_is_still_the_php_answer(): void
    {
        $fixture = json_decode((string) file_get_contents(__DIR__.'/../fixtures/timeline-window-cases.json'), true, 512, JSON_THROW_ON_ERROR);

        $this->assertGreaterThanOrEqual(10, count($fixture['cases']), 'a fixture that lost its cases checks nothing');

        foreach ($fixture['cases'] as $case) {
            $window = TimelineWindow::from($case['dates'], Carbon::parse($case['today']));

            $this->assertSame($case['expect'], [
                'start' => $window['start']->format('Y-m-d'),
                'end' => $window['end']->format('Y-m-d'),
                'days' => $window['days'],
                'unit' => $window['unit'],
                'columns' => $window['columns'],
            ], $case['name']);
        }
    }
}
