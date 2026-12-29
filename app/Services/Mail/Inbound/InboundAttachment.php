<?php

namespace App\Services\Mail\Inbound;

/**
 * One file carried by an inbound message.
 *
 * Shared inbound-mail machinery (extracted from the ticketing module 2026-08-01
 * so a second consumer — the DonorCare comms hub — can poll its own mailbox
 * without forking the poller). Nothing here knows about tickets or donors.
 */
final class InboundAttachment
{
    public function __construct(
        public readonly string $originalName,
        public readonly string $contents,
        public readonly ?string $mimeType = null
    ) {
    }
}
