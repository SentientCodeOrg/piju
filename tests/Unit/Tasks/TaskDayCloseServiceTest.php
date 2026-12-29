<?php

namespace SentientOS\Tests\Unit\Tasks;

use App\Models\DayClose;
use App\Services\TaskDayCloseService;
use Illuminate\Container\Container;
use Illuminate\Database\Capsule\Manager as Capsule;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Facade;
use Illuminate\Translation\ArrayLoader;
use Illuminate\Translation\Translator;
use InvalidArgumentException;
use PDO;
use PHPUnit\Framework\TestCase;

/**
 * "Close the day" — the shutdown ritual's ledger.
 *
 * See dev-docs/proposals/2026-08-28-tasks-shutdown-ritual-design.md, phase S1.
 * What is worth pinning here is mostly about what must NOT move:
 *
 *  - a second close the same day must update the note and leave `closed_at`
 *    where the FIRST close put it, including when the two race;
 *  - the streak must survive today being unclosed, and must not survive a gap;
 *  - a read on an instance whose migration has not landed must answer empty
 *    rather than 500 — the young-table posture, which only fires because the
 *    service imports `Throwable`;
 *  - every read must be one admin's own.
 *
 * ⚠️ THE CLOCK IS ALWAYS PASSED IN, for `streakOf()` — a year-long run is
 * testable without waiting a year. `close()` is the one place that reads a
 * clock, and `Carbon::setTestNow()` below pins it so "the first close wrote it"
 * can be told from "the second one did".
 *
 * ⚠️ THE SCHEMA HERE IS HAND-WRITTEN AND IS NOT THE MIGRATION. This file boots
 * Eloquent over an in-memory SQLite, so what it proves is behaviour, never
 * signedness — the real table is proven against MySQL in the scratch-database
 * run the migration's commit carries, and SQLite cannot reproduce errno 3780 at
 * all. What the fixture DOES have to carry faithfully is the UNIQUE, because
 * two of the tests below are about the database refusing a second row.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/TaskDayCloseServiceTest.php
 */
final class TaskDayCloseServiceTest extends TestCase
{
    /** The evening every test pretends it is. */
    private const TODAY = '2026-08-28';

    private const OWNER = 7;
    private const OTHER = 9;

    private Capsule $capsule;

    protected function setUp(): void
    {
        $capsule = new Capsule();
        $capsule->addConnection([
            'driver' => 'sqlite',
            'database' => ':memory:',
            'prefix' => '',
        ]);
        $capsule->setAsGlobal();
        $capsule->bootEloquent();
        $this->capsule = $capsule;

        $this->pdo()->exec('CREATE TABLE day_closes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            day DATE NOT NULL,
            note TEXT NULL,
            closed_at DATETIME NOT NULL
        )');
        // The constraint two tests below are entirely about.
        $this->pdo()->exec(
            'CREATE UNIQUE INDEX uniq_task_day_closes_admin_day ON day_closes (user_id, day)'
        );

        // The service's refusals are `__()` keys, so point a translator at the
        // same minimal container the facades resolve through. An ArrayLoader
        // answers the key itself, which is all these tests assert on.
        $container = new Container();
        $container->instance('db', $capsule->getDatabaseManager());
        $container->instance('translator', new Translator(new ArrayLoader(), 'en'));
        Container::setInstance($container);
        Facade::setFacadeApplication($container);

        Carbon::setTestNow(Carbon::parse(self::TODAY . ' 19:42:00'));
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow(null);
        Facade::clearResolvedInstances();
        Facade::setFacadeApplication(null);
        Container::setInstance(null);
        Model::unsetConnectionResolver();
        Model::unsetEventDispatcher();
    }

    private function pdo(): PDO
    {
        return $this->capsule->getConnection()->getPdo();
    }

    private function service(): TaskDayCloseService
    {
        return new TaskDayCloseService();
    }

    /**
     * A day already closed, written straight past the service.
     *
     * @param string $day
     * @param int $adminId
     * @param string|null $note
     * @return void
     */
    private function seedClose(string $day, int $adminId = self::OWNER, ?string $note = null): void
    {
        $statement = $this->pdo()->prepare(
            'INSERT INTO day_closes (user_id, day, note, closed_at) VALUES (?, ?, ?, ?)'
        );
        $statement->execute([$adminId, $day, $note, $day . ' 18:00:00']);
    }

