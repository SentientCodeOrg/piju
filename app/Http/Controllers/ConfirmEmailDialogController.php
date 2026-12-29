<?php

/**
 * The two writes behind the "Confirm your email address" DIALOG — the surface
 * the banner's button opens over whatever page the reader is already on,
 * instead of sending them to `/verify-email` on the sign-in host.
 *
 * ⚠️ ON THE APPLICATION HOST, AND THAT IS THE WHOLE REASON THIS CLASS EXISTS.
 * `App\Http\Controllers\Auth\EmailConfirmationController` already answers the
 * same two errands, but it is served from the SIGN-IN host: `verify-email` is
 * on `config('piju.auth_paths')`, so a `fetch` from a product page would be
 * cross-origin, and `RouteByHost` would answer it with a 307 to the other name
 * long before any controller ran. A dialog that cannot reach its own actions
 * is a dialog that redirects, which is exactly what it was built to stop.
 *
 * ⚠️ THE BUDGET A WRITE SPENDS IS DECIDED BY WHICH MAILBOX IT DIALS, NOT BY
 * WHICH BUTTON WAS PRESSED. Mailing the account's OWN address is the signup
 * errand and hits `verify-email-resend|{id}`, the key
 * `EmailConfirmationController::throttle()` uses, because two doors onto one
 * mailbox with a budget each is one budget twice the size. Mailing an address
 * the READER NAMED is the address-change errand and hits
 * `account-email-change|{id}`, the key `ProfileController::throttleEmailChange()`
 * and `Api\ProfileController::resendEmailChange()` both use for the same
 * reason. Three an hour each, counted once, whichever door was used.
 *
 * ⚠️ AND THAT IS WHY `resend()` READS THE PENDING ROW BEFORE IT THROTTLES.
 * With a `change` row in flight this dialog's "Send another link" mails the
 * PENDING address — a reader-named mailbox — so charging it to the signup key
 * would have opened a second budget for it: three mails through
 * `/account/profile/email/resend` plus three more through this door, six an
 * hour to an address a stolen session could name.
 *
 * ⚠️ NEITHER ACTION EVER REDIRECTS — NOT ON A SAVE AND NOT ON A REFUSAL. A
 * save answers through
 * {@see \App\Http\Controllers\Concerns\AnswersSettingsPanel::settingsSaved()},
 * whose own docblock states the rule this depends on: `fetch` follows a 302
 * silently, and the GET it lands on consumes the flash on the way past — so
 * the reader would be told nothing at all about a write that did land. The
 * dialog's transport is `web/write.ts`'s `saved()`, which sends that trait's
 * own `X-Tasks-Panel` header and reads back `{ok, message, status}`.
 *
 * ⚠️ AND A REFUSAL ANSWERS THE SAME WAY, WHICH `$request->validate()` DOES NOT
 * DO ON ITS OWN. Laravel raises a 422 only for a request that `expectsJson()`
 * — an `Accept` or an `X-Requested-With` header — and redirects back with the
 * errors in the session otherwise. The transport does send both, so the common
 * path was never wrong; but "the panel header is present" is this controller's
 * own definition of the dialog's transport, and leaving a refusal's shape to a
 * DIFFERENT header is a second thing to keep in step. {@see answering()} makes
 * the guarantee whole: every `ValidationException` these two raise — the
 * field's own rules and both throttles alike — comes back as the 422 envelope
 * the dialog reads.
 *
 * ⚠️ AND BOTH ANSWER WITH A FRESH `dialog` BLOB BESIDE THE MESSAGE. The
 * dialog does not refetch itself, and a resend or a change moves exactly the
 * fact it draws — which mailbox the link went to. Handing back
 * {@see \App\Services\Auth\ConfirmEmailDialog::props()} is the only way that
 * truth reaches the surface the reader is looking at; it is `null` for an
 * account that proved itself in the meantime, which is what tells the dialog
 * to close.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Auth\EmailConfirmationController;
use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Models\User;
use App\Services\Auth\ConfirmEmailDialog;
use App\Services\Auth\EmailConfirmations;
use App\Services\SecurityMail;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class ConfirmEmailDialogController extends Controller
{
    use AnswersSettingsPanel;

    public function __construct(
        private readonly EmailConfirmations $confirmations,
        private readonly ConfirmEmailDialog $dialog,
    ) {
    }

    /**
     * POST /account/confirm-email/resend
     *
     * ⚠️ A PROVEN ACCOUNT IS TOLD SO, NOT ANSWERED WITH SILENCE — the same
     * decision `EmailConfirmationController::resend()`'s own docblock argues
     * at length, and for the same reason: this route is `auth`-only, so the
     * person asking IS the account, and telling your own signed-in session
     * that its own address is already confirmed leaks nothing to anybody who
     * was not already holding it. The `dialog` blob comes back `null` in that
     * case, which is what closes the surface.
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     * @throws ValidationException
     */
    public function resend(Request $request): RedirectResponse|JsonResponse
    {
        return $this->answering($request, function () use ($request): RedirectResponse|JsonResponse {
            /** @var User $user */
            $user = $request->user();

            // ⚠️ THE PENDING CHANGE IS WHAT GETS RESENT WHEN THERE IS ONE, NOT
            // THE SIGNUP LINK. The dialog names the pending address in its own
            // sentence ({@see ConfirmEmailDialog::props()}), so a button under
            // that sentence reading "Send another link" has to mean the link to
            // THAT mailbox — sending the signup link instead would mail an
            // address the reader was not just told about.
            //
            // ⚠️ AND IT IS READ BEFORE THE LIMITER IS HIT, WHICH IS THE WHOLE
            // POINT OF THE ORDER — see the class docblock. Which mailbox this
            // dials decides which budget it may spend, so the guard cannot be
            // chosen until the row has been read. A read ahead of the throttle
            // is the shape `Api\ProfileController::resendEmailChange()` already
            // uses; what must never come first is a WRITE.
            $pending = $this->confirmations->pending($user, EmailConfirmations::CHANGE);

            if ($pending === null) {
                $this->throttleResend((int) $user->getAuthIdentifier());
            } else {
                $this->throttleChange((int) $user->getAuthIdentifier());
            }

            if ($this->confirmations->proven($user)) {
                $this->setFlashMessage(__('auth.verify_already_resend'), 'success');

                return $this->answer($request);
            }

            if ($pending === null) {
                $this->confirmations->send($user, EmailConfirmations::SIGNUP);
            } else {
                $this->confirmations->send($user, EmailConfirmations::CHANGE, (string) $pending->email);
            }

            $this->setFlashMessage(__('auth.verify_resent'), 'success');

            return $this->answer($request);
        });
    }

    /**
     * POST /account/confirm-email/address
     *
     * The escape hatch for whoever typed the wrong address at signup, answered
     * where they are rather than on `/account/profile`.
     *
     * ⚠️ IT WRITES NOTHING TO `users.email`, EXACTLY AS THE ADDRESS TAB DOES
     * NOT — {@see ProfileController::update()}'s own ⚠️. The typed address
     * becomes a `change` row and a link; the account keeps the address it has
     * until that link is opened, which is what stops a stolen session from
     * moving an account to a mailbox its owner cannot read.
     *
     * ⚠️ TYPING THE ADDRESS THE ACCOUNT ALREADY HAS IS NOT A NO-OP AND NOT AN
     * ERROR — it is the way BACK. A reader who asked for a change and thought
     * better of it has no cancel button on this surface by design (the field
     * is the one control, and two ways to undo one thing is a surface with a
     * seam in it): typing their own address retires the pending row and sends
     * the signup link again, which is the same end state cancelling would
     * have reached.
     *
     * @param Request $request
     * @param SecurityMail $notices
     * @return RedirectResponse|JsonResponse
     * @throws ValidationException
     */
    public function address(Request $request, SecurityMail $notices): RedirectResponse|JsonResponse
    {
        return $this->answering($request, function () use ($request, $notices): RedirectResponse|JsonResponse {
            /** @var User $user */
            $user = $request->user();

            // ⚠️ A PROVEN ACCOUNT IS REFUSED HERE, THE WAY `resend()` REFUSES
            // ONE. Without this, a dialog left open while the address was
            // confirmed somewhere else could still retire a legitimate pending
            // change (the way-back branch below) or start a fresh one and mail
            // two messages — and then `answer()` would hand back a `null`
            // dialog, which the browser reads as "nothing left to do". The
            // reader would be told the errand was over while a live `change`
            // row sat in the table. `verify_already_resend` is the same
            // sentence `resend()` answers with, and it is the true one: there
            // was nothing to send.
            if ($this->confirmations->proven($user)) {
                $this->setFlashMessage(__('auth.verify_already_resend'), 'success');

                return $this->answer($request);
            }

            // ⚠️ THE ROW AS IT WAS, TAKEN BEFORE ANYTHING IS SENT — the same
            // `clone` {@see ProfileController::update()} takes, for the same
            // reason: everything the security notice says about the reader is
            // read off the account, and reading any of it after the write would
            // let one POST both move the address and choose what the warning
            // about it looks like. Nothing on THIS request can move those
            // columns, so the clone is belt and braces; it is also what keeps the
            // two writes describable by one rule.
            $before = clone $user;

            // ⚠️ THE ADDRESS TAB'S OWN RULE, COPIED FIELD FOR FIELD — see
            // `App\Http\Requests\ProfileRequest::rules()`. `ignore($id)` is what
            // lets a reader retype their own address (the way back, above)
            // without being told somebody has taken it.
            $validated = $request->validate([
                'email' => [
                    'required',
                    'email',
                    'max:191',
                    Rule::unique('users', 'email')->ignore($user->getAuthIdentifier()),
                ],
            ]);

            $wanted = (string) $validated['email'];

            $pending = $this->confirmations->pending($user, EmailConfirmations::CHANGE);

            // ⚠️ THE WAY BACK — and the limiter is consulted BEFORE the cancel,
            // not after it. `cancel()` is a committed write with no transaction
            // around it: throttled the other way round, a refused request left
            // the pending row retired, its mailed link dead, and no signup link
            // sent in its place — a reader with no live link of any kind, told
            // only that they had tried too often. Nothing here may destroy
            // state on a path that can still refuse.
            if (!SecurityMail::isMove($before->email, $wanted)) {
                $this->throttleResend((int) $user->getAuthIdentifier());

                $this->confirmations->cancel($user, EmailConfirmations::CHANGE);
                $this->confirmations->send($user, EmailConfirmations::SIGNUP);

                $this->setFlashMessage(__('auth.confirm_dialog_same'), 'success');

                return $this->answer($request);
            }

            // ⚠️ THE ADDRESS ALREADY IN FLIGHT IS A RESEND, NOT A MOVE, AND THE
            // FIELD IS WHAT MAKES THIS REACHABLE: {@see ConfirmEmailDialog::props()}
            // pre-fills it with the PENDING address, so pressing "Send it
            // there" without editing posts an address that has already been
            // asked for. Read as a move it spent a slot of the change budget
            // and fired `addressChanged()` — a "you can no longer sign in with
            // this address" warning — at the old mailbox, every press, for an
            // action that changed nothing. Repeat that three times and the
            // owner is trained to ignore the one mail that would reveal a real
            // takeover, with the budget for a genuine correction gone too.
            //
            // `send()` still re-issues: `issue()` retires the old row and mints
            // a new token, so the link really is sent again. What it does not
            // do is claim the address moved.
            if ($pending !== null && !SecurityMail::isMove((string) $pending->email, $wanted)) {
                $this->throttleChange((int) $user->getAuthIdentifier());

                $this->confirmations->send($user, EmailConfirmations::CHANGE, $wanted);

                $this->setFlashMessage(__('auth.verify_resent'), 'success');

                return $this->answer($request);
            }

            // ⚠️ THROTTLED BEFORE THE WRITE, ON THE SAME KEY THE ADDRESS TAB USES
            // — asking to move the address is the half of this that mints a mail
            // to an address the reader names, and unthrottled it is a way to loop
            // a signed-in session into mailing anybody.
            $this->throttleChange((int) $user->getAuthIdentifier());

            // `issue()` retires any earlier `change` row first, so asking twice
            // replaces the first link rather than piling them up.
            $this->confirmations->send($user, EmailConfirmations::CHANGE, $wanted);

            // Addressed to the OLD mailbox, unconditionally: whoever is reading
            // the address they are about to lose is the person this is for.
            $notices->addressChanged($before, $wanted);

            $this->setFlashMessage(__('profile.email_change_started', ['email' => $wanted]), 'success');

            return $this->answer($request);
        });
    }

    /**
     * ⚠️ THE "NEVER REDIRECTS" GUARANTEE, MADE WHOLE — see the class docblock.
     * Every refusal these two actions can raise is a `ValidationException`
     * (the address field's own rules, and both throttles), and Laravel turns
     * one into a 422 only for a request it judges to `expectsJson()`. The
     * dialog's transport does send the headers that make that true — so this
     * is not a bug being fixed, it is a SECOND condition being removed: the
     * panel header is what this controller means by "the dialog is asking",
     * and the shape of a refusal must not depend on a different header
     * agreeing with it.
     *
     * ⚠️ AND THE ENVELOPE IS THE ONE `saved()` ALREADY READS. `ok: false` with
     * `errors` keyed by field is exactly `FormRequest::failedValidation()`'s
     * shape, which `web/write.ts` walks with its own ladder — so a refusal
     * from here lands on the field it belongs to without the browser learning
     * a second format.
     *
     * ⚠️ RETHROWN UNTOUCHED FOR ANYTHING ELSE. A plain browser POST (no panel
     * header) is not a shape anything in the product makes, but if one ever
     * arrives it should behave the way every other form in Laravel does
     * rather than being handed JSON it cannot render.
     *
     * @param Request $request
     * @param callable(): (RedirectResponse|JsonResponse) $work
     * @return RedirectResponse|JsonResponse
     * @throws ValidationException
     */
    private function answering(Request $request, callable $work): RedirectResponse|JsonResponse
    {
        try {
            return $work();
        } catch (ValidationException $refused) {
            if (!$this->wantsSettingsPanel($request)) {
                throw $refused;
            }

            // ⚠️ A REFUSAL CARRIES THE DIALOG'S FACTS TOO, AND IT HAS TO. The
            // surface never refetches itself, so a 422 that answered with the
            // envelope alone left it drawing whatever it held before — and
            // some refusals follow a request that MOVED what it draws (the way
            // back above cancels, then may still be throttled). Rebuilt from
            // the row as it is now, the same way {@see answer()} does it.
            return response()->json([
                'ok' => false,
                'message' => $refused->getMessage(),
                'errors' => $refused->errors(),
                'status' => 'danger',
                'dialog' => $this->dialog->props(),
            ], 422);
        }
    }

    /**
     * The one answer shape both actions give: the trait's `{ok, message,
     * status}` envelope, plus the dialog's own facts rebuilt from the row as
     * it is NOW — see the class docblock.
     *
     * ⚠️ `/account/profile` IS THE PAGE THIS "WOULD HAVE GONE TO", and it is
     * reached only by a request that sent no panel header at all — which
     * nothing in the product does. It is named rather than left out because
     * `settingsSaved()` requires a destination for the shape it is not
     * taking, and the address tab is the honest one: it is where these two
     * errands lived before this dialog existed.
     *
     * @param Request $request
     * @return RedirectResponse|JsonResponse
     */
    private function answer(Request $request): RedirectResponse|JsonResponse
    {
        return $this->settingsSaved($request, '/account/profile', [
            'dialog' => $this->dialog->props(),
        ]);
    }

    /**
     * ⚠️ THE SIGN-IN HOST'S OWN KEY AND ITS OWN BUDGET — see the class
     * docblock. Three an hour, on the user id rather than the IP, because the
     * cost is personal: a resend somebody else asked for costs nothing to
     * anybody but the account it is for.
     *
     * @param int $userId
     * @return void
     * @throws ValidationException
     */
    private function throttleResend(int $userId): void
    {
        $key = EmailConfirmationController::RESEND_THROTTLE_KEY . $userId;

        if (RateLimiter::tooManyAttempts($key, 3)) {
            throw ValidationException::withMessages([
                'email' => __('auth.throttle', ['seconds' => RateLimiter::availableIn($key)]),
            ]);
        }

        RateLimiter::hit($key, 3600);
    }

    /**
     * ⚠️ THE ADDRESS TAB'S OWN KEY, FOR THE SAME REASON THE RESEND SHARES THE
     * OTHER HOST'S. `ProfileController::throttleEmailChange()` hits
     * `account-email-change|{id}`; a second budget under a second name would
     * mean a reader could spend both by using both surfaces.
     *
     * @param int $userId
     * @return void
     * @throws ValidationException
     */
    private function throttleChange(int $userId): void
    {
        $key = ProfileController::EMAIL_CHANGE_THROTTLE_KEY . $userId;

        if (RateLimiter::tooManyAttempts($key, 3)) {
            throw ValidationException::withMessages([
                'email' => __('auth.throttle', ['seconds' => RateLimiter::availableIn($key)]),
            ]);
        }

        RateLimiter::hit($key, 3600);
    }
}
