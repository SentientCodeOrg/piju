<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Auth\TwoFactorChallengeController;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\TokenRequest;
use App\Models\User;
use App\Services\Api\CommandFailed;
use App\Services\Api\DeviceTokens;
use App\Services\Auth\TwoFactorService;
use App\Support\AppHandoff;
use App\Support\Demo;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Laravel\Sanctum\PersonalAccessToken;

/**
 * Signing in from the app, and trading a browser handoff for a token.
 *
 * ⚠️ THIS IS THE ONLY ENDPOINT IN THE PRODUCT THAT TAKES A PASSWORD OVER THE
 * API, and it exists because a phone typing its owner's own password into its
 * own keyboard is what every task manager does and what people expect. It is
 * held to the web form's rules by extending its request rather than restating
 * them — see {@see TokenRequest}.
 *
 * ⚠️ THE SECOND FACTOR IS NOT OPTIONAL HERE, and getting that wrong would be
 * the whole point of a second factor. A correct password alone mints nothing:
 * an account with a factor set up gets a challenge back, and the token is
 * minted by {@see twoFactor()} or not at all. There is no trusted-device
 * shortcut on this door — `KnownDevices` rides on a browser cookie, and a
 * stateless API caller has none to present, so every sign-in here is
 * challenged.
 *
 * ⚠️ AND GOOGLE AND APPLE DO NOT COME THROUGH HERE AT ALL. They go through a
 * system browser, against the sign-in this product already runs, and come back
 * as a PKCE code that {@see exchange()} redeems — which is what keeps
 * `config/social.php`'s "nothing verifies the id_token signature, on purpose"
 * true. An `id_token` posted here by a phone would be a token this application
 * did not fetch itself, and accepting one would mean fetching JWKS and checking
 * a signature: a security-critical path we do not currently need and therefore
 * do not have.
 *
 * ⚠️ THE ANSWER NEVER SAYS WHO SIGNED IN. It is one line away from being
 * useful — the client still cannot compute "assigned to me" for want of its own
 * user id — but a field only ONE of the two ways in can supply is worse than no
 * field: the screens would work for somebody who typed a password and quietly
 * not for somebody who paired by QR. That id belongs in the directory endpoint
 * the mobile plan's §9 already asks for.
 *
 * @package App\Http\Controllers\Api
 */
class TokenController extends Controller
{
    /** Where a half-finished sign-in waits for its code. */
    private const CHALLENGE = 'api-two-factor:';

    /** The same ten minutes the web challenge gets. */
    private const CHALLENGE_LIFETIME = 600;

    /** Wrong codes before this challenge is made to wait. */
    private const TRIES = 5;

    /** Mailings of a code per challenge, per window. */
    private const MAILINGS = 5;

    /**
     * POST /api/v1/tokens — email and password.
     *
     * @param TokenRequest $request
     * @param TwoFactorService $twoFactor
     * @param DeviceTokens $tokens
     * @return JsonResponse
     */
    public function store(TokenRequest $request, TwoFactorService $twoFactor, DeviceTokens $tokens): JsonResponse
    {
        // Validates, throttles on address AND ip, refuses a suspended account
        // with the same sentence as a wrong password, and signs nobody in.
        $user = $request->authenticate();

        // ⚠️ BEFORE ANY 2FA CHALLENGE: the shared demo never holds a device token.
        if (Demo::is($user)) {
            return $this->refuse('demo_refused', Demo::refusal(), 403);
        }

        $abilities = $request->abilities();
        $device = (string) $request->string('device_name');

        if ($twoFactor->isRequiredFor((int) $user->id)) {
            return $this->challenge($user, $device, $abilities, $twoFactor);
        }

        return $this->mint($user, $device, $abilities, $tokens);
    }

