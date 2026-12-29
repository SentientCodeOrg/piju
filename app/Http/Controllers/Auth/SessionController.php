<?php

/**
 * Session Controller
 *
 * Signing in and signing out. Lives on the sign-in host; see config/piju.php.
 *
 * ⚠️ WHERE IT SENDS PEOPLE IS CONFIGURATION, NEVER A PARAMETER. There is no
 * `?next=`, no `intended` read off the query string and no `Referer` here. A
 * sign-in page that redirects where the request asks is an open redirect, and an
 * open redirect on the host that takes the password is the one that gets used —
 * a link to the real sign-in page, with the real certificate, that lands
 * somewhere else the moment the password is right.
 *
 * ⚠️ AND EVERY REDIRECT THAT LEAVES THIS HOST IS NOW `Inertia::location()`,
 * NOT `redirect()->away()`. The form is an Inertia visit: the client follows a
 * 302 with XHR and looks for one header, and a response without `x-inertia` on
 * it ends at `dialog_default.show()` — an error modal over the sign-in card,
 * on the product's most important POST. It leaves the origin only on a 409
 * carrying `X-Inertia-Location`, which is exactly what `Inertia::location()`
 * mints for an Inertia request and a plain `Redirect::away()` for everything
 * else. Same-host 302s (`/two-factor-challenge`, `login.app.confirm`) stay 302s
 * because their targets answer with Inertia responses of their own.
 * See dev-docs/2026-09-06-pijuapp-phase7-sign-in-host-and-public-pages.md §3.6.
 *
 * ⚠️ AND IT IS INVISIBLE UNLESS A TEST TURNS THE SPLIT ON. With `APP_HOST`
 * unset `Hosts::application()` answers a same-origin URL, XHR follows it
 * happily, and every assertion passes while production breaks.
 * `Tests\Feature\InertiaRedirectsTest` sets both hosts the way
 * `HostSplitTest::split()` does.
 *
 * @package App\Http\Controllers\Auth
 */

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Concerns\RendersGuestScreen;
use App\Services\Auth\Social\SocialProvider;
use App\Services\Auth\Social\SocialProviders;
use App\Support\BrowserTimezone;
use App\Support\Hosts;
use App\Services\Mcp\McpOAuth;
use App\Support\AppHandoff;
use App\Support\JoinIntent;
use App\Support\PublishEditIntent;
use App\Http\Controllers\Controller;
use App\Http\Requests\LoginRequest;
use App\Services\Auth\KnownDevices;
use App\Services\Auth\TwoFactorChallenge;
use App\Services\Auth\TwoFactorService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;
use Symfony\Component\HttpFoundation\Response;

class SessionController extends Controller
{
    use RendersGuestScreen;

    /**
     * The form.
     *
     * ⚠️ EVERY SENTENCE ON THIS SCREEN IS BUILT HERE, WITH `__()`. The React
     * screen adds no `js`-group key and Tier A refuses `PijuT` outright: the
     * page's words cannot change before the server speaks again, so they are
     * props. See the plan's §4.
     *
     * @param Request $request
     * @return InertiaResponse|Response
     */
    public function create(Request $request): InertiaResponse|Response
    {
        if (Auth::check()) {
            return Inertia::location($this->applicationUrl());
        }

        return $this->guestScreen($request, 'Auth/Login', [
            'title' => __('auth.sign_in'),
            'lead' => __('auth.sign_in_lead'),
            'brand' => $this->brand(),
            'action' => route('login.store'),

            // `old('email')` — echoed back to its own author and to nobody
            // else, exactly as the Blade field's `value` was.
            'email' => (string) old('email', ''),

            'labels' => [
                // ⚠️ THE PROP IS STILL `email` AND THE WORD ABOVE THE BOX IS
                // NOT. The box takes either — see `LoginRequest`'s docblock for
                // why the wire name stayed — and a field labelled "Email" that
                // silently accepts a username is a feature nobody finds.
                'email' => __('auth.email_or_username'),
                'password' => __('auth.password_label'),
                'reveal' => __('auth.password_show'),
                'hide' => __('auth.password_hide'),
                'remember' => __('auth.remember'),
                'submit' => __('auth.sign_in'),
                'language' => __('auth.language'),
            ],

            // ⚠️ `autostart` IS A BOOLEAN OFF THE SESSION, NEVER THE HINT
            // ITSELF. `AppSignInController::start()` matches `?hint=` against a
            // literal and flashes a boolean; the query's own value has never
            // reached this markup and must not start now — `?hint=` rides a URL
            // any application on the device may open, on the one host that
            // takes a password.
            'passkey' => [
                'label' => __('security.sign_in_with_passkey'),
                'failed' => __('security.passkeys_failed'),
                'cancelled' => __('security.passkeys_cancelled'),
                'autostart' => (bool) $request->session()->get(AppHandoff::PASSKEY_HINT),
                'optionsUrl' => route('passkey.options'),
                'loginUrl' => route('passkey.login'),
            ],

            'social' => [
                'orLabel' => __('auth.social_or'),
                'ways' => array_map(static fn (SocialProvider $way): array => [
                    'slug' => $way->slug(),
                    'label' => __('auth.social_continue', ['name' => $way->label()]),
                    'href' => route('social.redirect', ['provider' => $way->slug()]),
                ], SocialProviders::configured()),
            ],

            // ⚠️ A LIST OF ADDRESSES, NOT A COMPONENT — `@piju/ui`'s
            // `Pressable` has no `href`, so these are drawn by a Tier B leaf
            // in the container and handed to the Tier A card as a node. Both
            // targets are Inertia responses through this same host by the
            // time this file exists, so `Login.tsx` draws them as `<Link>`s
            // rather than full loads (plan §3.6: "`<Link>` is for guest
            // screen to guest screen").
            'links' => [
                ['key' => 'forgot', 'label' => __('passwords.forgot_link'), 'href' => url('/forgot-password')],
                ['key' => 'register', 'label' => __('auth.register_link'), 'href' => url('/register')],
            ],

            'foot' => $this->foot(),
        ]);
    }

