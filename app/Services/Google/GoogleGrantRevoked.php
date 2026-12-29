<?php

namespace App\Services\Google;

use RuntimeException;

/**
 * Google will never honour this grant again.
 *
 * Its own type because it is the one failure on this path that is TERMINAL: the
 * reader revoked us in their Google account settings, or the refresh token
 * expired from disuse. No retry, no backoff and no amount of waiting fixes it —
 * the token is cleared and the reader is asked to reconnect.
 *
 * Everything else Google can answer with — a 500, a timeout, a quota — is a
 * plain {@see RuntimeException}, is recorded, and is retried on the next run
 * with the cached events still on the grid.
 *
 * @package App\Services\Google
 */
class GoogleGrantRevoked extends RuntimeException
{
}