    /**
     * `self::TODAY` minus `$days`.
     *
     * @param int $days
     * @return string
     */
    private function daysAgo(int $days): string
    {
        return Carbon::parse(self::TODAY)->subDays($days)->format('Y-m-d');
    }

    /**
     * @return int
     */
    private function rowCount(): int
    {
        return (int) $this->pdo()->query('SELECT COUNT(*) FROM day_closes')->fetchColumn();
    }

    // ------------------------------------------------------------- closing

    public function testClosingADayWritesTheRowAndHandsBackItsFacts(): void
    {
        $facts = $this->service()->close(self::OWNER, self::TODAY, 'Shipped the drawer.');

        $this->assertSame(self::OWNER, $facts['user_id']);
        $this->assertSame(self::TODAY, $facts['day']);
        $this->assertSame('Shipped the drawer.', $facts['note']);
        $this->assertSame('2026-08-28 19:42:00', $facts['closed_at']);
        $this->assertSame(1, $this->rowCount());
    }

    /**
     * ⚠️ THE RULE THE WHOLE TABLE EXISTS FOR. A second close the same day is
     * the reader coming back to their own sentence, not a second act to record
     * — so the note moves and `closed_at` does not.
     */
    public function testASecondCloseTheSameDayUpdatesOnlyTheNote(): void
    {
        $service = $this->service();
        $service->close(self::OWNER, self::TODAY, 'First thought.');

        Carbon::setTestNow(Carbon::parse(self::TODAY . ' 22:15:00'));

        $facts = $service->close(self::OWNER, self::TODAY, 'Second thought.');

        $this->assertSame('Second thought.', $facts['note']);
        $this->assertSame('2026-08-28 19:42:00', $facts['closed_at']);
        $this->assertSame(1, $this->rowCount());
    }

    /**
     * ⚠️ AN EMPTIED BOX MEANS "NO NOTE". The drawer's textarea IS the note, so
     * treating blank as "leave what was there" would give the reader a sentence
     * they could never delete.
     */
    public function testAReCloseWithNoNoteClearsTheOldOne(): void
    {
        $service = $this->service();
        $service->close(self::OWNER, self::TODAY, 'Something I regret writing.');

        $this->assertNull($service->close(self::OWNER, self::TODAY, '   ')['note']);
        $this->assertNull($service->close(self::OWNER, self::TODAY, null)['note']);
    }

    public function testTwoAdminsCloseTheSameDayIndependently(): void
    {
        $service = $this->service();
        $service->close(self::OWNER, self::TODAY, 'Mine.');
        $service->close(self::OTHER, self::TODAY, 'Theirs.');

        $this->assertSame(2, $this->rowCount());
        $this->assertSame('Mine.', $service->closeOf(self::OWNER, self::TODAY)['note']);
        $this->assertSame('Theirs.', $service->closeOf(self::OTHER, self::TODAY)['note']);
    }

    // ---------------------------------------------------------------- note

    public function testTheNoteIsTrimmed(): void
    {
        $facts = $this->service()->close(self::OWNER, self::TODAY, "  Evening thoughts.\n ");

        $this->assertSame('Evening thoughts.', $facts['note']);
    }

    public function testABlankNoteIsStoredAsNull(): void
    {
        $this->assertNull($this->service()->close(self::OWNER, self::TODAY, "   \n\t ")['note']);
        $this->assertNull($this->service()->close(self::OWNER, $this->daysAgo(1), null)['note']);
    }

    /**
     * ⚠️ CUT BY CHARACTERS, NOT BY BYTES. A byte cut would split the last
     * accented letter and store an invalid sequence — which is a note the
     * reader cannot read back, on a feature whose whole output is one sentence.
     */
    public function testALongNoteIsCappedByCharactersAndNotBytes(): void
    {
        $long = str_repeat('à', TaskDayCloseService::NOTE_MAX + 100);

        $facts = $this->service()->close(self::OWNER, self::TODAY, $long);

        $this->assertSame(TaskDayCloseService::NOTE_MAX, mb_strlen((string) $facts['note']));
        $this->assertSame(str_repeat('à', TaskDayCloseService::NOTE_MAX), $facts['note']);
    }

