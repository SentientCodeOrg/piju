<?php

namespace Tests\Unit\Tasks;

use App\Models\FieldDefinition;
use App\Services\DueBucket;
use App\Services\TaskGrouping;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\TestCase;
use stdClass;

/**
 * What the list's headings are.
 *
 * ⚠️ EVERY GROUPING HERE HAS A "NO ANSWER" CASE, and it is the one a naive
 * implementation gets wrong in the same way every time: PHP sorts null before
 * every string, so undated work, unlabelled work and work nobody raised would
 * each LEAD the page rather than closing it. All four go last, and the tests
 * below pin all four separately because each is written by a different method.
 *
 * ⚠️ AND THE DATE BOUNDARIES, which are an off-by-one apiece. "Today" is not
 * "overdue", "yesterday" comes out of the seven rather than sitting on top of
 * them, and a stamp from clock skew a minute in the future is today rather than
 * "Older" — which is exactly what a reader would report as the list being
 * broken.
 *
 * ⚠️ NO CONTAINER. TaskGrouping reads properties and returns translation KEYS
 * rather than translated strings, which is what makes this a plain TestCase —
 * and what this file pins.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/TaskGroupingTest.php
 */
final class TaskGroupingTest extends TestCase
{
    /**
     * A task-shaped plain object. No Eloquent: this class reads properties and
     * nothing else, and this helper is what pins that.
     *
     * @param array<string, mixed> $attributes
     * @return stdClass
     */
    private function task(array $attributes = []): stdClass
    {
        $task = new stdClass();
        $task->id = $attributes['id'] ?? 0;
        $task->due_date = $attributes['due_date'] ?? null;
        $task->created_at = $attributes['created_at'] ?? null;
        $task->updated_at = $attributes['updated_at'] ?? null;
        $task->completed_at = $attributes['completed_at'] ?? null;
        $task->priority = $attributes['priority'] ?? null;
        $task->assignee = null;
        $task->creator = null;
        $task->space = null;
        $task->labels = [];

        // array_key_exists rather than !empty: '' is a person whose full name
        // was never filled in, which is precisely one of the cases below.
        foreach (['assignee', 'creator'] as $relation) {
            if (!array_key_exists($relation, $attributes) || $attributes[$relation] === null) {
                continue;
            }

            $person = new stdClass();
            $person->full_name = $attributes[$relation];
            $person->username = $attributes['username'] ?? '';
            $task->{$relation} = $person;
        }

        if (array_key_exists('space', $attributes) && $attributes['space'] !== null) {
            $space = new stdClass();
            $space->name = $attributes['space'];
            $task->space = $space;
        }

        foreach ($attributes['labels'] ?? [] as $name) {
            $label = new stdClass();
            $label->name = $name;
            $task->labels[] = $label;
        }

        return $task;
    }

    /**
     * The bucket keys a grouping produced, in the order it produced them.
     *
     * @param array<int, array<string, mixed>> $groups
     * @return array<int, string>
     */
    private function keys(array $groups): array
    {
        return array_map(static fn (array $group): string => (string) $group['key'], $groups);
    }

    /**
     * The day `group()` now requires everywhere it is called below and does
     * not itself need — most of these cases group by something other than a
     * date, and the value only has to be SOME valid day.
     */
    private function today(): Carbon
    {
        return Carbon::parse('2026-08-22');
    }

    // ------------------------------------------------------------- reading

    public function testAnAbsentParameterIsTheBoardsOwnSections(): void
    {
        $this->assertTrue(TaskGrouping::from(null)->isSection());
        $this->assertSame(TaskGrouping::SECTION, TaskGrouping::from(null)->key);
    }

    /**
     * ⚠️ A stale bookmark must land on the sections, never on an empty page —
     * the same rule SpaceFilters and TaskSort follow.
     */
    public function testJunkIsTheSectionsRatherThanAnError(): void
    {
        foreach (['nonsense', '', '0', 'field.', 'field.0', 'field.abc'] as $raw) {
            $this->assertTrue(TaskGrouping::from($raw)->isSection(), $raw);
        }

        // ⚠️ `?group[]=due` is not this product's shape: the picker is built
        // from links and nothing legitimate sends an array.
        $this->assertTrue(TaskGrouping::from(['due'])->isSection());
    }

