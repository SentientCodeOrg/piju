<?php

/**
 * Require Confirmed Email
 *
 * Stops an application request at `/verify-email` once an account is past its
 * grace period without proving the address it signed up with — plan §3.1 of
 * dev-docs/2026-09-06-pijuapp-email-confirmation.md.
 *
 * ⚠️ `EmailConfirmations::past()` ALREADY ANSWERS "DOES NOTHING" FOR A
 * CONFIRMED ACCOUNT AND FOR `grace_days = null`. It returns `false` the moment
 * `proven()` is true, and `deadlineFor()` — which it also reads — returns
 * `null` the moment `graceDays()` is null, which makes the deadline itself
 * null and `past()` false. So the only two checks this middleware needs of
 * its own are "is anybody signed in" and "is this one of the paths the wall
 * must never cover" — everything else is already the service's own answer,
 * asked once, rather than three separate conditions repeated here and left to
 * drift from it.
 *
 * ⚠️ AND THIS IS THE PART THAT MATTERS MOST: THE ALLOWLIST. A wall that only
 * says "check your mail" is a locked account the moment the address has a
 * typo in it — which is the exact failure this whole feature exists to
 * prevent. So the wall must never cover the screen that lets somebody
 * resend the mail, change the address, or sign out and start again; nor the
 * public documents, nor the health check nothing else in the product may ever
 * depend on being reachable; nor the three OTHER ways an address gets proven
 * or a person gets unstuck — accepting a named invitation, linking or
 * signing in with a provider, and switching language. `EmailConfirmationGateTest`
 * pins every entry.
 *
 * ⚠️ NOR THE SCREEN THAT LETS SOMEBODY ANSWER A SECURITY INCIDENT — added by
 * the 2026-09-06 adversarial review, which found the wall had closed
 * `/account/security` along with every other account tab. Somebody who
 * believes their password is known, or that a device is trusted that should
 * not be, could not change the password and could not revoke the device —
 * and the API mints no revoke route at all, so a phone client had no door
 * either. Both actions make the account SAFER and prove nothing about the
 * address the wall exists to demand, and a password change is what the
 * security mail itself tells a victim to do — it is also what retires a
 * pending address change ({@see \App\Http\Controllers\ProfileController::password()}'s
 * own `EmailConfirmations::cancel()` call), which is exactly the
 * account-takeover door this closes. So `account/security` (the tab),
 * `account/profile/password` (the form, which now renders on that tab even
 * though the route keeps its old path) and the tab's two device-forgetting
 * POSTs are open. TOTP, passkeys and the recovery-code reset are NOT — the
 * security mail asks for a password change or a device revoke, never those,
 * and opening more than the two actions it names is opening more than this
 * fix is for.
 *
 * ⚠️ THE ALLOWLIST IS EXACT-PATH, NOT PREFIX, AND THAT IS THE FIX FOR A REAL
 * HOLE. `str_starts_with($path, $allowed . '/')` on `account/profile` used to
 * open `account/profile/password`, `account/profile/avatar`,
 * `account/profile/avatar/remove` and
 * `account/profile/identities/{id}/unlink` too — every write ON the tab, not
 * only the address field the wall is supposed to leave open. {@see allowed()}
 * matches the plain entries whole-string now; the handful that genuinely
 * carry a variable segment (`verify-email/{token}`, `join/{token}`,
 * `login/{provider}` and its `/link` and `/callback`) are matched by
 * {@see allowedDynamic()} instead, each against exactly the shape its own
 * route declares — never a bare prefix that would swallow a sibling path.
 *
 * ⚠️ NO EXPLICIT CASE FOR THE `?lang=` QUERY STRING, AND THAT IS DELIBERATE
 * RATHER THAN AN OMISSION. {@see SwitchesLanguage} sits earlier in
 * `bootstrap/app.php`'s `web` group and answers a GET carrying that
 * parameter with its own redirect WITHOUT calling `$next()` — so THAT
 * particular switch never reaches this middleware at all, on any page,
 * walled or not. Adding a second check here for it would be a second place
 * that fact could go stale.
 *
 * ⚠️ BUT `POST /account/language` IS A DIFFERENT ROUTE AND DOES REACH HERE —
 * this is the real in-app language switch (the account menu's list,
 * `ProfileController::language()`), not the query-string one, and nothing
 * upstream of this middleware intercepts it. Left off the allowlist it was a
 * walled person with no way to read the product in their own language while
 * stuck on the one screen the wall permits — so `account/language` is on
 * {@see self::ALLOWED} in its own right.
 *
 * ⚠️ APPENDED LAST, AFTER `HandleInertiaRequests`, AND THAT IS WHAT PUTS IT
 * AFTER AUTHENTICATION TOO. `auth` is route middleware, not a member of the
 * `web` group, but it is on `bootstrap/app.php`'s priority list — and so is
 * {@see SetTenantContext}, prepended there ahead of `SubstituteBindings`
 * specifically so it runs after `auth`. Laravel's sort only ever reorders
 * priority-listed middleware; this one is not on that list, so it simply
 * keeps whatever position the `web` group's append order gives it — last,
 * which is after every priority-listed middleware a route carries. See the
 * long comment beside `SetTenantContext` in `bootstrap/app.php` before moving
 * this.
 *
 * ⚠️ AN INERTIA REQUEST MUST NOT GET A PLAIN 302 ACROSS HOSTS — the same rule
 * `HandleInertiaRequests` states for `SessionController` and
 * `RegisterController`. `Inertia::location()` already answers both shapes on
 * its own: a `409` carrying `X-Inertia-Location` for an XHR visit, a plain
 * `Redirect::away()` for anything else — see `vendor/inertiajs/inertia-laravel
 * /src/ResponseFactory.php`'s own `location()`. Nothing here has to branch on
 * `Request::inertia()` itself.
 *
 * @package App\Http\Middleware
 */

