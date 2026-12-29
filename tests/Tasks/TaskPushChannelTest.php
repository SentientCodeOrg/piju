<?php

namespace SentientOS\Tests\Tasks;

use App\Contracts\PushResult;
use App\Contracts\PushSender;
use App\Jobs\SendTaskNotificationEmail;
use App\Jobs\SendTaskPushNotification;
use App\Models\PushDevice;
use App\Models\Space;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\Api\PushDevices;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotificationPreferences;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\LogPushSender;
use App\Support\Push\PlatformPushSender;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\Queue;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Push as a third notification channel: the preference matrix carries it, the
 * notifier funnels it independently of mail, the per-device job delivers it,
 * and the driver binding is real.
 *
 * ⚠️ TWO FUNNELS, AND THE ONE UNDER TEST HERE IS EASY TO BREAK BY MERGING BACK
 * INTO THE OTHER. `TaskNotifier::alsoPush()` is a private method called
 * alongside `alsoQueue()`, not a branch inside it — see `TaskNotifier`'s own
 * docblock on `alsoPush()`. The independence tests below exist because that
 * shape is exactly the kind of thing a later refactor "simplifies" away.
 *
 * ⚠️ THE JOB IS THE LAST GATE BEFORE A TITLE REACHES A LOCK SCREEN. Unlike a
 * late email, a push already delivered cannot be recalled — see
 * {@see SendTaskPushNotification}'s own docblock — which is why its access
 * check is re-tested here rather than trusted from the notifier's own gate.
 *
 * Run with:
 *   DB_DATABASE=piju_test_7e php artisan test tests/Tasks/TaskPushChannelTest.php
 */
