<?php

namespace Tests\Unit\Tasks;

use App\Services\Google\GoogleEventNormaliser;
use DateTimeZone;
use PHPUnit\Framework\TestCase;

/**
 * What Google sends, and what this product stores.
 *
 * ⚠️ NONE OF THE FAILURES THIS GUARDS AGAINST THROW. Every one of them stores a
 * row that looks perfectly reasonable and draws the wrong thing — a birthday a
 * day long than it is, a meeting on the wrong day, a chip nobody can explain —
 * and reaches us months later as "the calendar is wrong somewhere".
 *
 *   - Google's all-day `end.date` is EXCLUSIVE and ours is not.
 *   - A `dateTime` carries an offset and the columns hold local wall time.
 *   - A cancelled instance of a repeating event is still in the answer.
 *   - A meeting the reader declined is still in the answer, for ever.
 *   - `htmlLink` is a third party's string on its way into an `href`.
 *
 * Run with:
 *   docker exec sentient-os-app php vendor/bin/phpunit tests/Unit/Tasks/GoogleEventNormaliserTest.php
 */
final class GoogleEventNormaliserTest extends TestCase
{
    private const ZONE = 'Europe/Rome';

    /**
     * @param array<string, mixed> $event
     * @return array<string, mixed>|null
     */
    private function normalise(array $event): ?array
    {
        return GoogleEventNormaliser::from(
            $event + ['id' => 'evt-1'],
            new DateTimeZone(self::ZONE)
        );
    }

    /**
     * A one-day all-day event arrives with tomorrow's date as its end, because
     * Google's is exclusive. Stored verbatim, every birthday and holiday on the
     * grid would be drawn as a two-day bar.
     */
    public function testAllDayEndDateIsExclusiveAndComesBackByOne(): void
    {
        $row = $this->normalise([
            'start' => ['date' => '2026-08-26'],
            'end' => ['date' => '2026-08-27'],
        ]);

        self::assertNotNull($row);
        self::assertSame('2026-08-26', $row['start_date']);
        self::assertSame('2026-08-26', $row['end_date']);
        self::assertTrue($row['all_day']);
        self::assertNull($row['start_time']);
        self::assertNull($row['duration_minutes']);
    }

    /**
     * And a real multi-day one keeps the days it actually covers.
     */
    public function testAllDayAcrossThreeDaysKeepsThree(): void
    {
        $row = $this->normalise([
            'start' => ['date' => '2026-08-26'],
            'end' => ['date' => '2026-08-29'],
        ]);

        self::assertSame('2026-08-26', $row['start_date']);
        self::assertSame('2026-08-28', $row['end_date']);
    }

    /**
     * ⚠️ A MALFORMED OR MISSING END MUST NOT INVERT THE PAIR. `end` before
     * `start` would make CalendarSpans draw a bar backwards.
     */
    public function testAllDayWithNoUsableEndIsOneDay(): void
    {
        foreach ([[], ['date' => ''], ['date' => 'not-a-date'], ['date' => '2026-08-20']] as $end) {
            $row = $this->normalise([
                'start' => ['date' => '2026-08-26'],
                'end' => $end,
            ]);

            self::assertSame('2026-08-26', $row['start_date']);
            self::assertSame('2026-08-26', $row['end_date']);
        }
    }

    /**
     * A timed event is CONVERTED to the application's zone, not reinterpreted
     * in it. 23:30 UTC is half past one the next morning in Rome, and the cell
     * it is drawn in has to be the one the reader will be in the meeting on.
     */
    public function testTimedEventIsConvertedToTheApplicationZone(): void
    {
        $row = $this->normalise([
            'start' => ['dateTime' => '2026-08-26T23:30:00Z'],
            'end' => ['dateTime' => '2026-08-27T00:30:00Z'],
        ]);

        self::assertFalse($row['all_day']);
        self::assertSame('2026-08-27', $row['start_date']);
        self::assertSame('01:30:00', $row['start_time']);
        self::assertSame('02:30:00', $row['end_time']);
        self::assertSame(60, $row['duration_minutes']);
    }

