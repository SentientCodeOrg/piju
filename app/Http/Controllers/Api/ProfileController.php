<?php

namespace App\Http\Controllers\Api;

use App\Contracts\HostDirectory;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\CredentialRequest;
use App\Http\Requests\Api\ProfileUpdateRequest;
use App\Http\Controllers\ProfileController as WebProfileController;
use App\Models\User;
use App\Services\Admin\AvatarService;
use App\Services\Api\CommandFailed;
use App\Services\Api\DeviceTokens;
use App\Services\Api\ProfileWrite;
use App\Services\Auth\EmailConfirmations;
use App\Services\Auth\KnownDevices;
use App\Services\PersonInitials;
use App\Services\RailLayout;
use App\Services\RegionPreference;
use App\Services\SecurityMail;
use App\Services\Ai\AiConsent;
use App\Services\SuggestionsPreference;
use App\Services\TaskService;
use App\Services\TimezonePreference;
use App\Support\Locales;
use App\Support\Tenancy\DefaultWorkspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use RuntimeException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Who this phone is signed in as — `GET|PATCH /api/v1/profile`.
 *
 * ⚠️ THE APP DREW NO ACCOUNT ANYWHERE, WHICH IS THE GAP THIS CLOSES. A device
 * holds a bearer token and nothing else; More listed a workspace, a sync state
 * and an Unpair button, and never said WHOSE tasks were on the screen. On a
 * shared tablet, or on a phone somebody paired to a second account months ago,
 * that is the first question and there was nowhere to ask it.
 *
 * ⚠️ FOUR FIELDS ON THE WAY OUT AND TWO ON THE WAY IN, AND THE ASYMMETRY IS THE
 * POINT. What a phone should be able to CHANGE about an account is a narrow
 * list: a display name and a time zone carry no security weight and are the two
 * a handset is actually better placed to know than a desk is — a phone knows
 * which country it is in. The password, the address, the second factor, the
 * login handle and account deletion are not here and will not be: each is an
 * act that should cost a session and a second factor, which is exactly what a
 * long-lived device token is not. The app links out to the web for those, and
 * says so rather than offering a control that refuses.
 *
 * ⚠️ AND THE TIME ZONE IS THE ONE THAT MATTERS RATHER THAN THE ONE THAT IS
 * PRETTY. `users.timezone` is the answer to "whose day is it, for THIS person"
 * — see AGENTS.md's three-questions table — so it decides which tasks are late,
 * what "today" means on every group of My tasks, and when a reminder fires. A
 * reader who moves and cannot fix it from the device they carry is a reader
 * whose reminders are wrong until they next open a laptop.
 *
 * ⚠️ WRITING IS GATED ON `tasks:write` AND NOT ON A THIRD ABILITY. Abilities
 * are baked into a token when it is minted, so a new one would be absent from
 * every token already issued — every paired phone would lose a control it had
 * on the day it shipped, and re-pairing is the only way to get one back.
 * Reusing WRITE is compatible and strictly narrower than the account: a device
 * that may rewrite every task in every workspace may also fix the name on the
 * account those tasks belong to.
 *
 * @package App\Http\Controllers\Api
 */
class ProfileController extends Controller
{
    /**
     * GET /api/v1/profile
     *
     * @param Request $request
     * @param HostDirectory $directory
     * @param EmailConfirmations $confirmations
     * @return JsonResponse
     */
    public function show(Request $request, HostDirectory $directory, EmailConfirmations $confirmations): JsonResponse
    {
        return response()->json([
            'success' => true,
            'profile' => $this->drawn((int) $request->user()->getAuthIdentifier(), $directory, $confirmations),
        ]);
    }

