<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\Auth\Social\AppleProvider;
use App\Services\Auth\Social\SocialProvider;
use App\Services\Auth\Social\SocialProviders;
use App\Services\Auth\Social\SocialRefused;
use App\Services\Auth\Social\SocialSignIn;
use App\Services\Identities\IdentityRefused;
use App\Services\Auth\TwoFactorChallenge;
use App\Services\Auth\TwoFactorService;
use App\Support\Hosts;
use App\Services\Mcp\McpOAuth;
use App\Support\AppHandoff;
use App\Support\JoinIntent;
use App\Support\PublishEditIntent;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * Signing in with Google or Apple, and attaching one to an account that exists.
 *
 * ⚠️ ALL OF IT ON THE SIGN-IN HOST, under `/login/...` — which is already on
 * `config('piju.auth_paths')`, matched as whole segments, so these four routes
 * needed no new entry and cannot be reached on the application host. That is
 * the same rule the password form and the passkey endpoints follow, and it
 * matters more here than there: the redirect URI is registered with Google and
 * Apple as a literal string, so it has to be ONE host for ever.
 *
 * ⚠️ WHERE IT SENDS PEOPLE IS CONFIGURATION, NEVER A PARAMETER. No `?next=`,
 * no `intended`, no Referer — the same rule `SessionController` states, and the
 * OAuth `state` is emphatically not an exception: it is a nonce this
 * application minted and compares, never a destination it obeys.
 *
 * ⚠️ ONE PARAMETER DOES CROSS THE HOP: `remember`, on a plain unauthenticated
 * GET. `guest` middleware, no CSRF token — anybody who composes
 * `/login/{provider}?remember=1` sets this bit, unlike the password form and
 * the passkey door, which read the same checkbox out of a CSRF-protected POST
 * body. That does not contradict the rule above, because a lifetime bit is
 * not a destination: it cannot send the browser anywhere `finishSignIn()`
 * would not already send it, and it cannot sign anyone in — Google's or
 * Apple's own consent screen still sits between this link and an
 * authenticated session. All it can do is make that person's OWN,
 * deliberately consented sign-in sticky: a `CookieJar::forever()` recaller,
 * four hundred days, in place of the plain session's thirty
 * (`SESSION_LIFETIME=43200`). A crafted link making a shared machine's next
 * Google sign-in outlive the person who meant it to be brief is real harm —
 * on the narrow end of what this file otherwise refuses to let a parameter
 * do. It stops being acceptable the moment `remember`, or anything riding
 * beside it, is read for more than that one bit — a destination, a role,
 * which account a claim attaches to — at which point this door needs the
 * CSRF protection the other two already have.
 *
 * ⚠️ AND THE FLOW IS SINGLE USE. The session entry is PULLED at the callback
 * whatever happens next, so a state that failed cannot be guessed at twice and
 * a callback that worked cannot be replayed.
 *
 * @package App\Http\Controllers\Auth
 */
class SocialController extends Controller
{
    /** Where the flow between the two requests lives. */
    private const FLOW = 'social.flow';

    /** Prefix for the one-request stash Apple's form POST needs. */
    private const STASH = 'social-handoff:';

    /**
     * The longest a field on this path may be. Both providers' codes are a few
     * hundred characters; this is room to spare rather than a guess at theirs.
     */
    private const MAX_FIELD = 2048;

    /** Apple's `user` blob is a JSON object with a name in it, not a token. */
    private const MAX_USER_BLOB = 4096;

    /**
     * @param SocialSignIn $signIn
     */
    public function __construct(private SocialSignIn $signIn)
    {
    }