    public function testAGroupingThisPageDoesNotOfferIsTheSections(): void
    {
        // "By board" is offered where the page spans boards and nowhere else.
        $this->assertTrue(TaskGrouping::from('space', TaskGrouping::OPTIONS)->isSection());
        $this->assertSame(
            TaskGrouping::SPACE,
            TaskGrouping::from('space', TaskGrouping::MINE_OPTIONS)->key
        );
    }

    /**
     * ⚠️ Field ids are global and fields belong to one board, so the page's own
     * list is the only thing that can say whether `field.12` means anything.
     */
    public function testAFieldIsOnlyAGroupingOnABoardThatDefinesIt(): void
    {
        $allowed = TaskGrouping::withFields(TaskGrouping::OPTIONS, [12]);

        $this->assertSame('field.12', TaskGrouping::from('field.12', $allowed)->key);
        $this->assertTrue(TaskGrouping::from('field.13', $allowed)->isSection());
        $this->assertTrue(TaskGrouping::from('field.12', TaskGrouping::OPTIONS)->isSection());
    }

    public function testTheSectionsCarryNoParameter(): void
    {
        $this->assertSame('', TaskGrouping::from('section')->toParam());
        $this->assertSame([], TaskGrouping::from('section')->queryExtra());
        $this->assertSame('due', TaskGrouping::from('due')->toParam());
        $this->assertSame(['group' => 'due'], TaskGrouping::from('due')->queryExtra());
    }

    public function testTheSectionsAnswerWithNoBucketsAtAll(): void
    {
        // The caller draws its own, from `task_sections` and in their own
        // order, empties included — a shape built here would be the same list
        // twice.
        $this->assertSame([], TaskGrouping::from(null)->group([$this->task()], $this->today()));
    }

    // ---------------------------------------------------------- deadlines

    public function testDeadlinesBucketLateFirstAndUndatedLast(): void
    {
        $today = Carbon::parse('2026-08-22');

        $groups = TaskGrouping::from('due')->group([
            $this->task(['id' => 1]),
            $this->task(['id' => 2, 'due_date' => '2026-09-30']),
            $this->task(['id' => 3, 'due_date' => '2026-08-22']),
            $this->task(['id' => 4, 'due_date' => '2026-08-01']),
            $this->task(['id' => 5, 'due_date' => '2026-08-25']),
        ], $today);

        $this->assertSame([
            DueBucket::OVERDUE,
            DueBucket::TODAY,
            DueBucket::SOON,
            DueBucket::LATER,
            DueBucket::UNDATED,
        ], $this->keys($groups));

        // Named by KEY, not by a translated string: no container here.
        $this->assertSame('app.window_overdue', $groups[0]['nameKey']);
        $this->assertNull($groups[0]['name']);
    }

    public function testAnEmptyDeadlineBucketIsNotDrawn(): void
    {
        $groups = TaskGrouping::from('due')->group(
            [$this->task(['id' => 1, 'due_date' => '2026-08-22'])],
            Carbon::parse('2026-08-22')
        );

        $this->assertSame([DueBucket::TODAY], $this->keys($groups));
    }

    // ------------------------------------------------------------- stamps

    /**
     * ⚠️ TODAY AND YESTERDAY COME OUT OF THE SEVEN. "Last 7 days" is the rest
     * of the week once those two have headings of their own, which is how every
     * inbox anybody comes here from reads.
     */
    public function testStampsBucketNewestFirstWithTodayAndYesterdayOfTheirOwn(): void
    {
        $today = Carbon::parse('2026-08-22 09:00:00');

        $groups = TaskGrouping::from('created')->group([
            $this->task(['id' => 1, 'created_at' => '2026-05-01 10:00:00']),
            $this->task(['id' => 2, 'created_at' => '2026-08-22 08:00:00']),
            $this->task(['id' => 3, 'created_at' => '2026-08-19 08:00:00']),
            $this->task(['id' => 4, 'created_at' => '2026-08-21 23:59:00']),
            $this->task(['id' => 5, 'created_at' => '2026-08-05 08:00:00']),
        ], $today);

        $this->assertSame([
            TaskGrouping::TODAY,
            TaskGrouping::YESTERDAY,
            TaskGrouping::WEEK,
            TaskGrouping::MONTH,
            TaskGrouping::OLDER,
        ], $this->keys($groups));
    }

