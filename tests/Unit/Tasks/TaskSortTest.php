<?php

namespace Tests\Unit\Tasks;

use App\Models\Task;
use App\Services\TaskSort;
use Illuminate\Support\Collection;
use PHPUnit\Framework\TestCase;
use stdClass;

/**
 * The four orders a board and a list can be drawn in.
 *
 * ⚠️ Three of these are places where "no answer" must not be read as an
 * answer: undated work is not "far away", a null priority is not "medium", and
 * an unassigned task is not somebody called "". All three go LAST, and all
 * three are what a naive comparator gets wrong — PHP sorts null before every
 * string, so each one would otherwise lead the page.
 *
 * ⚠️ And the tie-break, which is the one nobody writes a test for: without a
 * stable last resort two tasks sharing a due date swap places between two loads
 * of the same page, which reads as the board rearranging itself.
 *
 * ⚠️ AND THE SEQUENCE. This held ONE key until 2026-08-21, so the cases below
 * that pass a bare 'due' are also the backward-compatibility suite: every link,
 * bookmark and test in the product says `?sort=due`, and it has to keep meaning
 * what it meant. `tests/js/tasks-resort.test.mjs` mirrors the comparator
 * case for case, because the browser re-sorts a row without a round trip.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/TaskSortTest.php
 */
final class TaskSortTest extends TestCase
{
    /**
     * A task-shaped plain object. No container, no Eloquent: TaskSort reads
     * properties and nothing else, and this test is what pins that.
     *
     * @param array<string, mixed> $attributes
     * @return stdClass
     */
    private function task(array $attributes): stdClass
    {
        $task = new stdClass();
        $task->id = $attributes['id'] ?? 0;
        // ⚠️ `link_rank`, WHICH IS THE BOARD'S PLACE. A task has no place of its
        // own — it is third here and eleventh there — so the rows a board hands
        // TaskSort carry the projection Task::inSpace() adds, and the tie-break
        // reads that. This set `link_position`, which TaskSort stopped reading
        // when the index became a rank: every row then looked unplaced, and the
        // tie-break fell through to the id alone.
        //
        // ⚠️ ZERO-PADDED, because a rank is compared as TEXT. The cases below
        // are written as small integers for legibility; `'0002'` sorts after
        // `'0000'` under strcmp, which is what the database will do with them.
        $task->link_rank = array_key_exists('position', $attributes)
            ? sprintf('%04d', (int) $attributes['position'])
            : '0000';
        $task->title = $attributes['title'] ?? '';
        $task->due_date = $attributes['due_date'] ?? null;
        $task->priority = $attributes['priority'] ?? null;
        $task->assignee = null;

        if (array_key_exists('assignee', $attributes) && $attributes['assignee'] !== null) {
            $assignee = new stdClass();
            $assignee->full_name = $attributes['assignee'];
            $assignee->username = $attributes['username'] ?? '';
            $task->assignee = $assignee;
        }

        return $task;
    }

    /**
     * @param Collection<int, stdClass> $sorted
     * @return array<int, int>
     */
    private function ids(Collection $sorted): array
    {
        return $sorted->map(fn (stdClass $task): int => (int) $task->id)->all();
    }

    public function testAnUnknownSortIsNoSortAtAll(): void
    {
        $this->assertSame(TaskSort::MANUAL, TaskSort::from('sideways')->key);
        $this->assertSame(TaskSort::MANUAL, TaskSort::from(null)->key);
        $this->assertSame(TaskSort::MANUAL, TaskSort::from(['due'])->key);
        $this->assertSame(TaskSort::DUE, TaskSort::from('due')->key);
    }

    public function testOverviewRefusesTheOrdersItCannotDraw(): void
    {
        // Manual needs a `position` the three lanes do not share, and every row
        // on Overview is assigned to the reader — so both fall back to due.
        $this->assertSame(
            TaskSort::DUE,
            TaskSort::from('manual', TaskSort::OVERVIEW_OPTIONS)->key
        );
        $this->assertSame(
            TaskSort::DUE,
            TaskSort::from('assignee', TaskSort::OVERVIEW_OPTIONS)->key
        );
        $this->assertSame(
            TaskSort::PRIORITY,
            TaskSort::from('priority', TaskSort::OVERVIEW_OPTIONS)->key
        );
    }

    public function testManualLeavesTheTeamsOwnArrangementAlone(): void
    {
        $tasks = new Collection([
            $this->task(['id' => 1, 'position' => 0, 'due_date' => '2030-01-01']),
            $this->task(['id' => 2, 'position' => 1, 'due_date' => '2020-01-01']),
        ]);

        $this->assertSame([1, 2], $this->ids(TaskSort::from('manual')->sort($tasks)));
        $this->assertTrue(TaskSort::from('manual')->isManual());
        $this->assertFalse(TaskSort::from('due')->isManual());
    }

