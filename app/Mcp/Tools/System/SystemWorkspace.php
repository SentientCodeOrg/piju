<?php

namespace App\Mcp\Tools\System;

use App\Services\System\WorkspaceRecord;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * One workspace: {@see WorkspaceRecord::find()}, without the waiver note or any team or space name.
 *
 * @package App\Mcp\Tools\System
 */
#[IsReadOnly]
#[IsOpenWorld(false)]
final class SystemWorkspace extends SystemTool
{
    protected string $name = 'system_workspace';

    protected string $title = 'System: workspace';

    protected string $description = 'One workspace: plan, limits, people and roles, counts, storage, AI spend, deletion state.';

    protected const SUBJECT = 'workspace';

    public function schema(JsonSchema $schema): array
    {
        return ['workspace_id' => $schema->integer()->min(1)->required()];
    }

    protected function rules(): array
    {
        return ['workspace_id' => ['required', 'integer', 'min:1']];
    }

    protected function read(array $args): ?array
    {
        $w = app(WorkspaceRecord::class)->find((int) $args['workspace_id']);

        if ($w === null) {
            return null;
        }

        $w = self::dates($w, ['created', 'delete_after']);
        $w['waiver'] = self::dates($w['waiver'], ['until', 'decided_at']);
        $w['people'] = array_map(static fn (array $p): array => self::dates($p, ['suspended_at', 'last_login']), $w['people']);
        $w['ai'] = self::dates($w['ai'], ['last_used_at']);

        return self::pick($w, [
            'id', 'name', 'plan', 'personal', 'owner_email', 'created', 'delete_after', 'max_teams', 'max_admins', 'upload_quota_bytes',
            'waiver' => ['status', 'until', 'decided_at'],
            'people' => ['id', 'name', 'email', 'role', 'active', 'suspended_at', 'last_login'],
            'teams' => ['id', 'people', 'archived'],
            'counts' => self::COUNTS,
            'ai' => ['usd_all_time', 'usd_month', 'calls_month', 'last_used_at'],
            'orphan_reason', 'capped' => ['people', 'teams'],
        ]);
    }
}