    /**
     * PATCH /api/v1/profile
     *
     * ⚠️ ABSENT AND NULL ARE DIFFERENT CLAIMS HERE TOO, exactly as they are in
     * a command's `base` map. An absent `timezone` leaves whatever is set; an
     * explicit null is "follow the instance's own", which is a choice a reader
     * can make and cannot express any other way.
     *
     * ⚠️ AND ONE OF THE FIELDS IS NOT A COLUMN. `timezone_auto` is the standing
     * "follow my device" preference ({@see TimezonePreference}), a row in
     * `preferences` rather than anything on `users` — which is why it is
     * written beside `$wanted` instead of inside it, and why it is absent from
     * the profile this answers with. A phone can set it; reading it back is
     * the web's screen, for now.
     *
     * ⚠️ THE WRITE ITSELF IS {@see ProfileWrite::apply()}, shared with the
     * `profile.preferences` command — the reasoning above and the zone re-arm
     * moved there with it.
     *
     * @param ProfileUpdateRequest $request
     * @param HostDirectory $directory
     * @param EmailConfirmations $confirmations
     * @return JsonResponse
     */
    public function update(ProfileUpdateRequest $request, HostDirectory $directory, EmailConfirmations $confirmations): JsonResponse
    {
        $id = (int) $request->user()->getAuthIdentifier();

        ProfileWrite::apply($id, $request->validated());

        return response()->json([
            'success' => true,
            'profile' => $this->drawn($id, $directory, $confirmations),
        ]);
    }

    /**
     * POST /api/v1/profile/password
     *
     * ⚠️ THIS WAS REFUSED ON PRINCIPLE AND THE PRINCIPLE WAS INCOMPLETE. The
     * argument against it — a device token is a long-lived credential, so an
     * act that should cost a session and a second factor must not ride on one —
     * is right about the TOKEN and says nothing about the password. Asking for
     * the current one puts knowledge back in the path: a stolen handset has the
     * token and not the password, and somebody who has both can already do this
     * from any browser. What the API must never do is let the token ALONE
     * change what the token is worth.
     *
     * ⚠️ SO AN ACCOUNT WITH NO PASSWORD CANNOT SET ONE FROM HERE. There is no
     * knowledge to ask for, and a token that could mint a password would be
     * minting a credential stronger than itself — with the address route one
     * step behind it, that is the whole account. `CredentialRequest` answers
     * 403 with a sentence that names the web, where a second factor can be
     * asked for. The first version of this route allowed it, and a review found
     * the takeover before a tester did.
     *
     * ⚠️ EVERY OTHER DEVICE AND SESSION GOES WITH IT, which is the web's rule
     * and the reason this is worth having on a phone at all. Changing a
     * password is what somebody does when they think another person has one;
     * leaving a paired tablet, a browser session and a trusted device behind
     * would leave exactly what they were trying to undo. The calling token
     * survives, or the reward for changing a password on a phone is being
     * signed out of it.
     *
     * ⚠️ AND `password_hash`, NEVER `password`. Both columns exist — the second
     * is the framework's, nullable for somebody who arrived over SSO — and
     * writing the wrong one produces an account that reports a changed password
     * and can still only be signed into with the old one.
     *
     * @param CredentialRequest $request
     * @param HostDirectory $directory
     * @param DeviceTokens $tokens
     * @param KnownDevices $devices
     * @param SecurityMail $notices
     * @param EmailConfirmations $confirmations
     * @return JsonResponse
     */
    public function password(
        CredentialRequest $request,
        HostDirectory $directory,
        DeviceTokens $tokens,
        KnownDevices $devices,
        SecurityMail $notices,
        EmailConfirmations $confirmations
    ): JsonResponse {
        /** @var User $user */
        $user = $request->user();
        $id = (int) $user->getAuthIdentifier();

        // The row as it was, for the notice — see email() below. `$set` is
        // false by construction: CredentialRequest refuses an account with no
        // password before this method runs.
        $before = clone $user;

        $user->forceFill(['password_hash' => Hash::make((string) $request->validated('password'))])->save();

        $keep = (int) ($request->user()->currentAccessToken()->id ?? 0);
        $tokens->revokeOthers($user, $keep);
        $this->forgetSessions($id);

        // ⚠️ AND EVERY TRUSTED BROWSER STOPS BEING ONE. A session is undone
        // above; a trusted device outlives it, and what it grants is a SKIP of
        // the second factor — so somebody holding the old password and a
        // trusted browser would answer the new password and no challenge.
        $devices->untrustAll($id);

        // ⚠️ AND EVERY LIVE ADDRESS CHANGE GOES WITH IT — the same
        // account-takeover close as the web's own `ProfileController::
        // password()`. A device token that changes the password is exactly as
        // capable of leaving a stale pending `change` row alive to a takeover
        // as a browser session is.
        $confirmations->cancel($user, EmailConfirmations::CHANGE);

        $directory->flush();

        // After everything else; queueing never throws and the answer is not
        // read, for the reason email() gives.
        $notices->passwordChanged($before, (string) ($before->password_hash ?? '') === '');

        return response()->json([
            'success' => true,
            'profile' => $this->drawn($id, $directory, $confirmations),
        ]);
    }

