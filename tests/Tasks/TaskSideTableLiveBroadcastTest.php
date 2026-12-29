<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Task;
use App\Models\TimeEntry;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceLinkService;
use App\Services\TaskSpaceService;
use App\Services\TaskTimeService;
use Illuminate\Support\Facades\DB;
use Tests\Tasks\Concerns\RecordsLiveTouches;
use Tests\TestCase;

/**
 * The other three tables that hang off a task and are drawn beside it.
 *
 * ⚠️ THE COMMENT AND ATTACHMENT FIXES WERE TWO OF FIVE. The live channel is fed
 * by `Task` model events alone, so anything written to a SIDE table is silent
 * unless its writer says so — and three more were:
 *
 *  - **followers**, written with `DB::table()->updateOrInsert()`, which fires
 *    no model event of any kind.
 *  - **task_labels**, written with a pivot `sync()`. A pivot write is not a
 *    `Task::updated`, and neither `Task` nor `Label` declares `$touches`, so
 *    the parent row is never saved either.
 *  - **time_entries**, an Eloquent model on its own table, so `Task`'s events
 *    never fire.
 *
 * All three are drawn in the drawer — the follow button, the label row, the
 * time list and its total — so a colleague adding a label, following, or
 * logging an hour on the task somebody had open was invisible until a reload.
 * Exactly the symptom that was reported for comments.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=live php vendor/bin/phpunit tests/Tasks/TaskSideTableLiveBroadcastTest.php
 */
final class TaskSideTableLiveBroadcastTest extends TestCase
{
    use RecordsLiveTouches;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskTimeService $time;

    private User $owner;
    private int $spaceId = 0;
    private int $sharedSpaceId = 0;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        \App\Support\Settings::clearCache();

        $this->recordLiveTouches();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->time = app(TaskTimeService::class);

        $this->owner = $this->admin('owner');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->sharedSpaceId = (int) $this->spaces->create(['name' => 'Comms'], (int) $this->owner->id)->id;
        $this->access->flush();

        $this->taskId = (int) $this->tasks->create($this->spaceId, ['title' => 'Books'], (int) $this->owner->id)->id;
    }

    // ------------------------------------------------------------- followers

    public function test_following_tells_the_board(): void
    {
        $this->tasks->unfollow($this->task(), (int) $this->owner->id);
        $this->forgetLiveTouches();

        $this->tasks->follow($this->task(), (int) $this->owner->id);

        $this->assertContains($this->spaceId, $this->spacesTold());
    }

    public function test_unfollowing_tells_the_board(): void
    {
        $this->tasks->follow($this->task(), (int) $this->owner->id);
        $this->forgetLiveTouches();

        $this->tasks->unfollow($this->task(), (int) $this->owner->id);

        $this->assertContains($this->spaceId, $this->spacesTold());
    }

    // ---------------------------------------------------------------- labels

    public function test_labelling_tells_the_board(): void
    {
        $labelId = $this->label('Urgent');
        $this->forgetLiveTouches();

        $this->tasks->setLabels($this->task(), [$labelId], (int) $this->owner->id);

        $this->assertContains($this->spaceId, $this->spacesTold());
    }

    public function test_unlabelling_tells_the_board(): void
    {
        $labelId = $this->label('Urgent');
        $this->tasks->setLabels($this->task(), [$labelId], (int) $this->owner->id);
        $this->forgetLiveTouches();

        $this->tasks->setLabels($this->task(), [], (int) $this->owner->id);

        $this->assertContains($this->spaceId, $this->spacesTold());
    }

    /**
     * ⚠️ SYNCING THE SAME SET IS NOT A THING THAT HAPPENED. The picker sends its
     * whole set on every close, so an ungated touch would make merely opening it
     * a redraw for everybody on the board — the same reason the timeline records
     * no event for it.
     */
    public function test_syncing_the_same_labels_says_nothing(): void
    {
        $labelId = $this->label('Urgent');
        $this->tasks->setLabels($this->task(), [$labelId], (int) $this->owner->id);
        $this->forgetLiveTouches();

        $this->tasks->setLabels($this->task(), [$labelId], (int) $this->owner->id);

        $this->assertSame([], $this->live->touched);
    }

    // ----------------------------------------------------------- time entries

    public function test_logging_minutes_tells_the_board(): void
    {
        $this->forgetLiveTouches();

        $this->logAnHour();

        $this->assertContains($this->spaceId, $this->spacesTold());
    }

    public function test_amending_an_entry_tells_the_board(): void
    {
        $entry = $this->logAnHour();
        $this->forgetLiveTouches();

        $this->time->amend($entry, 90, now()->format('Y-m-d'), null, (int) $this->owner->id);

        $this->assertContains($this->spaceId, $this->spacesTold());
    }

    public function test_withdrawing_an_entry_tells_the_board(): void
    {
        $entry = $this->logAnHour();
        $this->forgetLiveTouches();

        $this->time->withdraw($entry, (int) $this->owner->id);

        $this->assertContains($this->spaceId, $this->spacesTold());
    }

    /**
     * ⚠️ AN IDEMPOTENT RETRY SAYS NOTHING, the same rule the comment and task
     * creates apply: the winner is read back and no row is written, so there is
     * nothing to announce.
     */
    public function test_a_retried_time_entry_says_nothing(): void
    {
        $this->logAnHour('tok-1');
        $this->forgetLiveTouches();

        $this->logAnHour('tok-1');

        $this->assertSame([], $this->live->touched);
        $this->assertSame(1, TimeEntry::where('task_id', $this->taskId)->count());
    }

    // ------------------------------------------------------- and to how many

    /** Every board the card is on, on these paths too. */
    public function test_a_shared_card_hears_about_all_three(): void
    {
        app(TaskSpaceLinkService::class)->link(
            $this->task(),
            $this->sharedSpaceId,
            null,
            (int) $this->owner->id
        );
        $this->access->flush();

        $labelId = $this->label('Urgent');

        foreach (['follow', 'label', 'time'] as $path) {
            $this->forgetLiveTouches();

            match ($path) {
                'follow' => $this->tasks->follow($this->task(), (int) $this->owner->id),
                'label' => $this->tasks->setLabels($this->task(), [$labelId], (int) $this->owner->id),
                'time' => $this->logAnHour(),
            };

            $told = $this->spacesTold();
            $this->assertContains($this->spaceId, $told, $path . ' did not tell the home board');
            $this->assertContains($this->sharedSpaceId, $told, $path . ' did not tell the linked board');
        }
    }

    // ------------------------------------------------------------- plumbing

    private function logAnHour(?string $token = null): TimeEntry
    {
        return $this->time->log(
            $this->task(),
            (int) $this->owner->id,
            60,
            now()->format('Y-m-d'),
            null,
            (int) $this->owner->id,
            null,
            null,
            $token
        );
    }

    private function label(string $name): int
    {
        return (int) DB::table('labels')->insertGetId([
            'tenant_id' => self::TENANT,
            'space_id' => $this->spaceId,
            'name' => $name,
            'created_by' => (int) $this->owner->id,
            'created_at' => now(),
        ]);
    }

    private function task(): Task
    {
        return Task::query()->findOrFail($this->taskId);
    }

    private function admin(string $name): User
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

        return User::query()->findOrFail($id);
    }
}
