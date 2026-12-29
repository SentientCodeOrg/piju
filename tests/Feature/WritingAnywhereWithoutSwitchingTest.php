<?php

namespace Tests\Feature;

use App\Models\Activity;
use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * Nobody switches workspace to act on a row: the write follows the row.
 *
 * ⚠️ THE ROWS THAT DO NOT GO THROUGH A TASK OR A SPACE SEAM are the ones
 * pinned here. Tasks and boards have followed the row since
 * `TenantContext::actIn()` landed; comments, notes, the timer and the
 * overdue shift each resolved their row by its own id — and any of them was
 * `42501` the moment the session was in a different workspace. Every
 * request below is made while acting in Alpha, on rows that live in Beta.
 */
class WritingAnywhereWithoutSwitchingTest extends TestCase
{
    private User $person;
    private int $alpha;
    private int $beta;
    private int $task;
    private int $comment;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 161, 'name' => 'In Two Orgs', 'email' => 'two@example.test', 'password' => 'x', 'full_name' => 'In Two Orgs'],
        ]);
        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: 161);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: 161);
        $this->person = User::find(161);

        // Beta: a personal board, a task on it assigned to them, a comment,
        // and a timer running on that task.
        TenantContext::apply([$this->beta], $this->beta);
        $space = (int) DB::table('spaces')->insertGetId([
            'name' => 'My tasks', 'visibility' => 'private', 'personal_user_id' => 161,
            'owner_user_id' => 161, 'created_by' => 161, 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_members')->insert([
            'space_id' => $space, 'user_id' => 161, 'role' => 'owner', 'created_by' => 161, 'created_at' => now(),
        ]);
        $this->task = (int) DB::table('tasks')->insertGetId([
            'space_id' => $space, 'title' => 'Beta chore', 'created_by' => 161, 'assigned_to' => 161,
            'due_date' => Carbon::yesterday()->format('Y-m-d'),
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_links')->insert([
            'task_id' => $this->task, 'space_id' => $space, 'rank' => 'a0001',
            'is_home' => true, 'is_listed' => true, 'linked_at' => now(), 'linked_by' => 161,
        ]);
        $this->comment = (int) DB::table('comments')->insertGetId([
            'task_id' => $this->task, 'user_id' => 161, 'body' => 'a remark', 'created_at' => now(),
        ]);
        DB::table('time_runs')->insert([
            'user_id' => 161, 'task_id' => $this->task, 'started_at' => now()->subMinutes(10), 'created_at' => now(),
        ]);
    }

    private function inAlpha()
    {
        // ⚠️ NO DEMO BOARD. SeedTasksDemoSpace hands a first-time reader a
        // board of example tasks in the ACTIVE workspace — which is exactly
        // the noise a test about "the other workspace" cannot have.
        return $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs($this->person)->withSession(['active_tenant_id' => $this->alpha]);
    }

    public function test_a_comment_in_another_workspace_can_be_reacted_to_and_pinned(): void
    {
        $this->inAlpha()->postJson("/comments/{$this->comment}/react", ['emoji' => '👍'])->assertOk();
        $this->inAlpha()->postJson("/comments/{$this->comment}/pin", ['pinned' => true])->assertOk();

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $this->assertNotNull(DB::table('comments')->where('id', $this->comment)->value('pinned_at'));
    }

    // ------------------------------------------------ the phone's commands

    /**
     * One queued command against Beta's rows from a phone whose
     * `X-Tenant-Id` names Alpha — the drawer's ⋯ menu and the thread's
     * reactions (dev-docs/2026-09-22-mobile-reactions-and-task-menu.md).
     *
     * @param array<string, mixed> $args
     */
    private function commandFromAlpha(string $type, array $args): void
    {
        $response = $this->postJson('/api/v1/tasks/commands', [
            'commands' => [['id' => 'c1', 'type' => $type, 'args' => $args]],
        ], [
            'Authorization' => 'Bearer ' . $this->person->createToken('phone')->plainTextToken,
            'X-Tenant-Id' => (string) $this->alpha,
        ])->assertOk();

        $this->assertSame('ok', $response->json('results.0.status'), (string) json_encode($response->json('results.0')));
        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
    }

    /** A second board in Beta, for the link commands to aim at. */
    private function betaBoard(bool $linked): int
    {
        TenantContext::apply([$this->beta], $this->beta);
        $board = (int) DB::table('spaces')->insertGetId([
            'name' => 'Beta board', 'visibility' => 'private', 'owner_user_id' => 161,
            'created_by' => 161, 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_members')->insert([
            'space_id' => $board, 'user_id' => 161, 'role' => 'owner', 'created_by' => 161, 'created_at' => now(),
        ]);

        if ($linked) {
            DB::table('space_links')->insert([
                'task_id' => $this->task, 'space_id' => $board, 'rank' => 'a0002',
                'is_home' => false, 'is_listed' => true, 'linked_at' => now(), 'linked_by' => 161,
            ]);
        }

        return $board;
    }

    /** @return array<int, int> the tenants this task's activity was filed under */
    private function activityTenants(string $event): array
    {
        return DB::table('activity')->where('task_id', $this->task)->where('event_type', $event)
            ->pluck('tenant_id')->map('intval')->unique()->values()->all();
    }

    public function test_a_queued_reaction_lands_in_the_comments_workspace(): void
    {
        $this->commandFromAlpha('comment.react', ['comment_id' => $this->comment, 'emoji' => '👍', 'on' => true]);

        $this->assertSame([$this->beta], DB::table('comment_reactions')->where('comment_id', $this->comment)->pluck('tenant_id')->map('intval')->all());
    }

    public function test_a_queued_link_lands_in_the_tasks_workspace(): void
    {
        $board = $this->betaBoard(false);

        $this->commandFromAlpha('task.link_space', ['task_id' => $this->task, 'space_id' => $board]);

        $this->assertSame([$this->beta], DB::table('space_links')->where('space_id', $board)->pluck('tenant_id')->map('intval')->all());
    }

    public function test_a_queued_unlink_reaches_the_tasks_workspace(): void
    {
        $board = $this->betaBoard(true);

        $this->commandFromAlpha('task.unlink_space', ['task_id' => $this->task, 'space_id' => $board]);

        $this->assertFalse(DB::table('space_links')->where('space_id', $board)->exists());
    }

    public function test_a_queued_home_change_reaches_the_tasks_workspace(): void
    {
        $board = $this->betaBoard(true);

        $this->commandFromAlpha('task.set_home_space', ['task_id' => $this->task, 'space_id' => $board]);

        $this->assertSame($board, (int) DB::table('tasks')->where('id', $this->task)->value('space_id'));
        $this->assertSame([$this->beta], $this->activityTenants(Activity::TYPE_HOME_CHANGED));
    }

    public function test_a_queued_conversion_is_filed_in_the_tasks_workspace(): void
    {
        $this->commandFromAlpha('task.type', ['task_id' => $this->task, 'type' => 'milestone']);

        $this->assertSame('milestone', DB::table('tasks')->where('id', $this->task)->value('type'));
        $this->assertSame([$this->beta], $this->activityTenants(Activity::TYPE_TYPE_CHANGED));
    }

    /** A focus run's minutes, filed from the phone (dev-docs/2026-09-23-mobile-focus.md). */
    public function test_a_queued_time_entry_lands_in_the_tasks_workspace(): void
    {
        $this->commandFromAlpha('task.log_time', [
            'task_id' => $this->task, 'minutes' => 25, 'entry_date' => Carbon::today()->format('Y-m-d'),
            'client_token' => 'focus-run-elsewhere',
        ]);

        $this->assertSame(
            [$this->beta],
            DB::table('time_entries')->where('client_token', 'focus-run-elsewhere')->pluck('tenant_id')->map('intval')->all()
        );
    }

    /** ⚠️ THE ENTRY LANDS IN THE TASK'S WORKSPACE, not the session's. */
    public function test_stopping_a_timer_on_a_task_elsewhere_files_the_entry_there(): void
    {
        $this->inAlpha()->postJson('/timer/stop', [
            'minutes' => 5, 'entry_date' => Carbon::today()->format('Y-m-d'),
        ])->assertOk();

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $this->assertSame(
            [$this->beta],
            DB::table('time_entries')->where('task_id', $this->task)->pluck('tenant_id')->map('intval')->unique()->values()->all()
        );
    }

    public function test_overdue_work_elsewhere_is_shifted_without_switching(): void
    {
        $this->inAlpha()->postJson('/items/overdue/shift', ['start' => 0])->assertOk();

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $this->assertNotSame(
            Carbon::yesterday()->format('Y-m-d'),
            (string) DB::table('tasks')->where('id', $this->task)->value('due_date'),
            'the overdue task in Beta was moved'
        );
    }

    /**
     * One list on Focus too: the candidate is on a personal board elsewhere.
     *
     * ⚠️ FOCUS IS REACT NOW (work surfaces page 3) — `assertSee` on markup a
     * server no longer renders would pass vacuously. `task.id` is the prop.
     */
    public function test_focus_offers_work_from_another_workspaces_personal_board(): void
    {
        $this->inAlpha()->get('/focus')->assertOk()->assertInertia(
            fn (AssertableInertia $page) => $page->component('App/Focus')->where('task.id', $this->task)
        );
    }

    public function test_a_trashed_task_in_another_workspace_can_be_restored(): void
    {
        TenantContext::apply([$this->beta], $this->beta);
        DB::table('tasks')->where('id', $this->task)->update([
            'deleted_at' => now(),
            'deleted_by' => 161,
        ]);

        $this->inAlpha()->postJson("/items/{$this->task}/restore")
            ->assertOk()
            ->assertJson(['success' => true, 'task_id' => $this->task]);

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $this->assertNull(DB::table('tasks')->where('id', $this->task)->value('deleted_at'));

        // Activity was filed in the task's workspace (Beta), not the session's (Alpha).
        $this->assertSame(
            [$this->beta],
            DB::table('activity')
                ->where('task_id', $this->task)
                ->where('event_type', Activity::TYPE_RESTORED)
                ->pluck('tenant_id')
                ->map('intval')
                ->unique()
                ->values()
                ->all()
        );
    }

    public function test_bulk_restore_spans_another_workspace_without_switching(): void
    {
        TenantContext::apply([$this->beta], $this->beta);
        DB::table('tasks')->where('id', $this->task)->update([
            'deleted_at' => now(),
            'deleted_by' => 161,
        ]);

        $this->inAlpha()->postJson('/trash/bulk', [
            'action' => 'restore',
            'task_ids' => [$this->task],
        ])->assertOk()->assertJson(['success' => true, 'action' => 'restore', 'restored' => 1]);

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $this->assertNull(DB::table('tasks')->where('id', $this->task)->value('deleted_at'));
    }

    public function test_a_trashed_task_in_another_workspace_can_be_purged(): void
    {
        TenantContext::apply([$this->beta], $this->beta);
        DB::table('tasks')->where('id', $this->task)->update([
            'deleted_at' => now(),
            'deleted_by' => 161,
        ]);

        $this->inAlpha()->postJson("/items/{$this->task}/purge")
            ->assertOk()
            ->assertJson(['success' => true, 'task_id' => $this->task]);

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $this->assertFalse(DB::table('tasks')->where('id', $this->task)->exists());
    }

    public function test_bulk_restore_and_purge_span_multiple_workspaces_in_one_selection(): void
    {
        // An Alpha space and task.
        TenantContext::apply([$this->alpha], $this->alpha);
        $alphaSpace = (int) DB::table('spaces')->insertGetId([
            'name' => 'Alpha board', 'visibility' => 'private', 'owner_user_id' => 161,
            'created_by' => 161, 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_members')->insert([
            'space_id' => $alphaSpace, 'user_id' => 161, 'role' => 'owner', 'created_by' => 161, 'created_at' => now(),
        ]);
        $alphaTask = (int) DB::table('tasks')->insertGetId([
            'space_id' => $alphaSpace, 'title' => 'Alpha chore', 'created_by' => 161,
            'deleted_at' => now(), 'deleted_by' => 161,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_links')->insert([
            'task_id' => $alphaTask, 'space_id' => $alphaSpace, 'rank' => 'a0001',
            'is_home' => true, 'is_listed' => true, 'linked_at' => now(), 'linked_by' => 161,
        ]);

        // Delete the Beta task as well.
        TenantContext::apply([$this->beta], $this->beta);
        DB::table('tasks')->where('id', $this->task)->update([
            'deleted_at' => now(),
            'deleted_by' => 161,
        ]);

        // Bulk restore spanning Alpha and Beta while acting in Alpha.
        $this->inAlpha()->postJson('/trash/bulk', [
            'action' => 'restore',
            'task_ids' => [$alphaTask, $this->task],
        ])->assertOk()->assertJson(['success' => true, 'action' => 'restore', 'restored' => 2]);

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $this->assertNull(DB::table('tasks')->where('id', $alphaTask)->value('deleted_at'));
        $this->assertNull(DB::table('tasks')->where('id', $this->task)->value('deleted_at'));

        // Each activity row was filed under its own workspace.
        $this->assertSame(
            (int) $this->alpha,
            (int) DB::table('activity')->where('task_id', $alphaTask)->where('event_type', Activity::TYPE_RESTORED)->value('tenant_id')
        );
        $this->assertSame(
            (int) $this->beta,
            (int) DB::table('activity')->where('task_id', $this->task)->where('event_type', Activity::TYPE_RESTORED)->value('tenant_id')
        );

        // Delete both again and bulk purge them together.
        TenantContext::apply([$this->alpha], $this->alpha);
        DB::table('tasks')->where('id', $alphaTask)->update(['deleted_at' => now(), 'deleted_by' => 161]);
        TenantContext::apply([$this->beta], $this->beta);
        DB::table('tasks')->where('id', $this->task)->update(['deleted_at' => now(), 'deleted_by' => 161]);

        $this->inAlpha()->postJson('/trash/bulk', [
            'action' => 'purge',
            'task_ids' => [$alphaTask, $this->task],
        ])->assertOk()->assertJson(['success' => true, 'action' => 'purge', 'purged' => 2]);

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $this->assertFalse(DB::table('tasks')->where('id', $alphaTask)->exists());
        $this->assertFalse(DB::table('tasks')->where('id', $this->task)->exists());
    }
}