final class TaskPushChannelTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskNotifier $notifier;
    private TaskService $tasks;
    private TaskSpaceService $spaces;
    private TaskNotificationPreferences $preferences;
    private PushDevices $pushDevices;
    private DeviceTokens $deviceTokens;

    private User $ownerUser;
    private User $memberUser;
    private User $outsiderUser;

    private int $owner = 0;
    private int $member = 0;
    private int $outsider = 0;

    private Space $space;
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
        $this->pushDevices = app(PushDevices::class);
        $this->deviceTokens = app(DeviceTokens::class);

        $this->ownerUser = $this->admin('owner');
        $this->memberUser = $this->admin('member');
        $this->outsiderUser = $this->admin('outsider');
        $this->owner = (int) $this->ownerUser->id;
        $this->member = (int) $this->memberUser->id;
        $this->outsider = (int) $this->outsiderUser->id;
        $this->access->flush();

        $this->space = $this->spaces->create(['name' => 'Ops'], $this->owner);
        $this->spaceId = (int) $this->space->id;
        $this->spaces->addMember($this->space, $this->member, 'editor', $this->owner);
        $this->access->flush();
    }

    // ------------------------------------------------------------ preferences

    /**
     * ⚠️ THE PAIRING IS THE REAL GATE, NOT THIS DEFAULT — see
     * {@see TaskNotificationPreferences}'s docblock on `CHANNELS`. Somebody
     * with no device registered has every push preference on and receives
     * nothing; this only pins that the switch itself starts in the "on"
     * position, the same opt-out posture as the other two channels.
     */
    public function test_push_is_on_by_default_for_every_event(): void
    {
        $matrix = TaskNotificationPreferences::defaults();

        foreach (TaskNotificationPreferences::EVENTS as $event) {
            $this->assertArrayHasKey($event, $matrix, "'{$event}' is missing from defaults() entirely");
            $this->assertTrue($matrix[$event]['push'], "push must default on for '{$event}'");
        }
    }

    /**
     * ⚠️ THE REGRESSION TEST FOR A REAL TRAP. `defaults()` used to hardcode
     * `['internal' => true, 'email' => true]` while `CHANNELS` was the list
     * everything else read from. `normalize()` seeds every matrix from
     * `defaults()` and only overwrites channels it finds stored, so a channel
     * added to `CHANNELS` alone would be ABSENT from every matrix — and
     * `wants()` returns `bool` while reading `$matrix[$event][$channel]`
     * directly, so the missing key is not a quiet `false`, it is a TypeError
     * on the return, thrown the first time anybody is notified about
     * anything. Iterating `CHANNELS` here rather than naming `push` (or
     * `internal`/`email`) literally is what keeps this test able to catch the
     * same bug again if a fourth channel is added and `defaults()` regresses
     * to hardcoding three.
     */
    public function test_defaults_has_every_channels_constant_key_for_every_event(): void
    {
        $matrix = TaskNotificationPreferences::defaults();

        foreach (TaskNotificationPreferences::EVENTS as $event) {
            foreach (TaskNotificationPreferences::CHANNELS as $channel) {
                $this->assertArrayHasKey(
                    $channel,
                    $matrix[$event],
                    "defaults()['{$event}'] is missing the '{$channel}' key from CHANNELS — "
                        . "wants() would TypeError on this pair the first time anybody is notified"
                );
            }
        }
    }

    /**
     * The three channels are independent switches on the same event, not one
     * combined answer.
     */
    public function test_switching_push_off_for_an_event_does_not_touch_email_or_internal(): void
    {
        $this->want($this->member, 'assigned', ['push' => false]);

        $this->assertFalse($this->preferences->wants($this->member, 'assigned', 'push'));
        $this->assertTrue($this->preferences->wants($this->member, 'assigned', 'email'));
        $this->assertTrue($this->preferences->wants($this->member, 'assigned', 'internal'));
    }

    // -------------------------------------------------------- notifier funnel

    public function test_a_task_event_dispatches_the_push_job_for_a_recipient_with_push_on(): void
    {
        Queue::fake();

        $task = $this->tasks->create($this->spaceId, ['title' => 'Ship it'], $this->owner);
        $this->notifier->assigned($task, $this->member, $this->owner);

        Queue::assertPushed(SendTaskPushNotification::class);
    }

    public function test_it_does_not_dispatch_when_the_recipient_has_push_off_for_that_event(): void
    {
        Queue::fake();
        $this->want($this->member, 'assigned', ['push' => false]);

        $task = $this->tasks->create($this->spaceId, ['title' => 'No buzz'], $this->owner);
        $this->notifier->assigned($task, $this->member, $this->owner);

        Queue::assertNotPushed(SendTaskPushNotification::class);
    }

    /**
     * ⚠️ THE SPECIFIC BUG THE SEPARATE FUNNEL EXISTS TO PREVENT.
     * `alsoQueue()` returns early on the EMAIL preference before ever
     * dispatching mail; were push a branch inside that method instead of its
     * own funnel called alongside it, that early return would have silently
     * dropped the push too for anybody who had merely switched email off —
     * an ordinary thing to want, not a request to hear nothing at all.
     */
    public function test_push_and_email_are_independent_email_off_push_on_still_gets_the_push(): void
    {
        Queue::fake();
        $this->want($this->member, 'assigned', ['email' => false, 'push' => true]);

        $task = $this->tasks->create($this->spaceId, ['title' => 'Independent channels'], $this->owner);
        $this->notifier->assigned($task, $this->member, $this->owner);

        Queue::assertPushed(SendTaskPushNotification::class);
        Queue::assertNotPushed(SendTaskNotificationEmail::class);
    }

    // -------------------------------------------------------------- the job

    public function test_it_sends_once_per_device_the_person_has_registered(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Ping me'], $this->owner);

        $this->pushDevices->register(
            $this->memberUser,
            PushDevices::APNS,
            'device-a',
            $this->tokenIdFor($this->memberUser, 'Phone A')
        );
        $this->pushDevices->register(
            $this->memberUser,
            PushDevices::FCM,
            'device-b',
            $this->tokenIdFor($this->memberUser, 'Phone B')
        );

        $fake = $this->fakeSender();
        $this->app->instance(PushSender::class, $fake);

        $this->runJob($this->member, (int) $task->id, 'Ping me');

        $this->assertCount(2, $fake->calls);
    }

    public function test_it_sends_nothing_when_the_person_has_no_devices(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'No phones'], $this->owner);

        $fake = $this->fakeSender();
        $this->app->instance(PushSender::class, $fake);

        $this->runJob($this->member, (int) $task->id, 'No phones');

        $this->assertCount(0, $fake->calls);
    }

    /**
     * ⚠️ THE LAST GATE BEFORE A TASK TITLE REACHES A LOCK SCREEN, where it
     * cannot be recalled. The membership is revoked AFTER the job would have
     * been queued and BEFORE it runs — the exact gap
     * {@see SendTaskPushNotification}'s own docblock calls out as sharper for
     * push than for a late email.
     */
    public function test_it_drops_everything_when_the_recipient_can_no_longer_view_the_space(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Revoked'], $this->owner);

        $this->pushDevices->register(
            $this->memberUser,
            PushDevices::APNS,
            'device-a',
            $this->tokenIdFor($this->memberUser)
        );

        // The gap between "queued" and "handled": membership goes away here.
        $this->spaces->removeMember($this->space, $this->member, $this->owner);
        $this->access->flush();

        $fake = $this->fakeSender();
        $this->app->instance(PushSender::class, $fake);

        $this->runJob($this->member, (int) $task->id, 'Revoked');

        $this->assertCount(0, $fake->calls);
    }

    /**
     * ⚠️ THROUGH THE QUEUE, NOT handle(). The worker runs a job with no
     * request and so no tenant context; `runJob()` calls handle() inside the
     * test's own context and cannot see that. Every push and task email in
     * production was dropped as "can no longer read the space" until the job
     * applied its recipient's memberships itself — see ActsInTenants.
     */
    public function test_the_queued_job_reads_as_its_recipient_when_the_worker_has_no_context(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'From the worker'], $this->owner);

        $this->pushDevices->register(
            $this->memberUser,
            PushDevices::APNS,
            'device-a',
            $this->tokenIdFor($this->memberUser)
        );

        $fake = $this->fakeSender();
        $this->app->instance(PushSender::class, $fake);

        TenantContext::clear();
        $this->access->flush();

        dispatch_sync(new SendTaskPushNotification($this->member, $this->spaceId, 'assigned', (int) $task->id, 'From the worker', 'Owner'));

        $this->assertCount(1, $fake->calls, 'the job read as nobody and dropped the push');
        $this->assertSame([], TenantContext::current()['ids'], 'the job left its context on the worker\'s connection');
    }

    public function test_an_unregistered_verdict_deletes_that_device_and_leaves_the_other_alone(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Stale token'], $this->owner);

        $dead = $this->pushDevices->register(
            $this->memberUser,
            PushDevices::APNS,
            'dead-device',
            $this->tokenIdFor($this->memberUser, 'Phone A')
        );
        $alive = $this->pushDevices->register(
            $this->memberUser,
            PushDevices::FCM,
            'live-device',
            $this->tokenIdFor($this->memberUser, 'Phone B')
        );

        $fake = $this->fakeSender(['dead-device' => PushResult::UNREGISTERED]);
        $this->app->instance(PushSender::class, $fake);

        $this->runJob($this->member, (int) $task->id, 'Stale token');

        $this->assertNull(PushDevice::find($dead->id), 'the dead device must have been deregistered');
        $this->assertNotNull(PushDevice::find($alive->id), 'the live device must be untouched');
    }

    public function test_a_failed_verdict_leaves_the_device_registered_and_does_not_throw(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Timeout'], $this->owner);

        $device = $this->pushDevices->register(
            $this->memberUser,
            PushDevices::APNS,
            'flaky-device',
            $this->tokenIdFor($this->memberUser)
        );

        $fake = $this->fakeSender(['flaky-device' => PushResult::FAILED]);
        $this->app->instance(PushSender::class, $fake);

        // Reaching the assertion at all is part of what is being proven: a
        // transport failure on one device must not throw out of handle().
        $this->runJob($this->member, (int) $task->id, 'Timeout');

        $this->assertNotNull(PushDevice::find($device->id), 'a failed send must not deregister the device');
    }

    /**
     * ⚠️ AND IT IS PUT BACK ON THE QUEUE, WHICH IS WHAT `$tries` ALWAYS
     * PROMISED AND NEVER DID. A FAILED send was logged and the job then
     * completed normally, so `$tries = 3` and `$backoff` were inert: an expired
     * provider token or an APNs outage dropped every notification in flight,
     * `failed_jobs` stayed empty, and the only trace was a warning line nobody
     * reads.
     *
     * @return void
     */
    public function test_a_failed_send_is_put_back_on_the_queue(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Timeout'], $this->owner);

        $flaky = $this->pushDevices->register(
            $this->memberUser,
            PushDevices::APNS,
            'flaky-device',
            $this->tokenIdFor($this->memberUser)
        );

        $this->app->instance(PushSender::class, $this->fakeSender(['flaky-device' => PushResult::FAILED]));

        $job = new SendTaskPushNotification($this->member, $this->spaceId, 'assigned', (int) $task->id, 'Timeout', 'Owner');

        $queued = \Mockery::mock(\Illuminate\Contracts\Queue\Job::class);
        $queued->shouldReceive('attempts')->andReturn(1);
        $queued->shouldReceive('release')->once()->with(30);
        $job->setJob($queued);

        app()->call([$job, 'handle']);

        $this->assertSame([(int) $flaky->id], $job->onlyDeviceIds);
        $this->assertNotNull(PushDevice::find($flaky->id), 'a failed send must not deregister the device');
    }

    /**
     * ⚠️ AND THE RETRY IS ONLY FOR THE HANDSETS THAT DID NOT RING. Releasing
     * the whole job would re-notify every device that already succeeded, so a
     * person with a phone and a tablet would get one notification twice
     * because the other device timed out.
     *
     * @return void
     */
    public function test_the_retry_leaves_out_the_devices_that_already_rang(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Partial'], $this->owner);

        $rang = $this->pushDevices->register(
            $this->memberUser,
            PushDevices::APNS,
            'good-device',
            $this->tokenIdFor($this->memberUser)
        );
        $silent = $this->pushDevices->register(
            $this->memberUser,
            PushDevices::FCM,
            'flaky-device',
            $this->tokenIdFor($this->memberUser)
        );

        $this->app->instance(PushSender::class, $this->fakeSender([
            'good-device' => PushResult::SENT,
            'flaky-device' => PushResult::FAILED,
        ]));

        $job = new SendTaskPushNotification($this->member, $this->spaceId, 'assigned', (int) $task->id, 'Partial', 'Owner');

        $queued = \Mockery::mock(\Illuminate\Contracts\Queue\Job::class);
        $queued->shouldReceive('attempts')->andReturn(1);
        $queued->shouldReceive('release')->once();
        $job->setJob($queued);

        app()->call([$job, 'handle']);

        $this->assertSame([(int) $silent->id], $job->onlyDeviceIds);
        $this->assertNotContains((int) $rang->id, $job->onlyDeviceIds ?? []);
    }

    /**
     * ⚠️ AND IT STOPS. The last attempt says so at `error` rather than
     * releasing for ever.
     *
     * @return void
     */
    public function test_the_last_attempt_gives_up_rather_than_releasing(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Gone'], $this->owner);

        $this->pushDevices->register(
            $this->memberUser,
            PushDevices::APNS,
            'flaky-device',
            $this->tokenIdFor($this->memberUser)
        );

        $this->app->instance(PushSender::class, $this->fakeSender(['flaky-device' => PushResult::FAILED]));

        $job = new SendTaskPushNotification($this->member, $this->spaceId, 'assigned', (int) $task->id, 'Gone', 'Owner');

        $queued = \Mockery::mock(\Illuminate\Contracts\Queue\Job::class);
        $queued->shouldReceive('attempts')->andReturn(3);
        $queued->shouldReceive('release')->never();
        $job->setJob($queued);

        app()->call([$job, 'handle']);

        $this->assertTrue(true);
    }

    /**
     * ⚠️ IDS ONLY. The title and body already carry as much content as
     * belongs on a lock screen — see {@see SendTaskPushNotification}'s own
     * docblock on `deliver()` — so the `data` payload the OS stores alongside
     * the notification must carry nothing beyond what is needed to navigate
     * once the app is opened.
     */
    public function test_the_data_payload_carries_ids_only_never_the_tasks_content(): void
    {
        $title = 'Launch the confidential campaign';

        $task = $this->tasks->create($this->spaceId, ['title' => $title], $this->owner);

        $this->pushDevices->register(
            $this->memberUser,
            PushDevices::APNS,
            'device-a',
            $this->tokenIdFor($this->memberUser)
        );

        $fake = $this->fakeSender();
        $this->app->instance(PushSender::class, $fake);

        $this->runJob($this->member, (int) $task->id, $title);

        $this->assertCount(1, $fake->calls);
        $data = $fake->calls[0]['data'];

        $this->assertSame('assigned', $data['event']);
        $this->assertSame((int) $task->id, $data['task_id']);
        $this->assertSame($this->spaceId, $data['space_id']);

        $this->assertArrayNotHasKey('title', $data);
        $this->assertArrayNotHasKey('body', $data);
        $this->assertArrayNotHasKey('subject_line', $data);
        $this->assertArrayNotHasKey('description', $data);

        $this->assertStringNotContainsString($title, (string) json_encode($data));
        $this->assertNull($data['tag'], 'only a reminder carries a tag');
    }

    /**
     * A phone that rings this reminder itself, and said so within 48 h, is
     * skipped; a stale, different or absent report still gets the push, with
     * the tag in `data` for the senders to collapse on.
     * See dev-docs/2026-09-25-phone-local-reminders.md.
     */
    public function test_a_reminder_skips_only_a_device_with_a_fresh_report_holding_its_tag(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Ring once'], $this->owner);
        $tag = 'piju.r.i' . $task->id . '.1790000000';
        $token = $this->tokenIdFor($this->memberUser);

        $this->pushDevices->register($this->memberUser, PushDevices::APNS, 'holds-it', $token, null, [$tag]);
        $this->pushDevices->register($this->memberUser, PushDevices::APNS, 'other-tag', $token, null, ['piju.r.i' . $task->id . '.1790000060']);
        $this->pushDevices->register($this->memberUser, PushDevices::FCM, 'stale', $token, null, [$tag]);
        $this->pushDevices->register($this->memberUser, PushDevices::FCM, 'old-build', $token);
        PushDevice::where('device_token', 'stale')->update(['local_reminders_at' => now()->subHours(49)]);

        $fake = $this->fakeSender();
        $this->app->instance(PushSender::class, $fake);

        app()->call([new SendTaskPushNotification($this->member, $this->spaceId, 'reminder', (int) $task->id, 'Ring once', '', null, $tag), 'handle']);

        $sent = array_map(static fn (array $call): string => $call['device']->device_token, $fake->calls);
        sort($sent);
        $this->assertSame(['old-build', 'other-tag', 'stale'], $sent);
        $this->assertSame($tag, $fake->calls[0]['data']['tag']);

        // Without a tag (any other event) nobody is skipped.
        $fake->calls = [];
        $this->runJob($this->member, (int) $task->id, 'Ring once');
        $this->assertCount(4, $fake->calls);
    }

    /**
     * The tag the send job computed from the CLAIMED row reaches the push job
     * as handed over — never re-read by the job at run time.
     */
    public function test_the_reminder_tag_reaches_the_job_from_the_task_in_hand(): void
    {
        Queue::fake();
        $task = $this->tasks->create($this->spaceId, ['title' => 'Tagged'], $this->owner);

        $this->notifier->remindOne($task, $this->owner, \App\Services\TaskReminder::identifier($task->client_token, (int) $task->id, 1790000000));

        $expected = \App\Services\TaskReminder::identifier($task->client_token, (int) $task->id, 1790000000);
        Queue::assertPushed(SendTaskPushNotification::class, fn (SendTaskPushNotification $job): bool => (fn () => $this->tag)->call($job) === $expected);
    }

    // ----------------------------------------------------------- the driver

    public function test_log_push_sender_returns_sent(): void
    {
        $device = $this->pushDevices->register(
            $this->memberUser,
            PushDevices::APNS,
            'device-a',
            $this->tokenIdFor($this->memberUser)
        );

        $result = (new LogPushSender())->send($device, 'Title', 'Body', [
            'event' => 'assigned',
            'task_id' => 1,
            'space_id' => $this->spaceId,
            'path' => null,
        ]);

        $this->assertSame(PushResult::SENT, $result);
    }

    /**
     * ⚠️ AN UNBOUND PORT THROWS `BindingResolutionException` FROM INSIDE A
     * QUEUED JOB, which becomes a failed job nobody reads —
     * `TasksServiceProvider`'s own docblock names the exact precedent
     * (`GoogleFontManifest` arriving unbound). This test is what would have
     * caught either one.
     *
     * ⚠️ IT USED TO ASSERT `LogPushSender` AND NOW ASSERTS THE ROUTER, which is
     * the same claim one layer out. Phase 6 gave the port two real drivers, so
     * what is bound is {@see PlatformPushSender} — and with no credentials in
     * the environment (which is every test run and every fresh instance) it
     * holds no drivers at all and answers through the log driver for every
     * platform. The thing worth pinning was never the class; it was that a
     * queued job can resolve this and get something that works.
     */
    public function test_the_push_sender_port_is_bound_and_works_with_no_credentials(): void
    {
        $sender = app(PushSender::class);

        $this->assertInstanceOf(PlatformPushSender::class, $sender);
        $this->assertSame([], $sender->configured(), 'a test run must not carry real push credentials');

        $device = $this->pushDevices->register(
            $this->memberUser,
            PushDevices::APNS,
            'device-bound',
            $this->tokenIdFor($this->memberUser)
        );

        $this->assertSame(PushResult::SENT, $sender->send($device, 'Title', 'Body'));
    }

    // --------------------------------------------------------------- helpers

    /**
     * Resolve a fresh {@see SendTaskPushNotification} and call `handle()`
     * exactly as the queue worker would — through the container, so
     * `TaskAccessService` and the bound `PushSender` are method-injected
     * rather than handed in by hand.
     */
    private function runJob(int $userId, int $taskId, string $subjectLine, string $event = 'assigned'): void
    {
        $job = new SendTaskPushNotification($userId, $this->spaceId, $event, $taskId, $subjectLine, 'Owner');

        app()->call([$job, 'handle']);
    }

    /**
     * A recording {@see PushSender} test double, in the shape
     * `LiveBroadcastWiringTest` uses for `TaskLiveBroadcaster`: an anonymous
     * class bound into the container rather than a mock, so the job resolves
     * the exact instance the test inspects afterwards.
     *
     * @param array<string, PushResult> $resultsByToken Verdict to hand back
     *        for a given `device_token`; anything not named answers SENT.
     */
    private function fakeSender(array $resultsByToken = []): PushSender
    {
        return new class ($resultsByToken) implements PushSender {
            /**
             * @var array<int, array{device: PushDevice, title: string, body: string, data: array<string, mixed>}>
             */
            public array $calls = [];

            /** @param array<string, PushResult> $resultsByToken */
            public function __construct(private readonly array $resultsByToken)
            {
            }

            public function send(PushDevice $device, string $title, string $body, array $data = []): PushResult
            {
                $this->calls[] = [
                    'device' => $device,
                    'title' => $title,
                    'body' => $body,
                    'data' => $data,
                ];

                return $this->resultsByToken[$device->device_token] ?? PushResult::SENT;
            }
        };
    }

    /**
     * @param int $adminId
     * @param string $event
     * @param array<string, bool> $channels Overrides on top of the defaults.
     */
    private function want(int $adminId, string $event, array $channels): void
    {
        $matrix = $this->preferences->for($adminId);
        $matrix[$event] = $channels + $matrix[$event];

        $this->preferences->save($adminId, $matrix);
    }

    /**
     * Mint a real Sanctum token for `$user` and return its
     * `personal_access_tokens.id` — the only value `PushDevices::register()`'s
     * `$tokenId` may honestly hold now that the column is a `NOT NULL`
     * cascading foreign key. Mirrors `PushDeviceTest::tokenIdFor()`.
     */
    private function tokenIdFor(User $user, string $name = 'phone'): int
    {
        $token = $this->deviceTokens->mint($user, $name, [DeviceTokens::READ]);

        [$id] = explode('|', $token->plainTextToken, 2);

        return (int) $id;
    }
}
