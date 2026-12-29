<?php

namespace SentientOS\Tests\Unit\Tasks;

use App\Services\TaskReminder;
use DateTime;
use DateTimeZone;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * When a task's reminder falls due.
 *
 * Pure clock arithmetic, so the awkward moments can be asked directly instead
 * of waited for. The ones worth having:
 *
 *  - ⚠️ NULL IS NOT ZERO. `0` is a reminder at the moment the task is due;
 *    `null` is nobody having asked for one. Read as "zero or nothing" the
 *    product would arm a reminder on every dated task it has.
 *  - ⚠️ ALL-DAY IS NOT MIDNIGHT. A task with a day and no time has no moment
 *    to be early to, and an hour before 00:00 is eleven the previous night.
 *  - ⚠️ THE DST SUNDAYS. "A day before" means the same time of day, not the
 *    same number of elapsed seconds — the class does its arithmetic in a frame
 *    with no daylight saving in it precisely so the digits come out as the
 *    reader reads them.
 *  - ⚠️ AND WHOSE O'CLOCK THOSE DIGITS ARE. `remind_at` is an instant, and
 *    which instant depends on the RECIPIENT'S zone. Every assertion below
 *    names a zone and expects a UTC instant, because a floating wall clock
 *    stored as though it were already UTC is the bug this argument was added
 *    to end: a 09:00 task with half an hour's notice fired at 10:30 in Rome
 *    and 04:30 in New York, and only a reader living in UTC was ever right.
 *
 * Plain PHPUnit: no container, no database, no clock of its own — the same
 * harness, and for the same reason, as {@see RecurrenceRuleTest}.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/TaskReminderTest.php
 */
final class TaskReminderTest extends TestCase
{
    /**
     * The instance default, so a changed config cannot quietly move the
     * expectations below.
     */
    private const ALL_DAY_HOUR = 9;

    /**
     * What `date_default_timezone` was before this file pinned it.
     */
    private string $zone = 'UTC';

    /**
     * ⚠️ THE PROCESS ZONE IS PINNED TO ONE NOBODY HERE IS IN, AND THAT IS THE
     * POINT. `triggerAt()` used to normalise its answer through
     * `date_default_timezone`, so an answer that came out right in a UTC
     * process was not evidence of anything; the zone is an argument now, and
     * pinning the process to `Pacific/Kiritimati` (+14, and a date ahead of
     * every zone below) means an implementation that leaked back to the
     * process clock could not pass a single assertion in this file by
     * accident. Whether a Feature test earlier in the same process had already
     * set it is not something this file may depend on either.
     *
     * @return void
     */
    protected function setUp(): void
    {
        parent::setUp();

        $this->zone = date_default_timezone_get();
        date_default_timezone_set('Pacific/Kiritimati');
    }

    /**
     * @return void
     */
    protected function tearDown(): void
    {
        date_default_timezone_set($this->zone);

        parent::tearDown();
    }

    /**
     * One recipient's zone, named where the assertion can read it.
     *
     * @param string $id
     * @return DateTimeZone
     */
    private static function in(string $id): DateTimeZone
    {
        return new DateTimeZone($id);
    }

    /**
     * What an instant this method is handed reads as on that person's own wall.
     *
     * ⚠️ COMPUTED WITH PLAIN PHP, NOT WITH THE CLASS UNDER TEST. The whole
     * claim of this file is "a reader in Tokyo is reminded at half past eight
     * THEIR time"; checking it with the same arithmetic that produced the
     * answer would only prove the arithmetic agrees with itself.
     *
     * @param string|null $utc `Y-m-d H:i:s` in UTC.
     * @param string $zone
     * @return string
     */
    private static function readIn(?string $utc, string $zone): string
    {
        return (new DateTime((string) $utc, new DateTimeZone('UTC')))
            ->setTimezone(new DateTimeZone($zone))
            ->format('Y-m-d H:i:s');
    }

