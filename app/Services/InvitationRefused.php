<?php

namespace App\Services;

use RuntimeException;

/** Why an invitation could not be accepted — a lang key under `profile.`. */
final class InvitationRefused extends RuntimeException
{
    public function __construct(public readonly string $reason)
    {
        parent::__construct($reason);
    }
}
