<?php

namespace App\Mcp\Tools;

use App\Http\Requests\SpaceRequest;
use App\Mcp\Wire;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\DefaultWorkspace;
use App\Support\Tenancy\TenantContext;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Support\Arr;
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
class CreateSpace extends PijuTool
{
    protected string $name = 'create_space';

    protected string $title = 'Create space';

    protected string $description = "Create a space; you become its owner. It is private until shared in PiJu. Without workspace_id it goes in the person's default workspace (the one list_spaces marks is_default).";

    public function schema(JsonSchema $schema): array
    {
        return [
            'name' => $schema->string()->required()->max(160),
            'workspace_id' => $schema->integer()->description('A workspace id from list_spaces.'),
            'description' => $schema->string()->nullable()->max(1000),
            'color' => $schema->string()->nullable()->description('#rrggbb'),
            'icon' => $schema->string()->nullable()->description('A Font Awesome class name.'),
            'icon_emoji' => $schema->string()->nullable()->description('One emoji.'),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        self::blankToNull($request, ['description', 'color', 'icon', 'icon_emoji']);
        // ⚠️ SpaceRequest's own rules, `tenant_id` (the ChoosesWorkspace rule) standing for workspace_id.
        $rules = (new SpaceRequest())->rules();
        $v = $request->validate(Arr::only($rules, ['name', 'description', 'color', 'icon', 'icon_emoji']) + ['workspace_id' => $rules['tenant_id']]);

        // A workspace outside the membership list failed validation above: never a silent fallback.
        $workspace = (int) ($v['workspace_id'] ?? 0) ?: DefaultWorkspace::effectiveFor($actor, TenantContext::current()['ids']);

        if ($workspace) {
            TenantContext::actIn((int) $workspace);
        }

        // As SpaceController::store(): a failure part-way must not leave a private space with no owner.
        $space = $this->serviceCall(fn () => DB::transaction(fn () => app(TaskSpaceService::class)->create($v, $actor)));

        if ($space instanceof Response) {
            return $space;
        }

        // The workspace is a column default the insert does not hand back.
        return $this->ok(Wire::space($space->refresh(), true));
    }
}
