<?php

/**
 * Email Confirmation Controller
 *
 * The ninth guest screen — plan §3.3 — and the door a mail link opens.
 *
 * ⚠️ `show()` TAKES NEITHER `guest` NOR `auth`. It is the landing page for a
 * fresh signup (signed in, unconfirmed — `RegisterController::store()` sends
 * everybody here now), it is `RequireConfirmedEmail`'s own wall destination
 * (signed in, past the deadline), and it is where `confirm()` below sends a
 * failed token — which may be opened on a browser that never signed in at
 * all. One screen answers all three because the sentence it draws is built
 * fresh from whoever is actually signed in (`Auth::user()`, or nobody), never
 * from a route parameter or a session flag naming somebody.
 *
 * ⚠️ `link()` AND `confirm()` TAKE NEITHER GUARD EITHER, AND THE TOKEN IS
 * NOT THE WHOLE CREDENTIAL ANY MORE. Opening the link only draws a button;
 * pressing it confirms, and only from the session of the account the link
 * belongs to. A guest, or somebody else's session, is told to sign in.
 * Holding the mail proves the mailbox, not that whoever made the account
 * owns it — and a mail scanner holds every mail.
 *
 * ⚠️ `resend()` IS `auth` ONLY, and throttled before anything else runs — see
 * `RegisterController::throttle()`'s own docblock for the reasoning this
 * repeats: hit the limiter first, or the budget is only ever spent by
 * requests that were going to succeed anyway.
 *
 * @package App\Http\Controllers\Auth
 */

namespace App\Http\Controllers\Auth;

use App\Contracts\HostClock;
use App\Http\Controllers\Concerns\RendersGuestScreen;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\Auth\EmailConfirmationOutcome;
use App\Services\Auth\EmailConfirmations;
use App\Support\Hosts;
use Carbon\CarbonImmutable;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;
use Symfony\Component\HttpFoundation\Response;

class EmailConfirmationController extends Controller
{
    use RendersGuestScreen;

    /**
     * ⚠️ A CONST RATHER THAN A LITERAL BECAUSE A SECOND DOOR SHARES IT.
     * `App\Http\Controllers\ConfirmEmailDialogController` — the application
     * host's copy of this errand, for the dialog the banner opens — hits the
     * same key on purpose: two doors onto one mailbox with a budget each is
     * one budget twice the size. Three an hour, counted once, whichever door
     * the reader used. The same rule, and the same shape,
     * {@see \App\Http\Controllers\ProfileController::EMAIL_CHANGE_THROTTLE_KEY}
     * already states for the address change.
     */
    public const RESEND_THROTTLE_KEY = 'verify-email-resend|';

    public function __construct(
        private readonly EmailConfirmations $confirmations,
        private readonly HostClock $clock,
    ) {
    }