    /**
     * POST /api/v1/profile/email
     *
     * ⚠️ BEHIND THE CURRENT PASSWORD, THOUGH THE WEB'S OWN FORM IS NOT. Whoever
     * holds the mailbox can take the account through a password reset, so this
     * is the takeover vector rather than a field of the profile — and what the
     * web relies on instead is a session minted minutes ago behind a second
     * factor, which a token minted months ago is not.
     *
     * ⚠️ AND WITH NO PASSWORD TO CHECK, THIS IS REFUSED OUTRIGHT — see
     * `CredentialRequest::authorize()`. An account that signs in with Google
     * changes its address on the web, behind the second factor.
     *
     * ⚠️ IT NO LONGER WRITES `users.email` AT ALL, AND SO `email_verified_at`
     * IS NOT TOUCHED EITHER — plan §3.5. This route used to move the address
     * straight onto the row and clear that column in the same write, on the
     * theory that the address was already gone; it is not, any more. Instead
     * {@see EmailConfirmations::send()} mints a `change` row and mails the
     * NEW address, and both columns only move when that link is opened —
     * {@see EmailConfirmations::consume()}. Until then this token keeps
     * signing in with the address it already had, whose own proof survives
     * untouched, because nothing about it has changed yet.
     *
     * ⚠️ AND THAT CLOSES THE HOLE THIS DOCBLOCK USED TO NAME. It used to
     * read: `SocialSignIn::firstArrival()` matches an account by
     * `users.email` alone, so a person who set their address to one they do
     * not hold was found by that mailbox's real owner on their first Google
     * arrival — and closing it needed the new address PROVED before the
     * column moved, "which is a flow this product does not have." It has one
     * now: an address typed here can no longer reach `users.email` unproved,
     * from either door, because neither writes it any more.
     *
     * ⚠️ AND OTHER DEVICES ARE **NOT** REVOKED HERE. A password change is a
     * reaction to a suspected compromise; correcting a typo in an address is
     * not, and signing every device out over it would train people not to fix
     * it.
     *
     * ⚠️ AND THE ADDRESS BEING LEFT IS STILL TOLD, unconditionally, exactly
     * as the web form's own save does — see that method's ⚠️ on why
     * {@see SecurityMail}'s current wording is not rewritten here to match.
     * Suppressing this mail is exactly what somebody sitting on a stolen
     * device token would want, so it goes out the moment the change is asked
     * for, whether or not the new address is ever confirmed.
     *
     * ⚠️ AND A REQUEST FOR THE ADDRESS ALREADY ON THE ACCOUNT SENDS NOTHING.
     * `SecurityMail::isMove()` is the one rule this route and the web's save
     * both ask; answering `false` means there is nothing to prove and nobody
     * to warn, so nothing is queued for it.
     *
     * @param CredentialRequest $request
     * @param HostDirectory $directory
     * @param SecurityMail $notices
     * @param EmailConfirmations $confirmations
     * @return JsonResponse
     */
    public function email(
        CredentialRequest $request,
        HostDirectory $directory,
        SecurityMail $notices,
        EmailConfirmations $confirmations
    ): JsonResponse {
        /** @var User $user */
        $user = $request->user();
        $id = (int) $user->getAuthIdentifier();
        $wanted = (string) $request->validated('email');

        // ⚠️ THE SAME BUDGET THE RESEND SPENDS, AND THE WEB'S SAVE BEFORE IT.
        // Asking to move the address IS what sends the mail, so a door that
        // only limited the resend would be a mail cannon with one extra field
        // in the body — and a person who has spent the budget on the web must
        // not get a fresh one by switching to the phone, which is the whole
        // reason the key is a constant on one controller rather than a literal
        // in three.
        $this->throttleEmailChange($id);

        // ⚠️ THE ROW AS IT WAS, TAKEN BEFORE THE WRITE. A model's attributes
        // are a plain array, so `clone` copies them by value. The notice reads
        // this person's name, language and clock off it rather than off the
        // database, because on the web those three ride the same form as the
        // address — see the note on `ProfileController::update()`.
        $before = clone $user;

        if (SecurityMail::isMove($before->email, $wanted)) {
            // Mails the NEW address a link; `issue()` retires any earlier
            // `change` row first, so asking twice replaces the pending row
            // rather than piling links up.
            $confirmations->send($user, EmailConfirmations::CHANGE, $wanted);

            $notices->addressChanged($before, $wanted);
        }

        return response()->json([
            'success' => true,
            'profile' => $this->drawn($id, $directory, $confirmations),
        ]);
    }

