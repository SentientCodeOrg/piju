<?php

namespace Tests\Unit\Tasks;

use App\Models\Task;
use App\Services\TaskIcsEvent;
use DateTimeImmutable;
use PHPUnit\Framework\TestCase;

/**
 * One task, placed on a calendar.
 *
 * Four things are worth pinning, and each is a way a calendar quietly lies
 * about a deadline rather than a way it crashes:
 *
 *   1. An all-day DTEND is EXCLUSIVE. A one-day task ends the NEXT day, or
 *      every task in the feed is drawn a day short — and a single-day one is
 *      not drawn at all.
 *   2. A task with a START before its due date is a BAR, not an hour on the
 *      last day, which is the rule CalendarSpans already enforces on screen.
 *   3. A wall clock is read in the reader's zone. The stored `due_time` is not
 *      UTC, and reading it as UTC moves every afternoon deadline by two hours.
 *   4. A task with no date at all is not an event. There is nowhere to put it.
 *
 * Run with:
 *   docker exec sentient-os-app php vendor/bin/phpunit tests/Unit/Tasks/TaskIcsEventTest.php
 */
final class TaskIcsEventTest extends TestCase
{
    private const ZONE = 'Europe/Rome';

    // ------------------------------------------------------------- all-day

    public function test_a_task_with_only_a_due_date_is_one_all_day_event(): void
    {
        $event = TaskIcsEvent::from(['id' => 7, 'title' => 'File the return', 'due_date' => '2026-03-04'], self::ZONE);

        $this->assertNotNull($event);
        $this->assertTrue($event['allDay']);
        $this->assertSame('2026-03-04', $event['start']->format('Y-m-d'));
        // Exclusive: the day AFTER the one day it occupies.
        $this->assertSame('2026-03-05', $event['end']->format('Y-m-d'));
    }

    public function test_a_start_before_the_due_date_is_a_bar_across_every_day_it_runs(): void
    {
        $event = TaskIcsEvent::from([
            'id' => 8,
            'title' => 'Audit',
            'start_date' => '2026-03-02',
            'due_date' => '2026-03-06',
        ], self::ZONE);

        $this->assertTrue($event['allDay']);
        $this->assertSame('2026-03-02', $event['start']->format('Y-m-d'));
        $this->assertSame('2026-03-07', $event['end']->format('Y-m-d'));
    }

    public function test_a_start_on_the_due_date_is_one_day_and_not_a_bar(): void
    {
        $event = TaskIcsEvent::from([
            'id' => 9,
            'title' => 'One day',
            'start_date' => '2026-03-06',
            'due_date' => '2026-03-06',
        ], self::ZONE);

        $this->assertSame('2026-03-06', $event['start']->format('Y-m-d'));
        $this->assertSame('2026-03-07', $event['end']->format('Y-m-d'));
    }

    public function test_a_start_after_the_due_date_never_produces_an_event_that_ends_before_it_begins(): void
    {
        $event = TaskIcsEvent::from([
            'id' => 10,
            'title' => 'Bad data',
            'start_date' => '2026-03-09',
            'due_date' => '2026-03-06',
        ], self::ZONE);

        $this->assertTrue($event['end'] > $event['start']);
        $this->assertSame('2026-03-06', $event['start']->format('Y-m-d'));
    }

    public function test_a_start_with_no_due_date_is_still_a_date(): void
    {
        $event = TaskIcsEvent::from(['id' => 11, 'title' => 'Begins Monday', 'start_date' => '2026-03-02'], self::ZONE);

        $this->assertNotNull($event);
        $this->assertSame('2026-03-02', $event['start']->format('Y-m-d'));
    }

    public function test_a_task_with_no_date_is_not_an_event(): void
    {
        $this->assertNull(TaskIcsEvent::from(['id' => 12, 'title' => 'Someday'], self::ZONE));
    }

    public function test_a_row_with_no_id_is_not_an_event(): void
    {
        $this->assertNull(TaskIcsEvent::from(['title' => 'Orphan', 'due_date' => '2026-03-04'], self::ZONE));
    }

    public function test_an_impossible_date_is_not_read_as_the_month_rolling_over(): void
    {
        // PHP accepts 2026-02-30 and hands back 2 March.
        $this->assertNull(TaskIcsEvent::from(['id' => 13, 'due_date' => '2026-02-30'], self::ZONE));
    }

    // --------------------------------------------------------------- timed

