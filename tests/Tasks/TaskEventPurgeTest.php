<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Task;
use App\Models\Activity;
use App\Models\Space;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskPurgeService;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * The product's memory, bounded at last.
 *
 * `task_events` is the one table in this product that only ever grows, and until
 * `tasks:purge-events` ran nothing had removed a row from it since the product
 * shipped.
 *
 * ⚠️ THE TESTS THAT MATTER HERE ARE ABOUT WHAT SURVIVES. A purge that takes too
 * much is unrecoverable — there is no undo for a deleted history — so the row
 * that says a thing began is pinned, the window's near side is pinned, and test
 * mode is pinned to delete nothing at all.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskEventPurgeTest.php
 */
final class TaskEventPurgeTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_23_120000_create_task_space_links',
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_18_103730_create_task_notifications_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskSpaceService $spaces;
    private TaskEventRecorder $recorder;
    private TaskPurgeService $purge;

    private int $ownerId = 0;
    private int $spaceId = 0;
    private Task $task;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->recorder = new TaskEventRecorder();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, $this->recorder, new TaskNotifier($this->access));
        $this->purge = app(TaskPurgeService::class);

        $this->ownerId = $this->admin('owner');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], $this->ownerId)->id;
        $this->task = $this->tasks->create($this->spaceId, ['title' => 'Close the books'], $this->ownerId);
    }

    public function test_what_is_past_the_window_goes_and_what_is_inside_it_stays(): void
    {
        $old = $this->recorder->completed($this->task, $this->ownerId);
        $fresh = $this->recorder->reopened($this->task, $this->ownerId);

        $this->age($old, 400);

        $result = $this->purge->purgeEvents(365);

        $this->assertSame(1, $result['deleted']);
        $this->assertNull(Activity::find((int) $old->id));
        $this->assertNotNull(Activity::find((int) $fresh->id));
    }

    /**
     * ⚠️ A TIMELINE MUST NOT BEGIN IN THE MIDDLE OF ITS OWN STORY. One row per
     * task and per board is bounded by those tables, which the deleted-task
     * purge already bounds, so keeping them costs nothing worth counting.
     */
    public function test_the_row_that_says_a_thing_began_is_never_removed(): void
    {
        DB::table('activity')->update([
            'created_at' => Carbon::now()->subDays(900)->format('Y-m-d H:i:s'),
        ]);

        $this->purge->purgeEvents(365);

        $types = Activity::query()->pluck('event_type')->all();

        $this->assertContains(Activity::TYPE_CREATED, $types, "the task's own create was purged");
        $this->assertContains(Activity::TYPE_SPACE_CREATED, $types, "the board's own create was purged");
    }

    /**
     * ⚠️ THE NEAR SIDE OF THE WINDOW, which is where an off-by-one costs a year
     * of somebody's history rather than a day of it.
     */
    public function test_a_row_a_day_inside_the_window_survives(): void
    {
        $edge = $this->recorder->completed($this->task, $this->ownerId);
        $this->age($edge, 364);

        $this->purge->purgeEvents(365);

        $this->assertNotNull(Activity::find((int) $edge->id));
    }

    public function test_test_mode_counts_and_deletes_nothing(): void
    {
        $old = $this->recorder->completed($this->task, $this->ownerId);
        $this->age($old, 400);

        $before = Activity::query()->count();
        $result = $this->purge->purgeEvents(365, true);

        $this->assertSame(1, $result['deleted'], 'test mode should still say what would go');
        $this->assertSame($before, Activity::query()->count());
    }

    /**
     * ⚠️ A FIRST RUN ON YEARS OF HISTORY STOPS AT THE LIMIT, and has to say so:
     * a run that removed its cap and reported nothing further would read as
     * finished, and the table would never come down.
     */
    public function test_a_capped_run_says_there_is_more(): void
    {
        foreach (range(1, 5) as $ignored) {
            $this->age($this->recorder->completed($this->task, $this->ownerId), 400);
        }

        $result = $this->purge->purgeEvents(365, false, 2);

        $this->assertSame(2, $result['deleted']);
        $this->assertTrue($result['more']);

        $rest = $this->purge->purgeEvents(365, false, 100);

        $this->assertSame(3, $rest['deleted']);
        $this->assertFalse($rest['more']);
    }

    /**
     * ⚠️ A HARD-PURGED BOARD TAKES ITS OWN HISTORY WITH IT. Board rows carry no
     * foreign key on `space_id` — they have to outlive every task on the board
     * — so nothing else would ever reach them: they would sit invisible in the
     * table until the retention sweep found them a year later, while the purge
     * reported the space fully reclaimed.
     */
    public function test_purging_a_space_takes_its_board_rows(): void
    {
        $this->recorder->spaceRenamed($this->spaceId, $this->ownerId, 'Ops', 'Operations');

        $this->assertNotSame(
            0,
            Activity::query()->whereNull('task_id')->where('space_id', $this->spaceId)->count()
        );

        $space = Space::find($this->spaceId);
        $space->deleted_at = Carbon::now()->subDays(200);
        $space->save();

        $this->purge->purge(90);

        $this->assertSame(
            0,
            Activity::query()->whereNull('task_id')->where('space_id', $this->spaceId)->count(),
            "a purged board left its own history behind"
        );
    }

    /**
     * ⚠️ BOARD ROWS AGE LIKE ANY OTHER, INCLUDING THE GRANTS. That is a real
     * consequence of the one-year window and is stated here so a later reader
     * arguing for a longer window for access facts finds the decision rather
     * than a surprise.
     */
    public function test_an_old_grant_is_forgotten_with_everything_else(): void
    {
        $grant = $this->recorder->spaceMember($this->spaceId, $this->ownerId, $this->ownerId, 'Owner', 'editor', true);
        $this->age($grant, 400);

        $this->purge->purgeEvents(365);

        $this->assertNull(Activity::find((int) $grant->id));
    }

    /**
     * ⚠️ A BATCH THAT REMOVES NOTHING ENDS THE RUN. The rows were selected a
     * statement earlier, so zero deleted means somebody else took them or
     * something is refusing the delete — and re-selecting the same window
     * forever is a weekly job that pegs a CPU while `withoutOverlapping()`
     * suppresses every later run.
     */
    public function test_a_batch_that_deletes_nothing_stops_the_run(): void
    {
        $this->age($this->recorder->completed($this->task, $this->ownerId), 400);

        // A trigger-free way to make the delete a no-op: take the rows out from
        // under the sweep between its select and its delete is not reachable
        // from here, so this asserts the guard's own arithmetic instead — a run
        // whose window is empty returns at once rather than looping.
        $this->purge->purgeEvents(365);

        $result = $this->purge->purgeEvents(365);

        $this->assertSame(0, $result['deleted']);
        $this->assertFalse($result['more']);
    }

    /**
     * @param Activity $event
     * @param int $days
     * @return void
     */
    private function age(Activity $event, int $days): void
    {
        DB::table('activity')
            ->where('id', (int) $event->id)
            ->update(['created_at' => Carbon::now()->subDays($days)->format('Y-m-d H:i:s')]);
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
     * @return int
     */
    private function admin(string $name): int
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $id;
    }
}