    /**
     * Every offset the picker offers, measured against one 09:00 task.
     *
     * @return array<string, array{0: int, 1: string}>
     */
    public static function offsets(): array
    {
        return [
            'on time' => [0, '2026-03-10 09:00:00'],
            'five minutes' => [5, '2026-03-10 08:55:00'],
            'half an hour' => [30, '2026-03-10 08:30:00'],
            'an hour' => [60, '2026-03-10 08:00:00'],
            'a day' => [1440, '2026-03-09 09:00:00'],
            'two days' => [2880, '2026-03-08 09:00:00'],
            // ⚠️ Across the spring clock change, which is why the week is here
            // rather than assumed to be seven times the day: 2026-03-10 minus
            // a week is 2026-03-03, and Rome moves on the 29th — the
            // arithmetic runs in UTC precisely so the digits stay 09:00.
            'a week' => [10080, '2026-03-03 09:00:00'],
        ];
    }

    #[DataProvider('offsets')]
    public function test_each_offer_lands_where_the_reader_expects(int $offset, string $expected): void
    {
        $this->assertSame(
            $expected,
            TaskReminder::triggerAt('2026-03-10', '09:00', $offset, self::ALL_DAY_HOUR, self::in('UTC'))
        );
    }

    /**
     * Every offer is also a value the request rule will accept. A menu entry
     * the validator refuses is a control that saves nothing.
     */
    public function test_the_offered_list_is_the_validated_list(): void
    {
        $this->assertSame([0, 5, 30, 60, 1440, 2880, 10080], TaskReminder::OFFSETS);
        $this->assertContains(TaskReminder::ON_TIME, TaskReminder::OFFSETS);
    }

    /**
     * ⚠️ A day with no time is measured from the working hour, never from
     * midnight — "an hour before" an all-day task would otherwise arrive at
     * eleven the night before, about a task nobody has looked at yet.
     */
    public function test_a_day_with_no_time_is_measured_from_the_all_day_hour(): void
    {
        $this->assertSame(
            '2026-03-10 09:00:00',
            TaskReminder::triggerAt('2026-03-10', null, 0, self::ALL_DAY_HOUR, self::in('UTC'))
        );

        $this->assertSame(
            '2026-03-10 08:00:00',
            TaskReminder::triggerAt('2026-03-10', null, 60, self::ALL_DAY_HOUR, self::in('UTC'))
        );

        // And the hour is the instance's, not a constant in the class.
        $this->assertSame(
            '2026-03-10 07:00:00',
            TaskReminder::triggerAt('2026-03-10', null, 0, 7, self::in('UTC'))
        );
    }

    /**
     * An hour outside a clock is the product's own 9 rather than a trigger at
     * "-1:00", which no comparison could read.
     */
    public function test_an_impossible_all_day_hour_falls_back(): void
    {
        $this->assertSame('2026-03-10 09:00:00', TaskReminder::triggerAt('2026-03-10', null, 0, 24, self::in('UTC')));
        $this->assertSame('2026-03-10 09:00:00', TaskReminder::triggerAt('2026-03-10', null, 0, -1, self::in('UTC')));
    }

    /**
     * ⚠️ THE ONE THAT MATTERS MOST. Zero is an instruction; null is silence.
     * A single `?:` anywhere on this path would arm every dated task in the
     * product, and the two answers below are the whole difference.
     */
    public function test_zero_is_a_reminder_and_null_is_not(): void
    {
        $this->assertSame(
            '2026-03-10 09:00:00',
            TaskReminder::triggerAt('2026-03-10', '09:00', 0, self::ALL_DAY_HOUR, self::in('UTC'))
        );

        $this->assertNull(TaskReminder::triggerAt('2026-03-10', '09:00', null, self::ALL_DAY_HOUR, self::in('UTC')));
    }

    /**
     * There is nothing to be early to. The offset survives on the row — that is
     * {@see \App\Services\TaskService::applyReminder()}'s business — but
     * the trigger cannot exist.
     */
    public function test_a_task_with_no_day_arms_nothing(): void
    {
        $this->assertNull(TaskReminder::triggerAt(null, '09:00', 30, self::ALL_DAY_HOUR, self::in('UTC')));
        $this->assertNull(TaskReminder::triggerAt(null, null, 0, self::ALL_DAY_HOUR, self::in('UTC')));
    }