    /**
     * An offset that is not UTC is the common case — Google sends the
     * organiser's.
     */
    public function testTimedEventWithAnOffsetIsConvertedToo(): void
    {
        $row = $this->normalise([
            'start' => ['dateTime' => '2026-08-26T09:00:00-04:00'],
            'end' => ['dateTime' => '2026-08-26T10:00:00-04:00'],
        ]);

        // 09:00 in New York is 15:00 in Rome.
        self::assertSame('2026-08-26', $row['start_date']);
        self::assertSame('15:00:00', $row['start_time']);
        self::assertSame(60, $row['duration_minutes']);
    }

    /**
     * ⚠️ OWNER DECISION 2026-09-25: A TIMED EVENT CROSSING MIDNIGHT IS A TIMED
     * BLOCK ON ITS START DAY, CLIPPED AT 24:00 — never a bar in the all-day
     * band. 23:00–01:00 draws on its start day, one hour tall; the true end
     * (01:00) survives in `end_time` for the details panel.
     */
    public function testTimedEventCrossingMidnightIsATimedBlockClippedAtMidnight(): void
    {
        $row = $this->normalise([
            'start' => ['dateTime' => '2026-08-26T23:00:00+02:00'],
            'end' => ['dateTime' => '2026-08-27T01:00:00+02:00'],
        ]);

        self::assertSame('2026-08-26', $row['start_date']);
        self::assertSame('2026-08-26', $row['end_date']);
        self::assertSame('23:00:00', $row['start_time']);
        self::assertSame('01:00:00', $row['end_time']);
        self::assertSame(60, $row['duration_minutes']);
        self::assertFalse($row['all_day']);
    }

    /**
     * A timed event spanning several days collapses to the same rule: one
     * block on its start day, clipped at midnight. 10:00 on the 26th to 10:00
     * on the 28th (48 hours) draws 14 hours tall, and the true end still
     * reaches `end_time` for the details panel.
     */
    public function testTimedEventSpanningSeveralDaysIsAlsoClippedAtMidnightOnItsStartDay(): void
    {
        $row = $this->normalise([
            'start' => ['dateTime' => '2026-08-26T10:00:00+02:00'],
            'end' => ['dateTime' => '2026-08-28T10:00:00+02:00'],
        ]);

        self::assertSame('2026-08-26', $row['start_date']);
        self::assertSame('2026-08-26', $row['end_date']);
        self::assertSame('10:00:00', $row['start_time']);
        self::assertSame('10:00:00', $row['end_time']);
        self::assertSame(14 * 60, $row['duration_minutes']);
        self::assertFalse($row['all_day']);
    }

    /**
     * An end before its start is not a negative length.
     */
    public function testTimedEventWithAnInvertedPairIsAMoment(): void
    {
        $row = $this->normalise([
            'start' => ['dateTime' => '2026-08-26T14:00:00+02:00'],
            'end' => ['dateTime' => '2026-08-26T13:00:00+02:00'],
        ]);

        self::assertSame('14:00:00', $row['start_time']);
        self::assertSame(0, $row['duration_minutes']);
    }

    /**
     * A `cancelled` row is refused whatever put it in front of this. The fetch
     * asks for `showDeleted=false` with `singleEvents=true`, which is the pair
     * that makes Google drop cancelled instances — so this is the guard for the
     * day somebody changes one of those two parameters, and the thing it stops
     * is a meeting that was called off being drawn as though it were not.
     */
    public function testCancelledEventIsNotStored(): void
    {
        self::assertNull($this->normalise([
            'status' => 'cancelled',
            'start' => ['date' => '2026-08-26'],
            'end' => ['date' => '2026-08-27'],
        ]));
    }

