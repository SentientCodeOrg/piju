<?php

use App\Http\Controllers\Auth\EmailConfirmationController;
use App\Http\Controllers\Auth\PasswordResetController;
use App\Http\Controllers\Auth\PasskeyLoginController;
use App\Http\Controllers\Auth\RegisterController;
use App\Http\Controllers\Auth\SessionController;
use App\Http\Controllers\Auth\AppSignInController;
use App\Http\Controllers\Auth\McpAuthorizeController;
use App\Http\Controllers\Auth\SocialController;
use App\Services\Auth\Social\SocialProviders;
use App\Http\Controllers\Auth\TwoFactorChallengeController;
use App\Http\Controllers\InvitationController;
use App\Http\Controllers\PublicNoteController;
use App\Http\Controllers\PublicSpaceController;
use App\Models\PublishedNote;
use App\Models\PublishedSpace;
use App\Support\Demo;
use App\Support\Hosts;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Route;

/*
 * ⚠️ NO ROOT ROUTE HERE. `/` belongs to the application's Home, declared in
 * routes/app.php -- which is loaded after this file, so a `/` here would win
 * and every visitor would get the Laravel starter page instead of their board.
 * The starter's welcome view is left in place, reachable by nothing.
 */

/*
 * SIGN IN.
 *
 * ⚠️ A NAMED `login` ROUTE MUST EXIST, and now it also does something. Laravel's
 * Authenticate middleware redirects an unauthenticated request to
 * `route('login')`; with no route of that name it throws RouteNotFoundException,
 * so every guest hitting a protected page got a 500 where a redirect belonged.
 * That is why a 503 stub stood here.
 *
 * ⚠️ THESE ARE THE PATHS THE SIGN-IN HOST SERVES, and the list is in
 * config/piju.php rather than inferred from here — RouteByHost has to answer
 * before a route is matched, because most of what that host is asked for has no
 * route on it at all.
 *
 * ⚠️ POST-ONLY LOGOUT. A GET would let a prefetch, a crawler or an <img> in
 * somebody's note sign a reader out.
 */
Route::get('/login', [SessionController::class, 'create'])->middleware('guest')->name('login');
Route::post('/login', [SessionController::class, 'store'])->middleware('guest')->name('login.store');
Route::post('/logout', [SessionController::class, 'destroy'])->middleware('auth')->name('logout');

/*
 * The shared demo's own door, linked from piju.app: a guest who opens it is
 * signed in as the demo and lands on Home. ⚠️ A GET THAT SIGNS IN, AND ONLY A
 * GUEST: a forged link or a prefetch can at worst put somebody with no session
 * into a public demo; a signed-in reader is sent home untouched. No password
 * crosses the wire, so it is not an auth_paths entry: the app host answers it.
 * Off: 404. While the reset runs (the row is inactive) the sign-in page says
 * so. dev-docs/2026-10-08-onboarding-guide-and-demo-account.md §D6
 */
Route::get('/demo', function (\Illuminate\Http\Request $request) {
    if (Auth::check()) {
        return redirect('/');
    }

    abort_unless(Demo::enabled(), 404);

    $demo = \App\Models\User::query()->where('email', Demo::email())->first();

    if ($demo === null || $demo->is_active !== true) {
        return redirect()->away(Hosts::signIn('/login'))->with('status', __('demo.login_resetting'));
    }

    Auth::guard('web')->login($demo);
    $request->session()->regenerate();

    return redirect('/');
})->middleware('throttle:30,1')->name('demo');

/*
 * The banner's "Create your own account". ⚠️ THE ONE GET THAT SIGNS OUT, AND
 * ONLY THE DEMO: anyone else gets 404, so a forged link can at worst sign a
 * demo visitor out. Not an auth_paths entry; the app host answers it.
 */
Route::get('/demo/leave', function (\Illuminate\Http\Request $request) {
    abort_unless(Demo::is(Auth::user()), 404);

    Auth::guard('web')->logout();
    $request->session()->invalidate();
    $request->session()->regenerateToken();

    return redirect()->away(Hosts::signIn('/register'));
})->name('demo.leave');

