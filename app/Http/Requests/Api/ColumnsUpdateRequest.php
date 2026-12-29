<?php

namespace App\Http\Requests\Api;

use Illuminate\Foundation\Http\FormRequest;

/**
 * What a phone may store as one reader's column arrangement.
 *
 * ⚠️ THE SHAPE IS CHECKED HERE; THE MEANING IS NOT. Which keys exist on this
 * page and where `name` may not go is {@see \App\Services\ColumnPreference}'s
 * job, done at both ends (`apply()` reading it back, `encode()` writing it) —
 * this only refuses a payload that could not be an arrangement at all.
 *
 * @package App\Http\Requests\Api
 */
class ColumnsUpdateRequest extends FormRequest
{
    /**
     * @return bool The route is gated on `auth:sanctum` and WRITE; there is
     *         no second question about somebody arranging their own lists.
     */
    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'space_id' => ['sometimes', 'integer'],
            'columns' => ['required', 'array', 'min:1'],
            // ColumnPreference::encode()'s own key shape — a key it would
            // silently drop is refused here instead of half-saving the list.
            'columns.*.key' => ['required', 'string', 'regex:/^[a-z][a-z0-9_.]*$/'],
            'columns.*.hidden' => ['required', 'boolean'],
        ];
    }
}