    public function test_a_due_time_makes_a_timed_event_in_the_readers_zone(): void
    {
        $event = TaskIcsEvent::from([
            'id' => 14,
            'title' => 'Call the bank',
            'due_date' => '2026-03-04',
            'due_time' => '15:30',
        ], self::ZONE);

        $this->assertFalse($event['allDay']);
        $this->assertSame('2026-03-04 15:30', $event['start']->format('Y-m-d H:i'));
        $this->assertSame('Europe/Rome', $event['start']->getTimezone()->getName());
        // Nobody said how long, so it is drawn as the agenda's default hour.
        $this->assertSame('2026-03-04 16:30', $event['end']->format('Y-m-d H:i'));
    }

    public function test_a_duration_is_honoured_and_never_spills_past_midnight(): void
    {
        $event = TaskIcsEvent::from([
            'id' => 15,
            'due_date' => '2026-03-04',
            'due_time' => '23:00',
            'duration_minutes' => 240,
        ], self::ZONE);

        $this->assertSame('2026-03-05 00:00', $event['end']->format('Y-m-d H:i'));
    }

    public function test_a_span_keeps_the_hour_in_its_description_rather_than_losing_it(): void
    {
        $event = TaskIcsEvent::from([
            'id' => 16,
            'title' => 'Fortnight',
            'start_date' => '2026-03-02',
            'due_date' => '2026-03-06',
            'due_time' => '15:00',
        ], self::ZONE);

        $this->assertTrue($event['allDay']);
        $this->assertStringContainsString('15:00', $event['description']);
    }

    public function test_a_malformed_clock_is_read_as_no_clock_at_all(): void
    {
        $event = TaskIcsEvent::from([
            'id' => 17,
            'due_date' => '2026-03-04',
            'due_time' => '25:99',
        ], self::ZONE);

        $this->assertTrue($event['allDay']);
    }

    // -------------------------------------------------------------- facts

    public function test_a_finished_task_is_marked_and_not_cancelled(): void
    {
        $event = TaskIcsEvent::from([
            'id' => 18,
            'title' => 'Done thing',
            'due_date' => '2026-03-04',
            'completed_at' => '2026-03-04 09:00:00',
        ], self::ZONE);

        $this->assertTrue($event['done']);
        $this->assertSame(TaskIcsEvent::DONE_PREFIX . 'Done thing', $event['summary']);
    }

    public function test_the_uid_is_the_task_and_survives_a_reschedule(): void
    {
        $monday = TaskIcsEvent::from(['id' => 19, 'due_date' => '2026-03-02'], self::ZONE);
        $friday = TaskIcsEvent::from(['id' => 19, 'due_date' => '2026-03-06'], self::ZONE);

        $this->assertSame('task-19', $monday['uid']);
        $this->assertSame($monday['uid'], $friday['uid']);
    }

    public function test_the_space_and_the_labels_are_categories(): void
    {
        $event = TaskIcsEvent::from([
            'id' => 20,
            'due_date' => '2026-03-04',
            'space_name' => 'Fundraising',
            'labels' => ['urgent', 'grants', 'urgent'],
        ], self::ZONE);

        $this->assertSame(['Fundraising', 'urgent', 'grants'], $event['categories']);
    }

    public function test_only_a_priority_that_is_not_normal_is_stated(): void
    {
        $this->assertNull(TaskIcsEvent::priorityOf(Task::PRIORITY_MEDIUM));
        $this->assertSame(1, TaskIcsEvent::priorityOf(Task::PRIORITY_URGENT));
        $this->assertSame(7, TaskIcsEvent::priorityOf(Task::PRIORITY_LOW));
        $this->assertNull(TaskIcsEvent::priorityOf('invented'));
    }

    public function test_an_alarm_only_rides_on_a_timed_event(): void
    {
        $timed = TaskIcsEvent::from([
            'id' => 21,
            'due_date' => '2026-03-04',
            'due_time' => '09:00',
            'reminder_offsets_minutes' => [30],
        ], self::ZONE);

        $allDay = TaskIcsEvent::from([
            'id' => 22,
            'due_date' => '2026-03-04',
            'reminder_offsets_minutes' => [30],
        ], self::ZONE);

        $this->assertSame([30], $timed['alarmMinutes']);
        $this->assertNull($allDay['alarmMinutes']);
    }

    public function test_a_reminder_at_the_moment_it_is_due_is_not_the_same_as_no_reminder(): void
    {
        $this->assertSame(0, TaskIcsEvent::alarmMinutes(0));
        $this->assertNull(TaskIcsEvent::alarmMinutes(null));
        $this->assertNull(TaskIcsEvent::alarmMinutes(-15));
    }

