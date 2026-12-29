<?php

namespace Tests\Feature;

use App\Models\Activity;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskRecurrenceService;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskTimeService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * S1 of dev-docs/2026-09-23-mobile-web-parity.md: `task.repeat`,
 * `task.approve`, `time.delete`, the feed's `recurrence`/`approval_status`/
 * `time_entries`, and the online-only mounts (D6, D9, D16, D22).
 *
 * Every command is replayed and lands where it first did; every id from a
 * workspace the caller is not in answers 404.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/MobileParityApiTest.php
 */
final class MobileParityApiTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private User $owner;
    private int $spaceId = 0;
    private int $taskId = 0;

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

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();
        $this->taskId = (int) $this->tasks->create($this->spaceId, ['title' => 'Book the venue'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    // ------------------------------------------------------------ helpers

    /** @param array<string, mixed> $args */
    private function command(string $type, array $args, ?User $as = null): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->flushApiRoute('api.v1.tasks.commands');

        return $this->postJson('/api/v1/tasks/commands', [
            'commands' => [['id' => 'c1', 'type' => $type, 'args' => $args]],
        ], ['Authorization' => 'Bearer ' . ($as ?? $this->owner)->createToken('probe')->plainTextToken])->assertOk();
    }

    private function asOwner(): void
    {
        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), self::TENANT);
    }

    /**
     * A workspace the owner is NOT in, with a board, a task and a time entry.
     *
     * @return array{task: int, space: int, entry: int}
     */
    private function foreign(): array
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 471, 'name' => 'Elsewhere', 'email' => 'elsewhere@example.test', 'password' => 'x', 'full_name' => 'Elsewhere'],
        ]);
        $tenant = (new TenantProvisioner())->workspace('Other Org', ownerId: 471);

        TenantContext::apply([$tenant], $tenant);
        $space = (int) DB::table('spaces')->insertGetId([
            'name' => 'Theirs', 'visibility' => 'private', 'owner_user_id' => 471,
            'created_by' => 471, 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_members')->insert([
            'space_id' => $space, 'user_id' => 471, 'role' => 'owner', 'created_by' => 471, 'created_at' => now(),
        ]);
        $task = (int) DB::table('tasks')->insertGetId([
            'space_id' => $space, 'title' => 'Their approval', 'type' => 'approval', 'created_by' => 471,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_links')->insert([
            'task_id' => $task, 'space_id' => $space, 'rank' => 'a0001',
            'is_home' => true, 'is_listed' => true, 'linked_at' => now(), 'linked_by' => 471,
        ]);
        $entry = (int) DB::table('time_entries')->insertGetId([
            'task_id' => $task, 'user_id' => 471, 'minutes' => 30, 'entry_date' => '2026-09-23',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->asOwner();

        return ['task' => $task, 'space' => $space, 'entry' => $entry];
    }

    private function logEntry(): int
    {
        return (int) app(TaskTimeService::class)->log(
            Task::findOrFail($this->taskId),
            (int) $this->owner->id,
            25,
            '2026-09-23',
            null,
            (int) $this->owner->id
        )->id;
    }

    private function approval(): int
    {
        $id = (int) $this->tasks->create($this->spaceId, ['title' => 'Sign off', 'type' => 'approval'], (int) $this->owner->id)->id;
        $this->access->flush();

        return $id;
    }

    // --------------------------------------------------------- task.repeat

    public function test_repeat_replayed_is_one_rule_and_clear_replayed_is_none(): void
    {
        $args = ['task_id' => $this->taskId, 'rule' => ['frequency' => 'weekly', 'interval' => 2, 'weekdays' => '1,4']];

        $this->assertSame(true, $this->command('task.repeat', $args)->json('results.0.data.repeats'));
        $this->assertSame(true, $this->command('task.repeat', $args)->json('results.0.data.repeats'));

        $this->asOwner();
        $rows = DB::table('recurrences')->where('task_id', $this->taskId)->get();
        $this->assertCount(1, $rows);
        $this->assertSame(['weekly', 2, '1,4'], [$rows[0]->frequency, (int) $rows[0]->interval, $rows[0]->weekdays]);

        foreach ([1, 2] as $_) {
            $cleared = $this->command('task.repeat', ['task_id' => $this->taskId, 'rule' => null]);
            $this->assertSame(false, $cleared->json('results.0.data.repeats'));
        }

        $this->asOwner();
        $this->assertSame(0, DB::table('recurrences')->where('task_id', $this->taskId)->count());
    }

    public function test_repeat_refuses_an_unknown_frequency_and_writes_nothing(): void
    {
        $response = $this->command('task.repeat', ['task_id' => $this->taskId, 'rule' => ['frequency' => 'hourly']]);

        $this->assertSame('invalid_args', $response->json('results.0.error.code'));
        $this->asOwner();
        $this->assertSame(0, DB::table('recurrences')->where('task_id', $this->taskId)->count());
    }

    /**
     * ⚠️ THE FEED CARRIES A RULE CHANGED ON THE WEB TO A DEVICE THAT ALREADY
     * HOLDS THE TASK — `TaskRecurrenceService` moves `tasks.updated_at`.
     */
    public function test_a_rule_set_and_cleared_reaches_a_device_that_already_synced(): void
    {
        $cursor = $this->aged($this->sync()->assertOk()->json('cursor'));

        app(TaskRecurrenceService::class)->set(Task::findOrFail($this->taskId), ['frequency' => 'daily'], (int) $this->owner->id);

        $row = collect($this->sync($cursor)->json('tasks'))->firstWhere('id', $this->taskId);
        $this->assertSame('daily', $row['recurrence']['frequency'] ?? null);

        $cursor = $this->aged($cursor);
        $this->asOwner();
        app(TaskRecurrenceService::class)->clear(Task::findOrFail($this->taskId), (int) $this->owner->id);

        $row = collect($this->sync($cursor)->json('tasks'))->firstWhere('id', $this->taskId);
        $this->assertNotNull($row, 'clearing the rule never re-sent the task');
        $this->assertNull($row['recurrence']);
    }

    /**
     * The task pushed an hour into the past and a pull taken after it, so the
     * next pull carries the task only if something moved `updated_at` again.
     */
    private function aged(string $cursor): string
    {
        $this->asOwner();
        DB::table('tasks')->where('id', $this->taskId)->update(['updated_at' => now()->subHour()]);

        $this->assertNull(collect(($next = $this->sync($cursor))->json('tasks'))->firstWhere('id', $this->taskId) ?: null);
        $next = $this->sync($next->json('cursor'));
        $this->assertSame([], $next->json('tasks'));
        $this->asOwner();
        // ⚠️ PAST EVERY MARK: a write inside the second a mark already parked
        // on (with this id delivered) is the feed's documented residual, not
        // what this test is about.
        $this->travel(1)->seconds();

        return (string) $next->json('cursor');
    }

    /**
     * ⚠️ THE SCHEDULER MOVES THE RULE WITH A RAW UPDATE (`repoint()`), and the
     * `recurrences_touch_task` trigger is what re-sends BOTH tasks: the old one
     * no longer repeating, the new occurrence carrying the rule.
     */
    public function test_a_rule_the_scheduler_moves_on_leaves_the_old_task_not_repeating(): void
    {
        $cursor = $this->aged($this->sync()->assertOk()->json('cursor'));
        app(TaskRecurrenceService::class)->set(Task::findOrFail($this->taskId), ['frequency' => 'daily', 'mode' => 'on_schedule'], (int) $this->owner->id);
        $cursor = $this->aged($cursor);

        $this->asOwner();
        $spawned = app(TaskRecurrenceService::class)->spawnDue(now()->addDays(2));
        $this->assertSame(1, $spawned['created'], json_encode($spawned));

        $rows = collect($this->sync($cursor)->json('tasks'))->keyBy('id');
        $this->assertTrue($rows->has($this->taskId), 'the task the rule left was never re-sent');
        $this->assertNull($rows[$this->taskId]['recurrence']);
        $next = $rows->first(fn (array $row): bool => $row['id'] !== $this->taskId);
        $this->assertSame('daily', $next['recurrence']['frequency'] ?? null);
    }

    /** The web resolves through `Task::visibleTo()`, which leaves the bin out. */
    public function test_repeat_on_a_deleted_task_is_404(): void
    {
        $this->tasks->delete(Task::findOrFail($this->taskId), (int) $this->owner->id);

        $this->assertSame('not_found', $this->command('task.repeat', ['task_id' => $this->taskId, 'rule' => ['frequency' => 'daily']])
            ->json('results.0.error.code'));
    }

    // -------------------------------------------------------- task.approve

    public function test_approve_replayed_is_one_decision_and_one_state(): void
    {
        $id = $this->approval();

        foreach ([1, 2] as $_) {
            $response = $this->command('task.approve', ['task_id' => $id, 'outcome' => 'approved']);
            $this->assertSame('approved', $response->json('results.0.data.approval_status'));
            $this->assertTrue($response->json('results.0.data.completed'));
        }

        $this->asOwner();
        $this->assertNotNull(Task::find($id)->completed_at);
        $this->assertSame(1, DB::table('activity')->where('task_id', $id)->where('event_type', Activity::TYPE_APPROVAL)->count());

        // And a different answer after it is a new decision, not a replay.
        $this->command('task.approve', ['task_id' => $id, 'outcome' => 'changes_requested']);
        $this->asOwner();
        $this->assertNull(Task::find($id)->completed_at);
        $this->assertSame('changes_requested', Task::find($id)->approval_status);
    }

    public function test_approve_refuses_an_outcome_it_does_not_know_and_a_plain_task(): void
    {
        $this->assertSame('invalid_args', $this->command('task.approve', ['task_id' => $this->approval(), 'outcome' => 'maybe'])
            ->json('results.0.error.code'));
        $this->assertSame('rule_violation', $this->command('task.approve', ['task_id' => $this->taskId, 'outcome' => 'approved'])
            ->json('results.0.error.code'));
    }

    public function test_the_feed_row_carries_the_answer(): void
    {
        $id = $this->approval();
        $this->command('task.approve', ['task_id' => $id, 'outcome' => 'rejected']);

        $row = collect($this->sync()->json('tasks'))->firstWhere('id', $id);
        $this->assertSame('rejected', $row['approval_status']);
    }

    // --------------------------------------------------------- time.delete

    public function test_time_delete_withdraws_once_and_a_replay_is_404(): void
    {
        $entry = $this->logEntry();

        $first = $this->command('time.delete', ['entry_id' => $entry]);
        $this->assertSame('ok', $first->json('results.0.status'));
        $this->assertSame(0, $first->json('results.0.data.total_minutes'));

        $again = $this->command('time.delete', ['entry_id' => $entry]);
        $this->assertSame('not_found', $again->json('results.0.error.code'));

        $this->asOwner();
        $this->assertSame(1, DB::table('time_entries')->where('task_id', $this->taskId)->count());
        $this->assertNotNull(DB::table('time_entries')->where('id', $entry)->value('deleted_at'));
    }

    public function test_time_delete_by_a_viewer_who_did_not_log_it_is_403(): void
    {
        $entry = $this->logEntry();
        $viewer = $this->admin('viewer');
        $this->spaces->addMember(Space::find($this->spaceId), (int) $viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        $this->access->flush();

        $this->assertSame('forbidden', $this->command('time.delete', ['entry_id' => $entry], $viewer)->json('results.0.error.code'));
        $this->asOwner();
        $this->assertNull(DB::table('time_entries')->where('id', $entry)->value('deleted_at'));
    }

    /**
     * ⚠️ AN ERASED ACCOUNT'S HOURS STAY, UNNAMED (App Store 5.1.1(v)). The feed
     * sends `user_id` 0 — the device column is `not null` — and the drawer
     * names nobody but says "Former member".
     */
    public function test_hours_whose_person_was_erased_read_as_a_former_member(): void
    {
        $entry = $this->logEntry();
        $this->asOwner();
        DB::table('time_entries')->where('id', $entry)->update(['user_id' => null, 'updated_at' => now()->subHour()]);
        TenantContext::clear();

        $this->assertSame(0, $this->sync()->assertOk()->json('time_entries.0.user_id'));

        $this->app['auth']->forgetGuards();
        $drawn = $this->actingAs($this->owner)->getJson('/items/' . $this->taskId)->assertOk();

        $this->assertSame(__('app.js.time_former_member'), $drawn->json('task.time_entries.0.who'));
        $this->assertSame(25, $drawn->json('task.time_total_minutes'));
    }

    public function test_the_feed_walks_entries_and_tombstones_a_withdrawal(): void
    {
        $entry = $this->logEntry();
        // Out of the open second, which a mark never parks on (nextMark()).
        DB::table('time_entries')->where('id', $entry)->update(['updated_at' => now()->subHour()]);

        $first = $this->sync()->assertOk();
        $this->assertSame([$entry], array_column($first->json('time_entries'), 'id'));
        $this->assertSame(25, $first->json('time_entries.0.minutes'));

        // A quiet pull sends nothing again: the walk is incremental.
        $quiet = $this->sync($first->json('cursor'));
        $this->assertSame([], $quiet->json('time_entries'));

        $this->travel(1)->seconds();
        $this->command('time.delete', ['entry_id' => $entry]);

        $after = $this->sync($quiet->json('cursor'));
        $this->assertSame([], $after->json('time_entries'));
        $this->assertSame([$entry], $after->json('tombstones.time_entry'));
    }

    /**
     * ⚠️ A MERGE MOVES ENTRIES WITH A RAW UPDATE, and the trigger is what
     * re-sends them under the task that survived.
     */
    public function test_an_entry_moved_by_a_merge_is_re_sent_under_the_survivor(): void
    {
        $entry = $this->logEntry();
        $survivor = (int) $this->tasks->create($this->spaceId, ['title' => 'Keep me'], (int) $this->owner->id)->id;
        $this->access->flush();

        $cursor = $this->sync()->json('cursor');
        $cursor = $this->sync($cursor)->json('cursor');
        $this->travel(1)->seconds();

        $this->postJson("/api/v1/tasks/{$survivor}/merge", ['from_task_id' => $this->taskId], $this->headers())->assertOk();

        $moved = collect($this->sync($cursor)->json('time_entries'))->firstWhere('id', $entry);
        $this->assertSame($survivor, $moved['task_id'] ?? null);
    }

    /**
     * ⚠️ THE ENTRIES PAGE AT `TIME_ENTRY_PAGE`, AND THE WALK STILL CONVERGES —
     * every entry once, all written in one second, so the mark's ids list is
     * what carries the walk past each page.
     */
    public function test_entries_page_smaller_and_the_walk_converges(): void
    {
        $this->asOwner();
        $now = now();
        DB::table('time_entries')->insert(array_map(fn (int $n): array => [
            'tenant_id' => self::TENANT, 'task_id' => $this->taskId, 'user_id' => (int) $this->owner->id,
            'minutes' => $n + 1, 'entry_date' => '2026-09-23', 'created_at' => $now, 'updated_at' => $now,
        ], range(1, 250)));

        $seen = [];
        $cursor = null;

        for ($round = 0; $round < 10; $round++) {
            $page = $this->sync($cursor)->assertOk();
            $this->assertLessThanOrEqual(\App\Services\Api\TaskSyncFeed::TIME_ENTRY_PAGE, count($page->json('time_entries')));
            $seen = array_merge($seen, array_column($page->json('time_entries'), 'id'));
            $cursor = $page->json('cursor');

            if (!$page->json('more')) {
                break;
            }
        }

        $this->assertCount(250, array_unique($seen));
        $this->assertCount(250, $seen, 'an entry was sent twice');
    }

    // ------------------------------------------------------ another workspace

    public function test_every_id_from_a_workspace_the_caller_is_not_in_is_404(): void
    {
        $theirs = $this->foreign();

        $this->assertSame('not_found', $this->command('task.repeat', ['task_id' => $theirs['task'], 'rule' => ['frequency' => 'daily']])->json('results.0.error.code'));
        $this->assertSame('not_found', $this->command('task.approve', ['task_id' => $theirs['task'], 'outcome' => 'approved'])->json('results.0.error.code'));
        $this->assertSame('not_found', $this->command('time.delete', ['entry_id' => $theirs['entry']])->json('results.0.error.code'));

        $headers = $this->headers();
        $this->getJson("/api/v1/tasks/{$theirs['task']}/history", $headers)->assertNotFound();
        $this->getJson("/api/v1/tasks/{$theirs['task']}/merge-preview?from={$this->taskId}", $headers)->assertNotFound();
        $this->postJson("/api/v1/tasks/{$this->taskId}/merge", ['from_task_id' => $theirs['task']], $headers)->assertNotFound();
        $this->postJson("/api/v1/spaces/{$theirs['space']}/sections", ['name' => 'Mine now'], $headers)->assertNotFound();

        TenantContext::apply([(int) DB::connection('pgsql_provisioning')->table('tenants')->where('name', 'Other Org')->value('id')], null);
        $this->assertSame(0, DB::table('recurrences')->where('task_id', $theirs['task'])->count());
        $this->assertNull(DB::table('tasks')->where('id', $theirs['task'])->value('approval_status'));
        $this->assertNull(DB::table('time_entries')->where('id', $theirs['entry'])->value('deleted_at'));
        $this->assertNull(DB::table('tasks')->where('id', $theirs['task'])->value('deleted_at'));
        $this->assertSame(0, DB::table('sections')->where('space_id', $theirs['space'])->count());
    }

    // ------------------------------------------------------------- the mounts

    public function test_merge_options_preview_and_merge_answer_a_bearer_token(): void
    {
        $dupe = (int) $this->tasks->create($this->spaceId, ['title' => 'Book the venue again'], (int) $this->owner->id)->id;
        $this->access->flush();
        $headers = $this->headers();

        $this->assertContains($dupe, array_column($this->getJson("/api/v1/tasks/{$this->taskId}/merge-options?q=again", $headers)
            ->assertOk()->json('options'), 'id'));
        $this->getJson("/api/v1/tasks/{$this->taskId}/merge-preview?from={$dupe}", $headers)
            ->assertOk()->assertJsonPath('absorbed', 'Book the venue again');
        $this->postJson("/api/v1/tasks/{$this->taskId}/merge", ['from_task_id' => $dupe], $headers)->assertOk();

        $this->asOwner();
        $this->assertNotNull(Task::withTrashed()->find($dupe)->deleted_at);
    }

    public function test_the_history_is_the_drawers_timeline(): void
    {
        $this->command('task.repeat', ['task_id' => $this->taskId, 'rule' => null]);

        $response = $this->getJson("/api/v1/tasks/{$this->taskId}/history", $this->headers())->assertOk();

        $this->assertNotEmpty($response->json('timeline'));
        $this->assertSame(50, $response->json('timeline_limit'));
        $this->assertFalse($response->json('timeline_more'));
    }

    /**
     * ⚠️ A SECTION MINTS AN ID, SO BOTH REPLAYS ARE PINNED: the same
     * idempotency key answers the stored reply, and a fresh key carrying the
     * same `client_token` finds the section that token made.
     */
    public function test_a_section_created_twice_is_one_section(): void
    {
        $url = "/api/v1/spaces/{$this->spaceId}/sections";
        $body = ['name' => 'Backlog', 'client_token' => 'section-token-1'];

        $first = $this->postJson($url, $body, $this->headers(['X-Idempotency-Key' => 'section-key-0001']))->assertOk();
        $this->app['auth']->forgetGuards();
        $same = $this->postJson($url, $body, $this->headers(['X-Idempotency-Key' => 'section-key-0001']))->assertOk();
        $this->app['auth']->forgetGuards();
        $fresh = $this->postJson($url, $body, $this->headers(['X-Idempotency-Key' => 'section-key-0002']))->assertOk();

        $this->assertSame($first->json('section_id'), $same->json('section_id'));
        $this->assertSame($first->json('section_id'), $fresh->json('section_id'));
        $this->asOwner();
        $this->assertSame(1, DB::table('sections')->where('space_id', $this->spaceId)->where('name', 'Backlog')->count());
    }

    public function test_stats_and_goals_answer_json(): void
    {
        $headers = $this->headers();

        $stats = $this->getJson('/api/v1/stats', $headers)->assertOk();
        $this->assertArrayHasKey('labels', $stats->json());

        $this->getJson('/api/v1/account/goals', $headers)->assertOk()->assertJsonStructure(['values' => ['daily_goal', 'weekly_goal']]);

        // ⚠️ A DEVICE'S SAVE NEVER WRITES A `sessions` ROW (A0 of
        // dev-docs/2026-09-24-desktop-settings-and-language.md). The suite runs
        // the array driver, which would hide one; `sessions` carries no RLS.
        config(['session.driver' => 'database']);
        $this->app['session']->forgetDrivers();
        $before = DB::table('sessions')->count();

        $this->postJson('/api/v1/account/goals', ['daily_goal' => 4, 'weekly_goal' => 20, 'grace_days' => 1], $headers)
            ->assertOk()->assertJson(['ok' => true, 'message' => __('app.goal_saved'), 'status' => 'success']);
        $this->app['auth']->forgetGuards();
        $this->getJson('/api/v1/account/goals', $headers)->assertOk()->assertJsonPath('values.daily_goal', '4');

        $this->postJson('/api/v1/account/goals/reset', [], $headers)
            ->assertOk()->assertJson(['ok' => true, 'message' => __('app.goal_reset'), 'status' => 'success']);

        $this->assertSame($before, DB::table('sessions')->count());
        $this->assertFalse(session()->has('flash'));
    }

    public function test_the_day_close_reads_and_closes_once(): void
    {
        $headers = $this->headers();

        $this->getJson('/api/v1/plan/close/facts', $headers)->assertOk();
        $this->getJson('/api/v1/plan/week/facts', $headers)->assertOk();

        $this->postJson('/api/v1/plan/close', ['day' => now()->toDateString(), 'note' => 'Done for today'], $headers)->assertOk();
        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/plan/close', ['day' => now()->toDateString(), 'note' => 'Done for today'], $headers)->assertOk();

        $this->assertSame(1, DB::table('day_closes')->where('user_id', (int) $this->owner->id)->count());
    }
}