    /**
     * GET /login/{provider} — start signing in.
     *
     * ⚠️ NOT CALLED `redirect()`, WHICH IS WHAT IT WANTED TO BE CALLED. The
     * base Controller carries a `redirect(string $url, int $status)` of its
     * own, ported from Sentient OS, and an override with another signature is
     * a FATAL at class load — so every route in this file 500s and the message
     * names the parent rather than this file.
     *
     * @param Request $request
     * @param string $provider
     * @return RedirectResponse
     */
    public function start(Request $request, string $provider): RedirectResponse
    {
        $social = SocialProviders::usable($provider);

        if ($social === null) {
            return redirect()->route('login')->withErrors(['social' => __('auth.social_unavailable')]);
        }

        return $this->begin($request, $social, 'sign-in');
    }

    /**
     * POST /login/{provider}/link — attach this provider to the account that
     * is already signed in.
     *
     * ⚠️ A POST, NOT A LINK, and the reason is the same one the instance
     * linking flow gives: starting a link WRITES a nonce into this person's
     * session, and a GET that did that could be fired by an image in somebody
     * else's note.
     *
     * @param Request $request
     * @param string $provider
     * @return RedirectResponse
     */
    public function link(Request $request, string $provider): RedirectResponse
    {
        $social = SocialProviders::usable($provider);

        if ($social === null) {
            return redirect('/account/security#profile-identities')->withErrors(['identity' => __('auth.social_unavailable')]);
        }

        return $this->begin($request, $social, 'link');
    }

    /**
     * POST /login/{provider}/callback — Apple, answering with a form.
     *
     * ⚠️ THIS REQUEST HAS NO SESSION AND CANNOT HAVE ONE. It is a cross-site
     * POST from appleid.apple.com, and the session cookie is `SameSite=Lax`,
     * which is sent on top-level GET navigations and NOT on cross-site form
     * posts. So there is nothing here to compare `state` against, nothing to
     * sign in, and no CSRF token to check — the route is exempted from CSRF
     * because the only alternative is `SameSite=None` on the session cookie of
     * a product that does not otherwise need it.
     *
     * ⚠️ SO IT DOES ONE THING: parks what Apple posted under a random key and
     * bounces the browser to the GET above, which IS a top-level navigation and
     * therefore DOES carry the session. Every check happens there, against the
     * flow this browser started. The key is 40 random characters, single use,
     * and lives five minutes.
     *
     * ⚠️ 303, NOT 302. A 302 lets a browser repeat the POST at the new URL;
     * "See Other" is the status that means "go and GET this instead", which is
     * exactly what has to happen for the cookie to be sent.
     *
     * @param Request $request
     * @param string $provider
     * @return RedirectResponse
     */
    public function form(Request $request, string $provider): RedirectResponse
    {
        $social = SocialProviders::usable($provider);

        if ($social === null || !$social->usesFormPost()) {
            abort(404);
        }

        $key = Str::random(40);

        Cache::put(self::STASH . $key, [
            'code' => $this->field($request->input('code')),
            'state' => $this->field($request->input('state')),
            'error' => $this->field($request->input('error')),
            // The name, once, on a first authorisation. Read for display only —
            // see AppleProvider::nameFrom().
            'user' => $this->field($request->input('user'), self::MAX_USER_BLOB),
        ], now()->addMinutes(5));

        return redirect()->to(
            route('social.callback', ['provider' => $social->slug()]) . '?handoff=' . urlencode($key),
            303
        );
    }

