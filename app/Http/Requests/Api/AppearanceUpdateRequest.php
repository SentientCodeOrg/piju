<?php

namespace App\Http\Requests\Api;

use App\Services\AppearancePreference;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * What a phone may change about how this account looks.
 *
 * ⚠️ ALL EIGHT `sometimes`, SO A PATCH MEANS WHAT IT SAYS — the rule
 * {@see ProfileUpdateRequest} states and the reason the controller reads the
 * held answers before writing: sending a theme must not silently reset an
 * accent chosen at a desk.
 *
 * ⚠️ AND BOTH VALIDATED AGAINST THE PRODUCT'S OWN LISTS, never a regex.
 * `AppearancePreference::normalize()` would quietly substitute the default for
 * anything it does not recognise, so a typo would be answered with "saved" and
 * a screen that did not change — a 422 naming the field is the honest reply.
 *
 * @package App\Http\Requests\Api
 */
class AppearanceUpdateRequest extends FormRequest
{
    /**
     * @return bool The route is gated on `auth:sanctum` and WRITE; there is no
     *         second question about somebody restyling their own account.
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
            'theme' => ['sometimes', 'required', Rule::in(AppearancePreference::THEMES)],
            'accent' => ['sometimes', 'required', Rule::in(AppearancePreference::accents())],
            'high_contrast' => ['sometimes', 'required', 'boolean'],
            'postit_colour' => ['sometimes', 'required', Rule::in(AppearancePreference::postitColours())],
            'text_size' => ['sometimes', 'required', Rule::in(AppearancePreference::TEXT_SIZES)],
            'density' => ['sometimes', 'required', Rule::in(AppearancePreference::DENSITIES)],
            'mute_colours' => ['sometimes', 'required', 'boolean'],
            'reduce_motion' => ['sometimes', 'required', 'boolean'],
            'pure_black' => ['sometimes', 'required', 'boolean'],
        ];
    }
}
