<?php

namespace App\Services\Subscriptions;

use DateTimeImmutable;
use DateTimeInterface;
use DateTimeZone;
use Sabre\VObject\Component\VCalendar;
use Sabre\VObject\Component\VEvent;
use Sabre\VObject\Recur\EventIterator;
use Sabre\VObject\Recur\NoInstancesException;
use Sabre\VObject\Reader;
use Throwable;

/**
 * An iCalendar document, as rows `task_subscription_events` stores.
 *
 * ⚠️ THE RECURRENCE IS NOT OURS. `sabre/vobject`'s `EventIterator` turns every
 * `RRULE` into the occurrences that actually fall in a window, honouring
 * `EXDATE`, `RECURRENCE-ID` overrides and the `VTIMEZONE` blocks the file
 * carries — which is the machinery the Google design avoided by asking Google
 * to expand its own series, and the reason this feature was deferred at all.
 * Writing it by hand is where calendar integrations go to die.
 *
 * ⚠️ EVERY TIME IS READ AS AN INSTANT, then converted to the subscriber's
 * zone here — the same step the Google path takes on an offset, whatever zone
 * the `DTSTART` was written in. Measured, not assumed: see the test.
 *
 * ⚠️ AND A FLOATING TIME IS RESOLVED AGAINST THE ZONE WE PASS IN. A `DTSTART`
 * with no `TZID` and no `Z` means "whatever the local clock says", and the only
 * sensible local clock here is the instance's own.
 *
 * @package App\Services\Subscriptions
 */
final class IcsEventNormaliser
{
    /** The longest title the column takes — `title` is varchar(255). */
    public const TITLE_MAX = 255;

    /** The longest UID the column takes. */
    public const UID_MAX = 255;

    /**
     * A ceiling on one document's events.
     *
     * ⚠️ A CEILING ON A HOSTILE OR RUNAWAY FEED, not on a use. A daily
     * recurrence with no end, expanded over seven months, is about two hundred
     * rows; a file crafted with several of those is a scheduled command
     * inserting for a long time. Nobody's real calendar reaches this.
     */
    public const MAX_EVENTS = 2000;

    /**
     * A ceiling on the recurrence walk itself: every occurrence the iterator
     * steps over, in the window or before it, across the whole document.
     *
     * ⚠️ MAX_EVENTS BOUNDS WHAT IS KEPT, NOT WHAT IS WALKED. Occurrences before
     * the window cost a step each and are never counted as events, and sabre's
     * own limit (3500) is per UID — so a few thousand series ending just before
     * the window was millions of steps for zero rows. A real calendar — dozens
     * of daily series a couple of years old — walks well under this.
     */
    public const MAX_STEPS = 50000;

    /**
     * Parse a document and expand it into rows.
     *
     * @param string $ics The document as fetched.
     * @param DateTimeInterface $from Window start.
     * @param DateTimeInterface $to Window end.
     * @param DateTimeZone $timezone The application's zone — what the grid
     *        buckets by, and the reference for floating times.
     * @return array<int, array<string, mixed>>
     * @throws IcsUnreadable When this is not a calendar we can read.
     * @throws IcsTooLarge When it expands to more than MAX_EVENTS, or walks more than MAX_STEPS.
     */
    public static function rows(
        string $ics,
        DateTimeInterface $from,
        DateTimeInterface $to,
        DateTimeZone $timezone
    ): array {
        $calendar = self::parse($ics);
        $from = DateTimeImmutable::createFromInterface($from);
        $to = DateTimeImmutable::createFromInterface($to);
        $rows = [];
        $seen = 0;

        // ⚠️ THE CAP REFUSES THE DOCUMENT, IT DOES NOT TRIM IT. The caller
        // REPLACES the subscription's whole cached window with what comes
        // back, so breaking out here did not mean "some events are missing"
        // — it meant everything past the two thousandth was deleted from
        // the grid, with a success message over it. Refusing leaves the
        // previous window alone and tells the reader why, the same choice
        // GoogleCalendarClient makes when its page walk will not finish.
        //
        // ⚠️ AND IT COUNTS EVERY OCCURRENCE IN THE WINDOW, cancelled ones too,
        // because each one costs a clone whether or not it is stored.
        $take = static function (VEvent $event) use (&$rows, &$seen, $timezone): void {
            if (++$seen > self::MAX_EVENTS) {
                throw new IcsTooLarge(sprintf(
                    'That calendar expands to more than %d events in this window.',
                    self::MAX_EVENTS
                ));
            }

            $row = self::row($event, $timezone);

            if ($row !== null) {
                $rows[] = $row;
            }
        };

        try {
            // ⚠️ NOT `VCalendar::expand()`. It is this loop, but it clones every
            // in-window occurrence of every series into ONE calendar before
            // returning, and sabre's only limit (3500) is per UID — so a few
            // dozen series of 3400 each was a memory fatal no catch can hold,
            // ending the all-users sweep at that row every run. Here one
            // occurrence exists at a time and the cap is checked as each
            // arrives. The grouping and the window tests are expand()'s own.
            $series = [];

            foreach ($calendar->VEVENT ?? [] as $event) {
                if (isset($event->{'RECURRENCE-ID'}) || isset($event->RRULE) || isset($event->RDATE)) {
                    $series[(string) $event->UID][] = $event;
                } elseif ($event->isInTimeRange($from, $to)) {
                    $take($event);
                }
            }

            if (count($series) > self::MAX_EVENTS) {
                throw new IcsTooLarge(sprintf(
                    'That calendar has more than %d recurring series.',
                    self::MAX_EVENTS
                ));
            }

            $steps = 0;

            foreach ($series as $uid => $events) {
                if ($uid === '') {
                    throw new IcsUnreadable('Every VEVENT object must have a UID property');
                }

                try {
                    // ⚠️ THE WINDOW IS PASSED IN, not applied afterwards.
                    // Expanding an unbounded recurrence and then filtering is
                    // how a `FREQ=DAILY` with no `UNTIL` becomes an infinite loop.
                    $it = new EventIterator($events, null, $timezone);
                } catch (NoInstancesException $e) {
                    continue;
                }

                // ⚠️ NOT `fastForward()`: it walks the same steps uncounted.
                // Every step, before the window or in it, is charged here.
                while ($it->valid() && $it->getDtStart() < $to) {
                    if (++$steps > self::MAX_STEPS) {
                        throw new IcsTooLarge(sprintf(
                            'That calendar takes more than %d recurrence steps to expand.',
                            self::MAX_STEPS
                        ));
                    }

                    if ($it->getDtEnd() > $from) {
                        $take($it->getEventObject());
                    }

                    $it->next();
                }
            }
        } catch (IcsTooLarge|IcsUnreadable $e) {
            throw $e;
        } catch (Throwable $e) {
            // A malformed RRULE, a VTIMEZONE sabre cannot make sense of, a
            // recurrence that never terminates. The document parsed and cannot
            // be expanded, which is the same outcome to the reader.
            throw new IcsUnreadable('This calendar could not be expanded: ' . self::brief($e->getMessage()));
        }

        return $rows;
    }