    public function testUndatedWorkSortsAfterEveryDate(): void
    {
        $tasks = new Collection([
            $this->task(['id' => 1, 'due_date' => null]),
            $this->task(['id' => 2, 'due_date' => '2099-12-31']),
            $this->task(['id' => 3, 'due_date' => '2026-08-19']),
        ]);

        $this->assertSame([3, 2, 1], $this->ids(TaskSort::from('due')->sort($tasks)));
    }

    public function testACarbonAndAStringAreTheSameDate(): void
    {
        $tasks = new Collection([
            $this->task(['id' => 1, 'due_date' => '2026-08-20 00:00:00']),
            $this->task(['id' => 2, 'due_date' => new \DateTimeImmutable('2026-08-19 23:00:00')]),
        ]);

        $this->assertSame([2, 1], $this->ids(TaskSort::from('due')->sort($tasks)));
    }

    public function testPriorityRunsUrgentToLowAndUnsetLast(): void
    {
        $tasks = new Collection([
            $this->task(['id' => 1, 'priority' => Task::PRIORITY_LOW]),
            $this->task(['id' => 2, 'priority' => null]),
            $this->task(['id' => 3, 'priority' => Task::PRIORITY_URGENT]),
            $this->task(['id' => 4, 'priority' => Task::PRIORITY_MEDIUM]),
            $this->task(['id' => 5, 'priority' => Task::PRIORITY_HIGH]),
        ]);

        $this->assertSame([3, 5, 4, 1, 2], $this->ids(TaskSort::from('priority')->sort($tasks)));
    }

    public function testDeadlineIsTheSecondQuestionUnderPriority(): void
    {
        // Two urgent tasks: the one due tomorrow is the one to look at.
        $tasks = new Collection([
            $this->task(['id' => 1, 'priority' => Task::PRIORITY_URGENT, 'due_date' => '2026-11-01']),
            $this->task(['id' => 2, 'priority' => Task::PRIORITY_URGENT, 'due_date' => '2026-08-20']),
            $this->task(['id' => 3, 'priority' => Task::PRIORITY_HIGH, 'due_date' => '2026-08-19']),
        ]);

        $this->assertSame([2, 1, 3], $this->ids(TaskSort::from('priority')->sort($tasks)));
    }

    public function testAssigneeIsAlphabeticalRegardlessOfCaseAndUnassignedLast(): void
    {
        $tasks = new Collection([
            $this->task(['id' => 1, 'assignee' => 'Zoe Adams']),
            $this->task(['id' => 2, 'assignee' => null]),
            $this->task(['id' => 3, 'assignee' => 'alice bianchi']),
        ]);

        $this->assertSame([3, 1, 2], $this->ids(TaskSort::from('assignee')->sort($tasks)));
    }

    public function testAnAssigneeWithNoFullNameSortsUnderTheirHandle(): void
    {
        $tasks = new Collection([
            $this->task(['id' => 1, 'assignee' => 'Bruno Neri']),
            $this->task(['id' => 2, 'assignee' => '', 'username' => 'anna']),
        ]);

        $this->assertSame([2, 1], $this->ids(TaskSort::from('assignee')->sort($tasks)));
    }

    /**
     * ⚠️ THE RANK, AND THEN THE ID — NOT A POSITION. `space_links` carries
     * `rank` and no `position` column: rank replaced it and the column was
     * dropped, so `link_position` is a projection no row has and an ordering by
     * it can never happen. The fixture still takes a `position`, deliberately,
     * and writes it into `link_rank` — the projection a board actually hands
     * TaskSort — which is why 4 leads here and the id only breaks the tie
     * between 1 and 9.
     */
    public function testTiesFallBackToTheRankThenTheId(): void
    {
        $tasks = new Collection([
            $this->task(['id' => 9, 'position' => 2, 'due_date' => '2026-08-19']),
            $this->task(['id' => 4, 'position' => 0, 'due_date' => '2026-08-19']),
            $this->task(['id' => 1, 'position' => 2, 'due_date' => '2026-08-19']),
        ]);

        $this->assertSame([4, 1, 9], $this->ids(TaskSort::from('due')->sort($tasks)));
    }

    public function testTheKeysAreRebuiltSoTheViewsIterateInTheNewOrder(): void
    {
        $tasks = new Collection([
            $this->task(['id' => 1, 'due_date' => '2030-01-01']),
            $this->task(['id' => 2, 'due_date' => '2020-01-01']),
        ]);

        $this->assertSame([0, 1], array_keys(TaskSort::from('due')->sort($tasks)->all()));
    }

    public function testEveryBranchOfTheSubtaskMapIsSortedToo(): void
    {
        $byParent = [
            7 => [
                $this->task(['id' => 71, 'due_date' => null]),
                $this->task(['id' => 72, 'due_date' => '2026-08-19']),
            ],
        ];

        $sorted = TaskSort::from('due')->sortTree($byParent);

        $this->assertSame([72, 71], array_map(static fn ($task): int => (int) $task->id, $sorted[7]));
        // Manual leaves the map exactly as it arrived.
        $this->assertSame($byParent, TaskSort::from('manual')->sortTree($byParent));
    }