    // ----------------------------------------------------------- the shape

    public function testARealDateInTheWrongShapeIsRefused(): void
    {
        $this->expectException(InvalidArgumentException::class);

        $this->service()->close(self::OWNER, '28/08/2026', null);
    }

    /**
     * ⚠️ THE ROUND-TRIP, AND THE REASON IT EXISTS. `2026-02-30` parses in PHP
     * and comes back as 2 March, so a shape check alone would silently close
     * the wrong day.
     */
    public function testADayThatIsNotOnTheCalendarIsRefused(): void
    {
        $this->expectException(InvalidArgumentException::class);

        $this->service()->close(self::OWNER, '2026-02-30', null);
    }

    public function testADayCarryingATimeIsRefused(): void
    {
        $this->expectException(InvalidArgumentException::class);

        $this->service()->close(self::OWNER, '2026-08-28 19:42:00', null);
    }

    public function testNothingIsWrittenWhenTheDayIsRefused(): void
    {
        try {
            $this->service()->close(self::OWNER, 'yesterday', null);
        } catch (InvalidArgumentException $e) {
            // The point of the test is the row count below.
        }

        $this->assertSame(0, $this->rowCount());
    }

    // ---------------------------------------------------------- reading one

    public function testCloseOfAnswersNullForADayNobodyClosed(): void
    {
        $this->assertNull($this->service()->closeOf(self::OWNER, self::TODAY));
    }

    public function testCloseOfIsAnothersAdminsBusinessAndNotYours(): void
    {
        $this->seedClose(self::TODAY, self::OTHER, 'Theirs.');

        $this->assertNull($this->service()->closeOf(self::OWNER, self::TODAY));
    }

    public function testCloseOfAnswersNullForADayInTheWrongShape(): void
    {
        $this->seedClose(self::TODAY);

        $this->assertNull($this->service()->closeOf(self::OWNER, '28-08-2026'));
    }

    // -------------------------------------------------------------- streak

    public function testAnUnbrokenRunEndingTodayIsCounted(): void
    {
        $this->seedClose(self::TODAY);
        $this->seedClose($this->daysAgo(1));
        $this->seedClose($this->daysAgo(2));

        $this->assertSame(3, $this->service()->streakOf(self::OWNER, self::TODAY));
    }

    /**
     * ⚠️ THE RULE MOST LIKELY TO LOOK LIKE A BUG, and the reason `streakOf()`
     * takes today rather than asking the clock. The number is read in the
     * drawer's head at the moment somebody is deciding whether to close today;
     * a zero there would be telling them their run was over in order to
     * persuade them it was not.
     */
    public function testARunEndingYesterdayStillCountsWhileTodayIsOpen(): void
    {
        $this->seedClose($this->daysAgo(1));
        $this->seedClose($this->daysAgo(2));
        $this->seedClose($this->daysAgo(3));

        $this->assertSame(3, $this->service()->streakOf(self::OWNER, self::TODAY));
    }

    /**
     * ⚠️ AND IT IS SKIPPED ONCE. A run that survived the day before yesterday
     * as well would survive any number of missed days, which is not a run.
     */
    public function testARunEndingTheDayBeforeYesterdayIsOver(): void
    {
        $this->seedClose($this->daysAgo(2));
        $this->seedClose($this->daysAgo(3));

        $this->assertSame(0, $this->service()->streakOf(self::OWNER, self::TODAY));
    }

    public function testAGapBreaksTheRun(): void
    {
        $this->seedClose(self::TODAY);
        $this->seedClose($this->daysAgo(1));
        // Nothing on daysAgo(2) — the run stops here.
        $this->seedClose($this->daysAgo(3));
        $this->seedClose($this->daysAgo(4));

        $this->assertSame(2, $this->service()->streakOf(self::OWNER, self::TODAY));
    }

    public function testAStreakIsZeroWhenNothingWasEverClosed(): void
    {
        $this->assertSame(0, $this->service()->streakOf(self::OWNER, self::TODAY));
    }

