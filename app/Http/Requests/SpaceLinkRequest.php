<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * Putting a task on a board, taking it off one, or naming a new home.
 *
 * Always a POST — `PreventRequestForgery` covers a POST and exempts a GET
 * outright (`isReading()`), so a state-changing GET would be the one shape no
 * check looks at: a one-click GET-CSRF.
 *
 * ⚠️ THE BOARD IS VALIDATED AS A NUMBER AND NOTHING MORE. Whether it exists,
 * whether the task is on it, and whether the actor may write there is
 * {@see \App\Services\TaskSpaceLinkService}'s answer — a `space_id` in a
 * payload is a number anybody can change, and a rule here that appeared to
 * check it would invite the next reader to trust it.
 *
 * @package App\Http\Requests
 */
class SpaceLinkRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'space_id' => ['required', 'integer'],
            'section_id' => ['nullable', 'integer'],

            // ⚠️ ABSENT MEANS TRUE, which is the opposite of how this product
            // reads most booleans — an unticked checkbox posts nothing, so the
            // usual reading of a missing key is "off". Here it is "on", because
            // inheriting is what every path did before this choice existed and
            // a client that has not been updated must get the old behaviour.
            // The controller reads it with a `?? true`, not with boolean().
            'include_subtasks' => ['sometimes', 'boolean'],

            // ⚠️ THE SECOND PRESS, after the reader has been told who loses
            // sight of the task. Absent is a first press and answers 409; see
            // {@see \App\Services\AssigneeWouldLoseAccess}.
            'confirm' => ['sometimes', 'boolean'],
        ];
    }
}
