<?php

namespace App\Services\Mail\Inbound;

/**
 * The IMAP connection details {@see ImapInboundSource} needs, and nothing
 * else.
 *
 * Implemented by each consumer's own mailbox model (TicketingMailbox today,
 * the DonorCare comms mailbox next) so the poller never learns what kind of
 * thing owns the credentials.
 */
interface MailboxConnection
{
    public function imapHost(): ?string;

    public function imapPort(): int;

    /** Encryption name ('ssl'/'starttls'/'tls') or false for none. */
    public function imapEncryption(): string|false;

    public function imapUsername(): ?string;

    public function imapPassword(): ?string;

    /** Folder path to poll; 'INBOX' when unset. */
    public function imapFolder(): string;

    /** Whether there is enough configuration to attempt a connection. */
    public function isImapConfigured(): bool;

    /**
     * Stable key this mailbox's poll state and quarantine rows hang off.
     * Must be unique within the consuming module's state tables.
     */
    public function stateKey(): string;
}
