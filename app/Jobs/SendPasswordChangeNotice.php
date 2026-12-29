<?php

namespace App\Jobs;

use App\Contracts\HostMailer;
use App\Support\Hosts;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Log;
use RuntimeException;

/**
 * The security notice about a changed — or newly added — password, rendered
 * and sent off the request that caused it.
 *
 * ⚠️ THE SIBLING OF {@see SendAddressChangeNotice}, AND IT GOES TO THE ADDRESS
 * THE ACCOUNT HAS. That one writes to a mailbox being left, because the new one
 * is already in the hands of whoever asked; this one has no such split — the
 * password moved and the address did not, so the account's own mailbox is
 * exactly where the owner is. If both were changed in one sitting, the address
 * notice already went to where the owner was BEFORE, which is the one that
 * matters.
 *
 * ⚠️ SCALARS, NEVER A MODEL, for the reason the sibling gives: a job holding a
 * `User` re-reads the row when it runs, which is after the write it is warning
 * about. The name, the language and the zone are resolved before the write by
 * {@see \App\Services\SecurityMail} and travel as strings; so does the moment.
 *
 * ⚠️ `set` IS A DIFFERENT SENTENCE, NOT A DIFFERENT MAIL. An account that
 * arrived over Google or Apple and gains its first password from the web has
 * not had anything "changed" — it has had a second way in ADDED, which is what
 * the owner needs to recognise (and what an attacker holding a session would
 * do first). The API refuses that case outright, so from a phone this is always
 * a change.
 *
 * ⚠️ IT THROWS ON REFUSAL, unlike the caller that queued it — the sibling's
 * rule: a `false` from {@see HostMailer} inside a job is a notice silently
 * dropped, and a security warning is worth three attempts and a `failed_jobs`
 * row that somebody can see.
 *
 * @package App\Jobs
 */
final class SendPasswordChangeNotice extends BaseJob
{
    /** @var string Security notices must not wait behind attachment conversions on `default`. */
    public $queue = 'notifications';

    /**
     * @param string $to The account's own address. The recipient.
     * @param string $name What to call them, resolved before the write.
     * @param string $locale The language to write in, resolved before the write.
     * @param string $zone The reader's own zone, as it was before the write.
     * @param int $at When the change happened, as a unix timestamp.
     * @param bool $set True when the account had no password until now.
     * @param int $userId For the log line only. Never rendered.
     */
    public function __construct(
        private readonly string $to,
        private readonly string $name,
        private readonly string $locale,
        private readonly string $zone,
        private readonly int $at,
        private readonly bool $set,
        private readonly int $userId,
    ) {
    }

    /**
     * @param HostMailer $mailer
     * @return void
     */
    public function handle(HostMailer $mailer): void
    {
        $app = (string) config('app.name');
        // The product's own contact address — what the public pages print. See
        // the sibling: somebody who did not do this may not be able to sign in
        // any more, and this line is their way back.
        $contact = (string) config('mail.from.address', '');

        $previous = app()->getLocale();

        try {
            app()->setLocale($this->locale);

            $subject = __($this->set ? 'app.security_mail_password_subject_set' : 'app.security_mail_password_subject', ['app' => $app]);

            $intro = [
                __($this->set ? 'app.security_mail_password_line_set' : 'app.security_mail_password_line_changed', [
                    'app' => $app,
                    'when' => $this->when(),
                ]),
                __('app.security_mail_password_line_devices'),
            ];

            $outro = [
                __('app.security_mail_password_line_expected'),
                __('app.security_mail_password_line_unexpected'),
            ];

            if ($contact !== '') {
                $outro[] = __('app.security_mail_password_line_contact', ['contact' => $contact]);
            }

            $action = __('app.security_mail_password_action');

            // ⚠️ THE APPLICATION HOST BY NAME, NEVER A REQUEST'S OWN — the
            // sibling's reasoning, and `api/v1/profile/password` is on the same
            // `auth_paths` list that moves the API route to the sign-in host.
            $url = Hosts::application('/account/security');

            $html = view('app.emails.auth-notice', [
                'greeting' => __($this->set ? 'app.security_mail_password_greeting_set' : 'app.security_mail_password_greeting'),
                'introLines' => $intro,
                'outroLines' => $outro,
                'actionText' => $action,
                'actionUrl' => $url,
            ])->render();

            // The plain part carries the address as text — a client showing only
            // this one would otherwise get a button that is a word.
            $altBody = implode("\n\n", array_merge($intro, [$action . ': ' . $url], $outro));
        } finally {
            // Restored before the send, and before anything a worker does next.
            app()->setLocale($previous);
        }

        if (!$mailer->send($this->to, $subject, $html, $this->name ?: null, $altBody, $app)) {
            // ⚠️ THE ADDRESS IS NOT IN THE MESSAGE. It is on the job, which the
            // queue already logs; repeating it here would put it in the
            // application log as well.
            Log::warning('Password-change notice was refused by the transport', ['user' => $this->userId]);

            throw new RuntimeException('Password-change notice was not accepted');
        }
    }

    /**
     * When it happened, on the reader's own clock — the sibling's `when()`,
     * repeated rather than shared because two jobs is not yet a family. The
     * day the third arrives, this and the address job's copy move to
     * {@see BaseJob} or a trait together.
     *
     * @return string
     */
    private function when(): string
    {
        $moment = CarbonImmutable::createFromTimestamp($this->at, $this->zone);

        return $moment->locale($this->locale)
            ->translatedFormat(__('app.security_mail_datetime_format'))
            . ' (' . $moment->format('T') . ')';
    }

    /**
     * @return array<int, string>
     */
    public function tags(): array
    {
        return ['security', 'notice', 'password-change'];
    }
}
