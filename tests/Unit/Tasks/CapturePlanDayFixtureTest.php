<?php

namespace Tests\Unit\Tasks;

use App\Http\Controllers\PlannerController;
use App\Models\Task;
use App\Services\PlannerBacklog;
use App\Services\PlannerWeek;
use App\Services\TaskComposeDefaults;
use Illuminate\Support\Carbon;
use ReflectionClass;
use Tests\UnitTestCase;

/** Records the server planner's window, strip, capacity and first fit for core to replay. */
final class CapturePlanDayFixtureTest extends UnitTestCase
{
    public function test_it_records_the_server_day(): void
    {
        $dir = (string) env('PIJU_WIRE_FIXTURES', '');
        if ($dir === '') {
            $this->markTestSkipped('Set PIJU_WIRE_FIXTURES to record the fixture.');
        }

        $today = '2026-09-05';
        $cases = [
            ['name' => 'today merges overlapping blocks after now', 'day' => $today, 'now' => 600,
                'start' => null, 'end' => null, 'wanted' => 90,
                'blocks' => [
                    ['day' => $today, 'start' => '09:00', 'minutes' => 60],
                    ['day' => $today, 'start' => '09:30', 'minutes' => 60],
                    ['day' => $today, 'start' => '11:00', 'minutes' => 30],
                    ['day' => '2026-09-06', 'start' => '13:00', 'minutes' => 120],
                ]],
            ['name' => 'tomorrow has a chosen window and a partial slot', 'day' => '2026-09-06', 'now' => 0,
                'start' => 540, 'end' => 720, 'wanted' => 90,
                'blocks' => [
                    ['day' => '2026-09-06', 'start' => '09:30', 'minutes' => 30],
                    ['day' => '2026-09-06', 'start' => '10:30', 'minutes' => 30],
                ]],
            ['name' => 'a past day gives no free figure', 'day' => '2026-09-04', 'now' => 0,
                'start' => null, 'end' => null, 'wanted' => 30, 'blocks' => []],
            ['name' => 'midnight is a valid work window end', 'day' => '2026-09-06', 'now' => 0,
                'start' => 1320, 'end' => 1440, 'wanted' => 90,
                'blocks' => [['day' => '2026-09-06', 'start' => '23:00', 'minutes' => 60]]],
        ];

        $planner = new ReflectionClass(PlannerController::class);
        $controller = $planner->newInstanceWithoutConstructor();
        $capacity = $planner->getMethod('capacity');
        foreach ($cases as &$case) {
            $day = $case['day'];
            $window = TaskComposeDefaults::window($case['start'], $case['end']);
            $days = PlannerWeek::daysOf(PlannerWeek::mondayOf($day, $today));
            $planned = [];
            $chips = [];
            foreach ($case['blocks'] as $block) {
                $planned[$block['day']] = ($planned[$block['day']] ?? 0) + $block['minutes'];
                if ($block['day'] === $day) {
                    $chips[] = ['time' => $block['start'], 'minutes' => $block['minutes']];
                }
            }
            $week = PlannerWeek::strip($days, $planned, [], $day, $today, $window['end'] - $window['start']);
            $hour = sprintf('%02d:%02d', intdiv($case['now'], 60), $case['now'] % 60);
            $head = $capacity->invoke($controller, $day, $today, Carbon::parse("$today $hour:00"), $week, $chips, [], $window);
            foreach ($week['days'] as &$pill) {
                if ($pill['day'] === $day) {
                    $pill['over'] = $head['over'];
                }
            }
            unset($pill);

            $gaps = PlannerWeek::freeGaps(max($window['start'], $case['now']), $window['end'], PlannerWeek::spansOf($chips));
            $slot = PlannerWeek::firstFit($gaps, $case['wanted'], 5);
            $case['expected'] = [
                'window' => $window, 'capacity' => $head, 'week' => $week,
                'nextSlot' => $slot === null ? null : ['start' => $slot[0], 'minutes' => $slot[1]],
            ];
        }
        unset($case);

        $backlogInput = [
            ['id' => 1, 'due' => '2026-09-04', 'done' => false],
            ['id' => 3, 'due' => $today, 'done' => false],
            ['id' => 6, 'due' => '2026-09-12', 'done' => false],
            ['id' => 7, 'due' => '2026-09-13', 'done' => false],
            ['id' => 12, 'due' => '2026-09-19', 'done' => false],
            ['id' => 5, 'due' => $today, 'done' => true],
        ];
        $tasks = collect(array_map(static function (array $row): Task {
            $task = new Task();
            $task->setRawAttributes([
                'id' => $row['id'], 'due_date' => $row['due'],
                'completed_at' => $row['done'] ? '2026-09-05 08:00:00' : null,
            ], true);
            return $task;
        }, $backlogInput));
        $grouped = PlannerBacklog::group($tasks, $today, '2026-09-20');
        $backlog = array_map(
            static fn (array $rows): array => array_map(static fn (Task $task): int => (int) $task->id, $rows),
            $grouped
        );

        if (!is_dir($dir)) mkdir($dir, 0755, true);
        $body = json_encode([
            'generated_by' => 'PlannerController::capacity, PlannerWeek, PlannerBacklog, TaskComposeDefaults',
            'regenerate' => 'PIJU_WIRE_FIXTURES=packages/core/view/fixtures php vendor/bin/phpunit tests/Unit/Tasks/CapturePlanDayFixtureTest.php',
            'today' => $today, 'cases' => $cases,
            'backlog' => ['day' => '2026-09-20', 'tasks' => $backlogInput, 'groups' => $backlog],
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
        $this->assertNotFalse(file_put_contents($dir . '/plan-day.json', $body));
    }
}
