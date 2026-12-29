<?php

namespace App\Mcp\Tools;

use App\Mcp\Wire;
use App\Models\Task;
use App\Services\TaskAccessDenied;
use App\Services\TaskSpaceService;
use App\Services\Api\TaskCommandRunner;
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
class CreateTask extends PijuTool
{
    protected string $name = 'create_task';

    protected string $title = 'Create task';

    protected string $description = "Create a task. Without space_id it goes to the person's own My tasks.";

    public function schema(JsonSchema $schema): array
    {
        return [
            'title' => $schema->string()->required()->max(255),
            'space_id' => $schema->integer()->description('A space id from list_spaces. Omit for My tasks.'),
            'label_ids' => $schema->array()->items($schema->integer())->description('Existing label ids from get_space (max 20).'),
            'new_labels' => $schema->array()->items($schema->string())->description('Names of labels to create (max 5).'),
            'parent_task_id' => $schema->integer()->description('Makes this a subtask.'),
        ] + $this->taskFields($schema);
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $request->validate(['title' => 'required|string', 'space_id' => 'nullable|integer|min:1']);

        $args = Arr::only($request->all(), [
            'title', 'description', 'priority', 'start_date', 'due_date', 'due_time', 'duration_minutes',
            'assigned_to', 'section_id', 'parent_task_id', 'label_ids', 'new_labels',
        ]);

        try {
            $args['space_id'] = $request->get('space_id') ?? app(TaskSpaceService::class)->personalFor($actor)->id;
        } catch (TaskAccessDenied) {
            return Response::error(__('api.mcp_needs_space'));
        }

        // Reminders and repeat are their own commands, run after the create:
        // their shapes are checked first, so a bad one creates nothing.
        $all = $request->all();
        $then = array_filter([
            'task.repeat' => array_key_exists('repeat', $all) ? ['rule' => $all['repeat']] : null,
            'task.reminders' => array_key_exists('reminders', $all) ? ['reminders' => $all['reminders'] ?? []] : null,
        ], fn ($args): bool => $args !== null);
        $runner = app(TaskCommandRunner::class);

        if (($refused = $this->repeatOrRemindersRefusal($all)) !== null) {
            return $refused;
        }

        foreach ($then as $type => $extra) {
            if (($errors = $runner->invalidFields($type, ['task_id' => 1] + $extra)) !== []) {
                return Response::error(self::refusal(['message' => __('api.command_invalid_args'), 'errors' => $errors]));
            }
        }

        $data = $this->command('task.create', $args + ['client_token' => 'mcp-' . Str::uuid()], $actor);

        if ($data instanceof Response) {
            return $data;
        }

        foreach ($then as $type => $extra) {
            $out = $this->runCommand($type, ['task_id' => (int) $data['task_id']] + $extra, $actor);

            if ($out['status'] !== 'ok') {
                // The task exists: say so, with its id, so the agent fixes it with update_task.
                return Response::error(trim(self::refusal($out['error']) . ' ' . __('api.mcp_applied', ['applied' => 'task.create #' . $data['task_id']])));
            }
        }

        return $this->ok(Wire::task(Task::visibleTo($actor)->with(Wire::TASK_WITH)->findOrFail($data['task_id']), $actor));
    }
}