    /**
     * POST /api/v1/profile/confirmation/resend
     *
     * ⚠️ THE PARITY MOVE THIS ROUTE EXISTS FOR — see
     * `App\Http\Middleware\RequireConfirmedEmailForApi`'s own docblock. That
     * middleware leaves this route open while a token is walled, exactly as
     * `RequireConfirmedEmail` leaves the web's `account/profile/email/resend`
     * open, so a phone that finds itself stuck for want of one resend has the
     * same way out a browser does.
     *
     * ⚠️ AND IT IS THE **ONLY** WAY BACK FOR THE KIND OF LINK THAT ACTUALLY
     * WALLS AN ACCOUNT — a review finding. The wall fires on the SIGNUP
     * address never being proven; a `CHANGE` row only exists for an account
     * that has separately asked to move somewhere else. Before this fix the
     * body below only ever resent a `CHANGE` row, so a walled account with no
     * pending change — which is the ordinary case: a signup whose mail was
     * lost or landed in spam — found `pending()` empty, sent nothing, and
     * still answered `success: true`. Re-posting the SAME address through
     * `email()` did not help either: `SecurityMail::isMove()` answers `false`
     * for a request that names the address already on the account, so that
     * route sends nothing too. A phone whose address was typed CORRECTLY at
     * signup had no button anywhere that would ever re-mail it.
     *
     * ⚠️ SO THIS PICKS ONE OF TWO THINGS TO RESEND, IN THIS ORDER:
     *   1. A pending `CHANGE`, if one exists — mirrors the body this route
     *      always had, and takes priority because a change in flight means
     *      the SIGNUP address already stopped being the one this person is
     *      waiting to prove.
     *   2. Otherwise, the `SIGNUP` link, if the account has not yet proven
     *      its address — `EmailConfirmations::send($user, EmailConfirmations::SIGNUP)`,
     *      the same call `EmailConfirmationController::resend()` makes for
     *      the web's `/verify-email` screen, copied rather than reused for
     *      the same "different envelope shape" reason {@see send()} below
     *      already gives for the `CHANGE` case.
     * An already-proven account with nothing pending matches neither branch
     * and sends nothing — see the next paragraph for why that must not cost
     * anything either.
     *
     * ⚠️ THE SAME `send()`, CALLED AGAIN — copied from
     * `App\Http\Controllers\ProfileController::resendEmailChange()` rather
     * than reused from it: that method answers a redirect or the settings
     * panel's own JSON shape, neither of which is this controller's `profile`
     * envelope, and a shared body would need a shape both callers agree on
     * where none currently exists. Resending is not a distinct act in
     * {@see EmailConfirmations} — a fresh link for the same pending address is
     * exactly what asking for the SAME change again produces.
     *
     * ⚠️ NOTHING TO RESEND IS NOT A REFUSAL, for the same reason the web's
     * version gives: a stale client, a double tap, or a link already opened
     * from this same person's browser can all land here with no live row, and
     * the honest answer is a profile that still says nothing is pending, not
     * an error about it.
     *
     * ⚠️ THROTTLED ONLY WHEN SOMETHING IS ACTUALLY QUEUED — NOT BEFORE THE
     * DECISION OF WHAT TO SEND, WHICH IS A CHANGE FROM WHAT THIS METHOD USED
     * TO DO. `RegisterController::throttle()`'s "hit the limiter before
     * anything else runs" rule is about a caller who has not yet proven who
     * they are: PROBING whether an address has an account, where the counter
     * must move even on a well-formed guess that turns out wrong, or the
     * budget only ever meters requests that were going to succeed anyway.
     * That does not describe this caller — `auth:sanctum` already put a
     * specific account behind `$request->user()`, so there is no identity
     * left to probe, and charging a click that mails nobody buys nothing but
     * locking the real resend, or the web's own address field
     * ({@see \App\Http\Controllers\ProfileController::EMAIL_CHANGE_THROTTLE_KEY}
     * is the same budget), for an hour. See {@see throttleEmailChange()} for
     * the budget itself.
     *
     * @param Request $request
     * @param HostDirectory $directory
     * @param EmailConfirmations $confirmations
     * @return JsonResponse
     */
    public function resendEmailChange(
        Request $request,
        HostDirectory $directory,
        EmailConfirmations $confirmations
    ): JsonResponse {
        /** @var User $user */
        $user = $request->user();
        $id = (int) $user->getAuthIdentifier();

        $pending = $confirmations->pending($user, EmailConfirmations::CHANGE);

        if ($pending !== null) {
            $this->throttleEmailChange($id);
            $confirmations->send($user, EmailConfirmations::CHANGE, $pending->email);
        } elseif (!$confirmations->proven($user) && (string) $user->email !== '') {
            $this->throttleEmailChange($id);
            $confirmations->send($user, EmailConfirmations::SIGNUP);
        }

        return response()->json([
            'success' => true,
            'profile' => $this->drawn($id, $directory, $confirmations),
        ]);
    }

