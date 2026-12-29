<?php

namespace SentientOS\Tests\Tasks;

use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Two people told about one thing get two notifications.
 *
 * ⚠️ MySQL ONLY, AND IT HAS TO BE. The bug this pins needs two things SQLite
 * does not have: `INSERT IGNORE`, and a UNIQUE key on
 * (activity_type, activity_id). Under SQLite both rows insert regardless, so
 * the same assertions would pass while proving nothing — which is exactly the
 * vacuous test this file exists to avoid being.
 *
 * What went wrong: every task notification reused the TASK's id as
 * `activity_id`, so the cache's unique key collapsed them. A comment followed
 * by five people wrote one row; a second event on the same task wrote none.
 * Nothing was disclosed — the surviving rows were correctly addressed — but
 * people who should have been told silently were not.
 *
 * The fix is `task_notifications`: one row per (event, recipient), whose id
 * becomes the cache's activity_id. Unique by construction, and no change to a
 * table every other module shares.
 *
 * Run with (NO sqlite flags):
 *   docker exec sentient-os-app php vendor/bin/phpunit tests/Tasks/TaskNotificationDeliveryTest.php
 */
final class TaskNotificationDeliveryTest extends TestCase
{
    /** @var int[] */
    private array $admins = [];

    private int $spaceId = 0;
    private TaskAccessService $access;
    private TaskNotifier $notifier;
    private TaskService $tasks;

    protected function setUp(): void
    {
        parent::setUp();

        if (DB::connection()->getDriverName() !== 'mysql') {
            $this->markTestSkipped(
                'Needs MySQL: the collision this pins requires INSERT IGNORE and a '
                . 'UNIQUE key, neither of which SQLite has. Run without the sqlite flags.'
            );
        }

        foreach (['users', 'admin_notifications_cache', 'alerts', 'tasks', 'spaces'] as $table) {
            if (!Schema::hasTable($table)) {
                $this->markTestSkipped("Missing {$table}: run the module's migrations against the dev database first.");
            }
        }

        if (!Schema::hasColumn('admin_notifications_cache', 'recipient_admin_id')) {
            $this->markTestSkipped('The notification cache has no recipient column yet (T3.1 pending).');
        }

        DB::beginTransaction();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->notifier = new TaskNotifier($this->access);
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), $this->notifier);

        $spaces = new TaskSpaceService($this->access, $this->notifier);

        foreach (['owner', 'one', 'two', 'three'] as $who) {
            $this->admins[$who] = $this->admin($who);
        }
        $this->access->flush();

        $space = $spaces->create(['name' => 'Delivery test space'], $this->admins['owner']);
        $this->spaceId = (int) $space->id;

        foreach (['one', 'two', 'three'] as $who) {
            $spaces->addMember($space, $this->admins[$who], 'editor', $this->admins['owner']);
        }

        $this->access->flush();
    }

    protected function tearDown(): void
    {
        // Everything above ran inside a transaction against the dev database.
        if (DB::connection()->getDriverName() === 'mysql') {
            DB::rollBack();
        }

        parent::tearDown();
    }

    public function test_one_comment_reaches_every_follower(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Shared work'], $this->admins['owner']);

        foreach (['one', 'two', 'three'] as $who) {
            $this->tasks->follow($task, $this->admins[$who]);
        }

        $before = $this->taskRowCount();
        $this->notifier->commented($task, $this->admins['owner']);

        // Three followers, three rows. This returned one before task_notifications.
        $this->assertSame(3, $this->taskRowCount() - $before);
    }

    public function test_a_second_event_on_the_same_task_is_not_swallowed(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Shared work'], $this->admins['owner']);
        $this->tasks->follow($task, $this->admins['one']);

        $before = $this->taskRowCount();

        $this->notifier->commented($task, $this->admins['owner']);
        $this->notifier->completed($task, $this->admins['owner']);

        // Two events, at least two rows. This returned one before the fix.
        $this->assertGreaterThanOrEqual(2, $this->taskRowCount() - $before);
    }

    public function test_no_task_notification_is_ever_written_unaddressed(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Shared work'], $this->admins['owner']);
        $this->tasks->follow($task, $this->admins['one']);
        $this->notifier->commented($task, $this->admins['owner']);

        // An unaddressed row is a broadcast row, which for a private space
        // means every module holder sees the title.
        $this->assertSame(
            0,
            (int) DB::table('admin_notifications_cache')
                ->where('activity_type', 'task')
                ->whereNull('recipient_admin_id')
                ->count()
        );
    }

    public function test_every_row_points_at_a_notification_log_entry(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Shared work'], $this->admins['owner']);
        $this->tasks->follow($task, $this->admins['one']);
        $this->notifier->commented($task, $this->admins['owner']);

        // The bell's readability check joins on this. A row without a log entry
        // would be invisible to its own recipient.
        $orphans = DB::table('admin_notifications_cache as c')
            ->where('c.activity_type', 'task')
            ->whereNotExists(function ($q) {
                $q->select(DB::raw(1))
                    ->from('alerts as tn')
                    ->whereColumn('tn.id', 'c.activity_id');
            })
            ->count();

        $this->assertSame(0, (int) $orphans);
    }

    /**
     * @return int
     */
    private function taskRowCount(): int
    {
        return (int) DB::table('admin_notifications_cache')->where('activity_type', 'task')->count();
    }

    /**
     * @param string $name
     * @return int
     */
    private function admin(string $name): int
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => 'tasktest_' . $name . '_' . substr(md5($name . microtime()), 0, 6),
            'email' => 'tasktest_' . $name . '_' . substr(md5($name . microtime()), 0, 6) . '@example.test',
            'password_hash' => 'x',
            'full_name' => ucfirst($name),
            'is_active' => 1,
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
