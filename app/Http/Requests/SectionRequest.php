<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * Creating or renaming a section.
 *
 * @package App\Http\Requests
 */
class SectionRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:120'],
            'is_done_section' => ['nullable', 'boolean'],
            // ⚠️ ACCEPTED, NEVER TRUSTED AS AN IDENTITY, and shared with
            // `updateSection()` — the same request class serves both actions.
            // It is an opaque string the client mints for one CREATE attempt;
            // `TaskSpaceService::createSection()` is the only thing that reads
            // it, and a rename simply carries a key nobody looks at. Never
            // required: every existing caller sends none and must keep
            // working unchanged.
            'client_token' => ['nullable', 'string', 'max:64'],
        ];
    }
}
