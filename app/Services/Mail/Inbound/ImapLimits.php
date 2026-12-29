<?php

namespace App\Services\Mail\Inbound;

/**
 * The four numbers that bound one IMAP poll.
 *
 * Passed in rather than read from config inside the poller, because each
 * consuming module owns its own config file (`ticketing.imap.*`,
 * `donorcare_comms.imap.*`) and their values legitimately differ.
 *
 * The defaults here match ticketing's, which were measured rather than
 * guessed: parsing one message costs 7-10× its raw size end to end, so the
 * batch is small and the size cap is a pre-filter applied before a single
 * byte of body is pulled.
 */
final class ImapLimits
{
    public function __construct(
        public readonly int $batchSize = 25,
        public readonly int $maxMessageMb = 25,
        public readonly int $maxMessageAttempts = 2,
        public readonly int $errorLogCooldownMinutes = 60,
    ) {
    }

    /**
     * Build from a module's config block, e.g. 'ticketing.imap'.
     */
    public static function fromConfig(string $prefix): self
    {
        return new self(
            batchSize: (int) config("{$prefix}.batch_size", 25),
            maxMessageMb: (int) config("{$prefix}.max_message_mb", 25),
            maxMessageAttempts: (int) config("{$prefix}.max_message_attempts", 2),
            errorLogCooldownMinutes: (int) config("{$prefix}.error_log_cooldown_minutes", 60),
        );
    }

    /** Size cap in bytes; 0 means no cap. */
    public function maxMessageBytes(): int
    {
        return max(0, $this->maxMessageMb) * 1048576;
    }
}
