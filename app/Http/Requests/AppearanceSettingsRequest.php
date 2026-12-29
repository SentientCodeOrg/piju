<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\AppearancePreference;

/**
 * How dense, how bright and how still this reader wants their screens.
 *
 * ⚠️ A CLASSIC FORM, SO A CLASSIC FAILURE. `$respondsWithJson = false` sends a
 * bad value back to the screen with the error bag rather than answering a
 * browser navigation with a JSON 422 nothing would render — the posture
 * {@see FocusSettingsRequest} takes for the same reason.
 *
 * ⚠️ THE THREE SWITCHES ARE `nullable`, AND THEY HAVE TO BE. An unticked checkbox
 * is not posted at all, so a `required` rule on any would refuse every save
 * from a reader who wants the ordinary look — the state the form spends most of
 * its life in. Absence IS the answer.
 *
 * ⚠️ THE DENSITY IS `required`, because it is a pair of radios and one of them
 * is always on. An absent density is not a reader choosing nothing; it is
 * something other than this form posting.
 *
 * @package App\Http\Requests
 */
class AppearanceSettingsRequest extends FormRequest
{
    /** A browser form, not a fetch(): fail back to the screen. */
    protected bool $respondsWithJson = false;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'density' => ['required', 'string', 'in:' . implode(',', AppearancePreference::DENSITIES)],
            // ⚠️ THE LIST COMES FROM THE CLASS THE FORM DRAWS FROM, so a screen
            // cannot offer an answer the save would refuse.
            'theme' => ['required', 'string', 'in:' . implode(',', AppearancePreference::THEMES)],
            'accent' => ['required', 'string', 'in:' . implode(',', AppearancePreference::accents())],
            'mute_colours' => ['nullable', 'boolean'],
            'reduce_motion' => ['nullable', 'boolean'],
            'high_contrast' => ['nullable', 'boolean'],
            // ⚠️ `sometimes`, LIKE `postit_colour`/`text_size` BELOW, NOT
            // `nullable` LIKE `high_contrast` ABOVE. `AppearanceSettingsController
            // ::update()` falls back to the held value when the key is absent —
            // the same partial-write shape the API's own `pure_black` gets.
            'pure_black' => ['sometimes', 'boolean'],
            // ⚠️ `sometimes`, LIKE THE API'S OWN `AppearanceUpdateRequest` —
            // NOT `required` the way `theme`/`accent` are on this same form.
            // `AppearanceSettingsController::update()` falls back to the held
            // value when the key is absent, the same partial-write shape the
            // API endpoint already gives every field; a `required` rule here
            // would instead refuse the whole save the day any caller besides
            // today's `AppearanceView` posts this form without it.
            'postit_colour' => ['sometimes', 'required', 'string', 'in:' . implode(',', AppearancePreference::postitColours())],
            // ⚠️ `sometimes`, LIKE `postit_colour` ABOVE — NOT `required` LIKE
            // `density`. A caller that has not been taught the new radio yet
            // (an old cached form, a test fixture) must not have its whole
            // save refused; the controller falls back to what is already held.
            'text_size' => ['sometimes', 'required', 'string', 'in:' . implode(',', AppearancePreference::TEXT_SIZES)],
        ];
    }

    /**
     * ⚠️ EVERY RULE EACH FIELD CAN FAIL, not only the interesting one — see the
     * note on {@see ReminderSettingsRequest::messages()}. A rule left to fall
     * through answers with a sentence assembled from the snake_case input name,
     * which exists in no translation file on any of the three instances.
     *
     * @return array<string, string>
     */
    public function messages(): array
    {
        $density = __('app.appearance_density_invalid');
        $switch = __('app.appearance_switch_invalid');
        $theme = __('app.appearance_theme_invalid');
        $accent = __('app.appearance_accent_invalid');
        $postit = __('app.appearance_postit_invalid');
        $textSize = __('app.appearance_text_size_invalid');

        return [
            'density.required' => $density,
            'density.string' => $density,
            'density.in' => $density,
            'theme.required' => $theme,
            'theme.string' => $theme,
            'theme.in' => $theme,
            'accent.required' => $accent,
            'accent.string' => $accent,
            'accent.in' => $accent,
            'mute_colours.boolean' => $switch,
            'reduce_motion.boolean' => $switch,
            'high_contrast.boolean' => $switch,
            'pure_black.boolean' => $switch,
            'postit_colour.required' => $postit,
            'postit_colour.string' => $postit,
            'postit_colour.in' => $postit,
            'text_size.required' => $textSize,
            'text_size.string' => $textSize,
            'text_size.in' => $textSize,
        ];
    }

    /**
     * @return string
     */
    public function density(): string
    {
        return (string) $this->input('density');
    }

    /**
     * @return bool
     */
    public function mutesColours(): bool
    {
        return $this->boolean('mute_colours');
    }

    /**
     * @return bool
     */
    public function reducesMotion(): bool
    {
        return $this->boolean('reduce_motion');
    }

    /**
     * @return bool
     */
    public function highContrast(): bool
    {
        return $this->boolean('high_contrast');
    }

    /**
     * `null` when the request never carried the field — same shape as
     * {@see postitColour()}, which the controller reads the same way.
     *
     * @return bool|null
     */
    public function pureBlack(): ?bool
    {
        return $this->has('pure_black') ? $this->boolean('pure_black') : null;
    }

    /**
     * `null` when the request never carried the field, which the controller
     * reads as "leave it as it was" — the same `sometimes` shape the API's
     * own `AppearanceUpdateRequest` gives every field it accepts.
     *
     * @return string|null
     */
    public function postitColour(): ?string
    {
        return $this->has('postit_colour') ? (string) $this->input('postit_colour') : null;
    }

    /**
     * `null` when the request never carried the field — same shape as
     * {@see postitColour()}, which the controller reads the same way.
     *
     * @return string|null
     */
    public function textSize(): ?string
    {
        return $this->has('text_size') ? (string) $this->input('text_size') : null;
    }

    /**
     * @return string
     */
    public function theme(): string
    {
        return (string) $this->input('theme');
    }

    /**
     * @return string
     */
    public function accent(): string
    {
        return (string) $this->input('accent');
    }
}
