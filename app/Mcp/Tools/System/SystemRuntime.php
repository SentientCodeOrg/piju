<?php

namespace App\Mcp\Tools\System;

use App\Services\System\RuntimeHealth;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * PHP, Laravel, Postgres, migrations, sizes and Redis: {@see RuntimeHealth}.
 *
 * @package App\Mcp\Tools\System
 */
#[IsReadOnly]
#[IsOpenWorld(false)]
final class SystemRuntime extends SystemTool
{
    protected string $name = 'system_runtime';

    protected string $title = 'System: runtime';

    protected string $description = 'Versions, pending migrations, database and disk size, and whether Redis answers.';

    protected function read(array $args): ?array
    {
        return self::pick(RuntimeHealth::read(), [
            'php', 'laravel', 'postgres', 'env', 'debug', 'queue_driver', 'cache_driver', 'deployed_at',
            'migrations' => ['pending', 'names' => self::STRINGS],
            'database' => ['bytes', 'tables' => ['name', 'bytes', 'rows_estimate']],
            'storage' => ['free_bytes', 'total_bytes'],
            'redis' => ['ok'],
        ]);
    }
}
