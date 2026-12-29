<?php

namespace App\Mcp\Tools\System;

use App\Services\BugReports\BugReportService;
use App\Services\NonprofitWaivers;
use App\Services\OrphanedSpaces;
use App\Services\OrphanedWorkspaces;
use App\Services\System\PushHealth;
use App\Services\System\QueueHealth;
use App\Services\System\RuntimeHealth;
use App\Services\System\ScheduleHealth;
use App\Services\System\SsrHealth;
use App\Support\Tenancy\Waivers;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * Scheduler, queue, push, SSR and what waits on a person: the services `/system` reads.
 *
 * @package App\Mcp\Tools\System
 */
#[IsReadOnly]
#[IsOpenWorld(false)]
final class SystemHealth extends SystemTool
{
    protected string $name = 'system_health';

    protected string $title = 'System: health';

    protected string $description = 'Is the background half of PiJu working: scheduler, queue, failed jobs, push, SSR, and what waits on a person. Call first.';

    protected function read(array $args): ?array
    {
        $schedule = app(ScheduleHealth::class);
        $rows = $schedule->rows();
        $queue = app(QueueHealth::class);

        // ⚠️ A DEAD REDIS WOULD HOLD THE REQUEST FOR ITS SOCKET TIMEOUT: ask first.
        $driver = config('queue.connections.' . config('queue.default') . '.driver');
        // Unknown (TLS) counts as unreadable too: `pending()` would use the same socket.
        $pending = $driver === 'redis' && RuntimeHealth::redisUp() !== true ? null : $queue->pending();

        $batches = $queue->batches();
        $push = app(PushHealth::class)->rows();
        $ssr = app(SsrHealth::class)->rows();

        return [
            'scheduler' => ['tasks' => count($rows), 'late' => $schedule->lateCount($rows)],
            'queue' => $pending === null ? null : self::pick(self::dates($pending, ['oldest']) + [
                'failed' => $queue->failedCount(),
                'batches_running' => $batches['running'],
                'batches_with_failures' => $batches['with_failures'],
            ], ['pending', 'reserved', 'delayed', 'oldest', 'stale', 'age_tracked', 'failed', 'batches_running', 'batches_with_failures']),
            'push' => self::pick($push, ['configured', 'devices', 'unreachable', 'platforms' => ['platform', 'configured', 'devices']]),
            'ssr' => self::pick($ssr, ['enabled', 'bundle', 'healthy']),
            'waiting' => [
                'waivers' => count(array_filter(app(NonprofitWaivers::class)->queue(), static fn (array $r): bool => $r['status'] === Waivers::PENDING)),
                'open_bugs' => app(BugReportService::class)->openCount(),
                'orphaned_spaces' => app(OrphanedSpaces::class)->all()['matched'],
                'orphaned_workspaces' => app(OrphanedWorkspaces::class)->all()['matched'],
            ],
        ];
    }
}
