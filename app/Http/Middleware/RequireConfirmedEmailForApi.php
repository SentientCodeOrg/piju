<?php

/**
 * Require Confirmed Email — the API's own wall.
 *
 * Closes the gap `dev-docs/2026-09-06-pijuapp-email-confirmation.md` §10 named
 * on the day it shipped: {@see RequireConfirmedEmail} sits on the `web`
 * middleware group only, so `POST /api/v1/tokens` mints a bearer token for an
 * unconfirmed account with the right password, and every other `/api/v1`
 * route then answers exactly as it would for a confirmed one. A signup that
 * never opens the mail and never touches a browser again can use the product
 * from a phone forever — the wall exists to force a choice, and a door with
 * no wall on it is not that.
 *
 * ⚠️ NOT A SHARED BASE CLASS WITH {@see RequireConfirmedEmail}, on purpose.
 * The two have exactly one line in common — asking
 * {@see EmailConfirmations::past()} — and everything either of them does
 * ABOUT that answer is different: this one resolves the caller off the
 * `sanctum` guard rather than `$request->user()`, matches an allowlist of
 * bare API paths rather than web ones (no host split, no dynamic
 * `{token}` routes, no public-document prefix), and refuses with a JSON
 * body carrying a machine-readable code rather than redirecting anywhere — a
 * token holder has no screen to be sent to. Factoring out the one shared line
 * would leave a base class holding a single method call and two subclasses
 * that share nothing else, which is a worse read than two short files that
 * each say what they do.
 *
 * ⚠️ `Auth::guard('sanctum')->user()`, NOT `$request->user()` — THOUGH THE
 * TWO ANSWER THE SAME THING TODAY ON EVERY ROUTE THAT CARRIES `auth:sanctum`,
 * WHICH IS NOT A REASON TO DROP THE EXPLICIT GUARD. `auth:sanctum` is ROUTE
 * middleware, priority-sorted ahead of this one — see `bootstrap/app.php`'s
 * `AuthenticatesRequests` priority entry — and
 * `Illuminate\Auth\Middleware\Authenticate::authenticate()` calls
 * `Auth::shouldUse('sanctum')` the instant that guard passes, which makes
 * `$request->user()` resolve off `sanctum` too from that point on. What the
 * explicit guard actually buys is the FOUR routes below that carry no
 * `auth:sanctum` at all — `/v1/tokens` and its three neighbours, where
 * `shouldUse()` never runs and the default guard is still `web` — not
 * protection against a bug that does not reach this class today.
 * `SetApiTenantContext`'s own docblock describes the version of this mistake
 * that DOES still bite: it is PREPENDED to the `api` group, ahead of
 * `auth:sanctum`, where `shouldUse('sanctum')` genuinely has not run yet.
 *
 * ⚠️ AND NOT A COOKIE SESSION EITHER. `Laravel\Sanctum\Guard` also checks
 * `config('sanctum.guard')` (`['web']`) before it looks for a bearer token —
 * which is what lets a first-party SPA authenticate with a cookie instead of
 * one — but only for a request `EnsureFrontendRequestsAreStateful` has
 * already marked, via `Sanctum::statefulApi()`. Nothing in this application
 * ever calls it — there is no first-party frontend sharing this API's
 * session — so a browser's own cookie hitting an `/api` route authenticates
 * nothing here: the guard above resolves a bearer token or nothing at all.
 *
 * ⚠️ `auth:sanctum` IS ROUTE MIDDLEWARE, NOT A MEMBER OF THE `api` GROUP —
 * see `routes/api.php`'s own note beside `/v1/tokens`. So this runs on EVERY
 * `/api` request, including the FOUR that carry no token yet — sign-in, the
 * two second-factor challenges and the PKCE exchange — of which only the
 * FIRST actually takes a password; the other three trade a one-time code or
 * an authorization code instead. A request with no caller must pass through
 * untouched rather than being refused for lacking one: refusing a guest here
 * would turn `/v1/tokens`'s own 401-for-a-wrong-password into a 403 that
 * leaks nothing new but answers the wrong question, and would 403 every
 * throttle- and validation-driven refusal those four routes already give
 * guests on their own terms.
 *
 * ⚠️ THE ALLOWLIST IS THE SAME PROMISE §3.1 MAKES FOR THE WEB, ON THE ONLY
 * SURFACE A TOKEN HOLDER HAS. A wall with no way out is a locked account the
 * moment the address was mistyped at signup, which is the exact failure this
 * whole feature exists to prevent — so a walled token must still be able to
 * see its own pending state, ask to move the address, and resend or cancel
 * that request. `GET /v1/profile/photo` and every other route the phone can
 * reach are NOT on this list on purpose: the web's own wall opens exactly one
 * account tab, not every read, and the parity this class exists for is with
 * that narrowness as much as with the wall itself.
 *
 * ⚠️ AND `/v1/tokens*` NEEDS NO ALLOWLIST ENTRY AT ALL — it is already open,
 * because nothing on it ever carries a caller for this middleware to find. A
 * phone must be able to authenticate before it can do anything else,
 * including fix the address it typed wrong; a token that can then do
 * nothing but read its own profile and fix its own address is the parity
 * this whole file is for, not a hole in it.
 *
 * ⚠️ NO SIGN-OUT ENTRY, UNLIKE THE WEB'S `logout`. There is no
 * session-authenticated, token-revoking route under `/api/v1` today —
 * {@see \App\Services\Api\DeviceTokens}'s own revoke lives behind the web's
 * session-guarded settings screen — so there is nothing here to leave open
 * for it. The day one is added it joins {@see self::ALLOWED} in the same
 * commit, for the same reason `account/language` joined the web's list when
 * that route turned out to reach the wall too.
 *
 * @package App\Http\Middleware
 */