    public function test_the_stamp_prefers_the_rows_own_timestamps(): void
    {
        $fallback = new DateTimeImmutable('2020-01-01 00:00:00');

        $event = TaskIcsEvent::from([
            'id' => 23,
            'due_date' => '2026-03-04',
            'updated_at' => '2026-03-01 08:00:00',
        ], self::ZONE, null, $fallback);

        $this->assertSame('2026-03-01 08:00', $event['stamp']->format('Y-m-d H:i'));
    }

    public function test_a_row_with_no_timestamps_falls_back_rather_than_moving_every_fetch(): void
    {
        $fallback = new DateTimeImmutable('2026-02-02 10:00:00');

        $event = TaskIcsEvent::from(['id' => 24, 'due_date' => '2026-03-04'], self::ZONE, null, $fallback);

        $this->assertSame('2026-02-02 10:00', $event['stamp']->format('Y-m-d H:i'));
    }

    public function test_the_task_link_is_carried_where_a_client_can_show_it(): void
    {
        $event = TaskIcsEvent::from(
            ['id' => 25, 'title' => 'Linked', 'due_date' => '2026-03-04'],
            self::ZONE,
            'https://example.test/items/25/open'
        );

        $this->assertSame('https://example.test/items/25/open', $event['url']);
        $this->assertStringContainsString('https://example.test/items/25/open', $event['description']);
    }

    public function test_an_unusable_zone_does_not_take_the_event_down_with_it(): void
    {
        $event = TaskIcsEvent::from(['id' => 26, 'due_date' => '2026-03-04'], 'Not/AZone');

        $this->assertNotNull($event);
        $this->assertSame('2026-03-04', $event['start']->format('Y-m-d'));
    }

    // ---------------------------------------------------------- time blocks

    /**
     * ⚠️ NO ALL-DAY BRANCH, AND THAT IS THE POINT. Everything above has to talk
     * a task into an event; a block already is one — a date, a start and a
     * length, none of them optional — so there is nothing here to decide.
     */
    public function test_a_block_is_a_timed_event_at_its_own_hour_and_length(): void
    {
        $event = TaskIcsEvent::fromTimeBlock([
            'id' => 42,
            'title' => 'Deep work',
            'block_date' => '2026-03-04',
            'start_time' => '09:00:00',
            'duration_minutes' => 90,
        ], self::ZONE);

        $this->assertNotNull($event);
        $this->assertFalse($event['allDay']);
        $this->assertSame('2026-03-04 09:00', $event['start']->format('Y-m-d H:i'));
        $this->assertSame('2026-03-04 10:30', $event['end']->format('Y-m-d H:i'));
        $this->assertSame('Europe/Rome', $event['start']->getTimezone()->getName());
    }

    /**
     * ⚠️ ITS OWN UID NAMESPACE. `task-7` and `block-7` are two different events
     * in one calendar; deriving a block's identity from its task's would make
     * the two collide the moment somebody plans an hour for task 7.
     */
    public function test_a_block_carries_its_own_uid_namespace(): void
    {
        $task = TaskIcsEvent::from(['id' => 7, 'due_date' => '2026-03-04'], self::ZONE);
        $block = TaskIcsEvent::fromTimeBlock([
            'id' => 7,
            'title' => 'Deep work',
            'block_date' => '2026-03-04',
            'start_time' => '09:00:00',
            'duration_minutes' => 60,
        ], self::ZONE);

        $this->assertSame('task-7', $task['uid']);
        $this->assertSame('block-7', $block['uid']);
    }

    /**
     * ⚠️ OPAQUE, WHERE A TASK IS TRANSPARENT. An hour somebody set aside is
     * exactly the hour a colleague's find-a-time must not book over; a healthy
     * backlog is not. The task shape says nothing at all, which the renderer
     * reads as transparent — so every event written before this key existed is
     * unchanged.
     */
    public function test_a_block_asks_to_be_drawn_as_busy_and_a_task_does_not(): void
    {
        $block = TaskIcsEvent::fromTimeBlock([
            'id' => 42,
            'title' => 'Deep work',
            'block_date' => '2026-03-04',
            'start_time' => '09:00:00',
            'duration_minutes' => 60,
        ], self::ZONE);

        $this->assertFalse($block['transparent']);
        $this->assertArrayNotHasKey(
            'transparent',
            TaskIcsEvent::from(['id' => 7, 'due_date' => '2026-03-04'], self::ZONE)
        );
    }

