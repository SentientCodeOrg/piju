<?php

namespace App\Http\Requests\Api;

use App\Http\Requests\LoginRequest;
use App\Services\Api\CommandFailed;
use App\Services\Api\DeviceTokens;
use Illuminate\Validation\Rule;

/**
 * A sign-in from the app: the web's rules, plus a name for the device.
 *
 * ⚠️ IT EXTENDS {@see LoginRequest} RATHER THAN RESTATING IT, and that is the
 * whole reason this endpoint is defensible. The throttle keyed on address AND
 * ip, the single message for "no such account" and "wrong password", and the
 * deactivated account failing the same way as a wrong one, are decisions
 * already argued out there — written a second time they would drift, and the
 * copy that drifted would be the one nobody looks at, on the door that answers
 * a machine.
 *
 * ⚠️ AND SHARING THE THROTTLE KEY IS THE POINT, NOT A SIDE EFFECT. Two doors
 * with two counters is one door with twice the attempts: a sprayer stopped at
 * the form would simply post here instead.
 *
 * @package App\Http\Requests\Api
 */
class TokenRequest extends LoginRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return array_merge(parent::rules(), [
            // Shown to the person in the paired-apps list on /account/security,
            // which is where they go to revoke it. A device with no name is a
            // row that says nothing on the one screen that can take it away.
            'device_name' => ['required', 'string', 'max:100'],
            'abilities' => ['sometimes', 'array', 'min:1', 'max:2'],
            'abilities.*' => ['string', Rule::in(DeviceTokens::ABILITIES)],
        ]);
    }

    /**
     * What this device is asking to be able to do.
     *
     * ⚠️ READ AND WRITE BY DEFAULT, WHICH IS WHAT SIGNING IN MEANS. A pairing
     * from the browser offers read-only because somebody is choosing what to
     * hand a second device; somebody typing their own password into their own
     * phone has already handed it everything, and a phone that could not tick a
     * task off would be a phone nobody keeps.
     *
     * @return array<int, string>
     */
    public function abilities(): array
    {
        $asked = $this->validated('abilities');

        if (!is_array($asked) || $asked === []) {
            return [DeviceTokens::READ, DeviceTokens::WRITE];
        }

        // Write implies read — {@see DeviceTokens::implied()}, which is where
        // that rule lives now rather than in each door that applies it.
        return DeviceTokens::implied($asked);
    }

    /**
     * ⚠️ THE API'S OWN SHAPE FOR THE TWO ANSWERS IT GIVES MOST OFTEN. Every
     * other refusal this door can produce — `two_factor_required`,
     * `two_factor_invalid`, `two_factor_too_many`, `handoff_unusable`,
     * `device_limit_reached` — arrives as `{success: false, error: {code, ...}}`,
     * and these two arrived as Laravel's `{message, errors}` because they are
     * thrown by the form request the web door shares. So a client branching on
     * `error.code` had no code for "wrong password" and none for the lockout.
     *
     * @return never
     * @throws CommandFailed
     */
    protected function failedLogin(): never
    {
        throw new CommandFailed(422, 'credentials_invalid', __('auth.failed'));
    }

    /**
     * ⚠️ AND THE LOCKOUT CARRIES ITS `seconds`, which is the whole difference
     * between a phone that can say "try again in a minute" and one that can
     * only repeat the same rejection.
     *
     * @param int $seconds
     * @return never
     * @throws CommandFailed
     */
    protected function lockedOut(int $seconds): never
    {
        throw new CommandFailed(429, 'sign_in_too_many', __('auth.throttle', [
            'seconds' => $seconds,
            'minutes' => (int) ceil($seconds / 60),
        ]), ['seconds' => $seconds]);
    }
}