    /**
     * POST /api/v1/profile/confirmation/cancel
     *
     * ⚠️ THE OTHER HALF OF THE SAME PAIR, AND THE OTHER HALF OF THE SAME
     * PARITY MOVE — see {@see resendEmailChange()}'s own docblock and
     * `App\Http\Controllers\ProfileController::cancelEmailChange()`, which
     * this mirrors. `EmailConfirmations::cancel()` is the one place a pending
     * row is retired without proving anything, so a controller writing
     * `consumed_at` by hand is not repeated here either.
     *
     * ⚠️ NOTHING TO CANCEL IS SILENT, THE SAME ANSWER `resendEmailChange()`
     * GIVES A STALE CALLER. There is no sentence to speak either way — a
     * phone reads `profile.pendingEmail`, which is already null in both
     * cases, and draws its own words for what happened.
     *
     * ⚠️ NOT THROTTLED. Nothing here mints a mail; retiring a row that may
     * already be retired is idempotent by construction, so there is no
     * budget for a replay to spend.
     *
     * @param Request $request
     * @param HostDirectory $directory
     * @param EmailConfirmations $confirmations
     * @return JsonResponse
     */
    public function cancelEmailChange(
        Request $request,
        HostDirectory $directory,
        EmailConfirmations $confirmations
    ): JsonResponse {
        /** @var User $user */
        $user = $request->user();
        $id = (int) $user->getAuthIdentifier();

        $confirmations->cancel($user, EmailConfirmations::CHANGE);

        return response()->json([
            'success' => true,
            'profile' => $this->drawn($id, $directory, $confirmations),
        ]);
    }

    /**
     * Every browser session this person has, gone.
     *
     * ⚠️ THE API HAS NO SESSION TO KEEP, which is the one difference from the
     * web's version of this: there is no id to exclude, so all of them go.
     *
     * @param int $userId
     * @return void
     */
    private function forgetSessions(int $userId): void
    {
        if (config('session.driver') !== 'database') {
            return;
        }

        DB::table((string) config('session.table', 'sessions'))
            ->where('user_id', $userId)
            ->delete();
    }