    /**
     * ⚠️ WEEKENDS GET NO FREE PASS, per the proposal: 2026-08-28 is a Friday
     * and the two days below it are the Thursday and the Wednesday, but the run
     * counted here reaches back across a Saturday and a Sunday only because
     * they were closed. The ritual IS the streak.
     */
    public function testWeekendsCountOnlyWhenTheyWereClosed(): void
    {
        // 2026-08-22 and 2026-08-23 are the Saturday and Sunday of that week.
        foreach (range(0, 8) as $back) {
            $this->seedClose($this->daysAgo($back));
        }

        $this->assertSame(9, $this->service()->streakOf(self::OWNER, self::TODAY));

        $this->pdo()->exec("DELETE FROM day_closes WHERE day = '2026-08-23'");

        $this->assertSame(5, $this->service()->streakOf(self::OWNER, self::TODAY));
    }

    public function testAnotherAdminsClosesAreNotPartOfYourRun(): void
    {
        $this->seedClose(self::TODAY, self::OWNER);
        $this->seedClose($this->daysAgo(1), self::OTHER);
        $this->seedClose($this->daysAgo(2), self::OTHER);

        $this->assertSame(1, $this->service()->streakOf(self::OWNER, self::TODAY));
    }

    /**
     * ⚠️ A DAY ABOVE TODAY CANNOT BE PART OF A RUN ENDING AT IT. Nothing in the
     * drawer offers a future close, but the read is `<= today` rather than
     * unbounded so that one written by hand cannot make the badge count from a
     * date the reader has not reached.
     */
    public function testADayInTheFutureIsNotPartOfTheRun(): void
    {
        $this->seedClose('2026-08-30');
        $this->seedClose(self::TODAY);

        $this->assertSame(1, $this->service()->streakOf(self::OWNER, self::TODAY));
    }

    public function testAStreakIsZeroWhenTodayIsNotADate(): void
    {
        $this->seedClose(self::TODAY);

        $this->assertSame(0, $this->service()->streakOf(self::OWNER, 'today'));
    }

    /**
     * ⚠️ ONE QUERY, AND THE WALK IS BOUNDED BY IT. A run longer than
     * {@see TaskDayCloseService::STREAK_WINDOW} reads as the window — over a
     * year of never missing a day, and a badge that says 400 instead of 401 is
     * not a failure anybody can see.
     */
    public function testTheRunIsCappedAtTheReadWindow(): void
    {
        foreach (range(0, TaskDayCloseService::STREAK_WINDOW + 20) as $back) {
            $this->seedClose($this->daysAgo($back));
        }

        $this->assertSame(
            TaskDayCloseService::STREAK_WINDOW,
            $this->service()->streakOf(self::OWNER, self::TODAY)
        );
    }

    // ----------------------------------------------------- the two nudges

    /**
     * Phase S3. Both nudges — the plan head's dot and the home card's line —
     * ask this and nothing else about the ledger.
     */
    public function testIsUnclosedAnswersTheStateOfOneDay(): void
    {
        $this->seedClose(self::TODAY);

        $this->assertFalse($this->service()->isUnclosed(self::OWNER, self::TODAY));
        $this->assertTrue($this->service()->isUnclosed(self::OWNER, $this->daysAgo(1)));
    }

    public function testIsUnclosedIsOneAdminsOwnBusiness(): void
    {
        $this->seedClose(self::TODAY, self::OTHER);

        $this->assertTrue($this->service()->isUnclosed(self::OWNER, self::TODAY));
        $this->assertFalse($this->service()->isUnclosed(self::OTHER, self::TODAY));
    }

    /**
     * ⚠️ THE ONE ANSWER THAT SEPARATES THIS FROM `closeOf() === null`, and the
     * whole reason it exists. On an instance whose migration has not landed
     * `closeOf()` answers null — indistinguishable from "the day is open" — and
     * a nudge built on that would put a dot on a button whose every press is a
     * 422, on every planner on the instance, for the length of a deploy.
     */
    public function testNoLedgerMeansNoNudge(): void
    {
        $this->pdo()->exec('DROP TABLE day_closes');

        $this->assertFalse($this->service()->isUnclosed(self::OWNER, self::TODAY));
        // And the difference from the older read, stated rather than implied.
        $this->assertNull($this->service()->closeOf(self::OWNER, self::TODAY));
    }