    /**
     * POST /api/v1/tokens/two-factor — the code, against the challenge.
     *
     * ⚠️ THE CHALLENGE IS THE ONLY THING THAT SAYS WHO THIS IS. It is not a
     * credential the caller chose and it names a user id the password already
     * proved, which is why this endpoint takes no address: an endpoint that
     * accepted a code beside an email would be a second way to guess codes
     * against any account, with no password in the way.
     *
     * @param Request $request
     * @param TwoFactorService $twoFactor
     * @param DeviceTokens $tokens
     * @return JsonResponse
     */
    public function twoFactor(Request $request, TwoFactorService $twoFactor, DeviceTokens $tokens): JsonResponse
    {
        $validated = $request->validate([
            'challenge' => ['required', 'string', 'max:64'],
            'code' => ['required', 'string', 'max:64'],
            'recovery' => ['sometimes', 'boolean'],
        ]);

        $key = (string) $validated['challenge'];
        $held = Cache::get(self::CHALLENGE . $key);

        if (!is_array($held)) {
            return $this->refuse('two_factor_unknown', __('api.two_factor_unknown'), 401);
        }

        $userId = (int) ($held['user_id'] ?? 0);

        // ⚠️ KEYED ON THE PERSON, AND ON THE WEB DOOR'S OWN KEY. Two things
        // were wrong with keying this on `$key`, the challenge id. A challenge
        // is minted by POSTing a correct password, and `LoginRequest` clears
        // the login limiter on every success — so five wrong codes were
        // followed by a new challenge with an empty bucket, for ever, and the
        // second factor had no ceiling at all for anybody who already held the
        // password. And a bucket of our own would have been a second five on
        // top of the web form's five: the rule `TokenRequest` states for the
        // password applies here unchanged, because "two doors with two counters
        // is one door with twice the attempts".
        // And the account-wide ceiling the web door states, on its own key.
        $throttle = 'two-factor|' . $userId . '|' . $request->ip();
        $account = 'two-factor|' . $userId;

        foreach ([$throttle => self::TRIES, $account => TwoFactorChallengeController::ACCOUNT_TRIES] as $bucket => $max) {
            if (RateLimiter::tooManyAttempts($bucket, $max)) {
                return $this->refuse('two_factor_too_many', __('security.code_too_many', [
                    'seconds' => RateLimiter::availableIn($bucket),
                ]), 429);
            }
        }

        $code = (string) $validated['code'];

        $ok = ($validated['recovery'] ?? false)
            ? $twoFactor->verifyRecoveryCode($userId, $code)
            : ($twoFactor->verifyTotp($userId, $code) || $twoFactor->verifyEmailCode($userId, $code));

        if (!$ok) {
            RateLimiter::hit($throttle);
            RateLimiter::hit($account, TwoFactorChallengeController::ACCOUNT_DECAY);

            return $this->refuse('two_factor_invalid', __('security.code_invalid'), 422);
        }

        RateLimiter::clear($throttle);

        // ⚠️ EVERY OTHER LIVE CODE DIES HERE, exactly as the web challenge does
        // it: one was just spent, and any others mailed during the same attempt
        // would otherwise stay good for the rest of their ten minutes, in a
        // mailbox, after the sign-in they belonged to has already happened.
        $twoFactor->forgetEmailCodes($userId);

        // ⚠️ AND THE CHALLENGE IS SPENT WHATEVER HAPPENS NEXT. A challenge that
        // survived its own success is a second token for one password.
        Cache::forget(self::CHALLENGE . $key);

        // ⚠️ `is_active` IS RE-CHECKED HERE, and this is the last moment before
        // they are let in. The password step refused a suspended account
        // through `LoginRequest`'s credentials, but that was up to ten minutes
        // ago and a challenge outlives an admin pressing suspend — so without
        // this an account deactivated mid-flow still minted a device token
        // that no other door would have issued, and `SetApiTenantContext`
        // reads `tenant_users.suspended_at` rather than `users.is_active`, so
        // nothing downstream would have caught it either. `exchange()` below
        // has always checked; this path was written without it.
        $user = User::find($userId);

        if (!$user instanceof User || !$user->is_active) {
            return $this->refuse('two_factor_unknown', __('api.two_factor_unknown'), 401);
        }

        if (Demo::is($user)) {
            return $this->refuse('demo_refused', Demo::refusal(), 403);
        }

        return $this->mint(
            $user,
            (string) ($held['device_name'] ?? 'Phone'),
            is_array($held['abilities'] ?? null) ? $held['abilities'] : [DeviceTokens::READ],
            $tokens
        );
    }

