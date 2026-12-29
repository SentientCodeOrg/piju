<?php

namespace App\Mcp\Tools;

use App\Mcp\Wire;
use App\Models\Section;
use App\Models\Space;
use App\Models\Task;
use App\Services\Api\TaskCommandRunner;
use App\Services\AssigneeHasNoAccess;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskRuleViolation;
use App\Services\TaskService;
use App\Support\Tenancy\TenantContext;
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
class UpdateTask extends PijuTool
{
    protected string $name = 'update_task';

    protected string $title = 'Update task';

    protected string $description = "Change any of a task's fields; omitted fields stay as they are. "
        . 'done:true completes it, done:false reopens it. A null clears a date, the assignee or the description. '
        . 'space_id (from list_spaces) moves it, with its sub-tasks, to another space in the same workspace, '
        . 'unsectioned unless section_id names a section of that space; the answer carries the new space_id. '
        . 'A space_id the task is already on moves nothing: it says which space section_id belongs to.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'task_id' => $schema->integer()->required(),
            'space_id' => $schema->integer()->description('Move it to this space (an id from list_spaces). A sub-task cannot move on its own. A space it is already on only picks the board section_id belongs to.'),
            'title' => $schema->string()->max(255),
            'at' => $schema->string()->enum([TaskService::AT_START, TaskService::AT_END])
                ->description('Where it lands in its section when section_id or at is sent. Default end.'),
            'label_ids' => $schema->array()->items($schema->integer())->description('The whole set of labels (max 50).'),
            'done' => $schema->boolean(),
        ] + $this->taskFields($schema);
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $request->validate(['task_id' => 'required|integer|min:1', 'space_id' => 'nullable|integer|min:1', 'done' => 'nullable|boolean']);

        $all = $request->all();
        $id = (int) $all['task_id'];
        $task = Task::visibleTo($actor)->find($id);

        if ($task === null) {
            return Response::error(__('api.command_target_missing'));
        }

        if (($refused = $this->repeatOrRemindersRefusal($all)) !== null) {
            return $refused;
        }

        // ⚠️ A NEW HOME IS THE WEB'S "MOVE TO SPACE", TaskService::moveToSpace(), with all its
        // refusals — and ONLY for a board the task is not on yet. moveToSpace() also takes it off
        // every other board, so a space_id naming its home, or a board it is linked onto, is not a
        // move: it says which board section_id is a column of. That is what get_task hands an
        // agent that sees the task only through a link (Wire::task()), and echoing it back must
        // not pull the task off a home that agent cannot even see.
        $home = (int) $task->space_id;
        $target = isset($all['space_id']) ? (int) $all['space_id'] : null;

        if ($target !== null && $target !== $home && Space::visibleTo($actor)->find($target) === null) {
            return Response::error(__('api.command_target_missing'));
        }

        $onBoard = $target === null || $target === $home || $task->links()->where('space_id', $target)->exists();
        $rehome = !$onBoard;

        // No space_id but a section_id: the board that section is a column of, when the task is
        // linked there — the section_id get_task gave a link-only agent is that board's, not the
        // home's. Any other section still resolves against the home, and is refused there.
        $board = $onBoard ? $target : null;

        if ($target === null && isset($all['section_id'])) {
            $of = (int) Section::whereKey((int) $all['section_id'])->value('space_id');
            $board = $of !== $home && in_array($of, app(TaskAccessService::class)->visibleSpaceIds($actor), true)
                && $task->links()->where('space_id', $of)->exists() ? $of : null;
        }

        $board = $board === $home ? null : $board;

        // Asked before the move, so a section of another board refuses with nothing applied.
        if ($rehome && isset($all['section_id']) && !Section::where('space_id', $target)->whereKey((int) $all['section_id'])->exists()) {
            return Response::error(TaskRuleViolation::sectionBelongsToAnotherSpace()->getMessage());
        }

        // The fixed order, and only the commands the agent's keys call for.
        // `array_key_exists`, not isset: an explicit null (unassign, clear a
        // date) is an instruction, an omitted key is not.
        $plan = [];
        $with = fn (array $args): array => ['task_id' => $id] + $args;

        if ($rehome) {
            $plan['task.space'] = $with(['space_id' => $target]);
        }

        if (array_key_exists('section_id', $all) || array_key_exists('at', $all)) {
            // ⚠️ `task.move` READS AN ABSENT section_id AS "UNSECTIONED", so an
            // omitted one is sent as the section the task is in now — on the
            // board being arranged. A linked board is named to `task.move`
            // exactly as the web's per-board section picker names it; that
            // rearranges that board and touches no other.
            $plan['task.move'] = $with([
                'section_id' => array_key_exists('section_id', $all)
                    ? $all['section_id']
                    : ($rehome ? null : $task->links()->where($board === null ? ['is_home' => true] : ['space_id' => $board])->value('section_id')),
                'at' => $all['at'] ?? TaskService::AT_END,
            ] + ($board === null ? [] : ['space_id' => $board]));
        }

        $plan['task.update'] = $with(Arr::only($all, ['title', 'description', 'priority']));
        $plan['task.schedule'] = $with(Arr::only($all, ['start_date', 'due_date', 'due_time', 'duration_minutes']));
        $plan['task.assign'] = $with(array_key_exists('assigned_to', $all) ? ['assigned_to' => $all['assigned_to']] : []);
        $plan['task.labels'] = $with(array_key_exists('label_ids', $all) ? ['label_ids' => $all['label_ids'] ?? []] : []);
        $plan['task.repeat'] = $with(array_key_exists('repeat', $all) ? ['rule' => $all['repeat']] : []);
        $plan['task.reminders'] = $with(array_key_exists('reminders', $all) ? ['reminders' => $all['reminders'] ?? []] : []);

        // Every entry carries task_id; one with nothing else has nothing to say.
        $plan = array_filter($plan, fn (array $args): bool => count($args) > 1);

        if (isset($all['done'])) {
            $plan[filter_var($all['done'], FILTER_VALIDATE_BOOLEAN) ? 'task.complete' : 'task.reopen'] = $with([]);
        }

        if ($plan === [] && $target === null) {
            return Response::error(__('api.mcp_nothing_to_change'));
        }

        // Every command's own rules, before ANY of them writes: a bad field
        // means nothing is applied. Access and rule refusals still stop at the first.
        $runner = app(TaskCommandRunner::class);

        foreach (array_keys(Arr::except($plan, 'task.space')) as $type) {
            if (($errors = $runner->invalidFields($type, $plan[$type])) !== []) {
                return Response::error(self::refusal(['message' => __('api.command_invalid_args'), 'errors' => $errors]));
            }
        }

        $applied = [];

        foreach ($plan as $type => $args) {
            $out = $type === 'task.space' ? $this->moveToSpace($task, $target, $actor) : $this->runCommand($type, $args, $actor);

            if ($out['status'] !== 'ok') {
                return Response::error(trim(self::refusal($out['error']) . ' ' . ($applied === []
                    ? ''
                    : __('api.mcp_applied', ['applied' => implode(', ', $applied)]))));
            }

            $applied[] = $type;
        }

        return $this->ok([
            'applied' => $applied,
            'task' => Wire::task(Task::visibleTo($actor)->with(Wire::TASK_WITH)->findOrFail($id), $actor),
        ]);
    }

    /**
     * The web's move-to-space, answered in the runner's shape.
     *
     * @return array{status: string, error?: array{message: string}}
     */
    private function moveToSpace(Task $task, int $spaceId, int $actor): array
    {
        TenantContext::actIn((int) $task->tenant_id);

        try {
            app(TaskService::class)->moveToSpace($task, $spaceId, $actor);
        } catch (TaskAccessDenied $denied) {
            // As serviceCall(): no role at all reads "not found".
            return ['status' => 'error', 'error' => ['message' => $denied->hadAnyRole ? $denied->getMessage() : __('api.command_target_missing')]];
        } catch (TaskRuleViolation|AssigneeHasNoAccess $refused) {
            return ['status' => 'error', 'error' => ['message' => $refused->getMessage()]];
        }

        return ['status' => 'ok'];
    }
}
