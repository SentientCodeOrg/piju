<?php

namespace App\Support;

use DateTimeInterface;

/**
 * One reader's time zone, written out for a human to read.
 *
 * ⚠️ IT TAKES A MOMENT, NOT A ZONE, AND THAT IS THE WHOLE DESIGN. An offset is
 * a fact about an INSTANT — `Europe/Rome` is UTC+01:00 in January and
 * UTC+02:00 in July — so a signature taking a zone and reading "now" for
 * itself is a signature that can pair one zone's name with another instant's
 * offset. A `DateTimeInterface` carries both halves and cannot be split: the
 * name comes from `getTimezone()` and the offset from `getOffset()`, which is
 * this object's offset at this object's instant. Handed
 * {@see \App\Contracts\HostClock::nowFor()}'s answer — which is what both
 * callers hand it — the sentence is true at the moment the reader is reading
 * it, on either side of a transition, and no `config('app.timezone')` and no
 * `now()` is reachable from in here to make it otherwise.
 *
 * ⚠️ THE IDENTIFIER LEADS, THE OFFSET FOLLOWS IN BRACKETS — `Europe/Rome
 * (UTC+02:00)`. The identifier is what is stored, what a reader typed into the
 * picker and what they would paste somewhere else; the offset is what tells
 * somebody who picked the wrong Portland that they picked the wrong Portland.
 * Underscores are opened out (`America/New York`) for the same reason
 * {@see \App\Http\Controllers\ProfileController::zoneOptions()} opens them out
 * in the picker this line sits under: the two must read as the same zone.
 *
 * ⚠️ NO CITY NAMES, NO `IntlDateFormatter`, AND THAT IS DELIBERATE. A reader's
 * column can hold anything `DateTimeZone` accepts, including the spellings no
 * city matches — `UTC`, `Etc/GMT-2`, `Asia/Calcutta` and the rest of tzdata's
 * backward links. A localised display name answers those with something
 * between a stutter and an invention ("GMT-02:00"), and it needs `ext-intl`
 * and a locale to answer anything at all. The identifier and its offset are
 * true for every one of them without a table.
 *
 * @package App\Support
 */
final class ZoneLabel
{
    /**
     * @param DateTimeInterface $at The reader's own moment —
     *        `App\Contracts\HostClock::nowFor()`'s answer. Its zone is the one
     *        named, and its instant is the one the offset is taken at.
     * @return string
     */
    public static function of(DateTimeInterface $at): string
    {
        $name = str_replace('_', ' ', $at->getTimezone()->getName());
        $offset = self::offset($at);

        // `UTC (UTC+00:00)` says it twice, and the second half adds nothing a
        // reader of the first half did not already know.
        if ($name === 'UTC') {
            return 'UTC';
        }

        // ⚠️ A COLUMN CAN HOLD AN OFFSET WEARING NO ZONE'S NAME. `new
        // DateTimeZone('+02:00')` succeeds — which is the trap
        // {@see BrowserTimezone::clean()} exists to keep out of the column and
        // the `timezone` validation rule keeps out of the profile form, but
        // neither of them wrote every row this product will ever read. Named
        // beside its own offset it would read `+02:00 (UTC+02:00)`; the offset
        // alone is the whole of what such a row knows.
        if (preg_match('/^[A-Za-z]/', $name) !== 1) {
            return $offset;
        }

        return $name . ' (' . $offset . ')';
    }

    /**
     * `UTC+02:00` — the offset of `$at`, at `$at`.
     *
     * ⚠️ MINUTES, NOT WHOLE HOURS. `Asia/Kolkata` is +05:30, `Asia/Kathmandu`
     * +05:45 and `Pacific/Chatham` +12:45 — three zones a reader would never
     * recognise in a label that rounded.
     *
     * @param DateTimeInterface $at
     * @return string
     */
    private static function offset(DateTimeInterface $at): string
    {
        $seconds = $at->getOffset();
        $sign = $seconds < 0 ? '-' : '+';
        $seconds = abs($seconds);

        return sprintf('UTC%s%02d:%02d', $sign, intdiv($seconds, 3600), intdiv($seconds % 3600, 60));
    }
}
