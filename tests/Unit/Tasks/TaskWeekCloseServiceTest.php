<?php

namespace SentientOS\Tests\Unit\Tasks;

use App\Models\WeekClose;
use App\Services\TaskWeekCloseService;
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
 * The weekly bookend — the intentions written on Monday and the close on Friday.
 *
 * See dev-docs/proposals/2026-08-28-tasks-weekly-bookend-design.md, phase W1.
 * What is worth pinning here is mostly about what must NOT move:
 *
 *  - a second close the same week must update the note and leave `closed_at`
 *    where the FIRST close put it, including when the two race;
 *  - "replace the list" must keep `held` where the same sentence stayed in the
 *    same slot, and must clear it everywhere else — including on a REORDER,
 *    which is the decision that costs something and so is pinned twice;
 *  - a blank line must be dropped rather than refuse the save, and a list with
 *    nothing left in it must delete the week's rows;
 *  - the streak must survive this week being unclosed, and must not survive a
 *    gap;
 *  - a week that is not a Monday must be refused by every write and answered
 *    quietly by every read;
 *  - a read on an instance whose migration has not landed must answer empty
 *    rather than 500 — the young-table posture, which only fires because the
 *    service imports `Throwable`;
 *  - every read must be one admin's own.
 *
 * ⚠️ THE CLOCK IS ALWAYS PASSED IN, for `streakOf()` and `runsOf()` — a
 * five-year run is testable without waiting five years. `close()` is the one
 * place that reads a clock, and `Carbon::setTestNow()` below pins it so "the
 * first close wrote it" can be told from "the second one did".
 *
 * ⚠️ THE SCHEMA HERE IS HAND-WRITTEN AND IS NOT THE MIGRATION. This file boots
 * Eloquent over an in-memory SQLite, so what it proves is behaviour, never
 * signedness — the real tables are proven against MySQL in the scratch-database
 * run the migration's commit carries, and SQLite cannot reproduce errno 3780 at
 * all. What the fixture DOES have to carry faithfully is the two UNIQUEs,
 * because several tests below are about the database refusing a second row.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/TaskWeekCloseServiceTest.php
 */
final class TaskWeekCloseServiceTest extends TestCase
{
    /**
     * The Monday every test pretends it is standing in.
     *
     * 2026-08-28 is the Friday of this week — the evening the drawer is
     * normally opened — and 2026-08-24 is its Monday.
     */
    private const MONDAY = '2026-08-24';
    private const FRIDAY = '2026-08-28';

    /** A Tuesday, for the one thing this service refuses. */
    private const TUESDAY = '2026-08-25';

    private const OWNER = 7;
    private const OTHER = 9;

    /** What the fixture seeds an intention's timestamps as. */
    private const SEEDED_AT = '2026-08-24 09:00:00';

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

        $this->pdo()->exec('CREATE TABLE week_closes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            monday DATE NOT NULL,
            note TEXT NULL,
            closed_at DATETIME NOT NULL
        )');
        // The constraint two tests below are entirely about.
        $this->pdo()->exec(
            'CREATE UNIQUE INDEX uniq_task_week_closes_admin_monday ON week_closes (user_id, monday)'
        );

        $this->pdo()->exec('CREATE TABLE week_intentions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            monday DATE NOT NULL,
            position SMALLINT NOT NULL,
            title VARCHAR(160) NOT NULL,
            held INTEGER NOT NULL DEFAULT 0,
            created_at DATETIME NULL,
            updated_at DATETIME NULL
        )');
        $this->pdo()->exec(
            'CREATE UNIQUE INDEX uniq_task_week_intentions_admin_monday_position
             ON week_intentions (user_id, monday, position)'
        );

        // The service's one refusal is a `__()` key, so point a translator at
        // the same minimal container the facades resolve through. An
        // ArrayLoader answers the key itself, which is all these tests assert
        // on.
        $container = new Container();
        $container->instance('db', $capsule->getDatabaseManager());
        $container->instance('translator', new Translator(new ArrayLoader(), 'en'));
        Container::setInstance($container);
        Facade::setFacadeApplication($container);

        Carbon::setTestNow(Carbon::parse(self::FRIDAY . ' 19:42:00'));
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

    private function service(): TaskWeekCloseService
    {
        return new TaskWeekCloseService();
    }

    /**
     * A week already closed, written straight past the service.
     *
     * @param string $monday
     * @param int $adminId
     * @param string|null $note
     * @return void
     */
    private function seedClose(string $monday, int $adminId = self::OWNER, ?string $note = null): void
    {
        $statement = $this->pdo()->prepare(
            'INSERT INTO week_closes (user_id, monday, note, closed_at) VALUES (?, ?, ?, ?)'
        );
        $statement->execute([$adminId, $monday, $note, $monday . ' 18:00:00']);
    }

