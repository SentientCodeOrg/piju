<?php

/**
 * Signing in with a passkey, and no password at all.
 *
 * ⚠️ THIS IS A COMPLETE SIGN-IN, NOT A SECOND FACTOR. A passkey is two factors
 * already — something the person has, unlocked by something they are or know —
 * so a key that verified the user is enough on its own. That is also why
 * `userVerification` is REQUIRED when the challenge is built: without it a
 * stolen unlocked laptop is the whole authentication.
 *
 * ⚠️ AND IT DOES NOT GO ON TO ASK FOR A CODE. Somebody with an authenticator
 * app AND a passkey has set up two ways in, not a two-step passkey — making the
 * key ask for a TOTP code afterwards would be asking for a second factor on top
 * of a factor that is already two.
 *
 * ⚠️ NOTHING IN THE REQUEST NAMES ANYBODY. Who signed in is whoever the
 * credential belongs to, looked up by the credential id the authenticator
 * returned — never by an address in the payload. An endpoint that took an email
 * and answered differently for one that exists is an account-enumeration
 * endpoint, and this one is reachable by anybody.
 *
 * @package App\Http\Controllers\Auth
 */

namespace App\Http\Controllers\Auth;

use App\Services\Mcp\McpOAuth;
use App\Support\AppHandoff;
use App\Support\BrowserTimezone;
use App\Support\JoinIntent;
use App\Support\PublishEditIntent;
use App\Http\Controllers\Controller;
use App\Services\Auth\PasskeyService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;
use Throwable;

class PasskeyLoginController extends Controller
{
    /** Failed ceremonies from one address before it is made to wait. */
    private const TRIES = 20;

    /**
     * @param PasskeyService $passkeys
     */
    public function __construct(private readonly PasskeyService $passkeys)
    {
    }

    /**
     * POST /passkey/options
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function options(Request $request): JsonResponse
    {
        return response()->json($this->passkeys->assertionOptions());
    }

    /**
     * POST /passkey/login
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function login(Request $request): JsonResponse
    {
        // ⚠️ THROTTLED ON THE ADDRESS ALONE, which is unlike every other
        // throttle here — there is no account to key on until the ceremony has
        // succeeded, and by then there is nothing left to limit. The ceiling is
        // high because a person retrying a fingerprint is not an attacker and a
        // forged assertion cannot be produced by guessing at all.
        $key = 'passkey-login|' . $request->ip();

        if (RateLimiter::tooManyAttempts($key, self::TRIES)) {
            return response()->json(['error' => __('security.passkeys_failed')], 429);
        }

        try {
            $passkey = $this->passkeys->assert((array) $request->input('credential', []));
        } catch (Throwable $e) {
            RateLimiter::hit($key);
            report($e);

            return response()->json(['error' => __('security.passkeys_failed')], 422);
        }

        $user = $passkey->user;

        // ⚠️ `is_active` HERE TOO. The credential is valid for ever once
        // registered; whether the account it belongs to may still be signed
        // into is a separate question, asked at the last possible moment.
        if ($user === null || !$user->is_active) {
            return response()->json(['error' => __('security.passkeys_failed')], 422);
        }

        RateLimiter::clear($key);

        // ⚠️ THE CHECKBOX ON THIS CARD IS THIS DOOR'S TOO. `SignInView` draws
        // "keep me signed in" and the passkey button on the one card, and a
        // ceremony that ignored the tick would be the one way in off that
        // card stuck at the plain session's thirty-day life
        // (`SESSION_LIFETIME=43200`) whatever was chosen, never reaching the
        // recaller's four hundred (`CookieJar::forever()` is 576000 minutes,
        // not five years). It rides in the JSON body for the reason
        // `timezone` already does — this door answers a fetch, not a form
        // post — and `$request->boolean()` reads JSON the same way it reads a
        // form.
        Auth::login($user, $request->boolean('remember'));
        $request->session()->regenerate();

        // ⚠️ AFTER THE ASSERTION HAS BEEN ACCEPTED, like the other doors. The
        // value rides in the JSON body because this one is a fetch rather than
        // a form post; it fills a null and never overwrites. See
        // App\Support\BrowserTimezone.
        BrowserTimezone::remember((int) $user->id, $request->input('timezone'));

        // ⚠️ ALL THREE INTENTS ARE CHECKED HERE TOO, and this door is the one
        // most easily forgotten: it answers JSON rather than a redirect, so it
        // does not look like the other four. A person whose only credential is a
        // passkey would otherwise be the one reader who could not sign a phone
        // in at all — and, until the join line below, the one reader whose
        // pending INVITATION was thrown away by signing in to accept it.
        // The order is the four redirect doors' order: a handoff outranks a
        // join, a join outranks a publish-edit, because the app is waiting on
        // an open socket and the invitation is not going anywhere.
        return response()->json([
            'ok' => true,
            'redirect' => AppHandoff::pendingUrl($request)
                ?? JoinIntent::pendingUrl($request)
                ?? PublishEditIntent::pendingUrl($request)
                ?? McpOAuth::pendingUrl($request)
                ?? $this->applicationUrl(),
        ]);
    }

    /**
     * @return string
     */
    private function applicationUrl(): string
    {
        $host = (string) config('piju.hosts.app', '');

        return $host === '' ? url('/') : 'https://' . $host . '/';
    }
}
