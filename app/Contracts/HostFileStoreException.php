<?php

namespace App\Contracts;

use RuntimeException;

/**
 * A place could not be found for an upload.
 *
 * ⚠️ THE MODULE HAS TO TELL THE TWO REASONS APART, which is the only reason
 * this class exists rather than the host's own exception crossing the seam.
 * `TaskAttachmentService` picks between `app.attachment_storage_unwritable`
 * and `app.attachment_name_unavailable` — two different sentences for the
 * reader, one meaning "the disk is broken" and the other "try again". The host
 * translates its own failure into one of these; choosing between `tasks.*`,
 * `ticketing.*` and `bugreport.*` remains the caller's business, as it was.
 */
final class HostFileStoreException extends RuntimeException
{
    /** The directory could not be created or written to. */
    public const REASON_UNWRITABLE = 'unwritable';

    /** Every candidate name was taken. */
    public const REASON_NAME_TAKEN = 'name_taken';

    /**
     * @param string $reason One of the REASON_* constants.
     */
    public function __construct(public readonly string $reason, string $message = '')
    {
        parent::__construct($message !== '' ? $message : $reason);
    }
}
