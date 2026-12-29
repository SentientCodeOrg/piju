<?php

namespace App\Contracts;

/**
 * Sending one email, as the host does it.
 *
 * Tasks sends three kinds of mail — the deadline digest, a notification, and a
 * batched notification — and all three go through the host's configured
 * transport. Which transport that is (PHPMailer over per-instance SMTP here,
 * something else in a standalone host) is not the module's business.
 *
 * ⚠️ THE MODULE STILL RENDERS ITS OWN BODIES. This takes rendered HTML, not a
 * view name: the templates under `resources/views/app/emails/` belong to the
 * module and travel with it. Only the sending is the host's.
 */
interface HostMailer
{
    /**
     * Send one message.
     *
     * ⚠️ RETURNS false RATHER THAN THROWING, and every caller must check it.
     * All three of this module's callers currently let PHPMailer's exception
     * escape, and two of them are queued jobs whose retry depends on that
     * throw — so each turns a false back into one. The bool is here because a
     * standalone host binding some other transport cannot be expected to raise
     * this application's exception class.
     *
     * ⚠️ THE FROM ADDRESS IS THE HOST'S, NOT THE MODULE'S. The module may
     * suggest a display name — it knows what it is called — but which mailbox
     * the message leaves from is a deployment fact that SPF and DKIM alignment
     * depend on, and guessing it wrong is mail that silently stops arriving.
     *
     * @param string      $to       Recipient address.
     * @param string      $subject
     * @param string      $htmlBody Rendered HTML.
     * @param string|null $toName   Recipient display name.
     * @param string|null $altBody  Plain-text alternative.
     * @param string|null $fromName Display name the module suggests; the host
     *                              may override it with its own setting.
     * @return bool
     */
    public function send(
        string $to,
        string $subject,
        string $htmlBody,
        ?string $toName = null,
        ?string $altBody = null,
        ?string $fromName = null,
    ): bool;
}
