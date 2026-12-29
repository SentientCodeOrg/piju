<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Models\Task;
use Illuminate\Validation\Rule;

/**
 * Changing what kind of thing a task is.
 *
 * The list is closed and it is the model's, not a copy: a fourth kind added to
 * `Task::TYPES` without a screen that can draw it would be a task nobody can
 * see, so the two lists must not be able to drift.
 *
 * ⚠️ Converting to a SUB-TASK is not this endpoint. That is a move in the
 * tree, it needs a parent, and it has its own refusals (cycles, depth) — see
 * {@see ReparentRequest}.
 *
 * @package App\Http\Requests
 */
class ConvertTaskRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'type' => ['required', 'string', Rule::in(Task::TYPES)],
        ];
    }
}
