<?php

namespace Tests\Unit\Tasks;

use App\Services\Subscriptions\IcsEventNormaliser;
use App\Services\Subscriptions\IcsUnreadable;
use DateTime;
use DateTimeZone;
use PHPUnit\Framework\TestCase;

/**
 * What a subscribed calendar document turns into.
 *
 * ⚠️ NONE OF THESE FAILURES THROW. Every one stores a row that looks perfectly
 * reasonable and draws the wrong thing, and reaches us months later as "the
 * calendar is wrong somewhere":
 *
 *   - `DTEND` on an all-day event is EXCLUSIVE, so every birthday and holiday
 *     is a day long than it is if it is stored verbatim;
 *   - an expanded `DTSTART` comes back in UTC whatever zone it was written in;
 *   - a floating time has no zone at all and means the local clock;
 *   - `EXDATE` removes an occurrence from a series that otherwise looks right;
 *   - `STATUS:CANCELLED` survives expansion, unlike on the Google path.
 *
 * Run with:
 *   docker exec sentient-os-app php vendor/bin/phpunit tests/Unit/Tasks/IcsEventNormaliserTest.php
 */
final class IcsEventNormaliserTest extends TestCase
{
    private const ZONE = 'Europe/Rome';

    /**
     * @param string $body VEVENT blocks, already CRLF-joined.
     * @param string $extra Anything to put before them (a VTIMEZONE).
     * @return string
     */
    private function calendar(string $body, string $extra = ''): string
    {
        return "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//test//EN\r\n"
            . $extra . $body . "END:VCALENDAR\r\n";
    }

    /**
     * @param string $ics
     * @param string $from
     * @param string $to
     * @return array<int, array<string, mixed>>
     */
    private function rows(string $ics, string $from = '2026-08-01', string $to = '2026-10-01'): array
    {
        return IcsEventNormaliser::rows(
            $ics,
            new DateTime($from),
            new DateTime($to),
            new DateTimeZone(self::ZONE)
        );
    }

    /**
     * ⚠️ THE SINGLE MOST COMMON WAY A CALENDAR INTEGRATION IS VISIBLY WRONG. A
     * one-day event on the 26th is written DTSTART:20260826 / DTEND:20260827.
     */
    public function testAllDayEndIsExclusiveAndComesBackByOne(): void
    {
        $rows = $this->rows($this->calendar(
            "BEGIN:VEVENT\r\nUID:a\r\nDTSTART;VALUE=DATE:20260826\r\nDTEND;VALUE=DATE:20260827\r\n"
            . "SUMMARY:Day off\r\nEND:VEVENT\r\n"
        ));

        self::assertCount(1, $rows);
        self::assertSame('2026-08-26', $rows[0]['start_date']);
        self::assertSame('2026-08-26', $rows[0]['end_date']);
        self::assertTrue($rows[0]['all_day']);
        self::assertNull($rows[0]['start_time']);
    }

    public function testAllDayAcrossSeveralDaysKeepsTheDaysItCovers(): void
    {
        $rows = $this->rows($this->calendar(
            "BEGIN:VEVENT\r\nUID:b\r\nDTSTART;VALUE=DATE:20260901\r\nDTEND;VALUE=DATE:20260904\r\n"
            . "SUMMARY:Conference\r\nEND:VEVENT\r\n"
        ));

        self::assertSame('2026-09-01', $rows[0]['start_date']);
        self::assertSame('2026-09-03', $rows[0]['end_date']);
    }

    /**
     * ⚠️ AN ALL-DAY EVENT WITH NO `DTEND` AT ALL IS ONE DAY, not zero and not
     * a pair that inverts when a day is taken off it.
     */
    public function testAllDayWithNoEndIsOneDay(): void
    {
        $rows = $this->rows($this->calendar(
            "BEGIN:VEVENT\r\nUID:c\r\nDTSTART;VALUE=DATE:20260826\r\nSUMMARY:Something\r\nEND:VEVENT\r\n"
        ));

        self::assertSame('2026-08-26', $rows[0]['start_date']);
        self::assertSame('2026-08-26', $rows[0]['end_date']);
    }