    /**
     * POST /api/v1/tokens/two-factor/email — send the code by mail.
     *
     * ⚠️ ONLY IF THEY TURNED IT ON. Otherwise this route is a way to make the
     * product send mail to any address that has an account, at whatever rate
     * the limiter allows — which is the same guard the web challenge states.
     *
     * @param Request $request
     * @param TwoFactorService $twoFactor
     * @return JsonResponse
     */
    public function emailCode(Request $request, TwoFactorService $twoFactor): JsonResponse
    {
        $validated = $request->validate(['challenge' => ['required', 'string', 'max:64']]);

        $held = Cache::get(self::CHALLENGE . (string) $validated['challenge']);

        if (!is_array($held)) {
            return $this->refuse('two_factor_unknown', __('api.two_factor_unknown'), 401);
        }

        $userId = (int) ($held['user_id'] ?? 0);

        if (!in_array('email', $twoFactor->methodsFor($userId), true)) {
            return $this->refuse('two_factor_no_email', __('api.two_factor_no_email'), 422);
        }

        // Shared with the web challenge for the reason the code bucket above
        // is: {@see TwoFactorChallengeController::email()} writes this key.
        $key = 'two-factor-mail|' . $userId . '|' . $request->ip();
        $account = 'two-factor-mail|' . $userId;

        foreach ([$key => self::MAILINGS, $account => TwoFactorChallengeController::ACCOUNT_MAILINGS] as $bucket => $max) {
            if (RateLimiter::tooManyAttempts($bucket, $max)) {
                return $this->refuse('two_factor_too_many', __('security.code_too_many', [
                    'seconds' => RateLimiter::availableIn($bucket),
                ]), 429);
            }
        }

        RateLimiter::hit($key, self::CHALLENGE_LIFETIME);
        RateLimiter::hit($account, TwoFactorChallengeController::ACCOUNT_DECAY);

        $user = User::find($userId);

        if ($user instanceof User) {
            $twoFactor->sendEmailCode($user);
        }

        return response()->json(['success' => true]);
    }

    /**
     * POST /api/v1/tokens/exchange — the code a browser handoff came back with.
     *
     * ⚠️ THE VERIFIER IS THE CREDENTIAL, NOT THE CODE. The code travelled in a
     * `piju://` redirect, which any application on the device may have claimed;
     * the verifier never left this app. {@see AppHandoff::redeem()} is where
     * the two are compared, and it spends the code either way.
     *
     * @param Request $request
     * @param DeviceTokens $tokens
     * @return JsonResponse
     */
    public function exchange(Request $request, DeviceTokens $tokens): JsonResponse
    {
        $validated = $request->validate([
            'code' => ['required', 'string', 'max:128'],
            'code_verifier' => ['required', 'string', 'max:128'],
            'device_name' => ['required', 'string', 'max:100'],
        ]);

        $userId = AppHandoff::redeem((string) $validated['code'], (string) $validated['code_verifier']);
        $user = $userId === null ? null : User::find($userId);

        // ⚠️ ONE ANSWER FOR EVERY WAY THIS FAILS — unknown code, spent code,
        // expired code, wrong verifier, deleted account. Telling them apart
        // would say whether a code was ever real to whoever intercepted it.
        if (!$user instanceof User || !$user->is_active) {
            return $this->refuse('handoff_unusable', __('api.handoff_unusable'), 401);
        }

        return $this->mint(
            $user,
            (string) $validated['device_name'],
            [DeviceTokens::READ, DeviceTokens::WRITE],
            $tokens
        );
    }

    /**
     * @param User $user
     * @param string $device
     * @param array<int, string> $abilities
     * @param TwoFactorService $twoFactor
     * @return JsonResponse
     */
    private function challenge(User $user, string $device, array $abilities, TwoFactorService $twoFactor): JsonResponse
    {
        $key = Str::random(40);

        Cache::put(self::CHALLENGE . $key, [
            'user_id' => (int) $user->id,
            'device_name' => $device,
            'abilities' => $abilities,
        ], now()->addSeconds(self::CHALLENGE_LIFETIME));

        return response()->json([
            'success' => false,
            'error' => [
                'code' => 'two_factor_required',
                'message' => __('api.two_factor_required'),
                'http_status' => 401,
                'challenge' => $key,
                // Which controls to draw. Names, never secrets.
                'methods' => array_values($twoFactor->methodsFor((int) $user->id)),
            ],
        ], 401);
    }

    /**
     * DELETE /api/v1/devices/current — this device signs itself out.
     *
     * ⚠️ THE ONE THING A PHONE COULD NOT DO UNTIL NOW, AND THE REASON IT HAD
     * TO BE ADDED. A device token minted here never expires — `DeviceTokens::
     * mint()` says why that trade is acceptable, and its answer is "because
     * revocation actually works". It worked from the web's security tab and
     * from nowhere else: an app holding a token could forget it locally, which
     * leaves the row alive on the server, still able to read tasks if the
     * value was ever copied off the device. "Sign out" that only forgets is
     * not sign-out.
     *
     * ⚠️ NO ABILITY GATE, ON PURPOSE. `tasks:read` and `tasks:write` scope
     * what a token may do to TASKS; this endpoint acts on the token itself,
     * and a read-only device that cannot sign itself out is the same hole
     * with a smaller blast radius. The route carries `auth:sanctum` and
     * nothing else.
     *
     * ⚠️ AND IT IS ON `RequireConfirmedEmailForApi`'s ALLOWLIST, because a
     * walled phone must be able to leave. Being unable to prove an address is
     * not a reason to be unable to sign out — the wall exists to stop somebody
     * USING the product unproven, not to trap a device that wants out.
     *
     * ⚠️ IDEMPOTENT BY CONSTRUCTION: the token is gone after the first call,
     * so a retry arrives unauthenticated and Sanctum answers 401 before this
     * method runs. A client that retries on a dropped connection sees 401, not
     * a second 200, and both mean the same thing — the device is signed out.
     *
     * @param Request $request
     * @param DeviceTokens $tokens
     * @return JsonResponse
     */
    public function revokeCurrent(Request $request, DeviceTokens $tokens): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();