    /**
     * ⚠️ THE BOUNDARY DAYS, pinned one at a time. Six days back is still the
     * week and seven is the month; twenty-nine is still the month and thirty is
     * older.
     */
    public function testTheStampBoundariesAreWhereTheyClaimToBe(): void
    {
        $today = Carbon::parse('2026-08-22');

        $at = fn (string $day): array => $this->keys(
            TaskGrouping::from('modified')->group(
                [$this->task(['id' => 1, 'updated_at' => $day])],
                $today
            )
        );

        $this->assertSame([TaskGrouping::WEEK], $at('2026-08-16'));
        $this->assertSame([TaskGrouping::MONTH], $at('2026-08-15'));
        $this->assertSame([TaskGrouping::MONTH], $at('2026-07-24'));
        $this->assertSame([TaskGrouping::OLDER], $at('2026-07-23'));
    }

    /**
     * ⚠️ Clock skew writes a stamp a minute ahead now and then, and "Older"
     * over a row saved a moment ago reads as the list being broken.
     */
    public function testAStampInTheFutureIsToday(): void
    {
        $groups = TaskGrouping::from('modified')->group(
            [$this->task(['id' => 1, 'updated_at' => '2026-08-23 00:01:00'])],
            Carbon::parse('2026-08-22 23:59:00')
        );

        $this->assertSame([TaskGrouping::TODAY], $this->keys($groups));
    }

    /**
     * ⚠️ `completed_at` is the one stamp that is null, and unfinished work is
     * not "completed a very long time ago".
     */
    public function testUnfinishedWorkIsItsOwnBucketAndItIsLast(): void
    {
        $groups = TaskGrouping::from('completed')->group([
            $this->task(['id' => 1]),
            $this->task(['id' => 2, 'completed_at' => '2026-08-22 08:00:00']),
        ], Carbon::parse('2026-08-22'));

        $this->assertSame([TaskGrouping::TODAY, TaskGrouping::NONE], $this->keys($groups));
        $this->assertSame('app.window_unfinished', $groups[1]['nameKey']);
    }

    /**
     * ⚠️ Carbon ROLLS OVER rather than refusing: '2026-13-45' parses happily
     * into February 2027 and would be filed as though somebody meant it.
     */
    public function testADateNobodyCanReadIsNoDate(): void
    {
        $groups = TaskGrouping::from('created')->group(
            [$this->task(['id' => 1, 'created_at' => '2026-13-45 00:00:00'])],
            Carbon::parse('2026-08-22')
        );

        $this->assertSame([TaskGrouping::NONE], $this->keys($groups));
    }

    // -------------------------------------------------------------- people

    public function testCreatorsAreAlphabeticalAndNobodyIsLast(): void
    {
        $groups = TaskGrouping::from('creator')->group([
            $this->task(['id' => 1, 'creator' => 'Zoe']),
            $this->task(['id' => 2]),
            $this->task(['id' => 3, 'creator' => 'ada']),
            $this->task(['id' => 4, 'creator' => 'Zoe']),
        ], $this->today());

        // ⚠️ FOLDED FOR THE COMPARISON. A raw sort() files every capital before
        // every lower-case letter, which puts "Zoe" above "ada".
        $this->assertSame(['ada', 'zoe', TaskGrouping::NONE], $this->keys($groups));
        $this->assertSame('Zoe', $groups[1]['name']);
        $this->assertCount(2, $groups[1]['tasks']);
        $this->assertSame('app.creator_unknown', $groups[2]['nameKey']);
    }

