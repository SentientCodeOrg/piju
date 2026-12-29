<?php

namespace App\Mcp\Tools;

use App\Mcp\Wire;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\Api\WorkspacePeople;
use App\Services\TaskAccessService;
use App\Support\Tenancy\DefaultWorkspace;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\Workspaces;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[IsOpenWorld(false)]
class ListSpaces extends PijuTool
{
    protected string $name = 'list_spaces';

    protected string $title = 'List spaces';

    protected string $description = 'Who am I, my workspaces, and the spaces I can see. Call this first.';

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $default = DefaultWorkspace::effectiveFor($actor, TenantContext::current()['ids']);

        $workspaces = [];

        foreach (Workspaces::names() as $id => $name) {
            $workspaces[] = ['id' => (int) $id, 'name' => (string) $name, 'is_default' => (int) $id === $default];
        }

        [$spaces, $truncated] = self::capped(
            Space::visibleTo($actor)->active()
                ->orderByRaw('personal_user_id is null')->orderBy('name')->orderBy('id')
                ->limit(self::MAX_ROWS + 1)->get()
        );

        $roles = app(TaskAccessService::class)->rolesIn(array_map(fn (Space $s): int => (int) $s->id, $spaces), $actor);
        $editing = [SpaceMember::ROLE_EDITOR, SpaceMember::ROLE_OWNER];

        return $this->ok([
            'me' => array_intersect_key(app(WorkspacePeople::class)->me($actor) ?? ['id' => $actor], ['id' => 1, 'name' => 1]),
            'workspaces' => $workspaces,
            'spaces' => array_map(fn (Space $s): array => Wire::space($s, in_array($roles[(int) $s->id] ?? null, $editing, true)), $spaces),
            'truncated' => $truncated,
        ]);
    }
}
