<?php

namespace App\Support;

use App\Services\Api\DevicePairing;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;

/**
 * Signing in on the phone by borrowing the sign-in this product already has.
 *
 * ⚠️ THE APP OPENS THE REAL SIGN-IN RATHER THAN REBUILDING IT. Password, second
 * factor, passkey, Google, Apple, a suspended account, a locked-out address, an
 * invitation waiting — every one of those is already decided in one place, by
 * code that is already tested, and none of it has to be decided a second time
 * for a build that may sit in an app store for six months. What the app gets
 * back is a bearer token, which is the only credential it was ever meant to
 * hold.
 *
 * ⚠️ IT HOOKS THE SAME FOUR PLACES {@see JoinIntent} DOES, and that is not a
 * coincidence: those four are every point at which somebody finishes signing
 * in. A fifth way in added tomorrow needs a line here, and the symmetry is what
 * makes that obvious.
 *
 * ⚠️ THE REDIRECT TARGET IS A CONSTANT AND NEVER A PARAMETER. `piju://auth` is
 * built from {@see DevicePairing::SCHEME}; nothing on this path reads `?next=`,
 * `intended` or a Referer. That is the rule `SessionController` and
 * `SocialController` both state, and it matters more here, because this is the
 * one redirect that carries a credential-shaped value.
 *
 * ⚠️ AND WHAT COMES BACK ON THAT REDIRECT IS A CODE, NOT A TOKEN, BECAUSE A
 * CUSTOM SCHEME IS NOT A SECURE CHANNEL. Any application on the device may
 * claim `piju://`, so a token in the query string is a token handed to whoever
 * registered the scheme last. The app therefore mints a random `code_verifier`
 * before it opens the browser, sends only its SHA-256, and exchanges the
 * returned code for a token by presenting the verifier — which the interceptor
 * never saw. This is PKCE, and it is the reason the code alone is worth
 * nothing. Five minutes, single use.
 */
final class AppHandoff
{
    /** The pending flow, in the session that is signing in. */
    private const KEY = 'app.handoff';
    private const DEV_SCHEME = 'piju-dev';

    /**
     * Flashed when the app asked for the passkey door.
     *
     * ⚠️ A BOOLEAN IN THE SESSION, NEVER THE REQUEST'S OWN WORD ON THE PAGE.
     * `?hint=` arrives on a URL any application on the device may open, on the
     * one host that takes a password; what the sign-in page reads is this key
     * being present, set only after the controller matched the query against a
     * literal. Nothing the request wrote is ever rendered.
     */
    public const PASSKEY_HINT = 'app.handoff.passkey';

    /** Where the minted code lives while the app comes to collect it. */
    private const CODE = 'app-handoff:';

    /** Long enough to sign in and answer a second factor. */
    public const FLOW_LIFETIME = 900;

    /**
     * ⚠️ SHORT, BECAUSE IT IS IN A URL A DEVICE JUST BROADCAST. The app is
     * already awake and exchanging it the moment the browser closes; anything
     * longer is only a wider window for whoever else answered the scheme.
     */
    public const CODE_LIFETIME = 300;

    /** RFC 7636's own bounds, in its own alphabet. */
    public const CHALLENGE_PATTERN = '/^[A-Za-z0-9\-_]{43,128}$/';

    /**
     * ⚠️ A VERIFIER IS NOT A CHALLENGE, AND ITS ALPHABET IS WIDER. The
     * challenge is `base64url(sha256(verifier))`, so it can only ever be
     * `[A-Za-z0-9-_]`; the VERIFIER is whatever the client chose out of RFC
     * 7636's unreserved set, which also contains `.` and `~`. Checking the
     * verifier against the challenge's pattern refuses every conformant client
     * that happens to draw one of those two characters — and refuses it AFTER
     * the code has been spent, so there is nothing to retry with. Our own
     * client draws from the narrower set, which is why this cost nothing until
     * a second client existed.
     */
    public const VERIFIER_PATTERN = '/^[A-Za-z0-9\-._~]{43,128}$/';

    /**
     * Where a finished sign-in sends the browser.
     *
     * @return string
     */
    public static function link(string $code, bool $dev = false): string
    {
        return ($dev ? self::DEV_SCHEME : DevicePairing::SCHEME) . '://auth?code=' . rawurlencode($code);
    }

    /**
     * Note that this browser is signing in on behalf of the app.
     *
     * @param Request $request
     * @param string $challenge The app's `code_challenge`, already validated.
     * @return void
     */
    public static function remember(Request $request, string $challenge, bool $dev = false): void
    {
        $request->session()->put(self::KEY, [
            'challenge' => $challenge,
            'dev' => $dev,
            'expires' => time() + self::FLOW_LIFETIME,
        ]);
    }

    /**
     * The challenge this browser is carrying, if it still is.
     *
     * @param Request $request
     * @return string|null
     */
    public static function held(Request $request): ?string
    {
        $flow = $request->session()->get(self::KEY);

        if (!is_array($flow) || !is_string($flow['challenge'] ?? null)) {
            return null;
        }

        // ⚠️ EXPIRY IS CHECKED HERE RATHER THAN LEFT TO THE SESSION. A session
        // lives for hours; a sign-in somebody abandoned before lunch must not
        // hand a token to an app that asked for one at breakfast.
        if ((int) ($flow['expires'] ?? 0) < time()) {
            self::forget($request);

            return null;
        }

        return $flow['challenge'];
    }

