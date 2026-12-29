<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\SpaceColours;
use Illuminate\Validation\Rule;

/**
 * How a section is recognised in a row of six.
 *
 * ⚠️ ITS OWN REQUEST, for the third time and the same reason
 * {@see SectionLimitRequest} and {@see SectionDescriptionRequest} give: the
 * shared {@see SectionRequest} has `name` required because it also CREATES, so
 * folding a colour into it makes every colour change post a name it did not
 * mean to change — a rename race between two readers.
 *
 * ⚠️ AND THE PALETTE IS THE RULE, not "any hex". This value reaches a `style`
 * attribute, where a semicolon opens a second declaration that escaping does
 * not stop — `Rule::in()` against the product's own choices is what makes that
 * unreachable rather than merely unlikely, and it is stricter than the regex
 * the views re-check with. Both stay: the views are defending against rows
 * written before this request existed.
 *
 * ⚠️ `nullable`, BECAUSE NO COLOUR IS THE STATE EVERY SECTION STARTS IN and one
 * somebody may deliberately go back to — the same argument the description
 * makes about an emptied box.
 *
 * @package App\Http\Requests
 */
class SectionColourRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'color' => ['nullable', 'string', Rule::in(SpaceColours::CHOICES)],
        ];
    }

    /**
     * The colour asked for, or none.
     *
     * @return string|null
     */
    public function colour(): ?string
    {
        $said = trim((string) ($this->input('color') ?? ''));

        return $said === '' ? null : $said;
    }
}