    /**
     * GET /verify-email
     *
     * ⚠️ A PROVEN PERSON DOES NOT SEE THIS SCREEN AT ALL. Landing here signed
     * in with `email_verified_at` already set is exactly the shape of the
     * production bug this whole change exists for: `markProven()` (an
     * accepted invitation) or a second confirmation elsewhere proved the
     * address, and the page that greets them must not look like there is
     * still something to confirm. `Inertia::location()`, not a bare
     * `redirect()` — NOT because `/login`'s guest screen `<Link>`s here (grep
     * `resources/js` for it: nothing does; the cross-host `changeHref` on
     * this very screen, and `ConfirmEmailBanner`'s own link, are both a plain
     * `<a href>`). The real reason is that two genuine Inertia visits land on
     * this GET: `resend()`'s own round trip (an Inertia `form.post`, then
     * `back()`, then the client's own XHR `GET /verify-email`) can reach here
     * for an account proven by something else since the page loaded, and
     * `POST /register`'s `form.post` redirects a fresh signup to
     * `route('verify-email')`, which that same XHR then follows. A bare
     * `redirect()` on either would have the XHR follow a 302 to the
     * application host and try to parse a full page as JSON.
     *
     * ⚠️ EVERY SENTENCE ON THIS SCREEN IS BUILT HERE, WITH `__()` — the same
     * rule every other screen on this host states. `lead` and `body` are
     * composed once, from one of two pairs of keys, and the view draws
     * whichever arrived without knowing which case it is (the same shape
     * `JoinView`'s own docblock describes for its four sentences).
     *
     * @param Request $request
     * @return InertiaResponse|Response
     */
    public function show(Request $request): InertiaResponse|Response
    {
        $user = Auth::user();

        if ($user instanceof User && $this->confirmations->proven($user)) {
            $this->setFlashMessage(__('auth.verify_already'), 'success');

            return Inertia::location(Hosts::application('/'));
        }

        // ⚠️ `$user instanceof User` GUARDS EVERY CALL BELOW, NOT
        // `Auth::check()`. A guest holds none of these facts — there is no
        // account to ask a deadline of — and the screen still has to render
        // for them: the destination of a failed or already-used link opened
        // on a browser with no session at all (plan §3.3).
        $past = $user instanceof User && $this->confirmations->past($user);
        $daysLeft = $user instanceof User ? $this->confirmations->daysLeft($user) : null;
        $email = $user instanceof User ? $user->email : null;

        if ($past) {
            $lead = __('auth.verify_wall_lead');
            $body = __('auth.verify_wall_body', [
                'days' => $this->daysSinceCreation($user),
                'email' => (string) $email,
            ]);
        } elseif ($user instanceof User) {
            $lead = __('auth.verify_lead');
            $body = __('auth.verify_sent_to', ['email' => (string) $email]);
        } else {
            // ⚠️ A GUEST HOLDS NO ADDRESS TO NAME — landing here directly, or
            // sent here by `confirm()` for a token that failed with nobody
            // signed in. `verify_sent_to` interpolates `:email` and would
            // draw "We sent a link to . Open it…" for anybody with none —
            // the broken sentence a review caught. Nothing in `lang/` says
            // this case on its own, so it is built from the two honest
            // sentences that already exist rather than a new key:
            // `verify_title` ("Confirm your address") is otherwise only the
            // invisible `<title>` tag (`useDocumentTitle` in the container),
            // never drawn on screen until now, and `verify_lead` ("One link,
            // and you are done.") is a complete sentence that names no
            // address at all.
            $lead = __('auth.verify_title');
            $body = __('auth.verify_lead');
        }

        return $this->guestScreen($request, 'Auth/VerifyEmail', [
            'title' => __('auth.verify_title'),
            'lead' => $lead,
            'body' => $body,
            'brand' => $this->brand(),

            'email' => $email,
            'past' => $past,
            'daysLeft' => $daysLeft,
            // ⚠️ FALSE FOR A GUEST, WHO HAS NO ACCOUNT TO RESEND ANYTHING TO.
            // `resend()` below is `auth`-only; drawing the button for a guest
            // used to post it anyway and bounce them to `/login` with no
            // explanation for what just happened.
            'canResend' => $user instanceof User,

            'action' => route('verify-email.resend'),

            'labels' => [
                'resend' => __('auth.verify_resend'),
                'change' => __('auth.verify_change'),
                'back' => __('auth.verify_back'),
                'language' => __('auth.language'),
            ],

            // ⚠️ BOTH ARE HANDED DOWN AS BARE URLS, NEVER AS FINISHED NODES —
            // the container decides `<a href>` or `<Link>`, this controller
            // only decides the address. `changeHref` crosses to the
            // APPLICATION host: the address tab lives at `/account/profile`,
            // which is not on `config('piju.auth_paths')`, so it has to be a
            // real `<a href>` on the other side — `@piju/ui`'s `Pressable`
            // forwards no `href` at all, the reason every cross-host link on
            // this host is built the same way (`JoinView.signIn`'s own
            // docblock). `backHref` names `/login`, which answers with an
            // Inertia response of its own on THIS host, so the container
            // crosses to it with `<Link>` instead — the same rule
            // `ForgotPassword.tsx`'s own "back to sign in" line already
            // follows (plan §3.6: "`<Link>` is for guest screen to guest
            // screen").
            'changeHref' => Hosts::application('/account/profile'),
            'backHref' => route('login'),

            'foot' => $this->foot(),
        ]);
    }

