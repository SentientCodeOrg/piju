<?php

namespace SentientOS\Tests\Tasks;

use App\Contracts\HostClock;
use App\Models\Task;
use App\Services\DueLabel;
use Carbon\CarbonImmutable;
use DateTimeZone;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * `due_date` is cast to a date, so it is midnight. The obvious spelling of
 * overdue — `$task->due_date->isPast()` — therefore turns red at 00:00:01 on
 * the day the work is due, which is exactly when it is NOT late. These pin the
 * boundary in both directions.
 *
 * ⚠️ AND THE DAY IS THE READER'S, STATED RATHER THAN READ. `isOverdue()` took
 * no argument and asked `Carbon::today()` — the PROCESS clock, which is the
 * STORAGE zone and nobody's day. Four screens drew that flag beside a
 * {@see DueLabel} word already moved onto the reader's day, so one chip said
 * "Today" and was painted late at the same time. The day is a required
 * argument now, per dev-docs/2026-09-02-pijuapp-time-zones.md's rule that a
 * caller who cannot name a day must not be handed the machine's.
 *
 * ⚠️ THE ZONE MATRIX IS THE PART THAT CAN SEE THE SECOND DEFECT, and a test
 * without it proves nothing: `phpunit.xml` pins `PIJU_TIMEZONE=UTC` and no
 * fixture sets `users.timezone`, so a fake clock answering UTC for everybody
 * is a fake of the one reader this product does not have — the exact mistake
 * {@see \Tests\Tasks\ReaderDayRequiredTest}'s own docblock records having been
 * made once already. Handing a zone-CARRYING midnight to a zone-NAIVE
 * `date:Y-m-d` cast and comparing them with `lt()` is an instant comparison
 * wearing a date's clothes: west of UTC the reader's midnight is the LATER
 * instant, so a task due today came out late. The fix is
 * {@see \App\Services\PublishedBoard::factsFor()}'s — two `'Y-m-d'` strings,
 * which cannot have an operand-zone mismatch.
 *
 * Boots the app rather than living in tests/Unit: casting a date attribute
 * asks the connection's grammar for its format, so a bare `new Task()` with no
 * container dies on `connection() on null`.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/TaskOverdueTest.php
 */
final class TaskOverdueTest extends TestCase
{
    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function taskDue(?string $due, ?string $completedAt = null): Task
    {
        $task = new Task();
        $task->due_date = $due;
        $task->completed_at = $completedAt;

        return $task;
    }

    /**
     * A clock that puts each reader in their own ZONE, on their own date —
     * {@see \Tests\Tasks\ReaderDayRequiredTest::bindClock()}'s own shape, and
     * for the reason its docblock gives at length.
     *
     * @param array<int, array{0: string, 1: string}> $byUser Reader id =>
     *        ['Y-m-d H:i:s', 'Area/City'].
     */
    private function bindClock(array $byUser): void
    {
        $this->app->bind(HostClock::class, fn (): HostClock => new class ($byUser) implements HostClock {
            /** @param array<int, array{0: string, 1: string}> $byUser */
            public function __construct(private readonly array $byUser)
            {
            }

            public function timezoneFor(int $userId): DateTimeZone
            {
                return new DateTimeZone($this->byUser[$userId][1]);
            }

            public function nowFor(int $userId): CarbonImmutable
            {
                return CarbonImmutable::parse($this->byUser[$userId][0], $this->timezoneFor($userId));
            }
        });
    }

    /** Exactly what a controller threads: `HostClock::nowFor()`, as a Carbon. */
    private function readerNow(int $id = 1): Carbon
    {
        return Carbon::instance(app(HostClock::class)->nowFor($id));
    }

    public function testATaskDueTodayIsNotOverdue(): void
    {
        Carbon::setTestNow('2026-08-18 23:59:00');

        $this->assertFalse($this->taskDue('2026-08-18')->isOverdue(Carbon::parse('2026-08-18 23:59:00')));
    }

    public function testATaskDueYesterdayIsOverdue(): void
    {
        Carbon::setTestNow('2026-08-18 00:00:30');

        $this->assertTrue($this->taskDue('2026-08-17')->isOverdue(Carbon::parse('2026-08-18 00:00:30')));
    }