    public function testASequenceIsReadInTheOrderItIsWritten(): void
    {
        $sort = TaskSort::from('assignee,due:desc');

        $this->assertSame(
            [
                ['key' => TaskSort::ASSIGNEE, 'direction' => TaskSort::ASC],
                ['key' => TaskSort::DUE, 'direction' => TaskSort::DESC],
            ],
            $sort->sorts
        );
        // The first entry is what every screen that can show only one thing
        // reads, and it is the property this class had before it had a list.
        $this->assertSame(TaskSort::ASSIGNEE, $sort->key);
        $this->assertSame(TaskSort::ASC, $sort->direction);
        $this->assertSame(2, $sort->count());
    }

    public function testJunkInASequenceIsDroppedWithoutTakingTheSequenceWithIt(): void
    {
        // A stale bookmark naming an order that no longer exists must not empty
        // the board, and must not lose the orders beside it.
        $this->assertSame('due,priority', TaskSort::from('due,sideways,priority')->toParam());
        // Nor may a key appear twice: "due date, then due date" is not an order.
        $this->assertSame('due', TaskSort::from('due,due:desc')->toParam());
        // An unreadable direction is the natural one, not a refusal.
        $this->assertSame('due', TaskSort::from('due:sideways')->toParam());
    }

    public function testTheNaturalDirectionIsWrittenAsNothing(): void
    {
        // Which is what keeps every `?sort=due` link in the product working.
        $this->assertSame('due', TaskSort::from('due:asc')->toParam());
        $this->assertSame('due:desc', TaskSort::from('due:desc')->toParam());
        $this->assertSame('', TaskSort::from('manual')->toParam());
    }

    public function testOverviewTakesOneOrderAndIgnoresWhatFollowsIt(): void
    {
        // Its two orders are bucket HEADINGS there, so a second has nothing to
        // decide.
        $sort = TaskSort::from('priority,due', TaskSort::OVERVIEW_OPTIONS);

        $this->assertSame(1, $sort->count());
        $this->assertSame(TaskSort::PRIORITY, $sort->key);
        $this->assertFalse(TaskSort::stacks(TaskSort::OVERVIEW_OPTIONS));
        $this->assertTrue(TaskSort::stacks(TaskSort::OPTIONS));
    }

    public function testReversingAnOrderLeavesTheRowsWithNoAnswerAtTheBottom(): void
    {
        // ⚠️ THE ONE RULE A REVERSED SORT MUST NOT REVERSE. Undated work is not
        // "far away", a null priority is not "medium", and an unassigned task
        // is not somebody called "" — flipping the order asks a different
        // question about the ANSWERS, not about their absence.
        $dated = new Collection([
            $this->task(['id' => 1, 'due_date' => '2026-08-19']),
            $this->task(['id' => 2, 'due_date' => null]),
            $this->task(['id' => 3, 'due_date' => '2099-12-31']),
        ]);

        $this->assertSame([3, 1, 2], $this->ids(TaskSort::from('due:desc')->sort($dated)));

        $ranked = new Collection([
            $this->task(['id' => 1, 'priority' => Task::PRIORITY_URGENT]),
            $this->task(['id' => 2, 'priority' => null]),
            $this->task(['id' => 3, 'priority' => Task::PRIORITY_LOW]),
        ]);

        $this->assertSame([3, 1, 2], $this->ids(TaskSort::from('priority:desc')->sort($ranked)));

        $named = new Collection([
            $this->task(['id' => 1, 'assignee' => 'alice bianchi']),
            $this->task(['id' => 2, 'assignee' => null]),
            $this->task(['id' => 3, 'assignee' => 'Zoe Adams']),
        ]);

        $this->assertSame([3, 1, 2], $this->ids(TaskSort::from('assignee:desc')->sort($named)));
    }

    public function testTheSecondOrderDecidesWhatTheFirstCouldNot(): void
    {
        $tasks = new Collection([
            $this->task(['id' => 1, 'assignee' => 'Bruno Neri', 'priority' => Task::PRIORITY_LOW]),
            $this->task(['id' => 2, 'assignee' => 'alice bianchi', 'priority' => Task::PRIORITY_LOW]),
            $this->task(['id' => 3, 'assignee' => 'Bruno Neri', 'priority' => Task::PRIORITY_URGENT]),
        ]);

        $this->assertSame([2, 3, 1], $this->ids(TaskSort::from('assignee,priority')->sort($tasks)));
        // The other way round is a different screen, which is the whole reason
        // the sequence is ordered.
        $this->assertSame([3, 2, 1], $this->ids(TaskSort::from('priority,assignee')->sort($tasks)));
    }