    public function testADayInTheWrongShapeIsNotNudgedAbout(): void
    {
        $this->assertFalse($this->service()->isUnclosed(self::OWNER, 'yesterday'));
    }

    // ------------------------------------------------------------ the runs

    /**
     * ⚠️ THE PIN THAT KEEPS THE STATS TILE AND THE DRAWER'S HEAD HONEST. Two
     * methods answer "how long is the run ending now" — {@see streakOf()}, which
     * walks a bounded read itself, and {@see runsOf()}, which hands the whole
     * history to {@see \App\Services\TaskStreak::measure()} in order to get
     * the LONGEST run as well. They must never disagree, and nothing but this
     * assertion would notice if they started to.
     */
    public function testTheCurrentRunAgreesWithTheStreakItIsAlsoRead(): void
    {
        foreach ([0, 1, 2, 5, 6] as $back) {
            $this->seedClose($this->daysAgo($back));
        }

        $runs = $this->service()->runsOf(self::OWNER, self::TODAY);

        $this->assertSame(3, $runs['current']);
        $this->assertSame($this->service()->streakOf(self::OWNER, self::TODAY), $runs['current']);
    }

    /**
     * ⚠️ THE LONGEST RUN IS WHAT THE BADGE FAMILY IS MEASURED ON, per
     * TaskBadges' own rule: a badge a single quiet week could take back is a
     * punishment, not an award. So an old run beats a shorter current one.
     */
    public function testTheLongestRunIsFoundAnywhereInTheHistory(): void
    {
        // A five-day run a fortnight ago, and a two-day one ending today.
        foreach ([20, 19, 18, 17, 16, 1, 0] as $back) {
            $this->seedClose($this->daysAgo($back));
        }

        $this->assertSame(
            ['current' => 2, 'longest' => 5],
            $this->service()->runsOf(self::OWNER, self::TODAY)
        );
    }

    /**
     * ⚠️ AND THE RUN STILL GOING COUNTS AS THE LONGEST WHEN IT IS. "Longest"
     * that excluded the present would show a reader on the best run of their
     * life a smaller number than the one beside it.
     */
    public function testTheRunStillGoingCanBeTheLongest(): void
    {
        foreach (range(0, 3) as $back) {
            $this->seedClose($this->daysAgo($back));
        }

        $this->assertSame(
            ['current' => 4, 'longest' => 4],
            $this->service()->runsOf(self::OWNER, self::TODAY)
        );
    }

    /**
     * ⚠️ AN UNCLOSED TODAY DOES NOT END THE RUN, here as in `streakOf()`: the
     * evening you read the number is the evening today is not closed yet.
     */
    public function testAnOpenTodayLeavesBothRunsIntact(): void
    {
        foreach ([1, 2, 3] as $back) {
            $this->seedClose($this->daysAgo($back));
        }

        $this->assertSame(
            ['current' => 3, 'longest' => 3],
            $this->service()->runsOf(self::OWNER, self::TODAY)
        );
    }

    public function testAnotherAdminsClosesAreNotPartOfEitherRun(): void
    {
        foreach (range(0, 4) as $back) {
            $this->seedClose($this->daysAgo($back), self::OTHER);
        }

        $this->seedClose(self::TODAY);

        $this->assertSame(
            ['current' => 1, 'longest' => 1],
            $this->service()->runsOf(self::OWNER, self::TODAY)
        );
    }

    /**
     * ⚠️ A DAY ABOVE TODAY IS NOT HISTORY, AND IS NOT A WALK EITHER. `day` is
     * whatever the caller POSTed — the drawer only ever sends today, but the
     * endpoint deliberately does not narrow it, so a hand-made request can put
     * a row in the far future. Without the `<= today` clause,
     * `TaskStreak::longestRun()` would walk from the reader's first close to
     * that row a day at a time, on a page Home renders.
     */
    public function testADayInTheFutureIsInNeitherRunAndIsNotWalkedTo(): void
    {
        $this->seedClose(self::TODAY);
        $this->seedClose('2999-01-01');

        $this->assertSame(
            ['current' => 1, 'longest' => 1],
            $this->service()->runsOf(self::OWNER, self::TODAY)
        );
    }

