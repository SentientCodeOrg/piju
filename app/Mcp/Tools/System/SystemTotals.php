<?php

namespace App\Mcp\Tools\System;

use App\Services\Ai\AiSpendByWorkspace;
use App\Services\ProductTotals;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * Product totals. `signed_in_*` counts `users.last_login_at` only: a token or the phone never updates it.
 *
 * @package App\Mcp\Tools\System
 */
#[IsReadOnly]
#[IsOpenWorld(false)]
final class SystemTotals extends SystemTool
{
    protected string $name = 'system_totals';

    protected string $title = 'System: totals';

    protected string $description = 'Product-wide totals: workspaces, people, spaces, tasks, files and bytes, signups and interactive sign-ins over 7/30 days, AI spend, the five biggest workspaces.';

    protected function read(array $args): ?array
    {
        $totals = app(ProductTotals::class);

        return [
            'totals' => self::pick($totals->totals(), ['workspaces', 'people', 'spaces', 'tasks', 'tasks_open', 'files', 'files_bytes']),
            'recent' => self::pick($totals->recent(), ['signups_7d', 'signups_30d', 'signed_in_7d', 'signed_in_30d']),
            'ai' => self::pick(app(AiSpendByWorkspace::class)->totals(), ['usd_month', 'usd_all_time', 'calls_month', 'workspaces_month']),
            'biggest' => self::pickAll($totals->biggest(), ['id', 'name', 'plan', 'people', 'spaces', 'tasks', 'files', 'files_bytes']),
        ];
    }
}