/*
 * REDEEMING A ONE-TIME HANDOFF INTO A DESKTOP EMBEDDED PANE SESSION.
 *
 * ⚠️ ON THE APPLICATION HOST, like SSO callback. Not on `auth_paths` so it stays
 * on `web.piju.app`. Spendable once, valid for 1 minute, verified against the
 * device token that minted it.
 */
// ⚠️ AND ONLY WHERE THE PANE IS TURNED ON — `config/piju.php`'s `pane_enabled`.
// This route carries no authentication of its own: it logs the code's owner
// straight in. It is the second half of the escalation that flag closes.
if (config('piju.pane_enabled')) {
    Route::get('/pane/redeem', [\App\Http\Controllers\PaneHandoffController::class, 'redeem'])
        ->name('pane.redeem');
}

/*
 * SIGNING IN WITH GOOGLE OR APPLE.
 *
 * ⚠️ UNDER `/login`, WHICH IS WHAT PUTS THEM ON THE SIGN-IN HOST. That segment
 * is already on `config('piju.auth_paths')` and the allowlist is matched as
 * whole segments, so these four need no entry of their own and cannot be
 * reached on the application host. It matters more here than for the password
 * form: the redirect URI is registered with Google and Apple as a literal
 * string, so it has to be one host for ever.
 *
 * ⚠️ THE CALLBACK IS GATED BY NEITHER `guest` NOR `auth`. It finishes two
 * flows — a visitor signing in, and somebody already signed in attaching a
 * provider to their account — and either guard would make one of them
 * unreachable by the people it is for.
 *
 * ⚠️ AND THE PROVIDER IS A PATH SEGMENT THAT DOES NOT DECIDE ANYTHING.
 * `SocialProviders::usable()` answers null for a slug this deployment holds no
 * credentials for, and unknown and unconfigured are refused identically — which
 * of the two a stranger hit is a fact about the deployment, not about them.
 */
/*
 * ⚠️ THE MOBILE APP'S DOOR, AND IT IS REGISTERED FIRST FOR A REASON THAT NO
 * LONGER APPLIES — see the constraint below. `/login/app` is not a provider; it
 * writes down that this browser is signing in on behalf of the phone and then
 * sends it to the ordinary sign-in page, so password, second factor, passkey,
 * Google and Apple all work here because they work there.
 * {@see \App\Support\AppHandoff} turns the finished sign-in back into a
 * single-use PKCE code.
 *
 * ⚠️ NEITHER `guest` NOR `auth`. Somebody already signed in in this browser is
 * done immediately, which is the common case for pairing a phone; a visitor is
 * sent to sign in first.
 */
Route::get('/login/app', [AppSignInController::class, 'start'])->name('login.app');
Route::get('/login/app/dev', [AppSignInController::class, 'start'])->name('login.app.dev');

/*
 * ⚠️ THE CONSENT STEP, AND IT IS WHAT MAKES THE HANDOFF SAFE. The route above
 * takes a `code_challenge` out of a query string, so PKCE proves the app that
 * redeems the code is the one that started the flow — and proves nothing about
 * whether this person wanted that app to have anything. Any application on the
 * device may claim `piju://` and open the system browser here. Behind `auth`
 * and behind a CSRF token is the difference between "somebody opened a URL" and
 * "somebody pressed a button", and only the POST mints.
 *
 * ⚠️ NO `auth_paths` ENTRY. `login` is already on that list and it is matched as
 * a whole segment, so everything under `/login/` is on the sign-in host with it.
 */
Route::middleware('auth')->group(function (): void {
    Route::get('/login/app/confirm', [AppSignInController::class, 'confirm'])->name('login.app.confirm');
    Route::post('/login/app/confirm', [AppSignInController::class, 'decide'])->name('login.app.decide');
});

Route::get('/login/app/declined', [AppSignInController::class, 'declined'])->name('login.app.declined');