    /**
     * The same budget {@see WebProfileController::throttleEmailChange()}
     * shares between its own address field and its own resend button, spent
     * again here rather than opened a second time.
     *
     * ⚠️ THE SAME KEY, READ OFF `WebProfileController::EMAIL_CHANGE_THROTTLE_KEY`
     * RATHER THAN RESTATED. A phone and a browser are two doors onto the
     * same mail; a second literal here would agree with the web's today and
     * silently stop agreeing the day one of the two strings changes, and
     * whoever changed it would have no reason to look at this file at all.
     *
     * ⚠️ `CommandFailed`, NOT A HAND-BUILT `response()->json(...)`. Thrown
     * uncaught, `bootstrap/app.php`'s own exception handler renders it in the
     * house shape — `{success, error: {code, message, http_status}}` — for
     * any `api/*` or JSON request, the same route `App\Services\Api\DeviceTokens
     * ::mint()` already takes for `device_limit_reached`. Building the
     * envelope by hand here would be a second, easily-drifting copy of a
     * shape the framework is already wired to produce from this one class.
     *
     * @param int $userId
     * @return void
     * @throws CommandFailed 429 when this budget is spent for the hour.
     */
    private function throttleEmailChange(int $userId): void
    {
        $key = WebProfileController::EMAIL_CHANGE_THROTTLE_KEY . $userId;

        if (RateLimiter::tooManyAttempts($key, 3)) {
            throw new CommandFailed(429, 'email_change_throttled', __('auth.throttle', [
                'seconds' => RateLimiter::availableIn($key),
            ]));
        }

        RateLimiter::hit($key, 3600);
    }

    /**
     * GET /api/v1/profile/photo — the reader's own picture, as bytes.
     *
     * ⚠️ THE PHOTO EXISTED AND NO TOKEN COULD REACH IT, WHICH IS WHY THIS ROUTE
     * IS HERE RATHER THAN A URL IN THE PAYLOAD. `/account/profile/avatar/{user}`
     * is inside `routes/app.php`'s `auth` group — the SESSION guard — so a
     * phone holding a bearer token gets the sign-in page where it expected a
     * JPEG, and an address every device fails to load is worse than the
     * initials it would have replaced. That was written down as the reason
     * there was no avatar on this endpoint; the answer is a route the token can
     * actually use.
     *
     * ⚠️ IT SERVES THE CALLER'S OWN FACE AND TAKES NO ID. The web's route takes
     * one because a face appears beside every assignee on every board there;
     * this client draws initials for colleagues, so an id parameter would be a
     * way to walk the user table for photographs and buy nothing. When faces on
     * cards arrive, the id belongs on `/v1/people`'s terms — everybody that
     * directory already names — and not on this route.
     *
     * ⚠️ `setPrivate()`, NOT A HEADER ARRAY, and the web's own route carries the
     * measurement: `response()->file($file, ['Cache-Control' => …])` builds a
     * BinaryFileResponse that calls `setPublic()` AFTER the headers handed to
     * it, so the comment says private and the wire says public. A face is not
     * something to leave in a shared proxy.
     *
     * @param Request $request
     * @param AvatarService $avatars
     * @return BinaryFileResponse
     */
    public function photo(Request $request, AvatarService $avatars): BinaryFileResponse
    {
        $file = $avatars->fileFor((int) $request->user()->getAuthIdentifier());

        if ($file === null || !is_file($file)) {
            abort(404);
        }

        return response()->file($file)->setPrivate()->setMaxAge(604800);
    }

