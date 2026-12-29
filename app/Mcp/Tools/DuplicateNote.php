<?php

namespace App\Mcp\Tools;

use App\Models\Note;
use App\Services\TaskNoteService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * The note menu's Duplicate: {@see TaskNoteService::duplicate()}, which the phone
 * has no command for, so the row is resolved here and the workspace follows it.
 *
 * @package App\Mcp\Tools
 */
#[IsReadOnly(false)]
#[IsDestructive(false)]
#[IsOpenWorld(false)]
class DuplicateNote extends PijuTool
{
    protected string $name = 'duplicate_note';

    protected string $title = 'Duplicate note';

    protected string $description = 'Copy a note, with its body, folder, labels and files, into the same space, titled "Copy of …". Needs the editor role.';

    public function schema(JsonSchema $schema): array
    {
        return ['note_id' => $schema->integer()->required()];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $v = $request->validate(['note_id' => 'required|integer|min:1']);

        $note = Note::visibleTo($actor)->find((int) $v['note_id']);

        if ($note === null) {
            return Response::error(__('api.command_target_missing'));
        }

        TenantContext::actIn((int) $note->tenant_id);

        $copy = $this->serviceCall(fn () => app(TaskNoteService::class)->duplicate($note, $actor));

        if ($copy instanceof Response) {
            return $copy;
        }

        return $this->ok(['note_id' => (int) $copy->id, 'space_id' => (int) $copy->space_id, 'title' => (string) $copy->title]);
    }
}