/*
 * ⚠️ OAUTH FOR THE MCP SERVER (dev-docs/2026-10-03-mcp-oauth.md §4): the same
 * shape as `/login/app` — park, sign in, ask. Under `/login`, so on the sign-in
 * host with no `auth_paths` entry. Only the POST mints, flows are keyed by id.
 */
Route::get('/login/oauth/authorize', [McpAuthorizeController::class, 'authorize'])
    ->middleware('throttle:30,1,oauth-authorize')->name('login.oauth.authorize');
Route::middleware('auth')->group(function (): void {
    Route::get('/login/oauth/confirm', [McpAuthorizeController::class, 'confirm'])->name('login.oauth.confirm');
    Route::post('/login/oauth/confirm', [McpAuthorizeController::class, 'decide'])->name('login.oauth.decide');
});

/*
 * ⚠️ THE PLACEHOLDER IS THE DECLARED SLUGS AND NOT `[a-z0-9-]+`, and that is
 * what stops the route above being swallowed by this one. `/login/app` matched
 * the old pattern, so it was read as a provider called "app" — found unusable,
 * and bounced to the sign-in page saying that way of signing in is not
 * available, which is a true sentence about the wrong thing. Building the
 * pattern from `SocialProviders::all()` fixes it by construction rather than by
 * an ordering contract written in a comment, which is the thing this file's own
 * history says does not hold.
 *
 * ⚠️ AND IT IS THE DECLARED LIST, NOT THE CONFIGURED ONE. Which providers a
 * deployment holds credentials for must stay invisible from outside — an
 * unconfigured provider has to 404 the same way an unknown one does, which is
 * `usable()`'s job and not the router's.
 *
 * ⚠️ ON EACH ROUTE, NOT AS `Route::pattern()`. It was written as a router-wide
 * pattern, and that is order-dependent in exactly the way the paragraph above
 * says this fix was meant to end: Laravel merges patterns when a route is
 * CREATED, so it governed only what was declared after that line and governed
 * ALL of it — and `routes/app.php`, which loads afterwards, would have
 * inherited it for any `{provider}` added there. Four `where()` calls constrain
 * exactly the four routes that mean it.
 */
$providers = implode('|', array_map('preg_quote', array_keys(SocialProviders::all())));

Route::get('/login/{provider}', [SocialController::class, 'start'])
    ->where('provider', $providers)
    ->middleware('guest')
    ->name('social.redirect');

Route::post('/login/{provider}/link', [SocialController::class, 'link'])
    ->where('provider', $providers)
    ->middleware('auth')
    ->name('social.link');

Route::get('/login/{provider}/callback', [SocialController::class, 'callback'])
    ->where('provider', $providers)
    ->name('social.callback');

/*
 * ⚠️ APPLE ANSWERS WITH A FORM POST, AND THAT REQUEST HAS NO SESSION. Asking
 * Apple for any scope forces `response_mode=form_post`, and a cross-site POST
 * carries no `SameSite=Lax` cookie — so this endpoint cannot check state,
 * cannot sign anybody in, and has no CSRF token to verify (it is listed in
 * `bootstrap/app.php` for exactly that reason). It parks what was posted under
 * a random key and bounces the browser to the GET above, which IS a top-level
 * navigation and therefore does carry the session. Every check happens there.
 *
 * ⚠️ THROTTLED, BECAUSE IT WRITES. It is unauthenticated by nature and the
 * write it makes is a cache entry; without a limit it is a way to fill one.
 *
 * ⚠️ AND OUTSIDE THE `web` GROUP. Its session middleware, finding no cookie,
 * would start a fresh session and SET it, replacing the one that holds the
 * flow: the GET above then finds nothing, for everybody, every time.
 */
Route::post('/login/{provider}/callback', [SocialController::class, 'form'])
    ->withoutMiddleware('web')
    ->where('provider', $providers)
    ->middleware('throttle:60,1')
    ->name('social.form');