    /**
     * GET /verify-email/{token} — the mail's link: a button, or "sign in first".
     *
     * ⚠️ IT SPENDS NOTHING AND PROVES NOTHING. Mail scanners and link previews
     * open every link, and an unconfirmed account may be somebody else's at
     * this address ({@see \App\Services\Auth\AccountReclaim}): proving it
     * from a click with no session would hand its maker's account to the
     * mailbox's owner with the maker's password still in it.
     *
     * ⚠️ AND IT SAYS NOTHING ABOUT THE TOKEN TO ANYBODY ELSE. A guest, or
     * another account's session, reads the same sentence for a live link, a
     * spent one and one that never existed.
     *
     * @param Request $request
     * @param string $token
     * @return InertiaResponse|Response
     */
    public function link(Request $request, string $token): InertiaResponse|Response
    {
        $user = Auth::user();
        $row = $this->confirmations->peek($token);
        $mine = $user instanceof User && $row !== null && (int) $row->user_id === (int) $user->id;

        if ($mine) {
            $body = $row->purpose === EmailConfirmations::CHANGE
                ? __('auth.verify_link_press_change', ['email' => (string) $row->email])
                : __('auth.verify_link_press', ['email' => (string) $user->email]);
        } else {
            $body = __('auth.verify_link_sign_in');
        }

        return $this->guestScreen($request, 'Auth/VerifyEmail', [
            'title' => __('auth.verify_title'),
            'lead' => __('auth.verify_title'),
            'body' => $body,
            'brand' => $this->brand(),
            'email' => $user instanceof User ? $user->email : null,
            'past' => false,
            'daysLeft' => null,
            // The one button, pressed only from the account's own session.
            'canResend' => $mine,
            'action' => route('verify-email.confirm.post', ['token' => $token]),
            'labels' => [
                'resend' => __('auth.verify_link_confirm'),
                'change' => __('auth.verify_change'),
                'back' => __('auth.verify_back'),
                'language' => __('auth.language'),
            ],
            'changeHref' => Hosts::application('/account/profile'),
            'backHref' => route('login'),
            'foot' => $this->foot(),
        ]);
    }

