<?php

namespace App\Mcp\Tools\System;

use App\Services\System\QueueHealth;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * Failed jobs, a page of fifty: the class of the exception, never its message or payload.
 *
 * @package App\Mcp\Tools\System
 */
#[IsReadOnly]
#[IsOpenWorld(false)]
final class SystemFailedJobs extends SystemTool
{
    protected string $name = 'system_failed_jobs';

    protected string $title = 'System: failed jobs';

    protected string $description = 'Failed queue jobs, newest first: job class, queue, when, exception class.';

    public function schema(JsonSchema $schema): array
    {
        return ['page' => $schema->integer()->min(1)->max(10000)->default(1)];
    }

    protected function rules(): array
    {
        return ['page' => ['nullable', 'integer', 'min:1', 'max:10000']];
    }

    protected function read(array $args): ?array
    {
        $page = (int) ($args['page'] ?? 1);
        $failed = app(QueueHealth::class)->failed(($page - 1) * QueueHealth::LIMIT);

        $jobs = array_map(static fn (array $r): array => self::dates($r, ['failed_at']) + [
            'exception' => QueueHealth::exceptionClass((string) $r['why']),
        ], $failed['rows']);

        return [
            'jobs' => self::pickAll($jobs, ['uuid', 'connection', 'queue', 'job', 'exception', 'failed_at']),
            'total' => $failed['total'],
            'page' => $page,
            'per_page' => QueueHealth::LIMIT,
        ];
    }
}
