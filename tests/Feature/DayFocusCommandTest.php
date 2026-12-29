<?php

namespace Tests\Feature;

use App\Contracts\HostClock;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Carbon\CarbonImmutable;
use DateTimeZone;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * `day.priority` and `week.intentions` (dev-docs/2026-10-19-home-week-and-day-focus.md, P1):
 * person-scoped, whole states, and a replay lands on the day or week it names.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/DayFocusCommandTest.php
 */
final class DayFocusCommandTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    private User $owner;
    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private Space $board;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();
        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->owner = $this->admin('owner');
        $this->access->flush();
        $this->board = $this->spaces->create(['name' => 'Team', 'visibility' => 'private'], (int) $this->owner->id);
        $this->access->flush();

        $this->clockAt(CarbonImmutable::create(2026, 10, 19, 10, 0, 0, 'Europe/Rome'));
    }

    /** The host clock, fixed at `$now` in Rome. The default is Monday 19 October 2026, mid-morning. */
    private function clockAt(CarbonImmutable $now): void
    {
        $this->app->bind(HostClock::class, fn (): HostClock => new class ($now) implements HostClock {
            public function __construct(private CarbonImmutable $now)
            {
            }

            public function timezoneFor(int $userId): DateTimeZone
            {
                return new DateTimeZone('Europe/Rome');
            }

            public function nowFor(int $userId): CarbonImmutable
            {
                return $this->now;
            }
        });
    }

    /** @param array<string, mixed> $args */
    private function send(string $type, array $args, array $headers = []): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();
        $this->flushApiRoute('api.v1.tasks.commands');

        return $this->postJson('/api/v1/tasks/commands', ['commands' => [
            ['id' => 'c1', 'type' => $type, 'args' => $args],
        ]], $this->headers($headers))->assertOk();
    }

    /** @return array<string, array{0: string, 1: int|null}> day => [title, task_id] */
    private function priorities(): array
    {
        return DB::table('day_priorities')->where('user_id', (int) $this->owner->id)->orderBy('day')->get()
            ->mapWithKeys(fn ($r): array => [substr((string) $r->day, 0, 10) => [$r->title, $r->task_id === null ? null : (int) $r->task_id]])->all();
    }

    private function task(): int
    {
        $id = (int) $this->tasks->create((int) $this->board->id, ['title' => 'Ship'], (int) $this->owner->id)->id;
        $this->access->flush();

        return $id;
    }

    public function test_yesterday_lands_on_yesterday_and_todays_row_is_untouched(): void
    {
        $this->send('day.priority', ['day' => '2026-10-19', 'title' => 'Today', 'task_id' => null])
            ->assertJsonPath('results.0.status', 'ok');
        $this->send('day.priority', ['day' => '2026-10-18', 'title' => 'Last night', 'task_id' => null])
            ->assertJsonPath('results.0.status', 'ok');

        $this->assertSame(['2026-10-18' => ['Last night', null], '2026-10-19' => ['Today', null]], $this->priorities());
    }

    public function test_the_ceiling_is_today_plus_two(): void
    {
        $this->send('day.priority', ['day' => '2026-10-21', 'title' => 'Far west', 'task_id' => null])
            ->assertJsonPath('results.0.status', 'ok');
        $this->send('day.priority', ['day' => '2026-10-22', 'title' => 'Too far', 'task_id' => null])
            ->assertJsonPath('results.0.status', 'error')
            ->assertJsonPath('results.0.error.code', 'future_day');

        $this->assertSame(['2026-10-21'], array_keys($this->priorities()));
    }

    public function test_a_replay_with_its_key_is_answered_from_the_first_and_a_null_title_clears(): void
    {
        $args = ['day' => '2026-10-19', 'title' => 'Once', 'task_id' => null];
        $key = ['X-Idempotency-Key' => bin2hex(random_bytes(16))];
        $this->send('day.priority', $args, $key);

        // The row changes behind the key's back: only the replay layer, answering without running the command again,
        // leaves it alone (a bare re-run would write 'Once' back, whole-state or not).
        DB::table('day_priorities')->where('user_id', (int) $this->owner->id)->update(['title' => 'Edited since']);
        $this->send('day.priority', $args, $key)->assertHeader('X-Idempotent-Replay');
        $this->assertSame(['2026-10-19' => ['Edited since', null]], $this->priorities());

        $this->send('day.priority', ['day' => '2026-10-19', 'title' => null, 'task_id' => null]);
        $this->assertSame([], $this->priorities());
    }

    public function test_an_invisible_task_id_stores_the_sentence_unlinked(): void
    {
        $stranger = $this->admin('stranger');
        $this->access->flush();
        $theirs = (int) $this->tasks->create(
            (int) $this->spaces->create(['name' => 'Theirs', 'visibility' => 'private'], (int) $stranger->id)->id,
            ['title' => 'Not yours'],
            (int) $stranger->id
        )->id;
        $this->access->flush();

        $this->send('day.priority', ['day' => '2026-10-19', 'title' => 'Words kept', 'task_id' => $theirs])
            ->assertJsonPath('results.0.status', 'ok');

        $this->assertSame(['2026-10-19' => ['Words kept', null]], $this->priorities());
    }

    public function test_under_the_default_workspaces_header_a_task_in_a_second_workspace_is_linked(): void
    {
        $tenant = $this->secondWorkspace('Other', $this->owner);
        TenantContext::actIn($tenant);
        $this->access->flush();
        $far = $this->spaces->create(['name' => 'Far', 'visibility' => 'private'], (int) $this->owner->id);
        $farTask = (int) $this->tasks->create((int) $far->id, ['title' => 'Far'], (int) $this->owner->id)->id;
        TenantContext::actIn(self::TENANT);
        \App\Support\Tenancy\DefaultWorkspace::set((int) $this->owner->id, self::TENANT);

        $this->send('day.priority', ['day' => '2026-10-19', 'title' => 'Far', 'task_id' => $farTask], ['X-Tenant-Id' => (string) self::TENANT])
            ->assertJsonPath('results.0.status', 'ok');

        $this->assertSame(['2026-10-19' => ['Far', $farTask]], $this->priorities());
    }

    public function test_a_missing_task_id_key_is_a_validation_refusal(): void
    {
        $this->send('day.priority', ['day' => '2026-10-19', 'title' => 'No link key'])
            ->assertJsonPath('results.0.status', 'error');

        $this->assertSame([], $this->priorities());
    }

    public function test_week_intentions_write_the_named_week_blanks_dropped_five_kept(): void
    {
        $this->send('week.intentions', ['monday' => '2026-10-19', 'titles' => ['A', '  ', 'B', 'C', 'D', 'E', 'F']])
            ->assertJsonPath('results.0.status', 'ok');
        $this->send('week.intentions', ['monday' => '2026-10-19', 'titles' => ['A', '  ', 'B', 'C', 'D', 'E', 'F']]);

        $this->assertSame(
            ['A', 'B', 'C', 'D', 'E'],
            DB::table('week_intentions')->where('user_id', (int) $this->owner->id)->orderBy('position')->pluck('title')->all()
        );
    }

    public function test_a_device_east_of_the_account_may_write_its_next_week(): void
    {
        // Saturday 24 October in the account's zone; a device far east is already on Monday 26th, and its "next week" is 2 November.
        $this->clockAt(CarbonImmutable::create(2026, 10, 24, 10, 0, 0, 'Europe/Rome'));

        $this->send('week.intentions', ['monday' => '2026-11-02', 'titles' => ['Next week']])
            ->assertJsonPath('results.0.status', 'ok');
        $this->send('week.intentions', ['monday' => '2026-11-09', 'titles' => ['Too far']])
            ->assertJsonPath('results.0.status', 'error');

        $this->assertSame(['Next week'], DB::table('week_intentions')->where('user_id', (int) $this->owner->id)->pluck('title')->all());
    }

    public function test_a_non_monday_and_a_week_two_ahead_are_refused(): void
    {
        $this->send('week.intentions', ['monday' => '2026-10-20', 'titles' => ['A']])
            ->assertJsonPath('results.0.status', 'error')
            ->assertJsonPath('results.0.error.code', 'invalid');
        $this->send('week.intentions', ['monday' => '2026-11-02', 'titles' => ['A']])
            ->assertJsonPath('results.0.status', 'error');

        $this->assertSame(0, DB::table('week_intentions')->count());
    }
}