    /**
     * POST /verify-email/{token} — the button.
     *
     * ⚠️ ONLY THE ACCOUNT THE LINK BELONGS TO MAY SPEND IT. Anybody else —
     * signed out, or signed in as somebody else — is sent back to the page,
     * which tells them to sign in, and the link stays as live as it was.
     *
     * @param Request $request
     * @param string $token
     * @return RedirectResponse|Response
     */
    public function confirm(Request $request, string $token): RedirectResponse|Response
    {
        $row = $this->confirmations->peek($token);

        if (!Auth::check() || ($row !== null && (int) $row->user_id !== (int) Auth::id())) {
            return redirect()->route('verify-email.confirm', ['token' => $token]);
        }

        $result = $this->confirmations->consume($token);

        // ⚠️ TWO HOSTS READ TWO DIFFERENT FLASHES, AND THIS HOP CROSSES
        // BETWEEN THEM. The application host draws `flash`, never the guest
        // screens' `status`, and "did that work?" is the one question a
        // confirmation link exists to answer.
        if ($result['outcome'] === EmailConfirmationOutcome::Confirmed) {
            $this->setFlashMessage(__('auth.verify_done'), 'success');

            return Inertia::location(Hosts::application('/'));
        }

        // ⚠️ A SPENT SIGNUP LINK ON A PROVEN ACCOUNT IS GOOD NEWS, NOT AN
        // ERROR — the production bug this whole change exists for. Two real
        // signups arrived through an invitation: `Invitations::accept()`
        // called `markProven()` and retired this very link before the person
        // ever clicked it, and "we do not know that link" sent them to press
        // Resend into a silent no-op. The row this token names is real, its
        // purpose is `SIGNUP`, and `proven()` says the address it names is
        // confirmed — so the honest answer is the SAME one `Confirmed` gives
        // above, not the failure `match` below.
        //
        // ⚠️ A SPENT `CHANGE` LINK DOES NOT QUALIFY, EVEN ON A PROVEN
        // ACCOUNT. The account's own address being proven says nothing about
        // whether the address this particular link was moving TO ever
        // landed — that link falls through to `verify_used` below, same as
        // a signup link on an account that is somehow still unproven.
        if (
            $result['outcome'] === EmailConfirmationOutcome::Consumed
            && $result['purpose'] === EmailConfirmations::SIGNUP
            && $result['user'] instanceof User
            && $this->confirmations->proven($result['user'])
        ) {
            $this->setFlashMessage(__('auth.verify_already'), 'success');

            return Inertia::location(Hosts::application('/'));
        }

        // ⚠️ UNDER THE `email` KEY, NOT `token` — matching
        // `PasswordResetController::update()`'s own choice for the identical
        // situation: the problem is with a token, and the sentence is
        // reported under the same key that screen's failures already use, so
        // `AuthCard`'s one-error-string draw needs no branch to find it.
        $message = match ($result['outcome']) {
            EmailConfirmationOutcome::Expired => __('auth.verify_expired'),
            EmailConfirmationOutcome::Taken => __('auth.verify_taken'),
            EmailConfirmationOutcome::Unknown => __('auth.verify_unknown'),
            // ⚠️ BOTH A SPENT `CHANGE` LINK AND A SPENT SIGNUP LINK ON AN
            // ACCOUNT THAT IS SOMEHOW STILL UNPROVEN LAND HERE — the branch
            // above already answered the one `Consumed` case that means good
            // news; whatever reaches this line is a link that is genuinely
            // gone, which is what `verify_used` says.
            EmailConfirmationOutcome::Consumed => __('auth.verify_used'),
        };

        // ⚠️ A PROVEN, SIGNED-IN PERSON CANNOT BE SHOWN THIS SENTENCE ON
        // `/verify-email` — `show()`'s own guard above answers anybody in
        // that shape with `verify_already` and sends them on to the
        // application host before `$message` is ever read. Handing it
        // `withErrors()` below used to walk straight into that guard: a
        // proven person's CHANGE link answering `Taken`, `Consumed`
        // (`verify_used`) or `Expired` had its sentence aged out unrendered,
        // and the reader landed on the application host reading a
        // SUCCESS — "already confirmed, nothing left to do" — about a move
        // that never happened. Everybody who has ever confirmed an address
        // owns CHANGE links, so this is not a corner case; it is the
        // population the whole `Taken` outcome exists for.
        //
        // ⚠️ `Inertia::location()` ON EVERY CROSS-HOST ANSWER HERE. The button
        // is an Inertia `form.post`, an XHR: a bare 302 to the application
        // host would be followed by it and fail as cross-origin.
        $viewer = Auth::user();

        if ($viewer instanceof User && $this->confirmations->proven($viewer)) {
            $this->setFlashMessage($message, 'error');

            return Inertia::location(Hosts::application('/'));
        }

        return redirect()->route('verify-email')->withErrors(['email' => $message]);
    }