        // ⚠️ A SESSION-AUTHENTICATED CALLER HAS NO TOKEN TO REVOKE, AND
        // `TransientToken` IS NOT A MODEL. That is what a first-party session
        // (and `actingAs()` in a test) carries: a stand-in with `can()` and
        // nothing else — no `getKey()`, no row, no id. Asking it for one is a
        // fatal, on a route whose entire job is to be safe to call, so the
        // type is checked rather than the value.
        $id = $this->currentTokenId($user);

        if ($id === 0) {
            return $this->refuse('no_device_token', __('api.no_device_token'), 409);
        }

        $tokens->revoke($user, $id);

        return response()->json(['success' => true, 'revoked' => 1]);
    }

    /**
     * DELETE /api/v1/devices/others — every OTHER device signs out.
     *
     * ⚠️ "I STILL HAVE THIS ONE AND I WANT THE REST GONE" — the phone's half
     * of the web security tab's own "forget other devices", and the answer to
     * a lost or stolen second device when the browser is not to hand.
     * {@see DeviceTokens::revokeOthers()} keeps the caller's own token and
     * purges the push channel of every one it deletes, so a revoked phone
     * stops receiving task titles on its lock screen rather than merely
     * losing its ability to fetch them.
     *
     * ⚠️ NO PASSWORD IS ASKED FOR, AND THAT IS THE SAME BARGAIN THE WEB TAB
     * MAKES. Whoever holds a live token is already inside; requiring the
     * password to make an account SAFER is a step that stops the honest case
     * (a person who lost a device and wants it out now) without stopping the
     * dishonest one (somebody who has the token can already read everything).
     *
     * @param Request $request
     * @param DeviceTokens $tokens
     * @return JsonResponse
     */
    public function revokeOthers(Request $request, DeviceTokens $tokens): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();

        $keep = $this->currentTokenId($user);

        if ($keep === 0) {
            return $this->refuse('no_device_token', __('api.no_device_token'), 409);
        }

        return response()->json(['success' => true, 'revoked' => $tokens->revokeOthers($user, $keep)]);
    }

    /**
     * @param User $user
     * @param string $device
     * @param array<int, string> $abilities
     * @param DeviceTokens $tokens
     * @return JsonResponse
     */
    private function mint(User $user, string $device, array $abilities, DeviceTokens $tokens): JsonResponse
    {
        try {
            $new = $tokens->mint($user, $device, $abilities);
        } catch (CommandFailed $e) {
            // The device limit, and the two ability refusals. Every one of them
            // is something the caller can act on, so it keeps its own slug.
            return $this->refuse((string) $e->code, $e->getMessage(), $e->status);
        }

        return response()->json([
            'success' => true,
            'token' => $new->plainTextToken,
            'abilities' => $abilities,
        ]);
    }

    /**
     * The row id of the token this request authenticated with, or 0.
     *
     * ⚠️ ONLY A `PersonalAccessToken` HAS ONE. `currentAccessToken()` answers
     * a `TransientToken` for a first-party session — a stand-in that carries
     * `can()` and no row at all — and null for a caller Sanctum resolved some
     * other way. Both mean "there is no device token here", which is a 409 and
     * not a deletion.
     *
     * @param User $user
     * @return int
     */
    private function currentTokenId(User $user): int
    {
        $current = $user->currentAccessToken();

        return $current instanceof PersonalAccessToken ? (int) $current->getKey() : 0;
    }

    /**
     * @param string $code
     * @param string $message
     * @param int $status
     * @return JsonResponse
     */
    private function refuse(string $code, string $message, int $status): JsonResponse
    {
        return response()->json([
            'success' => false,
            'error' => ['code' => $code, 'message' => $message, 'http_status' => $status],
        ], $status);
    }
}