    /**
     * ⚠️ THE SAME THREE SHAPES OVER A SECOND COLUMN, and one method answers
     * both — writing it twice is how a name comes to be folded on one of them
     * and not the other. The only difference is what the nameless bucket is
     * CALLED: "Unassigned" is not "Nobody".
     */
    public function testAssigneesAreAlphabeticalAndUnassignedIsLast(): void
    {
        $groups = TaskGrouping::from('assignee')->group([
            $this->task(['id' => 1, 'assignee' => 'Zoe']),
            $this->task(['id' => 2]),
            $this->task(['id' => 3, 'assignee' => 'ada']),
        ], $this->today());

        $this->assertSame(['ada', 'zoe', TaskGrouping::NONE], $this->keys($groups));
        $this->assertSame('app.unassigned', $groups[2]['nameKey']);
    }

    /**
     * ⚠️ TWO COLUMNS, NOT ONE. A task raised by one person and sitting with
     * another must land under a different heading in each grouping — which is
     * exactly what a copy-paste that read the wrong relation would get wrong,
     * silently and identically for every row.
     */
    public function testTheAssigneeAndTheCreatorAreDifferentQuestions(): void
    {
        $rows = [$this->task(['id' => 1, 'assignee' => 'Ada', 'creator' => 'Zoe'])];

        $this->assertSame(['ada'], $this->keys(TaskGrouping::from('assignee')->group($rows, $this->today())));
        $this->assertSame(['zoe'], $this->keys(TaskGrouping::from('creator')->group($rows, $this->today())));
    }

    /**
     * A row whose full name was never filled in still belongs to somebody —
     * the same rule TaskSort follows for the order.
     */
    public function testAPersonWithNoFullNameIsFiledUnderTheirHandle(): void
    {
        $groups = TaskGrouping::from('creator')->group([
            $this->task(['id' => 1, 'creator' => '', 'username' => 'mrossi']),
        ], $this->today());

        $this->assertSame(['mrossi'], $this->keys($groups));
        $this->assertSame('mrossi', $groups[0]['name']);
    }

    // ------------------------------------------------------------ priority

    public function testPriorityGroupsAreUrgentToLowAndNoPriorityIsLast(): void
    {
        $groups = TaskGrouping::from('priority')->group([
            $this->task(['id' => 1, 'priority' => 'low']),
            $this->task(['id' => 2, 'priority' => 'urgent']),
            $this->task(['id' => 3, 'priority' => null]),
            $this->task(['id' => 4, 'priority' => 'high']),
            $this->task(['id' => 5, 'priority' => 'medium']),
            $this->task(['id' => 6, 'priority' => 'unknown']),
        ], $this->today());

        $this->assertSame(['urgent', 'high', 'medium', 'low', TaskGrouping::NONE], $this->keys($groups));
        $this->assertSame('app.priority_urgent', $groups[0]['nameKey']);
        $this->assertSame('app.priority_high', $groups[1]['nameKey']);
        $this->assertSame('app.priority_medium', $groups[2]['nameKey']);
        $this->assertSame('app.priority_low', $groups[3]['nameKey']);
        $this->assertSame('app.priority_none', $groups[4]['nameKey']);
        $this->assertCount(2, $groups[4]['tasks']); // id 3 (null) and id 6 (unknown)
    }

    public function testPriorityOmitsEmptyBuckets(): void
    {
        $groups = TaskGrouping::from('priority')->group([
            $this->task(['id' => 1, 'priority' => 'high']),
            $this->task(['id' => 2, 'priority' => 'low']),
        ], $this->today());

        $this->assertSame(['high', 'low'], $this->keys($groups));
    }

    // -------------------------------------------------------------- labels

    /**
     * ⚠️ A TASK CAN CARRY SEVERAL AND A HEADING IS ONE PLACE. It is filed under
     * the alphabetically first, which is the same rule TaskSort::LABEL follows
     * and the same chip the reader sees leftmost on the card.
     */
    public function testATaskWithSeveralLabelsIsFiledUnderTheFirstOne(): void
    {
        $groups = TaskGrouping::from('label')->group([
            $this->task(['id' => 1, 'labels' => ['Urgent', 'Billing']]),
            $this->task(['id' => 2, 'labels' => []]),
            $this->task(['id' => 3, 'labels' => ['Urgent']]),
        ], $this->today());

        $this->assertSame(['billing', 'urgent', TaskGrouping::NONE], $this->keys($groups));
        $this->assertSame('Billing', $groups[0]['name']);
        $this->assertSame('app.unlabelled', $groups[2]['nameKey']);
    }

