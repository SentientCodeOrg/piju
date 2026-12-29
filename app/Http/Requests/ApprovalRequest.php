<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Models\Task;
use Illuminate\Validation\Rule;

/**
 * Answering an approval.
 *
 * ⚠️ `changes_requested` is an outcome, not a refusal to answer. It leaves the
 * task OPEN — the one answer that is not an ending — which is why the service
 * cannot infer the outcome from whether the task was completed.
 *
 * @package App\Http\Requests
 */
class ApprovalRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'outcome' => ['required', 'string', Rule::in(Task::APPROVAL_OUTCOMES)],
        ];
    }
}
