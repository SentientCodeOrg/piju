<?php

namespace App\Services;

use Illuminate\Support\Carbon;

/**
 * A due date, said the way a person would say it.
 *
 * "2026-08-22" is a fact about a calendar. "Saturday" is the same fact in the
 * form the reader's question came in — *when is this due*, asked by somebody
 * who knows what day it is today. Every screen in this product printed the
 * former, and every reader was doing the subtraction themselves.
 *
 * The rule, and where each form stops being useful:
 *
 *  - **Yesterday / Today / Tomorrow** — the three days that have names of their
 *    own, and the three a reader must never have to work out.
 *  - **A weekday name** for the next six days. "Saturday" identifies exactly
 *    one day while it is still this side of a week away; past that, "Saturday"
 *    is a question rather than an answer, so it stops there.
 *  - **A short date** — "22 Aug" — beyond that, and with the year on it once
 *    the date is in another one. A bare "22 Aug" for next year is a lie of
 *    omission on the one screen where it matters most.
 *
 * ⚠️ Backwards, only the day before is named. "Last Thursday" reads as
 * information, and for an overdue task it is a decoration on top of the thing
 * the reader actually needs — *how late* — which the date answers and the
 * weekday does not.
 *
 * {@see classify()} is pure and takes no container: the boundaries are all
 * off-by-ones and they are tested without booting Laravel. {@see for()} is the
 * half that translates, and it is the one views call.
 *
 * @package App\Services
 */
final class DueLabel
{
    public const YESTERDAY = 'yesterday';
    public const TODAY = 'today';
    public const TOMORROW = 'tomorrow';
    public const WEEKDAY = 'weekday';
    public const DATE = 'date';
    public const DATE_WITH_YEAR = 'date_with_year';
    public const NONE = 'none';

    /**
     * How far ahead a weekday name still names exactly one day.
     *
     * Six, not seven: "next Tuesday" said on a Tuesday is the ambiguity this
     * whole idea has to avoid.
     */
    public const WEEKDAY_DAYS = 6;

    /**
     * Which form a date should be said in, and the date itself.
     *
     * Pure: two dates in, a shape out. No container, no translator, no
     * database — so every boundary here is testable without booting anything.
     *
     * ⚠️ `$today` IS REQUIRED, AND IT USED TO DEFAULT TO `Carbon::now()` — the
     * PROCESS clock, not the reader's. "Is this due today" is a question about
     * whoever is reading the answer, and every caller here now either threads
     * the day it already holds (a controller's own `HostClock::nowFor()`) or,
     * for a leaf with genuinely no reader in scope, asks
     * {@see \readerToday()}. See dev-docs/2026-09-02-pijuapp-time-zones.md — a
     * wrong day that still returns a label is the shape every bug there had.
     *
     * @param string|null $date A 'Y-m-d' date, or null.
     * @param Carbon $today The reader's own today — read for its CALENDAR DAY
     *        and nothing else. Any zone, any hour; both are discarded.
     * @return array{kind: string, date: Carbon|null}
     */
    public static function classify(?string $date, Carbon $today): array
    {
        $parsed = self::parse($date);

        if ($parsed === null) {
            return ['kind' => self::NONE, 'date' => null];
        }

        $today = self::readerDay($today);

        // ⚠️ Rounded whole days from the timestamps, not `diffInDays()`. Both
        // ends are already midnight, so the only thing between them that is not
        // a multiple of 24 hours is a DST change — and on the two Italian
        // instances there are two of those a year, each of which would make one
        // day's difference read as 0.96 and truncate to "today". Rounding turns
        // a 23- or 25-hour day back into one day.
        //
        // ⚠️ AND IT ONLY MEANS THAT BECAUSE `readerDay()` RAN FIRST. Subtracting
        // a zone-carrying reader midnight from a zone-naive parsed date is not
        // day arithmetic at all, it is an offset — and rounding HID that for
        // every offset under twelve hours, which is what let the bug live. At
        // exactly UTC+12 the quotient is 0.5 and PHP's `round()` goes away from
        // zero, so a task due today read "Tomorrow" for every reader in
        // Pacific/Auckland, Fiji, Chatham, Kamchatka, Kiritimati, Samoa and
        // Tonga. Both ends are naive midnights now and the quotient is a whole
        // number of days again.
        $days = (int) round(($parsed->getTimestamp() - $today->getTimestamp()) / 86400);

        if ($days === -1) {
            return ['kind' => self::YESTERDAY, 'date' => $parsed];
        }

        if ($days === 0) {
            return ['kind' => self::TODAY, 'date' => $parsed];
        }

        if ($days === 1) {
            return ['kind' => self::TOMORROW, 'date' => $parsed];
        }

        if ($days > 1 && $days <= self::WEEKDAY_DAYS) {
            return ['kind' => self::WEEKDAY, 'date' => $parsed];
        }

        return [
            'kind' => $parsed->year === $today->year ? self::DATE : self::DATE_WITH_YEAR,
            'date' => $parsed,
        ];
    }

