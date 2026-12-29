<?php

namespace App\Mcp\Tools;

use App\Models\Section;
use App\Models\Space;
use App\Services\SpaceColours;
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
class UpdateSection extends PijuTool
{
    protected string $name = 'update_section';

    protected string $title = 'Update section';

    protected string $description = 'Rename, recolour or describe a section, or mark it as the space\'s done section; omitted fields stay as they are. Needs the editor role in the space.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'section_id' => $schema->integer()->required()->description('A section id from get_space.'),
            'name' => $schema->string()->max(120),
            'color' => $schema->string()->nullable()->enum(array_merge([''], array_values(SpaceColours::CHOICES)))->description('One of the listed colours; empty or null clears it.'),
            'description' => $schema->string()->nullable()->description('Empty or null clears it.'),
            'is_done_section' => $schema->boolean(),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        self::blankToNull($request, ['color', 'description']);
        $request->validate(['section_id' => 'required|integer|min:1']);
        $all = $request->all();
        $id = (int) $all['section_id'];
        $section = Section::find($id);

        if ($section === null || Space::visibleTo($actor)->find((int) $section->space_id) === null) {
            return Response::error(__('api.command_target_missing'));
        }

        // `array_key_exists`: an explicit null clears, an omitted key is not an instruction.
        $plan = [];
        foreach (['name' => 'section.rename', 'color' => 'section.colour', 'description' => 'section.description', 'is_done_section' => 'section.done'] as $key => $type) {
            if (array_key_exists($key, $all)) {
                $plan[$type] = ['section_id' => $id, $key => $all[$key]];
            }
        }

        if ($plan === []) {
            return Response::error(__('api.mcp_nothing_to_change'));
        }

        // Stop at the first refusal; the answer names what was already applied.
        $applied = [];

        foreach ($plan as $type => $args) {
            $out = $this->runCommand($type, $args, $actor);

            if ($out['status'] !== 'ok') {
                return Response::error(trim(self::refusal($out['error']) . ' ' . ($applied === [] ? '' : __('api.mcp_applied', ['applied' => implode(', ', $applied)]))));
            }

            $applied[] = $type;
        }

        return $this->ok(['section_id' => $id, 'applied' => $applied]);
    }
}
