<?php

namespace App\Mcp\Tools;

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
class EditComment extends PijuTool
{
    protected string $name = 'edit_comment';

    protected string $title = 'Edit comment';

    protected string $description = 'Edit a comment the person wrote. Replaces its text.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'comment_id' => $schema->integer()->required(),
            'body' => $schema->string()->required()->description('Markdown.'),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $v = $request->validate(['comment_id' => 'required|integer|min:1', 'body' => 'required|string']);

        $data = $this->command('comment.update', $v, $actor);

        return $data instanceof Response ? $data : $this->ok($data);
    }
}
