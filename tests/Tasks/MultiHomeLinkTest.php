<?php

namespace SentientOS\Tests\Tasks;

use App\Services\Ordering\RankOrder;
use App\Models\User;
use App\Models\Task;
use App\Models\Activity;
use App\Services\AssigneeWouldLoseAccess;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskFieldService;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskService;
use App\Services\TaskSpaceLinkService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * One task, several boards.
 *
 * ⚠️ THE ACCESS CONSEQUENCE IS WHAT THIS FILE IS FOR. Linking a task to a board
 * GRANTS everyone who can see that board its description, its comments, its
 * attachments and its whole timeline — the exact inverse of the product's other
 * rule, that assignment does not grant access. So the gate is editor on BOTH
 * ends, and the tests below come at it from both: an actor who cannot edit the
 * target, and one who cannot edit the task's home.
 *
 * The rest is what a membership has to mean to be worth having:
 *
 *  - `is_listed` is NOT a permission. A sub-task kept off a board its parent
 *    joined is still READABLE through that board — it draws nowhere. The card
 *    above it counts the whole subtree, so the alternative is a card claiming
 *    five sub-tasks over a disclosure that opens on three;
 *  - a task is always on at least one board, and the home always has a
 *    successor named before it goes — `tasks.space_id` is NOT NULL and a task
 *    on no board is a row nothing can find;
 *  - taking a board away can strand the assignee, and that WARNS rather than
 *    refuses. Every person at risk is named, not the first one found;
 *  - a custom-field answer survives as long as any remaining board still draws
 *    a column for it.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/MultiHomeLinkTest.php
 */
