<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * The new left-to-right order of a board's columns.
 *
 * Ids belonging to another space are ignored by the service rather than
 * rejected here — a stale tab should not be able to reorder somebody else's
 * board, and it should not 422 either.
 *
 * @package App\Http\Requests
 */
class ReorderSectionsRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'section_ids' => ['required', 'array'],
            'section_ids.*' => ['integer'],
        ];
    }
}
