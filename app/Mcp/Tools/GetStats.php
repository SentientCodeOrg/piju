<?php

namespace App\Mcp\Tools;

use App\Services\TaskStatsReport;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Support\Arr;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * ⚠️ `forAdmin()` IS THE OLD WORD FOR "USER": no role check, every series filters
 * by `user_id`, space names pass `visibleSpaceIds()`. The answer is an
 * allowlist, never the report, so a key added to it tomorrow is not sent.
 */
#[IsReadOnly]
#[IsOpenWorld(false)]
class GetStats extends PijuTool
{
    protected string $name = 'get_stats';

    protected string $title = 'Get stats';

    protected string $description = "The person's own completion stats, as PiJu's Stats screen shows them: totals, goals, streaks, the last 14 days and 12 weeks.";

    public function schema(JsonSchema $schema): array
    {
        return [];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $s = app(TaskStatsReport::class)->forAdmin($actor);
        $badges = array_values($s['badges']);

        return $this->ok(Arr::only($s, [
            'today', 'week', 'month', 'total', 'active_days', 'best_day', 'first_day',
        ]) + [
            'goals' => Arr::only($s['goals'], ['daily', 'weekly', 'off']),
            'daily_streak' => Arr::only($s['daily_streak'], ['current', 'longest']),
            'weekly_streak' => Arr::only($s['weekly_streak'], ['current', 'longest']),
            'close_run' => Arr::only($s['close_run'], ['current', 'longest']),
            'week_close_run' => Arr::only($s['week_close_run'], ['current', 'longest']),
            'day_bars' => $s['day_bars'],
            'week_bars' => $s['week_bars'],
            'spaces' => [
                'named' => array_map(static fn (array $row): array => Arr::only($row, ['id', 'name', 'tally']), $s['spaces']['named']),
                'elsewhere' => $s['spaces']['elsewhere'],
            ],
            'punctuality' => Arr::only($s['punctuality'], ['on_time', 'late', 'undated']),
            'calibration' => Arr::only($s['calibration'], ['enough', 'ratio', 'tasks']),
            'plan' => Arr::only($s['plan'], ['ok', 'planned', 'done', 'logged']),
            'badges' => [
                'earned' => count(array_filter($badges, static fn (array $b): bool => $b['earned'])),
                'total' => count($badges),
            ],
        ]);
    }
}
