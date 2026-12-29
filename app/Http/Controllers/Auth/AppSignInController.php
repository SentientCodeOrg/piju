<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Concerns\RendersGuestScreen;
use App\Http\Controllers\Controller;
use App\Services\Auth\Social\SocialProviders;
use App\Support\AppHandoff;
use App\Support\Demo;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;
use Symfony\Component\HttpFoundation\Response;

/**
 * The door the mobile app knocks on.
 *
 * ⚠️ IT SIGNS NOBODY IN. All it does is write down that this browser is signing
 * in on behalf of an app, and then send it to the sign-in page every other
 * visitor uses — so password, second factor, passkey, Google and Apple all work
 * here for the reason they work there, which is that this is there.
 * {@see AppHandoff} is what turns the finished sign-in back into a code.
 *
 * ⚠️ AND IT ASKS BEFORE IT HANDS ANYTHING OVER. PKCE binds the code to whoever
 * chose the `code_challenge`, and the challenge arrives in a query string, so
 * PKCE proves the redeemer is the CALLER — never that the caller is an app this
 * person wanted. Any application on the device may claim `piju://` and open the
 * system browser at this URL; a browser that already holds a session would then
 * have minted a read+write token with nothing on screen and nothing to click.
 * Every path through here now ends on {@see self::confirm()}, which is the one
 * place the code is minted and the only place it can be, because a person
 * pressed a button in a form carrying a CSRF token.
 *
 * ⚠️ ON THE SIGN-IN HOST, because it is under `/login` and
 * `config('piju.auth_paths')` matches whole segments — the same reason
 * {@see SocialController}'s four routes needed no new entry, and the reason
 * the confirm step needs no entry of its own either.
 *
 * ⚠️ AND `/login/{provider}` WOULD HAVE SWALLOWED IT. That route's placeholder
 * matched any segment, so `/login/app` was a provider called "app" — reached,
 * found unusable, and bounced to the sign-in page with "that sign-in method is
 * not available", which is a true sentence about the wrong thing. The
 * placeholder is now constrained to the slugs `config/social.php` actually
 * declares, which fixes it by construction rather than by registering this
 * route above that one and writing a comment asking the next person not to
 * move it.
 *
 * ⚠️ AND `confirm()`/`declined()` NOW ANSWER THROUGH `guestScreen()`, NOT
 * `view()`. Plan §3.4/§4: the same trait `SessionController` and
 * `TwoFactorChallengeController` use, so these two pages get the guest root
 * view, the `chrome`/`settings` gate and the language switch every other
 * screen on this host has. `start()` and `decide()`'s OWN LOGIC is untouched —
 * 35 tests in `AppSignInTest` cover its hardening — except that the two
 * redirects which end in an `away()` (one in each method, see their own
 * docblocks) now go through `Inertia::location()`, for the reason
 * `SessionController`'s own docblock gives: a redirect out of an Inertia visit
 * is safe only when the ANSWER carries `x-inertia`, and neither `/login/
 * {provider}` nor `piju://auth` does. See
 * dev-docs/2026-09-06-pijuapp-phase7-sign-in-host-and-public-pages.md §3.6.
 *
 * @package App\Http\Controllers\Auth
 */
class AppSignInController extends Controller
{
    use RendersGuestScreen;

    /**
     * GET /login/app — start a sign-in for the app.
     *
     * ⚠️ SOMEBODY ALREADY SIGNED IN STILL HAS TO SAY YES. Not typing a password
     * they have already typed is worth keeping; handing an app a token without
     * being asked is not the same saving, and it is what an attacker-supplied
     * `code_challenge` on a GET turns this route into. The signed-in browser
     * goes to the confirm page rather than to the app.
     *
     * @param Request $request
     * @return RedirectResponse|Response
     */
    public function start(Request $request): RedirectResponse|Response
    {
        // ⚠️ `is_string` BEFORE THE CAST. `?code_challenge[]=x` hands an ARRAY
        // to a `(string)` cast, which is an ErrorException — a 500 on the
        // unauthenticated sign-in host, where the intended answer is the same
        // ordinary refusal every other unreadable challenge gets.
        $raw = $request->query('code_challenge', '');
        $challenge = is_string($raw) ? $raw : '';

        // ⚠️ REFUSED RATHER THAN IGNORED. A flow that carried no usable
        // challenge would mint a code nothing could bind, which is precisely
        // the token-in-a-custom-scheme this exists to avoid — so it must not be
        // possible to reach the handoff by leaving the parameter off.
        if (preg_match(AppHandoff::CHALLENGE_PATTERN, $challenge) !== 1) {
            return redirect()->route('login')->withErrors(['email' => __('auth.app_handoff_unreadable')]);
        }

        AppHandoff::remember($request, $challenge, $request->routeIs('login.app.dev'));

        if (Auth::check()) {
            return redirect()->route('login.app.confirm');
        }

        // ⚠️ A NAMED PROVIDER GOES STRAIGHT THERE, AND IS A ROUTE NAME RATHER
        // THAN A URL. "Continue with Google" that landed on the password form
        // would be a button that does not do what it says; resolving the slug
        // through `SocialProviders::usable()` and then through `route()` is
        // what keeps this a choice among things this deployment declares and
        // not an address the request supplied. An unknown or unconfigured slug
        // falls through to the ordinary form rather than erroring, because from
        // outside those two must look alike.
        $wantedRaw = $request->query('provider', '');
        $wanted = is_string($wantedRaw) ? $wantedRaw : '';

        // ⚠️ `Inertia::location()`, NOT `redirect()->route()`. This is the app's
        // FIRST hit — a system browser opened cold, never an Inertia visit — so
        // the two answer identically today. But the route it names is a GET
        // that itself ends in `redirect()->away()` to the provider
        // ({@see \App\Http\Controllers\Auth\SocialController::begin()}), and a
        // 302 an Inertia client followed with XHR would meet that `away()` with
        // no `x-inertia` header on it and draw an error modal rather than
        // navigate. Answering with a 409 here — inert unless this GET is ever
        // reached from inside a mounted Inertia app — is what plan §3.6's table
        // pins for this door.
        if ($wanted !== '' && SocialProviders::usable($wanted) !== null) {
            return Inertia::location(route('social.redirect', ['provider' => $wanted]));
        }

        // ⚠️ ONE HINT, COMPARED WITH A LITERAL, AND NEVER PASSED ON. The app
        // sends `?hint=passkey` so the page it lands on leads with the passkey
        // rather than the password field — the phone's own button says "Use a
        // passkey" and would otherwise open a form that mentions five ways in.
        // It is a hint and not an instruction: what the browser gets is the
        // ordinary sign-in page with one control brought forward, so a browser
        // with no WebAuthn, or a person who would rather type a password, has
        // lost nothing. Anything other than the one word is the ordinary form,
        // which is also what an unknown provider gets three lines above.
        $hint = $request->query('hint', '');

        if (is_string($hint) && $hint === 'passkey') {
            return redirect()->route('login')->with(AppHandoff::PASSKEY_HINT, true);
        }

        return redirect()->route('login');
    }