    public function testTheDeadlineStopsBeingTheHiddenSecondQuestionOnceSomebodyAsksIt(): void
    {
        $tasks = new Collection([
            $this->task(['id' => 1, 'priority' => Task::PRIORITY_URGENT, 'due_date' => '2026-11-01']),
            $this->task(['id' => 2, 'priority' => Task::PRIORITY_URGENT, 'due_date' => '2026-08-20']),
        ]);

        // Unasked, it still decides — this is what every single-key board has
        // always done.
        $this->assertSame([2, 1], $this->ids(TaskSort::from('priority')->sort($tasks)));
        // Asked for the other way round, it is the reader's answer that wins
        // rather than a rule nobody could see.
        $this->assertSame([1, 2], $this->ids(TaskSort::from('priority,due:desc')->sort($tasks)));
    }

    public function testTheSequenceIsBuiltOneRowAtATime(): void
    {
        $sort = TaskSort::from('due');

        $this->assertSame('due,priority', $sort->with(TaskSort::PRIORITY)->toParam());
        // Never twice, and never something that is not an order.
        $this->assertSame('due', $sort->with(TaskSort::DUE)->toParam());
        $this->assertSame('due', $sort->with(TaskSort::MANUAL)->toParam());

        $this->assertSame('due:desc', $sort->flipped(TaskSort::DUE)->toParam());
        $this->assertSame('', $sort->without(TaskSort::DUE)->toParam());
        // Removing something that is not there is not an error.
        $this->assertSame('due', $sort->without(TaskSort::PRIORITY)->toParam());

        // ⚠️ THE RULE, NOT A LITERAL LIST. Pinning the catalogue makes this
        // fail the day an order is added, which is a test complaining about a
        // feature rather than about a bug — so what is asserted is what
        // unused() is FOR: the orders this page offers, minus the ones already
        // in force, in the sequence the picker draws them.
        $unused = $sort->unused();

        $this->assertNotContains(TaskSort::DUE, $unused, 'the order in force was offered again');
        $this->assertContains(TaskSort::PRIORITY, $unused);
        $this->assertContains(TaskSort::ASSIGNEE, $unused);
        $this->assertSame([], array_diff($unused, TaskSort::OPTIONS), 'offered an order this page has not');
        $this->assertSame([], array_diff($unused, TaskSort::KEYS), 'offered something that is not an order');
        $this->assertSame(array_values(array_intersect(TaskSort::KEYS, $unused)), $unused);
        $this->assertTrue($sort->has(TaskSort::DUE));
        $this->assertSame(TaskSort::ASC, $sort->directionOf(TaskSort::DUE));
        $this->assertNull($sort->directionOf(TaskSort::PRIORITY));
    }

    public function testAnOrderCanBeMovedUpAndDownTheSequence(): void
    {
        $sort = TaskSort::from('due,priority,assignee');

        $this->assertSame('priority,due,assignee', $sort->moved(TaskSort::PRIORITY, -1)->toParam());
        $this->assertSame('due,assignee,priority', $sort->moved(TaskSort::PRIORITY, 1)->toParam());
        // Off either end is a no-op, not an error: a link somebody edited by
        // hand must not 500.
        $this->assertSame('due,priority,assignee', $sort->moved(TaskSort::DUE, -1)->toParam());
        $this->assertSame('due,priority,assignee', $sort->moved(TaskSort::ASSIGNEE, 1)->toParam());
        $this->assertSame('due,priority,assignee', $sort->moved('sideways', 1)->toParam());
    }

    public function testPressingAColumnHeadingCyclesThroughThreeStates(): void
    {
        // ⚠️ AND THE THIRD IS THE ARRANGED ORDER, which is what gives the grips
        // and the dragging back. There is one natural direction per key, so a
        // second press has to mean something else or mean nothing.
        $manual = TaskSort::from('manual');

        $this->assertSame('due', $manual->pressed(TaskSort::DUE)->toParam());
        $this->assertSame('due:desc', TaskSort::from('due')->pressed(TaskSort::DUE)->toParam());
        $this->assertSame('', TaskSort::from('due:desc')->pressed(TaskSort::DUE)->toParam());

        // A heading REPLACES the sequence rather than appending to it: it is
        // the one column the reader is looking at.
        $this->assertSame('priority', TaskSort::from('due,assignee')->pressed(TaskSort::PRIORITY)->toParam());
    }

