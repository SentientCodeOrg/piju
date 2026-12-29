<?php

namespace App\Services\Google;

use RuntimeException;

/**
 * Thrown when attaching a Google account would take a reader past
 * {@see \App\Models\GoogleAccount::MAX_PER_USER}.
 *
 * ⚠️ ONLY FOR A NEW ACCOUNT. Reconnecting one the reader already holds is an
 * update to an existing row, not a new one, and never throws this — a reader
 * sitting exactly at the cap must still be able to refresh a stale grant on
 * an account they already have.
 *
 * ⚠️ NOTHING HAS BEEN WRITTEN WHEN THIS IS THROWN.
 * {@see GoogleCalendarConnection::attach()} exchanges the code and lists the
 * calendars first — that part cannot be skipped, it is how the email is
 * found — but the cap is checked before the first `save()`, so a refused
 * sixth account leaves the other five exactly as they were.
 *
 * @package App\Services\Google
 */
final class GoogleAccountLimitReached extends RuntimeException
{
}
