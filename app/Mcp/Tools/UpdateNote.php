<?php

namespace App\Mcp\Tools;

use App\Models\Note;
use App\Services\NoteVersions;
use App\Services\TaskAccessService;
use Illuminate\Support\Facades\DB;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Support\Arr;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly(false)]
#[IsDestructive(false)]
#[IsOpenWorld(false)]
class UpdateNote extends PijuTool
{
    protected string $name = 'update_note';

    protected string $title = 'Update note';

    protected string $description = "Replace a note's title and/or body. Call get_note first and pass its `base` with any body.";

    public function schema(JsonSchema $schema): array
    {
        return [
            'note_id' => $schema->integer()->required(),
            'title' => $schema->string()->max(200),
            'body' => $schema->string()->description('The whole new Markdown body.'),
            'folder_id' => $schema->integer()->nullable(),
            'base' => $schema->string()->description('The base from get_note. Required with body.'),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $request->validate(['note_id' => 'required|integer|min:1', 'base' => 'nullable|string']);

        $all = $request->all();
        $fields = Arr::only($all, ['title', 'body', 'folder_id']);

        if ($fields === []) {
            return Response::error(__('api.mcp_nothing_to_change'));
        }

        $withBody = array_key_exists('body', $fields);

        if ($withBody && !isset($all['base'])) {
            return Response::error(__('api.mcp_base_required'));
        }

        $note = Note::visibleTo($actor)->find((int) $all['note_id']);

        if ($note === null) {
            return Response::error(__('api.command_target_missing'));
        }

        if ($withBody) {
            // ⚠️ THE COMPARISON IS HERE, NOT IN THE COMMAND. Its own lock skips
            // the version when the same person wrote last inside ten minutes,
            // and the agent writes as that person: a stale body would simply
            // replace theirs. So a stale base never reaches the command.
            $stored = (string) ($note->body ?? '');

            if (!hash_equals(sha1($stored), (string) $all['base'])) {
                return Response::error(__('api.mcp_note_changed'));
            }

            $fields['base'] = ['body' => $stored];
        }

        // ⚠️ A BODY REPLACED BY THE AGENT IS KEPT FIRST, UNCONDITIONALLY: the
        // command's keepIfDue() adds none when the same person wrote inside ten
        // minutes, and the agent writes as that person. Nothing here deletes.
        // ⚠️ ONLY FOR A WRITER: keep() prunes past the cap and the command's refusal
        // comes back as a value, so the transaction would commit a viewer's prune.
        $data = DB::transaction(function () use ($withBody, $note, $fields, $actor) {
            if ($withBody && app(TaskAccessService::class)->canEdit((int) $note->space_id, $actor)) {
                app(NoteVersions::class)->keep($note);
            }

            return $this->command('note.update', ['note_id' => (int) $note->id] + $fields, $actor);
        });

        return $data instanceof Response ? $data : $this->ok(Arr::only($data, ['note_id', 'title', 'updated_at', 'forked']));
    }
}