    /**
     * GET /login/app/confirm — "an app is asking to connect to your account".
     *
     * ⚠️ IT NAMES THE ACCOUNT AND NOT THE APP, because the app is exactly what
     * this request cannot prove anything about. The one honest thing on the
     * page is which account is about to be handed over, which is what a person
     * signed into two of them needs in order to say no.
     *
     * @param Request $request
     * @return Response|RedirectResponse
     */
    public function confirm(Request $request): Response|RedirectResponse
    {
        if ($refused = Demo::signOutOfConsent($request)) {
            return $refused;
        }

        if (AppHandoff::held($request) === null) {
            return redirect()->route('login')->withErrors(['email' => __('auth.app_handoff_unreadable')]);
        }

        $name = (string) (Auth::user()?->name ?? '');
        $email = (string) (Auth::user()?->email ?? '');

        // ⚠️ NO FRAME MAY HOLD THIS PAGE (clickjacking an Allow button), HTML or X-Inertia alike.
        return $this->guestScreen($request, 'Auth/AppConfirm', [
            'title' => __('auth.app_confirm_title'),
            'lead' => __('auth.app_confirm_lead'),
            'brand' => $this->brand(),
            'action' => route('login.app.decide'),
            'accountLine' => __('auth.app_confirm_account', ['name' => $name !== '' ? $name : $email]),
            'grants' => __('auth.app_confirm_grants'),
            'labels' => [
                'allow' => __('auth.app_confirm_allow'),
                'deny' => __('auth.app_confirm_deny'),
                'language' => __('auth.language'),
            ],
            'note' => __('auth.app_confirm_foot'),
            'foot' => $this->foot(),
        ])->toResponse($request)->withHeaders([
            'X-Frame-Options' => 'DENY',
            'Content-Security-Policy' => "frame-ancestors 'none'",
        ]);
    }

    /**
     * POST /login/app/confirm — yes, or no.
     *
     * ⚠️ THE ONLY PLACE A CODE IS MINTED. It is a POST behind `auth` carrying a
     * CSRF token, so it cannot be reached by a link, an image, an iframe or a
     * browser somebody else opened — which is the whole difference between this
     * and what it replaced.
     *
     * ⚠️ `Inertia::location($to)`, NOT `redirect()->away($to)`. The confirm
     * page this posts from is an Inertia screen, so the POST is an Inertia
     * visit; `$to` is `piju://auth?code=…` — a custom scheme, not another web
     * host, but the mechanism is the same one `SessionController::onwards()`
     * uses to leave THIS host at all. Under `X-Inertia` this answers a 409
     * carrying `X-Inertia-Location`, which the client turns into
     * `window.location.href = …` — a real navigation, which is what opens the
     * app. A plain form post (no `X-Inertia` header) still gets an ordinary
     * `Redirect::away()`, byte for byte what this returned before, so
     * `AppSignInTest`'s `allow()` helper — a plain `$this->post(...)` reading
     * `Location` — is unaffected.
     *
     * @param Request $request
     * @return RedirectResponse|Response
     */
    public function decide(Request $request): RedirectResponse|Response
    {
        if ($refused = Demo::signOutOfConsent($request)) {
            return $refused;
        }

        if ($request->input('decision') !== 'allow') {
            AppHandoff::forget($request);

            return redirect()->route('login.app.declined');
        }

        $to = AppHandoff::destination($request);

        if ($to === null) {
            return redirect()->route('login')->withErrors(['email' => __('auth.app_handoff_unreadable')]);
        }

        return Inertia::location($to);
    }

    /**
     * GET /login/app/declined — the page a refusal lands on.
     *
     * ⚠️ A PAGE RATHER THAN A REDIRECT TO THE APPLICATION. The browser this
     * runs in was opened BY the app, in a sheet with no address bar and no
     * history; sending it to Home would leave somebody staring at a task list
     * inside a window they cannot navigate. Saying "nothing was shared, you can
     * close this" is the whole content.
     *
     * @param Request $request
     * @return InertiaResponse
     */
    public function declined(Request $request): InertiaResponse
    {
        return $this->guestScreen($request, 'Auth/AppDeclined', [
            'title' => __('auth.app_declined_title'),
            'lead' => __('auth.app_declined_lead'),
            'brand' => $this->brand(),
            'body' => __('auth.app_declined_body'),
            'labels' => [
                'language' => __('auth.language'),
            ],
            'foot' => $this->foot(),
        ]);
    }
}