    public function testTheDefaultOrderCarriesNothingInTheUrl(): void
    {
        $this->assertSame([], TaskSort::from('manual')->queryExtra());
        $this->assertSame(['sort' => 'due'], TaskSort::from('due')->queryExtra());
        // Overview starts on due, so due is what its links leave out.
        $this->assertSame([], TaskSort::from('due')->queryExtra(TaskSort::DUE));
        $this->assertSame(['sort' => 'priority'], TaskSort::from('priority')->queryExtra(TaskSort::DUE));
        // A sequence carries the whole of itself.
        $this->assertSame(
            ['sort' => 'assignee,due:desc'],
            TaskSort::from('assignee,due:desc')->queryExtra()
        );
    }
    /**
     * ⚠️ THE COLON IS ALREADY SPENT ON THE DIRECTION, which is why a field key
     * is `field.12` and not `field:12`. Written the other way, `readEntry()`
     * would split it into the key "field" — which is not an order — running in
     * a direction called "12", and quietly read that as ascending.
     */
    public function testACustomFieldKeyIsReadAndWrittenWithADot(): void
    {
        $allowed = TaskSort::withFields(TaskSort::OPTIONS, [12, 3]);

        $this->assertSame('field.12', TaskSort::fieldKey(12));
        $this->assertSame(12, TaskSort::fieldIdOf('field.12'));
        $this->assertNull(TaskSort::fieldIdOf('field.0'));
        $this->assertNull(TaskSort::fieldIdOf('field.3.5'));
        $this->assertNull(TaskSort::fieldIdOf('due'));

        $this->assertSame('field.12', TaskSort::from('field.12', $allowed)->toParam());
        $this->assertSame('field.3:desc', TaskSort::from('field.3:desc', $allowed)->toParam());
        $this->assertSame('due,field.12', TaskSort::from('due,field.12', $allowed)->toParam());
    }

    /**
     * ⚠️ FIELD IDS ARE GLOBAL AND FIELDS BELONG TO ONE BOARD. Only the page can
     * say whether 12 is a field HERE, and it says it in $allowed — so a link
     * carrying another board's field has to be no order rather than an order
     * over a column of blanks.
     */
    public function testAFieldThisBoardDoesNotDefineIsNoOrder(): void
    {
        $allowed = TaskSort::withFields(TaskSort::OPTIONS, [12]);

        $this->assertSame('', TaskSort::from('field.99', $allowed)->toParam());
        // And it does not take the rest of the sequence with it.
        $this->assertSame('due', TaskSort::from('due,field.99', $allowed)->toParam());
        // A board with no fields at all offers none.
        $this->assertSame('', TaskSort::from('field.12', TaskSort::OPTIONS)->toParam());
    }

    /**
     * ⚠️ "Add sort" WALKS WHAT THE PAGE OFFERS, not the constant. Field keys
     * exist only in the list the page assembled, so a picker built from
     * TaskSort::KEYS would offer every board the same orders and none of its
     * own fields.
     */
    public function testTheUnusedListOffersThisBoardsOwnFields(): void
    {
        $allowed = TaskSort::withFields(TaskSort::OPTIONS, [12]);
        $unused = TaskSort::from('due', $allowed)->unused($allowed);

        $this->assertNotContains(TaskSort::DUE, $unused);
        $this->assertContains('field.12', $unused);
        $this->assertContains(TaskSort::CREATOR, $unused);
        // MANUAL is in OPTIONS and is not an order.
        $this->assertNotContains(TaskSort::MANUAL, $unused);
        // The space is not on a board's list at all.
        $this->assertNotContains(TaskSort::SPACE, $unused);
        $this->assertContains(TaskSort::SPACE, TaskSort::from('', TaskSort::MINE_OPTIONS)->unused(TaskSort::MINE_OPTIONS));
    }

    /**
     * ⚠️ NEWEST FIRST IS `asc` ON ALL THREE STAMPS, the same inversion priority
     * carries. "Recently changed" is what a modification order is FOR, and an
     * order whose natural direction is the useless one is one everybody has to
     * reverse before reading.
     */
    public function testTheThreeTimestampsRunNewestFirst(): void
    {
        $old = $this->task(['id' => 1, 'position' => 0]);
        $old->created_at = '2026-01-01 09:00:00';
        $new = $this->task(['id' => 2, 'position' => 1]);
        $new->created_at = '2026-08-01 09:00:00';

        $this->assertSame([2, 1], $this->ids(TaskSort::from('created')->sort(collect([$old, $new]))));
        $this->assertSame([1, 2], $this->ids(TaskSort::from('created:desc')->sort(collect([$old, $new]))));
    }

    /**
     * ⚠️ UNFINISHED IS NOT "FINISHED A VERY LONG TIME AGO". `completed_at` is
     * null on everything still open, and reversing the order asks a different
     * question about the DATES — it does not make "not done" into the oldest
     * one.
     */
    public function testUnfinishedWorkSortsLastInBothDirections(): void
    {
        $done = $this->task(['id' => 1, 'position' => 0]);
        $done->completed_at = '2026-08-01 09:00:00';
        $open = $this->task(['id' => 2, 'position' => 1]);
        $open->completed_at = null;

        $this->assertSame([1, 2], $this->ids(TaskSort::from('completed')->sort(collect([$open, $done]))));
        $this->assertSame([1, 2], $this->ids(TaskSort::from('completed:desc')->sort(collect([$open, $done]))));
    }

