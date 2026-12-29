<?php

namespace App\Http\Requests;

use App\Services\RegionPreference;
use App\Support\Locales;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Rule;

/**
 * What a person may change about themselves.
 *
 * ⚠️ THE SUBJECT IS THE SESSION'S USER, NEVER A FIELD. There is deliberately no
 * id in the path or in the payload: a profile form that named who it was
 * editing would be one crafted POST away from editing somebody else, and the
 * only thing standing between the two would be a check somebody remembered to
 * write.
 *
 * ⚠️ AND THE LANGUAGE SET IS THE PICKER'S SET. Both come from
 * {@see \App\Support\Locales}, so a value the screen offers cannot be one this
 * refuses, and one it accepts cannot be one the middleware then ignores.
 *
 * ⚠️ IT EXTENDS THIS APPLICATION'S OWN {@see FormRequest}, NOT LARAVEL'S. It
 * extended Laravel's directly until the React settings dialog crossed this tab
 * (dev-docs/2026-09-05-react-settings-dialog.md §3.3), which meant a refusal
 * answered Laravel's stock `{message, errors}` rather than the
 * `{success, error, message, errors}` envelope every other tab's form draws
 * its field errors from — the dialog would have shown nothing at all.
 *
 * ⚠️ AND `$respondsWithJson` IS FALSE, WHICH IS THE POINT OF REPARENTING RATHER
 * THAN THE COST OF IT. This form is still posted by a classic browser form on
 * the `?panel=1` fragment the vanilla modal draws until the flip, and by
 * anything that reaches `/account/profile` with JavaScript off; both want
 * Laravel's redirect-back with the error bag, which is what the profile body
 * renders at its top. The React dialog's own write sends
 * `X-Requested-With: XMLHttpRequest`, so `wantsJsonFailure()`'s `ajax()` is
 * true for it and it gets the envelope — one class, both callers, neither
 * guessing.
 *
 * @package App\Http\Requests
 */
class ProfileRequest extends FormRequest
{
    /**
     * See the class docblock: the browser form keeps the redirect, the
     * dialog's `fetch` still gets JSON through `ajax()`.
     *
     * @var bool
     */
    protected bool $respondsWithJson = false;

    /**
     * @return bool
     */
    public function authorize(): bool
    {
        return Auth::check();
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $id = Auth::id();

        return [
            'full_name' => ['required', 'string', 'max:191'],

            // ⚠️ UNIQUE, IGNORING THIS PERSON. Without the ignore, saving the
            // form without touching the address fails on the address they
            // already hold — which reads as "somebody has taken my own email".
            'email' => ['required', 'email', 'max:191', Rule::unique('users', 'email')->ignore($id)],

            'username' => ['nullable', 'string', 'max:64', 'regex:/^[A-Za-z0-9._-]+$/', Rule::unique('users', 'username')->ignore($id)],

            'language_preference' => ['nullable', Rule::in(Locales::shipped())],

            // ⚠️ VALIDATED AGAINST PHP'S OWN LIST rather than a regex. A
            // timezone is read back by every date this person is shown, and an
            // unknown one makes Carbon throw somewhere far from here.
            'timezone' => ['nullable', 'timezone'],

            // ⚠️ `nullable` RATHER THAN `required`, BECAUSE A SWITCH IS NOT A
            // FIELD SOMEBODY FILLS IN. `Profile.tsx` posts it on every save as
            // `0` or `1`, which `ProfileController::update()` reads through
            // `boolean()` — `'0'` is a string, and a true one to PHP — and a
            // `required` rule would refuse the very save that turns this
            // preference off.
            //
            // ⚠️ AND AN ABSENT FIELD IS NOT "OFF", IT IS UNSAID. This rule
            // permits a body that never names the switch; the controller then
            // leaves the preference exactly as it was, rather than reading a
            // silence as a decision. That is the HTML-checkbox rule the
            // preference shipped with, undone — see
            // {@see \App\Http\Controllers\ProfileController::update()} for why
            // it stopped being safe once this page became React.
            // {@see \App\Services\TimezonePreference}.
            'timezone_auto' => ['nullable', 'boolean'],

            // ⚠️ `nullable`, THE SAME SHAPE `timezone_auto` TAKES ABOVE. Both
            // are written together by {@see \App\Services\RegionPreference::remember()},
            // and an absent field leaves the pair alone — see
            // `ProfileController::update()`'s own note on why an absent field
            // is unsaid rather than a decision.
            'week_start' => ['nullable', Rule::in(RegionPreference::WEEK_STARTS)],
            'time_format' => ['nullable', Rule::in(RegionPreference::TIME_FORMATS)],

            // Quick add's suggestions: on when absent, written only when named
            // ({@see \App\Services\SuggestionsPreference}). Never `nullable`:
            // a null would read as off here and on through the API.
            'quick_add_suggestions' => ['sometimes', 'boolean'],
        ];
    }
}
