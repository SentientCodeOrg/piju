<?php

namespace App\Mcp\Tools\System;

use App\Services\System\ScheduleHealth;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * Every scheduled task: {@see ScheduleHealth::rows()}.
 *
 * @package App\Mcp\Tools\System
 */
#[IsReadOnly]
#[IsOpenWorld(false)]
final class SystemSchedule extends SystemTool
{
    protected string $name = 'system_schedule';

    protected string $title = 'System: scheduled jobs';

    protected string $description = 'Every scheduled job: cron, last run, outcome, failures in a row.';

    protected function read(array $args): ?array
    {
        $dates = ['due', 'last_started_at', 'last_finished_at', 'last_ok_at', 'last_failed_at'];

        return ['tasks' => self::pickAll(array_map(
            static fn (array $row): array => self::dates($row, $dates),
            app(ScheduleHealth::class)->rows()
        ), [
            'name', 'command', 'expression', 'due', 'last_started_at', 'last_finished_at', 'last_outcome',
            'last_duration_ms', 'last_ok_at', 'last_failed_at', 'last_error', 'consecutive_failures', 'runs', 'late', 'never',
        ])];
    }
}
