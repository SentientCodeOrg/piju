<?php

namespace SentientOS\Tests\Tasks;

use App\Contracts\HostClock;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\TaskReminder as TaskReminderRow;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskReminders;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\BrowserTimezone;
use App\Support\Tenancy\TenantContext;
use DateTime;
use DateTimeZone;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Whose o'clock a reminder is armed in.
 *
 * `tasks.due_time` is a `time` column — a FLOATING wall clock, correctly never
 * converted — and `tasks.remind_at` is a `timestamptz`, an INSTANT. Something
 * has to say whose day the first one belongs to before the second can hold it,
 * and until 2026-09-15 nothing did: the subtraction ran in UTC and its digits
 * were stored as though they were already the moment. A task due at 09:00 with
 * half an hour's notice nudged a Rome reader at 10:30 — ninety minutes AFTER
 * it was due — and a New York one at 04:30, in the middle of the night.
 *
 * ⚠️ AND NO GREEN SUITE COULD HAVE TOLD ANYBODY. `phpunit.xml` pins
 * `PIJU_TIMEZONE=UTC` and no fixture writes `users.timezone`, so the reader's
 * clock and the process clock agree and every rendered assertion passes either
 * way — the trap {@see ReaderClockTest} states at length. Every test in THIS
 * file therefore writes the column, and most of them write a different one per
 * person, because a matrix of one zone is not a matrix.
 *
 * ⚠️ THE STORED VALUE IS READ BACK IN UTC AND THEN IN THE READER'S ZONE, both.
 * The first is what the scan compares against; the second is the sentence a
 * person would say about their own morning, and it is the one that was wrong.
 *
 * ⚠️ ON `task_reminders` ROWS since R1 of
 * dev-docs/2026-09-25-multiple-task-reminders.md: {@see taskFor()} gives the
 * creator their own row when a fixture names an offset, and the instant read
 * back is that row's. Reassignment moves no reminder any
 * more (decision 5) — {@see \Tests\Feature\TaskRemindersTest} pins that — so
 * the old "the zone follows the assignee" cases are gone with the rule.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/TaskReminderZoneTest.php
 */