    /**
     * @param Request $request
     * @return void
     */
    public static function forget(Request $request): void
    {
        $request->session()->forget(self::KEY);
    }

    /**
     * Finish the handoff, if there is one to finish.
     *
     * ⚠️ CALLED AFTER `Auth::login()`, NEVER BEFORE. The code names a user id,
     * and the only id it may name is one this request has just authenticated.
     *
     * @param Request $request
     * @return RedirectResponse|null null when this sign-in is an ordinary one.
     */
    public static function afterSignIn(Request $request): ?RedirectResponse
    {
        return self::pendingUrl($request) === null ? null : redirect()->route('login.app.confirm');
    }

    /**
     * Where a finished sign-in goes when an app is waiting for it.
     *
     * ⚠️ THE CONSENT PAGE, NOT THE APP. This used to mint the code and redirect
     * to `piju://` the moment a sign-in completed, which made the whole handoff
     * reachable by getting somebody to open one URL — the `code_challenge` is a
     * query parameter, so PKCE binds the code to the caller and says nothing
     * about whether the caller is an app this person asked for. Every door now
     * lands on {@see AppSignInController::confirm()}, and only the POST behind
     * it mints.
     *
     * @param Request $request
     * @return string|null null when this sign-in is an ordinary one.
     */
    public static function pendingUrl(Request $request): ?string
    {
        return self::held($request) === null ? null : route('login.app.confirm');
    }

    /**
     * The same answer as a URL, for the one sign-in path that replies in JSON.
     *
     * @param Request $request
     * @return string|null
     */
    public static function destination(Request $request): ?string
    {
        $challenge = self::held($request);
        $userId = (int) Auth::id();

        if ($challenge === null || $userId <= 0) {
            return null;
        }

        $dev = $request->session()->get(self::KEY . '.dev') === true;

        // Single use from this side too: a browser that has handed the app a
        // code must not hand it another one by going Back.
        self::forget($request);

        return self::link(self::mint($userId, $challenge), $dev);
    }

    /**
     * Trade a code and its verifier for the user it was minted for.
     *
     * ⚠️ PULLED, NOT READ. The code is spent whether or not the verifier
     * matches — a wrong verifier is either a bug or an interception, and
     * neither deserves a second attempt at the same code.
     *
     * ⚠️ `hash_equals`, BECAUSE THIS IS A SECRET COMPARISON. The challenge is
     * derived from a value only the real caller holds.
     *
     * @param string $code
     * @param string $verifier
     * @return int|null The user id, or null when the code is unknown, spent,
     *                  expired, or presented without the verifier it was bound to.
     */
    public static function redeem(string $code, string $verifier): ?int
    {
        if (preg_match('/^[A-Za-z0-9]{64}$/', $code) !== 1) {
            return null;
        }

        // ⚠️ THE SHAPE OF THE VERIFIER IS CHECKED BEFORE THE CODE IS SPENT.
        // `Cache::pull` is destructive and deliberately so — a wrong verifier
        // is an interception and must not get a second go at the same code —
        // but a verifier that is not even the right SHAPE has proved nothing
        // about anybody, and burning the code on it turns a client-side typo
        // into a sign-in the person has to start again.
        if (preg_match(self::VERIFIER_PATTERN, $verifier) !== 1) {
            return null;
        }

        $held = Cache::pull(self::CODE . $code);

        if (!is_array($held)) {
            return null;
        }

        $expected = self::challengeFor($verifier);

        if ($expected === null || !hash_equals((string) ($held['challenge'] ?? ''), $expected)) {
            return null;
        }

        return (int) ($held['user_id'] ?? 0) ?: null;
    }

    /**
     * `base64url(sha256(verifier))`, which is RFC 7636's S256 and the only
     * method this accepts.
     *
     * ⚠️ PLAIN IS NOT SUPPORTED, DELIBERATELY. It exists in the RFC for devices
     * that cannot hash; a phone running this application can, and offering the
     * weaker method is offering an attacker the choice.
     *
     * @param string $verifier
     * @return string|null null when the verifier is not in the RFC's shape.
     */
    public static function challengeFor(string $verifier): ?string
    {
        if (preg_match(self::VERIFIER_PATTERN, $verifier) !== 1) {
            return null;
        }

        // ⚠️ {@see Jose::encode()}, NOT A FOURTH HAND-ROLLED BASE64URL. Its own
        // docblock says why: a second copy of that conversion is a second copy
        // that can be fixed in one place and stay broken in the other — and
        // this is the copy on the PKCE path, where the value it produces is
        // compared with `hash_equals` against a challenge the client computed.
        // A correction to the padding or the alphabet that missed this one
        // would not error; every handoff would simply refuse to redeem, with
        // the code already spent.
        return Jose::encode(hash('sha256', $verifier, true));
    }

    /**
     * @param int $userId
     * @param string $challenge
     * @return string
     */
    private static function mint(int $userId, string $challenge): string
    {
        $code = Str::random(64);

        Cache::put(self::CODE . $code, [
            'user_id' => $userId,
            'challenge' => $challenge,
        ], now()->addSeconds(self::CODE_LIFETIME));

        return $code;
    }
}