    /**
     * ⚠️ A TASK CARRIES SEVERAL LABELS AND AN ORDER NEEDS ONE ANSWER. It is the
     * alphabetically first — and unlabelled goes last both ways, like every
     * other "no answer" in this class.
     */
    /**
     * ⚠️ THE CHIPS ARE SORTED BEFORE THE FIRST IS TAKEN, which is what makes
     * this deterministic. A task's labels come back in whatever order the join
     * produced, so "the first chip" would order a board by row order — the same
     * two cards swapping places between loads, with nothing on the page saying
     * why. {@see TaskSort::labelKey()} sorts and takes `[0]`.
     *
     * ⚠️ THE EXPECTATIONS WERE THE OTHER WAY ROUND AND HAD BEEN RED FOR A LONG
     * TIME. They wanted the first chip AS LISTED — `Zebra` for a task labelled
     * Zebra and Marketing — while labelKey(), its docblock and this test's own
     * NAME all said alphabetically first. Three against two, and the two were
     * the arrays and a pair of variables called $late and $early that had been
     * named under the losing reading. Corrected rather than the code, because
     * row order is not an ordering anybody chose.
     *
     * So: `marketing` is what a Zebra+Marketing task sorts under, and it comes
     * before `user`.
     *
     * ⚠️ AND THE UNLABELLED ROW IS LAST BOTH WAYS. Reversing asks about the
     * CHIPS, not about having one — {@see TaskSort::compareLabel()} answers the
     * null pair before it ever reaches the direction.
     */
    public function testALabelOrderTakesTheAlphabeticallyFirstChip(): void
    {
        $early = $this->labelled(1, 0, ['Zebra', 'Marketing']);
        $late = $this->labelled(2, 1, ['User']);
        $none = $this->labelled(3, 2, []);

        $rows = collect([$none, $early, $late]);

        // ⚠️ `Marketing` LEADS `User`, AND THAT IS THE TEST'S OWN NAME. The row
        // carrying `Zebra, Marketing` sorts by the alphabetically first of its
        // chips — see TaskSort, which lowercases the names, sorts them and
        // takes `[0]` — so it is `marketing` that this row is compared by, not
        // the chip that happens to be listed first. The expectation had the two
        // rows the other way round, which is what the row's FIRST-LISTED chip
        // would have given.
        $this->assertSame([1, 2, 3], $this->ids(TaskSort::from('label')->sort($rows)));
        // Reversed asks about the CHIPS, not about having one — and an unlabelled
        // row still goes last either way.
        $this->assertSame([2, 1, 3], $this->ids(TaskSort::from('label:desc')->sort($rows)));
    }

    /**
     * ⚠️ THE TYPE DECIDES, and getting it wrong is invisible until somebody has
     * ten of something: every answer is TEXT in the database, so a number field
     * compared as a string puts "10" before "9".
     */
    public function testANumberFieldSortsNumericallyAndTextAlphabetically(): void
    {
        $nine = $this->task(['id' => 1, 'position' => 0]);
        $ten = $this->task(['id' => 2, 'position' => 1]);
        $blank = $this->task(['id' => 3, 'position' => 2]);

        $rows = collect([$ten, $nine, $blank]);
        $values = [1 => [7 => '9'], 2 => [7 => '10']];

        $numeric = TaskSort::from('field.7', TaskSort::withFields(TaskSort::OPTIONS, [7]));

        $this->assertSame(
            [1, 2, 3],
            $this->ids($numeric->sort($rows, $values, [7 => 'number']))
        );
        // The same two answers as text: "10" leads, because "1" precedes "9".
        $this->assertSame(
            [2, 1, 3],
            $this->ids($numeric->sort($rows, $values, [7 => 'text']))
        );
        // ⚠️ AND NO ANSWER IS LAST BOTH WAYS, not first when reversed.
        $this->assertSame(
            [2, 1, 3],
            $this->ids(TaskSort::from('field.7:desc', TaskSort::withFields(TaskSort::OPTIONS, [7]))
                ->sort($rows, $values, [7 => 'number']))
        );
    }

    /**
     * ⚠️ AN EMPTY STRING IS NOT AN ANSWER. Clearing a field leaves the row
     * behind with '' in it, and a board sorted by that field must put those
     * with the unanswered rather than at the top of the alphabet.
     */
    public function testAClearedFieldSortsWithTheUnanswered(): void
    {
        $answered = $this->task(['id' => 1, 'position' => 1]);
        $cleared = $this->task(['id' => 2, 'position' => 0]);

        $sorted = TaskSort::from('field.7', TaskSort::withFields(TaskSort::OPTIONS, [7]))
            ->sort(collect([$cleared, $answered]), [1 => [7 => 'Blocked'], 2 => [7 => '  ']], [7 => 'select']);

        $this->assertSame([1, 2], $this->ids($sorted));
    }

    /**
     * A page that never passes the answers gets no field order rather than a
     * wrong one — the rows fall through to the tie-break.
     */
    public function testAFieldOrderWithNoAnswersLeavesTheArrangedOrder(): void
    {
        $first = $this->task(['id' => 1, 'position' => 0]);
        $second = $this->task(['id' => 2, 'position' => 1]);

        $sorted = TaskSort::from('field.7', TaskSort::withFields(TaskSort::OPTIONS, [7]))
            ->sort(collect([$second, $first]));

        $this->assertSame([1, 2], $this->ids($sorted));
    }