    public function testATaskDueTomorrowIsNotOverdue(): void
    {
        Carbon::setTestNow('2026-08-18 12:00:00');

        $this->assertFalse($this->taskDue('2026-08-19')->isOverdue(Carbon::parse('2026-08-18 12:00:00')));
    }

    /** A finished task is never late, however long ago it was due. */
    public function testACompletedTaskIsNeverOverdue(): void
    {
        $today = Carbon::parse('2026-08-18 12:00:00');

        $this->assertTrue($this->taskDue('2026-01-01')->isOverdue($today));
        $this->assertFalse($this->taskDue('2026-01-01', '2026-01-05 09:00:00')->isOverdue($today));
    }

    public function testATaskWithNoDueDateIsNotOverdue(): void
    {
        $this->assertFalse($this->taskDue(null)->isOverdue(Carbon::parse('2026-08-18 12:00:00')));
    }

    /**
     * ⚠️ THE ANSWER IS THE ARGUMENT'S, NOT THE PROCESS CLOCK'S, and the two
     * are put a full day apart in OPPOSITE directions here on purpose. A
     * silent `Carbon::today()` fallback would get BOTH of these backwards
     * rather than merely fail to move — the same shape
     * {@see \Tests\Tasks\ReaderClockTest::testTheWireRowsOverdueFlagAsksTheReadersDayNotTheServers()}
     * uses one layer up.
     */
    public function testTheDayItIsAskedAboutIsTheOneItIsHanded(): void
    {
        Carbon::setTestNow('2026-09-09 12:00:00');

        // A day AHEAD of the server's: due on the server's "today", already
        // yesterday's work for this reader.
        $this->assertTrue(
            $this->taskDue('2026-09-09')->isOverdue(Carbon::parse('2026-09-10')),
            'a day ahead of the server, a task due the server\'s today was not late.'
        );

        // A day BEHIND the server's: due on the server's "yesterday", still
        // this reader's own today.
        $this->assertFalse(
            $this->taskDue('2026-09-08')->isOverdue(Carbon::parse('2026-09-08')),
            'a day behind the server, a task due the reader\'s own today was called late.'
        );
    }

    /**
     * ⚠️ THE HOUR IS DISCARDED, WHICH IS WHY A CALLER MAY PASS `$readerNow`.
     * Every caller but one threads the instant it already holds rather than
     * truncating it first ({@see \App\Http\Controllers\FocusController::show()},
     * {@see \App\Services\SearchScreen::taskRow()}, the Blade partials'
     * `$readerDay`), so a comparison that looked at the TIME would call
     * today's work late from one minute past midnight — the original defect
     * this class was written for, one clock later.
     */
    public function testTheHourOfTheReadersDayIsNotRead(): void
    {
        foreach (['00:00:00', '00:00:01', '09:13:45', '23:59:59'] as $hour) {
            $this->assertFalse(
                $this->taskDue('2026-08-18')->isOverdue(Carbon::parse('2026-08-18 ' . $hour)),
                "a task due today was called late at $hour."
            );
        }
    }

    /**
     * ⚠️ STRUCTURAL, BECAUSE NO BEHAVIOURAL CASE CAN CATCH THE REGRESSION IT
     * GUARDS. Every assertion above passes a day, so a `= null` default
     * quietly reappearing would leave all of them green and would only be
     * visible in a NEW caller that forgot the argument — which is exactly the
     * shape of the bug this whole round fixed, and exactly what
     * {@see \Tests\Tasks\ReaderDayRequiredTest::testTheDayParameterIsRequiredAndNeverNullable()}
     * pins for {@see \App\Services\DueLabel}, {@see \App\Services\DueBucket}
     * and {@see \App\Services\TaskGrouping}. Same guard, the fourth service.
     */
    public function testTheDayParameterIsRequiredAndNeverNullable(): void
    {
        $parameter = (new \ReflectionMethod(Task::class, 'isOverdue'))->getParameters()[0] ?? null;

        $this->assertNotNull($parameter, 'Task::isOverdue() takes no day at all.');
        $this->assertFalse(
            $parameter->isOptional(),
            'Task::isOverdue() has a default day again — a caller that cannot name one'
                . ' must not be handed the machine\'s.'
        );
        $this->assertFalse(
            $parameter->allowsNull(),
            'Task::isOverdue() accepts a null day again, which is a default by another name.'
        );
    }

