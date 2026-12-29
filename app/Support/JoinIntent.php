<?php

namespace App\Support;

use App\Services\Invitations;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;

/**
 * An invitation somebody opened before they were signed in.
 *
 * ⚠️ THE ONE REDIRECT AFTER SIGN-IN THAT IS NOT THE HOME PAGE, and it is
 * built from the SESSION, never from the request. Sign-in deliberately reads
 * no `?next=`, no `intended`, no Referer — an open redirect on the host that
 * takes the password is the one that gets used. This is a token this
 * application put in the session itself when a guest opened /join/{token},
 * and the path it becomes is this application's own.
 */
final class JoinIntent
{
    private const KEY = 'join.token';

    public static function remember(Request $request, string $token): void
    {
        if (Invitations::looksLikeToken($token)) {
            $request->session()->put(self::KEY, $token);
        }
    }

    public static function forget(Request $request): void
    {
        $request->session()->forget(self::KEY);
    }

    /**
     * The token this session is still holding, if any.
     *
     * @param Request $request
     * @return string|null
     */
    public static function held(Request $request): ?string
    {
        $token = $request->session()->get(self::KEY);

        return is_string($token) && Invitations::looksLikeToken($token) ? $token : null;
    }

    /**
     * Where to send somebody who just signed in, if they were joining.
     *
     * ⚠️ IT READS THE TOKEN, IT DOES NOT SPEND IT. This was a `pull()`, so
     * sign-in was the ONE moment the invitation existed: a guest who opened the
     * link, registered, and then landed anywhere but the join page — a slow
     * redirect, a closed tab, a second sign-in — had nothing left anywhere in
     * the product pointing at it, and the token cannot be recovered from the
     * hash that is stored. {@see forget()} is what spends it, once the
     * invitation has actually been taken.
     */
    public static function afterSignIn(Request $request): ?RedirectResponse
    {
        $to = self::pendingUrl($request);

        return $to === null ? null : redirect()->to($to);
    }

    /**
     * The same answer as a URL, for the sign-in path that replies in JSON.
     *
     * ⚠️ IT EXISTS SO THE PASSKEY DOOR CANNOT FORGET THE INVITATION. That door
     * answers a fetch rather than a redirect, so it could not call
     * {@see self::afterSignIn()} and was written with only the app handoff in
     * it — an invitee who opened `/join/{token}`, was bounced to sign in and
     * authenticated with a passkey landed on Home with the invitation silently
     * dropped and the token still unspent. Two intents and five doors is a list
     * that has to be kept in step by hand; giving both intents the same two
     * shapes is what makes keeping it in step possible.
     *
     * @param Request $request
     * @return string|null
     */
    public static function pendingUrl(Request $request): ?string
    {
        $token = self::held($request);

        return $token === null ? null : '/join/' . $token;
    }
}