final class MultiHomeLinkTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // Phase 3 stage 2 dual write: TaskSpaceService::createSection() and
        // reorderSections() now write a rank alongside every position — see
        // dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md.
        '2026_08_31_162249_add_rank_to_task_sections',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        // Phase 3 stage 2 dual write: TaskFieldService::create() and
        // reorder() now write a rank alongside every position — see
        // dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md.
        '2026_08_31_162252_add_rank_to_task_field_definitions',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_21_214440_add_client_token_to_tasks',
        '2026_08_22_180510_add_reminder_to_tasks',
        '2026_08_23_120000_create_task_space_links',
        // Phase 3: TaskSpaceLinkService::writeLink() writes a rank beside every
        // position, and the read orders by it. Without this the fixture has no
        // column, the guard skips the write, and the regression test below
        // would pass vacuously.
        '2026_08_31_162248_add_rank_to_task_space_links',
        // Where a card sits on a board is the membership's fact and no longer a
        // column on `tasks` — this drops the mirror, so a fixture without it
        // tests a schema that no instance has.
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskSpaceLinkService $links;

    private User $owner;
    private User $insider;
    private User $reader;

    private int $home = 0;
    private int $far = 0;
    private int $private = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = app(TaskService::class);
        $this->links = app(TaskSpaceLinkService::class);

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->insider = $this->admin('insider', ['module_tasks_view', 'module_tasks_edit']);
        $this->reader = $this->admin('reader', ['module_tasks_view']);
        $this->access->flush();

        $this->home = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->far = (int) $this->spaces->create(['name' => 'Comms'], (int) $this->owner->id)->id;
        $this->private = (int) $this->spaces->create(['name' => 'Board'], (int) $this->insider->id)->id;
        $this->access->flush();
    }

    // -------------------------------------------------------------- linking

    public function test_a_task_can_be_put_on_a_second_board(): void
    {
        $task = $this->task('Send the grant report');

        $this->links->link($task, $this->far, null, (int) $this->owner->id);

        $this->assertSame(
            [$this->home, $this->far],
            $this->links->linkedSpaceIds((int) $task->id)
        );
    }

    /**
     * ⚠️ HOME FIRST IS NOT COSMETIC. The first board is the one the activity
     * link is validated against and the one every one-line summary names, so an
     * order that moved when somebody added a board would move that meaning.
     */
    public function test_the_home_board_is_named_first_whatever_the_order_of_arrival(): void
    {
        $task = $this->task('Report');

        $this->links->link($task, $this->far, null, (int) $this->owner->id);
        $this->links->setHome($task, $this->far, (int) $this->owner->id);

        $this->assertSame(
            [$this->far, $this->home],
            $this->links->linkedSpaceIds((int) $task->id)
        );
    }

    /**
     * ⚠️ IDEMPOTENT. Two people pressing the same button, or one double-click,
     * both mean the same thing — and the answer is the membership, not an error.
     */
    public function test_linking_the_same_board_twice_is_not_an_error(): void
    {
        $task = $this->task('Report');

        $this->links->link($task, $this->far, null, (int) $this->owner->id);
        $this->links->link($task, $this->far, null, (int) $this->owner->id);

        $this->assertSame(1, DB::table('space_links')
            ->where('task_id', $task->id)->where('space_id', $this->far)->count());
    }

    public function test_a_section_of_another_board_is_dropped_rather_than_refused(): void
    {
        $task = $this->task('Report');
        $hereSection = (int) $this->spaces->createSection($this->spaceModel($this->home), 'Doing', (int) $this->owner->id)->id;

        $this->links->link($task, $this->far, $hereSection, (int) $this->owner->id);

        $this->assertNull($this->links->sectionFor((int) $task->id, $this->far));
    }

    public function test_a_new_membership_is_appended_to_the_end_of_the_board(): void
    {
        $first = $this->task('First');
        $second = $this->task('Second');

        $this->links->link($first, $this->far, null, (int) $this->owner->id);
        $this->links->link($second, $this->far, null, (int) $this->owner->id);

        $ranks = DB::table('space_links')
            ->where('space_id', $this->far)
            ->orderBy(RankOrder::COLUMN)
            ->pluck(RankOrder::COLUMN, 'task_id');

        // ⚠️ `RankOrder::compare()`, NOT `<`. A rank is a string, and PHP
        // compares two numeric strings NUMERICALLY while every database
        // compares them as text — the exact trap that class exists for.
        $this->assertLessThan(
            0,
            RankOrder::compare($ranks[(int) $first->id], $ranks[(int) $second->id]),
            'the second arrival must rank after the first'
        );
    }

    /**
     * ⚠️ THE REGRESSION THIS PINS WAS LIVE, and it is why a position alone is
     * not enough any more. writeLink() wrote a `position` and no `rank`; reads
     * order by `rank, position`, and a NULL rank sorts FIRST — so a task put on
     * a second board drew at the TOP of it however late its position said it
     * belonged. Appending it correctly by one column and wrongly by the other
     * is worse than either alone, because only the wrong one is read.
     */
    public function test_a_new_membership_is_appended_by_rank_as_well_as_by_position(): void
    {
        $first = $this->task('First');
        $second = $this->task('Second');

        $this->links->link($first, $this->far, null, (int) $this->owner->id);
        $this->links->link($second, $this->far, null, (int) $this->owner->id);

        $rows = DB::table('space_links')
            ->where('space_id', $this->far)
            ->pluck('rank', 'task_id');

        $firstRank = $rows[(int) $first->id] ?? null;
        $secondRank = $rows[(int) $second->id] ?? null;

        $this->assertNotNull($firstRank, 'A link with no rank sorts to the head of the board it joined.');
        $this->assertNotNull($secondRank, 'A link with no rank sorts to the head of the board it joined.');

        // ⚠️ strcmp, never <. PHP compares two numeric strings NUMERICALLY, so
        // '9' < '11' is true here and false in every collation the column can
        // carry — see App\Services\Ordering\Rank.
        $this->assertLessThan(
            0,
            strcmp((string) $firstRank, (string) $secondRank),
            'The second arrival must rank after the first, not merely position after it.'
        );
    }

    // ------------------------------------------------- the gate on both ends

    public function test_the_actor_must_be_able_to_edit_the_board_being_joined(): void
    {
        $task = $this->task('Report');

        $this->expectException(TaskAccessDenied::class);

        // The owner cannot see the insider's private board at all.
        $this->links->link($task, $this->private, null, (int) $this->owner->id);
    }

    /**
     * ⚠️ AND THE BOARD IT IS LEAVING FROM. Otherwise somebody who can edit the
     * TARGET could pull a task out of a board they cannot write on — which is
     * writing on it, from the far side.
     */
    public function test_the_actor_must_be_able_to_edit_the_board_it_already_lives_on(): void
    {
        $task = $this->task('Report');

        $this->expectException(TaskAccessDenied::class);

        // The insider owns `private` and can edit it, and cannot edit `home`.
        $this->links->link($task, $this->private, null, (int) $this->insider->id);
    }

    public function test_a_reader_who_may_not_edit_the_module_cannot_link_at_all(): void
    {
        $task = $this->task('Report');

        $this->expectException(TaskAccessDenied::class);

        $this->links->link($task, $this->far, null, (int) $this->reader->id);
    }

    // ------------------------------------------------------------ sub-tasks

    public function test_sub_tasks_come_along_by_default(): void
    {
        [$parent, $child] = $this->parentAndChild();

        $this->links->link($parent, $this->far, null, (int) $this->owner->id);

        $this->assertTrue($this->isListed((int) $child->id, $this->far));
    }

    /**
     * ⚠️ AND `is_listed = 0` IS NOT INVISIBILITY. The row is still there, so the
     * sub-task is still readable through that board — it simply draws nowhere.
     * A genuinely invisible sub-task would leave the parent's card claiming five
     * over a disclosure that opens on three.
     */
    public function test_sub_tasks_can_be_left_off_a_board_and_are_still_reachable_from_it(): void
    {
        [$parent, $child] = $this->parentAndChild();

        $this->links->link($parent, $this->far, null, (int) $this->owner->id, false);

        $this->assertFalse($this->isListed((int) $child->id, $this->far));
        $this->assertContains($this->far, $this->links->linkedSpaceIds((int) $child->id));
        $this->assertNotContains($this->far, $this->links->linkedSpaceIds((int) $child->id, true));
    }

    public function test_a_sub_task_left_off_a_board_can_be_put_on_it_by_itself(): void
    {
        [$parent, $child] = $this->parentAndChild();

        $this->links->link($parent, $this->far, null, (int) $this->owner->id, false);
        $this->links->link($child, $this->far, null, (int) $this->owner->id);

        $this->assertTrue($this->isListed((int) $child->id, $this->far));
        $this->assertSame(1, DB::table('space_links')
            ->where('task_id', $child->id)->where('space_id', $this->far)->count());
    }

    /**
     * ⚠️ LISTING ONLY EVER GOES UP. Re-adding the parent without its sub-tasks
     * must not quietly take a sub-task off a board somebody put it on.
     */
    public function test_re_linking_a_parent_never_unlists_a_sub_task(): void
    {
        [$parent, $child] = $this->parentAndChild();

        $this->links->link($parent, $this->far, null, (int) $this->owner->id, true);
        $this->links->link($parent, $this->far, null, (int) $this->owner->id, false);

        $this->assertTrue($this->isListed((int) $child->id, $this->far));
    }

    public function test_the_whole_subtree_travels_at_any_depth(): void
    {
        $parent = $this->task('Parent');
        $child = $this->tasks->create($this->home, ['title' => 'Child', 'parent_task_id' => $parent->id], (int) $this->owner->id);
        $grandchild = $this->tasks->create($this->home, ['title' => 'Grandchild', 'parent_task_id' => $child->id], (int) $this->owner->id);

        $this->links->link($parent, $this->far, null, (int) $this->owner->id);

        $this->assertTrue($this->isListed((int) $grandchild->id, $this->far));
    }

    // ------------------------------------------------------------ unlinking

    public function test_a_board_can_be_taken_away_again(): void
    {
        $task = $this->task('Report');

        $this->links->link($task, $this->far, null, (int) $this->owner->id);
        $this->links->unlink($task, $this->far, (int) $this->owner->id);

        $this->assertSame([$this->home], $this->links->linkedSpaceIds((int) $task->id));
    }

    public function test_unlinking_a_board_the_task_is_not_on_is_not_an_error(): void
    {
        $task = $this->task('Report');

        $this->links->unlink($task, $this->far, (int) $this->owner->id);

        $this->assertSame([$this->home], $this->links->linkedSpaceIds((int) $task->id));
    }

    /**
     * ⚠️ "DELETE IT INSTEAD" RATHER THAN "NAME ANOTHER HOME FIRST". The last
     * board is always the home, so both refusals apply — and the second is
     * useless counsel when there is no other board to name.
     */
    public function test_the_last_board_cannot_be_taken_away(): void
    {
        $task = $this->task('Report');

        $this->expectExceptionMessage(__('app.task_needs_a_space'));

        $this->links->unlink($task, $this->home, (int) $this->owner->id);
    }

    public function test_the_home_board_needs_a_successor_before_it_goes(): void
    {
        $task = $this->task('Report');
        $this->links->link($task, $this->far, null, (int) $this->owner->id);

        try {
            $this->links->unlink($task, $this->home, (int) $this->owner->id);
            $this->fail('The home board was removed with no successor named.');
        } catch (TaskRuleViolation $violation) {
            $this->assertStringContainsString('Make another space the home first', $violation->getMessage());
        }

        $this->links->setHome($task, $this->far, (int) $this->owner->id);
        $this->links->unlink($task, $this->home, (int) $this->owner->id);

        $this->assertSame([$this->far], $this->links->linkedSpaceIds((int) $task->id));
    }

    public function test_the_subtree_leaves_with_its_parent(): void
    {
        [$parent, $child] = $this->parentAndChild();

        $this->links->link($parent, $this->far, null, (int) $this->owner->id);
        $this->links->unlink($parent, $this->far, (int) $this->owner->id);

        $this->assertSame([$this->home], $this->links->linkedSpaceIds((int) $child->id));
    }

    // ------------------------------------------------------- reading a board

    /**
     * ⚠️ THE SAME TASK, TWO BOARDS, TWO SECTIONS, TWO PLACES IN THE COLUMN.
     * That is the whole point of the pivot carrying `section_id` and `position`
     * rather than the task: where a piece of work sits is a fact about the
     * board looking at it.
     */
    public function test_one_task_draws_on_both_boards_in_each_boards_own_section(): void
    {
        $task = $this->task('Report');
        $here = (int) $this->spaces->createSection($this->spaceModel($this->home), 'Doing', (int) $this->owner->id)->id;
        $there = (int) $this->spaces->createSection($this->spaceModel($this->far), 'Planned', (int) $this->owner->id)->id;

        DB::table('space_links')
            ->where('task_id', $task->id)->where('space_id', $this->home)
            ->update(['section_id' => $here]);
        $this->links->link($task, $this->far, $there, (int) $this->owner->id);

        $onHome = Task::visibleTo((int) $this->owner->id)->inSpace($this->home)->firstOrFail();
        $onFar = Task::visibleTo((int) $this->owner->id)->inSpace($this->far)->firstOrFail();

        $this->assertSame((int) $task->id, (int) $onHome->id, 'The join must not overwrite the task id.');
        $this->assertSame((int) $task->id, (int) $onFar->id);
        $this->assertSame($here, (int) $onHome->link_section_id);
        $this->assertSame($there, (int) $onFar->link_section_id);
    }

    /**
     * ⚠️ AND `inSpace()` REQUIRES `is_listed`, WHERE `visibleTo()` IGNORES IT.
     * The two scopes answer different questions and this is the case that tells
     * them apart.
     */
    public function test_a_sub_task_left_off_a_board_draws_nowhere_on_it_but_is_still_readable(): void
    {
        [$parent, $child] = $this->parentAndChild();

        $this->links->link($parent, $this->far, null, (int) $this->owner->id, false);

        $drawn = Task::visibleTo((int) $this->owner->id)->inSpace($this->far)->pluck('tasks.id')->map('intval')->all();
        $readable = Task::visibleTo((int) $this->owner->id)->pluck('id')->map('intval')->all();

        $this->assertSame([(int) $parent->id], $drawn);
        $this->assertContains((int) $child->id, $readable);
    }

    // ----------------------------------------------- rearranging one board

    /**
     * ⚠️ THE WHOLE POINT OF THE POSITION LIVING ON THE MEMBERSHIP. Two people
     * arranging two boards must not arrange each other's — the same task is
     * third here and eleventh there, and a drag on one is not news to the other.
     */
    public function test_moving_a_card_on_one_board_leaves_the_other_board_alone(): void
    {
        $first = $this->task('First');
        $second = $this->task('Second');

        foreach ([$first, $second] as $task) {
            $this->links->link($task, $this->far, null, (int) $this->owner->id);
        }

        // On `far`, put the second card at the top.
        $this->tasks->move($second, null, (int) $this->owner->id, $this->far, anchor: TaskService::AT_START);

        $this->assertSame(
            [(int) $second->id, (int) $first->id],
            $this->orderOn($this->far)
        );
        $this->assertSame(
            [(int) $first->id, (int) $second->id],
            $this->orderOn($this->home)
        );
    }

    public function test_a_section_is_set_on_the_board_the_move_happened_on(): void
    {
        $task = $this->task('Report');
        $there = (int) $this->spaces->createSection($this->spaceModel($this->far), 'Planned', (int) $this->owner->id)->id;
        $this->links->link($task, $this->far, null, (int) $this->owner->id);

        $this->tasks->move($task, $there, (int) $this->owner->id, $this->far, anchor: TaskService::AT_START);

        $this->assertSame($there, $this->links->sectionFor((int) $task->id, $this->far));
        $this->assertNull($this->links->sectionFor((int) $task->id, $this->home));
        // The home column is the home row's mirror, so it did not move either.
        $this->assertNull($task->fresh()->section_id);
    }

    /**
     * ⚠️ A `space_id` IN A PAYLOAD IS A NUMBER ANYBODY CAN CHANGE. The union
     * says the actor may rearrange this task somewhere; it does not say they
     * may rearrange it on a board they have no role on.
     */
    public function test_a_move_named_against_a_board_the_task_is_not_on_is_refused(): void
    {
        $task = $this->task('Report');

        $this->expectException(TaskAccessDenied::class);

        $this->tasks->move($task, null, (int) $this->owner->id, $this->far, anchor: TaskService::AT_START);
    }

    /**
     * ⚠️ MOVING A TASK OUTRIGHT STILL MEANS "IT LIVES OVER THERE NOW", not
     * "it is also over there". Expressed in the three membership operations,
     * but the act and its name are unchanged.
     */
    public function test_moving_a_task_to_a_board_takes_it_off_every_other(): void
    {
        $task = $this->task('Report');
        $third = (int) $this->spaces->create(['name' => 'Third'], (int) $this->owner->id)->id;
        $this->access->flush();

        $this->links->link($task, $third, null, (int) $this->owner->id);
        $this->tasks->moveToSpace($task, $this->far, (int) $this->owner->id);

        $this->assertSame([$this->far], $this->links->linkedSpaceIds((int) $task->id));
        $this->assertSame($this->far, (int) $task->fresh()->space_id);
    }

    /**
     * ⚠️ A COPY THAT APPEARED ON ONE BOARD OF THREE IS A COPY OF THE WRONG
     * THING: several teams were watching the work and only one would see the
     * second one.
     */
    public function test_a_duplicate_lands_on_every_board_the_original_is_on(): void
    {
        $task = $this->task('Report');
        $this->links->link($task, $this->far, null, (int) $this->owner->id);

        $copy = $this->tasks->duplicate($task, 'Report (copy)', (int) $this->owner->id);

        $this->assertSame(
            [$this->home, $this->far],
            $this->links->linkedSpaceIds((int) $copy->id)
        );
    }

    // ------------------------------------------------- the assignee warning

    /**
     * ⚠️ A WARNING, NOT A REFUSAL. The person doing this may know exactly what
     * they are doing; refusing would leave them unassigning somebody to finish
     * an edit they understood.
     */
    public function test_taking_away_the_assignees_only_way_in_warns_and_then_writes(): void
    {
        $task = $this->strandable();

        try {
            $this->links->unlink($task, $this->far, (int) $this->owner->id);
            $this->fail('The assignee was stranded with no warning.');
        } catch (AssigneeWouldLoseAccess $warning) {
            $this->assertSame([(int) $this->insider->id], $warning->assigneeIds());
            $this->assertStringContainsString('Insider', $warning->getMessage());
        }

        // ⚠️ AND NOTHING WAS WRITTEN. A warning that had already done half the
        // act would be a report rather than a question.
        $this->assertContains($this->far, $this->links->linkedSpaceIds((int) $task->id));

        $this->links->unlink($task, $this->far, (int) $this->owner->id, true);

        $this->assertSame([$this->home], $this->links->linkedSpaceIds((int) $task->id));
    }

    /**
     * ⚠️ EVERY PERSON AT RISK, NOT THE FIRST ONE FOUND. A sub-task travels with
     * its parent, so one unlink can strand several people — and a warning that
     * named one of two, was confirmed, and then quietly took the task away from
     * the other is worse than none, because the reader believes they read it.
     */
    public function test_the_warning_names_the_sub_tasks_assignee_too(): void
    {
        $parent = $this->strandable();
        $child = $this->tasks->create(
            $this->home,
            ['title' => 'Child'],
            (int) $this->owner->id
        );
        DB::table('tasks')->where('id', $child->id)->update([
            'parent_task_id' => $parent->id,
            'assigned_to' => $this->stranger()->id,
        ]);
        $this->links->link($parent, $this->far, null, (int) $this->owner->id);

        try {
            $this->links->unlink($parent, $this->far, (int) $this->owner->id);
            $this->fail('Two people were stranded and nobody was warned.');
        } catch (AssigneeWouldLoseAccess $warning) {
            $this->assertCount(2, $warning->assignees);
        }
    }

    public function test_nobody_is_warned_about_when_the_assignee_can_still_see_the_task(): void
    {
        $task = $this->task('Report');
        $this->tasks->assign($task, (int) $this->owner->id, (int) $this->owner->id);
        $this->links->link($task, $this->far, null, (int) $this->owner->id);

        $this->links->unlink($task, $this->far, (int) $this->owner->id);

        $this->assertSame([$this->home], $this->links->linkedSpaceIds((int) $task->id));
    }

    // ------------------------------------------------------- editing a task

    /**
     * ⚠️ EDITING IS THE SAME UNION AS READING. An editor on any board a task is
     * on may edit it — which is what makes a card on your own board one you can
     * actually work on, and is how Asana decides it. The gate on the widening
     * is at LINK time, not here.
     */
    public function test_an_editor_on_a_board_the_task_was_added_to_may_edit_it(): void
    {
        $task = $this->task('Report');

        // The insider owns `private` and has no role at all on `home`.
        $this->expectNotToPerformAssertions();

        $this->spaces->addMember(
            $this->spaceModel($this->far),
            (int) $this->insider->id,
            \App\Models\SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->links->link($task, $this->far, null, (int) $this->owner->id);

        // Homed on a board they cannot see, listed on one they can edit.
        $this->tasks->update($task, ['title' => 'Renamed from over here'], (int) $this->insider->id);
    }

    public function test_a_viewer_on_the_only_board_they_share_still_cannot_edit(): void
    {
        $task = $this->task('Report');

        $this->spaces->addMember(
            $this->spaceModel($this->far),
            (int) $this->insider->id,
            \App\Models\SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->links->link($task, $this->far, null, (int) $this->owner->id);

        $this->expectException(TaskAccessDenied::class);

        $this->tasks->update($task, ['title' => 'Nope'], (int) $this->insider->id);
    }

    /**
     * ⚠️ AND THE STRONGEST ROLE WINS ACROSS BOARDS, exactly as it already does
     * across a direct membership and a team grant on one board.
     */
    public function test_the_strongest_role_across_boards_is_the_one_that_counts(): void
    {
        $task = $this->task('Report');

        $this->spaces->addMember(
            $this->spaceModel($this->home),
            (int) $this->insider->id,
            \App\Models\SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->spaces->addMember(
            $this->spaceModel($this->far),
            (int) $this->insider->id,
            \App\Models\SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();
        $this->links->link($task, $this->far, null, (int) $this->owner->id);

        $this->assertSame(
            \App\Models\SpaceMember::ROLE_EDITOR,
            $this->access->roleInTask($task->fresh(), (int) $this->insider->id)
        );
    }

    // --------------------------------------------------------- custom fields

    /**
     * ⚠️ A VALUE SURVIVES AS LONG AS ANY REMAINING BOARD DRAWS A COLUMN FOR IT.
     * Taking a task off one of three boards must not discard the answers the
     * other two are still showing.
     */
    public function test_leaving_a_board_drops_only_that_boards_answers(): void
    {
        $task = $this->task('Report');
        $this->links->link($task, $this->far, null, (int) $this->owner->id);

        $fields = app(TaskFieldService::class);
        $here = $fields->create($this->spaceModel($this->home), ['name' => 'Stage', 'type' => 'text'], (int) $this->owner->id);
        $there = $fields->create($this->spaceModel($this->far), ['name' => 'Channel', 'type' => 'text'], (int) $this->owner->id);

        $fields->setValue($task, (int) $here->id, 'Drafting', (int) $this->owner->id);
        $fields->setValue($task, (int) $there->id, 'Email', (int) $this->owner->id);

        $this->links->unlink($task, $this->far, (int) $this->owner->id);

        $kept = DB::table('field_values')->where('task_id', $task->id)->pluck('field_id')->map('intval')->all();

        $this->assertSame([(int) $here->id], $kept);
    }

    // ------------------------------------------------------------- the home

    public function test_a_board_the_task_is_not_on_cannot_be_made_home(): void
    {
        $task = $this->task('Report');

        $this->expectException(TaskRuleViolation::class);

        $this->links->setHome($task, $this->far, (int) $this->owner->id);
    }

    public function test_making_a_board_home_moves_the_column_the_module_reads(): void
    {
        $task = $this->task('Report');
        $this->links->link($task, $this->far, null, (int) $this->owner->id);

        $this->links->setHome($task, $this->far, (int) $this->owner->id);

        $this->assertSame($this->far, (int) $task->fresh()->space_id);
        $this->assertSame(1, DB::table('space_links')
            ->where('task_id', $task->id)->where('is_home', true)->count());
    }

    public function test_making_a_board_home_carries_the_sub_tasks_so_the_old_board_can_go(): void
    {
        $actor = (int) $this->owner->id;
        $parent = $this->task('Parent');
        $child = $this->tasks->create($this->home, ['title' => 'Child', 'parent_task_id' => $parent->id], $actor);

        // Kept off the new board, so the child has only an unlisted row there.
        $this->links->link($parent, $this->far, null, $actor, false);
        $this->links->setHome($parent, $this->far, $actor);
        $this->links->unlink($parent->fresh(), $this->home, $actor, true);

        $this->assertSame($this->far, (int) $child->fresh()->space_id);
        $this->assertEquals(
            [['space_id' => $this->far, 'is_home' => true, 'is_listed' => true]],
            DB::table('space_links')->where('task_id', $child->id)->get(['space_id', 'is_home', 'is_listed'])
                ->map(fn ($row) => ['space_id' => (int) $row->space_id, 'is_home' => (bool) $row->is_home, 'is_listed' => (bool) $row->is_listed])
                ->all()
        );
    }

    /**
     * ⚠️ A TAKEOVER, WITHOUT THE CHECK. The insider edits the parent through
     * `far` and nothing else; the child was taken off `far`, so it is not
     * theirs. Carrying it onto `far` as its home would make it theirs.
     */
    public function test_a_new_home_refuses_to_carry_a_sub_task_the_actor_cannot_edit(): void
    {
        [$parent, $child] = $this->parentAndChild();
        $this->links->link($parent, $this->far, null, (int) $this->owner->id);
        $this->links->unlink($child->fresh(), $this->far, (int) $this->owner->id, true);
        $this->spaces->addMember($this->spaceModel($this->far), (int) $this->insider->id, \App\Models\SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();

        try {
            $this->links->setHome($parent->fresh(), $this->far, (int) $this->insider->id);
            $this->fail('A sub-task the actor cannot edit was carried onto their board.');
        } catch (TaskRuleViolation $e) {
            $this->assertNotSame('', $e->getMessage());
        }

        $this->assertSame($this->home, (int) $parent->fresh()->space_id);
        $this->assertSame($this->home, (int) $child->fresh()->space_id);
        $this->assertFalse($this->access->canEditTask($child->fresh(), (int) $this->insider->id));
    }

    public function test_a_re_link_refuses_to_add_back_a_sub_task_the_actor_cannot_edit(): void
    {
        [$parent, $child] = $this->parentAndChild();
        $this->links->link($parent, $this->far, null, (int) $this->owner->id);
        $this->links->unlink($child->fresh(), $this->far, (int) $this->owner->id, true);
        $this->spaces->addMember($this->spaceModel($this->far), (int) $this->insider->id, \App\Models\SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();

        try {
            $this->links->link($parent->fresh(), $this->far, null, (int) $this->insider->id);
            $this->fail('A sub-task the actor cannot edit was linked onto their board.');
        } catch (TaskRuleViolation $e) {
            $this->assertNotSame('', $e->getMessage());
        }

        $this->assertSame(0, DB::table('space_links')->where('task_id', $child->id)->where('space_id', $this->far)->count());
        $this->assertFalse($this->access->canEditTask($child->fresh(), (int) $this->insider->id));
    }

    public function test_a_move_carries_a_binned_sub_task_so_a_restore_finds_its_home(): void
    {
        [$parent, $child] = $this->parentAndChild();
        $this->tasks->delete($child, (int) $this->owner->id);

        $this->tasks->moveToSpace($parent->fresh(), $this->far, (int) $this->owner->id);

        $this->assertSame($this->far, (int) Task::withTrashed()->find($child->id)->space_id);
        $this->assertSame(
            [$this->far],
            DB::table('space_links')->where('task_id', $child->id)->where('is_home', true)->pluck('space_id')->map('intval')->all()
        );
    }

    /**
     * The delete path re-homes a kept sub-task that may already live on the
     * target; its own children must still follow it.
     */
    public function test_a_task_already_home_still_carries_its_sub_tasks(): void
    {
        [$parent, $child] = $this->parentAndChild();
        $this->links->link($parent, $this->far, null, (int) $this->owner->id);
        DB::table('space_links')->where('task_id', $child->id)->update(['is_home' => false]);
        DB::table('space_links')->where('task_id', $child->id)->where('space_id', $this->far)->update(['is_home' => true]);
        DB::table('tasks')->where('id', $child->id)->update(['space_id' => $this->far]);

        $this->links->setHome($parent->fresh(), $this->home, (int) $this->owner->id);

        $this->assertSame($this->home, (int) $child->fresh()->space_id);
        $this->assertSame(
            [$this->home],
            DB::table('space_links')->where('task_id', $child->id)->where('is_home', true)->pluck('space_id')->map('intval')->all()
        );
    }

    /**
     * Siblings split across two homes — what setHome() left behind before it
     * carried the subtree, and what production still holds. The drawer draws
     * them in one sibling order and names neighbours from it.
     */
    public function test_a_sub_task_moves_beside_a_sibling_homed_on_another_board(): void
    {
        $actor = (int) $this->owner->id;
        [$parent, $old] = $this->siblingsSplitAcrossHomes();
        $new = $this->tasks->create($this->far, ['title' => 'New', 'parent_task_id' => $parent->id], $actor);

        $this->tasks->move($old->fresh(), null, $actor, afterId: (int) $new->id);

        $this->assertSame([(int) $new->id, (int) $old->id], $this->siblingOrder($parent));
    }

    public function test_a_new_sub_task_lands_after_siblings_homed_on_another_board(): void
    {
        [$parent, $old] = $this->siblingsSplitAcrossHomes();
        DB::table('space_links')->where('task_id', $old->id)->where('is_home', true)->update(['rank' => 'y']);

        $new = $this->tasks->create($this->far, ['title' => 'New', 'parent_task_id' => $parent->id], (int) $this->owner->id);

        $this->assertSame([(int) $old->id, (int) $new->id], $this->siblingOrder($parent));
    }

    /**
     * A parent re-homed on `far` without its child, which stays homed on `home`
     * and is kept off `far`.
     *
     * @return array{0: Task, 1: Task}
     */
    private function siblingsSplitAcrossHomes(): array
    {
        $actor = (int) $this->owner->id;
        $parent = $this->task('Parent');
        $old = $this->tasks->create($this->home, ['title' => 'Old', 'parent_task_id' => $parent->id], $actor);

        $this->links->link($parent, $this->far, null, $actor, false);
        DB::table('space_links')->where('task_id', $parent->id)->update(['is_home' => false]);
        DB::table('space_links')->where('task_id', $parent->id)->where('space_id', $this->far)->update(['is_home' => true]);
        DB::table('tasks')->where('id', $parent->id)->update(['space_id' => $this->far]);

        return [$parent->fresh(), $old];
    }

    /**
     * @return array<int, int>
     */
    private function siblingOrder(Task $parent): array
    {
        return Task::where('parent_task_id', $parent->id)->inSiblingOrder()->pluck('id')->map('intval')->all();
    }

    // -------------------------------------------------------- the endpoints

    public function test_the_add_endpoint_puts_a_task_on_a_board(): void
    {
        $task = $this->task('Report');

        $this->actingAs($this->owner)
            ->postJson('/items/' . $task->id . '/spaces', ['space_id' => $this->far])
            ->assertStatus(200)
            ->assertJsonPath('success', true);

        $this->assertContains($this->far, $this->links->linkedSpaceIds((int) $task->id, true));
    }

    /**
     * ⚠️ AN ABSENT `include_subtasks` MEANS TRUE, which is the opposite of how
     * this product reads most booleans. A client that has not been updated must
     * get the inheriting behaviour every path had before the choice existed.
     */
    public function test_an_omitted_include_subtasks_key_inherits(): void
    {
        [$parent, $child] = $this->parentAndChild();

        $this->actingAs($this->owner)
            ->postJson('/items/' . $parent->id . '/spaces', ['space_id' => $this->far])
            ->assertStatus(200);

        $this->assertTrue($this->isListed((int) $child->id, $this->far));
    }

    public function test_the_add_endpoint_can_be_told_to_leave_the_sub_tasks_behind(): void
    {
        [$parent, $child] = $this->parentAndChild();

        $this->actingAs($this->owner)
            ->postJson('/items/' . $parent->id . '/spaces', [
                'space_id' => $this->far,
                'include_subtasks' => false,
            ])
            ->assertStatus(200);

        $this->assertFalse($this->isListed((int) $child->id, $this->far));
    }

    /**
     * ⚠️ A BOARD THE READER CANNOT SEE IS A 404, never a message confirming it
     * exists — the rule roleIn() sets for the whole product.
     */
    public function test_adding_to_a_board_the_reader_cannot_see_is_a_404(): void
    {
        $task = $this->task('Report');

        $this->actingAs($this->owner)
            ->postJson('/items/' . $task->id . '/spaces', ['space_id' => $this->private])
            ->assertStatus(404);
    }

    /**
     * ⚠️ THE 409 IS A REFUSAL TO WRITE, NOT AN ERROR. The act is legal and the
     * reader has not been told what it costs yet.
     */
    public function test_removing_a_board_the_assignee_needs_asks_first_then_writes(): void
    {
        $task = $this->strandable();

        $this->actingAs($this->owner)
            ->postJson('/items/' . $task->id . '/spaces/remove', ['space_id' => $this->far])
            ->assertStatus(409)
            ->assertJsonPath('needs_confirm', true)
            ->assertJsonPath('assignees_at_risk.0.id', (int) $this->insider->id);

        // Nothing was written on the way to that answer.
        $this->assertContains($this->far, $this->links->linkedSpaceIds((int) $task->id));

        $this->actingAs($this->owner)
            ->postJson('/items/' . $task->id . '/spaces/remove', [
                'space_id' => $this->far,
                'confirm' => true,
            ])
            ->assertStatus(200);

        $this->assertSame([$this->home], $this->links->linkedSpaceIds((int) $task->id));
    }

    public function test_the_home_endpoint_moves_the_column_the_module_reads(): void
    {
        $task = $this->task('Report');
        $this->links->link($task, $this->far, null, (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $task->id . '/spaces/home', ['space_id' => $this->far])
            ->assertStatus(200)
            ->assertJsonPath('space_id', $this->far);

        $this->assertSame($this->far, (int) $task->fresh()->space_id);
    }

    /**
     * ⚠️ BOARDS THE ACTOR MAY **EDIT**, and not the ones it is already on.
     * Offering a board they can only read is offering a refusal, and offering
     * one it is already on is offering a no-op under a control called "add".
     */
    public function test_the_options_endpoint_offers_only_writable_boards_it_is_not_on(): void
    {
        $task = $this->task('Report');
        $this->links->link($task, $this->far, null, (int) $this->owner->id);

        $body = $this->actingAs($this->owner)
            ->getJson('/items/' . $task->id . '/spaces/options')
            ->assertStatus(200)
            ->json();

        $offered = array_column($body['spaces'], 'id');

        $this->assertNotContains($this->home, $offered, 'it is already on this one');
        $this->assertNotContains($this->far, $offered, 'it is already on this one too');
        $this->assertNotContains($this->private, $offered, 'the owner has no role there');
        $this->assertFalse($body['has_subtasks']);
    }

    /**
     * ⚠️ NO STATE-CHANGING GET. The CSRF check exempts a GET (`isReading()`),
     * so a GET that writes is a one-click GET-CSRF — and "add this task to that
     * board" is precisely the link somebody would be sent.
     */
    public function test_none_of_the_membership_writes_answer_a_get(): void
    {
        $task = $this->task('Report');

        foreach (['/spaces', '/spaces/remove', '/spaces/home'] as $path) {
            $this->actingAs($this->owner)
                ->get('/items/' . $task->id . $path)
                ->assertStatus(405);
        }
    }

    // ------------------------------------------------------ the drawer payload

    /**
     * ⚠️ THE PANEL DRAWS ONE ROW PER BOARD, each with that board's own columns.
     * They travel with the task because the drawer opens from My tasks, the
     * calendar and search, where the page has no idea which boards it is
     * looking at and could not fetch them for itself.
     */
    public function test_the_drawer_is_told_every_board_with_its_own_sections(): void
    {
        $task = $this->task('Report');
        $here = (int) $this->spaces->createSection($this->spaceModel($this->home), 'Doing', (int) $this->owner->id)->id;
        $there = (int) $this->spaces->createSection($this->spaceModel($this->far), 'Planned', (int) $this->owner->id)->id;

        $this->tasks->move($task, $here, (int) $this->owner->id, anchor: TaskService::AT_START);
        $this->links->link($task, $this->far, $there, (int) $this->owner->id);

        $body = $this->actingAs($this->owner)
            ->getJson('/items/' . $task->id)
            ->assertStatus(200)
            ->json('task');

        $this->assertCount(2, $body['spaces']);

        // ⚠️ HOME FIRST. The first row is the board the task calls home, which
        // is what the activity link is validated against — an order that moved
        // when somebody added a board would move that meaning with it.
        $this->assertSame($this->home, $body['spaces'][0]['id']);
        $this->assertTrue($body['spaces'][0]['is_home']);
        $this->assertSame($here, $body['spaces'][0]['section_id']);
        $this->assertSame($there, $body['spaces'][1]['section_id']);
        $this->assertSame(['Planned'], array_column($body['spaces'][1]['sections'], 'name'));
    }

    /**
     * ⚠️ A PRIVATE BOARD A TASK IS ALSO ON IS NOT NAMED. Naming it would
     * disclose that board's existence and its name through a task the reader
     * reached some other way — which is the whole thing this feature has to be
     * careful about.
     */
    public function test_the_drawer_never_names_a_board_the_reader_cannot_see(): void
    {
        $task = $this->task('Report');

        // The insider owns `private`; give them the home board so they can read
        // the task, then put it on their private board as themselves.
        $this->spaces->addMember(
            $this->spaceModel($this->home),
            (int) $this->insider->id,
            \App\Models\SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->links->link($task, $this->private, null, (int) $this->insider->id);

        $body = $this->actingAs($this->owner)
            ->getJson('/items/' . $task->id)
            ->assertStatus(200)
            ->json('task');

        $this->assertSame([$this->home], array_column($body['spaces'], 'id'));
        $this->assertStringNotContainsString('Board', json_encode($body['spaces']));
    }

    /**
     * ⚠️ `can_edit` PER ROW, because it differs per row: the reader may own one
     * of a task's boards and be a viewer on another, and the section picker has
     * to be a control on the first and a word on the second.
     */
    public function test_each_board_row_says_whether_this_reader_may_write_on_it(): void
    {
        $task = $this->task('Report');

        $this->spaces->addMember(
            $this->spaceModel($this->home),
            (int) $this->insider->id,
            \App\Models\SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->spaces->addMember(
            $this->spaceModel($this->far),
            (int) $this->insider->id,
            \App\Models\SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();
        $this->links->link($task, $this->far, null, (int) $this->owner->id);

        $body = $this->actingAs($this->insider)
            ->getJson('/items/' . $task->id)
            ->assertStatus(200)
            ->json('task');

        $rows = collect($body['spaces'])->keyBy('id');

        $this->assertFalse($rows[$this->home]['can_edit']);
        $this->assertTrue($rows[$this->far]['can_edit']);
        // And the task as a whole is editable, because editing is the union.
        $this->assertTrue($body['viewer_can_edit']);
    }

    /**
     * ⚠️ A SUB-TASK'S INHERITED ROWS ARE NOT MEMBERSHIPS THE READER CAN REMOVE
     * HERE. Removing one is removing the parent from that board, which is done
     * on the parent.
     */
    public function test_a_sub_tasks_inherited_board_is_not_offered_as_its_own(): void
    {
        [$parent, $child] = $this->parentAndChild();

        $this->links->link($parent, $this->far, null, (int) $this->owner->id, false);

        $body = $this->actingAs($this->owner)
            ->getJson('/items/' . $child->id)
            ->assertStatus(200)
            ->json('task');

        $this->assertSame([$this->home], array_column($body['spaces'], 'id'));
    }

    // --------------------------------------------------------- the timeline

    public function test_both_acts_are_written_onto_the_timeline(): void
    {
        $task = $this->task('Report');

        $this->links->link($task, $this->far, null, (int) $this->owner->id, false);
        $this->links->unlink($task, $this->far, (int) $this->owner->id);

        $events = Activity::query()
            ->where('task_id', $task->id)
            ->where('event_type', Activity::TYPE_SPACE_LINK)
            ->orderBy('id')
            ->get();

        $this->assertCount(2, $events);
        $this->assertTrue((bool) $events[0]->payload['added']);
        // ⚠️ The sub-task answer is recorded, because it is decided once and
        // never again — a timeline that did not say which way it went leaves the
        // one question this act carries unanswerable a week later.
        $this->assertFalse((bool) $events[0]->payload['with_subtasks']);
        $this->assertFalse((bool) $events[1]->payload['added']);
    }

    // --------------------------------------------------------------- helpers

    private function task(string $title): Task
    {
        return $this->tasks->create($this->home, ['title' => $title], (int) $this->owner->id);
    }

    /**
     * @return array{0: Task, 1: Task}
     */
    private function parentAndChild(): array
    {
        $parent = $this->task('Parent');
        $child = $this->tasks->create(
            $this->home,
            ['title' => 'Child', 'parent_task_id' => $parent->id],
            (int) $this->owner->id
        );

        return [$parent, $child];
    }

    /**
     * A task whose assignee can reach it through `far` and nowhere else.
     *
     * ⚠️ `assigned_to` IS SET DIRECTLY. `TaskService::assign()` still checks the
     * HOME board alone and would refuse this — widening it to the union of the
     * task's boards is phase 5 of the multi-space plan. What is arranged here is
     * exactly the state that path will legitimately produce.
     *
     * @return Task
     */
    private function strandable(): Task
    {
        $this->spaces->addMember(
            $this->spaceModel($this->far),
            (int) $this->insider->id,
            \App\Models\SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $task = $this->task('Report');
        $this->links->link($task, $this->far, null, (int) $this->owner->id);

        DB::table('tasks')->where('id', $task->id)->update(['assigned_to' => $this->insider->id]);

        return $task->fresh();
    }

    /**
     * A second person who can see `far` and nothing else.
     *
     * @return User
     */
    private function stranger(): User
    {
        $stranger = $this->admin('stranger', ['module_tasks_view', 'module_tasks_edit']);

        $this->spaces->addMember(
            $this->spaceModel($this->far),
            (int) $stranger->id,
            \App\Models\SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        return $stranger;
    }

    private function spaceModel(int $id): \App\Models\Space
    {
        return \App\Models\Space::findOrFail($id);
    }

    /**
     * The order a board draws its unsectioned top-level cards in.
     *
     * @param int $spaceId
     * @return array<int, int>
     */
    private function orderOn(int $spaceId): array
    {
        return Task::visibleTo((int) $this->owner->id)
            ->inSpace($spaceId)
            ->topLevel()
            ->orderBy('link_rank')
            ->orderBy('tasks.id')
            ->pluck('tasks.id')
            ->map('intval')
            ->all();
    }

    private function isListed(int $taskId, int $spaceId): bool
    {
        return (bool) DB::table('space_links')
            ->where('task_id', $taskId)
            ->where('space_id', $spaceId)
            ->value('is_listed');
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    /**
     * @param string $name
     * @param string[] $permissions
     * @return User
     */
    private function admin(string $name, array $permissions): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        // ⚠️ THE MEMBERSHIP IS UNCONDITIONAL, AND THIS LOOPED OVER THE OLD
        // MODULE PERMISSIONS TO WRITE IT. Every entry wrote the same row —
        // `insertOrIgnore`, so two grants meant one membership — and an EMPTY
        // list wrote none at all, which made "an admin with no permissions" a
        // person in no workspace by accident. There is no module gate here
        // (see Tests\Concerns\BuildsTaskSchema::admin(), which says so at
        // length); a fixture that wants somebody outside builds them
        // deliberately.
        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }
}