    /**
     * GET /login/{provider}/callback — the one place anybody is signed in.
     *
     * ⚠️ NEITHER `guest` NOR `auth`. It finishes two different flows: a sign-in
     * started by a visitor, and a link started by somebody already signed in.
     * A guard either way would make one of the two unreachable by exactly the
     * people it is for.
     *
     * @param Request $request
     * @param string $provider
     * @param TwoFactorService $twoFactor
     * @param TwoFactorChallenge $challenge
     * @return RedirectResponse
     */
    public function callback(
        Request $request,
        string $provider,
        TwoFactorService $twoFactor,
        TwoFactorChallenge $challenge,
    ): RedirectResponse {
        $social = SocialProviders::usable($provider);

        // ⚠️ PULLED BEFORE ANYTHING ELSE CAN FAIL. Whatever this callback turns
        // out to be, the flow it names is spent: a refusal must not leave a
        // state nonce alive for a second attempt to guess at.
        $flow = $request->session()->pull(self::FLOW);
        $answer = $this->answerFrom($request, $social);

        try {
            if ($social === null) {
                throw new SocialRefused("no usable provider called {$provider}");
            }

            // Somebody who pressed Cancel on the consent screen. Not a
            // refusal to report — they are back where they started, and a red
            // "sign-in failed" for a decision they made on purpose reads as a
            // fault in the product.
            if (in_array($answer['error'], ['access_denied', 'user_cancelled_authorize'], true)) {
                return $this->home($flow);
            }

            if ($answer['error'] !== '') {
                throw new SocialRefused('the provider answered ' . $answer['error']);
            }

            // A field longer than MAX_FIELD arrives here as null. Refusing it
            // is the whole point of not truncating: the person is told the
            // sign-in could not be completed rather than being handed a
            // provider error about a code we mangled ourselves.
            if ($answer['code'] === null || $answer['state'] === null) {
                throw new SocialRefused('the answer carried no usable code and state (missing, or longer than this flow accepts)');
            }

            $this->assertFlow($flow, $social->slug(), $answer['state']);

            $claims = $social->claims(
                $answer['code'],
                $this->redirectUri($social),
                (string) $flow['nonce'],
            );

            $name = $social instanceof AppleProvider
                ? AppleProvider::nameFrom($answer['user'])
                : $this->nameFrom($claims);

            return $flow['intent'] === 'link'
                ? $this->finishLink($request, $social, $flow, $claims, $name)
                : $this->finishSignIn(
                    $request,
                    $social,
                    $claims,
                    $name,
                    $twoFactor,
                    $challenge,
                    // ⚠️ ABSENT MEANS FALSE, NEVER AN ERROR. `assertFlow()`
                    // above has already required this to be an array; a flow
                    // parked before this key existed simply has no 'remember'
                    // entry, and the safer reading of nothing said is "no".
                    (bool) ($flow['remember'] ?? false),
                );
        } catch (IdentityRefused $e) {
            // ⚠️ THE REASON GOES TO THE LOG AND NOWHERE ELSE. "state does not
            // match", "id_token has expired" and "that address already belongs
            // to another account" are three different facts about somebody who
            // may be probing. The exception is the one the reader is told
            // about, and it says one thing.
            //
            // ⚠️ THE PARENT, NOT `SocialRefused`. IdentityDirectory enforces
            // the rules both doors obey and throws its own type, so catching
            // only this file's would let a takeover refusal escape as a 500.
            Log::warning('Social sign-in refused', [
                'provider' => $provider,
                'reason' => $e->getMessage(),
                'ip' => $request->ip(),
            ]);

            return $this->refuse($flow);
        } catch (Throwable $e) {
            // ⚠️ AND EVERYTHING ELSE, BECAUSE THE THING MOST LIKELY TO GO WRONG
            // HERE IS NOT A REFUSAL. `Http::post()` throws ConnectionException
            // when the token endpoint is slow or DNS fails — nothing to do with
            // this person — and without this branch that is a 500 on the
            // sign-in host, with the flow already spent, so they cannot even
            // retry from where they were. GoogleCalendarController catches
            // Throwable around the same exchange for the same reason.
            //
            // ⚠️ LOGGED AS AN ERROR, NOT A WARNING. A refusal above is somebody
            // being turned away; this is the product failing, and the two must
            // not read alike in the log.
            Log::error('Social sign-in failed', [
                'provider' => $provider,
                'exception' => $e::class,
                'reason' => $e->getMessage(),
            ]);

            return $this->refuse($flow);
        }
    }