    /**
     * ⚠️ UNBOUNDED BACKWARDS, UNLIKE {@see streakOf()}. "Longest ever" is a question about
     * the whole history — {@see \App\Services\TaskStatsReport::dailyCounts()}
     * makes the same argument — and a windowed answer would quietly mean
     * "longest in the last 400 days" while the badge said otherwise.
     */
    public function testTheRunsAreNotCappedAtTheStreakWindow(): void
    {
        $days = TaskDayCloseService::STREAK_WINDOW + 20;

        foreach (range(0, $days) as $back) {
            $this->seedClose($this->daysAgo($back));
        }

        $this->assertSame($days + 1, $this->service()->runsOf(self::OWNER, self::TODAY)['longest']);
    }

    // -------------------------------------------------------- young table

    /**
     * ⚠️ THE YOUNG-TABLE POSTURE, AND IT ONLY FIRES BECAUSE THE SERVICE
     * IMPORTS `Throwable`. A bare `catch (Throwable)` inside `App\Services`
     * catches `App\Services\Throwable`, which is nothing — and this test
     * is the one that would go red for it. A deploy checks out code before it
     * migrates, so a planner rendered in that window must draw itself untouched.
     */
    public function testReadsAnswerEmptyWhenTheTableIsNotThereYet(): void
    {
        $this->pdo()->exec('DROP TABLE day_closes');

        $this->assertNull($this->service()->closeOf(self::OWNER, self::TODAY));
        $this->assertSame(0, $this->service()->streakOf(self::OWNER, self::TODAY));
        $this->assertSame(
            ['current' => 0, 'longest' => 0],
            $this->service()->runsOf(self::OWNER, self::TODAY)
        );
    }

    /**
     * ⚠️ AND THE WRITE KEEPS NO SUCH GUARD, which is the other half of the
     * decision. A close that swallowed its own failure would draw a streak on
     * an evening it never recorded.
     */
    public function testClosingFailsLoudlyWhenTheTableIsNotThereYet(): void
    {
        $this->pdo()->exec('DROP TABLE day_closes');

        $this->expectException(QueryException::class);

        $this->service()->close(self::OWNER, self::TODAY, null);
    }

    // -------------------------------------------------------------- races

    /**
     * Two presses of one button, arranged: the service looks, sees nothing,
     * and the row appears before its insert.
     *
     * @param int $blindLooks How many times `rowFor()` answers null before it
     *        starts telling the truth.
     * @return TaskDayCloseService
     */
    private function blindService(int $blindLooks): TaskDayCloseService
    {
        return new class ($blindLooks) extends TaskDayCloseService {
            public function __construct(private int $blindLooks)
            {
            }

            protected function rowFor(int $adminId, string $day): ?DayClose
            {
                if ($this->blindLooks > 0) {
                    $this->blindLooks--;

                    return null;
                }

                return parent::rowFor($adminId, $day);
            }
        };
    }

    /**
     * ⚠️ THE UNIQUE DOING ITS JOB. The loser of the race must not turn a close
     * that DID happen into a failure — and must not move `closed_at` either,
     * which is the whole of what makes closing idempotent under a double press.
     */
    public function testALostRaceLandsTheNoteOnTheRowThatWon(): void
    {
        $this->seedClose(self::TODAY, self::OWNER, 'The winner.');

        $facts = $this->blindService(1)->close(self::OWNER, self::TODAY, 'The loser.');

        $this->assertSame('The loser.', $facts['note']);
        // 18:00, from the seed — not the 19:42 this run would have written.
        $this->assertSame(self::TODAY . ' 18:00:00', $facts['closed_at']);
        $this->assertSame(1, $this->rowCount());
    }

    /**
     * ⚠️ AND A FAILURE IT CANNOT EXPLAIN TRAVELS. Believing the exception class
     * alone would report a close that never happened; the re-read is what tells
     * "somebody beat me to it" from "this write failed".
     */
    public function testAWriteThatFailsForAnotherReasonIsNotSwallowed(): void
    {
        $this->seedClose(self::TODAY, self::OWNER, 'The winner.');

        $this->expectException(QueryException::class);

        // Blind on the re-read as well, so the branch has nothing to hand back.
        $this->blindService(2)->close(self::OWNER, self::TODAY, 'The loser.');
    }
}