    /**
     * ⚠️ A date that matches the shape but is not a date answers NULL rather
     * than the 3rd of March. A parser handed 2026-02-31 rolls it forward
     * silently, which is a reminder about a day the task is not due on.
     */
    public function test_a_date_that_does_not_exist_arms_nothing(): void
    {
        $this->assertNull(TaskReminder::triggerAt('2026-02-31', '09:00', 0, self::ALL_DAY_HOUR, self::in('UTC')));
        $this->assertNull(TaskReminder::triggerAt('not a date', '09:00', 0, self::ALL_DAY_HOUR, self::in('UTC')));
        $this->assertNull(TaskReminder::triggerAt('2026-13-01', '09:00', 0, self::ALL_DAY_HOUR, self::in('UTC')));
    }

    /**
     * `due_date` is a `date:Y-m-d` cast and arrives as ten characters, but a
     * caller reading the raw column gets midnight along with it. Losing the
     * reminder over that difference would be a failure with nothing on screen
     * to say so.
     */
    public function test_a_date_carrying_a_time_is_still_a_date(): void
    {
        $this->assertSame(
            '2026-03-10 08:30:00',
            TaskReminder::triggerAt('2026-03-10 00:00:00', '09:00', 30, self::ALL_DAY_HOUR, self::in('UTC'))
        );

        $this->assertSame(
            '2026-03-10 08:30:00',
            TaskReminder::triggerAt('2026-03-10T00:00:00.000Z', '09:00', 30, self::ALL_DAY_HOUR, self::in('UTC'))
        );
    }

    /**
     * ⚠️ TWO SPELLINGS OF ONE INSTRUCTION. The drawer sends `HH:MM`; a MySQL
     * TIME column reads back as `HH:MM:SS`. Accepting only one of them would
     * arm correctly on the write and re-arm at the all-day hour on the next
     * edit, moving a reminder nobody touched.
     */
    public function test_both_spellings_of_a_time_are_the_same_time(): void
    {
        $this->assertSame(
            TaskReminder::triggerAt('2026-03-10', '14:45', 30, self::ALL_DAY_HOUR, self::in('UTC')),
            TaskReminder::triggerAt('2026-03-10', '14:45:00', 30, self::ALL_DAY_HOUR, self::in('UTC'))
        );

        $this->assertSame(
            '2026-03-10 14:15:00',
            TaskReminder::triggerAt('2026-03-10', '14:45:00', 30, self::ALL_DAY_HOUR, self::in('UTC'))
        );
    }

    /**
     * Anything unreadable is treated as all-day rather than refused: the
     * fallback still arms a reminder, where a null would silently drop one the
     * reader asked for.
     */
    public function test_an_unreadable_time_falls_back_to_the_all_day_hour(): void
    {
        $this->assertSame(
            '2026-03-10 09:00:00',
            TaskReminder::triggerAt('2026-03-10', '25:00', 0, self::ALL_DAY_HOUR, self::in('UTC'))
        );

        $this->assertSame(
            '2026-03-10 09:00:00',
            TaskReminder::triggerAt('2026-03-10', '', 0, self::ALL_DAY_HOUR, self::in('UTC'))
        );
    }

    /**
     * A day early over the end of a month, which is where naive subtraction of
     * "one day" from a date string goes wrong.
     */
    public function test_a_day_early_crosses_a_month_boundary(): void
    {
        $this->assertSame(
            '2026-02-28 09:00:00',
            TaskReminder::triggerAt('2026-03-01', '09:00', 1440, self::ALL_DAY_HOUR, self::in('UTC'))
        );

        // And a leap February, which is the same crossing one day longer.
        $this->assertSame(
            '2028-02-29 09:00:00',
            TaskReminder::triggerAt('2028-03-01', '09:00', 1440, self::ALL_DAY_HOUR, self::in('UTC'))
        );

        // Over a year end, too.
        $this->assertSame(
            '2026-12-31 09:00:00',
            TaskReminder::triggerAt('2027-01-01', '09:00', 1440, self::ALL_DAY_HOUR, self::in('UTC'))
        );
    }

