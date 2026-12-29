<?php

namespace App\Mcp\Tools;

use App\Models\NoteFolder;
use App\Services\TaskNoteService;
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
class UpdateFolder extends PijuTool
{
    protected string $name = 'update_folder';

    protected string $title = 'Update note folder';

    protected string $description = 'Rename a note folder, or move it under another folder of the same space (parent_id null = top level). Needs the editor role. To move a note between folders, use update_note folder_id.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'folder_id' => $schema->integer()->required()->description('A folder id from get_space.'),
            'name' => $schema->string()->max(120),
            'parent_id' => $schema->integer()->nullable()->description('A folder id from get_space; null moves it to the top level.'),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $all = $request->all();
        $v = $request->validate(['folder_id' => 'required|integer|min:1', 'name' => 'sometimes|string|max:120', 'parent_id' => 'nullable|integer|min:1']);

        if (!array_key_exists('name', $all) && !array_key_exists('parent_id', $all)) {
            return Response::error(__('api.mcp_nothing_to_change'));
        }

        $folder = NoteFolder::visibleTo($actor)->find((int) $v['folder_id']);

        if ($folder === null) {
            return Response::error(__('api.command_target_missing'));
        }

        TenantContext::actIn((int) $folder->tenant_id);

        // As NoteController::renameFolder(): both or neither, so a refused rename leaves no move behind.
        $notes = app(TaskNoteService::class);
        $saved = $this->serviceCall(fn () => DB::transaction(function () use ($notes, $folder, $all, $v, $actor) {
            if (array_key_exists('parent_id', $all)) {
                $folder = $notes->moveFolder($folder, isset($v['parent_id']) ? (int) $v['parent_id'] : null, $actor);
            }

            return array_key_exists('name', $all) ? $notes->renameFolder($folder, (string) $v['name'], $actor) : $folder;
        }));

        if ($saved instanceof Response) {
            return $saved;
        }

        return $this->ok(['folder_id' => (int) $saved->id, 'parent_id' => $saved->parent_id === null ? null : (int) $saved->parent_id, 'name' => (string) $saved->name]);
    }
}
