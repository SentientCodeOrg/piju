<?php

namespace App\Http\Requests\Api;

use App\Services\RegionPreference;
use App\Support\Locales;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * What a phone may change about the account it is signed in as.
 *
 * ⚠️ FIVE FIELDS — four columns and one preference — AND THE LIST IS THE
 * SECURITY BOUNDARY RATHER THAN A ROADMAP.
 * The password, the ADDRESS, the second factor and account deletion are absent
 * because each should cost a session and a second factor — which is exactly
 * what a long-lived device token is not. A field added here is a field a stolen
 * phone can change.
 *
 * ⚠️ `username` IS IN THE LIST AND THE EMAIL IS NOT, THOUGH BOTH LOOK LIKE
 * IDENTITY. Nothing signs in with a handle: `/login` takes an address and a
 * password, and `IdentityDirectory` matches a social arrival on the verified
 * ADDRESS. A mention no longer reads it either — a stored mention is `<@id>`,
 * never `@handle`, exactly so renaming does not go stale under a sentence
 * already written (see `mention-contract.md`). What still reads it is
 * `WorkspaceRoster`'s own lookup, which finds somebody by handle or address
 * when an invitation names them — changing it there costs a colleague typing
 * a handle that finds nobody, not a stale mention; changing the address is a
 * takeover of the account it belongs to. The earlier version of
 * this docblock listed "the login handle" among the refusals, which was true
 * of a product that had one.
 *
 * ⚠️ AND BOTH ARE `sometimes`, SO A PATCH MEANS WHAT IT SAYS. Sending only a
 * time zone must not blank a name, which is what `required` on the other field
 * would have done to every caller that sent one thing.
 *
 * @package App\Http\Requests\Api
 */
class ProfileUpdateRequest extends FormRequest
{
    /**
     * @return bool The route is already gated on `auth:sanctum` and the WRITE
     *         ability; there is no second question to ask about somebody
     *         editing their own account.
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
            // ⚠️ THE SAME `max:191` THE WEB FORM USES, kept in step by hand
            // rather than by sharing the class — the web's rules are free to
            // move under an app-store build this API may not. See
            // `App\Services\Api\TaskCommand`'s docblock on the same trade.
            'name' => ['sometimes', 'required', 'string', 'max:191'],
            // ⚠️ THE SAME FOUR RULES `ProfileRequest` APPLIES, ignore included.
            // Without the ignore, a phone re-sending the whole form fails on
            // the handle its own account already holds, which reads on screen
            // as somebody having taken it.
            'username' => [
                'sometimes',
                'nullable',
                'string',
                'max:64',
                'regex:/^[A-Za-z0-9._-]+$/',
                Rule::unique('users', 'username')->ignore($this->user()?->getAuthIdentifier()),
            ],
        ] + self::preferenceRules();
    }

    /**
     * The preference rules, shared with the `profile.preferences` command
     * ({@see \App\Services\Api\Commands\SetProfilePreferences::rules()}) the way
     * `FocusSettingsRequest::fields()` is shared with `focus.preferences`. Name and
     * username stay out of it: `username`'s uniqueness rule reads the request's
     * user, and both are identity rather than preference.
     *
     * @return array<string, mixed>
     */
    public static function preferenceRules(): array
    {
        return [
            // ⚠️ `nullable`, BECAUSE "FOLLOW THE INSTANCE'S OWN" IS A CHOICE. A
            // reader who clears it is not failing to answer; they are saying
            // the default is right, which is what `piju.timezone` is for.
            'timezone' => ['sometimes', 'nullable', 'timezone'],
            // ⚠️ WHAT THE WEB AND THE EMAILS SPEAK, NOT WHAT THE APP SPEAKS.
            // This client ships English strings only, so a reader who chooses
            // Italian here changes their pages and their notifications and not
            // the screen they chose it on — which the app says out loud rather
            // than leaving somebody to conclude the setting is broken.
            'language' => ['sometimes', 'nullable', Rule::in(Locales::shipped())],
            // ⚠️ NOT A COLUMN ON `users` — it is a `preferences` row, and the
            // web's own save writes it from the same PATCH-shaped rule (see
            // {@see \App\Services\TimezonePreference}). It is here because a
            // phone that can set the zone and not the "follow my device"
            // switch beside it leaves the reader to go and find a browser for
            // half of one setting.
            //
            // ⚠️ `sometimes`, SO AN ABSENT SWITCH IS NOT AN ANSWER. This is
            // the same claim `timezone` above makes and the one the web save
            // used to get wrong in the other direction: a body that says
            // nothing about a standing preference must leave it standing.
            //
            // ⚠️ AND `nullable` FOR AGREEMENT RATHER THAN FOR MEANING. Nothing
            // sensible sends a null switch — but `ProfileRequest` takes one
            // and reads it as off, and the point of this rule existing is that
            // the two saves answer a body the same way.
            'timezone_auto' => ['sometimes', 'nullable', 'boolean'],

            // ⚠️ THE SAME PAIR THE WEB SAVE ACCEPTS, `sometimes` for the same
            // reason `timezone_auto` above is: a phone that sends only a name
            // must not decide the week start it never mentioned. Written
            // together by {@see \App\Services\RegionPreference::remember()}.
            'week_start' => ['sometimes', 'nullable', Rule::in(RegionPreference::WEEK_STARTS)],
            'time_format' => ['sometimes', 'nullable', Rule::in(RegionPreference::TIME_FORMATS)],

            // Quick add's suggestions from the person's own finished tasks —
            // a `preferences` row, ON when absent ({@see \App\Services\SuggestionsPreference}).
            // Never `nullable`: the web save would read a null as off and this one as on.
            'quick_add_suggestions' => ['sometimes', 'boolean'],
        ] + self::railLayoutRules();
    }

    /**
     * How the rail's movable rows are arranged ({@see \App\Services\RailLayout}):
     * `{"order": [keys], "more": [keys]}`, or null to forget it.
     *
     * ⚠️ THE KEYS ARE NOT CHECKED AGAINST THE ROW TABLE HERE. An unknown key is
     * dropped by `RailLayout::remember()` rather than refused, so a newer
     * client's key never costs the whole command; only the shape and the size
     * are the validator's business. Shared with `POST /preferences/rail`.
     *
     * @return array<string, mixed>
     */
    public static function railLayoutRules(): array
    {
        return [
            'rail_layout' => ['sometimes', 'nullable', 'array:order,more'],
            'rail_layout.order' => ['array', 'max:20'],
            'rail_layout.order.*' => ['string', 'max:32', 'distinct'],
            'rail_layout.more' => ['array', 'max:20'],
            'rail_layout.more.*' => ['string', 'max:32', 'distinct'],
        ];
    }
}