    /**
     * Read a document, or refuse it.
     *
     * ⚠️ WHAT MAKES THIS A CALENDAR IS THAT IT PARSES, not what the server
     * called it. Providers serve `.ics` as `text/plain`, as
     * `application/octet-stream`, and sometimes with no content type at all —
     * so refusing on the header would refuse real calendars, and accepting on
     * it would accept an HTML error page that happens to be labelled right.
     *
     * ⚠️ `Reader::read()` IS GIVEN THE FORGIVING FLAG. Real calendars in the
     * wild carry unescaped commas, stray blank lines and a `PRODID` that is not
     * quite legal; a strict read refuses a file every other client displays.
     *
     * @param string $ics
     * @return VCalendar
     * @throws IcsUnreadable
     */
    private static function parse(string $ics): VCalendar
    {
        $ics = trim($ics);

        if ($ics === '') {
            throw new IcsUnreadable('That address answered with nothing.');
        }

        if (stripos($ics, 'BEGIN:VCALENDAR') === false) {
            // Overwhelmingly an HTML sign-in page: the address needed a session
            // the fetcher has not got, which is what a non-secret calendar URL
            // looks like from here.
            throw new IcsUnreadable('That address did not answer with a calendar.');
        }

        try {
            $calendar = Reader::read($ics, Reader::OPTION_FORGIVING);
        } catch (Throwable $e) {
            throw new IcsUnreadable('That calendar could not be read: ' . self::brief($e->getMessage()));
        }

        if (!$calendar instanceof VCalendar) {
            throw new IcsUnreadable('That address did not answer with a calendar.');
        }

        return $calendar;
    }

    /**
     * One expanded VEVENT as a row, or null for one not worth storing.
     *
     * @param object $event
     * @param DateTimeZone $timezone
     * @return array<string, mixed>|null
     */
    private static function row(object $event, DateTimeZone $timezone): ?array
    {
        // ⚠️ CANCELLED SURVIVES EXPANSION. Unlike the Google path — where the
        // API is asked to drop them — a document carries its own tombstones,
        // and drawing one is a meeting that was called off shown on the day it
        // was called off from.
        if (strtoupper((string) ($event->STATUS ?? '')) === 'CANCELLED') {
            return null;
        }

        $start = $event->DTSTART ?? null;

        if ($start === null) {
            return null;
        }

        try {
            $isAllDay = !$start->hasTime();
            $from = $start->getDateTime($timezone);
            $to = self::endOf($event, $from, $isAllDay, $timezone);
        } catch (Throwable $e) {
            return null;
        }

        $when = $isAllDay
            ? self::allDay($from, $to)
            : self::timed($from, $to, $timezone);

        return $when + [
            'uid' => mb_substr((string) ($event->UID ?? ''), 0, self::UID_MAX),
            // Empty is a real answer: a busy-only calendar publishes events
            // with no SUMMARY at all. The chip resolves the words for it.
            'title' => mb_substr(trim((string) ($event->SUMMARY ?? '')), 0, self::TITLE_MAX),
        ];
    }

