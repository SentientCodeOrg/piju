<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * Drawing or cutting one dependency.
 *
 * ⚠️ THE OTHER TASK IS VALIDATED AS A NUMBER AND NOTHING MORE. Whether it
 * exists, whether it is on the same board, and whether the reader may touch it
 * are {@see \App\Services\TaskDependencyService}'s questions — and an
 * `exists:tasks,id` rule here would answer the first of them to anybody, which
 * for a private board is already more than the reply should reveal.
 *
 * @package App\Http\Requests
 */
class TaskDependencyRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'blocker_task_id' => ['required', 'integer', 'min:1'],
        ];
    }
}
