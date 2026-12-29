<?php

/**
 * The second factor, asked for.
 *
 * ⚠️ EVERY ROUTE HERE IS REACHED BY A GUEST. The password has been accepted and
 * nothing else has: there is no session, no `Auth::user()`, no tenant context.
 * Who is being asked comes from the pending challenge in the session and from
 * nowhere else — never from a parameter, a hidden field or the query string,
 * because a page that takes the user id from the request is a page where
 * anybody can answer anybody's challenge.
 *
 * ⚠️ AND IT IS THROTTLED PER PERSON AND PER ADDRESS. Six digits is a million
 * guesses and a live code lasts ten minutes; without a limit an unattended
 * script gets through in an afternoon. The key is the pending user and the IP
 * together, for the reason LoginRequest gives: on the user alone anybody could
 * lock a colleague out, and on the IP alone one office behind one NAT locks
 * itself out.
 *
 * ⚠️ AND ABOVE THAT, A CEILING ON THE PERSON ALONE. Per IP only, every new
 * address — or every forged X-Forwarded-For — was a fresh five, for ever.
 * The account-wide bucket is four times as deep and lasts an hour, so a
 * colleague cannot trip it by accident and a botnet gets twenty guesses an
 * hour instead of five per address per minute. Reaching it at all needs the
 * password. The API door ({@see \App\Http\Controllers\Api\TokenController})
 * writes the same keys.
 *
 * ⚠️ THE FOUR REDIRECTS BACK TO `/login` ARE STILL PLAIN 302s, AND THE ONE OUT
 * IS NOT. `/login` is on this host and answers with an Inertia response since
 * batch 1 crossed both screens together (plan §5); the application host answers
 * HTML the Inertia client cannot swap in, so leaving for it is
 * `Inertia::location()` — a 409 with `X-Inertia-Location` under XHR, and an
 * ordinary `Redirect::away()` for a browser that posted a form.
 * See dev-docs/2026-09-06-pijuapp-phase7-sign-in-host-and-public-pages.md §3.6.
 *
 * ⚠️ AND NOTHING THAT FLASHES BECAME A 409. `Inertia::location()` returns a
 * `Response::make('', 409, …)`, not a `RedirectResponse`, so `->with()` and
 * `->withErrors()` are gone — an `Error`, not a silent loss. `email()`'s
 * `->with('status', …)` targets `/two-factor-challenge` on this host and stays
 * a 302 for that reason.
 *
 * @package App\Http\Controllers\Auth
 */

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Concerns\RendersGuestScreen;
use App\Support\BrowserTimezone;
use App\Services\Mcp\McpOAuth;
use App\Support\AppHandoff;
use App\Support\Hosts;
use App\Support\JoinIntent;
use App\Support\PublishEditIntent;
use App\Http\Controllers\Controller;
use App\Services\Auth\KnownDevices;
use App\Services\Auth\TwoFactorChallenge;
use App\Services\Auth\TwoFactorService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;
use Symfony\Component\HttpFoundation\Response;

class TwoFactorChallengeController extends Controller
{
    use RendersGuestScreen;

    /** Wrong answers before the challenge is made to wait. */
    private const TRIES = 5;

    /** Codes that may be mailed before the button stops working. */
    private const MAILINGS = 5;

    /** Wrong answers per account, from every address together, per ACCOUNT_DECAY. */
    public const ACCOUNT_TRIES = 20;

    /** Codes mailed per account, from every address together, per ACCOUNT_DECAY. */
    public const ACCOUNT_MAILINGS = 10;

    /** One hour: the account-wide buckets outlast the per-IP ones. */
    public const ACCOUNT_DECAY = 3600;

    /**
     * @param TwoFactorChallenge $challenge
     * @param TwoFactorService $twoFactor
     * @param KnownDevices $devices
     */
    public function __construct(
        private readonly TwoFactorChallenge $challenge,
        private readonly TwoFactorService $twoFactor,
        private readonly KnownDevices $devices,
    ) {
    }

