<?php

namespace App\Services\Mail\Inbound;

/**
 * Contract for anything that can deliver inbound mail to a consuming module.
 *
 * One implementation today: {@see ImapInboundSource}, which polls an IMAP
 * mailbox. A webhook-based source (Mailgun/Postmark) can be added without
 * touching any consumer's orchestrator or matcher.
 */
interface InboundMailSource
{
    /**
     * Whether this source has enough configuration to attempt a fetch.
     * Unconfigured sources should return an empty iterable from fetch()
     * and never log errors on every poll.
     */
    public function isConfigured(): bool;

    /**
     * Yield a batch of new messages that haven't been processed yet.
     * Implementations should cap the batch size to stay within the scheduler
     * window (see the consumer's `imap.batch_size`).
     *
     * @return iterable<InboundMessage>
     */
    public function fetch(): iterable;

    /**
     * Mark a message as successfully processed so it won't be returned
     * again by future fetch() calls.
     */
    public function ack(InboundMessage $message): void;
}