    /**
     * A timed event written in UTC is CONVERTED, not reinterpreted: 23:30Z is
     * half past one the next morning in Rome, and the cell it is drawn in has
     * to be the day the reader will actually be in the meeting.
     */
    public function testTimedEventIsConvertedToTheApplicationZone(): void
    {
        $rows = $this->rows($this->calendar(
            "BEGIN:VEVENT\r\nUID:d\r\nDTSTART:20260826T233000Z\r\nDTEND:20260827T003000Z\r\n"
            . "SUMMARY:Late call\r\nEND:VEVENT\r\n"
        ));

        self::assertSame('2026-08-27', $rows[0]['start_date']);
        self::assertSame('01:30:00', $rows[0]['start_time']);
        self::assertSame(60, $rows[0]['duration_minutes']);
        self::assertFalse($rows[0]['all_day']);
    }

    /**
     * ⚠️ A FLOATING TIME MEANS THE LOCAL CLOCK. No TZID and no Z: sabre is
     * given the application's zone as the reference, so 14:00 floating is 14:00
     * here rather than 14:00 UTC drawn at 16:00.
     */
    public function testAFloatingTimeIsResolvedAgainstTheApplicationZone(): void
    {
        $rows = $this->rows($this->calendar(
            "BEGIN:VEVENT\r\nUID:e\r\nDTSTART:20260828T140000\r\nDTEND:20260828T150000\r\n"
            . "SUMMARY:Floating\r\nEND:VEVENT\r\n"
        ));

        self::assertSame('14:00:00', $rows[0]['start_time']);
    }

    /**
     * `DURATION` instead of `DTEND` — what Apple writes for anything made from
     * a template.
     */
    public function testDurationIsHonouredWhenThereIsNoEnd(): void
    {
        $rows = $this->rows($this->calendar(
            "BEGIN:VEVENT\r\nUID:f\r\nDTSTART:20260828T120000Z\r\nDURATION:PT90M\r\n"
            . "SUMMARY:Call\r\nEND:VEVENT\r\n"
        ));

        self::assertSame('14:00:00', $rows[0]['start_time']);
        self::assertSame('15:30:00', $rows[0]['end_time']);
        self::assertSame(90, $rows[0]['duration_minutes']);
    }

    /**
     * ⚠️ THE WHOLE REASON THIS FEATURE USES A LIBRARY. A weekly series with an
     * EXDATE expands to the occurrences that actually happen, against the zone
     * rules the file carries — the machinery this product refused to hand-write.
     */
    public function testARecurringSeriesExpandsAndHonoursItsExdate(): void
    {
        $vtimezone = "BEGIN:VTIMEZONE\r\nTZID:Europe/Rome\r\n"
            . "BEGIN:STANDARD\r\nDTSTART:19701025T030000\r\nTZOFFSETFROM:+0200\r\nTZOFFSETTO:+0100\r\n"
            . "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU\r\nEND:STANDARD\r\n"
            . "BEGIN:DAYLIGHT\r\nDTSTART:19700329T020000\r\nTZOFFSETFROM:+0100\r\nTZOFFSETTO:+0200\r\n"
            . "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU\r\nEND:DAYLIGHT\r\nEND:VTIMEZONE\r\n";

        $rows = $this->rows($this->calendar(
            "BEGIN:VEVENT\r\nUID:weekly\r\nDTSTART;TZID=Europe/Rome:20260803T093000\r\n"
            . "DTEND;TZID=Europe/Rome:20260803T100000\r\nRRULE:FREQ=WEEKLY;COUNT=5\r\n"
            . "EXDATE;TZID=Europe/Rome:20260817T093000\r\nSUMMARY:Standup\r\nEND:VEVENT\r\n",
            $vtimezone
        ), '2026-08-01', '2026-09-15');

        $dates = array_column($rows, 'start_date');

        // Five weekly occurrences from the 3rd, minus the excluded 17th.
        self::assertSame(['2026-08-03', '2026-08-10', '2026-08-24', '2026-08-31'], $dates);
        // And the clock survives the zone round-trip.
        self::assertSame('09:30:00', $rows[0]['start_time']);
    }

    /**
     * ⚠️ CANCELLED SURVIVES EXPANSION HERE, unlike on the Google path where the
     * API is asked to drop them. A document carries its own tombstones.
     */
    public function testACancelledEventIsNotStored(): void
    {
        $rows = $this->rows($this->calendar(
            "BEGIN:VEVENT\r\nUID:g\r\nDTSTART;VALUE=DATE:20260829\r\nSTATUS:CANCELLED\r\n"
            . "SUMMARY:Called off\r\nEND:VEVENT\r\n"
        ));

        self::assertSame([], $rows);
    }