namespace App\Http\Middleware;

use App\Services\Auth\EmailConfirmations;
use App\Services\Auth\Social\SocialProviders;
use App\Support\Hosts;
use Closure;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Symfony\Component\HttpFoundation\Response;

class RequireConfirmedEmail
{
    /**
     * Paths matched EXACTLY against `$request->path()` — see {@see allowed()}'s
     * own docblock for why this stopped being a prefix match.
     *
     * ⚠️ `account/profile` IS THE ADDRESS TAB — the escape hatch for whoever
     * typed the wrong address at signup. It is where `/account`'s email field
     * lives (both the GET that draws it and the POST that saves it, same
     * path). An EXACT match here is what keeps `account/profile/avatar` and
     * `account/profile/identities/{id}/unlink` closed — a prefix match used
     * to open both by accident, along with the password route below, which is
     * now open on its own merits rather than as a side effect of this one.
     *
     * ⚠️ `account/profile/password` AND `account/security` ARE THE 2026-09-06
     * REVIEW'S FIX, NOT THE ORIGINAL BUILD'S — see the class docblock's own
     * paragraph on why. The route stays at `account/profile/password` (the
     * path `ProfileController::password()` still answers) even though the
     * form that submits it now renders on the security tab, so BOTH paths
     * have to be listed: the tab that draws the form, and the route the form
     * posts to.
     *
     * ⚠️ THE SAME TAB'S TWO DEVICE-FORGETTING POSTS ARE THE REST OF THAT FIX.
     * `account/security/devices/forget-others` is exact and lives here;
     * `account/security/devices/{device}/delete` carries a variable segment
     * and is matched by {@see allowedDynamic()} instead. Forgetting a device
     * is how trust in it is revoked ({@see \App\Http\Controllers\SecurityController::forgetDevice()}'s
     * own docblock — there is no separate untrust button), which is the
     * device-token half of what the security mail tells a victim to do; the
     * tab's OTHER controls — TOTP, passkeys, the recovery-code reset — are
     * none of them that, and none of them are open.
     *
     * ⚠️ THE TWO EMAIL-CHANGE ROUTES BESIDE THE ADDRESS TAB ARE THE REST OF
     * IT. `account/profile/email/resend` and `account/profile/email/cancel`
     * are the resend and cancel buttons on the pending-change block the
     * address tab itself draws — refusing them while leaving the tab open
     * would be a form with two of its own buttons disabled.
     *
     * ⚠️ `account/confirm-email/resend` AND `account/confirm-email/address`
     * ARE THE SAME TWO WAYS OUT, FOR THE DIALOG THE BANNER OPENS. They are on
     * this list for exactly the reason `verify-email/resend` and
     * `account/profile` are: resending the link and correcting the address
     * ARE the wall's own escape hatches (plan §1), and this surface is where
     * a reader meets them from now on. They widen nothing — neither writes
     * `users.email`, and both are `auth`-only — and a reader past the
     * deadline normally never reaches an application page to open the dialog
     * from at all. The case they are here for is the reader whose deadline
     * passed while the page was already open: without them, the dialog's two
     * buttons would answer a 409 they cannot render, on the one surface
     * offering the only two things that would fix it.
     *
     * ⚠️ `account/language` IS THE REAL IN-APP LANGUAGE SWITCH, and belongs
     * here for the reason the class docblock now gives at length: it is a
     * different route from the `?lang=` query string `SwitchesLanguage`
     * already intercepts upstream, and nothing intercepts THIS one before it
     * reaches this middleware.
     *
     * ⚠️ `verify-email` AND `verify-email/resend` ARE THE SCREEN AND ITS
     * BUTTON. The link itself, `/verify-email/{token}`, carries a variable
     * segment and is matched by {@see allowedDynamic()} instead, alongside
     * `join/{token}` and the `login/{provider}` family — see that method's
     * own docblock.
     *
     * ⚠️ `logout` IS SIGN-OUT — the wall's third and last way out besides
     * resending and changing the address (plan §1), and now besides fixing a
     * security incident from the tab above too.
     *
     * @var list<string>
     */
    private const ALLOWED = [
        'verify-email',
        'verify-email/resend',
        'logout',
        'account/profile',
        'account/profile/email/resend',
        'account/profile/email/cancel',
        'account/confirm-email/resend',
        'account/confirm-email/address',
        'account/profile/password',
        'account/security',
        'account/security/devices/forget-others',
        'account/language',
        'up',
    ];

    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if ($user === null || $this->allowed($request)) {
            return $next($request);
        }

