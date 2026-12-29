<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * Folding one task into another.
 *
 * ⚠️ THE SURVIVOR IS NOT IN THIS PAYLOAD. It is the task in the URL, always —
 * see {@see \App\Services\TaskMergeService}. Two ids and a direction is a
 * shape a caller can send backwards, and backwards here bins the wrong task.
 *
 * ⚠️ AND THE ABSORBED TASK IS VALIDATED AS A NUMBER AND NOTHING MORE, for the
 * reason {@see TaskDependencyRequest} gives: `exists:tasks,id` would confirm to
 * anybody that a given id is a task, which for a private space is already more
 * than the reply should say. Whether it exists, whether this reader may see it
 * and whether it may be merged are the service's questions.
 *
 * @package App\Http\Requests
 */
class TaskMergeRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'from_task_id' => ['required', 'integer', 'min:1'],
        ];
    }
}
