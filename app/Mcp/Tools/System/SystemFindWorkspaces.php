<?php

namespace App\Mcp\Tools\System;

use App\Services\WorkspacePicker;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * Workspaces matching a term: {@see WorkspacePicker::offer()}.
 *
 * @package App\Mcp\Tools\System
 */
#[IsReadOnly]
#[IsOpenWorld(false)]
final class SystemFindWorkspaces extends SystemTool
{
    protected string $name = 'system_find_workspaces';

    protected string $title = 'System: find workspaces';

    protected string $description = 'Find workspaces by part of a name or owner email, or by id.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'query' => $schema->string()->min(2)->max(100)->required(),
            'limit' => $schema->integer()->min(1)->max(25)->default(10),
        ];
    }

    protected function rules(): array
    {
        return ['query' => ['required', 'string', 'min:2', 'max:100'], 'limit' => ['nullable', 'integer', 'min:1', 'max:25']];
    }

    protected function read(array $args): ?array
    {
        $offer = app(WorkspacePicker::class)->offer(WorkspacePicker::TIER_ALL, WorkspacePicker::search($args['query']));
        $rows = array_slice($offer['rows'], 0, (int) ($args['limit'] ?? 10));

        return [
            'workspaces' => self::pickAll($rows, ['id', 'name', 'plan', 'is_personal', 'owner_email']),
            'matched' => $offer['matched'],
            'truncated' => $offer['matched'] > count($rows),
        ];
    }
}
