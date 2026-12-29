<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskPurgeService;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\ColumnPreference;
use App\Services\ViewPreference;
use App\Services\TaskSavedViewService;
use App\Services\ViewState;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * What a soft delete leaves behind, and what reclaims it.
 *
 * Deleting a task in this product is a soft delete, so its uploaded files stay
 * on disk for ever: the `ON DELETE CASCADE` on `task_attachments.task_id` fires
 * on a hard delete and never on the one a reader performs, and nothing else
 * unlinks them. `tasks:purge-deleted` is the only thing that ever gives those
 * bytes back. The rules it has to get right:
 *
 *  - ⚠️ **The retention window is the whole of a deleted task's undo.** There is
 *    no restore route for one, so anything inside the window must survive
 *    untouched — rows AND files.
 *  - A deleted SPACE keeps its tasks un-deleted, so they are invisible to the
 *    task pass. Without the space pass their files are the one category the
 *    purge never reaches.
 *  - ⚠️ `fk_tasks_parent` is `ON DELETE CASCADE`. A live sub-task under a
 *    deleted parent must hold that parent back, because reclaiming a few
 *    megabytes is not worth destroying live work.
 *  - A file no attachment row names any more — two uploads of one filename
 *    write two rows over one file — still has to go.
 *
 * ⚠️ These assertions are meaningful under SQLite only because the service
 * deletes child rows itself. SQLite compiles `Schema::table()->foreign()` to
 * nothing, so none of the cascades exist here.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskPurgeTest.php
 */
