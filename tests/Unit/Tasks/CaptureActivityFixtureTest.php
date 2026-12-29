<?php

namespace Tests\Unit\Tasks;

use App\Http\Controllers\ActivityController;
use App\Models\Activity;
use App\Services\ActivityScreen;
use App\Services\TaskActivityFeed;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use ReflectionClass;
use Tests\UnitTestCase;

/**
 * Records what the web's activity arithmetic answers, for the desktop's port
 * (`packages/core/view/activity.ts`, C1 of
 * dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md) to replay:
 * {@see TaskActivityFeed}'s bundling, window and cap, `ActivityController`'s
 * kinds, and `ActivityScreen`'s day heading — read off the classes themselves,
 * private members by reflection, so a change there is a red core suite.
 *
 * ⚠️ `unseen` IS `TaskActivityFeed::unseen()`'s THREE LINES OVER ITS OWN
 * `bundle()`, because the method itself reads the database; the filter it
 * applies first (after the mark, not the reader's own) is restated here.
 *
 * ⚠️ IT SKIPS UNLESS ASKED:
 *
 * ```bash
 * PIJU_WIRE_FIXTURES=packages/core/view/fixtures \
 *   php vendor/bin/phpunit tests/Unit/Tasks/CaptureActivityFixtureTest.php
 * ```
 */
final class CaptureActivityFixtureTest extends UnitTestCase
{
    private const T0 = '2026-09-24T12:00:00+00:00';

    /**
     * Rows newest first: [id, task, space, tenant, actor, seconds before T0].
     *
     * @return array<string, array<int, array{0: int, 1: int|null, 2: int|null, 3: int, 4: int|null, 5: int}>>
     */
    private function bundleCases(): array
    {
        return [
            'one actor on one task within the hour is one bundle, the edge included' => [
                [1, 10, 1, 1, 7, 0], [2, 10, 1, 1, 7, 1800], [3, 10, 1, 1, 7, 3600],
            ],
            'a second past the hour opens a new bundle' => [
                [1, 10, 1, 1, 7, 0], [2, 10, 1, 1, 7, 3601],
            ],
            'the window is measured from the head, not the previous row' => [
                [1, 10, 1, 1, 7, 0], [2, 10, 1, 1, 7, 3000], [3, 10, 1, 1, 7, 6000],
            ],
            'interleaving does not close a bundle' => [
                [1, 10, 1, 1, 7, 0], [2, 11, 1, 1, 8, 60], [3, 10, 1, 1, 7, 120], [4, 11, 1, 1, 8, 180],
            ],
            'two actors on one task are two bundles' => [
                [1, 10, 1, 1, 7, 0], [2, 10, 1, 1, 8, 60],
            ],
            'board rows are keyed by their board' => [
                [1, null, 5, 1, 7, 0], [2, null, 6, 1, 7, 60], [3, null, 5, 1, 7, 120],
            ],
            'workspace rows are keyed by their workspace' => [
                [1, null, null, 1, 7, 0], [2, null, null, 2, 7, 60], [3, null, null, 1, 7, 120],
            ],
            'no actor is actor 0' => [
                [1, 10, 1, 1, null, 0], [2, 10, 1, 1, null, 60], [3, 10, 1, 1, 7, 120],
            ],
        ];
    }

    /**
     * @param array<int, array{0: int, 1: int|null, 2: int|null, 3: int, 4: int|null, 5: int}> $rows
     * @return Collection<int, Activity>
     */
    private function events(array $rows): Collection
    {
        return collect($rows)->map(static function (array $row): Activity {
            $event = new Activity();
            $event->setRawAttributes([
                'id' => $row[0], 'task_id' => $row[1], 'space_id' => $row[2], 'tenant_id' => $row[3], 'user_id' => $row[4],
                'event_type' => 'commented', 'created_at' => Carbon::parse(self::T0)->subSeconds($row[5])->format('Y-m-d H:i:s'),
            ]);

            return $event;
        });
    }

    /** @param array<int, array{0: int, 1: int|null, 2: int|null, 3: int, 4: int|null, 5: int}> $rows */
    private function wire(array $rows): array
    {
        return array_map(static fn (array $row): array => [
            'id' => $row[0], 'task_id' => $row[1], 'space_id' => $row[2], 'tenant_id' => $row[3], 'actor_id' => $row[4],
            'at' => Carbon::parse(self::T0)->subSeconds($row[5])->toIso8601String(),
        ], $rows);
    }

