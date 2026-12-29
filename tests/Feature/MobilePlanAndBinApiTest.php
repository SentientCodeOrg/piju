<?php

namespace Tests\Feature;

use App\Contracts\HostAi;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Settings;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * Plan with AI and the bin on the phone: the web's own actions mounted under
 * `/api/v1` (`routes/api.php`, after S1's mounts). Each answers a bearer
 * token, refuses a token without the ability, and refuses a row from a
 * workspace the caller is not in — the same answers the web gives.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/MobilePlanAndBinApiTest.php
 */
final class MobilePlanAndBinApiTest extends TestCase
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
        Settings::clearCache();
    }

    // ------------------------------------------------------------ helpers

    private function binned(?int $id = null): int
    {
        $id ??= $this->taskId;
        $this->asOwner();
        $this->tasks->delete(Task::findOrFail($id), (int) $this->owner->id);
        $this->access->flush();

        return $id;
    }

    private function asOwner(): void
    {
        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), self::TENANT);
    }

    private function deletedAt(int $id): mixed
    {
        $this->asOwner();

        return Task::withTrashed()->find($id)?->deleted_at;
    }

    /**
     * @param list<string> $abilities
     * @return array<string, string>
     */
    private function bearer(User $user, array $abilities = ['*']): array
    {
        $this->app['auth']->forgetGuards();

        return ['Authorization' => 'Bearer ' . $user->createToken('probe', $abilities)->plainTextToken];
    }

    private function enableAi(): void
    {
        Settings::set('ai_tasks_enabled', '1');
        config(['services.anthropic.key' => 'sk-test-key']);
        Settings::clearCache();
        // The owner has allowed Anthropic — `AiConsentTest` owns the refusal.
        \App\Services\Ai\AiConsent::give((int) $this->owner->id);

        $this->app->instance(HostAi::class, new class implements HostAi {
            public function configured(): bool
            {
                return true;
            }

            public function available(): bool
            {
                return true;
            }

            public function complete(string $system, string $userText, int $maxTokens, string $surface, int $userId): array
            {
                return ['text' => '{"tasks": [{"title": "Book the hall", "priority": "high"}]}', 'error' => null];
            }

            public function completeWithFiles(string $system, string $userText, array $files, int $maxTokens, string $surface, int $userId): array
            {
                return $this->complete($system, $userText, $maxTokens, $surface, $userId);
            }

            public function spendThisMonthUsd(): float
            {
                return 0.0;
            }
        });
    }

    /**
     * A workspace the owner is NOT in, with a board and a deleted task.
     *
     * @return array{task: int, space: int, tenant: int}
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
            'space_id' => $space, 'title' => 'Their secret', 'created_by' => 471,
            'created_at' => now(), 'updated_at' => now(), 'deleted_at' => now(), 'deleted_by' => 471,
        ]);
        DB::table('space_links')->insert([
            'task_id' => $task, 'space_id' => $space, 'rank' => 'a0001',
            'is_home' => true, 'is_listed' => true, 'linked_at' => now(), 'linked_by' => 471,
        ]);

        $this->asOwner();

        return ['task' => $task, 'space' => $space, 'tenant' => $tenant];
    }

    // --------------------------------------------------------------- the door

    public function test_every_route_wants_a_token_and_every_write_the_write_ability(): void
    {
        $this->getJson('/api/v1/trash')->assertUnauthorized();
        $this->postJson('/api/v1/plan/extract', ['space_id' => $this->spaceId, 'text' => 'x'])->assertUnauthorized();
        $this->postJson("/api/v1/tasks/{$this->taskId}/restore")->assertUnauthorized();

        $binned = $this->binned();

        $this->getJson('/api/v1/trash', $this->bearer($this->owner, [DeviceTokens::READ]))->assertOk();
        foreach (["/api/v1/tasks/{$binned}/restore", "/api/v1/tasks/{$binned}/purge", '/api/v1/trash/bulk', '/api/v1/trash/empty', '/api/v1/plan/extract'] as $url) {
            $this->postJson($url, [], $this->bearer($this->owner, [DeviceTokens::READ]))->assertForbidden();
        }

        $this->assertNotNull($this->deletedAt($binned));
    }

    // ---------------------------------------------------------------- the bin

    public function test_the_bin_lists_searches_and_restores_so_the_task_comes_back(): void
    {
        $binned = $this->binned();

        $list = $this->getJson('/api/v1/trash', $this->bearer($this->owner))->assertOk();
        $this->assertSame([$binned], array_column($list->json('items'), 'id'));
        $this->assertTrue($list->json('items.0.viewer_can_restore'));
        $this->assertSame((int) config('tasks.purge_retention_days', 90), $list->json('retentionDays'));

        $this->assertSame([], $this->getJson('/api/v1/trash?q=nothing-like-it', $this->bearer($this->owner))->json('items'));
        $this->assertSame([$binned], array_column($this->getJson('/api/v1/trash?q=venue', $this->bearer($this->owner))->json('items'), 'id'));

        $this->postJson("/api/v1/tasks/{$binned}/restore", [], $this->bearer($this->owner))
            ->assertOk()->assertJsonPath('task_id', $binned);
        $this->assertNull($this->deletedAt($binned));
        $this->assertSame([], $this->getJson('/api/v1/trash', $this->bearer($this->owner))->json('items'));
    }

    /**
     * ⚠️ THE DESKTOP'S BOARD TAB — `TrashController::index()`'s `api.*` branch
     * reads `space_id` the same way `empty()` already did, resolved through
     * `findSpaceOr404()` so a board the caller cannot see 404s rather than
     * narrowing (and so naming) somebody else's bin.
     */
    public function test_the_bin_can_be_narrowed_to_one_board_over_the_json_mount(): void
    {
        $binned = $this->binned();
        $this->access->flush();
        $second = (int) $this->spaces->create(['name' => 'Studio'], (int) $this->owner->id)->id;
        $this->access->flush();
        $elsewhere = (int) $this->tasks->create($second, ['title' => 'Ship the poster'], (int) $this->owner->id)->id;
        $this->access->flush();
        $this->binned($elsewhere);

        $this->assertSame([$binned], array_column(
            $this->getJson("/api/v1/trash?space_id={$this->spaceId}", $this->bearer($this->owner))->assertOk()->json('items'),
            'id'
        ));
        $this->assertSame([$elsewhere], array_column(
            $this->getJson("/api/v1/trash?space_id={$second}", $this->bearer($this->owner))->assertOk()->json('items'),
            'id'
        ));

        $theirs = $this->foreign();
        $this->getJson("/api/v1/trash?space_id={$theirs['space']}", $this->bearer($this->owner))->assertNotFound();
    }

    /**
     * ⚠️ A RESTORE REACHES A DEVICE THAT ALREADY HOLDS THE TOMBSTONE. The row's
     * stamp is pushed an hour back after the delete, so without the restore
     * moving `updated_at` the next pull cannot send it — whatever the clock.
     */
    public function test_a_restored_task_reaches_a_device_that_pulled_its_tombstone(): void
    {
        $cursor = $this->sync()->assertOk()->json('cursor');
        $binned = $this->binned();

        // ⚠️ H2 OF THE BIN REVIEW: a comment and a time entry the device
        // already holds, from before the delete — `dropTaskWithin()` (the
        // tombstone pull below) hard-forgets them locally, and only a fresh
        // `updated_at` on each brings them back over the feed's incremental
        // walk. `2026_09_25_210000_a_restore_brings_its_thread_and_its_time_
        // back.php`'s own trigger is what stamps them; without it, both rows
        // sit below the device's cursor for ever, restored on the server and
        // invisible on the device.
        $this->asOwner();
        $commentId = DB::table('comments')->insertGetId([
            'tenant_id' => self::TENANT, 'task_id' => $binned, 'user_id' => (int) $this->owner->id,
            'body' => 'Thanks for handling this.', 'created_at' => now(), 'updated_at' => now()->subDay(),
        ]);
        $timeEntryId = DB::table('time_entries')->insertGetId([
            'tenant_id' => self::TENANT, 'task_id' => $binned, 'user_id' => (int) $this->owner->id,
            'minutes' => 45, 'entry_date' => now()->toDateString(),
            'created_at' => now(), 'updated_at' => now()->subDay(),
        ]);

        // The delete's stamp on the DATABASE's clock, the one the feed's marks
        // read — a PHP-written second can sit behind a mark already taken.
        DB::table('tasks')->where('id', $binned)->update(['updated_at' => DB::raw('now()')]);

        $pulled = $this->sync($cursor)->assertOk();
        $this->assertContains($binned, $pulled->json('tombstones.task'));

        $this->asOwner();
        DB::table('tasks')->where('id', $binned)->update(['updated_at' => DB::raw("now() - interval '1 hour'")]);
        // The comment and the time entry sit behind the SAME cursor as the
        // task did — this is the "already pulled" state the trigger has to
        // reach past, not a device that never saw them at all.
        DB::table('comments')->where('id', $commentId)->update(['updated_at' => DB::raw("now() - interval '1 hour'")]);
        DB::table('time_entries')->where('id', $timeEntryId)->update(['updated_at' => DB::raw("now() - interval '1 hour'")]);
        $cursor = $this->sync($pulled->json('cursor'))->assertOk()->json('cursor');

        $this->postJson("/api/v1/tasks/{$binned}/restore", [], $this->bearer($this->owner))->assertOk();

        $restored = $this->sync($cursor)->assertOk();
        $this->assertContains($binned, array_column($restored->json('tasks'), 'id'));
        $this->assertContains($commentId, array_column($restored->json('comments'), 'id'));
        $this->assertContains($timeEntryId, array_column($restored->json('time_entries'), 'id'));
    }

    public function test_purge_bulk_and_empty_answer_the_webs_tally(): void
    {
        $second = (int) $this->tasks->create($this->spaceId, ['title' => 'Print the menus'], (int) $this->owner->id)->id;
        $third = (int) $this->tasks->create($this->spaceId, ['title' => 'Hire the band'], (int) $this->owner->id)->id;
        $this->access->flush();
        foreach ([$this->taskId, $second, $third] as $id) {
            $this->binned($id);
        }

        $this->postJson("/api/v1/tasks/{$this->taskId}/purge", [], $this->bearer($this->owner))->assertOk();
        $this->asOwner();
        $this->assertNull(Task::withTrashed()->find($this->taskId));

        $this->postJson('/api/v1/trash/bulk', ['task_ids' => [$second], 'action' => 'restore'], $this->bearer($this->owner))
            ->assertOk()->assertJsonPath('restored', 1);
        $this->assertNull($this->deletedAt($second));

        $this->postJson('/api/v1/trash/empty', [], $this->bearer($this->owner))->assertOk()->assertJsonPath('purged', 1);
        $this->asOwner();
        $this->assertNull(Task::withTrashed()->find($third));
    }

    public function test_a_viewer_sees_the_bin_but_may_not_restore(): void
    {
        $viewer = $this->admin('viewer');
        $this->spaces->addMember(Space::find($this->spaceId), (int) $viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        $this->access->flush();
        $binned = $this->binned();

        $list = $this->getJson('/api/v1/trash', $this->bearer($viewer))->assertOk();
        $this->assertFalse($list->json('items.0.viewer_can_restore'));

        $this->postJson("/api/v1/tasks/{$binned}/restore", [], $this->bearer($viewer))->assertForbidden();
        $this->postJson("/api/v1/tasks/{$binned}/purge", [], $this->bearer($viewer))->assertForbidden();
        $this->assertNotNull($this->deletedAt($binned));
    }

    // ------------------------------------------------------- another workspace

    public function test_nothing_from_a_workspace_the_caller_is_not_in_is_listed_or_touched(): void
    {
        $theirs = $this->foreign();

        $this->assertSame([], $this->getJson('/api/v1/trash', $this->bearer($this->owner))->json('items'));
        $this->postJson("/api/v1/tasks/{$theirs['task']}/restore", [], $this->bearer($this->owner))->assertStatus(422);
        $this->postJson("/api/v1/tasks/{$theirs['task']}/purge", [], $this->bearer($this->owner))->assertStatus(422);
        $this->postJson('/api/v1/trash/bulk', ['task_ids' => [$theirs['task']], 'action' => 'purge'], $this->bearer($this->owner))
            ->assertJsonPath('purged', 0);
        $this->postJson('/api/v1/trash/empty', ['space_id' => $theirs['space']], $this->bearer($this->owner))->assertNotFound();

        $this->enableAi();
        $this->postJson('/api/v1/plan/extract', ['space_id' => $theirs['space'], 'text' => 'Take it'], $this->bearer($this->owner))->assertNotFound();

        TenantContext::apply([$theirs['tenant']], $theirs['tenant']);
        $this->assertNotNull(Task::withTrashed()->find($theirs['task'])?->deleted_at);
    }

    // ------------------------------------------------------------ plan with AI

    /**
     * ⚠️ A LEGACY PERSONAL BOARD IN AN ORDINARY WORKSPACE answers ITS OWN
     * workspace on the web's quick-add list: a create filed under the personal
     * workspace's id there would be refused.
     */
    public function test_the_personal_board_carries_its_own_workspace(): void
    {
        $this->asOwner();
        $legacy = (int) DB::table('spaces')->insertGetId([
            'tenant_id' => self::TENANT, 'name' => 'My tasks', 'visibility' => 'private', 'owner_user_id' => (int) $this->owner->id,
            'personal_user_id' => (int) $this->owner->id, 'created_by' => (int) $this->owner->id, 'created_at' => now(), 'updated_at' => now(),
        ]);

        \App\Services\Admin\AdminAuthService::clearCache();
        $answer = $this->actingAs($this->owner)->getJson('/quick-add/boards')->assertOk();

        $this->assertSame($legacy, $answer->json('personals.0.id'));
        $this->assertSame(self::TENANT, $answer->json('personals.0.tenant_id'));
    }

    public function test_plan_with_ai_proposes_and_writes_nothing(): void
    {
        $this->enableAi();
        $this->asOwner();
        $before = DB::table('tasks')->count();

        $this->postJson('/api/v1/plan/extract', ['space_id' => $this->spaceId, 'text' => 'Minutes.'], $this->bearer($this->owner))
            ->assertOk()
            ->assertJsonPath('space_id', $this->spaceId)
            ->assertJsonPath('tasks.0.title', 'Book the hall');

        $this->asOwner();
        $this->assertSame($before, DB::table('tasks')->count());
    }

    public function test_plan_with_ai_refuses_as_the_web_does(): void
    {
        // Off for the workspace: the web's 403, code and sentence.
        $this->postJson('/api/v1/plan/extract', ['space_id' => $this->spaceId, 'text' => 'Minutes.'], $this->bearer($this->owner))
            ->assertForbidden()
            ->assertJsonPath('error', 'disabled')
            ->assertJsonPath('message', __('ai.error_disabled'));
        $this->assertNotSame('ai.error_disabled', __('ai.error_disabled'));

        $this->enableAi();
        $viewer = $this->admin('viewer');
        $this->spaces->addMember(Space::find($this->spaceId), (int) $viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        $this->access->flush();

        $this->postJson('/api/v1/plan/extract', ['space_id' => $this->spaceId, 'text' => 'Minutes.'], $this->bearer($viewer))->assertForbidden();
        $this->postJson('/api/v1/plan/extract', ['space_id' => $this->spaceId, 'text' => ''], $this->bearer($this->owner))
            ->assertStatus(422)->assertJsonPath('error', 'no_material');
    }
}
