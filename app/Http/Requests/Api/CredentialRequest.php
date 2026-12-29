<?php

namespace App\Http\Requests\Api;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

/**
 * Changing the password, or the address, from a paired device.
 *
 * ⚠️ THE CURRENT PASSWORD IS WHAT MAKES EITHER OF THESE SAFE FROM A PHONE, and
 * it is the whole reason this file exists. A device token is a standing
 * credential in a keychain: it is what a stolen, unlocked handset already has,
 * and until now the API refused both of these on exactly that ground. What
 * changes the calculus is knowledge — `current_password` is checked against the
 * hash, so the token alone is not enough, and somebody who knows the password
 * can already do all of this from a browser.
 *
 * ⚠️ AND THE ADDRESS IS BEHIND IT TOO, THOUGH THE WEB'S OWN FORM IS NOT.
 * Whoever holds the mailbox can take the account through a password reset, so
 * the address is the takeover vector rather than a detail of the profile — and
 * the compensating control the web relies on is a fresh session behind a second
 * factor, which a token minted months ago is not.
 *
 * ⚠️ AN ACCOUNT WITH NO PASSWORD IS REFUSED HERE AND SENT TO THE WEB. The first
 * version of this file made `current_password` `nullable` for somebody who
 * arrived over Google, copying {@see \App\Http\Requests\PasswordRequest} so
 * that they could SET one from the phone. That copied the rule and not the
 * control behind it: on the web the exception sits behind a session minted
 * minutes ago through a second factor, and here it sat behind the token alone.
 * A stolen unlocked handset paired to such an account could set a password
 * with no knowledge at all, change the address with the password it had just
 * set, and own the account — the exact takeover the paragraph above says this
 * file prevents. With no password there is no knowledge to ask for, so there
 * is nothing this API can honestly check; the web can, and the 403 says so in
 * a sentence the phone puts on the screen.
 *
 * ⚠️ `current_password:sanctum` NAMES THE GUARD, AND THE DEFAULT WOULD BE
 * WRONG. Laravel's rule asks `Auth::guard($guard)->user()`, and an API request
 * has no `web` user at all — unnamed, the rule would compare against nobody and
 * refuse every honest attempt.
 *
 * @package App\Http\Requests\Api
 */
class CredentialRequest extends FormRequest
{
    /**
     * @return bool Whether this account has a password to be asked for. The
     *         route is gated on `auth:sanctum` and WRITE already; this is the
     *         one further question, and "no" is a 403 with a reason rather than
     *         a rule that quietly asks for nothing.
     */
    public function authorize(): bool
    {
        return $this->hasPassword();
    }

    /**
     * ⚠️ A SENTENCE, NOT THE FRAMEWORK'S "This action is unauthorized." The
     * phone puts this on the screen, in front of somebody who did nothing
     * wrong, so it has to say where to go — and it is `error`, the key every
     * other refusal this API writes for a screen uses.
     *
     * @return void
     */
    protected function failedAuthorization(): void
    {
        throw new HttpResponseException(response()->json([
            'success' => false,
            'error' => __('api.credential_needs_password'),
        ], 403));
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $rules = [
            'current_password' => ['required', 'current_password:sanctum'],
        ];

        if ($this->routeIs('api.v1.profile.password')) {
            // ⚠️ THE SAME `min(12)` THE WEB ASKS FOR. Two validators over one
            // column that disagree is an account whose password is acceptable
            // on one screen and refused on the other.
            //
            // ⚠️ AND NOT `confirmed`. The web's form has two boxes because a
            // browser field hides what is typed and a typo locks somebody out;
            // a phone can show the password it is about to set, and asking for
            // it twice on a soft keyboard is how people paste the same mistake
            // in twice.
            $rules['password'] = ['required', 'string', Password::min(12)];
        } else {
            $rules['email'] = [
                'required',
                'email',
                'max:191',
                Rule::unique('users', 'email')->ignore($this->user()?->getAuthIdentifier()),
            ];
        }

        return $rules;
    }

    /**
     * @return bool `password_hash`, never `password` — the second column is the
     *         framework's and is empty for everybody here.
     */
    private function hasPassword(): bool
    {
        return (string) ($this->user()?->password_hash ?? '') !== '';
    }
}