    // -------------------------------------------------------------- boards

    public function testBoardsAreAlphabeticalAndAMissingRelationIsItsOwnBucket(): void
    {
        $groups = TaskGrouping::from('space', TaskGrouping::MINE_OPTIONS)->group([
            $this->task(['id' => 1, 'space' => 'Fundraising']),
            // A page that forgot to eager-load `space` draws one honest heading
            // rather than claiming every board is called "".
            $this->task(['id' => 2]),
            $this->task(['id' => 3, 'space' => 'Comms']),
        ], $this->today());

        $this->assertSame(['comms', 'fundraising', TaskGrouping::NONE], $this->keys($groups));
        $this->assertSame('app.group_no_space', $groups[2]['nameKey']);
    }

    // -------------------------------------------------------- custom fields

    /**
     * ⚠️ `task_field_values.value` is TEXT for every type, so a number field
     * grouped as a string files "10" before "9". Invisible until somebody has
     * ten of something.
     */
    public function testANumberFieldIsFiledNumerically(): void
    {
        $groups = TaskGrouping::from('field.7', TaskGrouping::withFields(TaskGrouping::OPTIONS, [7]))
            ->group(
                [
                    $this->task(['id' => 1]),
                    $this->task(['id' => 2]),
                    $this->task(['id' => 3]),
                ],
                $this->today(),
                [1 => [7 => '10'], 2 => [7 => '9'], 3 => [7 => '100']],
                [7 => FieldDefinition::TYPE_NUMBER]
            );

        $this->assertSame(['9', '10', '100'], $this->keys($groups));
    }

    /**
     * ⚠️ AN EMPTY STRING IS NOT AN ANSWER. TaskFieldService writes '' where a
     * reader clears a field rather than deleting the row, and every other
     * reader of that table treats it as absent.
     */
    public function testAClearedFieldIsNoAnswerAndGoesLast(): void
    {
        $groups = TaskGrouping::from('field.7', TaskGrouping::withFields(TaskGrouping::OPTIONS, [7]))
            ->group(
                [$this->task(['id' => 1]), $this->task(['id' => 2]), $this->task(['id' => 3])],
                $this->today(),
                [1 => [7 => ''], 2 => [7 => 'Blocked']],
                [7 => FieldDefinition::TYPE_TEXT]
            );

        $this->assertSame(['Blocked', TaskGrouping::NONE], $this->keys($groups));
        $this->assertSame('app.field_no_answer', $groups[1]['nameKey']);
        // Both the cleared one and the one with no row at all.
        $this->assertCount(2, $groups[1]['tasks']);
    }

    /**
     * ⚠️ A CHECKBOX IS NAMED, NOT PRINTED. Its stored form is '1' or '0', and
     * two headings called "1" and "0" say nothing to anybody.
     */
    public function testACheckboxFieldIsNamedAndChecksComeFirst(): void
    {
        $groups = TaskGrouping::from('field.7', TaskGrouping::withFields(TaskGrouping::OPTIONS, [7]))
            ->group(
                [$this->task(['id' => 1]), $this->task(['id' => 2])],
                $this->today(),
                [1 => [7 => '0'], 2 => [7 => '1']],
                [7 => FieldDefinition::TYPE_CHECKBOX]
            );

        $this->assertSame(['1', '0'], $this->keys($groups));
        $this->assertSame('app.field_yes', $groups[0]['nameKey']);
        $this->assertSame('app.field_no', $groups[1]['nameKey']);
        $this->assertNull($groups[0]['name']);
    }

    // --------------------------------------------------------------- shape