    /**
     * ⚠️ THE TWO SUNDAYS THE CLOCKS MOVE. Europe/Rome springs forward on
     * 2026-03-29 and falls back on 2026-10-25, and "the day before" means the
     * same time of day on both — not 08:00 in spring and 10:00 in autumn, which
     * is what subtracting 1440 real minutes inside the zone answers.
     *
     * The class gets this by doing the arithmetic in a frame that has no
     * daylight saving in it and only THEN reading the answer in the reader's
     * zone. This test is what stops somebody "fixing" that into a zone-aware
     * subtraction — and, now, what stops somebody removing the second step and
     * calling the digits an instant.
     *
     * ⚠️ THE STORED INSTANTS ARE 25 AND 23 HOURS FROM THE TASK, DELIBERATELY.
     * That is the arithmetic being right: the same time of day across a day
     * that is not 24 hours long is not the same number of elapsed seconds, and
     * a reminder the reader reads at 09:00 beside a task due at 09:00 is the
     * only answer that looks correct on the page.
     */
    public function test_the_clocks_moving_does_not_move_the_reminder(): void
    {
        // Spring forward. The stored instants are an hour apart in OFFSET —
        // CET the day before, CEST on the day — and both read 09:00 in Rome.
        $spring = TaskReminder::triggerAt('2026-03-29', '09:00', 1440, self::ALL_DAY_HOUR, self::in('Europe/Rome'));

        $this->assertSame('2026-03-28 08:00:00', $spring);
        $this->assertSame('2026-03-28 09:00:00', self::readIn($spring, 'Europe/Rome'));

        // Autumn back, the same claim the other way round.
        $autumn = TaskReminder::triggerAt('2026-10-25', '09:00', 1440, self::ALL_DAY_HOUR, self::in('Europe/Rome'));

        $this->assertSame('2026-10-24 07:00:00', $autumn);
        $this->assertSame('2026-10-24 09:00:00', self::readIn($autumn, 'Europe/Rome'));

        // ⚠️ AND THE SUNDAYS ARE NOT ROME'S. New York moves three weeks
        // earlier, so a zone-aware subtraction would be wrong here on days
        // where Rome's is fine — which is exactly how a fix tested in one
        // country ships broken in another.
        $overThere = TaskReminder::triggerAt('2026-03-08', '09:00', 1440, self::ALL_DAY_HOUR, self::in('America/New_York'));

        $this->assertSame('2026-03-07 14:00:00', $overThere);
        $this->assertSame('2026-03-07 09:00:00', self::readIn($overThere, 'America/New_York'));
    }

    /**
     * ⚠️ THE MEASUREMENT THIS WHOLE FIX IS FOR. A task due at 09:00 with half
     * an hour's notice nudges its recipient at 08:30 — on THEIR wall, wherever
     * they are. Stored as the subtraction's bare digits it fired at 08:30 UTC
     * for everybody: 10:30 in Rome, ninety minutes after the task was already
     * due; 04:30 in New York, in the middle of the night; 17:30 in Tokyo.
     *
     * @return array<string, array{0: string, 1: string}>
     */
    public static function recipients(): array
    {
        return [
            'Rome' => ['Europe/Rome', '2026-09-15 06:30:00'],
            'New York' => ['America/New_York', '2026-09-15 12:30:00'],
            // ⚠️ THE PREVIOUS DAY IN UTC, which is what an instant means and a
            // floating clock cannot say: 08:30 on the 15th in Tokyo is 23:30
            // on the 14th everywhere the column is read.
            'Tokyo' => ['Asia/Tokyo', '2026-09-14 23:30:00'],
            'UTC' => ['UTC', '2026-09-15 08:30:00'],
        ];
    }

    #[DataProvider('recipients')]
    public function test_each_recipient_is_reminded_half_an_hour_before_nine_their_own_time(
        string $zone,
        string $expected
    ): void {
        $armed = TaskReminder::triggerAt('2026-09-15', '09:00', 30, self::ALL_DAY_HOUR, self::in($zone));

        $this->assertSame($expected, $armed, "a reader in {$zone} was armed at the wrong instant");

        // And the claim in the words a reader would use.
        $this->assertSame(
            '2026-09-15 08:30:00',
            self::readIn($armed, $zone),
            "a reader in {$zone} is not nudged at half past eight their time"
        );
    }

