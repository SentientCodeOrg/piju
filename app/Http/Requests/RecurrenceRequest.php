<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\RecurrenceRule;
use Illuminate\Validation\Rule;

/**
 * Setting how a task repeats.
 *
 * `frequency` is nullable on purpose: sending it empty is how the drawer says
 * "stop repeating", and a separate endpoint for that would be a second URL
 * doing the inverse of this one.
 *
 * The service re-checks and clamps everything here — this exists so a bad
 * payload is a 422 with a field name rather than a silently corrected rule.
 *
 * @package App\Http\Requests
 */
class RecurrenceRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'frequency' => ['nullable', Rule::in(RecurrenceRule::FREQUENCIES)],
            'interval' => ['nullable', 'integer', 'min:1', 'max:' . RecurrenceRule::MAX_INTERVAL],
            // A string, because it is stored as one and arrives from a set of
            // checkboxes: "1,4" is Monday and Thursday.
            'weekdays' => ['nullable', 'string', 'regex:/^[1-7](,[1-7])*$/'],
            'mode' => ['nullable', Rule::in(RecurrenceRule::MODES)],
            'ends_on' => ['nullable', 'date'],
            'max_occurrences' => ['nullable', 'integer', 'min:1', 'max:999'],
        ];
    }
}
