<?php

namespace App\Jobs;

use App\Contracts\HostMailer;
use App\Support\Hosts;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Log;
use RuntimeException;

/**
 * The security notice about a changed address, rendered and sent off the
 * request that caused it.
 *
 * ⚠️ IT WAS INLINE AND THAT PUT AN SMTP ROUND TRIP INSIDE A PROFILE SAVE.
 * Every other mail of this weight in the product is a job — the two task
 * notifications and the digest — and the reason the invitation is NOT is that
 * its caller has to report on the same page whether the link was sent. Nothing
 * here is reported to anybody, so an unreachable relay was buying a page that
 * hangs for the transport's connect timeout.
 *
 * ⚠️ SCALARS, NEVER A MODEL, AND THAT IS THE WHOLE POINT OF THE PAYLOAD.
 * `SerializesModels` stores a model as its ID and RE-READS the row when the job
 * runs — which for this job is the row as it stands AFTER the write it is
 * warning about. The name, the language and the zone are all columns the same
 * POST can carry, so a re-read would let whoever changed the address choose
 * what language the warning arrives in. They are resolved before the write and
 * travel as strings. {@see \App\Services\SecurityMail}.
 *
 * ⚠️ AND THE MOMENT TRAVELS AS A TIMESTAMP rather than being read here. A queue
 * runs when it runs; "when it happened" is a fact about the request, not about
 * the worker, and a backed-up queue would otherwise post-date every notice.
 *
 * ⚠️ THE PAYLOAD HOLDS TWO ADDRESSES, and a job that exhausts its retries
 * leaves them in `failed_jobs`. That is the same bargain
 * {@see SendTaskNotificationEmail} already makes with a recipient address and a
 * task title, and it is bounded: nothing here is a credential, and the row is
 * removable. It is the reason nothing ELSE about the account is carried.
 *
 * ⚠️ IT THROWS ON REFUSAL, unlike the caller that queued it. A `false` from
 * {@see HostMailer} inside a job is a notice silently dropped; raising is what
 * makes `$tries` mean something, and a security warning is worth three attempts
 * and a `failed_jobs` row that somebody can see.
 *
 * @package App\Jobs
 */
final class SendAddressChangeNotice extends BaseJob
{
    /** @var string Security notices must not wait behind attachment conversions on `default`. */
    public $queue = 'notifications';

    /**
     * @param string $to The address being LEFT. The recipient, and the reason
     *        this mail exists — whoever asked for the change is already reading
     *        the other one.
     * @param string $newAddress Where the account went, in full. Masked at
     *        render; see {@see maskedFor()}.
     * @param string $name What to call them, resolved before the write.
     * @param string $locale The language to write in, resolved before the write.
     * @param string $zone The reader's own zone, as it was before the write.
     * @param int $at When the change happened, as a unix timestamp.
     * @param int $userId For the log line only. Never rendered.
     */
    public function __construct(
        private readonly string $to,
        private readonly string $newAddress,
        private readonly string $name,
        private readonly string $locale,
        private readonly string $zone,
        private readonly int $at,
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
        // The product's own contact address, which is what the public pages
        // already print — see {@see \App\Support\PublicFacts}. Somebody whose
        // account has just been taken has no other way back: the address they
        // are reading this at can no longer sign in OR reset the password.
        $contact = (string) config('mail.from.address', '');
        $shown = self::maskedFor($this->newAddress);

        $previous = app()->getLocale();

        try {
            app()->setLocale($this->locale);

            $subject = __('app.security_mail_address_subject', ['app' => $app]);

            // ⚠️ THE ADDRESSES GO IN WITH `strtr`, NOT THROUGH `__()`'s OWN
            // REPLACEMENTS. Laravel substitutes one placeholder at a time over
            // the string it has already substituted into, so a value carrying
            // another placeholder's token is itself rewritten by the next pass
            // — and a quoted local part (`":new"@example.test`, which
            // FILTER_VALIDATE_EMAIL accepts) is exactly such a value. `strtr`
            // with a map replaces every key in ONE pass and never re-scans what
            // it wrote, so the one line whose job is to say which address went
            // where cannot be made to say something else.
            $addresses = [':old' => $this->to, ':new' => $shown];

            $intro = [
                strtr(__('app.security_mail_address_line_changed', [
                    'app' => $app,
                    'when' => $this->when(),
                ]), $addresses),
                strtr(__('app.security_mail_address_line_why', ['app' => $app]), $addresses),
            ];

            $outro = [
                // ⚠️ THROUGH `strtr` LIKE THE REST, because this sentence names
                // the new address now: it tells somebody who DID ask for the
                // change where the confirmation link went. Rendered with
                // `__()`'s own replacer it would print a bare `:new`, which is
                // how it shipped for one commit.
                strtr(__('app.security_mail_address_line_expected'), $addresses),
                strtr(__('app.security_mail_address_line_unexpected'), $addresses),
            ];

            if ($contact !== '') {
                $outro[] = __('app.security_mail_address_line_contact', ['contact' => $contact]);
            }

            $action = __('app.security_mail_address_action');

            // ⚠️ THE APPLICATION HOST BY NAME, NEVER A REQUEST'S OWN — and in a
            // worker there is no request to read anyway. One of the two callers
            // is an API route that `RouteByHost` has already moved to the
            // SIGN-IN host (`config/piju.php`'s `auth_paths` carries
            // `api/v1/profile/email`), so a URL built from the caller would put
            // half of these mails on the name where passwords are typed.
            // {@see Hosts::application()} falls back to the current origin only
            // where the split is off, which is local, CI and previews.
            // ⚠️ THE PROFILE TAB, NOT THE SECURITY ONE, BECAUSE THAT IS WHERE
            // THE STOP BUTTON IS. This mail exists to reach somebody whose
            // account may have been taken; the move it warns about is still
            // only PENDING, and the control that cancels it — "Cancel the
            // change", beside the address — lives on `/account/profile`.
            // Sending a frightened reader to a page that cannot stop the thing
            // the mail just told them about is a warning with no way to act on
            // it. Changing the password stops it too (that is what
            // `security_mail_address_line_unexpected` says, and
            // `ProfileController::password()` is what makes it true), and the
            // password form is one tab away from this one.
            $url = Hosts::application('/account/profile');

            $html = view('app.emails.auth-notice', [
                'greeting' => __('app.security_mail_address_greeting'),
                'introLines' => $intro,
                'outroLines' => $outro,
                'actionText' => $action,
                'actionUrl' => $url,
            ])->render();

            // The plain part carries the address as text, the rule the
            // invitation states: a client showing only this one would otherwise
            // get a button that is a word.
            $altBody = implode("\n\n", array_merge($intro, [$action . ': ' . $url], $outro));
        } finally {
            // Restored before the send, and before anything a worker does next:
            // this process is long-lived and outlives the job by thousands of
            // others.
            app()->setLocale($previous);
        }

        if (!$mailer->send($this->to, $subject, $html, $this->name ?: null, $altBody, $app)) {
            // ⚠️ THE ADDRESS IS NOT IN THE MESSAGE. It is on the job, which the
            // queue already logs; repeating it here would put it in the
            // application log as well, which is a second place to remove it
            // from.
            Log::warning('Address-change notice was refused by the transport', ['user' => $this->userId]);

            throw new RuntimeException('Address-change notice was not accepted');
        }
    }