    /**
     * A meeting the reader declined stays in Google's answer for ever. Drawing
     * it fills a week with the things somebody said no to.
     */
    public function testEventDeclinedBySelfIsNotStored(): void
    {
        self::assertNull($this->normalise([
            'start' => ['dateTime' => '2026-08-26T09:00:00Z'],
            'end' => ['dateTime' => '2026-08-26T10:00:00Z'],
            'attendees' => [
                ['email' => 'someone@example.test', 'responseStatus' => 'accepted'],
                ['email' => 'me@example.test', 'self' => true, 'responseStatus' => 'declined'],
            ],
        ]));
    }

    /**
     * ⚠️ AND SOMEBODY ELSE'S REFUSAL IS NOT THE READER'S. Without the `self`
     * check, one colleague declining would take the meeting off everybody's
     * calendar.
     */
    public function testAnotherAttendeeDecliningChangesNothing(): void
    {
        $row = $this->normalise([
            'start' => ['dateTime' => '2026-08-26T09:00:00Z'],
            'end' => ['dateTime' => '2026-08-26T10:00:00Z'],
            'attendees' => [
                ['email' => 'someone@example.test', 'responseStatus' => 'declined'],
                ['email' => 'me@example.test', 'self' => true, 'responseStatus' => 'accepted'],
            ],
        ]);

        self::assertNotNull($row);
    }

    /**
     * A row with no id, or no start at all, is not an event.
     */
    public function testUnusableRowsAreRefused(): void
    {
        self::assertNull(GoogleEventNormaliser::from(
            ['start' => ['date' => '2026-08-26']],
            new DateTimeZone(self::ZONE)
        ));

        self::assertNull($this->normalise(['end' => ['date' => '2026-08-27']]));
        self::assertNull($this->normalise(['start' => ['dateTime' => 'nonsense']]));
    }

    /**
     * ⚠️ THE LINK IS A THIRD PARTY'S STRING ON ITS WAY INTO AN `href`, and every
     * one of these is drawn as a chip with no link rather than as a chip with
     * that one.
     */
    public function testOnlyHttpsGoogleLinksSurvive(): void
    {
        $refused = [
            'javascript:alert(1)',
            'http://www.google.com/calendar',
            'https://notgoogle.com/calendar',
            'https://google.com.evil.example/calendar',
            '//www.google.com/calendar',
            '',
        ];

        foreach ($refused as $link) {
            $row = $this->normalise([
                'start' => ['date' => '2026-08-26'],
                'end' => ['date' => '2026-08-27'],
                'htmlLink' => $link,
            ]);

            self::assertNull($row['html_link'], $link . ' should not reach an href');
        }

        foreach (['https://google.com/x', 'https://www.google.com/calendar/event?eid=abc'] as $link) {
            $row = $this->normalise([
                'start' => ['date' => '2026-08-26'],
                'end' => ['date' => '2026-08-27'],
                'htmlLink' => $link,
            ]);

            self::assertSame($link, $row['html_link']);
        }
    }

    /**
     * An event on a calendar shared as free/busy has no summary at all. Empty
     * is a real answer — the chip resolves the words, because this class is
     * pure and the unit harness boots no container.
     */
    public function testMissingSummaryIsAnEmptyTitleAndNotAFailure(): void
    {
        $row = $this->normalise([
            'start' => ['date' => '2026-08-26'],
            'end' => ['date' => '2026-08-27'],
        ]);

        self::assertSame('', $row['title']);
    }

    /**
     * The columns are varchar(255) and varchar(500).
     */
    public function testTitleAndLinkAreCutToTheColumns(): void
    {
        $row = $this->normalise([
            'summary' => str_repeat('a', 400),
            'start' => ['date' => '2026-08-26'],
            'end' => ['date' => '2026-08-27'],
            'htmlLink' => 'https://www.google.com/calendar/event?eid=' . str_repeat('b', 600),
        ]);

        self::assertSame(GoogleEventNormaliser::TITLE_MAX, mb_strlen($row['title']));
        self::assertLessThanOrEqual(GoogleEventNormaliser::LINK_MAX, mb_strlen((string) $row['html_link']));
    }
}
