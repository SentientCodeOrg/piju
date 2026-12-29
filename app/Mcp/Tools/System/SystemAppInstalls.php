<?php

namespace App\Mcp\Tools\System;

use App\Services\System\AppInstalls;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * Installs by kind: {@see AppInstalls::stats()} and `versions()`, never a per-person row.
 *
 * @package App\Mcp\Tools\System
 */
#[IsReadOnly]
#[IsOpenWorld(false)]
final class SystemAppInstalls extends SystemTool
{
    protected string $name = 'system_app_installs';

    protected string $title = 'System: app installs';

    protected string $description = 'Signed-in desktop and phone installs: counts, active in 7/30 days, per app and per build.';

    public function schema(JsonSchema $schema): array
    {
        return ['kind' => $schema->string()->enum(['desktop', 'mobile'])];
    }

    protected function rules(): array
    {
        return ['kind' => ['nullable', 'string', 'in:desktop,mobile']];
    }

    protected function read(array $args): ?array
    {
        $installs = app(AppInstalls::class);
        $out = [];

        foreach (isset($args['kind']) ? [$args['kind']] : array_keys(AppInstalls::KINDS) as $kind) {
            $stats = $installs->stats($kind);
            $stats['by_app'] = $stats['byApp'];
            $stats['versions'] = array_map(static fn (array $v): array => self::dates($v, ['last_seen']), $installs->versions($kind));

            $out[$kind] = self::pick($stats, ['installs', 'week', 'month', 'by_app' => self::COUNTS, 'versions' => ['app', 'version', 'installs', 'last_seen']]);
        }

        return $out;
    }
}