    /**
     * An intention already written, straight past the service.
     *
     * @param int $position
     * @param string $title
     * @param bool $held
     * @param string $monday
     * @param int $adminId
     * @return void
     */
    private function seedIntention(
        int $position,
        string $title,
        bool $held = false,
        string $monday = self::MONDAY,
        int $adminId = self::OWNER
    ): void {
        $statement = $this->pdo()->prepare(
            'INSERT INTO week_intentions
                (user_id, monday, position, title, held, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        $statement->execute([
            $adminId,
            $monday,
            $position,
            $title,
            $held ? 1 : 0,
            self::SEEDED_AT,
            self::SEEDED_AT,
        ]);
    }

    /**
     * `self::MONDAY` minus `$weeks` whole weeks.
     *
     * @param int $weeks
     * @return string
     */
    private function weeksAgo(int $weeks): string
    {
        return Carbon::parse(self::MONDAY)->subWeeks($weeks)->format('Y-m-d');
    }

    /**
     * @return int
     */
    private function closeCount(): int
    {
        return (int) $this->pdo()->query('SELECT COUNT(*) FROM week_closes')->fetchColumn();
    }

    /**
     * Every intention row of one admin's week, ordered, straight from the
     * database rather than through the service that wrote it.
     *
     * @param int $adminId
     * @param string $monday
     * @return array<int, array<string, mixed>>
     */
    private function storedIntentions(int $adminId = self::OWNER, string $monday = self::MONDAY): array
    {
        $statement = $this->pdo()->prepare(
            'SELECT * FROM week_intentions WHERE user_id = ? AND monday = ? ORDER BY position'
        );
        $statement->execute([$adminId, $monday]);

        /** @var array<int, array<string, mixed>> $rows */
        $rows = $statement->fetchAll(PDO::FETCH_ASSOC);

        return $rows;
    }

    /**
     * @param array<int, array<string, mixed>> $rows
     * @return array<int, string>
     */
    private function titlesOf(array $rows): array
    {
        return array_map(static fn (array $row): string => (string) $row['title'], $rows);
    }

    // ------------------------------------------------------------- closing

    public function testClosingAWeekWritesTheRowAndHandsBackItsFacts(): void
    {
        $facts = $this->service()->close(self::OWNER, self::MONDAY, 'Held two of three.');

        $this->assertSame(self::OWNER, $facts['user_id']);
        $this->assertSame(self::MONDAY, $facts['monday']);
        $this->assertSame('Held two of three.', $facts['note']);
        $this->assertSame(self::FRIDAY . ' 19:42:00', $facts['closed_at']);
        $this->assertSame(1, $this->closeCount());
    }

    /**
     * ⚠️ THE RULE THE WHOLE TABLE EXISTS FOR, and the day-close's verbatim. A
     * second close the same week is the reader coming back to their own
     * sentence, not a second act to record — so the note moves and `closed_at`
     * does not.
     */
    public function testASecondCloseTheSameWeekUpdatesOnlyTheNote(): void
    {
        $service = $this->service();
        $service->close(self::OWNER, self::MONDAY, 'First thought.');

        Carbon::setTestNow(Carbon::parse('2026-08-29 10:15:00'));

        $facts = $service->close(self::OWNER, self::MONDAY, 'Second thought.');

        $this->assertSame('Second thought.', $facts['note']);
        $this->assertSame(self::FRIDAY . ' 19:42:00', $facts['closed_at']);
        $this->assertSame(1, $this->closeCount());
    }

    public function testAReCloseWithNoNoteClearsTheOldOne(): void
    {
        $service = $this->service();
        $service->close(self::OWNER, self::MONDAY, 'Something I regret writing.');

        $this->assertNull($service->close(self::OWNER, self::MONDAY, '   ')['note']);
        $this->assertNull($service->close(self::OWNER, self::MONDAY, null)['note']);
    }

    public function testTwoAdminsCloseTheSameWeekIndependently(): void
    {
        $service = $this->service();
        $service->close(self::OWNER, self::MONDAY, 'Mine.');
        $service->close(self::OTHER, self::MONDAY, 'Theirs.');

        $this->assertSame(2, $this->closeCount());
        $this->assertSame('Mine.', $service->closeOf(self::OWNER, self::MONDAY)['note']);
        $this->assertSame('Theirs.', $service->closeOf(self::OTHER, self::MONDAY)['note']);
    }

    /**
     * ⚠️ THE CLOSE IS A FACT, NEVER A LOCK. A reader who closes on Friday and
     * comes back Saturday to tick one more box, or to rewrite a sentence, has
     * done nothing wrong — so neither write consults the close row.
     */
    public function testTheWeekStaysEditableAfterItIsClosed(): void
    {
        $service = $this->service();
        $service->putIntentions(self::OWNER, self::MONDAY, ['Ship W1.']);
        $service->close(self::OWNER, self::MONDAY, 'Done.');

        $this->assertTrue($service->markHeld(self::OWNER, self::MONDAY, 1, true)['held']);

        $service->putIntentions(self::OWNER, self::MONDAY, ['Ship W1.', 'And W2.']);

        $this->assertSame(
            ['Ship W1.', 'And W2.'],
            $this->titlesOf($this->storedIntentions())
        );
        // The check the reader put there survives the added sentence, because
        // the first slot still holds the first sentence.
        $this->assertSame(1, (int) $this->storedIntentions()[0]['held']);
    }

    // ---------------------------------------------------------------- note

    public function testTheNoteIsTrimmed(): void
    {
        $facts = $this->service()->close(self::OWNER, self::MONDAY, "  A quiet week.\n ");

        $this->assertSame('A quiet week.', $facts['note']);
    }

    public function testABlankNoteIsStoredAsNull(): void
    {
        $this->assertNull($this->service()->close(self::OWNER, self::MONDAY, "   \n\t ")['note']);
        $this->assertNull($this->service()->close(self::OWNER, $this->weeksAgo(1), null)['note']);
    }

    /**
     * ⚠️ CUT BY CHARACTERS, NOT BY BYTES, and at the day-close's own number. A
     * byte cut would split the last accented letter and store an invalid
     * sequence — a note the reader cannot read back, on a feature whose whole
     * output is one sentence.
     */
    public function testALongNoteIsCappedByCharactersAndNotBytes(): void
    {
        $long = str_repeat('à', TaskWeekCloseService::NOTE_MAX + 100);

        $facts = $this->service()->close(self::OWNER, self::MONDAY, $long);

        $this->assertSame(TaskWeekCloseService::NOTE_MAX, mb_strlen((string) $facts['note']));
        $this->assertSame(str_repeat('à', TaskWeekCloseService::NOTE_MAX), $facts['note']);
    }

    // ------------------------------------------------------ it must be a Monday

    /**
     * ⚠️ THE ONE THING THIS SERVICE REFUSES, and the reason it does: a week
     * keyed on its Tuesday would be a SECOND row for a week that already has
     * one, and `UNIQUE(user_id, monday)` cannot see that two dates are the
     * same week.
     */
    public function testADateThatIsNotAMondayIsRefused(): void
    {
        $this->expectException(InvalidArgumentException::class);

        $this->service()->close(self::OWNER, self::TUESDAY, null);
    }

    public function testARealDateInTheWrongShapeIsRefused(): void
    {
        $this->expectException(InvalidArgumentException::class);

        $this->service()->close(self::OWNER, '24/08/2026', null);
    }

    /**
     * ⚠️ THE ROUND-TRIP, AND THE REASON IT EXISTS. `2026-02-30` parses in PHP
     * and comes back as 2 March, so a shape check alone would silently close a
     * week nobody named.
     */
    public function testADateThatIsNotOnTheCalendarIsRefused(): void
    {
        $this->expectException(InvalidArgumentException::class);

        $this->service()->close(self::OWNER, '2026-02-30', null);
    }

    public function testAMondayCarryingATimeIsRefused(): void
    {
        $this->expectException(InvalidArgumentException::class);

        $this->service()->close(self::OWNER, self::MONDAY . ' 00:00:00', null);
    }

    public function testNothingIsWrittenWhenTheWeekIsRefused(): void
    {
        try {
            $this->service()->close(self::OWNER, 'this week', null);
        } catch (InvalidArgumentException $e) {
            // The point of the test is the row count below.
        }

        $this->assertSame(0, $this->closeCount());
    }

    /**
     * ⚠️ EVERY WRITE, NOT ONLY THE CLOSE. All three take the same key and all
     * three would put a row under it.
     */
    public function testTheOtherTwoWritesRefuseANonMondayToo(): void
    {
        $service = $this->service();
        $thrown = 0;

        try {
            $service->putIntentions(self::OWNER, self::TUESDAY, ['A sentence.']);
        } catch (InvalidArgumentException $e) {
            $thrown++;
        }

        try {
            $service->markHeld(self::OWNER, self::TUESDAY, 1, true);
        } catch (InvalidArgumentException $e) {
            $thrown++;
        }

        $this->assertSame(2, $thrown);
        $this->assertSame([], $this->storedIntentions(self::OWNER, self::TUESDAY));
    }

    /**
     * ⚠️ AND EVERY READ ANSWERS QUIETLY INSTEAD. They are drawing furniture on
     * a page whose subject is something else, and all of them get their key
     * from `PlannerWeek::mondayOf()` anyway.
     */
    public function testEveryReadAnswersEmptyForADateThatIsNotAMonday(): void
    {
        $this->seedClose(self::MONDAY);
        $this->seedIntention(1, 'A sentence.');

        $service = $this->service();

        $this->assertNull($service->closeOf(self::OWNER, self::TUESDAY));
        $this->assertSame([], $service->intentionsOf(self::OWNER, self::TUESDAY));
        $this->assertSame(0, $service->streakOf(self::OWNER, self::TUESDAY));
        $this->assertSame(['current' => 0, 'longest' => 0], $service->runsOf(self::OWNER, self::TUESDAY));
        $this->assertFalse($service->isUnclosed(self::OWNER, self::TUESDAY));
    }

    // ------------------------------------------------ and it must be in reach

    /**
     * ⚠️ THE FLOOR IS A COST FIX BEFORE IT IS A RULE. `closedMondays()` clamps
     * the TOP of its read and not the bottom, and `TaskStreak::longestRun()`
     * walks week by week from the earliest row it is handed — so one close at
     * `monday=1900-01-01` made every later `runsOf()` do thousands of date
     * shifts, on the Stats page AND on the front page, for ever. The bound is
     * `STREAK_WINDOW` reused rather than a second number: a close older than the
     * window is a row `streakOf()` already cannot see.
     */
    public function testAWeekOlderThanTheStreakWindowIsRefused(): void
    {
        $this->expectException(InvalidArgumentException::class);

        $this->service()->close(self::OWNER, $this->weeksAgo(TaskWeekCloseService::STREAK_WINDOW + 1), null);
    }

    /**
     * And the boundary itself is IN, because the bound is the window and not one
     * week inside it.
     */
    public function testTheOldestWeekInReachIsStillClosed(): void
    {
        $oldest = $this->weeksAgo(TaskWeekCloseService::STREAK_WINDOW);

        $this->assertSame($oldest, $this->service()->close(self::OWNER, $oldest, null)['monday']);
    }

    public function testTheFloorHoldsForIntentionsToo(): void
    {
        $this->expectException(InvalidArgumentException::class);

        $this->service()->putIntentions(
            self::OWNER,
            $this->weeksAgo(TaskWeekCloseService::STREAK_WINDOW + 1),
            ['Written in 2021.']
        );
    }

    /**
     * ⚠️ A WEEK THAT HAS NOT BEGUN CANNOT BE CLOSED, which is where the two
     * writes part company about the future. "What became of it" has no answer
     * about a week nobody has lived.
     */
    public function testAWeekThatHasNotBegunCannotBeClosed(): void
    {
        $this->expectException(InvalidArgumentException::class);

        $this->service()->close(self::OWNER, $this->weeksAgo(-1), null);
    }

    public function testTheCurrentWeekIsAlwaysCloseableFromItsOwnMonday(): void
    {
        // The clock is this week's Friday; the week itself is the ceiling.
        $this->assertSame(self::MONDAY, $this->service()->close(self::OWNER, self::MONDAY, null)['monday']);
    }

    /**
     * ⚠️ ONE WEEK OF FUTURE FOR A PLAN, AND ONLY ONE. Sunday evening spent
     * writing down what tomorrow's week is for is the ritual working;
     * `PLAN_AHEAD_WEEKS` is the whole of what that costs.
     */
    public function testNextWeeksPlanIsAllowedAndTheOneAfterIsNot(): void
    {
        $next = $this->weeksAgo(-1);

        $saved = $this->service()->putIntentions(self::OWNER, $next, ['Start the audit.']);

        $this->assertSame([$next], array_column($saved, 'monday'));

        $this->expectException(InvalidArgumentException::class);

        $this->service()->putIntentions(self::OWNER, $this->weeksAgo(-2), ['Too far ahead.']);
    }

    /**
     * ⚠️ AND `markHeld()` IS NOT GATED AT ALL, which is the one write that
     * skips the check and the asymmetry worth pinning. The guard exists to stop
     * an unreachable week being CREATED; a tick creates nothing — the row it
     * touches was written by `putIntentions()`, which WAS in reach when it made
     * it — so gating this would only take a box away from a reader whose own
     * row has aged past the window.
     */
    public function testTickingAnOldIntentionIsNotGatedByTheWindow(): void
    {
        $ancient = $this->weeksAgo(TaskWeekCloseService::STREAK_WINDOW + 40);

        $this->seedIntention(1, 'Written a very long time ago.', false, $ancient);

        $row = $this->service()->markHeld(self::OWNER, $ancient, 1, true);

        $this->assertNotNull($row);
        $this->assertTrue($row['held']);
    }

    /**
     * ⚠️ AND EVERY READ STILL ANSWERS, whatever the week. The reach is a rule
     * about writing a row, never about looking at one — a reader whose history
     * predates the window still sees it.
     */
    public function testAWeekOutOfReachIsStillReadable(): void
    {
        $ancient = $this->weeksAgo(TaskWeekCloseService::STREAK_WINDOW + 1);

        $this->seedClose($ancient);
        $this->seedIntention(1, 'Older than the window.', false, $ancient);

        $service = $this->service();

        $this->assertNotNull($service->closeOf(self::OWNER, $ancient));
        $this->assertSame(
            ['Older than the window.'],
            array_column($service->intentionsOf(self::OWNER, $ancient), 'title')
        );
    }

    public function testNothingIsWrittenWhenTheWeekIsOutOfReach(): void
    {
        try {
            $this->service()->close(self::OWNER, $this->weeksAgo(-1), null);
        } catch (InvalidArgumentException $e) {
            // The point of the test is the row count below.
        }

        $this->assertSame(0, $this->closeCount());
    }

    // ---------------------------------------------------------- reading one

    public function testCloseOfAnswersNullForAWeekNobodyClosed(): void
    {
        $this->assertNull($this->service()->closeOf(self::OWNER, self::MONDAY));
    }

    public function testCloseOfIsAnotherAdminsBusinessAndNotYours(): void
    {
        $this->seedClose(self::MONDAY, self::OTHER, 'Theirs.');

        $this->assertNull($this->service()->closeOf(self::OWNER, self::MONDAY));
    }

    // -------------------------------------------------------- the intentions

    public function testPuttingIntentionsWritesThemInOrder(): void
    {
        $facts = $this->service()->putIntentions(self::OWNER, self::MONDAY, [
            'Finish the bookend.',
            'Answer the backlog.',
            'Leave Friday clear.',
        ]);

        $this->assertSame([1, 2, 3], array_column($facts, 'position'));
        $this->assertSame(
            ['Finish the bookend.', 'Answer the backlog.', 'Leave Friday clear.'],
            array_column($facts, 'title')
        );
        $this->assertSame([false, false, false], array_column($facts, 'held'));
        $this->assertSame(self::MONDAY, $facts[0]['monday']);
        $this->assertSame(self::OWNER, $facts[0]['user_id']);
    }

    public function testIntentionsOfReadsBackWhatWasPut(): void
    {
        $service = $this->service();
        $service->putIntentions(self::OWNER, self::MONDAY, ['One.', 'Two.']);

        $this->assertSame(
            ['One.', 'Two.'],
            array_column($service->intentionsOf(self::OWNER, self::MONDAY), 'title')
        );
    }

    public function testIntentionsOfAnswersEmptyForAWeekNobodyPlanned(): void
    {
        $this->assertSame([], $this->service()->intentionsOf(self::OWNER, self::MONDAY));
    }

    public function testAnotherAdminsIntentionsAreNotYours(): void
    {
        $this->seedIntention(1, 'Theirs.', false, self::MONDAY, self::OTHER);

        $this->assertSame([], $this->service()->intentionsOf(self::OWNER, self::MONDAY));
        $this->assertSame(
            ['Theirs.'],
            array_column($this->service()->intentionsOf(self::OTHER, self::MONDAY), 'title')
        );
    }

    /**
     * ⚠️ REPLACE-THE-LIST: a shorter list deletes the rows it no longer
     * reaches, rather than leaving a fourth sentence the reader deleted still
     * sitting in the table.
     */
    public function testAShorterListDeletesTheRowsItNoLongerReaches(): void
    {
        $service = $this->service();
        $service->putIntentions(self::OWNER, self::MONDAY, ['One.', 'Two.', 'Three.', 'Four.']);

        $service->putIntentions(self::OWNER, self::MONDAY, ['One.', 'Two.']);

        $this->assertSame(['One.', 'Two.'], $this->titlesOf($this->storedIntentions()));
    }

    /**
     * ⚠️ AND AN EMPTY LIST TAKES THEM BACK ENTIRELY. It is the only way the
     * reader has of saying "this week has no plan after all".
     */
    public function testAnEmptyListDeletesTheWeeksIntentions(): void
    {
        $service = $this->service();
        $service->putIntentions(self::OWNER, self::MONDAY, ['One.', 'Two.']);

        $this->assertSame([], $service->putIntentions(self::OWNER, self::MONDAY, []));
        $this->assertSame([], $this->storedIntentions());
    }

    public function testAListOfNothingButBlanksDeletesThemToo(): void
    {
        $service = $this->service();
        $service->putIntentions(self::OWNER, self::MONDAY, ['One.']);

        $this->assertSame([], $service->putIntentions(self::OWNER, self::MONDAY, ['', "  \n ", '   ']));
        $this->assertSame([], $this->storedIntentions());
    }

    /**
     * ⚠️ A BLANK LINE IS DROPPED, NOT REFUSED, AND IT SPENDS NO SLOT. An empty
     * second box in a list of three is somebody who wrote two sentences, not an
     * error — and refusing the save over it would refuse the two they did
     * write.
     */
    public function testABlankLineIsDroppedAndTheRestCloseUp(): void
    {
        $facts = $this->service()->putIntentions(self::OWNER, self::MONDAY, [
            'One.',
            '   ',
            'Two.',
            '',
        ]);

        $this->assertSame(['One.', 'Two.'], array_column($facts, 'title'));
        $this->assertSame([1, 2], array_column($facts, 'position'));
    }

    /**
     * ⚠️ A SIXTH IS LEFT OUT RATHER THAN REFUSED. The drawer offers five boxes,
     * so a sixth can only arrive from a hand-made request — and the cap is the
     * shape of the table, not an argument with the reader.
     */
    public function testMoreThanFiveIntentionsKeepsTheFirstFive(): void
    {
        $facts = $this->service()->putIntentions(self::OWNER, self::MONDAY, [
            'One.',
            'Two.',
            'Three.',
            'Four.',
            'Five.',
            'Six.',
            'Seven.',
        ]);

        $this->assertCount(TaskWeekCloseService::MAX_INTENTIONS, $facts);
        $this->assertSame(['One.', 'Two.', 'Three.', 'Four.', 'Five.'], array_column($facts, 'title'));
    }

    /**
     * ⚠️ AND BLANKS COME OUT BEFORE THE CAP IS APPLIED, so an empty box in the
     * middle does not cost the reader their fifth sentence.
     */
    public function testBlanksDoNotSpendOneOfTheFiveSlots(): void
    {
        $facts = $this->service()->putIntentions(self::OWNER, self::MONDAY, [
            'One.',
            '',
            'Two.',
            '   ',
            'Three.',
            'Four.',
            'Five.',
        ]);

        $this->assertSame(
            ['One.', 'Two.', 'Three.', 'Four.', 'Five.'],
            array_column($facts, 'title')
        );
    }

    public function testATitleIsTrimmed(): void
    {
        $facts = $this->service()->putIntentions(self::OWNER, self::MONDAY, ["  Ship it.\n "]);

        $this->assertSame('Ship it.', $facts[0]['title']);
    }

    /**
     * ⚠️ THE COLUMN IS THE CAP, and it cuts by characters. Refusing the whole
     * list because the third sentence ran long would throw away the two that
     * fit.
     */
    public function testALongTitleIsCappedByCharactersAndNotBytes(): void
    {
        $long = str_repeat('à', TaskWeekCloseService::TITLE_MAX + 40);

        $facts = $this->service()->putIntentions(self::OWNER, self::MONDAY, ['Short.', $long]);

        $this->assertSame('Short.', $facts[0]['title']);
        $this->assertSame(TaskWeekCloseService::TITLE_MAX, mb_strlen($facts[1]['title']));
        $this->assertSame(str_repeat('à', TaskWeekCloseService::TITLE_MAX), $facts[1]['title']);
    }

    /**
     * ⚠️ ANYTHING THAT IS NOT A SENTENCE IS DROPPED AS A BLANK IS. An intention
     * is something somebody typed; a JSON array holding an object did not come
     * from the drawer, and it is not worth a refusal the drawer cannot provoke.
     */
    public function testSomethingThatIsNotAStringIsDroppedLikeABlank(): void
    {
        // Deliberately not `array<int, string>` — a JSON body decodes into
        // whatever it holds, and the service's job is to survive that.
        /** @var array<int, string> $titles */
        $titles = ['One.', ['nested'], 'Two.'];

        $facts = $this->service()->putIntentions(self::OWNER, self::MONDAY, $titles);

        $this->assertSame(['One.', 'Two.'], array_column($facts, 'title'));
    }

    // ------------------------------------------------------ held, and its cost

    /**
     * ⚠️ THE PRESERVATION RULE: the same sentence in the same slot keeps its
     * check, because editing the third box must not silently un-hold the first.
     */
    public function testHeldSurvivesASentenceUnchangedAtTheSamePosition(): void
    {
        $this->seedIntention(1, 'One.', true);
        $this->seedIntention(2, 'Two.', true);

        $facts = $this->service()->putIntentions(self::OWNER, self::MONDAY, ['One.', 'Rewritten.']);

        $this->assertTrue($facts[0]['held']);
        $this->assertFalse($facts[1]['held']);
    }

    /**
     * ⚠️ AND ITS COST, STATED RATHER THAN HIDDEN. `position` is the row's
     * identity, so a REORDER clears the checks it moved even though the reader
     * would say the sentences are the same ones. Matching by title anywhere in
     * the list would follow a moved sentence but has no answer for a list
     * holding the same sentence twice — and short is the safe direction: an
     * unchecked box costs a click, a `held` carried onto a sentence nobody held
     * is a claim they never made.
     */
    public function testReorderingClearsTheChecksItMoved(): void
    {
        $this->seedIntention(1, 'One.', true);
        $this->seedIntention(2, 'Two.', true);

        $facts = $this->service()->putIntentions(self::OWNER, self::MONDAY, ['Two.', 'One.']);

        $this->assertSame(['Two.', 'One.'], array_column($facts, 'title'));
        $this->assertSame([false, false], array_column($facts, 'held'));
    }

    /**
     * ⚠️ THE ROW IS REUSED RATHER THAN REPLACED, which is what `created_at` is
     * for: a delete-and-reinsert would reset it on every edit and make the
     * column say nothing. Its `updated_at` DOES move, because the sentence
     * changed.
     */
    public function testARewrittenSentenceKeepsTheRowAndMovesOnlyUpdatedAt(): void
    {
        $this->seedIntention(1, 'One.', true);

        $before = $this->storedIntentions()[0];

        $this->service()->putIntentions(self::OWNER, self::MONDAY, ['Rewritten.']);

        $after = $this->storedIntentions()[0];

        $this->assertSame($before['id'], $after['id']);
        $this->assertSame(self::SEEDED_AT, (string) $after['created_at']);
        $this->assertNotSame(self::SEEDED_AT, (string) $after['updated_at']);
        $this->assertSame(0, (int) $after['held']);
    }

    /**
     * ⚠️ AND AN UNCHANGED SENTENCE IS NOT WRITTEN AT ALL, so `updated_at`
     * records edits to the week rather than every press of Save.
     */
    public function testAnUnchangedSentenceIsNotWritten(): void
    {
        $this->seedIntention(1, 'One.', true);

        $this->service()->putIntentions(self::OWNER, self::MONDAY, ['One.']);

        $row = $this->storedIntentions()[0];

        $this->assertSame(self::SEEDED_AT, (string) $row['updated_at']);
        $this->assertSame(1, (int) $row['held']);
    }

    public function testPuttingAWeeksListLeavesAnotherWeekAlone(): void
    {
        $service = $this->service();
        $service->putIntentions(self::OWNER, $this->weeksAgo(1), ['Last week.']);

        $service->putIntentions(self::OWNER, self::MONDAY, ['This week.']);

        $this->assertSame(['Last week.'], $this->titlesOf($this->storedIntentions(self::OWNER, $this->weeksAgo(1))));
        $this->assertSame(['This week.'], $this->titlesOf($this->storedIntentions()));
    }

    public function testPuttingAWeeksListLeavesAnotherAdminAlone(): void
    {
        $this->seedIntention(1, 'Theirs.', true, self::MONDAY, self::OTHER);

        $this->service()->putIntentions(self::OWNER, self::MONDAY, ['Mine.']);

        $theirs = $this->storedIntentions(self::OTHER);

        $this->assertSame(['Theirs.'], $this->titlesOf($theirs));
        $this->assertSame(1, (int) $theirs[0]['held']);
    }

    // ------------------------------------------------------------- markHeld

    public function testMarkHeldTicksOneIntentionAndLeavesTheOthers(): void
    {
        $service = $this->service();
        $service->putIntentions(self::OWNER, self::MONDAY, ['One.', 'Two.', 'Three.']);

        $facts = $service->markHeld(self::OWNER, self::MONDAY, 2, true);

        $this->assertSame(2, $facts['position']);
        $this->assertTrue($facts['held']);
        $this->assertSame(
            [false, true, false],
            array_column($service->intentionsOf(self::OWNER, self::MONDAY), 'held')
        );
    }

    public function testMarkHeldUnticksAgain(): void
    {
        $this->seedIntention(1, 'One.', true);

        $this->assertFalse($this->service()->markHeld(self::OWNER, self::MONDAY, 1, false)['held']);
    }

    /**
     * ⚠️ NULL, NOT AN EXCEPTION, AND THE SAME NULL FOR BOTH — the read is
     * owner-scoped, so "no such slot" and "somebody else's week" are one answer
     * here and the controller turns both into the family's 404.
     */
    public function testMarkHeldAnswersNullWhenThereIsNoSuchRow(): void
    {
        $this->seedIntention(1, 'Theirs.', false, self::MONDAY, self::OTHER);

        $service = $this->service();

        $this->assertNull($service->markHeld(self::OWNER, self::MONDAY, 1, true));
        $this->assertNull($service->markHeld(self::OTHER, self::MONDAY, 4, true));
        $this->assertNull($service->markHeld(self::OTHER, self::MONDAY, 0, true));
        $this->assertSame(0, (int) $this->storedIntentions(self::OTHER)[0]['held']);
    }

    /**
     * ⚠️ A CHECK THAT DOES NOT CHANGE IS NOT WRITTEN, so `updated_at` records
     * edits rather than every time the drawer re-sent what was already there.
     */
    public function testTickingWhatIsAlreadyTickedWritesNothing(): void
    {
        $this->seedIntention(1, 'One.', true);

        $this->assertTrue($this->service()->markHeld(self::OWNER, self::MONDAY, 1, true)['held']);
        $this->assertSame(self::SEEDED_AT, (string) $this->storedIntentions()[0]['updated_at']);
    }

    // -------------------------------------------------------------- streak

    public function testAnUnbrokenRunEndingThisWeekIsCounted(): void
    {
        $this->seedClose(self::MONDAY);
        $this->seedClose($this->weeksAgo(1));
        $this->seedClose($this->weeksAgo(2));

        $this->assertSame(3, $this->service()->streakOf(self::OWNER, self::MONDAY));
    }

    /**
     * ⚠️ THE RULE MOST LIKELY TO LOOK LIKE A BUG, and the day-close's
     * "yesterday counts" one level up. The number is read in the drawer's head
     * at the moment somebody is deciding whether to close this week; a zero
     * there would be telling them their run was over in order to persuade them
     * it was not.
     */
    public function testARunEndingLastWeekStillCountsWhileThisWeekIsOpen(): void
    {
        $this->seedClose($this->weeksAgo(1));
        $this->seedClose($this->weeksAgo(2));
        $this->seedClose($this->weeksAgo(3));

        $this->assertSame(3, $this->service()->streakOf(self::OWNER, self::MONDAY));
    }

    /**
     * ⚠️ AND IT IS SKIPPED ONCE. A run that survived the week before last as
     * well would survive any number of missed weeks, which is not a run.
     */
    public function testARunEndingTheWeekBeforeLastIsOver(): void
    {
        $this->seedClose($this->weeksAgo(2));
        $this->seedClose($this->weeksAgo(3));

        $this->assertSame(0, $this->service()->streakOf(self::OWNER, self::MONDAY));
    }

    public function testAGapBreaksTheRun(): void
    {
        $this->seedClose(self::MONDAY);
        $this->seedClose($this->weeksAgo(1));
        // Nothing on weeksAgo(2) — the run stops here.
        $this->seedClose($this->weeksAgo(3));
        $this->seedClose($this->weeksAgo(4));

        $this->assertSame(2, $this->service()->streakOf(self::OWNER, self::MONDAY));
    }

    public function testAStreakIsZeroWhenNothingWasEverClosed(): void
    {
        $this->assertSame(0, $this->service()->streakOf(self::OWNER, self::MONDAY));
    }

    public function testAnotherAdminsClosesAreNotPartOfYourRun(): void
    {
        $this->seedClose(self::MONDAY, self::OWNER);
        $this->seedClose($this->weeksAgo(1), self::OTHER);
        $this->seedClose($this->weeksAgo(2), self::OTHER);

        $this->assertSame(1, $this->service()->streakOf(self::OWNER, self::MONDAY));
    }

    /**
     * ⚠️ A WEEK ABOVE THIS ONE IS NOT READ AT ALL, and on this method the
     * `<= monday` clause earns its keep through the WINDOW rather than through
     * the walk: `TaskStreak` starts at the current bucket and never visits one
     * above it, so a stray future row could not lengthen the run — but the read
     * is the last {@see TaskWeekCloseService::STREAK_WINDOW} rows DESCENDING,
     * so enough of them would fill it and push the reader's own history off the
     * end. Nothing in the drawer offers a future close; `monday` is whatever
     * the caller POSTed.
     */
    public function testWeeksInTheFutureCannotCrowdTheRunOutOfTheReadWindow(): void
    {
        $this->seedClose(self::MONDAY);
        $this->seedClose($this->weeksAgo(1));

        foreach (range(1, TaskWeekCloseService::STREAK_WINDOW) as $ahead) {
            $this->seedClose(Carbon::parse(self::MONDAY)->addWeeks($ahead)->format('Y-m-d'));
        }

        $this->assertSame(2, $this->service()->streakOf(self::OWNER, self::MONDAY));
    }

    /**
     * ⚠️ ONE QUERY, AND THE WALK IS BOUNDED BY IT. A run longer than
     * {@see TaskWeekCloseService::STREAK_WINDOW} reads as the window — five
     * years of never missing a week, and a badge that says 260 instead of 261
     * is not a failure anybody can see.
     */
    public function testTheRunIsCappedAtTheReadWindow(): void
    {
        foreach (range(0, TaskWeekCloseService::STREAK_WINDOW + 20) as $back) {
            $this->seedClose($this->weeksAgo($back));
        }

        $this->assertSame(
            TaskWeekCloseService::STREAK_WINDOW,
            $this->service()->streakOf(self::OWNER, self::MONDAY)
        );
    }

    // ------------------------------------------------------------ the runs

    /**
     * ⚠️ ONE WALK, TWO BOUNDS. Unlike the day-close pair — which keeps a
     * hand-written walk beside `TaskStreak::measure()` and needs a test to stop
     * the two drifting — both methods here ARE `measure()`, so this assertion
     * pins the bound rather than the arithmetic.
     */
    public function testTheCurrentRunAgreesWithTheStreakItIsAlsoRead(): void
    {
        foreach ([0, 1, 2, 5, 6] as $back) {
            $this->seedClose($this->weeksAgo($back));
        }

        $runs = $this->service()->runsOf(self::OWNER, self::MONDAY);

        $this->assertSame(3, $runs['current']);
        $this->assertSame($this->service()->streakOf(self::OWNER, self::MONDAY), $runs['current']);
    }

    /**
     * ⚠️ THE LONGEST RUN IS WHAT THE BADGE FAMILY IS MEASURED ON, per
     * TaskBadges' own rule: a badge a single quiet week could take back is a
     * punishment, not an award. So an old run beats a shorter current one.
     */
    public function testTheLongestRunIsFoundAnywhereInTheHistory(): void
    {
        // A five-week run last spring, and a two-week one ending this week.
        foreach ([20, 19, 18, 17, 16, 1, 0] as $back) {
            $this->seedClose($this->weeksAgo($back));
        }

        $this->assertSame(
            ['current' => 2, 'longest' => 5],
            $this->service()->runsOf(self::OWNER, self::MONDAY)
        );
    }

    public function testTheRunStillGoingCanBeTheLongest(): void
    {
        foreach (range(0, 3) as $back) {
            $this->seedClose($this->weeksAgo($back));
        }

        $this->assertSame(
            ['current' => 4, 'longest' => 4],
            $this->service()->runsOf(self::OWNER, self::MONDAY)
        );
    }

    /**
     * ⚠️ AN OPEN THIS-WEEK DOES NOT END THE RUN, here as in `streakOf()`: the
     * Friday you read the number is the Friday this week is not closed yet.
     */
    public function testAnOpenWeekLeavesBothRunsIntact(): void
    {
        foreach ([1, 2, 3] as $back) {
            $this->seedClose($this->weeksAgo($back));
        }

        $this->assertSame(
            ['current' => 3, 'longest' => 3],
            $this->service()->runsOf(self::OWNER, self::MONDAY)
        );
    }

    public function testAnotherAdminsClosesAreNotPartOfEitherRun(): void
    {
        foreach (range(0, 4) as $back) {
            $this->seedClose($this->weeksAgo($back), self::OTHER);
        }

        $this->seedClose(self::MONDAY);

        $this->assertSame(
            ['current' => 1, 'longest' => 1],
            $this->service()->runsOf(self::OWNER, self::MONDAY)
        );
    }

    /**
     * ⚠️ A WEEK ABOVE THIS ONE IS NOT HISTORY, AND IS NOT A WALK EITHER.
     * `monday` is whatever the caller POSTed, so a hand-made request can put a
     * row in 2999 — and without the `<= monday` clause
     * `TaskStreak::longestRun()` would walk from the reader's first close to
     * that row a week at a time, on a page Home renders.
     */
    public function testAWeekInTheFutureIsInNeitherRunAndIsNotWalkedTo(): void
    {
        $this->seedClose(self::MONDAY);
        // Two consecutive Mondays in 2999, seeded past the service as a
        // hand-made request would reach the table. Unclamped they would be a
        // run of TWO, beating the reader's own — and `longestRun()` would walk
        // fifty thousand weeks to find it.
        $this->seedClose('2999-01-07');
        $this->seedClose('2999-01-14');

        $this->assertSame(
            ['current' => 1, 'longest' => 1],
            $this->service()->runsOf(self::OWNER, self::MONDAY)
        );
    }

    /**
     * ⚠️ UNBOUNDED BACKWARDS, UNLIKE {@see TaskWeekCloseService::streakOf()}.
     * "Longest ever" is a question about the whole history, and a windowed
     * answer would quietly mean "longest in the last five years" while the
     * badge said otherwise.
     */
    public function testTheRunsAreNotCappedAtTheStreakWindow(): void
    {
        $weeks = TaskWeekCloseService::STREAK_WINDOW + 20;

        foreach (range(0, $weeks) as $back) {
            $this->seedClose($this->weeksAgo($back));
        }

        $this->assertSame($weeks + 1, $this->service()->runsOf(self::OWNER, self::MONDAY)['longest']);
    }

    // ----------------------------------------------------- the two nudges

    /**
     * Phase W3. Both nudges — the plan head's dot and the home card's line
     * about last week — ask this and nothing else about the ledger.
     */
    public function testIsUnclosedAnswersTheStateOfOneWeek(): void
    {
        $this->seedClose(self::MONDAY);

        $this->assertFalse($this->service()->isUnclosed(self::OWNER, self::MONDAY));
        $this->assertTrue($this->service()->isUnclosed(self::OWNER, $this->weeksAgo(1)));
    }

    public function testIsUnclosedIsOneAdminsOwnBusiness(): void
    {
        $this->seedClose(self::MONDAY, self::OTHER);

        $this->assertTrue($this->service()->isUnclosed(self::OWNER, self::MONDAY));
        $this->assertFalse($this->service()->isUnclosed(self::OTHER, self::MONDAY));
    }

    /**
     * ⚠️ THE ONE ANSWER THAT SEPARATES THIS FROM `closeOf() === null`, and the
     * whole reason it exists. On an instance whose migration has not landed
     * `closeOf()` answers null — indistinguishable from "the week is open" —
     * and a nudge built on that would put a dot on a button whose every press
     * is a 422, on every planner on the instance, for the length of a deploy.
     */
    public function testNoLedgerMeansNoNudge(): void
    {
        $this->pdo()->exec('DROP TABLE week_closes');

        $this->assertFalse($this->service()->isUnclosed(self::OWNER, self::MONDAY));
        // And the difference from the older read, stated rather than implied.
        $this->assertNull($this->service()->closeOf(self::OWNER, self::MONDAY));
    }

    // -------------------------------------------------------- young tables

    /**
     * ⚠️ THE YOUNG-TABLE POSTURE, AND IT ONLY FIRES BECAUSE THE SERVICE IMPORTS
     * `Throwable`. A bare `catch (Throwable)` inside `App\Services`
     * catches `App\Services\Throwable`, which is nothing — and this test
     * is the one that would go red for it. A deploy checks out code before it
     * migrates, so a planner rendered in that window must draw itself
     * untouched.
     */
    public function testReadsAnswerEmptyWhenTheTablesAreNotThereYet(): void
    {
        $this->pdo()->exec('DROP TABLE week_closes');
        $this->pdo()->exec('DROP TABLE week_intentions');

        $service = $this->service();

        $this->assertNull($service->closeOf(self::OWNER, self::MONDAY));
        $this->assertSame([], $service->intentionsOf(self::OWNER, self::MONDAY));
        $this->assertSame(0, $service->streakOf(self::OWNER, self::MONDAY));
        $this->assertSame(['current' => 0, 'longest' => 0], $service->runsOf(self::OWNER, self::MONDAY));
        $this->assertFalse($service->isUnclosed(self::OWNER, self::MONDAY));
    }

    /**
     * ⚠️ THE OPENING HALF'S OWN `isUnclosed()`, AND THE REASON IT EXISTS. An
     * empty LIST is two different worlds — "nobody wrote anything for this week"
     * and "this instance has no ledger yet" — and the planner's opening dot was
     * built on the first meaning alone: mid-deploy it appeared on every planner
     * on the instance, saying *"nothing written down for this week yet"* and
     * pointing at a Save that could only fail. NULL is the third answer.
     */
    public function testIntentionsKnownTellsAnEmptyWeekFromAnAbsentLedger(): void
    {
        $service = $this->service();

        $this->assertSame([], $service->intentionsKnown(self::OWNER, self::MONDAY));

        $this->pdo()->exec('DROP TABLE week_intentions');

        $this->assertNull($service->intentionsKnown(self::OWNER, self::MONDAY));
        // And the older read's contract is untouched for the callers that draw
        // nothing either way.
        $this->assertSame([], $service->intentionsOf(self::OWNER, self::MONDAY));
    }

    public function testIntentionsKnownAnswersTheListWhenThereIsOne(): void
    {
        $this->seedIntention(1, 'Ship it.');
        $this->seedIntention(2, 'Rest on Friday.');

        $this->assertSame(
            ['Ship it.', 'Rest on Friday.'],
            array_column((array) $this->service()->intentionsKnown(self::OWNER, self::MONDAY), 'title')
        );
    }

    /**
     * ⚠️ AND A DATE THAT IS NOT A MONDAY IS NULL TOO, not an empty list — the
     * `isUnclosed()` posture. Both unanswerable states are one answer to the one
     * caller: do not offer the editor.
     */
    public function testIntentionsKnownAnswersNullForADateThatIsNotAMonday(): void
    {
        $this->assertNull($this->service()->intentionsKnown(self::OWNER, self::TUESDAY));
    }

    /**
     * ⚠️ AND THE WRITES KEEP NO SUCH GUARD, which is the other half of the
     * decision. A save that swallowed its own failure would draw a streak on a
     * week it never recorded, or a plan on a Monday it never stored.
     */
    public function testClosingFailsLoudlyWhenTheTableIsNotThereYet(): void
    {
        $this->pdo()->exec('DROP TABLE week_closes');

        $this->expectException(QueryException::class);

        $this->service()->close(self::OWNER, self::MONDAY, null);
    }

    public function testPuttingIntentionsFailsLoudlyWhenTheTableIsNotThereYet(): void
    {
        $this->pdo()->exec('DROP TABLE week_intentions');

        $this->expectException(QueryException::class);

        $this->service()->putIntentions(self::OWNER, self::MONDAY, ['One.']);
    }

    public function testMarkingHeldFailsLoudlyWhenTheTableIsNotThereYet(): void
    {
        $this->pdo()->exec('DROP TABLE week_intentions');

        $this->expectException(QueryException::class);

        $this->service()->markHeld(self::OWNER, self::MONDAY, 1, true);
    }

    // -------------------------------------------------------------- races

    /**
     * Two presses of one button, arranged: the service looks, sees nothing, and
     * the row appears before its insert.
     *
     * @param int $blindLooks How many times `rowFor()` answers null before it
     *        starts telling the truth.
     * @return TaskWeekCloseService
     */
    private function blindService(int $blindLooks): TaskWeekCloseService
    {
        return new class ($blindLooks) extends TaskWeekCloseService {
            public function __construct(private int $blindLooks)
            {
            }

            protected function rowFor(int $adminId, string $monday): ?WeekClose
            {
                if ($this->blindLooks > 0) {
                    $this->blindLooks--;

                    return null;
                }

                return parent::rowFor($adminId, $monday);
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
        $this->seedClose(self::MONDAY, self::OWNER, 'The winner.');

        $facts = $this->blindService(1)->close(self::OWNER, self::MONDAY, 'The loser.');

        $this->assertSame('The loser.', $facts['note']);
        // 18:00 on the Monday, from the seed — not the Friday 19:42 this run
        // would have written.
        $this->assertSame(self::MONDAY . ' 18:00:00', $facts['closed_at']);
        $this->assertSame(1, $this->closeCount());
    }

    /**
     * ⚠️ AND A FAILURE IT CANNOT EXPLAIN TRAVELS. Believing the exception class
     * alone would report a close that never happened; the re-read is what tells
     * "somebody beat me to it" from "this write failed".
     */
    public function testAWriteThatFailsForAnotherReasonIsNotSwallowed(): void
    {
        $this->seedClose(self::MONDAY, self::OWNER, 'The winner.');

        $this->expectException(QueryException::class);

        // Blind on the re-read as well, so the branch has nothing to hand back.
        $this->blindService(2)->close(self::OWNER, self::MONDAY, 'The loser.');
    }

    /**
     * ⚠️ THE OTHER RACE, AND THIS IS THE ONLY HONEST THING SQLITE CAN SAY ABOUT
     * IT. `putIntentions()` replaces a list against what it just read, so two
     * tabs saving the same Monday inside one transaction each would either
     * collide on `UNIQUE(user_id, monday, position)` — a 500 with no sentence
     * in it — or, on the shorter-list path, have the loser's `UPDATE` touch
     * nought rows and hand back a list describing rows the winner had already
     * deleted. `lockForUpdate()` on the read is what makes the second
     * transaction wait and re-read.
     *
     * ⚠️ AND IT COMPILES TO NOTHING ON SQLITE, which is the whole reason this is
     * a source assertion rather than a behavioural one: this suite exercises the
     * path and can prove none of the concurrency —
     * `TaskService::inGroupLock()`'s bargain, in the same words. What IS
     * provable here is that the lock is asked for, and asked for on the read
     * INSIDE the transaction rather than on one of the four unlocked reads
     * around it.
     */
    public function testTheListIsReplacedAgainstALockedRead(): void
    {
        $file = __DIR__ . '/../../../app/Services/TaskWeekCloseService.php';

        // ⚠️ READ THE FILE, THEN PROVE YOU READ IT. This assertion is source
        // text, so a wrong path makes $source '' and every strpos() below
        // returns false -- which a NEGATIVE assertion would then pass, for
        // ever, against nothing. The path was wrong until now: the port
        // flattened app/Services/Tasks/ into app/Services/, and nothing but
        // this line still said otherwise.
        $this->assertFileExists($file);
        $source = (string) file_get_contents($file);
        $this->assertNotSame('', $source, 'the file must actually have been read');

        $writing = substr($source, (int) strpos($source, 'public function putIntentions('));
        $untilNext = substr($writing, 0, (int) strpos($writing, 'public function markHeld('));

        $this->assertStringContainsString('DB::transaction(', $untilNext);
        $this->assertStringContainsString(
            '$this->intentionRows($adminId, $monday, true)',
            $untilNext,
            'the replacement reads the list unlocked'
        );

        // And `true` is the lock rather than some other flag that happens to sit
        // in that argument.
        $reading = substr($source, (int) strpos($source, 'private function intentionRows('));

        $this->assertStringContainsString('if ($lock) {', $reading);
        $this->assertStringContainsString('$query->lockForUpdate();', $reading);
        // The reads take no lock: a drawer drawing a list would be taking a
        // write lock to look. One CALL in the file — the prose above it names
        // the method, which is what makes the rule readable.
        $this->assertSame(1, substr_count($source, '->lockForUpdate();'));
    }

    // ---------------------------------------------------------- the words

    /**
     * ⚠️ `require`d, NEVER THROUGH `__()` — the rule the product's other lang
     * tests state: a missing key falls back to the key string, so an assertion
     * made through the helper compares a translation against itself. The
     * service refuses exactly two things; the drawers' own words are pinned in
     * the feature test.
     */
    public function testTheTwoRefusalsExistInEveryLanguage(): void
    {
        foreach (['en', 'it', 'es'] as $locale) {
            /** @var array<string, mixed> $lang */
            $lang = require __DIR__ . '/../../../lang/' . $locale . '/app.php';

            foreach (['week_close_err_monday', 'week_close_err_window'] as $key) {
                $this->assertArrayHasKey($key, $lang, "{$locale}.{$key}");
                $this->assertNotSame('', trim((string) $lang[$key]), "{$locale}.{$key}");
            }
        }
    }
}
