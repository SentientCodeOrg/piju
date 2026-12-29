<?php

namespace App\Mcp\Tools;

use App\Http\Requests\LabelRequest;
use App\Models\Space;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Arr;
use Illuminate\Support\Str;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly(false)]
#[IsDestructive(false)]
#[IsOpenWorld(false)]
class CreateLabel extends PijuTool
{
    protected string $name = 'create_label';

    protected string $title = 'Create label';

    protected string $description = 'Add a label to a space. Needs the editor role there. A name already used in the space is refused.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'space_id' => $schema->integer()->required()->description('A space id from list_spaces.'),
            'name' => $schema->string()->required()->max(60),
            'color' => $schema->string()->nullable()->description('#rrggbb'),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        self::blankToNull($request, ['color']);
        // ⚠️ LabelRequest's own rules, not a copy.
        $v = $request->validate(['space_id' => 'required|integer|min:1'] + Arr::only((new LabelRequest())->rules(), ['name', 'color']));
        $space = Space::visibleTo($actor)->find((int) $v['space_id']);

        if ($space === null) {
            return Response::error(__('api.command_target_missing'));
        }

        TenantContext::actIn((int) $space->tenant_id);

        $label = $this->serviceCall(fn () => app(TaskSpaceService::class)->createLabel($space, (string) $v['name'], $v['color'] ?? null, $actor, 'mcp-' . Str::uuid()));

        if ($label instanceof Response) {
            return $label;
        }

        return $this->ok(['label_id' => (int) $label->id, 'space_id' => (int) $space->id, 'name' => (string) $label->name, 'color' => $label->color]);
    }
}