    /**
     * When it happened, on the reader's own clock.
     *
     * ⚠️ THE FORMAT IS TRANSLATED, AND IT USED TO BE `system_date_format`. That
     * is a `settings` key, which is TENANT-scoped — AGENTS.md: "a 'product'
     * value stored there is one per workspace" — so a mail about an ACCOUNT was
     * formatted by whichever workspace the request happened to be sitting in.
     * It is also written nowhere in this repository, so every read returned the
     * `d/m/Y` default at the cost of a query: the same dead-key shape
     * `Formatter::readerTimezone()`'s docblock records having had with
     * `system_timezone`.
     *
     * ⚠️ AND `d/m/Y` WAS AMBIGUOUS IN THE ONE LINE THAT MATTERS. "05/09/2026"
     * is 5 September here and 9 May to a reader who says m/d/Y, and the whole
     * value of this mail is somebody deciding whether that moment was them. The
     * month is a NAME now, in their own language.
     *
     * ⚠️ `->locale()` EXPLICITLY, not whatever Carbon's global happens to be.
     * `app()->setLocale()` and Carbon's translator are wired together by the
     * framework, and a mail that quietly depended on that wiring would be one
     * upgrade away from printing Italian months in an English notice.
     *
     * @return string
     */
    private function when(): string
    {
        $moment = CarbonImmutable::createFromTimestamp($this->at, $this->zone);

        // The zone is printed beside it: the same account is read on a phone
        // that has moved country, and a bare wall clock with nothing to anchor
        // it is the one number here a reader might dispute for the wrong reason.
        return $moment->locale($this->locale)
            ->translatedFormat(__('app.security_mail_datetime_format'))
            . ' (' . $moment->format('T') . ')';
    }

    /**
     * The new address, as much of it as the OLD mailbox should be shown.
     *
     * ⚠️ THIS MAIL GOES SOMEWHERE THE READER MAY BE TRYING TO GET AWAY FROM.
     * Printing the destination in full is right for the takeover case and wrong
     * for the commonest honest one: somebody moving off a shared family or
     * employer mailbox, whose new PRIVATE address the product would then hand
     * to whoever still controls the old one. Neither reading is wrong, so the
     * line is drawn where it costs the security case least — the domain in
     * full, the local part behind asterisks.
     *
     * ⚠️ THE DOMAIN IS THE PART THAT MATTERS FOR "WAS THIS ME?". A reader who
     * did not do this recognises `@evil.test` instantly and can report it; the
     * local part adds nothing they did not already know from the domain, and it
     * is the half that identifies a person.
     *
     * ⚠️ A ONE-CHARACTER LOCAL PART IS MASKED ENTIRELY. Showing its first
     * character would be showing all of it.
     *
     * @param string $address
     * @return string
     */
    public static function maskedFor(string $address): string
    {
        $at = strrpos($address, '@');

        if ($at === false || $at === 0) {
            return str_repeat('*', 5);
        }

        $local = substr($address, 0, $at);
        $domain = substr($address, $at);
        $stars = str_repeat('*', min(max(strlen($local) - 1, 1), 5));

        return (strlen($local) > 1 ? substr($local, 0, 1) : '') . $stars . $domain;
    }

    /**
     * @return array<int, string>
     */
    public function tags(): array
    {
        return ['security', 'notice', 'address-change'];
    }
}
