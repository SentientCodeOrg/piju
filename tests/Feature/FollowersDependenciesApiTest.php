<?php

namespace Tests\Feature;

use App\Models\Activity;
use App\Models\Space;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Followers and "waiting for" over the API — batch 2s of
 * dev-docs/2026-09-23-desktop-screens-parity.md: `followers` on the feed
 * (whole set per workspace; `dependencies` already was) and the queued
 * `task.follow`, `task.followers` and `task.depend`, the web's
 * `/items/{id}/follow`, `/followers[/remove]` and `/depends-on[/remove]`.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/FollowersDependenciesApiTest.php
 */
final class FollowersDependenciesApiTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private User $reader;
    private User $colleague;
    private Space $team;
    private int $a = 0;
    private int $b = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->reader = $this->admin('reader');
        $this->colleague = $this->admin('colleague');
        $this->access->flush();

        $this->team = $this->spaces->create(['name' => 'Team'], (int) $this->reader->id);
        $this->access->flush();
        $this->spaces->addMember($this->team, (int) $this->colleague->id, 'editor', (int) $this->reader->id);
        $this->access->flush();

        $this->a = (int) $this->tasks->create((int) $this->team->id, ['title' => 'Book the venue'], (int) $this->reader->id)->id;
        $this->b = (int) $this->tasks->create((int) $this->team->id, ['title' => 'Sign the contract'], (int) $this->reader->id)->id;
        $this->access->flush();
    }

    private function sync(User $user): TestResponse
    {
        Route::getRoutes()->getByName('api.v1.tasks.sync')?->flushController();
        $this->app['auth']->forgetGuards();

        return $this->getJson('/api/v1/tasks/sync', [
            'Authorization' => 'Bearer ' . $user->createToken('probe')->plainTextToken,
        ])->assertOk();
    }

    /** @param array<int, array<string, mixed>> $commands */
    private function commands(User $user, array $commands): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->postJson('/api/v1/tasks/commands', ['commands' => $commands], [
            'Authorization' => 'Bearer ' . $user->createToken('probe')->plainTextToken,
        ])->assertOk();
    }

    /** @param array<string, mixed> $args */
    private function one(User $user, string $type, array $args): TestResponse
    {
        return $this->commands($user, [['id' => 'c1', 'type' => $type, 'args' => $args]]);
    }

    /** @return array<int, int> */
    private function followers(int $taskId): array
    {
        return DB::table('followers')->where('task_id', $taskId)->orderBy('id')->pluck('user_id')->map('intval')->all();
    }

    private function dependencyCount(): int
    {
        return DB::table('dependencies')->count();
    }

    public function test_the_feed_carries_every_follower_of_a_retained_task_whole(): void
    {
        $this->one($this->reader, 'task.followers', ['task_id' => $this->a, 'admin_id' => (int) $this->colleague->id, 'on' => true]);

        $this->assertSame(
            [
                ['task_id' => $this->a, 'user_id' => (int) $this->reader->id],
                ['task_id' => $this->a, 'user_id' => (int) $this->colleague->id],
                ['task_id' => $this->b, 'user_id' => (int) $this->reader->id],
            ],
            collect($this->sync($this->reader)->json('followers'))->sortBy(['task_id'])->values()->all()
        );

        // Absence is the removal: the reader stops following A.
        $this->one($this->reader, 'task.follow', ['task_id' => $this->a, 'on' => false]);

        $this->assertNotContains(
            ['task_id' => $this->a, 'user_id' => (int) $this->reader->id],
            $this->sync($this->reader)->json('followers')
        );
    }

    /** ⚠️ A board the reader cannot open: its tasks' followers never ship. */
    public function test_followers_of_a_task_the_reader_cannot_see_never_ship(): void
    {
        $hidden = $this->spaces->create(['name' => 'Private'], (int) $this->colleague->id);
        $this->access->flush();
        $secret = (int) $this->tasks->create((int) $hidden->id, ['title' => 'Secret'], (int) $this->colleague->id)->id;

        $this->assertNotContains($secret, array_column($this->sync($this->reader)->json('followers'), 'task_id'));
    }

    public function test_follow_states_a_state_and_replays_as_a_no_op(): void
    {
        $off = $this->one($this->reader, 'task.follow', ['task_id' => $this->a, 'on' => false]);
        $this->assertSame(['task_id' => $this->a, 'following' => false], $off->json('results.0.data'));
        $this->one($this->reader, 'task.follow', ['task_id' => $this->a, 'on' => false]);
        $this->assertSame([], $this->followers($this->a));

        $this->one($this->reader, 'task.follow', ['task_id' => $this->a, 'on' => true]);
        $this->one($this->reader, 'task.follow', ['task_id' => $this->a, 'on' => true]);
        $this->assertSame([(int) $this->reader->id], $this->followers($this->a));
    }

    /** ⚠️ Following takes only reading, as on the web. */
    public function test_a_viewer_may_follow_but_not_add_somebody_else(): void
    {
        $viewer = $this->admin('viewer');
        $this->access->flush();
        $this->spaces->addMember($this->team, (int) $viewer->id, 'viewer', (int) $this->reader->id);

        $this->one($viewer, 'task.follow', ['task_id' => $this->a, 'on' => true]);
        $this->assertContains((int) $viewer->id, $this->followers($this->a));

        $refused = $this->one($viewer, 'task.followers', ['task_id' => $this->a, 'admin_id' => (int) $this->colleague->id, 'on' => true]);
        $this->assertSame('forbidden', $refused->json('results.0.error.code'));
        $this->assertNotContains((int) $this->colleague->id, $this->followers($this->a));
    }

    /** ⚠️ The web's service, so the timeline records it — once, however often the batch is retried. */
    public function test_adding_a_follower_records_once_under_replay_and_removing_takes_them_off(): void
    {
        $args = ['task_id' => $this->a, 'admin_id' => (int) $this->colleague->id, 'on' => true];

        $this->one($this->reader, 'task.followers', $args);
        $this->one($this->reader, 'task.followers', $args);

        $this->assertSame([(int) $this->reader->id, (int) $this->colleague->id], $this->followers($this->a));
        $this->assertSame(1, Activity::query()->where('task_id', $this->a)->where('event_type', Activity::TYPE_FOLLOWER)->count());

        $this->one($this->reader, 'task.followers', ['on' => false] + $args);
        $this->assertSame([(int) $this->reader->id], $this->followers($this->a));
        $this->assertSame(2, Activity::query()->where('task_id', $this->a)->where('event_type', Activity::TYPE_FOLLOWER)->count());
    }

    public function test_somebody_who_cannot_read_the_task_is_refused_with_who(): void
    {
        $stranger = $this->admin('stranger');
        $this->access->flush();

        $refused = $this->one($this->reader, 'task.followers', ['task_id' => $this->a, 'admin_id' => (int) $stranger->id, 'on' => true]);

        $this->assertSame('follower_no_access', $refused->json('results.0.error.code'));
        $this->assertSame((int) $stranger->id, $refused->json('results.0.error.admin_id'));
        $this->assertNotContains((int) $stranger->id, $this->followers($this->a));
    }

    public function test_the_assignee_stays_on_unless_they_leave_themselves(): void
    {
        $assigned = (int) $this->tasks->create((int) $this->team->id, [
            'title' => 'Theirs', 'assigned_to' => (int) $this->colleague->id,
        ], (int) $this->reader->id)->id;

        $refused = $this->one($this->reader, 'task.followers', ['task_id' => $assigned, 'admin_id' => (int) $this->colleague->id, 'on' => false]);
        $this->assertSame('rule_violation', $refused->json('results.0.error.code'));
        $this->assertContains((int) $this->colleague->id, $this->followers($assigned));

        $this->one($this->colleague, 'task.followers', ['task_id' => $assigned, 'admin_id' => (int) $this->colleague->id, 'on' => false]);
        $this->assertNotContains((int) $this->colleague->id, $this->followers($assigned));
    }

    public function test_validation_matches_the_web(): void
    {
        $this->assertSame('invalid_args', $this->one($this->reader, 'task.follow', ['task_id' => $this->a])->json('results.0.error.code'));
        $this->assertSame('invalid_args', $this->one($this->reader, 'task.followers', [
            'task_id' => $this->a, 'admin_id' => 999999, 'on' => true,
        ])->json('results.0.error.code'));
        $this->assertSame('invalid_args', $this->one($this->reader, 'task.depend', [
            'task_id' => $this->a, 'blocker_task_id' => 0, 'on' => true,
        ])->json('results.0.error.code'));
    }

    public function test_depend_links_and_cuts_and_both_replay_as_no_ops(): void
    {
        $args = ['task_id' => $this->a, 'blocker_task_id' => $this->b, 'on' => true];

        $linked = $this->one($this->reader, 'task.depend', $args);
        $this->one($this->reader, 'task.depend', $args);

        $this->assertSame(['task_id' => $this->a, 'blocker_task_id' => $this->b, 'on' => true, 'open' => true], $linked->json('results.0.data'));
        $this->assertSame(1, $this->dependencyCount());
        $this->assertSame(
            [['blocker_task_id' => $this->b, 'blocked_task_id' => $this->a, 'blocker_open' => true]],
            $this->sync($this->reader)->json('dependencies')
        );

        $this->one($this->reader, 'task.depend', ['on' => false] + $args);
        $this->one($this->reader, 'task.depend', ['on' => false] + $args);
        $this->assertSame(0, $this->dependencyCount());
    }

    public function test_a_ring_and_itself_are_refused(): void
    {
        $this->one($this->reader, 'task.depend', ['task_id' => $this->a, 'blocker_task_id' => $this->b, 'on' => true]);

        $ring = $this->one($this->reader, 'task.depend', ['task_id' => $this->b, 'blocker_task_id' => $this->a, 'on' => true]);
        $self = $this->one($this->reader, 'task.depend', ['task_id' => $this->a, 'blocker_task_id' => $this->a, 'on' => true]);

        $this->assertSame('rule_violation', $ring->json('results.0.error.code'));
        $this->assertSame('rule_violation', $self->json('results.0.error.code'));
        $this->assertSame(1, $this->dependencyCount());
    }

    public function test_a_viewer_may_not_draw_a_dependency(): void
    {
        $viewer = $this->admin('viewer');
        $this->access->flush();
        $this->spaces->addMember($this->team, (int) $viewer->id, 'viewer', (int) $this->reader->id);

        $refused = $this->one($viewer, 'task.depend', ['task_id' => $this->a, 'blocker_task_id' => $this->b, 'on' => true]);

        $this->assertSame('forbidden', $refused->json('results.0.error.code'));
        $this->assertSame(0, $this->dependencyCount());
    }

    /** A task minted earlier in the same batch is named by its temp id, at either end. */
    public function test_a_blocker_created_in_the_same_batch_is_named_by_its_temp_id(): void
    {
        $response = $this->commands($this->reader, [
            ['id' => 'c1', 'type' => 'task.create', 'temp_id' => 'draft-a', 'args' => [
                'space_id' => (int) $this->team->id, 'title' => 'Get quotes', 'client_token' => 'tok-' . bin2hex(random_bytes(6)),
            ]],
            ['id' => 'c2', 'type' => 'task.depend', 'args' => ['task_id' => $this->a, 'blocker_task_id' => 'draft-a', 'on' => true]],
        ]);

        $minted = (int) DB::table('tasks')->where('title', 'Get quotes')->value('id');

        $this->assertSame('ok', $response->json('results.1.status'));
        $this->assertSame($minted, (int) DB::table('dependencies')->value('blocker_task_id'));
    }

    /** ⚠️ Tenancy: a workspace the reader is not in answers not_found and writes nothing. */
    public function test_another_workspace_cannot_be_written(): void
    {
        $outsider = $this->admin('outsider');
        $gamma = (new TenantProvisioner())->workspace('Gamma', (int) $outsider->id);

        TenantContext::apply([$gamma], $gamma);
        $board = $this->spaces->create(['name' => 'Theirs'], (int) $outsider->id);
        $this->access->flush();
        $theirs = (int) $this->tasks->create((int) $board->id, ['title' => 'Not yours'], (int) $outsider->id)->id;
        TenantContext::apply(TenantContext::membershipsFor((int) $this->reader->id), self::TENANT);

        foreach ([
            ['task.follow', ['task_id' => $theirs, 'on' => true]],
            ['task.followers', ['task_id' => $theirs, 'admin_id' => (int) $this->reader->id, 'on' => true]],
            ['task.depend', ['task_id' => $theirs, 'blocker_task_id' => $this->a, 'on' => true]],
            ['task.depend', ['task_id' => $this->a, 'blocker_task_id' => $theirs, 'on' => true]],
        ] as [$type, $args]) {
            $this->assertSame('not_found', $this->one($this->reader, $type, $args)->json('results.0.error.code'), $type);
        }

        TenantContext::apply([$gamma], $gamma);
        $this->assertSame([(int) $outsider->id], $this->followers($theirs));
        $this->assertSame(0, $this->dependencyCount());
    }

    /** ⚠️ Two workspaces the reader IS in still share no board: refused, as on the web. */
    public function test_a_blocker_in_another_of_the_readers_workspaces_is_refused(): void
    {
        $gamma = (new TenantProvisioner())->workspace('Gamma', (int) $this->reader->id);

        TenantContext::apply([$gamma], $gamma);
        $board = $this->spaces->create(['name' => 'Elsewhere'], (int) $this->reader->id);
        $this->access->flush();
        $elsewhere = (int) $this->tasks->create((int) $board->id, ['title' => 'Over there'], (int) $this->reader->id)->id;
        TenantContext::apply(TenantContext::membershipsFor((int) $this->reader->id), self::TENANT);

        $refused = $this->one($this->reader, 'task.depend', ['task_id' => $this->a, 'blocker_task_id' => $elsewhere, 'on' => true]);

        $this->assertSame('rule_violation', $refused->json('results.0.error.code'));
        $this->assertSame(0, $this->dependencyCount());
    }
}