    /**
     * Sign in — or stop at the second factor.
     *
     * ⚠️ THE PASSWORD BEING RIGHT IS NOT A SESSION ANY MORE. `authenticate()`
     * validates and returns the person WITHOUT logging them in, so a reader
     * with a second factor is a guest until they answer it: no `auth` route
     * opens, `Auth::check()` is false, and there is nothing to navigate around
     * the challenge page with. That is the whole difference between a second
     * factor and a second page.
     *
     * ⚠️ A TRUSTED DEVICE SKIPS THE CHALLENGE AND NOTHING ELSE. The password is
     * still required, and the cookie is only consulted against the account that
     * password just opened — held on its own it opens nothing. That is what
     * makes a long-lived device cookie acceptable here; see
     * {@see \App\Services\Auth\KnownDevices}.
     *
     * ⚠️ THE CHALLENGE HOP STAYS A PLAIN 302 AND THE OTHER TWO DO NOT, AND THE
     * DIFFERENCE IS THE HOST. `/two-factor-challenge` is on this host and
     * answers with an Inertia response of its own — which is only true because
     * sign-in and the challenge cross in ONE batch (plan §5); the two exits
     * below leave for the application host, where the answer is HTML the
     * Inertia client cannot swap in.
     *
     * @param LoginRequest $request
     * @param TwoFactorService $twoFactor
     * @param TwoFactorChallenge $challenge
     * @param KnownDevices $devices
     * @return Response
     */
    public function store(
        LoginRequest $request,
        TwoFactorService $twoFactor,
        TwoFactorChallenge $challenge,
        KnownDevices $devices,
    ): Response {
        $user = $request->authenticate();

        if ($twoFactor->isRequiredFor((int) $user->id)
            && !$devices->trusts((int) $user->id, $request)) {
            $challenge->begin($user, $request->boolean('remember'));

            return redirect()->to('/two-factor-challenge');
        }

        Auth::login($user, $request->boolean('remember'));

        // ⚠️ AFTER THE LOGIN, NEVER BEFORE IT. The value is only written for
        // somebody who has just proved they are this person; run before the
        // two-factor branch above, a correct password with no second factor
        // would be enough to set a stranger's zone. It fills a null and never
        // overwrites, so this is "learn it once" — see App\Support\BrowserTimezone.
        BrowserTimezone::remember((int) $user->id, $request->input('timezone'));

        // ⚠️ BELT AND BRACES, AND NOT LOAD-BEARING TODAY. Auth::login() has
        // already migrated the session by the time this runs -- Laravel's
        // SessionGuard does it in updateSession() -- so removing this line
        // changes nothing observable, which was measured rather than assumed.
        // It stays because the guarantee it names (an authenticated session
        // never keeps an anonymous visitor's id) is the product's to hold when
        // the guard is swapped for an SSO one, and because the cost is a line.
        $request->session()->regenerate();

        return $this->onwards($request);
    }

    /**
     * Sign out.
     *
     * @param Request $request
     * @return Response
     */
    public function destroy(Request $request): Response
    {
        Auth::guard('web')->logout();

        // ⚠️ BOTH, AND IN THIS ORDER. invalidate() drops the session data and
        // its id; regenerateToken() mints a fresh CSRF token. Leaving the old
        // token alive would let a form rendered before signing out be replayed
        // against whoever signs in next at this browser.
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return Inertia::location($this->signInUrl());
    }

    /**
     * Where a finished sign-in goes, in the four doors' shared order.
     *
     * ⚠️ THE JOIN HOP IS ONE HOP, NOT TWO. `JoinIntent::afterSignIn()` answers
     * `redirect()->to('/join/'.$token)` — a path that is NOT on
     * `config('piju.auth_paths')`, so `RouteByHost` answers it on this host
     * with an `away()` to the application host. Under XHR that second redirect
     * is the failure this whole change exists to remove, so the destination is
     * built here instead: the token from the session (never from the request)
     * and the host from configuration. `App\Support\JoinIntent` and
     * `routes/app.php`'s `app.join` are both untouched.
     *
     * ⚠️ AND THE APP HANDOFF IS NOT ONE OF THESE. `AppHandoff::afterSignIn()`
     * lands on `login.app.confirm`, which is under `/login` and therefore on
     * THIS host — a plain 302 the Inertia client follows to another Inertia
     * response once batch 3 has landed.
     *
     * @param Request $request
     * @return Response
     */
    private function onwards(Request $request): Response
    {
        $handoff = AppHandoff::afterSignIn($request);

        if ($handoff !== null) {
            return $handoff;
        }

        $join = JoinIntent::pendingUrl($request);

        if ($join !== null) {
            return Inertia::location(Hosts::application($join));
        }

        $edit = PublishEditIntent::pendingUrl($request);

        if ($edit !== null) {
            return Inertia::location(Hosts::application($edit));
        }

        return McpOAuth::afterSignIn($request) ?? Inertia::location($this->applicationUrl());
    }

    /**
     * Where the application lives.
     *
     * ⚠️ THE RULE ITSELF LIVES IN {@see \App\Support\Hosts}, because it was
     * written out here, in RegisterController and in SocialController — three
     * copies of "the split is off unless both hosts are set", which is one
     * decision and has to be answered the same way in all three.
     *
     * @return string
     */
    private function applicationUrl(): string
    {
        return Hosts::application();
    }

    /**
     * @return string
     */
    private function signInUrl(): string
    {
        return Hosts::signIn('/login');
    }
}
