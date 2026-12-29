<?php

namespace Tests\Unit\Tasks;

use App\Services\TaskIcsCalendar;
use App\Services\TaskIcsEvent;
use DateTimeImmutable;
use DateTimeZone;
use PHPUnit\Framework\TestCase;

/**
 * The bytes a third-party calendar reads.
 *
 * ⚠️ THE FAILURES THIS GUARDS AGAINST ARE NOT EXCEPTIONS. A calendar that is
 * malformed in any of these ways still returns 200, and the client either draws
 * the wrong week or silently imports nothing — which reaches us as "the feed
 * does not work", weeks later, from somebody who cannot tell us more.
 *
 *   - CRLF, everywhere. A bare LF calendar is rejected outright by several
 *     clients.
 *   - Timed instants in UTC, so no VTIMEZONE has to travel with them.
 *   - TRANSP:TRANSPARENT, or a healthy backlog books out the reader's week for
 *     everybody checking their availability.
 *   - Commas and semicolons escaped in TEXT and NOT in the URL.
 *
 * Run with:
 *   docker exec sentient-os-app php vendor/bin/phpunit tests/Unit/Tasks/TaskIcsCalendarTest.php
 */
final class TaskIcsCalendarTest extends TestCase
{
    private const ZONE = 'Europe/Rome';

    /**
     * @param array<string, mixed> $task
     * @param string|null $url
     * @return string
     */
    private function render(array $task, ?string $url = null): string
    {
        $event = TaskIcsEvent::from($task, self::ZONE, $url);

        return TaskIcsCalendar::render(
            $event === null ? [] : [$event],
            'My tasks',
            'example.test',
            self::ZONE,
            new DateTimeImmutable('2026-03-01 10:00:00', new DateTimeZone('UTC'))
        );
    }

    public function test_the_document_is_a_calendar_and_every_line_ends_crlf(): void
    {
        $ics = $this->render(['id' => 1, 'title' => 'Thing', 'due_date' => '2026-03-04']);

        $this->assertStringStartsWith("BEGIN:VCALENDAR\r\n", $ics);
        $this->assertStringEndsWith("END:VCALENDAR\r\n", $ics);
        $this->assertSame(0, preg_match('/(?<!\r)\n/', $ics), 'A bare LF is in the document.');
    }

    public function test_it_names_itself_and_asks_to_be_refetched(): void
    {
        $ics = $this->render(['id' => 2, 'due_date' => '2026-03-04']);

        $this->assertStringContainsString("X-WR-CALNAME:My tasks\r\n", $ics);
        $this->assertStringContainsString("X-WR-TIMEZONE:Europe/Rome\r\n", $ics);
        $this->assertStringContainsString('REFRESH-INTERVAL;VALUE=DURATION:' . TaskIcsCalendar::REFRESH, $ics);
        $this->assertStringContainsString('X-PUBLISHED-TTL:' . TaskIcsCalendar::REFRESH, $ics);
    }

    public function test_an_all_day_task_is_a_date_and_not_an_instant(): void
    {
        $ics = $this->render(['id' => 3, 'title' => 'Paperwork', 'due_date' => '2026-03-04']);

        $this->assertStringContainsString("DTSTART;VALUE=DATE:20260304\r\n", $ics);
        $this->assertStringContainsString("DTEND;VALUE=DATE:20260305\r\n", $ics);
    }

    public function test_a_timed_task_goes_out_in_utc_so_no_timezone_travels_with_it(): void
    {
        $ics = $this->render([
            'id' => 4,
            'title' => 'Call',
            'due_date' => '2026-03-04',
            'due_time' => '15:30',
        ]);

        // 15:30 in Rome is 14:30Z in March.
        $this->assertStringContainsString("DTSTART:20260304T143000Z\r\n", $ics);
        $this->assertStringContainsString("DTEND:20260304T153000Z\r\n", $ics);
        $this->assertStringNotContainsString('BEGIN:VTIMEZONE', $ics);
    }

    public function test_a_task_never_books_out_the_readers_day(): void
    {
        $ics = $this->render(['id' => 5, 'due_date' => '2026-03-04']);

        $this->assertStringContainsString("TRANSP:TRANSPARENT\r\n", $ics);
    }