    /**
     * ⚠️ AND THE ANSWER IS NOT THE PROCESS CLOCK'S. `setUp()` pins
     * `date_default_timezone` to `Pacific/Kiritimati`, and moving it anywhere
     * else must change nothing: the class reads the zone it is handed and no
     * other. This is the guard against the fix being undone by a reader who
     * notices the argument is "the same as the default anyway".
     */
    public function test_the_answer_does_not_come_from_the_process_clock(): void
    {
        $answers = [];

        foreach (['UTC', 'Europe/Rome', 'America/New_York', 'Pacific/Kiritimati'] as $process) {
            date_default_timezone_set($process);

            $answers[] = TaskReminder::triggerAt('2026-09-15', '09:00', 30, self::ALL_DAY_HOUR, self::in('Asia/Tokyo'));
        }

        $this->assertSame(
            ['2026-09-14 23:30:00', '2026-09-14 23:30:00', '2026-09-14 23:30:00', '2026-09-14 23:30:00'],
            $answers,
            'the process clock moved a reader in Tokyo'
        );
    }

    /**
     * ⚠️ THE HOUR THAT DOES NOT EXIST, AND THE LOOP IT USED TO CAUSE. On the
     * spring Sunday 02:00-02:59 is not a wall clock Rome ever shows, so the
     * arithmetic's own answer — 02:00, an hour before an 03:00 task — is a
     * time that reader's day never reaches. PHP resolves it forward when the
     * digits are read in the zone: 02:00 in Rome IS 03:00 CEST, one real
     * instant, `2026-03-29 01:00:00` UTC.
     *
     * That used to be a mismatch, and it was not cosmetic: a computed
     * '2026-03-29 02:00:00' against a stored '2026-03-29 03:00:00' makes
     * {@see \App\Services\TaskService::applyReminder()}'s "has the moment
     * moved?" comparison true on EVERY later save, which clears the claim mark
     * and re-delivers the same reminder on every edit of that task. Resolving
     * the ghost hour on the way IN, and storing the instant rather than the
     * digits, is what closes it — and the next test is the closing.
     */
    public function test_a_trigger_inside_the_hour_that_does_not_exist_is_moved_to_one_that_does(): void
    {
        $rome = self::in('Europe/Rome');

        $onTheHour = TaskReminder::triggerAt('2026-03-29', '03:00', 60, self::ALL_DAY_HOUR, $rome);

        $this->assertSame('2026-03-29 01:00:00', $onTheHour);
        $this->assertSame('2026-03-29 03:00:00', self::readIn($onTheHour, 'Europe/Rome'));

        // And inside the hour rather than at the edge of it.
        $halfPast = TaskReminder::triggerAt('2026-03-29', '03:00', 30, self::ALL_DAY_HOUR, $rome);

        $this->assertSame('2026-03-29 01:30:00', $halfPast);
        $this->assertSame('2026-03-29 03:30:00', self::readIn($halfPast, 'Europe/Rome'));
    }

    /**
     * ⚠️ THE PROPERTY THE FIX ACTUALLY BUYS: what comes out re-reads as itself,
     * so a re-arming loop is unreachable. The column is a `timestamptz` and the
     * value is an instant, which has exactly one UTC spelling — so the string
     * computed here IS the string the column hands back, for every offset, on
     * the one day of the year the old answer could not be stored as itself.
     */
    public function test_the_answer_re_reads_as_itself(): void
    {
        foreach ([0, 5, 30, 60, 1440] as $offset) {
            $computed = (string) TaskReminder::triggerAt(
                '2026-03-29',
                '03:00',
                $offset,
                self::ALL_DAY_HOUR,
                self::in('Europe/Rome')
            );

            $this->assertSame(
                $computed,
                (new DateTime($computed, new DateTimeZone('UTC')))->format('Y-m-d H:i:s'),
                "offset {$offset} armed something the column cannot hand back unchanged"
            );
        }
    }