    /**
     * Five zones spanning UTC−7 to UTC+12, each at three hours of their own
     * day: one where their date is a day AHEAD of UTC's, one where it is a day
     * BEHIND, and one in the middle.
     *
     * @return array<string, array{0: string, 1: string}>
     */
    public static function readerZoneProvider(): array
    {
        $cases = [];

        $zones = [
            'UTC',
            'Europe/Rome',
            'America/New_York',
            'America/Los_Angeles',
            'Pacific/Auckland',
        ];

        foreach ($zones as $zone) {
            foreach (['00:30', '09:00', '23:30'] as $hour) {
                $cases["$zone at $hour"] = [$zone, "2026-09-15 $hour:00"];
            }
        }

        return $cases;
    }

    /**
     * ⚠️ THE ONE TEST THAT WOULD HAVE CAUGHT IT. The chip's WORD and the
     * chip's RED are two answers to one question, and they were being asked of
     * two different clocks — so this asserts them TOGETHER rather than either
     * alone. A task due on the reader's own day says "Today" and is not late,
     * in every zone, at every hour of that day.
     *
     * Measured against the broken comparison (`$due->lt($readerToday)`), for a
     * task due today: UTC false, Europe/Rome false, Pacific/Auckland false,
     * America/New_York TRUE, America/Los_Angeles TRUE — a red chip reading
     * "Today" for every reader west of UTC, and production runs
     * `PIJU_TIMEZONE=Europe/Rome`, where nobody has a zero offset at all.
     */
    #[DataProvider('readerZoneProvider')]
    public function testTheWordAndTheRedAgreeOnTheReadersOwnDay(string $zone, string $at): void
    {
        $this->bindClock([1 => [$at, $zone]]);

        $readerNow = $this->readerNow();
        $due = $readerNow->format('Y-m-d');

        $this->assertSame(
            __('app.when_today'),
            DueLabel::forDate(Carbon::parse($due), $readerNow),
            "a task due on a $zone reader's own day ($due, read at $at) was not labelled today."
        );

        $this->assertFalse(
            $this->taskDue($due)->isOverdue($readerNow),
            "a task due on a $zone reader's own day ($due, read at $at) was flagged overdue"
                . ' beside a chip reading "Today".'
        );

        // ⚠️ AND AGAINST THE MIDNIGHT SHAPE TOO. `MineWire::rowContext()`
        // truncates the same instant with `startOfDay()` before handing it to
        // the wire row, which is the zone-CARRYING operand the broken
        // comparison choked on. Both shapes, one answer.
        $this->assertFalse(
            $this->taskDue($due)->isOverdue($readerNow->copy()->startOfDay()),
            "a task due on a $zone reader's own day ($due, read at $at) was flagged overdue"
                . " from that reader's own midnight."
        );
    }

    /**
     * ⚠️ THE SAME MATRIX EITHER SIDE OF THE READER'S OWN DAY, so the fix
     * cannot have been "call nothing late". Yesterday is late and named
     * yesterday; tomorrow is neither; and neither answer may depend on the
     * reader's offset from the box.
     */
    #[DataProvider('readerZoneProvider')]
    public function testTheDaysEitherSideOfTheReadersOwnAgreeToo(string $zone, string $at): void
    {
        $this->bindClock([1 => [$at, $zone]]);

        $readerNow = $this->readerNow();
        $yesterday = $readerNow->copy()->subDay()->format('Y-m-d');
        $tomorrow = $readerNow->copy()->addDay()->format('Y-m-d');

        $this->assertSame(__('app.when_yesterday'), DueLabel::for($yesterday, $readerNow), "$zone at $at");
        $this->assertTrue(
            $this->taskDue($yesterday)->isOverdue($readerNow),
            "a $zone reader's own yesterday ($yesterday, read at $at) was not late."
        );

        $this->assertSame(__('app.when_tomorrow'), DueLabel::for($tomorrow, $readerNow), "$zone at $at");
        $this->assertFalse(
            $this->taskDue($tomorrow)->isOverdue($readerNow),
            "a $zone reader's own tomorrow ($tomorrow, read at $at) was called late."
        );
    }
}
