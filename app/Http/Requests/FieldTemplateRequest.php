<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\TaskFieldTemplates;
use Illuminate\Validation\Rule;

/**
 * Adding a field from one of the product's starting points, in one press.
 *
 * ⚠️ A KEY AND NOTHING ELSE. The name, the type and the choices come from the
 * catalog rather than from the request — the whole point of the button is that
 * the reader does not have to know what to type. Accepting a name here would
 * make it a second, worse create endpoint.
 *
 * @package App\Http\Requests
 */
class FieldTemplateRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'template' => ['required', 'string', Rule::in(TaskFieldTemplates::keys())],
        ];
    }
}
