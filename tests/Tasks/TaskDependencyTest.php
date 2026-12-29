<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Dependency;
use App\Models\Activity;
use App\Models\Space;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskDependencyService;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * "This cannot start until that is finished."
 *
 * ⚠️ THE CYCLE CHECK IS WHAT THIS FILE IS FOR. A ring of tasks each waiting for
 * the next is work that can never start: every task in it is blocked, none can
 * be finished to release the others, and no screen can render it — it would
 * have to draw a chain with no beginning. It is checked on the way IN, on every
 * link, and the tests below come at it from three sides: the direct A→A, the
 * two-step A→B→A, and a longer chain where the ring closes four links away.
 *
 * The rest is what "blocked" has to mean to be worth drawing:
 *
 *  - a blocker that is FINISHED does not block, so a task whose blockers are
 *    all done is not blocked — draw it as blocked and readers learn to ignore
 *    the marker;
 *  - completing the LAST blocker is the moment somebody can act, and the only
 *    moment worth a notification;
 *  - a task in the bin blocks nothing, but its links WAIT there with it: a
 *    delete in this product is a soft one, and restoring a task has to hand it
 *    back as the task, links and all.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskDependencyTest.php
 */
final class TaskDependencyTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // ⚠️ A TASK'S BOARD MEMBERSHIP, written by TaskService::insert() on
        // every create — a task with no row here is invisible to every board
        // query in the product, so this is needed wherever `tasks` is.
        '2026_08_23_120000_create_task_space_links',
        // Where a card sits on a board is the membership's fact and no longer a
        // column on `tasks` — this drops the mirror, so a fixture without it
        // tests a schema that no instance has.
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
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
        '2026_08_23_065133_create_task_dependencies',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskDependencyService $links;

    private User $owner;
    private User $outsider;
    private int $spaceId = 0;
    private int $otherSpaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = app(TaskService::class);
        $this->links = app(TaskDependencyService::class);

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->outsider = $this->admin('outsider', ['module_tasks_view']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->otherSpaceId = (int) $this->spaces->create(['name' => 'Comms'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    // ---------------------------------------------------------- drawing one

    public function test_a_task_can_be_told_what_it_waits_for(): void
    {
        $budget = $this->task('Sign off the budget');
        $venue = $this->task('Book the venue');

        $this->links->link($venue, $budget, (int) $this->owner->id);

        $this->assertSame(
            [(int) $budget->id],
            $venue->blockedBy()->pluck('tasks.id')->map('intval')->all()
        );
        // The same row, read from the other end.
        $this->assertSame(
            [(int) $venue->id],
            $budget->blocking()->pluck('tasks.id')->map('intval')->all()
        );
    }

    /**
     * ⚠️ IDEMPOTENT. Two people drawing the same link, or one double-clicking,
     * both mean the same thing — and the answer is the link, not an error.
     */
    public function test_drawing_the_same_link_twice_is_not_an_error(): void
    {
        $budget = $this->task('Budget');
        $venue = $this->task('Venue');

        $first = $this->links->link($venue, $budget, (int) $this->owner->id);
        $second = $this->links->link($venue, $budget, (int) $this->owner->id);

        $this->assertSame((int) $first->id, (int) $second->id);
        $this->assertSame(1, Dependency::query()->count());
    }

    /**
     * ⚠️ RECORDED ON BOTH TASKS. A link is a fact about two tasks equally, and
     * a reader looking at the BLOCKER has to be able to see that somebody hung
     * work off it.
     */
    public function test_a_link_is_written_onto_both_timelines(): void
    {
        $budget = $this->task('Budget');
        $venue = $this->task('Venue');

        $this->links->link($venue, $budget, (int) $this->owner->id);

        $onVenue = Activity::query()
            ->where('task_id', $venue->id)
            ->where('event_type', Activity::TYPE_DEPENDENCY)
            ->firstOrFail();
        $onBudget = Activity::query()
            ->where('task_id', $budget->id)
            ->where('event_type', Activity::TYPE_DEPENDENCY)
            ->firstOrFail();

        $this->assertFalse((bool) $onVenue->payload['blocking']);
        $this->assertTrue((bool) $onBudget->payload['blocking']);
        // The other task's TITLE is stored, because the other task can be
        // deleted and "depends on 412" is a row nobody can read afterwards.
        $this->assertSame('Budget', $onVenue->payload['title']);
        $this->assertSame('Venue', $onBudget->payload['title']);
    }

    // ------------------------------------------------------------ the rings

    public function test_a_task_cannot_wait_for_itself(): void
    {
        $one = $this->task('Only task');

        $this->expectException(TaskRuleViolation::class);

        $this->links->link($one, $one, (int) $this->owner->id);
    }

    public function test_two_tasks_cannot_wait_for_each_other(): void
    {
        $a = $this->task('A');
        $b = $this->task('B');

        $this->links->link($a, $b, (int) $this->owner->id);

        $this->expectException(TaskRuleViolation::class);

        $this->links->link($b, $a, (int) $this->owner->id);
    }

    /**
     * ⚠️ AND THE RING FOUR LINKS AWAY. A check that only looked one step back
     * would pass every one of these and leave a chain nobody can start.
     */
    public function test_a_long_chain_cannot_be_closed_into_a_ring(): void
    {
        $chain = [];

        foreach (range(0, 4) as $at) {
            $chain[] = $this->task('Step ' . $at);
        }

        // Step 1 waits for step 0, step 2 for step 1, and so on.
        foreach (range(1, 4) as $at) {
            $this->links->link($chain[$at], $chain[$at - 1], (int) $this->owner->id);
        }

        $this->expectException(TaskRuleViolation::class);

        // The first waiting for the last closes the ring.
        $this->links->link($chain[0], $chain[4], (int) $this->owner->id);
    }

    /**
     * ⚠️ A DIAMOND IS NOT A RING. Two tasks both waiting for the same one, and
     * a fourth waiting for both, is an ordinary plan — a cycle check that
     * refused a re-visited node would refuse it.
     */
    public function test_two_paths_to_the_same_blocker_are_allowed(): void
    {
        $start = $this->task('Start');
        $left = $this->task('Left');
        $right = $this->task('Right');
        $end = $this->task('End');

        $this->links->link($left, $start, (int) $this->owner->id);
        $this->links->link($right, $start, (int) $this->owner->id);
        $this->links->link($end, $left, (int) $this->owner->id);
        $this->links->link($end, $right, (int) $this->owner->id);

        $this->assertSame(2, $end->blockedBy()->count());
    }

    // --------------------------------------------------------- one board only

    public function test_a_dependency_cannot_cross_boards(): void
    {
        $here = $this->task('Here');
        $there = $this->tasks->create($this->otherSpaceId, ['title' => 'There'], (int) $this->owner->id);

        $this->expectException(TaskRuleViolation::class);

        $this->links->link($here, $there, (int) $this->owner->id);
    }

    public function test_a_reader_who_cannot_edit_the_board_is_refused(): void
    {
        $a = $this->task('A');
        $b = $this->task('B');

        $this->expectException(TaskAccessDenied::class);

        $this->links->link($a, $b, (int) $this->outsider->id);
    }

    // ------------------------------------------------------- what is blocked

    /**
     * ⚠️ "BLOCKED" IS NOT "HAS BLOCKERS". A task whose blockers are all
     * finished is not blocked, and drawing it as such is the fastest way to
     * teach people to ignore the marker.
     */
    public function test_a_finished_blocker_blocks_nothing(): void
    {
        $budget = $this->task('Budget');
        $venue = $this->task('Venue');
        $this->links->link($venue, $budget, (int) $this->owner->id);

        $this->assertSame([(int) $budget->id], $this->links->openBlockerIds((int) $venue->id));

        $this->tasks->complete($budget, (int) $this->owner->id);

        $this->assertSame([], $this->links->openBlockerIds((int) $venue->id));
    }

    /**
     * ⚠️ ONE QUERY FOR THE WHOLE PAGE. A list draws two hundred rows and every
     * one asks "am I blocked"; asked per row that is two hundred round trips to
     * render a lock icon.
     */
    public function test_the_whole_page_is_answered_at_once(): void
    {
        $blocker = $this->task('Blocker');
        $one = $this->task('One');
        $two = $this->task('Two');
        $free = $this->task('Free');

        $this->links->link($one, $blocker, (int) $this->owner->id);
        $this->links->link($two, $blocker, (int) $this->owner->id);

        $open = $this->links->openBlockersFor([
            (int) $one->id,
            (int) $two->id,
            (int) $free->id,
        ]);

        $this->assertSame([(int) $blocker->id], $open[(int) $one->id]);
        $this->assertSame([(int) $blocker->id], $open[(int) $two->id]);
        // Absent, not empty: `isset()` is the test a row does.
        $this->assertArrayNotHasKey((int) $free->id, $open);
    }

    // --------------------------------------------------------- being released

    /**
     * ⚠️ ONLY THE LAST ONE RELEASES IT. "Ready to start" is a claim, and a task
     * still held up by another blocker is not ready — a message per blocker
     * would be two for one piece of work, one of them false.
     */
    public function test_only_the_last_blocker_releases_the_task(): void
    {
        $first = $this->task('First');
        $second = $this->task('Second');
        $waiting = $this->task('Waiting');

        $this->links->link($waiting, $first, (int) $this->owner->id);
        $this->links->link($waiting, $second, (int) $this->owner->id);

        // The first is finished and the task is STILL blocked by the second, so
        // finishing it releases nothing.
        $this->tasks->complete($first, (int) $this->owner->id);

        $this->assertSame([], $this->links->released($first, (int) $this->owner->id));
        $this->assertSame([(int) $second->id], $this->links->openBlockerIds((int) $waiting->id));

        $this->tasks->complete($second, (int) $this->owner->id);

        $this->assertSame(
            [(int) $waiting->id],
            $this->links->released($second, (int) $this->owner->id)
        );
    }

    /**
     * ⚠️ AND A TASK THAT IS ALREADY DONE IS NOT RELEASED. Finishing the last
     * blocker of work somebody has already closed is not news.
     */
    public function test_a_finished_task_is_not_announced_as_ready(): void
    {
        $blocker = $this->task('Blocker');
        $waiting = $this->task('Waiting');
        $this->links->link($waiting, $blocker, (int) $this->owner->id);

        $this->tasks->complete($waiting, (int) $this->owner->id);

        $this->assertSame([], $this->links->released($blocker, (int) $this->owner->id));
    }

    // ----------------------------------------------------------- cutting them

    public function test_a_link_can_be_cut(): void
    {
        $budget = $this->task('Budget');
        $venue = $this->task('Venue');
        $this->links->link($venue, $budget, (int) $this->owner->id);

        $this->links->unlink($venue, $budget, (int) $this->owner->id);

        $this->assertSame(0, Dependency::query()->count());
        $this->assertSame([], $this->links->openBlockerIds((int) $venue->id));
    }

    public function test_cutting_a_link_that_is_not_there_is_silent(): void
    {
        $budget = $this->task('Budget');
        $venue = $this->task('Venue');

        $this->links->unlink($venue, $budget, (int) $this->owner->id);

        $this->assertSame(0, Dependency::query()->count());
    }

    /**
     * ⚠️ A DELETE HERE IS A SOFT ONE, SO THE LINKS WAIT. Cutting them outright
     * would make restoring a task hand it back stripped: no blockers, nothing
     * marked as waiting for it, and no timeline entry to say where they went.
     * `task_field_values` already works this way — its cascade is a foreign key
     * that fires on the purge and never on this — and the rows are swept for
     * good by TaskPurgeService when the retention window closes.
     */
    public function test_deleting_a_task_leaves_its_links_for_an_undelete(): void
    {
        $budget = $this->task('Budget');
        $venue = $this->task('Venue');
        $catering = $this->task('Catering');

        // The deleted task at BOTH ends: one link where it waits, one where it
        // is waited for.
        $this->links->link($venue, $budget, (int) $this->owner->id);
        $this->links->link($budget, $catering, (int) $this->owner->id);

        $this->tasks->delete($budget, (int) $this->owner->id);

        $this->assertSame(2, Dependency::query()->count());
    }

    /**
     * ⚠️ AND NOTHING READS ONE IN THE MEANTIME. The rows outliving the delete
     * only works if a task in the bin stops being drawn as a blocker — the
     * marker would otherwise hold live work up over something no screen can
     * show and nobody can finish.
     */
    public function test_a_deleted_blocker_stops_blocking(): void
    {
        $budget = $this->task('Budget');
        $venue = $this->task('Venue');

        $this->links->link($venue, $budget, (int) $this->owner->id);
        $this->assertSame([(int) $budget->id], $this->links->openBlockerIds((int) $venue->id));

        $this->tasks->delete($budget, (int) $this->owner->id);

        $this->assertSame([], $this->links->openBlockerIds((int) $venue->id));
        $this->assertSame([], $this->links->linksFor($venue->fresh())['blocked_by']);
    }

    /**
     * ⚠️ AND THE UNDELETE IS THE WHOLE POINT: the task comes back as the task,
     * links and all.
     */
    public function test_restoring_a_task_brings_its_links_back(): void
    {
        $budget = $this->task('Budget');
        $venue = $this->task('Venue');

        $this->links->link($venue, $budget, (int) $this->owner->id);
        $this->tasks->delete($budget, (int) $this->owner->id);

        Task::withTrashed()->findOrFail((int) $budget->id)->restore();

        $this->assertSame([(int) $budget->id], $this->links->openBlockerIds((int) $venue->id));
    }

    /**
     * ⚠️ AND THE SUB-TASKS' LINKS TOO. Deleting a parent soft-deletes its whole
     * subtree, and a child in the bin blocks no more than its parent does.
     */
    public function test_deleting_a_parent_hides_its_children_s_links_too(): void
    {
        $parent = $this->task('Parent');
        $child = $this->tasks->create($this->spaceId, [
            'title' => 'Child',
            'parent_task_id' => (int) $parent->id,
        ], (int) $this->owner->id);
        $other = $this->task('Other');

        $this->links->link($other, $child, (int) $this->owner->id);

        $this->tasks->delete($parent, (int) $this->owner->id);

        $this->assertSame(1, Dependency::query()->count());
        $this->assertSame([], $this->links->openBlockerIds((int) $other->id));
    }

    // ---------------------------------------------------------------- limits

    public function test_a_task_will_not_take_more_links_than_the_limit(): void
    {
        $waiting = $this->task('Waiting');

        for ($at = 0; $at < TaskDependencyService::MAX_LINKS; $at++) {
            $this->links->link($waiting, $this->task('Blocker ' . $at), (int) $this->owner->id);
        }

        $this->expectException(TaskRuleViolation::class);

        $this->links->link($waiting, $this->task('One too many'), (int) $this->owner->id);
    }

    // --------------------------------------------------------------- helpers

    private function task(string $title): Task
    {
        return $this->tasks->create($this->spaceId, ['title' => $title], (int) $this->owner->id);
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
