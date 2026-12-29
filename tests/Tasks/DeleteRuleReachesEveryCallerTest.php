<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Services\TaskAccessService;
use App\Services\TaskBulkService;
use App\Services\TaskNoteService;
use App\Services\TaskService;
use App\Services\TaskSpaceLinkService;
use App\Services\TaskSpaceService;
use App\Services\TaskNotifier;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * "A sub-task on a board of its own outlives the delete" is a property of
 * DELETING A TASK, not of the delete button — so every caller of
 * TaskService::delete() inherits it, including two that were written years
 * before the rule existed and were never asked whether they wanted it.
 *
 * ⚠️ THAT IS THE POINT OF THIS FILE. The rule arrived inside delete() and
 * reached convert-to-note and bulk delete on the way past, silently: no comment
 * at either call site, nothing on either timeline, no test. A behaviour that
 * spreads by being in a shared method and is pinned nowhere is one a future
 * reader will "fix" by moving the call, and a card will vanish off somebody's
 * board for it.
 *
 * It is also the right answer in both places, which is why it is pinned rather
 * than switched off: the sub-task is drawn on a board that never had anything
 * to do with the task being converted or bulk-deleted, somebody linked it there
 * deliberately, and neither act is a reason to take their card away.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/DeleteRuleReachesEveryCallerTest.php
 */
final class DeleteRuleReachesEveryCallerTest extends TestCase
{
    use BuildsTaskSchema;

    /**
     * ⚠️ NOT ADDED TO THE SHARED TRAIT. Only this suite converts a task to a
     * note, and four other suites would pay for four more migrations to build
     * tables they never read.
     */
    private const NOTE_MIGRATIONS = [
        '2026_08_23_170000_create_task_notes',
        '2026_08_23_170500_backfill_task_note_mention_notification_preference',
        '2026_08_23_183000_add_folders_and_pins_to_task_notes',
        '2026_08_23_210000_add_order_to_task_notes',
        // ⚠️ THE RANK COLUMNS, BECAUSE THE SERVICE DUAL-WRITES THEM. Phase 3
        // stage 2: TaskNoteService writes a `rank` beside every `position` it
        // touches — unconditionally, unlike `client_token` — so a fixture that
        // reaches ANY note or folder write needs all three of these or the
        // insert fails on a column the table does not have. The third one is
        // the follow-up index: a note's rank turned out to be scoped to its
        // shelf, so `(space_id, rank)` became `(space_id, folder_id, rank)`.
        '2026_08_31_162250_add_rank_to_task_notes',
        '2026_08_31_162251_add_rank_to_task_note_folders',
        '2026_08_31_170000_reindex_task_notes_rank_by_folder',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — the loop runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskSpaceLinkService $links;

    private User $owner;

    private int $home = 0;
    private int $far = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();
        // ⚠️ THE RENAME RUNS LAST BY CONSTRUCTION, not by array position — a
        // migration appended to the list would otherwise land after it and
        // build a column this fixture never renames.
        foreach (self::NOTE_MIGRATIONS as $migration) {
            if ($migration === '2026_09_01_092000_rename_task_admin_columns_to_user') {
                continue;
            }

        }


        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = app(TaskService::class);
        $this->links = app(TaskSpaceLinkService::class);

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->home = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->far = (int) $this->spaces->create(['name' => 'Comms'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    // ------------------------------------------------------ convert to note

    public function test_converting_a_task_to_a_note_leaves_an_independent_sub_task_standing(): void
    {
        [$parent, $child, $ordinary] = $this->branchWithOneOnItsOwnBoard();

        app(TaskNoteService::class)->fromTask(Task::findOrFail($parent), (int) $this->owner->id);

        $this->assertNotNull(Task::withTrashed()->findOrFail($parent)->deleted_at, 'the converted task stayed');
        $this->assertNull(
            Task::withTrashed()->findOrFail($child)->deleted_at,
            'a sub-task on a board of its own went to the bin with a conversion nobody told its board about'
        );
        $this->assertNotNull(
            Task::withTrashed()->findOrFail($ordinary)->deleted_at,
            'an ordinary sub-task must still go with the task it only described'
        );
    }

    public function test_the_kept_sub_task_is_re_homed_onto_the_board_that_kept_it(): void
    {
        [$parent, $child] = $this->branchWithOneOnItsOwnBoard();

        app(TaskNoteService::class)->fromTask(Task::findOrFail($parent), (int) $this->owner->id);

        $kept = Task::findOrFail($child);

        $this->assertNull($kept->parent_task_id, 'it kept a pointer at a task that no longer exists');
        $this->assertSame($this->far, (int) $kept->space_id);
    }

    // ------------------------------------------------------------ bulk delete

    public function test_a_bulk_delete_leaves_an_independent_sub_task_standing(): void
    {
        [$parent, $child, $ordinary] = $this->branchWithOneOnItsOwnBoard();

        app(TaskBulkService::class)->apply([$parent], TaskBulkService::DELETE, [], (int) $this->owner->id);

        $this->assertNotNull(Task::withTrashed()->findOrFail($parent)->deleted_at);
        $this->assertNull(Task::withTrashed()->findOrFail($child)->deleted_at);
        $this->assertNotNull(Task::withTrashed()->findOrFail($ordinary)->deleted_at);
    }

    /**
     * ⚠️ AND TICKING BOTH STILL DELETES BOTH. The kept child is absent from
     * delete()'s returned descendants — it was not deleted — so it is not
     * marked as already gone and its own row in the batch still runs. A reader
     * who selected it meant it.
     */
    public function test_a_bulk_delete_that_names_the_sub_task_too_takes_it(): void
    {
        [$parent, $child] = $this->branchWithOneOnItsOwnBoard();

        app(TaskBulkService::class)->apply([$parent, $child], TaskBulkService::DELETE, [], (int) $this->owner->id);

        $this->assertNotNull(Task::withTrashed()->findOrFail($parent)->deleted_at);
        $this->assertNotNull(
            Task::withTrashed()->findOrFail($child)->deleted_at,
            'a sub-task the reader ticked themselves was spared by a rule meant for ones they were never shown'
        );
    }

    // ------------------------------------------------------------------ setup

    /**
     * A parent with two sub-tasks: one linked to a second board in its own
     * right, one ordinary.
     *
     * @return array<int, int> [parent, independent child, ordinary child]
     */
    private function branchWithOneOnItsOwnBoard(): array
    {
        $actor = (int) $this->owner->id;

        $parent = (int) $this->tasks->create($this->home, ['title' => 'Run the gala'], $actor)->id;
        $child = (int) $this->tasks->create(
            $this->home,
            ['title' => 'Book the venue', 'parent_task_id' => $parent],
            $actor
        )->id;
        $ordinary = (int) $this->tasks->create(
            $this->home,
            ['title' => 'Print the badges', 'parent_task_id' => $parent],
            $actor
        )->id;

        // Only the sub-task, and onto a board its parent is not on: the one
        // listing that can only have come from somebody choosing it.
        $this->links->link(Task::findOrFail($child), $this->far, null, $actor, true);
        $this->access->flush();

        return [$parent, $child, $ordinary];
    }
}
