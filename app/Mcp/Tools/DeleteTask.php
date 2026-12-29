<?php

namespace App\Mcp\Tools;

use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * `task.delete`: a SOFT delete, the web's own. The task (with its sub-tasks) goes to
 * the Trash for 90 days, where the person restores it; the owner asked for it on
 * 2026-10-20 so his agent can remove a task it created when he says so.
 *
 * @package App\Mcp\Tools
 */
#[IsReadOnly(false)]
#[IsDestructive(true)]
#[IsOpenWorld(false)]
class DeleteTask extends PijuTool
{
    protected string $name = 'delete_task';

    protected string $title = 'Delete task';

    protected string $description = 'Move a task, with its sub-tasks, to the Trash; the person can restore it there for 90 days. '
        . 'Only when the person asked for this task to be deleted.';

    public function schema(JsonSchema $schema): array
    {
        return ['task_id' => $schema->integer()->required()];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $v = $request->validate(['task_id' => 'required|integer|min:1']);

        $data = $this->command('task.delete', $v, $actor);

        return $data instanceof Response ? $data : $this->ok($data);
    }
}