/*
|--------------------------------------------------------------------------
| Invitations
|--------------------------------------------------------------------------
|
| The general way into a workspace. A guest may OPEN the link — the page
| says what it is for and remembers the token in their session so sign-in
| brings them back — but only a signed-in person may TAKE it.
|
*/
// ⚠️ THE PATTERN IS LOOSE AND THE CONTROLLER IS STRICT. A 40-character rule
// here would be right, and it would fail EveryFormPostsSomewhereRealTest,
// which probes every form action with a placeholder id; the length is checked
// by Invitations::looksLikeToken() on the way in instead.
Route::get('/join/{token}', [InvitationController::class, 'show'])
    ->where('token', '[A-Za-z0-9]+')
    ->name('join');
Route::post('/join/{token}', [InvitationController::class, 'accept'])
    ->middleware('auth')
    ->where('token', '[A-Za-z0-9]+')
    ->name('join.accept');

/*
 * REGISTER, AND THE TWO PAGES FOR A FORGOTTEN PASSWORD.
 *
 * ⚠️ ALL FIVE ARE ON THE SIGN-IN HOST, and each one is listed in
 * `config('piju.auth_paths')`. A page that takes or sets a password must not be
 * served from the name that renders other people's task titles and note bodies,
 * which is the whole reason the split exists.
 *
 * ⚠️ AND EVERY ONE OF THEM IS `guest`. A signed-in person asking to register or
 * to reset by email is either confused or is somebody sitting at a screen that
 * was left unlocked; the profile page is where a password is changed once you
 * are in, and it asks for the current one.
 */
Route::middleware('guest')->group(function () {
    Route::get('/register', [RegisterController::class, 'create'])->name('register');
    Route::post('/register', [RegisterController::class, 'store'])->name('register.store');

    Route::get('/forgot-password', [PasswordResetController::class, 'request'])->name('password.request');
    Route::post('/forgot-password', [PasswordResetController::class, 'send'])->name('password.email');

    // ⚠️ THE TOKEN IS IN THE PATH AND THE ADDRESS IS IN THE QUERY, which is what
    // Laravel's broker builds and what our own notification reproduces. The
    // route is named `password.reset` because the framework's
    // ResetPassword::createUrl looks that name up when anything else generates
    // one.
    Route::get('/reset-password/{token}', [PasswordResetController::class, 'edit'])->name('password.reset');
    Route::post('/reset-password', [PasswordResetController::class, 'update'])->name('password.update');
});

/*
 * THE NINTH GUEST SCREEN: CONFIRMING THE ADDRESS A SIGNUP TYPED.
 *
 * ⚠️ ON THE SIGN-IN HOST, LIKE THE FIVE ABOVE — but `verify-email` is not
 * added to `config('piju.auth_paths')` here. Step 0 of this plan put it
 * there already, because `App\Notifications\ConfirmEmail` builds its link
 * with `Hosts::signIn('/verify-email/' . $token)` before this file existed;
 * adding it a second time would only invite the list to disagree with itself.
 *
 * ⚠️ NEITHER `guest` NOR `auth` ON THE FIRST TWO, and that is not an
 * oversight next to the block above. `show()` is signed-in on the ordinary
 * path — the landing page after `/register`, and the destination
 * `RequireConfirmedEmail`'s wall sends a signed-in person stopped past their
 * deadline to — but it is also where `confirm()` sends a failed token, and a
 * mail link is opened wherever it is opened: on the browser that registered,
 * on a different one, or on one with no session at all. A guard here would
 * make the screen unreachable by whichever of those it excluded.
 *
 * ⚠️ `resend` ALONE IS `auth`. It is the one write in this trio and there is
 * no address to send anything to without an account attached to the request.
 *
 * ⚠️ OPENING THE MAIL'S LINK CONFIRMS NOTHING; THE POST DOES, AND ONLY FROM
 * THE ACCOUNT'S OWN SESSION. Mail scanners open links, and an address proven
 * by whoever opened the mail is not proof that whoever MADE the account owns
 * it — see `EmailConfirmationController::link()`. The POST is unguarded for
 * the reason the GET is: it answers a guest itself, by sending them back to
 * the page that says to sign in. Registered after `resend`, which it would
 * otherwise swallow as a token.
 */
