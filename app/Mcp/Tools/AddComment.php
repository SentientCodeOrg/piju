<?php

namespace App\Mcp\Tools;

use Illuminate\Contracts\JsonSchema\JsonSchema;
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
class AddComment extends PijuTool
{
    protected string $name = 'add_comment';

    protected string $title = 'Add comment';

    protected string $description = 'Comment on a task, as the person.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'task_id' => $schema->integer()->required(),
            'body' => $schema->string()->required()->description('Markdown.'),
            'personal' => $schema->boolean()->description('true keeps it to the person: nobody else on the task sees it.'),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $v = $request->validate(['task_id' => 'required|integer|min:1', 'body' => 'required|string', 'personal' => 'sometimes|boolean']);

        $data = $this->command('comment.create', $v + ['client_token' => 'mcp-' . Str::uuid()], $actor);

        return $data instanceof Response ? $data : $this->ok($data);
    }
}
