<?php

namespace App\Mcp\Tools;

use App\Models\Section;
use App\Models\Space;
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
class ReorderSections extends PijuTool
{
    protected string $name = 'reorder_sections';

    protected string $title = 'Reorder sections';

    protected string $description = "Set a space's section order. Send every section id of the space once, in the order wanted. A space with more than 100 sections is reordered in PiJu. Needs the editor role there.";

    public function schema(JsonSchema $schema): array
    {
        return [
            'space_id' => $schema->integer()->required()->description('A space id from list_spaces.'),
            'section_ids' => $schema->array()->items($schema->integer())->required()->description('Every section id from get_space, once each.'),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $v = $request->validate(['space_id' => 'required|integer|min:1', 'section_ids' => 'required|array', 'section_ids.*' => 'integer']);
        $spaceId = (int) $v['space_id'];

        if (Space::visibleTo($actor)->find($spaceId) === null) {
            return Response::error(__('api.command_target_missing'));
        }

        // ⚠️ The command reranks only the ids it is given, so a partial list would scramble the rest.
        $ids = array_map('intval', $v['section_ids']);
        $whole = Section::where('space_id', $spaceId)->pluck('id')->map(fn ($i): int => (int) $i)->all();

        if (count($ids) !== count(array_unique($ids)) || array_diff($ids, $whole) !== [] || array_diff($whole, $ids) !== []) {
            return Response::error(__('api.mcp_sections_whole'));
        }

        $data = $this->command('section.reorder', ['space_id' => $spaceId, 'section_ids' => $ids], $actor);

        return $data instanceof Response ? $data : $this->ok(['space_id' => $spaceId, 'section_ids' => $ids]);
    }
}