    /**
     * GET /two-factor-challenge
     *
     * ⚠️ NOTHING ON THIS SCREEN NAMES THE PERSON, AND THE PROPS BLOB IS NOW
     * PART OF THAT PROMISE. Whoever is here typed a correct password, which is
     * exactly the one thing that does not yet prove they are the account
     * holder — so their name, their address and their workspace all stay out of
     * it. What crosses is `maskedEmail()`'s output, already folded into the
     * sentence the button draws, and no user id in any shape.
     * `TwoFactorChallengeTest::test_the_challenge_page_names_nobody` scans the
     * raw response, which now covers the props too.
     *
     * @param Request $request
     * @return InertiaResponse|RedirectResponse
     */
    public function show(Request $request): InertiaResponse|RedirectResponse
    {
        $user = $this->challenge->pendingUser();

        if ($user === null) {
            return redirect()->to('/login');
        }

        $methods = $this->twoFactor->methodsFor((int) $user->id);

        // ⚠️ NOT THE ADDRESS ITSELF. This page is reachable by anybody who
        // has just typed a correct password, which is exactly the person we
        // are not yet sure is the account holder — printing the mailbox the
        // code went to would tell them where to go looking.
        $emailHint = $this->maskedEmail((string) $user->email);

        return $this->guestScreen($request, 'Auth/TwoFactorChallenge', [
            'title' => __('security.challenge_title'),
            'lead' => __('security.challenge_lead'),
            'brand' => $this->brand(),
            'action' => url('/two-factor-challenge'),
            'emailAction' => url('/two-factor-challenge/email'),
            'cancelAction' => url('/two-factor-challenge/cancel'),

            'labels' => [
                'code' => __('security.code_label'),
                'codePlaceholder' => __('security.code_placeholder'),
                'trustDevice' => __('security.trust_device'),
                'submit' => __('security.challenge_action'),
                'cancel' => __('security.challenge_cancel'),
                'useRecovery' => __('security.use_recovery'),
                'recovery' => __('security.recovery_label'),
                'recoveryPlaceholder' => __('security.recovery_placeholder'),
                'language' => __('auth.language'),
            ],

            // ⚠️ `null` WHEN EMAIL IS NOT ONE OF THIS ACCOUNT'S METHODS, which
            // is the Blade's `@if (in_array('email', $methods, true))` and not
            // a decision the browser may take: the route behind this button is
            // a way to make this application send mail, and the controller
            // refuses it separately for the same reason.
            'sendCode' => in_array('email', $methods, true)
                ? ($emailHint === ''
                    ? __('security.send_code')
                    : __('security.send_code_to', ['email' => $emailHint]))
                : null,

            'recoveryOffered' => in_array('recovery', $methods, true),

            'foot' => $this->foot(),
        ]);
    }

    /**
     * POST /two-factor-challenge
     *
     * @param Request $request
     * @return Response
     * @throws ValidationException
     */
    public function store(Request $request): Response
    {
        $user = $this->challenge->pendingUser();

        if ($user === null) {
            return redirect()->to('/login');
        }

        $this->ensureIsNotRateLimited($request, (int) $user->id);

        $code = (string) $request->input('code', '');
        $useRecovery = $request->boolean('recovery');

        $ok = $useRecovery
            ? $this->twoFactor->verifyRecoveryCode((int) $user->id, $code)
            : (
                $this->twoFactor->verifyTotp((int) $user->id, $code)
                || $this->twoFactor->verifyEmailCode((int) $user->id, $code)
            );

        if (!$ok) {
            RateLimiter::hit($this->throttleKey($request, (int) $user->id));
            // Never cleared on success: the owner signing in mid-attack must
            // not hand the attacker a fresh twenty.
            RateLimiter::hit('two-factor|' . $user->id, self::ACCOUNT_DECAY);

            throw ValidationException::withMessages(['code' => __('security.code_invalid')]);
        }

        RateLimiter::clear($this->throttleKey($request, (int) $user->id));

        // ⚠️ EVERY OTHER LIVE CODE DIES HERE. One was just spent; any others
        // mailed during the same attempt would otherwise stay good for the rest
        // of their ten minutes, in a mailbox, after the sign-in they belonged
        // to has already happened.
        $this->twoFactor->forgetEmailCodes((int) $user->id);

        $this->challenge->complete($user);

        // ⚠️ AFTER `complete()`, WHICH IS AFTER THE FACTOR WAS ANSWERED. This
        // is the only place trust is granted, and it is granted to somebody who
        // has just proved both things — a device trusted anywhere earlier would
        // be trusted on a correct password alone, which is the challenge this
        // box exists to skip.
        //
        // ⚠️ AND IT RIDES ON THE SAME COOKIE `complete()`'s Login event just
        // minted, rather than a second one. `KnownDevices` reads the QUEUED
        // cookie first for exactly this: within this request there is nothing
        // in `$request->cookies` yet.
        if ($request->boolean('trust_device')) {
            $this->devices->trust((int) $user->id, $request);
        }

        // ⚠️ HERE TOO, BECAUSE THIS IS A SIGN-IN. SessionController returns
        // before its own call when a second factor is required, so a reader who
        // has one would otherwise be the one person the zone is never learnt
        // from — and they are the readers most likely to be somebody's admin.
        BrowserTimezone::remember((int) $user->id, $request->input('timezone'));

        return $this->onwards($request);
    }