namespace App\Http\Middleware;

use App\Models\User;
use App\Services\Auth\EmailConfirmations;
use App\Support\Locales;
use App\Support\Tenancy\DefaultWorkspace;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

class RequireConfirmedEmailForApi
{
    /**
     * Matched EXACTLY against the normalised method and {@see
     * Request::decodedPath()} — see {@see allowed()}'s own docblock for why
     * neither the raw method nor the raw path is the right half of that
     * comparison, and {@see RequireConfirmedEmail::ALLOWED}'s own note on why
     * a bare path is the wrong tool one level further up: a PATH match alone
     * would open every verb on it, and
     * `api/v1/profile` carries TWO — `GET` reads the profile, which belongs
     * on this list, and `PATCH` rewrites the name, the time zone, the handle
     * and the language ({@see \App\Http\Controllers\Api\ProfileController::update()}),
     * none of which the build note asked to leave open and none of which is
     * the address field this allowlist exists for. Keying on the path alone
     * would have reopened that write the moment somebody read this list
     * top to bottom and matched it to the web's, where the same path
     * legitimately covers both because the web's single form IS the address
     * field. The API split reading from writing, and this allowlist has to
     * track the split it actually made.
     *
     * ⚠️ `GET api/v1/profile` — so a walled phone can see the address it is
     * stuck on and whatever change is already pending, the same fact the
     * web's banner shows on every page.
     *
     * ⚠️ `POST api/v1/profile/email` — the escape hatch itself: it only ever
     * starts a pending change (`EmailConfirmations::send()`,
     * `EmailConfirmations::CHANGE`) and never writes `users.email` directly,
     * so opening it here grants no more than opening the web's own address
     * tab does.
     *
     * ⚠️ `POST api/v1/profile/confirmation/resend` AND `.../cancel` — the
     * API's own pair beside the web's `account/profile/email/resend` and
     * `.../cancel`, added in the same commit as this middleware. NEITHER
     * LIVES UNDER `api/v1/profile/email` ANY MORE, though the web's own pair
     * still lives under `account/profile/email` — `config('piju.auth_paths')`
     * carries `api/v1/profile/email` because {@see
     * \App\Http\Controllers\Api\ProfileController::email()} takes the
     * current password, and `RouteByHost`'s allowlist matches a WHOLE
     * SEGMENT: `str_starts_with($path, 'api/v1/profile/email' . '/')` is
     * true for anything nested under it, so these two inherited a 307 to the
     * sign-in host meant for the one route among the three that actually
     * takes a credential. Every mobile HTTP client strips `Authorization` on
     * a cross-origin redirect, which would have left a walled phone holding
     * a bearer token the sign-in host has no use for and no way back to the
     * host that would have honoured it. `confirmation` is its own segment
     * for exactly this reason, and nothing that takes a password may ever be
     * added beneath it. Refusing either button while leaving the field above
     * open would be a form whose two buttons a phone cannot press.
     *
     * @var list<string>
     */
    private const ALLOWED = [
        'GET api/v1/profile',
        'POST api/v1/profile/email',
        'POST api/v1/profile/confirmation/resend',
        'POST api/v1/profile/confirmation/cancel',

        // ⚠️ LEAVING IS NOT USING. A walled device must be able to sign itself
        // out, and to throw off every OTHER device when one of them is lost —
        // both make the account safer and neither touches a task. This is the
        // API half of the web wall's own `account/security` opening, and it is
        // what the earlier note in this file's docblock promised would join
        // the list the day the route existed.
        'DELETE api/v1/devices/current',
        'DELETE api/v1/devices/others',
    ];

