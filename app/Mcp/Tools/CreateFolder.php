<?php

namespace App\Mcp\Tools;

use App\Models\Space;
use App\Services\TaskNoteService;
use App\Support\Tenancy\TenantContext;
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
class CreateFolder extends PijuTool
{
    protected string $name = 'create_folder';

    protected string $title = 'Create note folder';

    protected string $description = 'Create a note folder in a space, optionally inside another folder of the same space (3 levels at most). Needs the editor role. A name already used at that level returns the existing folder.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'space_id' => $schema->integer()->required()->description('A space id from list_spaces.'),
            'name' => $schema->string()->required()->max(120),
            'parent_id' => $schema->integer()->nullable()->description('A folder id from get_space; omit for the top level.'),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        // NoteFolderRequest's rules for a create.
        $v = $request->validate(['space_id' => 'required|integer|min:1', 'name' => 'required|string|max:120', 'parent_id' => 'nullable|integer|min:1']);
        $space = Space::visibleTo($actor)->find((int) $v['space_id']);

        if ($space === null) {
            return Response::error(__('api.command_target_missing'));
        }

        TenantContext::actIn((int) $space->tenant_id);

        $folder = $this->serviceCall(fn () => app(TaskNoteService::class)->createFolder((int) $space->id, (string) $v['name'], $actor, isset($v['parent_id']) ? (int) $v['parent_id'] : null));

        if ($folder instanceof Response) {
            return $folder;
        }

        return $this->ok(['folder_id' => (int) $folder->id, 'space_id' => (int) $folder->space_id, 'parent_id' => $folder->parent_id === null ? null : (int) $folder->parent_id, 'name' => (string) $folder->name]);
    }
}