    /**
     * Mint the two nonces and send the browser to the provider.
     *
     * @param Request $request
     * @param SocialProvider $social
     * @param string $intent
     * @return RedirectResponse
     */
    private function begin(Request $request, SocialProvider $social, string $intent): RedirectResponse
    {
        // ⚠️ TWO NONCES, NOT ONE, AND THEY GUARD DIFFERENT THINGS. `state`
        // comes back on the redirect and proves this browser started the flow;
        // `nonce` is carried INSIDE the id_token and proves the token was
        // minted for this flow rather than replayed from another one. A
        // provider is what ties the second to the first.
        $state = Str::random(40);
        $nonce = Str::random(40);

        $flow = [
            'provider' => $social->slug(),
            'state' => $state,
            'nonce' => $nonce,
            'intent' => $intent,
            // ⚠️ WHO ASKED, so a link finished in a session that has since
            // become somebody else's is refused rather than attached to them.
            'user_id' => $intent === 'link' ? (int) Auth::id() : null,
            'expires' => time() + (int) config('social.lifetime', 900),
        ];

        if ($intent === 'sign-in') {
            // ⚠️ THE CHECKBOX, CARRIED ACROSS THE HOP — SIGN-IN ONLY.
            // `SignInView` draws "keep me signed in" on the same card these
            // buttons sit on, and the only way its answer survives a redirect
            // to Google or Apple and a return trip is to ride in the one
            // thing that does: this array. `Login.tsx` appends `?remember=1`
            // to the href itself before the browser ever leaves, never as a
            // hidden form field — this is a GET.
            //
            // ⚠️ GATED TO `sign-in`, NOT MERELY READ ONLY THERE. `finishLink()`
            // is the one path through this file where the person is ALREADY
            // signed in (`Auth::user()`, below) — there is no new session for
            // this bit to arm, so parking it here regardless of intent would
            // be dead state on a security-relevant array: a `remember` value
            // set by a link request that no code path ever reads.
            $flow['remember'] = $request->boolean('remember');
        }

        $request->session()->put(self::FLOW, $flow);

        return redirect()->away($social->authUrl($this->redirectUri($social), $state, $nonce));
    }

    /**
     * Sign somebody in, or stop them at the second factor.
     *
     * ⚠️ THE SECOND FACTOR STILL APPLIES, and this is where this door differs
     * from the instance handoff. That one trusts a first party that ran its own
     * sign-in for its own staff; this is the person's own consumer account, and
     * a second factor set up HERE is this application's policy about this
     * account. Skipping it would mean anybody who takes the Google account
     * takes this one, which is the thing the factor was turned on to stop.
     *
     * @param Request $request
     * @param SocialProvider $social
     * @param array<string, mixed> $claims
     * @param string|null $name
     * @param TwoFactorService $twoFactor
     * @param TwoFactorChallenge $challenge
     * @param bool $remember
     * @return RedirectResponse
     * @throws SocialRefused
     */
    private function finishSignIn(
        Request $request,
        SocialProvider $social,
        array $claims,
        ?string $name,
        TwoFactorService $twoFactor,
        TwoFactorChallenge $challenge,
        bool $remember,
    ): RedirectResponse {
        $user = $this->signIn->resolve($social->slug(), $claims, $name);

        // ⚠️ BEFORE THE SECOND FACTOR, because the grant exists at Apple
        // whether or not this sign-in completes, and deleting the account must
        // be able to revoke it. {@see AppleProvider::keepGrant()}.
        if ($social instanceof AppleProvider) {
            $social->keepGrant((int) $user->id);
        }

        // ⚠️ SAID OUT LOUD, BECAUSE IT IS A NEW WAY INTO THEIR ACCOUNT. An
        // arrival whose verified address already belonged to an account
        // attaches to it — the same thing they would get by signing in and
        // linking by hand — and growing a second way in without a word about it
        // is not something a person should have to discover from a list.
        if ($this->signIn->reclaimedAnUnconfirmedAccount()) {
            $this->setFlashMessage(__('auth.social_reclaimed', ['name' => $social->label()]), 'success');
        } elseif ($this->signIn->linkedAnExistingAccount()) {
            $this->setFlashMessage(__('auth.social_linked', ['name' => $social->label()]), 'success');
        }

        if ($twoFactor->isRequiredFor((int) $user->id)) {
            // ⚠️ NOT HARDCODED `false` ANY MORE. It was, and the choice was
            // silently dropped for anybody with a second factor set up here —
            // the sign-in looked identical either way, and only the missing
            // recaller gave it away: a plain session lasts thirty days either
            // way (`SESSION_LIFETIME=43200`), but only a remembered one gets
            // the four-hundred-day cookie (`CookieJar::forever()`, 576000
            // minutes — not five years) that outlives it.
            $challenge->begin($user, $remember);

            return redirect()->to('/two-factor-challenge');
        }

        Auth::login($user, $remember);

        // Belt and braces: Auth::login() migrates the session itself. Kept for
        // the reason SessionController keeps it — the guarantee is this
        // application's, not the framework's, to hold.
        $request->session()->regenerate();

        return AppHandoff::afterSignIn($request)
            ?? JoinIntent::afterSignIn($request)
            ?? PublishEditIntent::afterSignIn($request)
            ?? McpOAuth::afterSignIn($request)
            ?? redirect()->away(Hosts::application());
    }