    /**
     * When an event ends, from whichever property says so.
     *
     * ⚠️ `DTEND` OR `DURATION` OR NEITHER, and all three occur. Apple writes
     * `DURATION` for anything it created from a template, and an event with
     * neither is a moment — which is a real thing on a calendar, not an error.
     *
     * @param object $event
     * @param DateTimeInterface $from
     * @param bool $isAllDay
     * @param DateTimeZone $timezone The reference for a floating DTEND.
     * @return DateTimeInterface
     */
    private static function endOf(object $event, DateTimeInterface $from, bool $isAllDay, DateTimeZone $timezone): DateTimeInterface
    {
        if (isset($event->DTEND)) {
            return $event->DTEND->getDateTime($timezone);
        }

        if (isset($event->DURATION)) {
            try {
                $end = DateTimeImmutable::createFromInterface($from)
                    ->add(\Sabre\VObject\DateTimeParser::parseDuration((string) $event->DURATION));

                return $end;
            } catch (Throwable $e) {
                // Fall through to "a moment".
            }
        }

        // ⚠️ AN ALL-DAY EVENT WITH NO END IS ONE DAY, and the exclusive-end
        // arithmetic below expects tomorrow — so it is given tomorrow rather
        // than being special-cased there.
        return $isAllDay
            ? DateTimeImmutable::createFromInterface($from)->modify('+1 day')
            : $from;
    }

    /**
     * The two dates of an all-day event.
     *
     * ⚠️ `DTEND` IS EXCLUSIVE HERE EXACTLY AS IT IS IN GOOGLE'S JSON, and this
     * is the single most common way a calendar integration is visibly wrong: a
     * one-day event on the 26th is written `DTSTART:20260826` /
     * `DTEND:20260827`, and stored verbatim every birthday, holiday and day off
     * is drawn a day longer than it is.
     *
     * ⚠️ AND AN ALL-DAY DATE IS NEVER TIMEZONE-CONVERTED. It is a date, not an
     * instant; sabre hands it back at 00:00 UTC, and converting that to a zone
     * behind UTC would move it to the previous day.
     *
     * @param DateTimeInterface $from
     * @param DateTimeInterface $to
     * @return array<string, mixed>
     */
    private static function allDay(DateTimeInterface $from, DateTimeInterface $to): array
    {
        $start = DateTimeImmutable::createFromInterface($from);
        $end = DateTimeImmutable::createFromInterface($to)->modify('-1 day');

        if ($end < $start) {
            $end = $start;
        }

        return [
            'start_date' => $start->format('Y-m-d'),
            'end_date' => $end->format('Y-m-d'),
            'start_time' => null,
            'end_time' => null,
            'all_day' => true,
            'duration_minutes' => null,
        ];
    }

    /**
     * The dates and clock of a timed event.
     *
     * @param DateTimeInterface $from
     * @param DateTimeInterface $to
     * @param DateTimeZone $timezone
     * @return array<string, mixed>
     */
    private static function timed(
        DateTimeInterface $from,
        DateTimeInterface $to,
        DateTimeZone $timezone
    ): array {
        $start = DateTimeImmutable::createFromInterface($from)->setTimezone($timezone);
        $end = DateTimeImmutable::createFromInterface($to)->setTimezone($timezone);

        if ($end < $start) {
            $end = $start;
        }

        // ⚠️ OWNER DECISION 2026-09-25: A TIMED EVENT CROSSING MIDNIGHT IS A
        // TIMED BLOCK ON ITS START DAY, CLIPPED AT 24:00 — never a bar in the
        // all-day band. `end_date` is always `start_date` now, so
        // {@see CalendarSpans::isBar()} (`start < due`) never fires for a
        // timed row. The drawn length stops at midnight because the agenda
        // draws a block from ONE day's hours; `end_time` keeps the TRUE clock
        // for the details panel, uncapped, so the full span is never lost —
        // only the drawn height is shortened. The identical rule the Google
        // normaliser follows.
        $secondsIntoDay = ((int) $start->format('H') * 3_600) + ((int) $start->format('i') * 60) + (int) $start->format('s');
        $secondsToMidnight = 86_400 - $secondsIntoDay;
        $trueSeconds = $end->getTimestamp() - $start->getTimestamp();

        return [
            'start_date' => $start->format('Y-m-d'),
            'end_date' => $start->format('Y-m-d'),
            'start_time' => $start->format('H:i:s'),
            'end_time' => $end->format('H:i:s'),
            'all_day' => false,
            // (int), because a diff in minutes is arithmetic on a float in more
            // than one PHP date library and the column is an int.
            'duration_minutes' => max(0, (int) round(min($trueSeconds, $secondsToMidnight) / 60)),
        ];
    }

    /**
     * A short, safe sentence about a failure.
     *
     * ⚠️ TRUNCATED AND FLATTENED: this lands in `last_error`, a varchar(255)
     * the settings page prints, and a parser's exception can be a paragraph
     * with the offending line in it.
     *
     * @param string $message
     * @return string
     */
    private static function brief(string $message): string
    {
        return mb_substr(preg_replace('/\s+/', ' ', $message) ?? $message, 0, 150);
    }
}
