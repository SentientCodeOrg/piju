<?php

namespace Tests\Feature;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `task.log_time` over `POST /api/v1/tasks/commands` — batch S2 of
 * dev-docs/2026-09-23-mobile-focus.md (D10).
 *
 * ⚠️ THE TOKEN IS THE REPLAY STORY. A resend with the same `client_token`
 * answers with the entry already filed, withdrawn or not, so a phone that
 * lost the answer — or filed one run from two code paths — makes one row.
 * That the entry lands in the task's own workspace is pinned in
 * {@see WritingAnywhereWithoutSwitchingTest}.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/TimeLogCommandApiTest.php
 */
final class TimeLogCommandApiTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private User $owner;
    private int $spaceId = 0;
    private int $taskId = 0;
    private TaskService $tasks;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = $tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();

        $this->taskId = (int) $tasks->create($this->spaceId, ['title' => 'Book the venue'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    /** @param array<string, mixed> $overrides */
    private function logTime(User $user, array $overrides = []): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->postJson('/api/v1/tasks/commands', [
            'commands' => [['id' => 'c1', 'type' => 'task.log_time', 'args' => $overrides + [
                'task_id' => $this->taskId,
                'minutes' => 25,
                'entry_date' => '2026-09-23',
                'note' => 'Focus',
                'client_token' => 'run-token-1',
            ]]],
        ], ['Authorization' => 'Bearer ' . $user->createToken('probe')->plainTextToken])->assertOk();
    }

    private function entries(): int
    {
        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), self::TENANT);

        return DB::table('time_entries')->where('task_id', $this->taskId)->count();
    }

    public function test_an_entry_is_filed_and_answers_its_id_and_the_total(): void
    {
        $response = $this->logTime($this->owner);

        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertSame(25, $response->json('results.0.data.total_minutes'));
        $this->assertSame(1, $this->entries());
        $this->assertSame(
            ['minutes' => 25, 'entry_date' => '2026-09-23', 'note' => 'Focus', 'user_id' => (int) $this->owner->id],
            (array) DB::table('time_entries')->where('id', $response->json('results.0.data.entry_id'))
                ->first(['minutes', 'entry_date', 'note', 'user_id'])
        );
    }

    public function test_a_replay_with_the_same_token_makes_one_row(): void
    {
        $first = $this->logTime($this->owner);
        $second = $this->logTime($this->owner);

        $this->assertSame('ok', $second->json('results.0.status'));
        $this->assertSame($first->json('results.0.data.entry_id'), $second->json('results.0.data.entry_id'));
        $this->assertSame(1, $this->entries());
    }

    /** ⚠️ WITHDRAWN IS STILL FILED: the lookup reads the bin (`entryForToken()`). */
    public function test_a_replay_against_a_withdrawn_entry_makes_no_second_row(): void
    {
        $id = (int) $this->logTime($this->owner)->json('results.0.data.entry_id');
        DB::table('time_entries')->where('id', $id)->update(['deleted_at' => now()]);

        $again = $this->logTime($this->owner);

        $this->assertSame('ok', $again->json('results.0.status'));
        $this->assertSame($id, (int) $again->json('results.0.data.entry_id'));
        $this->assertSame(1, $this->entries());
    }

    /**
     * ⚠️ THE TOKEN ANSWERS WITH WHAT IT FILED, WHEREVER THAT WAS, so the same
     * token on another task is refused rather than passed off as its entry.
     */
    public function test_a_token_reused_on_another_task_is_409_and_writes_nothing(): void
    {
        $filed = (int) $this->logTime($this->owner)->json('results.0.data.entry_id');
        $other = (int) $this->tasks->create($this->spaceId, ['title' => 'Print the menus'], (int) $this->owner->id)->id;
        $this->access->flush();

        $response = $this->logTime($this->owner, ['task_id' => $other]);

        $this->assertSame('duplicate_token', $response->json('results.0.error.code'));
        $this->assertSame(409, $response->json('results.0.error.http_status'));
        $this->assertSame(1, $this->entries());
        $this->assertSame(0, DB::table('time_entries')->where('task_id', $other)->count());
        $this->assertSame($this->taskId, (int) DB::table('time_entries')->where('id', $filed)->value('task_id'));
    }

    public function test_a_missing_token_is_422_and_writes_nothing(): void
    {
        $response = $this->logTime($this->owner, ['client_token' => null]);

        $this->assertSame('invalid_args', $response->json('results.0.error.code'));
        $this->assertSame(0, $this->entries());
    }

    /**
     * @return array<string, array{0: array<string, mixed>}>
     */
    public static function outOfRange(): array
    {
        return [
            'under a minute' => [['minutes' => 0]],
            'past the day' => [['minutes' => 1441]],
            'no date' => [['entry_date' => '23/09/2026']],
            'long token' => [['client_token' => str_repeat('x', 65)]],
        ];
    }

    /**
     * @param array<string, mixed> $bad
     */
    #[DataProvider('outOfRange')]
    public function test_an_out_of_range_value_is_422_and_writes_nothing(array $bad): void
    {
        $response = $this->logTime($this->owner, $bad);

        $this->assertSame('invalid_args', $response->json('results.0.error.code'));
        $this->assertSame(0, $this->entries());
    }

    public function test_a_viewer_is_403_and_writes_nothing(): void
    {
        $viewer = $this->admin('viewer');
        $this->spaces->addMember(Space::find($this->spaceId), (int) $viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        $this->access->flush();

        $response = $this->logTime($viewer);

        $this->assertSame('forbidden', $response->json('results.0.error.code'));
        $this->assertSame(403, $response->json('results.0.error.http_status'));
        $this->assertSame(0, $this->entries());
    }

    public function test_a_stranger_is_404_not_a_leak(): void
    {
        $response = $this->logTime($this->admin('stranger'));

        $this->assertSame('not_found', $response->json('results.0.error.code'));
        $this->assertSame(0, $this->entries());
    }
}
