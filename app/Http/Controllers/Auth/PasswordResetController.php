<?php

/**
 * Password Reset Controller
 *
 * Asking for a reset link, and using one.
 *
 * ⚠️ BOTH HALVES ANSWER THE SAME WAY WHETHER OR NOT THE ADDRESS EXISTS. A form
 * that says "no account with that address" is an account-enumeration endpoint
 * with a helpful label — anybody can type a list of addresses into it and learn
 * which of them are customers. The sign-in form next door is already deliberately
 * vague for the same reason, and these two have to match it or the pair of them
 * answers the question together.
 *
 * ⚠️ AND A DEACTIVATED ACCOUNT GETS NOTHING, silently. Sign-in refuses them, so
 * a reset that worked would hand them a password that opens nothing — and the
 * difference between "no such address" and "deactivated" is exactly what must
 * not be observable.
 *
 * @package App\Http\Controllers\Auth
 */

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Concerns\RendersGuestScreen;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\Auth\AccountReclaim;
use App\Services\Auth\EmailConfirmations;
use App\Services\Auth\KnownDevices;
use Illuminate\Auth\Events\PasswordReset;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password as PasswordRule;
use Illuminate\Validation\ValidationException;
use Inertia\Response as InertiaResponse;

class PasswordResetController extends Controller
{
    use RendersGuestScreen;

    /**
     * GET /forgot-password
     *
     * ⚠️ NO CROSSING OF ITS OWN. `send()`'s `back()` and `update()`'s
     * `redirect()->route('login')` both stay same-host 302s to a screen that
     * already answers with an Inertia response, exactly as they did before
     * this door had one — see plan §3.6's table.
     *
     * @param Request $request
     * @return InertiaResponse
     */
    public function request(Request $request): InertiaResponse
    {
        return $this->guestScreen($request, 'Auth/ForgotPassword', [
            'title' => __('passwords.forgot_title'),
            'lead' => __('passwords.forgot_lead'),
            'brand' => $this->brand(),
            'action' => route('password.email'),

            // `old('email')` — echoed back to its own author and to nobody
            // else, exactly as the Blade field's `value` was.
            'email' => (string) old('email', ''),

            'labels' => [
                'email' => __('auth.email'),
                'submit' => __('passwords.forgot_action'),
                'language' => __('auth.language'),
            ],

            // ⚠️ THE LINK AND ITS OWN LABEL, BOTH PROPS — `/login` has
            // answered with an Inertia response since batch 1, so the
            // container crosses to it with `<Link>` rather than a full load
            // (plan §3.6: "`<Link>` is for guest screen to guest screen").
            'loginHref' => route('login'),
            'backToSignInLabel' => __('passwords.back_to_sign_in'),

            'foot' => $this->foot(),
        ]);
    }

    /**
     * POST /forgot-password
     *
     * @param Request $request
     * @return RedirectResponse
     */
    public function send(Request $request): RedirectResponse
    {
        $request->validate(['email' => ['required', 'email', 'max:191']]);

        $this->throttle($request, 'reset-request');

        $user = User::where('email', $request->string('email')->toString())->first();

        // ⚠️ THE BRANCH IS HERE AND THE ANSWER IS NOT. Everything below returns
        // the same sentence; only whether an email is actually sent differs, and
        // that is not something the browser can see.
        if ($user instanceof User && $user->is_active) {
            Password::sendResetLink(['email' => $user->email]);
        }

        return back()->with('status', __('passwords.sent'));
    }

    /**
     * GET /reset-password/{token}
     *
     * ⚠️ THE TOKEN IS NOT CHECKED HERE, and that is deliberate rather than
     * lazy: checking it would make this page answer "is this token valid",
     * which is a question worth asking a stolen link. It is checked on the
     * POST, once, where a wrong answer costs an attempt against the rate
     * limit. `test_the_form_renders_without_checking_the_token` pins this.
     *
     * @param Request $request
     * @param string $token
     * @return InertiaResponse
     */
    public function edit(Request $request, string $token): InertiaResponse
    {
        return $this->guestScreen($request, 'Auth/ResetPassword', [
            'title' => __('passwords.reset_title'),
            'lead' => __('passwords.reset_lead'),
            'brand' => $this->brand(),
            'action' => route('password.update'),
            'token' => $token,

            // ⚠️ THE ADDRESS IS SHOWN so somebody can see WHICH account they
            // are about to change — a reset form that named no account is one
            // you cannot tell apart from a phishing copy. `old('email')`
            // matters here too: a failed POST redirects back to this same
            // token page, and the address typed there must survive it.
            'email' => (string) old('email', $request->query('email', '')),

            'labels' => [
                'email' => __('auth.email'),
                'password' => __('passwords.new_password'),
                'reveal' => __('auth.password_show'),
                'hide' => __('auth.password_hide'),
                'confirmPassword' => __('passwords.confirm_password'),
                'submit' => __('passwords.reset_action'),
                'language' => __('auth.language'),
            ],

            // ⚠️ THE LINK AND ITS OWN LABEL, BOTH PROPS — `/login` has
            // answered with an Inertia response since batch 1, so the
            // container crosses to it with `<Link>` rather than a full load
            // (plan §3.6: "`<Link>` is for guest screen to guest screen").
            'loginHref' => route('login'),
            'backToSignInLabel' => __('passwords.back_to_sign_in'),

            'foot' => $this->foot(),
        ]);
    }

