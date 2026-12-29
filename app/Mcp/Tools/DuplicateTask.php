<?php

namespace App\Mcp\Tools;

use App\Models\Task;
use App\Services\AssigneeHasNoAccess;
use App\Services\NoteLinkIndex;
use App\Services\TaskService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * The task menu's Duplicate, as `TaskController::duplicate()` makes it: the title
 * composed here (a translated string), the copy's prose indexed after. No phone
 * command exists for it, so the row is resolved here and the workspace follows it.
 *
 * @package App\Mcp\Tools
 */
#[IsReadOnly(false)]
#[IsDestructive(false)]
#[IsOpenWorld(false)]
class DuplicateTask extends PijuTool
{
    protected string $name = 'duplicate_task';

    protected string $title = 'Duplicate task';

    protected string $description = 'Copy a task, with its sub-tasks, onto every space it is on, titled "Copy of …". '
        . 'Comments, files and completion are not copied. Needs the editor role.';

    public function schema(JsonSchema $schema): array
    {
        return ['task_id' => $schema->integer()->required()];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $v = $request->validate(['task_id' => 'required|integer|min:1']);

        $task = Task::visibleTo($actor)->find((int) $v['task_id']);

        if ($task === null) {
            return Response::error(__('api.command_target_missing'));
        }

        TenantContext::actIn((int) $task->tenant_id);

        $title = mb_substr(__('app.copy_of', ['title' => (string) $task->title]), 0, 255);

        try {
            $copy = $this->serviceCall(fn () => app(TaskService::class)->duplicate($task, $title, $actor));
        } catch (AssigneeHasNoAccess $e) {
            return Response::error($e->getMessage());
        }

        if ($copy instanceof Response) {
            return $copy;
        }

        if (trim((string) ($copy->description ?? '')) !== '') {
            app(NoteLinkIndex::class)->forTask($copy);
        }

        return $this->ok(['task_id' => (int) $copy->id, 'space_id' => (int) $copy->space_id, 'title' => (string) $copy->title]);
    }
}
