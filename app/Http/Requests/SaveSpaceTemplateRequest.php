<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\SpaceStructureCopier;
use Illuminate\Validation\Rule;

/**
 * Saving a live board as a workspace template.
 *
 * @package App\Http\Requests
 */
class SaveSpaceTemplateRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:160'],
            'description' => ['nullable', 'string', 'max:1000'],
            'parts' => ['nullable', 'array'],
            'parts.*' => ['string', Rule::in(SpaceStructureCopier::PARTS)],
        ];
    }
}
