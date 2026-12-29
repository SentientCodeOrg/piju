<?php

namespace App\Mcp\Tools;

use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Support\Arr;
use Illuminate\Support\Str;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly(false)]
#[IsDestructive(false)]
#[IsOpenWorld(false)]
class CreateNote extends PijuTool
{
    protected string $name = 'create_note';

    protected string $title = 'Create note';

    protected string $description = 'Create a note in a space.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'space_id' => $schema->integer()->required()->description('A space id from list_spaces.'),
            'title' => $schema->string()->max(200),
            'body' => $schema->string()->description('Markdown.'),
            'folder_id' => $schema->integer()->nullable(),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $request->validate(['space_id' => 'required|integer|min:1']);

        $data = $this->command(
            'note.create',
            Arr::only($request->all(), ['space_id', 'title', 'body', 'folder_id']) + ['client_token' => 'mcp-' . Str::uuid()],
            $actor
        );

        return $data instanceof Response ? $data : $this->ok(Arr::only($data, ['note_id', 'space_id', 'title']));
    }
}
