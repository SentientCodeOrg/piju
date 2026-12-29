<?php

namespace App\Services\Api\Commands;

use App\Models\Task;
use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\TaskService;
use Illuminate\Validation\Rule;

/**
 * `task.update` — edit a task's own fields, refusing a write that has moved
 * underneath the caller since they last read it.
 *
 * ⚠️ `base` IS A PER-FIELD MAP OF WHAT THE CALLER LAST SAW, compared field by
 * field against what is actually stored — see
 * {@see \App\Services\TaskService::splitOnBase()} and `EditBase`. An ABSENT
 * key in `base` claims nothing about that field and is never checked; an
 * EXPLICIT `null` claims "I last saw no value" and IS checked against the
 * column. The two are read with `array_key_exists`, never `isset` — `isset`
 * treats an explicit null the same as an absent key, which would silently
 * stop checking the one claim a caller can make about a field that was
 * empty when they read it.
 *
 * ⚠️ A CONFLICTING FIELD IS DROPPED, NOT THE WHOLE COMMAND. `splitOnBase()`
 * answers per field, so a payload editing three fields where only one has
 * moved still writes the other two — replaying a whole batch because of one
 * stale field would throw away agreement the caller and the server already
 * have. The 409 this handler raises when any field conflicts still reports
 * both halves, `conflicts` and `applied`, so the client can show what landed
 * and re-ask about what did not.
 *
 * Idempotent under replay for the same reason the two-step dance exists at
 * all: a second application with the same `base` either matches the (now
 * updated) row and no-ops, or is caught as a conflict rather than silently
 * overwriting a change that happened in between.
 *
 * @package App\Services\Api\Commands
 */
final class UpdateTask extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'task_id' => ['required', 'integer'],
            'title' => ['sometimes', 'required', 'string', 'max:255'],
            'description' => ['sometimes', 'nullable', 'string'],
            'priority' => ['sometimes', 'nullable', Rule::in([
                Task::PRIORITY_LOW,
                Task::PRIORITY_MEDIUM,
                Task::PRIORITY_HIGH,
                Task::PRIORITY_URGENT,
            ])],
            'base' => ['sometimes', 'array'],
            'base.*' => ['nullable'],
            // A save after leaving a live room while disconnected: the description
            // conflicts unless it already says this (TaskService::splitOnBase()).
            'fork' => ['sometimes', 'boolean'],
        ];
    }

    /**
     * `task_id` is referable: the task whose title, description or priority
     * this command edits may be one this batch created earlier and has not
     * yet been given a real id.
     *
     * @return array<int, string>
     */
    public function taskRefs(): array
    {
        return ['task_id'];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     * @throws CommandFailed 409 `conflict` when any field named in `base` has
     *         moved under the caller.
     */
    public function handle(array $args, int $actorId): array
    {
        $tasks = app(TaskService::class);

        // P8: a description that left its room as the task went to the bin keeps its words (a comment there).
        if (!empty($args['fork']) && array_key_exists('description', $args)
            && ($kept = $tasks->keepForkOnBinned((int) $args['task_id'], (string) $args['description'], $actorId))) {
            $this->logFork('task', (int) $args['task_id'], $actorId, true);

            throw new CommandFailed(409, 'conflict', __('api.command_conflict'), ['conflicts' => $kept, 'applied' => []]);
        }

        $task = $this->task((int) $args['task_id'], $actorId);

        $base = $args['base'] ?? [];
        $edits = array_diff_key($args, ['task_id' => null, 'base' => null, 'fork' => null]);

        $split = $tasks->splitOnBase($task, $edits, $base, $actorId, !empty($args['fork']));

        // ⚠️ APPLIED BEFORE THE CONFLICT IS RAISED, not only on a clean split.
        // `$split['applied'] !== []` covers the partial case — some fields
        // agreed with `base`, some did not — and those that agreed still get
        // written; only a split with conflicts and NOTHING applied skips the
        // write entirely, because `$split['apply']` would then be whatever
        // `array_diff_key($attributes, $checkable)` left over, which is
        // nothing this payload asked to change.
        if ($split['conflicts'] === [] || $split['applied'] !== []) {
            $tasks->update($task, $split['apply'], $actorId);
        }

        if ($split['conflicts'] !== []) {
            if (in_array('description', array_column($split['conflicts'], 'field'), true)) {
                $this->logFork('task', (int) $task->id, $actorId, !empty($args['fork']));
            }

            throw new CommandFailed(409, 'conflict', __('api.command_conflict'), [
                'conflicts' => $split['conflicts'],
                'applied' => $split['applied'],
            ]);
        }

        return [
            'task_id' => (int) $task->id,
            'applied' => $split['applied'],
        ];
    }
}
