<?php

namespace SentientOS\Tests\Tasks;

use App\Jobs\SendBatchedTaskNotificationEmail;
use App\Jobs\SendTaskNotificationEmail;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotificationPreferences;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Which channel carries a notification, once it has been decided that somebody
 * hears about it at all.
 *
 * ⚠️ THE ORDER IS THE SECURITY PROPERTY. Access decides the audience; the
 * preference only decides the channel. So the test that matters most here is
 * the last one: switching a channel ON must not reach somebody the access
 * check refuses. A preference that could widen an audience would turn a screen
 * every admin can open into a way out of a private space.
 *
 * ⚠️ ASSERTS ON THE QUEUE, not on a mailbox. The mail is dispatched
 * deliberately — this class runs inside a comment — so what it is responsible
 * for is the dispatch, and the job re-checks access when it runs.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskNotificationChannelTest.php
 */
final class TaskNotificationChannelTest extends TestCase
{
    // ⚠️ THE TRAIT IS WHERE `dropTableForTest()` LIVES, and this class called
    // it without importing it — an undefined-method error that took the whole
    // file down, not just the one test that calls it. Added when a push
    // channel's tests were written next door and this file was run alongside
    // them; it was already red in the committed tree.
    use \Tests\Concerns\BuildsTaskSchema;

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
        // Where a notification waits when the reader has asked for it to
        // arrive with the others.
        '2026_08_27_200000_create_task_notification_batches_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskNotifier $notifier;
    private TaskService $tasks;
    private TaskSpaceService $spaces;
    private TaskNotificationPreferences $preferences;