    /**
     * POST /api/v1/profile/photo — replace it, from the camera roll.
     *
     * ⚠️ THE ONE ACCOUNT WRITE ON THIS CONTROLLER THAT IS NOT A STRING, and it
     * is here for the reason the attachment route is: a photograph cannot ride
     * inside the JSON command envelope without base64, and a phone is where the
     * picture already is. Everything the class docblock refuses — the password,
     * the address, the second factor — stays refused; a display picture is the
     * same weight as a display name.
     *
     * ⚠️ THE FIELD IS `file`, NOT `avatar`, and it matches the attachment
     * endpoint rather than the web form. The client has ONE multipart uploader
     * — `deviceUploader` in `piju-mobile:src/ui/platform.ts` — which appends
     * `file`; a second field name would mean a second uploader, and the reason
     * that port exists at all is that React Native's `FormData` is not the
     * web's.
     *
     * ⚠️ THE SIZE IS CHECKED HERE AND AGAIN IN THE SERVICE. This one produces
     * the message; that one is the rule — it re-encodes through GD and refuses
     * anything that will not decode, whatever the extension claims. A phone
     * uploads whatever the picker handed it, so the second check is the one
     * that matters.
     *
     * @param Request $request
     * @param AvatarService $avatars
     * @param HostDirectory $directory
     * @param EmailConfirmations $confirmations
     * @return JsonResponse
     */
    public function storePhoto(
        Request $request,
        AvatarService $avatars,
        HostDirectory $directory,
        EmailConfirmations $confirmations
    ): JsonResponse {
        $request->validate([
            'file' => ['required', 'file', 'max:' . (int) (AvatarService::MAX_BYTES / 1024)],
        ]);

        $id = (int) $request->user()->getAuthIdentifier();

        try {
            $avatars->store($request->file('file'), $id);
        } catch (RuntimeException $e) {
            // ⚠️ THE SERVICE'S OWN MESSAGE IS NOT PASSED ON. It is written for
            // the web form, where it appears under the file field of the page
            // that produced it; this answers a client that shows what it is
            // given, and the API's refusals are one translated sentence each —
            // the same shape `attachment_refused` has one route over.
            return response()->json(['success' => false, 'error' => __('api.photo_refused')], 422);
        }

        $directory->flush();

        return response()->json([
            'success' => true,
            'profile' => $this->drawn($id, $directory, $confirmations),
        ]);
    }

