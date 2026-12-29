<?php

namespace App\Mcp\Tools;

use App\Http\Requests\SpaceRequest;
use App\Mcp\Wire;
use App\Models\Space;
use App\Services\TaskSpaceService;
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
class UpdateSpace extends PijuTool
{
    protected string $name = 'update_space';

    protected string $title = 'Update space';

    protected string $description = 'Rename a space or change its description, colour or icon; omitted fields stay as they are. A space with a picture keeps it: its icon is changed in PiJu. Needs the owner role.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'space_id' => $schema->integer()->required()->description('A space id from list_spaces.'),
            'name' => $schema->string()->max(160),
            'description' => $schema->string()->nullable()->max(1000),
            'color' => $schema->string()->nullable()->description('#rrggbb'),
            'icon' => $schema->string()->nullable()->description('A Font Awesome class name.'),
            'icon_emoji' => $schema->string()->nullable()->description('One emoji; empty takes it off.'),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        self::blankToNull($request, ['description', 'color', 'icon', 'icon_emoji']);
        $all = $request->all();
        $rules = Arr::only((new SpaceRequest())->rules(), ['name', 'description', 'color', 'icon', 'icon_emoji']);
        $rules['name'] = array_map(fn ($r) => $r === 'required' ? 'sometimes' : $r, $rules['name']);
        $v = $request->validate(['space_id' => 'required|integer|min:1'] + $rules);
        $changes = Arr::only($v, ['name', 'description', 'color', 'icon', 'icon_emoji']);
        $changes = array_intersect_key($changes, $all);

        if ($changes === []) {
            return Response::error(__('api.mcp_nothing_to_change'));
        }

        $space = Space::visibleTo($actor)->find((int) $v['space_id']);

        if ($space === null) {
            return Response::error(__('api.command_target_missing'));
        }

        TenantContext::actIn((int) $space->tenant_id);

        // ⚠️ A NON-EMPTY FACE UNCOVERS AND DELETES THE PICTURE (TaskSpaceService::update()). The check and the
        // write see one row: the re-read holds its lock, so a picture set a moment ago is seen, or waits.
        $answer = $this->serviceCall(fn () => DB::transaction(function () use ($space, $changes, $actor) {
            $locked = Space::lockForUpdate()->find((int) $space->id);

            if ($locked === null) {
                return Response::error(__('api.command_target_missing'));
            }

            // The KEY being sent is the choice (any value, null included): the service reads a key as a face.
            if (array_intersect_key($changes, ['icon' => 1, 'icon_emoji' => 1]) !== [] && is_string($locked->icon_path) && $locked->icon_path !== '') {
                return Response::error(__('api.mcp_space_has_picture'));
            }

            return app(TaskSpaceService::class)->update($locked, $changes, $actor);
        }));

        return $answer instanceof Response ? $answer : $this->ok(Wire::space($answer, true));
    }
}
