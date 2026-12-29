<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * Assigning a task, or clearing its assignee with a null.
 *
 * @package App\Http\Requests
 */
class AssignTaskRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'assigned_to' => ['nullable', 'integer', 'exists:users,id'],
        ];
    }
}
