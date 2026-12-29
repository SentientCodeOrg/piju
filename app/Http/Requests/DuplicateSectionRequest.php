<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\SectionDuplicator;

/**
 * Copying a section, with the reader's answers about what comes along.
 *
 * ⚠️ `target_space_id` IS ONLY VALIDATED AS A NUMBER HERE. Whether the reader
 * may write to that board is {@see SectionDuplicator}'s question, and it is the
 * one that must refuse — an `exists` rule would say a board exists, which for a
 * private one is already more than the answer should reveal.
 *
 * ⚠️ `new_space_name` WINS OVER `target_space_id`, and the controller is where
 * that is decided rather than here. A rule pair saying "one or the other" would
 * turn a client that sends both — the picker's last value left in the payload
 * beside the typed name — into a 422 the reader cannot act on, when what they
 * asked for is unambiguous.
 *
 * @package App\Http\Requests
 */
class DuplicateSectionRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $rules = [
            'name' => ['required', 'string', 'max:120'],
            'target_space_id' => ['nullable', 'integer'],
            // ⚠️ THE SAME 160 THE SPACE FORM ALLOWS — see SpaceRequest. A name
            // this accepts and Space's column does not would be truncated
            // on write, and the board would come back called something else.
            'new_space_name' => ['nullable', 'string', 'max:160'],
            'copy_tasks' => ['nullable', 'boolean'],
            // ⚠️ THE CONTAINER ITSELF, or a scalar sent here is not refused —
            // it simply matches none of the `details.*` rules below, reaches
            // `validated()` as nothing at all, and the copy quietly arrives
            // with every detail off. A wrong answer with a 200 beside it is
            // worse than a 422.
            'details' => ['nullable', 'array'],
            // ⚠️ A DAY, NOT A SHIFT. The reader names when the copies should
            // START; the service works out how far that is from the earliest
            // date in the section and moves everything by exactly that much.
            // Null is "keep the dates the originals have".
            'shift_to' => ['nullable', 'date_format:Y-m-d'],
        ];

        // ⚠️ BUILT FROM THE SERVICE'S OWN LIST, so a detail cannot be added on
        // one side and silently dropped on the other: an unvalidated key never
        // reaches `validated()`, and a copy would quietly stop carrying
        // something the modal still offered a box for.
        foreach (SectionDuplicator::DETAILS as $detail) {
            $rules['details.' . $detail] = ['nullable', 'boolean'];
        }

        return $rules;
    }
}
