<?php

namespace App\Mcp\Tools;

use App\Http\Controllers\SearchController;
use App\Mcp\Wire;
use App\Models\Attachment;
use App\Models\Note;
use App\Models\Task;
use App\Services\SpaceFilters;
use App\Services\TaskAccessService;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Database\Eloquent\Collection as EloquentCollection;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * Tasks, notes and files in one question — {@see SearchController::answer()},
 * the recipe the web's search page and quick-search modal run, so the three
 * scopes and their `visibleTo()` seams are never restated here.
 *
 * @package App\Mcp\Tools
 */
#[IsReadOnly]
#[IsOpenWorld(false)]
class Search extends PijuTool
{
    private const DEFAULT_LIMIT = 20;

    protected string $name = 'search';


    protected string $title = 'Search';

    protected string $description = 'Search everything the person can see at once: tasks (title, description), notes (title, body) and files (by name). '
        . 'Open tasks only unless include_done is true. For task filters (assignee, due, label) use find_tasks.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'q' => $schema->string()->required(),
            'space_id' => $schema->integer(),
            'workspace_id' => $schema->integer(),
            'include_done' => $schema->boolean(),
            'limit' => $schema->integer()->min(1)->max(self::MAX_ROWS)->default(self::DEFAULT_LIMIT)->description('Per kind.'),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $v = $request->validate([
            'q' => 'required|string|max:' . SpaceFilters::MAX_SEARCH,
            'space_id' => 'nullable|integer|min:1',
            'workspace_id' => 'nullable|integer|min:1',
            'include_done' => 'nullable|boolean',
            'limit' => 'nullable|integer|min:1|max:' . self::MAX_ROWS,
        ]);

        $limit = (int) ($v['limit'] ?? self::DEFAULT_LIMIT);
        $term = trim($v['q']);
        $where = array_filter(['q' => $term, 'space' => $v['space_id'] ?? null, 'workspace' => $v['workspace_id'] ?? null], fn ($value): bool => $value !== null);
        $search = app(SearchController::class);

        // ⚠️ TWO ASKS: `done` is a task filter, and under any task filter the
        // notes and files stand down (SpaceFilters::narrowsBeyond()).
        $done = filter_var($v['include_done'] ?? false, FILTER_VALIDATE_BOOLEAN) ? [] : ['done' => 'hide'];
        $found = ['tasks' => $search->answer(SpaceFilters::from($where + $done), ['task'], $actor)['tasks']]
            + $search->answer(SpaceFilters::from($where), ['note', 'file'], $actor);

        [$tasks, $tasksTruncated] = self::capped($found['tasks'], $limit);
        [$notes, $notesTruncated] = self::capped($found['notes'], $limit);
        [$files, $filesTruncated] = self::capped($found['files'], $limit);

        // `answer()` loads space, labels and assignee; Wire::task() reads `links`
        // and, for a task whose home is not the agent's, `spaces` too.
        (new EloquentCollection($tasks))->load(['links', 'spaces']);
        $visible = app(TaskAccessService::class)->visibleSpaceIds($actor);

        return $this->ok([
            'tasks' => array_map(fn (Task $task): array => Wire::task($task, $actor), $tasks),
            'tasks_truncated' => $tasksTruncated,
            'notes' => array_map(fn (Note $n): array => Wire::note($n, $term), $notes),
            'notes_truncated' => $notesTruncated,
            'files' => array_map(fn (Attachment $a): array => [
                'id' => (int) $a->id,
                'filename' => (string) $a->original_name,
                'mime_type' => $a->mime_type,
                'size_bytes' => (int) $a->size_bytes,
                'task_id' => $a->task_id === null ? null : (int) $a->task_id,
                'note_id' => $a->note_id === null ? null : (int) $a->note_id,
                // ⚠️ A TASK'S FILE NAMES THE BOARD THE AGENT SEES IT ON, never a
                // private home ({@see Task::shownSpace()}).
                'space_id' => ($space = $a->task_id !== null ? $a->task?->shownSpace($visible)?->id : $a->note?->space_id) === null ? null : (int) $space,
            ], $files),
            'files_truncated' => $filesTruncated,
            'limit' => $limit,
        ]);
    }
}