    /**
     * ⚠️ THE SAME `✓ ` A FINISHED TASK CARRIES, and never `STATUS:CANCELLED` —
     * clients strike through or hide a cancelled event, which would empty the
     * past of a calendar somebody turned blocks on to see.
     */
    public function test_a_ticked_block_is_marked_rather_than_cancelled(): void
    {
        $event = TaskIcsEvent::fromTimeBlock([
            'id' => 42,
            'title' => 'Deep work',
            'block_date' => '2026-03-04',
            'start_time' => '09:00:00',
            'duration_minutes' => 60,
            'completed_at' => '2026-03-04 10:05:00',
        ], self::ZONE);

        $this->assertSame(TaskIcsEvent::DONE_PREFIX . 'Deep work', $event['summary']);
        $this->assertTrue($event['done']);
    }

    /**
     * ⚠️ THE AGENDA'S OWN CLAMP, CALLED RATHER THAN RESTATED. A block drawn as
     * one length on the clock and another in somebody's phone is one block with
     * two lengths and nothing on either screen to explain it.
     */
    public function test_a_block_never_spills_past_midnight(): void
    {
        $event = TaskIcsEvent::fromTimeBlock([
            'id' => 42,
            'title' => 'Late one',
            'block_date' => '2026-03-04',
            'start_time' => '23:00:00',
            'duration_minutes' => 240,
        ], self::ZONE);

        $this->assertSame('2026-03-05 00:00', $event['end']->format('Y-m-d H:i'));
    }

    /**
     * ⚠️ A ROW THAT CANNOT BE PLACED IS NOT AN EVENT, the same answer a task
     * with no date gets. A half-formed VEVENT makes clients reject the whole
     * calendar rather than the one entry.
     */
    public function test_a_block_that_cannot_be_placed_is_not_an_event(): void
    {
        $base = [
            'id' => 42,
            'title' => 'Deep work',
            'block_date' => '2026-03-04',
            'start_time' => '09:00:00',
            'duration_minutes' => 60,
        ];

        foreach ([
            'no id' => ['id' => 0],
            'no date' => ['block_date' => null],
            'an impossible date' => ['block_date' => '2026-02-30'],
            'no clock face' => ['start_time' => 'later'],
        ] as $name => $broken) {
            $this->assertNull(
                TaskIcsEvent::fromTimeBlock(array_merge($base, $broken), self::ZONE),
                "A block with {$name} produced an event."
            );
        }
    }

    /**
     * ⚠️ THE LINK IS THE WHOLE DESCRIPTION, because a block stores no words of
     * its own beyond its title — which is already the SUMMARY. A description
     * assembled from anything else would be the product repeating itself into a
     * field several clients show in full.
     */
    public function test_a_block_says_where_its_task_is_and_nothing_more(): void
    {
        $with = TaskIcsEvent::fromTimeBlock([
            'id' => 42,
            'title' => 'Write the report',
            'block_date' => '2026-03-04',
            'start_time' => '09:00:00',
            'duration_minutes' => 60,
            'url' => 'https://example.test/items/7/open',
            'category' => 'Time block',
        ], self::ZONE);

        $this->assertSame('https://example.test/items/7/open', $with['url']);
        $this->assertSame('https://example.test/items/7/open', $with['description']);
        $this->assertSame(['Time block'], $with['categories']);
        // A plan has no rank; PRIORITY on every block would flag the reader's
        // whole week as special in the clients that badge it.
        $this->assertNull($with['priority']);
        // And no alarm: a block carries no reminder column, and inventing one
        // would put a buzz on somebody's phone for a decision about their own
        // morning.
        $this->assertNull($with['alarmMinutes']);
    }

    /**
     * ⚠️ A BARE BLOCK NAMES NOTHING TO GO TO, and the absence has to be a real
     * absence rather than an empty string — `TaskIcsCalendar` writes a URL
     * property only where there is one.
     */
    public function test_a_block_with_nowhere_to_go_carries_no_link(): void
    {
        $event = TaskIcsEvent::fromTimeBlock([
            'id' => 42,
            'title' => 'Lunch',
            'block_date' => '2026-03-04',
            'start_time' => '13:00:00',
            'duration_minutes' => 60,
        ], self::ZONE);

        $this->assertNull($event['url']);
        $this->assertSame('', $event['description']);
        $this->assertSame([], $event['categories']);
    }
}