    /**
     * ⚠️ AND A TIME BLOCK DOES, which is the one place this renderer draws two
     * different sentences about the same day. An hour somebody SET ASIDE is
     * exactly the hour a colleague's find-a-time must not book over; a deadline
     * is not. The key is read off the event, and an event that does not carry
     * it is transparent — so every shape written before it existed is unchanged.
     */
    public function test_an_event_that_asks_to_be_busy_is_drawn_as_busy(): void
    {
        $ics = TaskIcsCalendar::render(
            [
                TaskIcsEvent::fromTimeBlock([
                    'id' => 9,
                    'title' => 'Deep work',
                    'block_date' => '2026-03-04',
                    'start_time' => '09:00:00',
                    'duration_minutes' => 60,
                ], self::ZONE),
            ],
            'My tasks',
            'example.test',
            self::ZONE,
            new DateTimeImmutable('2026-03-01 10:00:00', new DateTimeZone('UTC'))
        );

        $this->assertStringContainsString("TRANSP:OPAQUE\r\n", $ics);
        $this->assertStringNotContainsString("TRANSP:TRANSPARENT\r\n", $ics);
        $this->assertStringContainsString("UID:block-9@example.test\r\n", $ics);
    }

    public function test_text_is_escaped_and_a_url_is_not(): void
    {
        $ics = $this->render(
            ['id' => 6, 'title' => 'Buy milk, bread; eggs', 'due_date' => '2026-03-04'],
            'https://example.test/items/6/open?a=1,2'
        );

        $this->assertStringContainsString('SUMMARY:Buy milk\\, bread\\; eggs', $ics);
        $this->assertStringContainsString('URL;VALUE=URI:https://example.test/items/6/open?a=1,2', $ics);
    }

    public function test_a_long_line_is_folded_without_splitting_a_character(): void
    {
        $ics = $this->render([
            'id' => 7,
            // Accented, so a naive 75-CHARACTER fold would cut mid-sequence.
            'title' => str_repeat('perché ', 30),
            'due_date' => '2026-03-04',
        ]);

        foreach (explode("\r\n", $ics) as $line) {
            $this->assertLessThanOrEqual(75, strlen($line), 'A content line is over 75 octets.');
        }

        // And the text survives the folding: unfolding is removing CRLF + space.
        $unfolded = str_replace("\r\n ", '', $ics);
        $this->assertStringContainsString('perché perché', $unfolded);
    }

    public function test_an_alarm_is_written_as_an_offset_a_client_understands(): void
    {
        $ics = $this->render([
            'id' => 8,
            'title' => 'Call',
            'due_date' => '2026-03-04',
            'due_time' => '09:00',
            'reminder_offsets_minutes' => [30],
        ]);

        $this->assertStringContainsString("BEGIN:VALARM\r\n", $ics);
        $this->assertStringContainsString("TRIGGER:-PT30M\r\n", $ics);
        $this->assertStringContainsString("END:VALARM\r\n", $ics);
    }

    public function test_a_reminder_at_the_moment_it_is_due_is_not_written_as_minus_nothing(): void
    {
        $ics = $this->render([
            'id' => 9,
            'due_date' => '2026-03-04',
            'due_time' => '09:00',
            'reminder_offsets_minutes' => [0],
        ]);

        $this->assertStringContainsString("TRIGGER:PT0S\r\n", $ics);
    }

    public function test_an_exact_time_reminder_is_an_absolute_trigger_beside_the_offsets(): void
    {
        $ics = $this->render([
            'id' => 10,
            'due_date' => '2026-03-04',
            'due_time' => '09:00',
            'reminder_offsets_minutes' => [30, 5],
            'reminder_ats' => ['2026-03-03T18:00:00+01:00'],
        ]);

        $this->assertStringContainsString("TRIGGER:-PT30M\r\n", $ics);
        $this->assertStringContainsString("TRIGGER:-PT5M\r\n", $ics);
        $this->assertStringContainsString("TRIGGER;VALUE=DATE-TIME:20260303T170000Z\r\n", $ics);
        $this->assertSame(3, substr_count($ics, 'BEGIN:VALARM'));

        // An instant needs no hour on the event, so it rides an all-day one too.
        $allDay = $this->render(['id' => 11, 'due_date' => '2026-03-04', 'reminder_ats' => ['2026-03-03T17:00:00Z']]);
        $this->assertStringContainsString("TRIGGER;VALUE=DATE-TIME:20260303T170000Z\r\n", $allDay);
    }