    /**
     * And arming the same task twice is stable — the second computation of an
     * unchanged schedule has to equal the first, or every save re-arms and
     * every edit re-mails somebody.
     *
     * ⚠️ ASKED ON BOTH AWKWARD SUNDAYS. The spring one has an hour that does
     * not exist; the autumn one has an hour that happens TWICE, where a
     * resolver free to pick either occurrence would answer differently on
     * alternate calls and re-arm for ever without any date having moved.
     */
    public function test_arming_the_same_schedule_twice_is_stable(): void
    {
        foreach (['2026-03-29' => '2026-03-29 01:30:00', '2026-10-25' => '2026-10-25 01:30:00'] as $day => $expected) {
            $first = TaskReminder::triggerAt($day, '03:00', 30, self::ALL_DAY_HOUR, self::in('Europe/Rome'));

            $this->assertSame($expected, $first, "{$day} did not resolve to one instant");

            // What the column would hold, and what the next save compares
            // against: an instant, spelled in the zone the column reads in.
            $stored = (new DateTime((string) $first, new DateTimeZone('UTC')))->format('Y-m-d H:i:s');

            $this->assertSame($first, $stored, "{$day} could not be stored as itself");
            $this->assertSame(
                $first,
                TaskReminder::triggerAt($day, '03:00', 30, self::ALL_DAY_HOUR, self::in('Europe/Rome')),
                "{$day} answered differently the second time, which re-arms on every save"
            );
        }
    }

    /**
     * A negative offset would mean "remind me after it was due", which no
     * control offers and which the scan could not tell apart from a reminder
     * that simply fired late.
     */
    public function test_a_negative_offset_is_clamped_to_on_time(): void
    {
        $this->assertSame(
            '2026-03-10 09:00:00',
            TaskReminder::triggerAt('2026-03-10', '09:00', -30, self::ALL_DAY_HOUR, self::in('UTC'))
        );
    }

    /**
     * ⚠️ A KEY AND ITS PARAMETERS, never a sentence: this class has no
     * container and `__()` needs one, so the caller renders it in the reader's
     * language. The keys must exist at the TOP level of each locale's
     * `app.php` — a missing one returns itself, and the drawer would read
     * back "app.reminder_30_min".
     */
    public function test_an_offset_describes_itself_as_a_translation_key(): void
    {
        $this->assertSame(['app.reminder_none', []], TaskReminder::describe(null));
        $this->assertSame(['app.reminder_on_time', []], TaskReminder::describe(0));
        $this->assertSame(['app.reminder_5_min', []], TaskReminder::describe(5));
        $this->assertSame(['app.reminder_30_min', []], TaskReminder::describe(30));
        $this->assertSame(['app.reminder_1_hour', []], TaskReminder::describe(60));
        $this->assertSame(['app.reminder_1_day', []], TaskReminder::describe(1440));
        $this->assertSame(['app.reminder_2_days', []], TaskReminder::describe(2880));
        $this->assertSame(['app.reminder_1_week', []], TaskReminder::describe(10080));
    }

    /**
     * Unreachable from any control today — the request rule pins the value to
     * OFFSETS — but a row written before that list next changes would otherwise
     * describe itself as nothing at all.
     */
    public function test_an_offset_nobody_offers_still_reads_as_something(): void
    {
        $this->assertSame(['app.reminder_minutes_before', ['count' => 15]], TaskReminder::describe(15));
    }

    /**
     * ⚠️ THE JAVASCRIPT LIST IS THE SAME LIST, and nothing else checks it.
     *
     * `web/schedule/picker.ts` keeps its own `REMINDER_OFFSETS`, because the panel
     * is built in the browser from the task's own date. The two are hand-kept
     * twins, and each way of drifting is silent in a different direction:
     *
     *  - a value here and NOT there is one the reader cannot pick, and — via
     *    `offsetUnknown()` — one that is left out of the schedule payload, so
     *    an OK about the dates quietly drops the reminder still drawn on the
     *    chip;
     *  - a value there and NOT here is a menu entry `Rule::in(OFFSETS)`
     *    refuses, so pressing OK 422s the WHOLE panel — dates, length and all
     *    — over a row the reader did not think they were editing.
     *
     * Read as a file, not executed: this suite boots no browser, and the
     * declaration is one line whose shape is pinned by the assertion itself.
     */
    public function test_the_javascript_offers_exactly_the_offsets_php_validates(): void
    {
        $source = (string) file_get_contents(
            dirname(__DIR__, 3) . '/resources/js/web/schedule/picker.ts'
        );

        // ⚠️ `const`, AND `export` IN FRONT OF IT SINCE THE PHASE 8 PORT. The
        // declaration this reads is one line of a strict TypeScript module now,
        // not of a `var`-scoped IIFE; both keywords are optional in the pattern
        // so that the failure the day somebody rewrites the line is a mismatch
        // with a readable message rather than "no declaration to compare against".
        $this->assertSame(
            1,
            preg_match('~^\s*(?:export\s+)?(?:var|const|let) REMINDER_OFFSETS = \[([0-9,\s]*)\];~m', $source, $found),
            'web/schedule/picker.ts has no `const REMINDER_OFFSETS = [...]` declaration to compare against'
        );

        $offsets = array_map(
            static fn (string $piece): int => (int) trim($piece),
            array_filter(explode(',', $found[1]), static fn (string $piece): bool => trim($piece) !== '')
        );

        $this->assertSame(
            TaskReminder::OFFSETS,
            $offsets,
            'web/schedule/picker.ts REMINDER_OFFSETS and TaskReminder::OFFSETS have drifted'
        );
    }