    /**
     * ⚠️ EXACTLY ONE OF `name` AND `nameKey`, on every bucket of every
     * grouping. The view renders `$bucket['name'] ?? __($bucket['nameKey'])`,
     * so a bucket carrying neither prints the word "null" and one carrying both
     * silently ignores the translation.
     */
    public function testEveryBucketNamesItselfExactlyOnce(): void
    {
        $rows = [
            $this->task([
                'id' => 1,
                'assignee' => 'Ada',
                'creator' => 'Ada',
                'space' => 'Comms',
                'labels' => ['A'],
            ]),
            $this->task(['id' => 2]),
        ];

        foreach ([
            TaskGrouping::DUE,
            TaskGrouping::ASSIGNEE,
            TaskGrouping::CREATOR,
            TaskGrouping::CREATED,
            TaskGrouping::MODIFIED,
            TaskGrouping::COMPLETED,
            TaskGrouping::LABEL,
            TaskGrouping::SPACE,
        ] as $key) {
            $groups = TaskGrouping::from($key, TaskGrouping::MINE_OPTIONS)
                ->group($rows, Carbon::parse('2026-08-22'));

            $this->assertNotSame([], $groups, $key);

            foreach ($groups as $group) {
                $this->assertSame(
                    1,
                    (int) ($group['name'] !== null) + (int) ($group['nameKey'] !== null),
                    $key . ' / ' . $group['key']
                );
            }
        }
    }

    /**
     * ⚠️ NO ROW IS LOST AND NO ROW IS DRAWN TWICE. A grouping arranges the page;
     * one that dropped a bucket would hide work with no filter saying so.
     */
    public function testEveryRowLandsInExactlyOneBucket(): void
    {
        $rows = [];

        for ($id = 1; $id <= 9; $id++) {
            $rows[] = $this->task([
                'id' => $id,
                'due_date' => $id % 3 === 0 ? null : '2026-08-' . str_pad((string) (10 + $id), 2, '0', STR_PAD_LEFT),
            ]);
        }

        $groups = TaskGrouping::from('due')->group($rows, Carbon::parse('2026-08-15'));

        $seen = [];

        foreach ($groups as $group) {
            foreach ($group['tasks'] as $task) {
                $seen[] = $task->id;
            }
        }

        sort($seen);

        $this->assertSame(range(1, 9), $seen);
    }

    // ------------------------------------------------ the reserved word

    /**
     * ⚠️ THE SENTINEL IS NOT A KEY IN THE ANSWERS' KEYSPACE, and for a while it
     * was: a field answered with the literal word this class files the
     * UNANSWERED under landed in their bucket and was drawn as "No answer". The
     * same trap SpaceFilters documents escaping when it moved the two field
     * conditions out of `?fv=`.
     */
    public function testAFieldAnsweredWithTheSentinelIsItsOwnBucket(): void
    {
        $groups = TaskGrouping::from('field.7', TaskGrouping::withFields(TaskGrouping::OPTIONS, [7]))
            ->group(
                [$this->task(['id' => 1]), $this->task(['id' => 2]), $this->task(['id' => 3])],
                $this->today(),
                [1 => [7 => TaskGrouping::NONE], 2 => [7 => 'Briefing']],
                [7 => FieldDefinition::TYPE_TEXT]
            );

        // Three headings, not two: "Briefing", the answer that happens to be
        // the word "none", and the task nobody answered.
        $this->assertSame(['Briefing', TaskGrouping::NONE, TaskGrouping::NONE], $this->keys($groups));

        // The answered one keeps its own name and is NOT the nameless bucket.
        $this->assertSame(TaskGrouping::NONE, $groups[1]['name']);
        $this->assertNull($groups[1]['nameKey']);
        $this->assertSame([1], array_map(static fn ($t): int => $t->id, $groups[1]['tasks']));

        // The nameless one is last, named by key, and holds only task 3.
        $this->assertNull($groups[2]['name']);
        $this->assertSame('app.field_no_answer', $groups[2]['nameKey']);
        $this->assertSame([3], array_map(static fn ($t): int => $t->id, $groups[2]['tasks']));
    }