        if (!app(EmailConfirmations::class)->past($user)) {
            return $next($request);
        }

        return Inertia::location(Hosts::signIn('/verify-email'));
    }

    /**
     * Exact match against {@see self::ALLOWED}, then routes with a variable
     * segment ({@see allowedDynamic()}).
     *
     * ⚠️ EXACT, NOT PREFIX, FOR {@see self::ALLOWED}. `str_starts_with($path,
     * $allowed . '/')` used to mean `account/profile` also opened
     * `account/profile/password`, `.../avatar`, `.../avatar/remove` and
     * `.../identities/{id}/unlink` — none of them the address field this
     * allowlist exists to keep open. A route that genuinely needs the
     * segment after it to vary is named for that shape in
     * {@see allowedDynamic()} instead, not smuggled in as a prefix.
     *
     * @param Request $request
     * @return bool
     */
    private function allowed(Request $request): bool
    {
        $path = trim($request->path(), '/');

        if (in_array($path, self::ALLOWED, true)) {
            return true;
        }

        if ($this->allowedDynamic($path)) {
            return true;
        }

        return false;
    }

    /**
     * The routes on the allowlist that carry a variable segment, matched
     * against exactly the shape their own route declares — never a bare
     * prefix, which is the mistake {@see self::ALLOWED} moved away from.
     *
     * ⚠️ `verify-email/{token}` — the mail link itself. The token is 64
     * random alphanumeric characters ({@see EmailConfirmations::issue()}'s
     * own `Str::random(64)`), never a further path segment.
     *
     * ⚠️ `join/{token}` — GET shows the invitation, POST accepts it, and
     * accepting one that named this address is the SECOND way an address
     * gets proven (plan §3.2, {@see \App\Services\Invitations::accept()}).
     * The pattern matches the route's own `where('token', '[A-Za-z0-9]+')`.
     *
     * ⚠️ `login/{provider}`, `.../link` AND `.../callback` — the THIRD way:
     * `SocialSignIn::firstArrival()` calls `EmailConfirmations::markProven()`
     * the moment a Google or Apple arrival matches an existing account by a
     * verified address, and the explicit `/link` flow ({@see
     * \App\Http\Controllers\Auth\SocialController::link()}, `auth`-gated) is
     * the only way to reach that address-linking machinery on purpose rather
     * than by chance. Scoped to `SocialProviders::all()` — the DECLARED
     * slugs, configured or not, the same set the routes themselves are built
     * from — so this opens exactly `login/google`, `login/apple` and their
     * two suffixes, never the unrelated `login/app`, `login/app/confirm` or
     * `login/app/declined` device-pairing routes that also live under
     * `/login`.
     *
     * ⚠️ `account/security/devices/{device}/delete` — the other half of the
     * 2026-09-06 review's device-revoke fix, matched against exactly the
     * route's own `whereNumber('device')` rather than a bare prefix under
     * `account/security/devices/`, which would also have swallowed
     * `forget-others` (already exact-listed in {@see self::ALLOWED}, so no
     * harm done either way, but a digits-only pattern is what the route
     * itself declares and is what this method matches everywhere else).
     *
     * @param string $path
     * @return bool
     */
    private function allowedDynamic(string $path): bool
    {
        if (preg_match('#^verify-email/[A-Za-z0-9]+$#', $path) === 1) {
            return true;
        }

        if (preg_match('#^join/[A-Za-z0-9]+$#', $path) === 1) {
            return true;
        }

        if (preg_match('#^account/security/devices/\d+/delete$#', $path) === 1) {
            return true;
        }

        $providers = array_map('preg_quote', array_keys(SocialProviders::all()));

        if ($providers !== [] && preg_match('#^login/(' . implode('|', $providers) . ')(/link|/callback)?$#', $path) === 1) {
            return true;
        }

        return false;
    }
}
