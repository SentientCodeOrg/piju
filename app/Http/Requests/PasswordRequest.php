<?php

namespace App\Http\Requests;

use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Rules\Password;

/**
 * Setting or changing this person's password.
 *
 * ⚠️ THE CURRENT PASSWORD IS REQUIRED ONLY IF THEY HAVE ONE. Somebody who
 * arrived over SSO has `password_hash` NULL and has never had one to type;
 * demanding it would leave them unable to add a password at all, which is the
 * one thing that would let them in when their instance is unreachable.
 *
 * ⚠️ AND IT IS CHECKED AGAINST THE HASH, not merely present. `current_password`
 * is Laravel's own rule and compares against the guard's user — the reason the
 * field exists is that a live session found unlocked is otherwise a password
 * change.
 *
 * ⚠️ AND IT EXTENDS THIS APPLICATION'S OWN BASE, NOT LARAVEL'S. It did not
 * until the security tab crossed to React: without
 * {@see \App\Http\Requests\FormRequest::failedValidation()} a refusal here
 * answers Laravel's stock 302-back for a browser form, which a `fetch`
 * follows silently and then tries to parse as JSON — so a wrong current
 * password drew no field error at all, and the form reported nothing. The
 * base class answers `{success, error, message, errors}` at 422 to a `fetch`
 * caller, which `useSettingsForm` reads per field, and still hands an Inertia
 * caller the redirect-back Inertia's own client requires
 * (`wantsJsonFailure()` reads `X-Inertia` first).
 * dev-docs/2026-09-05-react-settings-dialog.md §2, §3.3.
 *
 * @package App\Http\Requests
 */
class PasswordRequest extends FormRequest
{
    /**
     * ⚠️ `false`, WHICH IS NOT A HEDGE — IT IS WHAT KEEPS THE OLD BEHAVIOUR
     * EXACTLY. The base defaults to `true`, and `true` would answer a plain
     * browser form post — no `fetch`, no XHR — with a 422 JSON body instead of
     * Laravel's redirect-back, which is the one thing reparenting this class
     * was not meant to change. `wantsJsonFailure()` still returns true for a
     * caller that ASKED for JSON, and `useSettingsForm` sends
     * `X-Requested-With: XMLHttpRequest` on every write, so the React tab gets
     * the `{success, error, message, errors}` envelope either way — see the
     * base class's own docblock for why the endpoint declares this rather than
     * the request guessing.
     *
     * @var bool
     */
    protected bool $respondsWithJson = false;

    /**
     * ⚠️ KEPT, AND IT OVERRIDES THE BASE'S `return true`. This is not a
     * route-level rule restated: the rules below read `Auth::user()`, so a
     * request that reached here with no guard would fatal rather than refuse.
     *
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
        $hasPassword = (string) (Auth::user()->password_hash ?? '') !== '';

        return [
            'current_password' => [$hasPassword ? 'required' : 'nullable', 'current_password'],
            'password' => ['required', 'confirmed', Password::min(12)],
        ];
    }
}