Route::get('/verify-email', [EmailConfirmationController::class, 'show'])->name('verify-email');
Route::get('/verify-email/{token}', [EmailConfirmationController::class, 'link'])->name('verify-email.confirm');
Route::post('/verify-email/resend', [EmailConfirmationController::class, 'resend'])
    ->middleware('auth')
    ->name('verify-email.resend');
Route::post('/verify-email/{token}', [EmailConfirmationController::class, 'confirm'])->name('verify-email.confirm.post');

/*
 * THE SECOND FACTOR.
 *
 * ⚠️ `guest`, AND THAT IS NOT A MISTAKE. Whoever is here has had a password
 * accepted and has NOT been signed in — `SessionController::store()` stops
 * short of `Auth::login()` when a second factor is set up, so the guard sees a
 * visitor until the code is right. A middleware of `auth` would make this page
 * unreachable by the only people it is for.
 *
 * Who is being asked lives in the session (App\Services\Auth\TwoFactorChallenge)
 * and appears in no route parameter, hidden field or query string: a page that
 * took the user id from the request is a page where anybody can answer anybody
 * else's challenge.
 *
 * ⚠️ AND ALL FOUR ARE ON THE SIGN-IN HOST, listed in `config('piju.auth_paths')`.
 * They are part of signing in and belong beside the form that started it.
 */
Route::middleware('guest')->group(function () {
    Route::get('/two-factor-challenge', [TwoFactorChallengeController::class, 'show'])
        ->name('two-factor.challenge');
    Route::post('/two-factor-challenge', [TwoFactorChallengeController::class, 'store'])
        ->name('two-factor.verify');
    Route::post('/two-factor-challenge/email', [TwoFactorChallengeController::class, 'email'])
        ->name('two-factor.email');
    Route::post('/two-factor-challenge/cancel', [TwoFactorChallengeController::class, 'cancel'])
        ->name('two-factor.cancel');
});

/*
 * SIGNING IN WITH A PASSKEY, AND NO PASSWORD.
 *
 * ⚠️ A COMPLETE SIGN-IN RATHER THAN A SECOND FACTOR. A passkey is already two
 * factors — something the person has, unlocked by something they are or know —
 * and the challenge is built with `userVerification: required`, which is what
 * makes that true rather than merely likely.
 *
 * ⚠️ BOTH ARE POSTS AND BOTH ARE JSON. The first WRITES a challenge into the
 * session, so it cannot be a GET; and a cached challenge is the same as no
 * challenge.
 *
 * ⚠️ ON THE SIGN-IN HOST, listed in `config('piju.auth_paths')` — this is the
 * sign-in form's other button. It is also why `WEBAUTHN_RP_ID` must be the
 * sign-in host and not the application host: a credential is bound to the rpId
 * it was created under, and only a registrable suffix covers both names.
 */
Route::middleware('guest')->group(function () {
    Route::post('/passkey/options', [PasskeyLoginController::class, 'options'])
        ->name('passkey.options');
    Route::post('/passkey/login', [PasskeyLoginController::class, 'login'])
        ->name('passkey.login');
});


// Crawlers must not index the authenticated product host. WordPress owns the
// public site's robots.txt and sitemap.
Route::get('/robots.txt', static fn () => response("User-agent: *\nDisallow: /\n", 200, ['Content-Type' => 'text/plain; charset=UTF-8']))
    ->name('public.robots');

