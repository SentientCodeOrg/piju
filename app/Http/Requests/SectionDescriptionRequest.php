<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\TaskSpaceService;

/**
 * What a section is for, in the reader's own words.
 *
 * ⚠️ ITS OWN REQUEST RATHER THAN A THIRD KEY ON {@see SectionRequest}, and the
 * argument is {@see SectionLimitRequest}'s word for word: `name` is `required`
 * there because the same class also creates a section, so a description-only
 * save would have to post a name it did not mean to change. Two readers, one
 * renaming the column and one writing its description from a page loaded a
 * minute ago, and the rename silently reverts.
 *
 * ⚠️ `nullable`, BECAUSE CLEARING ONE IS A THING SOMEBODY MEANS TO DO. This is
 * the difference from a rename, where an empty box is a slip: a column with no
 * heading is not a thing anybody was trying to make, and a column with no
 * description is what every column starts as.
 *
 * @package App\Http\Requests
 */
class SectionDescriptionRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'description' => ['nullable', 'string', 'max:' . TaskSpaceService::MAX_SECTION_DESCRIPTION],
        ];
    }

    /**
     * The description asked for, or none.
     *
     * ⚠️ AN EMPTY STRING IS "NO DESCRIPTION", and so is a box of spaces.
     * ConvertEmptyStringsToNull turns a cleared field into null before
     * validation ever runs; this keeps the same reading for a caller that
     * sends whitespace, and hands the service the one shape it stores.
     * {@see TaskSpaceService::setSectionDescription()} normalises again, being
     * the half no request can reach.
     *
     * @return string|null
     */
    public function description(): ?string
    {
        $said = trim((string) ($this->input('description') ?? ''));

        return $said === '' ? null : $said;
    }
}
