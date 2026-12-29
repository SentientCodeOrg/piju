<?php

namespace App\Mcp\Tools;

use App\Mcp\Wire;
use App\Models\Label;
use App\Models\Note;
use App\Models\Section;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\Api\WorkspacePeople;
use App\Services\TaskAccessService;
use App\Services\TaskNoteService;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[IsOpenWorld(false)]
class GetSpace extends PijuTool
{
    protected string $name = 'get_space';

    protected string $title = 'Get space';

    protected string $description = "A space's sections, labels (with colours; shared ones are workspace-wide), note folders as a tree with note counts, and the people who can be assigned.";

    public function schema(JsonSchema $schema): array
    {
        return ['space_id' => $schema->integer()->required()];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $id = (int) $request->validate(['space_id' => 'required|integer|min:1'])['space_id'];
        $space = Space::visibleTo($actor)->find($id);

        if ($space === null) {
            return Response::error(__('api.command_target_missing'));
        }

        [$folders, $moreFolders] = self::capped(app(TaskNoteService::class)->folders($id, $actor)->all());
        $counts = Note::visibleTo($actor)->where('space_id', $id)->whereNotNull('folder_id')
            ->selectRaw('folder_id, count(*) as n')->groupBy('folder_id')->pluck('n', 'folder_id')->map(fn ($n): int => (int) $n)->all();

        $role = app(TaskAccessService::class)->rolesIn([$id], $actor)[$id] ?? null;

        [$sections, $moreSections] = self::capped(Section::where('space_id', $id)->ordered()->limit(self::MAX_ROWS + 1)->get());
        [$labels, $moreLabels] = self::capped(Label::usableOn($id)->orderBy('name')->orderBy('id')->limit(self::MAX_ROWS + 1)->get());
        [$people, $morePeople] = self::capped(array_filter(
            app(WorkspacePeople::class)->inWorkspace($actor, (int) $space->tenant_id),
            fn (array $person): bool => in_array($id, $person['spaces'], true)
        ));

        return $this->ok([
            'space' => Wire::space($space, in_array($role, [SpaceMember::ROLE_EDITOR, SpaceMember::ROLE_OWNER], true)),
            'sections' => array_map(fn (Section $s): array => ['id' => (int) $s->id, 'name' => (string) $s->name, 'color' => $s->color, 'is_done_section' => (bool) $s->is_done_section], $sections),
            'labels' => array_map(fn (Label $l): array => ['id' => (int) $l->id, 'name' => (string) $l->name, 'color' => $l->color, 'shared' => $l->space_id === null], $labels),
            'folders' => Wire::folderTree($folders, $counts),
            'people' => array_map(fn (array $p): array => ['id' => $p['id'], 'name' => $p['name']], $people),
            'truncated' => $moreSections || $moreLabels || $moreFolders || $morePeople,
        ]);
    }
}
