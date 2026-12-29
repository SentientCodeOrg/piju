<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * Setting the labels on a task.
 *
 * The whole set arrives, so an empty array is meaningful — it clears them —
 * and `present` rather than `required` is what lets it through: `required`
 * rejects `[]`, which would make "remove the last label" the one edit the
 * endpoint could not express.
 *
 * ⚠️ No `exists:task_labels,id` rule. A label from a space the actor cannot see
 * would fail that rule with a message confirming which ids are real;
 * `TaskService::setLabels()` drops unknown ids silently instead, which is the
 * same outcome without the probe.
 *
 * @package App\Http\Requests
 */
class TaskLabelsRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'label_ids' => ['present', 'array', 'max:50'],
            'label_ids.*' => ['integer', 'min:1'],
        ];
    }
}
