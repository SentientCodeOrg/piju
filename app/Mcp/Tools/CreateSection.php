<?php

namespace App\Mcp\Tools;

use Illuminate\Support\Str;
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
class CreateSection extends PijuTool
{
    protected string $name = 'create_section';

    protected string $title = 'Create section';

    protected string $description = 'Add a section (column) to a space. Needs the editor role there.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'space_id' => $schema->integer()->required()->description('A space id from list_spaces.'),
            'name' => $schema->string()->required()->max(120),
            'is_done_section' => $schema->boolean()->description("Tasks moved here count as done."),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $args = $request->all();
        $data = $this->command('section.create', [
            'space_id' => $args['space_id'] ?? null,
            'name' => $args['name'] ?? null,
            'is_done_section' => $args['is_done_section'] ?? null,
            'client_token' => 'mcp-' . Str::uuid(),
        ], $actor);

        return $data instanceof Response ? $data : $this->ok($data);
    }
}
