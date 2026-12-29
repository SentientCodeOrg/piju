<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * Creating a label, either for one space or org-wide.
 *
 * @package App\Http\Requests
 */
class LabelRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:60'],
            // ⚠️ A six-digit hex and nothing else. The colour is rendered into
            // a `style` attribute, and `max:20` alone would accept
            // `red;position:fixed;…` — Blade escapes the quotes but a semicolon
            // inside a style attribute opens a second declaration. Views still
            // re-check the shape, because rows predating this rule exist.
            'color' => ['nullable', 'string', 'regex:/^#[0-9a-fA-F]{6}$/'],
            // ⚠️ ACCEPTED, NEVER TRUSTED AS AN IDENTITY, and shared with
            // `updateLabel()` — the same request class serves both actions.
            // It is an opaque string the client mints for one CREATE attempt;
            // `TaskSpaceService::createLabel()` is the only thing that reads
            // it, and a rename simply carries a key nobody looks at. Never
            // required: every existing caller sends none and must keep
            // working unchanged.
            'client_token' => ['nullable', 'string', 'max:64'],
        ];
    }
}
