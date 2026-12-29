<?php

namespace App\Services\Google;

/**
 * We cannot read our own copy of the grant — which is not the same thing as
 * the grant being gone.
 *
 * ⚠️ THE DISTINCTION THIS CLASS EXISTS TO MAKE IS DESTRUCTIVE TO GET WRONG.
 * {@see GoogleGrantRevoked} means GOOGLE refused: the reader withdrew this
 * application in their own account settings, or the refresh token expired.
 * Nothing we hold is worth keeping and the honest answer is to clear it. This
 * means the OPPOSITE — the ciphertext in `google_accounts.refresh_token` is
 * intact and Google would very likely still honour it, but
 * {@see \App\Casts\EncryptedCredential} could not open it, so we never got as
 * far as asking.
 *
 * ⚠️ THE CASE THAT MATTERS IS AN `APP_KEY` ROTATION, and it used to be
 * unrecoverable. Every stored token stops decrypting at once; the cast
 * correctly reports null rather than handing back ciphertext; and the sync,
 * which ran every fifteen minutes, then treated all of them as revoked and
 * wrote NULL over the still-valid ciphertext of every reader in the instance.
 * Restoring the old key afterwards recovered nothing, because the column it
 * would have decrypted had already been overwritten. An operator's recoverable
 * mistake became an irreversible one in a single cron tick, and every reader
 * was shown a message saying the grant needed reconnecting — which reads as
 * something THEY did at Google.
 *
 * ⚠️ IT EXTENDS `GoogleGrantRevoked` ON PURPOSE. Every existing caller that
 * catches the wider type — the settings screen's Refresh button, the sync's own
 * per-calendar arm — keeps behaving as it did: this is still terminal for THIS
 * RUN and still means the reader must be told. What changes is only what the
 * handler is allowed to destroy on the way, and the handler that must care
 * catches this one first.
 *
 * @package App\Services\Google
 */
class GoogleTokenUnreadable extends GoogleGrantRevoked
{
}