    private int $owner = 0;
    private int $member = 0;
    private int $outsider = 0;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->preferences = app(TaskNotificationPreferences::class);
        $this->notifier = new TaskNotifier($this->access, $this->preferences);
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), $this->notifier);
        $this->spaces = new TaskSpaceService($this->access, $this->notifier);

        $this->owner = $this->admin('owner');
        $this->member = $this->admin('member');
        $this->outsider = $this->admin('outsider');
        $this->access->flush();

        $space = $this->spaces->create(['name' => 'Ops'], $this->owner);
        $this->spaceId = (int) $space->id;
        $this->spaces->addMember($space, $this->member, 'editor', $this->owner);
        $this->access->flush();
    }

    /**
     * ⚠️ THE CLOCK IS A GLOBAL AND NOTHING ELSE PUTS IT BACK. Neither
     * `Tests\TestCase` nor Laravel's own `TestCase` resets `setTestNow()` on the
     * way out, so the last quiet-hours or batching test in this class would
     * otherwise leave every class that runs after it frozen at 2026-08-28 —
     * and a suite whose due dates, streaks and retention windows are decided by
     * run position fails somewhere far away from the cause.
     *
     * @return void
     */
    protected function tearDown(): void
    {
        Carbon::setTestNow();

        parent::tearDown();
    }

    /**
     * ⚠️ EMAIL IS ON WITHOUT ANYBODY ASKING. That is the product's deliberate
     * opt-out default — a task nobody reads is a task nobody does — and it is
     * why the mail body carries the line pointing at Settings › Notifications.
     */
    public function test_the_bell_and_the_inbox_are_written_by_default(): void
    {
        Bus::fake();

        $task = $this->tasks->create($this->spaceId, ['title' => 'Ship it'], $this->owner);
        $this->notifier->assigned($task, $this->member, $this->owner);

        $this->assertSame(1, $this->bellRowsFor($this->member));
        Bus::assertDispatched(SendTaskNotificationEmail::class);
    }

    /**
     * The other half of an opt-out default: saying no has to work, and it is a
     * stored matrix that says so rather than an absent row.
     */
    public function test_switching_mail_off_stops_the_email(): void
    {
        Bus::fake();
        $this->want($this->member, 'assigned', ['email' => false]);

        $task = $this->tasks->create($this->spaceId, ['title' => 'No post'], $this->owner);
        $this->notifier->assigned($task, $this->member, $this->owner);

        Bus::assertNotDispatched(SendTaskNotificationEmail::class);
        // The bell is untouched by the mail switch.
        $this->assertSame(1, $this->bellRowsFor($this->member));
    }

    public function test_switching_the_bell_off_stops_the_row(): void
    {
        $this->want($this->member, 'assigned', ['internal' => false]);

        $task = $this->tasks->create($this->spaceId, ['title' => 'Quietly'], $this->owner);
        $this->notifier->assigned($task, $this->member, $this->owner);

        $this->assertSame(0, $this->bellRowsFor($this->member));
    }

    public function test_asking_for_mail_queues_one_email(): void
    {
        Bus::fake();
        // Redundant with the default today, explicit on purpose: this pins the
        // dispatch to the stored preference, not to whatever defaults() says.
        $this->want($this->member, 'assigned', ['email' => true]);

        $task = $this->tasks->create($this->spaceId, ['title' => 'By post'], $this->owner);
        $this->notifier->assigned($task, $this->member, $this->owner);

        Bus::assertDispatched(SendTaskNotificationEmail::class);
        // And the bell is untouched by the mail switch.
        $this->assertSame(1, $this->bellRowsFor($this->member));
    }

    /**
     * ⚠️ AN INSTANCE WITH NO SMTP IS NOT A PILE OF FAILED JOBS. Mail is on by
     * default now, so every assignment and every comment reaches this job; on a
     * box where nobody ever filled in the SMTP settings, PHPMailer would throw
     * `Invalid address:  (From)` from inside MailerService — once per event,
     * three attempts each. The job checks for a sender and returns instead.
     */
    public function test_a_missing_smtp_sender_is_not_a_failed_job(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'No SMTP here'], $this->owner);

        $job = new SendTaskNotificationEmail(
            $this->member,
            $this->spaceId,
            'assigned',
            (int) $task->id,
            'No SMTP here',
            'Owner'
        );

        // Nothing configured this fixture with SMTP, which is the point.
        $job->handle($this->access);

        // Reaching here at all is the assertion: the throw would be the bug.
        $this->addToAssertionCount(1);
    }

    /**
     * ⚠️ THE ONE THAT MATTERS. A channel switched on by somebody outside the
     * space must still tell them nothing — the access check runs first and
     * decides the audience, and no preference is consulted for anybody who is
     * not in it.
     */
    public function test_no_channel_reaches_somebody_who_cannot_read_the_space(): void
    {
        Bus::fake();
        $this->want($this->outsider, 'assigned', ['email' => true]);

        $task = $this->tasks->create($this->spaceId, ['title' => 'Private work'], $this->owner);
        // Straight at the notifier: TaskService would refuse the assignment
        // itself, and what is under test here is the notifier's own gate.
        $this->notifier->assigned($task, $this->outsider, $this->owner);

        $this->assertSame(0, $this->bellRowsFor($this->outsider));
        Bus::assertNotDispatched(SendTaskNotificationEmail::class);
    }

    // ------------------------------------------------------- quiet hours

    /**
     * ⚠️ HELD, NOT DROPPED, and this is the assertion that says so. The job is
     * dispatched exactly as it always was and told to wait — a test that only
     * checked "no mail arrived at 23:30" would pass just as happily on a
     * version that threw the news away.
     */
    public function test_an_evening_holds_the_mail_rather_than_losing_it(): void
    {
        Bus::fake();
        $this->quiet($this->member, '22:00', '08:00');
        Carbon::setTestNow(Carbon::parse('2026-08-27 23:30'));

        $task = $this->tasks->create($this->spaceId, ['title' => 'Late news'], $this->owner);
        $this->notifier->assigned($task, $this->member, $this->owner);

        Bus::assertDispatched(
            SendTaskNotificationEmail::class,
            static fn (SendTaskNotificationEmail $job): bool =>
                $job->delay instanceof \DateTimeInterface
                && $job->delay->format('Y-m-d H:i') === '2026-08-28 08:00'
        );

        // ⚠️ AND THE BELL IS UNTOUCHED. A row in a list somebody chooses to
        // open is not an interruption, so quiet hours never hold one.
        $this->assertSame(1, $this->bellRowsFor($this->member));
    }

    public function test_outside_the_window_nothing_waits(): void
    {
        Bus::fake();
        $this->quiet($this->member, '22:00', '08:00');
        Carbon::setTestNow(Carbon::parse('2026-08-27 14:00'));

        $task = $this->tasks->create($this->spaceId, ['title' => 'Daylight'], $this->owner);
        $this->notifier->assigned($task, $this->member, $this->owner);

        Bus::assertDispatched(
            SendTaskNotificationEmail::class,
            static fn (SendTaskNotificationEmail $job): bool => $job->delay === null
        );
    }

    /**
     * ⚠️ A REMINDER IS THE READER'S OWN ALARM CLOCK, set by them for an hour
     * they chose — so the window does not touch it. Without this the product
     * would answer a 23:00 reminder at 08:00, which is the exact failure
     * `tasks.reminder_catch_up_minutes` exists to prevent at the other end.
     */
    public function test_a_reminder_is_never_held(): void
    {
        Bus::fake();
        $this->quiet($this->member, '22:00', '08:00');
        Carbon::setTestNow(Carbon::parse('2026-08-27 23:30'));

        $task = $this->tasks->create(
            $this->spaceId,
            ['title' => 'Ring me', 'assigned_to' => $this->member],
            $this->owner
        );
        $this->notifier->remindOne($task, $this->member, null);

        Bus::assertDispatched(
            SendTaskNotificationEmail::class,
            static fn (SendTaskNotificationEmail $job): bool => $job->delay === null
        );
    }

    /**
     * ⚠️ AND A READER WITHOUT A WINDOW PAYS NOTHING. The overwhelming majority
     * of admins never set one, so the fast path has to be the one that does
     * nothing at all.
     */
    public function test_no_window_holds_nothing_even_at_midnight(): void
    {
        Bus::fake();
        Carbon::setTestNow(Carbon::parse('2026-08-27 23:59'));

        $task = $this->tasks->create($this->spaceId, ['title' => 'Anytime'], $this->owner);
        $this->notifier->assigned($task, $this->member, $this->owner);

        Bus::assertDispatched(
            SendTaskNotificationEmail::class,
            static fn (SendTaskNotificationEmail $job): bool => $job->delay === null
        );
    }

    /**
     * @param int $adminId
     * @param string $from `HH:MM`
     * @param string $to `HH:MM`
     * @return void
     */
    // --------------------------------------------------------- batching

    /**
     * ⚠️ NO MAIL AND A ROW, which is the whole feature in one assertion. A test
     * that only checked "no email was dispatched" would pass just as happily on
     * a version that dropped the news.
     */
    public function test_a_batched_event_waits_in_the_pile_instead_of_posting(): void
    {
        Bus::fake();
        $this->batch($this->member, ['assigned' => true]);

        $task = $this->tasks->create($this->spaceId, ['title' => 'With the others'], $this->owner);
        $this->notifier->assigned($task, $this->member, $this->owner);

        Bus::assertNotDispatched(SendTaskNotificationEmail::class);

        $held = DB::table('alert_batches')->where('user_id', $this->member)->get();
        $this->assertCount(1, $held);
        $this->assertSame('With the others', $held->first()->subject_line);

        // ⚠️ AND THE BELL IS WRITTEN AT ONCE. Batching paces the inbox; it is
        // not a second answer to whether somebody is told.
        $this->assertSame(1, $this->bellRowsFor($this->member));
    }

    public function test_an_unbatched_event_still_goes_out_on_its_own(): void
    {
        Bus::fake();
        $this->batch($this->member, ['commented' => true]);

        $task = $this->tasks->create($this->spaceId, ['title' => 'Straight away'], $this->owner);
        $this->notifier->assigned($task, $this->member, $this->owner);

        Bus::assertDispatched(SendTaskNotificationEmail::class);
        $this->assertSame(0, DB::table('alert_batches')->count());
    }

    /**
     * ⚠️ THE EXEMPTION IS ENFORCED IN THE STORE, not only at the call site — so
     * a row written before an event joined the list cannot quietly start
     * holding it. This posts the refused answer and reads it back.
     */
    public function test_a_reminder_can_never_be_batched(): void
    {
        Bus::fake();
        $this->batch($this->member, ['reminder' => true]);

        $this->assertFalse($this->preferences->isBatched($this->member, 'reminder'));

        $task = $this->tasks->create(
            $this->spaceId,
            ['title' => 'Ring me', 'assigned_to' => $this->member],
            $this->owner
        );
        $this->notifier->remindOne($task, $this->member, null);

        Bus::assertDispatched(SendTaskNotificationEmail::class);
        $this->assertSame(0, DB::table('alert_batches')->count());
    }

    /**
     * ⚠️ THE SWEEP IS THE ONLY THING THAT SENDS A HELD ITEM, and it clears the
     * pile as it goes — otherwise the next hour sends the same summary again.
     */
    public function test_the_sweep_sends_one_summary_and_clears_the_pile(): void
    {
        Bus::fake();
        $this->batch($this->member, ['assigned' => true]);

        foreach (['One', 'Two', 'Three'] as $title) {
            $task = $this->tasks->create($this->spaceId, ['title' => $title], $this->owner);
            $this->notifier->assigned($task, $this->member, $this->owner);
        }

        $this->assertSame(3, DB::table('alert_batches')->count());

        $this->artisan('tasks:send-batched-notifications')->assertSuccessful();

        Bus::assertDispatched(
            SendBatchedTaskNotificationEmail::class,
            fn (SendBatchedTaskNotificationEmail $job): bool => true
        );
        $this->assertSame(0, DB::table('alert_batches')->count());
    }

    /**
     * ⚠️ AND THE TWO DELAYS DO NOT STACK. A held item was never given a queue
     * delay of its own, so the window is honoured here — by leaving the pile
     * alone entirely, because half a summary is a summary that lies about being
     * one.
     */
    public function test_a_pile_inside_quiet_hours_is_left_for_the_next_sweep(): void
    {
        Bus::fake();
        $this->batch($this->member, ['assigned' => true]);
        $this->quiet($this->member, '22:00', '08:00');

        $task = $this->tasks->create($this->spaceId, ['title' => 'Not yet'], $this->owner);
        $this->notifier->assigned($task, $this->member, $this->owner);

        Carbon::setTestNow(Carbon::parse('2026-08-27 23:30'));
        $this->artisan('tasks:send-batched-notifications')->assertSuccessful();

        Bus::assertNotDispatched(SendBatchedTaskNotificationEmail::class);
        $this->assertSame(1, DB::table('alert_batches')->count());

        // And the moment the window closes, the same pile goes.
        Carbon::setTestNow(Carbon::parse('2026-08-28 08:30'));
        $this->artisan('tasks:send-batched-notifications')->assertSuccessful();

        Bus::assertDispatched(SendBatchedTaskNotificationEmail::class);
        $this->assertSame(0, DB::table('alert_batches')->count());
    }

    /**
     * ⚠️ AND A PILE THAT CANNOT BE WRITTEN TO SENDS THE MAIL NOW. An instance
     * that took the code and not the migration must not swallow somebody's news
     * to protect a courtesy — hold() answers false and the caller posts.
     */
    public function test_a_missing_pile_sends_the_mail_instead_of_losing_it(): void
    {
        Bus::fake();
        $this->batch($this->member, ['assigned' => true]);
        $this->dropTableForTest('alert_batches');

        $task = $this->tasks->create($this->spaceId, ['title' => 'Unmigrated'], $this->owner);
        $this->notifier->assigned($task, $this->member, $this->owner);

        Bus::assertDispatched(SendTaskNotificationEmail::class);
    }

    /**
     * @param array<string, bool> $events
     */
    private function batch(int $adminId, array $events): void
    {
        $this->preferences->saveBatched($adminId, $events);
    }

    private function quiet(int $adminId, string $from, string $to): void
    {
        $this->preferences->saveQuietHours($adminId, $from, $to);
    }

    /**
     * @param int $adminId
     * @param string $event
     * @param array<string, bool> $channels Overrides on top of the defaults.
     * @return void
     */
    private function want(int $adminId, string $event, array $channels): void
    {
        $matrix = $this->preferences->for($adminId);
        $matrix[$event] = $channels + $matrix[$event];

        $this->preferences->save($adminId, $matrix);
    }

    /**
     * ⚠️ SCOPED TO THE EVENT. Being added to the space in setUp() writes a row
     * of its own, so a bare count per admin starts at one and every assertion
     * here would be off by that.
     *
     * @param int $adminId
     * @param string $event
     * @return int
     */
    private function bellRowsFor(int $adminId, string $event = 'assigned'): int
    {
        return DB::table('alerts')
            ->where('user_id', $adminId)
            ->where('event', $event)
            ->count();
    }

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

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }
}
