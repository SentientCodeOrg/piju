<?php

namespace App\Mcp\Tools;

use App\Mcp\Wire;
use App\Models\Task;
use App\Services\TaskRecurrenceService;
use App\Services\TaskReminders;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[IsOpenWorld(false)]
class GetTask extends PijuTool
{
    private const COMMENTS = 50;

    protected string $name = 'get_task';


    protected string $title = 'Get task';

    protected string $description = 'One task in full: description, subtasks, the latest comments (the person\'s own personal notes are marked personal: true), the attached files (read one with get_attachment), the person\'s own reminders and how it repeats.';

    public function schema(JsonSchema $schema): array
    {
        return ['task_id' => $schema->integer()->required()];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $id = (int) $request->validate(['task_id' => 'required|integer|min:1'])['task_id'];
        $task = Task::visibleTo($actor)->with(Wire::TASK_WITH)->find($id);

        if ($task === null) {
            return Response::error(__('api.command_target_missing'));
        }

        $subtasks = $task->subtasks()->visibleTo($actor)->with(Wire::TASK_WITH)->inSiblingOrder()->limit(self::MAX_ROWS)->get();

        // Newest first to take the latest, then back to reading order.
        [$comments, $truncated] = self::capped(
            $task->comments()->forReader($actor)->with('author')->orderByDesc('created_at')->orderByDesc('id')->limit(self::COMMENTS + 1)->get(),
            self::COMMENTS
        );

        return $this->ok(Wire::taskFull($task, $subtasks, array_reverse($comments), $truncated, $actor) + [
            'reminders' => app(TaskReminders::class)->forTask($id, $actor),
            'repeat' => TaskRecurrenceService::wire(app(TaskRecurrenceService::class)->ruleFor($id)),
        ]);
    }
}
