<?php

namespace App\Mcp\Tools;

use App\Mcp\Wire;
use App\Models\Task;
use App\Services\SpaceFilters;
use App\Services\TaskDateWindow;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Validation\Rule;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[IsOpenWorld(false)]
class FindTasks extends PijuTool
{
    private const DEFAULT_LIMIT = 25;

    protected string $name = 'find_tasks';


    protected string $title = 'Find tasks';

    protected string $description = 'Search or list tasks across every workspace. Open tasks only unless include_done is true.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'q' => $schema->string()->description('Words in the title or description.'),
            'space_id' => $schema->integer(),
            'workspace_id' => $schema->integer(),
            'assignee' => $schema->string()->description('"me", "none" or a person id.'),
            'due' => $schema->string()->enum(TaskDateWindow::FUTURE),
            'priority' => $schema->string()->enum(['low', 'medium', 'high', 'urgent']),
            'label_id' => $schema->integer(),
            'include_done' => $schema->boolean(),
            'limit' => $schema->integer()->min(1)->max(self::MAX_ROWS)->default(self::DEFAULT_LIMIT),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        // ⚠️ VALIDATED HERE, NOT LEFT TO SpaceFilters: it reads a bad value as
        // "no filter", which widens the result instead of refusing it.
        $v = $request->validate([
            'q' => 'nullable|string|max:' . SpaceFilters::MAX_SEARCH,
            'space_id' => 'nullable|integer|min:1',
            'workspace_id' => 'nullable|integer|min:1',
            'assignee' => ['nullable', 'regex:/^(' . SpaceFilters::ME . '|' . SpaceFilters::UNASSIGNED . '|[1-9]\d*)$/'],
            'due' => ['nullable', Rule::in(TaskDateWindow::FUTURE)],
            'priority' => ['nullable', Rule::in([Task::PRIORITY_LOW, Task::PRIORITY_MEDIUM, Task::PRIORITY_HIGH, Task::PRIORITY_URGENT])],
            'label_id' => 'nullable|integer|min:1',
            'include_done' => 'nullable|boolean',
            'limit' => 'nullable|integer|min:1|max:' . self::MAX_ROWS,
        ]);

        $limit = (int) ($v['limit'] ?? self::DEFAULT_LIMIT);

        $filters = array_filter([
            'q' => $v['q'] ?? null,
            'assignee' => $v['assignee'] ?? null,
            'priority' => $v['priority'] ?? null,
            'due' => $v['due'] ?? null,
            'space' => $v['space_id'] ?? null,
            'workspace' => $v['workspace_id'] ?? null,
            'label' => $v['label_id'] ?? null,
            'done' => filter_var($v['include_done'] ?? false, FILTER_VALIDATE_BOOLEAN) ? null : 'hide',
        ], fn ($value): bool => $value !== null);

        // The recipe SearchController::matches() uses.
        [$tasks, $truncated] = self::capped(
            SpaceFilters::from($filters)->apply(Task::visibleTo($actor)->with(Wire::TASK_WITH), $actor)
                ->orderByRaw('completed_at IS NOT NULL')
                ->orderByRaw('due_date IS NULL')
                ->orderBy('due_date')
                ->orderBy('id')
                ->limit($limit + 1)
                ->get(),
            $limit
        );

        return $this->ok(['tasks' => array_map(fn (Task $task): array => Wire::task($task, $actor), $tasks), 'truncated' => $truncated, 'limit' => $limit]);
    }
}
