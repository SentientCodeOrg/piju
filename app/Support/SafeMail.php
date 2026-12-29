<?php

namespace App\Support;

use App\Contracts\HostMailer;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * One mail, written in somebody else's language, that cannot take the request
 * down with it.
 *
 * ⚠️ THE LOCALE DANCE IS WHY THIS EXISTS. Four places had hand-copied it —
 * {@see \App\Jobs\SendTaskNotificationEmail::mail()}, the batched job,
 * {@see \App\Services\TaskDigestService} and the invitation — and every copy is
 * the same six lines: remember the locale, switch, render, restore in a
 * `finally` so a throw cannot leave a queue worker speaking Italian for every
 * job after it. Copies drift: the digest wrapped its send in a `Throwable`
 * catch and the invitation did not, which is the difference between a failed
 * mail and a 500 on a form.
 *
 * ⚠️ AND THE `finally` IS NOT A `catch`, which is the trap this closes. A
 * `try { … } finally { restore }` with no catch restores the locale and lets
 * the exception through — so a template that throws (and
 * {@see MailPalette::swatch()} throws BY DESIGN for a token that is not a hex
 * literal) escapes the mailer and reaches whatever was composing it. In a
 * queued job that is correct: the job fails and retries. In a REQUEST it is a
 * 500 in the middle of a write that has already committed.
 *
 * ⚠️ SO COMPOSING IS INSIDE THE TRY, NOT BESIDE IT. The subject and the body
 * are built by the closure passed in, WHILE the locale is switched and INSIDE
 * the catch, because rendering is the part that throws — the transport is
 * already wrapped by {@see \App\Support\Mailer}.
 *
 * ⚠️ IT NAMES NO TRANSPORT. Everything stops at {@see HostMailer}: an address,
 * a subject, rendered HTML, a plain part, a bool. Which service carries the
 * message is `config/mail.php` and one binding.
 */
final class SafeMail
{
    public function __construct(private readonly HostMailer $mailer)
    {
    }

    /**
     * Compose in `$locale`, restore the locale, hand it to the transport, and
     * answer with a bool whatever happens.
     *
     * @param string $to The recipient's address.
     * @param string $locale The language to COMPOSE in — the recipient's, which
     *        is rarely the language of the request that triggered this.
     * @param callable(): array{subject: string, html: string, alt: string} $compose
     *        Runs with the locale switched. Anything it throws is caught here.
     * @param string|null $toName
     * @param string|null $fromName
     * @return bool False when the mail was not handed over — a refused
     *         transport, or a body that could not be built. Never an exception,
     *         so a caller mid-write can say so and carry on; a caller that
     *         WANTS to fail (a queued job, where failing is retrying) turns the
     *         false back into a throw at its own call site.
     */
    public function send(
        string $to,
        string $locale,
        callable $compose,
        ?string $toName = null,
        ?string $fromName = null,
    ): bool {
        $previous = app()->getLocale();

        try {
            app()->setLocale($locale);

            $parts = $compose();
        } catch (Throwable $e) {
            // ⚠️ THE ADDRESS AND THE CLASS, NOT THE BODY. A mail body is the
            // reader's own words and a log line is read by whoever runs the
            // server; the two are not the same audience.
            Log::warning('Mail could not be composed', [
                'to' => $to,
                'locale' => $locale,
                'error' => $e->getMessage(),
            ]);

            return false;
        } finally {
            app()->setLocale($previous);
        }

        return $this->mailer->send(
            $to,
            $parts['subject'],
            $parts['html'],
            $toName,
            $parts['alt'],
            $fromName,
        );
    }
}