    /**
     * POST /reset-password
     *
     * @param Request $request
     * @return RedirectResponse
     */
    public function update(Request $request): RedirectResponse
    {
        $request->validate([
            'token' => ['required', 'string'],
            'email' => ['required', 'email'],
            'password' => ['required', 'confirmed', PasswordRule::min(12)],
        ]);

        $this->throttle($request, 'reset-submit');

        $status = Password::reset(
            $request->only('email', 'password', 'password_confirmation', 'token'),
            function (User $user, string $password): void {
                // ⚠️ AN UNCONFIRMED ACCOUNT MAY BE SOMEBODY ELSE'S AT THIS
                // ADDRESS, fitted with a passkey, a second factor and paired
                // phones that a new password leaves working. Whoever holds the
                // mailbox gets it without them. {@see AccountReclaim}
                if (!app(EmailConfirmations::class)->proven($user)) {
                    app(AccountReclaim::class)->reclaim($user);
                }

                // ⚠️ `password_hash`, NOT `password`. Both columns exist here;
                // writing the framework's one produces an account that reports a
                // successful reset and still only opens to the old password —
                // and the person has just spent their one-use token finding out.
                $user->forceFill([
                    'password_hash' => Hash::make($password),
                    'remember_token' => Str::random(60),
                ])->save();

                // ⚠️ AND EVERY TRUSTED DEVICE STOPS BEING ONE. A reset is what
                // somebody does when they believe another person has their
                // password, and a device trusted in the last thirty days SKIPS
                // the second factor — so the one remedy they reached for would
                // have left the attacker needing only the new password. The
                // rotated `remember_token` above undoes a remembered SESSION;
                // this undoes the remembered DEVICE, which outlives it.
                app(KnownDevices::class)->untrustAll((int) $user->id);

                // ⚠️ AND EVERY OTHER WAY IN SIGNS OUT: every browser session and
                // every paired phone, desktop and agent token. The rotated
                // `remember_token` undoes a remembered cookie only; a live
                // `sessions` row and a Sanctum token never expire on their own,
                // so a confirmed account's reset left the attacker signed in.
                // Passkeys stay — `test_resetting_a_confirmed_account_keeps_its_passkeys`.
                DB::table('sessions')->where('user_id', (int) $user->id)->delete();
                app(DeviceTokens::class)->revokeAll($user);
                // The owner's way past a scripted lockout of the sign-in form.
                RateLimiter::clear(\App\Http\Requests\LoginRequest::accountKeyFor((int) $user->id));

                // ⚠️ AND EVERY LIVE ADDRESS CHANGE GOES WITH IT — a reset is
                // the OTHER way the password moves, and the takeover this
                // closes does not care which door was used: an attacker on a
                // stolen session asks to move the address, the account owner
                // notices and reaches for a reset instead of the profile
                // form, and the attacker's 48-hour link kept working right
                // through it. `ProfileController::password()`'s own ⚠️ names
                // the same call for the same reason.
                app(EmailConfirmations::class)->cancel($user, EmailConfirmations::CHANGE);

                event(new PasswordReset($user));
            }
        );

        if ($status !== Password::PASSWORD_RESET) {
            // One message for an expired token, a wrong token and an address
            // that never had one. They are the same fact to the person holding
            // the link: start again.
            throw ValidationException::withMessages(['email' => __('passwords.reset_failed')]);
        }

        return redirect()->route('login')->with('status', __('passwords.reset_done'));
    }

    /**
     * ⚠️ KEYED ON THE ADDRESS AND THE IP TOGETHER, like sign-in. On the address
     * alone, anybody could lock a known account out of resets; on the IP alone,
     * one office behind one NAT shares a budget.
     *
     * @param Request $request
     * @param string $action
     * @return void
     * @throws ValidationException
     */
    private function throttle(Request $request, string $action): void
    {
        $key = $action . '|' . Str::lower((string) $request->input('email')) . '|' . $request->ip();

        if (RateLimiter::tooManyAttempts($key, 5)) {
            throw ValidationException::withMessages([
                'email' => __('auth.throttle', ['seconds' => RateLimiter::availableIn($key)]),
            ]);
        }

        RateLimiter::hit($key, 900);
    }
}