    /**
     * Attach the identity to the account that started the link.
     *
     * @param Request $request
     * @param SocialProvider $social
     * @param array<string, mixed> $flow
     * @param array<string, mixed> $claims
     * @param string|null $name
     * @return RedirectResponse
     * @throws SocialRefused
     */
    private function finishLink(
        Request $request,
        SocialProvider $social,
        array $flow,
        array $claims,
        ?string $name,
    ): RedirectResponse {
        $user = Auth::user();

        // ⚠️ THE SAME PERSON WHO ASKED, not merely somebody signed in. A
        // browser that signed out and back in as a colleague between the two
        // requests would otherwise attach this Google account to THEIR account.
        if (!$user instanceof User || (int) $user->id !== (int) ($flow['user_id'] ?? 0)) {
            throw new SocialRefused('the session that started this link is not the one that came back');
        }

        $this->signIn->attach($user, $social->slug(), $claims, $name);

        if ($social instanceof AppleProvider) {
            $social->keepGrant((int) $user->id);
        }

        $this->setFlashMessage(__('auth.identity_linked'), 'success');

        return redirect('/account/security#profile-identities');
    }

    /**
     * What came back, from the query string or from Apple's parked form.
     *
     * ⚠️ THE STASH IS ONLY READ FOR A PROVIDER THAT POSTS. Google never writes
     * one, so honouring `?handoff=` on its callback would be a second way in to
     * a store this flow otherwise fills itself.
     *
     * @param Request $request
     * @param SocialProvider|null $social
     * @return array{code: string|null, state: string|null, error: string, user: mixed}
     */
    private function answerFrom(Request $request, ?SocialProvider $social): array
    {
        $handoff = $request->query('handoff');

        // ⚠️ IT MUST LOOK LIKE ONE WE MINTED BEFORE IT REACHES THE CACHE.
        // `Str::random(40)` is forty of [A-Za-z0-9]; anything else is somebody
        // else's idea, and a cache key built from unchecked request input is a
        // key of any length with any bytes in it — which the database store
        // shrugs off and memcached throws on, turning an unauthenticated GET
        // into a 500.
        $minted = is_string($handoff) && preg_match('/^[A-Za-z0-9]{40}$/', $handoff) === 1;

        if ($social !== null && $social->usesFormPost() && $minted) {
            // Single use: a parked answer that failed must not be retriable.
            $parked = Cache::pull(self::STASH . $handoff);

            if (is_array($parked)) {
                return [
                    'code' => $parked['code'] ?? null,
                    'state' => $parked['state'] ?? null,
                    'error' => (string) ($parked['error'] ?? ''),
                    'user' => $parked['user'] ?? null,
                ];
            }
        }

        return [
            'code' => $this->field($request->query('code')),
            'state' => $this->field($request->query('state')),
            'error' => (string) $this->field($request->query('error')),
            'user' => null,
        ];
    }