    /**
     * ⚠️ THREE PARTIALS ASK WHAT A FIELD ORDER IS CALLED and one of them
     * forgot, printing the literal "app.sort_field.2" above the table —
     * a missing translation key comes back as the key.
     */
    public function testAFieldOrderIsNamedByTheTeamsOwnWord(): void
    {
        $stage = new stdClass();
        $stage->id = 2;
        $stage->name = 'Stage';

        $this->assertSame(['field.2' => 'Stage'], TaskSort::fieldNames([$stage]));
        $this->assertSame([], TaskSort::fieldNames([]));
    }

    /**
     * A task-shaped object carrying labels.
     *
     * @param int $id
     * @param int $position
     * @param array<int, string> $labels
     * @return stdClass
     */
    private function labelled(int $id, int $position, array $labels): stdClass
    {
        $task = $this->task(['id' => $id, 'position' => $position]);
        $task->labels = array_map(static function (string $name): stdClass {
            $label = new stdClass();
            $label->name = $name;

            return $label;
        }, $labels);

        return $task;
    }

    /**
     * ⚠️ A ROW STATES ONLY WHAT ITS PAGE CAN ORDER BY, and the reason is a
     * query rather than a byte count. A space board is one space, so SPACE is
     * not in its OPTIONS — but facts() read `$task->space` for it anyway, and
     * on a board whose query had not eager-loaded the relation that was one
     * `select * from task_spaces` PER ROW, to render ten copies of the board's
     * own name for an order the picker there does not offer. Measured before
     * this argument existed: ten tasks, ten queries; after: none.
     */
    public function testAPageStatesOnlyTheFactsItCanOrderBy(): void
    {
        $task = $this->task(['id' => 1]);

        $board = TaskSort::facts($task, [], TaskSort::OPTIONS);
        $mine = TaskSort::facts($task, [], TaskSort::MINE_OPTIONS);

        $this->assertArrayNotHasKey('space-name', $board);
        $this->assertArrayHasKey('space-name', $mine);

        // Everything both pages DO offer is stated by both.
        foreach (['creator', 'label-key', 'created', 'modified', 'completed'] as $fact) {
            $this->assertArrayHasKey($fact, $board, $fact);
            $this->assertArrayHasKey($fact, $mine, $fact);
        }

        // No opinion states everything, which is what a caller with none gets.
        $this->assertArrayHasKey('space-name', TaskSort::facts($task));
    }

    /**
     * ⚠️ THE RELATION IS NOT TOUCHED FOR A FACT THE PAGE CANNOT ASK FOR. This
     * is the whole point of the gate: reading it is what costs the query, so a
     * gate that read first and discarded after would have saved nothing.
     */
    public function testAFactThePageDoesNotOfferIsNeverRead(): void
    {
        $reads = 0;
        $task = $this->task(['id' => 1]);
        $task->space = new class ($reads) {
            public function __construct(private int &$reads)
            {
            }

            public function __get(string $name): string
            {
                $this->reads++;

                return 'Operations';
            }
        };

        TaskSort::facts($task, [], TaskSort::OPTIONS);
        $this->assertSame(0, $reads);

        TaskSort::facts($task, [], TaskSort::MINE_OPTIONS);
        $this->assertSame(1, $reads);
    }

    /**
     * ⚠️ AND THE ANSWERS ARE ONLY READ WHERE A FIELD ORDER EXISTS. A board that
     * defines no fields — or a page that offers no field orders — carries no
     * `data-fields` at all rather than two bytes of nothing on every row.
     */
    public function testTheFieldAnswersAreStatedOnlyWhereAFieldOrderIsOffered(): void
    {
        $task = $this->task(['id' => 4]);
        $values = [4 => [7 => 'Blocked']];

        $withField = TaskSort::facts($task, $values, TaskSort::withFields(TaskSort::OPTIONS, [7]));
        $without = TaskSort::facts($task, $values, TaskSort::OPTIONS);

        $this->assertSame('{"7":"Blocked"}', $withField['fields']);
        $this->assertSame('', $without['fields']);
    }

    /**
     * ⚠️ TWO ATTRIBUTES ARE NOT SPELLED LIKE THEIR KEY, and resort.js states
     * the same two. A disagreement is a fact the browser silently cannot read,
     * so both sides assert the spelling rather than only the behaviour.
     */
    // ------------------------------------------------------------ by its name

    /**
     * ⚠️ THE ONE ORDER WITH NO "NO ANSWER" BUCKET, and the reason every other
     * order in here has one: `title` is required on write and NOT NULL on the
     * column, so nothing can go last. Every other key had to be taught that
     * undated work is not far away.
     */
    public function testTitleRunsAToZ(): void
    {
        $tasks = new Collection([
            $this->task(['id' => 1, 'position' => 0, 'title' => 'Chase the venue']),
            $this->task(['id' => 2, 'position' => 1, 'title' => 'Await the auditor']),
            $this->task(['id' => 3, 'position' => 2, 'title' => 'Book the hall']),
        ]);

        $this->assertSame([2, 3, 1], $this->ids(TaskSort::from('title')->sort($tasks)));
        $this->assertSame([1, 3, 2], $this->ids(TaskSort::from('title:desc')->sort($tasks)));
    }