    /**
     * What this endpoint promises.
     *
     * ⚠️ `has_photo` RATHER THAN A URL. The address is one route and never
     * changes, so sending it on every read would be a constant the client can
     * hold itself; what a client cannot know is whether asking for it will
     * 404 — and a picture element that flashes a broken frame before falling
     * back to initials is exactly what this avoids.
     *
     * ⚠️ AND `username` IS SHOWN BECAUSE IT IS WHAT COLLEAGUES TYPE TO INVITE
     * SOMEBODY BY HANDLE — {@see \App\Services\WorkspaceRoster} matches it
     * beside the address. A mention no longer reads it at all, `<@id>` never
     * `@handle` (see `mention-contract.md`), but somebody being invited still
     * has to be told what to type, which nothing else in the app said. Null for an
     * account that has never set one, and the app draws nothing rather than
     * an empty label.
     *
     * @param int $id
     * @param HostDirectory $directory
     * @param EmailConfirmations $confirmations
     * @return array<string, mixed>
     */
    private function drawn(int $id, HostDirectory $directory, EmailConfirmations $confirmations): array
    {
        $person = $directory->user($id) ?? ['name' => '', 'email' => ''];
        $name = (string) ($person['name'] ?? '');

        // One read for the columns below, rather than one apiece. `id` is
        // listed explicitly — `EmailConfirmations::pending()` below reads
        // `getAuthIdentifier()`, which a model built from a `first([...])`
        // that never selected the key would answer with `null` for.
        $row = User::query()->whereKey($id)->first([
            'id', 'timezone', 'username', 'avatar_path', 'created_at', 'language_preference', 'password_hash',
        ]);

        $pending = $row !== null ? $confirmations->pending($row, EmailConfirmations::CHANGE) : null;

        return [
            'id' => $id,
            'name' => $name,
            'initials' => PersonInitials::of($name),
            // ⚠️ THE ADDRESS IS SHOWN AND NEVER WRITTEN. It is how somebody
            // tells one account from another on a phone they have paired twice,
            // which is the whole reason this endpoint exists — and changing it
            // is a security act that belongs behind a session.
            'email' => (string) ($person['email'] ?? ''),
            // ⚠️ THE ONE FACT `email` ABOVE DOES NOT SAY — a change asked for
            // through `email()` below (or through the web) does not move this
            // column until the link is opened, so a phone that only read
            // `email` would answer "success" with the OLD address and no way
            // to tell the reader a change is waiting on their new mailbox.
            // `null` is "nothing pending"; no `lang/` key is spent on the
            // sentence because the phone builds its own words for it.
            'pendingEmail' => $pending === null ? null : [
                'email' => (string) $pending->email,
                'pending' => true,
            ],
            // Null means "follow the instance's own", which is what
            // `piju.timezone` answers for somebody who has never chosen.
            'timezone' => $row?->timezone,
            // ⚠️ THE SWITCH BESIDE THE COLUMN, AND SPELLED THE WAY THE PATCH
            // ACCEPTS IT. `timezone_auto` is what `update()` above reads, so a
            // client sets and reads back one name; the camelCase neighbours
            // here are older and not worth breaking a compiled client over.
            // Until this shipped a phone could TURN THE SWITCH ON and never
            // see its state — the one setting on this endpoint that was
            // writable and unreadable.
            //
            // ⚠️ NOT A COLUMN ON `users`, so it is not in the `first([...])`
            // above: it is a per-person row in `preferences`
            // ({@see \App\Services\TimezonePreference}), and reading it costs
            // one indexed lookup on this endpoint. Worth naming rather than
            // hiding, since every other value here came out of the one row
            // read deliberately taken above.
            'timezone_auto' => app(TimezonePreference::class)->isAuto($id),
            'quick_add_suggestions' => app(SuggestionsPreference::class)->isOn($id),
            // ⚠️ ADDITIVE: whether this person has allowed Anthropic to read their text
            // (`DELETE /api/v1/ai-consent` takes it back). An older client ignores the key.
            'ai_consent' => AiConsent::given($id),
            // ⚠️ ADDITIVE, 2026-10-12: how the person arranged the rail, `{order, more}`,
            // or null for the default. An older client ignores the key.
            'rail_layout' => RailLayout::forUser($id),
            // ⚠️ ADDITIVE, LIKE `timezone_auto` ABOVE —
            // dev-docs/2026-09-25-week-start-and-time-format.md §7 P1.
            // `week_start` and `time_format` are the stored choices
            // (`auto|24h|12h` for the second — `auto` is a real answer this
            // round-trips, not the clock it resolves to); `clock` is the
            // RESOLVED `24h|12h` a phone that has not re-implemented
            // `resolveClock()` yet can use directly.
            'week_start' => app(RegionPreference::class)->forUser($id)['week_start'],
            'time_format' => app(RegionPreference::class)->forUser($id)['time_format'],
            'clock' => app(RegionPreference::class)->clock($id),
            'username' => $row?->username,
            // Null is "whatever the browser or the instance says", which is
            // what `SetUserLocale` falls through to for somebody who never
            // chose — a real answer, not a missing one.
            'language' => $row?->language_preference,
            'has_photo' => ($row?->avatar_path ?? null) !== null,
            // ⚠️ WHETHER THERE IS ONE, SO THE SCREEN CAN SAY "SET" OR "CHANGE"
            // AND KNOW WHETHER TO ASK FOR THE CURRENT ONE. Somebody who
            // arrived over Google has none, and asking them for it would leave
            // them unable to add one at all.
            'has_password' => (string) ($row?->password_hash ?? '') !== '',
            // ⚠️ THE ACCOUNT'S AGE, NOT THE WORKSPACE'S. `users.created_at` is
            // when this person arrived, which is the fact a profile page is
            // asked for; a workspace they joined last week would say something
            // else and answer a question nobody asked.
            'since' => $row?->created_at?->toIso8601String(),
            // ⚠️ THE LIST TRAVELS WITH THE CHOICE, exactly as the accents do on
            // `/v1/appearance`. `Locales::shipped()` is what the PATCH will
            // accept, and a client that hard-coded three tags would offer a
            // fourth language nothing accepts — or miss one the day it ships.
            'languages' => Locales::shipped(),
            // ⚠️ RESOLVED, NOT THE RAW COLUMN — the same rule
            // `SetApiActionLocale` and the activity feed's sync scope use
            // ({@see \App\Support\Locales::forPerson()}), so a reader who has
            // chosen nothing answers with their workspace's language, not
            // `en`. `language` above stays the unresolved preference; the
            // phone reads that.
            'locale' => Locales::forPerson($row?->language_preference, DefaultWorkspace::for($id)),
            'language_names' => array_combine(
                Locales::shipped(),
                array_map(Locales::name(...), Locales::shipped())
            ),
        ];
    }
}
