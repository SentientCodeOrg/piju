<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Models\Task;
use App\Services\TaskBulkService;
use Illuminate\Validation\Rule;

/**
 * One act, aimed at many tasks.
 *
 * ⚠️ `action` IS CHECKED AGAINST THE SERVICE'S OWN LIST, not against a copy of
 * it. A second literal here is one that keeps its old contents the day an act
 * is added or dropped, and this is the gate — the switch in the service treats
 * an unknown act as unreachable.
 *
 * ⚠️ `priority` IS THE ONE ARGUMENT THAT MUST BE CHECKED HERE. TaskService's
 * update() fills whatever it is handed, so an unvalidated string would be
 * written into the column and then drawn as a chip nobody has a colour for.
 * `assigned_to` and `section_id` are deliberately only `integer`: WHICH person
 * and WHICH section are legal depends on the space, and the service is where
 * that lives — an `exists` rule here would accept anybody in `admins` and any
 * section of any board.
 *
 * ⚠️ AND BOTH ARE `present_if` RATHER THAN `required_if`, because "nobody" and
 * "no section" are answers — unassigning a batch and emptying it out of its
 * sections are the two most likely bulk edits after completing one. But ABSENT
 * and null have to be different things, which is the rule ReparentRequest
 * spells out for `parent_task_id`: without it, a payload that forgot the key
 * reads as "give all of these to nobody", which is a destructive answer to a
 * question nobody asked.
 *
 * @package App\Http\Requests
 */
class BulkRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            // ⚠️ CAPPED HERE AS WELL AS IN THE SERVICE. The service's cap is
            // checked AFTER array_unique, so without this a payload of a
            // hundred thousand copies of one id paid for a hundred thousand
            // `integer` checks and an array_unique over all of them before the
            // cap saw a single task and let it through.
            'task_ids' => ['required', 'array', 'min:1', 'max:' . TaskBulkService::MAX],
            'task_ids.*' => ['integer'],
            'action' => ['required', 'string', Rule::in(TaskBulkService::ACTIONS)],
            'priority' => ['required_if:action,' . TaskBulkService::PRIORITY, Rule::in([
                Task::PRIORITY_LOW,
                Task::PRIORITY_MEDIUM,
                Task::PRIORITY_HIGH,
                Task::PRIORITY_URGENT,
            ])],
            'assigned_to' => [
                'present_if:action,' . TaskBulkService::ASSIGN,
                'nullable',
                'integer',
            ],
            'section_id' => [
                'present_if:action,' . TaskBulkService::SECTION,
                'nullable',
                'integer',
            ],
            // null clears the deadline — present_if for the same reason as above.
            'due_date' => [
                'present_if:action,' . TaskBulkService::DUE,
                'nullable',
                'date_format:Y-m-d',
            ],
        ];
    }
}