    public function handle(Request $request, Closure $next): Response
    {
        /** @var User|null $user */
        $user = Auth::guard('sanctum')->user();

        if ($user === null || $this->allowed($request)) {
            return $next($request);
        }

        if (!app(EmailConfirmations::class)->past($user)) {
            return $next($request);
        }

        return response()->json([
            'success' => false,
            'error' => [
                'code' => 'email_unconfirmed',
                // ⚠️ IN THE READER'S OWN LANGUAGE, NOT `APP_LOCALE`. Nothing
                // upstream sets the app locale for a bearer-token request —
                // `SetUserLocale` is `web`-only, because it also decides which
                // `resources/js/lang/{locale}.js` bundle a page asks Vite for,
                // which has no meaning for a stateless caller — so without
                // this a walled phone in Italy read this sentence in whatever
                // `APP_LOCALE` happens to be. `__()`'s own third argument
                // renders one string in whatever language is asked without
                // touching the shared default, the same way every
                // notification in this product sets its own locale explicitly
                // rather than trusting what a queue worker was last holding
                // ({@see \App\Services\Auth\EmailConfirmations::localeFor()}).
                'message' => __(
                    'api.email_unconfirmed',
                    ['email' => (string) $user->email],
                    $this->localeFor($user)
                ),
                'http_status' => 403,
                // ⚠️ REPEATED OUTSIDE `error.message` TOO, and this is the
                // "whatever extra fields a client genuinely needs to act" the
                // build note asked for: a client should not have to parse a
                // sentence in three languages to learn which address it is
                // waiting on.
                'email' => (string) $user->email,
            ],
        ], 403);
    }

    /**
     * The address this person is walled behind, matched the way the router
     * itself matches it — not the way the request happened to spell it.
     *
     * ⚠️ `decodedPath()`, NOT `path()`. `Request::path()` hands back the
     * request-target verbatim: `GET /api/v1/%70rofile` reads as
     * `api/v1/%70rofile`, which matches nothing on {@see self::ALLOWED} even
     * though the router decodes that segment and dispatches it to
     * `ProfileController::show()` exactly as `/api/v1/profile` would. That
     * failed CLOSED rather than open — a walled account got the wall's own
     * 403 instead of its profile, never the other way round — but it was
     * still the wrong refusal for a caller who did nothing adversarial: a
     * proxy or a strict URL builder can percent-encode an ordinary path
     * segment for reasons that have nothing to do with this wall.
     * `decodedPath()` is `rawurldecode(path())`, the same normalisation the
     * router applies before it ever matches a route, so this comparison runs
     * against what actually executed rather than the bytes the request
     * happened to arrive with.
     *
     * ⚠️ `HEAD` READS AS `GET`. `Route::get()` registers `GET|HEAD` on one
     * route — `ProfileController::show()` answers either — but this list
     * names `GET api/v1/profile` alone, so an exact-string match sent a HEAD
     * probe of that SAME route into the wall while the GET beside it passed
     * straight through. A method this allowlist never meant to have an
     * opinion about is folded to the one it does before the comparison,
     * rather than doubling every GET entry with a HEAD twin that could drift
     * from it.
     *
     * @param Request $request
     * @return bool
     */
    private function allowed(Request $request): bool
    {
        $method = strtoupper($request->method());
        $method = $method === 'HEAD' ? 'GET' : $method;

        $key = $method . ' ' . trim($request->decodedPath(), '/');

        return in_array($key, self::ALLOWED, true);
    }

    /**
     * ⚠️ THE SAME RULE {@see \App\Services\Auth\EmailConfirmations::localeFor()}
     * STATES FOR A MAILED SENTENCE, ASKED HERE FOR A JSON ONE — and asked the
     * same way, through {@see Locales::forPerson()}. `language_preference` is
     * null for anybody who never chose, which is a real answer and not a
     * missing one; what it falls through to is their WORKSPACE's language and
     * only then the installation's, which is the middle answer reading the
     * column raw did not have.
     *
     * ⚠️ AND `app()->getLocale()` WAS AN EMPTY FLOOR ON THIS PATH ANYWAY. The
     * `api` group prepends the tenant context and nothing else — no
     * `SetUserLocale` — so on a bearer-token request the app locale IS
     * `APP_LOCALE`, which is exactly the wall this method's own call site
     * refuses to answer in.
     *
     * ⚠️ THE DEFAULT WORKSPACE, NOT THE ACTIVE ONE: the wall is about the
     * ACCOUNT, and the active workspace here is whichever one the caller's
     * `X-Tenant-Id` named.
     *
     * @param User $user
     * @return string
     */
    private function localeFor(User $user): string
    {
        $userId = (int) $user->getAuthIdentifier();

        return Locales::forPerson($user->language_preference, DefaultWorkspace::for($userId));
    }
}
