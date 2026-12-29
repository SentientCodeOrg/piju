<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * Renaming a workspace template (payload is delete-and-save-again).
 *
 * @package App\Http\Requests
 */
class UpdateSpaceTemplateRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'name' => ['nullable', 'string', 'max:160'],
            'description' => ['nullable', 'string', 'max:1000'],
        ];
    }
}
