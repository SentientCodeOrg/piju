<?php

namespace App\Mcp\Tools;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Support\Facades\DB;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly(false)]
#[IsDestructive(false)]
#[IsOpenWorld(false)]
class ShareSpace extends PeopleTool
{
    /** Roles this tool can hand out; order is the ladder. */
    private const LADDER = [SpaceMember::ROLE_VIEWER, SpaceMember::ROLE_COMMENTER, SpaceMember::ROLE_EDITOR];

    protected string $name = 'share_space';


    protected string $title = 'Share space';

    protected string $description = 'Add a workspace member to a space, or raise their role there, up to editor. Cannot lower a role or make anyone owner. Needs the owner role on the space.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'space_id' => $schema->integer()->required()->description('A space id from list_spaces.'),
            'user_id' => $schema->integer()->required()->description('A person id from get_space.people or list_members.'),
            'role' => $schema->string()->required()->enum(self::LADDER),
        ];
    }

    protected function act(Request $request, int $actor): Response|ResponseFactory
    {
        $v = $request->validate([
            'space_id' => 'required|integer|min:1',
            'user_id' => 'required|integer|min:1',
            'role' => 'required|in:' . implode(',', self::LADDER),
        ]);

        $space = Space::visibleTo($actor)->find((int) $v['space_id']);

        if ($space === null) {
            return Response::error(__('api.command_target_missing'));
        }

        TenantContext::actIn((int) $space->tenant_id);
        $user = (int) $v['user_id'];
        $role = (string) $v['role'];

        // ⚠️ NEVER LOWER, NEVER OWNER: the current role is read first, and anything above the
        // ladder (an owner included) is "above" the asked role.
        // ⚠️ READ AND WRITE IN ONE TRANSACTION UNDER A ROW LOCK: a promotion to owner that lands
        // between them waits, and is then seen, never overwritten.
        $rank = fn (?string $r): int => $r === null ? -1 : (($i = array_search($r, self::LADDER, true)) === false ? PHP_INT_MAX : $i);
        $done = $this->serviceCall(fn () => DB::transaction(function () use ($space, $user, $role, $actor, $rank) {
            $current = DB::table('space_members')->where('space_id', $space->id)->where('user_id', $user)->lockForUpdate()->value('role');

            if ($rank($current) > $rank($role)) {
                return Response::error(__('api.mcp_role_not_raise'));
            }

            return $current === $role ? null : app(TaskSpaceService::class)->addMember($space, $user, $role, $actor);
        }));

        if ($done instanceof Response) {
            return $done;
        }

        return $this->ok(['space_id' => (int) $space->id, 'user_id' => $user, 'role' => $role]);
    }
}
