<?php

namespace App\Mcp\Tools;

use App\Mcp\Wire;
use App\Models\Note;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[IsOpenWorld(false)]
class GetNote extends PijuTool
{
    protected string $name = 'get_note';

    protected string $title = 'Get note';

    protected string $description = "One note's full Markdown body, its attached files (read one with get_attachment), and the `base` to pass to update_note.";

    public function schema(JsonSchema $schema): array
    {
        return ['note_id' => $schema->integer()->required()];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $id = (int) $request->validate(['note_id' => 'required|integer|min:1'])['note_id'];
        $note = Note::visibleTo($actor)->find($id);

        return $note === null ? Response::error(__('api.command_target_missing')) : $this->ok(Wire::noteFull($note));
    }
}