    /**
     * The date, as a person would say it.
     *
     * ⚠️ `$today` IS REQUIRED — {@see classify()}'s own note explains why:
     * a caller that cannot name a day must not be handed the machine's.
     *
     * @param string|null $date A 'Y-m-d' date, or null.
     * @param Carbon $today The reader's own today.
     * @return string Empty when there is no date — a caller with nothing to say
     *         says nothing, rather than printing a dash.
     */
    public static function for(?string $date, Carbon $today): string
    {
        $shape = self::classify($date, $today);
        $when = $shape['date'];

        if ($when === null) {
            return '';
        }

        switch ($shape['kind']) {
            case self::YESTERDAY:
                return __('app.when_yesterday');

            case self::TODAY:
                return __('app.when_today');

            case self::TOMORROW:
                return __('app.when_tomorrow');

            case self::WEEKDAY:
                // translatedFormat, not format: the module runs in Italian on
                // two of the three instances, and an English "Saturday" in an
                // Italian sentence is worse than the date it replaced.
                return $when->translatedFormat('l');

            case self::DATE_WITH_YEAR:
                return $when->translatedFormat('j M Y');

            default:
                return $when->translatedFormat('j M');
        }
    }

    /**
     * How many days late a date is, or null if it is not late.
     *
     * ⚠️ THE QUESTION THE CLASS COMMENT ABOVE SAYS THE READER IS ASKING and
     * that {@see for()} deliberately does not answer. Backwards, this product
     * names only yesterday and prints a bare date beyond it — "15 Jul" against
     * a today of 25 August is forty-one days of arithmetic the reader does in
     * their head, on the one screen whose whole subject is being behind.
     *
     * ⚠️ NOT FOLDED INTO for(). That method is what every chip in the product
     * calls — the board, the list, the drawer, the calendar — and it has a JS
     * twin in web/dueLabel.ts that must keep saying the same thing. Overdue-ness
     * is a fact ABOUT a date rather than a way of saying one, so it is a
     * separate question with a separate answer, and a caller that wants both
     * asks twice.
     *
     * ⚠️ ONE, NOT ZERO, FOR YESTERDAY. Callers use "is there a number here" as
     * the test, and a zero-day lateness that is nevertheless late would read as
     * "not late" through every falsy check.
     *
     * ⚠️ `$today` IS REQUIRED, for the same reason {@see classify()} gives:
     * "how late" is a question about the reader's own day, and the fallback
     * this used to have answered it with the server's.
     *
     * @param string|null $date A 'Y-m-d' date, or null.
     * @param Carbon $today The reader's own today — read for its CALENDAR DAY
     *        and nothing else. Any zone, any hour; both are discarded.
     * @return int|null Whole days late, at least 1 — or null for a date that is
     *         today, in the future, or not a date at all.
     */
    public static function lateBy(?string $date, Carbon $today): ?int
    {
        $parsed = self::parse($date);

        if ($parsed === null) {
            return null;
        }

        $today = self::readerDay($today);

        // Rounded whole days, for the DST reason classify() gives at length.
        $days = (int) round(($today->getTimestamp() - $parsed->getTimestamp()) / 86400);

        return $days >= 1 ? $days : null;
    }

    /**
     * The same answer for a Carbon, which is what the models hand out.
     *
     * ⚠️ `$today` IS REQUIRED — {@see classify()}'s own note.
     *
     * @param \DateTimeInterface|null $date
     * @param Carbon $today The reader's own today.
     * @return string
     */
    public static function forDate(?\DateTimeInterface $date, Carbon $today): string
    {
        return self::for($date === null ? null : $date->format('Y-m-d'), $today);
    }

    /**
     * The reader's own day, as the same kind of thing a due date parses into.
     *
     * ⚠️ THE BOUNDARY OF THE PURE HALF, and the fix for a regression this class
     * shipped with the day it stopped defaulting `$today`. Everything below
     * compares a due date — built by {@see parse()} as a zone-NAIVE midnight in
     * the process zone, because a `date` column has no zone — against `$today`.
     * That was only ever correct while `$today` was UTC-naive too; the moment
     * callers began threading a real `HostClock` midnight, the two sides were an
     * instant in one zone against an instant in another and the difference was
     * an OFFSET wearing a day's clothes.
     *
     * So the reader's midnight is reduced to a bare calendar date and re-parsed
     * through the same `'!Y-m-d'`. Both ends are then in one zone, the
     * arithmetic is pure day arithmetic, and the answer is still the READER'S
     * day — the only thing taken from `$today` was which day they are on.
     *
     * ⚠️ NEVER THE OTHER DIRECTION. Converting the due date into the reader's
     * zone would move a task due on the 3rd to the 2nd for everybody west of
     * them. The rule is the COLUMN — `timestamptz` yes, `date` NEVER —
     * dev-docs/2026-09-02-pijuapp-time-zones.md. {@see DueBucket::for()} and
     * {@see TaskGrouping::readerDay()} each hold a copy of these three lines
     * for the same reason: all three classes are pure and none may take a
     * dependency on the others to share it.
     *
     * @param Carbon $today Any zone, any hour.
     * @return Carbon Midnight on the reader's calendar day, in the process zone.
     */
    private static function readerDay(Carbon $today): Carbon
    {
        return Carbon::createFromFormat('!Y-m-d', $today->format('Y-m-d'));
    }

    /**
     * A 'Y-m-d' string as a date, or null if it is not one.
     *
     * ⚠️ Round-tripped, because Carbon ROLLS OVER rather than refusing:
     * '2026-13-45' parses happily into February 2027. The same trap DueBucket
     * and CalendarMonth each document against themselves.
     *
     * @param string|null $date
     * @return Carbon|null
     */
    private static function parse(?string $date): ?Carbon
    {
        if ($date === null || trim($date) === '') {
            return null;
        }

        $day = substr(trim($date), 0, 10);

        try {
            $parsed = Carbon::createFromFormat('!Y-m-d', $day);
        } catch (\Throwable $e) {
            return null;
        }

        if ($parsed === false || $parsed->format('Y-m-d') !== $day) {
            return null;
        }

        return $parsed;
    }
}