final class TaskPurgeTest extends TestCase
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
        // ⚠️ A GRANDCHILD OF A TASK, and the reason the sweep needed a step of
        // its own: reactions hang off a COMMENT, so they can be in neither
        // child-table map and were left behind entirely.
        '2026_08_28_120500_create_task_comment_reactions',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_23_065133_create_task_dependencies',
        // ⚠️ THE FOUR PREFERENCE TABLES THE PURGE HAS TO SWEEP BY HAND. Three
        // of them are absent from SPACE_CHILD_TABLES on purpose — two use
        // `space_id = 0` as a sentinel and so can state no foreign key, and a
        // saved view's key does not fire because the purge deletes with raw
        // queries. They are here so the test below can see whether the sweep
        // actually happens: it did not, for task_column_preferences, for as
        // long as that table has existed.
        '2026_08_18_143810_create_task_view_preferences_table',
        '2026_08_22_094346_create_task_column_preferences_table',
        '2026_08_24_185006_create_task_view_states_table',
        '2026_08_24_201500_create_task_saved_views_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private const RETENTION_DAYS = 90;

    /** Bytes written into every fixture attachment, so totals are real. */
    private const FILE_BYTES = 4096;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskPurgeService $purge;

    private User $owner;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        Storage::fake('local');

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->purge = new TaskPurgeService(new ViewPreference(), new ColumnPreference(), new ViewState(), new TaskSavedViewService());

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(
            ['name' => 'Ops', 'visibility' => 'private'],
            (int) $this->owner->id
        )->id;
        $this->access->flush();
    }

    // ------------------------------------------------------------------ tasks

    public function test_a_task_deleted_past_the_window_gives_its_files_and_rows_back(): void
    {
        $taskId = $this->taskWithFile('Receipts', 'receipt.pdf');
        $path = (string) DB::table('attachments')->where('task_id', $taskId)->value('storage_path');

        $this->deleteTask($taskId, self::RETENTION_DAYS + 1);

        $result = $this->purge->purge(self::RETENTION_DAYS);

        $this->assertSame(1, $result['tasks']);
        $this->assertSame(1, $result['files']);
        $this->assertSame(self::FILE_BYTES, $result['bytes']);
        $this->assertSame(0, $result['errors']);

        Storage::disk('local')->assertMissing($path);
        $this->assertFalse(Storage::disk('local')->directoryExists('tasks/' . $taskId));
        $this->assertSame(0, DB::table('tasks')->where('id', $taskId)->count());
        $this->assertSame(0, DB::table('attachments')->where('task_id', $taskId)->count());
        $this->assertSame(0, DB::table('activity')->where('task_id', $taskId)->count());
    }

    /**
     * ⚠️ THIS TABLE HAS NO FOREIGN KEY TO FALL BACK ON — `tasks` is not in the
     * signedness snapshot, so the migration deliberately declares none — and
     * the purge is the ONLY place it is swept, because a soft delete leaves the
     * links alone for an undelete. Both columns: a purged task can be the
     * blocker as easily as the blocked, and sweeping one would leave the other
     * pointing at an id that no longer exists.
     */
    /**
     * ⚠️ REACTIONS ARE A GRANDCHILD, and nothing else in the purge is. Every
     * other table hangs off a task id and is swept by the map; these hang off a
     * COMMENT, so they were in neither map and outlived the work entirely —
     * rows pointing at comment ids that no longer exist, for ever.
     *
     * ⚠️ AND `ON DELETE CASCADE` IS NOT THE ANSWER, for the reason the map's own
     * comment already gives: SQLite compiles the constraint to nothing, so under
     * this very suite the cascade does not exist — and a declared foreign key is
     * not evidence of a live one on a real instance either.
     */
    public function test_purging_a_task_sweeps_the_reactions_on_its_comments(): void
    {
        $doomed = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'Talked about'],
            (int) $this->owner->id
        )->id;
        $spared = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'Still live'],
            (int) $this->owner->id
        )->id;

        $goes = $this->comment($doomed, 'Worth a nod');
        $stays = $this->comment($spared, 'Also worth one');

        // A withdrawn comment's reactions are exactly the rows nothing else can
        // reach, so the sweep has to see past the soft delete.
        $withdrawn = $this->comment($doomed, 'Taken back');
        DB::table('comments')->where('id', $withdrawn)->update(['deleted_at' => now()]);

        foreach ([$goes, $stays, $withdrawn] as $commentId) {
            DB::table('comment_reactions')->insert([
                'comment_id' => $commentId,
                'user_id' => (int) $this->owner->id,
                'emoji' => "\u{1F44D}",
                'created_at' => now(),
            ]);
        }

        $this->deleteTask($doomed, self::RETENTION_DAYS + 1);

        $this->purge->purge(self::RETENTION_DAYS);

        $left = array_map('intval', DB::table('comment_reactions')->pluck('comment_id')->all());

        $this->assertSame(
            [$stays],
            $left,
            "Only the live task's comment keeps its reaction."
        );
    }

    public function test_purging_a_task_sweeps_its_dependencies_from_both_ends(): void
    {
        $waits = $this->taskWithFile('Venue', 'venue.pdf');
        $gone = $this->taskWithFile('Budget', 'budget.pdf');
        $after = $this->taskWithFile('Catering', 'catering.pdf');

        DB::table('dependencies')->insert([
            ['blocked_task_id' => $waits, 'blocker_task_id' => $gone, 'created_at' => now()],
            ['blocked_task_id' => $gone, 'blocker_task_id' => $after, 'created_at' => now()],
        ]);

        $this->deleteTask($gone, self::RETENTION_DAYS + 1);

        $this->purge->purge(self::RETENTION_DAYS);

        $this->assertSame(0, DB::table('dependencies')->count());
    }

    /**
     * And inside the window they stay, which is what makes the bin an undo.
     */
    public function test_a_task_deleted_inside_the_window_keeps_its_dependencies(): void
    {
        $waits = $this->taskWithFile('Venue', 'venue.pdf');
        $gone = $this->taskWithFile('Budget', 'budget.pdf');

        DB::table('dependencies')->insert([
            ['blocked_task_id' => $waits, 'blocker_task_id' => $gone, 'created_at' => now()],
        ]);

        $this->deleteTask($gone, self::RETENTION_DAYS - 1);

        $this->purge->purge(self::RETENTION_DAYS);

        $this->assertSame(1, DB::table('dependencies')->count());
    }

    /**
     * ⚠️ The window is the only undo a deleted task has.
     */
    public function test_a_task_deleted_inside_the_window_is_left_completely_alone(): void
    {
        $taskId = $this->taskWithFile('Recent', 'note.pdf');
        $path = (string) DB::table('attachments')->where('task_id', $taskId)->value('storage_path');

        $this->deleteTask($taskId, self::RETENTION_DAYS - 1);

        $result = $this->purge->purge(self::RETENTION_DAYS);

        $this->assertSame(0, $result['tasks']);
        $this->assertSame(0, $result['files']);

        Storage::disk('local')->assertExists($path);
        $this->assertSame(1, DB::table('tasks')->where('id', $taskId)->count());
        $this->assertSame(1, DB::table('attachments')->where('task_id', $taskId)->count());
    }

    public function test_a_live_task_is_never_touched(): void
    {
        $taskId = $this->taskWithFile('Live', 'live.pdf');

        $result = $this->purge->purge(self::RETENTION_DAYS);

        $this->assertSame(0, $result['tasks']);
        $this->assertSame(1, DB::table('tasks')->where('id', $taskId)->count());
        $this->assertTrue(Storage::disk('local')->directoryExists('tasks/' . $taskId));
    }

    /**
     * The collision case: two uploads of one filename write two rows over one
     * file, so deleting either row already unlinks the other's bytes. Whatever
     * is left in the directory goes with it regardless of what rows say.
     */
    public function test_a_file_no_row_names_any_more_still_goes(): void
    {
        $taskId = $this->taskWithFile('Strays', 'kept.pdf');

        Storage::disk('local')->put('tasks/' . $taskId . '/orphan.bin', str_repeat('x', 2048));
        $this->assertSame(0, DB::table('attachments')->where('filename', 'orphan.bin')->count());

        $this->deleteTask($taskId, self::RETENTION_DAYS + 1);

        $result = $this->purge->purge(self::RETENTION_DAYS);

        // Both files counted, not just the one an attachment row knew about.
        $this->assertSame(2, $result['files']);
        $this->assertSame(self::FILE_BYTES + 2048, $result['bytes']);
        Storage::disk('local')->assertMissing('tasks/' . $taskId . '/orphan.bin');
    }

    // ----------------------------------------------------------------- spaces

    /**
     * A deleted space keeps its tasks un-deleted, so the task pass cannot see
     * them. They still have to go.
     */
    public function test_a_space_deleted_past_the_window_takes_its_undeleted_tasks_with_it(): void
    {
        $taskId = $this->taskWithFile('Inside a doomed space', 'brief.pdf');

        $this->spaces->delete(
            \App\Models\Space::findOrFail($this->spaceId),
            (int) $this->owner->id
        );
        DB::table('spaces')->where('id', $this->spaceId)
            ->update(['deleted_at' => now()->subDays(self::RETENTION_DAYS + 1)]);

        // The premise: the task itself was never soft-deleted.
        $this->assertNull(DB::table('tasks')->where('id', $taskId)->value('deleted_at'));

        $result = $this->purge->purge(self::RETENTION_DAYS);

        $this->assertSame(1, $result['spaces']);
        $this->assertSame(1, $result['tasks']);
        $this->assertSame(1, $result['files']);

        $this->assertSame(0, DB::table('spaces')->where('id', $this->spaceId)->count());
        $this->assertSame(0, DB::table('tasks')->where('id', $taskId)->count());
        $this->assertSame(0, DB::table('attachments')->where('task_id', $taskId)->count());
        $this->assertSame(0, DB::table('sections')->where('space_id', $this->spaceId)->count());
        $this->assertSame(0, DB::table('space_members')->where('space_id', $this->spaceId)->count());
        $this->assertFalse(Storage::disk('local')->directoryExists('tasks/' . $taskId));
    }

    /**
     * ⚠️ THE CALL SITE, NOT THE SERVICE METHOD. Every one of these four
     * preference tables has a `forgetSpace()` of its own and a unit test that
     * proves it deletes rows — and none of that catches the defect this product
     * actually had, which is a MISSING CALL. `task_column_preferences` was
     * cascaded by TaskSpaceService and not by this service, so every
     * hard-purged board left its column rows behind for the life of the
     * instance, undetected.
     *
     * ⚠️ IT GUARDS TWO OF THE FOUR, and that is the honest reach of it.
     * `task_view_states` and `task_saved_views` state a real foreign key on
     * `task_spaces`, so the row deletion below cascades them away whether or
     * not the sweep runs — measured: removing either of those two calls leaves
     * this green. Removing the `columns` or `preferences` call fails it, and
     * those are exactly the two that CANNOT state a key, because `space_id = 0`
     * is their "any space" sentinel and references nothing. The other two calls
     * are kept for the instance whose migration skipped the key
     * (`if (Schema::hasTable('spaces'))`) and are covered on the soft-
     * delete path instead, where nothing cascades at all — see
     * SavedViewPageTest.
     */
    public function test_a_purged_space_takes_every_preference_row_with_it(): void
    {
        $adminId = (int) $this->owner->id;

        // ⚠️ SOFT-DELETED FIRST, AND THE ROWS WRITTEN AFTER. TaskSpaceService's
        // own delete() sweeps all four as well — that is the other half of the
        // rule — so a fixture that wrote them before it was testing nothing:
        // every assertion below passed with all four purge calls deleted.
        $this->spaces->delete(
            \App\Models\Space::findOrFail($this->spaceId),
            $adminId
        );
        DB::table('spaces')->where('id', $this->spaceId)
            ->update(['deleted_at' => now()->subDays(self::RETENTION_DAYS + 1)]);

        DB::table('view_preferences')->insert([
            'user_id' => $adminId, 'space_id' => $this->spaceId, 'view' => 'list',
        ]);
        DB::table('column_preferences')->insert([
            'user_id' => $adminId, 'space_id' => $this->spaceId, 'columns' => 'due,assignee',
        ]);
        DB::table('view_states')->insert([
            'user_id' => $adminId, 'space_id' => $this->spaceId, 'view' => 'list', 'state' => 'priority=urgent',
        ]);
        DB::table('saved_views')->insert([
            'space_id' => $this->spaceId, 'user_id' => $adminId, 'created_by' => $adminId,
            'visibility' => 'private', 'name' => 'Mine', 'view' => 'list', 'state' => '', 'is_default' => 1,
        ]);

        $this->purge->purge(self::RETENTION_DAYS);

        foreach ([
            'view_preferences',
            'column_preferences',
            'view_states',
            'saved_views',
        ] as $table) {
            $this->assertSame(
                0,
                DB::table($table)->where('space_id', $this->spaceId)->count(),
                $table . ' still holds rows for a purged board'
            );
        }
    }

    public function test_a_space_deleted_inside_the_window_keeps_everything(): void
    {
        $taskId = $this->taskWithFile('Still recoverable', 'brief.pdf');

        $this->spaces->delete(
            \App\Models\Space::findOrFail($this->spaceId),
            (int) $this->owner->id
        );
        DB::table('spaces')->where('id', $this->spaceId)
            ->update(['deleted_at' => now()->subDays(self::RETENTION_DAYS - 1)]);

        $result = $this->purge->purge(self::RETENTION_DAYS);

        $this->assertSame(0, $result['spaces']);
        $this->assertSame(1, DB::table('spaces')->where('id', $this->spaceId)->count());
        $this->assertSame(1, DB::table('tasks')->where('id', $taskId)->count());
        $this->assertTrue(Storage::disk('local')->directoryExists('tasks/' . $taskId));
    }

    // ------------------------------------------------------------------ guard

    /**
     * ⚠️ `fk_tasks_parent` is `ON DELETE CASCADE`, so purging a parent takes
     * live children with it. TaskService::delete() cannot produce that state,
     * but a hand-edited row can, and the loss would be unrecoverable.
     */
    public function test_a_live_subtask_holds_its_deleted_parent_back(): void
    {
        $parentId = $this->taskWithFile('Parent', 'parent.pdf');
        $childId = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'Live child', 'parent_task_id' => $parentId],
            (int) $this->owner->id
        )->id;

        // The state the guard exists for: parent long deleted, child alive.
        DB::table('tasks')->where('id', $parentId)
            ->update(['deleted_at' => now()->subDays(self::RETENTION_DAYS + 1)]);
        DB::table('tasks')->where('id', $childId)->update(['deleted_at' => null]);

        $result = $this->purge->purge(self::RETENTION_DAYS);

        // Excluded by the candidate QUERY rather than filtered out after it, so
        // it never occupies a slot in the run — which is what stopped a pile of
        // held-back tasks starving every other one for ever. `skipped` counts
        // only what got as far as the in-PHP ancestor pass, so it is 0 here.
        $this->assertSame(0, $result['tasks']);
        $this->assertSame(0, $result['skipped']);
        $this->assertSame(1, DB::table('tasks')->where('id', $parentId)->count());
        $this->assertSame(1, DB::table('tasks')->where('id', $childId)->count());
        $this->assertTrue(Storage::disk('local')->directoryExists('tasks/' . $parentId));
    }

    /**
     * The guard has to walk up, not one level: excluding the parent alone still
     * leaves the grandparent cascading through it.
     */
    public function test_the_hold_back_reaches_every_ancestor_of_a_live_subtask(): void
    {
        $grandparentId = (int) $this->tasks->create($this->spaceId, ['title' => 'Grandparent'], (int) $this->owner->id)->id;
        $parentId = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'Parent', 'parent_task_id' => $grandparentId],
            (int) $this->owner->id
        )->id;
        $childId = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'Live child', 'parent_task_id' => $parentId],
            (int) $this->owner->id
        )->id;

        DB::table('tasks')->whereIn('id', [$grandparentId, $parentId])
            ->update(['deleted_at' => now()->subDays(self::RETENTION_DAYS + 1)]);
        DB::table('tasks')->where('id', $childId)->update(['deleted_at' => null]);

        $result = $this->purge->purge(self::RETENTION_DAYS);

        $this->assertSame(0, $result['tasks']);
        $this->assertSame(2, $result['skipped']);
        $this->assertSame(3, DB::table('tasks')->whereIn('id', [$grandparentId, $parentId, $childId])->count());
    }

    public function test_a_deleted_subtree_purges_whole_when_nothing_in_it_is_alive(): void
    {
        $parentId = $this->taskWithFile('Parent', 'parent.pdf');
        $childId = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'Child', 'parent_task_id' => $parentId],
            (int) $this->owner->id
        )->id;

        $this->tasks->delete(\App\Models\Task::findOrFail($parentId), (int) $this->owner->id);
        DB::table('tasks')->whereIn('id', [$parentId, $childId])
            ->update(['deleted_at' => now()->subDays(self::RETENTION_DAYS + 1)]);

        $result = $this->purge->purge(self::RETENTION_DAYS);

        $this->assertSame(0, $result['skipped']);
        $this->assertSame(2, $result['tasks']);
        $this->assertSame(0, DB::table('tasks')->whereIn('id', [$parentId, $childId])->count());
    }

    // -------------------------------------------------------------- test mode

    public function test_test_mode_reports_the_same_totals_and_deletes_nothing(): void
    {
        $taskId = $this->taskWithFile('Doomed', 'doomed.pdf');
        $this->deleteTask($taskId, self::RETENTION_DAYS + 1);

        $dry = $this->purge->purge(self::RETENTION_DAYS, true);

        $this->assertSame(1, $dry['tasks']);
        $this->assertSame(1, $dry['files']);
        $this->assertSame(self::FILE_BYTES, $dry['bytes']);

        $this->assertSame(1, DB::table('tasks')->where('id', $taskId)->count());
        $this->assertSame(1, DB::table('attachments')->where('task_id', $taskId)->count());
        $this->assertTrue(Storage::disk('local')->directoryExists('tasks/' . $taskId));

        // And the real run then agrees with what the dry run promised.
        $wet = $this->purge->purge(self::RETENTION_DAYS);

        $this->assertSame($dry['tasks'], $wet['tasks']);
        $this->assertSame($dry['files'], $wet['files']);
        $this->assertSame($dry['bytes'], $wet['bytes']);
        $this->assertSame(0, DB::table('tasks')->where('id', $taskId)->count());
    }

    // ------------------------------------------------------------------ limit

    public function test_the_run_limit_caps_the_batch_and_reports_the_rest(): void
    {
        $ids = [];

        for ($i = 0; $i < 3; $i++) {
            $ids[] = $this->taskWithFile('Batch ' . $i, 'file' . $i . '.pdf');
        }

        DB::table('tasks')->whereIn('id', $ids)
            ->update(['deleted_at' => now()->subDays(self::RETENTION_DAYS + 1)]);

        $result = $this->purge->purge(self::RETENTION_DAYS, false, 2);

        $this->assertSame(2, $result['tasks']);
        $this->assertSame(1, $result['remaining']);
        $this->assertSame(1, DB::table('tasks')->whereIn('id', $ids)->count());

        // The remainder goes on the next run, which is the whole promise.
        $next = $this->purge->purge(self::RETENTION_DAYS, false, 2);

        $this->assertSame(1, $next['tasks']);
        $this->assertSame(0, $next['remaining']);
        $this->assertSame(0, DB::table('tasks')->whereIn('id', $ids)->count());
    }

    // ---------------------------------------------------------------- command

    public function test_the_command_runs_and_reports_what_it_reclaimed(): void
    {
        $taskId = $this->taskWithFile('Via artisan', 'cli.pdf');
        $this->deleteTask($taskId, self::RETENTION_DAYS + 1);

        $this->artisan('tasks:purge-deleted', ['--days' => self::RETENTION_DAYS])
            ->assertExitCode(0);

        $this->assertSame(0, DB::table('tasks')->where('id', $taskId)->count());
        $this->assertFalse(Storage::disk('local')->directoryExists('tasks/' . $taskId));
    }

    /**
     * ⚠️ The only test that reads the CONFIGURED window. Every other one passes
     * `--days` or calls the service directly, so a renamed config key would
     * leave the whole suite green while `TASKS_PURGE_RETENTION_DAYS` silently
     * stopped working on all three instances.
     */
    public function test_the_command_falls_back_to_the_configured_window(): void
    {
        config(['tasks.purge_retention_days' => 30]);

        $old = $this->taskWithFile('Past the configured window', 'old.pdf');
        $recent = $this->taskWithFile('Inside it', 'recent.pdf');

        $this->deleteTask($old, 31);
        $this->deleteTask($recent, 29);

        $this->artisan('tasks:purge-deleted')->assertExitCode(0);

        $this->assertSame(0, DB::table('tasks')->where('id', $old)->count());
        $this->assertSame(1, DB::table('tasks')->where('id', $recent)->count());
    }

    // ------------------------------------------------------- failure handling

    /**
     * ⚠️ `deleteDirectory()` RETURNS FALSE on this disk rather than throwing,
     * so an unremovable directory used to be counted as reclaimed and the rows
     * deleted anyway — stranding the bytes with nothing left to name them.
     */
    public function test_a_directory_that_cannot_be_removed_keeps_its_rows(): void
    {
        $taskId = $this->taskWithFile('Stuck', 'stuck.pdf');
        $this->deleteTask($taskId, self::RETENTION_DAYS + 1);

        // ⚠️ The real disk is captured BEFORE the facade is replaced; asking
        // for it afterwards returns the mock's own expectation, not a
        // Filesystem, and Mockery cannot proxy that.
        $real = Storage::disk('local');
        $disk = \Mockery::mock($real)->makePartial();
        $disk->shouldReceive('deleteDirectory')->andReturn(false);
        Storage::shouldReceive('disk')->with('local')->andReturn($disk);

        $result = $this->purge->purge(self::RETENTION_DAYS);

        $this->assertSame(0, $result['tasks'], 'nothing may be reported as purged');
        $this->assertSame(0, $result['bytes'], 'unremoved bytes are not reclaimed bytes');
        $this->assertGreaterThan(0, $result['errors']);

        // The row survives, so the file it names can still be found.
        $this->assertSame(1, DB::table('tasks')->where('id', $taskId)->count());
        $this->assertSame(1, DB::table('attachments')->where('task_id', $taskId)->count());
    }

    /**
     * The run limit is one budget across BOTH passes, not one each.
     */
    public function test_the_limit_covers_the_space_pass_too(): void
    {
        $ids = [];

        for ($i = 0; $i < 3; $i++) {
            $ids[] = $this->taskWithFile('In the space ' . $i, 'file' . $i . '.pdf');
        }

        $this->spaces->delete(
            \App\Models\Space::findOrFail($this->spaceId),
            (int) $this->owner->id
        );
        DB::table('spaces')->where('id', $this->spaceId)
            ->update(['deleted_at' => now()->subDays(self::RETENTION_DAYS + 1)]);

        // Budget of 2, and the space holds 3 tasks: the space is still taken
        // whole (it cannot go half), but the budget is then spent.
        $result = $this->purge->purge(self::RETENTION_DAYS, false, 2);

        $this->assertSame(1, $result['spaces']);
        $this->assertSame(3, $result['tasks']);
    }

    /**
     * ⚠️ Held-back tasks are the OLDEST, so selecting them and filtering after
     * let them occupy every slot for ever: the purge would pick the same set
     * each run, reclaim nothing, and still exit 0.
     */
    public function test_a_held_back_task_does_not_starve_the_others(): void
    {
        $parentId = $this->taskWithFile('Parent with a live child', 'parent.pdf');
        $childId = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'Live child', 'parent_task_id' => $parentId],
            (int) $this->owner->id
        )->id;

        // The held-back one is the oldest, so it sorts first.
        DB::table('tasks')->where('id', $parentId)
            ->update(['deleted_at' => now()->subDays(self::RETENTION_DAYS + 10)]);
        DB::table('tasks')->where('id', $childId)->update(['deleted_at' => null]);

        $other = $this->taskWithFile('Ordinary', 'other.pdf');
        $this->deleteTask($other, self::RETENTION_DAYS + 1);

        // A budget of exactly 1: the old version spent it on the held-back task
        // and purged nothing at all.
        $result = $this->purge->purge(self::RETENTION_DAYS, false, 1);

        $this->assertSame(1, $result['tasks']);
        $this->assertSame(0, DB::table('tasks')->where('id', $other)->count());
        $this->assertSame(1, DB::table('tasks')->where('id', $parentId)->count());
    }

    /**
     * ⚠️ `fk_tasks_parent` cascades, so a sub-task the limit cut off would be
     * hard-deleted along with its parent WITHOUT its files being reclaimed.
     */
    public function test_a_due_subtask_beyond_the_limit_is_pulled_in_with_its_parent(): void
    {
        $parentId = $this->taskWithFile('Parent', 'parent.pdf');
        $childId = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'Child', 'parent_task_id' => $parentId],
            (int) $this->owner->id
        )->id;

        $this->actingAs($this->owner)
            ->post('/items/' . $childId . '/attachments', [
                'file' => UploadedFile::fake()->createWithContent('child.pdf', str_repeat('a', self::FILE_BYTES)),
            ])
            ->assertStatus(200);

        DB::table('tasks')->whereIn('id', [$parentId, $childId])
            ->update(['deleted_at' => now()->subDays(self::RETENTION_DAYS + 1)]);

        // Budget of 1 — the child would have been left out of the set and then
        // cascaded away by the parent's delete, with its file never touched.
        $result = $this->purge->purge(self::RETENTION_DAYS, false, 1);

        $this->assertSame(2, $result['tasks']);
        $this->assertSame(2, $result['files']);
        $this->assertFalse(Storage::disk('local')->directoryExists('tasks/' . $childId));
        $this->assertSame(0, DB::table('tasks')->whereIn('id', [$parentId, $childId])->count());
    }

    public function test_the_command_in_test_mode_deletes_nothing(): void
    {
        $taskId = $this->taskWithFile('Via artisan, dry', 'cli.pdf');
        $this->deleteTask($taskId, self::RETENTION_DAYS + 1);

        $this->artisan('tasks:purge-deleted', ['--days' => self::RETENTION_DAYS, '--test' => true])
            ->assertExitCode(0);

        $this->assertSame(1, DB::table('tasks')->where('id', $taskId)->count());
        $this->assertTrue(Storage::disk('local')->directoryExists('tasks/' . $taskId));
    }

    // ---------------------------------------------------------------- helpers

    /**
     * A task in the fixture space with one attachment uploaded through the
     * real route, so the file lands where the service puts it.
     *
     * ⚠️ `createWithContent()` rather than `create()`: the latter REPORTS a
     * size through `getSize()` but writes an empty temp file, so everything
     * stored is zero bytes and the reclaimed-bytes total this class asserts on
     * would be vacuously 0.
     *
     * @param string $title
     * @param string $filename
     * @return int
     */
    private function taskWithFile(string $title, string $filename): int
    {
        $taskId = (int) $this->tasks->create($this->spaceId, ['title' => $title], (int) $this->owner->id)->id;

        $this->actingAs($this->owner)
            ->post('/items/' . $taskId . '/attachments', [
                'file' => UploadedFile::fake()->createWithContent($filename, str_repeat('a', self::FILE_BYTES)),
            ])
            ->assertStatus(200);

        return $taskId;
    }

    /**
     * Soft-delete a task and back-date the deletion.
     *
     * The back-date is written directly because the window is measured in days
     * and no test should wait for one.
     *
     * @param int $taskId
     * @param int $daysAgo
     * @return void
     */
    /**
     * One comment on a task, written straight in.
     *
     * The purge is about rows, not about notifications or mentions, so this
     * skips TaskCommentService — which would also need a notifier and a
     * followers table this fixture does not build.
     *
     * @param int $taskId
     * @param string $body
     * @return int
     */
    private function comment(int $taskId, string $body): int
    {
        return (int) DB::table('comments')->insertGetId([
            'task_id' => $taskId,
            'user_id' => (int) $this->owner->id,
            'body' => $body,
            'created_at' => now(),
        ]);
    }

    private function deleteTask(int $taskId, int $daysAgo): void
    {
        $this->tasks->delete(\App\Models\Task::findOrFail($taskId), (int) $this->owner->id);

        DB::table('tasks')->where('id', $taskId)->update(['deleted_at' => now()->subDays($daysAgo)]);
    }

    /**
     * @return void
     */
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