final class TaskReminderZoneTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;

    private User $owner;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildTaskSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    /**
     * ⚠️ THE MEASUREMENT. Half an hour before a nine o'clock task, for four
     * people on four continents, each of whom means their own half past eight.
     * Only the UTC row passed before this change; the other three were out by
     * their own offset, one of them by nine hours.
     */
    public function test_a_task_is_armed_in_its_recipients_own_zone(): void
    {
        $expected = [
            'Europe/Rome' => '2026-09-15 06:30:00',
            'America/New_York' => '2026-09-15 12:30:00',
            // The day BEFORE in UTC, which is what an instant can say and a
            // floating wall clock cannot.
            'Asia/Tokyo' => '2026-09-14 23:30:00',
            'UTC' => '2026-09-15 08:30:00',
        ];

        foreach ($expected as $zone => $instant) {
            $reader = $this->readerIn($zone);

            $task = $this->taskFor($reader, [
                'due_date' => '2026-09-15',
                'due_time' => '09:00',
                'reminder_offset_minutes' => 30,
            ]);

            $this->assertSame($instant, $this->armedInstant($task), "a reader in {$zone} was armed at the wrong instant");

            $this->assertSame(
                '2026-09-15 08:30:00',
                $this->readIn($task, $zone),
                "a reader in {$zone} is not nudged at half past eight their own time"
            );
        }
    }

    /**
     * ⚠️ AND A REASSIGNMENT MUST NOT RE-MAIL ANYBODY. The row is the creator's
     * and stays theirs, instant and claim both — a hand-off is not a
     * reschedule.
     */
    public function test_reassigning_inside_one_zone_leaves_a_delivered_reminder_alone(): void
    {
        $creator = $this->readerIn('Europe/Rome');
        $colleague = $this->readerIn('Europe/Rome');
        $this->member($colleague);

        $task = $this->taskFor($creator, [
            'due_date' => '2026-09-15',
            'due_time' => '09:00',
            'reminder_offset_minutes' => 30,
        ]);
        $this->markDelivered($task);

        $this->tasks->assign($task->fresh(), (int) $colleague->id, (int) $creator->id);

        $fresh = $task->fresh();

        $this->assertSame('2026-09-15 06:30:00', $this->armedInstant($task));
        $this->assertNotNull($this->sentAt($fresh), 'a hand-off inside one zone re-delivered a reminder');
    }

    /**
     * ⚠️ A ZONE CAN MOVE NOW, WHICH IS NEW. `users.timezone` was write-once
     * until a consent bar and a standing `timezone_auto` preference started
     * overwriting it — so every armed reminder of that person's is suddenly
     * computed in a zone they have left.
     */
    public function test_a_reader_changing_their_zone_recomputes_their_armed_reminders(): void
    {
        $reader = $this->readerIn('Europe/Rome');

        $task = $this->taskFor($reader, [
            'due_date' => '2026-09-15',
            'due_time' => '09:00',
            'reminder_offset_minutes' => 30,
        ]);

        $this->assertSame('2026-09-15 06:30:00', $this->armedInstant($task));

        $moved = app(TaskReminders::class)->recomputeRemindersForReader((int) $reader->id, new DateTimeZone('Asia/Tokyo'));

        $this->assertSame(1, $moved);
        $this->assertSame('2026-09-14 23:30:00', $this->armedInstant($task));
        $this->assertSame('2026-09-15 08:30:00', $this->readIn($task, 'Asia/Tokyo'));

        // Idempotent: asking again with the same zone writes nothing.
        $this->assertSame(0, app(TaskReminders::class)->recomputeRemindersForReader((int) $reader->id, new DateTimeZone('Asia/Tokyo')));
    }

    /**
     * And the sweep is wired to the door a reader actually presses: the consent
     * bar and the standing preference both post here.
     */
    public function test_the_consent_endpoint_recomputes_the_readers_reminders(): void
    {
        $reader = $this->readerIn('Europe/Rome');

        $task = $this->taskFor($reader, [
            'due_date' => '2026-09-15',
            'due_time' => '09:00',
            'reminder_offset_minutes' => 30,
        ]);

        $this->assertSame('2026-09-15 06:30:00', $this->armedInstant($task));

        $this->actingAs($reader)
            ->postJson('/account/timezone', ['timezone' => 'Asia/Tokyo', 'consent' => true])
            ->assertStatus(200)
            ->assertJson(['ok' => true, 'accepted' => true, 'stored' => 'Asia/Tokyo']);

        $this->assertSame(
            '2026-09-14 23:30:00',
            $this->armedInstant($task),
            'the reader moved to Tokyo and their reminder stayed in Rome'
        );
    }

    /**
     * ⚠️ AND SO IS THE PHONE'S DOOR, WHICH IS A THIRD ONE. `PATCH
     * /api/v1/profile` writes `users.timezone` straight through the model,
     * reaching neither {@see \App\Support\BrowserTimezone} nor the web form —
     * so a reader who lands in another country and lets their phone save it
     * would otherwise keep every reminder in the zone they left.
     */
    public function test_the_api_profile_save_recomputes_the_readers_reminders(): void
    {
        $reader = $this->readerIn('Europe/Rome');

        $task = $this->taskFor($reader, [
            'due_date' => '2026-09-15',
            'due_time' => '09:00',
            'reminder_offset_minutes' => 30,
        ]);

        $this->assertSame('2026-09-15 06:30:00', $this->armedInstant($task));

        $this->patchJson(
            '/api/v1/profile',
            ['timezone' => 'Asia/Tokyo'],
            ['Authorization' => 'Bearer ' . $reader->createToken('probe')->plainTextToken]
        )->assertStatus(200);

        $this->assertSame(
            '2026-09-14 23:30:00',
            $this->armedInstant($task),
            'the phone moved its reader to Tokyo and their reminder stayed in Rome'
        );
    }

    /**
     * ⚠️ THE FOURTH DOOR, AND THE ONE A QUEUED DESKTOP USES: `profile.preferences`
     * shares `ProfileWrite` with the PATCH above, so a zone change re-arms — and a
     * REPLAY of the same command must not sweep again. The spy counts calls
     * because the same instant would hide a second sweep.
     */
    public function test_the_profile_preferences_command_recomputes_once_and_a_replay_does_not(): void
    {
        $reader = $this->readerIn('Europe/Rome');

        $task = $this->taskFor($reader, [
            'due_date' => '2026-09-15',
            'due_time' => '09:00',
            'reminder_offset_minutes' => 30,
        ]);

        $real = app(TaskReminders::class);
        $calls = 0;
        $spy = \Mockery::mock($real)->makePartial();
        $spy->shouldReceive('recomputeRemindersForReader')->andReturnUsing(
            function (...$args) use ($real, &$calls) {
                $calls++;

                return $real->recomputeRemindersForReader(...$args);
            }
        );
        $this->app->instance(TaskReminders::class, $spy);

        $token = $reader->createToken('probe')->plainTextToken;

        foreach ([1, 2] as $_) {
            $this->app['auth']->forgetGuards();
            $this->postJson('/api/v1/tasks/commands', [
                'commands' => [['id' => 'z1', 'type' => 'profile.preferences', 'args' => ['timezone' => 'Asia/Tokyo']]],
            ], ['Authorization' => 'Bearer ' . $token])
                ->assertOk()
                ->assertJsonPath('results.0.status', 'ok');
        }

        $this->assertSame(1, $calls, 'one zone change is one sweep, however often the queue replays it');
        $this->assertSame('2026-09-14 23:30:00', $this->armedInstant($task));
    }

    /**
     * ⚠️ AND A POST THAT MOVES NOTHING SWEEPS NOTHING. `learn-timezone.js`
     * posts to that endpoint once per full document load while `timezone_auto`
     * is on, so the ordinary case has to cost nothing at all — which is why
     * {@see \App\Support\BrowserTimezone::overwriteCleaned()} asks "is this
     * different" in the UPDATE rather than rewriting the row and reporting one
     * affected either way.
     */
    public function test_re_posting_the_same_zone_disturbs_nothing(): void
    {
        $reader = $this->readerIn('Europe/Rome');

        $task = $this->taskFor($reader, [
            'due_date' => '2026-09-15',
            'due_time' => '09:00',
            'reminder_offset_minutes' => 30,
        ]);

        // ⚠️ DELIBERATELY WRONG ON THE ROW, AND DELIBERATELY STILL ARMED. The
        // sweep skips a delivered reminder, so marking this one delivered
        // would make the assertion below pass for the wrong reason — "the
        // sweep did not run" and "the sweep ran and agreed" have to be
        // distinguishable, and only a row the sweep WOULD correct can tell
        // them apart.
        DB::table('task_reminders')->where('task_id', $task->id)->update(['remind_at' => '2020-01-01 00:00:00']);

        $this->actingAs($reader)
            ->postJson('/account/timezone', ['timezone' => 'Europe/Rome', 'consent' => true])
            ->assertStatus(200)
            ->assertJson(['ok' => true, 'accepted' => true]);

        $this->assertSame('2020-01-01 00:00:00', $this->armedInstant($task), 'a no-op post swept the reader\'s reminders');
    }

    /**
     * ⚠️ R3 review M2: A READER IN TWO WORKSPACES. Reads span both, but a save
     * is checked against the ACTIVE one, so the other workspace's row answered
     * 42501 — swallowed by both profile doors. Each row is written in its own
     * workspace, and the active one is put back afterwards.
     */
    public function test_a_zone_change_moves_the_readers_reminders_in_every_workspace(): void
    {
        $reader = $this->readerIn('Europe/Rome');
        $here = $this->taskFor($reader, ['due_date' => '2026-09-15', 'due_time' => '09:00', 'reminder_offset_minutes' => 30]);
        $there = $this->taskElsewhere($reader);

        $this->assertSame('2026-09-15 06:30:00', $this->armedInstant($there));

        $moved = app(TaskReminders::class)->recomputeRemindersForReader((int) $reader->id, new DateTimeZone('Asia/Tokyo'));

        $this->assertSame(2, $moved);
        $this->assertSame('2026-09-14 23:30:00', $this->armedInstant($here));
        $this->assertSame('2026-09-14 23:30:00', $this->armedInstant($there), 'the other workspace\'s reminder stayed in Rome');
        $this->assertSame(TestCase::TENANT, TenantContext::active(), 'the sweep left the connection in another workspace');
    }

    /**
     * ⚠️ R3 review L1: THE SIGN-IN DOOR. {@see BrowserTimezone::remember()}
     * fills a null zone before any tenant context exists; it now applies the
     * reader's own memberships for the sweep, then puts the empty context back.
     */
    public function test_the_sign_in_zone_fill_moves_the_readers_reminders(): void
    {
        $reader = $this->admin('newcomer');
        $this->access->flush();
        $task = $this->taskFor($reader, ['due_date' => '2026-09-15', 'due_time' => '09:00', 'reminder_offset_minutes' => 30]);
        $there = $this->taskElsewhere($reader);
        $before = $this->armedInstant($task);

        TenantContext::clear();
        $this->app->forgetInstance(HostClock::class);

        $this->assertTrue(BrowserTimezone::remember((int) $reader->id, 'Asia/Tokyo'));

        $this->assertSame(0, TenantContext::active(), 'the sign-in door left a context behind');
        TenantContext::apply(TenantContext::membershipsFor((int) $reader->id), TestCase::TENANT);
        $this->assertNotSame('2026-09-14 23:30:00', $before);
        $this->assertSame('2026-09-14 23:30:00', $this->armedInstant($task));
        $this->assertSame('2026-09-14 23:30:00', $this->armedInstant($there));

        // A zone already on the row: nothing filled, nothing swept.
        TenantContext::clear();
        $this->assertFalse(BrowserTimezone::remember((int) $reader->id, 'Europe/Rome'));
    }

    /** A task with the reader's own 30-minute reminder, in a second workspace of theirs. */
    private function taskElsewhere(User $reader): Task
    {
        $other = $this->secondWorkspace('Elsewhere', $reader);
        TenantContext::actIn($other);
        $this->access->flush();

        try {
            $space = $this->spaces->create(['name' => 'Elsewhere board'], (int) $reader->id);
            $task = $this->tasks->create((int) $space->id, ['title' => 'Over there', 'due_date' => '2026-09-15', 'due_time' => '09:00'], (int) $reader->id);
            app(TaskReminders::class)->replace($task, (int) $reader->id, [['offset' => 30]]);
        } finally {
            TenantContext::actIn(TestCase::TENANT);
            $this->access->flush();
        }

        return $task;
    }

    /**
     * And the sweep does not even look at a delivered row: moving its instant
     * changes nothing the scan will ever read, and the work is what keeps the
     * sweep cheap enough to run on the request that caused it.
     */
    public function test_the_sweep_passes_over_delivered_completed_and_deleted_rows(): void
    {
        $reader = $this->readerIn('Europe/Rome');

        $delivered = $this->taskFor($reader, ['due_date' => '2026-09-15', 'due_time' => '09:00', 'reminder_offset_minutes' => 30]);
        $done = $this->taskFor($reader, ['due_date' => '2026-09-15', 'due_time' => '09:00', 'reminder_offset_minutes' => 30]);
        $gone = $this->taskFor($reader, ['due_date' => '2026-09-15', 'due_time' => '09:00', 'reminder_offset_minutes' => 30]);
        $armed = $this->taskFor($reader, ['due_date' => '2026-09-15', 'due_time' => '09:00', 'reminder_offset_minutes' => 30]);

        $this->markDelivered($delivered);
        DB::table('tasks')->where('id', $done->id)->update(['completed_at' => now()]);
        DB::table('tasks')->where('id', $gone->id)->update(['deleted_at' => now()]);

        $this->assertSame(
            1,
            app(TaskReminders::class)->recomputeRemindersForReader((int) $reader->id, new DateTimeZone('Asia/Tokyo')),
            'the sweep touched a row nothing will ever deliver'
        );

        $this->assertSame('2026-09-14 23:30:00', $this->armedInstant($armed));
        $this->assertSame('2026-09-15 06:30:00', $this->armedInstant($delivered));
        $this->assertSame('2026-09-15 06:30:00', $this->armedInstant($done));
        $this->assertSame('2026-09-15 06:30:00', $this->armedInstant($gone));
    }

    /**
     * ⚠️ "THE DAY BEFORE" IS THE SAME TIME OF DAY ACROSS A CLOCK CHANGE, and
     * the stored instants are therefore 25 hours apart in spring and 23 in
     * autumn. A zone-aware subtraction would answer 08:00 and 10:00 instead —
     * a reminder that reads wrong beside the task it belongs to.
     */
    public function test_the_day_before_keeps_its_time_of_day_across_a_clock_change(): void
    {
        $reader = $this->readerIn('Europe/Rome');

        $spring = $this->taskFor($reader, ['due_date' => '2026-03-29', 'due_time' => '09:00', 'reminder_offset_minutes' => 1440]);
        $autumn = $this->taskFor($reader, ['due_date' => '2026-10-25', 'due_time' => '09:00', 'reminder_offset_minutes' => 1440]);

        $this->assertSame('2026-03-28 08:00:00', $this->armedInstant($spring));
        $this->assertSame('2026-03-28 09:00:00', $this->readIn($spring, 'Europe/Rome'));

        $this->assertSame('2026-10-24 07:00:00', $this->armedInstant($autumn));
        $this->assertSame('2026-10-24 09:00:00', $this->readIn($autumn, 'Europe/Rome'));
    }

    /**
     * ⚠️ AN HOUR THE READER'S DAY NEVER SHOWS, AND THE LOOP IT USED TO CAUSE.
     * 02:00-02:59 does not exist in Rome on the spring Sunday, so a trigger
     * landing inside it is resolved forward to a real instant on the way in —
     * once, deterministically — and the column then hands back exactly what was
     * computed. When those two disagreed, every later save of the task read as
     * a reschedule, cleared the claim, and re-delivered one reminder on every
     * edit.
     */
    public function test_a_wall_clock_the_zone_cannot_hold_round_trips_without_re_arming(): void
    {
        $reader = $this->readerIn('Europe/Rome');

        $task = $this->taskFor($reader, [
            'due_date' => '2026-03-29',
            'due_time' => '03:00',
            'reminder_offset_minutes' => 30,
        ]);

        $this->assertSame('2026-03-29 01:30:00', $this->armedInstant($task));
        $this->assertSame('2026-03-29 03:30:00', $this->readIn($task, 'Europe/Rome'));

        $this->markDelivered($task);

        // Three saves that move nothing. Each one recomputes the trigger and
        // compares it against the stored one; a single mismatch clears the
        // claim and the reader hears about this moment again.
        foreach (['One', 'Two', 'Three'] as $title) {
            $this->tasks->update($task->fresh(), ['title' => $title], (int) $reader->id);
        }

        $fresh = $task->fresh();

        $this->assertSame('2026-03-29 01:30:00', $this->armedInstant($task));
        $this->assertNotNull($this->sentAt($fresh), 'a wall clock the zone cannot hold re-armed on every save');
    }

    /**
     * The same claim on the autumn Sunday, where the awkward hour happens twice
     * rather than not at all — a resolver free to pick either occurrence would
     * answer differently on alternate saves and re-arm for ever.
     */
    public function test_an_hour_that_happens_twice_also_round_trips(): void
    {
        $reader = $this->readerIn('Europe/Rome');

        $task = $this->taskFor($reader, [
            'due_date' => '2026-10-25',
            'due_time' => '03:00',
            'reminder_offset_minutes' => 30,
        ]);
        $this->markDelivered($task);

        $this->assertSame('2026-10-25 01:30:00', $this->armedInstant($task));

        $this->tasks->update($task->fresh(), ['title' => 'Still the same task'], (int) $reader->id);

        $this->assertSame('2026-10-25 01:30:00', $this->armedInstant($task));
        $this->assertNotNull($this->sentAt($task));
    }

    /**
     * What the column holds, in UTC, however the session happens to spell it.
     *
     * @param Task $task
     * @return string|null
     */
    private function armedInstant(Task $task): ?string
    {
        return $this->row($task)?->remind_at?->copy()->setTimezone('UTC')->format('Y-m-d H:i:s');
    }

    /** The creator's own row. */
    private function row(Task $task): ?TaskReminderRow
    {
        return TaskReminderRow::query()->where('task_id', $task->id)->where('user_id', $task->created_by)->first();
    }

    private function sentAt(Task $task): ?\Illuminate\Support\Carbon
    {
        return $this->row($task)?->sent_at;
    }

    /**
     * The same moment, on one person's own wall — the sentence they would say
     * about their morning, which is what was wrong.
     *
     * @param Task $task
     * @param string $zone
     * @return string
     */
    private function readIn(Task $task, string $zone): string
    {
        return (new DateTime((string) $this->armedInstant($task), new DateTimeZone('UTC')))
            ->setTimezone(new DateTimeZone($zone))
            ->format('Y-m-d H:i:s');
    }

    /**
     * A person whose days are measured somewhere in particular.
     *
     * ⚠️ THE MEMO IS DROPPED WITH THE WRITE. {@see \App\Support\Clock} is a
     * singleton and remembers a reader's zone for the life of the container, so
     * a fixture that wrote the column after anything had asked would be tested
     * against the answer it is trying to replace.
     *
     * @param string $zone
     * @return User
     */
    private function readerIn(string $zone): User
    {
        static $seq = 0;

        $user = $this->admin('reader' . (++$seq));
        $this->moveZone($user, $zone);
        $this->access->flush();

        return $user->fresh();
    }

    /**
     * @param User $user
     * @param string $zone
     * @return void
     */
    private function moveZone(User $user, string $zone): void
    {
        DB::table('users')->where('id', $user->id)->update(['timezone' => $zone]);

        $this->app->forgetInstance(HostClock::class);
    }

    /**
     * @param User $user
     * @return void
     */
    private function member(User $user): void
    {
        $this->spaces->addMember(
            Space::findOrFail($this->spaceId),
            (int) $user->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();
    }

    /**
     * @param User $creator
     * @param array<string, mixed> $attributes
     * @return Task
     */
    private function taskFor(User $creator, array $attributes): Task
    {
        $this->member($creator);
        $offset = $attributes['reminder_offset_minutes'] ?? null;
        unset($attributes['reminder_offset_minutes']);

        $task = $this->tasks->create(
            $this->spaceId,
            $attributes + ['title' => 'Book the venue'],
            (int) $creator->id
        );

        if ($offset !== null) {
            app(TaskReminders::class)->replace($task, (int) $creator->id, [['offset' => $offset]]);
        }

        return $task;
    }

    /**
     * Mark a reminder as already delivered, the way `tasks:send-reminders`
     * would — straight to the row, because the claim belongs to the sender.
     *
     * @param Task $task
     * @return void
     */
    private function markDelivered(Task $task): void
    {
        DB::table('task_reminders')->where('task_id', $task->id)->update(['sent_at' => now()]);
    }
}
