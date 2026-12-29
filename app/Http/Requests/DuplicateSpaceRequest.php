<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\SpaceStructureCopier;
use Illuminate\Validation\Rule;

/**
 * Duplicating a space — name, structure parts, optional membership copy.
 *
 * @package App\Http\Requests
 */
class DuplicateSpaceRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'name' => ['nullable', 'string', 'max:160'],
            'parts' => ['nullable', 'array'],
            'parts.*' => ['string', Rule::in(SpaceStructureCopier::PARTS)],
            'copy_access' => ['nullable', 'boolean'],
        ];
    }
}