    /**
     * Refuse anything that is not the flow this browser started.
     *
     * @param mixed $flow
     * @param string $provider
     * @param string $state
     * @return void
     * @throws SocialRefused
     */
    private function assertFlow(mixed $flow, string $provider, string $state): void
    {
        if (!is_array($flow)) {
            throw new SocialRefused('no flow was started in this session');
        }

        if (($flow['provider'] ?? null) !== $provider) {
            throw new SocialRefused('the flow in this session was started at another provider');
        }

        if ((int) ($flow['expires'] ?? 0) < time()) {
            throw new SocialRefused('the flow in this session has expired');
        }

        $expected = (string) ($flow['state'] ?? '');

        // ⚠️ AND BOTH MUST BE NON-EMPTY, because `hash_equals('', '')` is TRUE:
        // a callback carrying no state would otherwise match a flow that
        // somehow stored none, which is the one comparison that must not be
        // allowed to pass by accident.
        if ($expected === '' || $state === '' || !hash_equals($expected, $state)) {
            throw new SocialRefused('state does not match the flow in this session');
        }
    }

    /**
     * Google's display name, when it sent one.
     *
     * @param array<string, mixed> $claims
     * @return string|null
     */
    private function nameFrom(array $claims): ?string
    {
        $name = $claims['name'] ?? null;

        return is_string($name) && trim($name) !== '' ? mb_substr(trim($name), 0, 191) : null;
    }

    /**
     * Where the provider was told to come back to.
     *
     * ⚠️ BUILT FROM THE ROUTE, WHICH MAKES IT THE HOST THIS REQUEST IS ON — and
     * that is the sign-in host in every deployment, because `RouteByHost` moves
     * `/login/...` there before anything is matched. The exchange later sends
     * the SAME string again: both providers compare it literally, and a
     * mismatch is refused with a message about the client rather than the URI.
     *
     * @param SocialProvider $social
     * @return string
     */
    private function redirectUri(SocialProvider $social): string
    {
        return route('social.callback', ['provider' => $social->slug()]);
    }

    /**
     * Back where they started, saying nothing — for somebody who cancelled.
     *
     * @param mixed $flow
     * @return RedirectResponse
     */
    private function home(mixed $flow): RedirectResponse
    {
        return (is_array($flow) && ($flow['intent'] ?? '') === 'link')
            ? redirect('/account/security#profile-identities')
            : redirect()->route('login');
    }

    /**
     * One sentence, on the page they came from.
     *
     * @param mixed $flow
     * @return RedirectResponse
     */
    private function refuse(mixed $flow): RedirectResponse
    {
        if (is_array($flow) && ($flow['intent'] ?? '') === 'link') {
            return redirect('/account/security#profile-identities')->withErrors(['identity' => __('auth.social_failed')]);
        }

        return redirect()->route('login')->withErrors(['social' => __('auth.social_failed')]);
    }

    /**
     * A field off an unauthenticated request, or null when it is not one.
     *
     * ⚠️ NULL RATHER THAN A TRUNCATION. Cutting an over-long authorization code
     * to a limit produces a code the provider will reject, and the log line
     * then says `invalid_grant` — which points at the credentials rather than
     * at the cut. Anything over the limit is refused where the caller can say
     * so; the limit is generous enough that no real code reaches it.
     *
     * @param mixed $value
     * @param int $limit
     * @return string|null
     */
    private function field(mixed $value, int $limit = self::MAX_FIELD): ?string
    {
        return is_string($value) && mb_strlen($value) <= $limit ? $value : null;
    }

}
