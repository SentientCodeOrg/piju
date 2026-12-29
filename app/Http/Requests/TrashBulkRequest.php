<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\TaskTrashService;
use Illuminate\Validation\Rule;

/**
 * One act, aimed at many rows of the bin.
 *
 * ⚠️ TWO ACTS, AND ONE OF THEM CANNOT BE UNDONE. `restore` puts tasks back;
 * `purge` hard-deletes them, files and all, with no window left afterwards.
 * They travel on one endpoint because the screen offers them side by side over
 * one selection — the difference is made in {@see TaskTrashService}, which
 * checks the actor's role on every task either way.
 *
 * ⚠️ `action` IS CHECKED AGAINST THE SERVICE'S OWN LIST, not against a copy of
 * it — the rule {@see BulkRequest} spells out. A second literal here is one
 * that keeps its old contents the day an act is added or dropped, and this is
 * the gate: the controller dispatches on the same constants.
 *
 * ⚠️ CAPPED HERE AS WELL AS IN THE SERVICE, for the reason BulkRequest also
 * gives: the service's cap is applied AFTER `array_unique`, so without this a
 * payload of a hundred thousand copies of one id pays for a hundred thousand
 * `integer` checks before the cap sees a single task.
 *
 * @package App\Http\Requests
 */
class TrashBulkRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'task_ids' => ['required_without:note_ids', 'array', 'max:' . TaskTrashService::MAX_BULK],
            'task_ids.*' => ['integer'],
            // Honoured only with `kinds` naming note: an old client sends none.
            'note_ids' => ['required_without:task_ids', 'array', 'max:' . TaskTrashService::MAX_BULK],
            'note_ids.*' => ['integer'],
            'action' => ['required', 'string', Rule::in(TaskTrashService::ACTIONS)],
        ];
    }
}
