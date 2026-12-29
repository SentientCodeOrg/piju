<?php

namespace App\Support;

use App\Contracts\HostMailer;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Throwable;

/**
 * Laravel Mail, rather than the hand-assembled PHPMailer the Sentient OS
 * binding needed. That binding existed to preserve a From header the host's own
 * mailer would have overwritten; here the product owns its own sender.
 */
final class Mailer implements HostMailer
{
    public function send(
        string $to,
        string $subject,
        string $htmlBody,
        ?string $toName = null,
        ?string $altBody = null,
        ?string $fromName = null,
    ): bool {
        try {
            Mail::html($htmlBody, function ($message) use ($to, $toName, $subject, $altBody, $fromName): void {
                $message->to($to, $toName)->subject($subject);

                if ($altBody !== null) {
                    $message->text($altBody);
                }

                // ⚠️ THE PARAMETER WAS DECLARED AND DROPPED, and four callers
                // had been passing it for the whole life of this class. The
                // contract names a `$fromName`, so a caller reading the
                // interface has every reason to believe it sets one; it set
                // nothing, and the From line came from `MAIL_FROM_NAME` alone.
                //
                // ⚠️ ONLY WHEN ASKED. Setting the address here unconditionally
                // would take `mail.from` out of the hands of every mail that
                // passes nothing — including the framework's own — so the
                // address stays the configured one and only the display name
                // moves.
                if ($fromName !== null && $fromName !== '') {
                    $message->from((string) config('mail.from.address'), $fromName);
                }
            });

            return true;
        } catch (Throwable $e) {
            Log::warning('Mail send failed', ['to' => $to, 'error' => $e->getMessage()]);

            return false;
        }
    }
}