    /**
     * ⚠️ AND THERE IS A THIRD COPY, WHICH NOTHING PINNED UNTIL NOW.
     *
     * `packages/core/when/pick.ts` is the phone's own vocabulary for "when",
     * and it declares `REMINDER_OFFSETS` again — its docblock names
     * `TaskReminder::OFFSETS` as the list it means, and until this test that
     * was a promise nobody checked. The React schedule picker (page 8) adds no
     * FOURTH copy: it reads `web/schedule/picker.ts`'s through `web/seams.ts`.
     *
     * The drift is worse here than in the browser, and in a way no screen would
     * show: `packages/core` composes writes for a phone that may be OFFLINE, so
     * a value this list offers and `Rule::in(TaskReminder::OFFSETS)` refuses
     * queues a command guaranteed to fail — and the refusal arrives hours
     * later, with nothing on screen connecting it to the tap.
     *
     * ⚠️ ITS OWN TEST, NOT A SECOND ASSERTION IN THE ONE ABOVE. Two copies can
     * drift independently, and a failure has to name which file moved.
     *
     * Read as a file, not executed: this suite boots no browser and no bundler.
     */
    public function test_the_phone_offers_exactly_the_offsets_php_validates(): void
    {
        $source = (string) file_get_contents(
            dirname(__DIR__, 3) . '/packages/core/when/pick.ts'
        );

        $this->assertSame(
            1,
            preg_match(
                '~^\s*export const REMINDER_OFFSETS[^=]*=\s*\[([0-9,\s]*)\];~m',
                $source,
                $found
            ),
            'packages/core/when/pick.ts has no `export const REMINDER_OFFSETS = [...]` declaration to compare against'
        );

        $offsets = array_map(
            static fn (string $piece): int => (int) trim($piece),
            array_filter(explode(',', $found[1]), static fn (string $piece): bool => trim($piece) !== '')
        );

        $this->assertSame(
            TaskReminder::OFFSETS,
            $offsets,
            'packages/core/when/pick.ts REMINDER_OFFSETS and TaskReminder::OFFSETS have drifted'
        );
    }

    /**
     * Every key describe() can hand back is really in all three locales, read
     * as FILES. Calling `__()` here would prove nothing: a missing key returns
     * itself and the fallback locale fills the rest.
     */
    public function test_every_key_describe_can_return_exists_in_every_locale(): void
    {
        $keys = [];

        // ⚠️ EVERY OFFSET THE LIST HOLDS, read from the list rather than
        // typed out again — a sixth entry added to OFFSETS without a label is
        // exactly the regression this test exists to catch, and a hand-written
        // copy here would have grown blind to it.
        foreach (array_merge([null], TaskReminder::OFFSETS, [15]) as $offset) {
            [$key] = TaskReminder::describe($offset);
            $keys[] = substr($key, strlen('app.'));
        }

        foreach (['en', 'it', 'es'] as $locale) {
            $strings = require dirname(__DIR__, 3) . '/lang/' . $locale . '/app.php';

            foreach ($keys as $key) {
                $this->assertArrayHasKey(
                    $key,
                    $strings,
                    "lang/{$locale}/app.php has no top-level '{$key}', so describe() would render the key itself"
                );
            }
        }
    }
}
