<?php

namespace App\Contracts;

use Carbon\CarbonImmutable;
use DateTimeZone;

/**
 * Which day it is, for one reader.
 *
 * ⚠️ THE MODULE HAS NEVER ASKED THIS QUESTION AND IS ABOUT TO HAVE TO.
 * `QuietHours` states the current answer as a deliberate one: the instance's
 * clock, not the reader's, because "inventing a second timezone answer" was
 * worse for a single office than living with one. That reasoning is still true
 * for Sentient OS, where {@see Clock} returns `config('app.timezone')`
 * for everybody and nothing changes.
 *
 * It stops being true for a product sold to strangers, where two people on one
 * board are in two places. This interface is where that difference will live,
 * and it exists now so the seven clock-critical surfaces — quiet hours,
 * reminders, the day and week closes, the agenda, the date window — are already
 * asking somebody rather than calling `now()`.
 */
interface HostClock
{
    /**
     * The timezone this person's days are measured in.
     *
     * @param int $userId
     * @return DateTimeZone
     */
    public function timezoneFor(int $userId): DateTimeZone;

    /**
     * The current moment, in that person's timezone.
     *
     * @param int $userId
     * @return CarbonImmutable
     */
    public function nowFor(int $userId): CarbonImmutable;
}