    /**
     * POST /two-factor-challenge/email
     *
     * @param Request $request
     * @return RedirectResponse
     * @throws ValidationException
     */
    public function email(Request $request): RedirectResponse
    {
        $user = $this->challenge->pendingUser();

        if ($user === null) {
            return redirect()->to('/login');
        }

        // ⚠️ ONLY IF THEY TURNED IT ON. Otherwise this route is a way to make
        // this application send mail to any address that has an account, at
        // whatever rate the limiter allows.
        if (!in_array('email', $this->twoFactor->methodsFor((int) $user->id), true)) {
            return redirect()->to('/two-factor-challenge');
        }

        $key = 'two-factor-mail|' . $user->id . '|' . $request->ip();
        $account = 'two-factor-mail|' . $user->id;

        foreach ([$key => self::MAILINGS, $account => self::ACCOUNT_MAILINGS] as $bucket => $max) {
            if (RateLimiter::tooManyAttempts($bucket, $max)) {
                throw ValidationException::withMessages([
                    'code' => __('security.code_too_many', [
                        'seconds' => RateLimiter::availableIn($bucket),
                    ]),
                ]);
            }
        }

        RateLimiter::hit($key, 600);
        RateLimiter::hit($account, self::ACCOUNT_DECAY);

        $this->twoFactor->sendEmailCode($user);

        return redirect()->to('/two-factor-challenge')
            ->with('status', __('security.code_sent'));
    }

    /**
     * POST /two-factor-challenge/cancel
     *
     * ⚠️ A WAY OUT THAT IS NOT THE BACK BUTTON. Without it a challenge sits in
     * the session for ten minutes and the sign-in form redirects here, so
     * somebody who started signing in as the wrong person on a shared machine
     * has no way to start again.
     *
     * @return RedirectResponse
     */
    public function cancel(): RedirectResponse
    {
        $this->challenge->forget();

        return redirect()->to('/login');
    }

    /**
     * Where a finished challenge goes — `SessionController::onwards()`'s twin,
     * in the four doors' shared order.
     *
     * ⚠️ THE JOIN HOP IS BUILT HERE RATHER THAN FOLLOWED. `JoinIntent::
     * afterSignIn()` answers `/join/{token}`, which is not on
     * `config('piju.auth_paths')` and would therefore be bounced to the
     * application host by `RouteByHost` — a second redirect, under XHR, which
     * is the failure this phase removes. The token still comes from the session
     * and the host still comes from configuration.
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
     * @param Request $request
     * @param int $userId
     * @return void
     * @throws ValidationException
     */
    private function ensureIsNotRateLimited(Request $request, int $userId): void
    {
        $key = match (true) {
            RateLimiter::tooManyAttempts($this->throttleKey($request, $userId), self::TRIES) => $this->throttleKey($request, $userId),
            RateLimiter::tooManyAttempts('two-factor|' . $userId, self::ACCOUNT_TRIES) => 'two-factor|' . $userId,
            default => null,
        };

        if ($key === null) {
            return;
        }

        $seconds = RateLimiter::availableIn($key);

        throw ValidationException::withMessages([
            'code' => __('auth.throttle', [
                'seconds' => $seconds,
                'minutes' => (int) ceil($seconds / 60),
            ]),
        ]);
    }

    /**
     * @param Request $request
     * @param int $userId
     * @return string
     */
    private function throttleKey(Request $request, int $userId): string
    {
        return 'two-factor|' . $userId . '|' . $request->ip();
    }

    /**
     * `al******@gmail.com` — enough to recognise, not enough to learn.
     *
     * @param string $email
     * @return string
     */
    private function maskedEmail(string $email): string
    {
        $at = strpos($email, '@');

        if ($at === false || $at < 1) {
            return '';
        }

        $name = substr($email, 0, $at);
        $domain = substr($email, $at);

        $keep = min(2, strlen($name));

        return substr($name, 0, $keep) . str_repeat('*', max(1, strlen($name) - $keep)) . $domain;
    }

    /**
     * Where the application lives.
     *
     * ⚠️ `App\Support\Hosts`, NOT A FOURTH COPY OF THE RULE. This method used
     * to spell out `config('piju.hosts.app')` and the `https://` prefix by
     * hand — the exact three-line duplicate `Hosts` was extracted to end, and
     * `Hosts::application()` returns the identical string for both branches.
     * The class is imported here anyway, for the join hop above.
     *
     * @return string
     */
    private function applicationUrl(): string
    {
        return Hosts::application();
    }
}