/*
 * A BOARD PUBLISHED TO THE WEB, READ-ONLY.
 *
 * ⚠️ THE TOKEN IN THE PATH IS THE WHOLE CREDENTIAL, exactly as it is for the
 * calendar feed — a visitor has no account to sign into. What it authenticates
 * as is the PUBLISHER: App\Services\SpacePublication::resolve() reads the row
 * (unprotected, Category D, so it is visible with no tenant context), applies
 * that person's memberships, and re-asks every access question as them. The URL
 * carries the token and contributes nothing else to the answer.
 *
 * ⚠️ NOT ON `config('piju.public_paths')`, and not on `auth_paths` either. Those
 * two lists are what the SIGN-IN host serves; a published board belongs on the
 * application host alone, so a request for one arriving at piju.app is sent
 * across rather than answered there. The rule that makes this safe is the one
 * the split exists for — the host that takes passwords renders nobody's task
 * titles.
 *
 * ⚠️ GET, ONE MORE GET THAT ONLY SETS A SESSION INTENT, AND ONE POST. The POST
 * takes a passphrase rather than changing anything on the board. There is
 * deliberately no write endpoint under this prefix that mutates work:
 * read-only is enforced by the absence of such a route, not by a flag a
 * template happens to render. The `/edit` GET parks a {@see \App\Support\PublishEditIntent}
 * and sends the reader to sign-in — the published-board twin of `/join/{token}`.
 *
 * ⚠️ THROTTLED, ALL OF THEM. The board GET renders rows out of the database for
 * anybody at all — the product's only unauthenticated HTML endpoint that does
 * (the page is capped too: PublishedBoard::MAX_CARDS) — the edit GET is a
 * session write that must not be a free hammer, and the POST is the one place
 * in the product where a secret can be guessed at without a session.
 */
Route::get('/p/{token}', [PublicSpaceController::class, 'show'])
    ->where('token', '[a-f0-9]{' . PublishedSpace::TOKEN_LENGTH . '}')
    ->middleware('throttle:240,1')
    ->name('public.board');

Route::get('/p/{token}/edit', [PublicSpaceController::class, 'edit'])
    ->where('token', '[a-f0-9]{' . PublishedSpace::TOKEN_LENGTH . '}')
    ->middleware('throttle:60,1')
    ->name('public.board.edit');

Route::post('/p/{token}/unlock', [PublicSpaceController::class, 'unlock'])
    ->where('token', '[a-f0-9]{' . PublishedSpace::TOKEN_LENGTH . '}')
    ->middleware('throttle:10,1')
    ->name('public.board.unlock');

/*
 * A note, or a folder of them, published to the web.
 *
 * ⚠️ `/n/`, BESIDE `/p/` AND NOT UNDER IT. A prefix means one access rule and
 * one table: `/p/{token}` resolves a board publication, a note's token is not
 * one, and sharing the prefix would make the 404 for a revoked board link
 * depend on which table was consulted first.
 *
 * ⚠️ GET, ONE MORE GET THAT ONLY SETS A SESSION INTENT, AND ONE POST — the
 * same shape as `/p`. The GET renders rows out of the database for anybody at
 * all — capped at `NotePublication::MAX_NOTES` in SQL — the edit GET parks a
 * {@see \App\Support\PublishEditIntent}, and the POST is a place where a
 * secret can be guessed at without a session.
 */
Route::get('/n/{token}', [PublicNoteController::class, 'show'])
    ->where('token', '[a-f0-9]{' . PublishedNote::TOKEN_LENGTH . '}')
    ->middleware('throttle:240,1')
    ->name('public.note');

Route::get('/n/{token}/edit', [PublicNoteController::class, 'edit'])
    ->where('token', '[a-f0-9]{' . PublishedNote::TOKEN_LENGTH . '}')
    ->middleware('throttle:60,1')
    ->name('public.note.edit');

// A note's own file the page draws (A1) — PublicNoteController::file() says which.
Route::get('/n/{token}/files/{attachment}', [PublicNoteController::class, 'file'])
    ->where('token', '[a-f0-9]{' . PublishedNote::TOKEN_LENGTH . '}')
    ->whereNumber('attachment')
    ->middleware('throttle:public-note-files')
    ->name('public.note.file');

Route::post('/n/{token}/unlock', [PublicNoteController::class, 'unlock'])
    ->where('token', '[a-f0-9]{' . PublishedNote::TOKEN_LENGTH . '}')
    ->middleware('throttle:10,1')
    ->name('public.note.unlock');