    public function test_it_records_what_the_web_answers(): void
    {
        $dir = (string) env('PIJU_WIRE_FIXTURES', '');

        if ($dir === '') {
            $this->markTestSkipped('Set PIJU_WIRE_FIXTURES to record the fixture.');
        }

        app()->setLocale('en');

        $feedClass = new ReflectionClass(TaskActivityFeed::class);
        $feed = $feedClass->newInstanceWithoutConstructor();
        $bundle = $feedClass->getMethod('bundle');
        $overfetch = (int) $feedClass->getConstant('OVERFETCH');
        $group = fn (array $rows): array => array_map(
            static fn (array $b): array => array_map(static fn (Activity $e): int => (int) $e->id, $b['events']),
            $bundle->invoke($feed, $this->events($rows))
        );

        $bundles = [];
        foreach ($this->bundleCases() as $name => $rows) {
            $bundles[] = ['name' => $name, 'rows' => $this->wire($rows), 'bundles' => $group($rows)];
        }

        // `TaskActivityFeed::unseen()` over rows after `$since`, the reader's own left out.
        $unseen = [];
        $many = array_map(static fn (int $i): array => [$i, 100 + $i, 1, 1, 8, $i * 10], range(1, 60));
        $ten = array_map(static fn (int $i): array => [$i, 100 + $i, 1, 1, 8, $i * 10], range(1, 10));
        foreach ([
            'three bundles of other people' => [[[1, 10, 1, 1, 8, 0], [2, 10, 1, 1, 8, 60], [3, 11, 1, 1, 8, 90], [4, null, 5, 1, 9, 100]], 3600, 7],
            'the reader\'s own acts are not news' => [[[1, 10, 1, 1, 7, 0], [2, 11, 1, 1, 8, 60]], 3600, 7],
            'only what is after the mark' => [[[1, 10, 1, 1, 8, 0], [2, 11, 1, 1, 8, 7200]], 3600, 7],
            'ten bundles say the cap' => [$ten, 3600, 7],
            'a full over-fetch says the cap however it bundles' => [$many, 3600, 7],
        ] as $name => [$rows, $sinceAgo, $reader]) {
            $since = Carbon::parse(self::T0)->subSeconds($sinceAgo);
            $fresh = array_values(array_filter($rows, static fn (array $r): bool => $r[5] < $sinceAgo && $r[4] !== $reader));
            $take = TaskActivityFeed::UNSEEN_CAP * $overfetch + 1;
            $fresh = array_slice($fresh, 0, $take);
            $count = count($fresh) >= $take ? TaskActivityFeed::UNSEEN_CAP : min(count($group($fresh)), TaskActivityFeed::UNSEEN_CAP);

            $unseen[] = ['name' => $name, 'rows' => $this->wire($rows), 'since' => $since->toIso8601String(), 'reader' => $reader, 'count' => $count];
        }

        // `ActivityScreen::dayLabel()`, its words mapped back to the three answers.
        $label = (new ReflectionClass(ActivityScreen::class))->getMethod('dayLabel');
        $screen = (new ReflectionClass(ActivityScreen::class))->newInstanceWithoutConstructor();
        $headings = [];
        foreach ([['2026-09-24', '2026-09-24'], ['2026-09-23', '2026-09-24'], ['2026-09-22', '2026-09-24'], ['2026-02-28', '2026-03-01'], ['2026-09-25', '2026-09-24']] as [$day, $today]) {
            $said = $label->invoke($screen, $day, Carbon::parse($today . ' 00:00:00'));
            $headings[] = ['day' => $day, 'today' => $today, 'heading' => match ($said) {
                __('app.activity_today') => 'today',
                __('app.activity_yesterday') => 'yesterday',
                default => $day,
            }];
        }

        if (!is_dir($dir)) {
            mkdir($dir, 0755, true);
        }

        $body = json_encode([
            'generated_by' => 'App\\Services\\TaskActivityFeed, App\\Http\\Controllers\\ActivityController, App\\Services\\ActivityScreen, piju',
            'regenerate' => 'PIJU_WIRE_FIXTURES=packages/core/view/fixtures '
                . 'php vendor/bin/phpunit tests/Unit/Tasks/CaptureActivityFixtureTest.php',
            'bundle_window' => TaskActivityFeed::BUNDLE_WINDOW,
            'unseen_cap' => TaskActivityFeed::UNSEEN_CAP,
            'page' => TaskActivityFeed::PAGE,
            'kinds' => (new ReflectionClass(ActivityController::class))->getConstant('KINDS'),
            'bundles' => $bundles,
            'unseen' => $unseen,
            'headings' => $headings,
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";

        $this->assertNotFalse(file_put_contents($dir . '/activity-bundles.json', $body));
    }
}
