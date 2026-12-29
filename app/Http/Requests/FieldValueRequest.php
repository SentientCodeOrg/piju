<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * Answering one of a board's custom fields.
 *
 * `value` is `present` and nullable: an empty answer is how a field is
 * CLEARED, so the key being absent and the key being null have to be different
 * things — the same reason {@see ReparentRequest} says `present`.
 *
 * What the string may be is not decided here. Only the field's definition knows
 * whether it is a number, a date or one of five choices, so
 * {@see \App\Services\TaskFieldService} validates against that row and
 * REFUSES rather than coercing.
 *
 * @package App\Http\Requests
 */
class FieldValueRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'field_id' => ['required', 'integer'],
            // 2000 is a hard ceiling on a TEXT column, not a business rule: a
            // custom field is a fact about a task, not a place to write prose.
            'value' => ['present', 'nullable', 'string', 'max:2000'],
        ];
    }
}
