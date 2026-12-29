<?php

/**
 * The product's tasks mailbox — the system section, superadmins only.
 *
 * Where forwarded mail arrives for everybody in every workspace, and what
 * the poller has found there. This was the superadmin half of the email-to-task
 * tab until 2026-09-02; see {@see \App\Services\Mail\TasksMailboxSettings} for
 * why it is stored in `system_settings` rather than a workspace's `settings`.
 *
 * ⚠️ SIX SCALARS AND NOTHING ELSE. There is no "test connection" here and that
 * is a decision rather than an omission: a live connection attempt from a
 * settings screen is a second code path with its own timeouts, its own error
 * vocabulary and its own way of hanging a request, and the poller already
 * reports what it found through the state store. The screen says what is
 * stored; the log says what happened.
 *
 * ⚠️ NOTHING HERE TOUCHES A TOKEN. Changing the mailbox changes what every
 * reader's address LOOKS like — the local part and the domain either side of
 * their secret — and nobody's secret is rotated by it.
 *
 * ⚠️ REACT ON INERTIA. `RendersSystemScreen::systemScreen()` builds every
 * sentence with `__()` and sends finished strings as props — see
 * `resources/js/ui/system/MailboxView.tsx` for the Tier A view and
 * `resources/js/web/screens/System/Mailbox.tsx` for the container that holds
 * the draft form state through Inertia's `useForm`. Nothing posts to this page
 * with the settings dialog's panel header any more (the dialog only lists the
 * account, preferences and connections tabs now), so `save()` answers with a
 * plain redirect rather than `AnswersSettingsPanel`'s two-shaped answer — the
 * trait this controller dropped in the same commit that added this one.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\RendersSystemScreen;
use App\Http\Requests\MailboxSettingsRequest;
use App\Services\Mail\TasksImapStateStore;
use App\Services\Mail\TasksMailboxSettings;
use App\Services\SystemAudit;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;
use Throwable;

class SystemMailboxController extends Controller
{
    use RendersSystemScreen;

    private const PAGE = '/system/mailbox';

    public function __construct(private readonly SystemAudit $audit)
    {
    }

    /**
     * GET /system/mailbox
     */
    public function show(Request $request): InertiaResponse
    {
        $mailbox = new TasksMailboxSettings();
        $facts = $this->mailboxFacts($mailbox);
        $pollState = $this->pollState();

        return $this->systemScreen($request, 'System/Mailbox', __('app.system_mailbox'), [
            'mailbox' => $facts,
            'pollState' => $pollState,
            'encryptions' => MailboxSettingsRequest::ENCRYPTIONS,
            'sources' => [
                ['value' => TasksMailboxSettings::SOURCE_IMAP, 'label' => __('app.mail_source_imap')],
                ['value' => TasksMailboxSettings::SOURCE_RESEND, 'label' => __('app.mail_source_resend')],
            ],
            'labels' => [
                // ⚠️ NOT PART OF THE PORT'S OWN SCREEN DATA, but the masthead
                // chip is a fixed sentence exactly like every other label here
                // — see the container for where it is drawn.
                'dateline' => __('app.mail_system_dateline'),
                'heading' => __('app.mail_instance_heading'),
                'intro' => __('app.mail_instance_intro'),
                'stateOn' => __('app.mail_instance_state_on'),
                'stateOff' => __('app.mail_instance_state_off'),
                'addressLabel' => __('app.mail_instance_address_label'),
                'addressHint' => __('app.mail_instance_address_hint'),
                // ⚠️ A LITERAL, NOT A TRANSLATION KEY — `placeholder="tasks@example.org"`
                // in the Blade original was never passed through `__()` either.
                'addressPlaceholder' => 'tasks@example.org',
                'sourceLabel' => __('app.mail_source_label'),
                'sourceHint' => __('app.mail_source_hint'),
                'resendMissing' => __('app.mail_source_resend_missing'),
                'hostLabel' => __('app.mail_imap_host_label'),
                'portLabel' => __('app.mail_imap_port_label'),
                'encryptionLabel' => __('app.mail_imap_encryption_label'),
                'usernameLabel' => __('app.mail_imap_username_label'),
                'usernameHint' => __('app.mail_imap_username_hint'),
                'passwordLabel' => __('app.mail_imap_password_label'),
                'passwordKept' => __('app.mail_password_kept'),
                'passwordNone' => __('app.mail_password_none'),
                'folderLabel' => __('app.mail_imap_folder_label'),
                'save' => __('app.mail_instance_save'),
                'inboundNote' => __('app.mail_instance_inbound_note'),
                'pollHeading' => __('app.mail_poll_heading'),
                'pollNever' => __('app.mail_poll_never'),
                // ⚠️ NULL WHEN THE BLADE WOULD NOT HAVE DRAWN IT — see the
                // `@if ($pollState['last_poll_at'] === null)` branch the
                // partial drew this from. Built here, once, rather than
                // twice: `pollCount` reads the same guard.
                'pollLast' => $pollState !== null && $pollState['last_poll_at'] !== null
                    ? __('app.mail_poll_last', ['when' => $pollState['last_poll_at']])
                    : null,
                'pollCount' => $pollState !== null && $pollState['last_poll_at'] !== null
                    ? __('app.mail_poll_count', [
                        'count' => $pollState['poll_count'],
                        'uid' => $pollState['last_uid'],
                    ])
                    : null,
                'pollOk' => __('app.mail_poll_ok'),
                'pollError' => $pollState !== null && $pollState['last_error'] !== null
                    ? __('app.mail_poll_error', [
                        'when' => (string) $pollState['last_error_at'],
                        'error' => $pollState['last_error'],
                    ])
                    : null,
                'pollQuarantined' => $pollState !== null && $pollState['quarantined'] > 0
                    ? __('app.mail_poll_quarantined', ['count' => $pollState['quarantined']])
                    : null,
            ],
        ]);
    }

    /**
     * POST /system/mailbox
     */
    public function save(MailboxSettingsRequest $request): RedirectResponse
    {
        $values = $request->mailboxValues();

        (new TasksMailboxSettings())->save($values);

        // ⚠️ WHICH FIELDS WERE SET, NEVER WHAT THEY WERE SET TO. One of them is
        // the mailbox password, and an audit table nothing ever purges is the
        // last place in the product a credential should be able to reach —
        // `system_audit` would become what the log page next door exists to
        // empty, with no way to empty it. The names alone answer the question
        // this entry is for: somebody changed where the product's mail comes
        // from, and here is when.
        $this->audit->product(SystemAudit::MAILBOX_SAVED, null, [
            'source' => $values['source'] ?? null,
            'fields' => array_keys(array_filter(
                $values,
                static fn (mixed $value): bool => $value !== null && $value !== ''
            )),
        ]);

        $this->setFlashMessage(__('app.mail_instance_saved'), 'success');

        return redirect(self::PAGE);
    }

    /**
     * What the poller has been doing.
     *
     * Tolerant, because this is furniture beside a form that must still
     * render: anything worse than a default draws nothing rather than taking
     * the page down.
     *
     * @return array{last_uid: int, last_poll_at: ?string, poll_count: int, last_error: ?string, last_error_at: ?string, quarantined: int}|null
     */
    private function pollState(): ?array
    {
        try {
            return (new TasksImapStateStore())->summary();
        } catch (Throwable $e) {
            return null;
        }
    }

    /**
     * What the mailbox form draws — never the password.
     *
     * ⚠️ THE USERNAME IS THE STORED ONE AND THE OTHER TWO ARE THE EFFECTIVE ONES,
     * which is not an inconsistency. A blank port means 993 and a blank
     * encryption means `ssl` — those ARE what the poller will use. A blank
     * username means "log in as the address", and prefilling the address would
     * pin it into the row on the next save. See
     * {@see TasksMailboxSettings::storedImapUsername()}.
     *
     * @return array{source: string, resend_ready: bool, address: string, imap_host: string, imap_port: int, imap_encryption: string, imap_username: string, imap_folder: string, has_password: bool, configured: bool}
     */
    private function mailboxFacts(TasksMailboxSettings $mailbox): array
    {
        $encryption = $mailbox->imapEncryption();

        return [
            'source' => $mailbox->source(),
            // ⚠️ THE KEY IS AN ENVIRONMENT VALUE, so the screen can say the
            // transport is selected and unusable — which is a state no amount
            // of typing into this form can fix, and therefore one it has to
            // name rather than leave to the poller's error line an hour later.
            'resend_ready' => $mailbox->isResendConfigured(),
            'address' => $mailbox->address(),
            'imap_host' => (string) $mailbox->imapHost(),
            'imap_port' => $mailbox->imapPort(),
            'imap_encryption' => $encryption === false ? 'none' : $encryption,
            'imap_username' => $mailbox->storedImapUsername(),
            'imap_folder' => $mailbox->imapFolder(),
            'has_password' => $mailbox->hasImapPassword(),
            // ⚠️ WHETHER MAIL WILL BE COLLECTED, not whether IMAP is filled in.
            // The line this drives says what the poller will do, and with the
            // transport set to Resend the IMAP fields are empty on purpose.
            'configured' => $mailbox->isPollable(),
        ];
    }
}
