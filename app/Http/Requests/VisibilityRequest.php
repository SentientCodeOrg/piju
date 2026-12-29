<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Models\Space;
use Illuminate\Validation\Rule;

/**
 * Changing who can read a space.
 *
 * Separate from SpaceRequest on purpose: this one decision changes the audience
 * for every task, comment and file inside.
 *
 * @package App\Http\Requests
 */
class VisibilityRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'visibility' => ['required', Rule::in([
                Space::VISIBILITY_PRIVATE,
                Space::VISIBILITY_TEAM,
                Space::VISIBILITY_MODULE,
            ])],
        ];
    }
}
