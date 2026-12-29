<?php

namespace App\Mcp\Tools;

use App\Http\Requests\LabelRequest;
use App\Models\Label;
use App\Models\Space;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Arr;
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
class UpdateLabel extends PijuTool
{
    protected string $name = 'update_label';

    protected string $title = 'Update label';

    protected string $description = "Rename or recolour a label; omitted fields stay as they are, a null color clears it. A space's label needs the editor role; a label shared by the whole workspace needs a workspace admin.";

    public function schema(JsonSchema $schema): array
    {
        return [
            'label_id' => $schema->integer()->required()->description('A label id from get_space.'),
            'name' => $schema->string()->max(60),
            'color' => $schema->string()->nullable()->description('#rrggbb'),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        self::blankToNull($request, ['color']);
        $all = $request->all();
        $rules = Arr::only((new LabelRequest())->rules(), ['name', 'color']);
        $rules['name'] = array_map(fn (string $r): string => $r === 'required' ? 'sometimes' : $r, $rules['name']);
        $v = $request->validate(['label_id' => 'required|integer|min:1'] + $rules);

        if (!array_key_exists('name', $all) && !array_key_exists('color', $all)) {
            return Response::error(__('api.mcp_nothing_to_change'));
        }

        // A label of a space the person cannot see is not found; RLS already hides another workspace's.
        $label = Label::find((int) $v['label_id']);

        if ($label === null || ($label->space_id !== null && Space::visibleTo($actor)->find((int) $label->space_id) === null)) {
            return Response::error(__('api.command_target_missing'));
        }

        TenantContext::actIn((int) $label->tenant_id);

        // The service writes both fields, so an omitted one is sent as it is now.
        $saved = $this->serviceCall(fn () => app(TaskSpaceService::class)->updateLabel(
            $label,
            array_key_exists('name', $all) ? (string) $v['name'] : (string) $label->name,
            array_key_exists('color', $all) ? $all['color'] : $label->color,
            $actor
        ));

        if ($saved instanceof Response) {
            return $saved;
        }

        return $this->ok(['label_id' => (int) $saved->id, 'name' => (string) $saved->name, 'color' => $saved->color]);
    }
}