    /**
     * POST /verify-email/resend
     *
     * ⚠️ NOT THE SAME ANSWER WHETHER OR NOT THERE IS ANYTHING LEFT TO
     * CONFIRM — THIS DOCBLOCK USED TO CLAIM OTHERWISE, BY ANALOGY WITH
     * `PasswordResetController::send()`, AND THE ANALOGY DOES NOT HOLD. That
     * route answers a STRANGER who typed an address into a form nothing has
     * authenticated yet — "sent, maybe" is the only sentence that does not
     * hand a prober a working way to test which addresses have accounts.
     * This route is `auth`-only: the person asking IS the account, already
     * holding a session that proves it. Telling your own signed-in session
     * that its own address is already confirmed leaks nothing to anybody who
     * did not already know it, because nobody else is on the other end of
     * this request.
     *
     * ⚠️ AND THE SILENCE IT REPLACES WAS A LIE THAT COST A REAL USER A
     * SUPPORT ROUND-TRIP. Two production signups arrived through an
     * invitation: `markProven()` proved the address and retired the mailed
     * link before it was ever opened, the person opened it anyway and was
     * told the link was unknown, and pressed this exact button — which sent
     * nothing (the old `if (!proven)` guard below), said "Sent. Give it a
     * minute…" regardless, and left them watching an inbox that was never
     * going to receive anything. Saying `verify_already_resend` instead is
     * not a new leak; it is the same fact `show()` and `confirm()` now both
     * say out loud, told to the one person already holding the session that
     * makes it true.
     *
     * ⚠️ AND ON A PROVEN ACCOUNT IT ANSWERS THE WAY `show()` DOES, NOT WITH
     * `back()`. `VerifyEmail.tsx`'s resend button is an Inertia `form.post`;
     * `back()` sends its XHR to `/verify-email` itself, which `show()`'s own
     * guard above now refuses to render for a proven person — it would
     * **overwrite** the flash this action just set with `verify_already`
     * and bounce the reader on, leaving `verify_already_resend` dead copy in
     * every locale. `Inertia::location()`, matching `show()` and `confirm()`'s
     * own proven branches, so the return type widens to
     * `RedirectResponse|Response` the same way theirs already has to.
     *
     * @param Request $request
     * @return RedirectResponse|Response
     * @throws ValidationException
     */
    public function resend(Request $request): RedirectResponse|Response
    {
        $this->throttle($request);

        /** @var User $user */
        $user = $request->user();

        if ($this->confirmations->proven($user)) {
            $this->setFlashMessage(__('auth.verify_already_resend'), 'success');

            return Inertia::location(Hosts::application('/'));
        }

        $this->confirmations->send($user, EmailConfirmations::SIGNUP);

        return back()->with('status', __('auth.verify_resent'));
    }

    /**
     * Whole days since this account was created, in the reader's own zone —
     * `EmailConfirmations::daysLeft()`'s own rule, the other direction.
     * `EmailConfirmations` exposes no such method itself (it counts down to
     * the deadline, not up from creation), and the wall's own sentence needs
     * the second number, not the first — so it is built here, off the same
     * `HostClock` contract, rather than read off `now()->diffInDays()` against
     * a stored UTC stamp.
     *
     * @param User $user
     * @return int
     */
    private function daysSinceCreation(User $user): int
    {
        $id = (int) $user->getAuthIdentifier();

        // ⚠️ CALENDAR DAYS IN THE READER'S ZONE, THE SAME WAY
        // `EmailConfirmations::daysLeft()` counts them — floored to the start
        // of the day at both ends. Diffing two instants and calling the answer
        // a number of days is timezone-INVARIANT by construction: the same
        // moment in Auckland and in Los Angeles is the same moment, so the
        // subtraction cannot notice a zone and `HostClock` would be doing
        // nothing at all here. What a person means by "it has been 3 days" is
        // three of THEIR dates, which is what this counts.
        $zone = $this->clock->timezoneFor($id);

        $created = CarbonImmutable::parse($user->created_at)->setTimezone($zone)->startOfDay();
        $now = $this->clock->nowFor($id)->startOfDay();

        return max(0, (int) $created->diffInDays($now));
    }

    /**
     * ⚠️ ON THE USER ID, NOT THE IP — unlike registration's own throttle.
     * There IS an account here (this action is `auth`-only), and keying on
     * the IP would let one office behind one NAT exhaust a budget that is
     * meant to be personal: a resend somebody else asked for costs nothing to
     * anybody but the account it is for.
     *
     * @param Request $request
     * @return void
     * @throws ValidationException
     */
    private function throttle(Request $request): void
    {
        $key = self::RESEND_THROTTLE_KEY . $request->user()->getAuthIdentifier();

        if (RateLimiter::tooManyAttempts($key, 3)) {
            throw ValidationException::withMessages([
                'email' => __('auth.throttle', ['seconds' => RateLimiter::availableIn($key)]),
            ]);
        }

        RateLimiter::hit($key, 3600);
    }
}