    public function test_an_empty_calendar_is_still_a_calendar(): void
    {
        $ics = TaskIcsCalendar::render(
            [],
            'Nothing',
            'example.test',
            self::ZONE,
            new DateTimeImmutable('2026-03-01 10:00:00', new DateTimeZone('UTC'))
        );

        $this->assertStringContainsString('BEGIN:VCALENDAR', $ics);
        $this->assertStringNotContainsString('BEGIN:VEVENT', $ics);
    }

    /**
     * ⚠️ THE PROPERTY A RESCHEDULE TRAVELS ON. Outlook and several CalDAV
     * bridges decide whether a UID they already hold is a newer revision by
     * SEQUENCE alone — absent, it reads as 0 on every fetch and the event stays
     * on the day it was first drawn, for ever, while the feed keeps answering
     * 200 with a perfectly correct DTSTART.
     */
    public function test_every_event_carries_a_sequence_that_rises_when_the_task_is_written(): void
    {
        $early = $this->render(['id' => 11, 'due_date' => '2026-03-04', 'updated_at' => '2026-03-01 08:00:00']);
        $later = $this->render(['id' => 11, 'due_date' => '2026-03-11', 'updated_at' => '2026-03-02 08:00:00']);

        $this->assertMatchesRegularExpression('/\r\nSEQUENCE:\d+\r\n/', $early);

        preg_match('/SEQUENCE:(\d+)/', $early, $was);
        preg_match('/SEQUENCE:(\d+)/', $later, $now);

        $this->assertGreaterThan((int) $was[1], (int) $now[1]);
    }

    public function test_a_sequence_is_never_negative_and_never_overflows_a_signed_int(): void
    {
        $ancient = TaskIcsEvent::sequenceOf(new DateTimeImmutable('1970-01-01 00:00:00', new DateTimeZone('UTC')));
        $future = TaskIcsEvent::sequenceOf(new DateTimeImmutable('2126-01-01 00:00:00', new DateTimeZone('UTC')));

        $this->assertSame(0, $ancient);
        $this->assertLessThan(2147483647, $future);
    }

    /**
     * ⚠️ NAME IS TEXT AND X-WR-CALNAME IS NOT. The X- property is outside the
     * spec and the clients that read it mostly do not unescape it, so a name
     * with a comma would sit in the sidebar as `Ops\, everything` — backslash
     * and all — for as long as the subscription lives.
     */
    public function test_the_non_standard_calendar_name_is_not_text_escaped(): void
    {
        $ics = TaskIcsCalendar::render(
            [],
            'Ops, everything',
            'example.test',
            self::ZONE,
            new DateTimeImmutable('2026-03-01 10:00:00', new DateTimeZone('UTC'))
        );

        $this->assertStringContainsString("X-WR-CALNAME:Ops, everything\r\n", $ics);
        $this->assertStringContainsString('NAME:Ops\, everything', $ics);
    }

    public function test_a_line_break_in_a_name_cannot_end_the_header_early(): void
    {
        $ics = TaskIcsCalendar::render(
            [],
            "Ops\nX-EVIL:yes",
            'example.test',
            self::ZONE,
            new DateTimeImmutable('2026-03-01 10:00:00', new DateTimeZone('UTC'))
        );

        $this->assertStringNotContainsString("\r\nX-EVIL:", $ics);
        $this->assertStringContainsString('X-WR-CALNAME:Ops X-EVIL:yes', $ics);
    }

    public function test_the_uid_carries_the_instance_so_two_instances_do_not_collide(): void
    {
        $ics = $this->render(['id' => 10, 'due_date' => '2026-03-04']);

        $this->assertStringContainsString("UID:task-10@example.test\r\n", $ics);
    }
}
