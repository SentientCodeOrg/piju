<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Models\FieldDefinition;
use Illuminate\Validation\Rule;

/**
 * Defining a field on a board, or renaming one.
 *
 * ⚠️ `type` is required on create and IGNORED on update — the service refuses
 * to change it, because every stored value was validated against the old one
 * and a switch would leave a column of strings that no longer fit.
 *
 * `options` arrives as a newline-separated string, an array of strings, or an
 * array of `{label, color}` objects — which is what the settings screen's row
 * editor sends once choices could carry a colour. The service normalises all
 * three, drops duplicates and blanks, and refuses a dropdown with nothing in it.
 *
 * @package App\Http\Requests
 */
class FieldDefinitionRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:60'],
            'type' => ['sometimes', 'string', Rule::in(FieldDefinition::TYPES)],
            'options' => ['nullable'],
            // ⚠️ THE ITEM IS BOUNDED WHATEVER SHAPE IT IS IN. It used to be
            // `string|max:60`, which refuses the object shape outright; taking
            // the rule away entirely turned an over-long choice in an array
            // payload from a refusal into a silent `mb_substr` in the service —
            // and a truncated choice is a choice no stored answer matches any
            // more, so pruneOrphanedChoices() deletes those answers. `max:60`
            // on a string, `array` on the object form, and the two halves below
            // then bound the object's own label.
            'options.*' => ['nullable', 'max:60'],
            'options.*.label' => ['sometimes', 'string', 'max:60'],
            // ⚠️ A six-digit hex and nothing else. The colour is rendered into
            // a `style` attribute, and `max:20` alone would accept
            // `red;position:fixed;…` — Blade escapes the quotes, but a
            // semicolon inside a style attribute opens a second declaration.
            // Same rule LabelRequest states for a label's colour, and the
            // service and the model both re-check it.
            'options.*.color' => ['nullable', 'string', 'regex:/^#[0-9a-fA-F]{6}$/'],
            // The client's idempotency key for ONE create attempt, read only by
            // TaskFieldService::create() — updateField() shares this request
            // class and the update() method never looks the key up, since
            // renaming a field in place has no retry to confuse with a second
            // rename. Absent on every caller that existed before this shipped.
            'client_token' => ['nullable', 'string', 'max:64'],
        ];
    }
}
