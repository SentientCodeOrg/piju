<?php

namespace App\Services\Api\Commands;

use App\Http\Requests\TaskRequest;
use App\Models\Task;
use App\Services\Api\TaskCommand;
use App\Services\RecurrenceRule;
use App\Services\TaskService;
use Illuminate\Validation\Rule;

/**
 * `task.create` — add a task to a space.
 *
 * ⚠️ `client_token` IS WHAT MAKES THIS IDEMPOTENT UNDER REPLAY, not anything
 * this handler does itself. `TaskService::insert()` carries a globally unique
 * index on the column, so a retried command that names the same token gets
 * the SAME task back rather than a second one — see the catch around
 * `uniq_tasks_client_token` in {@see \App\Services\TaskService::insert()}. A
 * client that omits `client_token` has no such protection: a replayed create
 * with no token makes a genuine duplicate, because nothing distinguishes it
 * from a second, unrelated create with the same fields.
 *
 * Rules copied from {@see \App\Http\Requests\TaskRequest}'s create branch
 * (`editing() === false`) — the subset this command accepts, kept in step by
 * hand rather than by sharing the class, since the web's rules are free to
 * move under an app-store build this API may not (see the class docblock on
 * {@see TaskCommand}).
 *
 * @package App\Services\Api\Commands
 */
final class CreateTask extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'space_id' => ['required', 'integer'],
            'title' => ['required', 'string', 'max:255'],
            'client_token' => ['nullable', 'string', 'max:64'],
            'description' => ['nullable', 'string'],
            'source_url' => [
                'nullable',
                'string',
                'max:' . TaskRequest::SOURCE_URL_MAX_LENGTH,
                'regex:/^https?:\/\//i',
                'url',
            ],
            'section_id' => ['nullable', 'integer'],
            'parent_task_id' => ['nullable', 'integer'],
            'assigned_to' => ['nullable', 'integer', 'exists:users,id'],
            'label_ids' => ['nullable', 'array', 'max:20'],
            'label_ids.*' => ['integer'],
            // Copied from TaskRequest, same reason and same cap — see there.
            'new_labels' => ['nullable', 'array', 'max:5'],
            'new_labels.*' => ['nullable', 'string', 'max:60'],
            'start_date' => ['nullable', 'date', 'before_or_equal:due_date'],
            'due_date' => ['nullable', 'date'],
            'due_time' => ['nullable', 'date_format:H:i'],
            'duration_minutes' => ['nullable', 'integer', 'min:5', 'max:1440'],
            'priority' => ['nullable', Rule::in([
                Task::PRIORITY_LOW,
                Task::PRIORITY_MEDIUM,
                Task::PRIORITY_HIGH,
                Task::PRIORITY_URGENT,
            ])],
            // Copied from TaskRequest, same reason and the same three fields
            // the grammar can say — see there.
            'repeat' => ['nullable', 'array'],
            'repeat.frequency' => [
                'required_with:repeat',
                Rule::in(RecurrenceRule::FREQUENCIES),
            ],
            'repeat.interval' => ['nullable', 'integer', 'min:1', 'max:' . RecurrenceRule::MAX_INTERVAL],
            'repeat.weekdays' => [
                'nullable',
                'string',
                'regex:/^[1-7](,[1-7])*$/',
                'prohibited_unless:repeat.frequency,' . RecurrenceRule::WEEKLY,
            ],
        ];
    }

    /**
     * `parent_task_id` is referable: this task may be created as a sub-task
     * of a task minted earlier in the same batch.
     *
     * @return array<int, string>
     */
    public function taskRefs(): array
    {
        return ['parent_task_id'];
    }

    /**
     * The one command that brings a task into being, and so the only one that
     * may be given a `temp_id` for the rest of the batch to name.
     *
     * @return bool
     */
    public function mintsTask(): bool
    {
        return true;
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     */
    public function handle(array $args, int $actorId): array
    {
        $space = $this->space((int) $args['space_id'], $actorId);

        $attributes = array_diff_key($args, ['space_id' => null]);

        $task = app(TaskService::class)->create((int) $space->id, $attributes, $actorId);

        return ['task_id' => (int) $task->id];
    }
}
