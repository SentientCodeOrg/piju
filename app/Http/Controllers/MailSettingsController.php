<?php

/**
 * Tasks Mail Settings Controller
 *
 * The email-to-task tab: one reader's own secret address.
 *
 * See dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md, phase E2.
 *
 * ⚠️ ONE AUDIENCE NOW. This tab used to carry the product's mailbox as a
 * superadmin-only section under everybody's own address, on the argument that
 * the person who could fix "no mailbox yet" should be the one reading that
 * sentence. It moved to the system section on 2026-09-02
 * ({@see SystemMailboxController}): once billing lands it is a setting no
 * customer may reach, and a page gated by being in that section beats a form
 * drawn on a customer's tab behind a flag. The unconfigured sentence now says
 * where it went.
 *
 * ⚠️ THE TWO PERSONAL WRITES CARRY NO `,edit`, like Goals, Focus, Appearance,
 * New tasks and the calendar feeds beside them. Both are keyed by the SESSION's
 * admin id — neither payload carries an admin id at all — and what they change
 * is one row nobody else can see. A view-only admin is assigned work like
 * everybody else and forwards mail about it like everybody else. Both allowlists
 * carry the argument: `TaskRouteGuardTest::VIEW_LEVEL_WRITES` and
 * `ModuleWritesRequireEditTest`.
 *
 * ⚠️ THE WHOLE TOKEN IS RENDERED HERE AND NOWHERE ELSE IN THE APPLICATION. It is
 * the reader's own secret, drawn into a page rendered for the person who owns it,
 * and {@see \App\Services\Mail\TaskMailTokenService} states the rest of the
 * rule: never in a log line, never in a URL, never in a list. Nothing in this
 * file logs, and the address is only ever built by
 * {@see TasksMailboxSettings::addressFor()}.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\AnswersSettingsPanel;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Services\Mail\TaskMailTokenService;
use App\Services\Mail\TasksMailboxSettings;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;
use Throwable;

class MailSettingsController extends Controller
{
    use AnswersSettingsPanel;
    use ResolvesTaskAccess;

    /** Where both writes come back to. */
    private const PAGE = '/account/email';

    /**
     * GET /tasks/account/email
     *
     * ⚠️ THIS READ MINTS A TOKEN ON FIRST OPEN, which is a write on a GET and is
     * deliberate. {@see TaskMailTokenService::issue()} was written for exactly
     * this call site, and it is the shape
     * {@see \App\Services\TaskSpaceService::personalFor()} already has on
     * every rail render: idempotent, keyed by the session's own admin id,
     * carrying no payload a caller could aim, and creating nothing anybody else
     * can see. The GET-CSRF this product guards against is a write an attacker
     * can DIRECT; the worst a forged load of this page achieves is minting the
     * victim their own address, which the attacker cannot read.
     *
     * ⚠️ AND ONLY WHEN THERE IS A MAILBOX. On an instance that has never turned
     * this on there is no address to show, so minting one would put a live-
     * looking secret on an account whose mail nothing will ever collect.
     *
     * ⚠️ THE MINT IS NOT CAUGHT. {@see TaskMailTokenService::issue()} carries no
     * young-table guard on purpose — a screen that quietly rendered nothing on
     * an instance whose migration has not landed would be a screen offering an
     * address that cannot work. A 500 for the length of a deploy window is the
     * honest failure.
     *
     * ⚠️ REACT ON INERTIA, dev-docs/2026-09-05-react-settings-dialog.md batch 6.
     * {@see AnswersSettingsPanel::settingsTab()} answers the dialog's own
     * fetch with JSON and the full page with `Inertia::render()` — never a
     * model, never the bare token (`:27-32` above;
     * `resources/js/ui/settings/EmailView.tsx`'s own docblock restates it for
     * the prop). The vanilla modal's `?panel=1` Blade fragment is gone with
     * the flip that deleted the modal.
     *
     * @param Request $request
     * @param TaskMailTokenService $tokens
     * @return InertiaResponse|JsonResponse
     */
    public function show(Request $request, TaskMailTokenService $tokens): InertiaResponse|JsonResponse
    {
        $mailbox = new TasksMailboxSettings();

        // ⚠️ THE TRANSPORT-NEUTRAL QUESTION, and asking the IMAP one here was a
        // bug with a confident wrong answer: an instance reading its mail from
        // Resend has no IMAP host, so this screen told every reader "this
        // product has no tasks mailbox yet" while the poller was collecting
        // mail perfectly. It also withheld their address, which is the only
        // thing the page is for.
        $configured = $mailbox->isPollable();

        $token = $configured ? $tokens->issue($this->adminId()) : null;

        // ⚠️ `/api/v1` NEVER SEES THE ADDRESS — A2 of
        // dev-docs/2026-09-24-desktop-settings-and-language.md. `ability:READ`
        // is a standing grant a lost device keeps until revoked; a bearer read
        // answering the real address would hand whoever holds the token a live
        // secret rather than the on/off switch this mirror exists for. The web
        // page still mints and shows it — `addressFor()` is never called at
        // all on this branch, so there is no address in memory to leak into a
        // log or an exception either.
        $isApi = $request->routeIs('api.*');

        // ⚠️ THE ADDRESS, NOT THE TOKEN. Neither branch below ever sees a bare
        // secret and so cannot print one into an attribute, a URL or a title
        // by accident — the same rule the calendar feeds tab states for its
        // own credentials.
        $address = ($token === null || $isApi) ? '' : $mailbox->addressFor($token['token']);
        $enabled = $token === null ? true : $token['enabled'];

        $flash = $this->getFlashMessage();

        // ⚠️ EXPLICIT ARRAY, NO MODEL — §3.4. Every sentence is finished with
        // `__()` here; `resources/js/ui/settings/EmailView.tsx` translates
        // nothing and the container
        // (`resources/js/web/settings/tabs/Email.tsx`) formats nothing.
        $props = [
            // The four `RendersSystemScreen::systemScreen()` supplies for
            // `/system`, mirrored rather than inherited — the account tabs
            // are not `/system` — the same shape `ProfileController::show()`
            // already builds.
            'title' => __('app.mail_to_task'),
            // ⚠️ THE MASTHEAD'S OWN CHIP, WHICH THE VIEW NEVER DRAWS. The
            // Blade page carried it in `@section('page-header')`
            // (`email.blade.php:16-22`); the React screen portals it into
            // the bar through `AppBarPage`, the same split `Mailbox.tsx` and
            // `ProfileController::show()` both make.
            'dateline' => __('app.mail_dateline'),
            'url' => $request->getPathInfo(),
            'bodyClass' => 'tasks-page',
            'flash' => $flash === null ? null : [
                'message' => (string) $flash['message'],
                'type' => $flash['type'] === 'error' ? 'danger' : (string) $flash['type'],
            ],

            'mailConfigured' => $configured,
            'mailAddress' => $address,
            'mailEnabled' => $enabled,

            'labels' => [
                'intro' => __('app.mail_intro'),
                'addressHeading' => __('app.mail_address_heading'),
                'notConfigured' => __('app.mail_not_configured'),
                'secretNote' => __('app.mail_secret_note'),
                'addressLabel' => __('app.mail_address_label'),
                'addressHint' => __('app.mail_address_hint'),
                // ⚠️ REUSED, NOT MINTED — the calendar-feeds tab's own copy
                // button: the button says "Copy address" and the confirmation
                // says "Address copied" on both tabs, so one pair of keys
                // serves both rather than drifting into two.
                'copyLabel' => __('app.feed_copy'),
                'copiedLabel' => __('app.feed_copied'),
                'regenerateLabel' => __('app.mail_regenerate'),
                'regenerateHint' => __('app.mail_regenerate_hint'),
                'regenerateConfirmBody' => __('app.mail_regenerate_confirm'),
                // Reused from the `/system` vocabulary's own confirm panels
                // — `ProfileController::show()`'s `labels.cancel` reuses the
                // same key for the same reason.
                'regenerateCancelLabel' => __('app.js.confirm_cancel'),
                'switchHeading' => __('app.mail_switch_heading'),
                'enabledLabel' => __('app.mail_enabled_label'),
                // ⚠️ TWO WHOLE SENTENCES, NEVER ONE WITH A CONDITION INSIDE
                // IT. The view picks between them by the LIVE toggle value,
                // not the one this request was rendered with; see its own
                // docblock.
                'enabledHint' => __('app.mail_enabled_hint'),
                'pausedHint' => __('app.mail_paused_hint'),
            ],
        ];

        // ⚠️ THE KEY ITSELF IS GONE, NOT JUST EMPTIED. `$address` is already
        // `''` on this branch — see above — but a key present and blank is
        // still a shape a caller could come to rely on as "the address, empty
        // today"; dropping it says plainly that this mount never carries one.
        if ($isApi) {
            unset($props['mailAddress']);
        }

        return $this->settingsTab($request, 'Account/Email', $props);
    }

    /**
     * POST /tasks/account/email/regenerate
     *
     * ⚠️ THE OLD ADDRESS DIES THE INSTANT THIS COMMITS, which is the point and is
     * why the form asks first — in words, on the FORM rather than on the button,
     * so a keyboard submit is caught too. Anything already sitting unread in the
     * mailbox addressed to the old token is skipped as `unmatched` on the next
     * poll, which is the honest outcome.
     *
     * ⚠️ IT DOES NOT RE-ENABLE A PAUSED ADDRESS — the service's rule, and this
     * screen must not undo it by flashing something that says otherwise.
     *
     * @param Request $request
     * @param TaskMailTokenService $tokens
     * @return RedirectResponse|JsonResponse
     */
    public function regenerate(Request $request, TaskMailTokenService $tokens): RedirectResponse|JsonResponse
    {
        try {
            $tokens->regenerate($this->adminId());
            $this->setFlashMessage(__('app.mail_regenerated'), 'success');
        } catch (Throwable $e) {
            // ⚠️ CAUGHT AND REPORTED, NOT SWALLOWED. A rotate that failed and
            // said "done" would leave somebody believing an address they have
            // just given away is dead. The exception is not shown: it can carry
            // the bindings of the statement that failed, and one of those is a
            // token.
            $this->setFlashMessage(__('app.mail_regenerate_failed'), 'error');
        }

        return $this->settingsSaved($request, self::PAGE);
    }

    /**
     * POST /tasks/account/email/enabled
     *
     * The kill switch: pause the address without discarding it, and put it back.
     *
     * ⚠️ AN UNTICKED CHECKBOX POSTS NOTHING, so `boolean()` reads it and absence
     * is "off" — the direction this switch must always be free to go. Somebody
     * who has just been forwarded something they should not have been needs the
     * off press to work first time.
     *
     * ⚠️ A READER WITH NO ROW YET IS TOLD SO RATHER THAN GIVEN ONE.
     * {@see TaskMailTokenService::setEnabled()} answers null for an admin who has
     * never opened this tab, and deliberately does not mint: issuing an address
     * in order to disable it would put a row on an account that never asked for
     * one. The screen cannot reach this — the switch is only drawn beside an
     * address — so the flash is for an out-of-band caller.
     *
     * @param Request $request
     * @param TaskMailTokenService $tokens
     * @return RedirectResponse|JsonResponse
     */
    public function enabled(Request $request, TaskMailTokenService $tokens): RedirectResponse|JsonResponse
    {
        $wanted = $request->boolean('enabled');

        try {
            $stored = $tokens->setEnabled($this->adminId(), $wanted);
        } catch (Throwable $e) {
            $stored = null;
        }

        if ($stored === null) {
            $this->setFlashMessage(__('app.mail_switch_failed'), 'error');

            return $this->settingsSaved($request, self::PAGE);
        }

        // ⚠️ THE STORED VALUE DECIDES THE WORDS, not what was asked for. They
        // agree today; reading the answer is what keeps the sentence true if
        // the service ever refuses a change it cannot make.
        $this->setFlashMessage(
            $stored['enabled'] ? __('app.mail_switch_on') : __('app.mail_switch_off'),
            'success'
        );

        return $this->settingsSaved($request, self::PAGE);
    }

}
