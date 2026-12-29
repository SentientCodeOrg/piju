<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * One box in a rendered description, being ticked or unticked.
 *
 * ⚠️ `index` COUNTS THE RENDERED BOXES, not the lines of Markdown. The browser
 * has the description on screen and counts along the inputs in it; the service
 * that answers is the one place that knows how to get from there back to a
 * character in the stored prose. {@see \App\Services\TaskChecklist}.
 *
 * ⚠️ AND `checked` IS WHAT THE READER IS ASKING FOR, which makes the request an
 * assertion about what they were looking at: the service refuses when the box
 * is already in that state, because somebody else has been here since the page
 * was drawn and the index may no longer describe the same list.
 *
 * The ceiling is a sanity bound, not a product rule — a description long enough
 * to hold a thousand boxes is past everything else this product accepts.
 *
 * @package App\Http\Requests
 */
class ChecklistBoxRequest extends FormRequest
{
    /**
     * The highest box this will look for.
     */
    public const MAX_INDEX = 1000;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'index' => ['required', 'integer', 'min:0', 'max:' . self::MAX_INDEX],
            'checked' => ['required', 'boolean'],
        ];
    }
}