    /**
     * ⚠️ OWNER DECISION 2026-09-25: A TIMED EVENT CROSSING MIDNIGHT IS A TIMED
     * BLOCK ON ITS START DAY, CLIPPED AT 24:00 — never a bar in the all-day
     * band. 23:00–01:00 Rome time draws on the 26th, one hour tall (23:00 to
     * midnight); the true end (01:00) survives in `end_time` for the details
     * panel.
     */
    public function testATimedEventCrossingMidnightIsATimedBlockClippedAtMidnight(): void
    {
        $rows = $this->rows($this->calendar(
            "BEGIN:VEVENT\r\nUID:h\r\nDTSTART:20260826T210000Z\r\nDTEND:20260826T230000Z\r\n"
            . "SUMMARY:Late call\r\nEND:VEVENT\r\n"
        ));

        // 21:00–23:00 UTC is 23:00–01:00 in Rome's summer (+2h).
        self::assertSame('2026-08-26', $rows[0]['start_date']);
        self::assertSame('2026-08-26', $rows[0]['end_date']);
        self::assertSame('23:00:00', $rows[0]['start_time']);
        self::assertSame('01:00:00', $rows[0]['end_time']);
        self::assertSame(60, $rows[0]['duration_minutes']);
        self::assertFalse($rows[0]['all_day']);
    }

    /**
     * A timed event spanning several days collapses to the same rule: one
     * block on its start day, clipped at midnight. 10:00 on the 26th to 10:00
     * on the 28th (48 hours) draws 14 hours tall — from 10:00 to midnight —
     * and the true end still reaches `end_time` for the details panel.
     */
    public function testATimedEventSpanningSeveralDaysIsAlsoClippedAtMidnightOnItsStartDay(): void
    {
        $rows = $this->rows($this->calendar(
            "BEGIN:VEVENT\r\nUID:i\r\nDTSTART:20260826T080000Z\r\nDTEND:20260828T080000Z\r\n"
            . "SUMMARY:Long haul\r\nEND:VEVENT\r\n"
        ));

        self::assertSame('2026-08-26', $rows[0]['start_date']);
        self::assertSame('2026-08-26', $rows[0]['end_date']);
        self::assertSame('10:00:00', $rows[0]['start_time']);
        self::assertSame('10:00:00', $rows[0]['end_time']);
        self::assertSame(14 * 60, $rows[0]['duration_minutes']);
        self::assertFalse($rows[0]['all_day']);
    }

    /**
     * A calendar shared as free/busy publishes no SUMMARY. Empty is a real
     * answer; the chip resolves the words, because this class is pure.
     */
    public function testAnEventWithNoSummaryIsKeptWithAnEmptyTitle(): void
    {
        $rows = $this->rows($this->calendar(
            "BEGIN:VEVENT\r\nUID:i\r\nDTSTART;VALUE=DATE:20260826\r\nDTEND;VALUE=DATE:20260827\r\nEND:VEVENT\r\n"
        ));

        self::assertCount(1, $rows);
        self::assertSame('', $rows[0]['title']);
    }

    /**
     * Only what falls in the window is expanded — an unbounded recurrence is
     * bounded by the two dates, not filtered afterwards.
     */
    public function testAnUnboundedRecurrenceIsCutToTheWindow(): void
    {
        $rows = $this->rows($this->calendar(
            "BEGIN:VEVENT\r\nUID:j\r\nDTSTART;VALUE=DATE:20260810\r\nDTEND;VALUE=DATE:20260811\r\n"
            . "RRULE:FREQ=DAILY\r\nSUMMARY:Every day for ever\r\nEND:VEVENT\r\n",
        ), '2026-08-10', '2026-08-20');

        // Eleven days inclusive, and no attempt to expand to the end of time.
        self::assertGreaterThanOrEqual(10, count($rows));
        self::assertLessThanOrEqual(12, count($rows));
    }

    /**
     * ⚠️ THE COMMONEST MISTAKE A READER MAKES, and it must not look like a bug
     * in us: pasting the calendar's WEB page, which answers 200 with a sign-in
     * form.
     */
    public function testAnHtmlPageIsRefusedAsNotACalendar(): void
    {
        $this->expectException(IcsUnreadable::class);

        $this->rows('<!doctype html><html><body>Please sign in</body></html>');
    }

    public function testAnEmptyBodyIsRefused(): void
    {
        $this->expectException(IcsUnreadable::class);

        $this->rows('   ');
    }
}
