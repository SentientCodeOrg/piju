<?php

namespace App\Mcp\Tools;

use App\Models\Space;
use App\Services\Invitations;
use App\Services\SpaceMast;
use App\Services\WorkspaceRoster;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[IsOpenWorld(false)]
class ListMembers extends PijuTool
{
    protected string $name = 'list_members';

    protected string $title = 'List members';

    protected string $description = 'Who is on a space and their roles; or, for a workspace you administer, its members and pending invitations. Send exactly one of space_id or workspace_id.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'space_id' => $schema->integer()->description('A space id from list_spaces.'),
            'workspace_id' => $schema->integer()->description('A workspace id from list_spaces; you must administer it.'),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $v = $request->validate(['space_id' => 'nullable|integer|min:1', 'workspace_id' => 'nullable|integer|min:1']);

        if (isset($v['space_id']) === isset($v['workspace_id'])) {
            return Response::error(__('api.mcp_target_scope'));
        }

        return isset($v['space_id']) ? $this->space((int) $v['space_id'], $actor) : $this->workspace((int) $v['workspace_id'], $actor);
    }

    private function space(int $id, int $actor): Response|ResponseFactory
    {
        $space = Space::visibleTo($actor)->find($id);

        if ($space === null) {
            return Response::error(__('api.command_target_missing'));
        }

        TenantContext::actIn((int) $space->tenant_id);
        $access = SpaceMast::access($space, $actor);

        return $this->ok([
            'space_id' => $id,
            'members' => array_map(fn (array $m): array => ['id' => $m['id'], 'name' => $m['name'], 'role' => $m['role']], $access['members']),
            'teams' => array_map(fn (array $t): array => ['id' => $t['id'], 'name' => $t['name'], 'role' => $t['role']], $access['teams']),
            'visibility' => $access['visibility']['value'],
            'can_manage' => $access['canManage'],
        ]);
    }

    private function workspace(int $id, int $actor): Response|ResponseFactory
    {
        // ⚠️ NOT FOUND, never "not an admin", for a workspace the person is not in.
        if (!in_array($id, TenantContext::current()['ids'], true)) {
            return Response::error(__('api.command_target_missing'));
        }

        if (!TenantRole::isAdminOf($id, $actor)) {
            return Response::error(__('api.mcp_needs_workspace_admin'));
        }

        TenantContext::actIn($id);
        [$members, $moreMembers] = self::capped(app(WorkspaceRoster::class)->of($id));
        [$pending, $morePending] = self::capped(app(Invitations::class)->pending($id));

        return $this->ok([
            'workspace_id' => $id,
            'members' => array_map(fn (array $m): array => ['id' => $m['id'], 'name' => $m['name'], 'email' => $m['email'], 'role' => $m['role'], 'suspended' => $m['suspended']], $members),
            'pending' => array_map(fn (array $p): array => ['email' => $p['email'], 'role' => $p['role'], 'expires_at' => $p['expires_at']->toIso8601String()], $pending),
            'truncated' => $moreMembers || $morePending,
        ]);
    }
}