    /**
     * ⚠️ CASE-FOLDED, because nobody reading an alphabetical list thinks
     * "Zebra" comes before "apple" — which is exactly what a raw strcmp does,
     * every capital letter sorting before every lowercase one.
     */
    public function testTitleIgnoresCaseAndLeadingSpace(): void
    {
        $tasks = new Collection([
            $this->task(['id' => 1, 'position' => 0, 'title' => 'Zebra crossing']),
            $this->task(['id' => 2, 'position' => 1, 'title' => 'apple order']),
            // ⚠️ AND TRIMMED. A title pasted with a leading space would
            // otherwise sort before every letter — a row nobody can find, for a
            // reason nobody can see.
            $this->task(['id' => 3, 'position' => 2, 'title' => '  banana crate']),
        ]);

        $this->assertSame([2, 3, 1], $this->ids(TaskSort::from('title')->sort($tasks)));
    }

    /**
     * The tie-break is the same one every other order falls back to, and it
     * matters here because two tasks really can share a name.
     */
    public function testTwoTasksWithTheSameNameFallBackToPosition(): void
    {
        $tasks = new Collection([
            $this->task(['id' => 9, 'position' => 5, 'title' => 'Follow up']),
            $this->task(['id' => 4, 'position' => 1, 'title' => 'Follow up']),
        ]);

        $this->assertSame([4, 9], $this->ids(TaskSort::from('title')->sort($tasks)));
    }

    /**
     * ⚠️ THE FACT THE BROWSER RE-SORTS ON IS THE KEY, NOT THE TITLE. A row
     * stamped with the name as typed would file "Zebra" before "apple" the
     * moment somebody renamed it, and only for that one row — the worst shape
     * this bug can take. list-inline.js folds it the same way.
     */
    public function testTheStatedTitleFactIsTheFoldedKey(): void
    {
        $stated = TaskSort::facts($this->task(['id' => 1, 'title' => '  Zebra Crossing ']));

        $this->assertSame('zebra crossing', $stated['title-key']);
    }

    public function testTheHeadingSaysAscendingBecauseAToZReallyIsAscending(): void
    {
        // ⚠️ THE ONE KEY WHERE THE OBVIOUS WORD IS THE RIGHT ONE — which is why
        // ARIA_SORT is stated per key rather than derived from this one.
        $this->assertSame('ascending', TaskSort::ariaFor(TaskSort::TITLE, TaskSort::ASC));
        $this->assertSame('descending', TaskSort::ariaFor(TaskSort::TITLE, TaskSort::DESC));
        $this->assertSame('descending', TaskSort::ariaFor(TaskSort::PRIORITY, TaskSort::ASC));
    }

    public function testTheNameColumnIsOfferedEverywhereARowHasAName(): void
    {
        $this->assertContains(TaskSort::TITLE, TaskSort::OPTIONS);
        $this->assertContains(TaskSort::TITLE, TaskSort::KEYS);
        $this->assertContains(TaskSort::TITLE, TaskSort::MINE_OPTIONS);
        // ⚠️ AND NOT ON OVERVIEW, which takes one order and offers two: it
        // lists rows from three modules to answer "what is on my plate", and
        // alphabetical is not a question anybody asks of that.
        $this->assertNotContains(TaskSort::TITLE, TaskSort::OVERVIEW_OPTIONS);
    }

    public function testTheThreeRenamedAttributesAreStatedOnce(): void
    {
        $this->assertSame('label-key', TaskSort::ATTRIBUTE[TaskSort::LABEL]);
        $this->assertSame('space-name', TaskSort::ATTRIBUTE[TaskSort::SPACE]);
        // ⚠️ The third of them, and the same hazard: the list's name cell
        // carries `data-task-title` beside an <input> with a `title=`, so a
        // bare `data-title` would be a third spelling of one word inside one
        // cell. resort.js's ORDERS map states the same rename.
        $this->assertSame('title-key', TaskSort::ATTRIBUTE[TaskSort::TITLE]);
        // ⚠️ AND EVERYTHING ELSE facts() STATES IS ITS OWN KEY. Not every key
        // in KEYS is in here: the deadline, the priority and the assignee were
        // on the row before any of this and are still written by the partials
        // themselves, so facts() states only the seven that were missing.
        $stated = TaskSort::facts($this->task(['id' => 1]));

        foreach ([TaskSort::CREATOR, TaskSort::CREATED, TaskSort::MODIFIED, TaskSort::COMPLETED] as $key) {
            $this->assertArrayHasKey($key, $stated, $key);
            $this->assertArrayNotHasKey($key, TaskSort::ATTRIBUTE, $key);
        }
    }
}