    /**
     * ⚠️ AND THE SAME OVER A NAME. A label called "None" — a common way to mark
     * "no owner needed" — folds to exactly the sentinel, and was merged into
     * the unlabelled heading with its own name never drawn at all.
     */
    public function testALabelNamedLikeTheSentinelIsItsOwnBucket(): void
    {
        $groups = TaskGrouping::from('label')->group([
            $this->task(['id' => 1, 'labels' => ['None']]),
            $this->task(['id' => 2, 'labels' => []]),
            $this->task(['id' => 3, 'labels' => ['Billing']]),
        ], $this->today());

        $this->assertSame(['billing', 'none', TaskGrouping::NONE], $this->keys($groups));

        // Named as the team typed it, and not the unlabelled heading.
        $this->assertSame('None', $groups[1]['name']);
        $this->assertNull($groups[1]['nameKey']);
        $this->assertSame([1], array_map(static fn ($t): int => $t->id, $groups[1]['tasks']));

        $this->assertSame('app.unlabelled', $groups[2]['nameKey']);
        $this->assertSame([2], array_map(static fn ($t): int => $t->id, $groups[2]['tasks']));
    }

    /**
     * ⚠️ array_keys() HANDS BACK INTEGERS for a numeric-string key, so a number
     * field's buckets reached comparators typed `string` and a return shape
     * that says string. Silent today only because this file is not under
     * strict_types; one `declare` away from a TypeError on every numeric
     * grouping.
     */
    public function testNumericBucketKeysComeBackAsStrings(): void
    {
        $byNumber = TaskGrouping::from('field.7', TaskGrouping::withFields(TaskGrouping::OPTIONS, [7]))
            ->group(
                [$this->task(['id' => 1]), $this->task(['id' => 2])],
                $this->today(),
                [1 => [7 => '10'], 2 => [7 => '9']],
                [7 => FieldDefinition::TYPE_NUMBER]
            );

        foreach ($byNumber as $group) {
            $this->assertIsString($group['key']);
        }

        $byLabel = TaskGrouping::from('label')->group([
            $this->task(['id' => 1, 'labels' => ['2026']]),
        ], $this->today());

        $this->assertIsString($byLabel[0]['key']);
        $this->assertSame('2026', $byLabel[0]['name']);
    }

    /**
     * ⚠️ ONE RULE FOR "WHICH SECTION", and it was written in three files. The
     * `?? 0` that files an unsectioned task under the bucket the board draws
     * first is the half that must not drift.
     */
    public function testTasksBucketBySectionWithNoSectionUnderZero(): void
    {
        // ⚠️ `link_section_id`, WHICH IS THE BOARD'S ANSWER. A task is filed
        // into a section ON A BOARD and has none of its own, so the rows a
        // board hands this carry the projection Task::inSpace() adds.
        $one = $this->task(['id' => 1]);
        $one->link_section_id = 4;
        $two = $this->task(['id' => 2]);
        $two->link_section_id = null;

        $this->assertSame(
            [4 => [$one], 0 => [$two]],
            TaskGrouping::bySection([$one, $two])
        );
    }

    /**
     * ⚠️ A ROW NOBODY SCOPED IS AN ERROR, NOT AN UNSECTIONED CARD. `null` is a
     * real answer — "on this board, in no section" — and stays bucket 0. A row
     * carrying no `link_section_id` AT ALL was never given a board, and
     * treating that as bucket 0 drew every card on the board under "No
     * section": no exception, no log line, and a green suite, because the
     * failure is a mis-render. That state was unreachable while this read a
     * column `tasks.*` always selected.
     */
    public function testARowFetchedWithoutABoardIsRefusedRatherThanFiledUnderNoSection(): void
    {
        $scoped = $this->task(['id' => 1]);
        $scoped->link_section_id = null;

        $unscoped = $this->task(['id' => 2]);

        $this->assertSame([0 => [$scoped]], TaskGrouping::bySection([$scoped]));

        $this->expectException(\LogicException::class);
        $this->expectExceptionMessage('without a space');

        TaskGrouping::bySection([$unscoped]);
    }
}
