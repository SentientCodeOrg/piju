<?php

namespace Tests\Feature;

use App\Contracts\PushSender;
use App\Models\User;
use App\Services\Api\PushDevices;
use App\Services\System\QueueHealth;
use App\Services\System\ScheduleHealth;
use App\Services\SystemAudit;
use App\Support\LogPushSender;
use App\Support\Push\PlatformPushSender;
use Illuminate\Console\Events\ScheduledBackgroundTaskFinished;
use Illuminate\Console\Events\ScheduledTaskFailed;
use Illuminate\Console\Events\ScheduledTaskFinished;
use Illuminate\Console\Events\ScheduledTaskStarting;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Queue\RedisQueue;
use Illuminate\Queue\SyncQueue;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use Mockery;
use RuntimeException;
use Tests\TestCase;

/**
 * System › Jobs.
 *
 * ⚠️ THE TWO FAILURES UNDER TEST ARE BOTH SILENT ONES. A scheduler that stops
 * running writes nothing to the log, and a queue with no worker on it raises
 * nothing at all — so the assertions that matter here are about states that
 * produce no error anywhere: a task that has never run, a task whose last
 * finish predates the last time it was due, and work sitting in a queue nobody
 * is draining.
 */
class SystemJobsTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 951, 'name' => 'Root', 'email' => 'root@jobs.test', 'password' => 'x', 'is_superadmin' => true, 'full_name' => 'Root'],
            ['id' => 952, 'name' => 'Person', 'email' => 'person@jobs.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Person'],
        ]);
    }

    /** The section's gate, which is the route group's. */
    public function test_the_page_is_superadmin_only(): void
    {
        $this->actingAs(User::find(952))->get('/system/jobs')->assertStatus(403);
        $this->actingAs(User::find(951))->get('/system/jobs')->assertOk();
    }

    /**
     * The whole props array of an Inertia response, since every fact this
     * page shows now lives in a prop rather than in rendered HTML.
     *
     * ⚠️ THE PAGE IS REACT NOW, SO `assertSee`/`getContent()` PROVE NOTHING
     * HERE. See dev-docs/2026-09-05-pijuapp-react-frontend.md §7 and
     * tests/Tasks/TaskTrashTest.php's own `listed()`/`prop()` for the pattern
     * this copies.
     *
     * @param TestResponse $response
     * @return array<string, mixed>
     */
    private function props(TestResponse $response): array
    {
        $props = [];

        $response->assertInertia(function (AssertableInertia $page) use (&$props): void {
            $page->component('System/Jobs');
            $props = $page->toArray()['props'];
        });

        return $props;
    }

    /**
     * ⚠️ THE FAILURE EVERY OTHER PANEL ON THIS PAGE REPORTS AS HEALTH. With no
     * credentials configured the transport falls back to `LogPushSender`, which
     * answers SENT to everything — so the queue drains, `failed_jobs` stays
     * empty, the scheduler is green, and no phone rings.
     * `PlatformPushSender::configured()` was written for this screen and was
     * called by nothing but its own tests, so the answer existed with nowhere
     * to be read. Measured on production 2026-09-05: none of the push
     * environment variables was set, and every notification had been going to
     * the log since the feature shipped.
     *
     * @return void
     */
    public function test_the_page_says_when_push_is_only_being_logged(): void
    {
        $props = $this->props(
            $this->actingAs(User::find(951))->get('/system/jobs')->assertOk()
        );

        $this->assertSame(__('app.system_jobs_push'), $props['labels']['pushHeading']);
        $this->assertSame(__('app.system_jobs_push_logging'), $props['push']['platforms'][0]['state']);
    }

    /**
     * ⚠️ AND THE HANDSET COUNT IS WHAT MAKES IT A FINDING RATHER THAN A FACT.
     * "Not configured" on an instance nobody has paired a phone with is a
     * setting somebody has not reached; the same line beside a registered
     * device is somebody who believes they are being notified.
     *
     * @return void
     */
    public function test_a_registered_handset_with_no_transport_is_called_unreachable(): void
    {
        $before = $this->props(
            $this->actingAs(User::find(951))->get('/system/jobs')->assertOk()
        );

        $this->assertSame(__('app.system_jobs_push_none'), $before['push']['hint']);

        app(PushDevices::class)->register(
            User::find(952),
            PushDevices::APNS,
            str_repeat('a', 64),
            (int) User::find(952)->createToken('Phone')->accessToken->id
        );

        $after = $this->props(
            $this->actingAs(User::find(951))->get('/system/jobs')->assertOk()
        );

        $this->assertSame(trans_choice('app.system_jobs_push_unreachable', 1, ['count' => 1]), $after['push']['hint']);
    }

    /**
     * ⚠️ AND IT SAYS SO WHEN THE TRANSPORT IS REAL, because a panel that only
     * ever draws the bad news is a panel nobody believes.
     *
     * @return void
     */
    public function test_a_configured_platform_is_drawn_as_sending(): void
    {
        $this->app->instance(PushSender::class, new PlatformPushSender(
            [PushDevices::APNS => new LogPushSender()],
            new LogPushSender()
        ));

        $props = $this->props(
            $this->actingAs(User::find(951))->get('/system/jobs')->assertOk()
        );

        $this->assertContains(
            __('app.system_jobs_push_sending'),
            array_column($props['push']['platforms'], 'state')
        );
    }

    /**
     * ⚠️ THE PAGE MUST LIST THE PRODUCT'S ACTUAL SCHEDULE, and this assertion
     * is weaker than it looks — say so rather than trust it. `php artisan test`
     * boots the console kernel to run at all, so `routes/console.php` is
     * loaded here whatever the page does; a web request does NOT load it, and
     * measured against a real HTTP request the schedule held 0 events before
     * the console kernel bootstrapped and 15 after. {@see ScheduleHealth}'s
     * `registered()` is what closes that, and this test would pass without it.
     * It is here to catch the schedule going missing for any OTHER reason.
     */
    public function test_the_page_lists_the_products_own_scheduled_commands(): void
    {
        $props = $this->props(
            $this->actingAs(User::find(951))->get('/system/jobs')->assertOk()
        );

        // A task's own sentence is its `name`, and `command` is drawn only
        // when it differs — see SystemJobsController::show(). Either can carry
        // the string a reader would recognise.
        $names = array_merge(
            array_column($props['tasks'], 'name'),
            array_filter(array_column($props['tasks'], 'command'))
        );

        $this->assertContains('tasks:digest', $names);
        $this->assertContains('piju:purge-workspaces', $names);
    }

    /**
     * ⚠️ THE LIST COMES FROM THE SCHEDULER, NOT FROM THE TABLE. A command
     * registered and never once executed has no row, and a page built on the
     * rows alone would simply omit it — absent reads as fine, which is the
     * opposite of what a superadmin needs to see.
     */
    public function test_a_task_that_has_never_run_is_listed_as_never_run(): void
    {
        $schedule = new Schedule();
        $schedule->command('inspire')->dailyAt('03:30')->name('never-once');

        $rows = app(ScheduleHealth::class)->rows($schedule);

        $this->assertCount(1, $rows);
        $this->assertSame('never-once', $rows[0]['name']);
        $this->assertTrue($rows[0]['never']);
        $this->assertSame(0, $rows[0]['runs']);
    }

    /**
     * ⚠️ LATE IS COMPUTED FROM THE CRON EXPRESSION, not guessed from how often
     * something looks like it runs. This is the line that says
     * `piju:purge-workspaces` has not run since Tuesday, which is the whole
     * reason the page exists.
     */
    public function test_a_task_whose_last_finish_predates_its_last_due_time_is_late(): void
    {
        // ⚠️ THE CLOCK IS PINNED, AND IT HAS TO BE. `ScheduleHealth::GRACE_MINUTES`
        // is 30, so a task due at 03:30 is not late until 04:00 — and this test
        // read the wall clock, so between 03:30 and 04:00 every day it failed
        // for everyone, on work that had nothing to do with it. Caught at
        // 03:32 UTC on 2026-09-10 by a full-suite run during the React
        // migration. Midday is past every deadline in this file.
        $this->travelTo(now()->startOfDay()->setTime(12, 0));

        $schedule = new Schedule();
        $schedule->command('inspire')->dailyAt('03:30')->name('nightly-sweep');

        $health = app(ScheduleHealth::class);

        // Finished a week ago: it has been due six times since.
        $health->finished('nightly-sweep', 'inspire', 1.5);
        DB::table(ScheduleHealth::TABLE)->where('name', 'nightly-sweep')->update([
            'last_finished_at' => now()->subWeek(),
            'last_ok_at' => now()->subWeek(),
        ]);

        $rows = $health->rows($schedule);

        $this->assertTrue($rows[0]['late'], 'a week without finishing a nightly task is late');
        $this->assertFalse($rows[0]['never']);
        $this->assertSame(1, app(ScheduleHealth::class)->lateCount($rows));
    }

    /** And one that finished after its last due time is not. */
    public function test_a_task_that_finished_since_it_was_due_is_not_late(): void
    {
        $schedule = new Schedule();
        $schedule->command('inspire')->dailyAt('03:30')->name('nightly-sweep');

        app(ScheduleHealth::class)->finished('nightly-sweep', 'inspire', 2.0);

        $rows = app(ScheduleHealth::class)->rows($schedule);

        $this->assertFalse($rows[0]['late']);
        $this->assertSame(ScheduleHealth::OK, $rows[0]['last_outcome']);
        $this->assertSame(2000, $rows[0]['last_duration_ms']);
    }

    /**
     * ⚠️ THE CLASS, NEVER THE MESSAGE. This row is written by a process nobody
     * is watching, and an exception message carries bound query parameters.
     */
    public function test_a_failure_records_the_exception_class_and_never_its_message(): void
    {
        $health = app(ScheduleHealth::class);

        $health->failed('nightly-sweep', 'inspire', new RuntimeException('SELECT ... where secret = hunter2'));
        $health->failed('nightly-sweep', 'inspire', new RuntimeException('again'));

        $row = DB::table(ScheduleHealth::TABLE)->where('name', 'nightly-sweep')->first();

        $this->assertSame(RuntimeException::class, $row->last_error);
        $this->assertSame(ScheduleHealth::FAILED, $row->last_outcome);
        $this->assertSame(2, (int) $row->consecutive_failures);
        $this->assertStringNotContainsString('hunter2', (string) $row->last_error);
    }

    /** A success clears the failure streak, which is what makes it a streak. */
    public function test_a_success_clears_the_failure_streak(): void
    {
        $health = app(ScheduleHealth::class);

        $health->failed('nightly-sweep', 'inspire', new RuntimeException('no'));
        $health->finished('nightly-sweep', 'inspire', 0.5);

        $row = DB::table(ScheduleHealth::TABLE)->where('name', 'nightly-sweep')->first();

        $this->assertSame(0, (int) $row->consecutive_failures);
        $this->assertNull($row->last_error);
        $this->assertNotNull($row->last_failed_at, 'that it once failed is still on the record');
    }

    /**
     * ⚠️ A SKIPPED RUN IS NEITHER OUTCOME. It means the previous run is still
     * going, which is either normal or the first sign of a command that no
     * longer finishes — recording it as success or failure hides which.
     */
    public function test_a_skipped_run_is_its_own_outcome(): void
    {
        app(ScheduleHealth::class)->skipped('nightly-sweep', 'inspire');

        $row = DB::table(ScheduleHealth::TABLE)->where('name', 'nightly-sweep')->first();

        $this->assertSame(ScheduleHealth::SKIPPED, $row->last_outcome);
        $this->assertSame(0, (int) $row->runs, 'a run that did not happen is not a run');
    }

    /**
     * ⚠️ THE RECORDER MUST NEVER TAKE THE SCHEDULER DOWN. A missing row is a
     * page that says "never run"; a throwing listener is a missing RUN, which
     * is far worse than the blindness it exists to fix — and the ordinary case
     * is a mid-deploy checkout that lands before the migration.
     *
     * ⚠️ PROVOKED WITH A VALUE THE COLUMN CANNOT HOLD RATHER THAN BY DROPPING
     * THE TABLE. DDL here would outlive the test: the reset between tests
     * truncates, it does not rebuild a schema, so the drop would take every
     * later test in this worker process with it.
     */
    public function test_the_recorder_swallows_its_own_failures(): void
    {
        $health = app(ScheduleHealth::class);

        $health->finished(str_repeat('x', 400), 'inspire', 1.0);

        $this->assertSame(
            0,
            DB::table(ScheduleHealth::TABLE)->count(),
            'the write failed, as intended — and did so without throwing'
        );
    }

    /**
     * ⚠️ THE WIRING, WHICH IS THE PART THAT FAILS SILENTLY. The recorder is
     * hung on the framework's four scheduler events rather than on each task,
     * so that a thirteenth command added tomorrow is recorded without anybody
     * remembering to — and if that registration is ever dropped, every method
     * above still passes while the page shows twelve tasks that have never run.
     */
    public function test_the_frameworks_own_events_drive_the_recorder(): void
    {
        $schedule = new Schedule();
        $task = $schedule->command('inspire')->dailyAt('03:30')->name('wired-up');

        event(new ScheduledTaskFinished($task, 1.25));

        $row = DB::table(ScheduleHealth::TABLE)->where('name', 'wired-up')->first();

        $this->assertNotNull($row, 'ScheduledTaskFinished must reach ScheduleHealth');
        $this->assertSame(ScheduleHealth::OK, $row->last_outcome);
        $this->assertSame(1250, (int) $row->last_duration_ms);

        // ⚠️ THE NON-ZERO EXIT CODE PATH, WHICH IS THE ONLY ONE THAT DISPATCHES
        // BOTH. `ScheduleRunCommand::runEvent()` puts the `Finished` dispatch
        // INSIDE the try, after `$event->run()`, then throws over a non-zero
        // exit code — so this pair is what a command that ran and returned 1
        // looks like, and the failure listener has to be the last writer.
        event(new ScheduledTaskFinished($task, 0.5));
        event(new ScheduledTaskFailed($task, new RuntimeException('no')));

        $row = DB::table(ScheduleHealth::TABLE)->where('name', 'wired-up')->first();

        $this->assertSame(ScheduleHealth::FAILED, $row->last_outcome);
        $this->assertSame(RuntimeException::class, $row->last_error);
    }

    /**
     * ⚠️ AND THE OTHER FAILURE PATH DISPATCHES `Failed` ALONE. A task that
     * THROWS never reaches the `Finished` dispatch, so the outcome has to be
     * right from that event by itself rather than by overwriting a success
     * somebody assumed was written first.
     */
    public function test_a_task_that_throws_is_recorded_from_the_failure_event_alone(): void
    {
        $schedule = new Schedule();
        $task = $schedule->command('inspire')->dailyAt('03:30')->name('threw');

        event(new ScheduledTaskStarting($task));
        event(new ScheduledTaskFailed($task, new RuntimeException('no')));

        $row = DB::table(ScheduleHealth::TABLE)->where('name', 'threw')->first();

        $this->assertNotNull($row, 'a throwing task must still be recorded');
        $this->assertSame(ScheduleHealth::FAILED, $row->last_outcome);
        $this->assertSame(1, (int) $row->runs, 'it ran, it just did not work');
    }

    /**
     * ⚠️ A BACKGROUND TASK FINISHES SOMEWHERE ELSE ENTIRELY.
     * `ScheduledTaskFinished` fires the moment the process is LAUNCHED, so
     * without a listener for `ScheduledBackgroundTaskFinished` such a task
     * would read as fine in about zero milliseconds however it actually ended.
     * Nothing in routes/console.php runs in background today, which is exactly
     * why this would have gone unnoticed.
     */
    public function test_a_background_task_is_recorded_when_it_actually_ends(): void
    {
        $schedule = new Schedule();
        $task = $schedule->command('inspire')->dailyAt('03:30')->name('in-background');
        $task->exitCode = 3;

        event(new ScheduledBackgroundTaskFinished($task));

        $row = DB::table(ScheduleHealth::TABLE)->where('name', 'in-background')->first();

        $this->assertNotNull($row);
        $this->assertSame(ScheduleHealth::FAILED, $row->last_outcome);
        $this->assertSame('exit 3', $row->last_error);
        // No runtime is knowable: the process that started it is long gone.
        $this->assertNull($row->last_duration_ms);
    }

    /**
     * ⚠️ A FAILURE MUST NOT ERASE "IT LAST WORKED ON TUESDAY". The two dates
     * are one sentence between them and neither can be derived from the other.
     */
    public function test_a_failure_keeps_the_date_it_last_worked(): void
    {
        $health = app(ScheduleHealth::class);

        $health->finished('nightly-sweep', 'inspire', 1.0);
        $health->finishedInBackground('nightly-sweep', 'inspire', 9);

        $row = DB::table(ScheduleHealth::TABLE)->where('name', 'nightly-sweep')->first();

        $this->assertNotNull($row->last_ok_at, 'the last success is still on the record');
        $this->assertNotNull($row->last_failed_at);
        $this->assertSame(ScheduleHealth::FAILED, $row->last_outcome);
    }

    /**
     * ⚠️ THE RECORDER IS AN UPSERT, NOT A READ AND A BRANCH. Two overlapping
     * scheduler invocations both seeing no row would both INSERT, and the
     * loser's run would be swallowed as a unique violation — the page then
     * says "Never run" about a task that just ran.
     */
    public function test_two_first_runs_at_once_do_not_lose_one(): void
    {
        DB::table(ScheduleHealth::TABLE)->insert([
            'name' => 'raced', 'runs' => 0, 'consecutive_failures' => 0,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        app(ScheduleHealth::class)->finished('raced', 'inspire', 1.0);

        $row = DB::table(ScheduleHealth::TABLE)->where('name', 'raced')->first();

        $this->assertSame(ScheduleHealth::OK, $row->last_outcome, 'the row somebody else inserted is updated, not fought over');
        $this->assertSame(1, (int) $row->runs);
    }

    // ------------------------------------------------------------- the queue

    /**
     * ⚠️ THE OLDEST WAITING JOB IS THE CLOSEST THING TO A WORKER HEARTBEAT.
     * Nothing records that a worker is alive; work that has not moved is a
     * worker that is not running.
     */
    public function test_work_sitting_in_the_queue_reads_as_no_worker(): void
    {
        DB::table('jobs')->insert([
            'queue' => 'default', 'payload' => '{}', 'attempts' => 0,
            'reserved_at' => null,
            'available_at' => now()->subHour()->getTimestamp(),
            'created_at' => now()->subHour()->getTimestamp(),
        ]);

        $pending = app(QueueHealth::class)->pending();

        $this->assertSame(1, $pending['pending']);
        $this->assertTrue($pending['stale']);
        $this->assertNotNull($pending['oldest']);
    }

    /**
     * ⚠️ WAITING STARTS WHEN A JOB BECAME DUE, NOT WHEN IT WAS PUSHED. A retry
     * with a backoff was queued long before it became available, so measuring
     * from `created_at` announced "no worker is running" the instant a healthy
     * queue picked it up.
     */
    public function test_a_job_that_has_only_just_become_due_is_not_stale(): void
    {
        DB::table('jobs')->insert([
            'queue' => 'default', 'payload' => '{}', 'attempts' => 1,
            'reserved_at' => null,
            // Pushed an hour ago, backed off, available a moment ago.
            'available_at' => now()->subSeconds(5)->getTimestamp(),
            'created_at' => now()->subHour()->getTimestamp(),
        ]);

        $pending = app(QueueHealth::class)->pending();

        $this->assertSame(1, $pending['pending']);
        $this->assertFalse($pending['stale'], 'it became due five seconds ago');
    }

    /**
     * ⚠️ NOT YET DUE IS NOT A BACKLOG. A delayed job is the queue working
     * exactly as asked, and counting it as waiting would paint a healthy queue
     * red every time something is scheduled an hour out.
     */
    public function test_a_job_that_is_not_due_yet_is_not_a_backlog(): void
    {
        DB::table('jobs')->insert([
            'queue' => 'default', 'payload' => '{}', 'attempts' => 0,
            'reserved_at' => null,
            'available_at' => now()->addHour()->getTimestamp(),
            'created_at' => now()->subHour()->getTimestamp(),
        ]);

        $pending = app(QueueHealth::class)->pending();

        $this->assertSame(1, $pending['delayed']);
        $this->assertNull($pending['oldest'], 'nothing is actually waiting');
        $this->assertFalse($pending['stale']);
    }

    /**
     * ⚠️ THE DATABASE PATH KNOWS EXACTLY HOW OLD EVERY ROW IS, and must keep
     * saying so — see the redis suite below for the driver where that stops
     * being true.
     */
    public function test_the_database_driver_reports_the_age_as_tracked(): void
    {
        $pending = app(QueueHealth::class)->pending();

        $this->assertTrue($pending['age_tracked']);
    }

    // --------------------------------------------------------- redis's queue

    /**
     * ⚠️ SUMMED ACROSS BOTH QUEUES THE WORKER SERVES. `docker/supervisord.conf`
     * runs `queue:work --queue=notifications,default`; a page reading only one
     * of them would under-report the backlog by whichever it missed.
     *
     * ⚠️ NO LIVE REDIS. `Queue::connection()` is faked with a Mockery double
     * that IS an `Illuminate\Queue\RedisQueue` instance — the `instanceof`
     * guard in `QueueHealth::pendingFromRedis()` demands one — so this
     * exercises the real summation and scoring logic without a socket.
     */
    public function test_the_redis_driver_reports_a_backlog_and_marks_the_age_untracked(): void
    {
        config(['queue.default' => 'redis']);

        $overdueAt = now()->subMinutes(2 * QueueHealth::STALE_MINUTES);

        $raw = Mockery::mock();
        $raw->shouldReceive('eval')->andReturnUsing(
            static fn (string $script, int $numKeys, string $key, int $now): array => $key === 'queues:notifications:delayed'
                ? ['payload', $overdueAt->getTimestamp()]
                : []
        );

        $redis = Mockery::mock(RedisQueue::class);
        $redis->shouldReceive('pendingSize')->andReturnUsing(static fn (string $q): int => $q === 'notifications' ? 3 : 2);
        $redis->shouldReceive('delayedSize')->andReturnUsing(static fn (string $q): int => $q === 'notifications' ? 1 : 0);
        $redis->shouldReceive('reservedSize')->andReturn(0);
        $redis->shouldReceive('getQueue')->andReturnUsing(static fn (string $q): string => 'queues:' . $q);
        $redis->shouldReceive('getConnection')->andReturn($raw);

        Queue::shouldReceive('connection')->with('redis')->andReturn($redis);

        $pending = app(QueueHealth::class)->pending();

        $this->assertFalse($pending['age_tracked'], "a ready job's age is not measurable on redis");
        $this->assertSame(5, $pending['pending'], '3 notifications + 2 default, both ready lists');
        $this->assertSame(1, $pending['delayed']);
        $this->assertSame(0, $pending['reserved']);
        $this->assertNotNull($pending['oldest'], 'the overdue delayed entry, not the untracked ready list');
        $this->assertTrue($pending['stale']);
    }

    /**
     * ⚠️ AND WHEN NOTHING IS OVERDUE, `oldest` IS STILL NULL — but that must
     * not be read as "nothing waiting": the ready list can hold a real
     * backlog this driver simply cannot date. `SystemJobsController::show()`
     * is what actually draws that distinction, using `age_tracked`.
     */
    public function test_a_redis_backlog_with_nothing_overdue_reports_no_oldest(): void
    {
        config(['queue.default' => 'redis']);

        $raw = Mockery::mock();
        $raw->shouldReceive('eval')->andReturn([]);

        $redis = Mockery::mock(RedisQueue::class);
        $redis->shouldReceive('pendingSize')->andReturn(7);
        $redis->shouldReceive('delayedSize')->andReturn(0);
        $redis->shouldReceive('reservedSize')->andReturn(0);
        $redis->shouldReceive('getQueue')->andReturnUsing(static fn (string $q): string => 'queues:' . $q);
        $redis->shouldReceive('getConnection')->andReturn($raw);

        Queue::shouldReceive('connection')->with('redis')->andReturn($redis);

        $pending = app(QueueHealth::class)->pending();

        $this->assertNull($pending['oldest']);
        $this->assertFalse($pending['stale']);
        $this->assertFalse($pending['age_tracked']);
        $this->assertSame(14, $pending['pending'], 'the ready-list backlog is still exactly counted');
    }

    /**
     * ⚠️ THE GUARD, NOT JUST THE HAPPY PATH. `pending()` dispatches on the
     * config string alone; a future connection reporting driver `redis` while
     * resolving to something other than `RedisQueue` must fail loudly rather
     * than call undefined methods or silently read nothing.
     */
    public function test_a_redis_driver_that_resolves_to_a_non_redis_connection_throws(): void
    {
        config(['queue.default' => 'redis']);

        Queue::shouldReceive('connection')->with('redis')->andReturn(new SyncQueue());

        $this->expectException(RuntimeException::class);

        app(QueueHealth::class)->pending();
    }

    /**
     * ⚠️ THE PAGE ITSELF, NOT JUST THE SERVICE. `age_tracked` exists so the
     * screen can say "not tracked" instead of a number or "nothing waiting" —
     * see SystemJobsController::show() and the `system_jobs_age_not_tracked*`
     * lang keys.
     */
    public function test_the_page_says_the_age_is_not_tracked_on_redis(): void
    {
        config(['queue.default' => 'redis']);

        $raw = Mockery::mock();
        $raw->shouldReceive('eval')->andReturn([]);

        $redis = Mockery::mock(RedisQueue::class);
        $redis->shouldReceive('pendingSize')->andReturn(4);
        $redis->shouldReceive('delayedSize')->andReturn(0);
        $redis->shouldReceive('reservedSize')->andReturn(0);
        $redis->shouldReceive('getQueue')->andReturnUsing(static fn (string $q): string => 'queues:' . $q);
        $redis->shouldReceive('getConnection')->andReturn($raw);

        Queue::shouldReceive('connection')->with('redis')->andReturn($redis);

        $props = $this->props(
            $this->actingAs(User::find(951))->get('/system/jobs')->assertOk()
        );

        $this->assertSame(__('app.system_jobs_age_not_tracked'), $props['queue']['oldest']);
        $this->assertSame(__('app.system_jobs_age_not_tracked_hint'), $props['queueHint']);
    }

    /**
     * ⚠️ ONE LINE OF THE TRACE, NOT THE TRACE. The stack routinely carries
     * bound query parameters and, for the mail jobs, addresses.
     */
    public function test_a_failed_job_shows_one_line_and_never_the_trace(): void
    {
        $this->failJob('abc-123', 'App\\Jobs\\SendTaskReminder');

        $props = $this->props(
            $this->actingAs(User::find(951))->get('/system/jobs')->assertOk()
        );

        $this->assertSame('App\\Jobs\\SendTaskReminder', $props['failed'][0]['job']);
        $this->assertSame('RuntimeException: the first line', $props['failed'][0]['why']);
        $this->assertStringNotContainsString(
            'hunter2',
            (string) json_encode($props['failed']),
            'the rest of the trace must not reach the page'
        );
    }

    /** Putting one back is recorded, because it runs the work a second time. */
    public function test_retrying_a_failed_job_is_recorded(): void
    {
        $this->failJob('abc-123', 'App\\Jobs\\SendTaskReminder');

        $this->actingAs(User::find(951))
            ->post('/system/jobs/retry', ['uuid' => 'abc-123'])
            ->assertRedirect('/system/jobs');

        $row = DB::table('system_audit')->where('action', SystemAudit::JOB_RETRIED)->first();

        $this->assertNotNull($row);
        $this->assertSame('App\\Jobs\\SendTaskReminder', $row->subject_label);
        $this->assertStringContainsString('abc-123', (string) $row->details);

        // ⚠️ AND IT ACTUALLY MOVED. `queue:retry` reports success loudly and
        // does nothing quietly, so an audit entry alone would be a page that
        // says "back on the queue" over a row still sitting in `failed_jobs`.
        $this->assertDatabaseMissing('failed_jobs', ['uuid' => 'abc-123']);
        $this->assertSame(1, DB::table('jobs')->count(), 'it is on the queue again');
    }

    /** And forgetting one is recorded, because it is the destructive half. */
    public function test_forgetting_a_failed_job_is_recorded_and_removes_it(): void
    {
        $this->failJob('abc-123', 'App\\Jobs\\SendTaskReminder');

        $this->actingAs(User::find(951))
            ->post('/system/jobs/forget', ['uuid' => 'abc-123'])
            ->assertRedirect('/system/jobs');

        $this->assertDatabaseMissing('failed_jobs', ['uuid' => 'abc-123']);
        $this->assertDatabaseHas('system_audit', ['action' => SystemAudit::JOB_FORGOTTEN]);
    }

    /**
     * ⚠️ THE ID IS LOOKED UP BEFORE IT IS USED. `queue:retry` reports success
     * for an id that is not there, so a page that passed it on trust would say
     * "put back on the queue" over a job somebody else dealt with a minute
     * earlier.
     */
    public function test_an_id_that_is_not_there_is_refused_rather_than_reported_done(): void
    {
        $this->actingAs(User::find(951))
            ->post('/system/jobs/retry', ['uuid' => 'not-a-job'])
            ->assertRedirect('/system/jobs')
            ->assertSessionHas('flash', ['message' => __('app.system_jobs_gone'), 'type' => 'error']);

        $this->assertDatabaseMissing('system_audit', ['action' => SystemAudit::JOB_RETRIED]);
    }

    /**
     * Put one failed job on the record.
     *
     * @param string $uuid
     * @param string $job
     * @return void
     */
    private function failJob(string $uuid, string $job): void
    {
        DB::table('failed_jobs')->insert([
            'uuid' => $uuid,
            'connection' => 'database',
            'queue' => 'default',
            'payload' => json_encode(['displayName' => $job, 'job' => $job]),
            'exception' => "RuntimeException: the first line\n#0 /app/secret.php(12): hunter2\n#1 {main}",
            'failed_at' => now(),
        ]);
    }

    public function test_exception_class_is_the_leading_token_before_a_colon_only(): void
    {
        $this->assertSame('RuntimeException', QueueHealth::exceptionClass("RuntimeException: boom\n#0 x"));
        $this->assertSame('Illuminate\\Database\\QueryException', QueueHealth::exceptionClass('Illuminate\\Database\\QueryException: SQLSTATE'));
        $this->assertNull(QueueHealth::exceptionClass('Allowed memory size of 134217728 bytes exhausted'));
        $this->assertNull(QueueHealth::exceptionClass('sentinel@example.com: nope'));
        $this->assertNull(QueueHealth::exceptionClass(''));
    }
}
